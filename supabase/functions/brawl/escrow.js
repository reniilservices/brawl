// Brawl PLS escrow: contract interface shared by the game (browser) and the server.
// No libraries needed in the browser: calldata is encoded by hand for the 3 calls the game makes.

export const ESCROW_ABI = [
  { type: 'function', name: 'enter', stateMutability: 'payable', inputs: [{ name: 'start', type: 'uint64' }, { name: 'tier', type: 'uint8' }, { name: 'ref', type: 'bytes32' }], outputs: [] },
  { type: 'function', name: 'settle', stateMutability: 'nonpayable', inputs: [{ name: 'start', type: 'uint64' }, { name: 'tier', type: 'uint8' }, { name: 'refs', type: 'bytes32[]' }, { name: 'amounts', type: 'uint256[]' }, { name: 'out', type: 'bytes32[]' }], outputs: [] },
  { type: 'function', name: 'nextPrice', stateMutability: 'view', inputs: [{ name: 'start', type: 'uint64' }, { name: 'tier', type: 'uint8' }, { name: 'player', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'refund', stateMutability: 'nonpayable', inputs: [{ name: 'start', type: 'uint64' }, { name: 'tier', type: 'uint8' }], outputs: [] },
  { type: 'function', name: 'claim', stateMutability: 'nonpayable', inputs: [], outputs: [] },
  { type: 'function', name: 'claimToken', stateMutability: 'nonpayable', inputs: [], outputs: [] },
  { type: 'function', name: 'enterToken', stateMutability: 'nonpayable', inputs: [{ name: 'start', type: 'uint64' }, { name: 'tier', type: 'uint8' }, { name: 'ref', type: 'bytes32' }], outputs: [] },
  { type: 'function', name: 'vsSettle', stateMutability: 'nonpayable', inputs: [{ name: 'ref', type: 'bytes32' }, { name: 'winner', type: 'address' }], outputs: [] },
  { type: 'function', name: 'offers', stateMutability: 'view', inputs: [{ name: '', type: 'bytes32' }],
    outputs: [{ name: 'maker', type: 'address' }, { name: 'taker', type: 'address' }, { name: 'charge', type: 'uint128' }, { name: 'makerIn', type: 'uint128' }, { name: 'takerIn', type: 'uint128' }, { name: 'joinedAt', type: 'uint64' }, { name: 'tier', type: 'uint8' }, { name: 'state', type: 'uint8' }] },
  { type: 'event', name: 'VsOpened', inputs: [{ name: 'ref', type: 'bytes32', indexed: true }, { name: 'maker', type: 'address', indexed: true }, { name: 'tier', type: 'uint8', indexed: false }, { name: 'charge', type: 'uint256', indexed: false }, { name: 'received', type: 'uint256', indexed: false }] },
  { type: 'event', name: 'VsJoined', inputs: [{ name: 'ref', type: 'bytes32', indexed: true }, { name: 'taker', type: 'address', indexed: true }, { name: 'received', type: 'uint256', indexed: false }] },
  { type: 'function', name: 'credit', stateMutability: 'view', inputs: [{ name: '', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'creditToken', stateMutability: 'view', inputs: [{ name: '', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'tierPrice', stateMutability: 'view', inputs: [{ name: '', type: 'uint8' }], outputs: [{ type: 'uint128' }] },
  { type: 'function', name: 'potOf', stateMutability: 'view', inputs: [{ name: 'start', type: 'uint64' }, { name: 'tier', type: 'uint8' }],
    outputs: [{ type: 'tuple', components: [{ name: 'price', type: 'uint128' }, { name: 'total', type: 'uint128' }, { name: 'entries', type: 'uint32' }, { name: 'settled', type: 'bool' }, { name: 'charge', type: 'uint128' }] }] },
  { type: 'event', name: 'Entered', inputs: [{ name: 'start', type: 'uint64', indexed: true }, { name: 'tier', type: 'uint8', indexed: true }, { name: 'ref', type: 'bytes32', indexed: true }, { name: 'player', type: 'address', indexed: false }, { name: 'amount', type: 'uint256', indexed: false }] }
];

// Function selectors (first 4 bytes of keccak256 of the signature), checked by the tests.
export const SEL = { enter: '0x41a02eac', refund: '0xcb71a841', claim: '0x4e71d92d', credit: '0xd5d44d80', potOf: '0x702916c4', nextPrice: '0x408d58d8',
  enterToken: '0xca4b75c7', vsOpen: '0x6e5a6e13', vsJoin: '0x2c8e8ff1', vsCancel: '0x7bc98163', claimToken: '0x4451d89f', creditToken: '0xa9016420', offers: '0x474d3ff0',
  approve: '0x095ea7b3', allowance: '0xdd62ed3e' };

const word = hex => hex.replace(/^0x/, '').padStart(64, '0');
const num = n => BigInt(n).toString(16);
export const WEI = 10n ** 18n;
export const plsToWei = pls => BigInt(Math.round(pls)) * WEI;
export const weiToPls = wei => Number(BigInt(wei) / WEI) + Number(BigInt(wei) % WEI) / 1e18;

// Calldata the game sends from the player's wallet.
export const enterData = (startSec, tier, ref) => SEL.enter + word(num(startSec)) + word(num(tier)) + word(ref);
export const refundData = (startSec, tier) => SEL.refund + word(num(startSec)) + word(num(tier));
export const claimData = () => SEL.claim;
export const claimTokenData = () => SEL.claimToken;
export const creditTokenData = address => SEL.creditToken + word(address.toLowerCase());
export const enterTokenData = (startSec, tier, ref) => SEL.enterToken + word(num(startSec)) + word(num(tier)) + word(ref);
export const vsOpenData = (ref, tier) => SEL.vsOpen + word(ref) + word(num(tier));
export const vsJoinData = ref => SEL.vsJoin + word(ref);
export const vsCancelData = ref => SEL.vsCancel + word(ref);
export const offersData = ref => SEL.offers + word(ref);
export const approveData = (spender, amountWei) => SEL.approve + word(spender.toLowerCase()) + word(num(amountWei));
export const allowanceData = (owner, spender) => SEL.allowance + word(owner.toLowerCase()) + word(spender.toLowerCase());
export const creditData = address => SEL.credit + word(address.toLowerCase());
export const potOfData = (startSec, tier) => SEL.potOf + word(num(startSec)) + word(num(tier));
export const nextPriceData = (startSec, tier, player) => SEL.nextPrice + word(num(startSec)) + word(num(tier)) + word(player.toLowerCase());

// A fresh 32-byte entry reference, so a payment can be tied to exactly one pod.
export function newRef() {
  const b = new Uint8Array(32); crypto.getRandomValues(b);
  return '0x' + [...b].map(x => x.toString(16).padStart(2, '0')).join('');
}

// ---------- server side (viem is passed in, so this file stays library-free) ----------
export function makeEscrow({ viem, accounts, rpc, address, chainId = 369, key = '' }) {
  const chain = viem.defineChain({ id: chainId, name: 'PulseChain', nativeCurrency: { name: 'Pulse', symbol: 'PLS', decimals: 18 }, rpcUrls: { default: { http: [rpc] } } });
  const pub = viem.createPublicClient({ chain, transport: viem.http(rpc) });
  const account = key ? accounts.privateKeyToAccount(key) : null;
  const wallet = account ? viem.createWalletClient({ chain, transport: viem.http(rpc), account }) : null;
  const lower = s => String(s || '').toLowerCase();
  return {
    operator: account?.address || null,
    // Checks a player's entry payment. Returns { ref, amount } or throws a message for the player.
    async verifyEntry(hash, { start, tier, player, price }) {
      if (!/^0x[0-9a-fA-F]{64}$/.test(hash || '')) throw new Error('Missing payment transaction.');
      let rc;
      try { rc = await pub.getTransactionReceipt({ hash }); } catch { throw new Error('Payment not confirmed yet. Wait a few seconds and try again.'); }
      if (rc.status !== 'success') throw new Error('That payment failed on PulseChain.');
      if (lower(rc.to) !== lower(address)) throw new Error('That transaction was not sent to the Brawl escrow.');
      const logs = viem.parseEventLogs({ abi: ESCROW_ABI, logs: rc.logs.filter(l => lower(l.address) === lower(address)), eventName: 'Entered' });
      const hit = logs.find(l => Number(l.args.start) === start && Number(l.args.tier) === tier && lower(l.args.player) === lower(player));
      if (!hit) throw new Error('That payment was for a different tournament, tier or wallet.');
      if (price != null && hit.args.amount !== price) throw new Error('That payment was for a different amount.');
      return { ref: hit.args.ref, amount: hit.args.amount };
    },
    async pot(start, tier) {
      const p = await pub.readContract({ address, abi: ESCROW_ABI, functionName: 'potOf', args: [BigInt(start), tier] });
      return { price: p.price, total: p.total, entries: Number(p.entries), settled: p.settled, charge: p.charge };
    },
    // Versus: checks a player's open or join payment for an offer. Returns { ref, amount, tier }.
    async verifyVs(hash, { ref, player, kind, tier }) {
      if (!/^0x[0-9a-fA-F]{64}$/.test(hash || '')) throw new Error('Missing payment transaction.');
      let rc;
      try { rc = await pub.getTransactionReceipt({ hash }); } catch { throw new Error('Payment not confirmed yet. Wait a few seconds and try again.'); }
      if (rc.status !== 'success') throw new Error('That payment failed on PulseChain.');
      if (lower(rc.to) !== lower(address)) throw new Error('That transaction was not sent to the Brawl escrow.');
      const logs = viem.parseEventLogs({ abi: ESCROW_ABI, logs: rc.logs.filter(l => lower(l.address) === lower(address)), eventName: kind === 'open' ? 'VsOpened' : 'VsJoined' });
      const hit = logs.find(l => lower(l.args.ref) === lower(ref) && lower(kind === 'open' ? l.args.maker : l.args.taker) === lower(player) && (kind !== 'open' || Number(l.args.tier) === tier));
      if (!hit) throw new Error('That payment was for a different fight, stake or wallet.');
      return { ref: hit.args.ref, amount: hit.args.received, tier: kind === 'open' ? Number(hit.args.tier) : null };
    },
    async offer(ref) {
      const o = await pub.readContract({ address, abi: ESCROW_ABI, functionName: 'offers', args: [ref] });
      const [maker, taker, charge, makerIn, takerIn, joinedAt, tier, state] = o;
      return { maker: lower(maker), taker: lower(taker), charge, makerIn, takerIn, joinedAt: Number(joinedAt), tier: Number(tier), state: Number(state) };
    },
    async vsSettle(ref, winner, waitMs = 45000) {
      if (!wallet) throw new Error('Escrow operator key is not set.');
      const hash = await wallet.writeContract({ address, abi: ESCROW_ABI, functionName: 'vsSettle', args: [ref, winner] });
      try { const rc = await pub.waitForTransactionReceipt({ hash, timeout: waitMs }); return { hash, mined: true, ok: rc.status === 'success' }; }
      catch { return { hash, mined: false, ok: false }; }
    },
    async price(tier) { return await pub.readContract({ address, abi: ESCROW_ABI, functionName: 'tierPrice', args: [tier] }); },
    async nextPrice(start, tier, player) { return await pub.readContract({ address, abi: ESCROW_ABI, functionName: 'nextPrice', args: [BigInt(start), tier, player] }); },
    // Every entry paid into a pot, from the contract's Entered events: [{ ref, player, amount }].
    async entries(start, tier) {
      const latest = await pub.getBlockNumber(), age = BigInt(Math.max(0, Math.floor(Date.now() / 1000) - Number(start)));
      const fromBlock = latest > age / 9n + 2000n ? latest - age / 9n - 2000n : 0n;   // PulseChain makes a block every ~10s
      const logs = await pub.getLogs({ address, event: ESCROW_ABI.find(x => x.type === 'event' && x.name === 'Entered'), args: { start: BigInt(start), tier }, fromBlock, toBlock: 'latest' });
      return logs.map(l => ({ ref: l.args.ref, player: lower(l.args.player), amount: l.args.amount }));
    },
    // Sends settle(): each played entry's winnings (wei, refs sorted) and the pods that sat out (sorted).
    // Waits up to `waitMs`. Returns { hash, mined, ok }.
    async settle(start, tier, refs, amounts, out = [], waitMs = 45000) {
      if (!wallet) throw new Error('Escrow operator key is not set.');
      const order = refs.map((r, i) => [r, BigInt(amounts[i])]).sort((a, b) => (BigInt(a[0]) < BigInt(b[0]) ? -1 : 1));
      const outSorted = [...out].sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1));
      const hash = await wallet.writeContract({ address, abi: ESCROW_ABI, functionName: 'settle', args: [BigInt(start), tier, order.map(x => x[0]), order.map(x => x[1]), outSorted] });
      try { const rc = await pub.waitForTransactionReceipt({ hash, timeout: waitMs }); return { hash, mined: true, ok: rc.status === 'success' }; }
      catch { return { hash, mined: false, ok: false }; }
    }
  };
}
