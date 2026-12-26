// Optional Brawl image proxy — a Cloudflare Worker.
// Some NFT image servers refuse to show their images on other websites
// (browser error ERR_BLOCKED_BY_RESPONSE.NotSameOrigin). This Worker fetches
// the image itself and passes it on, so the game can display it.
//
// Set up: Cloudflare dashboard → Workers & Pages → Create → Worker → paste this
// file → Deploy. Then put the Worker's address in js/config.js, e.g.
//   imageProxy: 'https://brawl-img.YOURNAME.workers.dev/?url='
// and set ALLOWED_ORIGIN below to your game's address.

const ALLOWED_ORIGIN = '*';          // e.g. 'https://brawl.pages.dev'
const MAX_BYTES = 8 * 1024 * 1024;   // refuse files over 8 MB

export default {
  async fetch(request, env, ctx) {
    if (request.method !== 'GET') return new Response('Only GET', { status: 405 });
    const target = new URL(request.url).searchParams.get('url');
    let u;
    try { u = new URL(target); } catch { return new Response('Bad url', { status: 400 }); }
    if (!/^https?:$/.test(u.protocol)) return new Response('Bad url', { status: 400 });
    // don't let the proxy reach local or private addresses
    if (/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.|\[)/i.test(u.hostname)) return new Response('Blocked', { status: 403 });

    const cache = caches.default, key = new Request(request.url, { method: 'GET' });
    const hit = await cache.match(key);
    if (hit) return hit;

    const res = await fetch(u.toString(), { headers: { 'User-Agent': 'BrawlImageProxy/1.0', Accept: 'image/*' }, redirect: 'follow', cf: { cacheTtl: 86400 } });
    const type = res.headers.get('content-type') || '';
    if (!res.ok) return new Response('Upstream ' + res.status, { status: 502 });
    if (!/^image\//i.test(type)) return new Response('Not an image', { status: 415 });
    const len = Number(res.headers.get('content-length') || 0);
    if (len > MAX_BYTES) return new Response('Too large', { status: 413 });

    const out = new Response(res.body, { status: 200, headers: {
      'Content-Type': type,
      'Cache-Control': 'public, max-age=86400',
      'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'X-Content-Type-Options': 'nosniff'
    } });
    ctx.waitUntil(cache.put(key, out.clone()));
    return out;
  }
};
