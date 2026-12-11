'use strict';
// The day as one story (drawn by view-timeline.js): when you woke, ate, moved and trained, how heart rate and steps ran
// through it, and where you slept, all on one axis of real time. Pure: everything here is worked out from S (or any
// store passed in) and nothing touches the page, so test/run.js checks it directly.
//
// Time. The axis is real time (ms since 1970), so a day the clocks go forward is 23 hours long and one they go back is 25.
// The watch files heart rate and steps by the clock (5-minute and hourly bins of the local day), so each bin is turned
// into a moment through the local calendar: a bin in the hour the clock skipped has no moment and is left out, and the
// hour that happens twice holds one bin, drawn at its first occurrence, with a gap where the second would be.
//
// What it does not do: invent. A layer with no data that day is not returned. A food logged without a time is placed at
// your own usual time for that meal (the median of the meals you did time over the last four weeks, else a plain
// default) and marked approximate, so it is drawn hollow and never used for a gap. Caffeine, alcohol and the other day
// tags carry no time: they are facts of the day, shown beside the axis, never on it.

const TL = {
  MEAL_AT: { breakfast: 480, lunch: 780, snack: 990, dinner: 1200 },
  HR_BUCKETS: 360,           // the heart-rate line is kept to at most twice this many points, its highs and lows intact
  GAP: 12 * 60000,           // heart-rate points further apart than this are a gap, not a line
  CLUSTER: 30 * 60000,       // timed foods within this of the first are one meal
  PROTEIN_MEAL: 10,          // grams: a meal with this much protein or more counts as a protein meal
  PAD: 30 * 60000,           // the axis runs from half an hour before waking to half an hour after going to sleep
};
// What each kind of event is, for ordering events at the same moment: the night first, food before training.
const TL_ORDER = { night: 0, wake: 1, check: 2, meal: 3, lift: 4, workout: 5, cardio: 6, lab: 7, bed: 8 };

// The moment a time on the clock of day k happens: min minutes after its midnight (negative is the evening before, past
// 1440 the night after). null for a time the clock skipped.
function tlAt(k, min) {
  const [y, m, d] = k.split('-').map(Number), D = new Date(y, m - 1, d, 0, Math.round(min));
  const want = ((Math.round(min) % 1440) + 1440) % 1440;
  return D.getHours() * 60 + D.getMinutes() === want ? D.getTime() : null;
}
// Day k from its first moment to the next day's: 23, 24 or 25 hours.
function tlBounds(k) {
  const [y, m, d] = k.split('-').map(Number), t0 = new Date(y, m - 1, d).getTime(), t1 = new Date(y, m - 1, d + 1).getTime();
  return { t0, t1, hours: Math.round((t1 - t0) / 36e5) };
}

// A dense line kept to at most 2 × n points: the time span is cut into n buckets and each keeps its lowest and its
// highest point, in the order they happened (M4, Jugel 2014, without the first and last). No peak or trough is lost, so
// a line drawn from it looks the same as one drawn from every point at any width up to n pixels.
function tlDown(t, v, n = TL.HR_BUCKETS) {
  const N = t.length;
  if (N <= 2 * n) return { t: t.slice(), v: v.slice() };
  const a = t[0], span = t[N - 1] - a || 1, ot = [], ov = [];
  let i = 0;
  for (let b = 0; b < n && i < N; b++) {
    const end = b === n - 1 ? Infinity : a + span * (b + 1) / n;
    let lo = -1, hi = -1;
    for (; i < N && t[i] < end; i++) {
      if (lo < 0 || v[i] < v[lo]) lo = i;
      if (hi < 0 || v[i] > v[hi]) hi = i;
    }
    if (lo < 0) continue;
    const [p, q] = lo <= hi ? [lo, hi] : [hi, lo];
    ot.push(t[p]); ov.push(v[p]);
    if (q !== p) { ot.push(t[q]); ov.push(v[q]); }
  }
  return { t: ot, v: ov };
}

// Your own usual minute of the day for a meal: the median over the last four weeks of the meals you timed.
function tlMealAt(m, k, src = S) {
  const mins = [];
  for (let i = 1; i <= 28; i++) {
    const d = shift(k, -i), B = tlBounds(d);
    for (const f of src.food[d] || []) if (f.m === m && f.t >= B.t0 && f.t < B.t1 + 6 * 36e5) mins.push(Math.round((f.t - B.t0) / 60000));
  }
  if (mins.length < 3) return TL.MEAL_AT[m] ?? 780;
  mins.sort((a, b) => a - b);
  return mins[mins.length >> 1];
}

