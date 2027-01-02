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
const SUPPLY = 1_000_000_000n, POOL_PLS = E(5_000_000), PRICES = [E(50_000), E(75_000), E(100_000)], PRICE = PRICES[0], GM = { gasLimit: 4_000_000 };
const before = await provider.getBalance(deployer.address);
const L = await launch({ signer: deployer, A, router: await router.getAddress(), supply: SUPPLY, poolPls: POOL_PLS, treasury: treasury.address, team: team.address, teamLockDays: 365, nftPrices: PRICES, openSale: false, placeholder: 'ipfs://placeholder.json', lpTo: DEAD, launchLockDays: 0, log: () => {} });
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
const FARM = L.farm, FA = await FARM.getAddress(), lpLaunch = await FARM.totalLocked();
{ const ids = await FARM.positionsOf(treasury.address), p1 = await FARM.getPosition(1);
  ok(lpLaunch > 0n && ids.length === 1 && ids[0] === 1n && p1.forever && p1.amount === lpLaunch && p1.weight === lpLaunch && await P.balanceOf(FA) === lpLaunch, 'launch LP is position 1: locked for good, owned by the treasury, weight x1'); }
ok(await P.balanceOf(deployer.address) === 0n, 'launch wallet keeps no LP');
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
ok(await lock.token() === T && await lock.beneficiary() === team.address, 'team lock knows the token and the team wallet');
await reverts(lock.setToken(bob.address), 'TokenSet', 'the lock\'s token can only be set once');
await reverts(lock.connect(bob).setToken(bob.address), 'NotDeployer', 'only the deployer sets it');
await reverts(lock.release(), 'TooEarly', 'team lock before a year');
await warp(366 * 86400);
await (await lock.connect(carol).release()).wait();   // anyone can trigger it
ok(await token.balanceOf(team.address) === amounts.team * 99n / 100n, 'team gets its 5% after a year (1% burned)');
await reverts(lock.release(), 'Empty', 'release twice');

