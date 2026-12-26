// Punk-style fighter bodies drawn in SVG. The NFT's own picture is laid on top
// as the head (see brawler() in app.js), so every fighter keeps its real face.
// Poses: guard (fists up), punch (front arm out), kick (front leg up).
const JACKETS = ['#2a2140', '#33284f', '#3b2a6b', '#4a1f5c', '#2b2b3d', '#5a1438'];
const SKIN = ['#3b2a22', '#5a3825', '#7a4b2a', '#c68a5a', '#f1c79b', '#e0b48a'];
const PANTS = ['#1b3a8b', '#2a2a40', '#3a2a60', '#14467c'];
const INK = '#07060c';

export function bodySVG(dnaHex, cls, pose = 'guard', hints = {}, head = '') {
  const b = i => parseInt((dnaHex || '').slice(i * 2, i * 2 + 2), 16) || 0;
  const jacket = JACKETS[b(20) % JACKETS.length], skin = hints.skin || SKIN[b(21) % SKIN.length];
  const pants = PANTS[b(22) % PANTS.length], accent = hints.bg || ['#00def9', '#f40b74', '#d716df', '#0198ff'][b(23) % 4];
  const limb = (d, c, w = 13) => `<path d="${d}" stroke="${INK}" stroke-width="${w + 5}" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="${d}" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`;
  const fist = (x, y, r = 8) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${skin}" stroke="${INK}" stroke-width="3.5"/>${cls === 'Mage' ? `<circle cx="${x}" cy="${y}" r="${r + 6}" fill="none" stroke="#00def9" stroke-width="2.5" opacity=".8"/>` : ''}`;
  const boot = (x, y, dir = 1) => `<path d="M${x - 7 * dir} ${y - 6} h${17 * dir} q${5 * dir} 0 ${5 * dir} 6 h${-22 * dir} z" fill="${INK}"/>`;

  // joints per pose (facing right): shoulders 44/76,58 · hips 50/70,100
  const P = {
    guard: { rearArm: 'M48 60 L44 80 L64 66', rearFist: [66, 64], frontArm: 'M74 60 L90 76 L84 56', frontFist: [84, 54], rearLeg: 'M54 100 L42 128 L32 154', frontLeg: 'M68 100 L82 126 L90 154', boots: [[32, 156, -1], [92, 156, 1]] },
    punch: { rearArm: 'M48 60 L50 78 L66 62', rearFist: [68, 60], frontArm: 'M74 60 L96 61 L112 60', frontFist: [114, 60], rearLeg: 'M54 100 L38 126 L24 154', frontLeg: 'M68 100 L86 124 L96 154', boots: [[24, 156, -1], [98, 156, 1]] },
    kick: { rearArm: 'M48 60 L40 78 L58 64', rearFist: [60, 62], frontArm: 'M74 60 L86 74 L80 54', frontFist: [80, 52], rearLeg: 'M56 100 L54 128 L50 154', frontLeg: 'M68 100 L92 96 L116 88', boots: [[50, 156, -1]] }
  }[pose] || {};

  const gear = {
    Warrior: pose === 'punch' ? '' : `<path d="M${P.rearFist[0]} ${P.rearFist[1]} L${P.rearFist[0] - 14} ${P.rearFist[1] - 44}" stroke="${INK}" stroke-width="9" stroke-linecap="round"/><path d="M${P.rearFist[0]} ${P.rearFist[1]} L${P.rearFist[0] - 14} ${P.rearFist[1] - 44}" stroke="#c68a5a" stroke-width="5" stroke-linecap="round"/>`,
    Tank: `<path d="M34 56 q8 -12 22 -4 l-4 14 q-12 -4 -18 2z" fill="#c0c4d6" stroke="${INK}" stroke-width="3"/><path d="M54 70 h22 v18 q-11 6 -22 0z" fill="#c0c4d6" stroke="${INK}" stroke-width="3"/>`,
    Assassin: `<path d="M50 52 q-18 2 -34 -6 q10 10 30 14z" fill="${accent}" stroke="${INK}" stroke-width="3"/>`,
    Mage: ''
  }[cls] || '';

  const kickBoot = pose === 'kick' ? `<path d="M114 80 l8 -2 q4 6 -2 12 l-8 2z" fill="${INK}"/>` : '';
  return `<svg viewBox="0 0 128 160" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
<ellipse cx="62" cy="157" rx="40" ry="4" fill="${INK}" opacity=".45"/>
${limb(P.rearLeg, pants, 14)}${limb(P.rearArm, jacket)}${fist(...P.rearFist)}
${limb(P.frontLeg, pants, 14)}
${(P.boots || []).map(x => boot(...x)).join('')}${kickBoot}
<path d="M42 54 Q60 46 80 54 L78 102 Q60 108 46 102 Z" fill="${jacket}" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
<path d="M56 52 L60 74 L66 52" fill="#f3f0ff" stroke="${INK}" stroke-width="2.5"/>
<path d="M44 102 H78" stroke="#c0c4d6" stroke-width="3" stroke-dasharray="3 3"/>
<g fill="#c0c4d6">${[48, 52, 72, 76].map(x => `<circle cx="${x}" cy="${x < 60 ? 62 : 62}" r="1.8"/>`).join('')}<circle cx="74" cy="84" r="1.8"/><circle cx="48" cy="84" r="1.8"/></g>
<path d="M66 78 l6 -1 -4 8 6 -1 -9 12 3 -9 -5 1z" fill="${accent}" stroke="${INK}" stroke-width="1.5"/>
<path d="M40 56 l-4 -8 7 3 1 -8 5 7 3 -6 1 9z" fill="#c0c4d6" stroke="${INK}" stroke-width="2"/>
${gear}
${headSVG(head, skin)}
${limb(P.frontArm, jacket)}${fist(...P.frontFist)}
</svg>`;
}

