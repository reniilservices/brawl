// Brawl game settings. Change numbers here to tune the game.
export const CONFIG = {
  version: '1.34.1',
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
  // Other public PulseChain RPCs, tried when the main one is busy or refuses a request (game reads only).
  rpcFallbacks: ['https://pulsechain-rpc.publicnode.com', 'https://rpc-pulsechain.g4mm4.io'],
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
  // Sale: 3 stages of 123 at 500K / 750K / 1M PLS. Each sale: 50% buys $BRAWL into that NFT's stake, 50% goes into the PulseX pool.
  brawlNft: { address: '0xdD873D3D206c021240c0B0b6544cF56a9A4E5b35', stakePool: '0x2a854c968395Bafa43A0F77441FA39098911323C', token: '0x19468c535270920C87fbCc4A9D3C5fD4bF8191E7', supply: 369, stageSize: 123, prices: [500000, 750000, 1000000], slippage: 0.03,
    // 30% kept for the treasury: the site sells NFTs up to publicCap; the launch wallet then closes the sale
    // (setSale(false) from /deploy). The other 111 stay unminted for the treasury to mint later at the going price.
    publicCap: 258,
    // Brawl Fighters marketplace (contracts/BrawlMarket.sol): fixed-price listings in PLS or $BRAWL, 5% to the treasury.
    // Set after it's deployed from /deploy section 6.
    market: '0x515A40e1A7B9036D61387E78016a0976A800e395',
    router: '0x165C3410fC91EF562C50559f7d2289fEbed552d9', wpls: '0xa1077a294dde1b09bb078844df40758a5d0f9a27' },
  // Brawl Fighters in the game (v1.31): anyone can play them as a guest; owners get power tiers, stamina,
  // a fight record, live metadata and Fighter Rewards. Tiers go by the $BRAWL locked inside the NFT
  // (BrawlStakePool.stakeOf), in whole $BRAWL; the bonus lifts every stat, on top of the power-bonus cap.
  fighters: {
    tiers: [
      { id: 'rookie', name: 'Rookie', min: 0, bonus: 0, colour: '#8a8aa0' },
      { id: 'bronze', name: 'Bronze', min: 1000000, bonus: 2, colour: '#cd7f32' },
      { id: 'silver', name: 'Silver', min: 5000000, bonus: 4, colour: '#c0c4d6' },
      { id: 'gold', name: 'Gold', min: 10000000, bonus: 6, colour: '#ffd23d' },
      { id: 'platinum', name: 'Platinum', min: 25000000, bonus: 8, colour: '#9ef7ff' },
      { id: 'diamond', name: 'Diamond', min: 50000000, bonus: 10, colour: '#00def9' }
    ],
    // Owned Brawl Fighters spend stamina in server fights (Versus, tournaments); practice and guest play are free.
    stamina: { max: 100, cost: 20, refillHours: 24 },
    rewards: '0x5a4A3385DBE57c3ff2F0429588FAfeefB730f1a1',  // BrawlFighterRewards (deployed 2 Jan 2027)
    meta: 'https://brawlonpulse.xyz/meta/',         // live metadata: tokenURI = meta + id + '.json'
    art: 'https://brawlonpulse.xyz/nft/img/',       // fighter pictures: art + id + '.png' (or .svg)
    guestRoster: 9                                  // Brawl Fighters a guest gets to pick from
  },
  // $BRAWL staking (contracts/BrawlStaking.sol, from launched.json): perk tiers plus treasury-funded rewards.
  // Weight = staked × 1 (30 days), × 2 (90 days) or × 3 (180 days) while locked. Tiers by weight, in whole $BRAWL.
  staking: { address: '0x2d1ea5A262e9351552E857505A4aEa3FA8bFF8a4', tiers: [
    { id: 'bronze', name: 'Bronze Staker', min: 50000, colour: '#cd7f32' },
    { id: 'silver', name: 'Silver Staker', min: 250000, colour: '#c0c4d6' },
    { id: 'gold', name: 'Gold Staker', min: 1000000, colour: '#ffd23d' },
    { id: 'diamond', name: 'Diamond Staker', min: 5000000, colour: '#00def9' }
  ] },

  // $BRAWL/PLS pool on PulseX and the LP farm (stake LP, earn $BRAWL the treasury adds).
  // launchLock: days the launch liquidity is locked for (0 = for good). Filled in after launch from launched.json.
  pools: { pair: '0xA75027d4F0207B699776632E2Ad139355e0B3a6a', farm: '0x3b6254770C8d5C15834cFaaC1c222dFD59A81AA8', launchLock: 180, addLink: 'https://app.pulsex.com/add/V2/PLS/{token}', swapLink: '/swap' },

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
  // Versus: 1v1, 2v2 or 3v3. Stakes are the tier prices (set below from the fee tiers).
  versus: { stakes: ['free'], waitSec: [8, 30], boardMinutes: 5 },
  teamSize: 3,              // NFTs per pod
  podSize: 4,              // pods per group: your pod + 3 other players' pods, 3 rounds
  maxTurns: 40,

  // Practice is always free. Versus and tournaments are paid in PLS or $BRAWL once paid play is
  // switched on (paidLive); until then they run free as a preview, with no prizes.
  // Money is held by the BrawlEscrow contract: tiers 1-3 in PLS, tiers 4-6 in $BRAWL.
  fees: {
    tiers: [
      { id: 'bronze', name: 'Bronze', cur: 'PLS', pls: 25000, chainTier: 1 },
      { id: 'silver', name: 'Silver', cur: 'PLS', pls: 50000, chainTier: 2 },
      { id: 'gold', name: 'Gold', cur: 'PLS', pls: 100000, chainTier: 3 }
    ],
    // $BRAWL prices, in whole $BRAWL. They must match the escrow's tierPrice for tiers 4-6 (set with setTierPrice).
    brawlTiers: [
      { id: 'bronze_b', name: 'Bronze', cur: 'BRAWL', brawl: 2000000, chainTier: 4 },
      { id: 'silver_b', name: 'Silver', cur: 'BRAWL', brawl: 4000000, chainTier: 5 },
      { id: 'gold_b', name: 'Gold', cur: 'BRAWL', brawl: 8000000, chainTier: 6 }
    ],
    // Paste the escrow address after deploying (contracts/DEPLOY.md).
    escrow: { address: '0x1E9919793373c2bAcEbB6c8F975738f89e2591db', chainId: 369, rpc: 'https://rpc.pulsechain.com' },
    // The treasury wallet the escrow pays the house share to. Shown with live balances on /stats.
    wallets: { treasury: '0x9b7aeF02a01CabA9Db46E4a831196618b7C6B9d0' },
    // Fixed in the contract. Tournaments: of each pod's base price, 90% is its 3 fight stakes (each
    // fight's winner takes both) and 10% goes to the treasury; extra pods cost 10% more each.
    // Versus: the winner takes 90% of both stakes, 10% to the treasury.
    split: { stakes: 0.90, treasury: 0.10 },
    vsCut: 0.10,
    rounds: 3,
    extraPod: 0.10,
    // Paid play stays off until the escrow is deployed, its address is set above, the server has its
    // operator key, and you have legal advice. While false, Versus and tournaments are a free preview.
    paidLive: false
  },
  token: { symbol: '$BRAWL' },
  xp: { win: 60, loss: 25 },
  levelBonus: 0.02,        // +2% to every stat per level above 1
  maxLevel: 10,
  xpPerLevel: 200,

  rarityPages: 10,          // 50 NFTs per page for the rarity sample
  formMaxTx: 120,          // transactions checked for real sales
  cacheHours: 24
};

// Paid play needs the escrow address; $BRAWL tiers also need the $BRAWL token address.
// Live: Versus and tournaments are paid only (PLS tiers, plus $BRAWL tiers once the token is set).
// Preview (not live): a single free tier and free Versus, with no prizes.
{
  const F = CONFIG.fees;
  F.paidLive = !!(F.paidLive && F.escrow.address);
  F.token = CONFIG.brawlNft.token || '';
  F.brawlLive = F.paidLive && !!F.token;
  F.paidTiers = [...F.tiers, ...(F.brawlLive ? F.brawlTiers : [])];
  F.allTiers = [{ id: 'free', name: 'Free', cur: 'PLS', pls: 0 }, ...F.tiers, ...F.brawlTiers];
  F.tiers = F.paidLive ? F.paidTiers : [{ id: 'free', name: 'Free', cur: 'PLS', pls: 0 }];
  CONFIG.versus.stakes = F.paidLive ? F.paidTiers.map(t => t.id) : ['free'];
}
