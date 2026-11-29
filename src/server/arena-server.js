// MuzCruor online server: a Cloudflare Worker with two Durable Object classes, deployed with the game's static files.
//
//   GET /mp/ping                    {arena:1, proto[, down]}    the game probes this before it picks the Cloudflare transport
//   GET /mp/rooms?ns=               [room card…]                public rooms (ArenaLobby)
//   GET /mp/qm?ns=&v=&s=            {join:code[,srv:1]} | {host:code}   quick match: the lobby to enter (srv: run by the server), or a new one to host
//   GET /mp/ws?ns=&c=&r=h|c&…       WebSocket into one room     (ArenaRoom)
//
// Quick match runs on the server: when the player's game version is the one built into src/server/gen/arena-game.js, the
// ArenaRoom runs the match itself (the same host code as a browser, driven 30 times a second) and every player is a client.
// Rooms made with a code, and quick match for any other version, are still simulated by the creator's browser ("host" in
// c.js); then the ArenaRoom relays. In both cases an ArenaRoom is the room itself: it accepts every
// player's WebSocket, relays host <-> client messages, keeps the room through short drops and server restarts (players
// reconnect with the same id), and reports the room card to the lobby. ArenaLobby keeps the public list and pairs
// quick-match players, so two people pressing the button at once always land in the same lobby.
//
// Text frames:
//   host -> room     '{…}'                         control: t:_ri room card · t:_k remove a client (r:'gone' = left long ago)
//                    'cid\n{json}\ncid\n{json}…'    messages for clients, in order (cid '*' = every attached client)
//   room -> host     '{…}'                         control: t:_ok (p, cl: ids attached now) · t:_l a client left · t:_m merge
//                    'cid\n{json}'                 one message from a client
//   client <-> room  '{json}'                      game messages; the room's own messages use t:_ok (host ready) and t:_w (host away)
//   room -> anyone   '{"t":"_x","c":code}'         sent just before the room closes a socket with that code
// JSON.stringify never emits a raw newline, so '\n' can separate the parts.
//
// Close codes the game reads: 4000 room closed · 4001 removed by the host · 4003 code taken · 4004 no such room ·
// 4005 replaced by a newer connection · 4008 room full · 4029 too many messages · 4400 bad request.
import { DurableObject } from 'cloudflare:workers';
import { createGame, GAME_VER } from './gen/arena-game.js';

