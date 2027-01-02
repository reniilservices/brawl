# Screenshots brand/kit/*.html to PNG (run from the repo root after node tools/build-brand-kit.mjs).
import asyncio, os
from playwright.async_api import async_playwright
KIT = os.path.abspath('brand/kit')
PAGES = {'fighters-logo': (512, 512), 'fighters-banner-1500x500': (1500, 500), 'fighters-banner-1400x350': (1400, 350), 'token-banner-1500x500': (1500, 500), 'share-1200': (1200, 1200), 'og-1200x630': (1200, 630)}
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        for name, (w, h) in PAGES.items():
            p = await b.new_page(viewport={'width': w, 'height': h})
            await p.goto(f'file://{KIT}/{name}.html'); await p.wait_for_timeout(600)
            await p.screenshot(path=f'{KIT}/{name}.png', clip={'x': 0, 'y': 0, 'width': w, 'height': h}); await p.close()
        await b.close()
asyncio.run(main())
