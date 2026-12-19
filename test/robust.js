// Robustness: node test/robust.js. The app must not believe impossible data, and must not claim what it has no data for.
//
// Part 1, without a browser: every day of the extreme, sparse and fresh scenarios (test/contradict.js), at three times of
// day. The burn is either absent or physiological, the weight trend and the energy model's weight stay inside the
// weigh-ins they came from, the rate of change is one a body can manage, the HRV range is built from plausible
// mornings, every value that sane.js holds is listed for Data checks, and a fresh install makes no claim from data.
//
// Part 2, in a browser (skipped without Playwright, failed without it on CI): the screens themselves for the seeded,
// extreme, sparse and fresh states at 07:30. No negative burn, no NaN, nothing beyond what a body can do outside Data
// checks, the held values listed there with their two answers, and on a fresh install no "From your data" and no
// "Train as planned".
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), vm = require('vm');
const { page, make } = require('./contradict.js');
const root = path.join(__dirname, '..');
const bad = [];
const fail = (where, what) => bad.push(`${where}: ${what}`);

// ---------- part 1: the figures ----------
const FIG = `(() => {
  const M = energyModel(), ser = series(), V = hrvState(), w = Object.values(S.weights), H = heldList(), R = readiness();
  return { E: M.E, bmr: M.bmr, W: M.W, rate: M.rate, conf: M.conf, unclean: !!M.unclean, t: ser.length ? ser[ser.length - 1].t : null,
    lo: w.length ? Math.min(...w) : null, hi: w.length ? Math.max(...w) : null, vlo: V.lo ?? null, vhi: V.hi ?? null,
    held: H.length, heldW: Object.keys(S.held.weights).length, heldH: Object.keys(S.held.hrv).length, heldF: Object.keys(S.held.food).length,
    days: dataDays(), head: headline().map(h => h.t), lever: bestLever()?.t ?? null, level: R.level, ease: EASE[R.level][0],
    burnWords: burnWords(M), yday: totals(shift(todayKey(), -1)).k, steps: Object.values(S.steps), sleep: Object.values(S.sleep), rhr: Object.values(S.rhr),
    hrv: Object.values(S.hrv).map(x => x.rmssd), kcalDays: Object.keys(S.food).filter(isComplete).map(k => totals(k).k) };
})()`;
function figures(name, j, now) {
  const c = page(now);
  c.raw = make(name, now, j);
  vm.runInContext('var S = sanitize(raw); var day = todayKey(); var trainDay = null; memo.clear();', c);
  return vm.runInContext(FIG, c);
}
let n = 0;
for (const name of ['extreme', 'sparse', 'fresh', 'normal'])
  for (let j = 0; j < 10; j++)
    for (const [h, mi] of [[7, 30], [13, 0], [20, 30]]) {
      const now = new Date(); now.setDate(now.getDate() - j * 3); now.setHours(h, mi, 0, 0);
      const at = `${name} day ${j} ${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
      let F;
      try { F = figures(name, j, now); } catch (e) { fail(at, `threw ${e.stack.split('\n').slice(0, 2).join(' ')}`); continue; }
      n++;
      if (F.E != null && !(F.E >= F.bmr * 0.8 && F.E <= 6000)) fail(at, `burn ${Math.round(F.E)} kcal outside 0.8 × BMR (${Math.round(F.bmr)}) to 6,000`);
      if (F.unclean && !/clean data/.test(F.burnWords)) fail(at, `a burn that does not add up is not said so: "${F.burnWords}"`);
      if (F.t != null && !(F.t >= F.lo - 1e-9 && F.t <= F.hi + 1e-9)) fail(at, `trend ${F.t} outside the weigh-ins ${F.lo}–${F.hi}`);
      if (F.E != null && F.W != null && !(F.W >= F.lo - 2 && F.W <= F.hi + 2)) fail(at, `modelled weight ${F.W} outside the weigh-ins ${F.lo}–${F.hi}`);
      if (F.rate != null && Math.abs(F.rate) > 2.5) fail(at, `weight changing ${F.rate} kg a week`);
      if (F.vlo != null && (F.vlo < 6 || F.vhi > 200)) fail(at, `HRV range ${F.vlo}–${F.vhi} ms`);
      if (F.hi != null && (F.lo < 30 || F.hi > 300)) fail(at, `a weigh-in of ${F.lo}–${F.hi} kg is used`);
      for (const [s, lo, hi] of [['steps', 1, 60000], ['sleep', 1.5, 14], ['rhr', 33, 110], ['hrv', 6, 200]]) { const v = F[s].filter(x => x < lo || x > hi); if (v.length) fail(at, `${s} ${v.slice(0, 3).join(', ')} used`); }
      if (F.kcalDays.some(k => k > 10000) || F.yday > 10000) fail(at, `a day of ${Math.round(Math.max(F.yday, ...F.kcalDays))} kcal counts`);
      if (name === 'extreme') {
        if (F.heldW < 5) fail(at, `only ${F.heldW} wild weigh-ins held`);
        if (!F.heldH) fail(at, 'no wild morning check held');
        if (!F.heldF) fail(at, 'the 47,000 kcal entries were not held');
        if (F.held < F.heldW + F.heldH) fail(at, 'not every held value is listed for Data checks');
      }
      if (name === 'normal' && F.held) fail(at, `${F.held} ordinary values held back`);
      if (name === 'fresh' && F.days < 7) {
        if (F.head.length) fail(at, `claims from no data: ${F.head.join(' | ')}`);
        if (F.lever) fail(at, `a lever from no data: ${F.lever}`);
        if (/train as planned/i.test(F.ease)) fail(at, `"${F.ease}" before recovery has data`);
      }
    }
console.log(`${n} days read for figures`);

// ---------- part 2: the screens ----------
let pw; try { pw = require('playwright'); } catch (e) { try { pw = require('playwright-core'); } catch (e2) { pw = null; } }
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', woff2: 'font/woff2', webmanifest: 'application/manifest+json' };
const SCREENS = ['today', 'food', 'review-energy', 'review-brief', 'review-body', 'review-long', 'recovery-rec', 'recovery-sleep', 'set-checks'];
// A figure no body or day produces. Data checks lists exactly these, so it is read separately.
const ABSURD = [[/(−|-)\s?[\d,]+\s*kcal a day/, 'a negative daily figure'], [/burn[^.\n]{0,24}(−|-)\d/i, 'a negative burn'], [/NaN|Infinity|undefined/, 'a broken number'],
  [/\b(\d{1,3}(?:,\d{3})+|\d{5,})\s*kcal/, 'kcal', v => v > 15000], [/\b(\d{3,}(?:\.\d+)?)\s*kg\b/, 'kg', v => v > 300],
  [/\b(\d{1,3}(?:,\d{3})+|\d{5,})\s*steps/, 'steps', v => v > 60000], [/([+−-]\s?\d+(?:\.\d+)?)\s*kg a week/, 'kg a week', v => Math.abs(v) > 2.5], [/\d,\d\d,\d{3}/, 'lakh grouping']];
async function screens() {
  if (!pw) { console.log('Playwright is not installed: screen part skipped.'); if (process.env.CI) fail('screens', 'Playwright missing on CI'); return; }
  const srv = http.createServer((q, r) => {
    const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': TYPES[f.split('.').pop()] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
  }).listen(0);
  const browser = await pw.chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME, args: ['--no-sandbox'] } : {});
  for (const name of ['normal', 'extreme', 'sparse', 'fresh']) {
    const now = new Date(2026, 11, 8, 7, 30);
    const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    const p = await ctx.newPage(), errs = [];
    p.on('pageerror', e => errs.push(e.message));
    await p.clock.install({ time: now });
    await p.addInitScript(s => { if (!localStorage.getItem('health.v1')) { const S = JSON.parse(s); S.meta = S.meta || {}; S.meta.welcomed = true; localStorage.setItem('health.v1', JSON.stringify(S)); } }, JSON.stringify(make(name, now, 0)));
    await p.goto(`http://localhost:${srv.address().port}/index.html`); await p.waitForSelector('#view header');
    for (const hash of SCREENS) {
      await p.evaluate(x => { location.hash = x; }, hash); await p.waitForTimeout(300);
      const text = await p.evaluate(() => document.querySelector('#view').innerText), at = `${name} › ${hash}`;
      if (/This screen failed/.test(text)) fail(at, 'the screen failed');
      if (hash !== 'set-checks') for (const [re, what, test] of ABSURD) {
        for (const m of text.matchAll(new RegExp(re.source, re.flags + 'g'))) {
          const v = m[1] != null ? +m[1].replace(/[,\s]/g, '').replace('−', '-') : null;
          if (!test || test(v)) { fail(at, `${what}: "${text.slice(Math.max(0, m.index - 40), m.index + m[0].length + 10).replace(/\s+/g, ' ')}"`); break; }
        }
      }
      if (name === 'extreme' && hash === 'today') {
        const tr = /trend ([\d.]+) kg/.exec(text); if (tr && (+tr[1] < 85 || +tr[1] > 100)) fail(at, `trend ${tr[1]} kg, outside the real weigh-ins`);
        if (/You burn/.test(text)) fail(at, 'a burn from data that does not add up');
      }
      if (name === 'extreme' && hash === 'set-checks') {
        const all = await p.evaluate(() => document.querySelector('#view').textContent);   // the closed "All N" list too
        for (const v of ['248.6 kg', '38.2 kg', '212 ms', 'Held back']) if (!all.includes(v)) fail(at, `"${v}" is not listed`);
        if (!(await p.$('[data-act="helduse"]')) || !(await p.$('[data-act="helddrop"]'))) fail(at, 'no way to answer a held value');
      }
      if (name === 'normal' && hash === 'set-checks' && /Held back/.test(text)) fail(at, 'ordinary values held back');
      if (name === 'fresh' && hash === 'today') {
        for (const w of ['From your data', 'Train as planned', 'Start strength training']) if (text.includes(w)) fail(at, `"${w}" on a fresh install`);
        if (!/Getting started/i.test(text)) fail(at, 'no getting-started card');
      }
    }
    // "It's right" puts a held weigh-in back, and it stays back.
    if (name === 'extreme') {
      await p.evaluate(() => { location.hash = 'set-checks'; }); await p.waitForTimeout(300);
      const k = await p.evaluate(() => { const b = document.querySelector('[data-act="helduse"][data-s="weights"]'); const k = b.dataset.k; b.click(); return k; });
      await p.waitForTimeout(300);
      const st = await p.evaluate(k => ({ w: S.weights[k], held: S.held.weights[k], ok: S.ok.weights[k] }), k);
      if (st.w == null || st.held != null || st.ok !== st.w) fail('extreme › set-checks', `"It's right" did not put ${k} back: ${JSON.stringify(st)}`);
    }
    for (const e of errs) fail(name, `page error: ${e}`);
    await ctx.close();
  }
  await browser.close(); srv.close();
}

