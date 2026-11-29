// How long a strap packet takes to reach the screen, at 4x CPU throttling (about a mid-range phone): node test/lag.js
// From the moment the page receives the packet (as Android hands it over) to the frame that shows it. 25 packets per
// screen, at random moments, so some land just after a paint.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const { seedV3 } = require('./seed.js');
const pw = require('playwright');
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', woff2: 'font/woff2' };
(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/^\/+/, '') || 'index.html'); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': TYPES[f.split('.').pop()] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); }).listen(0);
  const b = await pw.chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
  const p = await ctx.newPage();
  // Pixel-class phone CPU is roughly 4x slower than this container's: throttle to see it.
  const cdp = await ctx.newCDPSession(p); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await p.addInitScript(s => { if (!localStorage.getItem('health.v1')) { const S = JSON.parse(s); S.meta.welcomed = true; localStorage.setItem('health.v1', JSON.stringify(S)); } }, JSON.stringify(seedV3()));
  await p.goto(`http://localhost:${srv.address().port}/index.html`); await p.waitForSelector('#view header');
  for (const [hash, mode] of [['strap-live', null], ['strap-live', 'workout'], ['lab-live', 'live']]) {
    await p.evaluate(x => { location.hash = x; }, hash); await p.waitForTimeout(400);
    const res = await p.evaluate(async (mode) => {
      HR.beats = []; HR.pk = []; NEV.ble({ state: 'connected', name: 'H9', id: 'x' });
      let t = Date.now() - 600000; const now0 = Date.now();
      for (let i = 0; t < now0; i++) { const rr = 800 + 50 * Math.sin(i / 2.3); t += rr; HR.beats.push([t, rr]); }
      if (mode === 'workout') hrStart('workout'); else if (mode === 'live') { const b = document.querySelector('[data-act="labgo"][data-k="live"]'); b && b.click(); }
      await new Promise(r => setTimeout(r, 300));
      const lags = [];
      for (let i = 0; i < 25; i++) {
        await new Promise(r => setTimeout(r, 1000 * Math.random()));
        const bpm = 70 + (i % 20);
        const t0 = performance.now();
        __fromNative('hr', { t: Date.now(), v: [16 | 4 | 2, bpm, 0, 3] });
        // when the number on screen shows this packet
        await new Promise(res => { const chk = () => { const el = document.getElementById('bpm') || document.querySelector('.livemon .num'); if (HR.painted >= Date.now() - 5 || (el && el.textContent == bpm)) res(); else if (performance.now() - t0 > 3000) res(); else requestAnimationFrame(chk); }; chk(); });
        lags.push(performance.now() - t0);
      }
      hrEnd?.();
      lags.sort((a, b) => a - b);
      return { median: lags[12].toFixed(1), p90: lags[22].toFixed(1), max: lags[24].toFixed(1) };
    }, mode);
    console.log(hash, mode || 'idle', JSON.stringify(res));
  }
  await b.close(); srv.close();
})();
