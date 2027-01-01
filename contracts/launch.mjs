// $BRAWL launch on PulseChain. Run on YOUR computer, never on a shared machine.
//
//   cd contracts && npm i ethers@6.13.4
//   node test/compile-launch.mjs            (makes Launch.json; needs solc: npm i solc@0.8.24)
//   set BRAWL_DEPLOY_KEY in your terminal (see LAUNCH.md), then:
//   node launch.mjs --check                 (reads only: balances, router, prices; sends nothing)
//   node launch.mjs --go                    (deploys and opens the pool)
//
// The private key is read from the BRAWL_DEPLOY_KEY environment variable only.
// Never paste it into this file, a chat, GitHub or anywhere else.
import { ethers } from 'ethers';
import fs from 'fs';
import { launch, routerInfo, SPLIT, DEAD } from './launch-lib.mjs';

const C = {
  rpc: process.env.BRAWL_RPC || 'https://rpc.pulsechain.com',
  chainId: 369n,
  // PulseX V2 router. Checked on-chain below: it must report the PulseX V2 factory and WPLS.
  router: process.env.BRAWL_ROUTER || '0x165C3410fC91EF562C50559f7d2289fEbed552d9',
  expectFactory: '0x29eA7545DEf87022BAdc76323F373EA1e707C523',
  expectWpls: '0xA1077a294dDE1B09bB078844df40758a5D0f9a27',
  supply: BigInt(process.env.BRAWL_SUPPLY || '1000000000'),          // whole tokens
  poolPls: ethers.parseEther(process.env.BRAWL_POOL_PLS || '5000000'),
  treasury: process.env.BRAWL_TREASURY,                               // required
  team: process.env.BRAWL_TEAM,                                       // required
  teamLockDays: Number(process.env.BRAWL_TEAM_LOCK_DAYS || 365),
  nftPrices: (process.env.BRAWL_NFT_PRICES || '500000,750000,1000000').split(',').map(x => ethers.parseEther(x.trim())),
  openSale: process.env.BRAWL_OPEN_SALE !== 'no',
  placeholder: process.env.BRAWL_NFT_PLACEHOLDER || 'https://brawlonpulse.xyz/nft/placeholder.json',
  lpTo: process.env.BRAWL_LP_TO || DEAD,
  lockLp: process.env.BRAWL_LOCK_LP !== 'no',
  lpRewardsTo: process.env.BRAWL_LP_REWARDS_TO || process.env.BRAWL_TREASURY,
  launchLockDays: Number(process.env.BRAWL_LAUNCH_LOCK_DAYS ?? 180),
  gasReserve: ethers.parseEther('300000')                             // PLS kept for gas
};

if (C.nftPrices.length !== 3) { console.log('BRAWL_NFT_PRICES needs three prices, for example 500000,750000,1000000.'); process.exit(1); }
const go = process.argv.includes('--go'), check = process.argv.includes('--check');
if (!go && !check) { console.log('Add --check (read only) or --go (launch).'); process.exit(1); }
const key = process.env.BRAWL_DEPLOY_KEY;
if (!key) { console.log('BRAWL_DEPLOY_KEY is not set in this terminal. See LAUNCH.md.'); process.exit(1); }
for (const k of ['treasury', 'team']) if (!C[k] || !ethers.isAddress(C[k])) { console.log(`Set BRAWL_${k.toUpperCase()} to a wallet address.`); process.exit(1); }

const provider = new ethers.JsonRpcProvider(C.rpc);
const signer = new ethers.Wallet(key, provider);
const me = await signer.getAddress();
const net = await provider.getNetwork();
if (net.chainId !== C.chainId) { console.log(`Wrong chain ${net.chainId}; expected PulseChain 369.`); process.exit(1); }

const { factory, wpls } = await routerInfo(C.router, provider);
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
if (!same(factory, C.expectFactory) || !same(wpls, C.expectWpls)) {
  console.log(`Router check FAILED. factory ${factory}, WPLS ${wpls}. Not launching.`); process.exit(1);
}
const bal = await provider.getBalance(me);
const need = C.poolPls + C.gasReserve;
const fmt = x => Number(ethers.formatEther(x)).toLocaleString('en-US');
console.log(`
Launch wallet   ${me}   balance ${fmt(bal)} PLS (needs about ${fmt(need)})
Router          ${C.router}  (PulseX V2 — checked)
Supply          ${C.supply.toLocaleString('en-US')} BRAWL, 1% burned on every transfer
Split           pool ${SPLIT.lp}% · NFT stakes ${SPLIT.nfts}% · treasury ${SPLIT.treasury}% · team ${SPLIT.team}% (locked ${C.teamLockDays} days)
Pool            ${fmt(C.poolPls)} PLS + ${(C.supply * BigInt(SPLIT.lp) / 100n).toLocaleString('en-US')} BRAWL
                starting price ≈ ${(Number(ethers.formatEther(C.poolPls)) / Number(C.supply * BigInt(SPLIT.lp) / 100n)).toPrecision(4)} PLS per BRAWL
Launch LP       ${C.lockLp ? (C.launchLockDays ? `locked ${C.launchLockDays} days for ${C.lpRewardsTo}; removable early with the penalty (20% shrinking to 0)` : `locked for good (never withdrawable); its rewards go to ${C.lpRewardsTo}`) : `to ${C.lpTo}${same(C.lpTo, DEAD) ? ' (burned: the pool can never be pulled)' : ''}`}
Treasury        ${C.treasury}
Team            ${C.team}
NFT             369 Brawl Fighters: ${C.nftPrices.map(fmt).join(' / ')} PLS (3 stages of 123), sale ${C.openSale ? 'opens right after the pool' : 'stays closed until you open it'}
                each sale: 50% buys $BRAWL into that NFT's stake, 50% goes into the pool (LP burned)
`);
if (bal < need) { console.log('Not enough PLS in the launch wallet.'); process.exit(1); }
if (check) { console.log('Check passed. Nothing was sent. Run again with --go to launch.'); process.exit(0); }

const A = JSON.parse(fs.readFileSync(new URL('./Launch.json', import.meta.url), 'utf8'));
const r = await launch({ signer, A, ...C, confirmations: 2 });
const out = {
  chainId: 369, token: await r.token.getAddress(), stakePool: await r.pool.getAddress(), teamLock: await r.lock.getAddress(),
  nft: await r.nft.getAddress(), staking: await r.staking.getAddress(), farm: await r.farm.getAddress(), pair: r.pair, teamRelease: new Date(r.release * 1000).toISOString(), lpTo: C.lpTo, treasury: C.treasury
};
fs.writeFileSync(new URL('./launched.json', import.meta.url), JSON.stringify(out, null, 2));
console.log('\nDone. Addresses saved in contracts/launched.json — send me that file (it holds no secrets).');
console.log(JSON.stringify(out, null, 2));
