# Pools and Stake pages load their chain data (batched reads), and an action still sends; menu has Mint, Pools, Stake.
import asyncio, json, re, time
from playwright.async_api import async_playwright
st = json.load(open('/home/claude/deploytest/state.json')); ch = json.load(open('/home/claude/deploytest/chain.json')); a = st['addr']
PROVIDER_T = open('deploy-page-test.py').read().split('PROVIDER = """')[1].split('"""')[0]
PLAYER = ch['treasury']   # holds $BRAWL and owns the launch liquidity position
cfg = open('../../js/config.js').read().replace("rpc: 'https://rpc.pulsechain.com'", "rpc: 'http://127.0.0.1:8560'").replace("rpc: 'https://rpc.pulsechain.com' }", "rpc: 'http://127.0.0.1:8560' }")
cfg = cfg.replace("escrow: { address: '0x1E9919793373c2bAcEbB6c8F975738f89e2591db', chainId: 369, rpc: 'https://rpc.pulsechain.com' }", "escrow: { address: '%s', chainId: 369, rpc: 'http://127.0.0.1:8560' }" % a['escrow'])
cfg = re.sub(r"brawlNft: \{ address: '[^']*', stakePool: '[^']*', token: '[^']*'", "brawlNft: { address: '%s', stakePool: '%s', token: '%s'" % (a['nft'], a['pool'], a['token']), cfg)
cfg = re.sub(r"staking: \{ address: '[^']*'", "staking: { address: '%s'" % a['staking'], cfg)
cfg = re.sub(r"pools: \{ pair: '[^']*', farm: '[^']*'", "pools: { pair: '%s', farm: '%s'" % (a['pair'], a['farm']), cfg)
assert a['farm'] in cfg and a['staking'] in cfg and '127.0.0.1:8560' in cfg
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        g = await b.new_page(viewport={'width': 390, 'height': 844}); errs = []; batches = []
        g.on('pageerror', lambda e: errs.append(str(e)[:300]))
        g.on('request', lambda r: batches.append(len(json.loads(r.post_data))) if '8560' in r.url and r.post_data and r.post_data.startswith('[') else None)
        await g.route('**/js/config.js', lambda r: r.fulfill(status=200, content_type='application/javascript', body=cfg))
        await g.route(lambda u: u.startswith('https://'), lambda r: r.abort())
        await g.add_init_script(PROVIDER_T % PLAYER)
        await g.add_init_script("if(!localStorage.getItem('brawl.save.v2')) localStorage.setItem('brawl.save.v2', JSON.stringify({v:2, wallet:'%s', fighters:{}, team:[], cup:{week:'x',collections:{}}, history:[], stats:{}}))" % PLAYER.lower())
        await g.goto('http://127.0.0.1:8771/play.html'); await g.wait_for_timeout(1000)
        print('menu:', [await x.inner_text() for x in await g.locator('.nav button').all()])
        for v, word in [('pools', 'Reading the pool'), ('stake', 'Reading your stake')]:
            t0 = time.time()
            await g.click(f'.nav [data-v={v}]')
            for _ in range(40):
                if word not in await g.inner_text('#app'): break
                await g.wait_for_timeout(250)
            t = await g.inner_text('#app')
            print(v, 'loaded in %.1fs' % (time.time() - t0), '|', [l for l in t.split('\n') if 'In the pool' in l or 'Your wallet' in l or 'Staked' in l or 'Weight' in l][:3])
        print('batched requests (calls per request):', batches[:8])
        await g.screenshot(path='/home/claude/stake-phone.png')
        # an action: stake 1,000 $BRAWL for 30 days
        before = int(json.loads(__import__('urllib.request').request.urlopen(__import__('urllib.request').request.Request('http://127.0.0.1:8560', data=json.dumps({'jsonrpc':'2.0','id':1,'method':'eth_call','params':[{'to':a['staking'],'data':'0x16934fc4'+PLAYER[2:].lower().rjust(64,'0')},'latest']}).encode(), headers={'content-type':'application/json'})).read())['result'][2:66], 16)
        f = g.locator('[data-form=stake]')
        if await f.count():
            await f.locator('[name=amt]').fill('1000'); await f.locator('[name=lock]').select_option(index=0); await f.locator('button').click(); await g.wait_for_timeout(9000)
            after = int(json.loads(__import__('urllib.request').request.urlopen(__import__('urllib.request').request.Request('http://127.0.0.1:8560', data=json.dumps({'jsonrpc':'2.0','id':1,'method':'eth_call','params':[{'to':a['staking'],'data':'0x16934fc4'+PLAYER[2:].lower().rjust(64,'0')},'latest']}).encode(), headers={'content-type':'application/json'})).read())['result'][2:66], 16)
            print('staked more:', (after - before) / 1e18)
        print('errors:', errs); await b.close()
asyncio.run(main())
