// Where the time goes: node test/profile.js. Opens the app in Chromium with the processor slowed 4x, on a year of
// data, at the size of a OnePlus Nord CE 5 (412 x 915 CSS px) and of a OnePlus Pad 3 in landscape (1413 x 1000).
// For each screen: how long the render takes, the longest task, how many layouts and style recalculations it
// caused, and the frames a finger's scroll drops. Then each gesture a finger makes (a swipe to the next tab, a
// sheet dragged down, a row swiped, + held and a food picked from it, a card flung), in two parts: while the finger
// moves (a slow frame there is a drag that stutters under the finger; layouts there mean the browser was made to lay
// the page out for a move that only needed to shift something) and in the 700 ms after it lifts (the spring home,
// and any save and redraw the gesture asked for). A frame is slow when it takes over 34 ms (two refreshes at 60 Hz). SIZE=phone or SIZE=tablet runs one size;
// ONLY=gestures skips the screens; BUDGET=1 fails when a screen or a frame is over its budget (below); CHECK=1 fails when a gesture drops frames under the finger; PROFILE_OUT=file.json keeps the numbers; TRACE=dir keeps a Chrome trace per screen; CPU=today,food prints where an
// action's time goes.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { seedV3, seedDays } = require('./seed.js');
const root = path.join(__dirname, '..');
let pw; try { pw = require('playwright'); } catch (e) { pw = require('playwright-core'); }
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', woff2: 'font/woff2', webmanifest: 'application/manifest+json' };