// The meals of day k: timed foods within half an hour of each other as one meal at the first's time, then foods with no
// time, by meal, at your usual time for it (approx).
function tlMeals(k, src = S, timedOnly = false) {
  const all = src.food[k] || [], out = [];
  const add = (fs, t, approx) => {
    const kcal = fs.reduce((n, f) => n + f.k * f.q, 0), p = fs.reduce((n, f) => n + f.p * f.q, 0);
    out.push({ kind: 'meal', t, m: fs[0].m, kcal: Math.round(kcal), p: Math.round(p), n: fs.length, names: fs.slice(0, 3).map(f => f.n), approx });
  };
  const timed = all.filter(f => f.t != null).sort((a, b) => a.t - b.t);
  for (let i = 0; i < timed.length;) {
    const t = timed[i].t, g = [];
    while (i < timed.length && timed[i].t - t <= TL.CLUSTER) g.push(timed[i++]);
    add(g, t, false);
  }
  if (!timedOnly) for (const [m] of MEALS) {
    const fs = all.filter(f => f.t == null && f.m === m);
    if (fs.length) { const t = tlAt(k, tlMealAt(m, k, src)); if (t != null) add(fs, t, true); }
  }
  return out;
}

// Points of the watch's 5-minute heart rate for day d, between a and b.
// A day of 24 hours has no clock change in it, so its bins are its midnight plus their minutes; only a day the clocks
// change goes through the calendar bin by bin.
function tlHrd(d, a, b, src, t, v) {
  const h = src.hrd?.[d];
  if (!h) return;
  const B = tlBounds(d), even = B.hours === 24;
  if (B.t1 < a || B.t0 > b) return;
  for (let i = 0; i < 288; i++) {
    if (!h[i]) continue;
    const at = even ? B.t0 + Math.round(i * 5 + 2.5) * 60000 : tlAt(d, i * 5 + 2.5);
    if (at != null && at >= a && at <= b) { t.push(at); v.push(h[i]); }
  }
}

