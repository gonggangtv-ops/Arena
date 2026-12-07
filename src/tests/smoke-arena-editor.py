"""Exercise editor gestures, the real Meteor cast, playtest, project files and a fresh Solo match over HTTP."""
import argparse
import json
import re
import shutil
import secrets
import subprocess
from tempfile import TemporaryDirectory
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

SITE = Path(__file__).resolve().parents[2] / 'app/src/main/assets'


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def exercise_spawns(page, click, fill, photo):
    anchor=page.evaluate('WD.boxes.map(b=>[b.x,b.y])')
    click('[data-tab="encounters"]')
    page.locator('#edCreatureBase').select_option('wolf')
    fill('#edCreatureName','หมาป่าเถ้าถ่าน')
    fill('#edCreatureCount',3)
    fill('#edCreature-hp',7200)
    click('#edCreatureApply')
    assert page.locator('#edCreatureRecord').input_value()=='1'
    assert page.evaluate("WD.mobs.filter(m=>m.encounter==='1').length===3 && UMAP.get(50002).def.hp===720")
    photo('MuzCruor-spawn-monsters.png')
    click('#edCreatureFocus')
    assert page.locator('#edName').inner_text()=='หมาป่าเถ้าถ่าน'
    click('#edKind')
    fill('#ed-dmg',330)
    click('#edInstance')
    fill('#ed-hp',8100)
    assert page.evaluate("UMAP.get(50000).def.hp===810 && UMAP.get(50001).def.hp===720 && UMAP.get(50001).def.dmg===33 && CREEPS.wolf.dmg===20")
    click('#edLibraryBtn')
    page.page.once('dialog',lambda d:d.accept())
    click('#edCreatureDelete')
    assert page.evaluate('!UMAP.has(50000)')
    click('#edLibraryUndo')
    assert page.evaluate('UMAP.get(50000).def.hp===810')
    click('[data-tab="map"]')
    page.locator('#edMapRow').select_option('0')
    fill('#edChestRadius',600)
    click('#edChestApply')
    page.locator('#edChestScope').select_option('one')
    fill('#edChestRadius',0)
    click('#edChestApply')
    click('#edChestInherit')
    assert page.locator('#edChestRadius').input_value()=='600'
    click('#edLibraryUndo')
    assert page.locator('#edChestRadius').input_value()=='0'
    page.locator('#edMapRow').select_option('1')
    photo('MuzCruor-spawn-chests.png')
    click('#edChestTry')
    page.wait_for_function("state==='play'&&$('loading').classList.contains('hidden')",polling=100)
    result=page.evaluate("""anchors=>{
      const changed=WD.boxes.filter((b,i)=>dist(b,{x:anchors[i][0],y:anchors[i][1]})>0);
      const aligned=changed.every(b=>{
        const [kit,index]=R3.chestAt.get(b.id),p=kit.P[index];
        return p.x===b.x&&p.z===b.y&&blockedAt(b,1)&&!inWater(b.x,b.y)&&
          Math.hypot(b.x-anchors[b.id][0],b.y-anchors[b.id][1])<=600&&ArenaPopulation.approach(b,26);
      });
      const b=boxes[1],u=ME(),near=boxNear(u)?.id;pressSwap();
      return {moved:changed.length,aligned,fixed:!changed.some(v=>!v.id),near,opened:b.open,roll:WD.lootSeed};
    }""",anchor)
    assert result['moved']>0 and result['aligned'] and result['fixed'],result
    assert result['near']==1 and result['opened'] and isinstance(result['roll'],int),result
    click('#edReturn')
    page.wait_for_function("state==='editor'&&$('edLibrary').open",polling=100)
    assert page.evaluate('WD.boxes.map(b=>[b.x,b.y])')==anchor
    page.page.once('dialog',lambda d:d.accept())
    click('#edRandomSeed')
    page.locator('#edMapRow').select_option('0')
    assert page.locator('#edChestRadius').input_value()=='600'
    assert page.evaluate('UMAP.get(50000).def.hp===720 && UMAP.get(50002).def.dmg===33')
    click('#edLibraryUndo')
    assert page.locator('#edChestRadius').input_value()=='0'
    assert page.evaluate('UMAP.get(50000).def.hp===810')
    return result


