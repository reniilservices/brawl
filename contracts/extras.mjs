// After the launch: liquidity rewards. Run on YOUR computer, from the contracts folder.
// Needs contracts/launched.json from the launch. The wallet key comes from BRAWL_KEY in your terminal only.
//
//   node extras.mjs lp-rewards --amount 20000000 --days 90 [--go]
//       (use the TREASURY wallet's key: it sends the $BRAWL pot and starts the campaign)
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
} else console.log('Command: lp-rewards (see the top of this file).');
