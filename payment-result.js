(function () {
  'use strict';

  var params = new URLSearchParams(location.search);
  var token = params.get('token');
  var codOrder = params.get('order');
  if (!token) {
    try { token = sessionStorage.getItem('latiao_payment_token'); } catch (error) { }
  }
  var mark = document.getElementById('mark');
  var title = document.getElementById('title');
  var message = document.getElementById('message');
  var details = document.getElementById('details');
  var retry = document.getElementById('retry');
  var payAgain = document.getElementById('pay-again');
  var attempts = 0;
  var timer = null;
  var maxPolls = 15;
  var directRefreshUsed = false;

  function amount(cents) {
    return (Number(cents || 0) / 100).toLocaleString('uk-UA', { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + ' грн';
  }

  function show(state, data) {
    mark.className = 'mark';
    retry.hidden = true;
    payAgain.hidden = true;
    if (state === 'cod') {
      mark.textContent = '✓';
      details.hidden = false;
      details.textContent = 'Замовлення №' + data.orderNumber;
      title.textContent = 'Замовлення оформлено';
      message.textContent = 'Оплата — готівкою або карткою при отриманні на пошті.';
      try {
        localStorage.removeItem('latiao_cart');
        sessionStorage.removeItem('latiao_checkout');
        sessionStorage.removeItem('latiao_payment_token');
        sessionStorage.removeItem('latiao_checkout_idem');
      } catch (error) { }
      return;
    }
    details.hidden = !data;
    if (data) details.textContent = 'Замовлення №' + data.orderNumber + ' · ' + amount(data.amount);
    if (state === 'success') {
      mark.textContent = '✓';
      title.textContent = 'Оплату отримано';
      message.textContent = 'Дякуємо! Статус підтверджено сервером через Monobank.';
      try {
        localStorage.removeItem('latiao_cart');
        sessionStorage.removeItem('latiao_checkout');
        sessionStorage.removeItem('latiao_payment_token');
        sessionStorage.removeItem('latiao_checkout_idem');
      } catch (error) { }
      return;
    }
    if (state === 'failure' || state === 'expired' || state === 'cancelled' || state === 'reversed') {
      mark.textContent = '!';
      mark.classList.add('is-error');
      title.textContent = state === 'expired' ? 'Час рахунку минув' : state === 'reversed' ? 'Оплату повернено' : 'Оплату не завершено';
      message.textContent = 'Кошти не зараховано до замовлення. Можна створити новий рахунок.';
      payAgain.hidden = false;
      return;
    }
    mark.textContent = '…';
    mark.classList.add('is-waiting');
    title.textContent = 'Перевіряємо оплату';
    message.textContent = 'Monobank ще обробляє платіж. Не закривайте сторінку.';
  }

  function load(refresh) {
    if (!token || !/^[a-f0-9]{64}$/.test(token)) {
      show('failure');
      message.textContent = 'Не знайдено безпечний токен платежу.';
      return Promise.resolve();
    }
    return fetch('/api/payments/' + encodeURIComponent(token) + (refresh ? '?refresh=1' : ''), {
      headers: { Accept: 'application/json' },
      cache: 'no-store'
    }).then(function (response) {
      return response.json().then(function (payload) {
        if (!response.ok) throw new Error(payload.error || 'Не вдалося отримати статус.');
        return payload;
      });
    }).then(function (data) {
      show(data.status, data);
      if (data.status === 'pending' || data.status === 'processing') {
        attempts += 1;
        if (attempts < maxPolls) timer = setTimeout(function () { load(false); }, 3000);
        else if (!directRefreshUsed) {
          directRefreshUsed = true;
          timer = setTimeout(function () { load(true); }, 1000);
        } else {
          mark.classList.remove('is-waiting');
          message.textContent = 'Підтвердження займає більше часу. Статус можна перевірити вручну.';
          retry.hidden = false;
        }
      }
    }).catch(function (error) {
      mark.textContent = '!';
      mark.className = 'mark is-error';
      title.textContent = 'Не вдалося перевірити оплату';
      message.textContent = error.message;
      retry.hidden = false;
    });
  }

  retry.addEventListener('click', function () {
    clearTimeout(timer);
    attempts = 0;
    retry.hidden = true;
    show('pending');
    load(true);
    directRefreshUsed = true;
  });

  if (!token && codOrder && /^[A-F0-9]{8}$/i.test(codOrder)) {
    show('cod', { orderNumber: codOrder });
  } else {
    show('pending');
    load(false);
  }
})();
