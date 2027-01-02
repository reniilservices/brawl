// Brawl launch console: deploys the contracts and opens the PulseX pool from the visitor's own wallet.
// Every transaction is confirmed in that wallet; no key ever touches this page. Progress is kept in
// localStorage, and a transaction sent just before a reload is picked up again from its hash.
const { ethers } = window;
const KEY = 'brawl.deploy.v1';
const DEAD = '0x000000000000000000000000000000000000dEaD';
const SCAN = 'https://scan.pulsechain.com';
const ROUTER_ABI = [
  'function factory() view returns (address)', 'function WETH() view returns (address)', 'function WPLS() view returns (address)',
  'function getAmountsOut(uint amountIn, address[] path) view returns (uint[])',
  'function addLiquidityETH(address token,uint amountTokenDesired,uint amountTokenMin,uint amountETHMin,address to,uint deadline) payable returns (uint,uint,uint)',
  'function swapExactETHForTokensSupportingFeeOnTransferTokens(uint amountOutMin,address[] path,address to,uint deadline) payable'
];
const FACTORY_ABI = ['function getPair(address,address) view returns (address)'];
const DEFAULTS = {
  treasury: '', team: '', operator: '',
  supply: '1000000000', poolPls: '5000000', teamLockDays: '365',
  nftPrices: '500000, 750000, 1000000', placeholder: 'https://brawlonpulse.xyz/nft/placeholder.json',
  plsTiers: '25000, 50000, 100000', brawlTiers: '2000000, 4000000, 8000000',
  firstBuy: '0', rewardAmount: '2000000', rewardDays: '30', lpRewardsTo: '', launchLock: '180', farmAmount: '2000000', farmDays: '30',
  router: '0x165C3410fC91EF562C50559f7d2289fEbed552d9',
  expectFactory: '0x29eA7545DEf87022BAdc76323F373EA1e707C523',
  expectWpls: '0xA1077a294dDE1B09bB078844df40758a5D0f9a27'
};
const REHEARSAL = { poolPls: '1000', nftPrices: '10, 20, 30', plsTiers: '1, 2, 3', brawlTiers: '100, 200, 300', firstBuy: '0', rewardAmount: '1000', rewardDays: '7', farmAmount: '1000', farmDays: '7' };
const FIELDS = [
  ['treasury', 'Treasury wallet', 'Gets 25% of $BRAWL and the escrow\'s 10% share. A multisig is best.', 'addr'],
  ['team', 'Team wallet', 'Gets the 5% team share when the lock ends.', 'addr'],
  ['operator', 'Escrow operator wallet', 'The game server\'s key (a brand-new wallet). It only reports results.', 'addr'],
  ['supply', 'Total $BRAWL supply', 'Whole tokens.', 'num'],
  ['poolPls', 'PLS for the PulseX pool', 'Paired with 40% of the supply. Sets the starting price.', 'num'],
  ['teamLockDays', 'Team lock (days)', '', 'num'],
  ['nftPrices', 'NFT prices, stages 1-3 (PLS)', '123 NFTs per stage. Fixed for good once deployed.', 'list3'],
  ['placeholder', 'NFT placeholder metadata URL', 'Shown until the art is revealed.', 'text'],
  ['plsTiers', 'Escrow PLS tiers 1-3', 'Bronze, Silver, Gold in PLS. Must match the game settings.', 'list3'],
  ['brawlTiers', 'Escrow $BRAWL tiers 4-6', 'Bronze, Silver, Gold in $BRAWL. Must match the game settings.', 'list3'],
  ['lpRewardsTo', 'Launch liquidity owner', 'Owns the launch liquidity position and its rewards. Blank = the treasury (a multisig is best).', 'addrOpt'],
  ['launchLock', 'Launch liquidity lock (days)', '180, 90 or 30: the owner can remove it early for the penalty (20% shrinking to 0), or with none after the lock. 0 = locked for good, never removable.', 'lock'],
  ['firstBuy', 'First buy after the pool opens (PLS)', '0 skips it. Buys $BRAWL for the launch wallet.', 'num'],
  ['rewardAmount', 'Staking rewards top-up ($BRAWL)', 'Used by the treasury action.', 'num'],
  ['rewardDays', 'Staking rewards period (days)', '7 to 365.', 'num'],
  ['farmAmount', 'liquidity locker rewards top-up ($BRAWL)', 'Used by the treasury action.', 'num'],
  ['farmDays', 'liquidity locker rewards period (days)', '7 to 365.', 'num'],
  ['router', 'PulseX router', 'Checked on-chain before anything is sent.', 'addr'],
  ['expectFactory', 'Expected PulseX factory', 'The router must report this factory.', 'addr'],
  ['expectWpls', 'Expected WPLS', 'The router must report this WPLS.', 'addr']
];

// ---------- state ----------
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
let S = Object.assign({ cfg: { ...DEFAULTS }, addr: {}, done: {}, pending: null, deployer: '' }, load());
S.cfg = { ...DEFAULTS, ...S.cfg };
const save = () => localStorage.setItem(KEY, JSON.stringify(S));
let provider = null, signer = null, me = '', chainId = 0, wallets = new Map(), busy = false, A = null;

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => Number(n).toLocaleString('en-US', { maximumFractionDigits: 4 });
const short = a => a ? a.slice(0, 6) + '…' + a.slice(-4) : '';
const log = m => { const l = $('log'); l.textContent = `[${new Date().toLocaleTimeString()}] ${m}\n` + l.textContent; };
const E = x => ethers.parseEther(String(x).replace(/[, _]/g, ''));
const list3 = v => String(v).split(',').map(x => x.trim()).filter(Boolean);
const same = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();

