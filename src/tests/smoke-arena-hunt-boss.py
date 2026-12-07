"""The Boss Hunt, part 2 (src/arena-hunt-boss.js): a boss's cutscene, its wall of mist and the Souls-style fight.

Runs the real index.html over HTTP, alone, on a Lava Titan (and the Ancient Lava Titan for English and the phone):
  · walking onto the boss's ground opens the fight with the full cutscene the first time (the world holds still, the boss turns to the
    hero, the camera flies round to the hero's side of it, as far off as it is tall, looks up its body and circles it; its name and
    title show); a key skips it and the boss is set on the hero
  · the mist wall: the boss's health bar shows, the mist is drawn, the hero cannot walk out, the music is the boss track
  · the roll (Shift / CUR.dodge): paid from stamina, untouchable while rolling, refused when out of breath; stamina comes back after
    a breath
  · the boss's swing winds up for HUNTB.WIND s with a red sector drawn under it
  · falling inside: "สิ้นชีพ", the boss is whole again at home, the mist goes; the hero gets up in a village with its flasks topped up
  · the second meeting is the short name card; beating the boss: "ปราบสำเร็จ", it counts as beaten, one more flask, the cutscene is
    remembered in the save
  · English: the cutscene, the health bar and the banner read without Thai
  · a phone in landscape: the cutscene's name card stays small and low; the health bar sits inside the screen
Screenshots go to a temporary folder (printed at the end). Run: python3 src/tests/smoke-arena-hunt-boss.py
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import json
import sys
import tempfile

from playwright.sync_api import sync_playwright

BASE = Path(__file__).resolve().parents[2]
SITE = BASE / 'app/src/main/assets'
SHOTS = Path(tempfile.mkdtemp(prefix='arena-hunt-boss-'))
STEP = "for(let i=0;i<Math.ceil(S*30);i++)hostUpdate(1/30);"
# the banner fades in from the frame it is first drawn (the headless browser draws about one frame a second)
BANNER_SEEN = "+(document.querySelector('.hunt-banner.on')?.style.opacity||0)>.9"


class Files(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


class Server(ThreadingHTTPServer):
    def handle_error(self, request, client_address):
        if not isinstance(sys.exc_info()[1], (BrokenPipeError, ConnectionResetError)):
            super().handle_error(request, client_address)


def ready(page, origin, query=''):
    page.goto(origin + '/index.html' + query, wait_until='domcontentloaded', timeout=240000)
    page.wait_for_function('window.MoonfallLoading&&(MoonfallLoading.isReady()||MoonfallLoading.snapshot().failed)', polling=200)
    assert page.evaluate('MoonfallLoading.isReady()'), page.evaluate('MoonfallLoading.snapshot()')


def hunt(page):
    page.locator('#huntBtn').click()
    if page.locator('#huntDialog[open]').count():
        page.locator('#huntGo').click()
    page.wait_for_function("state==='play'&&document.getElementById('loading').classList.contains('hidden')", polling=200)


def shot(page, name):
    page.screenshot(path=str(SHOTS / (name + '.png')))


# walk onto a boss's ground (the camps round it put to sleep, so only the boss fights)
ENTER = """key => {const me=ME(),m=units.find(u=>u.hb===key&&!u.dead),R=ArenaHuntBoss.radius(m);
  for(const o of units)if(o.mob&&o!==m&&!o.dead&&Math.hypot(o.x-m.home.x,o.y-m.home.y)<R+1200){o.dead=true;o.hp=0}
  me.x=m.home.x+R-80;me.y=m.home.y;hostUpdate(1/30);const f=ArenaHuntBoss.mine();
  return f?{st:f.st,full:f.full,T:f.T,R:f.R,key:f.B.key}:null}"""


def main():
    server = Server(('127.0.0.1', 0), partial(Files, directory=str(SITE)))
    Thread(target=server.serve_forever, daemon=True).start()
    origin = f'http://127.0.0.1:{server.server_port}'
    out = {}
    with sync_playwright() as p:
        browser = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'])
        context = browser.new_context(viewport={'width': 1280, 'height': 800}, device_scale_factor=1)
        context.add_init_script("if(!sessionStorage.getItem('huntBossTest')){sessionStorage.setItem('huntBossTest','1');localStorage.clear()}"
                                "localStorage.setItem('ar_q','low');localStorage.setItem('ar_mute','1');localStorage.setItem('ar_snd','2')")
        page = context.new_page(); page.set_default_timeout(240000)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.route('**/favicon.ico', lambda route: route.fulfill(status=204))
        ready(page, origin)
        hunt(page)
        three = page.evaluate('!!(R3&&R3.ok)')

        # ---- the first meeting: the full cutscene, the world still ----
        enter = page.evaluate(ENTER, 'magma')
        assert enter and enter['st'] == 'intro' and enter['full'] and enter['R'] == 420, enter
        still = page.evaluate("""() => {const g=gameT,me=ME(),x=me.x,f=ArenaHuntBoss.mine();const t0=f.t;
          for(let i=0;i<30;i++)hostUpdate(1/30);f.t=f.T*.5;const c=ArenaHuntBoss.cine(),m=f.m;
          const side=Math.atan2(me.x-m.x,me.y-m.y);
          return {frozen:gameT===g&&me.x===x,dt:+(f.t-t0).toFixed(2),seen:ArenaHunt.state.seen.magma,faces:m.fx*(me.x-m.x)+m.fy*(me.y-m.y)>0,
            cam:{yaw:c.yaw,side:Math.abs(Math.atan2(Math.sin(c.yaw-side),Math.cos(c.yaw-side))),el:c.el,k:c.k,lift:c.lift,want:HUNTB.CAM.magma*HUNTB.CAMD/((camNear?.76:1)*1060),
              toBoss:Math.round(Math.hypot(c.x-m.x,c.y-m.y))}}}""")
        assert still['frozen'] and still['seen'] == 1 and still['faces'], still
        # at the boss: from the hero's side (give or take the slow circle), low, as near as the boss is tall, looking up its body
        cam = still['cam']
        assert cam['side'] < .3 and cam['el'] < .8 and abs(cam['k'] - cam['want']) < 1e-6 and cam['lift'] > 20 and cam['toBoss'] < 5, still
        page.wait_for_function("document.querySelector('.hunt-cine.on .hunt-cine-card.on .hunt-cine-name')?.textContent==='ไททันลาวา'", polling=100)
        assert page.locator('.hunt-cine-title').inner_text() == 'ผู้พิทักษ์แดนเถ้าถ่าน'
        page.wait_for_timeout(500)
        shot(page, 'cine-th')
        page.keyboard.press('x')
        page.wait_for_function("ArenaHuntBoss.mine()&&ArenaHuntBoss.mine().st==='fight'", polling=50)
        fight = page.evaluate("""() => {const f=ArenaHuntBoss.mine();return {aggro:f.m.aggro===ME(),cine:ArenaHuntBoss.cine(),music:ArenaHunt.bossFight()}}""")
        assert fight['aggro'] and fight['cine'] is None and fight['music'], fight
        page.wait_for_function("document.querySelector('.hunt-bossbar.on .hunt-bossbar-name')?.textContent==='ไททันลาวา'&&!document.querySelector('.hunt-cine.on')", polling=100)
        if three:
            page.wait_for_function('ArenaHuntBoss.drawn.walls===1', polling=100)

        # ---- the mist: nobody walks out ----
        mist = page.evaluate("""() => {const me=ME(),f=ArenaHuntBoss.mine();f.m.stunT=60;me.x=f.x+f.R+300;me.y=f.y;hostUpdate(1/30);
          return {d:Math.hypot(me.x-f.x,me.y-f.y),R:f.R,r:me.r}}""")
        assert mist['d'] <= mist['R'] - mist['r'] - 3, mist

        # ---- the roll ----
        roll = page.evaluate("""() => {const me=ME(),f=ArenaHuntBoss.mine();f.m.stunT=60;me.sta=100;me.dgcd=0;me.dash=null;me.rollT=0;CUR.dodge();
          const hp=me.hp,took=dealDamage(me,400,'p',f.m),after=me.hp,sta=me.sta,dash=!!me.dash,rolling=me.rollT>0;
          me.dash=null;me.dgcd=0;me.sta=5;CUR.dodge();const tired=!me.dash;
          me.sta=0;me.staT=gameT;let S=.5;""" + STEP + """const rest=me.sta;S=1.5;""" + STEP + """
          return {took,kept:after===hp,sta,dash,rolling,tired,rest,back:me.sta}}""")
        assert roll['dash'] and roll['rolling'] and roll['kept'] and roll['sta'] == 72, roll
        assert roll['tired'] and roll['rest'] == 0 and roll['back'] > 20, roll

        # ---- the swing winds up with a sector under it ----
        wind = page.evaluate("""() => {const me=ME(),f=ArenaHuntBoss.mine(),m=f.m;m.stunT=0;m.fw=null;m.atkCd=0;m.busyT=0;
          const a=Math.atan2(me.y-m.y,me.x-m.x);me.x=m.x+Math.cos(a)*(m.r+me.r+8);me.y=m.y+Math.sin(a)*(m.r+me.r+8);me.hp=me.maxHp;
          for(let i=0;i<90&&!m.fw;i++)hostUpdate(1/30);return m.fw?{T:m.fw.T,ang:m.fw.ang}:null}""")
        assert wind and wind['T'] >= .8 - 1e-9, wind
        if three:
            page.wait_for_function('ArenaHuntBoss.drawn.sectors>=1', polling=30)
        shot(page, 'fight-th')

        # ---- falling inside ----
        # the banner is held long for its picture (a headless frame takes about a second), then given back its 3.6 s
        fall = page.evaluate("""() => {HUNTB.BANNER=60;const me=ME(),f=ArenaHuntBoss.mine(),m=f.m;m.hp=m.maxHp*.4;m.x=m.home.x+150;kill(me,m);hostUpdate(1/30);
          return {fight:!!ArenaHuntBoss.mine(),hp:m.hp===m.maxHp,home:Math.hypot(m.x-m.home.x,m.y-m.home.y)<1,aggro:!!m.aggro,banner:ArenaHuntBoss.banner&&!ArenaHuntBoss.banner.won}}""")
        assert not fall['fight'] and fall['hp'] and fall['home'] and not fall['aggro'] and fall['banner'], fall
        page.wait_for_function("document.querySelector('.hunt-banner.on.died .hunt-banner-text')?.textContent==='สิ้นชีพ'", polling=50)
        page.wait_for_function(BANNER_SEEN, polling=50)
        shot(page, 'died-th')
        page.evaluate('HUNTB.BANNER=3.6')
        fall.update(page.evaluate("""() => {const me=ME();me.bag[0]=0;let S=HUNT.REVIVE+2.2;""" + STEP + """
          let v=WD.villages[0];for(const q of WD.villages)if(dist(q,me)<dist(v,me))v=q;
          return {alive:!me.dead,inVillage:dist(me,v)<(v.r||400),flasks:me.bag[0],want:ArenaHuntBoss.flasks()}}"""))
        assert fall['alive'] and fall['inVillage'] and fall['flasks'] == fall['want'] == 3, fall
        if three:
            page.wait_for_function('ArenaHuntBoss.drawn.walls===0', polling=100)

        # ---- the second meeting is the short card; beating the boss ----
        again = page.evaluate(ENTER, 'magma')
        assert again and again['st'] == 'intro' and not again['full'], again
        won = page.evaluate("""() => {const f=ArenaHuntBoss.mine();let S=HUNTB.SHORT+.1;""" + STEP + """const st=f.st;HUNTB.BANNER=60;
          kill(f.m,ME());hostUpdate(1/30);ArenaHunt.save();const kept=JSON.parse(localStorage.getItem('ar_hunt'));
          return {st,fight:!!ArenaHuntBoss.mine(),beat:ArenaHunt.state.beat.magma,flasks:ArenaHuntBoss.flasks(),seen:kept.seen,banner:ArenaHuntBoss.banner&&ArenaHuntBoss.banner.won}}""")
        assert won['st'] == 'fight' and not won['fight'] and won['beat'] == 1 and won['flasks'] == 4 and won['seen'] == {'magma': 1} and won['banner'], won
        page.wait_for_function("document.querySelector('.hunt-banner.on.won .hunt-banner-text')?.textContent==='ปราบสำเร็จ'", polling=50)
        page.wait_for_function(BANNER_SEEN, polling=50)
        shot(page, 'won-th')
        page.evaluate('HUNTB.BANNER=3.6')
        out['first'] = {'still': still, 'roll': roll, 'wind': wind, 'fall': fall, 'won': won}

        # ---- English ----
        page.locator('#huntQuit').click()
        page.wait_for_function("state==='menu'", polling=100)
        ready(page, origin, '?lang=en')
        hunt(page)
        enter = page.evaluate(ENTER, 'titan')
        assert enter and enter['full'] and enter['key'] == 'titan', enter
        page.evaluate("ArenaHuntBoss.mine().t=ArenaHuntBoss.mine().T*.5")
        page.wait_for_function("document.querySelector('.hunt-cine.on .hunt-cine-card.on')", polling=50)
        page.wait_for_timeout(400)
        cine = page.evaluate("document.querySelector('.hunt-cine').innerText")
        shot(page, 'cine-en')
        page.keyboard.press('x')
        page.wait_for_function("document.querySelector('.hunt-bossbar.on')", polling=50)
        bar = page.evaluate("document.querySelector('.hunt-bossbar').innerText")
        page.evaluate("(()=>{const f=ArenaHuntBoss.mine();kill(ME(),f.m);hostUpdate(1/30)})()")
        page.wait_for_function("document.querySelector('.hunt-banner.on')", polling=50)
        ban = page.evaluate("document.querySelector('.hunt-banner').innerText")
        english = {'cine': cine, 'bar': bar, 'banner': ban}
        thai = [k for k, v in english.items() if any('฀' <= ch <= '๿' for ch in v)]
        assert not thai and 'Ancient Lava Titan' in cine and 'Keeper of the Lava Castle' in cine and 'Skip' in cine, english
        assert 'You died' in ban, english
        out['english'] = english

        # ---- a phone in landscape ----
        phone = browser.new_context(viewport={'width': 844, 'height': 390}, is_mobile=True, has_touch=True, device_scale_factor=1,
                                    user_agent='Mozilla/5.0 (Linux; Android 14) Mobile')
        phone.add_init_script("localStorage.setItem('ar_q','low');localStorage.setItem('ar_mute','1')")
        mobile = phone.new_page(); mobile.set_default_timeout(240000)
        mobile.on('pageerror', lambda e: errors.append(str(e)))
        ready(mobile, origin)
        mobile.locator('#huntBtn').tap()
        mobile.wait_for_selector('#huntDialog[open]')   # the online world first (arena-mmo.js); "เล่นคนเดียว" plays here
        mobile.locator('#huntGo').tap()
        mobile.wait_for_function("state==='play'&&document.getElementById('loading').classList.contains('hidden')", polling=200)
        assert mobile.evaluate(ENTER, 'titan')['full']
        mobile.wait_for_function("document.querySelector('.hunt-cine.on')", polling=50)
        # the name card stays small and low, under the boss
        mobile.evaluate("ArenaHuntBoss.mine().t=ArenaHuntBoss.mine().T*.5")
        mobile.wait_for_function("document.querySelector('.hunt-cine.on .hunt-cine-card.on')", polling=50)
        mobile.wait_for_timeout(700)
        card = mobile.evaluate("""(()=>{const r=document.querySelector('.hunt-cine-card').getBoundingClientRect();
          return {t:r.top,b:r.bottom,h:innerHeight,font:parseFloat(getComputedStyle(document.querySelector('.hunt-cine-name')).fontSize)}})()""")
        assert card['t'] > card['h'] * .55 and card['b'] < card['h'] * .9 and card['font'] <= 30, card
        shot(mobile, 'cine-phone')
        mobile.locator('.hunt-skip').tap()
        mobile.wait_for_function("document.querySelector('.hunt-bossbar.on')", polling=50)
        mobile.wait_for_timeout(400)
        box = mobile.evaluate("""(()=>{const r=document.querySelector('.hunt-bossbar').getBoundingClientRect(),s=UI.s;
          const frame=SAFE.l+6+Math.min(Math.max(W*.3,196*s),270*s),g=document.getElementById('arenaGold').getBoundingClientRect();
          return {l:r.left,r:r.right,t:r.top,b:r.bottom,w:innerWidth,h:innerHeight,frame,gold:g.width?g.left:innerWidth}})()""")
        # a phone's bottom is all buttons: the bar sits at the top, clear of the hero frame on the left and the coins on the right
        assert box['l'] >= 0 and box['r'] <= box['w'] and box['b'] <= box['h'] and box['t'] < 40, box
        assert box['l'] >= box['frame'] and box['r'] <= box['gold'], box
        shot(mobile, 'fight-phone')
        out['phone'] = {'bar': box, 'card': card}
        phone.close()
        browser.close()
    assert not errors, errors
    print(json.dumps({'ok': 1, 'three': three, 'shots': str(SHOTS), 'phone': out['phone']}, ensure_ascii=False))


if __name__ == '__main__':
    main()
