// Keyboard aiming, against the real game.js and a fake browser: node test/keyboard.test.js
// smoke.test.js aims with pointer events only. This file covers the other half of the input table:
// arrows and WASD move the aim, Space and Enter shoot, and a whole session can be played, named and
// dismissed without a pointer. It cannot see pixels. The aim position is not exposed by game.js, so
// it is read from the coordinates game.js passes to the rules (a spy on CloudSim.shoot).
'use strict';
const assert = require('node:assert');
const path = require('node:path');

const listeners = { canvas: {}, window: {} };
let raf = null, now = 0;
const ctx = new Proxy({}, {
  get(t, k) {
    if (k in t) return t[k];
    if (k === 'createLinearGradient') return () => ({ addColorStop() {} });
    if (k === 'measureText') return s => ({ width: String(s).length * 10 });
    return () => {};
  },
  set(t, k, v) { t[k] = v; return true; }
});
const canvas = { width: 0, height: 0, style: {}, getContext: () => ctx,
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
  addEventListener: (n, f) => { listeners.canvas[n] = f; } };
const mem = {};
global.window = {
  innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1, location: { search: '?seed=12345&mute=1' },
  performance: { now: () => now },
  localStorage: { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } },
  BroadcastChannel: function () { this.postMessage = () => {}; },
  addEventListener: (n, f) => { listeners.window[n] = f; },
  requestAnimationFrame: f => { raf = f; }
};
global.document = { getElementById: () => canvas };
global.URLSearchParams = URLSearchParams;
window.CloudSim = require('../src/sim.js');
window.CloudBoard = require('../src/board.js');

// spy: every shot game.js sends to the rules, with the aim it was fired from
const S = window.CloudSim, B = window.CloudBoard;
const shots = [];
const realShoot = S.shoot;
S.shoot = function (g, x, y) { const ev = realShoot(g, x, y); shots.push({ x: x, y: y, type: ev.type, d: ev.d, level: ev.target ? ev.target.level : -1 }); return ev; };
require(path.join('..', 'src', 'game.js'));
const G = window.CloudGame;

function frames(seconds, each) { const n = Math.round(seconds * 60); for (let i = 0; i < n; i++) { now += 1000 / 60; const f = raf; f(now); if (each && each() === false) return; } }
const ev = (x, y) => ({ clientX: x, clientY: y, preventDefault() {} });
const move = (x, y) => listeners.canvas.pointermove(ev(x, y));
const down = (k, repeat) => listeners.window.keydown({ key: k, repeat: !!repeat, preventDefault() {} });
const up = k => listeners.window.keyup({ key: k });
const key = k => { down(k); up(k); };
// Where is the aim? Fire and read what reached the rules. With no scout in the air this is a dry
// shot, which the rules ignore, so probing does not spend anything.
function aim(fireKey) { const n = shots.length; key(fireKey || ' '); assert.strictEqual(shots.length, n + 1, 'the fire key must reach the rules once'); return shots[n]; }
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, msg + ': got ' + a + ', wanted ' + b + ' +/- ' + tol);

frames(1);
assert.strictEqual(G.mode, 'attract');

// 1. Space starts a session from the title; Space and Enter both shoot from the current aim
key(' ');
assert.strictEqual(G.mode, 'play');
move(640, 360);
let p = aim(' ');
near(p.x, 640, 0.01, 'Space fires at the aim (x)'); near(p.y, 360, 0.01, 'Space fires at the aim (y)');
p = aim('Enter');
near(p.x, 640, 0.01, 'Enter fires at the aim (x)'); near(p.y, 360, 0.01, 'Enter fires at the aim (y)');
assert.strictEqual(p.type, 'dry', 'no scout is in the air in the first second');
assert.strictEqual(G.game.shots, 0, 'dry shots are not counted');
console.log('ok  Space starts a session; Space and Enter shoot from the aim');

