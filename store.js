'use strict';
// Storage with fail-safes. Everything read from disk, an imported file, Halftone or Health Connect passes through
// sanitize(), so damaged or hostile data cannot inject markup, break rendering or grow without bound.
// Copies kept, newest first: the live copy; inside the app a mirror in the app's private files; yesterday's
// automatic backup; and a snapshot taken before anything that removes data, so it can be undone.
const KEY = 'health.v1', SNAP = KEY + '.snap', VERSION = 4;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const LIMITS = { weights: [30, 250], waist: [40, 200], steps: [1, 100000], sleep: [0.5, 24], rhr: [25, 150] };
const MANUAL = ['weights', 'steps', 'sleep'];   // streams the watch can fill; what you type always wins
const BAD = new Set(['__proto__', 'constructor', 'prototype']);
// A date where a value is expected: a string in date form (a list holding one is not one, though it reads as one).
function isDay(v) { return typeof v === 'string' && DATE.test(v); }
// A known id: one of the table's own keys, never one every object has (toString, valueOf).
function own(o, k) { return typeof k === 'string' && Object.hasOwn(o, k); }
const SETTINGS = {
  pace: [Object.keys(PACE), 'steady'], protein: [['std', 'high'], 'std'], prog: [Object.keys(PROGRAMS), 'hfb'],
  rest: [[0, 60, 90, 120, 150, 180, 240], 0], dbStep: [[1, 2, 2.5], 2.5],
  // Reminders on the phone: the morning check and weigh-in, the weekly waist, and an evening look at the food log.
  remAm: [['off', '05:30', '06:00', '06:30', '07:00', '07:30', '08:00', '08:30', '09:00'], 'off'],
  remWk: [['off', '0', '1', '2', '3', '4', '5', '6'], 'off'], remPm: [['off', '20:00', '20:30', '21:00', '21:30', '22:00', '22:30'], 'off'],
  // The morning check (recorded minutes after one to settle, and position) and the Lab's choices.
  strapAuto: [['on', 'off'], 'on'], amAuto: [['on', 'off'], 'on'],
  // Weigh-ins typed in this app are written to Health Connect too, so other apps and devices see them.
  hcWrite: [['on', 'off'], 'on'],
  amPace: [['off', 'on'], 'off'],
  hrvDur: [[60, 120, 180, 300], 60], hrvPos: [['lying', 'sitting'], 'lying'],
  brPat: [['rf', 'long', 'sigh', 'box', 'sit'], 'rf'], brRate: [[4.5, 5, 5.5, 6, 6.5, 7], 6], brMin: [[2, 3, 5, 10, 15, 20], 5], brHaptic: [['on', 'off'], 'on'],
  // How long a session is: grown a step at a time from two minutes (breathPath, lab.js), or the length you set (brMin).
  brLen: [['grow', 'set'], 'grow'],
  spDur: [[60, 120, 180, 300], 120], spPos: [['sitting', 'lying', 'standing'], 'sitting'],
  haptics: [['full', 'subtle', 'off'], 'full'], sound: [['key', 'all', 'off'], 'key'], sndRing: [['follow', 'always'], 'follow'], sndVol: [['soft', 'normal', 'loud'], 'normal'], motion: [['system', 'full', 'reduced'], 'system'], theme: [['system', 'light', 'dark'], 'system'],
  // Evening (view-today.js): from this hour (or from 18:00 with the phone dark) until 5 in the morning Today is the calm one.
  evening: [['off', '20', '21', '22'], '21'],
  // Bean, the creature on Today whose mood is the morning's recovery and whose eyelids are last night's sleep (Pet.kt).
  pet: [['on', 'off'], 'on'],
  // Gestures and opening where you need it (flow.js). Shake to undo is off unless turned on (it replaced 'shake',
  // which was on for everyone who never chose).
  shakeUndo: [['on', 'off'], 'off'], amOpen: [['on', 'off'], 'on'], mealOpen: [['on', 'off'], 'on'],
  // openGym: 'auto' is on once any openGym sets or workouts have arrived, off before (ogOn, opengym.js).
  og: [['auto', 'on', 'off'], 'auto'],
  // The calorie target follows your measured burn once it is reliable (model.js, BURN_FOLLOW); the step target grows with you or is fixed.
  followBurn: [['on', 'off'], 'on'], stepMode: [['auto', 'fixed'], 'auto'],
};
let loadNote = '', saveFailed = false, loadedMain = false, recovered = '';
// When this device last wrote the data, for Storage health (safe.js).
const SAVED = { at: 0 };
// Day tags (insights.js hrvFactors; their words are DAYTAGS in words.js): what the day held that the rest of the data
// cannot show. A day with any tag, or with None, is answered, and what was not tapped on it counts as absent; a day never
// answered stays unknown.
function cleanTags(a) {
  if (!Array.isArray(a)) return null;
  const t = DAYTAGS.map(x => x[0]).filter(x => a.includes(x));
  return t.length > 1 ? t.filter(x => x !== 'none') : t.length ? t : null;
}

// An experiment: the change, the outcome, how many days, the figure fixed at the start (a step target, a bedtime) and
// the day it was ended early. Ids are checked against experiments.js once it is loaded.
function cleanExp(v) {
  if (!obj(v)) return null;
  const known = (o, id) => typeof id === 'string' && /^[a-z]{2,12}$/.test(id) && (!o || Object.hasOwn(o, id));
  const C = typeof EXP_CHANGES === 'undefined' ? null : EXP_CHANGES, O = typeof EXP_OUT === 'undefined' ? null : EXP_OUT;
  const n = num(v.n, 7, 56);
  if (!known(C, v.c) || !known(O, v.o) || n == null) return null;
  const r = { c: v.c, o: v.o, n: Math.round(n) }, x = num(v.x, -720, 30000);
  if (x != null) r.x = Math.round(x);
  if (isDay(v.end)) r.end = v.end;
  return r;
}
// A weekly review as it was saved: what moved, the days logged of seven, one thing to keep and one to change.
function cleanReview(v) {
  if (!obj(v) || num(v.at, 1e12, 1e13) == null) return null;
  const line = x => obj(x) && str(x.t, 80).trim() ? Object.assign({ t: str(x.t, 80).trim() }, typeof x.ev === 'string' && /^[a-z0-9]{1,16}$/i.test(x.ev) ? { ev: x.ev } : {}) : null;
  const l = {};
  if (obj(v.l)) for (const k of ['food', 'wt', 'sl', 'st', 'hrv']) { const n = num(v.l[k], 0, 7); if (n != null) l[k] = Math.round(n); }
  return { at: Math.round(+v.at), m: Array.isArray(v.m) ? v.m.slice(0, 4).map(x => str(x, 60).trim()).filter(Boolean) : [], l, keep: line(v.keep), change: line(v.change), exp: str(v.exp, 120).trim() || null };
}

