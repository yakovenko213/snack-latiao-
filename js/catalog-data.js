// Завантажує товари напряму з Firestore (назва, ціна, залишок, опис, фото, гострота,
// категорія) і лише після цього підвантажує решту скриптів сторінки — вони
// спираються на те, що window.CATALOG уже заповнений. Підключається як
// <script type="module">; список скриптів, які треба завантажити після даних,
// кожна сторінка задає через window.LATIAO_NEXT перед цим тегом.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getFirestore, collection, getDocs, doc, getDoc } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { getAuth, signInAnonymously, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';

const firebaseConfig = {
  apiKey: 'AIzaSyCJ71TSX4VcvB_-mSy7V7Cp8H83YvsNdlQ',
  authDomain: 'latiao-snack.firebaseapp.com',
  projectId: 'latiao-snack',
  storageBucket: 'latiao-snack.firebasestorage.app',
  messagingSenderId: '6960322548',
  appId: '1:6960322548:web:3e7bc5838cc5f7bda992fb'
};
const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

// Анонімна авторизація відвідувача — потрібна лише для викликів /api/** (зараз:
// запис покинутого кошика), самого каталогу не стосується й не затримує його
// завантаження. window.getIdToken() — для будь-якого скрипта сторінки, якому
// треба звернутися до серверного API від імені цього відвідувача.
const auth = getAuth(app);
window.AUTH_READY = new Promise((resolve) => {
  const unsubscribe = onAuthStateChanged(auth, (user) => { if (user) { unsubscribe(); resolve(user); } });
});
signInAnonymously(auth).catch((err) => console.error('Анонімна авторизація не вдалася', err));
window.getIdToken = async () => (await window.AUTH_READY).getIdToken();

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('Не вдалося завантажити ' + src));
    document.body.appendChild(s);
  });
}

function showFatalError(message) {
  document.body.innerHTML = `<div style="padding:60px 20px;text-align:center;font-family:Onest,sans-serif">
    <p style="font-size:18px;margin:0 0 16px">${message}</p>
    <button type="button" onclick="location.reload()" style="min-height:48px;padding:0 24px;border:0;border-radius:10px;background:#111;color:#fff;font:700 15px Onest,sans-serif;cursor:pointer">Оновити сторінку</button>
  </div>`;
}

async function buildCatalog() {
  const [productsSnap, categoriesSnap, cashbackSnap] = await Promise.all([
    getDocs(collection(db, 'products')),
    getDocs(collection(db, 'categories')),
    getDoc(doc(db, 'cashbackSettings', 'global')).catch(() => null)
  ]);
  const cashbackVisible = cashbackSnap && cashbackSnap.exists() ? cashbackSnap.data().visibleOnSite !== false : true;
  document.body.classList.toggle('no-cashback', !cashbackVisible);
  window.CASHBACK_VISIBLE = cashbackVisible;
  const categoryNames = new Map();
  categoriesSnap.forEach(doc => categoryNames.set(doc.id, doc.data().name || ''));

  const catalog = {};
  productsSnap.forEach(doc => {
    const p = doc.data();
    if (String(p.hidden) === 'true') return; // приховані товари не показуємо на сайті
    const images = (Array.isArray(p.images) ? p.images : []).filter(Boolean);
    const big = images[0] || p.image || p.imageThumb || '';
    const thumb = p.imageThumb || images[0] || p.image || '';
    const catName = (Array.isArray(p.categoryIds) ? p.categoryIds : [])
      .map(id => categoryNames.get(id)).find(Boolean) || '';
    catalog[doc.id] = {
      name: p.name || 'Без назви',
      cat: catName,
      image: thumb,
      big,
      price: Number(p.price) || 0,
      stock: Math.max(0, Math.round(Number(p.stock_total ?? p.stock) || 0)),
      article: p.article || '',
      spice: Math.min(5, Math.max(1, Number(p.heat) || 1)),
      text: p.description || p.characteristics || '',
      composition: p.composition || ''
    };
  });

  // вкладки категорій: лише ті, що справді звужують перелік (інакше не відрізняються від «Усі»)
  const total = Object.keys(catalog).length;
  const counts = {};
  Object.values(catalog).forEach(p => { if (p.cat) counts[p.cat] = (counts[p.cat] || 0) + 1; });
  const tabs = ['Усі', ...Object.keys(counts).filter(name => counts[name] < total)];

  window.CATALOG = catalog;
  window.CATEGORY_TABS = tabs;
}

(async function boot() {
  try {
    await buildCatalog();
  } catch (err) {
    console.error(err);
    showFatalError('Не вдалося завантажити каталог товарів. Перевірте інтернет-з’єднання.');
    return;
  }
  try {
    for (const src of (window.LATIAO_NEXT || [])) await loadScript(src);
  } catch (err) {
    console.error(err);
    showFatalError('Не вдалося завантажити сторінку.');
  }
})();
