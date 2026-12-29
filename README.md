# Latiao Snack

Static Firebase Hosting storefront with Firebase Cloud Functions Gen 2, Firestore and Monobank Acquiring.

## Payment architecture

- The browser cart is only a selection input. Prices, variants, discounts and totals are recalculated in `functions/src/pricing.js` from Firestore `products`.
- `checkoutOrders` is the authoritative order collection. Client SDK access is denied.
- `orders` is a compatibility projection for the existing admin UI and is never trusted for payment amounts.
- `payments` stores payment references, expected amounts and provider state. `paymentPublicTokens` and `monoInvoices` enforce random-token and invoice lookups without enumerable IDs.
- `functions/src/mono.js` is the only component that receives `MONO_TOKEN`.
- A redirect from Monobank never marks an order paid. Only a verified webhook or a server-to-server invoice status response can do that.

## Configuration

Requirements:

- Firebase project `latiao-snack` on the Blaze plan.
- Node.js 24 and Firebase CLI.
- Test token from `https://api.monobank.ua/` for staging, production token from `https://web.monobank.ua/` for production.
- Public HTTPS Hosting URL.

Install Functions dependencies:

```powershell
npm install --prefix functions
```

Store secrets in Google Secret Manager through Firebase CLI. Do not put their values in `.env` or Git:

```powershell
gcloud services enable secretmanager.googleapis.com --project=latiao-snack
firebase functions:secrets:set MONO_TOKEN
firebase functions:secrets:set MONO_WEBHOOK_SECRET
```

`MONO_WEBHOOK_SECRET` must be a long random value, at least 32 random bytes. The generated webhook URL is:

```text
https://snack-latiao.web.app/api/mono/webhook/<MONO_WEBHOOK_SECRET>
```

Non-secret parameters are listed in `.env.example`:

- `APP_URL=https://snack-latiao.web.app`
- `ALLOWED_ORIGINS=https://snack-latiao.web.app`
- `MONO_PREPAYMENT_AMOUNT=10000` in kopiykas
- `MONO_INVOICE_VALIDITY=3600` in seconds
- `MONO_WITH_APP_URL=false`

For local emulator development, add the emulator origin to `ALLOWED_ORIGINS` and expose the webhook through an HTTPS tunnel. Monobank cannot call localhost.

## Database migration and deploy

Firestore is schema-less. `firestore.indexes.json` (including TTL policies for public tokens and rate-limit records), `firestore.rules`, and the idempotent configuration migration are the schema migration for payments. Existing browser-created orders are deliberately not made payable because they have no trustworthy owner or price snapshot.

Authenticate Application Default Credentials, then initialize payment config:

```powershell
gcloud auth application-default login
npm run migrate:payments --prefix functions
```

Deploy indexes, rules, Functions and Hosting:

```powershell
firebase deploy --only firestore:rules,firestore:indexes,functions,hosting
```

Product prices are payment-authoritative, so writes to `products` and `categories` now require the Firebase custom claim `admin: true`. Grant it only to a trusted Firebase UID:

```powershell
npm run grant-admin --prefix functions -- <firebase-uid>
```

The user must refresh their Firebase ID token after the claim is granted.

## API

- `GET /api/payment-config`: public display configuration; contains no secrets.
- `POST /api/orders`: Firebase ID token required. Accepts selected product IDs/quantities, delivery and contact data; ignores browser prices because none are accepted.
- `POST /api/payments`: Firebase ID token and allowed Origin required. Accepts exactly `{ orderId, paymentType }`, where `paymentType` is `full` or `prepayment`.
- `POST /api/mono/webhook/<secret>`: no user auth; protected by secret path and ECDSA `X-Sign` verification over raw bytes.
- `GET /api/payments/<public_token>`: safe payment status for the result page. `?refresh=1` performs a rate-limited direct Monobank reconciliation.

## Automated tests

```powershell
npm test --prefix functions
```

