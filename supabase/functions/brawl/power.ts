// Server-side NFT checks for every fight entry (tournaments and Versus):
// - ownership: the NFT must be in the player's wallet right now (ownerOf, or balanceOf for ERC-1155);
// - power bonus and class: worked out here from PulseScan and the chain, never taken from the
//   player's saved fighter data, using the same formulas as the game (stats.js).
// Slow lookups are cached in the power_cache table (server-only).
import { rarityTable, openRarity, powerBits, collectionBits, pickClass } from './stats.js';

const ZERO = '0x0000000000000000000000000000000000000000';
const DEAD = '0x000000000000000000000000000000000000dead';
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const pad = (v: string | number | bigint) => BigInt(v).toString(16).padStart(64, '0');

export function makePower(db: any, CONFIG: any) {
  const API = CONFIG.api, RPC = CONFIG.rpc, HOURS = CONFIG.cacheHours || 24;
  const GATEWAYS: string[] = (CONFIG.ipfsGateways || []).slice(0, 2);

  async function scan(path: string, tries = 2) {
    let last: unknown;
    for (let i = 0; i < tries; i++) {
      try {
        const r = await fetch(API + path, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
        if (r.ok) return await r.json();
        last = new Error(`PulseScan answered ${r.status}`);
        if (r.status < 500 && r.status !== 429) break;          // a real "not found" won't fix itself
      } catch (e) { last = e; }
      await sleep(700 * (i + 1));
    }
    throw last;
  }

  // Cached value under key k for `hours`; a stale value is used if a fresh lookup fails.
  async function cached<T>(k: string, hours: number, fn: () => Promise<T>): Promise<T> {
    const { data } = await db.from('power_cache').select('v,at').eq('k', k).maybeSingle();
    if (data && Date.now() - Date.parse(data.at) < hours * 36e5) return data.v.x as T;
    try {
      const x = await fn();
      await db.from('power_cache').upsert({ k, v: { x }, at: new Date().toISOString() });
      return x;
    } catch (e) { if (data) return data.v.x as T; throw e; }
  }

  async function ethCall(to: string, data: string) {
    const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(10000),
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to, data }, 'latest'] }) });
    const j = await r.json();
    if (j.error) { const e: any = new Error(j.error.message || 'RPC error'); e.revert = true; throw e; }
    return String(j.result || '0x');
  }

  // true / false, or null when PulseChain couldn't be reached.
  async function owns(wallet: string, contract: string, id: string | number): Promise<boolean | null> {
    let reached = false;
    try {
      const r = await ethCall(contract, '0x6352211e' + pad(id));               // ownerOf(uint256)
      reached = true;
      if (r.length >= 66) return ('0x' + r.slice(-40)).toLowerCase() === String(wallet).toLowerCase();
    } catch (e: any) { if (e?.revert) reached = true; }
    try {
      const r = await ethCall(contract, '0x00fdd58e' + pad(wallet) + pad(id));  // ERC-1155 balanceOf(address,uint256)
      reached = true;
      if (r.length >= 66) return BigInt(r) > 0n;
    } catch (e: any) { if (e?.revert) reached = true; }
    return reached ? false : null;
  }

  async function rarityMetas(c: string) {
    const metas: any[] = []; let q = '';
    for (let p = 0; p < (CONFIG.rarityPages || 10); p++) {
      const j = await scan(`/tokens/${c}/instances${q}`);
      (j.items || []).forEach((it: any) => it.metadata && metas.push({ id: it.id, attributes: it.metadata.attributes || [] }));
      if (!j.next_page_params) break;
      q = '?' + new URLSearchParams(j.next_page_params).toString();
    }
    return metas;
  }

  async function mintDate(c: string, id: string | number) {
    let q = '';
    for (let p = 0; p < 4; p++) {
      const j = await scan(`/tokens/${c}/instances/${id}/transfers${q}`);
      const items = j.items || [];
      const m = items.find((x: any) => (x.from?.hash || '').toLowerCase() === ZERO);
      if (m) return Date.parse(m.timestamp) || null;
      if (!j.next_page_params) { const last = items[items.length - 1]; return last ? Date.parse(last.timestamp) || null : null; }
      q = '?' + new URLSearchParams(j.next_page_params).toString();
    }
    return null;
  }

  async function collectionData(c: string) {
    // The token itself must answer (else throw, so a cached value is kept); the extras may fail.
    const [t, addr, hold] = await Promise.all([
      scan(`/tokens/${c}`), scan(`/addresses/${c}`).catch(() => null), scan(`/tokens/${c}/holders`).catch(() => null)
    ]);
    const supply = Number(t.total_supply || 0) || null, holders = Number(t.holders || t.holders_count || 0) || null;
    let launchedAt: number | null = null;
    if (addr?.creation_tx_hash) {
      const tx = await scan(`/transactions/${addr.creation_tx_hash}`).catch(() => null);
      launchedAt = tx?.timestamp ? Date.parse(tx.timestamp) : null;
    }
    if (!launchedAt) launchedAt = await mintDate(c, 1).catch(() => null);
    let topShare: number | null = null;
    if (hold?.items?.length && supply) {
      const items = hold.items.map((h: any) => ({ a: (h.address?.hash || '').toLowerCase(), contract: !!h.address?.is_contract, v: Number(h.value || 0) }));
      const inContracts = items.filter((h: any) => h.contract || h.a === ZERO || h.a === DEAD).reduce((s: number, h: any) => s + h.v, 0);
      const wallets = items.filter((h: any) => !h.contract && h.a !== ZERO && h.a !== DEAD);
      topShare = wallets.length ? wallets[0].v / Math.max(1, supply - inContracts) : null;
    }
    return { launchedAt, supply, holders, topShare };
  }

  function decodeString(hex: string) {
    hex = hex.replace(/^0x/, '');
    if (hex.length < 128) return '';
    const off = parseInt(hex.slice(0, 64), 16) * 2, len = parseInt(hex.slice(off, off + 64), 16);
    const body = hex.slice(off + 64, off + 64 + len * 2);
    return new TextDecoder().decode(Uint8Array.from(body.match(/../g) || [], h => parseInt(h, 16)));
  }
  async function loadJSON(uri: string) {
    if (/^data:/i.test(uri)) {
      const i = uri.indexOf(','), head = uri.slice(0, i), body = uri.slice(i + 1);
      return JSON.parse(/;base64/i.test(head) ? new TextDecoder().decode(Uint8Array.from(atob(body), ch => ch.charCodeAt(0))) : decodeURIComponent(body));
    }
    const m = uri.match(/^ipfs:\/\/(?:ipfs\/)?(.+)$/i) || uri.match(/\/ipfs\/(.+)$/);
    const urls = m ? GATEWAYS.map(g => g + m[1]) : /^https?:\/\//i.test(uri) ? [uri] : [];
    for (const u of urls) { try { const r = await fetch(u, { signal: AbortSignal.timeout(10000) }); if (r.ok) return await r.json(); } catch { /* next */ } }
    throw new Error('Metadata unreachable');
  }
  // The NFT's own name, description and traits: PulseScan first, then the contract's tokenURI.
  async function nftMeta(c: string, id: string | number) {
    const it = await scan(`/tokens/${c}/instances/${id}`).catch(() => null);
    let m = it?.metadata;
    if (!m) {
      let uri = '';
      for (const sel of ['0xc87b56dd', '0x0e89341c']) {                              // tokenURI, then ERC-1155 uri
        try { uri = decodeString(await ethCall(c, sel + pad(id))); if (uri) { if (sel === '0x0e89341c') uri = uri.replace('{id}', pad(id)); break; } } catch { /* next */ }
      }
      if (uri) m = await loadJSON(uri).catch(() => null);
    }
    return m ? { name: m.name ?? null, description: m.description ?? null, attributes: Array.isArray(m.attributes) ? m.attributes : [] } : null;
  }

  // Everything the fight needs that the player must not be able to change.
  async function nft(contract: string, id: string | number) {
    const c = String(contract).toLowerCase();
    const [metas, colData, mintedAt, meta] = await Promise.all([
      cached(`rar:${c}`, HOURS, () => rarityMetas(c)).catch(() => null),
      cached(`col:${c}`, HOURS, () => collectionData(c)).catch(() => null),
      cached(`mint:${c}:${id}`, 24 * 365, () => mintDate(c, id)).catch(() => null),
      cached(`meta:${c}:${id}`, 24 * 7, () => nftMeta(c, id)).catch(() => null)
    ]);
    const table = metas && metas.length ? rarityTable(metas) : null;
    const r = openRarity(meta || {}, table);
    const p2 = powerBits({ tokenId: id, rar: r, sample: table, supply: colData?.supply || null, mintedAt: mintedAt || null });
    return { p2, col: colData ? collectionBits(colData) : null, meta: meta || {}, traits: r.traits || [] };
  }

  const classOf = (meta: any, d: Uint8Array) => pickClass(meta || {}, d).cls;
  // $BRAWL locked inside a Brawl Fighter (BrawlStakePool.stakeOf), whole tokens, cached 10 minutes.
  async function brawlStake(id: string | number) {
    const pool = CONFIG.brawlNft?.stakePool;
    if (!/^0x[0-9a-fA-F]{40}$/.test(pool || '')) return 0;
    return cached(`bstake:${id}`, 1 / 6, async () => { const r = await ethCall(pool, '0x24a66539' + pad(id)); return Number(BigInt(r === '0x' ? '0x0' : r) / 10n ** 18n); }).catch(() => 0);
  }
  return { owns, nft, classOf, brawlStake };
}
