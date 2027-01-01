'use strict';

const crypto = require('node:crypto');
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { FieldValue, Timestamp, getFirestore } = require('firebase-admin/firestore');
const { logger } = require('firebase-functions');
const { onRequest } = require('firebase-functions/v2/https');
const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { monoToken, monoWebhookSecret, novaPoshtaApiKey, telegramBotToken, telegramChatId, values } = require('./config');
const { MonoClient, MonoError } = require('./mono');
const { NovaPoshtaError, searchCities, searchWarehouses, trackDocument } = require('./novaposhta');
const { calculateOrder, checkPromoUsage } = require('./pricing');
const { createPayment, safePayment, syncPaymentStatus } = require('./payments');
const { applyStockForStatus } = require('./stock');
const { formatOrderMessage, sendTelegramMessage } = require('./telegram');
const {
  DEFAULT_SETTINGS: CASHBACK_DEFAULT_SETTINGS,
  NEGATIVE_STATUS_PATTERN: CASHBACK_NEGATIVE_STATUS_PATTERN,
  clientKeyFromPhone,
  tierFor,
  activePromoRate,
  accrualAmount
} = require('./cashback');

initializeApp();
const db = getFirestore();

function json(response, status, payload) {
  response.status(status)
    .set('Content-Type', 'application/json; charset=utf-8')
    .set('Cache-Control', 'no-store')
    .set('X-Content-Type-Options', 'nosniff')
    .send(JSON.stringify(payload));
}

function errorCode(error) {
  const known = {
    INVALID_BODY: [400, 'Некоректні дані запиту.'],
    INVALID_CART: [400, 'Перевірте товари в кошику.'],
    INVALID_PROMO: [400, 'Промокод недійсний.'],
    INVALID_PAYMENT_TYPE: [400, 'Некоректний тип оплати.'],
    PRODUCT_UNAVAILABLE: [409, 'Один із товарів більше недоступний.'],
    PRODUCT_VARIANT_UNAVAILABLE: [409, 'Обране фасування більше недоступне.'],
    ORDER_MINIMUM: [409, 'Сума замовлення менша за мінімальну.'],
    PROMO_MIN_ORDER: [409, 'Сума замовлення менша за мінімальну для цього промокоду.'],
    PROMO_LIMIT_REACHED: [409, 'Ліміт використань цього промокоду вичерпано.'],
    ORDER_NOT_FOUND: [404, 'Замовлення не знайдено.'],
    ORDER_FORBIDDEN: [403, 'Немає доступу до цього замовлення.'],
    ORDER_ALREADY_PAID: [409, 'Замовлення вже оплачено.'],
    COD_UNAVAILABLE: [409, 'Оплата при отриманні для цього способу доставки недоступна.'],
    PAYMENT_BUSY: [409, 'Платіж уже створюється. Зачекайте кілька секунд.'],
    RATE_LIMITED: [429, 'Забагато спроб. Спробуйте трохи пізніше.'],
    FORBIDDEN: [403, 'Немає прав адміністратора.'],
    NO_TRACKING_NUMBER: [409, 'У замовленні ще немає номера ТТН.'],
    NOT_NOVA_POSHTA: [409, 'Автоматичний трекінг працює лише для Нової Пошти.']
  };
  if (known[error.message]) return known[error.message];
  if (error instanceof MonoError) return [502, 'Платіжний сервіс тимчасово недоступний. Спробуйте ще раз.'];
  if (error instanceof NovaPoshtaError) return [error.status || 502, 'Нова Пошта тимчасово недоступна. Спробуйте ще раз.'];
  return [500, 'Не вдалося обробити запит. Спробуйте ще раз.'];
}

async function authenticate(request) {
  const authorization = String(request.headers.authorization || '');
  if (!authorization.startsWith('Bearer ')) throw new Error('UNAUTHORIZED');
  try {
    return await getAuth().verifyIdToken(authorization.slice(7));
  } catch (error) {
    throw new Error('UNAUTHORIZED');
  }
}

function requireOrigin(request, config) {
  const origin = String(request.headers.origin || '').replace(/\/$/, '');
  if (!origin || !config.allowedOrigins.includes(origin)) throw new Error('INVALID_ORIGIN');
}

function requireAdmin(auth) {
  if (auth.admin !== true) throw new Error('FORBIDDEN');
}

