// Draws a fighter portrait from its DNA, used for demo NFTs, bots
// and any NFT whose own image is missing or broken ("lost art").
const BG = ['#00def9', '#0198ff', '#4736f8', '#ac0ded', '#d716df', '#f40b74', '#7311c8', '#1da6ee'];
const SKIN = ['#3b2a22', '#5a3825', '#7a4b2a', '#c68a5a', '#f1c79b', '#9ef7ff', '#e8d6ff', '#ffd0e6'];

// Colour words found in an NFT's traits, so a lost-art portrait still looks
// like the NFT: "Background: Blue" gives a blue backdrop, "Fur: Gold" gold skin.
const COLOURS = { red: '#f9040c', pink: '#f40b74', magenta: '#d716df', purple: '#ac0ded', violet: '#7311c8', indigo: '#4736f8', blue: '#0198ff', navy: '#1b2a6b', cyan: '#00def9', teal: '#14b8a6', aqua: '#00def9', green: '#2bd67b', lime: '#a3e635', mint: '#7ef0c0', yellow: '#ffd23d', gold: '#e8b923', golden: '#e8b923', orange: '#ff8a3d', brown: '#7a4b2a', tan: '#c68a5a', cream: '#f1e3c6', white: '#f3f0ff', silver: '#c0c4d6', grey: '#8a8aa0', gray: '#8a8aa0', black: '#1a1426', dark: '#2a2140', pulse: '#d716df', zombie: '#7fbf6a', alien: '#9ef7ff', robot: '#c0c4d6' };
export const colourIn = v => { const w = String(v).toLowerCase().match(/[a-z]+/g) || []; for (const x of w) if (COLOURS[x]) return COLOURS[x]; return null; };
export function traitHints(traits) {
  const h = {};
  for (const t of traits || []) {
    const type = String(t.type ?? t.trait_type ?? '').toLowerCase(), val = String(t.value ?? '');
    if (!val || /^none$/i.test(val)) continue;
    const c = colourIn(val);
    if (/back|bg|sky|scene/.test(type)) { if (c) h.bg = c; }
    else if (/fur|skin|body|base|colou?r|species|type/.test(type)) { if (c && !h.skin) h.skin = c; }
    else if (/head|hat|helmet|hair|cap/.test(type)) { h.hat = c || '#f3f0ff'; }
    else if (/eye/.test(type) && c) h.eye = c;
  }
  return h;
}

export function fighterSVG(dnaHex, cls, size = 160, hints = {}) {
  const b = i => parseInt(dnaHex.slice(i * 2, i * 2 + 2), 16) || 0;
  const bg = hints.bg || BG[b(14) % BG.length], skin = hints.skin || SKIN[b(15) % SKIN.length];
  const ink = '#0b0716', red = '#f40b74';
  const eyeY = 74 + (b(16) % 6), mouth = b(17) % 3;
  const gear = {
    Warrior: `<path d="M128 40 L136 32 L142 38 L134 46 Z M131 43 L104 120" stroke="${ink}" stroke-width="7" stroke-linecap="round" fill="${ink}"/>`,
    Tank: `<path d="M20 98 h34 v34 q-17 14 -34 0 Z" fill="${ink}"/><path d="M28 106 h18 v16 q-9 7 -18 0Z" fill="${red}"/>`,
    Assassin: `<path d="M50 70 Q80 52 110 70 L110 86 L50 86 Z" fill="${ink}"/><circle cx="68" cy="78" r="4" fill="${bg}"/><circle cx="92" cy="78" r="4" fill="${bg}"/>`,
    Mage: `<path d="M136 30 V140" stroke="${ink}" stroke-width="6" stroke-linecap="round"/><circle cx="136" cy="28" r="10" fill="${red}" stroke="${ink}" stroke-width="4"/><path d="M52 44 L80 8 L108 44 Z" fill="${ink}"/>`
  }[cls] || '';
  const hair = b(18) % 4 === 0 ? `<path d="M56 50 Q80 26 104 50" stroke="${ink}" stroke-width="10" fill="none" stroke-linecap="round"/>` :
    b(18) % 4 === 1 ? `<path d="M80 44 L72 20 M80 44 L80 16 M80 44 L88 20" stroke="${ink}" stroke-width="5" stroke-linecap="round"/>` : '';
  const ec = hints.eye || (skin === ink ? bg : ink);
  const eyes = cls === 'Assassin' ? '' : `<circle cx="68" cy="${eyeY}" r="5" fill="${ec}"/><circle cx="92" cy="${eyeY}" r="5" fill="${ec}"/>`;
  const mouthPath = ['M70 96 Q80 104 90 96', 'M70 100 H90', 'M70 102 Q80 94 90 102'][mouth];
  return `<svg viewBox="0 0 160 160" width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${cls} fighter portrait">
<rect width="160" height="160" fill="${bg}"/>
<g opacity=".12" fill="${ink}"><circle cx="80" cy="96" r="70"/></g>
<path d="M26 160 Q80 104 134 160 Z" fill="${ink}"/>
<path d="M40 160 Q80 118 120 160 Z" fill="${red}"/><path d="M30 150 L62 150 L68 138 L76 158 L84 144 L130 150" fill="none" stroke="#00def9" stroke-width="3" stroke-linejoin="round" opacity=".9"/>
<circle cx="80" cy="80" r="32" fill="${skin}" stroke="${ink}" stroke-width="4"/>
${hints.hat ? `<path d="M50 62 Q80 30 110 62 Z" fill="${hints.hat}" stroke="${ink}" stroke-width="4"/><path d="M46 62 H120" stroke="${ink}" stroke-width="5" stroke-linecap="round"/>` : hair}${eyes}
<path d="${mouthPath}" stroke="${skin === ink ? bg : ink}" stroke-width="4" fill="none" stroke-linecap="round"/>
${gear}
</svg>`;
}
