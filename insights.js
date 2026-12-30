'use strict';
// What your own data says about you: links between one thing and another, the regularity of your sleep, one recovery
// number, and the patterns in how you eat. All of it worked out on the phone, from nothing but what is stored here.
//
// Links (n-of-1). Each pair is read the way a single-person study should be read:
//  • Within-person and detrended: each series is taken as its deviation from its own 15-day running mean, so two
//    things that both drift over a fat-loss phase (weight down, HRV up) are not mistaken for one causing the other.
//  • Lagged the way the physiology runs: last night's sleep against this morning's HRV, today's food against tomorrow
//    morning's scale.
//  • Honest about time: daily data are autocorrelated, so 40 days are not 40 independent observations. The effective
//    sample size is cut by the lag-1 autocorrelation of both series (Bartlett), and the interval widens with it.
//  • In real units with a 95% interval ("per extra hour of sleep, +4% HRV, 1 to 7%"), and checked against the
//    direction the research expects. A link is "clear" only when its interval leaves out zero.
// Associations are not proof of cause; the screens say so, and say what would test it.

// ---------- small statistics ----------
// Two-sided 97.5% point of Student's t (Cornish–Fisher expansion around the normal; exact enough above 3 df).
function t975(df) {
  const z = 1.959964, d = Math.max(1, df);
  return z + (z ** 3 + z) / (4 * d) + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * d * d) + (3 * z ** 7 + 19 * z ** 5 + 17 * z ** 3 - 15 * z) / (384 * d ** 3);
}
// Standard normal CDF (Abramowitz–Stegun 7.1.26).
function phi(x) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2), y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x / 2);
  return 0.5 * (1 + (x < 0 ? -y : y));
}
// A day-keyed series as its deviation from its own centred running mean (±7 days, at least 5 values in the window).
function detrend(map, half = 7) {
  const ks = Object.keys(map).sort(), d = ks.map(k => Math.round(Date.parse(k + 'T12:00') / DAY)), v = ks.map(k => map[k]), out = {};
  let a = 0, b = 0, sum = 0;
  for (let i = 0; i < ks.length; i++) {
    while (b < ks.length && d[b] <= d[i] + half) sum += v[b++];
    while (d[a] < d[i] - half) sum -= v[a++];
    if (b - a >= 5) out[ks[i]] = v[i] - sum / (b - a);
  }
  return out;
}
// Lag-1 autocorrelation from consecutive days that both have a value.
function lag1(map) {
  const ks = Object.keys(map).sort(), m = mean(ks.map(k => map[k])), pr = [];
  for (const k of ks) { const n = shift(k, 1); if (map[n] != null) pr.push([map[k] - m, map[n] - m]); }
  if (pr.length < 6) return 0;
  const v = ks.reduce((a, k) => a + (map[k] - m) ** 2, 0) / ks.length;
  return v ? clamp(pr.reduce((a, [x, y]) => a + x * y, 0) / pr.length / v, -0.9, 0.9) : 0;
}
// x and y are { day: value }; pairs are matched on the same key (the lag is built into the series).
function assoc(X, Y) {
  const dx = detrend(X), dy = detrend(Y), ks = Object.keys(dx).filter(k => dy[k] != null).sort();
  const n = ks.length;
  if (n < 6) return { n };
  const xs = ks.map(k => dx[k]), ys = ks.map(k => dy[k]), mx = mean(xs), my = mean(ys);
  let sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < n; i++) { sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; sxy += (xs[i] - mx) * (ys[i] - my); }
  if (!sxx || !syy) return { n };
  const r = sxy / Math.sqrt(sxx * syy), b = sxy / sxx;
  const sub = o => Object.fromEntries(ks.map((k, i) => [k, o[i]])), ax = lag1(sub(xs)), ay = lag1(sub(ys));
  const neff = clamp(n * (1 - ax * ay) / (1 + ax * ay), 4, n);
  const res = ys.reduce((a, y, i) => a + (y - my - b * (xs[i] - mx)) ** 2, 0);
  const se = Math.sqrt(res / Math.max(1, n - 2) / sxx) * Math.sqrt((n - 2) / Math.max(1, neff - 2)), tc = t975(neff - 2);
  const z = Math.atanh(clamp(r, -0.999, 0.999)), zs = 1 / Math.sqrt(Math.max(1, neff - 3));
  return { n, neff, r, rlo: Math.tanh(z - 1.96 * zs), rhi: Math.tanh(z + 1.96 * zs), b, lo: b - tc * se, hi: b + tc * se, sdx: Math.sqrt(sxx / n) };
}

