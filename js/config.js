// Brawl game settings. Change numbers here to tune the game.
export const CONFIG = {
  version: '1.23.0',
  formula: 'Power v2',
  // WalletConnect / Reown project ID (free at dashboard.reown.com). Add your site's
  // domain to the project's allowed domains. Leave empty to use browser wallets only.
  walletConnectProjectId: 'fe6f5767089033bafcbe4ce9a494ee3d',
  // Online save (Supabase). The publishable key is meant to be public; the
  // database's row-level security decides what each player can read and write.
  supabase: { url: 'https://cozufbqnjgmmaeluslza.supabase.co', key: 'sb_publishable_1PhjIuHW_njugp2dInLNJQ_h_bAVuig' },
  chainId: 369,
  chainHex: '0x171',
  rpc: 'https://rpc.pulsechain.com',
  api: 'https://api.scan.pulsechain.com/api/v2',
  explorer: 'https://scan.pulsechain.com',
  wpls: '0xa1077a294dde1b09bb078844df40758a5d0f9a27',
  minSalePLS: 1000,

  // Where players can buy an NFT. {contract} and {id} are filled in.
  // PulseMarket: the main place to check an NFT (owner, mint, transfers and sales history)
  // and its collection (supply, owners, floor). Add a marketplace here when its links are confirmed.
  info: { name: 'PulseMarket', collection: 'https://pulsemarket.app/collection/{contract}', item: 'https://pulsemarket.app/token/{contract}/{id}', owner: 'https://pulsemarket.app/{address}/collected' },
  markets: [
    { name: 'PulseMarket', collection: 'https://pulsemarket.app/collection/{contract}', item: 'https://pulsemarket.app/token/{contract}/{id}' },
    { name: 'Mintra', collection: 'https://app.mintra.ai/collection/{contract}', item: 'https://app.mintra.ai/nft/{contract}/{id}' }
  ],
  nftPage: 'https://scan.pulsechain.com/token/{contract}/instance/{id}',

  // Public IPFS gateways, tried in order when an NFT image is on IPFS.
  // Checked Dec 2026: ipfs.io and dweb.link now answer embedded images with a bot
  // challenge that blocks them on other sites, so they are last resorts only.
  // Filebase first: it fetches from the whole IPFS network and keeps a copy (Mintra uses it too)
  ipfsGateways: ['https://ipfs.filebase.io/ipfs/', 'https://gateway.pinata.cloud/ipfs/', 'https://ipfs.io/ipfs/', 'https://dweb.link/ipfs/'],
  // Optional: address of the image proxy Worker (worker/image-proxy.js), ending in ?url=
  imageProxy: '',
  // Brawl's image relay (Supabase function "img"): lets the 3D view read NFT pictures from hosts that don't allow it
  imgRelay: 'https://cozufbqnjgmmaeluslza.supabase.co/functions/v1/img?u=',
  // Brawl Fighters NFT (369). Fill in from contracts/launched.json after the launch; until then the page says "coming soon".
  brawlNft: { address: '', stakePool: '', token: '', price: 100000, supply: 369, saleOpen: false },
  // $BRAWL staking (contracts/BrawlStaking.sol, from launched.json): perk tiers plus treasury-funded rewards.
  // Weight = staked × 1 (30 days), × 2 (90 days) or × 3 (180 days) while locked. Tiers by weight, in whole $BRAWL.
  staking: { address: '', tiers: [
    { id: 'bronze', name: 'Bronze Staker', min: 50000, colour: '#cd7f32' },
    { id: 'silver', name: 'Silver Staker', min: 250000, colour: '#c0c4d6' },
    { id: 'gold', name: 'Gold Staker', min: 1000000, colour: '#ffd23d' },
    { id: 'diamond', name: 'Diamond Staker', min: 5000000, colour: '#00def9' }
  ] },

  // Brawl Power v2 bonuses (percent). They add up, capped at `cap`.
  power: { rarity: 15, genesis: 5, genesisShare: 0.1, veteran: 5, veteranDays: 730, og: 5, community: 5, communityFull: 500, cap: 30 },
  cup: { perWin: 10, powerDiv: 10 },
  imageTimeoutMs: 10000,
  // Home banner: built from the player's own NFT pictures. NFTs from these
  // collections start hidden from it (players can show or hide any NFT on its page).
  // Shown in the home banner before a wallet is connected: real NFTs read live
  // from these PulseChain collections (add more contracts any time).
  heroShowcase: [
    { contract: '0xf886f928e317cfd4085137a7a755c23d87f81908', name: 'Pulse Punks', ids: [1307, 9999, 4201, 777, 2023, 5555, 8888, 369] },
    { contract: '0x66f8a148da90d3b028abe9e83e446a35a4da7d75', name: 'HeartHeads' }   // newest tokens; trait layers are skipped
  ],
  heroHideCollections: ['Real Chats', 'HexToysSingleNFT', 'Pulse Ape Yacht Club'],
  // Versus: 1v1, 2v2 or 3v3. Winner takes both stakes minus the treasury cut.
  versus: { stakes: ['free'], waitSec: [8, 30], boardMinutes: 5 },   // paid Versus stakes need their own escrow pots (not built yet)
  teamSize: 3,              // NFTs per pod
  podSize: 4,              // pods per group: your pod + 3 other players' pods, 3 rounds
  maxTurns: 40,

  // Tournament entries and winnings in PLS, held by the BrawlEscrow contract.
  fees: {
    tiers: [
      { id: 'bronze', name: 'Bronze', pls: 25000, chainTier: 1 },
      { id: 'silver', name: 'Silver', pls: 50000, chainTier: 2 },
      { id: 'gold', name: 'Gold', pls: 100000, chainTier: 3 }
    ],
    // Entries and prizes are in PLS, held by the BrawlEscrow contract (contracts/BrawlEscrow.sol).
    // Paste its address after deploying. The prices above must match the contract's tierPrice.
    escrow: { address: '', chainId: 369, rpc: 'https://rpc.pulsechain.com' },
    // The wallets the escrow pays the house share to (contracts/DEPLOY.md). Shown with live balances on /stats.
    wallets: { treasury: '' },
    testPlsPerBrawl: 250,  // TEST price, used only until `brawl.token` and `brawl.pair` are set
    // After launch: paste the $BRAWL token and its PulseX $BRAWL/WPLS pair address.
    // The game then reads the live price from the pair at the entry stage.
    brawl: { token: '', pair: '' },
    priceRefreshSec: 30,   // how often the entry screens re-read the price
    priceMaxMove: 0.02,    // if the price moved more than 2% since it was shown, ask the player to check again
    minLiquidityPLS: 1000000, // refuse $BRAWL-priced entries if the pool is thinner than this
    brawlDiscount: 0.10,   // paying in $BRAWL costs 10% less; the treasury covers the difference
    // Fixed in the contract. Of each pod's base price: 90% fight stakes for the winners (3 stakes of
    // 30%) and 10% to the treasury. Each fight's winner takes both stakes. Extra pods cost 10% more
    // each, to the treasury. Prizes are PLS for now; later they'll also be paid in $BRAWL and other
    // PulseChain tokens.
    split: { stakes: 0.90, treasury: 0.10 },
    rounds: 3,
    extraPod: 0.10,
    demoPLS: 1000000,      // test PLS balance (unused while paidLive is false)
    // Paid PLS tournaments stay off until the escrow is deployed, its address is set above,
    // the server has its operator key, and you have legal advice. While false, everything is free.
    paidLive: false
  },
  // Every fight needs at least one PulseChain NFT.
  token: {
    symbol: '$BRAWL',
    demoBalance: 1000,     // test balance until the token is connected
    podEntry: 100,         // 4 entries = 400 in the pot
    treasuryCut: 0.10,     // 10% of each pot goes to the treasury
    podPayout: [180, 100, 50, 30], // 1st–4th, adds up to the pot minus the cut
    train: 50              // training fee goes to the treasury
  },
  xp: { win: 60, loss: 25 },
  levelBonus: 0.02,        // +2% to every stat per level above 1
  maxLevel: 10,
  xpPerLevel: 200,

  rarityPages: 10,          // 50 NFTs per page for the rarity sample
  formMaxTx: 120,          // transactions checked for real sales
  cacheHours: 24
};

// Free tier always exists. Paid PLS tiers join it only once paidLive is on and the escrow is set.
CONFIG.fees.paidLive = !!(CONFIG.fees.paidLive && CONFIG.fees.escrow.address);
CONFIG.fees.paidTiers = CONFIG.fees.tiers;
CONFIG.fees.tiers = [{ id: 'free', name: 'Free', pls: 0 }, ...(CONFIG.fees.paidLive ? CONFIG.fees.paidTiers : [])];