// ---- NFT sale: stage prices; 50% buys $BRAWL into each NFT's stake, 50% goes into the pool ----
const nA = nft.connect(alice), NA = await nft.getAddress(), PA = await pool.getAddress();
await reverts(nA.mint.staticCall(1, 0, { value: PRICE }), 'SaleClosed', 'mint before the sale opens');
await reverts(nft.connect(alice).setSale(true), 'NotOwner', 'non-owner opens the sale');
await (await nft.setSale(true)).wait();
ok(await nft.priceOf(1) === PRICES[0] && await nft.priceOf(123) === PRICES[0] && await nft.priceOf(124) === PRICES[1] && await nft.priceOf(247) === PRICES[2] && await nft.priceOf(369) === PRICES[2], 'three price stages of 123');
ok(await nft.quote(3) === PRICE * 3n, 'quote for 3');
await reverts(nA.mint.staticCall(1, 0, { value: PRICE - 1n }), 'WrongPayment', 'underpay');
await reverts(nA.mint.staticCall(11, 0, { value: PRICE * 11n }), 'BadQuantity', 'more than 10 a time');
await reverts(nA.mint.staticCall(0, 0, { value: 0 }), 'BadQuantity', 'zero');
const tr0 = await provider.getBalance(treasury.address);
const [ra0, rb0] = await P.getReserves(), pls0 = t0 ? rb0 : ra0, dead0 = await P.balanceOf(DEAD);
// the buy is protected: a minimum far above what 50% can buy fails the whole mint
await reverts(nA.mint.staticCall(3, E(100_000_000), { value: PRICE * 3n }), 'Slippage', 'minimum stake guard');
await (await nA.mint(3, 1n, { value: PRICE * 3n, ...GM })).wait();
ok(await nft.totalSupply() === 3n && await nft.ownerOf(1) === alice.address && await nft.ownerOf(3) === alice.address, 'mint 3: ids 1-3 to the buyer');
ok(await provider.getBalance(treasury.address) === tr0, 'nothing goes to the treasury');
const [ra1, rb1] = await P.getReserves(), pls1 = t0 ? rb1 : ra1;
near(pls1 - pls0, PRICE * 3n, PRICE * 3n / 50n, 'all the sale PLS went into the PulseX pool (within 2%)');
ok(await P.balanceOf(DEAD) > dead0, 'new LP tokens burned: that liquidity stays for good');
ok(await provider.getBalance(NA) < PRICE * 3n / 50n, 'NFT contract keeps at most dust (added with the next sale)');
const b1 = await pool.bought(1), b2 = await pool.bought(2), b3 = await pool.bought(3);
ok(b1 > 0n && b1 === b2 && (b3 - b1) * 1000n / b1 < 1n, 'each NFT got an equal share of the 50% buy');
ok(await pool.boughtTotal() === b1 + b2 + b3, 'bought stakes add up');
ok(await token.balanceOf(PA) === await pool.total() + await pool.boughtTotal(), 'pool holds the stream plus every bought stake');
await reverts(alice.sendTransaction({ to: NA, value: 1n }), 'NotRouter', 'the NFT contract refuses stray PLS');
ok(await nft.totalRaised() === PRICE * 3n, 'totalRaised counts the sale');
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
ok(await pool.start() > 0n && await pool.streamOf(1) * 100000n < await pool.total(), 'stream starts at the first mint, nothing piled up');
await warp(30 * 86400);
const s1 = await pool.streamOf(1), s2 = await pool.streamOf(2), s3 = await pool.streamOf(3);
ok(s1 === s2 && s2 === s3 && s1 > 0n, 'NFTs minted together earn equal stream shares');
near(s1 * 3n, await pool.streamed(), 10n ** 12n, 'the NFTs share everything streamed');
ok(await pool.stakeOf(1) === s1 + b1, 'an NFT\'s stake = its stream share + its own bought stake');
ok(await nft.ownerOf(1) === bob.address && s1 > 0n, 'stake stays with the NFT after it changes hands');
await (await nft.connect(bob).mint(2, 1n, { value: PRICE * 2n, ...GM })).wait();
ok(await pool.streamOf(4) === 0n && await pool.bought(4) > 0n, 'a new NFT starts its stream at zero, with its bought stake');
ok(await pool.bought(4) < b1, 'later buys get less $BRAWL per PLS (each sale lifts the price)');
await warp(30 * 86400);
const s4 = await pool.streamOf(4), s1b = await pool.streamOf(1);
ok(s4 > 0n && s1b - s1 > 0n && s1b > s4, 'new NFTs earn from mint, older ones keep their lead');
near(s1b - s1, s4, s4 / 100000n, 'after the 4th and 5th mint, all 5 earn the same rate');
// run to the end of the stream: everything is shared out
await warp(1095 * 86400);
const total = await pool.total();
ok(await pool.streamed() === total, 'whole 30% streamed after 3 years');
let sum = 0n; for (let i = 1n; i <= 5n; i++) sum += await pool.streamOf(i);
near(sum, total, 10n ** 13n, 'NFT stream shares add up to the whole 30%');
ok(await token.balanceOf(PA) === total + await pool.boughtTotal(), 'pool still holds every token (none can leave)');
// sell out: stages 2 and 3 cost more
const q = async n => await nft.quote(n);
for (let n = Number(await nft.totalSupply()); n < 369; n += 10) { const k = Math.min(10, 369 - n); await (await nft.connect(carol).mint(k, 1n, { value: await q(k), ...GM })).wait(); }
ok(await nft.totalSupply() === 369n, 'all 369 minted');
ok(await nft.totalRaised() === PRICES[0] * 123n + PRICES[1] * 123n + PRICES[2] * 123n, 'sell-out raised 123 × each stage price');
ok(await pool.bought(369) > 0n && await pool.bought(124) > 0n, 'every stage buys $BRAWL into its NFTs');
await reverts(nft.quote(1), 'SoldOut', 'no 370th NFT');
await (await nft.transferOwnership(bob.address)).wait();
ok(await nft.owner() === bob.address, 'owner handover');

