// Writes brand/collection/*.html: the Brawl Fighters collection logo (512x512) and banners (1500x500, 1400x350)
// for marketplaces. Each page draws real Brawl Fighter eggs from their DNA, as the game does.
// Screenshot them to PNG with contracts/test/shoot-collection.py.
import fs from 'fs';
import { dna, hex } from '../js/stats.js';
import { houseSVG } from '../js/art.js';
const out = new URL('../brand/collection/', import.meta.url).pathname;
fs.mkdirSync(out, { recursive: true });
const egg = async (id, size) => houseSVG(hex(await dna('bot:brawl', id)), size, id);
const fonts = `@font-face{font-family:Anton;src:url(anton.woff2) format('woff2')}@font-face{font-family:Inter;font-weight:800;src:url(inter-800.woff2) format('woff2')}@font-face{font-family:Inter;font-weight:600;src:url(inter-600.woff2) format('woff2')}`;
const base = `*{margin:0;box-sizing:border-box}body{background:#07060c;overflow:hidden}${fonts}
.grad{background:linear-gradient(90deg,#00def9,#0198ff 30%,#ac0ded 62%,#f40b74);-webkit-background-clip:text;background-clip:text;color:transparent}`;

// Logo: one fighter egg in a glowing ring
const logo = `<!doctype html><meta charset="utf-8"><style>${base}
.l{width:512px;height:512px;position:relative;display:grid;place-items:center;background:radial-gradient(circle at 50% 45%,#2a1550 0,#07060c 70%)}
.ring{position:absolute;inset:26px;border-radius:50%;padding:10px;background:linear-gradient(135deg,#00def9,#ac0ded,#f40b74)}
.ring i{display:block;width:100%;height:100%;border-radius:50%;background:#0b0716;overflow:hidden}
.ring svg{width:100%;height:100%}
</style><div class="l"><div class="ring"><i>${await egg(7, 440)}</i></div></div>`;
fs.writeFileSync(out + 'logo.html', logo);

// Banner: a row of eggs behind the title
async function banner(w, h, ids) {
  const eggs = await Promise.all(ids.map(id => egg(id, Math.round(h * 0.62))));
  const gap = w / (ids.length + 0.2);
  return `<!doctype html><meta charset="utf-8"><style>${base}
.b{width:${w}px;height:${h}px;position:relative;overflow:hidden;background:radial-gradient(ellipse at 50% 120%,#3b0d5c 0,#07060c 65%)}
.rays{position:absolute;inset:0;background:repeating-conic-gradient(from 0deg at 50% 110%,rgba(172,13,237,.10) 0 6deg,transparent 6deg 14deg)}
.row{position:absolute;left:0;right:0;bottom:-${Math.round(h * 0.06)}px;height:${Math.round(h * 0.62)}px}
.row div{position:absolute;bottom:0;width:${Math.round(h * 0.62)}px;height:${Math.round(h * 0.62)}px;border-radius:18px;overflow:hidden;opacity:.55;box-shadow:0 0 0 3px #0b0716}
.row svg{width:100%;height:100%}
.t{position:absolute;left:0;right:0;top:${Math.round(h * 0.12)}px;text-align:center}
.t h1{font:400 ${Math.round(h * 0.26)}px/1 Anton,Impact,sans-serif;letter-spacing:2px;text-shadow:0 6px 30px rgba(0,0,0,.6)}
.t p{margin-top:${Math.round(h * 0.03)}px;font:800 ${Math.round(h * 0.055)}px Inter,sans-serif;color:#f3f0ff;letter-spacing:.5px;text-shadow:0 2px 12px #000}
.t p b{color:#00def9}
.bar{position:absolute;left:0;right:0;bottom:0;height:6px;background:linear-gradient(90deg,#00def9,#ac0ded,#f40b74)}
</style><div class="b"><div class="rays"></div>
<div class="row">${eggs.map((s, i) => `<div style="left:${Math.round(gap * (i + 0.1) + (gap - h * 0.62) / 2)}px;transform:translateY(${(i % 2) * Math.round(h * 0.08)}px) rotate(${(i % 3 - 1) * 5}deg)">${s}</div>`).join('')}</div>
<div class="t"><h1 class="grad">BRAWL FIGHTERS</h1><p>369 fighters with <b>$BRAWL</b> inside · play free at <b>brawlonpulse.xyz</b></p></div><div class="bar"></div></div>`;
}
fs.writeFileSync(out + 'banner-1500x500.html', await banner(1500, 500, [3, 7, 12, 42, 69, 101, 222, 369]));
fs.writeFileSync(out + 'banner-1400x350.html', await banner(1400, 350, [3, 7, 12, 42, 69, 101, 222, 300, 369]));
console.log('wrote', fs.readdirSync(out).join(', '));
