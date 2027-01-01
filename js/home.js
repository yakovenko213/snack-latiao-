// Скрипт головної сторінки: вкладки каталогу, бургер-меню, карусель відгуків,
// анімована статистика, логотипи партнерів, гострота на картках і набір новачка.
// Підключається після catalog-data.js і cart.js.

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// картка товару в каталозі (рендериться з даних, завантажених із бази)
function catalogCard(id) {
  const p = CATALOG[id];
  return `<article data-id="${id}" data-image="${esc(p.image)}" data-cat="${esc(p.cat)}" style="display:flex;flex-direction:column;gap:10px;border:1px solid #E4E4E0;border-radius:14px;padding:16px">
    <a class="plink" href="product.html?id=${id}" tabindex="-1" aria-hidden="true"><img loading="lazy" src="${esc(p.image)}" alt=""></a>
    <h3 style="margin:0;font-weight:500;font-size:17px;min-height:44px"><a class="plink" href="product.html?id=${id}">${esc(p.name)}</a></h3>
    <div style="font-weight:800;font-size:21px"><span class="price">[ЦІНА] грн</span></div>
    <div class="stock"></div>
    <button type="button" class="add" style="min-height:48px;border-radius:10px;border:1.5px solid #111;background:#fff;color:#111;font:700 15px Onest,sans-serif;cursor:pointer"><span>У кошик</span></button>
  </article>`;
}

function renderGrid(tab) {
  const grid = document.querySelector('.grid');
  const ids = Object.keys(CATALOG).filter(id => !tab || tab === 'Усі' || CATALOG[id].cat === tab);
  grid.innerHTML = ids.map(catalogCard).join('');
  grid.querySelectorAll('article[data-id]').forEach(c => c.querySelector('h3').after(miniHeat(c.dataset.id)));
  grid.querySelectorAll('.add').forEach(btn => btn.addEventListener('click', () => {
    clearTimeout(btn.timer);
    btn.timer = 1;
    const id = btn.closest('article').dataset.id;
    if (!add(id)) return;
    fly(btn.closest('article').querySelector('img'), PRICES[id]);
    if (!btn.disabled) btn.textContent = 'Додано ✓';
    btn.timer = setTimeout(() => { btn.timer = 0; updateCards(load()); }, 1200);
  }));
  updateCards(load());
}

function renderTabs() {
  const box = document.querySelector('.tabs');
  box.innerHTML = CATEGORY_TABS.map((name, i) => `<button type="button" class="tab" data-tab="${esc(name)}" aria-pressed="${i === 0}">${esc(name)}</button>`).join('');
  box.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => {
    box.querySelectorAll('.tab').forEach(x => x.setAttribute('aria-pressed', x === t));
    renderGrid(t.dataset.tab);
  }));
}

renderTabs();
renderGrid('Усі');

const burger = document.querySelector('.burger');
const menu = document.getElementById('menu');
const setMenu = open => { menu.classList.toggle('open', open); burger.setAttribute('aria-expanded', open); };
burger.addEventListener('click', () => setMenu(!menu.classList.contains('open')));
menu.querySelectorAll('a').forEach(a => a.addEventListener('click', () => setMenu(false)));
const track = document.querySelector('[data-track]');
document.querySelectorAll('[data-dir]').forEach(b => b.addEventListener('click', () => {
  track.scrollBy({ left: b.dataset.dir * (track.firstElementChild.offsetWidth + 12), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}));

// анімована статистика під героєм
(function () {
  const box = document.getElementById('stats');
  if (!('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const nums = box.querySelectorAll('[data-count]'), fmt = n => String(n).replace(/\B(?=(\d{3})+$)/g, '\u00a0');
  nums.forEach(n => { n.style.minWidth = n.getBoundingClientRect().width + 'px'; n.textContent = '0'; });
  new IntersectionObserver((es, o) => {
    if (!es[0].isIntersecting) return;
    o.disconnect();
    let t0;
    requestAnimationFrame(function step(t) {
      t0 = t0 || t;
      const k = Math.min((t - t0) / 1600, 1), e = 1 - Math.pow(1 - k, 3);
      nums.forEach(n => n.textContent = fmt(Math.round(n.dataset.count * e)));
      if (k < 1) requestAnimationFrame(step);
    });
  }, { threshold: .25 }).observe(box);
})();

// логотипи партнерів у безкінечній стрічці
(function () {
  // Партнери. Щоб показати логотип замість назви, впишіть у logo адресу картинки.
  const PARTNERS = [
    { name: 'WeiLong', logo: 'img/brands/we-long.webp' },
    { name: 'Fanxinqiang', logo: 'img/brands/fanxinqiang.webp' },
    { name: 'Qiao Pi Wang Zi', logo: 'img/brands/qiao-pi-wang-zi.webp' },
    { name: 'Нова пошта', logo: '' },
    { name: 'Укрпошта', logo: '' }
  ];
  document.querySelectorAll('.mq ul').forEach(ul => {
    PARTNERS.forEach(p => {
      const li = document.createElement('li');
      if (p.logo) { const img = new Image(); img.src = p.logo; img.alt = p.name; li.appendChild(img); }
      else li.textContent = p.name;
      ul.appendChild(li);
    });
  });
})();

// набір новачка: три снеки за сумою їхніх цін
const SET = Object.keys(CATALOG).filter(id => stockOf(id) > 0).slice(0, 3);
const setFull = SET.reduce((s, id) => s + PRICES[id], 0), setOff = setSaving(SET.map(id => ({ id, qty: 1 })));
$('.set__price s').textContent = money(setFull);
$('.set__price b').textContent = money(setFull - setOff);
$('.set__price span').textContent = 'економія ' + money(setOff);
$('.set__price').hidden = !setOff;
$('.setbtn').textContent = 'Додати набір за ' + money(setFull - setOff);
$('.setbtn').onclick = () => {
  const added = SET.filter(add);
  if (!added.length) return openCart();
  openAfter(Promise.all(added.map((id, n) => fly(card(id).querySelector('img'), PRICES[id], n * 160))));
};

render();
