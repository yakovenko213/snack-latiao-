'use strict';

const BASE_URL = 'https://api.novaposhta.ua/v2.0/json/';
const TIMEOUT_MS = 6000;
const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_MAX = 500;

/* Проста кеш-мапа в пам'яті інстансу функції: повторні запити (той самий
   запит від іншого відвідувача або повторний рендер) не йдуть у Нову Пошту. */
const cache = new Map();

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (hit.expires < Date.now()) { cache.delete(key); return undefined; }
  return hit.value;
}
function cacheSet(key, value) {
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(key, { value, expires: Date.now() + CACHE_TTL_MS });
}

class NovaPoshtaError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'NovaPoshtaError';
    this.status = status || 502;
  }
}

async function call(apiKey, modelName, calledMethod, methodProperties) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let response;
  try {
    response = await fetch(BASE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey, modelName, calledMethod, methodProperties: methodProperties || {} }),
      signal: controller.signal
    });
  } catch (error) {
    throw new NovaPoshtaError('Нова Пошта тимчасово недоступна.', 502);
  } finally {
    clearTimeout(timeout);
  }
  if (!response.ok) throw new NovaPoshtaError('Нова Пошта тимчасово недоступна.', 502);
  let payload;
  try { payload = await response.json(); } catch (error) { throw new NovaPoshtaError('Некоректна відповідь Нової Пошти.', 502); }
  if (!payload || payload.success !== true) {
    const message = payload && Array.isArray(payload.errors) && payload.errors[0];
    throw new NovaPoshtaError(message || 'Нова Пошта відхилила запит.', 502);
  }
  return Array.isArray(payload.data) ? payload.data : [];
}

/* Пошук населених пунктів по всій Україні (типобезпечний до друкарських
   помилок) — повертає CityRef, потрібний далі для пошуку відділень. */
async function searchCities(apiKey, query, limit) {
  const q = String(query || '').trim().slice(0, 80);
  if (q.length < 2) return [];
  const key = 'c:' + q.toLowerCase() + ':' + (limit || 15);
  const cached = cacheGet(key);
  if (cached) return cached;
  const data = await call(apiKey, 'Address', 'searchSettlements', { CityName: q, Limit: limit || 15 });
  const addresses = (data[0] && data[0].Addresses) || [];
  const result = addresses.map((a) => ({
    ref: a.DeliveryCity,
    name: a.MainDescription,
    area: a.Area || '',
    present: a.Present || a.MainDescription
  })).filter((c) => c.ref && c.name);
  cacheSet(key, result);
  return result;
}

/* Пошук відділень/поштоматів у межах обраного міста (CityRef). */
async function searchWarehouses(apiKey, cityRef, query, limit) {
  const ref = String(cityRef || '').trim();
  if (!ref) return [];
  const q = String(query || '').trim().slice(0, 80);
  const key = 'w:' + ref + ':' + q.toLowerCase() + ':' + (limit || 20);
  const cached = cacheGet(key);
  if (cached) return cached;
  const data = await call(apiKey, 'AddressGeneral', 'getWarehouses', {
    CityRef: ref,
    FindByString: q,
    Limit: limit || 20,
    Page: 1
  });
  const result = data.map((w) => ({
    ref: w.Ref,
    description: w.Description,
    number: w.Number,
    type: /поштомат/i.test(w.TypeOfWarehouse || '') || /поштомат/i.test(w.Description || '') ? 'postomat' : 'branch'
  })).filter((w) => w.ref && w.description);
  cacheSet(key, result);
  return result;
}

/* НП віддає дати і як "DD.MM.YYYY HH:mm:ss", і як "YYYY-MM-DD HH:mm:ss"
   залежно від методу — приводимо до ISO, щоб new Date(...) завжди парсився. */
function toIsoDate(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const dmy = raw.match(/^(\d{2})\.(\d{2})\.(\d{4})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (dmy) { const [, dd, mm, yyyy, hh = '00', mi = '00', ss = '00'] = dmy; return `${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}`; }
  const ymd = raw.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/);
  if (ymd) return `${ymd[1]}T${ymd[2]}`;
  return raw;
}

/* Статус ТТН (без кешу — статус змінюється з часом, завжди свіжий запит).
   delivered=true лише коли НП заповнила ActualDeliveryDate — це надійніший
   сигнал фактичного вручення, ніж текст Status чи числовий StatusCode. */
async function trackDocument(apiKey, ttn, phone) {
  const number = String(ttn || '').trim();
  if (!number) throw new NovaPoshtaError('Не вказано номер ТТН.', 400);
  const doc = { DocumentNumber: number };
  const phoneDigits = String(phone || '').replace(/\D/g, '');
  if (phoneDigits) doc.Phone = phoneDigits;
  const data = await call(apiKey, 'TrackingDocument', 'getStatusDocuments', { Documents: [doc] });
  const result = data[0];
  if (!result || !result.Number) throw new NovaPoshtaError('Номер ТТН не знайдено в Новій Пошті.', 404);
  const actualDeliveryDate = toIsoDate(result.ActualDeliveryDate);
  return {
    number: result.Number,
    status: String(result.Status || ''),
    statusCode: String(result.StatusCode || ''),
    actualDeliveryDate,
    scheduledDeliveryDate: toIsoDate(result.ScheduledDeliveryDate),
    // Дата/час створення ЕН у НП — найближчий доступний у цьому методі
    // еквівалент «дати відправки» (окремого поля фактичного прийому на
    // відправлення НП тут не віддає).
    dateCreated: toIsoDate(result.DateCreated),
    delivered: !!actualDeliveryDate
  };
}

module.exports = { NovaPoshtaError, searchCities, searchWarehouses, trackDocument };