// 2. each of the eight keys moves the aim one way only, and only while held
// Speed is checked loosely (300 to 900 px/s) so that tuning it does not break this test.
const DIRS = [['ArrowLeft', -1, 0], ['ArrowRight', 1, 0], ['ArrowUp', 0, -1], ['ArrowDown', 0, 1],
              ['a', -1, 0], ['d', 1, 0], ['w', 0, -1], ['s', 0, 1],
              ['A', -1, 0], ['D', 1, 0], ['W', 0, -1], ['S', 0, 1]];      // Caps Lock / Shift
for (const [k, dx, dy] of DIRS) {
  key('Escape'); key(' '); assert.strictEqual(G.mode, 'play');            // fresh session: no scouts yet
  move(640, 360);
  down(k); frames(0.25); up(k);
  const a = aim();
  const mx = a.x - 640, my = a.y - 360, along = dx ? mx * dx : my * dy, across = dx ? my : mx;
  assert.ok(along > 75 && along < 225, k + ' must move the aim its own way at 300-900 px/s, moved ' + along.toFixed(1) + ' px in 0.25 s');
  near(across, 0, 0.01, k + ' must not move the aim on the other axis');
  frames(0.25);
  const b = aim();
  near(b.x, a.x, 0.01, k + ' released: aim must stop (x)'); near(b.y, a.y, 0.01, k + ' released: aim must stop (y)');
}
console.log('ok  arrows and WASD (either case) move the aim in the right direction and stop on release');

// 3. two keys give a diagonal; opposite keys cancel
key('Escape'); key(' '); move(640, 360);
down('ArrowRight'); down('s'); frames(0.2); up('ArrowRight'); up('s');
p = aim();
assert.ok(p.x > 700 && p.y > 420, 'right + down must move both axes: ' + JSON.stringify(p));
near(p.x - 640, p.y - 360, 0.01, 'both axes move at the same speed');
move(640, 360);
down('a'); down('ArrowRight'); frames(0.2); up('a'); up('ArrowRight');
p = aim();
near(p.x, 640, 0.01, 'left + right cancel');
console.log('ok  two keys aim diagonally, opposite keys cancel');

// 4. the aim stops at the edges of the field
key('Escape'); key(' '); move(640, 360);
down('ArrowLeft'); down('ArrowUp'); frames(1.3); up('ArrowLeft'); up('ArrowUp');
p = aim();
assert.strictEqual(p.x, 0); assert.strictEqual(p.y, 0);
key('Escape'); key(' '); move(640, 360);
down('d'); down('s'); frames(1.3); up('d'); up('s');
p = aim();
assert.strictEqual(p.x, S.W); assert.strictEqual(p.y, S.H);
console.log('ok  the aim is held inside the field (0..' + S.W + ', 0..' + S.H + ')');

// 5. a held fire key (auto-repeat) shoots once; losing focus releases held aim keys
key('Escape'); key(' '); move(640, 360);
let n = shots.length;
down(' '); down(' ', true); down(' ', true); down('Enter', true); up(' ');
assert.strictEqual(shots.length, n + 1, 'auto-repeat must not fire again');
down('ArrowRight'); frames(0.1); listeners.window.blur({}); const a5 = aim(); frames(0.2); const b5 = aim();
near(b5.x, a5.x, 0.01, 'after the window loses focus the aim must not keep drifting');
up('ArrowRight');
console.log('ok  key auto-repeat fires once; window blur releases held keys');

// 6. keyboard and pointer share one aim: the pointer places it, keys continue from there
key('Escape'); key(' '); move(200, 500);
down('ArrowRight'); frames(0.1); up('ArrowRight');
p = aim();
assert.ok(p.x > 230 && p.x < 290, 'keys continue from where the pointer left the aim: ' + p.x); near(p.y, 500, 0.01, 'y kept');
console.log('ok  pointer and keys move the same aim');

// Measure the speed from a fresh game, through the same shot spy used by the input tests.
key('Escape'); key(' '); move(640, 360);
down('ArrowRight'); frames(0.25); up('ArrowRight');
const speed = (aim().x - 640) / 0.25;
assert.ok(speed > 0, 'the measured keyboard aim speed must be positive');
console.log('ok  measured keyboard aim speed: ' + speed.toFixed(1) + ' px/s');

