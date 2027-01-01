'use strict';

const { clientKeyFromPhone } = require('./cashback');

const DEFAULT_PROMOS = Object.freeze({
  LATIAO10: { type: 'percent', value: 10 },
  LATIAO15: { type: 'percent', value: 15 },
  GOSTRO50: { type: 'fixed', value: 5000 }
});

const PROMO_CODE_PATTERN = /^[A-Z0-9]{3,20}$/;

function toCents(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw new Error('Invalid product price');
  return Math.round(number * 100);
}

function validateCartItems(items) {
  if (!Array.isArray(items) || !items.length || items.length > 50) throw new Error('INVALID_CART');
  return items.map((item) => {
    const productId = String(item && item.productId || '');
    const qty = Number(item && item.qty);
    const packCount = Number(item && item.packCount || 1);
    if (!/^[A-Za-z0-9_-]{1,160}$/.test(productId) || !Number.isInteger(qty) || qty < 1 || qty > 1000 || !Number.isInteger(packCount) || packCount < 1 || packCount > 1000) {
      throw new Error('INVALID_CART');
    }
    return { productId, qty, packCount };
  });
}

function productLine(productId, requested, product) {
  const basePrice = toCents(product.price);
  if (basePrice <= 0) throw new Error('PRODUCT_UNAVAILABLE');
  const rawStock = product.stock != null ? product.stock : product.quantity;
  if (rawStock != null && Number.isFinite(Number(rawStock)) && requested.qty > Number(rawStock)) {
    throw new Error('PRODUCT_UNAVAILABLE');
  }
  let packPrice = 0;
  if (requested.packCount > 1) {
    const variants = Array.isArray(product.variants) ? product.variants : [];
    const variant = variants.find((item) => item && item.enabled !== false && Number(item.count) === requested.packCount);
    if (!variant) throw new Error('PRODUCT_VARIANT_UNAVAILABLE');
    packPrice = toCents(variant.price);
    if (packPrice <= 0) throw new Error('PRODUCT_VARIANT_UNAVAILABLE');
  }
  const packs = requested.packCount > 1 ? Math.floor(requested.qty / requested.packCount) : 0;
  const remainder = requested.packCount > 1 ? requested.qty - packs * requested.packCount : requested.qty;
  const total = packs * packPrice + remainder * basePrice;
  const image = (Array.isArray(product.images) ? product.images[0] : '') || product.image || product.imageUrl || '';
  return {
    productId,
    name: String(product.name || 'Товар').slice(0, 120),
    article: String(product.article || '').slice(0, 64),
    image: String(image).slice(0, 2000),
    qty: requested.qty,
    packCount: requested.packCount,
    basePrice,
    packPrice,
    total
  };
}

// Промокод-запис із Firestore (promoCodes/{CODE}): type percent|fixed|free_shipping,
// value у % (percent) або грн (fixed), maxDiscountAmount/minOrderTotal у грн.
// free_shipping нічого не віднімає від суми — доставки як окремої вартості в
// розрахунку замовлення немає (просто "Безкоштовна доставка від 1100 грн" текстом
// на сайті), тому код лише ставить прапорець order.freeShipping для менеджера.
function discountFor(promo, subtotal) {
  if (!promo || promo.type === 'free_shipping') return 0;
  const raw = promo.type === 'percent'
    ? Math.round(subtotal * Number(promo.value) / 100)
    : Math.round(Number(promo.value) * 100);
  const cap = promo.maxDiscountAmount != null && promo.maxDiscountAmount !== ''
    ? Math.round(Number(promo.maxDiscountAmount) * 100)
    : null;
  const capped = cap != null ? Math.min(raw, cap) : raw;
  return Math.max(0, Math.min(subtotal, capped));
}

async function resolvePromo(db, rawCode) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return null;
  if (!PROMO_CODE_PATTERN.test(code)) throw new Error('INVALID_PROMO');
  const snapshot = await db.collection('promoCodes').doc(code).get();
  if (!snapshot.exists || snapshot.data().active === false) throw new Error('INVALID_PROMO');
  return { code, ...snapshot.data() };
}

function checkPromoApplicable(promo, subtotal) {
  if (promo.minOrderTotal != null && promo.minOrderTotal !== '' && subtotal < Math.round(Number(promo.minOrderTotal) * 100)) {
    throw new Error('PROMO_MIN_ORDER');
  }
}

function checkPromoUsage(promo, usedCount, customerUsedCount) {
  if (promo.maxUses != null && promo.maxUses !== '' && Number(usedCount || 0) >= Number(promo.maxUses)) {
    throw new Error('PROMO_LIMIT_REACHED');
  }
  if (promo.usesPerCustomer != null && promo.usesPerCustomer !== '' && Number(customerUsedCount || 0) >= Number(promo.usesPerCustomer)) {
    throw new Error('PROMO_LIMIT_REACHED');
  }
}

function allocateBasket(lines, discount) {
  let remainingDiscount = discount;
  return lines.map((line, index) => {
    const lineDiscount = index === lines.length - 1
      ? remainingDiscount
      : Math.min(remainingDiscount, Math.round(discount * line.total / lines.reduce((sum, item) => sum + item.total, 0)));
    remainingDiscount -= lineDiscount;
    const total = line.total - lineDiscount;
    return {
      name: (line.name + ' × ' + line.qty + ' шт').slice(0, 150),
      qty: 1,
      sum: total,
      total,
      unit: 'позиція',
      code: line.productId.slice(0, 64)
    };
  });
}

async function calculateOrder(db, rawItems, promoCode, phone) {
  const items = validateCartItems(rawItems);
  const refs = items.map((item) => db.collection('products').doc(item.productId));
  const snapshots = await db.getAll(...refs);
  const lines = snapshots.map((snapshot, index) => {
    if (!snapshot.exists) throw new Error('PRODUCT_UNAVAILABLE');
    return productLine(snapshot.id, items[index], snapshot.data());
  });
  const subtotal = lines.reduce((sum, line) => sum + line.total, 0);

  let promo = null;
  if (promoCode) {
    promo = await resolvePromo(db, promoCode);
    checkPromoApplicable(promo, subtotal);
    const phoneKey = clientKeyFromPhone(phone);
    const usageSnapshot = phoneKey ? await db.collection('promoUsage').doc(promo.code + '_' + phoneKey).get() : null;
    checkPromoUsage(promo, promo.usedCount, usageSnapshot && usageSnapshot.exists ? usageSnapshot.data().count : 0);
  }
  const discount = promo ? discountFor(promo, subtotal) : 0;
  const total = subtotal - discount;
  if (total < 10000) throw new Error('ORDER_MINIMUM');
  return {
    lines,
    subtotal,
    discount,
    total,
    basketOrder: allocateBasket(lines, discount),
    promo: promo ? { code: promo.code, type: promo.type, freeShipping: promo.type === 'free_shipping' } : null
  };
}

module.exports = {
  DEFAULT_PROMOS,
  allocateBasket,
  calculateOrder,
  checkPromoApplicable,
  checkPromoUsage,
  discountFor,
  productLine,
  resolvePromo,
  toCents,
  validateCartItems
};
