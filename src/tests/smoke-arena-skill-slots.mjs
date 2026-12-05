// Skill slots (game manager part 3b: a.js SKILL_SLOT / slotOf, arena-skill-slots.js) in a full 32-hero match the Cloudflare
// room runs, outside the Worker. The published game data gives slots of every family another weapon's skill: base weapons get
// fused, summoner and other base skills, R skills go into Q slots and Q skills into R slots. Bots pick their weapons and cast
// as usual:
//  · the version passes the game's checks; a slot set to a skill that does not exist turns the version down
//  · the match runs to its end with no error, and bots really cast borrowed skills (counted on the server: SKILL_SLOT_USE)
// Run: node src/tests/smoke-arena-skill-slots.mjs
import { createGame } from '../server/gen/arena-game.js';
import assert from 'node:assert/strict';

// Q and R slots across families (summoner, fused, base; R skills in Q slots and Q skills in R slots); every base weapon's E runs
// the twin royal swords' crown, so the match shows it being cast long before any weapon can fuse
const slots = {
  'sword.0': 'fOS_fire.0', 'sword.2': 'storm.2', 'axe.0': 'dagger.0', 'bow.0': 'fire.0', 'bow.2': 'fMM.2', 'frost.0': 'xbow.1',
  'storm.0': 'axe.2', 'gsword.2': 'bow.0', 'xbow.2': 'fOR.2', 'fMM.0': 'frost.2', 'fOS_fire.0': 'sword.1', 'fRS_storm.1': 'fMS_fire.1',
  ...Object.fromEntries(['sword', 'axe', 'dagger', 'bow', 'fire', 'frost', 'gsword', 'xbow', 'storm'].map(w => [w + '.1', 'fMM.1']))
};
const tuning = Object.fromEntries(Object.entries(slots).map(([k, v]) => ['skills.' + k + '.use', v]));
const data = { version: 2, seed: null, kinds: {}, spawns: {}, meteor: {}, layout: {}, tuning };
const quiet = { kind: 'cf', budget: 1e9, rate: 15, up: true, close() {}, setState() {}, card() {}, kick() {}, send() {}, snap() {} };

// a slot set to a skill that is not in the game is turned down
{
  const g = createGame();
  g.open('BADSK', quiet, { wait: 1, project: { v: 2, data: { ...data, tuning: { 'skills.sword.0.use': 'sword.7' } } } });
  assert.equal(g.project().v, 0);
  assert.match(g.project().err, /skills\.sword\.0\.use/);
  g.dispose();
}

const ev = [];
const tr = Object.assign({}, quiet, { snap(cid, s) { for (const [, e] of s.e) ev.push({ g: s.g, e }) } });
const g = createGame();
g.open('SLOTS', tr, { wait: 1, project: { v: 3, data } });
assert.deepEqual(g.project(), { v: 3, err: '' });
g.join('ann', { t: 'hello', v: g.ver, name: 'Ann', look: 1, qm: 1 });
const talk = setInterval(() => g.msg('ann', { t: 'p' }), 500);
await new Promise(r => setTimeout(r, 11500));
clearInterval(talk);
assert.equal(g.stats().state, 'play');
let n = 0;
while (!g.over && n < 30 * 1500) { g.tick(1 / 30); if (++n % 30 === 0) g.msg('ann', { t: 'p' }) }
assert.ok(g.over, 'the match ended');
const fx = k => ev.filter(x => x.e && x.e.t === 'fx' && x.e.k === k);
// FUSE_AT is 600 s: before it, only a slot given the skill can cast the fused weapons' crown or trap
// every borrowed cast counts on the server (a player only hears of the effects near them, so the crowns seen are a bonus)
const borrowed = g.tuning().borrowed, royal = fx('royal').filter(x => x.g < 590).length;
assert.ok(borrowed >= 20, 'bots cast borrowed skills: ' + borrowed);
const r = g.results();
assert.equal(r.weapons.heroes.length, r.total);
g.dispose();
console.log(JSON.stringify({ gameSeconds: Math.round(n / 30), borrowedCasts: borrowed, royalSeenBeforeFusion: royal, heroes: r.total }));
setTimeout(() => process.exit(0), 50);
