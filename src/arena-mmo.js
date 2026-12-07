// ===================== THE ONLINE WORLD · โลกออนไลน์ (MMORPG, owner 2026-12-07) =====================
// Owner: "ผมอยากเปลี่ยนให้มันเป็นเกม mmorpg เก็บเวลไปเรื่อยๆ ในmap open word" — chose: one world on the server, characters kept on the
// server, PvP in some areas (part M2), built on the Boss Hunt (arena-hunt.js, arena-hunt-boss.js), which stays to play offline.
// Part M1 (this file, with src/server/arena-server.js and game-host.js):
//  · the world runs on the server (ArenaRoom.startWorld → game-host openWorld → open() here): a channel WRL01–WRL99 of the Boss
//    Hunt's rules (no storm, villages, the five bosses and their Souls fights) with nobody in it; players come and go. The lobby
//    (ArenaLobby.world) sends each player to the fullest channel with room (MMO.CAP heroes).
//  · a player's hello carries their guest account (ar_acct): the room checks it, reads their character (ArenaStats chars) and then
//    their hero comes in (join here): placed in the village it last stood in, every other screen told ({t:'hj'}), and the world as it
//    is now brought to their screen with the start (arena-rejoin.js's catch-up: chests, items, trees, tombs). Leaving takes the hero
//    out ({t:'hl'}).
//  · the character is the Boss Hunt's kept hero: the world sends it back as it stands ({t:'hs'}: every HUNT.SAVE s, on a level, a boss,
//    a fall, when getting up, when leaving) and the room keeps it on the account (ArenaRoom.keepChar). The player's browser keeps a copy
//    (MMO.KEY) for the menu only.
//  · monsters by zone: a camp is as strong as the land it stands in, set by its distance from the starting town (MMO.Z0–Z1 →
//    level 1–MMO.ZMAX); the dungeon is MMO.DG; night zombies take the level of where they rise. A monster far below a hero gives
//    little (MMO.GREY). Levels go to MMO.MAXL.
const MMO=window.MMO={MAXL:60,CAP:40,SEED:12345,ZMAX:40,Z0:1200,Z1:11000,DG:[10,20],GREY:5,KEY:'ar_mmo',SLOTS:5};
const ArenaMMO=window.ArenaMMO=(()=>{
  'use strict';
  let err=0,nextId=600000,zWD=null,zMain=null,cap=MMO.CAP;
  const warn=(k,e)=>{if(!err){err=1;console.warn('mmo '+k,e)}};

  // ---------------------------------------------------------------- zones ----------------------------------------------------------------
  function town(){if(zWD!==WD){zWD=WD;zMain=WD&&WD.villages&&(WD.villages.find(v=>v.main)||WD.villages[0])||{x:CX,y:CY}}return zMain}
  // the level of the land at p: from the starting town outwards; below ground, from the dungeon's stairs inwards
  function zoneLv(p){
    if(!p||!WD)return 1;
    if(inDG(p)&&WD.dg){const D=WD.dg,L=D.ports&&D.ports.length?D.ports:[{x:D.x,y:D.y}];let d=1e9;for(const q of L)d=Math.min(d,Math.hypot(p.x-q.x,p.y-q.y));
      return Math.round(MMO.DG[0]+(MMO.DG[1]-MMO.DG[0])*clamp(d/Math.max(1,Math.hypot(D.w,D.h)*.8),0,1))}
    const t=town(),d=Math.hypot(p.x-t.x,p.y-t.y);
    return Math.round(1+(MMO.ZMAX-1)*clamp((d-MMO.Z0)/Math.max(1,MMO.Z1-MMO.Z0),0,1))}
  // a monster's strength at a level: the Boss Hunt's curve (arena-hunt.js power), by the land's level instead of the heroes'
  const pow=L=>(1+3*clamp((L-1)/17,0,1)+.15*Math.max(0,L-18))*HUNT.MOB;
  const campPow=c=>pow(c.zl===undefined?(c.zl=zoneLv(c)):c.zl);
  const zonePow=p=>pow(zoneLv(p));
  // a monster far below the hero that killed it gives less: GREY levels under, then 15% less a level, a tenth at the least
  function xpK(t,src){if(!t||!src)return 1;let L;
    if(t.hb){const B=HUNT.BOSS.find(b=>b.key===t.hb);L=B?B.rec:1}
    else{const c=t.camp>=0&&WD&&WD.camps[t.camp];L=t.zl||(c&&c.zl)||zoneLv(t.home||t)}
    const dl=(src.lvl|0)-L;return dl<=MMO.GREY?1:Math.max(.1,1-(dl-MMO.GREY)*.15)}
  // night zombies: as strong as where they rise (b.js spawnZombie reads ArenaHunt.power(p)); their level is kept for the XP
  {const sz=spawnZombie;spawnZombie=function(kind,p){const u=sz.apply(this,arguments);if(MC.mmo&&u&&p)u.zl=zoneLv(p);return u}}

  // ---------------------------------------------------------------- the world (the server) ----------------------------------------------------------------
  // a channel opens with nobody in it: the Boss Hunt's world on MMO.SEED (or the World Editor's map seed)
  // n: the server's most per channel; the World Editor's MMO.CAP (set as the game data loads) can only make it smaller
  function open(n){const pj=ARX?ArenaProject.forMatch():null;net.pv=ARX?ArenaProject.lastVersion():0;
    hostNewGame([],pj&&pj.seed!=null?pj.seed:MMO.SEED,{n:0,size:'L',ts:1,hunt:1,mmo:1},pj);enterPlay();
    cap=Math.max(1,Math.min(n||MMO.CAP,MMO.CAP|0||n||40))}
  // a player's hero comes in: their character as their account keeps it (ch, checked like any save) or a new one.
  // ex.top: the account's highest level on the server (the hybrid class needs CLS.HYB). Every hero has a class (arena-class.js):
  // a new one takes the class the player picked, an old one without a class takes it now; none (or one not unlocked) turns them away
  function join(cid,d,ch,ex){
    const tr=net.tr;if(!tr||state!=='play'||net.cl[cid])return;
    if(!d||d.v!==VER){tr.send(cid,{t:'ver'});tr.kick(cid);return}
    if(units.filter(u=>u.hero).length>=cap){tr.send(cid,{t:'full'});tr.kick(cid);return}
    const kept=ArenaHunt.check(ch),look=clamp(d.look|0,0,LOOKS.length-1),C=window.ArenaClass,top=Math.max((ex&&ex.top)|0,kept?kept.lvl:0);
    if(C&&!(kept&&kept.cls)&&!C.allowed(d.cls,top)){tr.send(cid,{t:'cls',top});tr.kick(cid);return}
    const name=kept?kept.name:cleanName(d.name).slice(0,12)||'นักผจญภัย',s=kept||Object.assign(ArenaHunt.fresh(),{name,look,made:Date.now()});
    if(C&&!s.cls){if(kept)C.adopt(s,d.cls);else C.create(s,d.cls)}
    const u=mkHero(nextId++,name,cid,kept?kept.look:look,1);addUnit(u);u.hs=s;
    ArenaHunt.give(u,s);ArenaHunt.place(u,s.home,units.filter(q=>q.hero).length%7);u.hsL=u.lvl;
    net.cl[cid]={q:[],seq:0,ea:0,seen:performance.now()+30000};net.lobby.push({ctrl:cid,name,look:u.look,team:1});
    tr.send(cid,{t:'start',seed:net.rjSeed,...(WD.lootSeed===undefined?{}:{lootSeed:WD.lootSeed}),...(net.pv?{pv:net.pv}:{}),cfg:MC,you:u.id,ch:net.code,
      heroes:units.filter(q=>q.hero).map(q=>[q.id,q.name,q.look,q.ctrl?1:0,q.team,C?C.idx(q.cls):-1]),rj:window.ArenaRejoin&&ArenaRejoin.state?ArenaRejoin.state():undefined});
    for(const o in net.cl)if(o!==cid)tr.send(o,{t:'hj',h:[u.id,u.name,u.look,1,1,C?C.idx(u.cls):-1]});
    emit({t:'f',s:`🌍 ${C&&u.cls?CLS.K[u.cls].ic+' ':''}${u.name} เข้าสู่โลก`});
    ArenaHunt.sendBack(u)}   // the first save: a new character is on the account from its first moment
  // a player leaves: what the hero carries goes back to their account, and the hero leaves the world (every other screen told)
  {const hd=hostDrop;hostDrop=function(cid){
    if(!MC.mmo||state!=='play'||net.mode!=='host')return hd.apply(this,arguments);
    try{const u=units.find(q=>q.hero&&q.ctrl===cid);
      if(u){if(u.hs)ArenaHunt.sendBack(u);
        if(window.ArenaHuntBoss)for(const f of ArenaHuntBoss.fights())f.ids.delete(u.id);
        units=units.filter(q=>q!==u);UMAP.delete(u.id);
        for(const o in net.cl)if(o!==cid)net.tr.send(o,{t:'hl',id:u.id});
        emit({t:'f',s:`👋 ${u.name} ออกจากโลก`})}}catch(e){warn('leave',e)}
    delete net.inputs[cid];delete net.cl[cid];delete net.spec[cid];net.lobby=net.lobby.filter(p=>p.ctrl!==cid)}}

  // ---------------------------------------------------------------- a player's screen ----------------------------------------------------------------
  let code='',slot=0;   // the channel this screen is in, and the character slot it plays
  // the menu's world button: the lobby names the channel, then the server checks the account and brings the hero in.
  // opt: {slot: the account's character slot 0–4, cls: the class for a new character (or an old one that has none), name: a new one's}
  function enter(opt){
    if(state!=='menu')return;opt=opt||{};AU.init();AU.play('click');lsSet('ar_name',myName());
    if(CfT.hold(()=>enter(opt)))return;
    if(!CfT.ok()){menuMsg('โลกออนไลน์ต้องต่อเซิร์ฟเวอร์ของเกม ตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง');return}
    menuMsg('กำลังเข้าโลกออนไลน์…','#9fb6b8');
    CfT.api('/mp/world?v='+encodeURIComponent(String(VER)),r=>{
      if(state!=='menu')return;
      if(!r||typeof r.code!=='string'){menuMsg(r&&r.err==='version'?'เกมในเครื่องนี้ไม่ใช่เวอร์ชันล่าสุด โหลดหน้าใหม่แล้วลองอีกครั้ง':'เข้าโลกออนไลน์ไม่ได้ ลองอีกครั้ง');return}
      leaveNet();net.qm=false;net.tr=CfT;net.mode='client';net.code=r.code;net.jw=true;net.chat=[];net.rname='';slot=clamp(opt.slot|0,0,MMO.SLOTS-1);
      const fail=setTimeout(()=>{if(net.mode==='client'&&net.jw&&state!=='play'){menuMsg('เข้าโลกออนไลน์ไม่สำเร็จ ลองอีกครั้ง');leaveNet();showMenu()}},30000);
      const hello={t:'hello',v:VER,name:cleanName(opt.name||myName()).slice(0,12)||myName(),look:chosenLook,mmo:1,slot};if(opt.cls)hello.cls=opt.cls;
      CfT.join(r.code,hello,clientHandlers(r.code,fail),true,true,undefined,true)})}
  // the start: this screen is in the world (no rejoin ticket: the hero is kept on the account, not in a match to come back to)
  {const cs=clientStart2;clientStart2=function(d){const r=cs.apply(this,arguments);
    try{if(MC.mmo){code=String(d&&d.ch||net.code||'');net.jw=false;if(window.ArenaRejoin&&ArenaRejoin.clear)ArenaRejoin.clear();
      announce={txt:`🌍 โลกออนไลน์ · ${code}`,t:5}}}catch(e){warn('start',e)}
    return r}}
  // heroes coming and going (the server's join/leave above)
  {const co=clientOnData;clientOnData=function(d){
    if(d&&MC.mmo&&state==='play'&&net.mode==='client')try{
      if(d.t==='hj'&&Array.isArray(d.h)){const h=d.h;if(!UMAP.get(h[0])){const u=mkHero(h[0]|0,cleanName(h[1]).slice(0,12)||'?',h[3]?'remote':null,h[2]|0,h[4]|0||1);
          if(window.ArenaClass&&h.length>5)u.cls=ArenaClass.fromIdx(h[5]);addUnit(u)}return}
      if(d.t==='hl'){const u=UMAP.get(d.id|0);if(u&&u.hero&&u.id!==myId){units=units.filter(q=>q!==u);UMAP.delete(u.id)}return}}catch(e){warn('net',e)}
    return co.apply(this,arguments)}}
  // why the world turned this player away
  {const co=clientOnData;clientOnData=function(d){
    if(d&&d.t==='kick'&&(d.why==='twice'||d.why==='acct')){leaveNet();showMenu();
      menuMsg(d.why==='twice'?'ตัวละครนี้เข้าโลกจากอีกที่หนึ่ง จึงออกจากที่นี่':'ยืนยันบัญชีของเครื่องนี้ไม่ได้ ลองอีกครั้ง');return}
    // the character needs a class first (or the one picked is not unlocked yet): back to the menu's character window
    if(d&&d.t==='cls'&&net.mode==='client'&&net.jw){leaveNet();showMenu();menuMsg('เลือกอาชีพก่อนเข้าโลก','#ffd08a');
      try{const c=readCache();c.top=Math.max(c.top|0,d.top|0);writeCache(c);if(window.ArenaHunt&&ArenaHunt.openDialog)ArenaHunt.openDialog()}catch(e){}return}
    return co.apply(this,arguments)}}
  // the menu: this account's characters in the world (the server's answer, or the copy this browser kept: MMO.KEY, v2
  // {slots:{n:{name,lvl,cls,beatN,play,saved}}, top}; a v1 copy was the one character before slots, slot 0)
  function summary(s){return{name:String(s.name||'').slice(0,12),lvl:s.lvl|0,cls:s.cls||null,beatN:s.beatN!==undefined?s.beatN|0:s.beat&&typeof s.beat==='object'?Object.keys(s.beat).length:0,
    play:+s.play||0,saved:+s.saved||0}}
  function readCache(){let o=null;try{o=JSON.parse(lsGet(MMO.KEY,'null'))}catch(e){}
    if(o&&o.v===1&&o.lvl)return{v:2,slots:{0:summary(o)},top:o.lvl|0};
    if(o&&o.v===2&&o.slots&&typeof o.slots==='object')return o;return{v:2,slots:{},top:0}}
  function writeCache(c){c.v=2;lsSet(MMO.KEY,JSON.stringify(c))}
  // the character being played, as the world last sent it back (arena-hunt.js keep)
  function keep(s){const c=readCache();c.slots[slot]=summary(Object.assign({},s,{saved:Date.now()}));c.top=Math.max(c.top|0,s.lvl|0);writeCache(c)}
  // the menu card: the character played last
  function cached(){const c=readCache();let b=null;for(const k in c.slots){const x=c.slots[k];if(x&&(!b||(x.saved||0)>(b.saved||0)))b=x}return b}
  const authed=()=>({Authorization:'Bearer '+CfT.acct()});
  // the list: the copy at once, then the server's (cb(list) twice)
  function info(cb){const c=readCache();cb(c);
    if(!CfT.base||typeof fetch!=='function')return;
    try{fetch(CfT.base+'/mp/char?ns='+encodeURIComponent(NET_PREFIX),{headers:authed()}).then(r=>r.json()).then(j=>{
      if(!j||j.err)return;const n={v:2,slots:{},top:j.top|0};
      for(const x of Array.isArray(j.slots)?j.slots:[]){const i=x.slot|0;if(i>=0&&i<MMO.SLOTS)n.slots[i]=summary(Object.assign({},x,{beatN:x.beat|0}))}
      writeCache(n);cb(n)}).catch(()=>{})}catch(e){}}
  // a character taken off the account for good
  function del(i,cb){if(!CfT.base||typeof fetch!=='function'){cb(false);return}
    try{fetch(CfT.base+'/mp/char/del?slot='+(i|0)+'&ns='+encodeURIComponent(NET_PREFIX),{method:'POST',headers:authed()}).then(r=>r.json()).then(j=>{
      if(j&&j.ok){const c=readCache();delete c.slots[i|0];writeCache(c)}cb(!!(j&&j.ok))}).catch(()=>cb(false))}catch(e){cb(false)}}

  // who is in this channel, for the status line
  const here=()=>units.filter(u=>u.hero).length;
  return{MMO,open,join,enter,zoneLv,zonePow,campPow,xpK,info,cached,readCache,writeCache,keep,del,summary,here,get code(){return code},get cap(){return cap},get slot(){return slot}};
})();
