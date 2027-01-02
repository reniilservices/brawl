# /deploy treasury section: shows running rewards, disables "Allow" once allowed, asks before adding more.
import asyncio, json, re
from playwright.async_api import async_playwright
st = json.load(open('/home/claude/deploytest/state.json')); ch = json.load(open('/home/claude/deploytest/chain.json'))
PROVIDER_T = open('deploy-page-test.py').read().split('PROVIDER = """')[1].split('"""')[0]
js = open('../../js/deploy.js').read()
js = re.sub(r"fighterRewards: '0x[0-9a-fA-F]{40}', market: '0x[0-9a-fA-F]{40}' \};", "fighterRewards: '', market: '' };", js)
js = re.sub(r"const LIVE = \{ nft: '[^']*', token: '[^']*', treasury: '[^']*',", "const LIVE = { nft: '', token: '', treasury: '',", js)

async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1100, 'height': 1000}); errs = []; dialogs = []
        pg.on('pageerror', lambda e: errs.append(str(e)[:300]))
        def on_dialog(d):
            dialogs.append(d.message[:90]); asyncio.ensure_future(d.dismiss())
        pg.on('dialog', on_dialog)
        await pg.route('**/js/deploy.js', lambda r: r.fulfill(status=200, content_type='application/javascript', body=js))
        await pg.route(lambda u: u.startswith('https://'), lambda r: r.abort())
        await pg.add_init_script(PROVIDER_T % ch['treasury'])
        await pg.add_init_script("if(!localStorage.getItem('brawl.deploy.v1')) localStorage.setItem('brawl.deploy.v1', %s)" % json.dumps(json.dumps(st)))
        await pg.goto('http://127.0.0.1:8771/deploy.html'); await pg.wait_for_timeout(1200)
        w = pg.locator('[data-w]').first
        if await w.count(): await w.click(); await pg.wait_for_timeout(3000)
        t = await pg.inner_text('#treasuryBox')
        print('staking/locker status:', [l for l in t.split('\n') if l.startswith('Running') or l.startswith('Not')])
        print('buttons:', await pg.inner_text('#tApprove'), '|', await pg.inner_text('#tAdd'), '|', await pg.inner_text('#fApprove'), '|', await pg.inner_text('#fAdd'))
        # adding more while running asks first (dismissed here, so nothing is sent)
        if await pg.locator('#tAdd:not([disabled])').count():
            await pg.click('#tAdd'); await pg.wait_for_timeout(800)
        else:
            await pg.click('#tApprove'); await pg.wait_for_timeout(4000)
            print('after allow:', await pg.inner_text('#tApprove'), '|', await pg.inner_text('#tAdd'))
            await pg.click('#tAdd'); await pg.wait_for_timeout(800)
        print('confirm asked before adding more:', dialogs)
        # Fighter Rewards: deploy, then status not started, allow, add, running
        await pg.click('#fxDeploy'); await pg.wait_for_timeout(5000)
        t = await pg.inner_text('#fightersBox'); print('fighter rewards:', [l for l in t.split('\n') if l.startswith('Not') or l.startswith('Running')])
        await pg.click('#fxApprove'); await pg.wait_for_timeout(4000)
        print('after allow:', await pg.inner_text('#fxApprove'), '|', await pg.inner_text('#fxAdd'))
        await pg.click('#fxAdd'); await pg.wait_for_timeout(4500)
        t = await pg.inner_text('#fightersBox'); print('after add:', [l for l in t.split('\n') if l.startswith('Running') or 'a day' in l][:2], '| button:', await pg.inner_text('#fxAdd'))
        print('errors:', errs)
        await b.close()

asyncio.run(main())
