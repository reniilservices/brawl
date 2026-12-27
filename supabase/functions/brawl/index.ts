// Brawl game server (Supabase Edge Function).
// Runs every real fight with the same seeded battle code as the game (battle.js),
// holds test balances, matches Versus entries, groups tournament pods and pays out.
// Actions (POST JSON {action, ...}):
//   me                       balance + buyback/burn tracker
//   vs_post  {size, stake, keys, cur}      post a Versus entry
//   vs_cancel {id}                         cancel your open entry (refund)
//   vs_take  {id, keys, cur}               take someone's entry: fight runs now
//   tour_enter {tier, pod_id, pod_name, keys, cur}
//   tick                                   group / settle due tournaments (safe to call any time)
import { createClient } from 'npm:@supabase/supabase-js@2';
import { simulate } from './battle.js';
import { finalStats, dna, STATS, CLASSES } from './stats.js';
import { CONFIG } from './config.js';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const out = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'content-type': 'application/json' } });
class Fail extends Error {}
const must = <T>(r: { data: T; error: unknown }) => { if (r.error) throw new Error((r.error as { message: string }).message); return r.data; };

const F = CONFIG.fees, H = 3600e3, CYCLE = 3 * H;
const tierOf = (id: string) => F.tiers.find((t: { id: string }) => t.id === id);
const rate = F.testPlsPerBrawl;                         // TODO: live PulseX average once $BRAWL launches
const fullBrawl = (t: { pls: number }) => t.pls / rate;
const brawlPrice = (t: { pls: number }) => Math.max(1, Math.round(fullBrawl(t) * (1 - F.brawlDiscount)));
const priceOf = (t: { pls: number }, cur: string) => cur === 'BRAWL' ? { cur: 'BRAWL', amt: brawlPrice(t) } : { cur: 'PLS', amt: t.pls };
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
// Base stats and skill are recomputed from the NFT's DNA, so they can't be edited;
// level comes from the server; bonuses are capped by finalStats.
async function team(owner: string, keys: string[]) {
  if (!Array.isArray(keys) || !keys.length || new Set(keys).size !== keys.length) throw new Fail('Pick different NFTs.');
  const rows = must(await db.from('fighters').select('*').eq('owner', owner).in('key', keys)) as any[];
  if (rows.length !== keys.length) throw new Fail('Some of those NFTs are not registered to you.');
  const snap = [];
  for (const k of keys) {
    const r = rows.find(x => x.key === k), f = { ...r.data };
    const d = await dna(r.contract, r.token_id);
    f.base = {}; STATS.forEach((s: string, i: number) => (f.base[s] = 40 + (((d[i * 2] << 8) | d[i * 2 + 1]) % 21)));
    if (!CLASSES[f.cls]) f.cls = Object.keys(CLASSES)[d[10] % 4];
    f.skill = CLASSES[f.cls].skills[d[12] % 3];
    f.level = r.level; f.xp = r.xp; f.demo = false;
    const s = finalStats(f, f.col || null);
    snap.push({ f: { key: f.key, contract: f.contract, tokenId: f.tokenId, name: f.name, collection: f.collection, image: f.image, images: (f.images || []).slice(0, 4), cls: f.cls, skill: f.skill, level: f.level, dna: f.dna, traits: f.traits }, s, owner });
  }
  return snap;
}
const power = (snap: any[]) => snap.reduce((a, m) => a + m.s.power, 0);

async function charge(owner: string, t: any, cur: string) {
  if (!t.pls) return null;   // free entry (paid entries are off until launch)
  const paid = priceOf(t, cur);
  const ok = must(await db.rpc('bal_debit', { p: owner, cur: paid.cur, amt: paid.amt }));
  if (!ok) throw new Fail(`Not enough ${paid.cur === 'PLS' ? 'PLS' : '$BRAWL'} (test balance).`);
  return paid;
}
const refund = (owner: string, paid: any) => paid ? db.rpc('bal_credit', { p: owner, cur: paid.cur, amt: paid.amt }) : null;

// Pot of `entries` valued at the tier price; PLS entries are bought back as $BRAWL.
async function potSplit(t: any, paidList: any[]) {
  if (!t.pls) return 0;
  const pot = fullBrawl(t) * paidList.length;
  const plsN = paidList.filter(p => p.cur === 'PLS').length;
  const discount = paidList.filter(p => p.cur === 'BRAWL').reduce((a, p) => a + (fullBrawl(t) - p.amt), 0);
  await db.rpc('eco_add', { p_pls: plsN * t.pls, p_bought: plsN * fullBrawl(t), p_burned: pot * F.split.burn, p_treasury: pot * F.split.treasury - discount });
  return pot * F.split.prizes;
}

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
  if (t) { payout = Math.round(await potSplit(t, [e.paid, paid])); await db.rpc('bal_credit', { p: res.winner === 'A' ? e.owner : uid, cur: 'BRAWL', amt: payout }); }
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
  await db.from('tournaments').upsert({ id, status: 'open' }, { onConflict: 'id', ignoreDuplicates: true });
  const paid = await charge(uid, t, b.cur);
  try {
    return must(await db.from('tour_entries').insert({ tournament_id: id, tier: t.id, owner: uid, pod_id: b.pod_id, pod_name: b.pod_name, snap, power: power(snap), paid, rate }).select().single());
  } catch (e) { await refund(uid, paid); throw e; }
}

