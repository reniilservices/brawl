// Escrow v2: $BRAWL tournament pots (with the token's 1% burn) and paid Versus in PLS and $BRAWL.
import ganache from 'ganache';
import { ethers } from 'ethers';
import fs from 'fs';

const ES = JSON.parse(fs.readFileSync('BrawlEscrow.json', 'utf8')), L = JSON.parse(fs.readFileSync('Launch.json', 'utf8'));
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL:', m); } };
const iface = new ethers.Interface([...ES.abi.filter(x => x.type === 'error'), ...L.BrawlToken.abi.filter(x => x.type === 'error')]);
async function reverts(p, name, m) {
  try { await (await p).wait?.(); fail++; console.log('FAIL (no revert):', m); }
  catch (e) { const data = e.data || e.info?.error?.data?.result || e.error?.data?.result; let got = e.revert?.name; try { if (!got && data) got = iface.parseError(data)?.name; } catch {}
    if (!name || got === name) pass++; else { fail++; console.log('FAIL (wrong revert):', m, '→', got || String(e.shortMessage).slice(0, 80)); } }
}
const g = ganache.provider({ logging: { quiet: true }, wallet: { totalAccounts: 10, defaultBalance: 10_000_000 }, chain: { chainId: 369, hardfork: 'shanghai', vmErrorsOnRPCResponse: true } });
const provider = new ethers.BrowserProvider(g);
const S = await Promise.all([...Array(10).keys()].map(i => provider.getSigner(i)));
const [owner, op, treasury, p0, p1, p2, p3, p4] = S;
const E = n => ethers.parseEther(String(n)), G = { gasLimit: 600_000 };
const now = async () => Number((await g.request({ method: 'eth_getBlockByNumber', params: ['latest', false] })).timestamp);
const warp = async s => { await g.request({ method: 'evm_increaseTime', params: ['0x' + s.toString(16)] }); await g.request({ method: 'evm_mine', params: [] }); };
const ref = s => ethers.id(s), CYC = 3 * 3600, DAY = 86400;
const deploy = async (art, ...a) => { const c = await new ethers.ContractFactory(art.abi, art.bytecode, owner).deploy(...a); await c.waitForDeployment(); return c; };

const token = await deploy(L.BrawlToken, [owner.address], [E(1_000_000_000)]);
const esc = await deploy(ES, op.address, treasury.address, [E(25_000), E(50_000), E(100_000)]);
const EA = await esc.getAddress(), as = s => esc.connect(s);
for (const p of [p0, p1, p2, p3, p4]) { await (await token.transfer(p.address, E(50_000_000))).wait(); await (await token.connect(p).approve(EA, ethers.MaxUint256)).wait(); }

// --- setup ---
await reverts(as(p0).setToken(await token.getAddress()), 'NotOwner', 'only the owner sets the token');
let t0 = Math.ceil((await now()) / CYC) * CYC + CYC; await warp(t0 - await now() + 60);
await reverts(as(p0).enterToken.staticCall(t0, 4, ref('x')), 'NoToken', 'no $BRAWL entries before the token is set');
await (await esc.setToken(await token.getAddress())).wait();
await reverts(esc.setToken(p0.address), 'NoToken', 'token can only be set once');
await reverts(as(p0).enterToken.staticCall(t0, 4, ref('x')), 'BadTier', '$BRAWL tier with no price');
const B = E(2_000_000);
await (await esc.setTierPrice(4, B)).wait();
await reverts(as(p0).enterToken.staticCall(t0, 1, ref('x')), 'BadTier', 'enterToken refuses PLS tiers');
await reverts(as(p0).enter(t0, 4, ref('x'), { value: E(1) }), 'BadTier', 'enter refuses $BRAWL tiers');

