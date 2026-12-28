// Unit tests for BrawlEscrow on a local ganache chain.
import ganache from 'ganache';
import { ethers } from 'ethers';
import fs from 'fs';

const { abi, bytecode } = JSON.parse(fs.readFileSync('BrawlEscrow.json', 'utf8'));
const CYCLE = 3 * 3600;
const PRICES = [25_000n, 50_000n, 100_000n].map(x => x * 10n ** 18n);
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; } else { fail++; console.log('FAIL:', m); } };
const iface = new ethers.Interface(abi);
async function reverts(p, name, m) {
  try { await (await p).wait?.(); fail++; console.log('FAIL (no revert):', m); }
  catch (e) {
    const data = e.data || e.info?.error?.data?.result || e.error?.data?.result;
    let got = e.revert?.name; try { if (!got && data) got = iface.parseError(data)?.name; } catch {}
    if (!name || got === name) pass++; else { fail++; console.log('FAIL (wrong revert):', m, '→ got', got || String(e.shortMessage).slice(0, 80)); }
  }
}

const g = ganache.provider({ logging: { quiet: true }, wallet: { totalAccounts: 12, defaultBalance: 10_000_000 }, chain: { chainId: 369, hardfork: 'shanghai' } });
const provider = new ethers.BrowserProvider(g);
const S = await Promise.all([...Array(12).keys()].map(i => provider.getSigner(i)));
const [owner, op, treasury, buyback, ...players] = S;
const addr = s => s.address;
const now = async () => Number((await g.request({ method: 'eth_getBlockByNumber', params: ['latest', false] })).timestamp);
const warpTo = async t => { const d = t - await now(); if (d > 0) await g.request({ method: 'evm_increaseTime', params: ['0x' + d.toString(16)] }); await g.request({ method: 'evm_mine', params: [] }); const n = await now(); if (n < t) await g.request({ method: 'evm_mine', params: [{ timestamp: t }] }); };
const ref = s => ethers.id(s);

const F = new ethers.ContractFactory(abi, bytecode, owner);
const esc = await F.deploy(addr(op), addr(treasury), addr(buyback), PRICES);
await esc.waitForDeployment();
const as = s => esc.connect(s);
const credit = async s => await esc.credit(addr(s));

// Line the chain clock up with a tournament start (+5 minutes into the entry window).
let t0 = Math.ceil((await now()) / CYCLE) * CYCLE + CYCLE;
await warpTo(t0 + 300);

// --- entering ---
await reverts(as(players[0]).enter(t0 + 1, 1, ref('x')), 'BadStart', 'start must be on a 3h boundary');
await reverts(as(players[0]).enter(t0, 0, ref('x'), { value: PRICES[0] }), 'BadTier', 'tier 0');
await reverts(as(players[0]).enter(t0, 4, ref('x'), { value: PRICES[0] }), 'BadTier', 'tier 4');
await reverts(as(players[0]).enter(t0, 1, ref('x'), { value: PRICES[0] - 1n }), 'WrongAmount', 'underpay');
await reverts(as(players[0]).enter(t0, 1, ref('x'), { value: PRICES[1] }), 'WrongAmount', 'overpay');
await reverts(as(players[0]).enter(t0 + CYCLE, 1, ref('x'), { value: PRICES[0] }), 'EntriesClosed', 'future tournament');
await reverts(as(players[0]).enter(t0 - CYCLE, 1, ref('x'), { value: PRICES[0] }), 'EntriesClosed', 'past tournament');
await reverts(as(players[0]).enter(t0, 1, ethers.ZeroHash, { value: PRICES[0] }), 'RefUsed', 'zero ref');

// 6 entries in Bronze from 4 players (player 0 enters 3 pods), 1 in Silver
const bronze = [[0, 'a'], [0, 'b'], [0, 'c'], [1, 'd'], [2, 'e'], [3, 'f']];
for (const [p, r] of bronze) await (await as(players[p]).enter(t0, 1, ref(r), { value: PRICES[0] })).wait();
await reverts(as(players[1]).enter(t0, 1, ref('a'), { value: PRICES[0] }), 'RefUsed', 'duplicate ref');
await (await as(players[4]).enter(t0, 2, ref('s1'), { value: PRICES[1] })).wait();
const potB = await esc.potOf(t0, 1);
ok(potB[2] === 6n && potB[1] === PRICES[0] * 6n, 'bronze pot total');
ok(await esc.paidBy(await esc.potId(t0, 1), addr(players[0])) === PRICES[0] * 3n, 'paidBy tracks multiple entries');

// Price change doesn't affect a pot that already started
await (await as(owner).setTierPrice(1, PRICES[0] * 2n)).wait();
await (await as(players[5]).enter(t0, 1, ref('g'), { value: PRICES[0] })).wait();
ok((await esc.potOf(t0, 1))[2] === 7n, 'open pot keeps its price after a price change');
await (await as(owner).setTierPrice(1, PRICES[0])).wait();

