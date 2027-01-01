'use strict';

const { defineBoolean, defineInt, defineSecret, defineString } = require('firebase-functions/params');

const monoToken = defineSecret('MONO_TOKEN');
const monoWebhookSecret = defineSecret('MONO_WEBHOOK_SECRET');
const novaPoshtaApiKey = defineSecret('NOVA_POSHTA_API_KEY');
const telegramBotToken = defineSecret('TELEGRAM_BOT_TOKEN');
const telegramChatId = defineSecret('TELEGRAM_CHAT_ID');
const appUrl = defineString('APP_URL', { default: 'https://snack-latiao.web.app' });
const invoiceValidity = defineInt('MONO_INVOICE_VALIDITY', { default: 3600 });
const withAppUrl = defineBoolean('MONO_WITH_APP_URL', { default: false });
const allowedOrigins = defineString('ALLOWED_ORIGINS', { default: 'https://snack-latiao.web.app' });

function values() {
  return {
    monoToken: monoToken.value(),
    webhookSecret: monoWebhookSecret.value(),
    novaPoshtaApiKey: novaPoshtaApiKey.value(),
    appUrl: appUrl.value().replace(/\/$/, ''),
    invoiceValidity: invoiceValidity.value(),
    withAppUrl: withAppUrl.value(),
    allowedOrigins: allowedOrigins.value().split(',').map((item) => item.trim().replace(/\/$/, '')).filter(Boolean)
  };
}

module.exports = {
  monoToken,
  monoWebhookSecret,
  novaPoshtaApiKey,
  telegramBotToken,
  telegramChatId,
  values
};
