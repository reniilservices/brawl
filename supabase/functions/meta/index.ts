// Live metadata for Brawl Fighters (Supabase Edge Function, public, no sign-in).
// The NFT's tokenURI is https://brawlonpulse.xyz/meta/<id>.json, which the website forwards here.
// Everything is worked out on each request from the chain and the game: class, skill and stats come from
// the same code as the game (stats.js), the tier from the $BRAWL locked inside the NFT, and the record and
// stamina from the server's bf_fighters table. The picture is fixed (brawlonpulse.xyz/nft/img/<id>.png, also .svg).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { makeFighter, finalStats, brawlMeta, brawlStyle, stakeTier, staminaNow, STATS } from './stats.js';
import { CONFIG } from './config.js';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };
const pad = (v: number) => BigInt(v).toString(16).padStart(64, '0');
const N = CONFIG.brawlNft, FX = CONFIG.fighters;

async function calls(list: [string, string][]) {
  const r = await fetch(CONFIG.rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(8000),
    body: JSON.stringify(list.map(([to, data], id) => ({ jsonrpc: '2.0', id, method: 'eth_call', params: [{ to, data }, 'latest'] }))) });
  const j = await r.json(), out: (bigint | null)[] = [];
  for (const x of Array.isArray(j) ? j : [j]) out[x.id] = x.result && x.result !== '0x' ? BigInt(x.result) : null;
  return out;
}

// Pixel picture traits (tools/pixel/brawl_pixels.py), read from the site and kept for an hour.
const PIXEL_KEYS = ['Background', 'Skin', 'Outfit', 'Head', 'Eyes', 'Mouth', 'Extra', 'Gloves'];
let PX: any = null, PXat = 0;
async function pixelTraits() {
  if (!PX || Date.now() - PXat > 36e5) { try { PX = await (await fetch('https://brawlonpulse.xyz/nft/pixel/traits.json', { signal: AbortSignal.timeout(5000) })).json(); PXat = Date.now(); } catch { /* keep the last copy */ } }
  return PX || {};
}
async function meta(id: number) {
  const [chain, row] = await Promise.all([
    calls([[N.address, '0x18160ddd'], [N.stakePool, '0x24a66539' + pad(id)]]).catch(() => [null, null]),
    db.from('bf_fighters').select('*').eq('id', id).maybeSingle().then((r: any) => r.data).catch(() => null)
  ]);
  const minted = chain[0] !== null ? id <= Number(chain[0]) : null;
  const stake = chain[1] !== null ? Number(chain[1] / 10n ** 18n) : 0;
  const tier = stakeTier(stake);
  const f: any = await makeFighter({ contract: 'bot:brawl', tokenId: id, meta: brawlMeta(id), collection: 'Brawl Fighters' });
  f.stakeBonus = tier.bonus;
  const s = finalStats(f), st = staminaNow(row?.used, row?.used_at), px = (await pixelTraits())[id] || {};
  const num = (trait_type: string, value: number, max?: number) => ({ trait_type, value, display_type: 'number', ...(max ? { max_value: max } : {}) });
  return {
    name: `Brawl Fighter #${id}`,
    description: `Brawl Fighter #${id} is a one-of-one pixel brawler that plays in Brawl (brawlonpulse.xyz), the PulseChain NFT auto-battler. Anyone can fight with it as a guest; its owner gets its power tier, its stamina and its share of Fighter Rewards. ` +
      `The $BRAWL locked inside it sets its tier and moves with it when it is sold. Stats update live from the game.`,
    image: FX.art + id + '.png',
    external_url: `https://brawlonpulse.xyz/play#fighter-${id}`,
    attributes: [
      { trait_type: 'Class', value: f.cls },
      { trait_type: 'Skill', value: f.skill },
      ...PIXEL_KEYS.filter(k => px[k]).map(k => ({ trait_type: k, value: px[k] })),
      { trait_type: 'Tier', value: tier.name },
      num('$BRAWL inside', stake),
      num('Tier bonus %', tier.bonus),
      num('Power', s.power),
      ...STATS.map((k: string) => num(k, s[k])),
      num('Stamina', st.left, st.max),
      num('Wins', row?.wins || 0),
      num('Losses', row?.losses || 0),
      num('Guest picks', row?.guest_picks || 0),
      { trait_type: 'Plays in Brawl', value: 'Yes' }
    ],
    ...(minted === false ? { status: 'not minted yet' } : {})
  };
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const m = new URL(req.url).pathname.match(/(\d+)(?:\.json)?\/?$/), id = m ? Number(m[1]) : 0;
  if (!Number.isInteger(id) || id < 1 || id > N.supply) return new Response(JSON.stringify({ error: 'No such Brawl Fighter' }), { status: 404, headers: { ...CORS, 'content-type': 'application/json' } });
  try {
    return new Response(JSON.stringify(await meta(id)), { headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'public, max-age=300' } });
  } catch (e) {
    return new Response(JSON.stringify({ error: 'Try again shortly' }), { status: 503, headers: { ...CORS, 'content-type': 'application/json' } });
  }
});
