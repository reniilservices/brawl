import solc from 'solc';
import fs from 'fs';
const src = fs.readFileSync('../BrawlEscrow.sol', 'utf8');
const input = { language: 'Solidity', sources: { 'BrawlEscrow.sol': { content: src } },
  settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: 'paris', outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } } } };
const out = JSON.parse(solc.compile(JSON.stringify(input)));
const errs = (out.errors || []).filter(e => e.severity === 'error');
for (const e of out.errors || []) console.log(e.severity + ': ' + e.formattedMessage.split('\n')[0]);
if (errs.length) process.exit(1);
const c = out.contracts['BrawlEscrow.sol'].BrawlEscrow;
fs.writeFileSync('BrawlEscrow.json', JSON.stringify({ abi: c.abi, bytecode: '0x' + c.evm.bytecode.object }, null, 1));
console.log('compiled, bytecode bytes:', c.evm.bytecode.object.length / 2);