// --- settling ---
await reverts(as(op).settle(t0, 1, [ref('a'), ref('d'), ref('e'), ref('f')]), 'TooEarly', 'settle during entry window');
await warpTo(t0 + 3600 + 60);
await reverts(as(players[5]).enter(t0, 1, ref('late'), { value: PRICES[0] }), 'EntriesClosed', 'enter after window');
await reverts(as(owner).settle(t0, 1, [ref('a'), ref('d'), ref('e'), ref('f')]), 'NotOperator', 'owner cannot settle');
await reverts(as(op).settle(t0, 1, [ref('a'), ref('d'), ref('e')]), 'BadRanking', 'too few ranked');
await reverts(as(op).settle(t0, 1, [ref('a'), ref('d'), ref('e'), ref('f'), ref('g')]), 'BadRanking', 'too many ranked');
await reverts(as(op).settle(t0, 1, [ref('a'), ref('a'), ref('e'), ref('f')]), 'BadRanking', 'repeat ref');
await reverts(as(op).settle(t0, 1, [ref('a'), ref('zzz'), ref('e'), ref('f')]), 'BadRanking', 'ref not in pot');
await reverts(as(op).settle(t0, 1, [ref('a'), ref('s1'), ref('e'), ref('f')]), 'BadRanking', 'ref from another tier');

const before = await Promise.all([players[0], players[1], players[2], players[3], treasury, buyback].map(credit));
await (await as(op).settle(t0, 1, [ref('d'), ref('a'), ref('e'), ref('f')])).wait();
const total = PRICES[0] * 7n, prizes = total * 7500n / 10000n;
const exp = [prizes * 2800n / 10000n, prizes * 5000n / 10000n, prizes * 1400n / 10000n, prizes * 800n / 10000n];
const after = await Promise.all([players[0], players[1], players[2], players[3], treasury, buyback].map(credit));
ok(after[1] - before[1] === exp[1], '1st place gets 50% of prizes');
ok(after[0] - before[0] === exp[0], '2nd place gets 28%');
ok(after[2] - before[2] === exp[2] && after[3] - before[3] === exp[3], '3rd/4th get 14%/8%');
ok(after[4] - before[4] === total * 1500n / 10000n, 'treasury gets 15%');
const credited = after.reduce((a, b) => a + b, 0n) - before.reduce((a, b) => a + b, 0n);
ok(credited === total, 'every wei of the pot is credited (buyback takes the rest)');
ok(after[5] - before[5] >= total / 10n, 'buyback reserve gets at least 10%');
await reverts(as(op).settle(t0, 1, [ref('d'), ref('a'), ref('e'), ref('f')]), 'AlreadySettled', 'settle twice');
await reverts(as(players[0]).refund(t0, 1), 'AlreadySettled', 'no refund once settled');

// Silver pot has a single entry: the only ranked entry gets the whole 75%
await (await as(op).settle(t0, 2, [ref('s1')])).wait();
ok(await credit(players[4]) === PRICES[1] * 7500n / 10000n, 'single entry gets all prizes');

// --- claiming ---
const bal0 = await provider.getBalance(addr(players[1]));
const rc = await (await as(players[1]).claim()).wait();
const gas = rc.gasUsed * rc.gasPrice;
ok((await provider.getBalance(addr(players[1]))) === bal0 + exp[1] - gas, 'claim pays out the credit');
ok(await credit(players[1]) === 0n, 'credit cleared after claim');
await reverts(as(players[1]).claim(), 'NothingToClaim', 'claim twice');
await (await as(treasury).claim()).wait(); await (await as(buyback).claim()).wait();

// --- refunds when the server never settles ---
const t1 = t0 + CYCLE;
await warpTo(t1 + 60);
await (await as(players[6]).enter(t1, 3, ref('g1'), { value: PRICES[2] })).wait();
await (await as(players[7]).enter(t1, 3, ref('g2'), { value: PRICES[2] })).wait();
await reverts(as(players[6]).refund(t1, 3), 'TooEarly', 'refund before 24h');
await warpTo(t1 + 24 * 3600 + 120); console.log('chain time vs deadline:', (await now()) - (t1 + 24 * 3600));
await reverts(as(op).settle(t1, 3, [ref('g1'), ref('g2')]), 'TooLate', 'settle after 24h');
await (await as(players[6]).refund(t1, 3, { gasLimit: 300000 })).wait();
ok(await credit(players[6]) === PRICES[2], 'refund credits the full entry');
await reverts(as(players[6]).refund(t1, 3), 'NothingToClaim', 'refund twice');
await reverts(as(players[5]).refund(t1, 3), 'NothingToClaim', 'refund for non-player');

// --- owner powers ---
await reverts(as(players[0]).setTierPrice(1, 1n), 'NotOwner', 'only owner sets prices');
await reverts(as(players[0]).pauseEntries(true), 'NotOwner', 'only owner pauses');
await (await as(owner).pauseEntries(true)).wait();
const t2 = Math.ceil((await now()) / CYCLE) * CYCLE; await warpTo(t2 + 60);
await reverts(as(players[0]).enter(t2, 1, ref('p'), { value: PRICES[0] }), 'EntriesClosed', 'paused');
await (await as(owner).pauseEntries(false)).wait();
await reverts(players[0].sendTransaction({ to: await esc.getAddress(), value: 1n }), null, 'plain transfers rejected');

// Contract balance equals all outstanding credits plus unsettled, unrefunded pots
const outstanding = (await Promise.all(S.map(credit))).reduce((a, b) => a + b, 0n);
const held = await provider.getBalance(await esc.getAddress());
ok(held === outstanding + PRICES[2], 'contract holds exactly credits + the unrefunded entry');

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
