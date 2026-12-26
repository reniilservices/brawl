// Wallet adapter.
// • Lists every browser wallet installed (EIP-6963: MetaMask, Rabby, ZKX, Internet
//   Money, Coinbase…) so one extension can't hide the others.
// • With a WalletConnect project ID (CONFIG.walletConnectProjectId) it also offers
//   "Phone wallet (WalletConnect)": QR code on desktop, one-tap app links on phones.
// • On a phone with no ID it offers to open Brawl inside a wallet app's browser.
// Brawl only reads the address: it never asks to sign or move anything here.
import { CONFIG } from './config.js';
import * as chain from './chain.js';

const found = new Map();   // uuid -> { info, provider }
if (typeof window !== 'undefined') {
  window.addEventListener('eip6963:announceProvider', e => { const d = e.detail; if (d?.info?.uuid && d.provider) found.set(d.info.uuid, d); });
  window.dispatchEvent(new Event('eip6963:requestProvider'));
}
const KEY = 'brawl.wallet.pick';   // which wallet app the player picked (rdns or name), kept across reloads
const remember = v => { try { localStorage.setItem(KEY, v); } catch {} };
const picked = () => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } };
const idOf = info => info.rdns || info.name || '';
const phone = () => /android|iphone|ipad|ipod/i.test(navigator.userAgent);
const hasWC = () => !!CONFIG.walletConnectProjectId;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let kit = null;
export let lastProvider = null;   // the wallet the player picked, for Supabase sign-in
async function loadKit() {
  if (kit) return kit;
  kit = await import('./vendor/walletkit.js');
  const url = location.origin + location.pathname.replace(/[^/]*$/, '');
  kit.initWalletKit({ projectId: CONFIG.walletConnectProjectId, rpc: CONFIG.rpc, name: 'Brawl', url: url.replace(/\/$/, ''), icon: url + 'icons/icon-192.png' });
  return kit;
}

