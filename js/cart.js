// Спільна логіка кошика, кешбеку й кнопки «У кошик» — підключається на всіх сторінках
// (головна, товар, чекаут, подяка), бо кошик і вікно балансу доступні звідусіль.
// Дані товарів беремо з catalog-data.js (window.CATALOG), підключеного перед цим файлом.

const PRICES = Object.fromEntries(Object.entries(CATALOG).map(([id, p]) => [id, p.price]));
const stockOf = id => CATALOG[id] ? CATALOG[id].stock : 0;
const MIN_ORDER = 100;
const KEY = 'latiao_cart'; // той самий ключ і формат, що на вашому сайті
const FREE_FROM = 1100;
const SET_OFF = 0.1; // знижка на набір новачка (10%)
const CASHBACK_RATE = window.CASHBACK_RATE = 3; // кешбек, % від вартості товарів
const cashback = sum => Math.floor(sum * CASHBACK_RATE / 100);
document.querySelectorAll('[data-cb-rate]').forEach(n => n.textContent = CASHBACK_RATE);
// ДЕМО: код і баланс тестові. Справжню перевірку номера, баланс і списання має робити сервер.
const DEMO_CODE = '1234', DEMO_BALANCE = 47;
// стан підтвердження телефону для кешбеку зберігаємо в sessionStorage, щоб він
// не губився під час переходу між сторінками (головна → товар → чекаут)
const WALLET_KEY = 'latiao_wallet';
let wallet = { phone: '', sent: '', use: false };
try { wallet = { ...wallet, ...JSON.parse(sessionStorage.getItem(WALLET_KEY) || '{}') }; } catch (e) {}
function saveWallet() { try { sessionStorage.setItem(WALLET_KEY, JSON.stringify(wallet)); } catch (e) {} }
const digits = v => v.replace(/\D/g, '').slice(-10);
const usedCashback = sum => wallet.use && wallet.phone ? Math.min(DEMO_BALANCE, sum) : 0;
const phoneOk = v => /^(\+?38)?0\d{9}$/.test(v.replace(/[\s()-]/g, ''));
function showCashback(selector, sum) {
  const box = document.querySelector(selector);
  if (!box) return; // блок кешбеку є не на кожній сторінці
  const bonus = cashback(sum);
  box.hidden = !bonus;
  const b = document.createElement('b');
  b.textContent = '+' + bonus + ' грн';
  box.querySelector('p').replaceChildren('Кешбек ', b, ' після отримання');
}
const setIds = () => Object.keys(CATALOG).filter(id => CATALOG[id].stock > 0).slice(0, 3);
// знижка діє на кожен повний набір у кошику
function setSaving(items) {
  const ids = setIds();
  const sets = Math.min(...ids.map(id => (items.find(i => i.id === id) || {}).qty || 0));
  const full = ids.reduce((s, id) => s + CATALOG[id].price, 0);
  return ids.length === 3 ? sets * Math.round(full * SET_OFF) : 0;
}
const $ = s => document.querySelector(s);
const money = n => n.toLocaleString('uk-UA') + ' грн';
const dialog = $('.cart');
let memory = [];

function load() {
  try {
    const a = JSON.parse(localStorage.getItem(KEY) || '[]');
    return clean(Array.isArray(a) ? a : []);
  } catch (e) { return clean(memory); }
}
// ціни беремо з CATALOG, кількість не більша за залишок
function clean(a) {
  return a.filter(i => i && CATALOG[i.id] && i.qty > 0 && stockOf(i.id) > 0)
    .map(i => ({ ...i, price: PRICES[i.id], qty: Math.min(Math.floor(i.qty), stockOf(i.id)) }));
}
function save(items) {
  memory = items;
  try { localStorage.setItem(KEY, JSON.stringify(items)); } catch (e) {}
  render();
}
// на головній картка товару — реальний DOM-елемент; на інших сторінках його немає,
// тому скрізь, де потрібні ім'я/фото товару поза кошиком, користуємося CATALOG
const card = id => document.querySelector('article[data-id="' + CSS.escape(String(id)) + '"]');

