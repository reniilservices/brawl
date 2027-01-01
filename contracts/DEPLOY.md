# Turning on paid Versus and tournaments (PLS and $BRAWL)

Paid play stays off until every step below is done. Until then Versus and tournaments run as a free preview. Practice is always free.

## What the escrow does

`BrawlEscrow.sol` holds tournament entries and Versus stakes, in PLS (tiers 1-3) or $BRAWL (tiers 4-6), and pays them out by fixed rules:

- Entries are only accepted during a tournament's 1-hour entry window.
- A player's first pod in a tier costs the tier price; each extra pod costs 10% more (2nd +10%, 3rd +20%...).
  The extra goes to the treasury.
- Of each pod's base price, 90% becomes its 3 fight stakes, one per round (7,500 PLS each in Bronze);
  10% goes to the treasury.
- Each fight's winner takes both pods' stakes (15,000 PLS in Bronze). Every fight is between two players' pods.
- A pod with no opponent (an odd number of pods: the last one entered; or one wallet holding more pods than everyone else together: its latest pods) sits out and gets back exactly what it paid, extra-pod charge included. So does any payment that never became a registered pod. Both are refunded in the same payout transaction.
- The server reports each entry's winnings. They must add up to 90% of the played pods' base price (up to 1 wei per stake may be
  left over from rounding; it goes to the treasury), and no entry can get more than 1.8x its price (3 wins), or the contract refuses the payout.
- Prizes are paid in the currency of the pot. $BRAWL burns 1% on every transfer, so a $BRAWL pot counts what
  actually arrived (99%), and each $BRAWL payout burns 1% again when claimed.
- **Versus:** a player opens an offer by paying a tier's stake; another joins by paying the same stake in the same
  currency. The server reports the winner, who gets 90% of both stakes; 10% goes to the treasury. The maker can
  cancel an unjoined offer for a full refund; a joined fight not settled within 24 hours refunds both players.
- If a tournament isn't paid out within 24 hours, every player can take their entry back.
- Nobody can withdraw a pot any other way, the owner included. Winnings are claimed from the game.

What it can't stop: the operator reports the winnings. The server works them out from the fights, but
whoever controls the operator key could share the 90% differently among that tournament's paid entries. Keep that key
safe. Whoever owns the contract can also replace the operator, so keep the owner wallet safest of all.

## 1. Prepare three wallets

| Wallet | Used for | Notes |
|---|---|---|
| Owner | Deploys the contract, can change prices/roles and pause entries | Your safest wallet (hardware wallet if possible). |
| Operator | The game server's key: settles pots | A brand-new wallet used for nothing else. Needs some PLS for gas. |
| Treasury | Receives 10% of every paid entry, plus extra-pod charges | Can be your normal project wallet. |

## 2. Deploy with Remix (no coding tools needed)

1. Open https://remix.ethereum.org and create a file `BrawlEscrow.sol`. Paste in the contract from this folder.
2. **Solidity compiler** tab: compiler `0.8.24`, enable optimization (200 runs), under Advanced set EVM version to `paris`. Compile.
3. **Deploy & run** tab: Environment `Injected Provider - MetaMask`, with MetaMask on PulseChain (chain 369) and the owner wallet selected.
4. Constructor values:
   - `operator_`: the operator wallet address
   - `treasury_`: the treasury wallet address
   - `prices`: `["25000000000000000000000","50000000000000000000000","100000000000000000000000"]` (25,000 / 50,000 / 100,000 PLS)
5. Deploy and confirm in MetaMask. Copy the contract address.
6. **$BRAWL tiers** (after the $BRAWL launch): call `setToken` with the $BRAWL token address (it can only be set once),
   then `setTierPrice` three times: tier `4` = `2000000000000000000000000` (2M), tier `5` = `4000000000000000000000000` (4M),
   tier `6` = `8000000000000000000000000` (8M). These must match `fees.brawlTiers` in `js/config.js`.
7. Recommended: verify the source on PulseScan (Contract → Verify & Publish, same compiler settings) so players can read it.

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

The $BRAWL tiers switch on by themselves once `brawlNft.token` holds the $BRAWL address. The tier prices in
`fees.tiers` and `fees.brawlTiers` must match the contract's prices. Then run `sh tools/sync-function.sh`,
redeploy the `brawl` Edge Function, and deploy the site.

## Before real money

- Get legal advice: paid-entry contests with cash-value prizes are regulated in many places.
- Consider an independent audit of the contract before pots get large. It's short and tested
  (`contracts/test`), but it hasn't been reviewed by a third party.
- Keep the operator wallet topped up with PLS for gas, or payouts will wait (and pots refund after 24 hours).