async function rateLimit(key, maximum) {
  const ref = db.collection('paymentRateLimits').doc(crypto.createHash('sha256').update(key).digest('hex'));
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const now = Date.now();
    const data = snapshot.exists ? snapshot.data() : {};
    const windowStart = data.windowStart && data.windowStart.toMillis ? data.windowStart.toMillis() : 0;
    const sameWindow = now - windowStart < 60000;
    const count = sameWindow ? Number(data.count || 0) : 0;
    if (count >= maximum) throw new Error('RATE_LIMITED');
    transaction.set(ref, {
      count: count + 1,
      windowStart: sameWindow ? data.windowStart : Timestamp.fromMillis(now),
      expiresAt: Timestamp.fromMillis(now + 3600000)
    });
  });
}

function clientIp(request) {
  const forwarded = String(request.headers['x-forwarded-for'] || '');
  const values = forwarded.split(',').map((item) => item.trim()).filter(Boolean);
  return String(request.ip || values[values.length - 1] || request.socket && request.socket.remoteAddress || 'unknown');
}

function validOrderInput(body) {
  if (!body || typeof body !== 'object') throw new Error('INVALID_BODY');
  const contact = body.contact || {};
  const delivery = body.delivery || {};
  const name = String(contact.name || '').trim().slice(0, 80);
  const phone = String(contact.phone || '').trim();
  const telegram = String(contact.telegram || '').trim().slice(0, 33);
  const note = String(contact.note || '').trim().slice(0, 500);
  const carrier = delivery.carrier === 'np' ? 'np' : delivery.carrier === 'up' ? 'up' : '';
  const city = String(delivery.city || '').trim().slice(0, 120);
  const branch = String(delivery.branch || '').trim().slice(0, 250);
  const area = String(delivery.area || '').trim().slice(0, 120);
  const district = String(delivery.district || '').trim().slice(0, 120);
  const paymentMethod = body.paymentMethod === 'cod' ? 'cod' : body.paymentMethod === 'online' ? 'online' : '';
  if (name.length < 2
    || !/^\+380 \d{2} \d{3} \d{2} \d{2}$/.test(phone)
    || !/^@[A-Za-z0-9_]{4,32}$/.test(telegram)
    || !carrier || !city
    || (carrier === 'up' ? (!/^\d{5}$/.test(branch) || !area || !district) : !branch)
    || !paymentMethod) {
    throw new Error('INVALID_BODY');
  }
  // «При отриманні» (оплата готівкою/карткою на пошті, без передоплати) доступне лише для Нової Пошти.
  if (paymentMethod === 'cod' && carrier !== 'np') throw new Error('COD_UNAVAILABLE');
  return {
    contact: { name, phone, telegram, note },
    delivery: carrier === 'up' ? { carrier, city, branch, area, district } : { carrier, city, branch },
    paymentMethod
  };
}

function validIdempotencyKey(body) {
  const key = String(body && body.idempotencyKey || '');
  if (!/^[A-Za-z0-9_-]{8,100}$/.test(key)) throw new Error('INVALID_BODY');
  return key;
}

function orderSummary(order) {
  return {
    orderId: order.id,
    orderNumber: order.orderNumber,
    total: order.totalCents
  };
}