// A year of what the watch sends, on top of the 45 days the screen tests use.
function heavySeed() {
  const S = seedV3(), now = new Date();
  const dk = n => { const d = new Date(now); d.setHours(12); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  let r = 11; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  S.hrd = {};
  for (let n = 365; n >= 1; n--) {
    const k = dk(n);
    S.steps[k] ??= Math.round(4000 + rnd() * 7000);
    S.sleep[k] ??= Math.round((6 + rnd() * 2.2) * 10) / 10;
    S.rhr[k] ??= 57 + Math.round(rnd() * 6);
    S.sleepx[k] ??= { d: 70, l: 220, r: 90, w: 20, on: -60 + Math.round(rnd() * 60), hr: 56 + Math.round(rnd() * 4) };
    S.hrd[k] = Array.from({ length: 288 }, (_, i) => (i < 84 ? 58 : 72) + Math.round(rnd() * 25));
    if (n < 200 && rnd() > 0.3) S.hrv[k] ??= { rmssd: Math.round((42 + (rnd() - 0.5) * 14) * 10) / 10, hr: 57 + Math.round(rnd() * 4), q: 92 };
    if (n < 150 && !S.food[k] && n % 4) S.food[k] = S.food[dk(2)] || S.food[dk(4)];
    if (n < 200 && n % 9 === 0) S.weights[k] ??= Math.round((97 - n * 0.015 + rnd()) * 10) / 10;
  }
  // The last ten days in full detail, for the day's timeline.
  seedDays(S, now);
  return S;
}

const SIZES = { phone: { width: 412, height: 915 }, tablet: { width: 1413, height: 1000 } };
// W=… H=… measures one other size instead.
if (process.env.W) { for (const k in SIZES) delete SIZES[k]; SIZES.custom = { width: +process.env.W, height: +(process.env.H || 915) }; }
const SCREENS = [['today', 'Today'], ['food', 'Food'], ['recovery-rec', 'Heart · Recovery'], ['recovery-sleep', 'Heart · Sleep'], ['recovery-cardio', 'Heart · Cardio'],
  ['review-energy', 'Insights · Energy'], ['review-body', 'Insights · Body'], ['review-long', 'Insights · Long game'], ['review-links', 'Insights · Links'],
  ['strap-live', 'Strap · Live'], ['strap-sessions', 'Strap · Sessions'], ['strap-trends', 'Strap · Trends'], ['strap-cal', 'Strap · Calibrate'], ['watch', 'Watch'],
  ['day-' + (() => { const y = new Date(); y.setDate(y.getDate() - 1); return `${y.getFullYear()}${String(y.getMonth() + 1).padStart(2, '0')}${String(y.getDate()).padStart(2, '0')}`; })(), 'Day timeline']];

// Frame gaps, as the page's own frames saw them, from start() to stop().
const FRAMES = () => {
  window.__F = { on: true, gaps: [], last: performance.now(), cb: performance.now(), rel: Infinity };
  // [frame time, gap since the last frame, and the span between the two frames' callbacks, which is what a render
  // overlaps when it delays a frame (the frame time is when the frame was due, before the render that held it up)].
  const step = now => { const F = window.__F; if (!F.on) return; const cb = performance.now(); F.gaps.push([now, now - F.last, F.cb, cb]); F.last = now; F.cb = cb; requestAnimationFrame(step); };
  requestAnimationFrame(step);
};
const sum = g => ({ frames: g.length, slow: g.filter(x => x > 34).length, worst: Math.round(Math.max(0, ...g)) });

async function run(browser, size, seed, url) {
  const ctx = await browser.newContext({ viewport: SIZES[size], deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const page = await ctx.newPage(), cdp = await ctx.newCDPSession(page);
  await page.addInitScript(s => {
    if (!localStorage.getItem('health.v1')) localStorage.setItem('health.v1', s);
    localStorage.setItem('health.peek', '1');
    window.__LT = [];
    try { new PerformanceObserver(l => { for (const e of l.getEntries()) window.__LT.push(e.duration); }).observe({ type: 'longtask', buffered: true }); } catch (e) { /* none */ }
  }, seed);
  await cdp.send('Performance.enable');
  await page.goto(url); await page.waitForSelector('#view header');
  await page.evaluate(() => { S.meta.welcomed = true; });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  // Count every render and how long it takes.
  await page.evaluate(() => {
    const orig = render;
    window.__R = [];
    render = function () { const t = performance.now(); orig.apply(this, arguments); window.__R.push([t, performance.now() - t]); };
  });
  const metric = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]));
  const W = SIZES[size].width, H = SIZES[size].height;
  // The finger lifts: frames before this are the drag, after it the settle. Layouts are counted up to here too.
  let mDrag = null;
  const lift = async () => { await page.evaluate(() => { window.__F.rel = performance.now(); }); mDrag = await metric(); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
  // A finger: down, moved in steps a frame apart, up.
  const touch = async (pts, holdMs = 0) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pts[0][0], y: pts[0][1] }] });
    if (holdMs) await page.waitForTimeout(holdMs);
    for (const [x, y] of pts.slice(1)) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] }); await page.waitForTimeout(16); }
    await lift();
  };
  const line = (x0, y0, x1, y1, n) => Array.from({ length: n + 1 }, (_, i) => [x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n]);
  // Measure what fn does: frames, long tasks, layouts and style recalculations, from the first touch to 700 ms after.
  // draws: the gesture draws a screen while the finger is still down (+ held, the tab bar's slide, a peek, a save).
  const measure = async (name, fn, settle = 700, draws = false) => {
    // Whatever the last gesture set moving (numbers counting to a new value, a toast) finishes first.
    await page.waitForTimeout(900);
    await page.evaluate(() => { window.__R = []; window.__LT = []; });
    await page.evaluate(FRAMES);
    const m0 = await metric();
    await fn();
    await page.waitForTimeout(settle);
    const { rel, g } = await page.evaluate(() => { window.__F.on = false; return { rel: window.__F.rel, g: window.__F.gaps.slice(1) }; });
    // A frame belongs to the drag if it ended before the finger lifted.
    const drag = sum(g.filter(([t]) => t <= rel).map(x => x[1])), after = sum(g.filter(([t]) => t > rel).map(x => x[1]));
    const R = await page.evaluate(() => window.__R);
    // A frame that drew a screen (a render began inside it) is held to the screen budgets; every other frame, under
    // the finger or after it lifts, is held to FRAME_MS.
    const drew = ([, , a, b]) => R.some(([r, d]) => r < b && r + d > a);
    // Frames come in whole refreshes: a gap between callbacks is rounded to them, so timer jitter is not a frame.
    const vs = x => Math.round(x / (1000 / 60)) * (1000 / 60);
    const free = g.filter(x => !drew(x)).map(x => vs(x[3] - x[2])), draw = g.filter(drew).map(x => vs(x[3] - x[2]));
    const freeDrag = g.filter(x => !drew(x) && x[0] <= rel).map(x => vs(x[3] - x[2]));
    return { gesture: name, freeWorst: Math.round(Math.max(0, ...free)), freeDrag: Math.round(Math.max(0, ...freeDrag)), drawWorst: Math.round(Math.max(0, ...draw)), dragFrames: drag.frames, dragSlow: drag.slow, dragWorst: drag.worst, dragLayouts: mDrag.LayoutCount - m0.LayoutCount, dragStyles: mDrag.RecalcStyleCount - m0.RecalcStyleCount,
      afterSlow: after.slow, afterWorst: after.worst, renders: R.length, draws };
  };

  const out = [];
  for (const [hash, name] of process.env.ONLY === 'gestures' ? [] : SCREENS) {
    await page.evaluate(() => { location.hash = 'me'; });
    await page.waitForTimeout(400);
    if (process.env.TRACE) await browser.startTracing(page, { path: path.join(process.env.TRACE, `${size}-${hash}.json`), screenshots: false });
    await page.evaluate(() => { window.__R = []; window.__LT = []; });
    const m0 = await metric();
    // The time from the tap to the first frame that shows the new screen.
    const toFrame = await page.evaluate(h => new Promise(res => { const t = performance.now(); location.hash = h; requestAnimationFrame(() => requestAnimationFrame(() => res(performance.now() - t))); }), hash);
    await page.waitForTimeout(700);
    const m1 = await metric();
    const R = await page.evaluate(() => window.__R), LT = await page.evaluate(() => window.__LT);
    // A finger's scroll down the page: a real touch gesture, handed to the browser's scroller, the frames counted.
    await page.evaluate(() => { window.__LT = []; });
    await page.evaluate(FRAMES);
    await cdp.send('Input.synthesizeScrollGesture', { x: Math.round(W / 2), y: Math.round(H * 0.7), yDistance: -Math.round(H * 2), speed: 1800, gestureSourceType: 'touch', repeatCount: 0 });
    await page.waitForTimeout(150);
    const m2 = await metric();
    const g = await page.evaluate(() => { window.__F.on = false; return window.__F.gaps.slice(1).map(x => x[1]); }), sLT = await page.evaluate(() => window.__LT);
    if (process.env.TRACE) await browser.stopTracing();
    await cdp.send('HeapProfiler.collectGarbage');
    const nodes = (await metric()).Nodes;
    const f = sum(g);
    out.push({ screen: name, toFrame: Math.round(toFrame), renders: R.length, renderMs: Math.round(R.reduce((a, b) => a + b[1], 0)), longest: Math.round(Math.max(0, ...LT)),
      layouts: m1.LayoutCount - m0.LayoutCount, styles: m1.RecalcStyleCount - m0.RecalcStyleCount, nodes,
      scrollFrames: f.frames, slowFrames: f.slow, worstFrame: f.worst, scrollLong: Math.round(Math.max(0, ...sLT)), scrollLayouts: m2.LayoutCount - m1.LayoutCount });
  }
  // An action: adding a food on Today (a save, then a render of the same screen).
  await page.evaluate(() => { location.hash = 'today'; }); await page.waitForTimeout(600);
  const act = await page.evaluate(() => { const t = performance.now(); save(); render(); return performance.now() - t; });
  out.push({ screen: 'Today · save + render', toFrame: Math.round(act) });
  const sv = await page.evaluate(() => { const t = performance.now(); save(); return performance.now() - t; });
  out.push({ screen: 'save() alone', toFrame: Math.round(sv) });

  // ---------- gestures ----------
  // One tap first, as any session has had by then: the first tap of a session makes the sound's audio context (in
  // the idle moment after it, feel.js audioUnlock), once, which is not the cost of any one gesture.
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 2, y: Math.round(H / 2) }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(1500);
  const gest = [];
  const at = sel => page.evaluate(s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }, sel);
  const home = async h => { await page.evaluate(x => { pop = null; location.hash = x; }, h); await page.waitForTimeout(600); await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(200); };
  // Sideways on Today's title band to Food: the page and Food beside it follow the finger, then Food is drawn in place.
  await home('today');
  {
    const r = await at('#view header h1'), y = r.y + r.h / 2, x0 = Math.min(W - 60, r.x + 330);
    gest.push(await measure('Swipe Today → Food', () => touch(line(x0, y, x0 - 300, y + 6, 18))));
  }
  // The same swipe, slowly and only part way: the page follows, then springs back.
  await home('today');
  {
    const r = await at('#view header h1'), y = r.y + r.h / 2, x0 = Math.min(W - 60, r.x + 330);
    gest.push(await measure('Swipe part way, let go', () => touch(line(x0, y, x0 - 60, y + 2, 20))));
  }
  // A finger dragged through the water in Today's kcal ring: the waves follow it and play out after it lifts.
  await home('today');
  {
    const r = await at('.tri canvas.liq');
    if (r) gest.push(await measure('Drag through the kcal water', () => touch(line(r.x + r.w * 0.28, r.y + r.h * 0.7, r.x + r.w * 0.72, r.y + r.h * 0.68, 16))));
  }
  // The Log sheet, opened by +, dragged down and let go short: it springs back up, and the page behind recedes again.
  await home('today');
  await page.evaluate(() => ACT.log()); await page.waitForTimeout(700);
  {
    const r = await at('#sheet .sheet');
    gest.push(await measure('Drag a sheet down and back', () => touch(line(r.x + r.w / 2, r.y + 40, r.x + r.w / 2, r.y + 240, 24))));
  }
  // The same drag, slower and longer, begun just after a save: the moment the app starts working the other tabs out
  // again in its idle time. A part of that work that ran under the finger would be a stutter in the drag.
  {
    const r = await at('#sheet .sheet');
    const pts = [...line(r.x + r.w / 2, r.y + 40, r.x + r.w / 2, r.y + 200, 40), ...line(r.x + r.w / 2, r.y + 200, r.x + r.w / 2, r.y + 60, 40)];
    gest.push(await measure('Drag a sheet just after a save', async () => {
      await page.evaluate(() => { save(); render(); });
      await page.waitForTimeout(30);
      await touch(pts);
    }, 700, true));
  }
  await page.evaluate(() => closePop()); await page.waitForTimeout(500);
  // A logged food on Food, swiped left past its line: it goes, the meal closes up, Undo appears.
  await page.evaluate(() => { const k = todayKey(); S.food[k] = [{ id: 'chapati', n: 'Chapati / poli', u: '1 medium', k: 100, p: 3, fb: 1, cat: 'roti', m: 'lunch', q: 2 }, { id: 'varan', n: 'Varan', u: '1 katori', k: 140, p: 7, fb: 3, cat: 'roti', m: 'lunch', q: 1 }]; save(); day = k; });
  await home('food');
  await page.evaluate(() => document.querySelector('#meal-lunch .mlist li')?.scrollIntoView({ block: 'center' })); await page.waitForTimeout(300);
  {
    const r = await at('#meal-lunch .mlist li');
    if (r) gest.push(await measure('Swipe a food row away', () => touch(line(r.x + r.w - 50, r.y + r.h / 2, r.x + 30, r.y + r.h / 2 + 3, 16))));
  }
  // The same row, swiped right: the same again, logged (where the gesture exists).
  {
    const r = await at('#meal-lunch .mlist li');
    if (r) gest.push(await measure('Swipe a food row right', () => touch(line(r.x + 40, r.y + r.h / 2, r.x + r.w * 0.8, r.y + r.h / 2 + 3, 16))));
  }
  // A food pinched to another portion: two fingers spread on a row, the kcal changing under them (toys.js).
  {
    const r = await at('#meal-lunch .mlist li');
    if (r) gest.push(await measure('Pinch a food to a new portion', async () => {
      const cx = r.x + r.w / 2, cy = r.y + r.h / 2, two = (a, type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: cx - a, y: cy, id: 1 }, { x: cx + a, y: cy, id: 2 }] });
      await two(30, 'touchStart');
      for (let a = 30; a <= 70; a += 3) { await two(a, 'touchMove'); await page.waitForTimeout(16); }
      await two(0, 'touchEnd');
    }, 700, true));   // draws: lifting commits the portion and redraws the meal
  }
  // The weigh-in dial, flicked: it spins on under the finger's speed and settles on a tick.
  await home('today');
  await page.evaluate(() => todayAct('weigh', { dataset: { s: 'weights' } })); await page.waitForTimeout(700);
  {
    const r = await at('.dial');
    if (r) gest.push(await measure('Spin the weigh-in dial', () => touch(line(r.x + r.w / 2 + 80, r.y + r.h / 2, r.x + r.w / 2 - 100, r.y + r.h / 2, 8)), 1500, true));   // draws: the number beside the wheel is rewritten at each tick, which is a layout by nature; the frames are what is checked
  }
  await page.evaluate(() => closePop()); await page.waitForTimeout(500);
  // + held, a food picked from what rises out of it (where that exists), or the Log sheet opened by a tap.
  await home('today');
  {
    const f = await at('#fab');
    const cx = f.x + f.w / 2, cy = f.y + f.h / 2;
    gest.push(await measure('Hold +, slide to a food', async () => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy }] });
      await page.waitForTimeout(650);
      const it = await at('#quick [data-qk="1"]');
      const to = it ? [it.x + it.w / 2, it.y + it.h / 2] : [cx, cy];
      for (const [x, y] of line(cx, cy, to[0], to[1], 10).slice(1)) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] }); await page.waitForTimeout(16); }
      await lift();
    }, 700, true));
    await page.evaluate(() => { if (pop) closePop(); }); await page.waitForTimeout(400);
    gest.push(await measure('Tap + for Log', async () => { await touch([[cx, cy]]); }));
    await page.evaluate(() => closePop()); await page.waitForTimeout(500);
  }
  // The insight card on Today flung for the next one.
  await home('today');
  await page.evaluate(() => document.querySelector('[data-fling="deck"]')?.scrollIntoView({ block: 'center' })); await page.waitForTimeout(300);
  {
    const r = await at('[data-fling="deck"]');
    if (r) gest.push(await measure('Fling the insight card', () => touch(line(r.x + 60, r.y + r.h / 2, r.x + r.w - 20, r.y + r.h / 2 + 4, 8))));
  }
  // Pull to refresh from the top of Today, short of the line.
  await home('today');
  gest.push(await measure('Pull down, short of refresh', () => touch(line(W / 2, 260, W / 2, 330, 14))));
  // The gesture zones (zones.js). Sideways in the content: only what is under the finger may move, never the page.
  await home('today');
  {
    const r = await at('.trio');
    if (r) gest.push(await measure('Sideways in the content', () => touch(line(Math.min(W - 40, r.x + r.w - 20), r.y + r.h / 2, r.x + 40, r.y + r.h / 2 + 4, 16))));
  }
  // A finger slid along the tab bar from Today to Heart: the indicator stretches, the pages turn as it passes Food.
  await home('today');
  {
    const a = await at('#tabs a[href="#today"]'), b = await at('#tabs a[href="#recovery"]');
    if (a && b) gest.push(await measure('Slide along the tab bar', () => touch(line(a.x + a.w / 2, a.y + 20, b.x + b.w / 2, b.y + 20, 30)), 1100, true));
  }
  // The day's timeline: a finger along the chart (the cursor, its readout and a detent at each event), then two
  // fingers spreading it to the two-hour window and letting go.
  await home(SCREENS[SCREENS.length - 1][0]);
  {
    const r = await at('#view canvas.tlcur');
    if (r) {
      gest.push(await measure('Scrub the day timeline', () => touch(line(r.x + 6, r.y + r.h / 2, r.x + r.w - 6, r.y + r.h / 2 + 3, 40))));
      const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
      gest.push(await measure('Pinch the day timeline', async () => {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx - 20, y: cy, id: 0 }, { x: cx + 20, y: cy, id: 1 }] });
        for (let i = 1; i <= 16; i++) { const d = 20 + i * 9; await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx - d, y: cy, id: 0 }, { x: cx + d, y: cy, id: 1 }] }); await page.waitForTimeout(16); }
        await lift();
      }, 900));
    }
  }
  // A night held until its sheet peeks, then slid up to keep it.
  await home('recovery-sleep');
  await page.evaluate(() => document.querySelector('#view [data-act="dayx"]')?.scrollIntoView({ block: 'center' })); await page.waitForTimeout(300);
  {
    const r = await at('#view [data-act="dayx"]');
    if (r) gest.push(await measure('Hold a night, slide up', () => touch(line(r.x + r.w / 2, r.y + r.h / 2, r.x + r.w / 2, r.y + r.h / 2 - 160, 16), 520), 700, true));
    await page.evaluate(() => { if (pop) closePop(); }); await page.waitForTimeout(500);
  }

  // Where an action's time goes: a CPU profile of save + render on each main tab, by self time per function.
  if (process.env.CPU) {
    await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
    for (const h of process.env.CPU.split(',')) {
      await page.evaluate(x => { location.hash = x; }, h); await page.waitForTimeout(600);
      await cdp.send('Profiler.start');
      await page.evaluate(() => { for (let i = 0; i < 3; i++) { save(); render(); } });
      const { profile } = await cdp.send('Profiler.stop');
      const self = {}, byId = new Map(profile.nodes.map(n => [n.id, n])), dt = profile.timeDeltas;
      profile.samples.forEach((id, i) => { const n = byId.get(id), fr = n.callFrame, k = `${fr.functionName || '(anon)'} ${fr.url.split('/').pop().split('?')[0]}:${fr.lineNumber + 1}`; self[k] = (self[k] || 0) + (dt[i] || 0) / 1000; });
      console.log(`\n${size} ${h}: top self time over 3 × save + render (ms, CPU slowed 4x)`);
      console.log(Object.entries(self).sort((a, b) => b[1] - a[1]).slice(0, 18).map(([k, v]) => `${v.toFixed(1).padStart(7)}  ${k}`).join('\n'));
    }
  }
  await ctx.close();
  return { screens: out, gestures: gest };
}

