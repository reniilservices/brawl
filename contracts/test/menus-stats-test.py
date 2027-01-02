# New menus (game: 6 groups + sub-tabs; site: same short menu on every page) and the stats page's on-chain section.
import asyncio, json, re
from playwright.async_api import async_playwright
st = json.load(open('/home/claude/deploytest/state.json')); a = st['addr']
FR = open('/home/claude/deploytest/fr.txt').read().strip()
cfg = open('../../js/config.js').read().replace("rpc: 'https://rpc.pulsechain.com'", "rpc: 'http://127.0.0.1:8560'")
cfg = cfg.replace("escrow: { address: '0x1E9919793373c2bAcEbB6c8F975738f89e2591db', chainId: 369, rpc: 'https://rpc.pulsechain.com' }", "escrow: { address: '%s', chainId: 369, rpc: 'http://127.0.0.1:8560' }" % a['escrow'])
cfg = re.sub(r"brawlNft: \{ address: '[^']*', stakePool: '[^']*', token: '[^']*'", "brawlNft: { address: '%s', stakePool: '%s', token: '%s'" % (a['nft'], a['pool'], a['token']), cfg)
cfg = re.sub(r"market: '0x[0-9a-fA-F]{40}'", "market: ''", cfg)
cfg = re.sub(r"rewards: '0x[0-9a-fA-F]{40}'", "rewards: '%s'" % FR, cfg)
cfg = re.sub(r"staking: \{ address: '[^']*'", "staking: { address: '%s'" % a['staking'], cfg)
cfg = re.sub(r"pools: \{ pair: '[^']*', farm: '[^']*'", "pools: { pair: '%s', farm: '%s'" % (a['pair'], a['farm']), cfg)
cfg = re.sub(r"treasury: '0x9b7aeF02a01CabA9Db46E4a831196618b7C6B9d0'", "treasury: '%s'" % json.load(open('/home/claude/deploytest/chain.json'))['treasury'], cfg)

async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); errs = []
        for vw, name in [((1100, 900), 'desk'), ((390, 844), 'phone')]:
            g = await b.new_page(viewport={'width': vw[0], 'height': vw[1]}); g.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await g.route('**/js/config.js', lambda r: r.fulfill(status=200, content_type='application/javascript', body=cfg))
            await g.route(lambda u: u.startswith('https://'), lambda r: r.abort())
            await g.goto('http://127.0.0.1:8771/play.html'); await g.wait_for_timeout(800)
            items = [(await x.inner_text()).strip() for x in await g.locator('.nav > *').all()]
            print(name, 'game menu:', items)
            for v, expect in [('home', 'Fight'), ('stake', 'Stake $BRAWL'), ('leaders', 'Leaders')]:
                await g.click(f'.nav [data-v={v}]'); await g.wait_for_timeout(700)
                tabs = [(await x.inner_text()).strip() for x in await g.locator('.subnav button').all()]
                cur = (await g.locator('.subnav button.on').inner_text()).strip() if tabs else None
                print(' ', v, 'sub-tabs:', tabs, 'on:', cur)
            await g.click('.subnav [data-v=pools]') if False else None
            await g.click('.nav [data-v=stake]'); await g.wait_for_timeout(500); await g.click('.subnav [data-v=pools]'); await g.wait_for_timeout(1200)
            print('  Earn > Pools opens pools:', 'Pools' in await g.inner_text('h1'), '| Earn still highlighted:', await g.locator('.nav [aria-current=page]').inner_text())
            if name == 'phone': await g.screenshot(path='/home/claude/menu-phone.png')
            else: await g.screenshot(path='/home/claude/menu-desk.png')
            await g.goto('http://127.0.0.1:8771/play.html#earn'); await g.reload(); await g.wait_for_timeout(1200)
            print('  play#earn opens:', (await g.inner_text('h1')).strip()[:30])
            await g.goto('http://127.0.0.1:8771/play.html#market'); await g.reload(); await g.wait_for_timeout(1200)
            print('  play#market opens:', (await g.inner_text('h1')).strip()[:30])
            for page in ['index.html', 'stats.html', 'swap.html']:
                p = await b.new_page(viewport={'width': vw[0], 'height': vw[1]}); p.on('pageerror', lambda e: errs.append(page + ': ' + str(e)[:200]))
                await p.route('**/js/config.js', lambda r: r.fulfill(status=200, content_type='application/javascript', body=cfg))
                await p.route(lambda u: u.startswith('https://'), lambda r: r.abort())
                await p.goto('http://127.0.0.1:8771/' + page); await p.wait_for_timeout(2500)
                links = [(await x.inner_text()).strip() for x in await p.locator('header nav a').all()]
                vis = await p.locator('header nav').is_visible()
                print(' ', page, 'menu:', links, '| visible:', vis)
                if page == 'stats.html':
                    tt = await p.inner_text('#chain')
                    print('   stats on-chain:', [l for l in tt.split('\n') if l and l[0].isdigit()][:12])
                    print('   contracts listed:', await p.locator('#contractTable tbody tr').count())
                    await p.screenshot(path=f'/home/claude/stats-{name}.png', full_page=False) if name == 'phone' else None
                    if name == 'desk':
                        await p.evaluate("document.getElementById('chain').scrollIntoView()"); await p.wait_for_timeout(300); await p.screenshot(path='/home/claude/stats-desk.png')
                await p.close()
        print('errors:', errs); await b.close()

asyncio.run(main())
