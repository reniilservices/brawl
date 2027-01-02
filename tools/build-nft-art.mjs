// Writes the 369 Brawl Fighter pictures (nft/img/<id>.svg) and the placeholder metadata.
// Each picture is drawn from the fighter's DNA, exactly as the game draws it. Run: node tools/build-nft-art.mjs
import fs from 'fs';
import { dna, hex } from '../js/stats.js';
import { houseSVG } from '../js/art.js';
fs.mkdirSync('nft/img', { recursive: true });
for (let id = 1; id <= 369; id++) fs.writeFileSync(`nft/img/${id}.svg`, houseSVG(hex(await dna('bot:brawl', id)), 512, id).replace(/ width="512" height="512"/, ' width="512" height="512"'));
fs.writeFileSync('nft/placeholder.json', JSON.stringify({ name: 'Brawl Fighter', description: 'A Brawl Fighter from Brawl (brawlonpulse.xyz), the PulseChain NFT auto-battler.', image: 'https://brawlonpulse.xyz/nft/img/1.svg' }, null, 1));
console.log('wrote 369 pictures');