// ---- staking: perks + treasury-funded rewards ----
{
  const K = await staking.getAddress(), day = 86400;
  const sk = w => staking.connect(w);
  for (const w of [alice, carol]) { await (await token.connect(treasury).transfer(w.address, E(100_000))).wait(); await (await token.connect(w).approve(K, ethers.MaxUint256)).wait(); }
  await reverts(sk(alice).stake(E(10), 60), 'BadLock', 'only 30/90/180-day locks');
  await reverts(sk(alice).stake(0, 30), 'Zero', 'zero stake');
  // treasury starts a small reward stream before anyone stakes
  await (await token.connect(treasury).approve(K, ethers.MaxUint256)).wait();
  await reverts(sk(alice).addRewards(E(1), 30), 'NotTreasury', 'only the treasury adds rewards');
  await reverts(sk(treasury).addRewards(E(1), 3), 'BadDays', 'reward stream at least 7 days');
  await (await sk(treasury).addRewards(E(300_000), 30, { gasLimit: 400_000 })).wait();
  const rate = await staking.rate();
  ok(rate === E(297_000) / BigInt(30 * day), 'pot (after the burn) streams evenly over 30 days');
  await warp(2 * day);                                  // nobody staked: unassigned
  await (await sk(alice).stake(E(10_000), 180, { gasLimit: 400_000 })).wait();  // 9,900 × 3
  await (await sk(carol).stake(E(10_000), 30, { gasLimit: 400_000 })).wait();   // 9,900 × 1
  ok(await staking.weightOf(alice.address) === E(9900) * 3n && await staking.totalWeight() === E(9900) * 4n, 'weights: 180 days ×3, 30 days ×1');
  await warp(10 * day);
  const ea = await staking.earned(alice.address), ec = await staking.earned(carol.address);
  near(ea, rate * BigInt(10 * day) * 3n / 4n, rate * 20n, 'alice (×3) earns 3/4 of the stream');
  near(ec, rate * BigInt(10 * day) / 4n, rate * 20n, 'carol (×1) earns 1/4');
  const b0 = await token.balanceOf(alice.address);
  await (await sk(alice).claim({ gasLimit: 300_000 })).wait();
  near(await token.balanceOf(alice.address) - b0, ea * 99n / 100n, rate * 10n, 'claim pays rewards while the stake stays locked (1% burned)');
  ok((await staking.stakes(alice.address)).amount === E(9900), 'claiming leaves the stake in place');
  // the unassigned 2 days go back to the treasury
  const t0 = await token.balanceOf(treasury.address);
  await reverts(sk(alice).reclaimUnassigned(), 'NotTreasury', 'only the treasury reclaims');
  await (await sk(treasury).reclaimUnassigned({ gasLimit: 300_000 })).wait();
  near(await token.balanceOf(treasury.address) - t0, rate * BigInt(2 * day) * 99n / 100n, rate * 20n, 'unassigned stream time returns to the treasury');
  // carol's 30-day lock ends: her weight drops to ×1 only (already ×1); alice keeps ×3. Top up mid-stream.
  const leftBefore = (await staking.finish() - BigInt(await now()) - 1n) * rate;
  await (await sk(treasury).addRewards(E(100_000), 30, { gasLimit: 400_000 })).wait();
  const rate2 = await staking.rate();
  near(rate2, (leftBefore + E(99_000)) / BigInt(30 * day), rate / 1000n + 10n, 'a top-up adds to what is left and streams it all over the next 30 days');
  await reverts(sk(carol).unstake(), 'Locked', 'no unstake before unlock');
  await warp(19 * day);
  await (await sk(carol).stake(E(10), 30, { gasLimit: 400_000 })).wait();
  ok((await staking.stakes(carol.address)).amount === E(9900) + E(9.9), 'adding with the same lock works');
  await reverts(sk(carol).unstake.staticCall(), 'Locked', 'adding more starts a fresh lock');
  await warp(31 * day);
  // alice's lock has 149 days left; carol's has ended
  await (await sk(carol).unstake({ gasLimit: 300_000 })).wait();
  ok(await staking.earned(carol.address) > 0n && await staking.weightOf(carol.address) === 0n, 'rewards stay claimable after unstaking');
  await (await sk(carol).claim({ gasLimit: 300_000 })).wait();
  ok(await staking.earned(carol.address) === 0n, 'claimed');
  // a stake past its unlock counts ×1 once poked
  await warp(170 * day);
  ok(await staking.weightOf(alice.address) === E(9900), 'after unlock alice counts ×1');
  ok(await staking.weightUsed(alice.address) === E(9900) * 3n, 'until someone pokes');
  await (await sk(bob).poke(alice.address, { gasLimit: 300_000 })).wait();
  ok(await staking.weightUsed(alice.address) === E(9900) && await staking.totalWeight() === E(9900), 'poke applies ×1 (anyone can call it)');
  await (await sk(alice).relock(90, { gasLimit: 400_000 })).wait();
  ok(await staking.weightOf(alice.address) === E(9900) * 2n && await staking.totalWeight() === E(9900) * 2n, 'relock brings the multiplier back');
  await warp(91 * day);
  const endE = await staking.earned(alice.address);
  await warp(5 * day);
  ok(await staking.earned(alice.address) === endE, 'no rewards after the stream ends, until the treasury tops up again');
  await (await sk(alice).claim({ gasLimit: 300_000 })).wait();
  const ab = await token.balanceOf(alice.address);
  await (await sk(alice).unstake({ gasLimit: 300_000 })).wait();
  ok(await token.balanceOf(alice.address) - ab === E(9900) * 99n / 100n, 'stake comes back whole (1% burned)');
  ok(await staking.totalStaked() === 0n && await staking.totalWeight() === 0n, 'totals back to zero');
  ok(await token.balanceOf(K) >= await staking.reserved() && await staking.reserved() < E(1), 'contract can pay everything it owes (only dust left)');
  ok(!A.BrawlStaking.abi.some(x => x.type === 'function' && /owner|rescue|sweep|setFee|withdrawAll/i.test(x.name)), 'no owner or admin escape hatch');
}

