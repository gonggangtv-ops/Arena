// MuzCruor online server: a Cloudflare Worker with two Durable Object classes, deployed with the game's static files.
//
//   GET /mp/ping                    {arena:1, proto[, down]}    the game probes this before it picks the Cloudflare transport
//   GET /mp/rooms?ns=               [room card…]                public rooms (ArenaLobby)
//   GET /mp/qm?ns=&v=&s=            {join:code[,srv:1]} | {host:code}   quick match: the lobby to enter (srv: run by the server), or a new one to host
//   GET /mp/ws?ns=&c=&r=h|c&…       WebSocket into one room     (ArenaRoom)
//   GET /mp/rank                    leaderboard (+ your own numbers with Authorization: Bearer <account>.<token>) (ArenaStats)
//   GET /mp/project/<v>             game data version v published from the World Editor (ArenaAdmin); /mp/ping names the one in use (pv)
//   /mp/admin/state|login|settings|announce|close   the back office (admin.html), with the ADMIN_PASSWORD secret (ArenaAdmin)
//   /mp/admin/project[/use]         list, publish, switch the game data version (World Editor)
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
// A client coming back into a match after a refresh connects with its old id and re=1, and its hello carries rj:1
// (src/arena-rejoin.js): the host gives the hero back and sends the start again, or answers {"t":"rjx","w":why}.
//
// Close codes the game reads: 4000 room closed · 4001 removed by the host · 4003 code taken · 4004 no such room ·
// 4005 replaced by a newer connection · 4008 room full · 4029 too many messages · 4400 bad request.
import { DurableObject } from 'cloudflare:workers';
import { createGame, GAME_VER } from './gen/arena-game.js';

const PROTO = 1;
const ACCT_RE = /^[a-z0-9]{16}$/, TOK_RE = /^[a-z0-9]{32}$/;
const NS_RE = /^[a-z0-9-]{1,32}$/, CODE_RE = /^[A-Z0-9]{5}$/, CID_RE = /^[a-z0-9]{6,16}$/, KEY_RE = /^[a-z0-9]{12,32}$/;
const CODE_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const HOST_GRACE = 20000;            // a host that drops (not a deliberate leave) has this long to reconnect
const RJ_HOLD = 360000;              // a server-run match with nobody left waits this long for a player whose hero is still in it
const CL_MAX = 40;                   // sockets per room (the game allows 32 players)
// the online world (MMORPG, arena-mmo.js): channels WRL01–WRL99 the server runs, WORLD_CAP heroes each. Their codes hold L, 0 and 1,
// which code5() never makes, so a player's room can never take one. A character is kept in ArenaStats (chars), at most CHAR_MAX
const WORLD_RE = /^WRL\d\d$/, WORLD_CAP = 40, CHAR_MAX = 16384, CHAR_SLOTS = 5;
// a character's row: slot 0 is the account id itself (the one character before slots), slots 1-4 'id#n'
const charKey = (id, slot) => (slot | 0) > 0 ? id + '#' + (slot | 0) : id;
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
    size: ['A', 'S', 'M', 'L'].includes(d.size) ? d.size : 'A', ts: [1, 2, 4].includes(d.ts | 0) ? d.ts | 0 : 1, hunt: d.hunt ? 1 : 0 });   // hunt: a Boss Hunt room (arena-hunt.js)
  if (d.world && WORLD_RE.test(code)) c.world = 1;   // a channel of the online world
  return c;
}

// settings from ArenaAdmin, kept a short while in this isolate so quick match does not ask on every press
let cfgCache = { v: null, t: 0 };
// published game data never changes once stored: each isolate keeps the few it served
const projCache = new Map();
const PROJECT_MAX = 1000000;
async function projectText(env, v) {
  if (projCache.has(v)) return projCache.get(v);
  const t = await env.ADMIN.get(env.ADMIN.idFromName('admin')).projectGet(v);
  if (t) { projCache.set(v, t); if (projCache.size > 4) projCache.delete(projCache.keys().next().value) }
  return t;
}

async function settings(env) {
  if (cfgCache.v && Date.now() - cfgCache.t < 15000) return cfgCache.v;
  cfgCache = { v: await env.ADMIN.get(env.ADMIN.idFromName('admin')).cfg(), t: Date.now() };
  return cfgCache.v;
}

