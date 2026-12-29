import React, { useState, useEffect, useRef } from "react";
import { ShoppingBag, ArrowLeft, Plus, Minus, Trash2, Check, ChevronDown, ChevronLeft, ChevronRight, Image as ImageIcon } from "lucide-react";

const P = (id, name, price, weight, cat, color, art, desc, ing, kbju) =>
  ({ id, name, price, weight, cat, color, art, desc, ing, kbju });

// КБЖВ на 100 г: [ккал, білки, жири, вуглеводи] — орієнтовні значення для прототипу
const PRODUCTS = [
  P(1,"Мигдаль з морською сіллю та розмарином",165,120,["Горіхи"],"#6E7F68","almond","Обсмажений мигдаль, морська сіль і сушений розмарин.","Мигдаль 96%, олія соняшникова, морська сіль, розмарин. Алерген: горіхи.",[610,21,53,9]),
  P(2,"Яблучні чіпси з корицею",85,60,["Чіпси","Сухофрукти"],"#A4553F","apple","Тонкі скибки яблук, висушені до хрускоту.","Яблука 99%, кориця.",[320,2,1,76]),
  P(3,"Кеш’ю запечений з куркумою",190,120,["Горіхи"],"#B08A3E","cashew","Запечений кеш’ю з куркумою та дрібкою перцю.","Кеш’ю 95%, олія кокосова, куркума, сіль, чорний перець. Алерген: горіхи.",[590,18,46,28]),
  P(4,"Джерки з яловичини з чорним перцем",210,80,["Протеїн"],"#3B302C","jerky","В’ялена яловичина з крупно меленим перцем.","Яловичина, соєвий соус, чорний перець, сіль, часник. Алерген: соя, пшениця.",[290,52,6,8]),
  P(5,"Кокосові чіпси без цукру",95,50,["Чіпси"],"#8A7660","coco","Підсушені пластівці кокоса без добавок.","Кокос 100%.",[660,7,64,9]),
  P(6,"Протеїновий батончик: фінік, какао, фундук",75,65,["Протеїн"],"#5A3D30","bar","Щільний батончик на фініковій основі.","Фініки, сироватковий протеїн, фундук 15%, какао 8%. Алерген: молоко, горіхи.",[390,22,14,45]),
  P(7,"Гарбузове насіння в тамарі",110,100,["Горіхи"],"#47604A","pumpkin","Смажене насіння з соусом тамарі.","Насіння гарбуза 94%, соус тамарі (соя, сіль). Алерген: соя.",[560,30,45,11]),
  P(8,"Манго в’ялене без доданого цукру",180,100,["Сухофрукти"],"#C47F2C","mango","М’які скибки стиглого манго.","Манго 100%.",[330,3,1,78]),
  P(9,"Нутові кранчі з копченою паприкою",90,90,["Чіпси","Протеїн"],"#94402F","chickpea","Хрусткий запечений нут з димним присмаком.","Нут 92%, олія соняшникова, копчена паприка, сіль.",[420,19,13,54]),
  P(10,"Мікс горіхів та темного шоколаду",175,130,["Горіхи"],"#2F3B48","mix","Фундук, мигдаль, кеш’ю і шматочки шоколаду 70%.","Фундук, мигдаль, кеш’ю, темний шоколад 25% (какао 70%). Алерген: горіхи; може містити молоко.",[580,14,45,30]),
];

const DELIVERY = { np: ["Нова Пошта",80], up: ["Укрпошта",50], courier: ["Кур’єр",120] };
const FREE_FROM = 1000;
const PROMO = "ХРУСТ10";
const PAGES = [["home","Каталог"],["product","Товар"],["cart","Кошик"],["checkout","Оформлення"],["thanks","Подяка"]];
const money = (n) => n.toLocaleString("uk-UA") + " ₴";
const press = "transition-opacity active:opacity-60";
const btn = `rounded-full bg-[#2D4A3E] text-white font-medium ${press} hover:opacity-90`;
const ghost = `rounded-full border border-[#E5E5E0] bg-white ${press} hover:opacity-70`;

