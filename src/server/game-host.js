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
return {
  ver: VER,
  // a new quick-match lobby with nobody in it yet; the first join starts the usual 30 s countdown
  open(code, tr, opt = {}) {
    net.mode = 'host'; net.qm = true; net.srv = true; net.code = code; net.tr = tr; net.pub = false; net.pw = '';
    net.lobby = []; net.cl = {}; net.inputs = {}; net.spec = {}; net.chat = []; net.chatT = {}; net.starting = false; net.snapT = 0;
    done.clear();
    net.qmEnd = performance.now() + (opt.wait || QM_WAIT) * 1000; state = 'lobby'; gameOver = false;   // the back office sets the countdown
  },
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
    return { total: units.filter(u => u.hero).length, time: gameT | 0, players: [...out.values()] };
  },
  names() { return net.lobby.map(p => p.name) },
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