function amounts() {
  const supply = E(S.cfg.supply), pct = p => supply * BigInt(p) / 100n;
  const a = { supply, lp: pct(40), nfts: pct(30), treasury: pct(25) };
  a.team = supply - a.lp - a.nfts - a.treasury;
  return a;
}
function cfgErrors() {
  const e = [];
  for (const [k, label, , t] of FIELDS) {
    const v = S.cfg[k];
    if (t === 'addr' && !ethers.isAddress(v || '')) e.push(`${label}: not a wallet address`);
    if (t === 'addrOpt' && v && !ethers.isAddress(v)) e.push(`${label}: not a wallet address (or leave it blank)`);
    if (t === 'lock' && !['0', '30', '90', '180'].includes(String(v))) e.push(`${label}: 180, 90, 30 or 0`);
    if (t === 'num' && !(Number(String(v).replace(/[, _]/g, '')) >= 0)) e.push(`${label}: not a number`);
    if (t === 'list3' && (list3(v).length !== 3 || list3(v).some(x => !(Number(x.replace(/_/g, '')) > 0)))) e.push(`${label}: needs three amounts, like 500000, 750000, 1000000`);
  }
  const p = list3(S.cfg.nftPrices).map(Number);
  if (p.length === 3 && !(p[1] >= p[0] && p[2] >= p[1])) e.push('NFT prices must not go down between stages');
  if (!(Number(S.cfg.poolPls) > 0)) e.push('Pool PLS must be more than 0');
  const d = Number(S.cfg.rewardDays); if (!(d >= 7 && d <= 365)) e.push('Staking rewards period must be 7 to 365 days');
  if (same(S.cfg.treasury, S.cfg.operator)) e.push('The operator must be a separate wallet from the treasury');
  return e;
}

// ---------- wallet ----------
window.addEventListener('eip6963:announceProvider', ev => { const { info, provider: p } = ev.detail || {}; if (info && p) { wallets.set(info.uuid || info.name, { info, p }); renderWallet(); } });
window.dispatchEvent(new Event('eip6963:requestProvider'));

async function connect(p) {
  provider = new ethers.BrowserProvider(p, 'any');
  await provider.send('eth_requestAccounts', []);
  signer = await provider.getSigner(); me = (await signer.getAddress()).toLowerCase();
  chainId = Number((await provider.getNetwork()).chainId);
  p.on?.('accountsChanged', () => connect(p).catch(() => {}));
  p.on?.('chainChanged', () => connect(p).catch(() => {}));
  log(`Connected ${me} on chain ${chainId}`);
  await resumePending();
  renderAll();
}
async function switchChain() {
  try { await provider.send('wallet_switchEthereumChain', [{ chainId: '0x171' }]); }
  catch (e) {
    if (e?.error?.code === 4902 || e?.code === 4902 || /Unrecognized chain/i.test(e?.message || '')) await provider.send('wallet_addEthereumChain', [{ chainId: '0x171', chainName: 'PulseChain', nativeCurrency: { name: 'Pulse', symbol: 'PLS', decimals: 18 }, rpcUrls: ['https://rpc.pulsechain.com'], blockExplorerUrls: [SCAN] }]);
    else throw e;
  }
}
async function renderWallet() {
  const box = $('walletBox');
  if (!signer) {
    const list = [...wallets.values()];
    box.innerHTML = list.length || window.ethereum
      ? `<p>Pick the launch wallet:</p><div class="row">${list.map(w => `<button class="btn ghost" data-w="${esc(w.info.uuid || w.info.name)}" type="button">${w.info.icon ? `<img src="${esc(w.info.icon)}" alt="" width="20" height="20">` : ''} ${esc(w.info.name)}</button>`).join('')}${!list.length ? '<button class="btn ghost" data-w="__injected" type="button">Browser wallet</button>' : ''}</div>`
      : '<p>No browser wallet found. Open this page in a browser with MetaMask, Rabby or another PulseChain wallet installed.</p>';
    $('who').textContent = 'Not connected';
    return;
  }
  const bal = await provider.getBalance(me).catch(() => 0n);
  const onPulse = chainId === 369;
  box.innerHTML = `<div class="kv"><span>Connected</span><b><a href="${SCAN}/address/${me}" target="_blank" rel="noopener">${me}</a></b></div>
<div class="kv"><span>Network</span><b>${onPulse ? 'PulseChain (369)' : `Chain ${chainId}: switch to PulseChain`}</b></div>
<div class="kv"><span>Balance</span><b>${fmt(ethers.formatEther(bal))} PLS</b></div>
${S.deployer && !same(S.deployer, me) ? `<p class="note">The launch so far was run from ${short(S.deployer)}. Launch steps need that wallet; treasury actions need the treasury wallet.</p>` : ''}
${onPulse ? '' : '<button class="btn" id="switch" type="button">Switch to PulseChain</button>'}`;
  $('who').textContent = short(me);
  $('switch')?.addEventListener('click', () => switchChain().catch(e => log('Switch failed: ' + (e.shortMessage || e.message))));
}
$('walletBox').addEventListener('click', e => {
  const b = e.target.closest('[data-w]'); if (!b) return;
  const w = b.dataset.w === '__injected' ? { p: window.ethereum } : wallets.get(b.dataset.w);
  connect(w.p).catch(err => log('Connect failed: ' + (err.shortMessage || err.message)));
});

// ---------- contracts ----------
async function bundle() { if (!A) A = await (await fetch('deploy/contracts.json', { cache: 'no-cache' })).json(); return A; }
const C = (name, at) => new ethers.Contract(at, A[name].abi, signer);
const router = () => new ethers.Contract(S.cfg.router, ROUTER_ABI, signer);
// Calls a contract function with a gas limit of the estimate + 50%: $BRAWL burns on every transfer,
// and some estimators undercount that, which would make the transaction run out of gas.
async function call(contract, fn, ...args) {
  const last = args[args.length - 1], ov = last && typeof last === 'object' && !Array.isArray(last) && ('value' in last) ? args.pop() : {};
  const est = await contract[fn].estimateGas(...args, ov);
  return contract[fn](...args, { ...ov, gasLimit: est * 3n / 2n + 60000n });
}
async function wplsOf() { const r = router(); try { return await r.WPLS(); } catch { return await r.WETH(); } }

