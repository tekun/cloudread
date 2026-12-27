// Drives the real game.js against a fake browser: node test/smoke.test.js
// It cannot see pixels. It proves the whole loop (attract -> play -> name -> board -> attract) runs
// without throwing, that input reaches the rules, that scores are saved, and that nothing piles up.
'use strict';
const assert = require('node:assert');
const path = require('node:path');

const listeners = { canvas: {}, window: {} };
let raf = null, drawCalls = 0, posted = 0, now = 0;
let recorded = null;
let currentPath = [];
const states = [];
const ctx = new Proxy({ globalAlpha: 1, tx: 0, ty: 0, dash: [] }, {
  get(t, k) {
    if (k in t) return t[k];
    if (k === 'createLinearGradient') return () => ({ addColorStop() {} });
    if (k === 'measureText') return s => ({ width: String(s).length * Number(/(\d+(?:\.\d+)?)px/.exec(t.font || '10px')[1]) * 0.6 });
    if (k === 'save') return () => { states.push({ ...t }); if (recorded) recorded.push({ kind: k }); };
    if (k === 'restore') return () => { Object.assign(t, states.pop()); if (recorded) recorded.push({ kind: k }); };
    if (k === 'beginPath') return () => { currentPath = []; if (recorded) recorded.push({ kind: k }); };
    if (k === 'setLineDash') return dash => { t.dash = dash.slice(); if (recorded) recorded.push({ kind: k, args: dash.slice() }); };
    if (k === 'stroke') return () => {
      drawCalls++;
      if (recorded) recorded.push({ kind: k, path: currentPath.slice(), color: t.strokeStyle, alpha: t.globalAlpha,
        lineWidth: t.lineWidth, dash: (t.dash || []).slice(), origin: [t.tx || 0, t.ty || 0] });
    };
    if (['rect', 'arc', 'moveTo', 'lineTo', 'arcTo', 'ellipse', 'closePath'].includes(k)) return (...args) => {
      drawCalls++;
      if (recorded) { const call = { kind: k, args }; currentPath.push(call); recorded.push(call); }
    };
    if (k === 'clip' || k === 'fill') return () => {
      drawCalls++;
      if (recorded) recorded.push({ kind: k, path: currentPath.slice(), color: t.fillStyle, alpha: t.globalAlpha,
        origin: [t.tx || 0, t.ty || 0] });
    };
    if (k === 'fillRect' || k === 'fillText' || k === 'strokeText' || k === 'translate') return (...args) => {
      drawCalls++;
      if (k === 'translate') { t.tx = (t.tx || 0) + args[0]; t.ty = (t.ty || 0) + args[1]; }
      if (recorded) recorded.push({ kind: k, args, color: k === 'strokeText' ? t.strokeStyle : t.fillStyle,
        alpha: t.globalAlpha, lineWidth: t.lineWidth, textAlign: t.textAlign, textBaseline: t.textBaseline, font: t.font });
    };
    return () => { drawCalls++; };
  },
  set(t, k, v) { t[k] = v; return true; }
});
const canvas = { width: 0, height: 0, style: {}, getContext: () => ctx,
  getBoundingClientRect: () => ({ left: 0, top: 0, width: window.innerWidth, height: window.innerHeight }),
  addEventListener: (n, f) => { listeners.canvas[n] = f; } };
