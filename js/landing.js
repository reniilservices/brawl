// Landing page banner: a wall of real PulseChain NFTs (CONFIG.heroShowcase, read live
// from the chain) with two of them facing off. The drawn poster shows until they load.
import { CONFIG } from './config.js';
import { showcase } from './chain.js';
import { imageCandidates } from './images.js';
import { logVisit } from './visit.js';
logVisit('home');
import { posterSVG } from './body.js';

const el = document.getElementById('poster');
el.innerHTML = posterSVG();
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const img = n => { const l = imageCandidates(...(n.images || [])); return l.length ? `<img src="${esc(l[0])}" alt="" referrerpolicy="no-referrer" data-alt="${esc(JSON.stringify(l.slice(1)))}">` : ''; };
document.addEventListener('error', e => {
  const t = e.target; if (t.tagName !== 'IMG' || t.dataset.alt === undefined) return;
  const rest = JSON.parse(t.dataset.alt || '[]');
  if (rest.length) { t.dataset.alt = JSON.stringify(rest.slice(1)); t.src = rest[0]; } else t.closest('.tile, .face')?.classList.add('gone');
}, true);
const star = (r1, r2, n) => Array.from({ length: n * 2 }, (_, i) => { const t = i / (n * 2) * Math.PI * 2, r = i % 2 ? r2 : r1; return `${(100 + r * Math.cos(t)).toFixed(1)},${(100 + r * Math.sin(t)).toFixed(1)}`; }).join(' ');

showcase(CONFIG.heroShowcase).then(list => {
  if (list.length < 2) return;
  const a = list[0], b = list.find(n => n.collection !== a.collection) || list[1];
  const wall = Array.from({ length: 27 }, (_, i) => list[(i * 7) % list.length]);
  const face = (n, side) => `<div class="face ${side}"><div class="fpic">${img(n)}</div><span class="fname">${esc(n.name)}</span></div>`;
  el.innerHTML = `<div class="collage">
<div class="wall">${wall.map(n => `<div class="tile">${img(n)}</div>`).join('')}</div><div class="shade"></div>
<svg class="burst" viewBox="0 0 200 200"><polygon points="${star(96, 50, 12)}" fill="#f40b74"/><polygon points="${star(66, 34, 10)}" fill="#00def9"/><text x="100" y="112" text-anchor="middle" font-family="Anton, Impact, sans-serif" font-size="40" fill="#fff" stroke="#07060c" stroke-width="6" paint-order="stroke" transform="rotate(-8 100 100)">VS</text></svg>
${face(a, 'l')}${face(b, 'r')}</div>`;
}).catch(() => {});

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
