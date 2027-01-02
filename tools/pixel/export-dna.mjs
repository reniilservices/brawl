// Writes tools/pixel/fighters.json: id -> class, skill and DNA for all 369 Brawl Fighters (same as the game and metadata).
import fs from 'fs';
import { houseFighter } from '../../js/bots.js';
const out = [];
for (let id = 1; id <= 369; id++) { const f = await houseFighter(id, 1); out.push({ id, cls: f.cls, skill: f.skill, dna: f.dna }); }
fs.writeFileSync(new URL('./fighters.json', import.meta.url).pathname, JSON.stringify(out));
console.log(out.slice(0, 3), out.reduce((m, f) => (m[f.cls] = (m[f.cls] || 0) + 1, m), {}));
