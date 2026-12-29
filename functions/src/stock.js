'use strict';

const { FieldValue } = require('firebase-admin/firestore');

// Резерв/списання залишків прив'язані лише до статусу замовлення (працює завжди,
// незалежно від того, чи передано замовлення в KeyCRM):
//  - «Оплачене» / «В обробці»        → активний резерв (фізичний залишок не чіпаємо);
//  - «Відправлене» / «Виконане»      → залишок списується (товар пішов зі складу);
//  - негативний статус (скасування, відмова, не оплачено тощо) → резерв знімається,
//    а якщо залишок уже був списаний — повертається назад у доступний.
const RESERVE_STATUSES = new Set(['Оплачене', 'В обробці']);
const DEDUCT_STATUSES = new Set(['Відправлене', 'Виконане']);
const NEGATIVE_STATUS_PATTERN = /скас|відмов|відхил|не\s*(оплач|забра|отрим|прийняв|викуп|вруч)|неуспіш|помилк|повернен/i;

function stockStageFor(status) {
  const value = String(status || '');
  if (NEGATIVE_STATUS_PATTERN.test(value)) return 'released';
  if (DEDUCT_STATUSES.has(value)) return 'sold';
  if (RESERVE_STATUSES.has(value)) return 'active';
  return 'none';
}

// Фізичне списання («sold») і ручне повернення («returned») ніколи не
// скасовуються автоматично самою зміною статусу: якщо товар уже пішов зі
// складу, посилка вважається фізично відправленою, доки хтось не підтвердить
// протилежне. Статус типу «Не забрано» чи «Скасовано» після відправки лише
// позначає замовлення як таке, що потребує уваги (кнопка «Повернути на
// склад» у адмін-панелі) — автоматично залишок не повертається.
function nextStageFor(desiredStage, currentStage) {
  if (desiredStage === 'sold') return 'sold';
  if (desiredStage === 'active') return 'active';
  if (currentStage === 'sold' || currentStage === 'returned') return currentStage;
  return 'none';
}

function reservationRef(db, orderId, productId) {
  return db.collection('stockReservations').doc(orderId + '_' + productId);
}

function stockFieldOf(product) {
  if (product.stock_total != null) return 'stock_total';
  if (product.stock != null) return 'stock';
  if (product.quantity != null) return 'quantity';
  return 'stock_total';
}

// items: [{ productId, qty, sku }]. Має читати й писати лише в межах переданої
// транзакції — виклик сам нічого не комітить. actor — хто/що викликало зміну
// (для журналу рухів складу): email адміна, або системне джерело на кшталт
// 'webhook:monobank' чи 'order:cod'.
async function applyStockForStatus(transaction, db, { orderId, orderNumber, customerName, items, status, site, actor }) {
  const desiredStage = stockStageFor(status);
  const validItems = (items || []).filter((item) => item && item.productId && Number(item.qty) > 0);
  if (!validItems.length) return { stage: desiredStage, negativeStock: [] };

  const reservationRefs = validItems.map((item) => reservationRef(db, orderId, item.productId));
  const reservationSnapshots = await transaction.getAll(...reservationRefs);
  const productIds = [...new Set(validItems.map((item) => item.productId))];
  const productRefs = productIds.map((id) => db.collection('products').doc(id));
  const productSnapshots = productRefs.length ? await transaction.getAll(...productRefs) : [];
  const productById = new Map(productSnapshots.map((snapshot) => [snapshot.id, snapshot]));

  // Перехід рахуємо на рівні кожної позиції (кількість і стан беремо з її
  // власного документа резерву), бо саме туди прив'язана фактична к-сть.
  const perItem = validItems.map((item, index) => {
    const snapshot = reservationSnapshots[index];
    const existing = snapshot.exists ? snapshot.data() : null;
    const currentStage = existing ? existing.status : 'none';
    const existingQty = existing ? Number(existing.quantity) || 0 : 0;
    const nextStage = nextStageFor(desiredStage, currentStage);
    const oldSold = currentStage === 'sold';
    const newSold = nextStage === 'sold';
    // Повторна зміна статусу в межах того самого стану (sold→sold, active→active)
    // дає дельту 0 — списання чи резерв не подвоюються.
    const stockDelta = (oldSold ? existingQty : 0) - (newSold ? item.qty : 0);
    return { item, ref: reservationRefs[index], existing, currentStage, nextStage, stockDelta };
  });

  const productDeltas = new Map();
  perItem.forEach(({ item, stockDelta }) => {
    if (!stockDelta) return;
    productDeltas.set(item.productId, (productDeltas.get(item.productId) || 0) + stockDelta);
  });

  const negativeStock = [];
  const movements = [];
  productDeltas.forEach((delta, productId) => {
    const snapshot = productById.get(productId);
    if (!snapshot || !snapshot.exists) return;
    const data = snapshot.data();
    const field = stockFieldOf(data);
    transaction.update(snapshot.ref, { [field]: FieldValue.increment(delta) });
    const resulting = Number(data[field] || 0) + delta;
    if (resulting < 0) negativeStock.push({ productId, name: data.name || data.title || productId, resultingStock: resulting });
    const sourceItem = validItems.find((candidate) => candidate.productId === productId);
    movements.push({
      productId,
      sku: (sourceItem && sourceItem.sku) || '',
      name: data.name || data.title || productId,
      stockDelta: delta,
      resultingStock: resulting
    });
  });

  perItem.forEach(({ item, ref, existing, nextStage }) => {
    if (nextStage === 'none') {
      if (existing) transaction.delete(ref);
      return;
    }
    transaction.set(ref, {
      orderId,
      productId: item.productId,
      sku: item.sku || '',
      quantity: item.qty,
      status: nextStage,
      site: site || 'latiao-snack',
      order: { orderNumber: orderNumber || '', name: customerName || '' },
      updatedAt: FieldValue.serverTimestamp(),
      ...(existing ? {} : { createdAt: FieldValue.serverTimestamp() })
    }, { merge: true });
  });

  movements.forEach((movement) => {
    transaction.set(db.collection('stockMovements').doc(), {
      ...movement,
      orderId,
      orderNumber: orderNumber || '',
      action: movement.stockDelta < 0 ? 'Списано' : 'Повернуто (зміна статусу)',
      by: actor || 'system',
      at: FieldValue.serverTimestamp()
    });
  });

  const stage = perItem.some((p) => p.nextStage === 'sold') ? 'sold'
    : perItem.some((p) => p.nextStage === 'active') ? 'active'
    : perItem.some((p) => p.nextStage === 'returned') ? 'returned'
    : 'none';

  return { stage, negativeStock };
}

module.exports = {
  applyStockForStatus,
  stockStageFor,
  nextStageFor,
  reservationRef,
  stockFieldOf,
  RESERVE_STATUSES,
  DEDUCT_STATUSES,
  NEGATIVE_STATUS_PATTERN
};
