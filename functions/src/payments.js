'use strict';

const crypto = require('node:crypto');
const { FieldValue, Timestamp } = require('firebase-admin/firestore');
const { logger } = require('firebase-functions');
const { applyStockForStatus } = require('./stock');

const ACTIVE_STATUSES = ['pending', 'processing', 'cancelling'];
const TERMINAL_STATUSES = new Set(['success', 'failure', 'expired', 'cancelled', 'reversed']);

function publicToken() {
  return crypto.randomBytes(32).toString('hex');
}

function monoStatus(status) {
  return ({
    created: 'pending',
    processing: 'processing',
    success: 'success',
    failure: 'failure',
    expired: 'expired',
    reversed: 'reversed'
  })[status] || null;
}

function asDate(value) {
  if (!value) return null;
  if (value.toDate) return value.toDate();
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function shouldApplyStatus(currentStatus, nextStatus, currentModified, incomingModified) {
  if (!nextStatus || !(incomingModified instanceof Date) || Number.isNaN(incomingModified.getTime())) return false;
  if (currentModified && incomingModified.getTime() < currentModified.getTime()) return false;
  if (currentStatus === 'success') return nextStatus === 'success' || nextStatus === 'reversed';
  if (TERMINAL_STATUSES.has(currentStatus)) return currentStatus === nextStatus;
  // If invalidation fails, the authoritative provider status must release the
  // recoverable cancelling state back to active or terminal processing.
  if (currentStatus === 'cancelling') return true;
  return true;
}

function safePayment(payment) {
  return {
    status: payment.status,
    paymentType: payment.paymentType,
    amount: payment.amount,
    currency: payment.currency,
    orderNumber: payment.orderNumber,
    paidAt: payment.paidAt && asDate(payment.paidAt).toISOString() || null,
    expiresAt: payment.expiresAt && asDate(payment.expiresAt).toISOString() || null,
    failureReason: payment.status === 'failure' ? 'Платіж не завершено' : null
  };
}

async function acquirePaymentLock(db, orderRef, uid) {
  const lockToken = crypto.randomUUID();
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(orderRef);
    if (!snapshot.exists) throw new Error('ORDER_NOT_FOUND');
    const order = snapshot.data();
    if (order.ownerUid !== uid) throw new Error('ORDER_FORBIDDEN');
    const lockUntil = asDate(order.paymentLockUntil);
    if (lockUntil && lockUntil.getTime() > Date.now()) throw new Error('PAYMENT_BUSY');
    transaction.update(orderRef, {
      paymentLockToken: lockToken,
      paymentLockUntil: Timestamp.fromMillis(Date.now() + 120000)
    });
  });
  return lockToken;
}

async function releasePaymentLock(db, orderRef, lockToken) {
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(orderRef);
    if (snapshot.exists && snapshot.data().paymentLockToken === lockToken) {
      transaction.update(orderRef, {
        paymentLockToken: FieldValue.delete(),
        paymentLockUntil: FieldValue.delete()
      });
    }
  });
}

