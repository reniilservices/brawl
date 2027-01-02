# Deploy page: public sale status (258 cap) and closing/opening the sale from the NFT owner wallet; game shows the cap.
import asyncio, json, re
from playwright.async_api import async_playwright
st = json.load(open('/home/claude/deploytest/state.json')); ch = json.load(open('/home/claude/deploytest/chain.json')); a = st['addr']
PROVIDER_T = open('deploy-page-test.py').read().split('PROVIDER = """')[1].split('"""')[0]
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1100, 'height': 1000}); pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)[:300])); pg.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        await pg.route(lambda u: u.startswith('https://'), lambda r: r.abort())
        await pg.add_init_script(PROVIDER_T % ch['launcher'])
        await pg.add_init_script("if(!localStorage.getItem('brawl.deploy.v1')) localStorage.setItem('brawl.deploy.v1', %s)" % json.dumps(json.dumps(st)))
        await pg.goto('http://127.0.0.1:8771/deploy.html'); await pg.wait_for_timeout(1500)
        w = pg.locator('[data-w]').first
        if await w.count(): await w.click(); await pg.wait_for_timeout(2500)
        t = await pg.inner_text('#fightersBox'); print('sale block:', [l for l in t.split('\n') if 'Public sale' in l or 'public fighters' in l or 'minted' in l][:3])
        print('button:', await pg.inner_text('#fxSale'))
        await pg.click('#fxSale'); await pg.wait_for_timeout(4000)
        t = await pg.inner_text('#fightersBox'); print('after close:', [l for l in t.split('\n') if 'Public sale' in l][:1], '| button:', await pg.inner_text('#fxSale'))
        await pg.click('#fxSale'); await pg.wait_for_timeout(4000)
        t = await pg.inner_text('#fightersBox'); print('after reopen:', [l for l in t.split('\n') if 'Public sale' in l][:1])
        cfg = open('../../js/config.js').read().replace('https://rpc.pulsechain.com', 'http://127.0.0.1:8560')
        cfg = re.sub(r"brawlNft: \{ address: '[^']*', stakePool: '[^']*', token: '[^']*'", "brawlNft: { address: '%s', stakePool: '%s', token: '%s'" % (a['nft'], a['pool'], a['token']), cfg)
        g = await ctx.new_page(); g.on('pageerror', lambda e: errs.append(str(e)[:300]))
        await g.route('**/js/config.js', lambda r: r.fulfill(status=200, content_type='application/javascript', body=cfg))
        await g.route(lambda u: u.startswith('https://'), lambda r: r.abort())
        await g.goto('http://127.0.0.1:8771/play.html'); await g.wait_for_timeout(800)
        await g.evaluate("document.querySelector('[data-act=go][data-v=brawlnft]')?.click()"); await g.wait_for_timeout(2500)
        await g.evaluate("document.querySelector('[data-act=go][data-v=brawlnft]')?.click()"); await g.wait_for_timeout(1000)
        t = await g.inner_text('#app'); print('game:', [l for l in t.split('\n') if 'for the public' in l or '/ 258' in l or 'NFTs 247' in l])
        print('errors:', errs); await b.close()
asyncio.run(main())
