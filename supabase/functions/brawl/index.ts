// Brawl game server (Supabase Edge Function).
// Runs every real fight with the same seeded battle code as the game (battle.js),
// matches Versus entries, ranks tournament pods and settles paid PLS tables on the BrawlEscrow contract.
// Actions (POST JSON {action, ...}):
//   me                       balance + buyback/burn tracker
//   vs_post  {size, stake, keys, cur}      post a Versus entry
//   vs_cancel {id}                         cancel your open entry (refund)
//   vs_take  {id, keys, cur}               take someone's entry: fight runs now
//   tour_enter {tier, pod_id, pod_name, keys, tx}  (tx: the escrow payment, for paid tiers)
//   tick                                   group / settle due tournaments (safe to call any time)
//   guest_play {ids, vid}                  a guest's practice picks (Brawl Fighters), counted for fame; no sign-in
import { createClient } from 'npm:@supabase/supabase-js@2';
import { simulate } from './battle.js';
import { finalStats, dna, hex, STATS, CLASSES, isBrawlNft, brawlMeta, stakeTier } from './stats.js';
import { CONFIG } from './config.js';
import { makeEscrow } from './escrow.js';
import { makePower } from './power.ts';
import * as viem from 'npm:viem@2.21.55';
import * as accounts from 'npm:viem@2.21.55/accounts';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const out = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'content-type': 'application/json' } });
class Fail extends Error {}
const must = <T>(r: { data: T; error: unknown }) => { if (r.error) throw new Error((r.error as { message: string }).message); return r.data; };

const F = CONFIG.fees, H = 3600e3, CYCLE = 3 * H;
const tierOf = (id: string) => F.tiers.find((t: { id: string }) => t.id === id);
const paidTier = (t: any) => !!(t && (t.pls || t.brawl));
const isBrawl = (t: any) => t?.cur === 'BRAWL';
const rate = 0;                                          // kept for old rows; entries are in PLS now
// Escrow (only when paid tiers are live). The operator key is an Edge Function secret, never in code.
const ESC = F.paidLive ? makeEscrow({ viem, accounts, rpc: F.escrow.rpc, address: F.escrow.address, chainId: F.escrow.chainId, key: Deno.env.get('ESCROW_OPERATOR_KEY') || '' }) : null;
const WEI = 10n ** 18n;
// NFT ownership and power checks (tests swap in a stand-in through globalThis.__power).
const POWER = (globalThis as any).__power || makePower(db, CONFIG);
const weekId = (d = new Date()) => {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return `${t.getUTCFullYear()}-W${String(Math.ceil(((+t - +y) / 864e5 + 1) / 7)).padStart(2, '0')}`;
};

async function userOf(req: Request) {
  const tok = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!tok) return null;
  const { data } = await db.auth.getUser(tok);
  return data?.user || null;
}

