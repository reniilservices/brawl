// Builds verify/<Contract>.standard-input.json for PulseScan (Blockscout) "Solidity (Standard JSON input)"
// verification, and checks that each one compiles to exactly the bytecode in deploy/contracts.json.
import fs from 'fs';
import { createRequire } from 'module';
const require = createRequire(new URL('../contracts/test/package.json', import.meta.url));
const solc = require('solc');
const here = p => new URL(p, import.meta.url).pathname;
const L = JSON.parse(fs.readFileSync(here('../contracts/launched.json'), 'utf8'));
const B = JSON.parse(fs.readFileSync(here('../deploy/contracts.json'), 'utf8'));
const list = [['BrawlToken', L.token], ['TokenLock', L.teamLock], ['BrawlStakePool', L.stakePool], ['BrawlNFT', L.nft], ['BrawlStaking', L.staking],
  ['BrawlLPRewards', L.farm], ['BrawlEscrow', L.escrow], ['BrawlMarket', L.market], ['BrawlFighterRewards', L.fighterRewards]];
fs.mkdirSync(here('../verify'), { recursive: true });
const rows = [];
for (const [name, addr] of list) {
  const file = name + '.sol';
  const input = { language: 'Solidity', sources: { [file]: { content: fs.readFileSync(here('../contracts/' + file), 'utf8') } },
    settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: 'paris', outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'metadata'] } } } };
  const out = JSON.parse(solc.compile(JSON.stringify(input)));
  const err = (out.errors || []).filter(e => e.severity === 'error'); if (err.length) throw new Error(name + ': ' + err[0].message);
  const bc = '0x' + out.contracts[file][name].evm.bytecode.object, ok = bc === B[name].bytecode;
  fs.writeFileSync(here(`../verify/${name}.standard-input.json`), JSON.stringify({ ...input, settings: { ...input.settings, outputSelection: { '*': { '*': ['abi', 'evm.bytecode', 'evm.deployedBytecode', 'metadata'] } } } }, null, 1));
  rows.push({ name, addr, ok });
  console.log(name.padEnd(20), addr, ok ? 'bytecode matches' : 'MISMATCH');
}
fs.writeFileSync(here('../verify/contracts.json'), JSON.stringify(rows, null, 1));
