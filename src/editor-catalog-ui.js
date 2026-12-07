// These controls are packaged with the locked editor. Only their data resolver is needed by players.
function installEditorLibrary(api){
  const dialog=$('edLibrary'),category=$('edCategory'),rows=$('edDataList'),group=$('edMapGroup'),objects=$('edMapRow');
  const en=ArenaLanguage.language==='en',tr=(th,eng)=>en?eng:th;
  const pair=s=>s.split('|')[en?1:0];
  const groups={rules:'กติกาแมตช์|Match rules',heroes:'ฮีโร่|Heroes',weapons:'อาวุธ|Weapons',skills:'สกิลอาวุธ|Weapon skills',specials:'สกิลพิเศษ|Special skills',creatures:'มอนสเตอร์และอสูรอัญเชิญ|Monsters and summons',bosses:'เฟสบอส|Boss phases',equipment:'เครื่องสวมใส่และระดับ|Equipment and tiers',items:'ไอเทมและยา|Items and potions',economy:'ร้านค้าและเหรียญ|Shop and rewards',circle:'วงบีบ|Storm circle',events:'เหตุการณ์ในแมตช์|Match events',loot:'ของในแผนที่|Map loot',bots:'บอท|Bots',hunt:'โหมดล่าบอส|Boss Hunt',mmo:'โลกออนไลน์ (MMORPG)|Online world (MMORPG)',regions:'แสงและภูมิภาค|Regions and lighting',audio:'เสียง|Audio'};
  const mapGroups={spawns:'จุดเกิดผู้เล่น (แผนที่ใหญ่)|Player spawns (large map)',npcs:'พ่อค้า|Merchants',boxes:'กล่องสมบัติ|Chests',items:'ไอเทมบนพื้น|Ground loot'};
  const names={day:'กลางวัน (วิ)|Day length (s)',night:'กลางคืน (วิ)|Night length (s)',fusion:'เวลาหลอมอาวุธ (วิ)|Fusion time (s)',dash:'คูลดาวน์พุ่ง (วิ)|Dash cooldown (s)',pvp:'ตัวคูณดาเมจ PvP|PvP damage multiplier',skill:'ตัวคูณดาเมจสกิล|Skill damage multiplier',critical:'โอกาสคริติคอล (0–1)|Critical chance (0–1)',n:'ชื่อ|Name',name:'ชื่อ|Name',desc:'คำอธิบาย|Description',d:'คำอธิบาย|Description',names:'ชื่อแต่ละระดับ|Tier names',ic:'ไอคอน|Icon',c:'สี|Color',col:'สี|Color',glow:'สีแสง|Glow color',hp:'พลังชีวิต|Health',mp:'มานา|Mana',hpR:'ฟื้นฟู HP|HP regen',mpR:'ฟื้นฟูมานา|Mana regen',dmg:'ความเสียหาย|Damage',dmg2:'ความเสียหายครั้งที่สอง|Follow-up damage',gd:'ความเสียหายของผู้พิทักษ์|Guardian damage',bs:'โจมตีจากเงา|Backstab damage',sh:'พลังโล่|Shield points',baseDamage:'ดาเมจพื้นฐาน|Base damage',perLevel:'ดาเมจต่อเลเวล|Damage per level',armor:'เกราะ|Armor',mr:'ต้านเวท (0–1)|Magic resistance (0–1)',spd:'ความเร็ว|Speed',range:'ระยะ|Range',reach:'ระยะร่าย|Cast range',atkT:'ช่วงโจมตี (วิ)|Attack interval (s)',r:'รัศมี|Radius',radius:'รัศมี|Radius',count:'จำนวน|Count',cd:'คูลดาวน์ (วิ)|Cooldown (s)',duration:'ระยะเวลา (วิ)|Duration (s)',t:'ระยะเวลา (วิ)|Duration (s)',stun:'สตัน (วิ)|Stun (s)',root:'ตรึง (วิ)|Root (s)',heal:'สัดส่วนฟื้นฟู|Healing fraction',shield:'สัดส่วนโล่|Shield fraction',slow:'ชะลอ|Slow',slowAmt:'สัดส่วนลดความเร็ว|Slow fraction',delay:'เวลารอ (วิ)|Delay (s)',w:'น้ำหนัก|Weight',s:'เวลาบีบ (วิ)|Shrink time (s)',p:'ราคาซื้อ|Price',xp:'ค่าประสบการณ์|XP reward',leash:'ระยะไล่|Leash',max:'จำนวนสูงสุด|Stack limit',level:'ซื้อเลเวล|Buy level',levelStep:'ราคาเพิ่มต่อเลเวล|Price per level',reforge:'หลอมใหม่|Reforge',reforgeStep:'ราคาเพิ่มต่อระดับ|Price per tier',fog:'สีหมอก|Fog color',fogD:'ความหนาหมอก|Fog density',hemi:'สีแสงท้องฟ้า|Sky color',sun:'สีแสงอาทิตย์|Sun color',sunK:'ความเข้มแสงอาทิตย์|Sun intensity',hemiK:'ความเข้มแสงท้องฟ้า|Sky intensity',bloom:'แสงฟุ้ง|Bloom',sat:'ความอิ่มสี|Saturation',con:'คอนทราสต์|Contrast',vig:'ขอบมืด|Vignette',mist:'หมอกภาคพื้น|Ground mist',ap:'หมอกระยะไกล|Aerial haze',lift:'สีเงา RGB|Shadow RGB',gain:'สีสว่าง RGB|Highlight RGB',tip:'คำอธิบายพื้นที่|Region tip',haste:'สัดส่วนความเร็วโจมตี|Attack speed fraction',damageBonus:'สัดส่วนดาเมจเพิ่ม|Bonus damage fraction',
    use:'ช่องนี้ใช้สกิลของ (เลเวลและคูลดาวน์ของช่องเดิม)|This slot runs the skill of (the slot keeps its level and cooldown)',
    boom:'รัศมีระเบิด|Blast radius',bounce:'ระยะกระโดดไปเป้าถัดไป|Bounce distance',
    supplyAt:'เวลาที่กล่องลง (วินาทีของแมตช์ · 0 = ไม่ทิ้ง)|Drop times (match seconds · 0 = none)',supplyWarn:'บอกล่วงหน้า (วิ)|Warning (s)',
    supplyFall:'ช่วงที่เห็นกล่องร่วง (วิ)|Visible fall (s)',supplyAlive:'ทิ้งเมื่อเหลือฮีโร่อย่างน้อย|Drop only with at least this many heroes left',
    supplySsr:'โอกาสได้ SSR (0–1, ไม่ได้ = ตำนาน)|SSR chance (0–1, else legendary)',supplyGold:'เหรียญทองในกล่อง|Gold coins inside',supplyTome:'โอกาสได้คัมภีร์ (0–1)|Tome chance (0–1)',
    bountyKills:'คิลที่ต้องมีจึงติดค่าหัว|Kills to carry a bounty',bountyGold:'ทองพื้นฐาน|Base gold',bountyGoldKill:'ทองเพิ่มต่อคิลของเป้าหมาย|Gold per kill of the target',
    bountyXp:'EXP ต่อคิลของเป้าหมาย|EXP per kill of the target',dropPickSolo:'เวลาเลือกจุดลง เล่นคนเดียว (วิ)|Landing pick time, Solo (s)',
    dropPick:'เวลาเลือกจุดลง ออนไลน์ (วิ)|Landing pick time, online (s)',dropFall:'เวลาร่วงลงพื้น (วิ)|Fall time (s)',
    scorePlace:'คะแนนที่ 1 (ลดลงทีละขั้นจนอันดับสุดท้ายได้ 0)|Points for 1st (down to 0 for last)',scoreWin:'โบนัสผู้ชนะ|Win bonus',scoreKill:'คะแนนต่อคิล|Points per kill',
    tierWeights:'น้ำหนักแต่ละระดับ (มาก = ออกบ่อย)|Weight per tier (more = more often)',oddsChest:'โอกาสกล่องในบ้านมีของ (0–1)|Chance a house chest has loot (0–1)',
    oddsVaultWeapon:'กล่องสมบัติหลังบอส · อาวุธเป็น SSR (0–1)|Boss treasure chest · weapon is SSR (0–1)',
    oddsVaultArmor:'กล่องสมบัติหลังบอส · เกราะเป็น SSR (0–1)|Boss treasure chest · armour is SSR (0–1)',
    oddsWarden:'ผู้คุมคุกใต้ดิน · อาวุธเป็น SSR (0–1)|Dungeon warden · weapon is SSR (0–1)',oddsZombie:'ซอมบี้ดรอปอาวุธ SSR (0–0.09)|Zombie drops an SSR weapon (0–0.09)',
    botThink:'เวลาคิดของบอท (× · มาก = ตอบสนองช้า)|Bot thinking time (× · more = slower)',botSkill:'ความถี่ใช้สกิลตอนสู้ (×)|Skill use in a fight (×)',
    botGrace:'เริ่มล่าผู้เล่นหลังเริ่มแมตช์ (วิ)|Hunts heroes after (s)',botEngage:'โอกาสเข้าตีฮีโร่ที่อยู่ใกล้ (0–1)|Chance to attack a nearby hero (0–1)',
    botFar:'โอกาสเข้าตีฮีโร่ที่อยู่ไกล (0–1)|Chance to attack a distant hero (0–1)',botNear:'ระยะที่ถือว่าใกล้|Counts as near within',
    botHunt:'ไล่ล่านานสุด (วิ)|Longest hunt (s)',botChest:'ไม่มีอาวุธ เดินไปหากล่องไกลสุด|Unarmed: walks to chests within',
    botShopGold:'ทองขั้นต่ำก่อนไปซื้อของ|Gold before shopping',botShopEvery:'ไปร้านค้าทุก (วิ)|Shops every (s)',
    huntMaxLevel:'เลเวลสูงสุดของตัวละครถาวร|Level cap of a kept hero',huntXp:'ตัวคูณ EXP จากการสู้ (× · น้อย = เลเวลขึ้นช้า)|Fight EXP (× · less = slower levels)',
    huntMob:'ความแกร่งมอนสเตอร์ทั่วไป (×)|Ordinary monster strength (×)',huntRevive:'ฟื้นที่หมู่บ้านหลังล้ม (วิ)|Back up in a village after (s)',
    huntBossWait:'บอสกลับมาหลังถูกปราบ (วิ)|A beaten boss returns after (s)',huntSave:'บันทึกอัตโนมัติทุก (วิ)|Autosave every (s)',
    huntBossName:'ชื่อในรายการล่าบอส|Name in the hunt list',huntBossRec:'เลเวลแนะนำ|Recommended level',huntBossK:'ความแกร่ง (× ค่าพื้นฐานของบอส)|Strength (× the boss base stats)',
    huntBossTitle:'ฉายาในคัตซีน|Title in the cutscene',huntWind:'บอสง้างท่าโจมตีนาน (วิ)|Boss swing wind-up (s)',huntFlask:'ขวดยาที่หมู่บ้านเติมให้ (เริ่มต้น)|Flasks a village fills (to start)',
    huntFlaskMax:'ขวดยาสูงสุด (+1 ต่อบอสที่ชนะ)|Most flasks (+1 per boss beaten)',huntRoll:'กลิ้งใช้ความอึด|Stamina per roll',huntRollCd:'กลิ้งซ้ำได้ทุก (วิ)|Roll again after (s)',
    huntStaRegen:'ความอึดฟื้นต่อวินาที|Stamina back per second',huntStaRest:'ความอึดเริ่มฟื้นหลังพัก (วิ)|Stamina starts coming back after (s)',
    huntIntro:'คัตซีนครั้งแรก (วิ)|First cutscene (s)',huntShort:'คัตซีนครั้งต่อไป (วิ)|Later cutscenes (s)',
    huntCamDist:'กล้องคัตซีนห่างบอส (เท่าของความสูง)|Cutscene camera distance (boss heights)',huntCamLift:'กล้องคัตซีนมองที่ความสูงของบอส (0–1)|Cutscene camera looks this far up the boss (0–1)',
    huntCamEl:'มุมก้มกล้องคัตซีน (เรเดียน)|Cutscene camera pitch (radians)',huntBossCam:'ความสูงของบอสสำหรับกล้องคัตซีน|Boss height for the cutscene camera',
    mmoMaxLevel:'เลเวลสูงสุดในโลกออนไลน์|Online world level cap',mmoCap:'ผู้เล่นต่อช่อง|Players per channel',mmoZoneMax:'เลเวลพื้นที่ไกลสุด|Farthest land level',
    mmoZoneNear:'ระยะจากเมืองที่เริ่มยากขึ้น|Distance from town where levels start rising',mmoZoneFar:'ระยะจากเมืองที่ยากสุด|Distance from town of the hardest land',
    mmoGrey:'มอนสเตอร์ต่ำกว่ากี่เลเวลจึงได้ EXP น้อยลง|Levels below the hero before monsters give less XP',
    mmoDgLow:'เลเวลดันเจี้ยนใกล้ทางเข้า|Dungeon level by the stairs',mmoDgHigh:'เลเวลดันเจี้ยนลึกสุด|Dungeon level at its deepest',
    clsHyb:'เลเวลที่ปลดล็อกนักดาบเวท (ตัวละครใดก็ได้ในบัญชี)|Level that unlocks the Spellblade (any character on the account)',clsReset:'ทองต่อเลเวลเพื่อคืนแต้ม (ฟรีถึง Lv 10)|Gold a level to take points back (free to Lv 10)',
    clsLamDmg:'ส่วนที่เลเวลยังให้: ดาเมจ|Share a level still gives: damage',clsLamHp:'ส่วนที่เลเวลยังให้: เลือด|Share a level still gives: HP',clsLamMp:'ส่วนที่เลเวลยังให้: มานา|Share a level still gives: mana',
    clsLamArmor:'ส่วนที่เลเวลยังให้: ป้องกัน|Share a level still gives: armour',clsLamAs:'ส่วนที่เลเวลยังให้: ความเร็วโจมตี|Share a level still gives: attack speed',clsLamSp:'ส่วนที่เลเวลยังให้: พลังสกิล|Share a level still gives: skill power',
    clsBase:'ค่าเริ่มต้น STR AGI VIT ENE|Base STR AGI VIT ENE',clsPpl:'แต้มต่อเลเวล|Points a level',clsHpK:'ตัวคูณเลือดของอาชีพ|Class HP multiplier',clsMpK:'ตัวคูณมานาของอาชีพ|Class mana multiplier',
    clsAsK:'ตัวคูณความเร็วโจมตีของอาชีพ|Class attack speed multiplier',clsMoveK:'ตัวคูณความเร็วเดินของอาชีพ|Class move speed multiplier',clsArmor:'ป้องกันเพิ่มของอาชีพ|Class bonus armour',
    clsCrit:'คริติคอลเพิ่มของอาชีพ|Class bonus critical chance',clsSp:'พลังสกิลเพิ่มของอาชีพ|Class bonus skill power',
    clsDmgStr:'ดาเมจต่อ 1 พลัง (ส่วนของการเติบโตต่อเลเวล)|Damage per STR point (share of a level\'s growth)',clsDmgAgi:'ดาเมจต่อ 1 ว่องไว|Damage per AGI point',clsDmgEne:'ดาเมจต่อ 1 พลังเวท|Damage per ENE point',
    clsAsAgi:'ความเร็วโจมตีต่อ 1 ว่องไว|Attack speed per AGI point',clsArmorAgi:'ป้องกันต่อ 1 ว่องไว|Armour per AGI point',clsHpVit:'เลือดต่อ 1 พลังชีวิต|HP per VIT point',
    clsMpEne:'มานาต่อ 1 พลังเวท|Mana per ENE point',clsSpEne:'พลังสกิลต่อ 1 พลังเวท|Skill power per ENE point',clsCritAgi:'คริติคอลต่อ 1 ว่องไว|Critical chance per AGI point'};
  function option(node,value,label){node.add(new Option(label,value))}
  for(const [key,title] of Object.entries(groups))option(category,key,pair(title));
  for(const [key,title] of Object.entries(mapGroups))option(group,key,pair(title));
  function entryName(e){
    if(e.label.includes('|'))return pair(e.label);
    if(e.id==='rules.match')return pair(groups.rules);
    if(e.id==='heroes.base')return tr('ค่าพื้นฐานฮีโร่','Base hero');
    if(e.id==='heroes.growth')return tr('ค่าที่เพิ่มต่อเลเวล','Per level');
    if(e.group==='circle')return tr('ช่วงที่ ','Phase ')+(Number(e.id.split('.')[1])+1);
    if(e.id==='economy.shop')return tr('ราคาสินค้า','Shop prices');
    if(e.id==='economy.coins')return tr('เหรียญต่อมอนสเตอร์','Coins per monster');
    if(e.group==='audio')return e.id==='audio.music'?tr('เสียงดนตรี','Music volume'):tr('เสียงบรรยากาศ','Ambient volume');
    return ArenaLanguage.text(e.label);
  }
  let page='balance',selectedEntry=null,pickPath=null;
  function fieldName(e,f){
    if(e.group==='circle'&&f.caption==='w')return tr('เวลาก่อนบีบ (วิ)','Wait time (s)');
    if(e.group==='weapons'&&f.caption==='dmg')return tr('ตัวคูณการโจมตี','Attack multiplier');
    if(e.group==='skills'&&f.caption==='w')return tr('ความกว้าง','Width');
    if(e.id==='economy.shop'&&['hp','mp','big'].includes(f.caption))return tr('ราคายา ','Potion price · ')+f.caption.toUpperCase();
    return names[f.caption]?pair(names[f.caption]):ArenaLanguage.text(String(f.caption));
  }
  // a skill by its id 'weapon.slot': weapon · Q/E/R · name (the slot's own one says so)
  function skillLabel(id,own){
    const d=id.lastIndexOf('.'),w=id.slice(0,d),i=+id.slice(d+1),s=SK[w]?.[i];if(!s)return id;
    const name=ArenaLanguage.text(WEAPONS[w].n)+' · '+'QER'[i]+' · '+ArenaLanguage.text(s.n);
    return own?tr('สกิลเดิมของช่องนี้ · ','This slot\'s own · ')+name:name;
  }
  function scale(e,f){
    const key=f.caption;
    if(e.group==='heroes'||e.group==='creatures')return ['hp','dmg','hpR'].includes(key)?DS:1;
    if(e.group==='equipment'||e.group==='weapons')return key==='hp'?DS:1;
    if(e.group==='skills'||e.group==='specials')return ['dmg','dmg2','gd','bs','sh','hp','baseDamage','perLevel','burn'].includes(key)?DS:1;
    return 1;
  }
  function renderFields(){
    const entry=ArenaCatalog.entries.find(e=>e.id===rows.value),target=$('edDataFields');
    selectedEntry=entry?.id;target.replaceChildren();
    $('edDataName').textContent=entry?entryName(entry):tr('ไม่พบข้อมูล','No matching entries');
    $('edMeteorLab').hidden=entry?.id!=='specials.meteor';
    const hasRank=entry?.group==='skills'||entry?.group==='specials';
    $('edTrialKit').hidden=!entry||!hasRank&&entry.group!=='weapons';
    $('edTrialLevel').hidden=!hasRank;
    const rank=$('edTrialRank'),last=rank.value||1;rank.replaceChildren();
    if(hasRank){
      const [,id,slot]=entry.id.split('.'),levels=entry.group==='skills'?SK[id][slot].cd.length:3;
      for(let i=1;i<=levels;i++)option(rank,i,'Lv. '+i);
      rank.value=Math.min(last,levels);
    }
    if(!entry)return;
    const tuning=api.draft().tuning,fragment=document.createDocumentFragment();
    let current,previous;
    for(const f of entry.fields){
      const key=f.rank?f.path.slice(0,f.path.lastIndexOf('.')):f.path;
      if(key!==previous){
        current=document.createElement('fieldset');const legend=document.createElement('legend');legend.textContent=fieldName(entry,f);current.append(legend);fragment.append(current);previous=key;
      }
      const label=document.createElement('label'),input=document.createElement(f.kind==='choice'?'select':'input'),mult=scale(entry,f);
      if(f.rank)label.textContent=['gain','lift'].includes(f.caption)?'RGB'[f.rank-1]:f.caption==='clsBase'?['STR','AGI','VIT','ENE'][f.rank-1]:f.caption==='tierWeights'?ArenaLanguage.text(TIERS[f.rank-1]?.n||String(f.rank)):String(f.rank);
      input.setAttribute('aria-label',fieldName(entry,f)+(f.rank?' '+f.rank:''));input.dataset.setting=f.path;if(f.kind!=='choice')input.type=f.kind;input.required=true;
      const v=tuning[f.path]??f.initial;
      // a slot's skill: every weapon's Q / E / R, its own first
      if(f.kind==='choice'){for(const id of [f.initial,...f.options.filter(o=>o!==f.initial)])option(input,id,skillLabel(id,id===f.initial));input.value=v}
      else if(f.kind==='number'){const [min,max,step]=f.limits;input.min=min*mult;input.max=max*mult;input.step=step?step*mult:'any';input.value=Number((v*mult).toFixed(8))}
      else{input.value=v;input.maxLength=512}
      input.onchange=()=>{
        if(!input.reportValidity())return;
        const value=f.kind==='number'?input.valueAsNumber/mult:input.value;
        if(!api.change(next=>{if(value===f.initial)delete next.tuning[f.path];else next.tuning[f.path]=value}))renderFields();
      };
      label.append(input);current.append(label);
    }
    target.append(fragment);
  }
  function filter(){
    const selected=rows.value||selectedEntry,q=$('edFindData').value.trim().toLowerCase();rows.replaceChildren();
    for(const e of ArenaCatalog.entries){
      if(e.group!==category.value||!(e.id+' '+e.label+' '+entryName(e)).toLowerCase().includes(q))continue;
      option(rows,e.id,entryName(e));
    }
    if(Array.from(rows.options).some(o=>o.value===selected))rows.value=selected;else rows.selectedIndex=0;
    renderFields();
  }
  function renderMap(){
    const index=objects.selectedIndex;objects.replaceChildren();
    for(const [i,obj] of WD[group.value].entries()){
      const detail=group.value==='items'?(ITEM_BY[obj.it]?.name||WEAPONS[obj.wk]?.n||obj.k):obj.name;
      const mark=obj.gone?tr(' · ลบออกแล้ว',' · removed'):obj.added?tr(' · เพิ่มใหม่',' · added'):'';
      option(objects,i,'#'+(obj.id??i)+(detail?' · '+ArenaLanguage.text(detail):'')+mark);
    }
    objects.selectedIndex=clamp(index,0,objects.length-1);coordinates();$('edMapSeed').value=WD.seed;
  }
  function coordinates(){
    chestControls();objectControls();
    const obj=WD[group.value][objects.value];if(!obj)return;
    $('edMapX').value=Math.round(obj.x);$('edMapY').value=Math.round(obj.y);
  }
  const chestScope=$('edChestScope'),chestRadius=$('edChestRadius');
  chestRadius.max=ArenaPopulation.maxRadius;
  function chestControls(){
    const isChest=group.value==='boxes',single=chestScope.value==='one';
    $('edChestRules').hidden=!isChest;if(!isChest)return;
    const {boxes,radius}=api.draft().chests,id=objects.value;
    chestRadius.value=(single?boxes[id]:undefined)??radius;
    $('edChestInherit').hidden=!single;$('edChestInherit').disabled=!Object.hasOwn(boxes,id);
    $('edChestTry').disabled=!WD.boxes[id];
  }
  chestScope.onchange=chestControls;
  $('edChestApply').onclick=()=>{
    if(!chestRadius.reportValidity())return;
    if(api.change(next=>{
      if(chestScope.value==='all')next.chests.radius=chestRadius.valueAsNumber;
      else{next.seed=WD.seed;next.chests.boxes[objects.value]=chestRadius.valueAsNumber}
    }))chestControls();
  };
  $('edChestInherit').onclick=()=>{api.change(next=>{delete next.chests.boxes[objects.value]});chestControls()};
  $('edChestTry').onclick=()=>{dialog.close();api.play({chest:Number(objects.value)})};

  const creatureRecord=$('edCreatureRecord'),creatureBase=$('edCreatureBase'),creatureCount=$('edCreatureCount'),creatureName=$('edCreatureName');
  const statInputs=new Map();
  creatureCount.max=ArenaPopulation.stride;
  for(const kind of ArenaPopulation.bases)option(creatureBase,kind,ArenaLanguage.text(CREEPS[kind].name));
  for(const [key,[min,max]] of Object.entries(ArenaProject.statRanges)){
    const label=document.createElement('label'),input=document.createElement('input'),scale=['hp','dmg'].includes(key)?DS:1;
    label.textContent=pair(names[key]);input.id='edCreature-'+key;input.type='number';input.step='any';input.min=min*scale;input.max=max*scale;
    statInputs.set(key,{input,scale});label.append(input);$('edCreatureStats').append(label);
  }
  function baseHints(){
    const kind=creatureBase.value,base={...CREEPS[kind],...api.draft().kinds[kind]};
    for(const [key,{input,scale}] of statInputs)input.placeholder=String((base[key]??420)*scale);
  }
  creatureBase.onchange=baseHints;
  function showCreature(){
    const spec=api.draft().encounters[creatureRecord.value];
    creatureBase.value=spec?.kind??ArenaPopulation.bases[0];creatureCount.value=spec?.count??1;creatureName.value=spec?.name??'';
    for(const [key,{input,scale}] of statInputs)input.value=spec?.stats[key]===undefined?'':spec.stats[key]*scale;
    baseHints();
    $('edCreatureApply').textContent=spec?tr('ใช้การแก้ไข','Apply changes'):tr('เพิ่มลงแผนที่','Add to map');
    $('edCreatureFocus').disabled=$('edCreatureDelete').disabled=!spec;
  }
  function renderCreatures(selected=creatureRecord.value){
    const types=api.draft().encounters;
    creatureRecord.replaceChildren();option(creatureRecord,'',tr('สร้างชนิดใหม่','Create a monster type'));
    for(const [id,spec] of Object.entries(types))option(creatureRecord,id,spec.name+' × '+spec.count);
    creatureRecord.value=Object.hasOwn(types,selected)?selected:'';showCreature();
  }
  creatureRecord.onchange=showCreature;
  function removedSpawns(type,kind,count){
    const start=ArenaPopulation.firstId(type);
    return Object.keys(api.draft().spawns).filter(id=>id>=start&&id<start+ArenaPopulation.stride&&
      (id>=start+count||api.draft().spawns[id].kind!==kind));
  }
  $('edCreatureApply').onclick=()=>{
    if(![creatureName,creatureCount,...Array.from(statInputs.values(),s=>s.input)].every(input=>input.reportValidity()))return;
    const name=creatureName.value.trim(),kind=creatureBase.value,count=creatureCount.valueAsNumber,stats={};
    for(const [key,{input,scale}] of statInputs)if(input.value!=='')stats[key]=input.valueAsNumber/scale;
    const types=api.draft().encounters;
    let type=Number(creatureRecord.value);
    if(!type){type=1;while(Object.hasOwn(types,type))type++}
    if(type>ArenaPopulation.maxTypes||Object.entries(types).reduce((n,[id,t])=>n+(Number(id)===type?0:t.count),count)>ArenaPopulation.maxUnits){
      api.notice(tr('เพิ่มได้สูงสุด 128 ชนิด รวม 256 ตัวต่อแผนที่','Limit of 128 types and 256 monsters per map'),'error');return;
    }
    const removed=removedSpawns(type,kind,count);
    if(removed.length&&!confirm(tr('การเปลี่ยนนี้จะลบจุดเกิดและค่ารายตัวที่ใช้ต่อไม่ได้ ดำเนินการหรือไม่','Remove individual overrides that no longer match this type?')))return;
    if(api.change(next=>{
      next.encounters[type]={kind,name,count,stats};
      for(const id of removed)delete next.spawns[id];
    }))renderCreatures(String(type));
  };
  $('edCreatureFocus').onclick=()=>{dialog.close();api.select(ArenaPopulation.firstId(creatureRecord.value),true)};
  $('edCreatureDelete').onclick=()=>{
    const type=creatureRecord.value;if(!type||!confirm(tr('ลบมอนสเตอร์ชนิดนี้และจุดเกิดของมันหรือไม่','Remove this monster type and its spawns?')))return;
    const removed=removedSpawns(type,'',0);
    if(api.change(next=>{delete next.encounters[type];for(const id of removed)delete next.spawns[id]}))renderCreatures('');
  };
  function activate(name){
    page=name;
    for(const el of dialog.querySelectorAll('[data-page]'))el.hidden=el.dataset.page!==name;
    for(const btn of dialog.querySelectorAll('[data-tab]'))btn.setAttribute('aria-pressed',String(btn.dataset.tab===name));
    $('edLibrarySave').hidden=$('edLibraryUndo').hidden=name==='files';
    if(name==='balance')filter();if(name==='map')renderMap();if(name==='encounters')renderCreatures();
  }
  const valid=()=>Array.from(dialog.querySelectorAll('[data-page="balance"] input')).every(i=>i.reportValidity());
  function open(){activate(page);dialog.showModal()}
  $('edLibraryBtn').onclick=open;$('edLibraryClose').onclick=()=>dialog.close();
  dialog.querySelector('nav').onclick=e=>{if(e.target.dataset.tab)activate(e.target.dataset.tab)};
  category.onchange=()=>{$('edFindData').value='';filter()};rows.onchange=renderFields;$('edFindData').oninput=filter;
  $('edLibrarySave').onclick=()=>{if(page!=='balance'||valid())api.save()};
  $('edLibraryUndo').onclick=()=>{api.undo();activate(page)};
  $('edTryEntry').onclick=()=>{
    if(!selectedEntry||!valid())return;
    const [type,id,slot]=selectedEntry.split('.'),rank=Number($('edTrialRank').value)||1;
    const kit=type==='specials'?{special:id,rank}:{weapon:id,rank};
    if(type==='skills')kit.slot=Number(slot);
    dialog.close();api.play(kit);
  };
  $('edMeteorLab').onclick=()=>{dialog.close();api.meteor()};
  group.onchange=renderMap;objects.onchange=coordinates;
  for(const id of ['edMapX','edMapY'])$(id).max=WORLD;
  const path=()=>group.value+'.'+objects.value;
  const pinnedRules=p=>[p.spawns,p.layout,p.chests.boxes].some(o=>Object.keys(o).length)||!!p.objects;
  function clearPinned(p){p.spawns={};p.layout={};p.chests.boxes={};delete p.objects}
  // objects added to or taken off this seed's map (game manager part 5): chests, merchants and player spawns can be added at
  // the X Y above; anything listed can be taken off, and taken-off or added ones put back
  const addKind={boxes:'box',npcs:'npc',spawns:'spawn'};
  function objectControls(){
    const g=group.value,obj=WD[g]?.[objects.value];
    $('edMapAdd').disabled=!addKind[g];$('edMapVaultRow').hidden=g!=='boxes';
    $('edMapAdd').textContent=g==='boxes'?tr('เพิ่มกล่องที่ตำแหน่ง X Y','Add a chest at X Y'):g==='npcs'?tr('เพิ่มพ่อค้าที่ตำแหน่ง X Y','Add a merchant at X Y')
      :g==='spawns'?tr('เพิ่มจุดเกิดที่ตำแหน่ง X Y','Add a spawn at X Y'):tr('เพิ่มไม่ได้','Cannot add');
    $('edMapRemove').disabled=!obj;
    $('edMapRemove').textContent=obj?.added?tr('เอาวัตถุที่เพิ่มออก','Take the added one away'):obj?.gone?tr('คืนวัตถุนี้','Put it back'):tr('ลบวัตถุนี้ออก','Take it off the map');
  }
  $('edMapAdd').onclick=()=>{
    const k=addKind[group.value];if(!k||![$('edMapX'),$('edMapY')].every(i=>i.reportValidity()))return;
    const item={k,x:$('edMapX').valueAsNumber,y:$('edMapY').valueAsNumber};if(k==='box'&&$('edMapVault').checked)item.vault=1;
    if(api.change(next=>{next.seed=WD.seed;(next.objects??={add:[],remove:[]}).add.push(item)})){renderMap();objects.selectedIndex=objects.length-1;coordinates()}
  };
  $('edMapRemove').onclick=()=>{
    const g=group.value,i=Number(objects.value),obj=WD[g]?.[i];if(!obj)return;
    api.change(next=>{
      next.seed=WD.seed;const o=next.objects??={add:[],remove:[]};
      if(obj.added){   // the n-th added object of this list is the n-th of its kind in the add list
        const n=WD[g].slice(0,i).filter(q=>q.added).length;let seen=-1;
        o.add=o.add.filter(a=>a.k!==addKind[g]||++seen!==n);
      }else{const p=g+'.'+i;o.remove=o.remove.includes(p)?o.remove.filter(q=>q!==p):[...o.remove,p]}
      if(!o.add.length&&!o.remove.length)delete next.objects;
    });renderMap();
  };
  $('edUseSeed').onclick=()=>{
    const input=$('edMapSeed');if(!input.reportValidity())return;
    const seed=input.valueAsNumber,old=api.draft();
    if(seed!==WD.seed&&pinnedRules(old)&&
      !confirm(tr('เปลี่ยนแผนที่และล้างค่ารายตัว จุดวาง และรัศมีรายกล่องของแผนที่เดิมหรือไม่','Change map and clear individual overrides, placements and per-chest radii tied to the previous seed?')))return;
    api.change(next=>{if(seed!==WD.seed)clearPinned(next);next.seed=seed});renderMap();
  };
  $('edRandomSeed').onclick=()=>{
    const old=api.draft();
    if(pinnedRules(old)&&
      !confirm(tr('ล้างค่ารายตัว จุดวาง และรัศมีรายกล่องของแผนที่นี้ แล้วสุ่มแผนที่ใหม่หรือไม่','Clear individual overrides, placements and per-chest radii, and randomize future maps?')))return;
    api.change(next=>{next.seed=null;clearPinned(next)});renderMap();
  };
  $('edMapApply').onclick=()=>{
    if(![$('edMapX'),$('edMapY')].every(i=>i.reportValidity()))return;
    const pos=[$('edMapX').valueAsNumber,$('edMapY').valueAsNumber];
    if(api.change(next=>{next.seed=WD.seed;next.layout[path()]=pos}))renderMap();
  };
  $('edMapReset').onclick=()=>{api.change(next=>{delete next.layout[path()]});renderMap()};
  $('edMapPick').onclick=()=>{
    const point=WD[group.value][objects.value];if(!point)return;
    pickPath=path();dialog.close();api.pick(point);
  };
  function picked(p){
    if(!pickPath)return false;
    pickPath=null;open();if(p){$('edMapX').value=Math.round(p.x);$('edMapY').value=Math.round(p.y)}
    return true;
  }
  const files=installEditorProjectFiles(api.notice);
  // a setting's name and the scale its value is shown at, as in this page (the game manager's list of changes)
  let described=null;
  function describe(path){
    if(!described){described=new Map();for(const e of ArenaCatalog.entries)for(const f of e.fields)described.set(f.path,{e,f})}
    const d=described.get(path);if(!d)return null;
    const {e,f}=d;
    // a loot weight reads by its tier ("… · ตำนาน"), not by its position
    if(f.caption==='tierWeights')return {name:entryName(e)+' · '+ArenaLanguage.text(TIERS[f.rank-1]?.n||String(f.rank)),mult:1};
    if(f.kind==='choice')return {name:entryName(e)+' · '+fieldName(e,f),mult:1,format:v=>skillLabel(v,false)};
    return {name:entryName(e)+' · '+fieldName(e,f)+(f.rank?' '+f.rank:''),mult:f.kind==='number'?scale(e,f):1};
  }
  return {open,picked,describe,get picking(){return !!pickPath},confirmFileExit:files.confirmExit};
}
