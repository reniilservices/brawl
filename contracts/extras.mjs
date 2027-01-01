// After the launch: liquidity rewards and buy-and-burn. Run on YOUR computer, from the contracts folder.
// Needs contracts/launched.json from the launch. The wallet key comes from BRAWL_KEY in your terminal only.
//
//   node extras.mjs lp-rewards --amount 20000000 --days 90 [--go]
//       (use the TREASURY wallet's key: it sends the $BRAWL pot and starts the campaign)
//   node extras.mjs buyburn --bps 5000 [--go]
//       (deploys buy-and-burn: 50% of the PLS it receives buys and burns $BRAWL, 50% goes to the treasury)
//   node extras.mjs burn [--escrow 0x...] [--go]
//       (keeper: optionally collects the escrow share, then buys and burns with a 3% price guard)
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
const ROUTER = process.env.BRAWL_ROUTER || '0x165C3410fC91EF562C50559f7d2289fEbed552d9', WPLS = '0xA1077a294dDE1B09bB078844df40758a5D0f9a27';
const token = new ethers.Contract(L.token, A.BrawlToken.abi, signer);
const fmt = x => Number(ethers.formatEther(x)).toLocaleString('en-US');
const save = (k, v) => { L[k] = v; fs.writeFileSync(new URL('./launched.json', import.meta.url), JSON.stringify(L, null, 2)); };
const deploy = async (name, ...a) => { const c = await new ethers.ContractFactory(A[name].abi, A[name].bytecode, signer).deploy(...a); await c.waitForDeployment(); return c; };

if (cmd === 'lp-rewards') {
  const amount = ethers.parseEther(opt('amount', '0')), days = Number(opt('days', '90'));
  if (amount <= 0n || days < 7 || days > 730) { console.log('Give --amount (whole $BRAWL) and --days (7 to 730).'); process.exit(1); }
  const bal = await token.balanceOf(me);
  console.log(`Wallet ${me}\n$BRAWL balance ${fmt(bal)}\nPot ${fmt(amount)} (about ${fmt(amount * 99n / 100n)} arrives after the 1% burn) over ${days} days\nLP token: ${L.pair}`);
  if (bal < amount) { console.log('Not enough $BRAWL in this wallet.'); process.exit(1); }
  if (!go) { console.log('Check only. Add --go to deploy, fund and start.'); process.exit(0); }
  const lr = await deploy('BrawlLPRewards', L.pair, L.token, me); const at = await lr.getAddress();
  console.log('LP rewards contract:', at);
  await (await token.transfer(at, amount)).wait(2);
  await (await lr.start(days)).wait(2);
  save('lpRewards', at); console.log('Started. Saved in launched.json.');
} else if (cmd === 'buyburn') {
  const bps = Number(opt('bps', '5000'));
  if (!(bps > 0 && bps <= 10000)) { console.log('--bps is 1 to 10000 (5000 = half burned).'); process.exit(1); }
  const treasury = opt('treasury', L.treasury);
  if (!ethers.isAddress(treasury || '')) { console.log('Give --treasury 0x... (the wallet that gets the rest).'); process.exit(1); }
  console.log(`Buy-and-burn: ${bps / 100}% of PLS received buys and burns $BRAWL, the rest goes to ${treasury}. Keeper: ${me}`);
  if (!go) { console.log('Check only. Add --go to deploy.'); process.exit(0); }
  const bb = await deploy('BrawlBuyBurn', L.token, ROUTER, WPLS, treasury, bps);
  save('buyBurn', await bb.getAddress()); console.log('Buy-and-burn contract:', await bb.getAddress(), '(saved in launched.json)');
} else if (cmd === 'burn') {
  if (!L.buyBurn) { console.log('Deploy buy-and-burn first.'); process.exit(1); }
  const bb = new ethers.Contract(L.buyBurn, A.BrawlBuyBurn.abi, signer), escrow = opt('escrow', '');
  const router = new ethers.Contract(ROUTER, ['function getAmountsOut(uint,address[]) view returns (uint[])'], provider);
  if (escrow) { const es = new ethers.Contract(escrow, A.BrawlEscrow.abi, provider); console.log('Escrow credit waiting:', fmt(await es.credit(L.buyBurn)), 'PLS'); if (go) await (await bb.pullFromEscrow(escrow)).wait(2); }
  const pls = await provider.getBalance(L.buyBurn), spend = pls * BigInt(await bb.burnBps()) / 10000n;
  if (!spend) { console.log('No PLS to use yet.'); process.exit(0); }
  const quote = (await router.getAmountsOut(spend, [WPLS, L.token]))[1], min = quote * 97n / 100n * 99n / 100n;
  console.log(`Will spend ${fmt(spend)} PLS, expect about ${fmt(quote)} $BRAWL, refuse below ${fmt(min)}.`);
  if (!go) { console.log('Check only. Add --go to buy and burn.'); process.exit(0); }
  await (await bb.buyAndBurn(min)).wait(2);
  console.log('Burned. Total burned by this contract:', fmt(await bb.totalBurned()), '$BRAWL');
} else console.log('Commands: lp-rewards, buyburn, burn (see the top of this file).');
