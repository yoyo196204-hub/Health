'use strict';
// The bridge to the Android app. Inside the app, window.HealthNative is injected and the phone's
// Health Connect, Bluetooth and file pickers are used directly. In Chrome it is absent and web fallbacks run.
const NATIVE = window.HealthNative || null;
const NEV = {};
window.__fromNative = (ev, data) => { try { NEV[ev]?.(data); } catch (e) { console.error(e); logError(e); } };
function nat(method, ...args) { try { return NATIVE?.[method]?.(...args) ?? null; } catch (e) { console.error(e); logError(e); return null; } }
function parse(s) { try { return JSON.parse(s); } catch (e) { if (s != null) logError(e, 'native:answer'); return null; } }
const APP = NATIVE ? parse(nat('info')) || {} : null;
// A crash in the app's Kotlin code during the last run goes into the error log (errlog.js).
function crashIn() {
  const t = nat('crashTake');
  if (!t) return;
  const [ms, at, ...m] = String(t).split('\n');
  logError(`App closed by a crash: ${m.join(' ')}`, { at, t: +ms || Date.now(), s: 'native' });
}
const HERE = location.origin + location.pathname.replace(/[^/]*$/, '');
// Every build is published, signed with the app's permanent key, on the repository's Releases page.
const APK = 'https://github.com/yoyo196204-hub/Health/releases/latest/download/health.apk';

// ---------- running in the background ----------
// OxygenOS (OnePlus) stops apps it thinks are idle to save battery, which can end a strap session with the screen off
// or hold back a reminder. Exempting Health from battery optimisation stops that. Asked from the strap and the
// reminders, never on its own; once allowed, nothing is shown.
let batteryFreeAt = 0, batteryFreeV = true;
function batteryFree() {
  if (!NATIVE || typeof NATIVE.batteryFree !== 'function') return true;
  if (Date.now() - batteryFreeAt > 5000) { batteryFreeAt = Date.now(); batteryFreeV = nat('batteryFree') !== false; }
  return batteryFreeV;
}
function batteryBlock(why) {
  if (batteryFree()) return '';
  return `<div class="callout battery"><b>Let Health keep running</b><p class="sub">${why} The phone may stop it in the background to save battery. Allow it once and the phone leaves it alone; it uses no more battery than the session itself.</p>
    <div class="rowb"><button class="solid" data-act="battask">Allow</button></div><p class="sub">If the phone still stops it: Settings › Apps › Health › Battery usage, turn on <b>Allow background activity</b>.</p></div>`;
}

// ---------- the vault ----------
// Each write is read back by the app; a failure is retried and, if it keeps failing, shown at the top of the page.
NEV.vault = r => { if (vaultDone(r)) render(); };
NEV.core = () => { if (coreRead()) { applyTheme(); renderSoft(); } };

// ---------- Health Connect ----------
const SYNC = { back: false, again: false, busy: false, err: '', status: null, got: null, at: 0, zepp: 0, timer: null };
// How long Health Connect may take before the read counts as failed: a read that never answers must not leave the
// app saying "Syncing…" forever and refusing every later sync.
const SYNC_WAIT = 45000;
function hcCheck() { if (NATIVE) { hcBgIn(); nat('hcStatus'); } }
function hcAsk() { if (NATIVE) nat('hcRequest'); }
// Reads only what is new since the last sync (plus two days, since the watch fills in late), up to 30 days.
// Strap workouts in the range are sent along so the app can read the watch's heart rate inside them.
// The stretches of time Health Connect is asked for the watch's heart rate inside: each strap cardio session as a whole
// (the workout pair), each of its minutes once it has a trace (agreement by intensity), and the 3 still minutes of each
// resting pair still waiting for the watch. The third number is the fewest watch readings that make a value: outside a
// workout the watch reads about once a minute, so a resting pair takes 3; a minute inside a workout, 20.
const WINQ = new Map();
function calWindows(days) {
  const out = [], add = (s, e, need, q) => { out.push(need ? [s, e, need] : [s, e]); if (q) WINQ.set(`${s}-${e}`, q); };
  WINQ.clear();
  for (const k of range(Math.min(days, 60))) for (const c of S.cardio[k] || []) {
    if (!c.t || c.m) continue;
    add(c.t, Math.round(c.t + c.dur * 1000));
    const len = Math.min(240, Math.floor(c.dur / 60));
    if (c.tr && len >= 5 && (!S.wmin[c.t] || (S.wmin[c.t].includes(null) && Date.now() - c.t < 3 * DAY))) for (let i = 0; i < len; i++) add(c.t + i * 60000, c.t + (i + 1) * 60000, 20, { k: 'min', t: c.t, i, len });
  }
  const cut = Date.now() - Math.min(days, 60) * DAY;
  for (const [t, x] of Object.entries(S.calr || {})) if (!x.h && +t >= cut) add(+t, +t + x.d * 1000, 3, { k: 'rest', ws: t });
  return out;
}
function syncNow(days) {
  // Asked while older history is being read back: the last few days are read as soon as that chunk is in.
  if (NATIVE && SYNC.busy && SYNC.back) SYNC.again = true;
  if (!NATIVE || SYNC.busy) return;
  const last = S.meta.sync;
  days = days || (last ? clamp(Math.ceil((Date.now() - last) / DAY) + 2, 3, 30) : 30);
  const windows = calWindows(days);
  Object.assign(SYNC, { busy: true, err: '', at: Date.now() });
  clearTimeout(SYNC.timer);
  SYNC.timer = setTimeout(() => { if (SYNC.busy) { SYNC.busy = false; SYNC.err = 'Health Connect did not answer. Pull down to try again.'; renderSoft(); } }, SYNC_WAIT);
  nat('hcRead', JSON.stringify({ days, windows }));
  paintSync();
}
// Reading the last few days costs well under a second, so the app reads again whenever it comes back to the front
// after two minutes, and every five minutes while it stays open on screen. The watch's app (Zepp or Gadgetbridge)
// only passes data to Health Connect when it syncs with the watch, so after "Open Zepp" the next return reads at once,
// and again a little later, because the watch app writes to Health Connect a few seconds after its own sync.
function autoSync(force) {
  if (!NATIVE || !SYNC.status?.granted?.length) return;
  if (force || !S.meta.sync || Date.now() - S.meta.sync > 2 * 6e4) syncNow();
}
// The watch's own app: the one that last passed data to Health Connect, else whichever is on this phone.
function watchApp() {
  const w = wornWatch();
  if (w === 'Gadgetbridge' || w === 'Zepp') return w;
  return APP?.gb && !APP?.zepp ? 'Gadgetbridge' : 'Zepp';
}
const watchAppHere = () => !!(watchApp() === 'Gadgetbridge' ? APP?.gb : APP?.zepp);
function openZepp() { SYNC.zepp = Date.now(); nat(watchApp() === 'Gadgetbridge' ? 'openGadgetbridge' : 'openZepp'); }
function zeppBack() {
  if (!SYNC.zepp || Date.now() - SYNC.zepp > 30 * 6e4) return false;
  SYNC.zepp = 0;
  autoSync(true);
  setTimeout(() => { if (!document.hidden) autoSync(true); }, 25000);
  return true;
}
if (NATIVE) setInterval(() => { if (!document.hidden && !SYNC.busy && S.meta.sync && Date.now() - S.meta.sync > 5 * 6e4) syncNow(3); }, 30000);
// Weigh-ins you typed (or that came from openGym or an import) are written to Health Connect, so a scale app, another
// fitness app or another phone reading Health Connect sees them. Health Connect has no record type for a waist, so
// waists stay in this app (and its backup). Only your own entries are written, never ones that came from Health
// Connect; each day is one record, keyed by the day, so a change replaces it and a deletion takes it back. What was
// written is remembered (meta.hcw), and only differences are sent, a few seconds after a save.
const HCW = { t: 0, busy: false, want: null, last: null };
function hcwDiff() {
  const want = {}, had = S.meta.hcw || {}, put = [], del = [];
  for (const [k, v] of Object.entries(S.weights)) if (S.manual.weights[k] && v != null && Number.isFinite(+v)) want[k] = +v;
  for (const k of Object.keys(want).sort()) if (had[k] !== want[k]) put.push({ k, kg: want[k], t: k === todayKey() ? Date.now() : new Date(k + 'T07:00').getTime() });
  for (const k of Object.keys(had)) if (!(k in want)) del.push(k);
  return { want, put: put.slice(-400), del: del.slice(0, 400) };
}
function hcwSoon() { if (!NATIVE || S.settings.hcWrite === 'off') return; clearTimeout(HCW.t); HCW.t = setTimeout(hcwPush, 3000); }
function hcwPush() {
  if (!NATIVE || S.settings.hcWrite === 'off' || HCW.busy || SYNC.status?.sdk !== 'ok') return;
  const D = hcwDiff();
  if (!D.put.length && !D.del.length) return;
  HCW.busy = true; HCW.want = D.want;
  if (nat('hcWriteWeights', JSON.stringify({ put: D.put, del: D.del })) === null) HCW.busy = false;
}
NEV['hc-write'] = R => {
  HCW.busy = false; HCW.last = R;
  if (!R) return;
  const had = Object.assign({}, S.meta.hcw || {});
  for (const k of R.put || []) if (HCW.want && k in HCW.want) had[k] = HCW.want[k];
  for (const k of R.del || []) delete had[k];
  S.meta.hcw = had;
  // Written: remembered (save() comes back here only if something is still different).
  if ((R.put || []).length || (R.del || []).length) save();
  renderSoft();
};
NEV['hc-status'] = st => { SYNC.status = st; autoSync(); watchSync(); hcwSoon(); renderSoft(); };
NEV['hc-data'] = P => {
  SYNC.busy = SYNC.back = false; clearTimeout(SYNC.timer);
  if (SYNC.again) { SYNC.again = false; setTimeout(() => syncNow(), 0); }
  if (P && !P.error && DATE.test(P.to) && P.to < todayKey()) return backIn(P);
  if (!P || P.error) SYNC.err = P?.error || 'Health Connect did not answer.';
  else {
    SYNC.got = mergeSync(P); S.meta.sync = Date.now();
    // Kept with the data, so the app can always say how old the newest watch data is, not just when it last asked.
    const f = cleanFresh(Object.assign({}, obj(P.fresh) || {}, { read: num(P.read, 1e12, 1e13) || Date.now(), err: Array.isArray(P.errors) ? P.errors : [] }));
    if (f) S.meta.fresh = f;
    readAgainOnce();
    save();
    widgetPush();
    setTimeout(backStep, 1500);
  }
  renderSoft();
};
// ---------- asking the watch ----------
// Gadgetbridge passes data to Health Connect only after it has fetched from the watch, so opening Health asks it to
// fetch (WatchSync.kt), and Health Connect is read again when it says it has. Asked at most every 10 minutes by itself
// and once a minute by hand. No answer in 90 seconds: its Intent API is off, or the watch is out of reach, and Sources
// says so (watchAskLine). Zepp has no such request.
const WS = { at: 0, ok: 0, t: 0 };
function watchSync(byHand) {
  if (!NATIVE || typeof NATIVE.watchSync !== 'function' || !APP?.gb || watchApp() !== 'Gadgetbridge') return;
  if (Date.now() - WS.at < (byHand ? 6e4 : 6e5)) return;
  WS.at = Date.now(); nat('watchSync');
  clearTimeout(WS.t); WS.t = setTimeout(renderSoft, 91000);
}
NEV['watch-sync'] = () => {
  WS.ok = Date.now(); clearTimeout(WS.t);
  // Gadgetbridge writes to Health Connect a few seconds after its fetch; a slow write is caught by the second read.
  for (const ms of [3000, 25000]) setTimeout(() => { if (!document.hidden) autoSync(true); }, ms);
  renderSoft();
};
function watchAskLine() {
  if (!NATIVE || typeof NATIVE.watchSync !== 'function' || !APP?.gb) return '';
  const on = 'In Gadgetbridge: Settings › Developer options › Intent API, allow activity sync';
  if (WS.ok && WS.ok >= WS.at) return `Your watch was fetched ${ago(WS.ok)}, asked by Health.`;
  if (WS.at && Date.now() - WS.at < 9e4) return 'Asking Gadgetbridge to fetch from your watch…';
  return WS.at ? `Gadgetbridge did not answer. ${on}, and keep the watch in range.` : `${on}, and Health fetches from your watch each time you open it.`;
}
// ---------- read again once, after a change in how the watch is read ----------
// From 3.393 overnight HRV and breathing come from the main sleep, not the whole day, and the phone's steps stand where
// the watch missed walks. History read before that is walked through once more so a baseline never mixes the two.
function readAgainOnce() {
  try { if (localStorage.getItem('health.v1.reread') === '1') return; localStorage.setItem('health.v1.reread', '1'); } catch (e) { return logError(e); }
  for (const k of Object.keys(S.stb)) {
    const v = S.manual.steps[k] || S.gone?.steps?.[k] ? null : stepPick(k);
    if (v != null && v > (S.steps[k] || 0)) S.steps[k] = v;
  }
  if (S.meta.back) S.meta.back = { to: todayKey(), empty: 0, done: false, at: Date.now() };
}
// ---------- reading back through history ----------
// A sync reads the last few days. After it, the app walks back through everything Health Connect holds, 90 days at a
// time, one chunk after each sync, until two chunks in a row come back empty (with the history permission Health
// Connect holds data from before the app was allowed; without it, only the 30 days before). Days already here keep
// what you typed; the rest is merged exactly as a sync merges it.
const BACK_DAYS = 90;
function backStep() {
  if (!NATIVE || SYNC.busy || !SYNC.status?.granted?.length) return;
  const B = S.meta.back;
  if (B?.done) return;
  const oldest = B?.to ? shift(B.to, -1) : shift(todayKey(), -30);
  const end = gapDays(oldest, todayKey());
  if (end > 3650) { S.meta.back = { ...B, done: true }; return save(); }
  Object.assign(SYNC, { busy: true, back: true, err: '', at: Date.now() });
  clearTimeout(SYNC.timer);
  SYNC.timer = setTimeout(() => { if (SYNC.busy) SYNC.busy = SYNC.back = false; }, SYNC_WAIT * 2);
  nat('hcRead', JSON.stringify({ days: BACK_DAYS, end, windows: [] }));
}
function backIn(P) {
  const got = mergeSync(P, true), empty = got.days || got.workouts ? 0 : (S.meta.back?.empty || 0) + 1;
  S.meta.back = { to: P.from, empty, done: empty >= 2, at: Date.now() };
  save();
  renderSoft();
  if (!S.meta.back.done) setTimeout(() => { if (!document.hidden) backStep(); }, 3000);
}
// ---------- read while the app was closed ----------
// Where Health Connect allows it, the app reads it about once an hour in the background (HcSync.kt); each read waits
// in a queue until the page opens, then is merged here exactly as a sync is, oldest first. The newest freshness wins.
const BG = { last: 0, n: 0 };
function hcBgIn() {
  if (!NATIVE || typeof NATIVE.hcBgTake !== 'function') return 0;
  const info = parse(nat('hcBgInfo')) || {};
  BG.last = num(info.last, 1e12, 1e13) || BG.last; BG.err = str(info.failed, 200);
  const list = parse(nat('hcBgTake'));
  if (!Array.isArray(list) || !list.length) return 0;
  let n = 0;
  for (const P of list) {
    if (!obj(P) || P.error || !DATE.test(P.to)) continue;
    mergeSync(P); n++;
    const read = num(P.read, 1e12, 1e13);
    if (read && read > (S.meta.fresh?.read || 0)) {
      const f = cleanFresh(Object.assign({}, obj(P.fresh) || {}, { read, err: Array.isArray(P.errors) ? P.errors : [] }));
      if (f) S.meta.fresh = f;
    }
    if (read && read > (S.meta.sync || 0)) S.meta.sync = read;
  }
  BG.n = n;
  if (n) save();
  return n;
}
NEV.resume = () => { sheetSettle(); batteryFreeAt = 0; rollDay(); if (hcBgIn()) widgetPush(); strapAuto(); if (!zeppBack()) autoSync(); watchSync(); autoBackup(); ogAuto(); devInfo(); devScan(); actIn(); renderSoft(); };
NEV.pause = () => { HR.autoAt = 0; if (QUICK.on) quickClose(); PEEK.cancel?.(); remindPlan(); flushMirror(); widgetPush(); devWrite(); vaultHandover(); };
NEV.handover = r => { if (r) handoverIn(r); };
// The home-screen widget (TodayWidget.kt) shows today's three rings and the kcal left. The page hands it plain
// values when the app goes to the background and after each sync; the widget does no sums of its own.
// The HRV widget (HrvWidget.kt): 28 mornings, the 7-day average under each, and the usual range. Only real
// checks: a morning without one is left empty, never filled in.
function hrvWidgetData() {
  const days = range(28), V = hrvState(), last = Object.keys(S.hrv).sort().pop();
  const pts = days.map(k => { const s = hrvState(k); return { v: S.hrv[k]?.rmssd ?? null, r: s.roll ?? null }; });
  const stale = last && gapDays(last, todayKey()) > 3;
  const line = !last ? 'No morning checks yet' : V.need ? `${plural(V.need, 'more morning')} to set ${RANGE}` : !V.state ? 'Three checks in a week give the average'
    : `${V.state === 'normal' ? 'Inside' : V.state === 'low' ? 'Below' : 'Above'} ${RANGE} of ${Math.round(V.lo)}–${Math.round(V.hi)} ms${stale ? ` · last check ${dateLabel(last)}` : ''}`;
  return { day: todayKey(), roll: V.roll ? Math.round(V.roll) : null, lo: V.lo ?? null, hi: V.hi ?? null, state: V.state || null, pts, line };
}
function widgetPush() {
  if (!NATIVE || typeof NATIVE.widget !== 'function') return;
  // Figures remembered from before midnight must not reach the widget as today's.
  if (typeof memoDay !== 'undefined' && memoDay !== todayKey()) memo.clear();
  try { nat('widget', JSON.stringify(widgetData())); } catch (e) { logError(e); }
  if (typeof NATIVE.widgetHrv === 'function') try { nat('widgetHrv', JSON.stringify(hrvWidgetData())); } catch (e) { logError(e); }
}
// ---------- how fresh the watch data really is ----------
// The newest moment any record from the watch app was written into Health Connect. That, not when this app last
// read, says whether the watch's data has come through yet.
function watchWrote() {
  const F = S.meta.fresh;
  if (!F) return null;
  let best = null;
  const W = wornWatch();
  for (const [k, x] of Object.entries(F.k)) if (x.w && (!W || appLabel(x.src) === W) && (!best || x.w > best.w)) best = { k, ...x };
  return best;
}
// Plain words for the freshness of each stream: "steps up to 14:05", "last night", "heart rate up to 13:58".
function freshParts() {
  const F = S.meta.fresh;
  if (!F) return [];
  const t = ms => { const d = new Date(ms), k = dk(d), h = hm(d.getHours() * 60 + d.getMinutes()); return k === todayKey() ? h : `${dateLabel(k)} ${h}`; };
  const out = [];
  if (F.k.steps?.e) out.push(`steps to ${t(F.k.steps.e)}`);
  if (F.k.heart?.e) out.push(`heart rate to ${t(F.k.heart.e)}`);
  if (F.k.sleep?.e) { const k = dk(new Date(F.k.sleep.e)); out.push(k === todayKey() ? 'last night in' : `sleep to ${dateLabel(k)}`); }
  return out;
}
// The watch app has passed nothing new for a while, during waking hours: worth saying, with the way to fix it.
function watchLagging() {
  const W = watchWrote(), h = new Date().getHours();
  return !!W && h >= 8 && h < 23 && Date.now() - W.w > 3 * 36e5;
}
// Update the sync line in place, so a sync never steals focus from a field being typed in.
function paintSync() { const el = $('#syncline'); if (el) el.outerHTML = syncLine(); }