def exercise_objects(page, click):
    """Objects added to and taken off this seed's map (game manager part 5)."""
    click('[data-tab="map"]')
    page.locator('#edMapGroup').select_option('boxes')
    page.locator('#edMapRow').select_option('2')
    n=page.evaluate('WD.boxes.length')
    click('#edMapRemove')
    assert page.evaluate('WD.boxes[2].gone===1 && !blockedAt(WD.boxes[2],1)'), 'taken off, collider too'
    assert 'ลบออกแล้ว' in page.locator('#edMapRow option').nth(2).inner_text()
    assert page.locator('#edMapRemove').inner_text()=='คืนวัตถุนี้'
    # a gilded chest where it stood (the X Y fields hold its spot)
    page.locator('#edMapVault').check()
    click('#edMapAdd')
    assert page.evaluate(f'WD.boxes.length==={n+1} && WD.boxes[{n}].added===1 && WD.boxes[{n}].vault===1 && WD.boxes[{n}].x===WD.boxes[2].x && blockedAt(WD.boxes[{n}],1)')
    assert page.locator('#edMapRow').input_value()==str(n)
    assert page.locator('#edMapRemove').inner_text()=='เอาวัตถุที่เพิ่มออก'
    # the old chest cannot come back onto the new one
    page.locator('#edMapRow').select_option('2')
    click('#edMapRemove')
    assert page.locator('#edLibraryStatus').get_attribute('data-tone')=='error'
    assert page.evaluate('WD.boxes[2].gone===1')
    # a merchant cannot stand on another one
    page.locator('#edMapGroup').select_option('npcs')
    page.locator('#edMapRow').select_option('0')
    m=page.evaluate('WD.npcs.length')
    click('#edMapAdd')
    assert page.locator('#edLibraryStatus').get_attribute('data-tone')=='error' and page.evaluate(f'WD.npcs.length==={m}')
    # take the new chest away and put the old one back: nothing of the owner's own is left on the map
    page.locator('#edMapGroup').select_option('boxes')
    page.locator('#edMapRow').select_option(str(n))
    click('#edMapRemove')
    assert page.evaluate(f'WD.boxes.length==={n}')
    page.locator('#edMapRow').select_option('2')
    click('#edMapRemove')
    assert page.evaluate('!WD.boxes.some(b=>b.gone||b.added) && blockedAt(WD.boxes[2],1)')
    return {'chests':n,'gilded':1}


