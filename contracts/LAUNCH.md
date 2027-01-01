# $BRAWL launch guide

Everything runs on **your** Windows computer. Your private key never leaves it.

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

4. Deploys **BrawlStaking**: lock $BRAWL for 30, 90 or 180 days to earn a perk tier in the game. It pays no yield and has no owner.
5. Deploys **Brawl Fighters**: 369 NFTs at 100,000 PLS each. The sale stays closed until you open it.
6. Connects the stake pool to the token and the NFT.
7. Opens the **PulseX V2 pool** with 5,000,000 PLS and the 40% share. Your launch wallet is the first buyer, at the starting price.
8. Sends the pool's LP tokens to the dead address. This means the liquidity can never be pulled, by you or by anyone else.

### Rules built into the contracts

- **1% of every transfer is burned.** This covers buys, sells and wallet-to-wallet sends.
  - The burn has no owner and no switch: nobody can change it later.
  - On the first pool deposit the burn also applies, so the pool gets 99% of the 40%.
- **NFT stakes**: the 30% share streams into the NFTs evenly over 3 years.
  - The stream starts at the first mint.
  - Each NFT earns from the moment it is minted.
  - A stake moves with the NFT when it is sold.
  - A stake can't be withdrawn. The pool contract has no function that sends tokens out.
- **Staking for perks**: weight = amount staked × 1 (30 days), × 2 (90) or × 3 (180). Adding more keeps the longest lock and the latest unlock date. Everything comes back after the unlock date. The 1% burn applies going in and coming out. Perk tiers are set in the game (`CONFIG.staking.tiers`), not in the contract.
- **NFT sale money** goes straight to the treasury. The NFT contract never holds PLS.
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
| `BRAWL_NFT_PRICE` | `100000` (PLS) |
| `BRAWL_TEAM_LOCK_DAYS` | `365` |
| `BRAWL_NFT_PLACEHOLDER` | `https://brawlonpulse.xyz/nft/placeholder.json` |
| `BRAWL_LP_TO` | dead address (liquidity locked for good) |
| `BRAWL_RPC` | `https://rpc.pulsechain.com` |
| `BRAWL_ROUTER` | PulseX V2 router (checked on-chain) |

## After launch

- **Open the NFT sale** when you're ready. As the NFT owner, call `setSale(true, priceInWei)`, for example from the contract's Write tab on the PulseChain explorer.
- **Selling $BRAWL**: because of the 1% burn, sellers need a slippage of 2% or more on PulseX.
  - Apps that call the router directly must use the `...SupportingFeeOnTransferTokens` swap functions.
  - In local tests, one wallet's automatic gas estimate for sells came in low. If a sell fails, raise the gas limit.
- **A thin pool moves fast.** With 5M PLS in the pool, small buys move the price a lot.
- **Hand over NFT ownership** to a multisig with `transferOwnership` once the art is set.

## Extras after launch: liquidity rewards and buy-and-burn

`extras.mjs` runs these once `launched.json` exists. Every command only checks and prints unless you add `--go`. Set the key the same way as in step 3, but name it `BRAWL_KEY`.

**Liquidity rewards** (run with the *treasury* wallet's key):

```powershell
node extras.mjs lp-rewards --amount 20000000 --days 90
```

- People stake their PulseX $BRAWL/WPLS LP tokens and share the pot evenly over the campaign, in proportion to their stake.
- Nothing is minted: the pot comes from the treasury's 25%.
- LP can be taken out any time.
- Days when nobody was staking go back to the treasury after the campaign ends.
- This pays a yield, so get legal advice before running it.

**Buy-and-burn:**

```powershell
node extras.mjs buyburn --bps 5000
```

- Send PLS income here. You can also make it the escrow's treasury, with `setRoles` on the escrow.
- Each burn spends the set share (5000 = 50%) buying $BRAWL on PulseX and burns all of it. The rest goes to the treasury wallet.
- Nobody can take the PLS out any other way.
- To run a burn (as the keeper, with a 3% price guard):

  ```powershell
  node extras.mjs burn --escrow 0xEscrowAddress
  ```

- If you hand over the keeper role, the new keeper can also only burn or send to the treasury.

## Tested

`contracts/test/launch-test.mjs` passes 101 checks on a local chain with a real Uniswap V2 factory and router. PulseX uses the same code. The checks cover:
- the split
- the burn
- the pool deposit
- buys and sells
- the team lock
- the NFT sale and art
- stake sharing
- selling out at 369
- that no tokens can leave the stake pool
- staking: lock lengths, weights, adding more, early-unstake refusal, and getting everything back
- liquidity rewards: fair sharing over time, claims, withdrawals, the end of the campaign, and unassigned days returned to the treasury
- buy-and-burn: fed by a real escrow payout, with the price guard, the 50/50 split, and keeper-only triggering

The contracts have not had an independent audit. Get one before large amounts of money depend on them.
