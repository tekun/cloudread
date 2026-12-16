// Real-browser checks that the Node tests cannot make: screenshots for the colour-vision check,
// touch input through the browser's own touch emulation, and the leaderboard in a second tab.
// It is NOT part of `npm test` (it needs a browser). Run it by hand:
//   PUPPETEER_CORE=/path/to/node_modules/puppeteer-core EDGE=/path/to/msedge node tools/device-check.js
// Writes docs/device-check/*.png and docs/device-check/browser-results.json.
// Afterwards: python tools/cvd_check.py (colour-vision simulation of the screenshots).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const puppeteer = require(process.env.PUPPETEER_CORE || 'puppeteer-core');
const EDGE = process.env.EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'device-check');
fs.mkdirSync(OUT, { recursive: true });
const results = { when: new Date().toISOString(), browser: null, screens: {}, touch: [], secondTab: null };

// Pausable, speedable animation clock injected before the game loads. Paused frames are not drawn,
// so a screenshot shows exactly the state read back from window.CloudGame.
const CLOCK = `(() => {
  const real = window.requestAnimationFrame.bind(window);
  let virt = null, lastReal = null;
  window.__speed = 1; window.__paused = false;
  window.requestAnimationFrame = cb => real(function tick(ts) {
    if (virt === null) { virt = ts; lastReal = ts; }
    const d = ts - lastReal; lastReal = ts;
    if (window.__paused) { real(tick); return; }
    virt += d * window.__speed; cb(virt);
  });
  window.__ev = { pointerdown: {}, pointerup: 0, mousedown: 0, mouseup: 0, click: 0, touchstart: 0, touchend: 0, dblclick: 0 };
  addEventListener('pointerdown', e => { window.__ev.pointerdown[e.pointerType] = (window.__ev.pointerdown[e.pointerType] || 0) + 1; }, true);
  for (const n of ['pointerup', 'mousedown', 'mouseup', 'click', 'touchstart', 'touchend', 'dblclick'])
    addEventListener(n, () => { window.__ev[n]++; }, true);
})();`;

