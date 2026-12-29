/* cart-simple.js — сторінка кошика. Дані кошика: window.LatiaoCart (cart.js). */
(function () {
  'use strict';
  var cart = window.LatiaoCart, MIN_ORDER = 100;
  var $ = function (s) { return document.querySelector(s); };
  var btn = 'flex h-8 w-8 items-center justify-center rounded-full disabled:opacity-30';
  function render() {
    var list = cart.items(), total = cart.total(), free = window.FREE_SHIPPING_THRESHOLD;
    $('#empty').hidden = !!list.length;
    $('#full').hidden = !list.length;
    $('#items').innerHTML = list.map(function (i) {
      var e = Shop.esc, id = e(i.id), st = cart.stockFor(i);
      return '<li class="flex gap-4 py-5"><div class="h-24 w-20 shrink-0 rounded-2xl bg-[#F4F3EF] p-2"><img src="' + e(i.image || 'image/image-svgrepo-com.svg') + '" alt="" class="h-full w-full object-contain"></div>'
        + '<div class="min-w-0 flex-1"><div class="flex justify-between gap-3"><h3 class="text-sm font-medium">' + e(i.name) + '</h3><span class="shrink-0 text-sm font-semibold">' + Shop.money(Shop.itemSum(i)) + '</span></div>'
        + '<p class="mt-1 text-sm text-[#666]">' + Shop.money(Shop.itemSum(i) / i.qty) + ' / шт</p>'
        + '<div class="mt-3 flex items-center justify-between"><div class="inline-flex items-center rounded-full border border-[#E5E5E0] bg-white p-0.5">'
        + '<button type="button" class="' + btn + '" data-qty-id="' + id + '" data-d="-1" aria-label="Менше"' + (i.qty <= 1 ? ' disabled' : '') + '>−</button><span class="w-7 text-center text-sm">' + i.qty + '</span>'
        + '<button type="button" class="' + btn + '" data-qty-id="' + id + '" data-d="1" aria-label="Більше"' + (st !== null && i.qty >= st ? ' disabled' : '') + '>+</button></div>'
        + '<button type="button" data-del="' + id + '" class="p-2 text-sm text-[#666] underline">Видалити</button></div></div></li>';
    }).join('');
    document.querySelectorAll('[data-sub]').forEach(function (e) { e.textContent = Shop.money(total); });
    document.querySelectorAll('[data-ship]').forEach(function (e) { e.textContent = total >= free ? 'безкоштовно' : 'за тарифом перевізника'; });
    document.querySelectorAll('[data-total]').forEach(function (e) { e.textContent = Shop.money(total); });
    $('[data-free]').textContent = total >= free ? 'Доставка безкоштовна.' : 'До безкоштовної доставки ще ' + Shop.money(free - total) + '.';
    $('#min').hidden = total >= MIN_ORDER;
    $('#min').textContent = 'Мінімальна сума замовлення — ' + MIN_ORDER + ' грн.';
    $('#go').hidden = total < MIN_ORDER;
  }
  $('#items').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.dataset.del) return cart.remove(b.dataset.del);
    var it = cart.items().filter(function (i) { return String(i.id) === b.dataset.qtyId; })[0];
    if (it) cart.setQty(it.id, it.qty + Number(b.dataset.d));
  });
  cart.onChange(render);
  render();
  cart.fetchStocks().then(render);
})();
