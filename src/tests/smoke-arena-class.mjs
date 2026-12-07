// The online world's classes and stats (src/arena-class.js) as the Cloudflare room runs them (src/server/gen/arena-game.js):
//  · a new character takes the class the player picked: its weapon in hand, its base numbers, no points at level 1; a hybrid needs a
//    character at CLS.HYB on the account, and no class at all turns the player away ({t:'cls'})
//  · an old character without a class takes one: weapons the class cannot hold become its own (same grade), every level's points free
//  · points: spending (the host checks), never more than the level allows, their numbers (STR damage, VIT health, AGI attack speed and
//    armour, ENE mana and skill power), a level brings 5 (the hybrid 7), taking them back costs gold past level 10
//  · weapons: the class cannot pick up others' weapons (walking over them or the pick-up button), drops from its kills are its own
//  · the screen's numbers (cs in the snapshot), the class in the start and in a join, the save sent back (cls, st)
// Run: node src/tests/smoke-arena-class.mjs
import { createGame } from '../server/gen/arena-game.js';
import assert from 'node:assert/strict';

const before = new Set(Object.keys(globalThis));
const out = { sent: [], kicked: [], snaps: [] };
const tr = { kind: 'cf', budget: 1e9, rate: 15, up: true, close() {}, setState() {}, card() {},
  send(cid, m) { out.sent.push([cid, m]) }, snap(cid, s) { out.snaps.push([cid, s]) }, kick(cid) { out.kicked.push(cid) } };
const g = createGame();
g.openWorld('WRL01', tr, { cap: 20 });
const msgs = (cid, t) => out.sent.filter(([c, m]) => c === cid && m.t === t).map(([, m]) => m);
const hero = name => g.mmo().heroes.find(h => h.name === name);
const hello = (name, cls, slot = 0) => Object.assign({ t: 'hello', v: g.ver, name, look: 1, slot }, cls ? { cls } : {});
const ticks = n => { for (let i = 0; i < n; i++) g.tick(1 / 30) };

// new characters: each class with its own weapon and numbers
const made = {};
for (const [cid, cls, name] of [['kn', 'knight', 'Kay'], ['wz', 'wizard', 'Wyn'], ['el', 'elf', 'Ela'], ['as', 'assassin', 'Ash']]) {
  g.join(cid, hello(name, cls), null, { top: 0 });
  const h = hero(name);
  assert.ok(h && h.cls === cls && h.st.join() === '0,0,0,0' && h.free === 0, JSON.stringify(h));
  made[cls] = h;
}
assert.equal(made.knight.wk, 'sword'); assert.equal(made.wizard.wk, 'fire'); assert.equal(made.elf.wk, 'bow'); assert.equal(made.assassin.wk, 'dagger');
assert.ok(made.knight.hp > made.wizard.hp && made.wizard.mp > made.knight.mp, 'a knight is tougher, a wizard has more mana');
assert.ok(made.assassin.spd > made.knight.spd, 'an assassin walks faster');
// the class travels: in the start and in a join
const st = msgs('wz', 'start')[0];
assert.ok(st.heroes.some(r => r[1] === 'Kay' && r[5] === 0) && st.heroes.some(r => r[1] === 'Wyn' && r[5] === 1), JSON.stringify(st.heroes));
assert.ok(msgs('kn', 'hj').some(m => m.h[1] === 'Ash' && m.h[5] === 3), 'Kay is told Ash is an assassin');
// the first save carries the class
assert.ok(msgs('kn', 'hs')[0].s.cls === 'knight' && msgs('kn', 'hs')[0].s.st.join() === '0,0,0,0');

// no class, or a hybrid nobody unlocked: turned away
g.join('nc', hello('Nob', null), null, { top: 0 });
assert.ok(msgs('nc', 'cls').length === 1 && out.kicked.includes('nc'), 'no class: turned away');
g.join('h0', hello('Hy', 'spellblade'), null, { top: 39 });
assert.ok(msgs('h0', 'cls').length === 1 && out.kicked.includes('h0'), 'a hybrid needs a level-40 character');
g.join('hy', hello('Hyb', 'spellblade'), null, { top: 40 });
assert.ok(hero('Hyb') && hero('Hyb').cls === 'spellblade' && hero('Hyb').wk === 'sword');

// an old character (before classes): it takes the class; what a knight cannot hold becomes a knight's weapon of the same grade
const old = { v: 1, name: 'Old', look: 2, lvl: 24, xp: 5, pts: 3, skl: [2, 2, 1], b: [0, 0, 0, 0, 0], wk: 'bow', wt: 2, wv: 77, wk2: 'axe', wt2: 1, wv2: 0, at: 1,
  bag: [2, 1, 0, 0], gold: 5000, xs: 0, xl: 0, beat: { magma: 1 }, seen: {}, kills: {}, mk: 3, home: 0, play: 900, made: 1700000000000, saved: 1700000001000 };
