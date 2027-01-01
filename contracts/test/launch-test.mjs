// Tests the $BRAWL launch contracts on a local chain with a real Uniswap V2 pool (PulseX copies it).
import ganache from 'ganache';
import { ethers } from 'ethers';
import fs from 'fs';
import { createRequire } from 'module';
import { launch, DEAD } from '../launch-lib.mjs';
const require = createRequire(import.meta.url);
const uni = n => require(n);
const A = JSON.parse(fs.readFileSync('Launch.json', 'utf8'));

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL:', m); } };
const near = (a, b, tol, m) => ok((a > b ? a - b : b - a) <= tol, `${m}: ${a} vs ${b}`);
const iface = new ethers.Interface([...new Map(Object.values(A).flatMap(c => c.abi).filter(x => x.type === 'error').map(x => [x.name, x])).values(), { type: 'error', name: 'Error', inputs: [{ name: 'm', type: 'string' }] }]);
async function reverts(p, name, m) {
  try { await (await p).wait?.(); fail++; console.log('FAIL (no revert):', m); }
  catch (e) {
    const data = e.data || e.info?.error?.data?.result || e.error?.data?.result || e.info?.error?.data;
    let got = e.revert?.name === 'Error' ? e.revert.args[0] : e.revert?.name;
    try { if (!got && typeof data === 'string') { const d = iface.parseError(data); got = d.name === 'Error' ? d.args[0] : d.name; } } catch {}
    if (!name || String(got).includes(name)) pass++; else { fail++; console.log('FAIL (wrong revert):', m, '→', got || String(e.shortMessage).slice(0, 80)); }
  }
}
process.on('unhandledRejection', e => { console.log('STOPPED at:', e.stack?.split('\n').find(l => l.includes('launch-test')), e.shortMessage); process.exit(1); });

const g = ganache.provider({ logging: { quiet: true }, wallet: { totalAccounts: 10, defaultBalance: 100_000_000 }, chain: { chainId: 369, hardfork: 'shanghai', allowUnlimitedContractSize: true, vmErrorsOnRPCResponse: true } });
const provider = new ethers.BrowserProvider(g);
const S = await Promise.all([...Array(10).keys()].map(i => provider.getSigner(i)));
const [deployer, treasury, team, alice, bob, carol] = S;
const E = n => ethers.parseEther(String(n));
const now = async () => Number((await g.request({ method: 'eth_getBlockByNumber', params: ['latest', false] })).timestamp);
const warp = async s => { await g.request({ method: 'evm_increaseTime', params: ['0x' + s.toString(16)] }); await g.request({ method: 'evm_mine', params: [] }); };

// Uniswap V2: WETH9, factory, router
const dep = async (art, ...args) => { const f = new ethers.ContractFactory(art.abi, art.bytecode, deployer); const c = await f.deploy(...args, { gasLimit: 8_000_000 }); await c.waitForDeployment(); return c; };
const weth = await dep(uni('@uniswap/v2-periphery/build/WETH9.json'));
const factory = await dep(uni('@uniswap/v2-core/build/UniswapV2Factory.json'), deployer.address);
const routerArt = uni('@uniswap/v2-periphery/build/UniswapV2Router02.json');
const router = await dep(routerArt, await factory.getAddress(), await weth.getAddress());
const R = new ethers.Contract(await router.getAddress(), routerArt.abi, deployer);

// ---- launch ----
const SUPPLY = 1_000_000_000n, POOL_PLS = E(5_000_000), PRICE = E(100_000);
const before = await provider.getBalance(deployer.address);
const L = await launch({ signer: deployer, A, router: await router.getAddress(), supply: SUPPLY, poolPls: POOL_PLS, treasury: treasury.address, team: team.address, teamLockDays: 365, nftPrice: PRICE, placeholder: 'ipfs://placeholder.json', lpTo: DEAD, log: () => {} });
const { token, pool, lock, nft, staking, pair, amounts } = L;
const T = await token.getAddress(), U = 10n ** 18n;
const P = new ethers.Contract(pair, uni('@uniswap/v2-core/build/UniswapV2Pair.json').abi, deployer);

