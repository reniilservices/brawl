// 3D arena for replaying real battles. Each fighter is built automatically from
// its own NFT picture: pixel art becomes a voxel bust, drawn art an inflated
// cutout. The bust sits on an animated body (CC0 character by Tomás Laulhé,
// assets/fighter.glb) dressed in the NFT's colours and its class gear.
// Three.js and the body load only when a 3D battle is opened.
import { imageCandidates } from './images.js';
import { CONFIG } from './config.js';
import { fighterSVG, houseSVG, traitHints, colourIn, pixelUrl } from './art.js';

const CLS = { Warrior: '#00def9', Mage: '#ac0ded', Assassin: '#f40b74', Tank: '#4736f8' };
const RANGED = new Set(['Fireball', 'Pulse Nova', 'Hex Bolt']);
const AOE = new Set(['Cleave', 'Pulse Nova', 'Ground Slam']);
const BUST = 1.3;
let T = null, bodyGLTF = null;

// ---------- loading ----------
const script = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('Could not load ' + src)); document.head.append(s); });
async function three() {
  if (T) return T;
  if (!window.THREE) await script('js/vendor/three/three.min.js');
  if (!THREE.GLTFLoader) await script('js/vendor/three/GLTFLoader.js');
  if (!THREE.SkeletonUtils) await script('js/vendor/three/SkeletonUtils.js');
  T = THREE;
  bodyGLTF = await new Promise((ok, no) => new T.GLTFLoader().load('assets/fighter.glb', ok, undefined, no));
  return T;
}
export function webglOK() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}
const loadImg = (src, cors, ms = 7000) => new Promise((ok, no) => {
  const i = new Image(); if (cors) i.crossOrigin = 'anonymous'; i.referrerPolicy = 'no-referrer';
  const t = setTimeout(() => { i.src = ''; no(new Error('slow')); }, ms);
  i.onload = () => { clearTimeout(t); i.naturalWidth ? ok(i) : no(new Error('empty')); };
  i.onerror = () => { clearTimeout(t); no(new Error('failed')); };
  i.src = src;
});
const readable = img => { try { const c = document.createElement('canvas'); c.width = c.height = 2; const x = c.getContext('2d'); x.drawImage(img, 0, 0, 2, 2); x.getImageData(0, 0, 1, 1); return true; } catch { return false; } };
// The NFT's own picture, read through Brawl's image relay (supabase/functions/img), which
// returns it with the permission the page needs to read its pixels. Pictures stored in the
// token itself (data: addresses) need no relay. The relay is asked with fetch(), one address
// at a time and at high priority: a burst of image requests gets held back by the browser
// behind the page's other pictures and cancelled before it is even sent.
const relayPic = async (u, ms) => {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(CONFIG.imgRelay + encodeURIComponent(u), { signal: ctl.signal, priority: 'high', cache: 'force-cache' });
    if (!r.ok) throw new Error('relay ' + r.status);
    const blob = await r.blob(); if (!/^image\//.test(blob.type)) throw new Error('not an image');
    return await loadImg(URL.createObjectURL(blob), false, 5000);
  } finally { clearTimeout(t); }
};
const isBrawl = f => { const c = String(f.contract || '').toLowerCase(); return c === 'bot:brawl' || (!!CONFIG.brawlNft?.address && c === CONFIG.brawlNft.address.toLowerCase()); };
const artNotes = [];          // why pictures failed, for the fighter page and for debugging
async function artOf(f) {
  if (isBrawl(f)) { try { const img = await loadImg(pixelUrl(f.tokenId), false, 8000); if (readable(img)) return { img, own: true }; } catch { /* fall back below */ } }
  const urls = imageCandidates([...(f.images || []), f.image].filter(Boolean));
  const data = urls.filter(u => u.startsWith('data:')), web = urls.filter(u => /^https:/.test(u) && !(CONFIG.imgRelay && u.startsWith(CONFIG.imgRelay)));
  const why = [];
  for (const u of data) { try { const img = await loadImg(u, false, 4000); if (readable(img)) return { img, own: true }; why.push('stored picture locked'); } catch { why.push('stored picture broken'); } }
  const end = Date.now() + 15000;
  for (const u of web.slice(0, 3)) {
    const left = end - Date.now(); if (left < 1500) break;
    try {
      const img = CONFIG.imgRelay ? await relayPic(u, Math.min(8000, left)) : await loadImg(u, true, Math.min(8000, left));
      if (readable(img)) return { img, own: true };
      why.push('locked');
    } catch (e) { why.push((new URL(u).hostname) + ': ' + (e.name === 'AbortError' ? 'too slow' : e.message || 'failed')); }
  }
  artNotes.push({ name: f.name, why }); if (artNotes.length > 30) artNotes.shift();
  try { window.brawl3dNotes = artNotes; } catch {}
  // a real NFT whose picture can't be read gets the Brawl icon; computer fighters keep their portrait
  if (f.contract && !/^(bot|demo):/.test(String(f.contract))) { try { return { img: await loadImg('icons/icon-512.png', false), own: false, icon: true, why }; } catch {} }
  const svg = String(f.contract) === 'bot:brawl' ? houseSVG(f.dna || 'b'.repeat(64), 256, f.tokenId) : fighterSVG(f.dna || 'b'.repeat(64), f.cls || 'Warrior', 256, traitHints(f.traits));
  return { img: await loadImg('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg), false), own: false };
}

// ---------- reading the art ----------
function pixels(img, w) { const c = document.createElement('canvas'); c.width = c.height = w; const x = c.getContext('2d'); x.imageSmoothingEnabled = w < img.naturalWidth; x.drawImage(img, 0, 0, w, w); return x.getImageData(0, 0, w, w).data; }
function gridSize(img) {
  const W = Math.min(512, img.naturalWidth || 256), d = pixels(img, W);
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const n of [16, 24, 32, 48, 64]) {
    const s = W / n; let err = 0;
    for (let k = 0; k < 3000; k++) {
      const x = (rnd() * W) | 0, y = (rnd() * W) | 0, cx = ((Math.floor(x / s) + .5) * s) | 0, cy = ((Math.floor(y / s) + .5) * s) | 0;
      const a = (y * W + x) * 4, b = (cy * W + cx) * 4;
      err += Math.abs(d[a] - d[b]) + Math.abs(d[a + 1] - d[b + 1]) + Math.abs(d[a + 2] - d[b + 2]);
    }
    if (err / 3000 < 9) return n;
  }
  return 0;
}
function cells(img, n) {
  const W = n * Math.max(1, Math.round(Math.min(512, img.naturalWidth || 256) / n)), d = pixels(img, W), s = W / n, out = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = (((y + .5) * s | 0) * W + ((x + .5) * s | 0)) * 4; out.push([d[i], d[i + 1], d[i + 2], d[i + 3]]); }
  return out;
}
const diff = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
function cutout(col, n, tol) {
  const bg = new Uint8Array(n * n), q = [], seeds = [];
  for (let x = 0; x < n; x++) seeds.push(x);
  for (let y = 0; y < n; y++) seeds.push(y * n, y * n + n - 1);
  for (let i = 0; i < n * n; i++) if (col[i][3] < 128) bg[i] = 1;          // see-through pixels are background already
  const pal = []; for (const i of seeds) if (!bg[i] && !pal.some(p => diff(p, col[i]) < 20)) pal.push(col[i]);
  const near = i => pal.some(p => diff(p, col[i]) < tol * 1.2);
  for (const i of seeds) { bg[i] = 1; q.push(i); }
  while (q.length) {
    const i = q.pop(), x = i % n, y = (i / n) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= n || Y >= n) continue; const j = Y * n + X;
      if (!bg[j] && (diff(col[i], col[j]) < tol || near(j))) { bg[j] = 1; q.push(j); }
    }
  }
  const lab = new Int32Array(n * n).fill(-1); let best = -1, bestN = 0, id = 0;
  for (let s = 0; s < n * n; s++) {
    if (bg[s] || lab[s] >= 0) continue; let c = 0; const st = [s]; lab[s] = id;
    while (st.length) {
      const i = st.pop(), x = i % n, y = (i / n) | 0; c++;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= n || Y >= n) continue; const j = Y * n + X; if (!bg[j] && lab[j] < 0) { lab[j] = id; st.push(j); } }
    }
    if (c > bestN) { bestN = c; best = id; } id++;
  }
  const fg = new Uint8Array(n * n); for (let i = 0; i < n * n; i++) fg[i] = lab[i] === best ? 1 : 0;
  if (bestN < n * n * .05 || bestN > n * n * .97) for (let i = 0; i < n * n; i++) fg[i] = col[i][3] < 128 ? 0 : 1;
  return fg;
}
function rounded(n) {
  const fg = new Uint8Array(n * n), r = n * .2;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = Math.max(r - x, 0, x - (n - 1 - r)), dy = Math.max(r - y, 0, y - (n - 1 - r));
    fg[y * n + x] = dx * dx + dy * dy <= r * r ? 1 : 0;
  }
  return fg;
}
function distance(fg, n) {
  const d = new Float32Array(n * n); for (let i = 0; i < n * n; i++) d[i] = fg[i] ? 1e9 : 0;
  const at = (x, y) => x < 0 || y < 0 || x >= n || y >= n ? 0 : d[y * n + x];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = y * n + x; if (d[i]) d[i] = Math.min(d[i], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.41, at(x + 1, y - 1) + 1.41); }
  for (let y = n - 1; y >= 0; y--) for (let x = n - 1; x >= 0; x--) { const i = y * n + x; if (d[i]) d[i] = Math.min(d[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.41, at(x - 1, y + 1) + 1.41); }
  let m = 1; for (const v of d) m = Math.max(m, v); for (let i = 0; i < n * n; i++) d[i] /= m; return d;
}
function clothes(col, fg, n) {
  const count = (y0, y1) => { const m = new Map(); for (let y = Math.floor(n * y0); y < Math.floor(n * y1); y++) for (let x = 0; x < n; x++) { const i = y * n + x, c = col[i]; if (!fg[i] || c[0] + c[1] + c[2] < 60) continue; const k = c.slice(0, 3).map(v => v >> 5).join(); const t = m.get(k) || { n: 0, c }; t.n++; m.set(k, t); } return [...m.values()].sort((a, b) => b.n - a.n); };
  const bottom = count(.8, 1)[0], mid = count(.4, .7).slice(0, 3);
  return !bottom || mid.some(t => diff(t.c, bottom.c) < 80) ? null : bottom.c;
}