// --- $BRAWL tournament pot ---
const recv = x => x - x / 100n;            // what arrives after the 1% burn
ok(await esc.nextPrice(t0, 4, p0.address) === B, 'first $BRAWL pod costs the tier price');
const bal0 = await token.balanceOf(p0.address);
await (await as(p0).enterToken(t0, 4, ref('a'), G)).wait();
ok(bal0 - await token.balanceOf(p0.address) === B, 'player pays exactly the price');
let pot = await esc.potOf(t0, 4);
ok(pot.price === recv(B) && pot.charge === B, 'pot counts what arrived (99%) as the base');
ok(await esc.nextPrice(t0, 4, p0.address) === B * 11n / 10n, 'second pod costs 10% more');
await (await as(p0).enterToken(t0, 4, ref('b'), G)).wait();
for (const [p, r] of [[p1, 'c'], [p2, 'd'], [p3, 'e']]) await (await as(p).enterToken(t0, 4, ref(r), G)).wait();
pot = await esc.potOf(t0, 4);
ok(pot[2] === 5n && pot.total === recv(B) * 4n + recv(B * 11n / 10n), 'pot total is the sum received');
ok(await token.balanceOf(EA) === pot.total, 'escrow holds exactly the pot');
await reverts(as(p1).enterToken.staticCall(t0, 4, ref('a')), 'RefUsed', 'duplicate ref');
// 5 pods: one sits out (e), 4 play. Winnings: 90% of 4 base pods, in stakes of 30%.
await warp(3700);
const stake = pot.price * 3000n / 10000n, refs = [ref('a'), ref('b'), ref('c'), ref('d')];
const won = { [ref('a')]: 4n, [ref('b')]: 2n, [ref('c')]: 4n, [ref('d')]: 2n };   // 12 stakes = 4 pods × 3
const sorted = [...refs].sort((x, y) => (BigInt(x) < BigInt(y) ? -1 : 1));
await reverts(as(p0).settle(t0, 4, sorted, sorted.map(r => won[r] * stake), [ref('e')]), 'NotOperator', 'only the operator settles');
await (await as(op).settle(t0, 4, sorted, sorted.map(r => won[r] * stake), [ref('e')], G)).wait();
ok(await esc.creditToken(p3.address) === recv(B), 'sat-out pod gets back exactly what arrived');
ok(await esc.creditToken(p0.address) === 6n * stake && await esc.creditToken(p1.address) === 4n * stake, 'winners credited in $BRAWL');
ok(await esc.credit(p0.address) === 0n, 'nothing credited in PLS for a $BRAWL pot');
const tcut = await esc.creditToken(treasury.address);
ok(tcut === pot.total - recv(B) - 12n * stake, 'treasury gets the rest (10% + extra-pod charge)');
let owed = 0n; for (const p of [p0, p1, p2, p3, treasury]) owed += await esc.creditToken(p.address);
ok(owed === await token.balanceOf(EA), 'everything owed adds up to what the escrow holds');
const b1 = await token.balanceOf(p1.address);
await (await as(p1).claimToken(G)).wait();
ok(await token.balanceOf(p1.address) - b1 === recv(4n * stake), 'claimToken pays out (1% burned on the way out)');
await reverts(as(p1).claimToken.staticCall(), 'NothingToClaim', 'nothing left to claim');

// --- unsettled $BRAWL pot refunds after 24h ---
t0 = Math.ceil((await now()) / CYC) * CYC; await warp(t0 - await now() + 60);
await (await as(p4).enterToken(t0, 4, ref('r1'), G)).wait();
await reverts(as(p4).refund(t0, 4), 'TooEarly', 'no refund before 24h');
await warp(DAY + 60);
await (await as(p4).refund(t0, 4, G)).wait();
ok(await esc.creditToken(p4.address) === recv(B), 'unsettled $BRAWL pot refunds what arrived');