// split
ok(amounts.lp === 400_000_000n * U && amounts.nfts === 300_000_000n * U && amounts.treasury === 250_000_000n * U && amounts.team === 50_000_000n * U, 'supply split 40/30/25/5');
ok(await token.balanceOf(await pool.getAddress()) === amounts.nfts, 'stake pool holds 30%');
ok(await token.balanceOf(treasury.address) === amounts.treasury, 'treasury holds 25%');
ok(await token.balanceOf(await lock.getAddress()) === amounts.team, 'team lock holds 5%');
ok(await token.balanceOf(deployer.address) === 0n, 'launch wallet keeps no tokens');
// pool: 1% of the pool tokens burned on the way in
const [r0, r1] = await P.getReserves(), t0 = (await P.token0()).toLowerCase() === T.toLowerCase();
const [rTok, rPls] = t0 ? [r0, r1] : [r1, r0];
ok(rTok === amounts.lp * 99n / 100n, 'pool got 99% of the 40% (1% burned)');
ok(rPls === POOL_PLS, 'pool holds the 5M PLS');
ok(await P.balanceOf(DEAD) > 0n && await P.balanceOf(deployer.address) === 0n, 'LP tokens sent to the dead address (liquidity locked for good)');
ok(await token.totalSupply() === SUPPLY * U - amounts.lp / 100n, 'total supply down by the pool burn');
ok(await token.totalBurned() === amounts.lp / 100n, 'totalBurned counts it');
ok(before - await provider.getBalance(deployer.address) >= POOL_PLS, 'launch wallet paid the 5M PLS');

// ---- burn on every transfer ----
const tr = token.connect(treasury);
await (await tr.transfer(alice.address, E(1000))).wait();
ok(await token.balanceOf(alice.address) === E(990), 'wallet send: receiver gets 99%');
const tsBefore = await token.totalSupply();
await (await token.connect(alice).transfer(bob.address, E(100))).wait();
ok(await token.balanceOf(bob.address) === E(99) && await token.totalSupply() === tsBefore - E(1), 'second send burns 1% again');
await (await token.connect(bob).approve(carol.address, E(50))).wait();
await (await token.connect(carol).transferFrom(bob.address, carol.address, E(50))).wait();
ok(await token.balanceOf(carol.address) === E(49.5) && await token.allowance(bob.address, carol.address) === 0n, 'transferFrom burns 1% and uses the allowance');
await reverts(token.connect(carol).transferFrom(bob.address, carol.address, 1n), 'Allowance', 'transferFrom over allowance');
await reverts(token.connect(alice).transfer(bob.address, E(10_000)), 'Balance', 'send more than balance');
await reverts(token.connect(alice).transfer(ethers.ZeroAddress, 1n), 'ZeroAddress', 'send to zero address');
await (await token.connect(alice).burn(E(10))).wait();
ok(await token.balanceOf(alice.address) === E(880), 'holders can burn their own');
ok(await token.transfer.staticCall(bob.address, 0n), 'zero-amount transfer allowed');

// ---- PulseX-style buys and sells ----
const path = [await weth.getAddress(), T], dl = (await now()) + 600;
const exp = (await R.getAmountsOut(E(10_000), path))[1];
await (await R.connect(bob).swapExactETHForTokens(0, path, bob.address, dl, { value: E(10_000) })).wait();
ok(await token.balanceOf(bob.address) === E(49) + exp * 99n / 100n, 'buy: buyer gets 99% of the quote (1% burned)');
const bobTok = await token.balanceOf(bob.address);
await (await token.connect(bob).approve(await router.getAddress(), ethers.MaxUint256)).wait();
await reverts(R.connect(bob).swapExactTokensForETH.staticCall(bobTok / 2n, 0, [T, await weth.getAddress()], bob.address, dl), '', 'plain sell function fails with the burn (as expected)');
const plsBefore = await provider.getBalance(bob.address);
await (await R.connect(bob).swapExactTokensForETHSupportingFeeOnTransferTokens(bobTok / 2n, 0, [T, await weth.getAddress()], bob.address, dl, { gasLimit: 600_000 })).wait();
ok(await provider.getBalance(bob.address) > plsBefore, 'sell works with the fee-on-transfer function');

