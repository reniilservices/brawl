// Fighter stat formula v2 (Brawl Power v2).
import { CONFIG } from './config.js';

export const STATS = ['HP', 'ATK', 'DEF', 'SPD', 'CRIT'];

export const CLASSES = {
  Warrior: {
    words: ['sword', 'axe', 'blade', 'katana', 'spear', 'hammer', 'club', 'fist', 'knife', 'dagger', 'gun', 'rifle', 'bat'],
    mod: { HP: 1, ATK: 1.04, DEF: 0.95, SPD: 1, CRIT: 1 },
    skills: ['Haymaker', 'Cleave', 'Rage Combo']
  },
  Tank: {
    words: ['shield', 'armor', 'armour', 'helmet', 'plate', 'iron', 'stone', 'tank', 'robot', 'mech', 'gold', 'steel', 'vest'],
    mod: { HP: 1.2, ATK: 1, DEF: 1.12, SPD: 0.9, CRIT: 1 },
    skills: ['Iron Wall', 'Taunt', 'Ground Slam']
  },
  Assassin: {
    words: ['wings', 'cape', 'hood', 'mask', 'ninja', 'shadow', 'cloak', 'tail', 'claw', 'fang', 'eyes'],
    mod: { HP: 0.9, ATK: 1, DEF: 1, SPD: 1.15, CRIT: 1.15 },
    skills: ['Backstab', 'Smoke Step', 'Double Tap']
  },
  Mage: {
    words: ['fire', 'laser', 'magic', 'crown', 'staff', 'wand', 'glow', 'aura', 'cosmic', 'lightning', 'ice', 'gem', 'halo', 'diamond'],
    mod: { HP: 1, ATK: 1.1, DEF: 0.95, SPD: 1, CRIT: 1.15 },
    skills: ['Fireball', 'Pulse Nova', 'Hex Bolt']
  }
};

export const SKILL_TEXT = {
  'Haymaker': 'Hits one enemy for 170% damage.',
  'Cleave': 'Hits every enemy for 70% damage.',
  'Rage Combo': 'Hits the same enemy 3 times for 60% each.',
  'Iron Wall': 'Takes 60% less damage for 2 turns.',
  'Taunt': 'Enemies must attack this fighter for 2 turns.',
  'Ground Slam': 'Hits every enemy for 80%, 30% chance to stun each.',
  'Backstab': 'Guaranteed crit on the weakest enemy for 120%.',
  'Smoke Step': 'Dodges the next 2 attacks.',
  'Double Tap': 'Hits twice for 80% each.',
  'Fireball': 'Hits one enemy for 180% damage.',
  'Pulse Nova': 'Hits every enemy for 100% damage.',
  'Hex Bolt': 'Hits for 120% and cuts the target\'s defence by 30% for 2 turns.'
};

// Brawl Fighters are the same fighter whether a guest plays the house copy ("bot:brawl") or an owner
// plays the minted NFT: same DNA, same style word, so same class, skill, stats and look.
const STYLE_WORDS = [['laser', 'glow', 'cosmic'], ['gold', 'armor', 'crown'], ['mask', 'shadow', 'katana'], ['bat', 'club', 'hood'], ['gun', 'vest', 'steel'], ['ice', 'halo', 'wings'], ['helmet', 'gem', 'fist']];
export const brawlStyle = id => STYLE_WORDS[Number(id) % STYLE_WORDS.length][Number(id) % 3];
export const isBrawlNft = c => { const x = String(c || '').toLowerCase(); return x === 'bot:brawl' || (!!CONFIG.brawlNft?.address && x === String(CONFIG.brawlNft.address).toLowerCase()); };
export const brawlMeta = id => ({ name: `Brawl #${id}`, attributes: [{ trait_type: 'Style', value: brawlStyle(id) }] });
// Power tier from the $BRAWL locked inside a Brawl Fighter (whole $BRAWL).
export function stakeTier(stake) {
  const T = CONFIG.fighters.tiers, v = Number(stake) || 0;
  let i = 0; T.forEach((t, k) => { if (v >= t.min) i = k; });
  return { ...T[i], i, stake: v, next: T[i + 1] || null };
}
// Stamina left now, from the stored amount used and when it was last used (refills in a straight line).
export function staminaNow(used, usedAt, now = Date.now()) {
  const S = CONFIG.fighters.stamina, back = usedAt ? (now - Date.parse(usedAt)) / 36e5 * S.max / S.refillHours : 0;
  const u = Math.max(0, (Number(used) || 0) - back);
  return { left: Math.round(S.max - u), max: S.max, fullIn: u > 0 ? Math.ceil(u / S.max * S.refillHours * 36e5) : 0 };
}