// Waits for a transaction by asking for its receipt every 2 seconds (up to 15 minutes).
async function waitRc(hash) {
  for (let i = 0; i < 450; i++) {
    const rc = await provider.getTransactionReceipt(hash).catch(() => null);
    if (rc && rc.blockNumber != null) return rc;
    await new Promise(r => setTimeout(r, 2000));
  }
  return null;
}
// Sends one transaction for a step, remembers its hash (so a reload can pick it up), waits for it.
async function send(stepId, txPromise, deployKey) {
  const tx = await txPromise;
  const hash = tx.hash || tx.deploymentTransaction?.().hash;
  S.pending = { step: stepId, hash, deployKey: deployKey || null }; save();
  log(`${stepId}: sent ${hash}`);
  const rc = await waitRc(hash);
  if (!rc) throw new Error(`Still not confirmed after 15 minutes (${hash}). Reload the page later: it will pick it up.`);
  if (rc.status !== 1) { S.pending = null; save(); throw new Error(`Transaction failed on PulseChain (${hash}).`); }
  if (deployKey) S.addr[deployKey] = rc.contractAddress;
  S.done[stepId] = { tx: hash, at: Date.now() }; S.pending = null; save();
  log(`${stepId}: confirmed${deployKey ? ' → ' + rc.contractAddress : ''}`);
  return rc;
}
async function resumePending() {
  const p = S.pending; if (!p || !provider) return;
  const rc = await provider.getTransactionReceipt(p.hash).catch(() => null);
  if (!rc) { log(`${p.step}: still waiting for ${p.hash}`); waitRc(p.hash).then(() => resumePending().then(renderAll)).catch(() => {}); return; }
  if (rc.status === 1) { if (p.deployKey) S.addr[p.deployKey] = rc.contractAddress; S.done[p.step] = { tx: p.hash, at: Date.now() }; log(`${p.step}: confirmed while away`); }
  else log(`${p.step}: the last transaction failed; run the step again`);
  S.pending = null; save();
}
async function deploy(stepId, name, key, args) {
  await bundle();
  const f = new ethers.ContractFactory(A[name].abi, A[name].bytecode, signer);
  const txReq = await f.getDeployTransaction(...args);
  const est = await signer.estimateGas(txReq);
  const c = await f.deploy(...args, { gasLimit: est * 13n / 10n + 100000n });
  return send(stepId, Promise.resolve(c.deploymentTransaction()), key);
}