// Builds fight-ready snapshots from the player's own registered fighters.
// Every NFT must be in the player's wallet right now (checked on PulseChain). Base stats,
// class, skill and the power bonus are all worked out here from the NFT itself, and level
// comes from the server, so nothing the player saves can change a fight.
async function team(owner: string, keys: string[]) {
  if (!Array.isArray(keys) || !keys.length || new Set(keys).size !== keys.length) throw new Fail('Pick different NFTs.');
  const rows = must(await db.from('fighters').select('*').eq('owner', owner).in('key', keys)) as any[];
  if (rows.length !== keys.length) throw new Fail('Some of those NFTs are not registered to you.');
  const prof = must(await db.from('profiles').select('wallet').eq('id', owner).single()) as any;
  if (!/^0x[0-9a-fA-F]{40}$/.test(prof?.wallet || '')) throw new Fail('Sign in with your wallet again.');
  const held = await Promise.all(rows.map(r => POWER.owns(prof.wallet, r.contract, r.token_id)));
  if (held.some((x: boolean | null) => x === null)) throw new Fail("Couldn't check your NFTs on PulseChain just now. Try again in a minute.");
  const gone = rows.filter((_, i) => !held[i]);
  if (gone.length) throw new Fail(`${gone.map(r => r.data?.name || '#' + r.token_id).join(', ')} ${gone.length > 1 ? 'are' : 'is'} not in your wallet.`);
  const pws = await Promise.all(rows.map(r => POWER.nft(r.contract, r.token_id)));
  const snap = [];
  for (const k of keys) {
    const i = rows.findIndex(x => x.key === k), r = rows[i], pw = pws[i], f = { ...r.data };
    const d = await dna(r.contract, r.token_id);
    f.base = {}; STATS.forEach((s: string, i: number) => (f.base[s] = 40 + (((d[i * 2] << 8) | d[i * 2 + 1]) % 21)));
    const brawl = isBrawlNft(r.contract);
    f.cls = POWER.classOf(brawl ? brawlMeta(r.token_id) : pw.meta, d);
    f.skill = CLASSES[f.cls].skills[d[12] % 3];
    f.p2 = pw.p2; f.rarityBonus = 0; f.traits = pw.traits;
    f.level = r.level; f.xp = r.xp; f.demo = false;
    // Brawl Fighters: power tier from the $BRAWL locked inside the NFT (read on PulseChain, never from the player).
    f.stakeBonus = brawl ? stakeTier(await POWER.brawlStake?.(r.token_id) ?? 0).bonus : 0;
    if (brawl) f.p2 = { ...pw.p2, rarity: 0, rarityPct: null, rank: null };   // every Brawl Fighter shares one style list: no rarity edge
    const s = finalStats(f, pw.col);
    snap.push({ f: { key: f.key, contract: f.contract, tokenId: f.tokenId, name: f.name, collection: f.collection, image: f.image, images: (f.images || []).slice(0, 4), cls: f.cls, skill: f.skill, level: f.level, dna: f.dna, traits: f.traits }, s, owner });
  }
  return snap;
}
const power = (snap: any[]) => snap.reduce((a, m) => a + m.s.power, 0);

// ---------- Brawl Fighters: stamina (kept per fighter, so it moves with the NFT) ----------
const ST = CONFIG.fighters.stamina;
const brawlIds = (snap: any[]) => snap.filter(m => m.owner && isBrawlNft(m.f.contract)).map(m => Number(m.f.tokenId));
// Spends stamina for every Brawl Fighter in the snapshot; returns an undo for when the entry fails later.
async function spend(snap: any[]) {
  const ids = brawlIds(snap);
  if (!ids.length) return async () => {};
  const short = must(await db.rpc('bf_use', { ids, cost: ST.cost, mx: ST.max, refill_h: ST.refillHours })) as number | null;
  if (short) {
    const row = must(await db.from('bf_fighters').select('used,used_at').eq('id', short).single()) as any;
    const back = row.used_at ? (Date.now() - Date.parse(row.used_at)) / 36e5 * ST.max / ST.refillHours : 0;
    const left = Math.max(0, ST.max - Math.max(0, Number(row.used) - back)), wait = Math.ceil((ST.cost - left) / ST.max * ST.refillHours * 60);
    throw new Fail(`Brawl #${short} needs rest: ${Math.floor(left)} of ${ST.cost} stamina. Ready in about ${wait >= 60 ? Math.ceil(wait / 60) + ' h' : wait + ' min'}.`);
  }
  return async () => { await db.rpc('bf_refund', { ids, cost: ST.cost, mx: ST.max, refill_h: ST.refillHours }); };
}
const refundSnap = async (snap: any[]) => { const ids = brawlIds(snap || []); if (ids.length) await db.rpc('bf_refund', { ids, cost: ST.cost, mx: ST.max, refill_h: ST.refillHours }); };
async function guarded<T>(undo: () => Promise<void>, fn: () => Promise<T>): Promise<T> {
  try { return await fn(); } catch (e) { await undo().catch(() => {}); throw e; }
}

// A guest's practice fight with Brawl Fighters: counts each pick (fame only, no rewards), rate-limited.
async function guestPlay(req: Request, b: any) {
  const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map(Number))].filter(n => Number.isInteger(n) && n >= 1 && n <= 369).slice(0, 3);
  const vid = String(b.vid || '').replace(/[^\w-]/g, '').slice(0, 64);
  if (!ids.length || vid.length < 8) throw new Fail('Nothing to count.');
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim();
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('brawl-guest:' + ip)));
  const net = [...h.slice(0, 12)].map(x => x.toString(16).padStart(2, '0')).join('');
  const ok = must(await db.rpc('bf_guest', { ids, p_vid: vid, p_net: net, lim: 60 })) as boolean;
  return { counted: !!ok };
}

