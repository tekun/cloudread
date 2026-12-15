// Drives the real game.js against a fake browser: node test/smoke.test.js
// It cannot see pixels. It proves the whole loop (attract -> play -> name -> board -> attract) runs
// without throwing, that input reaches the rules, that scores are saved, and that nothing piles up.
'use strict';
const assert = require('node:assert');
const path = require('node:path');

const listeners = { canvas: {}, window: {} };
let raf = null, drawCalls = 0, posted = 0;
const ctx = new Proxy({}, {
  get(t, k) {
    if (k in t) return t[k];
    if (k === 'createLinearGradient') return () => ({ addColorStop() {} });
    if (k === 'measureText') return s => ({ width: String(s).length * 10 });
    return () => { drawCalls++; };
  },
  set(t, k, v) { t[k] = v; return true; }
});
const canvas = { width: 0, height: 0, style: {}, getContext: () => ctx,
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
  addEventListener: (n, f) => { listeners.canvas[n] = f; } };
const mem = {};
global.window = {
  innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1, location: { search: '?seed=12345&mute=1' },
  localStorage: { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } },
  BroadcastChannel: function () { this.postMessage = () => { posted++; }; },
  addEventListener: (n, f) => { listeners.window[n] = f; },
  requestAnimationFrame: f => { raf = f; }
};
global.document = { getElementById: () => canvas };
global.URLSearchParams = URLSearchParams;
window.CloudSim = require('../src/sim.js');
window.CloudBoard = require('../src/board.js');
require(path.join('..', 'src', 'game.js'));
const G = window.CloudGame, S = window.CloudSim, B = window.CloudBoard;

let now = 0;
function frames(seconds, each) { const n = Math.ceil(seconds * 60); for (let i = 0; i < n; i++) { now += 1000 / 60; const f = raf; f(now); if (each && each() === false) return; } }
const ev = (x, y) => ({ clientX: x, clientY: y, preventDefault() {} });
const tap = (x, y) => listeners.canvas.pointerdown(ev(x, y));
const key = k => listeners.window.keydown({ key: k, repeat: false, preventDefault() {} });

// 1. attract screen runs its own demo, forever
assert.strictEqual(G.mode, 'attract');
frames(200);
assert.strictEqual(G.mode, 'attract'); assert.ok(drawCalls > 1000);
console.log('ok  attract screen loops its demo for 200 s (bot score so far ' + G.game.score + ')');

// 2. full session played with pointer taps
function playSession(skill, name, useKeys) {
  tap(640, 360);
  assert.strictEqual(G.mode, 'play');
  const g = G.game, bot = S.makeBot(g.run, skill);
  frames(120, () => {
    if (G.mode !== 'play') return false;
    for (const s of bot.think(g)) {
      if (useKeys) { listeners.canvas.pointermove(ev(s.x, s.y)); key(' '); } else tap(s.x, s.y);
    }
  });
  assert.strictEqual(G.mode, 'name', 'session must end on the name screen');
  const res = G.result;
  assert.strictEqual(res.score, g.score);
  if (name === null) { frames(26); }                      // walk away: saved as FAN by the timeout
  else { for (const ch of name) key(ch); key('Enter'); }
  assert.strictEqual(G.mode, 'board');
  frames(2);
  return res;
}
const r1 = playSession({ depth: 0.6, sigma: 30, seed: 3 }, 'zoe');
assert.ok(r1.score > 3000 && r1.hits > 15, 'a decent player should score: ' + JSON.stringify(r1));
let top = B.top(window.localStorage, 5);
assert.strictEqual(top[0].name, 'ZOE'); assert.strictEqual(top[0].score, r1.score); assert.strictEqual(posted, 1);
console.log('ok  played a full session by taps: score ' + r1.score + ', ' + r1.hits + '/' + r1.total + ' reads, rank ' + r1.rank);

// 3. board -> attract by tap on the button, Space starts, Escape aborts, then a session that aims by
//    pointer-move and fires with Space, and the player walks away (no tag typed).
//    Arrow/WASD aiming is covered in keyboard.test.js.
tap(640, 640);
assert.strictEqual(G.mode, 'attract');
key(' ');
assert.strictEqual(G.mode, 'play'); key('Escape'); assert.strictEqual(G.mode, 'attract');
console.log('ok  Escape aborts a session back to the attract screen');
const r2 = playSession({ depth: 0.3, sigma: 45, seed: 5 }, null, true);
top = B.top(window.localStorage, 5);
assert.ok(top.some(e => e.name === 'FAN' && e.score === r2.score));
console.log('ok  Space-fired session, player walked away: saved as FAN with ' + r2.score);
frames(20); assert.strictEqual(G.mode, 'attract');
console.log('ok  board screen returns to attract by itself');

// 4. on-screen keyboard
tap(640, 360);
frames(120, () => { if (G.mode !== 'play') return false; if (G.game.t > 5 && G.game.shots === 0) tap(700, 400); });
assert.strictEqual(G.mode, 'name');
frames(0.1);
tap(222 + 2 * 64.5 + 20, 410 + 30); tap(222 + 20, 560 + 30); tap(222 + 20, 410 + 30); tap(940, 590);   // C, DELETE, A, SAVE
assert.strictEqual(G.mode, 'board');
assert.ok(B.load(window.localStorage).some(e => e.name === 'A'), 'on-screen keys must type the tag');
console.log('ok  on-screen keyboard types, deletes and saves');
frames(20);

// 5. an untouched session is not saved and does not ask for a name
const before = B.load(window.localStorage).length;
tap(640, 360); frames(120, () => G.mode === 'play');
assert.strictEqual(G.mode, 'attract'); assert.strictEqual(B.load(window.localStorage).length, before);
console.log('ok  abandoned session goes straight back to attract, nothing saved');

// 6. booth endurance: 40 sessions back to back, state must not grow
for (let i = 0; i < 40; i++) { playSession({ depth: 0.5, sigma: 40, seed: 10 + i }, 'P' + i); tap(640, 640); }
const c = G.counts;
assert.ok(c.fx <= 24 && c.parts <= 300, JSON.stringify(c));
assert.strictEqual(B.load(window.localStorage).length, before + 40);
console.log('ok  40 sessions in a row (' + Math.round(now / 60000) + ' simulated minutes): effects ' + c.fx + ', particles ' + c.parts + ', runs ' + c.runs);
console.log('smoke passed');
