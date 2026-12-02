"""Back into a match after a refresh or a closed tab, through the Cloudflare server under wrangler dev; and the back
office's usage numbers.

A real browser plays a server-run quick match alone (31 bots):
  · mid-match the page goes quiet (another app, a background tab) and the room drops it: it comes straight back in
  · mid-match the page is refreshed: the game goes straight back into the same match with the same hero under the
    player's own name, the world as it was (chests opened before stay open, items picked up stay gone), snapshots
    flow and input moves the hero
  · the tab is closed and the room waits with nobody in it (17 s, past the 15 s an empty room used to last): a new tab shows "กลับเข้าแมตช์"
    in the menu, the button brings the player back in
  · "ไม่กลับ" forgets the match; a ticket for a room that no longer exists ends with a message, not a new search
  · /mp/admin/state reports 48 hours with this hour's players and requests, and today's quota with a pace;
    admin.html draws the meters and the two hourly charts
Run: WRANGLER=/path/to/wrangler python3 src/tests/smoke-arena-rejoin.py
"""
from pathlib import Path
import importlib.util
import json
import shutil
import tempfile
import time
import urllib.request

from playwright.sync_api import sync_playwright

spec = importlib.util.spec_from_file_location('cloud', Path(__file__).with_name('smoke-arena-cloud.py'))
cloud = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cloud)
PW = 'test-admin-pass'

WORLD = """()=>{const me=ME();const missing=WD.items.filter(i=>!items.some(x=>x.id===i.id)).map(i=>i.id);
  return {id:myId,name:me&&me.name,ctrl:me&&me.ctrl,x:me&&me.x,open:boxes.filter(b=>b.open).map(b=>b.id),missing,items:items.length,
    lastN:net.lastN,mode:net.mode,code:net.code,state,ticket:JSON.parse(localStorage.getItem('ar_rejoin')||'null')}}"""


def admin_state(base):
    req = urllib.request.Request(base + '/mp/admin/state', headers={'Authorization': 'Bearer ' + PW})
    with cloud.OPENER.open(req, timeout=10) as r:
        return json.load(r)