function Piece({ art }) {
  const many = (el) => [[78,196,-24],[120,212,18],[100,178,70],[140,184,-50],[62,222,40]].map(([x,y,r],i)=>
    <g key={i} transform={`translate(${x} ${y}) rotate(${r})`}>{el}</g>);
  switch (art) {
    case "almond": return many(<><path d="M0-22C13-12 14 12 0 20C-14 12-13-12 0-22Z" fill="#A9693C"/><path d="M0-14V12" stroke="#7E4A27" strokeWidth="1.5"/></>);
    case "cashew": return many(<path d="M-17 6C-20-14 12-22 19-4C22 5 11 9 8 1C4-7-7-3-5 6C-3 17-15 17-17 6Z" fill="#E8C98C" stroke="#B9914F"/>);
    case "apple": return many(<><circle r="22" fill="#F1DDB0" stroke="#B5402F" strokeWidth="3"/><path d="M0-7L2-2L7 0L2 2L0 7L-2 2L-7 0L-2-2Z" fill="#8A5A30"/></>);
    case "jerky": return many(<><path d="M-26-7L-8-11L24-8L27 4L6 11L-22 8Z" fill="#7A3B2C"/><path d="M-18-2L18 1M-12 4L12 6" stroke="#A8614A" strokeWidth="2"/><circle cx="6" cy="-4" r="1.6" fill="#1a1a1a"/></>);
    case "coco": return many(<><path d="M-24 6Q0-22 26 2Q0-6-24 6Z" fill="#FDFBF5"/><path d="M-24 6Q0-22 26 2" stroke="#8A5A36" strokeWidth="2.5" fill="none"/></>);
    case "bar": return <g transform="translate(100 200) rotate(-12)"><rect x="-58" y="-20" width="116" height="40" rx="12" fill="#6B432B"/>{[-40,-14,12,36].map((x,i)=><circle key={i} cx={x} cy={i%2?6:-5} r="7" fill="#C79A63"/>)}</g>;
    case "pumpkin": return many(<><path d="M0-19C10-8 11 10 0 17C-11 10-10-8 0-19Z" fill="#9DAA63" stroke="#E4E0BC" strokeWidth="2.5"/></>);
    case "mango": return many(<path d="M-25 4Q-6-18 26-8Q10 14-25 4Z" fill="#F2AE3D" stroke="#D88A1F" strokeWidth="1.5"/>);
    case "chickpea": return many(<>{[[-10,0],[9,-6],[5,11]].map(([x,y],i)=><g key={i}><circle cx={x} cy={y} r="10" fill="#DDA35A"/><circle cx={x-3} cy={y-3} r="2" fill="#B5452C"/></g>)}</>);
    default: return many(<><circle cx="-7" r="12" fill="#B9844F"/><rect x="2" y="-9" width="18" height="18" rx="4" fill="#3E2418"/></>);
  }
}

function Pack({ p, className = "" }) {
  const bar = p.art === "bar";
  return (
    <svg viewBox="0 0 200 260" className={className} role="img" aria-label={p.name}>
      <ellipse cx="100" cy="248" rx="68" ry="6" fill="#000" opacity=".08"/>
      <path d={bar ? "M32 30H168V244H32Z" : "M38 18H162L172 236Q172 246 162 246H38Q28 246 28 236Z"} fill={p.color}/>
      <path d={bar ? "M32 30H168V46H32ZM32 228H168V244H32Z" : "M38 18H162L163 34H37Z"} fill="#000" opacity=".18"/>
      {!bar && <rect x="86" y="24" width="28" height="5" rx="2.5" fill="#FAF9F6" opacity=".8"/>}
      <path d="M46 46L40 232" stroke="#fff" strokeOpacity=".14" strokeWidth="9" strokeLinecap="round"/>
      <rect x="52" y="54" width="96" height="84" rx="10" fill="#FAF9F6"/>
      <text x="100" y="78" textAnchor="middle" fontSize="15" fontWeight="700" letterSpacing="4" fill="#1A1A1A">ХРУСТ</text>
      <line x1="68" x2="132" y1="88" y2="88" stroke="#D8D6CE"/>
      <text x="100" y="108" textAnchor="middle" fontSize="12" fill="#1A1A1A">{{almond:"Мигдаль",apple:"Яблуко",cashew:"Кеш’ю",jerky:"Джерки",coco:"Кокос",bar:"Батончик",pumpkin:"Насіння",mango:"Манго",chickpea:"Нут",mix:"Мікс"}[p.art]}</text>
      <text x="100" y="125" textAnchor="middle" fontSize="10" fill="#666">{p.weight} г</text>
      <Piece art={p.art}/>
    </svg>
  );
}

function Qty({ value, onChange, small }) {
  const b = `flex items-center justify-center rounded-full ${small ? "h-8 w-8" : "h-11 w-11"} ${press} disabled:opacity-30`;
  return (
    <div className="inline-flex items-center rounded-full border border-[#E5E5E0] bg-white p-0.5">
      <button className={b} aria-label="Менше" disabled={value <= 1} onClick={() => onChange(value - 1)}><Minus size={15}/></button>
      <span className="w-7 text-center text-sm tabular-nums">{value}</span>
      <button className={b} aria-label="Більше" disabled={value >= 99} onClick={() => onChange(value + 1)}><Plus size={15}/></button>
    </div>
  );
}

