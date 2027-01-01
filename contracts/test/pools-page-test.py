# Pools page against the local chain: reads the pool and farm, stakes LP, claims, withdraws.
import asyncio, json, re
from playwright.async_api import async_playwright
I = json.load(open('/home/claude/poolstest/info.json')); O = 'http://127.0.0.1:8771/'
cfg = open('/home/claude/brawl-repo/js/config.js').read()
cfg = cfg.replace('https://rpc.pulsechain.com', 'http://127.0.0.1:8560')
cfg = cfg.replace("brawlNft: { address: '', stakePool: '', token: ''", "brawlNft: { address: '', stakePool: '', token: '%s'" % I['token'])
cfg = cfg.replace("pools: { pair: '', farm: ''", "pools: { pair: '%s', farm: '%s'" % (I['pair'], I['farm']))
cfg = cfg.replace("staking: { address: ''", "staking: { address: '%s'" % I['staking'])
assert I['farm'] in cfg and I['token'] in cfg
PROVIDER = open('/home/claude/brawl-repo/contracts/test/deploy-page-test.py').read().split('PROVIDER = """')[1].split('"""')[0] % I['player']
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 430, 'height': 900}); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)[:300]))
        await pg.route('**/js/config.js', lambda r: r.fulfill(status=200, content_type='application/javascript', body=cfg))
        await pg.route(lambda u: u.startswith('https://'), lambda r: r.abort())
        await pg.add_init_script(PROVIDER)
        await pg.add_init_script("if(!localStorage.getItem('brawl.save.v2')) localStorage.setItem('brawl.save.v2', JSON.stringify({v:2, wallet:'%s', brawl:0, treasury:0, demo:false, fighters:{}, team:[], history:[], stats:{wins:0,losses:0,pods:0,podWins:0}}))" % I['player'].lower())
        await pg.goto(O + 'play.html'); await pg.wait_for_timeout(2500)
        await pg.evaluate("document.querySelector('[data-v=pools]')?.click()"); await pg.wait_for_timeout(3500)
        txt = lambda: pg.evaluate("document.querySelector('main')?.innerText || document.body.innerText")
        t = await txt(); print('PAGE:', re.sub(r'\n+', ' | ', t)[:1400])
        await pg.screenshot(path='/home/claude/poolstest/pools1.png', full_page=True)
        await pg.click('[data-act=lp-stake][data-p="50"]'); await pg.wait_for_timeout(9000)
        await pg.evaluate("window.__mine(86400)"); await pg.evaluate("document.querySelector('[data-v=home]')?.click() || null"); await pg.wait_for_timeout(500)
        await pg.evaluate("document.querySelector('[data-v=pools]')?.click()"); await pg.wait_for_timeout(23000)
        t = await txt(); print('\nAFTER STAKE:', re.sub(r'\n+', ' | ', t[t.find('Your LP'):])[:600])
        if await pg.query_selector('[data-act=lp-claim]'):
            await pg.click('[data-act=lp-claim]'); await pg.wait_for_timeout(8000)
        await pg.click('[data-act=lp-withdraw][data-p="100"]'); await pg.wait_for_timeout(8000)
        await pg.wait_for_timeout(21000); await pg.evaluate("document.querySelector('[data-v=pools]')?.click()"); await pg.wait_for_timeout(2000)
        t = await txt(); print('\nAFTER CLAIM+WITHDRAW:', re.sub(r'\n+', ' | ', t[t.find('Your LP'):])[:500])
        await pg.screenshot(path='/home/claude/poolstest/pools2.png', full_page=True)
        print('errors:', errs[:5]); await b.close()
asyncio.run(main())