function num(v, lo, hi) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean' || typeof v === 'object') return null;
  v = Number(v);
  return Number.isFinite(v) && v >= lo && v <= hi ? v : null;
}
function str(v, max) { return typeof v === 'string' ? v.slice(0, max) : ''; }
function obj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
function dated(o, fn, max = 4000) {
  const r = {};
  if (obj(o)) for (const k of Object.keys(o).sort().slice(-max)) if (DATE.test(k)) { const v = fn(o[k], k); if (v != null) r[k] = v; }
  return r;
}
const FOOD_SRC = ['recipe', 'label', 'brand', 'derived', 'ifct', 'usda', 'mine', 'on'];
function cleanFood(e, logged) {
  if (!obj(e)) return null;
  const k = num(e.k, 0, 5000), id = str(e.id, 40), n = str(e.n, 80).trim();
  if (k == null || !id || !n || BAD.has(id)) return null;
  const f = { id, n, u: str(e.u, 40) || '1 serving', k, p: num(e.p, 0, 500) || 0, fb: num(e.fb, 0, 200) || 0, cat: str(e.cat, 12) };
  // Carbs and fat only as a pair: one without the other cannot give the day's split. Absent means unknown, not zero.
  const c = num(e.c, 0, 1000), ft = num(e.ft, 0, 500);
  if (c != null && ft != null) Object.assign(f, { c, ft });
  const g = num(e.g, 1, 5000); if (g != null) f.g = g;
  if (FOOD_SRC.includes(e.src)) f.src = e.src;
  // The pack's barcode, for a food saved from its label: the scanner finds it by this.
  if (typeof e.bc === 'string' && /^\d{8,14}$/.test(e.bc)) f.bc = e.bc;
  if (!logged) return f;
  const q = num(e.q, 0.01, 50);
  if (q == null) return null;
  const t = num(e.t, 1e12, 1e13); if (t != null) f.t = Math.round(t);
  return Object.assign(f, { q, m: MEALS.some(m => m[0] === e.m) ? e.m : 'lunch' });
}
function cleanPlate(x) {
  if (!obj(x)) return null;
  const n = str(x.n, 40).trim(), items = Array.isArray(x.items) ? x.items.slice(0, 30).map(e => cleanFood(e, true)).filter(Boolean) : [];
  return n && items.length ? { n, items } : null;
}
// An exercise is a library id, 'og:' and the number of an exercise from openGym's library, or 'x:' and a name for
// anything else the library does not know.
function liftId(name) {
  if (typeof name !== 'string' || BAD.has(name) || !name || name.length > 64) return null;
  if (own(EXD, name) || /^x:./s.test(name) || (/^og:\d{1,6}$/.test(name) && ogx(name.slice(3)))) return name;
  return (own(OLDNAMES, name) && OLDNAMES[name]) || 'x:' + name.slice(0, 50);
}
function cleanLift(v) {
  if (!obj(v) || !obj(v.ex)) return null;
  const ex = {};
  for (const name of Object.keys(v.ex).slice(0, 30)) {
    const id = liftId(name);
    if (!id || !Array.isArray(v.ex[name])) continue;
    const sets = v.ex[name].slice(0, 12).map(s => Array.isArray(s) ? [num(s[0], 0, 500), num(s[1], 0, 600)] : [null, null]);
    if (sets.some(s => s[0] != null || s[1] != null)) ex[id] = (ex[id] || []).concat(sets).slice(0, 12);
  }
  if (!Object.keys(ex).length) return null;   // an emptied session is not a session
  const prog = own(PROGRAMS, v.prog) ? v.prog : 'hfb', day = str(v.day, 8);
  const r = { prog, day: own(PROGRAMS[prog].days, day) ? day : Object.keys(PROGRAMS[prog].days)[0], ex };
  const sx = {};
  if (obj(v.sx)) for (const id of Object.keys(v.sx).slice(0, 30)) if (own(ex, id) && own(SX, v.sx[id])) sx[id] = v.sx[id];
  if (Object.keys(sx).length) r.sx = sx;
  const t0 = num(v.t0, 1e12, 1e13), t1 = num(v.t1, 1e12, 1e13);
  if (t0 != null) r.t0 = t0;
  if (t1 != null && t0 != null && t1 >= t0) r.t1 = t1;
  // Logged in openGym: the next read from openGym may update it. ow: openGym's own ids for the workouts of that day.
  if (v.src === 'og') {
    r.src = 'og';
    const ow = Array.isArray(v.ow) ? v.ow.filter(x => typeof x === 'string' && x && x.length <= 40 && !BAD.has(x)).slice(0, 6) : [];
    if (ow.length) r.ow = ow;
  }
  return r;
}
// A cardio session from the strap (heart rate and zones), or one typed in by hand (m: 1, with an effort).
// The phone's own step counter. Health Connect names it with a made-up id that differs by phone and changes over time
// (developer.android.com, "Attribution change for on-device steps", June 2026; before that, plain "android"), so one
// phone can appear under several ids on one day. All of them are this phone, and the fullest count stands.
const THIS_PHONE = 'This phone';
function srcKey(x) { return x === 'Android' || /^J[0-9a-f]{32}$/.test(x) ? THIS_PHONE : x; }
function cleanCardio(c) {
  if (!obj(c)) return null;
  const dur = num(c.dur, 1, 36000), t = num(c.t, 1e12, 1e13), kind = str(c.kind, 12);
  if (dur == null) return null;
  const r = { dur };
  if (t != null) r.t = t;
  if (KINDS.some(x => x[0] === kind)) r.kind = kind;
  if (c.m === 1) {
    r.m = 1; r.eff = c.eff === 'vig' ? 'vig' : 'mod';
    r.z = [0, r.eff === 'mod' ? dur : 0, r.eff === 'vig' ? dur : 0, 0];
    return r;
  }
  if (!Array.isArray(c.z)) return null;
  const avg = num(c.avg, 30, 230), max = num(c.max, 30, 230);
  if (avg == null || max == null) return null;
  Object.assign(r, { avg, max, z: [0, 1, 2, 3].map(i => num(c.z[i], 0, 36000) || 0) });
  // The session as it happened: heart rate every 5 seconds (0 where the strap lost contact), and the α1 of each
  // two-minute window of beats with the heart rate it was measured at, from which the threshold estimate comes.
  if (Array.isArray(c.tr)) { const tr = c.tr.slice(0, 1440).map(x => Math.round(num(x, 30, 230) || 0)); if (tr.some(Boolean)) r.tr = tr; }
  if (Array.isArray(c.a1)) {
    const a1 = c.a1.slice(0, 300).filter(x => Array.isArray(x) && num(x[0], 0, 36000) != null && num(x[1], 0.1, 2.5) != null && num(x[2], 30, 230) != null).map(x => [Math.round(x[0]), Math.round(x[1] * 1000) / 1000, Math.round(x[2])]);
    if (a1.length) r.a1 = a1;
  }
  const vt1 = num(c.vt1, 60, 220);
  if (vt1 != null) r.vt1 = Math.round(vt1);
  // Heart-rate recovery: the heart rate at stopping and how far it fell in the next minute.
  const hr0 = num(c.hr0, 40, 230), hrr = num(c.hrr, -30, 120);
  if (hr0 != null && hrr != null) { r.hr0 = Math.round(hr0); r.hrr = Math.round(hrr); }
  return r;
}
// A morning check: RMSSD and heart rate, the share of clean beats, SDNN, and the recorded minute of beats itself
// (RR in ms), so the reading can be looked at again and recalculated if the method ever improves.
function cleanHrv(v) {
  if (!obj(v) || num(v.rmssd, 1, 300) == null || num(v.hr, 25, 220) == null) return null;
  const r = { rmssd: +v.rmssd, hr: +v.hr };
  if (num(v.q, 0, 100) != null) r.q = +v.q;
  if (num(v.sd, 1, 400) != null) r.sd = +v.sd;
  if (num(v.t, 1e12, 1e13) != null) r.t = +v.t;
  hrvExtras(v, r);
  if (v.pos === 'lying' || v.pos === 'sitting' || v.pos === 'standing') r.pos = v.pos;
  const rr = keepRR(v.rr, RR_KEEP); if (rr) r.rr = rr;
  return r;
}
// The fuller measures a reading can carry (hrv.js): pNN50, Poincaré, spectral bands, breathing rate, length.
const HRVX = { pnn: [0, 100], sd1: [0, 400], sd2: [0, 600], hf: [0, 1e6], lf: [0, 1e6], br: [3, 40], dur: [10, 1200] };
function hrvExtras(v, r) { for (const k in HRVX) { const x = num(v[k], ...HRVX[k]); if (x != null) r[k] = x; } return r; }
// A Lab session (lab.js). Only known kinds and known numeric fields survive.
const LABN = { t: [1e12, 1e13], dur: [10, 36000], rate: [1, 30], cyc: [0, 2000], q: [0, 100], hr: [25, 220], rmssd: [1, 400], sd: [1, 400], rsa: [0, 120],
  hr1: [25, 220], hr2: [25, 220], share: [0, 100], best: [1, 30], hrSup: [25, 220], rmSup: [1, 400], hrPeak: [25, 230], hrStd: [25, 220], rmStd: [1, 400], a1: [0.1, 2.5], fe: [1, 3] };