// One merge for every outside source: Health Connect, a Zepp export, or the old sync app.
// Days you typed by hand are never overwritten; clearing your entry hands the day back to the watch.
function mergeSync(P, back = false) {
  const today = todayKey(), got = { days: 0, steps: 0, sleep: 0, rhr: 0, weight: 0, workouts: 0, pairs: 0 };
  let last = S.meta.watch || '';
  const days = obj(P.days) || {}, G = S.gone, no = (s, k) => !!G[s]?.[k];
  for (const k of Object.keys(days).slice(0, 400)) {
    const d = obj(days[k]);
    if (!DATE.test(k) || k > today || !d) continue;
    let any = false;
    // Each source's own count, kept, and the day's count picked from them (stepPick, model.js).
    const sb = obj(d.sb) ? Object.fromEntries(Object.entries(d.sb).slice(0, 8).map(([a, v]) => [srcKey(str(a, 40).trim()), reading(v)]).filter(([a, v]) => a && v != null && v >= 1).map(([a, v]) => [a, Math.round(v)])) : null;
    if (sb && Object.keys(sb).length && !no('steps', k)) S.stb[k] = Object.assign({}, S.stb[k], sb);
    const st0 = reading(d.st), st = st0 == null ? null : stepPick(k, S.stb[k], Math.round(st0));
    if (st != null) { any = true; got.steps++; if (!S.manual.steps[k] && !no('steps', k)) S.steps[k] = Math.round(st); }
    const sx = cleanSleepx(d.sl), tot = sx ? sx.d + sx.l + sx.r + (sx.nap || 0) : 0;
    if (sx && tot >= 30 && tot <= 1440) { any = true; got.sleep++; if (!no('sleepx', k)) S.sleepx[k] = sx; if (!S.manual.sleep[k] && !no('sleep', k)) S.sleep[k] = Math.round(tot / 6) / 10; }
    const rh = reading(d.rh ?? d.rp);
    if (rh != null) { any = true; got.rhr++; if (!no('rhr', k)) S.rhr[k] = Math.round(rh); }
    const w = reading(d.wt);
    if (w != null) { got.weight++; if (!S.manual.weights[k] && !no('weights', k)) S.weights[k] = r1(w); }
    // Minutes worn, from the day's 5-minute heart rate, kept after the curve itself is let go at 45 days.
    const wm = d.wm ?? (Array.isArray(d.hd) && d.hd.length === 288 ? wornMin(d.hd.map(v => num(v, 25, 230) || 0)) : null);
    const x = cleanWx(Object.assign({}, d, { rp: d.rh == null && d.rp != null, wm }));
    // Reading back adds to a day; what a file brought that Health Connect does not have stays.
    if (x && !no('wx', k)) S.wx[k] = back ? Object.assign({}, S.wx[k], x) : x;
    // The day's heart rate in 5-minute steps, for the 24-hour curve.
    if (Array.isArray(d.hd) && d.hd.length === 288 && !no('hrd', k)) { const h = d.hd.map(v => Math.round(num(v, 25, 230) || 0)); if (h.filter(Boolean).length >= 12) S.hrd[k] = h; }
    // The watch's steps hour by hour, for the day's timeline.
    if (Array.isArray(d.sh) && d.sh.length === 24 && !no('sth', k)) { const h = d.sh.map(v => Math.round(num(v, 0, 30000) || 0)); if (h.some(Boolean)) S.sth[k] = h; }
    if (any) { got.days++; if (k > last) last = k; }
  }
  // Workouts: the synced range is replaced as a whole, so a workout deleted in Zepp disappears here too. Reading back
  // through history only fills days that have none, so workouts from an imported file are never taken away.
  if (Array.isArray(P.ex) && DATE.test(P.from)) {
    const by = {};
    for (const e of P.ex.slice(0, 600)) { const c = cleanEx(e); if (c && !no('ex', String(c.s))) (by[dk(new Date(c.s))] ||= []).push(c); }
    const to = DATE.test(P.to) && P.to < today ? P.to : today;
    for (let k = P.from; k <= to; k = shift(k, 1)) { if (by[k]) { if (!(back && S.ex[k]?.length)) { S.ex[k] = by[k].slice(0, 20); got.workouts += by[k].length; } } else if (!back) delete S.ex[k]; }
  }
  if (Array.isArray(P.win)) for (const w of P.win.slice(0, 4000)) {
    const s = num(w?.s, 1e12, 1e13), e = num(w?.e, 1e12, 1e13), a = num(w?.a, 30, 230), n = num(w?.n, 1, 1e6);
    // What each window was asked for: a whole session (the pair), a resting pair's minutes, or one minute of a session.
    const q = e != null && WINQ.get(`${Math.round(s)}-${Math.round(e)}`);
    // The watch's data reaches past a resting pair's minutes but holds too few readings in them: kept as a count, so
    // the pair says why it has no watch value instead of waiting for one that will never come.
    if (w?.few === true && q?.k === 'rest' && S.calr[q.ws] && !S.calr[q.ws].h) { S.calr[q.ws].hn = num(w.n, 0, 1e6) ?? 0; continue; }
    if (s == null || a == null || n == null) continue;
    if (q?.k === 'rest') { if (S.calr[q.ws]) { S.calr[q.ws].h = { a: r1(a), n }; got.pairs++; } }
    else if (q?.k === 'min') (S.wmin[q.t] ||= Array(q.len).fill(null))[q.i] = r1(a);
    else { S.pairs[String(Math.round(s))] = { a: r1(a), n }; got.pairs++; }
  }
  S.meta.watch = last || null;
  // Only the last 45 days of 24-hour curves are kept: they are for looking at days, not for long trends.
  for (const k of Object.keys(S.hrd)) if (gapDays(k, today) > 45) delete S.hrd[k];
  for (const k of Object.keys(S.sth)) if (gapDays(k, today) > 45) delete S.sth[k];
  return got;
}

// ---------- files, sharing and backup ----------
function saveText(name, text, mime = 'application/json') {
  if (NATIVE) return nat('saveFile', name, mime, text);
  const blob = new Blob([text], { type: mime }), url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return blob;
}
NEV['file-saved'] = r => {
  // An export of your data, read back and compared by Files.kt, counts as a checked backup.
  if (r?.ok && /^health-.*\.json$/.test(r.name || '') && r.sum) bkDone(r.verified === true, 'a file', r.sum);
  toast(r?.ok ? `Saved ${r.name || ''}${r.verified === false ? ', but it did not read back the same' : ''}`.trim() : r?.msg || 'Not saved');
};
function shareText(title, text) {
  if (NATIVE) return nat('share', title, text);
  if (navigator.share) return navigator.share({ title, text }).catch(() => {}); // rejects when you close the share sheet
  navigator.clipboard?.writeText(text).then(() => toast('Copied to clipboard'), () => toast('Could not copy'));
}
// The app writes a copy of everything to a folder you choose, once a day. It survives uninstalling the app.
const BACKUP = { folder: null };
function backupInfo() { if (NATIVE) BACKUP.folder = parse(nat('backupStatus'))?.folder || null; }
// Each backup is read back by Files.kt and compared with the checksum sent with it before it counts (safe.js).
function autoBackup(force) {
  if (!NATIVE || !BACKUP.folder || (!force && S.meta.backup === todayKey())) return;
  const text = backupText();
  nat('backupWrite', text, !!force, bkSum(text));
}
NEV.backup = r => {
  if (r?.folder !== undefined) BACKUP.folder = r.folder;
  if (r?.written) {
    S.meta.backup = todayKey(); bkDone(r.verified === true, r.folder || BACKUP.folder || 'the backup folder', r.sum);
    if (r.manual) toast(r.verified ? 'Backed up and checked' : 'Backed up, but it did not read back the same. Try again.');
  }
  if (r?.msg) toast(r.msg);
  if (r?.picked) { S.meta.welcomed = true; save(); autoBackup(true); }
  renderSoft();
};

// ---------- pull to refresh: everything that can be fetched, at once ----------
// Health Connect, openGym's folder and the daily backup, then one line saying what actually came in.
const REFRESH = { on: false, t: 0, before: null };
function dataCounts() {
  const n = o => Object.keys(o).length;
  return { nights: n(S.sleep), steps: n(S.steps), hr: n(S.rhr), workouts: Object.values(S.ex).reduce((a, x) => a + x.length, 0), lifts: n(S.lifts), weights: n(S.weights) };
}
function refreshLine(a, b) {
  const d = k => b[k] - a[k];
  const parts = [d('nights') > 0 && plural(d('nights'), 'night'), d('steps') > 0 && plural(d('steps'), 'day') + ' of steps', d('workouts') > 0 && plural(d('workouts'), 'workout'),
    d('lifts') > 0 && plural(d('lifts'), 'lifting session'), d('weights') > 0 && plural(d('weights'), 'weigh-in')].filter(Boolean);
  if (SYNC.err) return SYNC.err;
  return parts.length ? `New: ${parts.join(', ')}` : NATIVE ? `Up to date${S.meta.sync ? ` · synced ${ago(S.meta.sync)}` : ''}` : 'Up to date. In Chrome, everything here is already on this phone.';
}
const REFRESH_WAIT = 5000;
function refreshAll() {
  if (REFRESH.on) return;
  Object.assign(REFRESH, { on: true, t: Date.now(), before: dataCounts(), snap: chgSnap() });
  rollDay();
  ptrSpin(true);
  if (NATIVE) {
    SYNC.err = '';
    if (SYNC.status?.granted?.length) syncNow(); else hcCheck();
    ogAuto(true); autoBackup(); devScan();
  }
  const finish = () => {
    // Waits for what this pull started, a few seconds at most: anything slower shows up on its own when it lands.
    const busy = NATIVE && ((SYNC.busy && !SYNC.back) || SYNC.again || OGF.busy || DEV.busy);
    if (busy && Date.now() - REFRESH.t < REFRESH_WAIT) return setTimeout(finish, 150);
    REFRESH.on = false; render();
    const line = busy ? 'Still syncing. New data shows up as it arrives.' : refreshLine(REFRESH.before, dataCounts());
    buzz(SYNC.err ? 'warn' : 'ok');
    // Pulled on a screen the shell draws: the page's indicator and strip are under it, so the shell says it.
    if (SHELL.drawn) { ptrSpin(false); toast(busy || SYNC.err ? line : refreshShort(REFRESH.before, dataCounts()), 2600); return; }
    // Something came in: a strip of it, each a tap from where it is shown (flow.js). Otherwise one line says so.
    if (!busy && !SYNC.err && chgShow(REFRESH.snap)) return;
    // The pull indicator says it in place when it is short; anything longer (an error, still syncing) is a toast.
    const short = busy || SYNC.err || typeof ptrDone !== 'function' ? '' : refreshShort(REFRESH.before, dataCounts());
    if (!(short && ptrDone(short, true))) { ptrSpin(false); toast(line, 3200); }
  };
  setTimeout(finish, 650);
}

