"""The online world (src/arena-mmo.js, MMORPG part M1) through the Cloudflare server under wrangler dev.

Real browser contexts play in the world the server runs:
  · the menu's "โลกออนไลน์" dialog: no online character yet, then "เข้าโลกออนไลน์" takes the player into channel WRL01, where the
    server made a new level-1 character on their account (GET /mp/char tells the menu) and sends it back to their screen
  · a second player is sent to the same channel: both screens see both heroes; one player's walking reaches the other's screen;
    the status line names the channel, who is in it and the level of the land
  · a player who leaves is taken out of the world on the other screen; coming back brings the same character
  · the same account entering from a second tab: the first tab is told and leaves
  · a server restart: the characters stay on the accounts
  · the world channel is not in the public room list; the dialog in English has no Thai
Run: WRANGLER=/path/to/wrangler python3 src/tests/smoke-arena-mmo.py   (default: wrangler on PATH, else npx wrangler@4)
"""
from pathlib import Path
import json
import os
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))
SHOTS = Path(tempfile.mkdtemp(prefix='arena-mmo-'))


def free_port():
    s = socket.socket()
    s.bind(('127.0.0.1', 0))
    port = s.getsockname()[1]
    s.close()
    return port


def wrangler():
    found = os.environ.get('WRANGLER') or shutil.which('wrangler')
    return [found] if found else ['npx', '--yes', 'wrangler@4']


def get_json(url, headers=None):
    req = urllib.request.Request(url, headers=headers or {})
    with OPENER.open(req, timeout=5) as r:
        return json.load(r)