async function createPayment({ db, mono, config, uid, orderId, paymentType }) {
  if (paymentType !== 'full') throw new Error('INVALID_PAYMENT_TYPE');
  const orderRef = db.collection('checkoutOrders').doc(orderId);
  const lockToken = await acquirePaymentLock(db, orderRef, uid);
  try {
    const initialOrderSnapshot = await orderRef.get();
    const initialOrder = initialOrderSnapshot.data();
    const initialRemaining = initialOrder.totalCents - Number(initialOrder.paidAmountCents || 0);
    if (initialRemaining <= 0 || initialOrder.status === 'paid') throw new Error('ORDER_ALREADY_PAID');
    // «При отриманні» не створює рахунок Monobank узагалі (без передоплати);
    // якщо замовлення все ж позначене як cod, рахунок тут створювати не можна.
    if (initialOrder.paymentMethod !== 'online') throw new Error('INVALID_PAYMENT_TYPE');

    const activeSnapshot = await db.collection('payments')
      .where('orderId', '==', orderId)
      .where('status', 'in', ACTIVE_STATUSES)
      .get();
    const now = Date.now();
    const active = activeSnapshot.docs.map((doc) => ({ id: doc.id, ref: doc.ref, ...doc.data() }));
    const reusable = active.find((payment) => ['pending', 'processing'].includes(payment.status)
      && payment.paymentType === paymentType
      && asDate(payment.expiresAt) && asDate(payment.expiresAt).getTime() > now
      && payment.pageUrl);
    if (reusable) {
      return { pageUrl: reusable.pageUrl, publicToken: reusable.publicToken, reused: true };
    }

    for (const payment of active) {
      let currentPayment = null;
      await db.runTransaction(async (transaction) => {
        const currentSnapshot = await transaction.get(payment.ref);
        if (!currentSnapshot.exists) return;
        const current = currentSnapshot.data();
        if (current.status === 'success') throw new Error('PAYMENT_BUSY');
        if (!ACTIVE_STATUSES.includes(current.status)) return;
        currentPayment = current;
        if (current.monoInvoiceId) transaction.update(payment.ref, { status: 'cancelling', updatedAt: FieldValue.serverTimestamp() });
      });
      if (!currentPayment) continue;
      if (currentPayment.monoInvoiceId) {
        try {
          await mono.removeInvoice(currentPayment.monoInvoiceId);
        } catch (error) {
          if (error.status !== 404) throw error;
        }
      }
      await payment.ref.update({ status: 'cancelled', updatedAt: FieldValue.serverTimestamp() });
    }

    const id = crypto.randomUUID();
    const token = publicToken();
    const expiresAt = Timestamp.fromMillis(now + config.invoiceValidity * 1000);
    const paymentRef = db.collection('payments').doc(id);
    const tokenRef = db.collection('paymentPublicTokens').doc(token);
    let order;
    let remaining;
    let amount;
    await db.runTransaction(async (transaction) => {
      const currentOrderSnapshot = await transaction.get(orderRef);
      if (!currentOrderSnapshot.exists) throw new Error('ORDER_NOT_FOUND');
      order = currentOrderSnapshot.data();
      if (order.ownerUid !== uid) throw new Error('ORDER_FORBIDDEN');
      if (order.paymentLockToken !== lockToken) throw new Error('PAYMENT_BUSY');
      remaining = order.totalCents - Number(order.paidAmountCents || 0);
      if (remaining <= 0 || order.status === 'paid') throw new Error('ORDER_ALREADY_PAID');
      if (order.paymentMethod !== 'online') throw new Error('INVALID_PAYMENT_TYPE');
      amount = remaining;
      transaction.create(paymentRef, {
        id,
        orderId,
        orderNumber: order.orderNumber,
        ownerUid: uid,
        paymentType,
        amount,
        currency: 980,
        monoInvoiceId: null,
        status: 'pending',
        publicToken: token,
        pageUrl: null,
        lastModifiedDate: null,
        createdAt: FieldValue.serverTimestamp(),
        paidAt: null,
        expiresAt,
        rawWebhook: null,
        credited: false
      });
      transaction.create(tokenRef, {
        paymentId: id,
        createdAt: FieldValue.serverTimestamp(),
        expiresAt: Timestamp.fromMillis(now + 90 * 24 * 60 * 60 * 1000)
      });
    });

    const description = 'Оплата замовлення №' + order.orderNumber;
    const payload = {
      amount,
      ccy: 980,
      merchantPaymInfo: {
        reference: id,
        destination: description,
        comment: description,
        metadata: { order_id: orderId, payment_type: paymentType },
        basketOrder: order.basketOrder
      },
      redirectUrl: config.appUrl + '/payment-result?token=' + encodeURIComponent(token),
      webHookUrl: config.appUrl + '/api/mono/webhook/' + encodeURIComponent(config.webhookSecret),
      validity: config.invoiceValidity,
      paymentType: 'debit',
      ...(config.withAppUrl ? { withAppUrl: true } : {})
    };
    let createdInvoiceId = null;
    try {
      const invoice = await mono.createInvoice(payload);
      if (!invoice.invoiceId || !invoice.pageUrl) throw new Error('INVALID_MONO_RESPONSE');
      createdInvoiceId = invoice.invoiceId;
      const invoiceBatch = db.batch();
      invoiceBatch.update(paymentRef, {
        monoInvoiceId: invoice.invoiceId,
        pageUrl: invoice.pageUrl,
        ...(invoice.appUrl ? { appUrl: invoice.appUrl } : {}),
        updatedAt: FieldValue.serverTimestamp()
      });
      invoiceBatch.create(db.collection('monoInvoices').doc(invoice.invoiceId), {
        paymentId: id,
        createdAt: FieldValue.serverTimestamp()
      });
      await invoiceBatch.commit();
      logger.info('Monobank invoice created', { paymentId: id, orderId, paymentType, amount });
      return { pageUrl: invoice.pageUrl, publicToken: token, reused: false };
    } catch (error) {
      if (createdInvoiceId) await mono.removeInvoice(createdInvoiceId).catch(() => {});
      await paymentRef.update({
        status: 'failure',
        creationError: true,
        updatedAt: FieldValue.serverTimestamp()
      });
      logger.error('Monobank invoice creation failed', { paymentId: id, orderId, status: error.status || 502 });
      throw error;
    }
  } finally {
    await releasePaymentLock(db, orderRef, lockToken).catch((error) => {
      logger.error('Payment lock release failed', { orderId, message: error.message });
    });
  }
}