// Everything about day k for the timeline. null when the day holds nothing that has a time. lite: the events and steps
// only (no heart rate, no sentence), for reading your usual over the weeks before.
function tlDay(k, src = S, lite = false) {
  const B = tlBounds(k), next = shift(k, 1), prev = shift(k, -1), ev = [], untimed = [];
  // Last night, and waking: the night is filed under the morning it ends, its times in minutes from that midnight.
  const sx = src.sleepx[k];
  let wake = null, bed = null;
  if (sx && sx.on != null) {
    const len = sx.off != null && sx.off > sx.on ? sx.off - sx.on : sx.bed || sx.d + sx.l + sx.r + sx.w;
    const on = tlAt(k, sx.on), off = tlAt(k, sx.on + len);
    if (on != null && off != null && off > on) {
      wake = off;
      ev.push({ kind: 'night', t: on, end: off, h: r1((off - on) / 36e5), seg: sx.seg || null });
      ev.push({ kind: 'wake', t: off });
    }
  }
  // Going to sleep tonight: the next morning's night, from its start.
  const sn = src.sleepx[next];
  if (sn && sn.on != null) { const t = tlAt(next, sn.on); if (t != null && t > (wake ?? B.t0)) { bed = t; ev.push({ kind: 'bed', t }); } }
  const H = src.hrv[k];
  if (H?.t) ev.push({ kind: 'check', t: H.t, rmssd: Math.round(H.rmssd), hr: Math.round(H.hr) });
  for (const m of tlMeals(k, src, lite)) ev.push(m);
  const L = src.lifts[k];
  if (L?.t0) ev.push({ kind: 'lift', t: L.t0, end: L.t1 && L.t1 > L.t0 ? L.t1 : L.t0 + 60 * 60000, day: L.day, sets: Object.values(L.ex).reduce((n, s) => n + s.length, 0), approx: !L.t1 });
  else if (L) untimed.push({ kind: 'lift', day: L.day });
  for (const x of src.ex[k] || []) ev.push({ kind: 'workout', t: x.s, end: x.e, k: x.k, kcal: x.kcal });
  for (const c of src.cardio[k] || []) if (c.t) ev.push({ kind: 'cardio', t: c.t, end: c.t + c.dur * 1000, ck: c.kind || 'other', avg: c.avg ?? null, max: c.max ?? null });
  for (const x of src.lab[k] || []) if (x.dur) ev.push({ kind: 'lab', t: x.t, end: x.t + x.dur * 1000, lk: x.kind });
  for (const g of src.tags[k] || []) if (g !== 'none') untimed.push({ kind: 'tag', tag: g });
  if (src.weights[k] != null) untimed.push({ kind: 'weight', v: src.weights[k] });
  ev.sort((a, b) => a.t - b.t || TL_ORDER[a.kind] - TL_ORDER[b.kind]);

  // The axis: from waking to going to sleep, widened to take in anything that happened outside them, half an hour
  // either side. Without a night either way, the day's first and last event; without events, the waking hours of a
  // clock day where the watch has a curve.
  const inDay = ev.filter(e => e.kind !== 'night');
  let a = wake ?? (inDay.length ? inDay[0].t : null), b = bed ?? (inDay.length ? Math.max(...inDay.map(e => e.end ?? e.t)) : null);
  const hasCurve = !!(src.hrd?.[k] || src.sth?.[k]);
  if (a == null && !hasCurve) return null;
  if (a == null) a = B.t0 + 6 * 36e5;
  if (b == null || b - a < 6 * 36e5) b = Math.max(b ?? 0, hasCurve ? B.t1 - 36e5 : a + 6 * 36e5);
  for (const e of inDay) { a = Math.min(a, e.t); b = Math.max(b, e.end ?? e.t); }
  a = Math.max(a - TL.PAD, B.t0 - 6 * 36e5); b = Math.min(b + TL.PAD, B.t1 + 9 * 36e5);

  // Heart rate: the watch's 5-minute curve, replaced inside a strap session by its 5-second trace, and a Lab session's
  // readings. Then kept to TL.HR_BUCKETS buckets with every high and low.
  let t = [], v = [];
  if (!lite) { tlHrd(prev, a, b, src, t, v); tlHrd(k, a, b, src, t, v); tlHrd(next, a, b, src, t, v); }
  // Each dense trace in turn: the watch's points inside it dropped, the two sorted lines merged in one pass.
  const dense = [];
  if (!lite) for (const c of src.cardio[k] || []) if (c.t && c.tr) { const dt = [], dv = []; for (let i = 0; i < c.tr.length; i++) if (c.tr[i] > 0) { dt.push(c.t + i * 5000); dv.push(c.tr[i]); } dense.push([dt, dv]); }
  if (!lite) for (const x of src.lab[k] || []) if (x.ser) { const dt = [], dv = []; for (const q of x.ser) if (q[1] > 0) { dt.push(x.t + q[0] * 1000); dv.push(q[1]); } dense.push([dt, dv]); }
  for (const [dt, dv] of dense) {
    if (!dt.length) continue;
    const s = dt[0], e = dt[dt.length - 1], nt = [], nv = [];
    let i = 0, j = 0;
    while (i < t.length || j < dt.length) {
      if (i < t.length && t[i] >= s && t[i] <= e) { i++; continue; }
      if (j >= dt.length || (i < t.length && t[i] < dt[j])) { nt.push(t[i]); nv.push(v[i]); i++; } else { nt.push(dt[j]); nv.push(dv[j]); j++; }
    }
    t = nt; v = nv;
  }
  const raw = { t, v }, hr = t.length >= 2 ? tlDown(t, v) : null;

  // Steps in each hour by the clock, today's and, past midnight, tomorrow's.
  const steps = [];
  for (const d of [k, next]) {
    const h = src.sth?.[d];
    if (!h) continue;
    const B = tlBounds(d), even = B.hours === 24;
    for (let i = 0; i < 24; i++) { const at = even ? B.t0 + i * 36e5 : tlAt(d, i * 60); if (h[i] && at != null && at + 36e5 > a && at < b) steps.push({ t: at, v: h[i] }); }
  }
  const D = { k, t0: B.t0, t1: B.t1, hours: B.hours, a, b, wake, bed, ev, untimed, hr, raw, steps: steps.length ? steps : null };
  D.insight = lite ? null : tlInsight(D, src);
  return D;
}

