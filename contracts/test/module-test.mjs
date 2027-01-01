// Tests js/escrow.js (game calldata + server verify/settle) against BrawlEscrow on ganache.
import ganache from 'ganache';
import * as viem from 'viem';
import * as accounts from 'viem/accounts';
import { ethers } from 'ethers';
import fs from 'fs';
import * as E from '../../js/escrow.js';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL:', m); } };
const throwsMsg = async (p, re, m) => { try { await p; fail++; console.log('FAIL (no error):', m); } catch (e) { re.test(e.message) ? pass++ : (fail++, console.log('FAIL (wrong error):', m, '→', e.message)); } };

const KEYS = [...Array(8)].map((_, i) => '0x' + (i + 1).toString(16).padStart(64, '0'));
const server = ganache.server({ logging: { quiet: true }, chain: { chainId: 369, hardfork: 'shanghai' }, wallet: { accounts: KEYS.map(k => ({ secretKey: k, balance: '0x' + (10n ** 30n).toString(16) })) } });
await server.listen(8547);
const RPC = 'http://127.0.0.1:8547';
const rpc = async (method, params = []) => { const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }).then(r => r.json()); if (r.error) throw new Error(r.error.message); return r.result; };
const addrOf = k => accounts.privateKeyToAccount(k).address;
const [ownerK, opK, treasuryK, poolK, p1K, p2K, p3K] = KEYS;

// Selectors in escrow.js must match the compiled contract, and the shared ABI must match it too
const iface = new ethers.Interface(JSON.parse(fs.readFileSync('BrawlEscrow.json', 'utf8')).abi);
{ const mini = new ethers.Interface(E.ESCROW_ABI); mini.forEachFunction(f => ok(iface.getFunction(f.name)?.selector === f.selector, 'shared ABI matches contract: ' + f.name)); mini.forEachEvent(ev => ok(iface.getEvent(ev.name)?.topicHash === ev.topicHash, 'shared ABI event matches: ' + ev.name)); }
for (const n of ['enter', 'refund', 'claim', 'credit', 'potOf', 'nextPrice', 'enterToken', 'vsOpen', 'vsJoin', 'vsCancel', 'claimToken', 'creditToken', 'offers']) ok(iface.getFunction(n).selector === E.SEL[n], 'selector ' + n);

// Deploy
const { abi, bytecode } = JSON.parse(fs.readFileSync('BrawlEscrow.json', 'utf8'));
const prov = new ethers.JsonRpcProvider(RPC);
const ownerW = new ethers.Wallet(ownerK, prov);
const price = [25_000, 50_000, 100_000].map(E.plsToWei);
const c = await new ethers.ContractFactory(abi, bytecode, ownerW).deploy(addrOf(opK), addrOf(treasuryK), price);
await c.waitForDeployment();
const address = await c.getAddress();

// Move the chain clock into a tournament's entry window
const now = async () => Number((await rpc('eth_getBlockByNumber', ['latest', false])).timestamp);
const CYCLE = 10800; const start = Math.ceil((await now()) / CYCLE) * CYCLE + CYCLE;
await rpc('evm_increaseTime', ['0x' + (start + 120 - await now()).toString(16)]); await rpc('evm_mine');

// A player pays the way the game does: eth_sendTransaction with hand-built calldata
const send = async (key, data, valueWei) => {
  const w = new ethers.Wallet(key, prov);
  const tx = await w.sendTransaction({ to: address, data, value: valueWei, gasLimit: 300000 });
  return (await tx.wait()).hash;
};
const r1 = E.newRef(), r2 = E.newRef(), r3 = E.newRef();
const h1 = await send(p1K, E.enterData(start, 1, r1), price[0]);
const h2 = await send(p2K, E.enterData(start, 1, r2), price[0]);
const h3 = await send(p3K, E.enterData(start, 2, r3), price[1]);

