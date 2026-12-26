// Logic tests: node test/sim.test.js
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const S = require('../src/sim.js');
const B = require('../src/board.js');
let n = 0;
function t(name, fn) { fn(); n++; console.log('ok  ' + name); }
function mem() { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } }; }
const med = a => a.slice().sort((x, y) => x - y)[a.length >> 1];
const scores = (run, skill, k) => Array.from({ length: k }, (_, i) => S.playBot(run, Object.assign({ seed: i + 1 }, skill)).score);

t('same seed gives the same run, another seed a different one', () => {
  const a = S.buildRun(42), b = S.buildRun(42), c = S.buildRun(43);
  assert.deepStrictEqual(a.targets.map(x => [x.spawnT, x.xs.length, x.ys[50]]), b.targets.map(x => [x.spawnT, x.xs.length, x.ys[50]]));
  assert.notDeepStrictEqual(a.targets.map(x => x.ys[50]), c.targets.map(x => x.ys[50]));
});

t('every scout in 300 runs is fair: seen first, hidden once, comes out, stays on the field', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const run = S.buildRun(seed);
    assert.strictEqual(run.levels.length, 9);
    assert.ok(run.duration > 70 && run.duration < 100, 'duration ' + run.duration);
    for (const tg of run.targets) {
      assert.ok(tg.valid, 'seed ' + seed + ' scout ' + tg.id + ' never crosses the cloud');
      assert.ok(tg.tEnter - tg.spawnT >= 0.45, 'visible lead-in too short: ' + (tg.tEnter - tg.spawnT));
      const hid = tg.tExit - tg.tEnter;
      assert.ok(hid >= 0.8 && hid <= 2.6, 'hidden time ' + hid);
      for (let i = 0; i < tg.ys.length; i++) assert.ok(tg.ys[i] >= S.TOP - 0.01 && tg.ys[i] <= S.BOT + 0.01);
      const cloud = run.levels[tg.level].cloud;
      for (let u = 0.05; u < 1; u += 0.1) {           // really under the cloud while "hidden"
        const p = S.posAt(tg, tg.tEnter + hid * u);
        assert.ok(p.x > cloud[0] + 20 && p.x < cloud[1] - 20);
      }
    }
  }
});

t('scoring: deeper and closer pays more; one shot per scout', () => {
  const run = S.buildRun(7), tg = run.targets[0];
  const shotAt = (depth, off) => { const g = S.createGame(run); const tt = tg.tEnter + (tg.tExit - tg.tEnter) * depth; S.step(g, tt); const p = S.posAt(tg, g.t); return { g, ev: S.shoot(g, p.x + off, p.y) }; };
  const shallow = shotAt(0.1, 0).ev, deep = shotAt(0.9, 0).ev, sloppy = shotAt(0.9, 60).ev, wide = shotAt(0.5, 90);
  assert.strictEqual(shallow.type, 'hit');
  assert.ok(deep.points > shallow.points * 2);
  assert.ok(sloppy.points < deep.points && sloppy.points > 0);
  assert.strictEqual(wide.ev.type, 'miss'); assert.strictEqual(wide.ev.points, 0);
  assert.strictEqual(S.shoot(wide.g, wide.ev.tx, wide.ev.ty).type, 'dry', 'a second shot at the same scout must not count');
  const g = S.createGame(run); S.step(g, tg.spawnT + 0.2); const p = S.posAt(tg, g.t);
  const early = S.shoot(g, p.x, p.y);
  assert.strictEqual(early.type, 'open'); assert.strictEqual(early.points, S.OPEN_POINTS); assert.strictEqual(early.early, true);
});

function runsByDirection(select) {
  const runs = {};
  for (let seed = 1; seed <= 100 && (!runs[1] || !runs[-1]); seed++) {
    const run = S.buildRun(seed), tg = select(run);
    if (!runs[tg.dir]) runs[tg.dir] = run;
  }
  assert.ok(runs[1] && runs[-1], 'need scouts flying in both directions');
  return [runs[1], runs[-1]];
}

