"""The online world (src/arena-mmo.js, MMORPG parts M1 and phase 1) through the Cloudflare server under wrangler dev.

Real browser contexts play in the world the server runs:
  · the menu's "โลกออนไลน์" dialog: no online character yet, so it opens on making one (a name and a class; the hybrid locked);
    entering takes the player into channel WRL01, where the server made a new level-1 character of that class on their account
    (GET /mp/char lists it) and sends it back to their screen; others see the class on the name
  · the stat window (U): the class, the points; after a server restart with the character at level 12 (its row changed while the
    server was down), points spent on the screen reach the host and its damage
  · a character from before classes picks one in the dialog and enters with a weapon of its class; a second character in another
    slot (an assassin; the hybrid still locked), then deleted (tapped twice)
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

            def dialog(page, mode):
                page.evaluate("showMenu();$('huntBtn').click()")
                wait(page, f"document.getElementById('huntDialog')?.open&&ArenaChars.mode==={json.dumps(mode)}&&!!$('huntWorld')")

            def enter(page, cls=None, mode='list'):
                dialog(page, mode)
                if cls:
                    page.evaluate(f"document.querySelector('.mmo-cls[data-c={cls}]').click()")
                page.evaluate("$('huntWorld').click()")
                wait(page, IN_WORLD)

            def db_rows():
                # the server's characters while it is down: every DO database under the persist folder that has the chars table
                import sqlite3
                out = []
                for f in (state / 'do').rglob('*.sqlite'):
                    con = sqlite3.connect(str(f))
                    try:
                        if con.execute("SELECT name FROM sqlite_master WHERE name='chars'").fetchone():
                            out.append((f, con))
                            continue
                    except sqlite3.Error:
                        pass
                    con.close()
                return out

            def edit_char(acct, fn):
                aid = acct.split('.')[0]
                for f, con in db_rows():
                    row = con.execute('SELECT data FROM chars WHERE id=?', (aid,)).fetchone()
                    if row:
                        d = fn(json.loads(row[0]))
                        con.execute('UPDATE chars SET data=?, lvl=? WHERE id=?', (json.dumps(d), d.get('lvl', 1), aid))
                        con.commit()
                    con.close()

            A, B = page_for('Alpha'), page_for('Bravo')
            for p in (A, B):
                ready(p)
            acct_a = A.evaluate('CfT.acct()')
            ns = A.evaluate('encodeURIComponent(NET_PREFIX)')
            char = lambda acct: get_json(f'{srv.base}/mp/char?ns={ns}', {'Authorization': 'Bearer ' + acct})
            assert char(acct_a).get('none') == 1

            # ---- the dialog: no character yet, so it opens on making one; then into the world ----
            dialog(A, 'create')
            dlg = A.evaluate("""()=>({name:$('mmoName').value,classes:[...document.querySelectorAll('.mmo-cls')].map(b=>b.dataset.c+(b.classList.contains('locked')?':locked':'')),
              go:$('huntWorld').disabled,offline:$('huntSave').textContent,newHidden:$('huntNew').classList.contains('hidden')})""")
            assert dlg['name'] == 'Alpha' and dlg['go'] and dlg['newHidden'], dlg
            assert dlg['classes'] == ['knight', 'wizard', 'elf', 'assassin', 'spellblade:locked'], dlg
            A.evaluate("document.querySelector('.mmo-cls[data-c=spellblade]').click()")
            assert A.evaluate("$('huntWorld').disabled"), 'a locked class cannot be picked'
            A.evaluate("document.querySelector('.mmo-cls[data-c=knight]').click()")
            dlg['info'] = A.evaluate("document.querySelector('.mmo-cls-info').textContent")
            assert 'อัศวิน' in dlg['info'] and '+5 แต้มต่อเลเวล' in dlg['info'], dlg
            shot(A, 'dialog')
            A.evaluate("$('huntWorld').click()")
            wait(A, IN_WORLD)
            a_in = A.evaluate("""({code:ArenaMMO.code,lvl:ME().lvl,s:ArenaHunt.state.lvl,name:ArenaHunt.state.name,made:ArenaHunt.state.made,cls:ArenaHunt.state.cls,wk:ArenaHunt.state.wk,
              cached:JSON.parse(localStorage.getItem('ar_mmo')||'null')?.slots?.[0]?.cls,offline:localStorage.getItem('ar_hunt')})""")
            assert a_in['code'] == 'WRL01' and a_in['lvl'] == 1 and a_in['s'] == 1 and a_in['name'] == 'Alpha' and a_in['offline'] is None, a_in
            assert a_in['cls'] == 'knight' and a_in['wk'] == 'sword' and a_in['cached'] == 'knight', a_in
            wait(A, 'net.lastN>5&&ME().cls==="knight"')
            on = char(acct_a)
            assert on.get('slots') and on['slots'][0]['name'] == 'Alpha' and on['slots'][0]['cls'] == 'knight' and on['slots'][0]['lvl'] == 1, on

            # ---- a second player: the same channel; each sees the other, and the other's class ----
            enter(B, 'wizard', 'create')
            assert B.evaluate('ArenaMMO.code') == 'WRL01'
            for p in (A, B):
                wait(p, "units.filter(u=>u.hero).length===2")
            seen = B.evaluate("arenaDisplayName(units.find(u=>u.hero&&u.name==='Alpha'))")
            assert seen.startswith('🛡️'), seen
            # the stat window (U): the class and its points (none at level 1); its button sits in the tracker's head (drawn with the HUD)
            A.evaluate("R3.frame(.05)")
            A.keyboard.press('KeyU')
            wait(A, "document.getElementById('clsPanel')?.classList.contains('on')&&$('clsPanel').textContent.includes('อัศวิน')")
            sw = A.evaluate("""()=>({free:document.querySelector('.cls-free-n').textContent,plus:[...document.querySelectorAll('.cls-plus')].every(b=>b.disabled),
              vals:[...document.querySelectorAll('.cls-val')].map(v=>+v.textContent),btn:$('clsBtn').textContent})""")
            assert sw['free'] == '0' and sw['plus'] and sw['vals'] == [28, 20, 25, 10] and sw['btn'] == '📊 สเตตัส', sw
            A.keyboard.press('KeyU')
            wait(A, "!$('clsPanel').classList.contains('on')")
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
            made_b = B.evaluate("ArenaHunt.state.made")
            B.evaluate("ArenaHunt.leave()")
            wait(B, "state==='menu'&&net.mode==='solo'")
            wait(A, "units.filter(u=>u.hero).length===1")
            wait(A, "feedList.some(f=>f.txt.includes('Bravo')&&f.txt.includes('ออกจากโลก'))", 30000)   # the feed rides on the next snapshot
            feed = A.evaluate("feedList.map(f=>f.txt).join(' | ')")
            assert 'Bravo' in feed and 'ออกจากโลก' in feed, feed
            enter(B)
            assert B.evaluate("ArenaHunt.state.made") == made_b and B.evaluate("ME().cls") == 'wizard'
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
            acct_b = B.evaluate('CfT.acct()')
            srv.stop()
            # while it is down: Alpha has reached level 12; Bravo is a character from before classes, holding a bow and an axe
            edit_char(acct_a, lambda d: dict(d, lvl=12, xp=0))
            edit_char(acct_b, lambda d: {k: v for k, v in dict(d, wk='bow', wt=2, wk2='axe', wt2=1).items() if k not in ('cls', 'st')})
            report['restart'] = srv.start()
            assert char(acct_a)['slots'][0]['lvl'] == 12
            enter(A)
            assert A.evaluate("ArenaHunt.state.made") == a_in['made']
            wait(A, "ME().lvl===12&&ArenaClass.free(ME())===55")
            A.evaluate("R3.frame(.05)")
            assert A.evaluate("$('clsBtn').textContent") == '📊 +55'
            # points spent on the screen: the host has them (the snapshot says so) and the damage follows
            dmg0 = A.evaluate("ME().atkDmg")
            A.keyboard.press('KeyU')
            wait(A, "$('clsPanel').classList.contains('on')&&document.querySelector('.cls-free-n').textContent==='55'")
            A.evaluate("document.querySelector('.cls-step[data-n=\"10\"]').click();document.querySelectorAll('.cls-plus')[0].click()")
            wait(A, "ME().st[0]===10&&ME().stT&&performance.now()>ME().stT&&ArenaClass.free(ME())===45")
            wait(A, f"ME().atkDmg>{dmg0}*1.2")
            A.evaluate("R3.frame(.05)")   # the window repaints with the HUD
            spent = A.evaluate("({st:ME().st.slice(),free:ArenaClass.free(ME()),dmg:ME().atkDmg,shown:document.querySelector('.cls-val').textContent,derived:$('clsPanel').querySelector('.cls-derived').textContent})")
            assert spent['shown'] == '38' and str(round(spent['dmg'])) in spent['derived'].replace(',', ''), spent
            for _ in range(2):
                A.evaluate("R3.frame(.05)")
            shot(A, 'stats')
            A.keyboard.press('KeyU')
            # Bravo: the dialog asks for a class first; as an elf the bow stays, the axe becomes an elf's weapon
            dialog(B, 'list')   # the copy this browser kept first, then the server's list
            wait(B, "document.querySelector('.mmo-char.sel')?.textContent.includes('ยังไม่ได้เลือกอาชีพ')", 30000)
            b_row = B.evaluate("document.querySelector('.mmo-char.sel').textContent")
            assert 'ยังไม่ได้เลือกอาชีพ' in b_row, b_row
            B.evaluate("$('huntWorld').click()")
            wait(B, "ArenaChars.mode==='class'")
            enter_b = B.evaluate("document.querySelector('.mmo-cls[data-c=elf]').click();$('huntWorld').textContent")
            assert 'เอลฟ์' in enter_b, enter_b
            B.evaluate("$('huntWorld').click()")
            wait(B, IN_WORLD + "&&ME().cls==='elf'")
            b_in = B.evaluate("({cls:ArenaHunt.state.cls,wk:ArenaHunt.state.wk,wk2:ArenaHunt.state.wk2,wt2:ArenaHunt.state.wt2})")
            assert b_in == {'cls': 'elf', 'wk': 'bow', 'wk2': 'xbow', 'wt2': 1}, b_in
            B.evaluate("ArenaHunt.leave()")
            wait(B, "state==='menu'&&net.mode==='solo'")
            A.evaluate("ArenaHunt.leave()")
            wait(A, "state==='menu'&&net.mode==='solo'")
            card = A.evaluate("document.querySelector('#huntBtn .arena-action-description').textContent")
            assert 'ออนไลน์' in card and 'Lv 12' in card and '🛡️' in card, card
            # a second character in another slot: the hybrid still locked (top level 12); then deleted, tapped twice
            dialog(A, 'list')
            A.evaluate("document.querySelector('.mmo-new').click()")
            wait(A, "ArenaChars.mode==='create'")
            assert A.evaluate("document.querySelector('.mmo-cls[data-c=spellblade]').classList.contains('locked')")
            A.evaluate("$('mmoName').value='Ace';$('mmoName').dispatchEvent(new Event('input'));document.querySelector('.mmo-cls[data-c=assassin]').click();$('huntWorld').click()")
            wait(A, IN_WORLD + "&&ME().cls==='assassin'&&ME().name==='Ace'")
            assert A.evaluate("ArenaMMO.slot") == 1 and A.evaluate("ME().wk") == 'dagger'
            A.evaluate("ArenaHunt.leave()")
            wait(A, "state==='menu'&&net.mode==='solo'")
            two = char(acct_a)['slots']
            assert [(c['slot'], c['name'], c['cls']) for c in two] == [(0, 'Alpha', 'knight'), (1, 'Ace', 'assassin')], two
            dialog(A, 'list')
            wait(A, "document.querySelectorAll('.mmo-char:not(.mmo-new)').length===2")
            A.evaluate("document.querySelector('.mmo-char[data-slot=\"1\"]').click()")
            A.evaluate("$('mmoDel').click()")
            assert 'ถาวร' in A.evaluate("$('mmoDel').textContent")
            shot(A, 'dialog-list')
            A.evaluate("$('mmoDel').click()")
            wait(A, "document.querySelectorAll('.mmo-char:not(.mmo-new)').length===1", 30000)
            assert [c['name'] for c in char(acct_a)['slots']] == ['Alpha']
            A.evaluate("document.getElementById('huntDialog').close()")

            # ---- English ----
            C = page_for('Charlie', '?lang=en')
            ready(C)
            dialog(C, 'create')
            C.evaluate("document.querySelector('.mmo-cls[data-c=elf]').click()")
            english = C.evaluate("""()=>{const plain=el=>{const c=el.cloneNode(true);c.querySelectorAll('[translate=no]').forEach(n=>n.remove());return c.innerText};
              return {dialog:plain(document.getElementById('huntDialog')),card:plain(document.getElementById('huntBtn'))}}""")
            thai = {k: v for k, v in english.items() if any('฀' <= ch <= '๿' for ch in v)}
            assert not thai, (thai, english)
            shot(C, 'dialog-en')
            report.update(dialog=dlg, alpha=a_in, status=status, twice=twice, card=card, stats=sw, spent=spent, bravo=b_in, english=english)
            page_errors = {n: e for n, e in errors.items() if e}
            assert not page_errors, page_errors
            browser.close()
    finally:
        srv.stop()
    report['shots'] = str(SHOTS)
    print(json.dumps(report, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    sys.exit(main())
