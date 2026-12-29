'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { monoStatus, shouldApplyStatus } = require('../src/payments');

test('maps Monobank statuses to the payment state machine', () => {
  assert.equal(monoStatus('created'), 'pending');
  assert.equal(monoStatus('processing'), 'processing');
  assert.equal(monoStatus('success'), 'success');
  assert.equal(monoStatus('expired'), 'expired');
});

test('never regresses success to an older processing event', () => {
  const successDate = new Date('2026-01-01T10:00:05Z');
  const processingDate = new Date('2026-01-01T10:00:01Z');
  assert.equal(shouldApplyStatus('success', 'processing', successDate, processingDate), false);
  assert.equal(shouldApplyStatus('success', 'processing', successDate, new Date('2026-01-01T10:00:06Z')), false);
});

test('allows success and a later reversal', () => {
  const before = new Date('2026-01-01T10:00:01Z');
  const after = new Date('2026-01-01T10:00:05Z');
  assert.equal(shouldApplyStatus('processing', 'success', before, after), true);
  assert.equal(shouldApplyStatus('success', 'reversed', before, after), true);
  assert.equal(shouldApplyStatus('reversed', 'success', before, after), false);
});

test('does not resurrect cancelled or expired invoices', () => {
  const before = new Date('2026-01-01T10:00:01Z');
  const after = new Date('2026-01-01T10:00:05Z');
  assert.equal(shouldApplyStatus('cancelled', 'pending', before, after), false);
  assert.equal(shouldApplyStatus('expired', 'processing', before, after), false);
  assert.equal(shouldApplyStatus('cancelling', 'pending', before, after), true);
  assert.equal(shouldApplyStatus('cancelling', 'expired', before, after), true);
});

test('rejects missing provider timestamps and unknown statuses', () => {
  assert.equal(monoStatus('unexpected'), null);
  assert.equal(shouldApplyStatus('pending', 'success', null, null), false);
});