// ---- Liquidity locker: add with a 30/90/180-day lock (x1/x2/x3), early exit penalty shared with other lockers ----
{
  const day = 86400, G = { gasLimit: 1_500_000 }, FM = FARM, f = x => Number(ethers.formatEther(x)).toLocaleString('en-US'), lpBal = a => P.balanceOf(a), tokBal = a => token.balanceOf(a);
  const inv = async m => ok(await lpBal(FA) >= await FM.totalStaked() + await FM.bonusReserved() + await FM.orphanLp() && await lpBal(FA) - (await FM.totalStaked() + await FM.bonusReserved() + await FM.orphanLp()) < 1000n, 'LP in the locker adds up: ' + m);
  await reverts(FM.connect(treasury).withdraw.staticCall(1), 'Forever', 'the launch LP can never be withdrawn, not even by the treasury');
  await reverts(FM.connect(bob).withdraw.staticCall(1), 'NotOwner', "nobody else can touch someone's position");
  await reverts(FM.connect(treasury).relock.staticCall(1, 30), 'Forever', 'the launch LP cannot be relocked');
  ok(!A.BrawlLPRewards.abi.some(x => x.type === 'function' && /owner|rescue|sweep|unlock|setRouter|pause/i.test(x.name)), 'no owner, no admin, no way to unlock');
  for (const w of [bob, carol, alice]) { await (await token.connect(treasury).transfer(w.address, E(20_000_000))).wait(); await (await token.connect(w).approve(FA, ethers.MaxUint256)).wait(); }
  // bob adds PLS + $BRAWL straight through the locker for 180 days
  const [ra, rb] = await P.getReserves(), tIs0 = (await P.token0()).toLowerCase() === T.toLowerCase(), [rTok, rPls] = tIs0 ? [ra, rb] : [rb, ra];
  const plsIn = E(20_000), tokNeed = plsIn * rTok / rPls, tokSend = tokNeed * 103n / 100n;
  await reverts(FM.connect(bob).addLiquidity.staticCall(tokSend, 0, 0, 60, { value: plsIn }), 'BadDays', 'locks are 30, 90 or 180 days only');
  const bt0 = await tokBal(bob.address);
  await (await FM.connect(bob).addLiquidity(tokSend, 0, 0, 180, { value: plsIn, ...G })).wait();
  const b2 = await FM.getPosition(2);
  ok(b2.owner === bob.address && b2.amount > 0n && b2.weight === b2.amount * 3n && b2.lockDays === 180n && !b2.forever, 'bob added PLS + $BRAWL through the locker: position 2, 180 days, weight x3');
  const spent = bt0 - await tokBal(bob.address);
  ok(spent < tokSend && spent > tokNeed * 95n / 100n, 'unused $BRAWL came back to bob');
  ok(await tokBal(FA) === 0n, 'the locker keeps no stray $BRAWL');
  // alice: too much PLS for her $BRAWL, the rest comes back; 90 days
  const ap0 = await provider.getBalance(alice.address);
  const rc = await (await FM.connect(alice).addLiquidity(tokNeed, 0, 0, 90, { value: plsIn * 2n, ...G })).wait();
  const apSpent = ap0 - await provider.getBalance(alice.address) - rc.gasUsed * rc.gasPrice;
  ok(apSpent < plsIn * 105n / 100n && apSpent > plsIn * 90n / 100n, `unused PLS came back to alice (used ${f(apSpent)})`);
  ok(await provider.getBalance(FA) === 0n, 'the locker keeps no stray PLS');
  const a4 = await FM.getPosition(3);
  ok(a4.owner === alice.address && a4.weight === a4.amount * 2n, 'alice: position 3, 90 days, weight x2');
  // carol brings LP she got on PulseX and locks it for 30 days
  await (await token.connect(carol).approve(await router.getAddress(), ethers.MaxUint256)).wait();
  await (await R.connect(carol).addLiquidityETH(T, tokNeed, 0, 0, carol.address, (await now()) + 600, { value: plsIn, gasLimit: 600_000 })).wait();
  const lpC = await lpBal(carol.address); await (await P.connect(carol).approve(FA, ethers.MaxUint256)).wait();
  await (await FM.connect(carol).deposit(lpC, 30, G)).wait();
  const c3 = await FM.getPosition(4);
  ok(c3.owner === carol.address && c3.amount === lpC && c3.weight === lpC, 'carol locked LP she already had: position 4, 30 days, x1');
  await inv('after three lockers');
  // treasury rewards, shared by weight (launch LP included at x1)
  await (await token.connect(treasury).approve(FA, ethers.MaxUint256)).wait();
  await reverts(FM.connect(bob).addRewards.staticCall(E(1), 30), 'NotTreasury', 'only the treasury adds rewards');
  await (await FM.connect(treasury).addRewards(E(3_000_000), 30, G)).wait();
  const rate = await FM.rate(); ok(rate === E(2_970_000) / BigInt(30 * day), 'reward pot streams evenly over 30 days (after the burn)');
  await warp(10 * day);
  const tw = await FM.totalWeight(), streamed = rate * BigInt(10 * day), tol = rate * 60n;
  ok(tw === lpLaunch + b2.amount * 3n + a4.amount * 2n + lpC, 'total weight = launch x1 + bob x3 + alice x2 + carol x1');
  near(await FM.earned(2), streamed * b2.weight / tw, tol, 'bob earns by weight (x3)');
  near(await FM.earned(3), streamed * a4.weight / tw, tol, 'alice earns by weight (x2)');
  near(await FM.earned(1), streamed * lpLaunch / tw, tol, 'the locked launch LP earns for the treasury');
  // carol leaves early: 10 of 30 days done -> penalty 20% x 20/30
  const penQ = await FM.penaltyOf(4);
  near(penQ, lpC * 2000n * 20n / (30n * 10000n), lpC / 10000n, `penalty shrinks with time: ${Number(penQ * 10000n / lpC) / 100}% after 10 of 30 days`);
  const ct0 = await tokBal(carol.address);
  await (await FM.connect(carol).withdraw(4, G)).wait();
  const pen = (await FM.totalPenalties());
  near(await lpBal(carol.address), lpC - pen, 2n, 'carol got her LP back minus the penalty');
  ok(await tokBal(carol.address) > ct0, 'and her rewards so far');
  ok(await FM.bonus(1) === 0n, 'the launch LP takes no share of penalties');
  const bw = b2.weight, aw = a4.weight;
  near(await FM.bonus(2), pen * bw / (bw + aw), 10n, 'bob gets his share of the penalty by weight');
  near(await FM.bonus(3), pen * aw / (bw + aw), 10n, 'alice gets hers');
  ok(await FM.bonus(4) === 0n && (await FM.getPosition(4)).amount === 0n, "carol's position is closed and shares nothing of her own penalty");
  await inv('after an early exit');
  const bl0 = await lpBal(bob.address), bb0 = await tokBal(bob.address), eb = await FM.earned(2), bn = await FM.bonus(2);
  await (await FM.connect(bob).claim(2, G)).wait();
  near(await lpBal(bob.address) - bl0, bn, 2n, 'bob claims the penalty share as LP');
  near(await tokBal(bob.address) - bb0, eb * 99n / 100n, rate * 10n, 'and his $BRAWL rewards (1% burned)');
  ok((await FM.getPosition(2)).amount === b2.amount, 'claiming leaves the position locked');
  // alice waits out her 90 days and takes PLS + $BRAWL back with no penalty
  await warp(81 * day);
  ok(await FM.penaltyOf(3) === 0n, 'no penalty after the unlock time');
  const ap1 = await provider.getBalance(alice.address), at1 = await tokBal(alice.address), abn = await FM.bonus(3);
  const rc2 = await (await FM.connect(alice).withdrawToTokens(3, 0, 0, G)).wait();
  ok(await provider.getBalance(alice.address) + rc2.gasUsed * rc2.gasPrice - ap1 > plsIn * 9n / 10n, 'alice got her PLS back straight from the pool');
  ok(await tokBal(alice.address) > at1, 'and her $BRAWL with rewards');
  ok(await lpBal(alice.address) >= abn, 'and her penalty share as LP');
  // unlocked positions drop to x1 when poked, and can lock again
  await warp(95 * day);
  await (await FM.connect(alice).poke(2, G)).wait();
  ok((await FM.getPosition(2)).weight === b2.amount, 'anyone can drop an unlocked position to x1');
  await (await FM.connect(bob).relock(2, 90, G)).wait();
  const b2r = await FM.getPosition(2);
  ok(b2r.weight === b2.amount * 2n && b2r.lockDays === 90n, 'bob locked again for 90 days: x2');
  await reverts(FM.connect(bob).relock.staticCall(2, 30), 'Shorter', "a relock can't end sooner than the current lock");
  // nobody left in a timed lock: a penalty stays in the locker for good
  await (await FM.connect(bob).withdraw(2, G)).wait();
  ok(await FM.orphanLp() > 0n && await FM.timedWeight() === 0n, 'with nobody else in a timed lock, the penalty stays in the pool for good');
  await (await FM.connect(bob).claimAll(G)).wait();
  await (await FM.connect(alice).claimAll(G)).wait();
  await inv('after everyone leaves');
  ok(await FM.totalStaked() === lpLaunch, 'only the launch LP is left staked, for good');
  await reverts(bob.sendTransaction({ to: FA, value: 1n, gasLimit: 100000 }), null, 'the locker refuses stray PLS');
  ok(await tokBal(FA) >= await FM.reserved(), 'the locker can pay every reward it owes');
}