async function createOrder(request, response, uid) {
  const input = validOrderInput(request.body);
  const idempotencyKey = validIdempotencyKey(request.body);
  const id = crypto.createHash('sha256').update(uid + ':' + idempotencyKey).digest('hex').slice(0, 32);
  const orderRef = db.collection('checkoutOrders').doc(id);
  const existingSnapshot = await orderRef.get();
  if (existingSnapshot.exists) {
    const existing = existingSnapshot.data();
    if (existing.ownerUid !== uid) throw new Error('ORDER_FORBIDDEN');
    logger.info('Checkout order idempotency hit', { orderId: id });
    return json(response, 200, orderSummary(existing));
  }
  const pricing = await calculateOrder(db, request.body.items, request.body.promoCode, input.contact.phone);
  const orderNumber = id.slice(0, 8).toUpperCase();
  const order = {
    id,
    orderNumber,
    ownerUid: uid,
    contact: input.contact,
    delivery: input.delivery,
    paymentMethod: input.paymentMethod,
    items: pricing.lines,
    basketOrder: pricing.basketOrder,
    subtotalCents: pricing.subtotal,
    discountCents: pricing.discount,
    totalCents: pricing.total,
    paidAmountCents: 0,
    promoCode: String(request.body.promoCode || '').trim().toUpperCase(),
    freeShipping: !!(pricing.promo && pricing.promo.freeShipping),
    status: input.paymentMethod === 'cod' ? 'cod_confirmed' : 'awaiting_payment',
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp()
  };

  const mirrorOrder = {
    id,
    orderNumber,
    ownerUid: uid,
    date: new Date().toISOString(),
    name: input.contact.name,
    phone: input.contact.phone,
    phoneDigits: input.contact.phone.replace(/\D/g, '').replace(/^380/, ''),
    telegram: input.contact.telegram,
    carrier: input.delivery.carrier === 'np' ? 'Нова Пошта' : 'Укрпошта',
    city: input.delivery.city,
    branch: input.delivery.branch,
    area: input.delivery.area || '',
    district: input.delivery.district || '',
    note: input.contact.note,
    payment: input.paymentMethod,
    paymentAmount: input.paymentMethod === 'cod' ? 0 : pricing.total / 100,
    status: input.paymentMethod === 'cod' ? 'В обробці' : 'Очікує оплати',
    simplifiedOrder: false,
    payId: '',
    items: pricing.lines.map((item) => ({
      id: item.productId,
      name: item.name,
      sku: item.article,
      image: item.image || '',
      qty: item.qty,
      price: item.basePrice / 100,
      packCount: item.packCount,
      packPrice: item.packPrice / 100,
      basePrice: item.basePrice / 100
    })),
    total: pricing.total / 100,
    promo: order.promoCode,
    discount: pricing.discount / 100,
    freeShipping: order.freeShipping,
    createdAt: FieldValue.serverTimestamp()
  };
  const stockItems = mirrorOrder.items.map((item) => ({ productId: item.id, qty: item.qty, sku: item.sku }));
  try {
    await db.runTransaction(async (transaction) => {
      // Промокод перевірявся й рахувався нетранзакційно вище (calculateOrder) —
      // тут лише авторитетна повторна перевірка ліміту і атомарний інкремент
      // лічильників, щоб паралельні замовлення не "проскочили" понад ліміт.
      // Усі читання (мої й ті, що всередині applyStockForStatus) мають
      // відбутися до будь-якого запису в цій транзакції.
      let promoRef = null;
      let usageRef = null;
      let phoneKey = '';
      let promoSnapshot = null;
      let usageSnapshot = null;
      if (pricing.promo) {
        promoRef = db.collection('promoCodes').doc(pricing.promo.code);
        phoneKey = clientKeyFromPhone(input.contact.phone);
        usageRef = phoneKey ? db.collection('promoUsage').doc(pricing.promo.code + '_' + phoneKey) : null;
        promoSnapshot = await transaction.get(promoRef);
        usageSnapshot = usageRef ? await transaction.get(usageRef) : null;
      }
      const stock = await applyStockForStatus(transaction, db, {
        orderId: id,
        orderNumber,
        customerName: mirrorOrder.name,
        items: stockItems,
        status: mirrorOrder.status,
        actor: 'order:cod'
      });
      mirrorOrder.reservationState = stock.stage;
      if (pricing.promo) {
        if (!promoSnapshot.exists || promoSnapshot.data().active === false) throw new Error('INVALID_PROMO');
        const promoData = promoSnapshot.data();
        checkPromoUsage(promoData, promoData.usedCount, usageSnapshot && usageSnapshot.exists ? usageSnapshot.data().count : 0);
        transaction.update(promoRef, { usedCount: FieldValue.increment(1) });
        if (usageRef) {
          transaction.set(usageRef, {
            code: pricing.promo.code,
            phoneKey,
            phone: input.contact.phone,
            count: FieldValue.increment(1),
            lastUsedAt: FieldValue.serverTimestamp()
          }, { merge: true });
        }
      }
      transaction.create(db.collection('checkoutOrders').doc(id), order);
      transaction.create(db.collection('orders').doc(id), mirrorOrder);
      transaction.create(db.collection('orders').doc(id).collection('history').doc(), {
        summary: `Замовлення створено (${mirrorOrder.status})`,
        by: 'система (чекаут)', source: 'system', at: FieldValue.serverTimestamp()
      });
    });
  } catch (error) {
    // Паралельний повторний запит із тим самим ключем ідемпотентності вже
    // встиг створити це замовлення між перевіркою вище і цим commit.
    if (error.code === 6) {
      const raced = await orderRef.get();
      if (raced.exists) {
        const existing = raced.data();
        if (existing.ownerUid !== uid) throw new Error('ORDER_FORBIDDEN');
        return json(response, 200, orderSummary(existing));
      }
    }
    throw error;
  }
  logger.info('Checkout order created', { orderId: id, orderNumber, total: pricing.total });
  json(response, 201, orderSummary(order));
}

