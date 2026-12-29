/* shop.js — спільна розмітка картки товару та дрібні помічники для сторінок магазину. */
(function () {
  'use strict';
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var money = function (n) { return Math.round(Number(n) || 0).toLocaleString('uk-UA') + ' грн'; };
  /* повні фасування — по ціні фасування, залишок — по ціні за 1 шт (так само, як у cart.js) */
  function itemSum(i) {
    var pc = Number(i.packCount || 1);
    if (!(pc > 1) || !(i.packPrice > 0)) return i.qty * Number(i.price || 0);
    return Math.floor(i.qty / pc) * Number(i.packPrice) + (i.qty % pc) * Number(i.basePrice || i.price || 0);
  }
  function sku(p) {
    var keys = ['article', 'articul', 'sku', 'vendorCode', 'productCode', 'code'];
    for (var k = 0; k < keys.length; k++) { var v = p[keys[k]]; if (v !== undefined && v !== null && String(v).trim()) return String(v).trim(); }
    return '';
  }
  var out = function (p) { return (p.stock === false || p.inStock === false || (p.stock !== undefined && p.stock !== null && Number(p.stock) <= 0)) ? 1 : 0; };
  var hidden = function (p) { return String(p.hidden) === 'true'; };
  var heat = function (p) { return Math.min(5, Math.max(1, Number(p.heat || p.spicy || 1) || 1)); };
  function cats(p) {
    return [].concat(p.categoryIds || [], p.category || [], p.categoryId || [], p.categories || []).map(String);
  }
  function card(p, id) {
    var name = p.name || p.title || 'Товар', price = Number(p.price || 0), image = p.image || p.imageUrl || p.photo || '';
    var none = out(p), link = 'product.html?id=' + encodeURIComponent(id);
    return '<article class="pcard flex flex-col" data-id="' + esc(id) + '" data-price="' + price + '" data-sku="' + esc(sku(p)) + '" data-stock="' + (none ? 0 : 1) + '">'
      + '<a href="' + link + '" class="flex flex-1 flex-col">'
      + '<div class="ph aspect-[4/5] w-full rounded-2xl bg-[#F4F3EF] p-3 sm:p-5"><img src="' + esc(p.imageThumb || image || 'image/image-svgrepo-com.svg') + '" alt="' + esc(name) + '" loading="lazy" decoding="async" class="h-full w-full rounded-xl object-contain"></div>'
      + '<h3 class="pcard__title mt-3 text-sm font-medium leading-snug sm:text-[15px]">' + esc(name) + '</h3>'
      + '<p class="mt-1 text-sm text-[#666]">' + (p.weight ? esc(p.weight) + ' г · ' : '') + 'гострота ' + heat(p) + '/5</p>'
      + '<p class="mt-auto pt-2 font-semibold">' + price + ' грн</p></a>'
      + '<button type="button" data-add class="mt-3 flex h-10 w-full items-center justify-center gap-1 rounded-full border border-[#E5E5E0] bg-white text-sm font-medium transition-opacity active:opacity-60 disabled:opacity-40"' + (none ? ' disabled' : '') + '>' + (none ? 'Немає в наявності' : 'В кошик') + '</button></article>';
  }
  window.Shop = { esc: esc, money: money, itemSum: itemSum, sku: sku, out: out, hidden: hidden, heat: heat, cats: cats, card: card };
})();
