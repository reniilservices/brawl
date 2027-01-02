# Single-token adds on the Pools page (local chain): "PLS only" and "BRAWL only" each create a locked position.
import asyncio, json, re, urllib.request
from playwright.async_api import async_playwright
st = json.load(open('/home/claude/deploytest/state.json')); ch = json.load(open('/home/claude/deploytest/chain.json')); a = st['addr']
PROVIDER_T = open('deploy-page-test.py').read().split('PROVIDER = """')[1].split('"""')[0]
WALLET = ch['launcher']
def rpc(m, p): return json.loads(urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8560', data=json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': m, 'params': p}).encode(), headers={'content-type': 'application/json'})).read())['result']
def call(to, data): return rpc('eth_call', [{'to': to, 'data': data}, 'latest'])
A = lambda x: x[2:].lower().rjust(64, '0')
def positions(): h = call(a['farm'], '0xf867d46b' + A(WALLET))[2:]; return [int(h[i:i+64], 16) for i in range(128, len(h), 64)]
pls = lambda: int(rpc('eth_getBalance', [WALLET, 'latest']), 16) / 1e18
tok = lambda: int(call(a['token'], '0x70a08231' + A(WALLET)), 16) / 1e18

cfg = open('../../js/config.js').read().replace("rpc: 'https://rpc.pulsechain.com'", "rpc: 'http://127.0.0.1:8560'").replace("rpcFallbacks: ['https://pulsechain-rpc.publicnode.com', 'https://rpc-pulsechain.g4mm4.io']", "rpcFallbacks: []")
cfg = re.sub(r"brawlNft: \{ address: '[^']*', stakePool: '[^']*', token: '[^']*'", "brawlNft: { address: '%s', stakePool: '%s', token: '%s'" % (a['nft'], a['pool'], a['token']), cfg)
cfg = cfg.replace("router: '0x165C3410fC91EF562C50559f7d2289fEbed552d9', wpls: '0xa1077a294dde1b09bb078844df40758a5d0f9a27' }", "router: '%s', wpls: '%s' }" % (ch['router'], ch['weth']))
cfg = cfg.replace("wpls: '0xa1077a294dde1b09bb078844df40758a5d0f9a27',\n  minSalePLS", "wpls: '%s',\n  minSalePLS" % ch['weth'])
cfg = re.sub(r"pools: \{ pair: '[^']*', farm: '[^']*'", "pools: { pair: '%s', farm: '%s'" % (a['pair'], a['farm']), cfg)
cfg = re.sub(r"staking: \{ address: '[^']*'", "staking: { address: '%s'" % a['staking'], cfg)
cfg = cfg.replace("escrow: { address: '0x1E9919793373c2bAcEbB6c8F975738f89e2591db', chainId: 369, rpc: 'https://rpc.pulsechain.com' }", "escrow: { address: '%s', chainId: 369, rpc: 'http://127.0.0.1:8560' }" % a['escrow'])

async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); errs = []
        c = await b.new_context(viewport={'width': 430, 'height': 1200}); g = await c.new_page(); g.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await g.route('**/js/config.js', lambda r: r.fulfill(status=200, content_type='application/javascript', body=cfg))
        await g.route(lambda u: u.startswith('https://'), lambda r: r.abort())
        await g.add_init_script(PROVIDER_T % WALLET)
        await g.add_init_script("window.__t=[];new MutationObserver(()=>{const e=document.getElementById('toast');if(e&&e.textContent&&window.__t[window.__t.length-1]!==e.textContent)window.__t.push(e.textContent)}).observe(document,{subtree:true,childList:true,characterData:true})")
        save = {'v': 2, 'wallet': WALLET.lower(), 'fighters': {}, 'team': [], 'cup': {'week': 'x', 'collections': {}}, 'history': [], 'stats': {}, 'found': []}
        await g.add_init_script("if(!localStorage.getItem('brawl.save.v2')) localStorage.setItem('brawl.save.v2', %s)" % json.dumps(json.dumps(save)))
        await g.add_init_script("""(() => { let cut = !sessionStorage.getItem('cutDone'); const t = setInterval(() => { const e = window.ethereum; if (!e || e.__wrapped) return; const r = e.request.bind(e); e.request = async a => { if (cut && a.method === 'eth_sendTransaction' && String(a.params[0].data).startsWith('0xaebf3e41')) { cut = false; sessionStorage.setItem('cutDone', '1'); throw new Error('Wallet closed the request'); } return r(a); }; e.__wrapped = true; clearInterval(t); }, 20); })()""")
        await g.goto('http://127.0.0.1:8771/play.html#pools'); await g.wait_for_timeout(5000)
        p0, t0, n0 = pls(), tok(), len(positions()); print('before: PLS %.0f BRAWL %.0f positions %d' % (p0, t0, n0))
        await g.click('[data-act=lp-mode][data-k=brawl]'); await g.wait_for_timeout(500)
        await g.fill('[data-form=lp-zap] [name=amt]', '100000'); await g.click('[data-form=lp-zap] button'); await g.wait_for_timeout(15000)
        p1, t1, n1 = pls(), tok(), len(positions()); print('after interrupted add: PLS %+.0f BRAWL %+.0f new positions %d' % (p1 - p0, t1 - t0, n1 - n0))
        await g.reload(); await g.wait_for_timeout(5000)
        t = await g.inner_text('#app'); print('finish card shown after reload:', 'Finish adding to the pool' in t)
        print('card:', [l for l in t.split('\n') if 'locked for' in l and 'swap went through' in l][:1])
        await g.click('[data-act=zap-finish]'); await g.wait_for_timeout(10000)
        p2, t2, n2 = pls(), tok(), len(positions()); print('after finish: PLS %+.0f BRAWL %+.0f new positions %d | card gone:' % (p2 - p1, t2 - t1, n2 - n1), 'Finish adding to the pool' not in await g.inner_text('#app'))
        print('messages:', await g.evaluate('window.__t'))
        await g.screenshot(path='/home/claude/zap.png')
        print('errors:', errs); await b.close()
asyncio.run(main())
