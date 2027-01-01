import asyncio, json
from playwright.async_api import async_playwright
C = json.load(open('/home/claude/deploytest/chain.json'))
O = 'http://localhost:8771/'
cfg = { 'treasury': C['treasury'], 'team': C['team'], 'operator': C['operator'], 'supply': '1000000000', 'poolPls': '5000000', 'teamLockDays': '365',
  'nftPrices': '500000, 750000, 1000000', 'placeholder': 'https://brawlonpulse.xyz/nft/placeholder.json', 'plsTiers': '25000, 50000, 100000', 'brawlTiers': '2000000, 4000000, 8000000',
  'firstBuy': '10000', 'rewardAmount': '2000000', 'rewardDays': '30', 'router': C['router'], 'expectFactory': C['factory'], 'expectWpls': C['weth'] }
PROVIDER = """
(() => {
  let acct = localStorage.getItem('__acct') || '%s';
  const rpc = async (method, params) => { const r = await fetch('http://127.0.0.1:8560', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method, params: params || [] }) }).then(r => r.json()); if (r.error) { const e = new Error(r.error.message); e.code = r.error.code; e.data = r.error.data; throw e; } return r.result; };
  const handlers = {};
  const p = { isMetaMask: true,
    request: async ({ method, params }) => {
      if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [acct];
      if (method === 'eth_chainId') return '0x171';
      if (method === 'wallet_switchEthereumChain') return null;
      if (method === 'eth_sendTransaction') { const t = { ...params[0], from: acct }; if (!t.gas) t.gas = '0x' + (9000000).toString(16); return rpc(method, [t]); }
      return rpc(method, params);
    },
    on: (ev, fn) => { (handlers[ev] ||= []).push(fn); }, removeListener() {} };
  window.__setAcct = a => { acct = a; localStorage.setItem('__acct', a); (handlers.accountsChanged || []).forEach(f => f([a])); };
  window.__mine = async secs => { await rpc('evm_increaseTime', [secs]); await rpc('evm_mine', []); };
  window.ethereum = p;
  const ann = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info: { uuid: 't1', name: 'Test Wallet', icon: '', rdns: 'io.test' }, provider: p }) }));
  window.addEventListener('eip6963:requestProvider', ann); setTimeout(ann, 0);
})();
""" % C['launcher']
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1100, 'height': 1000}); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)[:300]))
        await pg.route(lambda u: u.startswith('https://'), lambda r: r.abort())
        await pg.add_init_script(PROVIDER)
        await pg.add_init_script("if(!localStorage.getItem('brawl.deploy.v1')) localStorage.setItem('brawl.deploy.v1', JSON.stringify({cfg: %s}))" % json.dumps(cfg))
        await pg.goto(O + 'deploy.html'); await pg.wait_for_timeout(1500)
        await pg.click('[data-w]'); await pg.wait_for_timeout(1500)
        print('wallet:', (await pg.inner_text('#walletBox')).replace('\n', ' | ')[:200])
        await pg.click('#runAll')
        for i in range(120):
            await pg.wait_for_timeout(1000)
            done = await pg.evaluate("Object.keys(JSON.parse(localStorage.getItem('brawl.deploy.v1')).done).length")
            busy = await pg.evaluate("!!document.querySelector('#runAll:disabled')") 
            if done >= 20 or (i > 5 and not busy and done > 0 and await pg.evaluate("!document.querySelector('[data-run]')") ): break
            if i > 5 and not busy: break
        st = await pg.evaluate("JSON.parse(localStorage.getItem('brawl.deploy.v1'))")
        print('steps done:', len(st['done']), list(st['done'].keys()))
        print('addresses:', {k: v for k, v in st['addr'].items()})
        print('msg:', await pg.evaluate("document.getElementById('stepMsg')?.textContent||''"))
        print('log top:', (await pg.inner_text('#log')).split('\n')[:4])
        await pg.screenshot(path='/home/claude/deploy_page.png', full_page=True)
        # treasury actions
        await pg.evaluate("window.__setAcct('%s')" % C['treasury']); await pg.wait_for_timeout(2000)
        print('treasury box:', (await pg.inner_text('#treasuryBox')).replace('\n', ' | ')[:200])
        if await pg.query_selector('#tApprove'):
            await pg.click('#tApprove'); await pg.wait_for_timeout(8000)
            await pg.click('#tAdd'); await pg.wait_for_timeout(8000)
            await pg.click('#fApprove'); await pg.wait_for_timeout(8000)
            await pg.click('#fAdd'); await pg.wait_for_timeout(8000)
            await pg.evaluate("window.__mine && window.__mine(86400*3)"); await pg.wait_for_timeout(1000)
            await pg.evaluate("window.__setAcct('%s')" % C['launcher']); await pg.wait_for_timeout(1000)
            await pg.evaluate("window.__setAcct('%s')" % C['treasury']); await pg.wait_for_timeout(2500)
            print('farm claim row:', await pg.evaluate("document.getElementById('fClaimRow')?.textContent||''"))
            if await pg.query_selector('#fClaim'):
                await pg.click('#fClaim'); await pg.wait_for_timeout(8000)
        print('log top after treasury:', (await pg.inner_text('#log')).split('\n')[:3])
        json.dump(st, open('/home/claude/deploytest/state.json', 'w'))
        print('result has config:', 'brawlNft' in await pg.inner_text('#resultBox'))
        print('errors:', errs[:5])
        await b.close()
asyncio.run(main())
