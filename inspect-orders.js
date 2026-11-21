// Діагностика: структура документів у колекції orders старої бази
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously } from 'firebase/auth';
import { getFirestore, collection, getDocs } from 'firebase/firestore';

const OLD_CONFIG = {
  apiKey: 'AIzaSyDyQvItRyL4IKl9NmEItswwPOEiKAbWkMw',
  authDomain: 'my-magazin-81c96.firebaseapp.com',
  projectId: 'my-magazin-81c96',
  storageBucket: 'my-magazin-81c96.firebasestorage.app',
  messagingSenderId: '129061757346',
  appId: '1:129061757346:web:3e7bc5838cc5f7bda992fb'
};

const app = initializeApp(OLD_CONFIG, 'old');
const db = getFirestore(app);
try { await signInAnonymously(getAuth(app)); } catch (e) { console.warn('auth:', e.code); }

const s = await getDocs(collection(db, 'orders'));
console.log('Всього документів:', s.size);

const docs = s.docs.slice(0, 3);
for (const d of docs) {
  console.log('\n=== ID:', d.id, '===');
  console.log(JSON.stringify(d.data(), (k, v) => (v && v.toDate ? v.toDate().toISOString() : v), 2).slice(0, 3000));
}

// Мапа всіх назв полів, що зустрічаються
const fieldMap = {};
s.forEach(d => {
  for (const [k, v] of Object.entries(d.data())) {
    fieldMap[k] = (fieldMap[k] || 0) + 1;
  }
});
console.log('\n=== Всі поля (назва: кількість документів з цим полем) ===');
for (const [k, n] of Object.entries(fieldMap).sort((a, b) => b[1] - a[1])) {
  console.log(`${k}: ${n}`);
}
process.exit(0);
