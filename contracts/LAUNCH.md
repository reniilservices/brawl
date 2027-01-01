# $BRAWL launch guide

**Easiest way: the launch console at https://brawlonpulse.xyz/deploy.** Connect the launch wallet, fill in Settings, press *Run all remaining steps* and confirm each transaction in your wallet. It does everything below plus the game escrow, remembers where it got to if you close the page, and gives you `launched.json` at the end. Connect the treasury wallet afterwards to top up staking rewards. Rehearse with *Rehearsal amounts* first.

The command-line route below does the same from PowerShell. Either way, your private key never leaves your computer.

## What the launch does

One run of `launch.mjs --go` does all of this in order:

1. Deploys the **NFT stake pool**.
2. Deploys the **team lock**, which holds the 5% team share for 365 days. After that, anyone can press `release()` and the tokens go to the team wallet.
3. Deploys the **$BRAWL token** and mints the whole supply once:

   | Share | Goes to | Default amount (1 billion supply) |
   |---|---|---|
   | 40% | PulseX pool | 400,000,000 |
   | 30% | NFT stake pool, locked for good | 300,000,000 |
   | 25% | Treasury wallet | 250,000,000 |
   | 5% | Team lock (365 days) | 50,000,000 |

4. Deploys **BrawlStaking**: lock $BRAWL for 30, 90 or 180 days for a perk tier in the game and a share of the staking rewards the treasury adds. It has no owner.
5. Deploys **Brawl Fighters**: 369 NFTs in three price stages of 123: 500,000, 750,000 and 1,000,000 PLS.
6. Connects the stake pool to the token and the NFT.
7. Opens the **PulseX V2 pool** with 5,000,000 PLS and the 40% share. Your launch wallet is the first buyer, at the starting price.
8. Sends the pool's LP tokens to the dead address. This means the liquidity can never be pulled, by you or by anyone else.
9. Opens the **Brawl Fighters sale**, so NFTs can be minted from the first minute.

### Rules built into the contracts

- **1% of every transfer is burned.** This covers buys, sells and wallet-to-wallet sends.
  - The burn has no owner and no switch: nobody can change it later.
  - On the first pool deposit the burn also applies, so the pool gets 99% of the 40%.
- **NFT stakes**: the 30% share streams into the NFTs evenly over 3 years.
  - The stream starts at the first mint.
  - Each NFT earns from the moment it is minted.
  - A stake moves with the NFT when it is sold.
  - A stake can't be withdrawn. The pool contract has no function that sends tokens out.
- **Staking**:
  - Weight = amount staked × 1 (30 days), × 2 (90) or × 3 (180) while locked. After the unlock date it counts × 1 until the staker locks again.
  - Rewards: the treasury tops up a $BRAWL pot (`extras.mjs stake-rewards`). Each top-up streams evenly over the days you choose, shared by weight.
  - Nothing is minted: when the pot runs out, rewards stop until the next top-up. Stream time with nobody staking can be taken back by the treasury.
  - Rewards can be claimed any time; the stake comes back after the unlock date. The 1% burn applies to staking, unstaking and each claim.
  - Perk tiers are set in the game (`CONFIG.staking.tiers`), not in the contract.
- **NFT sales go into $BRAWL**, in the same transaction as each mint:
  - 50% buys $BRAWL on PulseX straight into that NFT's own stake, locked for good.
  - 25% buys $BRAWL, then goes into the $BRAWL/WPLS pool with the last 25%. The LP tokens are burned, so that liquidity is locked for good too.
  - The minter's wallet sets a minimum $BRAWL for the stake (the game quotes it, less 3%), so nobody can squeeze the buy by moving the price first.
  - Nothing goes to the treasury or the owner.
- **An NFT's stake** = its share of the 30% stream + its own bought stake. Early NFTs buy more $BRAWL per PLS, because each sale lifts the price.
- **NFT art**: tokens show a placeholder until you call `setBaseURI`. `freezeMetadata` then locks the art for good.

## Before you start

- **Get legal advice first.** NFTs that hold a growing token stake, and a token sale, can count as securities in some countries. Do this before you open the NFT sale or promote the token.
- **Use a brand-new wallet** as the launch wallet. Fund it with about 5,300,000 PLS: 5M for the pool and roughly 300k for gas.
- **Have the treasury and team wallet addresses ready.** A hardware wallet or a multisig is best for the treasury.
- **Install Node.js 20 or newer** from nodejs.org.

## Steps (PowerShell)

1. Open PowerShell in the repo's `contracts` folder and install ethers:

   ```powershell
   npm i ethers@6.13.4
   ```

2. Set the addresses. Copy these lines and put your own wallet addresses in:

   ```powershell
   $env:BRAWL_TREASURY = "0xYourTreasury"
   $env:BRAWL_TEAM     = "0xYourTeamWallet"
   ```

3. Set the launch wallet's key. Type the next line, press Enter, then paste the key at the hidden prompt:

   ```powershell
   $s = Read-Host "Launch wallet key" -AsSecureString; $env:BRAWL_DEPLOY_KEY = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))
   ```

   The key lives only in this PowerShell window. It is not saved in your history or in any file. Closing the window clears it.

