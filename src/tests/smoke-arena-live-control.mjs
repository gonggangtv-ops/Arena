// The back office's live controls of a match the Cloudflare room runs (game manager part 4: game-host.js command(), b.js DN_OFF,
// arena-supply.js SUP.dropNow), outside the Worker:
//  · before the match has started (or during the sky drop) every command is turned down with the reason
//  · "a crate now" announces a supply crate (t:'sup') at once
//  · "night now": dusk falls and night starts 15 s later; the snapshots carry the clock's shift (dn) so players see the same;
//    asking for night at night is turned down; "day now" brings the morning 14 s later
//  · "close the storm now" starts the next shrink within 3 s; an unknown command is turned down
// Run: node src/tests/smoke-arena-live-control.mjs
import { createGame } from '../server/gen/arena-game.js';
import assert from 'node:assert/strict';

const ev = [];
let snap = null;
const tr = { kind: 'cf', budget: 1e9, rate: 15, up: true, close() {}, setState() {}, card() {}, kick() {},
  send() {}, snap(cid, s) { snap = s; for (const [, e] of s.e) ev.push({ g: s.g, e }) } };
const g = createGame();
g.open('CTRLS', tr, { wait: 1 });
assert.ok(g.command('supply').err, 'no match yet');
g.join('ann', { t: 'hello', v: g.ver, name: 'Ann', look: 1, qm: 1 });
const talk = setInterval(() => g.msg('ann', { t: 'p' }), 500);
await new Promise(r => setTimeout(r, 11500));
clearInterval(talk);
assert.equal(g.stats().state, 'play');
const run = s => { for (let i = 0; i < s * 30; i++) { g.tick(1 / 30); if (i % 30 === 0) g.msg('ann', { t: 'p' }) } };
// the sky drop first: commands wait for it
const dropping = () => ['pick', 'fall', 'wait'].includes(g.stats().drop);
if (dropping()) { assert.match(g.command('night').err, /กระโดดร่ม/); for (let s = 0; dropping() && s < 60; s++) run(1) }
assert.ok(!dropping(), 'the sky drop ended: ' + g.stats().drop);
run(2);

const sup0 = ev.filter(x => x.e.t === 'sup').length;
const s1 = g.command('supply');
assert.ok(s1.ok && /กล่องเสบียง/.test(s1.msg), JSON.stringify(s1));
run(1);
assert.equal(ev.filter(x => x.e.t === 'sup').length, sup0 + 1, 'the crate is announced');

assert.equal(g.clock().night, false);
const n1 = g.command('night');
assert.ok(n1.ok, JSON.stringify(n1));
run(1);
assert.equal(g.clock().night, false, 'dusk first');
assert.ok(snap.dn > 0, 'snapshots carry the shift: ' + snap.dn);
run(16);
assert.equal(g.clock().night, true, 'night after 15 s');
assert.match(g.command('night').err, /กลางคืน/);
const d1 = g.command('day');
assert.ok(d1.ok, JSON.stringify(d1));
run(16);
assert.equal(g.clock().night, false, 'morning after 14 s');

const z = g.clock();
let storm = z.zone;
if (z.zone === 'wait') {
  const k = g.command('shrink');
  assert.ok(k.ok, JSON.stringify(k));
  run(4);
  assert.equal(g.clock().zone, 'shrink', 'the storm closes');
  storm = 'wait → shrink';
  assert.match(g.command('shrink').err, /หด/);
}
assert.match(g.command('nope').err, /ไม่รู้จัก/);
g.dispose();
console.log(JSON.stringify({ ok: 1, crates: ev.filter(x => x.e.t === 'sup').length, dn: snap.dn, storm }));
setTimeout(() => process.exit(0), 50);
