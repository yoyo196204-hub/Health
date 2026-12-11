// The word budget: node test/copy.js. Draws every screen on the six weeks of test data at phone size and counts the
// words a person can see in each card: a heading of at most 6 words, a body of at most 25. Anything longer belongs in
// the card's evidence sheet ("Why", "How"), not on the screen. test/copy-baseline.json lists the cards still over budget
// and how far; a card may not grow past it, a new card may not go over, and the total may not rise.
// UPDATE=1 node test/copy.js writes the baseline from what the screens show now (only ever to tighten it).
// Needs Playwright, like test/browser.js.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { seedV3 } = require('./seed.js');
const root = path.join(__dirname, '..'), BASE = path.join(__dirname, 'copy-baseline.json');
let pw; try { pw = require('playwright'); } catch (e) { try { pw = require('playwright-core'); } catch (e2) { console.log('Playwright is not installed: copy test skipped.'); process.exit(process.env.CI ? 1 : 0); } }
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', woff2: 'font/woff2', webmanifest: 'application/manifest+json' };
const HEAD = 6, BODY = 25;
// A fixed day, so the counts do not move with the weekday the test runs on.
const DAY = [2026, 11, 8];
const RUNS = [
  ['07:30', ['today', 'food', 'recovery-rec', 'recovery-sleep', 'recovery-cardio', 'review-brief', 'review-energy', 'review-week', 'review-body', 'review-long', 'review-links', 'review-tests', 'me',
    'set-goal', 'set-train', 'set-profile', 'set-sources', 'set-data', 'set-remind', 'set-feel', 'set-records', 'set-update', 'set-checks',
    'strap-live', 'strap-sessions', 'strap-trends', 'strap-cal', 'strap-people', 'lab-breathe', 'lab-rf', 'lab-ortho', 'watch', 'day', 'day-20261207']],
  ['13:00', ['today']],
  ['21:00', ['today']],
];

(async () => {
  const srv = http.createServer((q, r) => {
    const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': TYPES[f.split('.').pop()] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
  }).listen(0);
  const browser = await pw.chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME, args: ['--no-sandbox'] } : {});
  const found = {};
  for (const [time, hashes] of RUNS) {
    const [h, m] = time.split(':').map(Number), now = new Date(DAY[0], DAY[1], DAY[2], h, m);
    const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    const p = await ctx.newPage();
    await p.clock.install({ time: now });
    await p.addInitScript(([s, eve]) => { if (!localStorage.getItem('health.v1')) { const S = JSON.parse(s); S.meta.welcomed = true; S.settings = { ...S.settings, evening: eve ? '21' : 'off' }; localStorage.setItem('health.v1', JSON.stringify(S)); localStorage.setItem('health.gesthint2', '1'); } }, [JSON.stringify(seedV3(now)), h >= 21]);
    await p.goto(`http://localhost:${srv.address().port}/index.html`); await p.waitForSelector('#view header');
    for (const hash of hashes) {
      await p.evaluate(x => { location.hash = x; }, hash); await p.waitForTimeout(400);
      const cards = await p.evaluate(count);
      for (const c of cards) found[`${hash}${time === '07:30' ? '' : '@' + time} › ${c.key}`] = c;
    }
    await ctx.close();
  }
  await browser.close(); srv.close();

  if (process.env.DUMP) fs.writeFileSync(process.env.DUMP, JSON.stringify(found));   // DUMP=file: every card's counts, to compare two versions
  const total = Object.values(found).reduce((n, c) => n + c.head + c.body, 0);
  const over = Object.fromEntries(Object.entries(found).filter(([, c]) => c.head > HEAD || c.body > BODY).map(([k, c]) => [k, { head: c.head, body: c.body }]));
  if (process.env.UPDATE) {
    const was = fs.existsSync(BASE) ? JSON.parse(fs.readFileSync(BASE, 'utf8')) : null;
    fs.writeFileSync(BASE, JSON.stringify({ note: 'Cards still over the word budget (heading 6, body 25) and how far. Only ever tighten: UPDATE=1 node test/copy.js.', first: was?.first ?? total, total, over }, null, 1) + '\n');
    console.log(`Baseline written: ${Object.keys(over).length} cards over budget, ${total} words on screen${was ? ` (first ${was.first})` : ''}.`);
    return;
  }
  const B = JSON.parse(fs.readFileSync(BASE, 'utf8')), bad = [];
  for (const [k, c] of Object.entries(over)) {
    const allow = B.over[k] || { head: HEAD, body: BODY };
    if (c.head > Math.max(HEAD, allow.head)) bad.push(`${k}: heading of ${c.head} words (allowed ${Math.max(HEAD, allow.head)})`);
    if (c.body > Math.max(BODY, allow.body)) bad.push(`${k}: ${c.body} words (allowed ${Math.max(BODY, allow.body)}): "${found[k].text.slice(0, 160)}…"`);
  }
  if (total > B.total) bad.push(`${total} words on screen in all, more than the baseline's ${B.total}`);
  if (process.env.VERBOSE) for (const [k, c] of Object.entries(found).sort((a, b) => b[1].body - a[1].body)) if (c.body > BODY || c.head > HEAD) console.log(String(c.body).padStart(4), String(c.head).padStart(3), k, process.env.VERBOSE > 1 ? "\n      " + c.text : "");
  console.log(`${Object.keys(found).length} cards on ${RUNS.reduce((n, r) => n + r[1].length, 0)} screens: ${total} words (first baseline ${B.first}, ${Math.round((1 - total / B.first) * 100)}% fewer); ${Object.keys(over).length} over budget.`);
  if (bad.length) { console.log('Over the word budget:\n  ' + bad.join('\n  ')); process.exit(1); }
  console.log('ok    every card within its word budget');
})().catch(e => { console.error(e); process.exit(1); });

