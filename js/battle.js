// Deterministic 3v3 auto-battle. Same seed + same teams = same fight,
// so a server can replay and verify every result later.
import { CONFIG } from './config.js';

export function rng(seedStr) {
  let h = 1779033703 ^ seedStr.length;
  for (let i = 0; i < seedStr.length; i++) { h = Math.imul(h ^ seedStr.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const HP_MULT = 6;
const shortName = n => String(n).length > 18 ? String(n).slice(0, 17) + '…' : String(n);

// team: [{ f: fighterRecord, s: finalStats }]
export function simulate(teamA, teamB, seed) {
  const R = rng(seed);
  const units = [];
  [[teamA, 'A'], [teamB, 'B']].forEach(([team, side]) => team.forEach((m, i) => units.push({
    id: side + i, side, name: shortName(m.f.name), cls: m.f.cls, skill: m.f.skill, s: m.s,
    maxHp: m.s.HP * HP_MULT, hp: m.s.HP * HP_MULT, cd: 2 + Math.floor(R() * 2),
    wall: 0, taunt: 0, dodge: 0, stun: 0, defDown: 0
  })));
  const alive = side => units.filter(u => u.side === side && u.hp > 0);
  const foes = u => alive(u.side === 'A' ? 'B' : 'A');
  const events = [];
  const snap = () => Object.fromEntries(units.map(u => [u.id, Math.max(0, Math.round(u.hp))]));

  function pickTarget(u, list) {
    const taunter = list.find(x => x.taunt > 0);
    if (taunter) return taunter;
    if (u.cls === 'Warrior') return list.reduce((a, b) => (b.s.ATK > a.s.ATK ? b : a));
    if (u.cls === 'Assassin') return list.reduce((a, b) => (b.hp / b.maxHp < a.hp / a.maxHp ? b : a));
    return list[Math.floor(R() * list.length)];
  }
  function hit(u, t, mult, opts = {}) {
    if (t.dodge > 0 && !opts.sure) { t.dodge--; return { target: t.id, dmg: 0, dodged: true }; }
    if (!opts.sure && t.cls === 'Assassin' && R() < t.s.SPD / 1500) return { target: t.id, dmg: 0, dodged: true };
    const def = t.s.DEF * (t.defDown > 0 ? 0.7 : 1);
    let dmg = u.s.ATK * 1.2 * mult * (100 / (100 + def)) * (0.9 + R() * 0.2);
    const crit = opts.crit || R() < u.s.CRIT / 400;
    if (crit) dmg *= 1.6;
    if (t.wall > 0) dmg *= 0.4;
    dmg = Math.max(1, Math.round(dmg));
    t.hp -= dmg;
    return { target: t.id, dmg, crit, ko: t.hp <= 0 };
  }

  let round = 0;
  while (round < CONFIG.maxTurns && alive('A').length && alive('B').length) {
    round++;
    units.forEach(x => { if (x.defDown > 0) x.defDown--; });
    const order = units.filter(u => u.hp > 0).map(u => ({ u, k: u.s.SPD * (0.9 + R() * 0.2) })).sort((a, b) => b.k - a.k).map(x => x.u);
    for (const u of order) {
      if (u.hp <= 0) continue;
      const list = foes(u);
      if (!list.length) break;
      const ev = { round, actor: u.id, hits: [], text: '' };
      if (u.stun > 0) {
        u.stun--; ev.text = `${u.name} is stunned`;
      } else if (u.cd <= 0) {
        u.cd = 3; ev.skill = u.skill;
        const t = pickTarget(u, list);
        switch (u.skill) {
          case 'Haymaker': ev.hits.push(hit(u, t, 1.7)); break;
          case 'Fireball': ev.hits.push(hit(u, t, 1.8)); break;
          case 'Cleave': list.forEach(x => ev.hits.push(hit(u, x, 0.7))); break;
          case 'Pulse Nova': list.forEach(x => ev.hits.push(hit(u, x, 1.0))); break;
          case 'Rage Combo': for (let i = 0; i < 3 && t.hp > 0; i++) ev.hits.push(hit(u, t, 0.6)); break;
          case 'Double Tap': for (let i = 0; i < 2 && t.hp > 0; i++) ev.hits.push(hit(u, t, 0.8)); break;
          case 'Backstab': { const w = list.reduce((a, b) => (b.hp < a.hp ? b : a)); ev.hits.push(hit(u, w, 1.2, { crit: true, sure: true })); break; }
          case 'Ground Slam': list.forEach(x => { const h = hit(u, x, 0.8); if (!h.dodged && x.hp > 0 && R() < 0.3) { x.stun = 1; h.stun = true; } ev.hits.push(h); }); break;
          case 'Hex Bolt': { const h = hit(u, t, 1.2); if (!h.dodged) t.defDown = 2; ev.hits.push(h); break; }
          case 'Iron Wall': u.wall = 2; break;
          case 'Taunt': u.taunt = 2; break;
          case 'Smoke Step': u.dodge = 2; break;
        }
        ev.text = describe(u, ev, units);
      } else {
        u.cd--;
        ev.hits.push(hit(u, pickTarget(u, list), 1));
        ev.text = describe(u, ev, units);
      }
      if (u.wall > 0 && ev.skill !== 'Iron Wall') u.wall--;
      if (u.taunt > 0 && ev.skill !== 'Taunt') u.taunt--;
      ev.hp = snap();
      events.push(ev);
      if (!alive('A').length || !alive('B').length) break;
    }
  }
  const share = side => units.filter(u => u.side === side).reduce((a, u) => a + Math.max(0, u.hp) / u.maxHp, 0);
  let winner = !alive('B').length ? 'A' : !alive('A').length ? 'B' : share('A') >= share('B') ? 'A' : 'B';
  const dmgBy = {}, kos = {};
  events.forEach(e => e.hits.forEach(h => { dmgBy[e.actor] = (dmgBy[e.actor] || 0) + h.dmg; if (h.ko) kos[e.actor] = (kos[e.actor] || 0) + 1; }));
  const mvp = units.filter(u => u.side === winner).sort((a, b) => (dmgBy[b.id] || 0) - (dmgBy[a.id] || 0))[0];
  return {
    winner, rounds: round, events,
    units: units.map(u => ({ id: u.id, side: u.side, name: u.name, cls: u.cls, maxHp: u.maxHp })),
    mvp: mvp ? { id: mvp.id, name: mvp.name, dmg: dmgBy[mvp.id] || 0, kos: kos[mvp.id] || 0 } : null,
    timeout: round >= CONFIG.maxTurns
  };
}

function describe(u, ev, units) {
  const nm = id => units.find(x => x.id === id).name;
  if (ev.skill === 'Iron Wall') return `${u.name} raises Iron Wall`;
  if (ev.skill === 'Taunt') return `${u.name} taunts the other team`;
  if (ev.skill === 'Smoke Step') return `${u.name} vanishes in smoke`;
  const total = ev.hits.reduce((a, h) => a + h.dmg, 0);
  const crit = ev.hits.some(h => h.crit), ko = ev.hits.filter(h => h.ko).map(h => nm(h.target));
  const dodged = ev.hits.length && ev.hits.every(h => h.dodged);
  const who = ev.hits.length > 1 && new Set(ev.hits.map(h => h.target)).size > 1 ? 'everyone' : nm(ev.hits[0].target);
  let t = dodged ? `${nm(ev.hits[0].target)} dodges ${u.name}` : `${u.name}${ev.skill ? ' uses ' + ev.skill + ' on' : ' hits'} ${who} for ${total}${crit ? ', crit' : ''}`;
  if (ko.length) t += `. ${ko.join(', ')} knocked out`;
  return t;
}
