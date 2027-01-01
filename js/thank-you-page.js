// Скрипт сторінки подяки. Підключається після catalog-data.js і cart.js.
// Показує останнє оформлене замовлення, збережене checkout-page.js у sessionStorage.

function rows(list, data) {
  $(list).replaceChildren(...data.filter(([, v]) => v).map(([k, v]) => {
    const row = el('div');
    row.append(el('dt', '', k), el('dd', '', v));
    return row;
  }));
}
function showThanks(o) {
  const used = o.used || 0, paid = o.sum - used, bonus = cashback(paid);
  const cod = o.pay === 'При отриманні', free = o.sum >= FREE_FROM;
  $('.ty__num').textContent = 'Замовлення № ' + o.number;
  $('.ty__copytext').textContent = 'Копіювати';
  $('.ty__copy').onclick = () => {
    const done = text => $('.ty__copytext').textContent = text;
    if (!navigator.clipboard) return done('Виділіть і скопіюйте вручну');
    navigator.clipboard.writeText(o.number).then(() => done('Скопійовано ✓'), () => done('Не вдалося скопіювати'));
  };
  $('.ty__lead').textContent = cod
    ? 'Оплатите ' + money(paid) + ', коли забиратимете посилку.'
    : 'Сума за товари — ' + money(paid) + ', спосіб оплати — онлайн.';
  const steps = [
    ['done', 'Замовлення оформлене', 'Збережіть номер замовлення.'],
    ['now', 'Пакуємо та відправляємо', 'У день замовлення, ' + (o.delivery === 'Укрпошта' ? 'Укрпоштою.' : 'Новою поштою.')],
    ['', 'Забираєте посилку', o.address]
  ];
  $('.ty__steps').replaceChildren(...steps.map(([state, title, text], n) => {
    const li = el('li', state);
    if (state === 'now') li.setAttribute('aria-current', 'step');
    li.append(el('i', '', state === 'done' ? '✓' : n + 1), el('b', '', title), el('span', '', text));
    return li;
  }));
  $('.ty__cb').hidden = !bonus;
  $('.ty__cb b').textContent = '+' + money(bonus);
  $('.ty__items').replaceChildren(...o.items.map(i => {
    const li = el('li');
    const img = el('img');
    img.src = CATALOG[i.id].image; img.alt = '';
    const info = el('div');
    info.append(el('span', '', i.name), el('small', '', i.qty + ' × ' + money(i.price)));
    li.append(img, info, el('b', '', money(i.price * i.qty)));
    return li;
  }));
  const goods = o.items.reduce((a, i) => a + i.qty * i.price, 0);
  rows('.ty__totals', [['Товари', money(goods)], ...(o.off ? [['Знижка за набір', '−' + money(o.off)]] : []),
    ...(used ? [['Списано кешбек', '−' + money(used)]] : []),
    ['Доставка', free ? 'Безкоштовно' : 'За тарифом перевізника'], ['До сплати за товари', money(paid)]]);
  rows('.ty__person', [['ПІБ', o.pib], ['Телефон', o.phone], ['Telegram', o.tg]]);
  rows('.ty__ship', [['Перевізник', o.delivery], ['Адреса', o.address], ['Оплата', o.pay], ['Коментар', o.note]]);
}

let lastOrder = null;
try { lastOrder = JSON.parse(sessionStorage.getItem('latiao_last_order')); } catch (e) {}
if (!lastOrder) location.href = 'index.html';
else { showThanks(lastOrder); $('.ty h2').focus({ preventScroll: true }); render(); }
