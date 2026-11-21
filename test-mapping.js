// РўРµСЃС‚ РјР°РїС–РЅРіСѓ РґР°РЅРёС… baza.html РїС–Рґ СЃС‚СЂСѓРєС‚СѓСЂСѓ СЃС‚Р°СЂРѕС— Р±Р°Р·Рё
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

const oName = o => (o.customer && o.customer.fullName) || o.name || '';
const oPhone = o => (o.customer && o.customer.phone) || o.phone || '';
const oCarrier = o => (o.delivery && o.delivery.method) || o.carrier || '';
const oDateVal = o => o.createdAt || o.date;
const itemQty = i => Number(i && (i.quantity !== undefined ? i.quantity : i.qty)) || 0;
const orderPacks = o => (Array.isArray(o.items) ? o.items : []).reduce((s, i) => s + itemQty(i), 0);
const orderSum = o => {
  const st = o.summary && Number(o.summary.total);
  if (isFinite(st) && st > 0) return st;
  const ta = Number(o.totalAmount);
  if (isFinite(ta) && ta > 0) return ta;
  return (Array.isArray(o.items) ? o.items : []).reduce((s, i) => {
    const sub = Number(i && i.subtotal);
    if (isFinite(sub) && sub > 0) return s + sub;
    return s + itemQty(i) * (Number(i && i.price) || 0);
  }, 0);
};
const phoneDigits = v => { let d = String(v || '').replace(/\D/g, ''); if (d.startsWith('380')) d = d.slice(3); if (d.length === 10 && d.startsWith('0')) d = d.slice(1); return d; };
const ts = v => (v && typeof v === 'object' && typeof v.seconds === 'number') ? v.seconds * 1000
  : (v instanceof Date ? v.getTime() : (typeof v === 'number' ? v : Date.parse(v)) || 0);

const app = initializeApp(OLD_CONFIG, 'old');
const db = getFirestore(app);
try { await signInAnonymously(getAuth(app)); } catch (e) { console.warn('auth:', e.code); }

const s = await getDocs(collection(db, 'orders'));
const orders = s.docs.map(d => d.data());

const customers = new Map();
for (const o of orders) {
  const p = phoneDigits(oPhone(o));
  const k = p.length >= 9 ? 'p' + p : 'n' + String(oName(o)).trim().toLowerCase();
  let c = customers.get(k);
  if (!c) { c = { name: oName(o), phone: oPhone(o), count: 0, sum: 0, packs: 0, last: 0 }; customers.set(k, c); }
  c.count++; c.sum += orderSum(o); c.packs += orderPacks(o);
  c.last = Math.max(c.last, ts(oDateVal(o)));
}

console.log('Р—Р°РјРѕРІР»РµРЅСЊ:', orders.length, '| РљР»С–С”РЅС‚С–РІ:', customers.size);
const noName = orders.filter(o => !oName(o)).length;
const noPhone = orders.filter(o => !oPhone(o)).length;
const noDate = orders.filter(o => !ts(oDateVal(o))).length;
const noCarrier = orders.filter(o => !oCarrier(o)).length;
console.log('Р‘РµР· РџР†Р‘:', noName, '| Р‘РµР· С‚РµР»РµС„РѕРЅСѓ:', noPhone, '| Р‘РµР· РґР°С‚Рё:', noDate, '| Р‘РµР· РґРѕСЃС‚Р°РІРєРё:', noCarrier);

console.log('\nРўРѕРї-10 РєР»С–С”РЅС‚С–РІ:');
[...customers.values()].sort((a, b) => b.sum - a.sum).slice(0, 10).forEach(c => {
  console.log(`  ${c.name.padEnd(35).slice(0, 35)} ${c.phone.padEnd(15)} Р·Р°РјРѕРІР»РµРЅСЊ: ${String(c.count).padStart(3)}  СЃСѓРјР°: ${String(Math.round(c.sum)).padStart(8)} РіСЂРЅ  РїР°С‡РѕРє: ${c.packs}`);
});
process.exit(0);

