"""Boss Hunt with friends (src/arena-hunt.js + src/arena-hunt-boss.js, part 3) through the Cloudflare relay under wrangler dev.

Three browsers: Alpha keeps a level-12 hero, Bravo a level-7 hero on a world of its own, Charlie (in English) none.
  · Alpha makes a Boss Hunt room from the hunt dialog ("เล่นกับเพื่อน"): the lobby is set to the hunt (no team, bot or map size
    settings, 4 players at most), the public room list says so, and each player's level shows as their hero comes in
  · a Boss Hunt room waits until every friend's hero has come in, then starts on Alpha's world: every hero on one side, each as its
    owner kept it (level, weapon, bag), friends by the host; each friend's browser keeps its own hero (own world and village) and gets it
    back on the first frame
  · Alpha and Bravo walk onto the Lava Titan's ground: Bravo has not seen it, so the full cutscene plays on both screens; the boss takes no
    harm meanwhile; Bravo's skip ends only Bravo's view, Alpha's too begins the fight; a boss wind-up and Bravo's roll (stamina) reach
    Bravo; the titan falls: both get the banner and the kill (Bravo's browser keeps it), Charlie (far away) neither
  · Charlie falls: the countdown on Charlie's screen, then up again in a village
  · Bravo saves and leaves: Bravo's hero leaves the world, Bravo's browser keeps it with its own world; Alpha leaves: Charlie is told
    the hunt is over and keeps a new hero; the next room Alpha makes from the room form is a battle royale
  · Charlie's lobby, room list and messages have no Thai left
Run: WRANGLER=/path/to/wrangler python3 src/tests/smoke-arena-hunt-coop.py   (default: wrangler on PATH, else npx wrangler@4)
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
SHOTS = Path(tempfile.mkdtemp(prefix='arena-hunt-coop-'))


def free_port():
    s = socket.socket()
    s.bind(('127.0.0.1', 0))
    port = s.getsockname()[1]
    s.close()
    return port


def wrangler():
    found = os.environ.get('WRANGLER') or shutil.which('wrangler')
    return [found] if found else ['npx', '--yes', 'wrangler@4']


def get_json(url):
    with OPENER.open(url, timeout=5) as r:
        return json.load(r)


class Server:
    def __init__(self, state):
        self.port, self.state, self.proc = free_port(), state, None
        self.base = f'http://127.0.0.1:{self.port}'

    def start(self):
        env = dict(os.environ, NO_PROXY='*', no_proxy='*', WRANGLER_SEND_METRICS='false')
        log = open(self.state / 'wrangler.log', 'w')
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
        raise RuntimeError('wrangler dev did not start: ' + (self.state / 'wrangler.log').read_text()[-2000:])

    def stop(self):
        if self.proc and self.proc.poll() is None:
            os.killpg(self.proc.pid, signal.SIGTERM)
            try:
                self.proc.wait(20)
            except subprocess.TimeoutExpired:
                os.killpg(self.proc.pid, signal.SIGKILL)
                self.proc.wait()


# no frame loop: the host simulates and sends snapshots, a friend runs clientUpdate, on timers (as smoke-arena-cloud.py does)
INIT = """window.__noMenu=true;window.requestAnimationFrame=cb=>1;localStorage.setItem('ar_q','low');localStorage.setItem('ar_mute','1');
localStorage.setItem('ar_name',%s);
setInterval(()=>{try{if(net.mode==='client'&&state==='play'&&net.tr)clientUpdate(.05)}catch(e){}},100);"""
DRIVE = """()=>{clearInterval(window.__drive);window.__drive=setInterval(()=>{if(state!=='play'||net.mode!=='host')return;
  hostUpdate(1/15);if(net.tr&&Object.keys(net.cl).length)broadcastSnaps()},66);return true}"""
# a kept hero, put in this browser's storage the way the game writes it
KEEP = """o=>{const s=ArenaHunt.check(Object.assign({v:1,wk:WK[0],wt:2,wv:0,at:1,bag:[3,2,1,0],gold:500,skl:[2,2,1],pts:1,b:[.1,0,0,0,0]},o));
  localStorage.setItem('ar_hunt',JSON.stringify(s));return s.lvl}"""
SAVED = "JSON.parse(localStorage.getItem('ar_hunt')||'null')"


def main():
    report, errors = {}, {}
    state = Path(tempfile.mkdtemp(prefix='arena-hunt-coop-srv-'))
    srv = Server(state)
    report['serverStart'] = srv.start()
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path=shutil.which('chromium') or None,
                                                 args=['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
            pages = {}

            def page_for(name, query=''):
                context = browser.new_context(viewport={'width': 1100, 'height': 700})
                page = context.new_page()
                page.set_default_timeout(180000)
                errors[name] = []
                page.on('pageerror', lambda e, n=name: errors[n].append(str(e)))
                page.on('console', lambda m, n=name: errors[n].append(m.text) if m.type == 'warning' and 'hunt' in m.text else None)
                page.route('**/favicon.ico', lambda route: route.fulfill(status=204))
                page.add_init_script(INIT % json.dumps(name))
                page.goto(srv.base + '/' + query, wait_until='domcontentloaded', timeout=180000)
                pages[name] = page
                return page

            STATE = """()=>({mode:net.mode,code:net.code,lobby:net.lobby.map(p=>[p.name,p.lv]),state,hunt:!!(MC&&MC.hunt),
              msg:[$('menuMsg').textContent,$('lobbyMsg').textContent],cl:Object.keys(net.cl).length,
              fights:window.ArenaHuntBoss?ArenaHuntBoss.fights().map(f=>[f.B.key,f.st,+f.t.toFixed(2),f.T,[...f.ids]]):null})"""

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

            A, B, C = page_for('Alpha'), page_for('Bravo'), page_for('Charlie', '?lang=en')
            for p in (A, B, C):
                ready(p)
            assert all(p.evaluate('mpTransport()===CfT') for p in (A, B, C))
            # Alpha: level 12 on world 12345, beat the Lava Titan and saw its cutscene; Bravo: level 7 on world 777, village 2
            assert A.evaluate(KEEP, {'seed': 12345, 'name': 'Alpha', 'look': 2, 'lvl': 12, 'beat': {'magma': 1}, 'seen': {'magma': 1},
                                     'kills': {'magma': 2}, 'mk': 40, 'home': -1, 'play': 3600, 'made': 1700000000000, 'saved': 1700000001000}) == 12
            assert B.evaluate(KEEP, {'seed': 777, 'name': 'Bravo', 'look': 4, 'lvl': 7, 'home': 2, 'mk': 9, 'play': 900,
                                     'made': 1700000500000, 'saved': 1700000600000}) == 7
            bravo_before = B.evaluate(SAVED)
            for p in (A, B, C):
                p.evaluate("showMenu()")

            # ---- Alpha makes a Boss Hunt room from the hunt dialog ----
            A.evaluate("$('huntBtn').click()")
            wait(A, "document.getElementById('huntDialog')?.open")
            A.evaluate("$('huntFriends').click()")
            wait(A, "net.mode==='host'&&!net.qm&&CfT.opened&&net.cfg.hunt===1&&state==='lobby'")
            code = A.evaluate('net.code')
            lobby_a = A.evaluate("""()=>({max:net.cfg.max,game:$('cfgGame').value,hidden:['cfgMode','cfgFill','cfgSize'].map(id=>$(id).closest('label').classList.contains('hidden')),
              maxOff:[...$('cfgMax').options].filter(o=>o.disabled).map(o=>o.value),start:$('lobbyStart').textContent,lv:net.lobby[0].lv,note:$('lobbyNote').textContent})""")
            assert lobby_a['max'] == 4 and lobby_a['game'] == '1' and all(lobby_a['hidden']) and lobby_a['lv'] == 12, lobby_a
            assert '8' in lobby_a['maxOff'] and '32' in lobby_a['maxOff'] and lobby_a['start'] == 'เริ่มล่าบอส' and 'ล่าบอส' in lobby_a['note'], lobby_a
            ns = A.evaluate('encodeURIComponent(NET_PREFIX)')
            listed = [r for r in get_json(f'{srv.base}/mp/rooms?ns={ns}') if r.get('c') == code]
            assert listed and listed[0].get('hunt') == 1 and listed[0].get('max') == 4, listed
            report['room'] = {'code': code, 'lobby': lobby_a, 'listed': listed[0]}

            # ---- friends come in with their heroes ----
            C.evaluate("$('roomsBtn').click()")
            wait(C, f"roomRows.some(r=>r.c==='{code}'&&r.hunt)", 60000)
            # the room's own name (Alpha's words) is never translated: everything else is
            room_en = C.evaluate("(()=>{const c=document.getElementById('roomList').cloneNode(true);c.querySelectorAll('[translate=no]').forEach(n=>n.remove());return c.innerText})()")
            B.evaluate(f"joinRoom('{code}','')")
            wait(A, "net.lobby.length===2&&net.lobby[1].lv===7")
            # a room waits for every friend's hero: Charlie's has not come in yet when it joins (its first lobby message is held back)
            C.evaluate("{const s=CfT.toHost;CfT.toHost=function(m){if(m&&m.t==='hh'&&!window.__heldHh){window.__heldHh=m;return}return s.apply(this,arguments)}}")
            C.evaluate(f"joinRoom('{code}','')")
            wait(A, "net.lobby.length===3")
            wait(C, "!!window.__heldHh")
            A.evaluate("hostStartMatch2()")
            waiting = A.evaluate("[state,$('lobbyMsg').textContent]")
            assert waiting[0] == 'lobby' and 'Charlie' in waiting[1], waiting
            C.evaluate("CfT.toHost(window.__heldHh)")
            wait(A, "net.lobby.length===3&&net.lobby[2].lv===1")
            wait(B, "net.lobby.length===3&&net.lobby.every(p=>p.lv>0)")
            lobby_b = B.evaluate("document.getElementById('lobbyList').innerText")
            assert 'Lv 12' in lobby_b and 'Lv 7' in lobby_b and 'Lv 1' in lobby_b, lobby_b
            lobby_en = C.evaluate("""()=>{const plain=el=>{const c=el.cloneNode(true);c.querySelectorAll('[translate=no]').forEach(n=>n.remove());return c.innerText};
              return {note:$('lobbyNote').textContent,list:plain($('lobbyList')),how:$('lobbyHow').textContent,start:$('lobbyStart').textContent}}""")
            shot(B, 'lobby-bravo')
            shot(C, 'lobby-charlie-en')

            # ---- the hunt starts on Alpha's world ----
            A.evaluate("$('lobbyStart').click()")
            for p in (A, B, C):
                wait(p, "state==='play'&&MC.hunt&&!!ME()", 120000)
            A.evaluate(DRIVE)
            for p in (B, C):
                wait(p, 'net.lastN>5')
            start = A.evaluate("""()=>{const H=units.filter(u=>u.hero),by=n=>H.find(u=>u.name===n);
              return {heroes:H.length,teams:[...new Set(H.map(u=>u.team))],seed:ArenaHunt.state.seed,lv:H.map(u=>[u.name,u.lvl]),
                bravo:{wk:by('Bravo').wk,bag:by('Bravo').bag,gold:by('Bravo').gold|0,hs:!!by('Bravo').hs},
                apart:Math.round(Math.hypot(by('Alpha').x-by('Bravo').x,by('Alpha').y-by('Bravo').y)),villages:WD.villages.map(v=>v.x|0)}}""")
            assert start['heroes'] == 3 and start['teams'] == [1] and start['seed'] == 12345, start
            assert dict(start['lv']) == {'Alpha': 12, 'Bravo': 7, 'Charlie': 1} and start['bravo']['hs'] and start['apart'] < 900, start
            wait(B, "ME().lvl===7&&ArenaHunt.state&&ArenaHunt.state.lvl===7")
            bv = B.evaluate("({villages:WD.villages.map(v=>v.x|0),me:ME().lvl,wk:ME().wk})")
            assert bv['villages'] == start['villages'] and bv['wk'] == start['bravo']['wk'], (bv, start)
            # every friend's hero goes back on the first frame: Bravo keeps its own world and village; Charlie keeps a new hero
            wait(B, f"{SAVED}&&{SAVED}.saved>{bravo_before['saved']}")
            wait(C, f"!!{SAVED}")
            bravo_kept, charlie_kept = B.evaluate(SAVED), C.evaluate(SAVED)
            assert bravo_kept['seed'] == 777 and bravo_kept['home'] == 2 and bravo_kept['made'] == bravo_before['made'] and bravo_kept['lvl'] == 7, bravo_kept
            assert charlie_kept['lvl'] == 1 and charlie_kept['seed'] is None, charlie_kept
            report['start'] = {**start, 'bravoKept': {k: bravo_kept[k] for k in ('seed', 'home', 'lvl', 'made')}}

            # ---- Alpha and Bravo walk onto the Lava Titan's ground ----
            # the cutscene and the wind-up are held long: a headless frame on Bravo's screen takes seconds while the host plays on
            A.evaluate("HUNTB.INTRO=600")
            A.evaluate("""()=>{const m=units.find(u=>u.hb==='magma'&&!u.dead),R=ArenaHuntBoss.radius(m);window.__m=m;
              for(const o of units)if(o.mob&&o!==m&&!o.dead&&Math.hypot(o.x-m.home.x,o.y-m.home.y)<R+1500){o.dead=true;o.hp=0}
              const H=units.filter(u=>u.hero),a=H.find(u=>u.name==='Alpha'),b=H.find(u=>u.name==='Bravo');
              a.x=a.tx=m.home.x+R-90;a.y=a.ty=m.home.y;b.x=b.tx=m.home.x+R-90;b.y=b.ty=m.home.y+60}""")
            wait(A, "ArenaHuntBoss.fights().length===1")
            opened = A.evaluate("""()=>{const f=ArenaHuntBoss.fights()[0],m=f.m,hp=m.hp,d=dealDamage(m,500,'p',ME());
              return {full:f.full,T:f.T,ids:f.ids.size,blocked:d===0&&m.hp===hp,seenBravo:!!units.find(u=>u.name==='Bravo').hs.seen.magma}}""")
            assert opened['full'] and opened['ids'] == 2 and opened['blocked'] and opened['seenBravo'], opened
            wait(B, "!!ArenaHuntBoss.mine()&&ArenaHuntBoss.mine().st==='intro'&&!!ArenaHuntBoss.cine()")
            cine_b = B.evaluate("(()=>{const c=ArenaHuntBoss.cine(),m=ArenaHuntBoss.mine().m;return {full:ArenaHuntBoss.mine().full,toBoss:Math.round(Math.hypot(c.x-m.x,c.y-m.y))}})()")
            assert cine_b['full'], cine_b
            for _ in range(2):
                B.evaluate("R3.frame(.05)")
            shot(B, 'cine-bravo')
            # Bravo skips: only Bravo's view ends; the fight waits for Alpha
            B.evaluate("ArenaHuntBoss.skip()")
            assert B.evaluate("ArenaHuntBoss.cine()===null")
            wait(A, "ArenaHuntBoss.fights()[0].sk.size===1")
            assert A.evaluate("ArenaHuntBoss.fights()[0].st==='intro'&&!!ArenaHuntBoss.cine()")
            A.evaluate("ArenaHuntBoss.skip()")
            wait(A, "ArenaHuntBoss.fights()[0]?.st==='fight'", 30000)
            A.evaluate("HUNTB.INTRO=4.8")
            wait(B, "ArenaHuntBoss.mine()?.st==='fight'")
            # a wind-up and a roll reach Bravo
            A.evaluate("()=>{const m=window.__m;m.fw={t:60,T:60,ang:1.2,hx:1};m.atkCd=70}")
            wait(B, "(()=>{const m=units.find(u=>u.hb==='magma');return !!(m&&m.fw&&m.fw.net&&Math.abs(m.fw.ang-1.2)<.02)})()")
            B.evaluate("CUR.dodge()")
            wait(B, "ME().sta<100")
            for _ in range(2):
                B.evaluate("R3.frame(.05)")
            fight_b = B.evaluate("({bar:document.querySelector('.hunt-bossbar.on')!==null,walls:ArenaHuntBoss.drawn.walls,sectors:ArenaHuntBoss.drawn.sectors,sta:ME().sta})")
            assert fight_b['bar'] and fight_b['walls'] >= 1 and fight_b['sectors'] >= 1, fight_b
            shot(B, 'fight-bravo')
            # the titan falls: both get the banner and the kill; Charlie (far away) neither
            B.evaluate("HUNTB.BANNER=60")   # held for the picture (a headless frame takes seconds), then given back its 3.6 s
            A.evaluate("kill(window.__m,ME())")
            wait(B, "ArenaHuntBoss.banner&&ArenaHuntBoss.banner.won===true")
            wait(B, f"{SAVED}.beat.magma===1")
            won = {'alpha': A.evaluate("({banner:!!ArenaHuntBoss.banner&&ArenaHuntBoss.banner.won,kills:ArenaHunt.state.kills.magma})"),
                   'bravo': B.evaluate(f"({{announce:announce&&announce.txt,kept:{SAVED}.beat,seed:{SAVED}.seed,state:ArenaHunt.state.beat}})"),
                   'charlie': C.evaluate(f"({{banner:ArenaHuntBoss.banner,beat:{SAVED}.beat}})")}
            assert won['alpha']['banner'] and won['alpha']['kills'] == 3, won
            assert won['bravo']['seed'] == 777 and won['bravo']['state'].get('magma') == 1 and '1/5' in (won['bravo']['announce'] or ''), won
            assert won['charlie']['banner'] is None and not won['charlie']['beat'], won
            for _ in range(2):
                B.evaluate("R3.frame(.05)")
            shot(B, 'won-bravo')
            B.evaluate("HUNTB.BANNER=3.6")
            report['fight'] = {'opened': opened, 'bravo': fight_b, 'won': won}

            # ---- Charlie falls and gets up in a village ----
            A.evaluate("()=>{const c=units.find(u=>u.name==='Charlie'),z=units.find(u=>u.mob&&!u.dead&&!u.hb);kill(c,z)}")
            wait(C, "ME().dead&&ME().huntT>0")
            C.evaluate("drawHUD()")
            fell = C.evaluate("document.querySelector('.hunt-fell')?.textContent||''")
            wait(C, "!ME().dead", 60000)
            up = A.evaluate("(()=>{const c=units.find(u=>u.name==='Charlie');return Math.round(Math.min(...WD.villages.map(v=>Math.hypot(v.x-c.x,v.y-c.y))))})()")
            assert up < 700, up
            report['fall'] = {'fell': fell, 'nearVillage': up}

            # ---- Bravo saves and leaves; then Alpha ends the hunt ----
            B.evaluate("ArenaHunt.leave()")
            wait(B, "state==='menu'&&net.mode==='solo'")
            wait(A, "units.find(u=>u.name==='Bravo').gone===1")
            left = {'feed': A.evaluate("feedList.map(f=>f.txt).join(' | ')"), 'kept': B.evaluate(SAVED)}
            assert 'Bravo' in left['feed'] and 'ออกจากการล่า' in left['feed'], left
            assert left['kept']['seed'] == 777 and left['kept']['home'] == 2 and left['kept']['beat'].get('magma') == 1 and left['kept']['made'] == bravo_before['made'], left
            A.evaluate("ArenaHunt.leave()")
            wait(C, "state==='menu'&&net.mode==='solo'")
            over = {'charlie': C.evaluate(f"({{msg:$('menuMsg').textContent,kept:!!{SAVED}}})"), 'alpha': A.evaluate(f"({{state,kept:{SAVED}.lvl,seed:{SAVED}.seed}})")}
            assert over['charlie']['kept'] and 'hunt' in over['charlie']['msg'].lower(), over
            assert over['alpha']['state'] == 'menu' and over['alpha']['kept'] >= 12 and over['alpha']['seed'] == 12345, over
            # the room form still makes a battle royale
            A.evaluate("()=>{$('rname').value='BR room';$('rpw').value='';$('rpub').checked=false;hostRoom()}")
            wait(A, "net.mode==='host'&&CfT.opened")
            br = A.evaluate("({hunt:net.cfg.hunt,game:$('rgame').value,max:roomMax()})")
            assert br['hunt'] == 0 and br['game'] == '0', br
            A.evaluate("leaveNet();showMenu()")
            report['leave'] = {'bravoKept': {k: left['kept'][k] for k in ('seed', 'home', 'lvl', 'beat')}, 'over': over, 'nextRoom': br}

            # ---- English: Charlie's lobby, room list and messages ----
            english = {'room': room_en, **lobby_en, 'msg': over['charlie']['msg'], 'fell': fell}
            thai = {k: v for k, v in english.items() if any('฀' <= ch <= '๿' for ch in v)}
            assert not thai, (thai, english)
            report['english'] = english
            page_errors = {n: e for n, e in errors.items() if e}
            assert not page_errors, page_errors
            browser.close()
    finally:
        srv.stop()
    report['shots'] = str(SHOTS)
    print(json.dumps(report, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    sys.exit(main())
