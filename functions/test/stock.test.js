'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { stockStageFor, stockFieldOf, nextStageFor } = require('../src/stock');

test('reserve statuses hold stock without touching the physical total', () => {
  assert.equal(stockStageFor('Оплачене'), 'active');
  assert.equal(stockStageFor('В обробці'), 'active');
});

test('shipped/done statuses deduct the physical total', () => {
  assert.equal(stockStageFor('Відправлене'), 'sold');
  assert.equal(stockStageFor('Виконане'), 'sold');
});

test('negative statuses release the reservation and restore stock', () => {
  ['Скасоване', 'Скасовано', 'Відмова', 'Не оплачено', 'Не забрано'].forEach((status) => {
    assert.equal(stockStageFor(status), 'released');
  });
});

test('any other or empty status means no reservation at all', () => {
  assert.equal(stockStageFor('Очікує оплати'), 'none');
  assert.equal(stockStageFor('Новий (спрощене)'), 'none');
  assert.equal(stockStageFor(''), 'none');
  assert.equal(stockStageFor(undefined), 'none');
});

test('picks the existing stock field in the same priority admin.html reads it', () => {
  assert.equal(stockFieldOf({ stock_total: 10, stock: 5 }), 'stock_total');
  assert.equal(stockFieldOf({ stock: 5, quantity: 2 }), 'stock');
  assert.equal(stockFieldOf({ quantity: 2 }), 'quantity');
  assert.equal(stockFieldOf({}), 'stock_total');
});

test('nextStageFor: reserving and selling always win, regardless of history', () => {
  ['none', 'active', 'sold', 'returned'].forEach((current) => {
    assert.equal(nextStageFor('active', current), 'active');
    assert.equal(nextStageFor('sold', current), 'sold');
  });
});

test('nextStageFor: cancelling before shipment clears the reservation with no trace', () => {
  assert.equal(nextStageFor('released', 'none'), 'none');
  assert.equal(nextStageFor('released', 'active'), 'none');
  assert.equal(nextStageFor('none', 'active'), 'none');
});

test('nextStageFor: cancelling or "not picked up" after shipment never auto-returns stock', () => {
  assert.equal(nextStageFor('released', 'sold'), 'sold');
  assert.equal(nextStageFor('none', 'sold'), 'sold');
});

test('nextStageFor: once manually returned, a negative status keeps it returned', () => {
  assert.equal(nextStageFor('released', 'returned'), 'returned');
  assert.equal(nextStageFor('none', 'returned'), 'returned');
});
