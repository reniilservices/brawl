// PulseChain access: wallet connection and NFT/market data from PulseScan.
import { CONFIG } from './config.js';
import { computeForm, rarityTable } from './stats.js';
import { cacheGet, cacheSet } from './store.js';
import { imageCandidates } from './images.js';

const ZERO = '0x0000000000000000000000000000000000000000';
export const isAddr = a => /^0x[0-9a-fA-F]{40}$/.test(a || '');
export const short = a => a ? a.slice(0, 6) + '…' + a.slice(-4) : '';
export const ipfs = u => !u ? '' : String(u).replace(/^ipfs:\/\/(ipfs\/)?/, 'https://ipfs.io/ipfs/');

// PulseScan is often slow or answers 500: retry a few times before giving up.
const wait = ms => new Promise(r => setTimeout(r, ms));
export async function api(path, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(CONFIG.api + path, { headers: { accept: 'application/json' } });
      if (r.ok) return r.json();
      last = new Error(`PulseScan answered ${r.status}`);
      if (r.status < 500 && r.status !== 429) break;     // a real "not found" won't fix itself
    } catch (e) { last = e; }
    await wait(800 * (i + 1));
  }
  throw last;
}

export function hasWallet() { return typeof window !== 'undefined' && !!window.ethereum; }
// The wallet the player picked (EIP-6963), used for chain reads when it's on PulseChain.
let active = null;
export const activeProvider = () => active || (typeof window !== 'undefined' ? window.ethereum : null);

export async function connectWallet(provider) {
  const eth = provider || window.ethereum;
  if (!eth) throw new Error('No wallet found. Install MetaMask or Rabby, or paste a wallet address to look around.');
  active = eth;
  const [account] = await eth.request({ method: 'eth_requestAccounts' });
  try {
    await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: CONFIG.chainHex }] });
  } catch (e) {
    if (e && e.code === 4902) {
      await eth.request({ method: 'wallet_addEthereumChain', params: [{ chainId: CONFIG.chainHex, chainName: 'PulseChain', nativeCurrency: { name: 'Pulse', symbol: 'PLS', decimals: 18 }, rpcUrls: [CONFIG.rpc], blockExplorerUrls: [CONFIG.explorer] }] });
    }
  }
  return account.toLowerCase();
}

// All ERC-721 NFTs in a wallet (follows pages, up to 500).
export async function walletNFTs(address, onProgress) {
  const out = []; let q = '', partial = false;
  for (let p = 0; p < 10; p++) {
    let j;
    try { j = await api(`/addresses/${address}/nft?type=ERC-721${q ? '&' + q : ''}`, 4); }
    catch (e) { if (!out.length) throw e; partial = true; break; }   // keep what we already have
    (j.items || []).forEach(it => out.push({
      contract: (it.token?.address_hash || it.token?.address || '').toLowerCase(),
      collection: it.token?.name || 'Unknown collection',
      tokenId: String(it.id),
      meta: it.metadata || null,
      image: ipfs(it.image_url || it.metadata?.image || ''),
      images: [it.image_url, it.metadata?.image, it.metadata?.image_url, it.metadata?.animation_url && /\.(png|jpe?g|gif|webp|svg)(\?|$)/i.test(it.metadata.animation_url) ? it.metadata.animation_url : null].filter(x => typeof x === 'string' && x)
    }));
    onProgress && onProgress(out.length);
    if (!j.next_page_params) break;
    q = new URLSearchParams(j.next_page_params).toString();
  }
  const list = out.filter(n => n.contract);
  list.partial = partial;
  // PulseScan's image data is often missing or out of date: read every NFT's
  // metadata from its own contract too (cached for a day)
  const missing = list.slice(0, 200);
  let done = 0;
  await pool(missing, 4, async n => {
    const m = await resolveMeta(n.contract, n.tokenId).catch(() => null);
    onProgress && onProgress(list.length, ++done, missing.length);
    if (!m) return;
    n.meta = { ...(n.meta || {}), name: n.meta?.name || m.name, attributes: n.meta?.attributes?.length ? n.meta.attributes : (m.attributes || []) };
    const imgs = metaImages(m);
    // the contract's own image goes first: it is the source of truth
    n.images = [...new Set([...imgs, ...n.images])];
    n.image = n.images[0] || '';
  });
  return list;
}