const PROTO = 1;
const NS_RE = /^[a-z0-9-]{1,32}$/, CODE_RE = /^[A-Z0-9]{5}$/, CID_RE = /^[a-z0-9]{6,16}$/, KEY_RE = /^[a-z0-9]{12,32}$/;
const CODE_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const HOST_GRACE = 20000;            // a host that drops (not a deliberate leave) has this long to reconnect
const CL_MAX = 40;                   // sockets per room (the game allows 32 players)
const BUF_TTL = 15000, BUF_CID = 1500000, BUF_ALL = 8000000;   // host messages kept for a client that is reconnecting
const LIST_TTL = 45000, WAIT_TTL = 8000, HOLD_MS = 10000;      // room cards expire unless the host refreshes them
const CORS = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
const OK_C = JSON.stringify({ t: '_ok', r: 'c', p: PROTO }), AWAY_C = JSON.stringify({ t: '_w' });

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const str = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, '').slice(0, n);
const int = (v, a, b) => Math.max(a, Math.min(b, v | 0));
const send = (ws, s) => { try { ws.send(s) } catch (e) {} };
// the close frame can take seconds to surface in a browser, so the reason goes first as a message the game acts on at once
const shut = (ws, code, why) => { send(ws, JSON.stringify({ t: '_x', c: code })); try { ws.close(code, why) } catch (e) {} };
const att = ws => { try { return ws.deserializeAttachment() } catch (e) { return null } };
function code5() {
  const b = new Uint8Array(5); crypto.getRandomValues(b);
  let s = ''; for (const x of b) s += CODE_ABC[x % CODE_ABC.length]; return s;
}
// the card a host may publish; quick-match lobbies only need what matchmaking reads
function card(d, code) {
  const qm = d.qm ? 1 : 0;
  const c = { c: code, qm, srv: d.srv ? 1 : 0, pub: d.pub ? 1 : 0, v: typeof d.v === 'number' ? d.v : str(d.v, 40), n: int(d.n, 0, 64), max: int(d.max, 2, 64),
    st: ['lobby', 'play', 'full'].includes(d.st) ? d.st : 'lobby' };
  if (!qm) Object.assign(c, { name: str(d.name, 24), host: str(d.host, 16), lock: d.lock ? 1 : 0, fill: int(d.fill, 0, 64),
    size: ['A', 'S', 'M', 'L'].includes(d.size) ? d.size : 'A', ts: [1, 2, 4].includes(d.ts | 0) ? d.ts | 0 : 1 });
  return c;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url), p = url.pathname;
    if (!p.startsWith('/mp/')) return env.ASSETS ? env.ASSETS.fetch(req) : new Response('Not found', { status: 404 });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...CORS, 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Max-Age': '86400' } });
    if (req.method !== 'GET') return json({ err: 'method' }, 405);
    const q = url.searchParams, ns = q.get('ns') || '';
    if (p === '/mp/ping') {
      // the rooms need Durable Objects; when they cannot run (the daily free quota is used up) the game falls back to PeerJS
      let down = 0;
      try { await env.LOBBY.get(env.LOBBY.idFromName('health')).ok() } catch (e) { down = 1 }
      return json(down ? { arena: 1, proto: PROTO, down } : { arena: 1, proto: PROTO });
    }
    if (!NS_RE.test(ns)) return json({ err: 'ns' }, 400);
    if (p === '/mp/ws') {
      if ((req.headers.get('Upgrade') || '').toLowerCase() !== 'websocket') return json({ err: 'upgrade' }, 426);
      const code = q.get('c') || '';
      if (!CODE_RE.test(code)) return json({ err: 'code' }, 400);
      return env.ROOMS.get(env.ROOMS.idFromName(ns + code)).fetch(req);
    }
    const lobby = env.LOBBY.get(env.LOBBY.idFromName(ns));
    if (p === '/mp/rooms') return json(await lobby.list());
    if (p === '/mp/qm') {
      const v = str(q.get('v'), 40);
      if (!v) return json({ err: 'v' }, 400);
      const skip = String(q.get('s') || '').split(',').filter(s => CODE_RE.test(s)).slice(0, 16);
      return json(await lobby.quick(v, skip));
    }
    return json({ err: 'not found' }, 404);
  }
};