const walletOf = async (uid: string) => {
  const prof = must(await db.from('profiles').select('wallet').eq('id', uid).single()) as any;
  if (!/^0x[0-9a-fA-F]{40}$/.test(prof?.wallet || '')) throw new Fail('Sign in with your wallet again.');
  return String(prof.wallet).toLowerCase();
};
const toWhole = (wei: bigint) => Number(wei / WEI) + Number(wei % WEI) / 1e18;

async function award(snap: any[], won: boolean) {
  const week = weekId();
  for (const m of snap) {
    if (!m.owner) continue;   // bot
    if (isBrawlNft(m.f.contract)) await db.rpc('bf_result', { p_id: Number(m.f.tokenId), won });
    await db.rpc('fighter_result', { p: m.owner, k: m.f.key, won, xp_win: CONFIG.xp.win, xp_loss: CONFIG.xp.loss, per_level: CONFIG.xpPerLevel, max_level: CONFIG.maxLevel });
    if (won && /^0x[0-9a-f]{40}:/i.test(m.f.key)) await db.rpc('cup_win_for', { p: m.owner, k: m.f.key, p_power: m.s.power, p_week: week });
  }
}

// ---------- Versus ----------
async function vsPost(uid: string, b: any) {
  const size = Number(b.size);
  if (![1, 2, 3].includes(size) || b.keys?.length !== size) throw new Fail('Pick 1, 2 or 3 NFTs to match the fight size.');
  const open = must(await db.from('versus_entries').select('id').eq('owner', uid).eq('status', 'open')) as any[];
  if (open.length) throw new Fail('You already have an open Versus entry.');
  if (!CONFIG.versus.stakes.includes(b.stake)) throw new Fail(F.paidLive ? 'Pick a stake.' : 'Unknown stake.');
  const snap = await team(uid, b.keys);
  const undo = await spend(snap);
  return guarded(undo, async () => {
  const t = b.stake === 'free' ? null : tierOf(b.stake);
  if (b.stake !== 'free' && !paidTier(t)) throw new Fail('Unknown stake.');
  let paid = null;
  if (t) {
    // Paid: the player has already opened the offer on the escrow from their wallet; check it.
    if (!ESC) throw new Fail('Paid Versus is not open yet.');
    const ref = String(b.ref || '').toLowerCase(), tx = String(b.tx || '').toLowerCase();
    if (!/^0x[0-9a-f]{64}$/.test(ref)) throw new Fail('Missing fight reference.');
    const dup = must(await db.from('versus_entries').select('id').eq('paid->>ref', ref).limit(1)) as any[];
    if (dup.length) throw new Fail('That payment has already been used for an entry.');
    let v; try { v = await ESC.verifyVs(tx, { ref, player: await walletOf(uid), kind: 'open', tier: t.chainTier }); } catch (e) { throw new Fail((e as Error).message); }
    const o = await ESC.offer(ref);
    if (o.state !== 1) throw new Fail('That offer is no longer open on the escrow.');
    paid = { cur: t.cur, amt: toWhole(v.amount), tx, ref };
  }
  return must(await db.from('versus_entries').insert({ owner: uid, size, stake: b.stake, snap, power: power(snap), paid }).select().single());
  });
}

async function vsCancel(uid: string, b: any) {
  const e = must(await db.from('versus_entries').select('*').eq('id', b.id).eq('owner', uid).maybeSingle()) as any;
  if (!e || e.status !== 'open') throw new Fail('That entry is no longer open.');
  if (e.paid?.ref) {
    // Paid: the refund happens on the escrow (vsCancel from the player's wallet); only then close it here.
    if (!ESC) throw new Fail('Paid Versus is not open yet.');
    const o = await ESC.offer(e.paid.ref);
    if (o.state === 1) throw new Fail('Cancel the offer in your wallet first: that returns your stake.');
    if (o.state !== 4) throw new Fail('Someone has already taken this entry.');
  }
  const rows = must(await db.from('versus_entries').update({ status: 'cancelled' }).eq('id', e.id).eq('status', 'open').select()) as any[];
  if (!rows.length) throw new Fail('That entry is no longer open.');
  await refundSnap(e.snap);   // the fight never happened: its stamina comes back
  return rows[0];
}

