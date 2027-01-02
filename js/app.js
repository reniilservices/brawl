// Brawl — screens and game flow.
import { CONFIG } from './config.js';
import { STATS, SKILL_TEXT, makeFighter, finalStats, powerParts, powerBits, collectionBits, openRarity, cupScore, isBrawlNft, stakeTier } from './stats.js';
import * as FT from './fighters.js';
import { simulate } from './battle.js';
import { fighterSVG, houseSVG, traitHints, pixelUrl } from './art.js';
import { music } from './music.js';
import { makeArena, makeViewer, webglOK, THEMES, THEME_IDS } from './arena3d.js';
import { posterSVG } from './body.js';
import { raceSeries, drawRace } from './race.js';
import * as wallet from './wallet.js';
import * as cloud from './cloud.js';
import { load, save, weekId, cacheGet, cacheSet } from './store.js';
import { botTeams, BOT_PLAYERS, houseFighter } from './bots.js';
import { rng } from './battle.js';
import * as chain from './chain.js';
import * as escrow from './escrow.js';
import { imageCandidates } from './images.js';
import { logVisit } from './visit.js';
import * as WORTH from './worth.js';
import { shareResult } from './share.js';
import { arenaBanner, startArena } from './arena-banner.js';
logVisit('play');
setTimeout(() => { try { if (S.wallet) WORTH.seen(S.wallet); } catch { /* not loaded yet */ } }, 3000);
import { tourneyAt, tourneyById, today, field, isUnmatched, playPod } from './tourney.js';

const S = load();
S.forms = S.forms || {};   // buyers this week, per collection (Cup display only)
S.cols = S.cols || {};     // Power v2 collection bonuses
S.found = S.found || [];
const T = CONFIG.token;
let bfSel = null;             // Brawl Fighter page (#fighter-N)
let view = 'home', selKey = null, live = null, busy = '', lastTick = '', viewer3d = null;
const podCache = {};
S.tour = S.tour || {};
S.tourHist = S.tourHist || [];
S.pods = S.pods || [];      // tournament pods: 3 NFTs each, an NFT in one pod only
let podEdit = null;
let refreshing = false;
S.vs = S.vs || { open: null, taken: [] };
S.pls = S.pls ?? CONFIG.fees.demoPLS;                 // test PLS balance
// Demo NFTs were removed: clear any left in older saves.
Object.keys(S.fighters || {}).forEach(k => { if (S.fighters[k]?.demo) delete S.fighters[k]; });
S.team = (S.team || []).filter(k => S.fighters[k]); delete S.demo;
S.payWith = S.payWith || 'PLS';                       // how entries are paid: PLS or BRAWL
S.tier = S.tier || 'bronze';                          // tournament tier being entered
S.eco = S.eco || { plsIn: 0, bought: 0, burned: 0 };  // old test tracker, no longer shown   // versus: your posted entry and board entries you took
let vsSize = 3, vsStake = 'free', vsPick = null;         // pod being built or edited: { id, keys }

