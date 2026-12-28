# Turning on paid PLS tournaments

Paid tiers stay off until every step below is done. Until then the game is free to play.

## What the escrow does

`BrawlEscrow.sol` holds each tournament's PLS and pays it out by fixed rules:

- Entries are only accepted during a tournament's 1-hour entry window.
- A player's first pod in a tier costs the tier price; each extra pod costs 10% more (2nd +10%, 3rd +20%...).
  The extra goes to the treasury.
- Of each pod's base price, 85% becomes its 3 fight stakes, one per round (about 7,083 PLS each in Bronze);
  10% goes to the treasury and 5% to the $BRAWL launch pool.
- Each fight's winner takes both pods' stakes (about 14,167 PLS in Bronze). Every fight is between two players' pods.
- A pod with no opponent (an odd number of pods: the last one entered; or one wallet holding more pods than everyone else together: its latest pods) sits out and gets back exactly what it paid, extra-pod charge included. So does any payment that never became a registered pod. Both are refunded in the same payout transaction.
- The server reports each entry's winnings. They must add up to 85% of the base entries (85% doesn't always
  split into whole wei, so up to 1 wei per stake may be left over; it goes to the treasury), and no entry can
  get more than 1.7x its price (3 wins), or the contract refuses the payout.
- Prizes are PLS only. Paying prizes in $BRAWL or other PulseChain tokens (such as PCOCK) later needs a new
  version of this contract, or a separate rewards contract.
- If a tournament isn't paid out within 24 hours, every player can take their entry back.
- Nobody can withdraw a pot any other way, the owner included. Winnings are claimed from the game.

What it can't stop: the operator reports the winnings. The server works them out from the fights, but
whoever controls the operator key could share the 85% differently among that tournament's paid entries. Keep that key
safe. Whoever owns the contract can also replace the operator, so keep the owner wallet safest of all.

## 1. Prepare four wallets

| Wallet | Used for | Notes |
|---|---|---|
| Owner | Deploys the contract, can change prices/roles and pause entries | Your safest wallet (hardware wallet if possible). |
| Operator | The game server's key: settles pots | A brand-new wallet used for nothing else. Needs some PLS for gas. |
| Treasury | Receives 10% of every paid entry, plus extra-pod charges | Can be your normal project wallet. |
| $BRAWL launch pool | Receives 5% of every paid entry | A separate wallet, so the pool is publicly visible. |

## 2. Deploy with Remix (no coding tools needed)

1. Open https://remix.ethereum.org and create a file `BrawlEscrow.sol`. Paste in the contract from this folder.
2. **Solidity compiler** tab: compiler `0.8.24`, enable optimization (200 runs), under Advanced set EVM version to `paris`. Compile.
3. **Deploy & run** tab: Environment `Injected Provider - MetaMask`, with MetaMask on PulseChain (chain 369) and the owner wallet selected.
4. Constructor values:
   - `operator_`: the operator wallet address
   - `treasury_`: the treasury wallet address
   - `launchPool_`: the $BRAWL launch pool wallet address
   - `prices`: `["25000000000000000000000","50000000000000000000000","100000000000000000000000"]` (25,000 / 50,000 / 100,000 PLS)
5. Deploy and confirm in MetaMask. Copy the contract address.
6. Recommended: verify the source on PulseScan (Contract → Verify & Publish, same compiler settings) so players can read it.

**Rehearse first.** Deploy a first copy with tiny prices, for example `["1000000000000000000","2000000000000000000","3000000000000000000"]`
(1 / 2 / 3 PLS), set the same prices in `js/config.js`, and play one paid tournament end to end. Then deploy the real one.

## 3. Give the server its operator key

In Supabase: your project → Edge Functions → **Secrets** → add `ESCROW_OPERATOR_KEY` with the operator wallet's private key.
Type it in yourself; never paste it into a chat, a file or GitHub.

## 4. Switch the game on

In `js/config.js`:

```js
escrow: { address: '0xYourContractAddress', chainId: 369, rpc: 'https://rpc.pulsechain.com' },
...
paidLive: true
```

The tier prices in `fees.tiers` must match the contract's prices. Then run `sh tools/sync-function.sh`,
redeploy the `brawl` Edge Function, and deploy the site.

## Before real money

- Get legal advice: paid-entry contests with cash-value prizes are regulated in many places.
- Consider an independent audit of the contract before pots get large. It's short and tested
  (`contracts/test`), but it hasn't been reviewed by a third party.
- Keep the operator wallet topped up with PLS for gas, or payouts will wait (and pots refund after 24 hours).
