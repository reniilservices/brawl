// Tests the server's NFT checks (supabase/functions/brawl/power.ts) against a fake PulseChain RPC,
// a fake PulseScan API and an in-memory cache table.
import * as esbuild from 'esbuild';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const here = p => path.join(path.dirname(fileURLToPath(import.meta.url)), p);
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m); } };

await esbuild.build({ entryPoints: [here('../../supabase/functions/brawl/power.ts')], bundle: true, format: 'esm', platform: 'node', outfile: here('./power.bundle.mjs'), logLevel: 'error' });
const { makePower } = await import('./power.bundle.mjs?' + Date.now());
const { CONFIG } = await import('../../supabase/functions/brawl/config.js');

// --- in-memory power_cache ---
const cache = new Map();
const db = { from: () => {
  const q = { k: null,
    select() { return q; }, eq(_c, v) { q.k = v; return q; },
    async maybeSingle() { const r = cache.get(q.k); return { data: r ? { v: r.v, at: r.at } : null, error: null }; },
    async upsert(row) { cache.set(row.k, { v: row.v, at: row.at }); return { error: null }; } };
  return q; } };

// --- fake network ---
const W = '0x1111111111111111111111111111111111111111', OTHER = '0x2222222222222222222222222222222222222222';
const C721 = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', C1155 = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', CDOWN = '0xcccccccccccccccccccccccccccccccccccccccc';
const word = h => h.replace(/^0x/, '').padStart(64, '0');
const abiStr = s => { const b = Buffer.from(s).toString('hex'); return '0x' + word('20') + word(Buffer.from(s).length.toString(16)) + b.padEnd(Math.ceil(b.length / 64) * 64, '0'); };
const DAY = 864e5, launched = Date.now() - 900 * DAY, minted = Date.now() - 400 * DAY;
const items = Array.from({ length: 60 }, (_, i) => ({ id: String(i + 1), metadata: { name: '#' + (i + 1), attributes: [{ trait_type: 'Hat', value: i === 2 ? 'Crown' : 'Cap' }, { trait_type: 'Eyes', value: i % 2 ? 'Blue' : 'Green' }] } }));
let calls = { scan: 0, rpc: 0 }, scanDown = false;
globalThis.fetch = async (url, opt = {}) => {
  url = String(url);
  const json = (v, status = 200) => ({ ok: status < 400, status, json: async () => v });
  if (url.startsWith(CONFIG.rpc)) {
    calls.rpc++;
    const { params: [{ to, data }] } = JSON.parse(opt.body);
    if (to === CDOWN) throw new TypeError('fetch failed');
    if (data.startsWith('0x6352211e')) return to === C721 ? json({ result: '0x' + word(W.slice(2)) }) : json({ error: { message: 'execution reverted' } });
    if (data.startsWith('0x00fdd58e')) return to === C1155 && data.slice(10, 74).endsWith(W.slice(2)) ? json({ result: '0x' + word('1') }) : json({ error: { message: 'execution reverted' } });
    if (data.startsWith('0xc87b56dd') && to === C721 && BigInt('0x' + data.slice(10)) === 7n) return json({ result: abiStr('data:application/json,' + encodeURIComponent(JSON.stringify({ name: 'Onchain Knight', attributes: [{ trait_type: 'Headwear', value: 'Steel Helmet' }] }))) });
    return json({ error: { message: 'execution reverted' } });
  }
  if (!url.startsWith(CONFIG.api)) throw new Error('unexpected ' + url);
  calls.scan++;
  if (scanDown) throw new TypeError('fetch failed');
  const p = url.slice(CONFIG.api.length);
  if (p === `/tokens/${C721}/instances`) return json({ items: items.slice(0, 50), next_page_params: { unique_token: 50 } });
  if (p.startsWith(`/tokens/${C721}/instances?`)) return json({ items: items.slice(50), next_page_params: null });
  if (p === `/tokens/${C721}`) return json({ total_supply: '60', holders: '25' });
  if (p === `/addresses/${C721}`) return json({ creation_tx_hash: '0xabc' });
  if (p === '/transactions/0xabc') return json({ timestamp: new Date(launched).toISOString() });
  if (p === `/tokens/${C721}/holders`) return json({ items: [{ address: { hash: OTHER, is_contract: false }, value: '6' }] });
  if (p === `/tokens/${C721}/instances/3/transfers`) return json({ items: [{ from: { hash: '0x0000000000000000000000000000000000000000' }, timestamp: new Date(minted).toISOString() }], next_page_params: null });
  if (p === `/tokens/${C721}/instances/3`) return json(items[2]);
  if (p === `/tokens/${C721}/instances/7`) return json({ id: '7', metadata: null });   // PulseScan has no metadata: read tokenURI
  return json({ message: 'Not found' }, 404);
};

const P = makePower(db, CONFIG);

// --- ownership ---
ok(await P.owns(W, C721, 3) === true, 'ERC-721: owner matches the wallet');
ok(await P.owns(OTHER, C721, 3) === false, 'ERC-721: another wallet is not the owner');
ok(await P.owns(W, C1155, 9) === true, 'ERC-1155: a balance counts as owning');
ok(await P.owns(OTHER, C1155, 9) === false, 'ERC-1155: no balance, not owned');
ok(await P.owns(W, CDOWN, 1) === null, "PulseChain unreachable: answer is 'unknown', not 'owned'");

// --- power, rarity and class from the NFT itself ---
const a = await P.nft(C721, 3);
ok(a.p2.rarity > 0 && a.p2.rarityPct > 0.9, `rare trait (Crown, 1 of 60) gives a high rarity score (${a.p2.rarity}, ${(a.p2.rarityPct * 100).toFixed(0)}%)`);
ok(a.p2.genesis > 0, `low token id gets the genesis bonus (${a.p2.genesis})`);
ok(a.p2.veteran > 0 && a.p2.mintedAt === minted, `mint date from PulseScan gives the veteran bonus (${a.p2.veteran})`);
ok(a.col && a.col.supply === 60 && a.col.holders === 25 && a.col.launchedAt === launched, 'collection facts read from PulseScan');
ok(a.traits.some(t => t.value === 'Crown'), "the NFT's own traits are used");
const before = calls.scan;
const b = await P.nft(C721, 3);
ok(calls.scan === before && JSON.stringify(b.p2) === JSON.stringify(a.p2), 'second check comes from the cache (no PulseScan calls)');
const m = await P.nft(C721, 7);
ok(m.meta.name === 'Onchain Knight', "missing PulseScan metadata falls back to the contract's tokenURI");
const d = new Uint8Array(32);
const CL = Object.keys((await import('../../supabase/functions/brawl/stats.js')).CLASSES);
ok(P.classOf(m.meta, d) === CL[1], `class picked from the real traits (Steel Helmet -> ${P.classOf(m.meta, d)})`);
ok(P.classOf({}, d) === Object.keys((await import('../../supabase/functions/brawl/stats.js')).CLASSES)[d[10] % 4], 'no metadata: class from DNA');

// --- PulseScan down: stale cache is used, nothing crashes ---
for (const [k, v] of cache) cache.set(k, { ...v, at: new Date(Date.now() - 48 * 36e5).toISOString() });
scanDown = true;
const c = await P.nft(C721, 3);
ok(JSON.stringify(c.p2.rarity) === JSON.stringify(a.p2.rarity) && c.col?.supply === 60, 'PulseScan down: last known values are used');
const z = await P.nft('0xdddddddddddddddddddddddddddddddddddddddd', 1);
ok(z.p2.rarity === 0 && z.p2.genesis === 0 && z.col === null, 'PulseScan down and nothing cached: no bonus, no crash');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
