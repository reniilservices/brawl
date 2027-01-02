// Richest board (v1.34): every wallet that has connected to Brawl, ranked by what it holds on PulseChain,
// counted in PLS at the PulseX pool price: PLS, $BRAWL in the wallet, staked $BRAWL (+ unclaimed),
// locked and loose pool liquidity (+ unclaimed), and Brawl Fighters (the $BRAWL locked inside + unclaimed Fighter Rewards).
// Other NFTs are counted (from PulseScan) but not priced: most have no live floor.
import { CONFIG } from './config.js';
import * as FT from './fighters.js';

const SB = CONFIG.supabase;
const rest = (path, opt = {}) => fetch(SB.url + '/rest/v1/' + path, { ...opt, headers: { apikey: SB.key, authorization: 'Bearer ' + SB.key, 'content-type': 'application/json', ...(opt.headers || {}) } });
const isAddr = a => /^0x[0-9a-fA-F]{40}$/.test(a || '');
const aw = a => a.toLowerCase().replace(/^0x/, '').padStart(64, '0');
const w64 = x => BigInt(x).toString(16).padStart(64, '0');
const big = x => BigInt(x && x !== '0x' ? x : '0x0');
const words = h => (String(h || '').replace(/^0x/, '').match(/.{64}/g) || []).map(x => BigInt('0x' + x));
const E = 1e18, num = w => Number(w) / E;

// Project wallets and contracts never rank.
export function excluded() {
  const P = CONFIG.pools || {}, N = CONFIG.brawlNft || {}, FX = CONFIG.fighters || {}, F = CONFIG.fees || {};
  return new Set([N.address, N.stakePool, N.token, N.market, P.pair, P.farm, CONFIG.staking?.address, FX.rewards, F.escrow?.address, F.wallets?.treasury,
    '0x5C47D6DCF7df015102eE673fDd2ecE2316c897Ed', '0x75fCC73E983c2C3Cc33c299d309F04f7Cc01E9dE', '0x165C3410fC91EF562C50559f7d2289fEbed552d9', CONFIG.wpls]   // team lock, operator, router, WPLS
    .filter(isAddr).map(a => a.toLowerCase()));
}

// Remember a wallet that connected (no sign-in needed). Skipped in automated browsers.
export function seen(addr) {
  if (!isAddr(addr) || !SB?.url || (navigator.webdriver && !window.__allowVisit)) return;
  rest('rpc/wallet_seen', { method: 'POST', keepalive: true, body: JSON.stringify({ w: addr.toLowerCase() }) }).catch(() => {});
}

export const W = { list: null, rows: {}, price: 0, lpPls: 0, done: 0, total: 0, at: 0, err: '', busy: false };

