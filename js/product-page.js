// Скрипт сторінки товару. Підключається після catalog-data.js і cart.js.
// Товар визначається параметром ?id=<ID товару з CATALOG>.

let current = null, qty = 1;
const zoom = $('.zoom'), zoomArea = $('.zoom__area');

function updateProduct() {
  if (!current) return;
  const stock = stockOf(current);
  const inCart = (load().find(i => i.id === current) || {}).qty || 0;
  const free = stock - inCart;
  qty = Math.max(1, Math.min(qty, free || 1));
  $('#prqty').textContent = qty;
  $('[data-q="-1"]').disabled = qty <= 1;
  $('[data-q="1"]').disabled = qty >= free;
  $('.pr__add').disabled = free <= 0;
  $('.pr__add').textContent = !stock ? 'Немає в наявності' : free <= 0 ? 'Увесь залишок у кошику' : 'У кошик · ' + money(PRICES[current] * qty);
  $('.pr__stock').textContent = !stock ? 'Очікуємо поставку' : inCart ? 'У кошику: ' + inCart + ' шт' : '';
  $('.pr__stock').hidden = !!stock && !inCart;
  showCashback('.pr__cb', free > 0 ? PRICES[current] * qty : 0);
  document.querySelectorAll('[data-rec]').forEach(btn => {
    const full = ((load().find(i => i.id === btn.dataset.rec) || {}).qty || 0) >= stockOf(btn.dataset.rec);
    btn.disabled = full;
    btn.textContent = full ? 'Усе в кошику' : 'У кошик';
  });
}
window.updateProduct = updateProduct;

function showHeat(level) {
  const text = HEAT[level - 1][1];
  const box = $('.heat');
  box.setAttribute('aria-label', 'Гострота ' + level + ' з 5: ' + heatName(level) + '. ' + text);
  $('.heat b').textContent = level + ' з 5';
  $('.heat p').textContent = text;
  $('.heat__row').replaceChildren(...heatBars(level));
}

function showProduct(id) {
  current = id; qty = 1;
  const d = CATALOG[id], name = d.name;
  $('.pr__info h1').textContent = name;
  $('.pr__price').textContent = money(PRICES[id]);
  $('.pr__desc').textContent = d.text;
  $('.pr__photo img').src = $('.zoom img').src = d.big;
  $('.pr__photo img').alt = $('.zoom img').alt = name;
  const specs = [['Гострота', d.spice + ' з 5'], ['Країна виробництва', 'Китай'], ['Артикул', d.article], ['Склад', d.composition]]
    .filter(([, v]) => v);
  $('.pr__specs').replaceChildren(...specs.map(([k, v]) => {
    const row = el('div');
    row.append(el('dt', '', k), el('dd', '', v));
    return row;
  }));
  document.querySelectorAll('.acc details').forEach((det, n) => det.open = n === 0);
  // спершу та сама категорія, далі решта; лише те, що є в наявності
  const others = Object.keys(CATALOG).filter(x => x !== id && stockOf(x) > 0)
    .sort((x, y) => (CATALOG[y].cat === d.cat) - (CATALOG[x].cat === d.cat)).slice(0, 4);
  $('.pr__more div').replaceChildren(...others.map(x => {
    const item = el('div', 'rec');
    const a = el('a');
    a.href = 'product.html?id=' + x;
    const img = el('img');
    img.src = CATALOG[x].image; img.alt = '';
    a.append(img, el('span', '', CATALOG[x].name));
    const btn = el('button', 'rec__add', 'У кошик');
    btn.type = 'button'; btn.dataset.rec = x;
    btn.setAttribute('aria-label', 'У кошик: ' + CATALOG[x].name);
    btn.onclick = () => { if (add(x)) openAfter(fly(img, PRICES[x])); };
    item.append(a, miniHeat(x), el('b', '', money(PRICES[x])), btn);
    return item;
  }));
  showHeat(d.spice);
  updateProduct();
  document.title = name + ' — Latiao Snack';
  if (window.latiaoProductView) window.latiaoProductView(name);
}

document.querySelectorAll('[data-q]').forEach(b => b.onclick = () => { qty += Number(b.dataset.q); updateProduct(); });
$('.pr__add').onclick = () => {
  const wanted = qty;
  let added = 0;
  for (let n = 0; n < wanted; n++) if (add(current)) added++;
  qty = 1;
  updateProduct();
  if (added) openAfter(fly($('.pr__photo img'), PRICES[current] * added));
};
const resetZoom = () => { zoomArea.classList.remove('big'); $('.zoom__hint').textContent = 'Торкніться фото, щоб наблизити'; };
$('.pr__photo').onclick = () => { resetZoom(); zoom.showModal(); document.body.style.overflow = 'hidden'; };
$('.zoom__x').onclick = () => zoom.close();
zoom.addEventListener('close', () => document.body.style.overflow = '');
$('.zoom img').onclick = e => {
  const r = e.target.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
  const big = zoomArea.classList.toggle('big');
  $('.zoom__hint').textContent = big ? 'Тягніть, щоб роздивитися. Торкніться, щоб зменшити' : 'Торкніться фото, щоб наблизити';
  if (big) {
    zoomArea.scrollLeft = x * zoomArea.scrollWidth - zoomArea.clientWidth / 2;
    zoomArea.scrollTop = y * zoomArea.scrollHeight - zoomArea.clientHeight / 2;
  }
};

const pid = new URLSearchParams(location.search).get('id');
if (!CATALOG[pid]) location.href = 'index.html';
else { showProduct(pid); $('.pr__info h1').focus({ preventScroll: true }); render(); }