// A Live session keeps its beats (up to about an hour at rest), a reading every 5 seconds, and each marked stretch.
const RR_KEEP = 600, RR_KEEP_LIVE = 4000;
function keepRR(a, max) { const rr = Array.isArray(a) ? a.slice(0, max).map(x => num(x, 250, 2500)).filter(x => x != null).map(Math.round) : []; return rr.length >= 20 ? rr : null; }
function cleanLab(v) {
  if (!obj(v) || !['breathe', 'rf', 'ortho', 'spot', 'live'].includes(v.kind) || num(v.t, 1e12, 1e13) == null) return null;
  const r = { kind: v.kind };
  for (const k in LABN) { const x = num(v[k], ...LABN[k]); if (x != null) r[k] = x; }
  if (v.kind === 'breathe') { if (!['rf', 'long', 'sigh', 'box', 'sit'].includes(v.pat)) return null; r.pat = v.pat; }
  if (v.kind === 'rf') {
    const seg = Array.isArray(v.seg) ? v.seg.slice(0, 8).filter(x => Array.isArray(x) && num(x[0], 1, 30) != null).map(x => [+x[0], num(x[1], 0, 120), num(x[2], 0, 1e7)]) : [];
    if (seg.length < 3 || r.best == null) return null;
    r.seg = seg;
  }
  if (v.kind === 'ortho' && (r.hrSup == null || r.hrStd == null || r.rmSup == null || r.rmStd == null)) return null;
  if (v.kind === 'spot') {
    if (r.rmssd == null || r.hr == null) return null;
    hrvExtras(v, r);
    if (['lying', 'sitting', 'standing'].includes(v.pos)) r.pos = v.pos;
    const rr = keepRR(v.rr, RR_KEEP); if (rr) r.rr = rr;
  }
  if (v.kind === 'live') {
    if (r.rmssd == null || r.hr == null || r.dur == null) return null;
    hrvExtras(v, r);
    const rr = keepRR(v.rr, RR_KEEP_LIVE); if (rr) r.rr = rr;
    // ser: [seconds in, heart rate, RMSSD of the minute before]; seg: [tag, start s, length s, bpm, RMSSD, breaths/min, % clean, α1].
    if (Array.isArray(v.ser)) { const ser = v.ser.slice(0, 720).filter(x => Array.isArray(x) && num(x[0], 0, 36000) != null && num(x[1], 25, 230) != null).map(x => [Math.round(x[0]), Math.round(x[1]), num(x[2], 1, 400) != null ? r1(x[2]) : null]); if (ser.length) r.ser = ser; }
    if (Array.isArray(v.seg)) { const seg = v.seg.slice(0, 16).filter(x => Array.isArray(x) && own(LIVETAGS, x[0]) && num(x[1], 0, 36000) != null && num(x[2], 1, 36000) != null)
      .map(x => [x[0], Math.round(x[1]), Math.round(x[2]), num(x[3], 25, 230), num(x[4], 1, 400), num(x[5], 3, 40), num(x[6], 0, 100), num(x[7], 0.1, 2.5)]); if (seg.length) r.seg = seg; }
  }
  return r;
}
function cleanSleepx(v) {
  if (!obj(v)) return null;
  const r = { d: num(v.d, 0, 1440) || 0, l: num(v.l, 0, 1440) || 0, r: num(v.r, 0, 1440) || 0, w: num(v.w, 0, 1440) || 0, on: num(v.on, -720, 720) };
  for (const [k, lo, hi] of [['off', -720, 2160], ['bed', 0, 1440], ['nap', 0, 1440], ['hr', 25, 150], ['lo', 25, 150]]) { const x = num(v[k], lo, hi); if (x != null) r[k] = x; }
  // The night as it happened: [minutes from going to sleep, length in minutes, stage 1 awake 2 light 3 deep 4 REM].
  if (Array.isArray(v.seg)) {
    const seg = v.seg.slice(0, 200).filter(x => Array.isArray(x) && num(x[0], 0, 1440) != null && num(x[1], 1, 1440) != null && [1, 2, 3, 4].includes(x[2])).map(x => [Math.round(x[0]), Math.round(x[1]), x[2]]);
    if (seg.length) r.seg = seg;
  }
  return r;
}
// Extra daily figures from the watch: distance m, active and total kcal, body fat %, SpO2 % (the day's average), breaths/min,
// VO2max, watch HRV ms, minutes worn; SpO2 in the night's main sleep (its mean, how many readings, the lowest); skin
// temperature in sleep (°C, or the change from the device's baseline when it gives none) and how many readings; metres
// and floors climbed; minutes at 100+ steps a minute; the day's highest body temperature; the watch's stress (1–100)
// and PAI (the 7-day total, and today's).
const WX = { sa: [1, 100000], di: [0, 200000], ak: [0, 10000], tk: [0, 15000], bf: [3, 70], o2: [70, 100], br: [4, 40], vo: [10, 90], hv: [1, 300], wm: [0, 1440], o2n: [70, 100], o2c: [1, 5000], o2l: [50, 100],
  sk: [25, 42], skd: [-5, 5], skc: [1, 5000], el: [0, 10000], fl: [0, 1000], bm: [0, 1440], bt: [34, 43], ss: [1, 100], pai: [0, 1000], pat: [0, 500] };
