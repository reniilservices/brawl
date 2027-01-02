// Landing page banner: a wall of real PulseChain NFTs (CONFIG.heroShowcase, read live
// from the chain) with two of them facing off. The drawn poster shows until they load.
import { CONFIG } from './config.js';
import { showcase } from './chain.js';
import { imageCandidates } from './images.js';
import { logVisit } from './visit.js';
logVisit('home');
import { arenaBanner, startArena } from './arena-banner.js';

const el = document.getElementById('poster');
el.innerHTML = arenaBanner(); startArena();
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const img = n => { const l = imageCandidates(...(n.images || [])); return l.length ? `<img src="${esc(l[0])}" alt="" referrerpolicy="no-referrer" data-alt="${esc(JSON.stringify(l.slice(1)))}">` : ''; };
document.addEventListener('error', e => {
  const t = e.target; if (t.tagName !== 'IMG' || t.dataset.alt === undefined) return;
  const rest = JSON.parse(t.dataset.alt || '[]');
  if (rest.length) { t.dataset.alt = JSON.stringify(rest.slice(1)); t.src = rest[0]; } else { el.innerHTML = arenaBanner(); }
}, true);
// The challenger: a real NFT from a PulseChain collection, read live from the chain.
showcase(CONFIG.heroShowcase).then(list => {
  const n = list.find(x => (x.images || []).length); if (!n) return;
  el.innerHTML = arenaBanner({ html: img(n), name: n.name });
}).catch(() => {});

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
