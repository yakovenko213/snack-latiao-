'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { clientKeyFromPhone, tierFor, activePromoRate, accrualAmount, DEFAULT_SETTINGS } = require('../src/cashback');

test('clientKeyFromPhone normalizes to last 9 digits regardless of format', () => {
  assert.equal(clientKeyFromPhone('+380 67 123 45 67'), '671234567');
  assert.equal(clientKeyFromPhone('0671234567'), '671234567');
  assert.equal(clientKeyFromPhone(''), '');
});

test('tierFor picks the highest threshold the sum reaches', () => {
  assert.equal(tierFor(DEFAULT_SETTINGS.tiers, 0).id, 'start');
  assert.equal(tierFor(DEFAULT_SETTINGS.tiers, 1499).id, 'start');
  assert.equal(tierFor(DEFAULT_SETTINGS.tiers, 1500).id, 'regular');
  assert.equal(tierFor(DEFAULT_SETTINGS.tiers, 3999).id, 'regular');
  assert.equal(tierFor(DEFAULT_SETTINGS.tiers, 4000).id, 'fan');
  assert.equal(tierFor(DEFAULT_SETTINGS.tiers, 1000000).id, 'fan');
});

test('activePromoRate only applies inside its date window', () => {
  const settings = { ...DEFAULT_SETTINGS, promoRate: 0.10, promoStartAt: '2026-01-01', promoEndAt: '2026-01-07' };
  assert.equal(activePromoRate(settings, new Date('2026-01-03T12:00:00')), 0.10);
  assert.equal(activePromoRate(settings, new Date('2025-12-31T12:00:00')), null);
  assert.equal(activePromoRate(settings, new Date('2026-01-08T00:00:01')), null);
  assert.equal(activePromoRate(DEFAULT_SETTINGS, new Date()), null);
});

test('accrualAmount: 540 грн при ставці 5% дає 27 бонусів', () => {
  assert.equal(accrualAmount(540, 0.05, 300), 27);
});

test('accrualAmount rounds down and never exceeds the per-order cap', () => {
  assert.equal(accrualAmount(19, 0.05, 300), 0);
  assert.equal(accrualAmount(100000, 0.07, 300), 300);
  assert.equal(accrualAmount(-50, 0.05, 300), 0);
});
