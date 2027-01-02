// Brawl service worker: makes the game installable and lets it open offline.
// Game files are fetched fresh when online (so new uploads show up straight away)
// and served from the cache when offline. Requests to other sites (PulseScan,
// the RPC, IPFS images, fonts) are never touched.
const CACHE = 'brawl-v1.37.0';
const SHELL = ['./', 'index.html', 'play.html', 'css/landing.css', 'js/landing.js', 'stats.html', 'css/stats.css', 'terms.html', 'privacy.html', 'css/legal.css', 'js/statspage.js', 'js/visit.js', 'manifest.webmanifest', 'css/brawl.css',
  'js/app.js', 'js/config.js', 'js/stats.js', 'js/battle.js', 'js/race.js', 'js/art.js', 'js/body.js',
  'js/images.js', 'js/arena3d.js', 'js/music.js', 'js/chain.js', 'js/wallet.js', 'js/cloud.js', 'js/escrow.js', 'js/store.js', 'js/bots.js', 'js/tourney.js', 'js/fighters.js', 'js/worth.js', 'js/share.js', 'js/arena-banner.js', 'css/arena.css',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req).then(r => r || (req.mode === 'navigate' ? caches.match(/\/play/.test(new URL(req.url).pathname) ? 'play.html' : 'index.html') : Response.error())))
  );
});