// admin requests carry the ADMIN_PASSWORD secret as a bearer token; repeated wrong tries from one address are refused
async function sameText(a, b) {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(a)), crypto.subtle.digest('SHA-256', enc.encode(b))]);
  return crypto.subtle.timingSafeEqual(x, y);
}
async function adminApi(req, env, p) {
  const nojson = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  if (!env.ADMIN_PASSWORD) return nojson({ err: 'ยังไม่ได้ตั้งรหัสผ่านแอดมิน (secret ADMIN_PASSWORD)' }, 503);
  const A = env.ADMIN.get(env.ADMIN.idFromName('admin')), ip = req.headers.get('CF-Connecting-IP') || 'local';
  if (await A.blocked(ip)) return nojson({ err: 'ลองรหัสผิดหลายครั้ง รอ 15 นาที' }, 429);
  const got = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!got || !(await sameText(got, env.ADMIN_PASSWORD))) { await A.failed(ip); return nojson({ err: 'รหัสผ่านไม่ถูกต้อง' }, 401) }
  let body = {};
  if (req.method === 'POST') { try { body = await req.json() } catch (e) { return nojson({ err: 'bad body' }, 400) } }
  else if (req.method !== 'GET') return nojson({ err: 'method' }, 405);
  if (p === '/mp/admin/state') return nojson(await A.state());
  if (p === '/mp/admin/project' && req.method === 'GET') return nojson(await A.projectList());
  if (p === '/mp/admin/bans') return nojson(await A.bansReport());
  if (p === '/mp/admin/weapons') {   // weapon numbers of the server-run matches (ArenaStats)
    const days = int(new URL(req.url).searchParams.get('days') || 7, 1, 90);
    return nojson(await env.STATS.get(env.STATS.idFromName('stats')).weaponReport(days));
  }
  if (req.method !== 'POST') return nojson({ err: 'method' }, 405);
  if (p === '/mp/admin/login') return nojson({ ok: 1 });
  // the World Editor publishes the game data: every new match uses it (the room's game checks it, and keeps the build's own if it fails)
  if (p === '/mp/admin/project') { const r = await A.projectPublish(body.data, body.note); cfgCache = { v: null, t: 0 }; return nojson(r, r.err ? 400 : 200) }
  if (p === '/mp/admin/project/use') { const r = await A.projectUse(body.v); cfgCache = { v: null, t: 0 }; return nojson(r, r.err ? 400 : 200) }
  if (p === '/mp/admin/settings') { const r = await A.setCfg(body); cfgCache = { v: null, t: 0 }; return nojson(r) }
  if (p === '/mp/admin/announce') return nojson(await A.announce(str(body.text, 200).trim()));
  // the live controls of one room (game manager part 4): a crate, night or day, the storm, an announcement, kick or ban a player
  if (p === '/mp/admin/room') {
    if (!NS_RE.test(body.ns || '') || !CODE_RE.test(body.c || '')) return nojson({ err: 'room' }, 400);
    const room = env.ROOMS.get(env.ROOMS.idFromName(body.ns + body.c)), cmd = String(body.cmd || '');
    let r;
    if (cmd === 'announce') { const text = str(body.text, 200).trim(); if (!text) return nojson({ err: 'ข้อความว่าง' }, 400); r = { ok: 1, players: await room.announce(text) } }
    else if (cmd === 'kick' || cmd === 'ban') { if (!CID_RE.test(body.cid || '')) return nojson({ err: 'player' }, 400); r = await room.adminKick(body.cid, cmd === 'ban' ? int(body.hours || 24, 1, 720) : 0) }
    else if (['supply', 'night', 'day', 'shrink'].includes(cmd)) r = await room.adminCommand(cmd);
    else return nojson({ err: 'command' }, 400);
    return nojson(r || { err: 'no reply' }, r && r.err ? 400 : 200);
  }
  if (p === '/mp/admin/unban') { if (!ACCT_RE.test(body.acct || '')) return nojson({ err: 'account' }, 400); return nojson(await A.unban(body.acct)) }
  if (p === '/mp/admin/close') {
    if (!NS_RE.test(body.ns || '') || !CODE_RE.test(body.c || '')) return nojson({ err: 'room' }, 400);
    await env.ROOMS.get(env.ROOMS.idFromName(body.ns + body.c)).adminClose();
    return nojson({ ok: 1 });
  }
  return nojson({ err: 'not found' }, 404);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url), p = url.pathname;
    if (!p.startsWith('/mp/')) return env.ASSETS ? env.ASSETS.fetch(req) : new Response('Not found', { status: 404 });
    if (p.startsWith('/mp/admin/')) return adminApi(req, env, p);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...CORS, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Authorization', 'Access-Control-Max-Age': '86400' } });
    if (p === '/mp/char/del' && req.method === 'POST') {
      // a character of the online world taken off the account for good (the menu asks twice first)
      const [id, tok] = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').split('.');
      if (!ACCT_RE.test(id || '') || !TOK_RE.test(tok || '')) return json({ err: 'account' }, 400);
      const slot = Number(url.searchParams.get('slot'));
      if (!Number.isInteger(slot) || slot < 0 || slot >= CHAR_SLOTS) return json({ err: 'slot' }, 400);
      return json(await env.STATS.get(env.STATS.idFromName('stats')).charDel(id, tok, slot));
    }
    if (req.method !== 'GET') return json({ err: 'method' }, 405);
    if (p === '/mp/char') {
      // the online world's character of the account in the Authorization header (the menu shows it), or nothing
      const [id, tok] = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').split('.');
      if (!ACCT_RE.test(id || '') || !TOK_RE.test(tok || '')) return json({ err: 'account' }, 400);
      return json(await env.STATS.get(env.STATS.idFromName('stats')).charInfo(id, tok));
    }
    if (p === '/mp/rank') {
      // the leaderboard; with the player's own account in the Authorization header, also their numbers and recent matches
      const [id, tok] = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').split('.');
      const me = ACCT_RE.test(id || '') && TOK_RE.test(tok || '') ? [id, tok] : null;
      return json(await env.STATS.get(env.STATS.idFromName('stats')).board(me));
    }
    const pm = /^\/mp\/project\/([1-9]\d{0,8})$/.exec(p);
    if (pm) {
      // one version of the game data (immutable: browsers keep it); the game asks for the one /mp/ping or a match start names
      let t = null;
      try { t = await projectText(env, +pm[1]) } catch (e) {}
      if (!t) return json({ err: 'none' }, 404);
      return new Response(t, { headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=31536000, immutable' } });
    }
    const q = url.searchParams, ns = q.get('ns') || '';
    if (p === '/mp/ping') {
      // the rooms need Durable Objects; when they cannot run (the daily free quota is used up) the game falls back to PeerJS.
      // The answer also carries the admin's message of the day.
      let cfg = null;
      try { cfg = await settings(env) } catch (e) {}
      if (!cfg) return json({ arena: 1, proto: PROTO, down: 1 });
      return json(Object.assign({ arena: 1, proto: PROTO }, cfg.motd ? { motd: cfg.motd } : {}, cfg.qm ? {} : { qmOff: 1 }, cfg.pv ? { pv: cfg.pv } : {}));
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
    if (p === '/mp/world') {
      // the online world's channel to enter: only the server's own game version plays there
      const v = str(q.get('v'), 40);
      if (String(v) !== String(GAME_VER)) return json({ err: 'version' });
      return json(await lobby.world(v));
    }
    if (p === '/mp/qm') {
      const v = str(q.get('v'), 40);
      if (!v) return json({ err: 'v' }, 400);
      const cfg = await settings(env);
      if (!cfg.qm) return json({ closed: 1, msg: cfg.qmMsg || 'ปิดจับคู่ด่วนชั่วคราว' });
      const skip = String(q.get('s') || '').split(',').filter(s => CODE_RE.test(s)).slice(0, 16);
      return json(await lobby.quick(v, skip, cfg.srv ? 1 : 0));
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
    this.names = new Map();      // client id -> name from its hello, for the back office
    this.accts = new Map();      // client id -> guest account id, checked with ArenaStats (kept after they leave)
    this.kicked = new Set();     // client ids the back office took out: they cannot come back to this room
    this.joins = 0; this.st = 'lobby'; this.pub = 0; this.hostName = ''; this.censusT = 0;
    this.rl = new WeakMap();
    // the online world (startWorld): a player's hero comes in once their account is checked and their character read
    this.world = false; this.authP = new Map(); this.joining = new Set(); this.charSave = new Map(); this.slots = new Map();
    // what this room costs on the Durable Objects quota since its last report (the back office's usage graph):
    // rq requests to Durable Objects (into this room, and its calls to the lobby and the leaderboard), wm WebSocket
    // messages it received (billed 20:1), s seconds the server-run match kept it awake
    this.use = { rq: 0, wm: 0, s: 0 }; this.useAt = Date.now(); this.useSent = Date.now();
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
    this.use.rq++;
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
      this.touch();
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
      if (this.kicked.has(cid)) return this.refuse(4003, 'kicked');
      const wait = q.get('w') === '1' || q.get('re') === '1', quick = q.get('q') === '1';
      // a channel of the online world: the first player in starts it again, whenever it last closed
      if (q.get('s') === '1' && q.get('m') === 'w' && WORLD_RE.test(code) && !this.host && !this.game) {
        let cfg = null, pj = null;
        try { cfg = await this.admin().cfg() } catch (e) {}
        if (cfg && cfg.pv) try { pj = await this.admin().liveProject() } catch (e) {}
        if (!this.game && !this.host) this.startWorld(pj);
      }
      // a quick-match room the server runs: the first player opens it; a reconnect to a room that is gone is turned away
      if (q.get('s') === '1' && !this.host && !this.game) {
        if (q.get('re') === '1' || this.ended || !quick) return this.refuse(4004, 'none');
        let cfg = null, pj = null;
        try { cfg = await this.admin().cfg() } catch (e) {}
        // the game data the World Editor published (the room's game checks it; the build's own if anything is wrong)
        if (cfg && cfg.pv) try { pj = await this.admin().liveProject() } catch (e) {}
        if (!this.game && !this.host) this.startGame(cfg && cfg.wait, pj);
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
      this.touch();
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
    this.use.wm++;
    if (Date.now() - this.useSent > 60000) this.touch();
    if (typeof msg !== 'string') return;
    const a = att(ws);
    if (!a) return;
    if (a.r === 'h') {
      if (ws !== this.host) return;
      if (!this.allow(ws, 900, 300)) { shut(ws, 4029, 'rate'); return }
      if (msg.charCodeAt(0) === 123) return this.control(msg);
      const st = msg.indexOf('\n{"t":"start"') >= 0 ? 'play' : msg.indexOf('\n{"t":"lobby"') >= 0 ? 'lobby' : '';
      if (st && st !== this.st) { this.st = st; this.touch() }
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
    if (this.world && this.joining.has(a.i)) return;   // the online world is still reading this player's character
    if (msg.startsWith('{"t":"hello"')) msg = this.hello(a.i, msg);   // without the account token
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
    } else if (d.t === '_ri') {
      const pub = d.pub ? 1 : 0, nm = str(d.host, 16);
      if (pub !== this.pub || nm !== this.hostName) { this.pub = pub; this.hostName = nm; this.touch() }
      return this.report(d);
    }
  }

  async report(d) {
    try {
      this.use.rq++;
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
      this.touch();
      if (code === 1000 || code === 1001) return this.endRoom(4000, 'host-left');
      for (const [id, c] of this.cl) if (!this.waiting.has(id)) send(c, AWAY_C);   // the host's connection dropped: keep the room a while
      this.armIdle();
      return;
    }
    if (this.cl.get(a.i) !== ws) return;
    this.cl.delete(a.i); this.waiting.delete(a.i); this.names.delete(a.i); this.touch();
    // a refresh or a lost connection mid-match: the room stays a while even if nobody is left, so they can come back in
    if (this.game && code !== 1000 && this.run(() => this.game.holds(a.i))) this.rjUntil = Date.now() + RJ_HOLD;
    if (code === 1000 || code === 1001) {         // left on purpose; any other close may come back with the same id
      this.forget(a.i);
      if (this.game) this.run(() => this.game.leave(a.i));
      else if (this.host && !a.w) send(this.host, JSON.stringify({ t: '_l', c: a.i }));
    }
  }

  // ---- a quick-match room the server itself runs (src/server/gen/arena-game.js is the same game as index.html) ----
  startGame(wait, project) {
    const tr = { kind: 'cf', budget: 1e9, rate: 15, up: true,
      send: (cid, m) => this.toClient(cid, JSON.stringify(m)),
      snap: (cid, s) => this.toClient(cid, JSON.stringify(s)),
      kick: cid => {
        // the game drops a player who went quiet (a phone in another app, a tab in the background): their hero is still in
        // the match, so the room waits for them as for a refresh (arena-rejoin.js brings them back)
        if (this.run(() => this.game && this.game.holds(cid))) this.rjUntil = Date.now() + RJ_HOLD;
        this.forget(cid); const c = this.cl.get(cid); if (c) { this.cl.delete(cid); this.waiting.delete(cid); shut(c, 4001, 'kick') } },
      setState: () => this.gameCard(), card: () => this.gameCard(), close() {} };
    this.meta.qm = 1; this.ended = false; this.errs = 0; this.cardK = ''; this.cardT = 0; this.emptyAt = 0; this.overAt = 0;
    this.game = createGame();
    this.game.open(this.meta.code, tr, { wait: int(wait || 30, 10, 120), project });
    this.last = this.useAt = Date.now();
    this.loop = setInterval(() => this.step(), 33);
  }

  // ---- the online world (MMORPG, arena-mmo.js): a channel the server runs with no end; heroes come and go ----
  startWorld(project) {
    const tr = { kind: 'cf', budget: 1e9, rate: 15, up: true,
      send: (cid, m) => { if (m && m.t === 'hs') this.keepChar(cid, m.s); this.toClient(cid, JSON.stringify(m)) },
      snap: (cid, s) => this.toClient(cid, JSON.stringify(s)),
      kick: cid => { this.forget(cid); const c = this.cl.get(cid); if (c) { this.cl.delete(cid); this.waiting.delete(cid); shut(c, 4001, 'kick') } },
      setState: () => this.gameCard(), card: () => this.gameCard(), close() {} };
    this.world = true; this.meta.qm = 0; this.ended = false; this.errs = 0; this.cardK = ''; this.cardT = 0; this.emptyAt = 0; this.overAt = 0;
    this.authP.clear(); this.joining.clear();
    this.game = createGame();
    this.game.openWorld(this.meta.code, tr, { project, cap: WORLD_CAP });
    this.last = this.useAt = Date.now();
    this.loop = setInterval(() => this.step(), 33);
    this.gameCard();
  }

  // a player's hello: their account must check out, then their character is read and their hero comes in. An account already in
  // this channel on another connection (a second tab) leaves it first
  async worldJoin(cid, d, ws) {
    if (this.joining.has(cid)) return;
    this.joining.add(cid);
    try {
      const id = await (this.authP.get(cid) || Promise.resolve(null));
      if (!this.game || this.cl.get(cid) !== ws) return;
      if (!id) { send(ws, JSON.stringify({ t: 'kick', why: 'acct' })); this.cl.delete(cid); this.forget(cid); shut(ws, 4001, 'acct'); return }
      for (const [c, a] of this.accts) if (a === id && c !== cid && this.cl.has(c)) {
        const o = this.cl.get(c);
        send(o, JSON.stringify({ t: 'kick', why: 'twice' })); this.cl.delete(c); this.forget(c); this.run(() => this.game.leave(c)); shut(o, 4001, 'twice');
      }
      let ch = null, top = 0;
      const slot = int(d && d.slot, 0, CHAR_SLOTS - 1);
      this.use.rq += 2;
      try { ch = await this.stats().charGet(id, slot); top = await this.stats().charTop(id) } catch (e) {}
      if (!this.game || this.cl.get(cid) !== ws) return;
      this.slots.set(cid, slot);
      this.run(() => this.game.join(cid, d, ch, { top }));
      this.touch();
    } finally { this.joining.delete(cid); this.authP.delete(cid) }
  }

  // the game sends each hero back as it stands (arena-hunt.js {t:'hs'}): kept on their account, one write at a time per account
  keepChar(cid, s) {
    const id = this.accts.get(cid), slot = this.slots.get(cid) | 0;
    if (!id || !s || typeof s !== 'object') return;
    const text = JSON.stringify(s);
    if (text.length > CHAR_MAX) return;
    const key = charKey(id, slot), w = this.charSave.get(key);
    if (w) { w.next = text; return }
    const run = t => {
      const o = { next: null };
      this.charSave.set(key, o);
      this.use.rq++;
      this.stats().charPut(id, t, slot).catch(() => {}).finally(() => { if (o.next) run(o.next); else this.charSave.delete(key) });
    };
    run(text);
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
    if (this.world && d.t === 'hello') { if (!g.knows(cid)) this.worldJoin(cid, d, ws).catch(() => {}); return }
    if (d.t === 'hello' && d.rj) this.run(() => g.join(cid, d));   // back after a refresh: the game hands the hero back
    else if (g.knows(cid)) this.run(() => g.msg(cid, d));
    else if (d.t === 'hello') this.run(() => g.join(cid, d));
    else { this.forget(cid); this.cl.delete(cid); shut(ws, 4004, 'gone') }   // dropped while away
  }

  // d.js's frame loop for a host, 30 times a second; the room closes when everyone has left or a while after the match ends
  step() {
    const g = this.game;
    if (!g) return;
    const now = Date.now(), dt = Math.min(.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    if (now - this.useSent > 60000) this.touch();
    this.run(() => g.tick(dt));
    if (this.world && now - this.cardT > 10000) this.gameCard();   // the lobby forgets a channel that stops reporting
    const st = g.over ? 'over' : g.state;
    if (st !== this.st) { this.st = st; this.touch() }
    if (!this.cl.size && !this.joining.size) { if (!this.emptyAt) this.emptyAt = now; if (now - this.emptyAt > 15000 && !(this.rjUntil > now)) return this.endRoom(4000, 'empty').catch(() => {}) }
    else this.emptyAt = 0;
    if (g.over) {
      if (!this.overAt) { this.overAt = now; this.record().catch(() => {}) }
      if (now - this.overAt > 90000) return this.endRoom(4000, 'over').catch(() => {});
    }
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
    if (this.game) { clearInterval(this.loop); this.loop = 0; const g = this.game; this.game = null; try { if (this.world) g.saveAll(); g.dispose() } catch (e) {} }
    this.world = false;
    const host = this.host;
    this.host = null;
    if (host) shut(host, code, why);
    for (const c of this.cl.values()) shut(c, code, why);
    this.cl.clear(); this.waiting.clear(); this.buf.clear(); this.bufN = 0; this.hbuf.clear();
    try { await this.ctx.storage.delete('host') } catch (e) {}
    if (this.meta) try { this.use.rq++; await this.lobby().drop(this.meta.code) } catch (e) {}
    clearTimeout(this.censusT); this.censusT = 0; this.names.clear();
    if (this.meta) try { await this.admin().drop(this.meta.ns, this.meta.code, this.takeUse()) } catch (e) {}
  }

  // ---- back office ----
  admin() { return this.env.ADMIN.get(this.env.ADMIN.idFromName('admin')) }

  // a player's hello: their name for the back office, and their guest account for the leaderboard (server rooms only).
  // The account token never travels further than here.
  hello(cid, msg) {
    let d = null;
    try { d = JSON.parse(msg) } catch (e) {}
    if (!d) return msg;
    if (!this.names.has(cid)) { this.names.set(cid, str(d.name, 12) || '?'); if (!d.rj) this.joins++; this.touch() }
    if (d.acct === undefined) return msg;
    const [id, tok] = String(d.acct).split('.');
    delete d.acct;
    if (this.game && ACCT_RE.test(id || '') && TOK_RE.test(tok || '')) {
      this.use.rq++;
      const p = this.stats().auth(id, tok, str(d.name, 12)).then(ok => { if (ok) this.accts.set(cid, id); return ok ? id : null }).catch(() => null);
      if (this.world) this.authP.set(cid, p);   // the online world waits for it before the hero comes in (worldJoin)
      // an account the back office banned does not play quick match until the ban ends
      this.bannedNow(id).then(b => { if (b) this.adminKick(cid, 0, 'ban') }).catch(() => {});
    }
    return JSON.stringify(d);
  }

  stats() { return this.env.STATS.get(this.env.STATS.idFromName('stats')) }

  // the bans, asked of the back office at most once a minute per room
  async bannedNow(id) {
    const now = Date.now();
    if (!this.banAt || now - this.banAt > 60000) { this.banAt = now; this.use.rq++; try { this.bans = new Map(await this.admin().banList()) } catch (e) {} }
    const until = this.bans && this.bans.get(id);
    return !!until && until > now;
  }

  // the match is over: every player with an account gets it on the leaderboard, and those still here see their points
  async record() {
    const g = this.game, r = g && this.run(() => g.results());
    if (!r) return;
    // every hero's weapon, for the back office's weapon numbers (whether or not anyone here has an account)
    if (r.weapons) { this.use.rq++; this.stats().weapons(r.weapons).catch(() => {}) }
    if (!r.players.length) return;
    const seen = new Set();   // one entry per account, even if it played in two tabs
    const players = r.players.filter(p => { const a = this.accts.get(p.cid); return a && !seen.has(a) && seen.add(a) }).map(p => Object.assign({ acct: this.accts.get(p.cid) }, p));
    if (!players.length) return;
    let res = null;
    this.use.rq++;
    try { res = await this.stats().record({ room: this.meta.code, total: r.total, time: r.time, players, score: r.score }) } catch (e) { return }
    for (const p of players) {
      const got = res && res[p.acct], c = this.cl.get(p.cid);
      if (got && c && !this.waiting.has(p.cid)) send(c, JSON.stringify(Object.assign({ t: '_r' }, got)));
    }
  }

  // the room's report to the back office, at most every 2 s
  touch() {
    if (this.censusT || !this.meta) return;
    this.censusT = setTimeout(() => {
      this.censusT = 0;
      if (this.ended && !this.host && !this.game) return;
      const g = this.game, attached = [...this.cl.keys()].filter(i => !this.waiting.has(i));
      const names = g ? (this.run(() => g.names()) || []) : (this.host ? [this.hostName || 'โฮสต์'] : []).concat(attached.map(i => this.names.get(i) || '?'));
      const c = { ns: this.meta.ns, c: this.meta.code, kind: g ? 'srv' : 'relay', qm: this.meta.qm ? 1 : 0, pub: this.pub, st: this.st,
        n: g ? attached.length : (this.host ? 1 : 0) + attached.length, names: names.slice(0, 32), joins: this.joins, u: this.takeUse() };
      // the game data version this server-run match plays (and why the published one was not used, if it was not)
      if (g) { const pj = this.run(() => g.project()); if (pj) { c.pv = pj.v; if (pj.err) c.perr = str(pj.err, 160) } }
      // who is connected to a server-run match, for the back office's kick and ban
      if (g) c.pl = attached.slice(0, 32).map(i => [i, this.names.get(i) || '?']);
      // the room and each match it starts are counted once, by the room itself (the back office may have restarted)
      if (!this.sentRoom) { c.nr = 1; this.sentRoom = 1 }
      if (this.st === 'play') { if (!this.sentPlay) { c.np = 1; this.sentPlay = 1 } } else if (this.st === 'lobby') this.sentPlay = 0;
      this.joins = 0;
      this.admin().census(c).catch(() => {});
    }, 2000);
  }

  takeUse() {
    const now = Date.now(), u = this.use;
    if (this.game) u.s += (now - this.useAt) / 1000;
    this.useAt = now; this.useSent = now; this.use = { rq: 0, wm: 0, s: 0 };
    return u;
  }

  // a message from the back office on the screen of everyone in this room
  announce(text) {
    this.use.rq++;
    const m = JSON.stringify({ t: '_a', m: str(text, 200) });
    let n = 0;
    if (this.host) { send(this.host, m); n++ }
    for (const [cid, c] of this.cl) if (!this.waiting.has(cid)) { send(c, m); n++ }
    return n;
  }

  async adminClose() { this.use.rq++; await this.endRoom(4000, 'admin') }

  // ---- the back office's live controls (game manager part 4) ----
  adminCommand(cmd) {
    this.use.rq++;
    if (!this.game) return { err: 'สั่งได้เฉพาะห้องที่เซิร์ฟเวอร์คำนวณแมตช์' };
    return this.run(() => this.game.command(cmd)) || { err: 'สั่งไม่สำเร็จ' };
  }
  // a player out of the match: told why, their hero leaves it, and this room does not take them back. With hours, their guest
  // account is also kept out of quick match that long (ArenaAdmin bans)
  async adminKick(cid, hours, why) {
    this.use.rq++;
    const c = this.cl.get(cid), name = this.names.get(cid), acct = this.accts.get(cid);
    if (!c && !name) return { err: 'ไม่พบผู้เล่นนี้ในห้อง' };
    this.kicked.add(cid);
    if (c) { send(c, JSON.stringify({ t: 'kick', why: why || (hours ? 'ban' : 'admin') })); this.cl.delete(cid); this.waiting.delete(cid); this.forget(cid); shut(c, 4001, 'kick') }
    if (this.game) this.run(() => this.game.leave(cid));
    let banned = 0;
    if (hours && acct) { this.use.rq++; try { await this.admin().ban(acct, name || '?', hours); banned = 1 } catch (e) {} }
    this.touch();
    return { ok: 1, name: name || '?', banned, noAcct: hours && !acct ? 1 : 0 };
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
    meter(this, this.env);
    const now = Date.now();
    this.sweep(now);
    const L = [];
    for (const r of this.rooms.values()) if (!r.qm && r.pub && r.st !== 'wait')
      L.push({ t: 'ri', v: r.v, c: r.c, name: r.name, host: r.host, n: r.n, max: r.max, st: r.st, lock: r.lock, fill: r.fill, size: r.size, ts: r.ts, hunt: r.hunt ? 1 : 0, at: r.born });
    L.sort((a, b) => b.at - a.at);
    return L.slice(0, 60);
  }

  // the online world's channel to enter: the fullest one with room (players meet), else the first number no channel uses
  world(v) {
    meter(this, this.env);
    const now = Date.now();
    this.sweep(now);
    let best = null;
    const used = new Set();
    for (const r of this.rooms.values()) {
      if (!r.world) continue;
      used.add(r.c);
      if (String(r.v) !== String(v) || r.n + this.holds(r.c, now) >= r.max) continue;
      if (!best || r.n > best.n || (r.n === best.n && r.c < best.c)) best = r;
    }
    if (best) { this.hold(best.c, now); return { code: best.c } }
    for (let i = 1; i < 100; i++) { const c = 'WRL' + String(i).padStart(2, '0'); if (!used.has(c)) { this.hold(c, now); return { code: c } } }
    return { err: 'full' };
  }

  // a seeker with the server's own game version plays in a room the server runs; any other version has a player host it
  quick(v, skip, allowSrv = 1) {
    meter(this, this.env);
    const now = Date.now(), srv = allowSrv && String(v) === String(GAME_VER) ? 1 : 0;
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

// The back office: live census of every room, daily numbers, settings, announcements, failed-login counting.
// One instance ('admin'). Room reports live in memory (rooms send them again on every change); settings and the daily
// numbers are saved.
// a Durable Object's own count of requests from the Worker, handed to the back office with a later request
// (at most once a minute, no timer: a waiting timer would keep the object awake and cost duration)
function meter(o, env) {
  if (!env || !env.ADMIN) return;
  o.useN = (o.useN || 0) + 1;
  const now = Date.now();
  if (now - (o.useAt || 0) < 60000) return;
  const n = o.useN; o.useN = 0; o.useAt = now;
  env.ADMIN.get(env.ADMIN.idFromName('admin')).usage({ rq: n }).catch(() => {});
}
const DEFAULT_CFG = { qm: 1, srv: 1, wait: 30, motd: '', qmMsg: '', pv: 0 };
const dayKey = t => new Date(t + 7 * 3600e3).toISOString().slice(0, 10);   // Thai calendar day
const hourKey = t => new Date(t).toISOString().slice(0, 13);                // UTC hour: the quota resets at 00:00 UTC (07:00 Thai)
// the Workers Free plan's daily Durable Objects allowance (https://developers.cloudflare.com/durable-objects/platform/pricing/)
const QUOTA = { rq: 100000, gs: 13000 };
export class ArenaAdmin extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.rooms = new Map();      // ns+code -> census
    this.fails = new Map();      // address -> [times]
    this.days = new Map();       // 'YYYY-MM-DD' -> {rooms, matches, joins, peak}
    // UTC 'YYYY-MM-DDTHH' -> {on: most players online, j joins, m matches, r rooms, rq Durable Object requests,
    // wm WebSocket messages received (billed 20:1), gs GB-seconds of server-run matches}: an estimate from the
    // server's own counters, two weeks kept
    this.hours = new Map();
    this.dirty = new Set(); this.flushT = 0;   // storage keys ('day:…', 'hr:…') to write
    ctx.blockConcurrencyWhile(async () => {
      this.conf = Object.assign({}, DEFAULT_CFG, (await ctx.storage.get('cfg')) || {});
      for (const [k, v] of await ctx.storage.list({ prefix: 'day:' })) this.days.set(k.slice(4), v);
      for (const [k, v] of await ctx.storage.list({ prefix: 'hr:' })) this.hours.set(k.slice(3), v);
      // the game data versions the World Editor published (conf.pv is the one every new match uses; 0 = the build's own)
      ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS projects(v INTEGER PRIMARY KEY, at INTEGER, note TEXT, size INTEGER, data TEXT)');
      // guest accounts kept out of quick match until a time (game manager part 4)
      ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS bans(acct TEXT PRIMARY KEY, name TEXT, at INTEGER, until INTEGER)');
    });
  }

  ban(acct, name, hours) {
    this.hit();
    const now = Date.now(), until = now + int(hours, 1, 720) * 3600e3;
    this.ctx.storage.sql.exec('INSERT OR REPLACE INTO bans(acct, name, at, until) VALUES (?, ?, ?, ?)', String(acct), str(name, 12), now, until);
    return { ok: 1, until };
  }
  unban(acct) { this.hit(); this.ctx.storage.sql.exec('DELETE FROM bans WHERE acct = ?', String(acct)); return { ok: 1 } }
  // [account, until] of the bans in force (the rooms keep a copy a minute)
  banList() { this.hit(); this.ctx.storage.sql.exec('DELETE FROM bans WHERE until <= ?', Date.now()); return this.ctx.storage.sql.exec('SELECT acct, until FROM bans').toArray().map(r => [r.acct, r.until]) }
  bansReport() { this.hit(); this.ctx.storage.sql.exec('DELETE FROM bans WHERE until <= ?', Date.now()); return { list: this.ctx.storage.sql.exec('SELECT acct, name, at, until FROM bans ORDER BY at DESC LIMIT 200').toArray().map(r => ({ ...r })) } }

  projectList() {
    this.hit();
    const list = this.ctx.storage.sql.exec('SELECT v, at, note, size FROM projects ORDER BY v DESC LIMIT 100').toArray().map(r => ({ ...r }));
    return { current: this.conf.pv | 0, list };
  }
  projectRow(v) { const r = this.ctx.storage.sql.exec('SELECT data FROM projects WHERE v = ?', int(v, 1, 1e9)).toArray()[0]; return r ? r.data : null }
  projectGet(v) { this.hit(); return this.projectRow(v) }
  // what a server-run room's game starts with (null: the build's own)
  liveProject() { this.hit(); const v = this.conf.pv | 0, d = v ? this.projectRow(v) : null; return d ? { v, data: d } : null }
  async projectPublish(data, note) {
    this.hit();
    if (!data || typeof data !== 'object' || Array.isArray(data)) return { err: 'ข้อมูลเกมไม่ถูกต้อง' };
    const text = JSON.stringify(data);
    if (text.length > PROJECT_MAX) return { err: 'ข้อมูลเกมใหญ่เกิน 1 MB' };
    const v = (this.ctx.storage.sql.exec('SELECT MAX(v) AS m FROM projects').toArray()[0].m | 0) + 1;
    this.ctx.storage.sql.exec('INSERT INTO projects(v, at, note, size, data) VALUES (?, ?, ?, ?, ?)', v, Date.now(), str(note, 120).trim(), text.length, text);
    // the newest hundred are kept (and the one in use)
    this.ctx.storage.sql.exec('DELETE FROM projects WHERE v <= ? AND v != ?', v - 100, this.conf.pv | 0);
    return Object.assign(await this.projectUse(v), { v });
  }
  async projectUse(v) {
    this.hit();
    v = int(v, 0, 1e9);
    if (v && !this.projectRow(v)) return { err: 'ไม่พบเวอร์ชันนี้' };
    this.conf = Object.assign({}, this.conf, { pv: v });
    await this.ctx.storage.put('cfg', this.conf);
    return { ok: 1, pv: v };
  }

  // every call into this object is one request on the quota
  hit() { this.hour(Date.now()).rq++ }

  cfg() { this.hit(); return this.conf }

  async setCfg(b) {
    this.hit();
    const c = this.conf, n = Object.assign({}, c);
    if ('qm' in b) n.qm = b.qm ? 1 : 0;
    if ('srv' in b) n.srv = b.srv ? 1 : 0;
    if ('wait' in b) n.wait = int(b.wait, 10, 120);
    if ('motd' in b) n.motd = str(b.motd, 200).trim();
    if ('qmMsg' in b) n.qmMsg = str(b.qmMsg, 120).trim();
    this.conf = n;
    await this.ctx.storage.put('cfg', n);
    return { ok: 1, cfg: n };
  }

  blocked(ip) { this.hit(); const now = Date.now(), L = (this.fails.get(ip) || []).filter(t => now - t < 900000); this.fails.set(ip, L); return L.length >= 10 }
  failed(ip) { this.hit(); const L = this.fails.get(ip) || []; L.push(Date.now()); this.fails.set(ip, L.slice(-20)) }

  day(now) {
    const k = dayKey(now);
    if (!this.days.has(k)) this.days.set(k, { rooms: 0, matches: 0, joins: 0, peak: 0 });
    this.mark('day:' + k);
    return this.days.get(k);
  }
  hour(now) {
    const k = hourKey(now);
    if (!this.hours.has(k)) this.hours.set(k, { on: this.online(), j: 0, m: 0, r: 0, rq: 0, wm: 0, gs: 0 });
    this.mark('hr:' + k);
    return this.hours.get(k);
  }
  mark(key) { this.dirty.add(key); if (!this.flushT) this.flushT = setTimeout(() => this.flush(), 10000) }
  async flush() {
    this.flushT = 0;
    const put = {};
    for (const k of this.dirty) { const v = k.startsWith('day:') ? this.days.get(k.slice(4)) : this.hours.get(k.slice(3)); if (v) put[k] = v }
    this.dirty.clear();
    if (Object.keys(put).length) await this.ctx.storage.put(put);
    const keep = [...this.days.keys()].sort().slice(-60);    // two months of history
    for (const k of [...this.days.keys()]) if (!keep.includes(k)) { this.days.delete(k); this.ctx.storage.delete('day:' + k).catch(() => {}) }
    const keepH = [...this.hours.keys()].sort().slice(-14 * 24);
    for (const k of [...this.hours.keys()]) if (!keepH.includes(k)) { this.hours.delete(k); this.ctx.storage.delete('hr:' + k).catch(() => {}) }
  }

  // a room's (or the lobby's, the leaderboard's) count of what it cost since it last said
  usage(u) { this.hit(); this.addUse(u) }
  addUse(u) {
    if (!u || typeof u !== 'object') return;
    const h = this.hour(Date.now());
    h.rq += int(u.rq, 0, 1e7); h.wm += int(u.wm, 0, 1e8);
    h.gs = Math.round((h.gs + Math.max(0, Math.min(86400, +u.s || 0)) * 0.128) * 10) / 10;   // 128 MB billed per second awake
  }

  online() { let n = 0; for (const r of this.rooms.values()) n += r.n; return n }

  // a room's report: who is in it and what it is doing; joins counts players who entered since its last report
  census(c) {
    this.hit();
    const now = Date.now(), k = c.ns + c.c, o = this.rooms.get(k), d = this.day(now), h = this.hour(now), u = c.u;
    delete c.u;
    if (c.nr) { d.rooms++; h.r++ }
    if (c.np) { d.matches++; h.m++ }
    delete c.nr; delete c.np;
    d.joins += Math.max(0, c.joins | 0); h.j += Math.max(0, c.joins | 0);
    this.rooms.set(k, Object.assign({ since: o ? o.since : now }, c, { t: now }));
    d.peak = Math.max(d.peak, this.online()); h.on = Math.max(h.on, this.online());
    this.addUse(u);
  }
  drop(ns, code, u) { this.hit(); this.rooms.delete(ns + code); this.addUse(u) }

  // the last 48 hours, oldest first (hours with nothing are zeros), and today's Durable Objects quota so far
  usageReport(now) {
    const hours = [];
    for (let i = 47; i >= 0; i--) {
      const k = hourKey(now - i * 3600e3), v = this.hours.get(k) || { on: 0, j: 0, m: 0, r: 0, rq: 0, wm: 0, gs: 0 };
      hours.push(Object.assign({ h: k }, v, { req: v.rq + Math.ceil(v.wm / 20) }));
    }
    const today = hourKey(now).slice(0, 10), H = new Date(now).getUTCHours() + new Date(now).getUTCMinutes() / 60;
    let req = 0, gs = 0;
    for (const [k, v] of this.hours) if (k.startsWith(today)) { req += v.rq + Math.ceil(v.wm / 20); gs += v.gs }
    const reset = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate() + 1);
    return { hours, quota: { day: today, req, gs: Math.round(gs), lim: QUOTA, reset, pace: H > .25 ? { req: Math.round(req / H * 24), gs: Math.round(gs / H * 24) } : null } };
  }

  state() {
    this.hit();
    const now = Date.now();
    for (const [k, r] of this.rooms) if (now - r.t > 7200000) this.rooms.delete(k);   // a room that went silent for two hours
    const days = [...this.days.entries()].sort((a, b) => a[0] < b[0] ? 1 : -1).slice(0, 14).map(([day, v]) => Object.assign({ day }, v));
    return Object.assign({ now, online: this.online(), rooms: [...this.rooms.values()].sort((a, b) => b.n - a.n || a.since - b.since), days, cfg: this.conf }, this.usageReport(now));
  }

  // a message on the screen of every player in a room right now
  async announce(text) {
    this.hit();
    if (!text) return { err: 'ข้อความว่าง' };
    let sent = 0;
    await Promise.all([...this.rooms.values()].map(async r => {
      try { sent += await this.env.ROOMS.get(this.env.ROOMS.idFromName(r.ns + r.c)).announce(text) } catch (e) {}
    }));
    return { ok: 1, players: sent };
  }
}

// Guest accounts and the leaderboard. A game makes its own account the first time it plays online (an id and a secret
// token kept in the browser); only the token's hash is stored. Matches the server itself ran count: their results come
// from the server's own simulation, not from a player's device. One instance ('stats'), SQLite tables.
const weekKey = t => { const d = new Date(t + 7 * 3600e3); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7); return d.toISOString().slice(0, 10) };   // Monday, Thai time
// points for one match: placement (1st 100 down to 0 for last), +50 for the win, +10 a kill; the match's game data may set other
// numbers (World Editor: RANK_POINTS in arena-ranks.js), kept in range here
const pt = (v, a, b, d) => Number.isFinite(v) ? Math.max(a, Math.min(b, Math.round(v))) : d;
const scoreOf = s => ({ place: pt(s && s.place, 0, 1000, 100), win: pt(s && s.win, 0, 1000, 50), kill: pt(s && s.kill, 0, 100, 10) });
const points = (place, total, kills, s = scoreOf()) => Math.round(s.place * (total > 1 ? (total - place) / (total - 1) : 1)) + (place === 1 ? s.win : 0) + s.kill * kills;
async function sha(s) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('') }
export class ArenaStats extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS players(id TEXT PRIMARY KEY, tok TEXT NOT NULL, name TEXT, created INTEGER, seen INTEGER,
        matches INTEGER DEFAULT 0, wins INTEGER DEFAULT 0, kills INTEGER DEFAULT 0, pts INTEGER DEFAULT 0, best INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS weekly(week TEXT, id TEXT, pts INTEGER DEFAULT 0, wins INTEGER DEFAULT 0, kills INTEGER DEFAULT 0, matches INTEGER DEFAULT 0, PRIMARY KEY(week, id));
      CREATE TABLE IF NOT EXISTS history(id TEXT, at INTEGER, place INTEGER, total INTEGER, kills INTEGER, lvl INTEGER, pts INTEGER, time INTEGER);
      CREATE INDEX IF NOT EXISTS players_pts ON players(pts DESC);
      CREATE INDEX IF NOT EXISTS weekly_pts ON weekly(week, pts DESC);
      CREATE INDEX IF NOT EXISTS history_id ON history(id, at DESC);
      CREATE TABLE IF NOT EXISTS wstat(day TEXT, w TEXT, h INTEGER, n INTEGER DEFAULT 0, wins INTEGER DEFAULT 0, top5 INTEGER DEFAULT 0,
        psum INTEGER DEFAULT 0, kills INTEGER DEFAULT 0, lsum INTEGER DEFAULT 0, kw INTEGER DEFAULT 0, PRIMARY KEY(day, w, h));
      CREATE TABLE IF NOT EXISTS wname(w TEXT PRIMARY KEY, name TEXT, ic TEXT);
      CREATE TABLE IF NOT EXISTS chars(id TEXT PRIMARY KEY, data TEXT, lvl INTEGER, at INTEGER);`);
  }

  // ---- the online world's characters (arena-mmo.js): up to CHAR_SLOTS per guest account, as the world's game last sent them ----
  charGet(id, slot = 0) {
    if (!ACCT_RE.test(id || '')) return null;
    const r = this.sql.exec('SELECT data FROM chars WHERE id = ?', charKey(id, slot)).toArray()[0];
    try { return r ? JSON.parse(r.data) : null } catch (e) { return null }
  }
  charPut(id, text, slot = 0) {
    if (!ACCT_RE.test(id || '') || typeof text !== 'string' || text.length > CHAR_MAX) return false;
    let lvl = 1;
    try { lvl = int(JSON.parse(text).lvl, 1, 999) } catch (e) { return false }
    this.sql.exec('INSERT INTO chars(id, data, lvl, at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, lvl = excluded.lvl, at = excluded.at',
      charKey(id, int(slot, 0, CHAR_SLOTS - 1)), text, lvl, Date.now());
    return true;
  }
  // every character of an account: [{slot, c}] (the row's slot from its key)
  charRows(id) {
    if (!ACCT_RE.test(id || '')) return [];
    const out = [];
    for (const r of this.sql.exec('SELECT id, data FROM chars WHERE id = ? OR id LIKE ?', id, id + '#%').toArray()) {
      const slot = r.id === id ? 0 : Number(r.id.slice(id.length + 1));
      if (!Number.isInteger(slot) || slot < 0 || slot >= CHAR_SLOTS) continue;
      try { out.push({ slot, c: JSON.parse(r.data) }) } catch (e) {}
    }
    return out.sort((a, b) => a.slot - b.slot);
  }
  // the account's highest level (a hybrid class needs one character this far)
  charTop(id) {
    if (!ACCT_RE.test(id || '')) return 0;
    const r = this.sql.exec('SELECT MAX(lvl) AS m FROM chars WHERE id = ? OR id LIKE ?', id, id + '#%').toArray()[0];
    return r && r.m ? r.m | 0 : 0;
  }
  async owns(id, tok) {
    const p = this.sql.exec('SELECT tok FROM players WHERE id = ?', id).toArray()[0];
    return !!p && p.tok === await sha(tok);
  }
  // the menu's character window: this account's characters (its token must match)
  async charInfo(id, tok) {
    meter(this, this.env);
    if (!await this.owns(id, tok)) return { none: 1 };
    const slots = this.charRows(id).map(({ slot, c }) => ({ slot, name: str(c.name, 12), lvl: int(c.lvl, 1, 999), cls: typeof c.cls === 'string' ? str(c.cls, 16) : null,
      beat: c.beat && typeof c.beat === 'object' ? Object.keys(c.beat).length : 0, play: Math.max(0, +c.play || 0) | 0, saved: +c.saved || 0 }));
    if (!slots.length) return { none: 1, slots: [], top: 0 };
    return { slots, top: Math.max(...slots.map(x => x.lvl)) };
  }
  async charDel(id, tok, slot) {
    meter(this, this.env);
    if (!await this.owns(id, tok)) return { err: 'account' };
    this.sql.exec('DELETE FROM chars WHERE id = ?', charKey(id, int(slot, 0, CHAR_SLOTS - 1)));
    return { ok: 1 };
  }

  // one server-run match: every hero's weapon at the end (n), its place (wins, top 5, place sum), the hero's kills and level,
  // and the hero kills made holding each weapon (kw). Rows per Thai day; w '*' counts the matches; 90 days kept.
  weapons(m) {
    const day = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10), W = /^[A-Za-z0-9_+-]{1,24}$/;
    if (!m || !Array.isArray(m.heroes)) return;
    const up = (w, h, n, wins, top5, psum, kills, lsum, kw) => this.sql.exec(`INSERT INTO wstat(day, w, h, n, wins, top5, psum, kills, lsum, kw) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(day, w, h) DO UPDATE SET n = n + excluded.n, wins = wins + excluded.wins, top5 = top5 + excluded.top5, psum = psum + excluded.psum,
      kills = kills + excluded.kills, lsum = lsum + excluded.lsum, kw = kw + excluded.kw`, day, w, h, n, wins, top5, psum, kills, lsum, kw);
    up('*', 0, 1, 0, 0, 0, 0, 0, 0);
    for (const x of m.heroes.slice(0, 64)) {
      if (!x || !W.test(x.w || '')) continue;
      const p = int(x.p, 1, 64);
      up(x.w, x.h ? 1 : 0, 1, p === 1 ? 1 : 0, p <= 5 ? 1 : 0, p, int(x.k, 0, 999), int(x.l, 1, 99), 0);
    }
    for (const x of (m.kills || []).slice(0, 200)) if (x && W.test(x.w || '')) up(x.w, x.h ? 1 : 0, 0, 0, 0, 0, 0, 0, int(x.n, 0, 999));
    for (const [w, v] of Object.entries(m.names || {}).slice(0, 80)) if (W.test(w) && Array.isArray(v))
      this.sql.exec('INSERT INTO wname(w, name, ic) VALUES (?, ?, ?) ON CONFLICT(w) DO UPDATE SET name = excluded.name, ic = excluded.ic', w, str(v[0], 40), str(v[1], 8));
    const old = new Date(Date.now() + 7 * 3600e3 - 90 * 86400e3).toISOString().slice(0, 10);
    this.sql.exec('DELETE FROM wstat WHERE day < ?', old);
  }

  weaponReport(days) {
    const since = new Date(Date.now() + 7 * 3600e3 - (int(days, 1, 90) - 1) * 86400e3).toISOString().slice(0, 10);
    const rows = this.sql.exec(`SELECT s.w, s.h, SUM(s.n) AS n, SUM(s.wins) AS wins, SUM(s.top5) AS top5, SUM(s.psum) AS psum, SUM(s.kills) AS kills,
      SUM(s.lsum) AS lsum, SUM(s.kw) AS kw, MAX(x.name) AS name, MAX(x.ic) AS ic FROM wstat s LEFT JOIN wname x ON x.w = s.w
      WHERE s.day >= ? AND s.w != '*' GROUP BY s.w, s.h`, since).toArray();
    const mt = this.sql.exec("SELECT SUM(n) AS n FROM wstat WHERE day >= ? AND w = '*'", since).toArray()[0];
    return { since, days: int(days, 1, 90), matches: (mt && mt.n) || 0, rows };
  }

  // a new account is made on first use; after that the token must match
  async auth(id, tok, name) {
    const h = await sha(tok), now = Date.now(), row = this.sql.exec('SELECT tok FROM players WHERE id = ?', id).toArray()[0];
    if (!row) { this.sql.exec('INSERT INTO players(id, tok, name, created, seen) VALUES (?, ?, ?, ?, ?)', id, h, name || '?', now, now); return true }
    if (row.tok !== h) return false;
    this.sql.exec('UPDATE players SET name = ?, seen = ? WHERE id = ?', name || '?', now, id);
    return true;
  }

  record(m) {
    const now = Date.now(), week = weekKey(now), total = int(m.total, 1, 64), out = {}, sc = scoreOf(m.score);
    for (const p of m.players) {
      const place = int(p.place, 1, 64), kills = int(p.kills, 0, 999), won = place === 1 ? 1 : 0, pts = points(place, total, kills, sc);
      this.sql.exec(`UPDATE players SET matches = matches + 1, wins = wins + ?, kills = kills + ?, pts = pts + ?,
        best = CASE WHEN best = 0 OR ? < best THEN ? ELSE best END WHERE id = ?`, won, kills, pts, place, place, p.acct);
      this.sql.exec(`INSERT INTO weekly(week, id, pts, wins, kills, matches) VALUES (?, ?, ?, ?, ?, 1)
        ON CONFLICT(week, id) DO UPDATE SET pts = pts + excluded.pts, wins = wins + excluded.wins, kills = kills + excluded.kills, matches = matches + 1`, week, p.acct, pts, won, kills);
      this.sql.exec('INSERT INTO history(id, at, place, total, kills, lvl, pts, time) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', p.acct, now, place, total, kills, int(p.lvl, 1, 99), pts, int(m.time, 0, 99999));
      this.sql.exec('DELETE FROM history WHERE id = ? AND rowid NOT IN (SELECT rowid FROM history WHERE id = ? ORDER BY at DESC, rowid DESC LIMIT 30)', p.acct, p.acct);
      out[p.acct] = { pts, place, total, week: this.rankIn(week, p.acct) };
    }
    return out;
  }

  rankIn(week, id) {
    const me = this.sql.exec('SELECT pts FROM weekly WHERE week = ? AND id = ?', week, id).toArray()[0];
    return me ? this.sql.exec('SELECT COUNT(*) AS n FROM weekly WHERE week = ? AND pts > ?', week, me.pts).one().n + 1 : 0;
  }

  async board(me) {
    meter(this, this.env);
    const week = weekKey(Date.now());
    const top = this.sql.exec(`SELECT w.id, p.name, w.pts, w.wins, w.kills, w.matches FROM weekly w JOIN players p ON p.id = w.id
      WHERE w.week = ? ORDER BY w.pts DESC, w.wins DESC LIMIT 50`, week).toArray();
    const all = this.sql.exec('SELECT id, name, pts, wins, kills, matches FROM players WHERE matches > 0 ORDER BY pts DESC, wins DESC LIMIT 50').toArray();
    const out = { week, top: top.map(r => ({ name: r.name, pts: r.pts, wins: r.wins, kills: r.kills, matches: r.matches, you: me && r.id === me[0] ? 1 : undefined })),
      all: all.map(r => ({ name: r.name, pts: r.pts, wins: r.wins, kills: r.kills, matches: r.matches, you: me && r.id === me[0] ? 1 : undefined })),
      players: this.sql.exec('SELECT COUNT(*) AS n FROM players WHERE matches > 0').one().n };
    if (me) {
      const row = this.sql.exec('SELECT tok, name, matches, wins, kills, pts, best FROM players WHERE id = ?', me[0]).toArray()[0];
      if (row && row.tok === await sha(me[1])) {
        const wk = this.sql.exec('SELECT pts, wins, kills, matches FROM weekly WHERE week = ? AND id = ?', week, me[0]).toArray()[0] || { pts: 0, wins: 0, kills: 0, matches: 0 };
        out.me = { name: row.name, matches: row.matches, wins: row.wins, kills: row.kills, pts: row.pts, best: row.best, week: wk, weekRank: this.rankIn(week, me[0]),
          allRank: row.matches ? this.sql.exec('SELECT COUNT(*) AS n FROM players WHERE pts > ? AND matches > 0', row.pts).one().n + 1 : 0 };
        out.recent = this.sql.exec('SELECT at, place, total, kills, lvl, pts, time FROM history WHERE id = ? ORDER BY at DESC, rowid DESC LIMIT 20', me[0]).toArray();
      }
    }
    return out;
  }
}