// A pair is launched in the same level, 0.5 seconds apart; waves do not overlap.
function waves(run) {
  const result = [];
  for (let i = 0; i < run.targets.length; i++) {
    const a = run.targets[i], b = run.targets[i + 1];
    if (b && a.level === b.level && Math.abs(b.spawnT - a.spawnT - 0.5) < 1e-8) {
      result.push([a, b]); i++;
    } else result.push([a]);
  }
  return result;
}

// Search exact positions on a 1/120 s grid in both orders. Among reachable choices,
// maximise the smaller depth; ties favour the earliest second shot.
function pairPlan(pair, aimSpeed) {
  const samples = pair.map(tg => {
    const points = [];
    for (let i = 0; ; i++) {
      const t = tg.tEnter + i / 120;
      if (t >= tg.tExit - 1 / 30) break;      // the key is pressed on a 1/60 s frame: keep a frame or two inside the cloud
      const p = S.posAt(tg, t);
      points.push({ id: tg.id, t: t, x: p.x, y: p.y, depth: (t - tg.tEnter) / (tg.tExit - tg.tEnter) });
    }
    return points;
  });
  let best = null, bestDepth = -1;
  for (const [first, second] of [[0, 1], [1, 0]]) {
    for (const a of samples[first]) for (const b of samples[second]) {
      const depth = Math.min(a.depth, b.depth);
      if (depth < bestDepth || b.t <= a.t) continue;
      const travel = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) / aimSpeed;
      if (b.t - a.t < travel + 0.1) continue;
      if (depth > bestDepth || !best || b.t < best[1].t) { best = [a, b]; bestDepth = depth; }
    }
  }
  return best;
}

const seeds = Array.from(new Set([12345, S.hashSeed('cloudread-' + B.dayKey()), ...Array.from({ length: 200 }, (_, i) => i + 1)]));
let pairsChecked = 0, slowUnreachable = 0;
for (const seed of seeds) {
  const pairs = waves(S.buildRun(seed)).filter(wave => wave.length === 2);
  assert.strictEqual(pairs.length, 6, 'all pair waves must be identified for seed ' + seed);
  for (const pair of pairs) {
    assert.ok(pairPlan(pair, speed), 'unreachable pair in seed ' + seed + ', scouts ' + pair.map(t => t.id));
    pairsChecked++;
    if (!pairPlan(pair, 150)) slowUnreachable++;
  }
}
console.log('ok  ' + pairsChecked + ' pairs reachable at measured speed across ' + seeds.length + ' seeds');
assert.ok(slowUnreachable > 0, 'the reachability check must find an unreachable pair at 150 px/s');
console.log('ok  ' + slowUnreachable + ' pairs unreachable at 150 px/s');

// 7. a whole session with the keyboard only: steer with arrows/WASD, shoot with Space/Enter,
//    type the tag, save with Enter, dismiss the board with Space. No pointer event after this line.
key('Escape');
assert.strictEqual(G.mode, 'attract');
const savedBefore = B.load(window.localStorage).length;
key('Enter');
assert.strictEqual(G.mode, 'play');
const g = G.game, run = g.run;
let first = 0;
// Plan pairs with the reachability search and single scouts at 45% depth.
const plan = waves(run).flatMap(wave => {
  if (wave.length === 2) { const found = pairPlan(wave, speed); assert.ok(found); return found; }
  const tg = wave[0], t = tg.tEnter + (tg.tExit - tg.tEnter) * 0.45, q = S.posAt(tg, t);
  return [{ id: tg.id, t: t, x: q.x, y: q.y }];
}).map(shot => ({ ...shot, done: false }))
  .sort((a, b) => a.t - b.t);