t('wide shots protect a fresh lone scout and fall back to an older scout in both directions', () => {
  const results = [];
  for (const run of runsByDirection(r => r.targets[0])) {
    const tg = run.targets[0], g = S.createGame(run);
    S.step(g, tg.spawnT + 0.1);
    const before = JSON.stringify({ shots: g.shots, misses: g.misses, streak: g.streak, res: g.res, bestShotData: g.bestShotData });
    const ev = S.shoot(g, S.W / 2, S.H / 2);
    results.push({ direction: tg.dir, type: ev.type,
      unchanged: before === JSON.stringify({ shots: g.shots, misses: g.misses, streak: g.streak, res: g.res, bestShotData: g.bestShotData }) });
  }
  for (const run of runsByDirection(r => r.targets[r.levels[4].first + 1])) {
    const old = run.targets[run.levels[4].first], fresh = run.targets[old.id + 1], g = S.createGame(run);
    S.step(g, fresh.spawnT + 0.1);
    const p = S.posAt(fresh, g.t), x = p.x + fresh.dir * 100;
    assert.ok(Math.hypot(p.x - x, p.y - p.y) < Math.hypot(S.posAt(old, g.t).x - x, S.posAt(old, g.t).y - p.y));
    assert.deepStrictEqual(S.activeTargets(g), [old, fresh]);
    const ev = S.shoot(g, x, p.y);
    S.step(g, 0.1);
    const later = S.posAt(fresh, g.t), next = S.shoot(g, later.x, later.y);
    results.push({ direction: fresh.dir, type: ev.type, older: ev.target === old, next: next.type, nextIsFresh: next.target === fresh });
  }
  assert.deepStrictEqual(results, [
    { direction: 1, type: 'dry', unchanged: true },
    { direction: -1, type: 'dry', unchanged: true },
    { direction: 1, type: 'miss', older: true, next: 'open', nextIsFresh: true },
    { direction: -1, type: 'miss', older: true, next: 'open', nextIsFresh: true }
  ]);
});

t('fresh direct shots count and wide shots count after the grace period in both directions', () => {
  for (const run of runsByDirection(r => r.targets[0])) {
    const tg = run.targets[0];
    for (const offset of [0, S.HIT_R]) {
      const g = S.createGame(run); S.step(g, tg.spawnT + 0.1);
      const p = S.posAt(tg, g.t), ev = S.shoot(g, p.x, p.y + offset);
      assert.strictEqual(ev.type, 'open'); assert.strictEqual(ev.target, tg); assert.strictEqual(g.shots, 1);
    }
    for (const age of [0.4, 0.5]) {
      const g = S.createGame(run); S.step(g, tg.spawnT + age);
      const ev = S.shoot(g, S.W / 2, S.H / 2);
      assert.strictEqual(ev.type, 'miss'); assert.strictEqual(ev.target, tg); assert.strictEqual(g.misses, 1);
      assert.strictEqual(ev.hint, true, 'first wide shot after grace still shows the cloud hint');
    }
    const g = S.createGame(run); S.step(g, tg.spawnT + 0.399);
    assert.strictEqual(S.shoot(g, S.W / 2, S.H / 2).type, 'dry');
  }
});

t('a protected wide shot preserves an existing streak and best shot', () => {
  const run = S.buildRun(7), g = S.createGame(run), first = run.targets[0], next = run.targets[1];
  S.step(g, first.tEnter + 0.1);
  const p = S.posAt(first, g.t); S.shoot(g, p.x, p.y);
  S.step(g, next.spawnT + 0.1 - g.t);
  const before = JSON.stringify({ shots: g.shots, misses: g.misses, streak: g.streak, res: g.res, bestShotData: g.bestShotData });
  assert.strictEqual(S.shoot(g, S.W / 2, S.H / 2).type, 'dry');
  assert.strictEqual(JSON.stringify({ shots: g.shots, misses: g.misses, streak: g.streak, res: g.res, bestShotData: g.bestShotData }), before);
});

t('fast centre clicks after a miss leave the next scout available', () => {
  for (const run of runsByDirection(r => r.targets[1])) {
    const g = S.createGame(run), first = run.targets[0], next = run.targets[1];
    S.step(g, first.spawnT + 0.5);
    assert.strictEqual(S.shoot(g, S.W / 2, S.H / 2).type, 'miss');
    for (const age of [0.01, 0.1, 0.2, 0.3]) {
      S.step(g, next.spawnT + age - g.t);
      assert.strictEqual(S.shoot(g, S.W / 2, S.H / 2).type, 'dry');
      assert.strictEqual(g.res[next.id], null);
    }
    const p = S.posAt(next, g.t);
    assert.strictEqual(S.shoot(g, p.x, p.y).type, 'open');
  }
});

