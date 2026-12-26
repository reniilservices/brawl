// Scheduled tournaments: one every 3 hours, starting 00:00 UTC (8 a day).
// Hour 1: entries open. Hour 2: 3 rounds, 20 minutes apart. Hour 3: cooldown.
// Every entry that fits into a pod of 4 is matched; leftovers are refunded.
import { CONFIG } from './config.js';
import { rng, simulate } from './battle.js';
import { botTeams } from './bots.js';
import { finalStats } from './stats.js';

const H = 36e5;
export const CYCLE = 3 * H;
export const ROUND_GAP = 20 * 60e3;

export function tourneyAt(now = Date.now()) {
  const id = Math.floor(now / CYCLE), start = id * CYCLE;
  const t = now - start;
  const phase = t < H ? 'entry' : t < 2 * H ? 'play' : 'cooldown';
  return {
    id, start, phase,
    entryEnds: start + H, playStarts: start + H, playEnds: start + 2 * H, nextStart: start + CYCLE,
    roundAt: r => start + H + r * ROUND_GAP,           // round r (0–2) result unlocks
    roundsOpen: phase === 'entry' ? 0 : phase === 'cooldown' ? 3 : Math.min(3, 1 + Math.floor((t - H) / ROUND_GAP))
  };
}
export const tourneyById = id => tourneyAt(id * CYCLE + 1);

export function today(now = Date.now()) {
  const day = Math.floor(now / 864e5) * 864e5;
  return Array.from({ length: 8 }, (_, i) => tourneyAt(day + i * CYCLE + 1));
}

// Simulated size of the field until real players are online. Grows through the entry window.
export function field(id, myEntries, tier = '', now = Date.now()) {
  const T = tourneyById(id), R = rng('field:' + id + ':' + tier);
  const scale = tier === 'gold' ? 0.4 : tier === 'silver' ? 0.7 : 1;
  const full = Math.round((24 + Math.floor(R() * 150)) * scale);
  const frac = now >= T.entryEnds ? 1 : Math.max(0.05, (now - T.start) / (T.entryEnds - T.start));
  const total = Math.round(full * frac) + myEntries;
  const pods = Math.floor(total / CONFIG.podSize), unmatched = total - pods * CONFIG.podSize;
  return { total, pods, unmatched };
}

// Whether one of your entries landed among the leftovers (decided when entries close).
export function isUnmatched(id, entryIndex, myEntries, tier = '') {
  const f = field(id, myEntries, tier, tourneyById(id).entryEnds);
  if (!f.unmatched) return false;
  return rng(`left:${id}:${tier}:${entryIndex}`)() < f.unmatched / f.total;
}

// Builds the pod for one entry and plays all 3 rounds (deterministic).
export async function playPod(id, entry) {
  const me = { player: 'You', snap: entry.snap, power: entry.power };
  const lvl = Math.max(1, Math.round(entry.snap.reduce((a, m) => a + m.f.level, 0) / entry.snap.length));
  const bots = await botTeams(`pod:${id}:${entry.eid}`, 3, entry.power, lvl, entry.snap.length);
  const teams = [me, ...bots.map(b => ({ player: b.player, power: b.power, snap: b.fighters.map(f => ({ f, s: finalStats(f) })) }))];
  const schedule = [[[0, 1], [2, 3]], [[0, 2], [1, 3]], [[0, 3], [1, 2]]];
  const pts = [0, 0, 0, 0], wins = [0, 0, 0, 0], rounds = [];
  schedule.forEach((ms, r) => {
    const out = ms.map(([a, b]) => {
      const res = simulate(teams[a].snap, teams[b].snap, `t:${id}:${entry.eid}:r${r}:${a}v${b}`);
      const w = res.winner === 'A' ? a : b, l = w === a ? b : a;
      pts[w] += 3; pts[l] += 1; wins[w]++;
      return { a, b, w, res };
    });
    rounds.push({ matches: out, pts: [...pts], wins: [...wins] });
  });
  const rank = [0, 1, 2, 3].sort((a, b) => pts[b] - pts[a] || wins[b] - wins[a] || a - b);
  return { teams, rounds, rank, place: rank.indexOf(0), payout: CONFIG.token.podPayout[rank.indexOf(0)] };
}
