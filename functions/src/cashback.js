'use strict';

// Чисті функції кешбеку (без звернень до бази) — використовуються і тут
// (автонарахування при підтвердженні Нової Пошти), і дублюються в тому ж
// вигляді в admin.html (ручна зміна статусу замовлення), так само як
// stock.js/admin.html дублюють логіку резерву складу.

const DEFAULT_SETTINGS = {
  tiers: [
    { id: 'start', name: 'Старт', min: 0, max: 1499, rate: 0.03 },
    { id: 'regular', name: 'Постійний', min: 1500, max: 3999, rate: 0.05 },
    { id: 'fan', name: 'Фанат гострого', min: 4000, max: null, rate: 0.07 }
  ],
  promoRate: 0.10,
  promoStartAt: '',
  promoEndAt: '',
  maxAccrualPerOrder: 300,
  redeemMaxPercent: 20,
  redeemMinOrderTotal: 300,
  activationDays: 7,
  expiryDays: 90,
  refundMinDays: 30,
  visibleOnSite: true
};

const NEGATIVE_STATUS_PATTERN = /скас|відмов|відхил|не\s*(оплач|забра|отрим|прийняв|викуп|вруч)|неуспіш|помилк|повернен/i;

function clientKeyFromPhone(phone) {
  return String(phone || '').replace(/\D/g, '').slice(-9);
}

// Обирає найвищий рівень, чий поріг (min) клієнт досяг сумою покупок за 12 міс.
function tierFor(tiers, purchaseSum) {
  const list = Array.isArray(tiers) && tiers.length ? tiers : DEFAULT_SETTINGS.tiers;
  const sum = Math.max(0, Number(purchaseSum) || 0);
  const sorted = [...list].sort((a, b) => Number(a.min) - Number(b.min));
  let picked = sorted[0];
  for (const tier of sorted) if (sum >= Number(tier.min)) picked = tier;
  return picked;
}

// Акційна ставка діє лише в межах вказаного вікна дат і замінює ставку рівня повністю.
function activePromoRate(settings, now) {
  const rate = Number(settings.promoRate);
  if (!rate || !settings.promoStartAt || !settings.promoEndAt) return null;
  const start = new Date(settings.promoStartAt + 'T00:00:00');
  const end = new Date(settings.promoEndAt + 'T23:59:59');
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  return now >= start && now <= end ? rate : null;
}

// Нарахування рахується від суми товарів без доставки й без уже списаних
// бонусів, округлюється вниз і обмежується максимумом за замовлення.
function accrualAmount(netBase, rate, maxPerOrder) {
  const base = Math.max(0, Number(netBase) || 0);
  const raw = Math.floor(base * (Number(rate) || 0));
  return Math.max(0, Math.min(raw, Number(maxPerOrder) || 0));
}

module.exports = {
  DEFAULT_SETTINGS,
  NEGATIVE_STATUS_PATTERN,
  clientKeyFromPhone,
  tierFor,
  activePromoRate,
  accrualAmount
};
