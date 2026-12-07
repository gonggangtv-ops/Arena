// Appended by src/build.py inside the game's own scope in src/server/gen/arena-game.js (not a module of its own).
// The Cloudflare room becomes the quick-match host (or a channel of the online world, openWorld): it runs the same host code as the room creator's browser (hostJoin,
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
let projErr = '', world = null;   // world: a channel of the online world (arena-mmo.js), {cap}
function useProject(pj) {
  // the game data published from the World Editor: checked here like any player's game would; the build's own if it fails
  projErr = '';
  if (pj && pj.v) try { ArenaProject.addVersion(pj.v, typeof pj.data === 'string' ? JSON.parse(pj.data) : pj.data); ArenaProject.setLive(pj.v) }
    catch (e) { projErr = String(e && e.message || e); ArenaProject.setLive(0) }
}
return {
  ver: VER,
  // a new quick-match lobby with nobody in it yet; the first join starts the usual 30 s countdown
  open(code, tr, opt = {}) {
    net.mode = 'host'; net.qm = true; net.srv = true; net.code = code; net.tr = tr; net.pub = false; net.pw = '';
    net.lobby = []; net.cl = {}; net.inputs = {}; net.spec = {}; net.chat = []; net.chatT = {}; net.starting = false; net.snapT = 0;
    done.clear(); wkills.clear();
    net.qmEnd = performance.now() + (opt.wait || QM_WAIT) * 1000; state = 'lobby'; gameOver = false;   // the back office sets the countdown
    world = null;
    useProject(opt.project);
  },
  // a channel of the online world (MMORPG): the world plays from now on with nobody in it; players come and go (join, leave)
  openWorld(code, tr, opt = {}) {
    net.mode = 'host'; net.qm = false; net.srv = true; net.code = code; net.tr = tr; net.pub = false; net.pw = '';
    net.lobby = []; net.cl = {}; net.inputs = {}; net.spec = {}; net.chat = []; net.chatT = {}; net.starting = false; net.snapT = 0;
    done.clear(); wkills.clear(); gameOver = false;
    world = { cap: opt.cap || 40 };
    useProject(opt.project);
    ArenaMMO.open(world.cap);
    world.cap = ArenaMMO.cap;   // the World Editor's MMO.CAP may make a channel smaller, never bigger
  },
  // every hero in the world sent back as it stands (the room keeps them on their accounts) before the channel closes
  saveAll() { if (world && state === 'play') ArenaHunt.save() },
  // the version the match plays (0 = the build's own) and why a published one was turned down
  project() { return { v: ArenaProject.liveVersion(), err: projErr } },
  // ch: in the online world, the player's character as their account keeps it (null: a new one)
  // ex: what the room knows of the player's account (top: its highest level, for the online world's hybrid class)
  join(cid, hello, ch, ex) { if (world) ArenaMMO.join(cid, hello, ch, ex); else hostJoin(cid, hello) },
  msg(cid, d) { hostOnData(cid, d) },
  knows(cid) { return !!net.cl[cid] },
  // a player whose hero is still in the match: worth keeping the room for when they leave (arena-rejoin.js brings them back)
  holds(cid) { return !world && state === 'play' && !gameOver && units.some(u => u.hero && !u.dead && (u.ctrl === cid || u.rjCid === cid)) },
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
  // the online world as it stands, for the tests: its heroes, and each camp's monsters against the strength of their land
  mmo() {
    if (!world || !WD) return null;
    const t = WD.villages.find(v => v.main) || WD.villages[0];
    const heroes = units.filter(u => u.hero).map(u => ({ name: u.name, lvl: u.lvl, wt: u.wt, gold: u.gold | 0, village: ArenaHunt.nearVillage(u),
      town: Math.round(Math.hypot(u.x - t.x, u.y - t.y)), id: u.id, ctrl: u.ctrl, cls: u.cls || null, st: u.st ? u.st.slice() : null, free: ArenaClass.free(u),
      wk: u.wk, wk2: u.wk2 || null, hp: u.maxHp, mp: u.maxMp, dmg: +u.atkDmg.toFixed(1), armor: +u.armorV.toFixed(2), cd: +u.atkCdBase.toFixed(3),
      sp: +spellAmp(u).toFixed(3), spd: +u.spdBase.toFixed(1), x: u.x | 0, y: u.y | 0 }));
    let near = null, far = null, off = 0;
    for (const c of WD.camps) {
      if (c.tier === 'boss') continue;
      const P = ArenaMMO.campPow(c), lv = c.zl;
      for (const id of c.mem) {
        const m = UMAP.get(id);
        if (!m || m.dead || m.hk || m.aggro) continue;
        const k = +(m.scale / (c.sc || 1)).toFixed(2);
        if (!near || lv < near.lv) near = { lv, scale: k };
        if (!far || lv > far.lv) far = { lv, scale: k };
        if (lv >= 12) { const want = Math.min(m.boss || m.ecl === 'overlord' ? 2.5 : 9, P * (c.sc || 1)); off = Math.max(off, Math.abs(m.scale - want) / want) }
      }
    }
    const m0 = units.find(u => u.mob && !u.hb && u.camp >= 0 && WD.camps[u.camp] && WD.camps[u.camp].zl <= 3);
    return { heroes, maxl: MAXL, wk: WK[0], zones: { near, far, off: +off.toFixed(3), greyXp: m0 ? +ArenaMMO.xpK(m0, { lvl: 30 }).toFixed(2) : null, fairXp: m0 ? ArenaMMO.xpK(m0, { lvl: 4 }) : null } };
  },
  // the day/night clock's shift, for the tests
  // the online world's class rules, for the tests (the room never calls this): put a weapon of kind arg at a hero's feet, give it XP,
  // or have it beat the arg nearest monsters (what they drop comes back)
  mmoDo(cid, what, arg) {
    const u = units.find(q => q.hero && q.ctrl === cid);
    if (!world || !u) return null;
    if (what === 'item') { dropItem({ k: 'w', x: u.x + 12, y: u.y, wk: arg, tier: 1 }); return items[items.length - 1].id }
    if (what === 'xp') { gainXp(u, arg); return u.lvl }
    if (what === 'kill') {
      const n0 = nextItemId, got = [];
      const mobs = units.filter(q => q.mob && !q.dead && !q.hb && !q.pet && q.camp >= 0).sort((a, b) => dist(a, u) - dist(b, u)).slice(0, arg | 0);
      for (const m of mobs) kill(m, u);
      for (const i of items) if (i.id >= n0 && i.k === 'w') got.push(i.wk);
      return got;
    }
    return null;
  },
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
  card() { return world ? { world: 1, srv: 1, v: VER, n: net.lobby.length, max: world.cap, st: 'play' } : { qm: 1, srv: 1, v: VER, n: net.lobby.length, max: MAX_HUMANS, st: roomSt() } }
};