// Deep links that open this page inside a wallet app's own browser.
function appLinks() {
  const u = location.href.replace(/^https?:\/\//, ''), full = location.href;
  return [
    { name: 'MetaMask', href: `https://metamask.app.link/dapp/${u}` },
    { name: 'Trust Wallet', href: `https://link.trustwallet.com/open_url?coin_id=60&url=${encodeURIComponent(full)}` },
    { name: 'Coinbase Wallet', href: `https://go.cb-w.com/dapp?cb_url=${encodeURIComponent(full)}` }
  ];
}

function picker() {
  return new Promise((resolve, reject) => {
    window.dispatchEvent(new Event('eip6963:requestProvider'));
    setTimeout(() => {
      const list = [...found.values()].sort((a, b) => (a.info.name > b.info.name ? 1 : -1));
      if (!list.length && window.ethereum) list.push({ info: { uuid: 'legacy', name: window.ethereum.isMetaMask ? 'MetaMask' : 'Browser wallet', icon: '' }, provider: window.ethereum });
      const box = document.createElement('div');
      box.className = 'wpick';
      box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Connect a wallet');
      const icon = i => i ? `<img src="${esc(i)}" alt="" width="28" height="28">` : '<span class="wico">◆</span>';
      box.innerHTML = `<div class="wpick-card">
  <div class="wpick-head"><b>Connect a wallet</b><button class="wpick-x" data-w="close" aria-label="Close">✕</button></div>
  ${list.length ? `<div class="wpick-sub">Browser wallets</div>${list.map(w => `<button class="wpick-row" data-w="inj" data-id="${esc(w.info.uuid)}">${icon(w.info.icon)}<span>${esc(w.info.name)}</span></button>`).join('')}` : ''}
  ${hasWC() ? `<div class="wpick-sub">${phone() ? 'Wallet apps' : 'Phone wallet'}</div><button class="wpick-row" data-w="wc"><span class="wico">⌁</span><span>WalletConnect${phone() ? ' (opens your wallet app)' : ' (scan a QR code)'}</span></button>` : ''}
  ${!list.length && phone() ? `<div class="wpick-sub">Open Brawl in your wallet app</div><p class="wpick-note">Phone browsers have no wallet built in. Open this page inside your wallet app, or paste your address on the home screen.</p>${appLinks().map(a => `<a class="wpick-row" href="${esc(a.href)}">${esc(a.name)}<span class="wpick-go">↗</span></a>`).join('')}<button class="wpick-row" data-w="copy"><span>Copy page link (for Internet Money and other wallet browsers)</span></button>` : ''}
  ${!list.length && !phone() && !hasWC() ? '<p class="wpick-note">No browser wallet found. Install MetaMask or Rabby, or paste an address on the home screen.</p>' : ''}
</div>`;
      document.body.appendChild(box);
      const close = err => { box.remove(); document.removeEventListener('keydown', onKey); if (err) reject(new Error(err)); };
      const onKey = e => { if (e.key === 'Escape') close('Wallet connection cancelled.'); };
      document.addEventListener('keydown', onKey);
      box.addEventListener('click', async e => {
        const b = e.target.closest('[data-w]');
        if (e.target === box) return close('Wallet connection cancelled.');
        if (!b) return;
        const w = b.dataset.w;
        if (w === 'close') return close('Wallet connection cancelled.');
        if (w === 'copy') { try { await navigator.clipboard.writeText(location.href); b.querySelector('span').textContent = 'Link copied: paste it in your wallet app\'s browser'; } catch {} return; }
        try {
          if (w === 'inj') {
            const sel = list.find(x => x.info.uuid === b.dataset.id);
            b.disabled = true; b.querySelector('span').textContent = `Check ${sel.info.name}…`;
            const a = await chain.connectWallet(sel.provider); lastProvider = sel.provider; remember(idOf(sel.info));
            close(); resolve(a);
          } else if (w === 'wc') {
            box.remove(); document.removeEventListener('keydown', onKey);
            const k = await loadKit(); const a = await k.connect(); lastProvider = k.provider(); remember('walletconnect'); resolve(a);
          }
        } catch (err) { close(err?.message || 'Wallet connection cancelled.'); }
      });
      box.querySelector('.wpick-row, .wpick-x').focus();
    }, 120);   // give extensions a moment to announce themselves
  });
}

export async function connect() { return picker(); }

// The wallet to sign in with: the one the player picked, never just window.ethereum
// (another extension, such as ZKX, can take that over). It must hold `address`.
// Returns null when it can't be found, so the caller can show the picker again.
export async function signer(address) {
  const holds = async p => { try { const a = await p.request({ method: 'eth_accounts' }); return (a || []).some(x => x.toLowerCase() === address.toLowerCase()); } catch { return false; } };
  if (lastProvider && await holds(lastProvider)) return lastProvider;
  const want = picked();
  if (want === 'walletconnect' && hasWC()) { try { const k = await loadKit(); const p = k.provider(); if (p && await holds(p)) return (lastProvider = p); } catch {} return null; }
  window.dispatchEvent(new Event('eip6963:requestProvider'));
  await new Promise(r => setTimeout(r, 150));
  const list = [...found.values()];
  const hit = list.find(w => want && idOf(w.info) === want);
  if (hit && await holds(hit.provider)) return (lastProvider = hit.provider);
  // Not remembered (older save): use the only installed wallet that already holds this address.
  const holders = []; for (const w of list) if (await holds(w.provider)) holders.push(w);
  if (holders.length === 1) { remember(idOf(holders[0].info)); return (lastProvider = holders[0].provider); }
  return null;
}
export const forget = () => { lastProvider = null; try { localStorage.removeItem(KEY); } catch {} };
export async function disconnect() { if (kit) { try { await kit.disconnect(); } catch {} } forget(); }
export function preload() { if (hasWC()) loadKit().catch(() => {}); }