// пачка підстрибує з фото, летить дугою й пірнає в кошик
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const cutouts = new Map();
// прибирає білий фон навколо пачки (заливка від країв), щоб летіла сама пачка, а не квадрат
function cutout(img) {
  if (cutouts.has(img.src)) return cutouts.get(img.src);
  let url = img.src;
  try {
    const w = 320, c = document.createElement('canvas');
    c.width = c.height = w;
    const x = c.getContext('2d'), k = Math.min(w / img.naturalWidth, w / img.naturalHeight);
    x.drawImage(img, (w - img.naturalWidth * k) / 2, (w - img.naturalHeight * k) / 2, img.naturalWidth * k, img.naturalHeight * k);
    const data = x.getImageData(0, 0, w, w), px = data.data, seen = new Uint8Array(w * w), queue = [];
    const push = i => {
      if (seen[i]) return;
      const a = px[i * 4 + 3];
      if (a && Math.min(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]) < 244) return;
      seen[i] = 1; queue.push(i);
    };
    for (let n = 0; n < w; n++) { push(n); push(w * (w - 1) + n); push(n * w); push(n * w + w - 1); }
    while (queue.length) {
      const i = queue.pop();
      px[i * 4 + 3] = 0;
      if (i % w) push(i - 1);
      if (i % w < w - 1) push(i + 1);
      if (i >= w) push(i - w);
      if (i < w * w - w) push(i + w);
    }
    x.putImageData(data, 0, 0);
    url = c.toDataURL();
  } catch (e) {} // якщо браузер не дає читати фото, летить оригінал
  cutouts.set(img.src, url);
  return url;
}
function fly(source, price, delay = 0) {
  const from = source.getBoundingClientRect();
  if (calm.matches || !from.width || !source.naturalWidth || !document.body.animate) return Promise.resolve();
  const cart = $('.cartbtn'), box = cart.getBoundingClientRect();
  const seen = box.width && box.bottom > 0 && box.top < innerHeight; // на комп'ютері шапка може бути прокручена
  const size = Math.max(110, Math.min(from.width, from.height, 190));
  const half = size / 2;
  const x0 = from.left + from.width / 2 - half;
  const y0 = Math.max(8, Math.min(from.top + from.height / 2 - half, innerHeight - size - 8));
  const x2 = (seen ? box.left + box.width / 2 : innerWidth - 48) - half;
  const y2 = (seen ? box.top + box.height / 2 : 32) - half;
  const at = (x, y, turn, sx, sy) => `translate(${x}px,${y}px) rotate(${turn}deg) scale(${sx},${sy})`;
  // 1) присіла і підстрибнула
  const frames = [
    { offset: 0, transform: at(x0, y0, 0, 1, 1), opacity: 1 },
    { offset: .09, transform: at(x0, y0 + 6, 0, 1.08, .9) },
    { offset: .22, transform: at(x0, y0 - 26, -8, 1.04, 1.12) }
  ];
  // 2) дуга до точки над кошиком
  const sy0 = y0 - 26, hx = x2, hy = y2 - 6;
  const cx = x0 + (hx - x0) * .2, cy = Math.max(-half / 2, Math.min(sy0, hy) - 150);
  for (let n = 1; n <= 20; n++) {
    const t = n / 20, u = 1 - t, e = t * t * (3 - 2 * t);
    const x = u * u * x0 + 2 * u * t * cx + t * t * hx;
    const y = u * u * sy0 + 2 * u * t * cy + t * t * hy;
    const k = 1.04 - .66 * e;
    frames.push({ offset: .22 + .62 * t, transform: at(x, y, -8 + 368 * e, k, k) });
  }
  // 3) пірнула всередину
  frames.push({ offset: .92, transform: at(x2, y2 + 2, 360, .2, .34), opacity: 1 });
  frames.push({ offset: 1, transform: at(x2, y2 + 8, 360, .08, .02), opacity: 0 });

  const img = el('img', 'fly');
  img.src = cutout(source); img.alt = '';
  img.style.width = img.style.height = size + 'px';
  img.style.transform = frames[0].transform;
  document.body.append(img);
  const flight = img.animate(frames, { duration: 950, delay, easing: 'cubic-bezier(.4,.1,.5,1)', fill: 'both' });
  return flight.finished.catch(() => {}).then(() => {
    img.remove();
    if (seen) caught(cart, price);
  });
}
// кошик «ловить» пачку: пружинить, пускає коло і показує суму
function caught(cart, price) {
  const box = cart.getBoundingClientRect();
  cart.animate([
    { transform: 'none' },
    { transform: 'translateY(6px) scale(1.2,.8)', offset: .2 },
    { transform: 'translateY(-5px) scale(.9,1.14)', offset: .45 },
    { transform: 'translateY(1px) scale(1.05,.96)', offset: .7 },
    { transform: 'none' }
  ], { duration: 480, easing: 'ease-out' });
  $('#count').animate([{ transform: 'scale(1)' }, { transform: 'scale(1.6)' }, { transform: 'scale(1)' }], { duration: 380, easing: 'ease-out' });
  const ring = el('span', 'fly-ring');
  ring.style.left = box.left + 'px'; ring.style.top = box.top + 'px';
  ring.style.width = box.width + 'px'; ring.style.height = box.height + 'px';
  const tag = el('span', 'fly-tag', '+' + money(price));
  tag.style.right = Math.max(8, innerWidth - box.right - 6) + 'px';
  tag.style.top = box.bottom + 4 + 'px';
  document.body.append(ring, tag);
  ring.animate([{ transform: 'scale(1)', opacity: .9 }, { transform: 'scale(1.9)', opacity: 0 }], { duration: 520, easing: 'ease-out', fill: 'forwards' }).onfinish = () => ring.remove();
  tag.animate([
    { transform: 'translateY(-10px)', opacity: 0 },
    { transform: 'none', opacity: 1, offset: .2 },
    { transform: 'none', opacity: 1, offset: .75 },
    { transform: 'translateY(8px)', opacity: 0 }
  ], { duration: 1100, fill: 'forwards' }).onfinish = () => tag.remove();
}
// відкриваємо кошик після польоту (якщо людина пішла на іншу сторінку, цей код
// просто не встигне виконатись — сторінка вивантажиться разом зі скриптом)
function openAfter(flight) {
  flight.then(() => setTimeout(() => { if (!dialog.open) openCart(); }, 500));
}

