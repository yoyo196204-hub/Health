// Layout audit over every size the app runs at: node test/fit.js   (ONLY=pad,landscape to pick sizes; TIME=07:30 one time)
// Walks every screen, part, settings page and the main sheets on the six weeks of test data, at each size below, in a
// morning (the check and the day tags are up) and an evening (meals logged), and lists anything that does not fit:
// - an element that pokes past the screen's edge, or a page that scrolls sideways;
// - text cut off with "…", or clipped inside its own box;
// - a row of choices that has to scroll sideways to show its last choice;
// - two parts of a header row running into each other;
// - on a wide screen, dead space: a card far wider than what is in it (content covering under 40% of its width, or one
//   empty stretch over half of it; a card under 90 px tall is a row and is left alone), and columns whose bottoms end more
//   than a quarter of the screen's height apart when moving the last card across would even them;
// - on Today at a wide size (the dashboard): a card with more than 110 px of empty space above and below its content, text
//   that spills out of its card, and a missing card (the rings, Next, the four live tiles; in the evening the close card).
// The evening (22:00, with evening mode on, light and dark) is drawn too, on Today only.
// Exits 1 when anything is found.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { seedV3 } = require('./seed.js');
const root = path.join(__dirname, '..');
let pw; try { pw = require('playwright'); } catch (e) { try { pw = require('playwright-core'); } catch (e2) { console.log('Playwright is not installed: layout audit skipped.'); process.exit(process.env.CI ? 1 : 0); } }
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', woff2: 'font/woff2', webmanifest: 'application/manifest+json' };

// The sizes: the narrowest phones, the OnePlus Nord CE 5 (412 × 915) as it comes and with the phone's font size turned
// up (the app follows it up to 1.3×, size.js), a phone on its side, and the OnePlus Pad 3 both ways up.
const SIZES = [
  { id: 'phone320', name: '320 × 700', w: 320, h: 700 },
  { id: 'phone360', name: '360 × 800', w: 360, h: 800 },
  { id: 'phone412', name: '412 × 915', w: 412, h: 915 },
  { id: 'text130', name: '412 × 915, text 1.3×', w: 412, h: 915, ts: 1.3 },
  { id: 'landscape', name: 'phone on its side 915 × 412', w: 915, h: 412 },
  { id: 'tabland', name: 'tablet 1280 × 800', w: 1280, h: 800 },
  { id: 'tabup', name: 'tablet upright 800 × 1280', w: 800, h: 1280 },
  { id: 'padup', name: 'Pad 3 upright 1000 × 1413', w: 1000, h: 1413 },
  { id: 'pad', name: 'Pad 3 landscape 1413 × 1000', w: 1413, h: 1000 },
];

// Every screen a finger can reach from the tabs, the settings pages, and the sheets opened most.
const SCREENS = ['today', 'food', 'recovery', 'recovery-rec', 'recovery-sleep', 'recovery-cardio',
  'review', 'review-brief', 'review-energy', 'review-week', 'review-body', 'review-long', 'review-links', 'review-tests',
  'me', 'strap', 'strap-live', 'strap-sessions', 'strap-trends', 'strap-cal', 'strap-people', 'watch', 'lab', 'add-breakfast', 'add-lunch',
  'set-goal', 'set-train', 'set-profile', 'set-sources', 'set-records', 'set-checks', 'set-data', 'set-remind', 'set-feel', 'set-update', 'set-evid', 'set-usage',
  'day', 'day-yesterday'];
const SHEETS = [['log', "openPop({kind:'log'})"], ['weigh', "openPop({kind:'weigh', w:'w'})"]];

