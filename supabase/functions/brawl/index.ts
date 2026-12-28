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
import { createClient } from 'npm:@supabase/supabase-js@2';
import { simulate } from './battle.js';
import { finalStats, dna, STATS, CLASSES } from './stats.js';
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
const BOTS = ['SaucerKing', 'PeacockMaxi', 'HexHodler', 'FloorSweeper', 'PLSorBust', 'JpegJanitor', 'NodeRunner', 'DiamondPaws', 'BurnBaron', 'ValidatorVal'];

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
    f.cls = POWER.classOf(pw.meta, d);
    f.skill = CLASSES[f.cls].skills[d[12] % 3];
    f.p2 = pw.p2; f.rarityBonus = 0; f.traits = pw.traits;
    f.level = r.level; f.xp = r.xp; f.demo = false;
    const s = finalStats(f, pw.col);
    snap.push({ f: { key: f.key, contract: f.contract, tokenId: f.tokenId, name: f.name, collection: f.collection, image: f.image, images: (f.images || []).slice(0, 4), cls: f.cls, skill: f.skill, level: f.level, dna: f.dna, traits: f.traits }, s, owner });
  }
  return snap;
}
const power = (snap: any[]) => snap.reduce((a, m) => a + m.s.power, 0);

// Versus has no paid stakes yet (they need their own escrow pots), so nothing is ever charged here.
async function charge(_owner: string, t: any, _cur: string) {
  if (!t || !t.pls) return null;
  throw new Fail('Paid Versus stakes are not available yet.');
}
const refund = (_owner: string, _paid: any) => null;

