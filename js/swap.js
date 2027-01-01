// Brawl swap page: PLS <-> $BRAWL through the PulseX pool, from the visitor's own wallet.
// Quotes come from the router (getAmountsOut). $BRAWL burns 1% of every transfer, so:
//  - buying: the wallet receives 99% of what the pool sends;
//  - selling: the pool receives 99% of what the wallet sends.
// Both swaps use the router's fee-on-transfer functions, with a minimum set from the quote.
import { CONFIG } from './config.js';
const { ethers } = window;

const N = CONFIG.brawlNft, TOKEN = N.token, ROUTER = N.router, WPLS = ethers.getAddress(N.wpls), PAIR = CONFIG.pools.pair;
const EXPLORER = 'https://ipfs.scan.pulsechain.com';
const BURN = 99n; // percent that arrives after the 1% burn
const ROUTER_ABI = [
  'function getAmountsOut(uint amountIn, address[] path) view returns (uint[])',
  'function swapExactETHForTokensSupportingFeeOnTransferTokens(uint amountOutMin, address[] path, address to, uint deadline) payable',
  'function swapExactTokensForETHSupportingFeeOnTransferTokens(uint amountIn, uint amountOutMin, address[] path, address to, uint deadline)'
];
const ERC20 = ['function balanceOf(address) view returns (uint256)', 'function allowance(address,address) view returns (uint256)', 'function approve(address,uint256) returns (bool)'];
const PAIR_ABI = ['function getReserves() view returns (uint112,uint112,uint32)', 'function token0() view returns (address)'];

const $ = id => document.getElementById(id);
const read = new ethers.JsonRpcProvider(CONFIG.rpc, 369, { staticNetwork: true });
const rRouter = new ethers.Contract(ROUTER, ROUTER_ABI, read), rToken = new ethers.Contract(TOKEN, ERC20, read), rPair = new ethers.Contract(PAIR, PAIR_ABI, read);

const S = { buy: true, slip: 3, me: null, signer: null, provider: null, quote: null, bal: { pls: null, tok: null }, busy: false };
try { const s = Number(localStorage.getItem('brawl.swap.slip')); if ([1, 3, 5].includes(s)) S.slip = s; } catch {}

// ---------- formatting ----------
const fmt = (wei, d = 4) => {
  if (wei == null) return '–';
  const n = Number(ethers.formatEther(wei));
  if (n === 0) return '0';
  if (n >= 1e6) return n.toLocaleString('en-US', { maximumFractionDigits: 0 });
  if (n >= 1) return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return n.toPrecision(d);
};
const tokHtml = buy => buy
  ? ['<img src="brand/pls-icon.svg" alt="">PLS', '<img src="brand/brawl-token-256.png" alt="">BRAWL']
  : ['<img src="brand/brawl-token-256.png" alt="">BRAWL', '<img src="brand/pls-icon.svg" alt="">PLS'];
const msg = (t, cls = '') => { const m = $('msg'); m.className = 'msg ' + cls; m.innerHTML = t; };
const parseIn = () => { const v = $('amtIn').value.replace(/[, ]/g, ''); if (!/^\d*\.?\d*$/.test(v) || !v || v === '.') return 0n; try { return ethers.parseEther(v); } catch { return 0n; } };

// ---------- quotes ----------
let qSeq = 0;
async function quote() {
  const inWei = parseIn(), seq = ++qSeq;
  if (inWei === 0n) { S.quote = null; render(); return; }
  try {
    const [res, t0] = await Promise.all([rPair.getReserves(), rPair.token0()]);
    const tokIs0 = t0.toLowerCase() === TOKEN.toLowerCase(), rTok = tokIs0 ? res[0] : res[1], rPls = tokIs0 ? res[1] : res[0];
    let out, spotOut;
    if (S.buy) {
      const a = await rRouter.getAmountsOut(inWei, [WPLS, TOKEN]);
      out = a[1] * BURN / 100n;                                  // what reaches the wallet
      spotOut = inWei * rTok / rPls * BURN / 100n;
    } else {
      const arrives = inWei * BURN / 100n;                       // what reaches the pool
      const a = await rRouter.getAmountsOut(arrives, [TOKEN, WPLS]);
      out = a[1];
      spotOut = arrives * rPls / rTok;
    }
    if (seq !== qSeq) return;
    const impact = spotOut > 0n ? Number((spotOut - out) * 10000n / spotOut) / 100 : 0;
    const minOut = out * BigInt(100 - S.slip) / 100n;
    const price = rTok > 0n ? Number(rPls * 1000000n / rTok) / 1e6 : 0;   // PLS per BRAWL
    S.quote = { inWei, out, minOut, impact, price };
  } catch (e) {
    if (seq !== qSeq) return;
    S.quote = { error: 'Could not get a price from PulseX just now. Try again in a moment.' };
  }
  render();
}
let qTimer = 0;
const quoteSoon = () => { clearTimeout(qTimer); qTimer = setTimeout(quote, 300); };