// BUDGET=1: the speed budgets (run in CI). With the processor slowed 4x:
// - no frame over FRAME_MS that draws no screen, while the finger moves or in the 700 ms after it lifts, in any gesture;
// - a frame that draws a screen (a render overlaps it) within that size's DRAW_MS;
// - each screen's render within its size's RENDER_MS (a tab drawn, its figures worked out ahead).
// Set from the numbers measured after the speed work (see the pull request), with room for a slower machine.
const FRAME_MS = 50, DRAW_MS = { phone: 170, tablet: 220 }, RENDER_MS = { phone: 120, tablet: 200 };
function overBudget(all) {
  const bad = [];
  for (const [size, r] of Object.entries(all)) {
    const dm = DRAW_MS[size] || 220, rm = RENDER_MS[size] || 200;
    for (const g of r.gestures) {
      if (g.freeWorst > FRAME_MS) bad.push({ size, msg: `${size} ${g.gesture}: a frame of ${g.freeWorst} ms that drew nothing (budget ${FRAME_MS})` });
      if (g.drawWorst > dm) bad.push({ size, msg: `${size} ${g.gesture}: a frame that drew a screen took ${g.drawWorst} ms (budget ${dm})` });
    }
    for (const x of r.screens) if (x.renderMs > rm) bad.push({ size, msg: `${size} ${x.screen}: render ${x.renderMs} ms (budget ${rm})` });
  }
  return bad;
}

