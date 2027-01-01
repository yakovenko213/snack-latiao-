'use strict';

const TELEGRAM_API = 'https://api.telegram.org';

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
}

function money(value) {
  const amount = Number(value || 0);
  return amount.toLocaleString('uk-UA', { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + ' грн';
}

// order — документ із колекції orders (mirrorOrder із createOrder): формат
// довільний, усі поля необов'язкові, щоб не впасти на неповних/старих записах.
function formatOrderMessage(order) {
  const lines = [];
  lines.push(`🛒 <b>Нове замовлення №${escapeHtml(order.orderNumber || order.id || '—')}</b>`);
  lines.push('');
  lines.push(`👤 ${escapeHtml(order.name || '—')}`);
  lines.push(`📞 ${escapeHtml(order.phone || '—')}`);
  if (order.telegram) lines.push(`✈️ ${escapeHtml(order.telegram)}`);
  const place = [order.city, order.area, order.district].filter(Boolean).map(escapeHtml).join(', ');
  const branch = order.branch ? `, № ${escapeHtml(order.branch)}` : '';
  lines.push(`🚚 ${escapeHtml(order.carrier || '—')}${place ? ', ' + place : ''}${branch}`);
  lines.push(`💳 ${order.payment === 'cod' ? 'При отриманні' : 'Онлайн'}`);
  lines.push('');
  const items = Array.isArray(order.items) ? order.items : [];
  if (items.length) {
    lines.push('<b>Товари:</b>');
    items.forEach((item) => {
      const qty = Number(item.qty) || 0;
      const unitPrice = Number(item.packPrice > 0 && item.packCount > 1 ? item.packPrice : item.price) || 0;
      lines.push(`• ${qty} × ${escapeHtml(item.name || item.id || 'Товар')} — ${money(qty * unitPrice)}`);
    });
    lines.push('');
  }
  if (order.promo) lines.push(`🏷 Промокод: ${escapeHtml(order.promo)}`);
  if (order.discount) lines.push(`🏷 Знижка: −${money(order.discount)}`);
  if (order.freeShipping) lines.push('🚚 Безкоштовна доставка');
  lines.push(`<b>Разом: ${money(order.total)}</b>`);
  if (order.note) lines.push(`💬 ${escapeHtml(order.note)}`);
  return lines.join('\n');
}

async function sendTelegramMessage(token, chatId, text) {
  const url = `${TELEGRAM_API}/bot${token}/sendMessage`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.ok) {
    throw new Error('Telegram API error: ' + (data.description || response.status));
  }
  return data;
}

module.exports = { formatOrderMessage, sendTelegramMessage, escapeHtml };
