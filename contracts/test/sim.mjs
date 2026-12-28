// Simulation: 10 made-up players enter random pods in one paid Bronze tournament.
// Runs the real game server (index.ts) and the real BrawlEscrow contract on a local chain,
// with the in-memory database. Usage: node sim.mjs [seed]
import ganache from 'ganache';
import * as accounts from 'viem/accounts';
import { ethers } from 'ethers';
import esbuild from 'esbuild';
import fs from 'fs';
import * as E from '../../js/escrow.js';
import { DB } from './fake-supabase.mjs';
const here = p => new URL(p, import.meta.url).pathname;

const SEED = Number(process.argv[2] || 2026);
let s = SEED >>> 0; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const pick = a => a[Math.floor(rnd() * a.length)], int = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));

const CYCLE = 3 * 3600e3, H = 3600e3; let NOW, START; const realNow = Date.now;
const KEYS = [...Array(14)].map((_, i) => '0x' + (i + 101).toString(16).padStart(64, '0'));
const [ownerK, opK, treasuryK, poolK, ...playerKeys] = KEYS;
const server = ganache.server({ logging: { quiet: true }, chain: { chainId: 369, hardfork: 'shanghai' }, wallet: { accounts: KEYS.map(k => ({ secretKey: k, balance: '0x' + (10n ** 30n).toString(16) })) } });
await server.listen(8549);
const RPC = 'http://127.0.0.1:8549';
const prov = new ethers.JsonRpcProvider(RPC, undefined, { cacheTimeout: -1 });
const rpc = async (m, p = []) => { const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: m, params: p }) }).then(r => r.json()); if (r.error) throw new Error(r.error.message); return r.result; };
const setChainTime = async ms => { const now = Number((await rpc('eth_getBlockByNumber', ['latest', false])).timestamp); const d = Math.floor(ms / 1000) - now; if (d > 0) await rpc('evm_increaseTime', ['0x' + d.toString(16)]); await rpc('evm_mine'); };
const addr = k => accounts.privateKeyToAccount(k).address;

const { abi, bytecode } = JSON.parse(fs.readFileSync(here('./BrawlEscrow.json'), 'utf8'));
const price = [25_000, 50_000, 100_000].map(E.plsToWei);
const esc = await new ethers.ContractFactory(abi, bytecode, new ethers.Wallet(ownerK, prov)).deploy(addr(opK), addr(treasuryK), addr(poolK), price);
await esc.waitForDeployment();
const ESCROW = await esc.getAddress();
{ const chainNow = Number((await rpc('eth_getBlockByNumber', ['latest', false])).timestamp) * 1000;
  START = Math.ceil(chainNow / CYCLE) * CYCLE + CYCLE; NOW = START + 10 * 60e3; await setChainTime(NOW); globalThis.__now = () => NOW; }

const FN = here('../../supabase/functions/brawl');
await esbuild.build({ entryPoints: [FN + '/index.ts'], bundle: true, format: 'esm', platform: 'node', outfile: here('./sim.bundle.mjs'), logLevel: 'error',
  plugins: [{ name: 'alias', setup(b) {
    b.onResolve({ filter: /^npm:@supabase\/supabase-js/ }, () => ({ path: here('./fake-supabase.mjs'), external: true }));
    b.onResolve({ filter: /^npm:viem@[^/]+\/accounts$/ }, () => ({ path: here('./node_modules/viem/_esm/accounts/index.js') }));
    b.onResolve({ filter: /^npm:viem@[^/]+$/ }, () => ({ path: here('./node_modules/viem/_esm/index.js') }));
    b.onLoad({ filter: /index\.ts$/ }, a => ({ loader: 'ts', contents: fs.readFileSync(a.path, 'utf8').replaceAll('Date.now()', 'globalThis.__now()') }));
    b.onLoad({ filter: /config\.js$/ }, a => ({ loader: 'js', contents: fs.readFileSync(a.path, 'utf8')
      .replace("escrow: { address: '', chainId: 369, rpc: 'https://rpc.pulsechain.com' }", `escrow: { address: '${ESCROW}', chainId: 369, rpc: '${RPC}' }`)
      .replace('paidLive: false', 'paidLive: true') }));
  } }] });