// ---------- the bust ----------
const srgb = c => new T.Color(c[0] / 255, c[1] / 255, c[2] / 255).convertSRGBToLinear();
function voxelBust(col, fg, n) {
  const dist = distance(fg, n), v = BUST / n, idx = []; for (let i = 0; i < n * n; i++) if (fg[i]) idx.push(i);
  const mat = new T.MeshStandardMaterial({ roughness: .55, metalness: .05 });
  const mesh = new T.InstancedMesh(new T.BoxGeometry(v, v, v), mat, idx.length);
  const m = new T.Matrix4(), q = new T.Quaternion(), p = new T.Vector3(), s = new T.Vector3();
  idx.forEach((i, k) => { const x = i % n, y = (i / n) | 0; p.set((x - n / 2 + .5) * v, (n / 2 - y - .5) * v, 0); s.set(1, 1, 1 + Math.round(Math.sqrt(dist[i]) * 6)); m.compose(p, q, s); mesh.setMatrixAt(k, m); mesh.setColorAt(k, srgb(col[i])); });
  mesh.castShadow = true; return { obj: mesh, mats: [mat] };
}
function cutoutBust(img, fg, n) {
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'); x.drawImage(img, 0, 0, S, S);
  const mc = document.createElement('canvas'); mc.width = mc.height = n; const mx = mc.getContext('2d'), md = mx.createImageData(n, n);
  for (let i = 0; i < n * n; i++) md.data[i * 4 + 3] = fg[i] ? 255 : 0; mx.putImageData(md, 0, 0);
  const big = document.createElement('canvas'); big.width = big.height = S; const bx = big.getContext('2d'); bx.drawImage(mc, 0, 0, S, S);
  const a = bx.getImageData(0, 0, S, S).data, im = x.getImageData(0, 0, S, S); for (let i = 0; i < S * S; i++) im.data[i * 4 + 3] = Math.min(im.data[i * 4 + 3], a[i * 4 + 3]); x.putImageData(im, 0, 0);
  const tex = new T.CanvasTexture(c); tex.encoding = T.sRGBEncoding; tex.anisotropy = 4;
  const dist = distance(fg, n), geo = new T.PlaneGeometry(BUST, BUST, n - 1, n - 1), pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.sqrt(dist[i]) * BUST * .18);
  geo.computeVertexNormals();
  const back = geo.clone(), bp = back.attributes.position; for (let i = 0; i < bp.count; i++) bp.setZ(i, -bp.getZ(i)); back.computeVertexNormals();
  const fm = new T.MeshStandardMaterial({ map: tex, alphaTest: .5, side: T.DoubleSide, roughness: .6 });
  const bm = new T.MeshStandardMaterial({ map: tex, alphaTest: .5, side: T.DoubleSide, roughness: .8, color: 0x4a4458 });
  const g = new T.Group(), f = new T.Mesh(geo, fm), b = new T.Mesh(back, bm); f.castShadow = b.castShadow = true; g.add(f, b);
  return { obj: g, mats: [fm, bm] };
}
const artCache = new Map();
async function buildArt(f) {
  const key = f.key || `${f.contract}:${f.tokenId}:${f.name}`;
  if (artCache.has(key)) return artCache.get(key);
  const p = (async () => {
    const { img, own, icon, why } = await artOf(f);
    const g = gridSize(img); let n = g, col, fg, mode;
    if (icon) { n = 96; col = cells(img, n); fg = Uint8Array.from(col, c => c[3] > 128 ? 1 : 0); mode = 'cutout'; }   // keep the whole icon
    else if (g) { col = cells(img, n); fg = cutout(col, n, 46); mode = 'voxel'; }
    else {
      n = 96; col = cells(img, n); fg = cutout(col, n, 30); mode = 'cutout';
      // a cut-out that kept too little, too much, or runs along the frame means a busy background:
      // use the whole picture as a rounded card instead
      let k = 0, edge = 0; for (let i = 0; i < n * n; i++) k += fg[i];
      for (let i = 0; i < n; i++) edge += fg[i] + fg[i * n] + fg[i * n + n - 1];
      let per = 0; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = y * n + x; if (fg[i] && (x === 0 || y === 0 || x === n - 1 || y === n - 1 || !fg[i - 1] || !fg[i + 1] || !fg[i - n] || !fg[i + n])) per++; }
      const share = k / (n * n), ragged = per * per / (4 * Math.PI * Math.max(1, k));
      if (own && (share < .2 || share > .9 || edge / (3 * n) > .45 || ragged > 3)) { fg = rounded(n); mode = 'card'; }
    }
    return { img, col, fg, n, mode, own, icon, why, shirt: clothes(col, fg, n) };
  })();
  artCache.set(key, p);
  p.then(a => { if (a.icon) setTimeout(() => artCache.get(key) === p && artCache.delete(key), 60000); }, () => artCache.delete(key));
  return p;
}

