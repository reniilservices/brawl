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
const [owner, op, treasury, pool, ...players] = S;
const addr = s => s.address;
const now = async () => Number((await g.request({ method: 'eth_getBlockByNumber', params: ['latest', false] })).timestamp);
const warpTo = async t => { const d = t - await now(); if (d > 0) await g.request({ method: 'evm_increaseTime', params: ['0x' + d.toString(16)] }); await g.request({ method: 'evm_mine', params: [] }); const n = await now(); if (n < t) await g.request({ method: 'evm_mine', params: [{ timestamp: t }] }); };
const ref = s => ethers.id(s);

const F = new ethers.ContractFactory(abi, bytecode, owner);
const esc = await F.deploy(addr(op), addr(treasury), addr(pool), PRICES);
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

// Bronze: player 0 enters 3 pods (25,000 / 27,500 / 30,000 PLS), players 1-3 one pod each; Silver: one pod
const P0 = PRICES[0], pct = k => P0 * (10000n + 1000n * BigInt(k)) / 10000n;
ok(await esc.nextPrice(t0, 1, addr(players[0])) === P0, 'first pod costs the base price');
await (await as(players[0]).enter(t0, 1, ref('a'), { value: P0 })).wait();
ok(await esc.nextPrice(t0, 1, addr(players[0])) === pct(1), 'second pod costs 10% more');
await reverts(as(players[0]).enter(t0, 1, ref('b'), { value: P0 }), 'WrongAmount', 'second pod at base price refused');
await (await as(players[0]).enter(t0, 1, ref('b'), { value: pct(1) })).wait();
await (await as(players[0]).enter(t0, 1, ref('c'), { value: pct(2) })).wait();
for (const [p, r] of [[1, 'd'], [2, 'e'], [3, 'f']]) await (await as(players[p]).enter(t0, 1, ref(r), { value: P0 })).wait();
await reverts(as(players[1]).enter(t0, 1, ref('a'), { value: pct(1) }), 'RefUsed', 'duplicate ref');
await (await as(players[4]).enter(t0, 2, ref('s1'), { value: PRICES[1] })).wait();
const potB = await esc.potOf(t0, 1);
const paidIn = P0 * 6n + P0 * 3000n / 10000n;   // 6 base prices + 10% + 20% extra
ok(potB[2] === 6n && potB[1] === paidIn, 'bronze pot total includes extra-pod charges');
ok(await esc.paidBy(await esc.potId(t0, 1), addr(players[0])) === P0 + pct(1) + pct(2), 'paidBy tracks all of a player\'s pods');
ok(await esc.podsBy(await esc.potId(t0, 1), addr(players[0])) === 3n, 'podsBy counts pods');

// Price change doesn't affect a pot that already started
await (await as(owner).setTierPrice(1, P0 * 2n)).wait();
ok(await esc.nextPrice(t0, 1, addr(players[5])) === P0, 'open pot keeps its base price');
await (await as(owner).setTierPrice(1, P0)).wait();

