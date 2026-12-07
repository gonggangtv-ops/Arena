// ===================== BOSS HUNT · ล่าบอส (Arena Royale, owner 2026-12-07) =====================
// Owner: "อยากได้โหมดใหม่ ทำเป็นเกม เก็บเวลล่าบอส" — chose: alone and with friends, the hero and everything it carries kept from day to
// day, the five bosses the game already has, and getting up again in a village (part 2 adds the bosses' cutscene and a Souls-style fight).
// Part 1 (this file): alone, on the whole map with no other heroes, no storm, no crates, no bounty and no sky drop: the hero starts in
// a village. Every camp keeps coming back. Monsters grow with the hero's level instead of the clock; each boss keeps the strength HUNT
// gives it, so a stronger hero beats it more easily. A kept hero levels past a match's 18 (HUNT.MAXL), from fighting only (no XP for
// waiting), and more slowly (HUNT.XP; past 18 each level is a quarter harder, b.js needXp).
// Falling: nothing drops and nobody is out (b.js kill hands the hero here); a few seconds later the hero gets up in the village nearest
// to where it fell (to the dungeon's nearest stair when it fell below ground), with everything it had.
// Kept in this browser (localStorage ar_hunt): level, xp, skill points and ranks, the five bonuses, both weapons with their traits and
// runes, armour, bag, coins, the special skill and its rank, the bosses beaten (and whose cutscene was seen), monsters slain and time
// played; the world's seed too. The boss fights themselves are arena-hunt-boss.js (part 2).
// Saved every HUNT.SAVE s, on a level, on a boss, when the hero falls, on leaving and when the page goes. Starting a new hero keeps the
// last one in ar_hunt_prev.
// Part 3, with friends: a room made with the game set to the Boss Hunt (c.js hostRoom, or the dialog's "เล่นกับเพื่อน") takes HUNT.ROOM
// players. Each friend's browser offers the hero it keeps ({t:'hh'} in the lobby); the host's browser runs the hunt on the host's world
// with every hero as its owner kept it, credits each one (bosses, monsters, time), and sends each friend's hero back to be kept there
// ({t:'hs'}: every HUNT.SAVE s, on a level, a boss, a fall, and when the friend leaves ({t:'hq'})). A friend keeps their own world, village
// and tracked boss. The host leaving ends the hunt for everyone ({t:'hx'}); a friend leaving takes their hero out of the world.
const HUNT=window.HUNT={MAXL:30,XP:.25,MOB:1,REVIVE:6,BOSSWAIT:180,SAVE:15,ROOM:4,
  // the bosses in the order the tracker suggests them: kind (CREEPS / the Eclipse kinds), recommended level, strength (a fixed scale).
  // Checked 2026-12-07 with a bot hero (no dodging, no runes or special skill) standing by each boss: at its level with a weapon and
  // armour of the tiers noted it wins Lava Titan Lv5 T1 33 s · Zombie King Lv10 T2 53 s · Ancient Lava Titan Lv15 T2 68 s ·
  // Overlord Lv21 T3 86 s (every potion) · Snow Queen Lv28 T4 80 s (Lv26 T4 falls at 16%)
  BOSS:[{key:'magma',kind:'magma',n:'ไททันลาวา',rec:5,k:1.3},{key:'zlord',kind:'zlord',n:'ราชาซอมบี้',rec:10,k:2.2},
    {key:'titan',kind:'boss',n:'ไททันลาวาบรรพกาล',rec:15,k:2},{key:'overlord',kind:'overlord',n:'จอมราชันย์สุริยคราส',rec:21,k:2},
    {key:'queen',kind:'snowqueen',n:'ราชินีหิมะ',rec:27,k:2}]};
