"""The back office (admin.html + /mp/admin/*) on wrangler dev, with a player playing through the server:
  · the API refuses no password, a wrong one, and an address after 10 wrong tries; the page logs in with the right one
  · a player in a server quick-match lobby shows up live with their name; the day's numbers count the room and the join
  · an announcement reaches the player's screen; the message of the day reaches a freshly loaded game
  · switching quick match off gives the player the admin's message; the countdown setting reaches new server rooms
  · closing a room from the back office sends its player back to the menu
Run: WRANGLER=/path/to/wrangler python3 src/tests/smoke-arena-admin.py
"""
from pathlib import Path
import importlib.util
import json
import shutil
import tempfile
import urllib.error
import urllib.request

from playwright.sync_api import sync_playwright

spec = importlib.util.spec_from_file_location('cloud', Path(__file__).with_name('smoke-arena-cloud.py'))
cloud = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cloud)
PW = 'test-admin-pass'


def api(base, path, body=None, pw=PW, ip=None):
    req = urllib.request.Request(base + '/mp/admin/' + path, method='POST' if body is not None else 'GET',
                                 data=json.dumps(body).encode() if body is not None else None,
                                 headers={'Authorization': 'Bearer ' + pw, 'Content-Type': 'application/json',
                                          **({'CF-Connecting-IP': ip} if ip else {})})
    try:
        with cloud.OPENER.open(req, timeout=10) as r:
            return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b'{}')


