// Booth-hardware checks that can run without a browser: node test/devices.test.js
// 1. colour vision: the colours game.js really draws, simulated for protanopia, deuteranopia and
//    tritanopia (Machado 2009, severity 1.0), must keep every element apart from what is behind it
//    (CIEDE2000 >= 10 and WCAG contrast >= 3 for at least one of the element's own colours).
// 2. touch: on-screen buttons are at least 44 CSS px at 1280x720 and 1024x768; the game listens to
//    pointer events only, so a tap (which also produces touch, mouse and click events) acts once.
// 3. second monitor: a score saved by the game reaches leaderboard.html through the storage event,
//    without a reload and without waiting for the 3 s safety poll.
// The same things were also run in a real headless browser by tools/device-check.js (see docs/device-check).
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

/* ---------- colour maths ---------- */
const MACHADO = {
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
  tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]]
};
const VISIONS = ['normal', 'protanopia', 'deuteranopia', 'tritanopia'];
const lin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
const gam = v => { v = Math.min(1, Math.max(0, v)); return 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055); };
function simulate(rgb, vision) {
  if (vision === 'normal') return rgb;
  const l = rgb.map(lin), m = MACHADO[vision];
  return m.map(row => gam(row[0] * l[0] + row[1] * l[1] + row[2] * l[2]));
}
function contrast(a, b) {
  const lum = c => { const l = c.map(lin); return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2]; };
  const x = lum(a), y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
function lab(rgb) {
  const [r, g, b] = rgb.map(lin);
  const X = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const Y = 0.2126729 * r + 0.7151522 * g + 0.0721750 * b;
  const Z = (0.0193339 * r + 0.1191920 * g + 0.9503041 * b) / 1.08883;
  const f = t => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
}
function de2000(c1, c2) {
  const [L1, a1, b1] = lab(c1), [L2, a2, b2] = lab(c2), rad = Math.PI / 180;
  const C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2), Cm = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Math.pow(Cm, 7) / (Math.pow(Cm, 7) + Math.pow(25, 7))));
  const a1p = (1 + G) * a1, a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1), C2p = Math.hypot(a2p, b2);
  const h = (b, a) => { if (b === 0 && a === 0) return 0; const d = Math.atan2(b, a) / rad; return d < 0 ? d + 360 : d; };
  const h1p = h(b1, a1p), h2p = h(b2, a2p);
  const dL = L2 - L1, dC = C2p - C1p;
  let dh = 0;
  if (C1p * C2p !== 0) { dh = h2p - h1p; if (dh > 180) dh -= 360; else if (dh < -180) dh += 360; }
  const dH = 2 * Math.sqrt(C1p * C2p) * Math.sin(dh * rad / 2);
  const Lm = (L1 + L2) / 2, Cmp = (C1p + C2p) / 2;
  let hm = h1p + h2p;
  if (C1p * C2p !== 0) { if (Math.abs(h1p - h2p) > 180) hm = (h1p + h2p < 360 ? hm + 360 : hm - 360); hm /= 2; }
  const T = 1 - 0.17 * Math.cos((hm - 30) * rad) + 0.24 * Math.cos(2 * hm * rad) + 0.32 * Math.cos((3 * hm + 6) * rad) - 0.20 * Math.cos((4 * hm - 63) * rad);
  const dTheta = 30 * Math.exp(-Math.pow((hm - 275) / 25, 2));
  const RC = 2 * Math.sqrt(Math.pow(Cmp, 7) / (Math.pow(Cmp, 7) + Math.pow(25, 7)));
  const SL = 1 + 0.015 * Math.pow(Lm - 50, 2) / Math.sqrt(20 + Math.pow(Lm - 50, 2));
  const SC = 1 + 0.045 * Cmp, SH = 1 + 0.015 * Cmp * T, RT = -Math.sin(2 * dTheta * rad) * RC;
  return Math.sqrt(Math.pow(dL / SL, 2) + Math.pow(dC / SC, 2) + Math.pow(dH / SH, 2) + RT * (dC / SC) * (dH / SH));
}
function rgbOf(css) {
  let m = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(css);
  if (m) return m.slice(1).map(v => parseInt(v, 16));
  m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(css);
  assert.ok(m, 'cannot parse colour ' + css);
  return m.slice(1, 4).map(Number);
}
const over = (fg, a, bg) => fg.map((v, i) => v * a + bg[i] * (1 - a));
// worst case over visions: does some part reach dE >= 10 and contrast >= 3 against bg?
function separated(parts, bg) {
  const fails = [];
  for (const v of VISIONS) {
    const b = simulate(bg, v);
    const ok = parts.some(p => { const f = simulate(p, v); return de2000(f, b) >= 10 && contrast(f, b) >= 3; });
    if (!ok) fails.push(v);
  }
  return fails;
}

