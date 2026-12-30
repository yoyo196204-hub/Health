'use strict';
// The usage log: how the app is used and how it works underneath, kept only on this phone and never sent anywhere.
// For each touch: the gesture (tap, hold, swipe, drag, key), what it was on, whether anything happened, which figures
// were worked out again because of it and how long each took, and which of the figures you see changed as a result
// (the ripple). Also each screen opened, each Health Connect read and what it brought, how many taps and seconds the
// everyday jobs take, and warnings when something stops keeping up: the watch app gone quiet, the background read not
// running, newer data in Health Connect than in the app, a figure that fails or is slow to work out.
// Each touch also keeps how long the screen took to answer it (touch to the next frame drawn), the frames dropped
// while it answered and the longest one, where the redraw's time went (each step of drawing, timed), and the scripts
// behind a long frame where the phone says. Each sheet and page keeps how long it took to show, whether it showed at
// all (and was not left hidden under the phone's own Today), how it was closed, and whether it really went.
// Events go to IndexedDB, one record per day, kept 30 days; the per-figure totals go to localStorage. Neither is part
// of your data or its backups. Me › Usage shows it, with Copy for Claude (a summary), Export file and Copy log (the raw
// events); the summary is also written each day as a file (below, 'the log as a file').

const TR = {
  on: typeof indexedDB !== 'undefined' && typeof document !== 'undefined',
  DAYS: 30, AGG: 'health.trace.agg', ev: [], agg: null, db: null, cur: null, job: null, fig: null, quiet: 0,
  down: null, screen: '', screenT: 0, health: 0, warned: {}, hrRes: null,
  fi: 16.7, ui: {}, last: null, back: -1e9, backT: 0,
};
// A figure's cache key without its dates and numbers: 'R2026-12-08' and 'R2026-12-07' are the same calculation.
const TR_NAMES = { R: 'readiness verdict', RS: 'recovery score', V: 'HRV range (strap)', H: 'heart rate zones', rhrMode: 'resting HR source',
  checks: 'data checks', Nhv: 'watch HRV range', Nbr: 'breathing range', 'Nhv#': 'watch HRV range', 'Nbr#': 'breathing range' };
function trName(key) {
  const k = String(key).replace(/\d{4}-\d{2}-\d{2}/g, '').replace(/\d+/g, '#').slice(0, 40);
  return TR_NAMES[k] || k;
}
const trNow = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

// ---------- figures: every calculation that goes through cached() is timed and named ----------
if (TR.on) {
  const plain = cached;
  // eslint-disable-next-line no-global-assign
  cached = function (key, fn) {
    if (memo.has(key)) return memo.get(key);
    const t0 = trNow();
    let v;
    try { v = fn(); } catch (e) { trWarn('calc-failed', `${trName(key)}: ${String(e?.message || e).slice(0, 120)}`); throw e; }
    memo.set(key, v);
    if (!TR.quiet) trCalc(trName(key), trNow() - t0);
    return v;
  };
  cached.plain = plain;
}
function trDay() { return todayKey(); }
function trAgg() {
  if (TR.agg) return TR.agg;
  try { TR.agg = JSON.parse(localStorage.getItem(TR.AGG) || '{}') || {}; } catch (e) { TR.agg = {}; }
  return TR.agg;
}
function trAggDay() { const A = trAgg(), k = trDay(), d = (A[k] ||= { calc: {}, g: {}, renders: 0, saves: 0, renderMs: 0 }); d.ph ||= {}; d.lo ||= {}; return d; }
// [runs, total ms, max ms] under a name, for a day's totals.
function trAdd(m, name, ms) { const c = (m[name] ||= [0, 0, 0]); c[0]++; c[1] = Math.round((c[1] + ms) * 10) / 10; c[2] = Math.max(c[2], Math.round(ms * 10) / 10); }
function trCalc(name, ms) {
  const d = trAggDay(), c = (d.calc[name] ||= [0, 0, 0]);
  c[0]++; c[1] = Math.round((c[1] + ms) * 10) / 10; c[2] = Math.max(c[2], Math.round(ms * 10) / 10);
  if (TR.cur) { const x = (TR.cur.c[name] ||= [0, 0]); x[0]++; x[1] += ms; }
  if (ms > 150) trWarn('calc-slow', `${name} took ${Math.round(ms)} ms`, name);
}

// ---------- the record ----------
function trPush(e) {
  if (!TR.on) return;
  e.t ||= Date.now();
  TR.ev.push(e);
  if (TR.ev.length > 400) trFlush();
}
// A warning is kept once per kind and detail a day, so a check that fails every minute does not fill the log.
function trWarn(w, d = '', id = d) {
  const key = `${trDay()}|${w}|${id}`;
  if (TR.warned[key]) return;
  TR.warned[key] = 1;
  trPush({ k: 'warn', w, d: String(d).slice(0, 200), s: trScreen() });
}
function trScreen() { try { return errScreen(); } catch (e) { return ''; } }
function trOpen() {
  if (TR.db || !TR.on) return Promise.resolve(TR.db);
  return new Promise(res => {
    try {
      const q = indexedDB.open('health-trace', 1);
      q.onupgradeneeded = () => q.result.createObjectStore('days');
      q.onsuccess = () => { TR.db = q.result; res(TR.db); };
      q.onerror = () => { TR.on = false; res(null); };
    } catch (e) { TR.on = false; res(null); }
  });
}
// Appends the events waiting in memory to their days, and lets days past 30 go.
function trFlush() {
  try { localStorage.setItem(TR.AGG, JSON.stringify(trPrune(trAgg()))); } catch (e) { /* full: the totals wait for the next flush */ }
  if (!TR.ev.length || !TR.on) return Promise.resolve();
  const list = TR.ev.splice(0), by = {};
  for (const e of list) (by[dk(new Date(e.t))] ||= []).push(e);
  return trOpen().then(db => new Promise(res => {
    if (!db) return res();
    const tx = db.transaction('days', 'readwrite'), st = tx.objectStore('days');
    for (const k of Object.keys(by)) { const g = st.get(k); g.onsuccess = () => st.put((g.result || []).concat(by[k]), k); }
    const cut = shift(trDay(), -TR.DAYS), all = st.getAllKeys();
    all.onsuccess = () => { for (const k of all.result) if (k < cut) st.delete(k); };
    tx.oncomplete = tx.onerror = () => res();
  })).catch(e => logError(e, 'trace:flush'));
}
function trPrune(A) { const cut = shift(trDay(), -TR.DAYS); for (const k of Object.keys(A)) if (k < cut) delete A[k]; return A; }
// The last `days` days of events, oldest first.
function trRead(days = TR.DAYS) {
  return trFlush().then(trOpen).then(db => new Promise(res => {
    if (!db) return res([]);
    const from = shift(trDay(), -(days - 1)), q = db.transaction('days').objectStore('days').getAll(IDBKeyRange.lowerBound(from));
    q.onsuccess = () => res([].concat(...q.result)); q.onerror = () => res([]);
  })).catch(() => []);
}
function trClear() {
  TR.ev = []; TR.agg = {}; TR.warned = {};
  try { localStorage.removeItem(TR.AGG); } catch (e) { /* nothing to clear */ }
  return trOpen().then(db => db && new Promise(res => { const tx = db.transaction('days', 'readwrite'); tx.objectStore('days').clear(); tx.oncomplete = tx.onerror = res; }));
}