async function vsTake(uid: string, b: any) {
  const e = must(await db.from('versus_entries').select('*').eq('id', b.id).maybeSingle()) as any;
  if (!e || e.status !== 'open') throw new Fail('That entry was already taken.');
  if (e.owner === uid) throw new Fail("That's your own entry.");
  if (b.keys?.length !== e.size) throw new Fail(`This is a ${e.size}v${e.size}: pick ${e.size} NFT${e.size > 1 ? 's' : ''}.`);
  const mine = await team(uid, b.keys);
  const undo = await spend(mine);
  let takerWallet = '', joinIn = 0n;
  const claimed = await guarded(undo, async () => {
  if (e.paid?.ref) {
    // Paid: the taker has already joined the offer on the escrow; check that payment first.
    if (!ESC) throw new Fail('Paid Versus is not open yet.');
    takerWallet = await walletOf(uid);
    let v; try { v = await ESC.verifyVs(String(b.tx || '').toLowerCase(), { ref: e.paid.ref, player: takerWallet, kind: 'join' }); } catch (err) { throw new Fail((err as Error).message); }
    joinIn = v.amount;
  }
  const c = must(await db.from('versus_entries').update({ status: 'matched' }).eq('id', e.id).eq('status', 'open').select()) as any[];
  if (!c.length) throw new Fail('That entry was just taken by someone else.');
  return c;
  });
  const seed = `vs:${e.id}:${Date.now()}`;
  const res = simulate(e.snap, mine, seed);
  const match = must(await db.from('matches').insert({ kind: 'versus', seed, a_owner: e.owner, b_owner: uid, a_snap: e.snap, b_snap: mine, winner: res.winner, a_entry: e.id }).select().single()) as any;
  await db.from('versus_entries').update({ match_id: match.id }).eq('id', e.id);
  let payout = 0;
  if (e.paid?.ref) {
    // Winner takes 90% of both stakes, paid by the escrow. If settling fails now, tick retries it.
    const o = await ESC!.offer(e.paid.ref).catch(() => null);
    const pot = o && o.state >= 2 ? BigInt(o.makerIn) + BigInt(o.takerIn) : WEI * BigInt(Math.round(e.paid.amt * 1e6)) / 1000000n + joinIn;
    payout = toWhole(pot - pot * BigInt(Math.round(F.vsCut * 10000)) / 10000n);
    const winner = res.winner === 'A' ? await walletOf(e.owner) : takerWallet;
    const paid = { ...e.paid, taker: uid, joinTx: String(b.tx).toLowerCase(), winner, payout };
    try { const r = await ESC!.vsSettle(e.paid.ref, winner); Object.assign(paid, { settleTx: r.hash, settled: r.mined && r.ok }); }
    catch (err) { Object.assign(paid, { settleError: String((err as Error).message).slice(0, 200) }); }
    await db.from('versus_entries').update({ paid }).eq('id', e.id);
  }
  await award(e.snap, res.winner === 'A'); await award(mine, res.winner === 'B');
  return { match, payout };
}

// ---------- Tournaments ----------
async function tourEnter(uid: string, b: any) {
  const now = Date.now(), id = Math.floor(now / CYCLE) * CYCLE;
  if (now - id >= H) throw new Fail('Entries are closed for this tournament.');
  const t = tierOf(b.tier); if (!t) throw new Fail('Unknown tier.');
  if (b.keys?.length !== 3) throw new Fail('A pod needs exactly 3 NFTs.');
  const mineAlready = must(await db.from('tour_entries').select('pod_id,snap').eq('tournament_id', id).eq('owner', uid)) as any[];
  if (mineAlready.some(x => x.pod_id === b.pod_id)) throw new Fail('That pod is already entered.');
  const used = new Set(mineAlready.flatMap(x => x.snap.map((m: any) => m.f.key)));
  if (b.keys.some((k: string) => used.has(k))) throw new Fail('One of those NFTs is already entered in another pod.');
  const snap = await team(uid, b.keys);
  const undo = await spend(snap);
  return guarded(undo, async () => {
  let paid = null;
  if (paidTier(t)) {
    // Paid tier: the player has already paid the escrow from their own wallet; check that payment.
    if (!ESC) throw new Fail('Paid tournaments are not open yet.');
    const prof = must(await db.from('profiles').select('wallet').eq('id', uid).single()) as any;
    const tx = String(b.tx || '').toLowerCase();
    const dup = must(await db.from('tour_entries').select('id').eq('paid->>tx', tx).limit(1)) as any[];
    if (dup.length) throw new Fail('That payment has already been used for an entry.');
    let v;
    try { v = await ESC.verifyEntry(tx, { start: id / 1000, tier: t.chainTier, player: prof.wallet }); }   // the contract enforces the price (+10% per extra pod)
    catch (e) { throw new Fail((e as Error).message); }
    paid = { cur: t.cur || 'PLS', amt: toWhole(v.amount), tx, ref: v.ref };
  }
  await db.from('tournaments').upsert({ id, status: 'open' }, { onConflict: 'id', ignoreDuplicates: true });
  return must(await db.from('tour_entries').insert({ tournament_id: id, tier: t.id, owner: uid, pod_id: b.pod_id, pod_name: b.pod_name, snap, power: power(snap), paid, rate }).select().single());
  });
}


