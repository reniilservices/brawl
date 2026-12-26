// Saves progress in this browser for now. When Supabase is added,
// swap load()/save() for database calls and keep the same shape.
import { CONFIG } from './config.js';

const KEY = 'brawl.save.v2';
const mem = {};
const ls = {
  get(k) { try { return localStorage.getItem(k); } catch { return mem[k] ?? null; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch { mem[k] = v; return false; } }
};

export function weekId(d = new Date()) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return `${t.getUTCFullYear()}-W${String(Math.ceil(((t - y) / 864e5 + 1) / 7)).padStart(2, '0')}`;
}

export function fresh() {
  return { v: 2, wallet: '', brawl: CONFIG.token.demoBalance, treasury: 0, demo: false, fighters: {}, team: [], cup: { week: weekId(), collections: {} }, history: [], stats: { wins: 0, losses: 0, pods: 0, podWins: 0 } };
}

export function load() {
  try {
    const s = JSON.parse(ls.get(KEY) || 'null');
    if (s && s.v === 2) {
      if (s.cup?.week !== weekId()) s.cup = { week: weekId(), collections: {} };
      return s;
    }
  } catch {}
  return fresh();
}
export function save(state) { return ls.set(KEY, JSON.stringify(state)); }

export function cacheGet(k) {
  try {
    const c = JSON.parse(ls.get('brawl.cache.' + k) || 'null');
    if (c && Date.now() - c.t < CONFIG.cacheHours * 36e5) return c.v;
  } catch {}
  return null;
}
export function cacheSet(k, v) { ls.set('brawl.cache.' + k, JSON.stringify({ t: Date.now(), v })); }