// ---------- the figures you see, for the ripple: what one change moved ----------
function trFigs() {
  const k = todayKey(), out = {}, get = (n, f) => { try { const v = f(); if (v != null && v !== '') out[n] = typeof v === 'number' ? Math.round(v * 10) / 10 : v; } catch (e) { /* a figure that cannot be worked out is left out */ } };
  TR.quiet++;
  try {
    get('verdict', () => readiness(k).level);
    get('recovery score', () => recoveryScore(k).score);
    get('kcal eaten', () => totals(k).k);
    get('protein eaten', () => totals(k).p);
    get('kcal target', () => targets().kcal);
    get('protein target', () => targets().protein);
    get('weight trend', () => trendOn(k));
    get('sleep last night', () => sleepOn(k));
    get('resting HR', () => restingHR(k)?.v);
    get('next action', () => nextAction()?.id || 'none');
    get('checks off', () => checkSummary().bad);
    get('strap in use', () => (strapInUse() ? 'yes' : 'no'));
  } finally { TR.quiet--; }
  return out;
}
function trRipple() {
  const now = trFigs(), was = TR.fig, r = [];
  if (was) for (const n of Object.keys(now)) if (was[n] !== now[n]) r.push([n, was[n] ?? null, now[n]]);
  TR.fig = now;
  return r;
}

// ---------- touches ----------
const TR_ACTIVE = 'a,button,input,select,textarea,label,summary,[data-act],[data-hold],[data-press],[data-swipe],[data-scrub],[role=button],[role=slider],[tabindex]';
function trDesc(el) {
  if (!el?.closest) return '?';
  const t = el.closest('[data-act],[data-hold],[data-press],[data-swipe],[data-scrub]');
  if (t) {
    const d = t.dataset, a = d.act || d.hold || d.press || d.swipe || d.scrub;
    return a + (d.m ? ':' + d.m : d.s ? ':' + d.s : d.c ? ':' + d.c : '');
  }
  const a = el.closest('a[href]');
  if (a) return 'link:' + a.getAttribute('href');
  const b = el.closest(TR_ACTIVE);
  if (b) return `${b.tagName.toLowerCase()}:${(b.getAttribute('aria-label') || b.textContent || '').trim().slice(0, 24)}`;
  return null;
}
// Plain text of what was touched, for a touch on nothing that responds (a dead tap): where people expect a button.
function trDead(el) {
  const c = el?.closest?.('section,li,.card,header') || el;
  return `${(el?.tagName || '?').toLowerCase()}${el?.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : ''} in "${(c?.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 30)}"`;
}
// The words on what was touched (its label or text), so the log reads "Save" and not only its act.
function trLabel(el) {
  const t = el?.closest?.('[data-act],[data-hold],[data-press],[data-swipe],[data-scrub],a,button,[role=button]');
  return t ? (t.getAttribute('aria-label') || t.title || t.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 24) : '';
}
function trBegin(g, el, at) {
  trEnd();
  const a = trDesc(el), s = trScreen(), lb = a ? trLabel(el) : '';
  // From the moment the finger lifted (the event's own time, so a busy page's delay in handling it counts too).
  const now = trNow(), t0 = at > 0 && at <= now && now - at < 2000 ? at : now;
  TR.cur = { t: Date.now(), t0, g, a: a || 'dead touch', s, fx: {}, c: {}, p: {}, lo: [], rn: 0, rms: 0, fr: 0, drop: 0, lf: 0, dead: a ? undefined : trDead(el) };
  if (lb && !a.includes(lb)) TR.cur.lb = lb;
  if (now - t0 > 50) TR.cur.wait = Math.round(now - t0);
  TR.cur.timer = setTimeout(trEnd, 900);
  trFrames(TR.cur);
  trAggDay().g[g] = (trAggDay().g[g] || 0) + 1;
  trJobTap(a);
}
// What one touch came to: the effects seen, the figures it made the app work out again, and what changed.
function trEnd() {
  const A = TR.cur;
  if (!A) return;
  TR.cur = null; clearTimeout(A.timer);
  const fx = Object.keys(A.fx), calcs = Object.entries(A.c).sort((a, b) => b[1][1] - a[1][1]);
  const e = { k: 'tap', g: A.g, a: A.a, s: A.s, ok: fx.length ? 1 : 0, fx: fx.join(' ') };
  if (A.dead) e.dead = A.dead;
  if (A.lb) e.lb = A.lb;
  if (A.done) e.ms = Math.round(A.done - A.t0);
  // How it felt: touch to the frame that showed the answer, frames dropped while answering, the longest frame.
  if (A.lat != null) e.lat = A.lat;
  if (A.wait) e.wait = A.wait;
  if (A.fr) { e.fr = A.fr; if (A.drop) e.drop = A.drop; e.lf = Math.round(A.lf); }
  if (A.rn) { e.rn = A.rn; e.rms = Math.round(A.rms); }
  const ph = Object.entries(A.p).filter(x => x[1] >= 1).sort((a, b) => b[1] - a[1]).slice(0, 6);
  if (ph.length) e.p = ph.map(([n, ms]) => [n, Math.round(ms)]);
  if (A.lo.length) e.lo = A.lo.sort((a, b) => b[1] - a[1]).slice(0, 3);
  TR.last = { a: A.a, t: Date.now() };
  if (calcs.length) {
    e.n = calcs.reduce((s, x) => s + x[1][0], 0);
    e.cms = Math.round(calcs.reduce((s, x) => s + x[1][1], 0));
    e.c = calcs.slice(0, 12).map(([n, [c, ms]]) => [n, c, Math.round(ms * 10) / 10]);
  }
  // What a save changed is worked out in an idle moment: trEnd also runs inside the next touch's handler, and the
  // figures it compares can take a frame or two to work out on a slow phone.
  if (!A.fx.save) return trPush(e);
  (self.requestIdleCallback || setTimeout)(() => { const r = trRipple(); if (r.length) e.r = r; trPush(e); }, { timeout: 3000 });
}
function trFx(kind) { if (TR.cur) { TR.cur.fx[kind] = 1; if (kind === 'render') TR.cur.done = trNow(); } }

