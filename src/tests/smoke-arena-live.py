"""Publishing game data live from the World Editor, through the Cloudflare server under wrangler dev.

  · the back office API publishes a version: /mp/ping names it (pv), /mp/project/<v> serves it
  · a player's page loads it once the game is ready (weapon names in the menu change) and keeps a copy
  · a quick match the server runs is built from it: the start names it and the player's hero has its health
  · the World Editor (unlocked with the same passphrase as the admin password) is signed in to the server without asking,
    shows what publishing its draft would change, publishes a new version, and switches players back to an older one
  · the back office as tabs in the same game manager (admin-dash.js): overview numbers and charts, the live room with the
    game data version it plays, an announcement, online settings (saving them keeps the published version), the stats; the
    tabs stop asking the server once the manager closes; signing out and back in; every text has its English version
  · switching to the game's own data: the next page load uses the build again and forgets its copy
Run: WRANGLER=/path/to/wrangler python3 src/tests/smoke-arena-live.py
"""
from pathlib import Path
import importlib.util
import json
import shutil
import subprocess
import tempfile
import urllib.request

from playwright.sync_api import sync_playwright

spec = importlib.util.spec_from_file_location('cloud', Path(__file__).with_name('smoke-arena-cloud.py'))
cloud = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cloud)
PW = 'test-admin-pass-123'
SHOTS = __import__('os').environ.get('SHOTS')   # a folder for screenshots of the game manager (not committed)
SRC = Path(__file__).resolve().parents[1]
V1 = {'version': 2, 'seed': None, 'kinds': {}, 'spawns': {}, 'meteor': {}, 'layout': {},
      'tuning': {'heroes.base.hp': 1234, 'weapons.sword.n': 'ดาบทดสอบ'}}


def api(base, path, body=None):
    req = urllib.request.Request(base + path, data=json.dumps(body).encode() if body is not None else None,
                                 headers={'Authorization': 'Bearer ' + PW, 'Content-Type': 'application/json'}, method='POST' if body is not None else 'GET')
    with cloud.OPENER.open(req, timeout=10) as r:
        return json.load(r)


def get(base, path):
    with cloud.OPENER.open(base + path, timeout=10) as r:
        return json.load(r)


