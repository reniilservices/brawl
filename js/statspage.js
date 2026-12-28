// Brawl public stats page: live totals from the public_stats() database function and PulseChain.
import { CONFIG } from './config.js';
import * as cloud from './cloud.js';
import { weiToPls } from './escrow.js';

const FEES = CONFIG.fees, REPO = 'https://github.com/reniilservices/brawl';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => Math.round(Number(n) || 0).toLocaleString('en-US');
const pls = n => fmt(n) + ' PLS';
const when = ms => new Date(ms).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' });
const tx = h => `${CONFIG.explorer}/tx/${h}`;

let tableOn = false;
$('tableToggle').addEventListener('click', e => { tableOn = !tableOn; e.currentTarget.setAttribute('aria-pressed', tableOn); e.currentTarget.textContent = tableOn ? 'Show as chart' : 'Show as table'; $('chart').hidden = tableOn; $('chartTable').hidden = !tableOn; });

function tiles(s) {
  const pods = Object.values(s.pods || {}).reduce((a, n) => a + n, 0);
  const t = [
    [fmt(s.players), 'Players', `${fmt(s.signed_up)} signed in so far`],
    [fmt(s.fighters), 'NFT fighters registered', `from ${fmt(s.collections)} collection${s.collections === 1 ? '' : 's'}`],
    [fmt(s.tournaments), 'Tournaments played', `${fmt(pods)} pods entered${FEES.paidLive ? ` · ${fmt(s.paid_pods)} paid` : ''}`],
    [fmt(s.fights), 'Fights', `${fmt(s.fights_vs_players)} against other players · ${fmt(s.versus)} Versus`]
  ];
  $('tiles').innerHTML = t.map(([b, l, sm]) => `<div class="tile"><b>${b}</b><span>${l}</span><small>${esc(sm)}</small></div>`).join('');
}

