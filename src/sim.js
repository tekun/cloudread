/* CLOUDREAD - deterministic game logic (no DOM). Works as a classic <script> and as a Node module. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CloudSim = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var W = 1280, H = 720;          // logical playfield
  var DT = 1 / 120;               // fixed simulation step
  var HIT_R = 70;                 // a shot within this distance of the hidden scout is a hit
  var SPAWN_GRACE = 0.4;          // seconds a fresh scout is protected from wide shots
  var TOP = 96, BOT = 664;        // scouts stay between these heights (they ricochet off them)
  var MARGIN = 24;                // how far inside the bank a scout must be to count as hidden
  var LATE_GRACE = 0.7;           // seconds a scout can still be tagged in the open after it exits
  var OPEN_POINTS = 15;           // flat score for a tag in the open (no nerve, no read)

  /* ---------- seeded randomness ---------- */
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hashSeed(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
    return h >>> 0;
  }

  /* ---------- the nine clouds ---------- */
  // Each level is a list of waves; a wave is one or two flight kinds launched together.
  var LEVELS = [
    { name: 'CLEAR LINES',    speed: 330, cloud: [410, 950],  waves: [['line'], ['line']] },
    { name: 'CROSSWIND',      speed: 390, cloud: [390, 970],  waves: [['diag'], ['diag'], ['diag']] },
    { name: 'ARCS',           speed: 400, cloud: [370, 990],  waves: [['arc'], ['arc'], ['arc']] },
    { name: 'RICOCHET',       speed: 420, cloud: [370, 990],  waves: [['bounce'], ['bounce'], ['bounce']] },
    { name: 'DOUBLE UP',      speed: 380, cloud: [370, 990],  waves: [['line', 'diag'], ['diag', 'arc']] },
    { name: 'SLIDERS',        speed: 420, cloud: [360, 1000], waves: [['curve'], ['curve'], ['curve']] },
    { name: 'CHANGE OF PACE', speed: 400, cloud: [360, 1000], waves: [['accel'], ['brake'], ['accel']] },
    { name: 'CROSSFIRE',      speed: 430, cloud: [350, 1010], waves: [['arc', 'bounce'], ['curve', 'brake']] },
    { name: 'CLOUD NINE',     speed: 500, cloud: [310, 1050], waves: [['bounce'], ['curve', 'accel'], ['arc', 'diag']] }
  ];

  function makeTarget(kind, speed, dir, r) {
    var span = W + 60;
    var T = span / speed;                       // rough crossing time
    var mid = (TOP + BOT) / 2;
    var y0 = TOP + 70 + r() * (BOT - TOP - 140);
    var heading = 0, ay = 0, omega = 0, along = 0, minSp = 0, sp = speed;
    if (kind === 'diag') {
      var room = (y0 > mid ? y0 - TOP - 40 : BOT - 40 - y0);
      var maxA = Math.atan2(room, span);
      heading = (y0 > mid ? -1 : 1) * Math.min(maxA, 0.14 + r() * 0.24);
    } else if (kind === 'arc') {
      var up = r() < 0.5;                        // up: climbs first, then falls
      ay = (up ? 1 : -1) * (190 + r() * 110);
      var k = 0.7 + r() * 0.3;
      var vy0 = -ay * T / 2 * k;
      var peak = vy0 * vy0 / (2 * Math.abs(ay));
      y0 = up ? Math.max(y0, TOP + 40 + Math.min(peak, 300)) : Math.min(y0, BOT - 40 - Math.min(peak, 300));
      y0 = Math.min(BOT - 40, Math.max(TOP + 40, y0));
      heading = Math.atan2(vy0, speed);
      sp = Math.sqrt(speed * speed + vy0 * vy0);
    } else if (kind === 'bounce') {
      heading = (r() < 0.5 ? -1 : 1) * (0.62 + r() * 0.3);
      sp = speed / Math.cos(heading);            // keep horizontal pace equal to the level speed
    } else if (kind === 'curve') {
      omega = (r() < 0.5 ? -1 : 1) * (0.34 + r() * 0.22);
      heading = -omega * (T * 1.05) / 2;
      y0 = mid + (r() - 0.5) * 120 + (omega > 0 ? 1 : -1) * 90;
    } else if (kind === 'accel') {
      sp = speed * 0.7; along = speed * 0.42;
      heading = (r() - 0.5) * 0.2;
    } else if (kind === 'brake') {
      sp = speed * 1.45; along = -speed * 0.34; minSp = speed * 0.5;
      heading = (r() - 0.5) * 0.2;
    }
    // integrate the whole flight once; the game only ever looks positions up
    var x = dir > 0 ? -30 : W + 30, y = y0;
    var vx = Math.cos(heading) * sp * dir, vy = Math.sin(heading) * sp;
    var xs = [x], ys = [y];
    for (var i = 0; i < 12 / DT; i++) {
      if (omega) {
        var c = Math.cos(omega * DT * dir), s = Math.sin(omega * DT * dir);
        var nvx = vx * c - vy * s; vy = vx * s + vy * c; vx = nvx;
      }
      if (along) {
        var cur = Math.sqrt(vx * vx + vy * vy);
        var nxt = Math.max(minSp || 1, cur + along * DT);
        vx *= nxt / cur; vy *= nxt / cur;
      }
      vy += ay * DT;
      x += vx * DT; y += vy * DT;
      if (y < TOP) { y = 2 * TOP - y; vy = -vy; }
      if (y > BOT) { y = 2 * BOT - y; vy = -vy; }
      xs.push(x); ys.push(y);
      if ((dir > 0 && x > W + 40) || (dir < 0 && x < -40)) break;
    }
    return { kind: kind, dir: dir, xs: xs, ys: ys, life: (xs.length - 1) * DT };
  }

  function buildRun(seed) {
    var r = rng(seed);
    var targets = [], levels = [];
    var cursor = 1.0;
    for (var li = 0; li < LEVELS.length; li++) {
      var L = LEVELS[li];
      var lv = { index: li, name: L.name, cloud: L.cloud.slice(), t0: cursor, first: targets.length };
      cursor += 1.5;                              // banner time
      for (var wi = 0; wi < L.waves.length; wi++) {
        var wave = L.waves[wi], next = cursor;
        var firstDir = r() < 0.5 ? 1 : -1;
        for (var j = 0; j < wave.length; j++) {
          var dir = j === 0 ? firstDir : -firstDir; // pairs come from opposite sides
          var tg = makeTarget(wave[j], L.speed, dir, r);
          tg.id = targets.length; tg.level = li; tg.spawnT = cursor + j * 0.5;
          var n = tg.xs.length, e = -1, x = -1;
          for (var k = 0; k < n; k++) {
            var hid = tg.xs[k] >= L.cloud[0] + MARGIN && tg.xs[k] <= L.cloud[1] - MARGIN;
            if (hid && e < 0) e = k;
            if (!hid && e >= 0) { x = k; break; }
          }
          tg.tEnter = tg.spawnT + e * DT;
          tg.tExit = tg.spawnT + x * DT;
          tg.tGone = Math.min(tg.tExit + LATE_GRACE, tg.spawnT + tg.life);
          tg.valid = e > 0 && x > e;
          targets.push(tg);
          next = Math.max(next, tg.tExit + 0.25);
        }
        cursor = next;
      }
      lv.count = targets.length - lv.first;
      cursor += 0.5;
      levels.push(lv);
    }
    for (var q = 0; q < levels.length; q++) levels[q].t1 = q + 1 < levels.length ? levels[q + 1].t0 : cursor + 0.6;
    return { seed: seed, targets: targets, levels: levels, duration: cursor + 0.6 };
  }

  function posAt(tg, t) {
    var f = (t - tg.spawnT) / DT, n = tg.xs.length - 1;
    if (f <= 0) return { x: tg.xs[0], y: tg.ys[0] };
    if (f >= n) return { x: tg.xs[n], y: tg.ys[n] };
    var i = Math.floor(f), u = f - i;
    return { x: tg.xs[i] + (tg.xs[i + 1] - tg.xs[i]) * u, y: tg.ys[i] + (tg.ys[i + 1] - tg.ys[i]) * u };
  }
  function isHidden(tg, t) { return t >= tg.tEnter && t < tg.tExit; }
  function depthOf(tg, t) { return Math.min(1, Math.max(0, (t - tg.tEnter) / (tg.tExit - tg.tEnter))); }
  function nerveMult(depth) { return 1 + 2 * depth; }            // x1.0 at the cloud's edge, x3.0 at the last moment
  function streakMult(streak) { return 1 + Math.min(streak, 10) * 0.1; }

  /* ---------- one play session ---------- */
  function createGame(run) {
    return { run: run, t: 0, score: 0, streak: 0, best: 0, level: 0, done: false,
             res: run.targets.map(function () { return null; }),
             hits: 0, open: 0, misses: 0, escaped: 0, errSum: 0, depthSum: 0, shots: 0, bestShotData: null };
  }
  function activeTargets(g) {
    var out = [], ts = g.run.targets;
    for (var i = 0; i < ts.length; i++) if (!g.res[i] && g.t >= ts[i].spawnT && g.t < ts[i].tGone) out.push(ts[i]);
    return out;
  }
  // Advance time. Returns the list of things that happened (escapes, level changes, end).
  function step(g, dt) {
    var ev = [];
    if (g.done) return ev;
    g.t += dt;
    var ts = g.run.targets;
    for (var i = 0; i < ts.length; i++) {
      if (!g.res[i] && g.t >= ts[i].tGone) {
        g.res[i] = { type: 'escaped' }; g.escaped++; g.streak = 0;
        ev.push({ type: 'escaped', target: ts[i] });
      }
    }
    var lv = g.run.levels;
    while (g.level + 1 < lv.length && g.t >= lv[g.level + 1].t0) { g.level++; ev.push({ type: 'level', level: g.level }); }
    if (g.t >= g.run.duration) { g.done = true; ev.push({ type: 'end' }); }
    return ev;
  }
  // One shot at (x, y). Every scout can be shot at exactly once.
  function shoot(g, x, y) {
    if (g.done) return { type: 'dry' };
    var act = activeTargets(g), bestT = null, bestD = 1e9, p = null;
    for (var i = 0; i < act.length; i++) {
      var q = posAt(act[i], g.t), d = Math.hypot(q.x - x, q.y - y);
      if (d < bestD) { bestD = d; bestT = act[i]; p = q; }
    }
    if (!bestT) return { type: 'dry' };
    if (bestD > HIT_R && g.t < bestT.spawnT + SPAWN_GRACE) {
      bestT = null; bestD = 1e9;
      for (i = 0; i < act.length; i++) {
        if (g.t < act[i].spawnT + SPAWN_GRACE) continue;
        q = posAt(act[i], g.t); d = Math.hypot(q.x - x, q.y - y);
        if (d < bestD) { bestD = d; bestT = act[i]; p = q; }
      }
      if (!bestT) return { type: 'dry' };
    }
    g.shots++;
    var hidden = isHidden(bestT, g.t);
    var ev = { target: bestT, x: x, y: y, tx: p.x, ty: p.y, d: bestD, hidden: hidden, points: 0 };
    if (bestD > HIT_R) {
      ev.type = 'miss'; g.misses++; g.streak = 0;
    } else if (!hidden) {
      ev.type = 'open'; ev.early = g.t < bestT.tEnter; ev.points = OPEN_POINTS; g.open++; g.streak = 0;
    } else {
      var depth = depthOf(bestT, g.t);
      ev.type = 'hit'; ev.depth = depth; ev.nerve = nerveMult(depth); ev.streakMult = streakMult(g.streak);
      ev.points = Math.round((60 + 40 * (1 - bestD / HIT_R)) * ev.nerve * ev.streakMult);
      g.hits++; g.errSum += bestD; g.depthSum += depth;
      g.streak++; if (g.streak > g.best) g.best = g.streak;
    }
    // First counted shot of the session, fired before the first scout reached the cloud (an early tag
    // or an early miss, however wide): the game answers with the "wait for the cloud" hint.
    if (g.shots === 1 && bestT.level === 0 && bestT.id === g.run.levels[0].first && g.t < bestT.tEnter) ev.hint = true;
    var previous = g.bestShotData;
    if (!previous || (ev.type === 'hit' && (previous.type !== 'hit' || ev.nerve > previous.nerve)) ||
        (ev.type !== 'hit' && previous.type !== 'hit' && bestD > previous.error)) {
      g.bestShotData = { scoutIndex: bestT.id, time: g.t, x: x, y: y, tx: p.x, ty: p.y,
                         error: bestD, type: ev.type, nerve: ev.type === 'hit' ? ev.nerve : null };
    }
    g.score += ev.points;
    g.res[bestT.id] = { type: ev.type, points: ev.points };
    ev.streak = g.streak;
    return ev;
  }

  var RANKS = [
    { min: 0,    title: 'FOGGED IN' },
    { min: 1000, title: 'CLOUD WATCHER' },
    { min: 2500, title: 'WIND READER' },
    { min: 4500, title: 'STORM CALLER' },
    { min: 7000, title: 'SKY MARSHAL' },
    { min: 10000, title: 'ON CLOUD NINE' }
  ];
  function rankFor(score) {
    var out = RANKS[0];
    for (var i = 0; i < RANKS.length; i++) if (score >= RANKS[i].min) out = RANKS[i];
    return out.title;
  }
  function summary(g) {
    var total = g.run.targets.length;
    return { score: g.score, rank: rankFor(g.score), total: total, hits: g.hits, open: g.open,
             misses: g.misses, escaped: total - g.hits - g.open - g.misses,
             read: total ? g.hits / total : 0,
             avgErr: g.hits ? g.errSum / g.hits : 0,
             nerve: g.hits ? g.depthSum / g.hits : 0,
             bestStreak: g.best, bestShotData: g.bestShotData };
  }

  /* ---------- a scripted player: used by the attract screen and by the tests ---------- */
  // skill: { depth: 0..1 when to fire, sigma: aim error in px, seed }
  function makeBot(run, skill) {
    var r = rng((skill.seed || 1) ^ run.seed);
    function gauss() { return Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.283185307 * r()); }
    var plan = run.targets.map(function (tg) {
      var d = Math.min(0.97, Math.max(0.03, skill.depth + (r() - 0.5) * 0.2));
      return { t: tg.tEnter + (tg.tExit - tg.tEnter) * d, ex: gauss() * skill.sigma, ey: gauss() * skill.sigma, fired: false };
    });
    return {
      plan: plan,
      // returns the shots to fire at time g.t
      think: function (g) {
        var out = [];
        for (var i = 0; i < plan.length; i++) {
          if (!plan[i].fired && !g.res[i] && g.t >= plan[i].t) {
            plan[i].fired = true;
            var p = posAt(run.targets[i], g.t);
            out.push({ x: p.x + plan[i].ex, y: p.y + plan[i].ey });
          }
        }
        return out;
      },
      // where the bot is "looking" right now (for drawing its crosshair)
      aim: function (g) {
        for (var i = 0; i < plan.length; i++) {
          var tg = run.targets[i];
          if (!plan[i].fired && !g.res[i] && g.t >= tg.spawnT) {
            var p = posAt(tg, g.t);
            return { x: p.x + plan[i].ex, y: p.y + plan[i].ey };
          }
        }
        return null;
      }
    };
  }
  function playBot(run, skill) {
    var g = createGame(run), bot = makeBot(run, skill);
    while (!g.done) {
      step(g, DT);
      var s = bot.think(g);
      for (var i = 0; i < s.length; i++) shoot(g, s[i].x, s[i].y);
    }
    return g;
  }

  return { W: W, H: H, DT: DT, HIT_R: HIT_R, TOP: TOP, BOT: BOT, MARGIN: MARGIN, OPEN_POINTS: OPEN_POINTS,
           LEVELS: LEVELS, RANKS: RANKS, rng: rng, hashSeed: hashSeed, buildRun: buildRun, posAt: posAt,
           isHidden: isHidden, depthOf: depthOf, nerveMult: nerveMult, streakMult: streakMult,
           createGame: createGame, activeTargets: activeTargets, step: step, shoot: shoot,
           rankFor: rankFor, summary: summary, makeBot: makeBot, playBot: playBot };
});
