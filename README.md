# Brawl — v1.7.0

Live at https://brawlonpulse.xyz (game: https://brawlonpulse.xyz/play).

Styled in PulseChain colours: near-black base with the neon cyan → blue → purple → magenta → pink gradient from the PulseChain logo. Colours live in `css/brawl.css` (top of the file).

A 3v3 auto-battler where PulseChain NFTs become fighters. Plain HTML, CSS and JavaScript modules: no build step.

## Run it

Upload the whole folder to any static host (Cloudflare Pages or a Worker, Netlify, Vercel, GitHub Pages). Open `index.html` through a web address, not by double-clicking it: browsers block JavaScript modules on `file://` pages.

To test on your own computer: in this folder run `python -m http.server 8000`, then open http://localhost:8000.

## Game rules in this version

- **$BRAWL is the only currency.** No in-game coins. Until the token is connected, players get a clearly marked *test* balance of 1,000 $BRAWL.
- **Every fight needs a PulseChain NFT.** Teams are 1–3 registered NFTs; opponents are matched to your team's power and size.
- **Practice:** free, no stakes, XP only. It pays out no $BRAWL, so no tokens are created from nothing.
- **Tournaments every 3 hours** (00:00, 03:00 … 21:00 UTC, 8 a day):
  - Hour 1: entries open. Enter as many times as you like, but each NFT can be in only one entry per tournament.
  - Hour 2: play. Each entered pod is matched with 3 other players' pods of similar power (a group of 4); round 1 at the start of the hour, round 2 at +20 min, round 3 at +40 min, a different opponent pod each round. Each round's result can be watched once it unlocks.
  - Hour 3: cooldown. Final standings shown, prizes paid.
  - **Pods:** a pod is exactly 3 of your NFTs, built in the Tourneys tab. An NFT can be in one pod only, so 10 NFTs make up to 3 pods. You enter each pod yourself. Every pod that fits a group of 4 is matched; leftovers are refunded.
  - 100 $BRAWL entry per pod. Each group's 400 pot pays 180 / 100 / 50 / 30 by final place (3 points a win, 1 a loss); 10% (40) goes to the treasury.
- **Training:** 50 $BRAWL, paid to the treasury.
- **Collection Cup:** every win counts for the fighter's collection. The weekly prize is funded by the treasury.
- **Demo NFTs:** where a wallet can't be read (inside Claude, or no wallet installed), players can try the game with marked demo NFTs. They must never earn real $BRAWL.
- Stats lock at registration: base stats, class and skill come from the NFT's DNA. Levels up to 10, +2% per level.
- **Brawl Power v2** adds one bonus (capped at 30%) that lifts every stat. No recent sales are needed, so abandoned collections aren't punished:
  - Rarity, up to 15%: OpenRarity score (information content of the whole trait set, missing traits and trait count included, divided by the collection average) from a sample of up to 500 NFTs. Bonus = 15 × percentile².
  - Genesis, up to 5%: token numbers in the first 10% of supply, more for earlier.
  - Veteran, up to 5%: days since this NFT was minted (full at 2 years).
  - OG, up to 5%: collection launched in 2023 (5), 2024 (3), 2025 (1).
  - Scarcity, up to 5%: supply ≤500 (5), ≤1,000 (4), ≤2,500 (3), ≤5,000 (2), ≤10,000 (1).
  - Community, up to 5%: unique holders on a log scale (500 holders = full), minus 2 or 4 if one wallet holds over 25% or 50% of the NFTs held by wallets (contracts skipped).
  - "Refresh power data" on the Roster updates collection numbers. Fighters from older versions switch to Power v2 by themselves after a scan.
- Buyers this week (real sales only) is still shown in the Cup as a revival signal, but no longer changes stats.
- **Collection Cup buy links:** open a collection to see its NFTs ranked by Cup points: 10 per win plus power ÷ 10. Real PulseChain NFTs link straight to the NFT on Mintra (`app.mintra.ai/nft/{contract}/{id}`), to the collection, and to the NFT's PulseScan page. Marketplaces are listed in `CONFIG.markets`: add one there once its link format is confirmed. NFTonPulse.io is left out because its domain now redirects to an unrelated website.
- Battles are deterministic: the same seed and teams always give the same fight, so a server can replay and verify results.

## Entry fees, buyback and burn (old $BRAWL design, replaced: see "Paid PLS tournaments" below)