let lastDays = [];
function chart(days) {
  lastDays = days; const box0 = $('chart'), W = Math.max(280, box0.clientWidth || 700), H = Math.max(180, box0.clientHeight || 240), every = W < 520 ? 4 : 2, L = 34, B = 26, T = 18, max = Math.max(4, ...days.map(d => d.fights));
  const step = Math.pow(10, Math.floor(Math.log10(max))) * (max / Math.pow(10, Math.floor(Math.log10(max))) > 5 ? 2 : 1);
  const top = Math.ceil(max / step) * step, y = v => T + (H - T - B) * (1 - v / top), bw = (W - L) / days.length;
  const peak = days.reduce((a, d, i) => d.fights > days[a].fights ? i : a, 0);
  const ticks = []; for (let v = 0; v <= top; v += step) ticks.push(v);
  const day = d => new Date(d + 'T00:00:00Z').toLocaleDateString([], { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const svg = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">
  <g class="grid">${ticks.map(v => `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/>`).join('')}</g>
  <g class="axis">${ticks.map(v => `<text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${fmt(v)}</text>`).join('')}
  ${days.map((d, i) => (days.length - 1 - i) % every ? '' : `<text x="${L + bw * i + bw / 2}" y="${H - 6}" text-anchor="middle">${day(d.day)}</text>`).join('')}</g>
  ${days.map((d, i) => { const x = L + bw * i + 3, w = bw - 6, h = Math.max(0, y(0) - y(d.fights)), r = Math.min(4, w / 2, h);
    const path = h ? `M${x},${y(0)}V${y(d.fights) + r}Q${x},${y(d.fights)} ${x + r},${y(d.fights)}H${x + w - r}Q${x + w},${y(d.fights)} ${x + w},${y(d.fights) + r}V${y(0)}Z` : '';
    return `<g data-i="${i}"><rect class="hit" x="${L + bw * i}" y="${T}" width="${bw}" height="${H - T - B}"/>${path ? `<path class="bar" d="${path}"/>` : ''}${i === peak && d.fights ? `<text class="lbl" x="${x + w / 2}" y="${y(d.fights) - 6}" text-anchor="middle">${fmt(d.fights)}</text>` : ''}</g>`; }).join('')}
</svg><div class="tip" id="tip" hidden></div>`;
  $('chart').innerHTML = svg;
  const tip = $('tip'), box = $('chart');
  box.querySelectorAll('g[data-i]').forEach(g => {
    g.addEventListener('mouseenter', () => {
      const d = days[g.dataset.i], r = g.querySelector('.hit').getBoundingClientRect(), b = box.getBoundingClientRect();
      g.classList.add('on'); tip.hidden = false;
      tip.innerHTML = `${esc(day(d.day))}<b>${fmt(d.fights)} fight${d.fights === 1 ? '' : 's'}</b>${fmt(d.pods)} pod${d.pods === 1 ? '' : 's'} entered`;
      tip.style.left = (r.left - b.left + r.width / 2) + 'px'; tip.style.top = Math.max(40, (b.height * 0.35)) + 'px';
    });
    g.addEventListener('mouseleave', () => { g.classList.remove('on'); tip.hidden = true; });
  });
  $('chartTable').innerHTML = `<table><caption class="sr">Fights and pods per day</caption><thead><tr><th>Day (UTC)</th><th class="n">Fights</th><th class="n">Pods entered</th></tr></thead><tbody>${days.map(d => `<tr><td>${esc(day(d.day))}</td><td class="n">${fmt(d.fights)}</td><td class="n">${fmt(d.pods)}</td></tr>`).join('')}</tbody></table>`;
}

async function contractBalance() {
  if (!FEES.escrow.address) return null;
  try {
    const r = await fetch(FEES.escrow.rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getBalance', params: [FEES.escrow.address, 'latest'] }) }).then(r => r.json());
    return r.result ? weiToPls(BigInt(r.result)) : null;
  } catch { return null; }
}

async function money(s) {
  const st = Math.round(FEES.split.stakes * 100), tr = Math.round(FEES.split.treasury * 100), bb = Math.round(FEES.split.buyback * 100);
  const rules = `<div class="card"><h3>Every paid entry, split by the contract</h3>
<div class="split-bar" role="img" aria-label="${st}% fight stakes, ${tr}% treasury, ${bb}% buyback reserve"><div style="flex:${st};background:#00a8c6">${st}% fight stakes</div><div style="flex:${tr};background:#b04cf0"></div><div style="flex:${bb};background:#f2508f"></div></div>
<div class="split-legend"><span><i style="background:#00a8c6"></i>${st}% fight stakes: won by the winner of each round</span><span><i style="background:#b04cf0"></i>${tr}% treasury</span><span><i style="background:#f2508f"></i>${bb}% buyback reserve for a future $BRAWL buy-and-burn</span></div>
<p class="muted" style="margin-top:10px">Each extra pod a player enters in the same tournament costs ${Math.round(FEES.extraPod * 100)}% more; that extra goes to the treasury. If a tournament isn't paid out within 24 hours, every player can take their entry back from the contract.</p></div>`;
  if (!FEES.paidLive) {
    $('money-body').innerHTML = `<div class="card" style="margin-bottom:16px"><h3>No PLS has been taken</h3><p>Paid tiers aren't switched on yet, so every tournament and Versus fight so far has been free. Brawl holds no player funds.</p></div>${rules}`;
    return;
  }
  const e = s.eco || {}, held = await contractBalance();
  const t = [[pls(e.pls_in), 'PLS entered', 'all paid entries so far'], [pls(s.won_pls), 'PLS won by players', 'from finished tournaments'],
    [pls(e.treasury), 'To the treasury', `${tr}% + extra-pod charges`], [pls(e.burned), 'Buyback reserve', `${bb}% of paid entries`]];
  $('money-body').innerHTML = `<div class="flow">${t.map(([b, l, sm]) => `<div class="tile"><b style="font-size:26px">${esc(b)}</b><span>${l}</span><small>${esc(sm)}</small></div>`).join('')}</div>
<div class="card" style="margin-bottom:16px"><h3>Held in the escrow right now</h3><p>${held == null ? 'Couldn\'t read the balance just now.' : `<b>${pls(held)}</b>: open pots and winnings not yet claimed.`} Contract: <a href="${esc(CONFIG.explorer)}/address/${esc(FEES.escrow.address)}" target="_blank" rel="noopener">${esc(FEES.escrow.address)}</a></p></div>${rules}`;
}

function tournaments(list) {
  const now = Date.now(), status = t => {
    if (t.status === 'open') return now < t.id + 3600e3 ? ['open', 'Entries open'] : ['wait', 'Starting'];
    if (t.status === 'grouped') return ['wait', now < t.id + 2 * 3600e3 ? 'Playing' : 'Paying out'];
    if (Object.values(t.chain || {}).some(v => v?.refund)) return ['wait', 'Refunds open'];
    return ['ok', FEES.paidLive && t.paid ? 'Paid out' : 'Finished'];
  };
  const links = c => Object.entries(c || {}).filter(([, v]) => v?.tx).map(([tier, v]) => `<a href="${esc(tx(v.tx))}" target="_blank" rel="noopener">${esc(tier)}</a>`).join(' ') || (Object.values(c || {}).some(v => v?.refund) ? 'refunds open' : '–');
  $('tourTable').innerHTML += `<thead><tr><th>Started</th><th>Status</th><th class="n">Pods</th><th class="n">Players</th><th class="n">Fights</th>${FEES.paidLive ? '<th class="n">Paid pods</th><th class="n">PLS won</th><th>Payout</th>' : ''}</tr></thead>
<tbody>${list.length ? list.map(t => { const [k, l] = status(t); return `<tr><td>${esc(when(Number(t.id)))}</td><td><span class="pill ${k}">${l}</span></td><td class="n">${fmt(t.pods)}</td><td class="n">${fmt(t.players)}</td><td class="n">${fmt(t.fights)}</td>${FEES.paidLive ? `<td class="n">${fmt(t.paid)}</td><td class="n">${fmt(t.won)}</td><td>${links(t.chain)}</td>` : ''}</tr>`; }).join('')
  : `<tr><td colspan="${FEES.paidLive ? 8 : 5}" class="muted">No tournaments yet.</td></tr>`}</tbody>`;
}

function verify() {
  const c = [
    ['Open source', `All of Brawl's code is public: the game, the server and the contract. <a href="${REPO}" target="_blank" rel="noopener">github.com/reniilservices/brawl</a>`],
    ['Replayable fights', `Every fight is decided by a fixed seed and the same battle code in the game and on the server, so anyone can replay it and get the same result. <a href="${REPO}/blob/main/js/battle.js" target="_blank" rel="noopener">Battle code</a> · <a href="${REPO}/blob/main/js/stats.js" target="_blank" rel="noopener">Stat formula</a>`],
    ['The escrow contract', `${FEES.escrow.address ? `Live at <a href="${esc(CONFIG.explorer)}/address/${esc(FEES.escrow.address)}" target="_blank" rel="noopener">${esc(FEES.escrow.address)}</a>. ` : 'Not deployed yet. '}Read the rules it enforces in its <a href="${REPO}/blob/main/contracts/BrawlEscrow.sol" target="_blank" rel="noopener">source</a> and its <a href="${REPO}/tree/main/contracts/test" target="_blank" rel="noopener">tests</a>.`]
  ];
  $('verify-cards').innerHTML = c.map(([h, p]) => `<article class="card"><h3>${h}</h3><p>${p}</p></article>`).join('');
}

async function load() {
  verify();
  if (!cloud.enabled()) { $('updated').textContent = 'The online game is not connected.'; return; }
  try {
    const s = await cloud.publicStats();
    tiles(s); chart(s.daily || []); await money(s);
    $('tourTable').innerHTML = '<caption class="sr">Recent tournaments</caption>'; tournaments(s.recent || []);
    $('updated').textContent = `Updated ${new Date(s.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · refreshes every minute`;
  } catch (e) { $('updated').textContent = `Couldn't load the numbers (${e.message}). Try again in a moment.`; }
}
let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => lastDays.length && chart(lastDays), 150); });
load();
setInterval(load, 60e3);