// wm: minutes the watch was worn that day (model.js wear()), kept for days older than the 45 days of 5-minute heart rate.
// What the last Health Connect read found about freshness: when it read, which app is the watch, and per kind of
// data when its newest record was written (w), the latest moment the data reaches (e) and the app that wrote it.
const FRESH_KINDS = ['steps', 'distance', 'active', 'total', 'sleep', 'heart', 'resting', 'hrv', 'weight', 'bodyfat', 'exercise', 'spo2', 'breathing', 'vo2', 'skin', 'elevation', 'floors', 'cadence', 'bodytemp'];
function cleanFresh(v) {
  if (!obj(v)) return null;
  const r = { read: num(v.read, 1e12, 1e13), watch: str(v.watch, 30) || null, apps: Array.isArray(v.apps) ? v.apps.slice(0, 12).map(x => str(x, 30)).filter(Boolean) : [], k: {}, err: [] };
  if (r.read == null) return null;
  const src = obj(v.k) || v;
  for (const k of FRESH_KINDS) {
    const x = obj(src[k]);
    if (!x) continue;
    const w = num(x.w, 1e12, 1e13), e = num(x.e, 1e12, 1e13);
    if (w != null || e != null) r.k[k] = { w, e, src: str(x.src, 30) || null };
  }
  if (Array.isArray(v.err)) r.err = v.err.slice(0, 8).map(x => str(x, 160)).filter(Boolean);
  return r;
}
// One night of phone use: minutes in each 15-minute step from 20:00 to 04:00, and the five apps used most.
function cleanScr(v) {
  if (!obj(v) || !Array.isArray(v.b) || v.b.length !== 32) return null;
  const a = {};
  if (obj(v.a)) for (const n of Object.keys(v.a).slice(0, 5)) { const m = num(v.a[n], 0, 480); if (m != null && str(n, 30).trim()) a[str(n, 30).trim()] = Math.round(m); }
  return { b: v.b.map(x => Math.round(num(x, 0, 15) || 0)), a };
}
function cleanWx(v) {
  if (!obj(v)) return null;
  const r = {};
  for (const k in WX) { const x = num(v[k], ...WX[k]); if (x != null) r[k] = x; }
  if (v.rp === true) r.rp = true;   // resting HR was estimated from the day's lowest readings
  return Object.keys(r).length ? r : null;
}
// A workout the watch recorded, with its heart rate as a histogram: [[bpm, seconds], ...].
function cleanEx(e) {
  if (!obj(e)) return null;
  const s = num(e.s, 1e12, 1e13), en = num(e.e, 1e12, 1e13);
  if (s == null || en == null || en <= s || en - s > 864e5) return null;
  const h = Array.isArray(e.h) ? e.h.slice(0, 240).map(x => Array.isArray(x) ? [num(x[0], 30, 230), num(x[1], 0, 86400)] : null).filter(x => x && x[0] != null && x[1] != null) : [];
  const r = { s, e: en, k: str(e.k, 24) || 'Workout', src: str(e.src, 30), h, kcal: num(e.kcal, 0, 5000) };
  // Written by openGym: its routine's name, so the session can be matched with the sets openGym's backup brings.
  if (e.og === true) { r.og = true; const ti = str(e.ti, 60).trim(); if (ti) r.ti = ti; }
  return r;
}
function cleanSettings(v) {
  v = obj(v) || {};
  const r = {};
  for (const [k, [allowed, def]] of Object.entries(SETTINGS)) r[k] = allowed.includes(v[k]) ? v[k] : def;
  // Where steps come from: 'auto' (the watch you wear, unless it plainly undercounts), or one source by name.
  r.stepSrc = str(v.stepSrc, 40).trim() || 'auto';
  // A step target you fixed yourself.
  r.stepFixed = num(v.stepFixed, 1000, 30000) != null ? Math.round(v.stepFixed / 100) * 100 : null;
  return r;
}
const GONE = ['steps', 'sleep', 'rhr', 'weights', 'wx', 'sleepx', 'hrd', 'sth', 'ex'];
function gone(v) {
  const r = {};
  for (const s of GONE) {
    r[s] = {};
    const o = obj(v) && obj(v[s]);
    if (o) for (const k of Object.keys(o).slice(-2000)) if ((s === 'ex' ? /^\d{13}$/.test(k) : DATE.test(k)) && o[k] === 1) r[s][k] = 1;
  }
  return r;
}
function sanitize(raw) {
  raw = obj(raw) || {};
  const p = obj(raw.profile) || {}, meta = obj(raw.meta) || {};
  const freq = {};
  for (const [m] of MEALS) {
    freq[m] = {};
    const src = obj(raw.freq) && obj(raw.freq[m]);
    if (src) for (const id of Object.keys(src).slice(0, 400)) if (!BAD.has(id) && id.length <= 40) { const c = num(src[id], 1, 1e6); if (c) freq[m][id] = c; }
  }
  const list = (a, max, fn) => Array.isArray(a) ? a.slice(0, max).map(fn).filter(Boolean) : [];
  const manual = {};
  for (const s of MANUAL) manual[s] = dated(obj(raw.manual) && raw.manual[s], v => v === 1 || v === true ? 1 : null);
  const pairs = {};
  if (obj(raw.pairs)) for (const t of Object.keys(raw.pairs).slice(-400)) {
    const v = raw.pairs[t];
    if (/^\d{13}$/.test(t) && obj(v) && num(v.a, 30, 230) != null && num(v.n, 1, 1e6) != null) pairs[t] = { a: +v.a, n: +v.n };
  }
  // Resting pairs (strap-trends.js): the strap's average over the last 3 of 5 still minutes, keyed by the start of
  // those 3 minutes, with the watch's own reading of the same minutes from Health Connect (h) and/or as typed (w).
  const calr = {};
  if (obj(raw.calr)) for (const t of Object.keys(raw.calr).slice(-200)) {
    const v = raw.calr[t], s = obj(v) && num(v.s, 30, 200);
    if (!/^\d{13}$/.test(t) || s == null) continue;
    const x = { s: Math.round(s * 10) / 10, d: num(v.d, 60, 600) ?? 180, q: num(v.q, 0, 100) ?? null };
    const w = num(v.w, 30, 200), h = obj(v.h), ha = h && num(h.a, 30, 200), hn = h && num(h.n, 1, 1e5);
    if (w != null) x.w = Math.round(w);
    if (ha != null && hn != null) x.h = { a: Math.round(ha * 10) / 10, n: Math.round(hn) };
    // Readings the watch had in those minutes when there were too few to count (a sparse watch outside a workout).
    else { const few = num(v.hn, 0, 2); if (few != null) x.hn = Math.round(few); }
    calr[t] = x;
  }
  // The watch's heart rate minute by minute inside each strap cardio session (keyed by the session's start), for
  // agreement by intensity: one value a minute, null where the watch had too few readings.
  const wmin = {};
  if (obj(raw.wmin)) for (const t of Object.keys(raw.wmin).slice(-300)) {
    const a = raw.wmin[t];
    if (/^\d{13}$/.test(t) && Array.isArray(a) && a.length && a.length <= 600) { const m = a.map(x => num(x, 30, 230)); if (m.some(x => x != null)) wmin[t] = m.map(x => x == null ? null : Math.round(x * 10) / 10); }
  }
  const h9 = obj(meta.h9), tg = obj(meta.tgt);
  const ids = o => { const r = {}; if (obj(o)) for (const id of Object.keys(o).slice(0, 60)) if (own(EXD, id) && isDay(o[id])) r[id] = o[id]; return r; };
  const R = {
    v: VERSION,
    profile: {
      sex: p.sex === 'f' || p.sex === 'm' ? p.sex : ME.sex, dob: isDay(p.dob) ? p.dob : ME.dob,
      h: num(p.h, 120, 230) ?? ME.h, w0: num(p.w0, 30, 250) ?? ME.w0, waist0: num(p.waist0, 40, 200) ?? ME.waist0,
      days: num(p.days, 2, 6) ?? ME.days, equip: p.equip === 'home' || p.equip === 'gym' ? p.equip : ME.equip,
      shoulder: typeof p.shoulder === 'boolean' ? p.shoulder : ME.shoulder,
    },
    settings: cleanSettings(raw.settings),
    // Any positive reading is kept as it came; hold() (sane.js) then moves an implausible one to held, listed in Data checks.
    weights: dated(raw.weights, reading), waist: dated(raw.waist, reading),
    steps: dated(raw.steps, reading), sleep: dated(raw.sleep, reading),
    rhr: dated(raw.rhr, reading), sleepx: dated(raw.sleepx, cleanSleepx), manual,
    wx: dated(raw.wx, cleanWx),
    // Phone use from 20:00 to 04:00, keyed by the morning it ends on (view-recovery.js screenSection), kept a year.
    scr: dated(raw.scr, cleanScr, 366),
    ex: dated(raw.ex, a => { const x = list(a, 20, cleanEx); return x.length ? x : null; }),
    food: dated(raw.food, a => { const x = list(a, 80, e => cleanFood(e, true)); return x.length ? x : null; }),
    full: dated(raw.full, v => v === false || v === true ? v : null),
    // Main meals you said you skipped that day: skipped is not the same as not logged (which is missing, never zero).
    skip: dated(raw.skip, v => { const x = Array.isArray(v) ? [...new Set(v.filter(m => MAIN_MEALS.includes(m)))] : []; return x.length ? x : null; }),
    lifts: dated(raw.lifts, cleanLift), prehab: dated(raw.prehab, v => v === true ? true : null),
    swaps: dated(raw.swaps, v => { const r = {}; if (obj(v)) for (const a of Object.keys(v).slice(0, 12)) if (own(EXD, a) && own(EXD, v[a])) r[a] = v[a]; return Object.keys(r).length ? r : null; }, 30),
    cleared: ids(raw.cleared),
    hrv: dated(raw.hrv, cleanHrv),
    tags: dated(raw.tags, cleanTags),
    // Experiments (experiments.js), by the day each started, and the weekly reviews (week.js), by the Sunday ending each week.
    exps: dated(raw.exps, cleanExp, 200), reviews: dated(raw.reviews, cleanReview, 520),
    lab: dated(raw.lab, a => { const x = list(a, 30, cleanLab); return x.length ? x : null; }),
    // The watch's heart rate through each day, in 5-minute steps (288 a day, 0 where there was none); kept for a year, for the Watch page’s day curves and HR baselines.
    hrd: dated(raw.hrd, a => Array.isArray(a) && a.length === 288 ? a.map(x => Math.round(num(x, 25, 230) || 0)) : null, 366),
    // The watch's steps in each hour of the day by the clock (24, 0 where there were none), for the day's timeline (timeline.js).
    sth: dated(raw.sth, a => Array.isArray(a) && a.length === 24 && a.some(x => num(x, 1, 30000) != null) ? a.map(x => Math.round(num(x, 0, 30000) || 0)) : null, 366),
    // Data you deleted that came from the watch or a scale: a later sync must not bring it back.
    gone: gone(raw.gone),
    cardio: dated(raw.cardio, a => { const x = list(a, 10, cleanCardio); return x.length ? x : null; }),
    pairs, calr, wmin,
    // Each source's own step count for the day ({ app: steps }), so a source can be chosen per metric (stepPick, model.js).
    stb: dated(raw.stb, v => { if (!obj(v)) return null; const r = {}; for (const a of Object.keys(v).slice(0, 8)) { const n = num(v[a], 1, 1e6), nm = srcKey(str(a, 40).trim()); if (n != null && nm) r[nm] = Math.max(r[nm] || 0, Math.round(n)); } return Object.keys(r).length ? r : null; }),
    custom: list(raw.custom, 300, e => cleanFood(e, false)), freq,
    // Your own plates: a meal saved under a name, logged again in one tap. Each item keeps its own numbers.
    plates: list(raw.plates, 40, cleanPlate),
    // Other people who wear the strap (rec.js): their recordings never touch your own data.
    people: typeof cleanPerson === 'function' ? list(raw.people, 40, cleanPerson) : [],
    meta: {
      exported: isDay(meta.exported) ? meta.exported : null, watch: isDay(meta.watch) ? meta.watch : null,
      sync: num(meta.sync, 1e12, 1e13), fresh: cleanFresh(meta.fresh), backup: isDay(meta.backup) ? meta.backup : null,
      // The last backup read back after writing (safe.js): when, where, whether it matched, its checksum.
      bkv: obj(meta.bkv) && num(meta.bkv.at, 1e12, 1e13) != null ? { at: +meta.bkv.at, ok: meta.bkv.ok === true, where: str(meta.bkv.where, 60), sum: str(meta.bkv.sum, 24) } : null,
      h9: h9 && str(h9.id, 64) ? Object.assign({ id: str(h9.id, 64), name: str(h9.name, 40) }, num(h9.t, 1e12, 1e13) ? { t: num(h9.t, 1e12, 1e13) } : {}) : null,
      tgt: tg && num(tg.k, 800, 6000) != null && isDay(tg.at) ? Object.assign({ k: +tg.k, p: num(tg.p, 20, 400) || 0, at: tg.at, sig: str(tg.sig, 80) }, num(tg.d, 500, 9000) != null ? { d: +tg.d } : {}, tg.e ? { e: 1 } : {}) : null,
      // Why the calorie target last moved, and the step target's start and fortnightly review (model.js).
      tnote: obj(meta.tnote) && num(meta.tnote.from, 800, 6000) != null && num(meta.tnote.to, 800, 6000) != null && isDay(meta.tnote.at) ? { from: +meta.tnote.from, to: +meta.tnote.to, at: meta.tnote.at, why: meta.tnote.why === 'burn' ? 'burn' : 'steps', capped: meta.tnote.capped === true, seen: meta.tnote.seen === true } : null,
      stp: obj(meta.stp) && num(meta.stp.t, 1000, 30000) != null && num(meta.stp.base, 1000, 30000) != null && isDay(meta.stp.at)
        ? { t: +meta.stp.t, base: +meta.stp.base, at: meta.stp.at, last: obj(meta.stp.last) && isDay(meta.stp.last.at) ? { from: num(meta.stp.last.from, 0, 30000) || 0, hit: num(meta.stp.last.hit, 0, 400) || 0, of: num(meta.stp.last.of, 0, 400) || 0, raised: meta.stp.last.raised === true, at: meta.stp.last.at } : null } : null,
      edit: num(meta.edit, 1e12, 1e13), welcomed: meta.welcomed === true, seq: num(meta.seq, 0, 1e12) || 0, ver: str(meta.ver, 12) || null, wk: isDay(meta.wk) ? meta.wk : null, imported: str(meta.imported, 40) || null,
      // Reading back through Health Connect's history: the oldest day read so far, empty chunks in a row, and whether it is done.
      back: obj(meta.back) && isDay(meta.back.to) ? { to: meta.back.to, empty: num(meta.back.empty, 0, 99) || 0, done: meta.back.done === true, at: num(meta.back.at, 1e12, 1e13) } : null,
      og: obj(meta.og) && num(meta.og.at, 1e12, 1e13) != null ? { at: +meta.og.at, file: str(meta.og.file, 60), seen: str(meta.og.seen, 90) } : null,
      rf: obj(meta.rf) && num(meta.rf.rate, 3, 10) != null && isDay(meta.rf.at) ? { rate: +meta.rf.rate, at: meta.rf.at } : null,
      ogplan: obj(meta.ogplan) && isDay(meta.ogplan.at) ? { sig: str(meta.ogplan.sig, 16), at: meta.ogplan.at } : null,
      // Each day's weight as last written to Health Connect: what to add, change or take back next time.
      // Answers from a notification already taken in (native.js): id → when, the newest 60.
      acts: obj(meta.acts) ? Object.fromEntries(Object.entries(meta.acts).filter(([k, v]) => /^[\w-]{1,40}$/.test(k) && num(v, 1e12, 1e13) != null).sort((a, b) => b[1] - a[1]).slice(0, 60)) : {},
      hcw: obj(meta.hcw) ? Object.fromEntries(Object.entries(meta.hcw).filter(([k, v]) => DATE.test(k) && num(v, 20, 400) != null).map(([k, v]) => [k, +v])) : {},
    },
    held: cleanHeld(raw.held), ok: cleanOk(raw.ok),
  };
  hold(R);
  return R;
}
// A reading as it came: any positive finite number (zero or less means none was taken). Bounds are sane.js's.
function reading(v) { return num(v, 1e-3, 1e7); }
// Values held back by sane.js, kept exactly as they came, and the ones you said are right.
function cleanHeld(v) {
  const r = {};
  for (const s of HELD) {
    const o = obj(v) && v[s];
    r[s] = s === 'hrv' ? dated(o, cleanHrv) : s === 'food' ? dated(o, a => { const x = Array.isArray(a) ? a.slice(0, 80).map(e => cleanFood(e, true)).filter(Boolean) : []; return x.length ? x : null; }) : dated(o, reading);
  }
  return r;
}
function cleanOk(v) {
  const r = {};
  for (const s of HELD) r[s] = dated(obj(v) && v[s], s === 'food' ? x => x === 1 || x === 2 ? x : null : reading);
  return r;
}