// ---- team lock ----
await reverts(lock.release(), 'TooEarly', 'team lock before a year');
await warp(366 * 86400);
await (await lock.connect(carol).release()).wait();   // anyone can trigger it
ok(await token.balanceOf(team.address) === amounts.team * 99n / 100n, 'team gets its 5% after a year (1% burned)');
await reverts(lock.release(), 'Empty', 'release twice');

// ---- NFT sale ----
const nA = nft.connect(alice);
await reverts(nA.mint(1, { value: PRICE }), 'SaleClosed', 'mint before the sale opens');
await reverts(nft.connect(alice).setSale(true, PRICE), 'NotOwner', 'non-owner opens the sale');
await (await nft.setSale(true, PRICE)).wait();
await reverts(nA.mint(1, { value: PRICE - 1n }), 'WrongPayment', 'underpay');
await reverts(nA.mint(11, { value: PRICE * 11n }), 'BadQuantity', 'more than 10 a time');
await reverts(nA.mint(0, { value: 0 }), 'BadQuantity', 'zero');
const trBefore = await provider.getBalance(treasury.address);
await (await nA.mint(3, { value: PRICE * 3n })).wait();
ok(await nft.totalSupply() === 3n && await nft.ownerOf(1) === alice.address && await nft.ownerOf(3) === alice.address, 'mint 3: ids 1-3 to the buyer');
ok(await provider.getBalance(treasury.address) - trBefore === PRICE * 3n, 'sale PLS goes straight to the treasury');
ok(await provider.getBalance(await nft.getAddress()) === 0n, 'NFT contract holds no PLS');
ok(await nft.tokenURI(1) === 'ipfs://placeholder.json', 'placeholder art before reveal');
await reverts(nft.tokenURI(99), 'NoToken', 'tokenURI of an unminted NFT');
await reverts(nft.freezeMetadata(), 'set the art first', 'freeze before art');
await (await nft.setBaseURI('ipfs://art/')).wait();
ok(await nft.tokenURI(2) === 'ipfs://art/2.json', 'art address after reveal');
await (await nft.freezeMetadata()).wait();
await reverts(nft.setBaseURI('ipfs://other/'), 'Frozen', 'art frozen for good');
ok(await nft.supportsInterface('0x80ac58cd') && await nft.supportsInterface('0x5b5e139f'), 'ERC-721 + metadata interfaces');
await reverts(nft.connect(bob).transferFrom(alice.address, bob.address, 1), 'NotAllowed', 'stranger moves an NFT');
await (await nA.approve(bob.address, 1)).wait();
await (await nft.connect(bob).transferFrom(alice.address, bob.address, 1)).wait();
ok(await nft.ownerOf(1) === bob.address && await nft.balanceOf(alice.address) === 2n, 'approved transfer');
await (await nA['safeTransferFrom(address,address,uint256)'](alice.address, carol.address, 2)).wait();
ok(await nft.ownerOf(2) === carol.address, 'safe transfer to a wallet');