// ---------- the pairs worth asking about ----------
// x, y: day → value (with the lag built in). per: the step of x the effect is quoted for. fy: how the slope is read
// out; pct: y is a log, so the slope is a percentage change. exp: the direction the research expects; ev: its evidence.
const kcalOf = k => S.food[k] && isComplete(k) ? totals(k).k : null;
const lnHrv = k => S.hrv[k] ? Math.log(S.hrv[k].rmssd) : null;
const setsOn = k => S.lifts[k] ? Object.values(S.lifts[k].ex).reduce((a, x) => a + x.filter(s => s[1] > 0).length, 0) : (S.hrv[k] || sleepOn(k) != null ? 0 : null);
// The clock time of the day's last logged food, in hours (after midnight counts as 24+), from logs made on the day.
function lastMealHour(k) {
  const ts = (S.food[k] || []).map(e => e.t).filter(Boolean);
  if (ts.length < 2 || !isComplete(k)) return null;
  const d = new Date(Math.max(...ts)), h = d.getHours() + d.getMinutes() / 60;
  return dk(d) === k ? h : h + 24;
}
function onsetDev(k) {
  const on = S.sleepx[k]?.on;
  if (on == null) return null;
  const base = cached('ON' + k, () => range(28, shift(k, -1)).map(d => S.sleepx[d]?.on).filter(v => v != null));
  return base.length >= 7 ? Math.abs(on - median(base)) / 60 : null;
}
const LINKS = [
  { id: 'sl-hrv', dom: ['sleep', 'heart'], x: 'Sleep', y: 'morning HRV', per: 1, xu: 'hour of sleep', fx: sleepOn, fy: lnHrv, pct: true, exp: 1, ev: 'sleep',
    test: 'Go to bed 45 minutes earlier for a week and watch the morning checks.' },
  { id: 'reg-hrv', dom: ['sleep', 'heart'], x: 'Bedtime off your usual', y: 'morning HRV', per: 1, xu: 'hour off your usual bedtime', fx: onsetDev, fy: lnHrv, pct: true, exp: -1, ev: 'regular',
    test: 'Keep lights-out within 30 minutes of your usual for two weeks.' },
  { id: 'sets-hrv', dom: ['train', 'heart'], x: 'Hard sets', y: 'next morning HRV', per: 10, xu: '10 hard sets', fx: setsOn, fy: k => lnHrv(shift(k, 1)), pct: true, exp: -1, ev: 'hrv',
    test: 'Normal after hard sessions; a run of low mornings is the signal to look at, not one.' },
  { id: 'sl-kcal', dom: ['sleep', 'food'], x: 'Sleep', y: 'calories eaten that day', per: 1, xu: 'hour of sleep', fx: sleepOn, fy: kcalOf, unit: 'kcal', dp: 0, exp: -1, ev: 'sleep',
    test: 'Short sleep raises appetite; on short-sleep days, plan protein early.' },
  { id: 'st-kcal', dom: ['move', 'food'], x: 'Steps', y: 'calories eaten', per: 2000, xu: '2,000 steps', fx: stepsOn, fy: kcalOf, unit: 'kcal', dp: 0, exp: 1, ev: 'steps',
    test: 'Some of the energy that walking burns comes back as appetite; the energy model counts both.' },
  { id: 'kcal-wt', dom: ['food', 'body'], x: 'Calories', y: 'next morning’s weight', per: 500, xu: '500 kcal', fx: kcalOf, fy: k => S.weights[shift(k, 1)] ?? null, unit: 'kg', dp: 2, exp: 1, ev: 'trend',
    test: 'Mostly food mass, glycogen and water, not fat: it is why the trend, not one weigh-in, is what counts.' },
  { id: 'carb-wt', dom: ['food', 'body'], x: 'Carbs', y: 'next morning’s weight', per: 100, xu: '100 g of carbs', fx: k => { const t = totals(k); return S.food[k] && isComplete(k) && t.kn >= 0.9 * t.k ? t.c : null; }, fy: k => S.weights[shift(k, 1)] ?? null, unit: 'kg', dp: 2, exp: 1, ev: 'trend',
    test: 'Each gram of stored glycogen holds about three of water: a carb-heavy day shows on the scale and leaves again.' },
  { id: 'kcal-shr', dom: ['food', 'sleep'], x: 'Calories', y: 'heart rate asleep that night', per: 500, xu: '500 kcal', fx: kcalOf, fy: k => sleepHrOn(shift(k, 1)), unit: 'bpm', dp: 1, exp: 1, ev: 'rhr',
    test: 'Digesting a big meal keeps the heart working; try the largest meal earlier on a few days.' },
  { id: 'late-shr', dom: ['food', 'sleep'], x: 'Last meal later', y: 'heart rate asleep that night', per: 1, xu: 'hour later', fx: lastMealHour, fy: k => sleepHrOn(shift(k, 1)), unit: 'bpm', dp: 1, exp: 1, ev: 'rhr',
    test: 'Finish dinner three hours before bed on a few nights and compare the nights after.' },
  { id: 'st-sl', dom: ['move', 'sleep'], x: 'Steps', y: 'sleep that night', per: 2000, xu: '2,000 steps', fx: stepsOn, fy: k => sleepOn(shift(k, 1)), unit: 'min', scale: 60, dp: 0, exp: 1, ev: 'steps',
    test: 'Daytime activity helps sleep pressure build; a walk after dinner is an easy test.' },
  { id: 'sl-st', dom: ['sleep', 'move'], x: 'Sleep', y: 'steps that day', per: 1, xu: 'hour of sleep', fx: sleepOn, fy: stepsOn, unit: 'steps', dp: 0, exp: 1, ev: 'sleep',
    test: 'Tired days are quieter days; the burn model sees it in the steps.' },
];
function seriesOf(fn, days) { const o = {}; for (const k of days) { const v = fn(k); if (v != null && Number.isFinite(v)) o[k] = v; } return o; }
const LINK_MIN = 14;
function linkRead(L, days = range(120)) {
  const A = assoc(seriesOf(L.fx, days), seriesOf(L.fy, days));
  const out = { ...L, n: A.n || 0 };
  if (A.n >= LINK_MIN && !A.neff) return Object.assign(out, { status: 'flat' });
  if (!A.neff || A.n < LINK_MIN) return Object.assign(out, { status: 'need', need: LINK_MIN - (A.n || 0) });
  const k = L.per * (L.scale || 1), conv = v => L.pct ? (Math.exp(v * L.per) - 1) * 100 : v * k;
  Object.assign(out, A, { eff: conv(A.b), elo: conv(A.lo), ehi: conv(A.hi) });
  out.status = A.lo > 0 || A.hi < 0 ? 'clear' : Math.abs(A.r) >= 0.2 ? 'hint' : 'none';
  out.agrees = Math.sign(A.b) === L.exp;
  return out;
}
function allLinks() { return cached('links2', () => LINKS.map(L => linkRead(L))); }
// The effect in words: "+4% per hour of sleep (1 to 7%)".
function effText(L, ci = true) {
  if (L.eff == null) return '';
  const u = L.pct ? '%' : ` ${L.unit}`, d = L.pct ? 0 : L.dp ?? 1, f = v => sign(v, d);
  return `${f(L.eff)}${u}${ci ? ` <span class="ci">(${f(L.elo)} to ${f(L.ehi)}${u})</span>` : ''}`;
}

