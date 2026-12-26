// Crash-style battle view: two lines race upward.
// Each team's line is 1 + the share of the rival team's total HP it has drained,
// so it climbs from 1.00× to 2.00× (rival wiped out). The first line to reach
// 2.00× wins; when the battle ends the loser's line crashes.
const CYAN = '#00def9', PINK = '#f40b74';

export function raceSeries(res) {
  const maxA = res.units.filter(u => u.side === 'A').reduce((a, u) => a + u.maxHp, 0);
  const maxB = res.units.filter(u => u.side === 'B').reduce((a, u) => a + u.maxHp, 0);
  const left = (hp, side) => res.units.filter(u => u.side === side).reduce((a, u) => a + Math.max(0, hp[u.id] ?? u.maxHp), 0);
  const a = [1], b = [1];
  for (const ev of res.events) {
    a.push(1 + (maxB - left(ev.hp, 'B')) / maxB);   // you drain the rival
    b.push(1 + (maxA - left(ev.hp, 'A')) / maxA);   // the rival drains you
  }
  return { a, b, n: res.events.length };
}

// p = progress in events (fractional while a step animates). crash = 0..1 once finished.
export function drawRace(cv, series, p, opts = {}) {
  if (!cv) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight;
  if (!W || !H) return;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  const padL = 8, padR = 84, padT = 22, padB = 22;
  const xMax = Math.max(10, Math.ceil(p) + 2, opts.done ? series.n : 0);
  const X = i => padL + (i / xMax) * (W - padL - padR);
  const Y = v => padT + (2 - v) * (H - padT - padB);
  // grid
  g.font = '700 11px Inter, sans-serif'; g.textBaseline = 'middle';
  for (let v = 1; v <= 2.0001; v += 0.25) {
    g.strokeStyle = v >= 2 ? 'rgba(249,4,12,.75)' : 'rgba(179,168,214,.14)';
    g.setLineDash(v >= 2 ? [6, 5] : []); g.lineWidth = v >= 2 ? 2 : 1;
    g.beginPath(); g.moveTo(padL, Y(v)); g.lineTo(W - padR + 6, Y(v)); g.stroke();
    g.fillStyle = v >= 2 ? '#ff5a7a' : 'rgba(179,168,214,.6)';
    g.fillText(v >= 2 ? 'K.O. 2.00×' : v.toFixed(2) + '×', W - padR + 10, Y(v));
  }
  g.setLineDash([]);
  const at = (arr, t) => { const i = Math.floor(t), f = t - i; return i >= arr.length - 1 ? arr[arr.length - 1] : arr[i] + (arr[i + 1] - arr[i]) * f; };
  const line = (arr, col, crashing) => {
    const end = Math.min(p, arr.length - 1);
    const pts = [];
    for (let i = 0; i <= Math.floor(end); i++) pts.push([X(i), Y(arr[i])]);
    pts.push([X(end), Y(at(arr, end))]);
    let tip = pts[pts.length - 1];
    if (crashing > 0) { const drop = [tip[0] + 10 * crashing, tip[1] + (Y(1) + 14 - tip[1]) * Math.min(1, crashing * 1.4)]; pts.push(drop); tip = drop; }
    // area
    const grad = g.createLinearGradient(0, padT, 0, H - padB);
    grad.addColorStop(0, col + '55'); grad.addColorStop(1, col + '00');
    g.beginPath(); g.moveTo(pts[0][0], Y(1)); pts.forEach(q => g.lineTo(q[0], q[1])); g.lineTo(tip[0], Y(1)); g.closePath(); g.fillStyle = grad; g.fill();
    // line with glow
    g.save(); g.shadowColor = col; g.shadowBlur = 12; g.strokeStyle = crashing > 0 ? '#f9040c' : col; g.lineWidth = 3.5; g.lineJoin = 'round'; g.lineCap = 'round';
    g.beginPath(); pts.forEach((q, k) => (k ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.stroke(); g.restore();
    return { tip, v: crashing > 0 ? null : at(arr, end) };
  };
  const loser = opts.done ? (opts.winner === 'A' ? 'b' : 'a') : null;
  const ta = line(series.a, CYAN, loser === 'a' ? opts.crash : 0);
  const tb = line(series.b, PINK, loser === 'b' ? opts.crash : 0);
  // tip labels: keep them apart
  const lab = (t, col, name) => {
    g.beginPath(); g.arc(t.tip[0], t.tip[1], 5, 0, 7); g.fillStyle = col; g.fill();
    g.font = '800 12px Inter, sans-serif';
    const txt = t.v === null ? `${name} CRASHED` : `${name} ${t.v.toFixed(2)}×`;
    const w = g.measureText(txt).width + 10;
    let x = Math.min(t.tip[0] + 8, W - padR - w + 54), y = t.yLab;
    g.fillStyle = 'rgba(7,6,12,.85)'; g.fillRect(x, y - 10, w, 20);
    g.strokeStyle = t.v === null ? '#f9040c' : col; g.lineWidth = 1.5; g.strokeRect(x, y - 10, w, 20);
    g.fillStyle = t.v === null ? '#ff5a7a' : col; g.fillText(txt, x + 5, y);
  };
  ta.yLab = ta.tip[1]; tb.yLab = tb.tip[1];
  if (Math.abs(ta.yLab - tb.yLab) < 22) { const mid = (ta.yLab + tb.yLab) / 2, up = ta.yLab <= tb.yLab; ta.yLab = mid + (up ? -11 : 11); tb.yLab = mid + (up ? 11 : -11); }
  lab(ta, CYAN, opts.me || 'You'); lab(tb, PINK, opts.opp || 'Rival');
  if (opts.done && opts.crash > 0.3) {
    g.save(); g.globalAlpha = Math.min(1, (opts.crash - 0.3) * 2);
    g.font = '400 40px Anton, Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 6; g.strokeStyle = '#07060c';
    const msg = opts.winner === 'A' ? 'YOU WIN' : 'CRASHED';
    g.strokeText(msg, (W - padR) / 2, H / 2); g.fillStyle = opts.winner === 'A' ? CYAN : '#f9040c'; g.fillText(msg, (W - padR) / 2, H / 2);
    g.restore();
  }
}