- Tournament tiers: **Bronze 25,000 PLS, Silver 50,000 PLS, Gold 100,000 PLS** (`CONFIG.fees.tiers`). Pods are matched within their tier.
- Pay in **PLS** or in **$BRAWL at 10% off**.
- **$BRAWL price at entry.** Before launch the game uses `testPlsPerBrawl` (a test price). After launch, set `CONFIG.fees.brawl.token` and `.pair` (the PulseX $BRAWL/WPLS pair). The Tourneys and Versus screens then read the live price from the pool's reserves (every 30 s, plus a Refresh button) and show it with the pool's liquidity. When you tap Enter the price is read again: if it moved more than 2% since it was shown, or the pool holds under 1,000,000 PLS, the entry stops and asks you to check. The price used is locked into the entry, so prizes and the burn are worked out at that price.
- A pool price can be pushed for a moment by a big trade. For real money the escrow contract should use a time-averaged price, with the same 2% check.
- Prizes are always paid in $BRAWL. PLS entries are swapped to $BRAWL (buyback). Every pot is split **75% prizes / 10% burned / 15% treasury**. In a group of 4 the prize part pays 1st 50%, 2nd 28%, 3rd 14%, 4th 8%. The treasury covers the $BRAWL discount.
- Versus stakes use the same tiers (or Free): the winner takes 75% of the two stakes, 10% is burned, 15% goes to the treasury.
- The Tourneys and Versus screens show a Buyback & burn tracker (PLS used, $BRAWL bought, $BRAWL burned, treasury).
- In this MVP all balances are test balances (1,000 $BRAWL and 1,000,000 PLS). For real money: an escrow contract takes entries, batches PLS buybacks on PulseX once per tournament with a slippage limit, sends the burn share to the dead address and pays prizes from signed results. Get legal advice before taking real entries.

## Versus (1v1, 2v2, 3v3)

- From Fight → Versus: pick a size and a stake (Free, Bronze, Silver or Gold; `CONFIG.versus`), choose that many NFTs and post an entry. The fight starts as soon as a rival matches it. You can cancel while waiting (stake refunded).
- Or take one of the open entries from other players: it uses the NFTs you picked (same number as the entry).
- The winner takes 75% of both stakes (10% burned, 15% treasury). Free fights earn XP. Wins count for the Collection Cup.
- Until online play launches, rivals and open entries are computer-run, and a posted entry is matched after 8–30 seconds.

## Site layout

- `/` (`index.html`, `css/landing.css`, `js/landing.js`): landing page with Play links. Its banner is built from the same live showcase NFTs as the game's banner.
- `/play` (`play.html`): the game. Netlify serves `/play` from `play.html` (see `netlify.toml`); the installed app opens straight into the game.

## Online play (Supabase)

Signed-in players play **real players**: Versus entries are posted and taken by real people, tournaments group real pods every 3 hours, and every fight runs on the Brawl server (`supabase/functions/brawl/`) with the same seeded battle code as the game, so results can't be faked. Levels and XP are set by the server only; practice fights are just for fun. Players who don't sign in keep playing computer rivals on their device.

## Online save (Supabase)

After connecting, players are asked to sign a free message (Sign-In with Ethereum: no gas, nothing moves). Their fighters, levels, XP and pods then save online and follow them to any device; tournament pages show live counts of real pods entered; and the Collection Cup has a live leaderboard of wins from all players. If they skip the signature, everything still works on that device only. Setup and table details: `supabase/README.md`.

## Connecting wallets (phones and desktop)

Connect wallet opens Brawl's own wallet picker. It lists **every browser wallet installed** (EIP-6963: MetaMask, Rabby, ZKX, Internet Money and others), so one extension can't hide the rest. On a phone with no wallet in the browser it offers links that open Brawl inside MetaMask, Trust Wallet or Coinbase Wallet, plus a copy-link button for other wallet browsers.

With a Project ID, the picker also offers **WalletConnect**: Brawl uses **Reown AppKit** so players can connect a phone wallet from any browser, without opening Brawl inside a wallet app. On desktop the same window also lists browser-extension wallets and shows a QR code to scan with a phone wallet. Brawl only reads the wallet address; it never asks to sign or move anything.

Set it up once (free):
1. Go to **dashboard.reown.com**, sign up and create a project (type: AppKit / WalletConnect).
2. Copy its **Project ID**.
3. In the project's settings, add your site's domain to **allowed domains**, e.g. `summer-morning-907f.reniilservices.workers.dev` (and your own domain later).
4. Paste the ID into `js/config.js`: `walletConnectProjectId: 'your-id'`, then upload.

The header shows **Connect wallet** when no wallet is connected. Once connected, tap the address for a menu: copy address, view on PulseScan, rescan NFTs, or **Disconnect**. Disconnecting puts that wallet's fighters, team and pods aside on this device; connecting the same wallet again brings them back with their levels.

Without a Project ID, Connect wallet uses a browser wallet only, and phones show a message to paste an address instead.

The wallet code is pre-built into `js/vendor/` (AppKit 1.8 + ethers adapter, bundled with esbuild). It only downloads when someone taps Connect wallet. To rebuild: `npm i @reown/appkit@1 @reown/appkit-adapter-ethers@1 ethers@6 esbuild`, then bundle `walletkit` with `--splitting --format=esm`.

## Battle race

Battles play as a crash-style line race (`js/race.js`). Each team's line climbs from 1.00× to 2.00× as it drains the rival team's total HP; 2.00× means the rival is wiped out. The first to 2.00× wins, the loser's line crashes, and the screen shows YOU WIN or CRASHED. The NFT cards with HP bars sit above (rival) and below (you), with the action called out on the chart. 1×, 3× and Skip still work.

## Desktop and phones