const f = x => Number(ethers.formatEther(x)).toLocaleString('en-US');
// ---- Second launch with the default: launch liquidity locked 180 days, removable early with the penalty ----
{
  const L2 = await launch({ signer: deployer, A, router: await router.getAddress(), supply: SUPPLY, poolPls: POOL_PLS, treasury: treasury.address, team: team.address, teamLockDays: 365, nftPrices: PRICES, openSale: false, placeholder: 'ipfs://p.json', log: () => {} });
  const F2 = L2.farm, p1 = await F2.getPosition(1), P2 = new ethers.Contract(L2.pair, ['function balanceOf(address) view returns (uint256)', 'function totalSupply() view returns (uint256)'], provider);
  ok(!p1.forever && p1.owner === treasury.address && p1.lockDays === 180n && p1.weight === p1.amount * 3n && await F2.totalLocked() === 0n, 'default launch: liquidity is a 180-day x3 position owned by the treasury');
  ok(await F2.penaltyOf(1) === p1.amount * 2000n / 10000n, 'removing it straight away would cost the full 20%');
  await reverts(F2.connect(bob).withdrawToTokens.staticCall(1, 0, 0), 'NotOwner', 'only the treasury can remove the launch liquidity');
  await (await F2.connect(treasury).relock(1, 180, { gasLimit: 500_000 })).wait();
  await warp(90 * 86400);
  const pen = await F2.penaltyOf(1);
  near(pen, p1.amount * 1000n / 10000n, p1.amount / 1000n, 'halfway through, the penalty is 10%');
  const bal0 = await provider.getBalance(treasury.address);
  const rc = await (await F2.connect(treasury).withdrawToTokens(1, 0, 0, { gasLimit: 1_500_000 })).wait();
  const got = await provider.getBalance(treasury.address) + rc.gasUsed * rc.gasPrice - bal0;
  ok(got > POOL_PLS * 85n / 100n && got < POOL_PLS * 95n / 100n, `treasury removed the launch pool early and got ${f(got)} of the 5M PLS back`);
  ok(await F2.orphanLp() === pen && await P2.balanceOf(await F2.getAddress()) === pen, 'with nobody else locked, the penalty stays in the pool for good');
}

