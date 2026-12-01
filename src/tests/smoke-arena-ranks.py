"""Guest accounts and the leaderboard through the Cloudflare server (src/server/arena-server.js) under wrangler dev.

A real browser loads the game from the Worker's own origin:
  · the menu's "อันดับ" tool opens the leaderboard; with no matches yet it is empty and says how to get on it
  · the game makes its guest account (ar_acct) and plays one quick match on the server to the end (about 10 minutes)
  · the end screen shows the points the match gave and the weekly rank (the server's _r message)
  · the leaderboard then lists the player (marked as you) with their numbers and the match in their history;
    /mp/rank without the token, or with a wrong one, shows the public table only
Run: WRANGLER=/path/to/wrangler python3 src/tests/smoke-arena-ranks.py   (default: wrangler on PATH, else npx wrangler@4)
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


def admin(base, path):
    req = urllib.request.Request(base + '/mp/admin/' + path, headers={'Authorization': 'Bearer ' + PW})
    with cloud.OPENER.open(req, timeout=10) as r:
        return json.load(r)


def rank(base, auth=None):
    req = urllib.request.Request(base + '/mp/rank', headers={'Authorization': 'Bearer ' + auth} if auth else {})
    with cloud.OPENER.open(req, timeout=10) as r:
        return json.load(r)


def main():
    report, errors = {}, []
    state = Path(tempfile.mkdtemp(prefix='arena-ranks-'))
    srv = cloud.Server(state, ['--var', 'ADMIN_PASSWORD:' + PW])
    report['serverStart'] = srv.start()
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path=shutil.which('chromium') or None,
                                                 args=['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
            context = browser.new_context(viewport={'width': 1100, 'height': 700})
            page = context.new_page()
            page.set_default_timeout(180000)
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.route('**/favicon.ico', lambda route: route.fulfill(status=204))
            page.add_init_script(cloud.INIT % json.dumps('Alpha'))
            page.goto(srv.base + '/', wait_until='domcontentloaded', timeout=180000)
            page.wait_for_function('window.MoonfallLoading&&(MoonfallLoading.isReady()||MoonfallLoading.snapshot().failed)', polling=200)
            assert page.evaluate('MoonfallLoading.isReady()'), page.evaluate('MoonfallLoading.snapshot()')
            page.wait_for_function('CfT.base===location.origin', polling=100)

            # --- the menu tool and the empty board ---
            assert page.evaluate("!!document.querySelector('.arena-menu-utilities #rankBtn')"), 'rank tool in the menu'
            page.evaluate("$('rankBtn').click()")
            page.wait_for_function("!$('rank').classList.contains('hidden')&&$('rankMe').textContent.includes('ยังไม่มีแมตช์ของคุณ')", polling=100)
            acct = page.evaluate("JSON.parse(localStorage.getItem('ar_acct'))")
            assert len(acct['id']) == 16 and len(acct['tok']) == 32, acct
            empty = rank(srv.base)
            assert empty['top'] == [] and empty['all'] == [] and empty['players'] == 0, empty
            page.evaluate("$('rankBack').click()")
            assert page.evaluate("!$('menu').classList.contains('hidden')&&$('rank').classList.contains('hidden')")

            # --- one quick match on the server, played to the end ---
            page.evaluate("$('qmBtn').click()")
            page.wait_for_function("net.mode==='client'&&net.qm&&net.srvRoom", polling=100)
            page.wait_for_function("state==='play'&&WD&&ME()", polling=200, timeout=120000)
            page.evaluate('__game.skipDrop()')
            t0 = time.time()
            page.wait_for_function("$('endRank')&&$('endRank').textContent.includes('คะแนน')", polling=500, timeout=20 * 60000)
            report['matchSeconds'] = round(time.time() - t0)
            report['endRank'] = page.evaluate("$('endRank').textContent")
            assert page.evaluate("!$('end').classList.contains('hidden')"), 'end screen shown'

            # --- the board now has the player ---
            me = acct['id'] + '.' + acct['tok']
            board = rank(srv.base, me)
            assert board['players'] == 1 and len(board['top']) == 1 and board['top'][0]['name'] == 'Alpha' and board['top'][0]['you'] == 1, board
            assert board['me']['matches'] == 1 and len(board['recent']) == 1 and board['recent'][0]['total'] >= 2, board
            pts = board['me']['pts']
            assert f'+{pts:,} คะแนน' in report['endRank'] and '#1' in report['endRank'], (pts, report['endRank'])
            assert 'me' not in rank(srv.base) and 'me' not in rank(srv.base, acct['id'] + '.' + 'z' * 32)
            assert acct['tok'] not in json.dumps(board) and acct['id'] not in json.dumps(board), 'account stays private'
            report['me'] = {k: board['me'][k] for k in ('pts', 'wins', 'kills', 'best')}

            # --- the same match in the weapon numbers (every hero once, this player as the one human); its crates reached the player ---
            w = admin(srv.base, 'weapons?days=7')
            heroes = sum(r['n'] for r in w['rows'])
            assert w['matches'] == 1 and heroes == 32 and sum(r['n'] for r in w['rows'] if r['h'] == 1) == 1, w
            assert all(r['name'] for r in w['rows']), w['rows']
            report['weapons'] = {'rows': len(w['rows']), 'killsWith': sum(r['kw'] for r in w['rows'])}
            crates = page.evaluate("SUP.list.filter(Boolean).map(c=>[c.i,c.open])")
            assert len(crates) >= 1, crates
            report['crates'] = crates
            ad = context.new_page()
            ad.goto(srv.base + '/admin.html')
            ad.fill('#pw', PW)
            ad.click('#loginBtn')
            ad.wait_for_function("$('wRows').children.length>0&&$('wInfo').textContent.includes('1 แมตช์')", polling=200, timeout=20000)
            ad.select_option('#wWho', '0')
            assert ad.evaluate("$('wRows').children.length") >= 2
            ad.close()

            page.evaluate("showMenu();$('rankBtn').click()")
            page.wait_for_function("$('rankList').querySelector('.rk-row.you')&&$('rankMe').textContent.includes('แมตช์ล่าสุด')", polling=100)
            page.evaluate("document.querySelector('#rank [data-tab=all]').click()")
            assert page.evaluate("$('rankList').querySelector('.rk-row.you .rk-name').textContent.includes('Alpha')")
            assert not errors, errors
            browser.close()
    finally:
        srv.stop()
    print(json.dumps(report, ensure_ascii=False))


if __name__ == '__main__':
    main()