// --- Versus in PLS ---
const V = E(25_000);
await reverts(as(p0).vsOpen(ref('v1'), 1, { value: V - 1n }), 'WrongAmount', 'exact stake required');
await (await as(p0).vsOpen(ref('v1'), 1, { value: V })).wait();
await reverts(as(p1).vsOpen(ref('v1'), 1, { value: V }), 'RefUsed', 'offer ref used once');
await reverts(as(p0).vsJoin(ref('v1'), { value: V }), 'SelfMatch', "can't join your own offer");
await reverts(as(p1).vsJoin(ref('v1'), { value: E(50_000) }), 'WrongAmount', 'joiner pays the same stake');
await reverts(as(p1).vsCancel(ref('v1')), 'BadOffer', 'only the maker cancels');
await (await as(p1).vsJoin(ref('v1'), { value: V })).wait();
await reverts(as(p0).vsCancel(ref('v1')), 'BadOffer', 'no cancel once matched');
await reverts(as(p2).vsJoin(ref('v1'), { value: V }), 'BadOffer', 'no third player');
await reverts(as(p0).vsSettle(ref('v1'), p0.address), 'NotOperator', 'only the operator settles Versus');
await reverts(as(op).vsSettle(ref('v1'), p2.address), 'BadOffer', 'winner must be one of the two players');
const c0 = await esc.credit(p1.address), tr0 = await esc.credit(treasury.address);
await (await as(op).vsSettle(ref('v1'), p1.address)).wait();
ok(await esc.credit(p1.address) - c0 === V * 2n * 9n / 10n, 'Versus winner gets 90% of both stakes');
ok(await esc.credit(treasury.address) - tr0 === V * 2n / 10n, 'treasury gets 10%');
await reverts(as(op).vsSettle(ref('v1'), p1.address), 'BadOffer', 'settle once only');
// cancel and timeout refund
await (await as(p2).vsOpen(ref('v2'), 1, { value: V })).wait();
const c2 = await esc.credit(p2.address);
await (await as(p2).vsCancel(ref('v2'))).wait();
ok(await esc.credit(p2.address) - c2 === V, 'cancelled offer refunds the maker in full');
await reverts(as(p3).vsJoin(ref('v2'), { value: V }), 'BadOffer', "can't join a cancelled offer");
await (await as(p2).vsOpen(ref('v3'), 1, { value: V })).wait();
await (await as(p3).vsJoin(ref('v3'), { value: V })).wait();
await reverts(as(p2).vsRefund(ref('v3')), 'TooEarly', 'no refund before 24h');
await warp(DAY + 10);
await reverts(as(op).vsSettle(ref('v3'), p2.address), 'TooLate', 'operator cannot settle after 24h');
const cc2 = await esc.credit(p2.address), cc3 = await esc.credit(p3.address);
await (await as(p4).vsRefund(ref('v3'))).wait();
ok(await esc.credit(p2.address) - cc2 === V && await esc.credit(p3.address) - cc3 === V, 'unsettled fight refunds both players (anyone can trigger it)');

// --- Versus in $BRAWL ---
await reverts(as(p0).vsOpen.staticCall(ref('b1'), 4, { value: 1n }), 'WrongAmount', 'no PLS with a $BRAWL stake');
await (await as(p0).vsOpen(ref('b1'), 4, G)).wait();
const ob = await esc.offers(ref('b1'));
ok(ob.makerIn === recv(B) && ob.charge === B, 'offer records what arrived');
await (await as(p1).vsJoin(ref('b1'), G)).wait();
const ct0 = await esc.creditToken(p0.address), tt0 = await esc.creditToken(treasury.address);
await (await as(op).vsSettle(ref('b1'), p0.address)).wait();
const potB = recv(B) * 2n;
ok(await esc.creditToken(p0.address) - ct0 === potB - potB / 10n, '$BRAWL Versus winner gets 90% of both stakes');
ok(await esc.creditToken(treasury.address) - tt0 === potB / 10n, 'treasury gets 10% in $BRAWL');

// --- solvency: every credit is backed ---
let plsOwed = 0n, tokOwed = 0n;
for (const p of [p0, p1, p2, p3, p4, treasury]) { plsOwed += await esc.credit(p.address); tokOwed += await esc.creditToken(p.address); }
ok(await provider.getBalance(EA) >= plsOwed, 'PLS held covers everything owed');
ok(await token.balanceOf(EA) >= tokOwed, '$BRAWL held covers everything owed');
for (const p of [p0, p1, p2, p3, p4, treasury]) { if (await esc.credit(p.address)) await (await as(p).claim(G)).wait(); if (await esc.creditToken(p.address)) await (await as(p).claimToken(G)).wait(); }
ok(await provider.getBalance(EA) === 0n && await token.balanceOf(EA) === 0n, 'after everyone claims, the escrow is empty');
await (await esc.pauseEntries(true)).wait();
await reverts(as(p0).vsOpen(ref('z'), 1, { value: V }), 'EntriesClosed', 'pause stops new Versus offers');

console.log(`escrow v2 tests: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