// ---------- gear from traits ----------
// Trait words that many collections share give the 3D body extra gear. No art is
// needed per collection: the NFT's own picture stays the head.
const RULES = [
  { re: /\bgold(en)?\b/, label: 'Gold armour', apply: st => { st.gold = true; } },
  { re: /diamond|crystal|\bice\b|frozen|frost/, label: 'Crystal fists', apply: st => { st.crystal = true; } },
  { re: /robot|cyborg|\bmech|android|armou?r|\bmetal|steel|chrome|titanium/, label: 'Steel plating', apply: st => { st.metal = true; } },
  { re: /boot|shoe|sneaker|footwear|\bfeet\b/, label: 'Boots', apply: (st, v) => { st.boots = colourIn(v) || st.boots || '#f3f0ff'; } },
  { re: /cape|cloak|wings?\b|\bking\b|queen|royal|crown/, label: 'Cape', apply: (st, v) => { st.cape = colourIn(v) || st.cape || '#ac0ded'; } },
  { re: /laser|fire|flame|blaze|lava|neon|electric|lightning|zombie|ghost|alien|toxic|glow/, label: 'Aura', apply: (st, v) => {
      st.aura = colourIn(v) || (/fire|flame|blaze|lava/.test(v) ? '#ff7a1a' : /laser/.test(v) ? '#ff2848' : /zombie|alien|toxic/.test(v) ? '#5dff6b' : /ghost/.test(v) ? '#e8f0ff' : '#00def9'); } },
  { re: /muscle|buff|ripped|\bstrong|brawny|beefy/, label: 'Muscles', apply: st => { st.bulk = true; } }
];
export function traitGear(traits) {
  const st = { labels: [] };
  for (const t of traits || []) {
    const type = String(t.type ?? t.trait_type ?? '').toLowerCase(), val = String(t.value ?? '').toLowerCase();
    if (!val || /^(none|no|nothing|null|-)$/.test(val) || /back|bg|sky|scene|setting/.test(type)) continue;
    for (const r of RULES) if (r.re.test(type + ' ' + val) && (r.label === 'Boots' || r.re.test(val) || /boot|shoe|foot|cape|cloak|wing/.test(type))) {
      r.apply(st, val); if (!st.labels.includes(r.label)) st.labels.push(r.label);
    }
  }
  return st;
}