// ---------- what moves your HRV ----------
// One question asked of each thing the data holds about the day before a morning check: are mornings after it
// different? Each morning's ln RMSSD is taken as its deviation from its own 15-day running mean (so a slow drift over a
// fat-loss phase is not credited to anything), and mornings after the thing are set against mornings after its absence
// (Welch). Daily values are autocorrelated, so the standard error is widened by √((1+r)/(1−r)) from the lag-1
// autocorrelation of the mornings. Only factors with 8 or more mornings on each side are tested, and the p-values are
// corrected for how many were tested (Benjamini & Hochberg 1995): a finding is shown only if it survives that.
// Alcohol is not in the food library, so it cannot be tested.
// Two-sided p from Student's t, through the regularised incomplete beta (Numerical Recipes' continued fraction).
function lnGamma(x) {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x, t = x + 5.5; t -= (x + 0.5) * Math.log(t); let ser = 1.000000000190015;
  for (const v of c) ser += v / ++y;
  return -t + Math.log(2.5066282746310005 * ser / x);
}
function betaI(a, b, x) {
  if (x <= 0) return 0; if (x >= 1) return 1;
  const bt = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  const cf = (a, b, x) => {
    let c = 1, d = 1 - (a + b) * x / (a + 1); d = 1 / (Math.abs(d) < 1e-30 ? 1e-30 : d); let h = d;
    for (let m = 1; m <= 200; m++) {
      const m2 = 2 * m; let aa = m * (b - m) * x / ((a + m2 - 1) * (a + m2));
      d = 1 + aa * d; d = 1 / (Math.abs(d) < 1e-30 ? 1e-30 : d); c = 1 + aa / c; if (Math.abs(c) < 1e-30) c = 1e-30; h *= d * c;
      aa = -(a + m) * (a + b + m) * x / ((a + m2) * (a + m2 + 1));
      d = 1 + aa * d; d = 1 / (Math.abs(d) < 1e-30 ? 1e-30 : d); c = 1 + aa / c; if (Math.abs(c) < 1e-30) c = 1e-30;
      const del = d * c; h *= del; if (Math.abs(del - 1) < 3e-12) break;
    }
    return h;
  };
  return x < (a + 1) / (a + b + 2) ? bt * cf(a, b, x) / a : 1 - bt * cf(b, a, 1 - x) / b;
}
function tP2(t, df) { return betaI(df / 2, 0.5, df / (df + t * t)); }
// Benjamini–Hochberg adjusted p-values (q), in the order given.
function bhAdjust(ps) {
  const m = ps.length, idx = ps.map((p, i) => [p, i]).sort((a, b) => a[0] - b[0]), q = Array(m);
  let min = 1;
  for (let j = m - 1; j >= 0; j--) { min = Math.min(min, idx[j][0] * m / (j + 1)); q[idx[j][1]] = min; }
  return q;
}
const DRV_MIN = 8;
const sessionsVig = k => sessions(k).reduce((a, s) => a + ((s.z?.[2] || 0) + (s.z?.[3] || 0)) / 60, 0);
// A hard day: 20 minutes or more of vigorous heart rate, or 15 sets or more.
const hardOn = k => sessionsVig(k) >= 20 || (setsOn(k) || 0) >= 15;
const dayKnown = k => validDay(k) !== false || !!S.lifts[k] || (S.cardio[k] || []).length > 0;
const dayLoadOf = k => sessions(k).reduce((a, s) => a + (s.load || 0), 0);
// Each factor: a label for each side, and a function of the morning's key giving true, false, or null (unknown).
// A day tag: true, false (the day was answered without it), or null (never answered).
function tagOn(k, t) { const a = S.tags?.[k]; return a ? a.includes(t) : null; }
function hrvFactors(days) {
  const prev = k => shift(k, -1);
  const known = days.map(prev).filter(dayKnown), loads = known.map(dayLoadOf).filter(v => v > 0).sort((a, b) => a - b);
  const top = loads.length >= 6 ? quantile(loads, 2 / 3) : null;
  const st = days.map(k => stepsOn(prev(k))).filter(v => v != null), stMed = st.length >= 16 ? median(st) : null;
  return [
    { id: 'hard', x: 'A hard session the day before', yes: 'after a hard session', no: 'after other days', f: k => { const d = prev(k); if (!dayKnown(d)) return null; return hardOn(d); },
      test: 'Keep hard days as they are, but note the mornings after: if they stay low for two days, not one, space hard sessions further apart.' },
    { id: 'load', x: 'Training load in your top third', yes: 'after your heaviest training days', no: 'after lighter or rest days', f: k => { const d = prev(k); if (top == null || !dayKnown(d)) return null; return dayLoadOf(d) >= top; },
      test: 'Alternate a week of your usual load with a week a third lighter, twice (ABAB), checking every morning.' },
    { id: 'late', x: 'Dinner after 9 pm', yes: 'after a late dinner', no: 'after an earlier one', f: k => { const h = lastMealHour(prev(k)); return h == null ? null : h >= 21; },
      test: 'Finish dinner by 8 pm for one week, then back to usual for one, twice over (ABAB), and compare the mornings.' },
    { id: 'big', x: 'A large dinner (40%+ of the day)', yes: 'after a large dinner', no: 'after a smaller one', f: k => { const d = prev(k); if (!S.food[d] || !isComplete(d)) return null; const t = totals(d).k; return t > 0 ? totals(d, 'dinner').k / t >= 0.4 : null; },
      test: 'Move 300 kcal from dinner to lunch for a week, then back, twice over (ABAB).' },
    { id: 'sleep', x: 'Under 7 hours of sleep', yes: 'after under 7 hours', no: 'after 7 hours or more', f: k => { const v = sleepOn(k); return v == null ? null : v < 7; },
      test: 'Go to bed 45 minutes earlier for a week, then as usual, twice over (ABAB).' },
    { id: 'alc', x: 'Alcohol the day before', yes: 'after a day with alcohol', no: 'after days without', f: k => tagOn(prev(k), 'alc'),
      test: 'No alcohol for two weeks, then as usual for two, twice over (ABAB), checking every morning.' },
    { id: 'caf', x: 'Caffeine after 2 pm the day before', yes: 'after late caffeine', no: 'after none after 2 pm', f: k => tagOn(prev(k), 'caf'),
      test: 'Last coffee or tea by 2 pm for a week, then as usual for a week, twice over (ABAB).' },
    { id: 'str', x: 'A stressful day before', yes: 'after a stressful day', no: 'after calmer days', f: k => tagOn(prev(k), 'str'),
      test: 'Stress cannot be switched on and off, but its answer can: ten minutes of slow breathing (Lab › Breathe) on stressful evenings for a week, then not, twice over.' },
    { id: 'ill', x: 'Feeling ill that day or the day before', yes: 'while ill', no: 'while well', f: k => { const a = tagOn(k, 'ill'), b = tagOn(prev(k), 'ill'); return a || b ? true : a === false && b === false ? false : null; },
      test: 'Nothing to test: a low HRV while ill is expected. It shows how far illness moves yours, and it keeps ill mornings from being blamed on anything else.' },
    { id: 'steps', x: 'More steps than your usual', yes: `after ${stMed ? fmt(stMed) : 'your median'}+ steps`, no: 'after fewer', f: k => { const v = stepsOn(prev(k)); return v == null || stMed == null ? null : v >= stMed; },
      test: 'Add a 30-minute walk on alternate weeks, twice over (ABAB).' },
  ];
}
// How hard cardio should be today, the way the HRV-guided trials decided it (EVID guided): hard only on a day recovery is
// at your usual, never two days running, and at most two in a week; otherwise easy. Without a reading it goes by feel.
// Easy ends where your vigorous zone starts.
const HARD_WEEK = 2;
function trainToday(k = todayKey()) {
  const L = readiness(k).level, bpm = hrProfile().zones[1], n = range(6, shift(k, -1)).filter(hardOn).length;
  const easy = s => ({ kind: 'easy', t: 'Easy cardio today', s: `Stay under ${bpm} bpm. ${s}` });
  if (hardOn(k)) return { kind: 'done', t: 'Hard session done', s: 'Keep the rest of today easy, and tomorrow too.' };
  if (illness(k).on) return { kind: 'rest', t: 'Take it easy today', s: 'Two nights look like an infection starting. A short walk is enough.' };
  if (L === 'easy') return easy('Recovery is well below your usual.');
  if (L === 'care') return easy('Recovery is a little off your usual.');
  if (hardOn(shift(k, -1))) return easy('Yesterday was hard.');
  if (n >= HARD_WEEK) return easy(`${n} hard days this week already.`);
  if (L === 'unknown') return { kind: 'feel', t: 'Go by feel', s: `No recovery reading yet. Under ${bpm} bpm you can still talk.` };
  return { kind: 'hard', t: 'A good day for hard cardio', s: `Spend some minutes over ${bpm} bpm. Recovery is at your usual.` };
}
// What the last two days hold that is known to move these heart signals, when one of them is off: the reasons say what is
// off, this says what it lines up with. A hard session (recovery takes 24 to 48 h or more, Stanley 2013), a night begun
// an hour or more later than usual (Faust 2020), or a day tagged ill, alcohol or stress. Short sleep has its own reason.
const LATE_H = 1;
function linesUp(k = todayKey()) {
  const why = readiness(k).why;
  if (!why.some(w => w[2] !== 'sleep')) return '';
  const prev = [shift(k, -1), shift(k, -2)], out = [], tagged = (t, ds) => ds.some(d => tagOn(d, t));
  if (tagged('ill', [k, prev[0]])) out.push('feeling ill');
  const hard = prev.find(hardOn);
  if (hard) out.push(`a hard session on ${dateLabel(hard)}`);
  const late = Math.max(...[k, ...prev].map(d => { const on = S.sleepx[d]?.on, v = onsetDev(d); return v == null || on < median(range(28, shift(d, -1)).map(x => S.sleepx[x]?.on).filter(x => x != null)) ? 0 : v; }));
  if (late >= LATE_H) out.push(`a night begun ${r1(late)} h late`);
  if (tagged('alc', prev)) out.push('alcohol');
  if (tagged('str', prev)) out.push('a stressful day');
  if (out.length) return `Lines up with ${out.slice(0, 2).join(' and ')}.`;
  return prev.every(dayKnown) && !why.some(w => w[2] === 'sleep') ? 'Nothing you logged in the last two days explains it.' : '';
}
function hrvDrivers(end = todayKey()) {
  return cached('HD' + end, () => {
    const days = range(180, end), Y = detrend(seriesOf(lnHrv, days)), ks = Object.keys(Y).sort(), r = Math.max(0, lag1(Y)), infl = Math.sqrt((1 + r) / (1 - r));
    const F = hrvFactors(ks).map(f => {
      const y1 = [], y0 = [];
      for (const k of ks) { const v = f.f(k); if (v === true) y1.push(Y[k]); else if (v === false) y0.push(Y[k]); }
      const out = { id: f.id, x: f.x, yes: f.yes, no: f.no, test: f.test, n1: y1.length, n0: y0.length };
      if (y1.length < DRV_MIN || y0.length < DRV_MIN) return Object.assign(out, { status: 'need' });
      const v1 = sd(y1) ** 2 / y1.length, v0 = sd(y0) ** 2 / y0.length, se = Math.sqrt(v1 + v0) * infl, d = mean(y1) - mean(y0);
      const df = Math.max(2, (v1 + v0) ** 2 / (v1 ** 2 / (y1.length - 1) + v0 ** 2 / (y0.length - 1)) / (infl * infl));
      const tc = t975(df), pc = v => (Math.exp(v) - 1) * 100;
      return Object.assign(out, { status: 'tested', d, df, se, p: se > 0 ? tP2(d / se, df) : 1, eff: pc(d), lo: pc(d - tc * se), hi: pc(d + tc * se) });
    });
    const tested = F.filter(f => f.status === 'tested'), q = bhAdjust(tested.map(f => f.p));
    tested.forEach((f, i) => { f.q = q[i]; f.holds = q[i] < 0.05; });
    return { factors: F, tested: tested.length, mornings: ks.length, r };
  });
}

