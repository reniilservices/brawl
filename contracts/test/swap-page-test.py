import asyncio, json, re
from playwright.async_api import async_playwright
st = json.load(open('/home/claude/deploytest/state.json')); ch = json.load(open('/home/claude/deploytest/chain.json')); a = st['addr']
cfg = open('/home/claude/brawl-repo/js/config.js').read()
cfg = cfg.replace('https://rpc.pulsechain.com', 'http://127.0.0.1:8560')
cfg = re.sub(r"brawlNft: \{ address: '[^']*', stakePool: '[^']*', token: '[^']*'", "brawlNft: { address: '%s', stakePool: '%s', token: '%s'" % (a['nft'], a['pool'], a['token']), cfg)
cfg = re.sub(r"router: '0x165C[^']*', wpls: '[^']*'", "router: '%s', wpls: '%s'" % (ch['router'], ch['weth']), cfg)
cfg = re.sub(r"pools: \{ pair: '[^']*'", "pools: { pair: '%s'" % a['pair'], cfg)
assert a['token'] in cfg and ch['router'] in cfg and a['pair'] in cfg
PLAYER = '0x0c95931d95694B3ef74071241827C09f25d40620'   # key 105
PROVIDER = open('/home/claude/brawl-repo/contracts/test/deploy-page-test.py').read().split('PROVIDER = """')[1].split('"""')[0] % PLAYER
RPC = "fetch('http://127.0.0.1:8560',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'%s',params:%s})}).then(r=>r.json()).then(j=>BigInt(j.result).toString())"
tokBal = RPC % ('eth_call', json.dumps([{'to': a['token'], 'data': '0x70a08231' + PLAYER[2:].lower().rjust(64, '0')}, 'latest']))
plsBal = RPC % ('eth_getBalance', json.dumps([PLAYER, 'latest']))
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1200, 'height': 900}); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)[:300]))
        await pg.route('**/js/config.js', lambda r: r.fulfill(status=200, content_type='application/javascript', body=cfg))
        await pg.route(lambda u: u.startswith('https://'), lambda r: r.abort())
        await pg.add_init_script(PROVIDER)
        await pg.goto('http://127.0.0.1:8771/swap.html'); await pg.wait_for_timeout(1500)
        print('before connect button:', await pg.inner_text('#go'))
        await pg.click('#go'); await pg.wait_for_timeout(2500)
        print('after connect:', await pg.inner_text('#who'), '|', await pg.inner_text('#fromBal'), '|', await pg.inner_text('#toBal'))
        await pg.fill('#amtIn', '10000'); await pg.wait_for_timeout(1500)
        est = await pg.inner_text('#amtOut'); print('BUY 10,000 PLS -> est', est, '| price', await pg.inner_text('#price'), '| min', await pg.inner_text('#minOut'), '| impact', await pg.inner_text('#impact'), '| button', await pg.inner_text('#go'))
        t0 = int(await pg.evaluate(tokBal))
        await pg.click('#go'); await pg.wait_for_timeout(6000)
        t1 = int(await pg.evaluate(tokBal)); print('msg:', await pg.inner_text('#msg')); print('received BRAWL:', (t1 - t0) / 1e18, 'vs estimate', est)
        await pg.screenshot(path='/home/claude/poolstest/swap1.png')
        # sell half
        await pg.click('#flip'); await pg.wait_for_timeout(500)
        half = (t1 // 2)
        await pg.fill('#amtIn', str(half / 1e18)); await pg.wait_for_timeout(2000)
        est2 = await pg.inner_text('#amtOut'); print('SELL', half / 1e18, 'BRAWL -> est', est2, 'PLS | button', await pg.inner_text('#go'))
        if 'Allow' in await pg.inner_text('#go'):
            await pg.click('#go'); await pg.wait_for_timeout(6000); print('after approve:', await pg.inner_text('#msg'), '| button', await pg.inner_text('#go'))
        p0 = int(await pg.evaluate(plsBal))
        await pg.click('#go'); await pg.wait_for_timeout(6000)
        p1 = int(await pg.evaluate(plsBal)); print('msg:', await pg.inner_text('#msg')); print('PLS change (after gas):', (p1 - p0) / 1e18, 'vs estimate', est2)
        # big buy warning
        await pg.click('#flip'); await pg.fill('#amtIn', '3000000'); await pg.wait_for_timeout(1500)
        print('BIG BUY impact:', await pg.inner_text('#impact'), '| warn:', await pg.inner_text('#impactWarn'))
        await pg.fill('#amtIn', '999999999'); await pg.wait_for_timeout(1500); print('too much:', await pg.inner_text('#go'))
        await pg.set_viewport_size({'width': 390, 'height': 844}); await pg.fill('#amtIn', '25000'); await pg.wait_for_timeout(1500)
        await pg.screenshot(path='/home/claude/poolstest/swap-mobile.png', full_page=True)
        print('errors:', errs[:5]); await b.close()
asyncio.run(main())