def main():
    report, errors = {}, []
    state = Path(tempfile.mkdtemp(prefix='arena-rejoin-'))
    srv = cloud.Server(state, ['--var', 'ADMIN_PASSWORD:' + PW])
    report['serverStart'] = srv.start()
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path=shutil.which('chromium') or None,
                                                 args=['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
            context = browser.new_context(viewport={'width': 1100, 'height': 700})
            context.route('**/favicon.ico', lambda route: route.fulfill(status=204))

            def open_page():
                page = context.new_page()
                page.set_default_timeout(180000)
                page.on('pageerror', lambda e: errors.append(str(e)))
                page.add_init_script(cloud.INIT % json.dumps('Alpha'))
                page.goto(srv.base + '/', wait_until='domcontentloaded', timeout=180000)
                return page

            def ready(page):
                page.wait_for_function('window.MoonfallLoading&&(MoonfallLoading.isReady()||MoonfallLoading.snapshot().failed)', polling=200)
                assert page.evaluate('MoonfallLoading.isReady()'), page.evaluate('MoonfallLoading.snapshot()')
                page.wait_for_function('CfT.base===location.origin', polling=100)

            class HeroOut(Exception):
                """the player's hero fell (an idle hero, or the bot playing it while away, against 31 bots): try a new match"""

            def out(page):
                try:
                    return page.evaluate("!!(ME()&&ME().dead)||$('menuMsg').textContent.includes('ถูกโค่น')||(state==='menu'&&!localStorage.getItem('ar_rejoin'))")
                except Exception:
                    return False

            def in_match(page, hero):
                try:
                    page.wait_for_function(f"state==='play'&&WD&&ME()&&myId==={hero}&&net.lastN>10", polling=200, timeout=120000)
                except Exception:
                    info = page.evaluate("({state,mode:net.mode,rj:net.rj,msg:$('menuMsg').textContent,last:CfT.last,myId})")
                    raise (HeroOut if out(page) else AssertionError)(info)

            def moves(page):
                # walk one way, then the other if a wall is in the way
                p0 = page.evaluate('[ME().tx,ME().ty]')
                for mx, my in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    page.evaluate(f"window.localInput=()=>({{mx:{mx},my:{my},atk:false,am:false,blk:false}})")
                    try:
                        page.wait_for_function(f'Math.hypot(ME().tx-{p0[0]},ME().ty-{p0[1]})>120', polling=200, timeout=8000)
                        break
                    except Exception:
                        pass
                page.evaluate("window.localInput=()=>({mx:0,my:0,atk:false,am:false,blk:false})")
                p1 = page.evaluate('[ME().tx,ME().ty]')
                d = round(((p1[0] - p0[0]) ** 2 + (p1[1] - p0[1]) ** 2) ** .5)
                if d <= 100 and out(page):
                    raise HeroOut('fell while walking')
                assert d > 100, (d, page.evaluate("({dead:ME().dead,drop:__game.drop.st,lastN:net.lastN,stun:ME().stunT,mode:net.mode,up:CfT.up})"))
                return d

            def scenario(page):
                page.evaluate("localStorage.removeItem('ar_rejoin')")
                page.evaluate("$('qmBtn').click()")
                page.wait_for_function("net.mode==='client'&&net.qm&&net.srvRoom", polling=100)
                page.wait_for_function("state==='play'&&WD&&ME()&&net.lastN>10", polling=200, timeout=120000)
                page.evaluate('__game.skipDrop()')
                page.wait_for_timeout(6000)   # a little play first
                w0 = page.evaluate(WORLD)
                t = w0['ticket']
                if not t and out(page):
                    raise HeroOut('fell in the first seconds')
                assert t and t['c'] == w0['code'] and t['s'] == 1 and t['q'] == 1 and len(t['i']) == 12, t
                assert w0['name'] == 'Alpha', w0['name']
                report['before'] = {k: (len(v) if isinstance(v, list) else v) for k, v in w0.items() if k in ('id', 'open', 'missing', 'items')}

                # --- refresh in the middle of the match: straight back in ---
                t0 = time.time()
                page.reload(wait_until='domcontentloaded')
                ready(page)
                in_match(page, w0['id'])
                report['reloadBackIn'] = round(time.time() - t0, 1)
                w1 = page.evaluate(WORLD)
                assert w1['code'] == w0['code'] and w1['name'] == 'Alpha', (w1['code'], w1['name'])
                assert set(w0['open']) <= set(w1['open']), ('chests', set(w0['open']) - set(w1['open']))
                assert set(w0['missing']) <= set(w1['missing']), ('items back', set(w0['missing']) - set(w1['missing']))
                assert w1['ticket']['i'] == t['i'] and w1['ticket']['t0'] == t['t0'], w1['ticket']
                report['reloadMoved'] = moves(page)

                # --- the page goes quiet (a phone switched to another app, a tab in the background): the room drops it after 9 s
                #     of silence (4001 with no 'kick' message); it comes straight back into the same hero, the ticket kept ---
                t1 = time.time()
                page.evaluate("CfT.ws.send=()=>{}")
                page.wait_for_function("CfT.last===4001", polling=200, timeout=90000)
                in_match(page, w0['id'])
                report['quietBackIn'] = round(time.time() - t1, 1)
                wq = page.evaluate(WORLD)
                assert wq['ticket'] and wq['ticket']['i'] == t['i'] and wq['name'] == 'Alpha', wq['ticket']
                assert page.evaluate("ArenaRejoin.auto.length") >= 1
                report['quietMoved'] = moves(page)

                # --- the tab closes; the room waits with nobody in it; a new tab offers the match ---
                page.close()
                time.sleep(17)   # past the 15 s an empty room used to last
                page = open_page()
                ready(page)
                try:
                    page.wait_for_function("$('rejoinBar')&&$('rejoinBar').style.display==='flex'", polling=200, timeout=30000)
                except Exception:
                    raise HeroOut('no ticket after the tab closed')
                assert page.evaluate("state==='menu'")
                page.evaluate("$('rejoinGo').click()")
                in_match(page, w0['id'])
                report['newTabMoved'] = moves(page)
                assert page.evaluate("ME().name") == 'Alpha'
                return page, t

            for attempt in range(4):
                page = open_page()
                ready(page)
                try:
                    page, t = scenario(page)
                    break
                except HeroOut as e:
                    report.setdefault('retries', []).append(str(e)[:120])
                    try:
                        page.close()
                    except Exception:
                        pass
            else:
                raise AssertionError('the hero fell in every try: ' + json.dumps(report.get('retries')))

            # --- the back office: this hour's players and requests, today's quota ---
            time.sleep(62)   # rooms report their usage at least once a minute
            a = admin_state(srv.base)
            hrs, q = a['hours'], a['quota']
            assert len(hrs) == 48 and hrs[-1]['h'] == time.strftime('%Y-%m-%dT%H', time.gmtime()), (len(hrs), hrs[-1])
            # this test may straddle the top of an hour: the last two hours together
            now_h = {k: (max if k == 'on' else sum)(h[k] for h in hrs[-2:]) for k in ('on', 'j', 'm', 'rq', 'wm', 'req', 'gs')}
            assert now_h['on'] >= 1 and now_h['j'] >= 1 and now_h['m'] >= 1 and now_h['req'] > 20 and now_h['wm'] > 100 and now_h['gs'] > 5, now_h
            assert q['req'] >= now_h['req'] and q['lim'] == {'rq': 100000, 'gs': 13000} and q['reset'] > a['now'], q
            report['hour'] = {k: now_h[k] for k in ('on', 'j', 'm', 'rq', 'wm', 'req', 'gs')}
            report['quota'] = {'req': q['req'], 'gs': q['gs'], 'pace': q['pace']}
            ad = context.new_page()
            ad.on('pageerror', lambda e: errors.append('admin: ' + str(e)))
            ad.goto(srv.base + '/admin.html')
            ad.fill('#pw', PW)
            ad.click('#loginBtn')
            ad.wait_for_function("document.querySelectorAll('#cOnline svg .hit').length===48&&document.querySelectorAll('#cReq svg .bar').length===48", polling=200, timeout=20000)
            assert ad.evaluate("$('mReq').textContent.includes('/ 100,000')&&$('mGs').textContent.includes('13,000')")
            ad.locator('#cOnline .hit').last.hover()
            ad.wait_for_function("$('tip').style.display==='block'&&$('tip').textContent.includes('คน')", polling=100, timeout=5000)
            ad.click('#hTableBtn')
            assert ad.evaluate("$('hRows').children.length") == 48
            ad.close()

            # --- "ไม่กลับ" forgets the match (a fresh copy of the ticket: by now the idle hero may have fallen) ---
            page.close()
            page = open_page()
            ready(page)
            page.evaluate("()=>{const t=%s;t.t=Date.now();localStorage.setItem('ar_rejoin',JSON.stringify(t));showMenu()}" % json.dumps(t))
            page.wait_for_function("$('rejoinBar')&&$('rejoinBar').style.display==='flex'", polling=200, timeout=30000)
            page.evaluate("$('rejoinNo').click()")
            assert page.evaluate("!localStorage.getItem('ar_rejoin')&&$('rejoinBar').style.display==='none'")

            # --- a ticket for a room that is gone: a message, and no new search ---
            page.evaluate("""()=>{const t=%s;t.c='ZZZZZ';t.t=Date.now();localStorage.setItem('ar_rejoin',JSON.stringify(t))}""" % json.dumps(t))
            page.evaluate("showMenu()")
            page.wait_for_function("$('rejoinBar').style.display==='flex'", polling=200)
            page.evaluate("$('rejoinGo').click()")
            page.wait_for_function("$('menuMsg').textContent.includes('กลับเข้าแมตช์ไม่ได้')", polling=200, timeout=30000)
            assert page.evaluate("state==='menu'&&net.mode==='solo'&&!localStorage.getItem('ar_rejoin')"), page.evaluate("[state,net.mode]")
            assert not errors, errors
            browser.close()
    finally:
        srv.stop()
    logs = ''.join(f.read_text(errors='replace') for f in sorted(state.glob('wrangler-*.log')))
    report['serverErrors'] = [line for line in logs.splitlines() if 'room game' in line or 'Uncaught' in line][:5]
    assert not report['serverErrors'], report['serverErrors']
    print(json.dumps(report, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main()