// ---- Fighter rewards: treasury-funded $BRAWL split equally over all 369 fighters, paid to the owner at claim ----
{
  const FR = await dep(A.BrawlFighterRewards, T, await nft.getAddress(), treasury.address), FRA = await FR.getAddress(), G2 = { gasLimit: 3_000_000 };
  const tok = token.connect(treasury);
  await reverts(FR.connect(bob).addRewards.staticCall(E(1000), 30), 'NotTreasury', 'only the treasury can add fighter rewards');
  await (await tok.approve(FRA, E(36_900_000))).wait();
  await reverts(FR.connect(treasury).addRewards.staticCall(E(1000), 3), 'BadDays', 'fighter rewards need 7 to 365 days');
  await (await FR.connect(treasury).addRewards(E(36_900_000), 30, G2)).wait();
  const got = await FR.totalAdded();
  ok(got === E(36_900_000) * 99n / 100n, 'fighter rewards pot got 99% (1% burned on the way in)');
  near(await FR.dailyPerFighter(), got / 369n / 30n, E(1), 'each fighter earns 1/369 of the daily stream');
  await warp(10 * 86400);
  const e1 = await FR.earned(1), e2 = await FR.earned(2);
  near(e1, got / 369n / 3n, E(100), 'after 10 of 30 days a fighter has earned a third of its share');
  ok(e1 === e2, 'every fighter earns the same');
  await reverts(FR.connect(alice).claim.staticCall([1]), 'NotOwner', "you can't claim a fighter you don't own (bob owns #1)");
  await reverts(FR.earned(0), 'BadId', 'fighter #0 does not exist');
  await reverts(FR.earned(370), 'BadId', 'fighter #370 does not exist');
  const b0 = await token.balanceOf(bob.address);
  await (await FR.connect(bob).claim([1, 4, 5], G2)).wait();
  const paid = await token.balanceOf(bob.address) - b0;
  near(paid, e1 * 3n * 99n / 100n, E(300), 'bob claims fighters #1, #4 and #5 in one go (less the 1% burn)');
  ok(await FR.earned(1) < E(50), 'a claimed fighter starts again from zero');
  await reverts(FR.connect(bob).claim.staticCall([1]), 'Zero', 'nothing to claim twice');
  // #1 is sold: the new owner gets what it earns from then on, unclaimed rewards travel with it
  await warp(5 * 86400);
  const before1 = await FR.earned(1);
  await (await nft.connect(bob).transferFrom(bob.address, alice.address, 1)).wait();
  await reverts(FR.connect(bob).claim.staticCall([1]), 'NotOwner', 'after selling #1, bob can no longer claim it');
  const a0 = await token.balanceOf(alice.address);
  await (await FR.connect(alice).claim([1], G2)).wait();
  near(await token.balanceOf(alice.address) - a0, before1 * 99n / 100n, E(200), "#1's unclaimed rewards went to its new owner");
  // top-up mid-stream: what's left is spread over the new period
  const left = (await FR.finish() - BigInt(await now())) * await FR.rate();
  await (await tok.approve(FRA, E(1_000_000))).wait();
  await (await FR.connect(treasury).addRewards(E(1_000_000), 60, G2)).wait();
  near(await FR.rate(), (left + E(990_000) * U) / (60n * 86400n), (await FR.rate()) / 1000n, 'a top-up adds the leftover to the new 60-day stream');
  await warp(70 * 86400);
  const all = [...Array(369).keys()].map(i => i + 1), owners = await Promise.all(all.map(i => nft.ownerOf(i)));
  for (const s of S.slice(0, 6)) { const mine = all.filter((_, i) => owners[i] === s.address); for (let i = 0; i < mine.length; i += 120) { const part = mine.slice(i, i + 120); const [, tot] = await FR.earnedMany(part); if (tot > 0n) await (await FR.connect(s).claim(part, { gasLimit: 12_000_000 })).wait(); } }
  ok(await token.balanceOf(FRA) < E(1) && await token.balanceOf(FRA) >= 0n, 'after the stream ends and every fighter claims, the pot is empty (only dust left)');
  ok(await FR.totalClaimed() <= await FR.totalAdded(), 'never pays out more than was added');
  ok(await FR.dailyPerFighter() === 0n, 'stream over: no more daily rewards until the next top-up');
}
{
  // a fighter that isn't minted yet keeps earning; its share waits for the first owner
  const L3 = await launch({ signer: deployer, A, router: await router.getAddress(), supply: SUPPLY, poolPls: POOL_PLS, treasury: treasury.address, team: team.address, teamLockDays: 365, nftPrices: PRICES, openSale: false, placeholder: 'ipfs://p.json', log: () => {} });
  const T3 = await L3.token.getAddress(), FR = await dep(A.BrawlFighterRewards, T3, await L3.nft.getAddress(), treasury.address);
  await (await L3.token.connect(treasury).approve(await FR.getAddress(), E(3_690_000))).wait();
  await (await FR.connect(treasury).addRewards(E(3_690_000), 7, { gasLimit: 1_000_000 })).wait();
  await warp(86400);
  ok(await FR.earned(77) > 0n, 'an unminted fighter still earns its share');
  await reverts(FR.connect(bob).claim.staticCall([77]), 'NoToken', 'nobody can claim an unminted fighter; its share waits for its first owner');
}

