// ===================== BOSS HUNT · the boss fights (part 2): cutscene, a wall of mist and a Souls-style fight (owner 2026-12-07) =====================
// Owner: "เกิดที่หมู่บ้าน แต่ตอนสู้บอสอยากได้เข้าคัทชีน และการต่อสู้แบบเกม soul"
//  · a boss's ground is a circle round where it lives (its leash + 100, kept between 420 and 950, so a hero inside is always one it
//    chases). A hero walking in starts the fight: a cutscene the first time this hero meets that boss (letterbox bars, the camera flies
//    to the boss and circles it, its name and title, a roar; a tap or any key skips) and a short name card on later tries. Alone, the
//    world holds still meanwhile; the boss is then set on whoever walked in.
//  · a wall of mist closes the circle: nobody inside gets out until the boss or every hero inside falls. The boss's health is a long
//    bar at the bottom of the screen, with the damage just taken shown fading.
//  · the boss's swing winds up for HUNTB.WIND s with a red sector filling on the ground under it (arena-feel.js's wind-up, stretched)
//  · the hero's dash (Shift) becomes a roll paid from stamina instead of a 45 s cooldown, in the whole hunt: still untouchable while
//    rolling, and a perfect roll still makes the next blow critical (t1.js tpsGuard). Stamina is a thin bar under the hero frame and
//    comes back after a short breath.
//  · health potions are the flasks: walking into any village tops them up to 3 + one per boss ever beaten (at most 9)
//  · every hero inside falls: "สิ้นชีพ"; the boss heals in full and goes home, the mist lifts; the heroes get up in a village as usual
//    (arena-hunt.js). The boss falls: "ปราบสำเร็จ" and its name; the mist lifts.
// With friends (part 3): the world does not hold still, and the boss takes no harm until its fight begins. The full cutscene plays
// while any hero inside has not seen it; a skip ends that screen's view, and the fight begins once every hero inside has skipped. The
// host's fights near each friend, the boss wind-ups and the friend's own stamina ride in their snapshots (hu); the banners are an
// event (hb) for the heroes of that fight; each hero's flasks count the bosses their own kept hero has beaten.
// CAM: how tall each boss's model stands (world units). The cutscene looks at LIFT of that height, from CAMD heights away and EL
// (radians) above the ground, so a man-sized zombie king and a towering titan both fill the frame whole.
const HUNTB=window.HUNTB={WIND:.8,FLASK:3,FLASKMAX:9,ROLL:28,ROLLCD:.5,ROLLT:.24,STAREG:36,STARGT:.8,INTRO:4.8,SHORT:1.8,BANNER:3.6,
  CAMD:2.7,LIFT:.3,EL:.5,CAM:{magma:200,zlord:200,titan:390,overlord:350,queen:280},
  TITLE:{magma:'ผู้พิทักษ์แดนเถ้าถ่าน',zlord:'จ้าวแห่งห้องสมบัติใต้ดิน',titan:'ผู้เฝ้าปราสาทลาวา',overlord:'เจ้าแห่งแท่นสุริยคราส',queen:'ผู้ครองบัลลังก์น้ำแข็ง'},
  TINT:{magma:'#ff9a5a',zlord:'#a8ffa0',titan:'#ff7a4a',overlord:'#c2a8ff',queen:'#a8dcff'}};