// --- settling ---
const stake = P0 * 8500n / 10000n / 3n;          // about 7,083 PLS: one round's stake (rounded down to whole wei)
const stakesTotal = P0 * 6n * 8500n / 10000n;    // 85% of 6 base prices
const cap = P0 * 17000n / 10000n;                // 1.7x base: 3 wins
const W = (r, n) => [ref(r), stake * BigInt(n)];
// a: 3 wins (6 stakes), d: 2 wins (4), e: 1 win + 1 vs computer (3), f: 1 win (2), b: vs computer once (1), c: 0 -> 16? adjust to 18
const good = [W('a', 6), W('d', 4), W('e', 3), W('f', 2), W('b', 3)];   // 18 stakes = 6 pods x 3
const srt = l => [...l].sort((x, y) => (BigInt(x[0]) < BigInt(y[0]) ? -1 : 1));   // winners go in ascending ref order
const R = l => srt(l).map(x => x[0]), A = l => srt(l).map(x => x[1]);
await reverts(as(op).settle(t0, 1, R(good), A(good), []), 'TooEarly', 'settle during entry window');
await warpTo(t0 + 3600 + 60);
await reverts(as(players[5]).enter(t0, 1, ref('late'), { value: P0 }), 'EntriesClosed', 'enter after window');
await reverts(as(owner).settle(t0, 1, R(good), A(good), []), 'NotOperator', 'owner cannot settle');
await reverts(as(op).settle(t0, 1, R(good), A(good).slice(0, 4), []), 'BadRanking', 'refs and amounts must match');
const goodSum = A(good).reduce((a, b) => a + b, 0n);
ok(stakesTotal - goodSum <= 18n && goodSum <= stakesTotal, `whole stakes fall short of 85% by at most 1 wei each (${stakesTotal - goodSum} wei)`);
const short = good.map(([r, a], i) => [r, i === 0 ? a - 100n : a]);
await reverts(as(op).settle(t0, 1, R(short), A(short), []), 'BadRanking', 'amounts may not fall short of 85% by more than rounding');
const dust = stakesTotal - goodSum;
const over = good.map(([r, a], i) => [r, i === 0 ? a + dust + 1n : a]);
await reverts(as(op).settle(t0, 1, R(over), A(over), []), 'BadRanking', 'amounts may not exceed 85% (1 wei over)');
const capped = [[ref('a'), cap + 1n], [ref('d'), stake * 4n - (cap + 1n - stake * 6n)], ...good.slice(2)];
await reverts(as(op).settle(t0, 1, R(capped), A(capped), []), 'BadRanking', 'no entry above 1.7x base');
const dup = [W('a', 6), W('a', 4), ...good.slice(2)];
await reverts(as(op).settle(t0, 1, R(dup), A(dup), []), 'BadRanking', 'repeat ref');
const stranger = [W('a', 6), [ref('zzz'), stake * 4n], ...good.slice(2)];
await reverts(as(op).settle(t0, 1, R(stranger), A(stranger), []), 'BadRanking', 'ref not in pot');
const otherTier = [W('a', 6), [ref('s1'), stake * 4n], ...good.slice(2)];
await reverts(as(op).settle(t0, 1, R(otherTier), A(otherTier), []), 'BadRanking', 'ref from another tier');
{ const l = srt(good), u = [l[1], l[0], ...l.slice(2)];
  await reverts(as(op).settle(t0, 1, u.map(x => x[0]), u.map(x => x[1]), []), 'BadRanking', 'winners out of order'); }
await reverts(as(op).settle(t0, 1, R(good), A(good), [ref('zzz')]), 'BadRanking', 'sat-out ref not in pot');
await reverts(as(op).settle(t0, 1, R(good), A(good), [ref('a')]), 'BadRanking', 'a pod cannot both win and sit out');

const before = await Promise.all([players[0], players[1], players[2], players[3], treasury, pool].map(credit));
try { await as(op).settle.staticCall(t0, 1, R(good), A(good), []); } catch (e) { const d = e.data || e.info?.error?.data?.result; console.log('settle reverts with', d && iface.parseError(d)?.name, d); }
await (await as(op).settle(t0, 1, R(good), A(good), [], { gasLimit: 1_000_000 })).wait();
const after = await Promise.all([players[0], players[1], players[2], players[3], treasury, pool].map(credit));
ok(after[0] - before[0] === stake * 9n, 'player 0 credited for pods a + b (9 stakes)');
ok(after[1] - before[1] === stake * 4n && after[2] - before[2] === stake * 3n && after[3] - before[3] === stake * 2n, 'other winners credited per stake');
ok(after[5] - before[5] === P0 * 6n * 500n / 10000n, 'launch pool gets 5% of base entries');
ok(after[4] - before[4] === P0 * 6n * 1000n / 10000n + P0 * 3000n / 10000n + dust, 'treasury gets 10% + the extra-pod charges + rounding dust');
const credited = after.reduce((a, b) => a + b, 0n) - before.reduce((a, b) => a + b, 0n);
ok(credited === paidIn, 'every wei paid in is credited');
await reverts(as(op).settle(t0, 1, R(good), A(good), []), 'AlreadySettled', 'settle twice');
await reverts(as(players[0]).refund(t0, 1), 'AlreadySettled', 'no refund once settled');

// Silver: a single pod has no opponent, so it sits out and gets its full entry back
await (await as(op).settle(t0, 2, [], [], [ref('s1')], { gasLimit: 1_000_000 })).wait();
ok(await credit(players[4]) === PRICES[1], 'lone pod sits out: full entry back');

// --- claiming ---
const bal0 = await provider.getBalance(addr(players[1]));
const rc = await (await as(players[1]).claim()).wait();
const gas = rc.gasUsed * rc.gasPrice;
ok((await provider.getBalance(addr(players[1]))) === bal0 + stake * 4n - gas, 'claim pays out the credit');
ok(await credit(players[1]) === 0n, 'credit cleared after claim');
await reverts(as(players[1]).claim(), 'NothingToClaim', 'claim twice');
await (await as(treasury).claim()).wait(); await (await as(pool).claim()).wait();