// ---------- the launch steps ----------
const STEPS = [
  { id: 'check', title: 'Check network, router and balance', detail: () => 'Reads only. Confirms PulseChain, that the router is PulseX (factory and WPLS match), and that the launch wallet has enough PLS.',
    run: async () => {
      const errs = cfgErrors(); if (errs.length) throw new Error(errs.join('. '));
      if (chainId !== 369) throw new Error('Switch the wallet to PulseChain first.');
      const r = router(), f = await r.factory(), w = await wplsOf();
      if (!same(f, S.cfg.expectFactory) || !same(w, S.cfg.expectWpls)) throw new Error(`Router check failed: factory ${f}, WPLS ${w}. Nothing was sent.`);
      const gas = Number(S.cfg.poolPls) >= 100000 ? 300000 : 200;   // rough PLS for ~17 transactions (less in a rehearsal)
      const bal = await provider.getBalance(me), need = E(S.cfg.poolPls) + E(S.cfg.firstBuy || 0) + E(gas);
      if (bal < need) throw new Error(`The launch wallet has ${fmt(ethers.formatEther(bal))} PLS; it needs about ${fmt(ethers.formatEther(need))} PLS (pool + first buy + gas).`);
      S.deployer = me; S.addr.wpls = w; S.addr.factory = f; S.done.check = { at: Date.now() }; save();
      log('Check passed: PulseChain, PulseX router, balance OK');
    } },
  { id: 'pool', title: 'Deploy the NFT stake pool', detail: () => 'Holds the 30% NFT share and every NFT\'s bought stake, locked for good.', run: () => deploy('pool', 'BrawlStakePool', 'pool', []) },
  { id: 'lock', title: 'Deploy the team lock', detail: () => `Holds the team's 5% for ${S.cfg.teamLockDays} days, then anyone can release it to ${short(S.cfg.team)}.`,
    run: () => deploy('lock', 'TokenLock', 'lock', [S.cfg.team, Math.floor(Date.now() / 1000) + Number(S.cfg.teamLockDays) * 86400]) },
  { id: 'token', title: 'Create $BRAWL', detail: () => { const a = amounts(); return `Mints ${fmt(ethers.formatEther(a.supply))} once: 40% to this wallet for the pool, 30% to the stake pool, 25% to the treasury, 5% to the team lock. 1% of every transfer burns.`; },
    run: () => { const a = amounts(); return deploy('token', 'BrawlToken', 'token', [[me, S.addr.pool, S.cfg.treasury, S.addr.lock], [a.lp, a.nfts, a.treasury, a.team]]); } },
  { id: 'lockToken', title: 'Tell the team lock which token it holds', detail: () => 'Set once; it can never change.', run: () => send('lockToken', call(C('TokenLock', S.addr.lock), 'setToken', S.addr.token)) },
  { id: 'staking', title: 'Deploy $BRAWL staking', detail: () => 'Perk tiers plus rewards the treasury adds. No owner.', run: () => deploy('staking', 'BrawlStaking', 'staking', [S.addr.token, S.cfg.treasury]) },
  { id: 'nft', title: 'Deploy Brawl Fighters', detail: () => `369 NFTs at ${list3(S.cfg.nftPrices).map(fmt).join(' / ')} PLS (3 stages of 123). Each sale: 50% buys $BRAWL into that NFT's stake, 50% into the pool.`,
    run: () => deploy('nft', 'BrawlNFT', 'nft', [S.addr.pool, S.addr.token, S.cfg.router, S.addr.wpls, list3(S.cfg.nftPrices).map(E), S.cfg.placeholder]) },
  { id: 'stream', title: 'Connect the stake pool', detail: () => 'Links the pool to the token and the NFT. The 3-year stream starts at the first mint.', run: () => send('stream', call(C('BrawlStakePool', S.addr.pool), 'startStream', S.addr.token, S.addr.nft)) },
  { id: 'approve', title: 'Allow PulseX to take the pool\'s $BRAWL', detail: () => `Approves exactly ${fmt(ethers.formatEther(amounts().lp))} $BRAWL (40%) for the router.`, run: () => send('approve', call(C('BrawlToken', S.addr.token), 'approve', S.cfg.router, amounts().lp)) },
  { id: 'liquidity', title: 'Open the PulseX pool', detail: () => `Adds ${fmt(ethers.formatEther(amounts().lp))} $BRAWL with ${fmt(S.cfg.poolPls)} PLS. The LP tokens come to this wallet for a moment, then get locked in the liquidity locker for good (next steps).`,
    run: async () => {
      const a = amounts();
      const rc = await send('liquidity', call(router(), 'addLiquidityETH', S.addr.token, a.lp, a.lp * 98n / 100n, E(S.cfg.poolPls), me, Math.floor(Date.now() / 1000) + 1800, { value: E(S.cfg.poolPls) }));
      S.addr.pair = await new ethers.Contract(S.addr.factory, FACTORY_ABI, signer).getPair(S.addr.token, S.addr.wpls); save();
      return rc;
    } },
  { id: 'farm', title: 'Deploy the liquidity locker', detail: () => `Players add PLS + $BRAWL here from the Pools page and lock it 30/90/180 days (×1/×2/×3) for the $BRAWL rewards the treasury adds. Leaving early costs up to 20% of their liquidity, shared with those still locked. No owner; only the treasury (${short(S.cfg.treasury)}) can add rewards.`,
    run: () => deploy('farm', 'BrawlLPRewards', 'farm', [S.addr.pair, S.addr.token, S.cfg.treasury, S.cfg.router]) },
  { id: 'lpApprove', title: 'Allow the locker to take the launch LP', detail: () => 'Approves all the pool\'s LP tokens this wallet holds.',
    run: async () => { const b = await lpToken().balanceOf(me); if (b === 0n) throw new Error('This wallet holds no LP tokens.'); return send('lpApprove', call(lpToken(), 'approve', S.addr.farm, b)); } },
  { id: 'lpLock', title: 'Lock the launch liquidity', detail: () => launchDays() ? `Locks it for ${launchDays()} days (×${({ 30: 1, 90: 2, 180: 3 })[launchDays()]}) as a position owned by ${short(lpTo())}. The owner claims its rewards, and can remove it from the Pools page: early for the penalty (20% at the start, shrinking to 0, shared with other lockers), or free after ${launchDays()} days.` : `Locks it for good: nobody can ever withdraw it, so the pool can't be pulled. Its rewards go to ${short(lpTo())}.`,
    run: async () => { const b = await lpToken().balanceOf(me); if (b === 0n) throw new Error('This wallet holds no LP tokens.'); const F = C('BrawlLPRewards', S.addr.farm);
      return send('lpLock', launchDays() ? call(F, 'depositFor', b, launchDays(), lpTo()) : call(F, 'lockForever', b, lpTo())); } },
  { id: 'firstBuy', title: 'First buy', optional: true, detail: () => Number(S.cfg.firstBuy) > 0 ? `Buys $BRAWL with ${fmt(S.cfg.firstBuy)} PLS for this wallet, refusing more than 3% slippage.` : 'Skipped (set an amount under Settings to make one).',
    run: async () => {
      if (!(Number(S.cfg.firstBuy) > 0)) { S.done.firstBuy = { skipped: true, at: Date.now() }; save(); log('First buy skipped'); return; }
      const v = E(S.cfg.firstBuy), path = [S.addr.wpls, S.addr.token], out = (await router().getAmountsOut(v, path))[1];
      return send('firstBuy', call(router(), 'swapExactETHForTokensSupportingFeeOnTransferTokens', out * 97n / 100n * 99n / 100n, path, me, Math.floor(Date.now() / 1000) + 600, { value: v }));
    } },
  { id: 'sale', title: 'Open the Brawl Fighters sale', detail: () => 'From here anyone can mint.', run: () => send('sale', call(C('BrawlNFT', S.addr.nft), 'setSale', true)) },
  { id: 'escrow', title: 'Deploy the game escrow', detail: () => `Holds Versus stakes and tournament entries. PLS tiers ${list3(S.cfg.plsTiers).map(fmt).join(' / ')}. Operator ${short(S.cfg.operator)}, treasury ${short(S.cfg.treasury)}.`,
    run: () => deploy('escrow', 'BrawlEscrow', 'escrow', [S.cfg.operator, S.cfg.treasury, list3(S.cfg.plsTiers).map(E)]) },
  { id: 'escrowToken', title: 'Let the escrow take $BRAWL', detail: () => 'Sets the $BRAWL token on the escrow, once.', run: () => send('escrowToken', call(C('BrawlEscrow', S.addr.escrow), 'setToken', S.addr.token)) },
  ...[4, 5, 6].map((t, i) => ({ id: 'tier' + t, title: `$BRAWL tier ${t} price`, detail: () => `${['Bronze', 'Silver', 'Gold'][i]}: ${fmt(list3(S.cfg.brawlTiers)[i])} $BRAWL.`,
    run: () => send('tier' + t, call(C('BrawlEscrow', S.addr.escrow), 'setTierPrice', t, E(list3(S.cfg.brawlTiers)[i]))) }))
];
const nextStep = () => STEPS.find(s => !S.done[s.id]);

function launchDays() { return Number(S.cfg.launchLock ?? 180); }
function lpTo() { return S.cfg.lpRewardsTo && ethers.isAddress(S.cfg.lpRewardsTo) ? S.cfg.lpRewardsTo : S.cfg.treasury; }
function lpToken() { return new ethers.Contract(S.addr.pair, ['function balanceOf(address) view returns (uint256)', 'function approve(address,uint256) returns (bool)'], signer); }
async function runStep(s, asTreasury = false) {
  if (busy) return false; busy = true; renderSteps();
  let ok = false;
  try {
    if (!signer) throw new Error('Connect the launch wallet first.');
    if (asTreasury && !same(me, S.cfg.treasury)) throw new Error(`Treasury actions must come from the treasury wallet ${short(S.cfg.treasury)}.`);
    if (!asTreasury && s.id !== 'check' && S.deployer && !same(S.deployer, me)) throw new Error(`Launch steps must come from the launch wallet ${short(S.deployer)}.`);
    if (S.pending) throw new Error('A transaction is still waiting to confirm. Wait for it, or reload the page.');
    await bundle();
    await s.run();
    ok = true;
  } catch (e) { log(`${s.id}: ${e.shortMessage || e.reason || e.message}`); alertBox(e.shortMessage || e.reason || e.message); }
  busy = false; renderAll();
  return ok;
}
function alertBox(m) { const b = $('stepMsg'); if (b) { b.textContent = m; b.hidden = false; } }