const start = aim();                                 // dry probe: nothing is in the air yet
let cx = start.x, cy = start.y;                      // our own estimate of the aim, corrected at each shot
first = shots.length;
const held = {};
const hold = (k, on) => { if (on && !held[k]) { down(k); held[k] = true; } else if (!on && held[k]) { up(k); held[k] = false; } };
const useWasd = () => plan.filter(s => s.done).length % 2 === 1;     // alternate arrows and WASD per scout
let lastT = g.t, fires = 0;
frames(130, () => {
  if (G.mode !== 'play') return false;
  // dead reckoning of the aim from the keys we hold (corrected from the spy whenever we fire)
  const dt = g.t - lastT; lastT = g.t;
  const L = held.ArrowLeft || held.a, R = held.ArrowRight || held.d, U = held.ArrowUp || held.w, D = held.ArrowDown || held.s;
  cx = Math.min(S.W, Math.max(0, cx + ((R ? 1 : 0) - (L ? 1 : 0)) * speed * dt));
  cy = Math.min(S.H, Math.max(0, cy + ((D ? 1 : 0) - (U ? 1 : 0)) * speed * dt));
  const nx = plan.find(s => !s.done);
  if (!nx) { for (const k in held) hold(k, false); return; }
  if (g.t >= nx.t) {
    const k = fires++ % 2 ? 'Enter' : ' ';
    key(k); nx.done = true;
    const sh = shots[shots.length - 1]; cx = sh.x; cy = sh.y;
    return;
  }
  const w = useWasd(), step = speed / 60 / 2 + 0.5;
  const kl = w ? 'a' : 'ArrowLeft', kr = w ? 'd' : 'ArrowRight', ku = w ? 'w' : 'ArrowUp', kd = w ? 's' : 'ArrowDown';
  for (const k in held) if (k !== kl && k !== kr && k !== ku && k !== kd) hold(k, false);
  hold(kl, nx.x - cx < -step); hold(kr, nx.x - cx > step);
  hold(ku, nx.y - cy < -step); hold(kd, nx.y - cy > step);
});
for (const k in held) hold(k, false);
assert.strictEqual(G.mode, 'name', 'a keyboard session must end on the name screen');
const res = G.result, mine = shots.slice(first);
assert.strictEqual(mine.length, run.targets.length, 'one key press per scout reached the rules');
assert.strictEqual(res.hits + res.open + res.misses, g.shots);
assert.strictEqual(res.hits, res.total, 'steering by keys must land every read: ' + JSON.stringify(res));
assert.ok(res.score > 2500, 'keyboard player should reach a real score: ' + res.score);
console.log('ok  keyboard-only session: ' + res.hits + '/' + res.total + ' reads, ' + res.open + ' open, ' + res.misses + ' misses, ' +
  res.escaped + ' escaped, score ' + res.score + ', rank ' + res.rank);

// 8. tag by keyboard (letters, a digit, Backspace), Enter saves, Space leaves the board
for (const ch of 'wasd') key(ch);                    // aim keys are plain letters here
key('Backspace'); key('7'); key('x'); key('y');      // 5 characters max: the last one is dropped
frames(1);
key('Enter');
assert.strictEqual(G.mode, 'board');
const all = B.load(window.localStorage);
assert.strictEqual(all.length, savedBefore + 1);
assert.ok(all.some(e => e.name === 'WAS7X' && e.score === res.score), 'tag typed on the keyboard must be saved: ' + JSON.stringify(all.map(e => e.name)));
frames(2); key(' ');
assert.strictEqual(G.mode, 'attract');
console.log('ok  tag typed, corrected and saved by keyboard as WAS7X; Space leaves the board');

// 9. keys typed on the name screen must not leave the aim drifting in the next session
frames(0.6);
key(' '); assert.strictEqual(G.mode, 'play');
move(640, 360); frames(0.3);
p = aim();
near(p.x, 640, 0.01, 'aim must rest when no key is held (x)'); near(p.y, 360, 0.01, 'aim must rest when no key is held (y)');
key('Escape');
console.log('ok  no stuck keys after the name screen');

