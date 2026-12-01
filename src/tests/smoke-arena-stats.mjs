// The leaderboard store (ArenaStats in src/server/arena-server.js) outside the Worker, on Node's own SQLite:
//  · an account is made on first use and its token must match after that (only the hash is kept)
//  · record() gives placement points (1st 100 … last 0) + 50 for a win + 10 a kill, and the weekly rank
//  · board() lists the week and all time, marks the caller, and shows their own numbers and recent matches only with the right token
// Run: node src/tests/smoke-arena-stats.mjs
import { register } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';

// the Worker's 'cloudflare:workers' import becomes a plain base class
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s, c, next) {
  if (s === 'cloudflare:workers') return { url: 'data:text/javascript,export class DurableObject{constructor(ctx,env){this.ctx=ctx;this.env=env}}', shortCircuit: true };
  return next(s, c) }`));
const { ArenaStats } = await import('../server/arena-server.js');

// ctx.storage.sql.exec(query, ...bindings) over node:sqlite, with the cursor's toArray() and one()
const db = new DatabaseSync(':memory:');
const sql = { exec(q, ...b) {
  if (!b.length && q.trim().replace(/;\s*$/, '').includes(';')) { db.exec(q); return { toArray: () => [], one: () => undefined } }
  const st = db.prepare(q), rows = /^\s*(SELECT|WITH)/i.test(q) ? st.all(...b) : (st.run(...b), []);
  return { toArray: () => rows.map(r => ({ ...r })), one: () => ({ ...rows[0] }) };
} };
const S = new ArenaStats({ storage: { sql } }, {});

const ann = ['a'.repeat(16), 'x'.repeat(32)], bo = ['b'.repeat(16), 'y'.repeat(32)];
assert.equal(await S.auth(ann[0], ann[1], 'Ann'), true, 'new account');
assert.equal(await S.auth(ann[0], ann[1], 'Ann 2'), true, 'same token again');
assert.equal(await S.auth(ann[0], 'z'.repeat(32), 'Thief'), false, 'wrong token refused');
assert.equal(await S.auth(bo[0], bo[1], 'Bo'), true);
const stored = sql.exec('SELECT tok, name FROM players WHERE id = ?', ann[0]).one();
assert.notEqual(stored.tok, ann[1]); assert.equal(stored.tok.length, 64); assert.equal(stored.name, 'Ann 2');

// a 32-hero match: Bo wins with 4 kills, Ann is 9th with 2; then Ann is 32nd (last) with none
let r = S.record({ total: 32, time: 540, players: [{ acct: bo[0], place: 1, kills: 4, lvl: 12 }, { acct: ann[0], place: 9, kills: 2, lvl: 8 }] });
assert.deepEqual(r[bo[0]], { pts: 100 + 50 + 40, place: 1, total: 32, week: 1 });
assert.deepEqual(r[ann[0]], { pts: Math.round(100 * 23 / 31) + 20, place: 9, total: 32, week: 2 });
r = S.record({ total: 32, time: 100, players: [{ acct: ann[0], place: 32, kills: 0, lvl: 3 }] });
assert.equal(r[ann[0]].pts, 0);

const pub = await S.board(null);
assert.equal(pub.players, 2);
assert.deepEqual(pub.top.map(x => [x.name, x.pts, x.matches]), [['Bo', 190, 1], ['Ann 2', 94, 2]]);
assert.deepEqual(pub.all.map(x => x.name), ['Bo', 'Ann 2']);
assert.ok(!pub.me && !pub.recent && pub.top.every(x => !x.you));
assert.ok(!JSON.stringify(pub).includes(ann[0]), 'account ids stay private');

const mine = await S.board(ann);
assert.equal(mine.top[1].you, 1);
assert.deepEqual({ ...mine.me, week: undefined }, { name: 'Ann 2', matches: 2, wins: 0, kills: 2, pts: 94, best: 9, week: undefined, weekRank: 2, allRank: 2 });
assert.deepEqual(mine.me.week, { pts: 94, wins: 0, kills: 2, matches: 2 });
assert.deepEqual(mine.recent.map(h => h.place), [32, 9], 'newest first');
assert.equal(mine.recent.length, 2);
const forged = await S.board([ann[0], 'z'.repeat(32)]);
assert.ok(!forged.me && !forged.recent, 'no private numbers with a wrong token');

// history keeps the last 30 matches per player
for (let i = 0; i < 40; i++) S.record({ total: 10, time: 60, players: [{ acct: bo[0], place: 5, kills: 0, lvl: 2 }] });
assert.equal(sql.exec('SELECT COUNT(*) AS n FROM history WHERE id = ?', bo[0]).one().n, 30);
assert.equal(sql.exec('SELECT matches FROM players WHERE id = ?', bo[0]).one().matches, 41);
console.log(JSON.stringify({ ok: 1, week: pub.week, top: pub.top.map(x => x.name + ':' + x.pts) }));
