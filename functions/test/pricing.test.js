'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { allocateBasket, discountFor, productLine, validateCartItems } = require('../src/pricing');

test('uses Firestore product prices instead of client prices', () => {
  const line = productLine('p1', { qty: 3, packCount: 2 }, {
    name: 'Snack',
    price: 79,
    variants: [{ count: 2, price: 145, enabled: true }]
  });
  assert.equal(line.total, 22400);
  assert.equal(line.basePrice, 7900);
  assert.equal(line.packPrice, 14500);
});

test('rejects arbitrary product fields and invalid quantities', () => {
  assert.deepEqual(validateCartItems([{ productId: 'p1', qty: 2, packCount: 1, price: 1 }]), [{ productId: 'p1', qty: 2, packCount: 1 }]);
  assert.throws(() => validateCartItems([{ productId: 'p1', qty: -1 }]), /INVALID_CART/);
});

test('allocates discount while preserving exact invoice total', () => {
  const lines = [{ productId: 'a', name: 'A', qty: 2, total: 10001 }, { productId: 'b', name: 'B', qty: 1, total: 5000 }];
  const discount = discountFor({ type: 'percent', value: 10 }, 15001);
  const basket = allocateBasket(lines, discount);
  assert.equal(basket.reduce((sum, item) => sum + item.total, 0), 15001 - discount);
});

test('discountFor: percent, fixed (у грн → копійки) та free_shipping', () => {
  assert.equal(discountFor({ type: 'percent', value: 10 }, 15001), 1500);
  assert.equal(discountFor({ type: 'fixed', value: 50 }, 15001), 5000);
  assert.equal(discountFor({ type: 'free_shipping', value: 0 }, 15001), 0);
  assert.equal(discountFor(null, 15001), 0);
});

test('discountFor: maxDiscountAmount обмежує знижку, а сама знижка не перевищує суму замовлення', () => {
  assert.equal(discountFor({ type: 'percent', value: 50, maxDiscountAmount: 30 }, 15001), 3000);
  assert.equal(discountFor({ type: 'fixed', value: 500 }, 10000), 10000);
});