// ---------- sleep regularity ----------
// Sleep Regularity Index (Phillips 2017): the chance of being in the same state (asleep or awake) at any two moments
// 24 hours apart, scaled to −100…100. 100 is the same sleep every day. Computed minute by minute from the onset and
// wake time of each main sleep, over consecutive nights. In 60,977 UK Biobank adults the median was 81 (IQR 74–86),
// and the least regular fifth died earlier, more strongly than short sleep predicted (Windred 2024).
function sleepWindow(k) {
  const x = S.sleepx[k];
  if (!x || x.on == null || (nightWorn(k) === false && !S.manual.sleep[k])) return null;
  const len = x.off != null && x.off > x.on ? x.off - x.on : x.bed || x.d + x.l + x.r + x.w || (S.sleep[k] || 0) * 60;
  return len >= 120 ? [x.on, x.on + len] : null;
}
function sri(n = 14, end = todayKey()) {
  return cached(`SRI${n}${end}`, () => {
    const vals = [];
    for (const k of range(n, end)) {
      const a = sleepWindow(shift(k, -1)), b = sleepWindow(k);
      if (!a || !b) continue;
      // Each window is minutes from the midnight of its own morning, over the 24 hours from noon to noon.
      let same = 0;
      for (let m = -720; m < 720; m++) same += ((m >= a[0] && m < a[1]) === (m >= b[0] && m < b[1])) ? 1 : 0;
      vals.push(-100 + 200 * same / 1440);
    }
    if (vals.length < 5) return { n: vals.length, need: 5 - vals.length };
    const v = mean(vals);
    return { n: vals.length, v, band: v >= 86 ? 'high' : v >= 74 ? 'typical' : v >= 65 ? 'low' : 'verylow' };
  });
}

