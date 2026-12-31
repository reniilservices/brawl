// The Brawl House: the game's own fighters, the 369 Brawl Fighters NFTs (collection
// "Brawl Fighters"). They fight in practice, in offline Versus, and stand in for missing
// rivals in free tournaments. Fighter #n is always the same: same class, skill and look.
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
export const BOT_PLAYERS = ['Brawl House'];
export const HOUSE = { name: 'Brawl House', collection: 'Brawl Fighters', size: 369, contract: 'bot:brawl' };

// Demo NFTs let people try Brawl where a wallet can't be read (inside Claude,
// or with no wallet installed). They are clearly marked and never earn real $BRAWL.

export async function houseFighter(id, level = 1) {
  const c = BOT_COLLECTIONS[id % BOT_COLLECTIONS.length];   // flavour word only: shapes the class
  const f = await makeFighter({ contract: HOUSE.contract, tokenId: id, meta: { name: `Brawl #${id}`, attributes: [{ trait_type: 'Style', value: c.words[id % 3] }] }, collection: HOUSE.collection });
  f.level = Math.max(1, Math.min(10, level));
  return f;
}
async function botFighter(R, level, used) {
  let id; do { id = 1 + Math.floor(R() * HOUSE.size); } while (used.has(id)); used.add(id);
  const f = await houseFighter(id, level);
  f.rarityBonus = Math.round(R() * 100) / 10;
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
      const ids = new Set(); for (let n = 0; n < size; n++) fs.push(await botFighter(R, lvl, ids));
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
