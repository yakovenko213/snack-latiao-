// Перевірка: скільки документів у products/categories в обох проєктах
import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs, doc, getDoc } from 'firebase/firestore';

const PROJECTS = {
  'my-magazin-81c96': {
    apiKey: 'AIzaSyDyQvItRyL4IKl9NmEItswwPOEiKAbWkMw',
    authDomain: 'my-magazin-81c96.firebaseapp.com',
    projectId: 'my-magazin-81c96',
    storageBucket: 'my-magazin-81c96.firebasestorage.app',
    messagingSenderId: '129061757346',
    appId: '1:129061757346:web:3e7bc5838cc5f7bda992fb'
  },
  'latiao-snack': {
    apiKey: 'AIzaSyCJ71TSX4VcvB_-mSy7V7Cp8H83YvsNdlQ',
    authDomain: 'latiao-snack.firebaseapp.com',
    projectId: 'latiao-snack',
    storageBucket: 'latiao-snack.firebasestorage.app',
    messagingSenderId: '6960322548',
    appId: '1:6960322548:web:cd6b9e51e3fd4f14e00ba1'
  }
};

const TARGET_ID = 'm5BM9rDlTzRlfMxby8xm';

for (const [name, cfg] of Object.entries(PROJECTS)) {
  console.log(`\n=== ${name} ===`);
  try {
    const app = initializeApp(cfg, name);
    const db = getFirestore(app);
    for (const col of ['products', 'categories']) {
      const s = await getDocs(collection(db, col));
      console.log(`${col}: ${s.size} документів`);
    }
    const t = await getDoc(doc(db, 'products', TARGET_ID));
    console.log(`Товар ${TARGET_ID}: ${t.exists() ? 'Є ✅' : 'НІМАНСЯ ❌'}`);
  } catch (e) {
    console.log(`Помилка: ${e.message}`);
  }
}