// ---------- frames: how smoothly the screen answered a touch ----------
// Each frame while a touch is being answered is timed. The phone's frame time is the shortest gap seen (8 ms at
// 120 Hz, 16.7 at 60), and a longer gap counts the frames it swallowed. The first frame after the touch had an
// effect is when the answer reached the screen.
function trFrames(A) {
  if (typeof requestAnimationFrame !== 'function') return;
  let last = 0;
  const step = t => {
    if (TR.cur !== A) return;
    if (last) {
      const gap = t - last;
      if (gap > 4) TR.fi = Math.min(Math.max(TR.fi, 6), Math.max(gap, 6.5));
      A.fr++; A.lf = Math.max(A.lf, gap);
      const lost = Math.round(gap / TR.fi) - 1;
      if (lost > 0) A.drop += lost;
    }
    last = t;
    if (A.lat == null && Object.keys(A.fx).length) A.lat = Math.max(0, Math.round(t - A.t0));
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
// A long frame (over 50 ms) and the scripts in it, where the phone's WebView says (Chrome 123 and later).
function trLongFrames() {
  if (typeof PerformanceObserver !== 'function') return;
  const types = PerformanceObserver.supportedEntryTypes || [];
  const take = list => {
    for (const f of list.getEntries()) {
      const scripts = (f.scripts || []).filter(x => x.duration >= 5).sort((a, b) => b.duration - a.duration);
      const by = scripts.length ? String(scripts[0].sourceFunctionName || scripts[0].invoker || scripts[0].sourceURL?.split('/').pop() || 'script').slice(0, 40) : f.entryType === 'longtask' ? 'task' : 'drawing';
      trAdd(trAggDay().lo, by, f.duration);
      if (TR.cur) TR.cur.lo.push([by, Math.round(f.duration)]);
    }
  };
  try {
    if (types.includes('long-animation-frame')) new PerformanceObserver(take).observe({ type: 'long-animation-frame' });
    else if (types.includes('longtask')) new PerformanceObserver(take).observe({ type: 'longtask' });
  } catch (e) { /* the phone does not say: frames are still timed above */ }
}

// ---------- where a redraw's time goes: each step of drawing, timed ----------
const TR_PHASES = ['pageView', 'sheetView', 'paint', 'morphKids', 'flipRead', 'flipPlay', 'colsOne', 'wideAfter', 'fitAfter', 'fitNums',
  'sheetEntered', 'sheetTakeBefore', 'sheetTakeAfter', 'sheetLift', 'settle', 'ctxAfter', 'depthAfter', 'zonesAfter', 'liveKick', 'labKick',
  'bxKick', 'stuKick', 'toysAfter', 'tlAfter', 'settleTargets', 'refreshAdd', 'renderSheet', 'paintSync'];
function trPhase(name, ms) {
  if (TR.quiet) return;
  trAdd(trAggDay().ph, name, ms);
  if (TR.cur) TR.cur.p[name] = (TR.cur.p[name] || 0) + ms;
  if (ms > 120) trWarn('draw-slow', `${name} took ${Math.round(ms)} ms on ${trScreen()}`, name);
}
function trTime(name) {
  const f = self[name];
  if (typeof f !== 'function' || f.timed) return;
  // Nested steps (paint inside a redraw) are each counted under their own name.
  const w = function (...a) { const t0 = trNow(); try { return f.apply(this, a); } finally { trPhase(name, trNow() - t0); } };
  w.timed = true;
  self[name] = w;
}

// ---------- sheets and pages: did each one show, how fast, how it was closed, and did it go ----------
function trUiName(kind) {
  if (kind === 'sheet') {
    if (typeof pending !== 'undefined' && pending) return `import:${pending.type || ''}`;
    if (typeof pop !== 'undefined' && pop) return String(pop.kind || 'sheet');
    if (typeof QUICK !== 'undefined' && QUICK.on) return 'quick add';
    return overlay?.type === 'why' ? `why:${overlay.key}` : '';
  }
  return overlay && overlay.type !== 'why' ? overlay.type + (overlay.key ? `-${overlay.key}` : '') : '';
}
// On screen, and not hidden under the phone's own Today (the shell shows its Today unless told something covers it).
const trUiSel = (kind, name) => kind === 'page' ? '#view > *' : name === 'quick add' ? '#quick.on .qk-list' : '#sheet .sheet:not(.leaving)';
function trUiShown(kind, name) {
  const el = document.querySelector(trUiSel(kind, name));
  if (!el || !el.getClientRects().length || el.getBoundingClientRect().height < 2) return false;
  try { if (typeof SHELL !== 'undefined' && SHELL.on && tab === 'today' && SHELL.last && !JSON.parse(SHELL.last).cover) return false; } catch (e) { /* no shell state */ }
  return true;
}
function trUiBy() {
  if (TR.cur) return TR.cur.a;
  // A touch that came after the back gesture is what opened or closed it.
  const tap = TR.last && Date.now() - TR.last.t < 1500 ? TR.last : null;
  if (trNow() - TR.back < 600 && !(tap && tap.t > TR.backT)) return 'back gesture';
  if (tap) return tap.a;
  return 'the app';
}
function trUi() {
  for (const kind of ['sheet', 'page']) {
    const name = trUiName(kind), was = TR.ui[kind];
    if ((was?.n || '') === name) continue;
    const by = trUiBy();
    if (was) {
      trPush({ k: kind, e: 'close', n: was.n, sec: Math.round((Date.now() - was.t) / 100) / 10, by });
      // Still on screen a second later (past its leaving animation) with nothing else open: stuck.
      setTimeout(() => { if (!TR.ui[kind] && kind === 'sheet' && (document.querySelector(trUiSel(kind, was.n)) || (was.n !== 'quick add' && document.body.classList.contains('sheet-open')))) trWarn('sheet-stuck', `${was.n} stayed on screen after ${by}`, was.n); }, 1200);
    }
    TR.ui[kind] = name ? { n: name, t: Date.now() } : null;
    if (name) trUiWatch(kind, name, by, TR.cur ? TR.cur.t0 : trNow());
  }
}
// Frame by frame until it shows, for up to a second: how long it took, or that it never did.
function trUiWatch(kind, name, by, t0) {
  const end = trNow() + 1000, raf = self.requestAnimationFrame || (f => setTimeout(() => f(trNow()), 16));
  const look = () => {
    if (TR.ui[kind]?.n !== name) return;
    if (trUiShown(kind, name)) return trPush({ k: kind, e: 'open', n: name, by, ms: Math.round(trNow() - t0), ok: 1 });
    if (trNow() < end) return raf(look);
    trPush({ k: kind, e: 'open', n: name, by, ok: 0 });
    trWarn(`${kind}-not-shown`, `${name} did not show after ${by}`, name);
  };
  raf(look);
}

// ---------- everyday jobs: taps and seconds from the first tap to the save ----------
const TR_JOBS = { addto: 'log food', scango: 'log food', copy: 'log food', q: 'log food', weigh: 'weigh in', cardioadd: 'log cardio', amstart: 'morning check' };
function trJobTap(a) {
  const base = String(a || '').split(':')[0], name = base === 'weigh' && /:waist$/.test(a) ? 'waist' : TR_JOBS[base];
  const J = TR.job;
  if (J && (Date.now() - J.t > 5 * 6e4 || (name && name !== J.j))) trJobEnd(false);
  if (name && !TR.job) TR.job = { j: name, t: Date.now(), taps: 0 };
  if (TR.job) TR.job.taps++;
}
function trJobEnd(ok) {
  const J = TR.job;
  if (!J) return;
  TR.job = null;
  trPush({ k: 'job', j: J.j, taps: J.taps, sec: Math.round((Date.now() - J.t) / 100) / 10, ok: ok ? 1 : 0 });
}

// ---------- health of the data: what has stopped keeping up ----------
function trHealth(force) {
  if (!force && Date.now() - TR.health < 10 * 6e4) return;
  TR.health = Date.now();
  try {
    if (typeof watchLagging === 'function' && watchLagging()) {
      const W = watchWrote();
      trWarn('watch-quiet', `${watchApp()} last wrote to Health Connect ${ago(W.w)}`);
    }
    if (NATIVE && typeof BG !== 'undefined') {
      if (BG.err) trWarn('background-read-failed', BG.err);
      if (BG.last && Date.now() - BG.last > 3 * 36e5) trWarn('background-read-late', `the hourly background read last ran ${ago(BG.last)}`);
    }
    // Health Connect holds steps for a later day than the app does: a read brought them but they were not kept.
    const F = S.meta.fresh, e = F?.k?.steps?.e, have = Object.keys(S.steps).sort().pop();
    if (e && have && dk(new Date(e)) > have && Date.now() - e > 30 * 6e4) trWarn('newer-data-not-in-app', `steps reach ${dk(new Date(e))} in Health Connect, the app has them to ${have}`);
    if (F?.err?.length) trWarn('kinds-not-read', F.err.join('; '));
    if (S.meta.sync && NATIVE && Date.now() - S.meta.sync > 6 * 36e5) trWarn('no-read-for-hours', `last Health Connect read ${ago(S.meta.sync)}`);
  } catch (e) { logError(e, 'trace:health'); }
}

// ---------- hooks into the app: installed after every file has loaded ----------
function trWrap(name, before, after) {
  const f = self[name];
  if (typeof f !== 'function' || f.traced) return;
  const w = function (...a) { if (before) before(...a); const r = f.apply(this, a); if (after) after(r, ...a); return r; };
  w.traced = true;
  self[name] = w;
}
// A screen left: how long it was open.
function trSeen() {
  const s = trScreen();
  if (s === TR.screen) return;
  if (TR.screen) trPush({ k: 'screen', s: TR.screen, sec: Math.round((Date.now() - TR.screenT) / 1000) });
  TR.screen = s; TR.screenT = Date.now();
}
function trInstall() {
  if (!TR.on) return;
  ACT.trdays = el => { TRV.days = +el.dataset.v || 7; TRV.U = TRV.E ? trSummary(TRV.E, TRV.days) : null; render(); };
  ACT.trcopy = () => trRead().then(E => trCopy(trText(trSummary(E, TRV.days))));
  ACT.trexport = () => trRead().then(E => { const t = trFileText(E); saveText(`Health usage - ${trDay()}.md`, t, 'text/markdown'); trFile(true); });
  ACT.trraw = () => trRead(3).then(E => trCopy(E.map(e => JSON.stringify(e)).join('\n')));
  ACT_HOLD.trclear = () => trClear().then(() => { TRV.U = null; toast('Usage log cleared'); render(); });
  trWrap('save', () => { trAggDay().saves++; trFx('save'); if (TR.job && !(TR.job.j === 'morning check' && !(HR?.result?.type === 'morning' && HR.result.ok))) trJobEnd(true); });
  let rt = 0;
  trWrap('render', () => { rt = trNow(); }, () => {
    const d = trAggDay(), ms = trNow() - rt; d.renders++; d.renderMs = Math.round(d.renderMs + ms);
    if (TR.cur) { TR.cur.rn++; TR.cur.rms += ms; }
    trFx('render'); trSeen(); trUi();
  });
  for (const n of TR_PHASES) trTime(n);
  trWrap('quickClose', null, () => trUi());
  trWrap('shellPush', null, () => trUi());
  addEventListener('popstate', () => { TR.back = trNow(); TR.backT = Date.now(); }, true);
  trLongFrames();
  trWrap('openPop', () => trFx('pop'));
  trWrap('toast', () => trFx('toast'));
  // A tap that puts the cursor in a field (the keyboard comes up) or opens another app has answered, though nothing redraws.
  addEventListener('focusin', e => { if (e.target?.matches?.('input, select, textarea')) trFx('focus'); }, true);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { trFx('left'); trEnd(); } });
  trWrap('navTo', () => trFx('nav'));
  trWrap('logError', (err, o) => trPush({ k: 'err', m: String(err?.message ?? err).slice(0, 160), at: typeof o === 'string' ? o : o?.at || '' }));
  trWrap('syncNow', () => {
    TR.sync = trNow(); clearTimeout(TR.syncWait);
    // A read that never answers is the worst kind: nothing says it failed.
    TR.syncWait = setTimeout(() => { if (TR.sync) trWarn('read-no-answer', 'a Health Connect read asked for had no answer after 60 s', 'read'); }, 60000);
  });
  // A foreground read, a background one picked up, and what each brought.
  if (typeof NEV !== 'undefined' && NEV['hc-data'] && !NEV['hc-data'].traced) {
    const f = NEV['hc-data'];
    NEV['hc-data'] = P => {
      const before = TR.fig || trFigs(); TR.fig = before;
      const hist = P && !P.error && DATE.test(P.to) && P.to < todayKey();
      const t1 = trNow();
      f(P);
      // ms: from asking to the answer arriving (the phone reading Health Connect); apply: taking it in and redrawing.
      const e = { k: 'sync', src: hist ? 'history' : 'app', ms: TR.sync ? Math.round(t1 - TR.sync) : null, apply: Math.round(trNow() - t1) };
      clearTimeout(TR.syncWait);
      if (!P || P.error) e.err = String(SYNC.err).slice(0, 160);
      else if (SYNC.got) { e.got = SYNC.got; const r = trRipple(); if (r.length) e.r = r; }
      if (Array.isArray(P?.errors) && P.errors.length) e.kinds = P.errors.slice(0, 5).join('; ');
      trPush(e); TR.sync = 0;
      trHealth(true);
    };
    NEV['hc-data'].traced = true;
  }
  let bt = 0;
  trWrap('hcBgIn', () => { bt = trNow(); }, n => { if (n) { trPush({ k: 'sync', src: 'background', n, apply: Math.round(trNow() - bt), r: trRipple() }); } });
  // Touches. Capture phase, so every one is seen before the app's own handlers, and none is changed or stopped.
  addEventListener('pointerdown', e => { TR.down = { x: e.clientX, y: e.clientY, t: trNow(), el: e.target, mx: 0, my: 0 }; }, true);
  addEventListener('pointermove', e => { const D = TR.down; if (D) { D.mx = Math.max(D.mx, Math.abs(e.clientX - D.x)); D.my = Math.max(D.my, Math.abs(e.clientY - D.y)); } }, { capture: true, passive: true });
  addEventListener('pointerup', e => {
    const D = TR.down; TR.down = null;
    if (!D) return;
    const dt = trNow() - D.t, scrub = D.el?.closest?.('[data-scrub]');
    const g = scrub && D.mx > 8 ? 'drag' : D.mx > 40 && D.mx > D.my * 1.5 ? 'swipe' : D.my > 12 ? 'scroll' : dt >= 450 ? 'hold' : 'tap';
    if (g === 'scroll') { trAggDay().g.scroll = (trAggDay().g.scroll || 0) + 1; return; }
    trBegin(g, D.el, e.timeStamp);
  }, true);
  // A click with no pointer before it: the keyboard, or voice control.
  addEventListener('click', e => { if (!e.detail && !TR.cur && e.isTrusted) trBegin('key', e.target, e.timeStamp); }, true);
  if (typeof MutationObserver === 'function') new MutationObserver(() => trFx('screen changed')).observe(document.body, { childList: true, subtree: true, characterData: true });
  addEventListener('hashchange', () => trFx('nav'));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { trEnd(); trJobEnd(false); trPush({ k: 'life', e: 'hide' }); trFlush(); }
    else { trPush({ k: 'life', e: 'show' }); trHealth(); }
  });
  trPush({ k: 'life', e: 'open', v: errVersion() });
  TR.fig = trFigs();
  setTimeout(() => trHealth(true), 5000);
  setInterval(trFlush, 15000);
}
// After every script has run (app.js holds ACT): the page can run a timer between two scripts while it loads them.
if (TR.on) { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', trInstall); else setTimeout(trInstall, 0); }

// ---------- what the log comes to ----------
const med = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const trPct = (a, q) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
function trCount(list, f) { const m = {}; for (const x of list) { const k = f(x); if (k != null) m[k] = (m[k] || 0) + 1; } return Object.entries(m).sort((a, b) => b[1] - a[1]); }
function trSummary(E, days) {
  const from = shift(trDay(), -(days - 1)), ev = E.filter(e => dk(new Date(e.t)) >= from), A = trAgg();
  const of = k => ev.filter(e => e.k === k), taps = of('tap'), jobs = of('job'), syncs = of('sync'), warns = of('warn');
  const dayset = new Set(ev.map(e => dk(new Date(e.t)))), nd = Math.max(1, dayset.size);
  // Time in the app: from each show or open to the next hide.
  let inApp = 0, at = null;
  for (const e of ev) { if (e.k === 'life' && e.e !== 'hide') at ??= e.t; else if (e.k === 'life' && at) { inApp += e.t - at; at = null; } }
  const calc = {};
  for (const [k, d] of Object.entries(A)) if (k >= from) for (const [n, [c, ms, mx]] of Object.entries(d.calc || {})) { const x = (calc[n] ||= [0, 0, 0]); x[0] += c; x[1] += ms; x[2] = Math.max(x[2], mx); }
  const aggSum = f => Object.entries(A).filter(([k]) => k >= from).reduce((s, [, d]) => s + (f(d) || 0), 0);
  const gest = {};
  for (const [k, d] of Object.entries(A)) if (k >= from) for (const [g, n] of Object.entries(d.g || {})) gest[g] = (gest[g] || 0) + n;
  const jobOut = trCount(jobs, j => j.j).map(([j]) => {
    const J = jobs.filter(x => x.j === j), ok = J.filter(x => x.ok);
    return { j, n: J.length, done: ok.length, taps: med(ok.map(x => x.taps)), sec: med(ok.map(x => x.sec)) };
  });
  // Per action: how often, how often nothing happened, and what it made the app work out again.
  const acts = trCount(taps, t => t.a).slice(0, 15).map(([a, n]) => {
    const T = taps.filter(t => t.a === a), ns = T.map(t => t.n || 0), ms = T.map(t => t.cms || 0), names = trCount(T.flatMap(t => (t.c || []).map(c => c[0])), x => x);
    return { a, n, none: T.filter(t => !t.ok).length, calcs: med(ns), ms: med(ms), react: med(T.map(t => t.ms).filter(x => x != null)), top: names.slice(0, 4).map(x => x[0]) };
  });
  const ripples = trCount(taps.concat(syncs).flatMap(t => (t.r || []).map(r => `${t.a || 'sync ' + t.src} → ${r[0]}`)), x => x).slice(0, 12);
  const screens = trCount(of('screen'), s => s.s).slice(0, 15).map(([s, n]) => ({ s, n, sec: med(of('screen').filter(x => x.s === s).map(x => x.sec)) }));
  // How it felt: touch to answer on screen, and the actions slowest to answer with where their time went.
  const timed = taps.filter(t => t.lat != null), lat = timed.map(t => t.lat);
  const slow = trCount(timed, t => t.a).map(([a]) => {
    const T = timed.filter(t => t.a === a), ph = {}, lo = {};
    for (const t of T) { for (const [n, ms] of t.p || []) ph[n] = (ph[n] || 0) + ms; for (const [n, ms] of t.lo || []) lo[n] = (lo[n] || 0) + ms; }
    const top = m => Object.entries(m).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([n, ms]) => [n, Math.round(ms / T.length)]);
    return { a, n: T.length, lat: med(T.map(t => t.lat)), p90: trPct(T.map(t => t.lat), 0.9), drop: med(T.map(t => t.drop || 0)), draw: med(T.map(t => t.rms || 0)), wait: med(T.map(t => t.wait || 0)), ph: top(ph), lo: top(lo) };
  }).sort((x, y) => y.lat - x.lat).slice(0, 10);
  const jank = trCount(taps.filter(t => t.drop), t => t.a).map(([a]) => { const T = taps.filter(t => t.a === a && t.fr); return { a, n: T.length, drop: T.reduce((s, t) => s + (t.drop || 0), 0), fr: T.reduce((s, t) => s + (t.fr || 0), 0), lf: Math.max(...T.map(t => t.lf || 0)) }; })
    .sort((x, y) => y.drop - x.drop).slice(0, 8);
  // Sheets and pages: opened, shown (and how fast), never shown, and how each was closed.
  const ui = ['sheet', 'page'].flatMap(kind => {
    const E = of(kind);
    return trCount(E.filter(e => e.e === 'open'), e => e.n).slice(0, 12).map(([n, c]) => {
      const O = E.filter(e => e.e === 'open' && e.n === n), C = E.filter(e => e.e === 'close' && e.n === n), ok = O.filter(e => e.ok);
      return { kind, n, opens: c, shown: ok.length, ms: med(ok.map(e => e.ms)), p90: trPct(ok.map(e => e.ms), 0.9), by: trCount(O, e => e.by).slice(0, 2).map(x => x[0]), closed: trCount(C, e => e.by).slice(0, 3), sec: med(C.map(e => e.sec)) };
    });
  });
  const sumAgg = key => { const m = {}; for (const [k, d] of Object.entries(A)) if (k >= from) for (const [n, [c, ms, mx]] of Object.entries(d[key] || {})) { const x = (m[n] ||= [0, 0, 0]); x[0] += c; x[1] += ms; x[2] = Math.max(x[2], mx); } return Object.entries(m).sort((a, b) => b[1][1] - a[1][1]).map(([n, [c, ms, mx]]) => ({ n, c, ms: Math.round(ms), avg: Math.round(ms / c * 10) / 10, max: mx })); };
  return {
    days: nd, from, opens: ev.filter(e => e.k === 'life' && e.e !== 'hide').length, minutes: Math.round(inApp / 6e4),
    taps: taps.length, gest,
    resp: { n: lat.length, med: med(lat), p90: trPct(lat, 0.9), over100: lat.filter(x => x > 100).length, over250: lat.filter(x => x > 250).length, hz: Math.round(1000 / TR.fi),
      drop: taps.reduce((s, t) => s + (t.drop || 0), 0), frames: taps.reduce((s, t) => s + (t.fr || 0), 0) },
    slow, jank, ui, phases: sumAgg('ph').slice(0, 14), long: sumAgg('lo').slice(0, 8), none: trCount(taps.filter(t => !t.ok && t.a !== 'dead touch'), t => `${t.a} on ${t.s}`).slice(0, 10),
    dead: trCount(taps.filter(t => t.dead), t => `${t.dead} on ${t.s}`).slice(0, 10),
    acts, jobs: jobOut, ripples, screens,
    calc: Object.entries(calc).sort((a, b) => b[1][1] - a[1][1]).slice(0, 15).map(([n, [c, ms, mx]]) => ({ n, c, ms: Math.round(ms), avg: Math.round(ms / c * 10) / 10, max: mx })),
    renders: aggSum(d => d.renders), renderMs: aggSum(d => d.renderMs), saves: aggSum(d => d.saves),
    sync: { app: syncs.filter(s => s.src === 'app').length, bg: syncs.filter(s => s.src === 'background').length, failed: syncs.filter(s => s.err).length,
      ms: med(syncs.map(s => s.ms).filter(x => x != null)), apply: med(syncs.filter(s => s.src !== 'background').map(s => s.apply).filter(x => x != null)),
      bgApply: med(syncs.filter(s => s.src === 'background').map(s => s.apply).filter(x => x != null)), errs: syncs.filter(s => s.err || s.kinds).slice(-5).map(s => `${dateLabel(dk(new Date(s.t)))} ${s.err || s.kinds}`) },
    warns: trCount(warns, w => w.w).map(([w, n]) => ({ w, n, last: warns.filter(x => x.w === w).pop() })),
    errs: of('err').slice(-8),
  };
}
// Plain text for a Claude chat: what each part means first, then the numbers.
function trText(U) {
  const L = [];
  L.push(`Health app usage log, last ${U.days} day(s) with data, from ${U.from}. App ${errVersion()}. Kept on the phone only.`,
    'How to read it: "taps" are touches; "did nothing" means no save, screen change, sheet or redraw followed within 0.9 s; "dead" is a touch on something that does not respond.',
    '"recalc" is the figures the app worked out again after a touch (name, times, ms); "ripple" is which figures on screen changed because of it.',
    '"answer" is the time from the finger lifting to the first frame that showed what the touch did; "dropped" counts frames the screen missed while answering; "draw" is time spent redrawing, split into its steps; "long frame" names the script behind a frame over 50 ms where the phone says.',
    `Strap in use: ${strapInUse() ? 'yes' : 'no'}. Watch app: ${typeof watchApp === 'function' ? watchApp() : '?'}. Kinds Health Connect gave on the last read: ${Object.keys(S.meta.fresh?.k || {}).join(', ') || 'none'}.`, '');
  L.push(`USE: ${U.opens} opens, ${U.minutes} min in the app, ${U.taps} touches (${Object.entries(U.gest).map(([g, n]) => `${g} ${n}`).join(', ')}).`);
  L.push(`DRAWING: ${U.renders} screen draws, ${U.renderMs} ms in total; ${U.saves} saves.`);
  const R = U.resp;
  L.push(`ANSWER: ${R.n} timed touches, median ${R.med ?? '-'} ms, 90% within ${R.p90 ?? '-'} ms; ${R.over100} over 100 ms, ${R.over250} over 250 ms. Screen about ${R.hz} Hz; ${R.drop} frames dropped of ${R.frames + R.drop} while answering.`, '');
  L.push('SLOWEST TO ANSWER (touches, median and 90% answer ms, median dropped frames, median draw ms, waited before handling, slowest steps avg ms, long-frame scripts):');
  for (const a of U.slow) L.push(`- ${a.a}: ${a.n}×, ${a.lat} / ${a.p90} ms, dropped ${a.drop}, draw ${a.draw} ms${a.wait ? `, waited ${a.wait} ms` : ''}; ${a.ph.map(([n, ms]) => `${n} ${ms}`).join(', ') || '-'}${a.lo.length ? `; long: ${a.lo.map(([n, ms]) => `${n} ${ms}`).join(', ')}` : ''}`);
  L.push('', 'DROPPED FRAMES (action, touches, dropped of all frames, longest frame ms):');
  for (const j of U.jank) L.push(`- ${j.a}: ${j.n}×, ${j.drop} of ${j.fr + j.drop}, longest ${Math.round(j.lf)} ms`);
  L.push('', 'SHEETS AND PAGES (opened, shown, median and 90% ms to show, opened by, closed by, median seconds open):');
  for (const u of U.ui) L.push(`- ${u.kind} ${u.n}: ${u.opens}, shown ${u.shown}, ${u.ms ?? '-'} / ${u.p90 ?? '-'} ms; by ${u.by.join(', ')}; closed ${u.closed.map(([b, n]) => `${b} ${n}`).join(', ') || '-'}; ${u.sec ?? '-'} s`);
  L.push('', 'WHERE DRAWING TIME GOES (step, runs, total ms, average, max):');
  for (const p of U.phases) L.push(`- ${p.n}: ${p.c}, ${p.ms} ms, ${p.avg}, ${p.max}`);
  L.push('', 'LONG FRAMES BY SCRIPT (script, frames, total ms, average, max):');
  for (const p of U.long) L.push(`- ${p.n}: ${p.c}, ${p.ms} ms, ${p.avg}, ${p.max}`);
  L.push('');
  L.push('JOBS (median taps / seconds, done of started):');
  for (const j of U.jobs) L.push(`- ${j.j}: ${j.taps ?? '-'} taps, ${j.sec ?? '-'} s, ${j.done}/${j.n}`);
  L.push('', 'ACTIONS (count, did nothing, median figures recalculated and ms, median ms to redraw, figures most often recalculated):');
  for (const a of U.acts) L.push(`- ${a.a}: ${a.n}×, nothing ${a.none}, recalc ${a.calcs ?? 0} in ${a.ms ?? 0} ms, redraw ${a.react ?? '-'} ms; ${a.top.join(', ')}`);
  L.push('', 'RIPPLE (action → figure that changed, times):');
  for (const [r, n] of U.ripples) L.push(`- ${r}: ${n}`);
  L.push('', 'SLOWEST FIGURES (runs, total ms, average, max):');
  for (const c of U.calc) L.push(`- ${c.n}: ${c.c}, ${c.ms} ms, ${c.avg}, ${c.max}`);
  L.push('', 'DID NOTHING:'); for (const [x, n] of U.none) L.push(`- ${x}: ${n}`);
  L.push('', 'DEAD TOUCHES:'); for (const [x, n] of U.dead) L.push(`- ${x}: ${n}`);
  L.push('', 'SCREENS (opens, median seconds):'); for (const s of U.screens) L.push(`- ${s.s}: ${s.n}, ${s.sec ?? '-'} s`);
  L.push('', `HEALTH CONNECT READS: ${U.sync.app} in the app, ${U.sync.bg} background picked up, ${U.sync.failed} failed; median ${U.sync.ms ?? '-'} ms to answer, ${U.sync.apply ?? '-'} ms to take in and redraw (background ${U.sync.bgApply ?? '-'} ms).`);
  for (const e of U.sync.errs) L.push(`- ${e}`);
  L.push('', 'WARNINGS (kind, times, latest):'); for (const w of U.warns) L.push(`- ${w.w}: ${w.n}, ${w.last.d}`);
  L.push('', 'ERRORS:'); for (const e of U.errs) L.push(`- ${new Date(e.t).toISOString()} ${e.at} ${e.m}`);
  return L.join('\n');
}
function trCopy(text) {
  if (NATIVE) { nat('copy', text); return toast('Copied'); }
  (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => toast('Copied'), () => toast('Could not copy here'));
}

