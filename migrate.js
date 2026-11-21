// Міграція даних: my-magazin-81c96 (стара база основного сайту) -> latiao-snack (єдина база)
// Копіює колекції categories та products разом із усіма полями (ціни, фото, тощо).
// Запуск: node migrate.js
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously } from 'firebase/auth';
import { getFirestore, collection, getDocs, doc, setDoc, writeBatch } from 'firebase/firestore';

const OLD_CONFIG = {
  apiKey: 'AIzaSyDyQvItRyL4IKl9NmEItswwPOEiKAbWkMw',
  authDomain: 'my-magazin-81c96.firebaseapp.com',
  projectId: 'my-magazin-81c96',
  storageBucket: 'my-magazin-81c96.firebasestorage.app',
  messagingSenderId: '129061757346',
  appId: '1:129061757346:web:3e7bc5838cc5f7bda992fb'
};

const NEW_CONFIG = {
  apiKey: 'AIzaSyCJ71TSX4VcvB_-mSy7V7Cp8H83YvsNdlQ',
  authDomain: 'latiao-snack.firebaseapp.com',
  projectId: 'latiao-snack',
  storageBucket: 'latiao-snack.firebasestorage.app',
  messagingSenderId: '6960322548',
  appId: '1:6960322548:web:cd6b9e51e3fd4f14e00ba1'
};

const oldApp = initializeApp(OLD_CONFIG, 'old');
const newApp = initializeApp(NEW_CONFIG, 'new');
const oldDb = getFirestore(oldApp);
const newDb = getFirestore(newApp);

// Правила нової бази дозволяють запис лише авторизованим — входимо анонімно
const auth = getAuth(newApp);
await signInAnonymously(auth);
console.log('✅ Анонімна авторизація в новій базі виконана');

const COLLECTIONS = ['categories', 'products'];

for (const name of COLLECTIONS) {
  console.log(`\n--- Копіювання колекції "${name}" ---`);
  const snapshot = await getDocs(collection(oldDb, name));
  console.log(`Знайдено документів: ${snapshot.size}`);

  let copied = 0;
  let batch = writeBatch(newDb);
  let inBatch = 0;

  for (const d of snapshot.docs) {
    // setDoc з тим самим ID зберігає посилання (напр. ?id=... на product.html)
    batch.set(doc(newDb, name, d.id), d.data());
    copied++;
    inBatch++;
    if (inBatch === 450) { // ліміт Firestore — 500 операцій на batch
      await batch.commit();
      console.log(`  записано ${copied}...`);
      batch = writeBatch(newDb);
      inBatch = 0;
    }
  }
  if (inBatch > 0) await batch.commit();
  console.log(`✅ "${name}": скопійовано ${copied} документів`);
}

console.log('\n🎉 Міграція завершена. Тепер оновіть конфіг сайту на latiao-snack.');