- **Desktop (900px and wider):** the menu sits across the top (it stays visible as you scroll), wider content, two-column lists, a bigger battle chart.
- **Phones:** respects notches and home bars. Brawl is an installable web app (`manifest.webmanifest`, `sw.js`, `icons/`):
  - Android and desktop Chrome/Edge: an "Install app" button appears in the header.
  - iPhone/iPad: Safari → Share → Add to Home Screen (the home screen shows this hint once).
  - Installed, it opens full screen with its own icon, and the game screens open offline (wallet reads still need a connection).
  - The service worker always fetches game files fresh when online, so new uploads show up straight away. Installing needs HTTPS, which your Cloudflare Worker already has.

## Home banner

The home banner is built from the player's own NFT pictures: a tilted wall of their NFT cards behind, and two of them (team first, then strongest) facing off in front of a VS burst. NFTs from `CONFIG.heroHideCollections` (Real Chats, HexToysSingleNFT, Pulse Ape Yacht Club) start hidden; any NFT can be shown or hidden from its fighter page. Before a wallet is connected, the banner shows real NFTs read live from `CONFIG.heroShowcase` (PulsePunks, starting with #1307, facing HeartHeads; trait-layer NFTs are skipped; add contracts or token numbers to change it), or this device's last wallet if it was disconnected. The drawn poster (`posterSVG()` in `js/body.js`) only shows if none of those load.

## NFT images

**Lost art.** Some collections' pictures are no longer hosted anywhere (for example Pulse Ape Yacht Club: Mintra also shows a blank). Those NFTs get a "Lost art" portrait drawn from their DNA and trait colours. Each image address gets 10 seconds (`CONFIG.imageTimeoutMs`); a gateway that fails for an IPFS folder is skipped for every other NFT in that folder for 24 hours.


Many old NFTs have broken image links. The game handles this in order:

- **PulseScan errors:** wallet reads retry up to 4 times, and if PulseScan fails partway the NFTs already found are kept (the player is told to rescan later).
0. **Every NFT's metadata is also read from its own contract**, and the contract's image is tried first. This matters for NFTs with no metadata on PulseScan (e.g. PulsePunks, which store their picture on-chain as an SVG): the game reads `tokenURI` straight from the NFT contract (through the connected wallet, or the public PulseChain RPC) and decodes it, getting the real name, traits and image.
1. **IPFS images** are tried through several public gateways (`CONFIG.ipfsGateways`), even when the NFT points at a dead or private gateway. Order matters: Pinata and Filebase first, because (checked Dec 2026) ipfs.io and dweb.link answer images embedded on other sites with a Cloudflare bot challenge, which browsers block (`ERR_BLOCKED_BY_RESPONSE.NotSameOrigin`). If images break again, test a gateway and reorder this list.
2. **The NFT's own image link** is tried next.
3. **The image proxy** (optional, below) is tried for servers that block other sites (`ERR_BLOCKED_BY_RESPONSE.NotSameOrigin`).
4. If everything fails, the fighter gets a drawn portrait, so it can still play.