// ---------- reminders on the phone ----------
// The app works out what is due over the next week and hands the phone a list of notifications; each time it is
// opened or left, the list is worked out again, so a check already done today is not reminded about.
function remindItems() {
  const s = S.settings, out = [], now = Date.now(), at = (k, t) => Date.parse(`${k}T${t}`);
  // A strap that is paired is reminded about even when its last check is old: a lapse is when it helps most.
  const strap = strapState().owned, MC = factOf('morningCheck');
  for (const k of range(8, shift(todayKey(), 7))) {
    const today = k === todayKey();
    if (s.remAm !== 'off') {
      const hrv = strap && !(today && S.hrv[k]), wt = !(today && S.weights[k] != null);
      // The weight can be typed into the notification itself (Remind.kt).
      if (hrv || wt) out.push({ id: 'am' + k, at: at(k, s.remAm), title: hrv ? 'Morning check' : 'Weigh in',
        text: hrv ? `Before getting up: wet the H9, two minutes lying still.${wt ? ' Then weigh in.' : ''}${MC.lapsed && MC.value ? ` It has been ${plural(MC.value, 'day')}.` : ''}` : 'After the toilet, before food or water.', hash: hrv ? 'recovery' : 'today',
        ...(wt ? { act: 'weight', k } : {}) });
    }
    if (s.remWk !== 'off' && new Date(k + 'T12:00').getDay() === +s.remWk) {
      const last = Object.keys(S.waist).sort().pop();
      if (!last || gapDays(last, k) >= 6) out.push({ id: 'wk' + k, at: at(k, s.remAm !== 'off' ? s.remAm : '08:00') + 15 * 6e4, title: 'Waist, once a week', text: 'Midway between the lowest rib and the hip bone, after breathing out.', hash: 'today' });
    }
    if (s.remPm !== 'off' && !(today && mainMeals(k) >= 3)) {
      const t = today ? totals(k) : null, again = breakfastAgain(k);
      out.push({ id: 'pm' + k, at: at(k, s.remPm), title: 'Food log', text: t && t.n ? `${fmt(t.k)} kcal and ${Math.round(t.p)} g protein logged today. Anything missing?` : 'Log today’s meals while you remember them: whole days are what the burn estimate learns from.', hash: 'today',
        ...again });
    }
  }
  return out.filter(x => x.at > now + 6e4).slice(0, 24);
}
// "Same breakfast as yesterday" on the food-log reminder of day k: offered when k has no breakfast yet and the day
// before has one that is already known (today's reminder, or tomorrow's once today's breakfast is in).
function breakfastAgain(k) {
  const y = shift(k, -1), was = (S.food[y] || []).filter(e => e.m === 'breakfast');
  if (!was.length || (S.food[k] || []).some(e => e.m === 'breakfast')) return {};
  return { act: 'meal', k, from: y, label: str(was.map(e => e.n.replace(/ \(.*| \/.*/, '')).join(', '), 60) };
}
// Today's reminders no longer needed: told to the other device through the sync folder, which clears them there.
// The same tests as remindItems(), the other way round.
function remindDone(k = todayKey()) {
  const out = [], wk = Object.keys(S.waist).sort().pop();
  if (S.weights[k] != null && !(strapState().owned && !S.hrv[k])) out.push('am' + k);
  if (wk && gapDays(wk, k) < 6) out.push('wk' + k);
  if (mainMeals(k) >= 3) out.push('pm' + k);
  return out;
}
function remindPlan() { if (NATIVE && typeof NATIVE.remind === 'function') nat('remind', JSON.stringify({ items: remindItems(), done: remindDone() })); }
function remindOn() { return ['remAm', 'remWk', 'remPm'].some(k => S.settings[k] !== 'off'); }
const REMIND = { allowed: null };
function remindStatus() { if (NATIVE && typeof NATIVE.remindAllowed === 'function') REMIND.allowed = nat('remindAllowed') === true; }
NEV.remind = r => { REMIND.allowed = !!r?.allowed; if (!REMIND.allowed) toast('Notifications are off for Health in the phone’s settings', 5000); remindPlan(); renderSoft(); };

// ---------- answers given from a notification ----------
// A weight typed into the weigh-in reminder, or the same breakfast as yesterday from the food-log reminder, while the
// app was closed: each waits in the app's queue (Acts.kt) and is taken in here once. The ids applied are kept in the
// data (meta.acts) and saved to the disk before the queue is told to drop them, so an answer is never lost (a crash
// leaves it queued) and never applied twice (a queued one already applied is skipped). With a sync folder, answers
// wait for the first look in the folder, so a weight typed on the other device since is seen before this one is.
function actApply(a, today = todayKey()) {
  const k = DATE.test(a.k) && a.k <= today ? a.k : null;
  if (!k) return null;
  if (a.kind === 'weight') {
    const w = num(a.kg, 30, 300);
    if (w == null) return null;
    // A weigh-in you typed for that day already (here, or on the other device) stays: say so instead.
    if (S.manual.weights[k] && S.weights[k] != null) return `Kept ${kg(S.weights[k])} kg already logged`;
    setManual('weights', k, r1(w));
    return `${kg(r1(w))} kg for ${k === today ? 'today' : dateLabel(k)}`;
  }
  if (a.kind === 'meal') {
    const was = DATE.test(a.from) ? (S.food[a.from] || []).filter(e => e.m === 'breakfast') : [];
    if ((S.food[k] || []).some(e => e.m === 'breakfast')) return 'Breakfast was already logged';
    if (!was.length) return 'Yesterday’s breakfast is gone, so nothing was added';
    const t0 = num(a.t, 1e12, 1e13) || Date.now();
    // Each copy's time comes from the answer, so the same answer can never add a second copy anywhere.
    (S.food[k] ||= []).push(...was.map((e, i) => cleanFood({ ...e, t: t0 + i }, true)).filter(Boolean));
    return `Breakfast: ${plural(was.length, 'food')} as yesterday`;
  }
  return null;
}
// wait: held until the first look in the sync folder. took: the answers applied last time, so undoing the sync
// they came in with puts them back.
const ACTS = { wait: false, took: [] };
function actTake(list) {
  const seen = S.meta.acts, lines = [];
  for (const a of list) {
    const id = obj(a) && str(a.id, 40);
    if (!id || seen[id]) continue;
    seen[id] = Date.now();
    const line = actApply(a);
    if (line) { lines.push(line); ACTS.took.push(a); }
  }
  return lines;
}
function actIn() {
  if (!NATIVE || typeof NATIVE.actPeek !== 'function') return 0;
  if (typeof DEV !== 'undefined' && DEV.folder && DEV.busy) { ACTS.wait = true; return 0; }
  ACTS.wait = false;
  const list = parse(nat('actPeek'));
  if (!Array.isArray(list) || !list.length) return 0;
  ACTS.took = [];
  const ids = list.slice(0, 40).map(a => obj(a) && str(a.id, 40)).filter(Boolean), lines = actTake(list.slice(0, 40));
  save(); flushMirror();
  nat('actAck', JSON.stringify(ids));
  if (lines.length) { remindPlan(); toast(`From the reminder: ${lines.join(' · ')}`, 5000); }
  return lines.length;
}
NEV.acts = () => { if (actIn()) renderSoft(); };

// ---------- the morning check's result, when the screen is off ----------
// A check run with the screen off ends with one notification: the day's verdict in the words Today uses (words.js),
// or why nothing was saved. With the app on screen the result card says it already.
function checkNotify(ok, k, why = '') {
  if (!NATIVE || typeof NATIVE.notifyNow !== 'function' || !document.hidden) return false;
  if (!ok) { nat('notifyNow', 'check' + k, 'Morning check not saved', str(why, 200), 'recovery'); return true; }
  const R = readiness(k), x = S.hrv[k], [act, more] = VERDICT_DO[R.level];
  nat('notifyNow', 'check' + k, `${VERDICT_WORD[R.level]}: ${act.charAt(0).toLowerCase()}${act.slice(1)}`, `${x ? `HRV ${r1(x.rmssd)} ms. ` : ''}${more}`, 'recovery');
  return true;
}
NEV.shortcut = r => { if (['food', 'weigh', 'check'].includes(r?.to)) shortcut(r.to); };
NEV.goto = r => { if (r?.hash && /^[a-z-]+$/.test(r.hash)) location.hash = r.hash; };

// ---------- moving data from Chrome into the app ----------
function b64url(buf) { let s = ''; const b = new Uint8Array(buf); for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function unb64url(s) { const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(bin, c => c.charCodeAt(0)); }
async function moveToApp() {
  try {
    const gz = await new Response(new Blob([JSON.stringify(S)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
    const d = b64url(gz);
    if (d.length > 450000) return toast('Too much to hand over in one step. Export here, then Import inside the app.', 5000);
    location.href = `intent://import?d=${d}#Intent;scheme=app.health;package=app.health.personal;S.browser_fallback_url=${encodeURIComponent(APK)};end`;
  } catch (e) { toast('This browser cannot hand over data. Export here, then Import inside the app.', 5000); }
}
// The app received data handed over from Chrome. Nothing is replaced until you confirm.
NEV.import = async r => {
  try {
    const raw = await new Response(new Blob([unb64url(r.d)]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
    const data = JSON.parse(raw);
    if (!obj(data) || !data.profile) throw new Error('bad');
    pending = { type: 'import', data: sanitize(data), from: 'Chrome' };
    render();
  } catch (e) { toast('The handed-over data could not be read. Use Export and Import instead.', 5000); }
};
function importSummary(D) {
  const n = o => Object.keys(o).length;
  return `${plural(n(D.food), 'day')} of food, ${plural(n(D.weights), 'weigh-in')}, ${plural(n(D.lifts), 'lifting session')}, ${plural(n(D.hrv), 'morning check')}`;
}

function countDays(days) {
  const c = { steps: 0, sleep: 0, hr: 0 };
  for (const d of Object.values(days)) { if (d.st != null) c.steps++; if (d.sl) c.sleep++; if (d.rp != null || d.rh != null) c.hr++; }
  return c;
}
// ---------- the native shell ----------
// The Android app draws the tab bar and Today itself, in Compose (android/app/src/main/java/app/health/Shell.kt). The
// page still works every figure out and hands the shell plain values after each drawing, ready to show: the shell does
// no sums of its own until the engine moves to Kotlin. A tap there comes back as an act, run here exactly as the same
// tap on the page would run, so there is one way each thing is done.
const SHELL = { on: !!(NATIVE && typeof NATIVE.shell === 'function'), last: '', queued: false, wrapped: false, toastFn: null, drawn: false, find: 0 };
if (SHELL.on) document.documentElement.classList.add('nshell');
const plainText = s => String(s ?? '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
// A card's link or act ('href="#x"', 'data-act="addto" data-m="lunch"') as data the shell can send back.
function shellGo(at) {
  const o = {};
  String(at || '').replace(/([a-z-]+)="([^"]*)"/g, (_, a, v) => { o[a] = v; return ''; });
  if (o.href) return { href: o.href };
  const d = {};
  for (const [a, v] of Object.entries(o)) if (a.startsWith('data-') && a !== 'data-act') d[a.slice(5)] = v;
  return o['data-act'] ? { act: o['data-act'], d } : null;
}
const colourOf = c => String(c || '').match(/--([a-z]+)/)?.[1] || 'accent';
function shellToday() {
  const k = todayKey(), h = new Date().getHours(), W = widgetData(k), T = targets(), N = nextAction(), M = T.model;
  const ser = series().filter(x => gapDays(x.k, k) < 30), w = S.weights[k], rate = M.rate ?? (T.slope != null ? T.slope * 7 : null);
  const A = activityWeek(), early = dataDays() < DATA_MIN, H = early ? [] : headline(), due = nextMeal();
  return {
    greet: h < 5 ? 'Late night' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening',
    date: dateLabel(k, { weekday: 'long', day: 'numeric', month: 'long' }),
    next: { id: N.id, c: colourOf(N.c), icon: N.icon, t: plainText(N.t), s: plainText(N.s), b: plainText(N.b), go: shellGo(N.at) },
    rec: W.rec, fuel: { ...W.fuel, eaten: Math.round(totals(k).k), target: T.kcal }, sleep: W.sleep, line2: W.line2,
    meals: MEALS.map(([m, l]) => { const t = totals(k, m); return { m, l, n: t.n || 0, k: Math.round(t.k), p: Math.round(t.p), due: m === due, icon: MEAL_IC[m] }; }),
    weight: { today: w != null ? r1(w) : null, trend: plainText(factText('weight')), rate: rate != null ? `${sign(rate, 2)} kg a week` : null, spark: ser.map(x => [gapDays(ser[0].k, x.k), Math.round(x.t * 100) / 100]), span: ser.length ? Math.max(1, gapDays(ser[0].k, k)) : 1 },
    steps: { v: S.steps[k] ?? null, goal: factOf('stepTarget').value, active: A.n ? Math.round(A.who) : null },
    insights: H.map(x => ({ t: plainText(x.t), c: colourOf({ food: '--fuel', heart: '--heart', sleep: '--sleep', body: '--body', move: '--move', train: '--move' }[x.dom]), href: x.href })),
    start: early ? { left: DATA_MIN - dataDays(), strap: strapInUse() } : null,
    pet: S.settings.pet !== 'off',
  };
}
// Food, drawn by the shell (android/app/src/main/java/app/health/Food.kt): the diary of the day being shown, as plain
// values. Every word and figure is the one the page's own Food would show (view-food.js), so the two never disagree.
// On a wide screen the page's Food (diary and adding side by side) stays.
const dcol = c => String(c).match(/--([a-z]+)/)?.[1] || 'track';
function shellFood() {
  if (typeof paneMeal === 'function' && paneMeal()) return null;
  const T = targets(), t = totals(day), now = todayKey(), isToday = day === now, y = shift(day, -1), ws = weekStart(day);
  const left = T.kcal - t.k, M = T.model;
  const carbRef = Math.max(50, (T.kcal - 4 * T.protein - 0.3 * T.kcal) / 4), fatRef = 0.3 * T.kcal / 9;
  const B = blockPlan(t.p, T.protein);
  // The card at the top: what is due, or what was just done (flow.js keeps the same state for the page's card).
  const N = DUE.food?.(), D = FLOW.show.food, done = D && D.until > Date.now() ? D.N : null, w = done && DONE_WORDS[done.id];
  const picks = N?.picks && isToday ? N.picks.map(x => ({ t: `+ ${x.n}${x.q === 1 ? '' : ` ×${qtxt(x.q)}`}`, s: `${x.p} g`, go: { act: 'q', d: { m: N.m, id: x.id, d: String(x.q) } } })) : [];
  const ym = nextMeal(), dupe = N && N.id === 'meal' && N.m === ym, yt = totals(y);
  return {
    k: day, isToday,
    title: isToday ? 'Today' : day === shift(now, -1) ? 'Yesterday' : dateLabel(day, { weekday: 'long' }),
    sub: `Food · ${dateLabel(day, { day: 'numeric', month: 'long' })}`, tl: `#day-${tlCompact(day)}`,
    prev: shift(day, -1), next: day < now ? shift(day, 1) : null,
    week: range(7, shift(ws, 6)).map(k => { const x = totals(k); return { k, w: weekday(k), n: +k.slice(8), f: x.n ? Math.min(1, x.k / T.kcal) : 0, c: dcol(dayColor(k, T)), on: k === day, today: k === now, fut: k > now, full: !!(S.food[k] && isComplete(k)) }; }),
    sum: {
      left: Math.abs(Math.round(left)), over: left < 0, eaten: Math.round(t.k), target: T.kcal, f: t.k / T.kcal,
      targetTxt: plainText(fact('kcal')), targetSure: plainText(sureOf('kcal')), burn: plainText(fact('burn') + burnSure(M, T.formula)), burnSure: plainText(sureOf('burn')),
      macs: [['Protein', 'pro', t.p, T.protein, T.protein], ['Carbs', 'carb', t.c, null, carbRef], ['Fat', 'fat', t.ft, null, fatRef], ['Fibre', 'fibre', t.fb, T.fibre, T.fibre]]
        .map(([l, c, v, of, ref]) => ({ l, c, v: Math.round(v), of, f: ref ? v / ref : 0 })),
      known: t.n && t.kn < t.k * 0.97 ? `Carbs and fat known for ${Math.round(t.kn / t.k * 100)}% of the day's energy.` : '',
      coach: plainText(coach(T, t)), open: fsumOpen(),
    },
    blocks: { slots: B.slots, full: B.full, part: B.part, at: B.at, crossed: B.crossed, p: Math.round(t.p), target: T.protein },
    due: done ? { done: true, c: dcol(done.c), t: typeof w === 'function' ? w(done.m) : w || 'Done', undo: !!FLOW.undo }
      : N ? { done: false, id: N.id, c: dcol(N.c), icon: N.icon, t: plainText(N.t), s: plainText(N.s || ''), b: plainText(N.b), go: shellGo(N.at), picks } : null,
    find: dupe ? null : { m: ym, l: `Find ${mealName(ym).toLowerCase()}` },
    copy: !t.n && yt.n && day <= now ? Math.round(yt.k) : null,
    meals: MEALS.map(([m, l]) => {
      const mt = totals(day, m), main = m !== 'snack', list = S.food[day] || [], my = totals(y, m), sk = main && !mt.n && mealSkipped(day, m);
      const chips = [];
      if (!sk) {
        const U = mt.n ? null : usualMeal(m, day), has = new Set(U?.items.map(e => e.id));
        if (U) chips.push({ t: usualMealWord(U), s: fmt(U.k), icon: 'copy', go: { act: 'copyusual', d: { m } } });
        if (!mt.n && my.n && Math.round(my.k) !== Math.round(U?.k ?? -1)) chips.push({ t: 'Yesterday’s', s: fmt(my.k), icon: 'copy', go: { act: 'copy', d: { m } } });
        for (const f of usualFor(m, 5).filter(f => !has.has(f.id)).slice(0, chips.length ? 1 : 2)) chips.push({ t: `+ ${f.n.replace(/ \(.*| \/.*/, '')}`, s: fmt(f.k), go: { act: 'q', d: { m, id: f.id, d: '1' } } });
        chips.splice(3);
      }
      if (main && !mt.n && day <= now) chips.push({ t: sk ? '✓ Skipped' : 'Skipped', s: '', on: sk, go: { act: 'skip', d: { m } } });
      return {
        m, l, icon: MEAL_IC[m], k: Math.round(mt.k), p: Math.round(mt.p), per: main ? T.perMeal : 0, pOk: main && mt.p >= T.perMeal * PM_OK, n: mt.n || 0,
        rows: list.map((e, i) => [e, i]).filter(([e]) => e.m === m).map(([e, i]) => ({ i, id: e.id, n: e.n, s: `${portion(e)} · ${r1(e.p * e.q)} g protein`, kc: Math.round(e.k * e.q), k1: e.k, p1: e.p, q: e.q, u: e.u })),
        chips, plate: list.filter(e => e.m === m).length >= 2,
      };
    }),
    again: day < now ? 'Add today' : 'Again',
    full: S.food[day] ? { done: isComplete(day), t: isComplete(day) ? 'Counts toward learning your burn.' : isToday && mealsMissing(day).length ? 'Still going: left out of your burn until each meal is logged or skipped.' : 'Looks incomplete, so it is left out of learning your burn.' } : null,
    split: t.n ? {
      per: T.perMeal,
      pbars: MEALS.filter(([m]) => m !== 'snack').map(([m, l]) => { const p = totals(day, m).p; return { l, p: Math.round(p), f: p / T.perMeal }; }),
      kcal: MEALS.filter(([m]) => totals(day, m).n).map(([m, l]) => ({ l, k: Math.round(totals(day, m).k), pct: Math.round(totals(day, m).k / t.k * 100) })),
    } : null,
    lines: shellFoodLines(),
  };
}
// The two rows under the day (protein at each meal over 14 days, food and your mornings), as plain text.
function shellFoodLines() {
  const out = [];
  try {
    const pl = proteinLineText(), hl = foodHrvText();
    if (pl) out.push({ t: 'Protein at each meal, 14 days', s: plainText(pl.s), href: '', icon: 'bolt', c: 'pro' });
    if (hl) out.push({ t: 'Food and your mornings', s: plainText(hl), href: '#review-links', icon: 'heart', c: 'heart' });
  } catch (e) { logError(e); }
  return out;
}
// Heart, drawn by the shell (android/app/src/main/java/app/health/Heart.kt): Recovery and Sleep as plain values,
// from the same figures and words the page's Heart is drawn from (view-recovery.js), so the two never disagree. Cardio,
// a morning check that is due or running, and a tablet's two columns stay the page's.
const noWhy = s => plainText(String(s ?? '').replace(/<a class="why"[^>]*>[\s\S]*?<\/a>/g, ''));
// A chart as its series: points by day index, the band, the goal, and the words for each day under the finger.
function shellChart({ days, dots = {}, line = {}, bars = {}, band = null, goal = null, zero = false, dp = 0, read = null, c = null, now = false }) {
  const val = x => typeof x === 'object' && x ? x.v : x, at = (o, f) => days.map((k, i) => Number.isFinite(val(o[k])) ? f(i, o[k]) : null).filter(Boolean);
  const D = at(dots, (i, x) => [i, val(x), x?.hollow ? 1 : 0]), L = at(line, (i, x) => [i, val(x)]), B = at(bars, (i, x) => [i, val(x), x?.cls || '']);
  if (D.length + L.length + B.length < 2) return null;
  const n = days.length, rd = read ? days.map(k => plainText(read(k) || '')) : null;
  return {
    n, x: [0, (n - 1) >> 1, n - 1].map(i => dateLabel(days[i])), dots: D, line: L, bars: B, band, goal, zero, dp, c, now,
    read: rd ? rd.map((t, i) => t || `${dateLabel(days[i])}: ${DASH}`) : null, last: rd ? rd.findLastIndex(Boolean) : -1,
  };
}
const shellWhy = (key, t) => (EVID[key] ? { t, href: `#why-${key}` } : null);
function shellDue(t) {
  const N = DUE[t]?.(), D = FLOW.show[t], done = D && D.until > Date.now() ? D.N : null, w = done && DONE_WORDS[done.id];
  return done ? { done: true, c: dcol(done.c), t: typeof w === 'function' ? w(done.m) : w || 'Done', undo: !!FLOW.undo }
    : N ? { done: false, id: N.id, c: dcol(N.c), icon: N.icon, t: plainText(N.t), s: plainText(N.s || ''), b: plainText(N.b), go: shellGo(N.at), picks: [] } : null;
}
// The strap as it is now, when Health Connect was last read, and what the strap last said: only the phone knows these.
function shellStrap() { return { on: HR.conn === 'on', rec: !!HR.mode, bpm: HR.bpm ?? null }; }
function shellSyncNow() {
  if (!NATIVE) return null;
  const st = SYNC.status, W = watchWrote();
  return { busy: !!SYNC.busy, bad: !!(SYNC.err || (st && st.sdk !== 'ok')), lag: watchLagging(), t: SYNC.busy ? 'Syncing' : !S.meta.sync ? 'Not synced' : (W ? ago(W.w) : ago(S.meta.sync)).replace(/ ago$/, '') };
}
function shellSaid() {
  return [HR.msg, HR.result?.type === 'morning' && !HR.result.ok && !S.hrv[todayKey()] ? HR.result.why : ''].filter(Boolean).map(x => `${plainText(x).replace(/\.$/, '')}.`).join(' ');
}
function shellHeart() {
  // The shell draws Heart and says what the strap last said in the hero; a morning check running is read off the page
  // and drawn above it (its circle and beats moving in the shell), and Cardio is the page's own cards, read off it.
  const L = typeof HR === 'undefined' ? {} : HR;
  if (WIDE.matches) return null;
  let cardio = null, am = null;
  if (SUB.recovery === 'cardio') { cardio = pgPart('recovery'); if (!cardio) return null; }
  else if (L.mode === 'morning') {
    const sec = [...($('#view')?.children || [])].find(x => x.querySelector('.mring'));
    am = sec ? pgRead({ children: [sec], innerHTML: sec.outerHTML }) : null;
    if (sec && !am) return null;
  }
  const H = hrProfile(), RS = recoveryScore(), R = RS.R, [head, sub] = VERDICT[R.level], k = todayKey(), O = RS.only;
  // The top of the hero: the ring, and what the number rests on.
  const note = factOf('recovery').note, rests = `${plainText(sureOf('verdict'))}.${O && RS.score == null ? ` ${O.label} ${O.val}, ${O.word}.` : ''}${note ? ` ${plainText(note)}` : ''}`;
  const hero = {
    level: R.level, zone: plainText(fact('verdict')), head, sub,
    ring: RS.score != null ? { f: RS.score / 100, v: plainText(fact('recovery')), u: '', l: 'recovery' }
      : O ? { f: 0, v: String(O.n), u: O.u === 'hours' ? '' : O.u, l: O.id === 'whrv' ? 'HRV' : O.label } : { f: 0, v: DASH, u: '', l: 'learning' },
    pips: RS.score != null || O ? (RS.signals || []).map(x => ({ l: x.label, on: x.on })) : [],
    parts: heroParts(RS),
    why: [...R.why.map(([, t, ev]) => ({ t: plainText(t), href: `#why-${ev}` })), ...(linesUp() ? [{ t: linesUp(), href: '#why-score' }] : [])],
    note: `${shellSaid()} ${rests} ${S.hrv[k] ? `Morning check done · ${r1(S.hrv[k].rmssd)} ms.` : ''}`.trim(), how: shellWhy('score', 'How the number is made'),
    btn: S.hrv[k] ? null : strapState().owned ? { t: 'Start morning check', go: { act: 'amstart', d: {} } }
      : NATIVE && watchAppHere() && !R.src.night ? { t: `Sync ${watchApp()}`, go: { act: 'zepp', d: {} } } : null,
    hint: R.src.night || !NATIVE ? null : { t: `No night synced. Open ${watchApp()}, then pull down here.`, b: watchAppHere() ? `Open ${watchApp()}` : '' },
  };
  // The 30 days: morning HRV and resting heart rate, either one at a time.
  const hv = hrvData(), V = hv.V, rh = rhrData();
  const hrv = {
    stats: [[V.now ? String(r1(V.now.rmssd)) : DASH, 'today, ms'], [V.roll ? String(r1(V.roll)) : DASH, '7-day average'], [V.lo ? plainText(factText('hrvRange')) : DASH, 'usual range']],
    sure: V.lo ? { f: clamp(hrvRangeSure(V), 0.08, 1), l: `${upper1(RANGE)} ${r1(V.lo)} to ${r1(V.hi)} ms, from ${plural(V.n, 'morning check')}${V.provisional ? ', provisional' : ''}` } : null,
    chart: shellChart({ days: hv.days, dots: hv.dots, line: hv.line, band: V.lo ? [V.lo, V.hi] : null, now: true, read: hv.read, c: 'heart' }),
    key: [['dot', 'daily'], ['line', '7-day average'], ['band', RANGE]], text: noWhy(hv.text), flag: hv.flag,
    hist: hv.hist.map(([d, t]) => ({ k: d, d: dateLabel(d, { weekday: 'short', day: 'numeric', month: 'short', year: '2-digit' }), t })),
    how: shellWhy('hrv', 'How it is read'),
  };
  const rhr = {
    stats: rh.st.map(([v, l]) => [String(v), l]), sure: null,
    chart: shellChart({ days: rh.days, dots: rh.dots, line: rh.sleepHr, read: rh.read, c: 'heart' }),
    key: [['dot', 'resting, strap'], ['hollow', 'resting, watch'], ['line', 'sleeping, watch']], text: rh.mode === 'both' ? '' : rh.note, flag: false, hist: [],
    how: shellWhy('rhr', 'What moves it'),
  };
  const I = illness();
  const ill = { on: !!I.on, t: I.on ? `Seen two nights in a row. ${illReasons(I).join('. ')}.` : I.ready ? 'Not seen in the last two nights.' : `Not read yet: ${I.missing.join('; ')}.`, how: shellWhy('ill', 'How') };
  // Sleep: 14 nights, their timing over 30, the last seven one by one; then the phone and the watch's nights.
  const sl = sleepData(), tm = sleepTimingData(), nd = nightData(), sc = screenData();
  const sleep = {
    chart: shellChart({ days: sl.days, bars: sl.bars, goal: 7, zero: true, dp: 1, read: sl.read, c: 'sleep' }), text: noWhy(sl.line), how: shellWhy('sleep', 'Why it matters'), regular: shellWhy('regular', 'Timing'),
    timing: tm ? { n: tm.days.length, x: [0, (tm.days.length - 1) >> 1, tm.days.length - 1].map(i => dateLabel(tm.days[i])), y0: tm.y0, y1: tm.y1, step: tm.step, on: tm.on, off: tm.off,
      bars: tm.days.map((d, i) => tm.N[d] ? [i, tm.N[d][0], tm.N[d][1], Math.abs(tm.N[d][0] - tm.on) > 60 ? 1 : 0] : null).filter(Boolean), read: tm.rd, last: tm.last,
      usual: `usual ${hm(tm.on)}–${hm(tm.off)}` } : null,
    nights: sl.nights.map(({ k: d, x, V: vs, d: dl, h, t }) => ({
      k: d, d: dl, h, t, vw: vs.word && vs.word !== 'usual' ? vs.word : '', bad: vs.z < 0,
      st: !x ? null : x.seg?.length ? { seg: x.seg.map(([o, l, c]) => [o, l, c]) } : { w: x.w || 0, l: x.l || 0, d: x.d || 0, r: x.r || 0 },
    })),
    screen: !sc ? null : sc.ask ? { ask: SCR_ASK } : (() => {
      const c = shellChart({ days: sc.days, bars: sc.bars, zero: true, read: sc.read, c: 'sleep' });
      return { chart: c, text: c ? noWhy(sc.line) : SCR_WAIT, how: shellWhy('screen', 'The evidence') };
    })(),
    night: !nd ? null : {
      hv: shellChart({ days: nd.days, dots: nd.hv, band: nd.hvBand, read: nd.hvRead, c: 'sleep' }), hvText: noWhy(nd.hvText),
      br: shellChart({ days: nd.days, dots: nd.br, band: nd.brBand, dp: 1, read: nd.brRead, c: 'sleep' }), brText: noWhy(nd.brText),
      more: noWhy(nd.more), how: shellWhy('night', 'How these are read'),
    },
  };
  const n = Object.keys(S.wx).length + Object.keys(S.steps).length ? Math.max(Object.keys(S.wx).length, Object.keys(S.steps).length) : 0;
  return {
    sub: SUB.recovery === 'sleep' ? 'sleep' : SUB.recovery === 'cardio' ? 'cardio' : 'rec', cardio, am,
    rest: H.rest,
    eyebrow: `Resting ${H.restDefault ? '~' : ''}${H.rest} · max ${H.maxSrc === 'formula' ? '~' : ''}${H.max} bpm${H.restDefault || H.maxSrc === 'formula' ? ' (est.)' : ''}`,
    strap: shellStrap(), sync: shellSyncNow(),
    pulling: !!REFRESH.on,
    due: shellDue('recovery'), hero, trend: HT.k === 'rhr' ? 'rhr' : 'hrv', hrv, rhr, ill, sleep,
    watch: n ? plural(n, 'day') : 'Once the watch syncs',
  };
}
// Insights, drawn by the shell (android/app/src/main/java/app/health/Insights.kt): the Brief and the Body as plain values.
// The words come from the same values the page's own parts are drawn from (view-review.js), so the two never disagree.
// Long run, Links and the full Eating, Week and Tests pages stay the page's, and so does a tablet's two columns.
const shellDom = html => { const d = document.createElement('div'); d.innerHTML = html || ''; return d; };
const shellTxt = (el, sel) => plainText(sel ? el?.querySelector(sel)?.textContent : el?.textContent);
function shellBrief() {
  const W = briefWeekData(), B = briefCardData(), p = plainText;
  return {
    range: W.range,
    tiles: W.tiles.map(x => ({ href: x.href, l: x.l, v: p(x.v) || DASH, u: x.u, muted: x.muted, chg: x.chg && { t: p(x.chg.t), cls: x.chg.cls }, sure: x.sure, fs: p(x.fs) })),
    lists: B.lists.map(L => ({ cls: L.cls, h: L.h, of: L.of, empty: L.empty,
      items: L.items.map(x => ({ href: x.href, t: p(x.t), v: p(x.v), lv: x.lv, chg: { t: p(x.chg.t), cls: x.chg.cls, was: p(x.chg.was) } })) })),
    keep: { items: B.keep.items.map(x => ({ href: x.href, t: p(x.t), s: p(x.s), arr: x.arr })), more: B.keep.more, empty: B.keep.empty },
    gaps: B.gaps,
    lines: [expLineData(), linksHold() ? null : linksLineData()].filter(Boolean).map(x => ({ t: p(x.t), s: p(x.s), href: x.href })),
    grades: shellWhy('markers', 'Grades'),
  };
}
function shellBody() {
  const { M, p, St, P, G, since, read, waist, cut, days, dots, line, look, bf } = bodyParts();
  const hl = (stream, keys, t) => keys.map(k => ({ k, d: dateLabel(k, { weekday: 'short', day: 'numeric', month: 'short', year: '2-digit' }), t: t(k) }));
  return {
    chart: days.length >= 7 ? shellChart({ days, dots, line, now: true, read: look, dp: 1, c: 'body' }) : null,
    empty: 'Weigh in on two mornings and the trend line starts here.',
    gap: G ? `No weigh-ins ${dateLabel(G.from)} to ${dateLabel(G.to)}. The trend starts again from ${dateLabel(G.to)}.` : '',
    stats: [
      { v: plainText(fact('weight')), u: 'kg', l: M.rate != null ? `trend, ${sign(M.rate, 2)} kg a week` : 'trend', s: plainText(sureText('weight')) },
      { v: String(r1(bf.pct)), u: '%', l: bf.src === 'rfm' ? 'body fat, from waist' : 'body fat, from BMI', s: '' },
      { v: St ? sign(St.pct, 0) : DASH, u: St ? '%' : '', l: St ? `strength, ${plural(St.n, 'lift')}` : 'strength', s: '' },
    ],
    read: `${read}. ${G ? `Since ${dateLabel(G.to)}` : 'Since the start'}: ${since}.`, flag: read.includes('risk'),
    waist: shellWhy('waist', waist != null ? `Waist ÷ height ${(waist / p.h).toFixed(2)}${waist > cut ? `, ${r1(waist - cut)} cm above ${cut}` : ''}` : 'Waist not measured yet'),
    ahead: P.items.map(i => ({ l: i.label, togo: `${r1(i.togo)} kg to go`, date: i.date ? `≈ ${dateLabel(i.date, { month: 'short', year: 'numeric' })}` : DASH, span: i.date && i.early && (i.late || i.open) ? monthSpan(i.early, i.late) : '' })),
    rate: P.items.length ? (P.rate != null && P.rate < -0.05 ? `At ${r1(-P.rate)} kg a week.` : 'Dates appear once the trend is falling.') : '',
    project: P.items.length ? shellWhy('project', 'How projected') : null, how: shellWhy('comp', 'How to read it'),
    weights: hl('weights', Object.keys(S.weights).sort().reverse().slice(0, 120), k => `${kg(S.weights[k])} kg${S.manual.weights[k] ? '' : ' · from the watch or scale'}`),
    waists: hl('waist', Object.keys(S.waist).sort().reverse(), k => `${kg(S.waist[k])} cm`),
  };
}
function shellInsights() {
  if (WIDE.matches) return null;
  const holds = linksHold(), parts = [['brief', 'Brief'], ['body', 'Body'], ['long', 'Long run'], ...(holds ? [['links', 'Links']] : [])];
  // Long run, Links, and the full Eating, Week and Tests a tile opens: the page's own cards, read off it.
  const own = ['brief', 'body'].includes(SUB.review), page = own ? null : pgPart('review');
  if (!own && !page) return null;
  const deep = own ? '' : ((holds ? REVIEW_MORE : { ...REVIEW_MORE, links: 'Links' })[SUB.review] || '');
  const C = checkSummary(), cl = plainText(checkLine());
  return {
    sub: SUB.review, parts, due: shellDue('review'), page, deep,
    checks: { bad: !!C.bad, t: 'Data checks', s: cl },
    // Both parts, so the switch between them moves at once and the page's answer only confirms it.
    brief: shellBrief(), body: shellBody(),
  };
}
// The part of a tab under its switch, read like a page: everything but the title, the switch and what the shell draws
// itself (what is due, the data checks, the way back to the brief). Only while that tab is the one on the screen.
const PG_SKIP = 'header.appbar, nav.subnav, .nextcard, .ckbanner, .backrow, .wvnav, a.navrow[href="#set-checks"]';
function pgPart(t) {
  const v = $('#view');
  if (!v?.querySelector(`:scope > nav.subnav [data-t="${t}"]`)) return null;
  const kids = [...v.children].filter(c => !c.matches(PG_SKIP));
  return kids.length ? pgRead({ children: kids, innerHTML: kids.map(c => c.outerHTML).join('') }) : null;
}
// You, drawn by the shell (android/app/src/main/java/app/health/You.kt): your targets and every setting, read out of the
// page's own You (view-me.js meData), so the two never disagree. Every setting's own page is still the page's.
function shellYou() {
  if (WIDE.matches) return null;
  const D = meData(), p = plainText;
  return {
    eyebrow: D.eyebrow, stale: D.stale,
    nums: D.nums.map(x => ({ href: x.href, l: x.l, v: x.v, u: x.u, hi: x.hi, s: p(x.s) })),
    note: p(D.note), groups: D.groups.map(g => ({ h: g.h, tiles: g.tiles.map(t => ({ href: t.href, l: t.l, s: p(t.s), warn: t.warn, icon: t.icon })) })), build: D.build,
  };
}
// The weigh-in and the waist, drawn by the shell (android/app/src/main/java/app/health/Sheet.kt) over a native tab: its
// words read out of the page's own sheet (view-today.js vWeigh), its figures from the same places it takes them.
function shellSheet() {
  if (pop?.kind !== 'weigh' || WIDE.matches) return null;
  const s = WG.s, isW = s === 'weights', k = WG.k || todayKey(), D = shellDom(part(vWeigh));
  const v = WG.v ?? S[s][k] ?? wgStart(s, k), last = Object.keys(S[s]).filter(x => x < k).sort().pop();
  return {
    kind: 'weigh', s, k, title: shellTxt(D, 'h1'), hint: shellTxt(D, '.eyebrow'),
    days: [...D.querySelectorAll('.seg button')].map(b => [b.dataset.v, plainText(b.textContent)]),
    v: r1(v), base: r1(wgBase(s)), step: isW ? 0.1 : 0.5, unit: isW ? 'kg' : 'cm', lo: LIMITS[s][0], hi: LIMITS[s][1],
    first: !Object.keys(S[s]).length && WG.v == null, last: last ? dateLabel(last, { weekday: 'short', day: 'numeric', month: 'short' }) : '',
    has: !!D.querySelector('[data-act="wgdel"]'), save: shellTxt(D, '[data-act="wgsave"]'),
  };
}
// The log sheet (+), drawn by the shell too (Sheet.kt LogSheet): its groups, tiles and day tags read out of the page's
// own sheet (view-today.js vLog), so a tap on one does exactly what the page's tile does (NEV.act).
const SHELL_DATA = /^(m|k|c|s|v|now|id|d|i)$/;
function shellLog() {
  if (pop?.kind !== 'log' || WIDE.matches) return null;
  const D = shellDom(part(vLog)), groups = [];
  const acts = el => { const d = {}; for (const [a, v] of Object.entries(el.dataset)) if (SHELL_DATA.test(a)) d[a] = v; return d; };
  for (const h of D.querySelectorAll('.eyebrow.qlabel')) {
    const box = h.nextElementSibling, g = { h: plainText(h.textContent), tiles: [], days: [], tags: [], note: '' };
    if (box?.classList.contains('qgrid')) g.tiles = [...box.querySelectorAll('.qa')].map(t => ({
      l: shellTxt(t, '.ql'), s: shellTxt(t, '.qs'), icon: t.dataset.i || 'plus', c: (t.style.getPropertyValue('--c').match(/--([a-z]+)/) || [])[1] || 'fuel',
      next: t.classList.contains('next'), act: t.dataset.act || '', href: t.getAttribute('href') || '', d: acts(t),
    }));
    else if (box?.classList.contains('tagrow')) {
      g.days = [...box.querySelectorAll('.seg button')].map(b => [b.dataset.v, plainText(b.textContent), b.classList.contains('on')]);
      g.tags = [...box.querySelectorAll('[data-act="daytag"]')].map(b => ({ l: plainText(b.textContent), full: b.title || '', on: b.classList.contains('on'), d: acts(b) }));
      g.note = shellTxt(box, '.sub');
    } else continue;
    groups.push(g);
  }
  return { kind: 'log', title: shellTxt(D, 'h1'), hint: shellTxt(D, '.eyebrow'), groups };
}
// An evidence sheet (#why-…) opened from a native tab, drawn by the shell (Why.kt WhySheet): the same words as the
// page's own (view-me.js vWhy). The body is cut into paragraphs of plain, bold and italic runs, as the page sets them.
function shellWhyRuns(html) {
  return String(html ?? '').split(/<br\s*\/?>\s*<br\s*\/?>/i).map(p => {
    const runs = []; let b = 0, i = 0;
    for (const bit of p.replace(/<br\s*\/?>/gi, '\n').split(/(<\/?[bi]>)/i)) {
      const t = bit.toLowerCase();
      if (t === '<b>') b++; else if (t === '</b>') b = Math.max(0, b - 1);
      else if (t === '<i>') i++; else if (t === '</i>') i = Math.max(0, i - 1);
      else {
        const x = bit.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/[ \t]+/g, ' ');
        if (x) runs.push([x, b ? 'b' : i ? 'i' : '']);
      }
    }
    if (runs.length) { runs[0][0] = runs[0][0].replace(/^\s+/, ''); runs[runs.length - 1][0] = runs[runs.length - 1][0].replace(/\s+$/, ''); }
    return runs.filter(r => r[0]);
  }).filter(p => p.length);
}
function shellWhySheet() {
  if (overlay?.type !== 'why' || WIDE.matches || pop || pending || QUICK.on) return null;
  const e = EVID[overlay.key];
  if (!e) return null;
  return { kind: 'why', key: overlay.key, lv: e.lv || 0, level: LEVEL[e.lv] || '', g: plainText(e.g), title: plainText(e.t), body: shellWhyRuns(part(e.b)), refs: (e.s || []).map(plainText) };
}
// The watch's every measure, drawn by the shell (Watch.kt): the list by kind, and one measure's chart and change.
function shellWatch() {
  if (overlay?.type !== 'watch' || WIDE.matches || pop || QUICK.on) return null;
  const cname = c => c.replace(/^var\(--|\)$/g, ''), ranges = WV_RANGES, m = overlay.key && WVX[overlay.key];
  if (!m) {
    const cats = WV_CATS.map(([id, n, icn, c]) => ({ id, n, icon: icn, c: cname(c), rows: WV_M.filter(x => x[3] === id).map(x => {
      const R = wvRow(x); return R && { k: R.k, l: R.l, sub: R.sub, v: R.v, u: R.u, chg: R.chg, spark: R.bins.map(b => (b.v == null ? null : +b.v)) };
    }).filter(Boolean) }));
    if (!cats.some(x => x.id === WV.cat && x.rows.length)) WV.cat = cats.find(x => x.rows.length)?.id || 'move';
    return { key: '', title: 'Watch', sub: 'Every day the watch and scale recorded', how: shellWhy('night', 'What it measures'), range: WV.range, ranges, cat: WV.cat,
      src: plainText(wvSrc()), srcHow: shellWhy('wvread', 'How it is read'), cats, sync: !!NATIVE };
  }
  const cat = WV_CATS.find(x => x[0] === m[3]), days = wvDays(WV.range), vals = wvVals(days, m[4]);
  const base = { key: m[0], title: m[1], sub: cat[1], c: cname(cat[3]), how: m[7] ? shellWhy(m[7], 'Why') : null, range: WV.range, ranges };
  if (!vals.length) return Object.assign(base, { none: `No ${m[1].toLowerCase()} in this period. Try a longer one.` });
  const bins = wvBins(days, m[4], WV.range), W = wvWhat(m, days, vals), u = m[2] ? ` ${m[2]}` : '', f = v => wvFmt(m, v);
  const bars = ['steps', 'brisk', 'dist', 'floors', 'active', 'sleep', 'deep', 'rem', 'awake', 'worn', 'pai'].includes(m[0]), n = bins.length;
  const lab = i => (WV.range === 'all' ? dateLabel(bins[i].lab, { month: 'short', year: '2-digit' }) : dateLabel(bins[i].k));
  const at = i => (WV.range === 'year' ? `week of ${dateLabel(bins[i].k)}` : WV.range === 'all' ? dateLabel(bins[i].lab, { month: 'long', year: 'numeric' }) : dateLabel(bins[i].k, { weekday: 'short', day: 'numeric', month: 'short' }));
  const pts = bins.map((b, i) => (b.v == null || !Number.isFinite(b.v) ? null : [i, +b.v])).filter(Boolean);
  const chart = pts.length < 2 ? null : {
    n, x: (n > 2 ? [0, Math.floor((n - 1) / 2), n - 1] : [0, n - 1]).map(lab), dots: bars ? [] : pts.map(([i, v]) => [i, v, 0]), line: bars ? [] : pts,
    bars: bars ? pts.map(([i, v]) => [i, v, '']) : [], band: null, goal: mean(vals), zero: bars, dp: m[5] || 0, c: base.c, now: false,
    read: bins.map((b, i) => `${at(i)}: ${b.v == null ? DASH : `${f(b.v)}${u}`}`), last: pts[pts.length - 1][0],
  };
  return Object.assign(base, {
    mean: f(mean(vals)), u: m[2] || '', meanOf: `mean of ${plural(vals.length, 'day')}`, chart, stats: wvStats(m, vals),
    what: [W.cmp, W.tr].filter(Boolean).map(t => shellWhyRuns(t)[0] || []), wk: W.wk && { dev: W.wk.dev, title: plainText(W.wk.title), note: shellWhyRuns(W.wk.note)[0] || [],
      rows: W.wk.rows.map(r => ({ d: r.d, v: plainText(r.v), h: Math.max(0, Math.min(1, r.h || 0)), neg: !!r.neg })) },
    ev: plainText(m[8]), evHow: m[7] ? shellWhy(m[7], 'The evidence') : null,
  });
}
// Settings pages, drawn by the shell (Page.kt). The page is read off the screen as it stands, block by block, so the
// shell shows exactly what the page would, and a tap is sent back by its place and done on the page's own control
// (NEV.act pgtap and pgset). A page holding anything the reader does not know (a chart, a picture) stays the page's.
const PGS = { gens: [], miss: '', lv: false };
const pgSig = h => { let x = 5381; for (let i = 0; i < h.length; i++) x = (x * 33 + h.charCodeAt(i)) | 0; return (x >>> 0).toString(36); };
// Text as runs of plain, bold and italic, read from the elements themselves; links and buttons inside are left out.
function pgRuns(el, skip) {
  const runs = [];
  const go = (n, b, i) => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) { const t = c.textContent.replace(/\s+/g, ' '); if (t) runs.push([t, b ? 'b' : i ? 'i' : '']); continue; }
      if (c.nodeType !== 1 || c.hidden || (skip && c.matches(skip))) continue;
      if (c.tagName === 'BR') { runs.push(['\n', '']); continue; }
      go(c, b || /^(B|STRONG)$/.test(c.tagName), i || /^(I|EM)$/.test(c.tagName));
    }
  };
  go(el, false, false);
  const out = [];
  for (const r of runs) { const l = out[out.length - 1]; if (l && l[1] === r[1]) l[0] += r[0]; else out.push(r); }
  if (out.length) { out[0][0] = out[0][0].replace(/^\s+/, ''); out[out.length - 1][0] = out[out.length - 1][0].replace(/\s+$/, ''); }
  return out.filter(r => r[0]);
}
// A colour as the page computed it, as 0xAARRGGBB; null for none or fully clear. Anything else (a gradient) is not drawn.
function pgCol(v, fail) {
  if (!v || v === 'none' || v === 'transparent') return null;
  let m = /^rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:[,/ ]+([\d.]+)(%)?)?\)$/.exec(v), c;
  if (m) c = [+m[1], +m[2], +m[3], m[4] == null ? 1 : m[5] ? m[4] / 100 : +m[4]];
  else if ((m = /^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.]+))?\)$/.exec(v))) c = [m[1] * 255, m[2] * 255, m[3] * 255, m[4] == null ? 1 : +m[4]];
  else if (!(c = pgPx(v))) throw fail;
  if (c[3] <= 0.004) return null;
  const k = x => Math.max(0, Math.min(255, Math.round(x)));
  return ((k(c[3] * 255) * 16777216) + (k(c[0]) << 16) + (k(c[1]) << 8) + k(c[2]));
}
// Any other colour the browser can paint (oklab, color-mix...), read back off one pixel; null for one it cannot.
const PGPX = new Map();
function pgPx(v) {
  if (PGPX.has(v)) return PGPX.get(v);
  const cv = PGPX.c ||= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }), g = cv.getContext('2d', { willReadFrequently: true });
  let c = null;
  if (g) {
    g.fillStyle = '#010203'; g.fillStyle = v;
    if (g.fillStyle !== '#010203') { g.clearRect(0, 0, 1, 1); g.fillRect(0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; c = [d[0], d[1], d[2], d[3] / 255]; }
  }
  PGPX.set(v, c); return c;
}
// A chart or a body map read into shapes: every shape as path data in the picture's own units, with the paint the
// page gave it, and the size it is shown at (Page.kt draws it). Moving or touchable charts stay the page's.
function pgSvg(svg, fail) {
  const vb = svg.viewBox?.baseVal, r = svg.getBoundingClientRect();
  if (!vb?.width || !vb.height || r.width < 4 || r.height < 4) throw fail;
  if (svg.querySelector('[data-act], [transform], image, foreignObject, use, pattern, mask, clipPath, filter')) throw fail;
  // An inline style may only set a custom property (a point's place in a staggered entrance): anything else could move
  // or hide a shape in a way the copy below would miss.
  for (const e of svg.querySelectorAll('[style]')) for (let i = 0; i < e.style.length; i++) if (!e.style[i].startsWith('--')) throw fail;
  // The chart's own entrance (fading and rising in) is finished first, so the copy is the chart at rest, not mid-way.
  for (const a of svg.getAnimations?.({ subtree: true }) || []) try { a.finish(); } catch { /* an endless one stays */ }
  const n = v => +(+v).toFixed(2), op = el => { let o = 1; for (let e = el; e && e !== svg.parentElement; e = e.parentElement) o *= +getComputedStyle(e).opacity; return o; };
  const sh = [];
  for (const e of svg.querySelectorAll('path, line, circle, ellipse, polygon, polyline, rect, text')) {
    const cs = getComputedStyle(e);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const a = k => +(e.getAttribute(k) || 0);
    let d = '';
    switch (e.tagName) {
      case 'path': d = e.getAttribute('d') || ''; break;
      case 'line': d = `M${a('x1')},${a('y1')}L${a('x2')},${a('y2')}`; break;
      case 'circle': case 'ellipse': { const rx = a(e.tagName === 'circle' ? 'r' : 'rx'), ry = e.tagName === 'circle' ? rx : a('ry'), cx = a('cx'), cy = a('cy');
        d = `M${cx - rx},${cy}a${rx},${ry} 0 1,0 ${2 * rx},0a${rx},${ry} 0 1,0 ${-2 * rx},0Z`; break; }
      case 'polygon': case 'polyline': { const pts = (e.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number);
        for (let i = 0; i + 1 < pts.length; i += 2) d += `${i ? 'L' : 'M'}${pts[i]},${pts[i + 1]}`; if (e.tagName === 'polygon') d += 'Z'; break; }
      case 'rect': { const x = a('x'), y = a('y'), w = a('width'), h = a('height'), q = Math.min(a('rx') || a('ry'), w / 2, h / 2);
        d = q ? `M${x + q},${y}h${w - 2 * q}a${q},${q} 0 0 1 ${q},${q}v${h - 2 * q}a${q},${q} 0 0 1 ${-q},${q}h${-(w - 2 * q)}a${q},${q} 0 0 1 ${-q},${-q}v${-(h - 2 * q)}a${q},${q} 0 0 1 ${q},${-q}Z` : `M${x},${y}h${w}v${h}h${-w}Z`; break; }
      case 'text': { const t = plainText(e.textContent); if (!t) continue;
        sh.push({ tx: t, x: n(a('x')), y: n(a('y')), an: cs.textAnchor, fs: n(parseFloat(cs.fontSize) || 10), fw: +cs.fontWeight || 400, f: pgCol(cs.fill, fail), o: n(op(e)) }); continue; }
    }
    if (!d) continue;
    const f = pgCol(cs.fill, fail), s = pgCol(cs.stroke, fail), w = parseFloat(cs.strokeWidth) || 0;
    if (f == null && (s == null || !w)) continue;
    sh.push({ d, f, s: w ? s : null, w: n(w), ns: cs.vectorEffect === 'non-scaling-stroke' || undefined, cap: cs.strokeLinecap, join: cs.strokeLinejoin,
      dash: cs.strokeDasharray && cs.strokeDasharray !== 'none' ? cs.strokeDasharray.split(/[\s,]+/).map(parseFloat).filter(Number.isFinite) : undefined,
      o: n(op(e) * (+cs.fillOpacity || 1)), so: n(+cs.strokeOpacity || 1) });
  }
  if (!sh.length) throw fail;
  return { vb: [n(vb.x), n(vb.y), n(vb.width), n(vb.height)], fit: (svg.getAttribute('preserveAspectRatio') || '') === 'none' ? 'none' : 'meet',
    w: Math.round(r.width), h: Math.round(r.height), l: svg.getAttribute('aria-label') || '', s: sh };
}
// The little colour swatches of a chart's key, each with its words.
function pgKey(p, fail) {
  const it = [], hasK = !!p.querySelector('i.k'); let cur = null;
  const go = node => { for (const c of node.childNodes) {
    if (c.nodeType === 1 && c.matches('i.k')) {
      const cs = getComputedStyle(c), bg = pgCol(cs.backgroundColor, fail), bt = parseFloat(cs.borderTopWidth) > 0 ? pgCol(cs.borderTopColor, fail) : null;
      it.push(cur = { c: bg ?? bt, line: parseFloat(cs.height) < 4 || bg == null || undefined, dash: bg == null && /dash|dot/.test(cs.borderTopStyle) || undefined, round: parseFloat(cs.borderRadius) >= 4 || undefined, o: +cs.opacity, t: '' });
      continue;
    }
    if (c.nodeType === 1 && c.matches('span') && !hasK) { it.push({ c: null, t: c.textContent }); cur = null; continue; }
    if (c.nodeType === 1) { go(c); continue; }
    const t = (c.textContent || '').replace(/\s+/g, ' ');
    if (cur) cur.t += t; else if (t.trim()) it.push(cur = { c: null, t });
  } };
  go(p);
  for (const x of it) x.t = plainText(x.t);
  return it.filter(x => x.t || x.c != null);
}
// A graphic drawn with boxes rather than an svg (a bar for each weekday, a range with its dot, a strip of bands): every
// box's place, colour, border and corners and every word on it, measured where it stands, as one picture (PagePic.kt).
// Its own animations are run to their end first, so it is read as it settles. Null when nothing in it is painted.
function pgBox(el, fail) {
  for (const a of el.getAnimations?.({ subtree: true }) || []) try { a.finish(); } catch { /* an endless one keeps going */ }
  const shown = e => { const cs = getComputedStyle(e); return cs.display !== 'none' && cs.visibility !== 'hidden'; };
  let L = Infinity, Tp = Infinity, Rt = -Infinity, B = -Infinity;
  for (const e of [el, ...el.querySelectorAll('*')]) {
    if (!shown(e)) continue;
    const r = e.getBoundingClientRect(); if (r.width <= 0 && r.height <= 0) continue;
    L = Math.min(L, r.left); Tp = Math.min(Tp, r.top); Rt = Math.max(Rt, r.right); B = Math.max(B, r.bottom);
  }
  if (!(Rt - L >= 4 && B - Tp >= 2)) return null;
  const n = v => +(+v).toFixed(1), sh = [];
  const op = e => { let o = 1; for (let x = e; x && x !== el.parentElement; x = x.parentElement) o *= +getComputedStyle(x).opacity; return o; };
  const rr = (x, y, w, h, q) => q > 0.5
    ? `M${n(x + q)},${n(y)}h${n(w - 2 * q)}a${n(q)},${n(q)} 0 0 1 ${n(q)},${n(q)}v${n(h - 2 * q)}a${n(q)},${n(q)} 0 0 1 ${n(-q)},${n(q)}h${n(2 * q - w)}a${n(q)},${n(q)} 0 0 1 ${n(-q)},${n(-q)}v${n(2 * q - h)}a${n(q)},${n(q)} 0 0 1 ${n(q)},${n(-q)}Z`
    : `M${n(x)},${n(y)}h${n(w)}v${n(h)}h${n(-w)}Z`;
  const grad = s => { const m = /(rgba?\([^)]*\)|color\([^)]*\)|okl(?:ab|ch)\([^)]*\)|#[0-9a-f]{3,8}\b)/i.exec(s); return m ? pgCol(m[1], fail) : null; };
  const visit = e => {
    const cs = getComputedStyle(e);
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.02) return;
    if (e.matches('canvas, img, video, iframe')) throw fail;
    const r = e.getBoundingClientRect(), x = r.left - L, y = r.top - Tp, w = r.width, h = r.height;
    if (e.tagName.toLowerCase() === 'svg') {
      if (w < 2 || h < 2 || !e.querySelector('path, line, circle, ellipse, polygon, polyline, rect, text')) return;
      const g = pgSvg(e, fail), [vx, vy, vw, vh] = g.vb;
      let sx = w / vw, sy = h / vh, ox = 0, oy = 0;
      if (g.fit !== 'none') { const k = Math.min(sx, sy); ox = (w - vw * k) / 2; oy = (h - vh * k) / 2; sx = sy = k; }
      const tx = x + ox - vx * sx, ty = y + oy - vy * sy;
      for (const s of g.s) sh.push(s.tx != null ? { ...s, x: n(s.x * sx + tx), y: n(s.y * sy + ty), fs: n(s.fs * sy) }
        : { ...s, m: [+sx.toFixed(4), +sy.toFixed(4), n(tx), n(ty)], w: s.ns ? s.w : n(s.w * (sx + sy) / 2) });
      return;
    }
    if (w > 0.3 && h > 0.3) {
      const f = pgCol(cs.backgroundColor, fail) ?? (cs.backgroundImage !== 'none' ? grad(cs.backgroundImage) : null);
      const bw = parseFloat(cs.borderTopWidth) || 0, s = bw > 0 && cs.borderTopStyle !== 'none' ? pgCol(cs.borderTopColor, fail) : null;
      if (f != null || s != null) {
        const pr = v => /%$/.test(v) ? parseFloat(v) / 100 * Math.min(w, h) : parseFloat(v) || 0;
        const q = Math.min(pr(cs.borderTopLeftRadius), w / 2, h / 2), i = s != null ? bw / 2 : 0;
        sh.push({ d: rr(x + i, y + i, w - 2 * i, h - 2 * i, Math.max(0, q - i)), f, s, w: s != null ? n(bw) : 0,
          dash: s != null && /dash|dot/.test(cs.borderTopStyle) ? [bw * 3, bw * 2] : undefined, o: n(op(e)), so: 1 });
      }
    }
    for (const c of e.childNodes) {
      if (c.nodeType === 1) { if (!c.matches('[hidden], script, style, template')) visit(c); continue; }
      if (c.nodeType !== 3) continue;
      let t = plainText(c.textContent); if (!t) continue;
      const g = document.createRange(); g.selectNodeContents(c); const b = g.getBoundingClientRect();
      if (b.width < 1) continue;
      const fs = parseFloat(cs.fontSize) || 12;
      if (cs.textTransform === 'uppercase') t = t.toUpperCase();
      sh.push({ tx: t, x: n(b.left - L), y: n(b.top - Tp + b.height / 2 + fs * 0.35), an: 'start', fs: n(fs), fw: +cs.fontWeight || 400, f: pgCol(cs.color, fail), o: n(op(e)) });
    }
  };
  visit(el);
  return sh.length ? { vb: [0, 0, n(Rt - L), n(B - Tp)], fit: 'meet', w: Math.round(Rt - L), h: Math.max(2, Math.round(B - Tp)), l: el.getAttribute('aria-label') || '', s: sh } : null;
}
// A breathing session's circle, or the morning check's: the breath it follows and where its ring stands, so the shell
// moves it every frame itself (Live.kt LiveOrb). The page keeps the buzz at each change of breath.
function pgOrb(c) {
  const am = c.matches('.mring'), s = S.settings, run = am || (HR.mode === LAB.kind && ['breathe', 'rf'].includes(LAB.kind));
  let ph = null, t0 = 0;
  if (am) { if (s.amPace === 'on' && motionOK()) { ph = breathPhases(s.brPat === 'sit' ? 'rf' : s.brPat, s.brRate); t0 = HR.t0 + SETTLE * 1000; } }
  else { ph = LAB.phases || breathPhases(s.brPat, s.brRate); t0 = LAB.segT0 || HR.t0 || Date.now(); }
  return { t: 'orb', ph: ph ? ph.map(([k, v]) => [k, +v]) : [], cyc: ph ? ph.reduce((a, p) => a + p[1], 0) : 0, t0: Math.round(t0), run: !!run,
    cue: am ? {} : CUE, pat: am ? '' : LAB.kind === 'rf' ? 'rf' : s.brPat, pet: !am && s.pet !== 'off', nb: HR.conn === 'on' ? Math.round(HR.nextBeat || 0) : 0, rr: HR.conn === 'on' ? HR.beats?.[HR.beats.length - 1]?.[1] || 0 : 0, idle: am ? '' : plainText(c.querySelector('#cue')?.textContent) || 'Follow the circle',
    r0: run ? Math.round(HR.t0 || 0) : 0, rs: run ? (am ? SETTLE + s.hrvDur : LAB.total || 0) : 0 };
}
// The live heart rate: its number and what goes with it, when the next beat lands, and the last minute of beats (or of a
// workout), so the shell beats and scrolls it every frame itself (Live.kt LiveHr).
function pgHr(c) {
  const now = Date.now(), wave = !!c.nextElementSibling?.matches('svg.wave');
  const rr = HR.beats?.length ? HR.beats[HR.beats.length - 1][1] : 0;
  let w = null;
  if (wave && HR.conn === 'on') {
    const W = wavePts(now), span = W.span * 1000;
    w = { p: W.pts.map(([x, v]) => [Math.round(now - (1 - x) * span), +(+v).toFixed(1)]), span: W.span, zl: HR.mode === 'workout' || HR.mode === 'hrr' ? hrProfile().zones : [] };
  }
  return { t: 'hr', v: plainText(c.querySelector('#bpm')?.textContent), s: plainText(c.querySelector(':scope > span:last-child')?.textContent),
    nb: Math.round(HR.nextBeat || 0), rr: rr > 270 && rr < 2200 ? rr : 0, wave, w };
}
// What a row, a button or a fold says, in its parts: its name, the line under it, its figure, and its tags with their
// tone. Each part keeps its own place in the shell; run together they read as one long word.
const PG_DECO = '.chev, .ic, .ico, .ri, .qi, .avatar, .sw, .radio, .ckdot, .dvdot, svg, input, select, .zbar, .scale, [aria-hidden=true]';
const PG_TAG = '.pill, .qb, .tagx, .ckw, .who, .vw, .ltd, .src, .tag';
const pgTone = el => ['good', 'bad', 'mid', 'note'].find(t => el.classList.contains(t)) || '';
// A figure and its unit, apart: 41.3 ms, not 41.3ms.
function pgFig(el) { return plainText([...(el?.childNodes || [])].map(n => n.textContent).join(' ')).replace(/\s*›$/, ''); }
function pgParts(el, skip = '') {
  const out = { l: '', s: '', v: '', tg: [] }, sub = [], name = [...el.querySelectorAll('.nm, b:not(.num), h2, h3')].find(x => !x.closest('.sub')) || null;
  const word = t => { t = plainText(t).replace(/\s*›$/, ''); if (t) sub.push(t); };
  const go = n => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) { word(c.textContent); continue; }
      if (c.nodeType !== 1 || c.hidden || c.matches(PG_DECO) || (skip && c.matches(skip))) continue;
      if (c.matches(PG_TAG)) { const t = plainText(c.textContent); if (t) out.tg.push([t, pgTone(c)]); continue; }
      if (c === name) {
        out.l = plainText([...c.childNodes].filter(x => !(x.nodeType === 1 && x.matches(PG_TAG))).map(x => x.textContent).join(' '));
        for (const x of c.children) if (x.matches(PG_TAG)) { const t = plainText(x.textContent); if (t) out.tg.push([t, pgTone(x)]); }
        continue;
      }
      if (name && c.contains(name)) { go(c); continue; }
      if (!out.v && c.matches('.num:not(.sub)')) { out.v = pgFig(c); continue; }
      if (c.matches('.sub, p') || [...c.children].every(x => x.matches('i, em, b, strong, br'))) { word(c.textContent); continue; }
      go(c);
    }
  };
  go(el);
  if (!name) out.l = sub.shift() || '';
  out.s = sub.join(' · ');
  return out;
}
// Read a page or a sheet (root) into blocks; null when it holds something the reader does not know.
const PG_LIVE = '#wave, #bpm, #beat, #zone, #lchips, #clock, #ring, #beats, #hrrdrop, #orb, #cue, #labclock, #labstage, #labring, #rsalive, #livech';
function pgRead(root) {
  const els = [], out = [], tap = el => els.push(el) - 1, T = el => plainText(el?.textContent);
  let title = '', eyebrow = '', lv = false;
  const FAIL = new Error('page');
  // Drawn by its own size, place or colour (a style beyond the page's colour variables), outside a button or a link.
  const EX = 'a, button, .ic, .ico, header, .chev, .mh, .rvlog';
  const sty = x => /(^|;)\s*(?!--)[a-z-]+\s*:/i.test(x.getAttribute('style') || '');
  const drawn = c => sty(c) || [...c.querySelectorAll('[style]')].some(x => { if (!sty(x)) return false; const e = x.closest(EX); return !(e && c.contains(e)); });
  // The icon in front of a row or a heading, by name, in the colour the page gives it.
  const icon = el => { const x = el.querySelector('svg[data-ic]'); return x ? { ic: x.dataset.ic, c: pgCol(getComputedStyle(x.parentElement).color, FAIL) ?? undefined } : null; };
  // Cards of their own (section.card) start and end where the page's do.
  const brk = () => { if (out.length && out[out.length - 1].t !== 'brk') out.push({ t: 'brk' }); };
  const shares = z => [...z.children].map(i => [+i.style.flexGrow || 0, pgCol(getComputedStyle(i).backgroundColor, FAIL)]).filter(x => x[0] > 0);
  const figs = c => [...c.children].map(d => { const x = d.querySelector('.ltd'); return [pgFig(d.querySelector('b')), T(d.querySelector('.sub')), T(x), x ? pgTone(x) : '']; });
  const box = c => { const g = pgBox(c, FAIL); if (g) out.push({ t: 'pic', g: [g] }); };
  const MEDIA = 'canvas, img, video, iframe';
  const kind = el => ['solid', 'ghost', 'mini', 'link', 'danger'].find(k => el.classList.contains(k)) || 'ghost';
  const btn = b => ({ l: T(b) || b.getAttribute('aria-label') || '', ic: T(b) ? undefined : icon(b)?.ic, k: b.dataset.hold ? 'hold' : kind(b), i: tap(b), off: !!b.disabled || undefined, w: b.classList.contains('wide') || undefined });
  const para = (c, k) => {
    const links = [...c.querySelectorAll('a[href], button')].map(a => ({ l: T(a), i: tap(a) })).filter(a => a.l);
    const r = pgRuns(c, 'a, button, input, select');
    if (r.length || links.length) out.push({ t: 'p', k, r, a: links });
  };
  const own = lab => plainText([...lab.childNodes].filter(n => n.nodeType === 3 || (n.nodeType === 1 && !n.matches('input, select, textarea, b.num'))).map(n => n.textContent).join(' '));
  const field = lab => {
    const x = lab.querySelector('input, select, textarea'), ro = lab.querySelector('b.num');
    if (x?.matches('[type=checkbox], [type=radio], [type=range], [type=color], [type=file]')) throw FAIL;
    if (x?.tagName === 'SELECT') out.push({ t: 'sel', l: own(lab), i: tap(x), v: x.value, o: [...x.options].map(o => [o.value, T(o)]) });
    else if (x) out.push({ t: 'in', l: own(lab), i: tap(x), v: x.value, ty: x.type || 'text', ph: x.placeholder || '' });
    else if (ro) out.push({ t: 'tb', r: [[own(lab), T(ro), '']] });
  };
  const row = (el, more = {}) => {
    const { l, s, v, tg } = pgParts(el, more.b ? 'button, a[href], .ckans' : ''), z = el.querySelector('.zbar'), sp = el.querySelector('svg.rspark');
    let g; if (sp) try { g = pgSvg(sp, FAIL); } catch (e) { if (e !== FAIL) throw e; }
    return { t: 'row', l, s, v: v || undefined, tg: tg.length ? tg : undefined, ...icon(el), z: z ? shares(z) : undefined, g,
      x: el.closest('li')?.dataset.swipe ? tap(el.closest('li')) : undefined, on: el.classList.contains('on') || undefined, radio: !!el.querySelector('.radio') || undefined, i: el.matches('a[href], button, [data-act]') ? tap(el) : undefined, ...more };
  };
  const said = el => { const p = pgParts(el); return p.s || p.v; };
  let cur = null;
  const walk = node => {
    for (const c of node.children) {
      cur = c;
      if (c.hidden || c.matches('script, style, template, input[type=file]')) continue;
      // Hidden from a screen reader: decoration, left out, unless it is a small graphic beside its words (a range's bar).
      if (c.matches('[aria-hidden=true]')) { if (!c.matches('svg, canvas, .ic, .ico') && !T(c) && drawn(c)) box(c); continue; }
      // A picture or chart the reader cannot draw: the page keeps the screen. Icons on buttons, links and rows are fine.
      if (c.matches('.scrim, .grab, .shx')) continue;
      if (c.matches('.eyebrow') && !eyebrow && !out.length) { eyebrow = T(c); continue; }
      if (c.matches('h1') && !title && !out.length) { title = T(c); continue; }
      // Charts and body maps the shell draws itself: a lone chart, two side by side, the night's stages with their
      // names beside them, a bar of shares, and a chart's key.
      if (c.matches('svg')) { if (c.querySelector('path, line, circle, ellipse, polygon, polyline, rect, text')) out.push({ t: 'pic', g: [pgSvg(c, FAIL)] }); if (c.matches(PG_LIVE)) lv = true; continue; }
      if (c.matches('.bodymap')) { out.push({ t: 'pic', g: [...c.querySelectorAll(':scope > svg')].map(x => pgSvg(x, FAIL)) }); continue; }
      // The verdict of a page: its tone, the word, its figures, why in a line, and what to do. A tap opens what it rests on.
      if (c.matches('section.take, a.latest, div.latest')) {
        const act = c.querySelector('.tkact, .ltact'), st = c.querySelector('.stats, .ltrow'), eye = c.querySelector('.eyebrow');
        const ab = act ? [...act.querySelectorAll('button, a[href]')] : [];
        brk();
        out.push({ t: 'take', tone: /\b(?:tk|lv)-(good|ok|warn|bad|none)\b/.exec(c.className)?.[1] || 'none', eye: T(eye), h: T(c.querySelector('h2')), st: st ? figs(st) : [],
          p: [...c.querySelectorAll(':scope > p')].filter(x => x !== act).map(x => pgRuns(x, 'a, button')).filter(r => r.length),
          act: act ? plainText([...act.childNodes].filter(n => !(n.nodeType === 1 && n.matches('b, button, a'))).map(n => n.textContent).join(' ')) : '',
          i: c.matches('a, [data-act]') ? tap(c) : undefined });
        if (ab.length) out.push({ t: 'btns', b: ab.map(btn) });
        walk({ children: [...c.children].filter(x => !x.matches('.eyebrow, .mh, h2, p, .stats, .ltrow')) });
        brk(); continue;
      }
      // A session's heart rate, as its figures: the shell draws it over its zones and lets a finger read it.
      if (c.matches('.rtrace')) {
        const r = recGet(c.dataset.id), tr = r && recTrace(r, recRead(r)); if (!tr) throw FAIL; brk();
        const max = hrMaxOf(r.who);
        out.push({ t: 'trace', v: tr, st: 5, z: max ? [0.7, 0.8].map(x => Math.round(max * x)) : [], n: ['easy', 'moderate', 'hard'], vt: r.x?.vt1 || 0 }); brk(); continue;
      }
      if (c.matches('section.card') && !c.matches('.explorer')) { brk(); walk(c); brk(); continue; }
      if (c.matches('.mh') && c.querySelector(':scope > h2')) {
        const w = c.querySelector(':scope > a.why'), rest = [...c.children].filter(x => x !== w && x.matches('a[href], button'));
        out.push({ t: 'h', l: T(c.querySelector('h2')), ...icon(c), why: w ? { l: T(w), i: tap(w) } : undefined });
        if (rest.length) out.push({ t: 'btns', b: rest.map(btn) });
        continue;
      }
      if (c.matches('.eyebrow')) { if (T(c)) out.push({ t: 'p', k: 'eye', r: [[T(c), '']], a: [] }); continue; }
      if (c.matches('.lever')) { out.push({ t: 'lead', e: T(c.querySelector('.eyebrow')), l: T(c.querySelector('b')) }); continue; }
      if (c.matches('.cwkh')) { out.push({ t: 'fig', v: pgFig(c.querySelector('b')), s: T(c.querySelector('.sub')) }); continue; }
      if (c.matches('.dvtop')) {
        const k = c.parentElement.className;
        out.push(row(c, { dot: /st-on\b/.test(k) ? 'good' : /st-(re|connecting)\b/.test(k) ? 'mid' : 'off', b: [...c.querySelectorAll('button')].map(btn), i: undefined })); continue;
      }
      if (c.matches('.dvfacts, .rhtags')) {
        const it = [...c.children].filter(x => !x.matches('a, button')).map(x => [T(x), pgTone(x)]).filter(x => x[0]); if (it.length) out.push({ t: 'tags', it });
        const a = [...c.querySelectorAll('a[href], button')].map(x => ({ l: T(x), i: tap(x) })); if (a.length) out.push({ t: 'p', k: '', r: [], a });
        continue;
      }
      if (c.matches('.stiles.two')) { out.push({ t: 'tiles', it: [...c.children].map(x => row(x)) }); continue; }
      if (c.matches('.hypno')) { const g = c.querySelector(':scope > svg'); if (!g) throw FAIL; out.push({ t: 'pic', g: [pgSvg(g, FAIL)], side: [...c.querySelectorAll('.hl span')].map(T) }); continue; }
      if (c.matches('.zbar')) { out.push({ t: 'bar', l: c.getAttribute('aria-label') || '', thin: c.classList.contains('thin') || undefined, s: shares(c) }); continue; }
      if (c.matches('p.key')) { out.push({ t: 'key', spread: c.classList.contains('hx') || undefined, it: pgKey(c, FAIL) }); continue; }
      // Anything else drawn by width or colour (style, role=img), or a picture inside a paragraph or a table, keeps the
      // whole screen on the page. Icons on buttons, links and rows are fine.
      // The week's logging, one row a stream: its name and the days it was logged, out of seven (the ritual).
      if (c.matches('.rvbean')) { out.push({ t: 'bean', n: +c.dataset.n, l: T(c.querySelector('b')), s: T(c.querySelector('.sub')) }); continue; }
      if (c.matches('.rvlog')) { out.push({ t: 'tb', r: [...c.querySelectorAll('.rvrow')].map(r => [T(r.querySelector(':scope > span:not(.rvdots)')), T(r.querySelector('b')), '', '']) }); continue; }
      // The ruler under an amount (view-food.js scrubber): its range and steps, and the numbers on its long ticks. The
      // shell draws its own and sends each step back (NEV.act pgscrub, the page's SCRUB).
      if (c.matches('.scrub')) {
        const d = c.dataset, n = k => +d[k];
        if (!d.scrub || ![n('v'), n('min'), n('max'), n('step')].every(Number.isFinite) || !(n('step') > 0) || !(n('px') > 0)) throw FAIL;
        out.push({ t: 'rul', k: d.scrub, v: n('v'), min: n('min'), max: n('max'), step: n('step'),
          lab: [...c.querySelectorAll('.tape > span')].map(x => [+(n('min') + parseFloat(x.style.left) / n('px') * n('step')).toFixed(4), T(x)]).filter(x => Number.isFinite(x[0])) });
        continue;
      }
      // What the page moves itself between redraws: the breathing circle and the live heart rate are the shell's to move
      // every frame (Live.kt); the clocks and counts around them are read as words, and the shell is sent them again
      // while they run (shellPush). The morning check's circle holds the live heart rate inside it.
      if (c.matches('.pacer, .mring')) {
        out.push(pgOrb(c)); lv = true;
        if (c.matches('.mring')) walk({ children: [...c.children].filter(x => !x.matches('canvas, svg')) });
        continue;
      }
      // Breathing: the ways to choose from (each with its breath, so the shell can shape Bean to it), the week's bubbles,
      // and how you feel after.
      if (c.matches('.brpats')) { out.push({ t: 'pats', o: [...c.children].map(b => ({ l: T(b.querySelector('b')), s: b.dataset.n, k: b.dataset.v, ph: breathPhases(b.dataset.v, S.settings.brRate), on: b.classList.contains('on') || undefined, i: tap(b) })) }); continue; }
      if (c.matches('.brweek')) { out.push({ t: 'week', o: [...c.children].map(x => [T(x), x.classList.contains('on') ? 1 : 0]) }); continue; }
      if (c.matches('.brfeel')) { out.push({ t: 'felt', o: [...c.children].map(b => ({ l: T(b), on: b.classList.contains('on') || undefined, i: tap(b) })) }); continue; }
      if (c.matches('.mks')) {
        const M = markers();
        out.push({ t: 'marks', o: [...c.children].map((a, n) => { const m = M[n]; return { l: m.t, v: m.v != null ? String(m.v) : '', u: m.u || '', ic: m.ic, c: colourOf(m.c), st: m.st ?? -1, s: m.s, at: m.at ?? null, sc: (m.scale || []).map(x => [x[0], x[1] ? colourOf(x[1]) : '']), i: tap(a) }; }) }); continue;
      }
      if (c.matches('.bpm')) { out.push(pgHr(c)); lv = true; continue; }
      if (c.matches('.lchips')) { const t = [...c.children].map(T).filter(Boolean).join(' · '); if (t) out.push({ t: 'p', k: 'small', r: [[t, '']], a: [] }); lv = true; continue; }
      // The beat explorer: its charts and the beat under the finger are the shell's to draw and move (Beats.kt); its
      // buttons, the selection's bar, the key and the numbers under it are read as usual.
      if (c.matches('section.explorer')) {
        const bx = typeof bxShell === 'function' && bxShell(); if (!bx) throw FAIL;
        for (const k of c.children) {
          cur = k;
          if (k.matches('#bxread')) continue;
          if (k.matches('.bxwrap')) { out.push(bx); continue; }
          if (k.matches('.bxsel')) {
            const s = k.querySelector('.selbar'); if (!s) continue;
            const g = s.querySelector('.grow'); if (g) para(g, '');
            const b = [...s.querySelectorAll('button')].map(btn).filter(x => x.l); if (b.length) out.push({ t: 'btns', b });
            continue;
          }
          walk({ children: [k] });
        }
        continue;
      }
      // The window's Poincaré plot and spectrum, under the explorer's fold: the shell draws them from the explorer's beats.
      if (c.matches('.bxtwo')) { if (!BX.D) throw FAIL; out.push({ t: 'bx2' }); continue; }
      if (c.matches(PG_LIVE) || c.querySelector(PG_LIVE)) lv = true;
      // A photo, the camera or a canvas (the beat explorer) keeps the screen on the page.
      if (c.matches(MEDIA) || [...c.querySelectorAll(MEDIA)].some(x => !x.closest(`${EX}, [aria-hidden=true], section.explorer`))) throw FAIL;
      // A small graphic drawn with boxes (bars for each weekday, a range with its dot, a strip of bands) is one picture.
      if (c.matches('[role=img]') || (drawn(c) && T(c).length <= 60 && !c.querySelector('a[href], button, input, select, textarea, details, table, h2, h3'))) { box(c); continue; }
      if (c.matches('header.top')) {
        title = T(c.querySelector('h1')); eyebrow = T(c.querySelector('.eyebrow'));
        // Its own buttons beside the title (Edit, Share...); Back is the shell's.
        const hb = [...c.querySelectorAll('button:not([aria-label=Back]), a[href]:not([aria-label=Back])')].map(btn).filter(x => x.l);
        if (hb.length) out.push({ t: 'btns', top: true, b: hb });
        continue;
      }
      if (c.matches('nav.jumps')) continue;
      if (c.matches('section.block')) {
        const w = c.querySelector(':scope > .mh a.why');
        const hd = T(c.querySelector(':scope > .mh h2'));
        if (!hd) brk(); else out.push({ t: 'h', l: hd, why: w ? { l: T(w), i: tap(w) } : undefined });
        for (const k of c.children) if (!k.matches('.mh')) walk({ children: [k] });
        continue;
      }
      if (c.matches('section.setgrp')) { out.push({ t: 'h', l: T(c.querySelector('h2')), big: true }); for (const k of c.children) if (!k.matches('h2')) walk({ children: [k] }); continue; }
      if (c.matches('.secttl')) { const w = c.querySelector('a, button'); out.push({ t: 'h', l: T(c.querySelector('h3')), why: w ? { l: T(w), i: tap(w) } : undefined }); continue; }
      if (c.matches('h2, h3, h4')) { out.push({ t: 'h', l: T(c), sm: (c.tagName !== 'H2' && !c.matches('.sech')) || undefined }); continue; }
      if (c.matches('.chips')) { out.push({ t: 'seg', o: [...c.querySelectorAll('button')].map(b => ({ l: T(b), on: b.classList.contains('on'), i: tap(b) })) }); continue; }
      if (c.matches('.wstep')) { const b = c.querySelectorAll(':scope > button.step'); if (b.length !== 2) throw FAIL; out.push({ t: 'amt', v: T(c.querySelector('.grow') || c.querySelector('.num')), dn: tap(b[0]), up: tap(b[1]), l: '' }); continue; }
      if (c.matches('.seg')) { out.push({ t: 'seg', nav: c.classList.contains('subnav2') || undefined, o: [...c.querySelectorAll('button')].map(b => ({ l: T(b), on: b.classList.contains('on'), i: tap(b) })) }); continue; }
      if (c.matches('.opts')) { const l = c.querySelector(':scope > .sub'); if (l) out.push({ t: 'h', l: T(l), sm: true }); for (const k of c.children) if (k !== l) walk({ children: [k] }); continue; }
      if (c.matches('p, .note')) { para(c, c.classList.contains('flag') ? 'flag' : c.classList.contains('note') || c.classList.contains('small') ? 'small' : ''); continue; }
      // More than a name and a value: every column, under its heading, and a row that opens something still does.
      if (c.matches('table') && [...c.rows].some(r => r.cells.length > 2)) {
        const cell = td => [plainText([...td.childNodes].filter(n => !(n.nodeType === 1 && n.matches('i'))).map(n => n.textContent).join(' ')), T(td.querySelector('i'))];
        const head = [...c.rows].find(r => r.querySelector('th'));
        out.push({ t: 'grid', h: head ? [...head.cells].map(T) : [], r: [...c.rows].filter(r => r !== head).map(r => ({ c: [...r.cells].map(cell), i: r.dataset.act ? tap(r) : undefined })) });
        continue;
      }
      if (c.matches('table')) {
        // A cell's <i> is its small second line; a word in the value (span.vw) gives the row its tone.
        const main = td => plainText([...(td?.childNodes || [])].filter(n => !(n.nodeType === 1 && n.matches('i, .vw'))).map(n => n.textContent).join(' '));
        out.push({ t: 'tb', r: [...c.querySelectorAll('tr')].map(tr => {
          const vw = tr.cells[1]?.querySelector('.vw');
          const tone = vw ? (['good', 'bad', 'note'].find(t => vw.classList.contains(t)) || '') : '';
          return [main(tr.cells[0]), main(tr.cells[1]) + (vw ? ` · ${T(vw)}` : ''), `${tr.className.trim()} ${tone}`.trim(), T(tr.cells[0]?.querySelector('i'))];
        }) });
        continue;
      }
      if (c.matches('ul, ol')) {
        for (const li of c.children) {
          const main = li.querySelector(':scope > .rowbtn'), one = main || li.querySelector(':scope > a[href], :scope > button');
          const acts = [...li.querySelectorAll('button, a[href]')].filter(x => x !== main && !main?.contains(x));
          if (one && li.children.length === 1) out.push(row(one));
          else if (li.querySelector('details, table, input, p, ul') || li.matches('.hypno')) walk(li);
          else if (main) out.push(row(main, { b: acts.map(btn) }));
          else if (acts.length) { const r = row(li, { b: acts.map(btn), i: undefined }); if (!r.s && r.v) { r.s = r.v; r.v = undefined; } out.push(r); }
          else if (li.querySelector('.nm') || said(li)) out.push(row(li));
          else walk(li);
        }
        continue;
      }
      if (c.matches('a.navrow, a.mtile')) { const own = c.matches('.card'); if (own) brk(); out.push(row(c)); if (own) brk(); continue; }
      if (c.matches('label.check')) {
        const cb = c.querySelector('input[type=checkbox]'); if (!cb) throw FAIL;
        out.push({ t: 'tog', l: T(c.querySelector('span')) || T(c), s: '', on: cb.checked, i: tap(cb) }); continue;
      }
      if (c.matches('label.toggle')) {
        const cb = c.querySelector('input[type=checkbox]'); if (!cb) throw FAIL;
        out.push({ t: 'tog', l: T(c.querySelector('b')), s: T(c.querySelector('.sub')), on: cb.checked, i: tap(cb) }); continue;
      }
      if (c.matches('.rowb')) { const b = [...c.querySelectorAll('button, a[href]')].map(btn).filter(x => x.l); if (b.length) out.push({ t: 'btns', b }); continue; }
      if (c.matches('button, a[href]')) { if (!c.dataset.hold && said(c)) { out.push(row(c)); continue; } const b = btn(c); if (b.l) out.push({ t: 'btns', b: [b] }); continue; }
      // The barcode page's number box, with its Look up button beside it.
      if (c.matches('.scanman')) {
        const x = c.querySelector('input'); if (!x) throw FAIL;
        out.push({ t: 'in', l: x.getAttribute('aria-label') || '', i: tap(x), v: x.value, ty: 'number', ph: x.placeholder || '' });
        const b = [...c.querySelectorAll('button')].map(btn).filter(y => y.l); if (b.length) out.push({ t: 'btns', b });
        continue;
      }
      // A form's boxes, each with its own label, or bare with the hint inside the box as its name (the quick add).
      if (c.matches('.fgrid')) {
        for (const x of c.children) {
          if (x.matches('label')) field(x);
          else if (x.matches('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]):not([type=color])')) out.push({ t: 'in', l: x.placeholder || x.getAttribute('aria-label') || '', i: tap(x), v: x.value, ty: x.type || 'text', ph: '' });
          else throw FAIL;
        }
        continue;
      }
      // Or by weight: the box, its unit in the name, and what one portion weighs under it.
      if (c.matches('label.weigh')) {
        const x = c.querySelector('input'); if (!x) throw FAIL;
        const u = T(c.querySelector('.f i'));
        out.push({ t: 'in', l: `${T(c.querySelector(':scope > span'))}${u ? ` (${u})` : ''}`, i: tap(x), v: x.value, ty: 'number', ph: '' });
        const sub = T(c.querySelector(':scope > .sub')); if (sub) out.push({ t: 'p', k: 'small', r: [[sub, '']], a: [] });
        continue;
      }
      if (c.matches('label')) { field(c); continue; }
      if (c.matches('.amount')) {
        // The portion's amount is a box you can type in (view-food.js amountBlock): its number and what it counts.
        const b = c.querySelectorAll(':scope > button'), q = c.querySelector('input.qin');
        if (b.length < 2) throw FAIL;
        out.push({ t: 'amt', v: q ? `${q.value} ${T(q.parentElement.querySelector('span'))}`.trim() : T(c.querySelector('.num')), dn: tap(b[0]), up: tap(b[b.length - 1]), l: c.getAttribute('aria-label') || '' });
        continue;
      }
      // What an amount comes to: kcal and the macros, one number each.
      if (c.matches('.pmacs')) { out.push({ t: 'st', s: [...c.children].map(d => [T(d.querySelector('b')), T(d.querySelector('span'))]) }); continue; }
      if (c.matches('.stats')) { out.push({ t: 'st', s: figs(c) }); continue; }
      if (c.matches('details')) {
        const sm = c.querySelector(':scope > summary');
        const { l, s, v, tg } = sm ? pgParts(sm) : { l: '', s: '', v: '', tg: [] };
        out.push({ t: 'det', l, s: s || undefined, v: v || undefined, tg: tg.length ? tg : undefined, open: c.open, i: sm ? tap(sm) : undefined });
        if (c.open) for (const k of c.children) if (k !== sm) walk({ children: [k] });
        continue;
      }
      if (c.matches('input, select, textarea')) throw FAIL; // a loose control with no label: the page's to draw
      if (c.children.length) walk(c); else if (T(c)) para(c, '');
    }
  };
  PGS.miss = '';
  try { walk(root); } catch (e) {
    if (e !== FAIL) throw e;
    // What kept it on the page, for Me › Data checks and the tests: the element the reader could not draw.
    PGS.miss = cur ? `${cur.tagName.toLowerCase()}${typeof cur.className === 'string' && cur.className.trim() ? `.${cur.className.trim().split(/\s+/).join('.')}` : ''}` : '?';
    return null;
  }
  if (!out.length) return null;
  // A page that moves keeps one name while it runs, so a tap lands however often it is read again.
  const sig = pgSig(lv ? root.innerHTML.replace(/\s(style|d|cx|cy|stroke-dasharray|class|data-ph)="[^"]*"/g, '').replace(/>[^<]*</g, '><') : root.innerHTML);
  if (lv) PGS.lv = true;
  PGS.gens = [{ sig, els }, ...PGS.gens.filter(g => g.sig !== sig)].slice(0, 6);
  return { title, eyebrow, sig, blocks: out };
}
// The full pages over a tab that the shell can draw from their own screen: a setting, a person, a lab value's page,
// a recording, the strap, a scan. One the reader cannot draw (a live chart, the camera) stays the page's (PGS.miss).
const PG_PAGES = ['set', 'person', 'beats', 'lab', 'rec', 'strap', 'scan'];
function shellPage(popOK) {
  if (!PG_PAGES.includes(overlay?.type) || overSide() || WIDE.matches || (pop && !popOK) || QUICK.on || pending) return null;
  const view = $('#view'); if (!view?.firstElementChild) return null;
  const r = pgRead(view);
  return r && { key: overlay.type === 'set' ? overlay.key || '' : `${overlay.type}-${overlay.key || ''}`, ...r };
}
// A pop-up sheet over a native tab (an exercise, a cardio session, a lab value...), read the same way (Page.kt GenSheet).
// Your own food's form, saving a plate, the evening ritual, and any amount of a food (the portion sheet, and changing a
// logged one), with its ruler. Over the add page or a full page too, which the shell draws (over), so it stays native.
const PG_INFO = ['exinfo', 'cardioinfo', 'hrvinfo', 'labinfo', 'dayx', 'next', 'cardioadd', 'sess', 'train', 'person', 'recmark', 'recedit',
  'cedit', 'plate', 'ritual', 'portion', 'fedit'];
function shellGen(over) {
  if (!PG_INFO.includes(pop?.kind) || (overlay && !(over && overlay.type === over)) || WIDE.matches || QUICK.on || pending) return null;
  const sh = $('#sheet aside.sheet'); if (!sh) return null;
  const r = pgRead(sh);
  return r && { kind: 'gen', key: sh.dataset.key || pop.kind || '', ...r };
}
// A tap or a typed value from the shell's settings page, on the page's own control, if the page is still the one shown.
function pgDo(r) {
  // The controls are held by reference, a few redraws back, so a value typed and a button pressed straight after it
  // still reach the controls the person saw, as long as those are still on the page.
  const d = r.d || {}, gen = PGS.gens.find(g => g.sig === d.s);
  const el = gen?.els[+d.i]; if (!el?.isConnected || !($('#view')?.contains(el) || $('#sheet')?.contains(el))) return;
  if (r.act === 'pgset') {
    if (!('value' in el) || el.type === 'checkbox') return;
    el.value = String(d.v ?? '').slice(0, 60);
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
    return;
  }
  // A hold-to-delete: the shell has already had the press held for its full time.
  if (el.dataset.swipe) { SWIPE[el.dataset.swipe]?.(el); return; }
  if (el.dataset.hold) { buzz('heavy'); (ACT_HOLD[el.dataset.hold] || ACT[el.dataset.hold])?.(el); return; }
  el.click();
}

// Adding food, drawn by the shell (Food.kt AddScreen) on a phone: the meal, the search, the lists and what the meal
// comes to, read out of the page's own add page (view-food.js addHead, addRows, addFoot). The two forms (Quick add
// and Mine) and any sheet over the list stay the page's. The search is typed in the shell and run here (NEV.query).
function shellAdd(popOK) {
  if (overlay?.type !== 'add' || WIDE.matches || (pop && !popOK) || QUICK.on) return null;
  // Quick add and your own food: their forms, read off the page's own (live) boxes so what is typed in the shell lands there.
  let form = null;
  const fl = [...document.querySelectorAll('#view #rows > li.form')];
  if (fl.length) { const r = pgRead({ children: fl, innerHTML: fl.map(x => x.innerHTML).join('') }); if (!r) return null; form = { key: `form-${cat}`, ...r }; }
  const m = overlay.key, D = shellDom(`${addHead(m)}<footer>${addFoot(m)}</footer>`), acts = el => {
    const d = {}; for (const [a, v] of Object.entries(el?.dataset || {})) if (SHELL_DATA.test(a)) d[a] = v; return d;
  };
  const rows = [...D.querySelectorAll('#rows > li')].map(li => {
    if (li.classList.contains('subhead')) return { kind: 'head', l: shellTxt(li) };
    if (li.classList.contains('empty')) return { kind: 'empty', l: shellTxt(li, '.nm') || shellTxt(li), s: shellTxt(li, '.nm') ? shellTxt(li, '.grow > .sub') : '',
      btns: [...li.querySelectorAll('button[data-act]')].map(b => ({ l: plainText(b.textContent), act: b.dataset.act, d: acts(b) })) };
    if (li.classList.contains('form')) return null;
    const main = li.querySelector('[data-act]') || li, subs = [...li.querySelectorAll('.grow > .sub')].map(x => plainText(x.textContent)).filter(Boolean);
    const plate = li.dataset.act === 'plate' || li.dataset.act === 'thali';
    return {
      kind: plate ? 'plate' : 'food', l: shellTxt(li, '.nm'), s: subs.join(' · '), k: shellTxt(li, '.fk b'), qty: shellTxt(li, '.qty'),
      act: plate ? li.dataset.act : main.dataset.act || '', d: acts(plate ? li : main), id: li.dataset.id || '', yours: !!li.querySelector('.tag'),
      edit: li.querySelector('[data-act="cedit"]') ? 1 : 0, del: plate && li.querySelector('[data-act="delplate"]') ? acts(li.querySelector('[data-act="delplate"]')) : null,
    };
  }).filter(Boolean);
  const F = D.querySelector('footer');
  return {
    m, title: `Add to ${mealName(m).toLowerCase()}`, sub: day === todayKey() ? 'Food · today' : `Food · ${dateLabel(day, { weekday: 'short', day: 'numeric', month: 'short' })}`, k: day,
    meals: MEALS.map(([v, l]) => [v, l]), q: query, find: SHELL.find,
    cats: [...D.querySelectorAll('#chips button')].map(b => ({ c: b.dataset.c, l: plainText(b.firstChild?.textContent || b.textContent), n: shellTxt(b, '.cnt'), on: b.classList.contains('on') })),
    rows, form, foot: { t: shellTxt(F, 'b'), s: shellTxt(F, '.sub'), over: !!F?.querySelector('.down') },
  };
}
// The search typed in the shell: the same as typing in the page's own box.
NEV.query = r => {
  if (typeof r?.q !== 'string' || overlay?.type !== 'add') return;
  query = r.q.slice(0, 60);
  const q = $('#q'); if (q && q.value !== query) q.value = query;
  const rows = $('#rows'); if (rows) paint(rows, addRows(addMeal()));
  shellPush();
};
// The day's timeline on a phone (view-timeline.js vDay), drawn by the shell (Day.kt): the day worked out here, the
// cursor, the zoom and the readout there. Times are epoch ms; the shell shows them on the phone's own clock.
function shellDay() {
  if (overlay?.type !== 'day' || WIDE.matches || pop || QUICK.on) return null;
  const k = tlKeyOf(overlay.key), D = tlData(k), today = todayKey(), nx = shift(k, 1), r = Math.round;
  const base = { k, title: dateLabel(k, { weekday: 'short', day: 'numeric', month: 'short' }),
    eyebrow: k === today ? 'Today' : k === shift(today, -1) ? 'Yesterday' : dateLabel(k, { year: 'numeric' }),
    prev: shift(k, -1), next: nx <= today ? nx : '' };
  if (!D) return Object.assign(base, { none: true });
  const meals = D.ev.filter(e => e.kind === 'meal'), kcal = meals.reduce((n, e) => n + e.kcal, 0), p = meals.reduce((n, e) => n + e.p, 0);
  const st = D.steps ? D.steps.reduce((n, s) => n + s.v, 0) : null, hv = D.hr ? D.hr.v : null;
  const sum = [[D.wake != null ? tlClock(D.wake) : DASH, 'woke'], hv ? [`${Math.min(...hv)}\u2013${Math.max(...hv)}`, 'bpm'] : null,
    st != null ? [fmt(st), 'steps'] : null, meals.length ? [fmt(kcal), `kcal \u00b7 ${p} g protein`] : null].filter(Boolean);
  const chips = D.untimed.map(u => u.kind === 'tag' ? { l: DAYTAGS.find(x => x[0] === u.tag)?.[1] || u.tag, c: 'fuel' }
    : u.kind === 'weight' ? { l: `${r1(u.v)} kg`, c: 'body', i: 'body' } : { l: u.day, c: 'accent', i: 'train' });
  const I = D.insight;
  return Object.assign(base, {
    a: r(D.a), b: r(D.b), wake: D.wake != null ? r(D.wake) : null, bed: D.bed != null ? r(D.bed) : null, sum, chips,
    ev: D.ev.map(e => ({ kind: e.kind, t: r(e.t), end: e.end != null ? r(e.end) : null, approx: !!e.approx, kcal: e.kcal || 0, p: e.p || 0, l: e.kind === 'workout' ? String(e.k || '') : plainText(tlLabel(e)) })),
    hr: D.hr ? { t: D.hr.t.map(r), v: D.hr.v.map(r) } : null,
    steps: D.steps ? D.steps.map(s => [r(s.t), r(s.v)]) : null,
    ins: I ? { kind: I.kind, t: r(I.t), end: r(I.end), text: I.text, usual: I.usual || '', how: EVID.timeline ? '#why-timeline' : '' } : null,
  });
}
// A row swiped in the shell: the same as the page's own swipe (view-food.js SWIPE), on the same entry.
NEV.swipe = r => {
  if (!r || !/^(fdelrow|fagain)$/.test(r.s) || !Number.isInteger(r.i) || !SWIPE[r.s]) return;
  const e = (S.food[day] || [])[r.i];
  if (!e || (r.id && e.id !== r.id)) { render(); return; }
  SWIPE[r.s]({ dataset: { i: String(r.i) } });
};
// A row pinched in the shell: its portion, committed with Undo exactly as the page's own pinch (toys.js).
NEV.portion = r => {
  const list = S.food[day] || [], i = r?.i, e = Number.isInteger(i) ? list[i] : null, q = +r?.q;
  if (!e || (r.id && e.id !== r.id) || !PORTIONS.includes(q)) return;
  if (portionCommit(e, q, list, i)) buzz('notch');
};
// Called after each drawing, and when the quick log opens or closes: where the page is, and Today's figures.
function shellPush() {
  if (!SHELL.on || SHELL.queued) return;
  if (!SHELL.wrapped && typeof toast === 'function') {
    // A toast raised while the shell's Today is on top would be hidden under it: the shell shows it instead.
    const was = toast;
    // eslint-disable-next-line no-global-assign
    toast = function (msg, ms, action) { const r = was.apply(this, arguments); shellToast(msg, ms, action); return r; };
    SHELL.wrapped = true;
  }
  SHELL.queued = true;
  Promise.resolve().then(() => {
    SHELL.queued = false;
    PGS.lv = false;
    let today = null, food = null, heart = null, insights = null, you = null, sheet = null, add = null, dayv = null, watch = null, page = null;
    // A sheet over the add page (holding a food for any amount) is the shell's too, drawn over its add page.
    let addSheet = null;
    // An evidence sheet opened from a page leaves that page underneath (renderPage draws it): the page is read as if it
    // were on top, and the sheet is drawn over it, so neither falls back to the page's own drawing.
    const top = overlay, over = top?.type === 'why' && !!top.under;
    if (over) overlay = top.under;
    try {
    if (overlay?.type === 'add' && pop) try { addSheet = shellGen('add'); } catch (e) { logError(e); }
    if (overlay?.type === 'add') try { add = shellAdd(!!addSheet); } catch (e) { logError(e); }
    if (add && addSheet) sheet = addSheet;
    if (overlay?.type === 'day') try { dayv = shellDay(); } catch (e) { logError(e); }
    if (overlay?.type === 'watch') try { watch = shellWatch(); } catch (e) { logError(e); }
    // A sheet over a full page (a morning's figures over the strap page, a record's edit over Records) is read first,
    // so the page under it is still the shell's while it is up.
    if (PG_PAGES.includes(overlay?.type) && pop) try { addSheet = shellGen(overlay.type); } catch (e) { logError(e); }
    if (PG_PAGES.includes(overlay?.type)) try { page = shellPage(!!addSheet); } catch (e) { logError(e); }
    if (page && addSheet) sheet = addSheet;
    } finally { overlay = top; }
    if (over && (add || dayv || watch || page)) try { sheet = shellWhySheet(); } catch (e) { logError(e); }
    // An evidence sheet opened from a tab leaves that tab underneath, so a native tab stays drawn beneath the shell's sheet.
    const why = overlay?.type === 'why' && !overlay.under, bare = !overlay || why;
    if (tab === 'today' && bare) try { today = shellToday(); } catch (e) { logError(e); }
    if (tab === 'food' && bare) try { food = shellFood(); } catch (e) { logError(e); }
    if (tab === 'recovery' && bare) try { heart = shellHeart(); } catch (e) { logError(e); }
    if (tab === 'review' && bare) try { insights = shellInsights(); } catch (e) { logError(e); }
    if (tab === 'me' && bare) try { you = shellYou(); } catch (e) { logError(e); }
    const screen = !!(today && tab === 'today' || food || heart || insights || you);
    // The weigh-in, the log and the evidence over a native screen are the shell's too (Sheet.kt, Why.kt); over any
    // other they are the page's.
    if (screen && !QUICK.on && !sheet) try { sheet = why ? shellWhySheet() : overlay ? null : pop?.kind === 'weigh' ? shellSheet() : pop?.kind === 'log' ? shellLog() : pop ? shellGen() : null; } catch (e) { logError(e); }
    // While the page's own copy of a sheet the shell drew is still leaving, it is not a cover either.
    const lk = document.querySelector('#sheet .sheet')?.dataset.key || '';
    const leaving = !pop && (/^(weigh-|log$|why-)/.test(lk) || (!!lk && lk === SHELL.gen)) && SHELL.sheet;
    const cover = (!!overlay && !(why && sheet)) || QUICK.on || (!!pop && !sheet) || (document.body.classList.contains('sheet-open') && !sheet && !leaving);
    SHELL.sheet = !!sheet || !!leaving;
    if (sheet?.kind === 'gen') SHELL.gen = sheet.key; else if (!leaving) SHELL.gen = '';
    SHELL.drawn = !cover && screen;
    SHELL.add = !!add || !!dayv || !!watch || !!page;
    // What only the phone knows, so the app's own core can work out its screens (android core/Core.kt).
    const phone = { ck: checkSummary(), backup: !!BACKUP.folder, synced: !!SYNC.status?.granted?.length, version: APP?.version || '', build: BUILD,
      update: buildAge() >= 21 || !!UPD.up, og: ogPlanStale(),
      due: backupDue(), strap: HR.conn === 'on', bpm: HR.bpm || null, recs: recList().length, live: shellStrap(), idle: HR.conn === 'idle' && !HR.mode && !HR.result && !draftFound(), sync: shellSyncNow(), pulling: !!REFRESH.on, said: shellSaid(),
      zepp: !!APP?.zepp, gb: !!APP?.gb, scr: typeof NATIVE.scrAllowed === 'function' ? (nat('scrAllowed') === true ? 'on' : 'ask') : null };
    const msg = JSON.stringify({ tab, cover, wide: WIDE.matches, today, food, heart, insights, you, phone, sheet, add, day: dayv, watch, page, youDue: backupDue(), haptics: S.settings.haptics || 'full', motion: motionOK() });
    if (msg !== SHELL.last) { SHELL.last = msg; nat('shell', msg); }
    // While a screen the shell drew moves (a session's clock, the live heart rate), it is read again twice a second.
    if (PGS.lv && !SHELL.lt) SHELL.lt = setInterval(shellPush, 500);
    else if (!PGS.lv && SHELL.lt) { clearInterval(SHELL.lt); SHELL.lt = 0; }
  });
}
function shellToast(msg, ms, action) {
  if (!SHELL.on || !(SHELL.drawn && !overlay || SHELL.add) || QUICK.on || typeof NATIVE.shellToast !== 'function') return;
  SHELL.toastFn = action && typeof action.fn === 'function' ? action.fn : null;
  nat('shellToast', JSON.stringify({ msg: plainText(msg), ms: ms || 2400, label: SHELL.toastFn ? plainText(action.label) : '' }));
}
// A tap in the shell: the same act as the page's own button, or a link.
// The frame's + always opens the log: a second tap that arrives while it is opening (or one queued while the page
// was still loading) must not shut it again, as the page's own + does. Whatever happens, the frame is then told
// afresh where the page is, so it never keeps its screen over a sheet that opened.
NEV.act = r => {
  if (r?.act === 'pgtap' || r?.act === 'pgset') { try { pgDo(r); } catch (e) { logError(e, 'shell:page'); } shellSync(); return; }
  // Where the shell's beat explorer ended up after a finger lifted (beats.js bxFromShell).
  if (r?.act === 'bxset') { try { if (typeof bxFromShell === 'function') bxFromShell(r.d || {}); } catch (e) { logError(e, 'shell:bx'); } shellSync(); return; }
  // A step on the shell's ruler: the page's own ruler handler, so the amount moves exactly as a drag on the page would.
  if (r?.act === 'pgscrub') {
    const k = r.d?.k, v = +r.d?.v;
    if (/^[a-z]{1,6}$/.test(k || '') && Number.isFinite(v) && typeof SCRUB[k] === 'function' && document.querySelector(`#sheet [data-scrub="${k}"]`)) { try { SCRUB[k](v); } catch (e) { logError(e, 'shell:scrub'); } }
    shellSync(); return;
  }
  try {
    // A link out of a sheet (popnav) carries its place on the button, as the page's own tile does, so the sheet shuts.
    const nav = !!r?.href && /^#[a-z-]{1,30}$/.test(r.href), pn = nav && r?.act === 'popnav';
    if (r?.act === 'log' && pop?.kind === 'log') { /* already open */ }
    else if (r?.act && /^[a-z]{1,20}$/.test(r.act)) {
      const el = document.createElement('button');
      el.dataset.act = r.act;
      if (pn) el.setAttribute('href', r.href);
      for (const [a, v] of Object.entries(r.d || {})) if (/^[a-z]{1,12}$/.test(a)) el.dataset[a] = String(v).slice(0, 60);
      el.hidden = true; document.body.appendChild(el);
      try { el.click(); } finally { el.remove(); }
    }
    // The address already open fires no hashchange: Eating, back to Brief by its pill, then Eating again did nothing.
    if (nav && !pn) { if (r.href === (location.hash || '#today')) route(); else location.hash = r.href; }
  } catch (e) { logError(e, 'shell:act'); }
  shellSync();
};
// The frame asks again when what it was waiting for has not come (Shell.kt): the same message is sent even if unchanged.
function shellSync() { SHELL.last = ''; shellPush(); }
NEV.shellSync = shellSync;
NEV.toastAct = () => { const f = SHELL.toastFn; SHELL.toastFn = null; if (f) f(); };
// Loaded: this file ran to the end.
(self.LOADED ||= []).push('native.js');