// ---------- balances ----------
async function balances() {
  if (!S.me) { S.bal = { pls: null, tok: null }; render(); return; }
  try { const [p, t] = await Promise.all([read.getBalance(S.me), rToken.balanceOf(S.me)]); S.bal = { pls: p, tok: t }; } catch {}
  render();
}

// ---------- render ----------
function render() {
  const [fromT, toT] = tokHtml(S.buy);
  $('fromTok').innerHTML = fromT; $('toTok').innerHTML = toT;
  const fromBal = S.buy ? S.bal.pls : S.bal.tok, toBal = S.buy ? S.bal.tok : S.bal.pls;
  $('fromBal').textContent = 'Balance ' + (fromBal == null ? '–' : fmt(fromBal));
  $('toBal').textContent = 'Balance ' + (toBal == null ? '–' : fmt(toBal));
  document.querySelectorAll('[data-slip]').forEach(b => b.classList.toggle('on', Number(b.dataset.slip) === S.slip));
  const q = S.quote, iw = $('impactWarn');
  $('amtOut').textContent = q && !q.error ? fmt(q.out) : '0';
  $('price').textContent = q && !q.error ? `1 BRAWL = ${q.price.toPrecision(4)} PLS` : '–';
  $('minOut').textContent = q && !q.error ? `${fmt(q.minOut)} ${S.buy ? 'BRAWL' : 'PLS'}` : '–';
  $('impact').textContent = q && !q.error ? `${q.impact.toFixed(2)}%` : '–';
  iw.hidden = !(q && !q.error && q.impact >= 5);
  if (!iw.hidden) { iw.classList.toggle('bad', q.impact >= 15); iw.textContent = q.impact >= 15 ? `This swap moves the price by ${q.impact.toFixed(1)}%. The pool is small for this amount: you'd get much less than the current price. Try a smaller amount.` : `This swap moves the price by ${q.impact.toFixed(1)}%. Consider a smaller amount.`; }

  const go = $('go'); go.disabled = S.busy;
  $('who').textContent = S.me ? S.me.slice(0, 6) + '…' + S.me.slice(-4) : 'Connect wallet';
  if (!S.me) { go.textContent = 'Connect wallet'; go.dataset.act = 'connect'; return; }
  if (S.busy) return;
  if (q?.error) { go.textContent = 'Swap'; go.disabled = true; msg(q.error, 'err'); return; }
  if (!q) { go.textContent = 'Enter an amount'; go.disabled = true; go.dataset.act = ''; return; }
  if (fromBal != null && q.inWei > fromBal) { go.textContent = `Not enough ${S.buy ? 'PLS' : 'BRAWL'}`; go.disabled = true; go.dataset.act = ''; return; }
  if (!S.buy && S.needApprove) { go.textContent = 'Allow PulseX to use your BRAWL'; go.dataset.act = 'approve'; return; }
  go.textContent = S.buy ? 'Buy BRAWL' : 'Sell BRAWL'; go.dataset.act = 'swap';
}

async function checkAllowance() {
  S.needApprove = false;
  if (S.buy || !S.me || !S.quote || S.quote.error) return render();
  try { S.needApprove = (await rToken.allowance(S.me, ROUTER)) < S.quote.inWei; } catch { S.needApprove = true; }
  render();
}

// ---------- wallet ----------
const wallets = new Map();
window.addEventListener('eip6963:announceProvider', ev => { const { info, provider } = ev.detail || {}; if (info && provider) wallets.set(info.uuid || info.name, { info, provider }); });
window.dispatchEvent(new Event('eip6963:requestProvider'));