t('hint only accompanies the first counted shot if it is fired before the first scout enters the cloud', () => {
  const run = S.buildRun(7), first = run.targets[0], second = run.targets[1], nextCloud = run.targets[2];
  function shootAt(g, tg, time, offset = 0) {
    S.step(g, time - g.t);
    const p = S.posAt(tg, g.t);
    return S.shoot(g, p.x + offset, p.y);
  }
  const earlyTime = tg => tg.spawnT + 0.5;
  const g = S.createGame(run);
  assert.strictEqual(S.shoot(g, 0, 0).type, 'dry');
  const firstEarly = shootAt(g, first, earlyTime(first));
  assert.strictEqual(firstEarly.type, 'open'); assert.strictEqual(firstEarly.early, true);
  assert.strictEqual(firstEarly.hint, true);
  assert.notStrictEqual(shootAt(g, second, earlyTime(second)).hint, true);
  assert.strictEqual(shootAt(S.createGame(run), first, earlyTime(first)).hint, true, 'a new session resets the hint');

  assert.notStrictEqual(shootAt(S.createGame(run), first, first.tEnter + 0.1).hint, true, 'hidden hit');
  assert.notStrictEqual(shootAt(S.createGame(run), first, first.tExit + 0.1).hint, true, 'late tag');
  const wide = shootAt(S.createGame(run), first, earlyTime(first), 400);
  assert.strictEqual(wide.type, 'miss'); assert.strictEqual(wide.hint, true, 'a wide early miss gets the hint too');
  assert.notStrictEqual(shootAt(S.createGame(run), first, first.tEnter + 0.1, 400).hint, true, 'a miss while it is hidden is not early');
  assert.notStrictEqual(shootAt(S.createGame(run), second, earlyTime(second)).hint, true, 'first scout escaped');
  assert.notStrictEqual(shootAt(S.createGame(run), nextCloud, earlyTime(nextCloud)).hint, true, 'later cloud');
  const afterHit = S.createGame(run);
  shootAt(afterHit, first, first.tEnter + 0.1);
  assert.notStrictEqual(shootAt(afterHit, second, earlyTime(second)).hint, true, 'not the first shot');
});

t('streak multiplies, and a miss or an escape resets it', () => {
  const run = S.buildRun(9), g = S.createGame(run);
  const hit = i => { const tg = run.targets[i]; S.step(g, tg.tEnter + 0.5 - g.t); const p = S.posAt(tg, g.t); return S.shoot(g, p.x, p.y); };
  assert.strictEqual(hit(0).streakMult, 1); assert.strictEqual(hit(1).streakMult, 1.1);
  assert.strictEqual(g.streak, 2);
  S.step(g, run.targets[2].tGone + 0.01 - g.t);
  assert.strictEqual(g.streak, 0); assert.strictEqual(g.res[2].type, 'escaped');
});

t('doing nothing scores 0 and the session still ends cleanly', () => {
  const g = S.createGame(S.buildRun(5)); let guard = 0;
  while (!g.done && guard++ < 1e6) S.step(g, S.DT);
  assert.ok(g.done); const s = S.summary(g);
  assert.strictEqual(s.score, 0); assert.strictEqual(s.escaped, s.total); assert.strictEqual(s.rank, 'FOGGED IN');
  assert.strictEqual(s.bestShotData, null);
});

t('summary records the highest-nerve hit and falls back to the largest error', () => {
  const run = S.buildRun(7), g = S.createGame(run);
  assert.strictEqual(S.shoot(g, 0, 0).type, 'dry');
  assert.strictEqual(S.summary(g).bestShotData, null);
  function shot(game, index, depth, offset) {
    const tg = run.targets[index];
    S.step(game, tg.tEnter + (tg.tExit - tg.tEnter) * depth - game.t);
    const p = S.posAt(tg, game.t);
    return S.shoot(game, p.x + offset, p.y);
  }
  shot(g, 0, 0.3, 10);
  const best = shot(g, 1, 0.8, 20), time = g.t;
  shot(g, 2, 0.5, 200);
  const data = S.summary(g).bestShotData;
  assert.deepStrictEqual(data, { scoutIndex: 1, time, x: best.x, y: best.y, tx: best.tx, ty: best.ty,
    error: best.d, type: 'hit', nerve: best.nerve });
  assert.deepStrictEqual(S.summary(g).bestShotData, data, 'summary must be deterministic');

  const misses = S.createGame(run);
  shot(misses, 0, 0.5, 100);
  const worst = shot(misses, 1, 0.5, 200);
  const fallback = S.summary(misses).bestShotData;
  assert.strictEqual(fallback.scoutIndex, 1);
  assert.strictEqual(fallback.type, 'miss');
  assert.strictEqual(fallback.error, worst.d);
  assert.strictEqual(fallback.x, worst.x);
  assert.strictEqual(fallback.tx, worst.tx);
  const replacesFallback = shot(misses, 2, 0.2, 0);
  assert.strictEqual(S.summary(misses).bestShotData.scoutIndex, replacesFallback.target.id);
});

