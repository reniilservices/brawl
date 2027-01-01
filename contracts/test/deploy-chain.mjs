// Local PulseChain copy (chain 369) with a real Uniswap V2 factory + router, for testing the deploy page.
import ganache from 'ganache';
import { ethers } from 'ethers';
import fs from 'fs';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const KEYS = [...Array(6)].map((_, i) => '0x' + (i + 101).toString(16).padStart(64, '0'));
const server = ganache.server({ logging: { quiet: true }, chain: { chainId: 369, hardfork: 'shanghai', allowUnlimitedContractSize: true }, miner: { blockGasLimit: 60_000_000 },
  wallet: { accounts: KEYS.map(k => ({ secretKey: k, balance: '0x' + (10n ** 26n).toString(16) })) } });
await server.listen(8560);
const prov = new ethers.JsonRpcProvider('http://127.0.0.1:8560'), w = new ethers.Wallet(KEYS[5], prov);
const d = async (art, ...a) => { const c = await new ethers.ContractFactory(art.abi, art.bytecode, w).deploy(...a, { gasLimit: 8_000_000 }); await c.waitForDeployment(); return c.getAddress(); };
const weth = await d(require('@uniswap/v2-periphery/build/WETH9.json'));
const factory = await d(require('@uniswap/v2-core/build/UniswapV2Factory.json'), w.address);
const router = await d(require('@uniswap/v2-periphery/build/UniswapV2Router02.json'), factory, weth);
const addr = k => new ethers.Wallet(k).address;
fs.writeFileSync('/home/claude/deploytest/chain.json', JSON.stringify({ weth, factory, router, launcher: addr(KEYS[0]), treasury: addr(KEYS[1]), team: addr(KEYS[2]), operator: addr(KEYS[3]) }));
console.log('ready');
setInterval(() => {}, 1e9);
