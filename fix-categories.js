// Виправлення даних: заповнює categoryIds (id документів колекції categories)
// на кожному товарі, виходячи з полів categories (масив slug-ів) та category (slug).
// Після цього і сайт, й адмін-панель бачать однакову прив'язку товарів до категорій.
// Запуск: node fix-categories.js
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously } from 'firebase/auth';
import { getFirestore, collection, getDocs, doc, updateDoc, writeBatch } from 'firebase/firestore';

const CONFIG = {
  apiKey: 'AIzaSyCJ71TSX4VcvB_-mSy7V7Cp8H83YvsNdlQ',
  authDomain: 'latiao-snack.firebaseapp.com',
  projectId: 'latiao-snack',
  storageBucket: 'latiao-snack.firebasestorage.app',
  messagingSenderId: '6960322548',
  appId: '1:6960322548:web:cd6b9e51e3fd4f14e00ba1'
};

const app = initializeApp(CONFIG);
const db = getFirestore(app);
const auth = getAuth(app);
await signInAnonymously(auth);
console.log('✅ Анонімна авторизація виконана');

// Мапа slug -> id документа категорії
const cs = await getDocs(collection(db, 'categories'));
const idBySlug = new Map();
cs.docs.forEach(d => {
  const c = d.data();
  idByToken(idBySlug, d.id, d.id);
  idByToken(idBySlug, String(c.slug || '').trim(), d.id);
  idByToken(idBySlug, String(c.name || c.title || '').trim(), d.id);
});
function idByToken(map, token, id) { const t = String(token || '').trim().toLowerCase(); if (t && !map.has(t)) map.set(t, id) }

const ps = await getDocs(collection(db, 'products'));
let updated = 0, skipped = 0;
let batch = writeBatch(db);
let inBatch = 0;

for (const d of ps.docs) {
  const p = d.data();
  // Збираємо всі наявні "токени" категорій товару
  const tokens = [];
  const push = v => { const s = String(v ?? '').trim(); if (s) tokens.push(s) };
  (Array.isArray(p.categoryIds) ? p.categoryIds : []).forEach(push);
  push(p.category); push(p.categoryId);
  (Array.isArray(p.categories) ? p.categories : []).forEach(push);

  // Переводимо токени в id документів категорій
  const ids = [];
  for (const t of tokens) {
    const id = idBySlug.get(t.toLowerCase());
    if (id && !ids.includes(id)) ids.push(id);
  }
  // Якщо у товарі вже є коректні id — зберігаємо їх першими
  const validExisting = (Array.isArray(p.categoryIds) ? p.categoryIds : [])
    .map(v => String(v ?? '').trim()).filter(v => v && [...idBySlug.values()].includes(v));
  const finalIds = Array.from(new Set([...validExisting, ...ids]));

  const current = Array.isArray(p.categoryIds) ? p.categoryIds.map(String) : [];
  if (finalIds.length && JSON.stringify(finalIds) !== JSON.stringify(current)) {
    batch.update(doc(db, 'products', d.id), { categoryIds: finalIds });
    updated++;
    inBatch++;
    if (inBatch === 450) { await batch.commit(); batch = writeBatch(db); inBatch = 0 }
  } else {
    skipped++;
  }
}
if (inBatch > 0) await batch.commit();

console.log(`✅ Оновлено товарів: ${updated}, пропущено (вже коректно): ${skipped}`);
process.exit(0);
