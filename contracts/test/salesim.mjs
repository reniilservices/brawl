// What the real sale does to a 5M PLS pool: 123 NFTs per stage at 500K / 750K / 1M PLS.
import ganache from 'ganache';
import { ethers } from 'ethers';
import fs from 'fs';
import { createRequire } from 'module';
import { launch, DEAD } from '../launch-lib.mjs';
const require = createRequire(import.meta.url), A = JSON.parse(fs.readFileSync('Launch.json', 'utf8'));
const g = ganache.provider({ logging: { quiet: true }, wallet: { totalAccounts: 8, defaultBalance: 200_000_000 }, chain: { chainId: 369, hardfork: 'shanghai', allowUnlimitedContractSize: true, vmErrorsOnRPCResponse: true } });
const provider = new ethers.BrowserProvider(g), S = await Promise.all([...Array(8).keys()].map(i => provider.getSigner(i)));
const [dep, tre, team, ...buyers] = S, E = n => ethers.parseEther(String(n));
const d = async (art, ...a) => { const c = await new ethers.ContractFactory(art.abi, art.bytecode, dep).deploy(...a, { gasLimit: 8_000_000 }); await c.waitForDeployment(); return c; };
const weth = await d(require('@uniswap/v2-periphery/build/WETH9.json')), fac = await d(require('@uniswap/v2-core/build/UniswapV2Factory.json'), dep.address);
const router = await d(require('@uniswap/v2-periphery/build/UniswapV2Router02.json'), await fac.getAddress(), await weth.getAddress());
const L = await launch({ signer: dep, A, router: await router.getAddress(), supply: 1_000_000_000n, poolPls: E(5_000_000), treasury: tre.address, team: team.address, teamLockDays: 365, nftPrices: [E(500_000), E(750_000), E(1_000_000)], placeholder: 'x', lpTo: DEAD, log: () => {} });
const P = new ethers.Contract(L.pair, require('@uniswap/v2-core/build/UniswapV2Pair.json').abi, dep), T = await L.token.getAddress();
const tIs0 = (await P.token0()).toLowerCase() === T.toLowerCase();
const state = async () => { const [a, b] = await P.getReserves(); const [tok, pls] = tIs0 ? [a, b] : [b, a]; return { pls: Number(ethers.formatEther(pls)), tok: Number(ethers.formatEther(tok)), price: Number(pls) / Number(tok) }; };
const s0 = await state(), rows = [['start', s0.pls, s0.tok, s0.price, '-']];
let bi = 0;
for (const stage of [1, 2, 3]) {
  for (let k = 0; k < 123;) { const q = Math.min(10, 123 - k), w = buyers[bi % buyers.length]; try { await (await L.nft.connect(w).mint(q, 1n, { value: await L.nft.quote(q), gasLimit: 5_000_000 })).wait(); } catch (e) { bi++; continue; } k += q; if ((await provider.getBalance(w.address)) < E(12_000_000)) bi++; }
  const s = await state(), id = stage * 123;
  rows.push([`after stage ${stage}`, s.pls, s.tok, s.price, Number(ethers.formatEther(await L.pool.bought(id)))]);
}
console.log(JSON.stringify({ rows, boughtNFT1: Number(ethers.formatEther(await L.pool.bought(1))), boughtTotal: Number(ethers.formatEther(await L.pool.boughtTotal())), raised: Number(ethers.formatEther(await L.nft.totalRaised())) }));
