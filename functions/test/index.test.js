'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { validOrderInput, validIdempotencyKey, validAbandonedInput } = require('../src/index');

function baseBody(overrides) {
  return Object.assign({
    contact: { name: 'Іван Петренко', phone: '+380 50 123 45 67', telegram: '@latiao_snack', note: '' },
    delivery: { carrier: 'np', city: 'Київ', branch: '25' },
    paymentMethod: 'online'
  }, overrides);
}

test('accepts a valid Nova Poshta order and requires a Telegram handle', () => {
  const input = validOrderInput(baseBody());
  assert.equal(input.contact.telegram, '@latiao_snack');
  assert.equal(input.delivery.carrier, 'np');
  assert.equal(input.paymentMethod, 'online');
});

test('rejects an order with no payment method, and rejects cash-on-delivery for Ukrposhta', () => {
  assert.throws(() => validOrderInput(baseBody({ paymentMethod: '' })), /INVALID_BODY/);
  assert.throws(() => validOrderInput(baseBody({ paymentMethod: 'cod', delivery: { carrier: 'up', city: 'Львів', branch: '79000', area: 'Львівська', district: 'Львівський' } })), /COD_UNAVAILABLE/);
  const cod = validOrderInput(baseBody({ paymentMethod: 'cod' }));
  assert.equal(cod.paymentMethod, 'cod');
});

test('rejects an order with no Telegram handle', () => {
  assert.throws(() => validOrderInput(baseBody({ contact: { name: 'Іван', phone: '+380 50 123 45 67', telegram: '', note: '' } })), /INVALID_BODY/);
});

test('rejects a malformed Telegram handle', () => {
  assert.throws(() => validOrderInput(baseBody({ contact: { name: 'Іван', phone: '+380 50 123 45 67', telegram: '@a', note: '' } })), /INVALID_BODY/);
});

test('Ukrposhta requires area, district and a 5-digit index as the branch', () => {
  const body = baseBody({ delivery: { carrier: 'up', city: 'Львів', branch: '79000', area: 'Львівська', district: 'Львівський' } });
  const input = validOrderInput(body);
  assert.equal(input.delivery.area, 'Львівська');
  assert.equal(input.delivery.district, 'Львівський');
});

test('rejects Ukrposhta without area/district or with a non-index branch', () => {
  assert.throws(() => validOrderInput(baseBody({ delivery: { carrier: 'up', city: 'Львів', branch: '79000' } })), /INVALID_BODY/);
  assert.throws(() => validOrderInput(baseBody({ delivery: { carrier: 'up', city: 'Львів', branch: 'відділення 1', area: 'Львівська', district: 'Львівський' } })), /INVALID_BODY/);
});

test('idempotency key must be a reasonable opaque token', () => {
  assert.equal(validIdempotencyKey({ idempotencyKey: 'a'.repeat(20) }), 'a'.repeat(20));
  assert.throws(() => validIdempotencyKey({ idempotencyKey: 'short' }), /INVALID_BODY/);
  assert.throws(() => validIdempotencyKey({}), /INVALID_BODY/);
  assert.throws(() => validIdempotencyKey({ idempotencyKey: 'has spaces!!' }), /INVALID_BODY/);
});

test('abandoned-cart input is sanitized and capped', () => {
  const input = validAbandonedInput({
    id: 'AC-TEST-1',
    data: {
      name: 'a'.repeat(200),
      phone: '+380501234567',
      items: [{ id: 'p1', name: 'Товар', price: 100, qty: 999999, packCount: 0 }]
    }
  });
  assert.equal(input.id, 'AC-TEST-1');
  assert.equal(input.data.name.length, 80);
  // Поза межами 1..1000 к-сть повертається до безпечного значення за замовчуванням.
  assert.equal(input.data.items[0].qty, 1);
  assert.equal(input.data.items[0].packCount, 1);
});

test('abandoned-cart id must be a safe short token', () => {
  assert.throws(() => validAbandonedInput({ id: '../etc/passwd', data: {} }), /INVALID_BODY/);
  assert.throws(() => validAbandonedInput({ id: '', data: {} }), /INVALID_BODY/);
});
