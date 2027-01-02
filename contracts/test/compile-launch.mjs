// Compiles the $BRAWL launch contracts into Launch.json (abi + bytecode for each).
import solc from 'solc';
import fs from 'fs';
const files = ['BrawlToken.sol', 'TokenLock.sol', 'BrawlStakePool.sol', 'BrawlNFT.sol', 'BrawlStaking.sol', 'BrawlLPRewards.sol', 'BrawlFighterRewards.sol', 'BrawlMarket.sol'];
const sources = Object.fromEntries(files.map(f => [f, { content: fs.readFileSync('../' + f, 'utf8') }]));
const input = { language: 'Solidity', sources, settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: 'paris', outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } } } };
const out = JSON.parse(solc.compile(JSON.stringify(input)));
const errs = (out.errors || []).filter(e => e.severity === 'error');
for (const e of out.errors || []) console.log(e.severity + ': ' + e.formattedMessage.split('\n').slice(0, 3).join(' | '));
if (errs.length) process.exit(1);
const res = {};
for (const f of files) for (const [n, c] of Object.entries(out.contracts[f])) { res[n] = { abi: c.abi, bytecode: '0x' + c.evm.bytecode.object }; console.log(n, c.evm.bytecode.object.length / 2, 'bytes'); }
fs.writeFileSync('Launch.json', JSON.stringify(res));
fs.writeFileSync('../Launch.json', JSON.stringify(res));   // used by launch.mjs