const app = document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => Number(n).toLocaleString('en-US');
// Saves progress. On-chain images can be large; if the browser's storage is full,
// drop stored image copies that can be re-read from the chain, then try again.
function persist() {
  cloudSoon();
  if (save(S)) return;
  S.found.forEach(n => { n.images = (n.images || []).filter(u => !/^data:/i.test(u)); if (/^data:/i.test(n.image || '')) n.image = ''; });
  Object.values(S.tour || {}).forEach(t => t.entries.forEach(e => e.snap.forEach(m => { m.f.images = []; m.f.image = /^data:/i.test(m.f.image || '') ? '' : m.f.image; })));
  if (!save(S)) toast('Browser storage is full: progress may not be saved. Register fewer NFTs.');
}
function toast(t, ms = 2600) { const el = document.getElementById('toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), ms); }

// ---------- online save ----------
function signInCard(what) {
  const btn = !S.wallet ? '<button class="btn" data-act="connect">Connect wallet</button>'
    : cloud.enabled() ? '<button class="btn" data-act="cloud-in">Sign the free message</button>' : '';
  return `<section class="card" style="display:flex;flex-direction:column;gap:8px"><h2 style="font-size:22px">Play real players</h2>
<p style="margin:0">${S.wallet ? `Your wallet ${shortAddr(S.wallet)} is connected. ${what} also need one free signature to link it to the online game: no gas, nothing moves, and it's remembered on this device. Each wallet signs once.` : `${what} are played online against real players. Connect your wallet and sign a free message (no gas, nothing moves) to join.`}</p>${btn}
<p class="muted" style="margin:0">Want to try first? Practice fights against the computer work without signing in.</p></section>`;
}
let cloudTimer = 0, cloudLive = { counts: {}, countsAt: 0, cup: [], cupAt: 0 };
function cloudSoon() {
  if (!cloud.signedIn()) return;
  clearTimeout(cloudTimer);
  cloudTimer = setTimeout(() => cloud.push(cloudFighters(), S.pods).catch(e => console.warn('Online save failed', e)), 2500);
}
async function cloudMerge() {
  const { fighters: rows, pods } = await cloud.pull();
  for (const r of rows) {
    const loc = S.fighters[r.key];
    // The server sets levels and XP, so its numbers win.
    if (!loc) S.fighters[r.key] = { ...r.data, level: r.level, xp: r.xp, wins: r.wins, losses: r.losses };
    else Object.assign(loc, { level: r.level, xp: r.xp, wins: r.wins, losses: r.losses });
  }
  for (const p of pods) if (!S.pods.some(x => x.id === p.id)) S.pods.push({ id: p.id, name: p.name, keys: p.keys });
  save(S);
  await cloud.push(cloudFighters(), S.pods);
  render();
}
const cloudFighters = () => fighters().filter(f => !f.demo).map(f => ({ ...f, col: S.cols[f.contract] || null }));
// Online balances live on the server.
function onlineRefresh() {
  if (!cloud.signedIn()) return Promise.resolve();
  return cloud.me().then(r => { S.brawl = Number(r.balance.brawl); S.pls = Number(r.balance.pls); S.ecoOnline = r.eco; save(S); if (!live) render(); }).catch(() => {});
}
const shortAddr = a => a ? a.slice(0, 6) + '…' + a.slice(-4) : '';
async function cloudLogin(provider) {
  if (!cloud.enabled() || !S.wallet) return;
  try {
    let p = provider || await wallet.signer(S.wallet);
    if (!p) {
      // The wallet used before isn't known after a reload: ask which one to sign with.
      toast('Pick the wallet that holds ' + shortAddr(S.wallet) + ' to sign in.', 4000);
      const a = await wallet.connect();
      if (a && a.toLowerCase() !== S.wallet.toLowerCase()) throw new Error(`That wallet is ${shortAddr(a)}, not ${shortAddr(S.wallet)}. Pick the wallet that holds ${shortAddr(S.wallet)}.`);
      p = wallet.lastProvider;
    }
    if (await cloud.signIn(p, S.wallet)) { await cloudMerge(); await onlineRefresh(); toast('Signed in: you now play real players online.'); }
  } catch (e) {
    const m = String(e.message || e);
    if (/URI which is not allowed|signed for another app/i.test(m)) toast(`Sign-in isn't switched on for ${location.host} yet: the site owner needs to add this address in Supabase. You can still play practice fights.`, 9000);
    else if (/rejected|denied|user rejected/i.test(m)) toast('Signature cancelled. Tap Sign in again when you are ready.');
    else toast(`Couldn't sign in (${m}). You can still play practice fights.`, 7000);
  }
  render();
}

// ---------- helpers ----------
const fighters = () => Object.values(S.fighters);
const teamF = () => S.team.map(k => S.fighters[k]).filter(Boolean);
const withStats = f => ({ f, s: finalStats(f, f.demo ? null : S.cols[f.contract]) });
const teamPower = list => list.reduce((a, f) => a + withStats(f).s.power, 0);
const avgLevel = list => Math.max(1, Math.round(list.reduce((a, f) => a + f.level, 0) / (list.length || 1)));
const canFight = list => list.length > 0; // every fighter is an NFT, so one is enough
// ---------- entry fees and prizes: PLS, held by the BrawlEscrow contract ----------
const FEES = CONFIG.fees;
const P = n => fmt(Math.round(n)) + ' PLS';
const tierOf = id => FEES.tiers.find(t => t.id === id) || FEES.allTiers.find(t => t.id === id) || FEES.tiers[0];
// Tiers are paid in PLS (1-3) or $BRAWL (4-6). $BRAWL burns 1% on transfer, so pots hold 99% of the price.
const isB = t => t?.cur === 'BRAWL';
const amtOf = t => isB(t) ? t.brawl : (t?.pls || 0);
const money = (n, cur) => fmt(Math.round(n)) + (cur === 'BRAWL' ? ' BRAWL' : ' PLS');
const kMoney = (n, cur) => (n >= 1e6 ? +(n / 1e6).toFixed(1) + 'M' : fmt(n / 1000) + 'K') + (cur === 'BRAWL' ? ' BRAWL' : ' PLS');
const priceOf = t => !amtOf(t) ? 'Free' : money(amtOf(t), t.cur);
const canPay = () => true;               // the player's wallet checks the balance when paying
const paidLabel = paid => paid?.amt ? money(paid.amt, paid.cur) : '';
const payCur = () => FEES.brawlLive && S.payCur === 'BRAWL' ? 'BRAWL' : 'PLS';
const shownTiers = () => FEES.tiers.filter(t => !amtOf(t) || t.cur === payCur());
const curTier = () => shownTiers().find(t => t.id === S.tier) || shownTiers()[0] || FEES.tiers[0];
// Each pod's base (as the escrow holds it): 90% is its 3 fight stakes (one per round), 10% goes to the treasury.
const stakeOf = t => amtOf(t) * (isB(t) ? 0.99 : 1) * FEES.split.stakes / FEES.rounds;
// Versus: the winner takes 90% of both stakes.
const vsWin = t => amtOf(t) * (isB(t) ? 0.99 : 1) * 2 * (1 - FEES.vsCut);
// A player's k-th extra pod (k = pods they already entered in this tournament and tier) costs 10% more each.
const podPrice = (t, k) => Math.round(amtOf(t) * (1 + FEES.extraPod * k));
const myPaidPods = (tn, t) => (tourOn.entries[tn.start] || []).filter(e => e.tier === t.id && e.paid).length + pendingAll().filter(x => x.start === tn.start && x.tier === t.id).length;
const tourPrize = () => 0;   // old place-based prizes (replaced by per-fight winnings)
// Old offline-mode helpers (offline tournaments and Versus are gone): they no longer move any balance.
const px = { at: 0, rate: 1 }; const isLive = () => false; const refreshPrice = async () => px; const quoteOk = async () => true;
const fullBrawl = () => 0; const brawlPrice = () => 0; const pay = () => null; const refund = () => {}; const settlePot = () => 0;
function payToggle() {
  if (!FEES.paidLive) return `<p class="muted" style="margin:0">Free preview for now: no prizes yet, you play for XP, levels and Collection Cup wins. When paid play opens, Versus and tournaments are paid in PLS or $BRAWL. Practice stays free.</p>`;
  return `${FEES.brawlLive ? `<div class="seg" role="group" aria-label="Pay with">${['PLS', 'BRAWL'].map(c => `<button class="${payCur() === c ? 'on' : ''}" data-act="pay-cur" data-c="${c}">Pay in ${c === 'BRAWL' ? '$BRAWL' : 'PLS'}</button>`).join('')}</div>` : ''}
<p class="muted" style="margin:0">Entries go from your wallet straight into the Brawl escrow contract on PulseChain, and prizes are paid from it in the same currency: claim them here.${payCur() === 'BRAWL' ? ' $BRAWL burns 1% on every transfer, so pots hold 99% of what is paid and each payout burns 1% again.' : ''}</p>`;
}
function burnCard() {
  if (!FEES.paidLive) return '';
  const o = S.ecoOnline; if (!o) return '';
  return `<section class="card"><h2 style="font-size:20px">Where the PLS goes</h2>
<div class="grid3" style="margin-top:6px"><div class="card dark"><div class="big" style="font-size:20px">${fmt(Math.round(Number(o.pls_in)))}</div><b style="font-size:11px">PLS entered</b></div>
<div class="card dark"><div class="big" style="font-size:20px">${fmt(Math.round(Number(o.treasury)))}</div><b style="font-size:11px">PLS to treasury</b></div>
<div class="card dark"><div class="big" style="font-size:20px">${Math.round(FEES.split.stakes * 100)}%</div><b style="font-size:11px">of every entry to winners</b></div></div>
<p class="muted" style="margin:6px 0 0">Fixed in the escrow contract: ${Math.round(FEES.split.stakes * 100)}% of every entry goes to fight winners and ${Math.round(FEES.split.treasury * 100)}% to the treasury (plus extra-pod charges). Prizes are in PLS for now; later they'll also be paid in $BRAWL and other PulseChain tokens.${FEES.escrow.address ? ` <a href="${esc(CONFIG.explorer)}/address/${esc(FEES.escrow.address)}" target="_blank" rel="noopener">View the contract ↗</a>` : ''}</p></section>`;
}

// ---------- pods ----------
const POD = CONFIG.teamSize;
const pods = () => S.pods.map(p => ({ ...p, f: p.keys.map(k => S.fighters[k]).filter(Boolean) }));
const podOf = key => S.pods.find(p => p.keys.includes(key));
// Look-alike copies: the same NFT on another contract (same name, and the same picture or collection).
// A team or pod may hold only one of them, and only one may sit in pods at a time.
const picId = f => { const u = String(f.image || f.images?.[0] || ''); const m = u.match(/(?:ipfs:\/\/|\/ipfs\/)(.+)$/); return (m ? m[1] : u).slice(0, 300); };
const nmKey = f => String(f.name || '').trim().toLowerCase();
const sameNFT = (a, b) => a && b && a.key !== b.key && nmKey(a) && nmKey(a) === nmKey(b) && ((picId(a) && picId(a) === picId(b)) || String(a.collection).toLowerCase() === String(b.collection).toLowerCase());
const copyIn = (keys, f) => keys.map(k => S.fighters[k]).find(x => sameNFT(x, f));
const podOfCopy = (f, notId) => S.pods.find(p => p.id !== notId && p.keys.some(k => sameNFT(S.fighters[k], f)));
// The strongest n fighters with no two copies of the same NFT: the default pick for a fight.
function bestPicks(n) {
  const out = [];
  for (const { f } of fighters().map(withStats).sort((a, b) => b.s.power - a.s.power)) { if (out.length >= n) break; if (!out.some(x => sameNFT(x, f))) out.push(f); }
  return out.map(f => f.key);
}
const maxPods = () => Math.floor(fighters().length / POD);
const freeFighters = () => fighters().filter(f => !podOf(f.key));
function podName() { for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') if (!S.pods.some(p => p.name === 'Pod ' + c)) return 'Pod ' + c; return 'Pod ' + (S.pods.length + 1); }
const B = n => `${fmt(n)} ${CONFIG.token.symbol}`;

// ---------- NFT images ----------
// An <img> with backup addresses. A gateway that answers "not found" for an
// IPFS folder is skipped for that folder for a few hours. A gateway that is
// only slow (common the first time a file is fetched) is never marked dead:
// after imageTimeoutMs the next address is tried, but the slow download keeps
// going in the background and swaps in if it finishes first, even after the
// "Lost art" portrait is showing. When every address fails, the token's link
// is read again from its contract once, in case the creator moved the art.
const DEAD_HOURS = 6;
const deadImg = (() => { const v = cacheGet('deadimg2'), now = Date.now(); const m = new Map(); if (v && typeof v === 'object' && !Array.isArray(v)) Object.entries(v).forEach(([k, t]) => now - t < DEAD_HOURS * 36e5 && m.set(k, t)); return m; })();
const saveDead = () => cacheSet('deadimg2', Object.fromEntries([...deadImg].slice(-400)));
function imgKey(u) {
  const g = CONFIG.ipfsGateways.find(x => u.startsWith(x));
  if (g) return g + '|' + u.slice(g.length).split('/')[0];
  try { return new URL(u).host + '|' + u; } catch { return null; }
}
const isDead = u => { const k = imgKey(u), t = k && deadImg.get(k); if (t && Date.now() - t > DEAD_HOURS * 36e5) { deadImg.delete(k); return false; } return !!t; };
const alive = list => list.filter(u => !isDead(u));
let pidN = 0;
const lateArt = new Map();          // "contract:id" -> an address that worked late, for this visit
// An NFT whose picture can't be found shows the Brawl icon, marked "Lost art".
const lostArt = (dna, cls, hints, pid) => `<div class="lost"${pid ? ` data-pid="${pid}"` : ''}><img class="lostimg" src="icons/icon-512.png" alt=""><span class="lostb" title="This NFT's picture is no longer online">Lost art</span></div>`;
function imgTag(urls, dna, cls, hints, nft) {
  const late = nft?.contract ? lateArt.get(`${String(nft.contract).toLowerCase()}:${nft.tokenId}`) : null;
  const list = [...new Set([late, ...alive(imageCandidates(urls))].filter(Boolean))], pid = 'p' + (++pidN);
  const tok = nft?.contract && nft?.tokenId != null && !/^(bot|demo):/.test(String(nft.contract)) ? ` data-c="${esc(nft.contract)}" data-tid="${esc(nft.tokenId)}"` : '';
  if (!list.length) {
    if (tok) setTimeout(() => refetchArt(pid, nft.contract, nft.tokenId), 0);
    return dna ? lostArt(dna, cls, hints, pid) : `<span class="noimg" data-pid="${pid}">Art offline</span>`;
  }
  return `<img src="${esc(list[0])}" alt="" referrerpolicy="no-referrer" data-pid="${pid}" data-t="0" data-alt="${esc(JSON.stringify(list.slice(1)))}"${tok}${dna ? ` data-dna="${esc(dna)}" data-cls="${esc(cls)}" data-h="${esc(JSON.stringify(hints || {}))}"` : ''}>`;
}
// A stand-in DNA for fighters that have none (server computer pods): same name, same portrait.
const fakeDna = t => { let h = ''; let x = 2166136261; for (let i = 0; i < 64; i++) { x = Math.imul(x ^ (String(t).charCodeAt(i % String(t).length || 0) || 7) ^ i, 16777619) >>> 0; h += (x & 255).toString(16).padStart(2, '0'); } return h.slice(0, 64); };
function pic(f, cls = '') {
  if (!f.dna) f = { ...f, dna: fakeDna(f.key || f.name || 'brawl'), cls: f.cls || 'Warrior' };
  const urls = [...(f.images || []), f.image].filter(Boolean);
  const hints = traitHints(f.traits);
  return `<div class="pic ${cls}">${isBrawlNft(f.contract) ? `<img class="px" src="${pixelUrl(f.tokenId)}" alt="${esc(f.name || 'Brawl Fighter')}" loading="lazy">` : urls.length ? imgTag(urls, f.dna, f.cls, hints, f) : f.demo || /^(bot|demo):/.test(String(f.contract)) ? fighterSVG(f.dna, f.cls) : imgTag([], f.dna, f.cls, hints, f)}</div>`;
}
// Pictures found late (slow gateway, re-read link) for each element, so a page
// redraw doesn't lose them: remembered by NFT for this visit.
const artKey = el => el.dataset.c ? `${el.dataset.c.toLowerCase()}:${el.dataset.tid}` : null;
function swapIn(pid, url) {
  const el = document.querySelector(`[data-pid="${pid}"]`);   // a redrawn page gets it from lateArt in checkImages
  if (!el) return;
  if (el.tagName === 'IMG' && el.complete && el.naturalWidth) return;       // something already showed
  const k = artKey(el); if (k) lateArt.set(k, url);
  const img = Object.assign(document.createElement('img'), { alt: '', src: url, referrerPolicy: 'no-referrer' });
  img.dataset.pid = pid;
  if (el.dataset.c) { img.dataset.c = el.dataset.c; img.dataset.tid = el.dataset.tid; }
  el.replaceWith(img);
}
// Puts a working address first on the saved fighter, so the next visit shows it at once.
function rememberArt(key, url) {
  const f = Object.values(S.fighters || {}).find(x => `${String(x.contract).toLowerCase()}:${x.tokenId}` === key);
  if (!f || (f.images || [])[0] === url) return;
  f.images = [url, ...(f.images || []).filter(u => u !== url)].slice(0, 6); f.image = url;
  persist();
}
const keepGoing = new Set();
function keepLoading(pid, url, key) {
  if (keepGoing.has(pid + url)) return; keepGoing.add(pid + url);
  const im = new Image(); im.referrerPolicy = 'no-referrer';
  im.onload = () => { if (!im.naturalWidth) return; if (key && !lateArt.has(key)) { lateArt.set(key, url); rememberArt(key, url); } swapIn(pid, url); };
  im.src = url;
}
const refetched = new Set();
async function refetchArt(pid, contract, tokenId) {
  const k = `${String(contract).toLowerCase()}:${tokenId}`;
  if (lateArt.has(k)) return swapIn(pid, lateArt.get(k));
  if (refetched.has(k)) return; refetched.add(k);
  try {
    const m = await chain.resolveMeta(contract, tokenId, true);
    const fresh = alive(imageCandidates(chain.metaImages(m)));
    for (const u of fresh.slice(0, 4)) keepLoading(pid, u, k);
  } catch {}
}
function imgFail(t, timedOut) {
  const pid = t.dataset.pid, k = imgKey(t.src);
  if (timedOut) keepLoading(pid, t.src, artKey(t));                                  // slow, not dead: let it finish
  else if (k && !deadImg.has(k)) { deadImg.set(k, Date.now()); saveDead(); }
  let rest = []; try { rest = alive(JSON.parse(t.dataset.alt || '[]')); } catch {}
  if (rest.length) { t.dataset.alt = JSON.stringify(rest.slice(1)); t.dataset.t = '0'; t.src = rest[0]; return; }
  let h = {}; try { h = JSON.parse(t.dataset.h || '{}'); } catch {}
  const c = t.dataset.c, tid = t.dataset.tid;
  if (t.dataset.dna) t.outerHTML = lostArt(t.dataset.dna, t.dataset.cls, h, pid);
  else t.replaceWith(Object.assign(document.createElement('span'), { className: 'noimg', textContent: 'Art offline' }));
  const el = document.querySelector(`[data-pid="${pid}"]`);
  if (el && c) { el.dataset.c = c; el.dataset.tid = tid; refetchArt(pid, c, tid); }
}
document.addEventListener('error', e => { const t = e.target; if (t.tagName === 'IMG' && t.dataset.alt !== undefined) imgFail(t, false); }, true);
// Gateways that never answer don't fire "error": time them out. Only images on
// screen are timed, so ones further down the page aren't skipped unfairly.
// Also puts back pictures found late after the page was redrawn.
function checkImages() {
  const now = Date.now(), h = innerHeight;
  document.querySelectorAll('[data-pid][data-c]').forEach(el => {
    const u = lateArt.get(artKey(el));
    if (u && !(el.tagName === 'IMG' && el.getAttribute('src') === u)) swapIn(el.dataset.pid, u);
  });
  document.querySelectorAll('img[data-alt]').forEach(t => {
    if (t.complete && t.naturalWidth) return;
    const r = t.getBoundingClientRect(), seen = r.bottom > 0 && r.top < h && r.width > 0;
    if (!seen) { t.dataset.t = '0'; return; }
    if (t.dataset.t === '0') { t.dataset.t = String(now); return; }
    if (now - Number(t.dataset.t) > CONFIG.imageTimeoutMs) imgFail(t, true);
  });
}

const ICONS = {
  home: 'M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2',
  roster: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  pod: 'M3 4h6v4H3zM3 16h6v4H3zM15 10h6v4h-6zM9 6h3v12H9M12 12h3',
  cup: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4M17 6h3v2a3 3 0 0 1-3 3M7 6H4v2a3 3 0 0 0 3 3',
  ranks: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  mint: 'M12 3C8 3 5 9 5 14a7 7 0 0 0 14 0c0-5-3-11-7-11M12 11v6M9 14h6',
  pools: 'M12 3s-6 7-6 11a6 6 0 0 0 12 0c0-4-6-11-6-11M9 15a3 3 0 0 0 3 3',
  stake: 'M12 2 4 6v6c0 5 3.5 8.5 8 10 4.5-1.5 8-5 8-10V6l-8-4M9 12l2 2 4-4',
  stats: 'M3 3v18h18M7 15l4-4 3 3 5-6'
};
// Main menu: six groups. Grouped pages get a row of sub-tabs at the top (subnav).
const NAV = [
  { v: 'home', l: 'Fight', ic: 'home', views: ['home', 'practice', 'versus', 'tour', 'pod', 'results'], tabs: [['home', 'Fight'], ['practice', 'Practice'], ['versus', 'Versus'], ['tour', 'Tourneys']] },
  { v: 'roster', l: 'Roster', ic: 'roster', views: ['roster', 'fighter'] },
  { v: 'market', l: 'Market', ic: 'mint', views: ['market', 'brawlnft', 'bf'] },
  { v: 'stake', l: 'Earn', ic: 'pools', views: ['stake', 'pools'], tabs: [['stake', 'Stake $BRAWL'], ['pools', 'Pools']] },
  { v: 'leaders', l: 'Ranks', ic: 'ranks', views: ['leaders', 'cup'], tabs: [['leaders', 'Leaders'], ['cup', 'Cup']] },
  { href: 'stats', l: 'Stats', ic: 'stats' }
];
const navGroup = () => NAV.find(g => g.views?.includes(view));
const icon = ic => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[ic]}"/></svg>`;
const nav = () => `<nav class="nav" aria-label="Main">${NAV.map(g => g.href
  ? `<a href="${g.href}" class="navlink">${icon(g.ic)}${g.l}</a>`
  : `<button data-act="go" data-v="${g.v}" ${navGroup() === g ? 'aria-current="page"' : ''}>${icon(g.ic)}${g.l}</button>`).join('')}</nav>`;
function subnav() {
  const g = navGroup(); if (!g?.tabs || view === 'results' || view === 'pod') return '';
  const cur = view === 'pod' ? 'tour' : view;
  return `<div class="subnav" role="tablist" aria-label="${g.l}">${g.tabs.map(([v, l]) => `<button role="tab" data-act="go" data-v="${v}" aria-selected="${cur === v}" class="${cur === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
}

let walletMenu = false;
const short = n => n >= 1e6 ? (Math.round(n / 1e5) / 10) + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'K' : fmt(n);
function header() {
  return `<header class="top"><button class="logo" data-act="go" data-v="home" aria-label="Brawl home">BRAWL<b>.</b></button>
  <div class="chips"><button class="chip music ${music.on ? 'on' : ''}" data-act="music" aria-pressed="${music.on}" title="${music.on ? 'Turn music off' : 'Turn music on'}">${music.on ? '♫ On' : '♪ Off'}</button>${FEES.paidLive && claimState.wei ? `<button class="chip dark" data-act="go" data-v="tour" title="Winnings waiting in the Brawl escrow">${P(escrow.weiToPls(claimState.wei))} to claim</button>` : ''}${installEvt ? '<button class="chip install" data-act="install">⬇ Install</button>' : ''}
  ${S.wallet ? `<div class="wmenu"><button class="chip wbtn" data-act="wallet-menu" aria-haspopup="true" aria-expanded="${walletMenu}"><i class="wdot"></i>${esc(chain.short(S.wallet))} ▾</button>
    ${walletMenu ? `<div class="wpop" role="menu">
      <div class="muted" style="font-size:12px;overflow-wrap:anywhere">${esc(S.wallet)}</div>
      <button role="menuitem" data-act="wallet-copy">Copy address</button>
      <a role="menuitem" href="${esc(CONFIG.info.owner.replace('{address}', S.wallet))}" target="_blank" rel="noopener">My NFTs on ${esc(CONFIG.info.name)} ↗</a>
      <a role="menuitem" href="${esc(CONFIG.explorer)}/address/${esc(S.wallet)}" target="_blank" rel="noopener">View on PulseScan ↗</a>
      <button role="menuitem" data-act="scan">Rescan NFTs</button>
      ${cloud.enabled() ? (cloud.signedIn() ? '<div class="muted" style="font-size:12px;padding:4px 8px">✓ Progress saved online</div>' : '<button role="menuitem" data-act="cloud-in">Save progress online (free signature)</button>') : ''}
      <button role="menuitem" class="danger" data-act="wallet-off">Disconnect</button>
    </div>` : ''}</div>` : `<button class="chip connect" data-act="connect">Connect wallet</button>`}
  </div></header>`;
}

let jingled = null;
function render() {
  music.mood(live ? 'battle' : 'menu');
  if (!live && view === 'results' && S.last && jingled !== S.last) { jingled = S.last; S.last.won ? music.win() : music.lose(); }
  if (viewer3d && (live || view !== 'fighter' || selKey !== viewer3d.key)) { viewer3d.v?.destroy(); viewer3d = null; }
  if (live) return renderBattle();
  const body = (VIEWS[view] || VIEWS.home)();
  app.innerHTML = header() + nav() + `<main class="screen">${subnav()}${body}</main>`;
  explainify();
  const slot = document.getElementById('v3d-slot'); if (slot && viewer3d?.v) slot.replaceWith(viewer3d.v.el);
}
// Less reading on the page: "How it works" sections, long intros and long footnotes move into a pop-up,
// opened with the ⓘ button and shown by itself the first time a page is opened on this device.
const explainStore = {};
function explainify() {
  const main = app.querySelector('main.screen'); if (!main) return;
  const parts = [];
  main.querySelectorAll('.win > p').forEach(p => { const t = p.textContent.trim(); if (t.length > 110 && !p.querySelector('.cd')) { parts.push(`<p>${p.innerHTML}</p>`); const first = (t.match(/^.+?[.!?](\s|$)/) || [t.slice(0, 100) + '…'])[0].trim(); p.textContent = first; } });
  main.querySelectorAll('[data-explain]').forEach(el => { el.removeAttribute('data-explain'); parts.push(el.outerHTML); el.remove(); });
  main.querySelectorAll(':scope > p.muted').forEach(p => { if (p.textContent.trim().length > 220) { parts.push(`<p class="muted">${p.innerHTML}</p>`); p.remove(); } });
  if (!parts.length) return;
  explainStore[view] = parts.join('');
  const btn = document.createElement('button'); btn.className = 'info-fab'; btn.dataset.act = 'explain'; btn.setAttribute('aria-label', 'How this page works'); btn.innerHTML = '<span>i</span> How it works';
  main.prepend(btn);
  let seen = {}; try { seen = JSON.parse(localStorage.getItem('brawl.explained') || '{}'); } catch { /* private mode */ }
  if (!seen[view] && !document.querySelector('.explain-modal')) { seen[view] = 1; try { localStorage.setItem('brawl.explained', JSON.stringify(seen)); } catch { /* ignore */ } setTimeout(() => openExplain(), 350); }
}
function openExplain() {
  const html = explainStore[view]; if (!html || document.querySelector('.explain-modal')) return;
  const m = document.createElement('div'); m.className = 'explain-modal'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true');
  m.innerHTML = `<div class="explain-box"><button class="explain-x" data-act="explain-close" aria-label="Close">×</button><div class="explain-body">${html}</div><button class="btn" data-act="explain-close">Got it</button></div>`;
  m.addEventListener('click', e => { if (e.target === m) m.remove(); });
  document.body.appendChild(m);
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') document.querySelector('.explain-modal')?.remove(); });
// 3D view of one fighter on its page (see arena3d.js makeViewer)
function openViewer(key) {
  const f = S.fighters[key]; if (!f) return;
  if (viewer3d) { viewer3d.v?.destroy(); viewer3d = null; render(); return; }
  viewer3d = { key, v: null }; render();
  makeViewer(f).then(v => { if (viewer3d?.key === key && !viewer3d.v) { viewer3d.v = v; render(); } else v.destroy(); })
    .catch(e => { console.warn('3D viewer unavailable', e); viewer3d = null; toast('The 3D view could not load on this device.'); render(); });
}

// ---------- views ----------
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const iosHint = () => isIOS && !standalone && !S.hideIosHint ? `<section class="card dark" style="display:flex;gap:10px;align-items:center"><span style="flex:1"><b>Install Brawl on your iPhone</b><br><span class="muted">In Safari tap Share, then <b>Add to Home Screen</b>. It opens full screen like an app.</span></span><button class="chip" data-act="hide-ios">Hide</button></section>` : '';
const VIEWS = {
  stake() {
    const K = CONFIG.staking, live_ = chain.isAddr(K.address) && chain.isAddr(CONFIG.brawlNft.token), me = stakeMe();
    const tierRows = K.tiers.map((t, i) => `<div class="kv"><span><b style="color:${t.colour}">${esc(t.name)}</b></span><b>${fmt(t.min)}+ weight</b></div>`).join('');
    const cur = me && tierFor(me.weight);
    return `<section class="win" style="text-align:left;padding:18px 16px"><span class="tag">${live_ ? 'Live' : 'Coming with $BRAWL'}</span><h1 style="font-size:40px;margin-top:6px">Stake $BRAWL</h1>
<p>Lock $BRAWL for a staker tier in Brawl and a share of the staking rewards the treasury adds. Lock longer to earn a bigger share.</p></section>
<section class="card" data-explain><h2 style="font-size:20px">How it works</h2>
<div class="kv"><span>Lock for 30, 90 or 180 days. While locked, your weight is what you staked × 1, × 2 or × 3.</span></div>
<div class="kv"><span>Rewards: the Brawl treasury adds $BRAWL to a reward pot that streams out every second, shared by weight. Claim any time, even while locked.</span></div>
<div class="kv"><span>Rewards come only from what the treasury adds. Nothing is minted, and when the pot runs dry rewards pause until the next top-up.</span></div>
<div class="kv"><span>After the unlock date you can take your stake back, or lock again. An unlocked stake counts × 1 until you relock.</span></div>
<div class="kv"><span>The token's 1% burn applies to staking, unstaking and each claim. The contract has no owner and no fees of its own.</span></div></section>
<section class="card" data-explain><h2 style="font-size:20px">Tiers and perks</h2>${tierRows}
<div class="kv"><span>Every tier: a staker badge next to your name on the leaderboard. Tiers use your weight, so longer locks reach them sooner.</span></div>
<div class="kv"><span>Planned: cheaper paid tournament entries by tier, once paid tiers open. Not live yet.</span></div></section>
${!live_ ? '<p class="card dark" style="margin:0;font-weight:800">Staking opens when $BRAWL launches.</p>'
  : !S.wallet ? '<p class="card dark" style="margin:0;font-weight:800">Connect your wallet to stake.</p>'
  : !me ? '<section class="card dark"><b>Reading your stake…</b></section>'
  : `<section class="card" style="display:flex;flex-direction:column;gap:10px"><h2 style="font-size:20px">Your stake</h2>
<div class="kv"><span>Staked</span><b>${fmt(me.amount)} BRAWL</b></div>
<div class="kv"><span>Weight</span><b>${fmt(me.weight)}${cur ? ` · <span style="color:${cur.colour}">${esc(cur.name)}</span>` : ''}</b></div>
${me.amount ? `<div class="kv"><span>Unlocks</span><b>${new Date(me.unlockAt * 1000).toUTCString().slice(5, 16)} (${me.lockDays}-day lock)</b></div>` : ''}
<div class="kv"><span>Wallet balance</span><b>${fmt(me.balance)} BRAWL</b></div>
<div class="kv"><span>Rewards to claim</span><b>${fmt(me.earned)} BRAWL</b></div>
<div class="kv"><span>Reward pot</span><b>${me.perDay ? `${fmt(me.perDay)} BRAWL a day until ${new Date(me.finish * 1000).toUTCString().slice(5, 16)}` : 'Paused until the next top-up'}</b></div>
${me.perDay && me.weight ? `<div class="kv"><span>Your share right now</span><b>${(me.share * 100).toFixed(me.share < .01 ? 3 : 1)}% · about ${fmt(me.perDay * me.share)} BRAWL a day</b></div>` : ''}
${me.earned ? '<button class="btn y" data-act="stake-claim">Claim rewards</button>' : ''}
<form data-form="stake" class="stake-form"><input name="amt" inputmode="decimal" placeholder="Amount of BRAWL" aria-label="Amount of BRAWL to stake" required>
<select name="lock" aria-label="Lock length">${[30, 90, 180].filter(d => !me.amount || Date.now() / 1000 >= me.unlockAt || d >= me.lockDays).map(d => `<option value="${d}">${d} days · ×${d / 30 === 6 ? 3 : d / 30 === 3 ? 2 : 1}</option>`).join('')}</select>
<button class="btn y">Stake</button></form>
${me.amount && Date.now() / 1000 >= me.unlockAt ? `<div class="row">${[30, 90, 180].map(d => `<button class="btn alt" data-act="relock" data-d="${d}">Lock again ${d} days</button>`).join('')}</div>` : ''}
${me.amount ? `<button class="btn alt" data-act="unstake" ${Date.now() / 1000 >= me.unlockAt ? '' : 'disabled'}>${Date.now() / 1000 >= me.unlockAt ? 'Unstake everything' : 'Locked until the unlock date'}</button>` : ''}</section>`}
<button class="btn alt" data-act="go" data-v="pools">Provide liquidity instead: Pools</button>
<p class="muted" style="margin:0">Rewards depend on what the treasury adds and how much others stake, so they change and can stop. $BRAWL is a game token, not an investment: only stake what you're happy to lock.</p>`;
  },
  pools() {
    const P = CONFIG.pools, T = CONFIG.brawlNft.token, live_ = chain.isAddr(P.pair) && chain.isAddr(P.farm) && chain.isAddr(T), i = poolsInfo();
    const link = u => esc(String(u).replace('{token}', T || ''));
    const head = `<section class="win" style="text-align:left;padding:18px 16px"><span class="tag">${live_ ? 'Live' : 'Coming with $BRAWL'}</span><h1 style="font-size:40px;margin-top:6px">Pools</h1>
<p>Add PLS and $BRAWL to the PulseX pool, lock it for 30, 90 or 180 days, and earn $BRAWL the treasury adds.</p></section>
<section class="card" data-explain><h2 style="font-size:20px">How it works</h2>
<div class="kv"><span>1. Add PLS and $BRAWL here. They go into the PulseX pool and your share is locked for 30, 90 or 180 days.</span></div>
<div class="kv"><span>2. Longer locks earn more: ×1, ×2 or ×3. The treasury tops up a $BRAWL reward pot that streams out every second, shared by that weight. Claim any time, even while locked.</span></div>
<div class="kv"><span>3. Leaving early costs part of your liquidity: 20% at the start, shrinking day by day to nothing at your unlock date. That goes straight to everyone still locked, as a bonus you can claim.</span></div>
<div class="kv"><span>4. After your unlock date, take out PLS and $BRAWL with no penalty, or lock again. An unlocked position counts ×1.</span></div>
<div class="kv"><span>${Number(P.launchLock) ? `The launch liquidity (5M PLS) is locked here too, by the same rules: ${P.launchLock} days, owned by the treasury. If it were removed early, it would pay the same penalty to everyone still locked. The contract has no owner: nobody can change these rules.` : `The launch liquidity is locked here for good: nobody can ever withdraw it, so the pool can't be pulled. It earns rewards for the treasury but takes no share of penalties. The contract has no owner.`}</span></div>
<div class="kv"><span>Rewards come only from what the treasury adds; nothing is minted, and when the pot runs dry they pause until the next top-up. The 1% burn applies to $BRAWL going in and out.</span></div></section>`;
    if (!live_) return head + '<p class="card dark" style="margin:0;font-weight:800">The pool opens when $BRAWL launches.</p>';
    if (!i) return head + '<section class="card dark"><b>Reading the pool…</b></section>';
    const lpWorth = lp => i.lpSupply > 0n ? [Number(lp * i.rPls / i.lpSupply) / 1e18, Number(lp * i.rTok / i.lpSupply) / 1e18] : [0, 0];
    const worth = lp => { const [a, b] = lpWorth(lp); return `${fmt(Math.floor(a))} PLS + ${fmt(Math.floor(b))} BRAWL`; };
    const lockedPct = i.lpSupply > 0n ? Number(i.totalLocked * 10000n / i.lpSupply) / 100 : 0, m = i.me, nowS = Date.now() / 1000;
    const dayStr = t => new Date(t * 1000).toUTCString().slice(5, 16), days = [[30, 1], [90, 2], [180, 3]];
    const lockSel = name => `<select name="${name}" aria-label="Lock length">${days.map(([d, x]) => `<option value="${d}" ${d === 90 ? 'selected' : ''}>${d} days · ×${x}${i.apr != null ? ` · ~${(i.apr * x).toFixed(i.apr * x < 10 ? 1 : 0)}% a year` : ''}</option>`).join('')}</select>`;
    const posCard = q => {
      const pct = q.amount > 0n ? Number(q.penalty * 10000n / q.amount) / 100 : 0, unlocked = !q.forever && nowS >= q.unlockAt;
      return `<div class="card dark" style="display:flex;flex-direction:column;gap:2px">
<div class="kv"><span><b>${q.forever ? 'Launch liquidity' : `${q.lockDays}-day lock`}</b></span><b>${q.forever ? 'Locked for good · ×1' : unlocked ? 'Unlocked · ×' + (q.weight / q.amount) : `×${q.weight / q.amount} · unlocks ${dayStr(q.unlockAt)}`}</b></div>
<div class="kv"><span>Liquidity</span><b>${worth(q.amount)}</b></div>
<div class="kv"><span>$BRAWL rewards</span><b>${fmt(Math.floor(Number(q.earned) / 1e18))} BRAWL</b></div>
${q.forever ? '' : `<div class="kv"><span>Penalty bonus from early leavers</span><b>${q.bonus > 0n ? worth(q.bonus) : 'None yet'}</b></div>`}
${q.earned > 0n || q.bonus > 0n ? `<button class="btn y" data-act="lp-claim" data-id="${q.id}">Claim</button>` : ''}
${q.forever ? '' : unlocked ? `<button class="btn" data-act="lp-out" data-id="${q.id}">Take out PLS + BRAWL</button><div class="row">${days.map(([d, x]) => `<button class="btn alt" data-act="lp-relock" data-id="${q.id}" data-d="${d}">Lock again ${d}d · ×${x}</button>`).join('')}</div>`
  : `<button class="btn alt" data-act="lp-out" data-id="${q.id}">Leave early · lose ${pct.toFixed(1)}% (${worth(q.penalty)})</button>`}</div>`; };
    return head + `<section class="card" style="display:flex;flex-direction:column;gap:2px"><h2 style="font-size:20px">$BRAWL / PLS on PulseX</h2>
<div class="kv"><span>Price</span><b>${i.price ? i.price.toLocaleString('en-US', { maximumSignificantDigits: 4 }) : '–'} PLS per BRAWL</b></div>
<div class="kv"><span>In the pool</span><b>${fmt(Math.floor(Number(i.rPls) / 1e18))} PLS + ${fmt(Math.floor(Number(i.rTok) / 1e18))} BRAWL</b></div>
${Number(P.launchLock) ? `<div class="kv"><span>Locked in the pool contract</span><b>${i.lpSupply > 0n ? (Number(i.totalStaked * 10000n / i.lpSupply) / 100).toFixed(1) : 0}% of the pool</b></div>` : `<div class="kv"><span>Locked for good</span><b>${lockedPct.toFixed(1)}% of the pool</b></div>`}
<div class="kv"><span>Reward pot</span><b>${i.perDay ? `${fmt(i.perDay)} BRAWL a day until ${dayStr(i.finish)}` : 'Paused until the next top-up'}</b></div>
${i.perDay && i.apr != null ? `<div class="kv"><span>Rough yearly rate at today's price</span><b>×1 ${i.apr.toFixed(i.apr < 10 ? 1 : 0)}% · ×3 ${(i.apr * 3).toFixed(i.apr * 3 < 10 ? 1 : 0)}%</b></div>` : ''}
<div class="kv"><span>Penalties shared so far</span><b>${i.totalPenalties > 0n ? worth(i.totalPenalties) : 'None'}</b></div>
${i.staking ? `<div class="kv"><span>$BRAWL staking pot</span><b>${i.staking.perDay ? fmt(i.staking.perDay) + ' BRAWL a day' : 'Paused'} · <button class="linkbtn" data-act="go" data-v="stake">Stake $BRAWL</button></b></div>` : ''}
<div class="row" style="margin-top:8px"><a class="btn alt" href="${link(P.swapLink)}" target="_blank" rel="noopener">Swap $BRAWL ↗</a><a class="btn alt" href="https://dexscreener.com/pulsechain/${esc(P.pair)}" target="_blank" rel="noopener">Chart ↗</a></div></section>
${!S.wallet ? '<p class="card dark" style="margin:0;font-weight:800">Connect your wallet to add liquidity.</p>'
  : !m ? '<section class="card dark"><b>Reading your wallet…</b></section>'
  : `${(() => { const z = zapPending(); return z ? `<section class="card" style="border-color:var(--y);display:flex;flex-direction:column;gap:8px"><h2 style="font-size:20px">Finish adding to the pool</h2>
<p style="margin:0">Your swap went through, but adding to the pool was interrupted. Finish it now: <b>${fmt(Math.floor(Number(BigInt(z.pls)) / 1e18))} PLS + ${fmt(Math.floor(Number(BigInt(z.tok)) / 1e18))} BRAWL</b>, locked for ${lpDays(z.days)} days. One confirmation (plus an allow if needed); anything not used comes back.</p>
<div class="row"><button class="btn y" data-act="zap-finish">Finish adding</button><button class="btn alt" data-act="zap-dismiss">Not now</button></div></section>` : ''; })()}
<section class="card" style="display:flex;flex-direction:column;gap:10px"><h2 style="font-size:20px">Add liquidity and lock it</h2>
<div class="kv"><span>Your wallet</span><b>${fmt(Math.floor(Number(m.pls) / 1e18))} PLS · ${fmt(Math.floor(Number(m.tok) / 1e18))} BRAWL</b></div>
<div class="seg" role="group" aria-label="Add with">${[['both', 'PLS + BRAWL'], ['pls', 'PLS only'], ['brawl', 'BRAWL only']].map(([k, l]) => `<button class="${lpMode === k ? 'on' : ''}" data-act="lp-mode" data-k="${k}">${l}</button>`).join('')}</div>
${lpMode === 'both' ? `<form data-form="lp-add" class="stake-form"><input name="pls" inputmode="decimal" placeholder="PLS to add" aria-label="PLS to add" required>
${lockSel('days')}<button class="btn y">Add and lock</button></form>
<p class="muted" style="margin:0" id="lpNeed">Enter an amount of PLS: the matching $BRAWL is worked out from the pool's price (${i.price ? fmt(Math.ceil(1 / i.price)) : '–'} BRAWL per PLS). Anything not used comes back.</p>`
  : `<form data-form="lp-zap" class="stake-form" data-cur="${lpMode}"><input name="amt" inputmode="decimal" placeholder="${lpMode === 'pls' ? 'PLS' : 'BRAWL'} to add" aria-label="Amount to add" required>
${lockSel('days')}<button class="btn y">Add and lock</button></form>
<p class="muted" style="margin:0" id="lpZapNote">Only have ${lpMode === 'pls' ? 'PLS' : '$BRAWL'}? About half is swapped on PulseX for ${lpMode === 'pls' ? '$BRAWL' : 'PLS'}, then both halves go into the pool and are locked. Two confirmations in your wallet${lpMode === 'brawl' ? ', plus one-time allows' : ''}. The swap pays PulseX's 0.29% fee and the 1% $BRAWL burn${lpMode === 'brawl' ? ' (the burn applies twice, as the $BRAWL moves twice)' : ''}; anything the pool doesn't use comes back.</p>`}
${m.wallet > 0n ? `<form data-form="lp-deposit" class="stake-form"><span style="align-self:center;font-weight:800">Lock the LP in your wallet (${worth(m.wallet)})</span>${lockSel('days')}<button class="btn">Lock it</button></form>` : ''}</section>
<section class="sec"><div style="display:flex;justify-content:space-between;align-items:baseline"><h2>Your positions</h2>${m.positions.filter(q => q.earned > 0n || q.bonus > 0n).length > 1 ? '<button class="chip" data-act="lp-claim-all">Claim all</button>' : ''}</div>
${m.positions.length ? `<div style="display:flex;flex-direction:column;gap:10px">${m.positions.map(posCard).join('')}</div>` : '<p class="card dark" style="margin:0">No positions yet. Add liquidity above to start earning.</p>'}</section>`}
<p class="muted" style="margin:0">Liquidity means holding both PLS and $BRAWL as their prices move; you can get back less than you put in, and leaving early costs part of it. Rewards change with what the treasury adds and how much others lock. $BRAWL is a game token, not an investment.</p>`;
  },
  brawlnft() {
    const N = CONFIG.brawlNft, live = chain.isAddr(N.address), info = nftInfo(), mine = live ? fighters().filter(f => String(f.contract).toLowerCase() === N.address.toLowerCase()) : [];
    const sample = houseSample();
    return `${view === 'market' ? '<div hidden>' : ''}<section class="win" style="text-align:left;padding:18px 16px"><span class="tag">${live ? (info?.saleOpen ? 'Mint open' : 'Minting soon') : 'Coming soon'}</span><h1 style="font-size:40px;margin-top:6px">Brawl Fighters</h1>
<p>369 limited NFTs from the Brawl team. They already live in the Brawl world as the Brawl House: they're who you fight in practice, who's always open in Versus, and who steps in when a free tournament pod has no rival.</p></section>${view === 'market' ? '</div>' : ''}
${live ? `<section class="card" style="display:flex;flex-direction:column;gap:10px"><h2 style="font-size:20px">Mint</h2>
${FT.rewardsOn() && info && info.minted < pubCap() && (earnedOf(info.minted + 1) || 0n) >= 10n ** 18n ? `<div class="kv"><span>🎁 Each new fighter comes with Fighter Rewards already waiting inside, ready to claim</span><b>${fmt(brawlWei(earnedOf(info.minted + 1)))} $BRAWL</b></div>` : ''}
<div class="kv"><span>Price now</span><b>${fmt(nftStage(info?.minted || 0).price)} PLS each · stage ${nftStage(info?.minted || 0).n} of 3${info ? ` · ${nftStage(info.minted).left} left at this price` : ''}</b></div>
<div class="stages">${N.prices.map((p, i) => `<div class="${nftStage(info?.minted || 0).n === i + 1 ? 'on' : ''}"><b>Stage ${i + 1}</b><span>NFTs ${i * N.stageSize + 1}-${Math.min((i + 1) * N.stageSize, pubCap())}</span><span>${fmt(p)} PLS</span></div>`).join('')}</div>
${info?.raised ? `<div class="kv"><span>Raised so far (all of it into $BRAWL)</span><b>${fmt(info.raised)} PLS</b></div>` : ''}
${info && info.minted >= pubCap() ? '<p style="margin:0;font-weight:800">The public sale is sold out. The last 111 are kept for the treasury. Buy one from a holder on a marketplace.</p>' : !info ? '<p class="muted" style="margin:0"><span class="pulse-dot"></span> Checking the sale on PulseChain…</p>' : info.saleOpen ? `<div class="row">${[1, 3, 10].filter(n => !info || n <= pubCap() - info.minted || n === 1).map(n => `<button class="btn ${n === 1 ? 'y' : 'alt'}" data-act="nft-mint" data-n="${n}" ${S.wallet ? '' : 'disabled'}>Mint ${n}</button>`).join('')}</div>${S.wallet ? '' : '<p class="muted" style="margin:0">Connect a wallet to mint.</p>'}` : '<p class="muted" style="margin:0">The sale isn\'t open yet.</p>'}</section>` : `<p class="card dark" style="margin:0;font-weight:800">Minting isn't open yet. Follow <a href="https://x.com/BrawlonPulse" target="_blank" rel="noopener">@BrawlonPulse</a> for the date.</p>`}
<section class="card" data-explain><h2 style="font-size:20px">A stake in $BRAWL inside every NFT</h2>
<div class="kv"><span>30% of all $BRAWL is set aside for the 369 NFTs. It streams into them evenly over 3 years, starting at the first mint.</span></div>
<div class="kv"><span>An NFT starts earning the moment it's minted. Its stake moves with it when it's sold.</span></div>
<div class="kv"><span>A stake can't be withdrawn: the tokens stay locked in the stake contract for good. Holding the NFT means holding that share of Brawl.</span></div>
<div class="kv"><span>On top of that, half of what you pay buys $BRAWL on PulseX straight into your NFT's own stake, locked for good. The other half goes into the $BRAWL/PLS pool, and that liquidity is locked for good too. Nothing goes to the treasury.</span></div>
<div class="kv"><span>Every $BRAWL transfer burns 1%.</span></div>
<div class="kv"><span>${fmt(pubCap())} for the public · ${fmt(N.supply - pubCap())} kept for the treasury (30%). The treasury's fighters are minted later, at the going price, like anyone's.</span></div>
${live && info ? `<div class="kv"><span>Minted</span><b>${info.minted} / ${pubCap()} public</b></div><div class="kv"><span>Streamed so far</span><b>${fmt(info.streamed)} BRAWL</b></div>` : ''}</section>
<section class="card" data-explain><h2 style="font-size:20px">Holder perks</h2>
<div class="kv"><span>⚔️ Your Brawl Fighters join your roster and fight for you in Versus and tournaments.</span><b class="tag">Live</b></div>
<div class="kv"><span>📈 A power tier from the $BRAWL inside: Bronze at 1M up to Diamond at 50M, +2% to +10% to every stat. The stake only grows, so your fighter only gets stronger.</span><b class="tag">Live</b></div>
<div class="kv"><span>⚡ Stamina: each Versus or tournament entry uses ${FX.stamina.cost} of ${FX.stamina.max}, and it refills in ${FX.stamina.refillHours} hours. Fighting never drains the NFT's value.</span><b class="tag">Live</b></div>
<div class="kv"><span>🎮 Anyone can play your fighter as a guest, no wallet needed. Every pick and every win shows on its record.</span><b class="tag">Live</b></div>
<div class="kv"><span>💰 Fighter Rewards: $BRAWL from the treasury split equally over all 369 fighters. Whoever holds a fighter claims it, any time.</span><b class="tag">${FT.rewardsOn() ? 'Live' : 'Coming soon'}</b></div>
<div class="kv"><span>🏷️ Live metadata: marketplaces show each fighter's current tier, stats, stamina and record.</span><b class="tag">Live</b></div>
<div class="kv"><span>🥊 A Brawl holder badge next to your name on the leaderboard.</span><b class="tag">Live</b></div>
</section>

${mine.length ? (() => { const ids = mine.map(f => Number(f.tokenId)), rw = rewardsInfo(ids); FT.loadRows(ids).then(ok => ok && onMint() && !live && render()).catch(() => {});
  return `<section class="sec"><div style="display:flex;justify-content:space-between;align-items:baseline"><h2>Yours</h2>${rw && rw.total > 0n ? `<button class="chip" data-act="bf-claim" data-ids="${ids.join(',')}">Claim all · ${fmt(brawlWei(rw.total))} $BRAWL</button>` : ''}</div><div class="list">${mine.map((f, k) => { const st = FT.stamina(Number(f.tokenId));
  return `<button class="item" data-act="fighter" data-k="${esc(f.key)}">${pic(f)}<span><span class="nm">${esc(f.name)}</span> ${tierChip(Number(f.tokenId))}<br><span style="font-size:12px;font-weight:800">${stakeAll[f.tokenId] != null ? fmt(stakeAll[f.tokenId]) + ' $BRAWL inside' : 'Reading stake…'} · stamina ${st.left}/${st.max}${rw ? ' · ' + fmt(brawlWei(rw.out[k])) + ' to claim' : ''}</span></span><span class="pw">${withStats(f).s.power}</span></button>`; }).join('')}</div></section>`; })() : ''}
<section class="sec"><h2>Some of the House</h2><div class="strip">${sample.map(({ f, s }) => `<button class="sf" data-act="bf-open" data-id="${esc(f.tokenId)}">${pic(f)}<b>${esc(f.name)}</b><span>${f.cls} · ${s.power}</span></button>`).join('') || '<p class="muted">Loading…</p>'}</div>
<form data-form="bf-find" class="row" style="margin-top:8px"><input class="addr" name="n" inputmode="numeric" placeholder="Fighter # (1-369)" aria-label="Brawl Fighter number"><button class="btn alt" type="submit">Show</button></form>
<p class="muted" style="margin:8px 0 0">Every Brawl Fighter is a one-of-one pixel brawler, drawn from its DNA: class, gear, gloves and rare skins.</p></section>
<p class="muted" style="margin:0">Brawl Fighters are game items with a locked token stake. They are not an investment and carry no promise of value.</p>`;
  },
  home() {
    const all = fighters(), ok = canFight(all);
    const tn = tourneyAt(), nx = tn.phase === 'entry' ? tn : tourneyById(tn.id + 1);
    return `
<section class="hero">
  <div class="art">${heroArt()}</div>
  <div class="body">
    <h1>${tn.phase === 'entry' ? 'Entries open' : 'Next tournament'} · ${clock(nx.start)}</h1>
    <p style="margin:0">${tn.phase === 'entry' ? `Entries close in <b class="cd" data-to="${tn.entryEnds}">${left(tn.entryEnds)}</b>.` : `Entries open in <b class="cd" data-to="${nx.start}">${left(nx.start)}</b>.`} A tournament every 3 hours.</p>
    <button class="btn y" data-act="go" data-v="tour">${tn.phase === 'entry' ? `Enter a pod · ${priceOf(FEES.tiers[0])}` : 'See tournaments'}</button>
  </div>
</section>
${guestCard()}
${ok || !S.wallet ? '' : `<p class="card dark" style="margin:0;font-weight:800">Every real fight needs a PulseChain NFT. ${all.length ? '' : 'Rescan your wallet or try another one.'}</p>`}
<section class="sec"><h2>Fight now</h2>
  <div class="grid2">
    <button class="mode" data-act="${ok ? 'go' : 'guest'}" data-v="practice"><span class="big">Practice</span><small>Against the Brawl House</small><b>${ok ? 'Free · just for fun' : 'Free · no wallet needed'}</b></button>
    <button class="mode" data-act="go" data-v="versus"><span class="big">Versus</span><small>1v1 · 2v2 · 3v3</small><b>${S.vs.open ? 'Waiting…' : 'Find a rival'}</b></button>
    <button class="mode" data-act="go" data-v="tour"><span class="big">Tourney</span><small>Every 3 hours</small><b>${FEES.paidLive ? 'From ' + priceOf(FEES.tiers[0]) : 'Free preview'}</b></button>
    <button class="mode" data-act="go" data-v="cup"><span class="big">Cup</span><small>Collection leaderboard</small><b>${FEES.paidLive ? 'Weekly prize' : 'Weekly ranking'}</b></button>
  </div>
</section>
<section class="sec">
  <div style="display:flex;justify-content:space-between;align-items:baseline"><h2>Your roster <span class="muted" style="font-size:14px;font-family:Inter,sans-serif">${all.length} fighter${all.length === 1 ? '' : 's'}</span></h2><button class="chip" data-act="go" data-v="roster">See all</button></div>
  ${all.length ? `<div class="strip">${all.map(withStats).sort((x, y) => y.s.power - x.s.power).map(({ f, s }) => `<button class="sf" data-act="fighter" data-k="${esc(f.key)}">${pic(f)}<b>${esc(f.name)}</b><span>${f.cls} · ${s.power}</span></button>`).join('')}</div>` : ''}
  <p class="muted" style="margin:8px 0 0">${guestOn() ? 'Guest fighters: house copies of Brawl Fighters. Connect a wallet to bring your own NFTs, play Versus and tournaments, and keep your fighters\' levels.' : all.length ? 'Every NFT in your wallet fights for you. Pick who fights before each practice or Versus fight, and build a pod for every 3 NFTs for tournaments.' : 'No fighters yet.'}</p>
</section>
<section class="card dark house-card"><span><span class="tag">${chain.isAddr(CONFIG.brawlNft.address) ? 'Mint open' : 'Coming soon'}</span><br><b style="font-size:20px">Brawl Fighters</b><br><span class="muted">369 house NFTs that already fight in Brawl, each holding a growing $BRAWL stake.</span></span><button class="btn y" data-act="go" data-v="brawlnft">${chain.isAddr(CONFIG.brawlNft.address) ? 'Mint one' : 'Meet them'}</button></section>
<section class="card dark house-card"><span><span class="tag">${chain.isAddr(CONFIG.pools.farm) ? 'Live' : 'Coming with $BRAWL'}</span><br><b style="font-size:20px">Pools</b><br><span class="muted">Add PLS and $BRAWL to the pool, lock it for 30 to 180 days and earn treasury-funded $BRAWL rewards.</span></span><button class="btn y" data-act="go" data-v="pools">Open pools</button></section>
<section class="card dark house-card"><span><span class="tag">${chain.isAddr(CONFIG.staking.address) ? 'Live' : 'Coming with $BRAWL'}</span><br><b style="font-size:20px">Stake $BRAWL</b><br><span class="muted">Lock $BRAWL for 30 to 180 days for a staker badge and a share of treasury-funded rewards.</span></span><button class="btn alt" data-act="go" data-v="stake">${chain.isAddr(CONFIG.staking.address) ? 'Stake' : 'How it works'}</button></section>
${S.wallet ? '' : walletCard()}
${iosHint()}
<p class="muted" style="margin:0;font-size:12px"><a href="terms" target="_blank" rel="noopener">Terms</a> · <a href="privacy" target="_blank" rel="noopener">Privacy</a> · Brawl is a game, not financial advice.</p>`;
  },

  roster() {
    const fs = fighters().map(withStats).sort((a, b) => b.s.power - a.s.power);
    const regd = new Set(Object.keys(S.fighters));
    const unreg = S.found.filter(n => !regd.has(`${n.contract}:${n.tokenId}`));
    return `
<section class="sec"><h1 class="big" style="font-size:34px">Your fighters</h1>
<p class="muted" style="margin:4px 0 0">Every NFT in your wallet is a fighter. Pick who fights before each fight; tournaments use pods of 3. Stats lock when an NFT is registered.</p></section>
${fighters().length ? '' : '<p class="card" style="margin:0">No fighters yet. Register an NFT from your wallet to start.</p>'}
<div class="list">${fs.map(({ f, s }) => {
  return `<div class="item">
    <button data-act="fighter" data-k=""${esc(f.key)}" style="all:unset;cursor:pointer;display:contents">${pic(f)}<span><span class="nm">${esc(f.name)}</span><br><span style="font-size:12px;font-weight:600">${esc(f.collection)}</span><br><span class="tag">${f.cls}</span> <span style="font-size:12px;font-weight:800">Lv ${f.level}${f.p2 ? ' · +' + withStats(f).s.bonus + '% power' : f.rarityPct !== null ? ' · rarer than ' + f.rarityPct + '%' : ''}</span></span></button>
    <button data-act="fighter" data-k="${esc(f.key)}" style="all:unset;cursor:pointer;text-align:right" aria-label="Details for ${esc(f.name)}"><span class="pw">${s.power}</span><small>Details</small></button>
  </div>`; }).join('')}</div>
${S.wallet ? `<section class="sec"><h2>In your wallet</h2>
  ${busy ? `<p class="card" style="margin:0;font-weight:800">${esc(busy)}</p>` : ''}
  ${unreg.length ? `<p class="muted" style="margin:0 0 8px">${unreg.length} NFTs not registered yet.</p>
  <div class="list">${unreg.slice(0, 40).map(n => `<div class="item"><div class="pic" style="background:var(--k)">${imgTag([...(n.images || []), n.image].filter(Boolean), null, null, null, n)}</div><span><span class="nm">${esc(n.meta?.name || '#' + n.tokenId)}</span><br><span style="font-size:12px;font-weight:600">${esc(n.collection)}</span> <a href="${esc(CONFIG.info.item.replace('{contract}', n.contract).replace('{id}', n.tokenId))}" target="_blank" rel="noopener" style="font-size:12px;font-weight:700;color:var(--c)">Check ↗</a></span><button class="btn" style="min-height:40px;font-size:14px" data-act="register" data-c="${esc(n.contract)}" data-t="${esc(n.tokenId)}" ${busy ? 'disabled' : ''}>Register</button></div>`).join('')}</div>
  <div class="row" style="margin-top:8px"><button class="btn" data-act="register-all" ${busy ? 'disabled' : ''}>Register all (${Math.min(unreg.length, 40)})</button></div>`
  : `<p class="muted" style="margin:0">${S.found.length ? 'Every NFT found is registered.' : 'No NFTs scanned yet.'}</p>`}
  <div class="row" style="margin-top:8px"><button class="btn alt" data-act="scan" ${busy ? 'disabled' : ''}>Rescan wallet</button><button class="btn alt" data-act="forms" ${busy ? 'disabled' : ''}>Refresh power data</button></div>
</section>` : walletCard()}`;
  },

  fighter() {
    const f = S.fighters[selKey]; if (!f) { view = 'roster'; return VIEWS.roster(); }
    const { s } = withStats(f), pp = f.demo ? null : powerParts(f, S.cols[f.contract]), col = S.cols[f.contract] || {};
    const xpNeed = CONFIG.xpPerLevel;
    return `
<section class="card dark" style="padding:0;border-color:var(--k)">
  ${viewer3d?.key === f.key ? (viewer3d.v ? '<div id="v3d-slot"></div>' : '<div class="v3d-wait">Building the fighter in 3D…</div>') : `<div class="fpic-big">${pic(f)}</div>`}
  ${webglOK() ? `<button class="btn alt" data-act="fighter3d" data-k="${esc(f.key)}" style="margin:10px 14px 0;width:calc(100% - 28px)">${viewer3d?.key === f.key ? 'Show the NFT picture' : 'View in 3D'}</button>` : ''}
  <div style="padding:14px;display:flex;flex-direction:column;gap:6px">
    <div><span class="tag">${f.cls} · Lv ${f.level}</span>${f.p2?.rank && col.supply ? ` <span class="chip" style="border-color:var(--y);color:var(--y)">Rarity #${fmt(f.p2.rank)} of ${fmt(col.supply)}</span>` : f.rarityPct !== null ? ` <span class="chip" style="border-color:var(--y);color:var(--y)">Rarer than ${f.rarityPct}%</span>` : ''}</div>
    <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-end"><div><h1 style="font-size:34px;color:var(--y)">${esc(f.name)}</h1><div class="muted">${esc(f.collection)}${f.guest ? ' · guest copy' : f.demo ? ' · demo NFT' : ' · registered ' + new Date(f.lockedAt).toLocaleDateString()}</div></div><div style="text-align:right"><div class="big" style="font-size:40px">${s.power}</div><small style="font-weight:800">power</small></div></div>
    ${STATS.map(k => `<div class="stat"><span>${k}</span><span class="bar ${k === 'HP' ? 'r' : ''}"><i style="width:${Math.min(100, s[k] / 80 * 100)}%"></i></span><span style="text-align:right">${s[k]}</span></div>`).join('')}
    <div class="kv" style="margin-top:6px"><span>Signature skill</span><b>${esc(f.skill)}</b></div>
    <p class="muted" style="margin:0">${esc(SKILL_TEXT[f.skill])}</p>
    <div class="kv"><span>XP</span><b>${f.xp} / ${xpNeed}</b></div>
    <div class="kv"><span>Record</span><b>${f.wins} wins · ${f.losses} losses</b></div>
  </div>
</section>
${FT.brawlId(f) ? brawlCard(f) : powerCard(f, pp, col)}
${f.guest ? '' : nftInfoLinks(f)}
${f.traits?.length ? `<section class="card"><h2 style="font-size:22px">Traits</h2>${f.traits.map(t => `<div class="kv"><span>${esc(t.type)}: ${esc(t.value)}</span><b>${t.share === null ? '–' : (t.share * 100).toFixed(t.share < .1 ? 1 : 0) + '%'}</b></div>`).join('')}</section>` : ''}
<div class="row">

  ${f.demo ? '' : `<button class="btn alt" data-act="hero-toggle" data-k="${esc(f.key)}">${inHero(f) ? 'Hide from home banner' : 'Show in home banner'}</button>`}
</div>
<p class="muted" style="margin:0">DNA ${esc(f.dna.slice(0, 24))}… · formula ${CONFIG.formula}</p>`;
  },

  market() {
    const N = CONFIG.brawlNft, m = mktLoad(), info = nftInfo();
    const tabs = `<div class="seg" role="group" aria-label="Market">${[['mint', 'Mint'], ['buy', 'Buy'], ['sell', 'Sell']].map(([k, l]) => `<button class="${mktTab === k ? 'on' : ''}" data-act="mkt-tab" data-t="${k}">${l}</button>`).join('')}</div>`;
    const head = `<section class="win" style="text-align:left;padding:18px 16px"><span class="tag">${mktOn() ? 'Live' : 'Coming soon'}</span><h1 style="font-size:40px;margin-top:6px">Brawl Market</h1>
<p>Buy and sell Brawl Fighters in PLS or $BRAWL. The $BRAWL locked inside each fighter, its tier, record and unclaimed Fighter Rewards all move with it. 5% of each sale goes to the Brawl treasury.</p></section>${tabs}`;
    if (mktTab === 'mint') return head + VIEWS.brawlnft();
    if (!mktOn()) return head + `<p class="card dark" style="margin:0;font-weight:800">The market opens soon. Until then, mint a Brawl Fighter or trade on <a href="${esc(CONFIG.info.collection.replace('{contract}', N.address))}" target="_blank" rel="noopener">${esc(CONFIG.info.name)}</a>.</p>`;
    if (mktTab === 'sell') {
      if (!S.wallet) return head + '<p class="card dark" style="margin:0;font-weight:800">Connect the wallet that holds your Brawl Fighters to sell.</p>';
      const ids = myBrawlIds();
      return head + `<section class="card"><h2 style="font-size:20px">Sell a Brawl Fighter</h2><p class="muted" style="margin:0">Set a price in PLS or $BRAWL. Your fighter stays in your wallet until someone buys it, and you can change the price or cancel any time. You get 95% (for $BRAWL, less the token's 1% transfer burn). The first time, your wallet asks you to let the market move your Brawl Fighters when they sell.</p></section>
${ids.length ? `<div class="list">${ids.map(id => { const x = listingFor(id);
  return `<div class="item" style="grid-template-columns:56px minmax(0,1fr)"><button class="mpic" data-act="bf-open" data-id="${id}" style="width:56px">${bfCache[id] ? pic({ ...bfCache[id] }) : '<div class="pic"></div>'}</button><span><span class="nm">Brawl #${id}</span> ${tierChip(id)}<br>
${x ? `<span style="font-size:12px;font-weight:800">Listed for ${priceText(x)}</span> <button class="chip" data-act="mkt-cancel" data-id="${id}">Cancel</button>` : ''}
<form data-form="mkt-list" data-id="${id}" class="row" style="margin-top:6px"><input class="addr" name="amt" inputmode="numeric" placeholder="${x ? 'New price' : 'Price'}" aria-label="Price" style="min-width:0"><select name="cur" aria-label="Currency"><option value="PLS">PLS</option><option value="BRAWL">$BRAWL</option></select><button class="btn" type="submit" ${mktBusy ? 'disabled' : ''}>${x ? 'Update' : 'List'}</button></form></span></div>`; }).join('')}</div>`
  : '<p class="card dark" style="margin:0">No Brawl Fighters found in this wallet. Mint one, or rescan your wallet from the menu at the top.</p>'}`;
    }
    const items = m.items.filter(x => mktCur === 'all' || x.cur === mktCur).sort((a, b) => a.cur === b.cur ? (a.price < b.price ? -1 : a.price > b.price ? 1 : 0) : a.cur === 'PLS' ? -1 : 1);
    const floor = c => { const p = m.items.filter(x => x.cur === c).map(x => x.price); return p.length ? priceText({ price: p.reduce((a, b) => a < b ? a : b), cur: c }) : '–'; };
    return head + `<section class="card"><div class="kv"><span>For sale now</span><b>${m.ok ? m.items.length : '…'}</b></div>
<div class="kv"><span>Cheapest</span><b>${floor('PLS')} · ${floor('BRAWL')}</b></div>
<div class="kv"><span>Sold so far</span><b>${fmt(m.sales)} · ${fmt(Math.round(escrow.weiToPls(m.volPls)))} PLS + ${fmt(Math.round(escrow.weiToPls(m.volBrawl)))} $BRAWL</b></div>
${info ? `<div class="kv"><span>Minted</span><b>${info.minted} of ${pubCap()} public</b></div>` : ''}</section>
<div class="seg" role="group" aria-label="Currency">${[['all', 'All'], ['PLS', 'PLS'], ['BRAWL', '$BRAWL']].map(([k, l]) => `<button class="${mktCur === k ? 'on' : ''}" data-act="mkt-cur" data-c="${k}">${l}</button>`).join('')}</div>
${!m.ok ? '<section class="card dark"><b>Reading the market…</b></section>' : items.length ? `<div class="mgrid">${items.map(mktCard).join('')}</div>` : `<p class="card dark" style="margin:0">Nothing for sale${mktCur === 'all' ? '' : ' in ' + (mktCur === 'BRAWL' ? '$BRAWL' : 'PLS')} right now. ${S.wallet ? 'Own a Brawl Fighter? List it under Sell.' : ''}</p>`}
${S.wallet ? '' : '<p class="muted" style="margin:0">Connect a wallet to buy.</p>'}
<p class="muted" style="margin:0">Brawl Fighters are game items, not investments. Prices are set by sellers; check what a fighter holds before you buy.</p>`;
  },

  bf() {
    const id = bfSel, f0 = bfCache[id];
    if (!f0) return '<p class="card" style="margin:0">Loading Brawl Fighter…</p>';
    const owned = myBrawl().find(x => Number(x.tokenId) === id);
    const f = { ...f0, guest: !owned, stakeBonus: stakeTier(stakeAll[id] || 0).bonus }, s = finalStats(f);
    return `<section class="card dark" style="padding:0;border-color:var(--k)">
  <div class="fpic-big">${pic(f)}</div>
  <div style="padding:14px;display:flex;flex-direction:column;gap:6px">
    <div><span class="tag">${f.cls}</span> ${tierChip(id)}</div>
    <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-end"><div><h1 style="font-size:34px;color:var(--y)">Brawl Fighter #${id}</h1><div class="muted">Brawl Fighters · ${stakeAll[id] == null ? 'not minted yet' : 'minted'}${owned ? ' · yours' : ''}</div></div><div style="text-align:right"><div class="big" style="font-size:40px">${s.power}</div><small style="font-weight:800">power</small></div></div>
    ${STATS.map(k => `<div class="stat"><span>${k}</span><span class="bar ${k === 'HP' ? 'r' : ''}"><i style="width:${Math.min(100, s[k] / 80 * 100)}%"></i></span><span style="text-align:right">${s[k]}</span></div>`).join('')}
    <div class="kv" style="margin-top:6px"><span>Signature skill</span><b>${esc(f.skill)}</b></div>
    <p class="muted" style="margin:0">${esc(SKILL_TEXT[f.skill])}</p>
  </div>
</section>
${(() => { if (!mktOn()) return ''; mktLoad(); const x = listingFor(id); return x ? `<section class="card dark" style="display:flex;justify-content:space-between;align-items:center;gap:10px"><span><b>For sale</b><br><span class="big" style="font-size:24px">${priceText(x)}</span></span>${S.wallet && x.seller.toLowerCase() === S.wallet.toLowerCase() ? `<button class="btn alt" data-act="mkt-cancel" data-id="${id}">Cancel</button>` : `<button class="btn y" data-act="mkt-buy" data-id="${id}" ${S.wallet ? '' : 'disabled'}>Buy</button>`}</section>` : ''; })()}
${brawlCard(f)}
<div class="row">${owned ? `<button class="btn" data-act="fighter" data-k="${esc(owned.key)}">Open in your roster</button>` : S.wallet ? `<button class="btn" data-act="go" data-v="brawlnft">Own a Brawl Fighter</button>` : `<button class="btn y" data-act="guest-with" data-id="${id}">Fight with #${id}</button><button class="btn alt" data-act="go" data-v="brawlnft">Own one</button>`}</div>
<div class="row"><button class="btn alt" data-act="bf-open" data-id="${id > 1 ? id - 1 : 369}">‹ #${id > 1 ? id - 1 : 369}</button><button class="btn alt" data-act="bf-open" data-id="${id < 369 ? id + 1 : 1}">#${id < 369 ? id + 1 : 1} ›</button></div>
<p class="muted" style="margin:0">Every copy of Brawl Fighter #${id} has these stats. Its owner's copy adds its level, and only the owner's copy uses stamina.</p>`;
  },

  results() {
    const r = S.last; if (!r) { view = 'home'; return VIEWS.home(); }
    const won = r.won;
    return `
<section class="win" style="background:${won ? 'var(--k)' : '#2a0718'}">${heroBurst()}
  <h1>${won ? 'VICTORY' : 'DEFEAT'}</h1><p>${esc(r.title)} · vs ${esc(r.opp)}</p></section>
<div class="grid3">
  <div class="card"><div class="big" style="font-size:26px;color:var(--r)">${r.vs ? (r.vs.paid?.amt ? (won ? '+' + fmt(r.vs.payout) : '−' + fmt(r.vs.paid.amt)) : '0') : r.points ? '+' + r.points : '0'}</div><b style="font-size:12px">${r.vs ? (r.vs.paid?.amt ? (won ? '$BRAWL' : r.vs.paid.cur === 'PLS' ? 'PLS' : '$BRAWL') : 'No stakes') : r.points ? 'Pod points' : 'No stakes'}</b></div>
  <div class="card"><div class="big" style="font-size:26px">${r.tour ? 'R' + r.round : '+' + r.xp}</div><b style="font-size:12px">${r.tour ? 'of 3' : 'XP each'}</b></div>
  <div class="card"><div class="big" style="font-size:26px">${r.rounds}</div><b style="font-size:12px">Rounds</b></div>
</div>
${r.mvp ? `<section class="card dark"><b style="color:var(--y);font-size:12px">${won ? 'MVP' : 'Best on your side'}</b><div class="big" style="font-size:24px">${esc(r.mvp.name)}</div><div class="muted">${r.mvp.kos} knockouts · ${fmt(r.mvp.dmg)} damage</div></section>` : ''}
${r.levelUps?.length ? `<p class="card" style="margin:0;font-weight:800">Level up: ${r.levelUps.map(esc).join(', ')}</p>` : ''}
<section class="card" style="display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap"><span><b>${won ? 'Show off the win' : 'Call for a rematch'}</b><br><span class="muted" style="font-size:13px">Posts a result card on X, tagging @BrawlonPulse</span></span><button class="btn" data-act="share-x">Share on X</button></section>
<p class="muted" style="margin:0">${won ? 'This win counts for your collections in the Collection Cup.' : ''} ${r.tour ? (FEES.paidLive ? 'XP is added and PLS prizes are paid out when the tournament finishes.' : 'XP is added when the tournament finishes.') : r.online ? `XP is added by the server${r.tour ? '' : ' straight away'}.` + (r.vs?.paid ? ` Winner takes ${B(r.vs.payout)}.` : '') : r.vs ? (r.vs.paid ? `Winner takes ${B(r.vs.payout)}.` : 'Free versus fights earn XP.') : 'Practice fights are just for fun: XP comes from real fights.'}</p>
${guestOn() && !r.tour && !r.online ? `<section class="card dark" style="display:flex;flex-direction:column;gap:8px"><b style="font-size:18px">Ready for real fights?</b><span class="muted">Connect a wallet and every NFT you hold becomes a fighter: Versus against real players, tournaments every 3 hours, levels that stay. Or own a Brawl Fighter: it gets stronger as its $BRAWL stake grows.</span><div class="row"><button class="btn" data-act="connect">Connect wallet</button><button class="btn alt" data-act="go" data-v="brawlnft">Brawl Fighters</button></div></section>` : ''}
<div class="row">${r.tour ? `<button class="btn" data-act="go" data-v="tour">Back to tournament</button>` : r.vs ? `<button class="btn alt" data-act="go" data-v="home">Home</button><button class="btn" data-act="go" data-v="versus">Versus again</button>` : `<button class="btn alt" data-act="go" data-v="home">Home</button><button class="btn" data-act="go" data-v="practice">Practice again</button>`}</div>`;
  },

  tour() {
    const now = Date.now(), tn = tourneyAt(now), online = cloud.signedIn();
    if (online) tourOnlineLoad(tn);
    const mine = online ? (tourOn.entries[tn.start] || []).map(e => ({ ...e, podId: e.pod_id, podName: e.pod_name, online: true })) : ((S.tour[tn.id]?.entries) || []);
    const entered = new Map(mine.filter(e => e.podId).map(e => [e.podId, tierOf(e.tier).name]));
    const tier = curTier(), rc = realCounts(tn), nT = rc[tier.id] || 0, fldT = { total: nT, players: realPlayers(tn)[tier.id] || 0 };
    const head = tn.phase === 'entry' ? ['Entries open', 'Entries close in', tn.entryEnds]
      : tn.phase === 'play' ? [`Round ${tn.roundsOpen} of 3`, tn.roundsOpen < 3 ? `Round ${tn.roundsOpen + 1} in` : 'Results in', tn.roundsOpen < 3 ? tn.roundAt(tn.roundsOpen) : tn.playEnds]
      : ['Finished', 'Next tournament opens in', tn.nextStart];
    return `
<section class="win" style="text-align:left;padding:18px 16px">
  <span class="tag">${head[0]}</span>
  <h1 style="font-size:36px;margin-top:6px">Tournament · ${clock(tn.start)}</h1>
  <p>${head[1]} <span class="cd" data-to="${head[2]}">${left(head[2])}</span></p>
</section>
<section class="card" style="display:flex;flex-direction:column;gap:8px">
  ${FEES.paidLive ? `<div class="seg" role="group" aria-label="Tier">${shownTiers().map(t => `<button class="${t.id === tier.id ? 'on' : ''}" data-act="tier" data-t="${t.id}">${t.name}<br><span style="font-weight:600;font-size:12px">${amtOf(t) ? kMoney(amtOf(t), t.cur) : 'No prizes'}</span></button>`).join('')}</div>
  ${payToggle()}
  <p class="muted" style="margin:0">${amtOf(tier) ? `${tier.name}: <b>${priceOf(tier)}</b> a pod (+${Math.round(FEES.extraPod * 100)}% for each extra pod). Every fight is its own pot: beat another player's pod and you take <b>${money(stakeOf(tier) * 2, tier.cur)}</b>. Every fight is against another player's pod. If a pod can't be paired (an odd number of pods, or one wallet holding most of them), the last pod entered sits out and gets its full entry back.` : 'Free entry: no prizes, just XP, levels and Collection Cup wins.'}</p>` : `<p style="margin:0"><b>Free entry</b> for now. Every pod plays in one table, 3 rounds, against other players' pods on similar points. If the pods can't all be paired, the last pod entered sits out that tournament. No prizes yet: you play for XP, levels and Collection Cup wins.</p>`}
</section>
<div class="grid3">
  <div class="card"><div class="big" style="font-size:26px">${fmt(fldT.total)}</div><b style="font-size:12px">${FEES.paidLive ? tier.name + ' pods' : 'Pods'}${tn.phase === 'entry' ? ' so far' : ''}</b></div>
  <div class="card"><div class="big" style="font-size:26px">${fmt(fldT.players)}</div><b style="font-size:12px">Player${fldT.players === 1 ? '' : 's'}</b></div>
  ${FEES.paidLive && amtOf(tier) ? `<div class="card"><div class="big" style="font-size:22px">${fmt(Math.round(stakeOf(tier) * 2))}</div><b style="font-size:12px">${isB(tier) ? 'BRAWL' : 'PLS'} per fight won</b></div>` : `<div class="card"><div class="big" style="font-size:26px">3</div><b style="font-size:12px">Rounds each</b></div>`}
</div>
${online ? podsCard(tn, entered) : signInCard('Tournaments')}
${online ? claimCard(tn) : ''}
${burnCard()}
${mine.length ? `<section class="sec"><h2>Your entries (${mine.length})</h2><div class="list" style="gap:12px">${mine.map((e, i) => online ? entryCardOnline(tn, e) : entryCard(tn, e, i, mine.length)).join('')}</div></section>` : tn.phase === 'entry' ? '' : `<p class="card" style="margin:0">You're not in this tournament. ${tn.phase === 'play' ? 'Entries for the next one open' : 'The next one opens'} at ${clock(tn.nextStart)}.</p>`}
<section class="card"><h2 style="font-size:20px">Today (your time)</h2>${today(now).map(t => {
  const st = t.id < tn.id ? 'Done' : t.id === tn.id ? (tn.phase === 'entry' ? 'Entries open' : tn.phase === 'play' ? 'Playing' : 'Cooldown') : 'Upcoming';
  const n = S.tour[t.id]?.entries?.length || 0;
  return `<div class="kv"><span><b>${clock(t.start)}</b> · entries ${clock(t.start)}–${clock(t.entryEnds)}, play to ${clock(t.playEnds)}${n ? ` · you: ${n}` : ''}</span><b style="${t.id === tn.id ? 'color:var(--r)' : ''}">${st}</b></div>`; }).join('')}</section>
${online ? tourHistOnline(tn) : ''}${!online && S.tourHist.length ? `<section class="card"><h2 style="font-size:20px">Your results</h2>${S.tourHist.slice(0, 8).map(h => `<div class="kv"><span>${esc(h.when)} · ${esc(h.team)}</span><b>${h.refund ? 'Refunded' : ['1st', '2nd', '3rd', '4th'][h.place] + ' · +' + fmt(h.payout)}</b></div>`).join('')}</section>` : ''}
<section class="card" data-explain><h2 style="font-size:20px">How it works</h2>
<div class="kv"><span>Every 3 hours: 1 hour to enter, 1 hour of play (a round every 20 minutes), then 1 hour cooldown.</span></div>
<div class="kv"><span>A pod is 3 of your NFTs. Build as many pods as you have NFTs for (10 NFTs = 3 pods), then enter each pod yourself${FEES.paidLive ? ` in one tier: ${FEES.tiers.map(t => `${t.name} ${priceOf(t)}`).join(', ')}. Paid entries go from your wallet into the Brawl escrow contract` : '. Entry is free for now'}.</span></div>
<div class="kv"><span>Every pod entered plays in one table, however many there are. Each round pairs pods on similar points, never two pods from the same wallet and never the same two pods twice: 3 points for a win, 1 for a loss. After 3 rounds the table is ranked by points, then wins, then power.</span></div>
${FEES.paidLive ? `<div class="kv"><span>Paid tiers: each pod's entry is split into 3 equal stakes, one per round, after the ${Math.round(FEES.split.treasury * 100)}% treasury share, so ${Math.round(FEES.split.stakes * 100)}% goes to winners. The winner of each fight takes both pods' stakes. A pod that sits out (no opponent) gets its full entry back. A second pod costs ${Math.round(FEES.extraPod * 100)}% more, a third ${Math.round(FEES.extraPod * 200)}% more, and so on. The escrow contract pays out after the hour of play; if it hasn't within 24 hours, every player can take their entry back.</span></div>` : '<div class="kv"><span>After launch, paid tiers split each pot: 75% prizes in $BRAWL, 10% burned, 15% treasury.</span></div>'}</section>
<p class="muted" style="margin:0">${online ? 'Online: real players only. Round 1 pairs the stronger half of the pods with the weaker half; rounds 2 and 3 pair pods on similar points. Pods are paired in twos and never with your own pods, so if they can\'t all be paired, ' + (FEES.paidLive ? 'on paid tiers the last pod entered sits out with a full refund, and ' : '') + 'on the free tier the extra pod meets a Brawl House pod instead.' : 'Offline: rivals are Brawl House pods. Connect a wallet and sign in to play real players.'}</p>`;
  },

  practice() {
    const all = fighters();
    if (!vsPick) vsPick = bestPicks(vsSize);
    vsPick = vsPick.filter(k => S.fighters[k]);
    const sel = vsPick.map(k => S.fighters[k]).filter(Boolean), ready = sel.length === vsSize;
    const g = guestOn();
    return `<section class="win" style="text-align:left;padding:18px 16px"><span class="tag">${g ? 'Guest · no wallet' : 'Practice'}</span><h1 style="font-size:40px;margin-top:6px">Fight the Brawl House</h1><p>${g ? 'You\'re playing with Brawl Fighters, the game\'s own NFTs. Pick who fights, then watch the battle. Every pick shows on that fighter\'s record.' : 'Free and just for fun, against Brawl Fighters, the game\'s own NFTs. Pick who fights: any NFTs from your wallet, but never two copies of the same NFT.'}</p></section>
${g ? `<section class="card" style="display:flex;flex-direction:column;gap:8px"><div class="row"><button class="btn alt" data-act="guest-shuffle">New fighters</button><button class="btn" data-act="connect">Connect wallet</button></div>
<form data-form="guest-add" class="row"><input class="addr" name="n" inputmode="numeric" placeholder="Fighter # (1-369)" aria-label="Brawl Fighter number"><button class="btn alt" type="submit">Add</button></form></section>` : ''}
<section class="card" style="display:flex;flex-direction:column;gap:10px">
  <div class="seg" role="group" aria-label="Fight size">${[1, 2, 3].map(n => `<button class="${vsSize === n ? 'on' : ''}" data-act="vs-size" data-n="${n}" ${all.length < n ? 'disabled' : ''}>${n}v${n}</button>`).join('')}</div>
  <div class="grid3">${Array.from({ length: vsSize }, (_, i) => sel[i] ? `<button class="mini" data-act="vs-pick" data-k="${esc(sel[i].key)}">${pic(sel[i])}<b>${esc(sel[i].name)}</b><span>Tap to remove</span></button>` : '<div class="empty">Pick below</div>').join('')}</div>
  <div class="kv"><span>Team power</span><b>${teamPower(sel)}</b></div>
  <button class="btn y" data-act="quick" ${ready ? '' : 'disabled'}>${ready ? 'Fight the Brawl House' : `Pick ${vsSize - sel.length} more`}</button>
</section>
<section class="sec"><h2>${g ? 'Brawl Fighters' : 'Your NFTs'}</h2><div class="list">${all.map(withStats).sort((a, b) => b.s.power - a.s.power).map(({ f, s }) => { const on = vsPick.includes(f.key), cp = !on && copyIn(vsPick, f), bid = FT.brawlId(f);
  return `<button class="item ${on ? 'on' : ''}" data-act="vs-pick" data-k="${esc(f.key)}" ${cp ? 'style="opacity:.45"' : ''}>${pic(f)}<span><span class="nm">${esc(f.name)}</span><br><span style="font-size:12px;font-weight:600">${esc(f.collection)}</span><br><span class="tag">${f.cls}</span> ${bid ? tierChip(bid) + ' ' : ''}<span style="font-size:12px;font-weight:800">${on ? 'Picked' : cp ? 'Copy already picked' : f.guest ? esc(f.skill) : 'Lv ' + f.level}</span></span><span class="pw">${s.power}</span></button>`; }).join('') || '<p class="muted">Register NFTs in Roster first.</p>'}</div></section>`;
  },

  versus() {
    if (cloud.signedIn()) return versusOnline();
    return `<section class="win" style="text-align:left;padding:18px 16px"><span class="tag">Versus</span><h1 style="font-size:40px;margin-top:6px">Find a rival</h1><p>1v1, 2v2 or 3v3 against real players.</p></section>${signInCard('Versus fights')}`;
  },
  pod() {
    if (!podEdit) { view = 'tour'; return VIEWS.tour(); }
    const sel = podEdit.keys.map(k => S.fighters[k]).filter(Boolean), name = S.pods.find(p => p.id === podEdit.id)?.name || podName();
    return `<section class="card"><h1 style="font-size:32px">${esc(name)}</h1>
<p class="muted" style="margin:4px 0 10px">Pick ${POD} different NFTs. Each NFT can be in one pod only, and copies of the same NFT on other contracts count as the same NFT.</p>
<div class="grid3">${[0, 1, 2].map(i => sel[i] ? `<button class="mini" data-act="pod-toggle" data-k="${esc(sel[i].key)}">${pic(sel[i])}<b>${esc(sel[i].name)}</b><span>Tap to remove</span></button>` : '<div class="empty">Empty</div>').join('')}</div>
<div class="kv" style="margin-top:6px"><span>Pod power</span><b>${teamPower(sel)}</b></div>
<div class="row" style="margin-top:6px"><button class="btn alt" data-act="pod-cancel">Cancel</button><button class="btn" data-act="pod-save" ${sel.length === POD ? '' : 'disabled'}>Save pod</button></div></section>
<section class="sec"><h2>Your NFTs</h2><div class="list">${fighters().map(f => { const on = podEdit.keys.includes(f.key), mine = podOf(f.key), cpod = !on && podOfCopy(f, podEdit.id), other = (mine && mine.id !== podEdit.id ? mine : null) || cpod || null, inPod = !on && copyIn(podEdit.keys, f), taken = !!other || !!inPod, { s } = withStats(f);
  return `<button class="item ${on ? 'on' : ''}" data-act="pod-toggle" data-k="${esc(f.key)}" ${taken ? 'disabled style="opacity:.45"' : ''}>${pic(f)}<span><span class="nm">${esc(f.name)}</span><br><span style="font-size:12px;font-weight:600">${esc(f.collection)}</span><br><span class="tag">${f.cls}</span> <span style="font-size:12px;font-weight:800">${other ? (mine && mine.id === other.id ? 'In ' : 'Copy in ') + esc(other.name) : inPod ? 'Copy already picked' : on ? 'Picked' : 'Lv ' + f.level}</span></span><span class="pw">${s.power}</span></button>`; }).join('')}</div></section>`;
  },

  leaders() {
    const modeSeg = `<div class="seg" role="group" aria-label="Board">${[['worth', '💰 Richest'], ['fights', '⚔️ Fighters']].map(([k, l]) => `<button class="${board.mode === k ? 'on' : ''}" data-act="board-mode" data-k="${k}">${l}</button>`).join('')}</div>`;
    if (board.mode === 'worth') return worthBoard(modeSeg);
    boardLoad(); awardsLoad();
    const sz = seasonInfo(), past = [...new Set((awards.rows || []).map(a => a.season))].slice(0, 6);
    const rows = board.rows[board.period], me = (S.wallet || '').toLowerCase();
    const top = (rows || []).filter(r => r.rank <= 50), mine = (rows || []).find(r => r.wallet.toLowerCase() === me);
    const row = r => { const isMe = r.wallet.toLowerCase() === me, rate = r.fights ? Math.round(r.wins / r.fights * 100) : 0;
      return `<div class="tr lb ${isMe ? 'me' : ''}"><b>${r.rank}</b><span><a href="${esc(CONFIG.info.owner.replace('{address}', r.wallet))}" target="_blank" rel="noopener" title="See their NFTs on ${esc(CONFIG.info.name)}">${playerName(r)}</a> ${badgeChips(r.wallet)}${holderBadge(r.wallet)}${stakerBadge(r.wallet)}${isMe ? ' <span class="tag">You</span>' : ''}<br><span class="muted" style="font-size:12px">${fmt(r.fights)} fights · ${rate}% won${r.wins_vs_players ? ` · ${fmt(r.wins_vs_players)} vs players` : ''} · ${fmt(r.pods)} pod${Number(r.pods) === 1 ? '' : 's'}</span></span><span class="n">${fmt(r.wins)}</span><span class="n">${fmt(r.points)}</span>${FEES.paidLive ? `<span class="n">${fmt(Math.round(Number(r.pls_won)))}</span>` : ''}</div>`; };
    return `
<section class="win" style="text-align:left;padding:20px 16px">
  <h1 style="font-size:40px">Leaders</h1>
  <p>Fighters: players ranked by fight wins in tournaments and Versus${FEES.paidLive ? ', then PLS won' : ''}. <a href="stats" target="_blank" rel="noopener">See the open stats</a></p>
</section>
${modeSeg}
<section class="card season-card"><span><span class="tag">${esc(sz.name)}</span><br><b style="font-size:22px">${esc(sz.month)}</b><br><span class="muted">${sz.daysLeft} day${sz.daysLeft === 1 ? '' : 's'} left · the top 10 earn a season badge that stays on their name for good</span></span><span class="season-prize">🏆<small>Season prizes join when $BRAWL launches</small></span></section>
<div class="seg" role="group" aria-label="Period">${[['season', sz.n >= 1 ? sz.name : 'This month'], ['week', 'This week'], ['all', 'All time']].map(([k, l]) => `<button class="${board.period === k ? 'on' : ''}" data-act="board-period" data-k="${k}">${l}</button>`).join('')}</div>
${!cloud.enabled() ? '<section class="card dark"><b>The leaderboard needs the online game.</b></section>'
  : board.err ? `<section class="card dark"><b>Couldn't load the leaderboard.</b><p class="muted" style="margin:4px 0 0">${esc(board.err)}</p></section>`
  : !rows ? '<section class="card dark"><b>Loading the leaderboard…</b></section>'
  : !top.length ? `<section class="card dark"><b>No fights yet ${board.period === 'week' ? 'this week' : board.period === 'season' ? 'this season' : ''}</b><p class="muted" style="margin:4px 0 0">Enter a tournament or post a Versus fight to get on the board.</p></section>`
  : `<div class="table lbt ${FEES.paidLive ? 'paid' : ''}"><div class="tr lb head"><span>#</span><span>Player</span><span class="n">Wins</span><span class="n">Points</span>${FEES.paidLive ? '<span class="n">PLS won</span>' : ''}</div>
${top.map(row).join('')}
${mine && mine.rank > 50 ? `<div class="tr lb gap"><span></span><span class="muted">…</span></div>${row(mine)}` : ''}</div>`}
${S.wallet && rows && !mine ? '<p class="muted" style="margin:0">You\'re not on the board yet: win a fight in a tournament or Versus.</p>' : ''}
${!S.wallet ? '<p class="muted" style="margin:0">Connect your wallet to see where you rank.</p>' : ''}
${past.length ? `<section class="sec"><h2>Past seasons</h2><div class="list">${past.map(id => { const top = awards.rows.filter(a => a.season === id).slice(0, 3); return `<div class="item" style="grid-template-columns:minmax(0,1fr)"><span><span class="nm">${esc(seasonName(id).label)} · ${esc(seasonName(id).month)}</span><br><span style="font-size:13px;font-weight:700">${top.map(a => `${medal(a.place)} ${playerName(a)} (${fmt(a.wins)} wins)`).join(' &nbsp; ')}</span></span></div>`; }).join('')}</div></section>` : ''}
<section class="card" data-explain><h2 style="font-size:20px">How it's ranked</h2>
<div class="kv"><span>Wins counts every fight your pods win, once the fight has been shown.</span></div>
<div class="kv"><span>Points are tournament points: 3 for a win, 1 for a loss.</span></div>
${FEES.paidLive ? '<div class="kv"><span>PLS won is paid-tier winnings from finished tournaments.</span></div>' : ''}
<div class="kv"><span>Ties go to more PLS won, then more points, then the better win rate.</span></div>
<div class="kv"><span>Seasons run for one calendar month (UTC). When a season ends, its top 10 get a badge: 🥇 🥈 🥉 for the top 3, 🏅 for 4th to 10th.</span></div>
<div class="kv"><span>Tap a player to see their NFTs on ${esc(CONFIG.info.name)}. "This week" starts on Monday (UTC).</span></div></section>`;
  },
  cup() {
    // Real wins from every signed-in player this week, grouped by collection.
    cupLiveCard();
    const by = {};
    (cloudLive.cup || []).forEach(n => { const c = by[n.contract] || (by[n.contract] = { name: n.collection || 'Unknown collection', contract: n.contract, wins: 0, buyers: S.forms[n.contract]?.recentBuyers ?? 0, nfts: [], me: false, yours: 0 });
      const mine = !!S.fighters[n.nft_key]; c.wins += n.wins; if (mine) { c.me = true; c.yours += n.wins; }
      c.nfts.push({ key: n.nft_key, contract: n.contract, tokenId: n.token_id, name: n.name || '#' + n.token_id, image: n.image, images: n.image ? [n.image] : [], wins: n.wins, power: n.power, cls: S.fighters[n.nft_key]?.cls || '', mine }); });
    const rows = Object.values(by).sort((a, b) => b.wins - a.wins);
    return `
<section class="win" style="text-align:left;padding:20px 16px">
  <h1 style="font-size:40px">Collection Cup</h1>
  <p>Week ${esc(S.cup.week.split('-W')[1])} · every win by an NFT fighter counts for its collection</p>
</section>
${rows.length ? '<p class="muted" style="margin:0">Real wins from all players this week. Tap a collection to see its NFTs ranked by Cup points, and where to buy them.</p>' : `<section class="card dark"><b>No wins yet this week</b><p class="muted" style="margin:4px 0 0">Every real Versus or tournament win counts for its collection. ${cloud.signedIn() ? 'Win a fight to put yours on the board.' : 'Connect your wallet and sign in to compete.'}</p></section>`}
<div class="table"><div class="tr head"><span>#</span><span>Collection</span><span class="n">Wins</span><span class="n">Buyers</span></div>
${rows.slice(0, 12).map((r, k) => {
  const list = r.nfts.map(n => ({ ...n, power: n.power || (S.fighters[n.key] ? withStats(S.fighters[n.key]).s.power : 0) })).sort((a, b) => cupScore(b) - cupScore(a) || b.wins - a.wins).slice(0, 10);
  const colLink = realNFT(r.contract) ? CONFIG.markets.map(m => `<a class="chip" href="${esc(m.collection.replace('{contract}', r.contract))}" target="_blank" rel="noopener">Collection on ${esc(m.name)}</a>`).join('') : '';
  return `<details class="cupc ${r.me ? 'me' : ''}"><summary class="tr ${r.me ? 'me' : ''}"><b>${k + 1}</b><span><b>${esc(r.name)}</b>${r.me ? `<br><span style="font-size:12px">Your collection · ${r.yours} of these wins are yours</span>` : ''}</span><span class="n">${fmt(r.wins)}</span><span class="n">${r.buyers}</span></summary>
  <div class="nftrank">${colLink ? `<div class="links" style="margin-bottom:4px">${colLink}</div>` : ''}
  ${list.length ? list.map((n, i) => `<div class="nr"><b class="rk">${i + 1}</b>${pic(n)}<span><b>${esc(n.name)}</b><br><span class="muted"><b style="color:var(--y)">${fmt(cupScore(n))} pts</b> · ${n.wins} wins · power ${n.power || '–'} · ${n.cls}${n.mine ? ' · yours' : ''}</span>${buyLinks(n) || `<br><span class="muted">Not for sale</span>`}</span></div>`).join('') : '<p class="muted" style="margin:0">No wins recorded for single NFTs yet.</p>'}
  </div></details>`; }).join('')}</div>
<section class="card" data-explain><h2 style="font-size:20px">How prizes work</h2>
<div class="kv"><span>Every win by an NFT fighter counts for its collection.</span></div>
<div class="kv"><span>The Cup ranks collections by their NFTs' wins each week${FEES.paidLive ? '. Any Cup prize comes from the treasury share of paid pots' : ''}.</span></div>
<div class="kv"><span>NFTs inside a collection are ranked by Cup points: ${CONFIG.cup.perWin} per win plus power ÷ ${CONFIG.cup.powerDiv}.</span></div>
<div class="kv"><span>Buyers is unique buyers this week from real sales. It shows revival but doesn't change fighter strength.</span></div></section>
<p class="muted" style="margin:0">Check and buy links open PulseMarket, Mintra or PulseScan: Brawl doesn't sell NFTs or take a cut.</p>`;
  }
};

function powerCard(f, pp, col) {
  if (f.demo) return '';
  if (!pp) return `<section class="card"><h2 style="font-size:22px">Power bonus</h2><p style="margin:0">This fighter still uses the old formula. Tap <b>Refresh power data</b> on the Roster to switch it to Brawl Power v2.</p></section>`;
  const yr = col.launchedAt ? new Date(col.launchedAt).getUTCFullYear() : null;
  const age = f.p2.mintedAt ? Math.round((Date.now() - f.p2.mintedAt) / 864e5) : null;
  const why = {
    Rarity: f.p2.rank && col.supply ? `Rarity rank about #${fmt(f.p2.rank)} of ${fmt(col.supply)} (rarer than ${Math.round((f.p2.rarityPct || 0) * 100)}%), by OpenRarity` : f.p2.rarityPct !== null ? `Rarer than ${Math.round(f.p2.rarityPct * 100)}% of the collection, by OpenRarity` : 'No traits to compare',
    Genesis: Number(f.tokenId) <= (col.supply || 0) * CONFIG.power.genesisShare ? `#${f.tokenId}: one of the first ${Math.round(CONFIG.power.genesisShare * 100)}% minted` : `Only the first ${Math.round(CONFIG.power.genesisShare * 100)}% of token numbers get this`,
    Veteran: age !== null ? `Minted ${fmt(age)} days ago (full bonus at 2 years)` : 'Mint date not available',
    OG: yr ? `Collection launched in ${yr}` : 'Launch date not available',
    Scarcity: col.supply ? `${fmt(col.supply)} NFTs in the collection` : 'Supply not available',
    Community: col.holders ? `${fmt(col.holders)} holders${col.whale ? ` · −${col.whale}% because one wallet holds ${Math.round(col.topShare * 100)}%` : ''}` : 'Holder count not available'
  };
  return `<section class="card"><h2 style="font-size:22px">Power bonus <span style="color:var(--y)">+${pp.total}%</span></h2>
${pp.parts.map(([n, v, max]) => `<div class="kv"><span><b>${n}</b> <span class="muted">up to ${max}%</span><br><span class="muted">${esc(why[n])}</span></span><b style="color:${v > 0 ? 'var(--y)' : 'inherit'}">+${v}%</b></div>`).join('')}
<p class="muted" style="margin:6px 0 0">The bonus lifts every stat. It is capped at ${CONFIG.power.cap}%${pp.raw > pp.total ? ` (this NFT adds up to ${pp.raw}%)` : ''}. No recent sales needed. Collection numbers updated ${col.at ? new Date(col.at).toLocaleDateString() : '–'}.</p></section>`;
}

function walletCard() {
  return `<section class="card"><h2 style="font-size:22px">Bring your NFTs</h2>
<p style="margin:4px 0 10px">Every fight needs a PulseChain NFT. Connect a wallet to turn yours into fighters. Brawl only reads your NFTs: it never asks to move them.</p>
<div class="row"><button class="btn" data-act="connect">Connect wallet</button></div>
<p class="muted" style="margin:6px 0 0">${CONFIG.walletConnectProjectId ? 'Works with phone wallets (Internet Money, MetaMask, Trust, Rabby and more) and browser wallets.' : 'Uses your browser wallet.'}</p>
<p class="muted" style="margin:10px 0 6px">No wallet here? Paste an address to look around.</p>
<form data-form="addr" class="row"><input class="addr" id="addr" placeholder="0x…" autocomplete="off" spellcheck="false" aria-label="Wallet address"><button class="btn alt" type="submit">Use address</button></form>

</section>`;
}

// Home banner: a wall of the player's own NFT pictures with two of them facing
// off in front. Falls back to the drawn poster until a wallet has 2+ NFTs to show.
const inHero = f => !f.demo && !(S.heroShow || []).includes(f.key) ? !((S.heroHide || []).includes(f.key) || CONFIG.heroHideCollections.some(c => c.toLowerCase() === String(f.collection).toLowerCase())) : !f.demo;
function heroArt() {
  // Challenger: the player's strongest NFT that isn't a Brawl Fighter (else their best Brawl Fighter, else a showcase NFT).
  startArena();
  const mine = fighters().filter(inHero).map(withStats).sort((x, y) => y.s.power - x.s.power).map(x => x.f);
  const f = mine.find(x => !isBrawlNft(x.contract)) || mine[0] || Object.values(S.stash || {}).flatMap(st => Object.values(st.fighters || {})).filter(inHero)[0] || showcaseList[0];
  return arenaBanner(f ? { html: pic(f), name: f.name } : null);
}
let showcaseList = [];
function collageHTML(list, a, b) {
  const wall = Array.from({ length: 24 }, (_, i) => list[(i * 7) % list.length]);
  const face = (f, side) => `<div class="face ${side}"><div class="fpic">${pic(f)}</div><span class="fname">${esc(f.name)}</span></div>`;
  return `<div class="collage" aria-hidden="true">
<div class="wall">${wall.map(f => `<div class="tile">${pic(f)}</div>`).join('')}</div>
<div class="shade"></div>
<svg class="burst" viewBox="0 0 200 200" aria-hidden="true">${(() => { const st = (r1, r2, n) => Array.from({ length: n * 2 }, (_, i) => { const t = i / (n * 2) * Math.PI * 2, r = i % 2 ? r2 : r1; return `${(100 + r * Math.cos(t)).toFixed(1)},${(100 + r * Math.sin(t)).toFixed(1)}`; }).join(' '); return `<polygon points="${st(96, 50, 12)}" fill="#f40b74"/><polygon points="${st(66, 34, 10)}" fill="#00def9"/>`; })()}<text x="100" y="112" text-anchor="middle" font-family="Anton, Impact, sans-serif" font-size="40" fill="#fff" stroke="#07060c" stroke-width="6" paint-order="stroke" transform="rotate(-8 100 100)">VS</text></svg>
${face(a, 'l')}${face(b, 'r')}
</div>`;
}
const heroBurst = () => `<svg viewBox="0 0 400 200" preserveAspectRatio="xMidYMid slice" style="position:absolute;inset:0;width:100%;height:100%" aria-hidden="true"><defs><linearGradient id="bg2" x1="0" x2="1"><stop offset="0" stop-color="#0198ff"/><stop offset=".5" stop-color="#ac0ded"/><stop offset="1" stop-color="#f40b74"/></linearGradient></defs><g fill="url(#bg2)" opacity=".35">${Array.from({ length: 10 }, (_, i) => { const a = i / 10 * Math.PI * 2, b = a + 0.25; return `<path d="M200 100 L${200 + 400 * Math.cos(a)} ${100 + 400 * Math.sin(a)} L${200 + 400 * Math.cos(b)} ${100 + 400 * Math.sin(b)}Z"/>`; }).join('')}</g></svg>`;

// ---------- Collection Cup ----------
// ---------- seasons (one per UTC month; Season 1 = January 2027) ----------
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function seasonInfo(t = Date.now()) {
  const d = new Date(t), y = d.getUTCFullYear(), m = d.getUTCMonth();
  const end = Date.UTC(y, m + 1, 1), n = (y - 2027) * 12 + m + 1;
  return { id: `${y}-${String(m + 1).padStart(2, '0')}`, n, name: n >= 1 ? `Season ${n}` : 'Pre-season', month: `${MONTHS[m]} ${y}`, end, daysLeft: Math.max(0, Math.ceil((end - t) / 864e5)) };
}
const seasonName = id => { const [y, m] = id.split('-').map(Number), n = (y - 2027) * 12 + m; return { n, label: n >= 1 ? `Season ${n}` : 'Pre-season', month: `${MONTHS[m - 1]} ${y}` }; };
const awards = { rows: null, at: 0 };
function awardsLoad() {
  if (!cloud.enabled() || Date.now() - awards.at < 300e3) return;
  awards.at = Date.now();
  cloud.seasonAwards().then(r => { awards.rows = r || []; if (!live && (view === 'leaders' || view === 'home')) render(); }).catch(() => {});
}
const medal = p => p === 1 ? '🥇' : p === 2 ? '🥈' : p === 3 ? '🥉' : '🏅';
function badgesOf(wallet) { const w = String(wallet || '').toLowerCase(); return (awards.rows || []).filter(a => a.wallet.toLowerCase() === w); }
const badgeChips = (wallet, max = 3) => badgesOf(wallet).slice(0, max).map(a => `<span class="sbadge" title="${esc(seasonName(a.season).label)} (${esc(seasonName(a.season).month)}): #${a.place}">${medal(a.place)} S${seasonName(a.season).n}</span>`).join('');

// ---------- player leaderboard ----------
const board = { mode: 'worth', period: 'season', rows: {}, at: {}, err: '' };
const weekStart = () => { const d = new Date(); const day = (d.getUTCDay() + 6) % 7; return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day); };
function boardLoad() {
  if (!cloud.enabled()) return;
  const k = board.period;
  if (Date.now() - (board.at[k] || 0) < 60e3) return;
  board.at[k] = Date.now();
  (k === 'season' ? cloud.seasonBoard(seasonInfo().id, 50, S.wallet || null) : cloud.playerBoard(k === 'week' ? weekStart() : Date.UTC(2026, 0, 1), 50, S.wallet || null))
    .then(r => { const ch = JSON.stringify(r) !== JSON.stringify(board.rows[k]); board.rows[k] = r || []; board.err = ''; if (ch && view === 'leaders' && !live) render(); })
    .catch(e => { board.err = e.message; if (view === 'leaders' && !live) render(); });
}
const playerName = r => r.name ? esc(r.name) : esc(r.wallet.slice(0, 6) + '…' + r.wallet.slice(-4));

// ---------- Richest board: every connected wallet, by what it holds ----------
const pls = v => v >= 1e9 ? (v / 1e9).toFixed(2) + 'B' : v >= 1e6 ? (v / 1e6).toFixed(v >= 1e7 ? 1 : 2) + 'M' : v >= 1e3 ? Math.round(v / 1e3) + 'K' : String(Math.round(v));
function worthBoard(modeSeg) {
  if (cloud.enabled()) WORTH.load({ call: call_, rpc: readRpc, me: S.wallet, onStep: () => { if (view === 'leaders' && board.mode === 'worth' && !live) render(); } });
  const W = WORTH.W, rows = WORTH.ranked(), me = (S.wallet || '').toLowerCase(), mine = rows.find(r => r.wallet === me), top = rows.slice(0, 100);
  const parts = r => [r.pls >= 1 && `${pls(r.pls)} PLS`, r.brawl >= 1 && `${pls(r.brawl)} BRAWL`, r.staked >= 1 && `${pls(r.staked)} staked`,
    (r.poolPls >= 1 || r.poolRw >= 1) && `pool ${pls(r.poolPls + r.poolRw * W.price)} PLS`, r.fighters?.length && `${r.fighters.length} Brawl Fighter${r.fighters.length > 1 ? 's' : ''} (${pls(r.fightersBrawl)} BRAWL inside)`,
    r.nfts != null && r.nfts > 0 && `${fmt(r.nfts)}${r.nftsMore ? '+' : ''} NFT${r.nfts === 1 ? '' : 's'}`].filter(Boolean).join(' · ');
  const row = r => { const isMe = r.wallet === me;
    return `<div class="tr lb worth ${isMe ? 'me' : ''}"><b>${r.rank}</b><span><a href="${esc(CONFIG.info.owner.replace('{address}', r.wallet))}" target="_blank" rel="noopener" title="See their NFTs on ${esc(CONFIG.info.name)}">${playerName(r)}</a>${r.signed ? ' <span class="sbadge" title="Signed in to Brawl with this wallet">✓</span>' : ''} ${badgeChips(r.wallet)}${holderBadge(r.wallet)}${stakerBadge(r.wallet)}${isMe ? ' <span class="tag">You</span>' : ''}<br><span class="muted" style="font-size:12px">${parts(r) || 'Counting…'}</span></span><span class="n">${pls(r.worth)}</span></div>`; };
  return `
<section class="win" style="text-align:left;padding:20px 16px">
  <h1 style="font-size:40px">Leaders</h1>
  <p>Richest: every wallet that has connected to Brawl, ranked by what it holds on PulseChain, in PLS. <a href="stats" target="_blank" rel="noopener">See the open stats</a></p>
</section>
${modeSeg}
${!cloud.enabled() ? '<section class="card dark"><b>The board needs the online game.</b></section>'
  : W.err && !rows.length ? `<section class="card dark"><b>Couldn't count the wallets.</b><p class="muted" style="margin:4px 0 0">${esc(W.err)} Trying again shortly.</p></section>`
  : !W.list ? '<section class="card dark"><b>Loading the wallets…</b></section>'
  : `${W.busy && W.done < W.total ? `<p class="muted" style="margin:0"><span class="pulse-dot"></span> Reading PulseChain: ${W.done} of ${W.total} wallets…</p>` : ''}
${!rows.length ? '<section class="card dark"><b>Nothing counted yet.</b></section>' : `<div class="table lbt worth"><div class="tr lb worth head"><span>#</span><span>Wallet</span><span class="n">Worth (PLS)</span></div>
${top.map(row).join('')}
${mine && mine.rank > 100 ? `<div class="tr lb worth gap"><span></span><span class="muted">…</span></div>${row(mine)}` : ''}</div>`}`}
${!S.wallet ? '<p class="muted" style="margin:0">Connect your wallet to join the board.</p>' : ''}
<section class="card" data-explain><h2 style="font-size:20px">How worth is counted</h2>
<div class="kv"><span>PLS in the wallet, plus $BRAWL in the wallet, staked $BRAWL and unclaimed staking rewards.</span></div>
<div class="kv"><span>Pool liquidity, loose or locked in the Brawl pools, at its share of the PulseX pool, plus unclaimed pool rewards.</span></div>
<div class="kv"><span>Brawl Fighters: the $BRAWL locked inside each one plus its unclaimed Fighter Rewards.</span></div>
<div class="kv"><span>$BRAWL is priced from the PulseX pool${W.price ? ` (now ${W.price < 0.01 ? W.price.toPrecision(2) : W.price.toFixed(4)} PLS per BRAWL)` : ''}. Other NFTs are counted from PulseScan but not priced.</span></div>
<div class="kv"><span>✓ means the wallet signed in to Brawl. Project contracts and the treasury are left out. Numbers refresh every 5 minutes.</span></div></section>`;
}

function cupLiveCard() {
  if (!cloud.enabled()) return '';
  if (Date.now() - cloudLive.cupAt > 60e3) { cloudLive.cupAt = Date.now(); cloud.cupTop(S.cup.week, 300).then(r => { const ch = JSON.stringify(r) !== JSON.stringify(cloudLive.cup); cloudLive.cup = r || []; if (ch && view === 'cup' && !live) render(); }).catch(() => {}); }
  const rows = cloudLive.cup;
  if (!rows.length) return `<section class="card dark"><b>Live leaderboard</b><p class="muted" style="margin:4px 0 0">No real wins yet this week. Sign in with your wallet and win a fight to put your collection on the board.</p></section>`;
  return `<section class="card dark"><b>Live leaderboard: all players this week</b>
<div class="list" style="margin-top:8px">${rows.slice(0, 10).map((n, i) => `<div class="item" style="grid-template-columns:auto minmax(0,1fr) auto"><span class="big" style="font-size:22px">${i + 1}</span><span><span class="nm">${esc(n.name || '#' + n.token_id)}</span><br><span style="font-size:12px;font-weight:600">${esc(n.collection || '')}</span>${buyLinks({ contract: n.contract, tokenId: n.token_id })}</span><span class="pw">${n.wins}<small style="display:block;font-size:11px">wins</small></span></div>`).join('')}</div></section>`;
}
function cupWin(f) {
  const c = S.cup.collections[f.contract] || (S.cup.collections[f.contract] = { name: f.collection, wins: 0 });
  c.wins++;
  S.cup.nfts = S.cup.nfts || {};
  const n = S.cup.nfts[f.key] || (S.cup.nfts[f.key] = { key: f.key, contract: f.contract, tokenId: f.tokenId, name: f.name, image: f.image, dna: f.dna, cls: f.cls, wins: 0, mine: true });
  n.wins++; n.power = withStats(f).s.power; n.images = f.images; n.traits = f.traits;
  if (cloud.signedIn() && realNFT(f.contract)) cloud.cupAddWin(S.cup.week, f.key, n.power).then(() => { cloudLive.cupAt = 0; }).catch(() => {});
}
const realNFT = c => /^0x[0-9a-f]{40}$/i.test(c || '');
function buyLinks(n) {
  if (!realNFT(n.contract)) return '';
  const fill = u => u.replace('{contract}', n.contract).replace('{id}', n.tokenId);
  const check = `<a class="chip" href="${esc(fill(CONFIG.info.item))}" target="_blank" rel="noopener">Check on ${esc(CONFIG.info.name)}</a>`;
  const ms = CONFIG.markets.filter(m => m.name !== CONFIG.info.name).map(m => `<a class="chip" href="${esc(fill(m.item || m.collection))}" target="_blank" rel="noopener">${m.item ? "Buy" : "Find"} on ${esc(m.name)}</a>`).join('');
  return `<span class="links">${check}${ms}<a class="chip" href="${esc(fill(CONFIG.nftPage))}" target="_blank" rel="noopener">PulseScan</a></span>`;
}
// Links for a fighter's own page: the NFT and its collection on PulseMarket, plus PulseScan.
function nftInfoLinks(f) {
  if (!realNFT(f.contract)) return '';
  const fill = u => u.replace('{contract}', f.contract).replace('{id}', f.tokenId);
  return `<section class="card"><h2 style="font-size:22px">Check this NFT</h2>
<p class="muted" style="margin:0 0 8px">See its owner, mint date, transfers and sales, and its collection's floor and holders.</p>
<div class="links"><a class="chip" href="${esc(fill(CONFIG.info.item))}" target="_blank" rel="noopener">NFT on ${esc(CONFIG.info.name)} ↗</a><a class="chip" href="${esc(fill(CONFIG.info.collection))}" target="_blank" rel="noopener">Collection on ${esc(CONFIG.info.name)} ↗</a><a class="chip" href="${esc(fill(CONFIG.nftPage))}" target="_blank" rel="noopener">PulseScan ↗</a></div></section>`;
}

// ---------- battles ----------
function rewardTeam(won, list) {
  const t = list || teamF(), xp = won ? CONFIG.xp.win : CONFIG.xp.loss, ups = [];
  t.forEach(f => {
    f.xp += xp; won ? f.wins++ : f.losses++;
    while (f.xp >= CONFIG.xpPerLevel && f.level < CONFIG.maxLevel) { f.xp -= CONFIG.xpPerLevel; f.level++; ups.push(`${f.name} Lv ${f.level}`); }
  });
  won ? S.stats.wins++ : S.stats.losses++;
  if (won) t.forEach(cupWin);
  return { xp, ups };
}

function playBattle(mine, opp, seed, onDone) {
  const A = mine.map(withStats), B = opp.fighters.map(f => ({ f, s: finalStats(f) }));
  const res = simulate(A, B, seed);
  live = { res, A, B, opp: opp.player, i: 0, speed: 1, onDone };
  view = 'battle';
  render();
  step();
}
// Battles play as a crash-style line race (see race.js). Each step reveals one
// action; the lines glide between steps. At the end the loser's line crashes.
function step() {
  if (!live) return;
  clearTimeout(live.timer);
  const seq = live.seq = (live.seq || 0) + 1;
  if (live.mode === undefined) init3d(live);
  if (live.loading3d) { renderBattle(); return; }
  if (!live.series) live.series = raceSeries(live.res);
  if (!raceRAF) raceRAF = requestAnimationFrame(raceLoop);
  if (live.i >= live.res.events.length) {
    if (!live.done) {
      live.done = true; live.doneAt = performance.now();
      if (live.arena) { const last = live.res.events[live.res.events.length - 1]; if (last) live.arena.sync(last.hp); live.arena.end(live.res.winner); }
      renderBattle(); live.timer = setTimeout(step, (live.arena ? 2600 : 1900) / live.speed); return;
    }
    const l = live; live = null; l.arena?.destroy(); l.onDone(l.res); return;
  }
  live.i++; live.stepAt = performance.now();
  { const ev = live.res.events[live.i - 1], hs = ev?.hits || [];
    if (hs.some(h => h.ko)) music.ko(); else if (hs.some(h => h.dmg)) music.hit(hs.some(h => h.crit)); }
  renderBattle();
  if (live.arena) {
    const l = live;
    l.arena.play(l.res.events[l.i - 1], l.speed).then(() => { if (live === l && l.seq === seq) l.timer = setTimeout(step, 160 / l.speed); });
    return;
  }
  live.timer = setTimeout(step, 900 / live.speed);
}
// 3D view: fighters built from their NFT art replay the same fight (see arena3d.js).
// Falls back to the line race when WebGL is missing or the 3D files can't load.
const want3d = () => S.battle3d !== false && webglOK();
function init3d(l) {
  l.mode = want3d() ? '3d' : 'race';
  if (l.mode !== '3d') return;
  l.loading3d = true;
  const pick = (u) => (u.side === 'A' ? l.A : l.B)[Number(u.id.slice(1))]?.f;
  const units = l.res.units.map(u => ({ ...u, f: pick(u) })).filter(u => u.f);
  const giveUp = () => { if (!l.loading3d) return; l.loading3d = false; l.mode = 'race'; if (live === l) step(); };
  const timer = setTimeout(giveUp, 30000);
  makeArena(units, { theme: S.arena && S.arena !== 'random' ? S.arena : null }).then(a => {
    clearTimeout(timer);
    if (live !== l || l.mode !== '3d') return a.destroy();
    l.arena = a; l.loading3d = false;
    const ev = l.res.events[l.i - 1]; if (ev) a.sync(ev.hp);
    step();
  }).catch(e => { console.warn('3D arena unavailable', e); clearTimeout(timer); giveUp(); });
}
function toggle3d() {
  if (!live) return;
  const to3d = live.mode !== '3d';
  S.battle3d = to3d; persist();
  if (to3d) { live.mode = undefined; }
  else { live.arena?.destroy(); live.arena = null; live.loading3d = false; live.mode = 'race'; }
  step();
}
let raceRAF = 0;
function raceLoop(now) {
  raceRAF = 0;
  if (!live || !live.series) return;
  const n = live.res.events.length, dur = 900 / live.speed;
  const p = live.done ? n : Math.max(0, live.i - 1 + Math.min(1, (now - (live.stepAt || now)) / (dur * 0.8)));
  const crash = live.done ? Math.min(1, (now - live.doneAt) / (1100 / live.speed)) : 0;
  if (live.mode !== '3d') drawRace(document.getElementById('race'), live.series, p, { done: live.done, crash, winner: live.res.winner, me: 'You', opp: live.opp });
  raceRAF = requestAnimationFrame(raceLoop);
}
function renderBattle() {
  music.mood('battle');
  const { res, A, B, i, opp } = live;
  const ev = res.events[i - 1], hp = ev ? ev.hp : Object.fromEntries(res.units.map(u => [u.id, u.maxHp]));
  const hitIds = new Set(ev ? ev.hits.map(h => h.target) : []);
  const unit = (m, id) => { const u = res.units.find(x => x.id === id), h = hp[id];
    return `<div class="unit ${h <= 0 ? 'ko' : ''} ${ev && ev.actor === id ? 'act' : ''} ${hitIds.has(id) ? 'hit' : ''}">${pic(m.f)}<b>${esc(m.f.name)}</b><span style="font-size:11px;font-weight:800">${m.f.cls} · ${Math.max(0, h)}</span><span class="hp"><i style="width:${Math.max(0, h) / u.maxHp * 100}%"></i></span></div>`; };
  const last = res.events.slice(Math.max(0, i - 6), i).reverse();
  const crit = ev && ev.hits.some(h => h.crit), ko = ev && ev.hits.some(h => h.ko);
  app.innerHTML = header() + `<main class="screen battle-screen">
<div class="arena race-arena">
  <div class="race-head"><span><i class="dot" style="background:var(--r)"></i>${esc(opp)}</span><span>Round ${ev ? ev.round : 1}</span></div>
  <div class="side mini-side rival">${B.map((m, k) => unit(m, 'B' + k)).join('')}</div>
  <div class="race-wrap${live.mode === '3d' ? ' a3d-wrap' : ''}">${live.mode === '3d' ? (live.arena ? '<div id="a3d-slot"></div>' : '<div class="a3d-load">Building the fighters from their NFT art…</div>') : `<canvas id="race" aria-label="Battle race: your line against your rival's line"></canvas>`}
    <div class="race-call ${live.done ? 'end' : ''}">${live.done ? '' : ev ? `${ko ? '<span class="big">K.O.!</span>' : crit ? '<span class="big">CRIT!</span>' : ev.skill ? `<span class="big">${esc(ev.skill)}</span>` : ''}<span>${esc(ev.text)}</span>` : '<span class="big">FIGHT!</span>'}</div></div>
  <div class="side mini-side">${A.map((m, k) => unit(m, 'A' + k)).join('')}</div>
  <div class="race-head"><span><i class="dot" style="background:var(--y)"></i>${esc(live.me || 'You')}</span><span>${live.mode === '3d' ? 'Last team standing wins' : 'First to 2.00× wins'}</span></div>
</div>
<div class="log" aria-label="Battle log">${last.map(e => `<div><b style="color:var(--y)">R${e.round}</b> ${esc(e.text)}</div>`).join('')}</div>
<div class="grid3">
  <button class="btn ${live.speed === 1 ? 'y' : 'alt'}" data-act="speed" data-s="1">1×</button>
  <button class="btn ${live.speed === 3 ? 'y' : 'alt'}" data-act="speed" data-s="3">3×</button>
  <button class="btn alt" data-act="skip">Skip</button>
</div>
<div class="row arena-row"><button class="btn alt" data-act="view3d">${live.mode === '3d' ? 'Switch to line race' : 'Switch to 3D arena'}</button>${live.mode === '3d' ? `<label class="arena-pick"><span>Arena${live.arena ? `: <b>${esc(live.arena.themeName)}</b>` : ''}</span><select data-act-change="arena" aria-label="Arena for the next fights"><option value="random" ${(S.arena || 'random') === 'random' ? 'selected' : ''}>Random each fight</option>${THEME_IDS.map(k => `<option value="${k}" ${S.arena === k ? 'selected' : ''}>${esc(THEMES[k].name)}</option>`).join('')}</select></label>` : ''}</div></main>`;
  const slot = document.getElementById('a3d-slot'); if (slot && live.arena) slot.replaceWith(live.arena.el);
}

// ---------- $BRAWL staking for perks ----------
const stakeCache = {};            // wallet -> { weight, at }
let stakeMine = null, stakeMineAt = 0;
const tierFor = w => [...CONFIG.staking.tiers].reverse().find(t => w >= t.min) || null;
const call_ = (to, d) => readRpc('eth_call', [{ to, data: d }, 'latest']);
const addrWord = a => a.toLowerCase().replace(/^0x/, '').padStart(64, '0');
function stakeMe() {
  const K = CONFIG.staking, T = CONFIG.brawlNft.token; if (!chain.isAddr(K.address) || !S.wallet) return null;
  if (Date.now() - stakeMineAt > 20e3) { stakeMineAt = Date.now(); (async () => {
    const W = addrWord(S.wallet);
    const [st, w, bal, er, rt, fin, tw] = await Promise.all([call_(K.address, '0x16934fc4' + W), call_(K.address, '0xdd4bc101' + W), call_(T, '0x70a08231' + W),
      call_(K.address, '0x008cc262' + W), call_(K.address, '0x2c4e722e'), call_(K.address, '0xd56b2889'), call_(K.address, '0x96c82e57')]);
    const h = String(st).replace(/^0x/, ''), wd = i => BigInt('0x' + (h.slice(i * 64, i * 64 + 64) || '0')), big = x => BigInt(x && x !== '0x' ? x : '0x0');
    const finish = Number(big(fin)), running = finish > Date.now() / 1000, weightWei = big(w), totalW = big(tw);
    stakeMine = { amount: Math.floor(escrow.weiToPls(wd(0))), unlockAt: Number(wd(1)), lockDays: Number(wd(2)), weight: Math.floor(escrow.weiToPls(weightWei)), balance: Math.floor(escrow.weiToPls(big(bal))),
      earned: Math.floor(escrow.weiToPls(big(er))), finish, perDay: running ? Math.floor(escrow.weiToPls(big(rt) * 86400n)) : 0,
      share: totalW > 0n ? Number(weightWei * 1000000n / (totalW > weightWei ? totalW : weightWei)) / 1e6 : 0 };
    stakeCache[S.wallet.toLowerCase()] = { weight: stakeMine.weight, at: Date.now() };
    if (view === 'stake' && !live) render();
  })().catch(() => { stakeMineAt = Date.now() - 17e3; }); }   // failed: try again in 3 s
  return stakeMine;
}
// Pool + liquidity locker state (read every 20 s while the page is open).
let poolsState = null, poolsAt = 0, lpMode = 'both';
const w64 = x => BigInt(x).toString(16).padStart(64, '0');
function poolsInfo() {
  const P = CONFIG.pools, T = CONFIG.brawlNft.token, K = CONFIG.staking; if (!chain.isAddr(P.pair) || !chain.isAddr(P.farm)) return null;
  if (Date.now() - poolsAt > 20e3) { poolsAt = Date.now(); (async () => {
    const big = x => BigInt(x && x !== '0x' ? x : '0x0'), W = S.wallet ? addrWord(S.wallet) : null, words = h => (String(h).replace(/^0x/, '').match(/.{64}/g) || []).map(x => BigInt('0x' + x));
    const [res, t0, sup, ts, tl, tw, rt, fin, tp, sRt, sFin] = await Promise.all([call_(P.pair, '0x0902f1ac'), call_(P.pair, '0x0dfe1681'), call_(P.pair, '0x18160ddd'),
      call_(P.farm, '0x817b1cd2'), call_(P.farm, '0x56891412'), call_(P.farm, '0x96c82e57'), call_(P.farm, '0x2c4e722e'), call_(P.farm, '0xd56b2889'), call_(P.farm, '0x5f95c8fa'),
      chain.isAddr(K.address) ? call_(K.address, '0x2c4e722e') : '0x0', chain.isAddr(K.address) ? call_(K.address, '0xd56b2889') : '0x0']);
    const [r0, r1] = words(res), tokIs0 = ('0x' + String(t0).slice(-40)).toLowerCase() === String(T).toLowerCase(), rTok = tokIs0 ? r0 : r1, rPls = tokIs0 ? r1 : r0;
    const now = Date.now() / 1000, finish = Number(big(fin)), perDay = finish > now ? Math.floor(Number(big(rt) * 86400n) / 1e18) : 0;
    const price = rTok > 0n ? Number(rPls * 1000000n / rTok) / 1e6 : 0, lpSupply = big(sup), totalWeight = big(tw);
    // Rough yearly rate for a x1 position: rewards per weight unit vs what one LP unit is worth, at today's price.
    const lpPls = lpSupply > 0n ? 2 * Number(rPls) / Number(lpSupply) : 0, apr = perDay && totalWeight > 0n && lpPls > 0 ? perDay * 365 * price / (Number(totalWeight) / 1e18 * lpPls) * 100 : null;
    const sf = Number(big(sFin)), st = chain.isAddr(K.address) ? { perDay: sf > now ? Math.floor(Number(big(sRt) * 86400n) / 1e18) : 0 } : null;
    let me = null;
    if (W) {
      const [wb, pls, tok, idsH] = await Promise.all([call_(P.pair, '0x70a08231' + W), readRpc('eth_getBalance', [S.wallet, 'latest']), call_(T, '0x70a08231' + W), call_(P.farm, '0xf867d46b' + W)]);
      const ids = words(idsH).slice(2).map(Number);
      const positions = (await Promise.all(ids.map(async id => {
        const [g, e, b, pe] = await Promise.all([call_(P.farm, '0xeb02c301' + w64(id)), call_(P.farm, '0x4d6ed8c4' + w64(id)), call_(P.farm, '0x24749b59' + w64(id)), call_(P.farm, '0xdd6165a5' + w64(id))]);
        const x = words(g);
        return { id, forever: x[1] === 1n, start: Number(x[2]), unlockAt: Number(x[3]), lockDays: Number(x[4]), amount: x[5], weight: x[6], earned: big(e), bonus: big(b), penalty: big(pe) };
      }))).filter(q => q.amount > 0n || q.earned > 0n || q.bonus > 0n).sort((a, b) => (a.forever - b.forever) || a.unlockAt - b.unlockAt);
      me = { wallet: big(wb), pls: big(pls), tok: big(tok), positions };
    }
    poolsState = { rTok, rPls, price, lpSupply, totalStaked: big(ts), totalLocked: big(tl), totalWeight, totalPenalties: big(tp), perDay, finish, apr, staking: st, me };
    if (view === 'pools' && !live) render();
  })().catch(e => { console.warn('pools read failed', e); poolsAt = Date.now() - 17e3; }); }   // failed: try again in 3 s
  return poolsState;
}
const lpDays = d => [30, 90, 180].includes(Number(d)) ? Number(d) : 90;
async function doLpAdd(plsAmt, d) {
  const P = CONFIG.pools, T = CONFIG.brawlNft.token, i = poolsInfo(), m = i?.me; if (!m) return toast('Reading the pool, try again in a moment.');
  if (!(plsAmt > 0)) return toast('Enter how much PLS to add.');
  const plsWei = escrow.plsToWei(plsAmt), need = plsWei * i.rTok / i.rPls, send = need * 103n / 100n;   // a little extra covers the 1% burn and small moves; the rest comes back
  if (plsWei + escrow.plsToWei(50) > m.pls) return toast(`You have ${fmt(Math.floor(Number(m.pls) / 1e18))} PLS (keep a little for gas).`);
  if (send > m.tok) return toast(`That needs about ${fmt(Math.ceil(Number(send) / 1e18))} BRAWL; you have ${fmt(Math.floor(Number(m.tok) / 1e18))}.`);
  try {
    const al = BigInt(await call_(T, '0xdd62ed3e' + addrWord(S.wallet) + addrWord(P.farm)) || '0x0');
    if (al < send) await sendTx('0x095ea7b3' + addrWord(P.farm) + w64(send), 0n, 'allowing the pool to take your BRAWL', T);
    const minTok = need * 97n / 100n, minPls = plsWei * 97n / 100n;
    await sendTx('0xaebf3e41' + w64(send) + w64(minTok) + w64(minPls) + w64(lpDays(d)), plsWei, `adding ${fmt(plsAmt)} PLS + ${fmt(Math.ceil(Number(need) / 1e18))} BRAWL, locked ${lpDays(d)} days`, P.farm);
    toast(`Added and locked for ${lpDays(d)} days. You're earning from now on.`, 6000); poolsAt = 0; render();
  } catch (e) { toast(e.message || 'Cancelled.'); }
}
// Single-token add ("zap"): swap about half on PulseX, then add both halves with addLiquidity and lock.
// PulseX v2 swap fee 0.29%; $BRAWL burns 1% on every transfer (hence the FeeOnTransfer router calls).
function zapQuote(cur, amt, i) {
  const rT = Number(i.rTok) / 1e18, rP = Number(i.rPls) / 1e18, swap = amt / 2, keep = amt - swap;
  const out = cur === 'pls' ? swap * 0.9971 * rT / (rP + swap * 0.9971) * 0.99 : (swap * 0.99) * 0.9971 * rP / (rT + swap * 0.99 * 0.9971);
  return { swap, keep, out };
}
// An interrupted single-token add (wallet closed after step 1) is remembered per wallet for 24 h.
const ZAP_KEY = 'brawl.zapPending';
const zapPending = () => { try { const z = JSON.parse(localStorage.getItem(ZAP_KEY) || 'null'); return z && S.wallet && z.wallet === S.wallet.toLowerCase() && Date.now() - z.at < 864e5 ? z : null; } catch { return null; } };
const zapSave = z => { try { z ? localStorage.setItem(ZAP_KEY, JSON.stringify(z)) : localStorage.removeItem(ZAP_KEY); } catch { /* private mode */ } };
// Step 2: add `tok` $BRAWL + `pls` PLS (wei) to the pool and lock for `days`.
async function zapAdd(tok, pls, days) {
  const P = CONFIG.pools, T = CONFIG.brawlNft.token, WP = CONFIG.wpls, me = addrWord(S.wallet), big = x => BigInt(x && x !== '0x' ? x : '0x0');
  const al = big(await call_(T, '0xdd62ed3e' + me + addrWord(P.farm)));
  if (al < tok) await sendTx('0x095ea7b3' + addrWord(P.farm) + w64(tok), 0n, 'allowing the pool to take your BRAWL', T);
  const h = String(await call_(P.pair, '0x0902f1ac')).replace(/^0x/, ''), r0 = BigInt('0x' + h.slice(0, 64)), r1 = BigInt('0x' + h.slice(64, 128));
  const [rT, rP] = String(T).toLowerCase() < String(WP).toLowerCase() ? [r0, r1] : [r1, r0];
  const inFarm = tok * 99n / 100n, tokFit = pls * rT / rP, plsFit = inFarm * rP / rT;
  const minTok = (inFarm < tokFit ? inFarm : tokFit) * 95n / 100n, minPls = (pls < plsFit ? pls : plsFit) * 95n / 100n;
  await sendTx('0xaebf3e41' + w64(tok) + w64(minTok) + w64(minPls) + w64(days), pls, `adding to the pool, locked ${days} days`, P.farm);
}
async function doZapFinish() {
  const z = zapPending(), m = poolsInfo()?.me; if (!z || !m) return toast('Reading your wallet, try again in a moment.');
  const gas = escrow.plsToWei(100);
  let tok = BigInt(z.tok), pls = BigInt(z.pls);
  if (tok > m.tok) tok = m.tok;
  if (pls > m.pls - gas) pls = m.pls > gas ? m.pls - gas : 0n;
  if (tok <= 0n || pls <= 0n) { zapSave(null); render(); return toast('Those tokens are no longer in this wallet, so there is nothing to finish.', 6000); }
  try { await zapAdd(tok, pls, lpDays(z.days)); zapSave(null); toast(`Added and locked for ${lpDays(z.days)} days. You're earning from now on.`, 6000); }
  catch (e) { toast(e.message || 'Cancelled.', 6000); }
  poolsAt = 0; render();
}
async function doLpZap(cur, amt, d) {
  const P = CONFIG.pools, T = CONFIG.brawlNft.token, R = CONFIG.brawlNft.router, WP = CONFIG.wpls, i = poolsInfo(), m = i?.me;
  if (!m || !i.rTok) return toast('Reading the pool, try again in a moment.');
  if (!(amt > 0)) return toast('Enter an amount.');
  const me = addrWord(S.wallet), days = lpDays(d), big = x => BigInt(x && x !== '0x' ? x : '0x0');
  const blk = await readRpc('eth_getBlockByNumber', ['latest', false]).catch(() => null), now = blk?.timestamp ? Number(BigInt(blk.timestamp)) : Math.floor(Date.now() / 1000);
  const dl = w64(Math.max(now, Math.floor(Date.now() / 1000)) + 1200);   // chain time: a phone's clock can be off
  const path = (a, b) => w64(2) + addrWord(a) + addrWord(b);
  const reserves = async () => { const h = String(await call_(P.pair, '0x0902f1ac')).replace(/^0x/, ''), r0 = BigInt('0x' + h.slice(0, 64)), r1 = BigInt('0x' + h.slice(64, 128)); return String(T).toLowerCase() < String(WP).toLowerCase() ? [r0, r1] : [r1, r0]; };
  try {
    if (cur === 'pls') {
      const inWei = escrow.plsToWei(amt); if (inWei + escrow.plsToWei(100) > m.pls) return toast(`You have ${fmt(Math.floor(Number(m.pls) / 1e18))} PLS (keep a little for gas).`);
      const swap = inWei / 2n, keep = inWei - swap, [rT, rP] = await reserves();
      const out = swap * 9971n * rT / (rP * 10000n + swap * 9971n) * 99n / 100n, minOut = out * 96n / 100n;
      const b0 = big(await call_(T, '0x70a08231' + me));
      await sendTx('0xb6f9de95' + w64(minOut) + w64(128) + me + dl + path(WP, T), swap, `swapping ${fmt(Math.round(Number(swap) / 1e18))} PLS for $BRAWL (step 1 of 2)`, R);
      const got = big(await call_(T, '0x70a08231' + me)) - b0; if (got <= 0n) throw new Error('The swap brought no $BRAWL back. Nothing was added.');
      zapSave({ wallet: S.wallet.toLowerCase(), tok: String(got), pls: String(keep), days, at: Date.now() });
      await zapAdd(got, keep, days);
    } else {
      const inWei = escrow.plsToWei(amt); if (inWei > m.tok) return toast(`You have ${fmt(Math.floor(Number(m.tok) / 1e18))} BRAWL.`);
      if (m.pls < escrow.plsToWei(100)) return toast('Keep a little PLS in your wallet for gas.');
      const swap = inWei / 2n, keep = inWei - swap, [rT, rP] = await reserves(), inPair = swap * 99n / 100n;
      const out = inPair * 9971n * rP / (rT * 10000n + inPair * 9971n), minOut = out * 96n / 100n;
      const alR = big(await call_(T, '0xdd62ed3e' + me + addrWord(R)));
      if (alR < swap) await sendTx('0x095ea7b3' + addrWord(R) + w64(swap), 0n, 'allowing PulseX to swap your BRAWL', T);
      const p0 = big(await readRpc('eth_getBalance', [S.wallet, 'latest']));
      await sendTx('0x791ac947' + w64(swap) + w64(minOut) + w64(160) + me + dl + path(T, WP), 0n, `swapping ${fmt(Math.round(Number(swap) / 1e18))} BRAWL for PLS (step 1 of 2)`, R);
      let got = big(await readRpc('eth_getBalance', [S.wallet, 'latest'])) - p0;     // PLS back, less the swap's gas
      if (got > out) got = out;
      if (got <= 0n) throw new Error('The swap brought back less PLS than its gas cost. Nothing was added.');
      zapSave({ wallet: S.wallet.toLowerCase(), tok: String(keep), pls: String(got), days, at: Date.now() });
      await zapAdd(keep, got, days);
    }
    zapSave(null); toast(`Added and locked for ${days} days. You're earning from now on.`, 6000); poolsAt = 0; render();
  } catch (e) { toast((e.message || 'Cancelled.') + (zapPending() ? ' Your swap went through: tap "Finish adding" on the Pools page to complete it.' : ''), 8000); poolsAt = 0; render(); }
}
async function doLpDeposit(d) {
  const P = CONFIG.pools, m = poolsInfo()?.me; if (!m || m.wallet === 0n) return toast('No LP tokens in this wallet.');
  try {
    const al = BigInt(await call_(P.pair, '0xdd62ed3e' + addrWord(S.wallet) + addrWord(P.farm)) || '0x0');
    if (al < m.wallet) await sendTx('0x095ea7b3' + addrWord(P.farm) + w64(m.wallet), 0n, 'allowing the pool to take your LP tokens', P.pair);
    await sendTx('0xe2bbb158' + w64(m.wallet) + w64(lpDays(d)), 0n, `locking your LP for ${lpDays(d)} days`, P.farm);
    toast(`Locked for ${lpDays(d)} days.`, 6000); poolsAt = 0; render();
  } catch (e) { toast(e.message || 'Cancelled.'); }
}
async function doLpOut(id) {
  const i = poolsInfo(), q = i?.me?.positions.find(x => x.id === id); if (!q) return;
  const out = q.amount - q.penalty, minTok = out * i.rTok / i.lpSupply * 96n / 100n, minPls = out * i.rPls / i.lpSupply * 97n / 100n;
  if (q.penalty > 0n && !confirm(`Leave before your unlock date? You lose ${(Number(q.penalty * 10000n / q.amount) / 100).toFixed(1)}% of this position, shared with everyone still locked. Rewards so far are paid out.`)) return;
  try { await sendTx('0xe8dbc826' + w64(id) + w64(minTok) + w64(minPls), 0n, 'taking out your PLS and BRAWL', CONFIG.pools.farm); toast('PLS and BRAWL are back in your wallet, with your rewards.', 6000); poolsAt = 0; render(); }
  catch (e) { toast(e.message || 'Cancelled.'); }
}
async function doLpRelock(id, d) {
  try { await sendTx('0xb2fb30cb' + w64(id) + w64(lpDays(d)), 0n, `locking again for ${lpDays(d)} days`, CONFIG.pools.farm); toast(`Locked for ${lpDays(d)} days.`, 5000); poolsAt = 0; render(); }
  catch (e) { toast(e.message || 'Cancelled.'); }
}
async function doLpClaim(id) {
  try { await sendTx(id ? '0x379607f5' + w64(id) : '0xd1058e59', 0n, 'claiming your pool rewards', CONFIG.pools.farm); toast('Rewards claimed.', 5000); poolsAt = 0; render(); }
  catch (e) { toast(e.message || 'Claim cancelled.'); }
}
// Staker badge for any wallet on screen (read lazily, cached 10 minutes).
function stakerBadge(wallet) {
  const K = CONFIG.staking; if (!chain.isAddr(K.address) || !wallet) return '';
  const k = wallet.toLowerCase(), c = stakeCache[k];
  if (!c || Date.now() - c.at > 600e3) { stakeCache[k] = { weight: c?.weight || 0, at: Date.now() };
    call_(K.address, '0xdd4bc101' + addrWord(k)).then(w => { stakeCache[k] = { weight: Math.floor(escrow.weiToPls(BigInt(w || '0x0'))), at: Date.now() }; if (!live && view === 'leaders') render(); }).catch(() => {}); }
  const t = tierFor(stakeCache[k].weight);
  return t ? `<span class="sbadge" style="border-color:${t.colour};color:${t.colour}" title="${esc(t.name)}">◆ ${esc(t.name.split(' ')[0])}</span>` : '';
}
// Brawl Fighters holder badge: how many of the 369 a wallet holds (read lazily, cached 10 minutes).
const holdCache = {};
function holderBadge(wallet) {
  const N = CONFIG.brawlNft; if (!chain.isAddr(N.address) || !wallet) return '';
  const k = wallet.toLowerCase(), c = holdCache[k];
  if (!c || Date.now() - c.at > 600e3) { holdCache[k] = { n: c?.n || 0, at: Date.now() };
    call_(N.address, '0x70a08231' + addrWord(k)).then(h => { holdCache[k] = { n: Number(BigInt(h || '0x0')), at: Date.now() }; if (!live && (view === 'leaders' || onMint())) render(); }).catch(() => {}); }
  const n = holdCache[k].n;
  return n ? `<span class="sbadge holder" title="Holds ${n} Brawl Fighter${n > 1 ? 's' : ''}">🥊 Brawl${n > 1 ? ' ×' + n : ''}</span>` : '';
}
async function doStake(amt, lock) {
  const K = CONFIG.staking, T = CONFIG.brawlNft.token, me = stakeMe();
  if (!chain.isAddr(K.address) || !me) return toast('Staking is not open yet.');
  if (!(amt > 0)) return toast('Enter an amount.');
  if (amt > me.balance) return toast(`You have ${fmt(me.balance)} BRAWL.`);
  const wei = escrow.plsToWei(amt);
  try {
    const al = BigInt(await call_(T, '0xdd62ed3e' + addrWord(S.wallet) + addrWord(K.address)) || '0x0');
    if (al < wei) await sendTx('0x095ea7b3' + addrWord(K.address) + wei.toString(16).padStart(64, '0'), 0n, 'allowing the staking contract to take your BRAWL', T);
    await sendTx('0x42ea02c1' + wei.toString(16).padStart(64, '0') + BigInt(lock).toString(16).padStart(64, '0'), 0n, `staking ${fmt(amt)} BRAWL for ${lock} days`, K.address);
    toast('Staked! Your tier updates in a few seconds.', 6000); stakeMineAt = 0; render();
  } catch (e) { toast(e.message || 'Staking cancelled.'); }
}
async function doClaimStake() {
  try { await sendTx('0x4e71d92d', 0n, 'claiming your staking rewards', CONFIG.staking.address); toast('Rewards claimed.', 5000); stakeMineAt = 0; render(); }
  catch (e) { toast(e.message || 'Claim cancelled.'); }
}
async function doRelock(d) {
  try { await sendTx('0x44adf29e' + BigInt(d).toString(16).padStart(64, '0'), 0n, `locking your stake again for ${d} days`, CONFIG.staking.address); toast(`Locked for ${d} days.`, 5000); stakeMineAt = 0; render(); }
  catch (e) { toast(e.message || 'Cancelled.'); }
}
async function doUnstake() {
  try { await sendTx('0x2def6620', 0n, 'unstaking your BRAWL', CONFIG.staking.address); toast('Unstaked. Your BRAWL is back in your wallet.', 6000); stakeMineAt = 0; render(); }
  catch (e) { toast(e.message || 'Unstake cancelled.'); }
}