async function audit(page) {
  return page.evaluate(() => {
    const W = innerWidth, H = innerHeight, out = [];
    const name = el => {
      const t = (el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 48);
      return `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''} "${t}"`;
    };
    const visible = el => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity !== 0; };
    // Inside a row that scrolls sideways on purpose, its children may sit past the edge.
    const inScroller = el => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll') return p; } return null; };
    for (const el of document.querySelectorAll('#view *, #sheet *, #tabs, #fab')) {
      // A control kept out of sight for screen readers and keyboards (.vh) is not on screen.
      if (!visible(el) || el.closest('.vh') || el.closest('svg') && el.tagName !== 'svg' || el.closest('[aria-hidden="true"]')) continue;
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      if ((r.right > W + 1 || r.left < -1) && !inScroller(el) && cs.position !== 'fixed' && !el.closest('.sheet.leaving')) out.push(`past the edge (${Math.round(r.left)}–${Math.round(r.right)} of ${W}): ${name(el)}`);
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

    // ---- Today as a dashboard (wide only): nothing stretched empty, nothing spilling, nothing missing ----
    if (W >= 900 && location.hash === '#today' && document.body.classList.contains('dash')) {
      const eve = document.documentElement.classList.contains('evening');
      for (const sel of eve ? ['.hero .trio', '.hero .nextcard', '.close'] : ['.hero .trio', '.hero .nextcard', '.live .lt']) {
        const n = document.querySelectorAll(sel).length;
        if (!n || ![...document.querySelectorAll(sel)].every(visible)) out.push(`Today card missing or hidden: ${sel}`);
        if (sel === '.live .lt' && n !== 4) out.push(`Today shows ${n} live tiles, not 4`);
      }
      if (eve && document.querySelector('#view > .nowlist, #view > .live, #view > .insight')) out.push('evening Today still shows a noisy card');
      const cards = [...document.querySelectorAll('#view > .card, #view > .block, #view > .live > .card, #view > .hero > *, #view > .duo > .card, #view > .close')].filter(visible);
      for (const c of cards) {
        const cr = c.getBoundingClientRect();
        let top = Infinity, bot = -Infinity;
        for (const el of c.querySelectorAll('*')) {
          if (!visible(el) || el.closest('svg') && el.tagName !== 'svg') continue;
          const ecs = getComputedStyle(el), text = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
          const filled = !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(ecs.backgroundColor);
          if (!text && !filled && !el.matches('svg, canvas, img, button, input, .ring, .bar, .track, .lbar, .lweek')) continue;
          let r = el.getBoundingClientRect();
          if (text) {
            const rg = document.createRange(); rg.selectNodeContents(el); const rr = rg.getBoundingClientRect();
            if (rr.width) {
              r = rr;
              if (rr.right > cr.right + 1 || rr.left < cr.left - 1 || rr.bottom > cr.bottom + 1) out.push(`text spills out of its card: ${name(el)} in ${name(c)}`);
            }
          }
          top = Math.min(top, r.top); bot = Math.max(bot, r.bottom);
        }
        if (cr.height > 90 && bot > top) {
          const empty = (top - cr.top) + (cr.bottom - bot) - 32;
          if (empty > 110) out.push(`card stretched empty: ${Math.round(empty)} px of room above and below its content: ${name(c)}`);
        }
      }
    }

    // ---- dead space, on wide screens only (a phone's cards are as wide as the screen by design) ----
    if (W >= 900 && document.body.classList.contains('dash')) {
      const cards = [...document.querySelectorAll('#view > :is(.card, .block, .nextcard, .group, .duo, section), #view > .dzone > *')].filter(visible);
      for (const c of cards) {
        const cr = c.getBoundingClientRect();
        if (cr.width < 520 || cr.height < 90) continue;   // a one-line row with its arrow at the end is a row, not an area
        // What is drawn inside: text, pictures, controls. Projected onto the card's width.
        const spans = [];
        for (const el of c.querySelectorAll('*')) {
          if (!visible(el) || el.closest('svg') && el.tagName !== 'svg') continue;
          const ecs = getComputedStyle(el), filled = !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(ecs.backgroundColor);
          const own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) || filled || el.matches('svg, canvas, img, button, input, select, .ring, .bar, .track, .chart, .spark');
          if (!own) continue;
          const r = el.getBoundingClientRect();
          // A text element's box can be far wider than its words.
          let L = r.left, R = r.right;
          if (!filled && !el.matches('svg, canvas, img, input, select, .ring, .bar, .track, .chart, .spark')) {
            const rg = document.createRange(); rg.selectNodeContents(el); const rr = rg.getBoundingClientRect();
            if (rr.width) { L = Math.max(L, rr.left); R = Math.min(R, rr.right); }
          }
          spans.push([Math.max(L, cr.left), Math.min(R, cr.right)]);
        }
        if (!spans.length) continue;
        spans.sort((a, b) => a[0] - b[0]);
        let cover = 0, gap = 0, end = cr.left + 16;
        for (const [a, b] of spans) { if (a > end) gap = Math.max(gap, a - end); if (b > end) { cover += b - Math.max(a, end); end = b; } }
        gap = Math.max(gap, cr.right - 16 - end);
        const inner = cr.width - 32;
        if (cover / inner < 0.4) out.push(`dead space: content covers ${Math.round(cover / inner * 100)}% of a ${Math.round(cr.width)} px card: ${name(c)}`);
        else if (gap / inner > 0.5) out.push(`dead space: an empty stretch of ${Math.round(gap)} px in a ${Math.round(cr.width)} px card: ${name(c)}`);
      }
      // Columns: where each one ends. Items side by side (same top, different left) are in different columns.
      const items = [...document.querySelectorAll('#view > *, #view > .dzone > *')].filter(e => visible(e) && !e.matches('.dzone') && getComputedStyle(e).columnSpan !== 'all' && getComputedStyle(e).position !== 'absolute');
      const cols = new Map();
      for (const e of items) {
        const r = e.getBoundingClientRect();
        if (r.width > W * 0.7) continue;
        const k = Math.round(r.left / 40), c = cols.get(k) || { end: 0, last: 0 };
        if (r.bottom + scrollY >= c.end) { c.end = r.bottom + scrollY; c.last = r.height; }
        cols.set(k, c);
      }
      if (cols.size > 1) {
        const cs = [...cols.values()].sort((a, b) => a.end - b.end), lo = cs[0], hi = cs[cs.length - 1], d = hi.end - lo.end;
        // Only an uneven end that a better placement would fix: the taller column's last card would fit the gap.
        if (d > H * 0.25 && Math.abs(d - 2 * hi.last) < d) out.push(`columns end ${Math.round(d)} px apart (over a quarter of the screen's height)`);
      }
    }
    return [...new Set(out)];
  });
}

