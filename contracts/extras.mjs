// After the launch: staking rewards and liquidity rewards. Run on YOUR computer, from the contracts folder.
// Needs contracts/launched.json from the launch. The wallet key comes from BRAWL_KEY in your terminal only.
//
//   node extras.mjs stake-rewards --amount 2000000 --days 30 [--go]
//       (use the TREASURY wallet's key: tops up the staking reward pot; run it again any time to add more)
//   node extras.mjs lp-rewards --amount 2000000 --days 30 [--go]
//       (use the TREASURY wallet's key: tops up the LP farm's reward pot; run it again any time to add more)
//
// Without --go every command only checks and prints what it would do.
import { ethers } from 'ethers';
import fs from 'fs';

const args = process.argv.slice(2), cmd = args[0], go = args.includes('--go');
const opt = (k, d) => { const i = args.indexOf('--' + k); return i > 0 ? args[i + 1] : d; };
const A = JSON.parse(fs.readFileSync(new URL('./Launch.json', import.meta.url), 'utf8'));
const L = JSON.parse(fs.readFileSync(new URL('./launched.json', import.meta.url), 'utf8'));
const key = process.env.BRAWL_KEY;
if (!key) { console.log('Set BRAWL_KEY in this terminal first (see LAUNCH.md, "After launch").'); process.exit(1); }
const provider = new ethers.JsonRpcProvider(process.env.BRAWL_RPC || 'https://rpc.pulsechain.com');
const signer = new ethers.Wallet(key, provider), me = await signer.getAddress();
if ((await provider.getNetwork()).chainId !== 369n) { console.log('Not PulseChain.'); process.exit(1); }
const token = new ethers.Contract(L.token, A.BrawlToken.abi, signer);
const fmt = x => Number(ethers.formatEther(x)).toLocaleString('en-US');
const save = (k, v) => { L[k] = v; fs.writeFileSync(new URL('./launched.json', import.meta.url), JSON.stringify(L, null, 2)); };
const deploy = async (name, ...a) => { const c = await new ethers.ContractFactory(A[name].abi, A[name].bytecode, signer).deploy(...a); await c.waitForDeployment(); return c; };

if (cmd === 'stake-rewards') {
  const amount = ethers.parseEther(opt('amount', '0')), days = Number(opt('days', '30'));
  if (amount <= 0n || days < 7 || days > 365) { console.log('Give --amount (whole $BRAWL) and --days (7 to 365).'); process.exit(1); }
  const st = new ethers.Contract(L.staking, A.BrawlStaking.abi, signer);
  const [bal, tre, fin, rate, tw] = await Promise.all([token.balanceOf(me), st.treasury(), st.finish(), st.rate(), st.totalWeight()]);
  if (tre.toLowerCase() !== me.toLowerCase()) { console.log(`Only the treasury wallet (${tre}) can add staking rewards. This key is ${me}.`); process.exit(1); }
  const now = BigInt(Math.floor(Date.now() / 1000)), left = fin > now ? (fin - now) * rate : 0n, add = amount * 99n / 100n;
  console.log(`Treasury ${me}\n$BRAWL balance ${fmt(bal)}\nStill streaming ${fmt(left)}; adding ${fmt(amount)} (about ${fmt(add)} after the burn)\nNew stream: ${fmt((left + add) / BigInt(days))} $BRAWL a day for ${days} days\nCurrent total staked weight: ${fmt(tw)}`);
  if (bal < amount) { console.log('Not enough $BRAWL in this wallet.'); process.exit(1); }
  if (!go) { console.log('Check only. Add --go to approve and add the rewards.'); process.exit(0); }
  await (await token.approve(L.staking, amount)).wait(2);
  await (await st.addRewards(amount, days)).wait(2);
  console.log('Added. Stakers start earning straight away.');
} else if (cmd === 'lp-rewards') {
  // Tops up the LP farm the launch deployed (treasury wallet). Run again any time to add more.
  const amount = ethers.parseEther(opt('amount', '0')), days = Number(opt('days', '30'));
  if (amount <= 0n || days < 7 || days > 365) { console.log('Give --amount (whole $BRAWL) and --days (7 to 365).'); process.exit(1); }
  if (!L.farm) { console.log('launched.json has no LP farm address.'); process.exit(1); }
  const farm = new ethers.Contract(L.farm, A.BrawlLPRewards.abi, signer);
  const [bal, tre, fin, rate, staked, lockedLp] = await Promise.all([token.balanceOf(me), farm.treasury(), farm.finish(), farm.rate(), farm.totalStaked(), farm.totalLocked()]);
  if (tre.toLowerCase() !== me.toLowerCase()) { console.log(`Only the treasury wallet (${tre}) can add LP rewards. This key is ${me}.`); process.exit(1); }
  const now = BigInt(Math.floor(Date.now() / 1000)), left = fin > now ? (fin - now) * rate : 0n, add = amount * 99n / 100n;
  console.log(`Treasury ${me}\n$BRAWL balance ${fmt(bal)}\nLP staked ${fmt(staked)} (locked for good: ${fmt(lockedLp)})\nStill streaming ${fmt(left)}; adding ${fmt(amount)} (about ${fmt(add)} after the burn)\nNew stream: ${fmt((left + add) / BigInt(days))} $BRAWL a day for ${days} days`);
  if (bal < amount) { console.log('Not enough $BRAWL in this wallet.'); process.exit(1); }
  if (!go) { console.log('Check only. Add --go to approve and add the rewards.'); process.exit(0); }
  await (await token.approve(L.farm, amount)).wait(2);
  await (await farm.addRewards(amount, days)).wait(2);
  console.log('Added. LP stakers start earning straight away.');
} else console.log('Commands: stake-rewards, lp-rewards (see the top of this file).');