// ---- reading metadata straight from the NFT contract ----
async function ethCall(to, data) {
  const params = [{ to, data }, 'latest'];
  if (hasWallet()) {
    try { const w = activeProvider(); if (w && (await w.request({ method: 'eth_chainId' })) === CONFIG.chainHex) return await w.request({ method: 'eth_call', params }); } catch {}
  }
  const r = await fetch(CONFIG.rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params }) });
  const j = await r.json();
  if (j.error) throw new Error(j.error.message || 'RPC error');
  return j.result;
}
function decodeString(hex) {
  hex = String(hex || '').replace(/^0x/, '');
  if (hex.length < 128) return '';
  const off = parseInt(hex.slice(0, 64), 16) * 2, len = parseInt(hex.slice(off, off + 64), 16);
  const body = hex.slice(off + 64, off + 64 + len * 2);
  return new TextDecoder().decode(Uint8Array.from(body.match(/../g) || [], h => parseInt(h, 16)));
}
const pad64 = id => BigInt(id).toString(16).padStart(64, '0');
export async function tokenURI(contract, id) {
  for (const sel of ['0xc87b56dd', '0x0e89341c']) {          // tokenURI(uint256), then ERC-1155 uri(uint256)
    try { const u = decodeString(await ethCall(contract, sel + pad64(id))); if (u) return sel === '0x0e89341c' ? u.replace('{id}', pad64(id)) : u; } catch {}
  }
  return '';
}
function fromBase64(b64) { return new TextDecoder().decode(Uint8Array.from(atob(b64), c => c.charCodeAt(0))); }
async function loadJSON(uri) {
  if (/^data:/i.test(uri)) {
    const i = uri.indexOf(','), head = uri.slice(0, i), body = uri.slice(i + 1);
    return JSON.parse(/;base64/i.test(head) ? fromBase64(body) : decodeURIComponent(body));
  }
  if (/^\s*\{/.test(uri)) return JSON.parse(uri);              // some contracts return raw JSON
  for (const u of imageCandidates(uri)) {
    try { const r = await fetch(u); if (r.ok) return await r.json(); } catch {}
  }
  throw new Error('Metadata unreachable');
}
export function metaImages(m) {
  if (!m) return [];
  const out = [m.image, m.image_url, m.imageUrl].filter(x => typeof x === 'string' && x);
  if (typeof m.image_data === 'string' && m.image_data.trim().startsWith('<svg')) out.push('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(m.image_data));
  return out;
}
export async function resolveMeta(contract, id, fresh = false) {
  const k = `meta:${contract}:${id}`, c = fresh ? null : cacheGet(k);
  if (c) return c;
  const uri = await tokenURI(contract, id);
  if (!uri) return null;
  const m = await loadJSON(uri);
  const keep = { name: m.name, attributes: Array.isArray(m.attributes) ? m.attributes : [], image: m.image, image_url: m.image_url, image_data: m.image_data };
  cacheSet(k, keep);
  return keep;
}

// A handful of real NFTs per showcase collection for the logged-out home banner.
// Uses PulseScan's metadata when it has it, otherwise reads tokenURI on-chain.
export async function showcase(list, per = 8) {
  const k = 'showcase2:' + list.map(x => x.contract + (x.ids || []).join('.')).join(','), c = cacheGet(k);
  if (c && c.length) return c;
  const out = [];
  for (const col of list) {
    try {
      // Chosen token numbers (when given) are read one by one; otherwise the newest page.
      const j = col.ids?.length
        ? { items: (await Promise.all(col.ids.slice(0, per).map(id => api(`/tokens/${col.contract}/instances/${id}`, 2).catch(() => null)))).filter(Boolean) }
        : await api(`/tokens/${col.contract}/instances`);
      const layer = m => (m?.attributes || []).some(t => String(t.trait_type).toLowerCase() === 'composed' && String(t.value).toLowerCase() === 'false');
      const items = (j.items || []).filter(it => !layer(it.metadata)).slice(0, 30);
      const withImg = items.filter(it => metaImages(it.metadata).length || it.image_url);
      let picked = withImg.slice(0, per).map(it => ({ id: it.id, name: it.metadata?.name, images: [...metaImages(it.metadata), it.image_url].filter(Boolean) }));
      if (picked.length < per) {
        const rest = items.filter(it => !withImg.includes(it)).slice(0, per - picked.length);
        const metas = await Promise.all(rest.map(it => resolveMeta(col.contract, it.id).catch(() => null)));
        rest.forEach((it, i) => { const im = metaImages(metas[i]); if (im.length && !layer(metas[i])) picked.push({ id: it.id, name: metas[i].name, images: im }); });
      }
      picked.forEach(p => out.push({ key: `${col.contract}:${p.id}`, contract: col.contract, tokenId: p.id, name: p.name || `#${p.id}`, collection: col.name, images: p.images, image: p.images[0], showcase: true }));
    } catch {}
  }
  if (out.length) cacheSet(k, out);
  return out;
}

export async function tokenInfo(contract) {
  const k = 'tok:' + contract, c = cacheGet(k);
  if (c) return c;
  const t = await api(`/tokens/${contract}`);
  const v = { name: t.name, holders: Number(t.holders || t.holders_count || 0) || null, supply: Number(t.total_supply || 0) };
  cacheSet(k, v);
  return v;
}

export async function rarity(contract) {
  const k = 'rar2:' + contract, c = cacheGet(k);
  if (c) return rarityTable(c);
  const metas = []; let q = '';
  for (let p = 0; p < CONFIG.rarityPages; p++) {
    const j = await api(`/tokens/${contract}/instances${q}`);
    (j.items || []).forEach(it => it.metadata && metas.push({ id: it.id, attributes: it.metadata.attributes || [] }));
    if (!j.next_page_params) break;
    q = '?' + new URLSearchParams(j.next_page_params).toString();
  }
  cacheSet(k, metas);
  return rarityTable(metas);
}

// When this NFT was minted: its first transfer from the zero address.
export async function mintDate(contract, id) {
  const k = `mint:${contract}:${id}`, c = cacheGet(k);
  if (c) return c.t;
  let q = '', t = null;
  for (let p = 0; p < 4; p++) {
    const j = await api(`/tokens/${contract}/instances/${id}/transfers${q}`);
    const items = j.items || [];
    const m = items.find(x => (x.from?.hash || '').toLowerCase() === ZERO);
    if (m) { t = Date.parse(m.timestamp) || null; break; }
    if (!j.next_page_params) { const last = items[items.length - 1]; t = last ? Date.parse(last.timestamp) || null : null; break; }
    q = '?' + new URLSearchParams(j.next_page_params).toString();
  }
  cacheSet(k, { t });
  return t;
}

// Collection facts for Power v2: launch date, supply, holders and the biggest
// single wallet's share (contracts such as marketplaces and stakers are skipped).
export async function collectionData(contract, force) {
  const k = 'col2:' + contract, c = !force && cacheGet(k);
  if (c) return c;
  const [info, addr, hold] = await Promise.all([
    tokenInfo(contract).catch(() => ({})),
    api(`/addresses/${contract}`).catch(() => null),
    api(`/tokens/${contract}/holders`).catch(() => null)
  ]);
  let launchedAt = null;
  if (addr?.creation_tx_hash) {
    const tx = await api(`/transactions/${addr.creation_tx_hash}`).catch(() => null);
    launchedAt = tx?.timestamp ? Date.parse(tx.timestamp) : null;
  }
  if (!launchedAt) launchedAt = await mintDate(contract, 1).catch(() => null);
  let topShare = null;
  if (hold?.items?.length && info.supply) {
    const dead = new Set([ZERO, '0x000000000000000000000000000000000000dead']);
    const items = hold.items.map(h => ({ a: (h.address?.hash || '').toLowerCase(), contract: !!h.address?.is_contract, v: Number(h.value || 0) }));
    const inContracts = items.filter(h => h.contract || dead.has(h.a)).reduce((s, h) => s + h.v, 0);
    const wallets = items.filter(h => !h.contract && !dead.has(h.a));
    const out = Math.max(1, info.supply - inContracts);
    topShare = wallets.length ? wallets[0].v / out : null;
  }
  const v = { launchedAt, supply: info.supply || null, holders: info.holders || null, topShare };
  cacheSet(k, v);
  return v;
}

// Live $BRAWL price from its PulseX pair: PLS per 1 $BRAWL, from the pool's reserves.
// Returns null until CONFIG.fees.brawl.token and .pair are set (before launch).
export async function brawlPrice() {
  const { token, pair } = CONFIG.fees.brawl || {};
  if (!token || !pair) return null;
  const [t0, t1, res, dec] = await Promise.all([
    ethCall(pair, '0x0dfe1681'),   // token0()
    ethCall(pair, '0xd21220a7'),   // token1()
    ethCall(pair, '0x0902f1ac'),   // getReserves()
    ethCall(token, '0x313ce567')   // decimals()
  ]);
  const a0 = '0x' + t0.slice(-40).toLowerCase(), a1 = '0x' + t1.slice(-40).toLowerCase(), b = token.toLowerCase(), w = CONFIG.wpls.toLowerCase();
  if (!((a0 === b && a1 === w) || (a1 === b && a0 === w))) throw new Error('That pair is not $BRAWL/WPLS');
  const h = res.replace(/^0x/, ''), r0 = BigInt('0x' + h.slice(0, 64)), r1 = BigInt('0x' + h.slice(64, 128));
  const d = Number(BigInt(dec));
  const rawB = a0 === b ? r0 : r1, rawP = a0 === b ? r1 : r0;
  const brawl = Number(rawB) / 10 ** d, pls = Number(rawP) / 1e18;
  if (!brawl || !pls) throw new Error('The pool is empty');
  return { plsPerBrawl: pls / brawl, liquidityPLS: pls * 2, at: Date.now() };
}

async function pool(items, n, fn) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]).catch(() => null); } }));
  return out;
}

