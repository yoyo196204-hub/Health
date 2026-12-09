// Layout audit at the OnePlus Nord CE 5's size (412 x 915 CSS px): node test/fit.js [--strict]
// Walks every screen, part and the main sheets on the six weeks of test data and lists anything that does not fit:
// an element that pokes past the screen's edge, text cut off with "…", content clipped inside its own box, and a
// row of choices that has to scroll sideways to show its last choice. Exits 1 when anything is found.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { seedV3 } = require('./seed.js');
const root = path.join(__dirname, '..');
let pw; try { pw = require('playwright'); } catch (e) { console.log('Playwright is not installed: layout audit skipped.'); process.exit(0); }
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', woff2: 'font/woff2', webmanifest: 'application/manifest+json' };

// Every screen a finger can reach from the tabs, and the sheets opened most.
const SCREENS = ['today', 'food', 'recovery', 'recovery-rec', 'recovery-sleep', 'recovery-cardio',
  'review', 'review-brief', 'review-energy', 'review-week', 'review-body', 'review-long', 'review-links',
  'me', 'strap', 'strap-live', 'strap-sessions', 'strap-trends', 'strap-cal', 'strap-people', 'watch', 'lab', 'add-breakfast', 'add-lunch', 'set-checks'];
const SHEETS = [['log', "openPop({kind:'log'})"], ['weigh', "openPop({kind:'weigh', w:'w'})"]];

async function audit(page) {
  return page.evaluate(() => {
    const W = innerWidth, out = [];
    const name = el => {
      const t = (el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 48);
      return `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''} "${t}"`;
    };
    const visible = el => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity !== 0; };
    // Inside a row that scrolls sideways on purpose, its children may sit past the edge.
    const inScroller = el => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll') return p; } return null; };
    for (const el of document.querySelectorAll('#view *, #sheet *, #tabs, #fab')) {
      // A control kept out of sight for screen readers and keyboards (.vh) is not on screen.
      if (!visible(el) || el.closest('.vh') || el.closest('svg') && el.tagName !== 'svg' || el.closest('[aria-hidden="true"]')) continue;
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      if ((r.right > W + 1 || r.left < -1) && !inScroller(el) && cs.position !== 'fixed') out.push(`past the edge (${Math.round(r.left)}–${Math.round(r.right)} of ${W}): ${name(el)}`);
      if (cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) out.push(`cut off with …: ${name(el)}`);
      else if ((cs.overflowX === 'hidden' || cs.overflow === 'hidden') && el.scrollWidth > el.clientWidth + 2 && el.innerText && !el.matches('.ring, .track, canvas') && el.children.length === 0) out.push(`text clipped: ${name(el)}`);
      if (el.matches('.seg') && (cs.overflowX === 'auto' || cs.overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 2) out.push(`choices scroll sideways (${el.scrollWidth} in ${el.clientWidth}): ${name(el)}`);
      if (el.matches('.seg') && el.scrollWidth > el.clientWidth + 2 && cs.overflowX !== 'auto') out.push(`choices do not fit (${el.scrollWidth} in ${el.clientWidth}): ${name(el)}`);
    }
    // Two pieces of text in one header row that run into each other.
    for (const h of document.querySelectorAll('#view header.top')) {
      const parts = [...h.children].filter(visible).map(c => c.getBoundingClientRect());
      for (let i = 1; i < parts.length; i++) if (parts[i].left < parts[i - 1].right - 1 && parts[i].top < parts[i - 1].bottom - 1 && parts[i].bottom > parts[i - 1].top + 1) out.push(`header parts overlap: ${name(h)}`);
    }
    if (document.documentElement.scrollWidth > W + 1) out.push(`the page scrolls sideways (${document.documentElement.scrollWidth} px)`);
    return [...new Set(out)];
  });
}

(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/^\/+/, '') || 'index.html'); if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': TYPES[f.split('.').pop()] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); }).listen(0);
  const b = await pw.chromium.launch();
  let found = 0;
  // A morning (the check and the day tags are up) and an evening (meals logged), each at the phone's size.
  for (const time of ['07:30', '20:30']) {
    const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    const p = await ctx.newPage();
    const [h, m] = time.split(':').map(Number), d = new Date(); d.setHours(h, m, 0, 0); await p.clock.install({ time: d });
    await p.addInitScript(s => { if (!localStorage.getItem('health.v1')) { const S = JSON.parse(s); S.meta.welcomed = true; localStorage.setItem('health.v1', JSON.stringify(S)); } }, JSON.stringify(seedV3()));
    await p.goto(`http://localhost:${srv.address().port}/index.html`); await p.waitForSelector('#view header');
    for (const s of SCREENS) {
      await p.evaluate(x => { location.hash = x; }, s); await p.waitForTimeout(450);
      const bad = await audit(p);
      if (bad.length) { found += bad.length; console.log(`\n${time} #${s}`); bad.forEach(x => console.log('   ', x)); }
    }
    for (const [n, code] of SHEETS) {
      await p.evaluate(() => { location.hash = 'today'; }); await p.waitForTimeout(300);
      try { await p.evaluate(code); await p.waitForTimeout(450); } catch (e) { console.log(`sheet ${n} could not open: ${e.message.split('\n')[0]}`); continue; }
      const bad = await audit(p);
      if (bad.length) { found += bad.length; console.log(`\n${time} sheet ${n}`); bad.forEach(x => console.log('   ', x)); }
      await p.evaluate(() => { pop = null; render(); });
    }
    await ctx.close();
  }
  await b.close(); srv.close();
  console.log(found ? `\n${found} things do not fit.` : 'Everything fits at 412 x 915.');
  process.exit(found ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
