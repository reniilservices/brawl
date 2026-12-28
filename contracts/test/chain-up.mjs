// Starts a local PulseChain stand-in for browser tests: deploys BrawlEscrow and moves the clock
// 5 minutes into the next tournament's entry window. Prints the details as one JSON line.
import ganache from 'ganache';
import { ethers } from 'ethers';
import fs from 'fs';
const KEYS = [...Array(6)].map((_, i) => '0x' + (i + 21).toString(16).padStart(64, '0'));
const server = ganache.server({ logging: { quiet: true }, chain: { chainId: 369, hardfork: 'shanghai' }, wallet: { accounts: KEYS.map(k => ({ secretKey: k, balance: '0x' + (10n ** 30n).toString(16) })) } });
await server.listen(8549);
const prov = new ethers.JsonRpcProvider('http://127.0.0.1:8549', undefined, { cacheTimeout: -1 });
const rpc = (m, p = []) => prov.send(m, p);
const [owner, op, treasury, buyback, player] = KEYS.map(k => new ethers.Wallet(k, prov));
const { abi, bytecode } = JSON.parse(fs.readFileSync('BrawlEscrow.json', 'utf8'));
const price = [25_000n, 50_000n, 100_000n].map(x => x * 10n ** 18n);
const c = await new ethers.ContractFactory(abi, bytecode, owner).deploy(op.address, treasury.address, buyback.address, price);
await c.waitForDeployment();
const now = Number((await rpc('eth_getBlockByNumber', ['latest', false])).timestamp);
const start = Math.ceil(now / 10800) * 10800 + 10800;
await rpc('evm_increaseTime', ['0x' + (start + 300 - now).toString(16)]); await rpc('evm_mine', []);
console.log(JSON.stringify({ address: await c.getAddress(), start, player: player.address, op: op.address }));
setInterval(() => {}, 1e6);