// ---- stake pool ----
await reverts(pool.onMint(5), 'NotNFT', 'only the NFT contract can start a stake');
await reverts(pool.startStream(T, await nft.getAddress()), 'AlreadyStarted', 'start twice');
const fnNames = A.BrawlStakePool.abi.filter(x => x.type === 'function').map(x => x.name);
ok(!fnNames.some(n => /withdraw|claim|transfer|rescue|sweep/i.test(n)), 'stake pool has no way to send tokens out');
// stream starts at the first mint, so a late sale opening does not hand NFT #1 a backlog
ok(await pool.start() > 0n && await pool.stakeOf(1) * 100000n < await pool.total(), 'stream starts at the first mint, nothing piled up');
await warp(30 * 86400);
const s1 = await pool.stakeOf(1), s2 = await pool.stakeOf(2), s3 = await pool.stakeOf(3);
ok(s1 === s2 && s2 === s3 && s1 > 0n, 'NFTs minted together hold equal stakes');
near(s1 * 3n, await pool.streamed(), 10n ** 12n, 'the NFTs share everything streamed');
ok(await nft.ownerOf(1) === bob.address && s1 > 0n, 'stake stays with the NFT after it changes hands');
await (await nft.connect(bob).mint(2, { value: PRICE * 2n })).wait();
ok(await pool.stakeOf(4) === 0n, 'a new NFT starts at zero');
await warp(30 * 86400);
const s4 = await pool.stakeOf(4), s1b = await pool.stakeOf(1);
ok(s4 > 0n && s1b - s1 > 0n && s1b > s4, 'new NFTs earn from mint, older ones keep their lead');
near(s1b - s1, s4, s4 / 100000n, 'after the 4th and 5th mint, all 5 earn the same rate');
// run to the end of the stream: everything is shared out
await warp(1095 * 86400);
const total = await pool.total();
ok(await pool.streamed() === total, 'whole 30% streamed after 3 years');
let sum = 0n; for (let i = 1n; i <= 5n; i++) sum += await pool.stakeOf(i);
near(sum, total, 10n ** 13n, 'NFT stakes add up to the whole pool');
ok(await token.balanceOf(await pool.getAddress()) === total, 'pool still holds every token (none can leave)');
// sell out
for (let n = Number(await nft.totalSupply()); n < 369; n += 10) { const q = Math.min(10, 369 - n); await (await nft.connect(carol).mint(q, { value: PRICE * BigInt(q) })).wait(); }
ok(await nft.totalSupply() === 369n, 'all 369 minted');
await reverts(nft.connect(carol).mint(1, { value: PRICE }), 'SoldOut', 'no 370th NFT');
await (await nft.transferOwnership(bob.address)).wait();
ok(await nft.owner() === bob.address, 'owner handover');

// ---- staking for perks ----
{
  const K = await staking.getAddress(), sk = staking.connect(alice), day = 86400;
  await (await token.connect(treasury).transfer(alice.address, E(10_000))).wait();   // alice gets 9,900
  const bal0 = await token.balanceOf(alice.address);
  await (await token.connect(alice).approve(K, ethers.MaxUint256)).wait();
  await reverts(sk.stake(E(10), 60), 'BadLock', 'only 30/90/180-day locks');
  await reverts(sk.stake(0, 30), 'Zero', 'zero stake');
  await (await sk.stake(E(1000), 90)).wait();
  let s0 = await staking.stakes(alice.address);
  ok(s0.amount === E(990), 'stake records what arrived after the 1% burn');
  ok(await staking.weightOf(alice.address) === E(990) * 2n, '90-day lock: weight ×2');
  ok(await staking.totalStaked() === E(990) && await token.balanceOf(K) === E(990), 'contract holds exactly the stake');
  await reverts(sk.stake(E(10), 30), 'Shorter', "can't add with a shorter lock");
  await (await sk.stake(E(500), 180)).wait();
  s0 = await staking.stakes(alice.address);
  ok(s0.amount === E(990) + E(495) && s0.lockDays === 180n, 'adding more with a longer lock');
  ok(await staking.weightOf(alice.address) === (E(990) + E(495)) * 3n, '180-day lock: weight ×3');
  await reverts(sk.unstake(), 'Locked', 'no unstake before unlock');
  await warp(179 * day);
  await reverts(sk.unstake(), 'Locked', 'still locked on day 179');
  await warp(2 * day);
  const before = await token.balanceOf(alice.address);
  await (await sk.unstake({ gasLimit: 300_000 })).wait();
  ok(await token.balanceOf(alice.address) - before === (E(990) + E(495)) * 99n / 100n, 'unstake returns the stake (1% burned on the way out)');
  ok(await staking.weightOf(alice.address) === 0n && await staking.totalStaked() === 0n, 'weight and total back to zero');
  await reverts(sk.unstake(), 'Zero', 'nothing left to unstake');
  ok(!A.BrawlStaking.abi.some(x => x.type === 'function' && /owner|withdrawAll|rescue|sweep|setFee/i.test(x.name)), 'staking has no owner or admin functions');
  ok(bal0 > 0n, 'setup');
}