4. Run the check. It reads only and sends nothing:

   ```powershell
   node launch.mjs --check
   ```

   It confirms:
   - you are on PulseChain
   - the router really is PulseX V2 (factory and WPLS checked on-chain)
   - your balance is enough

   It also prints the starting price. If any of these fail, it stops.

5. Launch:

   ```powershell
   node launch.mjs --go
   ```

   - It takes a few minutes.
   - When it finishes, it writes `contracts/launched.json` with every address. Send me that file: it holds no secrets, and I'll wire the addresses into the game.

6. Close the PowerShell window.

## Options

Set any of these before step 4 to change a default:

| Variable | Default |
|---|---|
| `BRAWL_SUPPLY` | `1000000000` |
| `BRAWL_POOL_PLS` | `5000000` |
| `BRAWL_NFT_PRICES` | `500000,750000,1000000` (PLS, stages 1-3) |
| `BRAWL_OPEN_SALE` | opens the sale right after the pool; set `no` to keep it closed |
| `BRAWL_TEAM_LOCK_DAYS` | `365` |
| `BRAWL_NFT_PLACEHOLDER` | `https://brawlonpulse.xyz/nft/placeholder.json` |
| `BRAWL_LP_TO` | dead address (liquidity locked for good) |
| `BRAWL_RPC` | `https://rpc.pulsechain.com` |
| `BRAWL_ROUTER` | PulseX V2 router (checked on-chain) |

## After launch

- **The NFT sale opens at launch** (step 9 of the run). To pause or reopen it, call `setSale(false)` or `setSale(true)` as the NFT owner, for example from the contract's Write tab on the PulseChain explorer. The prices can't change.
- **Selling $BRAWL**: because of the 1% burn, sellers need a slippage of 2% or more on PulseX.
  - Apps that call the router directly must use the `...SupportingFeeOnTransferTokens` swap functions.
  - In local tests, one wallet's automatic gas estimate for sells came in low. If a sell fails, raise the gas limit.
- **A thin pool moves fast.** With 5M PLS in the pool, small buys move the price a lot.
- **Hand over NFT ownership** to a multisig with `transferOwnership` once the art is set.

## Extras after launch: staking rewards and liquidity rewards

`extras.mjs` runs these once `launched.json` exists. Every command only checks and prints unless you add `--go`. Set the key the same way as in step 3, but name it `BRAWL_KEY`.

**Staking rewards** (run with the *treasury* wallet's key). Start small, for example 2,000,000 $BRAWL (0.2% of supply) over 30 days:

```powershell
node extras.mjs stake-rewards --amount 2000000 --days 30
```

- Run it again whenever you want to add more: what's still streaming plus the new amount spreads over the new number of days.
- Stakers see the daily stream and their share on the Stake page.
- This pays a yield funded by the treasury, so get legal advice before promoting it.

**Liquidity rewards** (run with the *treasury* wallet's key):

```powershell
node extras.mjs lp-rewards --amount 20000000 --days 90
```

- People stake their PulseX $BRAWL/WPLS LP tokens and share the pot evenly over the campaign, in proportion to their stake.
- Nothing is minted: the pot comes from the treasury's 25%.
- LP can be taken out any time.
- Days when nobody was staking go back to the treasury after the campaign ends.
- This pays a yield, so get legal advice before running it.

## Tested

`contracts/test/launch-test.mjs` passes 115 checks on a local chain with a real Uniswap V2 factory and router. PulseX uses the same code. The checks cover:
- the split
- the burn
- the pool deposit
- buys and sells
- the team lock
- the NFT sale: stage prices, the 50% buy into each NFT's stake, liquidity added and LP burned, the minimum-stake guard, nothing to the treasury, and selling out at 369; and the art
- stake sharing
- selling out at 369
- that no tokens can leave the stake pool
- staking: lock lengths, weights, rewards shared by weight, claims, top-ups, unassigned time returned, the × 1 weight after unlock, relocking, and getting everything back
- liquidity rewards: fair sharing over time, claims, withdrawals, the end of the campaign, and unassigned days returned to the treasury

The contracts have not had an independent audit. Get one before large amounts of money depend on them.

## Liquidity locker and the launch liquidity (v1.29)

By default the launch liquidity (5M PLS + 40% of $BRAWL) is locked in the **liquidity locker** (`BrawlLPRewards`) for **180 days** as a position owned by the treasury (or the wallet set as "Launch liquidity owner"), with `depositFor`. The owner claims its rewards, and can take it out from the game's Pools page: early for the same penalty as anyone (20% at the start, shrinking to 0%, shared with everyone still locked; if nobody else is locked it stays in the pool for good), or free after 180 days. Setting the lock to 0 on the deploy page (or `BRAWL_LAUNCH_LOCK_DAYS=0`) locks it for good instead, never removable. The liquidity added by Brawl Fighters sales is always burned.

Players add PLS + $BRAWL on the Pools page and lock it for 30, 90 or 180 days (weight x1, x2, x3), same penalty rules. The locker has no owner.

The treasury tops up the $BRAWL reward pot from the deploy page (section 4) or with `node extras.mjs lp-rewards --amount 2000000 --days 30 --go`. Rewards stream evenly over the chosen days; a top-up adds to what is left. Nothing is minted.
