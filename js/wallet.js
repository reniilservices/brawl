// Wallet adapter.
// • With a WalletConnect project ID (CONFIG.walletConnectProjectId) the Reown
//   AppKit modal opens: phone wallets via WalletConnect (QR code on desktop,
//   one-tap app links on phones) plus browser-extension wallets. No need to
//   open Brawl inside a wallet app.
// • Without one, it falls back to a browser wallet (window.ethereum).
// Brawl only reads the address: it never asks to sign or move anything here.
import { CONFIG } from './config.js';
import * as chain from './chain.js';

let kit = null;
const hasWC = () => !!CONFIG.walletConnectProjectId;

async function loadKit() {
  if (kit) return kit;
  kit = await import('./vendor/walletkit.js');
  const url = location.origin + location.pathname.replace(/[^/]*$/, '');
  kit.initWalletKit({ projectId: CONFIG.walletConnectProjectId, rpc: CONFIG.rpc, name: 'Brawl', url: url.replace(/\/$/, ''), icon: url + 'icons/icon-192.png' });
  return kit;
}

export async function connect() {
  if (hasWC()) { const k = await loadKit(); return k.connect(); }
  if (chain.hasWallet()) return chain.connectWallet();
  const phone = /android|iphone|ipad|ipod/i.test(navigator.userAgent);
  throw new Error(phone
    ? 'No wallet in this browser. Phone wallets connect through WalletConnect, which needs a project ID in config.js (see README). For now, paste your address below.'
    : 'No wallet found. Install a browser wallet such as Rabby or MetaMask, or paste an address below.');
}

export async function disconnect() { if (kit) { try { await kit.disconnect(); } catch {} } }

// Warm up the modal code on first touch of the Connect button, so it opens fast.
export function preload() { if (hasWC()) loadKit().catch(() => {}); }
