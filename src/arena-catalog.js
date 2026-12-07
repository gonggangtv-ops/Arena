// Only authored leaves are serialized. Game systems keep their original tables, array
// lengths and network IDs. Capture defaults after all weapon and boss packs install.
function createArenaCatalog(){
  const entries=[],fields=new Map();
  const integer=[0,1000000,1],positive=[.01,600],amount=[0,1000000],unit=[0,1];
  const bounds={
    atkT:[.05,60],cd:[.1,300],duration:positive,delay:[.01,20],range:[0,6000],reach:[1,6000],
    r:[1,2000],radius:[1,2000],n:[1,32,1],wolf:[0,8,1],max:[1,99,1],every:[1,100,1],
    mr:[0,.95],slowAmt:unit,slow:[0,60],heal:unit,shield:unit,haste:[0,5],crit:unit,ls:unit,
    chill:unit,mark:unit,dr:[0,.95],root:[0,120],stun:[0,120],t:positive,
    xp:integer,p:integer,perLevel:amount,dmg:amount,hp:[1,1000000],leash:[1,5000],spd:[0,2000],boom:[1,2000],bounce:[1,2000]
  };
  function add(group,id,label){
    const entry={group,id:group+'.'+id,label,fields:[]};entries.push(entry);return entry;
  }
  function bind(entry,obj,key,code=key,limits,caption=key,rank=0){
    const value=obj[key];
    if(Array.isArray(value)){
      value.forEach((_,i)=>bind(entry,value,i,code+'.'+i,limits,caption,i+1));
      return;
    }
    const type=typeof value;
    if(type!=='number'&&type!=='string')return;
    const kind=type==='number'?'number':/^#[0-9a-f]{6}$/i.test(value)?'color':'text';
    const path=entry.id+'.'+code;
    const field={path,caption,rank,initial:value,kind,limits:limits||bounds[caption]||amount,
      write(v){obj[key]=v}};
    fields.set(path,field);entry.fields.push(field);
  }
  function bindKeys(entry,obj,keys,overrides={}){
    for(const k of keys)if(Object.hasOwn(obj,k))bind(entry,obj,k,k,overrides[k]);
  }
  const base=add('heroes','base','Base hero'),growth=add('heroes','growth','Per level');
  bindKeys(base,HB,Object.keys(HB),{spd:[1,2000]});bindKeys(growth,HG,Object.keys(HG),{hp:amount});
  const weaponKeys=['n','ic','desc','names','range','atkT','dmg','hp','mp','mpR','armor','mr','spd','ls','cleave','crit','critM','pspd','chill','col','glow'];
  for(const [id,w] of Object.entries({unarmed:FISTS,...WEAPONS})){
    bindKeys(add('weapons',id,w.n),w,weaponKeys,{hp:amount,dmg:[0,50],spd:[-.9,5]});
  }
  // which skill each slot runs (a.js SKILL_SLOT, arena-skill-slots.js): any weapon's skill, by default the slot's own
  const skillIds=Object.entries(SK).flatMap(([w,s])=>s.map((_,i)=>w+'.'+i));
  for(const [weapon,slots] of Object.entries(SK))slots.forEach((skill,i)=>{
    const entry=add('skills',weapon+'.'+i,WEAPONS[weapon].n+' · '+'QER'[i]+' · '+skill.n);
    if(typeof SKILL_SLOT!=='undefined'){const id=weapon+'.'+i,path=entry.id+'.use';SKILL_SLOT[id]??=id;
      const field={path,caption:'use',rank:0,initial:id,kind:'choice',options:skillIds,limits:[0,0],write(v){SKILL_SLOT[id]=v}};
      fields.set(path,field);entry.fields.push(field)}
    bindKeys(entry,skill,['n','ic','cd','mp','range']);
    const power=SKV[weapon][i];
    for(const k of Object.keys(power))bind(entry,power,k,'power.'+k,bounds[k],k==='n'?'count':k);
  });
  for(const s of SPX.filter(Boolean)){
    const entry=add('specials',s.k,s.n);
    // Meteor's original project fields and its 3D inspector share a single override.
    const dedicated=['cd','baseDamage','radius','delay'];
    bindKeys(entry,s,Object.keys(s).filter(k=>k!=='k'&&(s!==METEOR||!dedicated.includes(k))));
  }
  for(const [id,d] of Object.entries(CREEPS)){
    bindKeys(add('creatures',id,d.name),d,['name','hp','dmg','armor','spd','r','atkT','range','xp','col','leash']);
  }
  for(const [id,rows] of [['snowqueen',CREEPS.snowqueen.phaseCooldowns],['overlord',Object.values(OVC)]]){
    rows.forEach((row,i)=>{
      const e=add('bosses',id+'.'+i,CREEPS[id].name+' · '+(i+1));
      for(const k of Object.keys(row))bind(e,row,k,k,positive);
    });
  }
  ARMORS.forEach((a,i)=>bindKeys(add('equipment','armor'+i,a.n),a,['n','ic','c','hp','mr','armor','spd','regen'],{spd:[-.9,5]}));
  TIERS.forEach((t,i)=>bindKeys(add('equipment','tier'+i,t.n),t,['n','c','m','sa']));
  LEG.filter(Boolean).forEach(l=>bindKeys(add('equipment',l.key,l.n),l,['n','c','every']));
  ITEMS.forEach(it=>bindKeys(add('items',it.id,it.name),it,['name','ic','w'],{w:[.01,10000]}));
  BAG.forEach(b=>bindKeys(add('items','bag-'+b.k,b.n),b,['n','ic','d','cd','max']));
  bindKeys(add('economy','shop','Shop prices'),SHOP_RATES,Object.keys(SHOP_RATES),Object.fromEntries(Object.keys(SHOP_RATES).map(k=>[k,integer])));
  const coins=add('economy','coins','Coins per monster');
  for(const k of Object.keys(COIN))bind(coins,COIN,k,k,[1,1000000,1],CREEPS[k]?.name||k);
  // Other game code reads these scalar bindings directly, including the HUD and bots.
  const rules={
    get day(){return DAY},set day(v){DAY=v},get night(){return NIGHT},set night(v){NIGHT=v},
    get fusion(){return FUSE_AT},set fusion(v){FUSE_AT=v},get dash(){return DASH_CD},set dash(v){DASH_CD=v},
    get pvp(){return PVP_K},set pvp(v){PVP_K=v},get skill(){return SKILL_K},set skill(v){SKILL_K=v},
    get critical(){return CRIT_BASE},set critical(v){CRIT_BASE=v}
  };
  bindKeys(add('rules','match','Match rules'),rules,Object.keys(rules),
    {day:[1,3600],night:[1,3600],fusion:[1,3600],dash:[.1,300],pvp:[0,10],skill:[0,10],critical:unit});
  PHASES.forEach((p,i)=>bindKeys(add('circle',String(i),'Phase '+(i+1)),p,['w','s','r'],{w:[.1,3600],s:[.1,3600],r:[0,9400]}));
  REG.N.forEach((name,i)=>{
    const entry=add('regions',String(i),name);
    for(const [key,arr] of [['name',REG.N],['ic',REG.IC],['tip',REG.TIP]])bind(entry,arr,i,key,null,key);
    const light=window.ArenaRegions?.atmosphere[i];
    if(light)bindKeys(entry,light,Object.keys(light).filter(k=>light[k]!==null&&(i!==0||k!=='fogD')),
      {lift:[-1,1],gain:[0,4],fogD:[0,.02],hl:unit,mist:[0,5],ap:[0,5],bloom:[0,5],hemiK:[0,5],sunK:[0,5],vig:unit,con:[0,5],sat:[0,5]});
  });
  // match events, map loot and bots (owner 2026-12-05 "ตัวจัดการเกม"): labels are 'ไทย|English'; the host's values count
  const each=(entry,obj,rows)=>{for(const [k,lim,cap] of rows)if(Object.hasOwn(obj,k))bind(entry,obj,k,k,lim,cap)};
  if(typeof SUP!=='undefined'){
    const e=add('events','supply','กล่องเสบียง|Supply drops');
    each(e,SUP,[['AT',[0,3600],'supplyAt'],['WARN',[5,120],'supplyWarn'],['FALL',[1,60],'supplyFall'],['ALIVE',[1,32,1],'supplyAlive'],
      ['SSR',unit,'supplySsr'],['GOLD',[0,20,1],'supplyGold'],['TOME',unit,'supplyTome']]);
  }
  if(typeof BTY!=='undefined')each(add('events','bounty','ค่าหัว|Bounty'),BTY,
    [['MIN',[1,50,1],'bountyKills'],['G0',[0,5000,1],'bountyGold'],['GK',[0,1000,1],'bountyGoldKill'],['XK',[0,5000,1],'bountyXp']]);
  if(typeof DROP!=='undefined')each(add('events','drop','ช่วงกระโดดร่ม|Sky drop'),DROP,
    [['PICK',[3,60],'dropPickSolo'],['PICKN',[3,90],'dropPick'],['F',[.5,10],'dropFall']]);
  if(typeof RANK_POINTS!=='undefined')each(add('events','score','คะแนนอันดับ|Leaderboard points'),RANK_POINTS,
    [['place',[0,1000,1],'scorePlace'],['win',[0,1000,1],'scoreWin'],['kill',[0,100,1],'scoreKill']]);
  if(typeof LOOT!=='undefined'){
    const where={house:'บ้าน · อาวุธชิ้นแรก|Houses · first weapon',houseExtra:'บ้าน · อาวุธชิ้นที่สอง|Houses · second weapon',houseArmor:'บ้าน · เกราะ|Houses · armour',
      field:'พื้นที่โล่ง · อาวุธ|Open ground · weapons',fieldArmor:'พื้นที่โล่ง · เกราะ|Open ground · armour',castle:'ปราสาท · อาวุธ|Castle · weapons',
      castleArmor:'ปราสาท · เกราะ|Castle · armour',dungeon:'คุกใต้ดิน · อาวุธ|Dungeon · weapons',dungeonArmor:'คุกใต้ดิน · เกราะ|Dungeon · armour',
      chest:'กล่องสมบัติ · อาวุธ|Chests · weapon',chestArmor:'กล่องสมบัติ · เกราะ|Chests · armour',chestBonus:'กล่องสมบัติ · เกราะแถม|Chests · bonus armour',
      monster:'มอนสเตอร์ · อาวุธ|Monsters · weapon',monsterArmor:'มอนสเตอร์ · เกราะ|Monsters · armour',elite:'มอนสเตอร์แกร่ง · อาวุธ|Tough monsters · weapon',
      eliteArmor:'มอนสเตอร์แกร่ง · เกราะ|Tough monsters · armour',camp:'แคมป์ในปราสาท · อาวุธ|Castle camps · weapon',campDeep:'แคมป์ในคุกใต้ดิน · อาวุธ|Dungeon camps · weapon',
      campArmor:'แคมป์ในปราสาทและคุก · เกราะ|Castle and dungeon camps · armour',zombie:'ซอมบี้ · อาวุธ|Zombies · weapon',zombieArmor:'ซอมบี้ · เกราะ|Zombies · armour',
      zombieKing:'ราชาซอมบี้ · อาวุธ|Zombie King · weapon'};
    for(const k of Object.keys(LOOT))bind(add('loot',k,where[k]||k),LOOT,k,'w',[0,1000],'tierWeights');
    each(add('loot','odds','โอกาสดรอป|Drop chances'),LOOT_ODDS,[['chest',unit,'oddsChest'],['vaultWeaponSsr',unit,'oddsVaultWeapon'],
      ['vaultArmorSsr',unit,'oddsVaultArmor'],['wardenSsr',unit,'oddsWarden'],['zombieSsr',[0,.09],'oddsZombie']]);
  }
  // the Boss Hunt (arena-hunt.js, owner 2026-12-07): its rules, and each boss's name, recommended level and strength
  // read through window: a catalog built while the page is still loading (a published project with tuning) skips it instead of
  // touching the const before arena-hunt.js has run
  const HUNT=window.HUNT;
  if(HUNT){
    each(add('hunt','rules','กติกาโหมดล่าบอส|Boss Hunt rules'),HUNT,[['MAXL',[18,60,1],'huntMaxLevel'],['XP',[.01,5],'huntXp'],['MOB',[.2,5],'huntMob'],
      ['REVIVE',[1,60],'huntRevive'],['BOSSWAIT',[10,3600,1],'huntBossWait'],['SAVE',[5,300],'huntSave']]);
    const english={magma:'Lava Titan',zlord:'Zombie King',titan:'Ancient Lava Titan',overlord:'Celestial Overlord',queen:'Snow Queen'};
    // the boss fights (arena-hunt-boss.js, part 2): the wind-up, the flasks, the roll and stamina, the cutscene and its camera; each boss's
    // title and how tall it stands for that camera
    const HUNTB=window.HUNTB;
    if(HUNTB)each(add('hunt','fight','การต่อสู้กับบอส|Boss fights'),HUNTB,[['WIND',[.3,3],'huntWind'],['FLASK',[0,9,1],'huntFlask'],['FLASKMAX',[1,9,1],'huntFlaskMax'],
      ['ROLL',[0,100],'huntRoll'],['ROLLCD',[.1,10],'huntRollCd'],['STAREG',[1,200],'huntStaRegen'],['STARGT',[0,5],'huntStaRest'],['INTRO',[1,12],'huntIntro'],['SHORT',[.5,6],'huntShort'],
      ['CAMD',[1,6],'huntCamDist'],['LIFT',[0,1],'huntCamLift'],['EL',[.15,1.4],'huntCamEl']]);
    for(const B of HUNT.BOSS){const e=add('hunt',B.key,B.n+'|'+(english[B.key]||B.key));each(e,B,[['n',null,'huntBossName'],['rec',[1,60,1],'huntBossRec'],['k',[.2,9],'huntBossK']]);
      if(HUNTB&&Object.hasOwn(HUNTB.TITLE,B.key))bind(e,HUNTB.TITLE,B.key,'title',null,'huntBossTitle');
      if(HUNTB&&HUNTB.CAM&&Object.hasOwn(HUNTB.CAM,B.key))bind(e,HUNTB.CAM,B.key,'cam',[40,1200],'huntBossCam')}
    // the online world (arena-mmo.js, MMORPG part M1): its level cap, players per channel, the lands' levels, and the XP of monsters far below
    const MMO=window.MMO;
    if(MMO){each(add('mmo','world','โลกออนไลน์|Online world'),MMO,[['MAXL',[18,999,1],'mmoMaxLevel'],['CAP',[2,40,1],'mmoCap'],['ZMAX',[2,999,1],'mmoZoneMax'],
        ['Z0',[0,20000,1],'mmoZoneNear'],['Z1',[500,30000,1],'mmoZoneFar'],['GREY',[0,99,1],'mmoGrey']]);
      const dg=add('mmo','dungeon','ดันเจี้ยนในโลกออนไลน์|Dungeon in the online world');bind(dg,MMO.DG,0,'lo',[1,999,1],'mmoDgLow');bind(dg,MMO.DG,1,'hi',[1,999,1],'mmoDgHigh')}
    // the online world's classes (arena-class.js, MMORPG phase 1): what a level still gives, the hybrid's unlock, and each class's
    // base stats, points a level, own multipliers and what one point of each stat gives (a share of one level's old growth)
    const CLS=window.CLS;
    if(CLS){const g=add('mmo','classRules','อาชีพ: กติการวม|Classes: shared rules');
      each(g,CLS,[['HYB',[1,999,1],'clsHyb'],['RESET',[0,10000],'clsReset']]);
      each(g,CLS.LAM,[['dmg',unit,'clsLamDmg'],['hp',unit,'clsLamHp'],['mp',unit,'clsLamMp'],['armor',unit,'clsLamArmor'],['as',unit,'clsLamAs'],['sp',unit,'clsLamSp']]);
      const EN={knight:'Knight',wizard:'Wizard',elf:'Elf',assassin:'Assassin',spellblade:'Spellblade'},per=[0,5];
      for(const [k,C] of Object.entries(CLS.K)){const e=add('mmo','class.'+k,'อาชีพ '+C.n+'|Class: '+(EN[k]||k));
        bind(e,C,'base','base',[1,999,1],'clsBase');
        each(e,C,[['ppl',[1,20,1],'clsPpl'],['hpK',[.2,5],'clsHpK'],['mpK',[.2,5],'clsMpK'],['asK',[.2,5],'clsAsK'],['moveK',[.5,2],'clsMoveK'],
          ['armor',[0,50],'clsArmor'],['crit',[0,.5],'clsCrit'],['sp',[0,5],'clsSp'],['dmgStr',per,'clsDmgStr'],['dmgAgi',per,'clsDmgAgi'],['dmgEne',per,'clsDmgEne'],
          ['asAgi',per,'clsAsAgi'],['armorAgi',per,'clsArmorAgi'],['hpVit',per,'clsHpVit'],['mpEne',per,'clsMpEne'],['spEne',per,'clsSpEne'],['critAgi',[0,.01],'clsCritAgi']])}}
  }
  if(typeof BOTX!=='undefined')each(add('bots','behavior','พฤติกรรมบอท|Bot behaviour'),BOTX,
    [['think',[.3,4],'botThink'],['skill',[0,4],'botSkill'],['grace',[0,900,1],'botGrace'],['engage',unit,'botEngage'],['far',unit,'botFar'],
     ['near',[100,3000,1],'botNear'],['huntMax',[1,180],'botHunt'],['chestR',[0,8000,1],'botChest'],['shopGold',[0,100000,1],'botShopGold'],['shopEvery',[5,900],'botShopEvery']]);
  const music=add('audio','music','Music volume'),ambience=add('audio','ambience','Ambient volume');
  for(const k of Object.keys(MUS_VOL))bind(music,MUS_VOL,k,k,unit);
  for(const k of Object.keys(AMB_VOL))bind(ambience,AMB_VOL,k,k,unit);

  function validate(input){
    if(!input||typeof input!=='object'||Array.isArray(input))throw Error('รูปแบบข้อมูลเกมไม่ถูกต้อง');
    const result={};
    for(const [path,v] of Object.entries(input)){
      const f=fields.get(path);
      if(!f)throw Error('ไม่พบคุณสมบัติในเกม · '+path);
      const [min,max,step]=f.limits;
      const valid=f.kind==='choice'?typeof v==='string'&&f.options.includes(v):f.kind==='number'?Number.isFinite(v)&&v>=min&&v<=max&&(step!==1||Number.isInteger(v)):
        typeof v==='string'&&(f.kind==='color'?/^#[a-f0-9]{6}$/i.test(v):v.trim().length>0&&v.length<=512&&!/[<>&"'\x00-\x1f]/.test(v));
      if(!valid)throw Error('ค่าไม่ถูกต้อง · '+path);
      if(v!==f.initial)result[path]=v;
    }
    for(let i=1;i<PHASES.length;i++){
      const radius=j=>result['circle.'+j+'.r']??fields.get('circle.'+j+'.r').initial;
      if(radius(i)>radius(i-1))throw Error('รัศมีวงบีบต้องลดลงหรือเท่าเดิมในแต่ละช่วง');
    }
    return result;
  }
  let applied={};
  function activate(next={}){
    let palette=false;
    for(const path of new Set([...Object.keys(applied),...Object.keys(next)])){
      const f=fields.get(path),v=next[path]??f.initial;
      if(v===(applied[path]??f.initial))continue;
      f.write(v);
      if(AU.ctx&&(path==='audio.music.'+AU.musCur||path==='audio.ambience.'+AU.ambCur))AU.fade(path.split('.')[2],v);
      if(path.startsWith('regions.'))palette=true;
    }
    if(palette)window.ArenaRegions?.refreshPalette();
    applied={...next};
  }
  return {entries,fields,validate,activate};
}

// A player using the default project needs none of the inspector's field descriptors.
const ArenaCatalog=(()=>{
  let catalog;
  const get=()=>catalog??=createArenaCatalog();
  const empty=o=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===0;
  return {
    get entries(){return get().entries},get fields(){return get().fields},
    validate(o){return empty(o)?{}:get().validate(o)},
    activate(o={}){if(catalog||!empty(o))get().activate(o)}
  };
})();