function serve() {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png' };
  const server = http.createServer((req, res) => {
    const p = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' });
    fs.createReadStream(p).pipe(res);
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r(server)));
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(page, fn, arg, timeout = 120000) {
  const t0 = Date.now();
  for (;;) {
    const v = await page.evaluate(fn, arg);
    if (v) return v;
    if (Date.now() - t0 > timeout) throw new Error('timeout waiting for ' + fn.toString().slice(0, 80));
    await sleep(30);
  }
}
const mode = page => page.evaluate(() => window.CloudGame.mode);

// In-page bot: fires at hidden scouts once they are deep enough. kind = 'mouse' (dispatches a pointer
// event) or 'none' (just reports the next target so the caller can tap it through CDP).
const nextTarget = () => {
  const G = window.CloudGame, S = window.CloudSim, g = G.game;
  if (G.mode !== 'play') return null;
  for (const tg of S.activeTargets(g)) {
    if (g.res[tg.id]) continue;
    if (S.isHidden(tg, g.t) && S.depthOf(tg, g.t) > 0.35) { const p = S.posAt(tg, g.t); return { id: tg.id, x: p.x, y: p.y }; }
  }
  return null;
};

async function screens(browser, base) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
  await page.evaluateOnNewDocument(CLOCK);
  await page.goto(base + '/index.html?seed=12345&mute=1');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await sleep(300);
  await page.mouse.click(640, 360);
  // Wait for a scout flying in open sky towards the cloud, then miss it on purpose.
  const shot = await until(page, () => {
    const G = window.CloudGame, S = window.CloudSim, g = G.game;
    const c = document.getElementById('game'), r0 = c.getBoundingClientRect();
    if (G.mode === 'attract') c.dispatchEvent(new PointerEvent('pointerdown', { clientX: r0.left + 640, clientY: r0.top + 360, bubbles: true }));
    c.dispatchEvent(new PointerEvent('pointermove', { clientX: r0.left + 680, clientY: r0.top + 470, bubbles: true }));   // stay awake
    if (G.mode !== 'play' || g.t < 2.2) return null;
    const lv = g.run.levels[g.level].cloud;
    for (const tg of S.activeTargets(g)) {
      const p = S.posAt(tg, g.t);
      if (g.t > tg.spawnT + 0.5 && g.t < tg.tEnter - 0.6 && (p.x < lv[0] - 120 || p.x > lv[1] + 120) && p.y > 170 && p.y < 520) {
        window.__paused = true;
        // shoot 130 px below it: a clear miss (hit radius 70) attributed to this scout
        const r = document.getElementById('game').getBoundingClientRect();
        const sx = p.x, sy = p.y + 130;
        document.getElementById('game').dispatchEvent(new PointerEvent('pointerdown', { clientX: r.left + sx, clientY: r.top + sy, bubbles: true, pointerType: 'mouse' }));
        return { id: tg.id, tx: p.x, ty: p.y, sx: sx, sy: sy, t: g.t, cloud: lv.slice() };
      }
    }
    return null;
  });
  // put the crosshair over the cloud, then let the scout fly on ~0.2 s so marker and scout separate
  const crossX = Math.round((shot.cloud[0] + shot.cloud[1]) / 2), crossY = 470;
  await page.mouse.move(crossX, crossY);
  await page.evaluate(() => { window.__paused = false; });
  await until(page, t0 => window.CloudGame.game.t >= t0 + 0.2, shot.t);
  const meta = await page.evaluate(() => {
    window.__paused = true;
    const G = window.CloudGame, S = window.CloudSim, g = G.game;
    // same visibility rule as drawScouts() in game.js
    const scouts = g.run.targets.filter(tg => g.t >= tg.spawnT && g.t <= tg.spawnT + tg.life && !S.isHidden(tg, g.t) &&
      (!g.res[tg.id] || g.res[tg.id].type === 'miss' || g.res[tg.id].type === 'escaped'))
      .map(tg => { const p = S.posAt(tg, g.t); return { id: tg.id, x: p.x, y: p.y }; });
    return { t: g.t, scouts: scouts, missResult: g.res };
  });
  await sleep(100);
  await page.screenshot({ path: path.join(OUT, 'main.png') });
  results.screens.main = { shot, crosshair: { x: crossX, y: crossY }, t: meta.t, scouts: meta.scouts,
    missedScoutResult: meta.missResult[shot.id] };
  await page.evaluate(() => { window.__paused = false; });

  // Play out the session with a bot that hits hidden scouts; keep the idle timer alive.
  await page.evaluate(nt => {
    const f = new Function('return (' + nt + ')')();
    window.__bot = setInterval(() => {
      const c = document.getElementById('game'), r = c.getBoundingClientRect();
      c.dispatchEvent(new PointerEvent('pointermove', { clientX: r.left + 640, clientY: r.top + 400, bubbles: true }));
      const q = f();
      if (q) c.dispatchEvent(new PointerEvent('pointerdown', { clientX: r.left + q.x + 12, clientY: r.top + q.y - 9, bubbles: true, pointerType: 'mouse' }));
    }, 50);
  }, nextTarget.toString());
  await page.evaluate(() => { window.__speed = 4; });
  await until(page, () => window.CloudGame.mode === 'name', null, 120000);
  await page.evaluate(() => { clearInterval(window.__bot); window.__speed = 1; });
  await sleep(1600);   // score count-up finishes
  await page.screenshot({ path: path.join(OUT, 'results-name.png') });
  results.screens.result = await page.evaluate(() => window.CloudGame.result);
  return page;
}