// ---- liquidity rewards ----
{
  const day = 86400, RT = A.BrawlLPRewards, W = await weth.getAddress();
  // bob and carol add liquidity to get LP tokens
  for (const who of [bob, carol]) {
    await (await token.connect(treasury).transfer(who.address, E(2_000_000))).wait();
    await (await token.connect(who).approve(await router.getAddress(), ethers.MaxUint256)).wait();
    await (await R.connect(who).addLiquidityETH(T, E(1_000_000), 0, 0, who.address, (await now()) + 600, { value: E(20_000), gasLimit: 600_000 })).wait();
  }
  const lpBob = await P.balanceOf(bob.address), lpCarol = await P.balanceOf(carol.address);
  ok(lpBob > 0n && lpCarol > 0n, 'players got LP tokens from PulseX-style liquidity');
  const f = new ethers.ContractFactory(RT.abi, RT.bytecode, treasury);
  const lr = await f.deploy(pair, T, treasury.address); await lr.waitForDeployment(); const LR = await lr.getAddress();
  await reverts(lr.connect(bob).stake(1n), 'NotStarted', 'no staking before the campaign starts');
  await (await token.connect(treasury).transfer(LR, E(3_000_000))).wait();
  await reverts(lr.connect(bob).start(30), 'NotStarter', 'only the treasury can start it');
  await reverts(lr.start(3), 'BadDays', 'campaign at least 7 days');
  await (await lr.start(30)).wait();
  ok(await lr.pot() === E(2_970_000), 'pot is what arrived after the burn');
  await reverts(lr.start(30), 'Started_', 'start once only');
  await warp(3 * day);                                    // nobody staking for 3 days: unassigned
  await (await P.connect(bob).approve(LR, ethers.MaxUint256)).wait();
  await (await lr.connect(bob).stake(lpBob)).wait();
  await warp(10 * day);
  await (await P.connect(carol).approve(LR, ethers.MaxUint256)).wait();
  await (await lr.connect(carol).stake(lpCarol)).wait();
  await warp(10 * day);
  const eb = await lr.earned(bob.address), ec = await lr.earned(carol.address), rate = await lr.rate();
  const shareB = Number(lpBob) / Number(lpBob + lpCarol);
  near(eb, rate * BigInt(10 * day) + BigInt(Math.round(Number(rate) * 10 * day * shareB)), rate * 40n, 'bob: all of 10 days, then his share of the next 10');
  near(ec, BigInt(Math.round(Number(rate) * 10 * day * (1 - shareB))), rate * 40n, 'carol: her share of the last 10 days');
  const before = await token.balanceOf(bob.address);
  await (await lr.connect(bob).claim({ gasLimit: 300_000 })).wait();
  const gotB = await token.balanceOf(bob.address) - before;
  near(gotB, eb * 99n / 100n, rate * 10n, 'claim pays $BRAWL (1% burned)');
  await reverts(lr.connect(bob).withdraw(lpBob + 1n), 'TooMuch', "can't withdraw more LP than staked");
  await (await lr.connect(bob).withdraw(lpBob / 2n, { gasLimit: 300_000 })).wait();
  ok(await P.balanceOf(bob.address) === lpBob / 2n, 'LP comes back whenever you like');
  await reverts(lr.sweepUnassigned(), 'NotEnded', 'no sweep before the end');
  await warp(10 * day);
  const endC = await lr.earned(carol.address);
  await warp(5 * day);
  ok(await lr.earned(carol.address) === endC, 'no rewards after the campaign ends');
  const tb = await token.balanceOf(treasury.address);
  await (await lr.connect(bob).sweepUnassigned({ gasLimit: 300_000 })).wait();
  const swept = await token.balanceOf(treasury.address) - tb;
  near(swept, rate * BigInt(3 * day) * 99n / 100n, rate * 40n, 'the 3 days nobody staked go back to the treasury');
  await (await lr.connect(carol).exit({ gasLimit: 400_000 })).wait();
  await (await lr.connect(bob).exit({ gasLimit: 400_000 })).wait();
  ok(await lr.totalStaked() === 0n && await P.balanceOf(LR) === 0n, 'everyone can exit: all LP returned');
  ok(await token.balanceOf(LR) < E(1), 'pot fully paid out or swept (only rounding dust left)');
}