export async function dna(contract, id) {
  const data = new TextEncoder().encode(`369:${isBrawlNft(contract) ? 'bot:brawl' : String(contract).toLowerCase()}:${id}`);
  return new Uint8Array(await crypto.subtle.digest('SHA-256', data));
}
export const hex = a => [...a].map(x => x.toString(16).padStart(2, '0')).join('');

export const traitsOf = m => Array.isArray(m?.attributes)
  ? m.attributes.filter(a => a && a.value !== undefined && a.value !== null && a.value !== '')
  : [];
const tkey = a => `${a.trait_type ?? 'trait'}::${a.value}`;

export function rarityTable(metas) {
  const freq = {};
  metas.forEach(m => new Set(traitsOf(m).map(tkey)).forEach(t => (freq[t] = (freq[t] || 0) + 1)));
  const ids = metas.map(m => Number(m.id)).filter(Number.isFinite);
  return { n: metas.length, freq, metas, minId: ids.length && Math.min(...ids) === 0 ? 0 : 1 };
}

export function pickClass(meta, d) {
  const text = [meta?.name, meta?.description, ...traitsOf(meta).flatMap(a => [a.trait_type, a.value])].join(' ').toLowerCase();
  let best = null, score = 0;
  for (const [k, c] of Object.entries(CLASSES)) {
    const n = c.words.filter(w => new RegExp(`\\b${w}\\b`).test(text)).length;
    if (n > score) { score = n; best = k; }
  }
  return { cls: best || Object.keys(CLASSES)[d[10] % 4], byTraits: !!best };
}

// OpenRarity-style score: how surprising this NFT's whole trait set is.
// Each trait type counts once (a missing trait counts as "None"), plus the
// number of traits. Rarer values carry more information (-log2 of their share).
// The score is divided by the collection's average, so it means the same in
// any collection. https://openrarity.gitbook.io
function traitMap(meta, types) {
  const m = {};
  traitsOf(meta).forEach(a => (m[a.trait_type ?? 'trait'] = String(a.value)));
  const out = {};
  types.forEach(t => (out[t] = m[t] ?? '__none__'));
  out.__count = String(Object.keys(m).length);
  return out;
}
export function openRarity(meta, table) {
  const ts = traitsOf(meta);
  const plain = ts.map(a => ({ type: a.trait_type ?? 'Trait', value: String(a.value), share: null }));
  if (!table || table.n < 10 || !ts.length) return { pct: null, rank: null, exact: false, traits: plain };
  if (!table.or) {
    const types = [...new Set(table.metas.flatMap(m => traitsOf(m).map(a => a.trait_type ?? 'trait')))];
    const freq = {};
    const maps = table.metas.map(m => traitMap(m, types));
    maps.forEach(mp => Object.entries(mp).forEach(([t, v]) => { const k = t + '::' + v; freq[k] = (freq[k] || 0) + 1; }));
    let H = 0; Object.values(freq).forEach(c => { const p = c / table.n; H -= p * Math.log2(p); });
    const ic = mp => Object.entries(mp).reduce((s, [t, v]) => s - Math.log2((freq[t + '::' + v] || 1) / table.n), 0);
    table.or = { types, freq, H: H || 1, ic, scores: maps.map(ic) };
  }
  const o = table.or, mine = o.ic(traitMap(meta, o.types)) / o.H;
  const higher = o.scores.filter(x => x / o.H > mine + 1e-9).length;
  const lower = o.scores.filter(x => x / o.H < mine - 1e-9).length;
  const pct = Math.min(1, (lower + (table.n - lower - higher) / 2) / table.n);   // ties share the middle
  return {
    pct, higher, n: table.n,
    traits: ts.map(a => ({ type: a.trait_type ?? 'Trait', value: String(a.value), share: (table.freq[tkey(a)] || 1) / table.n }))
  };
}

