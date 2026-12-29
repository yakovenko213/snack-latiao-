/* checkout.js — оформлення на одній сторінці.
   Замовлення й оплата йдуть через сервер (window.LatiaoPaymentApi → /api/orders,
   /api/payments): сервер рахує ціни, перевіряє залишки й створює рахунок
   Monobank; клієнт лише передає товари, контакти й доставку і переходить
   на отриманий pageUrl. Покинуті кошики — window.LatiaoAbandoned (/api/abandoned). */
(function () {
  'use strict';
  var cart = window.LatiaoCart;
  var $ = function (s) { return document.querySelector(s); };
  var MIN_ORDER = 100, KEY = 'latiao_checkout', ABANDON_KEY = 'latiao_abandon';
  var FIELDS = ['f-name', 'f-phone', 'f-tg', 'f-city', 'f-area', 'f-district', 'f-branch', 'f-note'];
  var busy = false, ordered = false, timer = null;
  var ICON_DEL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  var pendingRemoval = null;

  var radio = function (n) { return $('input[name="' + n + '"]:checked').value; };
  var check = function (n, v) { $('input[name="' + n + '"][value="' + v + '"]').checked = true; };
  var val = function (id) { return $('#' + id).value.trim(); };
  var digits = function (v) { return String(v || '').replace(/\D/g, '').replace(/^380/, ''); };
  var carrierName = function () { return radio('carrier') === 'np' ? 'Нова Пошта' : 'Укрпошта'; };

  function codAllowed() { return radio('carrier') === 'np'; }
  function commission() { return Math.ceil(cart.total() * 0.02 + 20); }

  function render() {
    if (ordered) return;
    var list = cart.items(), total = cart.total(), free = window.FREE_SHIPPING_THRESHOLD;
    $('#empty').hidden = !!list.length;
    $('#full').hidden = !list.length;
    $('#items').innerHTML = list.map(function (i) {
      var stock = cart.stockFor(i);
      var hasLimit = stock !== null && stock !== undefined;
      var atMax = hasLimit && i.qty >= stock;
      return '<li class="co-item" data-id="' + Shop.esc(i.id) + '">'
        + '<button type="button" class="co-del" data-del-act aria-label="Видалити ' + Shop.esc(i.name) + '">' + ICON_DEL + '</button>'
        + '<div class="co-item__ph"><img src="' + Shop.esc(i.image || 'image/image-svgrepo-com.svg') + '" alt="" loading="lazy"></div>'
        + '<div class="co-item__body"><p class="co-item__name">' + Shop.esc(i.name) + '</p>'
        + '<div class="co-item__row">'
        + '<div class="co-qty">'
        + '<button type="button" class="co-qty__btn" data-qty-act="dec" aria-label="Менше"' + (i.qty <= 1 ? ' disabled' : '') + '>−</button>'
        + '<span class="co-qty__val">' + i.qty + ' шт</span>'
        + '<button type="button" class="co-qty__btn" data-qty-act="inc" aria-label="Більше"' + (atMax ? ' disabled' : '') + '>+</button>'
        + '</div>'
        + '<span class="co-item__sum">' + Shop.money(Shop.itemSum(i)) + '</span>'
        + '</div>'
        + (atMax ? '<p class="co-item__note">Більше немає в наявності</p>' : '')
        + '</div></li>';
    }).join('');
    $('[data-sub]').textContent = $('[data-total]').textContent = Shop.money(total);
    $('[data-ship]').textContent = total >= free ? 'безкоштовно' : 'за тарифом перевізника';
    $('[data-free]').innerHTML = '<a href="cart-simple.html" class="underline">Змінити кошик</a>';
    var up = radio('carrier') === 'up';
    $('#f-city-label').textContent = up ? 'Місто або село' : 'Місто';
    $('#f-up-address').hidden = !up;
    $('#f-branch-label').textContent = up ? 'Поштовий індекс' : 'Номер відділення або поштомату';
    $('#f-branch-err').textContent = up ? 'Індекс — 5 цифр' : 'Вкажіть відділення';
    var cod = $('input[name="pay"][value="cod"]');
    cod.disabled = !codAllowed();
    cod.closest('label').hidden = !codAllowed();
    if (cod.disabled) check('pay', 'online');
    var isCod = radio('pay') === 'cod';
    $('#cod-note').hidden = !isCod;
    $('#cod-note').textContent = 'Оплата на пошті: ' + Shop.money(total) + ' і комісія Нової Пошти ' + Shop.money(commission()) + '.';
    $('#submit').textContent = 'Підтвердити замовлення · ' + Shop.money(total);
    $('#submit').disabled = total < MIN_ORDER;
    showError(total < MIN_ORDER ? 'Мінімальна сума замовлення — ' + MIN_ORDER + ' грн.' : '');
  }
  function showError(msg) { $('#form-error').textContent = msg; $('#form-error').hidden = !msg; }

  /* ---------- Перевірка ---------- */
  function validPhone(v) {
    var d = digits(v);
    return /^\d{9}$/.test(d) && /^(3[13-9]|4[148]|56|6[3678]|73|9[1-9])/.test(d) && !/^(\d)\1{8}$/.test(d);
  }
  function validate() {
    var bad = {
      'f-name': val('f-name').length < 2,
      'f-phone': !validPhone(val('f-phone')),
      'f-tg': !/^@?[A-Za-z0-9_]{4,32}$/.test(val('f-tg')),
      'f-city': !val('f-city'),
      'f-area': radio('carrier') === 'up' && !val('f-area'),
      'f-district': radio('carrier') === 'up' && !val('f-district'),
      'f-branch': radio('carrier') === 'up' ? !/^\d{5}$/.test(val('f-branch')) : !val('f-branch'),
      'f-terms': !$('#f-terms').checked
    };
    var first = null;
    Object.keys(bad).forEach(function (id) {
      $('#' + id).setAttribute('aria-invalid', String(bad[id]));
      $('#' + id + '-err').hidden = !bad[id];
      if (bad[id] && !first) first = $('#' + id);
    });
    if (first) first.focus();
    return !first;
  }

  /* ---------- Чернетка та покинуті кошики ---------- */
  function data() {
    var o = { carrier: radio('carrier'), pay: radio('pay') };
    FIELDS.forEach(function (id) { o[id] = val(id); });
    return o;
  }
  function storedAbandon() { try { return JSON.parse(localStorage.getItem(ABANDON_KEY) || 'null'); } catch (e) { return null; } }
  function sync() {
    try { sessionStorage.setItem(KEY, JSON.stringify({ draft: data() })); } catch (e) { }
    clearTimeout(timer);
    timer = setTimeout(function () {
      var api = window.LatiaoAbandoned;
      if (!api || ordered || !cart.items().length || !validPhone(val('f-phone'))) return;
      var rec = storedAbandon() || { id: 'AC-' + Date.now().toString(36).toUpperCase() + '-' + Math.random().toString(36).slice(2, 7).toUpperCase(), createdAt: new Date().toISOString() };
      try { localStorage.setItem(ABANDON_KEY, JSON.stringify(rec)); } catch (e) { }
      api.save(rec.id, {
        name: val('f-name'), phone: val('f-phone'), telegram: val('f-tg'), note: val('f-note'), carrier: carrierName(), city: val('f-city'), area: val('f-area'), district: val('f-district'), branch: val('f-branch'),
        paymentMethod: radio('pay'), step: 1, total: cart.total(), createdAt: rec.createdAt,
        items: cart.items().map(function (i) { return { id: String(i.id), name: i.name, price: Number(i.price) || 0, qty: i.qty, sku: i.sku || '', image: i.image || '', unit: i.unit || '', packCount: Number(i.packCount) || 1, packPrice: Number(i.packPrice) || 0, basePrice: Number(i.basePrice) || 0 }; })
      }).catch(function (e) { console.warn('Покинуті кошики: не вдалося зберегти', e); });
    }, 600);
  }


  /* ---------- Кількість та видалення товару в кошику ---------- */
  function clearPendingRemoval() {
    if (pendingRemoval) { clearTimeout(pendingRemoval.timer); pendingRemoval = null; }
  }
  function showUndo(item) {
    clearPendingRemoval();
    $('#undo-toast').hidden = false;
    pendingRemoval = {
      item: item,
      timer: setTimeout(function () { pendingRemoval = null; $('#undo-toast').hidden = true; }, 5000)
    };
  }
  $('#undo-toast-btn').addEventListener('click', function () {
    if (!pendingRemoval) return;
    var item = pendingRemoval.item;
    clearPendingRemoval();
    $('#undo-toast').hidden = true;
    cart.restore(item);
  });
  $('#items').addEventListener('click', function (e) {
    var li = e.target.closest('[data-id]');
    if (!li) return;
    var id = li.getAttribute('data-id');
    if (e.target.closest('[data-del-act]')) {
      var item = cart.items().filter(function (x) { return String(x.id) === id; })[0];
      if (!item) return;
      cart.remove(id);
      showUndo(item);
      return;
    }
    var btn = e.target.closest('[data-qty-act]');
    if (!btn) return;
    var it = cart.items().filter(function (x) { return String(x.id) === id; })[0];
    if (!it) return;
    if (btn.getAttribute('data-qty-act') === 'inc') {
      var stock = cart.stockFor(it);
      var max = stock !== null && stock !== undefined ? stock : 99;
      if (it.qty < max) cart.setQty(it.id, it.qty + 1);
    } else if (it.qty > 1) {
      cart.setQty(it.id, it.qty - 1);
    }
  });

  /* ---------- Відправлення ---------- */
  var IDEM_KEY = 'latiao_checkout_idem';
  function idemKey() {
    try {
      var k = sessionStorage.getItem(IDEM_KEY);
      if (!k) {
        k = (window.crypto && crypto.randomUUID ? crypto.randomUUID() : (Date.now().toString(36) + Math.random().toString(36).slice(2))).replace(/-/g, '');
        sessionStorage.setItem(IDEM_KEY, k);
      }
      return k;
    } catch (e) { return Date.now().toString(36) + Math.random().toString(36).slice(2); }
  }
  function waitForApi() {
    return new Promise(function (resolve, reject) {
      var started = Date.now();
      (function attempt() {
        if (window.LatiaoPaymentApi) resolve(window.LatiaoPaymentApi);
        else if (Date.now() - started < 8000) setTimeout(attempt, 150);
        else reject(new Error('Платіжний модуль не завантажений. Перезавантажте сторінку.'));
      })();
    });
  }
  function submit(e) {
    e.preventDefault();
    if (busy || cart.total() < MIN_ORDER || $('#f-website').value || !validate()) return;
    var cod = radio('pay') === 'cod';
    var isUp = radio('carrier') === 'up';
    var tg = '@' + val('f-tg').replace(/^@/, '');
    var payload = {
      idempotencyKey: idemKey(),
      contact: { name: val('f-name'), phone: val('f-phone'), telegram: tg, note: val('f-note') },
      delivery: isUp
        ? { carrier: 'up', city: val('f-city'), branch: val('f-branch'), area: val('f-area'), district: val('f-district') }
        : { carrier: 'np', city: val('f-city'), branch: val('f-branch') },
      paymentMethod: cod ? 'cod' : 'online',
      items: cart.items().map(function (i) { return { productId: String(i.id), qty: i.qty, packCount: Number(i.packCount) || 1 }; })
    };
    var abandonRec = storedAbandon();
    busy = true;
    $('#submit').disabled = true;
    $('#submit').textContent = 'Створюємо замовлення…';
    waitForApi().then(function (api) {
      return api.createOrder(payload).then(function (order) {
        /* «При отриманні» — без передоплати: рахунок Monobank не створюємо,
           одразу переходимо на сторінку підтвердження замовлення. */
        if (cod) return { cod: true, order: order };
        $('#submit').textContent = 'Переходимо до оплати…';
        return api.createPayment(order.orderId, 'full').then(function (payment) {
          return { cod: false, payment: payment };
        });
      });
    }).then(function (result) {
      ordered = true;
      clearTimeout(timer);
      if (!result.cod) {
        try { sessionStorage.setItem('latiao_payment_token', result.payment.publicToken); } catch (err) { }
      }
      if (abandonRec && window.LatiaoAbandoned) window.LatiaoAbandoned.remove(abandonRec.id).catch(function () { });
      try { localStorage.removeItem(ABANDON_KEY); } catch (err) { }
      var frame = document.querySelector('iframe[src*="track.html"]');
      if (frame && frame.contentWindow) frame.contentWindow.postMessage({ t: 'contact', name: val('f-name'), phone: val('f-phone') }, location.origin);
      location.href = result.cod
        ? 'payment-result.html?order=' + encodeURIComponent(result.order.orderNumber)
        : result.payment.pageUrl;
    }).catch(function (err) {
      console.warn('Не вдалося оформити замовлення', err);
      busy = false; render();
      showError(err && err.message ? err.message : 'Не вдалося оформити замовлення. Перевірте інтернет і спробуйте ще раз.');
    });
  }

  /* ---------- Старт ---------- */
  try {
    var d = (JSON.parse(sessionStorage.getItem(KEY) || '{}') || {}).draft;
    if (d) { FIELDS.forEach(function (id) { $('#' + id).value = d[id] || ''; }); check('carrier', d.carrier || 'np'); check('pay', d.pay || 'online'); }
  } catch (e) { }
  $('#f-phone').addEventListener('input', function () {
    var x = digits(this.value).slice(0, 9);
    this.value = '+380' + (x ? ' ' + [x.slice(0, 2), x.slice(2, 5), x.slice(5, 7), x.slice(7, 9)].filter(Boolean).join(' ') : '');
  });
  $('#f-tg').addEventListener('input', function () {
    var clean = this.value.replace(/^@/, '').replace(/[^A-Za-z0-9_]/g, '').slice(0, 32);
    this.value = clean ? '@' + clean : '';
  });

  /* ---------- Автопідказки Нової Пошти: місто та відділення/поштомат ---------- */
  function debounce(fn, ms) {
    var t;
    return function () {
      var args = arguments, ctx = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(ctx, args); }, ms);
    };
  }
  function npFetch(path, signal) {
    return fetch('/api' + path, { signal: signal }).then(function (r) { return r.ok ? r.json() : { items: [] }; }).then(function (d) { return d.items || []; }).catch(function (e) { if (e && e.name === 'AbortError') throw e; return []; });
  }
  function setupAutocomplete(opts) {
    var input = opts.input, list = opts.list, items = [], activeIndex = -1, controller = null, reqId = 0;
    function close() { list.hidden = true; list.innerHTML = ''; items = []; activeIndex = -1; input.setAttribute('aria-expanded', 'false'); }
    function open() { list.hidden = false; input.setAttribute('aria-expanded', 'true'); }
    function renderList() {
      if (!items.length) { list.innerHTML = '<li class="np-ac__empty">Нічого не знайдено</li>'; open(); return; }
      list.innerHTML = items.map(function (it, i) {
        return '<li role="option" data-i="' + i + '" aria-selected="' + (i === activeIndex) + '">' + opts.renderItem(it) + '</li>';
      }).join('');
      open();
    }
    var runSearch = debounce(function (query) {
      var myReq = ++reqId;
      if (controller) controller.abort();
      controller = new AbortController();
      opts.fetchItems(query, controller.signal).then(function (res) {
        if (myReq !== reqId) return;
        items = res || []; activeIndex = -1;
        renderList();
      }).catch(function (e) {
        if (e && e.name === 'AbortError') return;
        if (myReq !== reqId) return;
        close();
      });
    }, 250);
    input.addEventListener('input', function () {
      var q = input.value.trim();
      if (opts.onInput) opts.onInput();
      if (!opts.shouldSearch(q)) { close(); return; }
      list.innerHTML = '<li class="np-ac__loading">Пошук…</li>'; open();
      runSearch(q);
    });
    input.addEventListener('keydown', function (e) {
      if (list.hidden) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); activeIndex = Math.min(items.length - 1, activeIndex + 1); renderList(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); activeIndex = Math.max(0, activeIndex - 1); renderList(); }
      else if (e.key === 'Enter') { if (activeIndex >= 0 && items[activeIndex]) { e.preventDefault(); opts.onSelect(items[activeIndex]); close(); } }
      else if (e.key === 'Escape') { close(); }
    });
    list.addEventListener('mousedown', function (e) {
      var li = e.target.closest('li[data-i]');
      if (!li) return;
      e.preventDefault();
      var item = items[Number(li.getAttribute('data-i'))];
      if (item) { opts.onSelect(item); close(); }
    });
    document.addEventListener('click', function (e) {
      if (e.target !== input && !list.contains(e.target)) close();
    });
    return { close: close, reset: function () { close(); } };
  }

  function hasCityContext() { return !!val('f-city-ref') || val('f-city').length >= 2; }
  function updateBranchAvailability() { $('#f-branch').disabled = radio('carrier') === 'np' && !hasCityContext(); }

  var cityAC = setupAutocomplete({
    input: $('#f-city'), list: $('#f-city-ac'),
    shouldSearch: function (q) { return radio('carrier') === 'np' && q.length >= 2; },
    fetchItems: function (q, signal) { return npFetch('/np/cities?q=' + encodeURIComponent(q), signal); },
    renderItem: function (c) { return Shop.esc(c.name) + (c.area ? '<small>' + Shop.esc(c.area) + '</small>' : ''); },
    onInput: function () { $('#f-city-ref').value = ''; $('#f-branch').value = ''; branchAC.reset(); updateBranchAvailability(); },
    onSelect: function (c) {
      $('#f-city').value = c.name; $('#f-city-ref').value = c.ref;
      $('#f-city').removeAttribute('aria-invalid'); $('#f-city-err').hidden = true;
      updateBranchAvailability(); sync();
      $('#f-branch').focus();
    }
  });
  var branchAC = setupAutocomplete({
    input: $('#f-branch'), list: $('#f-branch-ac'),
    shouldSearch: function (q) { return radio('carrier') === 'np' && hasCityContext(); },
    fetchItems: function (q, signal) {
      var ref = val('f-city-ref'), city = val('f-city');
      var path = '/np/warehouses?q=' + encodeURIComponent(q);
      path += ref ? '&cityRef=' + encodeURIComponent(ref) : '&city=' + encodeURIComponent(city);
      return npFetch(path, signal);
    },
    renderItem: function (w) { return Shop.esc(w.description); },
    onSelect: function (w) {
      $('#f-branch').value = w.description;
      $('#f-branch').removeAttribute('aria-invalid'); $('#f-branch-err').hidden = true;
      sync();
    }
  });
  $('#f-branch').addEventListener('focus', function () {
    if (radio('carrier') === 'np' && hasCityContext() && !this.value) this.dispatchEvent(new Event('input'));
  });

  $('#form').addEventListener('input', function (e) {
    if (e.target.id) { e.target.removeAttribute('aria-invalid'); var m = $('#' + e.target.id + '-err'); if (m) m.hidden = true; }
    sync();
  });
  $('#form').addEventListener('change', function (e) {
    if (e.target.name === 'carrier') { $('#f-branch').value = ''; branchAC.reset(); updateBranchAvailability(); }
    if (e.target.type === 'radio') { render(); sync(); }
  });
  updateBranchAvailability();
  $('#form').addEventListener('submit', submit);
  cart.onChange(render);
  render();
  cart.fetchStocks().then(render);
})();