function add(id) {
  const items = load();
  const found = items.find(i => i.id === id);
  if ((found ? found.qty : 0) >= stockOf(id)) return false;
  if (found) found.qty++;
  else items.push({ id, name: CATALOG[id].name, price: PRICES[id] || 0, qty: 1, image: CATALOG[id].image, sku: '' });
  save(items);
  if (window.trackAddToCart) window.trackAddToCart(CATALOG[id].name, PRICES[id] || 0);
  return true;
}
function change(id, delta) {
  save(load().map(i => i.id === id ? { ...i, qty: i.qty + delta } : i).filter(i => i.qty > 0));
}
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
function control(text, label, fn, cls) {
  const b = el('button', cls, text);
  b.type = 'button'; b.setAttribute('aria-label', label); b.onclick = fn;
  return b;
}
// на сторінках без #cat (товар, чекаут, подяка) повертаємось на головну
function catalogHref() { return document.getElementById('cat') ? '#cat' : 'index.html#cat'; }
function goToCatalog() {
  const cat = document.getElementById('cat');
  if (cat) cat.scrollIntoView(); else location.href = 'index.html#cat';
}

function render() {
  const items = load();
  if (window.latiaoCartSync) window.latiaoCartSync(items.map(i => ({ name: i.name, qty: i.qty, price: i.price })));
  const count = items.reduce((s, i) => s + i.qty, 0);
  const full = items.reduce((s, i) => s + i.qty * (Number(i.price) || 0), 0);
  const off = setSaving(items), sum = full - off;
  $('.cart__off').hidden = !off;
  $('.cart__off s').textContent = money(full);
  $('.cart__off b').textContent = '−' + money(off);
  $('#count').textContent = $('#barcount').textContent = count;
  $('#count').hidden = !count;
  $('.bar').hidden = !count;
  $('.cartbtn').setAttribute('aria-label', 'Відкрити кошик, товарів: ' + count);

  $('.cart__list').replaceChildren(...items.map(i => {
    const li = el('li');
    const img = el('img');
    const c = card(i.id);
    img.src = c ? c.querySelector('img').src : i.image || ''; img.alt = '';
    const info = el('div', 'cart__info');
    const qty = el('div', 'cart__qty');
    const plus = control('+', 'Більше: ' + i.name, () => change(i.id, 1));
    plus.disabled = i.qty >= stockOf(i.id);
    qty.append(control('−', 'Менше: ' + i.name, () => change(i.id, -1)), el('span', '', i.qty), plus);
    info.append(el('strong', '', i.name), el('span', 'cart__price', money(i.price * i.qty)), qty);
    if (i.qty >= stockOf(i.id)) info.append(el('span', 'cart__max', 'Більше поки немає'));
    li.append(img, info, control('Прибрати', 'Прибрати: ' + i.name, () => change(i.id, -i.qty), 'cart__del'));
    return li;
  }));
  $('.cart__empty').hidden = count > 0;
  $('.cart__list').hidden = $('.cart__foot').hidden = !count;
  $('.cart__sum b').textContent = money(sum);
  const low = count > 0 && sum < MIN_ORDER;
  const box = $('.cart__foot .cart__min');
  box.hidden = !low;
  box.replaceChildren(el('b', '', 'Мінімальне замовлення — 100 грн'),
    el('span', '', 'У кошику ' + money(sum) + '. Додайте товарів ще на ' + money(MIN_ORDER - sum) + ', щоб оформити замовлення.'));
  const pay = $('.cart__pay');
  pay.textContent = low ? 'Додати ще товарів' : 'Оформити замовлення';
  pay.href = low ? catalogHref() : 'checkout.html';
  updateCards(items);
  if (window.updateProduct) window.updateProduct();
  if (window.renderOrder) window.renderOrder(items, sum);
  showCashback('.cart__cb', sum);
  showCashback('.co__cb', sum - usedCashback(sum));
  $('.cart__ship').hidden = !count || sum < MIN_ORDER;
  $('.cart__ship p').textContent = sum >= FREE_FROM ? 'Доставка безкоштовна' : 'До безкоштовної доставки ще ' + money(FREE_FROM - sum);
  $('.cart__ship i').style.width = Math.min(100, sum / FREE_FROM * 100) + '%';
}