// ---------- recovery as one number ----------
// The verdict (readiness() in model.js) decides the zone, by the rules the trials used: green 67–99 "train as planned",
// yellow 34–66 "train, but listen", red 1–33 "keep it easy". Where in the zone the day sits comes from how far each
// signal is from your usual, in standard deviations, weighted by how much evidence stands behind it: HRV most
// (HRV-guided training trials), then sleep, resting heart rate, and breathing in sleep. It is a summary for the eye,
// not a measurement, so it carries no "%" and is never made from fewer than two of the four signals: with one, that
// signal is shown instead (`only`). `signals` says which of the four it rests on, for the pip row (pips() in ui.js).
const REC_SIGNALS = [[['hrv', 'whrv'], 'HRV'], [['rhr'], 'Resting HR'], [['sleep'], 'Sleep'], [['br'], 'Breathing']];
const REC_MIN = 2;
function zOf(v, base) { const m = mean(base), s = sd(base); return v == null || base.length < 7 || !s ? null : (v - m) / s; }
function recoveryScore(k = todayKey()) {
  return cached('RS' + k, () => {
    const R = readiness(k), parts = [];
    const hrvBase = Object.keys(S.hrv).filter(d => d < shift(k, -6) && gapDays(d, k) < 60).map(d => Math.log(S.hrv[d].rmssd));
    const hrvNow = S.hrv[k] ? Math.log(S.hrv[k].rmssd) : R.V.roll ? Math.log(R.V.roll) : null;
    const zh = zOf(hrvNow, hrvBase), Wn = nightly('hv', k, true), watchOk = Wn.now != null && Wn.z != null;
    // The strap leads when it is current (a check today or yesterday). An older strap average gives way to last night's
    // watch reading, read against the watch's own nights: the two scales are never mixed.
    const strapNow = !!(S.hrv[k] || S.hrv[shift(k, -1)]);
    if (zh != null && (strapNow || !watchOk)) parts.push({ id: 'hrv', label: 'HRV', w: 0.45, z: zh, val: `${Math.round(Math.exp(hrvNow))} ms`, n: Math.round(Math.exp(hrvNow)), u: 'ms', note: S.hrv[k] ? 'this morning' : '7-day average' });
    else if (watchOk) parts.push({ id: 'whrv', label: 'Overnight HRV', w: 0.2, z: Wn.z, val: `${Math.round(Wn.now)} ms`, n: Math.round(Wn.now), u: 'ms', note: 'watch, last night' });
    const rh = restingHR(k), rhBase = range(28, shift(k, -7)).map(d => restingHR(d)?.v).filter(v => v != null);
    const zr = rh ? zOf(rh.v, rhBase) : null;
    if (zr != null) parts.push({ id: 'rhr', label: 'Resting HR', w: 0.2, z: -zr, val: `${Math.round(rh.v)} bpm`, n: Math.round(rh.v), u: 'bpm', note: rh.src === 'strap' ? 'strap' : 'watch' });
    const sl = sleepOn(k);
    if (sl != null) {
      const usual = mean(range(28, shift(k, -1)).map(sleepOn).filter(v => v != null)) ?? 7.5, need = clamp(usual, 7, 9);
      parts.push({ id: 'sleep', label: 'Sleep', w: 0.25, z: clamp((sl - need) / 0.9, -3, 1), val: `${Math.floor(sl)}h ${Math.round((sl % 1) * 60)}m`, n: `${Math.floor(sl)}:${String(Math.round((sl % 1) * 60)).padStart(2, '0')}`, u: 'hours', note: `need about ${r1(need)} h` });
    }
    const B = R.BR;
    if (B.now != null && B.base != null && B.sd) parts.push({ id: 'br', label: 'Breathing', w: 0.1, z: Math.min(0.5, -(B.now - B.base) / Math.max(0.4, B.sd)), val: `${r1(B.now)} /min`, n: r1(B.now), u: '/min', note: 'asleep' });
    const signals = REC_SIGNALS.map(([ids, label]) => ({ label, on: parts.some(p => ids.includes(p.id)) }));
    const base = { level: R.level, parts, signals, R, score: null };
    if (R.level === 'unknown' || !parts.length) return base;
    const W = parts.reduce((a, p) => a + p.w, 0), Z = parts.reduce((a, p) => a + p.w * clamp(p.z, -3, 3), 0) / W;
    for (const p of parts) p.share = p.w / W;
    if (parts.length < REC_MIN) return Object.assign(base, { only: Object.assign(parts[0], { word: signalWord(parts[0]) }) });
    const [lo, hi] = { easy: [5, 33], care: [34, 66], go: [67, 99] }[R.level];
    const score = Math.round(lo + phi(Z * 1.1) * (hi - lo));
    return Object.assign(base, { score, Z });
  });
}
// One signal against its usual, in words, for when it stands alone in place of the number.
function signalWord(p) {
  if (p.id === 'sleep') return p.z <= -1 ? 'short' : p.z <= -0.5 ? 'a little short' : 'enough';
  return p.z <= -1 ? `well off ${USUAL_WORD}` : p.z <= -0.5 ? `a little off ${USUAL_WORD}` : `in ${RANGE}`;
}
const ZONE = { go: [VERDICT_WORD.go, 'var(--good)'], care: [VERDICT_WORD.care, 'var(--mid)'], easy: [VERDICT_WORD.easy, 'var(--bad)'], unknown: [VERDICT_WORD.unknown, 'var(--soft)'] };

