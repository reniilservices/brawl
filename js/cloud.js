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
  // Level, XP, wins and losses are set by the server only, so they're not sent.
  if (fighters.length) must(await c.from('fighters').upsert(fighters.map(f => ({
    owner: user.id, key: f.key, contract: f.contract, token_id: String(f.tokenId), data: f, updated_at: now
  })), { onConflict: 'owner,key' }));
  if (pods.length) must(await c.from('pods').upsert(pods.map(p => ({ owner: user.id, id: p.id, name: p.name, keys: p.keys, updated_at: now })), { onConflict: 'owner,id' }));
  const keep = pods.map(p => p.id);
  let del = c.from('pods').delete().eq('owner', user.id);
  if (keep.length) del = del.not('id', 'in', `(${keep.map(k => `"${k}"`).join(',')})`);
  must(await del);
}

// ---------- game server (Edge Function) ----------
export async function fn(action, body = {}) {
  const c = await client();
  const { data, error } = await c.functions.invoke('brawl', { body: { action, ...body } });
  if (error) {
    let msg = error.message;
    try { const j = await error.context.json(); if (j?.error) msg = j.error; } catch {}
    throw new Error(msg);
  }
  return data;
}
export const me = () => fn('me');
export const tick = () => fn('tick');
export async function vsOpen() {
  const c = await client();
  return must(await c.from('versus_entries').select('id,owner,size,stake,power,created_at,ref:paid->>ref').eq('status', 'open').neq('owner', user.id).order('created_at', { ascending: false }).limit(30));
}
export async function vsMine() {
  const c = await client();
  return must(await c.from('versus_entries').select('*').eq('owner', user.id).in('status', ['open', 'matched']).order('created_at', { ascending: false }).limit(5));
}
export async function match(id) {
  const c = await client();
  return must(await c.from('matches').select('*').eq('id', id).single());
}
export async function myTour(ids) {
  const c = await client();
  return must(await c.from('tour_entries').select('*').eq('owner', user.id).in('tournament_id', ids).order('created_at'));
}
export async function tourMatches(tid) {
  const c = await client();
  return must(await c.from('matches').select('*').eq('tournament_id', tid).order('round'));
}
export const uid = () => user?.id;

// ---------- tournaments & Cup ----------
export async function tourEnter(e, tournamentId) {
  const c = await client();
  must(await c.from('tour_entries').insert({ tournament_id: tournamentId, tier: e.tier, owner: user.id, pod_id: e.podId, pod_name: e.podName, snap: e.snap.map(m => ({ key: m.f.key, name: m.f.name, cls: m.f.cls, power: m.s.power })), power: e.power }));
}
// Pods and distinct players per tier: { pods: {tier: n}, players: {tier: n} }.
export async function tourCounts(tournamentId) {
  const c = await client();
  const rows = must(await c.rpc('tour_stats', { t: tournamentId }));
  return { pods: Object.fromEntries((rows || []).map(r => [r.tier, Number(r.pods)])), players: Object.fromEntries((rows || []).map(r => [r.tier, Number(r.players)])) };
}
export async function cupAddWin(week, key, power) {
  const c = await client();
  must(await c.rpc('cup_add_win', { p_week: week, p_key: key, p_power: power }));
}
// Public totals for the stats page (no personal data).
export async function publicStats() {
  const c = await client();
  return must(await c.rpc('public_stats'));
}
// Player leaderboard since a date: top `limit` players plus `me` (wallet) if they're further down.
export async function playerBoard(since, limit = 50, me = null) {
  const c = await client();
  return must(await c.rpc('player_board', { since: new Date(since).toISOString(), lim: limit, me }));
}
// Season standings (season = 'YYYY-MM', UTC month) and the badges handed out when seasons end.
export async function seasonBoard(season, limit = 50, me = null) {
  const c = await client();
  return must(await c.rpc('season_board', { p_season: season, lim: limit, me }));
}
export async function seasonAwards(limit = 500) {
  const c = await client();
  return must(await c.from('season_awards').select('season,wallet,name,place,wins,points').order('season', { ascending: false }).order('place').limit(limit));
}
export async function cupTop(week, limit = 30) {
  const c = await client();
  return must(await c.from('cup_wins').select('nft_key,contract,collection,token_id,name,image,wins,power').eq('week', week).order('wins', { ascending: false }).limit(limit));
}