// ---------- Brawl Fighters for everyone (v1.31) ----------
// Guests (no wallet) fight with house copies of Brawl Fighters. Owned Brawl Fighters get a power tier from
// the $BRAWL inside them, spend stamina in Versus and tournaments, keep a record and earn Fighter Rewards.
const FX = CONFIG.fighters, stakeAll = {};
const guestOn = () => !S.wallet && Array.isArray(S.guestIds) && S.guestIds.length > 0;
const myBrawl = () => fighters().filter(f => !f.guest && isBrawlNft(f.contract));
function guestEnd() { Object.keys(S.fighters).forEach(k => { if (S.fighters[k]?.guest) delete S.fighters[k]; }); delete S.guestIds; vsPick = null; }
async function guestLoad(ids, go = true) {
  const fs = await FT.guestFighters(ids, stakeAll);
  Object.keys(S.fighters).forEach(k => { if (S.fighters[k]?.guest) delete S.fighters[k]; });
  fs.forEach(f => (S.fighters[f.key] = f));
  S.guestIds = ids; vsPick = null; persist();
  FT.loadRows(ids).then(ok => ok && !live && render()).catch(() => {});
  readStakes(ids);
  if (go) { if (view !== 'practice') window.scrollTo(0, 0); view = 'practice'; }
  if (!live) render();
}
// $BRAWL inside Brawl Fighters (minted ones only), and the tier bonus it gives every copy we hold.
let stakeBusy = false;
async function readStakes(ids) {
  const N = CONFIG.brawlNft; if (!chain.isAddr(N.stakePool) || stakeBusy) return;
  stakeBusy = true;
  try {
    const minted = nftData?.minted ?? Number(BigInt(await call_(N.address, '0x18160ddd') || '0x0'));
    const want = [...new Set(ids.map(Number))].filter(id => id >= 1 && id <= minted);
    await Promise.all(want.map(async id => { stakeAll[id] = Math.floor(escrow.weiToPls(BigInt(await call_(N.stakePool, '0x24a66539' + word(id)) || '0x0'))); }));
    let ch = false;
    fighters().forEach(f => { const id = FT.brawlId(f); if (id && stakeAll[id] != null) { const b = stakeTier(stakeAll[id]).bonus; if (f.stakeBonus !== b) { f.stakeBonus = b; ch = true; } } });
    if (ch) persist();
    if (!live && ['practice', 'fighter', 'bf', 'brawlnft', 'home', 'market'].includes(view)) render();
  } catch { /* try again next time */ } finally { stakeBusy = false; }
}
// Fighter Rewards owed to the fighters in `ids` (cached 30 s).
let rwState = { at: 0, key: '', out: [], total: 0n, daily: 0n };
function rewardsInfo(ids) {
  if (!FT.rewardsOn() || !ids.length) return null;
  const key = ids.join(',');
  if (key !== rwState.key || Date.now() - rwState.at > 30e3) {
    rwState = { ...rwState, at: Date.now(), key };
    Promise.all([call_(FX.rewards, FT.earnedManyData(ids)), call_(FX.rewards, FT.dailyData)]).then(([e, d]) => {
      const { out, total } = FT.decodeEarned(e, ids.length);
      rwState = { at: Date.now(), key, out, total, daily: BigInt(d || '0x0'), ok: true };
      if (!live && ['fighter', 'brawlnft', 'bf', 'market'].includes(view)) render();
    }).catch(() => {});
  }
  return rwState.key === key && rwState.ok ? rwState : null;
}
async function claimRewards(ids) {
  if (!S.wallet) return toast('Connect the wallet that holds your Brawl Fighters first.');
  const i = rewardsInfo(ids);
  const mine = ids.filter((_, k) => !i || (i.out[k] || 0n) > 0n);
  if (!mine.length) return toast('Nothing to claim yet.');
  try { await sendTx(FT.claimData(mine), 0n, `claiming Fighter Rewards for ${mine.length} fighter${mine.length > 1 ? 's' : ''}`, FX.rewards); toast('Claimed! The $BRAWL is in your wallet (less the 1% transfer burn).', 6000); rwState.at = 0; render(); }
  catch (e) { toast(e.message || 'Claim cancelled.'); }
}
const brawlWei = w => Math.floor(escrow.weiToPls(BigInt(w || 0)));
// Fighter Rewards waiting inside one fighter (minted or not), cached 30 s.
const earnedCache = {};
function earnedOf(id) {
  if (!FT.rewardsOn() || !(id >= 1 && id <= 369)) return null;
  const c = earnedCache[id];
  if (!c || Date.now() - c.at > 30e3) {
    earnedCache[id] = { ...(c || {}), at: Date.now() };
    call_(FX.rewards, '0x4d6ed8c4' + word(id)).then(h => { earnedCache[id] = { at: Date.now(), v: BigInt(h || '0x0') }; if (!live && ['fighter', 'bf', 'brawlnft', 'market'].includes(view)) render(); }).catch(() => {});
  }
  return earnedCache[id]?.v ?? null;
}
const tierChip = id => { const t = stakeTier(stakeAll[id] || 0); return `<span class="chip" style="border-color:${t.colour};color:${t.colour}">${t.name}${t.bonus ? ' +' + t.bonus + '%' : ''}</span>`; };
function staminaBar(id) {
  const st = FT.stamina(id), pct = Math.round(st.left / st.max * 100), low = st.left < FX.stamina.cost;
  return `<div class="stat"><span>Stamina</span><span class="bar ${low ? 'r' : ''}"><i style="width:${pct}%"></i></span><span style="text-align:right">${st.left}</span></div>
<p class="muted" style="margin:0">${low ? `Resting: ready for its next Versus or tournament entry in about ${FT.waitText((FX.stamina.cost - st.left) / st.max * FX.stamina.refillHours * 36e5)}.` : `Each Versus or tournament entry uses ${FX.stamina.cost}; it refills fully in ${FX.stamina.refillHours} hours${st.fullIn ? ` (full in ${FT.waitText(st.fullIn)})` : ''}. Practice is free.`}</p>`;
}
// The Brawl Fighter card on a fighter page: tier, stamina, record, guest picks, rewards and links.
function brawlCard(f) {
  const id = FT.brawlId(f); if (!id) return '';
  FT.loadRows([id]).then(ok => ok && !live && render()).catch(() => {});
  if (stakeAll[id] == null) readStakes([id]);
  const r = FT.row(id) || {}, tl = FT.tierLine(stakeAll[id] || 0), owned = !f.guest && !!S.wallet, N = CONFIG.brawlNft;
  const rw = owned ? rewardsInfo([id]) : null;
  return `<section class="card"><h2 style="font-size:22px">Brawl Fighter #${id}</h2>
<div class="kv"><span><b>Power tier</b><br><span class="muted">${fmt(stakeAll[id] || 0)} $BRAWL locked inside${stakeAll[id] == null ? ' (not minted yet)' : ''}</span></span><b>${tierChip(id)}</b></div>
<p class="muted" style="margin:0">${esc(tl.text)}. The stake only grows, so a fighter only gets stronger.</p>
${owned ? staminaBar(id) : ''}
<div class="kv"><span>Record in real fights</span><b>${fmt(r.wins || 0)} wins · ${fmt(r.losses || 0)} losses</b></div>
<div class="kv"><span>Picked by guests</span><b>${fmt(r.guest_picks || 0)} times</b></div>
${owned && FT.rewardsOn() ? `<div class="kv"><span><b>Fighter Rewards</b><br><span class="muted">${rw ? fmt(brawlWei(rw.daily)) + ' $BRAWL a day per fighter right now' : 'Reading…'}</span></span><b>${rw ? fmt(brawlWei(rw.out[0])) + ' $BRAWL' : '…'}</b></div>
<button class="btn y" data-act="bf-claim" data-ids="${id}" ${rw && rw.out[0] > 0n ? '' : 'disabled'}>Claim</button>`
  : FT.rewardsOn() && (earnedOf(id) || 0n) >= 10n ** 18n ? `<div class="kv"><span><b>Fighter Rewards waiting inside</b><br><span class="muted">${stakeAll[id] == null ? 'Kept for this fighter until it\'s minted: its first owner claims it all.' : 'Its owner can claim this any time; it goes with the fighter if sold.'}</span></span><b>${fmt(brawlWei(earnedOf(id)))} $BRAWL</b></div>` : ''}
<p class="muted" style="margin:0"><a href="${esc(FX.meta + id + '.json')}" target="_blank" rel="noopener">Live metadata</a>${chain.isAddr(N.address) ? ` · <a href="${esc(CONFIG.info.item.replace('{contract}', N.address).replace('{id}', id))}" target="_blank" rel="noopener">${esc(CONFIG.info.name)}</a>` : ''}</p></section>`;
}
const bfCache = {};
async function openBf(id) {
  id = Math.max(1, Math.min(369, Number(id) || 1)); bfSel = id; view = 'bf';
  if (!bfCache[id]) { bfCache[id] = null; houseFighter(id, 1).then(f => { bfCache[id] = f; if (view === 'bf' && !live) render(); }); }
  readStakes([id]); FT.loadRows([id]).then(ok => ok && view === 'bf' && !live && render()).catch(() => {});
  render(); window.scrollTo(0, 0);
}
function guestCard() {
  if (S.wallet) return '';
  return `<section class="card dark house-card" style="border-color:var(--y)"><span><span class="tag">No wallet needed</span><br><b style="font-size:20px">${guestOn() ? 'Keep playing as a guest' : 'Play now as a guest'}</b><br><span class="muted">Pick Brawl Fighters, the game's own NFTs, and fight the Brawl House straight away. Free, no sign-up.</span></span><button class="btn y" data-act="guest">${guestOn() ? 'Fight' : 'Play now'}</button></section>`;
}


