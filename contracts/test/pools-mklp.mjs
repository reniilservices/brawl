// Gives the test player (key 105) LP tokens on the local chain: buys $BRAWL, then adds liquidity.
import { ethers } from 'ethers'; import fs from 'fs';
const st = JSON.parse(fs.readFileSync('/home/claude/deploytest/state.json')), ch = JSON.parse(fs.readFileSync('/home/claude/deploytest/chain.json'));
const p = new ethers.JsonRpcProvider('http://127.0.0.1:8560'), w = new ethers.Wallet('0x' + (105).toString(16).padStart(64, '0'), p);
const R = new ethers.Contract(ch.router, ['function swapExactETHForTokensSupportingFeeOnTransferTokens(uint,address[],address,uint) payable', 'function addLiquidityETH(address,uint,uint,uint,address,uint) payable'], w);
const T = new ethers.Contract(st.addr.token, ['function approve(address,uint) returns (bool)', 'function balanceOf(address) view returns (uint)'], w);
const P = new ethers.Contract(st.addr.pair, ['function balanceOf(address) view returns (uint)'], p);
const dl = Math.floor(Date.now() / 1000) + 99999999;
await (await R.swapExactETHForTokensSupportingFeeOnTransferTokens(0, [ch.weth, st.addr.token], w.address, dl, { value: ethers.parseEther('200000'), gasLimit: 500000 })).wait();
await (await T.approve(ch.router, ethers.MaxUint256)).wait();
const b = await T.balanceOf(w.address);
await (await R.addLiquidityETH(st.addr.token, b / 2n, 0, 0, w.address, dl, { value: ethers.parseEther('300000'), gasLimit: 700000 })).wait();
console.log(JSON.stringify({ player: w.address, lp: ethers.formatEther(await P.balanceOf(w.address)), token: st.addr.token, pair: st.addr.pair, farm: st.addr.farm, staking: st.addr.staking }));