After updating, press **Rescan wallet** on the Roster screen to refresh image links for NFTs you already registered (their stats don't change).

### Optional image proxy (fixes "NotSameOrigin" images)

1. Cloudflare dashboard → Workers & Pages → Create → Worker → name it e.g. `brawl-img` → Deploy.
2. Edit code → replace everything with `worker/image-proxy.js` → Deploy.
3. In `js/config.js` set `imageProxy: 'https://brawl-img.YOURNAME.workers.dev/?url='` and re-upload the game.
4. Optional: in the Worker, set `ALLOWED_ORIGIN` to your game's address.

The free Workers plan covers a lot of image requests a day; the Worker caches each image for a day.

## Files

| File | What it does |
|---|---|
| `js/config.js` | Every number to tune: rewards, costs, levels, API addresses |
| `js/body.js` | Home-screen brawl poster |
| `js/race.js` | Crash-style battle race chart |
| `js/cloud.js`, `supabase/` | Online save (Supabase) |
| `js/wallet.js`, `js/vendor/` | Wallet adapter (Reown AppKit / WalletConnect) |
| `sw.js`, `manifest.webmanifest`, `icons/` | Installable app and offline start |
| `js/stats.js` | Brawl Power v2 (OpenRarity and on-chain bonuses), classes, skills, Cup points |
| `js/battle.js` | Battle engine (seeded) |
| `js/tourney.js` | 3-hour tournament schedule, pod matching into groups of 4, round results |
| `js/chain.js` | Wallet connect and PulseScan reads |
| `js/bots.js` | Demo NFTs, computer-run opponents, Cup rivals |
| `js/store.js` | Saves progress in the browser (swap for Supabase later) |
| `js/images.js` | Backup addresses for NFT images (IPFS gateways, proxy) |
| `worker/image-proxy.js` | Optional Cloudflare Worker that serves images from servers that block other sites |
| `js/art.js` | Drawn portraits for demo NFTs, bots and NFTs with missing art |
| `js/app.js` | Screens and game flow |

## Not in this version yet

- Real online players: opponents and Cup rivals are computer-run. Needs Supabase.
- The real $BRAWL token: entry fees and payouts use a test balance. Connecting the token means an on-chain pod contract (escrow entries, pay by result) or a server wallet.
- Saving across devices: progress lives in one browser until Supabase is added.
- Anti-cheat: the test balance and wins are kept in the browser, so they can be edited. Anything worth money must be checked on the server (replay battles from their seed).

## Next steps with Supabase

1. Tables: `players` (wallet), `fighters` (locked stats per NFT), `tournaments`, `pods` (3 NFTs per pod), `entries` (one per pod per tournament), `groups`, `matches` (seed, teams, winner), `versus_entries` (size, stake, NFTs, status), `cup_weekly`.
2. A scheduled job every 3 hours: close entries, match entered pods into groups of 4 by power, refund leftovers, run the 3 rounds on the server and pay out.
3. Sign-in with the wallet (sign a message, no email).
4. A scheduled job that refreshes Power v2 collection numbers and buyers for every registered collection each week.
5. Move rewards to the server: the server runs `simulate()` itself, so results can't be faked.

## NFT links

Brawl links to [PulseMarket](https://pulsemarket.app) for checking NFTs (`CONFIG.info` in `js/config.js`):
- NFT page: `https://pulsemarket.app/token/{contract}/{id}`: owner, mint, transfers and sales history
- Collection page: `https://pulsemarket.app/collection/{contract}`: supply, owners, floor and volume
- Wallet: `https://pulsemarket.app/{address}/collected`

Buy links list PulseMarket and Mintra (`CONFIG.markets`); PulseScan stays as the explorer link.

## Paid PLS tournaments (off until you switch them on)

Entries and winnings are in PLS, held by the `BrawlEscrow` contract (`contracts/BrawlEscrow.sol`).
Every fight pays: 90% of each pod's entry becomes 3 stakes (one per round); 10% goes to the treasury.
Prizes are PLS for now; later also $BRAWL and other PulseChain tokens. A fight's winner takes both stakes. A pod
with no opponent sits out and gets its full entry back. Extra pods cost 10% more each. Refunds if a tournament isn't paid out within 24 hours.
A Free tier with no prizes always stays open.

- Game: pays entries from the player's wallet, retries entries the server hasn't recorded yet,
  and shows a Claim card for winnings and refunds (`js/escrow.js` builds the contract calls).
- Server: checks every payment on PulseChain before recording an entry, and pays each paid table
  out through the contract with its operator key (Edge Function secret `ESCROW_OPERATOR_KEY`).
- Versus stays free (paid stakes would need their own escrow pots).
- To switch on: follow `contracts/DEPLOY.md`. Tests: `cd contracts/test && npm i && npm test`.

## 3D battle arena (v1.14.0)
Battles play in a 3D arena by default (js/arena3d.js); a button on the battle screen switches to the line race, and the choice is remembered.
- Each fighter is built from its own NFT picture in the player's browser: pixel art (grids 16–64) becomes a voxel bust, other art an inflated cutout. The background is removed automatically.
- The bust sits on an animated body: "RobotExpressive" by Tomás Laulhé (CC0, assets/fighter.glb), coloured from the NFT and its class, with class gear.
- The 3D view replays the exact same battle events as the server, so results don't change.
- Three.js r128 is in js/vendor/three and loads only when a 3D battle opens. Without WebGL, or if loading fails, the line race shows instead.
- The page can only read pixels from image hosts that allow it (IPFS gateways normally do). For other hosts the fighter's Brawl portrait is used in 3D.
- Check page: tools/arena3d-test.html runs a real 3v3 battle with the test NFTs in proto/arena3d.

## 3D fighter viewer and trait gear (v1.15.0)
- Fighter page: "View in 3D" shows the fighter on a turntable. Drag sideways to spin, use the mouse wheel to zoom, and tap Idle, Punch, Jump, Wave, Dance or KO to try the moves. It says how the fighter was built (voxel, cutout or Brawl portrait) and which gear its traits gave it.
- Trait gear (arena3d.js `traitGear`): trait words common across collections add gear to the 3D body, with no art needed per collection. Gold → gold armour; diamond/crystal/ice → crystal fists; robot/cyborg/armour/metal → steel plating; boots/shoes/sneakers → coloured boots; cape/cloak/wings/king/queen/royal/crown → cape; laser/fire/neon/zombie/ghost/alien → aura; muscle/buff/ripped → bigger arms. Background traits are ignored.
- Fixed: Warriors' and Tanks' arms showed in the T-pose because their gear shared a material with the skinned hands.
- v1.15.1: every 3D fighter wears its full NFT picture as a badge on its chest, framed in its class colour, so fighters are easy to tell apart in battle.
- v1.15.2: NFT pictures for 3D load from every address at once with a 9-second cap per fighter, so the battle no longer falls back to the line race while waiting. Pictures with busy backgrounds become a rounded card instead of a messy cut-out. Added the image relay (supabase/functions/img, deploy with verify_jwt off): it fetches public NFT images and returns them with the permission browsers need to read their pixels; set in CONFIG.imgRelay.

## Whole-wallet roster and look-alike copies (v1.16.0)
- No fixed team of 3 any more: every registered NFT is in the roster. Practice has its own picker (1v1, 2v2 or 3v3, choosing from all NFTs), like Versus. The default pick is the strongest NFTs.
- Look-alike copies (the same NFT on another contract: same name, and the same picture or the same collection name) count as one NFT. A practice or Versus team can't hold two copies, a pod can't hold two copies, and a copy can't sit in a second pod. Older pods holding two copies must be edited before they can be entered. These rules are checked in the game, not yet on the server.
- v1.16.1: an NFT whose picture can't be found now shows the Brawl B icon (marked Lost art) instead of a drawn portrait, in pictures and in 3D. Computer fighters keep their drawn portraits.
- v1.16.2: 3D pictures are fetched through the image relay one at a time at high priority (fetch), instead of a burst of image requests that the browser held back behind the page's other pictures and then cancelled. Data: pictures stored in the token load directly. A failed picture is retried after a minute, and the fighter page says why it failed. 2D pictures also try the relay as their last address before showing Lost art.
- v1.26.0: launch console at /deploy (deploy.html, js/deploy.js, deploy/contracts.json built by tools/build-deploy-bundle.mjs). From the visitor's own wallet, one button per step: checks PulseChain, the PulseX router (factory + WPLS) and the balance; deploys the stake pool, team lock, $BRAWL, staking, Brawl Fighters and the escrow; connects them; opens the PulseX pool with LP burned; optional first buy; opens the NFT sale; sets the escrow's $BRAWL tiers; treasury wallet tops up staking rewards; downloads launched.json. Remembers progress and picks up a transaction sent before a reload; every transaction gets a gas margin for the burning token. TokenLock now takes its token address once after deploy (no more address prediction). Tested end to end against a real Uniswap V2 router (17 steps + treasury top-up, 14 on-chain checks, then a real mint); launch tests 118.
- v1.27.0: Pools page in the game (view `pools`): $BRAWL/PLS pool stats (price, reserves, % of LP locked and staked), links to add liquidity and buy on PulseX, the LP farm's reward pot and a rough yearly rate, and your LP (wallet, staked, locked, share, rewards) with stake 25/50/All, withdraw and claim. New BrawlLPRewards: a standing farm the treasury tops up any time (addRewards streams what's left plus the new amount over 7-365 days), withdraw any time, `lockForever` stakes LP that can never be withdrawn but still earns. The launch liquidity is now locked in the farm (not burned) and earns for the treasury (or a chosen wallet); deploy page steps farm, lpApprove, lpLock plus treasury farm top-up and claim. `CONFIG.pools.{pair,farm}` filled in after launch. Game transactions get a bigger gas margin. Tests: launch 123, deploy page 20 steps + both treasury top-ups + claim, 19 on-chain checks, Pools page browser test (stake, earn, claim, withdraw).
- v1.28.0: BrawlLPRewards is now a liquidity locker (no owner). Players add PLS + $BRAWL straight from the Pools page (addLiquidity; unused PLS/BRAWL refunded) or lock LP they hold (deposit), for 30/90/180 days at x1/x2/x3 weight. $BRAWL rewards from the treasury stream by weight. Leaving early (withdrawToTokens, or withdraw as LP) costs 20% of the position shrinking linearly to 0 at unlock; that LP is shared at once among everyone still in a timed lock, claimable as LP (the locked-forever launch LP takes none; with nobody left it stays in the pool for good). Unlocked positions: poke to x1, relock, or take out with no penalty. Launch liquidity still locked for good via lockForever, earning for the treasury. Pools page: add-and-lock form with live $BRAWL needed, lock-your-LP, positions list with penalty preview, claim/claim all, leave early/take out, relock. Tests: launch 145, deploy page 20 steps + 19 on-chain checks, Pools page browser test (add, lock, early exit 13.3% after 10 of 30 days shared to the other position, claim).
- v1.29.0: launch liquidity is a timed position by default: locked 180 days for the treasury via new `depositFor`, removable early with the same penalty as everyone (or 0 = locked for good). Deploy page setting 'Launch liquidity lock (days)'; `CONFIG.pools.launchLock` drives the Pools page wording. Launch script dates the team lock and pool deadline from chain time. Landing page: 3D arenas, Seasons, six arenas, Brawl Fighters (stages, 50/50 sale, 3-year stream, eggs), $BRAWL split and burn, Pools and staking, new FAQs (can the pool be pulled, what Brawl Fighters earn). Tests: launch 151 (incl. a second launch where the treasury removes the pool halfway for a 10% penalty), deploy page 20 steps + 19 on-chain checks.
- Launched 1 Jan 2027: contract addresses wired into js/config.js (Brawl Fighters, stake pool, $BRAWL, staking, pool pair, liquidity locker, escrow, treasury); contracts/launched.json saved; launch kit filled in; server (Supabase function brawl) deployed as version 16. paidLive stays false until legal sign-off.
- v1.30.0: swap page at /swap (swap.html, js/swap.js, css/swap.css): PLS <-> $BRAWL through the PulseX router from the visitor's wallet, fee-on-transfer swap functions, quotes from getAmountsOut allowing for the 1% burn on both sides, minimum received from the chosen slippage (1/3/5%), price impact with warnings at 5% and 15%, one-time approval for sells, deadline from chain time, add-to-wallet, DexScreener link. Linked from the landing page and the game's Pools page (Swap $BRAWL, Chart). Tested on a local chain: estimates matched what arrived exactly for a buy and a sell.
- v1.37.1: connecting a wallet now resumes that wallet's saved online sign-in, or asks for the free signature straight away, so Versus and Tourneys don't ask later. The sign-in card says the wallet is connected and only the one-time signature is missing.
- v1.37.0: Less reading in the game: "How it works" sections, long intros and long footnotes move into a pop-up (ⓘ How it works), shown by itself the first time each page is opened. New Arena banner on the website and game home (js/arena-banner.js, css/arena.css): scrolling pixel Brawl Fighters behind a face-off of any PulseChain NFT (yours, or one read live from the chain) vs a rotating Brawl Fighter champion. Link preview image brand/kit/og-1200x630.png on all pages.
- v1.36.0: "Share on X" on fight results: a 1200x675 result card (pixel fighters, VICTORY/DEFEAT, MVP, brawlonpulse.xyz) shared straight to the X app on phones, or saved and X opened with the text filled in. The post has no link (X holds back link posts) and tags @BrawlonPulse. Promo video script in tools/promo/promo.py.
- v1.35.2: single-token adds remember an interrupted step 2 (some wallets, e.g. Internet Money, close the page's next request after a swap). The Pools page then shows "Finish adding": one tap adds the swapped amounts and locks them. Kept 24 h per wallet, capped to what's still in the wallet.
- v1.35.1: Pools page can add liquidity with one token: "PLS only" or "BRAWL only" swaps about half on PulseX (fee-on-transfer router calls), then adds both halves with addLiquidity and locks them. Two confirmations (plus one-time allows). Swap deadline uses chain time. Test: contracts/test/zap-test.py.
- v1.35.0: Pixel Brawl Fighters. tools/pixel/brawl_pixels.py draws all 369 as 32x32 pixel brawlers from their DNA (class gear, gloves, skins; traits in nft/pixel/traits.json) into nft/img/<id>.png. The game, 3D arena and live metadata (with pixel traits) use them; old .svg egg links show the pixel picture. Logo and banners in brand/kit rebuilt from them.
- v1.34.3: brand/kit: new token banner, collection logo and banners and a share picture drawn from random Brawl fighter portraits (no eggs), plus DESCRIPTIONS.md. Build with node tools/build-brand-kit.mjs then python3 tools/shoot-brand-kit.py.
- v1.34.2: /nft/img/<id> (no extension) now served from _redirects (369 fixed rules); live metadata switched to the PNG pictures (meta function v2).
- v1.34.1: PNG pictures for all 369 Brawl Fighters (nft/img/<id>.png, drawn from the SVGs by Chrome; marketplaces often don't show SVG). brawlonpulse.xyz/nft/img/<id> with no extension now serves the PNG. Metadata source points at .png (the live meta function needs redeploying to switch).
- v1.34.0: Leaders has a Richest board (default): every wallet that has connected, ranked by PLS + $BRAWL + staked + pool liquidity + Brawl Fighters (locked $BRAWL + rewards), with NFT counts from PulseScan. Fighters board kept as the second tab. New table wallets_seen with wallet_seen / worth_wallets functions.
- v1.33.3: /tokenlist.json (a token list PulseX and wallets can import, with the $BRAWL logo) and brand/LISTINGS.md (free listing steps).
- v1.33.2: the Mint box said "The sale isn't open yet" while it was still reading the sale (and kept saying it if the read failed); it now says "Checking the sale on PulseChain…" and retries a failed read after 3 s.
- v1.33.1: brawlonpulse.xyz/verify/ is a page now: each contract with its verification file to download, a button that opens its Verify & publish form on the PulseChain Explorer, and its live verified status. Linked from /deploy.
- v1.33.0: **Menus**: the game has six items (Fight, Roster, Market, Earn, Ranks, Stats) with sub-tabs on grouped pages (Fight: Practice, Versus, Tourneys · Earn: Stake, Pools · Ranks: Leaders, Cup); the website pages share one short menu (Home, Play, Market, Earn, Swap, Stats) that stays on phones as a scrollable row. Links like play#market, play#earn, play#pools, play#ranks open those game pages. **Stats page**: new live on-chain section ($BRAWL supply and burn, price and pool, share of the pool locked, treasury and team lock; Brawl Fighters minted, $BRAWL streamed, market listings, floor and sales, guest picks; staking, liquidity locker and Fighter Rewards payouts) and a table of every Brawl contract. Waiting Fighter Rewards show from 1 $BRAWL up.
- v1.32.3: every fighter page shows the Fighter Rewards waiting inside it, minted or not (unminted fighters keep theirs for their first owner); the Mint box shows how much each new fighter comes with. Shown once the treasury has topped up.
- v1.32.2: Market page opens on Mint (tabs Mint, Buy, Sell) and the Mint box comes straight after the banner, before the stake details.
- v1.32.1: Brawl Market (0x515A40e1A7B9036D61387E78016a0976A800e395) and Fighter Rewards (0x5a4A3385DBE57c3ff2F0429588FAfeefB730f1a1) deployed 2 Jan 2027 and wired into the game; live metadata switched on (setBaseURI https://brawlonpulse.xyz/meta/). /deploy treasury actions now show whether each reward stream is running, until when and how much is left; Allow greys out once allowed, and adding while a stream runs asks first.
- v1.32.0: **Brawl Market** (`contracts/BrawlMarket.sol`, no owner): fixed-price listings for Brawl Fighters in PLS or $BRAWL, 5% of each sale to the treasury, 95% to the seller (in $BRAWL each less the 1% burn). The NFT stays in the seller's wallet until it sells; a listing stops working by itself if the NFT moves or the approval is removed; buyers must name the listed price and currency. One call (`activeListings`) returns every live listing. In the game: Market in the menu (replaces Mint) with Buy, Sell and Mint new tabs; fighter pages show Buy or Cancel when listed. Deploy from /deploy section 6, then set `brawlNft.market` in js/config.js. Tests: launch 197 (26 market), market-test.py end to end.
- v1.31.3: Stake added to the main menu. Chain reads are faster and sturdier: calls made together go out as one JSON-RPC batch, busy or failed RPCs are retried and then `rpcFallbacks` (PublicNode, G4MM4) are tried; Pools and Stake retry a failed read after 3 s instead of 20 s (they could sit on "Reading…" for ~25 s).
- v1.31.2: fighter pages show the whole picture (square and centred, real NFT art fitted inside) instead of a cropped strip on wide screens; Mint and Pools added to the main menu.
- v1.31.1: 30% of Brawl Fighters kept for the treasury: the site sells 258 to the public (`brawlNft.publicCap`) and shows "258 for the public · 111 kept for the treasury"; /deploy section 6 shows minted / 258 and lets the NFT owner close (or reopen) the sale. The contract itself has no cap, so close the sale as soon as #258 is minted. The 111 stay unminted until the treasury mints them at the going price (open the sale, mint from the treasury, close it again); meanwhile the $BRAWL stream is shared by the minted NFTs only.
- v1.31.0: Brawl Fighters for everyone. **Guest mode**: visitors with no wallet tap Play and fight the Brawl House with house copies of Brawl Fighters (9 to pick from, shuffle, add any by number); each pick is counted on that fighter's record (`bf_guest_pick`, 60 a day per visitor, fame only). **Same fighter everywhere**: an owned Brawl NFT has the same DNA, class, skill and base stats as its house copy, and skips the collection power bonus. **Power tiers** from the $BRAWL locked inside (`BrawlStakePool.stakeOf`): Rookie, Bronze 1M (+2%), Silver 5M (+4%), Gold 10M (+6%), Platinum 25M (+8%), Diamond 50M (+10%), on top of the power cap; the server reads the stake itself. **Stamina** for owned Brawl Fighters: 100, each Versus or tournament entry uses 20, refills in 24 h, kept per fighter so it moves with the NFT (`bf_fighters`, `bf_use`/`bf_refund`, refunded when an entry fails or is cancelled); practice and guest play are free. **Fight records** (wins, losses, guest picks) per fighter. **Live metadata**: `brawlonpulse.xyz/meta/<id>.json` (Netlify proxy to the Supabase `meta` function) gives class, skill, tier, stake, stats, stamina and record; pictures are `nft/img/<id>.svg` (`node tools/build-nft-art.mjs`). Turn it on from /deploy section 6 (`setBaseURI`, NFT owner wallet); never freeze the metadata. **Fighter Rewards** (`contracts/BrawlFighterRewards.sol`, no owner): the treasury adds $BRAWL for 7 to 365 days, split equally over all 369 fighters; whoever owns a fighter when they claim gets its share (unminted fighters' shares wait for their first owner). Deploy and top up from /deploy section 6, then put the address in `fighters.rewards` in js/config.js. New fighter page (`/play#fighter-N`) for every fighter; Brawl Fighters screen shows tier, stamina and rewards with Claim all. Tests: launch 171, server 69, module 53, power 16, guest-test.py, fighters-deploy-test.py.
- v1.30.1: post-launch wording: home cards show Mint open / Live once the contracts are set; Pools text says lock (not stake LP); landing page kickers say Live now, the $BRAWL FAQ gives the contract and swap link, paid play described as coming soon.
- v1.25.0: Brawl Fighters sale. Three price stages of 123 NFTs (500K / 750K / 1M PLS, fixed in the contract), opened by the launch run right after the PulseX pool. Every mint: 50% buys $BRAWL straight into that NFT's own locked stake (BrawlStakePool.addBought; stakeOf = stream share + bought), 50% goes into the pool (half swapped, then added; LP burned); nothing to the treasury; the minter sets a minimum stake against price manipulation. Mint page shows the stages, price now, left at this price and PLS raised, and quotes the minimum from PulseX. Launch tests: 115 checks; full-sale simulation at real prices in contracts/test/salesim.mjs.
- v1.24.0: paid play. Practice stays free; once `paidLive` is on, Versus and tournaments are paid in PLS (tiers 1-3) or $BRAWL (tiers 4-6), with a pay-with switch; before that they run as a free preview. BrawlEscrow v2 adds burn-aware $BRAWL pots and Versus offers (open/join/cancel/settle/refund, winner takes 90% of both stakes). The server verifies every Versus payment on-chain, settles right after the fight and retries on tick; the game records unrecorded paid stakes, cancels with refunds and claims both currencies. Database: owner indexes and a unique guard on Versus offer refs. Tests: escrow 58 + 48, launch 101, shared code 53, server 58, power 16, plus the 10-player simulation. Landing page, Terms and DEPLOY.md updated. Audit: https://claude.ai/artifact/VjewLoFGa3XahHTzikEg24
- v1.23.0: staking now pays rewards from the treasury. BrawlStaking gained a reward pot the treasury tops up (`addRewards`, streamed over 7 to 365 days, shared by weight; nothing minted; unassigned time reclaimable by the treasury), claims any time, relock, and × 1 weight after a lock ends (`poke`). `extras.mjs stake-rewards` tops it up (start small, e.g. 2M $BRAWL over 30 days). Stake page shows rewards to claim, the daily stream, your share, Claim and Lock again buttons. Terms updated. Launch tests: 101 checks.
- v1.22.0: buy-and-burn removed (contract, tests, script and docs). Brawl Fighters holder perks: a 🥚 holder badge with the count on the leaderboard once the NFT is live, and a perks list (live at mint vs planned). Security headers for every page (HSTS, nosniff, frame blocking, referrer and permissions policies, and a content security policy in report-only mode). New Terms of use (/terms) and Privacy notice (/privacy) pages, linked from the site and game.
- v1.21.0: six 3D arenas (Neon Void, Synth Sunset, Pulse City, Magma Pit, Frost Peak, Jungle Temple), random each fight or picked on the battle screen; fight caption gets a backdrop and damage popups stack instead of overlapping. New contracts BrawlLPRewards (time-limited $BRAWL rewards for PulseX LP stakers, funded by the treasury, unassigned time swept back) with `contracts/extras.mjs` to deploy and start it. Contract tests: 89 launch checks + 58 escrow checks (buy-and-burn was removed in v1.21.1).
- v1.20.0: Seasons and staking for perks. Seasons run one UTC month each (Season 1 = January 2027); the Leaders page opens on the current season with days left, and when a season ends a cron job (supabase/sql/seasons.sql) gives its top 10 a permanent badge (🥇🥈🥉, 🏅 for 4th–10th) shown next to their name. New contract BrawlStaking (lock $BRAWL 30/90/180 days for weight ×1/×2/×3, no yield, no owner), deployed by the launch script; the Stake page shows tiers (Bronze 50k, Silver 250k, Gold 1M, Diamond 5M weight) and, once `CONFIG.staking.address` is set, your stake with stake and unstake buttons; staker badges appear on the leaderboard. Launch tests: 73 checks.
- v1.19.0: music. Original synthwave generated live in the browser (js/music.js, no audio files or licences): a calm loop on menus, a faster one in battles, win and loss jingles, and hit/knockout sounds. Off by default; the ♪ switch in the header turns it on and the choice is remembered.
- v1.18.1: unrevealed Brawl Fighters show a mystery egg with the Brawl B (colour set by the fighter's number) instead of a drawn portrait, in lists, battles and the 3D arena.
- v1.18.0: Brawl Fighters and the $BRAWL launch kit. Computer rivals are now the Brawl House: the 369 Brawl Fighters NFTs (same fighter every time for the same number), in practice, offline Versus, a free "Brawl House is always open" fight in online Versus, and in free tournaments, where a pod that would sit out meets a Brawl House pod instead (paid tiers still sit out with a full refund). New Brawl Fighters page (coming soon; mint and live stakes once `CONFIG.brawlNft` has the addresses). Contracts in `contracts/`: BrawlToken (fixed supply, 1% burned on every transfer, no owner), TokenLock (team 5% for 365 days), BrawlStakePool (30% streamed into the NFTs over 3 years from the first mint, never withdrawable), BrawlNFT (369, mint straight to the treasury, placeholder art until reveal, freezable). `contracts/launch.mjs` + `LAUNCH.md` deploy it all and open the PulseX V2 pool with LP burned; `contracts/test/launch-test.mjs` (58 checks on a real Uniswap V2 pool).
- v1.17.0: pods are drawn as compact glass capsules: one tube per NFT, the NFT floating in liquid of its class colour with rising bubbles (still under reduced motion). Several pods fit side by side; entered pods glow cyan.
