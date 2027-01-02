# Brawl Market end to end on the local chain: deploy from /deploy, list from the Sell tab, buy from another wallet (PLS and $BRAWL), cancel.
import asyncio, json, re, urllib.request
from playwright.async_api import async_playwright
st = json.load(open('/home/claude/deploytest/state.json')); ch = json.load(open('/home/claude/deploytest/chain.json')); a = st['addr']
PROVIDER_T = open('deploy-page-test.py').read().split('PROVIDER = """')[1].split('"""')[0]
SELLER = '0x0c95931d95694B3ef74071241827C09f25d40620'; BUYER = ch['treasury']
def rpc(m, p): return json.loads(urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8560', data=json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': m, 'params': p}).encode(), headers={'content-type': 'application/json'})).read())['result']
def call(to, data): return rpc('eth_call', [{'to': to, 'data': data}, 'latest'])
W = lambda x: hex(x)[2:].rjust(64, '0'); A = lambda x: x[2:].lower().rjust(64, '0')
owner = lambda i: '0x' + call(a['nft'], '0x6352211e' + W(i))[-40:]

async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); errs = []
        ctx = await b.new_context(viewport={'width': 1000, 'height': 1000})
        d = await ctx.new_page(); d.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await d.route(lambda u: u.startswith('https://'), lambda r: r.abort())
        await d.add_init_script(PROVIDER_T % ch['launcher'])
        await d.add_init_script("if(!localStorage.getItem('brawl.deploy.v1')) localStorage.setItem('brawl.deploy.v1', %s)" % json.dumps(json.dumps(st)))
        await d.goto('http://127.0.0.1:8771/deploy.html'); await d.wait_for_timeout(1200)
        w = d.locator('[data-w]').first
        if await w.count(): await w.click(); await d.wait_for_timeout(2500)
        await d.click('#fxMarket'); await d.wait_for_timeout(5000)
        t = await d.inner_text('#fightersBox')
        MK = re.search(r'brawlNft\.market to open the market in the game: (0x[0-9a-fA-F]{40})', t).group(1); print('market deployed:', MK)
        cost = call(a['nft'], '0xed1bd76c' + W(3))
        rpc('eth_sendTransaction', [{'from': SELLER, 'to': a['nft'], 'value': cost, 'data': '0x1b2ef1ca' + W(3) + W(1), 'gas': hex(4_000_000)}])
        n = int(call(a['nft'], '0x18160ddd'), 16); ids = [n - 2, n - 1, n]
        print('seller owns', ids, all(owner(i).lower() == SELLER.lower() for i in ids))
        cfg = open('../../js/config.js').read().replace("rpc: 'https://rpc.pulsechain.com'", "rpc: 'http://127.0.0.1:8560'")
        cfg = cfg.replace("escrow: { address: '0x1E9919793373c2bAcEbB6c8F975738f89e2591db', chainId: 369, rpc: 'https://rpc.pulsechain.com' }", "escrow: { address: '%s', chainId: 369, rpc: 'http://127.0.0.1:8560' }" % a['escrow'])
        cfg = re.sub(r"brawlNft: \{ address: '[^']*', stakePool: '[^']*', token: '[^']*'", "brawlNft: { address: '%s', stakePool: '%s', token: '%s'" % (a['nft'], a['pool'], a['token']), cfg).replace("market: '',", "market: '%s'," % MK)

        async def game(wallet, found=()):
            c = await b.new_context(viewport={'width': 1000, 'height': 1000}); g = await c.new_page(); g.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await g.route('**/js/config.js', lambda r: r.fulfill(status=200, content_type='application/javascript', body=cfg))
            await g.route(lambda u: u.startswith('https://'), lambda r: r.abort())
            await g.add_init_script(PROVIDER_T % wallet)
            save = {'v': 2, 'wallet': wallet.lower(), 'fighters': {}, 'team': [], 'cup': {'week': 'x', 'collections': {}}, 'history': [], 'stats': {}, 'found': [{'contract': a['nft'].lower(), 'tokenId': str(i)} for i in found]}
            await g.add_init_script("if(!localStorage.getItem('brawl.save.v2')) localStorage.setItem('brawl.save.v2', %s)" % json.dumps(json.dumps(save)))
            await g.goto('http://127.0.0.1:8771/play.html'); await g.wait_for_timeout(800)
            await g.click('.nav [data-v=market]'); await g.wait_for_timeout(1500)
            return g

        s = await game(SELLER, ids)
        await s.click('[data-act=mkt-tab][data-t=sell]'); await s.wait_for_timeout(800)
        print('sell tab lists:', await s.locator('[data-form=mkt-list]').count(), 'fighters')
        f0 = s.locator('[data-form=mkt-list]').nth(0); await f0.locator('[name=amt]').fill('2000'); await f0.locator('button').click(); await s.wait_for_timeout(7000)
        f1 = s.locator('[data-form=mkt-list]').nth(1); await f1.locator('[name=amt]').fill('50000'); await f1.locator('[name=cur]').select_option('BRAWL'); await f1.locator('button').click(); await s.wait_for_timeout(5000)
        f2 = s.locator('[data-form=mkt-list]').nth(2); await f2.locator('[name=amt]').fill('999'); await f2.locator('button').click(); await s.wait_for_timeout(5000)
        print('listed:', [l for l in (await s.inner_text('#app')).split('\n') if 'Listed for' in l])
        await s.click('[data-act=mkt-cancel][data-id="%d"]' % ids[2]); await s.wait_for_timeout(5000)
        print('after cancel:', [l for l in (await s.inner_text('#app')).split('\n') if 'Listed for' in l])

        g = await game(BUYER)
        await g.wait_for_timeout(1500); t = await g.inner_text('#app')
        print('buy tab:', [l for l in t.split('\n') if 'For sale now' in l or 'Cheapest' in l][:2], '| cards:', await g.locator('.mcard').count())
        s0 = int(rpc('eth_getBalance', [SELLER, 'latest']), 16); sb0 = int(call(a['token'], '0x70a08231' + A(SELLER)), 16)
        await g.click('[data-act=mkt-buy][data-id="%d"]' % ids[0]); await g.wait_for_timeout(7000)
        await g.click('[data-act=mkt-buy][data-id="%d"]' % ids[1]); await g.wait_for_timeout(9000)
        print('buyer owns both:', owner(ids[0]).lower() == BUYER.lower(), owner(ids[1]).lower() == BUYER.lower())
        print('seller got PLS:', (int(rpc('eth_getBalance', [SELLER, 'latest']), 16) - s0) / 1e18, '| $BRAWL:', (int(call(a['token'], '0x70a08231' + A(SELLER)), 16) - sb0) / 1e18)
        await g.wait_for_timeout(1500); print('market after:', await g.locator('.mcard').count(), 'cards')
        await g.screenshot(path='/home/claude/market.png')
        print('errors:', errs); await b.close()

asyncio.run(main())
