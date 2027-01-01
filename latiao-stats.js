/* Latiao Snack: статистика (Grafana Faro + Google Таблиця) */
(function () {
  if (window.__latiaoStats || /admin/i.test(location.pathname)) return;
  window.__latiaoStats = true;

  var FARO_URL = 'https://faro-collector-prod-eu-north-0.grafana.net/collect/f7d1cc39c319f126e4ef5008371edbf2';
  var SHEET_URL = 'https://script.google.com/macros/s/AKfycby-_mKAvmA5W4Ui88a17Mx4R9YLr8W4WTKnw6qgGPLArveFnPgjNrbdtGic5FggNTcF/exec';

  function get(s, k) { try { return s.getItem(k); } catch (e) { return null; } }
  function set(s, k, v) { try { s.setItem(k, v); } catch (e) {} }
  function rnd() { return Math.random().toString(36).slice(2, 8); }

  var queue = [], ready = false;
  function push(name, data) {
    var a = {};
    Object.keys(data || {}).forEach(function (k) { a[k] = String(data[k] == null ? '' : data[k]); });
    if (!ready) { queue.push([name, a]); return; }
    window.faro.api.pushEvent(name, a);
  }

  var visit = get(sessionStorage, 'latiao_visit');
  if (!visit) { visit = Date.now().toString(36) + rnd(); set(sessionStorage, 'latiao_visit', visit); }

  function toSheet(name, data) {
    if (['page_view', 'ui_click', 'page_time', 'add_to_cart'].indexOf(name) < 0) return;
    try {
      navigator.sendBeacon(SHEET_URL, JSON.stringify(Object.assign({}, data, { visit: visit, event: name })));
    } catch (e) {}
  }
  function send(name, data) { push(name, data); toSheet(name, data || {}); }

  /* Назви сторінок: відповідають чотирьом реальним адресам сайту
     (index.html — головна й каталог разом, product.html, checkout.html,
     thank-you.html — підсумок після оформлення/оплати) */
  function screenName() {
    var p = location.pathname.toLowerCase();
    if (p.indexOf('thank-you') > -1) return 'Результат оплати';
    if (p.indexOf('checkout') > -1) return 'Оформлення';
    if (p.indexOf('product') > -1) return 'Товар';
    if (p === '/' || p === '' || /index(\.html)?$/.test(p)) return 'Головна';
    return location.pathname;
  }

  function device() {
    var ua = navigator.userAgent;
    if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'планшет';
    if (/iPhone|iPod/.test(ua)) return 'телефон';
    if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'телефон' : 'планшет';
    return "комп'ютер";
  }

  function source() {
    var utm = new URLSearchParams(location.search).get('utm_source');
    if (utm) return utm.slice(0, 60);
    if (!document.referrer) return 'прямий захід';
    var h;
    try { h = new URL(document.referrer).hostname; } catch (e) { return 'інше'; }
    return h === location.hostname ? 'переходи по сайту' : h;
  }

  function visitorType() {
    var raw = get(localStorage, 'latiao_visitor'), old = null, now = Date.now();
    try { old = JSON.parse(raw); } catch (e) {}
    var type = !raw ? 'новий' : (old && old.type && now - old.last < 1800000 ? old.type : 'повторний');
    set(localStorage, 'latiao_visitor', JSON.stringify({ type: type, last: now }));
    return type;
  }

  /* Сторінки та час на них */
  var screen_ = screenName(), url = location.href, since = Date.now(), seen = {};
  function pageView(src) {
    send('page_view', { screen: screen_, source: src, device: device(), visitor: visitorType() });
  }
  function pageTime() {
    if (since === null) return;
    var s = Math.round((Date.now() - since) / 1000);
    since = null;
    if (s > 0 && s < 3600) send('page_time', { screen: screen_, seconds: s });
  }
  function routeChanged() {
    if (location.href.split('#')[0] === url.split('#')[0] && !/^#\//.test(location.hash)) return;
    if (location.href === url) return;
    pageTime();
    url = location.href; screen_ = screenName(); since = Date.now(); seen = {};
    pageView('переходи по сайту');
  }
  ['pushState', 'replaceState'].forEach(function (m) {
    var orig = history[m];
    history[m] = function () { var r = orig.apply(this, arguments); setTimeout(routeChanged, 0); return r; };
  });
  window.addEventListener('popstate', routeChanged);
  window.addEventListener('hashchange', routeChanged);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') pageTime(); else since = Date.now();
  });
  window.addEventListener('pagehide', pageTime);
  setInterval(function () { if (document.visibilityState === 'visible') push('heartbeat', {}); }, 30000);

  /* Кліки */
  document.addEventListener('click', function (e) {
    var el = e.target.closest && e.target.closest('button, a, [role="button"], input[type="submit"]');
    if (!el || el.closest('[data-no-track]')) return;
    var label = (el.getAttribute('aria-label') || el.innerText || el.value || el.title || '')
      .replace(/\s+/g, ' ').trim()
      .replace(/\S+@\S+/g, '[email]').replace(/\+?\d[\d ()-]{7,}\d/g, '[номер]').slice(0, 60);
    if (label) send('ui_click', { button: label, screen: screen_ });
  }, true);

  /* Фото: не завантажились або повільні */
  window.addEventListener('error', function (e) {
    var t = e.target;
    if (t && t.tagName === 'IMG') push('img_error', { src: (t.currentSrc || t.src).split('?')[0], screen: screen_ });
  }, true);
  try {
    new PerformanceObserver(function (list) {
      list.getEntries().forEach(function (r) {
        if (r.initiatorType === 'img' && r.duration > 2000) {
          push('img_slow', { src: r.name.split('?')[0], screen: screen_, ms: Math.round(r.duration), kb: Math.round((r.transferSize || 0) / 1024) });
        }
      });
    }).observe({ type: 'resource', buffered: true });
  } catch (e) {}

  /* Функції, які викликає код сайту */
  window.trackAddToCart = function (name, price) { send('add_to_cart', { product: name, price: price }); };
  window.latiaoProductView = function (name) {
    if (!name || seen[name]) return;
    seen[name] = 1;
    push('product_view', { product: name });
  };
  window.latiaoCartSync = function (items) {
    if (!ready) { setTimeout(function () { window.latiaoCartSync(items); }, 1000); return; }
    var id = get(localStorage, 'latiao_cart_id');
    if (!id) { id = 'K-' + rnd(); set(localStorage, 'latiao_cart_id', id); }
    var old = {}, now = {};
    try { old = JSON.parse(get(localStorage, 'latiao_cart_sent')) || {}; } catch (e) {}
    (items || []).forEach(function (i) {
      var p = now[i.name] || { qty: 0, sum: 0 };
      now[i.name] = { qty: p.qty + Number(i.qty), sum: p.sum + Number(i.qty) * Number(i.price) };
    });
    Object.keys(Object.assign({}, old, now)).forEach(function (n) {
      var v = now[n] || { qty: 0, sum: 0 };
      if (old[n] && old[n].qty === v.qty) return;
      push('cart_item', { cart: id, product: n, qty: v.qty, sum: v.sum });
    });
    set(localStorage, 'latiao_cart_sent', JSON.stringify(now));
  };

  pageView(source());

  /* Grafana Faro */
  var s = document.createElement('script');
  s.src = 'https://unpkg.com/@grafana/faro-web-sdk@^1/dist/bundle/faro-web-sdk.iife.js';
  s.onload = function () {
    var sdk = window.GrafanaFaroWebSdk;
    sdk.initializeFaro({
      url: FARO_URL,
      app: { name: 'latiao-snack', version: '1.0.0', environment: 'production' },
      instrumentations: sdk.getWebInstrumentations({ captureConsole: false })
    });
    ready = true;
    queue.splice(0).forEach(function (q) { window.faro.api.pushEvent(q[0], q[1]); });
  };
  document.head.appendChild(s);
})();
