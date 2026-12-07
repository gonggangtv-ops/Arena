// ===================== BOSS HUNT · ล่าบอส (Arena Royale, owner 2026-12-07) =====================
// Owner: "อยากได้โหมดใหม่ ทำเป็นเกม เก็บเวลล่าบอส" — chose: alone and with friends (friends come in part 3), the hero and everything it
// carries kept from day to day, the five bosses the game already has, and getting up again in a village (part 2 adds the bosses'
// cutscene and a Souls-style fight).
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
const HUNT=window.HUNT={MAXL:30,XP:.25,MOB:1,REVIVE:6,BOSSWAIT:180,SAVE:15,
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
  let req=null,S=null,saveT=0,homeT=0,lastLvl=0,err=0,warned=new Set(),ui=null,uiT=0;
  const hero=()=>UMAP.get(myId);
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
    return s}
  function load(){try{return check(JSON.parse(lsGet(KEY,'null')))}catch(e){return null}}
  function put(u){
    S.lvl=u.lvl;S.xp=Math.round(u.xp);S.pts=u.pts|0;S.skl=u.skl.slice(0,3);S.b=[u.dmgB,u.spdB,u.hpB,u.armorB,u.mrB].map(v=>+(+v||0).toFixed(4));
    S.wk=u.wk;S.wt=u.wt;S.wv=u.wv|0;S.wk2=u.wk2;S.wt2=u.wt2;S.wv2=u.wv2|0;S.at=u.at;S.bag=u.bag.slice(0,4);S.gold=Math.floor(u.gold||0);S.xs=u.xs|0;S.xl=u.xl|0}
  function save(){
    if(!S||!MC.hunt||state!=='play')return false;const u=hero();if(!u||!u.hero)return false;
    put(u);if(!u.dead)S.home=nearVillage(u);S.saved=Date.now();saveT=0;lsSet(KEY,JSON.stringify(S));return true}
  function give(u,s){
    u.lvl=Math.min(s.lvl,MAXL);u.xp=u.lvl>=MAXL?0:s.xp;u.pts=s.pts;u.skl=s.skl.slice();[u.dmgB,u.spdB,u.hpB,u.armorB,u.mrB]=s.b;
    u.wk=s.wk;u.wt=s.wt;u.wv=s.wv;u.wk2=s.wk2;u.wt2=s.wt2;u.wv2=s.wv2;u.at=s.at;u.bag=s.bag.slice();u.gold=s.gold;u.xs=s.xs;u.xl=s.xl;
    u.xcd=0;u.sta=100;u.blkT=0;u.rollT=0;u.erT=6+Math.random()*6;recalc(u,true)}

  // ---------------------------------------------------------------- villages ----------------------------------------------------------------
  function nearVillage(p){const V=WD.villages;if(!V||!V.length)return -1;
    // below ground the nearest village is the one nearest to the stair you came down
    if(inDG(p)&&WD.dg&&WD.dg.ents.length){let e=WD.dg.ents[0];for(const q of WD.dg.ents)if(dist(q,p)<dist(e,p))e=q;p=e}
    let b=0;for(let i=1;i<V.length;i++)if(dist(V[i],p)<dist(V[b],p))b=i;return b}
  function spot(v){for(let k=0;k<60;k++){const a=k*2.39,d=k?50+k*16:0,p={x:v.x+Math.cos(a)*d,y:v.y+Math.sin(a)*d};
      if(walkable(p.x,p.y,32)&&!inWater(p.x,p.y)&&!houseAt(p))return p}return{x:v.x,y:v.y}}
  function place(u,i){const V=WD.villages,v=V[i>=0&&i<V.length?i:Math.max(0,V.findIndex(q=>q.main))]||{x:CX,y:CY};const p=spot(v);
    u.x=u.tx=p.x;u.y=u.ty=p.y;u.dash=null;u.leap=null;u.kb=null;return v}

  // ---------------------------------------------------------------- the match ----------------------------------------------------------------
  // monsters: as strong as a match would make them by the time a hero reaches this level (b.js mobPow), past 18 a little more each level
  function power(){let L=1;for(const u of units)if(u.hero&&u.lvl>L)L=u.lvl;return(1+3*clamp((L-1)/17,0,1)+.15*Math.max(0,L-18))*HUNT.MOB}
  {const mp=mobPow;mobPow=function(t){return MC.hunt?power():mp(t)}}
  // the boss units: the vault's Zombie King, not the ones the night raises; the Overlord, not what it summons
  const isBoss=(m,B)=>m.mob&&m.kind===B.kind&&m.camp!==undefined&&m.camp>=0;
  function begin(){
    const s=req;req=null;S=s||fresh();warned=new Set();saveT=0;homeT=0;
    // no storm (the d.js balance sims use the same still circle)
    // phase 0: the music's battle heat (a.js battleHeat) and the final-circle checks read the phase
    zone={x:CX,y:CY,r:99999,sx:CX,sy:CY,sr:99999,tx:CX,ty:CY,tr:99999,ph:0,st:'done',t:0,end:{x:CX,y:CY}};
    for(const c of WD.camps){c.maxRespawn=1e9}   // every camp keeps coming back
    for(const B of HUNT.BOSS)for(const m of units)if(isBoss(m,B)){m.hb=B.key;m.hk=B.k;mobScale(m,B.k);const c=WD.camps[m.camp];if(c)c.wait=HUNT.BOSSWAIT}
    for(const u of units)if(u.hero)u.team=1;   // one side: the friends of part 3 never hurt each other
    const u=hero();if(!u)return;give(u,S);const v=place(u,S.home);lastLvl=u.lvl;
    if(typeof cam!=='undefined'){cam.x=u.x-W/2/Z;cam.y=u.y-H/2/Z}
    announce={txt:S.saved?`⚔️ ยินดีต้อนรับกลับ · ${v.name||''} · Lv ${u.lvl}`:'⚔️ ล่าบอส · ฟาร์มมอนสเตอร์เก็บเวล แล้วปราบบอสทั้ง 5',t:6};
    if(!S.saved)saveT=HUNT.SAVE}   // a new hero is kept on its first frame (the match is not playing yet here)
  {const nb=hostNewGame;hostNewGame=function(players,seed,cfg){const r=nb.apply(this,arguments);if(MC.hunt)try{begin()}catch(e){console.warn('hunt',e)}return r}}
  // a hunt start that never reached the world (an error, a menu click) must not turn the next match into a hunt
  {const h2=hostStartMatch2;hostStartMatch2=function(){try{return h2.apply(this,arguments)}finally{req=null}}}
  // b.js kill(): a hero of the hunt is down, not out
  function down(t,src){t.huntT=HUNT.REVIVE;t.deadAt=gameT;sndAt('death',t.x,t.y);
    emit({t:'f',s:`💀 ${t.name} ล้มลง`+(src&&src.mob&&src.name?` · ${src.name}`:''),v:[t.id]});
    if(isHuman(t))save()}
  function revive(u){const v=place(u,nearVillage(u));
    u.dead=false;u.huntT=0;u.reviveT=0;u.hp=u.maxHp;u.mp=u.maxMp;u.stunT=0;u.rootT=0;u.slowT=0;u.burnT=0;u.ignT=0;u.ign=0;u.rotT=0;u.chillT=0;u.chill=0;
    u.spinT=0;u.lotusT=0;u.rapid=null;u.shieldHp=0;u.shieldT=0;u.lastDmgT=-99;u.atkCd=0;
    burstE(u.x,u.y,'#ffe27a',30);sndAt('revive',u.x,u.y);fxE('lvl',{id:u.id,x:u.x|0,y:u.y|0});fxE('tp',{x:u.x|0,y:u.y|0});
    emit({t:'a',s:'🏡 ฟื้นคืนชีพ'+(v.name?' · '+v.name:''),d:2.5,v:[u.id]});if(isHuman(u))save()}
  {const k0=kill;kill=function(t,src){const live=!!t&&!t.dead,r=k0.apply(this,arguments);
    if(live&&t.dead&&MC.hunt&&S&&t.mob)try{
      if(src&&src.hero&&isHuman(src))S.mk++;
      const B=t.hb&&byKey(t.hb);if(B){const first=!S.beat[B.key];S.beat[B.key]=1;S.kills[B.key]=(S.kills[B.key]|0)+1;
        emit({t:'a',s:`⚔️ ${B.n} พ่ายแพ้!`+(first?` · ปราบแล้ว ${beatenN(S)}/${HUNT.BOSS.length}`:''),d:4});
        if(first&&beatenN(S)===HUNT.BOSS.length)emit({t:'f',s:'👑 ปราบบอสครบทั้ง 5 ตัว! คุณคือตำนานนักล่า'});
        if(first&&S.track===B.key)delete S.track;save()}}catch(e){}
    return r}}
  function tick(dt){
    for(const u of units)if(u.hero&&u.dead&&u.huntT>0){u.huntT-=dt;if(u.huntT<=0)revive(u)}
    const u=hero();if(!S||!u)return;S.play+=dt;
    if(u.lvl!==lastLvl){lastLvl=u.lvl;save()}
    if((saveT+=dt)>=HUNT.SAVE)save();
    // a boss well above the hero: say so once a visit, as the hero comes near
    if((homeT+=dt)>=1){homeT=0;if(!u.dead)for(const m of units){if(!m.hb||m.dead||dist(m,u)>1100)continue;const B=byKey(m.hb);
      if(u.lvl<B.rec-2&&!warned.has(B.key)){warned.add(B.key);emit({t:'a',s:`⚠️ ${B.n} · เลเวลแนะนำ ${B.rec} · เลเวลคุณ ${u.lvl}`,d:3.5,v:[u.id]})}}}}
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
  // a boss of the hunt is fighting a hero: the music turns to the final-circle track (a.js pickMusic)
  const bossFight=()=>units.some(m=>m.hb&&!m.dead&&m.aggro&&m.aggro.hero&&!m.aggro.dead);
  function status(me){return`⚔️ บอส ${beatenN(S)}/${HUNT.BOSS.length}   ${isNight()?'🌙':'☀️'} ${fmtT(gameT)}   👹 ${S?S.mk:0}`}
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
  function leave(){if(!S||state!=='play')return;AU.play('click');save();S=null;if(ui){ui.root.classList.remove('on');ui.fell.classList.remove('on')}leaveNet();showMenu();card()}

  // ---------------------------------------------------------------- the menu ----------------------------------------------------------------
  const huntBtn=$('huntBtn');
  // a hero's name is the player's own words: never through the dictionary (translate="no")
  const who=s=>{const n=el('span','hunt-who',s.name);n.setAttribute('translate','no');return n};
  function card(){const d=huntBtn&&huntBtn.querySelector&&huntBtn.querySelector('.arena-action-description');if(!d)return;const s=load();
    if(s)d.replaceChildren('เล่นต่อ · ',who(s),` · Lv ${s.lvl} · บอส ${beatenN(s)}/${HUNT.BOSS.length}`);else d.textContent='เก็บเวล · ตัวละครถาวร · บอส 5 ตัว'}
  let dlg=null,sure=false;
  function dialog(s){
    if(!dlg){dlg=el('dialog','hunt-dialog');dlg.id='huntDialog';dlg.setAttribute('aria-labelledby','huntDialogTitle');
      const h=el('h2','','⚔️ ล่าบอส');h.id='huntDialogTitle';const sub=el('p','hunt-dialog-sub','ตัวละครที่บันทึกไว้ในเครื่องนี้'),info=el('div','hunt-save');info.id='huntSave';
      const go=el('button','go hunt-go','เล่นต่อ'),nw=el('button','go ghost hunt-new','เริ่มตัวละครใหม่'),no=el('button','go ghost small hunt-cancel','ยกเลิก');
      go.id='huntGo';nw.id='huntNew';no.id='huntCancel';for(const b of [go,nw,no])b.type='button';const warn=el('p','hunt-warn');warn.id='huntWarn';
      go.onclick=()=>{dlg.close();start(false)};no.onclick=()=>dlg.close();
      nw.onclick=()=>{if(!sure){sure=true;warn.textContent='แตะอีกครั้งเพื่อยืนยัน · ตัวละครเดิมจะถูกแทนที่';nw.classList.add('sure');return}dlg.close();start(true)};
      dlg.addEventListener('close',()=>{sure=false;warn.textContent='';nw.classList.remove('sure')});
      dlg.append(h,sub,info,go,nw,warn,no);document.body.append(dlg)}
    const h=Math.floor(s.play/3600),m=Math.floor(s.play%3600/60);
    $('huntSave').replaceChildren(who(s),` · Lv ${s.lvl} · บอส ${beatenN(s)}/${HUNT.BOSS.length} · เล่นไป ${h?h+' ชั่วโมง ':''}${m} นาที`);
    if(dlg.showModal)dlg.showModal();else dlg.setAttribute('open','');$('huntGo').focus()}
  function start(anew){
    if(state!=='menu')return;let s=anew?null:load();
    if(anew){const old=lsGet(KEY,null);if(old)lsSet(PREV,old)}
    if(!s)s=fresh();req=s;AU.init();AU.play('click');lsSet('ar_name',myName());leaveNet();net.qm=false;hostStartMatch()}
  if(huntBtn)huntBtn.onclick=()=>{AU.init();AU.play('click');const s=load();if(s)dialog(s);else start(false)};
  // a battle royale picked after a hunt was asked for (or failed) is a battle royale
  for(const id of ['soloBtn','qmBtn','roomsBtn']){const b=$(id);if(b&&b.addEventListener)b.addEventListener('click',()=>{req=null},true)}
  {const sm=showMenu;showMenu=function(){const r=sm.apply(this,arguments);try{card()}catch(e){}return r}}
  setTimeout(card,60);

  return{pending:()=>!!req,players:()=>[{ctrl:'host',name:req.name,look:req.look}],cfg:n=>({n:Math.max(1,n),size:'L',hunt:1}),
    seed(ms){if(!Number.isInteger(req.seed))req.seed=Number.isInteger(ms)?ms:Math.floor(Math.random()*1e9);return req.seed},
    hasSeed:()=>!!req&&Number.isInteger(req.seed),
    down,power,status,line,save,load,leave,start,tracked,goal,bossFight,get state(){return S}};
})();