// ---------- rendering ----------
function renderSettings() {
  $('cfg').innerHTML = FIELDS.map(([k, label, help, t]) => `<label><span>${esc(label)}</span><input name="${k}" value="${esc(S.cfg[k])}" ${t === 'addr' || t === 'addrOpt' ? `placeholder="${t === 'addrOpt' ? 'Blank = treasury' : '0x…'}" spellcheck="false"` : ''} ${Object.keys(S.done).some(d => d !== 'check') ? 'readonly' : ''}>${help ? `<small>${esc(help)}</small>` : ''}</label>`).join('')
    + (Object.keys(S.done).some(d => d !== 'check') ? '<p class="note">Settings are locked once the first contract is deployed. Use "Forget this launch" to start again.</p>' : '');
}
function renderSteps() {
  const nx = nextStep();
  $('stepList').innerHTML = STEPS.map(s => { const d = S.done[s.id], isNext = nx && nx.id === s.id, addr = { pool: 'pool', lock: 'lock', token: 'token', staking: 'staking', nft: 'nft', escrow: 'escrow', liquidity: 'pair', farm: 'farm' }[s.id];
    return `<li class="${d ? 'done' : isNext ? 'next' : ''}"><div><b>${esc(s.title)}</b>${s.optional ? ' <span class="tag">optional</span>' : ''}<p>${esc(s.detail())}</p>
${d ? `<p class="ok">${d.skipped ? 'Skipped' : 'Done'}${addr && S.addr[addr] ? ` · <a href="${SCAN}/address/${S.addr[addr]}" target="_blank" rel="noopener">${S.addr[addr]}</a>` : ''}${d.tx ? ` · <a href="${SCAN}/tx/${d.tx}" target="_blank" rel="noopener">transaction</a>` : ''}</p>` : ''}
${S.pending?.step === s.id ? '<p class="wait">Waiting for PulseChain…</p>' : ''}</div>
${isNext ? `<button class="btn" data-run="${s.id}" type="button" ${busy ? 'disabled' : ''}>${busy ? 'Working…' : s.id === 'check' ? 'Check' : 'Run'}</button>` : ''}</li>`; }).join('') + '<li class="msg"><p id="stepMsg" class="err" hidden></p></li>';
  $('runNext').disabled = busy || !nx; $('runAll').disabled = busy || !nx;
}
// Reward top-ups show what is already running, so nobody adds twice by mistake. A top-up can always be
// repeated on purpose: the contract adds the new $BRAWL to what's left and spreads it all over the new period.
async function rewardStatus(name, at, amount, scaled = false) {
  const R = C(name, at), T = C('BrawlToken', S.addr.token || LIVE.token);
  const [rate, finish, allow] = await Promise.all([R.rate().catch(() => 0n), R.finish().catch(() => 0n), T.allowance(me, at).catch(() => 0n)]);
  const now = BigInt(Math.floor(Date.now() / 1000)), running = finish > now;
  const perDay = running ? Number(ethers.formatEther(rate * 86400n / (scaled ? 10n ** 18n : 1n))) : 0;
  return { running, perDay, finish: Number(finish), allow, need: E(amount), left: running ? Number(ethers.formatEther((finish - now) * rate / (scaled ? 10n ** 18n : 1n))) : 0 };
}
function topUpHtml(id, st, what, amountText) {
  const until = st.finish ? new Date(st.finish * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const allowed = st.allow >= st.need;
  return `<p class="${st.running ? 'ok' : 'muted'}">${st.running ? `Running: ${fmt(Math.round(st.perDay))} $BRAWL a day until ${until} (about ${fmt(Math.round(st.left))} $BRAWL still to stream). You don't need to add more until then.` : st.finish ? `Not running: the last top-up ended ${until}.` : 'Not started yet.'}</p>
<div class="row"><button class="btn ${allowed ? 'ghost' : ''}" id="${id}Approve" type="button" ${allowed ? 'disabled' : ''}>${allowed ? '✓ 1. Allowed' : '1. Allow ' + what + ' to take it'}</button><button class="btn ${st.running ? 'ghost' : ''}" id="${id}Add" type="button" ${allowed ? '' : 'disabled'}>${st.running ? '2. Add more anyway' : '2. Add ' + amountText}</button></div>`;
}
const confirmMore = (st, amount, days) => !st.running || confirm(`Rewards are already running (${fmt(Math.round(st.perDay))} $BRAWL a day, about ${fmt(Math.round(st.left))} still to stream). Adding ${fmt(amount)} more spreads everything left plus the new amount over ${days} days from now. Add it anyway?`);
async function renderTreasury() {
  const box = $('treasuryBox');
  if (!S.addr.staking || !S.addr.token) { box.innerHTML = '<p class="muted">Available after $BRAWL and staking are deployed.</p>'; return; }
  if (!signer || !same(me, S.cfg.treasury)) { box.innerHTML = `<p>Connect the treasury wallet (${short(S.cfg.treasury)}) to top up staking and liquidity locker rewards.</p>`; return; }
  await bundle();
  const bal = await C('BrawlToken', S.addr.token).balanceOf(me).catch(() => 0n);
  const sSt = await rewardStatus('BrawlStaking', S.addr.staking, S.cfg.rewardAmount);
  box.innerHTML = `<div class="kv"><span>Treasury $BRAWL</span><b>${fmt(ethers.formatEther(bal))}</b></div>
<p><b>Staking rewards</b>: top up ${fmt(S.cfg.rewardAmount)} $BRAWL over ${S.cfg.rewardDays} days (about ${fmt(Number(S.cfg.rewardAmount) * 0.99 / Number(S.cfg.rewardDays))} a day after the burn).</p>
${topUpHtml('t', sSt, 'staking', 'staking rewards')}`;
  if (S.addr.farm) {
    const fSt = await rewardStatus('BrawlLPRewards', S.addr.farm, S.cfg.farmAmount);
    box.insertAdjacentHTML('beforeend', `<hr><p><b>Liquidity locker rewards</b>: top up ${fmt(S.cfg.farmAmount)} $BRAWL over ${S.cfg.farmDays} days (about ${fmt(Number(S.cfg.farmAmount) * 0.99 / Number(S.cfg.farmDays))} a day after the burn), shared by everyone locking LP, the launch liquidity included.</p>
${topUpHtml('f', fSt, 'the locker', 'locker rewards')}<p id="fClaimRow"></p>`);
    $('fApprove').onclick = () => runStep({ id: 'farmApprove', run: () => send('farmApprove', call(C('BrawlToken', S.addr.token), 'approve', S.addr.farm, E(S.cfg.farmAmount))) }, true).then(ok => { delete S.done.farmApprove; save(); if (ok) log('The locker may now take the rewards'); });
    $('fAdd').onclick = () => { if (!confirmMore(fSt, S.cfg.farmAmount, S.cfg.farmDays)) return; runStep({ id: 'farmAdd', run: () => send('farmAdd', call(C('BrawlLPRewards', S.addr.farm), 'addRewards', E(S.cfg.farmAmount), Number(S.cfg.farmDays))) }, true).then(ok => { delete S.done.farmAdd; save(); if (ok) log('Liquidity locker rewards added'); }); };
    if (same(lpTo(), me)) {
      const F = C('BrawlLPRewards', S.addr.farm), pid = (await F.positionsOf(me).catch(() => []))[0], e = pid ? await F.earned(pid).catch(() => 0n) : 0n;
      $('fClaimRow').innerHTML = `${launchDays() ? 'To remove the launch liquidity (early, for the penalty), open the Pools page in the game with this wallet. ' : ''}Launch liquidity has earned <b>${fmt(ethers.formatEther(e))} $BRAWL</b>. <button class="btn ghost" id="fClaim" type="button" ${e > 0n ? '' : 'disabled'}>Claim</button>`;
      $('fClaim').onclick = () => runStep({ id: 'farmClaim', run: () => send('farmClaim', call(C('BrawlLPRewards', S.addr.farm), 'claimAll')) }, true).then(ok => { delete S.done.farmClaim; save(); if (ok) log('Launch liquidity rewards claimed'); renderTreasury(); });
    }
  }
  $('tApprove').onclick = () => runStep({ id: 'treasuryApprove', run: () => send('treasuryApprove', call(C('BrawlToken', S.addr.token), 'approve', S.addr.staking, E(S.cfg.rewardAmount))) }, true).then(ok => { delete S.done.treasuryApprove; save(); if (ok) log('Staking may now take the rewards'); });
  $('tAdd').onclick = () => { if (!confirmMore(sSt, S.cfg.rewardAmount, S.cfg.rewardDays)) return; runStep({ id: 'treasuryAdd', run: () => send('treasuryAdd', call(C('BrawlStaking', S.addr.staking), 'addRewards', E(S.cfg.rewardAmount), Number(S.cfg.rewardDays))) }, true).then(ok => { delete S.done.treasuryAdd; save(); if (ok) log('Staking rewards added'); }); };
}
function renderResult() {
  const a = S.addr, box = $('resultBox');
  if (!a.token) { box.innerHTML = '<p class="muted">Addresses appear here as the steps finish.</p>'; return; }
  const rows = [['$BRAWL token', a.token], ['PulseX pool', a.pair], ['NFT stake pool', a.pool], ['Team lock', a.lock], ['Staking', a.staking], ['liquidity locker', a.farm], ['Brawl Fighters NFT', a.nft], ['Game escrow', a.escrow], ['Fighter Rewards', a.fighterRewards], ['Brawl Market', a.market]].filter(r => r[1]);
  const launched = { chainId: 369, token: a.token, pair: a.pair, stakePool: a.pool, teamLock: a.lock, staking: a.staking, farm: a.farm, lpRewardsTo: lpTo(), launchLockDays: launchDays(), nft: a.nft, escrow: a.escrow, treasury: S.cfg.treasury, operator: S.cfg.operator, deployer: S.deployer, router: S.cfg.router, wpls: a.wpls };
  const snippet = `// js/config.js
brawlNft: { address: '${a.nft || ''}', stakePool: '${a.pool || ''}', token: '${a.token}', ... }
staking: { address: '${a.staking || ''}', ... }
pools: { farm: '${a.farm || ''}', pair: '${a.pair || ''}', launchLock: ${launchDays()} }
fees.escrow.address: '${a.escrow || ''}'
fees.wallets.treasury: '${S.cfg.treasury}'
fees.paidLive: true   // only after legal advice`;
  box.innerHTML = `<div class="table">${rows.map(([n, v]) => `<div class="kv"><span>${n}</span><b><a href="${SCAN}/address/${v}" target="_blank" rel="noopener">${v}</a></b></div>`).join('')}</div>
<h3>For the game settings</h3><pre class="log">${esc(snippet)}</pre>
<div class="row"><button class="btn" id="dl" type="button">Download launched.json</button><button class="btn ghost" id="cp" type="button">Copy addresses</button></div>
<h3>After the launch</h3><ol class="after">
<li>Send launched.json to Claude to wire the addresses into the game and the server.</li>
<li>Add the operator wallet's key as the Supabase secret <code>ESCROW_OPERATOR_KEY</code>, typed by you.</li>
<li>Verify each contract's source on PulseScan so players can read it (compiler 0.8.24, optimizer 200, EVM paris).</li>
<li>Hand the NFT and escrow ownership to a multisig with <code>transferOwnership</code>.</li>
<li>Top up staking and liquidity locker rewards from the treasury (section 4).</li></ol>`;
  $('dl').onclick = () => { const b = new Blob([JSON.stringify(launched, null, 2)], { type: 'application/json' }); const u = URL.createObjectURL(b); const x = document.createElement('a'); x.href = u; x.download = 'launched.json'; x.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); };
  $('cp').onclick = () => navigator.clipboard?.writeText(JSON.stringify(launched, null, 2)).then(() => log('Addresses copied'));
}

