// Arena banner (v1.37), used on the website and the game home: scrolling rows of pixel Brawl Fighters behind a
// face-off between any PulseChain NFT (the challenger) and a Brawl Fighter champion that swaps every few seconds.
const px = id => `/nft/img/${id}.png`;
// Champions: the rarer looks (gold and robot skins, crowns, gold gloves). id: label
export const CHAMPS = [[36, 'Tank · Crown'], [207, 'Warrior · Gold skin'], [134, 'Mage · Gold skin'], [47, 'Assassin · Gold skin'], [2, 'Warrior · Gold gloves'],
  [195, 'Tank · Gold skin'], [287, 'Mage · Gold skin'], [254, 'Warrior · Gold skin'], [133, 'Mage · Robot'], [56, 'Mage · Halo'], [280, 'Mage · Gold skin'], [288, 'Tank · Robot']];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const star = (r1, r2, n) => Array.from({ length: n * 2 }, (_, i) => { const t = i / (n * 2) * Math.PI * 2, r = i % 2 ? r2 : r1; return `${(100 + r * Math.cos(t)).toFixed(1)},${(100 + r * Math.sin(t)).toFixed(1)}`; }).join(' ');

function row(seed, n) {
  let x = seed; const ids = Array.from({ length: n }, () => (x = (x * 48271) % 2147483647) % 369 + 1);
  const imgs = ids.map(id => `<img src="${px(id)}" alt="" loading="lazy">`).join('');
  return imgs + imgs;               // twice, so the scroll loops seamlessly
}

// challenger: { html: picture markup, name } — any PulseChain NFT. Omit for a Brawl Fighter.
export function arenaBanner(challenger, { tag = true } = {}) {
  const c = champ(), ch = challenger || { html: `<img class="px" src="${px(183)}" alt="">`, name: 'Brawl Fighter #183' };
  return `<div class="arena-banner" aria-hidden="true">
  <div class="ab-rows"><div class="ab-row">${row(7, 12)}</div><div class="ab-row rev">${row(101, 12)}</div><div class="ab-row">${row(369, 12)}</div></div>
  <div class="ab-shade"></div>
  <div class="ab-fight">
    <div class="ab-card l"><div class="ab-pic">${ch.html}</div><span class="ab-name">${esc(ch.name)}</span><span class="ab-side">Challenger</span></div>
    <svg class="ab-burst" viewBox="0 0 200 200"><polygon points="${star(96, 50, 12)}" fill="#f40b74"/><polygon points="${star(66, 34, 10)}" fill="#00def9"/><text x="100" y="114" text-anchor="middle" font-family="Anton, Impact, sans-serif" font-size="44" fill="#fff" stroke="#07060c" stroke-width="6" paint-order="stroke" transform="rotate(-8 100 100)">VS</text></svg>
    <div class="ab-card r"><div class="ab-pic"><img class="px ab-champ" src="${px(c[0])}" alt=""></div><span class="ab-name ab-champ-name">Brawl Fighter #${c[0]}</span><span class="ab-side ab-champ-cls">${esc(c[1])}</span></div>
  </div>
  ${tag ? '<div class="ab-tag">ANY PULSECHAIN NFT <b>VS</b> 369 BRAWL FIGHTERS</div>' : ''}
</div>`;
}

// One timer for the whole page: every 3.4 s the champion steps in with a hit. Survives page redraws.
let at = Math.floor(Date.now() / 3400) % CHAMPS.length, timer = 0;
const champ = () => CHAMPS[at];
export function startArena() {
  if (timer) return;
  CHAMPS.forEach(([id]) => { const i = new Image(); i.src = px(id); });   // warm the cache
  timer = setInterval(() => {
    const b = document.querySelector('.arena-banner'); if (!b || document.hidden) return;
    at = (at + 1) % CHAMPS.length; const [id, cls] = CHAMPS[at];
    const img = b.querySelector('.ab-champ'), nm = b.querySelector('.ab-champ-name'), cl = b.querySelector('.ab-champ-cls');
    if (!img) return;
    b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit');
    setTimeout(() => { img.src = px(id); nm.textContent = `Brawl Fighter #${id}`; cl.textContent = cls; }, 180);
  }, 3400);
}
