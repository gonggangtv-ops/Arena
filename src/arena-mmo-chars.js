// ===================== THE ONLINE WORLD'S CHARACTER WINDOW · หน้าเลือกตัวละคร (MMORPG phase 1, owner 2026-12-07) =====================
// The menu dialog's online part (arena-hunt.js dialog → mount), like MU's character select: the account's characters on the server
// (up to MMO.SLOTS), making a new one (a name and a class, arena-class.js), giving an old one that has no class its class, deleting one
// (tapped twice), and entering the world with the one picked. The copy this browser kept shows at once, the server's list when it comes.
// The hybrid class shows locked until one of the account's characters reaches CLS.HYB (the server checks again).
const ArenaChars=window.ArenaChars=(()=>{
  'use strict';
  const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e};
  const btn=(cls,text,fn)=>{const b=el('button',cls,text);b.type='button';b.onclick=e=>{e.preventDefault();fn(e)};return b};
  const noTr=(tag,cls,text)=>{const e=el(tag,cls,text);e.setAttribute('translate','no');return e};
  // a line that names a character: the words and the name apart, so a translation never touches the name
  const named=(e,before,nm,after)=>{e.replaceChildren(before,noTr('span','',nm),after||'');return e};
  let box=null,done=null,list=null,mode='',sel=-1,pick=null,sure=-1,touched=false,name='',msg='';
  const slots=()=>{const out=[];if(list)for(let i=0;i<MMO.SLOTS;i++)if(list.slots[i])out.push(Object.assign({slot:i},list.slots[i]));return out};
  const freeSlot=()=>{for(let i=0;i<MMO.SLOTS;i++)if(!list||!list.slots[i])return i;return -1};
  const top=()=>Math.max((list&&list.top)|0,...slots().map(s=>s.lvl|0),0);
  const K=c=>CLS.K[c];
  // the window opens: the last one played picked (none: straight to making one)
  function mount(b,onDone){box=b;done=onDone;list=null;mode='';sel=-1;pick=null;sure=-1;touched=false;name=myName();msg='';
    ArenaMMO.info(c=>{list=c;const S=slots();
      if(!touched||!S.some(s=>s.slot===sel)){if(S.length){let best=S[0];for(const s of S)if((s.saved||0)>(best.saved||0))best=s;sel=best.slot;mode='list'}else{sel=-1;mode='create'}}
      if(box&&box.isConnected)render()})}
  function go(opt){if(done)done();ArenaMMO.enter(opt)}
  function classGrid(){const g=el('div','mmo-classes');g.setAttribute('role','radiogroup');g.setAttribute('aria-label','อาชีพ');const T=top();
    for(const c of ArenaClass.KEYS){const D=K(c),locked=D.lock&&T<CLS.HYB,b=btn('mmo-cls'+(pick===c?' sel':'')+(locked?' locked':''),'',()=>{if(locked)return;touched=true;pick=c;render()});
      b.dataset.c=c;b.setAttribute('role','radio');b.setAttribute('aria-checked',pick===c?'true':'false');if(locked)b.setAttribute('aria-disabled','true');
      b.append(el('span','mmo-cls-ic',D.ic),el('b','mmo-cls-n',D.n),el('small','mmo-cls-w',locked?`🔒 ต้องมีตัวละคร Lv ${CLS.HYB}`:D.w.filter(k=>WEAPONS[k]).map(k=>WEAPONS[k].ic).join(' ')));
      g.append(b)}
    return g}
  function classInfo(c){const D=K(c),i=el('div','mmo-cls-info');
    const head=el('div','mmo-cls-head');head.append(el('b','',`${D.ic} ${D.n}`),el('span','mmo-cls-tip',D.tip));
    const w=el('div','mmo-cls-row');w.append(el('span','mmo-k','อาวุธที่ใช้ได้'),el('span','',D.w.filter(k=>WEAPONS[k]).map(k=>WEAPONS[k].ic+' '+WEAPONS[k].n).join(' · ')));
    const st=el('div','mmo-cls-row');st.append(el('span','mmo-k','ค่าเริ่มต้น'),el('span','',ArenaClass.STAT.map((S,k)=>`${S[0]} ${D.base[k]}`).join('  ')+`  · +${D.ppl} แต้มต่อเลเวล`));
    const bd=el('div','mmo-cls-row');bd.append(el('span','mmo-k','แนวทางแจกแต้ม'),el('span','',D.build));
    i.append(head,w,st,bd);return i}
  function render(){if(!box)return;const S=slots(),cur=S.find(s=>s.slot===sel),parts=[];
    if(mode==='list'){
      const head=el('div','mmo-chars-head');head.append(el('span','','ตัวละครของคุณ'),el('span','mmo-count',`${S.length}/${MMO.SLOTS}`));
      const ul=el('div','mmo-list');ul.setAttribute('role','listbox');ul.setAttribute('aria-label','ตัวละครของคุณ');
      for(const s of S){const D=s.cls&&K(s.cls),r=btn('mmo-char'+(s.slot===sel?' sel':''),'',()=>{touched=true;sel=s.slot;sure=-1;msg='';render()});
        r.dataset.slot=s.slot;r.setAttribute('role','option');r.setAttribute('aria-selected',s.slot===sel?'true':'false');
        r.append(el('span','mmo-ic',D?D.ic:'❔'),noTr('span','mmo-nm',s.name),
          el('span','mmo-meta',D?`${D.n} · Lv ${s.lvl} · บอส ${s.beatN|0}/${HUNT.BOSS.length}`:`Lv ${s.lvl} · ยังไม่ได้เลือกอาชีพ`));ul.append(r)}
      if(S.length<MMO.SLOTS)ul.append(btn('mmo-char mmo-new','＋ สร้างตัวละครใหม่',()=>{touched=true;mode='create';pick=null;sure=-1;msg='';name=myName();render()}));
      parts.push(head,ul);
      if(cur){const D=cur.cls&&K(cur.cls),enter=btn('go hunt-world','',()=>{
          if(D)go({slot:cur.slot});else{touched=true;mode='class';pick=null;msg='';render()}});enter.id='huntWorld';
        named(enter,D?'🌍 เข้าโลกด้วย ':'เลือกอาชีพให้ ',cur.name);
        const del=btn('go ghost small mmo-del'+(sure===cur.slot?' sure':''),'',()=>{
          if(sure!==cur.slot){sure=cur.slot;msg='ลบแล้วกู้คืนไม่ได้';render();return}
          sure=-1;msg='กำลังลบ…';render();ArenaMMO.del(cur.slot,ok=>{msg=ok?'':'ลบไม่สำเร็จ ลองอีกครั้ง';if(ok){touched=false;mount(box,done)}else render()})});
        del.id='mmoDel';if(sure===cur.slot)named(del,'แตะอีกครั้งเพื่อลบ ',cur.name,' ถาวร');else named(del,'🗑 ลบตัวละคร ',cur.name);parts.push(enter,del)}}
    else{
      const cls=mode==='class',head=el('div','mmo-chars-head');head.append(cls&&cur?named(el('span'),'เลือกอาชีพให้ ',cur.name):el('span','','สร้างตัวละครใหม่'));parts.push(head);
      if(cls&&cur)parts.push(el('p','mmo-note',`ตัวละครนี้มาจากก่อนมีอาชีพ · แต้มสเตตัสตามเลเวล ${ArenaClass.cap(pick||'knight',cur.lvl)} แต้มให้แจกเอง · อาวุธที่อาชีพใช้ไม่ได้เปลี่ยนเป็นของอาชีพระดับเดียวกัน`));
      if(!cls){const lab=el('label','mmo-name'),inp=el('input');inp.id='mmoName';inp.maxLength=12;inp.value=name;inp.autocomplete='off';inp.setAttribute('translate','no');
        inp.oninput=()=>{touched=true;name=inp.value};lab.append(el('span','','ชื่อตัวละคร'),inp);parts.push(lab)}
      parts.push(classGrid());
      if(pick)parts.push(classInfo(pick));else parts.push(el('p','mmo-note','เลือกอาชีพ · อาวุธที่ใช้ได้และค่าเริ่มต้นต่างกัน · เปลี่ยนอาชีพภายหลังไม่ได้'));
      const ok=btn('go hunt-world',pick?(cls?`🌍 เข้าโลกเป็น${K(pick).n}`:`🌍 สร้างตัวละครและเข้าโลก · ${K(pick).ic} ${K(pick).n}`):'เลือกอาชีพก่อน',()=>{
        if(!pick)return;if(cls&&cur){go({slot:cur.slot,cls:pick});return}
        const i=freeSlot();if(i<0){msg='ช่องตัวละครเต็มแล้ว ลบตัวเก่าก่อน';render();return}
        const n=cleanName(name).slice(0,12);if(!n){msg='ตั้งชื่อตัวละครก่อน';render();return}go({slot:i,cls:pick,name:n})});
      ok.id='huntWorld';ok.disabled=!pick;parts.push(ok);
      if(S.length)parts.push(btn('go ghost small mmo-back','‹ กลับไปรายชื่อตัวละคร',()=>{mode='list';msg='';render()}))}
    const m=el('p','hunt-warn mmo-warn',msg);m.setAttribute('aria-live','polite');parts.push(m);
    box.replaceChildren(...parts)}
  return{mount,render,get mode(){return mode},get sel(){return sel}};
})();
