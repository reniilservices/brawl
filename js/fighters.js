// Brawl Fighters in the game (v1.31): guest play, fight records, stamina and Fighter Rewards.
// Records and stamina live in the server's bf_fighters table (public to read); guest picks are
// counted through the bf_guest_pick function (no sign-in, rate-limited, fame only).
import { CONFIG } from './config.js';
import { houseFighter } from './bots.js';
import { isBrawlNft, stakeTier, staminaNow } from './stats.js';

const SB = CONFIG.supabase, FX = CONFIG.fighters;
const rest = (path, opt = {}) => fetch(SB.url + '/rest/v1/' + path, { ...opt, headers: { apikey: SB.key, authorization: 'Bearer ' + SB.key, 'content-type': 'application/json', ...(opt.headers || {}) } });

export const brawlId = f => f && isBrawlNft(f.contract) ? Number(f.tokenId) : null;
export const isGuest = f => !!f?.guest;

// ---- fight records and stamina (bf_fighters) ----
const rows = {}, rowsAt = {};
export const row = id => rows[id] || null;
export async function loadRows(ids, maxAgeMs = 30e3) {
  const now = Date.now(), need = [...new Set(ids.map(Number))].filter(id => id >= 1 && id <= 369 && !(now - (rowsAt[id] || 0) < maxAgeMs));
  if (!need.length || !SB?.url) return false;
  need.forEach(id => (rowsAt[id] = now));
  const r = await rest(`bf_fighters?select=*&id=in.(${need.join(',')})`);
  if (!r.ok) return false;
  (await r.json()).forEach(x => (rows[x.id] = x));
  return true;
}
export const stamina = id => { const r = rows[id]; return staminaNow(r?.used, r?.used_at); };

// ---- guests ----
export function visitorId() {
  let vid = '';
  try {
    vid = localStorage.getItem('brawl.vid') || '';
    if (!/^[a-z0-9]{24}$/.test(vid)) {
      vid = Array.from(crypto.getRandomValues(new Uint8Array(24)), b => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
      localStorage.setItem('brawl.vid', vid);
    }
  } catch { /* private mode: not counted */ }
  return vid;
}
export function guestPick(ids) {
  const vid = visitorId();
  if (!vid || !SB?.url || (navigator.webdriver && !window.__allowVisit)) return;
  rest('rpc/bf_guest_pick', { method: 'POST', keepalive: true, body: JSON.stringify({ ids: ids.map(Number), p_vid: vid }) }).catch(() => {});
}
// `n` different fighter ids, optionally keeping some.
export function pickIds(n = FX.guestRoster, keep = []) {
  const out = [...new Set(keep.map(Number))].filter(id => id >= 1 && id <= 369).slice(0, n);
  while (out.length < n) { const id = 1 + Math.floor(Math.random() * 369); if (!out.includes(id)) out.push(id); }
  return out;
}
// House copies of Brawl Fighters for a guest: marked demo (never saved online) and guest.
export async function guestFighters(ids, stakes = {}) {
  const fs = await Promise.all(ids.map(id => houseFighter(id, 1)));
  fs.forEach(f => { f.demo = true; f.guest = true; f.stakeBonus = stakeTier(stakes[f.tokenId] || 0).bonus; });
  return fs;
}

// ---- tier text ----
export function tierLine(stake) {
  const t = stakeTier(stake);
  return { t, text: t.next ? `${t.name} · +${t.bonus}% · ${fmtK(t.next.min - t.stake)} $BRAWL to ${t.next.name}` : `${t.name} · +${t.bonus}% · top tier` };
}
export const fmtK = v => v >= 1e6 ? +(v / 1e6).toFixed(v >= 1e7 ? 0 : 1) + 'M' : v >= 1e3 ? Math.round(v / 1e3) + 'K' : String(Math.round(v));
export const waitText = ms => { const m = Math.ceil(ms / 60e3); return m >= 60 ? Math.ceil(m / 60) + ' h' : m + ' min'; };

// ---- Fighter Rewards (BrawlFighterRewards) ----
const word = n => BigInt(n).toString(16).padStart(64, '0');
export const rewardsOn = () => /^0x[0-9a-fA-F]{40}$/.test(FX.rewards || '');
// ABI for a uint256[] argument: offset, length, items.
const arr = ids => word(32) + word(ids.length) + ids.map(word).join('');
export const earnedManyData = ids => '0x956fe33f' + arr(ids);
export const claimData = ids => '0x6ba4c138' + arr(ids);
export const dailyData = '0x8f3f1a60';
// Decodes earnedMany's (uint256[] out, uint256 total).
export function decodeEarned(hex, n) {
  const h = String(hex).replace(/^0x/, ''), w = i => BigInt('0x' + (h.slice(i * 64, i * 64 + 64) || '0'));
  const total = w(1), out = [];
  for (let i = 0; i < n; i++) out.push(w(3 + i));
  return { out, total };
}