// call(to, data) and rpc(method, params) come from the game's batched RPC reader.
export async function load({ call, rpc, onStep, me }) {
  if (W.busy || Date.now() - W.at < 300e3) return;
  W.busy = true; W.at = Date.now(); W.err = '';
  try {
    const r = await rest('rpc/worth_wallets', { method: 'POST', body: JSON.stringify({ lim: 300 }) });
    if (!r.ok) throw new Error('The wallet list answered ' + r.status);
    const ex = excluded();
    let list = (await r.json()).filter(x => isAddr(x.wallet) && !ex.has(x.wallet.toLowerCase()));
    if (isAddr(me) && !list.some(x => x.wallet.toLowerCase() === me.toLowerCase()) && !ex.has(me.toLowerCase())) list.unshift({ wallet: me.toLowerCase(), name: null, signed: false });
    W.list = list; W.total = list.length; W.done = 0; onStep?.();

    // Shared numbers: pool price and what one LP token is worth, Brawl Fighter owners, stakes and rewards.
    const P = CONFIG.pools, T = CONFIG.brawlNft.token, N = CONFIG.brawlNft, K = CONFIG.staking;
    const [res, t0, sup, minted] = await Promise.all([call(P.pair, '0x0902f1ac'), call(P.pair, '0x0dfe1681'), call(P.pair, '0x18160ddd'), call(N.address, '0x18160ddd')]);
    const [r0, r1] = words(res), tokIs0 = ('0x' + String(t0).slice(-40)).toLowerCase() === T.toLowerCase();
    const rTok = tokIs0 ? r0 : r1, rPls = tokIs0 ? r1 : r0, lpSup = big(sup);
    W.price = rTok > 0n ? Number(rPls * 1000000n / rTok) / 1e6 : 0;          // PLS per BRAWL
    W.lpPls = lpSup > 0n ? 2 * Number(rPls) / Number(lpSup) : 0;             // PLS per LP token (both sides)
    const m = Number(big(minted)), ids = Array.from({ length: m }, (_, i) => i + 1);
    const owners = await Promise.all(ids.map(id => call(N.address, '0x6352211e' + w64(id)).then(h => ('0x' + String(h).slice(-40)).toLowerCase()).catch(() => null)));
    const stakes = isAddr(N.stakePool) ? await Promise.all(ids.map(id => call(N.stakePool, '0x24a66539' + w64(id)).then(big).catch(() => 0n))) : ids.map(() => 0n);
    let earned = ids.map(() => 0n);
    if (ids.length && FT.rewardsOn()) { try { earned = FT.decodeEarned(await call(CONFIG.fighters.rewards, FT.earnedManyData(ids)), ids.length).out.map(BigInt); } catch { /* counted without rewards */ } }
    const bfBy = {};
    ids.forEach((id, i) => { const o = owners[i]; if (!o) return; (bfBy[o] = bfBy[o] || []).push({ id, brawl: stakes[i] + (earned[i] || 0n) }); });

    // Each wallet, a few at a time so the board fills in as it goes.
    for (let i = 0; i < list.length; i += 8) {
      await Promise.all(list.slice(i, i + 8).map(async x => {
        const a = x.wallet.toLowerCase(), A = aw(a);
        try {
          const [pls, bal, st, ste, lpw, idsH] = await Promise.all([rpc('eth_getBalance', [a, 'latest']), call(T, '0x70a08231' + A),
            isAddr(K.address) ? call(K.address, '0x16934fc4' + A) : '0x', isAddr(K.address) ? call(K.address, '0x008cc262' + A) : '0x',
            call(P.pair, '0x70a08231' + A), isAddr(P.farm) ? call(P.farm, '0xf867d46b' + A) : '0x']);
          const pos = words(idsH).slice(2).map(Number);
          let lp = big(lpw), lpRw = 0n;
          for (const id of pos) {
            const [g, e, b] = await Promise.all([call(P.farm, '0xeb02c301' + w64(id)), call(P.farm, '0x4d6ed8c4' + w64(id)), call(P.farm, '0x24749b59' + w64(id))]);
            lp += words(g)[5] || 0n; lpRw += big(e) + big(b);
          }
          const bf = bfBy[a] || [], bfBrawl = bf.reduce((s, f) => s + f.brawl, 0n);
          const row = { pls: num(big(pls)), brawl: num(big(bal)), staked: num((words(st)[0] || 0n) + big(ste)), poolPls: num(lp) * W.lpPls, poolRw: num(lpRw),
            fighters: bf.map(f => f.id), fightersBrawl: num(bfBrawl), nfts: null };
          row.worth = row.pls + (row.brawl + row.staked + row.poolRw + row.fightersBrawl) * W.price + row.poolPls;
          W.rows[a] = row;
        } catch { /* skipped this round */ }
        W.done++;
      }));
      onStep?.();
    }
    // NFT counts from PulseScan, slower, so last.
    for (const x of list.slice(0, 100)) {
      const a = x.wallet.toLowerCase(); if (!W.rows[a]) continue;
      try {
        const j = await (await fetch(`${CONFIG.api}/addresses/${a}/tokens?type=ERC-721%2CERC-1155`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(8000) })).json();
        W.rows[a].nfts = (j.items || []).reduce((s, t) => s + (Number(t.value) || 0), 0); W.rows[a].nftsMore = !!j.next_page_params;
      } catch { /* leave unknown */ }
    }
    onStep?.();
  } catch (e) { W.err = e.message || 'Could not count wallets.'; W.at = Date.now() - 270e3; onStep?.(); }
  finally { W.busy = false; }
}

// Ranked rows: wallets with anything at all, richest first.
export function ranked() {
  return (W.list || []).map(x => ({ ...x, wallet: x.wallet.toLowerCase(), ...(W.rows[x.wallet.toLowerCase()] || {}) }))
    .filter(x => x.worth > 0).sort((a, b) => b.worth - a.worth).map((x, i) => ({ ...x, rank: i + 1 }));
}
