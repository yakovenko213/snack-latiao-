// Оновлює в Firestore лише поля зображень товарів:
//   image → img/products/<slug>-1200.webp (сторінка товару)
//   imageThumb → img/products/<slug>-400.webp (каталог, кошик)
//   imgW/imgH — розміри великого фото (для width/height, усуває CLS)
//   images → [велике фото] (прибирає base64 з документів)
// Потрібен попередній запуск: npm run fetch-originals && npm run optimize-images
// Запуск: node update-images-db.mjs
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously } from 'firebase/auth';
import { getFirestore, collection, getDocs, doc, updateDoc } from 'firebase/firestore';
import { readFileSync, existsSync } from 'fs';

const CFG = {
  apiKey: 'AIzaSyCJ71TSX4VcvB_-mSy7V7Cp8H83YvsNdlQ',
  authDomain: 'latiao-snack.firebaseapp.com',
  projectId: 'latiao-snack',
  storageBucket: 'latiao-snack.firebasestorage.app',
  messagingSenderId: '6960322548',
  appId: '1:6960322548:web:cd6b9e51e3fd4f14e00ba1'
};

const manifestPath = 'img/manifest.json';
if (!existsSync(manifestPath)) { console.error('Немає img/manifest.json — спочатку npm run optimize-images'); process.exit(1); }
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

const app = initializeApp(CFG, 'upd');
const db = getFirestore(app);
const auth = getAuth(app);
await signInAnonymously(auth);

const snap = await getDocs(collection(db, 'products'));
let updated = 0, skipped = 0;
for (const d of snap.docs) {
  const m = manifest[d.id];
  if (!m || !m['400'] || !m['1200']) { console.log('·', d.id, '— немає оптимізованих фото, пропущено'); skipped++; continue; }
  const large = '/' + m['1200'].file.replace(/\\/g, '/');
  const thumb = '/' + m['400'].file.replace(/\\/g, '/');
  await updateDoc(doc(db, 'products', d.id), {
    image: large,
    imageThumb: thumb,
    imgW: m['1200'].width,
    imgH: m['1200'].height,
    images: [large]
  });
  updated++;
  console.log('✓', d.id, m.name, '→', large);
}
console.log(`\nОновлено: ${updated}, пропущено: ${skipped}`);
process.exit(0);