// Builds the locked base record for one NFT. Level and form are applied later.
export async function makeFighter({ contract, tokenId, meta, image, images, collection, table, supply, mintedAt }) {
  if (isBrawlNft(contract)) { meta = { ...brawlMeta(tokenId), ...(meta?.name ? { name: meta.name } : {}) }; collection = 'Brawl Fighters'; table = null; }
  const d = await dna(contract, tokenId);
  const base = {};
  STATS.forEach((s, i) => (base[s] = 40 + (((d[i * 2] << 8) | d[i * 2 + 1]) % 21)));
  const { cls, byTraits } = pickClass(meta, d);
  const r = openRarity(meta, table);
  const skill = CLASSES[cls].skills[d[12] % 3];
  return {
    key: `${String(contract).toLowerCase()}:${tokenId}`,
    contract: String(contract).toLowerCase(), tokenId: String(tokenId),
    name: meta?.name || `#${tokenId}`, collection: collection || 'Unknown collection',
    image: image || '', images: images || [], demo: false, cls, classFromTraits: byTraits, skill,
    base, rarityBonus: 0, rarityPct: r.pct === null ? null : Math.round(r.pct * 100), traits: r.traits,
    p2: powerBits({ tokenId, rar: r, sample: table, supply, mintedAt }),
    dna: hex(d), level: 1, xp: 0, wins: 0, losses: 0, lockedAt: Date.now()
  };
}

// ---- Brawl Power v2 ----
// Every bonus comes from on-chain facts that don't need recent trading,
// so abandoned collections are not punished. All bonuses add up (max 30%)
// and lift every stat by the same share.
const cl = (v, a, b) => Math.max(a, Math.min(b, v));
const r1 = v => Math.round(v * 10) / 10;
const P = CONFIG.power;

// Locked per NFT: rarity and genesis now; veteran is added when the mint date is read.
export function powerBits({ tokenId, rar, sample, supply, mintedAt }) {
  const pct = rar?.pct ?? null;
  const out = { v: 2, rarity: pct === null ? 0 : r1(P.rarity * pct * pct), rarityPct: pct, rank: null, genesis: 0, veteran: 0, mintedAt: mintedAt || null };
  if (rar && rar.n && supply) out.rank = Math.max(1, Math.round((rar.higher / rar.n) * supply) + 1);
  const id = Number(tokenId);
  if (supply >= 20 && Number.isFinite(id) && id <= supply * 2) {
    const first = sample?.minId ?? 1;
    out.genesis = r1(P.genesis * cl(1 - (id - first) / (supply * P.genesisShare), 0, 1));
  }
  if (mintedAt) out.veteran = r1(P.veteran * cl((Date.now() - mintedAt) / (P.veteranDays * 864e5), 0, 1));
  return out;
}

// Per collection, refreshed weekly: OG, scarcity and community.
export function collectionBits({ launchedAt, supply, holders, topShare }) {
  const yr = launchedAt ? new Date(launchedAt).getUTCFullYear() : null;
  const og = yr === null ? 0 : yr <= 2023 ? P.og : yr === 2024 ? 3 : yr === 2025 ? 1 : 0;
  const s = supply || 0;
  const scarcity = !s ? 0 : s <= 500 ? 5 : s <= 1000 ? 4 : s <= 2500 ? 3 : s <= 5000 ? 2 : s <= 10000 ? 1 : 0;
  let community = holders ? r1(P.community * cl(Math.log10(holders) / Math.log10(P.communityFull), 0, 1)) : 0;
  const whale = topShare > 0.5 ? 4 : topShare > 0.25 ? 2 : 0;
  community = r1(Math.max(0, community - whale));
  return { og, scarcity, community, whale, launchedAt: launchedAt || null, supply: s || null, holders: holders || null, topShare: topShare ?? null, at: Date.now() };
}

export function powerParts(f, col) {
  if (!f.p2) return null;
  const c = col || {};
  const parts = [
    ['Rarity', f.p2.rarity, P.rarity],
    ['Genesis', f.p2.genesis, P.genesis],
    ['Veteran', f.p2.veteran, P.veteran],
    ['OG', c.og || 0, P.og],
    ['Scarcity', c.scarcity || 0, 5],
    ['Community', c.community || 0, P.community]
  ];
  const raw = parts.reduce((a, p) => a + p[1], 0);
  return { parts, raw: r1(raw), total: r1(Math.min(P.cap, raw)) };
}