class Server:
    def __init__(self, state):
        self.port, self.state, self.proc, self.n = free_port(), state, None, 0
        self.base = f'http://127.0.0.1:{self.port}'

    def start(self):
        self.n += 1
        env = dict(os.environ, NO_PROXY='*', no_proxy='*', WRANGLER_SEND_METRICS='false')
        log = open(self.state / f'wrangler-{self.n}.log', 'w')
        self.proc = subprocess.Popen(wrangler() + ['dev', '--local', '--ip', '127.0.0.1', '--port', str(self.port),
                                                   '--inspector-port', str(free_port()), '--persist-to', str(self.state / 'do'),
                                                   '--show-interactive-dev-session=false'],
                                     cwd=ROOT, env=env, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
        t0, deadline = time.time(), time.time() + 150
        while time.time() < deadline:
            try:
                if get_json(self.base + '/mp/ping').get('arena'):
                    return round(time.time() - t0, 1)
            except Exception:
                time.sleep(.25)
        raise RuntimeError('wrangler dev did not start: ' + (self.state / f'wrangler-{self.n}.log').read_text()[-2000:])

    def stop(self):
        if self.proc and self.proc.poll() is None:
            os.killpg(self.proc.pid, signal.SIGTERM)
            try:
                self.proc.wait(20)
            except subprocess.TimeoutExpired:
                os.killpg(self.proc.pid, signal.SIGKILL)
                self.proc.wait()


# no frame loop: a player still sends input and smooths positions the way clientUpdate does every frame
INIT = """window.__noMenu=true;window.requestAnimationFrame=cb=>1;localStorage.setItem('ar_q','low');localStorage.setItem('ar_mute','1');
localStorage.setItem('ar_name',%s);
setInterval(()=>{try{if(net.mode==='client'&&state==='play'&&net.tr)clientUpdate(.05)}catch(e){}},100);"""
IN_WORLD = "state==='play'&&!!MC.mmo&&!!ME()&&!!ArenaHunt.state"


def main():
    report, errors = {}, {}
    state = Path(tempfile.mkdtemp(prefix='arena-mmo-srv-'))
    srv = Server(state)
    report['serverStart'] = srv.start()
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path=shutil.which('chromium') or None,
                                                 args=['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
            pages = {}

            def page_for(name, query='', acct=None):
                context = browser.new_context(viewport={'width': 1100, 'height': 700})
                page = context.new_page()
                page.set_default_timeout(180000)
                errors[name] = []
                page.on('pageerror', lambda e, n=name: errors[n].append(str(e)))
                page.route('**/favicon.ico', lambda route: route.fulfill(status=204))
                init = INIT % json.dumps(name)
                if acct:   # this browser's guest account, as the game keeps it ({id, tok}; CfT.acct() gives 'id.tok')
                    aid, tok = acct.split('.')
                    init += f"\nlocalStorage.setItem('ar_acct',{json.dumps(json.dumps({'id': aid, 'tok': tok}))});"
                page.add_init_script(init)
                page.goto(srv.base + '/' + query, wait_until='domcontentloaded', timeout=180000)
                pages[name] = page
                return page

            STATE = """()=>({mode:net.mode,code:net.code,state,mmo:!!(MC&&MC.mmo),heroes:typeof units!=='undefined'?units.filter(u=>u.hero).map(u=>u.name):[],
              msg:[$('menuMsg').textContent,$('lobbyMsg').textContent],cf:{up:CfT.up,opened:CfT.opened,role:CfT.role,last:CfT.last}})"""

            def wait(page, expr, timeout=120000):
                try:
                    page.wait_for_function(expr, polling=100, timeout=timeout)
                except Exception:
                    dump = {n: q.evaluate(STATE) for n, q in pages.items() if not q.is_closed()}
                    raise AssertionError(json.dumps({'waiting for': expr, 'players': dump, 'errors': errors}, ensure_ascii=False, indent=1))

            def ready(page):
                page.wait_for_function('window.MoonfallLoading&&(MoonfallLoading.isReady()||MoonfallLoading.snapshot().failed)', polling=200)
                assert page.evaluate('MoonfallLoading.isReady()'), page.evaluate('MoonfallLoading.snapshot()')
                page.wait_for_function('CfT.base!==null', polling=100)

            def shot(page, name):
                page.screenshot(path=str(SHOTS / f'{name}.png'))

            def enter(page):
                page.evaluate("showMenu();$('huntBtn').click()")
                wait(page, "document.getElementById('huntDialog')?.open")
                page.evaluate("$('huntWorld').click()")
                wait(page, IN_WORLD)

            A, B = page_for('Alpha'), page_for('Bravo')
            for p in (A, B):
                ready(p)
            acct_a = A.evaluate('CfT.acct()')
            ns = A.evaluate('encodeURIComponent(NET_PREFIX)')
            char = lambda acct: get_json(f'{srv.base}/mp/char?ns={ns}', {'Authorization': 'Bearer ' + acct})
            assert char(acct_a).get('none') == 1

            # ---- the dialog, then into the world ----
            A.evaluate("showMenu();$('huntBtn').click()")
            wait(A, "document.getElementById('huntDialog')?.open&&$('huntWorldSave').textContent.length>0")
            dlg = A.evaluate("({world:$('huntWorldSave').textContent,offline:$('huntSave').textContent,go:$('huntGo').textContent,newHidden:$('huntNew').classList.contains('hidden')})")
            assert 'ยังไม่มีตัวละครออนไลน์' in dlg['world'] and dlg['newHidden'], dlg
            shot(A, 'dialog')
            A.evaluate("$('huntWorld').click()")
            wait(A, IN_WORLD)
            a_in = A.evaluate("({code:ArenaMMO.code,lvl:ME().lvl,s:ArenaHunt.state.lvl,name:ArenaHunt.state.name,made:ArenaHunt.state.made,cached:JSON.parse(localStorage.getItem('ar_mmo')||'null')?.made,offline:localStorage.getItem('ar_hunt')})")
            assert a_in['code'] == 'WRL01' and a_in['lvl'] == 1 and a_in['s'] == 1 and a_in['name'] == 'Alpha' and a_in['cached'] == a_in['made'] and a_in['offline'] is None, a_in
            wait(A, 'net.lastN>5')
            on = char(acct_a)
            assert on.get('lvl') == 1 and on.get('name') == 'Alpha', on

            # ---- a second player: the same channel; each sees the other ----
            enter(B)
            assert B.evaluate('ArenaMMO.code') == 'WRL01'
            for p in (A, B):
                wait(p, "units.filter(u=>u.hero).length===2")
            ax = B.evaluate("(()=>{const a=units.find(u=>u.hero&&u.name==='Alpha');return a.x})()")
            A.evaluate("window.localInput=()=>({mx:1,my:0,atk:false,am:false,blk:false})")
            wait(B, f"units.find(u=>u.hero&&u.name==='Alpha').x>{ax}+80")
            A.evaluate("window.localInput=()=>({mx:0,my:0,atk:false,am:false,blk:false})")
            status = A.evaluate("ArenaHunt.status(ME())")
            assert 'WRL01' in status and '👥 2' in status and 'พื้นที่ Lv' in status, status
            for _ in range(2):
                A.evaluate("R3.frame(.05)")
            shot(A, 'world-alpha')

            # ---- leaving and coming back: the same character ----
            B.evaluate("ArenaHunt.leave()")
            wait(B, "state==='menu'&&net.mode==='solo'")
            wait(A, "units.filter(u=>u.hero).length===1")
            wait(A, "feedList.some(f=>f.txt.includes('Bravo')&&f.txt.includes('ออกจากโลก'))", 30000)   # the feed rides on the next snapshot
            feed = A.evaluate("feedList.map(f=>f.txt).join(' | ')")
            assert 'Bravo' in feed and 'ออกจากโลก' in feed, feed
            made_b = B.evaluate("JSON.parse(localStorage.getItem('ar_mmo')).made")
            enter(B)
            assert B.evaluate("ArenaHunt.state.made") == made_b
            wait(A, "units.filter(u=>u.hero).length===2")

            # ---- the same account in a second tab: the first one leaves ----
            A2 = page_for('Alpha2', '', acct_a)
            ready(A2)
            assert A2.evaluate('CfT.acct()') == acct_a
            enter(A2)
            wait(A, "state==='menu'&&net.mode==='solo'")
            twice = A.evaluate("$('menuMsg').textContent")
            assert 'อีกที่หนึ่ง' in twice, twice
            assert A2.evaluate("ArenaHunt.state.made") == a_in['made']
            A2.evaluate("ArenaHunt.leave()")
            wait(A2, "state==='menu'&&net.mode==='solo'")
            A2.context.close()
            del pages['Alpha2']

            # ---- not a public room; a server restart keeps the characters ----
            listed = [r for r in get_json(f'{srv.base}/mp/rooms?ns={ns}') if str(r.get('c', '')).startswith('WRL')]
            assert not listed, listed
            B.evaluate("ArenaHunt.leave()")
            wait(B, "state==='menu'&&net.mode==='solo'")
            srv.stop()
            report['restart'] = srv.start()
            assert char(acct_a).get('lvl') == 1
            enter(A)
            assert A.evaluate("ArenaHunt.state.made") == a_in['made']
            A.evaluate("ArenaHunt.leave()")
            wait(A, "state==='menu'&&net.mode==='solo'")
            card = A.evaluate("document.querySelector('#huntBtn .arena-action-description').textContent")
            assert 'ออนไลน์' in card and 'Lv 1' in card, card

            # ---- English ----
            C = page_for('Charlie', '?lang=en')
            ready(C)
            C.evaluate("showMenu();$('huntBtn').click()")
            wait(C, "document.getElementById('huntDialog')?.open&&$('huntWorldSave').textContent.length>0")
            english = C.evaluate("""()=>{const plain=el=>{const c=el.cloneNode(true);c.querySelectorAll('[translate=no]').forEach(n=>n.remove());return c.innerText};
              return {dialog:plain(document.getElementById('huntDialog')),card:plain(document.getElementById('huntBtn'))}}""")
            thai = {k: v for k, v in english.items() if any('฀' <= ch <= '๿' for ch in v)}
            assert not thai, (thai, english)
            shot(C, 'dialog-en')
            report.update(dialog=dlg, alpha=a_in, status=status, twice=twice, card=card, english=english)
            page_errors = {n: e for n, e in errors.items() if e}
            assert not page_errors, page_errors
            browser.close()
    finally:
        srv.stop()
    report['shots'] = str(SHOTS)
    print(json.dumps(report, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    sys.exit(main())
