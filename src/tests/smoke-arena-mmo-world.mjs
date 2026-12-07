// The online world (src/arena-mmo.js) as the Cloudflare room runs it (src/server/gen/arena-game.js), outside the Worker:
//  · a channel opens playing with nobody in it: the Boss Hunt's world on MMO.SEED, the bosses tagged, no storm, no drop
//  · a player with no character gets a new one: a level-1 hero in the starting town, the start (the heroes, the world caught up),
//    and their character sent back at once ({t:'hs'}: the room keeps it on the account)
//  · a player with a kept character gets it: level, weapon, bag, bosses, the village it last stood in; everyone else is told
//    ({t:'hj'}); their own screens see both heroes
//  · monsters by land: camps near the town stay weak, far ones grow strong, every camp as its land says; a monster far below a
//    hero gives less XP; levels go past the Boss Hunt's 30
//  · the channel takes so many heroes; another game version is turned away
//  · leaving: the hero's last state goes back, the hero leaves the world, everyone else is told ({t:'hl'}); saveAll sends every hero
//  · nothing leaks onto globalThis
// Run: node src/tests/smoke-arena-mmo-world.mjs
import { createGame } from '../server/gen/arena-game.js';
import assert from 'node:assert/strict';

const before = new Set(Object.keys(globalThis));
const out = { sent: [], kicked: [] };
const tr = { kind: 'cf', budget: 1e9, rate: 15, up: true, close() {}, setState() {}, card() {},
  send(cid, m) { out.sent.push([cid, m]) }, snap(cid, s) { (out.snaps || (out.snaps = [])).push([cid, s]) }, kick(cid) { out.kicked.push(cid) } };
const g = createGame();
g.openWorld('WRL01', tr, { cap: 3 });
const msgs = (cid, t) => out.sent.filter(([c, m]) => c === cid && m.t === t).map(([, m]) => m);
const st = g.stats();
assert.equal(st.state, 'play'); assert.equal(st.units > 50, true, 'the world has its monsters');
assert.deepEqual(g.card(), { world: 1, srv: 1, v: g.ver, n: 0, max: 3, st: 'play' });

// a new player: a new level-1 character in the starting town
g.join('ann', { t: 'hello', v: g.ver, name: 'Ann', look: 1, cls: 'knight' }, null);   // every hero has a class (arena-class.js)
const sa = msgs('ann', 'start')[0], hsA = msgs('ann', 'hs')[0];
assert.ok(sa && sa.cfg.mmo === 1 && sa.cfg.hunt === 1 && sa.heroes.length === 1 && sa.ch === 'WRL01' && sa.rj, JSON.stringify(sa && { cfg: sa.cfg, heroes: sa.heroes }));
assert.ok(hsA && hsA.s.lvl === 1 && hsA.s.name === 'Ann' && hsA.s.made > 0, JSON.stringify(hsA));
const w = g.mmo();
assert.equal(w.heroes.length, 1);
assert.ok(w.heroes[0].lvl === 1 && w.heroes[0].town < 700, JSON.stringify(w.heroes[0]));
assert.equal(w.maxl, 60);

// a player with a kept character
const kept = Object.assign({}, hsA.s, { name: 'Bo', look: 3, lvl: 24, xp: 10, wk: w.wk, wt: 3, at: 2, bag: [3, 2, 1, 0], gold: 900, beat: { magma: 1 }, seen: { magma: 1 },
  kills: { magma: 2 }, home: 3, play: 7200, made: 1700000000000, saved: 1700000001000 });
g.join('bo', { t: 'hello', v: g.ver, name: 'Bobby', look: 0 }, kept);
const sb = msgs('bo', 'start')[0], hj = msgs('ann', 'hj')[0];
assert.ok(sb && sb.heroes.length === 2 && hj && hj.h[1] === 'Bo', JSON.stringify({ sb: sb && sb.heroes, hj }));
const bo = g.mmo().heroes.find(h => h.name === 'Bo');
assert.ok(bo && bo.lvl === 24 && bo.wt === 3 && bo.gold === 900 && bo.village === 3, JSON.stringify(bo));
const hsB = msgs('bo', 'hs')[0];
assert.ok(hsB && hsB.s.made === 1700000000000 && hsB.s.beat.magma === 1 && hsB.s.lvl === 24, JSON.stringify(hsB && hsB.s));

// monsters by land: after the camps have grown (campTick every second), each as strong as its land
const t0 = performance.now();
for (let i = 0; i < 30 * 40; i++) g.tick(1 / 30);
const msPerStep = +((performance.now() - t0) / 1200).toFixed(2);   // the room's CPU a step (30 a second), for the quota note
const z = g.mmo().zones;
assert.ok(z.near.lv <= 6 && z.far.lv >= 30, JSON.stringify(z));
assert.ok(z.far.scale > z.near.scale * 3, 'far camps are much stronger: ' + JSON.stringify(z));
assert.ok(z.off <= .08, 'every camp as its land says: ' + JSON.stringify(z));
assert.ok(z.greyXp < .5 && z.fairXp === 1, 'a monster far below gives less: ' + JSON.stringify(z));
// snapshots carry the Boss Hunt's fight data
const snap = (out.snaps || []).filter(([c]) => c === 'bo').pop();
assert.ok(snap && snap[1].hu && typeof snap[1].hu.s === 'number', 'hu in the snapshot');

// the channel's size, and another version
g.join('cy', { t: 'hello', v: g.ver, name: 'Cy', look: 2, cls: 'elf' }, null);
g.join('di', { t: 'hello', v: g.ver, name: 'Di', look: 2, cls: 'elf' }, null);
assert.ok(msgs('di', 'full').length === 1 && out.kicked.includes('di'), 'a full channel turns the next player away');
g.join('ed', { t: 'hello', v: 'old', name: 'Ed', look: 2 }, null);
assert.ok(msgs('ed', 'ver').length === 1 && out.kicked.includes('ed'));
assert.equal(g.card().n, 3);

// leaving: the last state goes back, the hero leaves the world, the others are told
const nA = msgs('ann', 'hs').length;
g.leave('ann');
assert.equal(msgs('ann', 'hs').length, nA + 1, 'her hero went back as she left');
assert.ok(msgs('bo', 'hl').some(m => m.id === sa.you), 'Bo is told she left');
assert.ok(!g.mmo().heroes.some(h => h.name === 'Ann'), 'her hero left the world');
assert.equal(g.card().n, 2);
const nB = msgs('bo', 'hs').length;
g.saveAll();
assert.equal(msgs('bo', 'hs').length, nB + 1, 'saveAll sends every hero');

const leaked = Object.keys(globalThis).filter(k => !before.has(k));
assert.deepEqual(leaked, []);
g.dispose();
console.log(JSON.stringify({ zones: z, bo: { lvl: bo.lvl, village: bo.village }, ann: w.heroes[0], msPerStep, units: st.units }));
setTimeout(() => process.exit(0), 50);
