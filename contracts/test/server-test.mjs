// Runs the real Edge Function code (index.ts) against BrawlEscrow on ganache, with an in-memory database.
import ganache from 'ganache';
import * as accounts from 'viem/accounts';
import { ethers } from 'ethers';
import esbuild from 'esbuild';
import fs from 'fs';
import * as E from '../../js/escrow.js';
import { DB } from './fake-supabase.mjs';
const here = p => new URL(p, import.meta.url).pathname;

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL:', m); } };

// Fake clock: 20 minutes into a tournament's entry window. The chain starts at the same time.
const CYCLE = 3 * 3600e3, H = 3600e3;
let NOW, START; const realNow = Date.now;

const KEYS = [...Array(8)].map((_, i) => '0x' + (i + 11).toString(16).padStart(64, '0'));
const [ownerK, opK, treasuryK, poolK, p1K, p2K, p3K] = KEYS;
const server = ganache.server({ logging: { quiet: true }, chain: { chainId: 369, hardfork: 'shanghai' }, wallet: { accounts: KEYS.map(k => ({ secretKey: k, balance: '0x' + (10n ** 30n).toString(16) })) } });
await server.listen(8548);
const RPC = 'http://127.0.0.1:8548';
const prov = new ethers.JsonRpcProvider(RPC, undefined, { cacheTimeout: -1 });
const rpc = async (m, p = []) => { const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: m, params: p }) }).then(r => r.json()); if (r.error) throw new Error(r.error.message); return r.result; };
const setChainTime = async ms => { const now = Number((await rpc('eth_getBlockByNumber', ['latest', false])).timestamp); const d = Math.floor(ms / 1000) - now; if (d > 0) await rpc('evm_increaseTime', ['0x' + d.toString(16)]); await rpc('evm_mine'); };
const addr = k => accounts.privateKeyToAccount(k).address;

const { abi, bytecode } = JSON.parse(fs.readFileSync('BrawlEscrow.json', 'utf8'));
const price = [25_000, 50_000, 100_000].map(E.plsToWei);
const esc = await new ethers.ContractFactory(abi, bytecode, new ethers.Wallet(ownerK, prov)).deploy(addr(opK), addr(treasuryK), price);
await esc.waitForDeployment();
const ESCROW = await esc.getAddress();
// Line both clocks up: 20 minutes into the next tournament's entry window.
{ const chainNow = Number((await rpc('eth_getBlockByNumber', ['latest', false])).timestamp) * 1000;
  START = Math.ceil(chainNow / CYCLE) * CYCLE + CYCLE; NOW = START + 20 * 60e3;
  await setChainTime(NOW); globalThis.__now = () => NOW; }

// Bundle the server with the fake database, node's viem, and a config with paid tiers on.
const FN = here('../../supabase/functions/brawl');
await esbuild.build({ entryPoints: [FN + '/index.ts'], bundle: true, format: 'esm', platform: 'node', outfile: here('./server.bundle.mjs'), logLevel: 'error',
  plugins: [{ name: 'alias', setup(b) {
    b.onResolve({ filter: /^npm:@supabase\/supabase-js/ }, () => ({ path: here('./fake-supabase.mjs'), external: true }));
    b.onResolve({ filter: /^npm:viem@[^/]+\/accounts$/ }, () => ({ path: here('./node_modules/viem/_esm/accounts/index.js') }));
    b.onResolve({ filter: /^npm:viem@[^/]+$/ }, () => ({ path: here('./node_modules/viem/_esm/index.js') }));
    b.onLoad({ filter: /index\.ts$/ }, a => ({ loader: 'ts', contents: fs.readFileSync(a.path, 'utf8').replaceAll('Date.now()', 'globalThis.__now()') }));
    b.onLoad({ filter: /config\.js$/ }, a => ({ loader: 'js', contents: fs.readFileSync(a.path, 'utf8')
      .replace("escrow: { address: '', chainId: 369, rpc: 'https://rpc.pulsechain.com' }", `escrow: { address: '${ESCROW}', chainId: 369, rpc: '${RPC}' }`)
      .replace('paidLive: false', 'paidLive: true') }));
  } }] });
