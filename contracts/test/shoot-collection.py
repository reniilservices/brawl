# Screenshots brand/collection/*.html to PNG (logo 512x512, banners 1500x500 and 1400x350).
import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        for name, w, h in [('logo', 512, 512), ('banner-1500x500', 1500, 500), ('banner-1400x350', 1400, 350)]:
            p = await b.new_page(viewport={'width': w, 'height': h})
            await p.goto(f'http://127.0.0.1:8771/brand/collection/{name}.html'); await p.wait_for_timeout(800)
            await p.screenshot(path=f'/home/claude/brawl-repo/brand/collection/brawl-fighters-{name}.png', clip={'x': 0, 'y': 0, 'width': w, 'height': h})
        await b.close()
asyncio.run(main())