// Today's three numbers, worked out once for the Today card and for the home-screen widget: how recovered you are,
// what is left to eat, and how you slept against your own usual (7–9 h).
function trioData(k = todayKey()) {
  const RS = recoveryScore(k), T = targets(), t = totals(k), left = T.kcal - t.k, sl = sleepOn(k); // a night the watch was off through is not counted
  const usual = mean(range(28, shift(k, -1)).map(sleepOn).filter(v => v != null)), need = clamp(usual ?? 7.5, 7, 9);
  return {
    rec: { score: RS.score, level: RS.level, word: ZONE[RS.level][0], only: RS.only || null, signals: RS.signals || [] },
    fuel: { eaten: t.k, target: T.kcal, left, pro: T.protein > 0 ? t.p / T.protein : 0 },
    sleep: { h: sl ?? null, need, manual: !!S.manual.sleep[k], word: sl == null ? (S.sleep[k] != null ? 'Watch off' : 'Not synced') : sl >= need - 0.25 ? 'Enough' : sl >= need - 1 ? 'A little short' : 'Short' },
  };
}
// What the widget draws: plain values, ready to show, so the phone does no sums of its own.
function widgetData(k = todayKey()) {
  const D = trioData(k), hm = h => `${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
  return {
    day: k, at: Date.now(),
    rec: D.rec.score != null ? { f: D.rec.score / 100, v: String(D.rec.score), u: `${D.rec.signals.filter(s => s.on).length} of 4 signals`, l: D.rec.word, z: D.rec.level }
      : D.rec.only ? { f: 0, v: String(D.rec.only.n), u: `${D.rec.only.u} ${D.rec.only.label}`, l: D.rec.word, z: D.rec.level }
      : { f: 0, v: '–', u: 'learning', l: D.rec.word, z: D.rec.level },
    fuel: { f: D.fuel.target ? D.fuel.eaten / D.fuel.target : 0, v: fmt(Math.abs(D.fuel.left)), u: D.fuel.left < 0 ? 'over' : 'left', over: D.fuel.left < 0 },
    sleep: { f: D.sleep.h != null ? D.sleep.h / D.sleep.need : 0, v: D.sleep.h != null ? hm(D.sleep.h) : '–', u: D.sleep.h != null ? 'hours' : 'no night', l: D.sleep.word, need: D.sleep.need, manual: D.sleep.manual },
    line: D.fuel.left < 0 ? `${fmt(-D.fuel.left)} kcal over · ${fmt(D.fuel.eaten)} of ${fmt(D.fuel.target)}` : `${fmt(D.fuel.left)} kcal left · ${fmt(D.fuel.eaten)} of ${fmt(D.fuel.target)}`,
    line2: widgetExtra(k),
  };
}
// The second line of the widget and the quick tiles: protein left, steps so far, the last morning HRV. A figure that
// does not exist yet (no steps read, no morning check) is left out, never shown as zero.
function widgetExtra(k = todayKey()) {
  const T = targets(), left = Math.round(T.protein - totals(k).p), st = S.steps[k], hk = Object.keys(S.hrv).sort().pop(), hv = hk ? S.hrv[hk]?.rmssd : null;
  return [left > 0 ? `Protein ${left} g left` : 'Protein done', st ? `${fmt(st)} steps` : '', hv && gapDays(hk, k) <= 2 ? `HRV ${Math.round(hv)}${hk === k ? '' : gapDays(hk, k) === 1 ? ' yesterday' : ' 2 days ago'}` : ''].filter(Boolean).join(' · ');
}

// ---------- how you eat ----------
// Logged days that repeat the same total (a copied day, a fixed plan) have no spread: varied() in lib.js keeps the
// statistics from running on them, and the screen says so (TOO_FEW in words.js).
function intakePatterns(end = todayKey()) {
  return cached('IP' + end, () => {
    const T = targets(), days = range(28, end), logged = days.filter(k => S.food[k]), full = days.filter(k => S.food[k] && isComplete(k));
    const kc = full.map(k => totals(k).k), on = full.filter(k => Math.abs(totals(k).k - T.kcal) <= T.kcal * OK.kcal).length;
    const out = { days: days.length, logged: logged.length, full: full.length, avg: kc.length ? mean(kc) : null, sd: kc.length >= 3 && varied(kc, 3, 10) ? sd(kc) : null, flat: kc.length >= 3 && !varied(kc, 3, 10), on };
    // Weekend against weekdays, over eight weeks of complete days, with a Welch interval.
    const w8 = range(56, end).filter(k => S.food[k] && isComplete(k)), we = w8.filter(k => [0, 6].includes(new Date(k + 'T12:00').getDay())).map(k => totals(k).k), wd = w8.filter(k => ![0, 6].includes(new Date(k + 'T12:00').getDay())).map(k => totals(k).k);
    if (we.length >= 3 && wd.length >= 6 && !(varied(we, 2, 10) && varied(wd, 2, 10))) out.weekend = { flat: true, n: we.length + wd.length };
    else if (we.length >= 3 && wd.length >= 6) {
      const d = mean(we) - mean(wd), se = Math.sqrt(sd(we) ** 2 / we.length + sd(wd) ** 2 / wd.length);
      out.weekend = { d, lo: d - 1.96 * se, hi: d + 1.96 * se, n: we.length + wd.length };
    }
    // Weekday profile: mean intake for each day of the week (Monday first).
    const byWd = [1, 2, 3, 4, 5, 6, 0].map(w => { const v = w8.filter(k => new Date(k + 'T12:00').getDay() === w).map(k => totals(k).k); return v.length ? mean(v) : null; });
    out.byWd = byWd;
    // Protein at the main meals against 0.4 g/kg (Schoenfeld & Aragon 2018), over two weeks.
    const PM = proteinMeals(end, 14);
    out.protein = PM.tot >= 6 ? { hit: PM.hit, tot: PM.tot, pct: PM.pct } : null;
    const pd = full.slice(-14).map(k => totals(k).p);
    out.pAvg = pd.length ? mean(pd) : null;
    return out;
  });
}

// ---------- protein at each main meal ----------
// Each logged breakfast, lunch and dinner against the per-meal target (about 0.4 g/kg; Schoenfeld & Aragon 2018). A meal
// counts as reached at 90% of it: a few grams short is within the error of a food log. One function for Food, Insights,
// the week and the headline, so they never count differently.
const PM_OK = OK.share, PM_MEALS = [['breakfast', 'Breakfast'], ['lunch', 'Lunch'], ['dinner', 'Dinner']];
function proteinMeals(end = todayKey(), n = 14) {
  return cached(`PM${end}${n}`, () => {
    const T = targets(), days = range(n, end), target = T.perMeal;
    const rows = PM_MEALS.map(([m, label]) => {
      const cells = days.map(k => { const t = totals(k, m); return t.n ? Math.round(t.p) : null; });
      const got = cells.filter(v => v != null), hit = got.filter(v => v >= target * PM_OK).length;
      const gaps = got.filter(v => v < target * PM_OK).map(v => target - v);
      return { m, label, cells, logged: got.length, hit, gap: gaps.length ? median(gaps) : null };
    });
    const tot = rows.reduce((a, r) => a + r.logged, 0), hit = rows.reduce((a, r) => a + r.hit, 0);
    // The meal that most often falls short, from 3 or more logged.
    const short = rows.filter(r => r.logged >= 3 && r.hit < r.logged).sort((a, b) => a.hit / a.logged - b.hit / b.logged || b.gap - a.gap)[0] || null;
    return { days, target, rows, tot, hit, pct: tot ? hit / tot * 100 : null, short, fix: short ? proteinFix(short.gap, short.m) : [] };
  });
}
// Foods from your own log (the ones you reach for most, at any meal) that would close a gap: at least 5 g of protein
// in one usual amount and at least 6 g per 100 kcal, those that fit this meal first, nearest to the gap.
function proteinFix(gap, meal) {
  const fr = {};
  for (const [m] of MEALS) for (const [id, n] of Object.entries(S.freq[m] || {})) fr[id] = (fr[id] || 0) + n * (m === meal ? 2 : 1);
  const own = Object.keys(fr).sort((a, b) => fr[b] - fr[a]).slice(0, 40).map(id => food(id)).filter(f => f && f.p >= 5 && f.k > 0 && f.p / f.k * 100 >= 6);
  return own.sort((a, b) => Math.abs(a.p - gap) - Math.abs(b.p - gap)).slice(0, 2).map(f => ({ id: f.id, n: f.n, u: f.u, p: Math.round(f.p), k: Math.round(f.k) }));
}
// "a katori of usal (+9 g, 160 kcal) or whey (+24 g, 120 kcal)"
function fixText(F) { return F.map(f => `${f.n} (${f.u}, +${f.p} g, ${f.k} kcal)`).join(' or '); }

// ---------- the one thing worth knowing today ----------
// Picked in order of how much it matters and how sure it is: a clear link that disagrees with your plan, a weekend
// pattern, regularity, then the burn the model has learned.
// Days of the last four weeks holding anything of yours: until a week of them, nothing is claimed "from your data"
// (Today shows how to start instead) and no lever is named from empty measures.
const DATA_MIN = 7;
function dataDays(end = todayKey()) {
  return cached('DD' + end, () => range(28, end).filter(k => S.weights[k] != null || S.food[k] || S.steps[k] != null || S.sleep[k] != null || S.hrv[k] || S.lifts[k]).length);
}
function headline() {
  return cached('headline', () => {
    if (dataDays() < DATA_MIN) return [];
    const out = [], M = energyModel(), P = intakePatterns(), T = targets(), L = allLinks().filter(l => l.status === 'clear');
    const gap = M.E == null ? null : (M.E - T.formula) / T.formula * 100; // the same textbook figure as the burn card's ledger
    if (M.E != null && M.conf !== 'calibrating' && Math.abs(gap) >= 8) out.push({ dom: 'food', t: `You burn about ${factText('burn')} kcal a day`, s: `${sign(gap)}% from the textbook ${fmt(T.formula)}, learned from your scale and your log. ${burnWords(M)}`, href: '#review-energy' });
    if (P.weekend && !P.weekend.flat && P.weekend.lo > 100) out.push({ dom: 'food', t: `Weekends run ${fmt(P.weekend.d)} kcal higher`, s: `Over ${P.weekend.n} complete days (95% interval ${fmt(P.weekend.lo)} to ${fmt(P.weekend.hi)}). Two such days a week take back about ${fmt(P.weekend.d * 2 / 7)} kcal a day of the deficit.`, href: '#review-energy' });
    for (const l of L.slice(0, 2)) out.push({ dom: l.dom[1] === 'heart' ? 'heart' : l.dom[1], t: `${l.x} → ${l.y}`, s: `${effText(l, false)} per ${l.xu}, across ${l.n} days. ${l.agrees ? 'Matches the research.' : 'Opposite to what the research expects; worth a closer look.'}`, href: '#review-links' });
    const Q = sri();
    if (Q.v != null && Q.v < 74) out.push({ dom: 'sleep', t: `Sleep regularity ${Math.round(Q.v)}`, s: `Below the typical 74–86. Regularity predicted survival more strongly than sleep length in 61,000 adults.`, href: '#recovery-sleep' });
    if (!T.step && P.protein && P.protein.pct < 50) out.push({ dom: 'food', t: `${P.protein.hit} of ${P.protein.tot} main meals reached ${T.perMeal} g protein`, s: 'Spreading protein across meals (about 0.4 g/kg each) supports muscle better than one large serving.', href: '#food' });
    // The long game's biggest lever (markers.js), when there is one worth naming.
    const B = self.bestLever ? bestLever() : null;
    if (B) out.push({ dom: 'heart', t: B.t, s: B.s, href: '#review-long' });
    return out;
  });
}
// Loaded: this file ran to the end.
(self.LOADED ||= []).push('insights.js');
