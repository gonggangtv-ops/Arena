// The game the Cloudflare room runs for quick match (src/server/gen/arena-game.js, built by src/build.py), outside the Worker:
//  · two rooms in one process share no state and leak nothing onto globalThis
//  · a room counts down, starts with its players, and plays a full 32-hero match to the end; time per step is reported
//  · once over, results() gives each human's place, kills and level for the leaderboard (ArenaStats)
//  · a player who stops talking is dropped after 9 s, as in a browser host
// Run: node src/tests/smoke-arena-server-game.mjs
import { createGame, GAME_VER } from '../server/gen/arena-game.js';
import assert from 'node:assert/strict';

const before = new Set(Object.keys(globalThis));
function room(code) {
  const out = { snaps: 0, bytes: 0, sent: [], kicked: [] };
  const tr = { kind: 'cf', budget: 1e9, rate: 15, up: true, close() {}, setState() {}, card() {},
    send(cid, m) { out.sent.push([cid, m.t]) }, snap(cid, s) { out.snaps++; out.bytes += JSON.stringify(s).length }, kick(cid) { out.kicked.push(cid) } };
  const g = createGame();
  g.open(code, tr);
  return { g, out };
}
const A = room('AAAAA'), B = room('BBBBB');
A.g.join('ann', { t: 'hello', v: A.g.ver, name: 'Ann', look: 1, qm: 1 });
A.g.join('bo', { t: 'hello', v: A.g.ver, name: 'Bo', look: 2, qm: 1 });
B.g.join('xi', { t: 'hello', v: B.g.ver, name: 'Xi', look: 0, qm: 1 });
assert.equal(A.g.humans, 2); assert.equal(B.g.humans, 1);
assert.ok(A.out.sent.some(([c, t]) => c === 'ann' && t === 'lobby'));
// Ann keeps talking; Bo goes quiet and must be dropped; Xi keeps talking
const talk = setInterval(() => { A.g.msg('ann', { t: 'p' }); B.g.msg('xi', { t: 'p' }) }, 500);
await new Promise(r => setTimeout(r, 42000));   // the lobby's 30 s countdown (+10 s for each join) runs on its own
clearInterval(talk);
const sa = A.g.stats(), sb = B.g.stats();
assert.equal(sa.state, 'play'); assert.equal(sb.state, 'play');
assert.deepEqual(A.out.kicked, ['bo']); assert.equal(sa.clients, 1); assert.equal(sb.clients, 1);
assert.equal(sa.alive, 32); assert.equal(sb.alive, 32);
// one room plays to the end in fast steps; the other has not moved meanwhile
let n = 0; const t0 = Date.now();
while (!A.g.over && n < 30 * 1500) { A.g.tick(1 / 30); if (++n % 30 === 0) A.g.msg('ann', { t: 'i', mx: .3, my: 0, a: 0, b: 0 }) }
const ms = (Date.now() - t0) / n;
assert.ok(A.g.over, 'the match ended');
assert.equal(A.g.stats().alive, 1);
assert.equal(B.g.stats().alive, 32);
// the result the leaderboard records: every human in the match once, Ann's place among all 32 heroes
const res = A.g.results();
assert.ok(res && res.total === 32 && res.time > 0, 'results once over');
assert.deepEqual(res.players.map(p => p.cid), ['ann']);
const ann = res.players[0];
assert.ok(ann.place >= 1 && ann.place <= 32 && ann.name === 'Ann' && ann.lvl >= 1, JSON.stringify(ann));
assert.equal(B.g.results(), null);
const leaked = Object.keys(globalThis).filter(k => !before.has(k));
assert.deepEqual(leaked, []);
A.g.dispose(); B.g.dispose();
console.log(JSON.stringify({ version: GAME_VER, steps: n, gameSeconds: Math.round(n / 30), msPerStep: +ms.toFixed(2), annPlace: ann.place, snapshots: A.out.snaps,
  snapshotKB: +(A.out.bytes / A.out.snaps / 1024).toFixed(2), dropped: A.out.kicked }));
setTimeout(() => process.exit(0), 50);
