// Checks on-chain what the deploy page did (reads the page's saved state), then mints an NFT.
import { ethers } from 'ethers';
import fs from 'fs';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const st = JSON.parse(fs.readFileSync('/home/claude/deploytest/state.json', 'utf8')), ch = JSON.parse(fs.readFileSync('/home/claude/deploytest/chain.json', 'utf8'));
const A = JSON.parse(fs.readFileSync('../../deploy/contracts.json', 'utf8')), a = st.addr;
const prov = new ethers.JsonRpcProvider('http://127.0.0.1:8560'), buyer = new ethers.Wallet('0x' + (105).toString(16).padStart(64, '0'), prov);
const c = (n, at, r = prov) => new ethers.Contract(at, A[n].abi, r), E = ethers.parseEther, f = x => Number(ethers.formatEther(x)).toLocaleString('en-US');
let pass = 0, fail = 0; const ok = (x, m) => { if (x) pass++; else { fail++; console.log('FAIL:', m); } };
const tok = c('BrawlToken', a.token), pool = c('BrawlStakePool', a.pool), nft = c('BrawlNFT', a.nft), esc = c('BrawlEscrow', a.escrow), lock = c('TokenLock', a.lock), stk = c('BrawlStaking', a.staking);
const pair = new ethers.Contract(a.pair, require('@uniswap/v2-core/build/UniswapV2Pair.json').abi, prov);
const [r0, r1] = await pair.getReserves(), tIs0 = (await pair.token0()).toLowerCase() === a.token.toLowerCase(), [rt, rp] = tIs0 ? [r0, r1] : [r1, r0];
ok(rp === E('5010000'), `pool holds 5,000,000 PLS + the 10,000 first buy (${f(rp)})`);
ok(await tok.balanceOf(a.pool) === E('300000000'), 'stake pool holds 30%');
ok(await tok.balanceOf(ch.treasury) < E('250000000') && await tok.balanceOf(ch.treasury) >= E('248000000'), 'treasury holds its 25% (less the rewards it sent)');
ok(await tok.balanceOf(a.lock) === E('50000000') && (await lock.token()).toLowerCase() === a.token.toLowerCase(), 'team lock holds 5% and knows the token');
ok(await pair.balanceOf('0x000000000000000000000000000000000000dEaD') > 0n && await pair.balanceOf(ch.launcher) === 0n, 'LP tokens burned; launch wallet holds none');
ok(await tok.balanceOf(ch.launcher) > 0n, `launch wallet got $BRAWL from the first buy (${f(await tok.balanceOf(ch.launcher))})`);
ok(await pool.ready() && (await pool.nft()).toLowerCase() === a.nft.toLowerCase(), 'stake pool connected to token and NFT');
ok(await nft.saleOpen() && await nft.priceOf(1) === E('500000') && await nft.priceOf(124) === E('750000') && await nft.priceOf(369) === E('1000000'), 'NFT sale open with the three stage prices');
ok((await esc.token()).toLowerCase() === a.token.toLowerCase() && await esc.tierPrice(4) === E('2000000') && await esc.tierPrice(6) === E('8000000') && await esc.tierPrice(1) === E('25000'), 'escrow: $BRAWL set, PLS and $BRAWL tier prices');
ok((await esc.operator()).toLowerCase() === ch.operator.toLowerCase() && (await esc.treasury()).toLowerCase() === ch.treasury.toLowerCase(), 'escrow operator and treasury as set');
ok(await stk.rate() > 0n && await stk.reserved() === E('1980000'), `staking rewards streaming (pot ${f(await stk.reserved())})`);
// a real mint from another wallet
const q = await nft.quote(2), router = new ethers.Contract(ch.router, ['function getAmountsOut(uint,address[]) view returns (uint[])'], prov);
const out = (await router.getAmountsOut(q / 2n, [ch.weth, a.token]))[1];
await (await nft.connect(buyer).mint(2, out * 97n / 100n * 99n / 100n, { value: q, gasLimit: 3_000_000 })).wait();
ok(await nft.ownerOf(1) === buyer.address && await nft.ownerOf(2) === buyer.address, 'a buyer minted NFTs 1 and 2 for 1,000,000 PLS');
{ const x = await pool.bought(1), y = await pool.bought(2); ok(x > 0n && (y > x ? y - x : x - y) < 10n, `each got its bought stake (${f(x)} $BRAWL)`); }
const [s0, s1] = await pair.getReserves(), rp2 = tIs0 ? s1 : s0;
ok(rp2 > rp + E('990000'), `the sale went into the pool (PLS now ${f(rp2)})`);
console.log(`deploy page on-chain checks: ${pass} passed, ${fail} failed`);
