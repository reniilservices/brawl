// Brawl wallet kit: Reown AppKit (WalletConnect + browser wallets) for PulseChain.
// Built once with esbuild into brawl/js/vendor/walletkit.js; loaded only when a
// player taps Connect wallet.
import { createAppKit } from '@reown/appkit';
import { EthersAdapter } from '@reown/appkit-adapter-ethers';
import { pulsechain } from '@reown/appkit/networks';

let kit = null;
export function initWalletKit({ projectId, rpc, name, url, icon }) {
  if (kit) return kit;
  kit = createAppKit({
    adapters: [new EthersAdapter()],
    networks: [pulsechain],
    defaultNetwork: pulsechain,
    projectId,
    metadata: { name, description: 'PulseChain NFT auto-battler', url, icons: [icon] },
    customRpcUrls: rpc ? { 'eip155:369': [{ url: rpc }] } : undefined,
    features: { analytics: false, email: false, socials: false, swaps: false, onramp: false, send: false, history: false },
    themeMode: 'dark',
    themeVariables: { '--w3m-accent': '#ac0ded', '--w3m-color-mix': '#07060c', '--w3m-color-mix-strength': 30, '--w3m-border-radius-master': '2px', '--w3m-font-family': 'Inter, system-ui, sans-serif' }
  });
  return kit;
}
// Opens the modal and resolves with the connected address (or rejects if closed).
export function connect() {
  return new Promise((resolve, reject) => {
    const done = a => { un1 && un1(); un2 && un2(); resolve(a.toLowerCase()); };
    const now = kit.getAddress && kit.getAddress();
    if (now) return resolve(now.toLowerCase());
    let opened = false;
    const un1 = kit.subscribeAccount(acc => { if (acc && acc.address && acc.isConnected) done(acc.address); });
    const un2 = kit.subscribeState(st => { if (st.open) opened = true; else if (opened) { setTimeout(() => { const a = kit.getAddress && kit.getAddress(); if (a) done(a); else { un1 && un1(); un2 && un2(); reject(new Error('Wallet connection cancelled.')); } }, 300); } });
    kit.open({ view: 'Connect' });
  });
}
export const address = () => (kit && kit.getAddress && kit.getAddress()) || null;
export const provider = () => (kit && kit.getWalletProvider && kit.getWalletProvider()) || null;
export const disconnect = () => kit && kit.disconnect();
