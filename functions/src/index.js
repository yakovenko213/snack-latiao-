'use strict';

const crypto = require('node:crypto');
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { FieldValue, Timestamp, getFirestore } = require('firebase-admin/firestore');
const { logger } = require('firebase-functions');
const { onRequest } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { monoToken, monoWebhookSecret, novaPoshtaApiKey, values } = require('./config');
const { MonoClient, MonoError } = require('./mono');
const { NovaPoshtaError, searchCities, searchWarehouses, trackDocument } = require('./novaposhta');
const { calculateOrder } = require('./pricing');
const { createPayment, safePayment, syncPaymentStatus } = require('./payments');
const { applyStockForStatus } = require('./stock');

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
  const pricing = await calculateOrder(db, request.body.items, request.body.promoCode);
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
    createdAt: FieldValue.serverTimestamp()
  };
  const stockItems = mirrorOrder.items.map((item) => ({ productId: item.id, qty: item.qty, sku: item.sku }));
  try {
    await db.runTransaction(async (transaction) => {
      const stock = await applyStockForStatus(transaction, db, {
        orderId: id,
        orderNumber,
        customerName: mirrorOrder.name,
        items: stockItems,
        status: mirrorOrder.status,
        actor: 'order:cod'
      });
      mirrorOrder.reservationState = stock.stage;
      transaction.create(db.collection('checkoutOrders').doc(id), order);
      transaction.create(db.collection('orders').doc(id), mirrorOrder);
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
  });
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

module.exports.handler = handler;
module.exports.validOrderInput = validOrderInput;
module.exports.validIdempotencyKey = validIdempotencyKey;
module.exports.validAbandonedInput = validAbandonedInput;