// ---------- fighter ----------
function gear(cls, acc) {
  const g = new T.Group(), steel = new T.MeshStandardMaterial({ color: 0xdfe6ff, metalness: .8, roughness: .25 });
  if (cls === 'Warrior') { const bl = new T.Mesh(new T.BoxGeometry(.08, .9, .03), steel); bl.position.y = .5; const gd = new T.Mesh(new T.BoxGeometry(.3, .06, .08), acc); g.add(bl, gd); }
  if (cls === 'Mage') { const st = new T.Mesh(new T.CylinderGeometry(.03, .03, 1.4, 8), new T.MeshStandardMaterial({ color: 0x3a2a55 })); st.position.y = .25; const orb = new T.Mesh(new T.SphereGeometry(.12, 16, 12), new T.MeshStandardMaterial({ color: 0xac0ded, emissive: 0xac0ded, emissiveIntensity: 1.4 })); orb.position.y = .98; g.add(st, orb); }
  if (cls === 'Assassin') { const bl = new T.Mesh(new T.ConeGeometry(.05, .45, 4), steel); bl.position.y = .3; g.add(bl); }
  if (cls === 'Tank') { const sh = new T.Mesh(new T.CylinderGeometry(.38, .38, .07, 24), acc); sh.rotation.z = Math.PI / 2; g.add(sh); }
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return g;
}
function makeFighter(f, art, side) {
  const acc = new T.MeshStandardMaterial({ color: CLS[f.cls] || '#00def9', emissive: CLS[f.cls] || '#00def9', emissiveIntensity: .25, roughness: .4 });
  const sc = art.shirt || new T.Color(CLS[f.cls] || '#4736f8').getHexString().match(/../g).map(h => parseInt(h, 16) * .55);
  const st = traitGear(f.traits);
  const shirt = new T.MeshStandardMaterial({ color: srgb(sc), roughness: .6 }), pants = new T.MeshStandardMaterial({ color: srgb(sc.map(v => v * .35)), roughness: .7 });
  if (st.metal) { shirt.metalness = .5; shirt.roughness = .3; pants.metalness = .45; pants.roughness = .35; }
  if (st.gold) { shirt.color.set('#f2c230'); shirt.metalness = .45; shirt.roughness = .3; shirt.emissive.set('#4a3200'); shirt.emissiveIntensity = .6; }
  if (st.crystal) { acc.color.set('#8fe9ff'); acc.emissive.set('#3fd0ff'); acc.emissiveIntensity = .55; acc.metalness = .5; acc.roughness = .15; }
  const boots = st.boots ? new T.MeshStandardMaterial({ color: st.boots, roughness: .5, metalness: .2 }) : pants;
  const model = T.SkeletonUtils.clone(bodyGLTF.scene), mats = [acc, shirt, pants, boots];
  mats.forEach(m => { m.skinning = true; });          // three r128: skinned body parts need this
  let head = null, handR = null, handL = null, torsoBone = null, torsoPart = null;
  model.traverse(o => {
    if (o.isBone) {
      if (/^(Palm\d|Thumb)[LR]?$/.test(o.name.replace(/_\d+$/, ''))) o.scale.multiplyScalar(.55);   // smaller fists
      if (st.bulk && /^UpperArm[LR]$/.test(o.name.replace(/_\d+$/, ''))) o.scale.multiplyScalar(1.18);
      if (/^Torso(_\d+)?$/.test(o.name)) torsoBone = o;
      if (/^Head(_\d+)?$/.test(o.name)) head = o;
      if (/^Palm2R/.test(o.name) || (!handR && /^LowerArmR/.test(o.name))) handR = o;
      if (/^Palm2L/.test(o.name) || (!handL && /^LowerArmL/.test(o.name))) handL = o;
      return;
    }
    if (o.name === 'Head') { o.visible = false; return; }
    if (o.name === 'Torso') torsoPart = o;               // the body's own head; the NFT takes its place
    if (o.isMesh) { o.castShadow = true; o.material = /Foot/.test(o.name) ? boots : /Leg/.test(o.name) ? pants : /Hand/.test(o.name) ? acc : shirt; }
  });
  // fit the body to 2.3 units tall (its own head included, which is hidden)
  const box = new T.Box3().setFromObject(model), h = box.max.y - box.min.y || 1;
  const root = new T.Group(), body = new T.Group(); body.add(model); root.add(body);
  model.scale.multiplyScalar(2.3 / h); model.position.y = -box.min.y * 2.3 / h;
  root.updateMatrixWorld(true);
  const bust = art.mode === 'voxel' ? voxelBust(art.col, art.fg, art.n) : cutoutBust(art.img, art.fg, art.n);
  mats.push(...bust.mats);
  // add obj to bone so that, in the rest pose, it faces forward, is `size` big and sits `lift` above the bone
  const attach = (bone, obj, size, lift = new T.Vector3()) => {
    const ws = bone.getWorldScale(new T.Vector3()).x || 1, wq = bone.getWorldQuaternion(new T.Quaternion()).invert();
    obj.quaternion.copy(wq); obj.scale.setScalar(size / ws); obj.position.copy(lift.applyQuaternion(wq).multiplyScalar(1 / ws)); bone.add(obj);
  };
  if (head) attach(head, bust.obj, 1, new T.Vector3(0, BUST * .3, .05));
  else { bust.obj.position.y = 2.3; body.add(bust.obj); }
  // gear is rigid, so it gets its own copy of the accent material: sharing one with the
  // skinned hands makes three r128 draw the hands in the T-pose
  const accGear = acc.clone(); accGear.skinning = false; mats.push(accGear);
  const hand = f.cls === 'Tank' ? handL : handR;
  if (hand) attach(hand, gear(f.cls, accGear), 1);
  if (f.cls === 'Assassin' && handL) attach(handL, gear('Assassin', accGear), 1);
  if (st.cape && torsoBone) {
    const g = new T.PlaneGeometry(.75, 1.2, 4, 6); g.translate(0, -.6, 0);
    const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setX(i, p.getX(i) * (1 + Math.max(0, -y) * .3)); p.setZ(i, -.08 * Math.max(0, -y) ** 1.4); }
    g.computeVertexNormals();
    const cm = new T.MeshStandardMaterial({ color: st.cape, side: T.DoubleSide, roughness: .7 }); mats.push(cm);
    const cape = new T.Mesh(g, cm); cape.castShadow = true;
    attach(torsoBone, cape, 1); root.updateMatrixWorld(true);
    cape.position.copy(torsoBone.worldToLocal(new T.Vector3(0, 1.62, -.26)));   // top edge behind the shoulders
  }
  // the NFT picture as a framed badge on the chest, so every fighter is easy to tell apart
  if (torsoBone && torsoPart) {
    root.updateMatrixWorld(true);
    const tb = new T.Box3().setFromObject(torsoPart), size = Math.min(.6, (tb.max.x - tb.min.x) * .74);
    const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d');
    x.fillStyle = CLS[f.cls] || '#00def9'; x.fillRect(0, 0, S, S);
    x.fillStyle = '#07060c'; x.fillRect(12, 12, S - 24, S - 24);
    x.imageSmoothingEnabled = art.mode !== 'voxel'; x.drawImage(art.img, 18, 18, S - 36, S - 36);
    const tex = new T.CanvasTexture(c); tex.encoding = T.sRGBEncoding; tex.anisotropy = 4;
    const bm = new T.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: .35, roughness: .5 });
    mats.push(bm);
    const badge = new T.Mesh(new T.PlaneGeometry(size, size), bm);
    attach(torsoBone, badge, 1); root.updateMatrixWorld(true);
    badge.position.copy(torsoBone.worldToLocal(new T.Vector3((tb.min.x + tb.max.x) / 2, tb.min.y + (tb.max.y - tb.min.y) * .58, tb.max.z + .012)));
  }
  let aura = null;
  if (st.aura) {
    aura = new T.Group();
    const ring = new T.Mesh(new T.RingGeometry(.55, .75, 48), new T.MeshBasicMaterial({ color: st.aura, transparent: true, opacity: .55, blending: T.AdditiveBlending, side: T.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = .03; aura.add(ring);
    const N = 26, pg = new T.BufferGeometry(), pp = new Float32Array(N * 3); for (let i = 0; i < N; i++) { const a = Math.random() * 6.28, r = .35 + Math.random() * .45; pp.set([Math.cos(a) * r, Math.random() * 2.4, Math.sin(a) * r], i * 3); }
    pg.setAttribute('position', new T.BufferAttribute(pp, 3));
    aura.add(new T.Points(pg, new T.PointsMaterial({ color: st.aura, size: .09, transparent: true, opacity: .9, blending: T.AdditiveBlending, depthWrite: false })));
    aura.userData.tick = (dt) => { ring.rotation.z += dt * .8; for (let i = 0; i < N; i++) { let y = pp[i * 3 + 1] + dt * (.6 + (i % 5) * .12); if (y > 2.6) y = 0; pp[i * 3 + 1] = y; } pg.attributes.position.needsUpdate = true; };
    root.add(aura);
  }
  const mixer = new T.AnimationMixer(model), acts = {};
  bodyGLTF.animations.forEach(c => { acts[c.name] = mixer.clipAction(c); });
  const fighter = { f, root, body, bust: bust.obj, mats, mixer, acts, side, cur: null, ko: false, mode: art.mode, own: art.own, gear: st.labels, aura };
  play(fighter, 'Idle'); mixer.update(0);          // start in the idle pose, never the T-pose
  return fighter;
}
function play(fi, name, { once = false, fade = .15, speed = 1 } = {}) {
  const a = fi.acts[name]; if (!a) return 0;
  a.reset(); a.timeScale = speed; a.setLoop(once ? T.LoopOnce : T.LoopRepeat); a.clampWhenFinished = once;
  if (fi.cur && fi.cur !== a) a.crossFadeFrom(fi.cur, fade, false);
  a.play(); fi.cur = a;
  return a.getClip().duration / speed;
}

// ---------- arena ----------

// ---------- arena backgrounds ----------
// Each theme: sky, fog, lights, a floor texture, props around the ring and drifting particles.
export const THEMES = {
  neon: { name: 'Neon Void', sky: ['#07060c', '#07060c'], fog: 0x07060c, hemi: [0x8f86c8, 0x0a0612, .6], rim: [0x00def9, 0xf40b74], ring: 0xac0ded,
    floor: { base: '#120d20', line: 'rgba(120,100,200,.18)', edge: ['#00def9', '#0198ff', '#4736f8', '#ac0ded', '#d716df', '#f40b74'] }, dust: { color: 0x6a5cff, vy: 0, n: 200, size: .06 } },
  sunset: { name: 'Synth Sunset', sky: ['#1a0533', '#ff5e8a'], fog: 0x2a0a40, hemi: [0xffa0d0, 0x200830, .7], rim: [0xff5e8a, 0x7b2cff], ring: 0xff5e8a,
    floor: { base: '#14062a', line: 'rgba(255,60,200,.35)', grid: true, edge: ['#ffd23d', '#ff8a3d', '#ff5e8a', '#d716df'] }, dust: { color: 0xffc0e0, vy: 0, n: 80, size: .05 }, props: 'sunset' },
  city: { name: 'Pulse City', sky: ['#02030a', '#0b1a3a'], fog: 0x050a1a, hemi: [0x7fa8ff, 0x050510, .55], rim: [0x00def9, 0xffd23d], ring: 0x00def9,
    floor: { base: '#0d0f16', line: 'rgba(0,222,249,.22)', edge: ['#00def9', '#0198ff', '#00def9'] }, dust: { color: 0x9ad8ff, vy: -1.6, n: 260, size: .035 }, props: 'city' },
  lava: { name: 'Magma Pit', sky: ['#0a0202', '#3a0a02'], fog: 0x1a0402, hemi: [0xff8a50, 0x100000, .55], rim: [0xff3d00, 0xffa000], ring: 0xff5a1f,
    floor: { base: '#1a0f0c', line: 'rgba(255,90,30,.55)', cracks: true, edge: ['#ffd23d', '#ff8a3d', '#f9040c'] }, dust: { color: 0xff7a1a, vy: 1.2, n: 160, size: .08 }, props: 'lava' },
  frost: { name: 'Frost Peak', sky: ['#0c1a33', '#6fb8e6'], fog: 0x6f9fc4, fogNear: 12, hemi: [0xdff4ff, 0x2a4060, .62], rim: [0x9ef7ff, 0xc0a8ff], ring: 0x9ef7ff,
    floor: { base: '#9cc6e2', line: 'rgba(40,90,150,.4)', ice: true, edge: ['#ffffff', '#9ef7ff', '#c0a8ff'] }, dust: { color: 0xffffff, vy: -1.1, n: 320, size: .07 }, props: 'frost' },
  temple: { name: 'Jungle Temple', sky: ['#03120a', '#0f3a22'], fog: 0x082214, hemi: [0xb8ffb0, 0x051008, .6], rim: [0x2bd67b, 0xffd23d], ring: 0x2bd67b,
    floor: { base: '#3a3a30', line: 'rgba(20,20,10,.45)', tiles: true, edge: ['#2bd67b', '#a3e635', '#ffd23d'] }, dust: { color: 0xd8ff6a, vy: .3, n: 90, size: .09, blink: true }, props: 'temple' }
};
export const THEME_IDS = Object.keys(THEMES);

function skyTexture([top, bottom], theme) {
  const c = document.createElement('canvas'); c.width = 16; c.height = 512; const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 512); g.addColorStop(0, top); g.addColorStop(.62, bottom); g.addColorStop(1, top); x.fillStyle = g; x.fillRect(0, 0, 16, 512);
  const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; return t;
}
function floorTexture(f) {
  const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d');
  x.fillStyle = f.base; x.fillRect(0, 0, 512, 512); x.strokeStyle = f.line; x.lineWidth = 2;
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  if (f.grid) { for (let i = 0; i <= 512; i += 32) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 512); x.stroke(); x.beginPath(); x.moveTo(0, i); x.lineTo(512, i); x.stroke(); } }
  else if (f.tiles) { for (let yy = 0; yy < 512; yy += 48) for (let xx = (yy / 48) % 2 ? -24 : 0; xx < 512; xx += 48) { x.fillStyle = `rgba(${90 + rnd() * 40},${90 + rnd() * 30},${70},.35)`; x.fillRect(xx + 2, yy + 2, 44, 44); x.strokeRect(xx + 2, yy + 2, 44, 44); } }
  else if (f.cracks) { x.shadowColor = '#ff5a1f'; x.shadowBlur = 12; x.lineWidth = 3; for (let k = 0; k < 26; k++) { let px = rnd() * 512, py = rnd() * 512; x.beginPath(); x.moveTo(px, py); for (let j = 0; j < 6; j++) { px += (rnd() - .5) * 70; py += (rnd() - .5) * 70; x.lineTo(px, py); } x.stroke(); } x.shadowBlur = 0; }
  else if (f.ice) { for (let k = 0; k < 40; k++) { x.beginPath(); const px = rnd() * 512, py = rnd() * 512; x.moveTo(px, py); x.lineTo(px + (rnd() - .5) * 120, py + (rnd() - .5) * 120); x.stroke(); } const g = x.createRadialGradient(256, 256, 20, 256, 256, 256); g.addColorStop(0, 'rgba(255,255,255,.5)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 512, 512); }
  else { for (let r = 40; r < 256; r += 36) { x.beginPath(); x.arc(256, 256, r, 0, 7); x.stroke(); } for (let a = 0; a < 24; a++) { x.beginPath(); x.moveTo(256, 256); x.lineTo(256 + 250 * Math.cos(a / 24 * 6.283), 256 + 250 * Math.sin(a / 24 * 6.283)); x.stroke(); } }
  const gr = x.createLinearGradient(0, 0, 512, 0); f.edge.forEach((s, i) => gr.addColorStop(i / Math.max(1, f.edge.length - 1), s));
  x.strokeStyle = gr; x.lineWidth = 10; x.beginPath(); x.arc(256, 256, 240, 0, 7); x.stroke();
  const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; return t;
}
function buildStage(scene, id) {
  const th = THEMES[id], ticks = [];
  scene.background = new T.Color(th.fog);
  scene.fog = new T.Fog(th.fog, th.fogNear || 14, 34);
  const sky = new T.Mesh(new T.SphereGeometry(40, 24, 16), new T.MeshBasicMaterial({ map: skyTexture(th.sky), side: T.BackSide, fog: false, depthWrite: false }));
  scene.add(sky);
  scene.add(new T.HemisphereLight(th.hemi[0], th.hemi[1], th.hemi[2]));
  const key = new T.DirectionalLight(0xffffff, id === 'frost' ? .9 : 1.1); key.position.set(3, 9, 6); key.castShadow = true; key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7 }); scene.add(key);
  const rc = new T.PointLight(th.rim[0], 1.5, 16); rc.position.set(-6, 3, -2); const rp = new T.PointLight(th.rim[1], 1.5, 16); rp.position.set(6, 3, -2); scene.add(rc, rp);
  const dark = new T.Color(th.floor.base).multiplyScalar(.6);
  const floor = new T.Mesh(new T.CylinderGeometry(7, 7.3, .4, 64), [new T.MeshStandardMaterial({ color: dark, roughness: .9 }), new T.MeshStandardMaterial({ map: floorTexture(th.floor), roughness: id === 'frost' ? .25 : .75, metalness: id === 'frost' ? .2 : 0 }), new T.MeshStandardMaterial({ color: dark })]);
  floor.position.y = -.2; floor.receiveShadow = true; scene.add(floor);
  const ring = new T.Mesh(new T.TorusGeometry(7.15, .05, 8, 96), new T.MeshStandardMaterial({ color: th.ring, emissive: th.ring, emissiveIntensity: 1.5 })); ring.rotation.x = Math.PI / 2; scene.add(ring);
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const around = (n, r0, r1, fn) => { for (let i = 0; i < n; i++) { const a = Math.PI * (1.05 + .9 * i / Math.max(1, n - 1)) + (rnd() - .5) * .15, r = r0 + rnd() * (r1 - r0); fn(Math.cos(a) * r, Math.sin(a) * r, i); } };   // behind the ring, in view
  const P = th.props;
  if (P === 'sunset') {
    const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'); const g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, '#ffd23d'); g.addColorStop(1, '#ff2d8a'); x.fillStyle = g; x.beginPath(); x.arc(128, 128, 124, 0, 7); x.fill();
    x.globalCompositeOperation = 'destination-out'; for (let k = 0; k < 7; k++) x.fillRect(0, 140 + k * 17, 256, 4 + k * 1.6);
    const tx = new T.CanvasTexture(c); tx.encoding = T.sRGBEncoding;
    const sun = new T.Mesh(new T.PlaneGeometry(14, 14), new T.MeshBasicMaterial({ map: tx, transparent: true, fog: false, depthWrite: false })); sun.position.set(0, 7, -30); scene.add(sun);
    const mm = new T.MeshStandardMaterial({ color: 0x24073f, emissive: 0x3a0a5c, emissiveIntensity: .4, flatShading: true });
    around(9, 17, 22, (px, pz) => { const m = new T.Mesh(new T.ConeGeometry(3 + rnd() * 3, 4 + rnd() * 5, 4), mm); m.position.set(px, 1.5, pz); m.rotation.y = rnd() * 3; scene.add(m); });
  } else if (P === 'city') {
    const win = document.createElement('canvas'); win.width = 64; win.height = 128; const x = win.getContext('2d'); x.fillStyle = '#0a0d18'; x.fillRect(0, 0, 64, 128);
    for (let yy = 4; yy < 124; yy += 8) for (let xx = 4; xx < 60; xx += 8) if (rnd() < .45) { x.fillStyle = ['#00def9', '#ffd23d', '#f40b74', '#ffffff'][(rnd() * 4) | 0]; x.fillRect(xx, yy, 4, 4); }
    const wt = new T.CanvasTexture(win); wt.encoding = T.sRGBEncoding;
    around(16, 14, 24, (px, pz) => { const h = 4 + rnd() * 12, w = 1.5 + rnd() * 2.5; const b = new T.Mesh(new T.BoxGeometry(w, h, w), new T.MeshStandardMaterial({ color: 0x0a0d18, emissive: 0xffffff, emissiveMap: wt, emissiveIntensity: .9 })); b.position.set(px, h / 2 - .4, pz); b.rotation.y = rnd(); scene.add(b); });
  } else if (P === 'lava') {
    const rm = new T.MeshStandardMaterial({ color: 0x1a0c08, roughness: 1, flatShading: true });
    around(12, 10, 16, (px, pz) => { const r = new T.Mesh(new T.DodecahedronGeometry(.8 + rnd() * 1.6, 0), rm); r.position.set(px, .2, pz); r.rotation.set(rnd() * 3, rnd() * 3, 0); scene.add(r); });
    const lava = new T.Mesh(new T.RingGeometry(7.4, 30, 48), new T.MeshBasicMaterial({ color: 0xff4a10, fog: true })); lava.rotation.x = -Math.PI / 2; lava.position.y = -.35; scene.add(lava);
    ticks.push((dt, now) => { lava.material.color.setHSL(.03 + Math.sin(now / 900) * .01, 1, .45 + Math.sin(now / 600) * .06); });
  } else if (P === 'frost') {
    const im = new T.MeshStandardMaterial({ color: 0xbfe9ff, emissive: 0x4aa8ff, emissiveIntensity: .25, transparent: true, opacity: .85, roughness: .1, metalness: .3, flatShading: true });
    around(14, 9.5, 15, (px, pz) => { const h = 1.5 + rnd() * 4; const c = new T.Mesh(new T.ConeGeometry(.4 + rnd() * .6, h, 5), im); c.position.set(px, h / 2 - .3, pz); c.rotation.z = (rnd() - .5) * .4; scene.add(c); });
    const snow = new T.Mesh(new T.RingGeometry(7.4, 30, 48), new T.MeshStandardMaterial({ color: 0xbcd8ec, roughness: .9 })); snow.rotation.x = -Math.PI / 2; snow.position.y = -.38; scene.add(snow);
  } else if (P === 'temple') {
    const sm = new T.MeshStandardMaterial({ color: 0x5a5a48, roughness: .95, flatShading: true }), lm = new T.MeshStandardMaterial({ color: 0x1f6b35, roughness: 1, flatShading: true });
    around(8, 9.5, 11, (px, pz, i) => { const h = 3 + rnd() * 3; const p = new T.Mesh(new T.CylinderGeometry(.45, .55, h, 8), sm); p.position.set(px, h / 2 - .3, pz); scene.add(p);
      const cap = new T.Mesh(new T.BoxGeometry(1.4, .35, 1.4), sm); cap.position.set(px, h - .2, pz); scene.add(cap); });
    around(14, 14, 22, (px, pz) => { const t = new T.Mesh(new T.IcosahedronGeometry(1.6 + rnd() * 2, 0), lm); t.position.set(px, 1 + rnd() * 3, pz); scene.add(t); });
  }
  // drifting particles
  const D = th.dust, dg = new T.BufferGeometry(), dp = new Float32Array(D.n * 3);
  for (let i = 0; i < D.n; i++) { dp[i * 3] = (Math.random() - .5) * 26; dp[i * 3 + 1] = Math.random() * 10; dp[i * 3 + 2] = -6 - Math.random() * 10 + (D.vy ? 12 * Math.random() : 0); }
  dg.setAttribute('position', new T.BufferAttribute(dp, 3));
  const dm = new T.PointsMaterial({ color: D.color, size: D.size, transparent: true, opacity: .8, depthWrite: false, blending: id === 'frost' ? T.NormalBlending : T.AdditiveBlending });
  scene.add(new T.Points(dg, dm));
  if (D.vy || D.blink) ticks.push((dt, now) => {
    if (D.vy) { for (let i = 0; i < D.n; i++) { let y = dp[i * 3 + 1] + D.vy * dt * (.6 + (i % 7) * .1); if (y > 10) y = 0; if (y < 0) y = 10; dp[i * 3 + 1] = y; dp[i * 3] += Math.sin(now / 1000 + i) * dt * .2; } dg.attributes.position.needsUpdate = true; }
    if (D.blink) dm.opacity = .45 + Math.sin(now / 400) * .35;
  });
  return { id, name: th.name, tick: (dt, now) => ticks.forEach(f => f(dt, now)) };
}

