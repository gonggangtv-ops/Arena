"""Arena online play through the Cloudflare server (src/server/arena-server.js) under wrangler dev.

Real browser contexts load the game from the Worker's own origin and play through it:
  · the pages pick the Cloudflare transport; ?mp= pointing nowhere (or off) falls back to PeerJS
  · quick match: three players press ⚡ (two at the same moment) and land in one lobby with one host
  · the match starts for everyone, snapshots reach the clients, client input and actions reach the host
  · the server restarts mid-match: host and clients reconnect by themselves and the same match goes on
  · the match ends on every screen; "play again" pairs the two clients in a new quick-match lobby
  · a public room is listed, refuses a wrong password, takes the right one, kicks, and closes when its host leaves
  · a quick-match lobby waiting alone is moved into a fuller one
Run: WRANGLER=/path/to/wrangler python3 src/tests/smoke-arena-cloud.py   (default: wrangler on PATH, else npx wrangler@4)
"""
from pathlib import Path
import json
import os
import shutil
import signal
import socket
import subprocess
import tempfile
import time
import urllib.request

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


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
    """wrangler dev on a fixed port with persisted Durable Object storage, so it can be restarted in place."""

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


INIT = """window.__noMenu=true;window.requestAnimationFrame=cb=>1;localStorage.setItem('ar_q','low');localStorage.setItem('ar_mute','1');
localStorage.setItem('ar_name',%s);
{const send=WebSocket.prototype.send;WebSocket.prototype.send=function(d){window.__wsN=(window.__wsN||0)+1;window.__wsB=(window.__wsB||0)+(d.length||0);return send.call(this,d)}}
// no frame loop: a client still sends its input the way clientUpdate does every frame
setInterval(()=>{try{if(net.mode==='client'&&state==='play'&&net.tr)clientUpdate(.05)}catch(e){}},100);
// who dropped whom, for the failure report
addEventListener('DOMContentLoaded',()=>setTimeout(()=>{const drop=hostDrop;hostDrop=function(cid){(window.__drops=window.__drops||[]).push([cid,Math.round(performance.now()),
  String(new Error().stack).split('\\n').slice(2,4).join(' / ')]);return drop.apply(this,arguments)}},0));"""
# the host's frame loop, reduced to what the network needs: simulate and send snapshots
DRIVE = """()=>{clearInterval(window.__drive);window.__drive=setInterval(()=>{if(state!=='play'||net.mode!=='host')return;
  hostUpdate(1/15);if(net.tr&&Object.keys(net.cl).length)broadcastSnaps()},66);return true}"""


