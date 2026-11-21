// Аудит зображень товарів: звідки беруться, формат, розміри, вага
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously } from 'firebase/auth';
import { getFirestore, collection, getDocs } from 'firebase/firestore';
import { execSync } from 'child_process';

const CFG = {
  apiKey: 'AIzaSyCJ71TSX4VcvB_-mSy7V7Cp8H83YvsNdlQ',
  authDomain: 'latiao-snack.firebaseapp.com',
  projectId: 'latiao-snack',
  storageBucket: 'latiao-snack.firebasestorage.app',
  messagingSenderId: '6960322548',
  appId: '1:6960322548:web:cd6b9e51e3fd4f14e00ba1'
};

const app = initializeApp(CFG, 'audit');
const db = getFirestore(app);
try { await signInAnonymously(getAuth(app)); } catch (e) { console.warn('auth:', e.code); }

const snap = await getDocs(collection(db, 'products'));
console.log('Товарів у базі:', snap.size);

const rows = [];
let dataUrlCount = 0, dataUrlBytes = 0, urlCount = 0;

for (const d of snap.docs) {
  const p = d.data();
  const images = [...(Array.isArray(p.images) ? p.images : []), p.image, p.imageUrl, p.photo].filter(Boolean);
  const uniq = [...new Set(images)];
  for (const src of uniq) {
    if (src.startsWith('data:')) {
      dataUrlCount++;
      const bytes = Math.round(src.length * 0.75);
      dataUrlBytes += bytes;
      rows.push({ id: d.id, name: (p.name || '').slice(0, 30), type: 'base64 у Firestore', src: src.slice(0, 60) + '…', bytes, dim: '—' });
    } else if (/^https?:/.test(src)) {
      urlCount++;
      try {
        const res = await fetch(src);
        const buf = Buffer.from(await res.arrayBuffer());
        const dim = imgDim(buf);
        rows.push({ id: d.id, name: (p.name || '').slice(0, 30), type: 'URL (Storage)', src: decodeURIComponent(src.split('/').pop().split('?')[0]).slice(0, 50), bytes: buf.length, dim: dim || '?' });
      } catch (e) {
        rows.push({ id: d.id, name: (p.name || '').slice(0, 30), type: 'URL (помилка)', src: src.slice(0, 60), bytes: 0, dim: String(e.message).slice(0, 30) });
      }
    } else if (src) {
      rows.push({ id: d.id, name: (p.name || '').slice(0, 30), type: 'локальний шлях', src, bytes: 0, dim: '—' });
    }
  }
}

function imgDim(buf) {
  if (buf[0] === 0xFF && buf[1] === 0xD8) { // JPEG
    let off = 2;
    while (off < buf.length - 8) {
      if (buf[off] !== 0xFF) { off++; continue; }
      const marker = buf[off + 1];
      if (marker >= 0xC0 && marker <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(marker))
        return buf.readUInt16BE(off + 7) + 'x' + buf.readUInt16BE(off + 5);
      off += 2 + buf.readUInt16BE(off + 2);
    }
  }
  if (buf[0] === 0x89 && buf[1] === 0x50) // PNG
    return buf.readUInt32BE(16) + 'x' + buf.readUInt32BE(20);
  if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') { // WebP
    const fmt = buf.slice(12, 16).toString();
    if (fmt === 'VP8X') return (buf.readUIntLE(24, 3) + 1) + 'x' + (buf.readUIntLE(27, 3) + 1);
    if (fmt === 'VP8 ') return buf.readUInt16LE(26) & 0x3fff + 'x' + (buf.readUInt16LE(28) & 0x3fff);
    if (fmt === 'VP8L') { const b = buf.readUInt32LE(21); return ((b & 0x3fff) + 1) + 'x' + (((b >> 14) & 0x3fff) + 1); }
  }
  if (buf.slice(0, 3).toString() === 'GIF') return buf.readUInt16LE(6) + 'x' + buf.readUInt16LE(8);
  if (buf.slice(0, 2).toString() === 'BM') return buf.readUInt32LE(18) + 'x' + buf.readUInt32LE(22);
  if (buf.slice(0, 4).toString() === 'OOXM' || buf.slice(4, 8).toString() === 'ftyp') return 'AVIF'; // приблизно
  return null;
}

console.log('\n=== Зображення товарів ===');
console.log('Типу base64 (у Firestore):', dataUrlCount, '| сумарно:', (dataUrlBytes / 1024 / 1024).toFixed(2), 'МБ');
console.log('Типу URL (Storage):', urlCount);
let urlBytes = 0;
console.log('\n| Товар | Джерело | Файл | Формат/Розмір | Вага |');
console.log('|---|---|---|---|---|');
for (const r of rows.sort((a, b) => b.bytes - a.bytes)) {
  urlBytes += r.type.includes('URL') ? r.bytes : 0;
  console.log(`| ${r.name} | ${r.type} | ${r.src} | ${r.dim} | ${(r.bytes / 1024).toFixed(1)} КБ |`);
}
console.log('\nСумарна вага URL-зображень:', (urlBytes / 1024).toFixed(1), 'КБ');
process.exit(0);
