// The back office views (owner 2026-11-30 "อยากได้ระบบจัดการหลังบ้าน"; 2026-12-05 "รวมเป็นหน้าเดียว": the World Editor's game
// manager shows them as tabs): players online, live rooms, announcements, the online settings, Cloudflare usage, weapon numbers
// and the leaderboard. One copy for admin.html (every part on one page, for phones) and the game manager (editor-manager.js).
// The page gives the element to fill, the prefix for element ids, how to reach the server with its admin password, the public
// leaderboard and the language. Parts are grouped (data-ad): overview, rooms, online, stats; show() picks which are visible.
function installAdminDash(o){
  const P=o.prefix||'',t=o.t||(th=>th),root=o.root,$=k=>document.getElementById(P+k);
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const nf=n=>Math.round(n).toLocaleString('en-US');
  root.innerHTML=`
<section class="kpis" data-ad="overview">
  <div class="kpi"><b id="${P}kOnline">0</b><span>${t('ผู้เล่นออนไลน์ตอนนี้','Players online now')}</span></div>
  <div class="kpi"><b id="${P}kRooms">0</b><span>${t('ห้องที่เปิดอยู่','Rooms open')}</span></div>
  <div class="kpi"><b id="${P}kMatches">0</b><span>${t('แมตช์วันนี้','Matches today')}</span></div>
  <div class="kpi"><b id="${P}kJoins">0</b><span>${t('เข้าห้องวันนี้ (ครั้ง)','Room joins today')}</span></div>
  <div class="kpi"><b id="${P}kPeak">0</b><span>${t('ออนไลน์พร้อมกันสูงสุดวันนี้','Peak online today')}</span></div>
  <div class="kpi"><b id="${P}kData">–</b><span>${t('ข้อมูลเกมที่แมตช์ใหม่ใช้','Game data new matches use')}</span></div>
</section>
<section class="card viz" data-ad="overview">
  <h2>${t('โควตา Cloudflare วันนี้','Cloudflare quota today')} <span class="names" id="${P}qInfo"></span></h2>
  <div class="meters"><div class="meter" id="${P}mReq"></div><div class="meter" id="${P}mGs"></div></div>
  <div class="note">${t('ตัวเลขเป็นค่าประมาณจากตัวนับของเซิร์ฟเวอร์เกมเอง (คำขอเข้า Durable Objects และข้อความ WebSocket ที่ผู้เล่นส่งมา คิด 20 ข้อความเป็น 1 คำขอ · เวลาทำงานนับเฉพาะแมตช์ที่เซิร์ฟเวอร์คำนวณ 128 MB ต่อวินาที) ไฟล์เกมไม่นับโควตา · ตัวเลขจริงดูที่ Cloudflare dashboard → Workers &amp; Pages → arena → Metrics · ถ้าคำขอเกิน 100,000 ต่อวัน ห้องใหม่จะกลับไปใช้ PeerJS จนรีเซ็ต · แผน Workers Paid ($5 ต่อเดือน) ได้ 1 ล้านคำขอต่อเดือน',
    'Estimates from the game server\'s own counters (Durable Objects requests, and WebSocket messages from players at 20 messages a request · run time counts only server-run matches, at 128 MB a second). Game files do not count. The real numbers are in the Cloudflare dashboard → Workers &amp; Pages → arena → Metrics. Past 100,000 requests a day, new rooms fall back to PeerJS until the reset. Workers Paid ($5 a month) gives 1 million requests a month.')}</div>
</section>
<section class="card viz" id="${P}hourly" data-ad="overview">
  <h2>${t('รายชั่วโมง · 48 ชั่วโมงล่าสุด (เวลาไทย)','Hourly · last 48 hours (Thai time)')} <button class="linkbtn" id="${P}hTableBtn" type="button">${t('ดูเป็นตาราง','Show as a table')}</button></h2>
  <h3>${t('ผู้เล่นออนไลน์พร้อมกันสูงสุดในแต่ละชั่วโมง','Peak players online in each hour')}</h3>
  <div id="${P}cOnline"></div>
  <h3>${t('คำขอ Durable Objects ต่อชั่วโมง (ประมาณ)','Durable Objects requests an hour (estimate)')}</h3>
  <div id="${P}cReq"></div>
  <div id="${P}hTable" class="htable" hidden><table><thead><tr><th>${t('ชั่วโมง','Hour')}</th><th>${t('ออนไลน์สูงสุด','Peak online')}</th><th>${t('เข้าห้อง','Joins')}</th><th>${t('แมตช์','Matches')}</th><th>${t('คำขอ (ประมาณ)','Requests (est.)')}</th><th>${t('GB-วินาที','GB-seconds')}</th></tr></thead><tbody id="${P}hRows"></tbody></table></div>
  <div class="tip" id="${P}tip"></div>
</section>
<section class="card" data-ad="rooms">
  <h2>${t('ห้องและผู้เล่นตอนนี้','Rooms and players now')}</h2>
  <div class="scroll"><table><thead><tr><th>${t('รหัส','Code')}</th><th>${t('แบบ','Kind')}</th><th>${t('สถานะ','State')}</th><th>${t('ผู้เล่น','Players')}</th><th>${t('ข้อมูลเกม','Game data')}</th><th>${t('เปิดมาแล้ว','Open for')}</th><th></th></tr></thead><tbody id="${P}rooms"></tbody></table></div>
  <div class="empty" id="${P}noRooms">${t('ยังไม่มีห้องเปิดอยู่','No rooms are open')}</div>
</section>
<section class="card" data-ad="rooms" id="${P}ctl" hidden>
  <h2>${t('สั่งการห้อง','Room controls')} <span class="names" id="${P}ctlRoom"></span> <button class="linkbtn" id="${P}ctlClose" type="button">${t('ปิด','Close')}</button></h2>
  <div class="row ctl-cmds">
    <button type="button" data-cmd="supply">📦 ${t('ทิ้งกล่องเสบียงตอนนี้','Drop a supply crate now')}</button>
    <button type="button" data-cmd="night">🌙 ${t('ให้ค่ำ','Make it night')}</button>
    <button type="button" data-cmd="day">☀️ ${t('ให้เช้า','Make it day')}</button>
    <button type="button" data-cmd="shrink">🌀 ${t('บีบวงตอนนี้','Close the storm now')}</button>
  </div>
  <label for="${P}ctlText">${t('ประกาศเฉพาะห้องนี้','A message for this room only')}</label>
  <div class="row ctl-say"><input id="${P}ctlText" type="text" maxlength="200"><button type="button" id="${P}ctlSay">${t('ส่ง','Send')}</button></div>
  <h3>${t('ผู้เล่นในห้อง','Players in the room')}</h3>
  <div class="scroll"><table><tbody id="${P}ctlPlayers"></tbody></table></div>
  <div class="msg" id="${P}ctlMsg" role="status"></div>
  <div class="note">${t('สั่งได้เฉพาะห้องจับคู่ด่วนที่เซิร์ฟเวอร์คำนวณ · เตะ = ออกจากแมตช์นี้และกลับเข้าห้องนี้ไม่ได้ · แบน = เตะ และบัญชีของผู้เล่นนั้นเข้าจับคู่ด่วนไม่ได้ 24 ชั่วโมง (บัญชีผูกกับเบราว์เซอร์ ล้างข้อมูลเบราว์เซอร์แล้วจะได้บัญชีใหม่)','Only quick-match rooms the server runs · Kick: out of this match, and this room does not take them back · Ban: a kick, and that player\'s account cannot join quick match for 24 hours (accounts live in the browser; clearing its data gives a new one)')}</div>
</section>
<section class="card" data-ad="rooms">
  <h2>${t('ผู้เล่นที่ถูกแบน','Banned players')}</h2>
  <div class="scroll"><table><thead><tr><th>${t('ชื่อ','Name')}</th><th>${t('แบนเมื่อ','Banned')}</th><th>${t('ถึง','Until')}</th><th></th></tr></thead><tbody id="${P}bans"></tbody></table></div>
  <div class="empty" id="${P}noBans">${t('ไม่มีผู้เล่นที่ถูกแบน','Nobody is banned')}</div>
</section>
<section class="card half" data-ad="rooms">
  <h2>${t('ประกาศถึงผู้เล่น','Announce to players')}</h2>
  <label for="${P}annText">${t('ข้อความขึ้นจอทุกคนที่อยู่ในห้องตอนนี้ (ไม่เกิน 200 ตัวอักษร)','A message on the screen of everyone in a room now (up to 200 characters)')}</label>
  <textarea id="${P}annText" maxlength="200" placeholder="${t('เช่น อีก 10 นาทีเซิร์ฟเวอร์จะปิดปรับปรุง','e.g. The server goes down for maintenance in 10 minutes')}"></textarea>
  <div class="row"><button class="primary" id="${P}annBtn" type="button">${t('ส่งประกาศ','Send')}</button></div>
  <div class="msg" id="${P}annMsg" role="status"></div>
</section>
<section class="card half" data-ad="online">
  <h2>${t('ตั้งค่าออนไลน์','Online settings')}</h2>
  <div class="switch"><input id="${P}sQm" type="checkbox"><label for="${P}sQm">${t('เปิดจับคู่ด่วน','Quick match on')}</label></div>
  <label for="${P}qmMsg">${t('ข้อความเมื่อปิดจับคู่ด่วน','Message while quick match is off')}</label>
  <input id="${P}qmMsg" type="text" maxlength="120" placeholder="${t('ปิดจับคู่ด่วนชั่วคราว','Quick match is off for now')}">
  <div class="switch"><input id="${P}sSrv" type="checkbox"><label for="${P}sSrv">${t('ให้ Cloudflare คำนวณแมตช์จับคู่ด่วน (ปิด = ผู้เล่นคนแรกเป็นโฮสต์)','Cloudflare runs quick-match games (off: the first player hosts)')}</label></div>
  <label for="${P}wait">${t('นับถอยหลังก่อนเริ่มจับคู่ด่วน (วินาที, 10–120)','Quick-match countdown (seconds, 10–120)')}</label>
  <input id="${P}wait" type="number" min="10" max="120" step="5">
  <label for="${P}motd">${t('ข้อความต้อนรับ ขึ้นที่เมนูเมื่อเปิดเกม (เว้นว่างเพื่อปิด)','Welcome message on the menu when the game opens (empty: none)')}</label>
  <input id="${P}motd" type="text" maxlength="200">
  <div class="row"><button class="primary" id="${P}saveBtn" type="button">${t('บันทึกการตั้งค่า','Save settings')}</button></div>
  <div class="msg" id="${P}saveMsg" role="status"></div>
</section>
<section class="card" data-ad="stats">
  <h2>${t('อันดับสัปดาห์นี้','This week\'s ranking')} <span class="names" id="${P}rankInfo"></span></h2>
  <div class="scroll"><table><thead><tr><th>#</th><th>${t('ชื่อ','Name')}</th><th>${t('คะแนน','Points')}</th><th>${t('ชนะ','Wins')}</th><th>${t('คิล','Kills')}</th><th>${t('แมตช์','Matches')}</th></tr></thead><tbody id="${P}ranks"></tbody></table></div>
  <div class="empty" id="${P}noRanks">${t('สัปดาห์นี้ยังไม่มีใครได้คะแนน','Nobody has points this week yet')}</div>
</section>
<section class="card viz" id="${P}wcard" data-ad="stats">
  <h2>${t('สถิติอาวุธ','Weapon numbers')} <span class="names" id="${P}wInfo"></span></h2>
  <div class="row filters">
    <select id="${P}wDays" aria-label="${t('ช่วงเวลา','Period')}"><option value="7">${t('7 วันล่าสุด','Last 7 days')}</option><option value="30">${t('30 วันล่าสุด','Last 30 days')}</option><option value="90">${t('90 วันล่าสุด','Last 90 days')}</option></select>
    <select id="${P}wWho" aria-label="${t('ใคร','Who')}"><option value="1">${t('ผู้เล่นจริง','Players')}</option><option value="0">${t('บอท','Bots')}</option><option value="all">${t('ทั้งหมด','Everyone')}</option></select>
  </div>
  <div class="scroll"><table class="wtable"><thead><tr><th>${t('อาวุธที่ถือตอนจบ','Weapon at the end')}</th><th>${t('จำนวน','Heroes')}</th><th>${t('ติด 5 อันดับแรก','Top 5')}</th><th>${t('ชนะ','Wins')}</th><th>${t('อันดับเฉลี่ย','Average place')}</th><th>${t('คิลต่อคน','Kills each')}</th><th>${t('คิลที่ทำด้วยอาวุธนี้','Kills with it')}</th><th>${t('เลเวลเฉลี่ย','Average level')}</th></tr></thead><tbody id="${P}wRows"></tbody></table></div>
  <div class="empty" id="${P}noW">${t('ยังไม่มีแมตช์ที่เซิร์ฟเวอร์คำนวณในช่วงนี้','No server-run matches in this period yet')}</div>
  <div class="note">${t('นับเฉพาะจับคู่ด่วนที่เซิร์ฟเวอร์ Cloudflare คำนวณ ทุกฮีโร่ในแมตช์นับกับอาวุธที่ถืออยู่ตอนตายหรือตอนจบ · เส้นเทาในแถบคือค่าที่ควรเป็นถ้าทุกอาวุธเท่ากัน (5 จากจำนวนฮีโร่ต่อแมตช์) · อาวุธที่สูงกว่าเส้นมากอาจแรงเกิน ต่ำกว่ามากอาจอ่อนเกิน · แถวสีจางมีข้อมูลน้อยกว่า 20 ครั้ง ยังเชื่อไม่ได้ · คิลที่ทำด้วยอาวุธนี้ นับตอนฆ่าฮีโร่ด้วยอาวุธในมือ',
    'Only quick matches the Cloudflare server ran. Every hero in a match counts for the weapon it held when it fell or at the end. The grey line in a bar is where every weapon would be if all were equal (5 of the heroes a match): far above it may be too strong, far below too weak. Faded rows have fewer than 20 heroes and cannot be trusted yet. Kills with it count hero kills made holding the weapon.')}</div>
</section>
<section class="card" data-ad="overview">
  <h2>${t('สถิติรายวัน (เวลาไทย)','Daily numbers (Thai time)')}</h2>
  <div class="scroll"><table><thead><tr><th>${t('วันที่','Day')}</th><th>${t('ห้องที่เปิด','Rooms')}</th><th>${t('แมตช์','Matches')}</th><th>${t('เข้าห้อง (ครั้ง)','Joins')}</th><th>${t('ออนไลน์พร้อมกันสูงสุด','Peak online')}</th></tr></thead><tbody id="${P}days"></tbody></table></div>
  <div class="empty" id="${P}noDays">${t('ยังไม่มีข้อมูล','No numbers yet')}</div>
</section>`;

  let last=null,timer=0,running=false,shown=null,usageK='',wData=null,wT=0,rankT=0,cfgDirty=false;
  const vis=g=>!shown||shown.has(g);
  const say=(k,text,ok)=>{const m=$(k);m.textContent=text;m.className='msg'+(ok===true?' ok':ok===false?' bad':'')};
  const ago=ms=>{const s=Math.max(0,Math.round(ms/1000));return s<60?s+t(' วิ',' s'):s<3600?Math.floor(s/60)+t(' นาที',' min'):Math.floor(s/3600)+t(' ชม. ',' h ')+Math.floor(s%3600/60)+t(' นาที',' min')};
  const kindOf=r=>r.kind==='srv'?`<span class="tag srv">${t('จับคู่ด่วน · เซิร์ฟเวอร์','Quick match · server')}</span>`:r.qm?`<span class="tag">${t('จับคู่ด่วน · ผู้เล่นโฮสต์','Quick match · player host')}</span>`
    :r.pub?`<span class="tag">${t('ห้องสาธารณะ','Public room')}</span>`:`<span class="tag">${t('ห้องส่วนตัว','Private room')}</span>`;
  const stOf=st=>st==='play'?`<span class="tag play">${t('กำลังเล่น','Playing')}</span>`:st==='over'?`<span class="tag over">${t('จบแมตช์','Match over')}</span>`:`<span class="tag">${t('รอในล็อบบี้','In the lobby')}</span>`;
  // the game data a server-run room plays (a room a player hosts uses whatever that player's game loaded)
  const dataOf=r=>r.kind!=='srv'?'<span class="dim">–</span>':esc(r.pv?t('เวอร์ชัน ','Version ')+r.pv:t('ค่าเริ่มต้น','Defaults'))
    +(r.perr?`<br><span class="tag bad" title="${esc(r.perr)}">${t('ข้อมูลที่เผยแพร่ใช้ไม่ได้','Published data refused')}</span>`:'');
  function render(s){
    last=s;const today=s.days[0]&&s.days[0].day===new Date(s.now+7*3600e3).toISOString().slice(0,10)?s.days[0]:{matches:0,joins:0,peak:0};
    $('kOnline').textContent=s.online;$('kRooms').textContent=s.rooms.length;$('kMatches').textContent=today.matches;$('kJoins').textContent=today.joins;$('kPeak').textContent=today.peak;
    $('kData').textContent=s.cfg&&s.cfg.pv?t('เวอร์ชัน ','Version ')+s.cfg.pv:t('ค่าเริ่มต้น','Defaults');
    $('rooms').innerHTML=s.rooms.map(r=>`<tr><td><b>${esc(r.c)}</b></td><td>${kindOf(r)}</td><td>${stOf(r.st)}</td><td><b>${r.n|0}</b>${t(' คน','')}<br><span class="names">${esc((r.names||[]).join(', '))}</span></td><td>${dataOf(r)}</td><td>${ago(s.now-r.since)}</td><td class="acts">${r.kind==='srv'?`<button type="button" data-ctl="${esc(r.c)}" data-ns="${esc(r.ns)}">${t('สั่งการ','Control')}</button> `:''}<button class="danger" type="button" data-ns="${esc(r.ns)}" data-c="${esc(r.c)}">${t('ปิดห้อง','Close room')}</button></td></tr>`).join('');
    $('noRooms').hidden=s.rooms.length>0;
    drawCtl();
    $('days').innerHTML=s.days.map(d=>`<tr><td>${esc(d.day)}</td><td>${d.rooms}</td><td>${d.matches}</td><td>${d.joins}</td><td>${d.peak}</td></tr>`).join('');
    $('noDays').hidden=s.days.length>0;
    renderUsage(s);
  }

  // ---- usage: quota meters and the hourly charts ----
  const thHour=h=>{const d=new Date(Date.parse(h+':00:00Z')+7*3600e3);return{hh:String(d.getUTCHours()).padStart(2,'0'),day:d.getUTCDate()+'/'+(d.getUTCMonth()+1)}};
  function meter(el,label,v,lim,unit,pace){
    const r=v/lim,cls=r>=.9?'crit':r>=.7?'warn':'',col=cls==='crit'?'var(--crit)':cls==='warn'?'var(--warn)':'var(--series-1)';
    el.innerHTML=`<div class="top"><b></b><span></span></div><div class="track" role="meter" aria-valuemin="0" aria-valuemax="${lim}" aria-valuenow="${Math.round(v)}"><div class="fill"></div></div><div class="st"></div>`;
    el.querySelector('b').textContent=nf(v);el.querySelector('.top span').textContent=`/ ${nf(lim)} ${unit} · ${label}`;
    el.querySelector('.track').setAttribute('aria-label',label);
    const f=el.querySelector('.fill');f.style.width=Math.min(100,r*100).toFixed(1)+'%';f.style.background=col;
    const st=el.querySelector('.st');st.className='st '+cls;
    st.textContent=(r>=1?t('⛔ เกินโควตาแล้ว · ','⛔ Over the quota · '):cls==='crit'?t('⛔ เกือบเต็มแล้ว · ','⛔ Almost full · '):cls==='warn'?t('⚠️ ใกล้เต็ม · ','⚠️ Getting full · '):'')
      +t('ใช้ไป ','Used ')+(r*100).toFixed(r<.1?1:0)+'%'+(pace?t(' · ถ้าใช้แบบนี้ทั้งวัน ≈ ',' · at this pace all day ≈ ')+`${nf(pace)} (${Math.round(pace/lim*100)}%)`:'');
  }
  // one series of hourly bars: 4px rounded tops on the baseline, 2px gaps, 3 recessive gridlines, a tooltip per bar
  function hourBars(box,hours,val,tipOf){
    const W=Math.max(320,box.clientWidth||640),H=150,L=36,B=22,T=8,n=hours.length,step=(W-L)/n,bw=Math.max(2,step-2);
    const mx=Math.max(1,...hours.map(val)),nice=(()=>{const p=Math.pow(10,Math.floor(Math.log10(mx))),m=mx/p;return(m<=1?1:m<=2?2:m<=5?5:10)*p})();
    const y=v=>T+(H-T-B)*(1-v/nice),ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox',`0 0 ${W} ${H}`);svg.setAttribute('role','img');
    const el=(tag,a,txt)=>{const e=document.createElementNS(ns,tag);for(const k in a)e.setAttribute(k,a[k]);if(txt!==undefined)e.textContent=txt;svg.appendChild(e);return e};
    for(const g of[0,.5,1]){const v=nice*g;el('line',{class:'gl',x1:L,x2:W,y1:y(v),y2:y(v)});el('text',{class:'ax',x:L-6,y:y(v)+4,'text-anchor':'end'},v>=1000?(v/1000)+'K':String(+v.toFixed(1)))}
    hours.forEach((h,i)=>{const v=val(h),x=L+i*step+1,top=y(v),bh=Math.max(0,y(0)-top),th=thHour(h.h);
      const hit=el('rect',{class:'hit',x:L+i*step,y:T,width:step,height:H-T-B,tabindex:0});
      if(bh>0){const r=Math.min(4,bh,bw/2);el('path',{class:'bar',d:`M${x},${y(0)}V${top+r}Q${x},${top} ${x+r},${top}H${x+bw-r}Q${x+bw},${top} ${x+bw},${top+r}V${y(0)}Z`})}
      else el('rect',{class:'bar',x,y:y(0),width:0,height:0});
      // hour labels every 6 hours (12 on a narrow screen), the date at midnight; the first bar's date only if no midnight is near
      const every=step*6>=46?6:12,room=Math.ceil(46/step),nearMid=hours.slice(1,room+1).some(q=>thHour(q.h).hh==='00');
      if(th.hh==='00'||i===0&&!nearMid)el('text',{class:'ax',x:x+bw/2,y:H-6,'text-anchor':i===0?'start':'middle'},th.day);
      else if(+th.hh%every===0&&!(i<room&&!nearMid))el('text',{class:'ax',x:x+bw/2,y:H-6,'text-anchor':'middle'},th.hh+':00');
      const show=()=>{const tip=$('tip'),[a,b]=tipOf(h,th);tip.replaceChildren();const s=document.createElement('b');s.textContent=a;tip.append(s,document.createTextNode(b));
        tip.style.display='block';const sec=$('hourly').getBoundingClientRect(),r=hit.getBoundingClientRect(),sv=svg.getBoundingClientRect(),sc=sv.height/H;
        tip.style.left=Math.min(sec.width-tip.offsetWidth-8,Math.max(8,r.left-sec.left+r.width/2-tip.offsetWidth/2))+'px';
        tip.style.top=Math.max(sv.top-sec.top-tip.offsetHeight-4,sv.top-sec.top+top*sc-tip.offsetHeight-8)+'px'};
      const hide=()=>{$('tip').style.display='none'};
      hit.addEventListener('pointerenter',show);hit.addEventListener('focus',show);hit.addEventListener('pointerleave',hide);hit.addEventListener('blur',hide)});
    box.replaceChildren(svg);
  }
  function renderUsage(s){
    if(!s||!s.hours||!s.quota||!vis('overview'))return;
    const q=s.quota;
    $('qInfo').textContent=t(`· แผนฟรี · เริ่มนับใหม่ 07:00 น. (อีก ${ago(q.reset-s.now)})`,`· free plan · resets at 07:00 Thai time (in ${ago(q.reset-s.now)})`);
    meter($('mReq'),t('คำขอ Durable Objects','Durable Objects requests'),q.req,q.lim.rq,t('คำขอ','requests'),q.pace&&q.pace.req);
    meter($('mGs'),t('เวลาทำงาน','Run time'),q.gs,q.lim.gs,t('GB-วินาที','GB-seconds'),q.pace&&q.pace.gs);
    const k=JSON.stringify(s.hours)+'|'+$('cOnline').clientWidth;if(k===usageK)return;usageK=k;
    const label=th=>`${th.day} ${th.hh}:00–${th.hh}:59`;
    hourBars($('cOnline'),s.hours,h=>h.on,(h,th)=>[t(`${h.on} คน`,`${h.on} online`),t(`${label(th)} · เข้าห้อง ${h.j} ครั้ง · แมตช์ ${h.m}`,`${label(th)} · ${h.j} joins · ${h.m} matches`)]);
    hourBars($('cReq'),s.hours,h=>h.req,(h,th)=>[t(`${nf(h.req)} คำขอ`,`${nf(h.req)} requests`),t(`${label(th)} · ข้อความ WebSocket ${nf(h.wm)} · ${h.gs} GB-วินาที`,`${label(th)} · ${nf(h.wm)} WebSocket messages · ${h.gs} GB-seconds`)]);
    $('hRows').innerHTML=s.hours.slice().reverse().map(h=>{const th=thHour(h.h);return`<tr><td>${esc(label(th))}</td><td>${h.on}</td><td>${h.j}</td><td>${h.m}</td><td>${nf(h.req)}</td><td>${h.gs}</td></tr>`}).join('');
  }

  // ---- weapons: how each weapon does in the server-run matches ----
  async function loadWeapons(force){if(!force&&Date.now()-wT<60000)return;wT=Date.now();
    try{wData=await o.call('weapons?days='+$('wDays').value);renderWeapons()}catch(e){$('wInfo').textContent=t('· โหลดไม่ได้: ','· could not load: ')+e.message}}
  function renderWeapons(){const d=wData;if(!d)return;const who=$('wWho').value,by=new Map();
    for(const r of d.rows){if(who!=='all'&&String(r.h)!==who)continue;const x=by.get(r.w)||{w:r.w,name:r.name||r.w,ic:r.ic||'',n:0,wins:0,top5:0,psum:0,kills:0,lsum:0,kw:0};
      for(const k of['n','wins','top5','psum','kills','lsum','kw'])x[k]+=r[k]|0;by.set(r.w,x)}
    const L=[...by.values()].filter(x=>x.n>0||x.kw>0),all=d.rows.reduce((a,r)=>a+(r.n|0),0),hpm=d.matches?all/d.matches:32,exp=hpm?Math.min(1,5/hpm):0;   // heroes a match: players and bots together
    $('wInfo').textContent=t(`· ${nf(d.matches)} แมตช์ · ตั้งแต่ ${d.since}`,`· ${nf(d.matches)} matches · since ${d.since}`);$('noW').hidden=L.length>0;
    const rate=x=>x.n?x.top5/x.n:0;L.sort((a,b)=>(b.n>=20)-(a.n>=20)||rate(b)-rate(a));
    const mx=Math.max(exp*1.6,...L.map(rate),.01),pct=v=>(v*100).toFixed(v<.1?1:0)+'%';
    const tb=$('wRows');tb.replaceChildren();
    for(const x of L){const tr=document.createElement('tr');if(x.n<20)tr.className='thin';
      const cell=(text,cls)=>{const td=document.createElement('td');if(cls)td.className=cls;td.textContent=text;tr.appendChild(td);return td};
      const c0=cell('');const ic=document.createElement('span');ic.className='ic';ic.textContent=x.ic;c0.append(ic,document.createTextNode(x.name+(x.n<20?t(' (ข้อมูลน้อย)',' (few)'):'')));
      cell(nf(x.n));
      const c2=cell('');const bar=document.createElement('div');bar.className='wbar';bar.innerHTML='<div class="tr"><div class="fl"></div><div class="ex"></div></div><span></span>';
      bar.querySelector('.fl').style.width=(rate(x)/mx*100).toFixed(1)+'%';bar.querySelector('.ex').style.left=(exp/mx*100).toFixed(1)+'%';bar.querySelector('span').textContent=x.n?pct(rate(x)):'–';
      bar.title=t(`ติด 5 อันดับแรก ${x.top5} จาก ${x.n} ครั้ง · ถ้าเท่ากันหมดควรได้ราว ${pct(exp)}`,`Top 5 in ${x.top5} of ${x.n} · about ${pct(exp)} if all were equal`);c2.appendChild(bar);
      cell(x.n?pct(x.wins/x.n):'–');cell(x.n?(x.psum/x.n).toFixed(1):'–');cell(x.n?(x.kills/x.n).toFixed(1):'–');cell(nf(x.kw));cell(x.n?(x.lsum/x.n).toFixed(1):'–');
      tb.appendChild(tr)}}
  $('wDays').onchange=()=>loadWeapons(true);$('wWho').onchange=renderWeapons;

  // ---- the leaderboard players see, every 30 s ----
  async function ranks(){
    if(Date.now()-rankT<30000)return;rankT=Date.now();
    try{const r=await o.rank();
      $('ranks').innerHTML=r.top.slice(0,10).map((x,i)=>`<tr><td>${i+1}</td><td>${esc(x.name)}</td><td><b>${x.pts}</b></td><td>${x.wins}</td><td>${x.kills}</td><td>${x.matches}</td></tr>`).join('');
      $('noRanks').hidden=r.top.length>0;$('rankInfo').textContent=t(`· สัปดาห์เริ่ม ${r.week} · บัญชีที่เคยเล่น ${r.players} บัญชี`,`· week of ${r.week} · ${r.players} accounts have played`)}
    catch(e){$('rankInfo').textContent=t('· โหลดอันดับไม่ได้','· could not load the ranking')}
  }

  // ---- settings: what the server has, unless the owner is typing ----
  function fillCfg(c){if(!c)return;$('sQm').checked=!!c.qm;$('sSrv').checked=!!c.srv;$('wait').value=c.wait;$('motd').value=c.motd||'';$('qmMsg').value=c.qmMsg||'';cfgDirty=false}
  for(const k of['sQm','sSrv','wait','motd','qmMsg'])for(const ev of['input','change'])$(k).addEventListener(ev,()=>{cfgDirty=true});
  $('saveBtn').onclick=async()=>{
    try{const r=await o.call('settings',{qm:$('sQm').checked,srv:$('sSrv').checked,wait:+$('wait').value||30,motd:$('motd').value,qmMsg:$('qmMsg').value});
      fillCfg(r.cfg);say('saveMsg',t('บันทึกแล้ว (มีผลกับห้องใหม่ภายใน 15 วินาที)','Saved (new rooms use it within 15 seconds)'),true)}
    catch(e){say('saveMsg',e.message,false)}};
  $('annBtn').onclick=async()=>{const text=$('annText').value.trim();if(!text)return say('annMsg',t('พิมพ์ข้อความก่อน','Type a message first'),false);
    try{const r=await o.call('announce',{text});say('annMsg',t('ส่งแล้ว ถึงผู้เล่น '+r.players+' คน','Sent to '+r.players+' players'),true);$('annText').value=''}catch(e){say('annMsg',e.message,false)}};
  $('rooms').onclick=async e=>{
    const k=e.target.closest('button[data-ctl]');if(k){ctl={ns:k.dataset.ns,c:k.dataset.ctl};say('ctlMsg','');$('ctlText').value='';drawCtl();$('ctl').scrollIntoView({block:'nearest'});return}
    const b=e.target.closest('button[data-c]');
    if(!b||!window.confirm(t('ปิดห้อง '+b.dataset.c+'? ผู้เล่นในห้องจะถูกส่งกลับเมนู','Close room '+b.dataset.c+'? Its players go back to the menu')))return;
    try{await o.call('close',{ns:b.dataset.ns,c:b.dataset.c});refresh(false)}catch(err){window.alert(err.message)}};
  $('hTableBtn').onclick=()=>{const tb=$('hTable'),on=tb.hidden;tb.hidden=!on;$('hTableBtn').textContent=on?t('ซ่อนตาราง','Hide the table'):t('ดูเป็นตาราง','Show as a table')};
  addEventListener('resize',()=>{if(last&&running){usageK='';renderUsage(last)}});

  // ---- live controls of one server-run room (game manager part 4) ----
  let ctl=null,banT=0;
  function drawCtl(){
    const card=$('ctl');card.hidden=!ctl;if(!ctl)return;
    const r=last&&last.rooms.find(q=>q.ns===ctl.ns&&q.c===ctl.c),on=!!(r&&r.kind==='srv');
    $('ctlRoom').textContent='· '+ctl.c+(r?' · '+(r.st==='play'?t('กำลังเล่น','playing'):r.st==='over'?t('จบแมตช์','match over'):t('รอในล็อบบี้','in the lobby')):' · '+t('ห้องนี้ปิดแล้ว','this room has closed'));
    for(const b of card.querySelectorAll('button[data-cmd],#'+P+'ctlSay'))b.disabled=!on;
    const tb=$('ctlPlayers');tb.replaceChildren();
    for(const [cid,name] of (r&&r.pl)||[]){const tr=document.createElement('tr'),n=document.createElement('td'),a=document.createElement('td');
      n.textContent=name;a.className='acts';
      for(const [cmd,label,cls] of [['kick',t('เตะ','Kick'),''],['ban',t('แบน 24 ชม.','Ban 24 h'),'danger']]){const b=document.createElement('button');b.type='button';
        b.textContent=label;if(cls)b.className=cls;b.dataset.kick=cmd;b.dataset.cid=cid;b.dataset.name=name;a.append(b,' ')}
      tr.append(n,a);tb.append(tr)}
    if(!tb.children.length){const tr=document.createElement('tr'),td=document.createElement('td');td.className='empty';td.textContent=t('ไม่มีผู้เล่นจริงเชื่อมต่ออยู่','No players connected');tr.append(td);tb.append(tr)}
  }
  async function command(body,okText){
    if(!ctl)return;say('ctlMsg',t('กำลังส่ง…','Sending…'));
    try{const r=await o.call('room',Object.assign({ns:ctl.ns,c:ctl.c},body));say('ctlMsg',r.msg||okText(r),true);refresh(false)}catch(e){say('ctlMsg',e.message,false)}
  }
  $('ctlClose').onclick=()=>{ctl=null;drawCtl()};
  for(const b of $('ctl').querySelectorAll('button[data-cmd]'))b.onclick=()=>command({cmd:b.dataset.cmd},()=>t('สั่งแล้ว','Done'));
  $('ctlSay').onclick=()=>{const text=$('ctlText').value.trim();if(!text)return say('ctlMsg',t('พิมพ์ข้อความก่อน','Type a message first'),false);
    command({cmd:'announce',text},r=>t('ส่งแล้ว ถึงผู้เล่น '+r.players+' คน','Sent to '+r.players+' players')).then(()=>{$('ctlText').value=''})};
  $('ctlPlayers').onclick=e=>{const b=e.target.closest('button[data-kick]');if(!b)return;const ban=b.dataset.kick==='ban',name=b.dataset.name;
    if(!window.confirm(ban?t('แบน '+name+' 24 ชั่วโมง? เขาจะออกจากแมตช์นี้และเข้าจับคู่ด่วนไม่ได้','Ban '+name+' for 24 hours? They leave this match and cannot join quick match'):t('เตะ '+name+' ออกจากแมตช์นี้?','Kick '+name+' out of this match?')))return;
    command({cmd:b.dataset.kick,cid:b.dataset.cid,hours:24},r=>ban?(r.banned?t(r.name+' ถูกแบน 24 ชั่วโมง',r.name+' is banned for 24 hours'):t(r.name+' ถูกเตะ (ไม่มีบัญชีให้แบน)',r.name+' was kicked (no account to ban)')):t(r.name+' ถูกเตะออกแล้ว',r.name+' was kicked')).then(()=>{banT=0;loadBans()})};
  // the bans in force, with a way to lift each
  const when=ms=>new Date(ms).toLocaleString(t('th-TH','en-GB'),{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
  async function loadBans(){if(Date.now()-banT<30000)return;banT=Date.now();
    try{const r=await o.call('bans'),tb=$('bans');tb.replaceChildren();
      for(const x of r.list){const tr=document.createElement('tr');for(const v of [x.name,when(x.at),when(x.until)]){const td=document.createElement('td');td.textContent=v;tr.append(td)}
        const td=document.createElement('td'),b=document.createElement('button');b.type='button';b.textContent=t('ยกเลิกแบน','Lift');b.dataset.acct=x.acct;b.dataset.name=x.name;td.append(b);tr.append(td);tb.append(tr)}
      $('noBans').hidden=r.list.length>0}catch(e){}}
  $('bans').onclick=async e=>{const b=e.target.closest('button[data-acct]');if(!b||!window.confirm(t('ยกเลิกแบน '+b.dataset.name+'?','Lift the ban on '+b.dataset.name+'?')))return;
    try{await o.call('unban',{acct:b.dataset.acct});banT=0;loadBans()}catch(err){window.alert(err.message)}};

  async function refresh(first){
    if(vis('stats')){ranks();loadWeapons(first)}
    if(vis('rooms'))loadBans();
    try{const s=await o.call('state');if(!running)return;render(s);if(first&&!cfgDirty)fillCfg(s.cfg);
      if(o.stamp)o.stamp(t('อัปเดต ','Updated ')+new Date().toLocaleTimeString(t('th-TH','en-GB')))}
    catch(e){if(o.failed&&o.failed(e))return stop();if(o.stamp)o.stamp(t('อัปเดตไม่ได้: ','Could not update: ')+e.message,'error')}
  }
  function start(){if(running)return;running=true;rankT=0;refresh(true);timer=setInterval(()=>refresh(false),5000)}
  function stop(){running=false;clearInterval(timer);timer=0}
  // the parts to show: one group (the game manager's tabs) or every part (null)
  function show(groups){
    shown=groups?new Set([].concat(groups)):null;
    for(const el of root.querySelectorAll('[data-ad]'))el.hidden=!vis(el.dataset.ad);
    if(last)requestAnimationFrame(()=>{usageK='';renderUsage(last)});
    if(running&&vis('stats')){ranks();loadWeapons(false)}
  }
  return {start,stop,show,refresh,get running(){return running}};
}