// self-check of the maths against published values
assert.ok(Math.abs(de2000([255, 0, 0], [0, 0, 255]) - 52.88) < 0.1, 'CIEDE2000 red/blue');
assert.ok(Math.abs(contrast([255, 255, 255], [0, 0, 0]) - 21) < 1e-9);
const redP = simulate([255, 0, 0], 'protanopia');
assert.ok(redP[0] < 120 && redP[1] < 120, 'protanopia darkens red');
console.log('ok  colour maths: CIEDE2000 red/blue ' + de2000([255, 0, 0], [0, 0, 255]).toFixed(2) + ', Machado matrices loaded');

/* ---------- fake browser around the real game.js ---------- */
const listeners = { canvas: {}, window: {} };
let raf = null, now = 0, recorded = null, path_ = [];
const gradients = [];
const ctx = new Proxy({ globalAlpha: 1 }, {
  get(t, k) {
    if (k in t) return t[k];
    if (k === 'createLinearGradient') return (...args) => { const g = { args, stops: [], addColorStop(o, c) { this.stops.push([o, c]); } }; gradients.push(g); return g; };
    if (k === 'measureText') return s => ({ width: String(s).length * 10 });
    if (k === 'beginPath') return () => { path_ = []; if (recorded) recorded.push({ kind: k }); };
    if (['moveTo', 'lineTo', 'arc', 'closePath', 'translate', 'rotate'].includes(k)) return (...args) => { path_.push({ kind: k, args }); if (recorded) recorded.push({ kind: k, args }); };
    if (k === 'stroke') return () => { if (recorded) recorded.push({ kind: k, color: t.strokeStyle, lineWidth: t.lineWidth, path: path_.slice() }); };
    if (k === 'fill') return () => { if (recorded) recorded.push({ kind: k, color: t.fillStyle, path: path_.slice() }); };
    if (k === 'fillText' || k === 'strokeText') return (...args) => { if (recorded) recorded.push({ kind: k, args, color: k === 'fillText' ? t.fillStyle : t.strokeStyle, lineWidth: t.lineWidth }); };
    if (k === 'save' || k === 'restore') return () => { if (recorded) recorded.push({ kind: k }); };
    return () => {};
  },
  set(t, k, v) { t[k] = v; return true; }
});
const canvas = { width: 0, height: 0, style: {}, getContext: () => ctx,
  getBoundingClientRect: () => ({ left: 0, top: 0, width: window.innerWidth, height: window.innerHeight }),
  addEventListener: (n, f) => { listeners.canvas[n] = f; } };
const mem = {};
const storage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
global.window = {
  innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1, location: { search: '?seed=12345&mute=1' },
  performance: { now: () => now }, localStorage: storage,
  addEventListener: (n, f) => { listeners.window[n] = f; },
  requestAnimationFrame: f => { raf = f; }
};
global.document = { getElementById: () => canvas };
global.URLSearchParams = URLSearchParams;
window.CloudSim = require('../src/sim.js');
window.CloudBoard = require('../src/board.js');
require(path.join('..', 'src', 'game.js'));
const G = window.CloudGame, S = window.CloudSim, B = window.CloudBoard;
function frames(seconds, each) { const n = Math.ceil(seconds * 60); for (let i = 0; i < n; i++) { now += 1000 / 60; raf(now); if (each && each() === false) return; } }
function frame() { recorded = []; frames(1 / 60); const c = recorded; recorded = null; return c; }
const touch = (x, y) => listeners.canvas.pointerdown({ clientX: x, clientY: y, pointerType: 'touch', preventDefault() {} });
// the n draw calls before calls[i], skipping save/restore
const before = (calls, i, n) => calls.slice(0, i).filter(c => c.kind !== 'save' && c.kind !== 'restore').slice(-n);
const move = (x, y) => listeners.canvas.pointermove({ clientX: x, clientY: y, preventDefault() {} });