def main():
    report, errors = {}, []
    state = Path(tempfile.mkdtemp(prefix='arena-live-'))
    gate = state / 'editor.html'
    subprocess.run(['node', str(SRC / 'tools/pack-editor.mjs'), '--test-output', str(gate)], input=PW, text=True, check=True)
    srv = cloud.Server(state, ['--var', 'ADMIN_PASSWORD:' + PW])
    report['serverStart'] = srv.start()
    try:
        # --- publish through the API ---
        assert api(srv.base, '/mp/admin/project') == {'current': 0, 'list': []}
        r = api(srv.base, '/mp/admin/project', {'data': V1, 'note': 'ทดสอบ'})
        assert r['v'] == 1 and r['pv'] == 1, r
        assert get(srv.base, '/mp/ping').get('pv') == 1
        assert get(srv.base, '/mp/project/1') == V1
        lst = api(srv.base, '/mp/admin/project')
        assert lst['current'] == 1 and lst['list'][0]['note'] == 'ทดสอบ' and lst['list'][0]['size'] > 50, lst

        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path=shutil.which('chromium') or None,
                                                 args=['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
            context = browser.new_context(viewport={'width': 1200, 'height': 760})
            context.route('**/favicon.ico', lambda route: route.fulfill(status=204))

            def open_page():
                page = context.new_page()
                page.set_default_timeout(180000)
                page.on('pageerror', lambda e: errors.append(str(e)))
                page.add_init_script(cloud.INIT % json.dumps('Alpha'))
                page.goto(srv.base + '/', wait_until='domcontentloaded', timeout=180000)
                page.wait_for_function('window.MoonfallLoading&&MoonfallLoading.isReady()', polling=200)
                return page

            # --- a player's page: the published data, kept for next time ---
            page = open_page()
            page.wait_for_function("ArenaProject.liveVersion()===1&&WEAPONS.sword.n==='ดาบทดสอบ'", polling=200, timeout=30000)
            assert page.evaluate("JSON.parse(localStorage.getItem('ar_live')).v") == 1

            # --- a server-run quick match is built from it ---
            page.evaluate("$('qmBtn').click()")
            page.wait_for_function("state==='play'&&WD&&ME()&&net.lastN>10", polling=200, timeout=120000)
            hp = page.evaluate("ME().maxHp")
            assert hp == 1234, hp
            report['matchHeroMaxHp'] = hp
            page.close()

            # --- the World Editor: one passphrase signs in to the server too ---
            context.route('**/editor.html*', lambda route: route.fulfill(path=str(gate), content_type='text/html; charset=utf-8'))
            tab = context.new_page()
            tab.on('pageerror', lambda e: errors.append('editor: ' + str(e)))
            tab.set_default_timeout(180000)
            tab.goto(srv.base + '/editor.html')
            tab.fill('#password', PW)
            tab.click('#unlock')
            tab.wait_for_selector('iframe')
            ed = tab.locator('iframe').element_handle().content_frame()
            ed.wait_for_function("typeof state!=='undefined'&&state==='editor'", polling=200, timeout=180000)
            assert ed.evaluate("ArenaProject.read().tuning['heroes.base.hp']") == 1234, 'the draft starts from what players have'
            # a draft with one more change, through the editor's own JSON import
            draft = dict(V1, tuning=dict(V1['tuning'], **{'heroes.base.mp': 333, 'loot.chest.w.4': 40, 'skills.axe.1.use': 'storm.2'}))
            f = state / 'draft.json'
            f.write_text(json.dumps(draft, ensure_ascii=False))
            ed.set_input_files('#edFile', str(f))
            ed.wait_for_function("ArenaEditor&&document.getElementById('edStatus').textContent.length>0", polling=200)
            ed.click('#edPublish')
            ed.wait_for_function("$('edManager').open&&!document.querySelector('[data-mpage=publish]').hidden&&$('edDiff').children.length>0", polling=200, timeout=20000)
            assert ed.evaluate("$('edManagerWho').textContent.length>0"), 'signed in without asking'
            diff = ed.evaluate("[...$('edDiff').children].map(li=>li.textContent)")
            assert len(diff) == 3 and '333' in diff[0] and diff[1] == 'กล่องสมบัติ · อาวุธ · SSR2 → 40', diff
            # a slot's skill reads by name: from the axe's own E to the storm staff's R
            names = ed.evaluate("[SK.axe[1].n,SK.storm[2].n]")
            assert 'ช่องนี้ใช้สกิลของ' in diff[2] and diff[2].index(names[0]) < diff[2].index('→') < diff[2].index(names[1]), diff[2]
            report['diff'] = diff
            if SHOTS:
                tab.screenshot(path=str(Path(SHOTS) / 'manager-publish.png'))
            ed.fill('#edPublishNote', 'เพิ่มมานา')
            ed.click('#edPublishGo')
            ed.wait_for_function("$('edManagerStatus').dataset.tone==='ok'", polling=200, timeout=20000)
            lst = api(srv.base, '/mp/admin/project')
            assert lst['current'] == 2 and lst['list'][0]['note'] == 'เพิ่มมานา', lst
            assert ed.evaluate("ArenaProject.liveVersion()") == 2
            assert ed.evaluate("$('edDiff').children.length") == 0 and ed.evaluate("!$('edDiffNone').hidden")
            assert ed.evaluate("!localStorage.getItem(ArenaProject.storageKey)"), 'Solo follows the published version'
            if SHOTS:
                tab.screenshot(path=str(Path(SHOTS) / 'manager-published.png'))
            rows = ed.evaluate("[...$('edVersions').children].map(d=>d.textContent)")
            assert len(rows) == 3 and 'ผู้เล่นใช้อยู่' in rows[0], rows
            # back to version 1 from the history
            tab.on('dialog', lambda d: d.accept())
            ed.locator('.ed-version').nth(1).locator('button', has_text='ใช้เวอร์ชันนี้').click()
            ed.wait_for_function("$('edManagerStatus').dataset.tone==='ok'&&ArenaProject.liveVersion()===1", polling=200, timeout=20000)
            assert api(srv.base, '/mp/admin/project')['current'] == 1

            # --- the back office tabs in the same manager ---
            def shot(name):
                if SHOTS:
                    tab.screenshot(path=str(Path(SHOTS) / name))
            ed.click('[data-mtab=overview]')
            ed.wait_for_function("$('edManager').classList.contains('ed-wide')&&!document.querySelector('[data-mpage=dash]').hidden"
                                 "&&document.querySelectorAll('#adm-cOnline svg .hit').length===48&&$('adm-kData').textContent.includes('1')", polling=200, timeout=20000)
            assert ed.evaluate("$('adm-mReq').textContent.includes('/ 100,000')&&$('adm-rooms').closest('[data-ad]').hidden")
            assert ed.evaluate("$('edManagerStatus').textContent.includes('อัปเดต')")
            shot('manager-overview.png')
            # a player waiting in a quick-match lobby: the room shows with the game data it plays, and hears the announcement
            player = open_page()
            player.evaluate("$('qmBtn').click()")
            player.wait_for_function("net.mode==='client'&&net.srvRoom&&!net.jw&&net.lobby.length===1", polling=100, timeout=60000)
            code = player.evaluate('net.code')
            ed.click('[data-mtab=rooms]')
            ed.wait_for_function(f"[...document.querySelectorAll('#adm-rooms tr')].some(t=>t.textContent.includes('{code}')&&t.textContent.includes('Alpha')&&t.textContent.includes('เวอร์ชัน 1'))", polling=200, timeout=30000)
            assert ed.evaluate("$('adm-hourly').hidden&&!$('adm-annText').closest('[data-ad]').hidden")
            ed.fill('#adm-annText', 'ทดสอบจากตัวจัดการเกม')
            ed.click('#adm-annBtn')
            ed.wait_for_function("$('adm-annMsg').textContent.includes('1 คน')", polling=200, timeout=20000)
            player.wait_for_function("(announce&&announce.txt.includes('ทดสอบจากตัวจัดการเกม'))||$('lobbyMsg').textContent.includes('ทดสอบจากตัวจัดการเกม')", polling=100, timeout=20000)
            shot('manager-rooms.png')
            # the room's controls (part 4): its player for kick / ban; in the lobby a command says the match has not started
            ed.click(f"#adm-rooms button[data-ctl='{code}']")
            ed.wait_for_function("!$('adm-ctl').hidden&&$('adm-ctlPlayers').textContent.includes('Alpha')", polling=200, timeout=20000)
            ed.click("#adm-ctl button[data-cmd=supply]")
            ed.wait_for_function("$('adm-ctlMsg').textContent.includes('ไม่ได้อยู่ระหว่างแมตช์')", polling=200, timeout=20000)
            shot('manager-control.png')
            player.close()
            ed.click('[data-mtab=online]')
            ed.wait_for_function("$('adm-wait').value==='30'&&!$('adm-saveBtn').closest('[data-ad]').hidden", polling=200, timeout=20000)
            ed.fill('#adm-wait', '20')
            ed.click('#adm-saveBtn')
            ed.wait_for_function("$('adm-saveMsg').textContent.includes('บันทึกแล้ว')", polling=200, timeout=20000)
            cfg = api(srv.base, '/mp/admin/state')['cfg']
            assert cfg['wait'] == 20 and cfg['pv'] == 1, cfg
            shot('manager-online.png')
            ed.click('[data-mtab=stats]')
            ed.wait_for_function("$('adm-rankInfo').textContent.includes('สัปดาห์')&&$('adm-wInfo').textContent.includes('แมตช์')", polling=200, timeout=20000)
            shot('manager-stats.png')
            # closing the manager stops the asking; opening it again starts it
            ed.click('#edManagerClose')
            assert ed.evaluate("!ArenaEditor.manager.dash.running")
            ed.click('#edManagerBtn')
            ed.wait_for_function("ArenaEditor.manager.dash.running&&ArenaEditor.manager.tab==='stats'", polling=200, timeout=20000)
            # signing out, then in again with the admin password
            ed.click('#edManagerOut')
            ed.wait_for_function("!document.querySelector('[data-mpage=login]').hidden&&!sessionStorage.getItem('arAdmin')&&!ArenaEditor.manager.dash.running", polling=200, timeout=20000)
            ed.fill('#edManagerPw', PW)
            ed.click('#edManagerLogin button[type=submit]')
            ed.wait_for_function("document.querySelector('[data-mpage=login]').hidden&&ArenaEditor.manager.dash.running", polling=200, timeout=20000)
            ed.click('#edManagerClose')
            # every text of the back office views has its English version
            thai = ed.evaluate("""()=>{const d=document.createElement('div');d.id='enCheck';document.body.append(d);
              installAdminDash({root:d,prefix:'en-',t:(th,en)=>en,call:async()=>({})});
              const out=[...d.querySelectorAll('*')].flatMap(e=>[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.data)
                .concat(['placeholder','aria-label','title'].map(a=>e.getAttribute(a)||''))).filter(x=>/[\u0e00-\u0e7f]/.test(x));
              d.remove();return out}""")
            assert not thai, thai
            report['managerTabs'] = ['overview', 'rooms', 'online', 'stats']
            tab.close()

            # --- back to the game's own data: the next visit uses the build and drops its copy ---
            assert api(srv.base, '/mp/admin/project/use', {'v': 0})['pv'] == 0
            page = open_page()
            page.wait_for_function("CfT.base!==null&&ArenaProject.liveVersion()===0&&!localStorage.getItem('ar_live')", polling=200, timeout=30000)
            assert page.evaluate("WEAPONS.sword.n") != 'ดาบทดสอบ'
            assert not errors, errors
            browser.close()
    finally:
        srv.stop()
    print(json.dumps(report, ensure_ascii=False))


if __name__ == '__main__':
    main()