export function finalStats(f, col) {
  // Brawl Fighters skip the collection power bonus: every copy of a fighter is the same, and only
  // its tier (the $BRAWL inside), its level and its stamina set an owned one apart.
  const pp = isBrawlNft(f.contract) ? null : powerParts(f, col);
  const bonus = (pp ? pp.total : (f.rarityBonus || 0)) + (f.stakeBonus || 0);   // stake tier: Brawl Fighters only
  const lvl = 1 + CONFIG.levelBonus * (Math.min(f.level, CONFIG.maxLevel) - 1);
  const out = {};
  STATS.forEach(s => (out[s] = Math.round(f.base[s] * CLASSES[f.cls].mod[s] * (1 + bonus / 100) * lvl)));
  out.power = STATS.reduce((a, s) => a + out[s], 0);
  out.bonus = bonus;
  return out;
}

// Cup score inside a collection: wins matter most, power breaks ties and
// lets strong NFTs show up before they have played much.
export const cupScore = n => (n.wins || 0) * CONFIG.cup.perWin + Math.round((n.power || 0) / CONFIG.cup.powerDiv);

// ---- Buyers this week (Cup display only: it no longer changes fighter stats) ----
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const median = a => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
export const fmtPLS = v => v === null ? '–' : v >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : v >= 1e3 ? Math.round(v / 1e3) + 'K' : Math.round(v) + '';

export function computeForm(sales, holders, supply, now = Date.now()) {
  const day = 864e5, t7 = now - 7 * day, t35 = now - 35 * day, t30 = now - 30 * day;
  const pair = x => x.id + '|' + [x.seller, x.buyer].sort().join('|');
  const seen = {}, wash = new Set();
  sales.forEach(x => { const k = pair(x); if (seen[k]) wash.add(k); seen[k] = 1; });
  const real = sales.filter(x => !wash.has(pair(x)) && !(x.price !== null && x.price < CONFIG.minSalePLS));
  const win = (a, b) => real.filter(x => x.ts >= a && x.ts < b);
  const buyers = (a, b) => new Set(win(a, b).map(x => x.buyer)).size;
  const recent = buyers(t7, now + 1), prior = buyers(t35, t7) / 4;
  const sold30 = win(t30, now + 1);
  const soldIds = new Set(sold30.map(x => x.id)).size;
  const sup = Math.max(1, supply || 0);
  const hype = recent === 0 && prior === 0 ? 0 : clamp(Math.round(((recent + 1) / (prior + 1) - 1) * 5), -10, 10);
  const unsold = clamp(1 - soldIds / sup, 0, 1);
  const loyalty = clamp(Math.round((unsold - 0.9) * 100), -10, 10);
  const spread = holders ? holders / sup : null;
  const community = spread === null ? 0 : clamp(Math.round((spread - 0.4) * 25), -10, 10);
  const rate = sold30.length / sup;
  const underdog = rate < 0.01 ? 10 : rate < 0.05 ? 5 : 0;
  const pNow = median(win(t7, now + 1).map(x => x.price).filter(p => p !== null));
  const pBefore = median(win(t35, t7).map(x => x.price).filter(p => p !== null));
  const momentum = pNow === null || pBefore === null ? 0 : clamp(Math.round((pNow / pBefore - 1) * 20), -10, 10);
  return {
    mods: { HP: community, ATK: momentum, DEF: loyalty, SPD: hype, CRIT: underdog },
    lines: [
      ['Hype', 'SPD', hype, `${recent} unique buyers this week vs ${prior.toFixed(1)} a week before`],
      ['Loyalty', 'DEF', loyalty, `${Math.round(unsold * 100)}% of supply not sold in 30 days`],
      ['Community', 'HP', community, spread === null ? 'Holder count not available' : `${holders} holders for ${sup} NFTs`],
      ['Underdog', 'CRIT', underdog, `${sold30.length} sales in 30 days`],
      ['Momentum', 'ATK', momentum, pNow === null || pBefore === null ? 'Not enough priced sales yet' : `Median sale ${fmtPLS(pNow)} PLS vs ${fmtPLS(pBefore)} PLS before`]
    ],
    sales: real.length, skipped: sales.length - real.length, recentBuyers: recent, at: now
  };
}