The unit tests cover retry policy, invalid tokens, exact raw-body ECDSA verification, server price calculation, ignored client price fields and basket total consistency.

## Acceptance test scenarios

Use a separate Firebase staging project and Monobank test token first.

1. Full payment: create an order above 100 UAH, select full payment, pay on `pageUrl`, confirm that `payments.status=success`, `checkoutOrders.status=paid`, and the result page shows success.
2. Prepayment: create an order above 100 UAH, select prepayment, verify the invoice amount is exactly `10000`, then confirm the order becomes `partially_paid`.
3. Prepayment threshold: create an order of 100 UAH or less and verify the UI and backend reject prepayment.
4. Duplicate webhook: replay the same valid signed body and verify `paidAmountCents` changes only once because `credited` is already true.
5. Out-of-order webhook: process `success`, then an older `processing` payload and verify `success` remains unchanged due to `lastModifiedDate`.
6. Forged webhook: send no `X-Sign`, then an invalid signature. Both must return 4xx and leave Firestore unchanged.
7. Amount tampering: add `amount`, `currency`, `basketOrder`, or `price` to `POST /api/payments`. The endpoint must return 400. Modify cart prices in DevTools and verify the invoice still uses Firestore prices.
8. Closed tab: pay without returning to the site and verify the signed webhook still confirms the order.
9. Change payment type: create an active full invoice, then request prepayment for the same order. Verify the old invoice is invalidated with Monobank `invoice/remove` before a new one is issued.
10. Expired invoice: leave an invoice unpaid beyond validity plus the two-minute buffer. Verify `reconcilePayments` requests provider status and marks it expired when Monobank reports `expired`.
11. Reused invoice: request the same payment type twice while active and verify the same `pageUrl` is returned.
12. Ownership: authenticate as a different anonymous UID and verify payment creation for another UID's order returns 403.

## Security checklist

- [x] Payment endpoint accepts only order ID and the `full|prepayment` enum: `functions/src/index.js`.
- [x] Amount, products, discounts and basket are calculated server-side from Firestore: `functions/src/pricing.js`.
- [x] Fixed prepayment and invoice validity are server parameters: `functions/src/config.js`.
- [x] Monobank token and webhook path secret use Secret Manager: `functions/src/config.js`, `firebase.json`.
- [x] Webhook signature is checked against cached/refreshed Monobank ECDSA pubkey over `request.rawBody`: `functions/src/mono.js`, `functions/src/index.js`.
- [x] Every valid webhook is reconciled via invoice status and compared by invoice ID, reference, amount and currency: `functions/src/payments.js`.
- [x] Transactions, `credited`, terminal-state protection and `lastModifiedDate` make updates idempotent and order-independent: `functions/src/payments.js`.
- [x] Redirect page only reads server status and uses bounded polling plus one direct refresh: `payment-result.js`.
- [x] Active same-type invoices are reused; a changed type invalidates the unpaid old invoice with `invoice/remove`: `functions/src/payments.js`.
- [x] Order ownership is bound to verified Firebase anonymous UID: `functions/src/index.js`, `functions/src/payments.js`.
- [x] Payment creation has distributed Firestore rate limiting and Origin/ID-token checks: `functions/src/index.js`.
- [x] Webhook accepts POST only and requires both secret path and signature: `functions/src/index.js`.
- [x] Provider requests have timeouts and bounded retry only for 429/500/network errors: `functions/src/mono.js`.
- [x] Logs contain IDs/statuses but no merchant token or customer PII: `functions/src/index.js`, `functions/src/payments.js`.
- [x] Raw verified webhook payload is retained in `payments.rawWebhook`: `functions/src/payments.js`.
- [x] Scheduled reconciliation handles statuses for invoices that do not emit an `expired` webhook: `functions/src/index.js`.
- [x] Firestore client access to authoritative orders/payments/tokens is denied, and authoritative product writes require admin claim: `firestore.rules`.