(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/^\/+/, '') || 'index.html'); if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': TYPES[f.split('.').pop()] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); }).listen(0);
  const b = await pw.chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME, args: ['--no-sandbox'] } : {});
  const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
  const times = process.env.TIME ? [process.env.TIME] : ['07:30', '20:30', '22:00', '22:00 dark'];
  const runs = SIZES.filter(s => !only || only.includes(s.id)).flatMap(s => times.map(t => [s, t]));
  const report = [];
  const one = async ([size, when]) => {
    // '22:00' is the evening with evening mode on (Today only); ' dark' draws it with the phone dark.
    const [time, dark] = when.split(' '), eve = time >= '21:00';
    const ctx = await b.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.w < 900, hasTouch: true, reducedMotion: 'reduce', colorScheme: dark ? 'dark' : 'light' });
    const p = await ctx.newPage(), lines = [];
    const [h, m] = time.split(':').map(Number), d = new Date(); d.setHours(h, m, 0, 0); await p.clock.install({ time: d });
    await p.addInitScript(([s, ts, ev]) => {
      if (ts) self.HEALTH_TS = ts;
      if (!localStorage.getItem('health.v1')) { const S = JSON.parse(s); S.meta.welcomed = true; if (ev) S.settings = { ...S.settings, evening: '21' }; localStorage.setItem('health.v1', JSON.stringify(S)); }
    }, [JSON.stringify(seedV3()), size.ts || 0, eve]);
    await p.goto(`http://localhost:${srv.address().port}/index.html`); await p.waitForSelector('#view header');
    const check = async label => { const bad = await audit(p); if (bad.length) lines.push(`\n${size.name} · ${when} · ${label}`, ...bad.map(x => '    ' + x)); return bad.length; };
    let n = 0;
    for (const s of eve ? ['today'] : SCREENS) {
      // The day's timeline: today, and yesterday (the six weeks of data end there), by its date.
      const hash = s === 'day-yesterday' ? 'day-' + (() => { const y = new Date(d); y.setDate(y.getDate() - 1); return `${y.getFullYear()}${String(y.getMonth() + 1).padStart(2, '0')}${String(y.getDate()).padStart(2, '0')}`; })() : s;
      await p.evaluate(x => { location.hash = x; }, hash); await p.waitForTimeout(400);
      n += await check('#' + s);
    }
    for (const [nm, code] of eve ? [] : SHEETS) {
      await p.evaluate(() => { location.hash = 'today'; }); await p.waitForTimeout(300);
      try { await p.evaluate(code); await p.waitForTimeout(400); } catch (e) { lines.push(`sheet ${nm} could not open: ${e.message.split('\n')[0]}`); n++; continue; }
      n += await check('sheet ' + nm);
      await p.evaluate(() => { pop = null; render(); });
    }
    await ctx.close();
    report.push([size.id + when, lines]);
    return n;
  };
  // A few sizes at a time: each is its own browser tab.
  let found = 0;
  for (let i = 0; i < runs.length; i += 4) found += (await Promise.all(runs.slice(i, i + 4).map(one))).reduce((a, x) => a + x, 0);
  report.sort((a, b) => runs.findIndex(r => r[0].id + r[1] === a[0]) - runs.findIndex(r => r[0].id + r[1] === b[0])).forEach(([, l]) => l.forEach(x => console.log(x)));
  await b.close(); srv.close();
  console.log(found ? `\n${found} things do not fit.` : `Everything fits at ${SIZES.filter(s => !only || only.includes(s.id)).length} sizes.`);
  process.exit(found ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
