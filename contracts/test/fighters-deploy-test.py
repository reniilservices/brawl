# Deploy page section 6 (Fighter Rewards + live metadata) on the local chain, then the game's claim screen.
import asyncio, json, re, subprocess
from playwright.async_api import async_playwright
st = json.load(open('/home/claude/deploytest/state.json')); ch = json.load(open('/home/claude/deploytest/chain.json')); a = st['addr']
PROVIDER_T = open('deploy-page-test.py').read().split('PROVIDER = """')[1].split('"""')[0]
PLAYER = '0x0c95931d95694B3ef74071241827C09f25d40620'   # key 105
def rpc(m, p):
    import urllib.request
    r = urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8560', data=json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': m, 'params': p}).encode(), headers={'content-type': 'application/json'}))
    return json.loads(r.read())['result']
def call(to, data): return rpc('eth_call', [{'to': to, 'data': data}, 'latest'])
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1100, 'height': 1000}); pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)[:300]))
        await pg.route(lambda u: u.startswith('https://'), lambda r: r.abort())
        await pg.add_init_script(PROVIDER_T % ch['launcher'])
        await pg.add_init_script("if(!localStorage.getItem('brawl.deploy.v1')) localStorage.setItem('brawl.deploy.v1', %s)" % json.dumps(json.dumps(st)))
        await pg.goto('http://127.0.0.1:8771/deploy.html'); await pg.wait_for_timeout(1500)
        w = pg.locator('[data-w]').first
        if await w.count(): await w.click(); await pg.wait_for_timeout(2500)
        t = await pg.inner_text('#fightersBox'); print('launcher sees:', ' | '.join(t.split('\n')[:4]))
        await pg.click('#fxDeploy'); await pg.wait_for_timeout(5000)
        t = await pg.inner_text('#fightersBox'); m = re.search(r'0x[0-9a-fA-F]{40}', t.split('Put this address')[1]) if 'Put this address' in t else None
        FR = m.group(0) if m else None; print('deployed Fighter Rewards:', FR)
        if await pg.locator('#fxMeta').count(): await pg.click('#fxMeta'); await pg.wait_for_timeout(4000)
        t = await pg.inner_text('#fightersBox'); print('metadata on:', 'Live metadata is on' in t)
        # switch to the treasury wallet
        await pg.evaluate("window.__setAcct('%s')" % ch['treasury']); await pg.wait_for_timeout(3000)
        t = await pg.inner_text('#fightersBox'); print('treasury sees top-up:', 'Top up' in t, '| not owner msg:', 'Connect the NFT owner' in t or 'Live metadata is on' in t)
        await pg.fill('#fxAmt', '3690000'); await pg.fill('#fxDays', '30')
        await pg.click('#fxApprove'); await pg.wait_for_timeout(4000)
        await pg.click('#fxAdd'); await pg.wait_for_timeout(4000)
        t = await pg.inner_text('#fightersBox'); print('after top-up:', ' | '.join(l for l in t.split('\n') if 'earns' in l or 'Added' in l or 'a day' in l))
        msg = await pg.inner_text('#stepMsg') if await pg.locator('#stepMsg').count() else ''
        print('deploy page errors:', msg.strip() or 'none', errs)
        # a player mints 2 fighters (rehearsal prices), a day passes
        cost = call(a['nft'], '0xed1bd76c' + hex(2)[2:].rjust(64, '0'))
        h = rpc('eth_sendTransaction', [{'from': PLAYER, 'to': a['nft'], 'value': cost, 'data': '0x1b2ef1ca' + hex(2)[2:].rjust(64, '0') + hex(1)[2:].rjust(64, '0'), 'gas': hex(3_000_000)}])
        minted = int(call(a['nft'], '0x18160ddd'), 16); owner = call(a['nft'], '0x6352211e' + hex(minted)[2:].rjust(64, '0'))
        print('minted:', minted, '| last owner is player:', owner[-40:].lower() == PLAYER[2:].lower())
        rpc('evm_increaseTime', [86400]); rpc('evm_mine', [])
        # the game: wallet with those fighters, Fighter Rewards address set
        ids = [minted - 1, minted]
        cfg = open('../../js/config.js').read().replace('https://rpc.pulsechain.com', 'http://127.0.0.1:8560')
        cfg = re.sub(r"brawlNft: \{ address: '[^']*', stakePool: '[^']*', token: '[^']*'", "brawlNft: { address: '%s', stakePool: '%s', token: '%s'" % (a['nft'], a['pool'], a['token']), cfg)
        cfg = cfg.replace("rewards: '',", "rewards: '%s'," % FR)
        g = await ctx.new_page(); g.on('pageerror', lambda e: errs.append(str(e)[:300]))
        await g.route('**/js/config.js', lambda r: r.fulfill(status=200, content_type='application/javascript', body=cfg))
        await g.route(lambda u: u.startswith('https://'), lambda r: r.fulfill(status=200, content_type='application/json', body='[]') if 'bf_fighters' in r.request.url else r.abort())
        save = {'v': 2, 'wallet': PLAYER.lower(), 'fighters': {}, 'team': [], 'cup': {'week': 'x', 'collections': {}}, 'history': [], 'stats': {}}
        await g.evaluate("localStorage.setItem('__acct', '%s')" % PLAYER) if False else None
        await g.add_init_script("localStorage.setItem('__acct', '%s')" % PLAYER); await g.add_init_script(PROVIDER_T % PLAYER)
        await g.goto('http://127.0.0.1:8771/play.html'); await g.wait_for_timeout(500)
        # register the two minted Brawl Fighters the way the game would
        await g.evaluate("""async ([nft, ids, wallet]) => { const m = await import('/js/stats.js'); const S = JSON.parse(localStorage.getItem('brawl.save.v2') || '{}'); S.v = 2; S.cup = S.cup || { week: 'x', collections: {} }; S.wallet = wallet; S.fighters = S.fighters || {};
          for (const id of ids) { const f = await m.makeFighter({ contract: nft, tokenId: id, meta: { name: 'Brawl #' + id } }); S.fighters[f.key] = f; } delete S.guestIds; localStorage.setItem('brawl.save.v2', JSON.stringify(S)); }""", [a['nft'].lower(), ids, PLAYER.lower()])
        await g.reload(); await g.wait_for_timeout(1500)
        await g.evaluate("document.querySelector('[data-act=go][data-v=brawlnft]')?.click()"); await g.wait_for_timeout(4000)
        await g.evaluate("document.querySelector('[data-act=go][data-v=brawlnft]')?.click()"); await g.wait_for_timeout(2500)
        print('saved fighters:', await g.evaluate("Object.keys(JSON.parse(localStorage.getItem('brawl.save.v2')).fighters)"), await g.evaluate("JSON.parse(localStorage.getItem('brawl.save.v2')).wallet"))
        t = await g.inner_text('#app'); yours = t.split('Yours')[1][:400] if 'Yours' in t else ''
        print('Yours:', ' | '.join(x for x in yours.split('\n') if x.strip())[:300])
        print('Fighter Rewards perk live:', 'Fighter Rewards' in t and 'Live' in t)
        before = int(call(a['token'], '0x70a08231' + PLAYER[2:].lower().rjust(64, '0')), 16)
        btn = g.locator('[data-act=bf-claim]')
        print('claim all button:', await btn.inner_text() if await btn.count() else 'missing')
        if await btn.count():
            await btn.click(); await g.wait_for_timeout(6000)
            after = int(call(a['token'], '0x70a08231' + PLAYER[2:].lower().rjust(64, '0')), 16)
            print('claimed $BRAWL:', (after - before) / 1e18)
        await g.screenshot(path='/home/claude/brawlnft-yours.png', full_page=False)
        print('errors:', errs)
        await b.close()
asyncio.run(main())
