'use strict';

const { applicationDefault, initializeApp } = require('firebase-admin/app');
const { FieldValue, getFirestore } = require('firebase-admin/firestore');
const { DEFAULT_PROMOS } = require('../src/pricing');

initializeApp({ credential: applicationDefault(), projectId: process.env.GCLOUD_PROJECT || 'latiao-snack' });
const db = getFirestore();

async function migrate() {
  await db.collection('config').doc('payment').set({
    schemaVersion: 1,
    currency: 980,
    prepaymentAmount: 10000,
    invoiceValidity: 3600,
    promoCodes: DEFAULT_PROMOS,
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });
  console.log('Payment schema v1 configuration is ready. Legacy orders were not made payable.');
}

migrate().then(() => process.exit(0)).catch((error) => {
  console.error(error);
  process.exit(1);
});
