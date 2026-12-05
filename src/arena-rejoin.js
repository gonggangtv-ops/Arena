// Back into the same match after a refresh, a closed tab or a connection that stayed down (Cloudflare rooms only).
// The client keeps a ticket for the match it is in (localStorage ar_rejoin: room code, its client id, server): the id
// is the secret, other players never see it. When the page comes back the game reconnects with that id and a hello
// carrying rj:1; the host (the server's own game for quick match, the creator's browser for a room made with a code)
// gives the hero back, which a bot played meanwhile, and sends the match start again with what changed in the world
// since it began (opened chests, items on the ground, felled trees, searched tombs, the drop phase).
// Not for a hero that is out, a match that ended, a player who was removed, or PeerJS (its ids are per connection).
(function () {
  // the ticket lasts as long as a match can (a player who comes back after the room closed is told so, not left guessing)
  const KEY = 'ar_rejoin', SEEN_MAX = 20 * 60e3, AGE_MAX = 40 * 60e3;
  // parts: other match state a rejoin brings back ({get() -> fields for the start's rj, set(rj)}: arena-supply.js, arena-bounty.js)
  const RJ = { keep: false, auto: [], parts: [] };
  RJ.get = () => {
    let t = null;
    try { t = JSON.parse(lsGet(KEY, 'null')) } catch (e) {}
    if (!t || t.v !== VER || typeof t.c !== 'string' || !/^[a-z0-9]{12}$/.test(t.i || '') || t.ns !== NET_PREFIX) return null;
    const now = Date.now();
    if (!(now - t.t < SEEN_MAX && now - t.t0 < AGE_MAX)) { RJ.clear(); return null }
    return t;
  };
  RJ.save = t => { try { lsSet(KEY, JSON.stringify(t)) } catch (e) {} };
  RJ.clear = () => { try { localStorage.removeItem(KEY) } catch (e) {} bar() };

  // ---------------------------------------------------------------- host ----------------------------------------------------------------
  // the seed of the world in play, for a start sent again later
  { const nb = hostNewGame; hostNewGame = function () { const s = nb.apply(this, arguments); net.rjSeed = s; return s } }
  // a player who drops out mid-match leaves their hero to a bot; remember whose it was (not for someone removed)
  { const hd = hostDrop; hostDrop = function (cid) {
      const u = state === 'play' && !gameOver && net.kicking !== cid ? units.find(q => q.hero && q.ctrl === cid) : null, nm = u && u.name;
      const r = hd.apply(this, arguments);
      if (u && !u.ctrl) { u.rjCid = cid; u.rjName = nm }
      return r } }
  // what changed in the world since the match began: the rest arrives with the next snapshot
  function rjState() {
    const tb = [], tm = [];
    if (WD && WD.trees) WD.trees.forEach((t, i) => { if (t.broken) tb.push(i) });
    if (WD && WD.tombs) for (const t of WD.tombs) if (t.done) tm.push(t.id);
    const out = { bx: boxes.filter(b => b.open).map(b => b.id), it: items.filter(i => !i.dead), tb, tm,
      dr: typeof DROP === 'undefined' || (DROP.st !== 'pick' && DROP.st !== 'fall') ? 1 : 0 };
    for (const p of RJ.parts) try { Object.assign(out, p.get()) } catch (e) {}
    return out;
  }
  function hostRejoin(cid, d) {
    const tr = net.tr;
    if (net.mode !== 'host' || !tr) return;
    const bye = w => { tr.send(cid, { t: 'rjx', w }); tr.kick(cid) };
    if (d.v !== VER) { tr.send(cid, { t: 'ver' }); tr.kick(cid); return }
    if (state !== 'play') { const h = Object.assign({}, d); delete h.rj; return hj(cid, h) }   // back in the lobby: an ordinary join
    if (gameOver) return bye('over');
    const u = units.find(q => q.hero && (q.ctrl === cid || q.rjCid === cid));
    if (!u) return bye('none');
    if (u.dead) return bye('dead');
    if (u.ctrl !== cid) {
      u.ctrl = cid; u.bot = false; if (u.rjName) u.name = u.rjName; u.rjCid = undefined; u.rjName = undefined;
      emit({ t: 'f', s: u.name + ' กลับเข้าเกม' });
    }
    // the reload can take a while on a slow phone: the usual loading grace before silence drops it again
    net.cl[cid] = { q: [], seq: 0, ea: 0, seen: performance.now() + 30000 };
    delete net.inputs[cid]; delete net.spec[cid];
    if (!net.lobby.some(p => p.ctrl === cid)) net.lobby.push({ ctrl: cid, name: u.name, look: u.look, team: 0 });
    tr.send(cid, { t: 'start', seed: net.rjSeed, ...(WD.lootSeed === undefined ? {} : { lootSeed: WD.lootSeed }), ...(net.pv ? { pv: net.pv } : {}), cfg: MC, you: u.id,
      heroes: units.filter(q => q.hero).map(q => [q.id, q.name, q.look, q.ctrl ? 1 : 0, q.team]), rj: rjState() });
  }
  RJ.state = rjState;
  const hj = hostJoin;
  hostJoin = function (cid, d) { if (d && d.rj) return hostRejoin(cid, d); return hj.apply(this, arguments) };
  { const ho = hostOnData; hostOnData = function (cid, d) { if (d && d.t === 'hello' && d.rj) return hostRejoin(cid, d); return ho.apply(this, arguments) } }

  // --------------------------------------------------------------- client ---------------------------------------------------------------
  const live = () => net.mode === 'client' && net.tr === CfT && CfT.role === 'c';
  let dropped = false;   // this try follows a connection that went down in the match (not the button or a refresh)
  function fin(why) {
    net.rj = false;
    leaveNet(); showMenu();
    if (why === 'net') { menuMsg('ยังกลับเข้าแมตช์ไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง'); bar(); return }
    RJ.clear();
    menuMsg(why === 'dead' ? 'ฮีโร่ของคุณถูกโค่นไปแล้ว แมตช์นั้นจบสำหรับคุณ' : why === 'over' ? 'แมตช์นั้นจบไปแล้ว'
      : dropped ? 'หลุดจากห้อง แมตช์นั้นปิดไปแล้ว' : 'กลับเข้าแมตช์ไม่ได้ ห้องนั้นปิดไปแล้ว');
  }
  function rejoin(drop) {
    dropped = drop === true;
    const t = RJ.get();
    if (!t) { bar(); return }
    if (CfT.hold(() => rejoin(drop))) return;
    if (!CfT.ok() || CfT.base !== t.b) { RJ.clear(); menuMsg('กลับเข้าแมตช์ไม่ได้ ต่อเซิร์ฟเวอร์ห้องเดิมไม่ได้'); return }
    leaveNet(); hide();
    net.qm = !!t.q; net.tr = CfT; net.mode = 'client'; net.code = t.c; net.jw = true; net.chat = []; net.rname = ''; net.rj = true;
    menuMsg('กำลังกลับเข้าแมตช์…', '#9fb6b8');
    const fail = setTimeout(() => { if (net.rj) fin('net') }, 20000);
    const h = clientHandlers(t.c, fail);
    h.error = () => { clearTimeout(fail); if (net.rj) fin(CfT.last === 4004 ? 'none' : 'net') };
    CfT.join(t.c, { t: 'hello', v: VER, name: t.n || myName(), look: chosenLook, qm: t.q ? 1 : 0, rj: 1 }, h, !!t.q, !!t.s, t.i);
  }
  RJ.go = rejoin;
  // the start: a ticket for this match (a rejoin's start also brings the world up to date)
  { const cs = clientStart2; clientStart2 = function (d) {
      const r = cs.apply(this, arguments);
      try {
        const rj = d && d.rj;
        if (rj) {
          for (const i of rj.bx || []) if (boxes[i]) boxes[i].open = true;
          if (Array.isArray(rj.it)) items = rj.it;
          for (const i of rj.tb || []) applyEvent({ t: 'tb', i: i | 0, a: 0 });
          for (const i of rj.tm || []) applyEvent({ t: 'tse', i: i | 0, u: -1, ok: 1 });
          if (rj.dr && typeof DROP !== 'undefined') { DROP.st = 'off'; DROP.fall = null }
          for (const p of RJ.parts) try { p.set(rj) } catch (e) {}
          announce = { txt: 'กลับเข้าแมตช์แล้ว', t: 3 };
        }
        net.rj = false;
        if (live()) { const now = Date.now(), o = RJ.get(); RJ.save({ c: net.code, i: CfT.cid, s: CfT.srv ? 1 : 0, q: net.qm ? 1 : 0, b: CfT.base, ns: NET_PREFIX, v: VER,
          n: myName(), t0: rj && o && o.c === net.code && o.i === CfT.cid ? o.t0 : now, t: now }) }
        else RJ.clear();
      } catch (e) { console.warn('rejoin', e) }
      return r } }
  // a match of this page's own (solo, or hosting) replaces any old ticket
  { const hs = hostStartMatch2; hostStartMatch2 = function () { if (net.mode !== 'client') RJ.clear(); return hs.apply(this, arguments) } }
  // out of the match: nothing to come back to
  { const ae = applyEvent; applyEvent = function (e) {
      if (e && (e.t === 'over' || e.t === 'end' && e.id === myId) && net.mode === 'client') RJ.clear();
      return ae.apply(this, arguments) } }
  // the server's answer to a rejoin it cannot do; and a host that turns the rejoin away as a new player
  { const cd = clientOnData; clientOnData = function (d) {
      if (d && d.t === 'rjx') { if (net.rj || live()) fin(d.w || 'none'); return }
      if (d && d.t === 'kick') RJ.clear();   // removed by the room's creator: nothing to come back to
      if (net.rj && d && (d.t === 'busy' || d.t === 'ver' || d.t === 'full' || d.t === 'kick' || d.t === 'pw')) { fin('none'); return }
      if (net.rj && d && d.t === 'lobby') { net.rj = false; RJ.clear() }
      return cd.apply(this, arguments) } }
  // the connection went for good in the middle of the match: try to come back in (a few times at most).
  // 4001 without a {t:'kick'} first is the host dropping a player who went quiet for 9 s: a phone that switched to another
  // app, a tab left in the background (its timers slow down and the inputs stop). That player comes back like any other.
  // 4000 is the room itself ending (over, empty, closed from the back office, its creator gone); 4005 another tab took over.
  { const ch = clientHandlers; clientHandlers = function (code, fail) {
      const h = ch.apply(this, arguments), close = h.close;
      h.close = function () {
        const t = RJ.get(), c = CfT.last, now = Date.now();
        const back = !(c >= 4000 && c < 5000) || c === 4001 || c === 4004;
        if (!net.rj && t && t.c === net.code && net.mode === 'client' && state === 'play' && !gameOver && back) {
          RJ.auto = RJ.auto.filter(x => now - x < 300000);
          if (RJ.auto.length < 3) { RJ.auto.push(now); clearTimeout(fail); netBack(); leaveNet(); showMenu(); rejoin(true); return }
        }
        if (c === 4000) RJ.clear();
        return close.apply(this, arguments) };
      return h } }
  // keep the ticket fresh while playing
  setInterval(() => { try { if (state === 'play' && !gameOver && live()) { const t = RJ.get(); if (t && t.c === net.code && t.i === CfT.cid) { t.t = Date.now(); RJ.save(t) } } } catch (e) {} }, 5000);

  // ----------------------------------------------------------------- menu ----------------------------------------------------------------
  let el = null;
  function hide() { if (el) el.style.display = 'none' }
  function bar() {
    if (typeof document === 'undefined' || !document.body) return;
    const t = (() => { try { return lsGet(KEY, '') ? RJ.get() : null } catch (e) { return null } })();
    if (!t || state !== 'menu' || net.rj) { hide(); return }
    if (!el) {
      el = document.createElement('div'); el.id = 'rejoinBar';
      el.style.cssText = 'display:none;align-items:center;gap:10px;flex-wrap:wrap;margin:0 0 12px;padding:10px 12px;border:1px solid #eed7a2;border-radius:6px;background:#1d2236e6;color:#e8eefa;font-size:14px;line-height:1.4';
      el.innerHTML = '<span style="flex:1 1 220px">⚔️ แมตช์ที่คุณเล่นค้างไว้ยังไม่จบ บอทกำลังเล่นแทนฮีโร่ของคุณ</span>'
        + '<button class="go small" id="rejoinGo" type="button">กลับเข้าแมตช์</button><button class="go ghost small" id="rejoinNo" type="button">ไม่กลับ</button>';
      const at = document.querySelector('#menu .moonfall-play-actions');
      if (at) at.before(el); else { const m = document.getElementById('menu'); if (!m) return; m.prepend(el) }
      el.querySelector('#rejoinGo').onclick = () => { if (typeof AU !== 'undefined') { AU.init(); AU.play('click') } rejoin(false) };
      el.querySelector('#rejoinNo').onclick = () => { if (typeof AU !== 'undefined') AU.play('click'); RJ.clear(); menuMsg('') };
    }
    el.style.display = 'flex';
  }
  { const sm = showMenu; showMenu = function () { const r = sm.apply(this, arguments); try { bar() } catch (e) {} return r } }
  // when the page opens: offer the match; straight back in after a refresh in the middle of it
  setTimeout(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined' || !window.MoonfallLoading) return;
    let n = 0;
    const wait = () => {
      if (++n > 900) return;
      if (!MoonfallLoading.isReady() || CfT.base === null) { setTimeout(wait, 200); return }
      const t = RJ.get();
      if (!t || state !== 'menu') { bar(); return }
      let reload = false;
      try { const e = performance.getEntriesByType('navigation')[0]; reload = !!e && e.type === 'reload' } catch (err) {}
      if (reload && Date.now() - t.t < 120000) rejoin(false); else bar();
    };
    wait();
  }, 0);
  if (typeof window !== 'undefined') window.ArenaRejoin = RJ;
})();
