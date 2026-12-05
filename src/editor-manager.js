// The game manager inside the World Editor (owner 2026-12-05: "ตัวจัดการเกม", "รวมเป็นหน้าเดียว"): publish the editor's data so
// every new match uses it, see what changes against the version players have now, switch back to any earlier version, and the
// back office as tabs (admin-dash.js, the same views as admin.html: overview, live rooms, online settings, stats). Server calls
// carry the admin password (the ADMIN_PASSWORD secret, as in admin.html); when the editor's own passphrase is the same,
// opening the editor signs in here too (editor-gate.html hands it over once).
function installEditorManager(api){
  const dialog=$('edManager'),status=$('edManagerStatus');
  const en=()=>ArenaLanguage.language==='en',tr=(th,eng)=>en()?eng:th;
  const base=()=>(typeof CfT!=='undefined'&&CfT.base)||location.origin;
  let key='',list=null,busy=false,tab='publish';
  try{key=sessionStorage.getItem('arAdmin')||''}catch{}
  function say(text,tone){status.textContent=text||'';status.dataset.tone=tone||''}
  async function call(path,body){
    const r=await fetch(base()+'/mp/admin/'+path,{method:body?'POST':'GET',cache:'no-store',
      headers:Object.assign({Authorization:'Bearer '+key},body?{'Content-Type':'application/json'}:{}),body:body?JSON.stringify(body):undefined});
    let j={};try{j=await r.json()}catch{}
    if(r.status===401){key='';try{sessionStorage.removeItem('arAdmin')}catch{};show();const e=Error(tr('ต้องเข้าสู่ระบบใหม่','Sign in again'));e.status=401;throw e}
    if(!r.ok){const e=Error(j.err||('HTTP '+r.status));e.status=r.status;throw e}
    return j;
  }
  // the back office tabs: they ask the server every 5 s only while one of them is on screen
  const DASH=new Set(['overview','rooms','online','stats']);
  const dash=installAdminDash({root:$('admDash'),prefix:'adm-',t:tr,call,
    rank:async()=>{const r=await fetch(base()+'/mp/rank',{cache:'no-store'});if(!r.ok)throw Error('HTTP '+r.status);return r.json()},
    stamp:(text,tone)=>{if(dialog.open&&DASH.has(tab))say(text,tone)},
    failed:e=>!key||e.status===429});
  async function login(pw,quiet){
    const r=await fetch(base()+'/mp/admin/login',{method:'POST',cache:'no-store',headers:{Authorization:'Bearer '+pw,'Content-Type':'application/json'},body:'{}'});
    if(!r.ok){if(!quiet){let j={};try{j=await r.json()}catch{}throw Error(j.err||tr('รหัสผ่านไม่ถูกต้อง','Wrong password'))}return false}
    key=pw;try{sessionStorage.setItem('arAdmin',pw)}catch{}
    return true;
  }
  // the editor's passphrase, once: the same as the admin password signs in without asking
  const handed=window.ArenaManagerKey;window.ArenaManagerKey=null;
  if(!key&&handed)login(handed,true).catch(()=>{}).finally(()=>{if(dialog.open)show()});

  // ---- what publishing would change: the draft against the version players have now ----
  // names and values as the data pages show them (hit points ×10 and so on)
  const fmt=(v,m=1)=>v===undefined||v===null?tr('ค่าเดิมของเกม','game default'):typeof v==='number'?String(+(v*m).toFixed(4)):String(v);
  function diff(a,b){
    const out=[],F=ArenaCatalog.fields;
    for(const k of new Set([...Object.keys(a.tuning||{}),...Object.keys(b.tuning||{})])){
      const f=F.get(k),av=a.tuning?.[k]??f?.initial,bv=b.tuning?.[k]??f?.initial,d=api.describe(k)||{name:k,mult:1},show=v=>d.format?d.format(v):fmt(v,d.mult);
      if(av!==bv)out.push([d.name,show(av),show(bv)]);
    }
    if((a.seed??null)!==(b.seed??null))out.push([tr('แผนที่ (seed)','Map (seed)'),a.seed??tr('สุ่มทุกแมตช์','random'),b.seed??tr('สุ่มทุกแมตช์','random')]);
    const parts=[['kinds',tr('ค่ามอนสเตอร์รายชนิด','Monster kinds')],['spawns',tr('มอนสเตอร์รายตัว','Single monsters')],['layout',tr('ตำแหน่งวัตถุบนแผนที่','Object positions')],
      ['encounters',tr('มอนสเตอร์ชนิดใหม่','New monsters')],['meteor','Meteor']];
    for(const [k,name] of parts){
      const A=a[k]||{},B=b[k]||{},n=[...new Set([...Object.keys(A),...Object.keys(B)])].filter(i=>JSON.stringify(A[i])!==JSON.stringify(B[i])).length;
      if(n)out.push([name,'',tr(n+' รายการ',n+' changed')]);
    }
    if(JSON.stringify(a.chests||{})!==JSON.stringify(b.chests||{}))out.push([tr('จุดสุ่มกล่องสมบัติ','Chest scatter'),'',tr('เปลี่ยน','changed')]);
    if(JSON.stringify(a.objects||null)!==JSON.stringify(b.objects||null)){const n=o=>[o?.add?.length||0,o?.remove?.length||0],[aa,ar]=n(a.objects),[ba,br]=n(b.objects);
      out.push([tr('วัตถุที่เพิ่ม/ลบบนแผนที่','Objects added / taken off the map'),tr(`เพิ่ม ${aa} · ลบ ${ar}`,`${aa} added · ${ar} off`),tr(`เพิ่ม ${ba} · ลบ ${br}`,`${ba} added · ${br} off`)])}
    return out;
  }
  const when=t=>new Date(t).toLocaleString(en()?'en-GB':'th-TH',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
  const size=n=>n<1024?n+' B':(n/1024).toFixed(1)+' KB';
  async function liveProject(v){
    if(!v)return ArenaProject.published;
    if(!ArenaProject.forVersion(v))await ArenaLive.load(v);
    return ArenaProject.forVersion(v)||ArenaProject.published;
  }

  async function show(){
    const signed=!!key,board=DASH.has(tab),page=board?'dash':tab;
    dialog.classList.toggle('ed-wide',signed&&board);
    dialog.querySelector('[data-mpage=login]').hidden=signed;
    for(const s of dialog.querySelectorAll('[data-mpage]:not([data-mpage=login])'))s.hidden=!signed||s.dataset.mpage!==page;
    for(const b of dialog.querySelectorAll('[data-mtab]'))b.setAttribute('aria-pressed',String(b.dataset.mtab===tab));
    $('edManagerWho').textContent=signed?tr('เชื่อมต่อเซิร์ฟเวอร์แล้ว','Signed in'):'';
    $('edManagerOut').hidden=!signed;
    if(!signed){dash.stop();$('edManagerPw').focus();return}
    if(board){dash.show(tab);if(dialog.open)dash.start();return}
    dash.stop();
    if(tab==='publish')await drawPublish();
  }
  async function drawPublish(){
    try{list=await call('project')}catch(e){say(e.message,'error');return}
    const cur=list.current|0,row=list.list.find(r=>r.v===cur);
    $('edLive').textContent=cur?tr(`ผู้เล่นใช้อยู่: เวอร์ชัน ${cur} · ${when(row?.at||0)}${row?.note?' · '+row.note:''}`,`Players have version ${cur} · ${when(row?.at||0)}${row?.note?' · '+row.note:''}`)
      :tr('ผู้เล่นใช้ค่าเริ่มต้นของเกม (ยังไม่เคยเผยแพร่)','Players have the game defaults (nothing published)');
    let changes=[];
    try{changes=diff(await liveProject(cur),ArenaProject.validate(api.draft()))}catch(e){say(e.message,'error')}
    const ul=$('edDiff');ul.replaceChildren();
    for(const [name,a,b] of changes){
      const li=document.createElement('li'),n=document.createElement('span'),v=document.createElement('b');
      n.textContent=name;v.textContent=a?a+' → '+b:b;li.append(n,v);ul.append(li);
    }
    $('edDiffNone').hidden=changes.length>0;$('edPublishGo').disabled=!changes.length||busy;
    const box=$('edVersions');box.replaceChildren();
    const rows=[...list.list,{v:0,at:0,note:tr('ค่าเริ่มต้นของเกม','Game defaults'),size:0}];
    for(const r of rows){
      const d=document.createElement('div');d.className='ed-version'+(r.v===cur?' ed-current':'');
      const t=document.createElement('div');
      const h=document.createElement('b');h.textContent=r.v?tr('เวอร์ชัน ','Version ')+r.v:tr('ค่าเริ่มต้นของเกม','Game defaults');
      const s=document.createElement('small');s.textContent=r.v?[when(r.at),r.note,size(r.size)].filter(Boolean).join(' · '):tr('ข้อมูลที่มากับตัวเกม ไม่มีการปรับ','The data the game ships with');
      t.append(h,s);d.append(t);
      if(r.v===cur){const c=document.createElement('span');c.className='ed-badge';c.textContent=tr('ผู้เล่นใช้อยู่','In use');d.append(c)}
      else{const u=document.createElement('button');u.type='button';u.textContent=tr('ใช้เวอร์ชันนี้','Use this');u.onclick=()=>useVersion(r.v);d.append(u)}
      if(r.v){const o=document.createElement('button');o.type='button';o.textContent=tr('เปิดมาแก้','Edit');o.onclick=()=>openVersion(r.v);d.append(o)}
      box.append(d);
    }
  }
  async function publish(){
    if(busy)return;
    let data;
    try{if(!api.valid())return;data=ArenaProject.validate(api.draft())}catch(e){say(e.message,'error');return}
    busy=true;$('edPublishGo').disabled=true;say(tr('กำลังเผยแพร่…','Publishing…'));
    try{
      const r=await call('project',{data,note:$('edPublishNote').value.trim()});
      await ArenaLive.published(r.v,data);
      api.published(JSON.stringify(data));
      $('edPublishNote').value='';
      say(tr(`เผยแพร่แล้ว · เวอร์ชัน ${r.v} · แมตช์ใหม่ทุกแมตช์ใช้ค่านี้`,`Published version ${r.v} · every new match uses it`),'ok');
      api.notice(tr(`เผยแพร่เวอร์ชัน ${r.v} แล้ว`,`Published version ${r.v}`),'clean');
    }catch(e){say(e.message,'error')}
    busy=false;await drawPublish();
  }
  async function useVersion(v){
    if(busy)return;
    const msg=v?tr(`ให้ผู้เล่นใช้เวอร์ชัน ${v} ตั้งแต่แมตช์ถัดไป?`,`Switch players to version ${v} from the next match?`):tr('กลับไปใช้ค่าเริ่มต้นของเกม ตั้งแต่แมตช์ถัดไป?','Go back to the game defaults from the next match?');
    if(!window.confirm(msg))return;
    busy=true;say(tr('กำลังเปลี่ยน…','Switching…'));
    try{await call('project/use',{v});await ArenaLive.use(v);say(v?tr(`ผู้เล่นใช้เวอร์ชัน ${v} แล้ว`,`Players now have version ${v}`):tr('กลับไปใช้ค่าเริ่มต้นของเกมแล้ว','Back to the game defaults'),'ok')}
    catch(e){say(e.message,'error')}
    busy=false;await drawPublish();
  }
  async function openVersion(v){
    if(api.changed()&&!window.confirm(tr('ทิ้งการแก้ไขที่ยังไม่บันทึก แล้วเปิดเวอร์ชันนี้มาแก้?','Discard unsaved edits and open this version?')))return;
    try{const p=await liveProject(v);if(!ArenaProject.forVersion(v))throw Error(tr('โหลดเวอร์ชันนี้ไม่ได้','Could not load this version'));api.load(JSON.parse(JSON.stringify(p)));dialog.close();api.notice(tr(`เปิดเวอร์ชัน ${v} มาแก้แล้ว`,`Editing version ${v}`),'dirty')}
    catch(e){say(e.message,'error')}
  }
  $('edManagerLogin').onsubmit=async e=>{
    e.preventDefault();const pw=$('edManagerPw').value;
    try{await login(pw);$('edManagerPw').value='';say('');show()}catch(err){say(err.message,'error')}
  };
  for(const b of dialog.querySelectorAll('[data-mtab]'))b.onclick=()=>{tab=b.dataset.mtab;say('');show()};
  $('edPublishGo').onclick=publish;
  $('edManagerClose').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>dash.stop());
  $('edManagerOut').onclick=()=>{key='';try{sessionStorage.removeItem('arAdmin')}catch{};dash.stop();say('');show()};
  return {
    open(page){tab=page||tab;say('');if(!dialog.open)dialog.showModal();show()},
    get signedIn(){return !!key},get tab(){return tab},call,dash
  };
}