def main():
    report, errors = {}, {}
    state = Path(tempfile.mkdtemp(prefix='arena-cloud-'))
    srv = Server(state)
    report['serverStart'] = srv.start()
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path=shutil.which('chromium') or None,
                                                 args=['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'])

            def page_for(name, query=''):
                context = browser.new_context(viewport={'width': 1100, 'height': 700})
                page = context.new_page()
                page.set_default_timeout(180000)
                errors[name] = []
                page.on('pageerror', lambda e, n=name: errors[n].append(str(e)))
                page.route('**/favicon.ico', lambda route: route.fulfill(status=204))
                page.add_init_script(INIT % json.dumps(name))
                page.goto(srv.base + '/' + query, wait_until='domcontentloaded', timeout=180000)
                return page

            pages = {}
            STATE = """()=>({mode:net.mode,code:net.code,qm:net.qm,jw:net.jw,lobby:net.lobby.map(p=>p.name),state,
              cf:{base:CfT.base,role:CfT.role,up:CfT.up,opened:CfT.opened,away:CfT.away,retry:CfT.retry,code:CfT.code,last:CfT.last},
              seen:Object.fromEntries(Object.entries(net.cl).map(([k,c])=>[k,Math.round(performance.now()-c.seen)])),
              msg:[$('menuMsg').textContent,$('lobbyMsg').textContent],cl:Object.keys(net.cl).length,drops:window.__drops||[]})"""

            def wait(page, expr, timeout=120000):
                # on a timeout, show where every player is
                try:
                    page.wait_for_function(expr, polling=100, timeout=timeout)
                except Exception:
                    dump = {n: q.evaluate(STATE) for n, q in pages.items() if not q.is_closed()}
                    raise AssertionError(json.dumps({'waiting for': expr, 'players': dump}, ensure_ascii=False, indent=1))

            def ready(page):
                page.wait_for_function('window.MoonfallLoading&&(MoonfallLoading.isReady()||MoonfallLoading.snapshot().failed)', polling=200)
                assert page.evaluate('MoonfallLoading.isReady()'), page.evaluate('MoonfallLoading.snapshot()')
                page.wait_for_function('CfT.base!==null', polling=100)

            # --- the server is chosen when it answers; otherwise PeerJS ---
            off = page_for('Fallback', '?mp=http://127.0.0.1:9')
            off.wait_for_function("typeof CfT!=='undefined'&&CfT.base!==null", polling=100)
            fb = off.evaluate("({base:CfT.base,peer:mpTransport()===PeerT})")
            off.goto(srv.base + '/?mp=off', wait_until='domcontentloaded')
            off.wait_for_function("typeof CfT!=='undefined'&&CfT.base!==null", polling=100)
            fb['off'] = off.evaluate("CfT.base===''&&mpTransport()===PeerT")
            assert fb == {'base': '', 'peer': True, 'off': True}, fb
            off.context.close()
            report['fallback'] = fb

            A, B, C = page_for('Alpha'), page_for('Bravo'), page_for('Charlie')
            pages.update(Alpha=A, Bravo=B, Charlie=C)
            for p in (A, B, C):
                ready(p)
            picked = [p.evaluate('mpTransport()===CfT&&CfT.base===location.origin') for p in (A, B, C)]
            assert all(picked), picked

            # --- quick match: one presses first, two press together ---
            A.evaluate("$('qmBtn').click()")
            wait(A, "net.mode==='host'&&net.qm&&CfT.opened&&net.lobby.length===1")
            code = A.evaluate('net.code')
            B.evaluate("$('qmBtn').click()")
            C.evaluate("$('qmBtn').click()")
            for p in (B, C):
                wait(p, f"net.mode==='client'&&net.code==='{code}'&&!net.jw&&net.lobby.length===3")
            wait(A, 'net.lobby.length===3')
            lobby = A.evaluate("net.lobby.map(p=>p.name)")
            assert lobby[0] == 'Alpha' and sorted(lobby) == ['Alpha', 'Bravo', 'Charlie'], lobby
            cids = A.evaluate("Object.fromEntries(net.lobby.filter(p=>p.ctrl!=='host').map(p=>[p.name,p.ctrl]))")
            report['quickMatch'] = {'code': code, 'lobby': lobby, 'clientSeesQm': B.evaluate('net.qm&&net.qmEnd>performance.now()')}

            # --- the match starts everywhere; snapshots down, input and actions up ---
            A.evaluate('hostStartMatch()')
            for p in (A, B, C):
                wait(p, "state==='play'&&WD&&ME()")
                p.evaluate('__game.skipDrop()')
            A.evaluate(DRIVE)
            for p in (B, C):
                wait(p, 'net.lastN>10')
            B.evaluate("window.localInput=()=>({mx:.5,my:0,atk:false,am:false,blk:false})")
            wait(A, f"net.inputs['{cids['Bravo']}']&&net.inputs['{cids['Bravo']}'].mx===.5")
            C.evaluate("netSend({t:'spec',id:4242})")
            wait(A, f"net.spec['{cids['Charlie']}']===4242")
            seen = B.evaluate("(()=>{const ids=units.filter(u=>u.hero).map(u=>u.id);return{heroes:ids.length,me:myId,cfg:MC.n}})()")
            # traffic through the server: one frame per snapshot round from the host; a joystick held nearly still
            C.evaluate("window.localInput=()=>({mx:.4+Math.random()*.03,my:.2,atk:false,am:false,blk:false})")
            count = "[window.__wsN||0,window.__wsB||0]"
            a0, c0, t1 = A.evaluate(count), C.evaluate(count), time.time()
            time.sleep(6)
            a1, c1, dt = A.evaluate(count), C.evaluate(count), time.time() - t1
            report['match'] = {'heroes': seen, 'snapshotsB': B.evaluate('net.lastN'), 'snapshotsC': C.evaluate('net.lastN'),
                               'hostFramesPerSec': round((a1[0] - a0[0]) / dt, 1), 'hostKBPerSec': round((a1[1] - a0[1]) / dt / 1024, 1),
                               'clientMsgsPerSec': round((c1[0] - c0[0]) / dt, 1)}

            # --- the server restarts in the middle of the match ---
            before = {'B': B.evaluate('net.lastN'), 'C': C.evaluate('net.lastN')}
            t0 = time.time()
            srv.stop()
            wait(A, '!CfT.up')
            restart = srv.start()
            wait(A, 'CfT.up&&CfT.opened', 60000)
            for p in (B, C):
                wait(p, 'CfT.up', 60000)
            for p, k in ((B, 'B'), (C, 'C')):
                wait(p, f'net.lastN>{before[k]}+20', 60000)
            back = round(time.time() - t0, 1)
            C.evaluate("netSend({t:'spec',id:777})")
            wait(A, f"net.spec['{cids['Charlie']}']===777")
            B.evaluate("window.localInput=()=>({mx:-.5,my:0,atk:false,am:false,blk:false})")
            wait(A, f"net.inputs['{cids['Bravo']}'].mx===-.5")
            time.sleep(10)   # longer than the host's 9 s silence limit: nobody may have been dropped
            kept = A.evaluate("Object.keys(net.cl).length")
            humans = A.evaluate("units.filter(u=>u.hero&&u.ctrl&&u.ctrl!=='host').length")
            assert kept == 2 and humans == 2, (kept, humans)
            report['restart'] = {'serverStart': restart, 'allBackAfter': back, 'clientsKept': kept,
                                 'notice': B.evaluate('!announce||announce.txt!==NET_AWAY')}

            # --- the match ends for everyone ---
            A.evaluate("""()=>{clearInterval(window.__drive);const me=ME();for(const u of units)if(u.hero&&u!==me&&!u.dead)kill(u,me);
              for(let i=0;i<5;i++)hostUpdate(1/15);broadcastSnaps();setTimeout(()=>{broadcastSnaps()},1200);return true}""")
            for p in (B, C):
                wait(p, "gameOver&&!$('end').classList.contains('hidden')", 30000)
            wait(A, 'gameOver')
            report['end'] = {p: q.evaluate("$('endTitle').textContent") for p, q in (('Bravo', B), ('Charlie', C))}

            # --- play again, both at the same moment with no lobby open: one opens it, the other may arrive first and waits ---
            B.evaluate("$('againBtn').click()")
            C.evaluate("$('againBtn').click()")
            for p in (B, C):
                wait(p, "(net.mode==='host'||net.mode==='client'&&!net.jw)&&net.qm&&CfT.opened&&net.lobby.length===2")
            code2 = B.evaluate('net.code')
            roles = sorted([B.evaluate('net.mode'), C.evaluate('net.mode')])
            assert code2 != code and C.evaluate('net.code') == code2 and roles == ['client', 'host'], (code, code2, roles)
            report['again'] = {'code': code2, 'roles': roles}
            for p in (A, B, C):
                p.evaluate("net.qmTok=(net.qmTok||0)+1;leaveNet();net.qm=false;state='menu';showMenu()")

            # --- a public room with a password ---
            A.evaluate("()=>{$('rname').value='Cloud room';$('rpw').value='abc';$('rpub').checked=true;hostRoom()}")
            wait(A, "net.mode==='host'&&!net.qm&&CfT.opened")
            room = A.evaluate('net.code')
            B.evaluate('showRooms()')
            wait(B, f"roomRows.some(r=>r.c==='{room}'&&r.lock&&r.name==='Cloud room'&&r.st==='lobby')", 30000)
            ns = A.evaluate('encodeURIComponent(NET_PREFIX)')
            listed = get_json(f'{srv.base}/mp/rooms?ns={ns}')
            B.evaluate(f"joinRoom('{room}','nope')")
            wait(B, "net.mode==='solo'&&$('menuMsg').textContent.includes('รหัสผ่าน')")
            B.evaluate(f"joinRoom('{room}','abc')")
            wait(B, f"net.mode==='client'&&net.code==='{room}'&&net.lobby.length===2")
            wait(A, 'net.lobby.length===2')
            cid = A.evaluate("net.lobby[1].ctrl")
            A.evaluate(f"kickPlayer('{cid}')")
            wait(B, "net.mode==='solo'&&$('menuMsg').textContent.includes('เชิญออก')")
            wait(A, 'net.lobby.length===1')
            B.evaluate(f"joinRoom('{room}','abc')")
            wait(B, f"net.mode==='client'&&net.lobby.length===2")
            A.evaluate("$('lobbyLeave').click()")
            wait(B, "net.mode==='solo'&&$('menuMsg').textContent.includes('หลุดจากห้อง')")
            gone = get_json(f'{srv.base}/mp/rooms?ns={ns}')
            assert any(r['c'] == room for r in listed) and not any(r['c'] == room for r in gone), (listed, gone)
            report['room'] = {'code': room, 'listed': True, 'closedOnLeave': True}

            # --- a lonely quick-match lobby moves into a fuller one ---
            A.evaluate("$('qmBtn').click()")
            wait(A, "net.mode==='host'&&net.qm&&CfT.opened")
            lonely = A.evaluate('net.code')
            merged = C.evaluate("""async (v)=>{
              const ws=new WebSocket(CfT.base.replace(/^http/,'ws')+'/mp/ws?ns='+encodeURIComponent(NET_PREFIX)+'&r=h&c=FULL2&k=fullroomkey0001&qm=1');
              const got=[];ws.onmessage=e=>got.push(String(e.data));
              await new Promise(r=>ws.onopen=r);
              ws.send(JSON.stringify({t:'_ri',qm:1,v:VER,n:3,max:32,st:'lobby'}));
              const t0=performance.now();
              while(performance.now()-t0<25000&&!got.some(m=>m.includes('"hello"')))await new Promise(r=>setTimeout(r,200));
              const hello=got.find(m=>m.includes('"hello"'));ws.close(1000,'bye');return hello||got.join(' | ')}""")
            assert '"hello"' in merged and '"qm":1' in merged and 'Alpha' in merged, merged
            report['merge'] = {'from': lonely, 'into': 'FULL2'}
            A.evaluate('leaveNet()')
            browser.close()
    finally:
        srv.stop()
        shutil.rmtree(state, ignore_errors=True)
    bad = {k: v for k, v in errors.items() if v}
    assert not bad, bad
    print(json.dumps(report, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main()
