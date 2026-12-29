'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const test = require('node:test');
const { MonoClient, MonoError } = require('../src/mono');

function response(status, payload) {
  return { ok: status >= 200 && status < 300, status, text: async () => payload == null ? '' : JSON.stringify(payload) };
}

test('retries only retryable Monobank failures', async () => {
  let calls = 0;
  const client = new MonoClient('secret', {
    maxRetries: 2,
    fetch: async () => {
      calls += 1;
      return calls === 1 ? response(429, { errText: 'rate limit' }) : response(200, { invoiceId: 'invoice', pageUrl: 'https://pay.example' });
    }
  });
  const result = await client.createInvoice({ amount: 10000 });
  assert.equal(result.invoiceId, 'invoice');
  assert.equal(calls, 2);
});

test('does not retry invalid token', async () => {
  let calls = 0;
  const client = new MonoClient('bad', { maxRetries: 2, fetch: async () => { calls += 1; return response(403, {}); } });
  await assert.rejects(() => client.getInvoiceStatus('x'), (error) => error instanceof MonoError && error.status === 403);
  assert.equal(calls, 1);
});

test('does not retry ambiguous network failure while creating an invoice', async () => {
  let calls = 0;
  const client = new MonoClient('secret', {
    maxRetries: 2,
    fetch: async () => { calls += 1; throw new TypeError('connection reset'); }
  });
  await assert.rejects(() => client.createInvoice({ amount: 10000 }), MonoError);
  assert.equal(calls, 1);
});

test('verifies ECDSA signature against exact raw bytes', async () => {
  const keys = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const body = Buffer.from('{"status":"success"}');
  const signature = crypto.sign('sha256', body, keys.privateKey).toString('base64');
  const client = new MonoClient('secret');
  const publicKey = keys.publicKey.export({ type: 'spki', format: 'pem' });
  client.getPublicKey = async () => publicKey;
  assert.equal(await client.verifyWebhook(body, signature), true);
  assert.equal(await client.verifyWebhook(Buffer.from('{"status":"processing"}'), signature), false);
});