// ---------- part 3: every screen, as the Android app draws it ----------
// The app on the phone draws its screens itself (Compose) from what the page hands over (native.js shellPush). A
// screen whose reader throws is caught, written to the error log, and quietly left to the page underneath: that is
// how an update can put a web page back, or show "This part could not be shown", without any other test noticing.
// So: as the phone app, in every state above, plus data saved by an older version (fields missing) and a tablet (whose
// page the app keeps to a 640-wide column, MainActivity),
// open every screen reachable by a link from the tabs (each tab's parts, every page, every evidence sheet) and
// require that nothing went to the error log, nothing says it could not be shown, and the app drew it, not the page.
const SWEEP_START = ['today', 'food', 'recovery-rec', 'recovery-sleep', 'recovery-cardio', 'review-brief', 'review-body', 'review-long', 'review-links', 'me',
  'add-breakfast', 'lab-rf', 'lab-ortho', 'lab-spot', 'lab-breathe', 'strap', 'scan',
  ...['app', 'checks', 'data', 'evid', 'goal', 'profile', 'records', 'sources', 'train', 'update'].map(k => `set-${k}`)];
// Data an older version saved: settings, held values and the bookkeeping of later versions not there yet, and each
// morning's reading with only its number.
function ragged(st) {
  const S = JSON.parse(JSON.stringify(st));
  for (const k of ['settings', 'held', 'ok', 'hrd', 'lab', 'pet', 'og']) delete S[k];
  S.meta = { welcomed: true };
  for (const k in S.hrv || {}) S.hrv[k] = { rmssd: S.hrv[k]?.rmssd };
  return S;
}
// In the page: is what is open drawn by the app's shell? '' if so, else why not.
const DRAWN = `(() => {
  const m = window.__sh[window.__sh.length - 1];
  if (!m) return 'nothing handed over';
  if (QUICK.on) return 'the quick log left to the page';
  if (pop && !m.sheet) return 'its sheet (' + (pop.kind || '?') + ') left to the page' + (PGS.miss ? ' (the reader stopped at ' + PGS.miss + ')' : '');
  if (overlay) {
    // Evidence opened from a page: the page under it and the sheet over it are both the shell's.
    const o = overlay.type === 'why' && overlay.under ? overlay.under : overlay;
    const f = o.type === 'add' ? m.add : o.type === 'day' ? m.day : o.type === 'watch' ? m.watch : PG_PAGES.includes(o.type) ? m.page : o.type === 'why' ? (!m.cover && m.sheet) : 'other';
    if (f === 'other') return 'a page the shell has no screen for (' + o.type + ')';
    if (!f) return 'left to the page' + (PGS.miss ? ' (the reader stopped at ' + PGS.miss + ')' : '');
    return o !== overlay && !m.sheet ? 'evidence sheet over the page left to the page' : '';
  }
  if (WIDE.matches && tab === 'food') return '';
  const f = { today: m.today, food: m.food, recovery: m.heart, review: m.insights, me: m.you }[tab];
  return f && !m.cover ? '' : 'left to the page';
})()`;
// The states whose every button is tapped too: a full year of data, and a fresh install (whose buttons differ).
const TAP_RUNS = ['normal', 'fresh'];
// Buttons that throw data away or hand it to the phone's file picker: nothing to draw, and the rest of the sweep needs the data.
const SKIP_TAP = /^(del|delete|remove|reset|wipe|clear|erase|forget|undo|drop)/i;
async function sweep() {
  if (!pw) return;
  const srv = http.createServer((q, r) => {
    const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': TYPES[f.split('.').pop()] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
  }).listen(0);
  const browser = await pw.chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME, args: ['--no-sandbox'] } : {});
  const now = new Date(2026, 11, 8, 7, 30);
  const runs = [['normal', make('normal', now, 0), 412, 915], ['extreme', make('extreme', now, 0), 412, 915], ['sparse', make('sparse', now, 0), 412, 915],
    ['fresh', make('fresh', now, 0), 412, 915], ['older version', ragged(make('normal', now, 0)), 412, 915], ['tablet', make('normal', now, 0), 640, 1000]];
  let seen = 0, taps = 0;
  // The same failure in several states is one line, with the states it happened in.
  const found = new Map(), note = (name, where, what) => { const k = `${where}: ${what}`; found.set(k, [...(found.get(k) || []), name]); };
  for (const [name, st, w, h] of runs) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    const p = await ctx.newPage(), errs = [];
    p.on('pageerror', e => errs.push(e.message));
    await p.clock.install({ time: now });
    await p.addInitScript(s => {
      if (!localStorage.getItem('health.v1')) { const S = JSON.parse(s); S.meta = S.meta || {}; S.meta.welcomed = true; localStorage.setItem('health.v1', JSON.stringify(S)); localStorage.setItem('health.gesthint2', '1'); }
      window.__sh = []; window.__errs = [];
      window.HealthNative = { info: () => '{"version":"t"}', haptic: () => true, shell: m => window.__sh.push(JSON.parse(m)) };
    }, JSON.stringify(st));
    await p.goto(`http://localhost:${srv.address().port}/index.html#today`); await p.waitForSelector('#view header');
    // Every error from here on, as it is written to the log.
    const atLoad = await p.evaluate(() => { const L = logError; logError = function (e, o) { window.__errs.push(`${String(e?.message ?? e).slice(0, 160)}${typeof o === 'string' ? ' @' + o : o?.at ? ' @' + o.at : ''}`); return L.apply(this, arguments); }; return errList().map(e => `${e.m} @${e.at}`); });
    for (const e of atLoad) note(name, 'opening', `error log: ${e}`);
    const queue = [...SWEEP_START], done = new Set(), per = {}, tapped = new Set();
    p.on('dialog', d => d.dismiss().catch(() => {}));
    while (queue.length && done.size < 110) {
      const hash = queue.shift();
      if (done.has(hash)) continue;
      // A few of each kind of page with a key of its own (a day, a recording, a person) are enough.
      const kind = /^(day|rec|person|beats)-/.test(hash) ? hash.split('-')[0] : hash;
      if ((per[kind] = (per[kind] || 0) + 1) > 2) continue;
      done.add(hash);
      await p.evaluate(x => { window.__errs.length = 0; if (pop) closePop(); location.hash = x; }, hash);
      await p.waitForTimeout(450);
      const r = await p.evaluate(D => ({
        errs: window.__errs.slice(),
        text: (document.querySelector('#view')?.innerText || '') + '\n' + (document.querySelector('#sheet')?.innerText || ''),
        drawn: eval(D),
        links: [...document.querySelectorAll('#view a[href^="#"], #sheet a[href^="#"], #view [data-why], #sheet [data-why]')].map(a => a.dataset.why ? (EVID[a.dataset.why] ? `why-${a.dataset.why}` : '') : a.getAttribute('href').slice(1)).filter(Boolean),
      }), DRAWN);
      for (const e of r.errs) note(name, hash, `error log: ${e}`);
      if (/could not be shown|This screen failed/.test(r.text)) note(name, hash, `"${(/[^\n]*(could not be shown|This screen failed)[^\n]*/.exec(r.text) || [''])[0].slice(0, 160)}"`);
      if (r.drawn) note(name, hash, r.drawn);
      for (const l of r.links) if (/^[a-z]+(-[A-Za-z0-9_]+)?$/.test(l) && !done.has(l) && !/^(add-(?!breakfast)|strap-live|lab-live|scan-)/.test(l)) queue.push(l);
      seen++;
      // Then every button on it, once per kind of screen: whatever a tap opens (a sheet, a form, another page) must be
      // the app's too, and Back from a sheet over a page closes the sheet alone.
      if (!TAP_RUNS.includes(name)) continue;
      const acts = await p.evaluate(() => [...document.querySelectorAll('#view [data-act], #sheet [data-act]')].map(b => [b.dataset.act, b.dataset.v || b.dataset.k || b.dataset.id || '']));
      for (const [a, v] of acts) {
        const tk = `${kind.split('-')[0]}|${a}`;
        if (tapped.has(tk) || SKIP_TAP.test(a)) continue;
        tapped.add(tk);
        await p.evaluate(x => { if (QUICK.on) quickClose(); if (pop) closePop(); location.hash = '#x'; location.hash = x; }, hash);
        await p.waitForTimeout(300);
        const t = await p.evaluate(([a, v, D]) => {
          window.__errs.length = 0;
          const el = [...document.querySelectorAll('#view [data-act], #sheet [data-act]')].find(x => x.dataset.act === a && (x.dataset.v || x.dataset.k || x.dataset.id || '') === v);
          if (!el) return null;
          const under = overlay ? `${overlay.type}-${overlay.key || ''}` : '';
          el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
          return { under, page: PG_PAGES.includes(overlay?.type) };
        }, [a, v, DRAWN]);
        if (!t) continue;
        await p.waitForTimeout(350);
        const at = `${hash} › tap ${a}`;
        const q = await p.evaluate(D => ({ errs: window.__errs.slice(), drawn: eval(D), pop: !!pop, over: overlay ? `${overlay.type}-${overlay.key || ''}` : '' }), DRAWN);
        for (const e of q.errs) note(name, at, `error log: ${e}`);
        if (q.drawn) note(name, at, q.drawn);
        if (q.pop && t.page && q.over === t.under) {
          await p.evaluate(() => history.back()); await p.waitForTimeout(350);
          const b = await p.evaluate(() => [!!pop, overlay ? `${overlay.type}-${overlay.key || ''}` : '']);
          if (b[0] || b[1] !== t.under) note(name, at, `Back left ${b[0] ? 'the sheet up' : 'the page too'}`);
        }
        taps++;
      }
    }
    for (const e of errs) note(name, 'any screen', `page error: ${e}`);
    await ctx.close();
  }
  await browser.close(); srv.close();
  for (const [k, names] of found) fail(k, `in ${names.length === runs.length ? 'every state' : names.join(', ')}`);
  console.log(`${seen} screens opened as the phone app across ${runs.length} states, and ${taps} buttons tapped on them`);
}

screens().then(sweep).then(() => {
  for (const b of bad.slice(0, 150)) console.log('  FAIL', b);
  if (bad.length > 150) console.log(`  … and ${bad.length - 150} more`);
  console.log(bad.length ? `\n${bad.length} problem(s)` : '\nok    nothing impossible believed, nothing claimed without data');
  process.exit(bad.length ? 1 : 0);
}).catch(e => { console.error(e); process.exit(1); });