const ArenaHunt=window.ArenaHunt=(()=>{
  'use strict';
  const KEY='ar_hunt',PREV='ar_hunt_prev';
  let req=null,S=null,saveT=0,homeT=0,err=0,ui=null,uiT=0,offered=null,offeredTo=null,quitT=0;
  const hero=()=>UMAP.get(myId);
  // whose kept hero a unit plays: this browser's (S); on the host, a friend's rides on its unit (u.hs) and is sent back to be kept there
  const saveOf=u=>!u||!u.hero?null:u.id===myId?S:u.hs||null;
  const num=(v,a,b,d)=>{v=+v;return Number.isFinite(v)?clamp(v,a,b):d};
  const int=(v,a,b,d)=>Math.round(num(v,a,b,d));
  const byKey=k=>HUNT.BOSS.find(B=>B.key===k);
  const beatenN=s=>HUNT.BOSS.filter(B=>s&&s.beat[B.key]).length;

  // ---------------------------------------------------------------- the kept hero ----------------------------------------------------------------
  function fresh(){return{v:1,seed:null,name:myName(),look:chosenLook,lvl:1,xp:0,pts:1,skl:[0,0,0],b:[0,0,0,0,0],wk:null,wt:-1,wv:0,wk2:null,wt2:-1,wv2:0,
    at:-1,bag:[1,1,0,0],gold:0,xs:0,xl:0,beat:{},seen:{},kills:{},mk:0,home:-1,play:0,made:Date.now(),saved:0}}
  // what comes back from storage is checked like anything else from outside: a bad field falls back, a bad file is no hero
  function check(o){
    if(!o||typeof o!=='object'||o.v!==1)return null;const s=fresh();
    s.seed=Number.isInteger(o.seed)?o.seed:null;
    s.name=typeof o.name==='string'&&o.name.trim()?o.name.trim().slice(0,12):s.name;s.look=int(o.look,0,LOOKS.length-1,0);
    s.lvl=int(o.lvl,1,99,1);s.xp=num(o.xp,0,1e8,0);s.pts=int(o.pts,0,99,0);s.skl=[0,1,2].map(i=>int(o.skl&&o.skl[i],0,i<2?4:3,0));
    s.b=[0,1,2,3,4].map(i=>num(o.b&&o.b[i],-.9,9,0));
    const wk=k=>typeof k==='string'&&Object.hasOwn(WEAPONS,k)?k:null;
    s.wk=wk(o.wk);s.wt=s.wk?int(o.wt,0,TIERS.length-1,0):-1;s.wv=s.wk?int(o.wv,0,2147483647,0):0;
    s.wk2=wk(o.wk2);s.wt2=s.wk2?int(o.wt2,0,TIERS.length-1,0):-1;s.wv2=s.wk2?int(o.wv2,0,2147483647,0):0;
    s.at=int(o.at,-1,ARMORS.length-1,-1);s.bag=[0,1,2,3].map(i=>int(o.bag&&o.bag[i],0,BAG[i]?BAG[i].max:9,0));s.gold=int(o.gold,0,1e9,0);
    s.xs=SPX[int(o.xs,0,SPX.length-1,0)]?int(o.xs,0,SPX.length-1,0):0;s.xl=s.xs?int(o.xl,1,3,1):0;
    // seen: the bosses whose full cutscene this hero has watched (arena-hunt-boss.js)
    for(const B of HUNT.BOSS){if(o.beat&&o.beat[B.key])s.beat[B.key]=1;if(o.seen&&o.seen[B.key])s.seen[B.key]=1;const k=int(o.kills&&o.kills[B.key],0,1e6,0);if(k)s.kills[B.key]=k}
    if(typeof o.track==='string'&&byKey(o.track))s.track=o.track;
    s.mk=int(o.mk,0,1e9,0);s.home=int(o.home,-1,999,-1);s.play=num(o.play,0,1e10,0);s.made=num(o.made,0,1e15,Date.now());s.saved=num(o.saved,0,1e15,0);
    if(window.ArenaClass)ArenaClass.checkSave(o,s);   // the online world's class and stat points
    return s}
  function load(){try{return check(JSON.parse(lsGet(KEY,'null')))}catch(e){return null}}
  function put(u,s){
    s.lvl=u.lvl;s.xp=Math.round(u.xp);s.pts=u.pts|0;s.skl=u.skl.slice(0,3);s.b=[u.dmgB,u.spdB,u.hpB,u.armorB,u.mrB].map(v=>+(+v||0).toFixed(4));
    s.wk=u.wk;s.wt=u.wt;s.wv=u.wv|0;s.wk2=u.wk2;s.wt2=u.wt2;s.wv2=u.wv2|0;s.at=u.at;s.bag=u.bag.slice(0,4);s.gold=Math.floor(u.gold||0);s.xs=u.xs|0;s.xl=u.xl|0;
    if(u.cls&&Array.isArray(u.st)){s.cls=u.cls;s.st=u.st.slice(0,4)}}   // the online world's class and stat points (arena-class.js)
  function save(){
    if(!S||!MC.hunt||state!=='play')return false;
    // a friend's browser keeps the hero as the host sent it last (its own copy of the unit lacks what snapshots leave out)
    if(net.mode==='client'){keep();saveT=0;return true}
    const u=hero();if(u&&u.hero){put(u,S);if(!u.dead)S.home=nearVillage(u);keep()}
    for(const v of units)if(v.hero&&v.hs)sendBack(v);
    saveT=0;return!!(u&&u.hero)}
  // in the online world (arena-mmo.js) this browser keeps only a copy of its character, for the menu (MMO.KEY), never the offline hero
  function keep(){S.saved=Date.now();if(MC.mmo&&window.ArenaMMO){ArenaMMO.keep(S);return}lsSet(KEY,JSON.stringify(S))}
  // one hero's save after something it did (a fall, getting up, a level, a boss): this browser's own, or a friend's sent back
  function saveHero(u){if(!S||!MC.hunt||state!=='play'||!u||!u.hero)return;
    if(u.id===myId){if(net.mode==='client'){keep();return}put(u,S);if(!u.dead)S.home=nearVillage(u);keep();return}
    if(u.hs)sendBack(u)}
  function sendBack(v){if(!v.ctrl||!net.tr||!net.cl||!net.cl[v.ctrl])return;put(v,v.hs);v.hs.saved=Date.now();try{net.tr.send(v.ctrl,{t:'hs',s:v.hs})}catch(e){}}
  function give(u,s){
    u.lvl=Math.min(s.lvl,MAXL);u.xp=u.lvl>=MAXL?0:s.xp;u.pts=s.pts;u.skl=s.skl.slice();[u.dmgB,u.spdB,u.hpB,u.armorB,u.mrB]=s.b;
    u.wk=s.wk;u.wt=s.wt;u.wv=s.wv;u.wk2=s.wk2;u.wt2=s.wt2;u.wv2=s.wv2;u.at=s.at;u.bag=s.bag.slice();u.gold=s.gold;u.xs=s.xs;u.xl=s.xl;
    u.cls=s.cls&&window.CLS&&Object.hasOwn(CLS.K,s.cls)?s.cls:null;u.st=u.cls&&Array.isArray(s.st)?s.st.slice(0,4):null;
    u.xcd=0;u.sta=100;u.blkT=0;u.rollT=0;u.erT=6+Math.random()*6;recalc(u,true)}

  // ---------------------------------------------------------------- villages ----------------------------------------------------------------
  function nearVillage(p){const V=WD.villages;if(!V||!V.length)return -1;
    // below ground the nearest village is the one nearest to the stair you came down
    if(inDG(p)&&WD.dg&&WD.dg.ents.length){let e=WD.dg.ents[0];for(const q of WD.dg.ents)if(dist(q,p)<dist(e,p))e=q;p=e}
    let b=0;for(let i=1;i<V.length;i++)if(dist(V[i],p)<dist(V[b],p))b=i;return b}
  // n: the n-th hero placed in this village at once (friends), a few steps further round the same spiral
  function spot(v,n){const k0=(n|0)*5;for(let k=k0;k<k0+60;k++){const a=k*2.39,d=k?50+k*16:0,p={x:v.x+Math.cos(a)*d,y:v.y+Math.sin(a)*d};
      if(walkable(p.x,p.y,32)&&!inWater(p.x,p.y)&&!houseAt(p))return p}return{x:v.x,y:v.y}}
  function place(u,i,n){const V=WD.villages,v=V[i>=0&&i<V.length?i:Math.max(0,V.findIndex(q=>q.main))]||{x:CX,y:CY};const p=spot(v,n);
    u.x=u.tx=p.x;u.y=u.ty=p.y;u.dash=null;u.leap=null;u.kb=null;return v}

  // ---------------------------------------------------------------- the match ----------------------------------------------------------------
  // monsters: as strong as a match would make them by the time a hero reaches this level (b.js mobPow), past 18 a little more each level
  // p: where a monster stands. The online world (arena-mmo.js) sets monsters by the land, not by the heroes in it
  function power(p){if(MC.mmo&&window.ArenaMMO)return p?ArenaMMO.zonePow(p):1;
    let L=1;for(const u of units)if(u.hero&&u.lvl>L)L=u.lvl;return(1+3*clamp((L-1)/17,0,1)+.15*Math.max(0,L-18))*HUNT.MOB}
  {const mp=mobPow;mobPow=function(t){return MC.hunt?power():mp(t)}}
  // the boss units: the vault's Zombie King, not the ones the night raises; the Overlord, not what it summons
  const isBoss=(m,B)=>m.mob&&m.kind===B.kind&&m.camp!==undefined&&m.camp>=0;
  function begin(){
    const s=req;req=null;S=s||fresh();saveT=0;homeT=0;
    // no storm (the d.js balance sims use the same still circle)
    // phase 0: the music's battle heat (a.js battleHeat) and the final-circle checks read the phase
    zone={x:CX,y:CY,r:99999,sx:CX,sy:CY,sr:99999,tx:CX,ty:CY,tr:99999,ph:0,st:'done',t:0,end:{x:CX,y:CY}};
    for(const c of WD.camps){c.maxRespawn=1e9}   // every camp keeps coming back
    for(const B of HUNT.BOSS)for(const m of units)if(isBoss(m,B)){m.hb=B.key;m.hk=B.k;mobScale(m,B.k);const c=WD.camps[m.camp];if(c)c.wait=HUNT.BOSSWAIT}
    for(const u of units)if(u.hero)u.team=1;   // one side: friends never hurt each other
    const u=hero();if(!u)return;give(u,S);const v=place(u,S.home);u.hsL=u.lvl;
    // friends: each plays the hero its own browser keeps (it came in with the lobby, forRoom), starting by the host
    let n=0;for(const f of units){if(!f.hero||f===u||!isHuman(f))continue;const p=(net.lobby||[]).find(p=>p.ctrl===f.ctrl);
      f.hs=p&&p.hs||Object.assign(fresh(),{name:f.name,look:f.look|0});give(f,f.hs);place(f,nearVillage(u),++n);f.hsL=f.lvl}
    if(typeof cam!=='undefined'){cam.x=u.x-W/2/Z;cam.y=u.y-H/2/Z}
    announce={txt:n?`⚔️ ล่าบอสกับเพื่อน · 👥 ${n+1} · Lv ${u.lvl}`:S.saved?`⚔️ ยินดีต้อนรับกลับ · ${v.name||''} · Lv ${u.lvl}`:'⚔️ ล่าบอส · ฟาร์มมอนสเตอร์เก็บเวล แล้วปราบบอสทั้ง 5',t:6};
    if(!S.saved||n)saveT=HUNT.SAVE}   // a new hero is kept on its first frame, and each friend's goes back then (the match is not playing yet here)
  {const nb=hostNewGame;hostNewGame=function(players,seed,cfg){const r=nb.apply(this,arguments);if(MC.hunt)try{begin()}catch(e){console.warn('hunt',e)}return r}}
  // a hunt start that never reached the world (an error, a menu click) must not turn the next match into a hunt
  {const h2=hostStartMatch2;hostStartMatch2=function(){try{return h2.apply(this,arguments)}finally{req=null}}}
  // b.js kill(): a hero of the hunt is down, not out
  function down(t,src){t.huntT=HUNT.REVIVE;t.deadAt=gameT;sndAt('death',t.x,t.y);
    emit({t:'f',s:`💀 ${t.name} ล้มลง`+(src&&src.mob&&src.name?` · ${src.name}`:''),v:[t.id]});
    if(isHuman(t))saveHero(t)}
  function revive(u){const v=place(u,nearVillage(u));
    u.dead=false;u.huntT=0;u.reviveT=0;u.hp=u.maxHp;u.mp=u.maxMp;u.stunT=0;u.rootT=0;u.slowT=0;u.burnT=0;u.ignT=0;u.ign=0;u.rotT=0;u.chillT=0;u.chill=0;
    u.spinT=0;u.lotusT=0;u.rapid=null;u.shieldHp=0;u.shieldT=0;u.lastDmgT=-99;u.atkCd=0;
    burstE(u.x,u.y,'#ffe27a',30);sndAt('revive',u.x,u.y);fxE('lvl',{id:u.id,x:u.x|0,y:u.y|0});fxE('tp',{x:u.x|0,y:u.y|0});
    emit({t:'a',s:'🏡 ฟื้นคืนชีพ'+(v.name?' · '+v.name:''),d:2.5,v:[u.id]});if(isHuman(u))saveHero(u)}
  {const k0=kill;kill=function(t,src){const live=!!t&&!t.dead,r=k0.apply(this,arguments);
    if(live&&t.dead&&MC.hunt&&S&&t.mob&&net.mode!=='client')try{
      const ks=src&&src.hero&&isHuman(src)?saveOf(src):null;if(ks)ks.mk++;
      const B=t.hb&&byKey(t.hb);if(B)for(const h of credited(t,src)){credit(h,B);saveHero(h)}}catch(e){}
    return r}}
  // a boss falls: every hero of its fight (fallen ones too) and every hero near it shares the kill
  function credited(m,src){const L=new Set(),f=window.ArenaHuntBoss&&ArenaHuntBoss.fightOf(m);
    if(f)for(const id of f.ids){const u=UMAP.get(id);if(u&&u.hero&&!u.gone)L.add(u)}
    for(const u of units)if(u.hero&&isHuman(u)&&dist(u,m)<1500)L.add(u);
    if(src&&src.hero&&isHuman(src))L.add(src);return[...L]}
  function credit(h,B){const s=saveOf(h);if(!s)return;const first=!s.beat[B.key];s.beat[B.key]=1;s.kills[B.key]=(s.kills[B.key]|0)+1;
    emit({t:'a',s:`⚔️ ${B.n} พ่ายแพ้!`+(first?` · ปราบแล้ว ${beatenN(s)}/${HUNT.BOSS.length}`:''),d:4,v:[h.id]});
    if(first&&beatenN(s)===HUNT.BOSS.length)emit({t:'f',s:Object.keys(net.cl||{}).length?`👑 ${h.name} ปราบบอสครบทั้ง 5 ตัว!`:'👑 ปราบบอสครบทั้ง 5 ตัว! คุณคือตำนานนักล่า',v:[h.id]});
    if(first&&s.track===B.key)delete s.track}
  function tick(dt){
    for(const u of units)if(u.hero&&u.dead&&u.huntT>0){u.huntT-=dt;if(u.huntT<=0)revive(u)}
    if(!S)return;
    for(const u of units){if(!u.hero||!isHuman(u))continue;const s=saveOf(u);if(!s)continue;s.play+=dt;if(u.hsL!==u.lvl){const was=u.hsL;u.hsL=u.lvl;if(was!==undefined)saveHero(u)}}
    if((saveT+=dt)>=HUNT.SAVE)save();
    // a boss well above a hero: say so once a visit, as that hero comes near
    if((homeT+=dt)>=1){homeT=0;for(const u of units){if(!u.hero||u.dead||!isHuman(u))continue;const w=u.hw||(u.hw=new Set());
      for(const m of units){if(!m.hb||m.dead||dist(m,u)>1100)continue;const B=byKey(m.hb);
        if(u.lvl<B.rec-2&&!w.has(B.key)){w.add(B.key);emit({t:'a',s:`⚠️ ${B.n} · เลเวลแนะนำ ${B.rec} · เลเวลคุณ ${u.lvl}`,d:3.5,v:[u.id]})}}}}}
  {const hu=hostUpdate;hostUpdate=function(dt){const r=hu.apply(this,arguments);if(MC.hunt&&state==='play'&&!gameOver)try{tick(dt)}catch(e){if(!err){err=1;console.warn('hunt',e)}}return r}}
  addEventListener('pagehide',()=>save());
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')save()});

  // ---------------------------------------------------------------- where to go ----------------------------------------------------------------
  function tracked(){if(!S)return null;const t=S.track&&byKey(S.track);return t||HUNT.BOSS.find(B=>!S.beat[B.key])||null}
  // the point the tracker leads to: the nearest standing body of that boss (or where it will come back); a stair first when the boss is
  // below ground and the hero is not, or the other way round
  function goal(B,u){let best=null,bd=1e18,live=false;
    for(const m of units){if(!m.hb||m.hb!==B.key)continue;const p=m.dead?m.home:m,d=(p.x-u.x)**2+(p.y-u.y)**2,ok=!m.dead;
      if(ok&&!live||ok===live&&d<bd){best=m;bd=d;live=ok}}
    if(!best)return null;const p=best.dead?best.home:best,D=WD.dg;
    if(D&&inDG(p)!==inDG(u)){const L=inDG(u)?D.ports:D.ents;let e=null,ed=1e18;for(const q of L){const d=(q.x-u.x)**2+(q.y-u.y)**2;if(d<ed){ed=d;e=q}}
      if(e)return{x:e.x,y:e.y,stair:inDG(u)?'up':'down',m:best}}
    return{x:p.x,y:p.y,m:best}}
  const meters=d=>{const m=d/10;return m>=1000?(m/1000).toFixed(1)+' km':Math.round(m/10)*10+' m'};   // Latin units: no short Thai keys in the dictionary
  // a boss of the hunt is fighting this hero: the music turns to the final-circle track (a.js pickMusic); a friend's screen knows its
  // fight from the snapshots (arena-hunt-boss.js)
  const bossFight=()=>{const f=window.ArenaHuntBoss&&ArenaHuntBoss.mine();if(f&&f.st==='fight')return true;
    const me=hero();return net.mode!=='client'&&!!me&&units.some(m=>m.hb&&!m.dead&&m.aggro===me&&!me.dead)};
  // in the online world: the channel and who is in it, and the level of the land where the hero stands
  function status(me){if(MC.mmo&&window.ArenaMMO)return`🌍 ${ArenaMMO.code} 👥 ${ArenaMMO.here()}   ⚔️ บอส ${beatenN(S)}/${HUNT.BOSS.length}   🧭 พื้นที่ Lv ${me?ArenaMMO.zoneLv(me):1}`;
    return`⚔️ บอส ${beatenN(S)}/${HUNT.BOSS.length}   ${isNight()?'🌙':'☀️'} ${fmtT(gameT)}   👹 ${S?S.mk:0}`}
  function line(me){const B=tracked();if(!B)return'👑 ปราบบอสครบแล้ว · ล่าซ้ำได้';return`🎯 ${B.n} · เลเวลแนะนำ ${B.rec}`+(me&&me.lvl<B.rec?' ⚠️':'')}

  // ---------------------------------------------------------------- HUD ----------------------------------------------------------------
  const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e};
  function build(){
    const root=el('section','hunt-panel');root.id='huntPanel';root.setAttribute('aria-label','ล่าบอส');
    const head=el('div','hunt-head'),title=el('span','hunt-title','⚔️ ล่าบอส'),count=el('span','hunt-count'),quit=el('button','hunt-quit','บันทึกและออก');
    quit.type='button';quit.id='huntQuit';head.append(title,count,quit);
    const list=el('ol','hunt-list');const rows=HUNT.BOSS.map(B=>{const li=el('li','hunt-boss'),nm=el('span','hunt-name',B.n),meta=el('span','hunt-meta'),arrow=el('span','hunt-arrow','➤');
      arrow.setAttribute('aria-hidden','true');li.append(arrow,nm,meta);li.dataset.key=B.key;li.tabIndex=0;li.setAttribute('role','button');
      const pick=e=>{e.preventDefault();e.stopPropagation();if(!S)return;if(S.track===B.key)delete S.track;else S.track=B.key;uiT=0};
      li.addEventListener('pointerdown',pick);li.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' ')pick(e)});list.append(li);return{B,li,meta,arrow}});
    const fell=el('div','hunt-fell');fell.setAttribute('aria-live','polite');
    quit.addEventListener('pointerdown',e=>{e.stopPropagation()});quit.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();leave()});
    root.append(head,list);document.body.append(root,fell);return{root,count,list,rows,fell}}
  function paint(){
    // booleans only: classList.toggle with an undefined force flips the class (MC.hunt is undefined in a battle royale)
    const me=hero(),on=!!(MC.hunt&&state==='play'&&S&&me);if(!ui){if(!on)return;ui=build()}
    ui.root.classList.toggle('on',on);ui.fell.classList.toggle('on',!!(on&&me.dead));if(!on)return;
    const now=performance.now();if(now-uiT<200)return;uiT=now;
    ui.count.textContent=beatenN(S)+'/'+HUNT.BOSS.length;const T=tracked();
    for(const r of ui.rows){const B=r.B,done=!!S.beat[B.key],tgt=T===B;r.li.classList.toggle('beat',done);r.li.classList.toggle('target',tgt);
      r.li.classList.toggle('low',!done&&me.lvl<B.rec);r.li.setAttribute('aria-pressed',tgt?'true':'false');
      if(tgt){const g=goal(B,me);if(g){const d=Math.hypot(g.x-me.x,g.y-me.y);
          r.meta.textContent=(g.stair==='down'?'ลงคุกใต้ดิน · ':g.stair==='up'?'ขึ้นจากคุกใต้ดิน · ':'')+(d<300?'ใกล้แล้ว':meters(d))+(done?' · ✓':' · Lv '+B.rec);
          r.arrow.style.transform=`rotate(${Math.atan2(g.y-me.y,g.x-me.x)}rad)`}else r.meta.textContent='Lv '+B.rec}
      else r.meta.textContent=done?'✓ ปราบแล้ว':'Lv '+B.rec}
    if(me.dead)ui.fell.textContent=`💀 คุณล้มลง · ฟื้นที่หมู่บ้านใน ${Math.max(1,Math.ceil(me.huntT||0))} วิ`}
  {const dh=drawHUD;drawHUD=function(){const r=dh.apply(this,arguments);try{paint()}catch(e){if(!err){err=1;console.warn('hunt hud',e)}}return r}}
  // the minimap: each boss a skull (grey once beaten); the one being tracked pulses; a boss below ground shows at the stairs while above
  {const dm=drawMinimap;drawMinimap=function(me,s){const R=dm.apply(this,arguments);
    try{if(!MC.hunt||!S||!me||!R)return R;const k=R.w/WORLD,T=tracked(),t=performance.now()/1000;ctx.save();ctx.beginPath();ctx.rect(R.x,R.y,R.w,R.h);ctx.clip();
      ctx.textAlign='center';ctx.textBaseline='middle';ctx.font=`${10*s}px system-ui,sans-serif`;
      for(const B of HUNT.BOSS){const g=goal(B,me);if(!g)continue;const x=R.x+g.x*k,y=R.y+g.y*k,tg=B===T,done=S.beat[B.key];
        if(tg){ctx.strokeStyle='#ffcf6a';ctx.lineWidth=1.6;ctx.beginPath();ctx.arc(x,y,6+4*(.5+.5*Math.sin(t*4)),0,7);ctx.stroke()}
        ctx.globalAlpha=done&&!tg?.45:1;ctx.fillStyle='rgba(0,0,0,.65)';ctx.beginPath();ctx.arc(x,y,6*s,0,7);ctx.fill();
        ctx.fillStyle=tg?'#ffd87a':done?'#c9c9c9':'#ff8a7a';ctx.fillText(g.stair?'⛓':'☠',x,y+.5);ctx.globalAlpha=1}
      ctx.restore()}catch(e){}
    return R}}
  // the feed (arena-hud.js) is written from y 115 down the right edge, where the tracker sits: below the tracker while it shows
  {const df=drawArenaFeed;drawArenaFeed=function(s){
    const box=MC.hunt&&ui&&ui.root.classList.contains('on')&&feedList.length?ui.root.getBoundingClientRect():null,dy=box&&box.bottom>0?box.bottom+8-115:0;
    if(dy<=0)return df.apply(this,arguments);ctx.save();ctx.translate(0,dy);try{return df.apply(this,arguments)}finally{ctx.restore()}}}
  // leaving: alone, save and go. A friend asks the host for the hero as it stands ({t:'hq'} → {t:'hs'}) and goes when it comes (or soon
  // after anyway); the host sends every friend's hero back, tells them the hunt is over ({t:'hx'}) and goes
  function leave(){if(!S||state!=='play'||quitT)return;AU.play('click');
    if(net.mode==='client'){quitT=setTimeout(()=>done(),1500);netSend({t:'hq'});return}
    save();if(net.mode==='host'&&net.tr){for(const cid in net.cl)net.tr.send(cid,{t:'hx'});try{net.tr.flush&&net.tr.flush()}catch(e){}}
    done()}
  function done(msg){clearTimeout(quitT);quitT=0;if(S&&net.mode==='client')keep();S=null;
    if(ui){ui.root.classList.remove('on');ui.fell.classList.remove('on')}leaveNet();showMenu();card();if(msg)menuMsg(msg,'#ffd27a')}

  // ---------------------------------------------------------------- with friends (part 3) ----------------------------------------------------------------
  // the host: a friend's hero comes in with the lobby (checked like a save from storage); the room starts once every friend's has
  function lobbyHero(cid,o){const p=(net.lobby||[]).find(p=>p.ctrl===cid);if(!p||state==='play')return;
    p.hs=check(o)||Object.assign(fresh(),{name:p.name,look:p.look|0});p.lv=p.hs.lvl;pushLobby()}
  function forRoom(){const wait=net.lobby.filter(p=>p.ctrl!=='host'&&!p.hs);
    if(wait.length){menuMsg('รอข้อมูลตัวละครของ '+wait.map(p=>p.name).join(', ')+'…');return false}
    menuMsg('');req=load()||fresh();return true}
  {const ho=hostOnData;hostOnData=function(cid,d){const r=ho.apply(this,arguments);
    try{if(d&&d.t==='hh')lobbyHero(cid,d.s);else if(d&&d.t==='hq'&&MC.hunt&&state==='play'){const u=units.find(u=>u.ctrl===cid&&u.hero);if(u&&u.hs)sendBack(u)}}
    catch(e){if(!err){err=1;console.warn('hunt net',e)}}return r}}
  // the host's own level shows in the lobby too (pushLobby draws it before sending it)
  {const rl=renderLobby;renderLobby=function(){try{const h=net.mode==='host'&&net.cfg&&net.cfg.hunt&&net.lobby&&net.lobby.find(p=>p.ctrl==='host');if(h)h.lv=(load()||{lvl:1}).lvl}catch(e){}
    return rl.apply(this,arguments)}}
  // a friend leaves: their hero leaves the world with them (no bot takes it over); what it carried went back to them
  {const hd=hostDrop;hostDrop=function(cid){
    if(MC.hunt&&state==='play')try{const u=units.find(u=>u.ctrl===cid&&u.hero);if(u){u.ctrl=null;u.gone=1;u.dead=true;u.hp=0;u.huntT=0;u.hs=null;
      emit({t:'f',s:`👋 ${u.name} ออกจากการล่า`})}}catch(e){}
    return hd.apply(this,arguments)}}
  // a friend's browser: in a Boss Hunt room's lobby it offers the hero it keeps (or a new one), once for each room it joins
  function offer(){if(net.mode!=='client'||!net.cfg||!net.cfg.hunt||offeredTo===net.code)return;offeredTo=net.code;offered=load()||fresh();netSend({t:'hh',s:offered})}
  // what the host sends back is this browser's hero as it stands: kept here with this browser's own world, village and tracked boss
  function back(o){if(!MC.hunt||state!=='play')return;const s=check(o);if(!s)return;
    // the online world: the server's word is the character (the first one names it); this browser keeps a copy for the menu
    if(MC.mmo){if(S&&s.made!==S.made)return;S=s;keep();if(quitT)done();return}
    if(!S||s.made!==S.made)return;   // not the hero this browser offered
    for(const k of ['seed','home','name','look'])s[k]=S[k];
    if(S.track&&!(s.beat[S.track]&&!S.beat[S.track]))s.track=S.track;else delete s.track;
    S=s;keep();if(quitT)done()}
  {const co=clientOnData;clientOnData=function(d){const r=co.apply(this,arguments);
    try{if(!d)return r;if(d.t==='lobby')offer();else if(d.t==='hs')back(d.s);else if(d.t==='hx'&&MC.hunt&&state==='play'&&S)done('เจ้าของห้องจบการล่าแล้ว · บันทึกตัวละครของคุณแล้ว')}
    catch(e){if(!err){err=1;console.warn('hunt net',e)}}return r}}
  {const ln=leaveNet;leaveNet=function(){offeredTo=null;return ln.apply(this,arguments)}}
  // the match starts on a friend's screen: the hero is the one offered; the bosses are known by their kind as on the host
  // in the online world the hero is the one the server sends back first ({t:'hs'} right after the start)
  function beginClient(){S=MC.mmo?null:offered&&offeredTo===net.code?offered:load()||fresh();offered=null;offeredTo=null;saveT=0;
    for(const B of HUNT.BOSS)for(const m of units)if(isBoss(m,B)){m.hb=B.key;m.hk=B.k}
    if(S)announce={txt:`⚔️ ล่าบอสกับเพื่อน · Lv ${S.lvl}`,t:6}}
  {const cs=clientStart2;clientStart2=function(d){const r=cs.apply(this,arguments);if(MC.hunt)try{beginClient()}catch(e){console.warn('hunt',e)}return r}}

  // ---------------------------------------------------------------- the menu ----------------------------------------------------------------
  const huntBtn=$('huntBtn');
  // a hero's name is the player's own words: never through the dictionary (translate="no")
  const who=s=>{const n=el('span','hunt-who',s.name);n.setAttribute('translate','no');return n};
  const beatOf=s=>s.beatN!==undefined?s.beatN|0:beatenN(s);
  const played=s=>{const h=Math.floor((s.play||0)/3600),m=Math.floor((s.play||0)%3600/60);return`เล่นไป ${h?h+' ชั่วโมง ':''}${m} นาที`};
  // the card: the online world's character (arena-mmo.js), else the hero kept in this browser, else what the mode is
  function card(){const d=huntBtn&&huntBtn.querySelector&&huntBtn.querySelector('.arena-action-description');if(!d)return;
    const w=window.ArenaMMO&&ArenaMMO.cached(),s=load();
    if(w)d.replaceChildren('ออนไลน์ · ',...(w.cls&&window.CLS&&CLS.K[w.cls]?[CLS.K[w.cls].ic+' ']:[]),who(w),` · Lv ${w.lvl} · บอส ${beatOf(w)}/${HUNT.BOSS.length}`);
    else if(s)d.replaceChildren('ออฟไลน์ · ',who(s),` · Lv ${s.lvl} · บอส ${beatenN(s)}/${HUNT.BOSS.length}`);
    else d.textContent='MMORPG · เก็บเวลไปเรื่อยๆ · บอส 5 ตัว'}
  let dlg=null,sure=false;
  // the dialog: the online world first (its character window, arena-mmo-chars.js: the server keeps those characters), then the hero
  // kept in this browser: alone, or with friends
  function dialog(){
    if(!dlg){dlg=el('dialog','hunt-dialog');dlg.id='huntDialog';dlg.setAttribute('aria-labelledby','huntDialogTitle');
      const h=el('h2','','🌍 โลกออนไลน์');h.id='huntDialogTitle';
      const wsub=el('p','hunt-dialog-sub','MMORPG · ผู้เล่นทุกคนอยู่ในโลกเดียวกัน · ตัวละครเก็บบนเซิร์ฟเวอร์'),wbox=el('div','hunt-world-box');wbox.id='huntWorldBox';
      const off=el('h3','hunt-dialog-part','เล่นออฟไลน์ · ตัวละครในเครื่องนี้'),info=el('div','hunt-save');info.id='huntSave';
      const go=el('button','go ghost hunt-go','เล่นคนเดียว'),fr=el('button','go ghost hunt-friends','👥 เล่นกับเพื่อน'),nw=el('button','go ghost hunt-new','เริ่มตัวละครใหม่'),no=el('button','go ghost small hunt-cancel','ยกเลิก');
      go.id='huntGo';fr.id='huntFriends';nw.id='huntNew';no.id='huntCancel';for(const b of [go,fr,nw,no])b.type='button';const warn=el('p','hunt-warn');warn.id='huntWarn';
      go.onclick=()=>{dlg.close();start(false)};fr.onclick=()=>{dlg.close();room()};no.onclick=()=>dlg.close();
      nw.onclick=()=>{if(!sure){sure=true;warn.textContent='แตะอีกครั้งเพื่อยืนยัน · ตัวละครเดิมจะถูกแทนที่';nw.classList.add('sure');return}dlg.close();start(true)};
      dlg.addEventListener('close',()=>{sure=false;warn.textContent='';nw.classList.remove('sure')});
      const row=el('div','hunt-offline');row.append(go,fr,nw);
      dlg.append(h,wsub,wbox,off,info,row,warn,no);document.body.append(dlg)}
    if(window.ArenaChars)ArenaChars.mount($('huntWorldBox'),()=>dlg.close());   // the copy first, the server's list when it comes
    const s=load();
    $('huntSave').replaceChildren(...(s?[who(s),` · Lv ${s.lvl} · บอส ${beatenN(s)}/${HUNT.BOSS.length} · ${played(s)}`]:['ยังไม่มีตัวละครในเครื่อง · เล่นคนเดียวเพื่อเริ่มตัวใหม่']));
    $('huntGo').textContent=s?'เล่นคนเดียว':'เล่นคนเดียว (ตัวใหม่)';$('huntNew').classList.toggle('hidden',!s);
    if(dlg.showModal)dlg.showModal();else dlg.setAttribute('open','');const f=$('huntWorld');if(f)f.focus()}
  function start(anew){
    if(state!=='menu')return;let s=anew?null:load();
    if(anew){const old=lsGet(KEY,null);if(old)lsSet(PREV,old)}
    if(!s)s=fresh();req=s;AU.init();AU.play('click');lsSet('ar_name',myName());leaveNet();net.qm=false;hostStartMatch()}
  // with friends: a room like any other (c.js hostRoom) with the game set to the Boss Hunt; friends find it in the room list or by its code
  function room(){if(state!=='menu')return;AU.init();AU.play('click');lsSet('ar_name',myName());hostRoom(0,1)}
  if(huntBtn)huntBtn.onclick=()=>{AU.init();AU.play('click');dialog()};
  // a battle royale picked after a hunt was asked for (or failed) is a battle royale
  for(const id of ['soloBtn','qmBtn','roomsBtn']){const b=$(id);if(b&&b.addEventListener)b.addEventListener('click',()=>{req=null},true)}
  {const sm=showMenu;showMenu=function(){const r=sm.apply(this,arguments);try{card()}catch(e){}return r}}
  setTimeout(card,60);

  return{pending:()=>!!req,players:()=>[{ctrl:'host',name:req.name,look:req.look}],cfg:n=>({n:Math.max(1,n),size:'L',hunt:1}),
    seed(ms){if(!Number.isInteger(req.seed))req.seed=Number.isInteger(ms)?ms:Math.floor(Math.random()*1e9);return req.seed},
    hasSeed:()=>!!req&&Number.isInteger(req.seed),
    down,power,status,line,save,load,leave,start,tracked,goal,bossFight,forRoom,saveOf,check,room,
    // for the online world (arena-mmo.js)
    fresh,give,place,sendBack,nearVillage,card,openDialog:()=>dialog(),get state(){return S}};
})();