(async () => {
  const srv = http.createServer((q, res) => {
    const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[f.split('.').pop()] || 'application/octet-stream' }); res.end(fs.readFileSync(f));
  }).listen(0);
  const url = `http://localhost:${srv.address().port}/index.html`;
  const browser = await pw.chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME, args: ['--no-sandbox'] } : {});
  const seed = JSON.stringify(heavySeed()), all = {};
  for (const size of process.env.SIZE ? [process.env.SIZE] : Object.keys(SIZES)) {
    const r = await run(browser, size, seed, url);
    all[size] = r;
    console.log(`\n${size}, ${SIZES[size].width} x ${SIZES[size].height}, CPU slowed 4x: screens (ms; frames of a finger's scroll)`);
    console.table(r.screens);
    console.log(`${size}: gestures (frames while the finger moves, then in the 700 ms after it lifts)`);
    console.table(r.gestures);
  }
  if (process.env.PROFILE_OUT) fs.writeFileSync(process.env.PROFILE_OUT, JSON.stringify(all, null, 1));
  // CHECK=1: the frame-time check. While a finger moves something, at most one frame may be slow (the one in which
  // the pager lays out the page beside this one, as the finger lands), none may take over 100 ms, and the browser may
  // lay the page out at most twice. A gesture that draws a screen while the finger is down (+ held, the tab bar's
  // slide, a peek, a save just before a drag) may spend a slow frame, of up to 150 ms, on each screen it draws, and
  // one more for the idle work a drawing schedules (the ambient tint, the step check: depth.js depthAfter).
  if (process.env.CHECK) {
    const bad = [];
    for (const [size, r] of Object.entries(all)) for (const g of r.gestures) {
      const ok = g.draws ? g.dragSlow <= g.renders + 1 && g.dragWorst <= 150 : g.dragSlow <= 1 && g.dragWorst <= 100 && g.dragLayouts <= 2;
      if (!ok) bad.push(`${size} ${g.gesture}: ${g.dragSlow} slow frames, worst ${g.dragWorst} ms, ${g.dragLayouts} layouts, ${g.renders} screens drawn while the finger moved`);
    }
    if (bad.length) { console.log('\nFrame-time check failed:\n  ' + bad.join('\n  ')); process.exitCode = 1; } else console.log('\nFrame-time check: every gesture kept up with the finger.');
  }
  // BUDGET=1: the speed budgets (overBudget, above).
  if (process.env.BUDGET) {
    let bad = overBudget(all);
    // Noise on a busy machine only ever adds time, so a size with anything over budget is measured up to twice more and
    // each number judged on the best run: something that is really slow is slow every time. (One retry was not enough on
    // GitHub's shared machines: the tablet's Tap + for Log ranged from 17 to 133 ms on the same code.)
    for (let pass = 1; pass <= 2 && bad.length; pass++, bad = overBudget(all)) for (const size of new Set(bad.map(x => x.size))) {
      console.log(`\n${size}: over budget, measuring again (${pass} of 2)`);
      const again = await run(browser, size, seed, url);
      for (const x of all[size].screens) { const y = again.screens.find(z => z.screen === x.screen); if (y && y.renderMs < x.renderMs) x.renderMs = y.renderMs; }
      for (const g of all[size].gestures) { const y = again.gestures.find(z => z.gesture === g.gesture); if (y) { g.freeWorst = Math.min(g.freeWorst, y.freeWorst); g.drawWorst = Math.min(g.drawWorst, y.drawWorst); } }
    }
    if (bad.length) { console.log('\nSpeed budget failed:\n  ' + bad.map(x => x.msg).join('\n  ')); process.exitCode = 1; } else console.log('\nSpeed budget: every screen and gesture within budget.');
  }
  await browser.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