function botPod(like: any[], seed: string, n = 0) {
  let x = 0; for (const c of seed) x = (x * 31 + c.charCodeAt(0)) >>> 0;
  const R = () => ((x = (x * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const name = BOTS[(Math.floor(R() * BOTS.length) + n * 3) % BOTS.length];
  return { label: name, snap: like.map((m, i) => { const k = 0.94 + R() * 0.1, s: any = {}; STATS.forEach((st: string) => (s[st] = Math.round(m.s[st] * k))); s.power = STATS.reduce((a: number, st: string) => a + s[st], 0);
    return { f: { key: `bot:${seed}:${i}`, name: `${name} #${100 + Math.floor(R() * 900)}`, collection: 'Rival pod', cls: m.f.cls, skill: m.f.skill, level: m.f.level, dna: '' }, s, owner: null }; }) };
}

// One table per tier: every pod from every player is ranked together. Each of the 3 rounds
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
    const pods = list.map(e => ({ entry: e, label: e.pod_name || 'Pod', snap: e.snap, owner: e.owner, pts: 0, wins: 0, met: new Set<string>() }));
    const rows: any[] = []; let botN = 0;
    for (let r = 0; r < 3; r++) {
      const order = [...pods].sort((a, b) => b.pts - a.pts || b.wins - a.wins || power(b.snap) - power(a.snap));
      const free = [...order], pairs: [any, any][] = [];
      while (free.length) {
        const a = free.shift();
        const k = free.findIndex(b => b.owner !== a.owner && !a.met.has(b.entry.id));
        if (k >= 0) { const b = free.splice(k, 1)[0]; pairs.push([a, b]); }
        else { const bp = botPod(a.snap, `${id}:${t.id}:${r}:${a.entry.id}`, botN++); pairs.push([a, { entry: null, label: bp.label, snap: bp.snap, owner: null, pts: 0, wins: 0, met: new Set() }]); }
      }
      for (const [a, b] of pairs) {
        const seed = `tour:${id}:${t.id}:${r}:${a.entry.id}:${b.entry?.id || 'bot' + botN}`, res = simulate(a.snap, b.snap, seed);
        const aw = res.winner === 'A';
        a.pts += aw ? 3 : 1; a.wins += aw ? 1 : 0;
        if (b.entry) { b.pts += aw ? 1 : 3; b.wins += aw ? 0 : 1; a.met.add(b.entry.id); b.met.add(a.entry.id); }
        rows.push({ kind: 'tour', seed, tournament_id: id, tier: t.id, group_no: 0, round: r + 1, visible_at: new Date(id + H + r * 20 * 6e4).toISOString(),
          a_owner: a.owner, b_owner: b.owner, a_snap: a.snap, b_snap: b.snap, a_label: a.label, b_label: b.label,
          a_entry: a.entry.id, b_entry: b.entry?.id || null, winner: res.winner });
      }
    }
    for (let x = 0; x < rows.length; x += 200) must(await db.from('matches').insert(rows.slice(x, x + 200)));
    const ranked = [...pods].sort((a, b) => b.pts - a.pts || b.wins - a.wins || power(b.snap) - power(a.snap));
    // Prizes (only when paid entries are live): the top places share the prize part of the pot.
    const prize = fullBrawl(t) * pods.length * F.split.prizes;
    for (const [place, p] of ranked.entries()) {
      const share = F.places[place] || 0;
      await db.from('tour_entries').update({ group_no: 0, points: p.pts, place, payout: Math.round(prize * share), status: 'grouped' }).eq('id', p.entry.id);
    }
    tables++;
  }
  return tables;
}

async function settleTournament(id: number) {
  const claimed = must(await db.from('tournaments').update({ status: 'settled', settled_at: new Date().toISOString() }).eq('id', id).eq('status', 'grouped').select()) as any[];
  if (!claimed.length) return 0;
  const entries = must(await db.from('tour_entries').select('*').eq('tournament_id', id).eq('status', 'grouped')) as any[];
  for (const t of F.tiers) {
    const list = entries.filter(e => e.tier === t.id);
    const byGroup = new Map<number, any[]>(); list.forEach(e => byGroup.set(e.group_no, [...(byGroup.get(e.group_no) || []), e]));
    for (const g of byGroup.values()) await potSplit(t, g.map(e => e.paid));
  }
  for (const e of entries) { if (e.payout > 0) await db.rpc('bal_credit', { p: e.owner, cur: 'BRAWL', amt: e.payout }); }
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