// Weekly form from real sales only (a transfer paid for in the same transaction).
export async function form(contract, onProgress) {
  const k = 'form:' + contract, c = cacheGet(k);
  if (c) return c;
  const now = Date.now(), stop = now - 35 * 864e5, moves = []; let q = '';
  for (let p = 0; p < 10; p++) {
    const j = await api(`/tokens/${contract}/transfers${q}`);
    let old = false;
    for (const it of j.items || []) {
      const ts = Date.parse(it.timestamp); if (ts < stop) { old = true; break; }
      const from = (it.from?.hash || '').toLowerCase(), to = (it.to?.hash || '').toLowerCase();
      if (!from || !to || from === ZERO || to === ZERO || from === to) continue;
      moves.push({ ts, seller: from, buyer: to, id: String(it.total?.token_id ?? ''), tx: it.transaction_hash || it.tx_hash });
    }
    if (old || !j.next_page_params) break;
    q = '?' + new URLSearchParams(j.next_page_params).toString();
  }
  const byTx = {}; moves.forEach(m => (byTx[m.tx] = byTx[m.tx] || []).push(m));
  const txs = Object.keys(byTx).filter(Boolean).slice(0, CONFIG.formMaxTx);
  let done = 0;
  const paid = await pool(txs, 4, async h => {
    const t = await api(`/transactions/${h}`);
    onProgress && onProgress(++done, txs.length);
    const v = Number(BigInt(t.value || '0')) / 1e18;
    if (v > 0) return { price: v };
    const tt = await api(`/transactions/${h}/token-transfers`);
    const buyers = new Set(byTx[h].map(m => m.buyer)), payer = (t.from?.hash || '').toLowerCase();
    let pls = 0, other = false;
    for (const x of tt.items || []) {
      if (x.token?.type !== 'ERC-20') continue;
      const f = (x.from?.hash || '').toLowerCase();
      if (!buyers.has(f) && f !== payer) continue;
      const addr = (x.token?.address_hash || x.token?.address || '').toLowerCase();
      const amt = Number(x.total?.value || 0) / 10 ** Number(x.total?.decimals || 18);
      if (addr === CONFIG.wpls) pls += amt; else if (amt > 0) other = true;
    }
    return pls > 0 ? { price: pls } : other ? { price: null } : null;
  });
  const sales = [];
  txs.forEach((h, i) => { const r = paid[i]; if (!r) return; const n = byTx[h].length; byTx[h].forEach(m => sales.push({ ...m, price: r.price === null ? null : r.price / n })); });
  const info = await tokenInfo(contract).catch(() => ({}));
  const f = computeForm(sales, info.holders, info.supply, now);
  cacheSet(k, f);
  return f;
}