// ---------- Brawl Fighters marketplace (BrawlMarket) ----------
// Fixed-price listings in PLS or $BRAWL; 5% of each sale goes to the treasury. The NFT stays in the
// seller's wallet until it sells; a listing stops working by itself if the NFT moves.
const MK = () => CONFIG.brawlNft.market;
const onMint = () => view === 'brawlnft' || (view === 'market' && mktTab === 'mint');
const mktOn = () => chain.isAddr(MK() || '');
let mkt = { at: 0, items: [], sales: 0, volPls: 0n, volBrawl: 0n, ok: false }, mktTab = 'mint', mktCur = 'all', mktBusy = false;
function decodeListings(hex) {
  const h = String(hex).replace(/^0x/, ''), w = i => BigInt('0x' + (h.slice(i * 64, i * 64 + 64) || '0'));
  const arr = k => { const off = Number(w(k)) / 32, n = Number(w(off)); return Array.from({ length: n }, (_, i) => w(off + 1 + i)); };
  const ids = arr(0), sellers = arr(1), prices = arr(2), curs = arr(3);
  return ids.map((id, i) => ({ id: Number(id), seller: '0x' + sellers[i].toString(16).padStart(40, '0'), price: prices[i], cur: Number(curs[i]) === 1 ? 'BRAWL' : 'PLS' }));
}
function mktLoad(force) {
  if (!mktOn() || (!force && Date.now() - mkt.at < 15e3)) return mkt;
  mkt.at = Date.now();
  Promise.all([call_(MK(), '0xd3a17f29'), call_(MK(), '0xaace52fe'), call_(MK(), '0xb36ab4d9'), call_(MK(), '0xe3e408ac')]).then(([l, n, vp, vb]) => {
    mkt = { at: Date.now(), items: decodeListings(l), sales: Number(BigInt(n || '0x0')), volPls: BigInt(vp || '0x0'), volBrawl: BigInt(vb || '0x0'), ok: true };
    readStakes(mkt.items.map(x => x.id));
    if (!live && ['market', 'bf'].includes(view)) render();
  }).catch(() => { mkt.at = Date.now() - 12e3; });
  return mkt;
}
const listingFor = id => mkt.items.find(x => x.id === Number(id)) || null;
const priceText = x => `${fmt(Math.round(escrow.weiToPls(x.price) * 100) / 100)} ${x.cur === 'BRAWL' ? '$BRAWL' : 'PLS'}`;
// Brawl Fighter ids in the connected wallet: registered fighters plus any found in the last wallet scan.
function myBrawlIds() {
  const N = CONFIG.brawlNft.address.toLowerCase();
  return [...new Set([...myBrawl().map(f => Number(f.tokenId)), ...(S.found || []).filter(n => String(n.contract).toLowerCase() === N).map(n => Number(n.tokenId))])].sort((a, b) => a - b);
}
async function mktBuy(id) {
  const x = listingFor(id); if (!x) return toast('That listing is gone. Refreshing…'), mktLoad(true);
  if (!S.wallet) return toast('Connect a wallet to buy.');
  if (x.seller.toLowerCase() === S.wallet.toLowerCase()) return toast('That\'s your own listing.');
  if (mktBusy) return; mktBusy = true;
  try {
    const data = '0x8ce13f89' + word(id) + word(x.price) + word(x.cur === 'BRAWL' ? 1 : 0);
    if (x.cur === 'BRAWL') {
      const T = CONFIG.brawlNft.token, al = BigInt(await call_(T, '0xdd62ed3e' + addrWord(S.wallet) + addrWord(MK())) || '0x0');
      if (al < x.price) await sendTx('0x095ea7b3' + addrWord(MK()) + word(x.price), 0n, `allowing the market to take ${priceText(x)}`, T);
      await sendTx(data, 0n, `buying Brawl #${id} for ${priceText(x)}`, MK());
    } else await sendTx(data, x.price, `buying Brawl #${id} for ${priceText(x)}`, MK());
    toast(`Brawl #${id} is yours! It joins your roster after the next wallet scan.`, 7000);
    mktLoad(true);
  } catch (e) { toast(e.message || 'Cancelled.'); }
  mktBusy = false; render();
}
async function mktList(id, amount, cur) {
  if (!S.wallet) return toast('Connect the wallet that holds the fighter.');
  if (!(amount >= 1)) return toast('Enter a price of at least 1.');
  if (mktBusy) return; mktBusy = true;
  try {
    const N = CONFIG.brawlNft.address;
    const ok = BigInt(await call_(N, '0xe985e9c5' + addrWord(S.wallet) + addrWord(MK())) || '0x0') === 1n;
    if (!ok) await sendTx('0xa22cb465' + addrWord(MK()) + word(1), 0n, 'allowing the Brawl market to sell your Brawl Fighters when someone buys (your NFTs stay in your wallet)', N);
    await sendTx('0x26b3a954' + word(id) + word(escrow.plsToWei(amount)) + word(cur === 'BRAWL' ? 1 : 0), 0n, `listing Brawl #${id} for ${fmt(amount)} ${cur === 'BRAWL' ? '$BRAWL' : 'PLS'}`, MK());
    toast(`Brawl #${id} is listed. You get 95% when it sells.`, 6000); mktLoad(true);
  } catch (e) { toast(e.message || 'Cancelled.'); }
  mktBusy = false; render();
}
async function mktCancel(id) {
  if (mktBusy) return; mktBusy = true;
  try { await sendTx('0x40e58ee5' + word(id), 0n, `taking Brawl #${id} off the market`, MK()); toast('Listing cancelled.'); mktLoad(true); }
  catch (e) { toast(e.message || 'Cancelled.'); }
  mktBusy = false; render();
}
function mktCard(x) {
  const f = bfCache[x.id]; if (!f && bfCache[x.id] !== null) { bfCache[x.id] = null; houseFighter(x.id, 1).then(h => { bfCache[x.id] = h; if (view === 'market' && !live) render(); }); }
  const g = f ? { ...f, stakeBonus: stakeTier(stakeAll[x.id] || 0).bonus } : null, mine = S.wallet && x.seller.toLowerCase() === S.wallet.toLowerCase();
  return `<div class="mcard"><button class="mpic" data-act="bf-open" data-id="${x.id}" aria-label="Brawl Fighter #${x.id}">${g ? pic(g) : '<div class="pic"></div>'}</button>
<div class="mbody"><b>Brawl #${x.id}</b> ${tierChip(x.id)}<br><span class="muted" style="font-size:12px">${g ? `${g.cls} · power ${finalStats(g).power}` : '…'}${stakeAll[x.id] != null ? ` · ${FT.fmtK(stakeAll[x.id])} $BRAWL inside` : ''}</span>
<div class="mprice">${priceText(x)}</div>
${mine ? `<button class="btn alt" data-act="mkt-cancel" data-id="${x.id}" ${mktBusy ? 'disabled' : ''}>Yours · cancel</button>` : `<button class="btn y" data-act="mkt-buy" data-id="${x.id}" ${mktBusy || !S.wallet ? 'disabled' : ''}>Buy</button>`}</div></div>`;
}

