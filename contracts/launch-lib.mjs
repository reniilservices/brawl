// The $BRAWL launch, step by step. Used by launch.mjs (PulseChain) and by test/launch-test.mjs
// (a local chain with a real Uniswap V2 pool, the design PulseX copies).
import { ethers } from 'ethers';

export const SPLIT = { lp: 40, nfts: 30, treasury: 25, team: 5 };   // percent of the supply
export const DEAD = '0x000000000000000000000000000000000000dEaD';
const ROUTER_ABI = [
  'function factory() view returns (address)',
  'function WPLS() view returns (address)',
  'function WETH() view returns (address)',
  'function addLiquidityETH(address token,uint amountTokenDesired,uint amountTokenMin,uint amountETHMin,address to,uint deadline) payable returns (uint amountToken,uint amountETH,uint liquidity)'
];
const FACTORY_ABI = ['function getPair(address,address) view returns (address)'];

export async function routerInfo(router, runner) {
  const r = new ethers.Contract(router, ROUTER_ABI, runner);
  const factory = await r.factory();
  let wpls; try { wpls = await r.WPLS(); } catch { wpls = await r.WETH(); }
  return { factory, wpls };
}

/**
 * Deploys everything and opens the PulseX pool.
 * @param o.signer        the launch wallet (pays gas, provides the PLS for the pool)
 * @param o.A             compiled contracts (Launch.json)
 * @param o.router        PulseX router address
 * @param o.supply        total $BRAWL supply in whole tokens (e.g. 1_000_000_000n)
 * @param o.poolPls       PLS for the pool in wei
 * @param o.treasury      treasury wallet (gets 25% of $BRAWL and all NFT sales)
 * @param o.team          team wallet (gets 5% after the lock)
 * @param o.teamLockDays  days the team share stays locked
 * @param o.nftPrices     NFT prices in PLS wei for stages 1-3 (123 NFTs each)
 * @param o.openSale      open the NFT sale right after the pool opens (default true)
 * @param o.placeholder   tokenURI shown until the NFT art is out
 * @param o.lockLp        stake the launch LP in the farm, locked for good (default true); false burns it
 * @param o.lpRewardsTo   who owns the launch LP position and its rewards (default the treasury)
 * @param o.launchLockDays launch LP lock: 30, 90 or 180 days (default 180, removable early with the penalty), or 0 = locked for good
 * @param o.lpTo          with lockLp false: who gets the LP tokens (default DEAD = burned)
 */
export async function launch(o) {
  const log = o.log || console.log, wait = async tx => (await tx).wait(o.confirmations || 1);
  const me = await o.signer.getAddress();
  const unit = 10n ** 18n, supply = o.supply * unit;
  const part = p => supply * BigInt(p) / 100n;
  const amounts = { lp: part(SPLIT.lp), nfts: part(SPLIT.nfts), treasury: part(SPLIT.treasury) };
  amounts.team = supply - amounts.lp - amounts.nfts - amounts.treasury;
  const deploy = async (name, ...args) => {
    const f = new ethers.ContractFactory(o.A[name].abi, o.A[name].bytecode, o.signer);
    const c = await f.deploy(...args); await c.waitForDeployment();
    log(`  ${name}: ${await c.getAddress()}`); return c;
  };

  log('1. Stake pool for the Brawl NFTs');
  const pool = await deploy('BrawlStakePool');
  log('2. Team lock');
  const chainNow = Number((await o.signer.provider.getBlock("latest")).timestamp);
  const release = Math.max(chainNow, Math.floor(Date.now() / 1000)) + o.teamLockDays * 86400;
  const lock = await deploy('TokenLock', o.team, release);
  log('3. $BRAWL token, supply split at creation');
  const token = await deploy('BrawlToken', [me, await pool.getAddress(), o.treasury, await lock.getAddress()], [amounts.lp, amounts.nfts, amounts.treasury, amounts.team]);
  await wait(lock.setToken(await token.getAddress()));
  log('3b. Staking: perks plus treasury-funded rewards (no owner)');
  const staking = await deploy('BrawlStaking', await token.getAddress(), o.treasury);
  log('4. Brawl Fighters NFT (stage prices; every sale buys $BRAWL and adds liquidity)');
  const { wpls: wplsAddr } = await routerInfo(o.router, o.signer);
  const nft = await deploy('BrawlNFT', await pool.getAddress(), await token.getAddress(), o.router, wplsAddr, o.nftPrices, o.placeholder);
  log('5. Start the NFT stake stream');
  await wait(pool.startStream(await token.getAddress(), await nft.getAddress()));
  log('6. Open the PulseX pool');
  const router = new ethers.Contract(o.router, ROUTER_ABI, o.signer);
  await wait(token.approve(o.router, amounts.lp));
  const deadline = Math.max(Number((await o.signer.provider.getBlock("latest")).timestamp), Math.floor(Date.now() / 1000)) + 1800;
  // The launch liquidity is staked in the LP farm, locked for good (it can never be withdrawn), so it
  // earns farm rewards for `lpRewardsTo` (the treasury unless set). With lockLp false it is burned instead.
  const lockLp = o.lockLp !== false;
  await wait(router.addLiquidityETH(await token.getAddress(), amounts.lp, amounts.lp * 98n / 100n, o.poolPls, lockLp ? me : (o.lpTo || DEAD), deadline, { value: o.poolPls }));
  const { factory, wpls } = await routerInfo(o.router, o.signer);
  const pair = await new ethers.Contract(factory, FACTORY_ABI, o.signer).getPair(await token.getAddress(), wpls);
  log(`  pool: ${pair}`);
  log('6b. LP farm (treasury-funded rewards for LP stakers)');
  const farm = await deploy('BrawlLPRewards', pair, await token.getAddress(), o.treasury, o.router);
  if (lockLp) {
    const lpTok = new ethers.Contract(pair, ['function balanceOf(address) view returns (uint256)', 'function approve(address,uint256) returns (bool)'], o.signer);
    const bal = await lpTok.balanceOf(me);
    await wait(lpTok.approve(await farm.getAddress(), bal));
    const owner = o.lpRewardsTo || o.treasury, days = Number(o.launchLockDays ?? 180);
    if (days === 0) { await wait(farm.lockForever(bal, owner)); log(`  launch LP locked for good; its rewards go to ${owner}`); }
    else { await wait(farm.depositFor(bal, days, owner)); log(`  launch LP locked ${days} days for ${owner} (early removal costs the penalty)`); }
  }
  if (o.openSale !== false) { log('7. Open the Brawl Fighters sale'); await wait(nft.setSale(true)); }
  return { token, pool, lock, nft, staking, farm, pair, amounts, release };
}
