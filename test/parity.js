// Parity fixtures: node test/parity.js writes them, node test/parity.js --check fails if they no longer match the web
// engine. Each fixture is a state the app could hold and what the web engine works out from it, on a fixed day. The
// Kotlin engine (android/app/src/main/java/app/health/engine) reads the same files in ParityTest.kt and must give the
// same figures, so the two can never drift apart while screens move to Kotlin one at a time. Write and check them where
// the clock has no summer time (India, or GitHub's UTC): the web engine reads days from local noon, which shifts an hour there.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const { seedV3 } = require('./seed.js');
const root = path.join(__dirname, '..'), OUT = path.join(root, 'android/app/src/test/resources/parity');
const ENGINE = ['lib.js', 'errlog.js', 'words.js', 'hrv.js', 'analysis.js', 'data.js', 'exercises.js', 'opengym-ids.js', 'body-data.js', 'sane.js', 'store.js', 'rec.js', 'model.js', 'energy.js'];
const SCRIPTS = ENGINE.map(f => new vm.Script(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f }));

// The engine on a page without a browser, whose clock reads noon on `today`.
function engine(today) {
  const store = new Map(), T = +new Date(today + 'T12:00');
  class D extends Date { constructor(...a) { if (a.length) super(...a); else super(T); } static now() { return T; } }
  const ctx = {
    console, Date: D, Math, JSON, Number, String, Object, Array, Set, Map, Intl, setTimeout, clearTimeout,
    localStorage: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    toast: () => {}, document: { querySelector: () => null, querySelectorAll: () => [], addEventListener: () => {} },
  };
  ctx.self = ctx; ctx.window = ctx;
  vm.createContext(ctx);
  for (const s of SCRIPTS) s.runInContext(ctx);
  return ctx;
}

