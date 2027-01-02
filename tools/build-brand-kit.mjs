// Brand kit v3 (2 Jan 2027): banners and the collection logo built from the pixel Brawl Fighters (nft/img/<id>.png,
// made by tools/pixel/brawl_pixels.py). Run that first.
// Writes brand/kit/*.html; screenshot to PNG with: python3 tools/shoot-brand-kit.py
import fs from 'fs';
const out = new URL('../brand/kit/', import.meta.url).pathname;
fs.mkdirSync(out, { recursive: true });
for (const f of ['anton.woff2', 'inter-800.woff2', 'inter-600.woff2']) fs.copyFileSync(new URL('../brand/collection/' + f, import.meta.url).pathname, out + f);
const coin = fs.readFileSync(new URL('../brand/brawl-token-512.png', import.meta.url).pathname).toString('base64');

// A fixed random order of the 369 ids, so the kit looks the same every time it's built.
let seed = 369; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const ids = Array.from({ length: 369 }, (_, i) => i + 1).sort(() => rnd() - 0.5);
const img = new URL('../nft/img/', import.meta.url).pathname;
const portrait = async (id, size) => `<img src="file://${img}${id}.png" width="${size}" height="${size}" alt="">`;

const fonts = `@font-face{font-family:Anton;src:url(anton.woff2) format('woff2')}@font-face{font-family:Inter;font-weight:800;src:url(inter-800.woff2) format('woff2')}@font-face{font-family:Inter;font-weight:600;src:url(inter-600.woff2) format('woff2')}`;
const base = `*{margin:0;box-sizing:border-box}body{background:#07060c;overflow:hidden}${fonts}
.grad{background:linear-gradient(90deg,#00def9,#0198ff 30%,#ac0ded 62%,#f40b74);-webkit-background-clip:text;background-clip:text;color:transparent}
.bar{position:absolute;left:0;right:0;bottom:0;height:6px;background:linear-gradient(90deg,#00def9,#ac0ded,#f40b74)}`;

// Tiled wall of portraits, slightly tilted, fading into the middle where the title sits.
async function wall(w, h, tile, start, fadeMid = true) {
  const cols = Math.ceil(w / tile) + 2, rows = Math.ceil(h / tile) + 2, cells = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const id = ids[(start + r * cols + c) % ids.length];
    cells.push(`<div style="left:${c * tile - tile / 3}px;top:${r * tile - tile / 3}px;width:${tile - 6}px;height:${tile - 6}px">${await portrait(id, tile - 6)}</div>`);
  }
  return `<div class="wall" style="position:absolute;inset:0">${cells.join('')}</div>
<div style="position:absolute;inset:0;background:${fadeMid ? `radial-gradient(ellipse 48% 62% at 50% 50%,rgba(7,6,12,.93) 0,rgba(7,6,12,.82) 45%,rgba(7,6,12,.25) 100%)` : 'rgba(7,6,12,.55)'}"></div>`;
}
const wallCss = `.wall div{position:absolute;overflow:hidden;box-shadow:0 0 0 3px #0b0716}.wall img{width:100%;height:100%;display:block;image-rendering:pixelated}`;

// 1. Brawl Fighters collection logo: #36 (the crowned Tank) in the gradient ring
fs.writeFileSync(out + 'fighters-logo.html', `<!doctype html><meta charset="utf-8"><style>${base}
.l{width:512px;height:512px;position:relative;display:grid;place-items:center;background:radial-gradient(circle at 50% 45%,#2a1550 0,#07060c 70%)}
.ring{position:absolute;inset:22px;border-radius:50%;padding:12px;background:linear-gradient(135deg,#00def9,#ac0ded,#f40b74)}
.ring i{display:block;width:100%;height:100%;border-radius:50%;overflow:hidden;background:#0b0716}
.ring img{width:100%;height:100%;display:block;image-rendering:pixelated}
</style><div class="l"><div class="ring"><i>${await portrait(36, 444)}</i></div></div>`);