// Stand-in for the server's NFT checks (the real ones read PulseChain and PulseScan; see power-test.mjs).
const NOT_MINE = new Set(); let CHAIN_DOWN = false;
const { pickClass, dna: dnaOf } = await import('../../js/stats.js');
globalThis.__power = {
  owns: async (w, c, id) => CHAIN_DOWN ? null : !NOT_MINE.has(`${c}:${id}`),
  nft: async () => ({ p2: { v: 2, rarity: 0, rarityPct: null, rank: null, genesis: 0, veteran: 0, mintedAt: null }, col: null, meta: {}, traits: [] }),
  classOf: (m, d) => pickClass(m, d).cls
};
let handler; globalThis.Deno = { env: { get: k => ({ ESCROW_OPERATOR_KEY: opK })[k] }, serve: h => { handler = h; } };
await import('./server.bundle.mjs?' + realNow());
const call = async (tok, body) => { const r = await handler(new Request('http://x/', { method: 'POST', headers: tok ? { authorization: 'Bearer ' + tok } : {}, body: JSON.stringify(body) })); return { status: r.status, ...(await r.json()) }; };

// Players: profile wallet + 6 registered fighters each
const players = [p1K, p2K, p3K].map((k, i) => ({ k, tok: 'tok' + i, id: 'u' + i, wallet: addr(k).toLowerCase() }));
for (const p of players) {
  DB.users[p.tok] = { id: p.id };
  DB.tables.profiles = [...(DB.tables.profiles || []), { id: p.id, wallet: p.wallet }];
  for (let j = 0; j < 9; j++) {
    const key = `0xf886f928e317cfd4085137a7a755c23d87f81908:${p.id.slice(1)}${j}${j}7`;
    DB.tables.fighters = [...(DB.tables.fighters || []), { owner: p.id, key, contract: '0xf886f928e317cfd4085137a7a755c23d87f81908', token_id: key.split(':')[1], level: 1, xp: 0,
      data: { key, contract: '0xf886f928e317cfd4085137a7a755c23d87f81908', tokenId: key.split(':')[1], name: 'Punk ' + key.split(':')[1], collection: 'Pulse Punks', cls: 'Warrior', images: [], traits: [] } }];
  }
}
const keysOf = (p, pod) => DB.tables.fighters.filter(f => f.owner === p.id).slice(pod * 3, pod * 3 + 3).map(f => f.key);
const pay = async (p, tier, ref, value) => { try { await prov.call({ from: addr(p.k), to: ESCROW, data: E.enterData(START / 1000, tier, ref), value }); } catch (e) { const d = e.data || e.info?.error?.data?.result || e.info?.error?.data; console.log('pay would revert:', d, (await rpc('eth_getBlockByNumber', ['latest', false])).timestamp, START / 1000); } const tx = await new ethers.Wallet(p.k, prov).sendTransaction({ to: ESCROW, data: E.enterData(START / 1000, tier, ref), value, gasLimit: 300000 }); return (await tx.wait()).hash; };
const enter = (p, pod, tier, tx) => call(p.tok, { action: 'tour_enter', tier, pod_id: 'pod' + pod, pod_name: `${p.id}-pod${pod}`, keys: keysOf(p, pod), tx });

// --- entering ---
// A player edits their saved fighter to claim the maximum bonus and a class: the server ignores it.
const hacked = DB.tables.fighters.find(f => f.key === keysOf(players[0], 1)[0]);
hacked.data = { ...hacked.data, cls: 'Mage', p2: { v: 2, rarity: 30, genesis: 30, veteran: 30 }, col: { og: 30, scarcity: 30, community: 30 }, rarityBonus: 99 };
const fr = await enter(players[0], 1, 'free');
{ const m = fr.entry.snap.find(x => x.f.key === hacked.key), want = pickClass({}, await dnaOf(hacked.contract, hacked.token_id)).cls;
  ok(m && m.s.bonus === 0 && m.f.cls === want, `edited bonus and class ignored (bonus ${m?.s.bonus}, class ${m?.f.cls}, expected ${want})`); }
