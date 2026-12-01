// Coming back into a server-run match (src/arena-rejoin.js in the game the Cloudflare room runs), outside the Worker:
//  · a player who leaves mid-match leaves their hero to a bot, and the room still holds it for them (holds())
//  · their hello with rj:1 gives the same hero back under their own name, with the match start sent again and what
//    changed in the world since it began; snapshots reach them again and their input moves the hero
//  · an id the match never had, a removed player and a finished match are turned away (t:'rjx')
// Run: node src/tests/smoke-arena-rejoin.mjs
import { createGame } from '../server/gen/arena-game.js';
import assert from 'node:assert/strict';

const out = { msgs: [], snaps: {}, kicked: [], last: {} };
const tr = { kind: 'cf', budget: 1e9, rate: 15, up: true, close() {}, setState() {}, card() {},
  send(cid, m) { out.msgs.push([cid, m]) }, snap(cid, s) { out.snaps[cid] = (out.snaps[cid] || 0) + 1; out.last[cid] = s }, kick(cid) { out.kicked.push(cid) } };
const g = createGame();
g.open('RJOIN', tr, { wait: 1 });
const hello = (name, look) => ({ t: 'hello', v: g.ver, name, look, qm: 1 });
g.join('ann', hello('Ann', 1));
g.join('bo', hello('Bo', 2));
const talk = setInterval(() => { for (const c of ['ann', 'bo']) if (g.knows(c)) g.msg(c, { t: 'p' }) }, 500);
await new Promise(r => setTimeout(r, 12500));   // the countdown: 10 s after the last join
clearInterval(talk);
assert.equal(g.stats().state, 'play');
const start = cid => out.msgs.filter(([c, m]) => c === cid && m.t === 'start').map(([, m]) => m);
const s0 = start('ann')[0];
assert.ok(s0 && s0.you > 0, 'ann got the start');
const step = n => { for (let i = 0; i < n; i++) { g.tick(1 / 30); if (i % 15 === 0) for (const c of ['ann', 'bo']) if (g.knows(c)) g.msg(c, { t: 'p' }) } };
step(30 * 25);   // past the drop: everyone is on the ground

// Ann's tab closes: her hero goes on as a bot, and the room knows she may come back
g.leave('ann');
assert.equal(g.knows('ann'), false);
assert.equal(g.holds('ann'), true);
step(30 * 3);
const before = out.snaps.ann || 0;

// she comes back with the same id
g.join('ann', Object.assign(hello('Ann', 1), { rj: 1 }));
const s1 = start('ann')[1];
assert.ok(s1, 'a new start for the rejoin');
assert.equal(s1.you, s0.you, 'the same hero');
assert.equal(s1.seed, s0.seed); assert.deepEqual(s1.cfg, s0.cfg);
const row = s1.heroes.find(h => h[0] === s1.you);
assert.equal(row[1], 'Ann', 'her own name again, not the bot one');
assert.equal(row[3], 1, 'a player again');
assert.ok(s1.rj && Array.isArray(s1.rj.bx) && Array.isArray(s1.rj.it) && Array.isArray(s1.rj.tb) && Array.isArray(s1.rj.tm) && s1.rj.dr === 1, JSON.stringify(Object.keys(s1.rj || {})));
assert.ok(s1.rj.it.length > 50, 'items on the ground');
assert.equal(g.knows('ann'), true);
step(30 * 2);
assert.ok((out.snaps.ann || 0) > before + 20, 'snapshots again');
const me0 = out.last.ann.me;
assert.equal(me0[0], s1.you, 'her own numbers in the snapshot');
const heroAt = () => { const h = out.last.ann.h.find(r => r[0] === s1.you); return h && [h[1], h[2]] };
const p0 = heroAt();
for (let i = 0; i < 30 * 3; i++) { g.tick(1 / 30); if (i % 6 === 0) g.msg('ann', { t: 'i', mx: 1, my: 0, a: 0, b: 0 }) }
const p1 = heroAt();
assert.ok(p0 && p1 && Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) > 80, 'her input moves the hero: ' + JSON.stringify([p0, p1]));

// a refresh before the 9 s drop: the hello arrives while she is still known; she gets the start again
g.join('ann', Object.assign(hello('Ann', 1), { rj: 1 }));
assert.equal(start('ann').length, 3);
assert.equal(start('ann')[2].you, s0.you);

// turned away: an id this match never had
g.join('zed', Object.assign(hello('Zed', 0), { rj: 1 }));
assert.deepEqual(out.msgs.filter(([c, m]) => c === 'zed').map(([, m]) => m), [{ t: 'rjx', w: 'none' }]);
assert.ok(out.kicked.includes('zed'));
// an ordinary hello in the middle of the match is still 'busy'
g.join('new', hello('New', 0));
assert.deepEqual(out.msgs.filter(([c]) => c === 'new').map(([, m]) => m.t), ['busy']);

// the match ends: nothing to come back to
g.leave('bo');
let n = 0;
while (!g.over && n < 30 * 1500) { g.tick(1 / 30); if (++n % 30 === 0) g.msg('ann', { t: 'p' }) }
assert.ok(g.over);
g.join('bo', Object.assign(hello('Bo', 2), { rj: 1 }));
assert.deepEqual(out.msgs.filter(([c, m]) => c === 'bo' && m.t === 'rjx').map(([, m]) => m.w), ['over']);
assert.equal(g.holds('ann'), false);
g.dispose();
console.log(JSON.stringify({ ok: 1, hero: s0.you, items: s1.rj.it.length, openBoxes: s1.rj.bx.length, felled: s1.rj.tb.length, moved: Math.round(Math.hypot(p1[0] - p0[0], p1[1] - p0[1])) }));
setTimeout(() => process.exit(0), 50);