// ---- buy-and-burn, fed by a real escrow payout ----
{
  const BB = A.BrawlBuyBurn, ES = A.BrawlEscrow, W = await weth.getAddress();
  const bb = await new ethers.ContractFactory(BB.abi, BB.bytecode, deployer).deploy(T, await router.getAddress(), W, treasury.address, 5000); await bb.waitForDeployment();
  const BBA = await bb.getAddress();
  // escrow whose house share goes to the buy-and-burn contract
  const price = E(25_000);
  const es = await new ethers.ContractFactory(ES.abi, ES.bytecode, deployer).deploy(deployer.address, BBA, [price, E(50_000), E(100_000)]); await es.waitForDeployment();
  const t0 = await now(), CYC = 3 * 3600, start = BigInt(Math.ceil(t0 / CYC) * CYC);
  await warp(Number(start) - t0 + 10);
  const r1 = ethers.id('pod-1'), r2 = ethers.id('pod-2');
  await (await es.connect(alice).enter(start, 1, r1, { value: price })).wait();
  await (await es.connect(bob).enter(start, 1, r2, { value: price })).wait();
  await warp(3700);
  const refs = [r1, r2].sort((x, y) => (BigInt(x) < BigInt(y) ? -1 : 1));
  const win = price * 2n * 9000n / 10000n;
  await (await es.settle(start, 1, refs, refs.map(r => (r === r1 ? win : 0n)), [])).wait();
  const credited = await es.credit(BBA);
  ok(credited === price * 2n - win, 'escrow credits the 10% house share to buy-and-burn');
  await reverts(bb.connect(bob).pullFromEscrow(await es.getAddress()), 'NotKeeper', 'only the keeper pulls');
  await (await bb.pullFromEscrow(await es.getAddress())).wait();
  ok(await provider.getBalance(BBA) === credited, 'buy-and-burn collected the escrow share');
  const supply0 = await token.totalSupply(), tr0 = await provider.getBalance(treasury.address);
  const quote = (await R.getAmountsOut(credited / 2n, [W, T]))[1];
  await reverts(bb.buyAndBurn.staticCall(quote * 2n), 'Slippage', 'minimum-burn guard');
  await reverts(bb.connect(bob).buyAndBurn(0), 'NotKeeper', 'only the keeper triggers it');
  await (await bb.buyAndBurn(quote * 98n / 100n * 99n / 100n, { gasLimit: 500_000 })).wait();
  const burnedNow = await bb.totalBurned();
  ok(burnedNow > 0n && await token.balanceOf(BBA) === 0n, 'bought $BRAWL and burned all of it');
  ok(supply0 - await token.totalSupply() >= burnedNow, 'total supply fell by at least the burn');
  ok(await provider.getBalance(treasury.address) - tr0 === credited - credited / 2n, 'the other half of the PLS went to the treasury');
  ok(await provider.getBalance(BBA) === 0n, 'nothing left behind');
  await reverts(bb.buyAndBurn(0), 'Zero', 'nothing to do when empty');
  await (await bb.setKeeper(alice.address)).wait();
  ok(await bb.keeper() === alice.address, 'keeper can be handed over');
  ok(!BB.abi.some(x => x.type === 'function' && /withdraw|sweep|rescue|setTreasury|setBps/i.test(x.name)), 'no way for anyone to take the PLS');
}

console.log(`launch tests: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