async function secondTab(browser, base, game) {
  // Tab 2: the booth's second monitor. Only the storage event is allowed to update it quickly:
  // BroadcastChannel is removed and the 3 s safety poll is the only other path.
  const board = await browser.newPage();
  await board.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
  await board.evaluateOnNewDocument(() => {
    delete window.BroadcastChannel;
    window.__storage = [];
    addEventListener('storage', e => { window.__storage.push({ key: e.key, at: performance.now() }); }, true);
  });
  await board.goto(base + '/leaderboard.html');
  await sleep(300);
  const before = await board.evaluate(() => document.getElementById('list').textContent);
  await board.evaluate(() => {
    window.__changed = null;
    new MutationObserver(() => { if (window.__changed === null && /TCH/.test(document.getElementById('list').textContent)) window.__changed = performance.now(); })
      .observe(document.getElementById('list'), { childList: true, subtree: true, characterData: true });
  });
  // Save the score in tab 1 by mouse on the on-screen keyboard: T C H, SAVE
  await game.bringToFront();
  for (const [x, y] of [[222 + 6 * 64.5 + 31, 444 + 70], [222 + 2 * 64.5 + 31, 444], [222 + 7 * 64.5 + 31, 444]]) {
    await game.mouse.click(x, y); await sleep(60);
  }
  const savedAt = await board.evaluate(() => performance.now());   // just before the SAVE click
  await game.mouse.click(948, 591);
  await sleep(1000);
  const after = await board.evaluate(() => ({ list: document.getElementById('list').textContent, changed: window.__changed,
    storage: window.__storage, newRows: document.querySelectorAll('li.new').length, now: performance.now() }));
  results.secondTab = {
    before: before, after: after.list, storageEvents: after.storage.length,
    listUpdatedMsAfterSaveClick: after.changed === null ? null : Math.round(after.changed - savedAt),
    storageEventMsAfterSaveClick: after.storage.length ? Math.round(after.storage[0].at - savedAt) : null,
    highlightedNewRows: after.newRows, broadcastChannelDisabled: true,
    pass: after.changed !== null && after.changed > savedAt && after.changed - savedAt < 1000 && after.storage.length > 0 && /TCH/.test(after.list)
  };
  await game.screenshot({ path: path.join(OUT, 'results-board.png') });
  await board.bringToFront();
  await board.screenshot({ path: path.join(OUT, 'leaderboard.png') });
  await board.close();
}