// ---------- reading the day at a moment ----------
// The index of the last point at or before x in a sorted array (−1 before the first).
function tlFind(arr, x) {
  let lo = 0, hi = arr.length - 1, r = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (arr[mid] <= x) { r = mid; lo = mid + 1; } else hi = mid - 1; }
  return r;
}
// Heart rate at x: the reading nearest it, if one is within 10 minutes (the line has a gap there otherwise).
function tlHrAt(D, x) {
  const T = D.raw.t;
  if (!T.length) return null;
  const i = tlFind(T, x), c = [i, i + 1].filter(j => j >= 0 && j < T.length);
  const j = c.sort((p, q) => Math.abs(T[p] - x) - Math.abs(T[q] - x))[0];
  return Math.abs(T[j] - x) <= 10 * 60000 ? { t: T[j], v: D.raw.v[j] } : null;
}
// Everything the readout shows at x: heart rate, the steps of that hour, what was going on, and the food eaten so far.
function tlRead(D, x) {
  const hr = tlHrAt(D, x);
  const st = D.steps ? D.steps.find(s => x >= s.t && x < s.t + 36e5) || null : null;
  const on = D.ev.filter(e => e.end ? x >= e.t && x <= e.end : false);
  const eaten = D.ev.filter(e => e.kind === 'meal' && e.t <= x);
  return { t: x, hr, steps: st, on, kcal: eaten.reduce((n, e) => n + e.kcal, 0), p: eaten.reduce((n, e) => n + e.p, 0), meals: eaten.length };
}
// The event a cursor at x is drawn to: the nearest start or end within tol, for the detent under the finger.
function tlSnap(D, x, tol) {
  let best = null, bd = tol;
  for (const e of D.ev) for (const at of e.end && e.kind !== 'night' ? [e.t, e.end] : [e.kind === 'night' ? e.end : e.t]) {
    const d = Math.abs(at - x);
    if (d <= bd && at >= D.a && at <= D.b) { bd = d; best = { t: at, e }; }
  }
  return best;
}

// ---------- the one sentence ----------
// Said only when the day itself shows something worth a look, and against your own usual only with a week of days to
// compare: the longest waking stretch without a protein meal (from timed meals only), else the longest run of waking
// hours under 250 steps. How sure: the same words as every figure in the app (facts.js SURE_WORD), by the days behind it.
function tlProteinGap(D) {
  const end = Math.min(D.bed ?? D.b - TL.PAD, Date.now());
  const pm = D.ev.filter(e => e.kind === 'meal' && !e.approx && e.p >= TL.PROTEIN_MEAL && e.t <= end).map(e => e.t);
  const timedMeals = D.ev.filter(e => e.kind === 'meal' && !e.approx).length;
  if (timedMeals < 2 || !pm.length) return null;
  const marks = (D.wake != null ? [D.wake] : []).concat(pm, D.bed != null && D.bed <= Date.now() ? [D.bed] : []);
  let g = null;
  for (let i = 1; i < marks.length; i++) { const len = marks[i] - marks[i - 1]; if (!g || len > g.len) g = { len, t: marks[i - 1] }; }
  return g;
}
function tlStill(D) {
  if (!D.steps || D.wake == null) return null;
  const end = Math.min(D.bed ?? D.b, Date.now());
  let g = null, run = null;
  for (const s of D.steps) {
    if (s.t < D.wake || s.t + 36e5 > end) { run = null; continue; }
    if (s.v < 250) { run = run && s.t - run.last <= 36e5 ? { t: run.t, last: s.t, n: run.n + 1 } : { t: s.t, last: s.t, n: 1 }; if (!g || run.n > g.n) g = { ...run }; }
    else run = null;
  }
  return g;
}
function tlSure(n) { return n >= 21 ? 'good' : n >= 14 ? 'some' : 'low'; }
function tlDur(ms) { const m = Math.round(ms / 60000); return `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}` : ''}`; }
function tlClock(t) { const d = new Date(t); return hm(d.getHours() * 60 + d.getMinutes()); }
function tlInsight(D, src = S) {
  const usual = f => {
    const xs = [];
    for (let i = 1; i <= 28; i++) { const d = shift(D.k, -i), O = cached('TLD' + d, () => tlDay(d, Object.assign({}, src, { _noInsight: true }))); const x = O && f(O); if (x) xs.push(x); }
    if (xs.length < 7) return null;
    const s = xs.map(x => x.len ?? x.n).sort((p, q) => p - q);
    return { med: s[s.length >> 1], n: xs.length, sure: tlSure(xs.length) };
  };
  const g = tlProteinGap(D);
  if (g && g.len >= 4 * 36e5) {
    const U = usual(tlProteinGap);
    return { kind: 'protein', t: g.t, end: g.t + g.len,
      text: `Longest stretch without protein: ${tlDur(g.len)}, from ${tlClock(g.t)}.`,
      usual: U ? `Usually ${tlDur(U.med)} · ${plural(U.n, 'day')} · ${SURE_WORD[U.sure]}` : null };
  }
  const s = tlStill(D);
  if (s && s.n >= 3) {
    const U = usual(tlStill);
    return { kind: 'still', t: s.t, end: s.last + 36e5,
      text: `${s.n} hours under 250 steps, from ${tlClock(s.t)}.`,
      usual: U ? `Usually ${plural(U.med, 'hour')} · ${plural(U.n, 'day')} · ${SURE_WORD[U.sure]}` : null };
  }
  return null;
}
(self.LOADED ||= []).push('timeline.js');