function validAbandonedInput(body) {
  const id = String(body && body.id || '');
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(id)) throw new Error('INVALID_BODY');
  const data = body && typeof body.data === 'object' && body.data !== null ? body.data : {};
  const str = (value, max) => String(value == null ? '' : value).trim().slice(0, max);
  const num = (value) => { const n = Number(value); return Number.isFinite(n) ? n : 0; };
  const intIn = (value, min, max, fallback) => {
    const n = Math.round(num(value));
    return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
  };
  const items = Array.isArray(data.items) ? data.items.slice(0, 50).map((item) => ({
    id: str(item && item.id, 160),
    name: str(item && item.name, 160),
    price: num(item && item.price),
    qty: intIn(item && item.qty, 1, 1000, 1),
    sku: str(item && item.sku, 64),
    image: str(item && item.image, 300),
    unit: str(item && item.unit, 40),
    packCount: intIn(item && item.packCount, 1, 1000, 1),
    packPrice: num(item && item.packPrice),
    basePrice: num(item && item.basePrice)
  })) : [];
  return {
    id,
    data: {
      name: str(data.name, 80),
      phone: str(data.phone, 20),
      telegram: str(data.telegram, 33),
      note: str(data.note, 500),
      carrier: str(data.carrier, 40),
      city: str(data.city, 120),
      area: str(data.area, 120),
      district: str(data.district, 120),
      branch: str(data.branch, 250),
      paymentMethod: str(data.paymentMethod, 20),
      step: intIn(data.step, 1, 10, 1),
      total: num(data.total),
      createdAt: str(data.createdAt, 40),
      items
    }
  };
}

async function saveAbandoned(request, response, uid) {
  const input = validAbandonedInput(request.body);
  await db.collection('abandonedCarts').doc(input.id).set({
    ...input.data,
    ownerUid: uid,
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });
  json(response, 200, { ok: true });
}

async function removeAbandoned(request, response, uid) {
  const id = String(request.body && request.body.id || '');
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(id)) throw new Error('INVALID_BODY');
  const ref = db.collection('abandonedCarts').doc(id);
  const snapshot = await ref.get();
  if (snapshot.exists && snapshot.data().ownerUid !== uid) throw new Error('ORDER_FORBIDDEN');
  await ref.delete();
  json(response, 200, { ok: true });
}

async function deleteOrder(request, response, auth) {
  const orderId = String(request.body && request.body.orderId || '');
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(orderId)) throw new Error('INVALID_BODY');
  const [paymentsSnapshot, reservationsSnapshot] = await Promise.all([
    db.collection('payments').where('orderId', '==', orderId).get(),
    db.collection('stockReservations').where('orderId', '==', orderId).get()
  ]);
  const batch = db.batch();
  paymentsSnapshot.docs.forEach((doc) => {
    const payment = doc.data();
    if (payment.publicToken) batch.delete(db.collection('paymentPublicTokens').doc(payment.publicToken));
    if (payment.monoInvoiceId) batch.delete(db.collection('monoInvoices').doc(payment.monoInvoiceId));
    batch.delete(doc.ref);
  });
  // Резерв прибирається разом із замовленням; якщо залишок уже був списаний
  // («sold»), товар фізично пішов зі складу — фізичний залишок тут не чіпаємо.
  reservationsSnapshot.docs.forEach((doc) => batch.delete(doc.ref));
  batch.delete(db.collection('checkoutOrders').doc(orderId));
  batch.delete(db.collection('orders').doc(orderId));
  await batch.commit();
  logger.info('Order permanently deleted', { orderId, byUid: auth.uid });
  json(response, 200, { ok: true });
}