function Card({ p, open, add }) {
  const [done, setDone] = useState(false);
  useEffect(() => { if (!done) return; const t = setTimeout(() => setDone(false), 1200); return () => clearTimeout(t); }, [done]);
  return (
    <article className="flex flex-col">
      <button onClick={() => open(p.id)} className={`flex flex-1 flex-col text-left ${press}`}>
        <div className="w-full rounded-2xl bg-[#F4F3EF] p-4 sm:p-6"><Pack p={p} className="w-full"/></div>
        <h3 className="mt-3 text-sm font-medium leading-snug sm:text-[15px]">{p.name}</h3>
        <p className="mt-1 text-sm text-[#666]">{p.weight} г</p>
        <p className="mt-auto pt-2 font-semibold">{money(p.price)}</p>
      </button>
      <button onClick={() => { add(p.id); setDone(true); }} className={`${ghost} mt-3 h-10 w-full text-sm font-medium`}>
        {done ? "Додано ✓" : "В кошик"}
      </button>
    </article>
  );
}

// Додайте сюди шляхи або data: URI справжніх скріншотів відгуків; поки null, показується порожнє місце
const REVIEW_SHOTS = [null, null, null, null, null];

function About() {
  return (
    <section id="about" className="scroll-mt-20 pt-20">
      <div className="grid gap-8 rounded-2xl bg-[#F4F3EF] p-6 sm:p-12 md:grid-cols-2">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Про нас</h2>
          <p className="mt-3 text-[#666]">ХРУСТ — невеликий магазин крафтових снеків. Обираємо прості інгредієнти, пишемо повний склад на кожній упаковці та фасуємо невеликими партіями.</p>
        </div>
        <ul className="divide-y divide-[#E5E5E0] self-center">
          {[["Зрозумілий склад","Усі інгредієнти та алергени вказані на сторінці товару."],["Невеликі партії","Щоб снеки не залежувались на складі."],["Швидка відправка","За 1–2 робочі дні після замовлення."]].map(([h, d]) => (
            <li key={h} className="py-3"><p className="font-medium">{h}</p><p className="text-sm text-[#666]">{d}</p></li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Reviews() {
  const ref = useRef(null);
  const move = (dir) => {
    const el = ref.current;
    el.scrollBy({ left: dir * (el.firstElementChild.offsetWidth + 16), behavior: "smooth" });
  };
  return (
    <section id="reviews" className="scroll-mt-20 pt-20">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Відгуки</h2>
          <p className="mt-1 text-sm text-[#666]">Скріншоти повідомлень від покупців</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => move(-1)} aria-label="Попередні відгуки" className={`${ghost} flex h-11 w-11 items-center justify-center`}><ChevronLeft size={18}/></button>
          <button onClick={() => move(1)} aria-label="Наступні відгуки" className={`${ghost} flex h-11 w-11 items-center justify-center`}><ChevronRight size={18}/></button>
        </div>
      </div>
      <div ref={ref} className="mt-6 flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2">
        {REVIEW_SHOTS.map((src, i) => (
          <figure key={i} className="aspect-[9/16] w-[62%] min-w-0 shrink-0 snap-start overflow-hidden rounded-2xl bg-[#F4F3EF] sm:w-60">
            {src ? <img src={src} alt={`Скріншот відгуку ${i + 1}`} className="h-full w-full object-cover"/> : (
              <div className="flex h-full flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-[#cfcdc4] p-5 text-center text-[#666]">
                <ImageIcon size={28}/>
                <figcaption className="text-sm">Місце для скріншота відгуку {i + 1}</figcaption>
              </div>
            )}
          </figure>
        ))}
      </div>
    </section>
  );
}

function Faq() {
  const qa = [
    ["Коли ви відправляєте замовлення?", "За 1–2 робочі дні."],
    ["Скільки коштує доставка?", `Нова Пошта — ${money(80)}, Укрпошта — ${money(50)}, кур’єр — ${money(120)}. Від ${money(FREE_FROM)} доставка безкоштовна.`],
    ["Як можна оплатити?", "Карткою онлайн або при отриманні."],
    ["Чи є у снеках алергени?", "У багатьох є горіхи, соя або молоко. Перевіряйте розділ «Склад» на сторінці товару."],
    ["Як зберігати снеки?", "У сухому прохолодному місці. Відкриту упаковку щільно закривайте."],
  ];
  return (
    <section id="faq" className="mx-auto max-w-3xl scroll-mt-20 pt-20">
      <h2 className="mb-4 text-2xl font-semibold tracking-tight">Часті питання</h2>
      <div className="border-t border-[#E5E5E0]">{qa.map(([q, a]) => <Acc key={q} title={q}>{a}</Acc>)}</div>
    </section>
  );
}

const MAN = "data:image/webp;base64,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";

function Home({ open, add }) {
  const toCatalog = () => document.getElementById("catalog").scrollIntoView({ behavior: "smooth" });
  return (
    <>
      <section className="overflow-hidden rounded-2xl bg-[#F4F3EF] md:flex md:items-stretch md:justify-between">
        <div className="self-center px-6 py-10 sm:px-12 sm:py-14">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Крафтові снеки без зайвого</h1>
          <p className="mt-3 max-w-md text-[#666]">Горіхи, фрукти й хрусткі закуски, які ми фасуємо невеликими партіями.</p>
          <button onClick={toCatalog} className={`${btn} mt-6 h-12 px-7`}>До каталогу</button>
        </div>
        <img src={MAN} alt="Обличчя бренду ХРУСТ показує великий палець угору" className="mx-auto block h-64 w-auto max-w-full shrink-0 self-end sm:h-80 md:mx-0 md:mr-10 md:mt-5 md:h-[360px]"/>
      </section>
      <section id="catalog" className="scroll-mt-20 pt-10">
        <div className="grid grid-cols-2 gap-x-3 gap-y-10 sm:gap-x-5 md:grid-cols-3 lg:grid-cols-4">
          {PRODUCTS.map((p) => <Card key={p.id} p={p} open={open} add={add}/>)}
        </div>
      </section>
      <About/>
      <Reviews/>
      <Faq/>
    </>
  );
}

function Acc({ title, children, initial }) {
  const [o, setO] = useState(!!initial);
  return (
    <div className="border-b border-[#E5E5E0]">
      <button onClick={() => setO(!o)} aria-expanded={o} className={`flex w-full items-center justify-between py-4 text-left font-medium ${press}`}>
        {title}<ChevronDown size={17} className={o ? "rotate-180" : ""}/>
      </button>
      {o && <div className="pb-5 text-sm leading-relaxed text-[#666]">{children}</div>}
    </div>
  );
}

function Product({ p, open, add, go }) {
  const [q, setQ] = useState(1);
  const [done, setDone] = useState(false);
  const similar = PRODUCTS.filter((x) => x.id !== p.id)
    .sort((a, b) => b.cat.some((c) => p.cat.includes(c)) - a.cat.some((c) => p.cat.includes(c))).slice(0, 3);
  return (
    <>
      <button onClick={() => go("home")} className={`mb-6 flex items-center gap-2 text-sm text-[#666] ${press}`}><ArrowLeft size={16}/> Назад до каталогу</button>
      <div className="grid gap-8 md:grid-cols-2 md:gap-14">
        <div className="self-start rounded-2xl bg-[#F4F3EF] p-8 sm:p-14"><Pack p={p} className="mx-auto w-full max-w-sm"/></div>
        <div>
          <p className="text-sm text-[#666]">{p.cat.join(" · ")}</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">{p.name}</h1>
          <p className="mt-2 text-[#666]">{p.weight} г</p>
          <p className="mt-4 text-2xl font-semibold">{money(p.price)}</p>
          <p className="mt-4 text-[#666]">{p.desc}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Qty value={q} onChange={(v) => { setQ(v); setDone(false); }}/>
            <button onClick={() => { add(p.id, q); setDone(true); }} className={`${btn} h-12 min-w-[200px] flex-1 px-6`}>Додати в кошик</button>
          </div>
          {done && <p className="mt-3 flex items-center gap-2 text-sm text-[#2D4A3E]"><Check size={16}/> Додано. <button onClick={() => go("cart")} className="underline">Перейти в кошик</button></p>}
          <div className="mt-8 border-t border-[#E5E5E0]">
            <Acc title="Склад" initial>{p.ing}</Acc>
            <Acc title="Поживна цінність (на 100 г)">
              <dl className="grid grid-cols-4 gap-2 text-center">
                {["ккал","білки, г","жири, г","вуглев., г"].map((l, i) => (
                  <div key={l} className="rounded-2xl bg-[#F4F3EF] py-3"><dd className="text-base font-semibold text-[#1A1A1A]">{p.kbju[i]}</dd><dt className="text-xs">{l}</dt></div>
                ))}
              </dl>
            </Acc>
            <Acc title="Умови доставки">Нова Пошта — {money(80)}, Укрпошта — {money(50)}, кур’єр — {money(120)}. Безкоштовно від {money(FREE_FROM)}. Відправляємо за 1–2 робочі дні.</Acc>
          </div>
        </div>
      </div>
      <h2 className="mb-5 mt-16 text-xl font-semibold">Схожі снеки</h2>
      <div className="grid grid-cols-2 gap-x-3 gap-y-10 sm:gap-x-5 md:grid-cols-3">{similar.map((x) => <Card key={x.id} p={x} open={open} add={add}/>)}</div>
    </>
  );
}

function Empty({ go, demo }) {
  return (
    <div className="rounded-2xl bg-[#F4F3EF] px-6 py-16 text-center">
      <ShoppingBag className="mx-auto text-[#666]" size={32}/>
      <h2 className="mt-4 text-xl font-semibold">Кошик порожній</h2>
      <p className="mt-2 text-[#666]">Оберіть снеки в каталозі.</p>
      <button onClick={() => go("home")} className={`${btn} mt-6 h-12 px-7`}>Перейти до покупок</button>
      <div><button onClick={demo} className={`mt-4 text-sm text-[#666] underline ${press}`}>Заповнити демо-товарами</button></div>
    </div>
  );
}

function Totals({ t, method }) {
  const Row = ({ l, v }) => <div className="flex justify-between gap-4"><span className="text-[#666]">{l}</span><span className="tabular-nums">{v}</span></div>;
  return (
    <div className="space-y-2 text-sm">
      <Row l="Проміжна сума" v={money(t.sub)}/>
      {t.discount > 0 && <Row l={`Знижка (${PROMO})`} v={"−" + money(t.discount)}/>}
      <Row l={`Доставка · ${DELIVERY[method][0]}`} v={t.ship ? money(t.ship) : "безкоштовно"}/>
      <div className="flex justify-between border-t border-[#E5E5E0] pt-3 text-lg font-semibold"><span>Разом</span><span>{money(t.total)}</span></div>
    </div>
  );
}

function Promo({ promo, setPromo }) {
  const [v, setV] = useState("");
  const [err, setErr] = useState(false);
  const apply = (e) => {
    e.preventDefault();
    const ok = v.trim().toUpperCase() === PROMO;
    setErr(!ok); if (ok) { setPromo(true); setV(""); }
  };
  if (promo) return <p className="text-sm text-[#2D4A3E]">Промокод {PROMO} застосовано, −10%. <button onClick={() => setPromo(false)} className="underline">Прибрати</button></p>;
  return (
    <form onSubmit={apply}>
      <div className="flex gap-2">
        <input value={v} onChange={(e) => { setV(e.target.value); setErr(false); }} placeholder="Промокод" aria-label="Промокод"
          className="h-11 min-w-0 flex-1 rounded-full border border-[#E5E5E0] bg-white px-4 text-sm outline-none focus:border-[#2D4A3E]"/>
        <button className={`${ghost} h-11 px-5 text-sm`}>Застосувати</button>
      </div>
      <p className={`mt-2 text-xs ${err ? "text-[#94402F]" : "text-[#666]"}`}>{err ? "Такого промокоду немає." : `Для тесту: ${PROMO}`}</p>
    </form>
  );
}

function Cart({ items, setQty, remove, t, method, promo, setPromo, go, demo }) {
  if (!items.length) return <Empty go={go} demo={demo}/>;
  return (
    <>
      <h1 className="text-2xl font-semibold">Кошик</h1>
      <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_380px]">
        <ul className="divide-y divide-[#E5E5E0] border-y border-[#E5E5E0] self-start">
          {items.map(({ p, q }) => (
            <li key={p.id} className="flex gap-4 py-5">
              <div className="h-24 w-20 shrink-0 rounded-2xl bg-[#F4F3EF] p-2"><Pack p={p} className="h-full w-full"/></div>
              <div className="min-w-0 flex-1">
                <div className="flex justify-between gap-3">
                  <h3 className="text-sm font-medium">{p.name}</h3>
                  <span className="shrink-0 text-sm font-semibold">{money(p.price * q)}</span>
                </div>
                <p className="mt-1 text-sm text-[#666]">{p.weight} г · {money(p.price)} / шт</p>
                <div className="mt-3 flex items-center justify-between">
                  <Qty small value={q} onChange={(v) => setQty(p.id, v)}/>
                  <button onClick={() => remove(p.id)} aria-label="Видалити" className={`rounded-full p-2 text-[#666] ${press}`}><Trash2 size={17}/></button>
                </div>
              </div>
            </li>
          ))}
        </ul>
        <aside className="space-y-5 self-start rounded-2xl bg-[#F4F3EF] p-6">
          <p className="text-sm text-[#666]">{t.sub >= FREE_FROM ? "Доставка безкоштовна." : `До безкоштовної доставки ще ${money(FREE_FROM - t.sub)}.`}</p>
          <Promo promo={promo} setPromo={setPromo}/>
          <Totals t={t} method={method}/>
          <button onClick={() => go("checkout")} className={`${btn} h-12 w-full`}>Оформити замовлення</button>
        </aside>
      </div>
    </>
  );
}

function Field({ label, name, form, set, errors, ...rest }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm text-[#666]">{label}</span>
      <input value={form[name]} onChange={(e) => set(name, e.target.value)} aria-invalid={!!errors[name]} {...rest}
        className={`h-12 w-full rounded-full border bg-white px-5 outline-none focus:border-[#2D4A3E] ${errors[name] ? "border-[#94402F]" : "border-[#E5E5E0]"}`}/>
      {errors[name] && <span className="mt-1 block text-xs text-[#94402F]">{errors[name]}</span>}
    </label>
  );
}

function Choice({ checked, onClick, title, note }) {
  return (
    <button type="button" role="radio" aria-checked={checked} onClick={onClick}
      className={`flex flex-1 items-center gap-3 rounded-2xl border p-4 text-left ${press} ${checked ? "border-[#2D4A3E] bg-[#F4F3EF]" : "border-[#E5E5E0] bg-white"}`}>
      <span className={`h-4 w-4 shrink-0 rounded-full ${checked ? "border-[5px] border-[#2D4A3E]" : "border border-[#bbb]"}`}/>
      <span><span className="block text-sm font-medium">{title}</span>{note && <span className="block text-xs text-[#666]">{note}</span>}</span>
    </button>
  );
}

function Checkout({ items, t, method, setMethod, go, demo, submit, promo, setPromo }) {
  const [form, setForm] = useState({ name: "", phone: "", email: "", city: "", branch: "" });
  const [pay, setPay] = useState("card");
  const [errors, setErrors] = useState({});
  const set = (k, v) => { setForm((f) => ({ ...f, [k]: v })); setErrors((e) => ({ ...e, [k]: undefined })); };
  if (!items.length) return <Empty go={go} demo={demo}/>;
  const where = method === "courier" ? "Адреса (вулиця, будинок, квартира)" : method === "up" ? "Індекс відділення" : "Номер відділення";
  const onSubmit = (e) => {
    e.preventDefault();
    const er = {};
    if (form.name.trim().length < 2) er.name = "Вкажіть ім’я";
    if (!/^(\+?38)?0\d{9}$/.test(form.phone.replace(/[\s()-]/g, ""))) er.phone = "Формат: +380 XX XXX XX XX";
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) er.email = "Перевірте email";
    if (!form.city.trim()) er.city = "Вкажіть місто";
    if (!form.branch.trim()) er.branch = "Заповніть поле";
    setErrors(er);
    if (!Object.keys(er).length) submit({ method, pay, city: form.city.trim(), branch: form.branch.trim() });
  };
  const f = { form, set, errors };
  return (
    <div className="grid gap-10 lg:grid-cols-[1fr_400px]">
      <form onSubmit={onSubmit} noValidate className="order-2 space-y-10 lg:order-1">
        <fieldset className="space-y-4"><legend className="mb-4 text-lg font-semibold">Контактні дані</legend>
          <Field label="Ім’я" name="name" autoComplete="name" {...f}/>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Телефон" name="phone" type="tel" placeholder="+380" autoComplete="tel" {...f}/>
            <Field label="Email" name="email" type="email" autoComplete="email" {...f}/>
          </div>
        </fieldset>
        <fieldset className="space-y-4"><legend className="mb-4 text-lg font-semibold">Доставка</legend>
          <div className="flex flex-col gap-2 sm:flex-row" role="radiogroup">
            {Object.entries(DELIVERY).map(([k, [n, c]]) => <Choice key={k} checked={method === k} onClick={() => setMethod(k)} title={n} note={t.sub >= FREE_FROM ? "безкоштовно" : money(c)}/>)}
          </div>
          <Field label="Місто" name="city" {...f}/>
          <Field label={where} name="branch" {...f}/>
        </fieldset>
        <fieldset><legend className="mb-4 text-lg font-semibold">Оплата</legend>
          <div className="flex flex-col gap-2 sm:flex-row" role="radiogroup">
            <Choice checked={pay === "card"} onClick={() => setPay("card")} title="Онлайн-карткою" note="У прототипі кошти не списуються"/>
            <Choice checked={pay === "cod"} onClick={() => setPay("cod")} title="При отриманні" note="Готівкою або карткою"/>
          </div>
        </fieldset>
        <button className={`${btn} h-14 w-full`}>Підтвердити замовлення · {money(t.total)}</button>
      </form>
      <aside className="order-1 space-y-5 self-start rounded-2xl bg-[#F4F3EF] p-6 lg:sticky lg:top-24 lg:order-2">
        <h2 className="font-semibold">Ваше замовлення</h2>
        <ul className="max-h-72 space-y-3 overflow-y-auto">
          {items.map(({ p, q }) => (
            <li key={p.id} className="flex items-center gap-3 text-sm">
              <div className="h-16 w-14 shrink-0 rounded-2xl bg-white p-1"><Pack p={p} className="h-full w-full"/></div>
              <span className="min-w-0 flex-1">{p.name}<span className="block text-[#666]">{q} × {money(p.price)}</span></span>
              <span className="tabular-nums">{money(p.price * q)}</span>
            </li>
          ))}
        </ul>
        <Promo promo={promo} setPromo={setPromo}/>
        <Totals t={t} method={method}/>
      </aside>
    </div>
  );
}

function Thanks({ order, go }) {
  return (
    <div className="mx-auto max-w-xl py-6 text-center">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#2D4A3E] text-white"><Check/></div>
      <h1 className="mt-5 text-2xl font-semibold">Дякуємо за замовлення</h1>
      <p className="mt-2 text-[#666]">Замовлення прийнято. Це прототип, тому нічого не відправляється й не списується.</p>
      <div className="mt-8 rounded-2xl bg-[#F4F3EF] p-6 text-left text-sm">
        <dl className="grid grid-cols-2 gap-4 border-b border-[#E5E5E0] pb-5">
          <div><dt className="text-[#666]">Номер</dt><dd className="font-semibold">#{order.num}</dd></div>
          <div><dt className="text-[#666]">Дата</dt><dd className="font-semibold">{order.date}</dd></div>
          <div><dt className="text-[#666]">Доставка</dt><dd className="font-semibold">{DELIVERY[order.method][0]}</dd><dd className="text-[#666]">{order.city}, {order.branch}</dd></div>
          <div><dt className="text-[#666]">Оплата</dt><dd className="font-semibold">{order.pay === "card" ? "Онлайн-карткою" : "При отриманні"}</dd></div>
        </dl>
        <ul className="space-y-2 py-5">
          {order.items.map(({ p, q }) => <li key={p.id} className="flex justify-between gap-4"><span>{p.name} × {q}</span><span className="shrink-0">{money(p.price * q)}</span></li>)}
        </ul>
        <div className="border-t border-[#E5E5E0] pt-4"><Totals t={order.t} method={order.method}/></div>
      </div>
      <button onClick={() => go("home")} className={`${btn} mt-8 h-12 px-8`}>Повернутися в магазин</button>
    </div>
  );
}

const totals = (items, method, promo) => {
  const sub = items.reduce((s, i) => s + i.p.price * i.q, 0);
  const discount = promo ? Math.round(sub * 0.1) : 0;
  const ship = !items.length || sub >= FREE_FROM ? 0 : DELIVERY[method][1];
  return { sub, discount, ship, total: sub - discount + ship };
};
const today = () => new Date().toLocaleDateString("uk-UA", { day: "numeric", month: "long", year: "numeric" });

const CUSTOM_CSS = "/*! tailwindcss v3.4.19 | MIT License | https://tailwindcss.com*/.aspect-\\[9\\/16\\]{aspect-ratio:9/16}.w-\\[62\\%\\]{width:62%}.min-w-\\[200px\\]{min-width:200px}.min-w-\\[20px\\]{min-width:20px}.max-w-\\[calc\\(100\\%-24px\\)\\]{max-width:calc(100% - 24px)}.divide-\\[\\#E5E5E0\\]>:not([hidden])~:not([hidden]){--tw-divide-opacity:1;border-color:rgb(229 229 224/var(--tw-divide-opacity,1))}.border-\\[5px\\]{border-width:5px}.border-\\[\\#2D4A3E\\]{--tw-border-opacity:1;border-color:rgb(45 74 62/var(--tw-border-opacity,1))}.border-\\[\\#94402F\\]{--tw-border-opacity:1;border-color:rgb(148 64 47/var(--tw-border-opacity,1))}.border-\\[\\#E5E5E0\\]{--tw-border-opacity:1;border-color:rgb(229 229 224/var(--tw-border-opacity,1))}.border-\\[\\#bbb\\]{--tw-border-opacity:1;border-color:rgb(187 187 187/var(--tw-border-opacity,1))}.border-\\[\\#cfcdc4\\]{--tw-border-opacity:1;border-color:rgb(207 205 196/var(--tw-border-opacity,1))}.bg-\\[\\#1A1A1A\\]{--tw-bg-opacity:1;background-color:rgb(26 26 26/var(--tw-bg-opacity,1))}.bg-\\[\\#2D4A3E\\]{--tw-bg-opacity:1;background-color:rgb(45 74 62/var(--tw-bg-opacity,1))}.bg-\\[\\#F4F3EF\\]{--tw-bg-opacity:1;background-color:rgb(244 243 239/var(--tw-bg-opacity,1))}.bg-\\[\\#FAF9F6\\]{--tw-bg-opacity:1;background-color:rgb(250 249 246/var(--tw-bg-opacity,1))}.text-\\[11px\\]{font-size:11px}.tracking-\\[0\\.22em\\]{letter-spacing:.22em}.text-\\[\\#1A1A1A\\]{--tw-text-opacity:1;color:rgb(26 26 26/var(--tw-text-opacity,1))}.text-\\[\\#2D4A3E\\]{--tw-text-opacity:1;color:rgb(45 74 62/var(--tw-text-opacity,1))}.text-\\[\\#666\\]{--tw-text-opacity:1;color:rgb(102 102 102/var(--tw-text-opacity,1))}.text-\\[\\#94402F\\]{--tw-text-opacity:1;color:rgb(148 64 47/var(--tw-text-opacity,1))}.focus\\:border-\\[\\#2D4A3E\\]:focus{--tw-border-opacity:1;border-color:rgb(45 74 62/var(--tw-border-opacity,1))}@media (min-width:640px){.sm\\:text-\\[15px\\]{font-size:15px}}@media (min-width:768px){.md\\:h-\\[360px\\]{height:360px}}@media (min-width:1024px){.lg\\:grid-cols-\\[1fr_380px\\]{grid-template-columns:1fr 380px}.lg\\:grid-cols-\\[1fr_400px\\]{grid-template-columns:1fr 400px}}";

export default function App() {
  const [page, setPage] = useState("home");
  const [pid, setPid] = useState(1);
  const [cart, setCart] = useState({});
  const [method, setMethod] = useState("np");
  const [promo, setPromo] = useState(false);
  const [order, setOrder] = useState(null);
  const [nextNum, setNextNum] = useState(10428);
  const [panel, setPanel] = useState(false);

  const items = Object.entries(cart).map(([id, q]) => ({ p: PRODUCTS[id - 1], q }));
  const count = items.reduce((s, i) => s + i.q, 0);
  const t = totals(items, method, promo);
  const go = (p) => { setPage(p); window.scrollTo(0, 0); };
  const open = (id) => { setPid(id); go("product"); };
  const add = (id, q = 1) => setCart((c) => ({ ...c, [id]: Math.min(99, (c[id] || 0) + q) }));
  const setQty = (id, q) => setCart((c) => ({ ...c, [id]: q }));
  const remove = (id) => setCart((c) => { const n = { ...c }; delete n[id]; return n; });
  const demo = () => setCart({ 1: 1, 4: 1, 8: 2 });
  const submit = (info) => {
    setOrder({ ...info, items, t, num: nextNum, date: today() });
    setNextNum(nextNum + 1); setCart({}); setPromo(false); go("thanks");
  };
  const sample = () => {
    const it = [{ p: PRODUCTS[0], q: 1 }, { p: PRODUCTS[7], q: 2 }];
    return { num: 10428, date: today(), method: "np", pay: "card", city: "Київ", branch: "відділення 12", items: it, t: totals(it, "np", false) };
  };
  const section = (id) => { setPage("home"); setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth" }), 50); };

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#1A1A1A] antialiased">
      <style>{CUSTOM_CSS}</style>
      <header className="sticky top-0 z-20 border-b border-[#E5E5E0] bg-[#FAF9F6]">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <button onClick={() => go("home")} className={`text-xl font-bold tracking-[0.22em] ${press}`}>ХРУСТ</button>
          <nav className="flex items-center gap-2 sm:gap-6">
            <button onClick={() => section("catalog")} className={`text-sm ${press}`}>Каталог</button>
            {[["about","Про нас"],["reviews","Відгуки"],["faq","Питання"]].map(([id, l]) => (
              <button key={id} onClick={() => section(id)} className={`hidden text-sm md:block ${press}`}>{l}</button>
            ))}
            <button onClick={() => go("cart")} aria-label={`Кошик, товарів: ${count}`} className={`relative rounded-full p-2.5 ${press}`}>
              <ShoppingBag size={21}/>
              {count > 0 && <span className="absolute -right-0.5 top-0 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#2D4A3E] px-1 text-[11px] font-semibold text-white">{count}</span>}
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:py-8">
        {page === "home" && <Home open={open} add={add}/>}
        {page === "product" && <Product key={pid} p={PRODUCTS[pid - 1]} open={open} add={add} go={go}/>}
        {page === "cart" && <Cart {...{ items, setQty, remove, t, method, promo, setPromo, go, demo }}/>}
        {page === "checkout" && <Checkout {...{ items, t, method, setMethod, go, demo, submit, promo, setPromo }}/>}
        {page === "thanks" && <Thanks order={order || sample()} go={go}/>}
      </main>

      <footer className="mt-16 border-t border-[#E5E5E0] pb-20">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 text-sm text-[#666] sm:grid-cols-3">
          <div><h4 className="mb-2 font-medium text-[#1A1A1A]">Контакти</h4><p>hello@khrust.example</p><p>Пн–Пт, 10:00–18:00</p></div>
          <div><h4 className="mb-2 font-medium text-[#1A1A1A]">Доставка та оплата</h4><p>Нова Пошта, Укрпошта, кур’єр</p><p>Карткою онлайн або при отриманні</p>
            <div className="mt-3 flex gap-4 text-[#1A1A1A]">{[["about","Про нас"],["reviews","Відгуки"],["faq","Питання"]].map(([id, l]) => <button key={id} onClick={() => section(id)} className={`underline ${press}`}>{l}</button>)}</div></div>
          <p className="sm:text-right">© 2026 ХРУСТ<br/>Демонстраційний прототип</p>
        </div>
      </footer>

      <div className="fixed bottom-3 right-3 z-30 flex max-w-[calc(100%-24px)] items-center gap-1 overflow-x-auto rounded-full border border-[#E5E5E0] bg-white p-1 text-xs shadow-sm">
        {panel && PAGES.map(([k, l]) => (
          <button key={k} onClick={() => go(k)} className={`shrink-0 rounded-full px-3 py-1.5 ${press} ${page === k ? "bg-[#1A1A1A] text-white" : "text-[#666]"}`}>{l}</button>
        ))}
        <button onClick={() => setPanel(!panel)} aria-expanded={panel} className={`shrink-0 rounded-full px-3 py-1.5 text-[#666] ${press}`}>{panel ? "✕" : "Екрани"}</button>
      </div>
    </div>
  );
}