const mem = {};
global.window = {
  innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1, location: { search: '?seed=12345&mute=1' },
  performance: { now: () => now },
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
const resultLegend = 'READS = hidden hits     NERVE = how deep in the cloud you dared to shoot';
const errorLegend = 'AVG HIT ERROR = mean shot distance to scout on hidden hits (hit radius ' + S.HIT_R + ' px)';

function frames(seconds, each) { const n = Math.ceil(seconds * 60); for (let i = 0; i < n; i++) { now += 1000 / 60; const f = raf; f(now); if (each && each() === false) return; } }
const ev = (x, y) => ({ clientX: x, clientY: y, preventDefault() {} });
const tap = (x, y) => listeners.canvas.pointerdown(ev(x, y));
const key = k => listeners.window.keydown({ key: k, repeat: false, preventDefault() {} });
const previousDraw = (calls, index) => calls.slice(0, index).reverse().find(c => c.kind !== 'save' && c.kind !== 'restore');

function contrast(rgb1, rgb2) {
  function luminance(rgb) {
    const linear = rgb.map(v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  }
  const l1 = luminance(rgb1), l2 = luminance(rgb2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
function checkScreenContrast(labels) {
  recorded = []; frames(1 / 60); const calls = recorded; recorded = null;
  for (const label of labels) {
    const index = calls.findIndex(c => c.kind === 'fillText' && c.args[0] === label);
    assert.ok(index >= 0, 'missing screen text: ' + label);
    const dimmer = calls.slice(0, index).reverse().find(c => c.kind === 'fillRect' &&
      c.args[0] === 0 && c.args[1] === 0 && c.args[2] === 1280 && c.args[3] === 720);
    const rgba = dimmer && /^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/.exec(dimmer.color);
    assert.ok(rgba, 'missing full-screen dimmer behind ' + label);
    const alpha = Number(rgba[4]);
    const background = rgba.slice(1, 4).map(v => Number(v) * alpha + 255 * (1 - alpha));
    const color = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(calls[index].color);
    assert.ok(color, 'expected a solid text color for ' + label);
    const ratio = contrast(color.slice(1).map(v => parseInt(v, 16)), background);
    assert.ok(ratio >= 7, label + ' needs contrast against the brightest cloud; got ' + ratio.toFixed(2));
  }
}

// 1. attract screen runs its own demo, forever
assert.strictEqual(G.mode, 'attract');
frames(1 / 60);

// Cloud shading stays inside the opaque bank and wraps invisibly as levels widen.
tap(640, 360);
recorded = []; frames(1 / 60); let cloudCalls = recorded; recorded = null;
assert.strictEqual(G.mode, 'play');
const body = cloudCalls.find(c => c.kind === 'fillRect' && c.args[0] === 410 && c.args[1] === 0 && c.args[3] === 720);
assert.ok(body, 'level 1 cloud body must be drawn');
assert.deepStrictEqual(body.args, [410, 0, 540, 720]);
const bumps = cloudCalls.filter(c => c.kind === 'fill' && c.color === body.color && c.path.length === 1 && c.path[0].kind === 'arc');
assert.strictEqual(bumps.length, 60, 'cloud must keep 30 bumps on each edge');
const edgeRng = S.rng(99), expectedBumps = [];
for (let y = -20; y <= 740; y += 26) {
  for (const x of [410, 950]) {
    const dx = (edgeRng() - 0.5) * 18, radius = 30 + edgeRng() * 20, phase = edgeRng() * 6.28;
    expectedBumps.push([x + dx + Math.sin((1 / 60) * 0.7 + phase) * 4, y, radius, 0, 6.283]);
  }
}
bumps.forEach((b, i) => {
  assert.ok(b.path[0].args[2] >= 30 && b.path[0].args[2] <= 50);
  assert.deepStrictEqual(b.path[0].args, expectedBumps[i], 'edge bump geometry must not change');
});

let previousPuffs = null, wraps = 0, visible = 0, maxLevel = 0;
for (let frame = 0; frame < 60 * 60; frame++) {
  if (frame % 600 === 0) listeners.canvas.pointermove(ev(640, 360));
  recorded = []; frames(1 / 60); cloudCalls = recorded; recorded = null;
  assert.strictEqual(G.mode, 'play');
  maxLevel = Math.max(maxLevel, G.game.level);
  const cloudBody = cloudCalls.find(c => c.kind === 'fillRect' && c.args[0] > 0 && c.args[1] === 0 &&
    c.args[2] < 1280 && c.args[3] === 720 && typeof c.color === 'object');
  assert.ok(cloudBody, 'cloud body is required in every frame');
  const [c0, , width] = cloudBody.args, c1 = c0 + width;
  let clips = [], clipStack = [];
  const puffs = [];
  for (const call of cloudCalls) {
    if (call.kind === 'save') clipStack.push(clips.slice());
    else if (call.kind === 'restore') clips = clipStack.pop();
    else if (call.kind === 'clip') clips.push(call.path);
    else if (call.kind === 'fill' && call.color === 'rgba(150,185,230,0.16)') {
      assert.strictEqual(call.path.length, 1);
      assert.strictEqual(call.path[0].kind, 'arc');
      const [x, y, r] = call.path[0].args, alpha = call.alpha * 0.16;
      const crosses = x - r < c0 || x + r > c1;
      const bodyClip = clips.some(p => p.length === 1 && p[0].kind === 'rect' &&
        p[0].args[0] === c0 && p[0].args[1] === 0 && p[0].args[2] === width && p[0].args[3] === 720);
      assert.ok(!(bodyClip && crosses && alpha > 0), 'a tinted puff crosses a straight body-only clip');
      assert.ok(!crosses || alpha === 0, 'visible puffs must stay wholly inside the cloud body');
      puffs.push({ x, y, r, alpha });
    }
  }
  assert.strictEqual(puffs.length, 16, 'all inner puffs must be tracked');
  puffs.forEach((p, i) => {
    if (p.alpha > 0.02) visible++;
    if (!previousPuffs) return;
    const prev = previousPuffs[i], distance = Math.hypot(p.x - prev.x, p.y - prev.y);
    assert.strictEqual(p.r, prev.r, 'puff identity should be stable');
    assert.ok(Math.abs(p.alpha - prev.alpha) < 0.02, 'puff opacity must not pop');
    if (distance > 40) {
      wraps++;
      assert.ok(p.alpha <= 0.02 && prev.alpha <= 0.02, 'puffs must wrap while invisible');
    }
  });
  previousPuffs = puffs;
}
assert.ok(visible > 0 && wraps > 0 && maxLevel >= 2, 'exercise visible puffs, wraps and widening clouds');
const realDateNow = Date.now;
Date.now = () => 123456789;
try { key('Escape'); } finally { Date.now = realDateNow; }
console.log('ok  cloud geometry is unchanged; inner puffs stay inside and wrap without popping for 60 s');

// Inspect every attract frame, including shot timing and both scouts in overlapping waves.
const captions = ['ONE SHOT. LATER = MORE POINTS', 'NOW IT IS HIDDEN - WAIT...', 'IT FLIES IN',
  'SHOOT WHERE IT IS, INSIDE THE CLOUD'];
const demoLabel = 'DEMO - YOU WILL NOT SEE IT';
const attractFailures = new Map(), seenCaptions = new Set();
let lastDemoShot = null, hiddenFrames = 0, demoHits = 0, overlapFrames = 0;
let hiddenIncomingFrames = 0, shotWithOtherScoutFrames = 0;
const promptSizes = new Set();
function attractCheck(number, fn) {
  if (attractFailures.has(number)) return;
  try { fn(); } catch (e) { attractFailures.set(number, e.message); }
}
function opacity(call) {
  const rgba = typeof call.color === 'string' && /^rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*([\d.]+)\s*\)$/.exec(call.color);
  return (call.alpha === undefined ? 1 : call.alpha) * (rgba ? Number(rgba[1]) : 1);
}
function fontSize(call) { return Number(/(\d+(?:\.\d+)?)px/.exec(call.font)[1]); }
function hexRgb(color) {
  const m = typeof color === 'string' && /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(color);
  assert.ok(m, 'expected a solid hex text color: ' + color);
  return m.slice(1).map(v => parseInt(v, 16));
}
function xrayStrokes(calls) {
  return calls.filter(c => c.kind === 'stroke' && c.color === '#003366' && c.dash.length &&
    c.path.some(p => p.kind === 'moveTo' && p.args[0] === 22 && p.args[1] === 0));
}
const realShoot = S.shoot;
S.shoot = function (g, x, y) {
  const shot = realShoot(g, x, y);
  if (G.mode === 'attract' && shot.type !== 'dry') { lastDemoShot = g.t; if (shot.type === 'hit') demoHits++; }
  return shot;
};
try {
  for (let frame = 0; frame < 60 * 60; frame++) {
    recorded = []; frames(1 / 60); const calls = recorded; recorded = null;
    const body = calls.findIndex(c => c.kind === 'fillRect' && typeof c.color === 'object' && c.args[0] > 0 &&
      c.args[1] === 0 && c.args[2] < 1280 && c.args[3] === 720);
    const afterCloud = calls.slice(body + 1);
    const active = S.activeTargets(G.game);
    if (active.length > 1) overlapFrames++;
    if (active.some(t => S.isHidden(t, G.game.t)) && active.some(t => G.game.t < t.tEnter)) hiddenIncomingFrames++;
    if (lastDemoShot !== null && G.game.t - lastDemoShot < 1 && active.length) shotWithOtherScoutFrames++;
    const expected = lastDemoShot !== null && G.game.t - lastDemoShot < 1 ? captions[0] :
      active.some(t => S.isHidden(t, G.game.t)) ? captions[1] :
      active.some(t => G.game.t < t.tEnter) ? captions[2] : captions[3];
    const texts = calls.filter(c => c.kind === 'fillText');
    const found = texts.filter(c => captions.includes(c.args[0]));
    found.forEach(c => seenCaptions.add(c.args[0]));
    attractCheck(1, () => {
      assert.ok(body >= 0, 'cloud body not found');
      assert.ok(!afterCloud.some(c => c.kind === 'fillRect' && c.args[0] === 0 && c.args[1] === 0 &&
        c.args[2] === 1280 && c.args[3] === 720 && opacity(c) > 0.2), 'full-screen dimmer after cloud');
      assert.ok(!afterCloud.some(c => c.kind === 'fill' && opacity(c) > 0.2 && c.path.some(p => p.kind === 'rect' &&
        p.args[0] === 0 && p.args[1] === 0 && p.args[2] === 1280 && p.args[3] === 720)), 'full-screen path fill after cloud');
    });
    attractCheck(2, () => {
      const bands = calls.filter(c => c.kind === 'fillRect' && c.args[0] === 0 && c.args[2] === 1280 &&
        ((c.args[1] === 0 && c.args[3] === 88) || (c.args[1] === 600 && c.args[3] === 120)));
      assert.strictEqual(bands.length, 2, 'two full-width bands are required');
      for (const band of bands) {
        const rgba = /^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/.exec(band.color);
        assert.ok(rgba && Number(rgba[4]) >= 0.94 && opacity(band) >= 0.94, 'band must be solid dark RGBA');
        const a = opacity(band), bg = rgba.slice(1, 4).map(v => Number(v) * a + 255 * (1 - a));
        const bandIndex = calls.indexOf(band);
        const bandTexts = calls.slice(bandIndex + 1).filter(c => c.kind === 'fillText' &&
          c.args[2] >= band.args[1] && c.args[2] < band.args[1] + band.args[3]);
        assert.ok(bandTexts.length, 'band must contain text');
        for (const text of bandTexts) {
          assert.ok(text.args[2] - fontSize(text) / 2 >= band.args[1] &&
            text.args[2] + fontSize(text) / 2 <= band.args[1] + band.args[3], 'text must fit within its band');
          assert.ok(opacity(text) === 1 && contrast(hexRgb(text.color), bg) >= 7, text.args[0] + ' needs 7:1 band contrast');
        }
      }
      const line = texts.find(c => c.args[0] === demoLabel);
      assert.ok(line && line.color === '#003366' && fontSize(line) >= 20, 'cloud demo label must be dark blue and at least 20 px');
      assert.ok(contrast(hexRgb(line.color), [219, 233, 251]) >= 7, 'demo label needs 7:1 cloud contrast');
      assert.ok(line.args[1] >= calls[body].args[0] && line.args[1] <= calls[body].args[0] + calls[body].args[2] &&
        line.args[2] > 88 && line.args[2] < 600, 'demo label must be on the cloud');
      const title = texts.find(c => c.args[0] === 'CLOUDREAD');
      const subtitle = texts.find(c => c.args[0] === '9 CLOUDS.  85 SECONDS.  CAN YOU SHOOT WHAT YOU CANNOT SEE?');
      const controls = texts.find(c => c.args[0] === 'MOUSE: aim + click      TOUCH: tap      KEYS: arrows + space');
      const leaders = texts.find(c => c.args[0].startsWith("TODAY'S TOP 5:"));
      assert.ok(title && title.args[1] < 640 && title.args[2] < 88 && fontSize(title) >= 55, 'title belongs on the left of the top band');
      assert.ok(subtitle && subtitle.args[1] > 640 && subtitle.args[2] < 88 && subtitle.color === '#ffd45a', 'yellow line belongs on the right');
      assert.ok(controls && leaders && controls.args[2] >= 600 && controls.args[2] < leaders.args[2] && leaders.args[2] < 720,
        'controls and top five belong on separate bottom-band rows');
    });
    attractCheck(3, () => {
      for (const c of afterCloud) {
        let rect;
        if (c.kind === 'fillRect') rect = c.args;
        else if (c.kind === 'fill' && c.path.length === 1 && c.path[0].kind === 'rect') rect = c.path[0].args;
        else if (c.kind === 'fill' && c.path.some(p => p.kind === 'arcTo')) {
          const points = c.path.filter(p => p.kind === 'moveTo' || p.kind === 'lineTo' || p.kind === 'arcTo');
          const ys = points.flatMap(p => p.kind === 'arcTo' ? [p.args[1], p.args[3]] : [p.args[1]]);
          rect = [0, Math.min(...ys), 0, Math.max(...ys) - Math.min(...ys)];
        }
        if (!rect || opacity(c) < 0.5 || (rect[2] === 6 && rect[3] === 6)) continue;
        assert.ok(rect[1] >= 0 && rect[1] + rect[3] <= 88 || rect[1] >= 600 && rect[1] + rect[3] <= 720,
          'opaque rectangle outside title bands: ' + rect.join(','));
      }
    });
    const hidden = G.game.run.targets.filter(t => G.game.t >= t.spawnT && G.game.t < t.spawnT + t.life &&
      S.isHidden(t, G.game.t) && (!G.game.res[t.id] || G.game.res[t.id].type === 'miss'));
    if (hidden.length) hiddenFrames++;
    attractCheck(4, () => {
      const outlines = xrayStrokes(afterCloud);
      assert.strictEqual(outlines.length, hidden.length, 'every hidden unhit scout needs one dashed outline');
      for (const tg of hidden) {
        const p = S.posAt(tg, G.game.t);
        assert.ok(outlines.some(c => Math.hypot(c.origin[0] - p.x, c.origin[1] - p.y) <= 1), 'outline must follow posAt');
      }
      if (hidden.length) assert.strictEqual(texts.filter(c => c.args[0] === demoLabel).length, 1, 'demo label must appear once');
    });
    attractCheck(5, () => {
      assert.strictEqual(found.length, 1, 'exactly one caption per frame');
      assert.strictEqual(found[0].args[0], expected, 'caption priority must follow shot, hidden, incoming, default');
      assert.ok(fontSize(found[0]) >= 26, 'caption must be at least 26 px');
      assert.ok(found[0].args[1] < 640 && found[0].args[2] >= 600 && found[0].args[2] < 640, 'caption belongs at bottom left');
    });
    if (frame < 10 * 60) attractCheck(6, () => {
      const prompt = texts.find(c => c.args[0] === 'CLICK  -  TAP  -  PRESS SPACE  TO PLAY');
      assert.ok(prompt, 'call to play must never disappear');
      assert.ok(prompt.args[1] > 640 && prompt.args[2] >= 600 && prompt.args[2] < 640, 'call to play belongs at bottom right');
      promptSizes.add(fontSize(prompt));
    });
  }
} finally { S.shoot = realShoot; recorded = null; }
attractCheck(4, () => { assert.ok(hiddenFrames > 0 && demoHits > 0, 'exercise hidden scouts and demo hits'); });
attractCheck(5, () => {
  assert.deepStrictEqual([...seenCaptions].sort(), captions.slice().sort(), 'all four captions must appear over 60 seconds');
  assert.ok(overlapFrames > 0, 'exercise overlapping scouts');
  assert.ok(hiddenIncomingFrames > 0 && shotWithOtherScoutFrames > 0, 'exercise caption priority with overlapping scouts');
});
attractCheck(6, () => assert.ok(promptSizes.size > 1, 'call to play must pulse'));
for (let criterion = 1; criterion <= 6; criterion++) {
  if (attractFailures.has(criterion)) console.error('not ok  attract criterion ' + criterion + ': ' + attractFailures.get(criterion));
  else console.log('ok  attract criterion ' + criterion);
}
assert.strictEqual(attractFailures.size, 0, 'attract screen regressions');

// A miss leaves a hidden scout visible in x-ray; restarting forgets the previous demo shot.
key('Escape');
let demoTarget;
frames(10, () => { demoTarget = S.activeTargets(G.game).find(t => S.isHidden(t, G.game.t)); return !demoTarget; });
assert.ok(demoTarget);
assert.strictEqual(S.shoot(G.game, 0, 0).type, 'miss');
recorded = []; frames(1 / 60); let missedDemo = recorded; recorded = null;
const missedPos = S.posAt(demoTarget, G.game.t);
assert.ok(xrayStrokes(missedDemo).some(c => Math.hypot(c.origin[0] - missedPos.x, c.origin[1] - missedPos.y) <= 1),
  'a missed hidden scout must remain outlined');
key('Escape');
frames(10, () => G.game.shots === 0);
assert.ok(G.game.shots > 0);
recorded = []; frames(1 / 60); const shotDemo = recorded; recorded = null;
assert.ok(shotDemo.some(c => c.kind === 'fillText' && c.args[0] === captions[0]));
key('Escape');
recorded = []; frames(1 / 60); const resetDemo = recorded; recorded = null;
assert.ok(resetDemo.some(c => c.kind === 'fillText' && c.args[0] === captions[3]), 'new demo must forget last shot');

frames(200);
assert.strictEqual(G.mode, 'attract'); assert.ok(drawCalls > 1000);
console.log('ok  attract screen loops its demo for 200 s (bot score so far ' + G.game.score + ')');

// Inactivity aborts play without saving, even after a shot, and each input starts a fresh deadline.
const idleSaved = B.load(window.localStorage).length;
tap(640, 360); frames(3); tap(640, 360);
assert.ok(G.game.shots > 0);
frames(19.9); assert.strictEqual(G.mode, 'play');
frames(1.1); assert.strictEqual(G.mode, 'attract');
assert.strictEqual(B.load(window.localStorage).length, idleSaved);
for (const input of [
  () => listeners.canvas.pointermove(ev(500, 300)),
  () => tap(500, 300),
  () => listeners.canvas.pointerdown({ ...ev(500, 300), pointerType: 'touch' }),
  () => key('x')
]) {
  tap(640, 360); frames(19); input(); frames(19);
  assert.strictEqual(G.mode, 'play', 'input must reset the idle deadline');
  frames(1.1); assert.strictEqual(G.mode, 'attract');
}
tap(640, 360);
now += 21000; raf(now);
assert.strictEqual(G.mode, 'attract', 'idle time must include long gaps between frames');
console.log('ok  idle play returns to attract; mouse, touch and keyboard reset the deadline');

// The first early tag gives a readable, temporary hint for every firing input.
for (const input of ['mouse', 'touch', 'keyboard']) {
  tap(640, 360);
  const tg = G.game.run.targets[0];
  frames(5, () => G.game.t < tg.spawnT + 0.5);
  const p = S.posAt(tg, G.game.t);
  assert.ok(G.game.t < tg.tEnter && p.x >= 0 && p.x <= S.W);
  if (input === 'keyboard') { listeners.canvas.pointermove(ev(p.x, p.y)); key(' '); }
  else listeners.canvas.pointerdown({ ...ev(p.x, p.y), pointerType: input });
  assert.strictEqual(G.game.open, 1);
  recorded = []; frames(1 / 60); const calls = recorded; recorded = null;
  const i = calls.findIndex(c => c.kind === 'fillText' && c.args[0] === 'WAIT UNTIL IT IS INSIDE THE CLOUD');
  assert.ok(i >= 0, input + ' should show the hint');
  assert.ok(previousDraw(calls, i) && previousDraw(calls, i).kind === 'strokeText', 'hint should have a contrasting outline');
  frames(3);
  recorded = []; frames(1 / 60); const after = recorded; recorded = null;
  assert.ok(!after.some(c => c.kind === 'fillText' && c.args[0] === 'WAIT UNTIL IT IS INSIDE THE CLOUD'), 'hint should expire');
  const second = G.game.run.targets[1];
  frames(5, () => G.game.t < second.spawnT + 0.5);
  const q = S.posAt(second, G.game.t); tap(q.x, q.y);
  recorded = []; frames(1 / 60); const later = recorded; recorded = null;
  assert.ok(!later.some(c => c.kind === 'fillText' && c.args[0] === 'WAIT UNTIL IT IS INSIDE THE CLOUD'), 'later early tags should not show the hint');
  key('Escape');
}
console.log('ok  first-scout hint appears once per session for mouse, touch and keyboard');

// Every press gets readable feedback, including spent scouts and dry presses.
const pressFailures = [];
function pressCheck(name, fn) {
  try { fn(); console.log('ok  ' + name); }
  catch (error) { pressFailures.push(name + ': ' + error.message); console.error('not ok  ' + pressFailures[pressFailures.length - 1]); }
  finally { recorded = null; key('Escape'); }
}
function captureFrame() { recorded = []; frames(1 / 60); const calls = recorded; recorded = null; return calls; }
function textCalls(calls, label) { return calls.filter(c => c.kind === 'fillText' && c.args[0] === label); }
function waitFor(t) { frames(15, () => G.game.t < t); assert.ok(G.game.t >= t, 'target time must be reached'); }
function wideTap(tg) {
  const p = S.posAt(tg, G.game.t);
  tap(p.x, p.y < 360 ? p.y + 120 : p.y - 120);
}
function scoutFills(calls) {
  return calls.filter(c => c.kind === 'fill' && c.path.some(p => p.kind === 'moveTo' && p.args[0] === 22 && p.args[1] === 0));
}
function trailFills(calls) {
  return calls.filter(c => c.kind === 'fill' && typeof c.color === 'string' && c.color.startsWith('rgba(255,178,31,'));
}
pressCheck('press criterion 1: spent scouts', () => {
  tap(640, 360);
  const tg = G.game.run.targets[0]; waitFor(tg.spawnT + 0.5);
  let calls = captureFrame(), scout = scoutFills(calls)[0];
  assert.ok(scout && scout.color === '#ffb21f' && scout.alpha === 1 && trailFills(calls).length, 'live scout and trail');
  wideTap(tg); assert.strictEqual(G.game.res[tg.id].type, 'miss');
  calls = captureFrame(); scout = scoutFills(calls)[0];
  assert.ok(scout && /^#([\da-f]{2})\1\1$/i.test(scout.color) && scout.alpha === 0.5, 'missed scout must be grey at half opacity');
  assert.strictEqual(trailFills(calls).length, 0, 'spent scout must not leave an orange trail');
  waitFor(tg.tExit + 0.8);
  calls = captureFrame(); scout = scoutFills(calls)[0];
  assert.ok(G.game.t < tg.spawnT + tg.life && scout && scout.alpha === 0.5, 'scout stays spent after its scoring window');
});
pressCheck('press criterion 2: dry answers', () => {
  tap(640, 360);
  const tg = G.game.run.targets[0]; waitFor(tg.spawnT + 0.5);
  const p = S.posAt(tg, G.game.t), missY = p.y < 360 ? p.y + 120 : p.y - 120;
  tap(p.x, missY);
  assert.strictEqual(G.game.res[tg.id].type, 'miss');
  const stats = () => [G.game.score, G.game.streak, G.game.shots, G.game.misses];
  const before = stats();
  for (let i = 0; i < 10; i++) {
    const x = i === 0 ? p.x : 640 + i, y = i === 0 ? missY : 300;
    tap(x, y);
    const calls = captureFrame(), messages = calls.filter(c => c.kind === 'fillText' && ['ALREADY SHOT', 'NO TARGET'].includes(c.args[0]));
    assert.deepStrictEqual(stats(), before, 'dry presses must not change the score or counts');
    assert.strictEqual(messages.length, 1, 'each dry press replaces the previous message');
    assert.strictEqual(messages[0].args[0], 'ALREADY SHOT');
    assert.strictEqual(messages[0].args[1], Math.min(S.W - 90, Math.max(90, x)), 'dry feedback follows the crosshair within the field');
    if (i === 0) {
      const miss = textCalls(calls, 'MISS')[0], detail = textCalls(calls, 'TOO EARLY')[0], dry = messages[0];
      assert.ok(miss && detail && (dry.args[2] - fontSize(dry) / 2 > detail.args[2] + fontSize(detail) / 2 ||
        dry.args[2] + fontSize(dry) / 2 < miss.args[2] - fontSize(miss) / 2), 'dry text must not overlap miss feedback');
    }
  }
  tap(0, 0);
  let edge = textCalls(captureFrame(), 'ALREADY SHOT')[0];
  assert.ok(edge && edge.args[1] >= 90 && edge.args[2] - fontSize(edge) / 2 >= 74, 'dry message stays visible at the top left');
  tap(S.W, S.H);
  edge = textCalls(captureFrame(), 'ALREADY SHOT')[0];
  assert.ok(edge && edge.args[1] <= S.W - 90 && edge.args[2] + fontSize(edge) / 2 <= S.H, 'dry message stays visible at the bottom right');
  assert.deepStrictEqual(stats(), before);
  waitFor(tg.spawnT + tg.life + 0.02);
  frames(15, () => S.activeTargets(G.game).length > 0);
  assert.strictEqual(S.activeTargets(G.game).length, 0, 'test needs an empty sky');
  tap(640, 300);
  const calls = captureFrame();
  assert.strictEqual(textCalls(calls, 'NO TARGET').length, 1);
  assert.strictEqual(textCalls(calls, 'ALREADY SHOT').length, 0);
  assert.deepStrictEqual(stats(), before);
});
pressCheck('press criterion 3: every early miss', () => {
  tap(640, 360);
  for (let i = 0; i < 2; i++) {
    const tg = G.game.run.targets[i]; waitFor(tg.spawnT + 0.5);
    assert.ok(G.game.t < tg.tEnter, 'miss must be before cloud entry');
    wideTap(tg); assert.strictEqual(G.game.res[tg.id].type, 'miss');
    const calls = captureFrame();
    assert.strictEqual(textCalls(calls, 'TOO EARLY').length, 1, 'each early miss needs its reason');
    assert.strictEqual(textCalls(calls, 'WAIT UNTIL IT IS INSIDE THE CLOUD').length, i === 0 ? 1 : 0);
    assert.ok(!calls.some(c => c.kind === 'fillText' && / px off$/.test(c.args[0])), 'early miss replaces pixel distance');
  }
  const tg = G.game.run.targets[2]; waitFor(tg.tEnter + 0.1); wideTap(tg);
  assert.strictEqual(G.game.res[tg.id].type, 'miss');
  const calls = captureFrame();
  assert.ok(calls.some(c => c.kind === 'fillText' && / px off$/.test(c.args[0])), 'hidden miss retains pixel distance');
});
pressCheck('press criterion 4: feedback stays below HUD', () => {
  const failures = [];
  for (const kind of ['hit', 'miss', 'open', 'escaped', 'dry', 'nerve', 'hit-later']) {
    try {
      tap(640, 360);
      const tg = G.game.run.targets[0], y = kind === 'hit-later' ? 160 : 96;
      tg.ys.fill(y);
      if (kind === 'dry') tap(640, 80);
      else if (kind === 'escaped') waitFor(tg.tGone);
      else if (kind === 'nerve') { waitFor(tg.tEnter + 0.1); listeners.canvas.pointermove(ev(640, 80)); }
      else {
        waitFor(kind === 'hit' || kind === 'hit-later' ? tg.tEnter + 0.1 : tg.spawnT + 0.5);
        const p = S.posAt(tg, G.game.t);
        if (kind === 'miss') tap(p.x + (p.x < 640 ? 120 : -120), p.y);
        else tap(p.x, p.y);
        assert.strictEqual(G.game.res[tg.id].type, kind === 'hit-later' ? 'hit' : kind);
      }
      const labels = kind === 'hit' || kind === 'hit-later' ? [s => s.startsWith('+'), s => s.startsWith('NERVE x')] :
        kind === 'miss' ? [s => s === 'MISS', s => s === 'TOO EARLY'] :
        kind === 'open' ? [s => s === '+15', s => s === 'TOO EARLY - WAIT FOR THE CLOUD'] :
        kind === 'escaped' ? [s => s === 'ESCAPED'] : kind === 'dry' ? [s => s === 'NO TARGET'] : [s => /^x\d/.test(s)];
      for (let frame = 0; frame < (kind === 'nerve' ? 1 : 50); frame++) {
        const calls = captureFrame();
        for (const match of labels) {
          const label = calls.find(c => c.kind === 'fillText' && match(c.args[0]));
          assert.ok(label, kind + ' feedback must be drawn throughout its life');
          assert.ok(label.args[2] - fontSize(label) / 2 >= 74, kind + ' text overlaps HUD: ' + label.args[0]);
          if (kind !== 'nerve') assert.ok(label.args[2] > (kind === 'dry' ? 80 : y), kind + ' feedback must be below its anchor');
        }
      }
    } catch (error) { failures.push(kind + ': ' + error.message); }
    finally { recorded = null; key('Escape'); }
  }
  assert.deepStrictEqual(failures, [], failures.join('\n'));
});
assert.deepStrictEqual(pressFailures, [], pressFailures.join('\n'));

// Text boxes estimate glyph width and include the widest outline/halo actually drawn.
function feedbackBox(calls, fill) {
  const index = calls.indexOf(fill);
  let stroke = 0;
  for (let i = index - 1; i >= 0 && calls[i].kind !== 'fillText'; i--) {
    const c = calls[i];
    if (c.kind === 'strokeText' && c.args[0] === fill.args[0] && c.args[1] === fill.args[1] && c.args[2] === fill.args[2]) {
      stroke = Math.max(stroke, c.lineWidth / 2);
    }
  }
  assert.ok(stroke > 0, fill.args[0] + ' must have an outline');
  const size = fontSize(fill), width = Math.min(String(fill.args[0]).length * size * 0.6, fill.args[3] || Infinity);
  const x = fill.args[1], y = fill.args[2];
  assert.strictEqual(fill.textBaseline, 'middle', 'feedback uses a middle baseline');
  assert.ok(['center', 'left', 'right'].includes(fill.textAlign), 'known text alignment');
  const left = fill.textAlign === 'center' ? x - width / 2 : fill.textAlign === 'right' ? x - width : x;
  return { left: left - stroke, right: left + width + stroke, top: y - size / 2 - stroke, bottom: y + size / 2 + stroke };
}
function boxesIntersect(a, b) { return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom; }
function withinField(box, label) {
  assert.ok(box.left >= 0 && box.right <= S.W && box.top >= 74 && box.bottom <= S.H,
    label + ' outside field: ' + JSON.stringify(box));
}
function feedbackTexts(calls) {
  return calls.filter(c => c.kind === 'fillText' && ['MISS', 'TOO EARLY', 'ALREADY SHOT', 'NO TARGET',
    'WAIT UNTIL IT IS INSIDE THE CLOUD'].includes(c.args[0]));
}
function crosshairArms(calls, x, y) {
  const strokes = calls.filter(c => c.kind === 'stroke' && c.path.length === 8 &&
    c.path.every((p, i) => p.kind === (i % 2 ? 'lineTo' : 'moveTo')) &&
    c.path.every(p => p.args[0] === x || p.args[1] === y));
  assert.ok(strokes.length, 'crosshair arms must be recorded at the shot');
  const stroke = strokes.reduce((a, b) => a.lineWidth >= b.lineWidth ? a : b), pad = stroke.lineWidth / 2;
  const boxes = [];
  for (let i = 0; i < stroke.path.length; i += 2) {
    const a = stroke.path[i].args, b = stroke.path[i + 1].args;
    boxes.push({ left: Math.min(a[0], b[0]) - pad, right: Math.max(a[0], b[0]) + pad,
      top: Math.min(a[1], b[1]) - pad, bottom: Math.max(a[1], b[1]) + pad });
  }
  return boxes;
}
const readabilityFailures = [];
function readabilityCheck(name, fn) {
  try { fn(); console.log('ok  readability ' + name); }
  catch (error) { readabilityFailures.push(name + ': ' + error.message); console.error('not ok  readability ' + readabilityFailures[readabilityFailures.length - 1]); }
  finally { recorded = null; key('Escape'); }
}
function earlyMiss(x, y, later) {
  tap(640, 360);
  const first = G.game.run.targets[0];
  let tg = first;
  if (later) {
    waitFor(first.spawnT + 0.5);
    const p = S.posAt(first, G.game.t); tap(p.x, p.y);
    assert.strictEqual(G.game.res[first.id].type, 'open');
    const firstShot = G.game.t;
    tg = G.game.run.targets[1];
    waitFor(Math.max(tg.spawnT + 0.5, firstShot + 2.6));
  } else waitFor(tg.spawnT + 0.5);
  assert.ok(G.game.t < tg.tEnter, 'test shot must be early');
  tap(x, y);
  assert.strictEqual(G.game.res[tg.id].type, 'miss', 'pointer must cause a miss at ' + x + ',' + y);
}
readabilityCheck('criterion 1: nonoverlapping text over its lifetime', () => {
  const failures = [];
  for (const later of [false, true]) for (const y of [75, 90, 110, 128, 160, 700]) {
    try {
      earlyMiss(640, y, later);
      for (let frame = 0; frame < 160; frame++) {
        if (frame === 6) tap(640, y);
        const calls = captureFrame(), texts = feedbackTexts(calls);
        if (frame < 58) {
          assert.strictEqual(texts.filter(c => c.args[0] === 'MISS').length, 1, 'miss must persist');
          assert.strictEqual(texts.filter(c => c.args[0] === 'TOO EARLY').length, 1, 'reason must persist');
        }
        if (frame >= 6 && frame < 58) assert.strictEqual(texts.filter(c => c.args[0] === 'ALREADY SHOT').length, 1, 'dry answer must persist');
        if (!later && frame < 145) assert.strictEqual(texts.filter(c => c.args[0] === 'WAIT UNTIL IT IS INSIDE THE CLOUD').length, 1, 'first hint must persist');
        if (later) assert.ok(!texts.some(c => c.args[0] === 'WAIT UNTIL IT IS INSIDE THE CLOUD'), 'later shot has no hint');
        if (frame > 155) assert.strictEqual(texts.length, 0, 'feedback must expire');
        for (const text of texts) withinField(feedbackBox(calls, text), text.args[0] + ' at y=' + y);
        for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
          assert.ok(!boxesIntersect(feedbackBox(calls, texts[i]), feedbackBox(calls, texts[j])),
            texts[i].args[0] + ' overlaps ' + texts[j].args[0] + ' at frame ' + frame);
        }
      }
    } catch (error) { failures.push((later ? 'later' : 'first') + ' y=' + y + ': ' + error.message); }
    finally { recorded = null; key('Escape'); }
  }
  assert.deepStrictEqual(failures, [], failures.join('\n'));
});
readabilityCheck('criterion 2: miss and open-tag edge bounds', () => {
  const failures = [];
  for (const x of [0, 4, 1276, 1280]) {
    try {
      earlyMiss(x, 300, false);
      for (let frame = 0; frame < 155; frame++) {
        if (frame === 6) tap(x, 300);
        const calls = captureFrame(), texts = feedbackTexts(calls);
        for (const label of frame < 58 ? ['MISS', 'TOO EARLY'] : []) {
          const found = textCalls(calls, label); assert.strictEqual(found.length, 1, label + ' must remain visible');
        }
        if (frame >= 6 && frame < 58) assert.strictEqual(textCalls(calls, 'ALREADY SHOT').length, 1, 'dry answer must remain visible');
        if (frame < 145) assert.strictEqual(textCalls(calls, 'WAIT UNTIL IT IS INSIDE THE CLOUD').length, 1, 'hint must remain visible');
        for (const text of texts) withinField(feedbackBox(calls, text), text.args[0] + ' at x=' + x);
      }
    } catch (error) { failures.push('miss x=' + x + ': ' + error.message); }
    finally { recorded = null; key('Escape'); }
  }
  for (const dir of [1, -1]) {
    try {
      tap(640, 360);
      const tg = G.game.run.targets.find(t => t.dir === dir);
      assert.ok(tg, 'need a scout from each side');
      frames(15, () => { const p = S.posAt(tg, G.game.t); return G.game.t < tg.spawnT || p.x < 0 || p.x > S.W; });
      const p = S.posAt(tg, G.game.t);
      assert.ok(G.game.t >= tg.spawnT && G.game.t < tg.tEnter && (dir === 1 ? p.x <= 6 : p.x >= S.W - 6), 'first visible moment at edge');
      tap(p.x, p.y); assert.strictEqual(G.game.res[tg.id].type, 'open');
      for (let frame = 0; frame < 155; frame++) {
        const calls = captureFrame();
        for (const label of ['+15', 'TOO EARLY - WAIT FOR THE CLOUD']) {
          const found = textCalls(calls, label);
          if (frame < 58) assert.strictEqual(found.length, 1, label + ' must remain visible');
          for (const text of found) withinField(feedbackBox(calls, text), label + ' from direction ' + dir);
        }
        for (const text of textCalls(calls, 'WAIT UNTIL IT IS INSIDE THE CLOUD'))
          withinField(feedbackBox(calls, text), 'hint from direction ' + dir);
      }
    } catch (error) { failures.push('open dir=' + dir + ': ' + error.message); }
    finally { recorded = null; key('Escape'); }
  }
  try {
    tap(640, 360);
    const tg = G.game.run.targets[0];
    tg.ys.fill(148);
    frames(15, () => { const p = S.posAt(tg, G.game.t); return G.game.t < tg.spawnT || p.x < 0 || p.x > S.W; });
    const p = S.posAt(tg, G.game.t); tap(p.x, p.y);
    assert.strictEqual(G.game.res[tg.id].type, 'open');
    for (let frame = 0; frame < 60; frame++) {
      const calls = captureFrame();
      for (const label of ['+15', 'TOO EARLY - WAIT FOR THE CLOUD']) {
        for (const text of textCalls(calls, label)) withinField(feedbackBox(calls, text), label + ' near HUD');
      }
    }
  } catch (error) { failures.push('open near HUD: ' + error.message); }
  finally { recorded = null; key('Escape'); }
  assert.deepStrictEqual(failures, [], failures.join('\n'));
});
readabilityCheck('criterion 3: crosshair arms avoid miss reason', () => {
  const failures = [];
  for (const y of [75, 90, 110, 128, 160, 360, 700]) {
    try {
      earlyMiss(640, y, false);
      for (let frame = 0; frame < 65; frame++) {
        const calls = captureFrame(), found = textCalls(calls, 'TOO EARLY');
        if (frame < 58) assert.strictEqual(found.length, 1, 'reason must remain visible');
        for (const reason of found) {
          const box = feedbackBox(calls, reason);
          assert.ok(crosshairArms(calls, 640, y).every(arm => !boxesIntersect(box, arm)), 'crosshair crosses reason at frame ' + frame);
        }
      }
    } catch (error) { failures.push('y=' + y + ': ' + error.message); }
    finally { recorded = null; key('Escape'); }
  }
  assert.deepStrictEqual(failures, [], failures.join('\n'));
});
readabilityCheck('criterion 4: escaped and live scout visuals', () => {
  tap(640, 360);
  const tg = G.game.run.targets[0];
  function scoutAt(calls) {
    const p = S.posAt(tg, G.game.t);
    return scoutFills(calls).find(c => Math.hypot(c.origin[0] - p.x, c.origin[1] - p.y) < 0.01);
  }
  function targetTrail(calls) {
    return trailFills(calls).filter(c => c.path.some(a => a.kind === 'arc' && Array.from({ length: 10 }, (_, i) => i + 1).some(i => {
      const t = G.game.t - i * 0.035, p = S.posAt(tg, t);
      return t >= tg.spawnT && Math.hypot(a.args[0] - p.x, a.args[1] - p.y) < 0.01;
    })));
  }
  waitFor(tg.tGone - 0.1);
  let calls = captureFrame(), scout = scoutAt(calls);
  assert.ok(!G.game.res[tg.id] && scout && scout.color === '#ffb21f' && scout.alpha === 1, 'live scout stays orange and opaque');
  assert.ok(targetTrail(calls).length > 0, 'live scout retains its trail');
  waitFor(tg.tGone);
  let checked = 0;
  while (G.game.t + 1 / 60 < tg.spawnT + tg.life) {
    calls = captureFrame(); scout = scoutAt(calls); checked++;
    assert.strictEqual(G.game.res[tg.id].type, 'escaped');
    assert.ok(scout && /^#([\da-f]{2})\1\1$/i.test(scout.color) && scout.alpha === 0.5, 'escaped scout must be grey at half opacity');
    assert.strictEqual(targetTrail(calls).length, 0, 'escaped scout has no trail');
  }
  assert.ok(checked > 1, 'exercise escaped scout until it leaves');
  waitFor(tg.spawnT + tg.life + 0.05);
  assert.ok(!scoutAt(captureFrame()), 'escaped scout disappears after its flight');
});
assert.deepStrictEqual(readabilityFailures, [], readabilityFailures.join('\n'));

// Hidden-hit score and detail must stay legible on both the white cloud and dark sky.
tap(640, 360);
let hidden;
frames(10, () => { hidden = S.activeTargets(G.game).find(t => S.isHidden(t, G.game.t)); return !hidden; });
assert.ok(hidden, 'a scout should enter the cloud');
const hitPos = S.posAt(hidden, G.game.t);
tap(hitPos.x, hitPos.y);
assert.strictEqual(G.game.hits, 1);
function checkHitFeedback() {
  recorded = []; frames(1 / 60); const calls = recorded; recorded = null;
  const labels = ['+' + G.game.score, 'NERVE x'];
  return labels.map(label => {
    const index = calls.findIndex(c => c.kind === 'fillText' && String(c.args[0]).startsWith(label));
    assert.ok(index >= 0, 'missing hit feedback: ' + label);
    const fill = calls[index], outline = previousDraw(calls, index);
    assert.ok(outline && outline.kind === 'strokeText', 'missing outline behind ' + label);
    assert.deepStrictEqual(outline.args, fill.args, 'outline must follow the hit text');
    assert.ok(outline.lineWidth >= 4, 'outline must be wide enough to remain visible');
    const fg = /^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/.exec(fill.color);
    const bg = /^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/.exec(outline.color);
    assert.ok(fg && bg, 'hit text and outline must have explicit RGBA colors');
    assert.strictEqual(Number(fg[4]), Number(bg[4]), 'text and outline must fade together');
    assert.ok(contrast(fg.slice(1, 4).map(Number), bg.slice(1, 4).map(Number)) >= 7,
      'hit text must contrast with its outline');
    return Number(fg[4]);
  });
}
const firstAlpha = checkHitFeedback();
frames(0.5);
const laterAlpha = checkHitFeedback();
assert.ok(laterAlpha.every((alpha, i) => alpha > 0 && alpha < firstAlpha[i]), 'hit feedback should fade');
frames(0.6);
recorded = []; frames(1 / 60); const afterHit = recorded; recorded = null;
assert.ok(!afterHit.some(c => c.kind === 'fillText' && c.args[0] === '+' + G.game.score), 'hit feedback should expire');
key('Escape');
assert.strictEqual(G.mode, 'attract');
console.log('ok  hidden-hit feedback has contrasting outlines and fades away');

// Open tags and escapes need their own contrast even over the pale sky or cloud.
function checkOpenEscapedFeedback(labels) {
  recorded = []; frames(1 / 60); const calls = recorded; recorded = null;
  return labels.map(label => {
    const index = calls.findIndex(c => c.kind === 'fillText' && c.args[0] === label);
    assert.ok(index >= 0, 'missing feedback: ' + label);
    const fill = calls[index], outline = previousDraw(calls, index);
    assert.ok(outline && outline.kind === 'strokeText', 'missing outline behind ' + label);
    assert.deepStrictEqual(outline.args, fill.args, 'outline must follow ' + label);
    assert.ok(outline.lineWidth >= 4, 'outline must be at least 4 px wide');
    const fg = /^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/.exec(fill.color);
    const bg = /^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/.exec(outline.color);
    assert.ok(fg && bg, 'feedback text and outline must have explicit RGBA colors');
    assert.strictEqual(Number(fg[4]), Number(bg[4]), 'text and outline must fade together');
    assert.ok(contrast(fg.slice(1, 4).map(Number), bg.slice(1, 4).map(Number)) >= 4.5,
      label + ' must contrast with its outline');
    return Number(fg[4]);
  });
}
const feedbackFailures = [];
for (const kind of ['early', 'late', 'escaped']) {
  tap(640, 360);
  try {
    const tg = G.game.run.targets[kind === 'late' ? 0 : 1];
    if (kind === 'early') {
      frames(10, () => G.game.t < tg.spawnT + 0.5);
      const p = S.posAt(tg, G.game.t);
      assert.ok(G.game.t < tg.tEnter && p.y > 456, 'early tag must cover the pale lower sky');
      tap(p.x, p.y);
      assert.strictEqual(G.game.res[tg.id].type, 'open');
    } else if (kind === 'late') {
      frames(10, () => G.game.t <= tg.tExit);
      assert.ok(G.game.t > tg.tExit && G.game.t < tg.tGone, 'late tag must be after exit and before escape');
      const p = S.posAt(tg, G.game.t); tap(p.x, p.y);
      assert.strictEqual(G.game.res[tg.id].type, 'open');
    } else {
      frames(12, () => G.game.t < tg.tGone);
      assert.strictEqual(G.game.res[tg.id].type, 'escaped');
    }
    const labels = kind === 'escaped' ? ['ESCAPED'] : ['+15', kind === 'early' ?
      'TOO EARLY - WAIT FOR THE CLOUD' : 'TOO LATE - IT WAS OUT'];
    const initial = checkOpenEscapedFeedback(labels);
    frames(0.5);
    const faded = checkOpenEscapedFeedback(labels);
    assert.ok(faded.every((alpha, i) => alpha > 0 && alpha < initial[i]), kind + ' feedback should fade');
    frames(0.6);
    recorded = []; frames(1 / 60); const after = recorded; recorded = null;
    assert.ok(!after.some(c => (c.kind === 'fillText' || c.kind === 'strokeText') && labels.includes(c.args[0])),
      kind + ' feedback should expire completely');
  } catch (error) {
    feedbackFailures.push(kind + ': ' + error.message);
  } finally {
    recorded = null;
    key('Escape');
  }
}
assert.deepStrictEqual(feedbackFailures, [], feedbackFailures.join('\n'));
console.log('ok  open and escaped feedback has contrasting outlines and fades away');

// 2. full session played with pointer taps
function playSession(skill, name, useKeys) {
  tap(640, 360);
  assert.strictEqual(G.mode, 'play');
  const g = G.game, bot = S.makeBot(g.run, skill);
  let playFrames = 0;
  if (name === 'zoe') recorded = [];
  frames(120, () => {
    if (name === 'zoe' && G.mode === 'play') {
      assert.strictEqual(xrayStrokes(recorded).length, 0, 'x-ray must never appear in play');
      assert.ok(!recorded.some(c => c.kind === 'fillText' && c.args[0] === demoLabel), 'demo label must never appear in play');
      playFrames++; recorded = [];
    }
    if (G.mode !== 'play') return false;
    for (const s of bot.think(g)) {
      if (useKeys) { listeners.canvas.pointermove(ev(s.x, s.y)); key(' '); } else tap(s.x, s.y);
    }
  });
  if (name === 'zoe') { recorded = null; assert.ok(playFrames > 4000, 'inspect a full play session'); }
  assert.strictEqual(G.mode, 'name', 'session must end on the name screen');
  const res = G.result;
  if (name === 'zoe') {
    assert.ok(res.hits > 0);
    recorded = []; frames(1 / 60); const header = recorded; recorded = null;
    const errorLabel = header.find(c => c.kind === 'fillText' && c.args[1] === 486 && c.args[2] === 96);
    const explanation = errorLabel && header.find(c => c.kind === 'fillText' &&
      c.args[0].startsWith(errorLabel.args[0] + ' = '));
    assert.deepStrictEqual({
      hiddenHits: !!errorLabel && /\bHIT\b/i.test(errorLabel.args[0]) &&
        !!explanation && /\bhidden hits\b/i.test(explanation.args[0]),
      hitRadius: header.some(c => c.kind === 'fillText' &&
        new RegExp('hit radius ' + S.HIT_R + ' px\\b', 'i').test(c.args[0]))
    }, { hiddenHits: true, hitRadius: true }, 'error text must explain hidden hits and the hit radius');
    assert.ok(header.some(c => c.kind === 'fillText' && c.args[1] === errorLabel.args[1] &&
      c.args[2] === 136 && c.args[0] === Math.round(res.avgErr) + ' px'), 'draw the rounded hit error');
    checkScreenContrast(['SCORE', 'READS', 'AVG HIT ERROR', 'NERVE', 'BEST STREAK', resultLegend, errorLegend]);
    assert.ok(res.bestShotData);
    recorded = []; frames(6); const calls = recorded; recorded = null;
    assert.ok(calls.some(c => c.kind === 'fillText' && c.args[0] === 'REPLAY - HIGHEST NERVE'));
    const positions = calls.filter(c => c.kind === 'translate' && c.args[0] !== 890);
    assert.ok(positions.length > 10, 'the replay should draw the scout throughout the loop');
    assert.ok(new Set(positions.map(c => c.args.map(v => Math.round(v)).join(','))).size > 10,
      'the replay scout should move along its path');
    const tg = g.run.targets[res.bestShotData.scoutIndex];
    assert.ok(positions.some((p, i) => i && (p.args[0] - positions[i - 1].args[0]) * tg.dir < -50),
      'the replay should return to the start of the path');
    for (const radius of [26, 48]) assert.ok(calls.some(c => c.kind === 'arc' && c.args[0] === res.bestShotData.x &&
      c.args[1] === res.bestShotData.y && c.args[2] === radius), 'missing replay crosshair or impact');
    assert.ok(calls.some(c => c.kind === 'fillRect' && c.args[2] === S.W && c.args[3] === S.H && c.color === '#164a7e'),
      'the replay should cover the cloud with a clear sky');
  }
  assert.strictEqual(res.score, g.score);
  if (name === null) { frames(26); }                      // walk away: saved as FAN by the timeout
  else { for (const ch of name) key(ch); if (name !== 'zoe') frames(1); key('Enter'); }
  assert.strictEqual(G.mode, 'board');
  frames(2);
  return res;
}
const r1 = playSession({ depth: 0.6, sigma: 30, seed: 3 }, 'zoe');
checkScreenContrast(['SCORE', 'READS', 'AVG HIT ERROR', 'NERVE', 'BEST STREAK', resultLegend, errorLegend]);
assert.ok(r1.score > 3000 && r1.hits > 15, 'a decent player should score: ' + JSON.stringify(r1));
let top = B.top(window.localStorage, 5);
assert.strictEqual(top[0].name, 'ZOE'); assert.strictEqual(top[0].score, r1.score); assert.strictEqual(posted, 1);
console.log('ok  played a full session by taps: score ' + r1.score + ', ' + r1.hits + '/' + r1.total + ' reads, rank ' + r1.rank);

// Exercise the real board screen with the saved player at different places.
const boardStore = window.localStorage, originalBoard = boardStore.getItem(B.KEY);
const player = B.load(boardStore).find(e => e.name === 'ZOE');
const boardFailures = [];
function boardCase(label, check) {
  try { check(); console.log('ok  ' + label); }
  catch (e) { boardFailures.push(label + ': ' + e.message); console.error('not ok  ' + label + ': ' + e.message); }
}
function boardFixture(better, gap, includePlayer = true) {
  const entries = Array.from({ length: better }, (_, i) => ({
    id: 'fixture-' + i, name: 'R' + String(i + 1).padStart(2, '0'),
    score: player.score + gap + (better - i - 1) * 10, day: player.day, ts: player.ts - 1000
  }));
  entries.push({ id: 'other-day', name: 'OLD', score: player.score + 9999, day: '1900-01-01', ts: 0 });
  if (includePlayer) entries.push(player);
  boardStore.setItem(B.KEY, JSON.stringify(entries));
  return entries;
}
function boardDraw() {
  recorded = []; frames(1 / 60); const calls = recorded; recorded = null;
  return calls.filter(c => c.kind === 'fillText');
}
function boardNumbers(calls, x) {
  return calls.filter(c => c.args[1] === x && /^\d+\.$/.test(c.args[0]));
}
function boardLine(calls, expected, title) {
  const heading = calls.find(c => c.args[0] === title);
  const line = calls.find(c => c.args[0] === expected);
  const firstRow = boardNumbers(calls, 340)[0];
  assert.ok(heading && line && firstRow, 'missing title, line or first row: ' + expected);
  const size = c => Number(/(\d+(?:\.\d+)?)px/.exec(c.font)[1]);
  assert.ok(size(line) >= 16, 'message must be at least 16 px');
  assert.ok(heading.args[2] + size(heading) / 2 <= line.args[2] - size(line) / 2,
    'message must not overlap title');
  assert.ok(line.args[2] + size(line) / 2 <= firstRow.args[2] - size(firstRow) / 2,
    'message must not overlap first row');
}
try {
  boardFixture(14, 380);
  const fifteenth = boardDraw();
  boardCase('15th place keeps the real row number, tag and score', () => {
    const numbers = boardNumbers(fifteenth, 340);
    assert.deepStrictEqual(numbers.map(c => c.args[0]), ['1.', '2.', '3.', '4.', '5.', '6.', '15.']);
    const y = numbers[6].args[2];
    assert.ok(fifteenth.some(c => c.args[0] === player.name && c.args[1] === 394 && c.args[2] === y));
    assert.ok(fifteenth.some(c => c.args[0] === String(player.score) && c.args[1] === 940 && c.args[2] === y));
  });
  boardCase('15th place shows the points needed to pass 14th', () => {
    boardLine(fifteenth, '381 POINTS TO PASS #14', 'YOU ARE #15 TODAY');
  });
  boardFixture(14, 0);
  boardCase('a tie needs one point to pass 14th', () => {
    boardLine(boardDraw(), '1 POINT TO PASS #14', 'YOU ARE #15 TODAY');
  });
  for (let place = 1; place <= 7; place++) {
    boardFixture(place - 1, 380);
    boardCase('place ' + place + ' has the right rows and message', () => {
      const calls = boardDraw();
      assert.deepStrictEqual(boardNumbers(calls, 340).map(c => c.args[0]),
        Array.from({ length: place }, (_, i) => (i + 1) + '.'));
      boardLine(calls, place === 1 ? 'BEST OF THE DAY' : '381 POINTS TO PASS #' + (place - 1),
        'YOU ARE #' + place + ' TODAY');
    });
  }
  boardFixture(2, 380, false);
  boardCase('no place shows no points or best-of-day message', () => {
    const calls = boardDraw();
    assert.ok(calls.some(c => c.args[0] === "TODAY'S BEST"));
    assert.ok(!calls.some(c => c.args[0] === 'BEST OF THE DAY' || /POINTS? TO PASS #/.test(c.args[0])));
  });
} finally {
  boardStore.setItem(B.KEY, originalBoard);
}
assert.deepStrictEqual(boardFailures, [], 'board rendering regressions:\n' + boardFailures.join('\n'));

// 3. board -> attract by tap on the button, Space starts, Escape aborts, then a session that aims by
//    pointer-move and fires with Space, and the player walks away (no tag typed).
//    Arrow/WASD aiming is covered in keyboard.test.js.
tap(640, 640);
assert.strictEqual(G.mode, 'attract');
try {
  boardFixture(14, 380);
  const rows = B.top(boardStore, 5, { day: B.dayKey() });
  const expected = "TODAY'S TOP 5: " + rows.map((e, i) => (i + 1) + ' ' + e.name + ' ' + e.score).join('     ');
  assert.ok(boardDraw().some(c => c.args[0] === expected && c.args[2] >= 600 && c.args[2] < 720),
    'title-screen board keeps the top five on one line');
} finally {
  boardStore.setItem(B.KEY, originalBoard);
}
frames(0.6);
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
let lastMove = now;
frames(120, () => {
  if (G.mode !== 'play') return false;
  if (G.game.t > 5 && G.game.shots === 0) tap(0, 0);
  if (now - lastMove >= 10000) { listeners.canvas.pointermove(ev(700, 400)); lastMove = now; }
});
assert.strictEqual(G.mode, 'name');
assert.ok(G.game.shots > 0, 'the zero-hit session must have a counted shot');
assert.strictEqual(G.result.hits, 0);
recorded = []; frames(1 / 60); const zeroHitHeader = recorded; recorded = null;
const zeroHitLabel = zeroHitHeader.find(c => c.kind === 'fillText' && c.args[0] === 'AVG HIT ERROR');
assert.ok(zeroHitLabel);
assert.ok(zeroHitHeader.some(c => c.kind === 'fillText' && c.args[1] === zeroHitLabel.args[1] &&
  c.args[2] === 136 && c.args[0] === '-'), 'zero hits must show a dash without a unit');
frames(0.1);
function displayedTag() {
  recorded = []; frames(1 / 60); const calls = recorded; recorded = null;
  return calls.filter(c => c.kind === 'fillText' && c.args[2] === 355 && c.args[1] >= 500 && c.args[1] <= 780)
    .map(c => c.args[0]).join('');
}
// Test the enlarged corners and the gaps for every letter at a 600px-wide viewport.
window.innerWidth = 600; window.innerHeight = 400; listeners.window.resize();
const scale = 600 / 1280, offsetY = (400 - 720 * scale) / 2;
function smallTap(x, y) { tap(x * scale, offsetY + y * scale); }
const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
for (let i = 0; i < letters.length; i++) {
  const x = 222 + (i % 13) * 64.5, y = 410 + Math.floor(i / 13) * 70;
  for (const [dx, dy] of [[1, 1], [61, 67]]) {
    smallTap(x + dx, y + dy);
    assert.strictEqual(displayedTag(), letters[i], 'wrong key at ' + letters[i] + ' corner');
    key('Backspace');
  }
  smallTap(x + 63, y + 34);
  assert.strictEqual(displayedTag(), '', 'horizontal gap after ' + letters[i] + ' must not select a key');
  smallTap(x + 31, y + 69);
  assert.strictEqual(displayedTag(), '', 'vertical gap after ' + letters[i] + ' must not select a key');
}
window.innerWidth = 1280; window.innerHeight = 720; listeners.window.resize();
tap(222 + 2 * 64.5 + 61, 410 + 67); tap(222 + 20, 560 + 30); tap(222 + 61, 410 + 67); tap(940, 590);   // C, DELETE, A, SAVE
assert.strictEqual(G.mode, 'board');
assert.ok(B.load(window.localStorage).some(e => e.name === 'A'), 'on-screen keys must type the tag');
console.log('ok  on-screen keyboard types, deletes and saves');
frames(20);

// 5. an untouched session times out without being saved or asking for a name
const before = B.load(window.localStorage).length;
tap(640, 360); frames(120, () => G.mode === 'play');
assert.strictEqual(G.mode, 'attract'); assert.strictEqual(B.load(window.localStorage).length, before);
console.log('ok  abandoned session goes straight back to attract, nothing saved');

// 6. booth endurance: 40 sessions back to back, state must not grow
for (let i = 0; i < 40; i++) { playSession({ depth: 0.5, sigma: 40, seed: 10 + i }, 'P' + i); tap(640, 640); frames(0.6); }
const c = G.counts;
assert.ok(c.fx <= 24 && c.parts <= 300, JSON.stringify(c));
assert.strictEqual(B.load(window.localStorage).length, before + 40);
console.log('ok  40 sessions in a row (' + Math.round(now / 60000) + ' simulated minutes): effects ' + c.fx + ', particles ' + c.parts + ', runs ' + c.runs);

// Results header reserves separate boxes even for the longest score and stats.
function resultHeader() {
  recorded = []; frames(1 / 60); const calls = recorded; recorded = null;
  return calls.filter(c => c.kind === 'fillText').slice(0, 13);
}
function checkResultHeader(calls, score) {
  assert.deepStrictEqual(calls.map(c => c.args[0]), ['SCORE', String(score), 'ON CLOUD NINE',
    'READS', '30 / 30', 'AVG HIT ERROR', '70 px', 'NERVE', '100%', 'BEST STREAK', '30',
    resultLegend, errorLegend]);
  const boxes = calls.map(c => {
    const [label, x, y, width] = c.args;
    assert.ok(Number.isFinite(width) && width > 0, label + ' needs a maxWidth for its reserved box');
    assert.ok(['left', 'center', 'right'].includes(c.textAlign), label + ' needs a known alignment');
    const left = x - (c.textAlign === 'center' ? width / 2 : c.textAlign === 'right' ? width : 0);
    const right = left + width;
    assert.ok(left >= 0 && right <= 870, label + ' box must stay on screen and outside the replay panel');
    return { label, y, left, right };
  });
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    if (Math.abs(a.y - b.y) <= 20) {
      assert.ok(a.right + 16 <= b.left || b.right + 16 <= a.left,
        a.label + ' and ' + b.label + ' need at least 16 px between their boxes');
    }
  }
  assert.match(calls[1].font, /\b84px\b/);
  assert.ok(calls[1].args[3] >= 250, 'the score needs at least 250 px at 84 px');
}
function headerLayout(calls) { return calls.map(c => ({ args: c.args, textAlign: c.textAlign, font: c.font })); }
for (const score of [18000, 999999]) {
  tap(640, 360); assert.strictEqual(G.mode, 'play');
  if (score === 999999) {
    G.game.score = score;
    recorded = []; frames(1 / 60); const calls = recorded; recorded = null;
    const hud = calls.find(c => c.kind === 'fillText' && c.args[0] === String(score));
    assert.ok(hud && hud.textAlign === 'right' && hud.args[1] <= 1256 && hud.args[2] < 70,
      'the six-digit play HUD score must stay right-aligned in the HUD');
  }
  frames(10, () => G.game.t < G.game.run.targets[0].spawnT + 0.5);
  tap(640, 360); assert.ok(G.game.shots > 0);
  const realSummary = S.summary;
  S.summary = g => ({ ...realSummary(g), score, rank: 'ON CLOUD NINE', hits: 30, total: 30,
    avgErr: 70, nerve: 1, bestStreak: 30 });
  try {
    let lastInput = now;
    frames(120, () => {
      if (G.mode !== 'play') return false;
      if (now - lastInput >= 10000) { listeners.canvas.pointermove(ev(640, 360)); lastInput = now; }
    });
  } finally { S.summary = realSummary; }
  assert.strictEqual(G.mode, 'name');
  const counting = resultHeader();
  assert.ok(Number(counting[1].args[0]) < score, 'the score must count up on the name screen');
  frames(1.3);
  const initial = resultHeader(); checkResultHeader(initial, score);
  try {
    for (const [width, height] of [[360, 640], [600, 400]]) {
      window.innerWidth = width; window.innerHeight = height; listeners.window.resize();
      const resized = resultHeader(); checkResultHeader(resized, score);
      assert.deepStrictEqual(headerLayout(resized), headerLayout(initial), 'resizing must preserve logical header coordinates');
    }
  } finally {
    window.innerWidth = 1280; window.innerHeight = 720; listeners.window.resize();
  }
  key('Enter'); assert.strictEqual(G.mode, 'board');
  const board = resultHeader(); checkResultHeader(board, score);
  assert.deepStrictEqual(headerLayout(board), headerLayout(initial), 'the board must use the same header layout');
  key('Escape'); assert.strictEqual(G.mode, 'attract');
}
console.log('ok  results header boxes stay separated at every viewport and the play HUD stays right-aligned');

// Rejected inputs must not consume a scout or start an unintended next session.
let inputFailures = 0;
function inputTest(name, test) {
  try { test(); console.log('ok  ' + name); }
  catch (e) { inputFailures++; console.error('not ok  ' + name + ': ' + e.message); }
  finally { key('Escape'); window.innerWidth = 1280; window.innerHeight = 720; listeners.window.resize(); }
}
function activeScout() {
  tap(640, 360); assert.strictEqual(G.mode, 'play');
  frames(10, () => G.game.t < G.game.run.targets[0].spawnT + 0.5);
  assert.ok(S.activeTargets(G.game).length);
}
function inputBoard() {
  activeScout(); tap(0, 0); assert.strictEqual(G.game.shots, 1);
  let lastMove = now;
  frames(120, () => {
    if (G.mode !== 'play') return false;
    if (now - lastMove >= 10000) { listeners.canvas.pointermove(ev(640, 360)); lastMove = now; }
  });
  assert.strictEqual(G.mode, 'name'); frames(0.1); tap(940, 590);
  assert.strictEqual(G.mode, 'board'); frames(1.3);
}
for (const [label, extra] of [['second pointer', { isPrimary: false }], ['right click', { button: 2 }]]) {
  inputTest(label + ' does not shoot', () => {
    activeScout();
    listeners.canvas.pointerdown({ ...ev(640, 360), ...extra });
    assert.strictEqual(G.game.shots, 0);
    listeners.canvas.pointerdown({ ...ev(640, 360), isPrimary: true, button: 0 });
    assert.strictEqual(G.game.shots, 1);
  });
}
for (const [label, y] of [['upper', 20], ['lower', 740]]) {
  inputTest(label + ' letterbox is not a shot, but the field edge is', () => {
    window.innerWidth = 1024; window.innerHeight = 768; listeners.window.resize();
    tap(512, y); assert.strictEqual(G.mode, 'play', 'a title tap in a bar starts play');
    frames(10, () => G.game.t < G.game.run.targets[0].spawnT + 0.5);
    tap(512, y); assert.strictEqual(G.game.shots, 0);
    tap(0, 96); assert.strictEqual(G.game.shots, 1, 'logical (0, 0) counts');
  });
}
inputTest('secondary pointer movement does not move the aim', () => {
  activeScout(); listeners.canvas.pointermove(ev(200, 200));
  listeners.canvas.pointermove({ ...ev(800, 500), isPrimary: false });
  const shoot = S.shoot; let position;
  S.shoot = function (g, x, y) { position = [x, y]; return shoot(g, x, y); };
  try { key(' '); } finally { S.shoot = shoot; }
  assert.deepStrictEqual(position, [200, 200]);
});
inputTest('double tap on NEXT PLAYER stays on title, then a later tap starts', () => {
  inputBoard(); tap(640, 640); assert.strictEqual(G.mode, 'attract');
  frames(0.15); tap(640, 640); assert.strictEqual(G.mode, 'attract');
  frames(0.45); tap(640, 640); assert.strictEqual(G.mode, 'play');
});
inputTest('Escape from the board allows an immediate title tap', () => {
  inputBoard(); key('Escape'); tap(640, 360); assert.strictEqual(G.mode, 'play');
});
inputTest('board timeout allows an immediate title tap', () => {
  inputBoard(); frames(18); assert.strictEqual(G.mode, 'attract');
  tap(640, 360); assert.strictEqual(G.mode, 'play');
});
assert.strictEqual(inputFailures, 0, 'pointer input regressions');
console.log('smoke passed');
