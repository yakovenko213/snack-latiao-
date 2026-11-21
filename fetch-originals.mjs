// Крок 1 (одноразово/повторно): зберігає оригінали зображень товарів у originals/
// URL-фото качає зі Storage, base64-фото декодує з Firestore. Маніфест: originals/manifest.json
// Запуск: node fetch-originals.mjs
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously } from 'firebase/auth';
import { getFirestore, collection, getDocs } from 'firebase/firestore';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'fs';
import { writeFile } from 'fs/promises';
import path from 'path';

const CFG = {
  apiKey: 'AIzaSyCJ71TSX4VcvB_-mSy7V7Cp8H83YvsNdlQ',
  authDomain: 'latiao-snack.firebaseapp.com',
  projectId: 'latiao-snack',
  storageBucket: 'latiao-snack.firebasestorage.app',
  messagingSenderId: '6960322548',
  appId: '1:6960322548:web:cd6b9e51e3fd4f14e00ba1'
};

const TRANSLIT = { а:'a',б:'b',в:'v',г:'h',ґ:'g',д:'d',е:'e',є:'ie',ж:'zh',з:'z',и:'y',і:'i',ї:'i',й:'i',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'kh',ц:'ts',ч:'ch',ш:'sh',щ:'shch',ь:'',ю:'iu',я:'ia' };
function slug(name) {
  const s = String(name || '').toLowerCase()
    .replace(/['\u2019\u02BC]/g, '')
    .split('').map(c => TRANSLIT[c] ?? c).join('')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48).replace(/-+$/g, '');
  return s || 'product';
}

const app = initializeApp(CFG, 'fetch');
const db = getFirestore(app);
try { await signInAnonymously(getAuth(app)); } catch (e) { console.warn('auth:', e.code); }

mkdirSync('originals', { recursive: true });
const manifestPath = 'originals/manifest.json';
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};
const usedSlugs = new Set(Object.values(manifest).map(m => m.slug));

const snap = await getDocs(collection(db, 'products'));
for (const d of snap.docs) {
  const p = d.data();
  const src = p.image || p.imageUrl || p.photo || (Array.isArray(p.images) ? p.images[0] : '');
  if (!src) { console.log('·', d.id, 'без зображення'); continue; }
  if (manifest[d.id] && existsSync(path.join('originals', manifest[d.id].file))) {
    console.log('·', d.id, 'вже є:', manifest[d.id].file);
    continue;
  }
  let base = slug(p.name || p.title || d.id);
  let s = base, n = 2;
  while (usedSlugs.has(s)) s = base + '-' + n++;
  usedSlugs.add(s);

  let file, bytes;
  if (src.startsWith('data:')) {
    const m = /^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/.exec(src);
    if (!m) { console.log('!', d.id, 'невідомий data-URL'); continue; }
    const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
    bytes = Buffer.from(m[2], 'base64');
    file = `${s}.${ext}`;
  } else {
    const res = await fetch(src);
    if (!res.ok) { console.log('!', d.id, 'HTTP', res.status, src.slice(0, 80)); continue; }
    const type = res.headers.get('content-type') || '';
    bytes = Buffer.from(await res.arrayBuffer());
    const ext = type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : type.includes('gif') ? 'gif' : 'jpg';
    file = `${s}.${ext}`;
  }
  await writeFile(path.join('originals', file), bytes);
  manifest[d.id] = { slug: s, file, name: p.name || '', source: src.startsWith('data:') ? 'firestore-base64' : 'storage' };
  console.log('✓', d.id, '→', file, (bytes.length / 1024).toFixed(0) + ' КБ');
}
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
console.log('\nМаніфест:', manifestPath, '— записів:', Object.keys(manifest).length);