def main():
    report = {}
    state = Path(tempfile.mkdtemp(prefix='arena-admin-'))
    srv = cloud.Server(state, ['--var', 'ADMIN_PASSWORD:' + PW])
    srv.start()
    try:
        assert api(srv.base, 'state', pw='')[0] == 401
        assert api(srv.base, 'state', pw='nope')[0] == 401
        assert api(srv.base, 'settings', {'wait': 10, 'motd': 'ยินดีต้อนรับสู่เซิร์ฟเวอร์ทดสอบ'})[0] == 200

        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path=shutil.which('chromium') or None,
                                                 args=['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
            errors = []
            ctx = browser.new_context(viewport={'width': 1100, 'height': 700})
            P = ctx.new_page()
            P.set_default_timeout(180000)
            P.on('pageerror', lambda e: errors.append(str(e)))
            P.add_init_script(cloud.INIT % json.dumps('Delta'))
            P.goto(srv.base + '/', wait_until='domcontentloaded')
            P.wait_for_function('window.MoonfallLoading&&MoonfallLoading.isReady()&&CfT.base!==null', polling=200)
            report['motd'] = P.evaluate("CfT.info&&CfT.info.motd")
            assert report['motd'] == 'ยินดีต้อนรับสู่เซิร์ฟเวอร์ทดสอบ', report['motd']

            # the back office page itself
            admin = ctx.new_page()
            admin.goto(srv.base + '/admin.html')
            admin.fill('#pw', 'nope'); admin.click('#loginBtn')
            admin.wait_for_function("document.getElementById('loginMsg').textContent.includes('ไม่ถูกต้อง')")
            admin.fill('#pw', PW); admin.click('#loginBtn')
            admin.wait_for_function("document.getElementById('app').style.display==='block'&&document.getElementById('wait').value==='10'")

            # a player in a server quick-match lobby appears with their name
            P.evaluate("$('qmBtn').click()")
            P.wait_for_function("net.mode==='client'&&net.srvRoom&&!net.jw&&net.lobby.length===1", polling=100)
            code = P.evaluate('net.code')
            qmLeft = P.evaluate('qmLeft()')
            assert qmLeft <= 11, qmLeft   # the 10 s countdown from the settings (+10 s for the join, capped by max)
            admin.wait_for_function(f"[...document.querySelectorAll('#rooms tr')].some(t=>t.textContent.includes('{code}')&&t.textContent.includes('Delta')&&t.textContent.includes('เซิร์ฟเวอร์'))", timeout=30000)
            st = api(srv.base, 'state')[1]
            room = next(r for r in st['rooms'] if r['c'] == code)
            assert room['kind'] == 'srv' and room['n'] == 1 and room['names'] == ['Delta'] and st['online'] == 1, room
            assert st['days'][0]['rooms'] >= 1 and st['days'][0]['joins'] >= 1, st['days']
            report['live'] = {'room': code, 'kind': room['kind'], 'names': room['names'], 'today': st['days'][0], 'countdown': qmLeft}

            # an announcement reaches the screen
            admin.fill('#annText', 'ทดสอบประกาศจากหลังบ้าน'); admin.click('#annBtn')
            admin.wait_for_function("document.getElementById('annMsg').textContent.includes('1 คน')")
            P.wait_for_function("(announce&&announce.txt.includes('ทดสอบประกาศ'))||$('lobbyMsg').textContent.includes('ทดสอบประกาศ')", polling=100)

            # the match starts after the short countdown, the back office sees it playing, then closes the room
            P.wait_for_function("state==='play'", polling=200, timeout=90000)
            admin.wait_for_function(f"[...document.querySelectorAll('#rooms tr')].some(t=>t.textContent.includes('{code}')&&t.textContent.includes('กำลังเล่น'))", timeout=30000)

            # live controls of the room (game manager part 4): a crate now, night now, ban the player, the ban holds, lift it
            P.wait_for_function("!['pick','fall','wait'].includes(DROP.st)", polling=200, timeout=60000)
            admin.click(f"#rooms button[data-ctl='{code}']")
            admin.wait_for_function("!document.getElementById('ctl').hidden&&document.getElementById('ctlPlayers').textContent.includes('Delta')", timeout=20000)
            admin.click("#ctl button[data-cmd=supply]")
            admin.wait_for_function("document.getElementById('ctlMsg').textContent.includes('ทิ้งกล่องเสบียงแล้ว')", timeout=20000)
            P.wait_for_function("SUP.list.filter(Boolean).length>=1", polling=200, timeout=20000)
            admin.click("#ctl button[data-cmd=night]")
            admin.wait_for_function("document.getElementById('ctlMsg').textContent.includes('ค่ำ')", timeout=20000)
            P.wait_for_function("DN_OFF>0", polling=200, timeout=20000)
            admin.once('dialog', lambda d: d.accept())
            admin.click("#ctlPlayers button[data-kick=ban]")
            admin.wait_for_function("document.getElementById('ctlMsg').textContent.includes('แบน 24')", timeout=20000)
            P.wait_for_function("net.mode==='solo'&&$('menuMsg').textContent.includes('แบน')", polling=100, timeout=20000)
            assert not P.evaluate("localStorage.getItem('ar_rejoin')"), 'a banned player has no match to come back to'
            admin.wait_for_function("document.getElementById('bans').textContent.includes('Delta')", timeout=20000)
            P.evaluate("menuMsg('')")
            P.evaluate("$('qmBtn').click()")
            P.wait_for_function("net.mode==='solo'&&$('menuMsg').textContent.includes('แบน')", polling=100, timeout=30000)
            admin.once('dialog', lambda d: d.accept())
            admin.click("#bans button[data-acct]")
            admin.wait_for_function("!document.getElementById('noBans').hidden", timeout=20000)
            report['control'] = {'crate': 1, 'night': 1, 'banned': 'Delta', 'heldOutOfQuickMatch': 1, 'lifted': 1}
            admin.wait_for_function(f"[...document.querySelectorAll('#rooms tr')].some(t=>t.textContent.includes('{code}'))", timeout=30000)
            admin.once('dialog', lambda d: d.accept())
            admin.click(f"#rooms button[data-c='{code}']")
            P.wait_for_function("net.mode==='solo'", polling=100, timeout=30000)
            admin.wait_for_function(f"!document.getElementById('rooms').textContent.includes('{code}')", timeout=30000)
            assert api(srv.base, 'state')[1]['days'][0]['matches'] >= 1
            report['closed'] = code
            P.evaluate("net.qmTok=(net.qmTok||0)+1;leaveNet();net.qm=false;state='menu';showMenu()")

            # quick match switched off
            admin.uncheck('#sQm'); admin.fill('#qmMsg', 'ปิดปรับปรุง 10 นาที'); admin.click('#saveBtn')
            admin.wait_for_function("document.getElementById('saveMsg').textContent.includes('บันทึกแล้ว')")
            P.wait_for_timeout(16000)   # the Worker keeps the settings 15 s
            P.evaluate("$('qmBtn').click()")
            P.wait_for_function("net.mode==='solo'&&$('menuMsg').textContent.includes('ปิดปรับปรุง')", polling=100, timeout=30000)
            report['qmOff'] = P.evaluate("$('menuMsg').textContent")
            browser.close()
            assert not errors, errors
        # last, because wrangler dev may give every request the same address
        codes = [api(srv.base, 'login', {}, pw='nope', ip='203.0.113.9')[0] for _ in range(11)]
        assert codes[-1] == 429 and api(srv.base, 'login', {}, ip='203.0.113.9')[0] == 429, codes
        report['auth'] = {'wrong': 401, 'after10': 429}
    finally:
        srv.stop()
        shutil.rmtree(state, ignore_errors=True)
    print(json.dumps(report, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main()
