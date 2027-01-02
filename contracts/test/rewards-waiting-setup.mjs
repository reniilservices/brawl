// Local chain: deploy Fighter Rewards, top it up from the treasury key, let a day pass. Prints the address.
import { ethers } from 'ethers';
import fs from 'fs';
const st = JSON.parse(fs.readFileSync('/home/claude/deploytest/state.json', 'utf8')), a = st.addr;
const A = JSON.parse(fs.readFileSync('Launch.json', 'utf8'));
const prov = new ethers.JsonRpcProvider('http://127.0.0.1:8560');
const treasury = new ethers.Wallet('0x' + (102).toString(16).padStart(64, '0'), prov);
const f = new ethers.ContractFactory(A.BrawlFighterRewards.abi, A.BrawlFighterRewards.bytecode, treasury);
const FR = await f.deploy(a.token, a.nft, treasury.address); await FR.waitForDeployment();
const T = new ethers.Contract(a.token, A.BrawlToken.abi, treasury);
await (await T.approve(await FR.getAddress(), ethers.parseEther('3690000'))).wait();
await (await FR.addRewards(ethers.parseEther('3690000'), 30, { gasLimit: 500000 })).wait();
await prov.send('evm_increaseTime', [86400]); await prov.send('evm_mine', []);
fs.writeFileSync('/home/claude/deploytest/fr.txt', await FR.getAddress()); console.log(await FR.getAddress(), ethers.formatEther(await FR.earned(200)));