async function award(snap: any[], won: boolean) {
  const week = weekId();
  for (const m of snap) {
    if (!m.owner) continue;   // bot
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
  const snap = await team(uid, b.keys);
  if (!CONFIG.versus.stakes.includes(b.stake)) throw new Fail(F.paidLive ? 'Unknown stake.' : 'Only free fights until $BRAWL launches.');
  const t = b.stake === 'free' ? null : tierOf(b.stake);
  if (b.stake !== 'free' && !t) throw new Fail('Unknown stake.');
  const paid = t ? await charge(uid, t, b.cur) : null;
  try {
    return must(await db.from('versus_entries').insert({ owner: uid, size, stake: b.stake, snap, power: power(snap), paid }).select().single());
  } catch (e) { await refund(uid, paid); throw e; }
}

async function vsCancel(uid: string, b: any) {
  const rows = must(await db.from('versus_entries').update({ status: 'cancelled' }).eq('id', b.id).eq('owner', uid).eq('status', 'open').select()) as any[];
  if (!rows.length) throw new Fail('That entry is no longer open.');
  await refund(uid, rows[0].paid);
  return rows[0];
}

async function vsTake(uid: string, b: any) {
  const e = must(await db.from('versus_entries').select('*').eq('id', b.id).maybeSingle()) as any;
  if (!e || e.status !== 'open') throw new Fail('That entry was already taken.');
  if (e.owner === uid) throw new Fail("That's your own entry.");
  if (b.keys?.length !== e.size) throw new Fail(`This is a ${e.size}v${e.size}: pick ${e.size} NFT${e.size > 1 ? 's' : ''}.`);
  const mine = await team(uid, b.keys);
  const claimed = must(await db.from('versus_entries').update({ status: 'matched' }).eq('id', e.id).eq('status', 'open').select()) as any[];
  if (!claimed.length) throw new Fail('That entry was just taken by someone else.');
  const t = e.stake === 'free' ? null : tierOf(e.stake);
  let paid = null;
  try { paid = t ? await charge(uid, t, b.cur) : null; }
  catch (err) { await db.from('versus_entries').update({ status: 'open' }).eq('id', e.id); throw err; }
  const seed = `vs:${e.id}:${Date.now()}`;
  const res = simulate(e.snap, mine, seed);
  const match = must(await db.from('matches').insert({ kind: 'versus', seed, a_owner: e.owner, b_owner: uid, a_snap: e.snap, b_snap: mine, winner: res.winner, a_entry: e.id }).select().single()) as any;
  await db.from('versus_entries').update({ match_id: match.id }).eq('id', e.id);
  let payout = 0;
  // Versus is free for now (paid stakes would need their own escrow pots), so there is no payout.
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
  let paid = null;
  if (t.pls) {
    // Paid tier: the player has already paid the escrow from their own wallet; check that payment.
    if (!ESC) throw new Fail('Paid tournaments are not open yet.');
    const prof = must(await db.from('profiles').select('wallet').eq('id', uid).single()) as any;
    const tx = String(b.tx || '').toLowerCase();
    const dup = must(await db.from('tour_entries').select('id').eq('paid->>tx', tx).limit(1)) as any[];
    if (dup.length) throw new Fail('That payment has already been used for an entry.');
    let v;
    try { v = await ESC.verifyEntry(tx, { start: id / 1000, tier: t.chainTier, player: prof.wallet }); }   // the contract enforces the price (+10% per extra pod)
    catch (e) { throw new Fail((e as Error).message); }
    paid = { cur: 'PLS', amt: Number(v.amount / WEI), tx, ref: v.ref };
  }
  await db.from('tournaments').upsert({ id, status: 'open' }, { onConflict: 'id', ignoreDuplicates: true });
  return must(await db.from('tour_entries').insert({ tournament_id: id, tier: t.id, owner: uid, pod_id: b.pod_id, pod_name: b.pod_name, snap, power: power(snap), paid, rate }).select().single());
}

function botPod(like: any[], seed: string, n = 0) {
  let x = 0; for (const c of seed) x = (x * 31 + c.charCodeAt(0)) >>> 0;
  const R = () => ((x = (x * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const name = BOTS[(Math.floor(R() * BOTS.length) + n * 3) % BOTS.length];
  return { label: name, snap: like.map((m, i) => { const k = 0.94 + R() * 0.1, s: any = {}; STATS.forEach((st: string) => (s[st] = Math.round(m.s[st] * k))); s.power = STATS.reduce((a: number, st: string) => a + s[st], 0);
    return { f: { key: `bot:${seed}:${i}`, name: `${name} #${100 + Math.floor(R() * 900)}`, collection: 'Rival pod', cls: m.f.cls, skill: m.f.skill, level: m.f.level, dna: '' }, s, owner: null }; }) };
}

// Pairs one round. Round 1: the top half by power meets the bottom half, so stronger pods get their
// edge. Later rounds: pods with similar records meet. Never two pods of one wallet. A real opponent is
// always preferred: first with no repeat meetings, then allowing a rematch; a computer pod only when the
// numbers leave no other way (an odd count, or one wallet holding most of the pods).
function pairRound(order: any[], r: number, bot: (a: any) => any): [any, any][] {
  const pos = new Map(order.map((p, i) => [p, i]));
  const half = Math.ceil(order.length / 2);
  const pref = (a: any, b: any) => r === 0 ? Math.abs(pos.get(b)! - (pos.get(a)! + half)) : pos.get(b)! - pos.get(a)!;
  const match = (list: any[], rematch: boolean): [any, any][] | null => {
    let steps = 0; const used = new Set<any>(), out: [any, any][] = [];
    const go = (): boolean => {
      if (++steps > 20000) return false;
      const a = list.find(p => !used.has(p)); if (!a) return true;
      used.add(a);
      const cands = list.filter(b => !used.has(b) && b.owner !== a.owner && (rematch || !a.met.has(b.entry.id))).sort((x, y) => pref(a, x) - pref(a, y));
      for (const b of cands) { used.add(b); out.push([a, b]); if (go()) return true; out.pop(); used.delete(b); }
      used.delete(a); return false;
    };
    return go() ? out : null;
  };
  // Odd count: one pod meets a computer pod: the lowest-placed one that hasn't yet, where the rest still pair up.
  const byes = order.length % 2 ? [...order].reverse().sort((a, b) => (a.bots || 0) - (b.bots || 0)) : [null];
  for (const rematch of [false, true]) {
    for (const bye of byes.slice(0, 8)) {
      const m = match(order.filter(p => p !== bye), rematch);
      if (m) return bye ? [...m, [bye, bot(bye)]] : m;
    }
  }
  // No full pairing exists (one wallet holds most pods): pair whoever can, computer pods for the rest.
  const free = [...order], pairs: [any, any][] = [];
  while (free.length) {
    const a = free.shift();
    const k = free.findIndex(b => b.owner !== a.owner);
    pairs.push(k >= 0 ? [a, free.splice(k, 1)[0]] : [a, bot(a)]);
  }
  return pairs;
}

// One table per tier: every pod from every player is ranked together (paid tiers: each fight is its own pot). Each of the 3 rounds
// pairs pods on similar points (Swiss style), never two pods from the same wallet and never
// the same two pods twice. A pod with no valid opponent meets a computer pod of similar power
// (computer pods are not ranked).
async function groupTournament(id: number) {
  const claimed = must(await db.from('tournaments').update({ status: 'grouped', grouped_at: new Date().toISOString() }).eq('id', id).eq('status', 'open').select()) as any[];
  if (!claimed.length) return 0;
  const entries = must(await db.from('tour_entries').select('*').eq('tournament_id', id).eq('status', 'entered')) as any[];
  let tables = 0;
  for (const t of F.tiers) {
    const list = entries.filter(e => e.tier === t.id);
    if (!list.length) continue;
    const pods = list.map(e => ({ entry: e, label: e.pod_name || 'Pod', snap: e.snap, owner: e.owner, pts: 0, wins: 0, stakes: 0, met: new Set<string>() }));
    const rows: any[] = []; let botN = 0;
    for (let r = 0; r < 3; r++) {
      const order = [...pods].sort((a, b) => b.pts - a.pts || b.wins - a.wins || power(b.snap) - power(a.snap));
      const bot = (a: any) => { const bp = botPod(a.snap, `${id}:${t.id}:${r}:${a.entry.id}`, botN++); a.bots = (a.bots || 0) + 1;
        return { entry: null, label: bp.label, snap: bp.snap, owner: null, pts: 0, wins: 0, met: new Set() }; };
      const pairs = pairRound(order, r, bot);
      for (const [a, b] of pairs) {
        const seed = `tour:${id}:${t.id}:${r}:${a.entry.id}:${b.entry?.id || 'bot' + botN}`, res = simulate(a.snap, b.snap, seed);
        const aw = res.winner === 'A';
        a.pts += aw ? 3 : 1; a.wins += aw ? 1 : 0;
        if (b.entry) {
          b.pts += aw ? 1 : 3; b.wins += aw ? 0 : 1; a.met.add(b.entry.id); b.met.add(a.entry.id);
          (aw ? a : b).stakes += 2;            // the winner takes both pods' stakes for this round
        } else a.stakes += 1;                  // against a computer pod the stake comes back, win or lose
        rows.push({ kind: 'tour', seed, tournament_id: id, tier: t.id, group_no: 0, round: r + 1, visible_at: new Date(id + H + r * 20 * 6e4).toISOString(),
          a_owner: a.owner, b_owner: b.owner, a_snap: a.snap, b_snap: b.snap, a_label: a.label, b_label: b.label,
          a_entry: a.entry.id, b_entry: b.entry?.id || null, winner: res.winner });
      }
    }
    for (let x = 0; x < rows.length; x += 200) must(await db.from('matches').insert(rows.slice(x, x + 200)));
    const ranked = [...pods].sort((a, b) => b.pts - a.pts || b.wins - a.wins || power(b.snap) - power(a.snap));
    // Winnings (paid tiers only), in PLS: one stake = 85% / 3 of the base price, so a pod wins
    // 2 stakes per fight won against a player and gets 1 back per fight against a computer pod.
    // All stakes add up to the 85% of base entries the escrow requires (to within rounding).
    const stake = t.pls * F.split.stakes / F.rounds;
    for (const [place, p] of ranked.entries()) {
      await db.from('tour_entries').update({ group_no: 0, points: p.pts, place, payout: t.pls ? p.stakes * stake : 0, status: 'grouped' }).eq('id', p.entry.id);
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
  for (const t of F.tiers.filter((x: any) => x.pls)) {
    const list = entries.filter(e => e.tier === t.id && e.paid?.ref);
    if (!list.length || chain[t.id]?.done) continue;
    if (!ESC) { pending = true; continue; }
    const pot = await ESC.pot(id / 1000, t.chainTier);
    if (pot.settled) { chain[t.id] = { ...(chain[t.id] || {}), done: true }; continue; }
    if (pot.entries !== list.length) {
      // A payment reached the escrow without a recorded entry (or the reverse): don't guess.
      // Nobody is paid out; after 24 hours every player can take their entry back from the contract.
      chain[t.id] = { done: true, refund: true, note: `escrow has ${pot.entries} entries, server has ${list.length}` };
      await db.from('tour_entries').update({ payout: 0, status: 'refunded' }).eq('tournament_id', id).eq('tier', t.id);
      continue;
    }
    if (chain[t.id]?.tx && Date.now() - chain[t.id].sent < 10 * 6e4) { pending = true; continue; }   // wait for the last attempt
    // Each entry's winnings in wei, from its stakes: the 85% of base entries the escrow expects (rounded down to whole wei).
    const stakeWei = BigInt(t.pls) * WEI * BigInt(Math.round(F.split.stakes * 10000)) / 10000n / BigInt(F.rounds);
    const won = list.filter(e => Number(e.payout) > 0);
    const refs = won.map(e => e.paid.ref), amounts = won.map(e => BigInt(Math.round(Number(e.payout) * F.rounds / (t.pls * F.split.stakes))) * stakeWei);
    try {
      const r = await ESC.settle(id / 1000, t.chainTier, refs, amounts);
      chain[t.id] = { tx: r.hash, sent: Date.now(), done: r.mined && r.ok };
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
  for (const t of F.tiers.filter((x: any) => x.pls)) {
    const n = entries.filter(e => e.tier === t.id && e.paid?.ref).length;
    if (n) { const paidIn = entries.filter(e => e.tier === t.id && e.paid?.ref).reduce((a, e) => a + Number(e.paid.amt), 0);
      await db.rpc('eco_add', { p_pls: paidIn, p_bought: 0, p_burned: n * t.pls * F.split.launchpool, p_treasury: paidIn - n * t.pls * (F.split.stakes + F.split.launchpool) }); }
  }
  const ms = must(await db.from('matches').select('*').eq('tournament_id', id)) as any[];
  for (const m of ms) { await award(m.a_snap, m.winner === 'A'); await award(m.b_snap, m.winner === 'B'); }
  await db.from('tour_entries').update({ status: 'settled' }).eq('tournament_id', id).eq('status', 'grouped');
  return entries.length;
}

async function tick() {
  const now = Date.now(), done: Record<string, number> = {};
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
