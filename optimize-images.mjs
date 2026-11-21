// Оптимізація зображень товарів: originals/ → img/products/
// Для кожного оригіналу створює два WebP (q≈80, без метаданих):
//   <slug>-400.webp  — мініатюра для каталогу (ціль ≤80 КБ)
//   <slug>-1200.webp — велике фото для сторінки товару (ціль ≤200 КБ)
// Маніфест із розмірами: img/manifest.json. Оригінали не змінюються.
// Запуск: npm run optimize-images
import sharp from 'sharp';
import { mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'fs';
import path from 'path';

const SRC = 'originals';
const OUT = 'img/products';
const SIZES = [
  { suffix: 400, width: 400, target: 80 * 1024 },
  { suffix: 1200, width: 1200, target: 200 * 1024 }
];
const MIN_QUALITY = 55; // нижня межа підбору якості, щоб утриматись у цільовій вазі

mkdirSync(OUT, { recursive: true });

const manifestPath = path.join('img', 'manifest.json');
const manifest = existsSync(manifestPath)
  ? JSON.parse(readFileSync(manifestPath, 'utf8'))
  : {};
// Маніфест оригіналів: productId → { slug, name } (для зрозумілих імен у DB-оновленні)
const origManifest = existsSync(path.join(SRC, 'manifest.json'))
  ? JSON.parse(readFileSync(path.join(SRC, 'manifest.json'), 'utf8'))
  : {};

// Реєстр: назва оригіналу (без розширення) → productId з маніфесту
const byFile = {};
for (const [id, m] of Object.entries(origManifest)) byFile[m.file] = id;

const files = readdirSync(SRC).filter(f => /\.(png|jpe?g|webp|gif|avif)$/i.test(f));
console.log('Оригіналів:', files.length);

for (const file of files) {
  const base = file.replace(/\.[^.]+$/, '');
  const input = path.join(SRC, file);
  const productId = byFile[file] || '';
  const meta = await sharp(input).metadata();

  for (const size of SIZES) {
    const out = path.join(OUT, `${base}-${size.suffix}.webp`);
    // Підбираємо якість сверху вниз, поки не вкладемось у цільову вагу
    let quality = 82, buf, outMeta;
    while (true) {
      buf = await sharp(input)
        .resize({ width: Math.min(size.width, meta.width || size.width), withoutEnlargement: true })
        .webp({ quality, effort: 5 }) // без withMetadata: EXIF та інші метадані стрипаються за замовчуванням
        .toBuffer({ resolveWithObject: true });
      outMeta = buf.info;
      if (buf.data.length <= size.target || quality <= MIN_QUALITY) break;
      quality = Math.max(MIN_QUALITY, quality - 9);
    }
    writeFileSync(out, buf.data);
    manifest[productId ? `${productId}` : base] = manifest[productId || base] || {};
    const entry = manifest[productId || base];
    entry.name = (origManifest[productId] || {}).name || base;
    entry.slug = base;
    entry[size.suffix] = {
      file: `img/products/${base}-${size.suffix}.webp`,
      width: outMeta.width,
      height: outMeta.height,
      bytes: buf.data.length,
      quality
    };
    console.log(`✓ ${base}-${size.suffix}.webp  ${outMeta.width}x${outMeta.height}  ${(buf.data.length / 1024).toFixed(1)} КБ  (q${quality})`);
  }
}

writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
console.log('\nМаніфест:', manifestPath);
console.log('Готово. Оригінали в originals/ не змінено.');