// NFTs must be in the player's wallet now
NOT_MINE.add(`0xf886f928e317cfd4085137a7a755c23d87f81908:${keysOf(players[2], 2)[1].split(':')[1]}`);
{ const r = await enter(players[2], 2, 'free'); ok(r.status === 400 && /not in your wallet/.test(r.error || ''), 'entry refused for an NFT not in the wallet: ' + r.error); }
NOT_MINE.clear(); CHAIN_DOWN = true;
{ const r = await enter(players[2], 2, 'free'); ok(r.status === 400 && /Couldn't check your NFTs/.test(r.error || ''), 'entry refused when PulseChain can\'t be reached'); }
CHAIN_DOWN = false;
console.log('free entry ->', JSON.stringify(fr).slice(0,300)); console.log('data', E.enterData(START / 1000, 1, E.newRef()).slice(0,20)); ok(fr.status === 200 && fr.entry.paid === null, 'free entry still works with paid tiers live');
ok((await enter(players[0], 0, 'bronze', undefined)).error === 'Missing payment transaction.', 'paid entry needs a payment');
const tA = await pay(players[0], 1, E.newRef(), price[0]);
const eA = await enter(players[0], 0, 'bronze', tA);
ok(eA.status === 200 && eA.entry.paid.tx === tA.toLowerCase() && eA.entry.paid.amt === 25000, 'bronze entry recorded with its payment');
const reuse = await call(players[0].tok, { action: 'tour_enter', tier: 'bronze', pod_id: 'podX', pod_name: 'x', keys: keysOf(players[0], 1).slice(0, 3), tx: tA });
ok(/already/.test(reuse.error || ''), 'a payment cannot back a second entry: ' + reuse.error);
const tWrongTier = await pay(players[1], 2, E.newRef(), price[1]);
ok(/different tournament, tier or wallet/.test((await enter(players[1], 0, 'bronze', tWrongTier)).error || ''), 'silver payment refused for bronze');
const tOther = await pay(players[1], 1, E.newRef(), price[0]);
ok(/different tournament, tier or wallet/.test((await enter(players[2], 0, 'bronze', tOther)).error || ''), "another player's payment refused");
const eB = await enter(players[1], 0, 'bronze', tOther);
ok(eB.status === 200, 'player 2 bronze entry');
const tC = await pay(players[2], 1, E.newRef(), price[0]);
ok((await enter(players[2], 0, 'bronze', tC)).status === 200, 'player 3 bronze entry');
const tD = await pay(players[2], 1, E.newRef(), price[0] * 11n / 10n);
const eD = await enter(players[2], 1, 'bronze', tD);
ok(eD.status === 200 && eD.entry.paid.amt === 27500, 'player 3 second bronze pod costs 27,500 PLS');
ok((await enter(players[1], 1, 'silver', tWrongTier)).status === 200, 'player 2 silver entry with the silver payment');

// Gold: a player pays but the entry is never recorded (lost connection), and the one recorded pod has no opponent:
// both get their full payment back when the tournament is paid out
const tLost = await pay(players[0], 3, E.newRef(), price[2]);
const tG = await pay(players[1], 3, E.newRef(), price[2]);
{ const r = await enter(players[1], 2, 'gold', tG); console.log('gold ->', JSON.stringify(r).slice(0,200)); ok(r.status === 200, 'gold entry (one recorded, one lost)'); }