// ---------- reading and writing ----------
// Inside the Android app the data lives in the vault: plain files in the app's private storage (Vault.kt), limited
// only by the phone's free space, written atomically, with a restore point for each of the last 14 days and each
// month. localStorage is kept as a quick second copy while it fits. In a browser, localStorage is the main copy and
// IndexedDB a second one, and the browser is asked to keep both even when space runs low.
// Every save carries a counter (meta.seq): on start the newest readable copy wins, so a copy that missed the last
// save can never overwrite one that has it.
const VH = typeof window !== 'undefined' && window.HealthNative && typeof window.HealthNative.vaultRead === 'function' ? window.HealthNative : null;
const SEQ = { hi: 0 };
const VAULT = { on: !!VH, ok: null, at: 0, bytes: 0, err: '', seq: 0, timer: null, src: '', fails: 0 };
function vaultText() { try { return VH ? VH.vaultRead() : null; } catch (e) { logError(e, 'store:read vault', true); return null; } }
// On open: every copy is checked (safe.js) and the newest whole one is used. A damaged one is repaired from the newest
// good restore point; with none whole, the newest good restore point is used, and the damaged text is set aside.
function load() {
  let lsText, blocked = false;
  try { lsText = localStorage.getItem(KEY); } catch (e) { blocked = true; }
  const census = censusGet();
  const main = lsText == null ? null : checkCopy(lsText, 'local');
  const vault = VH ? checkCopy(vaultText(), 'vault') : null;
  if (main && !main.ok) {
    try { localStorage.setItem(KEY + '.corrupt', String(lsText).slice(0, 4e6)); } catch (e) { logError(e, 'store:set aside', true); }
    logError(new Error(`This phone’s quick copy was ${main.why}`), 'store:open', true);
  }
  if (vault && !vault.ok && vault.why !== 'missing') logError(new Error(`The vault copy was ${vault.why}`), 'store:open', true);
  const vOk = vault?.ok ? vault : null, mOk = main?.ok ? main : null;
  let pick = null;
  // The newest of the two; on a tie the vault, which is written atomically.
  if (vOk && (!mOk || vOk.seq >= mOk.seq)) {
    pick = vOk; VAULT.src = 'vault'; VAULT.seq = vOk.seq; SEQ.hi = Math.max(vOk.seq, mOk?.seq || 0);
    if (main && !main.ok) loadNote = 'This phone’s quick copy was damaged; the app’s own files were complete, so nothing was lost.';
  } else if (mOk) {
    pick = mOk; VAULT.src = 'local'; SEQ.hi = Math.max(mOk.seq, vOk?.seq || 0);
    if (VH && vault?.why !== 'missing') recovered = 'local';
  }
  if (pick) { loadedMain = true; return clockCheck(damaged(pick, census) ? safeRepair(pick, census) : pick.st); }
  // Nothing whole: the newest good restore point.
  const from = (main || vault) ? repairSources()[0] : null;
  if (from) {
    recovered = 'bak'; SEQ.hi = Math.max(SEQ.hi, from.seq);
    loadNote = from.src === 'bak' ? 'Saved data was unreadable. Restored the automatic backup from the day before.'
      : 'Saved data was unreadable. Restored the newest good restore point.';
    logError(new Error(`Restored from ${from.src}`), 'store:open', true);
    return clockCheck(from.st);
  }
  if (main || (vault && vault.why !== 'missing')) loadNote = 'Saved data was unreadable and has been set aside. Restore a point from You › Backup and data, or import your last backup.';
  else if (blocked && !VH) loadNote = 'This browser is blocking storage. Nothing you enter will be kept.';
  return sanitize({});
}
// A save is two parts. The counter moves at once, so nothing can be written over by an older copy; the writing
// itself (the whole of S as text, about half a megabyte with a year of watch data) waits until the frame that shows
// the change has been drawn, and several saves in one moment become one write. A tap therefore answers on its next
// frame instead of after the write. Going to the background, closing, an export or a backup write it at once.
const SAVEQ = { on: false, t: 0 };
function save() {
  hold(S);        // nothing implausible reaches a figure, whatever wrote it (sane.js)
  memo.clear();   // cached figures depend on the data
  if (typeof hcwSoon === 'function') hcwSoon();
  // Always higher than any copy seen, even after an import or an undo brings in an older counter.
  S.meta.seq = SEQ.hi = Math.max(S.meta.seq || 0, SEQ.hi, VAULT.seq || 0) + 1;
  // When this device last changed anything (not a merge from your other device), and its sync file to write (sync.js).
  if (typeof DEV === 'undefined' || !DEV.merging) S.meta.edit = Date.now();
  if (typeof devSoon === 'function') devSoon();
  if (typeof requestAnimationFrame !== 'function' || typeof document === 'undefined' || document.hidden) return saveWrite();
  if (SAVEQ.on) return;
  SAVEQ.on = true; SAVEQ.since = performance.now();
  // After the next frame; and at the latest in 300 ms, since a phone may hold frames back.
  requestAnimationFrame(() => setTimeout(saveQuiet, 0));
  SAVEQ.t = setTimeout(saveQuiet, 300);
}
// The write is one long task (the whole of S as text), which nothing can cut into: while a finger is on the screen
// (a drag begun just after a tap that saved) it waits for the finger to lift, for at most 2 s (app.js WARM.down).
function saveQuiet() {
  if (!SAVEQ.on) return;
  if (typeof WARM !== 'undefined' && WARM.down && performance.now() - SAVEQ.since < 2000) { clearTimeout(SAVEQ.t); SAVEQ.t = setTimeout(saveQuiet, 120); return; }
  saveWrite();
}
// Write now whatever save() has queued.
function saveFlush() { if (SAVEQ.on) saveWrite(); }
// S as text. The watch's heart rate by the minute (S.hrd) is most of it, and a day's array is only ever replaced
// whole (native.js, a merge, a repair), never changed in place: each day's text is kept with the array it came from
// and made again only for a new array, so a save after logging a food does not turn every heart-rate day into text.
const HRDJ = new Map();
function stateText() {
  const h = S.hrd;
  if (!h || typeof h !== 'object' || Array.isArray(h)) return JSON.stringify(S);
  const parts = [];
  for (const k of Object.keys(h)) {
    const v = h[k];
    if (v === undefined || typeof v === 'function') continue;
    let c = HRDJ.get(k);
    if (!c || c[0] !== v) { c = [v, JSON.stringify(v)]; HRDJ.set(k, c); }
    parts.push(`${JSON.stringify(k)}:${c[1]}`);
  }
  for (const k of HRDJ.keys()) if (!(k in h)) HRDJ.delete(k);
  let body;
  S.hrd = undefined;
  try { body = JSON.stringify(S); } finally { S.hrd = h; }
  return `${body.slice(0, -1)}${body.length > 2 ? ',' : ''}"hrd":{${parts.join(',')}}}`;
}
function saveWrite() {
  SAVEQ.on = false; clearTimeout(SAVEQ.t);
  let text;
  try { text = stateText(); } catch (e) { logError?.(e); return; }
  let local = true;
  try { localStorage.setItem(KEY, text); } catch (e) { local = false; if (!VH) logError(e, 'store:write', true); }
  if (local || VH) censusPut(S);
  if (local) SAVED.at = Date.now();
  if (VH) {
    // The vault is the main copy: a full localStorage only means the quick copy lags. The start always picks the newest.
    if (!local) try { localStorage.removeItem(KEY); } catch (e) { /* storage blocked: nothing to free */ }
    // The vault gets this same text (made once, not twice) unless the data changes again first.
    VAULT.text = text; VAULT.textSeq = S.meta.seq;
    clearTimeout(VAULT.timer);
    VAULT.timer = setTimeout(vaultPush, 250);
    saveFailed = VAULT.ok === false && VAULT.fails > 2;
  } else {
    idbQueue(text, S.meta.seq);
    if (!local && !saveFailed && !IDBS.ok) toast('Storage is full or blocked. Export a backup from You › Backup and data now.', 5000);
    saveFailed = !local && !IDBS.ok;
  }
}
function vaultPush() {
  VAULT.timer = null; saveFlush();
  const text = VAULT.textSeq === S.meta.seq && VAULT.text ? VAULT.text : stateText();
  VAULT.text = null;
  try { VH.vaultWrite(text, S.meta.seq || 0); } catch (e) { VAULT.ok = false; VAULT.err = String(e.message || e); VAULT.fails++; logError(e, 'store:vault write', true); }
}
// The phone's own core changed your data (android core/Core.kt): it is read again from the vault. A change of this
// page's own that is not handed over yet goes first; the core merges the two and says so again.
function coreRead() {
  if (SAVEQ.on || VAULT.timer) { saveFlush(); clearTimeout(VAULT.timer); vaultPush(); return false; }
  const raw = vaultText(), st = raw ? sanitize(JSON.parse(raw)) : null;
  if (!st) return false;
  S = st; VAULT.seq = S.meta.seq || 0; SEQ.hi = Math.max(SEQ.hi, VAULT.seq); memo.clear(); HRDJ.clear();
  VH.coreRead(VAULT.seq);
  hcwSoon(); devSoon();
  return true;
}
// The small things kept in this page's own storage (what is folded, what has been seen), handed to the core once a start.
function localKeep() {
  if (!VH || typeof VH.localKeep !== 'function') return;
  const o = {};
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('health.') && !k.startsWith(KEY)) o[k] = localStorage.getItem(k); } VH.localKeep(JSON.stringify(o)); }
  catch (e) { logError(e, 'store:local keep'); }
}
// Called when the app goes to the background: everything queued reaches the disk now.
function flushMirror() {
  saveFlush();
  if (VH) { if (VAULT.timer) { clearTimeout(VAULT.timer); vaultPush(); } try { VH.vaultFlush(); } catch (e) { logError(e, 'store:vault flush'); } }
  else idbFlush();
}
// The vault's answer to each write: it reads the file back and reports its size.
function vaultDone(r) {
  if (!r || r.rec) { if (r?.rec) { VAULT.err = `A recording could not be written: ${r.err}`; logError?.(new Error(VAULT.err)); } return; }
  const was = VAULT.ok;
  VAULT.ok = !!r.ok; VAULT.at = r.at || Date.now(); if (r.bytes) VAULT.bytes = r.bytes;
  if (r.ok) { VAULT.fails = 0; VAULT.err = ''; VAULT.seq = r.seq; if (saveFailed) { saveFailed = false; return true; } vaultSettle(); }
  else { VAULT.fails++; VAULT.err = r.err || 'write failed'; logError?.(new Error(`Saving to the app’s files failed: ${VAULT.err}`));
    if (VAULT.fails === 3) { saveFailed = true; return true; }
    setTimeout(vaultPush, 1000 * VAULT.fails); }
  return was !== VAULT.ok;
}
// Once the vault holds a verified copy, the old browser-side copies are no longer needed: they are removed to leave
// localStorage room for the quick copy. Only after a write the vault confirmed, never before.
function vaultSettle() {
  try {
    if (localStorage.getItem(KEY + '.vault') === '1') return;
    for (const k of [KEY + '.bak', KEY + '.bak.date', SNAP]) localStorage.removeItem(k);
    localStorage.setItem(KEY + '.vault', '1');
  } catch (e) { logError(e, 'store:vault settle'); }
}
// The phone's own engine reads your data too (android engine/Handover.kt). Once per app version, a few seconds after
// the start, it is handed the saved text and this engine's reading of it, keeps a copy, and compares value by value.
// Nothing is changed either way; a difference only means the web side stays in charge, and is logged to be fixed.
const HANDOVER = { sent: false };
function vaultHandover() {
  if (!VH || typeof VH.vaultHandover !== 'function') return null;
  try {
    if (!VH.vaultHandoverDue()) return null;
    const raw = vaultText();
    if (!raw || raw.length < 2) return null;
    if (HANDOVER.sent) return null;
    HANDOVER.sent = true;
    // The app answers later (NEV.handover), so nothing here waits for it; an older one answers at once.
    const t = VH.vaultHandover(raw, JSON.stringify(sanitize(JSON.parse(raw))));
    return t ? handoverIn(JSON.parse(t)) : null;
  } catch (e) { HANDOVER.sent = false; logError(e, 'store:handover', true); return null; }
}
function handoverIn(r) {
  HANDOVER.sent = false;
  if (!r.ok) logError(new Error(`The native engine read the data differently (${r.step}): ${(r.diffs || []).slice(0, 3).join('; ')}`), 'store:handover', true);
  return r;
}
function vaultStats() { try { return VH ? JSON.parse(VH.vaultStats()) : null; } catch (e) { logError(e, 'store:vault stats'); return null; } }
function vaultPoints() { try { return VH ? JSON.parse(VH.vaultPoints()) : []; } catch (e) { logError(e, 'store:restore points', true); return []; } }
// A restore point, read and checked before anything is replaced.
function vaultPoint(kind, name) {
  try { const t = VH?.vaultPoint(kind, name); return t ? sanitize(JSON.parse(t)) : null; } catch (e) { logError(e, 'store:read point ' + name, true); return null; }
}

