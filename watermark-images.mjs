// Водяний знак «Latiao Snack» на фото товарів.
// Джерело: originals/ → результат: watermarked/<назва>_wm.<розширення> (оригінали не змінюються).
// Знак: середньо-сірий #666666, прозорість 40%, тонкий sans-serif, діагональ 30° через центр,
// дуже тонка світла обводка (ледь помітна) — щоб знак читався на яскравих ділянках упаковки.
// Фото не змінюється: колір, різкість, фон, кадрування, розмір і формат — як в оригіналі.
// Після накладання скрипт перевіряє видимість знаку; якщо майже непомітний — підвищує контраст.
// Запуск: npm run watermark-images
import sharp from 'sharp';
import { mkdirSync, readdirSync, existsSync, writeFileSync } from 'fs';
import path from 'path';

const SRC = 'originals';
const OUT = 'watermarked';
const TEXT = 'Latiao Snack';
const ANGLE = -30;            // підйом зліва направо
const FONT_SIZE_RATIO = 0.20; // ~20% ширини зображення
const FILL = '#666666';       // середньо-сірий
const FILL_DARKER = '#575757'; // підвищений контраст (fallback, якщо знак слабкий)
const OPACITY = 0.40;         // 35–45%
const OPACITY_HIGHER = 0.45;
const STROKE = '#FFFFFF';     // тонка світла обводка для читабельності на яскравих місцях

mkdirSync(OUT, { recursive: true });

function watermarkSvg(W, H, fontSize, fill, opacity, strokeWidth) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <g transform="rotate(${ANGLE} ${W / 2} ${H / 2})">
    <text x="${W / 2}" y="${H / 2}" dy="${(fontSize * 0.35).toFixed(1)}" text-anchor="middle"
      font-family="Segoe UI Light, Helvetica Neue, Arial, sans-serif" font-weight="300"
      font-size="${fontSize}" letter-spacing="${Math.round(fontSize * 0.03)}"
      fill="${fill}" fill-opacity="${opacity}"
      stroke="${STROKE}" stroke-width="${strokeWidth}" stroke-opacity="0.35"
      paint-order="stroke" stroke-linejoin="round">${TEXT}</text>
  </g>
</svg>`;
}

/* Наскільки знак видно: середня різниця лише на пікселях, де знак намальований (0–255) */
async function bandDiff(origPath, wmBuf, meta) {
  const left = Math.round(meta.width * 0.15), top = Math.round(meta.height * 0.3);
  const width = Math.round(meta.width * 0.7), height = Math.round(meta.height * 0.4);
  const opts = { left, top, width, height };
  const [a, b] = await Promise.all([
    sharp(origPath).extract(opts).resize(256, 256, { fit: 'inside' }).greyscale().raw().toBuffer(),
    sharp(wmBuf).extract(opts).resize(256, 256, { fit: 'inside' }).greyscale().raw().toBuffer()
  ]);
  let sum = 0, n = 0;
  for (let i = 0; i < a.length; i++) {
    const d = Math.abs(a[i] - b[i]);
    if (d > 8) { sum += d; n++; } // тільки пікселі знаку
  }
  return n ? sum / n : 0;
}

const files = readdirSync(SRC).filter(f => /\.(png|jpe?g)$/i.test(f) && !/^banner\./i.test(f)); // banner — не товарне фото
console.log('Файлів для обробки:', files.length, '\n');
const rows = [];

for (const file of files) {
  const ext = path.extname(file).toLowerCase();
  const base = path.basename(file, ext);
  const input = path.join(SRC, file);
  const outName = `${base}_wm${ext}`;
  const out = path.join(OUT, outName);

  const meta = await sharp(input).metadata();
  const W = meta.width, H = meta.height;
  const fontSize = Math.round(W * FONT_SIZE_RATIO);
  const strokeWidth = Math.max(1, Math.round(fontSize * 0.012)); // дуже тонка, «1 px» у масштабі знаку

  let fill = FILL, opacity = OPACITY, visible = 0, attempt = 0;
  let buf;
  while (true) {
    attempt++;
    const overlay = Buffer.from(watermarkSvg(W, H, fontSize, fill, opacity, strokeWidth));
    let pipeline = sharp(input).composite([{ input: overlay, left: 0, top: 0 }]);
    if (ext === '.png') pipeline = pipeline.png({ compressionLevel: 9 });
    else pipeline = pipeline.jpeg({ quality: 95, chromaSubsampling: '4:4:4' });
    buf = await pipeline.toBuffer();
    visible = await bandDiff(input, buf, meta);
    if (visible >= 55 || attempt >= 2) break; // середня різниця на пікселях знаку <55/255 — знак надто блідий
    // знак слабкий → підвищуємо контраст
    fill = FILL_DARKER;
    opacity = OPACITY_HIGHER;
    console.log(`  ↺ ${outName}: видно слабко (різниця ${visible.toFixed(2)}) — підвищую контраст`);
  }
  writeFileSync(out, buf);

  rows.push({ file: outName, w: W, h: H, kb: (buf.length / 1024).toFixed(0), fill, opacity, visible: visible.toFixed(2) });
  console.log(`✓ ${outName}  ${W}x${H}  ${(buf.length / 1024).toFixed(0)} КБ  (${fill} @ ${Math.round(opacity * 100)}%, видимість ${visible.toFixed(2)})`);
}
writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(rows, null, 2));
console.log('\nГотово. Оригінали в originals/ не змінено, результати — у watermarked/.');
