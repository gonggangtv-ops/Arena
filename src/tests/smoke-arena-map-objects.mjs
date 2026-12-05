// Objects the World Editor adds to or takes off a seed's map (game manager part 5: arena-project.js objects / placeObjects,
// arena-population.js addObject / removeObject), in matches the Cloudflare room runs, outside the Worker:
//  · the data needs a fixed seed, and passes the game's checks as version 4
//  · taken off: a chest stays in its list marked gone (its collider too) and is already open, so nobody opens it; a ground item
//    is not in the match; a merchant and a player spawn are marked gone. No other object's id moves
//  · added: a chest, a gilded chest, a merchant and a player spawn go at the end of their lists, where they were put
//  · the build's own map (no objects) is the map as generated
//  · all or nothing: one spot that is not free undoes every change (the map as generated) and the match says why
// Run: node src/tests/smoke-arena-map-objects.mjs
import { createGame } from '../server/gen/arena-game.js';
import assert from 'node:assert/strict';

const SEED = 424242;
const quiet = { kind: 'cf', budget: 1e9, rate: 15, up: true, close() {}, setState() {}, card() {}, kick() {}, send() {}, snap() {} };
const base = { version: 2, seed: SEED, kinds: {}, spawns: {}, meteor: {}, layout: {}, tuning: {} };
async function match(code, data) {
  const g = createGame();
  g.open(code, quiet, { wait: 1, project: { v: 7, data } });
  g.join('ann', { t: 'hello', v: g.ver, name: 'Ann', look: 1, qm: 1 });
  const talk = setInterval(() => g.msg('ann', { t: 'p' }), 500);
  await new Promise(r => setTimeout(r, 11500));
  clearInterval(talk);
  assert.equal(g.stats().state, 'play');
  return g;
}

// objects without a fixed seed are turned down
{
  const g = createGame();
  g.open('NOSEE', quiet, { wait: 1, project: { v: 2, data: { ...base, seed: null, objects: { add: [{ k: 'box', x: 100, y: 100 }], remove: [] } } } });
  assert.equal(g.project().v, 0);
  g.dispose();
}

// the map as generated
const A = await match('MAPAA', base);
const before = A.map();
A.dispose();
assert.equal(before.seed, SEED);
assert.ok(before.boxes.length > 10 && before.npcs.length > 1 && before.spawns.length > 4, JSON.stringify([before.boxes.length, before.npcs.length, before.spawns.length]));
assert.ok(before.boxes.every(b => !b.gone && !b.added) && before.rocksGone === 0);

// take a chest, a merchant, a spawn and an item off, and put new ones where they stood (those spots are free now)
const box = before.boxes[3], npc = before.npcs[0], sp = before.spawns[0], box2 = before.boxes[5];
const objects = {
  remove: ['boxes.3', 'boxes.5', 'npcs.0', 'spawns.0', 'items.7'],
  add: [{ k: 'box', x: box.x, y: box.y }, { k: 'box', x: box2.x, y: box2.y, vault: 1 }, { k: 'npc', x: npc.x, y: npc.y }, { k: 'spawn', x: sp.x, y: sp.y }]
};
const B = await match('MAPBB', { ...base, objects });
assert.deepEqual(B.project(), { v: 7, err: '' });
const after = B.map();
assert.equal(after.issue, '', 'every object placed: ' + after.issue);
const nb = before.boxes.length;
assert.equal(after.boxes.length, nb + 2);
assert.ok(after.boxes[3].gone && after.boxes[5].gone && after.rocksGone === 2, 'chests 3 and 5 taken off with their colliders');
assert.ok(after.openBoxes.includes(3) && after.openBoxes.includes(5), 'nobody opens a chest that is gone');
assert.deepEqual(after.boxes.slice(0, nb).map(b => [b.i, b.x, b.y]).filter(b => b[0] !== 3 && b[0] !== 5), before.boxes.map(b => [b.i, b.x, b.y]).filter(b => b[0] !== 3 && b[0] !== 5), 'the other chests stay put with their ids');
assert.deepEqual([after.boxes[nb], after.boxes[nb + 1]].map(b => [b.x, b.y, b.added, b.vault]), [[box.x, box.y, 1, 0], [box2.x, box2.y, 1, 1]]);
assert.ok(!after.openBoxes.includes(nb) && !after.openBoxes.includes(nb + 1), 'the added chests can be opened');
assert.equal(after.npcs.length, before.npcs.length + 1);
assert.ok(after.npcs[0].gone && after.npcs.at(-1).added && after.npcs.at(-1).x === npc.x);
assert.equal(after.spawns.length, before.spawns.length + 1);
assert.ok(after.spawns[0].gone && after.spawns.at(-1).added);
assert.equal(after.items, before.items, 'the item list keeps its length (ids)');
assert.equal(after.live, before.live - 1, 'one item fewer in the match');
const gone = before.itemIds[7];
assert.ok(before.liveIds.includes(gone) && !after.liveIds.includes(gone), 'the item taken off is not in the match');
// a run of the match on this map: no error from the objects
for (let i = 0; i < 30 * 60; i++) { B.tick(1 / 30); if (i % 30 === 0) B.msg('ann', { t: 'p' }) }
B.dispose();

// all or nothing: the second spot is on a chest that is still there, so the first change (chest 3 swapped for a new one) and the
// merchant taken off are undone too, and the match says why
const C = await match('MAPCC', { ...base, objects: { remove: ['boxes.3', 'npcs.0'], add: [{ k: 'box', x: box.x, y: box.y }, { k: 'npc', x: before.boxes[8].x, y: before.boxes[8].y }] } });
const kept = C.map();
C.dispose();
assert.ok(kept.issue, 'the match says why the objects were not placed');
const plain = m => ({ boxes: m.boxes.map(b => [b.i, b.x, b.y, b.gone, b.added]), npcs: m.npcs.map(n => [n.i, n.x, n.y, n.gone]), spawns: m.spawns.map(s => [s.x, s.y, s.gone]), rocksGone: m.rocksGone, live: m.live });
assert.deepEqual(plain(kept), plain(before), 'the map as generated');
console.log(JSON.stringify({ ok: 1, seed: SEED, boxes: [nb, after.boxes.length], npcs: [before.npcs.length, after.npcs.length], spawns: [before.spawns.length, after.spawns.length], items: [before.live, after.live] }));
setTimeout(() => process.exit(0), 50);