export async function makeArena(units, opts = {}) {
  await three();
  const el = document.createElement('div'); el.className = 'a3d';
  el.innerHTML = '<div class="a3d-fx"></div>';
  const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio)); renderer.outputEncoding = T.sRGBEncoding;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
  el.prepend(renderer.domElement);
  const scene = new T.Scene();
  const cam = new T.PerspectiveCamera(36, 1, .1, 100), camBase = new T.Vector3(0, 3.6, 9.2), look = new T.Vector3(0, 1.3, 0);
  const stage = buildStage(scene, opts.theme && THEMES[opts.theme] ? opts.theme : THEME_IDS[Math.floor(Math.random() * THEME_IDS.length)]);
  // sparks
  const SP = 70, spG = new T.BufferGeometry(), spP = new Float32Array(SP * 3), spC = new Float32Array(SP * 3), spV = [];
  spG.setAttribute('position', new T.BufferAttribute(spP, 3)); spG.setAttribute('color', new T.BufferAttribute(spC, 3));
  const spM = new T.PointsMaterial({ size: .15, vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false, opacity: 0 });
  scene.add(new T.Points(spG, spM)); let spT = 9;
  const sparks = (at, colA = 0x00def9, colB = 0xf40b74) => { const a = new T.Color(colA), b = new T.Color(colB); for (let i = 0; i < SP; i++) { spP.set([at.x, at.y, at.z], i * 3); const c = Math.random() < .5 ? a : b; spC.set([c.r, c.g, c.b], i * 3); spV[i] = [(Math.random() - .5) * 7, Math.random() * 5, (Math.random() - .5) * 7]; } spG.attributes.color.needsUpdate = true; spT = 0; };

  // fighters: team A on the left, team B on the right
  const arts = await Promise.all(units.map(u => buildArt(u.f).catch(() => null)));
  const U = {};
  const bySide = s => units.filter(u => u.id[0] === s);
  units.forEach((u, k) => {
    if (!arts[k]) return;
    const fi = makeFighter(u.f, arts[k], u.id[0]), list = bySide(u.id[0]), idx = list.indexOf(u), n = list.length;
    const dir = u.id[0] === 'A' ? 1 : -1, z = n === 1 ? 0 : (idx - (n - 1) / 2) * 2.2;
    fi.home = new T.Vector3(-dir * (2.9 - Math.abs(z) * .15), 0, z); fi.dir = dir; fi.face = dir * .85;
    fi.root.position.copy(fi.home); fi.root.rotation.y = fi.face; fi.maxHp = u.maxHp; fi.hp = u.maxHp;
    scene.add(fi.root); U[u.id] = fi;
    const bar = document.createElement('div'); bar.className = 'a3d-hp ' + (dir > 0 ? 'a' : 'b'); bar.innerHTML = '<i></i>'; el.append(bar); fi.bar = bar;
  });

  // helpers
  const tweens = []; let shake = 0, speed = 1, alive = true;
  const tween = (ms, fn, ease = p => p) => new Promise(r => tweens.push({ t: performance.now(), ms: ms / speed, fn, ease, r }));
  const wait = ms => new Promise(r => setTimeout(r, ms / speed));
  const inout = p => p < .5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2, out = p => 1 - (1 - p) * (1 - p);
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const headPos = fi => fi.bust.getWorldPosition(new T.Vector3());
  const toScreen = v => { const p = v.clone().project(cam); return [(p.x + 1) / 2 * 100, (1 - p.y) / 2 * 100]; };
  // popups stack upwards on the same fighter instead of overlapping, and stay clear of the fight caption
  const popup = (fi, text, cls = '') => { const v = headPos(fi); v.y += .9; const [x, y] = toScreen(v); fi.pops = (fi.pops || 0) + 1; const lane = fi.pops - 1;
    const d = document.createElement('div'); d.className = 'a3d-pop ' + cls; d.textContent = text; d.style.left = x + '%'; d.style.top = Math.max(24, y - lane * 9) + '%';
    el.querySelector('.a3d-fx').append(d); setTimeout(() => { d.remove(); fi.pops = Math.max(0, fi.pops - 1); }, 1000); };
  const flash = fi => { fi.mats.forEach(m => { if (m.userData.e == null) { m.userData.e = m.emissive.getHex(); m.userData.i = m.emissiveIntensity; } m.emissive.setHex(0xffffff); m.emissiveIntensity = 1; }); setTimeout(() => fi.mats.forEach(m => { m.emissive.setHex(m.userData.e); m.emissiveIntensity = m.userData.i; }), 90); };
  const setHp = hp => Object.entries(hp || {}).forEach(([id, v]) => { const fi = U[id]; if (fi) { fi.hp = v; fi.bar.firstChild.style.width = Math.max(0, v / fi.maxHp * 100) + '%'; } });
  const faceTo = (fi, p) => { const d = p.clone().sub(fi.root.position); fi.root.rotation.y = Math.atan2(d.x, d.z); };
  const aura = (fi, color) => { const m = new T.Mesh(new T.TorusGeometry(.8, .06, 8, 48), new T.MeshBasicMaterial({ color, transparent: true, blending: T.AdditiveBlending })); m.rotation.x = Math.PI / 2; m.position.copy(fi.root.position).setY(.1); scene.add(m); return tween(700, p => { m.scale.setScalar(1 + p * 1.6); m.material.opacity = 1 - p; m.position.y = .1 + p * 1.6; }).then(() => scene.remove(m)); };
  const bolt = async (from, to, color) => { const m = new T.Mesh(new T.SphereGeometry(.16, 14, 10), new T.MeshBasicMaterial({ color })); const a = headPos(from), b = headPos(to); a.y -= .4; b.y -= .4; scene.add(m); await tween(300, p => { m.position.lerpVectors(a, b, p); m.position.y += Math.sin(p * Math.PI) * .6; }); scene.remove(m); };

  function impact(h) {
    const t = U[h.target]; if (!t) return;
    if (h.dodged) { popup(t, 'DODGE', 'miss'); play(t, 'Jump', { once: true, speed: 1.6 * speed }); setTimeout(() => !t.ko && play(t, 'Idle'), 650 / speed); return; }
    flash(t); sparks(headPos(t)); popup(t, (h.crit ? 'CRIT ' : '') + h.dmg, h.crit ? 'crit' : ''); shake = h.crit ? .45 : .22;
    if (h.stun) setTimeout(() => popup(t, 'STUNNED', 'miss'), 250 / speed);
    const hx = t.home.x; tween(200, p => { if (!t.ko) t.root.position.x = hx - t.dir * .4 * Math.sin(p * Math.PI); });
    if (h.ko) { t.ko = true; if (t.aura) t.aura.visible = false; setTimeout(() => play(t, 'Death', { once: true, speed: 1.3 }), 120 / speed); t.bar.classList.add('ko'); }
  }
  async function act(ev) {
    const a = U[ev.actor]; if (!a || a.ko) return;
    if (!ev.hits.length) {
      if (ev.skill) { popup(a, ev.skill, 'skill'); play(a, 'Yes', { once: true, speed: 1.4 * speed }); await aura(a, ev.skill === 'Iron Wall' ? 0x00def9 : ev.skill === 'Taunt' ? 0xf40b74 : 0xac0ded); }
      else popup(a, 'STUNNED', 'miss');
      if (!a.ko) play(a, 'Idle'); return;
    }
    if (ev.skill) popup(a, ev.skill, 'skill');
    const targets = [...new Set(ev.hits.map(h => h.target))].map(id => U[id]).filter(Boolean), t0 = targets[0];
    const ranged = a.f.cls === 'Mage' || RANGED.has(ev.skill);
    const group = (ms = 110) => ev.hits.reduce((p, h, i) => p.then(() => { impact(h); return i < ev.hits.length - 1 ? wait(ms) : null; }), Promise.resolve());
    if (ranged) {
      faceTo(a, t0.root.position); play(a, 'Punch', { once: true, speed: 1.5 * speed });
      await wait(220);
      await Promise.all(targets.map(t => bolt(a, t, ev.skill === 'Hex Bolt' ? 0x00def9 : 0xac0ded)));
      await group();
      await wait(150); if (!a.ko) { a.root.rotation.y = a.face; play(a, 'Idle'); }
      return;
    }
    const spot = AOE.has(ev.skill) ? new T.Vector3(a.dir * -.6, 0, 0) : t0.root.position.clone().add(new T.Vector3(-t0.dir * -1.15, 0, 0));
    faceTo(a, spot); play(a, 'Running', { speed: 1.4 * speed });
    const from = a.root.position.clone();
    await tween(300, p => a.root.position.lerpVectors(from, spot, p), inout);
    faceTo(a, t0.root.position); play(a, 'Punch', { once: true, speed: 1.8 * speed });
    await wait(200);
    if (AOE.has(ev.skill)) { aura(a, 0xf40b74); shake = .35; }
    await group();
    await wait(120);
    play(a, 'Running', { speed: 1.4 * speed }); faceTo(a, a.home);
    await tween(280, p => a.root.position.lerpVectors(spot, a.home, p), inout);
    a.root.rotation.y = a.face; play(a, 'Idle');
  }

  // loop
  const ro = new ResizeObserver(() => { const w = el.clientWidth || 1, h = el.clientHeight || 1; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); const hf = 2 * Math.atan(Math.tan(cam.fov * Math.PI / 360) * cam.aspect); camBase.z = Math.max(9.2, (cam.aspect < 1 ? 3.7 : 4.5) / Math.tan(hf / 2)); camBase.y = 3.6 + (camBase.z - 9.2) * .2; });
  ro.observe(el);
  const clock = new T.Clock(); let raf = 0;
  const v = new T.Vector3();
  function frame(now) {
    if (!alive) return;
    const dt = Math.min(.05, clock.getDelta());
    for (let i = tweens.length - 1; i >= 0; i--) { const w = tweens[i], p = Math.min(1, (now - w.t) / w.ms); w.fn(w.ease(p)); if (p >= 1) { tweens.splice(i, 1); w.r(); } }
    Object.values(U).forEach(fi => {
      fi.mixer.update(dt); fi.aura?.userData.tick(dt);
      v.copy(fi.root.position); v.y += 2.75; const [x, y] = toScreen(v); fi.bar.style.left = x + '%'; fi.bar.style.top = y + '%';
    });
    if (spT < .7) { spT += dt; for (let i = 0; i < SP; i++) { spV[i][1] -= 9 * dt; spP[i * 3] += spV[i][0] * dt; spP[i * 3 + 1] += spV[i][1] * dt; spP[i * 3 + 2] += spV[i][2] * dt; } spG.attributes.position.needsUpdate = true; spM.opacity = Math.max(0, 1 - spT / .7); }
    stage.tick(dt, now);
    shake *= .88; cam.position.copy(camBase); if (shake > .002 && !calm) { cam.position.x += (Math.random() - .5) * shake; cam.position.y += (Math.random() - .5) * shake; }
    cam.lookAt(look); renderer.render(scene, cam); raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  let queue = Promise.resolve();
  return {
    el,
    theme: stage.id, themeName: stage.name,
    fighters: U,
    // plays one battle event; hp is the event's hp snapshot
    play(ev, s = 1) { speed = s; queue = queue.then(() => act(ev)).catch(() => {}).then(() => setHp(ev.hp)); return queue; },
    // jump straight to a state (used by Skip): KO everyone at 0 HP
    sync(hp) { tweens.length = 0; setHp(hp); Object.values(U).forEach(fi => { fi.root.position.copy(fi.home); fi.root.rotation.y = fi.face; if (fi.hp <= 0 && !fi.ko) { fi.ko = true; fi.bar.classList.add('ko'); play(fi, 'Death', { once: true, speed: 3 }); } }); },
    end(winner) { Object.values(U).forEach(fi => { if (fi.side === winner && !fi.ko) play(fi, 'Dance'); }); },
    destroy() { alive = false; cancelAnimationFrame(raf); ro.disconnect(); renderer.dispose(); renderer.forceContextLoss?.(); el.remove(); }
  };
}