// Автонарахування кешбеку при переведенні замовлення у «Виконане» — працює
// однаково для цього (авто-НП) і для ручної зміни статусу в адмін-панелі
// (дубльована та сама логіка в admin.html, як stock.js/admin.html для складу).
// Ідемпотентне: прапорець cashbackAccrued на замовленні не дає нарахувати двічі.
async function accrueCashback(db, order, orderId, actor) {
  if (order.cashbackAccrued) return;
  const clientKey = clientKeyFromPhone(order.phone);
  if (!clientKey) return;
  const redeemed = Number(order.cashbackRedeemed) || 0;
  const netBase = Math.max(0, (Number(order.total) || 0) - redeemed);

  const [settingsSnap, historySnap] = await Promise.all([
    db.collection('cashbackSettings').doc('global').get(),
    db.collection('orders').where('phone', '==', order.phone).get()
  ]);
  const settings = { ...CASHBACK_DEFAULT_SETTINGS, ...(settingsSnap.exists ? settingsSnap.data() : {}) };
  const since = Date.now() - 365 * 86400000;
  const purchaseSum12m = historySnap.docs.reduce((sum, doc) => {
    const data = doc.data();
    const whenRaw = data.date || data.createdAt;
    const when = whenRaw && whenRaw.toDate ? whenRaw.toDate() : whenRaw ? new Date(whenRaw) : null;
    if (!when || when.getTime() < since) return sum;
    if (CASHBACK_NEGATIVE_STATUS_PATTERN.test(String(data.status || ''))) return sum;
    return sum + (Number(data.total) || 0);
  }, 0);
  const tier = tierFor(settings.tiers, purchaseSum12m);
  const promoRate = activePromoRate(settings, new Date());
  const rate = promoRate != null ? promoRate : Number(tier.rate) || 0;
  const rawAmount = accrualAmount(netBase, rate, settings.maxAccrualPerOrder);

  const orderRef = db.collection('orders').doc(orderId);
  const clientRef = db.collection('cashbackClients').doc(clientKey);
  await db.runTransaction(async (transaction) => {
    const activeLotsQuery = db.collection('cashbackLots').where('clientKey', '==', clientKey).where('status', '==', 'active');
    const [orderSnap, clientSnap, activeLotsSnap] = await Promise.all([
      transaction.get(orderRef),
      transaction.get(clientRef),
      transaction.get(activeLotsQuery)
    ]);
    if (!orderSnap.exists || orderSnap.data().cashbackAccrued) return;
    const client = clientSnap.exists ? clientSnap.data() : { balanceActive: 0, balancePending: 0, debt: 0 };
    const debt = Number(client.debt) || 0;
    let amount = rawAmount;
    let debtOffset = 0;
    if (debt > 0 && amount > 0) { debtOffset = Math.min(debt, amount); amount -= debtOffset; }

    const now = new Date();
    const lotRef = db.collection('cashbackLots').doc();
    if (amount > 0) {
      const activatesAt = new Date(now.getTime() + (Number(settings.activationDays) || 7) * 86400000).toISOString();
      transaction.set(lotRef, {
        clientKey, phone: order.phone, name: order.name || '',
        orderId, orderNumber: order.orderNumber || order.id || orderId,
        amountOriginal: amount, remaining: amount, status: 'pending', rate,
        source: 'order', accruedAt: now.toISOString(), activatesAt, expiresAt: null, test: false, by: actor
      });
      transaction.set(db.collection('cashbackLedger').doc(), {
        clientKey, phone: order.phone, name: order.name || '', type: 'accrual', amount,
        orderId, orderNumber: order.orderNumber || order.id || orderId,
        statusLabel: 'Очікує', comment: '', by: actor, at: FieldValue.serverTimestamp(), test: false, lotId: lotRef.id
      });
      // Нова викуплена покупка поновлює строк дії всього активного залишку клієнта.
      const newExpiry = new Date(now.getTime() + (Number(settings.expiryDays) || 90) * 86400000).toISOString();
      activeLotsSnap.docs.forEach((doc) => transaction.update(doc.ref, { expiresAt: newExpiry }));
    }
    if (debtOffset > 0) {
      transaction.set(db.collection('cashbackLedger').doc(), {
        clientKey, phone: order.phone, name: order.name || '', type: 'debt_offset', amount: debtOffset,
        orderId, orderNumber: order.orderNumber || order.id || orderId,
        statusLabel: 'Погашення боргу', comment: '', by: actor, at: FieldValue.serverTimestamp(), test: false
      });
    }
    transaction.set(clientRef, {
      clientKey, phone: order.phone, name: order.name || '',
      balanceActive: Number(client.balanceActive) || 0,
      balancePending: (Number(client.balancePending) || 0) + amount,
      debt: Math.max(0, debt - debtOffset),
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    transaction.set(orderRef, {
      cashbackAccrued: true, cashbackAccrualAmount: amount, cashbackLotId: amount > 0 ? lotRef.id : ''
    }, { merge: true });
  });
}

const NOVA_POSHTA_CARRIER_PATTERN = /нова\s*пошта|novaposhta|nova\s*poshta/i;

// Тягне актуальний статус ТТН у Новій Пошті й, коли посилку фактично вручено
// (ActualDeliveryDate заповнене), переводить замовлення в «Виконане» тими
// самими правилами складу, що й ручна зміна статусу в адмін-панелі
// (applyStockForStatus) — працює однаково, чи викликано кнопкою вручну, чи
// за розкладом (syncNovaPoshtaTracking нижче).
async function syncOrderTracking(db, config, orderId, actor) {
  const orderRef = db.collection('orders').doc(orderId);
  const snapshot = await orderRef.get();
  if (!snapshot.exists) throw new Error('ORDER_NOT_FOUND');
  const order = snapshot.data();
  const trackingNumber = String(order.tracking_number || order.ttn || '').trim();
  if (!trackingNumber) throw new Error('NO_TRACKING_NUMBER');
  const service = String(order.shipping_service || order.carrier || '');
  if (!NOVA_POSHTA_CARRIER_PATTERN.test(service)) throw new Error('NOT_NOVA_POSHTA');

  const info = await trackDocument(config.novaPoshtaApiKey, trackingNumber, order.phone);
  const trackingPatch = {
    tracking_status: info.status,
    tracking_status_code: info.statusCode,
    tracking_synced_at: FieldValue.serverTimestamp(),
    ...(info.dateCreated ? { shipped_at: info.dateCreated } : {})
  };

  // Автозавершення лише з «Відправлене» — скасоване чи вже завершене
  // замовлення статусом не чіпаємо, хоча сам трекінг все одно оновлюємо.
  if (!info.delivered || order.status !== 'Відправлене') {
    await orderRef.set(trackingPatch, { merge: true });
    return { ...info, autoCompleted: false };
  }

  const items = (Array.isArray(order.items) ? order.items : [])
    .filter((item) => item && item.id && Number(item.qty) > 0)
    .map((item) => ({ productId: item.id, qty: Number(item.qty), sku: item.sku || '' }));
  await db.runTransaction(async (transaction) => {
    const stock = await applyStockForStatus(transaction, db, {
      orderId,
      orderNumber: order.orderNumber || order.id || orderId,
      customerName: order.name,
      items,
      status: 'Виконане',
      site: order.site,
      actor
    });
    transaction.update(orderRef, {
      ...trackingPatch,
      status: 'Виконане',
      reservationState: stock.stage,
      stockWarning: stock.negativeStock.length ? stock.negativeStock.map((n) => `${n.name}: залишок ${n.resultingStock}`) : [],
      updatedAt: FieldValue.serverTimestamp()
    });
    const isAdminActor = typeof actor === 'string' && actor.startsWith('admin:');
    transaction.create(orderRef.collection('history').doc(), {
      summary: `Статус: «Відправлене» → «Виконане» (авто за трекінгом Нової Пошти)`,
      by: isAdminActor ? actor.slice('admin:'.length) : 'система (Нова Пошта)',
      source: isAdminActor ? 'admin' : 'system',
      at: FieldValue.serverTimestamp()
    });
  });
  try {
    await accrueCashback(db, { ...order, cashbackRedeemed: order.cashbackRedeemed }, orderId, actor);
  } catch (error) {
    logger.error('Cashback accrual failed after Nova Poshta auto-complete', { orderId, message: error.message });
  }
  logger.info('Order auto-completed from Nova Poshta tracking', { orderId, trackingNumber });
  return { ...info, autoCompleted: true };
}

async function paymentStatus(response, token, refresh, mono) {
  const tokenSnapshot = await db.collection('paymentPublicTokens').doc(token).get();
  if (!tokenSnapshot.exists) return json(response, 404, { error: 'Платіж не знайдено.' });
  if (tokenSnapshot.data().expiresAt && tokenSnapshot.data().expiresAt.toMillis() < Date.now()) {
    return json(response, 410, { error: 'Посилання на статус платежу більше не діє.' });
  }
  const ref = db.collection('payments').doc(tokenSnapshot.data().paymentId);
  const snapshot = await ref.get();
  if (!snapshot.exists) return json(response, 404, { error: 'Платіж не знайдено.' });
  let payment = snapshot.data();
  if (refresh && ['pending', 'processing', 'cancelling'].includes(payment.status)) {
    let refreshGranted = false;
    await db.runTransaction(async (transaction) => {
      const currentSnapshot = await transaction.get(ref);
      if (!currentSnapshot.exists) return;
      const current = currentSnapshot.data();
      const lastRefresh = current.lastClientRefreshAt && current.lastClientRefreshAt.toMillis ? current.lastClientRefreshAt.toMillis() : 0;
      if (Date.now() - lastRefresh >= 30000) {
        transaction.update(ref, { lastClientRefreshAt: FieldValue.serverTimestamp() });
        refreshGranted = true;
      }
    });
    if (refreshGranted) {
      await syncPaymentStatus({ db, mono, paymentRef: ref });
      payment = (await ref.get()).data();
    }
  }
  json(response, 200, safePayment(payment));
}

async function webhook(request, response, mono, config, pathSecret) {
  const expected = Buffer.from(config.webhookSecret);
  const received = Buffer.from(pathSecret || '');
  if (expected.length !== received.length || !crypto.timingSafeEqual(expected, received)) return json(response, 404, { error: 'Not found' });
  const rawBody = request.rawBody;
  if (!Buffer.isBuffer(rawBody) || rawBody.length > 65536) return json(response, 413, { error: 'Payload too large' });
  const valid = await mono.verifyWebhook(rawBody, request.headers['x-sign']);
  if (!valid) {
    logger.warn('Invalid Monobank webhook signature');
    return json(response, 401, { error: 'Invalid signature' });
  }
  let body;
  try { body = JSON.parse(rawBody.toString('utf8')); } catch (error) { return json(response, 400, { error: 'Invalid JSON' }); }
  logger.info('Monobank webhook received', { invoiceId: body.invoiceId, status: body.status, modifiedDate: body.modifiedDate });
  const invoiceSnapshot = await db.collection('monoInvoices').doc(String(body.invoiceId || '')).get();
  if (!invoiceSnapshot.exists) {
    logger.warn('Webhook invoice is unknown', { invoiceId: body.invoiceId });
    return json(response, 200, { ok: true });
  }
  await syncPaymentStatus({ db, mono, paymentRef: db.collection('payments').doc(invoiceSnapshot.data().paymentId), rawWebhook: body });
  json(response, 200, { ok: true });
}

async function handler(request, response) {
  const config = values();
  const mono = new MonoClient(config.monoToken);
  let path = request.path.replace(/\/$/, '') || '/';
  if (path === '/api') path = '/';
  else if (path.startsWith('/api/')) path = path.slice(4);
  try {
    if (request.method === 'POST' && path.startsWith('/mono/webhook/')) {
      return await webhook(request, response, mono, config, decodeURIComponent(path.slice('/mono/webhook/'.length)));
    }
    if (request.method === 'GET' && path === '/payment-config') {
      return json(response, 200, { invoiceValidity: config.invoiceValidity });
    }
    if (request.method === 'GET' && path === '/np/cities') {
      const items = await searchCities(config.novaPoshtaApiKey, request.query.q);
      return json(response, 200, { items });
    }
    if (request.method === 'GET' && path === '/np/warehouses') {
      const items = await searchWarehouses(config.novaPoshtaApiKey, request.query.cityRef, request.query.q);
      return json(response, 200, { items });
    }
    if (request.method === 'GET' && path.startsWith('/payments/')) {
      const token = path.slice('/payments/'.length);
      if (!/^[a-f0-9]{64}$/.test(token)) return json(response, 400, { error: 'Некоректний токен платежу.' });
      return await paymentStatus(response, token, request.query.refresh === '1', mono);
    }
    if (request.method !== 'POST') return json(response, 405, { error: 'Method not allowed' });
    requireOrigin(request, config);
    const auth = await authenticate(request);
    const ip = clientIp(request);
    if (path === '/orders') {
      await Promise.all([rateLimit('order:uid:' + auth.uid, 10), rateLimit('order:ip:' + ip, 20)]);
      return await createOrder(request, response, auth.uid);
    }
    if (path === '/abandoned') {
      await rateLimit('abandoned:uid:' + auth.uid, 30);
      return await saveAbandoned(request, response, auth.uid);
    }
    if (path === '/abandoned/remove') {
      await rateLimit('abandoned:uid:' + auth.uid, 30);
      return await removeAbandoned(request, response, auth.uid);
    }
    if (path === '/admin/orders/delete') {
      requireAdmin(auth);
      await rateLimit('admin-delete:uid:' + auth.uid, 60);
      return await deleteOrder(request, response, auth);
    }
    const trackingSyncMatch = path.match(/^\/admin\/orders\/([^/]+)\/sync-tracking$/);
    if (trackingSyncMatch) {
      requireAdmin(auth);
      await rateLimit('admin-tracking:uid:' + auth.uid, 60);
      const orderId = decodeURIComponent(trackingSyncMatch[1]);
      const result = await syncOrderTracking(db, config, orderId, 'admin:' + (auth.email || auth.uid));
      return json(response, 200, result);
    }
    if (path === '/payments') {
      await Promise.all([rateLimit('payment:uid:' + auth.uid, 5), rateLimit('payment:ip:' + ip, 10)]);
      const body = request.body || {};
      if (Object.keys(body).some((key) => !['orderId', 'paymentType'].includes(key))) throw new Error('INVALID_BODY');
      if (!/^[0-9a-f]{32}$/i.test(String(body.orderId || ''))) {
        throw new Error('INVALID_BODY');
      }
      const result = await createPayment({
        db,
        mono,
        config,
        uid: auth.uid,
        orderId: String(body.orderId || ''),
        paymentType: String(body.paymentType || '')
      });
      return json(response, 200, result);
    }
    return json(response, 404, { error: 'Not found' });
  } catch (error) {
    if (error.message === 'UNAUTHORIZED') return json(response, 401, { error: 'Потрібна авторизація.' });
    if (error.message === 'INVALID_ORIGIN') return json(response, 403, { error: 'Запит із недозволеного джерела.' });
    const [status, message] = errorCode(error);
    logger.error('API request failed', { path, status, code: error.message, providerStatus: error.status || null });
    return json(response, status, { error: message });
  }
}

exports.api = onRequest({
  region: 'europe-west1',
  secrets: [monoToken, monoWebhookSecret, novaPoshtaApiKey],
  timeoutSeconds: 60,
  memory: '256MiB'
}, handler);

exports.reconcilePayments = onSchedule({
  region: 'europe-west1',
  schedule: 'every 10 minutes',
  secrets: [monoToken, monoWebhookSecret],
  timeoutSeconds: 300,
  memory: '256MiB'
}, async () => {
  const config = values();
  const mono = new MonoClient(config.monoToken);
  const snapshot = await db.collection('payments')
    .where('status', 'in', ['pending', 'processing', 'cancelling'])
    .where('expiresAt', '<=', Timestamp.fromMillis(Date.now() - 120000))
    .limit(100)
    .get();
  for (const doc of snapshot.docs) {
    try {
      const payment = doc.data();
      if (payment.status === 'cancelling' && payment.monoInvoiceId) {
        try {
          await mono.removeInvoice(payment.monoInvoiceId);
          await doc.ref.update({ status: 'cancelled', updatedAt: FieldValue.serverTimestamp() });
        } catch (error) {
          if (error.status === 404) await doc.ref.update({ status: 'cancelled', updatedAt: FieldValue.serverTimestamp() });
          else if (error.status === 400 || error.status === 405) await syncPaymentStatus({ db, mono, paymentRef: doc.ref });
          else throw error;
        }
      } else {
        await syncPaymentStatus({ db, mono, paymentRef: doc.ref });
      }
    } catch (error) {
      logger.error('Scheduled payment reconciliation failed', { paymentId: doc.id, status: error.status || 500 });
    }
  }
});

// Фонова синхронізація трекінгу Нової Пошти: перевіряє відправлені замовлення
// й сама переводить їх у «Виконане», коли НП підтвердила вручення — працює
// незалежно від того, чи хтось відкрив адмін-панель.
exports.syncNovaPoshtaTracking = onSchedule({
  region: 'europe-west1',
  schedule: 'every 30 minutes',
  secrets: [novaPoshtaApiKey],
  timeoutSeconds: 300,
  memory: '256MiB'
}, async () => {
  const config = values();
  if (!config.novaPoshtaApiKey) return;
  const snapshot = await db.collection('orders')
    .where('status', '==', 'Відправлене')
    .limit(200)
    .get();
  for (const doc of snapshot.docs) {
    const order = doc.data();
    const trackingNumber = String(order.tracking_number || order.ttn || '').trim();
    const service = String(order.shipping_service || order.carrier || '');
    if (!trackingNumber || !NOVA_POSHTA_CARRIER_PATTERN.test(service)) continue;
    try {
      await syncOrderTracking(db, config, doc.id, 'sync:novaposhta');
    } catch (error) {
      logger.error('Scheduled Nova Poshta tracking sync failed', { orderId: doc.id, message: error.message });
    }
  }
});

// Сповіщення в Telegram про кожне нове замовлення — спрацьовує на будь-яке
// створення документа в orders, незалежно від того, звідки воно з'явилося
// (чекаут, вебхук Monobank чи вручну з адмін-панелі). Якщо токен/чат не
// налаштовані в секретах, просто нічого не надсилає; помилка Telegram API
// лише логується й не позначає тригер як невдалий (щоб не спамити ретраями).
exports.notifyNewOrder = onDocumentCreated({
  document: 'orders/{orderId}',
  region: 'europe-west1',
  secrets: [telegramBotToken, telegramChatId]
}, async (event) => {
  const order = event.data && event.data.data();
  if (!order) return;
  const token = telegramBotToken.value();
  const chatId = telegramChatId.value();
  if (!token || !chatId) {
    logger.warn('Telegram-сповіщення пропущено: TELEGRAM_BOT_TOKEN або TELEGRAM_CHAT_ID не налаштовано');
    return;
  }
  try {
    await sendTelegramMessage(token, chatId, formatOrderMessage(order));
  } catch (error) {
    logger.error('Не вдалося надіслати Telegram-сповіщення про замовлення', {
      orderId: event.params.orderId,
      message: error.message
    });
  }
});

module.exports.handler = handler;
module.exports.validOrderInput = validOrderInput;
module.exports.validIdempotencyKey = validIdempotencyKey;
module.exports.validAbandonedInput = validAbandonedInput;