// ---------- Brawl Fighters (house NFTs) ----------
const pubCap = () => Math.min(CONFIG.brawlNft.supply, CONFIG.brawlNft.publicCap || CONFIG.brawlNft.supply);
const nftStage = minted => { const N = CONFIG.brawlNft, i = Math.min(2, Math.floor(minted / N.stageSize)); return { n: i + 1, price: N.prices[i], left: Math.max(0, Math.min((i + 1) * N.stageSize, pubCap()) - minted) }; };
let houseSet = null, nftData = null, nftAt = 0; const nftStakes = {};
function houseSample() {
  if (!houseSet) { houseSet = []; Promise.all([7, 42, 69, 101, 222, 369].map(id => houseFighter(id, 1))).then(fs => { houseSet = fs.map(withStats); if (onMint() && !live) render(); }); }
  return houseSet;
}
const word = n => BigInt(n).toString(16).padStart(64, '0');
function nftInfo() {
  const N = CONFIG.brawlNft; if (!chain.isAddr(N.address)) return null;
  if (Date.now() - nftAt > 30e3) { nftAt = Date.now(); (async () => {
    const big = h => BigInt(h || '0x0'), call = (to, d) => readRpc('eth_call', [{ to, data: d }, 'latest']);
    const [mi, op, st, rs] = await Promise.all([call(N.address, '0x18160ddd'), call(N.address, '0x99288dbb'), chain.isAddr(N.stakePool) ? call(N.stakePool, '0x6dabd330') : '0x0', call(N.address, '0xc5c4744c')]);
    nftData = { minted: Number(big(mi)), saleOpen: big(op) === 1n, streamed: Math.floor(escrow.weiToPls(big(st))), raised: Math.floor(escrow.weiToPls(big(rs))) };
    if (chain.isAddr(N.stakePool)) for (const f of fighters().filter(f => String(f.contract).toLowerCase() === N.address.toLowerCase()))
      stakeAll[f.tokenId] = nftStakes[f.tokenId] = Math.floor(escrow.weiToPls(big(await call(N.stakePool, '0x24a66539' + word(f.tokenId)))));
    if (onMint() && !live) render();
  })().catch(() => { nftAt = Date.now() - 27e3; if (onMint() && !live) render(); }); }   // failed: try again in 3 s
  return nftData;
}
async function mintBrawl(n) {
  const N = CONFIG.brawlNft, info = nftInfo();
  if (!chain.isAddr(N.address) || !info?.saleOpen) return toast("The sale isn't open yet.");
  if (!S.wallet) return toast('Connect a wallet first.');
  if (info.minted >= pubCap()) return toast('The public sale is sold out. The rest are kept for the treasury.');
  if (info.minted + n > pubCap()) return toast(`Only ${pubCap() - info.minted} left in the public sale.`);
  if (!chain.isAddr(N.token) || !chain.isAddr(N.router)) return toast('The sale needs the $BRAWL address first.');
  try {
    // The contract sets the price (stages), and the least $BRAWL the stake must get: PulseX's quote for half, less slippage and the 1% burn.
    const cost = BigInt(await call_(N.address, '0xed1bd76c' + word(n)));
    const path = '0000000000000000000000000000000000000000000000000000000000000040' + word(2) + addrWord(N.wpls) + addrWord(N.token);
    const out = await call_(N.router, '0xd06ca61f' + word(cost / 2n) + path);
    const quoted = BigInt('0x' + String(out).slice(2).slice(-64));
    const minStake = quoted * BigInt(Math.round((1 - N.slippage) * 1000)) / 1000n * 99n / 100n;
    await sendTx('0x1b2ef1ca' + word(n) + minStake.toString(16).padStart(64, '0'), cost, `minting ${n} Brawl Fighter${n > 1 ? 's' : ''} for ${fmt(Math.round(escrow.weiToPls(cost)))} PLS`, N.address);
    toast('Minted! Your new fighters show up in your roster after the next wallet scan.', 6000); nftAt = 0; render();
  } catch (e) { toast(e.message || 'Mint cancelled.'); }
}