// ---------- single fighter viewer (fighter page) ----------
// Drag to spin, wheel to zoom, buttons to try the moves.
export async function makeViewer(f) {
  await three();
  const art = await buildArt(f);
  const el = document.createElement('div'); el.className = 'v3d';
  const renderer = new T.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio)); renderer.outputEncoding = T.sRGBEncoding;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
  const cv = renderer.domElement; cv.setAttribute('aria-label', `3D view of ${f.name}. Drag sideways to spin.`); cv.setAttribute('role', 'img');
  el.append(cv);
  const scene = new T.Scene(); scene.background = new T.Color(0x07060c);
  const cam = new T.PerspectiveCamera(34, 1, .1, 50); let dist = 5.2;
  scene.add(new T.HemisphereLight(0x8f86c8, 0x0a0612, .65));
  const key = new T.DirectionalLight(0xffffff, 1.15); key.position.set(2.5, 6, 5); key.castShadow = true; key.shadow.mapSize.set(1024, 1024); Object.assign(key.shadow.camera, { left: -3, right: 3, top: 4, bottom: -2 }); scene.add(key);
  const rc = new T.PointLight(0x00def9, 1.3, 10); rc.position.set(-3, 2.5, -1.5); const rp = new T.PointLight(0xf40b74, 1.3, 10); rp.position.set(3, 2.5, -1.5); scene.add(rc, rp);
  const disc = new T.Mesh(new T.CylinderGeometry(1.6, 1.7, .16, 48), new T.MeshStandardMaterial({ color: 0x120d20, roughness: .8 })); disc.position.y = -.08; disc.receiveShadow = true; scene.add(disc);
  const ring = new T.Mesh(new T.TorusGeometry(1.65, .035, 8, 64), new T.MeshStandardMaterial({ color: 0xac0ded, emissive: 0xac0ded, emissiveIntensity: 1.5 })); ring.rotation.x = Math.PI / 2; scene.add(ring);
  const fi = makeFighter(f, art, 'A'); scene.add(fi.root);
  const MOVES = [['Idle', 'Idle'], ['Punch', 'Punch'], ['Jump', 'Jump'], ['Wave', 'Wave'], ['Dance', 'Dance'], ['KO', 'Death']];
  const how = art.mode === 'voxel' ? `Voxel figure from ${art.n}×${art.n} pixel art` : !art.own ? null : art.mode === 'card' ? 'Rounded card of the NFT picture (its background is too busy to cut out)' : 'Inflated cutout of the NFT picture';
  const how2 = how || (art.icon ? `Brawl icon (this NFT's picture couldn't be loaded${art.why?.length ? ': ' + art.why.slice(0, 2).join('; ').replace(/[<>&]/g, '') : ''})` : 'Brawl portrait');
  const info = document.createElement('div'); info.className = 'v3d-info';
  info.innerHTML = `<div class="v3d-moves">${MOVES.map(([l, c]) => `<button type="button" class="chip" data-move="${c}">${l}</button>`).join('')}</div><p class="muted">${how2}${fi.gear.length ? ' · Gear from traits: <b>' + fi.gear.join(', ') + '</b>' : ''} · Drag to spin</p>`;
  el.append(info);
  let back = 0;
  info.addEventListener('click', e => {
    const b = e.target.closest('[data-move]'); if (!b) return; const c = b.dataset.move; clearTimeout(back);
    if (c === 'Idle' || c === 'Dance') { play(fi, c); return; }
    const d = play(fi, c, { once: true }); if (c !== 'Death') back = setTimeout(() => play(fi, 'Idle', { fade: .25 }), d * 1000 + 150);
    else back = setTimeout(() => play(fi, 'Idle', { fade: .4 }), d * 1000 + 1200);
  });
  // spin and zoom
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let yaw = -.35, drag = null, idleAt = 0;
  cv.style.touchAction = 'pan-y';
  cv.addEventListener('pointerdown', e => { drag = { x: e.clientX, yaw }; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', e => { if (drag) { yaw = drag.yaw + (e.clientX - drag.x) * .012; idleAt = performance.now(); } });
  const up = () => { drag = null; idleAt = performance.now(); }; cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', e => { e.preventDefault(); dist = Math.max(3.6, Math.min(8, dist + Math.sign(e.deltaY) * .4)); }, { passive: false });
  const ro = new ResizeObserver(() => { const w = el.clientWidth || 1, h = cv.clientHeight || 1; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); });
  ro.observe(el);
  const clock = new T.Clock(); let raf = 0, alive = true;
  function frame(now) {
    if (!alive) return;
    const dt = Math.min(.05, clock.getDelta());
    if (!drag && !calm && now - idleAt > 2500) yaw += dt * .45;
    fi.root.rotation.y = yaw; fi.mixer.update(dt); fi.aura?.userData.tick(dt);
    cam.position.set(0, 1.85 + (dist - 5.2) * .1, dist); cam.lookAt(0, 1.5, 0);
    renderer.render(scene, cam); raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);
  return { el, gear: fi.gear, fighter: fi, destroy() { alive = false; cancelAnimationFrame(raf); clearTimeout(back); ro.disconnect(); renderer.dispose(); renderer.forceContextLoss?.(); el.remove(); } };
}