// ---------- the states ----------
const TODAY = '2026-11-20';
const days = (end, n) => { const d = new Date(end + 'T12:00'); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function rng(seed) { let r = seed; return () => (r = (r * 16807) % 2147483647) / 2147483647; }
const SCENES = {
  // The test seed: 44 days of daily weigh-ins, falling.
  seed: () => seedV3(new Date(TODAY + 'T12:00')),
  // Nothing weighed yet.
  none: () => ({ profile: { sex: 'f', dob: '1990-03-02', h: 164, w0: 70 }, weights: {} }),
  // Four weigh-ins: a trend, but too few for a slope.
  sparse: () => ({ profile: { sex: 'm', dob: '1995-01-01', h: 175, w0: 80 }, weights: { [days(TODAY, 9)]: 80.4, [days(TODAY, 6)]: 80.1, [days(TODAY, 3)]: 79.9, [days(TODAY, 1)]: 80.2 } }),
  // A stretch, 50 days with no scale, then a new stretch: the trend restarts and the slope reads only the new one.
  gap: () => {
    const W = {}, R = rng(11);
    for (let n = 120; n >= 70; n -= 2) W[days(TODAY, n)] = Math.round((88 - (120 - n) * 0.05 + (R() - 0.5)) * 10) / 10;
    for (let n = 19; n >= 0; n--) W[days(TODAY, n)] = Math.round((84 + (19 - n) * 0.04 + (R() - 0.5) * 1.4) * 10) / 10;
    return { profile: { sex: 'm', dob: '1988-06-10', h: 178, w0: 88 }, weights: W };
  },
  // Half a year of irregular weigh-ins, gaining then losing, with values no body can have mixed in.
  long: () => {
    const W = {}, R = rng(29);
    for (let n = 180; n >= 0; n--) {
      if (R() < 0.45) continue;
      const base = n > 90 ? 72 + (180 - n) * 0.02 : 73.8 - (90 - n) * 0.03;
      W[days(TODAY, n)] = Math.round((base + (R() - 0.5) * 1.6) * 10) / 10;
    }
    W[days(TODAY, 40)] = 7.3; W[days(TODAY, 12)] = 730;
    return { profile: { sex: 'f', dob: '1997-09-21', h: 160, w0: 72 }, weights: W };
  },
  // Two weigh-ins on the same stretch, days apart: the slope's spread is under 10 days.
  short: () => {
    const W = {};
    for (let n = 8; n >= 0; n--) W[days(TODAY, n)] = 66 + n * 0.1;
    return { profile: { sex: 'f', dob: '2000-01-01', h: 158, w0: 66 }, weights: W };
  },
};

// What the web engine works out from one state.
function expected(raw) {
  const c = engine(TODAY);
  c.raw = raw;
  vm.runInContext('var S = sanitize(raw); var day = todayKey();', c);
  const get = code => JSON.parse(JSON.stringify(vm.runInContext(code, c) ?? null));
  const ser = get('series()'), ks = ser.map(s => s.k);
  // Days to read the trend on: before the first, on and between weigh-ins, and today.
  const probe = [days(TODAY, 400), ...ks.filter((_, i) => i % 5 === 0), ...ks.map(k => days(k, 1)).filter((_, i) => i % 7 === 3), TODAY];
  // Weigh-ins to check against the trend: near it, far above, far below, after a long gap.
  const checks = [[TODAY, ser.length ? ser[ser.length - 1].t + 0.4 : 70], [TODAY, ser.length ? ser[ser.length - 1].t + 4 : 70], [TODAY, ser.length ? ser[ser.length - 1].t - 3.1 : 70], [days(TODAY, -45), 80]];
  return {
    today: TODAY,
    weights: get('S.weights'),
    expect: {
      gaps: get('weightGaps()'),
      segStart: get('segStart()'),
      series: ser,
      trendOn: probe.map(k => [k, get(`trendOn(${JSON.stringify(k)})`)]),
      slope: get('slope()'),
      slopeCI: get('slopeCI()'),
      check: checks.map(([k, v]) => [k, v, get(`weighCheck(${JSON.stringify(k)}, ${v})`)]),
    },
  };
}

// ---------- the burn (energy.js) ----------
// A logged day as the app stores it: one entry of that many kcal, marked complete.
const meal = k => [{ id: 'x', n: 'Meal', u: '1 plate', k: Math.round(k), p: 90, fb: 20, cat: 'roti', q: 1, m: 'lunch' }];
function daily(n, f) { const o = {}; for (let i = n; i >= 0; i--) { const v = f(i, days(TODAY, i)); if (v != null) o[days(TODAY, i)] = v; } return o; }
function logged(n, chance, kcal, seed) {
  const R = rng(seed), food = {}, full = {};
  for (let i = n; i >= 1; i--) if (R() < chance) { const k = days(TODAY, i); food[k] = meal(kcal(i, R)); full[k] = true; }
  return { food, full };
}
const ESCENES = {
  // The test seed: falling weight, 30 days of food judged complete by their meals, steps and lifting.
  seed: SCENES.seed,
  // Nothing weighed: the formula alone.
  none: SCENES.none,
  // 100 days of steady loss, most days weighed and logged, a waist for body fat.
  steady: () => {
    const R = rng(5);
    return {
      profile: { sex: 'm', dob: '1994-04-12', h: 176, w0: 82, waist0: 92, days: 3 },
      weights: daily(100, i => (R() < 0.85 ? Math.round((82 - (100 - i) * 0.04 + (R() - 0.5) * 1.2) * 10) / 10 : null)),
      steps: daily(100, () => Math.round(7000 + (R() - 0.5) * 4000)),
      ...logged(100, 0.7, (i, r) => 2150 + (r() - 0.5) * 500, 6),
    };
  },
  // Gaining, with a waist RFM can't use (so body fat comes from BMI), weighed every other day, food on a few days, steps on some.
  nowaist: () => {
    const R = rng(17);
    return {
      profile: { sex: 'f', dob: '2001-08-30', h: 162, w0: 58, waist0: 40, days: 2 },
      weights: daily(60, i => (i % 2 ? null : Math.round((58 + (60 - i) * 0.03 + (R() - 0.5)) * 10) / 10)),
      steps: daily(60, () => (R() < 0.6 ? Math.round(5000 + R() * 5000) : null)),
      ...logged(60, 0.4, (i, r) => 2300 + (r() - 0.5) * 400, 18),
    };
  },
  // A log far under what the scale shows: a burn no body runs at, so nothing is shown.
  unclean: () => ({
    profile: { sex: 'm', dob: '1990-01-01', h: 180, w0: 80, waist0: 90, days: 3 },
    weights: daily(70, i => Math.round((80 + Math.sin(i) * 0.3) * 10) / 10),
    ...logged(70, 1, () => 400, 3),
  }),
  // The weight gap scene with food on the new stretch: the filter starts after the gap.
  gap: () => ({ ...SCENES.gap(), ...logged(19, 0.8, (i, r) => 2400 + (r() - 0.5) * 600, 12) }),
};

function expectedEnergy(raw) {
  const c = engine(TODAY);
  c.raw = raw;
  vm.runInContext('var S = sanitize(raw); var day = todayKey(); var M = energyModel();', c);
  const get = code => JSON.parse(JSON.stringify(vm.runInContext(code, c) ?? null));
  const M = get('M');
  const keep = ['formula', 'bmr', 'E', 'conf', 'unclean', 'sd', 'lo', 'hi', 'W', 'sdW', 'noise', 'gap', 'rate', 'week', 'nW', 'nI', 'days', 'rho', 'fatShare', 'fm'];
  return {
    today: TODAY,
    input: {
      profile: get('({ sex: S.profile.sex, h: S.profile.h, w0: S.profile.w0, waist0: S.profile.waist0 || null, age: ageYears() })'),
      weights: get('S.weights'),
      waist: get('S.waist'),
      intake: get('Object.fromEntries(Object.keys(S.food).filter(k => S.food[k] && isComplete(k)).sort().map(k => [k, totals(k).k]))'),
      steps: get('Object.fromEntries(Object.keys(S.steps).sort().map(k => [k, stepsOn(k)]).filter(e => e[1] != null))'),
      stepMean: M.stepMean,
      perWk: M.perWk,
    },
    expect: { ...Object.fromEntries(keep.map(f => [f, M[f] ?? null])), unclean: !!M.unclean, bf: M.bf ? { pct: M.bf.pct, src: M.bf.src } : null, hist: M.hist },
  };
}

// ---------- HRV against your own range (model.js hrvState, nightly) ----------
const P0 = { sex: 'm', dob: '1992-05-05', h: 176, w0: 75 };
const morning = (n, seed, f) => { const R = rng(seed); return daily(n, i => { const r = R(), h = R(); return f(i, r) ? { rmssd: Math.round(f(i, r) * 10) / 10, hr: 56 + Math.round(h * 6) } : null; }); };
const HSCENES = {
  // The test seed: morning checks on about two days in three, no watch.
  seed: () => seedV3(new Date(TODAY + 'T12:00')),
  // Five checks: too few for a range.
  few: () => ({ profile: P0, hrv: morning(4, 3, () => 45) }),
  // Twelve days of checks only: the range is read from all of them and marked provisional.
  provisional: () => ({ profile: P0, hrv: morning(11, 5, (i, r) => 40 + (r - 0.5) * 10) }),
  // Seven weeks of steady checks, then a week well down with heart rate up.
  low: () => ({ profile: P0, hrv: Object.fromEntries(Object.entries(morning(50, 7, (i, r) => (i < 6 ? 30 : 48) + (r - 0.5) * 8)).map(([k, v]) => [k, gapDays(k) < 6 ? { ...v, hr: v.hr + 6 } : v])) }),
  // A week well up, and checks with gaps and a reading no body gives.
  high: () => {
    const H = morning(55, 9, (i, r) => (r < 0.3 ? null : (i < 7 ? 70 : 50) + (r - 0.5) * 12));
    H[days(TODAY, 20)] = { rmssd: 260, hr: 60 };
    return { profile: P0, hrv: H };
  },
  // The watch only: overnight HRV and breathing rate, the last week down and breathing up last night.
  watch: () => {
    const R = rng(13);
    return { profile: P0, wx: daily(44, i => ({ hv: Math.round(((i < 7 ? 34 : 44) + (R() - 0.5) * 9) * 10) / 10, br: Math.round(((i === 0 ? 17.5 : 14.2) + (R() - 0.5) * 1.2) * 10) / 10 })) };
  },
  // The watch with gaps: too few nights for breathing, HRV only some nights.
  watchsparse: () => { const R = rng(17); return { profile: P0, wx: daily(40, i => (R() < 0.5 ? { hv: 40 + R() * 6 } : i % 9 === 0 ? { br: 15 } : null)) }; },
};
function gapDays(k) { return Math.round((new Date(TODAY + 'T12:00') - new Date(k + 'T12:00')) / 864e5); }

function expectedHrv(raw) {
  const c = engine(TODAY);
  c.raw = raw;
  vm.runInContext('var S = sanitize(raw); var day = todayKey();', c);
  const get = code => JSON.parse(JSON.stringify(vm.runInContext(code, c) ?? null));
  const probe = [TODAY, days(TODAY, 1), days(TODAY, 6), days(TODAY, 15), days(TODAY, 40)];
  return {
    today: TODAY,
    hrv: get('S.hrv'),
    wx: get('Object.fromEntries(Object.entries(S.wx).map(([k, v]) => [k, { hv: v.hv, br: v.br }]))'),
    expect: probe.map(k => {
      const q = JSON.stringify(k);
      return { k, state: get(`hrvState(${q})`), hv: get(`nightly('hv', ${q}, true)`), br: get(`nightly('br', ${q})`) };
    }),
  };
}

function all() {
  return {
    ...Object.fromEntries(Object.entries(SCENES).map(([n, f]) => [`weight-${n}`, expected(f())])),
    ...Object.fromEntries(Object.entries(ESCENES).map(([n, f]) => [`energy-${n}`, expectedEnergy(f())])),
    ...Object.fromEntries(Object.entries(HSCENES).map(([n, f]) => [`hrv-${n}`, expectedHrv(f())])),
  };
}
const file = n => path.join(OUT, `${n}.json`);

function check() {
  const bad = [];
  for (const [n, fx] of Object.entries(all())) {
    const now = fs.existsSync(file(n)) ? fs.readFileSync(file(n), 'utf8') : null;
    if (now !== JSON.stringify(fx, null, 1) + '\n') bad.push(n);
  }
  return bad;
}
module.exports = { check };

if (require.main === module) {
  if (process.argv.includes('--check')) {
    const bad = check();
    if (bad.length) { console.log(`Parity fixtures out of date (${bad.join(', ')}): run node test/parity.js and the Kotlin tests.`); process.exit(1); }
    console.log('ok    parity fixtures match the web engine');
  } else {
    fs.mkdirSync(OUT, { recursive: true });
    for (const [n, fx] of Object.entries(all())) fs.writeFileSync(file(n), JSON.stringify(fx, null, 1) + '\n');
    console.log(`Wrote ${Object.keys(all()).length} fixtures to ${path.relative(root, OUT)}.`);
  }
}