// ---------- Brawl Fighters (v1.31): Fighter Rewards and live metadata ----------
// Works from the launched addresses even in a browser that didn't run the launch.
const LIVE = { nft: '0xdD873D3D206c021240c0B0b6544cF56a9A4E5b35', token: '0x19468c535270920C87fbCc4A9D3C5fD4bF8191E7', treasury: '0x9b7aeF02a01CabA9Db46E4a831196618b7C6B9d0', fighterRewards: '0x5a4A3385DBE57c3ff2F0429588FAfeefB730f1a1', market: '0x515A40e1A7B9036D61387E78016a0976A800e395' };
const META_URL = 'https://brawlonpulse.xyz/meta/';
const fx = () => ({ nft: S.addr.nft || LIVE.nft, token: S.addr.token || LIVE.token, treasury: S.cfg.treasury || LIVE.treasury, rewards: S.addr.fighterRewards || LIVE.fighterRewards, market: S.addr.market || LIVE.market });
async function runFx(id, fn) {
  if (busy) return false; busy = true; renderSteps();
  let ok = false;
  try {
    if (!signer) throw new Error('Connect a wallet first.');
    if (chainId !== 369 && !S.cfg.rehearsalChain) throw new Error('Switch the wallet to PulseChain first.');
    if (S.pending) throw new Error('A transaction is still waiting to confirm. Wait for it, or reload the page.');
    await bundle(); await fn(); ok = true;
  } catch (e) { log(`${id}: ${e.shortMessage || e.reason || e.message}`); alertBox(e.shortMessage || e.reason || e.message); }
  busy = false; renderAll();
  return ok;
}
async function renderFighters() {
  const box = $('fightersBox'); if (!box) return;
  if (!signer) { box.innerHTML = '<p class="muted">Connect a wallet to see these.</p>'; return; }
  await bundle();
  const a = fx(), nft = C('BrawlNFT', a.nft);
  const [owner, base] = await Promise.all([nft.owner().catch(() => ''), nft.baseURI().catch(() => '')]);
  const isOwner = same(owner, me), isTreasury = same(a.treasury, me), metaOk = base === META_URL;
  let html = `<div class="kv"><span>NFT contract owner</span><b>${owner ? short(owner) : '–'}${isOwner ? ' (you)' : ''}</b></div>
<div class="kv"><span>Metadata address</span><b>${base ? esc(base) : 'placeholder (not set)'}</b></div>`;
  html += metaOk ? '<p class="ok">Live metadata is on: marketplaces read each fighter\'s tier, stats, stamina and record.</p>'
    : isOwner ? `<p>Point the metadata at <b>${META_URL}</b> so marketplaces show live stats. Don't press "freeze" on the contract afterwards: freezing would stop the stats from updating.</p><div class="row"><button class="btn" id="fxMeta" type="button">Set live metadata</button></div>`
    : `<p class="muted">Connect the NFT owner wallet (${owner ? short(owner) : 'the launch wallet'}) to switch on live metadata.</p>`;
  // Public sale cap: 258 for the public, 111 (30%) kept for the treasury. The contract has no cap of its own,
  // so the NFT owner closes the sale when the public share is gone.
  const [minted, open] = await Promise.all([nft.totalSupply().then(Number).catch(() => 0), nft.saleOpen().catch(() => false)]);
  const CAP = 258, left = CAP - minted;
  html += `<hr><div class="kv"><span>Public sale</span><b>${minted} / ${CAP} minted · ${open ? 'open' : 'closed'}</b></div>`;
  html += !open ? `<p class="muted">The sale is closed.${minted < CAP ? ' Open it again only to continue the public sale, or to mint the treasury\'s fighters (then close it straight after).' : ' The remaining ' + (369 - minted) + ' are kept for the treasury.'}</p>`
    : minted >= CAP ? `<p class="err">The public share is sold out (${minted} minted): close the sale now so no one else can mint.</p>`
    : left <= 10 ? `<p class="err">Only ${left} public fighters left. Close the sale as soon as #${CAP} is minted (the site already stops at ${CAP}, but the contract doesn't).</p>`
    : `<p class="muted">${left} public fighters left. The site stops selling at ${CAP}; when it gets there, close the sale here.</p>`;
  if (isOwner) html += `<div class="row"><button class="btn ${open && minted >= CAP - 10 ? '' : 'ghost'}" id="fxSale" type="button">${open ? 'Close the sale' : 'Open the sale'}</button></div>`;
  else if (open && minted >= CAP - 10) html += `<p class="muted">Connect the NFT owner wallet (${owner ? short(owner) : 'the launch wallet'}) to close the sale.</p>`;
  html += '<hr>';
  html += a.market ? `<div class="kv"><span>Brawl Market</span><b><a href="${SCAN}/address/${a.market}" target="_blank" rel="noopener">${short(a.market)}</a></b></div>${!LIVE.market ? `<p class="ok">Put this address in js/config.js as <code>brawlNft.market</code> to open the market in the game: <code>${a.market}</code></p>` : ''}`
    : `<p>The Brawl Market is not deployed yet: fixed-price listings for Brawl Fighters in PLS or $BRAWL, 5% of each sale to the treasury (${short(a.treasury)}). It has no owner, never holds NFTs or tokens, and its fee can't be changed.</p><div class="row"><button class="btn" id="fxMarket" type="button">Deploy the Brawl Market</button></div>`;
  html += '<hr>';
  let fxSt = null;
  if (!a.rewards) html += `<p>Fighter Rewards is not deployed yet. It splits the $BRAWL the treasury adds equally over all 369 fighters; whoever holds a fighter claims its share. It has no owner: only the treasury (${short(a.treasury)}) can add rewards, and nobody can take them back.</p><div class="row"><button class="btn" id="fxDeploy" type="button">Deploy Fighter Rewards</button></div>`;
  else {
    const R = C('BrawlFighterRewards', a.rewards);
    const [daily, added, claimed, finish] = await Promise.all([R.dailyPerFighter().catch(() => 0n), R.totalAdded().catch(() => 0n), R.totalClaimed().catch(() => 0n), R.finish().catch(() => 0n)]);
    html += `<div class="kv"><span>Fighter Rewards</span><b><a href="${SCAN}/address/${a.rewards}" target="_blank" rel="noopener">${short(a.rewards)}</a></b></div>
<div class="kv"><span>Each fighter earns now</span><b>${fmt(ethers.formatEther(daily))} $BRAWL a day${finish > 0n ? ' until ' + new Date(Number(finish) * 1000).toLocaleDateString() : ''}</b></div>
<div class="kv"><span>Added · claimed</span><b>${fmt(ethers.formatEther(added))} · ${fmt(ethers.formatEther(claimed))} $BRAWL</b></div>
${!LIVE.fighterRewards ? `<p class="ok">Put this address in js/config.js as <code>fighters.rewards</code> so the game shows claims: <code>${a.rewards}</code></p>` : ''}`;
    fxSt = isTreasury ? await rewardStatus('BrawlFighterRewards', a.rewards, (S.fxAmt || '3690000'), true) : null;
    html += isTreasury ? `<p>Top up: <input id="fxAmt" value="${esc(S.fxAmt || '3690000')}" inputmode="numeric" size="12"> $BRAWL over <input id="fxDays" value="${esc(S.fxDays || '30')}" inputmode="numeric" size="4"> days (7 to 365), shared equally by all 369 fighters.</p>
${topUpHtml('fx', fxSt, 'Fighter Rewards', 'Fighter Rewards')}`
      : `<p class="muted">Connect the treasury wallet (${short(a.treasury)}) to add Fighter Rewards.</p>`;
  }
  box.innerHTML = html;
  const amt = () => { S.fxAmt = $('fxAmt').value.replace(/[, ]/g, ''); S.fxDays = $('fxDays').value; save(); return [E(S.fxAmt), Number(S.fxDays)]; };
  if ($('fxSale')) $('fxSale').onclick = () => { if (!open && !confirm('Open the sale again? Anyone can mint while it is open.')) return; runFx('fxSale', () => send('fxSale', call(nft, 'setSale', !open))).then(ok => { delete S.done.fxSale; save(); if (ok) log(open ? 'Sale closed' : 'Sale opened'); }); };
  if ($('fxMarket')) $('fxMarket').onclick = () => runFx('market', () => deploy('market', 'BrawlMarket', 'market', [a.nft, a.token, a.treasury])).then(ok => { if (ok) log('Brawl Market deployed: send this address to be added to the game config'); });
  if ($('fxMeta')) $('fxMeta').onclick = () => runFx('fxMeta', () => send('fxMeta', call(nft, 'setBaseURI', META_URL))).then(ok => { delete S.done.fxMeta; save(); if (ok) log('Live metadata switched on'); });
  if ($('fxDeploy')) $('fxDeploy').onclick = () => runFx('fighterRewards', () => deploy('fighterRewards', 'BrawlFighterRewards', 'fighterRewards', [a.token, a.nft, a.treasury])).then(ok => { if (ok) log('Fighter Rewards deployed: send this address to be added to the game config'); });
  if ($('fxApprove')) $('fxApprove').onclick = () => runFx('fxApprove', () => send('fxApprove', call(C('BrawlToken', a.token), 'approve', a.rewards, amt()[0]))).then(ok => { delete S.done.fxApprove; save(); if (ok) log('Fighter Rewards may now take the $BRAWL'); });
  if ($('fxAmt')) $('fxAmt').onchange = () => { S.fxAmt = $('fxAmt').value.replace(/[, ]/g, ''); save(); renderFighters(); };
  if ($('fxAdd')) $('fxAdd').onclick = () => { if (fxSt && !confirmMore(fxSt, S.fxAmt || '3690000', S.fxDays || '30')) return; runFx('fxAdd', () => { const [v, d] = amt(); if (d < 7 || d > 365) throw new Error('Pick 7 to 365 days.'); return send('fxAdd', call(C('BrawlFighterRewards', a.rewards), 'addRewards', v, d)); }).then(ok => { delete S.done.fxAdd; save(); if (ok) log('Fighter Rewards added'); }); };
}
function renderAll() { renderWallet(); renderSettings(); renderSteps(); renderTreasury(); renderFighters().catch(e => log('fighters: ' + (e.shortMessage || e.message))); renderResult(); }