// --- refunds when the server never settles ---
const t1 = t0 + CYCLE;
await warpTo(t1 + 60);
await (await as(players[6]).enter(t1, 3, ref('g1'), { value: PRICES[2] })).wait();
await (await as(players[7]).enter(t1, 3, ref('g2'), { value: PRICES[2] })).wait();
await reverts(as(players[6]).refund(t1, 3), 'TooEarly', 'refund before 24h');
await warpTo(t1 + 24 * 3600 + 120); console.log('chain time vs deadline:', (await now()) - (t1 + 24 * 3600));
await reverts(as(op).settle(t1, 3, [ref('g1')], [PRICES[2] * 2n * 8500n / 10000n], []), 'TooLate', 'settle after 24h');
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
await reverts(players[0].call({ to: await esc.getAddress(), value: 1n }), null, 'plain transfers rejected');

// Contract balance equals all outstanding credits plus unsettled, unrefunded pots
const outstanding = (await Promise.all(S.map(credit))).reduce((a, b) => a + b, 0n);
const held = await provider.getBalance(await esc.getAddress());
ok(held === outstanding + PRICES[2], 'contract holds exactly credits + the unrefunded entry');

// --- odd number of pods: the last pod entered sits out with its full payment, extra-pod charge included ---
{ const t3 = Math.ceil((await now()) / CYCLE) * CYCLE; await warpTo(t3 + 60);
  await (await as(players[6]).enter(t3, 1, ref('x1'), { value: P0, gasLimit: 300000 })).wait();
  await (await as(players[7]).enter(t3, 1, ref('y1'), { value: P0, gasLimit: 300000 })).wait();
  await (await as(players[7]).enter(t3, 1, ref('y2'), { value: pct(1), gasLimit: 300000 })).wait();   // 2nd pod: +10%
  await warpTo(t3 + 3600 + 60);
  const st = P0 * 8500n / 10000n / 3n;
  await reverts(as(op).settle(t3, 1, [ref('x1'), ref('y1')].sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1)), [], [ref('y2'), ref('y2')]), 'BadRanking', 'sat-out list with a repeat');
  const pairs = [[ref('x1'), st * 4n], [ref('y1'), st * 2n]].sort((a, b) => (BigInt(a[0]) < BigInt(b[0]) ? -1 : 1));   // 2 pods, 3 rounds: 6 stakes
  const b4 = await Promise.all([players[6], players[7], treasury, pool].map(credit));
  await (await as(op).settle(t3, 1, pairs.map(x => x[0]), pairs.map(x => x[1]), [ref('y2')], { gasLimit: 1_000_000 })).wait();
  const af = await Promise.all([players[6], players[7], treasury, pool].map(credit));
  ok(af[1] - b4[1] === st * 2n + pct(1), 'sat-out pod refunded in full (27,500 PLS) on top of the other pod\'s winnings');
  ok(af[0] - b4[0] === st * 4n, 'winner paid from the played pods only');
  ok(af[3] - b4[3] === P0 * 2n * 500n / 10000n, 'launch pool takes 5% of the played pods only');
  ok(af[2] - b4[2] === P0 * 2n * 1000n / 10000n + (P0 * 2n * 8500n / 10000n - st * 6n), 'treasury takes 10% of the played pods (+ rounding), no extra-pod charge from the refunded pod');
  ok(af.reduce((a, b) => a + b, 0n) - b4.reduce((a, b) => a + b, 0n) === P0 * 2n + pct(1), 'every wei paid into the pot is credited'); }

// --- every pod sits out (one player alone): all refunded at once ---
{ const t4 = Math.ceil((await now()) / CYCLE) * CYCLE; await warpTo(t4 + 60);
  const soloBefore = await credit(players[5]);
  await (await as(players[5]).enter(t4, 3, ref('solo'), { value: PRICES[2], gasLimit: 300000 })).wait();
  await warpTo(t4 + 3600 + 60);
  await (await as(op).settle(t4, 3, [], [], [ref('solo')], { gasLimit: 1_000_000 })).wait();
  ok(await credit(players[5]) - soloBefore === PRICES[2], 'a lone player gets the full entry back right after the hour'); }

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
