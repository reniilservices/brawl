# $BRAWL launch kit

Everything to paste on launch day. Addresses filled in from the launch on 1 January 2027.

## Files (hosted on the site once this version is deployed)

| File | Size | Use |
|---|---|---|
| https://brawlonpulse.xyz/brand/brawl-token-512.png | 512×512, round, transparent corners | Token logo: DexScreener, Piteas, PulseScan, wallets |
| https://brawlonpulse.xyz/brand/brawl-token-256.png | 256×256 | Smaller logo where a site asks for one |
| https://brawlonpulse.xyz/brand/brawl-banner-1500x500.png | 1500×500 (3:1) | DexScreener header, X header |

## Token details

- Name: **Brawl**
- Symbol: **BRAWL**
- Chain: **PulseChain** (chain ID 369)
- Decimals: **18**
- Contract: `0x19468c535270920C87fbCc4A9D3C5fD4bF8191E7`
- PulseX pair ($BRAWL/WPLS): `0xA75027d4F0207B699776632E2Ad139355e0B3a6a`

## Links

- Website: https://brawlonpulse.xyz
- Play: https://brawlonpulse.xyz/play
- Open stats: https://brawlonpulse.xyz/stats
- X: https://x.com/BrawlonPulse

## Description

**Short (up to 160 characters, for wallets and lists)**

> The token of Brawl, the PulseChain NFT auto-battler. Every NFT you hold becomes a 3D fighter. Pay entries, stake and lock liquidity in $BRAWL.

**Long (DexScreener "About")**

> Brawl turns every PulseChain NFT in your wallet into a 3D fighter, with stats read from the chain. Fight real players in Versus and in tournaments every three hours, climb the monthly Season, and push your collection up the weekly Collection Cup. Practice is free.
>
> $BRAWL is the game's token: a fixed supply of 1,000,000,000, no minting, no owner, and 1% of every transfer burned. 40% opened the PulseX pool with 5,000,000 PLS, 30% streams to the 369 Brawl Fighters NFTs over 3 years, 25% is the treasury for rewards, and 5% is the team's, locked for 365 days.
>
> Use $BRAWL to enter Versus and tournaments, stake it for a staker badge and treasury rewards, or add it to the pool and lock for 30, 90 or 180 days. Early leavers pay up to 20%, shared with everyone still locked.
>
> $BRAWL is a game token, not an investment.

(If you launch on a launchpad instead, the split and burn paragraph changes: tell Claude and it will be rewritten.)

## DexScreener (Update Token Info / token profile)

On the pair page, choose **Update Token Info** and fill in:
- Token address: `0x19468c535270920C87fbCc4A9D3C5fD4bF8191E7` (chain PulseChain)
- Icon: brawl-token-512.png
- Header: brawl-banner-1500x500.png
- Description: the long one above
- Links: website, X (and a Telegram or Discord if you make one)

It's paid; check the price on their site. Sign up with the project's email, not a personal one.

## Piteas token list

1. Fork https://github.com/piteasio/app-tokens
2. Add the logo as `token-logo/0x19468c535270920C87fbCc4A9D3C5fD4bF8191E7.png` (use brawl-token-256.png or -512.png).
3. Add this entry at the end of the token array in `piteas-tokenlist.json` (also in `piteas-entry.json` next to this file):

```json
{
  "chainId": 369,
  "address": "0x19468c535270920C87fbCc4A9D3C5fD4bF8191E7",
  "name": "Brawl",
  "symbol": "BRAWL",
  "decimals": 18,
  "logoURI": "https://raw.githubusercontent.com/piteasio/app-tokens/main/token-logo/0x19468c535270920C87fbCc4A9D3C5fD4bF8191E7.png"
}
```

4. Open a pull request to their **dev** branch, then wait for their review.

Use the token address with the same capitals as PulseScan shows (the checksum form) in both the file name and the entry.

## PulseScan

1. Verify the contract source first (compiler 0.8.24, optimizer 200 runs, EVM paris).
2. Then look on the token's page for an option to add or update token info and logo, and use the files above.

## Safety line to pin everywhere

> The only $BRAWL contract is `0x19468c535270920C87fbCc4A9D3C5fD4bF8191E7`. Check it before you buy. We will never DM you first.
