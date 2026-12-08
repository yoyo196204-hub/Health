'use strict';
// The bridge to the Android app. Inside the app, window.HealthNative is injected and the phone's
// Health Connect, Bluetooth and file pickers are used directly. In Chrome it is absent and web fallbacks run.
const NATIVE = window.HealthNative || null;
const NEV = {};
window.__fromNative = (ev, data) => { try { NEV[ev]?.(data); } catch (e) { console.error(e); logError(e); } };
function nat(method, ...args) { try { return NATIVE?.[method]?.(...args) ?? null; } catch (e) { console.error(e); logError(e); return null; } }
function parse(s) { try { return JSON.parse(s); } catch (e) { return null; } }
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

// ---------- Health Connect ----------
const SYNC = { busy: false, err: '', status: null, got: null, at: 0, zepp: 0, timer: null };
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
  const w = S.meta.fresh?.watch;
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
NEV['hc-status'] = st => { SYNC.status = st; autoSync(); hcwSoon(); renderSoft(); };
NEV['hc-data'] = P => {
  SYNC.busy = false; clearTimeout(SYNC.timer);
  if (P && !P.error && DATE.test(P.to) && P.to < todayKey()) return backIn(P);
  if (!P || P.error) SYNC.err = P?.error || 'Health Connect did not answer.';
  else {
    SYNC.got = mergeSync(P); S.meta.sync = Date.now();
    // Kept with the data, so the app can always say how old the newest watch data is, not just when it last asked.
    const f = cleanFresh(Object.assign({}, obj(P.fresh) || {}, { read: num(P.read, 1e12, 1e13) || Date.now(), err: Array.isArray(P.errors) ? P.errors : [] }));
    if (f) S.meta.fresh = f;
    save();
    widgetPush();
    setTimeout(backStep, 1500);
  }
  renderSoft();
};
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
  Object.assign(SYNC, { busy: true, err: '', at: Date.now() });
  clearTimeout(SYNC.timer);
  SYNC.timer = setTimeout(() => { if (SYNC.busy) SYNC.busy = false; }, SYNC_WAIT * 2);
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
NEV.resume = () => { batteryFreeAt = 0; rollDay(); if (hcBgIn()) widgetPush(); strapAuto(); if (!zeppBack()) autoSync(); autoBackup(); ogAuto(); renderSoft(); };
NEV.pause = () => { remindPlan(); flushMirror(); widgetPush(); };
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
  for (const [k, x] of Object.entries(F.k)) if (x.w && (!F.watch || x.src === F.watch) && (!best || x.w > best.w)) best = { k, ...x };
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
    const st = num(d.st, ...LIMITS.steps);
    if (st != null) { any = true; got.steps++; if (!S.manual.steps[k] && !no('steps', k)) S.steps[k] = Math.round(st); }
    const sx = cleanSleepx(d.sl), tot = sx ? sx.d + sx.l + sx.r + (sx.nap || 0) : 0;
    if (sx && tot >= 30 && tot <= 1440) { any = true; got.sleep++; if (!no('sleepx', k)) S.sleepx[k] = sx; if (!S.manual.sleep[k] && !no('sleep', k)) S.sleep[k] = Math.round(tot / 6) / 10; }
    const rh = num(d.rh ?? d.rp, ...LIMITS.rhr);
    if (rh != null) { any = true; got.rhr++; if (!no('rhr', k)) S.rhr[k] = Math.round(rh); }
    const w = num(d.wt, ...LIMITS.weights);
    if (w != null) { got.weight++; if (!S.manual.weights[k] && !no('weights', k)) S.weights[k] = r1(w); }
    // Minutes worn, from the day's 5-minute heart rate, kept after the curve itself is let go at 45 days.
    const wm = d.wm ?? (Array.isArray(d.hd) && d.hd.length === 288 ? wornMin(d.hd.map(v => num(v, 25, 230) || 0)) : null);
    const x = cleanWx(Object.assign({}, d, { rp: d.rh == null && d.rp != null, wm }));
    if (x && !no('wx', k)) S.wx[k] = x;
    // The day's heart rate in 5-minute steps, for the 24-hour curve.
    if (Array.isArray(d.hd) && d.hd.length === 288 && !no('hrd', k)) { const h = d.hd.map(v => Math.round(num(v, 25, 230) || 0)); if (h.filter(Boolean).length >= 12) S.hrd[k] = h; }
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
  return got;
}

