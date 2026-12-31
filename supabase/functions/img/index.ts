// Image relay for the 3D view. Browsers only let a page read an image's pixels when
// its host allows it, and many NFT hosts don't. This fetches a public NFT image and
// returns it with that permission. GET /functions/v1/img?u=<https url>
// Limits: https only, no IP addresses or local names, images only, 6 MB, 10 s.
const MAX = 6 * 1024 * 1024;
const HEAD = {
  'Access-Control-Allow-Origin': '*',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:",
};
const fail = (msg: string, status = 400) => new Response(msg, { status, headers: { ...HEAD, 'Content-Type': 'text/plain' } });

function allowed(raw: string | null): URL | null {
  if (!raw) return null;
  let u: URL; try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return null;
  const h = u.hostname.toLowerCase();
  if (!h.includes('.') || /^[\d.]+$/.test(h) || h.includes(':') || /(^|\.)(localhost|local|internal|supabase\.co)$/.test(h)) return null;
  return u;
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: { ...HEAD, 'Access-Control-Allow-Methods': 'GET, OPTIONS' } });
  if (req.method !== 'GET') return fail('GET only', 405);
  const u = allowed(new URL(req.url).searchParams.get('u'));
  if (!u) return fail('Not an allowed image address');
  try {
    const r = await fetch(u, { redirect: 'follow', signal: AbortSignal.timeout(10000), headers: { 'User-Agent': 'BrawlImageRelay/1.0', Accept: 'image/*' } });
    if (!r.ok || !r.body) return fail('Image host answered ' + r.status, 502);
    if (!allowed(r.url)) return fail('Redirected to a blocked address', 502);
    const type = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!type.startsWith('image/')) return fail('Not an image', 415);
    if (Number(r.headers.get('content-length') || 0) > MAX) return fail('Image too large', 413);
    const reader = r.body.getReader(), parts: Uint8Array[] = []; let n = 0;
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      n += value.length; if (n > MAX) { reader.cancel(); return fail('Image too large', 413); }
      parts.push(value);
    }
    const body = new Uint8Array(n); let o = 0; for (const p of parts) { body.set(p, o); o += p.length; }
    return new Response(body, { headers: { ...HEAD, 'Content-Type': type, 'Cache-Control': 'public, max-age=604800, immutable' } });
  } catch (e) {
    return fail('Could not fetch the image', 504);
  }
});
