// Brawl PLS escrow: contract interface shared by the game (browser) and the server.
// No libraries needed in the browser: calldata is encoded by hand for the 3 calls the game makes.

export const ESCROW_ABI = [
  { type: 'function', name: 'enter', stateMutability: 'payable', inputs: [{ name: 'start', type: 'uint64' }, { name: 'tier', type: 'uint8' }, { name: 'ref', type: 'bytes32' }], outputs: [] },
  { type: 'function', name: 'settle', stateMutability: 'nonpayable', inputs: [{ name: 'start', type: 'uint64' }, { name: 'tier', type: 'uint8' }, { name: 'refs', type: 'bytes32[]' }, { name: 'amounts', type: 'uint256[]' }, { name: 'out', type: 'bytes32[]' }], outputs: [] },
  { type: 'function', name: 'nextPrice', stateMutability: 'view', inputs: [{ name: 'start', type: 'uint64' }, { name: 'tier', type: 'uint8' }, { name: 'player', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'refund', stateMutability: 'nonpayable', inputs: [{ name: 'start', type: 'uint64' }, { name: 'tier', type: 'uint8' }], outputs: [] },
  { type: 'function', name: 'claim', stateMutability: 'nonpayable', inputs: [], outputs: [] },
  { type: 'function', name: 'credit', stateMutability: 'view', inputs: [{ name: '', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'tierPrice', stateMutability: 'view', inputs: [{ name: '', type: 'uint8' }], outputs: [{ type: 'uint128' }] },
  { type: 'function', name: 'potOf', stateMutability: 'view', inputs: [{ name: 'start', type: 'uint64' }, { name: 'tier', type: 'uint8' }],
    outputs: [{ type: 'tuple', components: [{ name: 'price', type: 'uint128' }, { name: 'total', type: 'uint128' }, { name: 'entries', type: 'uint32' }, { name: 'settled', type: 'bool' }] }] },
  { type: 'event', name: 'Entered', inputs: [{ name: 'start', type: 'uint64', indexed: true }, { name: 'tier', type: 'uint8', indexed: true }, { name: 'ref', type: 'bytes32', indexed: true }, { name: 'player', type: 'address', indexed: false }, { name: 'amount', type: 'uint256', indexed: false }] }
];

// Function selectors (first 4 bytes of keccak256 of the signature), checked by the tests.
export const SEL = { enter: '0x41a02eac', refund: '0xcb71a841', claim: '0x4e71d92d', credit: '0xd5d44d80', potOf: '0x702916c4', nextPrice: '0x408d58d8' };

const word = hex => hex.replace(/^0x/, '').padStart(64, '0');
const num = n => BigInt(n).toString(16);
export const WEI = 10n ** 18n;
export const plsToWei = pls => BigInt(Math.round(pls)) * WEI;
export const weiToPls = wei => Number(BigInt(wei) / WEI) + Number(BigInt(wei) % WEI) / 1e18;

// Calldata the game sends from the player's wallet.
export const enterData = (startSec, tier, ref) => SEL.enter + word(num(startSec)) + word(num(tier)) + word(ref);
export const refundData = (startSec, tier) => SEL.refund + word(num(startSec)) + word(num(tier));
export const claimData = () => SEL.claim;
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
      return { price: p.price, total: p.total, entries: Number(p.entries), settled: p.settled };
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
