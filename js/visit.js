// Anonymous visit counter for the public stats page. The browser keeps a random
// id (no wallet, name, IP or cookie) and sends it once per page per session.
import { CONFIG } from './config.js';

export function logVisit(page) {
  try {
    const sb = CONFIG.supabase;
    if (!sb?.url || !sb?.key || navigator.webdriver && !window.__allowVisit) return;
    if (sessionStorage.getItem('brawl.seen.' + page)) return;
    let vid = localStorage.getItem('brawl.vid');
    if (!/^[a-z0-9]{24}$/.test(vid || '')) {
      const a = crypto.getRandomValues(new Uint8Array(24));
      vid = Array.from(a, b => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
      localStorage.setItem('brawl.vid', vid);
    }
    sessionStorage.setItem('brawl.seen.' + page, '1');
    fetch(sb.url + '/rest/v1/rpc/log_visit', {
      method: 'POST', keepalive: true,
      headers: { 'content-type': 'application/json', apikey: sb.key, authorization: 'Bearer ' + sb.key },
      body: JSON.stringify({ p_vid: vid, p_page: page })
    }).catch(() => {});
  } catch {}
}
