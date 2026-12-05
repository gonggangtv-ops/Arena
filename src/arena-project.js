// Authoring data shared by the editor, world setup, monster factory and skill tables.
// Instance IDs belong to one generated world. A match uses the version its host started it with: the build's own (0) or one
// the World Editor published to the server (arena-live.js loads it; the start message names it, so every player builds the same).
const ArenaProject=(()=>{
  const key='muzcruor.editor.project.v1';
  const statRanges={hp:[1,1000000],dmg:[0,10000],leash:[1,5000],armor:[0,1000],spd:[0,2000],atkT:[.05,60],range:[1,6000],xp:[0,1000000]};
  const skillRanges={baseDamage:[0,10000],radius:[12,1200],delay:[.1,8]};
  const cooldownRange=[.1,300];
  const defaults={baseDamage:METEOR.baseDamage,radius:METEOR.radius,delay:METEOR.delay,cd:METEOR.cd.slice()};
  function check(ok){if(!ok)throw Error('รูปแบบโปรเจกต์หรือค่าอยู่นอกช่วงที่รองรับ')}
  function record(o){check(o&&typeof o==='object'&&!Array.isArray(o));return o}
  function number(n,[min,max]){check(Number.isFinite(n)&&n>=min&&n<=max);return n}
  function fields(o,ranges){
    const result={};
    for(const [k,v] of Object.entries(record(o))){
      check(Object.hasOwn(ranges,k));result[k]=number(v,ranges[k]);
    }
    return result;
  }
  function validate(data){
    record(data);check([1,2,3,4].includes(data.version));
    const seed=data.seed;
    check(seed===null||Number.isInteger(seed)&&seed>=0&&seed<=2147483647);
    const project={version:2,seed,kinds:{},spawns:{},meteor:{},tuning:ArenaCatalog.validate(data.tuning??{}),layout:{}};
    const chests=record(data.chests??{});
    project.chests={radius:number(chests.radius??0,[0,ArenaPopulation.maxRadius]),boxes:{}};
    for(const [id,radius] of Object.entries(record(chests.boxes??{}))){
      check(seed!==null&&/^(0|[1-9]\d{0,4})$/.test(id));
      project.chests.boxes[id]=number(radius,[0,ArenaPopulation.maxRadius]);
    }
    project.encounters={};let total=0;
    for(const [type,value] of Object.entries(record(data.encounters??{}))){
      check(/^[1-9]\d{0,2}$/.test(type)&&Number(type)<=ArenaPopulation.maxTypes);
      const t=record(value);
      check(ArenaPopulation.bases.includes(t.kind)&&typeof t.name==='string'&&
        t.name.trim().length>0&&t.name.length<=60&&!/[<>&"'\x00-\x1f]/.test(t.name));
      check(Number.isInteger(t.count)&&t.count>=1&&t.count<=ArenaPopulation.stride);
      total+=t.count;check(total<=ArenaPopulation.maxUnits);
      project.encounters[type]={kind:t.kind,name:t.name.trim(),count:t.count,stats:fields(t.stats??{},statRanges)};
    }
    if(total||project.chests.radius||Object.keys(project.chests.boxes).length)project.version=3;
    for(const [path,pos] of Object.entries(record(data.layout??{}))){
      check(seed!==null&&/^(npcs|boxes|items|spawns)\.(0|[1-9]\d{0,4})$/.test(path)&&Array.isArray(pos)&&pos.length===2);
      project.layout[path]=pos.map(v=>number(v,[0,WORLD]));
    }
    // objects added to or taken off this seed's map (World Editor → วางวัตถุ, game manager part 5): version 4, so a game that does
    // not know them turns the data down instead of building a different map
    const objects=record(data.objects??{}),adds=objects.add??[],removes=objects.remove??[];
    check(Array.isArray(adds)&&adds.length<=64&&Array.isArray(removes)&&removes.length<=512);
    if(adds.length||removes.length){
      project.objects={add:[],remove:[]};
      for(const a of adds){
        record(a);check(seed!==null&&['box','npc','spawn'].includes(a.k));
        const o={k:a.k,x:number(a.x,[0,WORLD]),y:number(a.y,[0,WORLD])};if(a.k==='box'&&a.vault)o.vault=1;project.objects.add.push(o);
      }
      for(const p of removes){check(seed!==null&&typeof p==='string'&&/^(npcs|boxes|items|spawns)\.(0|[1-9]\d{0,4})$/.test(p));if(!project.objects.remove.includes(p))project.objects.remove.push(p)}
      project.version=4;
    }
    for(const [kind,stats] of Object.entries(record(data.kinds))){
      check(Object.hasOwn(CREEPS,kind));project.kinds[kind]=fields(stats,statRanges);
    }
    for(const [id,entry] of Object.entries(record(data.spawns))){
      record(entry);check(typeof entry.kind==='string'&&seed!==null&&/^\d{1,8}$/.test(id)&&Object.hasOwn(CREEPS,entry.kind));
      const spawn={kind:entry.kind};
      if(entry.position!==undefined){
        check(Array.isArray(entry.position)&&entry.position.length===2);
        spawn.position=entry.position.map(v=>number(v,[0,WORLD]));
      }
      if(entry.stats)spawn.stats=fields(entry.stats,statRanges);
      project.spawns[id]=spawn;
    }
    const {cd,...skill}=record(data.meteor);
    project.meteor=fields(skill,skillRanges);
    if(cd!==undefined){
      check(Array.isArray(cd)&&cd.length===3);
      project.meteor.cd=cd.map(v=>number(v,cooldownRange));
    }
    return project;
  }
  const published=validate(ARENA_PUBLISHED_PROJECT);
  let current=published;
  // published versions this page has checked (v -> project); liveV is the one in use now (0 = the build's own); lastV the one
  // the latest match was set up with (0 also for the editor's own draft in Solo)
  const versions=new Map();let liveV=0,lastV=0;
  function addVersion(v,data){
    v=Number(v);check(Number.isInteger(v)&&v>=1);
    if(!versions.has(v)){versions.set(v,validate(data));if(versions.size>6)for(const k of versions.keys())if(k!==liveV&&k!==v){versions.delete(k);break}}
    return versions.get(v);
  }
  function setLive(v){v=Number(v)||0;check(!v||versions.has(v));liveV=v}
  const base=()=>liveV?versions.get(liveV):published;
  function read(){
    const raw=localStorage.getItem(key);
    return raw===null?base():validate(JSON.parse(raw));
  }
  function forMatch(){
    if(net.mode==='solo'){try{const raw=localStorage.getItem(key);if(raw!==null){const p=validate(JSON.parse(raw));lastV=0;return p}}catch{}}
    lastV=liveV;return base();
  }
  // the project a match names in its start: null when this page has not loaded that version
  function forVersion(v){v=Number(v)||0;return v?versions.get(v)||null:published}
  function activate(project){
    current=project;
    ArenaCatalog.activate(project.tuning);
    // the page's screens that show game data (c.js codexSkills) follow the data in use
    try{if(typeof window!=='undefined'&&window.dispatchEvent&&typeof Event==='function')window.dispatchEvent(new Event('arenadata'))}catch{}
    Object.assign(METEOR,defaults,project.meteor);
  }
  function instance(m){
    if(WD?.seed!==current.seed)return null;
    const spawn=current.spawns[m.id];
    return spawn?.kind===m.kind?spawn:null;
  }
  function definition(m){
    const base=CREEPS[m.kind],kind=current.kinds[m.kind],type=current.encounters?.[m.encounter],stats=instance(m)?.stats;
    if(type)return {...base,...kind,...type.stats,...stats,name:type.name};
    return kind||stats?Object.assign({},base,kind,stats):base;
  }
  function place(w,m,x,y){
    m.x=x;m.y=y;
    const camp=w.camps[m.camp];
    if(camp?.mem.length===1){camp.x=x;camp.y=y}
    if(w.fort?.queen===m.id){w.fort.home={x,y}}
  }
  function canPlace(m,x,y){
    return Number.isFinite(x)&&Number.isFinite(y)&&x>=0&&x<=WORLD&&y>=0&&y<=WORLD&&
      !blockedAt({x,y},CREEPS[m.kind].r)&&!inWater(x,y);
  }
  function placeSpawns(w){
    if(w.seed!==current.seed)return;
    for(const m of w.mobs){
      const pos=instance(m)?.position;
      if(pos&&canPlace(m,...pos))place(w,m,...pos);
    }
  }
  // Resolve every destination against the same untouched generated world. A chest's rock
  // collider and the house/cave used for visibility and interaction travel with it.
  function placeLayout(w,strict){
    if(w.seed!==current.seed||!current.layout||!Object.keys(current.layout).length)return;
    const moves=[],chests=[],oldChestRocks=new Set();
    const rockKey=ArenaPopulation.pointKey;
    function apply(){
      for(const [path,[x,y]] of Object.entries(current.layout)){
        const [group,index]=path.split('.'),obj=w[group][index];
        if(!obj)throw Error('วัตถุไม่ตรงกับแผนที่');
        const move={group,obj,x,y,r:group==='boxes'||group==='spawns'?26:group==='npcs'?18:8};
        if(group==='boxes'){
          move.rock=w.rocks.find(o=>o.prop&&o.r===26&&o.x===obj.x&&o.y===obj.y);
          if(!move.rock)throw Error('กล่องไม่ตรงกับแผนที่');
          oldChestRocks.add(rockKey(obj.x,obj.y));chests.push(move);
        }
        moves.push(move);
      }
      for(const m of moves){
        const {x,y,r}=m;
        const blocked=!ArenaPopulation.groundFree(x,y,r,oldChestRocks)||chests.some(c=>c!==m&&(x-c.x)**2+(y-c.y)**2<(r+c.r)**2);
        if(blocked)throw Error('จุดวางต้องอยู่บนพื้นที่เดินได้');
      }
      for(const {group,obj,x,y,rock} of moves)ArenaPopulation.moveObject(w,group,obj,x,y,rock);
      if(chests.length)buildCollide(w);
      w.authoredLayout=JSON.stringify(current.layout);
    }
    try{apply()}catch(error){if(strict)throw error;w.layoutIssue=error.message}
  }
  // the owner's own objects on this seed's map: removed ones stay in their list marked gone (no id moves), added ones go at the
  // end of theirs (arena-population.js). A spot that is not free stops the editor; a match keeps the map as generated (layoutIssue)
  function placeObjects(w,strict){
    const o=current.objects;if(w.seed!==current.seed||!o)return;
    // all or nothing, like the layout: if one spot is not free, every change is undone and the map stays as generated
    const lists=['boxes','rocks','npcs','spawns'],sizes=lists.map(k=>w[k].length),marked=[];
    const chests=o.remove.some(p=>p.startsWith('boxes.'))||o.add.some(a=>a.k==='box');
    try{
      for(const path of o.remove){const [group,index]=path.split('.'),obj=w[group][index];if(!obj)throw Error('วัตถุไม่ตรงกับแผนที่');marked.push(...ArenaPopulation.removeObject(w,group,obj))}
      if(chests)buildCollide(w);
      const placed=[];for(const a of o.add)placed.push(ArenaPopulation.addObject(w,a,placed));
      if(chests)buildCollide(w);
    }catch(error){
      lists.forEach((k,i)=>{w[k].length=sizes[i]});for(const obj of marked)delete obj.gone;
      if(chests)buildCollide(w);
      if(strict)throw error;w.layoutIssue=w.layoutIssue||error.message;
    }
  }
  return {storageKey:key,placeLayout,placeObjects,published,defaults,statRanges,skillRanges,cooldownRange,validate,read,forMatch,activate,definition,canPlace,place,placeSpawns,
    addVersion,setLive,base,forVersion,liveVersion:()=>liveV,lastVersion:()=>lastV,hasDraft:()=>{try{return localStorage.getItem(key)!==null}catch{return false}}};
})();