async function quickFight(mode) {
  const t = vsPicked(vsSize); if (!t || !canFight(t)) return toast(`Pick ${vsSize} NFT${vsSize > 1 ? 's' : ''} first.`);
  const seed = `practice:${S.wallet || 'guest'}:${Date.now()}`;
  const [opp] = await botTeams(seed, 1, teamPower(t), avgLevel(t), t.length);
  playBattle(t, opp, seed, res => {
    const won = res.winner === 'A';   // practice is just for fun: no XP (levels come from real fights)
    const gIds = t.filter(f => f.guest).map(f => Number(f.tokenId)); if (gIds.length) FT.guestPick(gIds);
    S.last = { won, points: 0, xp: 0, rounds: res.rounds, opp: opp.player, title: mode === 'house' ? `Versus ${t.length}v${t.length} · Brawl House` : 'Practice fight', mvp: mvpFor(res, won), levelUps: [], vs: mode === 'house' ? { paid: null, payout: 0 } : undefined };
    persist(); view = 'results'; render();
  });
}
function mvpFor(res, won) {
  if (won) return res.mvp;
  const dmg = {}, kos = {};
  res.events.forEach(e => e.hits.forEach(h => { dmg[e.actor] = (dmg[e.actor] || 0) + h.dmg; if (h.ko) kos[e.actor] = (kos[e.actor] || 0) + 1; }));
  const best = res.units.filter(u => u.side === 'A').sort((a, b) => (dmg[b.id] || 0) - (dmg[a.id] || 0))[0];
  return best ? { name: best.name, dmg: dmg[best.id] || 0, kos: kos[best.id] || 0 } : null;
}