// картки товарів на головній: ціна, залишок, стан кнопки «У кошик»
function updateCards(items) {
  document.querySelectorAll('article[data-id]').forEach(a => {
    const id = a.dataset.id, stock = stockOf(id);
    const inCart = (items.find(i => i.id === id) || {}).qty || 0;
    const btn = a.querySelector('.add');
    a.querySelector('.price').textContent = money(PRICES[id]);
    const note = a.querySelector('.stock');
    note.textContent = stock ? '' : 'Очікуємо поставку';
    note.hidden = !!stock;
    btn.disabled = !stock || inCart >= stock;
    if (!stock) btn.textContent = 'Немає';
    else if (inCart >= stock) btn.textContent = 'Усе в кошику';
    else if (!btn.timer) btn.textContent = 'У кошик';
  });
}

const openCart = () => { render(); dialog.showModal(); document.body.style.overflow = 'hidden'; };
$('.cartbtn').onclick = $('.bar').onclick = openCart;
$('.cart__x').onclick = () => dialog.close();
$('.cart__go').onclick = () => { dialog.close(); goToCatalog(); };
dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
dialog.addEventListener('close', () => document.body.style.overflow = '');
addEventListener('storage', render);
$('.cart__pay').addEventListener('click', e => {
  if ($('.cart__pay').getAttribute('href').endsWith('#cat')) {
    e.preventDefault();
    dialog.close();
    goToCatalog();
  }
});

// ---------- гострота: міні-індикатор на картці товару й у рекомендаціях ----------
const HEAT = [
  ['Не гостре', 'Перцю майже не відчувається.'],
  ['Легка', 'Трохи пече, але швидко минає.'],
  ['Середня', 'Пече помітно. Добре мати під рукою напій.'],
  ['Гостре', 'Для тих, хто звик до перцю.'],
  ['Дуже гостре', 'Найпекучіше з нашого асортименту.']
];
const heatName = n => ['не гостре', 'легка', 'середня', 'висока', 'дуже висока'][n - 1];
const heatBars = level => HEAT.map((h, n) => el('i', n < level ? 'on' : ''));
function miniHeat(id) {
  const level = CATALOG[id].spice;
  const box = el('div', 'cheat');
  box.setAttribute('role', 'img');
  box.setAttribute('aria-label', 'Гострота ' + level + ' з 5: ' + heatName(level));
  const row = el('span', 'cheat__row');
  row.append(...heatBars(level));
  box.append(row, el('span', 'cheat__name', 'Гострота ' + level + '/5'));
  return box;
}

