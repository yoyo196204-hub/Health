// How tall each screen is at the OnePlus Nord CE 5's size (412 x 915 CSS px), in screens: node test/heights.js [screen…]
// The goal is one screen each, without long scrolling. Measured on the six weeks of test data, morning and evening.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { seedV3 } = require('./seed.js');
const root = path.join(__dirname, '..');
let pw; try { pw = require('playwright'); } catch (e) { console.log('Playwright is not installed: skipped.'); process.exit(0); }
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', woff2: 'font/woff2', webmanifest: 'application/manifest+json' };
const ALL = ['today', 'food', 'recovery', 'recovery-rec', 'recovery-sleep', 'recovery-cardio',
  'review', 'review-brief', 'review-energy', 'review-week', 'review-body', 'review-long', 'review-links',
  'me', 'strap', 'strap-live', 'strap-sessions', 'strap-trends', 'strap-cal', 'strap-people', 'watch', 'lab', 'add-breakfast', 'set-checks', 'strap-live+on'];
const H = 915;
(async () => {
  const only = process.argv.slice(2), SCREENS = only.length ? only : ALL;
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/^\/+/, '') || 'index.html'); if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': TYPES[f.split('.').pop()] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); }).listen(0);
  const b = await pw.chromium.launch(), rows = {};
  for (const time of ['07:30', '20:30']) {
    const ctx = await b.newContext({ viewport: { width: 412, height: H }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    const p = await ctx.newPage();
    const [h, m] = time.split(':').map(Number), d = new Date(); d.setHours(h, m, 0, 0); await p.clock.install({ time: d });
    await p.addInitScript(s => { if (!localStorage.getItem('health.v1')) { const S = JSON.parse(s); S.meta.welcomed = true; localStorage.setItem('health.v1', JSON.stringify(S)); } }, JSON.stringify(seedV3()));
    await p.goto(`http://localhost:${srv.address().port}/index.html`); await p.waitForSelector('#view header');
    for (const s of SCREENS) {
      // name+on: the same screen with a strap connected and beating (a minute of beats, as Live shows them).
      await p.evaluate(x => { location.hash = x.replace(/\+on$/, ''); }, s);
      await p.evaluate(on => {
        if (!on) { if (HR.conn === 'on') Object.assign(HR, { conn: 'idle', bpm: null }); return; }
        const now = Date.now(); HR.beats = []; for (let t = now - 60000, i = 0; t < now; i++) { const rr = 950 + 40 * Math.sin(i / 2.3); t += rr; HR.beats.push([t, rr]); }
        Object.assign(HR, { conn: 'on', name: 'Polar H9', bpm: 63, last: now, battery: 80, contact: true }); strapSupported = () => true; render();
      }, s.endsWith('+on'));
      await p.waitForTimeout(450);
      const px = await p.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body.scrollHeight, ...[...document.querySelectorAll('#view, #sheet')].map(e => e.scrollHeight)));
      (rows[s] ||= {})[time] = px;
    }
    await ctx.close();
  }
  await b.close(); srv.close();
  for (const s of SCREENS) { const r = rows[s], mx = Math.max(r['07:30'], r['20:30']); console.log(`${s.padEnd(16)} ${String(r['07:30']).padStart(5)} ${String(r['20:30']).padStart(5)} px   ${(mx / H).toFixed(2)} screens`); }
})().catch(e => { console.error(e); process.exit(1); });
