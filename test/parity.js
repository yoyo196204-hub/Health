// Parity fixtures: node test/parity.js writes them, node test/parity.js --check fails if they no longer match the web
// engine. Each fixture is a state the app could hold and what the web engine works out from it, on a fixed day. The
// Kotlin engine (android/app/src/main/java/app/health/engine) reads the same files in ParityTest.kt and must give the
// same figures, so the two can never drift apart while screens move to Kotlin one at a time. Write and check them where
// the clock has no summer time (India, or GitHub's UTC): the web engine reads days from local noon, which shifts an hour there.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const { seedV3, seedDays } = require('./seed.js');
const root = path.join(__dirname, '..'), OUT = path.join(root, 'android/app/src/test/resources/parity');
const ENGINE = ['lib.js', 'errlog.js', 'words.js', 'hrv.js', 'analysis.js', 'data.js', 'exercises.js', 'opengym-ids.js', 'body-data.js', 'sane.js', 'store.js', 'rec.js', 'model.js', 'foods.js', 'energy.js', 'insights.js', 'experiments.js', 'facts.js', 'markers.js', 'opengym.js', 'strap-read.js', 'strap-trends.js', 'timeline.js', 'train.js', 'week.js'];
const SCRIPTS = ENGINE.map(f => new vm.Script(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f }));
// facts.js names a meal the way the food screen does (view-food.js mealName): that one line, read from the screen's file.
SCRIPTS.push(new vm.Script(fs.readFileSync(path.join(root, 'view-food.js'), 'utf8').match(/^const mealName = .*$/m)[0], { filename: 'view-food.js' }));

// The week compares two periods the way the watch screen does (view-watch.js wvCompare), and its review keeps from the
// four-week brief (view-review.js briefData and briefNum): those pieces, read from the screens' files.
const piece = (f, re) => SCRIPTS.push(new vm.Script(fs.readFileSync(path.join(root, f), 'utf8').match(re)[0], { filename: f }));
piece('view-watch.js', /^function wvCompare[\s\S]*?\n}\n/m);
piece('view-review.js', /^const BRIEF_MAX[\s\S]*?(?=\n\/\/ What changed)/m);
// Today as the shell draws it (native.js shellToday): the Next card (view-today.js nextAction, flow.js proteinDue) and the
// meal icons (ui.js), taken from the page's own files.
piece('ui.js', /^const MEAL_IC = .*$/m);
piece('flow.js', /^function proteinDue\(\)[\s\S]*?\n}\n/m);
piece('view-today.js', /^function nextAction\(\)[\s\S]*?\n}\n/m);
piece('native.js', /^const plainText = [\s\S]*?(?=\n\/\/ Food, drawn by the shell)/m);
// Food as the shell draws it (native.js shellFood): the coach line, the day's colour, the usual foods, the two rows under
// the day (view-food.js), the protein blocks (play.js), the Due card (flow.js) and the timeline link, from the page's files.
piece('native.js', /^const dcol = [\s\S]*?(?=\n\/\/ Heart, drawn by the shell)/m);
piece('view-food.js', /^function coach\([\s\S]*?\n}\n/m);
piece('view-food.js', /^function dayColor.*$/m);
piece('view-food.js', /^const FSUM_KEY[\s\S]*?^function fsumOpen.*$/m);
piece('view-food.js', /^function usualFor[\s\S]*?\n}\n/m);
piece('view-food.js', /^function proteinLineText[\s\S]*?\n}\n/m);
piece('view-food.js', /^function foodHrvText[\s\S]*?\n}\n/m);
piece('ui.js', /^function sureData[\s\S]*?^function burnSure\(M\)[\s\S]*?\n}\n/m);
piece('play.js', /^function blockPlan[\s\S]*?\n}\n/m);
piece('flow.js', /^const DUE = [\s\S]*?\n};\n/m);
piece('flow.js', /^const DONE_WORDS = .*$/m);
piece('view-timeline.js', /^function tlCompact.*$/m);
// Heart as the shell draws it (native.js shellHeart): the figures and words of Recovery and Sleep (view-recovery.js), the
// illness reasons (view-today.js), the watch app's name and freshness (native.js), from the page's files.
piece('ui.js', /^function why\(key.*$/m);
piece('flow.js', /^function ctxLine\(\)[\s\S]*?\n}\n/m);
piece('view-today.js', /^function illReasons[\s\S]*?\n}\n/m);
piece('view-recovery.js', /^const VERDICT = [\s\S]*?(?=\nfunction calRow)/m);
piece('view-recovery.js', /^function amCardDue.*$/m);
piece('native.js', /^function nat\(method.*$/m);
piece('native.js', /^function watchApp\(\)[\s\S]*?^const watchAppHere.*$/m);
piece('native.js', /^function watchWrote\(\)[\s\S]*?\n}\n/m);
piece('native.js', /^function watchLagging\(\)[\s\S]*?\n}\n/m);
piece('native.js', /^const noWhy = [\s\S]*?(?=\n\/\/ Insights, drawn by the shell)/m);
// Insights and You as the shell draws them (native.js shellInsights, shellYou): the Brief's week, lists and lines and the
// Body (view-review.js, view-tests.js), and You's numbers and tiles (view-me.js), from the page's files. The data checks
// themselves are the page's (view-checks.js runChecks): their count comes in as the phone hands it over (CK).
piece('view-review.js', /^function monthSpan[\s\S]*?\n}\n/m);
piece('view-review.js', /^function bodyParts[\s\S]*?\n}\n/m);
piece('view-review.js', /^function briefChangeData[\s\S]*?\n}\n/m);
piece('view-review.js', /^function briefCardData[\s\S]*?\n}\n/m);
piece('view-review.js', /^function briefWeekData[\s\S]*?\n}\n/m);
piece('view-review.js', /^function linksHold[\s\S]*?\n}\n/m);
piece('view-review.js', /^function linksLineData[\s\S]*?\n}\n/m);
piece('view-tests.js', /^function expLineData[\s\S]*?\n}\n/m);
piece('view-checks.js', /^function checkLine\(\).*$/m);
piece('view-me.js', /^function meData[\s\S]*?\n}\n/m);
piece('view-me.js', /^function buildAge\(\).*$/m);
piece('native.js', /^function remindOn\(\).*$/m);
piece('native.js', /^function shellBrief[\s\S]*?(?=\n\/\/ You, drawn by the shell)/m);
piece('native.js', /^function shellYou[\s\S]*?\n}\n/m);

// The engine on a page without a browser, whose clock reads noon on `today` (or the time given).
function engine(today, hm = '12:00') {
  const store = new Map(), T = +new Date(`${today}T${hm}`);
  class D extends Date { constructor(...a) { if (a.length) super(...a); else super(T); } static now() { return T; } }
  const ctx = {
    console, Date: D, Math, JSON, Number, String, Object, Array, Set, Map, Intl, setTimeout, clearTimeout,
    localStorage: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    NEV: {}, FLOW: { show: {} }, NATIVE: null, APP: null, SYNC: {}, HR: {}, REFRESH: {}, WIDE: { matches: false }, SUB: { recovery: 'rec', review: 'brief' }, CTX: {}, tab: 'recovery', HT: { k: 'hrv' },
    CK: { bad: 0, look: 0, ok: 24, na: 2, all: 26 }, checkSummary: () => ctx.CK, BACKUP: { folder: null }, UPD: {}, RELEASE: null, BUILD: 'dev', censusPut: () => {}, toast: () => {}, document: { querySelector: () => null, querySelectorAll: () => [], addEventListener: () => {} },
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

// The native handover (engine/Handover.kt): the saved text exactly as the vault holds it, and this engine's reading of
// it as the page hands it over. Hostile and odd texts, and the saved states of the model scenes.
function expectedHandover(text) {
  const c = engine(TODAY);
  c.text = text;
  return { raw: text, web: vm.runInContext('JSON.stringify(sanitize(JSON.parse(text)))', c) };
}
// ---------- beat-to-beat maths (hrv.js): synthetic strap recordings, each built to reach one branch ----------
// Beats from a heart rate that rises and falls with breathing (rsa bpm at fb Hz) and with a slower wave (lf bpm at
// 0.08 Hz), plus noise, rounded to whole ms as a strap gives them, so the inputs never depend on the platform's sine.
function beatSeries(seed, { n, hr = 64, rsa = 4, fb = 0.25, lf = 1.5, noise = 14 }) {
  const R = rng(seed), out = [];
  let t = 0;
  for (let i = 0; i < n; i++) {
    const h = hr + rsa * Math.sin(2 * Math.PI * fb * t) + lf * Math.sin(2 * Math.PI * 0.08 * t);
    const x = Math.round(60000 / h + (R() - 0.5) * noise);
    out.push(x); t += x / 1000;
  }
  return out;
}
const BSCENES = {
  // Five minutes at rest, breathing 15 a minute: nothing to correct, every measure and the full spectrum.
  clean: () => ({ raw: beatSeries(3, { n: 300 }), fb: 0.25 }),
  // The strap missed beats: two beats arrive as one.
  missed: () => { const r = beatSeries(5, { n: 260 }); for (const i of [200, 120, 40]) r.splice(i, 2, r[i] + r[i + 1]); return { raw: r, fb: 0.25 }; },
  // A spurious beat splits one in two.
  extra: () => { const r = beatSeries(7, { n: 240 }); for (const i of [150, 50]) r.splice(i, 1, Math.round(r[i] * 0.35), Math.round(r[i] * 0.65)); return { raw: r, fb: 0.25 }; },
  // An early beat and the pause after it.
  ectopic: () => { const r = beatSeries(9, { n: 260 }); for (const i of [60, 130, 220]) { const s = r[i] + r[i + 1]; r[i] = Math.round(r[i] * 0.62); r[i + 1] = s - r[i]; } return { raw: r, fb: 0.25 }; },
  // Beats that fit no pattern: one half again too long, one short beat before a normal one, two short beats in a row
  // (no pause after the first, so not ectopic), a short last beat.
  other: () => {
    const r = beatSeries(13, { n: 200 });
    r[70] = Math.round(r[70] * 1.5); r[150] = Math.round(r[150] * 0.55); r[100] = Math.round(r[100] * 0.35); r[101] = Math.round(r[101] * 0.4); r[199] = Math.round(r[199] * 0.6);
    return { raw: r, fb: 0.25 };
  },
  // A steady heart with single beats off by 9% to 18%, long and short in turn, 0.2% apart: they fall on both sides of
  // the 12% rule, so the rule is pinned to its value.
  margin: () => {
    const r = beatSeries(31, { n: 560, rsa: 1, lf: 0.5, noise: 6 });
    for (let k = 0; k < 45; k++) { const i = 20 + 12 * k, d = 0.09 + 0.002 * k; r[i] = Math.round(r[i] * (k % 2 ? 1 - d : 1 + d)); }
    return { raw: r, fb: 0.25 };
  },
  // Calm breathing, then slow paced breathing, with single beats lengthened by 150 to 710 ms, 20 ms apart: the
  // allowed distance follows the spread of the beats around (5.2 quartile deviations over 91 beats) as it grows.
  mixed: () => {
    const r = [...beatSeries(37, { n: 200 }), ...beatSeries(41, { n: 260, hr: 66, rsa: 12, fb: 0.1, lf: 0, noise: 10 })];
    for (let k = 0; k * 16 + 8 < r.length; k++) r[k * 16 + 8] += 150 + 20 * k;
    return { raw: r, fb: 0.1 };
  },
  // Values no heart gives and gaps: alone among good beats, at the start, and a run too long to fill from neighbours.
  range: () => {
    const r = beatSeries(15, { n: 140 });
    r[0] = 150; r[20] = 3000; r[21] = null; r[45] = 0; r[46] = 2400;
    for (let i = 80; i < 92; i++) r[i] = i % 2 ? 100 : 5000;
    return { raw: r, fb: 0.25 };
  },
  // Too few beats for anything but the list itself; a missing value among them.
  tiny: () => ({ raw: [null, 900, 120], fb: 0.25 }),
  // Enough beats for a spectrum, too few for a reading.
  few: () => ({ raw: beatSeries(19, { n: 25 }), fb: 0.25 }),
  // A metronome: no variability at all (log of zero, no ratio), too short for the spectrum.
  flat: () => ({ raw: Array(45).fill(1000), fb: 0.25 }),
  // About 75 s: long enough for HF, too short for LF.
  minute: () => ({ raw: beatSeries(23, { n: 80 }), fb: 0.25 }),
  // Paced breathing at 6 a minute: heart rate swings 25 bpm with each breath and none of it may be corrected.
  slow: () => ({ raw: beatSeries(29, { n: 400, hr: 66, rsa: 12, fb: 0.1, lf: 0, noise: 10 }), fb: 0.1 }),
};
// Every figure to 12 significant digits: the spectrum goes through sine and cosine, which may differ in the last bit
// between Node versions, and the fixtures are compared byte for byte. Whole numbers are kept as they are.
const deep12 = v => Array.isArray(v) ? v.map(deep12) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep12(x)]))
  : typeof v === 'number' && Number.isFinite(v) && !Number.isInteger(v) ? +v.toPrecision(12) : v;