// Drawn heads for the poster (in the body's coordinates, facing right).
function headSVG(kind, skin) {
  if (!kind) return '';
  const face = `<path d="M60 44 V54" stroke="${INK}" stroke-width="12" stroke-linecap="round"/><path d="M60 44 V54" stroke="${skin}" stroke-width="7" stroke-linecap="round"/>
<circle cx="61" cy="28" r="19" fill="${skin}" stroke="${INK}" stroke-width="4"/>`;
  if (kind === 'mohawk') return `${face}
<path d="M46 16 L50 -2 L56 12 L61 -6 L66 11 L72 -2 L74 16 Q61 8 46 16Z" fill="#d716df" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
<path d="M58 6 L61 -6 L64 6" fill="#00def9"/>
<path d="M62 22 L72 25 M62 22" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/><circle cx="69" cy="29" r="2.6" fill="${INK}"/>
<path d="M64 38 L76 36" stroke="${INK}" stroke-width="3" stroke-linecap="round"/><path d="M65 37 h10" stroke="#fff" stroke-width="1.5"/>
<circle cx="50" cy="30" r="3" fill="none" stroke="#c0c4d6" stroke-width="2"/>`;
  return `${face}
<path d="M40 22 Q44 4 62 6 Q78 8 80 20 Z" fill="#f40b74" stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"/><path d="M42 20 L28 24 L40 26 Z" fill="#f40b74" stroke="${INK}" stroke-width="3"/>
<path d="M58 25 H80 L78 32 H66 Z" fill="#00def9" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
<path d="M66 39 Q72 41 77 37" stroke="${INK}" stroke-width="3" fill="none" stroke-linecap="round"/>`;
}

// Home-screen poster: two original punk brawlers mid-fight, PulseChain colours.
export function posterSVG() {
  const place = (svg, x, y, w, flip) => {
    const inner = svg.replace('<svg viewBox="0 0 128 160" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">', `<svg x="0" y="0" width="${w}" height="${w * 1.25}" viewBox="0 0 128 160">`);
    return flip ? `<g transform="translate(${x + w} ${y}) scale(-1 1)">${inner}</g>` : `<g transform="translate(${x} ${y})">${inner}</g>`;
  };
  const star = (cx, cy, r1, r2, n) => Array.from({ length: n * 2 }, (_, i) => { const a = i / (n * 2) * Math.PI * 2, r = i % 2 ? r2 : r1; return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`; }).join(' ');
  const crowd = Array.from({ length: 16 }, (_, i) => { const x = 8 + i * 22.5, h = 10 + ((i * 7) % 9); return `<circle cx="${x}" cy="${190 - h - 9}" r="8"/><path d="M${x - 11} 200 Q${x} ${190 - h - 2} ${x + 11} 200Z"/>`; }).join('');
  return `<svg class="poster" viewBox="0 0 354 200" preserveAspectRatio="xMidYMid slice" width="100%" height="100%" role="img" aria-label="Two punk brawlers trading a punch and a kick">
<defs><linearGradient id="pg" x1="0" x2="1"><stop offset="0" stop-color="#00def9"/><stop offset=".5" stop-color="#ac0ded"/><stop offset="1" stop-color="#f40b74"/></linearGradient>
<radialGradient id="ps" cx=".52" cy=".42" r=".55"><stop offset="0" stop-color="#ac0ded" stop-opacity=".75"/><stop offset=".6" stop-color="#4736f8" stop-opacity=".25"/><stop offset="1" stop-color="#0b0716" stop-opacity="0"/></radialGradient></defs>
<rect width="354" height="200" fill="#0b0716"/><rect width="354" height="200" fill="url(#ps)"/>
<g stroke="url(#pg)" stroke-width="2" opacity=".35">${Array.from({ length: 18 }, (_, i) => { const a = i / 18 * Math.PI * 2; return `<path d="M${183 + 40 * Math.cos(a)} ${78 + 40 * Math.sin(a)} L${183 + 260 * Math.cos(a)} ${78 + 260 * Math.sin(a)}"/>`; }).join('')}</g>
<polygon points="${star(183, 74, 46, 24, 12)}" fill="#f40b74" opacity=".9"/><polygon points="${star(183, 74, 30, 15, 10)}" fill="#00def9"/>
<path d="M0 176 H354" stroke="url(#pg)" stroke-width="3"/>
${place(bodySVG('2b1f4a5a1438ffffffffffffffffffffffffffffffffffff0102030405', 'Warrior', 'punch', { bg: '#00def9', skin: '#c68a5a' }, 'mohawk'), 58, 22, 124)}
${place(bodySVG('5a1438331b3a8bffffffffffffffffffffffffffffffffff0201000302', 'Tank', 'kick', { bg: '#f40b74', skin: '#7a4b2a' }, 'cap'), 176, 22, 124, true)}
<text x="183" y="82" text-anchor="middle" font-family="Anton, Impact, sans-serif" font-size="22" fill="#fff" stroke="#07060c" stroke-width="4" paint-order="stroke" transform="rotate(-8 183 74)">POW!</text>
<g fill="#1a1230">${crowd}</g>
<g fill="#00def9" opacity=".7"><circle cx="40" cy="30" r="1.5"/><circle cx="310" cy="40" r="1.5"/><circle cx="290" cy="18" r="1"/><circle cx="70" cy="14" r="1"/></g>
</svg>`;
}
