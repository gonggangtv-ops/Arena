"""Phone smoothness (arena-perf.js, Arena index): mobile LOD, chests and tomb shells culled, the ~60 fps cap and the render-scale
governor, on a phone profile (Android UA, 915x412 at 2.625, auto quality = low); a desktop profile keeps full detail and no cap.
Serves app/src/main/assets over HTTP with software WebGL. Usage: python3 src/tests/smoke-arena-perf.py"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import json
import shutil
import sys

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
SITE = ROOT / 'app/src/main/assets'
PHONE = 'Mozilla/5.0 (Linux; Android 14; SM-A356E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
DESK = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
TRI_LIMIT = 3_000_000   # triangles a frame (camera + shadow pass) at the main village on the phone profile; 8.9 M before


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def seed(route):
    r = route.fetch(); src = r.text(); old = 'R3.menuSeed=Math.floor(Math.random()*1e9);setupWorld'
    assert src.count(old) == 1, 'menu seed hook moved'
    route.fulfill(response=r, body=src.replace(old, 'R3.menuSeed=777;setupWorld'))


def page_for(browser, ua, view, scale, mobile):
    ctx = browser.new_context(viewport=view, device_scale_factor=scale, is_mobile=mobile, has_touch=mobile, user_agent=ua, reduced_motion='reduce')
    page = ctx.new_page(); page.set_default_timeout(900000); errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script("requestAnimationFrame=()=>0;localStorage.setItem('ar_q','auto');localStorage.setItem('ar_mute','1');localStorage.setItem('ar_snd','2')")
    page.route('**/moonfall-loading.js', seed)
    page.goto(URL, wait_until='domcontentloaded')
    page.wait_for_function('window.MoonfallLoading?.isReady()||window.MoonfallLoading?.snapshot().failed', polling=200)
    assert page.evaluate('MoonfallLoading.isReady()'), 'loading failed'
    return ctx, page, errors


TRIS = """() => {const R=R3.renderer,orig=R.renderBufferDirect;let tris=0,draws=0;
  R.renderBufferDirect=function(cam,scene,g,m,o,grp){if(!o.isPoints&&!o.isLine&&!o.isSprite){const idx=g.index;let n=grp?grp.count:(idx?idx.count:g.attributes.position.count);
      if(g.drawRange&&isFinite(g.drawRange.count))n=Math.min(n,g.drawRange.count);tris+=n/3*(o.isInstancedMesh?o.count:1)}draws++;return orig.apply(this,arguments)};
  R3.frame(1/30);R3.frame(1/30);R.renderBufferDirect=orig;return {tris:Math.round(tris/2),draws:draws/2}}"""

CAP = """(hz) => {const f=R3.frame,m=R3.menuFrame,h=window.hostUpdate;let n=0;R3.frame=()=>{n++};R3.menuFrame=()=>{n++};window.hostUpdate=()=>{};
  let t=last+1000;for(let i=0;i<Math.round(hz*2);i++){t+=1000/hz;loop(t)}R3.frame=f;R3.menuFrame=m;window.hostUpdate=h;return n/2}"""

GOV = """([gap, secs]) => {const f=R3.frame,h=window.hostUpdate;R3.frame=()=>{};window.hostUpdate=()=>{};
  let t=last+1000;for(let i=0;i<secs*1000/gap;i++){t+=gap;loop(t)}R3.frame=f;window.hostUpdate=h;
  return {scale:R3.perf.scale,pr:+R3.renderer.getPixelRatio().toFixed(3),fps:R3.perf.fps,budget:R3.perf.budget,steps:R3.perf.steps.length}}"""


def phone(browser):
    ctx, page, errors = page_for(browser, PHONE, {'width': 915, 'height': 412}, 2.625, True)
    boot = page.evaluate("({perf:JSON.parse(JSON.stringify(R3.perf)),hi:R3.hi,ms:typeof MeshoptSimplifier!=='undefined'&&MeshoptSimplifier.supported})")
    print('phone boot', json.dumps(boot), flush=True)
    assert boot['perf']['mob'] and not boot['hi'] and boot['ms'], boot
    assert boot['perf']['cap'] == 60, boot
    assert boot['perf']['lod']['made'] > 5 and boot['perf']['lod']['saved'] > 20000, 'phone LOD was not built'
    page.evaluate("Math.random=mulberry32(940);document.getElementById('soloBtn').click()")
    page.wait_for_function("state==='play'&&document.getElementById('loading').classList.contains('hidden')", polling=200)
    page.evaluate("""() => {__game.skipDrop();const v=WD.villages.find(v=>v.main),me=ME();me.x=me.tx=v.x;me.y=me.ty=v.y;R3.tx=v.x;R3.ty=v.y;R3.t=1;
      for(let i=0;i<6;i++){hostUpdate(1/30);R3.frame(1/30)}}""")
    cull = page.evaluate("""() => {const ims=[];for(const C of R3.chests)for(const v of Object.values(C)){if(v&&v.isInstancedMesh)ims.push(v);else if(Array.isArray(v))for(const x of v)if(x&&x.isInstancedMesh)ims.push(x)}
      const S=R3.tombShell;return {kits:R3.chests.length,chests:R3.chests.reduce((a,C)=>a+C.n,0),boxes:WD.boxes.length,culled:ims.every(m=>m.frustumCulled&&m.boundingSphere),
        tombs:(WD.tombs||[]).length,shells:S?S.per.length:0,shellCulled:!S||S.per.every(l=>l.every(m=>m.frustumCulled&&m.count===1)),
        lodGeos:(()=>{let n=0;R3.scene.traverse(o=>{if(o.isInstancedMesh&&/#lod$/.test(o.geometry.name||''))n++});return n})()}}""")
    print('phone culling', json.dumps(cull), flush=True)
    assert cull['chests'] == cull['boxes'] and cull['kits'] > 4 and cull['culled'], cull
    assert cull['shells'] == cull['tombs'] and cull['shellCulled'], cull
    assert cull['lodGeos'] > 50, cull
    t = page.evaluate(TRIS); print('phone village', json.dumps(t), flush=True)
    assert t['tris'] < TRI_LIMIT, t
    fit = page.evaluate("(()=>{const c=R3.sun.shadow.camera;return [c.left,c.right,c.bottom,c.top]})()")
    print('shadow box', fit, flush=True)
    assert fit[0] < 0 < fit[1] and fit[2] < 0 < fit[3] and (fit[1] - fit[0]) * (fit[3] - fit[2]) < 2456 ** 2 * .7, fit   # the old box was a 2456 square
    caps = {hz: page.evaluate(CAP, hz) for hz in (60, 90, 120)}; print('drawn frames a second', caps, flush=True)
    assert abs(caps[60] - 60) <= 1 and abs(caps[90] - 45) <= 1 and abs(caps[120] - 60) <= 1, caps
    slow = page.evaluate(GOV, [50, 16]); print('slow GPU-bound frames', json.dumps(slow), flush=True)
    assert slow['scale'] < .9 and slow['pr'] < 1.45 * .9 and slow['pr'] >= .849, slow
    fast = page.evaluate(GOV, [1000 / 60, 60]); print('frames on time again', json.dumps(fast), flush=True)
    assert fast['scale'] == 1 and abs(fast['pr'] - 1.45) < .01, fast
    assert not errors, errors
    ctx.close()


def desktop(browser):
    ctx, page, errors = page_for(browser, DESK, {'width': 1280, 'height': 720}, 1, False)
    perf = page.evaluate('JSON.parse(JSON.stringify(R3.perf))'); print('desktop', json.dumps(perf), flush=True)
    assert not perf['mob'] and perf['cap'] == 0 and perf['lod']['made'] == 0, perf
    n = page.evaluate(CAP, 120); assert n == 120, n   # every refresh drawn
    assert not errors, errors
    ctx.close()


server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=str(SITE)))
Thread(target=server.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{server.server_port}/index.html'
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=shutil.which('chromium') or None, args=['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
    try:
        phone(browser)
        desktop(browser)
    finally:
        browser.close(); server.shutdown()
print('PASS smoke-arena-perf')
