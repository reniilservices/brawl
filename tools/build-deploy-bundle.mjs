// Builds deploy/contracts.json: the compiled contracts the deploy page sends from your wallet.
// Run after changing any contract:  cd contracts/test && node compile-launch.mjs && node compile.mjs && node ../../tools/build-deploy-bundle.mjs
import fs from 'fs';
const here = p => new URL(p, import.meta.url).pathname;
const L = JSON.parse(fs.readFileSync(here('../contracts/Launch.json'), 'utf8'));
const E = JSON.parse(fs.readFileSync(here('../contracts/test/BrawlEscrow.json'), 'utf8'));
const out = { built: new Date().toISOString().slice(0, 10), compiler: 'solc 0.8.24, optimizer 200 runs, evm paris' };
for (const n of ['BrawlStakePool', 'TokenLock', 'BrawlToken', 'BrawlStaking', 'BrawlNFT', 'BrawlLPRewards', 'BrawlFighterRewards', 'BrawlMarket']) out[n] = { abi: L[n].abi, bytecode: L[n].bytecode };
out.BrawlEscrow = { abi: E.abi, bytecode: E.bytecode };
fs.mkdirSync(here('../deploy'), { recursive: true });
fs.writeFileSync(here('../deploy/contracts.json'), JSON.stringify(out));
console.log('deploy/contracts.json:', Object.keys(out).filter(k => out[k].abi).map(k => `${k} ${(out[k].bytecode.length - 2) / 2} bytes`).join(', '));