// ---------- Me › Usage ----------
const TRV = { days: 7, U: null, E: null, busy: false };
function trLoad() {
  if (TRV.busy) return;
  TRV.busy = true;
  trRead().then(E => { TRV.E = E; TRV.U = trSummary(E, TRV.days); TRV.busy = false; if (overlay?.key === 'usage') renderSoft(); });
}
function vUsage() {
  if (!TR.on) return para('The usage log needs storage this browser does not give.');
  if (!TRV.U) { trLoad(); return para('Reading the log…'); }
  const U = TRV.U, row = (a, b) => `<li><span class="grow">${a}</span><b class="num">${b}</b></li>`, list = (items, f) => items.length ? `<ul class="ckitems">${items.map(f).join('')}</ul>` : para('None.');
  return `${seg('trdays', [[1, 'Today'], [7, '7 days'], [30, '30 days']], TRV.days, 'tight')}
    ${para(`Kept only on this phone, 30 days. ${U.opens} opens, ${U.minutes} min in the app, ${U.taps} touches.`)}
    <div class="rowb"><button class="solid" data-act="trcopy">Copy for Claude</button><button class="ghost" data-act="trexport">Export file</button><button class="ghost" data-act="trraw">Copy log</button><button class="ghost" data-hold="trclear">Hold to clear</button></div>
    ${trFileLine()}
    ${sec('Everyday jobs', list(U.jobs, j => row(esc(j.j), `${j.taps ?? DASH} taps · ${j.sec ?? DASH} s`)))}
    ${sec('How fast it answers', para(`Median ${U.resp.med ?? DASH} ms from touch to screen, 90% within ${U.resp.p90 ?? DASH} ms; ${U.resp.over250} touches took over a quarter of a second. ${U.resp.drop} frames dropped while answering.`)
      + list(U.slow.slice(0, 6), a => row(`${esc(a.a)}<span class="sub">${a.ph.map(([n, ms]) => `${esc(n)} ${ms} ms`).join(' · ') || 'no redraw'}${a.drop ? ` · ${a.drop} frames dropped` : ''}</span>`, `${a.lat} ms`)))}
    ${sec('Sheets and pages', list(U.ui.slice(0, 8), u => row(`${esc(u.n)}<span class="sub">${u.shown < u.opens ? `<b>${u.opens - u.shown} did not show</b> · ` : ''}closed by ${esc(u.closed.map(x => x[0]).join(', ') || DASH)}</span>`, `${u.ms ?? DASH} ms`)))}
    ${sec('Where drawing time goes', list(U.phases.slice(0, 6), p => row(esc(p.n), `${p.avg} ms · max ${p.max}`)))}
    ${sec('Touches that did nothing', list(U.none, ([x, n]) => row(esc(x), n)))}
    ${sec('Touches on nothing', list(U.dead, ([x, n]) => row(esc(x), n)))}
    ${sec('Most used', list(U.acts.slice(0, 8), a => row(`${esc(a.a)}<span class="sub">recalculates ${a.calcs ?? 0} figures in ${a.ms ?? 0} ms</span>`, `${a.n}×`)))}
    ${sec('What changed what', list(U.ripples, ([x, n]) => row(esc(x), n)))}
    ${sec('Slowest figures', list(U.calc.slice(0, 8), c => row(esc(c.n), `${c.avg} ms · max ${c.max}`)))}
    ${sec('Health Connect reads', para(`${U.sync.app} in the app, ${U.sync.bg} in the background, ${U.sync.failed} failed. Median ${U.sync.ms ?? DASH} ms to answer, ${U.sync.apply ?? DASH} ms to take in.`) + list(U.sync.errs, e => `<li class="sub">${esc(e)}</li>`))}
    ${sec('Not keeping up', list(U.warns, w => row(`${esc(w.w)}<span class="sub">${esc(w.last.d)}</span>`, `${w.n}×`)))}`;
}
// ---------- the log as a file ----------
// At least once a day (the first open of the day, then on leaving the app, at most every 30 minutes) the summary is
// written as Markdown: in the Android app to the sync folder as "Health usage - <device>.md" (a folder-sync app can carry
// it to Google Drive, where Claude can read it), or with no folder into the app's own storage. Nothing is sent anywhere.
// Usage › Export saves the same file wherever you choose, in the app or in a browser.
const TRF = { KEY: 'health.trace.file', last: null, busy: false };
function trFileText(E) {
  const dev = (typeof DEV !== 'undefined' && DEV.me) || (APP ? `${APP.maker || ''} ${APP.model || ''}`.trim() : 'browser');
  const part = (title, days) => `## ${title}\n\n${trText(trSummary(E, days))}\n`;
  return [`# Health usage – ${dev}`, '',
    `Written ${new Date().toISOString()} by Health ${errVersion()}. Made on the phone from its own usage log; the app sends nothing anywhere.`, '',
    part('Today', 1), part('Last 7 days', 7), part('Last 30 days', 30)].join('\n');
}
function trFileState() { try { return JSON.parse(localStorage.getItem(TRF.KEY) || 'null') || {}; } catch (e) { return {}; } }
function trFile(force) {
  if (!TR.on || TRF.busy || !NATIVE || typeof NATIVE.usageWrite !== 'function') return;
  const st = trFileState();
  if (!force && st.day === trDay() && Date.now() - (st.t || 0) < 30 * 60000) return;
  TRF.busy = true;
  trFlush();
  trRead().then(E => { nat('usageWrite', trFileText(E)); }).catch(e => logError(e, 'trace:file')).finally(() => { TRF.busy = false; });
}
if (typeof NEV !== 'undefined') NEV.usagefile = r => {
  TRF.last = r || {};
  try { localStorage.setItem(TRF.KEY, JSON.stringify({ day: trDay(), t: Date.now(), where: r?.where, file: r?.file, err: r?.err })); } catch (e) { /* the state is a nicety */ }
  if (r?.err) logError(`Usage file: ${r.err}`, 'trace:file');
  if (overlay?.key === 'usage') renderSoft();
};
function trFileLine() {
  if (!NATIVE) return para('In the Android app this summary is also written each day to the sync folder, for Claude to read through Google Drive.');
  const st = { ...trFileState(), ...(TRF.last || {}) }, when = st.t || st.at ? ` Last written ${ago(st.t || st.at)}.` : '';
  return para(st.where === 'folder' ? `Written each day to the sync folder as <b>${esc(st.file || 'Health usage - <device>.md')}</b>.${when}`
    : `Kept in the app’s own storage each day; choose a sync folder (You › Sources › Your other device) to have it written there.${when}`);
}
if (TR.on && typeof document !== 'undefined') {
  // The first open of a day writes yesterday's whole day; leaving the app writes what happened since.
  setTimeout(() => trFile(false), 8000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') trFile(false); });
}
SETPAGES.usage = ['Usage', vUsage];
// Loaded: this file ran to the end.
(self.LOADED ||= []).push('trace.js');
