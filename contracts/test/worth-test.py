# Richest board on the local chain: mint a Brawl Fighter to one wallet, list three wallets from a fake wallet list,
# check the board ranks them by PLS + $BRAWL + staked + pool + fighters, leaves project wallets out, and records the connect.
import asyncio, json, re, urllib.request
from playwright.async_api import async_playwright
st = json.load(open('/home/claude/deploytest/state.json')); ch = json.load(open('/home/claude/deploytest/chain.json')); a = st['addr']
PROVIDER_T = open('deploy-page-test.py').read().split('PROVIDER = """')[1].split('"""')[0]
SELLER = '0x0c95931d95694B3ef74071241827C09f25d40620'; LAUNCHER = ch['launcher']; TREAS = ch['treasury']
def rpc(m, p): return json.loads(urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8560', data=json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': m, 'params': p}).encode(), headers={'content-type': 'application/json'})).read())['result']
def call(to, data): return rpc('eth_call', [{'to': to, 'data': data}, 'latest'])
W = lambda x: hex(x)[2:].rjust(64, '0')
cost = call(a['nft'], '0xed1bd76c' + W(1))
rpc('eth_sendTransaction', [{'from': SELLER, 'to': a['nft'], 'value': cost, 'data': '0x1b2ef1ca' + W(1) + W(1), 'gas': hex(4_000_000)}])
print('minted:', int(call(a['nft'], '0x18160ddd'), 16))

cfg = open('../../js/config.js').read().replace("rpc: 'https://rpc.pulsechain.com'", "rpc: 'http://127.0.0.1:8560'").replace("rpcFallbacks: ['https://pulsechain-rpc.publicnode.com', 'https://rpc-pulsechain.g4mm4.io']", "rpcFallbacks: []")
cfg = re.sub(r"brawlNft: \{ address: '[^']*', stakePool: '[^']*', token: '[^']*'", "brawlNft: { address: '%s', stakePool: '%s', token: '%s'" % (a['nft'], a['pool'], a['token']), cfg)
cfg = re.sub(r"pools: \{ pair: '[^']*', farm: '[^']*'", "pools: { pair: '%s', farm: '%s'" % (a['pair'], a['farm']), cfg)
cfg = re.sub(r"staking: \{ address: '[^']*'", "staking: { address: '%s'" % a['staking'], cfg)
cfg = re.sub(r"rewards: '0x[0-9a-fA-F]{40}'", "rewards: ''", cfg)
cfg = cfg.replace("wallets: { treasury: '0x9b7aeF02a01CabA9Db46E4a831196618b7C6B9d0' }", "wallets: { treasury: '%s' }" % TREAS)
LIST = [{'wallet': w.lower(), 'name': n, 'signed': s, 'last_at': None} for w, n, s in [(SELLER, 'Seller', True), (LAUNCHER, None, False), (TREAS, None, False), (a['pair'], None, False), ('0x' + '12' * 20, None, False)]]

async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); errs = []; seen = []
        c = await b.new_context(viewport={'width': 420, 'height': 900}); g = await c.new_page(); g.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await g.add_init_script('window.__allowVisit = true')
        async def supa(r):
            u = r.request.url
            if 'rpc/worth_wallets' in u: return await r.fulfill(status=200, content_type='application/json', body=json.dumps(LIST))
            if 'rpc/wallet_seen' in u: seen.append(json.loads(r.request.post_data)['w']); return await r.fulfill(status=204, body='')
            await r.abort()
        await g.route('**/js/config.js', lambda r: r.fulfill(status=200, content_type='application/javascript', body=cfg))
        await g.route(lambda u: u.startswith('https://'), supa)
        await g.add_init_script(PROVIDER_T % SELLER)
        save = {'v': 2, 'wallet': SELLER.lower(), 'fighters': {}, 'team': [], 'cup': {'week': 'x', 'collections': {}}, 'history': [], 'stats': {}, 'found': []}
        await g.add_init_script("if(!localStorage.getItem('brawl.save.v2')) localStorage.setItem('brawl.save.v2', %s)" % json.dumps(json.dumps(save)))
        await g.goto('http://127.0.0.1:8771/play.html#ranks'); await g.wait_for_timeout(12000)
        t = await g.inner_text('#app')
        rows = [l for l in t.split('\n') if re.search(r'PLS|BRAWL|Fighter', l)]
        print('board lines:'); [print('  ', l) for l in rows[:14]]
        print('treasury left out:', TREAS[2:8].lower() not in t.lower(), '| pair left out:', a['pair'][2:6].lower() not in t.lower())
        print('connect recorded:', seen)
        await g.click('[data-act=board-mode][data-k=fights]'); await g.wait_for_timeout(800)
        print('fights tab shows:', 'Fighters: players ranked by fight wins' in await g.inner_text('#app'))
        await g.click('[data-act=board-mode][data-k=worth]'); await g.wait_for_timeout(500)
        await g.screenshot(path='/home/claude/worth.png', full_page=True)
        print('errors:', errs); await b.close()
asyncio.run(main())