// 2. Collection banners
async function fightersBanner(w, h) {
  return `<!doctype html><meta charset="utf-8"><style>${base}${wallCss}
.b{width:${w}px;height:${h}px;position:relative;overflow:hidden}
.t{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}
.t h1{font:400 ${Math.round(h * 0.25)}px/1 Anton,Impact,sans-serif;letter-spacing:2px;filter:drop-shadow(0 6px 24px rgba(0,0,0,.8))}
.t p{margin-top:${Math.round(h * 0.035)}px;font:800 ${Math.round(h * 0.056)}px Inter,sans-serif;color:#f3f0ff;text-shadow:0 2px 12px #000}.t p b{color:#00def9}
</style><div class="b">${await wall(w, h, Math.round(h * 0.34), 1)}
<div class="t"><h1 class="grad">BRAWL FIGHTERS</h1><p>369 fighters with <b>$BRAWL</b> inside · play free at <b>brawlonpulse.xyz</b></p></div><div class="bar"></div></div>`;
}
fs.writeFileSync(out + 'fighters-banner-1500x500.html', await fightersBanner(1500, 500));
fs.writeFileSync(out + 'fighters-banner-1400x350.html', await fightersBanner(1400, 350));

// 3. $BRAWL token banner (DexScreener header 1500x500, also fits X): coin + wordmark over the fighter wall
async function tokenBanner(w, h) {
  return `<!doctype html><meta charset="utf-8"><style>${base}${wallCss}
.b{width:${w}px;height:${h}px;position:relative;overflow:hidden}
.c{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:${Math.round(h * 0.09)}px}
.c img{width:${Math.round(h * 0.56)}px;height:${Math.round(h * 0.56)}px;filter:drop-shadow(0 10px 40px rgba(172,13,237,.6))}
.c h1{font:400 ${Math.round(h * 0.33)}px/.95 Anton,Impact,sans-serif;letter-spacing:3px;filter:drop-shadow(0 6px 24px rgba(0,0,0,.8))}
.c p{margin-top:${Math.round(h * 0.03)}px;font:800 ${Math.round(h * 0.058)}px Inter,sans-serif;color:#f3f0ff;text-shadow:0 2px 12px #000}
.c small{display:block;margin-top:${Math.round(h * 0.02)}px;font:600 ${Math.round(h * 0.045)}px Inter,sans-serif;color:#b9a8ff;letter-spacing:1px}
</style><div class="b">${await wall(w, h, Math.round(h * 0.3), 120)}
<div class="c"><img src="data:image/png;base64,${coin}" alt=""><div><h1 class="grad">$BRAWL</h1><p>Your PulseChain NFTs are fighters now.</p><small>THE BRAWL GAME TOKEN · BRAWLONPULSE.XYZ</small></div></div><div class="bar"></div></div>`;
}
fs.writeFileSync(out + 'token-banner-1500x500.html', await tokenBanner(1500, 500));
// 4. A square share picture (X posts, Telegram): 1200x1200 fighter wall with both names
fs.writeFileSync(out + 'share-1200.html', `<!doctype html><meta charset="utf-8"><style>${base}${wallCss}
.b{width:1200px;height:1200px;position:relative;overflow:hidden}
.t{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:18px}
.t img{width:260px;height:260px;filter:drop-shadow(0 10px 40px rgba(172,13,237,.6))}
.t h1{font:400 150px/1 Anton,Impact,sans-serif;letter-spacing:3px}.t p{font:800 44px Inter,sans-serif;color:#f3f0ff;text-shadow:0 2px 12px #000}.t p b{color:#00def9}
</style><div class="b">${await wall(1200, 1200, 200, 240)}
<div class="t"><img src="data:image/png;base64,${coin}" alt=""><h1 class="grad">BRAWL</h1><p>Every PulseChain NFT is a fighter.<br><b>brawlonpulse.xyz</b></p></div><div class="bar"></div></div>`);
// 5. Link preview (og:image) 1200x630
fs.writeFileSync(out + 'og-1200x630.html', `<!doctype html><meta charset="utf-8"><style>${base}${wallCss}
.b{width:1200px;height:630px;position:relative;overflow:hidden}
.t{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:10px}
.t h1{font:400 170px/1 Anton,Impact,sans-serif;letter-spacing:4px;filter:drop-shadow(0 6px 24px rgba(0,0,0,.8))}
.t p{font:800 40px Inter,sans-serif;color:#f3f0ff;text-shadow:0 2px 12px #000}.t p b{color:#00def9}
</style><div class="b">${await wall(1200, 630, 190, 60)}
<div class="t"><h1 class="grad">BRAWL</h1><p>Every PulseChain NFT is a fighter.</p><p style="font-size:30px"><b>369 pixel Brawl Fighters</b> · play free</p></div><div class="bar"></div></div>`);
console.log('kit pages written to', out);