// --- grouping: after entries close ---
NOW = START + H + 60e3; await setChainTime(NOW);
const g1 = await call(null, { action: 'tick' }); console.log('tick1', JSON.stringify(g1), JSON.stringify(DB.tables.tournaments));
ok(Object.keys(g1.done).some(k => k.startsWith('grouped:')), 'tick groups the tournament');
const bronze = DB.tables.tour_entries.filter(e => e.tier === 'bronze').sort((a, b) => a.place - b.place);
const ST = 25000 * 0.9 / 3, near = (a, b) => Math.abs(a - b) < 1e-6;
ok(bronze.every(e => near(e.payout / ST, Math.round(e.payout / ST))), 'bronze winnings are whole stakes of 7,500 PLS: ' + bronze.map(e => e.payout));
ok(near(bronze.reduce((a, e) => a + e.payout, 0), 25000 * 4 * 0.9), 'bronze winnings add up to 90% of base entries');
const bm = DB.tables.matches.filter(m => m.tier === 'bronze');
for (const e of bronze) {
  const mine = bm.filter(m => m.a_entry === e.id || m.b_entry === e.id);
  const stakes = mine.reduce((a, m) => { const side = m.a_entry === e.id ? 'A' : 'B'; return a + (m.b_entry ? (m.winner === side ? 2 : 0) : 1); }, 0);
  ok(near(e.payout, stakes * ST), `${e.pod_name}: winnings match its fights (${stakes} stakes)`);
}
const silver = DB.tables.tour_entries.find(e => e.tier === 'silver');
ok(silver.status === 'out' && silver.payout === 0 && DB.tables.matches.every(m => m.tier !== 'silver'), 'lone silver pod sits out (no opponent, no computer fight)');
ok(DB.tables.matches.filter(m => m.tier !== 'free').every(m => m.a_entry && m.b_entry && m.a_owner && m.b_owner), 'paid tiers: every fight is between two players\' pods');
{ const house = DB.tables.matches.filter(m => !m.a_entry || !m.b_entry);
  ok(house.every(m => m.tier === 'free' && [m.a_label, m.b_label].includes('Brawl House') && [m.a_snap, m.b_snap].some(sn => sn.every(x => /^Brawl #\d+$/.test(x.f.name) && x.owner === null))), 'house pods only on the free tier, made of Brawl Fighters');
  const free = DB.tables.tour_entries.filter(e => e.tier === 'free');
  ok(free.every(e => e.status !== 'out'), 'free tier: no pod sits out (a house pod steps in)');
  console.log('free pods', free.length, 'house fights', house.length); }
ok(DB.tables.matches.filter(m => m.a_owner && m.a_owner === m.b_owner).length === 0, 'no same-wallet fights');

// --- settling: after the play hour ---
NOW = START + 2 * H + 60e3; await setChainTime(NOW);
const s1 = await call(null, { action: 'tick' });
const tour = DB.tables.tournaments.find(t => Number(t.id) === START);
ok(tour.chain.bronze?.done && tour.chain.silver?.done && tour.chain.gold?.done, 'bronze, silver and gold settled on-chain: ' + JSON.stringify(tour.chain).slice(0, 260));
ok(tour.chain.silver.satOut === 1 && tour.chain.gold.satOut === 2 && tour.chain.gold.unregistered === 1, 'sat-out pods and the unregistered payment refunded in the payout');
ok(tour.status === 'settled', 'tournament marked settled');
const credit = async a => BigInt(await rpc('eth_call', [{ to: ESCROW, data: E.creditData(a) }, 'latest']));
const refunds = { [players[0].id]: 100000, [players[1].id]: 50000 + 100000 };   // lost gold payment; silver + gold sat out
for (const p of players) {
  const shown = DB.tables.tour_entries.filter(e => e.owner === p.id).reduce((a, e) => a + Number(e.payout), 0), want = shown + (refunds[p.id] || 0);
  ok(Math.abs(E.weiToPls(await credit(p.wallet)) - want) < 1e-3, `${p.id}: on-chain credit equals winnings + full refunds (${want.toFixed(2)} PLS)`);
}
ok(Math.abs(E.weiToPls(await credit(addr(treasuryK))) - (25000 * 4 * 0.10 + 2500)) < 1e-6, 'treasury credited 10% of the played pods + the 2,500 PLS extra-pod charge');
ok(await credit(addr(poolK)) === 0n, 'no launch pool share');
ok(DB.rpcs.some(([n, a]) => n === 'eco_add' && a.p_pls === 102500 && Math.abs(a.p_treasury - 12500) < 1e-6), 'eco records PLS in and treasury share');
const s2 = await call(null, { action: 'tick' });
ok(JSON.stringify(s2.done) === '{}', 'next tick has nothing left to do');

ok(DB.tables.tour_entries.filter(e => e.tier === 'gold').every(e => e.status === 'out'), 'the recorded gold pod is marked as sat out');

console.log(`${pass} passed, ${fail} failed`);
await server.close();
process.exit(fail ? 1 : 0);
