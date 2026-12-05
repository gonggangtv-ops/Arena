// Leaderboard: a menu tool opens the weekly and all-time rankings from the Cloudflare server (ArenaStats), with the
// player's own numbers and recent matches. Points come only from quick matches the server ran, for the guest account
// this browser keeps (CfT.acct). The end screen gets a line for the points a finished match gave (netPoints in c.js).
// leaderboard points for one server-run match (World Editor → ข้อมูลเกม → เหตุการณ์ในแมตช์): first place gets `place`, last 0, in
// even steps · `win` more for the winner · `kill` a hero kill. game-host.js hands them to the server with the results.
const RANK_POINTS = { place: 100, win: 50, kill: 10 };
(function () {
  if (typeof document === 'undefined') return;
  const RANK_ICON = 'M8 21h8m-4-4v4m-5-17h10v4a5 5 0 0 1-10 0V4Zm0 2H4a3 3 0 0 0 3 4m10-4h3a3 3 0 0 1-3 4';
  let tab = 'week', data = null, busy = false;
  const ago = t => { const s = Math.max(0, (Date.now() - t) / 1000 | 0); return s < 3600 ? Math.max(1, s / 60 | 0) + ' นาทีที่แล้ว' : s < 86400 ? (s / 3600 | 0) + ' ชม. ที่แล้ว' : (s / 86400 | 0) + ' วันที่แล้ว' };
  const num = n => (n | 0).toLocaleString('en-US');
  // how points work, with the numbers the game data in use gives (World Editor), in the page's language
  const pointsNote = () => { const P = RANK_POINTS; return window.ArenaLanguage && ArenaLanguage.language === 'en'
    ? `Points per match: placement (1st gets ${P.place}, down to 0 for last) + ${P.win} for a win + ${P.kill} per kill · Only quick matches run by the Cloudflare server count · The weekly table resets every Monday · Your account lives in this browser or app; clearing browser data starts a new one`
    : `คะแนนต่อแมตช์: อันดับ (ที่ 1 ได้ ${P.place} ลดลงจนอันดับสุดท้ายได้ 0) + ชนะ ${P.win} + คิลละ ${P.kill} · นับเฉพาะจับคู่ด่วนที่เซิร์ฟเวอร์ Cloudflare คำนวณ · ตารางสัปดาห์เริ่มใหม่ทุกวันจันทร์ · บัญชีผูกกับเบราว์เซอร์หรือแอปเครื่องนี้ ล้างข้อมูลเบราว์เซอร์แล้วจะเริ่มใหม่` };

  function style() {
    const st = document.createElement('style');
    st.textContent = `#rank{background:radial-gradient(ellipse at top,#263650bb,#080e1bf5 78%);gap:10px;justify-content:flex-start;padding-top:max(24px,env(safe-area-inset-top));overflow-y:auto;touch-action:pan-y}
#rank .rwrap{max-width:1060px;gap:16px}#rank .rcol{border:1px solid #3e4d66;border-radius:6px;padding:16px;background:#101a2deb;flex:1 1 380px;text-align:left}
#rank .rk-tabs{display:flex;gap:8px;margin-bottom:10px}#rank .rk-tabs .go{flex:1}#rank .rk-tabs .go[aria-pressed=true]{background:#eed7a2;color:#14110a;border-color:#eed7a2}
#rank .rk-row{display:flex;align-items:center;gap:10px;padding:8px 10px;border:1px solid #2a3550;border-radius:5px;background:#0c1525}
#rank .rk-row.you{border-color:#eed7a2;background:#1d2236}#rank .rk-pos{min-width:38px;font:600 15px ui-monospace,monospace;color:#eed7a2}
#rank .rk-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}#rank .rk-pts{font:600 15px ui-monospace,monospace;color:#eed7a2;white-space:nowrap}
#rank .rk-sub{font-size:12px;color:#9fb0c8;white-space:nowrap}#rank .rk-me b{color:#eed7a2;font-size:22px}#rank .rk-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:8px 0 14px}
#rank .rk-grid div{background:#0c1525;border:1px solid #2a3550;border-radius:5px;padding:8px;text-align:center;font-size:12px;color:#9fb0c8}#rank .rk-grid b{display:block;font-size:20px;color:#e8eefa}
#rank .rk-note{font-size:12px;color:#8fa0b8;line-height:1.6;margin-top:12px}#rank .rlist{max-height:max(160px,calc(100vh - 250px))}
#endRank{color:#eed7a2;font-weight:600;min-height:1.4em;margin:4px 0 8px}`;
    document.head.appendChild(st);
  }

  function build() {
    const ov = document.createElement('div');
    ov.id = 'rank'; ov.className = 'ov hidden';
    ov.innerHTML = `<div class="rtop"><button class="go ghost small" id="rankBack">← เมนู</button><div class="rtitle">🏆 อันดับผู้เล่น</div><span class="rsp"></span></div>
<div class="msg" id="rankMsg" style="margin:0;min-height:0"></div>
<div class="rwrap">
  <section class="rcol"><div class="rk-tabs"><button class="go ghost small" data-tab="week">สัปดาห์นี้</button><button class="go ghost small" data-tab="all">ตลอดกาล</button></div>
    <div class="rlist" id="rankList"></div></section>
  <section class="rcol" id="rankMe"></section>
</div>`;
    document.body.appendChild(ov);
    if (typeof OV !== 'undefined' && !OV.includes('rank')) OV.push('rank');
    ov.querySelector('#rankBack').onclick = () => { if (typeof AU !== 'undefined') AU.play('click'); showMenu() };
    for (const b of ov.querySelectorAll('[data-tab]')) b.onclick = () => { tab = b.dataset.tab; render() };
    const end = document.getElementById('endStats');
    if (end && !document.getElementById('endRank')) { const r = document.createElement('div'); r.id = 'endRank'; end.after(r) }
  }

  function button() {
    const tools = document.querySelector('.arena-menu-utilities');
    const b = document.createElement('button');
    b.id = 'rankBtn'; b.type = 'button';
    if (tools) {
      b.className = 'arena-menu-tool';
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      for (const [k, v] of [['viewBox', '0 0 24 24'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '1.35'], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round'], ['aria-hidden', 'true']]) svg.setAttribute(k, v);
      const path = document.createElementNS(svg.namespaceURI, 'path'); path.setAttribute('d', RANK_ICON); svg.appendChild(path);
      const label = document.createElement('span'); label.textContent = 'อันดับ';
      b.append(svg, label);
      tools.prepend(b);
    } else {
      b.className = 'go ghost small'; b.textContent = '🏆 อันดับ';
      const rooms = document.getElementById('roomsBtn'); if (rooms) rooms.after(b); else return;
    }
    b.onclick = open;
  }

  function open() {
    if (typeof AU !== 'undefined') { AU.init(); AU.play('click') }
    if (typeof menuMsg === 'function') menuMsg('');
    showOnly('rank');
    load();
  }

  function load() {
    const msg = document.getElementById('rankMsg');
    if (typeof CfT === 'undefined' || CfT.base === null) { msg.textContent = 'กำลังเชื่อมต่อเซิร์ฟเวอร์…'; setTimeout(() => { if (state === 'menu' && !document.getElementById('rank').classList.contains('hidden')) load() }, 1000); return }
    if (!CfT.base) { msg.textContent = 'ต้องต่อเซิร์ฟเวอร์ Cloudflare ได้จึงจะดูอันดับได้'; data = null; render(); return }
    if (busy) return;
    busy = true; msg.textContent = data ? '' : 'กำลังโหลดอันดับ…';
    let ac = null; try { ac = new AbortController() } catch (e) {}
    const to = setTimeout(() => { try { ac && ac.abort() } catch (e) {} }, 10000);
    fetch(CfT.base + '/mp/rank', { cache: 'no-store', headers: { Authorization: 'Bearer ' + CfT.acct() }, signal: ac ? ac.signal : undefined })
      .then(r => r.ok ? r.json() : null).then(j => { if (!j) throw 0; data = j; msg.textContent = ''; render() })
      .catch(() => { msg.textContent = 'โหลดอันดับไม่สำเร็จ ลองอีกครั้ง' })
      .finally(() => { clearTimeout(to); busy = false });
  }

  function render() {
    for (const b of document.querySelectorAll('#rank [data-tab]')) b.setAttribute('aria-pressed', String(b.dataset.tab === tab));
    const list = document.getElementById('rankList'), meBox = document.getElementById('rankMe');
    const rows = data ? (tab === 'week' ? data.top : data.all) : [];
    list.innerHTML = rows.length ? rows.map((r, i) => `<div class="rk-row${r.you ? ' you' : ''}"><span class="rk-pos">#${i + 1}</span><span class="rk-name">${escapeHtml(r.name || '?')}${r.you ? ' (คุณ)' : ''}</span>
      <span class="rk-sub">ชนะ ${num(r.wins)} · คิล ${num(r.kills)} · ${num(r.matches)} แมตช์</span><span class="rk-pts">${num(r.pts)}</span></div>`).join('')
      : `<div class="sub" style="padding:12px">${data ? (tab === 'week' ? 'สัปดาห์นี้ยังไม่มีใครได้คะแนน' : 'ยังไม่มีใครได้คะแนน') : ''}</div>`;
    const me = data && data.me, w = me ? me.week : null;
    meBox.innerHTML = `<div class="fh">👤 ของฉัน</div>` + (me ? `<div class="rk-me">${escapeHtml(me.name || '?')} · สัปดาห์นี้ <b>${w.matches ? '#' + me.weekRank : '–'}</b> · ตลอดกาล <b>${me.matches ? '#' + me.allRank : '–'}</b></div>
      <div class="rk-grid"><div><b>${num(w.pts)}</b>คะแนนสัปดาห์นี้</div><div><b>${num(me.pts)}</b>คะแนนรวม</div><div><b>${me.best ? '#' + me.best : '–'}</b>อันดับดีที่สุด</div>
      <div><b>${num(me.matches)}</b>แมตช์</div><div><b>${num(me.wins)}</b>ชนะ</div><div><b>${num(me.kills)}</b>คิล</div></div>
      <div class="fh">แมตช์ล่าสุด</div><div class="rlist" style="max-height:260px">${(data.recent || []).map(h => `<div class="rk-row"><span class="rk-pos">#${h.place}</span>
      <span class="rk-name rk-sub">จาก ${h.total} · คิล ${h.kills} · เลเวล ${h.lvl} · ${ago(h.at)}</span><span class="rk-pts">+${num(h.pts)}</span></div>`).join('') || '<div class="sub">ยังไม่มีแมตช์</div>'}</div>`
      : `<div class="sub" style="padding:8px 0">ยังไม่มีแมตช์ของคุณ เล่นจับคู่ด่วนจบ 1 แมตช์ ชื่อของคุณจะขึ้นที่นี่</div>`)
      + `<div class="rk-note" translate="no">${pointsNote()}</div>`;
  }

  // the menu's tool row is made by installArenaMenuUX once the game has loaded; wait for it (a plain button if it never comes)
  let tries = 0;
  const place = () => { if (document.getElementById('rankBtn')) return; if (document.querySelector('.arena-menu-utilities') || ++tries > 100) { try { button() } catch (e) { console.warn('ranks', e) } } else setTimeout(place, 200) };
  setTimeout(() => { try { style(); build() } catch (e) { console.warn('ranks', e) } place() }, 0);
})();