async function syncPaymentStatus({ db, mono, paymentRef, rawWebhook }) {
  const snapshot = await paymentRef.get();
  if (!snapshot.exists) return { found: false };
  const payment = snapshot.data();
  if (!payment.monoInvoiceId) {
    const expiresAt = asDate(payment.expiresAt);
    if (expiresAt && expiresAt.getTime() < Date.now()) {
      await paymentRef.update({ status: 'failure', creationError: true, updatedAt: FieldValue.serverTimestamp() });
      return { found: true, status: 'failure' };
    }
    return { found: true, status: payment.status };
  }
  const remote = await mono.getInvoiceStatus(payment.monoInvoiceId);
  const matches = remote.invoiceId === payment.monoInvoiceId
    && remote.reference === payment.id
    && Number(remote.amount) === Number(payment.amount)
    && Number(remote.ccy) === Number(payment.currency);
  if (!matches) {
    await paymentRef.update({
      verificationError: true,
      ...(rawWebhook ? { rawWebhook } : {}),
      updatedAt: FieldValue.serverTimestamp()
    });
    logger.error('Suspicious Monobank status mismatch', {
      paymentId: payment.id,
      invoiceMatches: remote.invoiceId === payment.monoInvoiceId,
      referenceMatches: remote.reference === payment.id,
      amountMatches: Number(remote.amount) === Number(payment.amount),
      currencyMatches: Number(remote.ccy) === Number(payment.currency)
    });
    return { found: true, suspicious: true, status: payment.status };
  }

  const incomingModified = asDate(remote.modifiedDate);
  const nextStatus = monoStatus(remote.status);
  if (!incomingModified || !nextStatus) {
    await paymentRef.update({
      verificationError: true,
      ...(rawWebhook ? { rawWebhook } : {}),
      updatedAt: FieldValue.serverTimestamp()
    });
    logger.error('Invalid Monobank status payload', { paymentId: payment.id, hasModifiedDate: !!incomingModified, providerStatus: remote.status || null });
    return { found: true, suspicious: true, status: payment.status };
  }
  await db.runTransaction(async (transaction) => {
    const currentSnapshot = await transaction.get(paymentRef);
    if (!currentSnapshot.exists) return;
    const current = currentSnapshot.data();
    const currentModified = asDate(current.lastModifiedDate);
    if (!shouldApplyStatus(current.status, nextStatus, currentModified, incomingModified)) return;
    const updates = {
      status: nextStatus,
      lastModifiedDate: Timestamp.fromDate(incomingModified),
      ...(rawWebhook ? { rawWebhook } : {}),
      providerStatus: remote.status,
      updatedAt: FieldValue.serverTimestamp()
    };
    if (nextStatus === 'success' && !current.credited) {
      const orderRef = db.collection('checkoutOrders').doc(current.orderId);
      const orderSnapshot = await transaction.get(orderRef);
      if (!orderSnapshot.exists) throw new Error('ORDER_NOT_FOUND');
      const order = orderSnapshot.data();
      const paidAmount = Math.min(order.totalCents, Number(order.paidAmountCents || 0) + current.amount);
      const mirrorStatus = paidAmount >= order.totalCents ? 'Оплачене' : 'Передоплачено';
      transaction.update(orderRef, {
        paidAmountCents: paidAmount,
        status: paidAmount >= order.totalCents ? 'paid' : 'partially_paid',
        updatedAt: FieldValue.serverTimestamp()
      });
      const stock = await applyStockForStatus(transaction, db, {
        orderId: current.orderId,
        orderNumber: order.orderNumber,
        customerName: order.contact && order.contact.name,
        items: (order.items || []).map((item) => ({ productId: item.productId, qty: item.qty, sku: item.article })),
        status: mirrorStatus,
        actor: 'webhook:monobank'
      });
      transaction.set(db.collection('orders').doc(current.orderId), {
        status: mirrorStatus,
        reservationState: stock.stage,
        paidAmount: paidAmount / 100,
        payId: current.monoInvoiceId,
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: true });
      transaction.create(db.collection('orders').doc(current.orderId).collection('history').doc(), {
        summary: `Статус: «${order.status || '—'}» → «${mirrorStatus}» (оплата Monobank)`,
        by: 'система (Monobank)', source: 'system', at: FieldValue.serverTimestamp()
      });
      updates.credited = true;
      updates.paidAt = Timestamp.fromDate(incomingModified);
    }
    if (nextStatus === 'reversed' && current.credited) {
      const orderRef = db.collection('checkoutOrders').doc(current.orderId);
      const orderSnapshot = await transaction.get(orderRef);
      if (orderSnapshot.exists) {
        const order = orderSnapshot.data();
        const paidAmount = Math.max(0, Number(order.paidAmountCents || 0) - current.amount);
        const mirrorStatus = paidAmount ? 'Передоплачено' : 'Очікує оплати';
        transaction.update(orderRef, {
          paidAmountCents: paidAmount,
          status: paidAmount ? 'partially_paid' : 'awaiting_payment',
          updatedAt: FieldValue.serverTimestamp()
        });
        const stock = await applyStockForStatus(transaction, db, {
          orderId: current.orderId,
          orderNumber: order.orderNumber,
          customerName: order.contact && order.contact.name,
          items: (order.items || []).map((item) => ({ productId: item.productId, qty: item.qty, sku: item.article })),
          status: mirrorStatus,
          actor: 'webhook:monobank'
        });
        transaction.set(db.collection('orders').doc(current.orderId), {
          status: mirrorStatus,
          reservationState: stock.stage,
          paidAmount: paidAmount / 100,
          payId: current.monoInvoiceId,
          updatedAt: FieldValue.serverTimestamp()
        }, { merge: true });
        transaction.create(db.collection('orders').doc(current.orderId).collection('history').doc(), {
          summary: `Статус: → «${mirrorStatus}» (скасування оплати Monobank)`,
          by: 'система (Monobank)', source: 'system', at: FieldValue.serverTimestamp()
        });
      }
      updates.credited = false;
    }
    transaction.update(paymentRef, updates);
  });

  const updated = (await paymentRef.get()).data();
  return { found: true, status: updated.status, payment: updated };
}

module.exports = {
  ACTIVE_STATUSES,
  createPayment,
  monoStatus,
  safePayment,
  shouldApplyStatus,
  syncPaymentStatus
};
