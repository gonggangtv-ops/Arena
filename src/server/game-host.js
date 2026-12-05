// Appended by src/build.py inside the game's own scope in src/server/gen/arena-game.js (not a module of its own).
// The Cloudflare room becomes the quick-match host: it runs the same host code as the room creator's browser (hostJoin,
// hostOnData, hostDrop, the lobby countdown in c.js's heartbeat, hostStartMatch2, hostUpdate, broadcastSnaps) with no player
// of its own. ArenaRoom passes in a transport whose send/snap/kick reach the players' sockets.
R3.ok = false; view3D = false;                                   // nothing is drawn here
withLoading = fn => { try { fn() } catch (e) { console.error('match start', e && e.stack || e) } };
// each player's result is kept the moment they are out, so it still counts if they leave before the match ends
const done = new Map();
emit = (orig => function (ev) {
  if (ev && ev.t === 'end') { const u = units.find(x => x.id === ev.id); if (u && typeof u.ctrl === 'string' && u.ctrl !== 'host') done.set(u.ctrl, { cid: u.ctrl, name: u.name, place: ev.rank | 0, kills: ev.kills | 0, lvl: ev.lvl | 0 }) }
  return orig.apply(this, arguments);
})(emit);
// weapon numbers for the back office: each hero kill counted for the weapon the killer held at that moment
// ('h' 1 = a player's hero, 0 = a bot), the same killer b.js kill() credits
const wkills = new Map();
kill = (orig => function (t, src) {
  const live = t && t.hero && !t.dead;
  const r = orig.apply(this, arguments);
  try {
    if (live && t.dead && !(t.reviveT > 0)) {
      const by = src && src.hero && src !== t && isEnemy(src, t) ? src : (t.lastHit && gameT - t.lastHit.time < 8 && !t.lastHit.src.dead && t.lastHit.src.hero ? t.lastHit.src : null);
      if (by) { const k = (by.wk || 'none') + '|' + (isHuman(by) || by.rjCid ? 1 : 0); wkills.set(k, (wkills.get(k) || 0) + 1) }
    }
  } catch (e) {}
  return r;
})(kill);
const human = u => typeof u.ctrl === 'string' && u.ctrl !== 'host' || !!u.rjCid;
let projErr = '';
return {
  ver: VER,
  // a new quick-match lobby with nobody in it yet; the first join starts the usual 30 s countdown
  open(code, tr, opt = {}) {
    net.mode = 'host'; net.qm = true; net.srv = true; net.code = code; net.tr = tr; net.pub = false; net.pw = '';
    net.lobby = []; net.cl = {}; net.inputs = {}; net.spec = {}; net.chat = []; net.chatT = {}; net.starting = false; net.snapT = 0;
    done.clear(); wkills.clear();
    net.qmEnd = performance.now() + (opt.wait || QM_WAIT) * 1000; state = 'lobby'; gameOver = false;   // the back office sets the countdown
    // the game data published from the World Editor: checked here like any player's game would; the build's own if it fails
    projErr = '';
    const pj = opt.project;
    if (pj && pj.v) try { ArenaProject.addVersion(pj.v, typeof pj.data === 'string' ? JSON.parse(pj.data) : pj.data); ArenaProject.setLive(pj.v) }
      catch (e) { projErr = String(e && e.message || e); ArenaProject.setLive(0) }
  },
  // the version the match plays (0 = the build's own) and why a published one was turned down
  project() { return { v: ArenaProject.liveVersion(), err: projErr } },
  join(cid, hello) { hostJoin(cid, hello) },
  msg(cid, d) { hostOnData(cid, d) },
  knows(cid) { return !!net.cl[cid] },
  // a player whose hero is still in the match: worth keeping the room for when they leave (arena-rejoin.js brings them back)
  holds(cid) { return state === 'play' && !gameOver && units.some(u => u.hero && !u.dead && (u.ctrl === cid || u.rjCid === cid)) },
  // the players' places once the match is over: those out earlier, then whoever is still standing (the winners)
  results() {
    if (!gameOver) return null;
    const out = new Map(done);
    for (const u of units) if (u.hero && typeof u.ctrl === 'string' && u.ctrl !== 'host' && !out.has(u.ctrl))
      out.set(u.ctrl, { cid: u.ctrl, name: u.name, place: u.rank || 1, kills: u.kills | 0, lvl: u.lvl | 0 });
    const heroes = units.filter(u => u.hero), names = {};
    for (const u of heroes) if (!names[u.wk || 'none']) names[u.wk || 'none'] = u.wk && WEAPONS[u.wk] ? [WEAPONS[u.wk].n, WEAPONS[u.wk].ic] : ['มือเปล่า', '✊'];
    for (const k of wkills.keys()) { const w = k.split('|')[0]; if (!names[w]) names[w] = w !== 'none' && WEAPONS[w] ? [WEAPONS[w].n, WEAPONS[w].ic] : ['มือเปล่า', '✊'] }
    // every hero, with the weapon they ended the match holding (bots too: 'h' tells them apart)
    const weapons = { heroes: heroes.map(u => ({ w: u.wk || 'none', t: u.wk ? u.wt | 0 : -1, h: human(u) ? 1 : 0, p: u.rank || 1, k: u.kills | 0, l: u.lvl | 0 })),
      kills: [...wkills].map(([k, n]) => { const [w, h] = k.split('|'); return { w, h: +h, n } }), names };
    // the leaderboard points this match's game data sets (the server keeps them in range)
    const score = typeof RANK_POINTS !== 'undefined' ? { place: RANK_POINTS.place, win: RANK_POINTS.win, kill: RANK_POINTS.kill } : null;
    return { total: heroes.length, time: gameT | 0, players: [...out.values()], weapons, score };
  },
  names() { return net.lobby.map(p => p.name) },
  // the back office's live controls of this match (game manager part 4): a supply crate now, night or day now, the storm closing
  // now. Players get them the usual way (events, snapshots: DN_OFF rides along as dn); the reply says what happened
  command(cmd) {
    if (state !== 'play' || !WD || gameOver) return { err: 'ห้องนี้ไม่ได้อยู่ระหว่างแมตช์' };
    if (typeof DROP !== 'undefined' && ['pick', 'fall', 'wait'].includes(DROP.st)) return { err: 'ยังอยู่ช่วงกระโดดร่ม' };   // the host's drop ends in 'done'
    const C = DAY + NIGHT;
    if (cmd === 'supply') return typeof SUP !== 'undefined' && SUP.dropNow && SUP.dropNow() ? { ok: 1, msg: 'ทิ้งกล่องเสบียงแล้ว ลงในอีก ' + SUP.WARN + ' วินาที' } : { err: 'หาจุดลงกล่องในวงไม่ได้' };
    if (cmd === 'night') { if (isNight()) return { err: 'ตอนนี้เป็นกลางคืนอยู่แล้ว' }; DN_OFF = ((DAY - 15 - gameT) % C + C) % C; return { ok: 1, msg: 'จะค่ำในอีก 15 วินาที' } }
    if (cmd === 'day') { if (!isNight()) return { err: 'ตอนนี้เป็นกลางวันอยู่แล้ว' }; DN_OFF = ((C - 14 - gameT) % C + C) % C; return { ok: 1, msg: 'จะเช้าในอีก 14 วินาที' } }
    if (cmd === 'shrink') { if (zone.st !== 'wait') return { err: zone.st === 'done' ? 'วงหดสุดแล้ว' : 'วงกำลังหดอยู่แล้ว' }; zone.t = Math.min(zone.t, 3); return { ok: 1, msg: 'วงจะเริ่มหดในอีก 3 วินาที' } }
    return { err: 'ไม่รู้จักคำสั่งนี้' };
  },
  // what this match's map holds of the objects the World Editor adds or takes off, for the tests
  map() {
    if (!WD) return null;
    const pick = L => L.map((o, i) => ({ i, x: Math.round(o.x), y: Math.round(o.y), gone: o.gone ? 1 : 0, added: o.added ? 1 : 0, vault: o.vault | 0 }));
    return { seed: WD.seed, issue: WD.layoutIssue || '', boxes: pick(WD.boxes), npcs: pick(WD.npcs), spawns: pick(WD.spawns),
      items: WD.items.length, itemIds: WD.items.map(i => i.id), live: items.length, liveIds: items.map(i => i.id), openBoxes: boxes.filter(b => b.open).map(b => b.id),
      rocksGone: WD.rocks.filter(r => r.gone).length };
  },
  // the day/night clock's shift, for the tests
  clock() { return { night: isNight(), off: DN_OFF, zone: zone.st, zt: zone.t } },
  // the numbers this match runs with that the World Editor sets (match events, loot, bots), for the tests
  tuning() {
    return { sup: { AT: SUP.AT.slice(), WARN: SUP.WARN, ALIVE: SUP.ALIVE, SSR: SUP.SSR, GOLD: SUP.GOLD, TOME: SUP.TOME },
      bty: { MIN: BTY.MIN, G0: BTY.G0, GK: BTY.GK, XK: BTY.XK }, drop: { PICK: DROP.PICK, PICKN: DROP.PICKN, F: DROP.F },
      score: Object.assign({}, RANK_POINTS), odds: Object.assign({}, LOOT_ODDS), loot: JSON.parse(JSON.stringify(LOOT)),
      bots: Object.assign({}, BOTX, { err: undefined }), think: units.filter(u => u.hero && u.ai && !u.dead).map(u => u.ai.t),
      borrowed: typeof SKILL_SLOT_USE !== 'undefined' ? SKILL_SLOT_USE.casts : 0 };
  },
  // what a player coming back would get with the start (arena-rejoin.js), for the tests
  catchup() { return typeof ArenaRejoin !== 'undefined' && ArenaRejoin.state ? ArenaRejoin.state() : null },
  leave(cid) { if (net.cl[cid]) hostDrop(cid) },
  // one step of d.js's frame loop for a host: simulate, age the effects, send snapshots 15 times a second
  tick(dt) {
    if (state !== 'play' || !WD) return;
    hostUpdate(dt); fxUpdate(dt);
    if (Object.keys(net.cl).length) { net.snapT -= dt; if (net.snapT <= 0) { net.snapT = 1 / 15; broadcastSnaps() } }
  },
  stats() { return { state, over: !!gameOver, humans: net.lobby.length, clients: Object.keys(net.cl).length, units: units.length, world: !!WD,
    drop: typeof DROP !== 'undefined' ? DROP.st : '', alive: units.filter(u => u.hero && !u.dead).length } },
  get state() { return state }, get over() { return !!gameOver }, get humans() { return net.lobby.length },
  card() { return { qm: 1, srv: 1, v: VER, n: net.lobby.length, max: MAX_HUMANS, st: roomSt() } }
};
