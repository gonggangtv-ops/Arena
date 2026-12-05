// The match settings the World Editor publishes (game manager part 3a: arena-catalog.js events / loot / bots), in a full match
// the Cloudflare room runs (src/server/game-host.js open(...{project})), outside the Worker:
//  · every new setting is a catalog field, checked like the rest; a value out of range turns the version down
//  · the published numbers reach the game: supply drops, bounty, sky drop, leaderboard points, loot weights and odds, bots
//  · supply drops come at the published times (two, the third switched off), warned the published seconds ahead, and hold
//    SSR gear with no gold or tome; the bounty comes before 3 kills and pays the published gold; bots wait longer between decisions;
//    the results hand the published points to the leaderboard
//  · the build's own data keeps the numbers as they were
// Run: node src/tests/smoke-arena-match-tuning.mjs
import { createGame } from '../server/gen/arena-game.js';
import assert from 'node:assert/strict';

const tuning = {
  'events.supply.AT.0': 40, 'events.supply.AT.1': 70, 'events.supply.AT.2': 0, 'events.supply.WARN': 10, 'events.supply.SSR': 1,
  'events.supply.GOLD': 0, 'events.supply.TOME': 0, 'events.supply.ALIVE': 2,
  'events.bounty.MIN': 1, 'events.bounty.G0': 500, 'events.bounty.GK': 0,
  'events.drop.PICKN': 5, 'events.score.kill': 25, 'events.score.win': 80,
  'loot.chest.w.0': 0, 'loot.chest.w.4': 50, 'loot.odds.chest': 1,
  'bots.behavior.think': 2, 'bots.behavior.grace': 5
};
const data = { version: 2, seed: null, kinds: {}, spawns: {}, meteor: {}, layout: {}, tuning };

// a value out of range is turned down with the reason; the room plays the build's data
{
  const g = createGame();
  g.open('BADTU', { kind: 'cf', budget: 1e9, rate: 15, up: true, close() {}, setState() {}, card() {}, kick() {}, send() {}, snap() {} },
    { wait: 1, project: { v: 9, data: { ...data, tuning: { 'events.supply.SSR': 2 } } } });
  assert.equal(g.project().v, 0);
  assert.match(g.project().err, /events\.supply\.SSR/);
  const t = g.tuning();
  assert.deepEqual(t.sup.AT, [150, 300, 450, 0, 0, 0], 'the build keeps three drops');
  assert.deepEqual(t.score, { place: 100, win: 50, kill: 10 });
  assert.equal(t.odds.chest, .68);
  assert.deepEqual(t.loot.chest, [6, 36, 38, 18, 2]);
  assert.equal(t.bots.think, 1);
  g.dispose();
}

const ev = [];
const tr = { kind: 'cf', budget: 1e9, rate: 15, up: true, close() {}, setState() {}, card() {}, kick() {},
  send() {}, snap(cid, s) { for (const [, e] of s.e) ev.push({ g: s.g, e }) } };
const g = createGame();
g.open('TUNED', tr, { wait: 1, project: { v: 5, data } });
assert.deepEqual(g.project(), { v: 5, err: '' });
g.join('ann', { t: 'hello', v: g.ver, name: 'Ann', look: 1, qm: 1 });
const talk = setInterval(() => g.msg('ann', { t: 'p' }), 500);
await new Promise(r => setTimeout(r, 11500));
clearInterval(talk);
assert.equal(g.stats().state, 'play');
// the published numbers are in the game once its world is built
const t = g.tuning();
assert.deepEqual(t.sup, { AT: [40, 70, 0, 0, 0, 0], WARN: 10, ALIVE: 2, SSR: 1, GOLD: 0, TOME: 0 });
assert.deepEqual(t.bty, { MIN: 1, G0: 500, GK: 0, XK: 60 });
assert.equal(t.drop.PICKN, 5);
assert.deepEqual(t.score, { place: 100, win: 80, kill: 25 });
assert.deepEqual(t.loot.chest, [0, 36, 38, 18, 50]);
assert.equal(t.odds.chest, 1);
assert.equal(t.bots.think, 2);
assert.equal(t.bots.grace, 5);
let n = 0, thinkSeen = [];
while (!g.over && n < 30 * 1500) {
  g.tick(1 / 30); if (++n % 30 === 0) g.msg('ann', { t: 'p' });
  if (n % 90 === 0) thinkSeen.push(...g.tuning().think);
}
assert.ok(g.over, 'the match ended');
const of = k => ev.filter(x => (Array.isArray(x.e) ? x.e[0] : x.e.t) === k);
const feed = of('f').map(x => x.e[1]);

// supply drops: at 40 s and 70 s of play (gameT starts when everyone lands), told 10 s ahead, no third
const sup = of('sup').map(x => Object.assign({ at: x.g }, x.e));
assert.equal(sup.length, 2, 'two drops: ' + JSON.stringify(sup));
for (const c of sup) assert.ok(Math.abs(c.l - c.at - 10) <= 1.5, 'announced 10 s ahead: ' + JSON.stringify(c));
assert.ok(Math.abs(sup[0].l - 40) <= 1.5 && Math.abs(sup[1].l - 70) <= 1.5, 'lands at 40 s and 70 s: ' + JSON.stringify(sup.map(c => c.l)));
const ia = of('ia').map(x => x.e.it), opened = of('supo').map(x => x.e);
assert.ok(opened.length >= 1, 'bots opened a crate');
for (const o of opened) {
  const c = sup.find(q => q.i === o.i), near = ia.filter(it => Math.hypot(it.x - c.x, it.y - c.y) < 80);
  assert.ok(near.some(it => it.k === 'w' && it.tier === 4) && near.some(it => it.k === 'r' && it.tier === 4), 'SSR gear: ' + JSON.stringify(near.map(it => [it.k, it.tier])));
  assert.ok(!near.some(it => it.k === 'c' || it.k === 'i' && it.it === 'tome'), 'no gold or tome: ' + JSON.stringify(near.map(it => [it.k, it.it])));
}
// the bounty: it comes before the build's 3 kills (two kills in the same second can make the first carrier's count 2), and
// every claim pays the published gold (a match may end with nobody claiming one)
const bty = of('bty').map(x => x.e), carried = bty.filter(b => b.id > 0).map(b => b.k);
assert.ok(carried.length && Math.min(...carried) < 3, 'a bounty below 3 kills: ' + JSON.stringify(bty.slice(0, 4)));
const claims = feed.filter(s => s.includes('ล่าค่าหัว'));
assert.ok(claims.every(s => s.includes('ได้ 500 ทอง')), 'claims pay 500: ' + JSON.stringify(claims.slice(0, 3)));
// bots wait 2× as long between decisions (b.js picks .25–.4 s)
assert.ok(thinkSeen.length > 50 && Math.max(...thinkSeen) > .45, 'decision gaps up to .8 s: ' + Math.max(...thinkSeen).toFixed(2));
// the leaderboard gets the published points with the results
const r = g.results();
assert.deepEqual(r.score, { place: 100, win: 80, kill: 25 });
g.dispose();
console.log(JSON.stringify({ gameSeconds: Math.round(n / 30), crates: sup.map(c => c.l), opened: opened.length, bountyClaims: claims.length,
  maxThink: +Math.max(...thinkSeen).toFixed(2), score: r.score }));
setTimeout(() => process.exit(0), 50);