// ---------- files, sharing and backup ----------
function saveText(name, text, mime = 'application/json') {
  if (NATIVE) return nat('saveFile', name, mime, text);
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
NEV['file-saved'] = r => toast(r?.ok ? `Saved ${r.name || ''}`.trim() : r?.msg || 'Not saved');
function shareText(title, text) {
  if (NATIVE) return nat('share', title, text);
  if (navigator.share) return navigator.share({ title, text }).catch(() => {}); // rejects when you close the share sheet
  navigator.clipboard?.writeText(text).then(() => toast('Copied to clipboard'), () => toast('Could not copy'));
}
// The app writes a copy of everything to a folder you choose, once a day. It survives uninstalling the app.
const BACKUP = { folder: null };
function backupInfo() { if (NATIVE) BACKUP.folder = parse(nat('backupStatus'))?.folder || null; }
function autoBackup(force) {
  if (!NATIVE || !BACKUP.folder || (!force && S.meta.backup === todayKey())) return;
  nat('backupWrite', backupText(), !!force);
}
NEV.backup = r => {
  if (r?.folder !== undefined) BACKUP.folder = r.folder;
  if (r?.written) { S.meta.backup = todayKey(); save(); if (r.manual) toast('Backed up'); }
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
function refreshAll() {
  if (REFRESH.on) return;
  Object.assign(REFRESH, { on: true, t: Date.now(), before: dataCounts() });
  rollDay();
  ptrSpin(true);
  if (NATIVE) {
    SYNC.err = '';
    if (SYNC.status?.granted?.length) syncNow(); else hcCheck();
    ogAuto(true); autoBackup();
  }
  const finish = () => {
    if (NATIVE && (SYNC.busy || OGF.busy) && Date.now() - REFRESH.t < 15000) return setTimeout(finish, 250);
    REFRESH.on = false; ptrSpin(false); render();
    const line = refreshLine(REFRESH.before, dataCounts());
    buzz(SYNC.err ? 'warn' : 'ok'); toast(line, 3200);
  };
  setTimeout(finish, 650);
}

// ---------- reminders on the phone ----------
// The app works out what is due over the next week and hands the phone a list of notifications; each time it is
// opened or left, the list is worked out again, so a check already done today is not reminded about.
function remindItems() {
  const s = S.settings, out = [], now = Date.now(), at = (k, t) => Date.parse(`${k}T${t}`);
  const strap = S.meta.h9 || Object.keys(S.hrv).length;
  for (const k of range(8, shift(todayKey(), 7))) {
    const today = k === todayKey();
    if (s.remAm !== 'off') {
      const hrv = strap && !(today && S.hrv[k]), wt = !(today && S.weights[k] != null);
      if (hrv || wt) out.push({ id: 'am' + k, at: at(k, s.remAm), title: hrv ? 'Morning check' : 'Weigh in',
        text: hrv ? `Before getting up: wet the H9, two minutes lying still.${wt ? ' Then weigh in.' : ''}` : 'After the toilet, before food or water.', hash: hrv ? 'recovery' : 'today' });
    }
    if (s.remWk !== 'off' && new Date(k + 'T12:00').getDay() === +s.remWk) {
      const last = Object.keys(S.waist).sort().pop();
      if (!last || gapDays(last, k) >= 6) out.push({ id: 'wk' + k, at: at(k, s.remAm !== 'off' ? s.remAm : '08:00') + 15 * 6e4, title: 'Waist, once a week', text: 'Midway between the lowest rib and the hip bone, after breathing out.', hash: 'today' });
    }
    if (s.remPm !== 'off' && !(today && mainMeals(k) >= 3)) {
      const t = today ? totals(k) : null;
      out.push({ id: 'pm' + k, at: at(k, s.remPm), title: 'Food log', text: t && t.n ? `${fmt(t.k)} kcal and ${Math.round(t.p)} g protein logged today. Anything missing?` : 'Log today’s meals while you remember them: whole days are what the burn estimate learns from.', hash: 'today' });
    }
  }
  return out.filter(x => x.at > now + 6e4).slice(0, 24);
}
function remindPlan() { if (NATIVE && typeof NATIVE.remind === 'function') nat('remind', JSON.stringify(remindItems())); }
function remindOn() { return ['remAm', 'remWk', 'remPm'].some(k => S.settings[k] !== 'off'); }
const REMIND = { allowed: null };
function remindStatus() { if (NATIVE && typeof NATIVE.remindAllowed === 'function') REMIND.allowed = nat('remindAllowed') === true; }
NEV.remind = r => { REMIND.allowed = !!r?.allowed; if (!REMIND.allowed) toast('Notifications are off for Health in the phone’s settings', 5000); remindPlan(); renderSoft(); };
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
// Loaded: this file ran to the end.
(self.LOADED ||= []).push('native.js');