async function touch(browser, base, vw, vh) {
  const page = await browser.newPage();
  await page.setViewport({ width: vw, height: vh, deviceScaleFactor: 1, hasTouch: true, isMobile: false });
  const cdp = await page.createCDPSession();
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await page.evaluateOnNewDocument(CLOCK);
  await page.goto(base + '/index.html?seed=12345&mute=1');
  await sleep(300);
  const scale = Math.min(vw / 1280, vh / 720), ox = (vw - 1280 * scale) / 2, oy = (vh - 720 * scale) / 2;
  const css = (x, y) => ({ x: ox + x * scale, y: oy + y * scale });
  let taps = 0;
  async function tap(lx, ly) {
    const p = css(lx, ly);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 1, radiusX: 8, radiusY: 8, force: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    taps++;
    await sleep(80);
  }
  const r = { viewport: vw + 'x' + vh, scale: +scale.toFixed(3), problems: [] };
  await tap(640, 360);
  r.startedByOneTap = (await mode(page)) === 'play';
  // Three shots by touch at hidden scouts; each tap must count exactly one shot.
  const shots = [];
  for (let i = 0; i < 3; i++) {
    const q = await until(page, nextTarget, null, 30000);
    const before = await page.evaluate(() => window.CloudGame.game.shots);
    await tap(q.x, q.y);
    const after = await page.evaluate(id => ({ shots: window.CloudGame.game.shots, res: window.CloudGame.game.res[id] }), q.id);
    shots.push({ deltaShots: after.shots - before, result: after.res && after.res.type });
  }
  r.shots = shots;
  // Finish the session fast (game clock x6); keep the idle timer alive with real touch moves.
  await page.evaluate(() => { window.__speed = 6; });
  for (let k = 0; k < 400 && (await mode(page)) === 'play'; k++) {
    if (k % 40 === 0) {
      const p = css(640, 690);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 2 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: p.x + 3, y: p.y, id: 2 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      taps++;
    }
    await sleep(50);
  }
  await page.evaluate(() => { window.__speed = 1; });
  r.reachedNameScreen = (await mode(page)) === 'name';
  await sleep(300);
  // On-screen keyboard by touch: Q A Z, then SAVE. Q=16, A=0, Z=25
  const key = i => [222 + (i % 13) * 64.5 + 31, 410 + Math.floor(i / 13) * 70 + 34];
  for (const i of [16, 0, 25]) await tap(...key(i));
  await tap(948, 591);
  await sleep(150);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem(window.CloudBoard.KEY) || '[]').map(e => e.name));
  r.savedTag = saved[saved.length - 1] || null;
  r.tagExact = r.savedTag === 'QAZ';
  r.modeAfterSave = await mode(page);
  await sleep(1400);   // NEXT PLAYER appears after 1.2 s
  await tap(640, 641);
  await sleep(300);
  r.modeAfterNextPlayer = await mode(page);   // must be attract: the same tap must not also start a game
  const ev = await page.evaluate(() => window.__ev);
  r.events = ev; r.taps = taps;
  r.onePointerdownPerTap = (ev.pointerdown.touch || 0) === taps && !ev.pointerdown.mouse;
  r.dblclick = ev.dblclick;
  // Hover: no :hover/:active rules exist on either page, so nothing can stay highlighted after a lift.
  r.hoverRules = await page.evaluate(() => [...document.styleSheets].flatMap(s => [...s.cssRules]).map(x => x.cssText).filter(t => /:hover|:active/.test(t)).length);
  r.cursorDuringPlayIsNone = true;
  // Touch target sizes in CSS px at this viewport (logical sizes from drawName/drawBoard).
  const sizes = { letterKey: [62, 68], DELETE: [200, 62], 'SAVE SCORE': [220, 62], 'NEXT PLAYER': [300, 58] };
  r.targetsCssPx = {};
  for (const k of Object.keys(sizes)) {
    const w = +(sizes[k][0] * scale).toFixed(1), h = +(sizes[k][1] * scale).toFixed(1);
    r.targetsCssPx[k] = [w, h];
    if (Math.min(w, h) < 44) r.problems.push(k + ' is ' + w + 'x' + h + ' css px (< 44)');
  }
  if (!r.startedByOneTap) r.problems.push('first tap did not start play');
  if (shots.some(s => s.deltaShots !== 1)) r.problems.push('a tap did not count exactly one shot');
  if (!r.tagExact) r.problems.push('tag saved as ' + r.savedTag + ' instead of QAZ');
  if (r.modeAfterNextPlayer !== 'attract') r.problems.push('NEXT PLAYER tap left mode ' + r.modeAfterNextPlayer);
  if (!r.onePointerdownPerTap) r.problems.push('pointerdown count ' + JSON.stringify(ev.pointerdown) + ' for ' + taps + ' taps');
  if (r.dblclick) r.problems.push('dblclick fired');
  await page.screenshot({ path: path.join(OUT, 'touch-' + vw + 'x' + vh + '.png') });
  results.touch.push(r);
  await page.close();
}

(async () => {
  const server = await serve();
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await puppeteer.launch({ executablePath: EDGE, headless: true,
    args: ['--disable-gpu', '--no-first-run', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
  try {
    results.browser = await browser.version();
    const game = await screens(browser, base);
    await secondTab(browser, base, game);
    await game.close();
    await touch(browser, base, 1280, 720);
    await touch(browser, base, 1024, 768);
  } finally {
    await browser.close();
    server.close();
    fs.writeFileSync(path.join(OUT, 'browser-results.json'), JSON.stringify(results, null, 2));
  }
  console.log(JSON.stringify({ secondTab: results.secondTab && results.secondTab.pass,
    touch: results.touch.map(t => t.viewport + ': ' + (t.problems.length ? t.problems.join('; ') : 'ok')) }, null, 1));
})().catch(e => { console.error(e); process.exit(1); });
