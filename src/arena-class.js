// ===================== CLASSES & STATS · อาชีพ + ค่าสเตตัส (MMORPG phase 1, owner 2026-12-07) =====================
// Owner: "อยากปรับการเล่น ให้เป็นเกม คล้ายๆ Mu online มีระบบเลือกอาชีพ อัพค่าสเตตัส ..." — chose five classes with a hybrid that a
// high level unlocks, and MU's four stats with 5 points a level. Only in the online world (MC.mmo, arena-mmo.js): the battle royale and
// the offline Boss Hunt keep their heroes as they are.
//  · a character has a class (u.cls, CLS.K): the weapons it can hold (its own, and the fused weapons two of them make), the weapon it
//    starts with, its base stats and what each stat point gives it
//  · every level gives CLS.K[c].ppl stat points (5; the hybrid 7) to put in STR / AGI / VIT / ENE. u.st holds the points spent; the
//    free points are what the level allows minus those, so a level from anywhere, a lowered level cap and an old character all count
//  · a level now gives a share of what it used to (CLS.LAM), the points the rest: a hero who spends the way the class usually does
//    ends where a hero of that level used to be (the online world's monsters are set for that); one who puts everything in one stat
//    goes further there and less elsewhere
//  · drops: a weapon a hero's kill, chest or loot bag brings is one the hero's class can hold (the world's own items stay as they are)
//  · the server keeps cls and st with the character (arena-hunt.js put/give/check); the screen gets its own numbers in the snapshot (cs)
const CLS=window.CLS={
  // the share of a level's old growth the level still gives; stat points give the rest
  LAM:{dmg:.3,hp:.45,mp:.45,armor:.4,as:.4,sp:.4},
  HYB:40,        // a character at this level on the account unlocks the hybrid class (the server checks)
  RESET:40,      // gold a level to take every point back (free up to level 10)
  // per stat point, the share of one level's old growth it gives (dmg ← STR/AGI/ENE, attack speed and armor ← AGI, HP ← VIT,
  // MP and skill power ← ENE); hpK/mpK/asK/moveK the class's own multipliers, armor/crit/sp its own bonuses
  K:{
    knight:{n:'อัศวิน',ic:'🛡️',w:['sword','gsword','axe'],start:'sword',base:[28,20,25,10],ppl:5,
      tip:'นักรบแนวหน้า เลือดหนา ป้องกันสูง ดาเมจจากพลัง',build:'พลังเป็นหลัก · ว่องไวและชีวิตรอง',
      hpK:1.15,mpK:.9,asK:1,moveK:1,armor:1.5,crit:0,sp:0,dmgStr:.28,dmgAgi:0,dmgEne:0,asAgi:.6,armorAgi:.6,hpVit:.55,mpEne:.55,spEne:.6,critAgi:0},
    wizard:{n:'จอมเวท',ic:'🔮',w:['fire','frost','storm','soul'],start:'fire',base:[18,18,15,30],ppl:5,
      tip:'นักเวทระยะไกล ดาเมจและสกิลแรงจากพลังเวท เลือดบาง',build:'พลังเวทเป็นหลัก · ชีวิตและว่องไวรอง',
      hpK:.85,mpK:1.3,asK:1,moveK:1,armor:0,crit:0,sp:.1,dmgStr:.1,dmgAgi:0,dmgEne:.2333,asAgi:.6,armorAgi:.6,hpVit:.55,mpEne:.1833,spEne:.2,critAgi:0},
    elf:{n:'เอลฟ์',ic:'🏹',w:['bow','xbow'],start:'bow',base:[22,25,20,15],ppl:5,
      tip:'นักธนูคล่องแคล่ว ยิงไว ดาเมจจากความว่องไว',build:'ว่องไวเป็นหลัก · พลังและชีวิตรอง',
      hpK:.95,mpK:1,asK:1.08,moveK:1.03,armor:0,crit:0,sp:0,dmgStr:.2,dmgAgi:.2,dmgEne:0,asAgi:.24,armorAgi:.24,hpVit:.55,mpEne:.55,spEne:.6,critAgi:0},
    assassin:{n:'นักฆ่า',ic:'🗡️',w:['dagger','xbow'],start:'dagger',base:[24,28,18,10],ppl:5,
      tip:'มีดคู่ฉับไว คริติคอลสูง เดินเร็ว',build:'พลังและว่องไวพอกัน · ชีวิตรอง',
      hpK:.92,mpK:1,asK:1,moveK:1.05,armor:0,crit:.05,sp:0,dmgStr:.25,dmgAgi:.1,dmgEne:0,asAgi:.3,armorAgi:.3,hpVit:.55,mpEne:.55,spEne:.6,critAgi:.0004},
    spellblade:{n:'นักดาบเวท',ic:'⚔️',w:['sword','gsword','fire','frost','storm'],start:'sword',base:[26,26,26,26],ppl:7,lock:1,
      tip:'ใช้ได้ทั้งดาบและคทา หลอมดาบธาตุได้ ได้ 7 แต้มต่อเลเวล',build:'พลังและพลังเวทพอกัน · ว่องไวและชีวิตรอง',
      hpK:1,mpK:1.1,asK:1,moveK:1,armor:.5,crit:0,sp:0,dmgStr:.14,dmgAgi:0,dmgEne:.14,asAgi:.6,armorAgi:.6,hpVit:.55,mpEne:.22,spEne:.24,critAgi:0}
  }
};
const ArenaClass=window.ArenaClass=(()=>{
  'use strict';
  const KEYS=['knight','wizard','elf','assassin','spellblade'];   // append only: the index travels in messages and snapshots
  const STAT=[['💪','พลัง','STR'],['🏃','ความว่องไว','AGI'],['❤️','พลังชีวิต','VIT'],['✨','พลังเวท','ENE']];
  let err=0;const warn=(k,e)=>{if(!err){err=1;console.warn('class '+k,e)}};
  const valid=c=>typeof c==='string'&&Object.hasOwn(CLS.K,c);
  const on=u=>!!(u&&u.hero&&MC.mmo&&valid(u.cls)&&Array.isArray(u.st));
  const D=u=>CLS.K[u.cls];
  const ppl=c=>valid(c)?Math.max(1,CLS.K[c].ppl|0):5;
  const cap=(c,lvl)=>ppl(c)*Math.max(0,(lvl|0)-1);
  const spent=u=>u&&u.st?(u.st[0]|0)+(u.st[1]|0)+(u.st[2]|0)+(u.st[3]|0):0;
  const free=u=>on(u)?Math.max(0,cap(u.cls,u.lvl)-spent(u)):0;
  const total=(u,i)=>(D(u).base[i]|0)+(u.st[i]|0);

  // ---------------------------------------------------------------- weapons ----------------------------------------------------------------
  // the fused weapons two of the class's weapons make (fuseKey with every wrapper on it: the Spirit Tome's tomes too)
  const reach=new Map();
  function fusedOf(c){if(reach.has(c))return reach.get(c);const W=CLS.K[c].w,s=new Set();
    for(const a of W)for(const b of W){if(a===b)continue;let k=null;try{k=fuseKey(a,b)}catch(e){}if(k)s.add(k)}reach.set(c,s);return s}
  function wields(c,k){if(!valid(c)||!k)return true;return CLS.K[c].w.includes(k)||!!(FUSED[k]&&fusedOf(c).has(k))}
  const canWield=(u,k)=>!on(u)||wields(u.cls,k);
  // a weapon for this hero's class: one that fuses with what it holds when the backup slot is empty, else any of its own
  function pickFor(u){const W=D(u).w.filter(k=>!FUSED[k]&&WEAPONS[k]);if(!W.length)return D(u).start;
    if(u.wk&&!u.wk2&&!FUSED[u.wk]){const f=W.filter(k=>k!==u.wk);if(f.length)return f[Math.floor(Math.random()*f.length)]}
    return W[Math.floor(Math.random()*W.length)]}

  // ---------------------------------------------------------------- the numbers ----------------------------------------------------------------
  // after the hero's usual numbers (b.js recalc): the level's growth comes down to its share, the points add theirs
  function apply(u){const K=D(u),L=Math.max(0,u.lvl-1),p=u.st,M=CLS.LAM,Wp=wdef(u);
    u.maxHp=Math.max(1,Math.round(u.maxHp+(HB.hp*(K.hpK-1)+HG.hp*((M.hp-1)*L+K.hpVit*p[2]))*(1+(u.hpB||0))));
    u.maxMp=Math.max(0,Math.round(u.maxMp+HB.mp*(K.mpK-1)+HG.mp*((M.mp-1)*L+K.mpEne*p[3])));
    u.hpRegen=Math.max(0,u.hpRegen+HG.hpR*((M.hp-1)*L+K.hpVit*p[2]));
    u.mpRegen=Math.max(0,u.mpRegen+HG.mpR*((M.mp-1)*L+K.mpEne*p[3])*(1+(Wp.mpR||0)));
    u.armorV+=K.armor+HG.armor*((M.armor-1)*L+K.armorAgi*p[1]);
    const g0=HB.dmg+HG.dmg*L,g1=HB.dmg+HG.dmg*(M.dmg*L+K.dmgStr*p[0]+K.dmgAgi*p[1]+K.dmgEne*p[3]);u.atkDmg*=Math.max(.05,g1/Math.max(1,g0));
    const a0=1+HG.as*L,a1=1+HG.as*(M.as*L+K.asAgi*p[1]);u.atkCdBase*=a0/Math.max(.2,a1*(K.asK||1));
    u.spA=.012*((M.sp-1)*u.lvl+K.spEne*p[3])+(K.sp||0);   // b.js spellAmp adds it
    u.crB=(K.crit||0)+(K.critAgi||0)*p[1];                  // b.js crit chance adds it
    u.spdBase*=K.moveK||1}
  {const rc=recalc;recalc=function(u,full){
    if(!on(u)){if(u&&u.hero){u.spA=0;u.crB=0}return rc.apply(this,arguments)}
    const hr=u.maxHp>1?u.hp/u.maxHp:1,mr=u.maxMp>0?u.mp/u.maxMp:1;rc.apply(this,arguments);
    try{apply(u)}catch(e){warn('recalc',e)}
    if(full){u.hp=u.maxHp;u.mp=u.maxMp}else{u.hp=Math.max(1,Math.min(u.maxHp,u.maxHp*hr));u.mp=Math.min(u.maxMp,u.maxMp*mr)}}}
  // what the stat window shows (the host's numbers; a screen reads them from its snapshot)
  const atkRate=u=>1/Math.max(AS_MIN||.18,u.atkCdBase||1);
  const critOf=u=>{const W=u.wk?wdef(u):null;return Math.min(1,((W&&W.crit)||0)+CRIT_BASE+(u.crB||0))};

  // ---------------------------------------------------------------- the host ----------------------------------------------------------------
  function spend(u,k,n){if(!on(u)||!(k>=0&&k<4))return 0;n=Math.min(Math.max(1,n|0),free(u),999);if(n<=0)return 0;
    u.st[k]+=n;recalc(u);if(isHuman(u))emit({t:'s',n:'learn',x:u.x|0,y:u.y|0,g:1,v:[u.id]});return n}
  const resetCost=u=>u.lvl<=10?0:Math.round(CLS.RESET*u.lvl);
  function reset(u){if(!on(u)||!spent(u))return false;const c=resetCost(u);
    if((u.gold|0)<c){if(isHuman(u))fxTextFor(u.x,u.y-84,`🪙 คืนแต้มต้องใช้ ${c} ทอง`,'#ffcf8a',1.6,[u.id]);return false}
    u.gold-=c;u.st=[0,0,0,0];recalc(u);if(isHuman(u))fxTextFor(u.x,u.y-84,'↺ คืนแต้มสเตตัสแล้ว','#bfe3ff',1.6,[u.id]);return true}
  {const ho=hostOnData;hostOnData=function(cid,d){
    if(d&&(d.t==='st'||d.t==='sr')&&MC.mmo){const u=units.find(q=>q.ctrl===cid);if(u&&state==='play'&&!u.dead){
        try{if(d.t==='st')spend(u,d.k|0,d.n|0);else reset(u)}catch(e){warn('spend',e)}}return}
    return ho.apply(this,arguments)}}
  // every new level: the points it brings, said once
  {const gx=gainXp;gainXp=function(u,x){const L0=u&&u.lvl;const r=gx.apply(this,arguments);
    try{if(on(u)&&u.lvl>L0&&isHuman(u))fxTextFor(u.x,u.y-96,`+${ppl(u.cls)*(u.lvl-L0)} แต้มสเตตัส · กด U`,'#9fe3ff',1.8,[u.id])}catch(e){}return r}}

  // ---------------------------------------------------------------- weapons the class cannot hold ----------------------------------------------------------------
  const noText=(u,k)=>`🚫 ${D(u).n} ใช้อาวุธนี้ไม่ได้`+(WEAPONS[k]?` · ${WEAPONS[k].ic} ${WEAPONS[k].n}`:'');
  {const ws=wSlot;wSlot=function(u,it){if(on(u)&&it&&!canWield(u,it.wk))return'no';return ws.apply(this,arguments)}}
  {const ew=equipWeapon;equipWeapon=function(u,it){
    if(on(u)&&it&&!canWield(u,it.wk)){if(isHuman(u)&&gameT-(u._noT||-9)>1){u._noT=gameT;fxTextFor(u.x,u.y-84,noText(u,it.wk),'#ffb6a6',1.5,[u.id])}return}
    return ew.apply(this,arguments)}}
  // the pick-up button skips them (b.js swapCandidate, read by the screen's 🔄 prompt)
  {const sc=swapCandidate;swapCandidate=function(u){const it=sc.apply(this,arguments);if(!it||!on(u)||canWield(u,it.wk))return it;
    let best=null,bd=1e9;for(const i of items){if(i.dead||i.k!=='w'||!canWield(u,i.wk)||(i.wk===u.wk||i.wk===u.wk2)&&!(CURSED&&i.wk===u.wk&&i.tier>=u.wt&&itWV(i)!==(u.wv|0)))continue;
      const d=dist(u,i);if(d>u.r+52||d>=bd)continue;best=i;bd=d}return best}}

  // ---------------------------------------------------------------- drops for the class ----------------------------------------------------------------
  let looter=null;
  function lootFor(u,f,self,args){const was=looter;looter=on(u)?u:was;try{return f.apply(self,args)}finally{looter=was}}
  {const di=dropItem;dropItem=function(it){
    if(looter&&it&&it.k==='w'&&it.wk&&!FUSED[it.wk]&&!canWield(looter,it.wk))try{it.wk=pickFor(looter)}catch(e){warn('drop',e)}
    return di.apply(this,arguments)}}
  {const k=kill;kill=function(t,src){return lootFor(src&&src.hero?src:null,k,this,arguments)}}
  {const o=openBox;openBox=function(u){return lootFor(u,o,this,arguments)}}
  // walking over a weapon the class cannot hold: said once (instead of b.js's "press 🔄 to take it")
  {const tp=tryPickup;tryPickup=function(u){
    if(on(u)&&isHuman(u))for(const it of items){if(it.dead||Math.abs(it.x-u.x)>60||Math.abs(it.y-u.y)>60||it.k!=='w'||canWield(u,it.wk)||dist(u,it)>u.r+20)continue;
      it.hint=it.hint||{};if(!it.hint[u.id]){it.hint[u.id]=1;fxTextFor(it.x,it.y-34,noText(u,it.wk),'#ffb6a6',1.4,[u.id])}}
    return lootFor(u,tp,this,arguments)}}

  // ---------------------------------------------------------------- the character (arena-hunt.js save) ----------------------------------------------------------------
  // a save's class and points, checked like any field: points past what the level allows are all handed back
  function checkSave(o,s){if(!o||!valid(o.cls))return;s.cls=o.cls;
    const st=[0,1,2,3].map(i=>{const v=o.st&&o.st[i];return Number.isInteger(v)&&v>=0&&v<=99999?v:0});
    s.st=st.reduce((a,b)=>a+b,0)<=cap(s.cls,s.lvl)?st:[0,0,0,0]}
  // a character that had no class takes one: no points spent yet (the free ones are every level's), and what the class cannot hold
  // becomes the class's own weapon of the same grade, traits and runes kept
  function adopt(s,c){s.cls=c;s.st=[0,0,0,0];const K=CLS.K[c],own=K.w.filter(k=>!FUSED[k]&&WEAPONS[k]);
    const fit=(k,other)=>{if(!k||wields(c,k))return k;if(FUSED[k]){const f=[...fusedOf(c)];return f.length?f[0]:K.start}return own.find(w=>w!==other)||K.start};
    s.wk=fit(s.wk,s.wk2);s.wk2=fit(s.wk2,s.wk);
    if(s.wk2&&s.wk2===s.wk){const o=own.find(w=>w!==s.wk);if(o)s.wk2=o;else{s.wk2=null;s.wt2=-1;s.wv2=0}}
    if(!s.wk){s.wk=K.start;s.wt=Math.max(0,s.wt|0);s.wv=s.wv|0}return s}
  // a new character: its class's weapon in hand
  function create(s,c){s.cls=c;s.st=[0,0,0,0];s.wk=CLS.K[c].start;s.wt=0;s.wv=0;s.wk2=null;s.wt2=-1;s.wv2=0;return s}
  // may this account make (or turn an old character into) this class: top = its highest level on the server
  const allowed=(c,top)=>valid(c)&&(!CLS.K[c].lock||(top|0)>=CLS.HYB);

  // ---------------------------------------------------------------- the network ----------------------------------------------------------------
  const idx=c=>valid(c)?KEYS.indexOf(c):-1;
  const fromIdx=i=>KEYS[i|0]||null;
  // the host: each screen's own hero numbers (its class, points and what they make)
  {const sf=snapFor;snapFor=function(cid,c,budget){const S=sf.call(this,cid,c,MC.mmo?budget-90:budget);
    try{if(MC.mmo){const u=units.find(q=>q.ctrl===cid);if(on(u))S.cs=[idx(u.cls),u.st[0],u.st[1],u.st[2],u.st[3],free(u),Math.round(atkRate(u)*100),
        Math.round(spellAmp(u)*100),Math.round(critOf(u)*100),Math.round(u.hpRegen*10),Math.round(u.mpRegen*10),resetCost(u)]}}catch(e){warn('snap',e)}
    return S}}
  // a screen: its own hero's numbers; a point just pressed keeps showing until the host has it
  {const as=applySnap;applySnap=function(d){const fresh=d&&d.n>net.lastN;const r=as.apply(this,arguments);
    try{if(fresh&&d.cs){const me=UMAP.get(myId),c=d.cs;if(me){me.cls=fromIdx(c[0]);const st=c.slice(1,5).map(v=>v|0);
        if(me.stT&&performance.now()<me.stT&&me.st)for(let i=0;i<4;i++)st[i]=Math.max(st[i],me.st[i]|0);
        me.st=st;me.clsN={rate:c[6]/100,sp:c[7]/100,crit:c[8]/100,hpR:c[9]/10,mpR:c[10]/10,reset:c[11]|0};ui.dirty=1}}}catch(e){warn('apply',e)}
    return r}}
  // the heroes in the start (arena-mmo.js adds each one's class to its row)
  {const cs=clientStart2;clientStart2=function(d){const r=cs.apply(this,arguments);
    try{if(MC.mmo&&d&&Array.isArray(d.heroes))for(const h of d.heroes){const u=UMAP.get(h[0]);if(u&&h.length>5)u.cls=fromIdx(h[5])}}catch(e){warn('start',e)}
    return r}}
  // a point pressed on this screen
  function press(k,n){const me=ME();if(!on(me)||me.dead)return;n=Math.min(Math.max(1,n|0),free(me));if(n<=0)return;
    if(net.mode==='client'){netSend({t:'st',k,n});me.st[k]+=n;me.stT=performance.now()+600;AU.play('learn')}else spend(me,k,n);ui.dirty=1}
  function askReset(){const me=ME();if(!on(me))return;if(net.mode==='client')netSend({t:'sr'});else reset(me);ui.dirty=1}
  // others' names carry their class
  {const dn=arenaDisplayName;arenaDisplayName=function(u){const n=dn.apply(this,arguments);return u&&MC.mmo&&u.hero&&valid(u.cls)?CLS.K[u.cls].ic+' '+n:n}}

  // ---------------------------------------------------------------- the stat window (U) ----------------------------------------------------------------
  const ui={root:null,btn:null,open:false,dirty:1,step:1,t:0};
  const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e};
  // what a point in each stat gives this class (the main ones first)
  function effects(c){const K=CLS.K[c],out=[[],[],[],[]],add=(i,v,t)=>{if(v>0)out[i].push([v,t])};
    add(0,K.dmgStr,'ดาเมจ');add(1,K.dmgAgi,'ดาเมจ');add(1,K.asAgi,'ความเร็วโจมตี');add(1,K.armorAgi,'ป้องกัน');if(K.critAgi)add(1,.01,'คริติคอล');
    add(2,K.hpVit,'เลือด');add(3,K.dmgEne,'ดาเมจ');add(3,K.mpEne,'มานา');add(3,K.spEne,'พลังสกิล');
    return out.map(a=>a.length?a.map(x=>x[1]).join(' · '):'—')}
  function build(){
    const root=el('section','cls-panel');root.id='clsPanel';root.setAttribute('aria-label','ค่าสเตตัส');
    const head=el('div','cls-head'),ic=el('span','cls-ic'),who=el('div','cls-who'),nm=el('b','cls-nm'),sub=el('small','cls-sub'),x=el('button','cls-x','✕');
    nm.setAttribute('translate','no');x.type='button';x.setAttribute('aria-label','ปิดหน้าต่างสเตตัส');who.append(nm,sub);head.append(ic,who,x);
    const freeRow=el('div','cls-free'),freeL=el('span','','แต้มเหลือ'),freeN=el('b','cls-free-n'),steps=el('span','cls-steps');
    const stepBtns=[1,10].map(n=>{const b=el('button','cls-step','+'+n);b.type='button';b.dataset.n=n;b.onclick=e=>{e.stopPropagation();ui.step=n;ui.dirty=1};return b});
    steps.append(...stepBtns);freeRow.append(freeL,freeN,steps);
    const rows=STAT.map((S,k)=>{const row=el('div','cls-row'),name=el('span','cls-name',`${S[0]} ${S[1]} (${S[2]})`),val=el('b','cls-val'),plus=el('button','cls-plus','+'),eff=el('small','cls-eff');
      plus.type='button';plus.setAttribute('aria-label',`เพิ่ม${S[1]}`);plus.onclick=e=>{e.stopPropagation();press(k,ui.step)};
      row.append(name,val,plus,eff);return{row,val,plus,eff}});
    const list=el('div','cls-rows');list.append(...rows.map(r=>r.row));
    const der=el('div','cls-derived'),foot=el('div','cls-foot'),rs=el('button','cls-reset'),hint=el('small','cls-hint','ปุ่มลัด U');rs.type='button';
    rs.onclick=e=>{e.stopPropagation();if(!ui.sure){ui.sure=1;ui.dirty=1;return}ui.sure=0;askReset()};foot.append(rs,hint);
    x.onclick=e=>{e.stopPropagation();toggle(false)};
    for(const ev of['pointerdown','touchstart','mousedown'])root.addEventListener(ev,e=>e.stopPropagation());
    root.append(head,freeRow,list,der,foot);document.body.append(root);
    return Object.assign(ui,{root,ic,nm,sub,freeN,stepBtns,rows,der,rs})}
  function button(){const head=document.querySelector('#huntPanel .hunt-head');if(!head)return null;
    if(ui.btn&&ui.btn.isConnected)return ui.btn;const b=el('button','cls-btn');b.type='button';b.id='clsBtn';
    b.addEventListener('pointerdown',e=>e.stopPropagation());b.onclick=e=>{e.preventDefault();e.stopPropagation();toggle()};head.prepend(b);
    document.getElementById('huntPanel').classList.add('mmo');return ui.btn=b}
  function toggle(v){ui.open=v===undefined?!ui.open:!!v;ui.sure=0;ui.dirty=1;try{AU.play('click')}catch(e){}paint()}
  const fmt=v=>Math.round(v).toLocaleString('en-US');
  function paint(){
    const me=ME(),live=!!(MC.mmo&&state==='play'&&on(me));
    if(!live){if(ui.root)ui.root.classList.remove('on');ui.open=false;return}
    const b=button(),f=free(me);
    if(b){const t=f>0?`📊 +${f}`:'📊 สเตตัส';if(b.textContent!==t)b.textContent=t;b.classList.toggle('pts',f>0)}
    if(!ui.open){if(ui.root)ui.root.classList.remove('on');return}
    if(!ui.root)build();ui.root.classList.add('on');
    const now=performance.now();if(!ui.dirty&&now-ui.t<250)return;ui.dirty=0;ui.t=now;
    const K=D(me),N=me.clsN||{rate:atkRate(me),sp:spellAmp(me),crit:critOf(me),hpR:me.hpRegen,mpR:me.mpRegen,reset:resetCost(me)},eff=effects(me.cls);
    ui.ic.textContent=K.ic;ui.nm.textContent=me.name;ui.sub.textContent=`${K.n} · Lv ${me.lvl}`;ui.freeN.textContent=f;
    for(const s of ui.stepBtns)s.classList.toggle('on',(+s.dataset.n)===ui.step);
    ui.rows.forEach((r,k)=>{r.val.textContent=total(me,k);r.plus.disabled=f<=0||me.dead;r.eff.textContent=eff[k]});
    // damage and health at the HUD's scale (a.js DS, fmtN), as the portrait shows them
    ui.der.replaceChildren(...[['ดาเมจ',fmtN(me.atkDmg)],['ความเร็วโจมตี',N.rate.toFixed(2)+'/วิ'],['ป้องกัน',(+me.armorV||0).toFixed(1)],
      ['เลือด',fmtN(me.maxHp)],['มานา',fmt(me.maxMp)],['พลังสกิล','+'+Math.round(N.sp*100)+'%'],['คริติคอล',Math.round(N.crit*100)+'%'],
      ['ฟื้นเลือด',fmtN(N.hpR)+'/วิ']].map(([a,v])=>{const d=el('div','cls-d'),k=el('span','',a),b2=el('b','',v);d.append(k,b2);return d}));
    const sp=spent(me);ui.rs.disabled=!sp;
    ui.rs.textContent=ui.sure?(N.reset?`แตะอีกครั้ง · ใช้ ${fmt(N.reset)} ทอง`:'แตะอีกครั้งเพื่อคืนแต้ม'):(N.reset?`↺ คืนแต้ม (${fmt(N.reset)} ทอง)`:'↺ คืนแต้ม (ฟรีถึง Lv 10)')}
  {const dh=drawHUD;drawHUD=function(){const r=dh.apply(this,arguments);try{paint()}catch(e){warn('hud',e)}return r}}
  addEventListener('keydown',e=>{if(e.target&&e.target.tagName==='INPUT'||state!=='play'||e.repeat||!MC.mmo)return;
    if(e.code==='KeyU'){if(on(ME()))toggle()}else if(e.code==='Escape'&&ui.open)toggle(false)});

  return{KEYS,STAT,valid,on,ppl,cap,free,spent,total,canWield,wields,fusedOf,pickFor,apply,spend,reset,resetCost,checkSave,adopt,create,allowed,
    idx,fromIdx,press,toggle,effects,atkRate,critOf,get open(){return ui.open}};
})();
