# Verify the Brawl contracts on the PulseChain Explorer

Each `*.standard-input.json` file here rebuilds exactly the bytecode that is on PulseChain (checked with
`node tools/build-verify.mjs`: all 9 match). Verifying shows the source next to each contract, marks it
"verified", and lets anyone read its functions on the explorer.

## Settings (the same for every contract)

- Method: **Solidity (Standard JSON input)**
- Compiler: **v0.8.24+commit.e11b9ed9**
- Optimizer, EVM version: already inside each file (enabled, 200 runs, paris)
- Constructor arguments: filled in automatically by the explorer from the creation transaction
- No wallet or sign-in needed

## Steps, for each contract below

1. Open the PulseChain Explorer from https://scan.pulsechain.com ("Launch PulseChain Explorer").
2. Search the contract address, open its **Contract** tab, press **Verify & publish**.
3. Pick **Solidity (Standard JSON input)**.
4. Compiler **v0.8.24+commit.e11b9ed9**. Contract name: the name in the table (for example `BrawlNFT`).
5. Upload that contract's `.standard-input.json` file and press **Verify & publish**.

| Contract name | File | Address |
|---|---|---|
| BrawlToken | BrawlToken.standard-input.json | 0x19468c535270920C87fbCc4A9D3C5fD4bF8191E7 |
| BrawlNFT | BrawlNFT.standard-input.json | 0xdD873D3D206c021240c0B0b6544cF56a9A4E5b35 |
| BrawlStakePool | BrawlStakePool.standard-input.json | 0x2a854c968395Bafa43A0F77441FA39098911323C |
| BrawlStaking | BrawlStaking.standard-input.json | 0x2d1ea5A262e9351552E857505A4aEa3FA8bFF8a4 |
| BrawlLPRewards | BrawlLPRewards.standard-input.json | 0x3b6254770C8d5C15834cFaaC1c222dFD59A81AA8 |
| BrawlMarket | BrawlMarket.standard-input.json | 0x515A40e1A7B9036D61387E78016a0976A800e395 |
| BrawlFighterRewards | BrawlFighterRewards.standard-input.json | 0x5a4A3385DBE57c3ff2F0429588FAfeefB730f1a1 |
| TokenLock | TokenLock.standard-input.json | 0x5C47D6DCF7df015102eE673fDd2ecE2316c897Ed |
| BrawlEscrow | BrawlEscrow.standard-input.json | 0x1E9919793373c2bAcEbB6c8F975738f89e2591db |

Start with BrawlToken and BrawlNFT: those are the ones buyers and marketplaces look at first.
If the explorer asks for constructor arguments anyway, leave the box empty or tick "auto-detect".