// NFT checks: everyone owns their NFTs; each NFT gets a fixed made-up power bonus within the game's caps.
const { pickClass } = await import('../../js/stats.js');
const bonusOf = k => { let h = 2166136261; for (const ch of k) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0; return { rarity: h % 13, genesis: (h >> 8) % 6, veteran: (h >> 16) % 6 }; };
globalThis.__power = {
  owns: async () => true,
  nft: async (c, id) => { const b = bonusOf(c + id); return { p2: { v: 2, ...b, rarityPct: b.rarity / 12, rank: null, mintedAt: null }, col: null, meta: {}, traits: [] }; },
  classOf: (m, d) => pickClass(m, d).cls
};
let handler; globalThis.Deno = { env: { get: k => ({ ESCROW_OPERATOR_KEY: opK })[k] }, serve: h => { handler = h; } };
await import('./sim.bundle.mjs?' + realNow());
const call = async (tok, body) => { const r = await handler(new Request('http://x/', { method: 'POST', headers: tok ? { authorization: 'Bearer ' + tok } : {}, body: JSON.stringify(body) })); return { status: r.status, ...(await r.json()) }; };

// --- 10 players with random NFTs and levels ---
const NAMES = ['Ada', 'Bayo', 'Chidi', 'Dami', 'Efe', 'Funke', 'Gbenga', 'Hauwa', 'Ike', 'Jide'];
const COLS = [['0xf886f928e317cfd4085137a7a755c23d87f81908', 'PulsePunk', 10000], ['0x66f8a148da90d3b028abe9e83e446a35a4da7d75', 'HeartHead', 30000],
  ['0x7593b3521bf263817d8447480960aac73d854a7d', 'PulsePhunk', 10000], ['0x4c8dd48784d4bcb1011a8027bdd83f7447411efd', 'Mintra Punk', 10000],
  ['0x1369fbe3f8e60788cdfb9006f03c99b0457a2496', 'Pulse Ape', 10000]];
const POD = ['Iron', 'Neon', 'Night', 'Storm', 'Gold', 'Shadow', 'Pulse', 'Lagos', 'Delta', 'Rocket'], POD2 = ['Wolves', 'Kings', 'Crew', 'Squad', 'Riders', 'Gang'];
const players = playerKeys.slice(0, 10).map((k, i) => ({ k, name: NAMES[i], tok: 't' + i, id: 'u' + i, wallet: addr(k).toLowerCase(), pods: int(1, 3) }));
DB.tables.profiles = []; DB.tables.fighters = [];
for (const p of players) {
  DB.users[p.tok] = { id: p.id };
  DB.tables.profiles.push({ id: p.id, wallet: p.wallet, name: p.name });
  for (let j = 0; j < p.pods * 3; j++) {
    const [c, n, sup] = pick(COLS), id = String(int(1, sup)), key = `${c}:${id}`;
    if (DB.tables.fighters.some(f => f.key === key)) { j--; continue; }
    DB.tables.fighters.push({ owner: p.id, key, contract: c, token_id: id, level: int(1, 10), xp: 0,
      data: { key, contract: c, tokenId: id, name: `${n} #${id}`, collection: n + 's', cls: 'Warrior', images: [], traits: [] } });
  }
}

// --- entries: each pod paid into the escrow, then recorded by the server ---
const pay = async (p, ref, value) => (await (await new ethers.Wallet(p.k, prov).sendTransaction({ to: ESCROW, data: E.enterData(START / 1000, 1, ref), value, gasLimit: 300000 })).wait()).hash;
const paid = {};
for (const p of players) {
  const mine = DB.tables.fighters.filter(f => f.owner === p.id);
  for (let j = 0; j < p.pods; j++) {
    const value = price[0] * BigInt(100 + 10 * j) / 100n;
    const tx = await pay(p, E.newRef(), value);
    const r = await call(p.tok, { action: 'tour_enter', tier: 'bronze', pod_id: `pod${j}`, pod_name: `${pick(POD)} ${pick(POD2)}`, keys: mine.slice(j * 3, j * 3 + 3).map(f => f.key), tx });
    if (r.status !== 200) throw new Error(`${p.name} entry failed: ${r.error}`);
    paid[p.id] = (paid[p.id] || 0) + E.weiToPls(value);
  }
}
const entries = () => DB.tables.tour_entries.filter(e => e.tier === 'bronze' && e.status !== 'out');
const satOut = () => DB.tables.tour_entries.filter(e => e.tier === 'bronze' && e.status === 'out');

// --- play: group after the entry hour, settle after the play hour ---
NOW = START + H + 60e3; await setChainTime(NOW); await call(null, { action: 'tick' });
NOW = START + 2 * H + 60e3; await setChainTime(NOW); const settled = await call(null, { action: 'tick' });
const tour = DB.tables.tournaments.find(t => Number(t.id) === START);
const credit = async a => E.weiToPls(BigInt(await rpc('eth_call', [{ to: ESCROW, data: E.creditData(a) }, 'latest'])));

