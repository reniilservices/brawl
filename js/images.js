// NFT images break in three common ways: the IPFS gateway in the link is dead
// or private, the server refuses to show images on other sites, or the link is
// gone. This builds a list of addresses to try in order; the page falls back to
// the next one when an image fails, and to a drawn portrait at the end.
import { CONFIG } from './config.js';

const CID = '(Qm[1-9A-HJ-NP-Za-km-z]{44}(?![1-9A-HJ-NP-Za-km-z])|b[a-z2-7]{50,})';
const RE_SCHEME = /^ipfs:\/\/(?:ipfs\/)?(.+)$/i;
const RE_PATH = new RegExp(`/ipfs/(${CID}(?:/[^?#]*)?)`);
const RE_SUB = new RegExp(`^https?://${CID}\\.ipfs\\.[^/]+(/[^?#]*)?`);

// Returns "CID/optional/path" for any IPFS-style address, or null.
export function cidPath(u) {
  if (!u) return null;
  u = String(u).trim();
  let m = u.match(RE_SCHEME); if (m) return m[1];
  m = u.match(RE_SUB); if (m) return m[1] + (m[2] || '');
  m = u.match(RE_PATH); if (m) return m[1];
  if (new RegExp(`^${CID}(/.*)?$`).test(u)) return u;   // a bare CID
  return null;
}

function safeDecode(p) { try { return decodeURIComponent(p); } catch { return p; } }

export function imageCandidates(...urls) {
  const out = [];
  for (const raw of urls.flat()) {
    if (!raw) continue;
    const u = String(raw).trim();
    if (/^data:image\//i.test(u)) { out.push(u); continue; }
    if (/^ar:\/\//i.test(u)) { out.push('https://arweave.net/' + u.slice(5)); continue; }
    const cp = cidPath(u);
    if (cp) {
      // some NFTs store file names encoded twice ("Screen%2520Shot"): try the fixed name first
      const paths = /%25[0-9a-f]{2}/i.test(cp) ? [safeDecode(cp), cp] : [cp];
      paths.forEach(p => CONFIG.ipfsGateways.forEach(g => out.push(g + p)));
    }
    if (/^https?:\/\//i.test(u)) {
      out.push(u);
      if (CONFIG.imageProxy) out.push(CONFIG.imageProxy + encodeURIComponent(cp ? CONFIG.ipfsGateways[0] + cp : u));
    }
  }
  // last resort: Brawl's own image relay fetches the first web address for us
  const first = out.find(u => /^https:/.test(u));
  if (CONFIG.imgRelay && first) out.push(CONFIG.imgRelay + encodeURIComponent(first));
  return [...new Set(out)];
}
