// Online save (Supabase). Players sign in by signing a free message with their
// wallet (Sign-In with Ethereum, no gas, nothing moves). Then fighters, pods and
// progress follow them to any device, tournament pod counts are real, and the
// Collection Cup adds up wins from every player.
// Everything still works without it: the game falls back to this device only.
import { CONFIG } from './config.js';

let sb = null, user = null;
export const enabled = () => !!(CONFIG.supabase?.url && CONFIG.supabase?.key);
export const signedIn = () => !!user;

async function client() {
  if (sb) return sb;
  const { createClient } = await import('./vendor/supabase.js');
  sb = createClient(CONFIG.supabase.url, CONFIG.supabase.key, { auth: { persistSession: true, storageKey: 'brawl.auth' } });
  return sb;
}
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };

// Resumes a saved session if it belongs to this wallet.
export async function resume(wallet) {
  if (!enabled() || !wallet) return false;
  const c = await client();
  const { data } = await c.auth.getSession();
  if (!data.session) return false;
  const p = await c.from('profiles').select('wallet').eq('id', data.session.user.id).maybeSingle();
  if (p.data?.wallet && p.data.wallet !== wallet.toLowerCase()) { await c.auth.signOut(); return false; }
  user = data.session.user;
  return true;
}

export async function signIn(provider, wallet) {
  if (!enabled()) return false;
  const c = await client();
  if (await resume(wallet)) return true;
  const r = await c.auth.signInWithWeb3({ chain: 'ethereum', statement: 'Sign in to Brawl. Free: this does not cost gas or move any funds.', wallet: provider });
  if (r.error) throw new Error(r.error.message);
  user = r.data.user || r.data.session?.user;
  return !!user;
}

export async function signOut() { if (sb) { try { await sb.auth.signOut(); } catch {} } user = null; }

// ---------- progress ----------
export async function pull() {
  const c = await client();
  const [f, p] = await Promise.all([
    c.from('fighters').select('key,data,level,xp,wins,losses').eq('owner', user.id),
    c.from('pods').select('id,name,keys').eq('owner', user.id)
  ]);
  return { fighters: must(f), pods: must(p) };
}

export async function push(fighters, pods) {
  const c = await client();
  const now = new Date().toISOString();
  if (fighters.length) must(await c.from('fighters').upsert(fighters.map(f => ({
    owner: user.id, key: f.key, contract: f.contract, token_id: String(f.tokenId), data: f,
    level: f.level, xp: f.xp, wins: f.wins || 0, losses: f.losses || 0, updated_at: now
  })), { onConflict: 'owner,key' }));
  if (pods.length) must(await c.from('pods').upsert(pods.map(p => ({ owner: user.id, id: p.id, name: p.name, keys: p.keys, updated_at: now })), { onConflict: 'owner,id' }));
  const keep = pods.map(p => p.id);
  let del = c.from('pods').delete().eq('owner', user.id);
  if (keep.length) del = del.not('id', 'in', `(${keep.map(k => `"${k}"`).join(',')})`);
  must(await del);
}

// ---------- tournaments & Cup ----------
export async function tourEnter(e, tournamentId) {
  const c = await client();
  must(await c.from('tour_entries').insert({ tournament_id: tournamentId, tier: e.tier, owner: user.id, pod_id: e.podId, pod_name: e.podName, snap: e.snap.map(m => ({ key: m.f.key, name: m.f.name, cls: m.f.cls, power: m.s.power })), power: e.power }));
}
export async function tourCounts(tournamentId) {
  const c = await client();
  const rows = must(await c.rpc('tour_counts', { t: tournamentId }));
  return Object.fromEntries((rows || []).map(r => [r.tier, Number(r.pods)]));
}
export async function cupAddWin(week, key, power) {
  const c = await client();
  must(await c.rpc('cup_add_win', { p_week: week, p_key: key, p_power: power }));
}
export async function cupTop(week, limit = 30) {
  const c = await client();
  return must(await c.from('cup_wins').select('nft_key,contract,collection,token_id,name,image,wins,power').eq('week', week).order('wins', { ascending: false }).limit(limit));
}