// --- report ---
const nameOf = id => players.find(p => p.id === id)?.name || 'Computer';
const podOf = id => { const e = entries().find(x => x.id === id); return e ? `${e.pod_name} (${nameOf(e.owner)})` : 'Computer pod'; };
const ms = DB.tables.matches.filter(m => m.tier === 'bronze');
const rounds = [...new Set(ms.map(m => m.round))].sort();
const lines = [`Brawl simulation, seed ${SEED}: 10 players, ${entries().length + satOut().length} Bronze pods (25,000 PLS base, +10% per extra pod)`, ...satOut().map(e => `Sat out (no opponent, full refund ${e.paid.amt.toLocaleString()} PLS): ${e.pod_name} (${nameOf(e.owner)})`), ''];
for (const r of rounds) {
  lines.push(`Round ${r}`);
  for (const m of ms.filter(x => x.round === r)) {
    const A = podOf(m.a_entry), B = m.b_entry ? podOf(m.b_entry) : 'Computer pod';
    lines.push(`  ${A}  vs  ${B}  ->  ${m.winner === 'A' ? A : B} wins`);
  }
  lines.push('');
}
const table = entries().slice().sort((a, b) => (a.place ?? 99) - (b.place ?? 99)).map(e => {
  const mine = ms.filter(m => m.a_entry === e.id || m.b_entry === e.id);
  const w = mine.filter(m => (m.a_entry === e.id && m.winner === 'A') || (m.b_entry === e.id && m.winner === 'B')).length;
  return { place: e.place + 1, pod: e.pod_name, player: nameOf(e.owner), power: Math.round(e.power), won: w, lost: mine.length - w, vsComputer: mine.filter(m => !m.b_entry).length, points: e.points, payout: Math.round(Number(e.payout)) };
});
const perPlayer = [];
for (const p of players) {
  const won = entries().filter(e => e.owner === p.id).reduce((a, e) => a + Number(e.payout), 0), back = satOut().filter(e => e.owner === p.id).reduce((a, e) => a + e.paid.amt, 0), onChain = await credit(p.wallet);
  perPlayer.push({ player: p.name, pods: p.pods, paid: paid[p.id], won: Math.round(won), refunded: back, net: Math.round(won + back - paid[p.id]), onChainMatches: Math.abs(onChain - won - back) < 1e-3 });
}
const base = entries().length * 25000, totalPaid = Object.values(paid).reduce((a, b) => a + b, 0);
const winnings = entries().reduce((a, e) => a + Number(e.payout), 0);
const tr = await credit(addr(treasuryK)), pool = await credit(addr(poolK));
const balance = E.weiToPls(BigInt(await rpc('eth_getBalance', [ESCROW, 'latest']))), refundedSum = satOut().reduce((a, e) => a + e.paid.amt, 0);
const summary = { seed: SEED, pods: entries().length + satOut().length, satOut: satOut().length, refunded: satOut().reduce((a, e) => a + e.paid.amt, 0), rounds: rounds.length, fights: ms.length, fightsVsComputer: ms.filter(m => !m.b_entry).length, sameWalletFights: ms.filter(m => m.b_owner && m.a_owner === m.b_owner).length,
  totalPaid, base, winnings: Math.round(winnings * 100) / 100, winnersShare: winnings / base, treasury: Math.round(tr * 100) / 100, launchPool: Math.round(pool * 100) / 100,
  escrowHolds: Math.round(balance * 100) / 100, allCredited: Math.abs(balance - (winnings + tr + pool + refundedSum)) < 1e-3, settledOnChain: !!tour?.chain?.bronze?.done, settleTx: tour?.chain?.bronze?.tx || null, tick: settled.done };
const fightPower = ms.map(m => { const pa = m.a_snap.reduce((x, u) => x + u.s.power, 0), pb = m.b_snap.reduce((x, u) => x + u.s.power, 0);
  return { round: m.round, A: podOf(m.a_entry), B: m.b_entry ? podOf(m.b_entry) : 'Computer pod', pa, pb, gapPct: Math.round(Math.abs(pa - pb) / Math.min(pa, pb) * 100), strongerWon: (pa >= pb) === (m.winner === 'A') }; });
fs.writeFileSync(here('./sim-power.json'), JSON.stringify(fightPower, null, 1));
const real = fightPower.filter(x => x.B !== 'Computer pod');
summary.strongerWon = `${real.filter(x => x.strongerWon).length} of ${real.length}`;
summary.round1GapPct = Math.round(real.filter(x => x.round === 1).reduce((a, x) => a + x.gapPct, 0) / Math.max(1, real.filter(x => x.round === 1).length));
fs.writeFileSync(here('./sim-result.json'), JSON.stringify({ summary, table, perPlayer, log: lines }, null, 2));
fs.writeFileSync(here('./sim-fights.txt'), lines.join('\n'));
console.log(JSON.stringify(summary, null, 1));
console.table(table); console.table(perPlayer);
await server.close();
process.exit(0);