// Server verification
const S = E.makeEscrow({ viem, accounts, rpc: RPC, address, key: opK });
ok(S.operator === addrOf(opK), 'operator address from key');
ok(await S.nextPrice(start, 1, addrOf(p1K)) === price[0] * 11n / 10n, 'next pod for player 1 costs 10% more');
const rpcNext = BigInt(await rpc('eth_call', [{ to: address, data: E.nextPriceData(start, 1, addrOf(p1K)) }, 'latest']));
ok(rpcNext === price[0] * 11n / 10n, 'game can read the next pod price with nextPriceData');
const v1 = await S.verifyEntry(h1, { start, tier: 1, player: addrOf(p1K), price: price[0] });
ok(v1.ref === r1 && v1.amount === price[0], 'verify returns the entry ref and amount');
await throwsMsg(S.verifyEntry(h1, { start, tier: 1, player: addrOf(p2K), price: price[0] }), /different tournament, tier or wallet/, 'wrong wallet');
await throwsMsg(S.verifyEntry(h1, { start, tier: 2, player: addrOf(p1K), price: price[1] }), /different tournament, tier or wallet/, 'wrong tier');
await throwsMsg(S.verifyEntry(h1, { start: start + CYCLE, tier: 1, player: addrOf(p1K) }), /different tournament/, 'wrong tournament');
await throwsMsg(S.verifyEntry(h1, { start, tier: 1, player: addrOf(p1K), price: price[1] }), /different amount/, 'wrong price');
await throwsMsg(S.verifyEntry('0x' + '1'.repeat(64), { start, tier: 1, player: addrOf(p1K) }), /not confirmed yet/, 'unknown tx');
await throwsMsg(S.verifyEntry('nope', { start, tier: 1, player: addrOf(p1K) }), /Missing payment/, 'bad hash');
// A payment sent elsewhere doesn't count
const other = await new ethers.Wallet(p1K, prov).sendTransaction({ to: addrOf(p2K), value: price[0] });
await throwsMsg(S.verifyEntry((await other.wait()).hash, { start, tier: 1, player: addrOf(p1K) }), /not sent to the Brawl escrow/, 'tx to another address');

const pot = await S.pot(start, 1);
ok(pot.entries === 2 && pot.total === price[0] * 2n && !pot.settled, 'pot read');
ok(await S.price(3) === price[2], 'tier price read');
{ const list = await S.entries(start, 1);
  ok(list.length === 2 && list.every(x => x.amount === price[0]) && new Set(list.map(x => x.ref)).size === 2, 'server lists every entry in a pot from the chain'); }

// Settle after the entry window, as the server does
await rpc('evm_increaseTime', ['0x' + (start + 3600 + 600 - await now()).toString(16)]); await rpc('evm_mine');
const stake = price[0] * 90n / 100n / 3n;
const st = await S.settle(start, 1, [r2, r1], [stake * 4n, stake * 2n], [], 20000);   // the helper sorts refs for the contract
ok(st.mined && st.ok, 'settle mined');
ok((await S.pot(start, 1)).settled, 'pot marked settled');
const credit = async a => BigInt(await rpc('eth_call', [{ to: address, data: E.creditData(a) }, 'latest']));
ok(await credit(addrOf(p2K)) === stake * 4n, 'winner of both fights gets 4 stakes (30,000 PLS)');
ok(await credit(addrOf(p1K)) === stake * 2n, 'the other pod gets 2 stakes (15,000 PLS)');
ok(Math.abs(E.weiToPls(await credit(addrOf(treasuryK))) - 5000) < 1e-12, 'treasury 10% of 50K = 5,000 PLS');
ok(await credit(addrOf(poolK)) === 0n, 'no launch pool share');
const st2 = await S.settle(start, 1, [r2, r1], [stake * 4n, stake * 2n], [], 20000).catch(e => ({ err: e.message }));
ok(st2.err || !st2.ok, 'settling twice fails');

// Game-side reads and the claim call
const potHex = await rpc('eth_call', [{ to: address, data: E.potOfData(start, 2) }, 'latest']);
ok(BigInt('0x' + potHex.slice(2 + 64 * 2, 2 + 64 * 3)) === 1n, 'game can read pot entries with potOfData');
const before = BigInt(await rpc('eth_getBalance', [addrOf(p2K), 'latest']));
const ch = await new ethers.Wallet(p2K, prov).sendTransaction({ to: address, data: E.claimData(), gasLimit: 100000 });
const rc = await ch.wait();
const after = BigInt(await rpc('eth_getBalance', [addrOf(p2K), 'latest']));
ok(after - before + rc.gasUsed * rc.gasPrice === stake * 4n, 'claim pays the winner');

// Refund path for a pot the server never settles (Silver)
await rpc('evm_increaseTime', ['0x' + (start + 24 * 3600 + 300 - await now()).toString(16)]); await rpc('evm_mine');
await send(p3K, E.refundData(start, 2), 0n);
ok(await credit(addrOf(p3K)) === price[1], 'refundData returns the full entry');

console.log(`${pass} passed, ${fail} failed`);
await server.close();
process.exit(fail ? 1 : 0);