t('skill separates: steady + brave beats sloppy, and blind clicking earns next to nothing', () => {
  const run = S.buildRun(S.hashSeed('cloudread-2026-12-15'));
  const pro = med(scores(run, { depth: 0.85, sigma: 18 }, 25)), good = med(scores(run, { depth: 0.6, sigma: 32 }, 25));
  const avg = med(scores(run, { depth: 0.4, sigma: 50 }, 25)), wild = med(scores(run, { depth: 0.5, sigma: 220 }, 25));
  console.log('    median scores  pro ' + pro + '  good ' + good + '  average ' + avg + '  wild ' + wild);
  assert.ok(pro > good * 1.3 && good > avg * 1.5 && avg > wild * 4);
  assert.strictEqual(S.rankFor(pro), 'ON CLOUD NINE');
  // spamming the middle of the cloud as fast as possible must not be a strategy
  const g = S.createGame(run); let k = 0;
  while (!g.done) { S.step(g, S.DT); if (k++ % 12 === 0) S.shoot(g, 680, 380); }
  console.log('    centre-spam score ' + g.score);
  assert.ok(g.score < avg * 0.6, 'spam ' + g.score + ' vs average ' + avg);
});

t('leaderboard: sorted, per-day, capped, survives broken storage, names are sanitised', () => {
  const st = mem(), d1 = new Date(2026, 11, 15, 10), d2 = new Date(2026, 11, 16, 10);
  B.add(st, { name: 'abc', score: 500 }, d1); const top = B.add(st, { name: '<b>zo e!', score: 900 }, d1);
  B.add(st, { name: '', score: 700 }, d2);
  assert.deepStrictEqual(B.top(st, 10).map(e => e.score), [900, 700, 500]);
  assert.deepStrictEqual(B.top(st, 10, { day: B.dayKey(d1) }).map(e => e.name), ['BZOE', 'ABC']);
  assert.strictEqual(B.top(st, 10, { day: B.dayKey(d2) })[0].name, 'FAN');
  assert.strictEqual(B.placeOf(st, top.id), 1);
  assert.ok(B.toCsv(st).split('\n').length === 4);
  for (let i = 0; i < B.MAX + 50; i++) B.add(st, { name: 'x', score: i }, d2);
  assert.strictEqual(B.load(st).length, B.MAX);
  assert.strictEqual(B.top(st, 1)[0].score, 900, 'the best score must survive the cap');
  st.setItem(B.KEY, '{not json'); assert.deepStrictEqual(B.load(st), []);
  B.add(st, { name: 'ok', score: 1 }); assert.strictEqual(B.load(st).length, 1);
  B.clear(st); assert.strictEqual(B.load(st).length, 0);
});

t('leaderboard: blocked localStorage shows an error and recovers', () => {
  const error = new Error('Storage blocked'); error.name = 'SecurityError';
  const blocked = { getItem() { throw error; } };
  assert.deepStrictEqual(B.top(blocked, 10), []);
  function element() {
    return { children: [], appendChild(child) { this.children.push(child); },
      set textContent(value) { this.text = value; this.children = []; }, get textContent() { return this.text; } };
  }
  const elements = { list: element(), best: element() };
  const document = { getElementById: id => elements[id], createElement: element };
  let storage = null, refresh;
  const window = { CloudBoard: B, addEventListener() {}, get localStorage() { if (!storage) throw error; return storage; } };
  const html = fs.readFileSync(path.join(__dirname, '../leaderboard.html'), 'utf8');
  const script = html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
  vm.runInNewContext(script, { window, document, location: { search: '' }, URLSearchParams, setInterval: fn => { refresh = fn; } });
  assert.strictEqual(elements.list.children[0].textContent, 'Local storage unavailable');
  storage = mem(); refresh();
  assert.strictEqual(elements.list.children[0].textContent, 'No scores yet today. Step up.');
  storage = blocked; refresh();
  assert.strictEqual(elements.list.children[0].textContent, 'Local storage unavailable');
});

console.log(n + ' tests passed');