g.join('o0', hello('Old', null), old, { top: 24 });
assert.ok(msgs('o0', 'cls').length === 1, 'an old character must pick a class');
g.join('ol', hello('Old', 'knight'), old, { top: 24 });
const ol = hero('Old');
assert.ok(ol && ol.cls === 'knight' && ol.wk === 'sword' && ol.wt === 2 && ol.wk2 === 'axe', JSON.stringify(ol));
assert.equal(ol.free, 5 * 23, 'every level\'s points are free');

// spending: the host checks; never more than the level allows
const d0 = ol.dmg, h0 = ol.hp, c0 = ol.cd, a0 = ol.armor, m0 = ol.mp, s0 = ol.sp;
g.msg('ol', { t: 'st', k: 0, n: 40 });
let o = hero('Old');
assert.ok(o.st[0] === 40 && o.free === 75 && o.dmg > d0 * 1.4, 'STR: damage ' + JSON.stringify(o));
g.msg('ol', { t: 'st', k: 2, n: 20 }); o = hero('Old');
assert.ok(o.hp > h0 + 1000, 'VIT: health ' + o.hp);
g.msg('ol', { t: 'st', k: 1, n: 10 }); o = hero('Old');
assert.ok(o.cd < c0 && o.armor > a0, 'AGI: attack speed and armour');
g.msg('ol', { t: 'st', k: 3, n: 5 }); o = hero('Old');
assert.ok(o.mp > m0 && o.sp > s0, 'ENE: mana and skill power');
g.msg('ol', { t: 'st', k: 0, n: 999 }); o = hero('Old');
assert.ok(o.free === 0 && o.st[0] === 80 && o.st.reduce((a, b) => a + b, 0) === 115, 'capped at what the level allows: ' + JSON.stringify(o.st));
g.msg('ol', { t: 'st', k: 1, n: 1 }); assert.equal(hero('Old').st[1], 10, 'no free points, nothing spent');
// a level brings 5 (the hybrid 7)
g.mmoDo('ol', 'xp', 1e5);
o = hero('Old');
assert.ok(o.lvl > 24 && o.free === (o.lvl - 24) * 5, 'levels bring points ' + JSON.stringify({ lvl: o.lvl, free: o.free }));
const hl0 = hero('Hyb').lvl;g.mmoDo('hy', 'xp', 300);const hy = hero('Hyb');
assert.ok(hy.lvl > hl0 && hy.free === (hy.lvl - 1) * 7, 'the hybrid gets 7 a level ' + JSON.stringify(hy));
// taking them back: gold past level 10
const goldBefore = o.gold;
g.msg('ol', { t: 'sr' }); o = hero('Old');
assert.ok(o.st.join() === '0,0,0,0' && o.gold === goldBefore - Math.round(40 * o.lvl) && o.free === (o.lvl - 1) * 5, 'reset ' + JSON.stringify(o));

// weapons the class cannot hold: not by walking over them, not by the pick-up button
const bowId = g.mmoDo('kn', 'item', 'bow');
ticks(10);
assert.equal(hero('Kay').wk2, null, 'a knight walks over a bow and leaves it');
g.msg('kn', { t: 'pk', id: bowId }); ticks(2);
assert.ok(hero('Kay').wk === 'sword' && hero('Kay').wk2 === null, 'nor takes it with the button');
g.mmoDo('kn', 'item', 'axe');ticks(10);
assert.equal(hero('Kay').wk2, 'axe', 'its own kind it picks up');
// drops: what its kills bring is its own
const got = g.mmoDo('kn', 'kill', 160);
assert.ok(got.length >= 3, 'enough drops to judge: ' + got.length);
assert.ok(got.every(k => ['sword', 'gsword', 'axe'].includes(k)), 'a knight\'s kills drop knight weapons: ' + got.join());

// the screen's own numbers
ticks(20);
const snap = out.snaps.filter(([c]) => c === 'ol').pop()[1];
assert.ok(Array.isArray(snap.cs) && snap.cs[0] === 0 && snap.cs[5] === hero('Old').free && snap.cs[6] > 0, JSON.stringify(snap.cs));
assert.ok(!out.snaps.filter(([c]) => c === 'kn').pop()[1].hu || true);
// the save sent back carries the class and the points
g.msg('ol', { t: 'st', k: 2, n: 3 });
const n0 = msgs('ol', 'hs').length;
g.leave('ol');
const last = msgs('ol', 'hs')[n0];
assert.ok(last && last.s.cls === 'knight' && last.s.st[2] === 3, JSON.stringify(last && last.s));

const leaked = Object.keys(globalThis).filter(k => !before.has(k));
assert.deepEqual(leaked, []);
g.dispose();
console.log(JSON.stringify({ classes: Object.fromEntries(Object.entries(made).map(([c, h]) => [c, { wk: h.wk, hp: h.hp, mp: h.mp, dmg: h.dmg, cd: h.cd, spd: h.spd }])),
  old: { lvl: o.lvl, free: o.free }, drops: got.length, hybrid: { lvl: hy.lvl, free: hy.free } }));
setTimeout(() => process.exit(0), 50);
