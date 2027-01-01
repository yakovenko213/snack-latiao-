// Скрипт сторінки оформлення замовлення. Підключається після catalog-data.js і cart.js.

const form = $('#order');
if (window.CASHBACK_VISIBLE !== false) {
  mountWallet($('#wco'), form.elements.phone);
} else {
  // кешбек вимкнено в адмін-панелі: нумеруємо розділи форми без пропуску
  document.querySelectorAll('#order > fieldset:not(.cashback-field) > legend').forEach((legend, i) => {
    legend.textContent = legend.textContent.replace(/^\d+\./, (i + 1) + '.');
  });
}

function renderOrder(items, sum) {
  $('.co__sum ul').replaceChildren(...items.map(i => {
    const li = el('li');
    const img = el('img');
    img.src = i.image || ''; img.alt = '';
    const info = el('div', 'co__info');
    const row = el('div', 'co__ctrl');
    const box = el('div', 'cart__qty');
    const plus = control('+', 'Більше: ' + i.name, () => step(i.id, 1, 1));
    plus.disabled = i.qty >= stockOf(i.id);
    box.append(control('−', 'Менше: ' + i.name, () => step(i.id, -1, 0)), el('span', '', i.qty), plus);
    box.firstChild.disabled = i.qty <= 1;
    row.append(box, control('Видалити', 'Видалити: ' + i.name, () => step(i.id, -i.qty, -1), 'co__del'));
    info.append(el('span', '', i.name), el('b', '', money(i.price * i.qty)), row);
    if (i.qty >= stockOf(i.id)) info.append(el('small', 'cart__max', 'Більше поки немає'));
    li.append(img, info);
    return li;
  }));
  if (!items.length) $('.co__sum ul').append(el('li', 'co__none', 'Кошик порожній. Поверніться до покупок і оберіть снеки.'));
  const min = $('.co__min');
  min.hidden = !items.length || sum >= MIN_ORDER;
  min.textContent = 'Мінімальне замовлення — 100 грн. Додайте товарів ще на ' + money(Math.max(0, MIN_ORDER - sum)) + ', щоб оформити.';
  const used = usedCashback(sum);
  $('#total').textContent = money(sum - used);
  $('.co__used').hidden = !used;
  $('.co__used b').textContent = '−' + money(used);
  $('.co__off').hidden = !setSaving(items);
  $('.co__off b').textContent = '−' + money(setSaving(items));
  $('#ship').textContent = sum >= FREE_FROM ? 'безкоштовно' : 'за тарифом перевізника';
  $('.co__submit').disabled = sum < MIN_ORDER;
  $('.co__submit').textContent = sum < MIN_ORDER ? 'Мінімальна сума 100 грн' : 'Підтвердити замовлення · ' + money(sum - used);
  if (walletView) walletView();
}
window.renderOrder = renderOrder;

function step(id, delta, button) {
  const index = load().findIndex(i => i.id === id);
  change(id, delta);
  const row = $('.co__sum ul').children[index];
  const target = button >= 0 && row && row.querySelectorAll('.cart__qty button')[button];
  if (target && !target.disabled) target.focus({ preventScroll: true });
  else if (row && row.querySelector('button:not(:disabled)')) row.querySelector('button:not(:disabled)').focus({ preventScroll: true });
}

const rules = {
  pib: v => v.split(/\s+/).length >= 2 ? '' : 'Вкажіть прізвище та ім’я',
  phone: v => phoneOk(v) ? '' : 'Номер у форматі 0XX XXX XX XX',
  tg: v => /^@?[A-Za-z0-9_]{5,32}$/.test(v) ? '' : 'Латиницею, від 5 символів, наприклад @latiao_fan',
  city: v => v.length >= 2 ? '' : 'Вкажіть населений пункт',
  region: v => form.delivery.value !== 'up' || v.length >= 2 ? '' : 'Вкажіть область',
  district: v => form.delivery.value !== 'up' || v.length >= 2 ? '' : 'Вкажіть район',
  branch: v => form.delivery.value === 'up'
    ? (/^\d{5}$/.test(v) ? '' : 'Індекс складається з 5 цифр')
    : (/^\d{1,6}$/.test(v) ? '' : 'Вкажіть номер цифрами')
};
function check(name) {
  const input = form.elements[name];
  const message = rules[name](input.value.trim());
  input.setAttribute('aria-invalid', !!message);
  input.parentElement.querySelector('small').textContent = message;
  return !message;
}
Object.keys(rules).forEach(n => {
  form.elements[n].addEventListener('blur', () => { if (form.elements[n].value) check(n); });
  form.elements[n].addEventListener('input', () => { if (form.elements[n].getAttribute('aria-invalid') === 'true') check(n); });
});
// Укрпошта: область, район, індекс і лише онлайн-оплата
function syncDelivery() {
  const up = form.delivery.value === 'up';
  document.querySelectorAll('.up-only').forEach(f => f.hidden = !up);
  $('#branchLabel').textContent = up ? 'Поштовий індекс' : 'Номер відділення або поштомата';
  const cod = form.querySelector('input[name="pay"][value="cod"]');
  cod.disabled = up;
  if (up) form.querySelector('input[name="pay"][value="online"]').checked = true;
  cod.closest('.opt').querySelector('small').textContent = up ? 'Недоступно для Укрпошти' : 'Платите, коли забираєте посилку';
}
form.addEventListener('change', e => {
  if (e.target.name !== 'delivery') return;
  ['region', 'district', 'branch'].forEach(n => {
    const input = form.elements[n];
    input.removeAttribute('aria-invalid');
    input.parentElement.querySelector('small').textContent = '';
  });
  form.branch.value = '';
  syncDelivery();
});
form.addEventListener('submit', e => {
  e.preventDefault();
  const bad = Object.keys(rules).filter(n => !check(n));
  $('.co__error').hidden = !bad.length;
  $('.co__error').textContent = 'Перевірте поля, позначені червоним';
  if (bad.length) { form.elements[bad[0]].focus(); return; }
  const items = load();
  const off = setSaving(items), sum = items.reduce((s, i) => s + i.qty * i.price, 0) - off;
  if (sum < MIN_ORDER) return;
  // тут буде відправлення замовлення на сервер
  const val = n => form.elements[n] ? form.elements[n].value.trim() : '';
  const up = form.delivery.value === 'up';
  const lastOrder = {
    number: 'TEST-' + String(Date.now()).slice(-6),
    items: items.map(i => ({ id: i.id, name: i.name, qty: i.qty, price: i.price })),
    sum,
    off,
    used: usedCashback(sum),
    pib: val('pib'), phone: val('phone'), tg: '@' + val('tg').replace(/^@/, ''),
    delivery: up ? 'Укрпошта' : 'Нова пошта',
    address: up
      ? [val('city'), val('district') + ' район', val('region') + ' область', 'індекс ' + val('branch')]
          .map(s => s.replace(/(район|область)\s+(район|область)$/, '$2')).join(', ')
      : val('city') + ', відділення / поштомат № ' + val('branch'),
    pay: form.pay.value === 'cod' ? 'При отриманні' : 'Онлайн',
    note: val('note')
  };
  try { sessionStorage.setItem('latiao_last_order', JSON.stringify(lastOrder)); } catch (err) {}
  wallet.phone = wallet.sent = ''; wallet.use = false;
  saveWallet();
  save([]); form.reset(); syncDelivery();
  location.href = 'thank-you.html';
});

syncDelivery();
render();
$('.co h1').focus({ preventScroll: true });
