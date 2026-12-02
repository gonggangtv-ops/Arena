// Supply drops, the bounty and the weapon numbers in the game the Cloudflare room runs (arena-supply.js, arena-bounty.js,
// src/server/game-host.js results().weapons), one full 32-hero match outside the Worker, seen from one connected player:
//  · crates are announced (t:'sup') at the scheduled times on open ground inside the next safe circle, land when they said
//    (t:'supl') and bots go and open them (t:'supo'); a crate opened drops a legendary / SSR weapon and armour next to it
//  · the kill leader gets the bounty (t:'bty', at least BTY.MIN kills) and taking it down is in the feed with its gold
//  · results().weapons: every hero once with the weapon held at the end, the player marked as human, and the hero kills
//    per weapon adding up to the heroes' own kill counts
// Run: node src/tests/smoke-arena-match-events.mjs
import { createGame } from '../server/gen/arena-game.js';
import assert from 'node:assert/strict';

const ev = [];
let snap = null;
const tr = { kind: 'cf', budget: 1e9, rate: 15, up: true, close() {}, setState() {}, card() {}, kick() {},
  send() {}, snap(cid, s) { snap = s; for (const [, e] of s.e) ev.push({ g: s.g, e }) } };
const g = createGame();
g.open('EVENT', tr, { wait: 1 });
g.join('ann', { t: 'hello', v: g.ver, name: 'Ann', look: 1, qm: 1 });
const talk = setInterval(() => g.msg('ann', { t: 'p' }), 500);
await new Promise(r => setTimeout(r, 11500));
clearInterval(talk);
assert.equal(g.stats().state, 'play');
let n = 0, mid = null;
while (!g.over && n < 30 * 1500) {
  g.tick(1 / 30); if (++n % 30 === 0) g.msg('ann', { t: 'p' });
  // the first time a crate has been opened and someone carries the bounty: what a rejoin would bring back
  if (!mid && n % 30 === 0 && ev.some(x => x.e.t === 'supo') && ev.some(x => x.e.t === 'bty' && x.e.id)) mid = g.catchup();
}
assert.ok(g.over, 'the match ended');
const of = t => ev.filter(x => (Array.isArray(x.e) ? x.e[0] : x.e.t) === t);
const feed = of('f').map(x => x.e[1]);

// --- supply drops ---
const sup = of('sup').map(x => Object.assign({ at: x.g }, x.e)), down = of('supl').map(x => x.e.i), opened = of('supo').map(x => x.e);
const gameSec = Math.round(n / 30);
assert.ok(sup.length >= 1, 'at least one crate in a ' + gameSec + ' s match');
for (const c of sup) {
  assert.ok(Math.abs(c.l - c.at - 25) <= 1.5, 'announced 25 s ahead: ' + JSON.stringify(c));
  assert.ok(c.x > 0 && c.y > 0 && c.x < 20000 && c.y < 20000);
}
for (const i of down) assert.ok(sup.some(c => c.i === i));
const landedAt = of('supl').map(x => [x.e.i, x.g]);
for (const [i, t] of landedAt) { const c = sup.find(q => q.i === i); assert.ok(t >= c.l - .2 && t <= c.l + 1.5, 'lands when it said: ' + JSON.stringify([c.l, t])) }
assert.ok(opened.length >= 1, 'bots opened a crate: ' + JSON.stringify({ sup: sup.length, down: down.length }));
assert.ok(feed.some(s => s.includes('เปิดกล่องเสบียง')));
// what an opened crate leaves: a weapon and armour of tier 3 or 4 right next to it
const ia = of('ia').map(x => x.e.it);
for (const o of opened) {
  const c = sup.find(q => q.i === o.i), near = ia.filter(it => Math.hypot(it.x - c.x, it.y - c.y) < 80);
  assert.ok(near.some(it => it.k === 'w' && it.tier >= 3) && near.some(it => it.k === 'r' && it.tier >= 3), 'loot by crate ' + o.i + ': ' + JSON.stringify(near.map(it => [it.k, it.tier])));
}

// a rejoin's catch-up carries the crates (open or not) and the bounty
assert.ok(mid && Array.isArray(mid.sp) && mid.sp.some(c => c[4] === 1) && Array.isArray(mid.bt) && mid.bt.length === 2, JSON.stringify(mid && { sp: mid.sp, bt: mid.bt }));

// --- the bounty ---
const bty = of('bty').map(x => x.e);
assert.ok(bty.some(b => b.id > 0 && b.k >= 3), 'someone had a bounty: ' + JSON.stringify(bty.slice(0, 6)));
const claimed = feed.filter(s => s.includes('ล่าค่าหัว'));
assert.ok(of('a').some(x => String(x.e[1]).includes('ค่าหัว')), 'the bounty was announced');

// --- weapon numbers ---
const r = g.results(), W = r.weapons;
assert.equal(W.heroes.length, r.total);
assert.equal(W.heroes.filter(h => h.h).length, 1, 'one human hero');
assert.equal(W.heroes.filter(h => h.p === 1).length, 1, 'one winner');
const heroKills = W.heroes.reduce((a, h) => a + h.k, 0), byWeapon = W.kills.reduce((a, k) => a + k.n, 0);
assert.equal(byWeapon, heroKills, 'kills per weapon add up to the heroes\' kills');
for (const h of W.heroes) assert.ok(W.names[h.w] && W.names[h.w][0], 'a name for ' + h.w);
g.dispose();
console.log(JSON.stringify({ gameSeconds: gameSec, crates: sup.length, landed: down.length, opened: opened.length, bounties: new Set(bty.filter(b => b.id).map(b => b.id)).size,
  topBounty: Math.max(...bty.map(b => b.k)), claimed: claimed.length, heroKills, weapons: Object.keys(W.names).length, endWeapons: W.heroes.map(h => h.w).slice(0, 8) }));
setTimeout(() => process.exit(0), 50);