// ---------- кешбек: баланс і списання (вікно доступне з будь-якої сторінки) ----------
let walletView = null;
function mountWallet(root, phoneInput) {
  const checkout = !!phoneInput, id = checkout ? 'wco' : 'wd';
  root.innerHTML = `
    <div class="w__start">
      <p>${checkout ? 'Маєте бонуси? Підтвердьте номер із кроку 1, щоб списати їх.' : 'Введіть номер телефону, з яким ви замовляли.'}</p>
      ${checkout ? '' : `<label class="f" for="${id}-phone"><span>Номер телефону</span><input id="${id}-phone" class="w__phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="0XX XXX XX XX"></label>`}
      <button type="button" class="w__btn w__send">Отримати код</button>
    </div>
    <div class="w__confirm">
      <p class="w__to" role="status"></p>
      <label class="f w__code" for="${id}-code"><span>Код підтвердження</span><input id="${id}-code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="4"></label>
      <button type="button" class="w__btn w__btn--dark w__ok">Підтвердити</button>
      <button type="button" class="w__link w__back">Змінити номер або надіслати ще раз</button>
      <p class="w__demo">Демо: повідомлення не надсилається, введіть код ${DEMO_CODE}.</p>
    </div>
    <div class="w__done">
      <div class="w__balance" role="status"><span></span><b>${money(DEMO_BALANCE)}</b></div>
      ${checkout ? '<label class="w__use"><input type="checkbox"><span><em></em><small></small></span></label>' : '<p>Щоб витратити бонуси, увімкніть списання під час оформлення замовлення.</p>'}
      <p class="w__demo">Демо: баланс тестовий.</p>
    </div>
    <p class="w__error" role="alert" hidden></p>`;
  const q = sel => root.querySelector(sel);
  const phone = phoneInput || q('.w__phone'), code = q(`#${id}-code`);
  const error = text => { q('.w__error').textContent = text; q('.w__error').hidden = !text; };
  const view = () => {
    const step = wallet.phone ? 'done' : wallet.sent ? 'confirm' : 'start';
    ['start', 'confirm', 'done'].forEach(n => q('.w__' + n).hidden = n !== step);
    q('.w__to').textContent = 'Код для номера ' + wallet.sent;
    q('.w__balance span').textContent = 'Ваш кешбек, ' + wallet.phone;
    const box = q('.w__use input');
    if (!box) return;
    const items = load(), sum = items.reduce((a, i) => a + i.qty * i.price, 0) - setSaving(items);
    const amount = Math.min(DEMO_BALANCE, Math.max(0, sum));
    box.checked = wallet.use;
    q('.w__use em').style.fontStyle = 'normal';
    q('.w__use em').textContent = 'Списати ' + money(amount);
    q('.w__use small').textContent = wallet.use
      ? 'До сплати ' + money(sum - amount) + ' замість ' + money(sum)
      : 'Бонуси залишаться на наступне замовлення';
  };
  q('.w__send').onclick = () => {
    if (!phoneOk(phone.value.trim())) {
      error(checkout ? 'Спочатку вкажіть номер телефону в кроці 1' : 'Номер у форматі 0XX XXX XX XX');
      phone.focus();
      return;
    }
    error('');
    wallet.sent = digits(phone.value);
    saveWallet();
    code.value = '';
    view(); code.focus();
  };
  const confirm = () => {
    if (code.value.trim() !== DEMO_CODE) { error('Неправильний код. Спробуйте ще раз.'); code.focus(); return; }
    error('');
    wallet.phone = wallet.sent;
    saveWallet();
    view();
    if (checkout) render();
  };
  q('.w__ok').onclick = confirm;
  code.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); confirm(); } };
  q('.w__back').onclick = () => { wallet.sent = ''; saveWallet(); error(''); view(); phone.focus(); };
  const box = q('.w__use input');
  if (box) box.onchange = () => { wallet.use = box.checked; saveWallet(); render(); };
  // інший номер у кроці 1 — потрібне нове підтвердження
  if (checkout) phone.addEventListener('input', () => {
    const owner = wallet.phone || wallet.sent;
    if (owner && digits(phone.value) !== owner) { wallet.phone = wallet.sent = ''; wallet.use = false; saveWallet(); error(''); render(); }
  });
  if (checkout) walletView = view;
  view();
}
window.openWallet = root => mountWallet(root);

// ---------- інформаційні вікна (умови, контакти тощо) — доступні з будь-якої сторінки ----------
(function(){
  const d = document.querySelector('.info'), t = d.querySelector('#infoTitle'), b = d.querySelector('.info__body');
  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-info]');
    if (!btn) return;
    const c = document.getElementById('i-' + btn.dataset.info).content.cloneNode(true), h = c.querySelector('h3');
    c.querySelectorAll('[data-cb-rate]').forEach(n => n.textContent = window.CASHBACK_RATE);
    t.textContent = h.textContent; h.remove(); b.replaceChildren(c);
    const w = b.querySelector('.w'); if (w) window.openWallet(w);
    if (!d.open) d.showModal(); b.scrollTop = 0;
  });
  d.querySelectorAll('.info__x,.info__ok').forEach(x => x.addEventListener('click', () => d.close()));
  d.addEventListener('click', e => { if (e.target === d) d.close(); });
})();

// ---------- нижня закріплена панель (.bar, .pr__buy): ховати на час клавіатури ----------
(function(){
  const NO_KB_TYPES = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file']);
  const isTextField = el => !!el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !NO_KB_TYPES.has(el.type);
  document.addEventListener('focusin', e => { if (isTextField(e.target)) document.body.classList.add('kb-hide-bar'); });
  document.addEventListener('focusout', e => {
    if (!isTextField(e.target)) return;
    requestAnimationFrame(() => { if (!isTextField(document.activeElement)) document.body.classList.remove('kb-hide-bar'); });
  });
})();
