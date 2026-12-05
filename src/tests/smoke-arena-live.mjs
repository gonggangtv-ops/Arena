// Game data published from the World Editor in a server-run match (src/server/game-host.js open(...{project}), arena-project.js
// versions), outside the Worker:
//  · a published version is checked by the room's game and used: the start names it (pv) and the heroes are built from it
//  · a version that fails the game's checks is turned down with the reason, and the match runs on the build's own data
// Run: node src/tests/smoke-arena-live.mjs
import { createGame } from '../server/gen/arena-game.js';
import assert from 'node:assert/strict';

const room = (code, project) => {
  const out = { start: null, snap: null };
  const tr = { kind: 'cf', budget: 1e9, rate: 15, up: true, close() {}, setState() {}, card() {}, kick() {},
    send(cid, m) { if (m.t === 'start') out.start = m }, snap(cid, s) { out.snap = s } };
  const g = createGame();
  g.open(code, tr, { wait: 1, project });
  g.join('ann', { t: 'hello', v: g.ver, name: 'Ann', look: 1, qm: 1 });
  return { g, out };
};
const data = { version: 2, seed: null, kinds: {}, spawns: {}, meteor: {}, layout: {}, tuning: { 'heroes.base.hp': 1234, 'weapons.sword.n': 'ดาบทดสอบ' } };
const A = room('LIVEA', { v: 3, data: JSON.stringify(data) });
const B = room('LIVEB', { v: 4, data: { ...data, tuning: { 'heroes.base.nope': 1 } } });
const C = room('LIVEC', null);
assert.deepEqual(A.g.project(), { v: 3, err: '' });
assert.equal(B.g.project().v, 0);
assert.ok(B.g.project().err.length > 0, 'the reason it was turned down');
assert.deepEqual(C.g.project(), { v: 0, err: '' });

const talk = setInterval(() => { for (const r of [A, B, C]) r.g.msg('ann', { t: 'p' }) }, 500);
await new Promise(r => setTimeout(r, 11500));
clearInterval(talk);
for (const r of [A, B, C]) { assert.equal(r.g.stats().state, 'play'); for (let i = 0; i < 20; i++) r.g.tick(1 / 30) }
const maxHp = r => { const me = r.out.snap.h.find(h => h[0] === r.out.start.you); return me[7] };
assert.equal(A.out.start.pv, 3, 'the start names the version');
assert.equal(maxHp(A), 1234, 'heroes built from the published data');
assert.equal(B.out.start.pv, undefined);
assert.equal(C.out.start.pv, undefined);
assert.equal(maxHp(B), maxHp(C), 'a version turned down plays like the build');
assert.notEqual(maxHp(C), 1234);
for (const r of [A, B, C]) r.g.dispose();
console.log(JSON.stringify({ ok: 1, published: maxHp(A), build: maxHp(C), turnedDown: B.g.project().err.slice(0, 60) }));
setTimeout(() => process.exit(0), 50);
