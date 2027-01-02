# Guest mode: no wallet, pick Brawl Fighters, fight, see the call to action; the #fighter-N page; the Brawl Fighters screen.
import asyncio, json
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 420, 'height': 900}); errs = []; picks = []
        pg.on('pageerror', lambda e: errs.append(str(e)[:300]))
        async def sb(r):
            u = r.request.url
            if 'bf_guest_pick' in u: picks.append(r.request.post_data); return await r.fulfill(status=200, content_type='application/json', body='true')
            if 'bf_fighters' in u: return await r.fulfill(status=200, content_type='application/json', body=json.dumps([{'id': 7, 'plays': 3, 'wins': 2, 'losses': 1, 'guest_picks': 41, 'used': 0, 'used_at': None}]))
            return await r.abort()
        await pg.route(lambda u: u.startswith('https://'), sb)
        await pg.add_init_script("window.__allowVisit = true")
        await pg.goto('http://127.0.0.1:8771/play.html'); await pg.wait_for_timeout(1500)
        home = await pg.inner_text('#app')
        print('home has guest card:', 'Play now as a guest' in home, '| practice open:', 'no wallet needed' in home)
        await pg.click('[data-act=guest]'); await pg.wait_for_timeout(1500)
        t = await pg.inner_text('#app')
        n = await pg.locator('[data-act=vs-pick]').count()
        print('guest practice:', 'Guest · no wallet' in t, '| fighters listed:', await pg.locator('.list [data-act=vs-pick]').count(), '| picked for you:', t.count('Tap to remove'))
        await pg.screenshot(path='/home/claude/guest-practice.png')
        print('fight button:', await pg.inner_text('[data-act=quick]'))
        await pg.click('[data-act=quick]'); await pg.wait_for_timeout(1000)
        for _ in range(60):
            if await pg.locator('text=Ready for real fights?').count(): break
            sk = pg.locator('[data-act=skip]')
            if await sk.count(): await pg.evaluate("document.querySelector('[data-act=skip]')?.click()")
            await pg.wait_for_timeout(1000)
        r = await pg.inner_text('#app')
        print('result:', 'VICTORY' in r and 'victory' or 'DEFEAT' in r and 'defeat' or '??', '| CTA shown:', 'Ready for real fights?' in r)
        print('guest picks sent:', picks)
        await pg.screenshot(path='/home/claude/guest-result.png')
        # reload keeps the guest roster
        await pg.reload(); await pg.wait_for_timeout(1500)
        print('after reload, keep playing card:', 'Keep playing as a guest' in await pg.inner_text('#app'))
        # add by number, shuffle
        await pg.click('[data-act=guest]'); await pg.wait_for_timeout(800)
        await pg.fill('[data-form=guest-add] input', '7'); await pg.click('[data-form=guest-add] button'); await pg.wait_for_timeout(1200)
        print('added #7:', 'Brawl #7' in await pg.inner_text('#app'))
        # fighter page deep link
        await pg.goto('http://127.0.0.1:8771/play.html#fighter-7'); await pg.wait_for_timeout(2000)
        f = await pg.inner_text('#app')
        print('fighter page:', 'Brawl Fighter #7' in f, '| record:', '2 wins · 1 losses' in f, '| guest picks:', '41 times' in f, '| power 264:', '264' in f, '| Mage:', 'Mage' in f)
        await pg.screenshot(path='/home/claude/fighter-page.png', full_page=True)
        await pg.click('[data-act=guest-with]'); await pg.wait_for_timeout(1500)
        t = await pg.inner_text('#app'); print('fight with #7 -> practice, picked:', 'Guest · no wallet' in t and 'Picked' in t)
        # Brawl Fighters screen
        await pg.click('[data-act=go][data-v=home]') if await pg.locator('[data-act=go][data-v=home]').count() else None
        await pg.evaluate("document.querySelector('[data-act=go][data-v=brawlnft]')?.click()"); await pg.wait_for_timeout(1200)
        t = await pg.inner_text('#app'); print('perks:', 'Stamina' in t and 'Fighter Rewards' in t and 'Live metadata' in t)
        print('errors:', errs)
        await b.close()
asyncio.run(main())