/* ---------- portrait phone hint ---------- */
const gameHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
assert.match(gameHtml, /<div id="turn-hint" hidden[^>]*>[\s\S]*TURN YOUR PHONE SIDEWAYS[\s\S]*<\/div>/);
assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '../leaderboard.html'), 'utf8'), /TURN YOUR PHONE SIDEWAYS|turn-hint/);
const hintStyle = /#turn-hint\s*\{([^}]*)\}/.exec(gameHtml);
assert.ok(hintStyle, 'phone hint styles missing');
assert.match(hintStyle[1], /pointer-events:\s*none/);
assert.match(hintStyle[1], /font:\s*(?:\d+\s+)?22px\b/);
const hintColor = /color:\s*(#[\da-f]{6})/i.exec(hintStyle[1]);
const pageColor = /html, body\s*\{[^}]*background:\s*(#[\da-f]{6})/i.exec(gameHtml);
assert.ok(hintColor && pageColor && contrast(rgbOf(hintColor[1]), rgbOf(pageColor[1])) >= 4.5, 'hint text needs contrast >= 4.5');
const hintScript = /<script id="turn-hint-script">\s*([\s\S]*?)<\/script>/.exec(gameHtml);
assert.ok(hintScript, 'phone hint script missing');
const hint = { hidden: true }, iconCalls = [];
const icon = { getContext: () => new Proxy({}, { get: (t, k) => (...args) => { iconCalls.push({ kind: k, args }); } }) };
let hintFrame;
const hintEvents = {};
const hintWindow = {
  get innerWidth() { return window.innerWidth; }, get innerHeight() { return window.innerHeight; }, CloudGame: G,
  requestAnimationFrame: f => { hintFrame = f; }, addEventListener: (n, f) => { hintEvents[n] = f; }
};
vm.runInNewContext(hintScript[1], { window: hintWindow, document: { getElementById: id => id === 'turn-hint' ? hint : icon } });
assert.ok(iconCalls.some(c => c.kind === 'strokeRect'), 'draw a phone icon on canvas');
function hintViewport(w, h) {
  window.innerWidth = w; window.innerHeight = h; listeners.window.resize(); hintEvents.resize();
}
hintViewport(390, 844);
assert.strictEqual(hint.hidden, false, 'portrait phone title shows the hint');
hintViewport(844, 390);
assert.strictEqual(hint.hidden, true, 'rotation hides the hint without a reload');
hintViewport(1280, 720);
assert.strictEqual(hint.hidden, true, 'desktop does not show the hint');
hintViewport(700, 900);
assert.strictEqual(hint.hidden, true, '700px-wide portrait does not show the hint');
hintViewport(390, 390);
assert.strictEqual(hint.hidden, true, 'square viewport does not show the hint');
hintViewport(390, 844);
touch(195, 100);
assert.strictEqual(G.mode, 'play', 'a tap in the upper bar still starts a session');
hintFrame();
assert.strictEqual(hint.hidden, true, 'hint is hidden during play');
listeners.window.keydown({ key: 'Escape', preventDefault() {} });
hintFrame();
assert.strictEqual(hint.hidden, false, 'hint returns on the title screen');
hintViewport(1280, 720);
console.log('ok  portrait phone hint: title only, responsive, high contrast, and touch passes through');

/* ---------- 1. colour vision ---------- */
touch(640, 360);
assert.strictEqual(G.mode, 'play');
// the sky gradient as game.js draws it
frame();
const skyGrad = gradients.find(g => g.stops.length === 3 && g.args[1] === 0 && g.args[3] === S.H);
assert.ok(skyGrad, 'sky gradient not found');
const stops = skyGrad.stops.map(([o, c]) => [o, rgbOf(c)]);
function skyAt(y) {
  const u = y / S.H;
  for (let i = 1; i < stops.length; i++) if (u <= stops[i][0]) {
    const k = (u - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]);
    return stops[i - 1][1].map((v, j) => v + (stops[i][1][j] - v) * k);
  }
  return stops[stops.length - 1][1];
}
const band = [];   // every sky colour a scout can be seen on: plain gradient and under a 10 % decoration cloud
for (let y = S.TOP; y <= S.BOT; y += 4) { band.push(['y=' + y, skyAt(y)]); band.push(['y=' + y + ' under decoration cloud', over([255, 255, 255], 0.10, skyAt(y))]); }

// the scout as drawn: find the arrow path (tip at +22 px) and the layers drawn on it
const tg0 = G.game.run.targets[0];
frames(10, () => G.game.t < tg0.spawnT + 0.4);
let calls = frame();
const arrow = calls.filter(c => (c.kind === 'stroke' || c.kind === 'fill') && c.path.some(p => p.kind === 'moveTo' && p.args[0] === 22 && p.args[1] === 0));
assert.ok(arrow.length >= 3, 'scout must be drawn as fill plus outline layers, got ' + arrow.map(c => c.kind).join(','));
const fillIdx = arrow.findIndex(c => c.kind === 'fill');
const scoutFill = rgbOf(arrow[fillIdx].color);
const outline = arrow.slice(fillIdx + 1).find(c => c.kind === 'stroke');
const halo = arrow.slice(0, fillIdx).find(c => c.kind === 'stroke' && c.lineWidth > outline.lineWidth + 2);
assert.ok(outline, 'scout needs a dark outline drawn over its fill');
assert.ok(halo, 'scout needs a wider light halo drawn under its fill and outline');
assert.ok(contrast(rgbOf(halo.color), rgbOf(outline.color)) >= 7, 'halo must contrast with the outline');
const scoutParts = [scoutFill, rgbOf(outline.color), rgbOf(halo.color)];
const scoutFails = band.map(([name, bg]) => [name, separated(scoutParts, bg)]).filter(x => x[1].length);
assert.deepStrictEqual(scoutFails, [], 'scout not separable from sky: ' + JSON.stringify(scoutFails.slice(0, 3)));
// teeth: without the halo, the mid-blue part of the sky fails (this was the state before the fix)
const noHalo = band.filter(([, bg]) => separated([scoutFill, rgbOf(outline.color)], bg).length);
assert.ok(noHalo.length > 10, 'the check must catch a scout without halo');
console.log('ok  scout (fill + outline + halo) separable from every sky colour of the flight band in all 4 visions; ' +
  'without the halo ' + noHalo.length + '/' + band.length + ' sky samples fail');

// crosshair over the cloud: the navy core carries the edge; cloud colours come from drawCloud
const cloudGrad = gradients.find(g => g.stops.length === 2 && g.stops[0][1] === '#ffffff');
assert.ok(cloudGrad, 'cloud gradient not found');
const cloudBgs = cloudGrad.stops.map(s => rgbOf(s[1]));
cloudBgs.push(...cloudBgs.map(c => over([150, 185, 230], 0.16, c)));        // inner puffs
const crossCore = calls.filter(c => c.kind === 'stroke' && c.lineWidth === 3).map(c => rgbOf(c.color));
assert.ok(crossCore.length, 'crosshair core stroke not found');
for (const bg of cloudBgs) assert.deepStrictEqual(separated([crossCore[crossCore.length - 1], [255, 255, 255]], bg), [], 'crosshair vs cloud');
for (const [name, bg] of band) assert.deepStrictEqual(separated([crossCore[crossCore.length - 1], [255, 255, 255]], bg), [], 'crosshair vs sky ' + name);
console.log('ok  crosshair separable from cloud and sky in all 4 visions');

// a deliberate miss: marker strokes, the MISS label, and the scout it belongs to
frames(10, () => G.game.t < tg0.tEnter - 0.5);
const p0 = S.posAt(tg0, G.game.t);
touch(p0.x, p0.y + 130);
assert.strictEqual(G.game.res[tg0.id].type, 'miss');
calls = frame();
const label = calls.findIndex(c => c.kind === 'fillText' && c.args[0] === 'MISS');
assert.ok(label > 0, 'MISS label missing');
const [haloT, outT] = before(calls, label, 2);
assert.ok(haloT.kind === 'strokeText' && outT.kind === 'strokeText' && haloT.lineWidth > outT.lineWidth, 'MISS needs outline and a wider halo');
const labelParts = [rgbOf(calls[label].color), rgbOf(outT.color), rgbOf(haloT.color)];
assert.ok(contrast(labelParts[0], labelParts[1]) >= 3, 'MISS letters must contrast with their own outline');
for (const [name, bg] of band) assert.deepStrictEqual(separated(labelParts, bg), [], 'MISS label vs sky ' + name);
// marker = only strokes (hollow X, ring, dashed line); scout = filled arrow. Same colours, different shape.
const firstMarker = calls.findIndex(c => c.kind === 'stroke' && c.path.some(p => p.kind === 'arc' && p.args[0] === p0.x && p.args[1] === p0.y + 130));
assert.ok(firstMarker > 0 && firstMarker < label, 'marker ring at the shot point not found');
const missStrokes = calls.slice(firstMarker, label).filter(c => c.kind === 'stroke');
assert.strictEqual(missStrokes.length, 9, 'marker = ring, dashed line and X, each in three layers');
const missFills = calls.slice(firstMarker, label).filter(c => c.kind === 'fill');   // (the scout's trail dots come earlier)
assert.strictEqual(missFills.length, 0, 'the miss marker must stay hollow so it never looks like a (filled) scout');
const missParts = [...new Set(missStrokes.map(c => c.color))].map(rgbOf);
assert.strictEqual(missParts.length, 3, 'marker = orange core, navy edge, white halo');
for (const [name, bg] of band) assert.deepStrictEqual(separated(missParts, bg), [], 'miss marker vs sky ' + name);
console.log('ok  miss marker + MISS label separable from the sky in all 4 visions; marker is hollow, the scout is filled');

// nerve ring and multiplier while a scout is hidden: over cloud and sky
frames(30, () => { move(680, 470); return !S.activeTargets(G.game).some(t => S.isHidden(t, G.game.t)); });
calls = frame();
const mult = calls.findIndex(c => c.kind === 'fillText' && /^x\d\.\d$/.test(c.args[0]));
assert.ok(mult > 1, 'nerve multiplier not drawn');
const [multHalo, multOut] = before(calls, mult, 2);
const multParts = [calls[mult], multOut, multHalo].map(c => rgbOf(c.color));
assert.ok(multOut.kind === 'strokeText' && multHalo.kind === 'strokeText' && multHalo.lineWidth > multOut.lineWidth, 'multiplier needs outline and halo');
for (const [name, bg] of band.concat(cloudBgs.map((c, i) => ['cloud ' + i, c]))) {
  assert.deepStrictEqual(separated(multParts, bg), [], 'nerve multiplier vs ' + name);
}
const ring = calls.filter(c => c.kind === 'stroke' && c.path.some(p => p.kind === 'arc' && p.args[2] === 34));
assert.ok(ring.length >= 3 && ring[0].lineWidth > ring[1].lineWidth && ring[1].lineWidth > ring[2].lineWidth, 'nerve ring needs halo, edge, core');
for (const [name, bg] of band.concat(cloudBgs.map((c, i) => ['cloud ' + i, c]))) {
  assert.deepStrictEqual(separated(ring.map(c => rgbOf(c.color)), bg), [], 'nerve ring vs ' + name);
}
console.log('ok  nerve ring + multiplier separable from cloud and sky in all 4 visions');

// leaderboard.html: the highlighted new-score row
const lbHtml = fs.readFileSync(path.join(__dirname, '../leaderboard.html'), 'utf8');
const css = sel => { const m = new RegExp(sel.replace('.', '\\.') + '\\s*\\{([^}]*)\\}').exec(lbHtml); assert.ok(m, sel); return m[1]; };
const pageGrad = /linear-gradient\((#[\da-f]{6}),\s*(#[\da-f]{6})\)/i.exec(css('html')).slice(1).map(rgbOf);
const rowBg = /background:\s*(rgba\([^)]*\))/.exec(css('li.new'))[1];
const rowA = Number(/,\s*([\d.]+)\)$/.exec(rowBg)[1]);
const gold = rgbOf(/color:\s*(#[\da-f]{6})/i.exec(css('.score'))[1]), pale = rgbOf(/color:\s*(#[\da-f]{6})/i.exec(css('.pos'))[1]);
for (const page of pageGrad) {
  const bg = over(rgbOf(rowBg), rowA, page);
  assert.deepStrictEqual(separated([gold], bg), [], 'leaderboard new row: score');
  assert.deepStrictEqual(separated([pale], bg), [], 'leaderboard new row: position/rank');
  for (const row of [page, over([255, 255, 255], 0.08, page)]) {          // plain and striped (odd) rows
    assert.deepStrictEqual(separated([gold], row), [], 'leaderboard row: score');
    assert.deepStrictEqual(separated([pale], row), [], 'leaderboard row: position/rank');
  }
}
assert.ok(separated([pale], over([25, 160, 255], 0.6, pageGrad[1])).length, 'teeth: the old light-blue row fill fails');
assert.ok(separated([pale], over([255, 255, 255], 0.08, rgbOf('#1766c4'))).length, 'teeth: the old page bottom fails on striped rows');
console.log('ok  leaderboard text separable on plain and new-score rows in all 4 visions (old light-blue row fill and old page bottom would fail)');

/* ---------- 2. touch ---------- */
assert.deepStrictEqual(Object.keys(listeners.canvas).sort(), ['contextmenu', 'pointerdown', 'pointermove'],
  'the canvas must listen to pointer events only, so one tap is one action');
assert.ok(!('click' in listeners.window) && !('touchstart' in listeners.window) && !('mousedown' in listeners.window));
listeners.window.keydown({ key: 'Escape', preventDefault() {} });
assert.strictEqual(G.mode, 'attract');
touch(640, 360);
assert.strictEqual(G.mode, 'play', 'one tap starts a session');
const g = G.game, bot = S.makeBot(g.run, { depth: 0.5, sigma: 20, seed: 3 });
let lastMove = now, shotsBefore;
frames(120, () => {
  if (G.mode !== 'play') return false;
  for (const s of bot.think(g)) { shotsBefore = g.shots; touch(s.x, s.y); assert.strictEqual(g.shots, shotsBefore + 1, 'one tap = one shot'); }
  if (now - lastMove > 10000) { move(640, 700); lastMove = now; }
});
assert.strictEqual(G.mode, 'name');
function cssSizes(viewW, viewH) {
  window.innerWidth = viewW; window.innerHeight = viewH; listeners.window.resize();
  frame();
  const v = G.view;
  return G.buttons.map(b => ({ w: b.w * v.scale / v.dpr, h: b.h * v.scale / v.dpr, b }));
}
const report = [];
for (const [vw, vh] of [[1280, 720], [1024, 768]]) {
  const sizes = cssSizes(vw, vh);
  assert.strictEqual(sizes.length, 28, '26 letters + DELETE + SAVE');
  for (const s of sizes) assert.ok(Math.min(s.w, s.h) >= 44, 'name-screen button ' + JSON.stringify(s.b) + ' is ' + s.w.toFixed(1) + 'x' + s.h.toFixed(1) + ' css px at ' + vw + 'x' + vh);
  report.push(vw + 'x' + vh + ' smallest ' + Math.min(...sizes.map(s => Math.min(s.w, s.h))).toFixed(1) + ' px');
}
window.innerWidth = 1024; window.innerHeight = 768; listeners.window.resize();
// type T, O, U by touch at 1024x768 and save (logical -> css: scale 0.8, offset y = (768 - 576) / 2)
const sc = 0.8, oy = (768 - 720 * sc) / 2, keyAt = i => [(222 + (i % 13) * 64.5 + 31) * sc, oy + (410 + Math.floor(i / 13) * 70 + 34) * sc];
for (const i of [19, 14, 20]) touch(...keyAt(i));
touch(948 * sc, oy + 591 * sc);
assert.strictEqual(G.mode, 'board');
const savedEntry = B.load(storage).slice(-1)[0];
assert.strictEqual(savedEntry.name, 'TOU', 'each tap types exactly one letter');
frames(1.3);
const boardSizes = G.buttons.map(b => Math.min(b.w, b.h) * G.view.scale / G.view.dpr);
assert.strictEqual(boardSizes.length, 1);
assert.ok(boardSizes[0] >= 44, 'NEXT PLAYER is ' + boardSizes[0] + ' css px');
report.push('NEXT PLAYER ' + boardSizes[0].toFixed(1) + ' px at 1024x768');
console.log('ok  touch: one tap = one shot / one letter; buttons >= 44 css px (' + report.join(', ') + ')');

/* ---------- 3. second monitor ---------- */
// leaderboard.html runs in its own window that shares this localStorage, like a second tab.
function element(tag) {
  return { tag, className: '', children: [], hidden: false, appendChild(c) { this.children.push(c); },
    set textContent(v) { this.text = v; this.children = []; }, get textContent() { return this.text || this.children.map(c => c.textContent).join(''); } };
}
const els = { list: element('ol'), best: element('span'), admin: element('span'), csv: element('button'), clear: element('button'), title: element('h2') };
const lbListeners = {};
let polls = 0;
const lbWindow = { CloudBoard: B, localStorage: storage, addEventListener: (n, f) => { lbListeners[n] = f; } };
const lbScript = lbHtml.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
vm.runInNewContext(lbScript, { window: lbWindow, document: { getElementById: id => els[id], createElement: element },
  location: { search: '' }, URLSearchParams, setInterval: () => { polls++; }, setTimeout: () => 1, clearTimeout: () => {} });
assert.ok(typeof lbListeners.storage === 'function', 'leaderboard must listen for the storage event');
const rowsText = () => els.list.children.map(li => li.textContent);
assert.ok(rowsText().some(t => t.indexOf('TOU') >= 0), 'leaderboard shows saved scores on load');
// next player: play and save a new score in the game window
touch(640, 641); frames(0.6); assert.strictEqual(G.mode, 'attract');
touch(640, 360);
const g2 = G.game, bot2 = S.makeBot(g2.run, { depth: 0.6, sigma: 15, seed: 8 });
lastMove = now;
frames(120, () => {
  if (G.mode !== 'play') return false;
  for (const s of bot2.think(g2)) touch(s.x, s.y);
  if (now - lastMove > 10000) { move(640, 700); lastMove = now; }
});
for (const i of [12, 14, 13]) touch(...keyAt(i));   // M O N
assert.ok(!rowsText().some(t => t.indexOf('MON') >= 0), 'not on the second screen before it is saved');
touch(948 * sc, oy + 591 * sc);
assert.strictEqual(G.mode, 'board');
// the browser fires 'storage' in every OTHER window of the origin after setItem; deliver it
lbListeners.storage({ key: B.KEY });
const monRow = els.list.children.find(li => li.textContent.indexOf('MON') >= 0);
assert.ok(monRow, 'second screen must show the new score after the storage event, without reload');
assert.ok(monRow.className.split(' ').includes('new'), 'the new score is highlighted');
assert.strictEqual(polls, 1, 'only the one safety poll was registered; it never ran');
console.log('ok  second monitor: score saved in the game appears on leaderboard.html via the storage event (no reload, no poll)');

// Run each highlight scenario in a fresh second-screen VM with its own clock and timers.
function leaderboard(search = '') {
  const nodes = { list: element('ol'), best: element('span'), admin: element('span'), csv: element('button'), clear: element('button') };
  const events = {}, timers = new Map();
  let time = Date.now(), nextTimer = 1, channel;
  class ClockDate extends Date { static now() { return time; } }
  class Channel { constructor() { channel = this; } }
  function schedule(fn, delay, repeat) {
    const id = nextTimer++;
    timers.set(id, { fn, at: time + delay, repeat });
    return id;
  }
  const win = { CloudBoard: B, localStorage: storage, BroadcastChannel: Channel, addEventListener: (n, f) => { events[n] = f; } };
  vm.runInNewContext(lbScript, { window: win, document: { getElementById: id => nodes[id], createElement: element },
    location: { search }, URLSearchParams, BroadcastChannel: Channel, Date: ClockDate,
    setInterval: (fn, delay) => schedule(fn, delay, delay), setTimeout: (fn, delay) => schedule(fn, delay, 0),
    clearInterval: id => timers.delete(id), clearTimeout: id => timers.delete(id), confirm: () => true });
  return {
    nodes,
    storage: () => events.storage({ key: B.KEY }),
    broadcast: () => channel.onmessage({}),
    advance(ms) {
      const end = time + ms;
      while (true) {
        let nextId, next;
        for (const [id, timer] of timers) if (timer.at <= end && (!next || timer.at < next.at)) { nextId = id; next = timer; }
        if (!next) break;
        time = next.at;
        if (next.repeat) next.at += next.repeat; else timers.delete(nextId);
        next.fn();
      }
      time = end;
    },
    row: name => nodes.list.children.find(li => li.children.some(c => c.className === 'name' && c.textContent === name))
  };
}
const hasClass = (row, cls) => !!row && row.className.split(' ').includes(cls);
const addScore = name => B.add(storage, { name, score: 1000000, rank: 'TEST' });
let highlightFailures = 0;
function highlightTest(name, test) {
  try { test(); console.log('ok  ' + name); }
  catch (e) { highlightFailures++; console.error('not ok  ' + name + ': ' + e.message); }
}
highlightTest('initial leaderboard has no highlighted rows', () => {
  const lb = leaderboard();
  assert.ok(lb.nodes.list.children.length > 0);
  assert.ok(lb.nodes.list.children.every(row => !hasClass(row, 'new') && !hasClass(row, 'pop')));
});
highlightTest('storage and broadcast both retain the new-score highlight', () => {
  const lb = leaderboard();
  addScore('DUAL'); lb.storage();
  assert.ok(hasClass(lb.row('DUAL'), 'new'), 'highlight after storage event');
  lb.broadcast();
  assert.ok(hasClass(lb.row('DUAL'), 'new'), 'highlight after broadcast event');
});
highlightTest('highlight survives repeated renders for 7 seconds and expires without a reload', () => {
  const lb = leaderboard();
  addScore('TIMER'); lb.storage();
  lb.advance(3000); lb.storage(); lb.advance(3000); lb.broadcast(); lb.advance(1000);
  assert.ok(hasClass(lb.row('TIMER'), 'new'), 'highlight after 7 seconds and repeated renders');
  lb.advance(2000);
  assert.ok(!hasClass(lb.row('TIMER'), 'new'), 'highlight expired by 9 seconds without another event');
});
highlightTest('only the first render animates a new score', () => {
  assert.match(css('li.pop'), /animation:\s*pop\b/);
  assert.doesNotMatch(css('li.new'), /animation\s*:/);
  const lb = leaderboard();
  addScore('POP'); lb.storage();
  assert.ok(hasClass(lb.row('POP'), 'pop'), 'first render animates');
  lb.broadcast();
  assert.ok(!hasClass(lb.row('POP'), 'pop'), 'second render does not animate');
  lb.advance(3000);
  assert.ok(!hasClass(lb.row('POP'), 'pop'), 'poll does not animate');
});
highlightTest('two scores expire independently, 3 seconds apart', () => {
  const lb = leaderboard();
  addScore('FIRST'); lb.storage(); lb.advance(3000);
  addScore('LATER'); lb.storage(); lb.advance(4999);
  assert.ok(hasClass(lb.row('FIRST'), 'new') && hasClass(lb.row('LATER'), 'new'), 'both highlighted before first expiry');
  lb.advance(1);
  assert.ok(!hasClass(lb.row('FIRST'), 'new') && hasClass(lb.row('LATER'), 'new'), 'first expires at 8 seconds');
  lb.advance(2999);
  assert.ok(hasClass(lb.row('LATER'), 'new'), 'second still highlighted before its expiry');
  lb.advance(1);
  assert.ok(!hasClass(lb.row('LATER'), 'new'), 'second expires at 11 seconds');
});
highlightTest('admin can clear scores while highlights are active', () => {
  const lb = leaderboard('?admin=1');
  addScore('CLEAR'); lb.storage();
  assert.strictEqual(lb.nodes.admin.hidden, false);
  lb.nodes.clear.onclick();
  assert.strictEqual(B.load(storage).length, 0);
  assert.ok(!lb.row('CLEAR'));
});
assert.strictEqual(highlightFailures, 0, 'leaderboard highlight scenarios failed');
