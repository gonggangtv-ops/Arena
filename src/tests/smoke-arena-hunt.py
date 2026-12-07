"""The Boss Hunt (src/arena-hunt.js), part 1: alone, with a hero kept in the browser.

Runs the real index.html over HTTP and drives it like a player (the menu card, the dialog, the tracker's leave button):
  · a first hunt: one hero, on one side, no sky drop, no storm, the level cap of a kept hero, the main village, the five
    bosses tagged with the strength HUNT gives them, the tracker; the hero is kept on its first frame
  · what is kept: level, xp, skill points and ranks, bonuses, both weapons with their traits and runes, armour, bag, coins,
    the special skill; a boss beaten counts once and moves the tracker on; monsters grow with the hero's level
  · falling: no end screen, nothing dropped, up again after HUNT.REVIVE in the village nearest to where the hero fell
  · leaving saves; the menu card shows the hero; after a reload the dialog continues it, in the village it was saved in
  · a battle royale after a hunt is a battle royale (32 heroes, the sky drop, the level cap of a match, no tracker)
  · a new hero asks twice and keeps the old one in ar_hunt_prev; a broken save is no hero
  · the World Editor's game data reaches the hunt (catalog entries hunt.*)
  · English: the tracker, the dialog, the menu card and the status lines read without Thai (names aside)
  · the menu card opens the dialog every time (the online world first, arena-mmo.js); "เล่นคนเดียว" plays the hero kept here
  · a phone in landscape: the tracker shows the tracked boss only, inside the screen
Screenshots go to a temporary folder (printed at the end). Run: python3 src/tests/smoke-arena-hunt.py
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
SHOTS = Path(tempfile.mkdtemp(prefix='arena-hunt-'))
THAI = r'/[฀-๿]/'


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
    page.wait_for_function("document.querySelector('#huntBtn .arena-action-description')", polling=100)


def playing(page):
    page.wait_for_function("state==='play'&&document.getElementById('loading').classList.contains('hidden')", polling=200)


def shot(page, name):
    page.screenshot(path=str(SHOTS / (name + '.png')))


def desc(page):
    return page.evaluate("document.querySelector('#huntBtn .arena-action-description').textContent")


def solo(page, tap=False):
    """The card opens the dialog (the online world first, arena-mmo.js); its offline "เล่นคนเดียว" starts or continues the hero."""
    (page.locator('#huntBtn').tap if tap else page.locator('#huntBtn').click)()
    page.wait_for_selector('#huntDialog[open]')
    (page.locator('#huntGo').tap if tap else page.locator('#huntGo').click)()


def main():
    server = Server(('127.0.0.1', 0), partial(Files, directory=str(SITE)))
    Thread(target=server.serve_forever, daemon=True).start()
    origin = f'http://127.0.0.1:{server.server_port}'
    out = {}
    with sync_playwright() as p:
        browser = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'])
        context = browser.new_context(viewport={'width': 1280, 'height': 800}, device_scale_factor=1)
        context.add_init_script("if(!sessionStorage.getItem('huntTest')){sessionStorage.setItem('huntTest','1');localStorage.clear()}"
                                "localStorage.setItem('ar_q','low');localStorage.setItem('ar_mute','1');localStorage.setItem('ar_snd','2')")
        page = context.new_page(); page.set_default_timeout(240000)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.route('**/favicon.ico', lambda route: route.fulfill(status=204))

        # ---- a first hunt ----
        ready(page, origin)
        assert desc(page) == 'MMORPG · เก็บเวลไปเรื่อยๆ · บอส 5 ตัว', desc(page)
        shot(page, 'menu-th')
        solo(page)
        playing(page)
        first = page.evaluate("""() => {const me=ME(),main=WD.villages.find(v=>v.main)||WD.villages[0];
          const tags={};for(const u of units)if(u.hb){tags[u.hb]=tags[u.hb]||[];tags[u.hb].push([u.hk,u.scale])}
          return {hunt:MC.hunt,heroes:units.filter(u=>u.hero).length,drop:DROP.st,zone:zone.st,MAXL,team:me.team,lvl:me.lvl,
            fromMain:Math.round(dist(me,main)),tags,want:Object.fromEntries(HUNT.BOSS.map(B=>[B.key,B.k])),
            panel:document.getElementById('huntPanel').classList.contains('on'),rows:document.querySelectorAll('#huntPanel .hunt-boss').length,
            target:document.querySelector('#huntPanel .hunt-boss.target')?.dataset.key,status:ArenaHunt.status(me),line:ArenaHunt.line(me)}}""")
        assert first['hunt'] == 1 and first['heroes'] == 1 and first['drop'] == 'off' and first['zone'] == 'done', first
        assert first['MAXL'] == 30 and first['team'] == 1 and first['lvl'] == 1 and first['fromMain'] < 900, first
        assert set(first['tags']) == set(first['want']), first
        for key, k in first['want'].items():
            assert all(abs(a - k) < 1e-9 and abs(b - k) < 1e-9 for a, b in first['tags'][key]), (key, first['tags'][key])
        # how many Lava Titans the Ashen Wastes hold depends on the map (1 to 4); every other boss is one
        assert len(first['tags']['magma']) >= 1 and all(len(first['tags'][k]) == 1 for k in first['want'] if k != 'magma'), first['tags']
        assert first['panel'] and first['rows'] == 5 and first['target'] == 'magma', first
        assert first['status'].startswith('⚔️ บอส 0/5') and 'ไททันลาวา' in first['line'], first
        page.wait_for_function("!!localStorage.getItem('ar_hunt')", polling=100)
        kept = page.evaluate("JSON.parse(localStorage.getItem('ar_hunt'))")
        assert kept['v'] == 1 and kept['lvl'] == 1 and kept['bag'] == [1, 1, 0, 0] and kept['beat'] == {}, kept
        shot(page, 'hunt-th')
        out['first'] = first

        # ---- what is kept ----
        page.evaluate("""() => {const me=ME();me.lvl=12;me.xp=50;me.pts=3;me.skl=[3,2,1];me.dmgB=.1;me.hpB=.05;
          me.wk='sword';me.wt=2;me.wv=(3|5<<3|2<<7);me.wk2='bow';me.wt2=1;me.wv2=1;me.at=2;me.gold=777;me.bag=[3,2,1,0];me.xs=2;me.xl=2;recalc(me,true);
          if(!ArenaHunt.save())throw Error('no save')}""")
        kept = page.evaluate("JSON.parse(localStorage.getItem('ar_hunt'))")
        assert [kept[k] for k in ('lvl', 'xp', 'pts', 'skl', 'wk', 'wt', 'wv', 'wk2', 'wt2', 'wv2', 'at', 'gold', 'bag', 'xs', 'xl')] == \
            [12, 50, 3, [3, 2, 1], 'sword', 2, 3 | 5 << 3 | 2 << 7, 'bow', 1, 1, 2, 777, [3, 2, 1, 0], 2, 2], kept
        assert kept['b'][0] == 0.1 and kept['b'][2] == 0.05, kept['b']

        # a boss beaten counts once and moves the tracker on; monsters grow with the hero's level
        beat = page.evaluate("""() => {const me=ME(),m=units.find(u=>u.hb==='magma'&&!u.dead);kill(m,me);const one=JSON.parse(localStorage.getItem('ar_hunt'));
          m.dead=false;m.hp=m.maxHp;kill(m,me);const two=JSON.parse(localStorage.getItem('ar_hunt'));   // the same titan, back again
          const p12=ArenaHunt.power();me.lvl=18;const p18=ArenaHunt.power(),mp=mobPow(99999);me.lvl=12;
          return {one:one.beat,kills:two.kills,mk:two.mk,tracked:ArenaHunt.tracked().key,line:ArenaHunt.line(me),status:ArenaHunt.status(me),p12,p18,mp,
            need:[needXp(10),needXp(20)]}}""")
        assert beat['one'] == {'magma': 1} and beat['kills'] == {'magma': 2} and beat['mk'] == 2, beat
        assert beat['tracked'] == 'zlord' and 'ราชาซอมบี้' in beat['line'] and beat['status'].startswith('⚔️ บอส 1/5'), beat
        assert abs(beat['p18'] - 4) < 1e-9 and abs(beat['mp'] - 4) < 1e-9 and 1 < beat['p12'] < 4, beat
        assert beat['need'][0] == 90 + 45 * 10 and beat['need'][1] == (90 + 45 * 20) * 1.75, beat
        page.wait_for_timeout(400)
        assert page.evaluate("document.querySelector('#huntPanel .hunt-boss[data-key=magma]').classList.contains('beat')")
        assert page.evaluate("document.querySelector('#huntPanel .hunt-boss.target').dataset.key") == 'zlord'

        # ---- falling ----
        fall = page.evaluate("""() => {const me=ME(),t=units.find(u=>u.hb==='titan');me.x=t.x+300;me.y=t.y;
          let near=0;for(let i=1;i<WD.villages.length;i++)if(dist(WD.villages[i],me)<dist(WD.villages[near],me))near=i;
          const gold=me.gold,wk=me.wk,lvl=me.lvl,items0=items.length;kill(me,t);
          const down={dead:me.dead,huntT:me.huntT,end:!document.getElementById('end').classList.contains('hidden'),items:items.length-items0,state,gameOver};
          for(let i=0;i<Math.ceil((HUNT.REVIVE+.5)*30);i++)hostUpdate(1/30);
          return {down,alive:!me.dead,hp:me.hp===me.maxHp,gold:me.gold===gold,wk:me.wk===wk,lvl:me.lvl===lvl,fromVillage:Math.round(dist(me,WD.villages[near])),
            fromBoss:Math.round(dist(me,t))}}""")
        assert fall['down']['dead'] and fall['down']['huntT'] > 0 and not fall['down']['end'] and fall['down']['items'] == 0, fall
        assert fall['down']['state'] == 'play' and not fall['down']['gameOver'], fall
        assert fall['alive'] and fall['hp'] and fall['gold'] and fall['wk'] and fall['lvl'] and fall['fromVillage'] < 900, fall
        out['fall'] = fall

        # the World Editor's game data reaches the hunt
        tuned = page.evaluate("""() => {const ids=ArenaCatalog.entries.filter(e=>e.group==='hunt').map(e=>e.id);
          const ok=ArenaCatalog.validate({'hunt.rules.MAXL':40,'hunt.queen.rec':26,'hunt.queen.k':1.5});ArenaCatalog.activate(ok);
          const on=[HUNT.MAXL,HUNT.BOSS.find(B=>B.key==='queen').rec,HUNT.BOSS.find(B=>B.key==='queen').k];ArenaCatalog.activate({});
          let bad='';try{ArenaCatalog.validate({'hunt.rules.MAXL':10})}catch(e){bad=e.message}
          return {ids,on,off:[HUNT.MAXL,HUNT.BOSS.find(B=>B.key==='queen').rec],bad}}""")
        assert tuned['ids'] == ['hunt.rules', 'hunt.fight', 'hunt.magma', 'hunt.zlord', 'hunt.titan', 'hunt.overlord', 'hunt.queen'], tuned
        assert tuned['on'] == [40, 26, 1.5] and tuned['off'] == [30, 27] and tuned['bad'], tuned

        # ---- leaving saves; the dialog continues the hero after a reload ----
        page.evaluate("ME().lvl=12;recalc(ME(),true)")
        left = page.evaluate("({gold:ME().gold,xp:Math.round(ME().xp)})")   # the titans paid coins and xp since the last check
        page.locator('#huntQuit').click()
        page.wait_for_function("state==='menu'", polling=100)
        assert not page.evaluate("document.getElementById('huntPanel').classList.contains('on')")
        assert desc(page).startswith('ออฟไลน์ · ') and 'Lv 12 · บอส 1/5' in desc(page), desc(page)
        home = page.evaluate("JSON.parse(localStorage.getItem('ar_hunt')).home")
        ready(page, origin)
        assert desc(page).startswith('ออฟไลน์ · ') and 'Lv 12 · บอส 1/5' in desc(page), desc(page)
        page.locator('#huntBtn').click()
        page.wait_for_selector('#huntDialog[open]')
        assert 'Lv 12 · บอส 1/5 · เล่นไป' in page.locator('#huntSave').inner_text()
        shot(page, 'dialog-th')
        page.locator('#huntGo').click()
        playing(page)
        back = page.evaluate("""home => {const me=ME();return {hunt:MC.hunt,lvl:me.lvl,xp:me.xp,pts:me.pts,skl:me.skl,wk:me.wk,wt:me.wt,wv:me.wv,wk2:me.wk2,at:me.at,
          gold:me.gold,bag:me.bag,xs:me.xs,xl:me.xl,dmgB:me.dmgB,beat:ArenaHunt.state.beat,fromHome:Math.round(dist(me,WD.villages[home])),
          hp:me.hp===me.maxHp,tracked:ArenaHunt.tracked().key}}""", home)
        assert back['hunt'] == 1 and back['lvl'] == 12 and back['skl'] == [3, 2, 1] and back['wk'] == 'sword' and back['wt'] == 2, back
        assert back['wv'] == 3 | 5 << 3 | 2 << 7 and back['wk2'] == 'bow' and back['at'] == 2, back
        assert back['gold'] == left['gold'] > 777 and abs(back['xp'] - left['xp']) <= 1, (back, left)
        # health potions: as saved (3), or topped up in the village to the flasks of part 2 (3 + 1 boss beaten = 4)
        assert back['bag'][0] in (3, 4) and back['bag'][1:] == [2, 1, 0] and back['xs'] == 2 and back['xl'] == 2 and back['dmgB'] == 0.1, back
        assert back['beat'] == {'magma': 1} and back['fromHome'] < 900 and back['hp'] and back['tracked'] == 'zlord', back
        page.locator('#huntQuit').click()
        page.wait_for_function("state==='menu'", polling=100)

        # ---- a battle royale after a hunt ----
        page.locator('#soloBtn').click()
        playing(page)
        br = page.evaluate("({hunt:!!MC.hunt,heroes:units.filter(u=>u.hero).length,MAXL,drop:DROP.st,panel:document.getElementById('huntPanel').classList.contains('on'),"
                           "teams:new Set(units.filter(u=>u.hero).map(u=>u.team)).size})")
        assert not br['hunt'] and br['heroes'] == 32 and br['MAXL'] == 18 and br['drop'] == 'pick' and not br['panel'] and br['teams'] == 32, br
        out['br'] = br

        # ---- a new hero asks twice and keeps the last one ----
        ready(page, origin)
        page.locator('#huntBtn').click()
        page.wait_for_selector('#huntDialog[open]')
        page.locator('#huntNew').click()
        assert page.evaluate('state') == 'menu' and page.locator('#huntWarn').inner_text().startswith('แตะอีกครั้ง')
        page.locator('#huntNew').click()
        playing(page)
        renew = page.evaluate("({lvl:ME().lvl,wk:ME().wk,prev:JSON.parse(localStorage.getItem('ar_hunt_prev')).lvl,beat:ArenaHunt.state.beat})")
        assert renew == {'lvl': 1, 'wk': None, 'prev': 12, 'beat': {}}, renew
        page.wait_for_function("JSON.parse(localStorage.getItem('ar_hunt')||'{}').lvl===1", polling=100)

        # a broken save is no hero: the card says so and the button starts a new one at once (leave first: a hunt in play is saved
        # again when the page goes)
        page.locator('#huntQuit').click()
        page.wait_for_function("state==='menu'", polling=100)
        page.evaluate("localStorage.setItem('ar_hunt','{broken')")
        ready(page, origin)
        assert desc(page) == 'MMORPG · เก็บเวลไปเรื่อยๆ · บอส 5 ตัว', desc(page)
        solo(page)
        playing(page)
        assert page.evaluate("ME().lvl===1&&MC.hunt===1")

        # ---- English ----
        ready(page, origin, '?lang=en')
        page.locator('#huntBtn').click()
        page.wait_for_selector('#huntDialog[open]')
        english = page.evaluate(f"""() => {{const thai={THAI},plain=el=>{{const c=el.cloneNode(true);c.querySelectorAll('[translate=no]').forEach(n=>n.remove());return c.innerText}};
          return {{dialog:plain(document.getElementById('huntDialog')),card:plain(document.getElementById('huntBtn'))}}}}""")
        page.locator('#huntGo').click()
        playing(page)
        page.wait_for_timeout(500)
        english.update(page.evaluate("""() => {const me=ME();
          return {panel:document.getElementById('huntPanel').innerText,status:ArenaLanguage.text(ArenaHunt.status(me)),line:ArenaLanguage.text(ArenaHunt.line(me)),
            fell:ArenaLanguage.text('💀 คุณล้มลง · ฟื้นที่หมู่บ้านใน 6 วิ'),beat:ArenaLanguage.text('⚔️ ราชินีหิมะ พ่ายแพ้! · ปราบแล้ว 5/5')}}"""))
        thai = [k for k, v in english.items() if any('฀' <= ch <= '๿' for ch in v)]
        assert not thai, (thai, english)
        assert 'Boss Hunt' in english['panel'] and 'Offline' in english['card'] and 'Online World' in english['dialog'], english
        shot(page, 'hunt-en')
        out['english'] = english

        # ---- a phone in landscape ----
        phone = browser.new_context(viewport={'width': 844, 'height': 390}, is_mobile=True, has_touch=True, device_scale_factor=1,
                                    user_agent='Mozilla/5.0 (Linux; Android 14) Mobile')
        phone.add_init_script("localStorage.setItem('ar_q','low');localStorage.setItem('ar_mute','1')")
        mobile = phone.new_page(); mobile.set_default_timeout(240000)
        mobile.on('pageerror', lambda e: errors.append(str(e)))
        ready(mobile, origin)
        solo(mobile, tap=True)
        playing(mobile)
        mobile.wait_for_timeout(600)
        layout = mobile.evaluate("""() => {const p=document.getElementById('huntPanel').getBoundingClientRect(),g=document.getElementById('arenaGold')?.getBoundingClientRect();
          const shown=[...document.querySelectorAll('#huntPanel .hunt-boss')].filter(r=>getComputedStyle(r).display!=='none').map(r=>r.dataset.key);
          return {left:p.left,right:p.right,top:p.top,bottom:p.bottom,w:innerWidth,h:innerHeight,shown,goldBottom:g?g.bottom:0}}""")
        assert layout['shown'] == ['magma'] and layout['left'] >= 0 and layout['right'] <= layout['w'] and layout['bottom'] <= layout['h'], layout
        assert layout['top'] >= layout['goldBottom'], layout
        shot(mobile, 'hunt-phone')
        out['phone'] = layout
        phone.close()
        browser.close()
    assert not errors, errors
    print(json.dumps({'ok': 1, 'shots': str(SHOTS), **{k: out[k] for k in ('br', 'phone')}}, ensure_ascii=False))


if __name__ == '__main__':
    main()