function pick() {
  const list = [...wallets.values()];
  if (!list.length && window.ethereum) list.push({ info: { name: 'Browser wallet', icon: '' }, provider: window.ethereum });
  if (list.length === 1) return connect(list[0].provider);
  const box = $('wallets');
  box.innerHTML = list.map((w, i) => `<button type="button" data-w="${i}">${w.info.icon ? `<img src="${w.info.icon}" alt="">` : ''}${w.info.name.replace(/[<>&"]/g, '')}</button>`).join('');
  $('noWallet').hidden = list.length > 0;
  box.onclick = e => { const b = e.target.closest('[data-w]'); if (!b) return; $('picker').close(); connect(list[Number(b.dataset.w)].provider); };
  $('picker').showModal();
}

async function connect(p) {
  try {
    S.provider = new ethers.BrowserProvider(p, 'any');
    const accs = await S.provider.send('eth_requestAccounts', []);
    const net = await S.provider.getNetwork();
    if (net.chainId !== 369n) {
      try { await S.provider.send('wallet_switchEthereumChain', [{ chainId: '0x171' }]); }
      catch (e) {
        if (e?.error?.code === 4902 || e?.code === 4902 || /Unrecognized chain/i.test(e?.message || '')) await S.provider.send('wallet_addEthereumChain', [{ chainId: '0x171', chainName: 'PulseChain', nativeCurrency: { name: 'Pulse', symbol: 'PLS', decimals: 18 }, rpcUrls: [CONFIG.rpc], blockExplorerUrls: [EXPLORER] }]);
        else throw new Error('Switch your wallet to PulseChain to swap.');
      }
      S.provider = new ethers.BrowserProvider(p, 'any');
    }
    S.signer = await S.provider.getSigner();
    S.me = ethers.getAddress(accs[0]);
    p.on?.('accountsChanged', a => { S.me = a?.[0] ? ethers.getAddress(a[0]) : null; S.provider.getSigner().then(s => (S.signer = s)).catch(() => {}); balances(); checkAllowance(); });
    p.on?.('chainChanged', () => location.reload());
    msg('');
    await balances(); await checkAllowance();
  } catch (e) { msg(e?.shortMessage || e?.message || 'Wallet connection cancelled.', 'err'); }
}

// ---------- actions ----------
const gas = async (c, fn, args, value) => { try { const g = await c[fn].estimateGas(...args, value ? { value } : {}); return g * 3n / 2n + 30000n; } catch { return undefined; } };
async function waitTx(tx, what) {
  msg(`${what}: waiting for PulseChain… <a href="${EXPLORER}/tx/${tx.hash}" target="_blank" rel="noopener">View</a>`);
  const rc = await tx.wait();
  if (rc.status !== 1) throw new Error(`${what} failed on PulseChain. Only gas was spent.`);
  return rc;
}
const niceErr = e => {
  const m = e?.shortMessage || e?.info?.error?.message || e?.message || 'Cancelled.';
  if (/user rejected|denied|ACTION_REJECTED/i.test(m) || e?.code === 'ACTION_REJECTED' || e?.code === 4001) return 'Cancelled in your wallet.';
  if (/INSUFFICIENT_OUTPUT_AMOUNT|K\b/.test(m)) return 'The price moved past your slippage before the swap went through. Nothing was swapped. Try again, or raise slippage.';
  if (/insufficient funds/i.test(m)) return 'Not enough PLS for this swap and gas.';
  if (/missing revert data|execution reverted|EXPIRED|TRANSFER_FAILED/i.test(m)) return 'PulseX refused this swap, so nothing was swapped. The price may have moved: try again, or a smaller amount.';
  return m.length > 180 ? m.slice(0, 180) + '…' : m;
};

async function approve() {
  S.busy = true; render(); msg('Confirm in your wallet: allow PulseX to use your BRAWL.');
  try {
    const t = new ethers.Contract(TOKEN, ERC20, S.signer), amt = S.quote.inWei;
    const tx = await t.approve(ROUTER, amt, { gasLimit: await gas(t, 'approve', [ROUTER, amt]) });
    await waitTx(tx, 'Allowing');
    msg('Done. Now press Sell BRAWL.', 'ok');
  } catch (e) { msg(niceErr(e), 'err'); }
  S.busy = false; await checkAllowance();
}

