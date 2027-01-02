// Share a fight result on X (v1.36). X holds back posts with outside links, so the post carries no link:
// the picture says brawlonpulse.xyz and the text tags @BrawlonPulse. On phones that can share files, the
// picture goes straight into the X app; elsewhere it's saved and X opens with the text filled in.

export function shareText(r) {
  const mvp = r.mvp ? ` MVP: ${r.mvp.name}${r.mvp.kos ? ` (${r.mvp.kos} KO${r.mvp.kos === 1 ? '' : 's'})` : ''}.` : '';
  return r.won
    ? `VICTORY in Brawl ⚔️ My pod beat ${r.opp} in ${r.title}.${mvp}\n\nEvery PulseChain NFT is a fighter. Who's next? @BrawlonPulse #PulseChain`
    : `Lost a close one in Brawl ⚔️ ${r.opp} took ${r.title}.${mvp} Rematch soon.\n\nEvery PulseChain NFT is a fighter. @BrawlonPulse #PulseChain`;
}

const loadImg = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });

// 1200x675 result card (X's preferred 16:9).
export async function resultCard(r, pics = []) {
  try { await document.fonts.load('64px Anton'); } catch { /* falls back to Impact */ }
  const c = document.createElement('canvas'); c.width = 1200; c.height = 675; const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 1200, 675); g.addColorStop(0, r.won ? '#12062a' : '#2a0718'); g.addColorStop(1, '#07060c');
  x.fillStyle = g; x.fillRect(0, 0, 1200, 675);
  // rays
  x.save(); x.translate(600, 760); for (let i = 0; i < 24; i++) { x.rotate(Math.PI / 12); x.fillStyle = i % 2 ? 'rgba(172,13,237,.07)' : 'rgba(0,222,249,.05)'; x.beginPath(); x.moveTo(0, 0); x.lineTo(-90, -1100); x.lineTo(90, -1100); x.fill(); } x.restore();
  const grad = x.createLinearGradient(200, 0, 1000, 0); grad.addColorStop(0, '#00def9'); grad.addColorStop(0.5, '#ac0ded'); grad.addColorStop(1, '#f40b74');
  // fighters (same-site pictures only, so the canvas stays readable)
  const shown = [];
  for (const p of pics.slice(0, 3)) { try { shown.push(await loadImg(p)); } catch { /* skip */ } }
  const top = shown.length ? 250 : 0;
  shown.forEach((im, i) => { const s = 210, gap = 24, w = shown.length * s + (shown.length - 1) * gap, x0 = 600 - w / 2 + i * (s + gap);
    x.fillStyle = '#0b0716'; x.fillRect(x0 - 6, 40 - 6, s + 12, s + 12); x.imageSmoothingEnabled = false; x.drawImage(im, x0, 40, s, s); });
  x.textAlign = 'center'; x.fillStyle = grad; x.font = `${shown.length ? 130 : 180}px Anton, Impact, sans-serif`;
  x.fillText(r.won ? 'VICTORY' : 'DEFEAT', 600, top + (shown.length ? 150 : 260));
  x.fillStyle = '#f3f0ff'; x.font = '800 34px Inter, system-ui, sans-serif';
  x.fillText(`${r.title} · vs ${r.opp}`.slice(0, 60), 600, top + (shown.length ? 205 : 330));
  if (r.mvp) { x.fillStyle = '#ffd23d'; x.font = '800 30px Inter, system-ui, sans-serif'; x.fillText(`MVP ${r.mvp.name}${r.mvp.kos ? ` · ${r.mvp.kos} KO${r.mvp.kos === 1 ? '' : 's'}` : ''}`.slice(0, 60), 600, top + (shown.length ? 250 : 385)); }
  x.fillStyle = grad; x.fillRect(0, 669, 1200, 6);
  try { const logo = await loadImg('/icons/icon-192.png'); x.drawImage(logo, 36, 585, 60, 60); } catch { /* no logo */ }
  x.textAlign = 'left'; x.fillStyle = '#f3f0ff'; x.font = '800 28px Inter, system-ui, sans-serif'; x.fillText('BRAWL', 110, 625);
  x.textAlign = 'right'; x.fillStyle = '#00def9'; x.fillText('brawlonpulse.xyz', 1164, 625);
  return new Promise(res => c.toBlob(b => res(b), 'image/png'));
}

export async function shareResult(r, pics) {
  const text = shareText(r), blob = await resultCard(r, pics).catch(() => null);
  const file = blob ? new File([blob], 'brawl-result.png', { type: 'image/png' }) : null;
  if (file && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], text }); return 'shared'; }
    catch (e) { if (e?.name === 'AbortError') return 'cancelled'; }
  }
  if (blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'brawl-result.png'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
  window.open('https://x.com/intent/post?text=' + encodeURIComponent(text), '_blank', 'noopener');
  return blob ? 'saved' : 'text';
}
