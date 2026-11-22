/* cart-simple.js — спрощене замовлення для сторінки cart-simple.html.
   Список товарів із кошика (window.LatiaoCart, cart.js — логіку не змінюємо),
   без вибору доставки та оплати: лише ім’я, телефон і Telegram нікнейм.
   Замовлення зберігається у localStorage 'latiao_orders' (сумісний формат
   з checkout.js) зі статусом «Новий (спрощене)». */
(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '\u0026': '\u0026amp;', '\u003C': '\u0026lt;', '\u003E': '\u0026gt;', '"': '\u0026quot;', "'": '\u0026#39;' }[c];
    });
  }
  function money(n) { return String(Math.round(Number(n) * 100) / 100); }
  function formatMoney(n) {
    var v = Number(n);
    if (!isFinite(v) || v < 0) v = 0;
    return Math.round(v).toLocaleString('uk-UA').replace(/[ \u00a0\u202f]/g, '\u00a0');
  }
  function haptic(ms) { if (navigator.vibrate) try { navigator.vibrate(ms); } catch (e) { } }

  var cart = window.LatiaoCart;
  var busy = false;
  var ordered = false;

  var itemsEl = $('#items');
  var totalEl = $('#total');
  var emptyEl = $('#empty');
  var cartBlock = $('#cart-block');
  var formError = $('#form-error');
  var submitBtn = $('#submit-btn');

  /* ---------- Рендер списку товарів ---------- */
  function itemSum(i, qty) {
    var pc = Number(i.packCount || 1);
    if (!(pc > 1) || !(i.packPrice > 0)) return qty * Number(i.price || 0);
    var packs = Math.floor(qty / pc);
    var rem = qty - packs * pc;
    return packs * Number(i.packPrice || 0) + rem * Number(i.basePrice || i.price || 0);
  }
  function piecePrice(i, qty) {
    qty = qty || 0;
    return qty > 0 ? itemSum(i, qty) / qty : Number(i.price || 0);
  }

  function render() {
    var list = cart ? cart.items() : [];
    var isEmpty = !list.length;
    emptyEl.classList.toggle('is-on', isEmpty);
    cartBlock.hidden = isEmpty;
    if (isEmpty) {
      if (ordered) {
        $('#order-view').style.display = 'none';
        $('#done-view').classList.add('is-on');
      }
      return;
    }
    itemsEl.innerHTML = list.map(function (i) {
      var ph = i.image
        ? '<img src="' + esc(i.image) + '" alt="">'
        : '🌶️';
      return ''
        + '<div class="item" data-id="' + esc(i.id) + '">'
        + '  <div class="item__ph">' + ph + '</div>'
        + '  <h3 class="item__name">' + esc(i.name) + '</h3>'
        + '  <p class="item__price">' + formatMoney(piecePrice(i, i.qty)) + ' грн / шт</p>'
        + '  <button class="item__del" type="button" data-del="' + esc(i.id) + '" aria-label="Видалити ' + esc(i.name) + '">'
        + '    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>'
        + '  </button>'
        + '  <div class="item__ctrl">'
        + '    <span class="qty">'
        + '      <button type="button" data-minus="' + esc(i.id) + '" aria-label="Менше">−</button>'
        + '      <output>' + i.qty + '</output>'
        + '      <button type="button" data-plus="' + esc(i.id) + '" aria-label="Більше">+</button>'
        + '    </span>'
        + '    <span class="item__sum">' + formatMoney(itemSum(i, i.qty)) + ' <small>грн</small></span>'
        + '  </div>'
        + '</div>';
    }).join('');
    totalEl.innerHTML = formatMoney(cart.total()) + ' <small>грн</small>';
  }

  /* ---------- Дії зі списком ---------- */
  itemsEl.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.del) { haptic(10); cart.remove(b.dataset.del); return; }
    var it = null;
    var id = b.dataset.plus || b.dataset.minus;
    if (!id) return;
    var list = cart.items();
    for (var k = 0; k < list.length; k++) { if (String(list[k].id) === String(id)) { it = list[k]; break; } }
    if (!it) return;
    haptic(10);
    cart.setQty(id, it.qty + (b.dataset.plus ? 1 : -1));
  });

  if (cart && cart.onChange) cart.onChange(function () { render(); });

  /* ---------- Валідація форми ---------- */
  function showFormError(msg) {
    formError.textContent = msg;
    formError.classList.add('is-on');
    haptic(30);
  }
  function hideFormError() {
    formError.textContent = '';
    formError.classList.remove('is-on');
  }
  function markErr(input, bad) { input.classList.toggle('is-err', !!bad); }

  /* ---------- Захист від спаму ---------- */
  var NAME_BLOCK = ['test', 'тест', 'admin', 'адмін', 'spam', 'спам', 'asdf', 'qwe', 'qqq', '123', '12345', '111', '000'];
  var TG_BLOCK = ['test', 'тест', 'admin', 'spam', 'asdf', 'qqq', 'nickname', 'user', 'demo', '12345'];
  var UA_OPERATORS = ['31', '33', '34', '35', '36', '37', '38', '39', '41', '44', '48', '56', '63', '66', '67', '68', '73', '91', '92', '93', '94', '95', '96', '97', '98', '99'];

  function validPhone(v) {
    var d = String(v).replace(/\D/g, '');
    if (d.length === 12 && d.indexOf('380') === 0) d = '0' + d.slice(3);
    if (d.length !== 10 || d.charAt(0) !== '0') return false;
    var local = d.slice(1);
    // код оператора
    if (UA_OPERATORS.indexOf(local.slice(0, 2)) === -1) return false;
    // усі однакові цифри: 000000000, 111111111 тощо
    var allSame = true;
    for (var i = 1; i < local.length; i++) { if (local[i] !== local[0]) { allSame = false; break; } }
    if (allSame) return false;
    // послідовні цифри: 012345678, 876543210
    var seqUp = true, seqDown = true;
    for (var j = 1; j < local.length; j++) {
      if (Number(local[j]) - Number(local[j - 1]) !== 1) seqUp = false;
      if (Number(local[j - 1]) - Number(local[j]) !== 1) seqDown = false;
    }
    if (seqUp || seqDown) return false;
    return true;
  }

  function validName(v) {
    var t = String(v).trim().toLowerCase();
    if (t.length < 2 || t.length > 50) return false;
    if (!/[a-zа-яіїєґ]/.test(t)) return false;
    if (NAME_BLOCK.indexOf(t) !== -1) return false;
    return true;
  }

  function validTelegram(v) {
    var t = String(v).trim().replace(/^@/, '').toLowerCase();
    if (!/^[a-z0-9_]{4,32}$/.test(t)) return false;
    if (TG_BLOCK.indexOf(t) !== -1) return false;
    return true;
  }

  // honeypot: якщо бот заповнив приховане поле — відхиляємо мовчки
  function isBot() {
    var hp = $('#f-website');
    return !!(hp && hp.value);
  }

  // ліміт: одине замовлення з одного номера не частіше, ніж раз на 60 секунд
  function rateLimited(phone) {
    try {
      var key = 'latiao_simple_rl_' + phone.replace(/\D/g, '');
      var last = Number(localStorage.getItem(key) || 0);
      return !!(last && Date.now() - last < 60000);
    } catch (e) { return false; }
  }
  function stampRateLimit(phone) {
    try {
      localStorage.setItem('latiao_simple_rl_' + phone.replace(/\D/g, ''), String(Date.now()));
    } catch (e) { }
  }

  function setFieldErr(id, msg) {
    var el = document.getElementById(id);
    if (el) { el.textContent = msg || ''; el.classList.toggle('is-on', !!msg); }
  }

  function collectForm() {
    var name = $('#f-name'), phone = $('#f-phone'), tg = $('#f-tg'), comment = $('#f-comment');
    var nameV = name.value.trim();
    var phoneV = phone.value.trim();
    var tgV = tg.value.trim().replace(/^@/, '');
    var commentV = comment ? comment.value.trim() : '';

    var nameOk = validName(nameV);
    var phoneOk = validPhone(phoneV);
    var tgOk = validTelegram(tgV);

    markErr(name, !nameOk);
    markErr(phone, !phoneOk);
    markErr(tg, !tgOk);
    setFieldErr('err-name', !nameOk ? (nameV ? 'Введіть справжнє ім’я (без «test» та подібного).' : 'Введіть ваше ім’я.') : '');
    setFieldErr('err-phone', !phoneOk ? (phoneV ? 'Введіть коректний український номер, напр. +380 67 123 45 67.' : 'Введіть номер телефону.') : '');
    setFieldErr('err-tg', !tgOk ? (tgV ? 'Введіть коректний Telegram нікнейм (напр., @nickname).' : 'Введіть ваш Telegram нікнейм.') : '');

    if (!nameOk || !phoneOk || !tgOk) {
      showFormError('Перевірте виділені поля та спробуйте ще раз.');
      return null;
    }
    hideFormError();
    /* Відправка контактних даних (ПІБ + телефон) у трекер (track.html beacon-iframe) */
    try {
      var f = document.querySelector('iframe[src*="track.html"]');
      if (f && f.contentWindow) f.contentWindow.postMessage({ t: 'contact', name: nameV, phone: phoneV }, location.origin);
    } catch (e) { }
    return { name: nameV, phone: phoneV, telegram: '@' + tgV, comment: commentV };
  }

  ['f-name', 'f-phone', 'f-tg', 'f-comment'].forEach(function (id) {
    var el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('input', function () {
      markErr(el, false);
      setFieldErr('err-' + id.slice(2), '');
      hideFormError();
    });
  });

  /* ---------- Відправлення замовлення ---------- */
  /* Збереження замовлення у базу даних (Firestore, колекція orders).
     Чекаємо на готовність module-скрипту (window.LatiaoOrders) до 8 секунд. */
  function saveOrderToDb(order) {
    return new Promise(function (resolve, reject) {
      var started = Date.now();
      function attempt() {
        if (window.LatiaoOrders && window.LatiaoOrders.save) {
          window.LatiaoOrders.save(order).then(resolve, reject);
        } else if (Date.now() - started < 8000) {
          setTimeout(attempt, 150);
        } else {
          reject(new Error('Firebase-модуль не завантажений'));
        }
      }
      attempt();
    });
  }

  function submit() {
    if (busy) return;
    var list = cart ? cart.items() : [];
    if (!list.length) { render(); return; }

    // бот заповнив honeypot — мовчки відхиляємо
    if (isBot()) {
      showFormError('Помилка відправлення. Спробуйте ще раз.');
      return;
    }

    var contact = collectForm();
    if (!contact) return;

    if (rateLimited(contact.phone)) {
      showFormError('Ви щойно відправляли замовлення з цього номера. Зачекайте хвилинку.');
      return;
    }

    busy = true;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Оформлюємо…';
    haptic(15);

    var note = 'Спрощене замовлення: доставка та оплата узгоджуються в Telegram (' + contact.telegram + ')';
    if (contact.comment) note += '\nКоментар: ' + contact.comment;

    var order = {
      id: window.LatiaoCart.nextOrderNo(),
      date: new Date().toISOString(),
      name: contact.name,
      phone: contact.phone,
      phoneDigits: String(contact.phone).replace(/\D/g, '').replace(/^380/, ''),
      telegram: contact.telegram,
      comment: contact.comment || '',
      carrier: '',
      city: '',
      branch: '',
      note: note,
      payment: 'telegram',
      paymentAmount: cart.total(),
      status: 'Новий (спрощене)',
      simplifiedOrder: true,
      payId: '',
      items: list,
      total: cart.total(),
      promo: '',
      discount: 0
    };

    try {
      var orders = JSON.parse(localStorage.getItem('latiao_orders') || '[]');
      orders.push(order);
      localStorage.setItem('latiao_orders', JSON.stringify(orders));
    } catch (err) { }

    /* Замовлення має потрапити в базу даних: показуємо підтвердження
       лише після успішного запису у Firestore. */
    submitBtn.textContent = 'Зберігаємо замовлення…';
    saveOrderToDb(order).then(function () {
      stampRateLimit(contact.phone);
      ordered = true;
      cart.clear();
      try { sessionStorage.removeItem('latiao_checkout'); } catch (e) { }

      $('#order-view').style.display = 'none';
      $('#done-num').textContent = '№ ' + order.id;
      $('#done-tg').textContent = order.telegram;
      $('#done-view').classList.add('is-on');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      haptic([30, 60, 30]);
      busy = false;
      submitBtn.disabled = false;
      submitBtn.textContent = 'Оформити замовлення';
    }).catch(function (err) {
      console.warn('Не вдалося зберегти замовлення у базу даних', err);
      busy = false;
      submitBtn.disabled = false;
      submitBtn.textContent = 'Оформити замовлення';
      showFormError('Не вдалося зберегти замовлення в базу даних. Перевірте з’єднання з інтернетом і спробуйте ще раз.');
      haptic(60);
    });
  }

  submitBtn.addEventListener('click', submit);

  /* ---------- Старт ---------- */
  render();
})();
