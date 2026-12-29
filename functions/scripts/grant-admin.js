'use strict';

const { applicationDefault, initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');

const uid = process.argv[2];
if (!uid) {
  console.error('Usage: npm run grant-admin -- <firebase-uid>');
  process.exit(1);
}

initializeApp({ credential: applicationDefault(), projectId: process.env.GCLOUD_PROJECT || 'latiao-snack' });
getAuth().setCustomUserClaims(uid, { admin: true }).then(() => {
  console.log('Admin claim granted to UID:', uid);
  process.exit(0);
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
