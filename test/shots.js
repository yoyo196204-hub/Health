// SCEN=name seeds a scenario from test/contradict.js (extreme, fresh, sparse, …).
// Screenshots at the OnePlus Nord CE 5's size (412 x 915 CSS px; W=360 for a narrower phone; W=1413 H=1000 for the OnePlus Pad 3 in landscape): node test/shots.js DIR [hash ...].
// Each screen whole (full page) on the six weeks of test data, for checking a layout by eye.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { seedV3 } = require('./seed.js');
const root = path.join(__dirname, '..'), pw = require('playwright');
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', woff2: 'font/woff2' };
(async () => {
  const [dir, ...hashes] = process.argv.slice(2);
  fs.mkdirSync(dir, { recursive: true });
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/^\/+/, '') || 'index.html'); if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': TYPES[f.split('.').pop()] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); }).listen(0);
  const b = await pw.chromium.launch();
  const ctx = await b.newContext({ viewport: { width: +(process.env.W || 412), height: +(process.env.H || 915) }, deviceScaleFactor: +(process.env.DPR || 1), isMobile: true, hasTouch: true, reducedMotion: 'reduce', colorScheme: process.env.DARK ? 'dark' : 'light' });
  const p = await ctx.newPage();
  // TIME=07:30 draws the screens at that time of today (the morning check, the day tags, the greeting).
  if (process.env.TIME) { const [h, m] = process.env.TIME.split(':').map(Number), d = new Date(); d.setHours(h, m, 0, 0); await p.clock.install({ time: d }); }
  // SCEN=extreme|fresh|sparse|… draws a scenario from test/contradict.js instead of the six weeks.
  const at = new Date(); if (process.env.TIME) { const [h, m] = process.env.TIME.split(':').map(Number); at.setHours(h, m, 0, 0); }
  const seed = process.env.SCEN ? require('./contradict.js').make(process.env.SCEN, at, 0) : seedV3();
  // EVE=21 turns evening mode on from that hour (the seeds keep it off, so no screen depends on the time of day).
  if (process.env.EVE) seed.settings = { ...(seed.settings || {}), evening: process.env.EVE };
  await p.addInitScript(s => { if (!localStorage.getItem('health.v1')) { const S = JSON.parse(s); S.meta = S.meta || {}; S.meta.welcomed = true; localStorage.setItem('health.v1', JSON.stringify(S)); } }, JSON.stringify(seed));
  await p.goto(`http://localhost:${srv.address().port}/index.html`); await p.waitForSelector('#view header');
  for (const h of hashes.length ? hashes : ['today', 'food', 'recovery-rec', 'review-energy']) {
    await p.evaluate(x => { location.hash = x; }, h); await p.waitForTimeout(700); await p.evaluate(() => scrollTo(0, 0));
    await p.screenshot({ path: path.join(dir, h.replace(/[^\w-]/g, '_') + '.png'), fullPage: !process.env.FOLD });
  }
  await b.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