// In the page: each card's visible words, heading and body apart. A card inside another counts on its own. Words are
// what a person reads as copy: data tables, charts, form controls and lists of records are not counted; button and
// link labels are.
function count() {
  const SKIP = '.vh, header, nav.mgrid, table, svg, canvas, select, input, textarea, ul.list, .stats, .wk, .mnumg, .num, .jumps, .chips, .seg, .subnav, .subnav2, script, style';
  const cards = [...document.querySelectorAll('#view .card, #view .block')];
  const seen = el => el.checkVisibility ? el.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true }) : !!el.getClientRects().length;
  const words = s => (s.match(/\S+/g) || []).filter(w => /\p{L}/u.test(w)).length;
  // Words outside any card (loose paragraphs on a page) count as one more card per screen, under the same budget.
  const loose = { head: '', body: '' };
  const lw = document.createTreeWalker(document.querySelector('#view'), NodeFilter.SHOW_TEXT);
  for (let n; (n = lw.nextNode());) {
    const el = n.parentElement;
    if (!el || el.closest('.card, .block') || el.closest(SKIP) || !seen(el)) continue;
    const d = el.closest('details'); if (d && !d.open && !el.closest('summary')) continue;
    if (el.closest('h2, h3')) loose.head += ' ' + n.textContent; else loose.body += ' ' + n.textContent;
  }
  const keys = {};
  const out = cards.map(card => {
    let head = '', body = '';
    const walk = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
    for (let n; (n = walk.nextNode());) {
      const el = n.parentElement;
      if (!el || el.closest('.card, .block') !== card || el.closest(SKIP) || !seen(el)) continue;
      // A closed <details> shows only its summary.
      const d = el.closest('details'); if (d && !d.open && !el.closest('summary')) continue;
      if (el.closest('.mh h2, h2, h3') && !head) head = '\u0000';
      if (el.closest('.mh, h2, h3')) head += ' ' + n.textContent; else body += ' ' + n.textContent;
    }
    head = head.replace('\u0000', '').trim(); body = body.replace(/\s+/g, ' ').trim();
    const h2 = card.querySelector('h2, h3')?.textContent.trim();
    const key = (card.id || '') + (h2 ? ' ' + h2.replace(/[\d,.:±–-]+/g, '#').replace(/\s+/g, ' ').slice(0, 40) : ` [${[...card.classList].join('.')}]`);
    const k = key.trim(); keys[k] = (keys[k] || 0) + 1;
    return { key: keys[k] > 1 ? `${k} (${keys[k]})` : k, head: words(head), body: words(body), text: body };
  });
  const lb = loose.body.replace(/\s+/g, ' ').trim();
  if (words(lb) + words(loose.head)) out.push({ key: '(outside cards)', head: 0, body: words(lb) + words(loose.head), text: lb });
  return out;
}
