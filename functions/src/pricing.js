'use strict';

const DEFAULT_PROMOS = Object.freeze({
  LATIAO10: { type: 'percent', value: 10 },
  LATIAO15: { type: 'percent', value: 15 },
  GOSTRO50: { type: 'fixed', value: 5000 }
});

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

function discountFor(code, subtotal, promos) {
  if (!code) return 0;
  const promo = (promos || DEFAULT_PROMOS)[String(code).toUpperCase()];
  if (!promo) throw new Error('INVALID_PROMO');
  const discount = promo.type === 'percent'
    ? Math.round(subtotal * Number(promo.value) / 100)
    : Number(promo.value);
  return Math.max(0, Math.min(subtotal, Math.round(discount)));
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

async function calculateOrder(db, rawItems, promoCode) {
  const items = validateCartItems(rawItems);
  const refs = items.map((item) => db.collection('products').doc(item.productId));
  const snapshots = await db.getAll(...refs);
  const lines = snapshots.map((snapshot, index) => {
    if (!snapshot.exists) throw new Error('PRODUCT_UNAVAILABLE');
    return productLine(snapshot.id, items[index], snapshot.data());
  });
  const subtotal = lines.reduce((sum, line) => sum + line.total, 0);
  const configSnapshot = await db.collection('config').doc('payment').get();
  const promos = configSnapshot.exists && configSnapshot.data().promoCodes || DEFAULT_PROMOS;
  const discount = discountFor(promoCode, subtotal, promos);
  const total = subtotal - discount;
  if (total < 10000) throw new Error('ORDER_MINIMUM');
  return { lines, subtotal, discount, total, basketOrder: allocateBasket(lines, discount) };
}

module.exports = {
  DEFAULT_PROMOS,
  allocateBasket,
  calculateOrder,
  discountFor,
  productLine,
  toCents,
  validateCartItems
};