function expectedBeats({ raw, fb }) {
  const c = engine(TODAY);
  c.raw = raw; c.fb = fb;
  const get = code => deep12(JSON.parse(JSON.stringify(vm.runInContext(code, c) ?? null)));
  vm.runInContext('var C = rrClean(raw), S = lombScargle(C.rr), T = beatTimes(C.rr, 5e6);', c);
  return {
    raw, fb,
    clean: get('C'),
    metrics: get('hrvMetrics(raw)'),
    plain: get('hrvMetrics(raw, false)'),
    spectrum: get('S'),
    bands: get('S && Object.fromEntries(Object.entries(BAND).map(([k, b]) => [k, bandPower(S, b)]))'),
    peaks: get('S && [peakFreq(S, 0.1, 0.5), peakFreq(S, 0.04, 0.15, 1.5), peakFreq(S, 0.1, 0.5, 1e6), peakFreq(S, 0, 0.003), peakFreq(S, 0.6, 1), peakFreq(S, 0.0715, 0.0725, 1), peakFreq(S, 0.0795, 0.0805, 1)]'),
    stats: get('[rrStats(C.rr), rrStats(C.rr, 5, Math.min(40, C.rr.length)), rrStats(C.rr, 3, 12)]'),
    rolling: get('[rollingRmssd(C.rr), rollingRmssd(C.rr, 10)]'),
    times: get('T'),
    rsa: get('T.length ? rsaCycles(T, T[0][0] - 300, 1000 / fb) : null'),
    share: get('[rhythmShare(raw, fb), rhythmShare(raw, 0), rhythmShare(raw, 0.3)]'),
  };
}
// versus(): today's figure against your own history, every word and record.
const VCASES = (() => {
  const R = rng(41), h = Array.from({ length: 20 }, () => Math.round((40 + (R() - 0.5) * 12) * 10) / 10);
  return [[null, h], [45, h.slice(0, 6)], [45, [...h.slice(0, 6), null, 'x']], [41, h], [44.5, h], [46.5, h], [49.1, h], [32.8, h], [52, h], [80, h], [36.5, h], [20, h], [41, null],
    [40, Array(9).fill(40)], [41, Array(9).fill(40)], [h[3], h], [45.15, h.slice(0, 8)]];
})();
function expectedVersus() {
  const c = engine(TODAY);
  c.cases = VCASES;
  return { cases: VCASES, expect: deep12(JSON.parse(JSON.stringify(vm.runInContext('cases.map(([v, h]) => versus(v, h))', c)))) };
}
// ---------- a whole strap recording (analysis.js): beats as the strap sent them, packets, your edits ----------
// A recording as rec.js keeps it: the beats that arrived (ms, or the strap's 1/1024 s), and for each Bluetooth packet
// the last beat in it and when it arrived (ms from the start: the true time of that beat plus 40–100 ms on the way).
// Beats in `lost` never arrive; `late` delays chosen packets.
function recOf(seed, beats, { lost = [], late = {}, units = false, edits } = {}) {
  const R = rng(seed), raw = [], pk = [];
  let t = 0, k = 0;
  for (let i = 0; i < beats.length; i++) {
    t += beats[i];
    if (lost.includes(i)) continue;
    raw.push(beats[i]);
    if (R() < 0.6 || i === beats.length - 1) { pk.push([raw.length - 1, Math.round(t + 40 + R() * 60 + (late[k] || 0)), Math.round(60000 / beats[i]), 1]); k++; }
  }
  const r = units ? { ru: raw.map(x => Math.round(x * 1.024)), pk } : { rr: raw, pk };
  if (edits) r.edits = edits;
  return r;
}
// Exercise: heart rate climbing from 100 to 170 over 20 minutes while the beats lose their correlation (α1 falls
// through 0.75 and 0.5), with a stretch where over 5% of beats needed correcting.
function exerciseBeats(seed) {
  const R = rng(seed), out = [];
  let t = 0, e = 0;
  while (t < 1200) {
    const f = t / 1200, hr = 100 + 70 * f, phi = 0.92 - 1.35 * f, sd = 14 - 10 * f;
    e = phi * e + (R() - 0.5) * 2 * sd;
    let x = Math.round(60000 / hr + e);
    if (t > 240 && t < 330 && out.length % 12 === 0) x = Math.round(x * 1.6);
    out.push(x); t += x / 1000;
  }
  return out;
}
// Lying three minutes, then standing: the heart speeds up to about the 15th beat and slows to about the 30th.
function standBeats(seed, settle = 12) {
  const lie = beatSeries(seed, { n: 180, hr: 60, rsa: 3 }), R = rng(seed + 1), up = [];
  for (let k = 0; k < 150; k++) {
    const hr = k <= 15 ? 60 + 35 * k / 15 : k <= 30 ? 95 - (35 - settle) * (k - 15) / 15 : 60 + settle + 3 * Math.min(1, (k - 30) / 20);
    up.push(Math.round(60000 / hr + (R() - 0.5) * 10));
  }
  return { beats: [...lie, ...up], stand: lie.reduce((a, b) => a + b, 0) / 1000 };
}
const RSCENES = {
  // Five and a half minutes at rest, every packet on time: every measure, VLF and the triangular index included.
  clean: () => ({ r: recOf(61, beatSeries(43, { n: 360 })) }),
  // The same in the strap's own units (1/1024 s).
  units: () => ({ r: recOf(61, beatSeries(43, { n: 360 }), { units: true }) }),
  // Beats lost in transit twice (a gap each), one packet held up by the phone alone (not a gap), two late in a row
  // with the next on time (not a gap either), and packets repeated or out of order.
  lost: () => {
    const r = recOf(67, beatSeries(47, { n: 330 }), { lost: [100, 101, 102, 103, 104, 220, 221], late: { 30: 1500, 120: 900, 121: 1200 } });
    r.pk.splice(60, 0, r.pk[58].slice()); r.pk.splice(90, 0, [r.pk[80][0], r.pk[89][1] + 5, 60, 1]);
    return { r };
  },
  // Missed and extra beats: one raw beat becoming two corrected ones and two raw beats becoming one. Breathing 21 a
  // minute, near the top of the range the breathing peak is looked for in.
  artefacts: () => {
    const b = beatSeries(71, { n: 320, fb: 0.35 });
    for (const i of [250, 160, 60]) b.splice(i, 2, b[i] + b[i + 1]);
    for (const i of [210, 110]) b.splice(i, 1, Math.round(b[i] * 0.4), Math.round(b[i] * 0.6));
    return { r: recOf(73, b) };
  },
  // Your edits: a trim, an excluded stretch, a beat dropped, a corrected beat kept as recorded, a keep on a beat
  // that needed nothing.
  edits: () => {
    const b = beatSeries(79, { n: 360 });
    b.splice(200, 2, b[200] + b[201]); b[120] = Math.round(b[120] * 1.5);
    return { r: recOf(83, b, { edits: { trim: [12.4, 320.5], ex: [[100, 131.5], [400, 500]], beat: { 50: 'drop', 120: 'keep', 200: 'keep', 300: 'keep' } } }) };
  },
  // Exercise, beats only (no packets).
  exercise: () => ({ r: { rr: exerciseBeats(89) }, max: 185 }),
  // The lying-to-standing test.
  stand: () => { const s = standBeats(97); return { r: recOf(101, s.beats), stand: s.stand }; },
  // Over two hours: the timeline thins its points.
  long: () => ({ r: { rr: beatSeries(103, { n: 5600, hr: 45, rsa: 2 }) }, only: 'timeline' }),
  // Too short for anything but the series; under three beats, nothing at all.
  short: () => ({ r: recOf(107, beatSeries(109, { n: 40 })) }),
  tiny: () => ({ r: { rr: [900, 950] } }),
  // Exactly four minutes (beats of 0.75 and 1.25 s add up without rounding): no fifth, empty minute.
  even: () => ({ r: { rr: Array.from({ length: 240 }, (_, i) => (i % 2 ? 1250 : 750)) } }),
};
function expectedRec({ r, stand = null, max = 190, only }) {
  const c = engine(TODAY);
  c.r = r; c.stand = stand; c.max = max;
  const get = code => deep12(JSON.parse(JSON.stringify(vm.runInContext(code, c) ?? null)));
  vm.runInContext('var X = recSeries(r), TLX = X && timeline(X);', c);
  if (only) return { r, stand, max, timeline: get('TLX') };
  // Long series are written as every 7th beat; short ones whole.
  const ser = get(`X && (() => {
    const every = X.n > 600 ? 7 : 1, pick = a => Array.from(a).filter((_, i) => i % every === 0);
    return { every, raw: pick(X.raw), E: pick(X.E), rr: pick(X.rr), T: pick(X.T), fix: pick(X.fix), src: pick(X.src), inc: pick(X.inc), runs: X.runs, gaps: X.gaps, dur: X.dur, n: X.n };
  })()`);
  return {
    r, stand, max,
    series: ser,
    whole: get('X && analyse(X)'),
    plain: get('X && analyse(X, 0, X.n, false)'),
    win: get('X && analyse(X, ...idxAt(X, 30, 150))'),
    part: get('X && analyse(X, 3, 9)'),
    idx: get('X && [idxAt(X, 0, 60), idxAt(X, 59.5, 61), idxAt(X, X.dur - 10, X.dur + 5)]'),
    lb: get('X && [lowerBound(X.T, 0), lowerBound(X.T, 100), lowerBound(X.T, 1e9)]'),
    perMinute: get('X && perMinute(X)'),
    timeline: get('TLX'),
    quiet: get('X && timeline(X, { step: 10, win: 30, a1: false, br: false })'),
    load: get('X && hrLoad(X, max)'),
    // Standing read a few seconds early and late too, so each window's edges matter.
    r3015: get('X && stand != null ? [...[-3, 0, 2, 3, 4, 5, 6, 7, 8, 10].map(d => ratio3015(X, stand + d)), ratio3015(X, X.dur - 5)] : null'),
    // Runs cut so that 10 beats give only 4 differences, and a window of about 245 s (just over the 240 s the
    // triangular index needs); DFA on 70, 63 and 59 beats (the shortest it reads is 4 boxes of the largest size, and 60).
    chop: get('X && X.n >= 16 ? [statsRuns(X.rr, [[0, 2], [3, 5], [6, 8], [9, 11], [12, 13], [14, 15]]), statsRuns(X.rr, [[0, 6], [7, 13]])] : null'),
    w245: get('X && analyse(X, ...idxAt(X, 0, 245), false)'),
    dfa: get('X && X.n >= 70 ? [dfaAlpha(X.rr.slice(0, 70), 4, 16), dfaAlpha(X.rr.slice(0, 63), 4, 15), dfaAlpha(X.rr.slice(0, 59), 4, 14)] : null'),
    cross: get('TLX && [a1Cross(TLX, 0.75), a1Cross(TLX, 0.5)]'),
  };
}
// a1Cross() on hand-built timelines, and ownRef() on histories: every way each can say no.
const ACASES = (() => {
  const line = (n, h0, h1, a0, a1, wig = 0) => Array.from({ length: n }, (_, i) => ({ hr: h0 + (h1 - h0) * i / (n - 1), a1: a0 + (a1 - a0) * i / (n - 1) + (i % 2 ? wig : -wig) }));
  return [
    ['crosses', line(10, 120, 165, 1.05, 0.5, 0.02), 0.75],
    ['second', line(10, 150, 175, 0.75, 0.3, 0.01), 0.5],
    ['few', line(5, 120, 165, 1.05, 0.5), 0.75],
    ['never below', line(8, 120, 165, 1.05, 0.72), 0.75],
    ['never above', line(8, 120, 165, 0.78, 0.45), 0.75],
    ['narrow', line(8, 140, 148, 1.0, 0.5), 0.75],
    ['scattered', line(10, 120, 165, 0.8, 0.7, 0.3), 0.75],
    ['loose', line(10, 120, 165, 0.98, 0.5, 0.15), 0.75],
    ['nulls', [...line(10, 120, 165, 1.05, 0.5, 0.02), { hr: null, a1: 0.7 }, { hr: 150, a1: null }], 0.75],
    ['outside', [...Array.from({ length: 10 }, (_, i) => ({ hr: 120 + i, a1: 1.08 - 0.004 * i })), { hr: 131, a1: 0.69 }], 0.75],
  ];
})();
const OCASES = (() => {
  const R = rng(113), h = Array.from({ length: 15 }, () => Math.round((3.7 + (R() - 0.5) * 0.6) * 1000) / 1000);
  return [[null, h], [3.7, h.slice(0, 6)], [3.7, [...h.slice(0, 6), null, 'x']], [3.2, h], [3.71, h], [4.2, h], [3.5, Array(8).fill(3.5)], [3.25, Array(8).fill(3.5)], [-2, [-1, -1.2, -0.9, -1.1, -1, -1.3, -0.8]], [3.7, null]];
})();
function expectedRecCases() {
  const c = engine(TODAY);
  c.ac = ACASES; c.oc = OCASES;
  return deep12(JSON.parse(JSON.stringify({
    a1: { cases: ACASES, expect: vm.runInContext('ac.map(([, p, l]) => a1Cross(p, l))', c) },
    own: { cases: OCASES, expect: vm.runInContext('oc.map(([v, h]) => ownRef(v, h))', c) },
    norms: vm.runInContext('NORMS', c),
  })));
}
// ---------- strap recordings, read (rec.js, strap-read.js, strap-trends.js) ----------
// A state with the strap used for months and recordings of every kind: what one recording means, the newest resting
// reading, the trends, and the watch's calibration against the strap. Recordings are built from beats as in rec-*.
const atK = (k, h, m = 0) => +new Date(`${k}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
let RID = 0;
function recAt(k, h, m, kind, rest) { const t0 = atK(k, h, m) + (RID++ % 7) * 1000; return { id: `r${t0}`, t0, kind, ...rest }; }
const rest = (seed, o = {}) => recOf(seed, beatSeries(seed + 1, { n: 300, hr: 60, ...o }));
function strapRecs() {
  RID = 0;
  const R = [], me = (i, h, kind, x) => R.push(recAt(days(TODAY, i), h, 0, kind, { who: 'me', ...x }));
  // Twelve ordinary mornings, lying, then the ones built to read high, low and strained against them.
  for (let i = 16; i >= 5; i--) me(i, 7, 'morning', { pos: 'lying', ...rest(200 + i, { rsa: 3.6 + (i % 5) * 0.2 }), ref: { s: 'hrv', k: days(TODAY, i) } });
  me(4, 7, 'morning', { pos: 'lying', ...rest(230, { rsa: 9, noise: 30 }) });
  me(3, 7, 'morning', { pos: 'lying', ...rest(231, { rsa: 9, noise: 30, hr: 70 }) });
  me(2, 7, 'morning', { pos: 'lying', ...rest(232, { hr: 69 }), ref: { s: 'hrv', k: days(TODAY, 2) } });
  me(1, 7, 'morning', { pos: 'lying', ...rest(233, { rsa: 1.2, noise: 5 }), ref: { s: 'hrv', k: days(TODAY, 1) } });
  me(0, 7, 'morning', { pos: 'lying', ...rest(234, { rsa: 1.2, noise: 5, hr: 71 }), ref: { s: 'hrv', k: TODAY } });
  // Not counted (incomplete), a morning too short to read, one breathing slowly, sitting ones, and spot checks.
  me(0, 6, 'morning', { pos: 'lying', inc: true, ...rest(235) });
  me(6, 8, 'morning', { pos: 'lying', rr: [900, 950, 910] });
  me(9, 6, 'morning', { pos: 'sitting', ...rest(236, { fb: 0.12, rsa: 6 }) });
  for (let i = 1; i <= 3; i++) me(i * 2, 13, 'spot', { pos: 'sitting', ...rest(240 + i, { hr: 72 }) });
  // A morning with lost beats (read loosely) and your edits; one whose only trim is the one the session set itself.
  { const b = beatSeries(250, { n: 320 }); for (let i = 20; i < 300; i += 9) b[i] = Math.round(b[i] * 1.7);
    me(11, 6, 'morning', { pos: 'standing', ...recOf(251, b), edits: { ex: [[30, 40.5]], beat: { 12: 'drop' } } }); }
  me(12, 6, 'morning', { pos: 'standing', ...rest(252), edits: { trim: [5, 200] }, x: { trim0: [5, 200] } });
  // Cardio: four with beats (the last read against the three before), one with only the strap's 5-second heart rate.
  [[40, { vt1: 138, hrr: 24, hr0: 160 }], [30, { vt1: 141, hrr: 15, hr0: 158 }], [20, { hrr: 9, hr0: 165 }], [8, { vt1: 143, hrr: 18, hr0: 161, avg: 141, max: 168 }]]
    .forEach(([i, x], j) => me(i, 18, 'cardio', { rr: exerciseBeats(300 + j).slice(0, 1400), x }));
  // A harder, longer one (well above the usual load) and one too short to split into zones.
  me(6, 18, 'cardio', { rr: exerciseBeats(305).slice(0, 2200).map(x => Math.round(x * 0.9)) });
  me(6, 19, 'cardio', { rr: exerciseBeats(306).slice(0, 150) });
  me(7, 18, 'cardio', { tr: Array.from({ length: 360 }, (_, i) => 110 + Math.round(20 * Math.sin(i / 40))), x: { avg: 118, max: 141 } });
  // The stand-up test, with and without its mark; the breathing tools; recovery; free recordings.
  { const s = standBeats(310); me(5, 9, 'ortho', { ...recOf(311, s.beats), marks: [[s.stand, 'Stand up']] }); me(15, 9, 'ortho', { ...recOf(312, s.beats) }); }
  { const s = standBeats(313, 35); me(13, 9, 'ortho', { ...recOf(314, s.beats), marks: [[s.stand, 'Stand up']] }); }
  me(4, 21, 'rf', { ...rest(320, { fb: 0.1 }), x: { best: 6 } });
  me(3, 21, 'breathe', { ...rest(321, { fb: 0.1, rsa: 9 }), x: { rsa: 12.34, share: 41.6 } });
  me(2, 21, 'breathe', { ...rest(322), x: { rsa: 5.5 } });
  me(9, 19, 'hrr', { rr: exerciseBeats(323).slice(-200), x: { hrr: 10, hr0: 150 } });
  me(10, 19, 'hrr', { rr: exerciseBeats(324).slice(-200), x: { hrr: 31 } });
  me(11, 19, 'hrr', { rr: exerciseBeats(325).slice(-200), x: { hrr: 18, hr0: 145 } });
  me(1, 15, 'raw', { ...rest(330, { hr: 80 }), marks: [[20, 'Desk'], [140, 'Walk']], title: 'Afternoon' });
  me(1, 16, 'live', { live: true, ...rest(331) });
  me(1, 17, 'raw', { tr: [90, 91, 0, 92] });
  // Two other people: one with a year of birth and three mornings, one without, with a cardio session.
  const pa = (i, h, kind, x) => R.push(recAt(days(TODAY, i), h, 30, kind, { who: 'pasha1', ...x }));
  for (let i = 3; i >= 1; i--) pa(i, 7, 'morning', { pos: 'lying', ...rest(400 + i, { hr: 66, rsa: 2 }) });
  pa(2, 18, 'cardio', { rr: exerciseBeats(410).slice(0, 1400), x: { vt1: 132 } });
  R.push(recAt(days(TODAY, 2), 18, 45, 'cardio', { who: 'pravi22', tr: Array.from({ length: 200 }, (_, i) => 120 + (i % 9)), x: { avg: 124 } }));
  R.push(recAt(days(TODAY, 1), 7, 45, 'morning', { who: 'pgone99', pos: 'lying', ...rest(420) }));
  return R;
}
// The rest of the state: a profile, months of morning checks and watch resting heart rate, cardio sessions with the
// watch's average and minutes (the last three drifting), and resting pairs taken on purpose.
function strapState({ hrvToday = false, sparse = false, drift: off = 9, shift = 0, noise = 6, hrStep = 6, few = false, wOff = 2, avgBase = 128, vtStep = 1 } = {}) {
  const R = rng(500), S = { profile: P0, people: [{ id: 'pasha1', n: 'Asha', by: 1980, sex: 'f' }, { id: 'pravi22', n: 'Ravi' }],
    hrv: {}, rhr: {}, cardio: {}, pairs: {}, calr: {}, wmin: {} };
  if (sparse) return { ...S, hrv: morning(10, 3, (i, r) => (i % 3 ? null : 44 + r * 4)) };
  S.hrv = morning(70, 501, (i, r) => (r < 0.15 || i === 0 || (few && i > 3 && i % 6) ? null : (i < 6 ? 36 : 45) + (r - 0.5) * 10));
  // Older than every window: a morning with its resting heart rate 200 days back, a session and a resting check over a year back.
  S.hrv[days(TODAY, 200)] = { rmssd: 50, hr: 57 };
  for (let i = 200; i <= 214; i++) S.rhr[days(TODAY, i)] = 57;
  if (hrvToday) S.hrv[TODAY] = { rmssd: 31.2, hr: 66, t: atK(TODAY, 7, 30) };
  for (let i = 1; i <= 90; i++) if (R() < 0.8) S.rhr[days(TODAY, i)] = 58 + Math.round(R() * 5);
  for (let j = 0; j < 14; j++) {
    const i = 330 + shift - j * 24, k = days(TODAY, i), t = atK(k, 18), avg = avgBase + Math.round(R() * 20), drift = j >= 11 ? off : 0;
    const tr = Array.from({ length: 360 }, (_, n) => (n % 37 === 5 ? 0 : avg - 12 + Math.round(24 * n / 360) + Math.round((R() - 0.5) * 6)));
    S.cardio[k] = [{ t, kind: 'run', dur: 1800, avg, max: avg + 25, z: [0, 300, 1200, 300], tr, ...(j % 3 ? { vt1: 136 + j * vtStep } : {}), ...(j % 2 ? { hrr: 14 + (j % 5) * 3, hr0: 150 + (j % 4) * hrStep } : {}) }];
    S.pairs[t] = { a: avg + 2 + drift + Math.round((R() - 0.5) * 4), n: 30 };
    if (j >= 8) S.wmin[t] = Array.from({ length: 30 }, (_, n) => (n === 7 ? null : avg - 11 + Math.round(24 * n / 30) + wOff + drift + Math.round((R() - 0.5) * noise)));
  }
  S.cardio[days(TODAY, 3)] = [{ m: 1, kind: 'walk', dur: 1800, eff: 'mod' }];
  S.cardio[days(TODAY, 400)] = [{ t: atK(days(TODAY, 400), 18), kind: 'run', dur: 1800, avg: 140, vt1: 120, hrr: 40, hr0: 155 }];
  S.calr[atK(days(TODAY, 400), 8)] = { s: 60, d: 180, w: 75 };
  for (let i = 1; i <= 6; i++) { const t = atK(days(TODAY, i * 9), 8), s = 58 + Math.round(R() * 6); S.calr[t] = i % 2 ? { s, d: 180, h: { a: s + 1.4, n: 3 } } : i === 4 ? { s, d: 180 } : { s, d: 180, w: s + 2 }; }
  return S;
}
// Recordings as an import might bring them: every way each field can be wrong.
const RBAD = [
  { id: 'r1763600000000', t0: 1763600000000, kind: 'nope', who: 'bad id', rr: [900, 100, 'x', 2700, 950.4, null], pk: [[0, 50, 70, 1], [5, 1, 1], [1, -6000, 70, 1], 'x', [1, 120, 300, 7]], tr: [0, 0] },
  { id: 'r1763600000001ab', t0: '1763600000001', ru: [1000, 0, 70000, 1024.6], marks: [[30, ' Stand '], [10, 'a'], [9e4, 'late'], [5, '  '], [6, 7]], pos: 'upside', note: '  hi  ', title: 'x'.repeat(70), dev: '', inc: 1, live: true, rcv: true,
    edits: { trim: [10, 5], ex: [[1, 2], [5, 4], 'x'], beat: { 3: 'keep', a: 'drop', 1234567: 'drop', 4: 'maybe' } }, ref: { s: 'hrv', k: '2026-11-19', t: 'no' }, at: 1763600009999 },
  { id: 'r1763600000002', t0: 1763600000002, kind: 'cardio', tr: Array.from({ length: 10 }, (_, i) => (i % 2 ? 300 : 140.6)), x: { a: [1, 'b', { c: { d: { e: 1 } } }], __proto__x: 1, toolongkeyname_more_than24: 2, n: Infinity, s: 'y'.repeat(300) }, ref: { s: 'lab', k: '2026-11-1' } },
  { id: 'r1763600000003', t0: 1763600000003, rr: [] },
  { id: 'x1763600000004', t0: 1763600000004, rr: [900] },
  { id: 'r1763600000005', t0: 5, rr: [900] },
  { id: 'r1763600000006', t0: 1763600000006, who: 'pabcd', rr: [800, 810], edits: { trim: [0, 5], beat: {} }, ref: { s: 'cardio', k: '2026-11-18', t: 1763600000000 }, x: [1, 2] },
  null, 'r', [1],
];
function expectedStrap(opts) {
  const c = engine(TODAY);
  // The calibration scenes need no recordings. Only your mornings where the newest reading is a day's check, not a recording: the rest add nothing there.
  const recs = opts.sparse || opts.drift != null ? [] : strapRecs().filter(r => !opts.hrvToday || (r.who === 'me' && r.kind === 'morning'));
  c.raw = JSON.parse(JSON.stringify(strapState(opts))); c.recs = JSON.parse(JSON.stringify(recs)); c.bad = JSON.parse(JSON.stringify(RBAD));
  vm.runInContext('var S = sanitize(raw); for (const v of recs) { const r = cleanRec(v); RSTORE.map.set(r.id, r); }', c);
  const get = code => deep12(JSON.parse(JSON.stringify(vm.runInContext(code, c) ?? null)));
  const lat = who => `(L => L && { r: L.r ? L.r.id : null, day: L.day ?? null, title: L.title, when: L.when, rmssd: L.A.rmssd, ln: L.A.ln, hr: L.A.hr,
    ref: L.ref, hrRef: L.hrRef, prev: L.prev && { rmssd: L.prev.rmssd, hr: L.prev.hr }, n: L.n, word: latestWord(L) })(latestData(${JSON.stringify(who)}))`;
  return {
    // The recordings as kept (cleanRec's own rules are checked on the ones an import might bring).
    today: TODAY, now: get('Date.now()'), state: get('S'), recs: get('recAll()'), bad: c.bad,
    expect: {
      clean: get('bad.map(cleanRec)'),
      people: get(`['me', 'pasha1', 'pravi22', 'pgone99'].map(w => [w, personName(w), personName(w, 'Me'), personAge(w), hrMaxOf(w)])`),
      lists: get(`[recList(), recList({ who: 'me' }), recList({ kind: 'morning' }), recList({ who: 'pasha1', kind: 'cardio' })].map(l => l.map(r => r.id))`),
      each: get(`recList().map(r => { const R = recRead(r); return { id: r.id, peers: recPeers(r).map(p => p.id), peers20: recPeers(r, 20).map(p => p.id), edited: recEdited(r), title: recTitle(r),
        dur: R.dur, q: R.A ? R.A.q : null, take: recTakeaway(r, R) }; })`),
      latest: get(`['me', 'pasha1', 'pravi22'].map(w => ${lat('W').replace('"W"', 'w')})`),
      hrv: get('(({ d60, ...H }) => H)(hrvTrend())'),
      cardio: get('cardioTrend()'),
      pairs: get('calPairs()'),
      cal: get('(({ C, P, ...K }) => K)(calState())'),
      bands: get('calBands()'),
      nudge: get('calNudgeText()'),
      minutes: get('[strapMinutes([]), strapMinutes(Array(11).fill(100)), strapMinutes([...Array(12).fill(100), ...Array(3).fill(0), ...Array(9).fill(120), 1, 2])]'),
    },
  };
}
// Calibration checked 18 days ago with a watch reading a little high and few mornings, and one gone stale with a rougher
// watch, harder sessions and recoveries from nearer heart rates.
const TSCENES = { full: {}, hrvtoday: { hrvToday: true }, sparse: { sparse: true }, calok: { drift: 4, wOff: 3, noise: 2, few: true }, caldue: { drift: 0, shift: 30, noise: 14, hrStep: 2, avgBase: 148, vtStep: 0.5 } };
// ---------- the day as one story (timeline.js) ----------
// A month of days with every kind of event: nights (with and without their end, one with its stages), morning checks,
// timed and untimed meals, lifting with and without its times, watch workouts, strap sessions with their traces, Lab
// sessions, tags and weigh-ins, the watch's heart rate and steps; a day with nothing, and one with only the watch's curves.
function tlState(today, seed) {
  const R = rng(seed), S = { profile: P0, sleepx: {}, hrv: {}, food: {}, lifts: {}, ex: {}, cardio: {}, lab: {}, tags: {}, weights: {}, hrd: {}, sth: {} };
  const food = (n, m, k, p, q, t) => Object.assign({ id: 'x' + n.length, n, u: '1 bowl', k, p, fb: 4, cat: 'dal', q, m }, t ? { t } : {});
  for (let i = 0; i <= 40; i++) {
    const k = days(today, i), at = (h, m = 0) => atK(k, h, m);
    if (i === 17) continue;
    if (i !== 16 && i !== 18) {
      const on = -60 + Math.round((R() - 0.5) * 90), len = 420 + Math.round(R() * 90);
      const sx = { on, d: 80, l: 250, r: 90, w: 20 };
      if (i % 5 === 1) sx.bed = len; else if (i % 7 !== 2) sx.off = on + len;
      if (i === 1) sx.seg = [[0, 30, 2], [30, 90, 3], [120, 200, 2], [320, 60, 4], [380, 20, 1]];
      S.sleepx[k] = sx;
      const F = [];
      F.push(food('Poha', 'breakfast', 280, 8 + (i % 3) * 6, 1, i === 2 ? null : at(7, 40 + (i % 4) * 10)));
      F.push(food('Dal rice', 'lunch', 450, 18, 1, at(13, 5)), food('Curd', 'lunch', 90, 6, 1.5, at(13, 20)));
      if (i % 3 === 0) F.push(food('Paneer roti', 'dinner', 520, 24, 1, at(19, 30 + i % 3)));
      else F.push(food('Khichdi', 'dinner', 400, 14, 1));
      if (i % 4 === 2) F.push(food('Chai', 'snack', 90, 3, 1));
      if (i === 2) F.splice(1, 2, food('Dal rice', 'lunch', 450, 18, 1));
      if (i === 0) F.splice(3);
      S.food[k] = F;
    }
    if (i % 2 === 0 && i !== 18) S.hrv[k] = { rmssd: 40 + Math.round(R() * 100) / 10, hr: 58 + Math.round(R() * 5), t: at(6, 50 + i % 7) };
    if (i % 4 === 1) S.lifts[k] = Object.assign({ prog: 'hfb', day: 'A', ex: { 'leg-press': [[100, 10], [100, 9]], 'db-bench': [[20, 10]] } },
      i === 9 ? {} : { t0: at(18) }, i === 5 || i === 9 ? {} : { t1: at(19, 5) });
    if (i % 6 === 3) S.ex[k] = [Object.assign({ s: at(17), e: at(17, 45), k: 'Running', src: 'zepp', h: [] }, i === 9 ? {} : { kcal: 320 })];
    if (i % 5 === 2) S.cardio[k] = [{ t: at(7, 15), kind: 'run', dur: 1800, avg: 132, max: 158, z: [0, 300, 1200, 300],
      tr: Array.from({ length: 360 }, (_, n) => (n % 41 === 3 ? 0 : 120 + Math.round(24 * n / 360) + Math.round((R() - 0.5) * 6))) }, { m: 1, kind: 'walk', dur: 1200, eff: 'mod' }];
    if (i === 3) S.lab[k] = [{ kind: 'live', t: at(10), dur: 600, rmssd: 40, hr: 62, ser: Array.from({ length: 120 }, (_, n) => [n * 5, n === 50 ? 0 : 62 + (n % 9), 40]) },
      { kind: 'ortho', t: at(11), dur: 300, hrSup: 60, hrStd: 78, rmSup: 45, rmStd: 30 }, { kind: 'spot', t: at(12), rmssd: 44, hr: 61 }];
    if (i % 4 === 0) S.tags[k] = ['alc']; else if (i === 6) S.tags[k] = ['none'];
    if (i % 3 === 1) S.weights[k] = 75 + Math.round(R() * 20) / 10;
    if (i <= 22 && i !== 16) {
      S.hrd[k] = Array.from({ length: 288 }, (_, b) => (i === 0 && b > 140) || b % 23 === 7 ? 0 : Math.round((b < 78 || b > 270 ? 52 : 70) + (R() - 0.5) * 12 + (b === 200 ? 60 : 0)));
      S.sth[k] = Array.from({ length: 24 }, (_, h) => (i === 0 && h > 11) || h < 7 || h > 22 ? 0 : i % 2 === 0 && h >= 13 && h <= 16 ? 80 + h : 300 + Math.round(R() * 900));
    }
  }
  return S;
}
// The edges, one day each (back from today): a protein meal of exactly 10 g and going to sleep exactly now (0); a gap
// of exactly four hours against exactly seven days that had one (1); two heart-rate points (2); a night with no length
// of its own (3); going to sleep the moment you woke (4); five and a half hours of events (5); events far outside the
// clock day (6); four foods half an hour apart beside a lift (7); 250 steps and two equal still runs (8).
function tlEdges(today) {
  const S = { profile: P0, sleepx: {}, hrv: {}, food: {}, lifts: {}, ex: {}, cardio: {}, lab: {}, tags: {}, weights: {}, hrd: {}, sth: {} };
  const food = (n, m, p, t) => Object.assign({ id: 'e' + n.length, n, u: '1 bowl', k: 100 + p, p, fb: 4, cat: 'dal', q: 1, m }, t ? { t } : {});
  const K = i => days(today, i), at = (i, h, m = 0) => atK(K(i), h, m);
  S.sleepx[days(today, -1)] = { on: -720, d: 80, l: 250, r: 90, w: 20 };
  S.sleepx[K(0)] = { on: -60, off: 390, d: 80, l: 250, r: 90, w: 20 };
  S.food[K(0)] = [food('Egg', 'breakfast', 20, at(0, 6, 40)), food('Dal', 'lunch', 10, at(0, 9))];
  S.sth[K(0)] = Array.from({ length: 24 }, (_, h) => (h === 5 ? 400 : h === 7 ? 120 : 0));
  S.sleepx[K(1)] = { on: -360, off: 360, d: 80, l: 250, r: 90, w: 20 };
  S.food[K(1)] = [food('Paneer', 'lunch', 20, at(1, 10)), food('Chana', 'lunch', 20, at(1, 14)), food('Tofu', 'lunch', 20, at(1, 18)), food('Milk', 'lunch', 20, at(1, 22))];
  S.food[K(2)] = [food('Rajma', 'dinner', 8, at(2, 19)), food('Fruit', 'snack', 2, at(2, 15))];
  S.hrd[K(2)] = Array.from({ length: 288 }, (_, b) => (b === 240 || b === 241 ? 66 : 0));
  S.sleepx[K(3)] = { on: -240, off: -240, bed: 480, d: 80, l: 250, r: 90, w: 20 };
  S.food[K(3)] = [food('Soup', 'dinner', 4, at(3, 19, 30)), food('Chikki', 'snack', 3, at(3, 16))];
  S.sleepx[K(4)] = { on: 600, off: 1200, d: 80, l: 250, r: 90, w: 20 };
  S.food[K(4)] = [food('Toast', 'dinner', 6, at(4, 29, 30)), food('Bhel', 'snack', 5, at(4, 17))];
  S.lab[K(5)] = [{ kind: 'live', t: atK(K(5), 0) - 6.5 * 36e5, dur: 600, rmssd: 40, hr: 62 }];
  S.hrv[K(6)] = { rmssd: 42, hr: 60, t: at(6, 9) };
  S.ex[K(6)] = [{ s: at(6, 9), e: at(6, 14, 30), k: 'Hike', src: 'zepp', h: [] }];
  S.food[K(7)] = [food('Rice', 'lunch', 8, at(7, 13)), food('Dal', 'lunch', 9, at(7, 13, 10)), food('Curd', 'lunch', 6, at(7, 13, 20)), food('Salad', 'lunch', 2, at(7, 13, 30)), food('Upma', 'breakfast', 7), food('Bhel', 'snack', 5)];
  S.lifts[K(7)] = { prog: 'hfb', day: 'B', ex: { 'leg-press': [[100, 10]] }, t0: at(7, 13), t1: at(7, 14) };
  S.sleepx[K(8)] = { on: -60, off: 360, d: 80, l: 250, r: 90, w: 20 };
  S.sth[K(8)] = Array.from({ length: 24 }, (_, h) => (h < 6 || h > 21 ? 0 : h === 8 ? 250 : h >= 9 && h <= 11 ? 240 : h >= 13 && h <= 15 ? 100 : 400));
  for (let i = 9; i <= 15; i++) {
    S.sleepx[K(i)] = { on: -60, off: 400, d: 80, l: 250, r: 90, w: 20 };
    S.food[K(i)] = [food('Oats', 'lunch', 15, at(i, 8 + i % 3)), food('Paneer', 'lunch', 25, at(i, 16))];
  }
  S.food[K(28)] = [food('Roti', 'dinner', 9, at(28, 18))];
  return S;
}
const TLSCENES = { month: { today: TODAY, seed: 600 }, edges: { today: TODAY, edges: true }, spring: { today: '2026-03-30', seed: 601, zone: 'Europe/London' }, autumn: { today: '2026-10-26', seed: 602, zone: 'Europe/London' } };
function expectedTimeline(name) {
  const o = TLSCENES[name];
  // A zone with clock changes is worked out by a second node with that zone, since the engine's clock is the process's.
  if (o.zone && process.env.TZ !== o.zone)
    return JSON.parse(require('child_process').execFileSync(process.execPath, [__filename, '--timeline', name], { env: { ...process.env, TZ: o.zone }, maxBuffer: 1 << 26 }).toString());
  const c = engine(o.today), back = n => days(o.today, n);
  c.raw = JSON.parse(JSON.stringify(o.edges ? tlEdges(o.today) : tlState(o.today, o.seed)));
  vm.runInContext('var S = sanitize(raw)', c);
  const get = code => deep12(JSON.parse(JSON.stringify(vm.runInContext(code, c) ?? null)));
  const ks = (o.edges ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] : [0, 1, 2, 3, 5, 9, 16, 17, 18, 25]).map(back).concat(o.zone ? [o.today === '2026-03-30' ? '2026-03-29' : '2026-10-25'] : []);
  return {
    today: o.today, zone: o.zone || 'UTC', now: get('Date.now()'), state: get('S'),
    expect: {
      at: get(`${JSON.stringify(ks.slice(0, 4).concat(ks.slice(-1)))}.map(k => [-90, 0, 59.6, 62.5, 1439, 1500, 2000].map(m => tlAt(k, m)))`),
      bounds: get(`${JSON.stringify(ks)}.map(tlBounds)`),
      mealAt: get(`MEALS.map(([m]) => tlMealAt(m, ${JSON.stringify(o.today)}))`),
      days: get(`${JSON.stringify(ks)}.map(k => { const D = tlDay(k), L = tlDay(k, S, true); if (!D) return null;
        const xs = [D.a, D.a + 1, D.wake, D.a + 3 * 36e5 + 1234, D.a + 7.5 * 36e5, D.b - 36e5, D.b].filter(x => x != null);
        const { raw, ...rest } = D;
        return { D: rest, rawN: raw.t.length, raw: k === ${JSON.stringify(back(3))} ? raw : null, lite: (({ raw, ...x }) => x)(L),
          reads: xs.map(x => tlRead(D, x)), snaps: xs.map(x => tlSnap(D, x, 20 * 60000)), gap: tlProteinGap(D), still: tlStill(D),
          at: D.ev.slice(0, 4).map(e => tlRead(D, e.t)), near: raw.t.slice(0, 3).flatMap(t => [t - 6e5, t + 6e5, t + 6e5 + 1].map(x => tlHrAt(D, x))) }; })`),
      down: get(`[[1e5, 300], [500, 300], [600, 300], [601, 300], [700, 5], [9, 2]].map(([N, n]) => { const t = [], v = []; for (let i = 0; i < N; i++) { t.push(i * 1000 + (i % 3 === 0 ? 0 : 500)); v.push(i === 54321 ? 222 : i === 7 ? 1 : 60 + (i % 13) + (i % 7 === 0 ? 5 : 0)); } const D = tlDown(t, v, n); return [D.t.length, D.t.slice(0, 40), D.v.slice(0, 40), D.t.slice(-20), D.v.slice(-20), D.v.reduce((a, b) => a + b, 0), D.t.reduce((a, b) => a + b, 0)]; })`),
      find: get('[[1, 2, 2, 3], [], [5]].flatMap(a => [0, 1, 2, 3, 4, 5, 6].map(x => tlFind(a, x)))'),
      words: get(`[tlDur(0), tlDur(59 * 6e4), tlDur(4 * 36e5 + 5 * 6e4), tlDur(10 * 36e5), [0, 7, 14, 20, 21].map(tlSure)]`),
    },
  };
}
function all() {
  const models = Object.fromEntries(Object.entries(MSCENES).map(([n, f]) => [`model-${n}`, expectedModel(...[].concat(f()))]));
  return {
    ...models,
    ...Object.fromEntries(Object.entries(SSCENES).map(([n, f]) => [`handover-${n}`, expectedHandover(JSON.stringify(f()))])),
    ...Object.fromEntries(Object.entries(models).map(([n, m]) => [`handover-${n}`, expectedHandover(JSON.stringify(m.state))])),
    ...Object.fromEntries(Object.entries(SCENES).map(([n, f]) => [`weight-${n}`, expected(f())])),
    ...Object.fromEntries(Object.entries(ESCENES).map(([n, f]) => [`energy-${n}`, expectedEnergy(f())])),
    ...Object.fromEntries(Object.entries(HSCENES).map(([n, f]) => [`hrv-${n}`, expectedHrv(f())])),
    ...Object.fromEntries(Object.entries(SSCENES).map(([n, f]) => [`store-${n}`, expectedStore(f())])),
    ...Object.fromEntries(Object.entries(BSCENES).map(([n, f]) => [`beats-${n}`, expectedBeats(f())])),
    'versus-cases': expectedVersus(),
    ...Object.fromEntries(Object.entries(RSCENES).map(([n, f]) => [`rec-${n}`, expectedRec(f())])),
    'reccases-all': expectedRecCases(),
    ...Object.fromEntries(Object.entries(TSCENES).map(([n, o]) => [`strap-${n}`, expectedStrap(o)])),
    'words-cases': (() => { const c = engine(TODAY); return { expect: deep12(JSON.parse(JSON.stringify(vm.runInContext(`({
      checks: [[5, 0, 0, 0], [5, 0, 0, 2], [3, 1, 0, 0], [3, 0, 2, 1], [0, 1, 1, 0], [4, 2, 1, 3]].map(([ok, bad, look, na]) => [checksLine({ ok, bad, look, na }), checksLine({ ok, bad, look, na }, true)]),
      bmi: [17, 18.49, 18.5, 22.99, 23, 24.99, 25, 31.26].map(b => [bmiLabel(b), bmiNote(b)]),
      upper: ['', 'a', 'your usual', 'Ready'].map(upper1),
    })`, c)))) }; })(),
    ...Object.fromEntries(Object.keys(TLSCENES).map(n => [`timeline-${n}`, expectedTimeline(n)])),
    ref: ref(),
    text: text(),
    foodlib: foodLib(),
    'foods-db': foodsDb(),
  };
}
// ---------- the food database (model.js FOODIDX, foods.js) ----------
// The built-in library as the app holds it in memory: the native app reads this file instead of data.js.
function foodLib() {
  return JSON.parse(JSON.stringify(vm.runInContext('[...FOODIDX.values()]', engine(TODAY))));
}
// Foods by id from the packed foods, the whole foods, the Indian recipes and the Kirana shelf, read from the same
// files the app ships: every shelf pack, a spread of products (the first, every 97th, and each kind of odd panel),
// and a spread of whole foods and recipes. The native app parses the same files and must give the same foods.
function foodsDb() {
  const c = engine(TODAY);
  for (const [f, v] of [['products.js', 'OFFDB'], ['whole.js', 'ONDB'], ['indb.js', 'INDBD']])
    vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8').replace(`self.${v}`, `var ${v}`), c);
  vm.runInContext('var S = sanitize({});', c);
  return JSON.parse(JSON.stringify(vm.runInContext(`(() => {
    const idx = t => { const map = new Map(); for (const l of t.split('\\n')) { const i = l.indexOf('|'); if (i > 0) map.set(l.slice(0, i), l); } return map; };
    OFF = { map: idx(OFFDB), rows: [] }; WHOLE = { map: idx(ONDB), rows: [], indb: { map: idx(INDBD), rows: [] } };
    const codes = [...OFF.map.keys()], ids = new Set();
    for (const [, items] of KIRANA) for (const [code] of items) ids.add('b' + code);
    codes.forEach((code, i) => { if (i < 40 || i % 97 === 0) ids.add('b' + code); });
    const odd = {}; for (const code of codes) { const o = offFood('b' + code).odd; if (o && !odd[o]) { odd[o] = 1; ids.add('b' + code); } }
    [...WHOLE.map.keys()].forEach((id, i) => { if (i < 30 || i % 23 === 0) ids.add('n' + id); });
    [...WHOLE.indb.map.keys()].forEach((id, i) => { if (i < 20 || i % 11 === 0) ids.add('i' + id); });
    for (const id of ['egg', 'b0000', 'bnotacode', 'nshort', 'iXYZ001', 'b8901262010023']) ids.add(id);
    return [...ids].map(id => [id, food(id) ?? null]);
  })()`, c)));
}
// ---------- storage: what sanitize() keeps of a state, from a clean one to one built to break it ----------
const SSCENES = {
  seed: () => seedV3(new Date(TODAY + 'T12:00')),
  empty: () => ({}),
  notobject: () => [1, 2, 3],
  // Everything typed wrong, out of range, too long or not a known id: the walls the store keeps.
  hostile: () => ({
    profile: { sex: 'x', dob: ['2026-01-01'], h: '183', w0: true, waist0: 999, days: '4', equip: 'pool', shoulder: 'yes' },
    settings: { pace: 'faster', rest: '90', dbStep: 2.5, haptics: 'loud', stepSrc: '  Zepp  ', stepFixed: '7449', theme: ['dark'] },
    weights: { [days(TODAY, 3)]: '91.2', [days(TODAY, 2)]: 0, [days(TODAY, 1)]: -4, [TODAY]: 'abc', 'not-a-day': 90, '2026-02-31': 90.5 },
    waist: { [TODAY]: 1e9 }, steps: { [TODAY]: '0x10', [days(TODAY, 1)]: ' 12000 ', [days(TODAY, 2)]: '' },
    sleep: { [TODAY]: 30 }, rhr: { [TODAY]: 20, [days(TODAY, 1)]: 120 },
    food: {
      [TODAY]: [
        { id: 'egg', n: '  Egg  ', k: 78, p: 6, q: 2, m: 'breakfast', c: 1, src: 'usda', bc: '12345678', t: 1.7e12 },
        { id: 'x', n: 'Half pair', k: 100, c: 20, q: 1, m: 'tea' }, { id: '__proto__', n: 'Bad', k: 1, q: 1 }, { id: 'big', n: 'Feast', k: 4000, q: 2 },
        { id: 'many', n: 'Many', k: 10, q: 30 }, { id: 'noq', n: 'No amount', k: 10 }, 'string', null,
      ],
      [days(TODAY, 1)]: [{ id: 'huge', n: 'All held', k: 5000, q: 5 }],
    },
    lifts: { [TODAY]: { prog: 'toString', day: 'constructor', ex: { toString: [[50, 5]], 'Leg press': [[100, 8], 'x', [null, null]], 'og:3785': [[20, 10]], 'og:999999': [[1, 1]], '': [[1, 1]], 'x:\nodd': [[1, 1]] }, sx: { toString: 'x' }, t0: 1.7e12, t1: 1.6e12, src: 'og', ow: ['a', 5, ''] } },
    cardio: { [TODAY]: [{ dur: 600, m: 1, eff: 'vig', kind: 'run' }, { dur: 1200, z: ['60', 300], avg: 140, max: 170, tr: [0, 0], a1: [[0, 0.75123, 140.4], [1, 9, 1]], vt1: 150.6, hr0: 160, hrr: 30.4 }, { dur: 0 }] },
    hrv: { [TODAY]: { rmssd: '45', hr: 55, q: 99, pos: 'upside', rr: Array(25).fill(900), pnn: 200 }, [days(TODAY, 1)]: { rmssd: 250, hr: 60 }, [days(TODAY, 2)]: { rmssd: 4, hr: 60 } },
    lab: { [TODAY]: [{ kind: 'live', t: 1.7e12, rmssd: 40, hr: 60, dur: 300, ser: [[1.4, 60.6, 40.04], [2, 300]], seg: [['rest', 0, 60, 60, 40, 6, 99, 0.9], ['toString', 0, 60], [['rest'], 0, 60]] }, { kind: 'rf', t: 1.7e12, best: 6, seg: [[5, 1, 2], [6, 2, 3]] }, { kind: 'nope', t: 1.7e12 }] },
    sleepx: { [TODAY]: { d: 60, l: 200, r: 90, w: 'x', on: -30, seg: [[0, 30, 2], [30, 20, '3'], [50, 0, 4]] } },
    wx: { [TODAY]: { sa: 5000, o2: 50, rp: 1 }, [days(TODAY, 1)]: { nothing: 1 } },
    scr: { [TODAY]: { b: Array(32).fill(16), a: { '  YouTube ': 45.6, '': 3, x: 999 } } },
    ex: { [TODAY]: [{ s: 1.7e12, e: 1.7e12 + 36e5, h: [[120, 60], [10, 5], 'x'], kcal: 300, og: true, ti: '  Push  ' }, { s: 1.7e12, e: 1.7e12 }] },
    tags: { [TODAY]: ['none', 'alc'], [days(TODAY, 1)]: ['none'], [days(TODAY, 2)]: 'alc' },
    exps: { [TODAY]: { c: 'toString', o: 'x', n: 14 } },
    swaps: { [TODAY]: { 'leg-press': 'toString', toString: 'leg-press' } },
    cleared: { 'leg-press': ['2026-01-01'], toString: TODAY },
    gone: { steps: { [TODAY]: 1, [days(TODAY, 1)]: 2 }, ex: { '1700000000000': 1, '17': 1 } },
    pairs: { '1700000000000': { a: '80', n: 3 }, 'abc': { a: 80, n: 3 } },
    calr: { '1700000000000': { s: 61.25, q: 'x', w: 60.6, hn: 1.6 }, '1700000000001': { s: 61, h: { a: 60.04, n: 12.4 } } },
    wmin: { '1700000000000': [70, 'x', null, 300], '1700000000001': [] },
    stb: { [TODAY]: { '  Zepp ': 1200.6, '': 5, a: 'x', J914c36286ee2385a9bb5a886842ae086: 40, J9bf760590c593689bdcd944a4d4b8645: 900, Android: 300 } },
    freq: { breakfast: { egg: 3, toString: 1, ['__proto__']: 2, zero: 0 }, nope: { a: 1 } },
    manual: { weights: { [TODAY]: true, [days(TODAY, 1)]: 2 } },
    skip: { [TODAY]: ['lunch', 'lunch', 'snack', 3] }, full: { [TODAY]: 'yes', [days(TODAY, 1)]: false },
    people: [{ id: ['pabcd'], n: 'List id' }, { id: 'pabcd1', n: '  Asha ', sex: 'f', by: 1990.4, note: '' }, { id: 'p1', n: 'Short id' }],
    plates: [{ n: ' Plate ', items: [{ id: 'egg', n: 'Egg', k: 78, q: 2 }] }, { n: 'Empty', items: [] }],
    custom: [{ id: 'mine', n: 'Mine', k: 100, cat: 'a-very-long-category-name', q: 9 }],
    meta: { exported: [TODAY], watch: TODAY, sync: '1700000000000', tgt: { k: 2000, at: TODAY, p: 10, d: 2600 }, h9: { id: 'AA:BB', name: 'Polar', t: 1 }, seq: -1, ver: 'v'.repeat(20), acts: { a: 1.7e12, b: 1.8e12, 'bad key!': 1.7e12 }, hcw: { [TODAY]: 90.4, x: 90 }, pr: { r: 1.2, at: TODAY, from: 9 }, back: { to: TODAY, empty: 120 } },
    held: { weights: { [days(TODAY, 9)]: 400 }, food: { [days(TODAY, 9)]: [{ id: 'h', n: 'Held', k: 9000, q: 1 }] } },
    ok: { rhr: { [days(TODAY, 1)]: 120 }, food: { [days(TODAY, 1)]: 3 } },
  }),
};
function expectedStore(raw) {
  const c = engine(TODAY);
  c.raw = JSON.parse(JSON.stringify(raw));
  return { raw: c.raw, expect: JSON.parse(JSON.stringify(vm.runInContext('sanitize(raw)', c))) };
}

// The engine's reference tables, for the Kotlin engine to read (engine/Ref.kt): the same lists the web engine checks
// stored data against, written from the web engine itself so the two can never hold different ones.
const REF = path.join(root, 'android/app/src/main/resources/engine/ref.json');
function ref() {
  const c = engine(TODAY);
  return JSON.parse(JSON.stringify(vm.runInContext(`({
    version: VERSION, me: ME, meals: MEALS.map(m => m[0]), mainMeals: MAIN_MEALS, pace: Object.keys(PACE),
    programs: Object.fromEntries(Object.entries(PROGRAMS).map(([k, p]) => [k, Object.keys(p.days)])),
    exercises: Object.keys(EXD), oldNames: OLDNAMES, sx: Object.keys(SX), kinds: KINDS.map(k => k[0]),
    kindNames: KINDS.map(k => k[1]), paceRate: Object.fromEntries(Object.entries(PACE).map(([k, p]) => [k, p[1]])),
    programPer: Object.fromEntries(Object.entries(PROGRAMS).map(([k, p]) => [k, p.per])),
    dayTags: DAYTAGS.map(t => t[0]), liveTags: Object.keys(LIVETAGS), expChanges: Object.keys(EXP_CHANGES), expOut: Object.keys(EXP_OUT),
    held: HELD, limits: LIMITS, manual: MANUAL, foodSrc: FOOD_SRC,
    settings: Object.fromEntries(Object.entries(SETTINGS).map(([k, [a, d]]) => [k, { allowed: a, def: d }])),
    kirana: KIRANA.flatMap(([, items]) => items),
    closers: CLOSERS, mealOrder: MEAL_ORDER, pclose: PCLOSE, appNames: APP_NAMES, watchApps: WATCH_APPS, wornKinds: WORN_KINDS, ok: OK, range: RANGE, usualWord: USUAL_WORD, verdictWord: VERDICT_WORD, verdictDo: VERDICT_DO, strapDays: STRAP_DAYS,
    mealNames: Object.fromEntries(MEALS), noClean: NO_CLEAN,
    checkWord: CHECK_WORD, tooFew: TOO_FEW, dayTagWords: DAYTAGS, dayTagAsk: DAYTAG_ASK, bmiCuts: BMI_CUTS,
    progDays: Object.fromEntries(Object.entries(PROGRAMS).map(([k, p]) => [k, p.days])),
    exd: Object.fromEntries(Object.entries(EXD).map(([k, e]) => [k, { n: e.n, eq: e.eq, demand: e.demand, sh: e.sh, hits: e.hits }])),
    home: HOME, shoulderSub: SHOULDER_SUB, mealIcon: MEAL_IC, usual: USUAL, gap: GAP,
    evidLv: Object.fromEntries(Object.entries(EVID).map(([k, e]) => [k, e.lv || 0])), paceNames: Object.fromEntries(Object.entries(PACE).map(([k, p]) => [k, p[0]])),
    progShort: Object.fromEntries(Object.entries(PROGRAMS).map(([k, p]) => [k, p.short])),
    openGym: OG_LIST.split('\\n').map(l => l.split('|')[0]).filter(i => /^\\d+$/.test(i) && ogx(i)),
  })`, c)));
}
// The app's longer words (evidence sheets, food lists, programmes, gestures) for the native screens (engine/Text.kt),
// written from the web engine's own tables. An evidence text with your own figures in it is written out in
// engine/Evidence.kt instead, and each scene's `evid` checks it word for word.
const TEXT = path.join(root, 'android/app/src/main/resources/engine/text.json');
const cut = (f, re) => fs.readFileSync(path.join(root, f), 'utf8').match(re)[0];
piece('view-training.js', /^function thresholds\(\)[\s\S]*?\n}\n/m);
const EVID_LIVE = `Object.keys(EVID).filter(k => /\\bS\\.|\\w+\\(\\)|factOf/.test(String(EVID[k].b).replace(/^\\(\\)/, '')))`;
function text() {
  const c = engine(TODAY);
  vm.runInContext(`${cut('flow.js', /^const GESTURES = \[[\s\S]*?\n\];\n/m).replace('NATIVE ?', 'true ?')} ${cut('view-food.js', /^const SRC_TAG = .*$/m)}
    ${cut('flow.js', /^const MEAL_HOURS = .*$/m)}`, c);
  return JSON.parse(JSON.stringify(vm.runInContext(`(() => {
    const live = ${EVID_LIVE};
    return { evid: Object.fromEntries(Object.entries(EVID).map(([k, e]) => [k, { t: plainText(e.t), g: plainText(e.g), lv: e.lv || 0, body: live.includes(k) ? null : e.b(), refs: (e.s || []).map(plainText) }])),
      level: LEVEL, cats: CATS, thali: THALI, alias: FOOD_ALIAS, kirana: KIRANA, src: SRC_TAG, gestures: GESTURES, mealHours: MEAL_HOURS, streams: STREAMS,
      pace: PACE, programs: Object.fromEntries(Object.entries(PROGRAMS).map(([k, p]) => [k, { n: p.n, short: p.short, blurb: p.blurb }])),
      ex: Object.fromEntries(Object.entries(EXD).map(([k, e]) => [k, { bw: !!e.bw, hold: e.unit === 's' }])), mus: MUS, groups: GROUPS, sx: Object.fromEntries(Object.entries(SX).map(([k, v]) => [k, v[0]])), prehab: PREHAB,
      og: OG_LIST.trim(), ogMus: OG_MUS, body: Object.fromEntries(Object.entries(BODY).map(([side, g]) => [side, g.map(x => [OUTLINE[x.muscle] || '', x.polys])])) };
  })()`, c)));
}
// ---------- the day's model (model.js): food totals, wear, sessions, heart zones, the targets ----------
const at = (k, h, m = 0) => +new Date(`${k}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
const MSCENES = {
  // The test seed: 44 days of everything, lifting by openGym's rules (so the programme's days are the training days).
  seed: () => seedV3(new Date(TODAY + 'T12:00')),
  // The seed with the last ten days as a watch and strap leave them: 5-minute heart rate, traces, times.
  days: () => { const S = seedV3(new Date(TODAY + 'T12:00')); seedDays(S, new Date(TODAY + 'T12:00')); return S; },
  // A watch wearer who logs no breakfast, sets a fixed step target, follows the formula, and wears a strap now and then.
  watch: () => {
    const R = rng(41), S = {
      profile: { sex: 'f', dob: '1993-07-14', h: 168, w0: 72, waist0: 84, days: 4 },
      settings: { followBurn: 'off', protein: 'high', stepMode: 'fixed', stepFixed: 9000, pace: 'faster' },
      weights: {}, steps: {}, stb: {}, manual: { steps: {} }, wx: {}, ex: {}, food: {}, full: {}, skip: {}, cardio: {}, pairs: {}, hrv: {}, rhr: {}, hrd: {}, sleep: {}, sleepx: {},
      meta: { fresh: { k: { sleep: { src: 'Zepp' }, heart: { src: 'Zepp' } } } },
    };
    const F = (id, n, u, k, p, m, q = 1, x = {}) => ({ id, n, u, k, p, fb: 3, cat: 'x', q, m, ...x });
    for (let n = 34; n >= 0; n--) {
      const k = days(TODAY, n);
      if (R() < 0.8) S.weights[k] = Math.round((72 - (34 - n) * 0.06 + (R() - 0.5)) * 10) / 10;
      if (n <= 30) {
        S.steps[k] = Math.round(4000 + R() * 8000);
        if (n % 4 === 0) S.stb[k] = { Zepp: S.steps[k], 'Google Fit': Math.round(S.steps[k] * 1.1) };
        if (n % 5 === 0) S.wx[k] = { wm: n % 10 === 0 ? 420 : 900 };
        S.rhr[k] = 60 + Math.round(R() * 6);
        S.sleep[k] = Math.round((6.5 + R()) * 10) / 10;
      }
      if (n >= 1 && n <= 28 && n % 7) {
        const L = [F('dal', 'Dal', '1 katori', 160, 9, 'lunch'), F('rice', 'Rice', '100 g', 130, 3, 'lunch', 1.5, { g: 100, c: 28, ft: 0.3 }), F('milk', 'Milk', '1 glass (250 ml)', 150, 8, 'snack', 1, { g: 250 })];
        if (n % 3) L.push(F('paneer', 'Paneer', '1 katori', 320, 20, 'dinner', n % 2 ? 1 : 0.75, { c: 6, ft: 25 }), F('roti', 'Roti', '1 medium', 100, 3, 'dinner', 2));
        if (n % 9 === 0) L.push(F('poha', 'Pohe', '1 plate', 270, 6, 'breakfast'));
        if (n % 6 === 0) L.push(F('whey', 'Whey', '30 g', 120, 24, 'snack', 1, { g: 30 }));
        S.food[k] = L;
        if (n % 3 === 0) S.skip[k] = ['dinner'];
      }
    }
    S.food[TODAY] = [F('chai', 'Chai', '1 cup', 90, 3, 'breakfast'), F('egg', 'Egg', '1 egg', 78, 6, 'breakfast', 2.25)];
    S.full[days(TODAY, 2)] = false; S.full[days(TODAY, 5)] = true;
    // Typed steps stand; a count far under the walk the watch recorded is left out.
    S.manual.steps[days(TODAY, 3)] = 1; S.steps[days(TODAY, 3)] = 15000;
    S.steps[days(TODAY, 8)] = 900; S.wx[days(TODAY, 8)] = { bm: 40 };
    // Worn 9½ hours from a history file: under the 10 that make a day. A walk alone shows a count too low.
    S.wx[days(TODAY, 11)] = { wm: 570 };
    // Watch workouts: runs and walks with heart rate, one sent by two apps, a lift, yoga, a walk with none.
    const W = (k, h0, mins, kind, src, h, x = {}) => ({ s: at(k, h0), e: at(k, h0) + mins * 6e4, k: kind, src, h, kcal: 200, ...x });
    for (const n of [1, 3, 6, 9, 12, 16, 20, 24, 27]) {
      const k = days(TODAY, n), a = 112 + n * 2;
      S.ex[k] = [W(k, 7, 40, n % 2 ? 'Run' : 'Walk', 'Zepp', [[a, 600], [a + 15, 1200], [a + 30, 600]])];
      // The strap on the same session, and the two averages paired: the watch is put on the strap's scale.
      S.cardio[k] = [{ t: at(k, 7), kind: n % 2 ? 'run' : 'walk', dur: 2400, avg: a + 18, max: a + 40, z: [0, 1200, 1000, 200], tr: Array.from({ length: n === 20 ? 96 : 290 }, (_, i) => a + 10 + (i % 12) + Math.floor(i / (20 + n)) + (n === 16 && i > 200 ? 30 : 0)) }];
      S.pairs[at(k, 7)] = { a: a + 14, n: 30 };
    }
    S.ex[days(TODAY, 2)] = [W(days(TODAY, 2), 18, 50, 'Strength training', 'Zepp', [[118, 1800], [132, 1200]]), W(days(TODAY, 2), 18, 45, 'Weight training', 'Gadgetbridge', [[120, 600]]), W(days(TODAY, 2), 21, 30, 'Yoga', 'Zepp', [])];
    S.ex[days(TODAY, 8)] = [W(days(TODAY, 8), 9, 60, 'Walk', 'Zepp', [])];
    S.ex[days(TODAY, 13)] = [W(days(TODAY, 13), 17, 45, 'Walk', 'Zepp', [])]; S.steps[days(TODAY, 13)] = 1000;
    S.cardio[days(TODAY, 4)] = [{ t: at(days(TODAY, 4), 6), dur: 1500, m: 1, eff: 'vig', kind: 'cycle' }];
    for (const n of [0, 2, 5, 7, 10, 13, 15, 18]) S.hrv[days(TODAY, n)] = { rmssd: 38 + n, hr: 58 + (n % 3), q: 90 };
    // Five-minute heart rate: one day worn all day, one with the watch off all afternoon, today so far, and the nights.
    const bins = (off0, off1) => Array.from({ length: 288 }, (_, i) => (i >= off0 && i < off1 ? 0 : 60 + (i % 20)));
    S.hrd[days(TODAY, 1)] = bins(0, 0); S.hrd[days(TODAY, 2)] = bins(150, 230); S.hrd[days(TODAY, 3)] = bins(10, 30); S.hrd[TODAY] = bins(100, 150);
    for (const n of [1, 2, 3]) S.sleepx[days(TODAY, n)] = { d: 60, l: 200, r: 80, w: 20, on: -40, off: 380, hr: 54 };
    S.sleepx[days(TODAY, 3)].on = 20;
    return S;
  },
  // A target held from last week on the same profile: one week's move is capped. A protein step due its Monday look.
  settle: () => [seedV3(new Date(TODAY + 'T12:00')), `S.meta.tgt = { k: 2300, p: 150, at: shift(todayKey(), -10), sig: targetSig(), d: 2600 };
    S.meta.pr = { r: 0, at: shift(todayKey(), -10), from: 0 };`],
  // Last week's target from another profile: the new one applies at once. The protein target whole, by choice.
  slack: () => [seedV3(new Date(TODAY + 'T12:00')), `S.meta.tgt = { k: 2900, p: 150, at: weekStart(), sig: targetSig(), d: 2600 };`],
  resig: () => [seedV3(new Date(TODAY + 'T12:00')), `S.meta.tgt = { k: 2300, p: 150, at: shift(todayKey(), -10), sig: 'old', d: 2600 };
    S.settings.proteinUp = 'off'; S.meta.pr = { r: 0, at: shift(todayKey(), -2), from: 0 };`],
  // The morning after a short night, with the meals and the protein in by one o'clock, after a fortnight of the same lunch.
  short: () => [seedV3(new Date(TODAY + 'T12:00')), `S.sleep[todayKey()] = 5.2; S.weights[todayKey()] = 91; S.lifts[todayKey()] = JSON.parse(JSON.stringify(S.lifts[Object.keys(S.lifts).sort().pop()]));
    for (let n = 0; n < 9; n++) S.food[shift(todayKey(), -n)] = ['breakfast', 'lunch'].flatMap(m => [{ id: 'chapati', n: 'Chapati / poli', u: '1 medium', k: 100, p: 3, fb: 3, cat: 'roti', q: 2 + (n % 2), m },
      ...(m === 'lunch' ? [{ id: 'whey', n: 'Whey protein', u: '1 scoop', k: 120, p: 24, fb: 0, cat: 'protein', q: 3, m }] : [])]);
    S.food = Object.fromEntries(Object.keys(S.food).sort().map(k => [k, S.food[k]]));`],
  // Nothing at all.
  empty: () => ({}),
  // Six weeks of a strap now and then and a watch every night: heart rate, HRV, breathing, skin temperature and blood
  // oxygen in sleep, the last two nights running hot. Steps from three apps, foods of your own, the ones you log most.
  nights: () => {
    const R = rng(73), S = {
      profile: { sex: 'm', dob: '1989-04-02', h: 176, w0: 84, waist0: 96, days: 3 },
      settings: { protein: 'high', stepSrc: 'auto' },
      weights: {}, waist: {}, steps: {}, stb: {}, manual: { steps: {}, sleep: {} }, wx: {}, ex: {}, food: {}, full: {}, skip: {}, cardio: {}, pairs: {},
      hrv: {}, rhr: {}, hrd: {}, sleep: {}, sleepx: {}, lifts: {},
      custom: [{ id: 'c_chilla', n: 'Besan chilla (home)', u: '1 piece', k: 140, p: 9, fb: 2, cat: 'mine', c: 15, ft: 5 }],
      freq: { breakfast: { egg: 9, c_chilla: 6, poha: 4 }, lunch: { dal: 12, rice: 10, paneer: 5 }, snack: { whey: 7, chai: 15 }, dinner: { roti: 14, paneer: 6, soya: 3 } },
      meta: { fresh: { k: { sleep: { src: 'Zepp' }, heart: { src: 'Zepp' }, resting: { src: 'Zepp' }, steps: { src: 'Fitness' } }, apps: ['Fitness', 'Zepp', 'com.x.y123', 'Mi Fitness'], watch: 'Zepp' } },
    };
    const F = (id, n, u, k, p, m, q = 1, x = {}) => ({ id, n, u, k, p, fb: 2, cat: 'x', q, m, ...x });
    for (let n = 44; n >= 0; n--) {
      const k = days(TODAY, n), hot = n <= 1;
      if (R() < 0.7) S.weights[k] = Math.round((84 - (44 - n) * 0.05 + (R() - 0.5)) * 10) / 10;
      if (n % 9 === 0) S.waist[k] = Math.round((96 - (44 - n) * 0.08) * 10) / 10;
      S.rhr[k] = (hot ? 66 : 56) + Math.round(R() * 3);
      S.sleep[k] = Math.round((hot ? 5.6 : 6.6 + R() * 1.2) * 10) / 10;
      S.sleepx[k] = { d: 60, l: 220, r: 80, w: 15, on: -50 + Math.round(R() * 30), off: 380, hr: (hot ? 60 : 52) + Math.round(R() * 2) };
      S.wx[k] = { hv: Math.round((hot ? 30 : 48 + R() * 8) * 10) / 10, br: Math.round((hot ? 17.5 : 14.2 + R() * 0.6) * 10) / 10,
        skd: Math.round((hot ? 0.9 : (R() - 0.5) * 0.4) * 100) / 100, skc: 6, o2n: n % 4 === 0 && n < 14 ? 90.5 : 95.5, o2c: n === 6 ? 2 : 5, o2l: 88, tk: 2600 + Math.round(R() * 200) };
      if (n % 3 === 0 || hot) S.hrv[k] = { rmssd: Math.round((hot ? 26 : 44 + R() * 10) * 10) / 10, hr: (hot ? 64 : 55) + Math.round(R() * 3), q: 90 };
      if (n <= 30) {
        const z = Math.round(5000 + R() * 6000);
        S.stb[k] = { Zepp: z, 'Google Fit': Math.round(z * 1.08) };
        if (n % 5 === 0) S.stb[k]['Mi Fitness'] = Math.round(z * 0.4);
        // Days the watch missed walks the phone counted, the phone under one of Health Connect's made-up ids.
        if (n % 7 === 0) S.stb[k]['J914c36286ee2385a9bb5a886842ae086'] = z + 2600;
        S.steps[k] = n % 14 === 0 ? z + 2600 : z;
      }
      if (n >= 1 && n <= 21) S.food[k] = [F('egg', 'Egg', '1 egg', 78, 6, 'breakfast', 2), F('dal', 'Dal', '1 katori', 160, 9, 'lunch'), F('roti', 'Roti', '1 medium', 100, 3, 'dinner', 3)];
    }
    // An entry logged before carbs and fat were kept, still matching its food; one that no longer matches.
    S.food[days(TODAY, 2)].push({ id: 'paneer', n: 'Paneer', u: '100 g', k: 0, p: 0, fb: 0, q: 1, m: 'snack' });
    S.food[TODAY] = [F('chai', 'Chai', '1 cup', 90, 3, 'breakfast'), F('c_chilla', 'Besan chilla (home)', '1 piece', 140, 9, 'breakfast', 2, { c: 15, ft: 5 })];
    S.skip[TODAY] = ['lunch'];
    // A lifting day with the openGym workout's heart rate, and one strength workout from the watch alone.
    S.lifts[days(TODAY, 3)] = { t0: at(days(TODAY, 3), 18), t1: at(days(TODAY, 3), 19), sets: [] };
    S.ex[days(TODAY, 3)] = [{ s: at(days(TODAY, 3), 18, 5), e: at(days(TODAY, 3), 18, 55), k: 'Strength training', src: 'openGym', og: 1, ti: 'Push day', h: [[118, 1500], [131, 1200]], kcal: 250 }];
    S.ex[days(TODAY, 5)] = [{ s: at(days(TODAY, 5), 7), e: at(days(TODAY, 5), 7, 40), k: 'Weight training', src: 'Zepp', h: [[115, 2400]], kcal: 200 }];
    // Logged before carbs and fat were kept, and still matching its food: filled in by backfillMacros.
    return [S, `{ const f = FOODIDX.get('paneer'); S.food[shift(todayKey(), -2)].push({ id: f.id, n: f.n, u: f.u, k: f.k, p: f.p, fb: f.fb, q: 1, m: 'dinner' }); }`];
  },
  // The same nights with the watch alone: resting heart rate and overnight HRV each with a baseline of their own, both
  // off on the last two nights, so the early-illness pattern is on.
  ill: () => { const [S] = MSCENES.nights(); S.hrv = {}; S.meta.fresh.k.steps = { src: 'Mi Fitness' }; return S; },
  // The same six weeks as a trial runs them: a strap check every morning, day tags answered, meals with their clock
  // times (dinner late every other day), bedtimes all over the place, and resting heart rate clearly lower since an
  // experiment started a month ago, so its verdict is a likely change.
  trial: () => {
    const [S] = MSCENES.nights(), R = rng(97);
    S.tags = {}; S.exps = { [days(TODAY, 30)]: { c: 'dinner', o: 'rhr', n: 21, end: days(TODAY, 10) } };
    for (let n = 44; n >= 0; n--) {
      const k = days(TODAY, n), hot = n <= 1, low = n <= 30 ? 6 : 0;
      S.rhr[k] = (hot ? 66 : 57 - low) + Math.round(R() * 2);
      S.hrv[k] = { rmssd: Math.round((hot ? 26 : 40 + R() * 14 + (n % 4 === 1 ? -6 : 0)) * 10) / 10, hr: (hot ? 64 : 56 - low) + Math.round(R() * 2), q: 90 };
      S.sleepx[k].on = -180 + Math.round(R() * 360); S.sleepx[k].off = S.sleepx[k].on + 360 + Math.round(R() * 180);
      if (n % 5) S.tags[k] = n % 4 === 0 ? ['caf', 'str'] : n % 3 === 0 ? ['alc'] : [];
      if (S.food[k]) S.food[k].forEach(e => { e.t = at(k, e.m === 'breakfast' ? 8 : e.m === 'lunch' ? 13 : n % 2 ? 22 : 19, 15); });
    }
    return S;
  },
  // Four months of someone who has let things slide, for the long game and the figures' rarer wordings: few steps, short
  // sleep, late weekend nights, a resting heart rate over 80, a waist over half their height, lifting given up two months
  // ago, weekends eaten big, a month with no weigh-ins, a strap paired but not used for a month (the watch's overnight
  // HRV stands in), an experiment just started, a step target at its ceiling, and a target moved a little by the steps.
  lapsed: () => {
    const R = rng(131), S = {
      profile: { sex: 'm', dob: '1974-03-09', h: 170, w0: 96, waist0: 106, days: 3 },
      settings: { protein: 'normal', pace: 'steady' },
      weights: {}, waist: {}, steps: {}, manual: { steps: {}, sleep: {} }, wx: {}, ex: {}, food: {}, full: {}, skip: {}, cardio: {}, pairs: {},
      hrv: {}, rhr: {}, hrd: {}, sleep: {}, sleepx: {}, lifts: {}, exps: {},
      meta: { h9: { id: 'AA:BB:CC:DD:EE:FF', name: 'Polar H9', t: at(days(TODAY, 70), 9) }, fresh: { k: { sleep: { src: 'Zepp' }, heart: { src: 'Zepp' } } } },
    };
    const F = (id, n, u, k, p, m, q = 1) => ({ id, n, u, k, p, fb: 2, cat: 'x', q, m });
    for (let n = 120; n >= 0; n--) {
      const k = days(TODAY, n), wd = new Date(k + 'T12:00').getDay(), we = wd === 0 || wd === 6;
      if ((n > 90 || n < 55) && R() < 0.85) S.weights[k] = Math.round((96 - (120 - n) * 0.02 + (R() - 0.5) * 0.8) * 10) / 10;
      S.rhr[k] = 82 + Math.round(R() * 4);
      S.steps[k] = Math.round(2800 + R() * 1800);
      S.sleep[k] = Math.round((5.2 + R() * 0.7) * 10) / 10;
      const on = (we ? 170 : -10) + Math.round(R() * 30);
      S.sleepx[k] = { d: 50, l: 200, r: 60, w: 10, on, off: on + 320 };
      S.wx[k] = { hv: Math.round((34 + R() * 6) * 10) / 10 };
      if (n <= 56) S.food[k] = [F('poha', 'Pohe', '1 plate', 270, 6, 'breakfast'), F('dal', 'Dal', '1 katori', 160, 9, 'lunch'), F('rice', 'Rice', '100 g', 130, 3, 'lunch', 2),
        F('paneer', 'Paneer', '1 katori', 320, 20, 'lunch'), F('chai', 'Chai', '1 cup', 90, 3, 'snack', 2),
        F('roti', 'Roti', '1 medium', 100, 3, 'dinner', 3 + Math.round(R() * 2)), ...(we ? [F('samosa', 'Samosa', '1 piece', 260, 4, 'dinner', 2 + Math.round(R()))] : [])];
      if (n <= 56) S.full[k] = true;
      if (n >= 30 && n <= 40) S.hrv[k] = { rmssd: Math.round((30 + R() * 6) * 10) / 10, hr: 80 + Math.round(R() * 3), q: 90 };
    }
    for (const [n, w] of [[100, 108], [60, 107], [20, 106], [2, 105.5]]) S.waist[days(TODAY, n)] = w;
    S.lifts[days(TODAY, 60)] = { ex: { 'Leg press': [[100, 8], [100, 8]] } };
    S.exps[days(TODAY, 3)] = { c: 'caf', o: 'sleep', n: 14 };
    return [S, `S.meta.pr = { r: 1, at: todayKey(), from: 0 };
      S.meta.tgt = { k: liveTargets().live + 100, p: 150, at: shift(todayKey(), -10), sig: targetSig(), d: 0 };`];
  },
  // The same months with every logged day far under what the scale shows (a burn no body runs at, so none is shown),
  // long nights, a slim waist, a strap paired but never used for a morning check, two hard interval sessions a week with
  // it on (near exhaustion for half of each, 100 active minutes a week), and a second month without weigh-ins.
  unclean: () => {
    const [S, prep] = MSCENES.lapsed();
    for (let n = 1; n <= 27; n++) if (n % 7 === 2 || n % 7 === 5) S.cardio[days(TODAY, n)] = [{ t: at(days(TODAY, n), 18), kind: 'run', dur: 1800, avg: 162, max: 184, z: [0, 600, 300, 900] }];
    for (const l of Object.values(S.food)) for (const e of l) e.k = Math.round(e.k * 0.3);
    for (const k of Object.keys(S.sleep)) S.sleep[k] = 9.4;
    for (const k of Object.keys(S.waist)) S.waist[k] = 80;
    S.hrv = {}; S.exps = {};
    // A second month without weigh-ins: the trend's stretch starts after the later gap, with five weigh-ins so far.
    for (let n = 0; n <= 52; n++) delete S.weights[days(TODAY, n)];
    for (const n of [19, 14, 9, 4, 0]) S.weights[days(TODAY, n)] = 93.6 - (19 - n) * 0.02;
    S.weights[days(TODAY, 54)] = 94.2;
    // A resting rate in the 60–80 band, weekend nights an hour and a half late, and an HRV experiment with no HRV at all.
    const R = rng(7);
    for (const k of Object.keys(S.rhr)) S.rhr[k] = 70 + Math.round(R() * 4);
    for (const k of Object.keys(S.sleepx)) { const wd = new Date(k + 'T12:00').getDay(), on = (wd === 0 || wd === 6 ? 80 : -10) + Math.round(R() * 30); S.sleepx[k].on = on; S.sleepx[k].off = on + 320; }
    S.exps[days(TODAY, 5)] = { c: 'bed', o: 'hrv', n: 14 };
    for (const k of Object.keys(S.wx)) delete S.wx[k].hv;
    return [S, prep];
  },
  // The same months with an experiment that ended last week on a few missed mornings, weigh-ins that swing two kilos, food
  // logged for the last three weeks only (a burn of your own blended with the formula), the strap back in use, a waist far
  // over half the height, a resting rate in the 90s, and weekend nights two hours late.
  // For the week in review: protein at 95% of the target over four weeks (kept in the brief, short of the focus's bar
  // only at meals), and the last week's steps just under the focus bar while four weeks still keep them.
  week: () => [seedV3(new Date(TODAY + 'T12:00')), `memo.clear();
    const T0 = targets(), full = range(28).filter(k => S.food[k] && isComplete(k)), f = T0.protein * 0.95 / mean(full.map(k => totals(k).p));
    for (const l of Object.values(S.food)) for (const e of l) if (e.p != null) e.p = Math.round(e.p * f * 10) / 10;
    for (let n = 0; n < 7; n++) { const k = shift(weekEnd(), -n); if (S.steps[k] != null) S.steps[k] = Math.round(T0.stepGoal * 0.78); }
    memo.clear();`],
  // Training at home with a shoulder: two pain reports in a row retire one lift, one swaps another, a lift brought back
  // after a report counts again, and a swap is set for today; the morning check, breakfast and today's session are
  // done, so the morning's Next is the weigh-in.
  plan: () => [seedV3(new Date(TODAY + 'T12:00')), `memo.clear();
    S.profile.equip = 'home'; S.settings.og = 'on';
    const ls = Object.keys(S.lifts).sort(), y = shift(day, -1);
    S.lifts[ls[ls.length - 2]].sx = { 'incline-db-press': 'pain', 'split-squat': 'pain' };
    S.lifts[ls[ls.length - 5]].sx = { 'incline-db-press': 'pain', 'split-squat': 'ok' };
    S.lifts[ls[ls.length - 3]].sx = { 'db-bench': 'pain', 'face-pull': 'niggle' };
    S.lifts[ls[ls.length - 6]].sx = { 'db-bench': 'pain' };
    S.cleared = { 'db-bench': ls[ls.length - 3] };
    S.swaps = { [day]: { 'rdl': 'hip-thrust', 'leg-press': 'goblet-squat' } };
    S.hrv[day] = S.hrv[y]; S.food[day] = (S.food[y] || []).map(e => ({ ...e, m: 'breakfast' }));
    S.lifts[day] = JSON.parse(JSON.stringify(S.lifts[ls[ls.length - 1]])); delete S.lifts[day].sx; delete S.weights[day];
    memo.clear();`],
  ended: () => {
    const [S, prep] = MSCENES.lapsed(), R = rng(3);
    S.exps = { [days(TODAY, 24)]: { c: 'dinner', o: 'rhr', n: 14 } };
    for (let n = 57; n > 20; n--) { delete S.food[days(TODAY, n)]; delete S.full[days(TODAY, n)]; }
    // Resting heart rate 4 lower while it ran, four mornings of it missed.
    for (let n = 10; n <= 23; n++) if (S.rhr[days(TODAY, n)] != null) S.rhr[days(TODAY, n)] -= 4;
    for (const n of [12, 15, 18, 21]) delete S.rhr[days(TODAY, n)];
    for (const k of Object.keys(S.weights)) S.weights[k] = Math.round((S.weights[k] + (R() - 0.5) * 4) * 10) / 10;
    for (let n = 6; n >= 0; n--) S.hrv[days(TODAY, n)] = { rmssd: Math.round((30 + R() * 6) * 10) / 10, hr: 78 + Math.round(R() * 3), q: 90 };
    // A waist far over half the height and a resting rate in the 90s (fitness in the cohorts' lowest band), weekend
    // nights two hours late.
    for (const [n, w] of [[100, 121], [60, 120], [20, 119], [2, 118.5]]) S.waist[days(TODAY, n)] = w;
    for (const k of Object.keys(S.rhr)) S.rhr[k] += 14;
    for (const k of Object.keys(S.hrv)) S.hrv[k].hr += 14;
    for (const k of Object.keys(S.sleepx)) { const wd = new Date(k + 'T12:00').getDay(), on = (wd === 0 || wd === 6 ? 110 : -10) + Math.round(R() * 30); S.sleepx[k].on = on; S.sleepx[k].off = on + 320; }
    return [S, prep];
  },
};
// Today as the shell draws it, at times across the day: the greeting, the Next card and the meal that is due all turn on
// the hour.
const FRONT_AT = ['03:30', '07:15', '10:00', '13:00', '16:30', '19:30', '22:45'];
function frontAt(state, hm) {
  const c = engine(TODAY, hm);
  c.raw = JSON.parse(JSON.stringify(state));
  const get = code => JSON.parse(JSON.stringify(vm.runInContext(code, c)));
  // Food for today, and for yesterday (a day gone: no Due card, Again reads Add today, the day after is open).
  const out = { hm, today: get('var S = sanitize(raw); var day = todayKey(); shellToday()'), food: get('shellFood()'), past: get('day = shift(todayKey(), -1); shellFood()') };
  // Heart in a browser, then on the phone: the watch app installed, Health Connect allowed, Usage access on.
  out.heart = get('day = todayKey(); shellHeart()');
  Object.assign(c, { NATIVE: { scrAllowed: () => true }, APP: { zepp: true, gb: false }, SYNC: { status: { granted: ['steps'], sdk: 'ok' } } });
  out.heartN = get('shellHeart()');
  // Late phone use beside each night, late in the day only: the screen chart and its comparison with sleep and HRV.
  // Insights and You on the phone, with a backup folder, the watch synced, an update due, and data checks to look at:
  // morning and evening the count differs, so both wordings are read.
  Object.assign(c, { BACKUP: { folder: 'Backups' }, APP: { ...c.APP, version: '1.4.2' }, BUILD: '0123456789', RELEASE: { at: '2026-10-25' },
    CK: hm < '12' ? { bad: 1, look: 4, ok: 18, na: 3, all: 26 } : { bad: 0, look: 2, ok: 21, na: 3, all: 26 } });
  // The last sync and backup at a different age each time of day, so every way of saying how long ago is read: none,
  // just now, minutes, hours, days; a backup a day old, and one five days old (the banner).
  const AGE = { '07:15': [0.4, 1], '10:00': [25, null], '13:00': [5 * 60, 1], '19:30': [3 * 1440, 5], '22:45': [90, 5] }[hm];
  if (AGE) vm.runInContext(`S.meta.sync = Date.now() - ${AGE[0]} * 6e4; ${AGE[1] ? `S.meta.backup = shift(todayKey(), -${AGE[1]}); S.meta.exported = S.meta.backup;` : ''}`, c);
  vm.runInContext('memo.clear()', c);
  out.insights = get('shellInsights()');
  out.you = get('shellYou()');
  // And in a browser: no backup folder, no sync, every check passed.
  Object.assign(c, { NATIVE: null, BACKUP: { folder: null }, RELEASE: null, BUILD: 'dev', CK: { bad: 0, look: 0, ok: 24, na: 2, all: 26 } });
  vm.runInContext('memo.clear()', c);
  out.youB = get('shellYou()');
  out.checksB = get('shellInsights().checks');
  Object.assign(c, { NATIVE: { scrAllowed: () => true } });
  if (hm === '22:45') { vm.runInContext('S.scr = phoneNights(S.sleepx)', Object.assign(c, { phoneNights })); out.heartS = get('shellHeart()?.sleep.screen ?? null'); }
  return out;
}
// Made-up late phone use for each night with sleep: 32 quarter-hours, the last 24 counted as late, one app named.
function phoneNights(sx) {
  const o = {};
  Object.keys(sx).sort().forEach((k, i) => { o[k] = { b: Array.from({ length: 32 }, (_, j) => (i * 7 + j * 3) % 16), a: { [i % 2 ? 'Instagram' : 'YouTube']: 10 + i } }; });
  return o;
}
function expectedModel(raw, prep = '') {
  const c = engine(TODAY);
  c.raw = JSON.parse(JSON.stringify(raw));
  vm.runInContext(`var S = sanitize(raw); var day = todayKey(); ${prep} save(); var state = JSON.parse(JSON.stringify(S));`, c);
  const get = code => JSON.parse(JSON.stringify(vm.runInContext(code, c) ?? null));
  const state = get('state');
  const settled = get('[settleTargets(), settleProtein()]');
  const has = k => get(`['food', 'steps', 'sleep', 'ex', 'cardio', 'lifts', 'hrd', 'wx', 'sleepx'].some(s => S[s][${JSON.stringify(k)}] != null)`);
  const ks = [...Array(46).keys()].map(n => days(TODAY, n)).filter(has);
  return {
    today: TODAY, state,
    expect: {
      settled, meta: get('({ tgt: S.meta.tgt ?? null, tnote: S.meta.tnote ?? null, pr: S.meta.pr ?? null })'),
      days: ks.map(k => get(`(k => ({ k, tot: totals(k), meals: Object.fromEntries(MEALS.map(([m]) => [m, totals(k, m)])), full: isComplete(k), miss: mealsMissing(k),
        usual: usualMeals(k), steps: stepsOn(k), valid: validDay(k), wear: wear(k), low: stepsLow(k), sleep: sleepOn(k), worn: nightWorn(k), sess: sessions(k), lifted: liftedOn(k),
        portions: (S.food[k] || []).map(portion) }))(${JSON.stringify(k)})`)),
      qtxt: get('[0.25, 0.5, 0.75, 1, 1.5, 2.25, 2.75, 3.33, 9.5, 12.5, 0.1, 0.01].map(qtxt)'),
      trainDays: get('trainDays()'), og: get('ogOn()'),
      hr: get('hrProfile()'), cal: get('calibration()'), rhrMode: get('rhrMode()'),
      act: get('activityWeek()'), load: get('trainingLoad()'),
      runs: get('[stepRun(range(7)), stepRun(range(28))]'),
      live: get('(({ model, stepPlan, ...L }) => L)(liveTargets())'),
      M: get('(({ E, conf, sd, nI, formula }) => ({ E, conf, sd, nI, formula }))(liveTargets().model)'),
      plan: get('liveTargets().stepPlan'),
      T: get('(({ kcal, protein, full, step, perMeal, locked, next, fibre }) => ({ kcal, protein, full, step, perMeal, locked, next, fibre }))(targets())'),
      burn: get('burnUsed()'),
      sleep: get('[sleepStats(), sleepStats(7)]'),
      nights: ks.map(k => get(`(k => ({ k, rhr: restingHR(k), rhrShow: restingHR(k, true), skin: skinDev(k), pick: stepPick(k), lift: liftHr(k) }))(${JSON.stringify(k)})`)),
      rhrTrend: get('rhrTrend()'), strap: get('strapInUse()'), sends: get(`[['hrv', 'hv'], ['breathing', 'br'], ['spo2', 'o2n'], ['skin', 'sk']].map(([a, b]) => watchSends(a, b))`),
      ready: get('(({ V, WH, BR, ...r }) => ({ ...r, V, WH, BR }))(readiness())'), ill: get('illness()'), o2: get('spo2Nights()'),
      apps: get(`[wornWatch(), dataApps(), stepSources(), ['Zepp', 'Fitness', 'Shealth', 'Polarflow', 'My Scale', 'com.x.y123', 'abcdefghijklmnopqrstu', '', null].map(appLabel)]`),
      wear: get('[wearNote(range(28)), wearNote(range(28), true)]'),
      usual: get('MEALS.flatMap(([m]) => [0, 1, 5].map(n => { const U = usualMeal(m, shift(todayKey(), -n)); return U && [U.items.map(e => [e.id, e.q]), U.k, usualMealWord(U)]; }))'),
      drift: get('drifts().map(x => { const D = driftRead(x.t); return [x.k, x.d, x.hr, D.n, D.was, D.word, driftWords(D)]; })'),
      due: get('MEALS.map(([m]) => mealDue(todayKey(), m))'), meal: get('nextMeal()'), recent: get('recentFoods().map(e => e.id)'),
      protein: get('[proteinClose(), proteinClose(todayKey(), 8), proteinClose(todayKey(), 20), proteinClose(shift(todayKey(), -1), 21)]'),
      proj: get('projection()'),
      evid: get(`Object.fromEntries(${EVID_LIVE}.map(k => [k, EVID[k].b()]))`),
      atw: get(`['egg', 'dal', 'paneer', 'whey', 'rice', 'c_chilla'].map(id => food(id)).map(f => f && [f.id, atwater(f), atwaterOff(f)])`),
      // What the data says (insights.js) and experiments (experiments.js), as plain values.
      ins: get(`(() => {
        const o = (x, ks) => Object.fromEntries(ks.map(k => [k, x[k] ?? null]));
        const LK = ['id', 'n', 'status', 'need', 'neff', 'r', 'rlo', 'rhi', 'b', 'lo', 'hi', 'sdx', 'eff', 'elo', 'ehi', 'agrees'];
        const DK = ['id', 'yes', 'n1', 'n0', 'status', 'd', 'df', 'se', 'p', 'eff', 'lo', 'hi', 'q', 'holds'];
        const PK = ['id', 'label', 'w', 'z', 'val', 'n', 'u', 'note', 'share', 'word'];
        const rec = k => { const R = recoveryScore(k); return { level: R.level, parts: R.parts.map(p => o(p, PK)), signals: R.signals, score: R.score ?? null, Z: R.Z ?? null, only: R.only ? R.only.id : null }; };
        const D = hrvDrivers();
        const days = range(30);
        return {
          stats: [t975(3), t975(10.5), t975(40), phi(-1.3), phi(0.4), phi(0), lnGamma(4.5), lnGamma(0.5), betaI(2, 3, 0.4), betaI(0.5, 7, 0.9), tP2(2.1, 9), tP2(0.3, 40), bhAdjust([0.01, 0.04, 0.03, 0.2, 0.04])],
          day: days.map(k => [k, lastMealHour(k), onsetDev(k), setsOn(k), kcalOf(k), lnHrv(k), sleepWindow(k), linesUp(k)]),
          guide: days.map(k => { const G = trainToday(k); return [G.kind, G.t, G.s]; }),
          links: allLinks().map(l => o(l, LK)),
          drivers: { factors: D.factors.map(f => o(f, DK)), tested: D.tested, mornings: D.mornings, r: D.r },
          sri: [sri(), sri(7), sri(28)],
          rec: [0, 1, 2, 5].map(n => rec(shift(todayKey(), -n))),
          widget: (({ at, ...w }) => w)(widgetData()), extra: [widgetExtra(), widgetExtra(shift(todayKey(), -1))],
          ip: intakePatterns(), pm: [proteinMeals(), proteinMeals(todayKey(), 28)], dd: dataDays(),
        };
      })()`),
      exp: get(`(() => {
        const RK = ['start', 'last', 'day', 'of', 'done', 'kept', 'yes', 'no', 'told', 'nA', 'nB', 'need', 'watch', 'keptShare', 'lowKept', 'verdict', 'd', 'lo', 'hi', 'es', 'now', 'was', 'df', 'good', 'size'];
        const t = todayKey(), reads = [];
        for (const c of Object.keys(EXP_CHANGES)) for (const o of Object.keys(EXP_OUT)) for (const [s, n, end] of [[shift(t, -10), 14, null], [shift(t, -40), 28, null], [shift(t, -30), 21, shift(t, -20)], [t, 14, null]]) {
          const x = c === 'bed' ? -30 : c === 'steps' ? 8000 : null;
          const E = Object.assign({ start: s, c, o, n }, x != null ? { x } : {}, end ? { end } : {});
          const R = expRead(E);
          reads.push([c, o, Object.fromEntries(RK.map(k => [k, R[k] ?? null])), expWords(R), expEffect(R, false), EXP_CHANGES[c].how(x)]);
        }
        return { reads, base: Object.keys(EXP_OUT).flatMap(o => [expBaseline(o), expBaseline(o, shift(t, -20))]), bed: EXP_CHANGES.bed.x(), now: expNow()?.verdict ?? null };
      })()`),
      // Every figure shown on more than one screen (facts.js), in its one wording, and how sure each is. The data checks'
      // count is left out: the checks themselves are not in the native engine yet.
      facts: get(`(() => {
        const o = (x, ks) => Object.fromEntries(ks.map(k => [k, x[k] ?? null]));
        const K = ['value', 'lo', 'hi', 'n', 'sources', 'confidence', 'word'];
        const X = { recovery: ['note', 'strap'], sleep: ['need'], weight: ['recent', 'since'], stepTarget: ['mode', 'was'], protein: ['full', 'step'],
          morningCheck: ['owned', 'done', 'lapsed'], kcalNote: ['on', 'seen'], experiment: ['nB'] };
        const keys = Object.keys(FACTS).filter(k => k !== 'checks');
        return {
          facts: keys.map(k => [k, o(factOf(k), K.concat(X[k] || [])), factText(k)]),
          sure: [...new Set([...Object.keys(SURE_BASIS), ...Object.keys(SURE_OWN)])].map(k => [k, sureText(k)]),
          burnWords: burnWords(energyModel()),
        };
      })()`),
      // The long game (markers.js) without its drawing, and the headline findings (insights.js) built on it.
      long: get(`(() => {
        const o = (x, ks) => Object.fromEntries(ks.map(k => [k, x[k] ?? null]));
        // A power (0.87 ** x) can differ in its last bit between Node versions, so the risk ratios are written to 12
        // significant digits: the fixtures must read the same wherever they are written.
        const F = fitness(), t = todayKey(), p12 = x => x == null ? null : +x.toPrecision(12);
        return {
          markers: markers().map(m => o(m, ['id', 't', 'v', 'u', 'st', 'at', 'ci', 'raw', 's', 'ev'])),
          fit: Object.assign(o(F, ['v', 'lo', 'hi', 'see', 'mets', 'band', 'rhr', 'nR', 'waist', 'age', 'was', 'dv', 'need']),
            { P: F.P, levers: (F.levers || []).map(l => Object.assign(o(l, ['k', 't', 'dv', 'how']), { rr: p12(l.rr) })) }),
          pa: [paIndex(), paIndex(shift(t, -56))], sjl: socialJetlag(), sm: strengthMin(), waist: [waistOn(t), waistOn(shift(t, -56))],
          rhr28: [rhr28(), rhr28(shift(t, -56))], hr: [0, 2000, 3553, 4000, 5801, 7000, 7842, 9000, 10901, 15000].map(stepsHR),
          // The biggest lever, then the next with each winner taken away in turn, so every kind of lever is read.
          lever: [[], ['steps'], ['steps', 'str'], ['steps', 'str', 'sleep'], ['steps', 'str', 'sleep', 'sjl']].map(x => bestLever(markers().filter(m => !x.includes(m.id)))).map(b => b && Object.assign(b, { w: p12(b.w) })), eff: allLinks().map(l => effText(l, false)), head: headline(),
        };
      })()`),
      // The week in review (week.js) and the four-week brief it keeps from, for this week and three before it.
      front: FRONT_AT.map(hm => frontAt(state, hm)),
      plans: get(`[day, shift(day, 1)].flatMap(k => Object.keys(prog().days).map(d => sessionPlan(k, d)))`),
      alts: get(`['leg-press', 'db-bench', 'cable-row', 'landmine-press', 'face-pull', 'plank'].map(id => [altPool(id), altPool(id, { free: true }), altPool(id, { safe: false })])`),
      week: get(`(() => {
        const nul = x => x ?? null, C = c => c && { d: c.d, lo: c.lo, hi: c.hi, es: nul(c.es), clear: c.clear };
        const line = x => ({ w: x.w, t: x.t, v: x.v, ev: x.ev, n: nul(x.n) });
        const br = B => ({ more: B.more.map(line), cut: B.cut.map(line), keep: B.keep.map(line), nMore: B.nMore, nCut: B.nCut, nKeep: B.nKeep, all: Object.values(B.all).map(line) });
        const item = x => ({ t: x.t, good: nul(x.good) });
        const e0 = weekEnd(), ends = [e0, shift(e0, -7), shift(e0, -14), shift(e0, -28)];
        return {
          end: e0,
          ends: ['2026-11-22T17:00', '2026-11-22T16:59', '2026-11-23T08:00', '2026-11-22T00:00', '2026-11-28T23:00', '2026-11-29T18:30'].map(s => weekEnd(new Date(s))),
          weeks: ends.map(e => {
            const R = weekRows(e), M = weekMoves(e), V = weekRitual(e);
            return {
              end: e, foodDays: R.foodDays, focus: weekFocus(R), text: weekText(e),
              rows: R.rows.map(r => ({ key: r.key, now: r.now, was: r.was, n: r.n, need: r.need, C: C(r.C) })),
              W: { n: R.W.n, now: R.W.now, was: nul(R.W.was), change: nul(R.W.change), pct: nul(R.W.pct) },
              L: { lifts: R.L.lifts, liftsB: R.L.liftsB, per: R.L.per, who: R.L.who, whoB: R.L.whoB },
              moved: M.moved.map(item), held: M.held.map(item),
              rit: { moved: V.moved.map(item), logged: V.logged.map(x => ({ id: x.id, label: x.label, days: x.days, n: x.n })), keep: V.keep && { t: V.keep.t, ev: nul(V.keep.ev) }, change: V.change, exp: V.exp, say: V.say, up: V.up },
              brief: br(briefData(e)),
            };
          }),
          brief: [br(briefData()), br(briefData(shift(todayKey(), -7)))],
          // Every branch of the focus: this week's rows with figures set to each case in turn.
          focus: (() => {
            const T = targets(), R = weekRows(e0), ok = { protein: T.protein, sleep: 8, kcal: T.kcal, steps: T.stepGoal };
            const set = o => weekFocus({ ...R, foodDays: 7, rows: R.rows.map(r => ({ ...r, now: r.key in o ? o[r.key] : r.now })), L: { ...R.L, ...(o.L || {}) } });
            return [set({}), set({ protein: T.protein * 0.5 }), set({ ...ok, sleep: 6 }), set({ ...ok, kcal: T.kcal * 1.3 }), set({ ...ok, steps: T.stepGoal * 0.5 }),
              set({ ...ok, sleep: OK.sleepAvg }), set({ ...ok, sleep: OK.sleepAvg - 0.01 }), set({ ...ok, kcal: T.kcal * (1 + OK.kcal) }), set({ ...ok, kcal: T.kcal * 1.01 }),
              set({ ...ok, steps: T.stepGoal * OK.steps }), set({ ...ok, steps: T.stepGoal * 0.99 }), set({ ...ok, L: { per: 4, lifts: 2 } }), set({ ...ok, L: { per: 4, lifts: 4 } }), set({ ...ok, L: { per: null } }), set({ protein: null, sleep: null, kcal: null, steps: null, L: { per: null } })];
          })(),
          cmp: [[[1, 2, 3], [2, 3, 4]], [[5, 6, 9, 7], [1, 2, 2]], [[1, 2, 3], [5, 5, 5]], [[3, 1, 4, 1, 5, 9, 2], [6, 5, 3, 5]], [[1, 2], [1, 2, 3]]].map(([a, b]) => C(wvCompare(a, b))),
          num: ['3/12 meals at 30 g', '1,840 · target 2,000 (+160)', 'HRV −4% after x (95% −8 to −1)', 'SRI 76 · median 81', '7.1 h a night', 'no number', '+5 g', '<b>66</b> g', '0/0 meals', '5/0 x', '.5 h', '3/, x'].map(v => { const n = briefNum(v); return n && { v: n.v, s: n.s, a: n.a, d: n.d }; }),
        };
      })()`),
      // Last, as they change the state: entries filled in from their food, then steps taken again from the chosen source.
      backfill: get('[backfillMacros(), Object.entries(S.food).flatMap(([k, l]) => l.map((e, i) => [k, i, e.c ?? null, e.ft ?? null, e.g ?? null, e.src ?? null]))]'),
      repick: get(`(() => { S.settings.stepSrc = 'Google Fit'; memo.clear(); const n = stepsRepick(); return [n, S.steps]; })()`),
    },
  };
}
const file = n => n === 'ref' ? REF : n === 'text' ? TEXT : n === 'foodlib' ? path.join(path.dirname(REF), 'foods.json') : path.join(OUT, `${n}.json`);

function check() {
  const bad = [];
  for (const [n, fx] of Object.entries(all())) {
    const now = fs.existsSync(file(n)) ? fs.readFileSync(file(n), 'utf8') : null;
    if (now !== JSON.stringify(fx, null, 1) + '\n') bad.push(n);
  }
  return bad;
}
module.exports = { check, all };

if (require.main === module && process.argv[2] === '--timeline') process.stdout.write(JSON.stringify(expectedTimeline(process.argv[3])));
else if (require.main === module) {
  if (process.argv.includes('--check')) {
    const bad = check();
    if (bad.length) { console.log(`Parity fixtures out of date (${bad.join(', ')}): run node test/parity.js and the Kotlin tests.`); process.exit(1); }
    console.log('ok    parity fixtures match the web engine');
  } else {
    fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(path.dirname(REF), { recursive: true });
    for (const [n, fx] of Object.entries(all())) fs.writeFileSync(file(n), JSON.stringify(fx, null, 1) + '\n');
    console.log(`Wrote ${Object.keys(all()).length} fixtures to ${path.relative(root, OUT)}.`);
  }
}