// ---------- the browser's second copy: IndexedDB ----------
const IDBS = { db: null, ok: false, text: null, seq: 0, timer: null };
function idbOpen() {
  if (IDBS.db || typeof indexedDB === 'undefined') return Promise.resolve(IDBS.db);
  return new Promise(res => {
    try {
      const rq = indexedDB.open('health-state', 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('kv');
      rq.onsuccess = () => { IDBS.db = rq.result; IDBS.ok = true; res(IDBS.db); };
      rq.onerror = () => { logError(rq.error || 'IndexedDB would not open', 'store:second copy'); res(null); };
    } catch (e) { logError(e, 'store:second copy'); res(null); }
  });
}
function idbQueue(text, seq) { IDBS.text = text; IDBS.seq = seq; clearTimeout(IDBS.timer); IDBS.timer = setTimeout(idbFlush, 800); }
async function idbFlush() {
  clearTimeout(IDBS.timer); IDBS.timer = null;
  if (IDBS.text == null) return;
  const db = await idbOpen(), text = IDBS.text, seq = IDBS.seq;
  IDBS.text = null;
  if (!db) { IDBS.ok = false; return; }
  try { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put({ seq, text, at: Date.now() }, 'state'); tx.oncomplete = () => { SAVED.at = Date.now(); }; tx.onerror = () => { IDBS.ok = false; logError(tx.error || 'write failed', 'store:second copy', true); }; } catch (e) { IDBS.ok = false; logError(e, 'store:second copy', true); }
}
// On start in a browser: if IndexedDB has a newer copy than localStorage (localStorage was full or cleared), use it.
async function idbNewer() {
  if (VH) return null;
  const db = await idbOpen();
  if (!db) return null;
  return new Promise(res => {
    try {
      const rq = db.transaction('kv').objectStore('kv').get('state');
      rq.onsuccess = () => { const v = rq.result; if (!v || (v.seq || 0) <= (S.meta.seq || 0)) return res(null); const c = checkCopy(v.text, 'second copy'); if (!c.ok) logError(new Error(`The browser’s second copy was ${c.why}`), 'store:second copy', true); res(c.ok && !c.lost.length ? c.st : null); };
      rq.onerror = () => { logError(rq.error || 'read failed', 'store:second copy'); res(null); };
    } catch (e) { logError(e, 'store:second copy'); res(null); }
  });
}
// Once a day, before anything is written, keep a copy of the last good state (the browser only: the vault keeps its own).
function dailyBackup() {
  if (VH) return;
  try {
    const t = todayKey();
    if (!loadedMain || localStorage.getItem(KEY + '.bak.date') === t) return;
    localStorage.setItem(KEY + '.bak', localStorage.getItem(KEY));
    localStorage.setItem(KEY + '.bak.date', t);
  } catch (e) { logError(e, 'store:daily backup'); }
}
// A typed value marks the day as yours; clearing it hands the day back to the watch.
// A plausible value you typed is your word: it is not held for sitting far from the days around it (the screen asks
// "A typo?" with an undo instead). One outside what a body can do still is (sane.js).
function setManual(stream, k, v) {
  delete S.gone?.[stream]?.[k]; delete S.held?.[stream]?.[k]; delete S.ok?.[stream]?.[k];
  if (v == null) { delete S[stream][k]; delete S.manual[stream]?.[k]; }
  else { S[stream][k] = v; if (S.manual[stream]) S.manual[stream][k] = 1; if (sane(stream, v) && S.ok?.[stream]) S.ok[stream][k] = v; }
}

// ---------- snapshots: every destructive action can be undone ----------
// Before a sync, an import, a restore or a clean-up, the whole state is kept as a copy. Several are kept, newest first,
// so undoing one change never wipes the copy kept before an earlier one, and each Undo goes back to its own copy even
// if another was taken since. In the app each copy is a file in the vault (Vault.kt keeps 8, at most 4 of them from
// syncs); in a browser they share localStorage with the data, so 3 at most and about 2.5 MB together.
const SNAP_N = 3, SNAP_CHARS = 2.5e6;
let snapCache;
function snapLocal() {
  try {
    const v = JSON.parse(localStorage.getItem(SNAP) || 'null');
    // One copy, as earlier versions kept it, becomes a list of one.
    return Array.isArray(v) ? v.filter(obj) : obj(v) && obj(v.data) ? [Object.assign({ id: 's' + v.at }, v)] : [];
  } catch (e) { logError(e, 'store:undo copies', true); return []; }
}
// The copies, newest first: [{ id, at, why }].
function snapList() {
  if (snapCache) return snapCache;
  let L = [];
  if (VH && typeof VH.snapList === 'function') { try { L = JSON.parse(VH.snapList()).map(x => ({ id: str(x.name, 40), at: x.at, why: x.why })); } catch (e) { L = []; logError(e, 'store:undo copies', true); } }
  else L = snapLocal().map(x => ({ id: str(x.id, 40), at: x.at, why: x.why }));
  return (snapCache = L.filter(x => x.id && num(x.at, 1e12, 1e13)).map(x => ({ id: x.id, at: +x.at, why: str(x.why, 80) })).sort((a, b) => b.at - a.at));
}
// Keeps a copy; its id, for that change's Undo, or null if it could not be kept. text: the data already as JSON.
function snapPut(o, sync = false, text = null) {
  snapCache = undefined;
  if (VH) {
    const t = text ? `{"at":${o.at},"why":${JSON.stringify(o.why)},"data":${text}}` : JSON.stringify(o);
    try { return VH.snapAdd(t, !!sync) || null; } catch (e) { logError(e, 'store:keep undo copy', true); return null; }
  }
  const id = `s${o.at}${Math.random().toString(36).slice(2, 6)}`;
  let L = [Object.assign({ id }, o, text ? { data: JSON.parse(text) } : {}), ...snapLocal()].slice(0, SNAP_N);
  while (L.length > 1 && JSON.stringify(L).length > SNAP_CHARS) L.pop();
  for (;;) {
    try { localStorage.setItem(SNAP, JSON.stringify(L)); return id; } catch (e) { if (L.length <= 1) { logError(e, 'store:keep undo copy', true); return null; } L.pop(); }
  }
}
function snapData(id) {
  if (!id) return null;
  if (VH) { try { return JSON.parse(VH.snapGet(id) || 'null'); } catch (e) { logError(e, 'store:read undo copy', true); return null; } }
  return snapLocal().find(x => x.id === id) || null;
}
function snapshot(why, sync = false) { return snapPut({ at: Date.now(), why: str(why, 80), data: S }, sync); }
// Back to one copy (the newest if none is named). What was there is kept as a new copy, so this can be undone too.
function restoreSnapshot(id) {
  try {
    const s = snapData(id || snapList()[0]?.id);
    if (!s || !obj(s.data)) return false;
    const before = S, seq = S.meta.seq || 0;
    S = sanitize(s.data); S.meta.seq = seq; save();
    snapPut({ at: Date.now(), why: 'Before undo', data: before });
    return true;
  } catch (e) { logError(e, 'store:undo', true); return false; }
}

// ---------- what is stored, and cutting old data ----------
const STREAMS = {
  food: ['Food log', ['food', 'full', 'skip']],
  body: ['Weigh-ins and waist', ['weights', 'waist']],
  activity: ['Watch and recovery', ['steps', 'stb', 'sleep', 'sleepx', 'rhr', 'wx', 'ex', 'hrv', 'hrd', 'sth', 'lab', 'scr']],
  training: ['Training', ['lifts', 'cardio', 'prehab', 'swaps']],
};
function usage() {
  let bytes = 0;
  try { bytes = new Blob([JSON.stringify(S)]).size; } catch (e) { bytes = JSON.stringify(S).length; /* no Blob here: characters are close enough */ }
  const groups = Object.entries(STREAMS).map(([g, [label, keys]]) => {
    const days = new Set();
    for (const k of keys) for (const d of Object.keys(S[k] || {})) days.add(d);
    const sorted = [...days].sort();
    return { g, label, days: sorted.length, first: sorted[0] || null };
  });
  const first = groups.map(x => x.first).filter(Boolean).sort()[0] || null;
  return { bytes, groups, first };
}
// Everything dated before `before` in the chosen groups. dry = count only.
function prune(before, groups, dry = false) {
  const n = {}, keys = groups.flatMap(g => STREAMS[g][1]), days = new Set();
  for (const k of keys) {
    n[k] = 0;
    for (const d of Object.keys(S[k] || {})) if (d < before) { n[k]++; days.add(d); if (!dry) delete S[k][d]; }
  }
  if (!dry) {
    for (const s of MANUAL) if (keys.includes(s)) for (const d of Object.keys(S.manual[s])) if (d < before) delete S.manual[s][d];
    if (keys.includes('ex')) { const cut = Date.parse(before + 'T00:00'); for (const o of [S.pairs, S.calr, S.wmin]) for (const t of Object.keys(o || {})) if (+t < cut) delete o[t]; }
  }
  return { n, days: days.size };
}

// ---------- bringing in Halftone ----------
// Halftone kept several profiles in one backup ({app:'halftone', db:{users:{...}}}) or its raw store (forge.v2).
// Its first launch seeded five demonstration sessions at fixed weights; those are recognised and left out.
const HT_SEED = {
  r: { 'incline-db-press': 26, 'neutral-pulldown': 55, 'landmine-press': 30, 'chest-supported-row': 45, 'cable-lateral': 9, 'face-pull': 20, 'hack-squat': 90, rdl: 70, 'leg-press': 140, 'leg-curl': 40, 'standing-calf': 40, 'cable-crunch': 30, 'hip-thrust': 80, 'goblet-squat': 24, 'db-row': 30, 'ez-curl': 25, 'triceps-pushdown': 30 },
  v: { 'incline-db-press': 10, 'neutral-pulldown': 27, 'landmine-press': 12, 'chest-supported-row': 22, 'cable-lateral': 4, 'face-pull': 9, 'hack-squat': 35, rdl: 25, 'leg-press': 60, 'leg-curl': 20, 'standing-calf': 20, 'cable-crunch': 12, 'hip-thrust': 40, 'goblet-squat': 12, 'db-row': 12, 'ez-curl': 10, 'triceps-pushdown': 12 },
};
const HT_DAY = { upperA: ['ul4', 'UA'], lowerA: ['ul4', 'LA'], upperB: ['ul4', 'UB'], lowerB: ['ul4', 'LB'], fullA: ['fb3', 'A'], fullB: ['fb3', 'B'], fullC: ['fb3', 'C'],
  push: ['ppl6', 'P'], pull: ['ppl6', 'U'], legs: ['ppl6', 'L'], push2: ['ppl6', 'P2'], pull2: ['ppl6', 'U2'], legs2: ['ppl6', 'L2'] };
function halftoneProfiles(o) {
  const db = obj(o) && (o.app === 'halftone' || o.app === 'inkplate') ? obj(o.db) : obj(o) && obj(o.users) ? o : null;
  if (!db || !obj(db.users)) return null;
  return Object.entries(db.users).filter(([k, u]) => obj(u) && obj(u.log) && !BAD.has(k)).map(([k, u]) => {
    const conv = halftoneConvert(k, u);
    return { key: k, name: str(u.name, 30) || k, conv };
  });
}
function halftoneConvert(key, u) {
  const seed = HT_SEED[key], lifts = {}, sx = obj(u.sx) || {};
  let sets = 0, seeded = 0;
  const logDays = Object.keys(u.log).filter(d => DATE.test(d)).sort();
  for (const d of logDays) {
    const day = obj(u.log[d]);
    if (!day) continue;
    const ex = {}, rep = {};
    let isSeed = !!seed && gapDays(logDays[0], d) <= 7;
    for (const id of Object.keys(day).slice(0, 30)) {
      const e = obj(day[id]);
      if (!EXD[id] || !e || !Array.isArray(e.sets)) continue;
      const w = num(e.w, 0, 500) ?? 0;
      const done = e.sets.filter(x => obj(x) && x.done && num(x.r, 1, 600) != null).slice(0, 12).map(x => [w, +x.r]);
      if (!done.length) continue;
      ex[id] = done;
      // The demonstration sessions used the seed weight and a fixed pattern: top, top, then one fewer.
      const r = done.map(x => x[1]);
      if (!seed || seed[id] !== w || r[1] !== r[0] || r.slice(2).some(x => x !== r[0] - 1)) isSeed = false;
      const st = obj(sx[d]) && sx[d][id];
      if (SX[st]) rep[id] = st;
    }
    if (!Object.keys(ex).length) continue;
    if (isSeed) { seeded++; continue; }
    // Which programme day it was is not stored per session in Halftone, so it is read from the lifts.
    let best = ['hfb', 'A'], score = -1;
    for (const [pid, P] of Object.entries(PROGRAMS)) for (const [did, D] of Object.entries(P.days)) {
      const hit = D.lifts.filter(l => ex[l[0]]).length;
      if (hit > score) { score = hit; best = [pid, did]; }
    }
    lifts[d] = Object.assign({ prog: best[0], day: best[1], ex }, Object.keys(rep).length ? { sx: rep } : {});
    sets += Object.values(ex).reduce((a, s) => a + s.length, 0);
  }
  const weights = {}, cardio = {};
  if (obj(u.hc)) for (const d of Object.keys(u.hc)) { const w = reading(u.hc[d]?.wt); if (DATE.test(d) && w != null) weights[d] = r1(w); }
  const KIND = { 'incline-walk': 'incline', bike: 'cycle', rower: 'row', intervals: 'cardio' };
  if (obj(u.cardio)) for (const d of Object.keys(u.cardio)) {
    const c = obj(u.cardio[d]), min = num(c?.min, 1, 300);
    if (DATE.test(d) && min != null) cardio[d] = [{ t: num(c.at, 1e12, 1e13) ?? Date.parse(d + 'T18:00'), kind: KIND[c.id] || 'cardio', dur: min * 60, m: 1, eff: c.id === 'intervals' ? 'vig' : 'mod' }];
  }
  return { lifts, weights, cardio, sets, seeded, days: Object.keys(lifts).length };
}
// Adds Halftone's sessions without touching anything already in Health: a day you trained in both keeps Health's.
function halftoneMerge(conv) {
  const got = { days: 0, weights: 0, cardio: 0 };
  for (const [d, L] of Object.entries(conv.lifts)) { const c = cleanLift(L); if (c && !S.lifts[d]) { S.lifts[d] = c; got.days++; } }
  for (const [d, w] of Object.entries(conv.weights)) if (S.weights[d] == null) { S.weights[d] = w; S.manual.weights[d] = 1; got.weights++; }
  for (const [d, a] of Object.entries(conv.cardio)) if (!S.cardio[d]) { const x = a.map(cleanCardio).filter(Boolean); if (x.length) { S.cardio[d] = x; got.cardio++; } }
  return got;
}

// Derived figures are recomputed at most once per render; save() clears them.
const memo = new Map();
// Each clear starts a new generation, so work done ahead of time (app.js warm) knows when it is out of date.
memo.gen = 0; { const clr = memo.clear.bind(memo); memo.clear = () => { memo.gen++; clr(); }; }
function cached(key, fn) { if (!memo.has(key)) memo.set(key, fn()); return memo.get(key); }
// Loaded: this file ran to the end.
(self.LOADED ||= []).push('store.js');
