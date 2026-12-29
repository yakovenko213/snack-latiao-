'use strict';

const crypto = require('node:crypto');

const BASE_URL = 'https://api.monobank.ua/api/merchant';
const RETRYABLE = new Set([429, 500]);

class MonoError extends Error {
  constructor(message, status, details) {
    super(message);
    this.name = 'MonoError';
    this.status = status || 502;
    this.details = details || null;
    this.retryable = RETRYABLE.has(status);
  }
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class MonoClient {
  constructor(token, options) {
    this.token = token;
    this.fetch = options && options.fetch || global.fetch;
    this.timeoutMs = options && options.timeoutMs || 10000;
    this.maxRetries = !options || options.maxRetries == null ? 2 : options.maxRetries;
    this.publicKey = null;
  }

  async request(path, options) {
    const method = options && options.method || 'GET';
    const body = options && options.body;
    const retryNetwork = !options || options.retryNetwork !== false;
    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const response = await this.fetch(BASE_URL + path, {
          method,
          headers: {
            'X-Token': this.token,
            Accept: 'application/json',
            ...(body ? { 'Content-Type': 'application/json' } : {})
          },
          body: body ? JSON.stringify(body) : undefined,
          signal: controller.signal
        });
        const text = await response.text();
        let payload = null;
        if (text) {
          try { payload = JSON.parse(text); } catch (error) { payload = { message: text.slice(0, 300) }; }
        }
        if (response.ok) return payload || {};
        const error = new MonoError('Monobank API request failed', response.status, payload);
        if (!error.retryable || attempt === this.maxRetries) throw error;
      } catch (error) {
        const retryableNetworkError = retryNetwork && (error.name === 'AbortError' || error instanceof TypeError);
        if ((!retryableNetworkError && !(error instanceof MonoError && error.retryable)) || attempt === this.maxRetries) {
          if (error instanceof MonoError) throw error;
          throw new MonoError('Monobank API is unavailable', 502, { cause: error.name });
        }
      } finally {
        clearTimeout(timeout);
      }
      await wait(250 * (2 ** attempt));
    }
    throw new MonoError('Monobank API is unavailable', 502);
  }

  createInvoice(payload) {
    // Explicit HTTP 429/500 responses are retried as required by the API contract.
    // Ambiguous network failures are not retried because invoice creation is non-idempotent.
    return this.request('/invoice/create', { method: 'POST', body: payload, retryNetwork: false });
  }

  getInvoiceStatus(invoiceId) {
    return this.request('/invoice/status?invoiceId=' + encodeURIComponent(invoiceId));
  }

  removeInvoice(invoiceId) {
    return this.request('/invoice/remove', { method: 'POST', body: { invoiceId } });
  }

  cancelPayment(invoiceId, extRef, amount, items) {
    return this.request('/invoice/cancel', {
      method: 'POST',
      body: { invoiceId, extRef, ...(amount ? { amount } : {}), ...(items ? { items } : {}) }
    });
  }

  async getPublicKey(forceRefresh) {
    if (this.publicKey && !forceRefresh) return this.publicKey;
    const response = await this.request('/pubkey');
    if (!response.key) throw new MonoError('Monobank public key is missing', 502);
    this.publicKey = Buffer.from(response.key, 'base64').toString('utf8');
    return this.publicKey;
  }

  async verifyWebhook(rawBody, signatureBase64) {
    if (!Buffer.isBuffer(rawBody) || !signatureBase64) return false;
    const signature = Buffer.from(signatureBase64, 'base64');
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const publicKey = await this.getPublicKey(attempt === 1);
      if (crypto.verify('sha256', rawBody, publicKey, signature)) return true;
    }
    return false;
  }
}

module.exports = { MonoClient, MonoError };