const ArenaHuntBoss=window.ArenaHuntBoss=(()=>{
  'use strict';
  // boss id → {m,B,x,y,R,st:'intro'|'fight',t,T,full,ids,sk}; on a friend's screen, the host's fights near it (from the snapshots)
  const fights=new Map();
  let banner=null,err=0,ui=null,skipAsk=false,viewSkip=null;
  const byKey=k=>HUNT.BOSS.find(B=>B.key===k);
  // playing alone: the host with no friend connected (a friend's screen never is)
  const alone=()=>net.mode!=='client'&&!Object.keys(net.cl||{}).length;
  const radius=m=>clamp(((m.def&&m.def.leash)||420)+100,420,950);
  const hunters=()=>units.filter(u=>u.hero&&!u.dead&&isHuman(u));
  const mine=()=>{for(const f of fights.values())if(f.ids.has(myId))return f;return null};
  // the flasks a hero's villages fill: by the bosses that hero's kept hero has beaten
  const flasks=u=>{const S=ArenaHunt.saveOf(u||UMAP.get(myId))||ArenaHunt.state;const n=S?HUNT.BOSS.filter(B=>S.beat[B.key]).length:0;return Math.min(HUNTB.FLASKMAX,HUNTB.FLASK+n)};

  // ---------------------------------------------------------------- the fight (host) ----------------------------------------------------------------
  function open(m){
    const B=byKey(m.hb);if(!B)return;const R=radius(m),ids=new Set();
    for(const u of hunters())if(Math.hypot(u.x-m.home.x,u.y-m.home.y)<R)ids.add(u.id);if(!ids.size)return;
    // the full cutscene while any hero inside has not watched this boss's yet (each one's kept hero remembers: seen)
    const saves=[...ids].map(id=>ArenaHunt.saveOf(UMAP.get(id))).filter(Boolean),full=!saves.length||saves.some(s=>!(s.seen&&s.seen[B.key]));
    const f={m,B,x:m.home.x,y:m.home.y,R,st:'intro',t:0,T:full?HUNTB.INTRO:HUNTB.SHORT,full,ids,sk:new Set()};
    fights.set(m.id,f);if(full)for(const s of saves){s.seen=s.seen||{};s.seen[B.key]=1}
    // the boss turns to the hero who walked in (r4.js eases its turn), so the cutscene meets its face, not its back
    const h=hunters().filter(u=>f.ids.has(u.id)).sort((a,b)=>dist(a,m)-dist(b,m))[0],d=h&&Math.hypot(h.x-m.x,h.y-m.y);
    if(d>1){m.fx=(h.x-m.x)/d;m.fy=(h.y-m.y)/d}
    m.aggro=null;m.fw=null;skipAsk=false}
  function engage(f){f.st='fight';f.t=0;const h=[...f.ids].map(id=>UMAP.get(id)).find(u=>u&&!u.dead);
    if(h&&!f.m.dead)f.m.aggro=h;sndAt('roar',f.m.x,f.m.y);emit({t:'k',a:9,x:f.m.x|0,y:f.m.y|0})}
  // the boss gets back up, whole, at home: its phases, cooldowns and strength as when the hunt began
  function reset(m){mobScale(m,m.hk||m.scale||1);m.hp=m.maxHp;m.aggro=null;m.fw=null;m.combo=null;m.busyT=0;m.stunT=0;m.rootT=0;m.slowT=0;
    m.burnT=0;m.ignT=0;m.ign=0;m.rotT=0;m.chillT=0;m.kb=null;m.dash=null;m.x=m.home.x;m.y=m.home.y}
  function close(f,won){fights.delete(f.m.id);
    if(!won)reset(f.m);
    emit({t:'hb',won:won?1:0,n:f.B.n,w:[...f.ids]});   // the banner, on the screens of this fight's heroes (applyEvent below)
    emit({t:'f',s:won?`⚔️ ปราบสำเร็จ · ${f.B.n}`:`💀 สิ้นชีพ · ${f.B.n} กลับสู่ที่มั่น`})}
  function tick(dt){
    // a hero walks onto a boss's ground
    for(const m of units){if(!m.hb||m.dead||fights.has(m.id))continue;const R=radius(m);
      for(const u of hunters())if(Math.abs(u.x-m.home.x)<R&&Math.abs(u.y-m.home.y)<R&&Math.hypot(u.x-m.home.x,u.y-m.home.y)<R-20){open(m);break}}
    for(const f of [...fights.values()]){
      if(f.st==='intro'){f.t+=dt;f.m.aggro=null;f.m.fw=null;if(f.t>=f.T)engage(f);continue}
      f.t+=dt;
      // late comers join; nobody inside leaves through the mist
      for(const u of units){if(!u.hero||u.dead||!isHuman(u))continue;const d=Math.hypot(u.x-f.x,u.y-f.y);
        if(!f.ids.has(u.id)){if(d<f.R-20)f.ids.add(u.id);continue}
        const lim=f.R-u.r-4;if(d>lim){const k=lim/d;u.x=f.x+(u.x-f.x)*k;u.y=f.y+(u.y-f.y)*k;u.kb=null}}
      if(f.m.dead){close(f,true);continue}
      const up=[...f.ids].map(id=>UMAP.get(id)).filter(u=>u&&!u.dead);
      if(!up.length){close(f,false);continue}
      if(!f.m.aggro||f.m.aggro.dead||!f.ids.has(f.m.aggro.id))f.m.aggro=up[0]}
    // the boss's swing winds up longer than a camp's: arena-feel.js starts it (u.fw, t = T) inside its own block, where a wrapper of
    // feelWindOf never reaches, so a new wind-up is stretched here on the frame it began (nothing has counted it down yet)
    for(const m of units){const F=m.fw;if(!m.hb||!F||F.hx||m.dead)continue;F.hx=1;if(F.T<HUNTB.WIND){F.t+=HUNTB.WIND-F.T;F.T=HUNTB.WIND;m.atkCd=Math.max(m.atkCd,HUNTB.WIND+.5);m.atkAnim=.3+HUNTB.WIND}}
    // stamina comes back after a breath; flasks fill in the villages
    for(const u of units){if(!u.hero||u.dead)continue;if(u.sta===undefined)u.sta=100;
      if(gameT-(u.staT??-9)>HUNTB.STARGT&&!u.blk)u.sta=Math.min(100,u.sta+HUNTB.STAREG*dt)}
    if((tick.v=(tick.v||0)+dt)>=1){tick.v=0;
      for(const u of hunters()){if(u.flT===undefined)u.flT=gameT;const N=flasks(u);if(u.bag[0]>=N||gameT-u.lastDmgT<2||[...fights.values()].some(f=>f.ids.has(u.id)))continue;
        // a hero who has just come into the world (or the online world) fills up without a word: it would cover the welcome
        if(!WD.villages.some(v=>dist(u,v)<(v.r||400)))continue;u.bag[0]=N;if(gameT-u.flT<3)continue;sndAt('chest',u.x,u.y);
        fxTextFor(u.x,u.y-84,`🧪 เติมยาที่หมู่บ้าน ${N}/${N}`,'#a8ffbc',1.6,[u.id])}}}
  // alone, the world holds still while the cutscene plays (the outermost hostUpdate: nothing else runs)
  {const hu=hostUpdate;hostUpdate=function(dt){
    if(MC.hunt&&state==='play'&&!gameOver&&alone()){const f=mine();if(f&&f.st==='intro'){f.t+=dt;if(skipAsk||f.t>=f.T){skipAsk=false;engage(f)}return}}
    const r=hu.apply(this,arguments);
    if(MC.hunt&&state==='play'&&!gameOver)try{tick(dt)}catch(e){if(!err){err=1;console.warn('hunt boss',e)}}
    return r}}
  {const nb=hostNewGame;hostNewGame=function(){fights.clear();banner=null;skipAsk=false;viewSkip=null;return nb.apply(this,arguments)}}
  // with friends the world does not hold still during the cutscene: the boss takes no harm until its fight begins
  {const dd=dealDamage;dealDamage=function(t){if(MC.hunt&&t&&t.hb){const f=fights.get(t.id);if(f&&f.st==='intro')return 0}return dd.apply(this,arguments)}}
  // the dash becomes a roll paid from stamina (t1.js): the 45 s cooldown is the roll's own short one
  {const td=tpsDodge;tpsDodge=function(u,dx,dy){
    if(!MC.hunt||!u||!u.hero)return td.apply(this,arguments);
    if(u.dead||u.stunT>0||u.dash||u.leap||u.kb||u.fuseT>0||u.rootT>0||u.dgcd>0)return;
    const sta=u.sta??100;if(sta<HUNTB.ROLL*.5){if(isHuman(u))fxTextFor(u.x,u.y-84,'เหนื่อย!','#ffb0a0',.7,[u.id]);return}
    const cd=DASH_CD;DASH_CD=HUNTB.ROLLCD;try{td.call(this,u,dx,dy)}finally{DASH_CD=cd}
    if(u.dash){u.dash.t=HUNTB.ROLLT;u.sta=Math.max(0,sta-HUNTB.ROLL);u.staT=gameT}}}

  // ---------------------------------------------------------------- the cutscene camera (r4.js reads it) ----------------------------------------------------------------
  // the full cutscene: the camera leaves the hero, glides round to the hero's side of the boss, comes down to HUNTB.EL and circles a
  // little while the name shows, then flies back. k scales r4.js' play distance (camNear .76 × 1060) to HUNTB.CAMD boss heights.
  const ease=k=>k<.5?2*k*k:1-Math.pow(-2*k+2,2)/2;
  let side=null;   // {f,yaw}: the side the camera comes from, fixed when the cutscene starts
  function cine(){if(!MC.hunt||state!=='play')return null;const f=mine();if(!f||f.st!=='intro'||viewSkip===f)return null;
    const h=UMAP.get(myId)||f.m,b=f.m,k=clamp(f.t/f.T,0,1);
    if(!f.full)return{x:lerp(h.x,b.x,.35),y:lerp(h.y,b.y,.35),yaw:0,el:.9,k:.82,lift:0};
    if(!side||side.f!==f)side={f,yaw:Math.atan2(h.x-b.x,h.y-b.y)};
    const p=k<.28?ease(k/.28):k<.8?1:1-ease((k-.8)/.2),H=(HUNTB.CAM&&HUNTB.CAM[f.B.key])||b.r*5,
      base=(camNear?.76:1)*1060,orbit=.35*(clamp((k-.1)/.8,0,1)-.5);
    return{x:lerp(h.x,b.x,p),y:lerp(h.y,b.y,p),yaw:p*(side.yaw+orbit),el:lerp(camNear?1.04:1,HUNTB.EL,p),k:lerp(1,H*HUNTB.CAMD/base,p),lift:p*H*HUNTB.LIFT}}
  // alone, a skip ends the cutscene. With friends it ends this screen's view, and the fight begins once every hero inside has skipped
  // (or the cutscene runs out): a friend's skip goes to the host ({t:'hk'})
  function skip(){const f=mine();if(!f||f.st!=='intro')return;if(alone()){skipAsk=true;return}
    viewSkip=f;if(net.mode==='client')netSend({t:'hk'});else vote(f,myId)}
  function vote(f,id){if(!f||f.st!=='intro'||!f.sk)return;f.sk.add(id);
    if([...f.ids].every(i=>{const u=UMAP.get(i);return!u||u.dead||!isHuman(u)||f.sk.has(i)}))f.t=Math.max(f.t,f.T-.3)}
  addEventListener('keydown',e=>{if(e.target&&e.target.tagName==='INPUT')return;if(cine()){e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)skip()}},true);

  // ---------------------------------------------------------------- the views ----------------------------------------------------------------
  const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e};
  function build(){
    const cineEl=el('div','hunt-cine'),top=el('div','hunt-cine-bar top'),bot=el('div','hunt-cine-bar bottom'),card=el('div','hunt-cine-card'),
      name=el('h2','hunt-cine-name'),title=el('p','hunt-cine-title'),skipB=el('button','hunt-skip','ข้าม ▸');
    skipB.type='button';skipB.addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();skip()});card.append(name,title);cineEl.append(top,bot,card,skipB);
    cineEl.addEventListener('pointerdown',e=>{e.preventDefault();skip()});
    const bar=el('div','hunt-bossbar'),bn=el('div','hunt-bossbar-name'),track=el('div','hunt-bossbar-track'),chip=el('div','hunt-bossbar-chip'),fill=el('div','hunt-bossbar-fill');
    track.append(chip,fill);bar.append(bn,track);
    const ban=el('div','hunt-banner'),bt=el('div','hunt-banner-text'),bs=el('div','hunt-banner-sub');ban.append(bt,bs);
    document.body.append(cineEl,bar,ban);return{cineEl,name,title,card,bar,bn,fill,chip,ban,bt,bs,chipV:1,lastHp:1}}
  function paint(){
    const on=!!(MC.hunt&&state==='play');if(!ui){if(!on)return;ui=build()}
    const f=on?mine():null,intro=!!(f&&f.st==='intro'&&viewSkip!==f),fight=!!(f&&f.st==='fight');
    ui.cineEl.classList.toggle('on',intro);ui.cineEl.classList.toggle('short',!!(intro&&!f.full));
    if(intro){const k=f.t/f.T,showCard=!f.full||k>.3&&k<.9;ui.card.classList.toggle('on',showCard);
      if(ui.name.dataset.key!==f.B.key){ui.name.dataset.key=f.B.key;ui.name.textContent=f.B.n;ui.title.textContent=HUNTB.TITLE[f.B.key]||'';
        ui.card.style.setProperty('--tint',HUNTB.TINT[f.B.key]||'#ffd77a')}}
    ui.bar.classList.toggle('on',fight);
    if(fight){const m=f.m,v=clamp(m.hp/Math.max(1,m.maxHp),0,1);if(ui.bn.dataset.key!==f.B.key){ui.bn.dataset.key=f.B.key;ui.bn.textContent=f.B.n;ui.chipV=v}
      // the damage just taken stays light for a moment, then drains to the bar
      if(v<ui.lastHp)ui.hitT=performance.now();ui.lastHp=v;if(performance.now()-(ui.hitT||0)>700)ui.chipV=Math.max(v,ui.chipV-.015);if(ui.chipV<v)ui.chipV=v;
      ui.fill.style.transform=`scaleX(${v})`;ui.chip.style.transform=`scaleX(${ui.chipV})`}
    // the banner's clock starts when it first shows (a slow frame must not eat its fade-in); it fades in, holds and fades out
    const now=performance.now();if(banner&&!banner.shown)banner.shown=now;
    const age=banner?(now-banner.shown)/1000:99,b=on&&age<HUNTB.BANNER?banner:null;ui.ban.classList.toggle('on',!!b);
    if(b){ui.ban.classList.toggle('won',b.won);ui.ban.classList.toggle('died',!b.won);ui.bt.textContent=b.won?'ปราบสำเร็จ':'สิ้นชีพ';ui.bs.textContent=b.name;
      ui.ban.style.opacity=String(clamp(Math.min(age/.45,(HUNTB.BANNER-age)/.7),0,1))}
    // the cutscene owns the screen: the HUD's buttons step aside (the canvas HUD is not drawn, below)
    document.body.classList.toggle('hunt-cine-on',intro)}
  {const dh=drawHUD;drawHUD=function(){
    if(cine()){try{paint()}catch(e){if(!err){err=1;console.warn('hunt boss hud',e)}}return}
    const r=dh.apply(this,arguments);try{paint()}catch(e){if(!err){err=1;console.warn('hunt boss hud',e)}}return r}}
  // stamina: a thin bar under the hero frame (arena-vitals.js draws the frame)
  {const df=drawFrame;drawFrame=function(me,s){const r=df.apply(this,arguments);
    try{if(MC.hunt&&me&&!me.dead&&r&&r.w){const sta=me.sta??100,x=r.x+r.h*.92+10*s,w=r.x+r.w-12*s-x,y=r.y+r.h+2*s,h=3.5*s,low=sta<HUNTB.ROLL*.5;
      ctx.save();ctx.fillStyle='rgba(4,8,14,.85)';ctx.fillRect(x-1,y-1,w+2,h+2);ctx.fillStyle=low?'#c8564a':'#8ed06a';ctx.fillRect(x,y,w*clamp(sta/100,0,1),h);ctx.restore()}}catch(e){}
    return r}}

  // ---------------------------------------------------------------- 3D: the mist wall and the wind-up sectors ----------------------------------------------------------------
  const three=()=>typeof R3!=='undefined'&&R3.ok&&R3.scene&&typeof THREE!=='undefined';
  const walls=new Map(),sectors=new Map();
  function wall(f,T){let w=walls.get(f.m.id);
    if(!w){const c=HUNTB.TINT[f.B.key]||'#dfe6ff',mat=new THREE.MeshBasicMaterial({color:c,transparent:true,opacity:0,side:THREE.DoubleSide,depthWrite:false});
      const mesh=new THREE.Mesh(new THREE.CylinderGeometry(1,1,1,96,1,true),mat),ring=new THREE.Mesh(new THREE.RingGeometry(.985,1.015,96),
        new THREE.MeshBasicMaterial({color:c,transparent:true,opacity:0,side:THREE.DoubleSide,depthWrite:false}));
      mesh.userData.ownMat=1;ring.userData.ownMat=1;ring.rotation.x=Math.PI/2;w={mesh,ring,t0:T,f};walls.set(f.m.id,w)}
    if(w.mesh.parent!==R3.scene){R3.scene.add(w.mesh);R3.scene.add(w.ring)}
    const gy=R3.gY(f.x,f.y),H=380;w.mesh.position.set(f.x,gy+H/2-10,f.y);w.mesh.scale.set(f.R,H,f.R);w.ring.position.set(f.x,gy+4,f.y);w.ring.scale.set(f.R,f.R,f.R);
    const up=clamp((T-w.t0)/.7,0,1);w.mesh.material.opacity=up*(.2+.05*Math.sin(T*2.2));w.ring.material.opacity=up*.6;w.seen=T}
  function dropWall(id,w){R3.scene.remove(w.mesh);R3.scene.remove(w.ring);w.mesh.geometry.dispose();w.mesh.material.dispose();w.ring.geometry.dispose();w.ring.material.dispose();walls.delete(id)}
  function sector(u,T){let s=sectors.get(u.id);
    if(!s){const mk=o=>{const m=new THREE.Mesh(new THREE.CircleGeometry(1,40,-.9,1.8),new THREE.MeshBasicMaterial({color:'#ff3b2a',transparent:true,opacity:o,side:THREE.DoubleSide,depthWrite:false}));
        m.rotation.x=Math.PI/2;m.userData.ownMat=1;return m};s={edge:mk(.16),fill:mk(.42)};sectors.set(u.id,s)}
    if(s.edge.parent!==R3.scene){R3.scene.add(s.edge);R3.scene.add(s.fill)}
    const F=u.fw,reach=u.range+40+(u.r||30)*.5,k=clamp(1-F.t/Math.max(.01,F.T),0,1),gy=R3.gY(u.x,u.y)+5;
    // CircleGeometry spans -0.9..0.9 rad round +x. The Euler order XYZ turns it about z first (by the swing's angle) and then lays it
    // flat (x = π/2 takes local (x, y) to the ground's (x, z) = the game's (x, y)), so the sector points where the swing goes
    for(const [m,r] of [[s.edge,reach],[s.fill,reach*(.15+.85*k)]]){m.visible=true;m.position.set(u.x,gy+(m===s.fill?1:0),u.y);m.scale.set(r,r,1);m.rotation.z=F.ang}
    s.fill.material.opacity=.25+.35*k;s.seen=T}
  {const fr=R3.frame;R3.frame=function(dt){
    try{if(three()){const T=performance.now()/1000;
      if(MC.hunt&&state==='play'){for(const f of fights.values())if(f.st==='fight')wall(f,T);for(const u of units)if(u.hb&&u.fw&&!u.dead)sector(u,T)}
      for(const [id,w] of walls)if(w.seen!==T){const left=clamp(w.mesh.material.opacity-dt*.5,0,1);w.mesh.material.opacity=left;w.ring.material.opacity=left*2;if(left<=0||!MC.hunt||state!=='play')dropWall(id,w)}
      for(const [id,s] of sectors)if(s.seen!==T){s.edge.visible=false;s.fill.visible=false;if(!MC.hunt||!UMAP.get(id)){R3.scene.remove(s.edge);R3.scene.remove(s.fill);for(const m of [s.edge,s.fill]){m.geometry.dispose();m.material.dispose()}sectors.delete(id)}}}}
    catch(e){if(!err){err=1;console.warn('hunt boss 3d',e)}}
    return fr.apply(this,arguments)}}

  // ---------------------------------------------------------------- with friends (part 3) ----------------------------------------------------------------
  // the host adds hu to each friend's snapshot (c.js snapFor): the fights near them [boss id, 0 intro / 1 fight, t, T, full, R, x, y,
  // theirs], the boss wind-ups near them [id, t, T, angle×100], their stamina (s) and the seconds until they get up again (r)
  function huSnap(cid){const u=units.find(v=>v.ctrl===cid&&v.hero),F=evFocus(cid)||u||{x:CX,y:CY},o={f:[],w:[]};
    for(const f of fights.values())if(Math.hypot(f.x-F.x,f.y-F.y)<f.R+2600)
      o.f.push([f.m.id,f.st==='fight'?1:0,f1(f.t),f1(f.T),f.full?1:0,f.R|0,f.x|0,f.y|0,u&&f.ids.has(u.id)?1:0]);
    for(const m of units){const W=m.fw;if(m.hb&&W&&!m.dead&&Math.abs(m.x-F.x)<1900&&Math.abs(m.y-F.y)<1600)o.w.push([m.id,+(+W.t||0).toFixed(2),+(+W.T||0).toFixed(2),Math.round((W.ang||0)*100)])}
    if(u){o.s=Math.round(u.sta??100);if(u.dead&&u.huntT>0)o.r=f1(u.huntT)}
    return o}
  {const sf=snapFor;snapFor=function(cid,c,budget){if(!MC.hunt)return sf.apply(this,arguments);
    const S=sf.call(this,cid,c,Math.max(1200,budget-400));try{S.hu=huSnap(cid)}catch(e){if(!err){err=1;console.warn('hunt boss net',e)}}return S}}
  // a friend's screen: the fights near it as the host has them (this screen's own clock runs on between snapshots, below)
  function fromSnap(hu){const keep=new Set();
    for(const r of Array.isArray(hu.f)?hu.f:[]){const m=UMAP.get(r[0]),B=m&&byKey(m.hb);if(!B)continue;keep.add(m.id);
      const st=r[1]?'fight':'intro',t=+r[2]||0;let f=fights.get(m.id);if(!f){f={m,B,st,t,T:1,ids:new Set()};fights.set(m.id,f)}
      if(f.st!==st||Math.abs(f.t-t)>.3)f.t=t;f.st=st;f.T=Math.max(.1,+r[3]||1);f.full=!!r[4];f.R=+r[5]||420;f.x=+r[6]||m.x;f.y=+r[7]||m.y;
      if(r[8])f.ids.add(myId);else f.ids.delete(myId)}
    for(const id of [...fights.keys()])if(!keep.has(id))fights.delete(id);
    const wind=new Map((Array.isArray(hu.w)?hu.w:[]).map(r=>[r[0],r]));
    for(const m of units){if(!m.hb)continue;const r=wind.get(m.id);
      if(r){const F=m.fw&&m.fw.net?m.fw:(m.fw={net:1,hx:1});F.t=+r[1]||0;F.T=Math.max(.01,+r[2]||HUNTB.WIND);F.ang=(+r[3]||0)/100}else if(m.fw&&m.fw.net)m.fw=null}
    const me=UMAP.get(myId);if(me){if(hu.s!==undefined)me.sta=+hu.s;me.huntT=+hu.r||0}}
  {const as=applySnap;applySnap=function(d){const n=net.lastN,r=as.apply(this,arguments);
    if(MC.hunt&&d&&d.hu&&d.n>n)try{fromSnap(d.hu)}catch(e){if(!err){err=1;console.warn('hunt boss net',e)}}return r}}
  {const cu=clientUpdate;clientUpdate=function(dt){const r=cu.apply(this,arguments);
    if(MC.hunt&&state==='play')try{for(const f of fights.values())f.t+=dt;for(const m of units){const F=m.fw;if(m.hb&&F&&F.net&&(F.t-=dt)<=0)m.fw=null}}catch(e){}
    return r}}
  {const cs=clientStart2;clientStart2=function(){fights.clear();banner=null;viewSkip=null;return cs.apply(this,arguments)}}
  // a friend skips: their vote (the host)
  {const ho=hostOnData;hostOnData=function(cid,d){const r=ho.apply(this,arguments);
    if(d&&d.t==='hk'&&MC.hunt&&state==='play')try{const u=units.find(u=>u.ctrl===cid&&u.hero);if(u)for(const f of fights.values())if(f.ids.has(u.id))vote(f,u.id)}catch(e){}
    return r}}
  // the banner event: every screen whose hero was in the fight (the host's own too)
  {const ae=applyEvent;applyEvent=function(e){if(e&&e.t==='hb'){if(Array.isArray(e.w)&&e.w.includes(myId))banner={won:!!e.won,name:String(e.n||'').slice(0,40),t0:performance.now()};return}
    return ae.apply(this,arguments)}}

  return{cine,skip,flasks,radius,fights:()=>[...fights.values()],mine,fightOf:m=>m&&fights.get(m.id)||null,get banner(){return banner},
    // for the tests: the mist walls and wind-up sectors on screen
    get drawn(){return{walls:walls.size,sectors:[...sectors.values()].filter(s=>s.edge.visible).length}}};
})();
