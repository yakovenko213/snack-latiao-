// Тест: чи пускають правила старої бази авторизованих (анонімний вхід) до orders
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
const auth = getAuth(app);

try {
  const cred = await signInAnonymously(auth);
  console.log('✅ Анонімний вхід у стару базу: OK, uid =', cred.user.uid);
} catch (e) {
  console.log('❌ Анонімний вхід не вдався:', e.code, '-', e.message);
  process.exit(1);
}

try {
  const s = await getDocs(collection(db, 'orders'));
  console.log('✅ Читання orders після входу: OK, документів =', s.size);
} catch (e) {
  console.log('❌ Читання orders після входу:', e.code, '-', e.message);
}
