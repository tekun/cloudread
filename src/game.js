/* CLOUDREAD - screens, drawing, input, sound. All game rules live in sim.js. */
(function () {
  'use strict';
  var S = window.CloudSim, B = window.CloudBoard;
  var W = S.W, H = S.H, DT = S.DT;
  var FONT = '"Segoe UI", "Helvetica Neue", Arial, sans-serif';
  var PLAY_IDLE = 20, NAME_IDLE = 25, BOARD_IDLE = 18;  // seconds before an idle screen moves on

  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var params = new URLSearchParams(window.location.search || '');
  var store = (function () { try { return window.localStorage; } catch (e) { return null; } })() || memoryStore();
  var channel = null;
  try { if (window.BroadcastChannel) channel = new window.BroadcastChannel('cloudread'); } catch (e) { channel = null; }

  function memoryStore() {
    var m = {};
    return { getItem: function (k) { return k in m ? m[k] : null; }, setItem: function (k, v) { m[k] = String(v); },
             removeItem: function (k) { delete m[k]; } };
  }

  /* ---------- state ---------- */
  var mode = 'attract';                      // attract | play | name | board
  var game = null, bot = null;               // current session (and the demo player on the attract screen)
  var cross = { x: W / 2, y: H / 2 };
  var cloudNow = [410, 950];                 // drawn cloud edges, eased toward the level's edges
  var fx = [], parts = [];
  var buttons = [];                          // clickable areas of the current screen, rebuilt every frame
  var keys = {};
  var clock = 0, modeT = 0, acc = 0, lastTs = 0, lastInputTime = 0;
  var nameStartedAt = 0, attractReadyAt = 0;
  var lastDemoShot = null;
  var result = null, nameStr = '', saved = null, runCount = 0, banner = null, replayStart = 0;
  var edge = makeEdges();

  function seedForRun() {
    if (params.get('seed') === 'random') return (Date.now() ^ (runCount * 7919)) >>> 0;
    if (params.get('seed') && /^\d+$/.test(params.get('seed'))) return Number(params.get('seed')) >>> 0;
    return S.hashSeed('cloudread-' + B.dayKey());   // default: everybody plays the same sky today
  }

  /* ---------- sound (synthesised, no files) ---------- */
  var ac = null, muted = params.get('mute') === '1';
  function audio() {
    if (muted) return null;
    try {
      if (!ac) { var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; ac = new AC(); }
      if (ac.state === 'suspended') ac.resume();
    } catch (e) { return null; }
    return ac;
  }
  function tone(f0, f1, dur, type, vol) {
    var a = audio(); if (!a) return;
    try {
      var o = a.createOscillator(), g = a.createGain(), t = a.currentTime;
      o.type = type || 'sine';
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
      g.gain.setValueAtTime(vol || 0.12, t);
      g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      o.connect(g); g.connect(a.destination);
      o.start(t); o.stop(t + dur + 0.02);
    } catch (e) {}
  }
  var sfx = {
    hit: function (nerve, streak) { tone(520 + nerve * 160 + streak * 25, 1100 + nerve * 200, 0.16, 'triangle', 0.16); tone(180, 60, 0.12, 'sine', 0.2); },
    miss: function () { tone(190, 70, 0.28, 'sawtooth', 0.09); },
    open: function () { tone(330, 250, 0.12, 'square', 0.05); },
    dry: function () { tone(480, 320, 0.035, 'sine', 0.025); },
    escaped: function () { tone(260, 130, 0.22, 'sine', 0.08); },
    level: function () { tone(392, 392, 0.1, 'triangle', 0.1); setTimeout(function () { tone(587, 587, 0.16, 'triangle', 0.1); }, 110); },
    start: function () { tone(294, 880, 0.35, 'triangle', 0.13); },
    end: function () { tone(660, 660, 0.14, 'triangle', 0.12); setTimeout(function () { tone(880, 880, 0.3, 'triangle', 0.12); }, 150); },
    key: function () { tone(700, 600, 0.04, 'square', 0.04); }
  };

  /* ---------- mode changes ---------- */
  function setMode(m) {
    mode = m; modeT = 0; buttons = [];
    if (m === 'name') nameStartedAt = window.performance.now();
    if (canvas.style) canvas.style.cursor = m === 'play' ? 'none' : 'default';   // menus need a visible pointer
  }
  function startAttract(fromPress) {
    attractReadyAt = fromPress ? window.performance.now() + 500 : 0;
    var run = S.buildRun((Date.now() ^ 0x9e3779b9) >>> 0);
    game = S.createGame(run);
    bot = S.makeBot(run, { depth: 0.55, sigma: 26, seed: (Date.now() & 0xffff) + 1 });
    lastDemoShot = null;
    fx = []; parts = []; banner = null; result = null; saved = null; nameStr = '';
    setMode('attract');
  }
  function startPlay() {
    if (window.performance.now() < attractReadyAt) return;
    runCount++;
    game = S.createGame(S.buildRun(seedForRun()));
    bot = null; fx = []; parts = []; acc = 0;
    banner = { level: 0, t: 0 };
    lastInputTime = window.performance.now();
    setMode('play');
    sfx.start();
  }
  function endPlay() {
    result = S.summary(game);
    if (game.shots === 0) { startAttract(); return; }   // nobody was playing: do not ask for a name
    nameStr = ''; saved = null; replayStart = clock;
    setMode('name');
    sfx.end();
  }
  function submitName() {
    if (saved) return;
    saved = B.add(store, { name: nameStr, score: result.score, rank: result.rank, hits: result.hits, total: result.total });
    try { if (channel) channel.postMessage({ type: 'score', id: saved.id }); } catch (e) {}
    setMode('board');
  }

  /* ---------- input ---------- */
  var view = { scale: 1, ox: 0, oy: 0 };
  function resize() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var cw = Math.max(320, window.innerWidth || W), ch = Math.max(180, window.innerHeight || H);
    canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
    canvas.style.width = cw + 'px'; canvas.style.height = ch + 'px';
    view.scale = Math.min(canvas.width / W, canvas.height / H);
    view.ox = (canvas.width - W * view.scale) / 2; view.oy = (canvas.height - H * view.scale) / 2;
    view.dpr = dpr;
  }
  function toLogical(e) {
    var r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * view.dpr - view.ox) / view.scale, y: ((e.clientY - r.top) * view.dpr - view.oy) / view.scale };
  }
  function press(x, y) {
    if (mode === 'play' && (x < 0 || x > W || y < 0 || y > H)) return;
    audio();
    for (var i = 0; i < buttons.length; i++) {
      var b = buttons[i];
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) { b.action(); return; }
    }
    if (mode === 'attract') { startPlay(); return; }
    if (mode === 'play') { fire(x, y); return; }
    if (mode === 'board' && modeT > 1.2) startAttract(true);
  }
  function fire(x, y) {
    for (var i = fx.length - 1; i >= 0; i--) if (fx[i].type === 'dry') fx.splice(i, 1);
    var ev = S.shoot(game, x, y);
    if (ev.type === 'dry') {
      var ts = game.run.targets, spent = false;
      for (i = 0; i < ts.length; i++) {
        if (game.res[i] && game.res[i].type === 'miss' && game.t >= ts[i].spawnT && game.t <= ts[i].spawnT + ts[i].life) {
          spent = true; break;
        }
      }
      fx.push({ type: 'dry', x: x, y: y, t: 0, life: 0.9, text: spent ? 'ALREADY SHOT' : 'NO TARGET' });
      if (fx.length > 24) fx.shift();
      sfx.dry();
      return;
    }
    addShotFx(ev, true);
  }
  function typeKey(ch) {
    if (mode !== 'name') return;
    modeT = Math.min(modeT, 2);                 // typing keeps the screen alive
    if (ch === 'OK') { submitName(); return; }
    if (ch === 'DEL') { nameStr = nameStr.slice(0, -1); sfx.key(); return; }
    if (nameStr.length < 5) { nameStr += ch; sfx.key(); }
  }
  canvas.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    if (e.isPrimary === false || e.button > 0) return;
    lastInputTime = window.performance.now();
    var p = toLogical(e); cross.x = p.x; cross.y = p.y;
    press(p.x, p.y);
  });
  canvas.addEventListener('pointermove', function (e) { if (e.isPrimary === false) return; lastInputTime = window.performance.now(); var p = toLogical(e); cross.x = p.x; cross.y = p.y; });
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  window.addEventListener('keydown', function (e) {
    lastInputTime = window.performance.now();
    var k = e.key || '';
    if (k === ' ' || k === 'Enter' || k.indexOf('Arrow') === 0) e.preventDefault();
    if (k === 'Escape') { if (mode === 'name') submitName(); startAttract(); return; }
    if (mode === 'name') {
      if (k === 'Enter' && !e.repeat && window.performance.now() - nameStartedAt >= 800) typeKey('OK');
      else if (k === 'Backspace') { e.preventDefault(); typeKey('DEL'); }
      else if (!e.repeat && /^[a-zA-Z0-9]$/.test(k)) typeKey(k.toUpperCase());
      return;
    }
    keys[k.length === 1 ? k.toLowerCase() : k] = true;
    if ((k === ' ' || k === 'Enter') && !e.repeat) {
      audio();
      if (mode === 'attract') startPlay();
      else if (mode === 'play') fire(cross.x, cross.y);
      else if (mode === 'board' && modeT > 1.2) startAttract(true);
    }
  });
  window.addEventListener('keyup', function (e) { var k = e.key || ''; keys[k.length === 1 ? k.toLowerCase() : k] = false; });
  window.addEventListener('blur', function () { keys = {}; });
  window.addEventListener('resize', resize);

  /* ---------- effects ---------- */
  function addShotFx(ev, loud) {
    var f = { type: ev.type, x: ev.x, y: ev.y, tx: ev.tx, ty: ev.ty, t: 0, life: 1.0, text: '', sub: '' };
    if (ev.type === 'hit') {
      f.text = '+' + ev.points; f.sub = 'NERVE x' + ev.nerve.toFixed(1) + (ev.streak > 1 ? '   STREAK ' + ev.streak : '');
      burst(ev.tx, ev.ty, 16 + Math.round(ev.nerve * 6), '#ffd45a');
      if (loud) sfx.hit(ev.depth, ev.streak);
    } else if (ev.type === 'miss') {
      f.text = 'MISS'; f.sub = game.t < ev.target.tEnter ? 'TOO EARLY' : Math.round(ev.d) + ' px off';
      if (loud) sfx.miss();
    } else {
      f.text = '+' + ev.points; f.sub = ev.early ? 'TOO EARLY - WAIT FOR THE CLOUD' : 'TOO LATE - IT WAS OUT';
      burst(ev.tx, ev.ty, 8, '#cfe6ff');
      if (loud) sfx.open();
    }
    fx.push(f);
    if (ev.hint && loud) fx.push({ type: 'hint', t: 0, life: 2.5 });
    if (fx.length > 24) fx.splice(0, fx.length - 24);
  }
  function burst(x, y, n, color) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * 6.283, v = 80 + Math.random() * 260;
      parts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, life: 0.4 + Math.random() * 0.4, color: color });
    }
    if (parts.length > 300) parts.splice(0, parts.length - 300);
  }
  function handleSimEvents(evs, loud) {
    for (var i = 0; i < evs.length; i++) {
      var e = evs[i];
      if (e.type === 'escaped') {
        var p = S.posAt(e.target, game.t);
        fx.push({ type: 'escaped', x: Math.min(W - 90, Math.max(90, p.x)), y: p.y, tx: p.x, ty: p.y, t: 0, life: 0.9, text: 'ESCAPED', sub: '' });
        if (fx.length > 24) fx.shift();
        if (loud) sfx.escaped();
      } else if (e.type === 'level') {
        banner = { level: e.level, t: 0 };
        if (loud) sfx.level();
      } else if (e.type === 'end' && mode === 'play') {
        endPlay();
      }
    }
  }

  /* ---------- update ---------- */
  function update(dt) {
    clock += dt; modeT += dt;
    var i;
    if (mode === 'play' && window.performance.now() - lastInputTime >= PLAY_IDLE * 1000) {
      keys = {};
      startAttract();
    }
    if (mode === 'play') {
      var sp = 620 * dt;
      if (keys.ArrowLeft || keys.a) cross.x -= sp;
      if (keys.ArrowRight || keys.d) cross.x += sp;
      if (keys.ArrowUp || keys.w) cross.y -= sp;
      if (keys.ArrowDown || keys.s) cross.y += sp;
      cross.x = Math.min(W, Math.max(0, cross.x)); cross.y = Math.min(H, Math.max(0, cross.y));
    }
    if (mode === 'play' || mode === 'attract') {
      acc += dt;
      while (acc >= DT && (mode === 'play' || mode === 'attract')) {
        acc -= DT;
        var evs = S.step(game, DT);
        if (bot) {
          var shots = bot.think(game);
          for (i = 0; i < shots.length; i++) {
            var ev = S.shoot(game, shots[i].x, shots[i].y);
            if (ev.type !== 'dry') { lastDemoShot = game.t; addShotFx(ev, false); }
          }
        }
        handleSimEvents(evs, mode === 'play');
        if (mode === 'attract' && game.done) { startAttract(); break; }
      }
    } else if (mode === 'name' && modeT > NAME_IDLE) {
      submitName();
    } else if (mode === 'board' && modeT > BOARD_IDLE) {
      startAttract();
    }
    if (banner) { banner.t += dt; if (banner.t > 1.5) banner = null; }
    for (i = fx.length - 1; i >= 0; i--) { fx[i].t += dt; if (fx[i].t > fx[i].life) fx.splice(i, 1); }
    for (i = parts.length - 1; i >= 0; i--) {
      var p = parts[i]; p.t += dt;
      if (p.t > p.life) { parts.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 300 * dt; p.vx *= 0.98;
    }
    if (game) {
      var want = game.run.levels[game.level].cloud, k = Math.min(1, dt * 5);
      cloudNow[0] += (want[0] - cloudNow[0]) * k; cloudNow[1] += (want[1] - cloudNow[1]) * k;
    }
  }

  /* ---------- drawing helpers ---------- */
  // outline: dark edge around the letters; halo: light rim outside that edge, so the word keeps a
  // 3:1 edge on mid-blue sky too, where both orange and navy fall below 3:1 (colour-vision check).
  function text(str, x, y, size, color, align, weight, maxW, outline, halo) {
    ctx.font = (weight || '800') + ' ' + size + 'px ' + FONT;
    ctx.textAlign = align || 'left'; ctx.textBaseline = 'middle';
    if (halo) {
      ctx.save(); ctx.strokeStyle = halo; ctx.lineWidth = (size >= 30 ? 7 : 5) + 4; ctx.lineJoin = 'round';
      if (maxW) ctx.strokeText(str, x, y, maxW); else ctx.strokeText(str, x, y);
      ctx.restore();
    }
    if (outline) {
      ctx.save(); ctx.strokeStyle = outline; ctx.lineWidth = size >= 30 ? 7 : 5; ctx.lineJoin = 'round';
      if (maxW) ctx.strokeText(str, x, y, maxW); else ctx.strokeText(str, x, y);
      ctx.restore();
    }
    ctx.fillStyle = color;
    if (maxW) ctx.fillText(str, x, y, maxW); else ctx.fillText(str, x, y);
  }
  function rrect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r); ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h); ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r); ctx.arcTo(x, y, x + r, y, r); ctx.closePath();
  }
  function panel(x, y, w, h) { rrect(x, y, w, h, 18); ctx.fillStyle = 'rgba(6,22,52,0.86)'; ctx.fill(); ctx.strokeStyle = 'rgba(140,200,255,0.5)'; ctx.lineWidth = 2; ctx.stroke(); }
  function button(label, x, y, w, h, action, opts) {
    opts = opts || {};
    rrect(x, y, w, h, Math.min(12, h / 3));
    ctx.fillStyle = opts.primary ? '#19a0ff' : 'rgba(255,255,255,0.12)'; ctx.fill();
    ctx.strokeStyle = opts.primary ? '#bfe6ff' : 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2; ctx.stroke();
    text(label, x + w / 2, y + h / 2 + 1, opts.size || Math.round(h * 0.45), '#ffffff', 'center');
    buttons.push({ x: x, y: y, w: w, h: h, action: action });
  }
  function makeEdges() {
    var r = S.rng(99), left = [], right = [], inner = [], y;
    for (y = -20; y <= H + 20; y += 26) {
      left.push({ y: y, dx: (r() - 0.5) * 18, rad: 30 + r() * 20, ph: r() * 6.28 });
      right.push({ y: y, dx: (r() - 0.5) * 18, rad: 30 + r() * 20, ph: r() * 6.28 });
    }
    for (var i = 0; i < 16; i++) inner.push({ u: r(), v: r(), rad: 70 + r() * 90, sp: 0.01 + r() * 0.02 });
    return { left: left, right: right, inner: inner };
  }

  function drawSky() {
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#071c44'); g.addColorStop(0.55, '#1766c4'); g.addColorStop(1, '#79c6ff');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    for (var i = 0; i < 6; i++) {            // far, slow decoration clouds
      var x = ((i * 277 + clock * (6 + i * 2)) % (W + 400)) - 200, y = 150 + ((i * 97) % 440);
      ctx.beginPath(); ctx.ellipse(x, y, 130 + i * 12, 26 + i * 3, 0, 0, 6.283); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = 2; ctx.setLineDash([10, 12]);  // ricochet rails
    ctx.beginPath(); ctx.moveTo(0, S.TOP - 12); ctx.lineTo(W, S.TOP - 12); ctx.moveTo(0, S.BOT + 12); ctx.lineTo(W, S.BOT + 12); ctx.stroke();
    ctx.setLineDash([]);
  }
  function drawScout(tg, t, ghost) {
    var p = S.posAt(tg, t), q = S.posAt(tg, t + 0.03);
    var ang = Math.atan2(q.y - p.y, q.x - p.x);
    if (!ghost) {
      for (var i = 1; i <= 10; i++) {          // trail: makes the flight line readable before it vanishes
        var tt = t - i * 0.035; if (tt < tg.spawnT) break;
        var b = S.posAt(tg, tt);
        var trailAlpha = 0.8 - i * 0.07;
        ctx.fillStyle = 'rgba(255,178,31,' + trailAlpha + ')';
        ctx.strokeStyle = 'rgba(0,51,102,' + trailAlpha + ')'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(b.x, b.y, 7 - i * 0.5, 0, 6.283); ctx.fill(); ctx.stroke();
      }
    }
    ctx.save(); if (ghost) ctx.globalAlpha *= 0.5; ctx.translate(p.x, p.y); ctx.rotate(ang);
    ctx.beginPath(); ctx.moveTo(22, 0); ctx.lineTo(-14, -13); ctx.lineTo(-6, 0); ctx.lineTo(-14, 13); ctx.closePath();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 7; ctx.lineJoin = 'round'; ctx.stroke();   // halo: edge on mid-blue sky
    ctx.fillStyle = ghost || '#ffb21f'; ctx.fill();
    ctx.strokeStyle = '#003366'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.restore();
  }
  function drawScouts() {
    var ts = game.run.targets;
    for (var i = 0; i < ts.length; i++) {
      var tg = ts[i], res = game.res[i];
      if (game.t < tg.spawnT || game.t > tg.spawnT + tg.life) continue;
      if (res && res.type !== 'miss' && res.type !== 'escaped') continue;   // tagged scouts are gone
      drawScout(tg, game.t, res ? '#888888' : null);
    }
  }
  function drawCloud() {
    var c0 = cloudNow[0], c1 = cloudNow[1], i, b;
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#dbe9fb');
    ctx.fillStyle = g;
    ctx.fillRect(c0, 0, c1 - c0, H);
    for (i = 0; i < edge.left.length; i++) {
      b = edge.left[i];
      ctx.beginPath(); ctx.arc(c0 + b.dx + Math.sin(clock * 0.7 + b.ph) * 4, b.y, b.rad, 0, 6.283); ctx.fill();
      b = edge.right[i];
      ctx.beginPath(); ctx.arc(c1 + b.dx + Math.sin(clock * 0.7 + b.ph) * 4, b.y, b.rad, 0, 6.283); ctx.fill();
    }
    ctx.save();
    ctx.fillStyle = 'rgba(150,185,230,0.16)';
    for (i = 0; i < edge.inner.length; i++) {
      b = edge.inner[i];
      var u = (b.u + clock * b.sp) % 1;
      var fade = Math.min(1, u / 0.12, (1 - u) / 0.12);
      ctx.globalAlpha = fade * fade * (3 - 2 * fade);
      ctx.beginPath(); ctx.arc(c0 + b.rad + u * (c1 - c0 - 2 * b.rad), b.v * H, b.rad, 0, 6.283); ctx.fill();
    }
    ctx.restore();
  }
  function drawDemoXray() {
    var ts = game.run.targets;
    for (var i = 0; i < ts.length; i++) {
      var tg = ts[i], res = game.res[i];
      if (game.t < tg.spawnT || game.t > tg.spawnT + tg.life || !S.isHidden(tg, game.t)) continue;
      if (res && res.type !== 'miss' && res.type !== 'escaped') continue;
      var p = S.posAt(tg, game.t), q = S.posAt(tg, game.t + 0.03);
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(Math.atan2(q.y - p.y, q.x - p.x));
      ctx.beginPath(); ctx.moveTo(22, 0); ctx.lineTo(-14, -13); ctx.lineTo(-6, 0); ctx.lineTo(-14, 13); ctx.closePath();
      ctx.setLineDash([6, 4]); ctx.strokeStyle = '#003366'; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.stroke();
      ctx.restore();
    }
    text('DEMO - YOU WILL NOT SEE IT', (cloudNow[0] + cloudNow[1]) / 2, 112, 23, '#003366', 'center', '900');
  }
  function strokeMiss(a) {
    ctx.strokeStyle = 'rgba(255,255,255,' + a + ')'; ctx.lineWidth = 10; ctx.stroke();    // halo, as on the scout
    ctx.strokeStyle = 'rgba(0,51,102,' + a + ')'; ctx.lineWidth = 7; ctx.stroke();
    ctx.strokeStyle = 'rgba(255,178,31,' + a + ')'; ctx.lineWidth = 3; ctx.stroke();
  }
  function belowHud(y, offset, rise, size) { return y - offset - rise - size / 2 - 5.5 < 74; }
  function belowAnchor(y, size) { return Math.max(y + 40, 79 + size / 2); }
  function feedbackHalfWidth(str, size, weight, edge) {
    ctx.save(); ctx.font = (weight || '800') + ' ' + size + 'px ' + FONT;
    var width = Math.max(ctx.measureText(str).width, str.length * size * 0.7);
    ctx.restore();
    return width / 2 + edge + 1;
  }
  function feedbackX(x, halfWidth) { return Math.max(halfWidth, Math.min(W - halfWidth, x)); }
  function missLayout(f) {
    var halfWidth = Math.max(feedbackHalfWidth(f.text, 30, '900', 5.5), feedbackHalfWidth(f.sub, 16, null, 4.5));
    // Keep the entire two-line answer clear of the hint and the crosshair arms.
    var y = f.y - 93 >= 135 ? f.y - 72 : Math.max(156, f.y + 46);
    return { x: feedbackX(f.x, halfWidth), y: y, halfWidth: halfWidth };
  }
  function dryY(f, u, x) {
    var y = f.y <= H - 80 ? belowAnchor(f.y, 20) + u * 20 : f.y - 90 - u * 20;
    var halfWidth = feedbackHalfWidth(f.text, 20, null, 2.5), halfHeight = 12.5;
    var obstacles = [{ left: f.x - 24, right: f.x + 24, top: f.y - 24, bottom: f.y + 24 }];
    for (var i = 0; i < fx.length; i++) {
      var other = fx[i];
      if (other.type === 'miss') {
        var m = missLayout(other);
        obstacles.push({ left: m.x - m.halfWidth, right: m.x + m.halfWidth, top: m.y - 20.5, bottom: m.y + 47.5 });
      } else if (other.type === 'hint') {
        var hw = feedbackHalfWidth('WAIT UNTIL IT IS INSIDE THE CLOUD', 28, '900', 2.5);
        obstacles.push({ left: W / 2 - hw, right: W / 2 + hw, top: 95.5, bottom: 128.5 });
      }
    }
    var candidates = [y, 74 + halfHeight, H - halfHeight];
    for (i = 0; i < obstacles.length; i++) {
      candidates.push(obstacles[i].top - halfHeight - 1, obstacles[i].bottom + halfHeight + 1);
    }
    var best = null, distance = Infinity;
    for (i = 0; i < candidates.length; i++) {
      var candidate = candidates[i], clear = candidate >= 74 + halfHeight && candidate <= H - halfHeight;
      for (var j = 0; clear && j < obstacles.length; j++) {
        var o = obstacles[j];
        if (x + halfWidth > o.left && x - halfWidth < o.right && candidate + halfHeight > o.top && candidate - halfHeight < o.bottom) clear = false;
      }
      if (clear && Math.abs(candidate - y) < distance) { best = candidate; distance = Math.abs(candidate - y); }
    }
    return best === null ? Math.max(74 + halfHeight, Math.min(H - halfHeight, y)) : best;
  }
  function drawFx() {
    var i;
    for (i = 0; i < parts.length; i++) {
      var p = parts[i];
      ctx.globalAlpha = 1 - p.t / p.life; ctx.fillStyle = p.color;
      ctx.fillRect(p.x - 3, p.y - 3, 6, 6);
    }
    ctx.globalAlpha = 1;
    for (i = 0; i < fx.length; i++) {
      var f = fx[i], u = f.t / f.life, a = 1 - u;
      if (f.type === 'hit') {
        ctx.strokeStyle = 'rgba(255,212,90,' + a + ')'; ctx.lineWidth = 6 * a + 1;
        ctx.beginPath(); ctx.arc(f.tx, f.ty, 14 + u * 70, 0, 6.283); ctx.stroke();
        var hitY = belowHud(f.ty, 44, 30, 40) ? belowAnchor(f.ty, 40) + u * 30 : f.ty - 44 - u * 30;
        text(f.text, f.tx, hitY, 40, 'rgba(255,224,120,' + a + ')', 'center', '900', null, 'rgba(6,22,52,' + a + ')');
        text(f.sub, f.tx, hitY + 32, 17, 'rgba(255,255,255,' + a + ')', 'center', null, null, 'rgba(6,22,52,' + a + ')');
      } else if (f.type === 'miss') {
        ctx.beginPath(); ctx.arc(f.x, f.y, S.HIT_R * Math.min(1, u * 4), 0, 6.283); strokeMiss(a);
        ctx.setLineDash([8, 8]); ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(f.tx, f.ty); strokeMiss(a); ctx.setLineDash([]);
        ctx.beginPath(); ctx.moveTo(f.tx - 14, f.ty - 14); ctx.lineTo(f.tx + 14, f.ty + 14); ctx.moveTo(f.tx + 14, f.ty - 14); ctx.lineTo(f.tx - 14, f.ty + 14); strokeMiss(a);
        var miss = missLayout(f);
        text(f.text, miss.x, miss.y, 30, 'rgba(255,178,31,' + a + ')', 'center', '900', null, 'rgba(0,51,102,' + a + ')', 'rgba(255,255,255,' + a + ')');
        text(f.sub, miss.x, miss.y + 35, 16, 'rgba(255,178,31,' + a + ')', 'center', null, null, 'rgba(0,51,102,' + a + ')', 'rgba(255,255,255,' + a + ')');
      } else if (f.type === 'open') {
        var openY = belowHud(f.ty, 40, 20, 26) ? belowAnchor(f.ty, 26) + u * 20 : f.ty - 40 - u * 20;
        text(f.text, feedbackX(f.tx, feedbackHalfWidth(f.text, 26, null, 2.5)), openY, 26, 'rgba(255,255,255,' + a + ')', 'center', null, null, 'rgba(6,22,52,' + a + ')');
        text(f.sub, feedbackX(f.tx, feedbackHalfWidth(f.sub, 15, null, 2.5)), openY + 26, 15, 'rgba(255,255,255,' + a + ')', 'center', null, null, 'rgba(6,22,52,' + a + ')');
      } else if (f.type === 'hint') {
        text('WAIT UNTIL IT IS INSIDE THE CLOUD', W / 2, 112, 28, 'rgba(255,255,255,' + a + ')', 'center', '900', null, 'rgba(6,22,52,' + a + ')');
      } else if (f.type === 'dry') {
        var dryX = Math.min(W - 90, Math.max(90, f.x));
        text(f.text, dryX, dryY(f, u, dryX), 20, 'rgba(255,255,255,' + a * 0.9 + ')', 'center', null, null, 'rgba(6,22,52,' + a * 0.9 + ')');
      } else {
        var otherY = belowHud(f.y, 30, 20, 20) ? belowAnchor(f.y, 20) + u * 20 : f.y - 30 - u * 20;
        text(f.text, f.x, otherY, 20, 'rgba(255,255,255,' + a * 0.9 + ')', 'center', null, null, 'rgba(6,22,52,' + a * 0.9 + ')');
      }
    }
  }
  function drawCrosshair(x, y, alpha) {
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = 'rgba(10,40,90,0.35)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(x, y, S.HIT_R, 0, 6.283); ctx.stroke();       // the hit radius, so the tolerance is visible
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(x - 20, y); ctx.lineTo(x - 6, y); ctx.moveTo(x + 6, y); ctx.lineTo(x + 20, y);
    ctx.moveTo(x, y - 20); ctx.lineTo(x, y - 6); ctx.moveTo(x, y + 6); ctx.lineTo(x, y + 20); ctx.stroke();
    ctx.strokeStyle = '#003366'; ctx.lineWidth = 3; ctx.stroke();
    // nerve ring: fills while a scout is hidden; the fuller it is, the more the shot is worth
    var act = S.activeTargets(game), depth = -1;
    for (var i = 0; i < act.length; i++) if (S.isHidden(act[i], game.t)) depth = Math.max(depth, S.depthOf(act[i], game.t));
    if (depth >= 0) {
      ctx.beginPath(); ctx.arc(x, y, 34, -1.5708, -1.5708 + depth * 6.283);
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 12; ctx.stroke();      // same three-layer edge as the scout
      ctx.strokeStyle = '#003366'; ctx.lineWidth = 9; ctx.stroke();
      ctx.strokeStyle = '#ffb21f'; ctx.lineWidth = 5; ctx.stroke();
      text('x' + S.nerveMult(depth).toFixed(1), x + 44, belowHud(y, 30, 0, 20) ? belowAnchor(y, 20) : y - 30, 20, '#ffb21f', 'left', '900', null, '#003366', '#ffffff');
    }
    ctx.globalAlpha = 1;
  }
  function drawHud() {
    var lv = game.run.levels[game.level];
    ctx.fillStyle = 'rgba(4,16,40,0.82)'; ctx.fillRect(0, 0, W, 70);
    ctx.fillStyle = '#19a0ff'; ctx.fillRect(0, 68, W * Math.min(1, game.t / game.run.duration), 3);
    text('CLOUD ' + (game.level + 1) + '/9', 24, 26, 26, '#ffffff');
    text(lv.name, 24, 52, 15, '#8fd0ff', 'left', '700');
    for (var i = 0; i < 9; i++) {
      ctx.beginPath(); ctx.arc(W / 2 - 128 + i * 32, 35, i === game.level ? 11 : 8, 0, 6.283);
      ctx.fillStyle = i < game.level ? '#19a0ff' : i === game.level ? '#ffffff' : 'rgba(255,255,255,0.22)'; ctx.fill();
    }
    text(String(game.score), W - 24, 28, 38, '#ffffff', 'right', '900');
    text(game.streak > 1 ? 'STREAK ' + game.streak + '   x' + S.streakMult(game.streak).toFixed(1) : 'SCORE', W - 24, 55, 14, game.streak > 1 ? '#ffd45a' : '#8fd0ff', 'right', '700');
  }
  function drawBanner() {
    if (!banner) return;
    var a = Math.min(1, banner.t * 5, (1.5 - banner.t) * 3);
    var lv = game.run.levels[banner.level];
    ctx.globalAlpha = Math.max(0, a);
    rrect(W / 2 - 330, 250, 660, banner.level === 0 ? 190 : 140, 18); ctx.fillStyle = 'rgba(6,22,52,0.88)'; ctx.fill();
    text('CLOUD ' + (banner.level + 1), W / 2, 300, 54, '#ffffff', 'center', '900');
    text(lv.name, W / 2, 352, 26, '#ffd45a', 'center');
    if (banner.level === 0) text('SHOOT THEM WHILE THEY ARE INSIDE THE CLOUD - ONE SHOT EACH', W / 2, 402, 18, '#bfe6ff', 'center', '700');
    ctx.globalAlpha = 1;
  }
  function boardRows(x, y, w, rows, highlightId, rowH, highlightPlace) {
    for (var i = 0; i < rows.length; i++) {
      var e = rows[i], yy = y + i * rowH, me = e.id === highlightId;
      if (me) { rrect(x - 10, yy - rowH / 2 + 2, w + 20, rowH - 4, 8); ctx.fillStyle = 'rgba(25,160,255,0.45)'; ctx.fill(); }
      text((me && highlightPlace ? highlightPlace : i + 1) + '.', x, yy, rowH * 0.55, me ? '#ffffff' : '#8fd0ff', 'left');
      text(e.name, x + 54, yy, rowH * 0.55, '#ffffff', 'left');
      text(String(e.score), x + w, yy, rowH * 0.55, me ? '#ffd45a' : '#ffffff', 'right', '900');
    }
    if (!rows.length) text('NO SCORES YET - BE THE FIRST', x + w / 2, y + 10, 17, '#8fd0ff', 'center', '700');
  }

  /* ---------- screens ---------- */
  function drawWorld(withCrosshair) {
    drawSky(); drawScouts(); drawCloud();
    if (mode === 'attract') drawDemoXray();
    drawFx();
    if (withCrosshair) drawCrosshair(cross.x, cross.y, 1);
    else if (bot) { var a = bot.aim(game); if (a) drawCrosshair(a.x, a.y, 0.7); }
  }
  function dimScreen() {
    ctx.fillStyle = 'rgba(4,16,40,0.86)'; ctx.fillRect(0, 0, W, H);
  }
  function drawAttract() {
    drawWorld(false);
    ctx.fillStyle = 'rgba(4,16,40,0.94)'; ctx.fillRect(0, 0, W, 88); ctx.fillRect(0, 600, W, 120);
    text('CLOUDREAD', 24, 44, 60, '#ffffff', 'left', '900', 410);
    text('9 CLOUDS.  85 SECONDS.  CAN YOU SHOOT WHAT YOU CANNOT SEE?', W - 24, 44, 21, '#ffd45a', 'right', '800', 800);
    var active = S.activeTargets(game), hidden = false, incoming = false;
    for (var i = 0; i < active.length; i++) {
      if (S.isHidden(active[i], game.t)) hidden = true;
      else if (game.t < active[i].tEnter) incoming = true;
    }
    var caption = lastDemoShot !== null && game.t - lastDemoShot < 1 ? 'ONE SHOT. LATER = MORE POINTS' :
      hidden ? 'NOW IT IS HIDDEN - WAIT...' : incoming ? 'IT FLIES IN' : 'SHOOT WHERE IT IS, INSIDE THE CLOUD';
    text(caption, 24, 620, 27, '#ffffff', 'left', '900', 620);
    text('CLICK  -  TAP  -  PRESS SPACE  TO PLAY', W - 24, 620, 28 + 2 * Math.sin(clock * 3), '#ffffff', 'right', '900', 600);
    text('MOUSE: aim + click      TOUCH: tap      KEYS: arrows + space', 24, 659, 21, '#8fd0ff', 'left', '700', 1232);
    var rows = B.top(store, 5, { day: B.dayKey() });
    var leaders = rows.map(function (e, n) { return (n + 1) + ' ' + e.name + ' ' + e.score; }).join('     ');
    text("TODAY'S TOP 5: " + (leaders || 'NO SCORES YET - BE THE FIRST'), 24, 699, 21, '#ffd45a', 'left', '800', 1232);
  }
  function drawPlay() {
    drawWorld(true); drawHud(); drawBanner();
  }
  function drawReplay() {
    var shot = result.bestShotData;
    if (!shot) return;
    var tg = game.run.targets[shot.scoutIndex];
    var duration = shot.time - tg.spawnT;
    var elapsed = (clock - replayStart) % (duration + 1);
    var t = tg.spawnT + Math.min(elapsed, duration);
    panel(870, 12, 360, 228);
    text(shot.type === 'hit' ? 'REPLAY - HIGHEST NERVE' : 'REPLAY - LARGEST ERROR', 1050, 31, 16, '#ffd45a', 'center');
    ctx.save(); ctx.beginPath(); ctx.rect(890, 49, 320, 180); ctx.clip();
    ctx.translate(890, 49); ctx.scale(0.25, 0.25);
    ctx.fillStyle = '#164a7e'; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 3; ctx.setLineDash([12, 14]);
    ctx.beginPath(); ctx.moveTo(0, S.TOP); ctx.lineTo(W, S.TOP); ctx.moveTo(0, S.BOT); ctx.lineTo(W, S.BOT); ctx.stroke();
    ctx.strokeStyle = '#8fd0ff'; ctx.lineWidth = 6; ctx.setLineDash([12, 12]);
    ctx.beginPath();
    for (var tt = tg.spawnT; tt < t; tt += 1 / 30) {
      var p = S.posAt(tg, tt);
      if (tt === tg.spawnT) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
    }
    p = S.posAt(tg, t); ctx.lineTo(p.x, p.y); ctx.stroke(); ctx.setLineDash([]);
    drawScout(tg, t, null);
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.arc(shot.x, shot.y, 26, 0, 6.283);
    ctx.moveTo(shot.x - 38, shot.y); ctx.lineTo(shot.x + 38, shot.y);
    ctx.moveTo(shot.x, shot.y - 38); ctx.lineTo(shot.x, shot.y + 38); ctx.stroke();
    if (elapsed >= duration) {
      ctx.strokeStyle = '#ffd45a'; ctx.lineWidth = 10;
      ctx.beginPath(); ctx.arc(shot.x, shot.y, 48, 0, 6.283); ctx.stroke();
      ctx.fillStyle = '#ffd45a'; ctx.beginPath(); ctx.arc(shot.x, shot.y, 10, 0, 6.283); ctx.fill();
    }
    ctx.restore();
  }
  function drawResultHeader() {
    drawSky(); drawCloud();
    dimScreen();
    var shown = Math.round(result.score * Math.min(1, (mode === 'name' ? modeT : 9) / 1.2));
    text('SCORE', 140, 70, 20, '#8fd0ff', 'center', '800', 260);
    text(String(shown), 140, 130, 84, '#ffffff', 'center', '900', 260);
    text(result.rank, 140, 200, 30, '#ffd45a', 'center', '900', 260);
    var stats = [['READS', result.hits + ' / ' + result.total], ['AVG HIT ERROR', result.hits ? Math.round(result.avgErr) + ' px' : '-'],
                 ['NERVE', Math.round(result.nerve * 100) + '%'], ['BEST STREAK', String(result.bestStreak)]];
    for (var i = 0; i < stats.length; i++) {
      var x = 346 + i * 140;
      text(stats[i][0], x, 96, 15, '#8fd0ff', 'center', '700', 120);
      text(stats[i][1], x, 136, 34, '#ffffff', 'center', '900', 120);
    }
    text('READS = hidden hits     NERVE = how deep in the cloud you dared to shoot', 558, 196, 14, '#8fd0ff', 'center', '600', 544);
    text('AVG HIT ERROR = mean shot distance to scout on hidden hits (hit radius ' + S.HIT_R + ' px)', 558, 218, 14, '#8fd0ff', 'center', '600', 544);
    drawReplay();
  }
  function drawName() {
    drawResultHeader();
    panel(190, 250, 900, 430);
    text('ENTER YOUR TAG', W / 2, 290, 24, '#ffd45a', 'center');
    for (var i = 0; i < 5; i++) {
      var bx = W / 2 - 170 + i * 70;
      rrect(bx, 318, 60, 70, 8); ctx.fillStyle = 'rgba(255,255,255,0.1)'; ctx.fill();
      ctx.strokeStyle = i === nameStr.length ? '#ffd45a' : 'rgba(255,255,255,0.4)'; ctx.lineWidth = 2; ctx.stroke();
      if (nameStr[i]) text(nameStr[i], bx + 30, 355, 44, '#ffffff', 'center', '900');
    }
    var letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    for (var k = 0; k < 26; k++) {
      (function (ch, col, row) { button(ch, 222 + col * 64.5, 410 + row * 70, 62, 68, function () { typeKey(ch); }, { size: 28 }); })(letters[k], k % 13, Math.floor(k / 13));
    }
    button('DELETE', 222, 560, 200, 62, function () { typeKey('DEL'); }, { size: 24 });
    button('SAVE SCORE', 838, 560, 220, 62, function () { typeKey('OK'); }, { primary: true, size: 24 });
    text('or type on the keyboard and press ENTER', W / 2, 591, 16, '#8fd0ff', 'center', '600');
    var left = Math.max(0, NAME_IDLE - modeT);
    ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(222, 648, 836 * (left / NAME_IDLE), 4);
  }
  function drawBoard() {
    drawResultHeader();
    panel(290, 240, 700, 450);
    var day = B.dayKey(), place = saved ? B.placeOf(store, saved.id, { day: day }) : 0;
    text(place ? 'YOU ARE #' + place + ' TODAY' : "TODAY'S BEST", W / 2, 278, 28, '#ffd45a', 'center', '900');
    var leaders = B.top(store, Math.max(7, place - 1), { day: day }), rows = leaders.slice(0, 7);
    if (place) {
      var needed = place > 1 ? leaders[place - 2].score - saved.score + 1 : 0;
      text(place === 1 ? 'BEST OF THE DAY' : needed + (needed === 1 ? ' POINT' : ' POINTS') + ' TO PASS #' + (place - 1),
        W / 2, 305, 18, '#8fd0ff', 'center', '700');
    }
    if (saved && place > 7) rows[6] = saved;
    boardRows(340, 330, 600, rows, saved ? saved.id : null, 40, place);
    if (modeT > 1.2) button('NEXT PLAYER', W / 2 - 150, 612, 300, 58, function () { startAttract(true); }, { primary: true, size: 26 });
    var left = Math.max(0, BOARD_IDLE - modeT);
    ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(340, 682, 600 * (left / BOARD_IDLE), 3);
  }

  function frame(ts) {
    var dt = lastTs ? Math.min(0.1, (ts - lastTs) / 1000) : 0;
    lastTs = ts;
    update(dt);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#020a1c'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(view.scale, 0, 0, view.scale, view.ox, view.oy);
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
    buttons = [];
    if (mode === 'attract') drawAttract();
    else if (mode === 'play') drawPlay();
    else if (mode === 'name') drawName();
    else drawBoard();
    ctx.restore();
    window.requestAnimationFrame(frame);
  }

  resize();
  startAttract();
  window.requestAnimationFrame(frame);

  // small read-only window for tests and for the booth operator's console
  window.CloudGame = {
    get mode() { return mode; }, get game() { return game; }, get result() { return result; },
    get counts() { return { fx: fx.length, parts: parts.length, buttons: buttons.length, runs: runCount }; },
    get buttons() { return buttons.map(function (b) { return { x: b.x, y: b.y, w: b.w, h: b.h }; }); },   // logical px
    get view() { return { scale: view.scale, dpr: view.dpr }; },
    toLogical: toLogical
  };
})();
