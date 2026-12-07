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
// Host-side state (fights) is read directly by the views alone; the friends of part 3 will get it in the snapshots.
// CAM: how tall each boss's model stands (world units). The cutscene looks at LIFT of that height, from CAMD heights away and EL
// (radians) above the ground, so a man-sized zombie king and a towering titan both fill the frame whole.
const HUNTB=window.HUNTB={WIND:.8,FLASK:3,FLASKMAX:9,ROLL:28,ROLLCD:.5,ROLLT:.24,STAREG:36,STARGT:.8,INTRO:4.8,SHORT:1.8,BANNER:3.6,
  CAMD:2.7,LIFT:.3,EL:.5,CAM:{magma:200,zlord:200,titan:390,overlord:350,queen:280},
  TITLE:{magma:'ผู้พิทักษ์แดนเถ้าถ่าน',zlord:'จ้าวแห่งห้องสมบัติใต้ดิน',titan:'ผู้เฝ้าปราสาทลาวา',overlord:'เจ้าแห่งแท่นสุริยคราส',queen:'ผู้ครองบัลลังก์น้ำแข็ง'},
  TINT:{magma:'#ff9a5a',zlord:'#a8ffa0',titan:'#ff7a4a',overlord:'#c2a8ff',queen:'#a8dcff'}};
const ArenaHuntBoss=window.ArenaHuntBoss=(()=>{
  'use strict';
  const fights=new Map();   // boss id → {m,B,x,y,R,st:'intro'|'fight',t,T,full,ids}
  let banner=null,err=0,ui=null,skipAsk=false;
  const byKey=k=>HUNT.BOSS.find(B=>B.key===k);
  const alone=()=>!Object.keys(net.cl||{}).length;
  const radius=m=>clamp(((m.def&&m.def.leash)||420)+100,420,950);
  const hunters=()=>units.filter(u=>u.hero&&!u.dead&&isHuman(u));
  const mine=()=>{for(const f of fights.values())if(f.ids.has(myId))return f;return null};
  const flasks=()=>{const S=ArenaHunt.state;const n=S?HUNT.BOSS.filter(B=>S.beat[B.key]).length:0;return Math.min(HUNTB.FLASKMAX,HUNTB.FLASK+n)};

  // ---------------------------------------------------------------- the fight (host) ----------------------------------------------------------------
  function open(m){
    const B=byKey(m.hb),S=ArenaHunt.state;if(!B)return;const full=!(S&&S.seen&&S.seen[B.key]);
    const f={m,B,x:m.home.x,y:m.home.y,R:radius(m),st:'intro',t:0,T:full?HUNTB.INTRO:HUNTB.SHORT,full,ids:new Set()};
    for(const u of hunters())if(dist(u,f)<f.R)f.ids.add(u.id);if(!f.ids.size)return;
    fights.set(m.id,f);if(S&&full){S.seen=S.seen||{};S.seen[B.key]=1}
    // the boss turns to the hero who walked in (r4.js eases its turn), so the cutscene meets its face, not its back
    const h=hunters().filter(u=>f.ids.has(u.id)).sort((a,b)=>dist(a,m)-dist(b,m))[0],d=h&&Math.hypot(h.x-m.x,h.y-m.y);
    if(d>1){m.fx=(h.x-m.x)/d;m.fy=(h.y-m.y)/d}
    m.aggro=null;m.fw=null;skipAsk=false}
  function engage(f){f.st='fight';f.t=0;const h=[...f.ids].map(id=>UMAP.get(id)).find(u=>u&&!u.dead);
    if(h&&!f.m.dead)f.m.aggro=h;sndAt('roar',f.m.x,f.m.y);emit({t:'k',a:9,x:f.m.x|0,y:f.m.y|0})}
  // the boss gets back up, whole, at home: its phases, cooldowns and strength as when the hunt began
  function reset(m){mobScale(m,m.hk||m.scale||1);m.hp=m.maxHp;m.aggro=null;m.fw=null;m.combo=null;m.busyT=0;m.stunT=0;m.rootT=0;m.slowT=0;
    m.burnT=0;m.ignT=0;m.ign=0;m.rotT=0;m.chillT=0;m.kb=null;m.dash=null;m.x=m.home.x;m.y=m.home.y}
  function close(f,won){fights.delete(f.m.id);const me=f.ids.has(myId);
    if(!won)reset(f.m);
    if(me)banner={won,name:f.B.n,t0:performance.now()};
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
    if((tick.v=(tick.v||0)+dt)>=1){tick.v=0;const N=flasks();
      for(const u of hunters()){if(u.bag[0]>=N||gameT-u.lastDmgT<2||[...fights.values()].some(f=>f.ids.has(u.id)))continue;
        if(!WD.villages.some(v=>dist(u,v)<(v.r||400)))continue;u.bag[0]=N;sndAt('chest',u.x,u.y);
        fxTextFor(u.x,u.y-84,`🧪 เติมยาที่หมู่บ้าน ${N}/${N}`,'#a8ffbc',1.6,[u.id])}}}
  // alone, the world holds still while the cutscene plays (the outermost hostUpdate: nothing else runs)
  {const hu=hostUpdate;hostUpdate=function(dt){
    if(MC.hunt&&state==='play'&&!gameOver&&alone()){const f=mine();if(f&&f.st==='intro'){f.t+=dt;if(skipAsk||f.t>=f.T){skipAsk=false;engage(f)}return}}
    const r=hu.apply(this,arguments);
    if(MC.hunt&&state==='play'&&!gameOver)try{tick(dt)}catch(e){if(!err){err=1;console.warn('hunt boss',e)}}
    return r}}
  {const nb=hostNewGame;hostNewGame=function(){fights.clear();banner=null;skipAsk=false;return nb.apply(this,arguments)}}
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
  function cine(){if(!MC.hunt||state!=='play')return null;const f=mine();if(!f||f.st!=='intro')return null;
    const h=UMAP.get(myId)||f.m,b=f.m,k=clamp(f.t/f.T,0,1);
    if(!f.full)return{x:lerp(h.x,b.x,.35),y:lerp(h.y,b.y,.35),yaw:0,el:.9,k:.82,lift:0};
    if(!side||side.f!==f)side={f,yaw:Math.atan2(h.x-b.x,h.y-b.y)};
    const p=k<.28?ease(k/.28):k<.8?1:1-ease((k-.8)/.2),H=(HUNTB.CAM&&HUNTB.CAM[f.B.key])||b.r*5,
      base=(camNear?.76:1)*1060,orbit=.35*(clamp((k-.1)/.8,0,1)-.5);
    return{x:lerp(h.x,b.x,p),y:lerp(h.y,b.y,p),yaw:p*(side.yaw+orbit),el:lerp(camNear?1.04:1,HUNTB.EL,p),k:lerp(1,H*HUNTB.CAMD/base,p),lift:p*H*HUNTB.LIFT}}
  function skip(){const f=mine();if(f&&f.st==='intro'){if(alone())skipAsk=true;else f.t=Math.max(f.t,f.T-.3)}}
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
    const f=on?mine():null,intro=!!(f&&f.st==='intro'),fight=!!(f&&f.st==='fight');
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

  return{cine,skip,flasks,radius,fights:()=>[...fights.values()],mine,get banner(){return banner},
    // for the tests: the mist walls and wind-up sectors on screen
    get drawn(){return{walls:walls.size,sectors:[...sectors.values()].filter(s=>s.edge.visible).length}}};
})();