// ---------- events ----------
$('cfg').addEventListener('input', e => { if (e.target.name && !e.target.readOnly) { S.cfg[e.target.name] = e.target.value.trim(); save(); renderSteps(); } });
$('preset-real').onclick = () => { if (Object.keys(S.done).some(d => d !== 'check')) return; Object.assign(S.cfg, { poolPls: DEFAULTS.poolPls, nftPrices: DEFAULTS.nftPrices, plsTiers: DEFAULTS.plsTiers, brawlTiers: DEFAULTS.brawlTiers, rewardAmount: DEFAULTS.rewardAmount, rewardDays: DEFAULTS.rewardDays }); delete S.done.check; save(); renderAll(); };
$('preset-test').onclick = () => { if (Object.keys(S.done).some(d => d !== 'check')) return; Object.assign(S.cfg, REHEARSAL); delete S.done.check; save(); renderAll(); };
$('stepList').addEventListener('click', e => { const b = e.target.closest('[data-run]'); if (b) runStep(STEPS.find(s => s.id === b.dataset.run)); });
$('runNext').onclick = () => { const s = nextStep(); if (s) runStep(s); };
$('runAll').onclick = async () => { let s; while (!busy && (s = nextStep())) { if (!(await runStep(s))) break; } };
$('resetAll').onclick = () => { if (!confirm('Forget this launch on this page? Contracts already on PulseChain stay there; only this page\'s memory is cleared.')) return; S = { cfg: { ...S.cfg }, addr: {}, done: {}, pending: null, deployer: '' }; save(); log('Launch memory cleared'); renderAll(); };

renderAll();
setTimeout(() => { if (!signer) renderWallet(); }, 400);