// ---- Marketplace: fixed-price listings in PLS or $BRAWL, 5% to the treasury, NFT stays with the seller until sold ----
{
  const MK = await dep(A.BrawlMarket, await nft.getAddress(), T, treasury.address), MA = await MK.getAddress(), G3 = { gasLimit: 1_500_000 };
  const own = async id => nft.ownerOf(id);
  const all = [...Array(369).keys()].map(i => i + 1), owners = await Promise.all(all.map(own));
  const sellerOf = s => all.find((_, i) => owners[i] === s.address);
  const cid = sellerOf(carol), aid = sellerOf(alice);
  await reverts(MK.connect(carol).list.staticCall(cid, E(1000), 0), 'NotApproved', 'listing needs the market approved first');
  await (await nft.connect(carol).setApprovalForAll(MA, true)).wait();
  await reverts(MK.connect(bob).list.staticCall(cid, E(1000), 0), 'NotOwner', "you can't list a fighter you don't own");
  await reverts(MK.connect(carol).list.staticCall(cid, 0, 0), 'BadPrice', 'price must be above zero');
  await reverts(MK.connect(carol).list.staticCall(cid, E(1), 2), 'BadCurrency', 'only PLS (0) or $BRAWL (1)');
  await (await MK.connect(carol).list(cid, E(1000), 0)).wait();
  let [sl, pr, cu, ok_] = await MK.listingOf(cid);
  ok(sl === carol.address && pr === E(1000) && cu === 0n && ok_, 'carol lists a fighter for 1,000 PLS');
  ok(await nft.ownerOf(cid) === carol.address, 'the NFT stays in the seller\'s wallet while listed');
  await reverts(MK.connect(bob).buy.staticCall(cid, E(900), 0, { value: E(900) }), 'WrongPrice', 'buying at another price is refused');
  await reverts(MK.connect(bob).buy.staticCall(cid, E(1000), 0, { value: E(999) }), 'WrongPrice', 'sending the wrong amount of PLS is refused');
  await reverts(MK.connect(carol).buy.staticCall(cid, E(1000), 0, { value: E(1000) }), 'OwnPurchase', "a seller can't buy their own listing");
  const c0 = await provider.getBalance(carol.address), t0b = await provider.getBalance(treasury.address);
  await (await MK.connect(bob).buy(cid, E(1000), 0, { value: E(1000), ...G3 })).wait();
  ok(await nft.ownerOf(cid) === bob.address, 'bob bought it: the NFT moved to bob');
  ok(await provider.getBalance(carol.address) - c0 === E(950) && await provider.getBalance(treasury.address) - t0b === E(50), 'PLS sale: seller gets 95%, treasury 5%');
  [sl] = await MK.listingOf(cid); ok(sl === '0x0000000000000000000000000000000000000000', 'the listing is gone after the sale');
  await reverts(MK.connect(alice).buy.staticCall(cid, E(1000), 0, { value: E(1000) }), 'NotListed', "a sold fighter can't be bought twice");
  // $BRAWL listing
  await (await nft.connect(alice).approve(MA, aid)).wait();
  await (await MK.connect(alice).list(aid, E(5000), 1)).wait();
  await (await token.connect(treasury).transfer(bob.address, E(10000))).wait();
  await reverts(MK.connect(bob).buy.staticCall(aid, E(5000), 1), null, 'a $BRAWL buy needs the market approved for the price');
  await (await token.connect(bob).approve(MA, E(5000))).wait();
  const a0 = await token.balanceOf(alice.address), tr0 = await token.balanceOf(treasury.address);
  await (await MK.connect(bob).buy(aid, E(5000), 1, G3)).wait();
  ok(await nft.ownerOf(aid) === bob.address, 'bob bought a fighter with $BRAWL');
  ok(await token.balanceOf(alice.address) - a0 === E(4750) * 99n / 100n && await token.balanceOf(treasury.address) - tr0 === E(250) * 99n / 100n, '$BRAWL sale: seller 95% and treasury 5%, each less the 1% burn');
  // stale listings: moved NFT or removed approval
  const c2 = all.filter((_, i) => owners[i] === carol.address)[1], c3 = all.filter((_, i) => owners[i] === carol.address)[2];
  await (await MK.connect(carol).list(c2, E(10), 0)).wait();
  await (await MK.connect(carol).list(c3, E(20), 1)).wait();
  let act = await MK.activeListings();
  ok(act[0].map(Number).join() === [c2, c3].join() && act[2][1] === E(20) && act[3][1] === 1n, 'activeListings returns every live listing in one call');
  await (await nft.connect(carol).transferFrom(carol.address, alice.address, c2)).wait();
  [, , , ok_] = await MK.listingOf(c2); ok(!ok_, 'a listing stops working when the NFT moves to another wallet');
  await reverts(MK.connect(bob).buy.staticCall(c2, E(10), 0, { value: E(10) }), 'Stale', 'a stale listing cannot be bought');
  await (await MK.connect(bob).cancel(c2)).wait();
  ok((await MK.listingOf(c2))[0] === '0x0000000000000000000000000000000000000000', 'anyone can clear a listing that no longer works');
  await reverts(MK.connect(bob).cancel.staticCall(c3), 'NotOwner', "nobody else can cancel a working listing");
  await (await MK.connect(carol).list(c3, E(30), 0)).wait();
  ok((await MK.listingOf(c3))[1] === E(30), 'the seller can change the price by listing again');
  await (await nft.connect(carol).setApprovalForAll(MA, false)).wait();
  ok((await MK.activeListings())[0].length === 0, 'removing the approval takes the listings down');
  await (await nft.connect(carol).setApprovalForAll(MA, true)).wait();
  await (await MK.connect(carol).cancel(c3)).wait();
  ok((await MK.listingOf(c3))[0] === '0x0000000000000000000000000000000000000000', 'the seller cancels');
  ok(await MK.sales() === 2n && await MK.volumePls() === E(1000) && await MK.volumeBrawl() === E(5000), 'sales and volume counted');
  ok(await provider.getBalance(MA) === 0n && await token.balanceOf(MA) === 0n, 'the market never holds PLS or $BRAWL');
}
console.log(`launch tests: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
