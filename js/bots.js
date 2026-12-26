// Starter fighters and computer-run opponents, until real players
// are matched through the server.
import { makeFighter, finalStats } from './stats.js';
import { rng } from './battle.js';

export const BOT_COLLECTIONS = [
  { name: 'Gray Visitors', words: ['laser', 'glow', 'cosmic'] },
  { name: 'Neon Peacocks', words: ['gold', 'armor', 'crown'] },
  { name: 'Shadow Ninjas', words: ['mask', 'shadow', 'katana'] },
  { name: 'Street Bums', words: ['bat', 'club', 'hood'] },
  { name: 'Mob Family', words: ['gun', 'vest', 'steel'] },
  { name: 'Saucer Crew', words: ['ice', 'halo', 'wings'] },
  { name: 'Hat Club', words: ['helmet', 'gem', 'fist'] }
];
const FIRST = ['Big', 'Lil', 'Saint', 'Doc', 'Ace', 'Kid', 'Mad', 'Slim', 'Iron', 'Lucky'];
const LAST = ['Hex', 'Pulse', 'Rook', 'Jab', 'Fang', 'Bolt', 'Moss', 'Dusk', 'Tusk', 'Volt'];
export const BOT_PLAYERS = ['SaucerKing', 'PeacockMaxi', 'HexHodler', 'FloorSweeper', 'PLSorBust', 'JpegJanitor', 'NodeRunner', 'DiamondPaws', 'BurnBaron', 'ValidatorVal'];

// Demo NFTs let people try Brawl where a wallet can't be read (inside Claude,
// or with no wallet installed). They are clearly marked and never earn real $BRAWL.
const DEMO = [
  { c: 'Neon Peacocks', name: 'Peacock #142', traits: [{ trait_type: 'Armor', value: 'Gold Armor' }, { trait_type: 'Eyes', value: 'Calm' }] },
  { c: 'Shadow Ninjas', name: 'Ninja #33', traits: [{ trait_type: 'Face', value: 'Mask' }, { trait_type: 'Weapon', value: 'Katana' }] },
  { c: 'Gray Visitors', name: 'Gray #808', traits: [{ trait_type: 'Eyes', value: 'Laser' }, { trait_type: 'Aura', value: 'Cosmic' }] },
  { c: 'Street Bums', name: 'Bum #1207', traits: [{ trait_type: 'Hand', value: 'Bat' }] }
];
export async function demoNFTs() {
  const out = [];
  for (const [i, d] of DEMO.entries()) {
    const f = await makeFighter({ contract: 'demo:' + d.c, tokenId: [142, 33, 808, 1207][i], meta: { name: d.name, attributes: d.traits }, collection: d.c });
    f.demo = true;
    out.push(f);
  }
  return out;
}

async function botFighter(R, level) {
  const c = BOT_COLLECTIONS[Math.floor(R() * BOT_COLLECTIONS.length)];
  const id = 1 + Math.floor(R() * 9999);
  const traits = [{ trait_type: 'Item', value: c.words[Math.floor(R() * c.words.length)] }];
  const f = await makeFighter({ contract: 'bot:' + c.name, tokenId: id, meta: { name: `${FIRST[Math.floor(R() * 10)]} ${LAST[Math.floor(R() * 10)]} #${id}`, attributes: traits }, collection: c.name });
  f.rarityBonus = Math.round(R() * 100) / 10;
  f.level = Math.max(1, Math.min(10, level));
  return f;
}

// Builds `count` opponent teams near the player's team power.
export async function botTeams(seed, count, myPower, myLevel, size = 3) {
  const R = rng(seed);
  const used = new Set(), teams = [];
  for (let t = 0; t < count; t++) {
    let best = null;
    for (let tries = 0; tries < 6; tries++) {
      const lvl = myLevel + Math.floor(R() * 3) - 1;
      const fs = [];
      for (let n = 0; n < size; n++) fs.push(await botFighter(R, lvl));
      const power = fs.reduce((a, f) => a + finalStats(f).power, 0);
      const gap = Math.abs(power - myPower);
      if (!best || gap < best.gap) best = { fs, power, gap };
      if (gap < myPower * 0.04) break;
    }
    // scale the team so it lands between 7% weaker and 2% stronger than the player
    const target = myPower * (0.93 + R() * 0.09), k = target / best.power;
    best.fs.forEach(f => { for (const s in f.base) f.base[s] = Math.max(30, Math.round(f.base[s] * k)); });
    best.power = best.fs.reduce((a, f) => a + finalStats(f).power, 0);
    let name; do { name = BOT_PLAYERS[Math.floor(R() * BOT_PLAYERS.length)]; } while (used.has(name) && used.size < BOT_PLAYERS.length);
    used.add(name);
    teams.push({ player: name, fighters: best.fs, power: best.power });
  }
  return teams;
}

// Simulated Collection Cup rivals: wins grow through the week.
export function cupRivals(week) {
  const now = new Date(), day = (now.getUTCDay() + 6) % 7, frac = (day + now.getUTCHours() / 24) / 7;
  const R = rng('cup:' + week);
  return BOT_COLLECTIONS.map(c => {
    const wins = Math.round((120 + R() * 380) * Math.max(0.05, frac));
    // a few of the collection's NFTs, ranked by wins (computer-run sample)
    let leftWins = wins; const nfts = [];
    for (let i = 0; i < 6 && leftWins > 0; i++) {
      const w = i === 5 ? leftWins : Math.max(1, Math.round(leftWins * (0.25 + R() * 0.2)));
      leftWins -= w;
      const id = 1 + Math.floor(R() * 9999);
      nfts.push({ key: `bot:${c.name}:${id}`, contract: 'bot:' + c.name, tokenId: String(id), name: `${c.name.split(' ')[1] || c.name} #${id}`, wins: w, dna: Array.from({ length: 32 }, () => Math.floor(R() * 256).toString(16).padStart(2, '0')).join(''), cls: ['Warrior', 'Tank', 'Assassin', 'Mage'][Math.floor(R() * 4)], image: '', power: 240 + Math.floor(R() * 90) });
    }
    return { name: c.name, wins, buyers: Math.round(R() * 40), bot: true, nfts };
  });
}