async function swap() {
  await quote();
  const q = S.quote; if (!q || q.error) return;
  S.busy = true; render();
  let chainNow = 0; try { chainNow = (await read.getBlock('latest')).timestamp; } catch {}
  const deadline = Math.max(Math.floor(Date.now() / 1000), Number(chainNow)) + 600;   // chain time, in case the device clock is off
  try {
    const r = new ethers.Contract(ROUTER, ROUTER_ABI, S.signer);
    let tx;
    if (S.buy) {
      msg(`Confirm in your wallet: ${fmt(q.inWei)} PLS for at least ${fmt(q.minOut)} BRAWL.`);
      const args = [q.minOut, [WPLS, TOKEN], S.me, deadline];
      tx = await r.swapExactETHForTokensSupportingFeeOnTransferTokens(...args, { value: q.inWei, gasLimit: await gas(r, 'swapExactETHForTokensSupportingFeeOnTransferTokens', args, q.inWei) });
    } else {
      msg(`Confirm in your wallet: ${fmt(q.inWei)} BRAWL for at least ${fmt(q.minOut)} PLS.`);
      const args = [q.inWei, q.minOut, [TOKEN, WPLS], S.me, deadline];
      tx = await r.swapExactTokensForETHSupportingFeeOnTransferTokens(...args, { gasLimit: await gas(r, 'swapExactTokensForETHSupportingFeeOnTransferTokens', args) });
    }
    await waitTx(tx, 'Swapping');
    msg(`Swapped. <a href="${EXPLORER}/tx/${tx.hash}" target="_blank" rel="noopener">View transaction</a>`, 'ok');
    $('amtIn').value = ''; S.quote = null;
  } catch (e) { msg(niceErr(e), 'err'); }
  S.busy = false; await balances(); await checkAllowance();
}

// ---------- events ----------
$('who').onclick = () => (S.me ? null : pick());
$('go').onclick = () => { const a = $('go').dataset.act; if (a === 'connect') pick(); else if (a === 'approve') approve(); else if (a === 'swap') swap(); };
$('amtIn').addEventListener('input', () => { msg(''); quoteSoon(); setTimeout(checkAllowance, 700); });
$('flip').onclick = () => { S.buy = !S.buy; $('amtIn').value = ''; S.quote = null; msg(''); render(); checkAllowance(); };
$('fromBal').onclick = () => {
  const b = S.buy ? S.bal.pls : S.bal.tok; if (b == null) return;
  const keep = S.buy ? ethers.parseEther('20000') : 0n;          // leave PLS for gas
  const v = b > keep ? b - keep : 0n;
  $('amtIn').value = ethers.formatEther(v).replace(/\.0$/, ''); quote().then(checkAllowance);
};
document.querySelectorAll('[data-slip]').forEach(b => b.onclick = () => { S.slip = Number(b.dataset.slip); try { localStorage.setItem('brawl.swap.slip', String(S.slip)); } catch {} quote(); });
$('tokenAddr').textContent = TOKEN;
$('copyAddr').onclick = () => navigator.clipboard?.writeText(TOKEN).then(() => ($('copyAddr').textContent = 'Copied'));
$('chart').href = `https://dexscreener.com/pulsechain/${PAIR}`;
$('pulsex').href = `https://app.pulsex.com/swap?outputCurrency=${TOKEN}`;
$('watch').onclick = async () => {
  const p = S.provider?.provider || [...wallets.values()][0]?.provider || window.ethereum;
  if (!p) return msg('Connect a wallet first.', 'err');
  try { await p.request({ method: 'wallet_watchAsset', params: { type: 'ERC20', options: { address: TOKEN, symbol: 'BRAWL', decimals: 18, image: location.origin + '/brand/brawl-token-256.png' } } }); }
  catch (e) { msg(niceErr(e), 'err'); }
};
// ?buy=10000 or ?sell=50000 pre-fills an amount (used by links from the game)
{ const u = new URLSearchParams(location.search); if (u.get('sell')) { S.buy = false; $('amtIn').value = u.get('sell'); } else if (u.get('buy')) $('amtIn').value = u.get('buy'); }
render(); quote();
setInterval(() => { if (!S.busy && parseIn() > 0n) quote(); }, 15000);