// Decides which pods sit out, before round 1, so every fight is between two players' pods.
// A pod sits out only when it can't be paired: an odd number of pods (the last pod entered sits
// out), or one wallet holding more pods than everyone else together (its latest pods sit out).
// Paid pods that sit out get back exactly what they paid (see chainSettle).
function sitOuts(pods: any[]): any[] {
  const play = [...pods].sort((a, b) => Date.parse(a.entry.created_at) - Date.parse(b.entry.created_at) || String(a.entry.id).localeCompare(String(b.entry.id)));
  const out: any[] = [];
  for (;;) {
    if (play.length < 2 || new Set(play.map(p => p.owner)).size < 2) { out.push(...play.splice(0)); break; }
    const n = new Map<string, number>(); play.forEach(p => n.set(p.owner, (n.get(p.owner) || 0) + 1));
    const [top, most] = [...n].sort((a, b) => b[1] - a[1])[0];
    if (most > play.length - most) { out.push(play.splice(play.map(p => p.owner).lastIndexOf(top), 1)[0]); continue; }
    if (play.length % 2) { out.push(play.pop()); continue; }
    break;
  }
  return out;
}

// Free tier only: a pod that would sit out meets a Brawl house pod instead, so everyone plays.
// House pods are Brawl Fighters (the project's own NFTs) run by the game, scaled near the pod they
// stand in for. They're never ranked and never paid. Paid tiers keep sit-outs with full refunds.
async function housePod(like: any[], seed: string, n: number) {
  let x = 0; for (const c of seed) x = (x * 31 + c.charCodeAt(0)) >>> 0;
  const R = () => ((x = (x * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const used = new Set<number>(), snap = [];
  for (const m of like) {
    let id; do { id = 1 + Math.floor(R() * 369); } while (used.has(id)); used.add(id);
    const d = await dna('bot:brawl', id), cls = Object.keys(CLASSES)[d[10] % 4], k = 0.94 + R() * 0.1, st: any = {};
    STATS.forEach((q: string) => (st[q] = Math.round(m.s[q] * k))); st.power = STATS.reduce((a: number, q: string) => a + st[q], 0);
    snap.push({ f: { key: `bot:brawl:${id}`, contract: 'bot:brawl', tokenId: id, name: `Brawl #${id}`, collection: 'Brawl Fighters', cls, skill: CLASSES[cls].skills[d[12] % 3], level: m.f.level, dna: hex(d) }, s: st, owner: null });
  }
  return { entry: { id: `house:${seed}:${n}` }, label: 'Brawl House', snap, owner: 'house', house: true, pts: 0, wins: 0, stakes: 0, met: new Set<string>() };
}

// Pairs one round; never two pods of one wallet (sitOuts, or house pods on the free tier, make that possible).
// Round 1: the top half by power meets the bottom half, so stronger pods get their edge.
// Later rounds: pods with similar records meet, avoiding repeat meetings where possible.
function pairRound(order: any[], r: number, prev: [any, any][] | null): [any, any][] {
  const pos = new Map(order.map((p, i) => [p, i]));
  const half = order.length / 2;
  const pref = (a: any, b: any) => r === 0 ? Math.abs(pos.get(b)! - (pos.get(a)! + half)) : pos.get(b)! - pos.get(a)!;
  const match = (rematch: boolean): [any, any][] | null => {
    let steps = 0; const used = new Set<any>(), out: [any, any][] = [];
    const go = (): boolean => {
      if (++steps > 20000) return false;
      const a = order.find(p => !used.has(p)); if (!a) return true;
      used.add(a);
      const cands = order.filter(b => !used.has(b) && b.owner !== a.owner && (rematch || !a.met.has(b.entry.id))).sort((x, y) => pref(a, x) - pref(a, y));
      for (const b of cands) { used.add(b); out.push([a, b]); if (go()) return true; out.pop(); used.delete(b); }
      used.delete(a); return false;
    };
    return go() ? out : null;
  };
  const m = match(false) || match(true);
  if (m) return m;
  if (prev) return prev.map(([a, b]) => [a, b]);          // a round-1 pairing is always valid again
  // Guaranteed pairing: group pods by wallet (largest first) and pair position i with i + n/2.
  const n = new Map<string, number>(); order.forEach(p => n.set(p.owner, (n.get(p.owner) || 0) + 1));
  const byWallet = [...order].sort((a, b) => n.get(b.owner)! - n.get(a.owner)! || String(a.owner).localeCompare(String(b.owner)));
  return byWallet.slice(0, half).map((a, i) => [a, byWallet[i + half]] as [any, any]);
}

// One table per tier: every pod from every player is ranked together (paid tiers: each fight is its
// own pot). Pods that can't be paired sit out first (sitOuts); then 3 rounds, Swiss style (pairRound):
// only players' pods, never two from the same wallet, repeat meetings only when unavoidable.
async function groupTournament(id: number) {
  const claimed = must(await db.from('tournaments').update({ status: 'grouped', grouped_at: new Date().toISOString() }).eq('id', id).eq('status', 'open').select()) as any[];
  if (!claimed.length) return 0;
  const entries = must(await db.from('tour_entries').select('*').eq('tournament_id', id).eq('status', 'entered')) as any[];
  let tables = 0;
  for (const t of F.tiers) {
    const list = entries.filter(e => e.tier === t.id);
    if (!list.length) continue;
    const all = list.map(e => ({ entry: e, label: e.pod_name || 'Pod', snap: e.snap, owner: e.owner, pts: 0, wins: 0, stakes: 0, met: new Set<string>() }));
    const benched = sitOuts(all);
    if (!paidTier(t)) {                // free tier: everyone plays; benched pods get a house rival
      for (const [i, p] of benched.entries()) all.push(await housePod(p.snap, `${id}:${t.id}`, i));
      benched.length = 0;
    }
    for (const p of benched) must(await db.from('tour_entries').update({ group_no: 0, points: 0, place: null, payout: 0, status: 'out' }).eq('id', p.entry.id));
    const pods = all.filter(p => !benched.includes(p));
    if (!pods.length) continue;
    const rows: any[] = []; let prev: [any, any][] | null = null;
    for (let r = 0; r < 3; r++) {
      const order = [...pods].sort((a, b) => b.pts - a.pts || b.wins - a.wins || power(b.snap) - power(a.snap));
      const pairs = pairRound(order, r, prev); if (r === 0) prev = pairs;
      for (const [a, b] of pairs) {
        const seed = `tour:${id}:${t.id}:${r}:${a.entry.id}:${b.entry.id}`, res = simulate(a.snap, b.snap, seed);
        const aw = res.winner === 'A';
        a.pts += aw ? 3 : 1; a.wins += aw ? 1 : 0;
        b.pts += aw ? 1 : 3; b.wins += aw ? 0 : 1; a.met.add(b.entry.id); b.met.add(a.entry.id);
        (aw ? a : b).stakes += 2;              // the winner takes both pods' stakes for this round
        rows.push({ kind: 'tour', seed, tournament_id: id, tier: t.id, group_no: 0, round: r + 1, visible_at: new Date(id + H + r * 20 * 6e4).toISOString(),
          a_owner: a.house ? null : a.owner, b_owner: b.house ? null : b.owner, a_snap: a.snap, b_snap: b.snap, a_label: a.label, b_label: b.label,
          a_entry: a.house ? null : a.entry.id, b_entry: b.house ? null : b.entry.id, winner: res.winner });
      }
    }
    for (let x = 0; x < rows.length; x += 200) must(await db.from('matches').insert(rows.slice(x, x + 200)));
    const ranked = pods.filter(p => !p.house).sort((a, b) => b.pts - a.pts || b.wins - a.wins || power(b.snap) - power(a.snap));
    // Winnings (paid tiers only), in the tier's currency: one stake = 90% / 3 of the base pod as the
    // escrow holds it ($BRAWL pots hold 99% of the price after the token's burn), and a pod wins
    // 2 stakes per fight won. The on-chain amounts are worked out again exactly in chainSettle.
    const base = isBrawl(t) ? t.brawl * 0.99 : (t.pls || 0);
    const stake = base * F.split.stakes / F.rounds;
    for (const [place, p] of ranked.entries()) {
      await db.from('tour_entries').update({ group_no: 0, points: p.pts, place, payout: paidTier(t) ? p.stakes * stake : 0, status: 'grouped' }).eq('id', p.entry.id);
    }
    tables++;
  }
  return tables;
}

// Paid tables are paid out by the escrow. The tournament is only marked settled once every
// paid table is settled on-chain (or left for refunds). Safe to call again on every tick.
async function chainSettle(id: number, entries: any[]) {
  const row = must(await db.from('tournaments').select('chain').eq('id', id).single()) as any;
  const chain = { ...(row.chain || {}) }; let pending = false;
  for (const t of F.tiers.filter(paidTier)) {
    const list = entries.filter(e => e.tier === t.id && e.paid?.ref);
    if (chain[t.id]?.done) continue;
    if (!list.length) {                    // nobody played this tier: settle anyway if pods sat out, so they're refunded now
      const anyOut = must(await db.from('tour_entries').select('id').eq('tournament_id', id).eq('tier', t.id).eq('status', 'out')) as any[];
      if (!anyOut.length) continue;
    }
    if (!ESC) { pending = true; continue; }
    const pot = await ESC.pot(id / 1000, t.chainTier);
    if (pot.settled) { chain[t.id] = { ...(chain[t.id] || {}), done: true }; continue; }
    // Every entry on the chain: the ones that played get winnings; pods that sat out, and any
    // payment that never became a registered pod, get back exactly what they paid.
    const onChain = await ESC.entries(id / 1000, t.chainTier);
    const benched = must(await db.from('tour_entries').select('paid').eq('tournament_id', id).eq('tier', t.id).eq('status', 'out')) as any[];
    const played = new Set(list.map(e => String(e.paid.ref).toLowerCase()));
    if (onChain.length !== pot.entries || [...played].some(r => !onChain.some((c: any) => String(c.ref).toLowerCase() === r))) {
      // The chain and the server disagree about a played pod: don't guess. Nobody is paid out;
      // after 24 hours every player can take their entry back from the contract.
      chain[t.id] = { done: true, refund: true, note: `escrow lists ${onChain.length} of ${pot.entries} entries; server has ${list.length} played` };
      await db.from('tour_entries').update({ payout: 0, status: 'refunded' }).eq('tournament_id', id).eq('tier', t.id).in('status', ['grouped', 'out']);
      continue;
    }
    const out = onChain.filter((c: any) => !played.has(String(c.ref).toLowerCase())).map((c: any) => c.ref);
    const unregistered = out.length - benched.length;
    if (chain[t.id]?.tx && Date.now() - chain[t.id].sent < 10 * 6e4) { pending = true; continue; }   // wait for the last attempt
    // Each entry's winnings in wei, from its stakes: one stake = 90% / 3 of the pot's base as the escrow
    // holds it (PLS: the price; $BRAWL: what arrived after the burn), rounded down to whole wei.
    const stakeWei = BigInt(pot.price) * BigInt(Math.round(F.split.stakes * 10000)) / 10000n / BigInt(F.rounds);
    const base = isBrawl(t) ? t.brawl * 0.99 : t.pls;
    const won = list.filter(e => Number(e.payout) > 0);
    const refs = won.map(e => e.paid.ref), amounts = won.map(e => BigInt(Math.round(Number(e.payout) * F.rounds / (base * F.split.stakes))) * stakeWei);
    try {
      const r = await ESC.settle(id / 1000, t.chainTier, refs, amounts, out);
      chain[t.id] = { tx: r.hash, sent: Date.now(), done: r.mined && r.ok, satOut: out.length, ...(unregistered > 0 ? { unregistered } : {}) };
      if (!chain[t.id].done) pending = true;
    } catch (e) { chain[t.id] = { ...(chain[t.id] || {}), error: String((e as Error).message).slice(0, 200), sent: Date.now() }; pending = true; }
  }
  await db.from('tournaments').update({ chain }).eq('id', id);
  return !pending;
}

async function settleTournament(id: number) {
  const entries = must(await db.from('tour_entries').select('*').eq('tournament_id', id).eq('status', 'grouped')) as any[];
  if (!(await chainSettle(id, entries))) return -1;   // try again next tick
  const claimed = must(await db.from('tournaments').update({ status: 'settled', settled_at: new Date().toISOString() }).eq('id', id).eq('status', 'grouped').select()) as any[];
  if (!claimed.length) return 0;
  for (const t of F.tiers.filter((x: any) => x.pls && !isBrawl(x))) {   // the PLS totals on /stats
    const n = entries.filter(e => e.tier === t.id && e.paid?.ref).length;
    if (n) { const paidIn = entries.filter(e => e.tier === t.id && e.paid?.ref).reduce((a, e) => a + Number(e.paid.amt), 0);
      await db.rpc('eco_add', { p_pls: paidIn, p_bought: 0, p_burned: 0, p_treasury: paidIn - n * t.pls * F.split.stakes }); }
  }
  const ms = must(await db.from('matches').select('*').eq('tournament_id', id)) as any[];
  for (const m of ms) { await award(m.a_snap, m.winner === 'A'); await award(m.b_snap, m.winner === 'B'); }
  await db.from('tour_entries').update({ status: 'settled' }).eq('tournament_id', id).eq('status', 'grouped');
  return entries.length;
}

// Paid Versus fights whose on-chain payout didn't go through straight away: try again.
async function vsRetry() {
  if (!ESC) return 0;
  const rows = must(await db.from('versus_entries').select('id,paid').eq('status', 'matched').not('paid', 'is', null).limit(20)) as any[];
  let n = 0;
  for (const e of rows) {
    const p = e.paid; if (!p?.ref || !p.winner || p.settled || p.refunded) continue;
    try {
      const o = await ESC.offer(p.ref);
      if (o.state === 3) p.settled = true;
      else if (o.state === 5) p.refunded = true;
      else if (o.state === 2 && !(p.settleTx && Date.now() - (p.sentAt || 0) < 10 * 6e4)) { const r = await ESC.vsSettle(p.ref, p.winner); Object.assign(p, { settleTx: r.hash, sentAt: Date.now(), settled: r.mined && r.ok }); }
      await db.from('versus_entries').update({ paid: p }).eq('id', e.id); n++;
    } catch { /* next tick */ }
  }
  return n;
}

async function tick() {
  const now = Date.now(), done: Record<string, number> = {};
  const vr = await vsRetry(); if (vr) done.vsRetry = vr;
  const open = must(await db.from('tournaments').select('id').eq('status', 'open').lte('id', now - H)) as any[];
  for (const t of open) done['grouped:' + t.id] = await groupTournament(Number(t.id));
  const grouped = must(await db.from('tournaments').select('id').eq('status', 'grouped').lte('id', now - 2 * H)) as any[];
  for (const t of grouped) done['settled:' + t.id] = await settleTournament(Number(t.id));
  return done;
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const b = await req.json().catch(() => ({}));
    if (b.action === 'tick') return out({ ok: true, done: await tick() });
    if (b.action === 'guest_play') return out(await guestPlay(req, b));
    const u = await userOf(req);
    if (!u) return out({ error: 'Sign in with your wallet first.' }, 401);
    switch (b.action) {
      case 'me': { const bal = must(await db.rpc('bal_ensure', { p: u.id })); const eco = must(await db.from('eco').select('*').eq('id', 1).single()); return out({ balance: bal, eco }); }
      case 'vs_post': return out({ entry: await vsPost(u.id, b) });
      case 'vs_cancel': return out({ entry: await vsCancel(u.id, b) });
      case 'vs_take': return out(await vsTake(u.id, b));
      case 'tour_enter': return out({ entry: await tourEnter(u.id, b) });
      default: return out({ error: 'Unknown action' }, 400);
    }
  } catch (e) {
    return out({ error: e instanceof Fail ? e.message : 'Server error: ' + (e as Error).message }, e instanceof Fail ? 400 : 500);
  }
});