def run(browser, url, pictures, password, gate):
    tab = browser.new_page(viewport={'width': 1120, 'height': 680}, device_scale_factor=1)
    page = tab
    tab.set_default_timeout(150000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text[:400]) if re.search('shader error|WebGLProgram|program not valid', m.text, re.I) else None)
    page.add_init_script("window.__noMenu=true;requestAnimationFrame=()=>0;localStorage.setItem('ar_q','low');localStorage.setItem('ar_mute','1')")
    menu_seed = 777

    def seed(route):
        res = route.fetch()
        code = res.text()
        key = 'R3.menuSeed=Math.floor(Math.random()*1e9);setupWorld'
        assert code.count(key) == 1
        route.fulfill(response=res, body=code.replace(key, f'R3.menuSeed={menu_seed};setupWorld'))

    def ready():
        tab.goto(url, wait_until='domcontentloaded')
        page.wait_for_function("window.MoonfallLoading?.isReady()||window.MoonfallLoading?.snapshot().failed||window.__moonfallCodeFailure", polling=100)
        assert page.evaluate('MoonfallLoading.isReady()'), errors

    def click(selector):
        page.locator(selector).click()

    def fill(selector, value):
        box = page.locator(selector)
        box.fill(str(value))
        box.press('Tab')

    def photo(name):
        if pictures:
            pictures.mkdir(parents=True, exist_ok=True)
            tab.screenshot(path=pictures / name)

    tab.route('**/moonfall-loading.js', seed)
    if gate:
        tab.route('**/editor.html*', lambda route: route.fulfill(path=str(gate), content_type='text/html; charset=utf-8'))
    tab.goto(url+'?editor=1')
    tab.wait_for_url('**/editor.html')
    assert tab.locator('iframe').count()==0
    photo('MuzCruor-studio-login.png')
    tab.locator('#password').fill('incorrect password')
    tab.locator('#unlock').click()
    tab.wait_for_function("document.getElementById('message').textContent.includes('ไม่ถูกต้อง')", polling=70)
    assert tab.locator('iframe').count()==0
    ready()
    assert tab.evaluate("typeof ArenaEditor==='undefined' && !document.querySelector('#arenaEditor')")
    page.evaluate("localStorage.setItem(ArenaProject.storageKey,JSON.stringify({version:1,seed:null,kinds:{},spawns:{},meteor:{}}))")
    assert page.locator('#arenaEditorBtn,#bossTrialBtn,#bossTrialPicker').count()==0
    tab.goto(url.replace('index.html','editor.html'))
    tab.wait_for_url('**/editor.html')
    tab.locator('#password').fill(password)
    tab.locator('#unlock').click()
    tab.wait_for_selector('iframe')
    page=tab.locator('iframe').element_handle().content_frame()
    page.wait_for_function("window.ArenaEditor && state==='editor'", polling=100)
    page.evaluate('ArenaEditor.frame(1/30)')
    # Grab the actual Snow Queen and drop her on another clear point at the same elevation.
    drag = page.evaluate("""() => {
      const q=UMAP.get(WD.fort.queen), sy=R3.gY(q.x,q.y);
      const dot=(x,y)=>R3.toScreen(x,R3.gY(x,y)+2,y),from=dot(q.x,q.y);
      for(const d of [92,65,120,45])for(let i=0;i<16;i++){
        const x=q.x+Math.cos(i*Math.PI/8)*d,y=q.y+Math.sin(i*Math.PI/8)*d;
        if(!blockedAt({x,y},q.r+8)&&!inWater(x,y)&&Math.abs(R3.gY(x,y)-sy)<10)return {from,to:dot(x,y),start:[q.x,q.y]};
      }throw Error('No walkable destination for fixture');
    }""")
    tab.mouse.move(drag['from']['x'], drag['from']['y'])
    tab.mouse.down()
    tab.mouse.move(drag['to']['x'], drag['to']['y'], steps=3)
    tab.mouse.up()
    pos = [int(page.locator('#edX').input_value()), int(page.locator('#edY').input_value())]
    assert max(abs(a-b) for a,b in zip(pos,drag['start'])) > 25, (pos,drag)
    fill('#edX', 0)
    assert int(page.locator('#edX').input_value()) == pos[0]
    assert page.locator('#edStatus').get_attribute('data-tone') == 'error'
    fill('#ed-hp', 310000)
    click('#edKind')
    fill('#ed-dmg', 1840)
    click('#edInstance')
    fill('#ed-leash', 800)
    click('#edUndo')
    assert page.locator('#ed-leash').input_value() == '680'
    # Possess this edited instance before saving it, then return to the same draft.
    stored=page.evaluate('localStorage.getItem(ArenaProject.storageKey)')
    click('#edBossTrial')
    assert page.locator('#btForm input:checked').input_value()=='snowqueen'
    page.locator('#btPhase').select_option('0')
    click('#btForm button[type=submit]')
    page.wait_for_function("state==='bossTrial'&&$('loading').classList.contains('hidden')",polling=100)
    assert page.evaluate("ME().id===WD.fort.queen && ME().maxHp===31000 && ME().atkDmg===184")
    assert page.evaluate("[ME().x,ME().y]")==pos
    click('#btLeave')
    page.wait_for_function("state==='editor'&&!$('arenaEditor').hidden",polling=100)
    assert page.locator('#ed-hp').input_value()=='310000'
    assert page.evaluate('localStorage.getItem(ArenaProject.storageKey)')==stored
    page.evaluate('ArenaEditor.frame(1/30)')
    photo('MuzCruor-editor-monsters.png')
    click('#edLibraryBtn')
    catalog=page.evaluate("""() => ({
      weapons:ArenaCatalog.entries.filter(e=>e.group==='weapons').length,
      skills:ArenaCatalog.entries.filter(e=>e.group==='skills').length,
      specials:ArenaCatalog.entries.filter(e=>e.group==='specials').length,
      settings:ArenaCatalog.fields.size
    })""")
    assert catalog['skills']==81 and catalog['weapons']==28 and catalog['specials']==6, catalog
    def setting(group, entry, suffix, value):
        page.locator('#edCategory').select_option(group)
        page.locator('#edDataList').select_option(entry)
        fill(f'[data-setting="{entry}.{suffix}"]', value)
    setting('heroes','heroes.base','hp',8800)
    setting('skills','skills.axe.0','cd.0',3.25)
    setting('skills','skills.axe.0','power.dmg.0',770)
    setting('skills','skills.fOS_fire.0','power.hp.0',7400)
    assert page.evaluate("HB.hp===880 && SK.axe[0].cd[0]===3.25 && SKV.axe[0].dmg[0]===77 && SKV.fOS_fire[0].hp[0]===740")
    setting('specials','specials.heal','heal.0',.48)
    setting('economy','economy.shop','hp',12)
    setting('bosses','bosses.snowqueen.0','lance',2.5)
    setting('rules','rules.match','dash',8)
    setting('circle','circle.0','w',150)
    setting('regions','regions.2','bloom',.45)
    assert page.evaluate("shopPrice(ME(),'hp')===12 && CREEPS.snowqueen.phaseCooldowns[0].lance===2.5 && DASH_CD===8 && PHASES[0].w===150 && ArenaRegions.atmosphere[2].bloom===.45")
    # match events, map loot and bots (the game manager's settings, part 3a)
    assert page.locator('#edCategory option[value=events]').inner_text()=='เหตุการณ์ในแมตช์'
    setting('events','events.supply','AT.3',600)
    setting('events','events.bounty','G0',90)
    setting('bots','bots.behavior','think',1.5)
    setting('loot','loot.chest','w.4',40)
    tiers=page.evaluate("[...document.querySelectorAll('#edDataFields label')].map(l=>l.textContent.trim())")
    assert tiers[:5]==['ธรรมดา','หายาก','มหากาพย์','ตำนาน','SSR'], tiers
    assert page.evaluate("SUP.AT[3]===600 && BTY.G0===90 && BOTX.think===1.5 && LOOT.chest[4]===40 && BTY.gold(2)===150")
    # the online world (MMORPG part M1): its level cap, channel size and the dungeon's level band
    assert page.locator('#edCategory option[value=mmo]').inner_text()=='โลกออนไลน์ (MMORPG)'
    setting('mmo','mmo.world','MAXL',70)
    setting('mmo','mmo.world','CAP',24)
    setting('mmo','mmo.dungeon','hi',26)
    names=page.evaluate("[...document.querySelectorAll('#edDataFields legend')].map(l=>l.textContent.trim())")
    assert names==['เลเวลดันเจี้ยนใกล้ทางเข้า','เลเวลดันเจี้ยนลึกสุด'], names
    assert page.evaluate("MMO.MAXL===70 && MMO.CAP===24 && MMO.DG[0]===10 && MMO.DG[1]===26"), page.evaluate('JSON.stringify(MMO)')
    # the online world's classes (phase 1): the hybrid's unlock level, a class's base stats (labelled STR AGI VIT ENE) and a point's worth
    setting('mmo','mmo.classRules','HYB',35)
    setting('mmo','mmo.class.knight','base.0',30)
    labels=page.evaluate("[...document.querySelectorAll('#edDataFields label')].map(l=>l.textContent.trim()).filter(Boolean)")
    assert labels[:4]==['STR','AGI','VIT','ENE'], labels
    setting('mmo','mmo.class.wizard','spEne',.25)
    assert page.evaluate("CLS.HYB===35 && CLS.K.knight.base[0]===30 && CLS.K.wizard.spEne===.25"), page.evaluate('JSON.stringify(CLS.K.knight)')
    # a slot that runs another weapon's skill (part 3b): the axe's E runs the storm staff's R
    page.locator('#edCategory').select_option('skills')
    page.locator('#edDataList').select_option('skills.axe.1')
    choice=page.locator('[data-setting="skills.axe.1.use"]')
    assert choice.locator('option').count()==81 and choice.input_value()=='axe.1', choice.locator('option').count()
    assert choice.locator('option').first.inner_text().startswith('สกิลเดิมของช่องนี้')
    choice.select_option('storm.2')
    assert page.evaluate("SKILL_SLOT['axe.1']==='storm.2' && skillOf('axe',1)===SK.storm[2] && skillOf('axe',0)===SK.axe[0]")
    # an area size that was a fixed number in b.js (part 3b): the arrow rain's radius
    setting('skills','skills.bow.2','power.r',400)
    assert page.evaluate("SKV.bow[2].r===400 && SKV.frost[2].r===330")
    page.locator('#edCategory').select_option('skills')
    page.locator('#edDataList').select_option('skills.axe.0')
    photo('MuzCruor-studio-skills.png')
    page.locator('#edTrialRank').select_option('3')
    click('#edTryEntry')
    page.wait_for_function("state==='play'&&$('loading').classList.contains('hidden')",polling=100)
    assert page.evaluate("ME().wk==='axe'&&ME().skl[0]===3")
    click('#edReturn')
    page.wait_for_function("state==='editor'&&$('edLibrary').open",polling=100)
    assert page.locator('#edDataList').input_value()=='skills.axe.0'
    click('[data-tab="map"]')
    page.locator('#edMapGroup').select_option('boxes')
    target=page.evaluate("""() => {
      const b=WD.boxes[0], origin=[b.x,b.y];
      for(const d of [140,210,350,500,700])for(let i=0;i<24;i++){
        const x=Math.round(b.x+d*Math.cos(i*Math.PI/12)),y=Math.round(b.y+d*Math.sin(i*Math.PI/12));
        if(!inWater(x,y)&&!blockedAt({x,y},34))return {origin,at:[x,y]};
      }
      throw Error('Missing open ground');
    }""")
    fill('#edMapX',target['at'][0]);fill('#edMapY',target['at'][1]);click('#edMapApply')
    assert page.evaluate('([x,y])=>WD.boxes[0].x===x && WD.boxes[0].y===y && blockedAt({x,y},1) && WD.rocks.some(o=>o.prop&&o.r===26&&o.x===x&&o.y===y)', target['at'])
    assert not page.evaluate('([x,y])=>WD.rocks.some(o=>o.prop&&o.r===26&&o.x===x&&o.y===y)', target['origin'])
    fill('#edMapX',0);fill('#edMapY',0);click('#edMapApply')
    assert page.locator('#edLibraryStatus').get_attribute('data-tone')=='error'
    assert page.evaluate('([x,y])=>WD.boxes[0].x===x&&WD.boxes[0].y===y',target['at'])
    spawn_result=exercise_spawns(page,click,fill,photo)
    spawn_result['objects']=exercise_objects(page,click)
    click('[data-tab="files"]')
    file=page.locator('#edLocalSource')
    file.set_input_files({'name':'settings.json','mimeType':'application/json','buffer':b'{"gold":10}'})
    page.locator('#edSourceText').fill('{"gold":15}')
    with tab.expect_download() as source:
        click('#edDownloadSource')
    assert source.value.path().read_text()=='{"gold":15}'
    file.set_input_files({'name':'art.glb','mimeType':'model/gltf-binary','buffer':b'original'})
    page.locator('#edReplacement').set_input_files({'name':'new.glb','mimeType':'model/gltf-binary','buffer':b'new model'})
    with tab.expect_download() as binary:
        click('#edDownloadSource')
    assert binary.value.suggested_filename=='art.glb' and binary.value.path().read_bytes()==b'new model'
    file.set_input_files({'name':'clean.txt','mimeType':'text/plain','buffer':b'clean'})
    page.wait_for_function("$('edSourceName').textContent.startsWith('clean.txt')",polling=50)
    click('#edLibraryClose')
    page.locator('#edLibrary').wait_for(state='hidden')
    click('#edSkills')
    fill('#ed-radius', 320)
    fill('#ed-delay', .35)
    fill('#ed-baseDamage', 3200)
    fill('#ed-cd0', 8.5)
    click('#edCast')
    skill = page.evaluate("""() => {
      const a=aoes.find(a=>a.kind==='meteor'),hp=units.find(u=>u.mob).hp;
      if(!a)throw Error('no cast');
      const result={radius:a.r,delay:a.delay,damage:a.dmg,cooldown:ME().xcd,wire:aoeRow(a)[13]};
      for(let i=0;i<14;i++){const draw=R3.draw;try{
        if(i!==0&&i!==6&&i!==13)R3.draw=()=>{};
        ArenaEditor.frame(1/30);
      }finally{R3.draw=draw}}
      result.hit=hp-units.find(u=>u.mob).hp;result.vfx=!!R3._fx2.meteorField;return result;
    }""")
    assert skill['radius']==320 and skill['delay']==.35 and skill['damage']>320
    assert skill['cooldown']==8.5 and skill['wire']==1 and skill['hit']>0 and skill['vfx'], skill
    photo('MuzCruor-editor-meteor.png')
    click('#edSave')
    project = page.evaluate("ArenaProject.read()")
    qid = page.evaluate('WD.fort.queen')
    assert project['seed']==777 and project['spawns'][str(qid)]['position']==pos
    assert project['kinds']['snowqueen']=={'dmg':184}
    assert project['version']==3 and project['chests']=={'radius':600,'boxes':{'0':0}}
    assert project['encounters']['1']=={'kind':'wolf','name':'หมาป่าเถ้าถ่าน','count':3,'stats':{'hp':720,'dmg':33}}
    page.locator('.ed-files summary').click(force=True)
    with tab.expect_download() as dl:
        click('#edExport')
    assert json.loads(dl.value.path().read_text()) == project
    click('#edDefaults')
    assert float(page.locator('#ed-radius').input_value()) == page.evaluate('ArenaProject.published.meteor.radius??ArenaProject.defaults.radius')
    page.locator('#edFile').set_input_files({'name':'project.json','mimeType':'application/json','buffer':json.dumps(project).encode()})
    page.wait_for_function("METEOR.radius===320", polling=100)
    # An invalid import must leave the draft intact.
    page.locator('#edFile').set_input_files({'name':'bad.json','mimeType':'application/json','buffer':b'{"version":99}'})
    page.wait_for_function("document.getElementById('edStatus').dataset.tone==='error'", polling=100)
    assert page.evaluate('METEOR.radius')==320
    click('#edMobs')
    click('#edPlay')
    page.wait_for_function("state==='play'&&$('loading').classList.contains('hidden')", polling=100)
    assert page.evaluate('ArenaEditor.testing && ME().xs===SPX.indexOf(METEOR)')
    click('#edReturn')
    page.wait_for_function("state==='editor'",polling=100)
    click('#edClose')
    tab.locator('#unlock').wait_for(state='visible')
    assert tab.locator('iframe').count()==0
    page=tab
    # Reload with a different menu world. Standard Solo must select the saved world.
    menu_seed=31415
    ready()
    click('#soloBtn')
    page.wait_for_function("state==='play'&&$('loading').classList.contains('hidden')",polling=100)
    actual=page.evaluate("""() => {
      const m=WD.mobs.find(m=>m.id===WD.fort.queen),u=UMAP.get(m.id),camp=WD.camps[m.camp];
      return {seed:WD.seed,positions:[m,u,u.home,camp,WD.fort.home].map(v=>[v.x,v.y]),
        hp:u.maxHp,dmg:u.atkDmg,r:METEOR.radius,savedSeed:ArenaProject.forMatch().seed};
    }""")
    assert actual['seed']==777 and all(p==pos for p in actual['positions']), actual
    combat=page.evaluate("""() => {
      const u=ME();u.wk='axe';u.wt=0;u.skl[0]=1;u.cd[0]=0;u.wv=0;recalc(u,true);
      const cast=cast0(u,0),cost=SK.axe[0].mp[0];
      u.xs=SPX.indexOf(SPECIAL_BY.heal);u.xl=1;u.xcd=0;
      const heal=castSpecial(u);
      return [cast,u.cd[0],u.mp===u.maxMp-cost,heal,Math.round(100*u.hotV*u.hotT/u.maxHp),WD.boxes[0].x,WD.boxes[0].y];
    }""")
    assert combat==[True,3.25,True,True,48,*target['at']],combat
    # the axe's E slot casts the storm staff's thunder (an R skill: the slot's level 4 uses its last, level 3), the slot gets its
    # cooldown, the R slot and the axe stay as they were, and the aim, the button and the details follow the slot
    slot=page.evaluate("""() => {
      const u=ME();u.wk='axe';u.wt=0;u.skl[1]=4;u.skl[2]=1;u.cd[1]=0;u.cd[2]=7;u.stunT=0;u.spinT=0;u.lotusT=0;u.dash=null;u.leap=null;u.kb=null;u.rootT=0;recalc(u,true);u.mp=u.maxMp;
      const n=aoes.length,ok=cast0(u,1),a=aoes.slice(n).find(a=>a.kind==='thunder'&&a.owner===u),s=SK.storm[2];
      const out=[ok,!!a,u.wk,Math.abs(u.cd[1]-s.cd[2]*cdMul(u))<1e-9,u.maxMp-u.mp===s.mp[2],u.cd[2]===7,u.skl[2]===1,skAim(u,1).r,arenaSkillDetails(u,1).name===s.n];
      u.wk='bow';u.skl[2]=1;out.push(skAim(u,2).r);return out;
    }""")
    assert slot==[True,True,'axe',True,True,True,True,310,True,400], slot
    assert actual['hp']==31000 and actual['dmg']==184 and actual['r']==320, actual
    assert page.evaluate('Number.isInteger(WD.lootSeed) && UMAP.get(50000).def.hp===810 && UMAP.get(50001).def.hp===720')
    room_defaults=page.evaluate("""() => {net.mode='host';return ArenaProject.forMatch()}""")
    assert room_defaults == page.evaluate('ArenaProject.published')
    assert page.evaluate('() => {ArenaProject.activate(ArenaProject.forMatch());return HB.hp===700 && SK.axe[0].cd[0]===12 && DASH_CD===45 && ArenaRegions.atmosphere[2].bloom===.7'
                         ' && SUP.AT[3]===0 && BTY.G0===60 && BOTX.think===1 && LOOT.chest[4]===2 && skillOf("axe",1)===SK.axe[1] && SKV.bow[2].r===260}')
    assert not errors, errors
    page.close()
    return {'catalog':catalog,'positions':pos,'meteor':skill,'solo':actual,'chest':target,'combat':combat,'spawns':spawn_result}


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--pictures',type=Path)
    parser.add_argument('--password-file',type=Path,help='Test the shipped editor with a local password file')
    args=parser.parse_args()
    with TemporaryDirectory() as tmp, ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(SITE))) as site:
        password=args.password_file.read_text().rstrip('\r\n') if args.password_file else secrets.token_urlsafe(24)
        gate=None
        if not args.password_file:
            gate=Path(tmp)/'editor.html'
            subprocess.run(['node',str(SITE.parents[3]/'src/tools/pack-editor.mjs'),'--test-output',str(gate)],input=password,text=True,check=True)
        Thread(target=site.serve_forever,daemon=True).start()
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-sandbox','--enable-unsafe-swiftshader'])
            print(json.dumps(run(browser,f'http://127.0.0.1:{site.server_port}/index.html',args.pictures,password,gate),ensure_ascii=False))
            browser.close()
        site.shutdown()
