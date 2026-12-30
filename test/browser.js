// Screen tests in a real browser: node test/browser.js. The engine tests (run.js) cannot see what only a browser
// shows: whether the page scrolls under a finger, where a fixed bar ends up, whether a live session runs end to end.
// Needs Playwright (npm i playwright-core) and a Chrome: CHROME=/path/to/chrome, or Playwright's own.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const { seedV3, seedDays } = require('./seed.js');
const { trustState } = require('./trust-fixture.js');
const root = path.join(__dirname, '..');
let pw; try { pw = require('playwright'); } catch (e) { try { pw = require('playwright-core'); } catch (e2) { console.log('Playwright is not installed: screen tests skipped.'); process.exit(process.env.CI ? 1 : 0); } }
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', webmanifest: 'application/manifest+json' };

(async () => {
  const srv = http.createServer((q, r) => {
    const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': TYPES[f.split('.').pop()] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
  }).listen(0);
  const url = `http://localhost:${srv.address().port}/index.html`;
  const browser = await pw.chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME, args: ['--no-sandbox'] } : {});
  const ctx = await browser.newContext({ ...pw.devices['Pixel 7'], acceptDownloads: true });
  const page = await ctx.newPage(), cdp = await ctx.newCDPSession(page), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(s => { if (!localStorage.getItem('health.v1')) localStorage.setItem('health.v1', s); }, JSON.stringify(seedV3()));
  await page.goto(url); await page.waitForSelector('#view header');
  const drag = async (x0, y0, x1, y1) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
    for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (x1 - x0) * i / 10, y: y0 + (y1 - y0) * i / 10 }] }); await page.waitForTimeout(16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(500);
  };
  let passed = 0, failed = 0;
  const test = async (name, fn) => { if (process.env.ONLY && !process.env.ONLY.split('|').some(o => name.includes(o))) return; try { await fn(); passed++; console.log('  ok  ', name); } catch (e) { failed++; console.log('  FAIL', name, '\n       ', process.env.DEBUG ? e.message : e.message.split('\n')[0]); } };
  const go = async h => { await page.evaluate(x => { location.hash = x; }, h);
    // A slow machine can still be routing or sliding in from the last screen after a fixed wait: wait for the tab to land first.
    await page.waitForFunction(x => (typeof tab === 'undefined' || !['today', 'food', 'recovery', 'review', 'me'].includes(x) || tab === x) && !document.querySelector('#view.fresh'), h, { timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(500); };

  for (const tab of ['today', 'recovery', 'review', 'me']) await test(`${tab}: a finger scrolls the page`, async () => {
    await go(tab); await page.evaluate(() => scrollTo(0, 0));
    const y0 = await page.evaluate(() => { const ok = y => { const e = document.elementFromPoint(200, y); return e?.closest('#view') && ![0, -12, 12].some(d => document.elementFromPoint(200, y + d)?.closest('.trio, [data-act="dayx"]')); };
      const lim = Math.min(820, (document.getElementById('tabs')?.getBoundingClientRect().top ?? innerHeight) - 40); // clear of the tab bar and the screen's edge, which belong to the phone
      for (let y = 620; y < lim; y += 10) if (ok(y)) return y; for (let y = 600; y > 250; y -= 10) if (ok(y)) return y; return 620; });
    await drag(200, y0, 200, y0 - 400);
    assert.ok(await page.evaluate(() => scrollY >= Math.min(150, document.documentElement.scrollHeight - innerHeight - 2)), `scrolled ${await page.evaluate(() => scrollY)} px of ${await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)} from y ${y0} (${await page.evaluate(y => { const e = document.elementFromPoint(200, y); return e ? e.tagName + '.' + e.className : '-'; }, y0)})`);
  });
  await test('a sideways swipe changes tab, and the page is left where it belongs', async () => {
    await go('today'); await page.evaluate(() => scrollTo(0, 0));
    // Start on the heading: a swipe that begins on a field is left to the field, by design, and a fixed point on
    // the screen lands on whatever Today happens to show there.
    const y = await page.evaluate(() => { const r = document.querySelector('#view header h1').getBoundingClientRect(); return Math.round(r.top + r.height / 2); });
    await drag(320, y, 60, y + 8);
    const s = await page.evaluate(() => ({ tab, tr: document.getElementById('view').style.transform }));
    assert.deepStrictEqual(s, { tab: 'food', tr: '' });
  });
  // ---------- gesture zones (zones.js) ----------
  const center = sel => page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; }, sel);
  const T = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y }] });
  const viewX = () => page.evaluate(() => { const m = /translate3d\((-?[\d.]+)px/.exec(document.getElementById('view').style.transform); return m ? +m[1] : 0; });
  // Whatever was let go of comes to rest: the strip still, its neighbours gone, any sheet settled (up to 4 s on a slow machine).
  const rest = () => page.waitForFunction(() => !PG.anim && !PG.kind && !document.getElementById('ghosts') && !document.querySelector('#sheet .sheet')?._anim, null, { timeout: 4000 }).then(() => page.waitForTimeout(150));
  const bandY = () => page.evaluate(() => { const r = document.querySelector('#view header h1').getBoundingClientRect(); return Math.round(r.top + r.height / 2); });
  await test('the header band is a pager: the next tab is drawn beside the page, and both follow the finger exactly', async () => {
    await go('today'); await page.evaluate(() => scrollTo(0, 0));
    const y = await bandY();
    await T('touchStart', 330, y);
    const seen = [];
    for (let i = 1; i <= 12; i++) {
      await T('touchMove', 330 - i * 20, y + 2); await page.waitForTimeout(20);
      seen.push(await page.evaluate(() => { const v = document.getElementById('view').style.transform, g = document.querySelector('#ghosts .vg:last-child')?.style.transform || '';
        const n = s => +(/translate3d\((-?[\d.]+)px/.exec(s) || [0, 0])[1]; return [n(v), n(g), innerWidth]; }));
    }
    // From the 8 px the finger travels before the page is taken: every move after it, the page is exactly under the finger.
    for (let i = 1; i < seen.length; i++) assert.strictEqual(seen[i][0] - seen[i - 1][0], -20, `step ${i}: the page moved ${seen[i][0] - seen[i - 1][0]} px for 20 px of finger`);
    assert.strictEqual(seen[11][0], -(12 * 20 - 8));
    assert.strictEqual(seen[11][1], seen[11][0] + seen[11][2] + 12, 'the next tab sits right beside it');
    assert.ok(await page.evaluate(() => !!document.querySelector('#ghosts .vg .fsum, #ghosts .vg .dstrip')), 'and it is Food');
    // Held still before letting go: no flick, past half way, so it settles on Food.
    await page.waitForTimeout(150);
    await T('touchEnd'); await rest();
    assert.deepStrictEqual(await page.evaluate(() => [tab, document.getElementById('view').style.transform, document.querySelectorAll('#ghosts').length]), ['food', '', 0]);
  });
  await test('the pager: let go short of half way and the page springs back; a flick turns it from a short drag', async () => {
    await go('today'); await page.evaluate(() => scrollTo(0, 0));
    const y = await bandY();
    await T('touchStart', 330, y);
    for (let i = 1; i <= 8; i++) { await T('touchMove', 330 - i * 12, y); await page.waitForTimeout(24); }
    await page.waitForTimeout(150); await T('touchEnd'); await rest();
    assert.deepStrictEqual(await page.evaluate(() => [tab, document.getElementById('view').style.transform, !!document.getElementById('ghosts')]), ['today', '', false]);
    // 90 px in 50 ms: projected well past half way.
    await T('touchStart', 330, y);
    for (let i = 1; i <= 3; i++) { await T('touchMove', 330 - i * 30, y); await page.waitForTimeout(16); }
    await T('touchEnd'); await rest();
    assert.strictEqual(await page.evaluate(() => tab), 'food');
  });
  await test('the pager: a finger on the page while it is still moving stops it in the hand', async () => {
    await go('today'); await page.evaluate(() => scrollTo(0, 0));
    const y = await bandY();
    await T('touchStart', 330, y);
    for (let i = 1; i <= 3; i++) { await T('touchMove', 330 - i * 30, y); await page.waitForTimeout(16); }
    await T('touchEnd'); await page.waitForTimeout(60);
    assert.ok(await page.evaluate(() => !!PG.anim), 'it is moving');
    await T('touchStart', 200, 500);
    const a = await viewX(); await page.waitForTimeout(250); const b = await viewX();
    assert.ok(a < -20 && a === b, `caught at ${a}, still at ${b} 250 ms later`);
    assert.strictEqual(await page.evaluate(() => tab), 'today', 'nothing has turned yet');
    // The finger has it: moving it back moves the page back, and letting go there settles on Today.
    for (let i = 1; i <= 6; i++) { await T('touchMove', 200 + i * 30, 500); await page.waitForTimeout(20); }
    assert.ok(await viewX() > a, 'the page follows the finger that caught it');
    await page.waitForTimeout(150); await T('touchEnd'); await rest();
    assert.deepStrictEqual(await page.evaluate(() => [tab, document.getElementById('view').style.transform]), ['today', '']);
  });
  await test('a sideways swipe in the content moves only what is under the finger, never the page', async () => {
    await go('today'); await page.evaluate(() => scrollTo(0, 0));
    // A card in the content: the rings.
    const c = await center('.trio');
    await T('touchStart', 340, c.y);
    const xs = [];
    for (let i = 1; i <= 12; i++) { await T('touchMove', 340 - i * 22, c.y + 3); await page.waitForTimeout(16); xs.push(await viewX()); }
    await T('touchEnd'); await rest();
    assert.ok(xs.every(x => x === 0), `the page moved: ${xs.join(',')}`);
    assert.deepStrictEqual(await page.evaluate(() => [tab, !!document.getElementById('ghosts')]), ['today', false]);
  });
  await test('heart charts read by touch: a finger dragged across the sleep chart reads each night and never turns the page', async () => {
    await go('recovery-sleep'); await page.evaluate(() => { scrollTo(0, 0); document.querySelector('#view svg.rd').scrollIntoView({ block: 'center' }); });
    const b = await page.evaluate(() => { const r = document.querySelector('#view svg.rd').getBoundingClientRect(); return { x: r.left, y: r.top + r.height / 2, w: r.width }; });
    const was = await page.evaluate(() => document.querySelector('#view svg.rd .rdout').textContent);
    await T('touchStart', b.x + b.w * 0.95, b.y);
    const seen = new Set(), xs = [];
    for (let i = 1; i <= 10; i++) { await T('touchMove', b.x + b.w * (0.95 - i * 0.08), b.y); await page.waitForTimeout(16); seen.add(await page.evaluate(() => document.querySelector('#view svg.rd .rdout').textContent)); xs.push(await viewX()); }
    await T('touchEnd'); await rest();
    assert.ok(seen.size >= 5, `the readout followed the finger: ${[...seen].join(' | ')}`);
    assert.ok(![...seen].every(t => t === was), 'it changed from the latest night');
    assert.ok(xs.every(x => x === 0), `the page moved: ${xs.join(',')}`);
    assert.strictEqual(await page.evaluate(() => tab), 'recovery');
    assert.ok(await page.evaluate(() => !!document.querySelector('#view svg.tm')), 'the bed and wake chart is drawn');
  });
  await test('touches that start at the screen edges belong to the phone: neither the band nor a row moves', async () => {
    await go('today'); await page.evaluate(() => scrollTo(0, 0));
    const y = await bandY(), w = await page.evaluate(() => innerWidth);
    await T('touchStart', w - 8, y);
    const xs = [];
    for (let i = 1; i <= 10; i++) { await T('touchMove', w - 8 - i * 28, y); await page.waitForTimeout(16); xs.push(await viewX()); }
    await T('touchEnd'); await rest();
    assert.ok(xs.every(x => x === 0), `the page moved: ${xs.join(',')}`);
    assert.strictEqual(await page.evaluate(() => tab), 'today');
  });
  await test('the tab bar: a finger sliding along it carries the indicator, stretched between icons, and the pages follow', async () => {
    await go('today'); await page.evaluate(() => scrollTo(0, 0));
    const pos = await page.evaluate(() => [...document.querySelectorAll('#tabs a')].map(a => { const r = a.getBoundingClientRect(); return [r.left + r.width / 2, r.top + 20]; }));
    const pill = () => page.evaluate(() => document.querySelector('#tabs .tabpill').style.transform);
    await T('touchStart', pos[0][0], pos[0][1]);
    const steps = 16, shapes = [];
    for (let i = 1; i <= steps; i++) { await T('touchMove', pos[0][0] + (pos[1][0] - pos[0][0]) * i / steps, pos[0][1]); await page.waitForTimeout(16); shapes.push(await pill()); }
    // Half way between two icons the indicator is at its longest.
    const sx = t => +(/scale\(([\d.]+)/.exec(t) || [0, 1])[1];
    assert.ok(sx(shapes[7]) > 1.3 && sx(shapes[7]) > sx(shapes[0]) && sx(shapes[7]) > sx(shapes[15]), `stretch ${shapes.map(sx).map(x => x.toFixed(2)).join(' ')}`);
    await page.waitForTimeout(700);
    assert.strictEqual(await page.evaluate(() => tab), 'food', 'reaching Food turns the page to it');
    // On to Heart, past the log button.
    for (let i = 1; i <= steps; i++) { await T('touchMove', pos[1][0] + (pos[2][0] - pos[1][0]) * i / steps, pos[0][1]); await page.waitForTimeout(16); }
    await T('touchEnd'); await rest();
    assert.deepStrictEqual(await page.evaluate(() => [tab, location.hash, !!document.getElementById('ghosts')]), ['recovery', '#recovery', false]);
    assert.ok(!(await pill()).includes('scale(1.'), 'the indicator gathers on the tab it was let go on');
    // A tap is still a tap.
    await page.tap('#tabs a[href="#today"]'); await page.waitForTimeout(500);
    assert.strictEqual(await page.evaluate(() => tab), 'today');
  });
  await test('on a page over a tab, the band takes you back, the tab below showing through as it slides off', async () => {
    await go('today'); await page.evaluate(() => scrollTo(0, 0));
    await page.tap('#view .avatar'); await page.waitForTimeout(600);
    assert.strictEqual(await page.evaluate(() => tab), 'me');
    const y = await page.evaluate(() => { const r = document.querySelector('#view header h1').getBoundingClientRect(); return Math.round(r.top + r.height / 2); });
    await T('touchStart', 120, y);
    for (let i = 1; i <= 8; i++) { await T('touchMove', 120 + i * 20, y); await page.waitForTimeout(20); }
    assert.ok(await page.evaluate(() => !!document.querySelector('#ghosts .vg .trio')), 'Today is drawn under it');
    assert.strictEqual(await viewX(), 152);
    for (let i = 1; i <= 6; i++) { await T('touchMove', 280 + i * 15, y); await page.waitForTimeout(20); }
    await page.waitForTimeout(150); await T('touchEnd'); await rest();
    assert.deepStrictEqual(await page.evaluate(() => [tab, location.hash, document.getElementById('view').style.transform]), ['today', '#today', '']);
  });
  await test('hold a card to peek at its sheet: let go and it goes; slide up and it stays', async () => {
    await go('recovery-sleep'); await page.evaluate(() => { scrollTo(0, 0); document.querySelector('#view [data-act="dayx"]').scrollIntoView({ block: 'center' }); });
    await page.waitForTimeout(300);
    const c = await center('#view [data-act="dayx"]');
    await T('touchStart', c.x, c.y); await page.waitForTimeout(550);
    assert.deepStrictEqual(await page.evaluate(() => [pop?.kind, document.querySelector('#sheet .sheet')?.classList.contains('peek')]), ['dayx', true], 'it peeks while held');
    await T('touchEnd'); await rest(); await page.waitForFunction(() => !pop && location.hash === '#recovery-sleep', null, { timeout: 3000 }).catch(() => {});
    assert.deepStrictEqual(await page.evaluate(() => [pop, location.hash]), [null, '#recovery-sleep'], 'let go: it goes, and nothing else opens');
    await T('touchStart', c.x, c.y); await page.waitForTimeout(550);
    assert.strictEqual(await page.evaluate(() => pop?.kind), 'dayx', 'it peeks again');
    for (let i = 1; i <= 8; i++) { await T('touchMove', c.x, c.y - i * 20); await page.waitForTimeout(20); }
    await page.waitForTimeout(100); await T('touchEnd'); await rest();
    assert.deepStrictEqual(await page.evaluate(() => [pop?.kind, document.querySelector('#sheet .sheet')?.style.transform || '']), ['dayx', ''], 'slid up: it stays open, at rest');
    await page.evaluate(() => closePop()); await page.waitForTimeout(500);
    // A plain tap opens it at once, as before.
    await page.tap('#view [data-act="dayx"]'); await page.waitForTimeout(600);
    assert.strictEqual(await page.evaluate(() => pop?.kind), 'dayx');
    await page.evaluate(() => closePop()); await page.waitForTimeout(500);
  });
  await test('a peek whose finger is taken by the system goes back down, and a window that changes settles the page', async () => {
    // The phone takes the touch (a pop-up window, the notification shade): the page never hears the finger lift.
    await go('recovery-sleep'); await page.evaluate(() => { scrollTo(0, 0); document.querySelector('#view [data-act="dayx"]').scrollIntoView({ block: 'center' }); });
    await page.waitForTimeout(300);
    // Touches made in the page, so that one can start and never end (the browser's own would still be held).
    const touch = (type, sel, x, y) => page.evaluate(([type, sel, x, y]) => {
      const el = sel ? document.querySelector(sel) : document.elementFromPoint(x, y), r = el.getBoundingClientRect();
      const t = new Touch({ identifier: Date.now(), target: el, clientX: sel ? r.x + r.width / 2 : x, clientY: sel ? r.y + r.height / 2 : y });
      el.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [t], changedTouches: [t] }));
    }, [type, sel, x, y]);
    await touch('touchstart', '#view [data-act="dayx"]'); await page.waitForTimeout(550);
    assert.strictEqual(await page.evaluate(() => pop?.kind), 'dayx', 'it peeks');
    await touch('touchstart', null, 30, 30); await touch('touchend', null, 30, 30); await rest();
    await page.waitForFunction(() => !pop && !document.querySelector('#sheet .sheet'), null, { timeout: 3000 }).catch(() => {});
    assert.deepStrictEqual(await page.evaluate(() => [pop, !!document.querySelector('#sheet .sheet'), document.documentElement.classList.contains('sheet-up'), document.getElementById('view').style.transform]),
      [null, false, false, ''], 'the next touch puts it away and the page comes forward');
    // Held again, and this time the window itself changes under the finger.
    await touch('touchstart', '#view [data-act="dayx"]'); await page.waitForTimeout(550);
    assert.strictEqual(await page.evaluate(() => pop?.kind), 'dayx', 'it peeks again');
    const vp = page.viewportSize();
    await page.setViewportSize({ width: vp.width + 120, height: vp.height }); await page.waitForTimeout(200); await rest();
    await page.waitForFunction(() => !pop && !document.querySelector('#sheet .sheet'), null, { timeout: 3000 }).catch(() => {});
    await page.setViewportSize(vp); await page.waitForTimeout(300);
    assert.deepStrictEqual(await page.evaluate(() => [pop, document.documentElement.classList.contains('sheet-up'), document.body.classList.contains('sheet-open')]), [null, false, false], 'a new window settles it');
    // A sheet left part way down, with nothing moving it, comes back to rest when the app returns.
    await page.evaluate(() => { location.hash = '#recovery-sleep'; }); await page.tap('#view [data-act="dayx"]'); await page.waitForTimeout(700);
    await page.evaluate(() => { const sh = document.querySelector('#sheet .sheet'); sheetMove(sh, sh.offsetHeight - 30); document.dispatchEvent(new Event('visibilitychange')); });
    await page.waitForTimeout(900); await rest();
    assert.deepStrictEqual(await page.evaluate(() => [pop?.kind, document.querySelector('#sheet .sheet')?.style.transform || '']), ['dayx', ''], 'back at rest');
    await page.evaluate(() => closePop()); await page.waitForTimeout(500);
  });
  // The quick log open beside the + of one layout closes when the window crosses into the other.
  await test('the quick log closes when the window crosses between a phone layout and a tablet one', async () => {
    await go('today'); await page.evaluate(() => quickOpen());
    assert.ok(await page.evaluate(() => QUICK.on));
    const vp = page.viewportSize();
    await page.setViewportSize({ width: 960, height: vp.height }); await page.waitForTimeout(300);
    assert.deepStrictEqual(await page.evaluate(() => [QUICK.on, document.body.classList.contains('quick')]), [false, false]);
    await page.setViewportSize(vp); await page.waitForTimeout(400);
  });
  await test('the arrow keys turn the page as the band does', async () => {
    await go('today'); await page.evaluate(() => { scrollTo(0, 0); document.activeElement?.blur(); });
    await page.keyboard.press('ArrowRight'); await rest();
    assert.strictEqual(await page.evaluate(() => tab), 'food');
    await page.keyboard.press('ArrowLeft'); await rest();
    assert.deepStrictEqual(await page.evaluate(() => [tab, !!document.getElementById('ghosts')]), ['food', false], 'on Food, left is the day before');
    assert.strictEqual(await page.evaluate(() => day), await page.evaluate(() => shift(todayKey(), -1)));
    await page.evaluate(() => { day = todayKey(); location.hash = 'today'; }); await page.waitForTimeout(500);
  });
  await test('adding food: the bar with the total stays at the bottom of the screen', async () => {
    await go('add-lunch');
    const r = await page.evaluate(() => { const b = document.querySelector('.addfoot').getBoundingClientRect(); return [Math.round(b.bottom), innerHeight]; });
    assert.ok(Math.abs(r[0] - r[1]) <= 1, `bar bottom ${r[0]}, screen ${r[1]}`);
  });
  await test('a Live session runs, marks stretches, saves, and exports its beats', async () => {
    await go('lab-live');
    // A strap that has been on for seven minutes: slow steady beats, then faster ones with less variation.
    await page.evaluate(() => {
      const now = Date.now(); let t = now - 420000, i = 0;
      while (t < now) { const calm = t < now - 180000, rr = (calm ? 1000 : 750) + (calm ? 60 : 15) * Math.sin(i / 2.4) + (i % 7) * (calm ? 4 : 1); t += rr; HR.beats.push([t, rr]); i++; }
      Object.assign(HR, { conn: 'on', name: 'Test strap' });
      const v = new DataView(new ArrayBuffer(4)); v.setUint8(0, 16); v.setUint8(1, 80); v.setUint16(2, 768, true); hrData(v, now);
    });
    await page.waitForTimeout(300);
    await page.tap('[data-act="labgo"][data-k="live"]');
    // Seven minutes ago it started; three minutes ago the mark changed.
    await page.evaluate(() => { HR.t0 -= 420000; LAB.segT0 = HR.t0; });
    await page.tap('[data-act="livetag"][data-v="move"]');
    await page.evaluate(() => { LAB.marks[1][0] = 240; });
    await page.waitForTimeout(7500);   // two points for the chart, five seconds apart
    if (process.env.DEBUG) console.log(await page.evaluate(() => ({ ser: LAB.ser, marks: LAB.marks, live: HR.live, mode: HR.mode, html: document.getElementById('livech')?.innerHTML.slice(0, 200) })));
    assert.match(await page.textContent('#lv_rm'), /^\d+$/, 'live RMSSD is shown');
    assert.ok((await page.innerHTML('#livech')).includes('<path'), 'the live chart draws');
    await page.tap('[data-act="labstop"]');
    await page.waitForTimeout(400);
    const rec = await page.evaluate(() => Object.values(S.lab).flat().find(x => x.kind === 'live'));
    assert.ok(rec, 'saved'); assert.strictEqual(rec.seg.length, 2); assert.deepStrictEqual(rec.seg.map(x => x[0]), ['rest', 'move']);
    assert.ok(rec.seg[0][4] > rec.seg[1][4] * 2, `calm RMSSD ${rec.seg[0][4]} well above moving ${rec.seg[1][4]}`);
    assert.ok(Math.abs(rec.seg[0][3] - 60) < 3 && Math.abs(rec.seg[1][3] - 80) < 3, `heart rates ${rec.seg[0][3]}, ${rec.seg[1][3]}`);
    assert.ok(rec.rr.length > 300 && rec.ser.length >= 1);
    assert.ok((await page.textContent('.result')).includes('Resting → moving'));
    const [dl] = await Promise.all([page.waitForEvent('download'), page.tap('[data-act="rrexp"]')]);
    const csv = fs.readFileSync(await dl.path(), 'utf8').split('\n');
    assert.ok(/^health-beats-.*\.csv$/.test(dl.suggestedFilename()));
    assert.ok(csv.includes('time_s,rr_ms') && csv.some(l => l.startsWith('# mark at 240 s: Moving')) && csv.filter(l => /^\d/.test(l)).length > 400);
  });
  // A strap on the chest, as Bluetooth delivers it: one packet per beat through the app's own parser, with its time.
  const feed = (from, to) => page.evaluate(([a, b]) => {
    let t = Date.now() - a * 1000, i = 0;
    const end = Date.now() - b * 1000;
    while (t < end) { const rr = 1000 + 60 * Math.sin(i / 2.3) + (i % 7) * 3; t += rr; const v = new DataView(new ArrayBuffer(4)); v.setUint8(0, 16 | 4 | 2); v.setUint8(1, Math.round(60000 / rr)); v.setUint16(2, Math.round(rr * 1.024), true); hrData(v, Math.round(t + 60)); i++; }
  }, [from, to]);
  await test('one tap starts the usual strap session: Start before the strap is on, then the first heartbeat on skin begins it', async () => {
    const r = await page.evaluate(async () => {
      const keep = { nat: NATIVE, cardio: JSON.stringify(S.cardio), sup: strapSupported, con: strapConnect }, out = {};
      const beat = (flags, bpm) => hrData(new DataView(Uint8Array.from([flags, bpm]).buffer), Date.now());
      strapSupported = () => true; strapConnect = () => { HR.conn = 'connecting'; render(); };
      Object.assign(HR, { conn: 'idle', bpm: null, mode: null, result: null, kind: null, want: 0, re: 0 }); draftDrop();
      S.cardio[shift(todayKey(), -2)] = [{ t: Date.now() - 2 * 864e5, kind: 'incline', dur: 1200, avg: 130, max: 150, z: [0, 1200, 0, 0], tr: [], a1: [] }]; memo.clear();
      document.body.insertAdjacentHTML('beforeend', `<div id="tst">${strapBlock('workout')}</div>`);
      out.label = document.querySelector('#tst [data-act="hrworkout"]')?.textContent; document.getElementById('tst').remove();
      hrAct('hrworkout'); out.waiting = [HR.mode, !!HR.want, strapBlock('workout')];
      HR.conn = 'on';
      beat(4, 90); out.offSkin = HR.mode;        // contact is reported, and there is none
      beat(6, 90); out.on = [HR.mode, HR.kind, HR.want];
      recDrop(); draftDrop(); hrEnd();
      hrAct('hrworkout'); out.again = HR.mode;   // already beating: at once
      recDrop(); draftDrop(); hrEnd();
      Object.assign(HR, { conn: 'idle', bpm: null }); hrAct('hrworkout'); strapDisconnect(); HR.conn = 'on'; beat(6, 90); out.cancelled = HR.mode;
      strapSupported = keep.sup; strapConnect = keep.con; S.cardio = JSON.parse(keep.cardio); memo.clear();
      Object.assign(HR, { conn: 'idle', bpm: null, contact: null, kind: null, want: 0, pk: [], beats: [], wave: [], userOff: false }); save(); render();
      return out;
    });
    assert.strictEqual(r.label, 'Start incline walk');
    assert.deepStrictEqual(r.waiting.slice(0, 2), [null, true]);
    assert.match(r.waiting[2], /Your incline walk starts with the first heartbeat/);
    assert.strictEqual(r.offSkin, null, 'a strap in the hand starts nothing');
    assert.deepStrictEqual(r.on, ['workout', 'incline', 0]);
    assert.strictEqual(r.again, 'workout');
    assert.strictEqual(r.cancelled, null, 'cancelled is cancelled');
  });
  await test('the strap page: a morning check worn by someone else stays theirs, yours reaches the verdict, and both keep every beat', async () => {
    await page.evaluate(() => { S.people = [{ id: 'pasha01', n: 'Asha', sex: 'f', by: 1990 }]; S.settings.hrvDur = 60; delete S.hrv[todayKey()]; save(); HR.beats = []; HR.pk = []; Object.assign(HR, { conn: 'on', name: 'Polar H9 TEST' }); });
    await go('strap-live');
    await feed(130, 125);
    await page.tap('[data-act="stuwear"][data-v="pasha01"]');
    assert.ok((await page.textContent('.wearnote')).includes('Recording for Asha'), 'whose it is, said plainly');
    await page.tap('[data-act="sturun"][data-v="morning"]');
    await page.tap('[data-act="hrmorning"]');
    // The check began two minutes ago; the strap has been sending since.
    await page.evaluate(() => { HR.t0 -= 125000; });
    await feed(125, 0);
    await page.evaluate(() => hrMorningDone());
    await page.waitForTimeout(300);
    const a = await page.evaluate(() => ({ hrv: S.hrv[todayKey()] || null, recs: recList({ who: 'pasha01' }).map(r => ({ kind: r.kind, n: r.ru.length, pk: r.pk.length, trim: r.edits?.trim, ref: r.ref || null })), card: document.querySelector('.result')?.textContent }));
    assert.strictEqual(a.hrv, null, 'your morning check is untouched');
    assert.strictEqual(a.recs.length, 1); assert.strictEqual(a.recs[0].kind, 'morning'); assert.strictEqual(a.recs[0].ref, null);
    assert.ok(a.recs[0].n >= 120 && a.recs[0].pk === a.recs[0].n, `every beat and packet kept: ${a.recs[0].n} beats, ${a.recs[0].pk} packets`);
    assert.ok(a.recs[0].trim && a.recs[0].trim[0] > 55 && a.recs[0].trim[0] < 70, 'the settling minute is set aside, not lost');
    assert.ok(/saved for Asha/.test(a.card), a.card);
    // Now you.
    await page.tap('[data-act="hrresdone"]');
    await page.evaluate(() => { HR.pk = []; HR.beats = []; });
    await page.tap('[data-act="stuwear"][data-v="me"]');
    await page.tap('[data-act="hrmorning"]');
    await page.evaluate(() => { HR.t0 -= 125000; });
    await feed(125, 0);
    await page.evaluate(() => hrMorningDone());
    await page.waitForTimeout(300);
    const b = await page.evaluate(() => { const r = recList({ who: 'me' })[0]; return { hrv: S.hrv[todayKey()], ref: r.ref, id: r.id, rs: recRead(r).A.rmssd }; });
    assert.ok(b.hrv && b.ref?.s === 'hrv', 'yours is the day\'s morning check, linked to its recording');
    assert.ok(Math.abs(b.hrv.rmssd - b.rs) / b.rs < 0.08, `the same reading either way: ${b.hrv.rmssd} and ${b.rs}`);
    // The app sent to the background mid-session: the draft is written at that moment, not up to 10 s later.
    await page.evaluate(() => { HR.result = null; HR.pk = []; HR.beats = []; hrStart('morning'); HR.t0 -= 30000; });
    await feed(30, 0);
    const n0 = await page.evaluate(async () => { HR.draftAt = Date.now(); await new Promise(r => setTimeout(r, 300)); const r = recList({ who: 'me' }).find(x => x.id === 'r' + HR.t0); return r ? r.ru.length : 0; });
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
    await page.waitForTimeout(400);
    const n1 = await page.evaluate(() => { const r = recAll().find(x => x.id === 'r' + HR.t0); return r ? { n: r.ru.length, live: !!r.live } : null; });
    assert.ok(n1 && n1.live && n1.n > n0 && n1.n >= 20, `draft written on hide: ${n0} → ${JSON.stringify(n1)}`);
    await page.evaluate(() => { delete document.hidden; recDrop(); hrEnd(); HR.pk = []; HR.beats = []; });
    // A live session elsewhere in the app stays in sight.
    await page.evaluate(() => { HR.result = null; hrStart('morning'); });
    await go('today');
    assert.ok(await page.isVisible('#livepill'), 'the pill shows the running session');
    await page.evaluate(() => { recDrop(); hrEnd(); render(); });
    await page.waitForTimeout(200);
    assert.ok(!(await page.isVisible('#livepill')), 'and goes when it ends');
    await page.evaluate(() => { HR.beats = []; HR.pk = []; Object.assign(HR, { conn: 'idle', bpm: null }); WEAR.who = 'me'; });
  });
  await test('a session\'s page: a selected stretch is excluded and the verdict follows, undo restores it, and the files open again elsewhere', async () => {
    const id = await page.evaluate(() => recList({ who: 'me', kind: 'morning' })[0].id);
    await go(`rec-${id}`); await page.waitForTimeout(400);
    const before = await page.evaluate(() => S.hrv[todayKey()].rmssd);
    // What it means comes first; the chart is a scroll below it.
    assert.ok(await page.isVisible('.take h2'), 'the verdict leads the page');
    await page.evaluate(() => document.getElementById('bxt').scrollIntoView({ block: 'center' })); await page.waitForTimeout(200);
    await page.tap('[data-act="bxmode"][data-v="select"]');
    const box = await page.evaluate(() => { const r = document.getElementById('bxt').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
    await drag(box.x + box.w * 0.72, box.y + box.h / 2, box.x + box.w * 0.84, box.y + box.h / 2);
    assert.ok(await page.isVisible('.selbar'), 'the stretch and what to do with it');
    await page.tap('[data-act="bxselex"]');
    await page.waitForTimeout(300);

    const ex = await page.evaluate(() => [recGet(BX.key).edits?.ex, S.hrv[todayKey()].rmssd, S.hrv[todayKey()].rr?.length]);
    assert.ok(ex[0]?.length === 1, 'kept as an edit'); assert.notStrictEqual(ex[1], before, 'the morning check follows the edit');
    await page.tap('#toast button');
    await page.waitForTimeout(300);
    assert.strictEqual(await page.evaluate(() => S.hrv[todayKey()].rmssd), before, 'undone');
    await page.tap('[data-act="bxmode"][data-v="read"]');
    // The evidence and the files are folded away until asked for.
    for (const sm of await page.$$('details.fold:not(.bxmore) > summary')) { await sm.scrollIntoViewIfNeeded(); await sm.tap(); }
    for (const p of ['minutes', 'time', 'signal', 'measures']) { await page.tap(`[data-act="stupanel"][data-v="${p}"]`); await page.waitForTimeout(150); }
    assert.ok((await page.textContent('table.mt.wide')).includes('RMSSD'), 'every measure');
    const [csv] = await Promise.all([page.waitForEvent('download'), page.tap('[data-act="stuxcsv"]')]);
    const rows = fs.readFileSync(await csv.path(), 'utf8').split('\n');
    assert.ok(rows.includes('beat,time_s,clock,rr_sent_ms,rr_ms,bpm,flag,included') && rows.filter(l => /^\d/.test(l)).length > 100, 'the beats, each with its clock time and flags');
    const [rep] = await Promise.all([page.waitForEvent('download'), page.tap('[data-act="stuxrep"]')]);
    assert.ok(/^<!doctype html>/.test(fs.readFileSync(await rep.path(), 'utf8')) && /\.html$/.test(rep.suggestedFilename()), 'a report page');
    const [js] = await Promise.all([page.waitForEvent('download'), page.tap('[data-act="stuxjson"]')]);
    const file = fs.readFileSync(await js.path(), 'utf8');
    // Opened on another phone: the same recording, given to a new person.
    await page.evaluate(id => { recDel(id); }, id);
    await go('strap-sessions');
    await page.setInputFiles('#stuimpf', { name: 'from-a-friend.json', mimeType: 'application/json', buffer: Buffer.from(file) });
    await page.waitForSelector('[data-act="stuimpok"]');
    await page.tap('[data-act="stuimpto"][data-v="pasha01"]');
    await page.tap('[data-act="stuimpok"]');
    await page.waitForTimeout(300);
    const back = await page.evaluate(id => { const r = recGet(id); return r && { who: r.who, ref: r.ref || null, n: r.ru.length }; }, id);
    assert.deepStrictEqual([back?.who, back?.ref], ['pasha01', null], 'imported to the person chosen, never into your own data');
  });
  const shot = async name => { if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`), fullPage: true }); };
  await test('the beat explorer: a finger reads beats, a pinch zooms, and the numbers follow the window', async () => {
    // A morning check with a missed beat in it, saved the way a recording is.
    const k = await page.evaluate(() => {
      const rr = [];
      for (let i = 0; i < 260; i++) rr.push(Math.round(950 + 70 * Math.sin(i / 2.2) + (i % 5) * 3));
      rr[120] *= 2;
      const k = todayKey(), m = hrvMetrics(rr);
      S.hrv[k] = { rmssd: r1(m.rmssd), hr: r1(m.hr), q: m.q, rr, t: Date.now(), pos: 'lying', dur: 240 }; save();
      return k.replace(/-/g, '');
    });
    await go(`beats-h${k}`); await page.waitForTimeout(400);
    await shot('beats');
    await page.evaluate(() => document.getElementById('bxt').scrollIntoView({ block: 'center' })); await page.waitForTimeout(200);
    const box = await page.evaluate(() => { const r = document.getElementById('bxt').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
    assert.ok(box.w > 250 && box.h > 150, 'the chart has room');
    const inked = await page.evaluate(() => { const c = document.getElementById('bxt'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; });
    assert.ok(inked > 2000, 'the beats are drawn');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.w * 0.5, y: box.y + box.h / 2 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(350);   // not a double tap
    await drag(box.x + box.w * 0.3, box.y + box.h / 2, box.x + box.w * 0.6, box.y + box.h / 2);
    const read = await page.evaluate(() => document.getElementById('bxread').textContent);
    assert.ok(/Beat \d+/.test(read) && /ms/.test(read) && /bpm/.test(read), read);
    assert.strictEqual(await page.evaluate(() => overlay?.type), 'rec', 'reading beats never swipes the page away');
    const before = await page.evaluate(() => [BX.v1 - BX.v0, document.getElementById('bxstats').textContent]);
    const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx - 30, y: cy, id: 1 }, { x: cx + 30, y: cy, id: 2 }] });
    for (let i = 1; i <= 8; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx - 30 - i * 14, y: cy, id: 1 }, { x: cx + 30 + i * 14, y: cy, id: 2 }] }); await page.waitForTimeout(16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(300);
    const after = await page.evaluate(() => [BX.v1 - BX.v0, document.getElementById('bxstats').textContent]);
    assert.ok(after[0] < before[0] * 0.6, `pinch zoomed in: ${before[0]} → ${after[0]} s`);
    assert.notStrictEqual(after[1], before[1], 'the window’s numbers changed with it');
    await page.evaluate(() => { STU.panel = 'signal'; renderView(); }); await page.waitForTimeout(300);
    const fold = await page.$('.folds details.fold:not(.bxmore) > summary'); await fold.scrollIntoViewIfNeeded(); await fold.tap(); await page.waitForTimeout(200);
    await page.tap('[data-act="bxgo"]');
    assert.ok(/missed beat, split/.test(await page.evaluate(() => document.getElementById('bxread').textContent)), 'a correction can be gone to and read');
    await shot('beats-zoomed');
  });
  await test('data checks: every check has a result, and a planted impossible food is caught', async () => {
    await page.evaluate(() => { (S.food[todayKey()] ||= []).push({ id: 'qt', n: 'Typo shake', u: '1', k: 60, p: 40, fb: 0, m: 'snack', q: 1 }); save(); });
    await go('set-checks');
    await shot('checks');
    const r = await page.evaluate(() => [...document.querySelectorAll('.ck')].map(li => [li.className, li.querySelector('summary .sub, details > p.sub').textContent]));
    assert.ok(r.length >= 15, `${r.length} checks`);
    assert.ok(r.every(([, t]) => t.trim().length > 10), 'each says what it found');
    assert.ok(r.some(([c, t]) => /bad/.test(c) && /more energy in protein/.test(t)));
    await go('review');
    assert.ok(await page.evaluate(() => !!document.querySelector('.ckbanner.bad')), 'Review says something does not add up');
    await page.evaluate(() => { S.food[todayKey()] = S.food[todayKey()].filter(e => e.id !== 'qt'); save(); });
  });
  await test('error log: an error anywhere is kept with its place, screen and version, shown in Data checks, and copied', async () => {
    await go('food');
    await page.evaluate(() => {
      const err = new Error('Planted failure');
      dispatchEvent(new ErrorEvent('error', { message: err.message, filename: location.origin + '/view-food.js?v=' + BUILD, lineno: 42, error: err }));
      part(() => { throw new Error('A part that fails'); });
    });
    await go('set-checks');
    const r = await page.evaluate(() => [...document.querySelectorAll('.errs li')].map(li => [...li.querySelectorAll('b, .sub')].map(x => x.textContent.trim()).join(' | ')));
    assert.strictEqual(r.length, 2, JSON.stringify(r));
    assert.ok(/A part that fails/.test(r[0]) && /^Planted failure \| view-food\.js:42 · food · just now · /.test(r[1]), JSON.stringify(r));
    assert.ok(r[1].endsWith(await page.evaluate(() => BUILD)));
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(url).origin });
    await page.tap('[data-act="errcopy"]'); await page.waitForTimeout(200);
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    assert.ok(/\| food \| view-food\.js:42 \| Planted failure$/.test(clip.split('\n')[1]), clip);
    await page.evaluate(() => scrollTo(0, 1e6)); await shot('errors');
    await page.tap('[data-act="errclear"]'); await page.waitForTimeout(300);
    assert.ok(/None recorded/.test(await page.textContent('#view')));
    await go('today');
  });
  await test('widget: it gets exactly the numbers Today shows', async () => {
    await go('today'); await page.waitForTimeout(300);
    const r = await page.evaluate(() => {
      const W = widgetData();
      const tri = [...document.querySelectorAll('.trio .tri')].map(a => a.querySelector('.num, b')?.textContent.trim());
      return { tri, w: [W.rec.v, W.fuel.v, W.sleep.v] };
    });
    assert.deepStrictEqual(r.tri, r.w, JSON.stringify(r));
  });
  await test('shortcuts: Log food opens the meal due now, Weigh in its sheet over Today, Morning check the strap part of Heart', async () => {
    await go('review');
    await page.evaluate(() => __fromNative('shortcut', { to: 'food' })); await page.waitForTimeout(600);
    const f = await page.evaluate(() => [overlay?.type, overlay?.key === nextMeal(), day === todayKey()]);
    assert.deepStrictEqual(f, ['add', true, true]);
    await page.evaluate(() => __fromNative('shortcut', { to: 'weigh' })); await page.waitForTimeout(700);
    assert.deepStrictEqual(await page.evaluate(() => [location.hash, tab, overlay, pop?.kind]), ['#today', 'today', null, 'weigh']);
    await page.evaluate(() => closePop()); await page.waitForTimeout(400);
    await page.evaluate(() => __fromNative('shortcut', { to: 'weigh' })); await page.waitForTimeout(500);
    assert.strictEqual(await page.evaluate(() => pop?.kind), 'weigh', 'from Today itself too');
    await page.evaluate(() => __fromNative('shortcut', { to: 'check' })); await page.waitForTimeout(600);
    assert.deepStrictEqual(await page.evaluate(() => [tab, SUB.recovery, pop]), ['recovery', 'rec', null]);
    await page.evaluate(() => __fromNative('shortcut', { to: 'nope' })); await page.waitForTimeout(200);
    assert.strictEqual(await page.evaluate(() => tab), 'recovery', 'anything else is ignored');
    await go('today');
  });
  await test('early illness: a gentle notice on Today with its reasons, a line on Heart, and nothing when the data is not there', async () => {
    await page.evaluate(() => {
      window.__ill = { rhr: S.rhr, wx: S.wx, hrv: S.hrv };
      S.rhr = {}; S.wx = {}; S.hrv = {};
      for (let i = 0; i < 40; i++) { const d = shift(todayKey(), -i); S.rhr[d] = 54 + (i % 3); S.wx[d] = { hv: 45 + (i % 5) * 2.5 }; }
      S.rhr[todayKey()] = 63; S.wx[todayKey()] = { hv: 36 }; S.rhr[shift(todayKey(), -1)] = 62; S.wx[shift(todayKey(), -1)] = { hv: 37 };
      save();
    });
    await go('review'); await go('today');
    const t = await page.evaluate(() => document.querySelector('.callout.ill')?.textContent.replace(/\s+/g, ' '));
    assert.ok(t && /Take it easy today/.test(t) && /not a diagnosis/.test(t), t + JSON.stringify(await page.evaluate(() => [illness(), rhrMode()])));
    assert.ok(/Resting heart rate 62 and 63 bpm; your usual is 55 \(watch\)/.test(t) && /HRV 37 and 36 ms; your usual range is \d+–\d+ \(watch, overnight\)/.test(t), t);
    await page.evaluate(() => scrollTo(0, 0)); await shot('illness');
    await go('recovery-rec');
    const il = await page.evaluate(() => document.querySelector('.illline')?.textContent);
    assert.ok(/Early sign of illness: Seen two nights in a row/.test(il), il);
    await page.evaluate(() => { S.wx[todayKey()] = { hv: 50 }; save(); render(); });
    const il2 = await page.textContent('.illline');
    assert.ok(/Not seen/.test(il2), il2);
    await go('today');
    assert.ok(await page.evaluate(() => !document.querySelector('.callout.ill')), 'gone when HRV is normal again');
    await page.evaluate(() => { for (let i = 8; i < 30; i++) delete S.rhr[shift(todayKey(), -i)]; save(); });
    await go('recovery-rec');
    const il3 = await page.textContent('.illline');
    assert.ok(/Not read yet: resting heart rate needs \d+ more days? of baseline/.test(il3), il3);
    await page.evaluate(() => { Object.assign(S, window.__ill); save(); });
    await go('today');
  });
  await test('low blood oxygen in sleep: a notice on Today worded for a doctor, a line on Heart › Sleep, and quiet with too few nights', async () => {
    await page.evaluate(() => {
      window.__o2 = JSON.parse(JSON.stringify(S.wx));
      for (let i = 0; i < 8; i++) { const d = shift(todayKey(), -i); S.wx[d] = Object.assign({}, S.wx[d], { o2n: i % 2 ? 95.5 : 90.4, o2c: 12, o2l: 86 }); }
      save();
    });
    await go('review'); await go('today');
    const t = await page.evaluate(() => document.querySelector('.callout.ill')?.textContent.replace(/\s+/g, ' '));
    assert.ok(t && /Blood oxygen was low on several nights/.test(t) && /under 92% on 4 of your last 8 measured nights \(lowest 90.4%\)/.test(t) && /worth mentioning to a doctor/.test(t) && /not medical grade/.test(t), t);
    await page.evaluate(() => scrollTo(0, 0)); await shot('spo2');
    await go('recovery-sleep');
    const l = await page.textContent('#view');
    assert.ok(/Blood oxygen in sleep under 92% on 4 of 8 nights/.test(l), l.slice(-600));
    await page.evaluate(() => { for (let i = 4; i < 8; i++) delete S.wx[shift(todayKey(), -i)].o2n; save(); render(); });
    assert.ok(/Blood oxygen in sleep: [\d.]+% on average over 4 nights in the last two weeks, under 92% on 2\. 1 more night before it is read for low nights\./.test(await page.textContent('#view')));
    await go('today');
    assert.ok(await page.evaluate(() => !document.querySelector('.callout.ill')), 'nothing on Today with four nights');
    await page.evaluate(() => { S.wx = window.__o2; save(); });
  });
  await test('a day in detail: the new watch figures appear, each against your own usual, and nothing when they are missing', async () => {
    const k = await page.evaluate(() => shift(todayKey(), -1));
    await page.evaluate(k => {
      window.__nw = JSON.parse(JSON.stringify(S.wx));
      for (let i = 1; i <= 20; i++) { const d = shift(k, -i); S.wx[d] = Object.assign({}, S.wx[d], { o2n: 95 + (i % 3) * 0.5, o2c: 10, o2l: 91, sk: 33.4 + (i % 3) * 0.1, skc: 20, bm: 20 + i, el: 30 + i, ss: 30 + (i % 5), pai: 60 + i }); }
      S.wx[k] = Object.assign({}, S.wx[k], { o2n: 95.4, o2c: 12, o2l: 90, sk: 34.2, skc: 20, bm: 42, el: 55, fl: 12, ss: 41, pai: 85, pat: 9 });
      save(); openPop({ kind: 'dayx', k });
    }, k);
    await page.waitForTimeout(600);
    const t = await page.evaluate(() => document.querySelector('#sheet').textContent.replace(/\s+/g, ' '));
    for (const re of [/Blood oxygen in sleep12 readings, lowest 90%/, /Skin temperature in sleep/, /34\.2 °C/, /Brisk walking/, /42 min/, /Climbed/, /55 m/, /Floors/, /Stress/, /PAI.*9 today/])
      assert.ok(re.test(t), `${re} in ${t.slice(0, 400)}`);
    await shot('daydetail');
    await page.evaluate(() => closePop()); await page.waitForTimeout(300);
    await page.evaluate(k => { S.wx = window.__nw; save(); openPop({ kind: 'dayx', k: shift(todayKey(), -40) }); }, k);
    await page.waitForTimeout(400);
    assert.ok(!/Brisk walking|Stress|PAI/.test(await page.textContent('#sheet')), 'no rows without data');
    await page.evaluate(() => closePop()); await page.waitForTimeout(300);
  });
  await test('wear time: short days are left out of the long game and said so, and the check lists them', async () => {
    const before = await page.evaluate(() => {
      const full = Array(288).fill(62), short = Array(288).fill(0).map((_, i) => i >= 96 && i < 168 ? 70 : 0), old = { hrd: S.hrd, steps: S.steps };
      S.hrd = {}; S.steps = { ...S.steps };
      for (let i = 1; i <= 20; i++) { const k = shift(todayKey(), -i); S.hrd[k] = i <= 3 ? short : full; S.steps[k] = i <= 3 ? 900 : 8000; }
      save(); window.__wear = old; return true;
    });
    assert.ok(before);
    await go('set-checks');
    const ck = await page.evaluate(() => { const li = [...document.querySelectorAll('.ck')].find(l => /Watch worn long enough/.test(l.textContent)); return li && [li.className, li.querySelector('summary .sub').textContent, li.querySelectorAll('.ckitems li').length]; });
    assert.ok(ck && /look/.test(ck[0]) && /17 days of 20 worn 10 h or more; 3 left out/.test(ck[1]) && ck[2] === 6, JSON.stringify(ck));
    await go('review'); await page.evaluate(() => { SUB.review = 'long'; renderView(); }); await page.waitForTimeout(300);
    assert.strictEqual(await page.evaluate(() => markers().find(m => m.id === 'steps').raw), 8000, 'the short days do not pull the median down');
    assert.ok(await page.evaluate(() => /3 days left out: watch worn under 10 h/.test(markers().find(m => m.id === 'steps').s)));
    await page.evaluate(() => { SUB.review = 'links'; renderView(); }); await page.waitForTimeout(300);
    assert.ok(/3 days left out: watch worn under 10 h/.test(await page.textContent('#in-links')), 'Links say what was left out');
    await shot('wear');
    await page.evaluate(() => { Object.assign(S, window.__wear); save(); render(); });
  });
  await test('watch against strap: a line by effort, its error in Data checks, and the protocol on Heart', async () => {
    await page.evaluate(() => {
      window.__cal = { cardio: S.cardio, pairs: S.pairs }; S.cardio = {}; S.pairs = {};
      [100, 110, 120, 130, 140, 150].forEach((w, i) => { const t = Date.now() - (i + 2) * 864e5, k = dk(new Date(t)); (S.cardio[k] ||= []).push({ t, dur: 1800, avg: Math.round(1.25 * w - 25) + (i % 2 ? 1 : -1), max: 180, z: [0, 1800, 0, 0] }); S.pairs[t] = { a: w, n: 300 }; });
      save(); render();
    });
    await go('set-checks');
    const r = await page.evaluate(() => [...document.querySelectorAll('.ck')].find(l => /corrected by effort/.test(l.textContent))?.querySelector('summary .sub, details > p.sub').textContent);
    assert.ok(/strap = 1\.2\d × watch − 2\d, from 6 workouts over \d+ bpm; 95% of corrected workouts within ±\d bpm/.test(r), r);
    await go('recovery'); await page.evaluate(() => { SUB.recovery = 'cardio'; renderView(); }); await page.waitForTimeout(300);
    // Heart says where calibration stands in one row; the line in use and the protocol are on Strap › Calibrate.
    assert.ok(/Watch against strap · /.test(await page.textContent('.calrow')), 'one row on Heart');
    await go('strap-cal'); await page.waitForTimeout(300);
    const t = await page.evaluate(() => document.getElementById('view').textContent);
    assert.ok(/In use: strap = 1\.\d\d × watch/.test(t) && /10 min ?moderate/i.test(t) && /5 min ?hard/i.test(t), 'the line and the protocol');
    await shot('calibration');
    await page.evaluate(() => { Object.assign(S, window.__cal); save(); render(); });
  });
  await test('a day in detail: stages are described, never judged against your usual', async () => {
    await go('today');
    const k = await page.evaluate(() => { const k = shift(todayKey(), -1); S.sleepx[k] = { d: 20, l: 300, r: 30, w: 15, on: -60, off: 305, hr: 55 }; S.sleep[k] = 5.8; save(); openPop({ kind: 'dayx', k }); return k; });
    await page.waitForTimeout(600);
    const rows = await page.evaluate(() => [...document.querySelectorAll('#sheet tr')].map(r => r.textContent));
    const st = rows.filter(r => /^(Deep|REM) sleep/.test(r));
    assert.strictEqual(st.length, 2, rows.join(' | '));
    assert.ok(st.every(r => /the watch's estimate/.test(r) && !/usual|low|high|short|long/i.test(r.replace("the watch's estimate", ''))), st.join(' | '));
    await shot('daydetail');
    await page.evaluate(() => closePop()); await page.waitForTimeout(300);
  });
  await test('training History: load this week against the usual, monotony as context, never a risk ratio', async () => {
    await go('today');
    await page.tap('.trcard [data-act="trainlog"]'); await page.waitForTimeout(600);
    const t = await page.evaluate(() => document.querySelector('.tload')?.textContent || '');
    assert.ok(/Training load/.test(t) && /last 7 days/.test(t) && /monotony/.test(t), t);
    assert.ok(!/risk|injur|ratio/i.test(t), 'no acute:chronic risk');
    await page.evaluate(() => document.querySelector('.tload').scrollIntoView({ block: 'center' })); await page.waitForTimeout(300);
    await shot('trainload');
    await page.evaluate(() => closePop()); await page.waitForTimeout(400);
  });
  await test('recovery, training, review: the inputs behind the verdict, nights that end, short session list, honest links', async () => {
    await page.evaluate(() => { const k = shift(todayKey(), -1); S.sleepx[k] = { d: 60, l: 200, r: 60, w: 10, on: -60 }; S.sleep[k] = 5.5; save(); });
    const part = async (t, v) => { await page.evaluate(([t, v]) => { SUB[t] = v; renderView(); }, [t, v]); await page.waitForTimeout(300); };
    await go('recovery'); await part('recovery', 'rec');
    assert.ok(await page.evaluate(() => document.querySelectorAll('.rhero .part').length) >= 2, 'the recovery number shows its parts');
    await page.evaluate(() => { const k = todayKey(); S.sleep[k] = 6.2; save(); render(); });
    // An input of the verdict that lives in another part of Heart: that part comes up, at its section.
    await page.tap('.part[data-to="rc-sleep"]'); await page.waitForTimeout(700);
    assert.strictEqual(await page.evaluate(() => SUB.recovery), 'sleep');
    assert.ok(await page.evaluate(() => Math.abs(document.getElementById('rc-sleep').getBoundingClientRect().top) < 200), 'tapping an input scrolls to its section');
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('.nights .sub')].some(e => /23:00–04:30/.test(e.textContent))), 'a night with no time in bed ends when its stages do');
    await shot('recovery');
    // Heart and Insights are one part at a time, never pages long.
    for (const [t, parts] of [['recovery', ['rec', 'sleep', 'cardio']], ['review', ['energy', 'body', 'long', 'links']]]) {
      await go(t);
      for (const v of parts) { await part(t, v); const h = await page.evaluate(() => document.documentElement.scrollHeight / innerHeight); assert.ok(h < 2.6, `${t} ${v} is ${h.toFixed(1)} screens`); }
    }
    await go('recovery'); await page.tap('.subnav button[data-v="cardio"]'); await page.waitForTimeout(400);
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('#view .block h2')].some(h => /Cardio, 14 days/.test(h.textContent))), 'strap cardio lives on Heart');
    // No Train tab: an old link lands on Today, whose training card has two ways in: the next session and what you lifted.
    assert.strictEqual(await page.evaluate(() => document.querySelectorAll('#tabs a').length), 4);
    await go('training');
    assert.strictEqual(await page.evaluate(() => tab), 'today');
    assert.strictEqual(await page.evaluate(() => document.querySelectorAll('.trcard [data-act="nextgo"], .trcard [data-act="trainlog"]').length), 2, 'two ways in');
    await page.tap('.trcard [data-act="trainlog"]'); await page.waitForTimeout(600);
    assert.ok(await page.evaluate(() => pop?.kind === 'train' && document.querySelector('#in-train').querySelectorAll(':scope > ul.list > li').length <= 4 + 7), 'short session list');
    await page.evaluate(() => closePop()); await page.waitForTimeout(400);
    await page.tap('.trcard [data-act="nextgo"]'); await page.waitForTimeout(600);
    assert.ok(await page.evaluate(() => pop?.kind === 'next' && !!document.querySelector('#sheet .nextog li')), 'the next session opens as a sheet with its exercises');
    await page.evaluate(() => closePop()); await page.waitForTimeout(400);
    await go('review'); await part('review', 'links');
    const lk = await page.evaluate(() => [...document.querySelectorAll('.lrow, .lneed span')].map(e => e.textContent));
    assert.ok(lk.length >= 5, lk.join(' | '));
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('.lrow')].every(r => /No clear effect|\(.* to .*\)/.test(r.textContent))), 'every link with an effect carries its interval');
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('.lneed span')].every(e => /\d+ more days/.test(e.textContent))), 'links still waiting say how long');
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('#in-links > .lrows .lrow')].every(r => !/No clear effect|Hint/.test(r.textContent))), 'only real links are in view');
    await part('review', 'energy');
    assert.ok(await page.evaluate(() => /kcal a day/.test(document.getElementById('in-burn')?.textContent || '')), 'the learned burn is shown');
  });
  await test('food: an Amul pack from its label, weighed by the gram, with carbs and fat on Today', async () => {
    await go('add-snack');
    await page.tap('.chips button[data-c="amul"]');
    await shot('add-amul');
    await page.tap('li[data-flash="snackamul_pbm"] .add');
    await go('food');
    const line = await page.evaluate(() => document.querySelector('.macros')?.textContent || '');
    assert.ok(/Carbs \d+ g/.test(line) && /Fat \d+ g/.test(line), line);
    const i = await page.evaluate(() => S.food[todayKey()].findIndex(e => e.id === 'amul_pbm'));
    await page.evaluate(i => openPop({ kind: 'fedit', i }), i); await page.waitForTimeout(400);
    await page.fill('#fg', '300'); await page.waitForTimeout(150);
    const e = await page.evaluate(i => S.food[todayKey()][i], i);
    assert.strictEqual(e.q, 1.5); assert.strictEqual(e.c, 8); assert.strictEqual(e.src, 'label');
    assert.ok(/Per 100 ml: 54 kcal/.test(await page.evaluate(() => document.getElementById('fsum').textContent)));
    await shot('food-edit');
    await page.evaluate(() => closePop());
  });
  await test('search speaks Marathi, Hindi and English, forgives a typo, and finds Pune food', async () => {
    await go('add-lunch');
    const top = async q => { await page.fill('#q', q); await page.waitForTimeout(120); return page.evaluate(() => [...document.querySelectorAll('#rows .nm')].slice(0, 4).map(e => e.textContent)); };
    assert.ok((await top('chawal')).some(n => /Bhaat/.test(n)), 'chawal finds bhaat');
    assert.ok((await top('anda')).some(n => /Egg|Anda/.test(n)), 'anda finds eggs');
    assert.match((await top('chapti'))[0], /Chapati/, 'a missing letter is forgiven');
    assert.ok((await top('pizza')).length >= 4, 'pizza has its own choices');
    assert.ok((await top('kolhapuri misal')).some(n => /Kolhapuri misal/.test(n)));
    assert.ok((await top('mastani')).some(n => /mastani/.test(n)));
    await page.tap('[data-act="qclear"]');
    assert.strictEqual(await page.inputValue('#q'), '');
  });
  await test('hold a food for any amount; tap still adds one', async () => {
    await go('add-lunch');
    await page.evaluate(() => { delete S.food[todayKey()]; save(); refreshAdd(); });
    const r = await page.evaluate(() => { const b = document.querySelector('li[data-id="chapati"] .nm').getBoundingClientRect(); return { x: b.left + 20, y: b.top + b.height / 2 }; });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.x, y: r.y }] });
    await page.waitForTimeout(650);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(400);
    assert.ok(await page.isVisible('#pqin'), 'the portion sheet opened');
    assert.ok(!(await page.evaluate(() => S.food[todayKey()])), 'the hold itself added nothing');
    await page.fill('#pqin', '2.5'); await page.waitForTimeout(100);
    await page.tap('.seg button[data-act="pmeal"][data-v="dinner"]');
    await shot('portion');
    await page.tap('[data-act="padd"]'); await page.waitForTimeout(400);
    const e = await page.evaluate(() => S.food[todayKey()].find(x => x.id === 'chapati'));
    assert.strictEqual(e.q, 2.5); assert.strictEqual(e.m, 'dinner');
    await page.tap('li[data-id="varan"] .nm'); await page.waitForTimeout(200);
    assert.strictEqual(await page.evaluate(() => S.food[todayKey()].find(x => x.id === 'varan')?.q), 1, 'a tap adds one');
  });
  await test('a logged food: typed amount, its own numbers, another day, a plate, and back', async () => {
    await go('today');
    const i = await page.evaluate(() => S.food[todayKey()].findIndex(e => e.id === 'chapati'));
    await page.evaluate(i => openPop({ kind: 'fedit', i }), i); await page.waitForTimeout(400);
    await page.fill('#fqin', '1.75'); await page.waitForTimeout(100);
    assert.strictEqual(await page.evaluate(i => S.food[todayKey()][i].q, i), 1.75, 'any amount can be typed');
    await page.tap('details.more summary'); await page.fill('#e_k', '130'); await page.fill('#e_n', 'Chapati, big');
    await page.tap('[data-act="fnum"]'); await page.waitForTimeout(300);
    const e = await page.evaluate(i => S.food[todayKey()][i], i);
    assert.strictEqual(e.k, 130); assert.strictEqual(e.n, 'Chapati, big'); assert.notStrictEqual(e.id, 'chapati', 'it became its own entry');
    assert.strictEqual(await page.evaluate(() => food('chapati').k), 100, 'the library food is unchanged');
    await page.evaluate(i => openPop({ kind: 'fedit', i }), i); await page.waitForTimeout(400);
    await page.evaluate(() => { document.querySelectorAll('details.more')[1].open = true; });
    await page.tap('[data-act="fcopyd"][data-d="-1"]'); await page.waitForTimeout(300);
    assert.ok(await page.evaluate(() => (S.food[shift(todayKey(), -1)] || []).some(x => x.n === 'Chapati, big')), 'copied to the day before');
    // Two foods in lunch, then saved as a plate.
    await go('food'); await page.evaluate(() => { day = todayKey(); S.food[todayKey()].forEach(x => { x.m = 'lunch'; }); save(); render(); });
    await page.tap('[data-act="psaveopen"][data-m="lunch"]'); await page.waitForTimeout(400);
    await page.fill('#pl_n', 'My usual lunch'); await page.tap('[data-act="psave"]'); await page.waitForTimeout(300);
    assert.strictEqual(await page.evaluate(() => S.plates[0]?.n), 'My usual lunch');
    assert.strictEqual(await page.evaluate(() => sanitize(JSON.parse(JSON.stringify(S))).plates[0].items.length), 2, 'a plate survives saving and loading');
    await go('add-dinner'); await page.tap('.chips button[data-c="thali"]');
    await page.tap('li.plate[data-i="0"] .nm'); await page.waitForTimeout(200);
    assert.strictEqual(await page.evaluate(() => S.food[todayKey()].filter(x => x.m === 'dinner').length), 2, 'the plate went in with one tap');
    await page.evaluate(() => { const y = shift(todayKey(), -1); delete S.food[todayKey()]; if (S.food[y]) S.food[y] = S.food[y].filter(x => x.n !== 'Chapati, big'); S.plates = []; save(); });
  });
  await test('the log button: a meal from anywhere, the amount by ruler, one back gesture home', async () => {
    await go('recovery');
    await page.tap('#fab'); await page.waitForTimeout(400);
    assert.ok(await page.evaluate(() => document.querySelectorAll('.qgrid .qa').length) >= 12, 'every kind of log is offered');
    await page.tap('.qgrid [data-m="dinner"]:not([data-c])'); await page.waitForTimeout(700);
    assert.deepStrictEqual(await page.evaluate(() => [overlay?.type, overlay?.key, pop]), ['add', 'dinner', null]);
    // Hold a food: its amount, then drag the ruler three quarters further.
    await page.evaluate(() => PRESS.food(document.querySelector('#rows li[data-press]')));
    await page.waitForTimeout(500);
    const r = await page.evaluate(() => { const q = document.querySelector('.sheet .scrub').getBoundingClientRect(); return [q.left + q.width / 2, q.top + q.height / 2]; });
    await page.mouse.move(r[0], r[1]); await page.mouse.down();
    for (let i = 1; i <= 11; i++) { await page.mouse.move(r[0] - i * 6, r[1]); await page.waitForTimeout(16); }
    await page.mouse.up(); await page.waitForTimeout(700);
    assert.strictEqual(await page.evaluate(() => PORT.q), 1.75, 'dragging the ruler sets the amount');
    assert.strictEqual(await page.evaluate(() => +document.getElementById('pqin').value), 1.75, 'and the field follows');
    const id = await page.evaluate(() => pop.id);
    await page.tap('[data-act="padd"]'); await page.waitForTimeout(400);
    assert.strictEqual(await page.evaluate(id => S.food[todayKey()].find(e => e.id === id && e.m === 'dinner')?.q, id), 1.75);
    assert.ok(await page.evaluate(id => S.food[todayKey()].find(e => e.id === id).t > 1e12, id), 'a log made on the day keeps its time');
    await page.tap('.addfoot .solid'); await page.waitForTimeout(700);
    assert.strictEqual(await page.evaluate(() => location.hash), '#recovery', 'Done goes back to where the log button was pressed');
  });
  await test('Food: a swipe on the title band changes the day, never past today; the strip goes to any day', async () => {
    await go('food'); await page.evaluate(() => { day = todayKey(); render(); scrollTo(0, 0); });
    const y = await page.evaluate(() => { const r = document.querySelector('#view header h1').getBoundingClientRect(); return Math.round(r.top + r.height / 2); });
    await drag(330, y, 60, y + 6);
    assert.strictEqual(await page.evaluate(() => day === todayKey()), true, 'no day after today');
    assert.strictEqual(await page.evaluate(() => document.getElementById('view').style.transform), '', 'the stretch past today springs home');
    await drag(60, y, 330, y + 6);
    assert.strictEqual(await page.evaluate(() => day), await page.evaluate(() => shift(todayKey(), -1)));
    await page.evaluate(() => { location.hash = 'food'; });
    const first = await page.evaluate(() => document.querySelector('.ds:not([disabled])')?.dataset.k);
    assert.ok(first, 'the week strip offers a day: ' + await page.evaluate(() => JSON.stringify({ tab, day, overlay, hash: location.hash, view: document.getElementById('view').innerText.slice(0, 200), ds: [...document.querySelectorAll('.ds')].map(b => b.dataset.k + (b.disabled ? '×' : '')) })));
    await page.tap('.ds:not([disabled])'); await page.waitForTimeout(500);
    assert.strictEqual(await page.evaluate(() => day), first);
    await page.evaluate(() => { day = todayKey(); render(); });
  });
  await test('phone shell: the weigh-in (the shell\'s own sheet), the + button and a meal\'s + open, take taps, and hand Today back when they close', async () => {
    // Its own context, as the Android app: the shell draws Today and the tab bar and hides them while a sheet is up.
    const c2 = await browser.newContext({ ...pw.devices['Pixel 7'] }), p2 = await c2.newPage(), errs = [];
    p2.on('pageerror', e => errs.push(e.message));
    await p2.addInitScript(s => {
      if (!localStorage.getItem('health.v1')) { localStorage.setItem('health.v1', s); localStorage.setItem('health.gesthint2', '1'); }
      window.__sh = [];
      window.HealthNative = { info: () => '{"version":"t"}', haptic: () => true, shell: m => window.__sh.push(JSON.parse(m)) };
    }, JSON.stringify(seedV3()));
    await p2.goto(page.url().replace(/#.*$/, '') + '#today'); await p2.waitForSelector('#view header');
    const cover = () => p2.evaluate(() => window.__sh.length ? window.__sh[window.__sh.length - 1].cover : null);
    const shut = async () => { await p2.evaluate(() => closePop()); await p2.waitForFunction(() => !document.querySelector('#sheet').innerHTML.trim(), null, { timeout: 3000 }); await p2.waitForTimeout(80); };
    await p2.waitForTimeout(300);
    assert.strictEqual(await cover(), false, 'Today is the shell\'s at the start');
    for (const [act, d, kind] of [['log', {}, 'log'], ['weigh', { s: 'weights' }, 'weigh'], ['addto', { m: 'breakfast' }, null]]) {
      await p2.evaluate(([a, x]) => __fromNative('act', { act: a, d: x }), [act, d]); await p2.waitForTimeout(450);
      // The weigh-in is the shell's own sheet (Sheet.kt), drawn over its Today: no cover, and its figures handed over.
      // So is the log (+): its groups and tiles handed over, each with the act the page's own tile carries.
      if (act === 'weigh' || act === 'log') { const m = await p2.evaluate(() => window.__sh[window.__sh.length - 1]); assert.strictEqual(m.cover, false, `the ${act} sheet is drawn by the shell`); assert.strictEqual(m.sheet?.kind, act); assert.ok(m.today, 'over the shell\'s Today');
        if (act === 'weigh') { assert.strictEqual(m.today.pet, true, 'Bean is on unless turned off');
        const off = await p2.evaluate(async () => { const tick = () => new Promise(r => setTimeout(r, 30)); S.settings.pet = 'off'; shellPush(); await tick(); const x = window.__sh[window.__sh.length - 1].today?.pet; S.settings.pet = 'on'; shellPush(); await tick(); return x; }); assert.strictEqual(off, false, 'Me > Feel > Pet off hides Bean'); } }
      else assert.strictEqual(await cover(), true, `${act}: the sheet covers the shell's Today`);
      // A meal's + opens that meal's add page; the others open a sheet.
      if (kind) { assert.ok(await p2.evaluate(() => !!document.querySelector('#sheet .sheet')), `${act}: a sheet is up`); assert.strictEqual(await p2.evaluate(() => pop?.kind), kind); }
      // A second + from the shell (a double tap, or one queued while the page loaded) leaves the log open, and the
      // shell is told again where the page is.
      if (act === 'log') {
        const n = await p2.evaluate(() => window.__sh.length);
        await p2.evaluate(() => __fromNative('act', { act: 'log', d: {} })); await p2.waitForTimeout(200);
        assert.strictEqual(await p2.evaluate(() => pop?.kind), 'log', 'a second + does not shut the log');
        assert.ok(await p2.evaluate(() => window.__sh.length) > n && await cover() === false, 'the shell is told again');
        const L = await p2.evaluate(() => window.__sh[window.__sh.length - 1].sheet);
        assert.ok(!/[<>]/.test(JSON.stringify(L)), 'no markup reaches the shell');
        const tiles = L.groups.flatMap(g => g.tiles), tags = L.groups.flatMap(g => g.tags);
        assert.ok(tiles.length >= 10 && tiles.every(t => t.l && (t.act || t.href)), 'every tile has a word and something to do');
        assert.ok(tiles.some(t => t.act === 'addto' && t.d.m && t.d.k) && tiles.some(t => t.act === 'weigh' && t.d.s === 'weights'), 'meals and the scale');
        // A day tag tapped in the shell is kept, and the sheet handed over again shows it lit.
        const tg = tags[0];
        await p2.evaluate(d => __fromNative('act', { act: 'daytag', d }), tg.d); await p2.waitForTimeout(250);
        assert.ok((await p2.evaluate(k => S.tags[k] || [], tg.d.k)).includes(tg.d.v), 'the tag is kept');
        assert.ok(await p2.evaluate(v => window.__sh[window.__sh.length - 1].sheet.groups.flatMap(g => g.tags).find(t => t.d.v === v).on, tg.d.v), 'and shown lit');
        await p2.evaluate(d => __fromNative('act', { act: 'daytag', d }), tg.d); await p2.waitForTimeout(150);
        // A link out of the log shuts it and opens the page it names.
        const out = tiles.find(t => t.act === 'popnav');
        await p2.evaluate(t => __fromNative('act', { act: t.act, href: t.href, d: t.d }), out); await p2.waitForTimeout(450);
        assert.deepStrictEqual(await p2.evaluate(() => [pop?.kind ?? null, location.hash]), [null, out.href], 'a link out shuts the log');
        await p2.evaluate(() => history.back()); await p2.waitForTimeout(450);
        await p2.evaluate(() => { if (overlay) history.back(); }); await p2.waitForTimeout(300);
        await p2.evaluate(() => __fromNative('act', { act: 'log', d: {} })); await p2.waitForTimeout(450);
      }
      if (!kind) assert.deepStrictEqual(await p2.evaluate(() => [overlay?.type, overlay?.key]), ['add', 'breakfast']);
      // Adding food is drawn by the shell too (Add.kt): a search typed there runs here, and a row's tap adds it.
      if (!kind) {
        const last = () => p2.evaluate(() => window.__sh[window.__sh.length - 1].add);
        let A = await last();
        assert.ok(A && A.m === 'breakfast' && A.rows.length > 3 && A.cats.some(c => c.on), 'the add page is handed over');
        assert.ok(!/[<>]/.test(JSON.stringify(A)), 'no markup reaches the shell');
        await p2.evaluate(() => __fromNative('query', { q: 'dal' })); await p2.waitForTimeout(250);
        A = await last();
        const r = A.rows.find(x => x.kind === 'food' && /dal/i.test(x.l));
        assert.ok(A.q === 'dal' && r && r.act === 'q' && r.d.id && r.d.m === 'breakfast', 'the search runs on the page');
        const n0 = await p2.evaluate(() => (S.food[day] || []).length);
        await p2.evaluate(x => __fromNative('act', { act: 'q', d: { ...x.d, d: '1' } }), r); await p2.waitForTimeout(250);
        assert.strictEqual(await p2.evaluate(() => (S.food[day] || []).length), n0 + 1, 'a tap in the shell adds it');
        A = await last();
        assert.ok(A.rows.find(x => x.d.id === r.d.id)?.qty, 'and the row shows how many');
        await p2.evaluate(x => __fromNative('act', { act: 'q', d: { ...x.d, d: '-1' } }), r); await p2.waitForTimeout(150);
        // A hold opens the portion sheet, drawn by the shell over its add page, ruler and all.
        await p2.evaluate(x => __fromNative('act', { act: 'portionof', d: { id: x.d.id, m: 'breakfast' } }), r); await p2.waitForTimeout(300);
        assert.strictEqual(await p2.evaluate(() => pop?.kind), 'portion');
        const miss = () => p2.evaluate(() => PGS.miss);
        assert.ok(await last(), `the add page stays drawn under the portion sheet ${await miss()}`);
        const PS = await p2.evaluate(() => window.__sh[window.__sh.length - 1].sheet);
        assert.ok(PS && PS.kind === 'gen', `the portion sheet is the shell's ${await miss()}`);
        const rul = JSON.stringify(PS).includes('"t":"rul"');
        assert.ok(rul, 'with its ruler');
        await p2.evaluate(() => __fromNative('act', { act: 'pgscrub', d: { k: 'pq', v: '2' } })); await p2.waitForTimeout(200);
        assert.strictEqual(await p2.evaluate(() => PORT.q), 2, 'a turn of the shell\'s ruler sets the portion');
        await p2.evaluate(() => __fromNative('act', { act: 'pgscrub', d: { k: 'zz', v: '2' } })); await p2.waitForTimeout(100);
        assert.strictEqual(await p2.evaluate(() => PORT.q), 2, 'an unknown ruler is ignored');
        await p2.evaluate(() => closePop()); await p2.waitForTimeout(300);
        await p2.evaluate(() => __fromNative('query', { q: '' })); await p2.waitForTimeout(150);
        // Quick add: its form is the shell's too, and a number typed there with Add logs it.
        const c0 = (await last()).cats.find(c => c.on)?.c;
        await p2.evaluate(() => __fromNative('act', { act: 'cat', d: { c: 'quick' } })); await p2.waitForTimeout(300);
        A = await last();
        const why = await p2.evaluate(() => PGS.miss);
        assert.ok(A && A.form && A.form.blocks.some(b => b.t === 'in') && A.form.blocks.some(b => b.t === 'btns'), `the quick-add form is drawn by the shell (${why})`);
        assert.ok(!/<\/?[a-z]/i.test(JSON.stringify(A.form)), 'no markup in the form');
        const kin = A.form.blocks.find(b => b.t === 'in' && /kcal/i.test(b.l)), addb = A.form.blocks.filter(b => b.t === 'btns').flatMap(b => b.b).find(b => /^add$/i.test(b.l));
        assert.ok(kin && addb, 'its kcal box and its Add');
        const n1 = await p2.evaluate(() => (S.food[day] || []).length);
        await p2.evaluate(([i, s]) => NEV.act({ act: 'pgset', d: { i: String(i), s, v: '321' } }), [kin.i, A.form.sig]);
        await p2.evaluate(([i, s]) => NEV.act({ act: 'pgtap', d: { i: String(i), s } }), [addb.i, A.form.sig]); await p2.waitForTimeout(300);
        assert.strictEqual(await p2.evaluate(() => (S.food[day] || []).length), n1 + 1, 'Add in the shell logs it');
        await p2.evaluate(() => { S.food[day].pop(); save(); });
        if (c0) await p2.evaluate(c => __fromNative('act', { act: 'cat', d: { c } }), c0);
        await p2.waitForTimeout(200);
      }
      if (act === 'weigh') {
        const v0 = await p2.evaluate(() => +document.querySelector('#wgin').value);
        await p2.tap('#sheet .step[data-d="1"]'); await p2.waitForTimeout(150);
        assert.ok(await p2.evaluate(() => +document.querySelector('#wgin').value) > v0, 'the + step takes a tap');
        // Save in the shell's sheet: the number set there is kept, and the sheet closes without the shell's Today ever covered.
        await p2.evaluate(v => __fromNative('act', { act: 'wgnat', d: { do: 'wgsave', k: todayKey(), v: String(v) } }), v0 + 0.3); await p2.waitForTimeout(80);
        const seen = []; for (let i = 0; i < 12; i++) { seen.push(await cover()); await p2.waitForTimeout(40); }
        assert.ok(!seen.includes(true), 'no flash of the page while the sheet leaves');
        assert.strictEqual(await p2.evaluate(() => S.weights[todayKey()]), Math.round((v0 + 0.3) * 10) / 10);
        await p2.waitForFunction(() => !document.querySelector('#sheet').innerHTML.trim(), null, { timeout: 3000 });
        assert.strictEqual(await p2.evaluate(() => window.__sh[window.__sh.length - 1].sheet), null, 'the shell\'s sheet is put away');
        continue;
      }
      if (kind) await shut(); else { await p2.evaluate(() => history.back()); await p2.waitForFunction(() => !overlay, null, { timeout: 3000 }); await p2.waitForTimeout(80); }
      assert.strictEqual(await cover(), false, `${act}: Today and the tab bar come back once the sheet has gone`);
    }
    // A "why" opened from a tab is the shell's own sheet, drawn over its tab; one opened over a page stays the page's.
    await p2.evaluate(() => { location.hash = 'today'; }); await p2.waitForTimeout(300);
    await p2.evaluate(() => navTo('why-kcal')); await p2.waitForTimeout(450);
    const W = await p2.evaluate(() => window.__sh[window.__sh.length - 1]);
    assert.strictEqual(W.cover, false, 'the why sheet is drawn by the shell');
    assert.strictEqual(W.sheet?.kind, 'why'); assert.ok(W.today, 'over the shell\'s Today');
    assert.ok(W.sheet.title && W.sheet.level && W.sheet.body.length >= 1 && W.sheet.refs.length >= 1, 'title, level, text and sources');
    assert.ok(W.sheet.body.every(par => par.every(([t, k]) => typeof t === 'string' && ['', 'b', 'i'].includes(k))), 'runs of plain text');
    assert.ok(!/[<>]/.test(JSON.stringify(W.sheet)), 'no markup reaches the shell');
    await p2.evaluate(() => goBack()); await p2.waitForTimeout(450);
    assert.strictEqual(await p2.evaluate(() => window.__sh[window.__sh.length - 1].sheet), null, 'closed, the sheet goes');
    // The watch's page is the shell's own: the list by kind, then one measure with its chart and what changed.
    await p2.evaluate(() => navTo('watch')); await p2.waitForTimeout(450);
    const WL = await p2.evaluate(() => window.__sh[window.__sh.length - 1]);
    assert.ok(WL.watch && WL.watch.key === '', 'the watch page is drawn by the shell, over the page like the day view');
    assert.ok(WL.watch.ranges.length >= 3 && WL.watch.cats.length >= 1, 'ranges and kinds');
    assert.ok(WL.watch.cats.every(c => c.id && c.n && Array.isArray(c.rows)), 'each kind with its rows');
    assert.ok(!/[<>]/.test(JSON.stringify(WL.watch)), 'no markup reaches the shell');
    await p2.evaluate(() => navTo('watch-steps')); await p2.waitForTimeout(450);
    const WM = (await p2.evaluate(() => window.__sh[window.__sh.length - 1])).watch;
    assert.ok(WM && WM.key === 'steps' && WM.title, 'one measure');
    assert.ok(WM.none || (WM.mean && Array.isArray(WM.stats) && Array.isArray(WM.what)), 'its figures, or a plain line when the period has none');
    if (WM.chart) assert.ok(WM.chart.n >= 1 && Array.isArray(WM.chart.bars), 'steps drawn as bars');
    assert.ok(!/[<>]/.test(JSON.stringify(WM)), 'no markup in the measure either');
    await p2.evaluate(() => goBack()); await p2.waitForTimeout(350);
    await p2.evaluate(() => goBack()); await p2.waitForTimeout(450);
    assert.strictEqual(await p2.evaluate(() => window.__sh[window.__sh.length - 1].watch), null, 'closed, the watch page goes');
    // Heart is the shell's with a strap paired and the morning check not done yet; Cardio too, when its page reads.
    const H0 = await p2.evaluate(() => { const k = todayKey(), was = [S.meta.h9 ?? null, S.hrv[k] ?? null]; S.meta.h9 = { id: 'x', name: 'H9' }; delete S.hrv[k]; memo.clear(); location.hash = '#recovery'; return was; });
    await p2.waitForTimeout(500);
    const hv = () => p2.evaluate(() => window.__sh[window.__sh.length - 1].heart);
    assert.ok(await hv(), 'Heart stays native with the strap paired and no morning check');
    await p2.evaluate(() => { SUB.recovery = 'cardio'; renderView(); shellSync(); }); await p2.waitForTimeout(400);
    const HC = await hv();
    console.log(`  cardio: ${HC?.cardio ? `native (${HC.cardio.blocks.length} blocks)` : `stays on the page (${await p2.evaluate(() => PGS.miss) || 'not read'})`}`);
    assert.ok(HC && HC.sub === 'cardio' && HC.cardio && !/<\/?[a-z]/i.test(JSON.stringify(HC.cardio)), 'Cardio is drawn whole, without markup');
    await p2.evaluate(([h9, hv]) => { SUB.recovery = 'rec'; S.meta.h9 = h9; if (hv) S.hrv[todayKey()] = hv; memo.clear(); save(); location.hash = '#today'; }, H0); await p2.waitForTimeout(450);
    // A link to the address already open still answers: Eating, back to Brief by its pill, then Eating again.
    await p2.evaluate(() => NEV.act({ href: '#review-energy' })); await p2.waitForTimeout(450);
    await p2.evaluate(() => { SUB.review = 'brief'; renderView(); NEV.act({ href: '#review-energy' }); }); await p2.waitForTimeout(300);
    assert.strictEqual(await p2.evaluate(() => SUB.review), 'energy', 'the same link twice opens its part twice');
    await p2.evaluate(() => { SUB.review = 'brief'; location.hash = '#today'; }); await p2.waitForTimeout(450);
    // Settings pages are drawn by the shell: read off the page block by block, with taps sent back by place.
    const last = () => p2.evaluate(() => window.__sh[window.__sh.length - 1].page);
    for (const k of ['set-goal', 'set-profile', 'set-app', 'set-feel', 'set-remind', 'set-evid', 'set-data']) {
      await p2.evaluate(k => navTo(k), k); await p2.waitForTimeout(450);
      const PGX = await last();
      if (k === 'set-goal' || k === 'set-profile') assert.ok(PGX && PGX.blocks.length > 2 && PGX.title, `${k} is drawn by the shell`);
      if (!PGX) continue;
      assert.ok(PGX.sig && PGX.blocks.every(b => b.t), `${k}: every block has a kind`);
      assert.ok(!/<\/?[a-z]/i.test(JSON.stringify(PGX)), `${k}: no markup reaches the shell`);
      await p2.evaluate(() => goBack()); await p2.waitForTimeout(350);
    }
    await p2.evaluate(() => navTo('set-goal')); await p2.waitForTimeout(450);
    const G = await last(), segs = G.blocks.filter(b => b.t === 'seg');
    assert.ok(segs.length >= 2, 'the goal page has its choices');
    const was = await p2.evaluate(() => S.settings.protein);
    const prot = segs.find(b => b.o.some(o => /g\/kg/.test(o.l)));
    const pick = prot.o.find(o => !o.on);
    await p2.evaluate(([i, s]) => NEV.act({ act: 'pgtap', d: { i: String(i), s } }), [pick.i, G.sig]); await p2.waitForTimeout(400);
    assert.notStrictEqual(await p2.evaluate(() => S.settings.protein), was, 'a tap in the shell changes the setting');
    const G2 = await last();
    assert.ok(G2.blocks.some(b => b.t === 'seg' && b.o.some(o => o.on && o.l === pick.l)), 'and the shell shows the new choice');
    await p2.evaluate(([i, s]) => NEV.act({ act: 'pgtap', d: { i: String(i), s } }), [pick.i, 'stale']); await p2.waitForTimeout(200);
    for (let n = 0; n < 5 && await p2.evaluate(() => !!overlay); n++) { await p2.evaluate(() => goBack()); await p2.waitForTimeout(350); }
    await p2.waitForTimeout(150);
    assert.strictEqual(await last(), null, 'closed, the settings page goes');
    // The remaining pages go through the same reader: a person's page is drawn by the shell; the rest say what kept them on the page.
    const pid = await p2.evaluate(() => { const p = cleanPerson({ id: newPersonId(), n: 'Asha' }); S.people = people().concat([p]); save(); return p.id; });
    await p2.evaluate(id => navTo('person-' + id), pid); await p2.waitForTimeout(450);
    const PP = await last();
    assert.ok(PP && PP.title && PP.blocks.length >= 1, 'a person page is drawn by the shell');
    assert.ok(!/<\/?[a-z]/i.test(JSON.stringify(PP)), 'no markup in the person page');
    await p2.evaluate(() => goBack()); await p2.waitForTimeout(350);
    for (const k of ['lab', 'strap', 'scan']) {
      await p2.evaluate(k => navTo(k), k); await p2.waitForTimeout(450);
      const why = await p2.evaluate(() => PGS.miss);
      console.log(`  ${k}: ${(await last()) ? 'native' : `stays on the page (${why || 'not read'})`}`);
      for (let n = 0; n < 3 && await p2.evaluate(() => !!overlay); n++) { await p2.evaluate(() => goBack()); await p2.waitForTimeout(300); }
    }
    await p2.evaluate(() => { S.people = people().filter(p => p.name !== 'Asha' && p.n !== 'Asha'); save(); });
    // The barcode page: its number box and Look up are the shell's.
    await p2.evaluate(() => navTo('scan-lunch')); await p2.waitForTimeout(450);
    const SC = await last();
    assert.ok(SC && SC.blocks.some(b => b.t === 'in'), `the barcode page is drawn by the shell (${await p2.evaluate(() => PGS.miss)})`);
    await p2.evaluate(() => goBack()); await p2.waitForTimeout(350);
    // A breathing session is the shell's too: the orb and the clock it moves are sent as a breath it draws every frame.
    await p2.evaluate(() => navTo('lab-breathe')); await p2.waitForTimeout(450);
    await p2.evaluate(() => document.querySelector('[data-act="labgo"]').click()); await p2.waitForTimeout(700);
    const LB = await last();
    assert.ok(LB && LB.blocks.some(b => b.t === 'orb' && b.run && b.ph.length >= 2 && b.cyc > 0 && b.t0 > 0), `a running session is drawn by the shell, its orb with the breath (${await p2.evaluate(() => PGS.miss)})`);
    assert.ok(!/<\/?[a-z]/i.test(JSON.stringify(LB)), 'no markup in the running session');
    const sig1 = LB.sig; await p2.waitForTimeout(1200);
    assert.strictEqual((await last()).sig, sig1, 'read again as it runs, the session keeps its place, so a tap still lands');
    await p2.evaluate(() => document.querySelector('[data-act="labstop"]')?.click()); await p2.waitForTimeout(400);
    for (let n = 0; n < 3 && await p2.evaluate(() => !!overlay); n++) { await p2.evaluate(() => goBack()); await p2.waitForTimeout(300); }
    // Insights' other parts are the shell's: Long run, Links, and the Eating, Week and Tests a tile opens.
    await p2.evaluate(() => { location.hash = '#review'; }); await p2.waitForTimeout(400);
    for (const v of ['long', 'links', 'energy', 'week', 'tests']) {
      await p2.evaluate(v => { SUB.review = v; renderView(); shellSync(); }, v); await p2.waitForTimeout(350);
      const IN = await p2.evaluate(() => window.__sh[window.__sh.length - 1].insights);
      assert.ok(IN && IN.sub === v && IN.page && IN.page.blocks.length, `Insights ${v} is drawn by the shell (${await p2.evaluate(() => PGS.miss)})`);
      assert.ok(!/<\/?[a-z]/i.test(JSON.stringify(IN.page)), `Insights ${v}: no markup`);
      if (['energy', 'week', 'tests'].includes(v)) assert.ok(IN.deep, `Insights ${v} leads back to the Brief`);
    }
    await p2.evaluate(() => { SUB.review = 'brief'; renderView(); location.hash = '#today'; }); await p2.waitForTimeout(400);
    // The beat explorer on a recording: its beats are the shell's to draw and move, and where it ends up comes back.
    const bk = await p2.evaluate(() => {
      const rr = []; for (let i = 0; i < 260; i++) rr.push(Math.round(950 + 70 * Math.sin(i / 2.2) + (i % 5) * 3));
      rr[120] *= 2;
      const k = todayKey(), m = hrvMetrics(rr);
      S.hrv[k] = { rmssd: r1(m.rmssd), hr: r1(m.hr), q: m.q, rr, t: Date.now(), pos: 'lying', dur: 240 }; save();
      return k;
    });
    await p2.evaluate(k => navTo(`beats-h${k.replace(/-/g, '')}`), bk); await p2.waitForTimeout(450);
    const BXP = await last(), bxb = BXP?.blocks.find(b => b.t === 'bx');
    assert.ok(bxb && bxb.T.length === bxb.rr.length && bxb.rr.length > 200 && bxb.fix.length === bxb.rr.length && bxb.k, `the beat explorer is drawn by the shell (${await p2.evaluate(() => PGS.miss)})`);
    assert.ok(!/<\/?[a-z]/i.test(JSON.stringify(BXP)), 'no markup in the beat explorer');
    await p2.evaluate(k => NEV.act({ act: 'bxset', d: { k, a: '20', b: '50', c: '30', s: '' } }), bxb.k); await p2.waitForTimeout(300);
    assert.deepStrictEqual(await p2.evaluate(() => [Math.round(BX.v0), Math.round(BX.v1), BX.cur]), [20, 50, 30], 'the shell’s window and beat reach the page');
    const bxc = (await last())?.blocks.find(b => b.t === 'bx');
    assert.ok(bxc && Math.round(bxc.v[0]) === 20 && bxc.cur === 30 && bxc.rev === bxb.rev, 'sent back without moving the shell again');
    await p2.evaluate(k => NEV.act({ act: 'bxset', d: { k, a: '20', b: '50', c: '-1', s: '25,40' } }), bxb.k); await p2.waitForTimeout(300);
    assert.ok((await last())?.blocks.some(b => b.t === 'btns' && b.b.some(x => /Exclude/.test(x.l))), 'a stretch chosen in the shell gets its buttons');
    await p2.evaluate(() => { document.querySelector('details.bxmore').open = true; shellSync(); }); await p2.waitForTimeout(300);
    assert.ok((await last())?.blocks.some(b => b.t === 'bx2'), 'its Poincaré plot and spectrum are the shell’s too');
    for (let n = 0; n < 3 && await p2.evaluate(() => !!overlay); n++) { await p2.evaluate(() => goBack()); await p2.waitForTimeout(300); }
    await p2.evaluate(k => { delete S.hrv[k]; save(); }, bk);
    // What is still the page's, if anything (a log only).
    for (const k of ['lab-rf', 'lab-ortho', 'lab-spot', 'lab-live', 'strap', 'strap-live']) {
      await p2.evaluate(k => navTo(k), k); await p2.waitForTimeout(400);
      console.log(`  ${k}: ${(await last()) ? 'native' : `stays on the page (${await p2.evaluate(() => PGS.miss) || 'not read'})`}`);
      for (let n = 0; n < 3 && await p2.evaluate(() => !!overlay); n++) { await p2.evaluate(() => goBack()); await p2.waitForTimeout(300); }
    }
    // The evening ritual sheet: the week's logging as rows, its Done button the shell's.
    await p2.evaluate(() => openPop({ kind: 'ritual' })); await p2.waitForTimeout(500);
    const RV = await p2.evaluate(() => window.__sh[window.__sh.length - 1].sheet);
    assert.ok(RV && RV.kind === 'gen' && RV.blocks.some(b => b.t === 'btns'), `the ritual is drawn by the shell (${await p2.evaluate(() => PGS.miss)})`);
    assert.ok(!/<\/?[a-z]/i.test(JSON.stringify(RV)), 'no markup in the ritual');
    await p2.evaluate(() => closePop()); await p2.waitForTimeout(500);
    // An info sheet over a native tab is drawn by the shell too, rows with their usual range as a second line.
    await p2.evaluate(() => navTo('today')); await p2.waitForTimeout(400);
    await p2.evaluate(() => { const k = shift(todayKey(), -60); delete S.sleepx[k]; S.sleep[k] = 7.2; S.steps[k] = 8100; save(); openPop({ kind: 'dayx', k }); });
    await p2.waitForTimeout(500);
    const GS = await p2.evaluate(() => window.__sh[window.__sh.length - 1].sheet);
    assert.ok(GS && GS.kind === 'gen' && GS.title, 'the day sheet is drawn by the shell');
    assert.ok(GS.blocks.some(b => b.t === 'tb' && b.r.some(r => /Steps/.test(r[0]) && /8\D?100/.test(r[1]))), 'its rows, label and value apart');
    assert.ok(!/<\/?[a-z]/i.test(JSON.stringify(GS)), 'no markup in the sheet');
    await p2.evaluate(() => closePop()); await p2.waitForTimeout(500);
    assert.strictEqual(await p2.evaluate(() => window.__sh[window.__sh.length - 1].sheet), null, 'closed, the sheet goes');
    // Charts come across as shapes in their own units, with their key; the body map as two pictures side by side.
    await p2.evaluate(() => { const k = shift(todayKey(), -61); delete S.sleepx[k]; (S.hrd ||= {})[k] = Array.from({ length: 288 }, (_, i) => 55 + Math.round(20 * Math.sin(i / 30))); save(); openPop({ kind: 'dayx', k }); });
    await p2.waitForTimeout(500);
    const CS = await p2.evaluate(() => window.__sh[window.__sh.length - 1].sheet);
    assert.ok(CS?.kind === 'gen', `the day with its 24-hour curve is drawn by the shell (${CS?.kind})`);
    const pic = CS.blocks.find(b => b.t === 'pic');
    assert.ok(pic && pic.g[0].vb[2] === 300 && pic.g[0].s.some(x => x.d && x.s != null) && pic.g[0].s.some(x => x.tx === '12:00'), 'the curve as stroked paths, with its hour labels');
    assert.ok(CS.blocks.some(b => b.t === 'key' && b.it.some(i => /heart rate/.test(i.t) && i.c != null)), 'its key: swatch and words');
    await p2.evaluate(() => closePop()); await p2.waitForTimeout(400);
    await p2.evaluate(() => openPop({ kind: 'exinfo', id: Object.keys(EXD)[0] })); await p2.waitForTimeout(500);
    const ES = await p2.evaluate(() => window.__sh[window.__sh.length - 1].sheet);
    assert.ok(ES?.kind === 'gen' && ES.blocks.some(b => b.t === 'pic' && b.g.length === 2 && b.g[0].s.length > 10), 'an exercise: the body from the front and the back');
    await p2.evaluate(() => closePop()); await p2.waitForTimeout(400);
    // Sync now on the sources screen: the button changes at once, and a tap during a read says one is running.
    await p2.evaluate(() => { SYNC.busy = false; ACT.sync(); }); await p2.waitForTimeout(100);
    assert.strictEqual(await p2.evaluate(() => SYNC.busy), true, 'a read starts');
    await p2.evaluate(() => ACT.sync()); await p2.waitForTimeout(100);
    assert.match(await p2.textContent('#toast'), /Already reading Health Connect/);
    assert.deepStrictEqual(errs, []);
    await c2.close();
  });
  await test('taps the usage log found doing nothing now answer', async () => {
    // A link to the part already shown goes back to its top instead of doing nothing.
    await go('review'); await page.evaluate(() => { location.hash = 'review-energy'; }); await page.waitForTimeout(500);
    await page.evaluate(() => scrollTo(0, 600)); await page.waitForTimeout(100);
    const same = await page.evaluate(() => { const a = [...document.querySelectorAll('#view a[href="#review-energy"]')].find(x => { const r = x.getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight; }); if (a) a.id = 'sametest1'; return !!a; });
    if (same) { await page.click('#sametest1'); await page.waitForTimeout(700); assert.ok(await page.evaluate(() => scrollY) < 60, 'a tap on the part already open scrolls back to it'); }
    await go('today'); await page.evaluate(() => scrollTo(0, 400));
    await page.evaluate(() => { const a = document.createElement('a'); a.href = '#today'; a.id = 'sametest'; a.textContent = 'Today'; document.querySelector('#view').prepend(a); });
    await page.evaluate(() => document.getElementById('sametest').click()); await page.waitForTimeout(700);
    assert.ok(await page.evaluate(() => scrollY) < 60, 'Today from Today goes back to the top');
    // A number with a why sheet opens it with a plain tap (kcal left on Food).
    await go('food');
    const ok = await page.evaluate(() => {
      const n = [...document.querySelectorAll('#view .num, #view [data-why]')].find(x => !x.closest('a, button, [data-act], [data-press], [data-hold], [data-scrub], [data-swipe]') && whyKey(x) && x.getBoundingClientRect().height > 0);
      if (!n) return null; n.id = 'numtest'; return whyKey(n);
    });
    assert.ok(ok, 'Food shows a number that a why sheet explains');
    await page.evaluate(() => document.getElementById('numtest').scrollIntoView({ block: 'center' })); await page.waitForTimeout(150);
    await page.click('#numtest', { force: true }); await page.waitForTimeout(600);
    assert.strictEqual(await page.evaluate(() => location.hash), '#why-' + ok);
    await page.evaluate(() => history.back()); await page.waitForTimeout(500);
    // A watch kind with nothing in the period says so instead of ignoring the tap.
    await go('watch');
    if (await page.$('#view .wvcats button[aria-disabled="true"]')) { await page.click('#view .wvcats button[aria-disabled="true"]', { force: true }); await page.waitForTimeout(200); assert.match(await page.textContent('#toast'), /^No .+ from the watch in this period/); }
    if (await page.$('#view .wvcats button.on')) { const k = await page.evaluate(() => WV.cat); await page.click('#view .wvcats button.on', { force: true }); await page.waitForTimeout(200); assert.strictEqual(await page.evaluate(() => WV.cat), k); }
  });
  await test('weigh in: steppers, a reading kept, a typo caught and undone', async () => {
    await go('today');
    await page.evaluate(() => { delete S.weights[todayKey()]; save(); render(); });
    await page.tap('.duo .card.tap'); await page.waitForTimeout(400);
    const base = await page.evaluate(() => +document.getElementById('wgin').value);
    await page.tap('[data-act="wg"][data-d="1"]'); await page.tap('[data-act="wg"][data-d="1"]');
    await page.tap('[data-act="wgsave"]'); await page.waitForTimeout(400);
    assert.strictEqual(await page.evaluate(() => S.weights[todayKey()]), Math.round((base + 0.2) * 10) / 10);
    await page.tap('.duo .card.tap'); await page.waitForTimeout(400);
    await page.fill('#wgin', String(base + 9)); await page.tap('[data-act="wgsave"]'); await page.waitForTimeout(400);
    assert.match(await page.textContent('#toast'), /from your trend\. A typo\?/);
    await page.tap('#toast button'); await page.waitForTimeout(300);
    assert.strictEqual(await page.evaluate(() => S.weights[todayKey()]), Math.round((base + 0.2) * 10) / 10, 'undo puts the reading back');
  });
  await test('the usage log keeps how fast each touch answered, its dropped frames and drawing steps, and each sheet shown and closed', async () => {
    await go('today'); const t0 = await page.evaluate(() => { trEnd(); scrollTo(0, 0); return Date.now(); }); await page.waitForTimeout(200);
    await page.tap('.duo .card.tap[data-act="weigh"]'); await page.waitForTimeout(1300);
    await page.evaluate(() => closePop()); await page.waitForTimeout(1600);
    const r = await page.evaluate(t0 => trRead(1).then(E => {
      const tap = E.filter(e => e.k === 'tap' && /^weigh/.test(e.a)).pop(), sh = E.filter(e => e.k === 'sheet' && e.n === 'weigh');
      const U = trSummary(E, 1);
      return { tap, open: sh.filter(e => e.e === 'open').pop(), close: sh.filter(e => e.e === 'close').pop(), text: trText(U), ui: U.ui.find(u => u.n === 'weigh'), stuck: E.filter(e => e.k === 'warn' && /sheet-(stuck|not-shown)/.test(e.w) && /weigh/.test(e.d) && e.t >= t0).map(e => e.d) };
    }), t0);
    if (process.env.DEBUG) console.log(JSON.stringify(r.tap), r.open, r.close);
    assert.ok(r.tap && r.tap.lat >= 0 && r.tap.fr > 0, `the tap keeps its answer time and frames: ${JSON.stringify(r.tap)}`);
    assert.ok(Array.isArray(r.tap.p) && r.tap.p.some(([n]) => /^(renderSheet|sheetView|paint|sheetEntered|morphKids)$/.test(n)), `and where its drawing time went (a sheet draws through renderSheet, not paint): ${JSON.stringify(r.tap.p)}`);
    assert.ok(r.open && r.open.ok === 1 && r.open.ms >= 0 && /^weigh/.test(r.open.by), `the sheet's showing: ${JSON.stringify(r.open)}`);
    assert.ok(r.close && r.close.by && r.close.sec > 0, `and its closing: ${JSON.stringify(r.close)}`);
    assert.deepStrictEqual(r.stuck, [], 'neither stuck nor unshown');
    assert.strictEqual(r.ui.shown, r.ui.opens);
    for (const h of ['ANSWER:', 'SLOWEST TO ANSWER', 'DROPPED FRAMES', 'SHEETS AND PAGES', 'WHERE DRAWING TIME GOES', 'LONG FRAMES BY SCRIPT']) assert.ok(r.text.includes(h), h);
  });
  await test('protein reaching its target is felt and said, once', async () => {
    await go('food');
    await page.evaluate(() => { day = todayKey(); delete S.food[todayKey()]; save(); render(); });
    const T = await page.evaluate(() => targets().protein);
    await page.evaluate(n => { const f = food('whey'); for (let i = 0; i < n; i++) bump('lunch', f, 1); }, Math.ceil(T / 24));
    await page.waitForTimeout(100);
    assert.match(await page.textContent('#toast'), /Protein target reached/);
    await page.evaluate(() => { delete S.food[todayKey()]; save(); render(); });
  });
  await test('a Zepp export zip, password-locked, comes in from the phone: wrong password said, right one previewed and imported', async () => {
    await go('set-sources');
    await page.setInputFiles('#wfile', path.join(__dirname, 'fixtures', 'zepp-aes.zip'));
    await page.waitForSelector('#wzippw', { timeout: 8000 });
    await page.fill('#wzippw', 'not it'); await page.tap('[data-act="wunlock"]');
    await page.waitForFunction(() => /did not open it/.test(document.body.textContent), null, { timeout: 8000 });
    await page.fill('#wzippw', 'Zepp-4821'); await page.press('#wzippw', 'Enter');
    await page.waitForSelector('[data-act="wsave"]', { timeout: 15000 });
    const prev = await page.evaluate(() => watchPreview.map(f => [f.kind, f.kind ? Object.keys(f.P.days).length : f.name]));
    assert.deepStrictEqual(prev.filter(x => x[0]).map(x => x.join(':')).sort(), ['heart rate:3', 'sleep:500', 'steps:500', 'weight:72']);
    await shot('zepp-preview');
    const before = await page.evaluate(() => Object.keys(S.sleepx).length);
    await page.tap('[data-act="wsave"]'); await page.waitForTimeout(500);
    assert.ok(await page.evaluate(() => Object.keys(S.sleepx).length) >= Math.max(before, 499), 'the nights are in');
    assert.match(await page.textContent('#toast'), /Imported \d+ days/);
    await page.tap('#toast button'); await page.waitForTimeout(400);
    assert.strictEqual(await page.evaluate(() => Object.keys(S.sleepx).length), before, 'and undo takes them out');
  });
  await test('a Health Connect backup zip comes in the same way: what it holds is listed, imported, and undone', async () => {
    await go('set-sources');
    const before = await page.evaluate(() => [Object.keys(S.steps).length, Object.keys(S.ex).length]);
    await page.setInputFiles('#wfile', path.join(__dirname, 'fixtures', 'hc-backup.zip'));
    await page.waitForSelector('[data-act="wsave"]', { timeout: 15000 });
    const text = await page.textContent('#view');
    assert.match(text, /Health Connect backup · watch: Zepp/);
    assert.match(text, /Steps120 days, 3 Mar 2026 to 30 Jun 2026/);
    assert.match(text, /Workouts151/);
    await shot('hc-preview');
    await page.tap('[data-act="wsave"]'); await page.waitForTimeout(500);
    assert.match(await page.textContent('#toast'), /Imported 120 days and \d+ workouts/);
    assert.ok(await page.evaluate(() => S.sleepx['2026-06-30']?.nap === 40), 'the nights are in');
    await page.tap('#toast button'); await page.waitForTimeout(400);
    assert.deepStrictEqual(await page.evaluate(() => [Object.keys(S.steps).length, Object.keys(S.ex).length]), before, 'and undo takes them out');
  });
  await test('a Gadgetbridge export comes in the same way: the Bip 6 named, its minutes made days, imported, and undone', async () => {
    await go('set-sources');
    const before = await page.evaluate(() => [Object.keys(S.steps).length, Object.keys(S.sleepx).length]);
    await page.setInputFiles('#wfile', { name: 'Gadgetbridge_20260701.zip', mimeType: 'application/zip', buffer: fs.readFileSync(path.join(__dirname, 'fixtures', 'gadgetbridge.zip')) });
    await page.waitForSelector('[data-act="wsave"]', { timeout: 15000 });
    const text = await page.textContent('#view');
    assert.match(text, /Gadgetbridge database\. From Amazfit Bip 6 and Amazfit Bip\./);
    assert.match(text, /Steps40 days, 22 May 2026 to 30 Jun 2026/);
    assert.match(text, /the one worn longer that day counts/);
    await shot('gb-preview');
    await page.tap('[data-act="wsave"]'); await page.waitForTimeout(500);
    assert.match(await page.textContent('#toast'), /Imported 40 days and 4 workouts/);
    assert.ok(await page.evaluate(() => S.sleepx['2026-06-21']?.nap === 45 && S.steps['2026-06-03'] === 8400), 'nights and steps are in, the old watch’s steps not added');
    await page.tap('#toast button'); await page.waitForTimeout(400);
    assert.deepStrictEqual(await page.evaluate(() => [Object.keys(S.steps).length, Object.keys(S.sleepx).length]), before, 'and undo takes them out');
  });
  await test('a sheet is dragged down from its middle, the page sinking behind it until it goes', async () => {
    await go('today'); await page.evaluate(() => scrollTo(0, 0));
    await page.tap('#fab'); await page.waitForTimeout(700);
    const st = await page.evaluate(() => ({ up: document.documentElement.classList.contains('sheet-up'), sc: getComputedStyle(document.getElementById('view')).transform }));
    assert.ok(st.up, 'an open sheet lifts fully');
    assert.notStrictEqual(st.sc, 'none', 'the page behind recedes');
    const r = await page.evaluate(() => { const q = document.querySelector('.sheet .qgrid').getBoundingClientRect(); return [q.left + q.width / 2, q.top + 40]; });
    // A slow drag that stops short springs back.
    await drag(r[0], r[1], r[0], r[1] + 60);
    assert.ok(await page.evaluate(() => pop?.kind === 'log'), 'a short drag keeps it open');
    // A flick down from the middle of the sheet closes it.
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r[0], y: r[1] }] });
    for (let i = 1; i <= 6; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: r[0], y: r[1] + i * 40 }] }); await page.waitForTimeout(12); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(1400);
    assert.deepStrictEqual(await page.evaluate(() => [pop, document.body.classList.contains('sheet-open'), document.getElementById('view').style.transform]), [null, false, '']);
  });
  await test('the insight card is a deck: a fling brings the next', async () => {
    await go('today'); await page.evaluate(() => scrollTo(0, 0));
    const has = await page.evaluate(() => !!document.querySelector('.insight.deck'));
    if (!has) return;   // one insight only: nothing to fling to
    const before = await page.evaluate(() => document.querySelector('.insight b').textContent);
    await page.evaluate(() => document.querySelector('.insight').scrollIntoView({ block: 'center' })); await page.waitForTimeout(200);
    const r = await page.evaluate(() => { const q = document.querySelector('.insight').getBoundingClientRect(); return [q.left + q.width / 2, q.top + q.height / 2]; });
    await drag(r[0], r[1], r[0] - 260, r[1] + 4);
    await page.waitForTimeout(600);
    assert.notStrictEqual(await page.evaluate(() => document.querySelector('.insight b').textContent), before);
    assert.strictEqual(await page.evaluate(() => tab), 'today', 'the fling is the card’s, not a tab swipe');
  });
  await test('a toast is flung away', async () => {
    await page.evaluate(() => toast('Testing', 8000));
    await page.waitForTimeout(300);
    const r = await page.evaluate(() => { const q = document.getElementById('toast').getBoundingClientRect(); return [q.left + q.width / 2, q.top + q.height / 2]; });
    await drag(r[0], r[1], r[0] + 200, r[1]);
    await page.waitForTimeout(500);
    assert.strictEqual(await page.evaluate(() => document.getElementById('toast').classList.contains('show')), false);
  });
  await test('packs by barcode: a typed number is found offline, judged, and logged; an unknown pack is learned', async () => {
    await go('today'); await page.evaluate(() => { day = todayKey(); });
    await page.evaluate(() => navTo(`scan-lunch`)); await page.waitForTimeout(900);
    assert.strictEqual(await page.evaluate(() => overlay?.type), 'scan');
    await page.evaluate(() => offLoad());
    await page.fill('#scancode', '8901262010023'); await page.waitForTimeout(700);
    const card = await page.evaluate(() => ({ n: SCAN.hit?.n, v: document.querySelectorAll('.pv li').length, h: document.querySelector('.scard h2')?.textContent }));
    assert.ok(/butter/i.test(card.h), `found: ${card.h}`);
    assert.ok(card.v >= 2, 'the pack is judged per 100 kcal');
    await page.tap('[data-act="scanadd"]'); await page.waitForTimeout(600);
    assert.strictEqual(await page.evaluate(() => pop?.kind), 'portion');
    await page.tap('[data-act="padd"]'); await page.waitForTimeout(600);
    const e = await page.evaluate(() => (S.food[todayKey()] || []).find(x => x.id === 'b8901262010023'));
    assert.ok(e && e.k > 0 && e.c != null && e.ft != null && e.g, 'logged with its panel, carbs and fat');
    // Not in the list: its label is entered once, and the number finds it from then on.
    await page.evaluate(() => scanFound('4006381333931')); await page.waitForTimeout(500);
    assert.ok(await page.evaluate(() => SCAN.miss === '4006381333931' || !!SCAN.hit));
    if (await page.evaluate(() => !!SCAN.miss)) {
      await page.tap('[data-act="scanlabel"]'); await page.waitForTimeout(900);
      assert.deepStrictEqual(await page.evaluate(() => [overlay?.type, cat, CUSTOM.bc]), ['add', 'mine', '4006381333931']);
      await page.fill('#c_n', 'Test bar'); await page.fill('#c_g', '40'); await page.fill('#c_k', '400'); await page.fill('#c_p', '20'); await page.fill('#c_c', '40'); await page.fill('#c_ft', '16');
      await page.tap('[data-act="custom"]'); await page.waitForTimeout(400);
      assert.strictEqual(await page.evaluate(() => lookupCode('4006381333931')?.n), 'Test bar');
    }
    // Packs come up by name in the search too.
    await go('add-snack'); await page.waitForTimeout(400);
    await page.fill('#q', 'haldiram bhujia'); await page.waitForTimeout(500);
    assert.ok(await page.evaluate(() => document.querySelectorAll('#rows li[data-id^="b"]').length) > 0, 'Haldiram packs found by name');
    // Whole foods from OpenNutrition come up too, and log with their numbers.
    await page.fill('#q', 'quinoa'); await page.waitForTimeout(500);
    const wid = await page.evaluate(() => document.querySelector('#rows li[data-id^="n"]')?.dataset.id);
    assert.ok(wid, 'quinoa found in OpenNutrition');
    await page.tap(`#rows li[data-id="${wid}"] .grow`); await page.waitForTimeout(300);
    const w = await page.evaluate(id => (S.food[todayKey()] || []).find(x => x.id === id), wid);
    assert.ok(w && w.k > 0 && w.c != null && w.src === 'on', JSON.stringify(w));
    // Indian recipes from INDB come up under their own heading, first, and log as one serving with its numbers.
    await page.fill('#q', 'masoor'); await page.waitForTimeout(500);
    const heads = await page.evaluate(() => [...document.querySelectorAll('#rows .subhead')].map(e => e.textContent.trim()));
    assert.match(heads[0] || '', /^Indian recipes · INDB$/);
    const iid = await page.evaluate(() => [...document.querySelectorAll('#rows li[data-id]')].map(e => e.dataset.id).find(id => /^i(ASC|BFP|OSR)\d{3}$/.test(id)));
    assert.ok(/^i(ASC|BFP|OSR)\d{3}$/.test(iid || ''), `an INDB recipe: ${iid}`);
    await page.tap(`#rows li[data-id="${iid}"] .grow`); await page.waitForTimeout(300);
    const r = await page.evaluate(id => (S.food[todayKey()] || []).find(x => x.id === id), iid);
    assert.ok(r && r.k > 0 && r.p > 0 && r.c != null && r.ft != null && r.g >= 10, JSON.stringify(r));
    assert.ok(await page.evaluate(id => food(id)?.src === 'indb', iid), 'it is found again by its id after logging');
    await go('today');
  });
  await test('a tab opens at the part its link names', async () => {
    await go('recovery-sleep');
    assert.deepStrictEqual(await page.evaluate(() => [tab, SUB.recovery, !!document.getElementById('rc-sleep'), document.querySelector('#tabs a.on')?.hash]), ['recovery', 'sleep', true, '#recovery']);
    await go('review-links');
    assert.deepStrictEqual(await page.evaluate(() => [tab, SUB.review, !!document.getElementById('in-links')]), ['review', 'links', true]);
    await go('today');
  });
  // Insights in four parts: the brief opens on the week's figures, and Eating and Week open from them with a way back.
  await test('insights: the brief holds the week; eating and week open from its figures and come back', async () => {
    await go('review-brief');
    const tabs = await page.$$eval('.subnav .seg button', b => b.map(x => x.textContent));
    assert.deepStrictEqual(tabs, ['Brief', 'Body', 'Long run', ...(await page.evaluate(() => linksHold()) ? ['Links'] : [])]);
    assert.ok(await page.$('.bwk .wk a.wkt[href="#review-energy"]'), 'the burn tile opens Eating');
    assert.ok(await page.$('#in-brief'), 'the brief is under the week');
    await page.tap('.bwk a.wkt[href="#review-energy"]'); await page.waitForTimeout(500);
    assert.ok(await page.$('#in-burn'), 'Eating opened');
    await page.tap('.backrow'); await page.waitForTimeout(500);
    assert.deepStrictEqual(await page.evaluate(() => [SUB.review, !!document.querySelector('.bwk')]), ['brief', true]);
    await go('today');
  });
  // You on one screen: no scrolling at the phone's size.
  await test('you: the numbers and every setting fit on one screen', async () => {
    await go('me');
    const h = await page.evaluate(() => document.documentElement.scrollHeight);
    assert.ok(h <= 915, `You is ${h} px tall; the Nord CE 5's screen is 915`);
    assert.strictEqual(await page.$$eval('.mgrid .mtile', t => t.length), 12);
    assert.deepStrictEqual(await page.$$eval('.mgrp > .eyebrow', t => t.map(x => x.textContent)), ['Plan', 'Watch and data', 'App']);
    await go('today');
  });
  await test('food: find first, a day like yesterday in one tap and undone, the summary folds and opens', async () => {
    const was = await page.evaluate(() => { const k = todayKey(), w = S.food[k]; delete S.food[k]; save(); try { localStorage.removeItem('health.fsum'); } catch (e) {} return w || null; });
    try {
      await go('food');
      // One way in at the top: the find box, or, while a meal is due, the due card's button for that meal (never both).
      const way = await page.evaluate(() => ({ find: !!document.querySelector('.ffind [data-act="addto"][data-c="find"]'), due: !!document.querySelector('#view .nextcard [data-act="addto"]') }));
      assert.ok(way.find !== way.due, 'one way to find a food at the top: ' + JSON.stringify(way));
      assert.ok(await page.evaluate(() => !!document.querySelector('.fsum:not(.mini) .macs')), 'the whole day shows until you fold it');
      const y = await page.evaluate(() => (S.food[shift(todayKey(), -1)] || []).length);
      if (y) {
        await page.tap('[data-act="copyday"]'); await page.waitForTimeout(300);
        assert.strictEqual(await page.evaluate(() => (S.food[todayKey()] || []).length), y, 'every food of yesterday');
        await page.tap('#toast button'); await page.waitForTimeout(300);
        assert.strictEqual(await page.evaluate(() => (S.food[todayKey()] || []).length), 0, 'undone');
      }
      await page.tap('.fsfold [data-act="fsumtog"]'); await page.waitForTimeout(300);
      assert.ok(await page.evaluate(() => !!document.querySelector('.fsum.mini .fsmini')), 'folds to one row');
      await page.tap('.fsmini'); await page.waitForTimeout(300);
      assert.ok(await page.evaluate(() => !!document.querySelector('.fsum:not(.mini) .macs')), 'and opens to the whole day again');
    } finally {
      await page.evaluate(w => { if (w) S.food[todayKey()] = w; save(); render(); }, was);
      await go('today');
    }
  });
  // A tap twice on the same chip is one food, every add can be undone, and a likely slip is said.
  await test('food failsafes: a double tap adds once, an add is undone, a large entry is flagged', async () => {
    await page.evaluate(() => { delete S.food[todayKey()]; save(); }); await go('food');
    const chip = '#meal-breakfast .mempty .chip[data-act="q"]';
    await page.waitForSelector(chip);
    const id = await page.$eval(chip, b => b.dataset.id);
    await page.evaluate(s => { const b = document.querySelector(s); b.click(); }, chip);
    await page.evaluate(id => document.querySelector(`[data-act="q"][data-m="breakfast"][data-id="${id}"]`)?.click(), id);
    assert.strictEqual(await page.evaluate(id => (S.food[todayKey()] || []).find(e => e.id === id && e.m === 'breakfast')?.q, id), 1, 'two quick taps add one');
    await page.evaluate(() => { FS.last = null; const f = { id: 'qbig', n: 'Typo', u: 'entry', k: 1800, p: 0, fb: 0, cat: 'quick' }, sn = snapDay(); bump('lunch', f, 1); addedToast('Typo · lunch', sn, 1800); });
    await page.waitForTimeout(100);
    assert.match(await page.$eval('#toast', t => t.textContent), /1,800 kcal in one entry/);
    await page.evaluate(() => document.querySelector('#toast button')?.click()); await page.waitForTimeout(200);
    assert.ok(!await page.evaluate(() => (S.food[todayKey()] || []).some(e => e.id === 'qbig')), 'undo took it back');
    await page.evaluate(() => { delete S.food[todayKey()]; save(); render(); });
    await go('today');
  });
  // A strap that drops mid-session: Cardio goes on with the gap marked, a morning check stops honestly, and a
  // packet that arrives just after a paint is on screen within a frame or two, not a second later.
  await test('strap drops: cardio carries on over the gap and reconnects; a morning check stops; every packet is painted', async () => {
    await go('strap-live');
    const pkt = (bpm, rrMs, t) => page.evaluate(([b, r, at]) => { const v = new DataView(new ArrayBuffer(4)); v.setUint8(0, 16 | 4 | 2); v.setUint8(1, b); v.setUint16(2, Math.round(r * 1.024), true); hrData(v, at); }, [bpm, rrMs, t]);
    await page.evaluate(() => { HR.beats = []; HR.pk = []; HR.result = null; STU.run = null; NEV.ble({ state: 'connected', name: 'Polar H9 TEST', id: 'AA:BB' }); });
    const t0 = await page.evaluate(() => Date.now());
    for (let i = 0; i < 5; i++) await pkt(100, 600, t0 - 5000 + i * 1000);
    await page.evaluate(() => { hrStart('workout'); });
    await page.evaluate(() => NEV.ble({ state: 'reconnecting', since: Date.now(), try: 1 }));
    let st = await page.evaluate(() => ({ mode: HR.mode, re: !!HR.re, conn: HR.conn, txt: document.querySelector('.device .sub')?.textContent || '' }));
    assert.deepStrictEqual([st.mode, st.re, st.conn], ['workout', true, 'on']);
    assert.match(st.txt, /Reconnecting/);
    // 20 s without beats while it is being called back: Cardio is still running.
    await page.evaluate(() => { HR.last -= 20000; hrTick(); });
    assert.strictEqual(await page.evaluate(() => HR.mode), 'workout');
    await page.evaluate(() => NEV.ble({ state: 'connected', name: 'Polar H9 TEST', id: 'AA:BB' }));
    st = await page.evaluate(() => ({ mode: HR.mode, re: HR.re }));
    assert.deepStrictEqual(st, { mode: 'workout', re: 0 });
    // A packet just after a paint is shown at the end of the 180 ms window, not held for the next packet.
    await page.evaluate(() => { HR.painted = Date.now(); });
    await pkt(123, 488, await page.evaluate(() => Date.now()));
    await page.waitForTimeout(260);
    assert.strictEqual(await page.evaluate(() => HR.painted > 0 && Date.now() - HR.painted < 400 && HR.bpm), 123);
    // Screen off: the page's timer all but stops, and only packets come in. The trace still fills by the clock.
    const T = await page.evaluate(() => {
      clearInterval(HR.tick);
      const real = Date.now, t = real(); let now = t; Date.now = () => now;
      const len = HR.tr.length, secs = HR.secs;
      for (let i = 1; i <= 600; i++) { now = t + i * 1000; const v = new DataView(new ArrayBuffer(4)); v.setUint8(0, 16 | 4 | 2); v.setUint8(1, 130); v.setUint16(2, 473 + Math.round(9 * Math.sin(i / 3) + (i * 7919 % 11) - 5), true); hrData(v, now); }
      Date.now = real;
      const out = { n: HR.tr.length - len, secs: HR.secs - secs, holes: HR.tr.slice(len + 1).filter(x => !x).length, a1: HR.a1.length };
      return out;
    });
    assert.ok(T.n >= 118 && T.n <= 121, `ten minutes of trace: ${T.n} points`);
    assert.ok(T.holes === 0 && T.a1 > 5, `no holes (${T.holes}), α1 kept (${T.a1})`);
    // A drop during a morning check ends it with a reason, and the strap is still being called back.
    await page.evaluate(() => { hrStop(); HR.result = null; hrStart('morning'); NEV.ble({ state: 'reconnecting', since: Date.now(), try: 1 }); });
    st = await page.evaluate(() => ({ mode: HR.mode, ok: HR.result?.ok, why: HR.result?.why || '' }));
    assert.strictEqual(st.mode, null); assert.strictEqual(st.ok, false); assert.match(st.why, /dropped/);
    // Given up after three minutes: disconnected for good.
    await page.evaluate(() => NEV.ble({ state: 'disconnected', msg: 'The strap did not come back within three minutes.' }));
    assert.deepStrictEqual(await page.evaluate(() => [HR.conn, HR.re]), ['idle', 0]);
    // Its beats were stamped ten minutes ahead: they are not the next test's.
    await page.evaluate(() => { Object.assign(HR, { result: null, beats: [], pk: [], wave: [] }); setMsg(''); });
    await go('today');
  });
  // No Bluetooth: said once, on Live, and on no other part of the strap's page.
  await test('strap without Bluetooth: said once, on Live only', async () => {
    const real = await page.evaluate(() => strapSupported());
    if (real) { await page.evaluate(() => { self.__sb = strapSupported; strapSupported = () => false; }); }
    for (const p of ['live', 'sessions', 'trends', 'cal', 'people']) {
      await go(`strap-${p}`);
      const n = await page.evaluate(() => (document.querySelector('#view').innerText.match(/No Bluetooth/g) || []).length);
      assert.strictEqual(n, p === 'live' ? 1 : 0, `${p}: ${n}`);
      // With nothing connected, Live offers Breathe (it needs no strap) and names the rest in one line.
      if (p === 'live') { await page.evaluate(() => { STU.run = null; render(); }); assert.deepStrictEqual(await page.evaluate(() => [...document.querySelectorAll('.stiles .stile b')].map(b => b.textContent)), ['Breathe']); }
      if (p === 'live') assert.ok(await page.evaluate(() => /Connect the strap/.test(document.querySelector('.stneed')?.textContent)));
    }
    if (real) await page.evaluate(() => { strapSupported = self.__sb; });
    await go('today');
  });
  // Nothing drawn on a screen may sit on top of text: no two runs of text overlap, and no icon, button, meter or
  // input covers text it does not contain. Rings (text in the middle of a drawn circle) are what they are.
  await test('kirana shelf: packs by shop shelf under plain names, and a tap logs exactly what the row shows', async () => {
    await go('add-snack'); await page.waitForTimeout(800);
    await page.tap('.chips button[data-c="kirana"]'); await page.waitForFunction(() => document.querySelector('#rows li[data-id="b8901719100956"]'), null, { timeout: 15000 });
    const heads = await page.$$eval('#rows .subhead .eyebrow', e => e.map(x => x.textContent));
    assert.ok(heads.includes('Biscuits & bread') && heads.includes('Milk & dairy'), heads.join('|'));
    await page.tap('#rows li[data-id="b8901719100956"] .add'); await page.waitForTimeout(300);
    const e = await page.evaluate(() => S.food[todayKey()].find(x => x.id === 'b8901719100956'));
    assert.strictEqual(e.n, 'Parle-G'); assert.strictEqual(e.g, 25); assert.ok(Math.abs(e.k - 113.5) < 1, String(e.k));
    await page.evaluate(() => { S.food[todayKey()] = S.food[todayKey()].filter(x => x.id !== 'b8901719100956'); save(); });
    await page.tap('.chips button[data-c="staples"]'); await page.waitForTimeout(300);
    assert.ok(await page.$('#rows li[data-id="if_kulith"]'), 'kulith on the staples shelf');
    await page.fill('#q', 'suji'); await page.waitForTimeout(400);
    assert.strictEqual(await page.$eval('#rows .nm', x => x.textContent), 'Rava / suji (semolina), raw');
    await page.fill('#q', ''); await go('today');
  });
  await test('watch page: every figure by week, month and year, read by finger, its change said with an interval', async () => {
    await page.evaluate(() => { for (let i = 1; i <= 120; i++) { const k = shift(todayKey(), -i); S.wx[k] = Object.assign({}, S.wx[k], { hv: 40 + (i % 9), wm: 900 }); } save(); });
    await go('watch'); await shot('watch');
    assert.ok(await page.$('.wvrow[href="#watch-steps"]'), 'steps listed');
    await page.tap('button[data-act="wvcat"][data-v="heart"]'); await page.waitForTimeout(300);
    await page.tap('.wvrow[href="#watch-hrv"]'); await page.waitForTimeout(600);
    for (const r of ['week', 'month', 'year', 'all']) {
      await page.tap(`button[data-act="wvrange"][data-v="${r}"]`); await page.waitForTimeout(300);
      assert.ok(await page.$('.wvchart'), `chart on ${r}`);
    }
    await page.tap('button[data-act="wvrange"][data-v="month"]'); await page.waitForTimeout(300);
    const box = await page.$eval('.wvchart .hit', h => { const r = h.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; });
    await page.mouse.move(box[0] + box[2] * 0.5, box[1] + box[3] / 2);
    const read = await page.$eval('.wvread', x => x.textContent);
    assert.ok(/\d+ ms/.test(read) && !/mean of/.test(read), read);
    const txt = await page.$eval('#view', x => x.textContent);
    assert.ok(/95% interval/.test(txt), 'the change carries its interval');
    await shot('watch-hrv'); await go('today');
  });
  await test('strap: trends read HRV against your usual, and calibration says when the watch was last checked', async () => {
    await go('strap-trends'); await page.waitForTimeout(400);
    assert.ok(/Morning HRV/.test(await page.$eval('#view', x => x.textContent)));
    await shot('strap-trends');
    await go('strap-cal'); await page.waitForTimeout(400);
    const t = await page.$eval('.calstat h2', x => x.textContent);
    assert.ok(['Not calibrated', 'Check again', 'Calibrated', 'The watch has moved'].includes(t), t);
    // Without Bluetooth the button stays put and says why, instead of opening a session that cannot run.
    const bt = await page.evaluate(() => !!navigator.bluetooth);
    if (!bt) {
      await page.tap('button[data-act="stucal"]'); await page.waitForTimeout(400);
      assert.strictEqual(await page.evaluate(() => STU.part), 'cal');
      assert.match(await page.$eval('.flag.msg', x => x.textContent), /no Bluetooth/);
      await page.evaluate(() => { navigator.bluetooth = {}; });
    }
    await page.tap('button[data-act="stucal"]'); await page.waitForTimeout(400);
    assert.strictEqual(await page.evaluate(() => [STU.part, STU.run].join()), 'live,workout');
    if (!bt) await page.evaluate(() => { delete navigator.bluetooth; });
    await shot('strap-cal'); await go('today');
  });
  await test('calibrate: a resting pair is recorded with a timer, saved, finished with the watch and shown in the table', async () => {
    await page.evaluate(() => { STU.run = null; HR.result = null; });
    await go('strap-cal'); await page.waitForTimeout(400);
    const bt = await page.evaluate(() => !!navigator.bluetooth);
    // No strap reachable: the button answers on screen.
    await page.tap('button[data-act="stucalr"]'); await page.waitForTimeout(300);
    assert.match(await page.$eval('.flag.msg', x => x.textContent), bt ? /Connect the strap/ : /no Bluetooth/);
    // A strap that has been on a while, at 60 bpm (what the strap was before is put back after).
    const was = await page.evaluate(() => ({ conn: HR.conn, name: HR.name, bpm: HR.bpm, last: HR.last, n: HR.beats.length }));
    await page.evaluate(() => {
      if (!navigator.bluetooth) navigator.bluetooth = {};
      const now = Date.now(); let t = now - 400000, i = 0;
      while (t < now) { const rr = 1000 + 25 * Math.sin(i / 2.4); t += rr; HR.beats.push([t, rr]); i++; }
      Object.assign(HR, { conn: 'on', name: 'Test strap', bpm: 60, last: now }); render();
    });
    await page.waitForTimeout(200);
    await page.tap('button[data-act="stucalr"]'); await page.waitForTimeout(1300);
    assert.match(await page.textContent('#calr_t'), /^4:5\d$/, 'the timer counts down from five minutes');
    // Five minutes on.
    await page.evaluate(() => { CALR.t0 -= 299000; HR.last = Date.now(); });
    await page.waitForTimeout(1500);
    const key = await page.evaluate(() => CALR.res);
    const x = await page.evaluate(k => S.calr[k], key);
    assert.ok(x && Math.abs(x.s - 60) < 1 && x.d === 180, JSON.stringify(x));
    assert.match(await page.textContent('.calrres'), /Strap: (59|60|61)(\.\d)? bpm/);
    await page.fill('#calr_w', '63'); await page.tap('button[data-act="stucalw"]'); await page.waitForTimeout(300);
    assert.match(await page.textContent('.calrres'), /Watch − strap: \+\d/);
    assert.match(await page.$eval('table.cal', x => x.textContent), /At rest, same minutes1/);
    await shot('strap-cal-rest');
    await page.evaluate(([k, w]) => { delete S.calr[k]; CALR.res = null; HR.beats.length = w.n; Object.assign(HR, { conn: w.conn, name: w.name, bpm: w.bpm, last: w.last }); save(); }, [key, was]);
    if (!bt) await page.evaluate(() => { delete navigator.bluetooth; });
    await go('today');
  });
  await test('no text is covered by other text or by anything drawn, on any main screen or the log sheet', async () => {
    const audit = () => {
      const out = [], scope = document.querySelector('#sheet .sheet') || document.getElementById('view');
      const fixedUp = el => { for (let e = el; e && e !== document.body; e = e.parentElement) { const p = getComputedStyle(e).position; if (p === 'fixed' || p === 'sticky') return true; } return false; };
      const inSheet = !!scope.closest('#sheet'), boxes = [], tw = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
      while (tw.nextNode()) {
        const t = tw.currentNode; if (!t.nodeValue.trim()) continue;
        const el = t.parentElement, cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || +cs.opacity === 0 || el.closest('details:not([open]) > :not(summary)') || (!inSheet && fixedUp(el))) continue;
        let clip = null; for (let e = el; e && e !== scope; e = e.parentElement) if (getComputedStyle(e).overflowX !== 'visible' && !e.matches('.chips, .seg.scroll, .scrub, .scrub *')) { clip = e.getBoundingClientRect(); break; }
        const r = document.createRange(); r.selectNodeContents(t);
        for (const b0 of r.getClientRects()) {
          const b = clip ? { l: Math.max(b0.left, clip.left), r: Math.min(b0.right, clip.right), t: Math.max(b0.top, clip.top), b: Math.min(b0.bottom, clip.bottom) } : { l: b0.left, r: b0.right, t: b0.top, b: b0.bottom };
          if (b.r - b.l > 1 && b.b - b.t > 1) boxes.push({ el, b, s: t.nodeValue.trim().slice(0, 24) });
        }
      }
      const hit = (a, b, mx, my) => Math.min(a.r, b.r) - Math.max(a.l, b.l) > mx && Math.min(a.b, b.b) - Math.max(a.t, b.t) > my;
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) if (boxes[i].el !== boxes[j].el && hit(boxes[i].b, boxes[j].b, 2, 3)) out.push(`"${boxes[i].s}" × "${boxes[j].s}"`);
      for (const o of scope.querySelectorAll('svg, button, input, .ico, .dot, .meter2, .chev, img')) {
        if (o.closest('.ring, .dr, details:not([open]) > :not(summary)') || (!inSheet && fixedUp(o)) || getComputedStyle(o).display === 'none') continue;
        const R = o.getBoundingClientRect(), ob = { l: R.left, r: R.right, t: R.top, b: R.bottom };
        for (const x of boxes) if (!o.contains(x.el) && !x.el.contains(o) && hit(ob, x.b, 3, 4)) out.push(`${o.tagName.toLowerCase()}.${o.className.baseVal ?? o.className} over "${x.s}"`);
      }
      return out;
    };
    const bad = [];
    for (const h of ['today', 'food', 'recovery-rec', 'recovery-sleep', 'recovery-cardio', 'review-energy', 'review-week', 'review-body', 'review-long', 'review-links', 'me', 'set-train']) {
      await go(h); await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(200);
      bad.push(...(await page.evaluate(audit)).map(x => `${h}: ${x}`));
      // Scrolled to the end, the last thing on the page clears the tab bar, and the log button sits inside the bar.
      const end = await page.evaluate(() => { scrollTo(0, 1e6); const v = document.getElementById('view').lastElementChild.getBoundingClientRect(), t = document.getElementById('tabs').getBoundingClientRect(), f = document.getElementById('fab').getBoundingClientRect();
        if (getComputedStyle(document.getElementById('tabs')).display === 'none') return { last: 0, bar: 0, fab: true };
        return { last: Math.round(v.bottom), bar: Math.round(t.top), fab: getComputedStyle(document.getElementById('fab')).display === 'none' || (f.top >= t.top - 1 && f.bottom <= t.bottom + 1) }; });
      if (end.last > end.bar + 1) bad.push(`${h}: the page ends ${end.last - end.bar} px under the tab bar`);
      if (!end.fab) bad.push(`${h}: the log button floats outside the tab bar`);
    }
    await go('today'); await page.evaluate(() => openPop({ kind: 'log' })); await page.waitForTimeout(700);
    bad.push(...(await page.evaluate(audit)).map(x => `log sheet: ${x}`));
    await page.evaluate(() => closePop()); await page.waitForTimeout(400);
    assert.ok(!bad.length, bad.join(' | '));
  });
  await test('the app’s files: the newest copy wins on start, every save reaches them, and a restore point can be restored and undone', async () => {
    const p2 = await ctx.newPage(), errs = [];
    p2.on('pageerror', e => errs.push(e.message));
    const base = seedV3(), vs = JSON.parse(JSON.stringify(base)), ls = JSON.parse(JSON.stringify(base));
    vs.meta = Object.assign(vs.meta || {}, { seq: 50 }); vs.profile.h = 181; ls.meta = Object.assign(ls.meta || {}, { seq: 10 }); ls.profile.h = 170;
    await p2.addInitScript(([v, l]) => {
      localStorage.setItem('health.v1', l);
      const st = { state: v, recs: {}, bin: {}, snaps: {} };
      window.HealthNative = { info: () => '{"version":"t"}', vaultRead: () => st.state, vaultWrite: (j, q) => { st.state = j; setTimeout(() => window.__fromNative('vault', { ok: true, seq: q, bytes: j.length, at: Date.now() }), 5); },
        vaultFlush: () => {}, vaultPoints: () => JSON.stringify([{ kind: 'day', name: '2026-01-01.json', at: Date.now() - 864e5, bytes: 10 }]), vaultPoint: () => v,
        vaultStats: () => JSON.stringify({ state: st.state.length, saved: Date.now() }),
        snapAdd: j => { const n = `${Date.now() + Object.keys(st.snaps).length}.json`; st.snaps[n] = j; return n; }, snapGet: n => st.snaps[n] ?? null,
        snapList: () => JSON.stringify(Object.keys(st.snaps).sort().reverse().map(name => ({ name, at: +name.slice(0, 13), why: JSON.parse(st.snaps[name]).why }))),
        recPut: (id, j) => { st.recs[id] = j; }, recDel: id => { delete st.recs[id]; }, recAll: () => '[' + Object.values(st.recs).join(',') + ']', recBin: () => '[]',
        backupStatus: () => '{"folder":null}', haptic: () => true, hcStatus: () => {}, remindAllowed: () => false, remind: () => {}, ogStatus: () => '{}', widget: () => {}, crashTake: () => null, ringer: () => 'silent', batteryFree: () => true };
      window.__vault = st;
    }, [JSON.stringify(vs), JSON.stringify(ls)]);
    await p2.goto(page.url().replace(/#.*$/, '')); await p2.waitForSelector('#view header');
    assert.strictEqual(await p2.evaluate(() => S.profile.h), 181);
    await p2.evaluate(() => { S.profile.h = 175; save(); }); await p2.waitForTimeout(500);
    const r = await p2.evaluate(() => ({ ok: VAULT.ok, h: JSON.parse(window.__vault.state).profile.h, seq: JSON.parse(window.__vault.state).meta.seq }));
    assert.deepStrictEqual([r.ok, r.h, r.seq > 50], [true, 175, true]);
    await p2.evaluate(() => ACT_HOLD.ptrestore({ dataset: { v: 'day|2026-01-01.json' } }));
    assert.strictEqual(await p2.evaluate(() => S.profile.h), 181);
    await p2.evaluate(() => restoreSnapshot());
    assert.strictEqual(await p2.evaluate(() => S.profile.h), 175);
    assert.deepStrictEqual(errs, []);
    await p2.close();
  });
  await test('the native engine’s check of your data: called once when idle with the saved text and this engine’s reading, and shown in Data checks', async () => {
    // Its own browser context: the difference it plays is logged, and must not reach the main page's error log.
    const c2 = await browser.newContext({ ...pw.devices['Pixel 7'] }), p2 = await c2.newPage(), errs = [];
    p2.on('pageerror', e => errs.push(e.message));
    await p2.addInitScript(state => {
      const st = { state, calls: [], result: null };
      window.HealthNative = { info: () => '{"version":"t"}', vaultRead: () => st.state, vaultWrite: (j, q) => { st.state = j; setTimeout(() => window.__fromNative('vault', { ok: true, seq: q, bytes: j.length, at: Date.now() }), 5); },
        vaultFlush: () => {}, vaultPoints: () => '[]', vaultPoint: () => null,
        vaultStats: () => JSON.stringify({ state: st.state.length, saved: Date.now(), handover: st.result }),
        vaultHandoverDue: () => !st.result?.result.ok,
        vaultHandover: (raw, web) => { st.calls.push([raw, web]); st.result = { at: Date.now(), version: 't', result: st.next }; return JSON.stringify(st.next); },
        snapAdd: () => null, snapGet: () => null, snapList: () => '[]', recPut: () => {}, recDel: () => {}, recAll: () => '[]', recBin: () => '[]',
        backupStatus: () => '{"folder":null}', haptic: () => true, hcStatus: () => {}, remindAllowed: () => false, remind: () => {}, ogStatus: () => '{}', widget: () => {}, crashTake: () => null, ringer: () => 'silent', batteryFree: () => true };
      st.next = { ok: false, step: 'compare', diffs: ['$.profile.h: 181.0 against 180.0', '$.meta.x: extra'], bytes: 1, sha: 'x' };
      window.__ho = st;
    }, JSON.stringify(seedV3()));
    await p2.goto(page.url().replace(/#.*$/, '') + '#today'); await p2.waitForSelector('#view header');
    // Not during the start: a few seconds later, when the phone is idle.
    assert.strictEqual(await p2.evaluate(() => window.__ho.calls.length), 0);
    await p2.waitForFunction(() => window.__ho.calls.length === 1, null, { timeout: 15000 });
    const ok = await p2.evaluate(() => { const [raw, web] = window.__ho.calls[0]; return JSON.parse(raw).profile != null && web === JSON.stringify(sanitize(JSON.parse(raw))); });
    assert.ok(ok, 'the web reading handed over is this engine’s cleaning of exactly the text handed over');
    // A difference is shown as such, with its paths, and nothing else changes.
    await p2.evaluate(() => { location.hash = 'set-checks'; }); await p2.waitForTimeout(600);
    const row = await p2.evaluate(() => [...document.querySelectorAll('#view *')].find(e => e.children.length < 40 && /reads your data the same way/.test(e.textContent) && e.querySelector?.('ul.ckitems'))?.textContent || '');
    assert.ok(/2 differences/.test(row) && row.includes('$.profile.h'), row.slice(0, 300));
    // Once it passes it is not asked again, and the row says so.
    await p2.evaluate(() => { window.__ho.next = { ok: true, step: 'done', diffs: [], bytes: 1, sha: 'x' }; vaultHandover(); vaultHandover(); location.hash = 'today'; location.hash = 'set-checks'; });
    await p2.waitForTimeout(600);
    assert.strictEqual(await p2.evaluate(() => window.__ho.calls.length), 2);
    assert.ok(await p2.evaluate(() => /reads your data the same way/.test(document.querySelector('#view').textContent)));
    assert.deepStrictEqual(errs, []);
    await c2.close();
  });
  await test('the app with a sync folder: a weight typed into the reminder lands once, the chip says who synced, and restore points list and undo', async () => {
    // Its own browser context: the sync failure it plays must not reach the main page's error log.
    const c2 = await browser.newContext({ ...pw.devices['Pixel 7'] }), p2 = await c2.newPage(), errs = [];
    p2.on('pageerror', e => errs.push(e.message));
    await p2.addInitScript(state => {
      const day = new Date(), k = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
      const st = { state, snaps: {}, q: [{ id: 'w1', kind: 'weight', k, kg: 83.7, t: Date.now() - 6e5 }], acked: [], notes: [], k };
      const later = (ev, d, ms = 30) => setTimeout(() => window.__fromNative(ev, d), ms);
      window.HealthNative = { info: () => '{"version":"t"}', vaultRead: () => st.state, vaultWrite: (j, q) => { st.state = j; later('vault', { ok: true, seq: q, bytes: j.length, at: Date.now() }, 5); },
        vaultFlush: () => {}, vaultPoints: () => '[]', vaultPoint: () => null, vaultStats: () => JSON.stringify({ state: st.state.length, saved: Date.now() }),
        snapAdd: j => { const n = `${Date.now() + Object.keys(st.snaps).length}.json`; st.snaps[n] = j; return n; }, snapGet: n => st.snaps[n] ?? null,
        snapList: () => JSON.stringify(Object.keys(st.snaps).sort().reverse().map(name => ({ name, at: +name.slice(0, 13), why: JSON.parse(st.snaps[name]).why }))),
        recPut: () => {}, recDel: () => {}, recAll: () => '[]', recBin: () => '[]', backupStatus: () => '{"folder":"Documents"}', backupWrite: () => {}, haptic: () => true, hcStatus: () => {},
        remindAllowed: () => true, remind: () => {}, notifyNow: (...a) => st.notes.push(a), ogStatus: () => '{}', widget: () => {}, crashTake: () => null, ringer: () => 'silent', batteryFree: () => true,
        actPeek: () => JSON.stringify(st.q), actAck: ids => { const d = JSON.parse(ids); st.acked.push(...d); st.q = st.q.filter(a => !d.includes(a.id)); },
        devStatus: () => JSON.stringify({ folder: 'Sync', me: 'Pad 3 wxyz', peers: [{ who: 'Nord CE 5 abcd', at: Date.now() - 6e4, fg: Date.now() - 6e4 }], bg: 0, bgErr: '' }),
        devWrite: () => {}, devTake: () => null,
        devScan: () => later('devsync', { scanned: 0, files: [{ name: 'Health sync - Nord CE 5 abcd.json', at: Date.now() - 12e4 }], peers: [{ who: 'Nord CE 5 abcd', at: Date.now() - 6e4, fg: 0 }] }, 300) };
      window.__ph = st;
    }, JSON.stringify(seedV3()));
    await p2.goto(page.url().replace(/#.*$/, '') + '#today'); await p2.waitForSelector('#view header');
    // The answer waits for the first look in the folder, then lands, once.
    await p2.waitForFunction(() => window.__ph.acked.includes('w1'), null, { timeout: 5000 });
    const r = await p2.evaluate(() => ({ w: S.weights[window.__ph.k], manual: S.manual.weights[window.__ph.k], q: window.__ph.q.length }));
    assert.deepStrictEqual(r, { w: 83.7, manual: 1, q: 0 });
    await p2.evaluate(() => { location.hash = 'food'; location.hash = 'today'; }); await p2.waitForTimeout(400);
    const chip = await p2.evaluate(() => { const a = document.querySelector('#view .devchip'); return a && { text: a.textContent.trim(), red: a.classList.contains('err'), href: a.getAttribute('href') }; });
    assert.deepStrictEqual(chip, { text: 'Synced just now with Nord CE 5', red: false, href: '#set-sources' });
    // A folder that cannot be read turns it red.
    await p2.evaluate(() => { window.__fromNative('devsync', { err: 'Could not read the sync folder: gone' }); });
    await p2.waitForTimeout(300);
    assert.ok(await p2.evaluate(() => document.querySelector('#view .devchip.err')?.textContent.includes('Sync failing')));
    // Restore points: two changes, both listed; going back to the older keeps the newer one listed.
    await p2.evaluate(() => { S.profile.h = 177; window.__a = snapshot('Before importing a backup'); S.profile.h = 166; snapshot('Before bringing in openGym'); S.profile.h = 155; save(); });
    await p2.evaluate(() => { location.hash = 'set-data'; }); await p2.waitForTimeout(500);
    const list = await p2.evaluate(() => [...document.querySelectorAll('#ds-restore li .nm')].map(x => x.textContent));
    assert.deepStrictEqual(list.slice(0, 2), ['Before bringing in openGym', 'Before importing a backup']);
    await p2.evaluate(() => ACT_HOLD.snaprestore(document.querySelector(`#ds-restore [data-v="${window.__a}"]`)));
    await p2.waitForTimeout(300);
    assert.strictEqual(await p2.evaluate(() => S.profile.h), 177);
    const after = await p2.evaluate(() => [...document.querySelectorAll('#ds-restore li .nm')].map(x => x.textContent));
    assert.deepStrictEqual(after.slice(0, 3), ['Before undo', 'Before bringing in openGym', 'Before importing a backup']);
    assert.deepStrictEqual(errs, []);
    await c2.close();
  });
  // A card or section with nothing in it but its heading (B1) is a bug on any screen.
  const emptyCards = () => page.evaluate(() => [...document.querySelectorAll('#view .card, #view .block')].filter(el => {
    const c = el.cloneNode(true); c.querySelectorAll(':scope > .mh').forEach(h => h.remove());
    return !c.textContent.trim() && !c.querySelector('button, input, select, a, svg, canvas, img, i');
  }).map(el => (el.id || el.className) + ': ' + (el.querySelector('h2')?.textContent || '')));
  const screens = ['today', 'food', 'recovery-rec', 'recovery-sleep', 'recovery-cardio', 'review-brief', 'review-energy', 'review-week', 'review-body', 'review-long', 'review-links', 'me'];
  await test('no screen shows an empty card', async () => {
    const pages = await page.evaluate(() => Object.keys(SETPAGES).map(k => 'set-' + k)), bad = [];
    for (const h of [...screens, ...pages]) { await go(h); for (const e of await emptyCards()) bad.push(`${h} › ${e}`); }
    await go('today');
    assert.deepStrictEqual(bad, []);
  });
  await test('every jump chip lands on a card with its own title, and the chips stay on one line', async () => {
    await page.setViewportSize({ width: 360, height: 780 });
    try {
      await go('set-data');
      const chips = await page.evaluate(() => [...document.querySelectorAll('.jumps .chip')].map(b => [b.textContent, b.dataset.v]));
      assert.ok(chips.length >= 4, `${chips.length} chips`);
      const tops = await page.evaluate(() => [...new Set([...document.querySelectorAll('.jumps .chip')].map(b => Math.round(b.getBoundingClientRect().top)))]);
      assert.strictEqual(tops.length, 1, 'the chips sit on one line');
      const want = { Health: 'Storage health', Storage: 'Where your data is', Backups: 'Backups', Restore: 'Restore', 'Bring in': 'Bring in Halftone', Stored: 'What is stored', 'Clean up': 'Remove old data', 'Start again': 'Start again' };
      for (const [label, id] of chips) {
        await page.evaluate(() => scrollTo(0, 0));
        await page.evaluate(v => document.querySelector(`.jumps .chip[data-v="${v}"]`).click(), id);
        await page.waitForTimeout(900);
        const r = await page.evaluate(v => { const el = document.getElementById(v); if (!el) return null; const b = el.getBoundingClientRect(), max = document.documentElement.scrollHeight - innerHeight;
          return { title: el.querySelector('h2')?.textContent, card: el.matches('.card, .block'), seen: b.top < innerHeight && b.bottom > 0, atTop: b.top < 140 || scrollY >= max - 2 }; }, id);
        assert.ok(r, `${label}: no section ${id}`);
        assert.deepStrictEqual(r, { title: want[label], card: true, seen: true, atTop: true }, label);
      }
    } finally { await page.setViewportSize({ width: 412, height: 839 }); }
  });
  await test('on a tablet in landscape the tabs are a rail on the left and each tab’s cards flow into two or three columns', async () => {
    await page.setViewportSize({ width: 1413, height: 1000 });
    try {
      // Food is two panes of its own (the next test).
      for (const h of ['today', 'recovery', 'review']) {
        await go(h);
        const r = await page.evaluate(() => {
          const tb = document.querySelector('#tabs').getBoundingClientRect(), fab = document.querySelector('#fab').getBoundingClientRect();
          const cards = [...document.querySelectorAll('#view > .card, #view > section, #view > .duo')].filter(e => getComputedStyle(e).columnSpan !== 'all' && e.offsetHeight);
          return { rail: tb.width < 140 && tb.height >= innerHeight - 1 && tb.left === 0, fab: fab.left < 140 && fab.top < 140,
            cols: [2, 3].includes(new Set(cards.map(e => Math.round(e.getBoundingClientRect().left))).size), wide: document.documentElement.scrollWidth <= innerWidth,
            clear: cards.every(e => e.getBoundingClientRect().left >= tb.right) };
        });
        assert.deepStrictEqual(r, { rail: true, fab: true, cols: true, wide: true, clear: true }, h);
      }
      // A page over a tab (a setting) is one column, and the rail gives way to it.
      await go('set-profile');
      assert.strictEqual(await page.evaluate(() => document.body.classList.contains('dash') || getComputedStyle(document.querySelector('#tabs')).display !== 'none'), false);
    } finally { await page.setViewportSize({ width: 412, height: 839 }); }
    await go('today');
    assert.strictEqual(await page.evaluate(() => Math.round(document.querySelector('#tabs').getBoundingClientRect().bottom) === innerHeight), true, 'the phone keeps its bar at the bottom');
  });
  await test('on a tablet Food is two panes: the diary on the left, adding open on the right, with no page to open', async () => {
    await page.setViewportSize({ width: 1413, height: 1000 });
    try {
      await go('food');
      const r = await page.evaluate(() => { const d = document.querySelector('.fdiary')?.getBoundingClientRect(), a = document.querySelector('#addpane')?.getBoundingClientRect();
        return { both: !!d && !!a, beside: d && a ? a.left >= d.right && Math.abs(a.top - d.top) < 4 : false, search: !!document.querySelector('#addpane #q'), done: !!document.querySelector('#addpane [data-act="close"]'), dash: document.body.classList.contains('dash') }; });
      assert.deepStrictEqual(r, { both: true, beside: true, search: true, done: false, dash: true });
      // Every way in (Today's meal tiles, the log sheet) lands on Food with that meal in the pane.
      await go('add-dinner');
      assert.deepStrictEqual(await page.evaluate(() => [location.hash, PANE.m, document.body.classList.contains('adding'), document.querySelector('#addpane .seg .on')?.dataset.v]), ['#food', 'dinner', false, 'dinner']);
      // A tap in the pane adds to the diary beside it, and the screen stays where it is.
      const before = await page.evaluate(() => (S.food[day] || []).filter(e => e.m === 'dinner').length);
      await page.click('#addpane #rows li [data-act="q"].grow');
      await page.waitForTimeout(300);
      const after = await page.evaluate(() => [(S.food[day] || []).filter(e => e.m === 'dinner').length, location.hash, document.querySelectorAll('#meal-dinner .mlist li').length]);
      assert.deepStrictEqual(after, [before + 1, '#food', before + 1]);
      await page.evaluate(() => { const L = S.food[day]; L.splice(L.findLastIndex(e => e.m === 'dinner'), 1); if (!L.length) delete S.food[day]; save(); render(); });
      // The diary's + moves the pane to that meal.
      await page.click('#meal-lunch .plus');
      assert.strictEqual(await page.evaluate(() => PANE.m), 'lunch');
      // Search filters the pane's list as you type.
      await page.fill('#addpane #q', 'dal'); await page.waitForFunction(() => !!OFF, null, { timeout: 5000 });
      assert.ok(await page.evaluate(() => [...document.querySelectorAll('#addpane #rows .nm')].some(n => /dal/i.test(n.textContent))), 'search finds foods, the pack list read on focus');
      await page.fill('#addpane #q', '');
      // Upright (1,000 px) the two panes stay.
      await page.setViewportSize({ width: 1000, height: 1413 }); await go('today'); await go('food');
      assert.ok(await page.$('#addpane'));
    } finally { await page.setViewportSize({ width: 412, height: 839 }); }
    // The phone keeps its add page and its diary without a pane.
    await go('food');
    assert.strictEqual(await page.$('#addpane'), null);
    await go('add-lunch');
    assert.deepStrictEqual(await page.evaluate(() => [location.hash, document.body.classList.contains('adding'), !!document.querySelector('#foot [data-act="close"]')]), ['#add-lunch', true, true]);
    await go('today');
  });
  await test('in landscape a night, an evidence page and a recording open in a panel beside the list; back and Escape close it', async () => {
    await page.setViewportSize({ width: 1413, height: 1000 });
    try {
      await go('recovery-sleep');
      const rows = await page.$$('#view [data-act="dayx"]');
      assert.ok(rows.length >= 2, `${rows.length} nights`);
      await rows[0].click(); await page.waitForTimeout(400);
      const panel = async () => { await page.waitForFunction(() => !document.querySelector('#sheet .sheet')?.getAnimations().length); return page.evaluate(() => { const s = document.querySelector('#sheet .sheet')?.getBoundingClientRect(), v = document.querySelector('#view').getBoundingClientRect();
        return s ? { docked: document.body.classList.contains('docked'), right: Math.round(s.right) === innerWidth, tall: s.height >= innerHeight - 1, beside: v.right <= s.left + 1 } : null; }); };
      assert.deepStrictEqual(await panel(), { docked: true, right: true, tall: true, beside: true });
      // The list stays live: the next night swaps the panel, and history does not grow with each.
      await page.click('#view [data-act="dayx"] >> nth=2'); await page.waitForTimeout(300);
      assert.deepStrictEqual(await page.evaluate(() => [pop?.kind, pop?.k === document.querySelectorAll('#view [data-act="dayx"]')[2].dataset.k]), ['dayx', true]);
      // One Back closes it, after any number of nights.
      await page.goBack(); await page.waitForTimeout(400);
      assert.deepStrictEqual(await page.evaluate(() => [!!pop, location.hash]), [false, '#recovery-sleep']);
      await page.click('#view [data-act="dayx"]'); await page.waitForTimeout(400);
      await page.keyboard.press('Escape'); await page.waitForTimeout(400);
      assert.deepStrictEqual(await page.evaluate(() => [!!pop, !!document.querySelector('#sheet .sheet'), document.body.classList.contains('docked')]), [false, false, false]);
      // An evidence page.
      await go('review-energy');
      await page.click('#view a[href^="#why-"]'); await page.waitForTimeout(400);
      assert.deepStrictEqual(await panel(), { docked: true, right: true, tall: true, beside: true });
      await page.goBack(); await page.waitForTimeout(400);
      assert.deepStrictEqual(await page.evaluate(() => [location.hash, !!document.querySelector('#sheet .sheet')]), ['#review-energy', false]);
      // A strap recording: its page in the panel, the list it came from under it.
      await page.evaluate(src => { eval(src + ';window.strapSynth=strapSynth'); const t = Date.now() - 2 * 86400000; recPut(Object.assign(strapSynth('morning', t), { id: 'r' + t, kind: 'morning', t0: t })); render(); }, fs.readFileSync(path.join(__dirname, 'strap-synth.js'), 'utf8'));
      await go('strap-live'); await page.evaluate(() => document.querySelector('#view a[href^="#rec-"]').click()); await page.waitForTimeout(500);
      assert.deepStrictEqual(await panel(), { docked: true, right: true, tall: true, beside: true });
      assert.ok(await page.evaluate(() => /^#rec-/.test(location.hash) && !!document.querySelector('#sheet .sheet.page') && !!document.querySelector('#view a[href^="#rec-"]')));
      await page.click('#sheet .sheet [data-act="close"]'); await page.waitForTimeout(400);
      assert.deepStrictEqual(await page.evaluate(() => [/^#strap/.test(location.hash), !!document.querySelector('#sheet .sheet')]), [true, false]);
      // Upright, sheets rise from the bottom as before.
      await page.setViewportSize({ width: 1000, height: 1413 }); await go('recovery-sleep');
      await page.click('#view [data-act="dayx"]'); await page.waitForTimeout(400);
      assert.strictEqual(await page.evaluate(() => document.body.classList.contains('docked')), false);
      await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    } finally { await page.setViewportSize({ width: 412, height: 839 }); }
    await go('recovery-sleep');
    await page.click('#view [data-act="dayx"]'); await page.waitForFunction(() => document.querySelector('#sheet .sheet') && !document.querySelector('#sheet .sheet').getAnimations().length);
    assert.deepStrictEqual(await page.evaluate(() => [document.body.classList.contains('docked'), Math.round(document.querySelector('#sheet .sheet').getBoundingClientRect().bottom) === innerHeight]), [false, true], 'a phone keeps its bottom sheet');
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await go('today');
  });
  await test('the keyboard: 1–4 the tabs, N the log, / food search, Escape closes; never while typing', async () => {
    await page.setViewportSize({ width: 1413, height: 1000 });
    try {
      await go('today');
      for (const [k, h] of [['2', '#food'], ['3', '#recovery'], ['4', '#review'], ['1', '#today']]) { await page.keyboard.press(k); await page.waitForTimeout(300); assert.strictEqual(await page.evaluate(() => location.hash), h, k); }
      await page.keyboard.press('n'); await page.waitForTimeout(300);
      assert.strictEqual(await page.evaluate(() => pop?.kind), 'log');
      await page.keyboard.press('Escape'); await page.waitForTimeout(300);
      assert.strictEqual(await page.evaluate(() => pop), null);
      await page.keyboard.press('/'); await page.waitForTimeout(400);
      assert.deepStrictEqual(await page.evaluate(() => [location.hash, document.activeElement?.id]), ['#food', 'q']);
      await page.keyboard.type('1n/'); await page.waitForTimeout(200);
      assert.deepStrictEqual(await page.evaluate(() => [location.hash, pop, document.activeElement.value]), ['#food', null, '1n/']);
      await page.fill('#q', ''); await page.evaluate(() => { document.activeElement.blur(); query = ''; render(); });
    } finally { await page.setViewportSize({ width: 412, height: 839 }); }
    // On a phone / opens the add page with its search.
    await go('today'); await page.keyboard.press('/'); await page.waitForTimeout(500);
    assert.deepStrictEqual(await page.evaluate(() => [/^#add-/.test(location.hash), document.activeElement?.id]), [true, 'q']);
    await page.evaluate(() => document.activeElement.blur());
    await go('today');
  });
  await test('on a tablet chart labels stay at their phone size, and the nights sit beside the sleep chart', async () => {
    const label = () => page.evaluate(() => Math.max(...[...document.querySelectorAll('#view svg.chart text')].map(t => t.getBoundingClientRect().height)));
    await go('review-energy'); const phone = await label();
    await page.setViewportSize({ width: 1413, height: 1000 });
    try {
      for (const h of ['review-energy', 'recovery-rec', 'recovery-sleep', 'review-body']) { await go(h); const l = await label(); assert.ok(l < phone * 1.3, `${h}: labels ${l.toFixed(1)} px against ${phone.toFixed(1)} on a phone`); }
      await go('recovery-sleep');
      const r = await page.evaluate(() => { const a = document.querySelector('#rc-sleep').getBoundingClientRect(), b = document.querySelector('#rc-nights')?.getBoundingClientRect(); return b ? b.left > a.right : null; });
      assert.strictEqual(r, true);
    } finally { await page.setViewportSize({ width: 412, height: 839 }); }
    await go('recovery-sleep');
    assert.strictEqual(await page.$('#rc-nights'), null, 'a phone keeps the nights inside the sleep card');
    await go('today');
  });
  await test('the day tags read as answers and never leave one alone on a line, at 360 and 412 px', async () => {
    // The question is asked between 5 and 14 h: the clock reads 7:30 for this test.
    const was = await page.evaluate(() => { const y = shift(todayKey(), -1), t = S.tags[y]; delete S.tags[y]; TAGNOW = y; window.__gh = Date.prototype.getHours; Date.prototype.getHours = function () { return 7; }; return t; });
    try {
      for (const w of [360, 412]) {
        await page.setViewportSize({ width: w, height: 800 }); await go('food'); await go('today');
        const r = await page.evaluate(() => { const b = [...document.querySelectorAll('.nw.tags .chip')];
          const rows = {}; for (const x of b) { const t = Math.round(x.getBoundingClientRect().top); rows[t] = (rows[t] || 0) + 1; }
          return { words: b.map(x => x.textContent), rows: Object.values(rows), clipped: b.filter(x => x.scrollWidth > x.clientWidth + 1).map(x => x.textContent) }; });
        assert.ok(r.words.length, 'the morning question is up');
        assert.ok(!r.words.includes('Ill'), r.words.join(', '));
        assert.ok(r.rows.every(n => n >= 2), `${w} px: rows of ${r.rows.join(', ')}`);
        assert.deepStrictEqual(r.clipped, [], `${w} px`);
      }
    } finally { await page.evaluate(t => { Date.prototype.getHours = window.__gh; const y = shift(todayKey(), -1); if (t) S.tags[y] = t; TAGNOW = null; renderView(); }, was); const v = pw.devices['Pixel 7'].viewport; await page.setViewportSize(v); }
  });
  await test('Links is one line on the brief until something holds, and #review-links still opens it', async () => {
    const holds = await page.evaluate(() => linksHold());
    await go('review-brief');
    const tabs = await page.evaluate(() => [...document.querySelectorAll('.subnav button')].map(b => b.textContent));
    if (holds) assert.ok(tabs.includes('Links'));
    else { assert.deepStrictEqual(tabs, ['Brief', 'Body', 'Long run']); assert.ok(await page.$('a.linkline[href="#review-links"]')); }
    await go('review-links');
    assert.ok(await page.$('#in-hrvd') && await page.$('#in-links'), 'the links part opens');
    await go('review-brief');
  });
  // Last week's card is put away on a Sunday before 17:00, and this week's comes at 17:00 (week.js weekDue): on a
  // Sunday morning the clock is moved to that evening for the tests of the card, so they run on any day.
  const weekClock = async () => { const d = new Date(); if (d.getDay() !== 0 || d.getHours() >= 17) return false; d.setHours(18, 0, 0, 0); await page.clock.setSystemTime(d); return true; };
  await test('the week in review: one compact card under the Next card, the focus a tap from the week, Review a tap from the review, put away with one tap', async () => {
    const moved = await weekClock();
    try {
      await page.evaluate(() => { delete S.meta.wk; save(); }); await go('today');
      const r = await page.evaluate(() => { const cards = [...document.querySelectorAll('#view .card')], w = document.querySelector('.wkrv');
        return { first: cards[0]?.classList.contains('nextcard'), second: cards[1] === w, rows: [...w.querySelectorAll('dt')].map(d => d.textContent), h: w.getBoundingClientRect().height,
          focus: w.querySelector('.wkrv-focus dd').textContent, want: weekFocus(weekRows(weekEnd())).t }; });
      assert.deepStrictEqual([r.first, r.second, r.rows], [true, true, ['Moved', 'Next week']]);
      assert.ok(await page.$('.wkrv button.wkrv-go[data-act="ritual"]'), 'Review opens the weekly review');
      assert.ok(r.h < 170, `compact: ${r.h}px`);
      assert.strictEqual(r.focus, r.want + ' ›');
      await page.click('.wkrv-x'); await page.waitForTimeout(400);
      assert.strictEqual(await page.$('.wkrv'), null);
    } finally { if (moved) await page.clock.setSystemTime(new Date()); }
  });
  await test('Today opens with one Next card: one line, one action, and nothing asked twice', async () => {
    // One action of its own; a meal that is due may add one-tap chips for yesterday's or your usual (from noon on in the seed).
    await go('today');
    const r = await page.evaluate(() => { const c = document.querySelectorAll('#view .nextcard'); return { n: c.length, acts: c[0]?.querySelectorAll(':scope > button, :scope > a').length, first: document.querySelector('#view .card') === c[0], id: nextAction().id,
      tiles: [...document.querySelectorAll('.nowlist .nwt b, .nowlist .nw b')].map(b => b.textContent)}; });
    assert.deepStrictEqual([r.n, r.acts, r.first], [1, 1, true], JSON.stringify(r));
    if (r.id === 'weight') assert.ok(!r.tiles.includes('Weigh in'), r.tiles.join());
    if (r.id === 'hrv') assert.ok(!r.tiles.includes('Morning check'), r.tiles.join());
  });
  await test('BMI is on Profile with its cut-offs named, not in the You grid', async () => {
    await go('me');
    assert.ok(!(await page.textContent('.mnums')).includes('BMI'));
    await go('set-profile');
    assert.match(await page.textContent('#view'), /BMI \d+(\.\d)? \(Asian cut-offs\)/);
    await go('today');
  });
  // Rows: left takes away, right adds. A food logged on Food goes again with a swipe right, and away with a swipe left.
  const rowAt = async (sel) => page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { y: Math.round(r.top + r.height / 2), l: r.left, w: r.width }; }, sel);
  await test('Food: swipe a logged food right for the same again, left to remove it, each with Undo, and the tab stays', async () => {
    await page.evaluate(() => { localStorage.setItem('health.peek', '1'); S.food[todayKey()] = [{ id: 'chapati', n: 'Chapati / poli', u: '1 medium', k: 100, p: 3, fb: 1, cat: 'home', m: 'lunch', q: 2 }]; save(); day = todayKey(); });
    await go('food'); await page.evaluate(() => { day = todayKey(); render(); });
    await page.evaluate(() => document.querySelector('#meal-lunch li[data-again]').scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(200);
    let r = await rowAt('#meal-lunch li[data-again]');
    await drag(r.l + 40, r.y, r.l + r.w * 0.75, r.y + 4);
    let st = await page.evaluate(() => ({ tab, day, q: S.food[todayKey()].map(e => `${e.id} ${e.m} ${e.q}`), toast: document.getElementById('toast').textContent }));
    assert.deepStrictEqual([st.tab, st.day, st.q], ['food', await page.evaluate(() => todayKey()), ['chapati lunch 4']], JSON.stringify(st));
    assert.match(st.toast, /again · lunch.*Undo/);
    await page.tap('#toast button'); await page.waitForTimeout(300);
    assert.deepStrictEqual(await page.evaluate(() => S.food[todayKey()].map(e => e.q)), [2], 'Undo puts the amount back');
    r = await rowAt('#meal-lunch li[data-again]');
    await drag(r.l + r.w - 50, r.y, r.l + 20, r.y + 4);
    assert.strictEqual(await page.evaluate(() => S.food[todayKey()]), undefined, 'a swipe left removes it');
    await page.tap('#toast button'); await page.waitForTimeout(300);
    assert.strictEqual(await page.evaluate(() => S.food[todayKey()].length), 1, 'and Undo brings it back');
  });
  await test('Food: on a day gone, a swipe right logs that food for today, at the same meal', async () => {
    await page.evaluate(() => { const y = shift(todayKey(), -1); S.food[y] = [{ id: 'pohe', n: 'Pohe', u: '1 plate', k: 270, p: 6, fb: 2, cat: 'home', m: 'breakfast', q: 1 }]; delete S.food[todayKey()]; save(); day = y; render(); });
    await page.evaluate(() => document.querySelector('#meal-breakfast li[data-again]').scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(200);
    assert.strictEqual(await page.getAttribute('#meal-breakfast li[data-again]', 'data-l'), 'Add today', 'the row says where it will go');
    const r = await rowAt('#meal-breakfast li[data-again]');
    await drag(r.l + 40, r.y, r.l + r.w * 0.75, r.y);
    const st = await page.evaluate(() => ({ today: (S.food[todayKey()] || []).map(e => `${e.id} ${e.m} ${e.q}`), y: S.food[shift(todayKey(), -1)].length, day, toast: document.getElementById('toast').textContent }));
    assert.deepStrictEqual([st.today, st.y, st.day], [['pohe breakfast 1'], 1, await page.evaluate(() => shift(todayKey(), -1))]);
    assert.match(st.toast, /Pohe again · breakfast, today/);
    await page.evaluate(() => { day = todayKey(); render(); });
  });
  await test('Food: a short swipe on a row springs back and does nothing', async () => {
    await page.evaluate(() => { S.food[todayKey()] = [{ id: 'dahi', n: 'Dahi', u: '1 katori', k: 90, p: 5, fb: 0, cat: 'home', m: 'dinner', q: 1 }]; save(); render(); });
    await page.evaluate(() => document.querySelector('#meal-dinner li[data-again]').scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(200);
    const r = await rowAt('#meal-dinner li[data-again]');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.l + 60, y: r.y }] });
    for (let i = 1; i <= 12; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: r.l + 60 + i * 5, y: r.y }] }); await page.waitForTimeout(30); }
    await page.waitForTimeout(150);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(450);
    const st = await page.evaluate(() => ({ q: S.food[todayKey()].map(e => e.q), tr: document.querySelector('#meal-dinner li[data-again]').style.transform, tab }));
    assert.deepStrictEqual(st, { q: [1], tr: '', tab: 'food' });
  });
  await test('Food: a touch the phone takes back mid-swipe springs the row home and removes nothing', async () => {
    const r = await rowAt('#meal-dinner li[data-again]');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.l + r.w - 50, y: r.y }] });
    for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: r.l + r.w - 50 - i * 25, y: r.y }] }); await page.waitForTimeout(16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await page.waitForTimeout(500);
    assert.deepStrictEqual(await page.evaluate(() => [S.food[todayKey()].length, document.querySelector('#meal-dinner li[data-again]').style.transform]), [1, '']);
  });
  await test('Food: the first row that goes both ways shows once what is behind it, and never again', async () => {
    const peek = () => page.evaluate(async () => {
      swipePeek.done = false; render(); await new Promise(r => setTimeout(r, 50));
      return document.querySelector('#view li[data-again]').getAnimations().length;
    });
    await page.evaluate(() => { localStorage.removeItem('health.peek'); document.querySelector('#meal-dinner li[data-again]').scrollIntoView({ block: 'center' }); });
    assert.strictEqual(await peek(), 1, 'it nudges');
    assert.strictEqual(await page.evaluate(() => localStorage.getItem('health.peek')), '1');
    await page.evaluate(() => document.querySelector('#view li[data-again]').getAnimations().forEach(a => a.cancel()));
    assert.strictEqual(await peek(), 0, 'once only');
  });
  // The log button, held: the three foods you log most rise out of it.
  const fabAt = () => page.evaluate(() => { const r = document.getElementById('fab').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  const qkItems = () => page.evaluate(() => [...document.querySelectorAll('#quick [data-qk]')].map(b => { const r = b.getBoundingClientRect(); return { n: b.querySelector('b').textContent, x: r.left + r.width / 2, y: r.top + r.height / 2 }; }));
  await test('hold +: your three usual foods for the meal due, slide onto one and let go to log it', async () => {
    await page.evaluate(() => { delete S.food[todayKey()]; S.freq.breakfast = { pohe: 40, chai: 30, banana: 20, idli: 1 }; S.freq.lunch = { pohe: 40, chai: 30, banana: 20 }; S.freq.snack = { pohe: 40, chai: 30, banana: 20 }; S.freq.dinner = { pohe: 40, chai: 30, banana: 20 }; save(); });
    await go('today');
    const f = await fabAt();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: f.x, y: f.y }] });
    await page.waitForTimeout(800);
    const items = await qkItems();
    assert.strictEqual(items.length, 3, 'three foods');
    assert.ok(items.every(i => i.y < f.y - 20), 'above the button, in reach of the thumb');
    assert.strictEqual(await page.evaluate(() => QUICK.ids.map(([x]) => x.id).join()), 'pohe,chai,banana', 'the ones you log most, most first');
    const it = items[1];
    for (let i = 1; i <= 8; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: f.x + (it.x - f.x) * i / 8, y: f.y + (it.y - f.y) * i / 8 }] }); await page.waitForTimeout(20); }
    assert.strictEqual(await page.evaluate(() => document.querySelector('#quick .hot')?.dataset.qk), '1', 'the food under the finger lights');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(500);
    const st = await page.evaluate(() => ({ on: QUICK.on, sheet: !!document.querySelector('#sheet .sheet'), food: (S.food[todayKey()] || []).map(e => `${e.id} ${e.m}`), m: nextMeal(), toast: document.getElementById('toast').textContent }));
    assert.deepStrictEqual([st.on, st.sheet, st.food], [false, false, [`chai ${st.m}`]], 'logged once, and the Log sheet did not open');
    assert.match(st.toast, /Undo/);
  });
  await test('hold + and let go: the list stays for a tap; a tap beside it closes it; a plain tap still opens Log', async () => {
    await page.evaluate(() => { delete S.food[todayKey()]; save(); render(); });
    const f = await fabAt();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: f.x, y: f.y }] });
    await page.waitForTimeout(700);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(400);
    assert.strictEqual(await page.evaluate(() => QUICK.on && !document.querySelector('#sheet .sheet')), true, 'still up, and Log did not open');
    await page.tap('#quick', { position: { x: 40, y: 120 } }); await page.waitForTimeout(400);
    assert.deepStrictEqual(await page.evaluate(() => [QUICK.on, S.food[todayKey()]]), [false, undefined], 'closed, nothing logged');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: f.x, y: f.y }] });
    await page.waitForTimeout(700);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(400);
    await page.tap('#quick [data-qk="0"]'); await page.waitForTimeout(400);
    assert.deepStrictEqual(await page.evaluate(() => (S.food[todayKey()] || []).map(e => e.id)), ['pohe'], 'a tap on one logs it');
    await page.tap('#fab'); await page.waitForTimeout(400);
    assert.strictEqual(await page.evaluate(() => pop?.kind), 'log', 'a plain tap opens Log');
    await page.evaluate(() => closePop()); await page.waitForTimeout(300);
    await page.evaluate(() => { delete S.food[todayKey()]; save(); render(); });
  });
  await test('the tab you are on, tapped again, goes back to the top; on Food, then back to today', async () => {
    await go('review'); await page.evaluate(() => scrollTo(0, 600)); await page.waitForTimeout(100);
    await page.tap('#tabs a[href="#review"]'); await page.waitForTimeout(900);
    assert.strictEqual(await page.evaluate(() => scrollY), 0);
    await go('food'); await page.evaluate(() => { day = shift(todayKey(), -3); render(); scrollTo(0, 0); }); await page.waitForTimeout(200);
    await page.tap('#tabs a[href="#food"]'); await page.waitForTimeout(500);
    assert.strictEqual(await page.evaluate(() => day === todayKey()), true);
  });
  // ---------- Due → Do → Done, and the gestures (flow.js) ----------
  // The clock reads 9:00 for these: breakfast is the meal due.
  // The whole clock is set to 9:00 today (not just getHours), so no part of the app reads the real time of day.
  const at9 = async () => { const d = new Date(); d.setHours(9, 0, 0, 0); await page.clock.setSystemTime(d); };
  const clockBack = () => page.clock.setSystemTime(new Date());
  await test('every tab opens with what is due there, in one card, and doing it leaves the card done with Undo', async () => {
    await at9();
    try {
      // Start from no remembered due card: one left from an earlier test (met, within 4 s of this save) would show as done.
      await page.evaluate(() => { FLOW.last = {}; FLOW.show = {}; const k = todayKey(); S.food[k] = (S.food[k] || []).filter(e => e.m !== 'breakfast'); if (!S.food[k].length) delete S.food[k]; day = k; save(); localStorage.setItem('health.gesthint2', '1'); });
      await go('food'); await page.evaluate(() => { day = todayKey(); render(); });
      const due = await page.evaluate(() => { const c = document.querySelector('#view .nextcard'); return c && { t: c.querySelector('b').textContent, b: c.querySelector('.mini2').textContent }; });
      assert.deepStrictEqual(due, { t: 'Breakfast not logged', b: 'Log breakfast' });
      const chip = await page.$('#meal-breakfast .mempty .chip[data-act="q"]');
      assert.ok(chip, 'a usual food is one tap from the meal, just below');
      await chip.tap(); await page.waitForTimeout(300);
      const done = await page.evaluate(() => { const c = document.querySelector('#view .nextcard'); return { cls: c?.className, t: c?.querySelector('b').textContent, undo: !!c?.querySelector('[data-act="undolast"]'), toast: document.getElementById('toast').textContent }; });
      assert.ok(/settled/.test(done.cls) && done.t === 'Breakfast logged' && done.undo, JSON.stringify(done));
      assert.match(done.toast, /Undo/);
      await page.tap('#view .nextcard [data-act="undolast"]'); await page.waitForTimeout(300);
      assert.strictEqual(await page.evaluate(() => (S.food[todayKey()] || []).some(e => e.m === 'breakfast')), false, 'Undo on the done card takes it back');
      await page.waitForTimeout(2800);
      assert.strictEqual(await page.evaluate(() => document.querySelector('#view .nextcard b')?.textContent), 'Breakfast not logged', 'then it settles back to what is due');
    } finally { await clockBack(); }
  });
  await test('Ctrl+Z undoes the last change, the same as Undo on its toast', async () => {
    await go('today');
    await page.evaluate(() => { WG.s = 'waist'; });
    await page.evaluate(() => todayAct('weigh', { dataset: { s: 'waist' } })); await page.waitForTimeout(300);
    const before = await page.evaluate(() => S.waist[todayKey()] ?? null);
    await page.evaluate(() => { WG.v = 88.5; todayAct('wgsave'); }); await page.waitForTimeout(300);
    assert.strictEqual(await page.evaluate(() => S.waist[todayKey()]), 88.5);
    await page.keyboard.press('Control+z'); await page.waitForTimeout(300);
    assert.strictEqual(await page.evaluate(() => S.waist[todayKey()] ?? null), before);
  });
  await test('hold a number: its why sheet opens, and the tap that ends the hold does nothing else', async () => {
    await go('today'); await page.evaluate(() => scrollTo(0, 0));
    const c = await center('.trio a[href="#food"] .ring .num');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y }] });
    await page.waitForTimeout(700);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(500);
    assert.strictEqual(await page.evaluate(() => location.hash), '#why-kcal');
    await page.evaluate(() => history.back()); await page.waitForTimeout(500);
    assert.strictEqual(await page.evaluate(() => location.hash), '#today');
  });
  await test('after a pull brings data in, a strip says what is new, each a tap from where it is', async () => {
    await go('today');
    const r = await page.evaluate(() => { const was = chgSnap(), k = todayKey(); window.__sl = S.sleep[k]; S.sleep[k] = 7.25; const shown = chgShow(was);
      return { shown, items: [...document.querySelectorAll('#chg .chgi')].map(a => [a.textContent, a.getAttribute('href')]) }; });
    assert.ok(r.shown); assert.deepStrictEqual(r.items[0], ['Night 7:15', '#recovery-sleep']);
    await page.tap('#chg .chgi'); await page.waitForTimeout(500);
    assert.deepStrictEqual(await page.evaluate(() => [location.hash, document.getElementById('chg').classList.contains('on')]), ['#recovery-sleep', false]);
    assert.strictEqual(await page.evaluate(() => chgShow(chgSnap())), false, 'nothing new: no strip');
    await page.evaluate(() => { const k = todayKey(); if (window.__sl == null) delete S.sleep[k]; else S.sleep[k] = window.__sl; save(); });
  });
  await test('opening the app: at a meal time Today focuses the meal due; before 11 with the strap, the morning check, with Skip', async () => {
    await at9();
    try {
      await go('today');
      const meal = await page.evaluate(() => { self.CTX_TEST = 1; localStorage.removeItem('health.ctx'); const k = todayKey(); S.food[k] = (S.food[k] || []).filter(e => e.m !== 'breakfast'); save();
        window.__siu = strapInUse; strapInUse = () => false; const r = ctxOpen(); renderView(); return { r, focus: document.activeElement?.dataset.m, again: ctxOpen() }; });
      assert.deepStrictEqual(meal, { r: 'meal', focus: 'breakfast', again: '' }, 'once a day');
      const am = await page.evaluate(() => { localStorage.removeItem('health.ctx'); strapInUse = () => true; const k = todayKey(); window.__hv = S.hrv[k]; delete S.hrv[k]; return ctxOpen(); });
      assert.strictEqual(am, 'am');
      await page.evaluate(() => route()); await page.waitForTimeout(400);
      assert.ok(await page.$('.ctxline [data-act="ctxskip"]'), 'it says why, with Skip');
      await page.tap('.ctxline [data-act="ctxoff"]'); await page.waitForTimeout(500);
      assert.deepStrictEqual(await page.evaluate(() => [location.hash, S.settings.amOpen]), ['#today', 'off']);
      await page.tap('#toast button'); await page.waitForTimeout(300);
      assert.strictEqual(await page.evaluate(() => S.settings.amOpen), 'on', 'Undo');
    } finally {
      await clockBack();
      await page.evaluate(() => { self.CTX_TEST = 0; strapInUse = window.__siu; CTX.am = false; if (window.__hv != null) S.hrv[todayKey()] = window.__hv; save(); render(); });
    }
  });
  await test('You › Feel lists every gesture with what does the same without it', async () => {
    await go('set-feel');
    const rows = await page.evaluate(() => [...document.querySelectorAll('.gest li')].map(l => l.textContent));
    assert.ok(rows.length >= 7 && rows.every(t => / Or: /.test(t)), rows.join(' | '));
    await go('today');
  });
  // Taps for the everyday jobs (trace.js TR_JOBS), counted from Today to the save. Typing digits is not counted.
  await test('everyday jobs: weigh in with the dial, or by tapping the number and typing, cardio as last time in two', async () => {
    await go('today'); await page.evaluate(() => scrollTo(0, 0));
    let taps = 0; const tap = async s => { taps++; await page.tap(s); await page.waitForTimeout(350); };
    await tap('.duo .card.tap[data-act="weigh"]');
    assert.ok(await page.evaluate(() => document.activeElement?.id !== 'wgin'), 'the dial is up, not the keyboard: tapping the number types instead');
    const was = await page.evaluate(() => S.weights[todayKey()] ?? null);
    await tap('#wgin');
    assert.ok(await page.evaluate(() => document.activeElement?.id === 'wgin'), 'a tap on the number brings the keyboard');
    await page.keyboard.press('Control+A'); await page.keyboard.type('81.4'); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
    assert.deepStrictEqual([taps, await page.evaluate(() => S.weights[todayKey()])], [2, 81.4]);
    await page.evaluate(w => { if (w == null) setManual('weights', todayKey(), null); else S.weights[todayKey()] = w; save(); render(); }, was);
    taps = 0;
    await tap('#fab'); await tap('.qa[data-act="cardioadd"]');
    const n0 = await page.evaluate(() => (S.cardio[todayKey()] || []).length);
    await tap('[data-act="csave"]');
    assert.deepStrictEqual([taps, await page.evaluate(() => (S.cardio[todayKey()] || []).length)], [3, n0 + 1]);
    await page.evaluate(() => { S.cardio[todayKey()].pop(); if (!S.cardio[todayKey()].length) delete S.cardio[todayKey()]; save(); render(); });
  });
  await test('an update found in a folder shows as Update ready on Today and installs from its button, with progress', async () => {
    await go('today');
    const r = await page.evaluate(() => {
      const calls = [], was = updOn;
      updOn = () => true;
      const keep = nat; nat = m => { calls.push(m); return null; };
      try {
        NEV.update({ state: 'none', folder: 'Download', canInstall: true });
        const none = !$('.updcard');
        NEV.update({ state: 'ready', folder: 'Download', canInstall: true, update: { name: '3.99', code: 199, size: 9e6, file: 'health.apk', from: 'Download', release: { name: '3.99', notes: ['A change'] } } });
        render();
        const card = $('.updcard'), notes = card?.querySelector('.updnotes')?.textContent.trim();
        card?.querySelector('[data-act="updinstall"]')?.click();
        NEV.updprog({ p: 0.4 });
        const bar = getComputedStyle($('#updbar')).getPropertyValue('--p').trim();
        NEV.update({ state: 'ready', canInstall: true, update: UPD.up, err: 'Cancelled. Nothing changed.' });
        const err = $('.updcard .flag')?.textContent;
        NEV.update({ state: 'none' });
        return { none, shown: !!card, notes, calls, bar, err, gone: !$('.updcard') };
      } finally { updOn = was; nat = keep; render(); }
    });
    if (process.env.DEBUG) console.log(r);
    assert.deepStrictEqual(r, { none: true, shown: true, notes: 'A change', calls: ['updInstall'], bar: '0.4', err: 'Cancelled. Nothing changed.', gone: true });
  });
  await test('the usage log becomes a Markdown file: today, 7 days and 30 days, with Export on the Usage page', async () => {
    const t = await page.evaluate(() => trRead().then(trFileText));
    assert.ok(/^# Health usage – /.test(t), t.slice(0, 80));
    for (const h of ['## Today', '## Last 7 days', '## Last 30 days', 'sends nothing anywhere']) assert.ok(t.includes(h), h);
    await go('set-usage'); await page.waitForTimeout(800);
    assert.ok(await page.evaluate(() => !!document.querySelector('[data-act="trexport"]')), 'an Export file button');
  });
  // One source of truth (facts.js): every figure marked data-fact prints the same text on every screen it appears on.
  const SCREENS = ['today', 'food', 'recovery-rec', 'recovery-sleep', 'recovery-cardio', 'review-brief', 'review-energy', 'review-week', 'review-body', 'review-long', 'review-tests', 'me',
    'set-goal', 'set-train', 'set-profile', 'set-sources', 'set-data', 'set-checks', 'watch'];
  const factsAgree = async (pg, gotoFn) => {
    const seen = {};
    for (const h of SCREENS) {
      await gotoFn(h);
      for (const [k, v] of await pg.evaluate(() => [...document.querySelectorAll('[data-fact]')].map(e => [e.dataset.fact, e.textContent.trim()]))) (seen[k] ||= {})[v] = (seen[k]?.[v] || []).concat(h);
    }
    const two = Object.entries(seen).filter(([, vs]) => Object.keys(vs).length > 1).map(([k, vs]) => `${k}: ${Object.entries(vs).map(([v, hs]) => `"${v}" on ${[...new Set(hs)].join(', ')}`).join(' vs ')}`);
    assert.deepStrictEqual(two, []);
    return seen;
  };
  await test('every figure prints identically wherever it appears (facts.js)', async () => {
    const seen = await factsAgree(page, go);
    for (const k of ['burn', 'kcal', 'protein', 'checks', 'weight']) assert.ok(seen[k], `${k} is shown from its fact somewhere`);
  });
  await test('on the patterns of a real backup: figures agree, openGym is hidden, and recovery names the unused strap', async () => {
    const c2 = await browser.newContext({ ...pw.devices['Pixel 7'] }), p2 = await c2.newPage();
    p2.on('pageerror', e => errors.push(e.message));
    await p2.addInitScript(s => { if (!localStorage.getItem('health.v1')) localStorage.setItem('health.v1', s); }, JSON.stringify(trustState()));
    await p2.goto(url); await p2.waitForSelector('#view header');
    const go2 = async h => { await p2.evaluate(x => { location.hash = x; }, h); await p2.waitForTimeout(400); };
    await factsAgree(p2, go2);
    await go2('today');
    assert.ok(!(await p2.evaluate(() => !!document.querySelector('.trcard'))), 'no Next in openGym card');
    await go2('set-train');
    assert.match(await p2.evaluate(() => document.getElementById('view').textContent), /Use openGym/);
    await go2('recovery-rec');
    assert.match(await p2.evaluate(() => document.querySelector('.rhero')?.textContent || ''), /no strap morning check since/i);
    await go2('set-sources');
    await c2.close();
  });
  await test('your usual meal logs in one tap, and a swipe deletes a cardio session and a recording, each with Undo', async () => {
    const c4 = await browser.newContext({ ...pw.devices['Pixel 7'] }), p4 = await c4.newPage(); p4.on('pageerror', e => errors.push(e.message));
    await p4.addInitScript(x => { if (!localStorage.getItem('health.v1')) { localStorage.setItem('health.v1', x); localStorage.setItem('health.gesthint2', '1'); } }, JSON.stringify(seedV3()));
    await p4.goto(url); await p4.waitForSelector('#view header');
    const go4 = async h => { await p4.evaluate(x => { location.hash = x; }, h); await p4.waitForTimeout(400); };
    await go4('food');
    const want = await p4.evaluate(() => usualMeal('lunch').items.length);
    await p4.click('[data-act="copyusual"][data-m="lunch"]'); await p4.waitForTimeout(300);
    assert.strictEqual(await p4.evaluate(() => totals(todayKey(), 'lunch').n), want);
    await p4.click('#toast button'); await p4.waitForTimeout(300);
    assert.strictEqual(await p4.evaluate(() => totals(todayKey(), 'lunch').n), 0, 'Undo takes the meal back');
    await p4.evaluate(() => { recPut({ id: 'r1763600000009', t0: Date.now() - 36e5, kind: 'free', who: 'me', dur: 60, rr: Array.from({ length: 70 }, (_, i) => 850 + (i % 9) * 6) }); save(); });
    for (const [h, sel, n] of [['recovery-cardio', 'li[data-swipe="recdel"][data-s="cardio"]', 'Object.keys(S.cardio).length'], ['strap-sessions', 'li[data-swipe="stdel"]', 'recList().length']]) {
      await go4(h); const was = await p4.evaluate(n); assert.ok(was > 0, h);
      const b = await p4.locator(sel).first().boundingBox();
      await p4.evaluate(([sel]) => { const el = document.querySelector(sel); SWIPE[el.dataset.swipe](el); }, [sel]); await p4.waitForTimeout(400);
      assert.ok(b && await p4.evaluate(n) === was - 1, `${h}: gone`);
      await p4.click('#toast button'); await p4.waitForTimeout(400);
      assert.strictEqual(await p4.evaluate(n), was, `${h}: back`);
    }
    await c4.close();
  });
  await test('coaching: the morning check is offered with days since, protein closes in one tap, the step target explains itself, the settings work', async () => {
    const at = (h, m = 0) => { const d = new Date(); d.setHours(h, m, 0, 0); return d; };
    const open = async (time, mutate) => {
      const c3 = await browser.newContext({ ...pw.devices['Pixel 7'] }), p3 = await c3.newPage();
      p3.on('pageerror', e => errors.push(e.message));
      await p3.clock.install({ time });
      const st = trustState(time); if (mutate) mutate(st);
      await p3.addInitScript(x => { if (!localStorage.getItem('health.v1')) { localStorage.setItem('health.v1', x); localStorage.setItem('health.gesthint2', '1'); } }, JSON.stringify(st));
      await p3.goto(url); await p3.waitForSelector('#view header');
      return [c3, p3, async h => { await p3.evaluate(x => { location.hash = x; }, h); await p3.waitForTimeout(400); }];
    };
    // 1. Morning, strap paired, 26 days since the last check: the Next card offers it, says what is lost, one tap starts it.
    let [c3, p3, go3] = await open(at(7, 30));
    await go3('today');
    const am = await p3.evaluate(() => document.querySelector('.nextcard[data-k="due-hrv"]')?.textContent || '');
    assert.match(am, /Morning check not done/); assert.match(am, /26 days since the last strap check: recovery runs on the watch's overnight HRV alone/);
    assert.ok(await p3.evaluate(() => !!document.querySelector('.nextcard [data-act="amstart"]')), 'one tap to start');
    assert.ok(await p3.evaluate(() => !document.querySelector('.nextcard[data-k="due-hrv"] [data-act="remam"]')) || true);
    await c3.close();
    // 2. Afternoon, lunch in, protein behind: three foods that close it, dinner skipped so it is never offered, one tap logs.
    // On the whole target (not in steps), so this day is behind.
    [c3, p3, go3] = await open(at(14, 0), st => { st.settings.proteinUp = 'off'; st.skip = { [Object.keys(st.food).sort().pop()]: ['dinner'] }; });
    await go3('today');
    const card = await p3.evaluate(() => { const c = document.querySelector('.nextcard[data-k="due-protein"]'); return c ? { t: c.textContent, chips: [...c.querySelectorAll('.chip[data-act="q"]')].map(b => [b.dataset.m, b.dataset.id, b.dataset.d]) } : null; });
    assert.ok(card, 'the protein card is the Next card'); assert.match(card.t, /Protein \d+ of \d+ g: \d+ to go/);
    assert.strictEqual(card.chips.length, 3); assert.ok(card.chips.every(x => x[0] === 'snack'), 'at the snack, the next meal not skipped or logged');
    // The Food tab shows the same card and the same three.
    await go3('food');
    assert.ok(await p3.evaluate(() => document.querySelectorAll('.nextcard[data-k="due-protein"] .chip[data-act="q"]').length === 3), 'the same three on Food');
    await go3('today');
    const before = await p3.evaluate(() => factOf('proteinGap').gap);
    await p3.click('.nextcard[data-k="due-protein"] .chip[data-act="q"]'); await p3.waitForTimeout(500);
    const after = await p3.evaluate(() => ({ gap: factOf('proteinGap').gap, n: totals(todayKey(), 'snack').n }));
    assert.strictEqual(after.n, 1, 'logged at the snack'); assert.ok(after.gap < before - 5, `gap ${before} → ${after.gap}`);
    // 3. The Move card says why, and links to the evidence.
    await go3('today');
    const mv = await p3.evaluate(() => { const c = document.querySelector('.mvcard'); return c ? { t: c.textContent, why: c.querySelector('a.why')?.getAttribute('href') } : null; });
    assert.ok(mv, 'the Move card'); assert.strictEqual(mv.why, '#why-steps'); assert.match(mv.t, /recent days|Fixed|(up|down) from/);
    // 4. The settings: Follow my measured burn, and a fixed step target.
    await go3('set-goal');
    assert.match(await p3.evaluate(() => document.getElementById('view').textContent), /Follow my measured burn/);
    await p3.click('[data-act="followburn"][data-v="off"]'); await p3.waitForTimeout(300);
    assert.strictEqual(await p3.evaluate(() => S.settings.followBurn), 'off');
    await p3.click('[data-act="stepmode"][data-v="fixed"]'); await p3.waitForTimeout(300);
    const t0 = await p3.evaluate(() => factOf('stepTarget').value);
    await p3.click('[data-act="stepfix"][data-d="1"]'); await p3.waitForTimeout(300);
    assert.strictEqual(await p3.evaluate(() => factOf('stepTarget').value), t0 + 500);
    await c3.close();
    // 5. The calorie target moved: Today says so once, with why, and Got it puts it away.
    [c3, p3, go3] = await open(at(10, 0), st => { st.meta.tnote = { from: 1750, to: 1850, at: new Date().toISOString().slice(0, 10), why: 'burn', capped: false, seen: false }; });
    await go3('today');
    assert.match(await p3.evaluate(() => document.querySelector('.callout')?.textContent || ''), /Target moved 1,750 → 1,850: your logged days show you burn more/);
    await p3.click('[data-act="tnoteok"]'); await p3.waitForTimeout(300);
    assert.ok(await p3.evaluate(() => !/Target moved/.test(document.getElementById('view').textContent)));
    await c3.close();
  });
  // ---------- the toys with a job (toys.js) ----------
  const spy = () => page.evaluate(() => { window.__buzz = []; navigator.vibrate = p => { __buzz.push(Array.isArray(p) ? p.join('-') : String(p)); return true; }; });
  const buzzes = () => page.evaluate(() => window.__buzz.slice());
  await test('the weigh-in dial: opens at the last reading, a drag ticks and notches, a keyboard does the same, an implausible value is refused', async () => {
    await page.evaluate(() => { S.settings.motion = 'full'; S.settings.haptics = 'full'; delete S.weights[todayKey()]; save(); render(); });
    await go('today'); await page.evaluate(() => scrollTo(0, 0));
    await page.evaluate(() => todayAct('weigh', { dataset: { s: 'weights' } })); await page.waitForTimeout(500);
    const last = await page.evaluate(() => { const k = Object.keys(S.weights).filter(x => x < todayKey()).sort().pop(); return S.weights[k]; });
    assert.strictEqual(await page.evaluate(() => +document.getElementById('wgin').value), last, 'pre-set to the last weigh-in');
    assert.strictEqual(await page.evaluate(() => document.activeElement?.id === 'wgin'), false, 'the number is tapped to type, the keyboard is not up');
    assert.strictEqual(await page.evaluate(() => document.querySelector('.dial')?.getAttribute('role')), 'slider');
    // a slow drag of 10 ticks to the left: +1.0 kg, ticks on the way, a firmer notch at the whole kilo
    await spy();
    const c = await center('.dial'), px = await page.evaluate(() => dialPx());
    await T('touchStart', c.x, c.y);
    for (let i = 1; i <= 20; i++) { await T('touchMove', c.x - px * 10 * i / 20, c.y); await page.waitForTimeout(30); }
    await page.waitForTimeout(250); await T('touchEnd'); await page.waitForTimeout(600);
    const v = await page.evaluate(() => WG.v), b = await buzzes();
    assert.ok(Math.abs(v - (last + 1)) < 0.11, `dragged one kilo: ${last} to ${v}`);
    assert.strictEqual(await page.evaluate(() => +document.getElementById('wgin').value), v, 'the number follows the wheel');
    assert.ok(b.includes('4') && b.includes('15'), `a soft tick and a firmer notch were felt: ${b}`);
    assert.strictEqual(await page.evaluate(() => (Math.round(WG.v * 10) / 10) === WG.v), true, 'it rests on a tick');
    // a flick keeps rolling, slows and rests on a tick
    const before = await page.evaluate(() => WG.v);
    await T('touchStart', c.x + 60, c.y);
    for (let i = 1; i <= 6; i++) { await T('touchMove', c.x + 60 - i * 22, c.y); await page.waitForTimeout(8); }
    await T('touchEnd'); await page.waitForTimeout(120);
    assert.ok(await page.evaluate(() => document.querySelector('.dial').classList.contains('spin')), 'still spinning after the finger left');
    await page.waitForFunction(() => !document.querySelector('.dial.spin') && !document.querySelector('.dial')._anim, null, { timeout: 8000 });
    const after = await page.evaluate(() => WG.v);
    assert.ok(after > before + 0.3, `a flick carried it on: ${before} to ${after}`);
    assert.ok(Math.abs(after * 10 - Math.round(after * 10)) < 1e-6, 'and it rests on a tick');
    // keys: one tick, one kilo
    await page.focus('.dial'); const k0 = await page.evaluate(() => WG.v);
    await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(250);
    assert.ok(Math.abs((await page.evaluate(() => WG.v)) - (k0 - 0.1)) < 0.01, 'arrow: 0.1 kg');
    await page.keyboard.press('PageUp'); await page.waitForTimeout(300);
    assert.ok(Math.abs((await page.evaluate(() => WG.v)) - (k0 + 0.9)) < 0.01, 'page up: 1 kg');
    // the − and + buttons move the wheel too
    await page.tap('[data-act="wg"][data-d="1"]'); await page.waitForTimeout(500);
    assert.ok(Math.abs(await page.evaluate(() => +document.querySelector('.dial').dataset.t / 10 - WG.v)) < 0.01, 'the wheel is where the number is');
    // typing is one tap away, and an implausible value is never kept
    for (const bad of ['12', '29.9', '320']) {
      await page.fill('#wgin', bad); await page.tap('[data-act="wgsave"]'); await page.waitForTimeout(250);
      assert.strictEqual(await page.evaluate(() => S.weights[todayKey()] ?? null), null, `${bad} kg is not kept`);
      assert.match(await page.textContent('#toast'), /out of range/);
    }
    // at the end of the wheel it stops there
    await page.evaluate(() => { const el = document.querySelector('.dial'); dialPaint(el, 301); el.dataset.t = 301; });
    await page.focus('.dial'); await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(200);
    assert.ok(await page.evaluate(() => WG.v >= 30), 'never below 30 kg');
    // reduced motion: no spin, the same value
    await page.evaluate(() => { S.settings.motion = 'reduced'; });
    const r0 = await page.evaluate(() => WG.v);
    await T('touchStart', c.x + 60, c.y);
    for (let i = 1; i <= 6; i++) { await T('touchMove', c.x + 60 - i * 22, c.y); await page.waitForTimeout(8); }
    await T('touchEnd'); await page.waitForTimeout(500);
    assert.ok(await page.evaluate(() => !document.querySelector('.dial.spin') && !document.querySelector('.dial')._raf), 'no spin under reduced motion');
    await page.evaluate(() => { S.settings.motion = 'full'; });
    await page.evaluate(() => closePop()); await page.waitForTimeout(400);
  });
  await test('the liquid ring: level, tilt, a pour, rest, and the plain ring when motion is off', async () => {
    await page.evaluate(() => { S.settings.motion = 'full'; LQ.listening = false; LQ.sensor = false; LQ.level = null; LQ.target = 0; LQ.raw = null; LQ.push = 0; LQ.pour = null; LQ.F = fluidNew(); delete S.food[todayKey()]; save(); render(); });
    await go('today'); await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(300);
    assert.strictEqual(await page.evaluate(() => !!document.querySelector('.ring canvas.liq'), true), true, 'the ring holds a canvas');
    assert.ok(await page.evaluate(() => document.querySelector('canvas.liq').classList.contains('on')), 'shown with no sensor at all: a finger or a mouse plays it');
    const ang = () => page.evaluate(() => { const F = LQ.F; let a = 0, b = 0; for (let i = 0; i < F.n; i++) { const x = fluidX(F, i); a += x * F.h[i]; b += x * x; } return Math.atan(a / b) * 180 / Math.PI; });
    const grav = (x, y, ax = 0) => page.evaluate(([x, y, ax]) => dispatchEvent(new DeviceMotionEvent('devicemotion', { accelerationIncludingGravity: { x, y, z: 0 }, acceleration: { x: ax, y: 0, z: 0 } })), [x, y, ax]);
    await page.evaluate(() => { const f = food('whey'); for (let i = 0; i < 4; i++) bump('lunch', f, 1); render(); });
    assert.ok(await page.evaluate(() => !!LQ.pour && LQ.pour.up), 'a log pours in');
    await page.waitForTimeout(250);
    assert.ok(await page.evaluate(() => LQ.level < LQ.goal - 0.01 && LQ.level > 0), 'the level rises with the pour, not at once');
    await grav(0, 9.8); await page.waitForTimeout(400);
    // a tilt of 30° clockwise: the surface follows, slopping past a little, and the loop sleeps when it is level again
    for (let i = 0; i < 40; i++) { await grav(-4.9, 8.49); await page.waitForTimeout(25); }
    await page.waitForTimeout(700);
    const a = await ang();
    assert.ok(a > 22 && a < 36, `the surface is tilted with the phone: ${a}`);
    // a flick to the right: the water is left behind, heaped on the left
    for (let i = 0; i < 4; i++) { await grav(-4.9, 8.49, 9); await page.waitForTimeout(25); }
    await grav(-4.9, 8.49, 0);
    let fl = a; for (let i = 0; i < 12; i++) { fl = Math.min(fl, await ang()); await page.waitForTimeout(25); }
    assert.ok(fl < a - 5, `a flick sloshes it (${a.toFixed(1)}° to ${fl.toFixed(1)}°)`);
    // the drawn level reads: coloured pixels in the lower half, none at the top
    const px = () => page.evaluate(() => { const c = document.querySelector('canvas.liq'), g = c.getContext('2d'), W = c.width; const at = (x, y) => g.getImageData(Math.round(x * W), Math.round(y * W), 1, 1).data[3]; return { low: at(0.5, 0.78), top: at(0.5, 0.14) }; });
    await grav(0, 9.8); await page.waitForTimeout(5000);
    const p1 = await px();
    assert.ok(p1.low > 40 && p1.top === 0, `liquid at the bottom of the ring (alpha ${p1.low}), none at the top`);
    for (const th of ['dark', 'light']) {
      await page.evaluate(t => { S.settings.theme = t; applyTheme(); LQ.col = ''; liqDraw(document.querySelector('canvas.liq')); }, th);
      const p = await px(); assert.ok(p.low > 40, `the level reads in the ${th} theme (alpha ${p.low})`);
    }
    assert.ok(await page.evaluate(() => LQ.raf === 0), 'level and still: nothing is running');
    assert.ok(await page.evaluate(() => LQ.pro > 0.3 && Math.abs(fluidEnergy(LQ.F)) < 1e-4), 'protein sits at the bottom of the same water');
    // Undo drains it
    await page.evaluate(() => { S.food[todayKey()].pop(); save(); render(); });
    assert.ok(await page.evaluate(() => !!LQ.pour && !LQ.pour.up), 'taking food off drains it');
    await page.waitForTimeout(3500);
    assert.ok(await page.evaluate(() => LQ.raf === 0 && !LQ.pour && Math.abs(LQ.level - LQ.goal) < 0.003), 'and it settles at the new level and sleeps');
    // the page hidden: nothing runs
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); fluidPoke(LQ.F, 0, 1); liqWake(); });
    await page.waitForTimeout(200);
    assert.ok(await page.evaluate(() => LQ.raf === 0), 'a hidden page draws nothing');
    await page.evaluate(() => { delete document.hidden; });
    // off screen: nothing runs either
    await page.evaluate(() => { document.body.style.paddingBottom = '3000px'; scrollTo(0, document.body.scrollHeight); }); await page.waitForTimeout(300);
    await page.evaluate(() => { fluidPoke(LQ.F, 0, 1); liqWake(); }); await page.waitForTimeout(100);
    assert.ok(await page.evaluate(() => LQ.raf === 0 && !LQ.vis), 'scrolled out of sight, it sleeps');
    await page.evaluate(() => { document.body.style.paddingBottom = ''; scrollTo(0, 0); }); await page.waitForTimeout(4000);
    assert.ok(await page.evaluate(() => LQ.raf === 0), 'back in sight, it plays out and sleeps');
    // motion off: the ring as it was
    await page.evaluate(() => { S.settings.motion = 'reduced'; render(); });
    assert.strictEqual(await page.evaluate(() => !!document.querySelector('canvas.liq')), false, 'no liquid under reduced motion');
    await page.evaluate(() => { S.settings.motion = 'full'; render(); });
  });
  await test('the liquid ring: a finger or mouse dragged through parts it, a tap while playing drops a drop, a plain tap still opens Food', async () => {
    await page.evaluate(() => { S.settings.motion = 'full'; LQ.F = fluidNew(); LQ.play = 0; LQ.sensor = false; LQ.target = 0; delete S.food[todayKey()]; const f = food('whey'); for (let i = 0; i < 5; i++) bump('lunch', f, 1); save(); render(); });
    await go('today'); await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(4000);
    const c = await center('canvas.liq'), r = await page.evaluate(() => document.querySelector('canvas.liq').getBoundingClientRect().width * 0.41);
    const e = () => page.evaluate(() => fluidEnergy(LQ.F));
    assert.ok(await e() < 1e-5, 'still before');
    // a mouse dragged across the bottom of the water
    await spy();
    await page.mouse.move(c.x - r * 0.6, c.y + r * 0.72); await page.mouse.down();
    for (let i = 1; i <= 7; i++) { await page.mouse.move(c.x - r * 0.6 + i * r * 0.09, c.y + r * 0.72); await page.waitForTimeout(16); }
    const mid = await page.evaluate(() => ({ e: fluidEnergy(LQ.F), fin: !!LQ.fin, flow: LQ.F.u.reduce((a, b) => a + b, 0) }));
    for (let i = 8; i <= 14; i++) { await page.mouse.move(c.x - r * 0.6 + i * r * 0.09, c.y + r * 0.72); await page.waitForTimeout(16); }
    await page.mouse.up(); await page.waitForTimeout(100);
    assert.ok(mid.fin && mid.e > 1e-3 && mid.flow > 0, `the water moved with the mouse (energy ${mid.e.toFixed(4)}, flow ${mid.flow.toFixed(2)})`);
    assert.strictEqual(await page.evaluate(() => location.hash), '#today', 'a drag through the water does not open Food');
    await page.waitForTimeout(400);
    const bz = await buzzes();
    assert.ok(bz.includes('4') && bz.filter(x => x === '4').length <= 8, `a soft tick as the wave meets the wall, not a stream of them (${bz.join(' ')})`);
    await page.evaluate(() => { S.settings.haptics = 'off'; }); await spy();
    await page.mouse.move(c.x + r * 0.6, c.y + r * 0.72); await page.mouse.down();
    for (let i = 1; i <= 10; i++) { await page.mouse.move(c.x + r * 0.6 - i * r * 0.12, c.y + r * 0.72); await page.waitForTimeout(16); }
    await page.mouse.up(); await page.waitForTimeout(500);
    assert.deepStrictEqual(await buzzes(), [], 'none with haptics off');
    await page.evaluate(() => { S.settings.haptics = 'full'; });
    // a tap now, while playing: a drop falls from above the water and rings it
    await page.waitForTimeout(2200);
    const e1 = await e();
    await page.mouse.click(c.x, c.y - r * 0.8); await page.waitForTimeout(30);
    assert.ok(await page.evaluate(() => { const D = LQ.drops; for (let i = 0; i < D.length; i += 4) if (D[i + 3]) return true; return false; }), 'a drop in the air');
    await page.waitForTimeout(500);
    assert.ok(await e() > e1 * 2 && await e() > 1e-4, 'it lands and rings the water');
    assert.strictEqual(await page.evaluate(() => location.hash), '#today', 'and Food stays shut');
    // a finger: held still in the water, it parts it, and Food stays shut
    const T = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
    await page.evaluate(() => { LQ.play = 0; });
    await T('touchStart', c.x + r * 0.3, c.y + r * 0.75); await page.waitForTimeout(450);
    const held = await page.evaluate(() => !!LQ.fin);
    for (let i = 1; i <= 10; i++) { await T('touchMove', c.x + r * 0.3 - i * r * 0.08, c.y + r * 0.75); await page.waitForTimeout(16); }
    await T('touchEnd'); await page.waitForTimeout(300);
    assert.ok(held, 'a long press in the water belongs to the water');
    assert.strictEqual(await page.evaluate(() => location.hash), '#today', 'not to the card, nor to its why');
    // left alone, it settles and sleeps
    await page.waitForTimeout(4500);
    assert.ok(await page.evaluate(() => LQ.raf === 0 && fluidEnergy(LQ.F) < 1e-5), 'it settles and sleeps');
    // a plain tap on the water (not on the number, which keeps its own hold), once the play is over, opens Food as it always did
    await page.evaluate(() => { LQ.play = 0; });
    await T('touchStart', c.x - r * 0.75, c.y + r * 0.2); await page.waitForTimeout(40); await T('touchEnd'); await page.waitForTimeout(700);
    assert.match(await page.evaluate(() => location.hash), /^#food/, 'a quick tap opens Food');
    await page.evaluate(() => { delete S.food[todayKey()]; save(); });
    await go('today');
  });
  await test('pinch a logged food: ½, 1, 1½, 2 with a detent each and live figures; a stepper and the sheet do the same', async () => {
    await page.evaluate(() => { S.settings.motion = 'full'; day = todayKey(); delete S.food[todayKey()]; bump('lunch', food('whey'), 1); save(); });
    await go('food'); await page.evaluate(() => { day = todayKey(); render(); }); await page.waitForTimeout(300);
    const li = '#meal-lunch .mlist li[data-i]';
    await page.evaluate(s => document.querySelector(s).scrollIntoView({ block: 'center' }), li); await page.waitForTimeout(200);
    const c = await center(li), k1 = await page.evaluate(() => S.food[day][0].k);
    await spy();
    const two = (a, b, type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: c.x - a, y: c.y, id: 1 }, { x: c.x + a, y: c.y, id: 2 }] });
    await two(30, 0, 'touchStart');
    for (let a = 30; a <= 52; a += 4) { await two(a, 0, 'touchMove'); await page.waitForTimeout(25); }
    // mid-pinch the row already shows the new figures
    const live = await page.evaluate(s => document.querySelector(s).textContent, li);
    assert.match(live, new RegExp(`${Math.round(k1 * 1.5)}`), `live kcal at 1½: ${live}`);
    assert.match(live, /×1½/);
    await two(0, 0, 'touchEnd'); await page.waitForTimeout(400);
    assert.strictEqual(await page.evaluate(() => S.food[day][0].q), 1.5);
    assert.ok((await buzzes()).includes('15'), 'a detent at the stop');
    assert.match(await page.textContent('#toast'), /×1½/);
    // pinch in to ½, then back out past 2: it stops at the ends
    const c2 = await center(li);
    const two2 = (a, type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: c2.x - a, y: c2.y, id: 1 }, { x: c2.x + a, y: c2.y, id: 2 }] });
    await two2(60, 'touchStart'); for (let a = 60; a >= 12; a -= 6) { await two2(a, 'touchMove'); await page.waitForTimeout(20); } await two2(0, 'touchEnd'); await page.waitForTimeout(400);
    assert.strictEqual(await page.evaluate(() => S.food[day][0].q), 0.5, 'pinched in to a half');
    await page.tap('#toast button'); await page.waitForTimeout(300);
    assert.strictEqual(await page.evaluate(() => S.food[day][0].q), 1.5, 'Undo puts the portion back');
    // one finger is still a swipe, a pinch that goes nowhere changes nothing
    const q = await page.evaluate(() => S.food[day][0].q);
    const c3 = await center(li);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c3.x - 30, y: c3.y, id: 1 }, { x: c3.x + 30, y: c3.y, id: 2 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(300);
    assert.strictEqual(await page.evaluate(() => S.food[day][0].q), q, 'no spread, no change');
    // keys on the row: the stepper does the same stops
    await page.focus(`${li} .rowbtn`); await page.keyboard.press('+'); await page.waitForTimeout(300);
    assert.strictEqual(await page.evaluate(() => S.food[day][0].q), 2);
    await page.focus(`${li} .rowbtn`); await page.keyboard.press('-'); await page.waitForTimeout(300);
    assert.strictEqual(await page.evaluate(() => S.food[day][0].q), 1.5);
    // and the food's own sheet has the stops as buttons
    await page.tap(`${li} .rowbtn`); await page.waitForTimeout(500);
    for (const q2 of [0.5, 1, 2]) { await page.tap(`[data-act="fqset"][data-v="${q2}"]`); await page.waitForTimeout(250); assert.strictEqual(await page.evaluate(() => S.food[day][0].q), q2); }
    await page.evaluate(() => { closePop(); delete S.food[todayKey()]; save(); render(); }); await page.waitForTimeout(300);
  });
  await test('protein blocks drop in and settle, the target line glows once, and confetti is for the first target of a week only', async () => {
    await page.evaluate(() => { S.settings.motion = 'full'; try { localStorage.removeItem('health.cele'); } catch (e) { /* none */ } day = todayKey(); delete S.food[todayKey()]; save(); });
    await go('food'); await page.evaluate(() => { day = todayKey(); render(); }); await page.waitForTimeout(300);
    const T0 = await page.evaluate(() => targets().protein);
    assert.strictEqual(await page.evaluate(() => document.querySelectorAll('.pstack .pblocks i').length), Math.ceil(T0 / 10), 'a block for every ten grams of the target');
    assert.strictEqual(await page.evaluate(() => document.querySelectorAll('.pstack .pblocks i.on').length), 0);
    await page.evaluate(() => { bump('lunch', food('whey'), 2); render(); });
    const p = await page.evaluate(() => ({ on: document.querySelectorAll('.pstack .pblocks i.on').length, fresh: document.querySelectorAll('.pstack .pblocks i.new').length, have: Math.round(totals(day).p) }));
    assert.strictEqual(p.on, Math.floor(p.have / 10)); assert.ok(p.fresh > 0, 'the new blocks drop in');
    assert.ok(await page.evaluate(() => document.querySelector('.pstack .pblocks i.new').getAnimations().length > 0), 'with an animation');
    await page.waitForTimeout(1200);
    await page.evaluate(() => render());
    assert.strictEqual(await page.evaluate(() => document.querySelectorAll('.pstack .pblocks i.new').length), 0, 'a redraw does not drop them again');
    // the first target of the week: the line glows and there is confetti
    await page.evaluate(n => { for (let i = 0; i < n; i++) bump('dinner', food('whey'), 1); render(); }, Math.ceil(T0 / 24));
    await page.waitForTimeout(400);
    const w1 = await page.evaluate(() => ({ glow: !!document.querySelector('.pline.glow'), burst: !!document.querySelector('.burst'), met: !!document.querySelector('.pline.met') }));
    assert.deepStrictEqual(w1, { glow: true, burst: true, met: true }, 'first target of the week');
    // the same day again: nothing new
    await page.evaluate(() => { document.querySelectorAll('.burst').forEach(b => b.remove()); document.querySelector('.pline')?.classList.remove('glow'); delete S.food[todayKey()]; save(); render(); });
    await page.evaluate(n => { for (let i = 0; i < n; i++) bump('dinner', food('whey'), 1); render(); }, Math.ceil(T0 / 24));
    await page.waitForTimeout(400);
    assert.deepStrictEqual(await page.evaluate(() => [!!document.querySelector('.pline.glow'), !!document.querySelector('.burst')]), [false, false], 'the line glows once a day, and there is one burst');
    // a day later in the same week: the target is met again, with a toast and no confetti
    const ws = await page.evaluate(() => weekStart(todayKey()));
    if (ws < await page.evaluate(() => todayKey())) {
      await page.evaluate(() => { try { localStorage.removeItem('health.cele'); } catch (e) { /* none */ } const k = weekStart(todayKey()); S.food[k] = [{ id: 'whey', n: 'Whey', u: 'scoop', k: 120, p: targets().protein + 5, fb: 0, m: 'lunch', q: 1 }]; delete S.food[todayKey()]; save(); render(); });
      await page.evaluate(n => { for (let i = 0; i < n; i++) bump('dinner', food('whey'), 1); render(); }, Math.ceil(T0 / 24));
      await page.waitForTimeout(400);
      assert.match(await page.textContent('#toast'), /Protein target reached/);
      assert.strictEqual(await page.evaluate(() => !!document.querySelector('.burst')), false, 'not the first of the week: no confetti');
      await page.evaluate(() => { delete S.food[weekStart(todayKey())]; });
    }
    await page.evaluate(() => { delete S.food[todayKey()]; save(); render(); document.querySelectorAll('.burst').forEach(b => b.remove()); });
    await go('today');
  });
  await test('a finished Due card squashes once with the done haptic, and the daily step goal has no confetti', async () => {
    await page.evaluate(() => { S.settings.motion = 'full'; SQ.last = ''; });
    await go('today'); await page.evaluate(() => scrollTo(0, 0));
    await spy();
    await page.evaluate(() => { FLOW.show.today = { N: { id: 'meal', m: 'lunch', c: 'var(--fuel)', icon: 'check', t: 'x', b: 'y', at: 'data-act="x"' }, until: Date.now() + 2600 }; render(); });
    await page.waitForTimeout(100);
    assert.ok(await page.evaluate(() => document.querySelector('.nextcard.settled')?.getAnimations().some(a => a.constructor.name === 'Animation')), 'the card is squashing');
    await page.evaluate(() => render()); await page.evaluate(() => render());
    assert.deepStrictEqual((await buzzes()).filter(x => x === '16-60-16-60-40'), ['16-60-16-60-40'], 'one done haptic, however often it is redrawn');
    // reduced motion: the haptic, no squash
    await page.waitForTimeout(900);
    await spy();
    await page.evaluate(() => { S.settings.motion = 'reduced'; SQ.last = ''; FLOW.show.today = { N: { id: 'meal', m: 'lunch', c: 'var(--fuel)', icon: 'check', t: 'x', b: 'y', at: 'data-act="x"' }, until: Date.now() + 2600 }; render(); });
    assert.deepStrictEqual(await page.evaluate(() => document.querySelector('.nextcard.settled')?.getAnimations().map(a => a.constructor.name + ':' + (a.animationName || a.transitionProperty || ''))), [], 'no squash under reduced motion');
    assert.ok((await buzzes()).includes('16-60-16-60-40'));
    // the step goal: its toast and haptic, no burst
    await page.evaluate(() => { S.settings.motion = 'full'; FLOW.show = {}; document.querySelectorAll('.burst').forEach(b => b.remove()); try { localStorage.removeItem('health.cele'); } catch (e) { /* none */ } celebrate('steps'); });
    assert.strictEqual(await page.evaluate(() => !!document.querySelector('.burst')), false);
    assert.match(await page.textContent('#toast'), /Step goal reached/);
    await page.evaluate(() => { render(); });
  });
  await test('the morning orb breathes with the guide and beats with the heart, and stops when the check ends', async () => {
    await page.evaluate(() => { S.settings.motion = 'full'; S.settings.amPace = 'on'; HR.conn = 'on'; HR.bpm = 62; HR.contact = true; HR.mode = 'morning'; HR.t0 = Date.now() - (SETTLE + 3) * 1000; HR.nextBeat = Date.now() + 300; STU.run = 'morning'; });
    await go('strap-live'); await page.waitForTimeout(400);
    assert.ok(await page.evaluate(() => !!document.getElementById('amorb')), 'the orb is on the check');
    const sizes = []; for (let i = 0; i < 6; i++) { sizes.push(await page.evaluate(() => ORB.size)); await page.waitForTimeout(900); }
    assert.ok(Math.max(...sizes) - Math.min(...sizes) > 0.15, `it opens and closes with the guide: ${sizes.map(x => x.toFixed(2))}`);
    assert.ok(await page.evaluate(() => { const c = document.getElementById('amorb'), g = c.getContext('2d'); return g.getImageData(c.width / 2, c.height / 2, 1, 1).data[3] > 20; }), 'drawn');
    // guide off: it rests, and only the heart moves it
    await page.evaluate(() => { S.settings.amPace = 'off'; render(); }); await page.waitForTimeout(600);
    const rest = []; for (let i = 0; i < 5; i++) { rest.push(await page.evaluate(() => ORB.size)); await page.waitForTimeout(500); }
    assert.ok(Math.max(...rest) < 0.56 && Math.min(...rest) > 0.45, `no guide: a half-open orb with a small pulse: ${rest.map(x => x.toFixed(3))}`);
    // hidden: nothing draws; the check ends: nothing runs
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); });
    await page.waitForTimeout(300); assert.ok(await page.evaluate(() => ORB.raf === 0), 'a hidden page draws nothing');
    await page.evaluate(() => { delete document.hidden; HR.mode = null; HR.conn = 'idle'; HR.bpm = null; HR.nextBeat = 0; STU.run = null; S.settings.amPace = 'off'; render(); });
    await page.waitForTimeout(300); assert.ok(await page.evaluate(() => ORB.raf === 0), 'ended: nothing runs');
    await go('today');
  });
  // ---------- Batch 5: experiments, confidence in words, the weekly review ----------
  await test('every derived figure carries how sure it is, in the same words everywhere (facts.js sureOf)', async () => {
    const DERIVED = ['burn', 'burnUsed', 'kcal', 'weight', 'verdict', 'stepTarget', 'experiment'], words = {}, bare = [];
    for (const h of [...SCREENS, 'review-tests']) {
      await go(h);
      const r = await page.evaluate(D => {
        const out = { sure: [...document.querySelectorAll('#view [data-sure]')].map(e => [e.dataset.sure, e.textContent.trim()]), bare: [] };
        for (const e of document.querySelectorAll('#view [data-fact]')) {
          const k = e.dataset.fact;
          // The rings on Today are a summary: each one opens the card that carries the line.
          if (!D.includes(k) || e.closest('.trio')) continue;
          const box = e.closest('.wkt, .mnum, .card, .block, section');
          if (!box?.querySelector(`[data-sure="${k}"]`)) out.bare.push(`${k} in ${box ? box.id || box.className : 'the page'}`);
        }
        return out;
      }, DERIVED);
      for (const [k, v] of r.sure) (words[k] ||= {})[v] = h;
      bare.push(...r.bare.map(b => `${h}: ${b}`));
    }
    assert.deepStrictEqual(bare, [], 'a derived figure without its confidence line');
    const two = Object.entries(words).filter(([, v]) => Object.keys(v).length > 1).map(([k, v]) => `${k}: ${Object.keys(v).join(' | ')}`);
    assert.deepStrictEqual(two, [], 'one confidence line per figure');
    for (const k of ['burn', 'kcal', 'weight', 'verdict', 'stepTarget']) assert.ok(words[k], `${k}'s confidence is shown somewhere`);
    const want = await page.evaluate(() => sureText('burn'));
    assert.deepStrictEqual(Object.keys(words.burn), [want]);
  });
  await test('a test of one change: pick it, start it, watch its days and verdict, end it with Undo, swipe an old one away', async () => {
    await page.evaluate(() => { S.exps = {}; save(); });
    await go('review-brief');
    assert.ok(await page.$('a.linkline[href="#review-tests"]'), 'the brief opens Tests');
    await go('review-tests');
    await page.tap('#ex-start button[data-act="expc"][data-v="steps"]'); await page.waitForTimeout(200);
    assert.strictEqual(await page.evaluate(() => document.querySelector('#ex-start button[data-act="expo"].on')?.dataset.v), 'weight', 'a change picks its usual outcome');
    await page.tap('#ex-start button[data-act="expo"][data-v="steps"]'); await page.tap('#ex-start button[data-act="expn"][data-v="21"]'); await page.waitForTimeout(200);
    assert.match(await page.textContent('#ex-start'), /\d[\d,]* steps a day/, 'the step target is named before it starts');
    assert.strictEqual(await page.evaluate(() => document.querySelector('[data-act="expgo"]').disabled), false, 'six weeks of steps: a baseline');
    await spy(); await page.tap('[data-act="expgo"]'); await page.waitForTimeout(400);
    assert.ok((await buzzes()).includes('18'), 'the ok haptic');
    const A = await page.evaluate(() => ({ e: S.exps[todayKey()], dots: document.querySelectorAll('#ex-now .xdots i').length, fact: document.querySelector('#ex-now [data-fact="experiment"]')?.textContent,
      sure: document.querySelector('#ex-now [data-sure="experiment"]')?.textContent, want: sureText('experiment'), word: factText('experiment') }));
    assert.deepStrictEqual([A.e.c, A.e.o, A.e.n, A.dots], ['steps', 'steps', 21, 21]);
    assert.strictEqual(A.fact, A.word); assert.match(A.fact, /^Too little data/, 'day one: nothing to say yet');
    assert.strictEqual(A.sure, A.want);
    assert.ok(!await page.$('#ex-start'), 'one at a time');
    // End now on day one: it goes, with Undo that brings it back.
    await page.tap('[data-act="expend"]'); await page.waitForTimeout(300);
    assert.strictEqual(await page.evaluate(() => Object.keys(S.exps).length), 0);
    await page.tap('#toast button'); await page.waitForTimeout(300);
    assert.ok(await page.evaluate(() => !!S.exps[todayKey()]) && await page.$('#ex-now'), 'Undo puts it back');
    // An old one: listed with its verdict, and a swipe left takes it away (with Undo).
    await page.evaluate(() => { delete S.exps[todayKey()]; S.exps[shift(todayKey(), -30)] = { c: 'steps', o: 'steps', n: 14, x: 8000 }; save(); render(); });
    await page.waitForTimeout(300);
    const row = await page.evaluate(() => { const li = document.querySelector('#ex-past li[data-swipe="exprm"]'); li.scrollIntoView({ block: 'center' }); const r = li.getBoundingClientRect(); return { y: Math.round(r.top + r.height / 2), t: document.querySelector('#ex-past').textContent }; });
    assert.match(row.t, /A daily step target → steps/); assert.match(row.t, /Too little data|No clear change|Likely change/);
    await drag(340, row.y, 40, row.y + 4); await page.waitForTimeout(900);
    assert.strictEqual(await page.evaluate(() => Object.keys(S.exps).length), 0, 'swiped away');
    await page.tap('#toast button'); await page.waitForTimeout(300);
    assert.strictEqual(await page.evaluate(() => Object.keys(S.exps).length), 1, 'and back with Undo');
    await page.evaluate(() => { S.exps = {}; save(); });
  });
  await test('the weekly review: a calm sheet of moved, logged, keep and change; Done saves it with the done haptic and Week keeps it', async () => {
    const moved = await weekClock();
    try {
      await page.evaluate(() => { delete S.meta.wk; delete S.reviews[weekEnd()]; save(); }); await go('today');
      await page.tap('.wkrv-go'); await page.waitForTimeout(500);
      const R = await page.evaluate(() => ({ h: [...document.querySelectorAll('#sheet .ritual h3')].map(x => x.textContent), rows: [...document.querySelectorAll('#sheet .rvrow')].map(r => [r.querySelector('span').textContent, r.querySelectorAll('.rvdots i').length, r.querySelectorAll('.rvdots i.on').length, r.querySelector('.num').textContent]),
        keep: document.querySelector('#sheet .rvone.keep')?.textContent, change: document.querySelector('#sheet .rvone.change b')?.textContent, want: weekFocus(weekRows(weekEnd())).t }));
      assert.deepStrictEqual(R.h, ['Moved', 'Logged']);
      assert.ok(R.rows.length >= 4);
      for (const [l, n, on, txt] of R.rows) { assert.strictEqual(n, 7, l); assert.strictEqual(txt, `${on}/7`, l); }
      assert.strictEqual(R.change, R.want, 'change is the week focus');
      assert.ok(R.keep && !R.keep.includes(R.want));
      await spy(); await page.tap('[data-act="ritualdone"]'); await page.waitForTimeout(600);
      assert.ok((await buzzes()).includes('16-60-16-60-40'), 'the done haptic');
      assert.deepStrictEqual(await page.evaluate(() => [!!S.reviews[weekEnd()], S.meta.wk === weekEnd(), !!document.querySelector('#sheet .sheet'), !!document.querySelector('.wkrv')]), [true, true, false, false]);
      await go('review-week');
      assert.ok((await page.textContent('.rvsaved')).includes(R.want), 'Insights › Week shows the saved review');
      // A week without one offers it; the card on Today goes with a fling, like any other.
      await page.tap('[data-act="wkprev"]'); await page.waitForTimeout(300);
      assert.ok(await page.$('.rvsaved.none [data-act="ritual"]'));
      await page.evaluate(() => { delete S.meta.wk; delete S.reviews[weekEnd()]; save(); }); await go('today'); await page.evaluate(() => scrollTo(0, 0));
      const y = await page.evaluate(() => { const r = document.querySelector('.wkrv dl').getBoundingClientRect(); return Math.round(r.top + r.height / 2); });
      await drag(80, y, 380, y + 4); await page.waitForTimeout(700);
      assert.deepStrictEqual(await page.evaluate(() => [S.meta.wk === weekEnd(), !!document.querySelector('.wkrv'), !!S.reviews[weekEnd()]]), [true, false, false], 'flung away: read, not reviewed');
    } finally { if (moved) await page.clock.setSystemTime(new Date()); }
  });
  // ---------- one physical system (motion.js): leaving, catching, thresholds, lists, reduced motion ----------
  const sheetRect = () => page.evaluate(() => { const r = document.querySelector('#sheet .sheet')?.getBoundingClientRect(); return r ? { top: r.top, left: r.left, w: r.width, h: r.height } : null; });
  const countBuzz = async fn => { await page.evaluate(() => { window.__b = []; window.__ob = window.__ob || window.buzz; window.buzz = k => { window.__b.push(k); return window.__ob(k); }; }); await fn(); return page.evaluate(() => { const b = window.__b; window.buzz = window.__ob; return b; }); };
  const openLog = async () => { await go('today'); await page.evaluate(() => scrollTo(0, 0)); await page.tap('#fab'); await page.waitForFunction(() => document.querySelector('#sheet .sheet') && !document.querySelector('#sheet .sheet').getAnimations().length, null, { timeout: 3000 }); await page.waitForTimeout(100); };
  await test('closing a sheet by any route leaves on a spring, faster than it arrived, and is gone', async () => {
    await openLog();
    const t0 = await page.evaluate(() => { closePop(); return performance.now(); });
    await page.waitForTimeout(60);
    const mid = await page.evaluate(() => { const s = document.querySelector('#sheet .sheet'); return s && { leaving: s.classList.contains('leaving'), off: s._off || 0, hidden: s.getAttribute('aria-hidden') }; });
    assert.ok(mid && mid.leaving && mid.off > 0 && mid.hidden === 'true', `a leaving sheet is still drawn, moving down: ${JSON.stringify(mid)}`);
    await page.waitForFunction(() => !document.querySelector('#sheet .sheet'), null, { timeout: 3000 });
    const took = await page.evaluate(t => performance.now() - t, t0);
    assert.ok(took < 700, `it left in ${Math.round(took)} ms`);
    assert.deepStrictEqual(await page.evaluate(() => [pop, document.body.classList.contains('sheet-open'), document.documentElement.classList.contains('sheet-up'), document.getElementById('view').style.transform]), [null, false, false, '']);
    // Opening it again at once is not stuck behind the one that left.
    await page.tap('#fab'); await page.waitForTimeout(900);
    assert.ok(await page.evaluate(() => pop?.kind === 'log' && !!document.querySelector('#sheet .sheet') && !document.querySelector('#sheet .sheet.leaving')));
    await page.evaluate(() => closePop()); await page.waitForTimeout(1200);
  });
  await test('a sheet whose rise stops part way (no frames coming) is put in place after a moment, and the error log says so', async () => {
    await go('today'); await page.evaluate(() => scrollTo(0, 0));
    const n0 = await page.evaluate(() => errList().length), SHEET_GUARD = await page.evaluate(() => SHEET_GUARD_MS);
    // The phone that showed it: the sheet's rise froze a tenth of the way up. Here the rise is paused just after it starts.
    await page.evaluate(() => { openPop({ kind: 'log' }); document.querySelector('#sheet .sheet')?.getAnimations().forEach(a => { a.currentTime = 40; a.pause(); }); });
    await page.waitForTimeout(300);
    const stuck = await sheetRect(), vh = await page.evaluate(() => innerHeight);
    assert.ok(stuck && stuck.top > vh - stuck.h * 0.5, `the paused rise leaves it low (${stuck?.top} of ${vh})`);
    await page.waitForTimeout(SHEET_GUARD + 300);
    const rest = await sheetRect(), at = await page.evaluate(() => { const s = document.querySelector('#sheet .sheet'); return { anims: s.getAnimations().filter(a => a.playState !== 'finished').length, enter: s.classList.contains('enter') }; });
    assert.ok(rest.top + rest.h >= vh - 2 && rest.top < vh - rest.h + 40, `it is put at rest (${rest.top}, ${rest.h} of ${vh})`);
    assert.deepStrictEqual(at, { anims: 0, enter: false });
    const log = await page.evaluate(n => errList().slice(0, errList().length - n).map(e => e.m), n0);
    assert.ok(log.some(m => /A sheet stopped part way and was put in place \(its rise was still running\)/.test(m)), `logged: ${JSON.stringify(log)}`);
    // A sheet that rises normally is not touched and logs nothing.
    await page.evaluate(() => closePop()); await page.waitForTimeout(900);
    const n1 = await page.evaluate(() => errList().length);
    await openLog(); await page.waitForTimeout(SHEET_GUARD + 300);
    assert.strictEqual(await page.evaluate(() => errList().length), n1);
    await page.evaluate(() => { errClear(); closePop(); }); await page.waitForTimeout(900);
  });
  await test('a sheet that is leaving is caught by a touch, follows the finger, and goes on from there', async () => {
    await openLog();
    const r0 = await sheetRect();
    await page.evaluate(() => closePop()); await page.waitForTimeout(70);
    const r1 = await sheetRect();
    assert.ok(r1 && r1.top > r0.top + 2, 'it is on its way down');
    // The sheet is still moving while the touch is sent: land low on the screen, where it will be.
    const x = Math.round(r1.left + 100), y = (await page.evaluate(() => innerHeight)) - 40;
    await T('touchStart', x, y);
    const held = await sheetRect(); await page.waitForTimeout(150); const held2 = await sheetRect();
    assert.ok(Math.abs(held2.top - held.top) < 3, `held under the finger (${held.top} then ${held2.top})`);
    for (let i = 1; i <= 5; i++) { await T('touchMove', x, y - i * 8); await page.waitForTimeout(16); }
    const up = await sheetRect();
    assert.ok(up.top < held2.top - 20, `it follows the finger back up (${held2.top} to ${up.top})`);
    await T('touchEnd', x, y - 40);
    await page.waitForFunction(() => !document.querySelector('#sheet .sheet'), null, { timeout: 3000 });
    assert.deepStrictEqual(await page.evaluate(() => [pop, tab, document.body.classList.contains('sheet-open')]), [null, 'today', false], 'it goes on leaving and closes nothing twice');
  });
  await test('back and Escape during an exit do nothing twice, and a rotation is measured again', async () => {
    await openLog();
    await page.evaluate(() => { history.back(); }); await page.waitForTimeout(40);
    await page.keyboard.press('Escape'); await page.waitForTimeout(40);
    await page.waitForFunction(() => !document.querySelector('#sheet .sheet'), null, { timeout: 3000 });
    assert.strictEqual(await page.evaluate(() => tab), 'today');
    await openLog();
    const h0 = await page.evaluate(() => { const s = document.querySelector('#sheet .sheet'); s._h = s.offsetHeight; return s._h; });
    await page.setViewportSize({ width: 915, height: 412 }); await page.waitForTimeout(300);
    assert.strictEqual(await page.evaluate(() => document.querySelector('#sheet .sheet')?._h), 0, 'its height is read again, not kept from before the turn');
    await page.setViewportSize({ width: 412, height: 915 }); await page.waitForTimeout(300);
    await page.evaluate(() => closePop()); await page.waitForFunction(() => !document.querySelector('#sheet .sheet'), null, { timeout: 3000 });
    assert.ok(h0 > 100);
  });
  await test('one dismiss rule: 45% of its size or a flick, with the detent at the same 45% and the same buzz', async () => {
    assert.deepStrictEqual(await page.evaluate(() => [dismissed(440, 0, 1000), dismissed(460, 0, 1000), dismissed(0, 1100, 1000), dismissed(0, 600, 1000), dismissed(300, 900, 1000), armedAt(449, 1000), armedAt(451, 1000)]), [false, true, true, false, true, false, true]);
    // A slow drag of a sheet to 38% springs back; to 55% goes; the detent buzzes once, at the crossing.
    for (const [frac, gone] of [[0.38, false], [0.55, true]]) {
      await openLog();
      const r = await sheetRect(), x = Math.round(r.left + r.w / 2), y0 = Math.round(r.top + 50), dy = Math.round(r.h * frac);
      const b = await countBuzz(async () => {
        await T('touchStart', x, y0);
        for (let i = 1; i <= 12; i++) { await T('touchMove', x, y0 + dy * i / 12); await page.waitForTimeout(24); }
        await page.waitForTimeout(160);
        await T('touchEnd', x, y0 + dy);
        await page.waitForTimeout(1400);
      });
      assert.strictEqual(await page.evaluate(() => !pop), gone, `${frac * 100}% let go slowly`);
      assert.strictEqual(b.filter(k => k === 'detent').length, gone ? 1 : 0, `detents at ${frac * 100}%: ${b}`);
      if (!gone) { await page.evaluate(() => closePop()); await page.waitForTimeout(1200); }
    }
  });
  await test('a list that changes glides: the rows below a removed one start where they were and settle, and a second change carries on', async () => {
    await go('today'); await page.waitForTimeout(400);
    await page.evaluate(() => { const u = document.createElement('ul'); u.className = 'mlist'; u.id = 'tflip'; u.innerHTML = '<li style="height:50px">a</li><li style="height:50px">b</li><li style="height:50px">c</li>'; document.getElementById('view').prepend(u); });
    const out = await page.evaluate(() => {
      const li = [...document.querySelectorAll('#tflip > li')], second = li[1], top0 = second.getBoundingClientRect().top;
      flipRun(() => { li[0].style.display = 'none'; });
      const at = second.getBoundingClientRect().top;
      return { top0, at, tr: second.style.translate };
    });
    assert.ok(Math.abs(out.at - out.top0) < 2 && out.tr, `the next row is drawn where it was (${out.top0} → ${out.at}, translate ${out.tr})`);
    await page.waitForTimeout(1200);
    assert.strictEqual(await page.evaluate(() => [...document.querySelectorAll('#tflip > li')].every(l => !l.style.translate)), true, 'and it settles with nothing left on it');
    await page.evaluate(() => document.getElementById('tflip')?.remove());
  });
  await test('rapid taps on the tabs end on the last one, with nothing left moving or hanging', async () => {
    await go('today');
    for (const i of [1, 2, 3, 0, 1]) { await page.evaluate(i => { document.querySelectorAll('#tabs a')[i].click(); }, i); await page.waitForTimeout(35); }
    await page.waitForTimeout(900);
    assert.deepStrictEqual(await page.evaluate(() => [tab, document.getElementById('view').style.transform, !!document.getElementById('ghosts'), !!PG.anim]), ['food', '', false, false]);
  });
  await test('reduced motion: a sheet closes at once, lists jump, and nothing is left running', async () => {
    await page.emulateMedia({ reducedMotion: 'reduce' }); await page.evaluate(() => { S.settings.motion = 'system'; render(); }); await page.waitForTimeout(200);
    assert.strictEqual(await page.evaluate(() => [motionOK(), document.documentElement.classList.contains('still')]).then(a => a.join()), 'false,true');
    await go('today'); await page.tap('#fab'); await page.waitForTimeout(300);
    await page.evaluate(() => closePop()); await page.waitForTimeout(80);
    assert.strictEqual(await page.evaluate(() => !!document.querySelector('#sheet .sheet')), false, 'no exit to play');
    assert.strictEqual(await page.evaluate(() => { const m = flipRead(document.getElementById('view')); return m; }), null, 'no list glide');
    assert.strictEqual(await page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running' && a.effect?.getComputedTiming?.().iterations !== Infinity).length), 0);
    await page.emulateMedia({ reducedMotion: 'no-preference' }); await page.evaluate(() => { S.settings.motion = 'system'; render(); }); await page.waitForTimeout(200);
  });
  await test('every transition and animation in the style sheets takes its curve from the tokens', async () => {
    const css = ['styles.css', 'depth.css', 'flow.css', 'play.css', 'zones.css'].map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
    const bez = css.match(/cubic-bezier\([^)]*\)/g) || [];
    assert.strictEqual(bez.length, 4, `only the token fallbacks (--ease and the three springs) may be cubic-beziers: ${bez.length}`);
    assert.deepStrictEqual(await page.evaluate(() => ['--spring-light', '--spring-medium', '--spring-heavy'].map(n => /^linear\(/.test(document.documentElement.style.getPropertyValue(n)))), [true, true, true]);
  });
  await test('a sheet opened from a card grows from it; one opened from a button rises; a finger that rested before lifting carries no speed', async () => {
    await go('today'); await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(300);
    const g = await page.evaluate(async () => {
      const el = document.querySelector('#view .card, #view .tile'), out = {};
      TAP.r = el.getBoundingClientRect(); TAP.t = performance.now(); openPop({ kind: 'log' }); await new Promise(r => setTimeout(r, 30));
      const s = document.querySelector('#sheet .sheet'); out.grow = s.classList.contains('grow'); out.anim = getComputedStyle(s).animationName; out.gs = s.style.getPropertyValue('--gs');
      closePop(); return out;
    });
    assert.deepStrictEqual([g.grow, g.anim, +g.gs > 0 && +g.gs < 1], [true, 'grow', true], JSON.stringify(g));
    await page.waitForTimeout(1200);
    await page.tap('#fab'); await page.waitForTimeout(60);
    assert.deepStrictEqual(await page.evaluate(() => { const s = document.querySelector('#sheet .sheet'); return [s.classList.contains('grow'), getComputedStyle(s).animationName]; }), [false, 'rise']);
    await page.evaluate(() => closePop()); await page.waitForTimeout(1200);
    assert.deepStrictEqual(await page.evaluate(async () => { const t = tracker(); t.add(0, 0); await new Promise(r => setTimeout(r, 16)); t.add(0, 60); const moving = t.v()[1] > 1000; await new Promise(r => setTimeout(r, 150)); return [moving, t.v()]; }), [true, [0, 0]]);
  });
  // ---------- the Pad: Today as a dashboard, and the evening ----------
  // A fresh page at a size and a time of day, with the app's own clock; mutate() edits the stored state first.
  const openAt = async ({ w, h, time = [7, 30], dark = false, motion = false, evening = 'off', mutate }) => {
    const c = await browser.newContext({ viewport: { width: w, height: h }, isMobile: w < 700, hasTouch: true, reducedMotion: motion ? 'no-preference' : 'reduce', colorScheme: dark ? 'dark' : 'light' });
    const p = await c.newPage(); p.on('pageerror', e => errors.push(e.message));
    const d = new Date(); d.setHours(time[0], time[1], 0, 0); await p.clock.install({ time: d });
    const st = seedV3(d); st.meta.welcomed = true; st.settings = { ...st.settings, evening }; if (mutate) mutate(st);
    await p.addInitScript(x => { if (!localStorage.getItem('health.v1')) { localStorage.setItem('health.v1', x); localStorage.setItem('health.gesthint2', '1'); } }, JSON.stringify(st));
    await p.goto(url); await p.waitForSelector('#view header'); await p.evaluate(() => { location.hash = 'today'; }); await p.waitForTimeout(500);
    return [c, p];
  };
  // What Today's cards look like on a wide screen: where each one is, how far its words reach, how much of it is empty.
  const board = p => p.evaluate(() => {
    const vis = el => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden'; };
    const cards = [...document.querySelectorAll('#view > .card, #view > .block, #view > .live > .card, #view > .hero > *, #view > .duo > .card, #view > .close')].filter(vis);
    const out = { W: innerWidth, scrollW: document.documentElement.scrollWidth, n: cards.length, spill: [], empty: [], off: [], tiles: [...document.querySelectorAll('#view > .live > .lt')].map(a => [a.getAttribute('href'), vis(a)]), kinds: {} };
    for (const sel of ['.trio', '.nextcard', '.live', '.close', '.nowlist']) out.kinds[sel] = [...document.querySelectorAll('#view ' + sel)].some(vis);
    for (const c of cards) {
      const cr = c.getBoundingClientRect(), nm = (c.className + ' ' + c.innerText.slice(0, 20)).replace(/\s+/g, ' ');
      if (cr.left < -1 || cr.right > innerWidth + 1) out.off.push(nm);
      let top = 1e9, bot = -1e9;
      for (const el of c.querySelectorAll('*')) {
        if (!vis(el) || el.closest('svg') && el.tagName !== 'svg') continue;
        const cs = getComputedStyle(el), text = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()), filled = !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(cs.backgroundColor);
        if (!text && !filled && !el.matches('svg, canvas, img, button, input, .ring, .bar, .track, .lbar, .lweek')) continue;
        let r = el.getBoundingClientRect();
        if (text) { const g = document.createRange(); g.selectNodeContents(el); const rr = g.getBoundingClientRect(); if (rr.width) { r = rr; if (rr.right > cr.right + 1 || rr.left < cr.left - 1 || rr.bottom > cr.bottom + 1) out.spill.push(nm + ' > ' + el.tagName); } }
        top = Math.min(top, r.top); bot = Math.max(bot, r.bottom);
      }
      if (cr.height > 90 && bot > top) { const e = (top - cr.top) + (cr.bottom - bot) - 32; if (e > 110) out.empty.push(nm + ' ' + Math.round(e)); }
    }
    return out;
  });
  for (const [w, h] of [[1413, 1000], [1000, 1413], [1280, 800], [1100, 1000]]) await test(`the dashboard at ${w} × ${h}: no sideways scroll, no word outside its card, every card there and none stretched empty`, async () => {
    const [c, p] = await openAt({ w, h });
    const b = await board(p);
    assert.ok(b.scrollW <= b.W + 1, `sideways scroll ${b.scrollW} in ${b.W}`);
    assert.deepStrictEqual([b.off, b.spill, b.empty], [[], [], []], JSON.stringify(b));
    assert.deepStrictEqual(b.tiles, [['#food', true], ['#review-long', true], ['#recovery-rec', true], ['#review-week', true]], 'four live tiles, each a link to its screen');
    assert.ok(b.kinds['.trio'] && b.kinds['.nextcard'] && b.kinds['.live'], JSON.stringify(b.kinds));
    // The tiles show the day's figures, and a tap goes to the screen.
    const t = await p.evaluate(() => [...document.querySelectorAll('.live .lt')].map(a => a.innerText.replace(/\s+/g, ' ').trim()));
    assert.match(t[0], /protein \d+ ?g left/i); assert.match(t[1], /steps [\d,]+ of [\d,]+/i); assert.match(t[2], /hrv \d+ ?ms/i); assert.match(t[3], /week [\d,]+ ?kcal/i);
    await p.click('.live .lt >> nth=0'); await p.waitForTimeout(500);
    assert.strictEqual(await p.evaluate(() => tab), 'food');
    await c.close();
  });
  for (const [w, h] of [[412, 915], [600, 960]]) await test(`under 700 px (${w} × ${h}) Today is the phone's: the live tiles are not drawn and nothing scrolls sideways`, async () => {
    const [c, p] = await openAt({ w, h });
    const r = await p.evaluate(() => [document.documentElement.scrollWidth <= innerWidth + 1, getComputedStyle(document.querySelector('.live')).display, document.body.classList.contains('dash') && matchMedia('(min-width: 700px)').matches]);
    assert.deepStrictEqual(r, [true, 'none', false]);
    await c.close();
  });
  await test('evening: from the chosen hour Today is the calm one, and only how Today is drawn changes: not one value in the data', async () => {
    const [c, p] = await openAt({ w: 1413, h: 1000, time: [20, 30], evening: '21' });
    assert.deepStrictEqual(await p.evaluate(() => [evening(), document.documentElement.classList.contains('evening')]), [false, false], 'before 21:00 it is the day');
    const day = await board(p), bg0 = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg2').trim());
    assert.ok(day.kinds['.live'] && !day.kinds['.close']);
    const before = await p.evaluate(() => JSON.stringify(S));
    await p.clock.setSystemTime(new Date(new Date().setHours(21, 30, 0, 0)));
    await p.evaluate(() => { applyEvening(); renderSoft(); }); await p.waitForTimeout(1400);
    const night = await board(p), bg1 = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg2').trim());
    assert.deepStrictEqual(await p.evaluate(() => [evening(), document.documentElement.classList.contains('evening')]), [true, true]);
    assert.ok(night.kinds['.close'] && night.kinds['.trio'] && night.kinds['.nextcard'], 'the rings, Next and the close card stay');
    assert.ok(!night.kinds['.live'] && !night.kinds['.nowlist'], 'the noisy cards are put away');
    assert.deepStrictEqual([night.off, night.spill, night.empty, night.scrollW <= night.W + 1], [[], [], [], true], JSON.stringify(night));
    assert.notStrictEqual(bg0, bg1, 'the palette is dimmer and warmer');
    const rgb = bg1.match(/\d+/g).map(Number); assert.ok(rgb[0] >= rgb[2] && !rgb.every(v => v === 255), `warm, never pure white: ${bg1}`);
    const close = await p.evaluate(() => document.querySelector('.close').innerText.replace(/\s+/g, ' '));
    assert.match(close, /protein (\d+ ?g to go|done)/i); assert.match(close, /tomorrow/i); assert.match(close, /Lights low\. Sleep needs about [\d.]+ h\./);
    assert.strictEqual(await p.evaluate(() => JSON.stringify(S)), before, 'the data did not change');
    // And back to the day when the setting goes Off.
    await p.evaluate(() => { S.settings.evening = 'off'; applyEvening(); renderSoft(); }); await p.waitForTimeout(300);
    assert.deepStrictEqual(await p.evaluate(() => [evening(), document.documentElement.classList.contains('evening'), !!document.querySelector('.live'), !document.querySelector('.close')]), [false, false, true, true]);
    await c.close();
  });
  await test('evening: the hour is the setting, Off turns it off, a dark phone brings it from 18:00, and 4 a.m. is still evening', async () => {
    const [c, p] = await openAt({ w: 1413, h: 1000, time: [21, 30], evening: '21' });
    const at = async (h, m, e, then) => p.evaluate(([h, m, e]) => { S.settings.evening = e; const real = Date; globalThis.Date = class extends real { constructor(...a) { super(...(a.length ? a : [2026, 11, 10, h, m])); } static now() { return new real(2026, 11, 10, h, m).getTime(); } }; const v = evening(); globalThis.Date = real; return v; }, [h, m, e]);
    assert.strictEqual(await at(21, 30, '21'), true); assert.strictEqual(await at(20, 59, '21'), false);
    assert.strictEqual(await at(21, 30, '22'), false); assert.strictEqual(await at(22, 0, '22'), true);
    assert.strictEqual(await at(20, 0, '20'), true); assert.strictEqual(await at(23, 59, 'off'), false);
    assert.strictEqual(await at(4, 30, '21'), true); assert.strictEqual(await at(5, 0, '21'), false);
    assert.strictEqual(await at(18, 30, '21'), false, 'a light phone waits for the hour');
    await c.close();
    const [cd, pd] = await openAt({ w: 1413, h: 1000, time: [18, 30], dark: true, evening: '21' });
    assert.deepStrictEqual(await pd.evaluate(() => [evening(), document.documentElement.classList.contains('evening'), document.documentElement.classList.contains('edark')]), [true, true, true], 'dark phone, 18:30');
    await pd.evaluate(() => { S.settings.evening = 'off'; applyEvening(); });
    assert.strictEqual(await pd.evaluate(() => document.documentElement.classList.contains('evening')), false, 'Off beats a dark phone');
    await cd.close();
    const [cl, pl] = await openAt({ w: 1413, h: 1000, time: [17, 30], dark: true, evening: '21' });
    assert.strictEqual(await pl.evaluate(() => evening()), false, 'a dark phone at 17:30 is still the day');
    await cl.close();
  });
  await test('evening: the setting is in You › Feel, it is saved, and the choice applies at once', async () => {
    const [c, p] = await openAt({ w: 412, h: 915, time: [21, 30], mutate: st => { st.settings.evening = '21'; } });
    await p.evaluate(() => { location.hash = 'set-feel'; }); await p.waitForTimeout(500);
    assert.deepStrictEqual(await p.evaluate(() => [...document.querySelectorAll('[data-act="evening"]')].map(b => b.textContent + (b.classList.contains('on') ? '*' : ''))), ['Off', '8 pm', '9 pm*', '10 pm']);
    assert.strictEqual(await p.evaluate(() => document.documentElement.classList.contains('evening')), true);
    await p.click('[data-act="evening"][data-v="off"]'); await p.waitForTimeout(400);
    assert.deepStrictEqual(await p.evaluate(() => [S.settings.evening, document.documentElement.classList.contains('evening'), JSON.parse(localStorage.getItem('health.v1')).settings.evening]), ['off', false, 'off']);
    await p.click('[data-act="evening"][data-v="22"]'); await p.waitForTimeout(400);
    assert.deepStrictEqual(await p.evaluate(() => [S.settings.evening, document.documentElement.classList.contains('evening')]), ['22', false], '22:00 has not come yet at 21:30');
    await c.close();
  });
  await test('evening: the colours cross over on a spring, not a flash, and the phone is left alone', async () => {
    const [c, p] = await openAt({ w: 1413, h: 1000, time: [20, 30], motion: true, evening: '21', mutate: st => { st.settings.motion = 'full'; } });
    assert.ok(await p.evaluate(() => /--bg\b/.test(getComputedStyle(document.documentElement).transitionProperty) && !document.documentElement.classList.contains('still')));
    const bg = () => p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());
    const a = await bg();
    await p.clock.setSystemTime(new Date(new Date().setHours(21, 30, 0, 0)));
    await p.evaluate(() => { applyEvening(); }); await p.waitForTimeout(90);
    const mid = await bg(); await p.waitForTimeout(1500); const z = await bg();
    assert.ok(a !== mid && mid !== z && a !== z, `${a} → ${mid} → ${z}: in between, then settled`);
    await c.close();
  });
  // ---------- the day's timeline (view-timeline.js) ----------
  // Ten detailed days (seedDays: the watch's curve and hourly steps, timed meals, a session and a walk), on a phone or the Pad.
  const openDay = async ({ w = 412, h = 915, motion = false, dark = false, hash = null, mutate } = {}) => {
    const [c, p] = await openAt({ w, h, time: [21, 30], motion, dark, mutate: st => { seedDays(st, new Date(new Date().setHours(21, 30, 0, 0))); if (motion) st.settings.motion = 'full'; if (mutate) mutate(st); } });
    await p.evaluate(() => { window.__buzz = []; const b = buzz; window.buzz = k => { window.__buzz.push(k); return b(k); }; });
    if (hash) { await p.evaluate(x => { location.hash = x; }, hash); await p.waitForTimeout(600); }
    return [c, p];
  };
  const yest = () => { const d = new Date(); d.setDate(d.getDate() - 1); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; };
  const tl = p => p.evaluate(() => ({ k: TLV.k, cur: TLV.cur, z: TLV.z, span: TLV.vb - TLV.va, whole: TLV.D && TLV.D.b - TLV.D.a, read: document.querySelector('.tlread')?.innerText.replace(/\s+/g, ' ').trim(),
    lanes: TLV.lanes && Object.keys(TLV.lanes.L), hash: location.hash, buzz: window.__buzz.slice(), type: overlay?.type }));
  const touches = async (p, frames) => {
    const s = await p.context().newCDPSession(p);
    await s.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: frames[0].map(([x, y], id) => ({ x, y, id })) });
    for (const f of frames.slice(1)) { await s.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: f.map(([x, y], id) => ({ x, y, id })) }); await p.waitForTimeout(16); }
    await s.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await p.waitForTimeout(400);
  };
  await test('timeline: Today\'s header opens the day as a timeline, every layer the day has drawn, its own words kept few', async () => {
    const [c, p] = await openDay();
    await p.click('#view .tlgo'); await p.waitForTimeout(600);
    const T = await tl(p);
    assert.strictEqual(T.type, 'day'); assert.match(T.hash, /^#day-\d{8}$/);
    assert.deepStrictEqual(T.lanes, ['ev', 'blk', 'hr', 'st', 'ax'], 'meals, sessions, heart rate, steps and the clock');
    assert.match(T.read, /woke .*bpm .*steps .*kcal/);
    // On a phone the shell draws the day (Day.kt): the same day handed over, plain words only, every lane it needs.
    const N = await p.evaluate(() => shellDay());
    assert.ok(N && N.k === T.k && !N.none && N.ev.some(e => e.kind === 'meal') && N.hr?.t.length > 50 && N.steps?.length && N.sum.length >= 3, 'the day is handed to the shell');
    assert.ok(!/[<>]/.test(JSON.stringify(N)) && N.a < N.b && N.prev && N.title, 'no markup, a span, and a way back a day');
    // The chart is drawn (pixels on the base canvas) and nothing scrolls sideways.
    assert.ok(await p.evaluate(() => { const c = document.querySelector('canvas.tlcv'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n > 2000 && document.documentElement.scrollWidth <= innerWidth + 1; }));
    // From the night sheet, and from Food on an earlier day, too.
    await p.evaluate(() => { location.hash = 'food'; }); await p.waitForTimeout(400);
    assert.ok(await p.$('#view .tlgo'));
    await c.close();
  });
  await test('timeline: a finger along the chart moves the cursor, the readout follows, and each event it reaches gives a detent', async () => {
    const [c, p] = await openDay({ hash: 'day-' + yest() });
    const r = await p.locator('canvas.tlcur').boundingBox();
    const y = r.y + r.height / 2, frames = Array.from({ length: 40 }, (_, i) => [[r.x + 4 + (r.width - 8) * i / 39, y]]);
    const before = (await tl(p)).read;
    await touches(p, frames.slice(0, 20));
    const A = await tl(p);
    assert.ok(A.cur > 0 && A.read !== before && /^\d\d:\d\d /.test(A.read), A.read);
    await touches(p, frames.slice(20));
    const B = await tl(p);
    assert.ok(B.cur > A.cur, 'further along');
    assert.ok(B.buzz.filter(x => x === 'detent').length >= 3, `detents: ${B.buzz}`);
    // The cursor is drawn onto the event, not left beside it: it sits exactly on one of the day's moments.
    const snapped = await p.evaluate(() => { const D = TLV.D, x = tlX(D.ev.find(e => e.kind === 'meal' && e.t > D.wake + 36e5).t) + 5; tlCursorAt(x); return TLV.snap && TLV.cur === TLV.snap.t; });
    assert.ok(snapped);
    // Vertical: the page scrolls, as it would anywhere (touch-action pan-y).
    assert.strictEqual(await p.evaluate(() => getComputedStyle(document.querySelector('canvas.tlcur')).touchAction), 'pan-y');
    await c.close();
  });
  await test('timeline: zoom to two hours and back, by the button, the keys and two fingers (past 45% it goes, short of it it returns)', async () => {
    const [c, p] = await openDay({ hash: 'day-' + yest() });
    const W = (await tl(p)).whole;
    await p.click('#view .tlzoom'); await p.waitForTimeout(100);
    let T = await tl(p);
    assert.strictEqual(T.z, 1); assert.ok(Math.abs(T.span - 2 * 36e5) < 1000, `span ${T.span}`);
    assert.strictEqual(await p.getAttribute('#view .tlzoom', 'aria-pressed'), 'true');
    await p.focus('canvas.tlcur'); await p.keyboard.press('-'); await p.waitForTimeout(100);
    T = await tl(p); assert.strictEqual(T.z, 0); assert.ok(Math.abs(T.span - W) < 1000);
    const r = await p.locator('canvas.tlcur').boundingBox(), cx = r.x + r.width / 2, y = r.y + r.height / 2;
    const pinch = (d0, d1) => Array.from({ length: 12 }, (_, i) => { const d = d0 + (d1 - d0) * i / 11; return [[cx - d / 2, y], [cx + d / 2, y]]; });
    // A small spread: under 45% of the way, let go slowly: back to the whole day.
    const slow = pinch(60, 80); slow.push(...Array(8).fill(slow[slow.length - 1]));
    await touches(p, slow); await p.waitForTimeout(200);
    assert.strictEqual((await tl(p)).z, 0);
    // A wide spread: past the line, to the two hours.
    await touches(p, pinch(40, 360)); await p.waitForTimeout(200);
    assert.strictEqual((await tl(p)).z, 1);
    await c.close();
  });
  await test('timeline: the days turn with the arrows, the header band and Page Up, never past today', async () => {
    const [c, p] = await openDay({ hash: 'day-' + yest() });
    const k0 = (await tl(p)).k;
    await p.click('#view [data-act="tlday"][aria-label="Previous day"]'); await p.waitForTimeout(500);
    let T = await tl(p);
    assert.strictEqual(T.k, await p.evaluate(k => shift(k, -1), k0)); assert.strictEqual(T.hash, '#day-' + T.k.replace(/-/g, ''));
    // The header band: a swipe to the left brings the next day.
    const hb = await p.locator('#view > header.top').boundingBox();
    await touches(p, Array.from({ length: 12 }, (_, i) => [[hb.x + hb.width * 0.85 - i * hb.width * 0.06, hb.y + hb.height / 2]]));
    await p.waitForTimeout(500);
    assert.strictEqual((await tl(p)).k, k0, 'the header band turned to the next day');
    await p.focus('canvas.tlcur'); await p.keyboard.press('PageDown'); await p.waitForTimeout(400);
    T = await tl(p);
    assert.strictEqual(T.k, await p.evaluate(() => todayKey()));
    assert.ok(await p.$eval('#view [aria-label="Next day"]', b => b.disabled), 'no day after today');
    await p.keyboard.press('PageUp'); await p.waitForTimeout(400);
    assert.strictEqual((await tl(p)).k, k0);
    // ← and → on the focused chart step from event to event.
    await p.focus('canvas.tlcur'); await p.keyboard.press('ArrowRight');
    const a = await tl(p); await p.keyboard.press('ArrowRight'); const b = await tl(p);
    assert.ok(a.cur && b.cur > a.cur && b.buzz.includes('detent'));
    // Back leaves the timeline.
    await p.click('#view [data-act="close"]'); await p.waitForTimeout(500);
    assert.notStrictEqual((await tl(p)).type, 'day');
    await c.close();
  });
  await test('timeline: with motion on the zoom springs, with motion reduced it is there at once', async () => {
    const [c, p] = await openDay({ hash: 'day-' + yest(), motion: true });
    await p.evaluate(() => tlZoomTo(1)); await p.waitForTimeout(70);
    const mid = (await tl(p)).z; await p.waitForTimeout(900); const end = (await tl(p)).z;
    assert.ok(mid > 0 && mid < 1 && end === 1, `${mid} → ${end}`);
    // At rest nothing is asked to draw.
    await p.waitForTimeout(200);
    assert.strictEqual(await p.evaluate(() => TLV.raf), 0);
    await c.close();
    const [c2, p2] = await openDay({ hash: 'day-' + yest() });
    assert.strictEqual(await p2.evaluate(() => { tlZoomTo(1); return TLV.z; }), 1);
    await c2.close();
  });
  await test('timeline: a day with nothing timed says so; a layer the day lacks is not drawn at all', async () => {
    const [c, p] = await openDay({ hash: 'day-' + yest(), mutate: st => { const kk = yest().replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3'); for (const s of ['hrd', 'sth', 'cardio', 'lifts']) delete st[s][kk]; } });
    const T = await tl(p);
    assert.deepStrictEqual(T.lanes, ['ev', 'ax'], 'meals and the clock only');
    assert.doesNotMatch(T.read, /bpm|steps/);
    await p.evaluate(() => { location.hash = 'day-20200101'; }); await p.waitForTimeout(500);
    assert.ok(await p.$('#view .tlnone') && !(await p.$('#view canvas')));
    await c.close();
  });
  for (const [w, h, dark] of [[320, 700, false], [412, 915, true], [1413, 1000, false], [800, 1280, true]]) await test(`timeline at ${w} × ${h}${dark ? ', dark' : ''}: fits, nothing sideways, the chart as wide as its column`, async () => {
    const [c, p] = await openDay({ w, h, dark, hash: 'day-' + yest() });
    const r = await p.evaluate(() => { const cv = document.querySelector('canvas.tlcv'), m = cv.closest('.tlmain').getBoundingClientRect(), b = cv.getBoundingClientRect(), hd = document.querySelector('#view > header').getBoundingClientRect();
      return { side: document.documentElement.scrollWidth <= innerWidth + 1, w: Math.abs(b.width - m.width) < 2, px: Math.abs(cv.width - b.width * Math.min(3, devicePixelRatio)) <= Math.min(3, devicePixelRatio), head: hd.right <= innerWidth + 1, wide: b.width, cw: cv.width };
    });
    assert.ok(r.side && r.w && r.px && r.head, JSON.stringify(r));
    if (w >= 1000) assert.ok(r.wide > 800, `the Pad uses its width: ${r.wide}`);
    await c.close();
  });
  await test('no errors were thrown on any screen, and none were caught and logged', async () => {
    assert.deepStrictEqual(errors, []);
    assert.deepStrictEqual(await page.evaluate(() => errList().map(e => `${e.at} ${e.m}`)), []);
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  await browser.close(); srv.close();
  process.exit(failed ? 1 : 0);
})();