// ---------- versus (online: real players, fights run on the server) ----------
const vsOn = { board: [], boardAt: 0, mine: null, mineAt: 0, seen: new Set() };
function vsOnlineLoad(force) {
  const now = Date.now();
  if (force || now - vsOn.boardAt > 8e3) { vsOn.boardAt = now; cloud.vsOpen().then(b => { const ch = JSON.stringify(b) !== JSON.stringify(vsOn.board); vsOn.board = b; if (ch && view === 'versus' && !live) render(); }).catch(() => {}); }
  if (force || now - vsOn.mineAt > 5e3) { vsOn.mineAt = now; cloud.vsMine().then(list => {
    const open = list.find(e => e.status === 'open') || null;
    const done = list.find(e => e.status === 'matched' && e.match_id && !vsOn.seen.has(e.id) && !(S.vsSeen || []).includes(e.id));
    const ch = (open?.id || null) !== (vsOn.mine?.id || null); vsOn.mine = open;
    if (done && !live) { vsOn.seen.add(done.id); S.vsSeen = [...(S.vsSeen || []).slice(-30), done.id]; persist();
      cloud.match(done.match_id).then(m => { const won = m.winner === 'A', pot = done.paid ? Math.round(vsWin(tierOf(done.stake))) : 0;
        toast('A rival took your Versus entry. Watch the fight!'); replay(m, 'A', `Versus ${done.size}v${done.size}`, { vs: { paid: done.paid, payout: won ? pot : 0 } }); }).catch(() => {}); }
    else if (ch && view === 'versus' && !live) render();
  }).catch(() => {}); }
}
const stakeName = st => st === 'free' ? 'Free' : tierOf(st).name + ' · ' + priceOf(tierOf(st));
function versusOnline() {
  vsOnlineLoad();
  const all = fighters(), mine = vsOn.mine;
  if (!vsPick) vsPick = bestPicks(vsSize);
  const sel = vsPick.map(k => S.fighters[k]).filter(Boolean);
  return `<section class="win" style="text-align:left;padding:18px 16px"><span class="tag">Versus · online</span>
  <h1 style="font-size:40px;margin-top:6px">${mine ? 'Waiting for a rival' : 'Find a rival'}</h1>
  <p>Real players only. Post an entry and wait for someone to take it, or take an open entry. Fights run on the Brawl server.</p></section>
${mine ? `<section class="card" style="display:flex;flex-direction:column;gap:8px">
  <div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:20px">${mine.size}v${mine.size}</b><span class="chip dark">${mine.paid ? tierOf(mine.stake).name + ' · ' + paidLabel(mine.paid) : 'Free'}</span></div>
  <div class="grid3">${mine.snap.map(m => `<div class="mini" style="pointer-events:none">${pic(m.f)}<b>${esc(m.f.name)}</b><span>power ${m.s.power}</span></div>`).join('')}</div>
  <p style="margin:0;font-weight:800"><span class="pulse-dot"></span> Waiting for a real player… <span class="cd-up" data-from="${Date.parse(mine.created_at)}">${upFor(Date.parse(mine.created_at))}</span></p>
  <p class="muted" style="margin:0">You can close Brawl: the fight runs when someone takes it, and you'll see it next time you open Versus.</p>
  <button class="btn alt" data-act="vso-cancel" data-id="${esc(mine.id)}">Cancel entry${mine.paid ? ' · refund ' + paidLabel(mine.paid) : ''}</button></section>`
  : `<section class="card" style="display:flex;flex-direction:column;gap:10px">
  <h2 style="font-size:22px">Post an entry</h2>
  <div class="seg" role="group" aria-label="Fight size">${[1, 2, 3].map(n => `<button class="${vsSize === n ? 'on' : ''}" data-act="vs-size" data-n="${n}" ${all.length < n ? 'disabled' : ''}>${n}v${n}</button>`).join('')}</div>
  ${payToggle()}
  <div class="seg" role="group" aria-label="Stake" ${vsStakes().length < 2 ? 'hidden' : ''}>${vsStakes().map(st => `<button class="${vsStakeNow() === st ? 'on' : ''}" data-act="vs-stake" data-n="${st}">${st === 'free' ? 'Free' : tierOf(st).name + '<br><span style="font-weight:600;font-size:12px">' + priceOf(tierOf(st)) + '</span>'}</button>`).join('')}</div>
  ${vsStakeNow() !== 'free' ? `<p class="muted" style="margin:0">Each side stakes ${priceOf(tierOf(vsStakeNow()))}. Winner takes <b>${money(vsWin(tierOf(vsStakeNow())), tierOf(vsStakeNow()).cur)}</b> (90% of both stakes); 10% goes to the treasury. Cancel any time before someone takes it for a full refund.</p>` : ''}
  <div class="grid3">${Array.from({ length: vsSize }, (_, i) => sel[i] ? `<button class="mini" data-act="vs-pick" data-k="${esc(sel[i].key)}">${pic(sel[i])}<b>${esc(sel[i].name)}</b><span>Tap to remove</span></button>` : '<div class="empty">Pick below</div>').join('')}</div>
  <button class="btn" data-act="vso-post" ${sel.length !== vsSize ? 'disabled' : ''}>Post ${vsSize}v${vsSize} entry${vsStakeNow() !== 'free' ? ' · ' + priceOf(tierOf(vsStakeNow())) : ''}</button>
  <details><summary style="cursor:pointer;font-weight:800">Choose NFTs (${sel.length}/${vsSize})</summary><div class="list" style="margin-top:8px">${all.map(f => { const on = vsPick.includes(f.key), cp = !on && copyIn(vsPick, f), { s } = withStats(f);
    return `<button class="item ${on ? 'on' : ''}" data-act="vs-pick" data-k="${esc(f.key)}" ${cp ? 'style="opacity:.45"' : ''}>${pic(f)}<span><span class="nm">${esc(f.name)}</span><br><span class="tag">${f.cls}</span> <span style="font-size:12px;font-weight:800">${on ? 'Picked' : cp ? 'Copy already picked' : 'Lv ' + f.level}</span></span><span class="pw">${s.power}</span></button>`; }).join('') || '<p class="muted">Register NFTs in Roster first.</p>'}</div></details>
</section>`}
${S.vsPending ? `<section class="card dark" style="display:flex;flex-direction:column;gap:8px"><b>You paid a Versus stake that isn't recorded yet.</b><span class="muted">Your stake is safe in the escrow. Tap to record it${S.vsPending.kind === 'open' ? ', or cancel it in your wallet for a full refund' : ''}.</span><button class="btn y" data-act="vso-retry">Record my ${S.vsPending.kind === 'open' ? 'entry' : 'fight'}</button>${S.vsPending.kind === 'open' ? '<button class="btn alt" data-act="vso-abandon">Cancel it and get my stake back</button>' : ''}</section>` : ''}
${claimCard({ start: 0, phase: 'none' })}
<section class="card dark house-card"><span><b style="font-size:18px">Practice: the Brawl House is always open</b><br><span class="muted">No one waiting? Fight Brawl Fighters now with the NFTs you picked. Always free, just for fun, no prizes.</span></span><button class="btn y" data-act="house" ${sel.length === vsSize && !mine ? '' : 'disabled'}>Fight ${vsSize}v${vsSize}</button></section>
<section class="sec"><h2>Open entries from players</h2>
<div class="list">${vsOn.board.map(e => `<div class="item" style="grid-template-columns:minmax(0,1fr) auto"><span><span class="nm">Player</span> <span class="tag">${e.size}v${e.size}</span><br><span style="font-size:12px;font-weight:800">${stakeName(e.stake)} · power ${fmt(e.power)}</span></span>
<button class="btn" style="min-height:40px;font-size:14px" data-act="vso-take" data-id="${esc(e.id)}" ${all.length < e.size ? 'disabled' : ''}>${e.stake === 'free' ? 'Fight' : 'Fight · ' + priceOf(tierOf(e.stake))}</button></div>`).join('') || '<p class="card dark" style="margin:0">No players waiting right now. Post an entry: when someone takes it, the fight runs even if you\'ve left.</p>'}</div>
<p class="muted" style="margin:0">Taking an entry uses the NFTs you picked above. The fight is decided on the server, then played back here.</p></section>
${burnCard()}`;
}
// Versus stakes: free in the preview; once paid play is live, the tier prices in the chosen currency.
const vsStakes = () => CONFIG.versus.stakes.filter(st => st === 'free' || tierOf(st).cur === payCur());
const vsStakeNow = () => vsStakes().includes(vsStake) ? vsStake : vsStakes()[0];
// Pays a Versus stake (open or join) into the escrow in the tier's currency.
const payVs = (t, data) => isB(t) ? payToken(escrow.plsToWei(amtOf(t)), data, `the ${priceOf(t)} stake`) : sendTx(data, escrow.plsToWei(amtOf(t)), `the ${priceOf(t)} stake`);
async function vsoRecord(pend) {
  const r = pend.kind === 'open'
    ? await cloud.fn('vs_post', { size: pend.size, stake: pend.stake, keys: pend.keys, tx: pend.tx, ref: pend.ref })
    : await cloud.fn('vs_take', { id: pend.id, keys: pend.keys, tx: pend.tx });
  S.vsPending = null; persist();
  return r;
}
async function vsoPost() {
  const list = vsPicked(vsSize); if (!list) return toast(`Pick ${vsSize} NFT${vsSize > 1 ? 's' : ''} first.`);
  const stake = vsStakeNow(), t = stake === 'free' ? null : tierOf(stake);
  try {
    if (!t) { const r = await cloud.fn('vs_post', { size: vsSize, stake, keys: list.map(f => f.key) }); vsOn.mine = r.entry; }
    else {
      if (S.vsPending) return toast('Record or cancel your earlier paid stake first.');
      const ref = escrow.newRef(), tx = await payVs(t, escrow.vsOpenData(ref, t.chainTier));
      S.vsPending = { kind: 'open', tx, ref, size: vsSize, stake, keys: list.map(f => f.key) }; persist();
      try { vsOn.mine = (await vsoRecord(S.vsPending)).entry; }
      catch (e) { throw new Error(`Paid, but not recorded yet (${e.message}). Tap "Record my entry" to try again.`); }
    }
    toast('Entry posted. Waiting for a real player.'); onlineRefresh();
  } catch (e) { toast(e.message); }
  render();
}
async function vsoCancel(id) {
  const mine = vsOn.mine;
  try {
    if (mine?.paid?.ref) await sendTx(escrow.vsCancelData(mine.paid.ref), 0n, 'cancelling your offer');   // the escrow refunds the stake
    await cloud.fn('vs_cancel', { id }); vsOn.mine = null;
    toast(mine?.paid ? 'Cancelled. Your stake is back in the escrow: claim it below.' : 'Entry cancelled.'); claimState.at = 0; onlineRefresh();
  } catch (e) { toast(e.message); }
  render();
}
async function vsoRetry() {
  const p = S.vsPending; if (!p) return;
  try { const r = await vsoRecord(p); if (p.kind === 'open') { vsOn.mine = r.entry; toast('Entry recorded. Waiting for a real player.'); } else { vsOn.boardAt = 0; replay(r.match, 'B', 'Versus', { vs: { paid: { cur: tierOf(p.stake).cur, amt: amtOf(tierOf(p.stake)) }, payout: r.match.winner === 'B' ? r.payout : 0 } }); } }
  catch (e) { if (/already been used/.test(e.message)) { S.vsPending = null; persist(); } toast(e.message); }
  render();
}
async function vsoAbandon() {
  const p = S.vsPending; if (!p || p.kind !== 'open') return;
  try { await sendTx(escrow.vsCancelData(p.ref), 0n, 'cancelling your offer'); S.vsPending = null; persist(); claimState.at = 0; toast('Cancelled. Your stake is back in the escrow: claim it below.'); }
  catch (e) { toast(e.message); }
  render();
}
async function vsoTake(id) {
  const e = vsOn.board.find(x => x.id === id); if (!e) return toast('That entry was taken.');
  const list = vsPicked(e.size);
  if (!list) { vsSize = e.size; vsPick = vsPick ? vsPick.slice(0, e.size) : null; render(); return toast(`This is a ${e.size}v${e.size}: pick ${e.size} NFT${e.size > 1 ? 's' : ''} above, then tap Fight.`); }
  try {
    const t = e.stake === 'free' ? null : tierOf(e.stake);
    let r;
    if (!t) r = await cloud.fn('vs_take', { id, keys: list.map(f => f.key) });
    else {
      if (S.vsPending) return toast('Record or cancel your earlier paid stake first.');
      if (!e.ref) return toast('That entry is missing its escrow offer. Try another.');
      const tx = await payVs(t, escrow.vsJoinData(e.ref));
      S.vsPending = { kind: 'join', tx, id, stake: e.stake, keys: list.map(f => f.key) }; persist();
      try { r = await vsoRecord(S.vsPending); }
      catch (err) { throw new Error(`Paid, but not recorded yet (${err.message}). Tap "Record my fight" to try again.`); }
    }
    const paid = t ? { cur: t.cur, amt: amtOf(t) } : null;
    vsOn.boardAt = 0;
    replay(r.match, 'B', `Versus ${e.size}v${e.size}`, { vs: { paid, payout: r.match.winner === 'B' ? r.payout : 0 } });
  } catch (err) { toast(err.message); vsOnlineLoad(true); }
}

// ---------- versus ----------
const upFor = from => { const d = Math.floor((Date.now() - from) / 1e3); return Math.floor(d / 60) + ':' + String(d % 60).padStart(2, '0'); };
// Open entries from other players (computer-run until online play): a fresh
// set every few minutes. Entries you took disappear.
function vsBoard() {
  const slot = Math.floor(Date.now() / CONFIG.versus.boardMinutes / 6e4), R = rng('vs:' + slot), out = [];
  for (let i = 0; i < 6; i++) {
    const e = { id: slot + ':' + i, player: BOT_PLAYERS[Math.floor(R() * BOT_PLAYERS.length)], size: 1 + Math.floor(R() * 3), stake: CONFIG.versus.stakes[Math.floor(R() * CONFIG.versus.stakes.length)], k: 0.92 + R() * 0.16 };
    if (!S.vs.taken.includes(e.id)) out.push(e);
  }
  return out;
}
const snapOf = list => list.map(withStats).map(m => ({ f: JSON.parse(JSON.stringify(m.f)), s: m.s }));
function vsPicked(size) {
  const list = (vsPick || []).map(k => S.fighters[k]).filter(Boolean);
  return list.length === size ? list : null;
}
async function vsPost() {
  const list = vsPicked(vsSize);
  if (!list) return toast(`Pick ${vsSize} NFT${vsSize > 1 ? 's' : ''} first.`);
  const t = vsStake === 'free' ? null : tierOf(vsStake);
  if (t && !(await quoteOk())) return;
  if (t && !canPay(t)) return toast(`You need ${priceOf(t)} for this stake.`);
  const paid = t ? pay(t) : null;
  const now = Date.now(), wait = CONFIG.versus.waitSec;
  S.vs.open = { id: 'v' + now.toString(36), size: vsSize, stake: vsStake, paid, rate: px.rate, keys: list.map(f => f.key), snap: snapOf(list), power: teamPower(list), postedAt: now, matchAt: now + (wait[0] + Math.random() * (wait[1] - wait[0])) * 1e3 };
  persist(); toast('Entry posted. The fight starts as soon as a rival matches it.'); render();
}
function vsCancel() {
  const o = S.vs.open; if (!o) return;
  const paid = o.paid || (typeof o.stake === 'number' && o.stake ? { cur: 'BRAWL', amt: o.stake } : null);
  refund(paid); S.vs.open = null; persist(); toast(paid ? `Entry cancelled. ${paidLabel(paid)} refunded.` : 'Entry cancelled.'); render();
}
async function vsTake(id) {
  const e = vsBoard().find(x => x.id === id); if (!e) return toast('That entry was taken.');
  const list = vsPicked(e.size);
  if (!list) { vsSize = e.size; vsPick = vsPick ? vsPick.slice(0, e.size) : null; render(); return toast(`This is a ${e.size}v${e.size}: pick ${e.size} NFT${e.size > 1 ? 's' : ''} above, then tap Fight.`); }
  const t = e.stake === 'free' ? null : tierOf(e.stake);
  if (t && !(await quoteOk())) return;
  if (t && !canPay(t)) return toast(`You need ${priceOf(t)} for this stake.`);
  const paid = t ? pay(t) : null; S.vs.taken = [...S.vs.taken.slice(-50), e.id];
  vsFight({ size: e.size, stake: e.stake, paid, rate: px.rate, snap: snapOf(list), keys: list.map(f => f.key), power: teamPower(list) }, e.player, e.k);
}
// Runs a versus fight. Stakes are held when the entry is made; the pot of two
// stakes is split 75% to the winner, 10% burned, 15% treasury.
async function vsFight(entry, rivalName, k = 0.92 + Math.random() * 0.16) {
  const seed = `vs:${entry.id || entry.keys.join(',')}:${Date.now()}`;
  const list = entry.keys.map(x => S.fighters[x]).filter(Boolean);
  const [opp] = await botTeams(seed, 1, Math.round(entry.power * k), avgLevel(list), entry.size);
  if (rivalName) opp.player = rivalName;
  S.vs.open = null; persist();
  live?.arena?.destroy(); live = null;
  playBattle(list, opp, seed, res => {
    const won = res.winner === 'A', r = rewardTeam(won, list);
    let payout = 0;
    if (entry.paid) { const t = tierOf(entry.stake); payout = Math.round(settlePot(t, 2, [entry.paid], entry.rate || FEES.testPlsPerBrawl)); if (won) S.brawl += payout; }
    S.last = { won, points: 0, xp: r.xp, rounds: res.rounds, opp: opp.player, title: `Versus ${entry.size}v${entry.size}`, mvp: mvpFor(res, won), levelUps: r.ups, vs: { paid: entry.paid || null, payout } };
    persist(); view = 'results'; render();
  });
}
// Your posted entry gets matched (computer-run rival until online play).
function vsTick() {
  if (cloud.signedIn()) { if (view === 'versus' || vsOn.mine) vsOnlineLoad(); return; }
  const o = S.vs.open;
  document.querySelectorAll('.cd-up').forEach(el => (el.textContent = upFor(Number(el.dataset.from))));
  if (!o || live || Date.now() < o.matchAt) return;
  const name = BOT_PLAYERS[Math.floor(Math.random() * BOT_PLAYERS.length)];
  toast(`${name} matched your ${o.size}v${o.size}. Fight!`);
  vsFight(o, name);
}

// ---------- tournaments ----------
const clock = ms => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
function left(to) {
  const d = Math.max(0, to - Date.now()), h = Math.floor(d / 36e5), m = Math.floor(d / 6e4) % 60, sec = Math.floor(d / 1e3) % 60;
  return (h ? h + ':' : '') + String(m).padStart(2, '0') + ':' + String(sec).padStart(2, '0');
}
function podFor(id, e) {
  const k = id + ':' + e.eid;
  if (podCache[k] && podCache[k] !== 'loading') return podCache[k];
  if (!podCache[k]) { podCache[k] = 'loading'; playPod(id, e).then(r => { podCache[k] = r; if (!live) render(); }); }
  return null;
}
// Index of an entry among your entries in the same tier (for matching leftovers).
function tierIdx(list, e) { const t = e.tier || 'bronze', same = list.filter(x => (x.tier || 'bronze') === t); return [same.indexOf(e), same.length, t]; }
function entryCard(tn, e, i, n) {
  const names = e.snap.map(m => esc(m.f.name)).join(', '), tier = tierOf(e.tier), title = esc(e.podName || 'Entry ' + (i + 1)) + ` <span class="tag">${tier.name}</span>`;
  const [ti, tn2, tk] = tierIdx(S.tour[tn.id]?.entries || [], e);
  if (tn.phase === 'entry') return `<div class="card"><b>${title}</b> · power ${e.power}<div class="muted">${names}</div><p class="muted" style="margin:6px 0 0">Matched with other players' pods when entries close at ${clock(tn.entryEnds)}.</p></div>`;
  if (isUnmatched(tn.id, ti, tn2, tk)) return `<div class="card"><b>${title}</b> · couldn't be matched with other pods<div class="muted">${names}</div><p style="margin:6px 0 0;font-weight:800">Your ${e.paid ? paidLabel(e.paid) : 'entry'} is refunded.</p></div>`;
  const pd = podFor(tn.id, e);
  if (!pd) return `<div class="card"><b>${title}</b><p class="muted" style="margin:4px 0 0">Matching your pod…</p></div>`;
  const open = tn.roundsOpen, st = open ? pd.rounds[open - 1] : { pts: [0, 0, 0, 0], wins: [0, 0, 0, 0] };
  const order = [0, 1, 2, 3].sort((a, b) => st.pts[b] - st.pts[a] || st.wins[b] - st.wins[a] || a - b);
  return `<div class="card" style="display:flex;flex-direction:column;gap:6px"><div><b>${title}</b> · ${names}</div>
<div class="table"><div class="tr head"><span>#</span><span>Player</span><span class="n">Won</span><span class="n">Pts</span></div>
${order.map((t, k) => `<div class="tr ${t === 0 ? 'me' : ''}"><b>${k + 1}</b><span><b>${esc(pd.teams[t].player)}</b><br><span style="font-size:12px">power ${pd.teams[t].power}</span></span><span class="n">${st.wins[t]}</span><span class="n">${st.pts[t]}</span></div>`).join('')}</div>
${[0, 1, 2].map(r => { const m = pd.rounds[r].matches.find(x => x.a === 0 || x.b === 0), opp = pd.teams[m.a === 0 ? m.b : m.a].player;
  return r < open ? `<div class="kv"><span>Round ${r + 1} vs ${esc(opp)}: <b>${m.w === 0 ? 'won' : 'lost'}</b></span><button class="chip" data-act="watch" data-id="${tn.id}" data-e="${e.eid}" data-r="${r}">Watch</button></div>`
    : `<div class="kv"><span>Round ${r + 1} vs ${esc(opp)}</span><b>${clock(tn.roundAt(r))}</b></div>`; }).join('')}
${tn.phase === 'cooldown' ? `<p class="card dark" style="margin:0;font-weight:800">You finished ${ord(pd.place + 1)}: +${B(tourPrize(tier, pd.place, e.rate || FEES.testPlsPerBrawl))}</p>` : ''}
</div>`;
}
async function enterTourney(podId, checked = false) {
  if (cloud.signedIn()) return enterTourneyOnline(podId);
  const tn = tourneyAt(), p = pods().find(x => x.id === podId);
  if (tn.phase !== 'entry') return toast('Entries are closed. The next tournament opens at ' + clock(tn.nextStart) + '.');
  if (!p || p.f.length !== POD) return toast(`A pod needs exactly ${POD} NFTs. Edit it first.`);
  if (p.f.some((x, i) => p.f.some((y, j) => j > i && sameNFT(x, y)))) return toast(`${p.name} has two copies of the same NFT. Edit it first.`);
  if (!checked && !(await quoteOk())) return false;
  const tier = curTier();
  if (!canPay(tier)) return toast(`You need ${priceOf(tier)} to enter ${tier.name}.`);
  const rec = S.tour[tn.id] || (S.tour[tn.id] = { entries: [] });
  if (rec.entries.some(e => e.podId === p.id || e.keys.some(k => p.keys.includes(k)))) return toast(`${p.name} is already entered in this tournament.`);
  const paid = pay(tier);
  const snap = p.f.map(withStats).map(m => ({ f: JSON.parse(JSON.stringify(m.f)), s: m.s }));
  rec.entries.push({ eid: `${S.wallet || 'guest'}-${Date.now().toString(36)}`, podId: p.id, podName: p.name, tier: tier.id, paid, rate: px.rate, keys: [...p.keys], snap, power: teamPower(p.f), settled: false });
  persist(); toast(`${p.name} entered${paidLabel(paid) ? ` in ${tier.name} (${paidLabel(paid)})` : ''}. Matching starts at ${clock(tn.entryEnds)}.`); render();
}
const tourOn = { at: 0, tickAt: 0, entries: {}, matches: {} };
function tourOnlineLoad(tn) {
  const now = Date.now();
  if (now - tourOn.tickAt > 60e3) { tourOn.tickAt = now; cloud.tick().catch(() => {}); }
  if (now - tourOn.at < 15e3) return;
  tourOn.at = now;
  retryPending(tn);
  const ids = [0, 1, 2, 3, 4, 5, 6, 7].map(i => tn.start - i * 3 * 3600e3);
  cloud.myTour(ids).then(async list => {
    const by = {}; list.forEach(e => (by[e.tournament_id] = [...(by[e.tournament_id] || []), e]));
    const ms = {}; for (const t of Object.keys(by)) if (by[t].some(e => e.status !== 'entered')) ms[t] = await cloud.tourMatches(Number(t)).catch(() => []);
    const ch = JSON.stringify([by, ms]) !== JSON.stringify([tourOn.entries, tourOn.matches]);
    tourOn.entries = by; tourOn.matches = ms;
    if (ch && view === 'tour' && !live) render();
  }).catch(() => {});
}
function entryCardOnline(tn, e) {
  const tier = tierOf(e.tier), names = e.snap.map(m => esc(m.f.name)).join(', ');
  const head = `<b>${esc(e.pod_name || 'Pod')}</b> <span class="tag">${tier.name}</span>${paidLabel(e.paid) ? ` <span class="muted">· ${paidLabel(e.paid)}</span>` : ''}<div class="muted">${names}</div>`;
  if (e.status === 'entered') return `<div class="card">${head}<p class="muted" style="margin:6px 0 0">Matched with other players' pods when entries close at ${clock(tn.entryEnds)}.</p></div>`;
  if (e.status === 'out') return `<div class="card">${head}<p style="margin:6px 0 0"><b>Sat out this tournament.</b> Pods are paired in twos with other players' pods, and this was the last pod entered without an opponent.${e.paid ? ` Your full ${P(e.paid.amt)} comes back when the tournament is paid out: claim it from the winnings button.` : ''}</p></div>`;
  const ms = (tourOn.matches[e.tournament_id] || []).filter(m => m.a_entry === e.id || m.b_entry === e.id);
  const rows = [1, 2, 3].map(r => {
    const m = ms.find(x => x.round === r), at = tn.playStarts + (r - 1) * 20 * 6e4;
    if (!m) return `<div class="kv"><span>Round ${r}</span><b>at ${clock(at)}</b></div>`;
    const meA = m.a_entry === e.id, won = (m.winner === 'A') === meA, opp = (meA ? m.b_label : m.a_label) || 'Rival';
    const money = !e.paid ? '' : !(meA ? m.b_entry : m.a_entry) ? ` · ${P(stakeOf(tier))} stake back (computer pod, win or lose)` : won ? ` · +${P(stakeOf(tier) * 2)}` : '';
    return `<div class="kv"><span>Round ${r} vs ${esc(opp)}: <b style="color:${won ? 'var(--y)' : 'var(--r)'}">${won ? 'Won' : 'Lost'}</b>${money}</span><button class="chip" data-act="tour-watch" data-t="${e.tournament_id}" data-m="${esc(m.id)}" data-e="${esc(e.id)}">Watch</button></div>`;
  }).join('');
  const final = ms.length >= 3 && e.place !== null ? `<p style="margin:6px 0 0;font-weight:800">Finished ${ord(e.place + 1)}${realCounts(tn)[e.tier] ? ' of ' + realCounts(tn)[e.tier] : ''} · ${e.points} pts · ${e.status === 'refunded' ? 'not paid out: take your entry back from the escrow' : e.payout > 0 ? P(e.payout) + ' won' + (e.status === 'settled' ? ', ready to claim' : ' (paid out when the hour ends)') : e.paid ? 'no winnings' : 'free entry'}</p>` : '';
  return `<div class="card">${head}${rows}${final}</div>`;
}
function tourHistOnline(tn) {
  const old = Object.entries(tourOn.entries).filter(([t]) => Number(t) !== tn.start).flatMap(([, l]) => l).filter(e => e.status === 'settled').slice(-8).reverse();
  if (!old.length) return '';
  return `<section class="card"><h2 style="font-size:20px">Your results</h2>${old.map(e => `<div class="kv"><span>${clock(Number(e.tournament_id))} · ${tierOf(e.tier).name} · ${esc(e.pod_name || 'Pod')}</span><b>${(e.place != null ? ord(e.place + 1) : null) ?? '–'}${e.payout > 0 ? ' · +' + fmt(e.payout) : ` · ${e.points ?? 0} pts`}</b></div>`).join('')}</section>`;
}
// ---------- PLS escrow: pay entries, keep track of unrecorded payments, claim winnings ----------
const PENDING_KEY = 'brawl.pending.entries';
const pendingAll = () => { try { return JSON.parse(localStorage.getItem(PENDING_KEY) || '[]'); } catch { return []; } };
const pendingSet = l => { try { localStorage.setItem(PENDING_KEY, JSON.stringify(l.slice(-30))); } catch {} };
const hex = n => '0x' + BigInt(n).toString(16);
// Chain reads. Calls made in the same moment go out together as one JSON-RPC batch (the Pools page makes
// about 15 at once, which public RPCs may refuse one by one). A busy or failed RPC is retried, then the
// next one in CONFIG.rpcFallbacks is tried. A call the chain itself rejects (a revert) fails straight away.
const RPCS = [FEES.escrow.rpc, ...(CONFIG.rpcFallbacks || [])];
let rpcQ = [], rpcT = 0, rpcAt = 0;
function readRpc(method, params) {
  return new Promise((res, rej) => { rpcQ.push({ method, params, res, rej }); if (!rpcT) rpcT = setTimeout(rpcFlush, 0); });
}
function rpcFlush() { rpcT = 0; while (rpcQ.length) rpcSend(rpcQ.splice(0, 40), 0); }
async function rpcSend(batch, attempt) {
  const url = RPCS[(rpcAt + attempt) % RPCS.length];
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(12000),
      body: JSON.stringify(batch.map((q, id) => ({ jsonrpc: '2.0', id, method: q.method, params: q.params }))) });
    if (!r.ok) throw new Error('RPC answered ' + r.status);
    const j = await r.json(), got = new Map((Array.isArray(j) ? j : [j]).map(x => [x.id, x])), missing = [];
    batch.forEach((q, i) => { const x = got.get(i); if (!x || (x.error && /rate|limit|busy|timeout|too many/i.test(x.error.message || ''))) missing.push(q); else if (x.error) q.rej(new Error(x.error.message || 'RPC error')); else q.res(x.result); });
    if (missing.length) throw Object.assign(new Error('RPC left some calls unanswered'), { left: missing });
    if (attempt) rpcAt = (rpcAt + attempt) % RPCS.length;   // stick with the RPC that answered
  } catch (e) {
    const left = e.left || batch;
    if (attempt >= RPCS.length * 2) return left.forEach(q => q.rej(e));
    await new Promise(r => setTimeout(r, 300 * (attempt + 1)));
    return rpcSend(left, attempt + 1);
  }
}
async function payProvider() {
  let prov = await wallet.signer(S.wallet);
  if (!prov) { const a = await wallet.connect(); if (a.toLowerCase() !== S.wallet.toLowerCase()) throw new Error(`Pick the wallet that holds ${S.wallet.slice(0, 6)}…${S.wallet.slice(-4)}.`); prov = wallet.lastProvider; }
  const id = await prov.request({ method: 'eth_chainId' }).catch(() => null);
  if (id && parseInt(id, 16) !== FEES.escrow.chainId) await prov.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hex(FEES.escrow.chainId) }] });
  return prov;
}
// What the escrow's refusals mean, in plain words (keyed by the contract's error codes).
const SELS = { NoToken: '0x79d93f49', BadOffer: '0x9f5ae794', SelfMatch: '0x8eb30e70', TransferFailed: '0x90b8ec18' };
const ESCROW_ERRORS = { '0xb8d36c1b': 'Entries for this tournament are closed.', '0x49986e73': 'The entry price changed (each extra pod costs 10% more). Refresh and try again.', '0x21a9b143': 'That tier is not open.',
  '0x5fb01790': "That isn't a tournament start time.", '0xac0292f0': 'That entry was already paid.', '0x969bf728': 'Nothing to claim or refund there.',
  '0x560ff900': 'That pot has already been paid out.', '0x085de625': 'Too early: refunds open 24 hours after the tournament starts.',
  [SELS.NoToken]: '$BRAWL entries are not open yet.', [SELS.BadOffer]: 'That Versus entry is no longer open.', [SELS.SelfMatch]: "You can't take your own Versus entry.",
  [SELS.TransferFailed]: 'The $BRAWL transfer failed. Check your balance and try again.' };
async function sendTx(data, valueWei, what, to = FEES.escrow.address) {
  const prov = await payProvider();
  const call = { from: S.wallet, to, value: hex(valueWei), data };
  // Dry run first: catches a refusal before the wallet opens, and sets gas for wallets that don't estimate it.
  let gas;
  try { gas = await readRpc('eth_estimateGas', [call]); }
  catch (e) {
    const code = (String(e.message).match(/0x[0-9a-f]{8}/i) || [])[0];
    if (code && ESCROW_ERRORS[code.toLowerCase()]) throw new Error(ESCROW_ERRORS[code.toLowerCase()]);
    if (/insufficient funds/i.test(e.message)) throw new Error(`Not enough PLS in your wallet for ${what} and gas.`);
  }
  if (gas) call.gas = hex(BigInt(gas) * 3n / 2n + 30000n);   // margin: estimates can undercount $BRAWL's burn on transfer; unused gas is not charged
  toast(`Confirm ${what} in your wallet…`, 8000);
  const tx = await prov.request({ method: 'eth_sendTransaction', params: [call] });
  toast('Waiting for PulseChain to confirm…', 20000);
  for (let i = 0; i < 45; i++) {
    const rc = await readRpc('eth_getTransactionReceipt', [tx]).catch(() => null);
    if (rc) { if (rc.status !== '0x1') throw new Error(`${what[0].toUpperCase() + what.slice(1)} failed on PulseChain. No PLS was taken apart from gas.`); return tx; }
    await new Promise(r => setTimeout(r, 2000));
  }
  return tx;   // not confirmed yet: the server will check it when asked
}
// Records a paid entry with the server. Keeps the payment in the pending list until the server accepts it.
async function recordPaid(item) {
  const r = await cloud.fn('tour_enter', { tier: item.tier, pod_id: item.podId, pod_name: item.podName, keys: item.keys, tx: item.tx });
  pendingSet(pendingAll().filter(x => x.tx !== item.tx));
  return r;
}
// Retries payments the server hasn't recorded yet (lost connection, slow block). Called while the tournament screen is open.
let retrying = false;
async function retryPending(tn) {
  if (retrying || !cloud.signedIn()) return; retrying = true;
  try {
    for (const it of pendingAll().filter(x => x.start === tn.start && tn.phase === 'entry')) {
      try { const r = await recordPaid(it); tourOn.entries[tn.start] = [...(tourOn.entries[tn.start] || []), r.entry]; toast(`${it.podName}: your payment is now recorded.`); }
      catch (e) { if (/already been used/.test(e.message)) pendingSet(pendingAll().filter(x => x.tx !== it.tx)); }
    }
  } finally { retrying = false; }
}
const claimState = { at: 0, wei: 0n, busy: false };
function claimLoad() {
  if (!FEES.paidLive || !S.wallet || Date.now() - claimState.at < 30e3) return;
  claimState.at = Date.now();
  readRpc('eth_call', [{ to: FEES.escrow.address, data: escrow.creditData(S.wallet) }, 'latest']).then(h => { const w = BigInt(h || '0x0'); if (w !== claimState.wei) { claimState.wei = w; if (!live) render(); } }).catch(() => {});
  if (FEES.brawlLive) readRpc('eth_call', [{ to: FEES.escrow.address, data: escrow.creditTokenData(S.wallet) }, 'latest']).then(h => { const w = BigInt(h || '0x0'); if (w !== (claimState.tok || 0n)) { claimState.tok = w; if (!live) render(); } }).catch(() => {});
}
// Pays a $BRAWL amount into the escrow: approves it first if needed, then sends `data`.
async function payToken(wei, data, what) {
  const al = BigInt(await readRpc('eth_call', [{ to: FEES.token, data: escrow.allowanceData(S.wallet, FEES.escrow.address) }, 'latest']).catch(() => '0x0') || '0x0');
  if (al < wei) await sendTx(escrow.approveData(FEES.escrow.address, wei), 0n, 'allowing the escrow to take the $BRAWL', FEES.token);
  return sendTx(data, 0n, what);
}
function claimCard(tn) {
  if (!FEES.paidLive || !S.wallet) return '';
  claimLoad();
  const lost = pendingAll().filter(x => x.start !== tn.start || tn.phase !== 'entry');
  const refundable = Object.values(tourOn.entries).flat().filter(e => e.status === 'refunded' && e.paid?.tx);
  const refundRows = [...new Map([...refundable.map(e => [Number(e.tournament_id) + ':' + e.tier, { start: Number(e.tournament_id), tier: e.tier }]), ...lost.map(x => [x.start + ':' + x.tier, { start: x.start, tier: x.tier }])]).values()];
  if (!claimState.wei && !claimState.tok && !refundRows.length) return '';
  return `<section class="card" style="display:flex;flex-direction:column;gap:8px"><h2 style="font-size:20px">Your winnings in the escrow</h2>
${claimState.wei ? `<div class="kv"><span>PLS winnings and refunds ready to withdraw</span><b>${P(escrow.weiToPls(claimState.wei))}</b></div><button class="btn y" data-act="claim" ${claimState.busy ? 'disabled' : ''}>Claim ${P(escrow.weiToPls(claimState.wei))}</button>` : ''}
${claimState.tok ? `<div class="kv"><span>$BRAWL winnings and refunds ready to withdraw (1% burns on the way out)</span><b>${money(escrow.weiToPls(claimState.tok), 'BRAWL')}</b></div><button class="btn y" data-act="claim-token" ${claimState.busy ? 'disabled' : ''}>Claim ${money(escrow.weiToPls(claimState.tok), 'BRAWL')}</button>` : ''}
${refundRows.map(r => { const ready = Date.now() >= r.start + 24 * 3600e3;
  return `<div class="kv"><span>${clock(r.start)} · ${tierOf(r.tier).name}: this pot wasn't paid out, so your entry can be taken back${ready ? '' : ' from ' + new Date(r.start + 24 * 3600e3).toLocaleString()}.</span>${ready ? `<button class="chip" data-act="refund" data-s="${r.start}" data-t="${esc(r.tier)}">Take back</button>` : ''}</div>`; }).join('')}
</section>`;
}
async function claimNow() {
  claimState.busy = true; render();
  try { await sendTx(escrow.claimData(), 0n, 'the claim'); claimState.at = 0; claimState.wei = 0n; toast('Claimed. The PLS is in your wallet.'); }
  catch (e) { toast(e.message || 'Claim cancelled.'); }
  claimState.busy = false; claimState.at = 0; render();
}
async function claimTokenNow() {
  claimState.busy = true; render();
  try { await sendTx(escrow.claimTokenData(), 0n, 'the claim'); claimState.tok = 0n; toast('Claimed. The $BRAWL is in your wallet.'); }
  catch (e) { toast(e.message || 'Claim cancelled.'); }
  claimState.busy = false; claimState.at = 0; render();
}
async function refundNow(start, tierId) {
  const t = FEES.allTiers.find(x => x.id === tierId); if (!t) return;
  try { await sendTx(escrow.refundData(start / 1000, t.chainTier), 0n, 'the refund'); pendingSet(pendingAll().filter(x => !(x.start === start && x.tier === tierId))); claimState.at = 0; toast('Refund credited. Tap Claim to withdraw it.'); }
  catch (e) { toast(e.message || 'Refund cancelled.'); }
  render();
}

async function enterTourneyOnline(podId) {
  const tn = tourneyAt(), p = pods().find(x => x.id === podId), tier = curTier();
  if (tn.phase !== 'entry') return toast('Entries are closed. The next tournament opens at ' + clock(tn.nextStart) + '.');
  if (!p || p.f.length !== POD) return toast(`A pod needs exactly ${POD} NFTs. Edit it first.`);
  try {
    let r;
    if (amtOf(tier)) {
      // Paid tier: pay the escrow from the player's wallet first, then record the entry.
      if (pendingAll().some(x => x.podId === p.id && x.start === tn.start)) return toast('That pod already has a payment waiting to be recorded. Keep this page open.');
      const ref = escrow.newRef();
      // The contract sets the price (+10% for each extra pod), so ask it rather than guess.
      let wei = escrow.plsToWei(podPrice(tier, myPaidPods(tn, tier)));
      try { wei = BigInt(await readRpc('eth_call', [{ to: FEES.escrow.address, data: escrow.nextPriceData(tn.start / 1000, tier.chainTier, S.wallet) }, 'latest'])); } catch {}
      const tx = isB(tier)
        ? await payToken(wei, escrow.enterTokenData(tn.start / 1000, tier.chainTier, ref), `the ${money(escrow.weiToPls(wei), 'BRAWL')} entry`)
        : await sendTx(escrow.enterData(tn.start / 1000, tier.chainTier, ref), wei, `the ${P(escrow.weiToPls(wei))} entry`);
      const item = { tx, ref, start: tn.start, tier: tier.id, podId: p.id, podName: p.name, keys: p.keys };
      pendingSet([...pendingAll(), item]);
      try { r = await recordPaid(item); }
      catch (e) { throw new Error(`Paid, but not recorded yet (${e.message}). It will retry automatically while this page is open.`); }
    } else r = await cloud.fn('tour_enter', { tier: tier.id, pod_id: p.id, pod_name: p.name, keys: p.keys });
    tourOn.entries[tn.start] = [...(tourOn.entries[tn.start] || []), r.entry]; cloudLive.countsAt = 0;
    toast(`${p.name} entered${paidLabel(r.entry.paid) ? ` in ${tier.name} (${paidLabel(r.entry.paid)})` : ''}. Matching starts at ${clock(tn.entryEnds)}.`);
    onlineRefresh();
  } catch (e) { toast(e.message); }
  render();
}
// Real pod counts per tier for a tournament (public, no sign-in needed).
function realCounts(tn) {
  if (!cloud.enabled()) return {};
  if (Date.now() - cloudLive.countsAt > 30e3) { cloudLive.countsAt = Date.now(); cloud.tourCounts(tn.start).then(c => { const ch = JSON.stringify(c) !== JSON.stringify(cloudLive.counts[tn.id]); cloudLive.counts[tn.id] = c; if (ch && view === 'tour' && !live) render(); }).catch(() => {}); }
  return cloudLive.counts[tn.id]?.pods || {};
}
const realPlayers = tn => cloudLive.counts[tn.id]?.players || {};
const ord = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
const sumOf = o => Object.values(o).reduce((a, n) => a + (Number(n) || 0), 0);
function podsCard(tn, entered) {
  const list = pods(), canNew = freeFighters().length >= POD, open = tn.phase === 'entry';
  const mineAll = S.tour[tn.id]?.entries || [], tier = curTier();
  const rc = realCounts(tn), fld = { total: sumOf(rc) };
  const ready = list.filter(p => p.f.length === POD && !entered.has(p.id));
  const opens = `Entries open ${clock(tn.nextStart)} · <span class="cd" data-to="${tn.nextStart}">${left(tn.nextStart)}</span>`;
  const enterBtn = p => {
    if (open && entered.has(p.id)) return `<button class="btn alt" disabled style="color:var(--y);border-color:var(--y)">✓ Entered · ${esc(entered.get(p.id))}</button>`;
    if (!open) return `<button class="btn" disabled>${opens}</button>`;
    if (entered.has(p.id)) return '';
    return `<button class="btn" data-act="tour-enter" data-p="${esc(p.id)}" ${p.f.length !== POD || !canPay(tier) ? 'disabled' : ''}>${FEES.paidLive ? `Enter ${tier.name} · ${amtOf(tier) ? money(podPrice(tier, myPaidPods(tn, tier)), tier.cur) : 'Free'}` : 'Enter tournament · Free'}</button>`;
  };
  // Each pod is drawn as a glass capsule with one tube per NFT, the tube's liquid in the fighter's class colour.
  const TUBE = { Warrior: '#00def9', Mage: '#ac0ded', Assassin: '#f40b74', Tank: '#4736f8' };
  const tube = (f, i) => f
    ? `<div class="tube" style="--c:${TUBE[f.cls] || '#00def9'};--d:${i * .7}s"><div class="glass"><div class="liquid"></div><i class="bub"></i><i class="bub b2"></i><i class="bub b3"></i><div class="spec">${pic(f)}</div></div><span class="tn" title="${esc(f.name)} · ${esc(f.collection)} · ${f.cls}">${esc(f.name)}</span><span class="tc">${f.cls}</span></div>`
    : `<div class="tube none"><div class="glass"><div class="liquid"></div><div class="spec"><span>Empty</span></div></div><span class="tn">Empty</span><span class="tc">&nbsp;</span></div>`;
  const status = p => open && entered.has(p.id) ? `<span class="pod-st on">✓ Entered · ${esc(entered.get(p.id))}</span>`
    : open ? '' : `<span class="pod-st">${opens}</span>`;
  const row = p => `<article class="pod${open && entered.has(p.id) ? ' in' : ''}">
  <div class="pod-top"><b>${esc(p.name)}</b><span class="pod-pw">⚡ ${teamPower(p.f)}</span></div>
  <div class="pod-tubes">${[0, 1, 2].map(i => tube(p.f[i], i)).join('')}</div>
  <div class="pod-base">
    ${status(p)}${open && !entered.has(p.id) ? enterBtn(p) : ''}
    ${p.f.length === POD ? '' : `<span class="pod-st warn">Needs ${POD} NFTs to enter</span>`}
    <div class="pod-act"><button class="chip" data-act="pod-edit" data-p="${esc(p.id)}">Edit</button><button class="chip" data-act="pod-del" data-p="${esc(p.id)}">Delete</button></div>
  </div>
</article>`;
  const banner = open
    ? `<div class="card dark" style="display:flex;justify-content:space-between;align-items:center;gap:8px"><span><span class="pulse-dot"></span><b>${fmt(fld.total)} pod${fld.total === 1 ? '' : 's'} entered</b> by players so far<br><span class="muted">${entered.size} of them yours · entries close in <span class="cd" data-to="${tn.entryEnds}">${left(tn.entryEnds)}</span></span></span></div>`
    : `<div class="card dark"><b>${fmt(fld.total)} pod${fld.total === 1 ? '' : 's'}</b> from players are in the ${clock(tn.start)} tournament${tn.phase === 'play' ? ' (playing now)' : ' (finished)'}.<br><span class="muted">Next tournament: ${opens}</span></div>`;
  return `<section class="sec"><div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap"><h2>Your pods (${list.length}/${maxPods()})</h2>${canNew && list.length ? '<button class="btn-pod" data-act="pod-new"><span class="plus">+</span>New pod</button>' : ''}</div>
${banner}
${open && ready.length > 1 && !amtOf(tier) ? `<button class="btn y" style="width:100%" data-act="tour-enter-all">Enter all ${ready.length} pods · Free</button>` : ''}
${list.length ? `<div class="pods">${list.map(row).join('')}</div>` : (canNew ? `<button class="btn-pod big" data-act="pod-new"><span class="plus">+</span><span>Build a pod<small>Pick ${POD} NFT fighters, then enter the tournament</small></span></button>` : `<p class="card" style="margin:0">${fighters().length >= POD ? `Build a pod of ${POD} NFTs, then enter it.` : `You need at least ${POD} NFT fighters to build a pod. Register more in Roster.`}</p>`)}
<p class="muted" style="margin:0">Enter each pod yourself while entries are open (the first hour of each 3-hour cycle). Every pod is matched with other players' pods when entries close${FEES.paidLive ? "; a pod that can't be matched is refunded" : ''}.</p></section>`;
}

