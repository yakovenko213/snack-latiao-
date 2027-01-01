'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { formatOrderMessage, escapeHtml } = require('../src/telegram');

test('escapeHtml нейтралізує спецсимволи Telegram HTML-розмітки', () => {
  assert.equal(escapeHtml('<script>&"\'</script>'), '&lt;script&gt;&amp;"\'&lt;/script&gt;');
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml(undefined), '');
});

test('formatOrderMessage включає номер, контакти, товари й суму', () => {
  const order = {
    orderNumber: 'AB12CD34',
    name: 'Іван <Тест>',
    phone: '+380671234567',
    telegram: '@ivan',
    carrier: 'Нова Пошта',
    city: 'Київ',
    branch: '5',
    payment: 'online',
    items: [{ name: 'Латяо стрічка', qty: 2, price: 80 }],
    promo: 'SALE10',
    discount: 16,
    total: 144
  };
  const message = formatOrderMessage(order);
  assert.match(message, /Нове замовлення №AB12CD34/);
  assert.match(message, /Іван &lt;Тест&gt;/);
  assert.match(message, /\+380671234567/);
  assert.match(message, /@ivan/);
  assert.match(message, /2 × Латяо стрічка — 160 грн/);
  assert.match(message, /SALE10/);
  assert.match(message, /Разом: 144 грн/);
});

test('formatOrderMessage не падає на порожньому замовленні', () => {
  assert.doesNotThrow(() => formatOrderMessage({}));
});