export class ArenaRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.host = null;            // the host's socket
    this.cl = new Map();         // client id -> socket
    this.waiting = new Set();    // ids connected before the host was (they get t:_ok when it arrives)
    this.meta = null;            // {ns, code, qm}
    this.buf = new Map();        // id -> {a:[messages], n, t}: host messages for a client that is reconnecting
    this.bufN = 0;
    this.hbuf = new Map();       // id -> [messages]: client messages while the host reconnects
    this.idleT = 0; this.freeAt = 0;
    this.ended = false;          // this room closed; a late quick-match seeker or reconnect is turned away at once
    this.rl = new WeakMap();
    // after hibernation the sockets are still here; rebuild the room from their attachments
    for (const ws of ctx.getWebSockets()) {
      const a = att(ws);
      if (!a || !a.r || a.r === 'x') continue;
      if (!this.meta) this.meta = { ns: a.ns, code: a.code, qm: 0 };
      if (a.r === 'h') { this.host = ws; this.meta.qm = a.qm ? 1 : 0 }
      else { this.cl.set(a.i, ws); if (a.w) this.waiting.add(a.i) }
    }
    if (this.meta && !this.host && this.cl.size) this.armIdle();
  }

  // a WebSocket that is turned away still opens, so the game can read the close code and act on it
  refuse(code, why) {
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1], ['x']);
    pair[1].serializeAttachment({ r: 'x' });
    shut(pair[1], code, why);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async fetch(req) {
    const q = new URL(req.url).searchParams;
    const ns = q.get('ns') || '', code = q.get('c') || '', r = q.get('r');
    if (!NS_RE.test(ns) || !CODE_RE.test(code)) return this.refuse(4400, 'bad');
    if (!this.meta) this.meta = { ns, code, qm: 0 };
    const now = Date.now();
    if (r === 'h') {
      const key = q.get('k') || '';
      if (!KEY_RE.test(key)) return this.refuse(4400, 'bad');
      if (this.game) return this.refuse(4003, 'taken');
      if (this.host && (att(this.host) || {}).k !== key) return this.refuse(4003, 'taken');
      const st = await this.ctx.storage.get('host');
      if (st && st.k !== key) {
        // the code belongs to a host that may be reconnecting right now; a different creator picks another code
        if (!this.freeAt) this.freeAt = now + 30000;
        if (now < this.freeAt) return this.refuse(4003, 'taken');
      }
      if (!st || st.k !== key) await this.ctx.storage.put('host', { k: key });
      if (this.host) {
        // the same host on a new connection (its network changed before this side noticed the old one die)
        if ((att(this.host) || {}).k !== key) return this.refuse(4003, 'taken');
        const old = this.host;
        this.host = null;
        shut(old, 4005, 'replaced');
      }
      this.freeAt = 0; this.ended = false;
      const pair = new WebSocketPair(), ws = pair[1];
      this.ctx.acceptWebSocket(ws, ['h']);
      this.meta.qm = q.get('qm') === '1' ? 1 : 0;
      ws.serializeAttachment({ r: 'h', ns, code, qm: this.meta.qm, k: key });
      this.host = ws;
      clearTimeout(this.idleT); this.idleT = 0;
      send(ws, JSON.stringify({ t: '_ok', r: 'h', p: PROTO, cl: [...this.cl.keys()].filter(i => !this.waiting.has(i)) }));
      for (const [cid, L] of this.hbuf) if (this.cl.has(cid)) for (const m of L) send(ws, cid + '\n' + m);
      this.hbuf.clear();
      // clients that stayed while the host was away learn it is back; clients that came first enter now
      for (const [cid, c] of this.cl) if (!this.waiting.has(cid)) send(c, OK_C);
      for (const cid of [...this.waiting]) {
        const c = this.cl.get(cid), a = c && att(c);
        this.waiting.delete(cid);
        if (!a) { this.cl.delete(cid); continue }
        if (a.q && !this.meta.qm) { this.cl.delete(cid); shut(c, 4004, 'none'); continue }
        a.w = 0; c.serializeAttachment(a); this.attach(cid, c);
      }
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    if (r === 'c') {
      const cid = q.get('i') || '';
      if (!CID_RE.test(cid)) return this.refuse(4400, 'bad');
      const wait = q.get('w') === '1' || q.get('re') === '1', quick = q.get('q') === '1';
      // a quick-match room the server runs: the first player opens it; a reconnect to a room that is gone is turned away
      if (q.get('s') === '1' && !this.host && !this.game) {
        if (q.get('re') === '1' || this.ended || !quick) return this.refuse(4004, 'none');
        this.startGame();
      }
      if (!this.host && !this.game && ((!wait && !this.idleT) || this.ended)) return this.refuse(4004, 'none');
      if (this.host && quick && !this.meta.qm) return this.refuse(4004, 'none');
      const old = this.cl.get(cid);
      if (old) { this.cl.delete(cid); this.waiting.delete(cid); shut(old, 4005, 'replaced') }
      if (this.cl.size >= CL_MAX) return this.refuse(4008, 'full');
      const pair = new WebSocketPair(), ws = pair[1];
      this.ctx.acceptWebSocket(ws, ['c']);
      const live = !!(this.host || this.game);
      ws.serializeAttachment({ r: 'c', ns, code, i: cid, w: live ? 0 : 1, q: quick ? 1 : 0 });
      this.cl.set(cid, ws);
      if (live) this.attach(cid, ws);
      else { this.waiting.add(cid); send(ws, AWAY_C); if (!this.idleT) this.armIdle() }
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    return this.refuse(4400, 'bad');
  }

  // a client is in the room: tell it so, then hand over what the host sent while it was away
  attach(cid, ws) {
    send(ws, OK_C);
    const b = this.buf.get(cid);
    if (b) { this.buf.delete(cid); this.bufN -= b.n; if (Date.now() - b.t < BUF_TTL) for (const m of b.a) send(ws, m) }
  }

  keep(cid, m) {
    if (!CID_RE.test(cid)) return;
    const now = Date.now();
    if (now - (this.swept || 0) > 5000) {   // players who never came back
      this.swept = now;
      for (const [id, o] of this.buf) if (now - o.t > BUF_TTL) { this.buf.delete(id); this.bufN -= o.n }
    }
    let b = this.buf.get(cid);
    if (!b) { if (this.buf.size >= 48) return; this.buf.set(cid, b = { a: [], n: 0, t: now }) }
    if (now - b.t > BUF_TTL) { this.buf.delete(cid); this.bufN -= b.n; return }
    if (b.n + m.length > BUF_CID || this.bufN + m.length > BUF_ALL) return;
    b.a.push(m); b.n += m.length; this.bufN += m.length;
  }

  forget(cid) { const b = this.buf.get(cid); if (b) { this.buf.delete(cid); this.bufN -= b.n } this.hbuf.delete(cid) }

  // token bucket per socket: a burst of `cap`, refilled at `per` messages a second
  allow(ws, cap, per) {
    const now = Date.now();
    let b = this.rl.get(ws);
    if (!b) this.rl.set(ws, b = { k: cap, t: now });
    b.k = Math.min(cap, b.k + (now - b.t) * per / 1000); b.t = now;
    if (b.k < 1) return false;
    b.k -= 1; return true;
  }

  armIdle() {
    clearTimeout(this.idleT);
    this.idleT = setTimeout(() => { this.idleT = 0; if (!this.host) this.endRoom(4004, 'none').catch(() => {}) }, HOST_GRACE);
  }

  lobby() { return this.env.LOBBY.get(this.env.LOBBY.idFromName(this.meta.ns)) }

  async webSocketMessage(ws, msg) {
    if (typeof msg !== 'string') return;
    const a = att(ws);
    if (!a) return;
    if (a.r === 'h') {
      if (ws !== this.host) return;
      if (!this.allow(ws, 900, 300)) { shut(ws, 4029, 'rate'); return }
      if (msg.charCodeAt(0) === 123) return this.control(msg);
      for (let i = 0, n = msg.length; i < n;) {
        const j = msg.indexOf('\n', i);
        if (j < 0) break;
        let k = msg.indexOf('\n', j + 1);
        if (k < 0) k = n;
        const cid = msg.slice(i, j), body = msg.slice(j + 1, k);
        i = k + 1;
        if (cid === '*') { for (const [id, c] of this.cl) if (!this.waiting.has(id)) send(c, body) }
        else { const c = this.cl.get(cid); if (c && !this.waiting.has(cid)) send(c, body); else this.keep(cid, body) }
      }
      return;
    }
    if (a.r !== 'c' || this.cl.get(a.i) !== ws || this.waiting.has(a.i)) return;
    if (!this.allow(ws, 120, 60)) {   // flooding: out of the room, and the host hears it at once
      this.cl.delete(a.i); this.forget(a.i); shut(ws, 4029, 'rate');
      if (this.host) send(this.host, JSON.stringify({ t: '_l', c: a.i }));
      return;
    }
    if (msg.length > 8192) return;
    if (this.game) return this.toGame(ws, a.i, msg);
    if (this.host) send(this.host, a.i + '\n' + msg);
    else if (!msg.startsWith('{"t":"i"')) {   // movement input goes stale; everything else waits for the host
      let L = this.hbuf.get(a.i);
      if (!L) this.hbuf.set(a.i, L = []);
      if (L.length < 64) L.push(msg);
    }
  }

  control(msg) {
    let d;
    try { d = JSON.parse(msg) } catch (e) { return }
    if (!d || typeof d !== 'object') return;
    if (d.t === '_k') {
      const cid = String(d.c || ''), c = this.cl.get(cid), gone = d.r === 'gone';
      this.forget(cid);
      if (c) { this.cl.delete(cid); this.waiting.delete(cid); shut(c, gone ? 4004 : 4001, gone ? 'gone' : 'kick') }
    } else if (d.t === '_ri') return this.report(d);
  }

  async report(d) {
    try {
      const r = await this.lobby().put(card(d, this.meta.code));
      if (r && r.merge && this.host) send(this.host, JSON.stringify({ t: '_m', c: r.merge }));
    } catch (e) {}
  }

  async webSocketClose(ws, code) { try { ws.close(1000, 'bye') } catch (e) {} await this.gone(ws, code) }
  async webSocketError(ws) { await this.gone(ws, 1006) }

  gone(ws, code) {
    const a = att(ws);
    if (!a || a.r === 'x') return;
    if (a.r === 'h') {
      if (this.host !== ws) return;
      this.host = null;
      if (code === 1000 || code === 1001) return this.endRoom(4000, 'host-left');
      for (const [id, c] of this.cl) if (!this.waiting.has(id)) send(c, AWAY_C);   // the host's connection dropped: keep the room a while
      this.armIdle();
      return;
    }
    if (this.cl.get(a.i) !== ws) return;
    this.cl.delete(a.i); this.waiting.delete(a.i);
    if (code === 1000 || code === 1001) {         // left on purpose; any other close may come back with the same id
      this.forget(a.i);
      if (this.game) this.run(() => this.game.leave(a.i));
      else if (this.host && !a.w) send(this.host, JSON.stringify({ t: '_l', c: a.i }));
    }
  }

  // ---- a quick-match room the server itself runs (src/server/gen/arena-game.js is the same game as index.html) ----
  startGame() {
    const tr = { kind: 'cf', budget: 1e9, rate: 15, up: true,
      send: (cid, m) => this.toClient(cid, JSON.stringify(m)),
      snap: (cid, s) => this.toClient(cid, JSON.stringify(s)),
      kick: cid => { this.forget(cid); const c = this.cl.get(cid); if (c) { this.cl.delete(cid); this.waiting.delete(cid); shut(c, 4001, 'kick') } },
      setState: () => this.gameCard(), card: () => this.gameCard(), close() {} };
    this.meta.qm = 1; this.ended = false; this.errs = 0; this.cardK = ''; this.cardT = 0; this.emptyAt = 0; this.overAt = 0;
    this.game = createGame();
    this.game.open(this.meta.code, tr);
    this.last = Date.now();
    this.loop = setInterval(() => this.step(), 33);
  }

  // a game call that throws loses only itself; a room that keeps throwing is closed
  run(f) {
    try { return f() } catch (e) {
      if (this.errs++ < 5) console.error('room game', e && e.stack || e);
      if (this.errs > 200) this.endRoom(4000, 'error').catch(() => {});
    }
  }

  toClient(cid, s) { const c = this.cl.get(cid); if (c && !this.waiting.has(cid)) send(c, s); else this.keep(cid, s) }

  toGame(ws, cid, msg) {
    let d;
    try { d = JSON.parse(msg) } catch (e) { return }
    if (!d || typeof d.t !== 'string') return;
    const g = this.game;
    if (g.knows(cid)) this.run(() => g.msg(cid, d));
    else if (d.t === 'hello') this.run(() => g.join(cid, d));
    else { this.forget(cid); this.cl.delete(cid); shut(ws, 4004, 'gone') }   // dropped while away
  }

  // d.js's frame loop for a host, 30 times a second; the room closes when everyone has left or a while after the match ends
  step() {
    const g = this.game;
    if (!g) return;
    const now = Date.now(), dt = Math.min(.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.run(() => g.tick(dt));
    if (!this.cl.size) { if (!this.emptyAt) this.emptyAt = now; if (now - this.emptyAt > 15000) return this.endRoom(4000, 'empty').catch(() => {}) }
    else this.emptyAt = 0;
    if (g.over) { if (!this.overAt) this.overAt = now; if (now - this.overAt > 90000) return this.endRoom(4000, 'over').catch(() => {}) }
  }

  gameCard() {
    const g = this.game;
    if (!g) return;
    const c = this.run(() => g.card());
    if (!c) return;
    const k = JSON.stringify(c), now = Date.now();
    if (k === this.cardK && now - this.cardT < 10000) return;
    this.cardK = k; this.cardT = now;
    this.report(c).catch(() => {});
  }

  async endRoom(code, why) {
    clearTimeout(this.idleT); this.idleT = 0; this.ended = true;
    if (this.game) { clearInterval(this.loop); this.loop = 0; const g = this.game; this.game = null; try { g.dispose() } catch (e) {} }
    const host = this.host;
    this.host = null;
    if (host) shut(host, code, why);
    for (const c of this.cl.values()) shut(c, code, why);
    this.cl.clear(); this.waiting.clear(); this.buf.clear(); this.bufN = 0; this.hbuf.clear();
    try { await this.ctx.storage.delete('host') } catch (e) {}
    if (this.meta) try { await this.lobby().drop(this.meta.code) } catch (e) {}
  }
}

export class ArenaLobby extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.rooms = new Map();      // code -> card + {t: last report, born}
    this.held = new Map();       // code -> [time a seeker was sent there]
    ctx.blockConcurrencyWhile(async () => {
      // cards saved before a restart get a short window to be confirmed by their host's next report
      const now = Date.now();
      for (const [c, r] of await ctx.storage.list()) if (r && typeof r === 'object') this.rooms.set(c, Object.assign(r, { t: now - LIST_TTL + 15000 }));
    });
  }

  sweep(now) {
    for (const [c, r] of this.rooms) if (now - r.t > (r.st === 'wait' ? WAIT_TTL : LIST_TTL)) {
      this.rooms.delete(c); this.held.delete(c);
      if (r.st !== 'wait') this.ctx.storage.delete(c).catch(() => {});
    }
  }

  holds(c, now) {
    const L = (this.held.get(c) || []).filter(t => now - t < HOLD_MS);
    if (L.length) this.held.set(c, L); else this.held.delete(c);
    return L.length;
  }

  hold(c, now) { const L = this.held.get(c) || []; L.push(now); this.held.set(c, L) }

  // the quick-match lobby a seeker should enter: the fullest one with room, then the oldest. srv: rooms the server runs
  pick(v, skip, self, now, srv = 0) {
    let best = null;
    for (const r of this.rooms.values()) {
      if (!r.qm || r === self || String(r.v) !== String(v) || skip.includes(r.c) || (r.srv ? 1 : 0) !== srv) continue;
      if (r.st !== 'lobby' && (self || r.st !== 'wait')) continue;
      if (self && r.n < 1) continue;
      if (r.n + this.holds(r.c, now) >= r.max) continue;
      if (!best || r.n > best.n || (r.n === best.n && r.born < best.born)) best = r;
    }
    return best;
  }

  async put(c) {
    const now = Date.now();
    this.sweep(now);
    const o = this.rooms.get(c.c);
    const r = Object.assign({}, c, { born: o ? o.born : now, t: now });
    this.rooms.set(c.c, r);
    const k = JSON.stringify(c);
    if (!o || o.k !== k) { r.k = k; await this.ctx.storage.put(c.c, r) } else r.k = k;
    // a lonely quick-match lobby joins a fuller or older one instead of waiting alone
    if (r.qm && !r.srv && r.st === 'lobby' && r.n === 1) {
      const t = this.pick(r.v, [r.c], r, now);
      if (t && (t.n > 1 || t.born < r.born)) { this.hold(t.c, now); return { merge: t.c } }
    }
    return {};
  }

  async drop(code) {
    this.held.delete(code);
    if (this.rooms.delete(code)) await this.ctx.storage.delete(code);
  }

  list() {
    const now = Date.now();
    this.sweep(now);
    const L = [];
    for (const r of this.rooms.values()) if (!r.qm && r.pub && r.st !== 'wait')
      L.push({ t: 'ri', v: r.v, c: r.c, name: r.name, host: r.host, n: r.n, max: r.max, st: r.st, lock: r.lock, fill: r.fill, size: r.size, ts: r.ts, at: r.born });
    L.sort((a, b) => b.at - a.at);
    return L.slice(0, 60);
  }

  ok() { return 1 }

  // a seeker with the server's own game version plays in a room the server runs; any other version has a player host it
  quick(v, skip) {
    const now = Date.now(), srv = String(v) === String(GAME_VER) ? 1 : 0;
    this.sweep(now);
    const t = this.pick(v, skip, null, now, srv);
    if (t) { this.hold(t.c, now); return srv ? { join: t.c, srv } : { join: t.c } }
    let c;
    do c = code5(); while (this.rooms.has(c) || skip.includes(c));
    this.rooms.set(c, { c, qm: 1, srv, v, n: 0, max: 32, st: 'wait', t: now, born: now });
    if (srv) this.hold(c, now);
    return srv ? { join: c, srv } : { host: c };
  }
}