// Pays out finished tournaments: refunds, prizes, XP, Cup wins.
async function settle() {
  const now = Date.now(); let changed = false;
  for (const [id, rec] of Object.entries(S.tour)) {
    const tn = tourneyById(Number(id));
    if (now < tn.playEnds) continue;
    for (const [i, e] of rec.entries.entries()) {
      if (e.settled) continue;
      e.settled = true; changed = true;
      const when = new Date(tn.start).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });
      const team = e.snap.map(m => m.f.name).join(', ');
      const [ti, tn2, tk] = tierIdx(rec.entries, e), tier = tierOf(e.tier);
      const paid = e.paid || { cur: 'BRAWL', amt: T.podEntry };   // entries from before tiers
      if (isUnmatched(Number(id), ti, tn2, tk)) { refund(paid); S.tourHist.unshift({ when, team, refund: true }); continue; }
      const pd = await playPod(Number(id), e);
      const rate = e.rate || FEES.testPlsPerBrawl;   // price locked when the entry was paid
      settlePot(tier, CONFIG.podSize, [paid], rate);
      pd.payout = tourPrize(tier, pd.place, rate);
      S.brawl += pd.payout;
      pd.rounds.forEach(rd => { const m = rd.matches.find(x => x.a === 0 || x.b === 0), won = m.w === 0;
        e.keys.forEach(k => { const f = S.fighters[k]; if (!f) return;
          f.xp += won ? CONFIG.xp.win : CONFIG.xp.loss; won ? f.wins++ : f.losses++;
          while (f.xp >= CONFIG.xpPerLevel && f.level < CONFIG.maxLevel) { f.xp -= CONFIG.xpPerLevel; f.level++; }
          if (won) cupWin(f); });
        won ? S.stats.wins++ : S.stats.losses++; });
      S.stats.pods++; if (pd.place === 0) S.stats.podWins++;
      S.tourHist.unshift({ when, team: tier.name + ' · ' + team, place: pd.place, payout: pd.payout });
    }
    if (rec.entries.every(e => e.settled) && Number(id) < tourneyAt(now).id) delete S.tour[id];
  }
  if (changed) { S.tourHist = S.tourHist.slice(0, 30); persist(); toast('Tournament results paid out.'); if (!live) render(); }
}
async function watchRound(id, eid, r) {
  const e = S.tour[id]?.entries.find(x => x.eid === eid); if (!e) return;
  const pd = await playPod(Number(id), e), m = pd.rounds[r].matches.find(x => x.a === 0 || x.b === 0);
  const meA = m.a === 0, other = pd.teams[meA ? m.b : m.a];
  const A = meA ? e.snap : other.snap, Bs = meA ? other.snap : e.snap;
  // always show "you" at the bottom: swap sides in the replay when needed
  const res = meA ? m.res : flip(m.res);
  live = { res, A: meA ? A : Bs, B: meA ? Bs : A, opp: other.player, i: 0, speed: 1, onDone: () => {
    const won = m.w === 0;
    S.last = { won, points: won ? 3 : 1, xp: 0, rounds: m.res.rounds, opp: other.player, title: `Tournament ${clock(tourneyById(Number(id)).start)} · round ${r + 1}`, mvp: mvpFor(res, won), levelUps: [], tour: true, round: r + 1 };
    view = 'results'; render();
  } };
  view = 'battle'; render(); step();
}
// Replays a fight the server already ran: same seed + same snapshots = same fight.
function replay(m, side, title, extra = {}) {
  const r0 = simulate(m.a_snap, m.b_snap, m.seed);
  if (r0.winner !== m.winner) console.warn('Replay differs from server result', m.id);
  const mineA = side === 'A', res = mineA ? r0 : flip(r0);
  const A = mineA ? m.a_snap : m.b_snap, Bs = mineA ? m.b_snap : m.a_snap;
  const opp = (mineA ? m.b_label : m.a_label) || 'Rival player';
  live = { res, A, B: Bs, opp, i: 0, speed: 1, onDone: () => {
    const won = res.winner === 'A';
    S.last = { won, points: extra.tour ? (won ? 3 : 1) : 0, xp: won ? CONFIG.xp.win : CONFIG.xp.loss, rounds: r0.rounds, opp, title, mvp: mvpFor(res, won), levelUps: [], tour: extra.tour, round: extra.round, vs: extra.vs, online: true };
    persist(); view = 'results'; render();
    onlineRefresh(); cloudMerge().catch(() => {});
  } };
  view = 'battle'; render(); step();
}
function flip(res) {
  const sw = id => (id[0] === 'A' ? 'B' : 'A') + id.slice(1);
  return { ...res, winner: res.winner === 'A' ? 'B' : 'A',
    units: res.units.map(u => ({ ...u, id: sw(u.id), side: u.side === 'A' ? 'B' : 'A' })),
    events: res.events.map(ev => ({ ...ev, actor: sw(ev.actor), hits: ev.hits.map(h => ({ ...h, target: sw(h.target) })), hp: Object.fromEntries(Object.entries(ev.hp).map(([k, v]) => [sw(k), v])) })),
    mvp: res.mvp ? { ...res.mvp, id: sw(res.mvp.id) } : null };
}

// ---------- wallet & registration ----------
// Disconnecting puts this wallet's fighters, team and pods aside (on this device),
// so connecting the same wallet later brings back their levels and XP.
async function disconnectWallet() {
  const a = S.wallet; if (!a) return;
  if (S.vs.open) { refund(S.vs.open.paid); S.vs.open = null; }
  const mine = fighters().filter(f => !f.demo);
  S.stash = S.stash || {};
  S.stash[a] = { fighters: Object.fromEntries(mine.map(f => [f.key, f])), team: S.team.filter(k => !S.fighters[k]?.demo), pods: S.pods };
  mine.forEach(f => delete S.fighters[f.key]);
  S.team = S.team.filter(k => S.fighters[k]); S.pods = []; vsPick = null;
  S.wallet = null;
  await wallet.disconnect(); await cloud.signOut();
  persist(); view = 'home'; render(); window.scrollTo(0, 0);
  toast('Wallet disconnected. Connect it again any time: your fighters keep their levels.');
}
async function useWallet(addr) {
  guestEnd();
  S.wallet = addr.toLowerCase(); WORTH.seen(S.wallet);
  const st = S.stash?.[S.wallet];
  if (st) { Object.assign(S.fighters, st.fighters); S.team = [...new Set([...st.team, ...S.team])].filter(k => S.fighters[k]).slice(0, 3); S.pods = st.pods || []; delete S.stash[S.wallet]; }
  persist();
  view = 'roster'; await scan();
  // One flow: resume this wallet's saved online sign-in, else ask for the free signature now (no gas),
  // so Versus and Tourneys don't ask again later. Cancelling is fine: they'll offer it when needed.
  if (cloud.enabled() && !cloud.signedIn()) {
    const ok = await cloud.resume(S.wallet).catch(() => false);
    if (ok) { await cloudMerge().catch(() => {}); await onlineRefresh().catch(() => {}); render(); }
    else setTimeout(() => { if (S.wallet && !cloud.signedIn()) { toast('One free signature (no gas) to play real players online…', 4000); cloudLogin(wallet.lastProvider); } }, 900);
  }
}
async function scan() {
  busy = 'Reading your NFTs from PulseScan…'; render();
  try {
    const found = await chain.walletNFTs(S.wallet, (n, d, t) => { busy = t ? `Reading NFT details from the chain… ${d} of ${t}` : `Reading your NFTs… ${n} found`; render(); });
    S.found = found.slice(0, 200).map(n => ({ ...n, meta: n.meta ? { name: n.meta.name, attributes: n.meta.attributes } : null }));
    // refresh image addresses on fighters already registered (stats stay locked)
    S.found.forEach(n => { const f = S.fighters[`${n.contract}:${n.tokenId}`]; if (f) { f.images = n.images || []; if (n.image) f.image = n.image; if (/^#\d+$/.test(f.name) && n.meta?.name) f.name = n.meta.name; } });
    persist();
    busy = '';
    if (fighters().some(f => !f.demo && !f.p2)) setTimeout(() => refreshPower(true), 0);
    toast(found.partial ? `${found.length} NFTs found. PulseScan stopped answering, so some may be missing: tap Rescan wallet later.` : found.length ? `${found.length} NFTs found.` : 'No NFTs found in this wallet.');
  } catch (e) { busy = ''; toast(e instanceof TypeError ? 'Can\'t reach PulseScan from here. Host the game on your own site to read wallets.' : `${e.message}. PulseScan is having trouble: tap Rescan wallet in a minute.`); }
  render();
}
// Power v2 data for one NFT: rarity sample, collection facts and mint date.
async function powerData(contract, tokenId, force) {
  const [table, colData, mintedAt] = await Promise.all([
    chain.rarity(contract).catch(() => null),
    chain.collectionData(contract, force).catch(() => null),
    chain.mintDate(contract, tokenId).catch(() => null)
  ]);
  if (colData) S.cols[contract] = collectionBits(colData);
  return { table, supply: colData?.supply || null, mintedAt };
}
// Buyers this week, for the Cup only. Slow, so it runs in the background.
function updateBuyers(contract) {
  chain.form(contract).then(f => { S.forms[contract] = f; persist(); }).catch(() => {});
}
async function registerOne(n) {
  const { table, supply, mintedAt } = await powerData(n.contract, n.tokenId);
  const f = await makeFighter({ contract: n.contract, tokenId: n.tokenId, meta: n.meta, image: n.image, images: n.images, collection: n.collection, table, supply, mintedAt });
  S.fighters[f.key] = f;
  updateBuyers(n.contract);
  return f;
}
async function register(list) {
  let i = 0;
  for (const n of list) {
    busy = `Registering ${++i} of ${list.length}: reading rarity, mint date and collection…`; render();
    try { await registerOne(n); } catch (e) { toast(`Couldn't register ${n.meta?.name || '#' + n.tokenId}`); }
    persist();
  }
  busy = ''; toast(`${list.length} fighter${list.length > 1 ? 's' : ''} registered.`); render();
}
// Recomputes Power v2 bonuses. Base stats, class and skill come from DNA and never change.
async function refreshPower(silent) {
  const list = fighters().filter(f => !f.demo);
  if (!list.length) return;
  const done = new Set(); let i = 0;
  for (const f of list) {
    busy = `Updating power ${++i} of ${list.length}…`; render();
    try {
      const force = !done.has(f.contract); done.add(f.contract);
      const { table, supply, mintedAt } = await powerData(f.contract, f.tokenId, force);
      const meta = { name: f.name, attributes: (f.traits || []).map(t => ({ trait_type: t.type, value: t.value })) };
      const r = openRarity(meta, table);
      f.p2 = powerBits({ tokenId: f.tokenId, rar: r, sample: table, supply, mintedAt });
      f.rarityPct = r.pct === null ? null : Math.round(r.pct * 100);
      if (r.traits.length) f.traits = r.traits;
      if (force) updateBuyers(f.contract);
    } catch {}
    persist();
  }
  busy = ''; if (!silent) toast('Power data updated.'); render();
}

// ---------- events ----------
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
  const a = b.dataset.act;
  if (a !== 'wallet-menu' && walletMenu) { walletMenu = false; if (a !== 'wallet-copy' && a !== 'wallet-off' && a !== 'scan') render(); }
  if (a === 'go') { if (live) return; view = b.dataset.v; if (view === 'brawlnft') { view = 'market'; mktTab = 'mint'; } render(); window.scrollTo(0, 0); }
  else if (a === 'hero-toggle') {
    const k = b.dataset.k, f = S.fighters[k], on = inHero(f);
    S.heroHide = (S.heroHide || []).filter(x => x !== k); S.heroShow = (S.heroShow || []).filter(x => x !== k);
    if (on) S.heroHide.push(k); else S.heroShow.push(k);
    persist(); render(); toast(on ? 'Hidden from the home banner.' : 'Shown in the home banner.');
  }
  else if (a === 'wallet-menu') { walletMenu = !walletMenu; render(); }
  else if (a === 'wallet-copy') { try { await navigator.clipboard.writeText(S.wallet); toast('Address copied.'); } catch { toast(S.wallet); } render(); }
  else if (a === 'wallet-off') { await disconnectWallet(); }
  else if (a === 'fighter') { selKey = b.dataset.k; view = 'fighter'; render(); window.scrollTo(0, 0); }
  else if (a === 'train') {
    const f = S.fighters[b.dataset.k];
    if (S.brawl < T.train) return toast(`You need ${B(T.train)} to train.`);
    S.brawl -= T.train; S.treasury += T.train; f.xp += 100;
    while (f.xp >= CONFIG.xpPerLevel && f.level < CONFIG.maxLevel) { f.xp -= CONFIG.xpPerLevel; f.level++; toast(`${f.name} reached level ${f.level}!`); }
    persist(); render();
  }
  else if (a === 'quick') quickFight();
  else if (a === 'guest') { if (guestOn()) { view = 'practice'; render(); window.scrollTo(0, 0); } else guestLoad(FT.pickIds()); }
  else if (a === 'guest-shuffle') guestLoad(FT.pickIds(FX.guestRoster, (vsPick || []).map(k => S.fighters[k]?.tokenId).filter(Boolean)));
  else if (a === 'guest-with') { const id = Number(b.dataset.id); if (S.wallet) return toast('Guest fighters are for players without a wallet. Mint a Brawl Fighter to fight with one.'); await guestLoad(FT.pickIds(FX.guestRoster, [id, ...(S.guestIds || [])])); vsPick = [`bot:brawl:${id}`]; render(); }
  else if (a === 'bf-open') openBf(b.dataset.id);
  else if (a === 'mkt-tab') { mktTab = b.dataset.t; render(); }
  else if (a === 'mkt-cur') { mktCur = b.dataset.c; render(); }
  else if (a === 'mkt-buy') mktBuy(Number(b.dataset.id));
  else if (a === 'mkt-cancel') mktCancel(Number(b.dataset.id));
  else if (a === 'bf-claim') claimRewards(String(b.dataset.ids).split(',').map(Number).filter(Boolean));
  else if (a === 'house') quickFight('house');
  else if (a === 'nft-mint') mintBrawl(Number(b.dataset.n) || 1);
  else if (a === 'tour-enter') enterTourney(b.dataset.p);
  else if (a === 'tour-enter-all') { const tn = tourneyAt(), done = new Set((cloud.signedIn() ? (tourOn.entries[tn.start] || []).map(e => e.pod_id) : (S.tour[tn.id]?.entries || []).map(e => e.podId))); (async () => { if (!(await quoteOk())) return; for (const p of pods().filter(p => p.f.length === POD && !done.has(p.id))) { if (!canPay(curTier())) break; await enterTourney(p.id, true); } })(); }
  else if (a === 'price') { refreshPrice(true).then(render); }
  else if (a === 'tier') { S.tier = b.dataset.t; persist(); render(); }
  else if (a === 'claim') { claimNow(); }
  else if (a === 'board-period') { board.period = b.dataset.k; render(); }
  else if (a === 'board-mode') { board.mode = b.dataset.k; render(); }
  else if (a === 'lp-mode') { lpMode = b.dataset.k; render(); }
  else if (a === 'explain') openExplain();
  else if (a === 'explain-close') document.querySelector('.explain-modal')?.remove();
  else if (a === 'share-x') { const pics = S.team.map(k => S.fighters[k]).filter(f => f && isBrawlNft(f.contract)).map(f => pixelUrl(f.tokenId));
    toast('Making your result card…'); shareResult(S.last, pics).then(w => { if (w === 'saved') toast('Result card saved: attach it to your post on X.', 6000); }).catch(() => toast('Couldn\'t share this time.')); }
  else if (a === 'zap-finish') doZapFinish();
  else if (a === 'zap-dismiss') { zapSave(null); render(); }
  else if (a === 'refund') { refundNow(Number(b.dataset.s), b.dataset.t); }
  else if (a === 'vs-size') { vsSize = Number(b.dataset.n); vsPick = (vsPick || []).slice(0, vsSize); render(); }
  else if (a === 'vs-stake') { vsStake = b.dataset.n; render(); }
  else if (a === 'vs-pick') { if (!vsPick) vsPick = []; const k = b.dataset.k, i = vsPick.indexOf(k), cp = i < 0 && copyIn(vsPick, S.fighters[k]); if (cp) return toast(`${cp.name} from ${cp.collection} is already picked. A team can't have two copies of the same NFT.`); if (i >= 0) vsPick.splice(i, 1); else if (vsPick.length >= vsSize) return toast(`A ${vsSize}v${vsSize} uses ${vsSize} NFT${vsSize > 1 ? 's' : ''}. Remove one first.`); else vsPick.push(k); render(); }
  else if (a === 'vs-post') vsPost();
  else if (a === 'vso-post') vsoPost();
  else if (a === 'vso-retry') vsoRetry();
  else if (a === 'vso-abandon') vsoAbandon();
  else if (a === 'claim-token') claimTokenNow();
  else if (a === 'pay-cur') { S.payCur = b.dataset.c; const sh = shownTiers(); if (!sh.some(t => t.id === S.tier)) S.tier = sh[0]?.id; persist(); render(); }
  else if (a === 'vso-cancel') vsoCancel(b.dataset.id);
  else if (a === 'vso-take') vsoTake(b.dataset.id);
  else if (a === 'tour-watch') { const m = tourOn.matches[b.dataset.t]?.find(x => x.id === b.dataset.m); if (m) replay(m, m.a_entry === b.dataset.e ? 'A' : 'B', `Tournament ${clock(Number(b.dataset.t))} · round ${m.round}`, { tour: true, round: m.round }); }
  else if (a === 'vs-cancel') vsCancel();
  else if (a === 'vs-take') vsTake(b.dataset.id);
  else if (a === 'pod-new') { podEdit = { id: null, keys: [] }; view = 'pod'; render(); window.scrollTo(0, 0); }
  else if (a === 'pod-edit') { const p = S.pods.find(x => x.id === b.dataset.p); if (p) { podEdit = { id: p.id, keys: [...p.keys] }; view = 'pod'; render(); window.scrollTo(0, 0); } }
  else if (a === 'pod-del') { const p = S.pods.find(x => x.id === b.dataset.p); if (p && confirm(`Delete ${p.name}? Its NFTs become free for other pods. Entries already made still play.`)) { S.pods = S.pods.filter(x => x !== p); persist(); render(); } }
  else if (a === 'pod-toggle') {
    const k = b.dataset.k, i = podEdit.keys.indexOf(k), f = S.fighters[k];
    if (i < 0) { const cp = copyIn(podEdit.keys, f); if (cp) return toast(`A copy of ${f.name} is already in this pod. A pod can't have the same NFT twice.`);
      const other = podOfCopy(f, podEdit.id); if (other) return toast(`A copy of ${f.name} is already in ${other.name}. Each NFT can be in one pod only.`); }
    if (i >= 0) podEdit.keys.splice(i, 1); else if (podEdit.keys.length >= POD) return toast(`A pod has ${POD} NFTs. Remove one first.`); else podEdit.keys.push(k);
    render();
  }
  else if (a === 'pod-cancel') { podEdit = null; view = 'tour'; render(); }
  else if (a === 'pod-save') {
    if (podEdit.keys.length !== POD) return;
    if (podEdit.id) S.pods.find(x => x.id === podEdit.id).keys = [...podEdit.keys];
    else S.pods.push({ id: 'p' + Date.now().toString(36), name: podName(), keys: [...podEdit.keys] });
    podEdit = null; view = 'tour'; persist(); toast('Pod saved.'); render();
  }
  else if (a === 'watch') watchRound(b.dataset.id, b.dataset.e, Number(b.dataset.r));
  else if (a === 'speed') { live.speed = Number(b.dataset.s); renderBattle(); }
  else if (a === 'view3d') toggle3d();
  else if (a === 'fighter3d') openViewer(b.dataset.k);
  else if (a === 'hide-ios') { S.hideIosHint = true; persist(); render(); }
  else if (a === 'install') { const e = installEvt; installEvt = null; if (e) { e.prompt(); e.userChoice.finally(render); } }
  else if (a === 'skip') { if (!live.done) { live.i = live.res.events.length; step(); } else step(); }
  else if (a === 'unstake') doUnstake();
  else if (a === 'stake-claim') doClaimStake();
  else if (a === 'lp-claim') doLpClaim(Number(b.dataset.id));
  else if (a === 'lp-claim-all') doLpClaim(0);
  else if (a === 'lp-out') doLpOut(Number(b.dataset.id));
  else if (a === 'lp-relock') doLpRelock(Number(b.dataset.id), b.dataset.d);
  else if (a === 'relock') doRelock(Number(b.dataset.d));
  else if (a === 'music') { music.toggle(); live ? renderBattle() : render(); }
  else if (a === 'connect') { const old = b.textContent; b.disabled = true; b.textContent = 'Opening wallets…'; let addr = null; try { addr = await wallet.connect(); } catch (err) { toast(err.message || 'Wallet connection cancelled.'); } finally { b.disabled = false; b.textContent = old; } if (addr) { cloudLogin(wallet.lastProvider); await useWallet(addr); } }
  else if (a === 'cloud-in') { cloudLogin(); }
  else if (a === 'scan') scan();
  else if (a === 'register') { const n = S.found.find(x => x.contract === b.dataset.c && x.tokenId === b.dataset.t); if (n) register([n]); }
  else if (a === 'register-all') { const regd = new Set(Object.keys(S.fighters)); register(S.found.filter(n => !regd.has(`${n.contract}:${n.tokenId}`)).slice(0, 40)); }
  else if (a === 'forms') refreshPower();
});
document.addEventListener('input', e => {
  const z = e.target.name === 'amt' && e.target.closest('[data-form=lp-zap]');
  if (z) { const i = poolsState, n = Number(String(e.target.value).replace(/[, ]/g, '')), el = document.getElementById('lpZapNote'); if (el && i?.price && n > 0) { const q = zapQuote(z.dataset.cur, n, i); el.textContent = z.dataset.cur === 'pls' ? `Swaps about ${fmt(Math.round(q.swap))} PLS for about ${fmt(Math.round(q.out))} BRAWL, then adds about ${fmt(Math.round(q.keep))} PLS + that BRAWL to the pool and locks it. Two confirmations; anything not used comes back.` : `Swaps about ${fmt(Math.round(q.swap))} BRAWL for about ${fmt(Math.round(q.out))} PLS, then adds about ${fmt(Math.round(q.keep))} BRAWL + that PLS to the pool and locks it. Two confirmations plus one-time allows; anything not used comes back.`; } return; }
  if (e.target.name !== 'pls' || !e.target.closest('[data-form=lp-add]')) return;
  const i = poolsState, n = Number(String(e.target.value).replace(/[, ]/g, '')), el = document.getElementById('lpNeed');
  if (el && i && i.price && n > 0) el.textContent = `Adds ${fmt(n)} PLS + about ${fmt(Math.ceil(n / i.price))} BRAWL. A little extra BRAWL is sent to cover the 1% burn; anything not used comes back.`;
});
document.addEventListener('submit', e => {
  const lz = e.target.closest('[data-form=lp-zap]');
  if (lz) { e.preventDefault(); return doLpZap(lz.dataset.cur, Number(String(lz.amt.value).replace(/[, ]/g, '')), lz.days.value); }
  const la = e.target.closest('[data-form=lp-add]');
  if (la) { e.preventDefault(); return doLpAdd(Number(String(la.pls.value).replace(/[, ]/g, '')), la.days.value); }
  const ld = e.target.closest('[data-form=lp-deposit]');
  if (ld) { e.preventDefault(); return doLpDeposit(ld.days.value); }
  const ml = e.target.closest('[data-form=mkt-list]');
  if (ml) { e.preventDefault(); return mktList(Number(ml.dataset.id), Number(String(ml.amt.value).replace(/[, ]/g, '')), ml.cur.value); }
  const bfF = e.target.closest('[data-form=bf-find]');
  if (bfF) { e.preventDefault(); const n = Number(String(bfF.n.value).replace(/[^0-9]/g, '')); if (!(n >= 1 && n <= 369)) return toast('Brawl Fighters are numbered 1 to 369.'); return openBf(n); }
  const ga = e.target.closest('[data-form=guest-add]');
  if (ga) { e.preventDefault(); const n = Number(String(ga.n.value).replace(/[^0-9]/g, '')); if (!(n >= 1 && n <= 369)) return toast('Brawl Fighters are numbered 1 to 369.'); return guestLoad(FT.pickIds(FX.guestRoster, [n, ...(S.guestIds || [])])); }
  const sf = e.target.closest('[data-form=stake]');
  if (sf) { e.preventDefault(); return doStake(Number(String(sf.amt.value).replace(/[, ]/g, '')), Number(sf.lock.value)); }
  const f = e.target.closest('[data-form=addr]'); if (!f) return;
  e.preventDefault();
  const v = document.getElementById('addr').value.trim();
  if (!chain.isAddr(v)) return toast('That isn\'t a wallet address. It starts with 0x and has 42 characters.');
  useWallet(v);
});

// ---------- start ----------
(async () => {
  if (S.cup.week !== weekId()) S.cup = { week: weekId(), collections: {} };
  const deep = location.hash.match(/^#fighter-(\d{1,3})$/);
  if (deep) openBf(deep[1]); else hashView();
  if (!S.wallet && S.guestIds?.length) guestLoad(S.guestIds, false); else if (S.wallet) delete S.guestIds;
  if (S.wallet && myBrawl().length) { readStakes(myBrawl().map(FT.brawlId)); FT.loadRows(myBrawl().map(FT.brawlId)).catch(() => {}); }
  render();
  settle();
  if (S.wallet && fighters().some(f => !f.demo && !f.p2)) refreshPower(true);
  if (S.wallet && cloud.enabled()) cloud.resume(S.wallet).then(ok => ok && cloudMerge().then(onlineRefresh)).catch(() => {});
  if (CONFIG.heroShowcase?.length) chain.showcase(CONFIG.heroShowcase).then(l => { showcaseList = l; if (view === 'home' && !live && fighters().filter(inHero).length < 2) render(); }).catch(() => {});
  setInterval(() => {
    document.querySelectorAll('.cd').forEach(el => (el.textContent = left(Number(el.dataset.to))));
    checkImages();
    vsTick();
    if ((view === 'tour' || view === 'versus') && isLive() && Date.now() - px.at > FEES.priceRefreshSec * 1e3 && !refreshing) {
      refreshing = true; const old = px.rate; refreshPrice().then(() => { refreshing = false; if (px.rate !== old && !live) render(); });
    }
    const tn = tourneyAt(), tick = tn.id + tn.phase + tn.roundsOpen;
    if (tick !== lastTick) { const first = !lastTick; lastTick = tick; settle(); if (!first && !live && (view === 'tour' || view === 'home')) render(); }
  }, 1000);
})();


// ---------- installable app (PWA) ----------
// Android/desktop Chrome and Edge fire beforeinstallprompt: show an "Install app"
// chip. iPhone/iPad Safari has no prompt, so the home screen shows the
// Share → Add to Home Screen hint instead.
var installEvt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (!live) render(); });
window.addEventListener('appinstalled', () => { installEvt = null; toast('Brawl installed. Open it from your home screen.'); });
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// Warm up the wallet modal code when a finger or mouse gets near Connect.
document.addEventListener('pointerdown', () => music.wake(), { passive: true });
document.addEventListener('change', e => {
  const sel = e.target.closest && e.target.closest('[data-act-change=arena]'); if (!sel) return;
  S.arena = sel.value; persist(); toast(sel.value === 'random' ? 'Arena: random each fight, from the next fight.' : `Arena: ${THEMES[sel.value].name}, from the next fight.`);
});
document.addEventListener('pointerover', e => { if (e.target.closest && e.target.closest('[data-act=connect]')) wallet.preload(); }, { passive: true });
document.addEventListener('touchstart', e => { if (e.target.closest && e.target.closest('[data-act=connect]')) wallet.preload(); }, { passive: true });

document.addEventListener('click', e => { if (walletMenu && !e.target.closest('.wmenu')) { walletMenu = false; render(); } });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && walletMenu) { walletMenu = false; render(); } });
// Links from the website: play#market, play#earn (or #stake), play#pools, play#ranks, play#cup, play#practice…
function hashView() { const v = ({ market: 'market', mint: 'market', earn: 'stake', stake: 'stake', pools: 'pools', ranks: 'leaders', leaders: 'leaders', cup: 'cup', practice: 'practice', versus: 'versus', tourneys: 'tour', roster: 'roster' })[location.hash.slice(1)]; if (v) { view = v; if (location.hash === '#mint') mktTab = 'mint'; } }
window.addEventListener('hashchange', () => { if (live) return; const m = location.hash.match(/^#fighter-(\d{1,3})$/); if (m) return openBf(m[1]); const before = view; hashView(); if (view !== before) { render(); window.scrollTo(0, 0); } });
