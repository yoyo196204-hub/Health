// Where the time goes: node test/profile.js. Opens the app in Chromium at the size of a OnePlus Nord CE 5
// (412 x 915 CSS px) with the processor slowed 4x, on a year of data, and for each screen reports how long the
// render takes, the longest task, how many layouts and style recalculations it caused, and the frames a
// scroll drops. PROFILE_OUT=file.json keeps the numbers; TRACE=dir keeps a Chrome trace per screen.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { seedV3 } = require('./seed.js');
const root = path.join(__dirname, '..');
const pw = require('playwright');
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
  return S;
}

(async () => {
  const srv = http.createServer((q, res) => {
    const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[f.split('.').pop()] || 'application/octet-stream' }); res.end(fs.readFileSync(f));
  }).listen(0);
  const url = `http://localhost:${srv.address().port}/index.html`;
  const browser = await pw.chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: +(process.env.W || 412), height: +(process.env.H || 915) }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const page = await ctx.newPage(), cdp = await ctx.newCDPSession(page);
  const seed = JSON.stringify(heavySeed());
  await page.addInitScript(s => {
    if (!localStorage.getItem('health.v1')) localStorage.setItem('health.v1', s);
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
    render = function () { const t = performance.now(); orig.apply(this, arguments); window.__R.push(performance.now() - t); };
  });
  const metric = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]));
  const screens = [['today', 'Today'], ['food', 'Food'], ['recovery-rec', 'Heart · Recovery'], ['recovery-sleep', 'Heart · Sleep'], ['recovery-cardio', 'Heart · Cardio'],
    ['review-energy', 'Insights · Energy'], ['review-body', 'Insights · Body'], ['review-long', 'Insights · Long game'], ['review-links', 'Insights · Links'],
    ['strap-live', 'Strap · Live'], ['strap-sessions', 'Strap · Sessions'], ['strap-trends', 'Strap · Trends'], ['strap-cal', 'Strap · Calibrate'], ['watch', 'Watch']];
  const out = [];
  for (const [hash, name] of screens) {
    await page.evaluate(() => { location.hash = 'me'; });
    await page.waitForTimeout(400);
    if (process.env.TRACE) await page.context().browser().startTracing(page, { path: path.join(process.env.TRACE, hash + '.json'), screenshots: false });
    await page.evaluate(() => { window.__R = []; window.__LT = []; });
    const m0 = await metric();
    const t0 = Date.now();
    // The time from the tap to the first frame that shows the new screen.
    const toFrame = await page.evaluate(h => new Promise(res => { const t = performance.now(); location.hash = h; requestAnimationFrame(() => requestAnimationFrame(() => res(performance.now() - t))); }), hash);
    await page.waitForTimeout(700);
    const m1 = await metric();
    // Scroll by finger, frame by frame, and count the frames that took longer than two refreshes.
    const frames = await page.evaluate(() => new Promise(res => {
      const H = document.documentElement.scrollHeight - innerHeight, gaps = []; let last = performance.now(), y = 0;
      const step = now => { gaps.push(now - last); last = now; y += 24; scrollTo(0, y); if (y < Math.min(H, 2400)) requestAnimationFrame(step); else res(gaps.slice(1)); };
      requestAnimationFrame(step);
    }));
    const m2 = await metric();
    if (process.env.TRACE) await page.context().browser().stopTracing();
    const R = await page.evaluate(() => window.__R), LT = await page.evaluate(() => window.__LT);
    out.push({ screen: name, toFrame: Math.round(toFrame), renders: R.length, renderMs: Math.round(R.reduce((a, b) => a + b, 0)), longest: Math.round(Math.max(0, ...LT)),
      layouts: m1.LayoutCount - m0.LayoutCount, styles: m1.RecalcStyleCount - m0.RecalcStyleCount, nodes: m1.Nodes,
      scrollFrames: frames.length, slowFrames: frames.filter(g => g > 34).length, worstFrame: Math.round(Math.max(0, ...frames)), scrollLayouts: m2.LayoutCount - m1.LayoutCount });
    void t0;
  }
  // An action: adding a food on Today (a save, then a render of the same screen).
  await page.evaluate(() => { location.hash = 'today'; }); await page.waitForTimeout(600);
  const act = await page.evaluate(() => { const t = performance.now(); save(); render(); return performance.now() - t; });
  out.push({ screen: 'Today · save + render', toFrame: Math.round(act) });
  const sv = await page.evaluate(() => { const t = performance.now(); save(); return performance.now() - t; });
  out.push({ screen: 'save() alone', toFrame: Math.round(sv) });
  // Where an action's time goes: a CPU profile of save + render on each main tab, by self time per function.
  if (process.env.CPU) {
    await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
    for (const h of process.env.CPU.split(',')) {
      await page.evaluate(x => { location.hash = x; }, h); await page.waitForTimeout(600);
      await cdp.send('Profiler.start');
      await page.evaluate(() => { for (let i = 0; i < 3; i++) { save(); render(); } });
      const { profile } = await cdp.send('Profiler.stop');
      const self = {}, byId = new Map(profile.nodes.map(n => [n.id, n])), dt = profile.timeDeltas;
      profile.samples.forEach((id, i) => { const n = byId.get(id), f = n.callFrame, k = `${f.functionName || '(anon)'} ${f.url.split('/').pop().split('?')[0]}:${f.lineNumber + 1}`; self[k] = (self[k] || 0) + (dt[i] || 0) / 1000; });
      console.log(`\n${h}: top self time over 3 × save + render (ms, CPU slowed 4x)`);
      console.log(Object.entries(self).sort((a, b) => b[1] - a[1]).slice(0, 18).map(([k, v]) => `${v.toFixed(1).padStart(7)}  ${k}`).join('\n'));
    }
  }
  console.table(out);
  if (process.env.PROFILE_OUT) fs.writeFileSync(process.env.PROFILE_OUT, JSON.stringify(out, null, 1));
  await browser.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
