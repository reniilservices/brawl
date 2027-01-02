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
const LA = JSON.parse(fs.readFileSync('Launch.json', 'utf8'));
const price = [25_000, 50_000, 100_000].map(E.plsToWei);
const ownerW = new ethers.Wallet(ownerK, prov);
const esc = await new ethers.ContractFactory(abi, bytecode, ownerW).deploy(addr(opK), addr(treasuryK), price);
await esc.waitForDeployment();
const ESCROW = await esc.getAddress();
// $BRAWL: the real token (1% burn), set on the escrow with tier prices 2M / 4M / 8M
const BTOK = await new ethers.ContractFactory(LA.BrawlToken.abi, LA.BrawlToken.bytecode, ownerW).deploy([addr(ownerK)], [E.plsToWei(1_000_000_000)]);
await BTOK.waitForDeployment();
const TOKEN = await BTOK.getAddress();
await (await esc.setToken(TOKEN)).wait();
for (const [t, a] of [[4, 2_000_000], [5, 4_000_000], [6, 8_000_000]]) await (await esc.setTierPrice(t, E.plsToWei(a))).wait();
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
      .replace(/escrow: \{ address: '[^']*', chainId: 369, rpc: 'https:\/\/rpc\.pulsechain\.com' \}/, `escrow: { address: '${ESCROW}', chainId: 369, rpc: '${RPC}' }`)
      .replace('paidLive: false', 'paidLive: true')
      .replace(/brawlNft: \{ address: '[^']*', stakePool: '[^']*', token: '[^']*'/, `brawlNft: { address: '0x00000000000000000000000000000000000b4a31', stakePool: '', token: '${TOKEN}'`) }));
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
  for (let j = 0; j < 12; j++) {
    const key = `0xf886f928e317cfd4085137a7a755c23d87f81908:${p.id.slice(1)}${j}${j}7`;
    DB.tables.fighters = [...(DB.tables.fighters || []), { owner: p.id, key, contract: '0xf886f928e317cfd4085137a7a755c23d87f81908', token_id: key.split(':')[1], level: 1, xp: 0,
      data: { key, contract: '0xf886f928e317cfd4085137a7a755c23d87f81908', tokenId: key.split(':')[1], name: 'Punk ' + key.split(':')[1], collection: 'Pulse Punks', cls: 'Warrior', images: [], traits: [] } }];
  }
}
for (const p of players) { await (await BTOK.connect(ownerW).transfer(p.wallet, E.plsToWei(100_000_000))).wait(); await (await new ethers.Contract(TOKEN, LA.BrawlToken.abi, new ethers.Wallet(p.k, prov)).approve(ESCROW, ethers.MaxUint256)).wait(); }
const keysOf = (p, pod) => DB.tables.fighters.filter(f => f.owner === p.id).slice(pod * 3, pod * 3 + 3).map(f => f.key);
const pay = async (p, tier, ref, value) => { try { await prov.call({ from: addr(p.k), to: ESCROW, data: E.enterData(START / 1000, tier, ref), value }); } catch (e) { const d = e.data || e.info?.error?.data?.result || e.info?.error?.data; console.log('pay would revert:', d, (await rpc('eth_getBlockByNumber', ['latest', false])).timestamp, START / 1000); } const tx = await new ethers.Wallet(p.k, prov).sendTransaction({ to: ESCROW, data: E.enterData(START / 1000, tier, ref), value, gasLimit: 300000 }); return (await tx.wait()).hash; };
const enter = (p, pod, tier, tx) => call(p.tok, { action: 'tour_enter', tier, pod_id: 'pod' + pod, pod_name: `${p.id}-pod${pod}`, keys: keysOf(p, pod), tx });

// --- entering ---
// With paid play live there is no free tier: Versus and tournaments need PLS or $BRAWL
{ const r = await enter(players[0], 1, 'free'); ok(r.status === 400 && /Unknown tier/.test(r.error || ''), 'no free tournament tier once paid play is live: ' + r.error); }
// A player edits their saved fighter to claim the maximum bonus and a class: the server ignores it.
const hacked = DB.tables.fighters.find(f => f.key === keysOf(players[0], 0)[0]);
hacked.data = { ...hacked.data, cls: 'Mage', p2: { v: 2, rarity: 30, genesis: 30, veteran: 30 }, col: { og: 30, scarcity: 30, community: 30 }, rarityBonus: 99 };
// NFTs must be in the player's wallet now
NOT_MINE.add(`0xf886f928e317cfd4085137a7a755c23d87f81908:${keysOf(players[2], 2)[1].split(':')[1]}`);
{ const r = await enter(players[2], 2, 'bronze'); ok(r.status === 400 && /not in your wallet/.test(r.error || ''), 'entry refused for an NFT not in the wallet: ' + r.error); }
NOT_MINE.clear(); CHAIN_DOWN = true;
{ const r = await enter(players[2], 2, 'bronze'); ok(r.status === 400 && /Couldn't check your NFTs/.test(r.error || ''), 'entry refused when PulseChain can\'t be reached'); }
CHAIN_DOWN = false;
ok((await enter(players[0], 0, 'bronze', undefined)).error === 'Missing payment transaction.', 'paid entry needs a payment');
const tA = await pay(players[0], 1, E.newRef(), price[0]);
const eA = await enter(players[0], 0, 'bronze', tA);
ok(eA.status === 200 && eA.entry.paid.tx === tA.toLowerCase() && eA.entry.paid.amt === 25000, 'bronze entry recorded with its payment');
{ const m = eA.entry.snap.find(x => x.f.key === hacked.key), want = pickClass({}, await dnaOf(hacked.contract, hacked.token_id)).cls;
  ok(m && m.s.bonus === 0 && m.f.cls === want, `edited bonus and class ignored (bonus ${m?.s.bonus}, class ${m?.f.cls}, expected ${want})`); }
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

// $BRAWL tier: two players enter bronze_b (2,000,000 $BRAWL, 99% arrives after the burn)
const payTok = async (p, tier, ref) => (await (await new ethers.Wallet(p.k, prov).sendTransaction({ to: ESCROW, data: E.enterTokenData(START / 1000, tier, ref), gasLimit: 400000 })).wait()).hash;
const tB1 = await payTok(players[0], 4, E.newRef()), tB2 = await payTok(players[1], 4, E.newRef());
const eB1 = await enter(players[0], 3, 'bronze_b', tB1);
ok(eB1.status === 200 && eB1.entry.paid.cur === 'BRAWL' && Math.abs(eB1.entry.paid.amt - 1_980_000) < 1e-6, '$BRAWL entry recorded with what arrived (1,980,000): ' + JSON.stringify(eB1.entry?.paid || eB1.error));
ok(/different tournament, tier or wallet/.test((await enter(players[1], 3, 'bronze', tB2)).error || ''), 'a $BRAWL payment cannot back a PLS tier');
ok((await enter(players[1], 3, 'bronze_b', tB2)).status === 200, 'second $BRAWL entry');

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
ok(DB.tables.matches.every(m => m.a_entry && m.b_entry), 'no Brawl House fights in paid play');
{ const bb = DB.tables.tour_entries.filter(e => e.tier === 'bronze_b'); ok(bb.length === 2 && bb.reduce((a, e) => a + e.payout, 0) > 0 && Math.abs(bb.reduce((a, e) => a + e.payout, 0) - 2 * 1_980_000 * 0.9) < 1e-3, '$BRAWL winnings add up to 90% of what arrived: ' + bb.map(e => e.payout)); }
ok(DB.tables.matches.filter(m => m.a_owner && m.a_owner === m.b_owner).length === 0, 'no same-wallet fights');

// --- settling: after the play hour ---
NOW = START + 2 * H + 60e3; await setChainTime(NOW);
const s1 = await call(null, { action: 'tick' });
const tour = DB.tables.tournaments.find(t => Number(t.id) === START);
ok(tour.chain.bronze?.done && tour.chain.silver?.done && tour.chain.gold?.done && tour.chain.bronze_b?.done, 'bronze, silver, gold and $BRAWL bronze settled on-chain: ' + JSON.stringify(tour.chain).slice(0, 300));
{ const ct = async a => BigInt(await rpc('eth_call', [{ to: ESCROW, data: E.creditTokenData(a) }, 'latest']));
  const owed = (await ct(players[0].wallet)) + (await ct(players[1].wallet)) + (await ct(addr(treasuryK)));
  ok(owed === await BTOK.balanceOf(ESCROW), '$BRAWL credits (winner + treasury) equal what the escrow holds');
  const bb = DB.tables.tour_entries.filter(e => e.tier === 'bronze_b'), win = bb.find(e => e.payout > 0), wp = players.find(p => p.id === win.owner);
  ok(Math.abs(E.weiToPls(await ct(wp.wallet)) - win.payout) < 1e-3, '$BRAWL winner credited exactly what the server showed'); }
ok(tour.chain.silver.satOut === 1 && tour.chain.gold.satOut === 2 && tour.chain.gold.unregistered === 1, 'sat-out pods and the unregistered payment refunded in the payout');
ok(tour.status === 'settled', 'tournament marked settled');
const credit = async a => BigInt(await rpc('eth_call', [{ to: ESCROW, data: E.creditData(a) }, 'latest']));
const refunds = { [players[0].id]: 100000, [players[1].id]: 50000 + 100000 };   // lost gold payment; silver + gold sat out
for (const p of players) {
  const shown = DB.tables.tour_entries.filter(e => e.owner === p.id && e.paid?.cur !== 'BRAWL').reduce((a, e) => a + Number(e.payout), 0), want = shown + (refunds[p.id] || 0);
  ok(Math.abs(E.weiToPls(await credit(p.wallet)) - want) < 1e-3, `${p.id}: on-chain credit equals winnings + full refunds (${want.toFixed(2)} PLS)`);
}
ok(Math.abs(E.weiToPls(await credit(addr(treasuryK))) - (25000 * 4 * 0.10 + 2500)) < 1e-6, 'treasury credited 10% of the played pods + the 2,500 PLS extra-pod charge');
ok(await credit(addr(poolK)) === 0n, 'no launch pool share');
ok(DB.rpcs.some(([n, a]) => n === 'eco_add' && a.p_pls === 102500 && Math.abs(a.p_treasury - 12500) < 1e-6), 'eco records PLS in and treasury share');
const s2 = await call(null, { action: 'tick' });
ok(JSON.stringify(s2.done) === '{}', 'next tick has nothing left to do: ' + JSON.stringify(s2.done));

ok(DB.tables.tour_entries.filter(e => e.tier === 'gold').every(e => e.status === 'out'), 'the recorded gold pod is marked as sat out');

// --- paid Versus ---
const vsPay = async (p, data, value = 0n) => (await (await new ethers.Wallet(p.k, prov).sendTransaction({ to: ESCROW, data, value, gasLimit: 400000 })).wait()).hash;
{ const r = await call(players[0].tok, { action: 'vs_post', size: 1, stake: 'free', keys: keysOf(players[0], 0).slice(0, 1) }); ok(r.status === 400, 'no free Versus once paid play is live'); }
const vref = E.newRef(), vOpen = await vsPay(players[0], E.vsOpenData(vref, 1), price[0]);
{ const r = await call(players[0].tok, { action: 'vs_post', size: 1, stake: 'bronze', keys: keysOf(players[0], 0).slice(0, 1) }); ok(/Missing fight reference/.test(r.error || ''), 'paid Versus needs the offer'); }
{ const r = await call(players[1].tok, { action: 'vs_post', size: 1, stake: 'bronze', keys: keysOf(players[1], 0).slice(0, 1), tx: vOpen, ref: vref }); ok(/different fight, stake or wallet/.test(r.error || ''), "someone else's offer can't be posted: " + r.error); }
{ const r = await call(players[0].tok, { action: 'vs_post', size: 1, stake: 'silver', keys: keysOf(players[0], 0).slice(0, 1), tx: vOpen, ref: vref }); ok(/different fight, stake or wallet/.test(r.error || ''), 'a bronze offer cannot be posted as silver'); }
const vp = await call(players[0].tok, { action: 'vs_post', size: 1, stake: 'bronze', keys: keysOf(players[0], 0).slice(0, 1), tx: vOpen, ref: vref });
ok(vp.status === 200 && vp.entry.paid.ref === vref.toLowerCase() && vp.entry.paid.amt === 25000, 'paid Versus entry posted: ' + (vp.error || ''));
{ const r = await call(players[2].tok, { action: 'vs_take', id: vp.entry.id, keys: keysOf(players[2], 0).slice(0, 1), tx: vOpen }); ok(/different fight, stake or wallet/.test(r.error || ''), 'taking needs your own join payment: ' + JSON.stringify(r).slice(0, 200)); }
const vJoin = await vsPay(players[1], E.vsJoinData(vref), price[0]);
const c0 = await credit(players[0].wallet), c1 = await credit(players[1].wallet), ct0 = await credit(addr(treasuryK));
const vt = await call(players[1].tok, { action: 'vs_take', id: vp.entry.id, keys: keysOf(players[1], 0).slice(0, 1), tx: vJoin });
ok(vt.status === 200 && Math.abs(vt.payout - 45000) < 1e-6, 'Versus fought; winner takes 45,000 PLS (90% of both stakes): ' + (vt.error || vt.payout));
{ const winner = vt.match.winner === 'A' ? players[0] : players[1], gain = (await credit(winner.wallet)) - (winner === players[0] ? c0 : c1);
  ok(Math.abs(E.weiToPls(gain) - 45000) < 1e-6, 'escrow credited the winner on-chain');
  ok(Math.abs(E.weiToPls((await credit(addr(treasuryK))) - ct0) - 5000) < 1e-6, 'treasury credited 10%');
  const row = DB.tables.versus_entries.find(e => e.id === vp.entry.id); ok(row.status === 'matched' && row.paid.settled === true && row.paid.winner === winner.wallet, 'entry records the on-chain settle'); }
{ const r = await call(players[2].tok, { action: 'vs_take', id: vp.entry.id, keys: keysOf(players[2], 0).slice(0, 1), tx: vJoin }); ok(r.status === 400, 'a taken entry cannot be taken again'); }
// cancel: the stake comes back on the escrow first
const cref = E.newRef(), cOpen = await vsPay(players[2], E.vsOpenData(cref, 1), price[0]);
const cp = await call(players[2].tok, { action: 'vs_post', size: 1, stake: 'bronze', keys: keysOf(players[2], 0).slice(0, 1), tx: cOpen, ref: cref });
{ const r = await call(players[2].tok, { action: 'vs_cancel', id: cp.entry.id }); ok(/Cancel the offer in your wallet first/.test(r.error || ''), 'server cancel waits for the on-chain refund'); }
const cc = await credit(players[2].wallet);
await vsPay(players[2], E.vsCancelData(cref));
{ const r = await call(players[2].tok, { action: 'vs_cancel', id: cp.entry.id }); ok(r.status === 200 && r.entry.status === 'cancelled', 'cancelled after the on-chain refund'); }
ok(Math.abs(E.weiToPls((await credit(players[2].wallet)) - cc) - 25000) < 1e-6, 'maker got the full stake back');
// $BRAWL Versus
const bref = E.newRef(), bOpen = await vsPay(players[0], E.vsOpenData(bref, 4));
const bp = await call(players[0].tok, { action: 'vs_post', size: 1, stake: 'bronze_b', keys: keysOf(players[0], 0).slice(0, 1), tx: bOpen, ref: bref });
ok(bp.status === 200 && bp.entry.paid.cur === 'BRAWL', '$BRAWL Versus posted: ' + (bp.error || ''));
const bJoin = await vsPay(players[2], E.vsJoinData(bref));
const bt = await call(players[2].tok, { action: 'vs_take', id: bp.entry.id, keys: keysOf(players[2], 0).slice(0, 1), tx: bJoin });
ok(bt.status === 200 && Math.abs(bt.payout - 1_980_000 * 2 * 0.9) < 1e-3, '$BRAWL Versus winner takes 90% of both stakes (as received): ' + (bt.error || bt.payout));


// ---- Brawl Fighters: stake tier in the fight snapshot, stamina spent and refunded, guest picks ----
{
  const BR = '0x00000000000000000000000000000000000b4a31', p = players[0], key = `${BR}:7`;
  (DB.tables.versus_entries || []).forEach(e => { if (e.owner === p.id && e.status === 'open') e.status = 'cancelled'; });
  DB.tables.fighters.push({ owner: p.id, key, contract: BR, token_id: '7', level: 1, xp: 0, data: { key, contract: BR, tokenId: '7', name: 'Brawl #7', collection: 'Brawl Fighters', images: [], traits: [] } });
  DB.tables.bf_fighters = [{ id: 7, plays: 0, wins: 0, losses: 0, guest_picks: 0, used: 95, used_at: new Date(realNow()).toISOString() }];
  globalThis.__power.brawlStake = async () => 7_000_000;   // Silver: +4%
  const { houseFighter } = await import('../../js/bots.js'), { finalStats } = await import('../../js/stats.js');
  const h = await houseFighter(7, 1); h.stakeBonus = 4; const want = finalStats(h);
  // a fresh tournament window, paid bronze entry with the Brawl Fighter and two other NFTs
  START = Math.ceil(NOW / CYCLE) * CYCLE + CYCLE; NOW = START + 20 * 60e3; await setChainTime(NOW);
  const others = DB.tables.fighters.filter(f => f.owner === p.id && f.contract !== BR).slice(-2).map(f => f.key), keys = [key, ...others];
  DB.rpcOut = { bf_use: null }; DB.rpcs.length = 0;
  const miss = await call(p.tok, { action: 'tour_enter', tier: 'bronze', pod_id: 'podB', pod_name: 'b', keys });
  ok(miss.status === 400 && DB.rpcs.some(([n, x]) => n === 'bf_use' && x.ids.join() === '7' && x.cost === 20) && DB.rpcs.some(([n]) => n === 'bf_refund'), 'an entry that fails after stamina was spent gives it back: ' + miss.error);
  DB.rpcs.length = 0;
  const r = await call(p.tok, { action: 'tour_enter', tier: 'bronze', pod_id: 'podB', pod_name: 'b', keys, tx: await pay(p, 1, E.newRef(), price[0]) });
  ok(r.status === 200, 'a Brawl Fighter can enter a tournament: ' + (r.error || ''));
  const m = r.entry?.snap?.find(x => x.f.key === key);
  ok(m && m.f.cls === h.cls && m.f.skill === h.skill, 'the owned Brawl Fighter has the same class and skill as its house copy');
  ok(m && m.s.power === want.power && m.s.bonus === 4, `its Silver tier (+4%) is in the fight stats: ${m?.s.power} vs ${want.power}`);
  ok(DB.rpcs.some(([n, x]) => n === 'bf_use' && x.ids.join() === '7') && !DB.rpcs.some(([n]) => n === 'bf_refund'), 'entering spends 20 stamina from Brawl #7 only');
  DB.rpcOut = { bf_use: 7 };
  (DB.tables.versus_entries || []).forEach(e => { if (e.owner === p.id && e.status === 'open') e.status = 'cancelled'; });
  DB.tables.bf_fighters[0].used_at = new Date(NOW).toISOString();
  const tired = await call(p.tok, { action: 'vs_post', size: 1, stake: 'bronze', keys: [key] });
  ok(tired.status === 400 && /Brawl #7 needs rest: 5 of 20 stamina/.test(tired.error || ''), 'a tired fighter is turned away: ' + tired.error);
  DB.rpcOut = { bf_use: null }; DB.rpcs.length = 0;
  await call(p.tok, { action: 'tour_enter', tier: 'bronze', pod_id: 'podD', pod_name: 'd', keys: DB.tables.fighters.filter(f => f.owner === p.id && f.contract !== BR).slice(-6, -4).concat(DB.tables.fighters.filter(f => f.owner === p.id && f.contract !== BR).slice(0, 1)).map(f => f.key) });
  ok(!DB.rpcs.some(([n]) => n === 'bf_use'), 'other NFTs use no stamina');
  DB.rpcOut = {}; DB.rpcs.length = 0;
  const g = await call(null, { action: 'guest_play', ids: [7, 42, 42, 999], vid: 'abcdefgh1234' });
  ok(g.status === 200 && g.counted === true, 'a guest can log a practice fight without signing in');
  const gr = DB.rpcs.find(([n]) => n === 'bf_guest');
  ok(gr && gr[1].ids.join() === '7,42' && gr[1].lim === 60 && /^[0-9a-f]{24}$/.test(gr[1].p_net), 'guest picks: real fighter ids only, no repeats, network hashed, 60 a day');
  ok((await call(null, { action: 'guest_play', ids: [7] })).status === 400, 'a guest fight needs a visitor id');
  ok((await call(null, { action: 'vs_post', size: 1, stake: 'free', keys: [key] })).status === 401, 'everything else still needs a sign-in');
}
console.log(`${pass} passed, ${fail} failed`);
await server.close();
process.exit(fail ? 1 : 0);