// 10. Escape saves a completed score under the typed tag or the default, but still aborts play
function reachName() {
  key(' '); assert.strictEqual(G.mode, 'play');
  let lastInput = now;
  frames(120, () => {
    if (G.mode !== 'play') return false;
    if (G.game.shots === 0) {
      const target = S.activeTargets(G.game).find(t => S.isHidden(t, G.game.t));
      if (target) { const pos = S.posAt(target, G.game.t); move(pos.x, pos.y); key(' '); }
    }
    if (now - lastInput >= 10000) { key('x'); lastInput = now; }
  });
  assert.strictEqual(G.mode, 'name');
  assert.ok(G.result.score > 0);
  return G.result.score;
}
for (const tag of ['BOB', '']) {
  const score = reachName(), before = B.load(window.localStorage).length;
  for (const ch of tag) key(ch);
  key('Escape');
  assert.strictEqual(G.mode, 'attract', 'Escape returns to the title');
  const entries = B.load(window.localStorage);
  assert.strictEqual(entries.length, before + 1, 'Escape must save exactly one score');
  assert.ok(entries.some(e => e.name === (tag || 'FAN') && e.score === score), 'Escape must save the current tag and score');
  console.log('ok  Escape saved ' + (tag || 'FAN') + ' with score ' + score);
}
const beforeAbort = B.load(window.localStorage).length;
key(' '); assert.strictEqual(G.mode, 'play');
frames(10, () => {
  const target = S.activeTargets(G.game).find(t => S.isHidden(t, G.game.t));
  if (target) { const pos = S.posAt(target, G.game.t); move(pos.x, pos.y); key(' '); return false; }
});
assert.ok(G.game.shots > 0);
key('Escape');
assert.strictEqual(G.mode, 'attract');
assert.strictEqual(B.load(window.localStorage).length, beforeAbort, 'Escape must abort play without saving');
console.log('ok  Escape aborts active play without saving');

let inputFailures = 0;
function inputTest(name, test) {
  try { test(); console.log('ok  ' + name); }
  catch (e) { inputFailures++; console.error('not ok  ' + name + ': ' + e.message); }
  finally { up('d'); up('Enter'); key('Escape'); }
}
function heldIntoName(k) {
  key(' '); assert.strictEqual(G.mode, 'play');
  let lastInput = now, heldKey = false;
  frames(120, () => {
    if (G.mode !== 'play') return false;
    if (G.game.shots === 0 && S.activeTargets(G.game).length) key(' ');
    if (!heldKey && G.game.t >= G.game.run.duration - 0.1) { down(k); heldKey = true; }
    if (now - lastInput >= 10000) { move(640, 360); lastInput = now; }
  });
  assert.ok(heldKey); assert.strictEqual(G.mode, 'name');
}
inputTest('held D repeats do not type on the name screen', () => {
  heldIntoName('d');
  for (let i = 0; i < 5; i++) down('d', true);
  const count = B.load(window.localStorage).length;
  key('Escape');
  const entries = B.load(window.localStorage);
  assert.strictEqual(entries.length, count + 1);
  assert.strictEqual(entries[entries.length - 1].name, 'FAN');
});
inputTest('held and early Enter cannot save; a later Enter saves once', () => {
  heldIntoName('Enter');
  const count = B.load(window.localStorage).length;
  down('Enter', true); up('Enter'); frames(0.3); key('Enter');
  assert.strictEqual(G.mode, 'name'); assert.strictEqual(B.load(window.localStorage).length, count);
  frames(0.7); down('Enter', true); up('Enter');
  assert.strictEqual(G.mode, 'name'); assert.strictEqual(B.load(window.localStorage).length, count);
  key('Enter'); assert.strictEqual(G.mode, 'board');
  assert.strictEqual(B.load(window.localStorage).length, count + 1);
});
inputTest('letters and digits do not repeat, but Backspace does', () => {
  reachName();
  key('a'); down('a', true); key('7'); down('7', true); down('Backspace', true);
  key('Escape');
  const entries = B.load(window.localStorage);
  assert.strictEqual(entries[entries.length - 1].name, 'A');
});
for (const k of [' ', 'Enter']) {
  inputTest('double ' + (k === ' ' ? 'Space' : 'Enter') + ' stays on title', () => {
    reachName(); frames(1); key('Enter'); assert.strictEqual(G.mode, 'board');
    frames(1.3); key(k); assert.strictEqual(G.mode, 'attract');
    frames(0.15); key(k); assert.strictEqual(G.mode, 'attract');
    frames(0.45); key(k); assert.strictEqual(G.mode, 'play');
  });
}
assert.strictEqual(inputFailures, 0, 'keyboard input regressions');
console.log('keyboard passed');
