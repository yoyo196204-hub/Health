// Engine tests: node test/run.js. Loads the app's own files into a sandbox (no browser needed) and checks
// storage, migration, the trend, targets, progression, shoulder care, cutting old data, snapshots, Halftone and openGym.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const { seedV3 } = require('./seed.js');
const { strapSynth } = require('./strap-synth.js');
const { trustState, OPAQUE } = require('./trust-fixture.js');
const root = path.join(__dirname, '..');

function sandbox() {
  const store = new Map();
  const ctx = {
    console, Date, Math, JSON, Number, String, Object, Array, Set, Map, Blob, Intl, setTimeout, clearTimeout,
    localStorage: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    toast: () => {}, document: { querySelector: () => null, querySelectorAll: () => [], addEventListener: () => {} },
  };
  ctx.self = ctx;
  vm.createContext(ctx);
  for (const f of ['lib.js', 'errlog.js', 'words.js', 'hrv.js', 'analysis.js', 'data.js', 'exercises.js', 'opengym-ids.js', 'body-data.js', 'sane.js', 'store.js', 'rec.js', 'model.js', 'foods.js', 'energy.js', 'insights.js', 'facts.js', 'timeline.js', 'experiments.js', 'play.js', 'train.js', 'markers.js', 'strap-trends.js', 'strap-read.js'])
    vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
  // What native.js would define outside the app, then the openGym link, which uses it.
  ctx.window = ctx; ctx.location = { origin: 'https://x', pathname: '/' };
  vm.runInContext(fs.readFileSync(path.join(root, 'native.js'), 'utf8'), ctx, { filename: 'native.js' });
  vm.runInContext(fs.readFileSync(path.join(root, 'opengym.js'), 'utf8'), ctx, { filename: 'opengym.js' });
  vm.runInContext(fs.readFileSync(path.join(root, 'sync.js'), 'utf8'), ctx, { filename: 'sync.js' });
  vm.runInContext(fs.readFileSync(path.join(root, 'safe.js'), 'utf8'), ctx, { filename: 'safe.js' });
  // The globals app.js would normally define.
  vm.runInContext("var S = sanitize({}); var day = todayKey(); var trainDay = null;", ctx);
  return ctx;
}
// Results are copied out of the sandbox, so arrays compare equal to plain ones.
const run = (ctx, code) => { const v = vm.runInContext(code, ctx); return v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v; };
let passed = 0, failed = 0;
const later = [];
function atest(name, fn) { later.push([name, fn]); }
function test(name, fn) {
  try { fn(sandbox()); passed++; console.log('  ok  ', name); }
  catch (e) { failed++; console.log('  FAIL', name, '\n       ', e.message); }
}

test('every sheet closes from a tap on its dim background', () => {
  const open = [];
  for (const f of fs.readdirSync(root).filter(f => f.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    for (const m of src.matchAll(/<div class="scrim"(?![^>]*data-act=)[^>]*>/g)) open.push(`${f}: ${m[0]}`);
  }
  assert.deepStrictEqual(open, []);
});

test('old lifts stored by name migrate to library ids, with nothing lost', c => {
  c.raw = seedV3();
  run(c, 'S = sanitize(raw)');
  const lifts = run(c, 'S.lifts'), rawLifts = c.raw.lifts;
  assert.strictEqual(Object.keys(lifts).length, Object.keys(rawLifts).length);
  for (const [k, L] of Object.entries(lifts)) {
    assert.strictEqual(L.prog, 'hfb');
    for (const id of Object.keys(L.ex)) assert.ok(run(c, `!!EXD[${JSON.stringify(id)}]`), `unknown id ${id}`);
    const sets = a => Object.values(a).reduce((n, s) => n + s.length, 0);
    assert.strictEqual(sets(L.ex), sets(rawLifts[k].ex), k);
  }
  assert.strictEqual(run(c, 'S.v'), 4);
});
test('a name the library does not know is kept, not dropped', c => {
  c.raw = { lifts: { '2026-01-05': { day: 'A', ex: { 'Bulgarian thing': [[20, 10]] } } } };
  run(c, 'S = sanitize(raw)');
  assert.deepStrictEqual(Object.keys(run(c, "S.lifts['2026-01-05'].ex")), ['x:Bulgarian thing']);
});
test('sanitize is idempotent and rejects hostile keys', c => {
  c.raw = seedV3(); c.raw.lifts['2026-01-01'] = { day: 'A', ex: { __proto__: [[1, 1]], constructor: [[1, 1]] } };
  c.raw.food['<img>'] = [{ id: 'x', n: 'y', k: 1, q: 1 }];
  const a = run(c, 'JSON.stringify(sanitize(raw))'), b = run(c, 'JSON.stringify(sanitize(JSON.parse(JSON.stringify(sanitize(raw)))))');
  assert.strictEqual(a, b);
  assert.ok(!a.includes('<img>'));
});
test('Theil–Sen ignores one wild weigh-in that least squares does not', c => {
  const pts = Array.from({ length: 12 }, (_, i) => [i, 90 - 0.1 * i]);
  pts[11][1] += 4;   // a festival dinner and no toilet
  const ts = run(c, `theilSen(${JSON.stringify(pts)}).m`), ls = run(c, `linfit(${JSON.stringify(pts)}).m`);
  assert.ok(Math.abs(ts + 0.1) < 0.005, `Theil–Sen ${ts}`);
  assert.ok(ls > -0.02, `least squares should be thrown off (${ls})`);
});
test('targets hold for the week, move at most 150 kcal, and recalc at once on a goal change', c => {
  // On the formula (the burn model still learning): a sure model uses your measured burn, which steps don't move.
  c.raw = seedV3(); run(c, 'S = sanitize(raw); const em0 = energyModel; energyModel = (...a) => Object.assign({}, em0(...a), { conf: "calibrating" }); memo.clear(); settleTargets()');
  const k0 = run(c, 'S.meta.tgt.k');
  run(c, "for (const k of range(7)) S.steps[k] = 16000; save();");
  assert.strictEqual(run(c, 'targets().kcal'), k0, 'same week: held');
  run(c, "S.meta.tgt.at = shift(weekStart(), -7); settleTargets()");
  const k1 = run(c, 'S.meta.tgt.k');
  assert.ok(k1 > k0 && k1 - k0 <= 150, `capped move ${k0} -> ${k1}`);
  run(c, "S.settings.pace = 'maintain'; settleTargets()");
  assert.ok(run(c, 'S.meta.tgt.k') - k1 > 150, 'a changed goal is not capped');
});
test('double progression: raise, reps, hold, deload', c => {
  const L = { id: 'leg-press', sets: 3, lo: 8, hi: 12 };
  c.L = L;
  const at = sets => { run(c, `S.lifts = {}; ${sets.map((s, i) => `S.lifts[shift(todayKey(), -${(i + 1) * 2})] = { prog: 'hfb', day: 'A', ex: { 'leg-press': ${JSON.stringify(s)} } };`).join('')} memo.clear();`); return run(c, 'progression(L)'); };
  let g = at([[[100, 12], [100, 12], [100, 12]]]);
  assert.strictEqual(g.kind, 'raise'); assert.strictEqual(g.kg, 102.5); assert.deepStrictEqual(g.reps, [8, 8, 8]);
  g = at([[[100, 10], [100, 9], [100, 9]]]);
  assert.strictEqual(g.kind, 'reps'); assert.strictEqual(g.kg, 100); assert.deepStrictEqual(g.reps, [11, 10, 10]);
  g = at([[[100, 9], [100, 7], [100, 6]]]);
  assert.strictEqual(g.kind, 'hold');
  g = at([[[100, 7], [100, 7], [100, 6]], [[100, 7], [100, 6], [100, 6]], [[100, 8], [100, 7], [100, 7]]]);
  assert.strictEqual(g.kind, 'deload'); assert.strictEqual(g.kg, 90);
  g = run(c, "progression({ id: 'incline-db-press', sets: 3, lo: 8, hi: 12 })");
  assert.strictEqual(g.kind, 'first');
});
test('dumbbell steps follow the setting', c => {
  run(c, "S.settings.dbStep = 2; S.lifts[shift(todayKey(), -2)] = { prog: 'hfb', day: 'B', ex: { 'incline-db-press': [[20, 12], [20, 12], [20, 12]] } }; memo.clear()");
  assert.strictEqual(run(c, "progression({ id: 'incline-db-press', sets: 3, lo: 8, hi: 12 }).kg"), 22);
});
test('shoulder care: overhead press swapped, pain swaps next time, pain twice retires, bring back restores', c => {
  run(c, "S.profile.shoulder = true; S.settings.prog = 'fb3';");
  // fb3 has no overhead press; check the SHOULDER_SUB rule through a swap of the programme day contents instead.
  run(c, "PROGRAMS.fb3.days.A.lifts.push(['db-shoulder-press', 2, 8, 12]); memo.clear()");
  const ids = () => run(c, "memo.clear(), sessionPlan(todayKey(), 'A').lifts.map(l => l.id)");
  assert.ok(!ids().includes('db-shoulder-press'), 'overhead press must be swapped out');
  run(c, "S.lifts[shift(todayKey(), -4)] = { prog: 'fb3', day: 'A', ex: { 'incline-db-press': [[20, 10]] }, sx: { 'incline-db-press': 'pain' } }");
  assert.ok(!ids().includes('incline-db-press'), 'pain last time: swapped today');
  run(c, "S.lifts[shift(todayKey(), -2)] = { prog: 'fb3', day: 'A', ex: { 'incline-db-press': [[20, 10]] }, sx: { 'incline-db-press': 'pain' } }");
  assert.ok(run(c, "memo.clear(), sessionPlan(todayKey(), 'A').retired").includes('incline-db-press'), 'pain twice: retired');
  run(c, "S.cleared['incline-db-press'] = shift(todayKey(), -1)");
  assert.ok(ids().includes('incline-db-press'), 'brought back');
});
test('dumbbells at home: every exercise in every programme is home kit', c => {
  run(c, "S.profile.equip = 'home'; S.profile.shoulder = true");
  for (const p of Object.keys(run(c, 'PROGRAMS'))) {
    run(c, `S.settings.prog = '${p}'`);
    for (const d of Object.keys(run(c, `PROGRAMS['${p}'].days`))) {
      const bad = run(c, `memo.clear(), sessionPlan(todayKey(), '${d}').lifts.filter(l => !freeKit(l.id)).map(l => l.id)`);
      assert.deepStrictEqual(bad, [], `${p}/${d}`);
    }
  }
});
test('weekly volume counts direct sets fully and secondary ones by half', c => {
  run(c, "S.lifts[todayKey()] = { prog: 'hfb', day: 'C', ex: { 'chest-supported-row': [[40, 10], [40, 10], [40, null]] } }; memo.clear()");
  const v = run(c, 'volume()');
  assert.strictEqual(v.upperBack, 2); assert.strictEqual(v.lats, 2); assert.strictEqual(v.biceps, 1);
});
// ---- beat-to-beat analysis ----
function noise(n, f) { let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, g = () => { let s = 0; for (let i = 0; i < 12; i++) s += rnd(); return s - 6; }; return Array.from({ length: n }, (_, i) => f(g, i)); }
test('DFA α1: about 0.5 for uncorrelated beats, about 1.5 for a random walk', c => {
  c.white = noise(240, g => 600 + 40 * g());
  let w = 0; c.walk = noise(240, g => (w += 10 * g(), 800 + w));
  const a = run(c, 'dfaA1(white)'), b = run(c, 'dfaA1(walk)');
  assert.ok(a > 0.35 && a < 0.7, `white ${a}`); assert.ok(b > 1.3 && b < 1.7, `walk ${b}`);
  assert.strictEqual(run(c, 'dfaA1(white.slice(0, 30))'), null, 'too few beats');
});
test('RR artefacts are corrected and counted; the threshold needs a real crossing', c => {
  c.rr = noise(200, g => 700 + 20 * g()); c.rr[40] = 1400; c.rr[90] = 350;
  const C = run(c, 'rrClean(rr)');
  assert.ok(Math.abs(C.bad - 0.01) < 0.006, `bad ${C.bad}`); assert.ok(Math.abs(C.rr[40] - 700) < 60);
  c.win = noise(11, (g, i) => [i * 30, 1.25 - 0.01 * (110 + 5 * i - 100) + 0.02 * g(), 110 + 5 * i]);
  assert.ok(Math.abs(run(c, 'hrvThreshold(win).hr') - 150) <= 3);
  c.flat = noise(11, (g, i) => [i * 30, 0.95 + 0.02 * g(), 110 + 5 * i]);
  assert.strictEqual(run(c, 'hrvThreshold(flat)'), null, 'never crossed 0.75');
});
// Beats with a known breathing rhythm: RR = base + amp·sin(2π·rate·t) + noise.
function breathing(n, perMin, amp, base = 1000, jit = 6) { let t = 0; return noise(n, g => { const x = base + amp * Math.sin(2 * Math.PI * perMin / 60 * t) + jit * g(); t += x / 1000; return x; }); }
test('HRV engine: breathing rate is read from the beats, and the spectrum puts it in the right band', c => {
  c.rr = breathing(300, 15, 40);
  const m = run(c, 'hrvMetrics(rr)');
  assert.ok(Math.abs(m.br - 15) < 0.3, `breathing ${m.br}`);
  assert.ok(m.hf > 10 * m.lf, 'a 15/min rhythm is high-frequency power');
  assert.strictEqual(m.q, 100);
  assert.ok(Math.abs(m.sd1 - m.rmssd / Math.SQRT2) < 0.5, 'SD1 is RMSSD/√2');
  c.slow = breathing(300, 6, 220);
  const s = run(c, 'hrvMetrics(slow)');
  assert.ok(Math.abs(s.br - 6) < 0.3, `slow breathing ${s.br}`);
  assert.strictEqual(s.q, 100, 'big swings from slow breathing are real beats, not artefacts');
  assert.ok(s.lf > s.hf, '6/min sits in the low-frequency band');
  assert.strictEqual(run(c, 'hrvMetrics(rr.slice(0, 50)).lf'), undefined, 'no LF under two minutes');
});
test('HRV engine: missed, ectopic and out-of-range beats are corrected, and the result stays close to the truth', c => {
  c.rr = breathing(120, 12, 30);
  const truth = run(c, 'hrvMetrics(rr).rmssd');
  run(c, 'var bad = rr.slice(); bad.splice(50, 2, bad[50] + bad[51]); bad[80] *= 0.6; bad[81] *= 1.4; bad[100] = 120');
  const m = run(c, 'hrvMetrics(bad)');
  assert.ok(Math.abs(m.rmssd - truth) / truth < 0.06, `${m.rmssd} vs ${truth}`);
  assert.ok(m.kinds.missed === 1 && m.kinds.ectopic === 1 && m.kinds.range === 1, JSON.stringify(m.kinds));
  assert.ok(m.q < 100 && m.q > 90);
  assert.strictEqual(run(c, 'hrvMetrics([800, 810, 790])'), null, 'too few beats');
});
test('HRV engine: RSA per breath, the rhythm share at resonance, and a value read against your own history', c => {
  c.rr = breathing(240, 6, 150, 900, 3);
  const end = run(c, 'rr.reduce((a, b) => a + b, 0)');
  c.end = end;
  const R = run(c, 'rsaCycles(beatTimes(rr, end), 0, 10000)');
  assert.ok(R.n >= 15 && R.amp > 15, `RSA ${R.amp} over ${R.n}`);
  assert.ok(run(c, 'rhythmShare(rr, 0.1)') > 0.6, 'most of the power sits at the breathing rate');
  c.wh = breathing(240, 6, 0, 900, 30);
  assert.ok(run(c, 'rhythmShare(wh, 0.1)') < 0.2, 'not for noise');
  const v = run(c, 'versus(70, [60, 61, 62, 59, 60, 63, 61, 60])');
  assert.strictEqual(v.word, 'very high'); assert.strictEqual(v.rec, 'highest');
  assert.strictEqual(run(c, 'versus(60, [60, 61]).word'), null, 'no usual from two values');
});
test('deleted watch data stays deleted through a sync; typed values win; the day curve and night stages are kept', c => {
  const k = run(c, 'shift(todayKey(), -1)'), hd = Array.from({ length: 288 }, (_, i) => i < 100 ? 60 : 0);
  c.P = { days: { [k]: { st: 9000, rh: 58, wt: 90.2, hd, sl: { d: 60, l: 240, r: 90, w: 20, on: -60, seg: [[0, 30, 2], [30, 60, 3], [90, 20, 4], [999, 1, 9]] } } } };
  run(c, 'mergeSync(P)');
  assert.strictEqual(run(c, `S.hrd['${k}'].length`), 288);
  assert.deepStrictEqual(run(c, `S.sleepx['${k}'].seg`), [[0, 30, 2], [30, 60, 3], [90, 20, 4]], 'a bad stage is dropped');
  run(c, `delete S.rhr['${k}']; S.gone.rhr['${k}'] = 1; delete S.steps['${k}']; S.gone.steps['${k}'] = 1; mergeSync(P)`);
  assert.strictEqual(run(c, `S.rhr['${k}']`), undefined, 'deleted resting HR not refilled');
  assert.strictEqual(run(c, `S.steps['${k}']`), undefined);
  run(c, `setManual('steps', '${k}', 4321); mergeSync(P)`);
  assert.strictEqual(run(c, `S.steps['${k}']`), 4321, 'typing clears the deletion and wins over the watch');
  assert.strictEqual(run(c, `S.gone.steps['${k}']`), undefined);
  const again = run(c, 'JSON.stringify(sanitize(JSON.parse(JSON.stringify(S))))');
  assert.strictEqual(again, run(c, 'JSON.stringify(sanitize(JSON.parse(JSON.stringify(sanitize(JSON.parse(JSON.stringify(S)))))))'), 'idempotent with the new fields');
});
test('verdict: on a day without a morning check a very low night from the watch nudges, and a strap reading takes over', c => {
  const t = run(c, 'todayKey()');
  run(c, `for (let i = 1; i <= 30; i++) S.wx[shift('${t}', -i)] = { hv: i % 2 ? 40 : 65 }; S.wx['${t}'] = { hv: 25 }; S.sleep['${t}'] = 7.5;`);
  const R = run(c, 'readiness()');
  assert.strictEqual(R.level, 'care');
  assert.ok(/No morning check today/.test(R.why[0][1]));
  assert.deepStrictEqual(R.src, { strap: false, week: false, night: true });
  run(c, `S.hrv['${t}'] = { rmssd: 60, hr: 55 }; memo.clear();`);
  const R2 = run(c, 'readiness()');
  assert.strictEqual(R2.level, 'go', 'a strap reading today outranks the night');
  assert.strictEqual(R2.src.strap, true);
});
test('the breathing practice grows: three days at a length for the next, a missed day free, two weeks away one step back', c => {
  c.addEventListener = () => {};
  for (const f of ['feel.js', 'ui.js', 'lab.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), c, { filename: f });
  c.raw = seedV3(); run(c, 'S = sanitize(raw); S.lab = {}');
  const P = () => run(c, 'breathPath()');
  assert.deepStrictEqual(P(), { min: 2, got: 0, next: 3 }, 'it starts at two minutes');
  const on = (ago, dur) => run(c, `S.lab[shift(todayKey(), -${ago})] = [{ kind: 'breathe', t: Date.now() - ${ago} * 864e5, dur: ${dur}, pat: 'long', fe: 3 }]`);
  on(9, 120); on(7, 120);
  assert.deepStrictEqual(P(), { min: 2, got: 2, next: 3 }, 'a day missed between costs nothing');
  on(5, 60); assert.strictEqual(P().got, 2, 'half a session does not move it on');
  on(3, 118); assert.deepStrictEqual(P(), { min: 3, got: 0, next: 5 });
  run(c, `var L0 = S.lab; S.lab = Object.fromEntries(Object.entries(L0).map(([k, v]) => [shift(k, -20), v]))`);
  assert.strictEqual(P().min, 2, 'two weeks away eases it back one step');
  run(c, 'S.lab = L0'); assert.strictEqual(run(c, 'breathBest().p'), 'long', 'named once answered four times');
  run(c, `S.settings.brLen = 'set'; S.settings.brMin = 10`); assert.strictEqual(run(c, 'breathMin()'), 10, 'a length you set is kept');
  assert.strictEqual(run(c, `cleanLab({ kind: 'breathe', t: Date.now(), dur: 120, pat: 'sit', fe: 7 }).fe`), undefined);
});
test('Lab sessions: only known kinds and fields are kept, and a resonance result needs its rates', c => {
  c.L = [{ kind: 'breathe', t: Date.now(), dur: 300, pat: 'rf', rate: 6, rsa: 12.5, evil: '<b>' }, { kind: 'rf', t: Date.now(), seg: [[6, 10]], best: 6 }, { kind: 'nope', t: Date.now() },
    { kind: 'ortho', t: Date.now(), hrSup: 55, hrStd: 70, rmSup: 60, rmStd: 30 }];
  const r = run(c, 'L.map(cleanLab)');
  assert.deepStrictEqual(Object.keys(r[0]).sort(), ['dur', 'kind', 'pat', 'rate', 'rsa', 't']);
  assert.strictEqual(r[1], null, 'three rates at least'); assert.strictEqual(r[2], null); assert.ok(r[3]);
  c.cx = { t: Date.now(), dur: 900, avg: 140, max: 170, z: [0, 0, 900, 0], hr0: 165, hrr: 31 };
  assert.strictEqual(run(c, 'cleanCardio(cx).hrr'), 31, 'heart-rate recovery is kept with the session');
});
test('a strap session keeps its trace, α1 windows and threshold; a morning check keeps its beats', c => {
  c.cx = { t: Date.now(), kind: 'run', dur: 1800, avg: 140, max: 171, z: [10, 600, 900, 290], tr: [120, 0, 999, 131], a1: [[150, 1.02, 121], ['x'], [180, 0.7, 150]], vt1: 148 };
  const r = run(c, 'cleanCardio(cx)');
  assert.deepStrictEqual(r.tr, [120, 0, 0, 131]); assert.deepStrictEqual(r.a1, [[150, 1.02, 121], [180, 0.7, 150]]); assert.strictEqual(r.vt1, 148);
  c.hv = { rmssd: 52.1, hr: 58, q: 96, sd: 61, rr: [1000, 1010, 990, 5000].concat(Array(30).fill(1005)) };
  const h = run(c, 'cleanHrv(hv)');
  assert.strictEqual(h.rr.length, 33, 'an impossible beat is dropped'); assert.strictEqual(h.sd, 61);
});

// ---- Health Connect ----
test('a failed workout read never wipes the watch workouts already here', c => {
  const k = run(c, 'todayKey()'), s = Date.now() - 36e5;
  run(c, `S.ex['${k}'] = [cleanEx({ s: ${s}, e: ${s + 18e5}, k: 'Walk', src: 'Zepp', h: [] })]`);
  run(c, `mergeSync({ days: {}, ex: null, from: shift(todayKey(), -3) })`);
  assert.strictEqual(run(c, `S.ex['${k}'].length`), 1);
  run(c, `mergeSync({ days: {}, ex: [], from: shift(todayKey(), -3) })`);
  assert.strictEqual(run(c, `S.ex['${k}']`), undefined, 'an empty successful read does replace the range');
});
test('an openGym workout from Health Connect counts as a lifting day, with its routine name', c => {
  const k = run(c, 'shift(todayKey(), -1)'), s = Date.parse(k + 'T18:00');
  run(c, `S.ex['${k}'] = [cleanEx({ s: ${s}, e: ${s + 3e6}, k: 'Strength training', src: 'openGym', og: true, ti: 'Day B (Health)', h: [[120, 1800], [135, 1200]] })]; memo.clear()`);
  assert.ok(run(c, `liftedOn('${k}')`));
  assert.strictEqual(run(c, `sessions('${k}')[0].kind`), 'Day B (Health)');
  assert.ok(run(c, `liftHr('${k}').avg`) > 120);
});

// ---- recovery ----
test('the watch’s overnight HRV weighs a low week, never a single night, and only without a strap verdict', c => {
  for (let i = 1; i <= 30; i++) run(c, `S.wx[shift(todayKey(), -${i})] = { hv: ${i <= 6 ? 30 : 50 + (i % 3)}, br: 14 + ${(i % 2) * 0.2} }`);
  run(c, 'S.wx[todayKey()] = { hv: 30, br: 16.5 }; S.sleep[todayKey()] = 7.5; memo.clear()');
  const R = run(c, 'readiness()');
  assert.strictEqual(R.WH.state, 'low');
  assert.ok(R.why.some(w => w[2] === 'night' && /overnight HRV/.test(w[1])));
  assert.ok(R.why.some(w => /Breathing rate/.test(w[1])), 'breathing 2.4 above usual is flagged');
  assert.strictEqual(R.level, 'easy', 'a low watch week with breathing up in sleep: keep it easy');
  run(c, 'S.wx[todayKey()].br = 14.2; memo.clear()');
  const R2 = run(c, 'readiness()');
  assert.ok(!R2.why.some(w => /Breathing/.test(w[1])), 'a usual night is not flagged');
  assert.strictEqual(R2.level, 'care', 'a low watch week alone is "train, but listen", not "keep it easy"');
});
test('a strap used a week ago gives way to last night’s watch HRV; a paired but unused strap is not in use', c => {
  for (let i = 0; i <= 30; i++) run(c, `S.wx[shift(todayKey(), -${i})] = { hv: ${50 + (i % 3)} }`);
  for (let i = 6; i <= 30; i++) run(c, `S.hrv[shift(todayKey(), -${i})] = { rmssd: ${60 + (i % 4)}, hr: 55 }`);
  run(c, "S.meta.h9 = { id: 'x', name: 'H9' }; memo.clear()");
  assert.strictEqual(run(c, 'strapInUse()'), true, 'a check 6 days ago counts as in use');
  assert.ok(run(c, 'recoveryScore().parts').some(p => p.id === 'whrv'), 'last night’s watch reading, not the old strap average');
  run(c, `for (const d of Object.keys(S.hrv)) if (gapDays(d, todayKey()) < 10) delete S.hrv[d]; memo.clear()`);
  assert.strictEqual(run(c, 'strapInUse()'), false, 'paired long ago, no check in 10 days');
  run(c, 'S.hrv[todayKey()] = { rmssd: 61, hr: 55 }; memo.clear()');
  assert.ok(run(c, 'recoveryScore().parts').some(p => p.id === 'hrv'), 'a check this morning leads again');
});
test('HRV read with morning heart rate', c => {
  for (let i = 0; i < 35; i++) run(c, `S.hrv[shift(todayKey(), -${i})] = { rmssd: ${i < 5 ? 30 : 60 + (i % 4)}, hr: ${i < 5 ? 62 : 55} }`);
  run(c, 'memo.clear()');
  const R = run(c, 'readiness()');
  assert.strictEqual(R.V.state, 'low'); assert.ok(R.V.hrDelta > 3);
  assert.ok(/usual pattern/.test(R.why[0][1]));
});

// ---- the burn estimate ----
test('training energy follows the sessions actually done once there is a month of them', c => {
  run(c, "S.profile.days = 3; memo.clear()");
  const f0 = run(c, 'liveTargets().formula');
  run(c, "for (let i = 1; i <= 40; i += 7) S.lifts[shift(todayKey(), -i)] = { prog: 'hfb', day: 'A', ex: { 'leg-press': [[100, 10]] } }; memo.clear()");
  const T = run(c, 'liveTargets()');
  assert.strictEqual(T.perWk, 1, 'one a week in the last four');
  assert.ok(Math.round(f0 - T.formula) === Math.round(2 * 250 / 7), `${f0} → ${T.formula}`);
});

// ---- reminders ----
test('reminders skip what is already done today', c => {
  // The clock is held at noon, so the evening times are always still ahead (a run just before midnight once failed).
  const Real = c.Date, noon = new Real(); noon.setHours(12, 0, 0, 0);
  c.Date = class extends Real { constructor(...a) { super(...(a.length ? a : [noon.getTime()])); } static now() { return noon.getTime(); } };
  try {
  // No strap at all asks for no strap check: the watch's nights stand in for it. A strap that is paired is asked for even
  // when it has not been used for weeks, because a lapse is when the reminder helps most.
  run(c, "S.settings.remAm = '23:59'; S.settings.remPm = '23:58'");
  const tk = run(c, 'todayKey()');
  let it = run(c, 'remindItems()').filter(x => x.id.endsWith(tk));
  assert.deepStrictEqual(it.map(x => x.title).sort(), ['Food log', 'Weigh in']);
  run(c, "S.meta.h9 = { id: 'x', name: 'H9' }; memo.clear()");
  it = run(c, 'remindItems()').filter(x => x.id.endsWith(tk));
  assert.deepStrictEqual(it.map(x => x.title).sort(), ['Food log', 'Morning check']);
  run(c, "S.meta.h9.t = Date.now()");
  it = run(c, 'remindItems()').filter(x => x.id.endsWith(tk));
  assert.deepStrictEqual(it.map(x => x.title).sort(), ['Food log', 'Morning check']);
  run(c, "S.hrv[todayKey()] = { rmssd: 50, hr: 55 }; S.weights[todayKey()] = 90");
  it = run(c, 'remindItems()').filter(x => x.id.endsWith(tk));
  assert.deepStrictEqual(it.map(x => x.title), ['Food log']);
  assert.ok(run(c, 'remindItems()').length > 6, 'the week ahead is scheduled');
  } finally { c.Date = Real; }
});
test('cutting old data removes only what is older, in the groups chosen, and a snapshot undoes it', c => {
  c.raw = seedV3(); run(c, 'S = sanitize(raw); save()');
  const cut = run(c, 'shift(todayKey(), -20)');
  const dry = run(c, `prune('${cut}', ['food', 'activity'], true)`);
  const foodOld = run(c, `Object.keys(S.food).filter(k => k < '${cut}').length`), liftsBefore = run(c, 'Object.keys(S.lifts).length');
  assert.strictEqual(dry.n.food, foodOld);
  run(c, `snapshot('test'); prune('${cut}', ['food', 'activity'])`);
  assert.strictEqual(run(c, `Object.keys(S.food).filter(k => k < '${cut}').length`), 0);
  assert.strictEqual(run(c, `Object.keys(S.steps).filter(k => k < '${cut}').length`), 0);
  assert.strictEqual(run(c, 'Object.keys(S.lifts).length'), liftsBefore, 'training untouched');
  assert.ok(run(c, `Object.keys(S.food).length`) > 0, 'recent food kept');
  assert.ok(run(c, 'restoreSnapshot()'));
  assert.strictEqual(run(c, `Object.keys(S.food).filter(k => k < '${cut}').length`), foodOld);
});
test('a damaged main copy falls back to the backup instead of an empty app', c => {
  c.raw = seedV3(); run(c, "S = sanitize(raw); save(); localStorage.setItem(KEY + '.bak', localStorage.getItem(KEY)); localStorage.setItem(KEY, '{broken');");
  run(c, 'S = load()');
  assert.ok(run(c, 'Object.keys(S.lifts).length') > 0);
  assert.ok(run(c, 'loadNote').includes('backup'));
  assert.ok(run(c, "localStorage.getItem(KEY + '.corrupt')").startsWith('{broken'));
});
test('Halftone: real sessions come in, demonstration ones do not, Health days win', c => {
  const d = n => { const x = new Date(); x.setDate(x.getDate() - n); return run(c, `dk(new Date(${x.getTime()}))`); };
  const seedW = run(c, "HT_SEED.r");
  const demo = id => ({ w: seedW[id], sets: [{ r: 12, done: true }, { r: 12, done: true }, { r: 11, done: true }] });
  const log = {};
  log[d(40)] = { 'hack-squat': demo('hack-squat'), rdl: demo('rdl') };                       // the seed
  log[d(30)] = { 'hack-squat': { w: 95, sets: [{ r: 10, done: true }, { r: 9, done: true }, { r: 8, done: true }] } };
  log[d(20)] = { 'incline-db-press': { w: 24, sets: [{ r: 9, done: true }, { r: 8, done: false }] } };
  log[d(2)] = { rdl: { w: 80, sets: [{ r: 10, done: true }] } };
  c.ht = { app: 'halftone', v: 1, db: { users: { r: { name: 'R', log, hc: { [d(30)]: { wt: 92.3 } }, cardio: { [d(29)]: { id: 'bike', min: 25, at: Date.now() - 29 * 864e5 } } } } } };
  run(c, `S.lifts['${d(2)}'] = { prog: 'hfb', day: 'A', ex: { 'leg-press': [[100, 10]] } }`);
  const pr = run(c, 'halftoneProfiles(ht)');
  assert.strictEqual(pr.length, 1);
  assert.strictEqual(pr[0].conv.seeded, 1);
  assert.strictEqual(pr[0].conv.days, 3);
  c.conv = pr[0].conv;
  const got = run(c, 'halftoneMerge(conv)');
  assert.strictEqual(got.days, 2, 'the day already in Health is kept');
  assert.ok(run(c, `!!S.lifts['${d(2)}'].ex['leg-press'] && !S.lifts['${d(2)}'].ex.rdl`));
  assert.deepStrictEqual(run(c, `S.lifts['${d(20)}'].ex['incline-db-press']`), [[24, 9]], 'only completed sets');
  assert.strictEqual(run(c, `S.weights['${d(30)}']`), 92.3);
  assert.strictEqual(run(c, `S.cardio['${d(29)}'][0].kind`), 'cycle');
});
test('manual cardio counts by effort toward WHO minutes', c => {
  run(c, "S.cardio[todayKey()] = [cleanCardio({ t: Date.now(), kind: 'walk', dur: 1800, m: 1, eff: 'vig' })]; memo.clear()");
  assert.strictEqual(Math.round(run(c, 'activityWeek().who')), 60);
});
test('every food has a unique id, a known category, and calories that match its protein, carbs and fat', c => {
  const F = run(c, 'FOODS'), cats = new Set(run(c, 'CATS').map(x => x[0])), ids = new Set();
  for (const f of F) {
    assert.ok(!ids.has(f[0]), `duplicate ${f[0]}`); ids.add(f[0]);
    assert.ok(cats.has(f[8]), `${f[0]}: category ${f[8]}`);
    // Carbs are available carbohydrate; fibre adds 2 kcal/g (FAO), as it does on Indian labels and in IFCT.
    const e = 4 * f[4] + 4 * f[5] + 9 * f[6] + 2 * f[7];
    if (f[3] > 20) assert.ok(Math.abs(e - f[3]) / f[3] <= 0.15, `${f[0]}: ${f[3]} kcal vs ${e} from macros`);
  }
  const G = run(c, 'GRAMS');
  for (const [id, g] of Object.entries(G)) { assert.ok(ids.has(id), `GRAMS: unknown ${id}`); assert.ok(g > 0 && g <= 500, `GRAMS ${id}: ${g}`); }
  // Packaged, powder and raw panels: unique, known category, every panel internally consistent within a fifth (the
  // filter they were chosen by), and each serving exactly its panel scaled by the serving's weight.
  for (const f of run(c, 'PANEL_FOODS')) {
    assert.ok(!ids.has(f.id), `duplicate ${f.id}`); ids.add(f.id);
    assert.ok(cats.has(f.cat), `${f.id}: category ${f.cat}`);
    assert.ok(['label', 'brand', 'derived', 'ifct', 'usda'].includes(f.src) && f.ref, `${f.id}: source`);
    assert.ok(f.g > 0 && f.k > 0 && f.p >= 0, f.id);
    if (f.per) {
      const [k, p, cb, ft, fb] = f.per, e = 4 * p + 4 * cb + 9 * ft + 2 * fb;
      assert.ok(Math.abs(e - k) / Math.max(e, k) <= 0.2, `${f.id}: panel ${k} kcal vs ${Math.round(e)} from its macros`);
      assert.ok(Math.abs(f.k - k * f.g / 100) <= 0.5 && Math.abs(f.p - p * f.g / 100) <= 0.05 + 1e-9, `${f.id}: serving is not its panel scaled`);
    } else assert.ok(f.c == null && f.ft == null, `${f.id}: a maker-stated food must not invent carbs or fat`);
  }
  assert.strictEqual(run(c, 'allFoods().length'), ids.size);
  for (const [name, parts] of run(c, 'THALI')) for (const [id] of parts) assert.ok(ids.has(id), `${name}: ${id}`);
  for (const id of [...Object.values(run(c, 'USUAL')).flat(), ...run(c, 'GAP')]) assert.ok(ids.has(id), id);
});
test('every programme exercise exists and every rep range is sane', c => {
  for (const [p, P] of Object.entries(run(c, 'PROGRAMS'))) for (const [d, D] of Object.entries(P.days)) for (const l of D.lifts) {
    assert.ok(run(c, `!!EXD['${l[0]}']`), `${p}/${d}/${l[0]}`);
    assert.ok(l[1] >= 1 && l[1] <= 6 && l[2] < l[3], `${p}/${d}/${l[0]} range`);
  }
});

// ---- openGym ----
// An openGym backup in openGym's own shape (its state as auto-backup writes it): workouts of entries of sets.
function ogState(c, opts = {}) {
  const d = n => run(c, `shift(todayKey(), -${n})`), at = (n, h) => Date.parse(d(n) + `T${String(h).padStart(2, '0')}:00`);
  const sets = (w, reps, extra = {}) => reps.map(r => Object.assign({ w, r, done: true }, extra));
  return { d, state: {
    unit: opts.unit, routines: [], week: {},
    customEx: [{ id: 'c_mine', n: 'Sled push', bp: 'upper legs', custom: true }],
    workouts: [
      { id: 'w1', d: d(6), start: at(6, 18), end: at(6, 19), name: 'Day A (Health)', entries: [
        { id: '0739', sets: [{ w: 60, r: 10, done: true, warmup: true }, ...sets(120, [12, 11, 10]), { w: 120, r: 9, done: false }] },
        { id: '0352', sets: sets(22, [10, 10, 9]) },
        { id: '0463', sets: [{ w: 0, sec: 45, done: true }, { w: 0, sec: 40, done: true }] },
      ] },
      { id: 'w2', d: d(4), start: at(4, 7), end: at(4, 8), name: 'Push', entries: [
        { id: '0025', sets: sets(60, [8, 8, 7]) },
        { id: '2960', sets: [{ sides: { L: { w: 14, r: 10, done: true }, R: { w: 14, r: 9, done: true } }, w: 14, r: 19, done: true }] },
        { id: 'c_mine', sets: sets(40, [20]) },
      ] },
      { id: 'w3', d: d(4), start: at(4, 19), end: at(4, 20), name: 'Cardio', entries: [{ id: '2138', sets: [{ min: 25, speed: 20, done: true }] }] },
    ],
    bodyweight: [
      { d: d(6), w: 92.4, t: at(6, 7) },
      { d: d(4), ins: [{ id: 'a', at: '07:10', w: 92.1, src: 'health' }] },
      { d: d(2), ins: [{ id: 'b', at: '21:00', w: 92.6 }, { id: 'c', at: '07:00', w: 91.9 }] },
    ],
  } };
}
test('openGym: a backup comes in with Health’s own exercises, only completed work sets, holds, per-side sets and cardio', c => {
  const { d, state } = ogState(c);
  c.og = JSON.stringify(state);
  run(c, 'C = ogConvert(ogParse(og))');
  const L6 = run(c, `C.lifts['${d(6)}']`), L4 = run(c, `C.lifts['${d(4)}']`);
  assert.deepStrictEqual(L6.ex['leg-press'], [[120, 12], [120, 11], [120, 10]], 'no warm-up, no unticked set');
  assert.deepStrictEqual(L6.ex['db-bench'], [[22, 10], [22, 10], [22, 9]]);
  assert.deepStrictEqual(L6.ex.plank, [[0, 45], [0, 40]], 'a hold is logged in seconds');
  assert.deepStrictEqual([L6.prog, L6.day], ['hfb', 'A'], 'the routine Health sent is recognised by its name');
  assert.deepStrictEqual(L4.ex['og:0025'], [[60, 8], [60, 8], [60, 7]], 'an exercise from openGym’s library keeps its number');
  assert.deepStrictEqual(L4.ex['split-squat'], [[14, 10]], 'a per-side set counts one side');
  assert.deepStrictEqual(L4.ex['x:Sled push'], [[40, 20]], 'your own openGym exercise keeps its name');
  assert.ok(!L4.ex['og:2138'], 'cardio is not a lift');
  assert.strictEqual(run(c, `C.cardio['${d(4)}'][0].dur`), 1500);
  assert.strictEqual(run(c, `C.weights['${d(6)}']`), 92.4);
  assert.strictEqual(run(c, `C.weights['${d(4)}']`), undefined, 'a weigh-in openGym read from Health Connect is left to Health’s own sync');
  assert.strictEqual(run(c, `C.weights['${d(2)}']`), 91.9, 'the morning reading of the day');
  assert.strictEqual(run(c, "exName('og:0025')"), 'Barbell bench press');
});
test('openGym: weights in pounds arrive in kilograms', c => {
  const { d, state } = ogState(c, { unit: 'lb' });
  c.og = JSON.stringify(state);
  run(c, 'C = ogConvert(ogParse(og))');
  assert.strictEqual(run(c, `C.lifts['${d(6)}'].ex['leg-press'][0][0]`), 54.43);
  assert.strictEqual(run(c, `C.weights['${d(6)}']`), 41.9);
});
test('openGym: Health’s own days are never overwritten; openGym’s are updated, moved and kept with their shoulder reports', c => {
  const { d, state } = ogState(c);
  run(c, `S.lifts['${d(4)}'] = { prog: 'hfb', day: 'B', ex: { 'hip-thrust': [[80, 10]] } }; S.weights['${d(6)}'] = 93`);
  c.og = JSON.stringify(state);
  let got = run(c, 'ogMerge(ogConvert(ogParse(og)))');
  assert.deepStrictEqual([got.added, got.kept, got.updated], [1, 1, 0]);
  assert.deepStrictEqual(Object.keys(run(c, `S.lifts['${d(4)}'].ex`)), ['hip-thrust'], 'the day logged in Health is kept');
  assert.strictEqual(run(c, `S.weights['${d(6)}']`), 93, 'a weigh-in already here is kept');
  assert.strictEqual(run(c, `S.lifts['${d(6)}'].src`), 'og');
  // Reading the same file again changes nothing.
  got = run(c, 'ogMerge(ogConvert(ogParse(og)))');
  assert.deepStrictEqual([got.added, got.updated, got.removed, got.weights], [0, 0, 0, 0]);
  // A shoulder report made in Health on openGym's day survives openGym editing that day.
  run(c, `S.lifts['${d(6)}'].sx = { 'db-bench': 'niggle' }`);
  state.workouts[0].entries[1].sets[2].r = 10;
  c.og = JSON.stringify(state);
  got = run(c, 'ogMerge(ogConvert(ogParse(og)))');
  assert.strictEqual(got.updated, 1);
  assert.deepStrictEqual(run(c, `S.lifts['${d(6)}'].ex['db-bench'][2]`), [22, 10]);
  assert.strictEqual(run(c, `S.lifts['${d(6)}'].sx['db-bench']`), 'niggle');
  // Moved to another day in openGym, even to before anything else in the file: it leaves its old day here.
  state.workouts[0].d = d(8); state.workouts[0].start -= 2 * 864e5; state.workouts[0].end -= 2 * 864e5;
  c.og = JSON.stringify(state);
  got = run(c, 'ogMerge(ogConvert(ogParse(og)))');
  assert.deepStrictEqual([got.added, got.removed], [1, 1]);
  assert.ok(run(c, `!S.lifts['${d(6)}'] && S.lifts['${d(8)}'].src === 'og'`));
  // Deleted in openGym: gone here too. A day newer than anything in an older backup is left alone.
  run(c, `S.lifts['${d(1)}'] = cleanLift({ prog: 'hfb', day: 'B', ex: { 'leg-press': [[100, 10]] }, src: 'og', ow: ['w9'] })`);
  state.workouts.shift();
  c.og = JSON.stringify(state);
  got = run(c, 'ogMerge(ogConvert(ogParse(og)))');
  assert.deepStrictEqual([got.added, got.removed], [0, 1]);
  assert.ok(run(c, `!S.lifts['${d(8)}'] && !!S.lifts['${d(1)}']`));
  // Survives a save and reload.
  run(c, 'S = sanitize(JSON.parse(JSON.stringify(S)))');
  assert.deepStrictEqual(run(c, `S.lifts['${d(1)}'].ow`), ['w9']);
  assert.deepStrictEqual(run(c, `S.lifts['${d(4)}'].ex['hip-thrust']`), [[80, 10]]);
});
test('openGym: its sets count toward the muscle map, Health’s exercises and openGym’s alike', c => {
  const { state } = ogState(c);
  c.og = JSON.stringify(state);
  run(c, 'ogMerge(ogConvert(ogParse(og))); memo.clear()');
  const v = run(c, 'volume()');
  // Leg press: 3 sets, quads full. openGym's barbell bench (0025): 3 sets of chest. Split squat: 1 set of quads.
  assert.strictEqual(v.quads, 4); assert.strictEqual(v.chest, 3 + 3); assert.strictEqual(v.triceps, 1.5 + 1.5);
});
test('openGym: its spreadsheet export reads the same as its backup', c => {
  const { d } = ogState(c);
  const head = 'date,start_time,end_time,workout,workout_note,exercise,exercise_id,body_part,superset_id,set,set_type,side,weight,unit,reps,rpe,rir,distance_km,seconds,incline,note,set_note';
  const t = `${d(3)} 18:00`, row = (...a) => [d(3), t, '', 'Day A (Health)', '"felt good, strong"', ...a].join(',');
  c.csv = '﻿' + [head,
    row('Sled 45° Leg Press', '0739', 'upper legs', '', 1, 'warmup', '', 60, 'kg', 10, '', '', '', '', '', '', ''),
    row('Sled 45° Leg Press', '0739', 'upper legs', '', 2, 'normal', '', 120, 'kg', 12, '', '', '', '', '', '', ''),
    row('Sled 45° Leg Press', '0739', 'upper legs', '', 2, 'drop', '', 90, 'kg', 8, '', '', '', '', '', '', ''),
    row('"Split squat, ""deep"""', '2960', 'upper legs', '', 1, 'normal', 'L', 14, 'kg', 10, '', '', '', '', '', '', ''),
    row('"Split squat, ""deep"""', '2960', 'upper legs', '', 1, 'normal', 'R', 16, 'kg', 9, '', '', '', '', '', '', ''),
    row('Front Plank', '0463', 'waist', '', 1, 'normal', '', 0, 'kg', '', '', '', '', 50, '', '', ''),
    row('Treadmill', 'c_tm', 'cardio', '', 1, 'normal', '', '', 'kg', '', '', '', 3.2, 1800, 1, '', ''),
  ].join('\r\n') + '\r\n';
  run(c, 'C = ogConvert(ogParse(csv))');
  const L = run(c, `C.lifts['${d(3)}']`);
  assert.deepStrictEqual(L.ex['leg-press'], [[120, 12]], 'warm-ups and drops left out');
  assert.deepStrictEqual(L.ex['split-squat'], [[16, 10]], 'left and right are one set');
  assert.deepStrictEqual(L.ex.plank, [[0, 50]]);
  assert.strictEqual(L.day, 'A');
  assert.strictEqual(run(c, `C.cardio['${d(3)}'][0].dur`), 1800);
  assert.strictEqual(run(c, `C.cardio['${d(3)}'][0].kind`), 'walk');
});
test('openGym: other files are told apart', c => {
  c.hb = JSON.stringify(run(c, 'S'));
  assert.strictEqual(run(c, 'ogParse(hb)'), null, 'a Health backup');
  assert.strictEqual(run(c, `ogParse('{"app":"halftone","db":{"users":{}}}')`), null, 'a Halftone backup');
  assert.ok(run(c, `ogParse('{"opengym_plan":1,"routines":[]}').error`).includes('plan file'), 'an openGym plan file says what it is');
  assert.strictEqual(run(c, "ogParse('date,steps\\n2026-01-01,5000')"), null, 'a Zepp spreadsheet');
});
test('openGym plan file: Health’s plan as it stands for you, in openGym’s format', c => {
  run(c, "S.profile.shoulder = true; S.profile.equip = 'gym'; S.settings.prog = 'ppl6'; memo.clear()");
  const P = run(c, 'ogPlan()');
  assert.strictEqual(P.opengym_plan, 1); assert.strictEqual(P.unit, 'kg');
  assert.strictEqual(P.routines.length, 6);
  assert.deepStrictEqual(Object.keys(P.week).map(Number).sort(), [1, 2, 3, 4, 5, 6], 'six weekdays');
  assert.ok(P.routines.every(r => r.name.endsWith('(Health)')));
  const all = P.routines.flatMap(r => r.ex), custom = new Set(P.customEx.map(x => x.id));
  for (const e of all) {
    assert.ok(/^\d{4,5}$/.test(e.id) || custom.has(e.id), `exercise ${e.id} must be openGym’s or travel with the file`);
    assert.ok(e.sets >= 1 && e.restSec > 0);
    if (e.mode === 'time') assert.ok(e.sec > 0 && e.prog === 'time');
    else assert.ok(e.prog === 'double' && e.repsMin < e.reps, 'a rep range under double progression');
  }
  assert.ok(!all.some(e => e.id === run(c, "OG_OF['cable-fly']")), 'shoulder care: no flyes');
  assert.ok(all.some(e => e.note && e.note.includes('shoulder height')), 'the shoulder cue travels as a note');
  // Every Health exercise has an openGym number, except the floor press, which travels as your own exercise.
  assert.deepStrictEqual(run(c, 'Object.keys(EXD).filter(id => !OG_OF[id])'), ['db-floor-press']);
  // At home the machine chest press becomes the floor press (the full-body plan keeps its dumbbell bench).
  run(c, "S.profile.equip = 'home'; S.settings.prog = 'fb3'; memo.clear()");
  const H = run(c, 'ogPlan()');
  assert.deepStrictEqual(H.customEx.map(x => x.id), ['health-db-floor-press'], 'home kit brings the floor press along');
  assert.ok(H.routines[1].ex.some(e => e.id === 'health-db-floor-press' && e.note.includes('Machine chest press')), 'and says what it replaces');
  const fp = H.customEx[0];
  assert.ok(fp.n && fp.bp === 'chest' && fp.eq === 'dumbbell' && fp.primaries.includes('chest'));
});
test('openGym plan file: backups from the catalogue, a warm-up ramp, and the rotation block', c => {
  run(c, "S.profile.shoulder = true; S.profile.equip = 'gym'; S.settings.prog = 'hfb'; memo.clear()");
  const P = run(c, 'ogPlan()'), subs = run(c, 'OG_SUBS'), ofv = new Set(Object.values(run(c, 'OG_OF')));
  for (const r of P.routines) {
    assert.ok(r.ex.filter(e => e.warmup === 'auto').length === 1, `${r.name}: one warm-up ramp, on the first big lift`);
    for (const e of r.ex) {
      assert.ok(e.subs && e.subs.length >= 1 && e.subs.length <= 3, `${e.id} has backups`);
      assert.ok(!e.subs.includes(e.id));
    }
  }
  const B = P.programmes[0];
  assert.strictEqual(P.programme_fmt, 1);
  assert.deepStrictEqual(B.sequence, P.routines.map(r => r.id), 'a rotation over the routines');
  assert.strictEqual(B.weeks.length, 8); assert.ok(B.weeks.every(w => w.rpe === 8 && !w.deload), 'RPE 8 and no planned deload');
  // Every backup is a real openGym number for the same main muscle group; holds only stand in for holds.
  for (const [id, list] of Object.entries(subs)) {
    const ex = run(c, `EXD['${id}']`), prim = Object.keys(ex.hits).find(m => ex.hits[m] === 1), grp = run(c, `MUS['${prim}'][2]`);
    for (const x of list) {
      const n = x.replace('*', ''), og = run(c, `ogx('${n}')`);
      assert.ok(og || ofv.has(n), `${id}: ${n} unknown`);
      if (!og) continue;
      // The same main group at full credit, or the exercise's own main muscle on the way (a shoulder-safe incline press for a landmine press).
      assert.ok(og.hits[prim] > 0 || Object.keys(og.hits).some(m => og.hits[m] === 1 && run(c, `MUS['${m}'][2]`) === grp), `${id}: ${n} (${og.n}) trains another group`);
      assert.strictEqual(og.kind === 'h', ex.unit === 's', `${id}: ${n} hold mismatch`);
    }
  }
  assert.deepStrictEqual(run(c, 'Object.keys(EXD).filter(id => !OG_SUBS[id])'), [], 'every exercise has backups');
  // At home, only backups that need no gym kit go along.
  run(c, "S.profile.equip = 'home'; memo.clear()");
  const home = new Set(Object.values(subs).flat().filter(x => x.endsWith('*')).map(x => x.slice(0, -1)));
  for (const e of run(c, 'ogPlan()').routines.flatMap(r => r.ex)) for (const x of e.subs || []) assert.ok(home.has(x), `${x} is not home kit`);
});
test('openGym plan file: the next loads come from Health’s progression, and a changed plan is noticed', c => {
  run(c, "S.lifts[shift(todayKey(), -2)] = { prog: 'hfb', day: 'A', ex: { 'leg-press': [[100, 12], [100, 12], [100, 12]] } }; memo.clear()");
  const slot = run(c, "ogPlan().routines[0].ex.find(e => e.id === OG_OF['leg-press'])");
  assert.strictEqual(slot.weight, 102.5); assert.strictEqual(slot.repsMin, 8); assert.strictEqual(slot.reps, 12); assert.strictEqual(slot.inc, 2.5);
  run(c, 'S.meta.ogplan = { sig: ogPlanSig(), at: todayKey() }; memo.clear()');
  assert.strictEqual(run(c, 'ogPlanStale()'), false);
  run(c, "S.lifts[shift(todayKey(), -1)] = { prog: 'hfb', day: 'B', ex: { 'leg-press': [[105, 8]] } }; memo.clear()");
  assert.strictEqual(run(c, 'ogPlanStale()'), false, 'new loads alone do not need a new file');
  run(c, "S.settings.prog = 'ul4'; memo.clear()");
  assert.strictEqual(run(c, 'ogPlanStale()'), true, 'a new programme does');
});
test('openGym round trip: a session trained from Health’s plan comes back as the same day with Health’s exercises', c => {
  run(c, "S.profile.shoulder = true; S.settings.prog = 'ul4'; memo.clear()");
  const P = run(c, 'ogPlan()'), r = P.routines[2], k = run(c, 'shift(todayKey(), -1)');
  const w = { id: 'w', d: k, start: Date.parse(k + 'T18:00'), name: r.name, entries: r.ex.map(e => ({ id: e.id, sets: [{ w: e.weight || 10, r: e.reps || 0, sec: e.sec, done: true }] })) };
  c.og = JSON.stringify({ workouts: [w], routines: [], bodyweight: [] });
  run(c, 'ogMerge(ogConvert(ogParse(og))); memo.clear()');
  const L = run(c, `S.lifts['${k}']`);
  assert.deepStrictEqual([L.prog, L.day], ['ul4', 'UB']);
  const want = run(c, `sessionPlan('${k}', 'UB').lifts.map(l => l.id)`);
  assert.deepStrictEqual(Object.keys(L.ex).sort(), [...want].sort(), 'every exercise maps back to Health’s own');
  assert.strictEqual(run(c, 'nextDay(shift(todayKey(), 1))'), 'LB', 'the rotation carries on from it');
});

// ---- the energy model and the insights engine ----
test('energy model: learns a burn far from the formula, and its interval narrows with data', c => {
  // 60 days: someone who truly burns 2,300 kcal, eats 1,800 on logged days, weighs in daily with ±0.5 kg of water noise.
  run(c, `S = sanitize({ profile: { sex: 'm', dob: '1995-01-01', h: 180, w0: 95, waist0: 104, days: 3 } });
    let r = 11; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
    let w = 95; for (let n = 60; n >= 0; n--) { const k = shift(todayKey(), -n);
      S.weights[k] = Math.round((w + (rnd() - 0.5) * 1.6) * 10) / 10; S.steps[k] = 6000;
      if (n > 0 && n % 4 !== 0) S.food[k] = [{ id: 'q' + n, n: 'Meal', u: 'entry', k: 1800, p: 120, fb: 25, q: 1, m: 'lunch' }, { id: 'r' + n, n: 'Meal', u: 'entry', k: 0.01, p: 0, fb: 0, q: 1, m: 'dinner' }];
      S.full[k] = n % 4 !== 0;
      w -= 500 / rhoOf(w, bodyFat().pct).rho; }
    memo.clear();`);
  const M = run(c, 'energyModel()'), early = run(c, `energyModel(shift(todayKey(), -45))`);
  assert.ok(Math.abs(M.E - 2300) < 200, `learned ${Math.round(M.E)} kcal against a true 2,300`);
  assert.ok(M.lo < 2300 && M.hi > 2300, `the 95% interval ${Math.round(M.lo)}–${Math.round(M.hi)} holds the truth`);
  assert.ok(M.sd < early.sd * 0.8, `interval narrowed: ${Math.round(early.sd)} → ${Math.round(M.sd)}`);
  assert.ok(M.formula > 2500, 'the formula alone would have been well off');
  assert.ok(M.rho > 6000 && M.rho < 8500, `energy in a kg of change ${Math.round(M.rho)}`);
  assert.ok(run(c, 'targets().trust') > 0.5, 'the target leans on the learned burn');
});
test('energy model: a missing log adds uncertainty, not bias; a wild weigh-in barely moves it', c => {
  run(c, `S = sanitize({}); for (let n = 40; n >= 0; n--) { const k = shift(todayKey(), -n); S.weights[k] = 90 - (40 - n) * 0.05; } memo.clear();`);
  const a = run(c, 'energyModel()');
  run(c, `S.weights[shift(todayKey(), -1)] = 96; memo.clear();`);
  const b = run(c, 'energyModel()');
  assert.ok(Math.abs(b.W - a.W) < 0.6, `trend weight moved ${r(b.W - a.W)} kg for a 6 kg typo`);
  assert.strictEqual(a.conf, 'calibrating', 'no food log: still calibrating, never confident');
  function r(x) { return Math.round(x * 100) / 100; }
});
test('links: detrending stops two things that drift together from looking linked', c => {
  // HRV rises and sleep rises over 90 days, but day to day they are independent noise.
  run(c, `S = sanitize({}); let r = 5; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
    for (let n = 90; n >= 0; n--) { const k = shift(todayKey(), -n), t = (90 - n) / 90;
      S.sleep[k] = Math.round((6 + t * 1.5 + (rnd() - 0.5) * 1.2) * 10) / 10; S.hrv[k] = { rmssd: 35 + t * 15 + (rnd() - 0.5) * 8, hr: 60, q: 95 }; } memo.clear();`);
  const raw = run(c, `pearson(range(90).filter(k => S.sleep[k] != null && S.hrv[k]).map(k => [S.sleep[k], Math.log(S.hrv[k].rmssd)]))`);
  const L = run(c, `linkRead(LINKS.find(l => l.id === 'sl-hrv'))`);
  assert.ok(raw > 0.4, `raw correlation is spuriously strong (${raw.toFixed(2)})`);
  assert.notStrictEqual(L.status, 'clear', `detrended: ${L.status}, r ${L.r && L.r.toFixed(2)}`);
});
test('links: a real day-to-day effect is found, in units, with an interval', c => {
  // Each extra hour of sleep adds 8% HRV the next morning, on top of noise.
  run(c, `S = sanitize({}); let r = 9; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
    for (let n = 70; n >= 0; n--) { const k = shift(todayKey(), -n), sl = 7 + (rnd() - 0.5) * 2.4;
      S.sleep[k] = Math.round(sl * 10) / 10; S.hrv[k] = { rmssd: 45 * Math.exp(0.077 * (sl - 7) + (rnd() - 0.5) * 0.12), hr: 60, q: 95 }; } memo.clear();`);
  const L = run(c, `linkRead(LINKS.find(l => l.id === 'sl-hrv'))`);
  assert.strictEqual(L.status, 'clear');
  assert.ok(L.elo < 8 && L.ehi > 8 && L.eff > 4 && L.eff < 12, `effect ${L.eff.toFixed(1)}% (${L.elo.toFixed(1)} to ${L.ehi.toFixed(1)})`);
  assert.ok(L.agrees, 'in the direction the research expects');
});
test('sleep regularity index: identical nights score 100, shifted nights score lower', c => {
  run(c, `S = sanitize({}); for (let n = 14; n >= 0; n--) { const k = shift(todayKey(), -n); S.sleep[k] = 7.5; S.sleepx[k] = { d: 80, l: 250, r: 100, w: 20, on: -30 }; } memo.clear();`);
  assert.strictEqual(Math.round(run(c, 'sri().v')), 100);
  // Alternate nights two hours later: half the pairs lose 2 h at each end, 240 of 1,440 minutes.
  run(c, `for (let n = 14; n >= 0; n -= 2) S.sleepx[shift(todayKey(), -n)].on = 90; memo.clear();`);
  const v = run(c, 'sri().v');
  assert.ok(Math.abs(v - (-100 + 200 * (1440 - 240) / 1440)) < 1, `SRI ${v}`);
});
test('late phone use: a night is cleaned to 32 steps, and heavier nights are compared with lighter ones only from 14', c => {
  run(c, 'S = sanitize({}); var SCRUB = {}, PRESS = {}, SWIPE = {};');
  for (const f of ['ui.js', 'view-watch.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), c, { filename: f });
  if (!run(c, 'typeof scrLink')?.startsWith('f')) vm.runInContext(fs.readFileSync(path.join(root, 'view-recovery.js'), 'utf8'), c, { filename: 'view-recovery.js' });
  assert.strictEqual(run(c, 'cleanScr({ b: [1, 2] })'), null);
  assert.strictEqual(run(c, 'JSON.stringify(cleanScr({ b: Array(32).fill(12.4), a: { Instagram: 40.4, x: -3 } }))'), JSON.stringify({ b: Array(32).fill(12), a: { Instagram: 40 } }));
  // 20 nights: on heavy nights (an hour on the phone after 10) sleep starts 45 minutes later.
  run(c, `for (let n = 1; n <= 20; n++) { const k = shift(todayKey(), -n), heavy = n % 2; S.scr[k] = cleanScr({ b: Array(32).fill(0).map((_, i) => i >= 8 && i < 12 && heavy ? 15 : 0), a: {} }); S.sleepx[k] = { d: 80, l: 250, r: 100, w: 20, on: (heavy ? 15 : -30) + (n % 3) }; }`);
  const L = run(c, 'scrLink()');
  assert.deepStrictEqual([L.n, L.hi, L.lo], [20, 10, 10]);
  assert.ok(L.on.clear && Math.abs(L.on.d - 45) < 3, `later by ${L.on.d}`);
  assert.strictEqual(L.hv, null, 'no overnight HRV, no comparison');
  run(c, `for (const k of Object.keys(S.scr).slice(0, 8)) delete S.scr[k];`);
  assert.strictEqual(run(c, 'scrLink()').on, undefined, 'under 14 nights: no comparison');
});
test('recovery number sits inside the zone the verdict chose', c => {
  c.raw = seedV3(); run(c, 'S = sanitize(raw); memo.clear()');
  const R = run(c, 'recoveryScore(shift(todayKey(), -1))'), lv = R.level;
  if (R.score != null) {
    const [lo, hi] = { easy: [1, 33], care: [34, 66], go: [67, 99] }[lv];
    assert.ok(R.score >= lo && R.score <= hi, `${lv}: ${R.score}`);
  }
  assert.ok(R.parts.length >= 1);
});

// ---- the Zepp export as it arrives: a zip, locked or not ----
// Fixtures in test/fixtures: one synthetic Zepp-style export (500 days of activity and sleep, 3 days of heart rate,
// weekly scale readings, a user profile and a workout list), packed plain, with the traditional PKWARE lock (and
// trailing data descriptors), and with WinZip AES-256. Password: Zepp-4821.
function zipBox(c) {
  Object.assign(c, { TextEncoder, TextDecoder, TextDecoderStream, Blob, DecompressionStream, crypto: globalThis.crypto, Uint8Array, DataView, Promise, BigInt });
  c.document.addEventListener = () => {};
  c.countDays = days => { const n = { steps: 0, sleep: 0, hr: 0 }; for (const d of Object.values(days)) { if (d.st != null) n.steps++; if (d.sl) n.sleep++; if (d.rp != null) n.hr++; } return n; };
  for (const f of ['zip.js', 'watch.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), c, { filename: f });
  return f => new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures', f)));
}
const zipKinds = async (c, u8, pw) => { c.u8 = u8; c.pw = pw; const r = await vm.runInContext('zipParse(u8, pw).then(({ found, other }) => ({ g: watchGroup(found).map(x => [x.kind, Object.keys(x.P.days).length]), other: other.length, sample: watchGroup(found) }))', c); return JSON.parse(JSON.stringify(r)); };
test('AES, as the zip reader runs it, matches the FIPS-197 test vectors for 128 and 256-bit keys', c => {
  zipBox(c);
  const hex = h => Uint8Array.from(h.match(/../g).map(x => parseInt(x, 16))), out = (k, p) => Buffer.from(vm.runInContext(`ZIP_AES.block(ZIP_AES.expand(k), p)`, Object.assign(c, { k: hex(k), p: hex(p) }))).toString('hex');
  assert.strictEqual(out('000102030405060708090a0b0c0d0e0f', '00112233445566778899aabbccddeeff'), '69c4e0d86a7b0430d8cdb78070b4c55a');
  assert.strictEqual(out('000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f', '00112233445566778899aabbccddeeff'), '8ea2b7ca516745bfeafc49904b496089');
});
test('fitness: the HUNT equation, worked by hand, from four weeks of resting heart rate, waist and sessions', c => {
  c.raw = seedV3(); run(c, 'S = sanitize(raw); memo.clear()');
  const F = run(c, 'fitness()');
  assert.ok(F.v != null, 'estimated');
  const hand = 100.27 - 0.296 * F.age + 0.226 * F.P.pa - 0.369 * F.waist - 0.155 * F.rhr;
  assert.ok(Math.abs(F.v - hand) < 1e-9, `${F.v} vs ${hand}`);
  assert.ok(Math.abs(F.hi - F.v - 1.96 * 5.70) < 1e-9 && F.mets > 0);
  assert.ok([0, 2.5, 1, 5].includes(F.P.f) && [1, 5, 10].includes(F.P.i) && [0.1, 0.38, 0.75, 1].includes(F.P.d), JSON.stringify(F.P));
  for (const l of F.levers) assert.ok(l.dv > 0 && l.rr < 1 && l.rr > 0.5, JSON.stringify(l));
  // A woman of the same build uses the women's equation, which runs lower.
  run(c, "S.profile.sex = 'f'; memo.clear()");
  assert.ok(run(c, 'fitness().v') < F.v);
  // No resting heart rate at all: no estimate, and it says what it needs.
  run(c, 'S.hrv = {}; S.rhr = {}; memo.clear()');
  assert.deepStrictEqual([run(c, 'fitness().v'), run(c, 'fitness().need')], [null, 'rhr']);
});
test('steps against the Paluch curve: exact at each quartile, flat past the ends, never rising with more steps', c => {
  assert.strictEqual(run(c, 'stepsHR(3553)'), 1); assert.strictEqual(run(c, 'stepsHR(5801)'), 0.60);
  assert.strictEqual(run(c, 'stepsHR(10901)'), 0.47); assert.strictEqual(run(c, 'stepsHR(20000)'), 0.47); assert.strictEqual(run(c, 'stepsHR(500)'), 1);
  let prev = 2; for (let st = 1000; st <= 15000; st += 250) { const h = run(c, `stepsHR(${st})`); assert.ok(h <= prev + 1e-12, `${st}`); prev = h; }
});
test('social jetlag: weekend nights planted two hours later are found as two hours; even weeks as none', c => {
  run(c, `S = sanitize({}); for (let i = 0; i < 42; i++) { const k = shift(todayKey(), -i), wd = new Date(k + 'T12:00').getDay(); S.sleep[k] = 7.5;
    S.sleepx[k] = { d: 80, l: 250, r: 100, w: 20, on: (wd === 0 || wd === 6) ? 60 : -60 }; } memo.clear()`);
  const J = run(c, 'socialJetlag()');
  assert.ok(Math.abs(J.v - 2) < 1e-9 && J.later, JSON.stringify(J));
  run(c, `for (const k in S.sleepx) S.sleepx[k].on = -30; memo.clear()`);
  assert.ok(run(c, 'socialJetlag().v') < 1e-9);
});
test('the slope interval: covers the true rate on noisy weigh-ins about 95% of the time, and narrows with more of them', c => {
  let r = 11; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647, gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  let hit = 0, w10 = 0, w40 = 0; const N = 300;
  for (let t = 0; t < N; t++) {
    const mk = n => Array.from({ length: n }, (_, i) => [i, 90 - 0.1 * i + 0.6 * gauss()]);
    c.pts = mk(21); const a = run(c, 'theilSenCI(pts)'); if (a.lo <= -0.1 && a.hi >= -0.1) hit++;
    w10 += a.hi - a.lo; c.pts = mk(60); const b = run(c, 'theilSenCI(pts)'); w40 += b.hi - b.lo;
  }
  assert.ok(hit / N > 0.9 && hit / N <= 1, `coverage ${hit / N}`);
  assert.ok(w40 < w10 * 0.6, `width ${w10 / N} vs ${w40 / N}`);
});
test('the long game: every marker is graded from 0 to 2 or not yet read, on full data and on none', c => {
  c.raw = seedV3(); run(c, 'S = sanitize(raw); memo.clear()');
  for (const st of [run(c, 'markers().map(m => m.st)'), (run(c, 'S = sanitize({}); memo.clear()'), run(c, 'markers().map(m => m.st)'))])
    for (const v of st) assert.ok(v === null || [0, 1, 2].includes(v), String(v));
  // With no data at all nothing is graded: no lifting log, no heart-rate session and no tape reading is never a red zero.
  assert.deepStrictEqual(run(c, 'markers().map(m => m.id)').filter(id => ['str', 'aer', 'whtr'].includes(id)), [], 'nothing graded from no records');
  run(c, 'S = sanitize(raw); memo.clear()');
  assert.ok(run(c, 'markers().length') >= 3, 'on real data the markers show');
});
atest('a Zepp zip, unlocked: each kind is recognised by its columns, and the profile and workouts are left aside', async c => {
  const fx = zipBox(c), r = await zipKinds(c, fx('zepp-plain.zip'), null);
  assert.deepStrictEqual(Object.fromEntries(r.g), { steps: 500, sleep: 500, 'heart rate': 3, weight: 72 });
  assert.strictEqual(r.other, 2, 'the user profile and the workout list are not mistaken for data');
  const sl = r.sample.find(x => x.kind === 'sleep').P.days['2026-11-20'].sl, st = r.sample.find(x => x.kind === 'steps').P.days;
  assert.ok(sl.d > 0 && sl.l > 0 && sl.r > 0 && sl.on < 0 && sl.bed > 300, JSON.stringify(sl));
  assert.ok(Object.values(st).every(d => d.st >= 3000), 'the byte-order mark on the first file does not lose its first column');
  const w = r.sample.find(x => x.kind === 'weight').P.days;
  assert.ok(Object.values(w).every(d => d.wt > 90 && d.bf > 25), 'weight and body fat from the scale');
});
atest('a Zepp zip with the traditional lock: the right password opens it, a wrong one is said to be wrong', async c => {
  const fx = zipBox(c), u8 = fx('zepp-zipcrypto.zip');
  assert.ok(JSON.parse(JSON.stringify(vm.runInContext('zipEntries(u8)', Object.assign(c, { u8 })))).filter(e => /csv$/.test(e.name)).every(e => e.encrypted && e.flags & 8), 'locked, with trailing sizes');
  await assert.rejects(zipKinds(c, u8, 'zepp-4821'), e => e.code === 'password');
  const r = await zipKinds(c, u8, 'Zepp-4821');
  assert.deepStrictEqual(Object.fromEntries(r.g), { steps: 500, sleep: 500, 'heart rate': 3, weight: 72 });
});
atest('a Zepp zip with AES-256: the right password opens it, a wrong one is said to be wrong', async c => {
  const fx = zipBox(c), u8 = fx('zepp-aes.zip');
  assert.ok(JSON.parse(JSON.stringify(vm.runInContext('zipEntries(u8)', Object.assign(c, { u8 })))).some(e => e.method === 99 && e.aes?.strength === 3), 'AES-256');
  await assert.rejects(zipKinds(c, u8, 'Zepp-4822'), e => e.code === 'password');
  const plain = await zipKinds(c, fx('zepp-plain.zip'), null), r = await zipKinds(c, u8, 'Zepp-4821');
  assert.deepStrictEqual(r.sample, plain.sample, 'exactly the same as the unlocked export');
});
atest('importing 500 days goes in whole, keeps what you typed, and can be undone', async c => {
  const fx = zipBox(c);
  c.render = () => {}; c.buzz = () => {}; c.toast = () => {};
  const k = '2026-06-04';
  run(c, `S = sanitize({}); setManual('weights', '${k}', 88.8);`);
  c.u8 = fx('zepp-plain.zip');
  await vm.runInContext('zipParse(u8, null).then(({ found }) => { watchPreview = watchGroup(found); watchAct("wsave"); })', c);
  const days = run(c, `({ steps: Object.keys(S.steps).length, sleep: Object.keys(S.sleepx).length, w: S.weights['${k}'], wn: Object.keys(S.weights).length, bf: Object.keys(S.wx).filter(d => S.wx[d].bf).length })`);
  assert.ok(days.steps >= 499 && days.sleep >= 499, `all of it, not the first 400 days: ${JSON.stringify(days)}`);
  assert.strictEqual(days.w, 88.8, 'a weight you typed is not overwritten by the scale');
  assert.ok(days.wn >= 70 && days.bf >= 70);
  run(c, 'restoreSnapshot()');
  assert.strictEqual(run(c, 'Object.keys(S.steps).length'), 0, 'undo takes it all out again');
});

// ---- a Health Connect backup: the zip Android writes, with one SQLite database inside ----
// Fixture: test/fixtures/hc-backup.zip, made by test/make-hc-fixture.py with Android's own table definitions and
// 120 made-up days (a watch, a phone, a chest strap, openGym, and this app itself writing to Health Connect).
function hcBox(c) {
  const fx = zipBox(c);
  for (const f of ['sqlite.js', 'hcbackup.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), c, { filename: f });
  c.u8 = fx('hc-backup.zip');
  // The fixture's days end on 30 June 2026: today is the day after, so the newest days count as recent.
  run(c, "todayKey = () => '2026-07-01'");
  return fx;
}
const hcRead = async c => JSON.parse(JSON.stringify(await vm.runInContext(`(async () => { const e = zipEntries(u8).find(e => /health_connect_export\\.db$/.test(e.name));
  const raw = await zipBytes(u8, e, null); db = sqliteOpen(raw); db.raw = raw; return hcBackup(db); })()`, c)));
atest('the database reader gives every row of every table, as SQLite itself does: long rows, computed columns, the rowid', async c => {
  hcBox(c);
  await hcRead(c);
  const n = run(c, 'Object.fromEntries(Object.keys(db.tables).filter(t => !/^sqlite_/.test(t)).sort().map(t => [t, db.each(t, () => {})]))');
  // The counts Python's sqlite3 gives for the same file.
  assert.deepStrictEqual(n, { active_calories_burned_record_table: 240, application_info_table: 6, body_fat_record_table: 18, distance_record_table: 119,
    exercise_session_record_table: 152, heart_rate_record_series_table: 16540, heart_rate_record_table: 61, heart_rate_variability_rmssd_record_table: 240,
    oxygen_saturation_record_table: 60, respiratory_rate_record_table: 120, resting_heart_rate_record_table: 148, sleep_session_record_table: 161,
    sleep_stages_table: 1080, steps_record_table: 597, total_calories_burned_record_table: 120, vo2_max_record_table: 8, weight_record_table: 36 });
  assert.deepStrictEqual(run(c, '(() => { let a = 0, b = 0; db.each("heart_rate_record_series_table", r => { a += r.beats_per_minute; b += r.epoch_millis % 1000003; }); return [a, b]; })()'), [1625770, 8311788447], 'every value, not only every row');
  const icon = run(c, '(() => { let x; db.each("application_info_table", r => { if (r.row_id === 1) x = [r.app_icon.length, Array.from(r.app_icon.subarray(8989, 8999), b => b.toString(16).padStart(2, "0")).join("").toUpperCase()]; }); return x; })()');
  assert.deepStrictEqual(icon, [9000, 'CD3F07418378D0FDB226'], 'a 9000-byte value read across its overflow pages');
  const last = run(c, '(() => { let x; db.each("steps_record_table", r => { x = r; }); return { id: x.row_id, s: x.start_time, n: x.count, local: x.local_date_time_start_time, off: x.end_zone_offset }; })()');
  assert.deepStrictEqual(last, { id: 597, s: 1782799200000, n: 12000, local: null, off: 3600 }, 'the columns after a computed one are not shifted');
  assert.throws(() => run(c, 'sqliteOpen(new TextEncoder().encode("SQLite format 2 and then some"))'), /not an SQLite database/);
  // A database cut short (a download that stopped) is said to be damaged, not read as a shorter one.
  assert.throws(() => run(c, 'sqliteOpen(db.raw.slice(0, 300000)).each("heart_rate_record_series_table", () => {})'), /damaged or cut short/);
  assert.throws(() => run(c, '(() => { const b = new Uint8Array(db.raw.length); b.set(db.raw.subarray(0, 300000)); sqliteOpen(b).each("heart_rate_record_series_table", () => {}); })()'), /damaged or cut short/);
});
atest('a Health Connect backup becomes days exactly as the daily sync makes them', async c => {
  hcBox(c);
  const H = await hcRead(c), D = H.days;
  assert.strictEqual(H.watch, 'Zepp');
  assert.deepStrictEqual(H.apps, ['Android', 'Google Fit', 'Polar Flow', 'Zepp', 'openGym'], 'this app is not listed as a source of its own data');
  assert.strictEqual(Object.keys(D).length, 120);
  // Steps and distance: the watch's own count, not the phone's; the phone's only on a day the watch wrote none.
  assert.strictEqual(D['2026-03-03'].st, 8500); assert.strictEqual(D['2026-03-03'].di, 6400);
  assert.strictEqual(D['2026-03-13'].st, 12000); assert.strictEqual(D['2026-03-13'].di, undefined);
  assert.deepStrictEqual([D['2026-04-12'].st, D['2026-04-13'].st], [8540 + 200, 8541 + 400], 'a walk across midnight is shared by time');
  // Energy: the app with the whole day's figure, not the watch's workouts alone.
  assert.deepStrictEqual([D['2026-03-03'].ak, D['2026-03-03'].tk], [600, 2400]);
  // Sleep, filed under the morning: the watch's night, in stages, not the phone's longer guess; a nap beside it.
  const sl = D['2026-03-03'].sl;
  assert.deepStrictEqual([sl.d, sl.l, sl.r, sl.w, sl.bed, sl.nap, sl.seg.length], [90, 260, 90, 10, 450, 0, 9]);
  assert.strictEqual((sl.off - sl.on + 1440) % 1440, 450, 'asleep at, awake at');
  assert.deepStrictEqual(sl.seg.slice(0, 3), [[0, 30, 2], [30, 60, 3], [90, 60, 2]]);
  assert.strictEqual(D['2026-06-30'].sl.nap, 40);
  assert.deepStrictEqual([D['2026-06-30'].sl.hr, D['2026-06-30'].sl.lo], [52.7, 50], 'heart rate asleep and its low point, from the watch');
  // Readings: the watch's alone where it wrote any, the phone's where it did not, an estimate from heart rate where none.
  assert.strictEqual(D['2026-03-03'].rh, 55, 'the phone’s 70 the same day is not averaged in');
  assert.strictEqual(D['2026-03-23'].rh, 70);
  assert.deepStrictEqual([D['2026-03-24'].rh, D['2026-03-24'].rp], [undefined, 61]);
  assert.deepStrictEqual([D['2026-03-03'].hv, D['2026-03-03'].o2, D['2026-03-03'].br], [65, 97, 14.5]);
  // Weight in grams becomes kilograms, the morning's reading; VO2max is the day's latest.
  assert.deepStrictEqual([D['2026-03-03'].wt, D['2026-03-03'].bf, D['2026-03-03'].vo], [80, 22.5, 46]);
  // The 24-hour curve, for recent days only.
  assert.strictEqual(D['2026-06-30'].hd.length, 288);
  assert.ok(D['2026-06-30'].hd.filter(Boolean).length > 250);
  assert.strictEqual(D['2026-05-01'].hd, undefined);
  // Workouts: any app's but this one's; openGym's keep their routine's name; a kind with no name here keeps its title.
  assert.strictEqual(H.ex.length, 151);
  assert.ok(!H.ex.some(w => w.src === 'Personal' || w.k === 'Mine'));
  assert.strictEqual(H.ex.find(w => w.src === 'Google Fit').k, 'Frisbee');
  const og = H.ex.find(w => w.og);
  assert.deepStrictEqual([og.k, og.ti, og.src], ['Strength training', 'Push day A', 'openGym']);
  const walk = H.ex.filter(w => w.k === 'Walk').at(-1), secs = walk.h.reduce((a, [, s]) => a + s, 0);
  assert.ok(walk.h.every(([b]) => b >= 110 && b < 130), 'the watch’s heart rate, not the strap’s 160 on a day the watch covered');
  assert.ok(Math.abs(secs - 2700) <= 15, `seconds at each heart rate add up to the walk: ${secs}`);
});
atest('importing a Health Connect backup: what you typed, synced or deleted stays as it was, and undo takes it all out', async c => {
  hcBox(c);
  c.render = () => {}; c.buzz = () => {}; c.toast = (msg) => { c.said = msg; };
  const H = await hcRead(c);
  c.H = H;
  const walk = H.ex.find(w => w.k === 'Walk' && new Date(w.s).toISOString().startsWith('2026-03-05'));
  run(c, `S = sanitize({}); setManual('weights', '2026-03-03', 88.8);
    S.ex['2026-03-04'] = [{ s: ${Date.parse('2026-03-04T07:00:00Z')}, e: ${Date.parse('2026-03-04T08:00:00Z')}, k: 'Run', src: 'Zepp', h: [] }];
    S.gone.ex = { '${walk.s}': 1 };`);
  const P = run(c, 'hcPreview(H)');
  assert.deepStrictEqual(P.lines[0], ['Steps', '120 days, 3 Mar 2026 to 30 Jun 2026']);
  assert.deepStrictEqual(P.lines.map(x => x[0]), ['Steps', 'Sleep', 'Heart rate', 'Overnight HRV', 'Breathing in sleep', 'Blood oxygen', 'Weight', 'Body fat', 'Workouts']);
  run(c, 'watchPreview = [hcPreview(H)]; watchAct("wsave")');
  const S = run(c, `({ steps: Object.keys(S.steps).length, sleep: Object.keys(S.sleepx).length, rhr: Object.keys(S.rhr).length, w: S.weights['2026-03-03'], w2: S.weights['2026-03-10'],
    ex4: S.ex['2026-03-04'].map(w => w.k), ex5: S.ex['2026-03-05'] || null, ex1: S.ex['2026-03-07'].map(w => w.k).sort(), og: S.ex['2026-03-07'].find(w => w.og).ti, hrd: Object.keys(S.hrd).length })`);
  assert.deepStrictEqual([S.steps, S.sleep, S.rhr], [120, 120, 120], 'the day with no resting figure has the estimate from heart rate');
  assert.strictEqual(S.w, 88.8, 'a weight you typed is not overwritten');
  assert.strictEqual(S.w2, 79.9, 'the backup’s weights are in');
  assert.deepStrictEqual(S.ex4, ['Run'], 'a day’s workouts already here are not replaced');
  assert.strictEqual(S.ex5, null, 'a workout you deleted does not come back');
  assert.deepStrictEqual(S.ex1, ['Strength training', 'Walk']); assert.strictEqual(S.og, 'Push day A');
  assert.ok(S.hrd >= 30, `24-hour curves for the recent days: ${S.hrd}`);
  assert.match(c.said, /^Imported 120 days and 149 workouts$/, 'all but the deleted one and the day that had its own');
  run(c, 'restoreSnapshot()');
  assert.deepStrictEqual(run(c, '[Object.keys(S.steps).length, Object.keys(S.ex).length, S.weights["2026-03-03"]]'), [0, 1, 88.8], 'undo takes it all out again');
});

atest('moving from Zepp to Gadgetbridge: each day takes the watch app that wrote it, never the phone’s own count', async c => {
  hcBox(c);
  // A backup as rows: Zepp wrote until 9 June, Gadgetbridge from 10 June; the phone counted steps on both days, more
  // than either watch; a chest strap app wrote a few heart-rate samples on the Gadgetbridge day.
  const at = (k, h, m = 0) => Date.parse(`${k}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`);
  const apps = [[1, 'com.huami.watch.hmwatchmanager'], [2, 'nodomain.freeyourgadget.gadgetbridge'], [3, 'android'], [4, 'fi.polar.polarflow']];
  const T = { application_info_table: apps.map(([row_id, package_name]) => ({ row_id, package_name })), steps_record_table: [], sleep_session_record_table: [], sleep_stages_table: [], heart_rate_record_table: [], heart_rate_record_series_table: [] };
  const steps = (app, k, n, mod) => T.steps_record_table.push({ app_info_id: app, start_time: at(k, 9), end_time: at(k, 18), start_zone_offset: 0, count: n, last_modified_time: mod });
  steps(1, '2026-06-09', 7000, at('2026-06-09', 20)); steps(3, '2026-06-09', 9500, at('2026-06-09', 20));
  steps(2, '2026-06-10', 6000, at('2026-06-10', 20)); steps(3, '2026-06-10', 9900, at('2026-06-10', 20));
  let id = 0;
  const night = (app, k) => { id++; T.sleep_session_record_table.push({ row_id: id, app_info_id: app, start_time: at(k, 0), end_time: at(k, 7), end_zone_offset: 0, last_modified_time: at(k, 8) }); T.sleep_stages_table.push({ parent_key: id, stage_start_time: at(k, 0), stage_end_time: at(k, 7), stage_type: 4 }); };
  night(1, '2026-06-09'); night(2, '2026-06-10'); night(3, '2026-06-10');
  T.sleep_session_record_table[2].start_time = at('2026-06-09', 22); T.sleep_stages_table[2].stage_start_time = at('2026-06-09', 22);   // the phone's longer guess
  const beats = (app, k, h, n, bpm) => { id++; T.heart_rate_record_table.push({ row_id: id, app_info_id: app, last_modified_time: at(k, 21) }); for (let i = 0; i < n; i++) T.heart_rate_record_series_table.push({ parent_key: id, epoch_millis: at(k, h) + i * 60000, beats_per_minute: bpm }); };
  beats(1, '2026-06-09', 8, 300, 60); beats(2, '2026-06-10', 8, 300, 62); beats(4, '2026-06-10', 12, 40, 140);
  // Blood oxygen: three watch readings in the night, one at midday, and the phone's 80% in the night.
  T.oxygen_saturation_record_table = [[2, 3, 93], [2, 4, 91], [2, 5, 95], [2, 14, 99], [3, 4, 80]].map(([app, h, v]) => ({ app_info_id: app, time: at('2026-06-10', h), zone_offset: 0, percentage: v }));
  c.T = T;
  const H = JSON.parse(JSON.stringify(await vm.runInContext('hcBackup({ each: (n, fn) => (T[n] || []).forEach(fn) || (T[n] || []).length })', c)));
  const d10 = H.days['2026-06-10'];
  assert.deepStrictEqual([d10.o2n, d10.o2c, d10.o2l, d10.o2], [93, 3, 91, 94.5], 'the night’s own readings, the watch’s alone; the midday one only in the day’s average');
  assert.strictEqual(H.days['2026-06-09'].o2n, undefined);
  assert.strictEqual(H.watch, 'Gadgetbridge', 'the watch app still writing is the one named');
  assert.deepStrictEqual([H.days['2026-06-09'].st, H.days['2026-06-10'].st], [7000, 6000], 'each day the watch app that wrote it, not the phone');
  assert.deepStrictEqual([H.days['2026-06-09'].sl.l, H.days['2026-06-10'].sl.l], [420, 420], 'the watch’s night, not the phone’s longer guess');
  assert.strictEqual(H.days['2026-06-10'].rp, 62, 'the strap’s workout samples are not mixed into the watch’s day');
});
// ---- a Gadgetbridge database: the open-source app that runs an Amazfit watch without Zepp ----
// Fixture: test/fixtures/gadgetbridge.zip, Gadgetbridge's "Export zip", made by test/make-gb-fixture.py with the tables
// exactly as Gadgetbridge creates them (WITHOUT ROWID): 40 made-up days of an Amazfit Bip 6, and an old Amazfit Bip
// worn alongside it for three hours on four of them.
function gbBox(c) {
  const fx = hcBox(c);
  vm.runInContext(fs.readFileSync(path.join(root, 'gadgetbridge.js'), 'utf8'), c, { filename: 'gadgetbridge.js' });
  c.u8 = fx('gadgetbridge.zip');
  return fx;
}
const gbRaw = c => vm.runInContext('(async () => { const e = zipEntries(u8).find(e => e.name === "database/Gadgetbridge"); return zipBytes(u8, e, null); })()', c);
const gbOut = async c => { c.raw = await gbRaw(c); return JSON.parse(JSON.stringify(await vm.runInContext('gbRead(sqliteOpen(raw))', c))); };
atest('the database reader reads tables made WITHOUT ROWID, as Gadgetbridge makes them: every row and value, long rows too', async c => {
  gbBox(c);
  c.raw = await gbRaw(c);
  run(c, 'db = sqliteOpen(raw)');
  // The counts and sums Python's sqlite3 gives for the same file.
  assert.deepStrictEqual(run(c, 'Object.fromEntries(Object.keys(db.tables).sort().map(t => [t, db.each(t, () => {})]))'), { BASE_ACTIVITY_SUMMARY: 4, DEVICE: 2, GENERIC_HRV_VALUE_SAMPLE: 624, GENERIC_TEMPERATURE_SAMPLE: 117, HUAMI_PAI_SAMPLE: 80,
    GENERIC_WEIGHT_SAMPLE: 2, HUAMI_EXTENDED_ACTIVITY_SAMPLE: 57600, HUAMI_HEART_RATE_RESTING_SAMPLE: 40, HUAMI_SLEEP_RESPIRATORY_RATE_SAMPLE: 40, HUAMI_SLEEP_SESSION_SAMPLE: 41,
    HUAMI_SPO2_SAMPLE: 40, HUAMI_STRESS_SAMPLE: 40, MI_BAND_ACTIVITY_SAMPLE: 720, USER: 1, android_metadata: 1, sqlite_sequence: 3 });
  assert.deepStrictEqual(run(c, '(() => { let a = 0, b = 0, s = 0, k = 0; db.each("HUAMI_EXTENDED_ACTIVITY_SAMPLE", r => { a += r.heart_rate; b += r.timestamp % 1000003; s += r.steps; k += r.raw_kind; }); return [a, b, s, k]; })()'),
    [3888120, 29793182007, 336000, 1914000], 'the key columns and the others land in the right places');
  assert.deepStrictEqual(run(c, '(() => { let n = 0, len = 0, max = 0, sum = 0; db.each("HUAMI_SLEEP_SESSION_SAMPLE", r => { n++; len += r.data.length; max = Math.max(max, r.data.length); for (const x of r.data) sum += x; }); return [n, len, max, sum]; })()'),
    [41, 34456, 2600, 114180], 'a 2600-byte report read across its overflow pages');
  assert.deepStrictEqual(run(c, '(() => { const o = []; db.each("DEVICE", r => o.push([r._id, r.name, r.type_name])); return o; })()'), [[1, 'Amazfit Bip', 'AMAZFITBIP'], [2, 'Amazfit Bip 6', 'AMAZFITBIP6']]);
  assert.strictEqual(run(c, 'gbIs(db)'), true);
});
atest('a Gadgetbridge database becomes days exactly as the daily sync makes them', async c => {
  gbBox(c);
  const G = await gbOut(c), D = G.days;
  assert.strictEqual(G.watch, 'Amazfit Bip 6');
  assert.deepStrictEqual(G.apps, ['Amazfit Bip 6', 'Amazfit Bip']);
  assert.strictEqual(Object.keys(D).length, 40);
  // Steps: the watch worn more of the day; the old Bip's steps on the four days it was worn too are not added.
  assert.deepStrictEqual(['2026-05-22', '2026-06-01', '2026-06-03', '2026-06-30'].map(k => D[k].st), [8400, 8400, 8400, 8400]);
  // Sleep: the night from the report's stages, filed under the morning; deep, light, REM and awake minutes, the
  // night as it happened, and the heart rate asleep from that night's minutes.
  assert.deepStrictEqual(D['2026-06-01'].sl, { d: 90, l: 255, r: 90, w: 15, on: -60, off: 390, bed: 450, nap: 0,
    seg: [[0, 60, 2], [60, 90, 3], [150, 90, 2], [240, 15, 1], [255, 90, 4], [345, 105, 2]], hr: 54.8, lo: 52 });
  assert.strictEqual(D['2026-05-22'].sl, undefined, 'no report, no night');
  assert.strictEqual(D['2026-06-11'].sl.d + D['2026-06-11'].sl.l + D['2026-06-11'].sl.r, 435, 'a revised report replaces the first, shorter one');
  assert.strictEqual(D['2026-06-21'].sl.nap, 45, 'a second report that afternoon is a nap beside the night');
  // Resting heart rate: the day's figure; the last one stamped at midnight in UTC+5:30 is still that day's.
  assert.deepStrictEqual([D['2026-05-22'].rh, D['2026-05-23'].rh, D['2026-06-30'].rh], [50, 51, 49]);
  // HRV from the readings inside the night only: 40–42 overnight, not the 20s at noon; none on the day with no night.
  assert.deepStrictEqual([D['2026-06-01'].hv, D['2026-05-22'].hv], [40.9, undefined]);
  assert.deepStrictEqual([D['2026-05-22'].o2, D['2026-05-23'].o2, D['2026-05-22'].br, D['2026-05-23'].br], [96, 97, 14, 15]);
  // The watch's own scores: stress as the day's mean, PAI as the day's last reading, wrist temperature only in the night.
  assert.deepStrictEqual([D['2026-06-01'].ss, D['2026-06-01'].pai, D['2026-06-01'].pat], [30, Math.round(62.5 + 10), 6 + 10 % 3]);
  assert.deepStrictEqual([D['2026-06-01'].sk, D['2026-06-01'].skc, D['2026-05-22'].sk], [Math.round((33.5 + 0.2 + 33.7 + 0.2) / 2 * 100) / 100, 2, undefined]);
  assert.strictEqual(D['2026-06-01'].bm, undefined, 'ten steps a minute is not brisk');
  // The 03:00 reading falls in the night on days with one, and becomes that night's blood oxygen in sleep.
  assert.deepStrictEqual([D['2026-06-01'].o2n, D['2026-06-01'].o2c, D['2026-05-22'].o2n], [D['2026-06-01'].o2, 1, undefined]);
  assert.strictEqual(D['2026-06-30'].wt, 81.4, 'the morning weigh-in, not the evening one');
  // Heart rate: the 24-hour curve, with the hour the watch was off left empty.
  assert.deepStrictEqual([D['2026-06-01'].hd.filter(Boolean).length, D['2026-05-27'].hd.filter(Boolean).length], [288, 276]);
  // Minutes worn, from that watch's minutes with a step or a heart rate: the hour without heart rate still had steps.
  assert.deepStrictEqual([D['2026-06-01'].wm, D['2026-05-27'].wm], [1440, 1440]);
  // Workouts: Gadgetbridge's kinds become the sync's names, an unnamed kind keeps its own name, and each workout has
  // its own watch's heart rate, so the old Bip's run is at its 90 bpm, not the Bip 6's.
  const ex = G.ex.map(w => [new Date(w.s).toISOString().slice(0, 16), w.k, w.kcal ?? null, w.h.reduce((a, x) => a + x[1], 0)]);
  assert.deepStrictEqual(ex, [['2026-06-28T18:00', 'Run', 310, 1800], ['2026-06-29T17:00', 'Strength training', null, 2700], ['2026-06-30T19:00', 'Evening stroll', 80, 1200], ['2026-06-01T09:00', 'Run', null, 2400]]);
  assert.deepStrictEqual(G.ex[3].h, [[90, 2400]]);
  assert.ok(G.ex.every(w => w.src === 'Gadgetbridge'));
});
atest('importing Gadgetbridge: its zip or the bare database file, previewed, merged as a sync, and undone', async c => {
  const fx = gbBox(c);
  c.render = () => {}; c.buzz = () => {}; c.toast = msg => { c.said = msg; };
  run(c, "S = sanitize({}); setManual('steps', '2026-06-02', 12345);");
  c.raw = await gbRaw(c);
  // The zip as Gadgetbridge's "Export zip" writes it, and the database alone, named just "Gadgetbridge".
  for (const [file, name] of [[fx('gadgetbridge.zip'), 'Gadgetbridge_2026-07-01.zip'], [c.raw, 'Gadgetbridge']]) {
    c.file = Object.assign(new Blob([file]), { name });
    await vm.runInContext('watchRead([file])', c);
    const P = run(c, 'watchPreview[0]');
    assert.ok(P && P.lines, `${name}: ${run(c, 'WZIP.err')}`);
    assert.strictEqual(P.name, 'Gadgetbridge database');
    assert.deepStrictEqual(P.lines.find(x => x[0] === 'Weight'), ['Weight', '1 day, 30 Jun 2026']);
    assert.deepStrictEqual(P.lines.map(x => x[0]), ['Steps', 'Sleep', 'Heart rate', 'Overnight HRV', 'Breathing in sleep', 'Blood oxygen', 'Weight', 'Workouts']);
    assert.deepStrictEqual(P.lines[0], ['Steps', '40 days, 22 May 2026 to 30 Jun 2026']);
  }
  run(c, 'watchAct("wsave")');
  const S = run(c, "({ steps: Object.keys(S.steps).length, typed: S.steps['2026-06-02'], sleep: Object.keys(S.sleepx).length, rhr: Object.keys(S.rhr).length, ex: Object.values(S.ex).flat().length, hv: S.wx['2026-06-01'].hv })");
  assert.deepStrictEqual(S, { steps: 40, typed: 12345, sleep: 39, rhr: 40, ex: 4, hv: 40.9 }, 'steps you typed stay as they are');
  assert.match(c.said, /^Imported 40 days and 4 workouts$/);
  run(c, 'restoreSnapshot()');
  assert.deepStrictEqual(run(c, "[Object.keys(S.sleepx).length, S.steps['2026-06-02']]"), [0, 12345], 'undo takes it all out again');
  // Any other database is refused in plain words.
  c.console = Object.assign({}, console, { error() {} });
  run(c, 'watchPreview = null; gbIs = () => false');
  c.file = Object.assign(new Blob([c.raw]), { name: 'other.db' });
  await vm.runInContext('dbImport(file)', c);
  assert.strictEqual(run(c, 'WZIP.err'), 'This database is not one the app reads: pick a Gadgetbridge export or a Health Connect backup.');
  assert.strictEqual(run(c, 'watchPreview'), null);
});

// ---- the web app as files: these guard against the failures that only show up on a phone ----
const scripts = [...fs.readFileSync(path.join(root, 'index.html'), 'utf8').matchAll(/<script src="([a-z0-9-]+\.js)/g)].map(m => m[1]);
test('a logged food keeps its carbs, fat and weight through saving and loading; unknown stays unknown', c => {
  run(c, `S.food['2026-03-02'] = [
    { id: 'amul_pbm', n: 'x', u: '1 pack (200 ml)', k: 108, p: 15, c: 8, ft: 1, fb: 0, g: 200, src: 'label', m: 'snack', q: 1.5 },
    { id: 'amul_kool_protein', n: 'y', u: '1 bottle', k: 133, p: 10, fb: 0, m: 'snack', q: 1 },
    { id: 'z', n: 'only carbs', u: '1', k: 100, p: 0, c: 25, fb: 0, m: 'snack', q: 0.05 }];
    S = sanitize(JSON.parse(JSON.stringify(S)));`);
  const L = run(c, "S.food['2026-03-02']");
  assert.deepStrictEqual([L[0].c, L[0].ft, L[0].g, L[0].src, L[0].q], [8, 1, 200, 'label', 1.5]);
  assert.ok(!('c' in L[1]) && !('ft' in L[1]), 'a maker-stated food has no carbs or fat');
  assert.ok(!('c' in L[2]), 'carbs without fat cannot give a split, so neither is kept');
  assert.strictEqual(L[2].q, 0.05, 'a weighed few grams is kept');
  const t = run(c, "totals('2026-03-02')");
  assert.strictEqual(t.c, 12); assert.strictEqual(t.ft, 1.5); assert.strictEqual(t.kn, 162);
  assert.strictEqual(Math.round(t.k), 300);
});
test('old entries get carbs and fat from their food only when they still match it', c => {
  const f = run(c, "food('chapati')");
  run(c, `S.food['2026-03-03'] = [{ id: 'chapati', n: 'Chapati', u: '1 medium', k: ${f.k}, p: ${f.p}, fb: ${f.fb}, m: 'lunch', q: 2 },
    { id: 'chapati', n: 'Chapati, edited', u: '1 medium', k: ${f.k + 30}, p: ${f.p}, fb: ${f.fb}, m: 'dinner', q: 1 }]`);
  assert.strictEqual(run(c, 'backfillMacros()'), 1);
  const L = run(c, "S.food['2026-03-03']");
  assert.deepStrictEqual([L[0].c, L[0].ft, L[0].g], [f.c, f.ft, 40]);
  assert.ok(L[1].c == null, 'an entry that no longer matches its food is left alone');
  assert.strictEqual(run(c, "portion({ q: 1.5, u: '1 katori', g: 150 })"), '1½ × katori · about 225 g');
  assert.strictEqual(run(c, "portion({ q: 0.65, u: '100 g', g: 100 })"), '65 g');
  assert.strictEqual(run(c, "Math.round(atwaterOff({ k: 400, p: 10, c: 10, ft: 1, fb: 0 }) * 100)"), 78);
});
test('a sync keeps the watch’s own steps, the merged count beside them, and when the watch last wrote', c => {
  const today = run(c, 'todayKey()'), now = Date.now();
  c.P = { from: today, to: today, ex: [], win: [], errors: ['vo2: not allowed'], read: now,
    days: { [today]: { st: 8412, sa: 9020, di: 6100 } },
    fresh: { watch: 'Zepp', apps: ['Zepp', 'Health Connect'], steps: { w: now - 36e5, e: now - 37e5, src: 'Zepp' }, heart: { w: now - 72e5, src: 'Zepp' }, bogus: { w: 1 } } };
  run(c, 'mergeSync(P); S.meta.fresh = cleanFresh(Object.assign({}, P.fresh, { read: P.read, err: P.errors }))');
  assert.strictEqual(run(c, `S.steps['${today}']`), 8412);
  assert.strictEqual(run(c, `S.wx['${today}'].sa`), 9020);
  const F = run(c, 'S.meta.fresh');
  assert.strictEqual(F.watch, 'Zepp'); assert.deepStrictEqual(F.err, ['vo2: not allowed']);
  assert.ok(!F.k.bogus, 'unknown kinds are dropped');
  assert.strictEqual(run(c, 'watchWrote().k'), 'steps', 'the newest write by the watch app');
  assert.deepStrictEqual(run(c, 'sanitize(JSON.parse(JSON.stringify(S))).meta.fresh'), F);
});
// A recording with known faults: breathing at 6 a minute, one missed beat, one extra, one far out of range.
function plantedBeats() {
  const rr = [];
  for (let i = 0; i < 400; i++) rr.push(900 + 80 * Math.sin(i * 0.9 / 6 * 2 * Math.PI / 1.5) + (i % 7) * 3);
  rr[100] = rr[100] * 2; rr.splice(200, 1, rr[200] * 0.4, rr[200] * 0.6); rr[300] = 4000;
  return rr;
}
test('every corrected beat says what was done to it and which beat it came from; nothing else changes', c => {
  c.raw = plantedBeats();
  const C = run(c, 'rrClean(raw)');
  assert.strictEqual(C.fix.length, C.rr.length); assert.strictEqual(C.src.length, C.rr.length);
  for (let i = 1; i < C.src.length; i++) assert.ok(C.src[i] >= C.src[i - 1], 'beats stay in order');
  const counted = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  C.fix.forEach((f, i) => { if (f && !(i && C.fix[i - 1] === f && C.src[i - 1] === C.src[i])) counted[f]++; });
  assert.ok(C.kinds.missed >= 1 && counted[1] === C.kinds.missed, 'missed beats are marked, once each');
  assert.ok(C.kinds.range >= 1, 'the out-of-range beat is found');
  assert.ok(C.fix[C.src.indexOf(100)] === 1, 'the doubled beat at 100 is the one split');
  // The flags change nothing about the result the app has always computed.
  const M = run(c, 'hrvMetrics(raw)'), W = run(c, 'rrStats(rrClean(raw).rr)');
  for (const k of ['rmssd', 'sdnn', 'pnn50', 'sd1', 'sd2', 'hr']) assert.ok(Math.abs(M[k] - W[k]) < 1e-9 * Math.max(1, M[k]), `${k}: ${M[k]} vs ${W[k]}`);
});
test('a window of beats is read exactly as the whole would be, and RMSSD rolls over its last 30 beats', c => {
  c.rr = plantedBeats().slice(0, 90).map(x => Math.min(1400, x));
  const part = run(c, 'rrStats(rr, 20, 70)'), alone = run(c, 'rrStats(rr.slice(20, 70))');
  assert.deepStrictEqual(part, alone);
  assert.strictEqual(run(c, 'rrStats(rr, 0, 9)'), null);
  const roll = run(c, 'rollingRmssd(rr, 30)'), d = c.rr.slice(31, 61).map((x, i) => x - c.rr[30 + i]);
  assert.ok(Math.abs(roll[60] - Math.sqrt(d.reduce((a, x) => a + x * x, 0) / 30)) < 1e-9);
  assert.strictEqual(roll[29], null);
});
test('data checks find planted mistakes, and pass clean data', c => {
  vm.runInContext('var SETPAGES = {};', c);
  vm.runInContext(fs.readFileSync(path.join(root, 'view-checks.js'), 'utf8'), c, { filename: 'view-checks.js' });
  const k = run(c, 'todayKey()'), y = run(c, 'shift(todayKey(), -1)');
  run(c, `S.sleepx['${k}'] = { d: 90, l: 240, r: 90, w: 20, on: -60, bed: 450 }; S.sleep['${k}'] = 7;`);
  run(c, `S.steps['${k}'] = 8000; S.wx['${k}'] = { di: 6000 };`);
  let C = Object.fromEntries(run(c, 'memo.clear(), runChecks()').map(x => [x.id, x]));
  assert.strictEqual(C['s-stage'].status, 'ok', C['s-stage'].result);
  assert.strictEqual(C['a-stride'].status, 'ok');
  assert.strictEqual(C['f-prot'].status, 'na');
  run(c, `S.sleep['${y}'] = 8; S.sleepx['${y}'] = { d: 60, l: 200, r: 60, w: 10, on: -60, bed: 300 };
    S.food['${k}'] = [{ id: 'q', n: 'Shake', u: '1', k: 50, p: 30, fb: 0, m: 'snack', q: 1 }, { id: 'r', n: 'Bar', u: '1', k: 400, p: 10, c: 10, ft: 1, fb: 0, m: 'snack', q: 1 }];
    S.wx['${k}'].di = 60000; S.wx['${k}'].ak = 900; S.wx['${k}'].tk = 600;`);
  C = Object.fromEntries(run(c, 'memo.clear(), runChecks()').map(x => [x.id, x]));
  assert.strictEqual(C['s-stage'].status, 'bad'); assert.strictEqual(C['s-stage'].items.length, 2, 'the total and the time in bed');
  assert.strictEqual(C['f-prot'].status, 'bad'); assert.strictEqual(C['f-atw'].status, 'look');
  assert.strictEqual(C['a-stride'].status, 'look'); assert.strictEqual(C['a-kcal'].status, 'bad');
  for (const x of Object.values(C)) assert.ok(['ok', 'look', 'bad', 'na'].includes(x.status) && x.result, x.id);
});
test('recovery shows each part of its number, each against your usual and linked to its section', c => {
  c.raw = seedV3(); run(c, 'S = sanitize(raw); var SCRUB = {}, PRESS = {}, SWIPE = {};');
  for (const f of ['ui.js', 'view-today.js', 'view-recovery.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), c, { filename: f });
  const k = run(c, 'todayKey()');
  run(c, `S.sleep['${k}'] = 5.5; S.sleepx['${k}'] = { d: 60, l: 200, r: 60, w: 10, on: -60 }; S.hrv['${k}'] = { rmssd: 40, hr: 60, q: 95 };`);
  const html = run(c, 'memo.clear(), recoveryHero()'), R = run(c, 'recoveryScore()');
  assert.ok(R.parts.length >= 2, `parts: ${R.parts.map(p => p.id)}`);
  assert.strictEqual((html.match(/class="part rowbtn"/g) || []).length, R.parts.length);
  assert.match(html, /data-to="rc-sleep"><span class="pl">Sleep/);
  assert.match(html, /5h 30m/);
  // Short sleep counts against the day: its dot sits left of centre.
  const sl = R.parts.find(p => p.id === 'sleep');
  assert.ok(sl.z < 0, `sleep z ${sl.z}`);
  if (R.score != null) { assert.match(html, new RegExp(`>${R.score}(</span>)?</b><span>recovery`)); assert.doesNotMatch(html, /<small>%/); }
});
test('the brief: at most three lines a list, each tied to evidence, and every stream that was read counted', c => {
  c.raw = seedV3(); run(c, 'S = sanitize(raw); var SCRUB = {}, PRESS = {}, SWIPE = {};');
  for (const f of ['ui.js', 'view-watch.js', 'view-review.js', 'week.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), c, { filename: f });
  const B = run(c, 'memo.clear(), briefData()');
  for (const l of ['more', 'cut', 'keep']) {
    assert.ok(B[l].length <= 3, l);
    for (const x of B[l]) { assert.ok(run(c, `!!EVID[${JSON.stringify(x.ev)}]`), `no evidence for ${x.ev}`); assert.ok(x.v.length < 80, `too long: ${x.v}`); }
  }
  assert.ok(B.more.length + B.cut.length + B.keep.length >= 3, 'six weeks of data say something');
  // A day eaten well over target puts calories under Cut down, with the number in it.
  run(c, `for (const k of range(14)) S.food[k] = [{ id: 'x', n: 'big', k: 3200, p: 120, c: 300, ft: 120, fb: 20, q: 1, m: 'lunch' }]; S.meta.done = Object.fromEntries(range(14).map(k => [k, 1]));`);
  const B2 = run(c, 'memo.clear(), briefData()'), cal = B2.cut.find(x => x.t === 'Calories');
  if (run(c, 'range(14).every(isComplete)')) assert.ok(cal && /target/.test(cal.v), JSON.stringify(B2.cut));
  const html = run(c, 'briefCard()');
  assert.match(html, /Do more/); assert.match(html, /Cut down/); 
  run(c, 'S.waist = {}; memo.clear()');
  assert.match(run(c, 'briefCard()'), /Not logged[\s\S]*Waist: none yet/);
});
test('the latest strap reading: against your own usual and the reading before, in one word', c => {
  c.raw = seedV3(); run(c, 'S = sanitize(raw); var SCRUB = {}, PRESS = {}, SWIPE = {}, WEAR = { who: "me" };');
  vm.runInContext(fs.readFileSync(path.join(root, 'ui.js'), 'utf8'), c, { filename: 'ui.js' });
  const k = run(c, 'todayKey()');
  // A morning well under the usual with a heart rate well over it: the strain pattern.
  run(c, `S.hrv['${k}'] = { rmssd: 20, hr: 75, q: 98, t: Date.now() };`);
  const L = run(c, 'latestData()');
  assert.strictEqual(L.day, k); assert.strictEqual(L.ref.word, 'below'); assert.strictEqual(L.hrRef.word, 'above');
  assert.ok(L.prev && L.n >= 5, 'it reads against earlier checks');
  const html = run(c, 'latestCard()');
  assert.match(html, /Under strain/); assert.match(html, /Keep today easy/); assert.match(html, /vs last/);
  // An ordinary morning is called normal, with nothing to change.
  run(c, `S.hrv['${k}'] = { rmssd: Math.exp(${JSON.stringify(L.ref.m)}), hr: 60, q: 98, t: Date.now() }; memo.clear();`);
  assert.match(run(c, 'latestCard()'), /In your usual range[\s\S]*Train as planned/);
  // What to do is the day's verdict, whatever the reading alone would say: short nights make it "listen to your body".
  run(c, `for (let i = 0; i < 3; i++) S.sleep[shift('${k}', -i)] = 5.2; memo.clear();`);
  assert.strictEqual(run(c, 'readiness().level'), 'care');
  assert.match(run(c, 'latestCard()'), /In your usual range[\s\S]*Train, but listen to your body/);
});
test('a strap recording says what it means: normal, under strain, or still learning, with one thing to do', c => {
  c.raw = seedV3(); run(c, 'S = sanitize(raw); RSTORE.map.clear(); RSTORE.sum.clear();');
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'strap-synth.js'), 'utf8'), c, { filename: 'strap-synth.js' });
  run(c, `var day = 864e5, now = Date.now();
    for (let i = 3; i >= 1; i--) { const r = strapSynth('morning', now - i * day, 7 + i * 13); r.pos = 'lying'; recPut(r, true); }`);
  // Three earlier mornings: no usual yet, so it says so and what to do about it.
  run(c, `var m = strapSynth('morning', now - 3600e3, 99); m.pos = 'lying'; recPut(m, true);`);
  let T = run(c, 'recTakeaway(recGet(m.id), recRead(recGet(m.id)))');
  assert.match(T.head, /Learning your usual/); assert.match(T.act, /each morning/);
  run(c, `for (let i = 12; i >= 4; i--) { const r = strapSynth('morning', now - i * day, 7 + i * 13); r.pos = 'lying'; recPut(r, true); } RSTORE.sum.clear();`);
  T = run(c, 'recTakeaway(recGet(m.id), recRead(recGet(m.id)))');
  assert.strictEqual(T.head, 'In your usual range'); assert.strictEqual(T.act, 'Train as planned.');
  // Lower variability at a higher heart rate: the strain pattern, and the advice to keep the day easy.
  run(c, `var low = strapSynth('morning', now - 1800e3, 98); low.pos = 'lying'; low.ru = low.ru.map(u => Math.round(900 + (u - 1055) * 0.5)); recPut(low, true);`);
  T = run(c, 'recTakeaway(recGet(low.id), recRead(recGet(low.id)))');
  assert.strictEqual(T.head, 'Under strain'); assert.strictEqual(T.tone, 'bad'); assert.match(T.act, /easy/);
  assert.match(run(c, 'recTakeawayCard(recGet(low.id), recRead(recGet(low.id)))'), /What to do/);
  // A ramp on the bike: described by where the time went, never left without a verdict.
  run(c, `var cr = strapSynth('cardio', now - 2 * day, 5); cr.pos = 'moving'; recPut(cr, true);`);
  T = run(c, 'recTakeaway(recGet(cr.id), recRead(recGet(cr.id)))');
  assert.ok(T && T.head && T.act, 'cardio has a verdict'); assert.match(T.why[0], /% of the time was easy/);
});
test('weigh-ins to Health Connect: only your own, only what changed, and a deleted one taken back', c => {
  c.raw = seedV3(); run(c, 'S = sanitize(raw)');
  run(c, `S.weights = { '2026-01-01': 90.1, '2026-01-02': 90.0, '2026-01-03': 89.8 }; S.manual.weights = { '2026-01-01': 1, '2026-01-02': 1 };
    S.meta.hcw = { '2026-01-01': 90.1, '2026-01-05': 88 };`);
  const D = run(c, 'hcwDiff()');
  // 01: already there; 02: new; 03: came from Health Connect, never written back; 05: deleted here, taken back there.
  assert.deepStrictEqual(D.put.map(x => [x.k, x.kg]), [['2026-01-02', 90]]);
  assert.deepStrictEqual(D.del, ['2026-01-05']);
  assert.ok(D.put[0].t > 0);
  // A changed value is written again; what was written survives a save and reload.
  run(c, `S.weights['2026-01-01'] = 89.9;`);
  assert.deepStrictEqual(run(c, 'hcwDiff().put.map(x => x.k)'), ['2026-01-01', '2026-01-02']);
  assert.deepStrictEqual(run(c, 'sanitize(JSON.parse(JSON.stringify(S))).meta.hcw'), { '2026-01-01': 90.1, '2026-01-05': 88 });
  assert.strictEqual(run(c, 'sanitize({}).settings.hcWrite'), 'on');
  // The answer from the phone: written days remembered, taken-back days forgotten.
  run(c, 'var renderSoft = () => {}');
  run(c, `HCW.want = hcwDiff().want; NEV['hc-write']({ ok: true, put: ['2026-01-01', '2026-01-02'], del: ['2026-01-05'] })`);
  assert.deepStrictEqual(run(c, 'S.meta.hcw'), { '2026-01-01': 89.9, '2026-01-02': 90 });
  assert.deepStrictEqual(run(c, 'hcwDiff()').put, []);
});
test('the page root keeps its default overflow, so the page scrolls by touch', () => {
  const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of css.matchAll(/(?:^|})\s*(?:html|:root)\s*\{([^}]*)\}/g)) assert.ok(!/overflow(-[xy])?\s*:/.test(m[1]), 'html must not set overflow: ' + m[1].trim());
});
test('a Live session is kept with its stretches, its chart and its beats; unknown marks are dropped', c => {
  c.L = { kind: 'live', t: Date.now(), dur: 9000, rmssd: 40, hr: 60, q: 97, sd: 50, a1: 1.1, rr: Array.from({ length: 5000 }, () => 1000),
    ser: [[5, 60, 40], [10, 61, null], ['x', 1, 1]], seg: [['rest', 0, 300, 60, 40, 12, 99, 1.2], ['nope', 300, 60, 70, 20, 14, 90, 1], ['move', 360, 100, 80, null, null, null, null]] };
  const r = run(c, 'cleanLab(L)');
  assert.strictEqual(r.dur, 9000); assert.strictEqual(r.rr.length, 4000);
  assert.deepStrictEqual(r.ser, [[5, 60, 40], [10, 61, null]]);
  assert.deepStrictEqual(r.seg.map(x => x[0]), ['rest', 'move']);
  assert.strictEqual(run(c, 'cleanLab({ kind: "live", t: Date.now(), dur: 100 })'), null);
});
test('the beat timeline is read from its end, with the same result as searching all of it', c => {
  vm.runInContext('var HR = { beats: [] }; for (let i = 0; i < 500; i++) HR.beats.push([1000 + i * 10, 800]);' + fs.readFileSync(path.join(root, 'h9.js'), 'utf8').match(/function beatsSince[\s\S]*?\n}/)[0], c);
  for (const [a, b] of [[0, Infinity], [3000, Infinity], [3000, 4000], [5990, 9000], [9000, Infinity], [1000, 1010]])
    assert.deepStrictEqual(run(c, `beatsSince(${a}, ${b})`), run(c, `HR.beats.filter(x => x[0] >= ${a} && x[0] < ${b})`), `${a}..${b}`);
});
test('every file carries the current version stamp, the same one everywhere', () => {
  const { stamp, current } = require('./stamp.js');
  const c = current();
  assert.strictEqual(c.marks.length, 1, `files carry ${c.marks.length} different stamps`);
  assert.strictEqual(c.marks[0], stamp(), 'stamp is out of date: run node test/stamp.js');
  assert.strictEqual(c.sw, stamp(), 'sw.js stamp is out of date: run node test/stamp.js');
  assert.strictEqual([...fs.readFileSync(path.join(root, 'index.html'), 'utf8').matchAll(/\.(?:js|css|webmanifest)\?v=/g)].length, c.count);
});
test('the offline copy list in sw.js is the one index.html loads, plus the files loaded later, and nothing else', () => {
  const { current, shell } = require('./stamp.js'), c = current();
  assert.strictEqual(c.files, c.want, 'sw.js file list is out of date: run node test/stamp.js');
  for (const f of shell().slice(1)) assert.ok(fs.existsSync(path.join(root, f)), `${f} is listed but missing`);
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.deepStrictEqual(shell().slice(2).filter(f => !html.includes(`"${f}?v=`)), ['products.js', 'whole.js', 'indb.js'], 'the lazy food lists');
});
test('styles.css: no stray declaration or brace that would make a browser drop the block after it', () => {
  const { cssProblems } = require('./css.js');
  assert.deepStrictEqual(cssProblems(fs.readFileSync(path.join(root, 'styles.css'), 'utf8')), []);
  // The line that once switched off every phone-width rule is caught, and so are its cousins.
  assert.ok(cssProblems('.a { color: red; }\n  animation: x 1s both; }\n@media (max-width: 430px) { .b { gap: 1px; } }').length);
  assert.ok(cssProblems('@media (max-width: 430px) { gap: 2px; .b { gap: 1px; } }').length);
  assert.ok(cssProblems('.a { color: red; ').length);
  assert.deepStrictEqual(cssProblems('@import url(x.css);\n.a:has(> .b) { content: "}"; } @media (x) { .c { d: e } }'), []);
});
test('no two things the app says on one day disagree, over 300 generated days', () => {
  const { days, readDay, clashes } = require('./contradict.js'), all = days(), bad = [];
  assert.ok(all.length >= 200, `${all.length} days`);
  for (const d of all) for (const x of clashes(readDay(d))) bad.push(`${d.name} day ${d.j}: ${x}`);
  assert.deepStrictEqual(bad.slice(0, 5), []);
  // It does catch one: a strap read that says train as planned beside a day that says keep it easy.
  assert.strictEqual(clashes([{ src: 'a', subj: 'train', stance: 'go', text: 'Train as planned' }, { src: 'b', subj: 'train', stance: 'easy', text: 'Keep today easy' }]).length, 1);
});
test('the Kotlin engine\'s parity fixtures still hold what the web engine works out (node test/parity.js rewrites them)', () => {
  assert.deepStrictEqual(require('./parity.js').check(), []);
});
test('how sure a figure is: one thin bar everywhere, no ±/95% text, no confidence pill, the exact interval in its label', c => {
  c.raw = seedV3(); run(c, 'S = sanitize(raw); var SCRUB = {}, PRESS = {}, SWIPE = {};');
  for (const f of ['ui.js', 'view-watch.js', 'view-review.js', 'week.js', 'view-food.js', 'view-recovery.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), c, { filename: f });
  run(c, 'memo.clear()');
  const M = run(c, 'targets().model');
  assert.ok(M.E != null && M.conf !== 'calibrating', 'the seed has a learned burn');
  for (const [name, html] of [['Food', run(c, 'foodSummary(targets(), totals(todayKey()))')], ['Eating', run(c, 'burnCard()')], ['Brief', run(c, 'briefWeek()')], ['Heart', run(c, 'hrvSection(true)')]]) {
    const text = html.replace(/<[^>]*>/g, ' ');
    assert.doesNotMatch(text, /±|\(95%\)|Calibrating|\bGood\b|\bTight\b|\bRough\b/, name);
    assert.match(html, /class="sure" role="img" aria-label="[^"]+"/, name);
  }
  assert.match(run(c, 'burnCard()'), new RegExp(`aria-label="±${run(c, 'fmt(1.96 * targets().model.sd)')} kcal a day \\(95% interval\\)"`));
  // Wider when less sure: the formula's guess is wider than a learned burn, and the bar never vanishes or overflows.
  const w = h => +/width:(\d+)%/.exec(h)[1];
  assert.ok(w(run(c, 'burnSure({ E: null })')) > w(run(c, 'burnSure(targets().model)')));
  assert.strictEqual(w(run(c, 'sure(0.001, "x")')), 8); assert.strictEqual(w(run(c, 'sure(9, "x")')), 100); assert.strictEqual(run(c, 'sure(NaN, "x")'), '');
  // The why sheet still has the exact interval.
  assert.match(run(c, 'EVID.burn.b()'), /±[\d,]+ kcal \(95%\)/);
});
test('what changed on the brief: each grade carries an arrow and last week\'s figure, from the same facts', c => {
  c.raw = seedV3(); run(c, 'S = sanitize(raw); var SCRUB = {}, PRESS = {}, SWIPE = {};');
  for (const f of ['ui.js', 'view-watch.js', 'view-review.js', 'week.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), c, { filename: f });
  // Protein doubled over the last seven days: the grade's figure goes up, and last week's is beside it.
  run(c, `for (const k of range(7)) if (S.food[k]) S.food[k].forEach(e => { if (e.id === 'whey') e.q = 3; }); memo.clear()`);
  const B = run(c, 'briefData()'), P = run(c, 'briefData(shift(todayKey(), -7))');
  const now = B.all.Protein, was = P.all.Protein;
  assert.ok(now && was && now.n.v > was.n.v, `${now?.v} vs ${was?.v}`);
  const html = run(c, 'briefCard()');
  assert.match(html, new RegExp(`Protein</span><span class="bv">[^<]*<span class="bchg good"[^>]*>↑ from ${Math.round(was.n.v)} g</span>`));
  assert.deepStrictEqual(run(c, 'briefNum("3/12 meals at 35 g")'), { v: 0.25, s: '3/12', a: '3', d: 12 });
  assert.strictEqual(run(c, 'briefNum("8,887")').v, 8887);
  // Level when it moved under 3%, and "new" for a line that was not there a week ago.
  assert.match(run(c, 'briefChange({ t: "X", n: { v: 100 } }, { all: { X: { v: "101", n: { v: 101, s: "101" } } } }, "up")'), /→ same/);
  assert.match(run(c, 'briefChange({ t: "Y", n: { v: 1 } }, { all: {} }, "up")'), /new/);
});
test('the week in review: what moved is only a change clear of the spread, then the week focus; the rest held', c => {
  c.raw = seedV3(); run(c, 'S = sanitize(raw); var SCRUB = {}, PRESS = {}, SWIPE = {};');
  for (const f of ['ui.js', 'view-watch.js', 'week.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), c, { filename: f });
  run(c, 'memo.clear()');
  const C = run(c, 'weekReview(weekEnd())'), R = run(c, 'weekRows(weekEnd())');
  assert.deepStrictEqual(C.map(x => x.k), ['moved', 'focus']);
  // What held is everything with two weeks to compare that did not move clearly: never in both.
  const Mv = run(c, 'weekMoves(weekEnd())');
  for (const h of Mv.held) assert.ok(!Mv.moved.some(m => m.t === h.t), h.t);
  assert.strictEqual(C[1].body, run(c, 'esc(weekFocus(weekRows(weekEnd())).t)'));
  const clear = R.rows.filter(r => r.now != null && r.C?.clear).map(r => r.key);
  for (const r of R.rows.filter(r => r.now != null && r.was != null && !r.C?.clear)) assert.doesNotMatch(C[0].body, new RegExp(`>${r.label}\\b`), `${r.key} did not move clearly`);
  assert.ok(clear.length || /Weight|Nothing past/.test(C[0].body));
  // Shown until put away, never after the week is over; read is per week. On a Sunday before 17:00 last week's card
  // has gone (seven days past its end) and this week's has not come: nothing is shown then, by design.
  const now = new Date();
  if (now.getDay() === 0 && now.getHours() < 17) { assert.strictEqual(run(c, 'weekDue()'), ''); return; }
  assert.match(run(c, 'weekDue()'), /data-act="ritual"[\s\S]*<dt>Moved<\/dt>[\s\S]*<dt>Next week<\/dt>/);
  assert.doesNotMatch(run(c, 'weekDue()'), /<dt>Held<\/dt>/);
  run(c, 'S.meta.wk = weekEnd()'); assert.strictEqual(run(c, 'weekDue()'), '');
});
test('no dead code: every top-level function in the app is used somewhere else', () => {
  const { unused, PINNED } = require('./dead.js');
  assert.deepStrictEqual(unused(), [], 'delete these, or call them');
  const me = fs.readFileSync(__filename, 'utf8'), app = fs.readFileSync(path.join(root, 'hrv.js'), 'utf8');
  for (const n of Object.keys(PINNED)) assert.ok(app.includes(`function ${n}(`) && me.includes(`${n}(`), `${n} is kept for its test`);
  // A function defined and never called is caught.
  const p = path.join(root, 'lab.js'), t = fs.readFileSync(p);
  try { fs.appendFileSync(p, '\nfunction neverCalledAnywhere() { return 1; }\n'); assert.deepStrictEqual(unused(), ['lab.js: neverCalledAnywhere']); }
  finally { fs.writeFileSync(p, t); }
});
test('no error is swallowed without a reason: a silent catch says why on its line, the rest go to the error log', () => {
  const { assets, lazy } = require('./stamp.js'), bad = [];
  for (const f of [...assets().filter(f => f.endsWith('.js')), ...lazy()])
    fs.readFileSync(path.join(root, f), 'utf8').split('\n').forEach((l, i) => {
      const silent = /catch\s*(\(\s*\w*\s*\))?\s*\{\s*\}|\.catch\(\(\) => (\{\}|null)\)/.test(l), why = /\/\/ \S|\/\* \S/.test(l.replace(/^.*?(catch)/, '$1'));
      if (silent && !why) bad.push(`${f}:${i + 1}`);
    });
  assert.deepStrictEqual(bad, []);
});
test('every script reports that it loaded, as its last statement', () => {
  for (const f of scripts) {
    const t = fs.readFileSync(path.join(root, f), 'utf8').trimEnd();
    assert.ok(t.endsWith(`(self.LOADED ||= []).push('${f}');`), f);
  }
});
test('no two files declare the same name, and none hides a browser built-in', () => {
  // A name declared twice stops the second file from loading at all (const, let) or silently replaces the
  // first (function). A browser built-in such as history or close, redeclared, breaks the page in ways a
  // test in Node never sees.
  const BUILTIN = ['history', 'location', 'close', 'open', 'name', 'status', 'top', 'parent', 'self', 'frames', 'length', 'origin',
    'event', 'print', 'alert', 'confirm', 'prompt', 'stop', 'focus', 'blur', 'find', 'scroll', 'screen', 'navigator', 'document',
    'performance', 'crypto', 'caches', 'fetch', 'external', 'menubar', 'toolbar', 'opener', 'closed', 'Image', 'Option', 'Audio'];
  const seen = {};
  for (const f of scripts) {
    const t = fs.readFileSync(path.join(root, f), 'utf8');
    for (const m of t.matchAll(/^(?:async\s+)?(?:const|let|var|function\*?|class)\s+([A-Za-z_$][\w$]*)/gm)) (seen[m[1]] ||= []).push(f);
    // const a = 1, b = 2 on one top-level line
    for (const m of t.matchAll(/^(?:const|let|var)\s+([^;=\n]+=[^\n]*)$/gm)) for (const n of m[1].matchAll(/,\s*([A-Za-z_$][\w$]*)\s*=/g)) if (!/[([{]/.test(m[1].split(n[0])[0].slice(-1))) (seen[n[1]] ||= []).push(f);
  }
  const dup = Object.entries(seen).filter(([, fs2]) => fs2.length > 1).map(([n, fs2]) => `${n} in ${fs2.join(', ')}`);
  assert.deepStrictEqual(dup, [], 'declared twice');
  const hit = BUILTIN.filter(n => seen[n]).map(n => `${n} in ${seen[n].join(', ')}`);
  assert.deepStrictEqual(hit, [], 'hides a browser built-in');
});
test('the scanner list: real barcodes, panels that add up, India covered, and a pack becomes a food', () => {
  const ctx = { self: {} }; ctx.self = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'products.js'), 'utf8'), ctx);
  const L = ctx.OFFDB.split('\n'), bad = [];
  let india = 0;
  const codes = new Set();
  for (const line of L) {
    const [code, n, , , , , k, p, c, ft, fb] = line.split('|'), x = v => (v === '' ? null : +v);
    if (codes.has(code)) bad.push(`${code} twice`); codes.add(code);
    if (!/^\d{8,14}$/.test(code) || !n || !(x(k) >= 0)) bad.push(line);
    if (code.startsWith('890')) india++;
    if (x(c) != null && x(ft) != null && x(k) > 20) { const e = 4 * x(p) + 4 * x(c) + 9 * x(ft) + 2 * (x(fb) || 0); if (Math.abs(e - x(k)) / x(k) > 0.36) bad.push(`${code} ${n}: ${k} kcal vs ${Math.round(e)}`); }
  }
  assert.deepStrictEqual(bad.slice(0, 5), []);
  assert.ok(india > 10000, `${india} Indian packs`);
  const c = sandbox();
  vm.runInContext(fs.readFileSync(path.join(root, 'products.js'), 'utf8').replace('self.OFFDB', 'var OFFDB'), c);
  vm.runInContext(fs.readFileSync(path.join(root, 'scan.js'), 'utf8').replace("FLING.scanagain", "var FLING = {}; FLING.scanagain"), c);
  const f = run(c, `(() => { const map = new Map(); for (const l of OFFDB.split('\\n')) map.set(l.slice(0, l.indexOf('|')), l); OFF = { map, rows: [] }; return food('b8901262010023'); })()`);
  assert.ok(f && f.k > 0 && f.g > 0 && f.c != null && /amul/i.test(f.n), JSON.stringify(f));
  assert.strictEqual(run(c, `eanOK('8901262010023')`), true);
  assert.strictEqual(run(c, `eanOK('8901262010024')`), false);
  assert.strictEqual(run(c, `cleanFood({ id: 'x1', n: 'Bar', k: 200, bc: '8901262010023' }).bc`), '8901262010023');
});
test('whole foods from OpenNutrition: every one traced to a food table, and its energy agrees with its macros', () => {
  const ctx = { self: {} }; ctx.self = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'whole.js'), 'utf8'), ctx);
  const L = ctx.ONDB.split('\n'), bad = [];
  for (const line of L) {
    const [id, n, u, g, k, p, c, ft, fb, , tabs] = line.split('|').map((v, i) => (i > 2 && i < 10 && v !== '' ? +v : v));
    if (!id || !n || !u || !(g > 0) || !tabs) bad.push(line);
    const e = 4 * p + 4 * c + 9 * ft + 2 * (fb || 0);
    if (k > 30 && Math.abs(e - k) / k > 0.35) bad.push(`${n}: ${k} kcal vs ${Math.round(e)}`);
  }
  assert.deepStrictEqual(bad.slice(0, 5), []);
  assert.ok(L.length > 3000, `${L.length} foods`);
});
test('Indian recipes from INDB: each with a serving, energy that agrees with its macros, and no frying oil counted as eaten', () => {
  const ctx = { self: {} }; ctx.self = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'indb.js'), 'utf8'), ctx);
  const L = ctx.INDBD.split('\n'), bad = [];
  for (const line of L) {
    const [id, n, u, g, k, p, c, ft, fb] = line.split('|').map((v, i) => (i > 2 && v !== '' ? +v : v));
    if (!/^(ASC|BFP|OSR)\d{3}$/.test(id) || !n || !u || !(g >= 10 && g <= 500)) bad.push(line);
    if (k > 30 && Math.abs(4 * p + 4 * c + 9 * ft + 2 * (fb || 0) - k) / k > 0.3) bad.push(`${n}: ${k} kcal`);
    if (ft > 35 && !/mayonnaise|dressing|tartare/i.test(n)) bad.push(`${n}: ${ft} g fat`);
  }
  assert.deepStrictEqual(bad.slice(0, 5), []);
  assert.ok(L.length > 800, `${L.length} recipes`);
  assert.ok(L.some(l => /^ASC144\|Idli\|1 idli \(25 g\)/.test(l)), 'an idli is one idli');
  assert.ok(!L.some(l => /\|Poori\|/.test(l)), 'a poori with its whole kadai of oil is left out');
});
// ---------- wear time ----------
// A day of 5-minute heart rate: worn from hour a to hour b (bins with a reading), nothing outside.
function hrDay(a, b, fill = 60) { return Array.from({ length: 288 }, (_, i) => i >= a * 12 && i < b * 12 ? fill : 0); }
test('wear time: an hour or more without heart rate is non-wear, shorter gaps are not, and 10 h makes a valid day', c => {
  c.d = hrDay(0, 24); c.d[100] = c.d[101] = c.d[102] = 0;
  assert.strictEqual(run(c, 'wornMin(d)'), 1440, 'a 15-minute gap is still worn');
  c.d2 = hrDay(7, 15);
  assert.strictEqual(run(c, 'wornMin(d2)'), 480);
  run(c, `S.hrd[shift(todayKey(), -2)] = d2; S.hrd[shift(todayKey(), -3)] = d; S.steps[shift(todayKey(), -2)] = 3000; S.steps[shift(todayKey(), -3)] = 9000; S.steps[shift(todayKey(), -60)] = 7000; S.manual.steps[shift(todayKey(), -4)] = true; S.steps[shift(todayKey(), -4)] = 5000; S.hrd[shift(todayKey(), -4)] = d2;`);
  assert.deepStrictEqual(run(c, '[-2, -3, -60].map(i => validDay(shift(todayKey(), i)))'), [false, true, null]);
  // The short day's steps are out; an unknown day is kept (not called valid); a count you typed stands.
  assert.deepStrictEqual(run(c, '[-2, -3, -60, -4].map(i => stepsOn(shift(todayKey(), i)))'), [null, 9000, 7000, 5000]);
  const R = run(c, 'stepRun(range(7))');
  assert.deepStrictEqual([R.vals.sort(), R.out.length, R.valid], [[5000, 9000], 1, 1]);
  assert.strictEqual(run(c, 'wearNote(range(7))'), '1 day left out: watch worn under 10 h');
  // Older days keep their worn minutes from a history file.
  run(c, `S.wx[shift(todayKey(), -60)] = { wm: 420 }; memo.clear()`);
  assert.strictEqual(run(c, 'validDay(shift(todayKey(), -60))'), false);
});
test('wear time: a night is used only if the watch was on through it', c => {
  const k = run(c, 'shift(todayKey(), -1)'), p = run(c, 'shift(todayKey(), -2)');
  // Asleep 23:00 to 07:00; heart rate all evening and all morning.
  run(c, `S.sleepx['${k}'] = { d: 90, l: 300, r: 90, w: 0, on: -60, off: 420 }; S.sleep['${k}'] = 8;`);
  c.ev = hrDay(0, 24); c.mo = hrDay(0, 24);
  run(c, `S.hrd['${p}'] = ev; S.hrd['${k}'] = mo;`);
  assert.deepStrictEqual(run(c, `[nightWorn('${k}'), sleepOn('${k}')]`), [true, 8]);
  // Off the wrist from 02:00 to 04:00: the "sleep" may be a watch on the table.
  c.mo2 = hrDay(0, 24); for (let i = 24; i < 48; i++) c.mo2[i] = 0;
  const d = run(c, `S.hrd['${k}'] = mo2; memo.clear(); [nightWorn('${k}'), sleepOn('${k}'), midpoint('${k}'), sleepStats(7).n, sleepStats(7).out]`);
  assert.deepStrictEqual(d, [false, null, null, 0, 1]);
  // No 5-minute data for the night: unknown, so it is kept.
  run(c, `delete S.hrd['${p}']; memo.clear()`);
  assert.deepStrictEqual(run(c, `[nightWorn('${k}'), sleepOn('${k}')]`), [null, 8]);
  // Typed sleep always stands.
  run(c, `S.hrd['${p}'] = ev; S.hrd['${k}'] = mo2; S.manual.sleep['${k}'] = true; memo.clear()`);
  assert.strictEqual(run(c, `sleepOn('${k}')`), 8);
});
test('wear time: the burn model and the long game leave out short days, and a sync keeps worn minutes past 45 days', c => {
  // 28 days at 10,000 steps worn all day; then 6 days at 1,000 worn 3 h.
  for (let i = 1; i <= 28; i++) run(c, `S.steps[shift(todayKey(), -${i})] = ${i <= 6 ? 1000 : 10000}; S.hrd[shift(todayKey(), -${i})] = ${JSON.stringify(hrDay(0, i <= 6 ? 3 : 24))}`);
  run(c, 'memo.clear()');
  assert.strictEqual(run(c, 'energyModel().stepMean'), 10000);
  const st = run(c, "markers().find(m => m.id === 'steps')");
  assert.strictEqual(st.raw, 10000);
  assert.ok(/6 days left out: watch worn under 10 h/.test(st.s), st.s);
  // Fewer than 4 valid days this week: the step figure for targets comes from four weeks.
  assert.strictEqual(run(c, 'liveTargets().steps'), 10000);
  assert.deepStrictEqual(run(c, 'stepRun(range(28, shift(todayKey(), -1)))').valid, 22);
  // A sync with the day's heart rate: worn minutes are kept with the day, so they outlive the 45-day curve.
  const old = run(c, 'shift(todayKey(), -80)');
  run(c, `mergeSync({ days: { '${old}': { st: 4000, hd: ${JSON.stringify(hrDay(8, 14))} } } })`);
  assert.deepStrictEqual(run(c, `[S.hrd['${old}'], S.wx['${old}'].wm, validDay('${old}'), stepsOn('${old}')]`), [null, 360, false, null]);
});
// ---------- sleep stages describe, never decide ----------
test('sleep: every conclusion is the same whatever the watch called deep, light or REM', c => {
  c.raw = seedV3(); run(c, 'S = sanitize(raw)');
  // 40 nights with stages, at a varying length and time, with morning checks and food beside them.
  for (let i = 0; i < 40; i++) {
    const k = run(c, `shift(todayKey(), -${i})`), tot = 380 + (i * 37) % 120, on = -90 + (i * 23) % 80;
    run(c, `S.sleepx['${k}'] = { d: ${Math.round(tot * 0.2)}, l: ${tot - Math.round(tot * 0.2) - Math.round(tot * 0.22)}, r: ${Math.round(tot * 0.22)}, w: 20, on: ${on}, off: ${on + tot + 20}, hr: ${52 + i % 5} }; S.sleep['${k}'] = ${Math.round(tot / 6) / 10};
      S.hrv['${k}'] = { rmssd: ${40 + (i * 7) % 15}, hr: ${55 + i % 4}, t: Date.parse('${k}T07:00') }`);
  }
  const all = () => run(c, `memo.clear(), JSON.stringify([readiness(), recoveryScore(), sleepStats(14), sleepStats(28), sri(), socialJetlag(), markers(), allLinks(), headline()])`);
  const before = all();
  // The same nights, the stages shuffled: deep and REM swapped and halved into light.
  run(c, `for (const x of Object.values(S.sleepx)) { const d = x.d, r = x.r; x.d = Math.round(r / 2); x.r = Math.round(d / 2); x.l += d + r - x.d - x.r; }`);
  assert.strictEqual(all(), before);
});
// ---------- watch against strap, by effort ----------
// Paired workouts: strap sessions with the watch's average over the same time. sw: [[watch, strap], ...].
function pairUp(c, sw) {
  run(c, 'S.cardio = {}; S.pairs = {}');
  sw.forEach(([w, st], i) => {
    const t = Date.parse('2026-11-01T07:00:00Z') + i * 864e5, k = run(c, `dk(new Date(${t}))`);
    run(c, `(S.cardio['${k}'] ||= []).push({ t: ${t}, dur: 1800, avg: ${st}, max: ${st + 15}, z: [0, 1800, 0, 0] }); S.pairs['${t}'] = { a: ${w}, n: 300 }; memo.clear()`);
  });
}
test('watch workout heart rate: a fixed shift from 3 pairs, a line by effort from 6 over 30 bpm', c => {
  // The watch reads low, more so the harder it gets: strap = 1.25 × watch − 25, give or take a beat.
  const line = w => Math.round(1.25 * w - 25);
  pairUp(c, [[100, line(100)], [104, line(104)], [108, line(108) + 1]]);
  let C = run(c, 'calibration()');
  assert.ok(C.exOn && !C.lineOn, 'three pairs: the fixed shift only');
  assert.strictEqual(run(c, 'Math.round(watchFix(150))'), Math.round(150 - C.ex.bias));
  // Six pairs, but all easy: too narrow a range for a line.
  pairUp(c, [100, 102, 104, 106, 108, 110].map(w => [w, line(w)]));
  C = run(c, 'calibration()');
  assert.ok(!C.lineOn && C.line.span < 30, `span ${C.line.span}`);
  // Six pairs from easy to hard: the line, with its residual error, and corrections that follow effort.
  pairUp(c, [[100, line(100) + 1], [110, line(110) - 1], [120, line(120)], [130, line(130) + 1], [140, line(140) - 1], [150, line(150)]]);
  C = run(c, 'calibration()');
  assert.ok(C.lineOn, JSON.stringify(C.line));
  assert.ok(Math.abs(C.line.m - 1.25) < 0.05 && C.line.se < 1.5, JSON.stringify(C.line));
  assert.ok(Math.abs(run(c, 'watchFix(150)') - line(150)) < 2 && Math.abs(run(c, 'watchFix(100)') - line(100)) < 2, 'right at both ends, where one shift cannot be');
  // A watch workout is counted on the strap's scale through the line.
  const k = run(c, 'shift(todayKey(), -1)'), s0 = run(c, `Date.parse('${k}T18:00:00')`);
  run(c, `S.ex['${k}'] = [{ s: ${s0}, e: ${s0 + 1800000}, k: 'Run', src: 'Gadgetbridge', h: [[150, 1800]] }]; memo.clear()`);
  const X = run(c, `sessions('${k}').find(x => x.src === 'watch')`);
  assert.ok(X.corrected && Math.abs(X.avg - line(150)) < 2, JSON.stringify(X));
  // Pairs that scatter with no steady slope: the fixed shift stays.
  pairUp(c, [[100, 160], [110, 100], [120, 165], [130, 105], [140, 150], [150, 110]]);
  C = run(c, 'calibration()');
  assert.ok(!C.lineOn && C.exOn, JSON.stringify(C.line));
});
// ---------- resting pairs and agreement by intensity ----------
test('a resting pair: the strap over the last 3 of 5 still minutes, refused when too few or too noisy beats', c => {
  const t0 = Date.parse('2026-11-20T07:00:00Z');
  c.mk = (rrOf, n = 400) => { const b = []; let t = t0; for (let i = 0; i < n; i++) { const rr = rrOf(i); t += rr; b.push([t, rr]); } return b; };
  const R = run(c, `calrFromBeats(${t0}, mk(i => 1000 + 20 * Math.sin(i / 2.4)))`);
  assert.ok(R.ok && Math.abs(R.s - 60) < 0.5 && R.q === 100, JSON.stringify(R));
  assert.strictEqual(R.ws, t0 + 120000, 'the pair is keyed by the start of the measured 3 minutes');
  assert.ok(!run(c, `calrFromBeats(${t0}, mk(i => 1000, 150))`).ok, 'beats stop after 2.5 minutes: refused');
  assert.ok(!run(c, `calrFromBeats(${t0}, mk(i => 1000 + (i % 3 === 0 ? (i % 2 ? 300 : -300) : 0)))`).ok, 'a third of beats 300 ms off: refused');
});
test('resting pairs and watch minutes: kept by sanitize, asked of Health Connect, filled in from its answer', c => {
  c.raw = { calr: { '1795000000000': { s: 61.2, d: 180, q: 99, w: 64 }, 'nope': { s: 60 }, '1795000100000': { s: 500 } }, wmin: { '1795000000000': [120, null, 'x'], '1795000200000': ['a'] } };
  const S2 = run(c, 'sanitize(raw)');
  assert.deepStrictEqual(S2.calr, { '1795000000000': { s: 61.2, d: 180, q: 99, w: 64 } });
  assert.deepStrictEqual(S2.wmin, { '1795000000000': [120, null, null] });
  // A strap session yesterday with a 10-minute trace, and a resting pair this morning still waiting for the watch.
  const t = Date.now() - 864e5, ws = Date.now() - 3600e3, k = run(c, `dk(new Date(${t}))`);
  run(c, `S.cardio = { '${k}': [{ t: ${t}, dur: 600, avg: 130, max: 150, z: [0, 600, 0, 0], tr: Array(120).fill(130) }] }; S.calr = { '${ws}': { s: 62, d: 180, q: 100 } }; S.wmin = {}; S.pairs = {}`);
  const W = run(c, 'calWindows(3)');
  assert.ok(W.some(w => w[0] === t && w[1] === t + 600000 && w.length === 2), 'the session as a whole');
  assert.strictEqual(W.filter(w => w[2] === 20).length, 10, 'each of its 10 minutes');
  assert.ok(W.some(w => w[0] === ws && w[1] === ws + 180000 && w[2] === 3), 'the resting pair, 3 readings enough');
  run(c, `mergeSync({ win: [{ s: ${ws}, e: ${ws + 180000}, a: 65.4, n: 4 }, { s: ${t + 60000}, e: ${t + 120000}, a: 127, n: 55 }, { s: ${t}, e: ${t + 600000}, a: 128, n: 600 }] })`);
  assert.deepStrictEqual(run(c, `S.calr['${ws}'].h`), { a: 65.4, n: 4 });
  assert.strictEqual(run(c, `S.wmin['${t}'][1]`), 127);
  assert.strictEqual(run(c, `S.wmin['${t}'].length`), 10);
  assert.deepStrictEqual(run(c, `S.pairs['${t}']`), { a: 128, n: 600 }, 'the whole-session pair as before');
  assert.ok(!run(c, 'calWindows(3)').some(w => w[0] === ws), 'a pair with the watch in is not asked for again');
  assert.deepStrictEqual(run(c, 'memo.clear(), calPairs().same.map(x => [x.w, x.s, x.src])'), [[65.4, 62, 'hc']]);
});
test('agreement by intensity: close at easy effort, off when hard, "needs more" when thin', c => {
  run(c, "S.profile.dob = '1990-01-01'; S.hrv = {}; S.rhr = {}; S.cardio = {}; S.wmin = {}; S.calr = {}; memo.clear()");
  const H = run(c, 'hrProfile()'), R = H.max - H.rest, at = f => Math.round(H.rest + f * R);
  // Four sessions, each 10 steady minutes easy, 10 moderate, 10 hard. The watch is within a beat when easy, and
  // reads 12 ± 8 low when hard.
  for (let s = 0; s < 4; s++) {
    const t = Date.parse('2026-11-01T07:00:00Z') + s * 864e5, k = run(c, `dk(new Date(${t}))`), tr = [], wm = [];
    [[0.45, i => (i % 3) - 1], [0.7, i => (i % 5) - 2], [0.9, i => -12 + ((i * 7 + s * 3) % 17) - 8]].forEach(([f, err]) => {
      for (let i = 0; i < 10; i++) { const hr = at(f) + (i % 2); for (let j = 0; j < 12; j++) tr.push(hr); wm.push(hr + err(i)); }
    });
    run(c, `(S.cardio['${k}'] ||= []).push({ t: ${t}, dur: 1800, avg: 140, max: 170, z: [0, 1800, 0, 0], tr: ${JSON.stringify(tr)} }); S.wmin['${t}'] = ${JSON.stringify(wm)}`);
  }
  run(c, 'memo.clear()');
  const B = Object.fromEntries(run(c, 'calBands()').map(b => [b.id, b]));
  assert.strictEqual(B.rest.verdict, 'need');
  assert.strictEqual(B.easy.verdict, 'trust', JSON.stringify(B.easy));
  assert.ok(B.easy.n >= 30 && B.easy.sessions === 4);
  assert.ok(['off', 'rough'].includes(B.hard.verdict) && B.hard.A.bias < -8, JSON.stringify(B.hard));
  assert.ok(B.hard.bhi < 0, 'the hard bias is clear of zero across sessions');
  // The change of pace between bands is not counted: the first minute after each jump is left out.
  assert.strictEqual(B.easy.n + B.mod.n + B.hard.n, 4 * (30 - 3));
  // One session alone: every band needs more.
  run(c, `for (const k of Object.keys(S.cardio).slice(1)) delete S.cardio[k]; memo.clear()`);
  assert.ok(run(c, 'calBands()').every(b => b.verdict === 'need'));
});
// ---------- protein at each main meal ----------
test('protein per meal: counted once for every screen, the short meal named, foods from your own log suggested', c => {
  run(c, "S.food = {}; S.freq = { breakfast: { poha: 9, whey: 3 }, lunch: { usal: 5, chapati: 8 }, snack: {}, dinner: { chapati: 6 } }; memo.clear()");
  const T = run(c, 'targets()'), pm = T.perMeal;
  // 10 days: breakfast poha only (short), lunch and dinner with usal and curd enough.
  const big = Math.ceil(pm / 2);
  for (let i = 0; i < 10; i++) {
    const k = run(c, `shift(todayKey(), -${i})`);
    run(c, `S.food['${k}'] = [{ id: 'poha', n: 'Poha', m: 'breakfast', q: 1, k: 250, p: 5 }, { id: 'x1', n: 'A', m: 'lunch', q: 1, k: 300, p: ${big} }, { id: 'x2', n: 'B', m: 'lunch', q: 1, k: 300, p: ${big} }, { id: 'x3', n: 'C', m: 'dinner', q: 1, k: 400, p: ${pm} }]`);
  }
  run(c, 'memo.clear()');
  const P = run(c, 'proteinMeals()');
  assert.strictEqual(P.tot, 30); assert.strictEqual(P.hit, 20);
  assert.strictEqual(P.short.m, 'breakfast'); assert.strictEqual(P.short.gap, pm - 5);
  assert.ok(P.fix.length >= 1 && P.fix.every(f => f.p >= 5), JSON.stringify(P.fix));
  assert.ok(P.fix.some(f => f.id === 'whey'), 'whey is in your own breakfasts and closes the gap');
  assert.ok(!P.fix.some(f => f.id === 'poha' || f.id === 'chapati'), 'low-protein foods are never suggested');
  assert.strictEqual(P.rows[0].cells.filter(v => v != null).length, 10);
  // Insights counts the same meals the same way.
  const IP = run(c, 'intakePatterns()');
  assert.deepStrictEqual([IP.protein.hit, IP.protein.tot], [20, 30]);
});
// ---------- what moves your HRV ----------
test('HRV drivers: t and Benjamini–Hochberg are right, a real effect holds, a null one does not, thin ones wait', c => {
  // Student's t: two-sided p of 2.228 on 10 df is 0.05; of 1.96 on a huge df, 0.05.
  assert.ok(Math.abs(run(c, 'tP2(2.228, 10)') - 0.05) < 0.001 && Math.abs(run(c, 'tP2(1.96, 1e6)') - 0.05) < 0.001);
  assert.deepStrictEqual(run(c, 'bhAdjust([0.01, 0.04, 0.03, 0.2]).map(x => Math.round(x * 1000) / 1000)'), [0.04, 0.053, 0.053, 0.2]);
  run(c, "S.hrv = {}; S.sleep = {}; S.cardio = {}; S.lifts = {}; S.steps = {}; S.food = {}; memo.clear()");
  // 120 mornings. A hard session every third day lowers the next morning by about 18%; sleep under 7 h on alternate
  // days (independent of the hard days) does nothing. A small wobble on top.
  for (let i = 120; i >= 1; i--) {
    const k = run(c, `shift(todayKey(), -${i})`), prev = run(c, `shift('${k}', -1)`), hard = i % 3 === 0, wob = Math.sin(i * 1.7) * 0.08;
    if (hard) run(c, `S.cardio['${prev}'] = [{ t: Date.parse('${prev}T18:00'), dur: 2400, avg: 160, max: 180, z: [0, 600, 1500, 300] }]`);
    run(c, `S.sleep['${k}'] = ${i % 2 ? 6.2 : 7.8}; S.hrv['${k}'] = { rmssd: ${Math.exp(Math.log(50) + (hard ? -0.2 : 0) + wob)}, hr: 58 }`);
  }
  run(c, 'memo.clear()');
  const D = run(c, 'hrvDrivers()'), F = Object.fromEntries(D.factors.map(f => [f.id, f]));
  assert.ok(F.hard.holds && F.hard.eff < -12 && F.hard.hi < 0, JSON.stringify(F.hard));
  assert.ok(F.sleep.status === 'tested' && !F.sleep.holds, JSON.stringify(F.sleep));
  assert.strictEqual(F.late.status, 'need', 'no dinner times logged: not tested');
  assert.ok(D.tested >= 2 && F.hard.q >= F.hard.p, 'the corrected p is never below the raw one');
});
// ---------- training load ----------
test('training load: Edwards zone TRIMP from the strap, the watch only once matched, the rest left out and named', c => {
  run(c, "S.profile.dob = '1990-01-01'; S.cardio = {}; S.pairs = {}; S.ex = {}; S.lifts = {}; memo.clear()");
  const H = run(c, 'hrProfile()');
  // 10 min at 55%, 10 at 75%, 10 at 95% of max: 10×1 + 10×3 + 10×5 = 90.
  c.h = [[Math.round(H.max * 0.55), 600], [Math.round(H.max * 0.75), 600], [Math.round(H.max * 0.95), 600], [Math.round(H.max * 0.4), 600]];
  assert.strictEqual(Math.round(run(c, 'trimpOf(h).load')), 90);
  const k = run(c, 'shift(todayKey(), -1)'), t = run(c, `Date.parse('${k}T07:00:00')`), t2 = run(c, `Date.parse('${k}T18:00:00')`);
  // A strap session with its trace: 30 min at 75% of max = 90.
  run(c, `S.cardio['${k}'] = [{ t: ${t}, dur: 1800, avg: ${Math.round(H.max * 0.75)}, max: ${Math.round(H.max * 0.8)}, z: [0, 0, 1800, 0], tr: Array(360).fill(${Math.round(H.max * 0.75)}) },
    { t: ${t + 7200000}, dur: 1200, m: 1, eff: 'mod', z: [0, 1200, 0, 0] }];
    S.ex['${k}'] = [{ s: ${t2}, e: ${t2 + 1800000}, k: 'Run', src: 'Gadgetbridge', h: [[${Math.round(H.max * 0.75)}, 1800]] }]; memo.clear()`);
  let X = run(c, `sessions('${k}')`);
  assert.strictEqual(Math.round(X.find(x => x.src === 'strap').load), 90);
  assert.deepStrictEqual(X.filter(x => x.src !== 'strap').map(x => [x.load, x.noLoad]), [[null, 'typed, no heart rate'], [null, 'watch not yet matched to the strap']]);
  let L = run(c, 'trainingLoad()');
  assert.deepStrictEqual([Math.round(L.week), L.usual, L.mono, L.out.length], [90, null, null, 2], 'one session, under 4 weeks of records: no usual, no monotony');
  // Three paired workouts later, the watch is on the strap's scale and its run counts.
  [2, 3, 4].forEach(i => { const ti = Date.parse('2026-10-01T07:00:00Z') + i * 864e5, kk = run(c, `dk(new Date(${ti}))`); run(c, `(S.cardio['${kk}'] ||= []).push({ t: ${ti}, dur: 1800, avg: 140, max: 160, z: [0, 1800, 0, 0] }); S.pairs['${ti}'] = { a: 135, n: 300 }`); });
  run(c, 'memo.clear()');
  X = run(c, `sessions('${k}').find(x => x.src === 'watch')`);
  assert.ok(X.load > 0 && X.corrected, JSON.stringify(X));
  L = run(c, 'trainingLoad()');
  assert.ok(L.usual != null && L.n7 === 2 && L.mono != null && L.out.length === 1, JSON.stringify(L));
  assert.strictEqual(run(c, 'trainingLoad().week'), run(c, `sessions('${k}').reduce((a, x) => a + (x.load || 0), 0)`));
});
test('every file the app loads later is in the version stamp, so none can be served stale', () => {
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  for (const f of ['products.js', 'whole.js', 'indb.js']) assert.ok(sw.includes(`'${f}'`), f);
  const { stamp } = require('./stamp.js'), before = stamp(), p = path.join(root, 'indb.js'), t = fs.readFileSync(p);
  try { fs.appendFileSync(p, '\n'); assert.notStrictEqual(stamp(), before, 'a change to indb.js changes the stamp'); } finally { fs.writeFileSync(p, t); }
});
test('a script that fails to load is caught before the app starts', () => {
  const t = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  assert.ok(t.indexOf('(function boot()') >= 0 && t.indexOf('(function boot()') < t.indexOf('let S = load()'));
});

test('error log: message, file:line, screen, time and version; the last 50 kept, a repeat counted, nothing else touched', c => {
  run(c, "var tab = 'food', overlay = null, pop = null, BUILD = 'abc123'");
  const data = run(c, 'localStorage.getItem(KEY)');
  run(c, "logError({ message: 'x is undefined', stack: 'TypeError: x is undefined\\n    at vFood (https://h/view-food.js?v=abc123:42:7)\\n    at render (https://h/app.js?v=abc123:100:3)' })");
  let L = run(c, 'errList()');
  assert.strictEqual(L.length, 1);
  assert.deepStrictEqual([L[0].m, L[0].at, L[0].s, L[0].v], ['x is undefined', 'view-food.js:42', 'food', 'abc123']);
  assert.ok(Math.abs(L[0].t - Date.now()) < 5000);
  // An ErrorEvent's own file and line win over the stack; the same error straight after is counted, not repeated.
  run(c, "logError('boom', { file: 'https://h/model.js?v=abc123', line: 7 }); logError('boom', { file: 'https://h/model.js?v=abc123', line: 7 })");
  L = run(c, 'errList()');
  assert.deepStrictEqual([L.length, L[0].at, L[0].n], [2, 'model.js:7', 2]);
  run(c, "overlay = { type: 'set', key: 'checks' }; for (let i = 0; i < 60; i++) logError('e' + i)");
  L = run(c, 'errList()');
  assert.strictEqual(L.length, 50);
  assert.deepStrictEqual([L[0].m, L[0].s, L[49].m], ['e59', 'set-checks', 'e10']);
  // Copy gives one line an error, newest first; a broken log reads as empty; the user's data is a different key.
  const text = run(c, 'errText()').split('\n');
  assert.strictEqual(text.length, 50);
  assert.ok(/\| abc123 \| set-checks \| \? \| e59$/.test(text[0]), text[0]);
  assert.strictEqual(run(c, 'localStorage.getItem(KEY)'), data);
  run(c, "localStorage.setItem(ERRKEY, '{oops')");
  assert.deepStrictEqual(run(c, 'errList()'), []);
  run(c, "logError(undefined); errClear()");
  assert.deepStrictEqual(run(c, 'errList()'), []);
  // A Kotlin crash: its file:line kept as sent.
  run(c, "logError('App closed by a crash: IllegalStateException', { at: 'Strap.kt:88', s: 'native' })");
  assert.deepStrictEqual(run(c, '[errList()[0].at, errList()[0].s]'), ['Strap.kt:88', 'native']);
});
test('error log: caught failures in a screen part and in a native event are logged, and it loads before every other script', () => {
  const ui = fs.readFileSync(path.join(root, 'ui.js'), 'utf8'), nat = fs.readFileSync(path.join(root, 'native.js'), 'utf8'), app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  assert.ok(/function part\([^]*?logError\(e\)/.test(ui.split('\n').find(l => l.startsWith('function part('))));
  assert.ok(/__fromNative[^\n]*logError\(e\)/.test(nat) && /function nat\([^\n]*logError\(e\)/.test(nat));
  assert.ok(/catch \(err\) \{\s*console\.error\(err\);\s*logError\(err\)/.test(app));
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8'), order = [...html.matchAll(/<script src="([a-z0-9-]+\.js)/g)].map(m => m[1]);
  assert.deepStrictEqual(order.slice(0, 2), ['lib.js', 'errlog.js']);
  assert.ok(fs.readFileSync(path.join(root, 'sw.js'), 'utf8').includes("'errlog.js'"));
});

test('the weigh-in dial: ticks of 0.1 kg, a notch each kg, nothing implausible, a spin that slows to rest', c => {
  assert.strictEqual(run(c, "dialSnap('weights', 81.3000001)"), 81.3);
  assert.strictEqual(run(c, "dialSnap('weights', 81.26)"), 81.3);
  assert.strictEqual(run(c, "dialSnap('weights', 12)"), 30, 'below the plausible range it stops at the lowest');
  assert.strictEqual(run(c, "dialSnap('weights', 900)"), 300);
  assert.strictEqual(run(c, "dialSnap('weights', NaN)"), null);
  assert.strictEqual(run(c, "dialSnap('weights', '81')"), null);
  assert.strictEqual(run(c, "dialSnap('waist', 20)"), 45, 'the tape follows the waist bounds of sane.js');
  assert.strictEqual(run(c, "dialSnap('waist', 84.74)"), 84.5);
  assert.deepStrictEqual(run(c, "[dialRange('weights'), dialRange('waist')]"), [[300, 3000], [90, 400]], 'the wheel runs 30.0 to 300.0 kg and 45 to 200 cm, the plausible range of sane.js');
  assert.deepStrictEqual(run(c, "[dialClamp('weights', 5), dialClamp('weights', 99999), dialClamp('weights', 814)]"), [300, 3000, 814]);
  // every tick is a tick, a whole kg is a notch
  assert.deepStrictEqual(run(c, "dialCross('weights', 813, 814)"), { ticks: 1, notches: 0 });
  assert.deepStrictEqual(run(c, "dialCross('weights', 819, 820)"), { ticks: 1, notches: 1 });
  assert.deepStrictEqual(run(c, "dialCross('weights', 805, 835)"), { ticks: 30, notches: 3 });
  assert.deepStrictEqual(run(c, "dialCross('weights', 820, 819)"), { ticks: 1, notches: 1 });
  // the wheel turns through one notch at most, and is continuous where a notch hands over to the next
  const a = run(c, "dialPose('weights', 819.999)"), b = run(c, "dialPose('weights', 820)");
  assert.ok(Math.abs(a.deg - (-25)) < 0.01 && b.deg === 0 && b.n === a.n + 1);
  // a spin: speed decays, distance is the same whatever the frame time, it stops at the ends
  const dist = dt => { let t = 500, v = 120, n = Math.round(1 / dt); for (let i = 0; i < n; i++) ({ t, v } = run(c, `dialGlide('weights', ${t}, ${v}, ${dt})`)); return t - 500; };
  assert.ok(Math.abs(dist(1 / 60) - dist(1 / 30)) < 1e-6, 'frame rate does not change how far it spins');
  assert.ok(dist(1 / 60) < 120 / 4 && dist(1 / 60) > 20, 'less than the no-friction limit, more than nothing');
  const end = run(c, "dialGlide('weights', 301, -500, 0.5)");
  assert.deepStrictEqual([end.t, end.v, end.hit], [300, 0, true], 'a hard spin down stops at 30.0 kg');
  assert.strictEqual(run(c, "dialLanding('weights', 800, 40)"), 810);
  assert.strictEqual(run(c, "dialLanding('weights', 304, -400)"), 300);
});
test('portions: a pinch snaps to ½, 1, 1½ or 2 and the stepper moves through the same stops', c => {
  assert.deepStrictEqual(run(c, "[0.2, 0.6, 0.76, 1.24, 1.26, 1.74, 1.76, 5].map(portionSnap)"), [0.5, 0.5, 1, 1, 1.5, 1.5, 2, 2]);
  assert.deepStrictEqual(run(c, "[portionPinch(1, 1.6), portionPinch(1, 0.4), portionPinch(1.5, 0.66), portionPinch(2, 1.2), portionPinch(3, 0.5), portionPinch(0.25, 4)]"), [1.5, 0.5, 1, 2, 1.5, 1]);
  assert.deepStrictEqual(run(c, "[portionStep(1, 1), portionStep(1, -1), portionStep(2, 1), portionStep(0.5, -1), portionStep(1.25, 1), portionStep(1.25, -1), portionStep(3, -1), portionStep(0.25, 1)]"), [1.5, 0.5, 2, 0.5, 1.5, 1, 2, 0.5]);
  assert.strictEqual(run(c, "portionSnap(NaN)"), 1);
  // live figures are the entry's own, scaled
  assert.deepStrictEqual(run(c, "portionMacros({ k: 210, p: 11.3 }, 1.5)"), { k: 315, p: 17 });
  // the food bounds still apply (a 5,000 kcal portion doubled is held back)
  assert.deepStrictEqual(run(c, "[portionOk({ k: 400 }, 2), portionOk({ k: 4000 }, 2)]"), [true, false]);
  assert.deepStrictEqual(run(c, "[0.5, 1, 1.5, 2].map(qtext)"), ['½', '1', '1½', '2']);
});
test('protein blocks: ten grams each, a part for the rest, the target line between them, new ones counted', c => {
  assert.deepStrictEqual(run(c, "blockPlan(84, 150)"), { size: 10, slots: 15, full: 8, part: 0.4, at: 15, crossed: false });
  const done = run(c, "blockPlan(150, 150)");
  assert.deepStrictEqual([done.full, done.part, done.crossed], [15, 0, true]);
  const over = run(c, "blockPlan(171, 150)");
  assert.deepStrictEqual([over.slots, over.full, over.part], [18, 17, 0.1], 'blocks go on past the line');
  assert.strictEqual(run(c, "blockPlan(900, 150).slots"), 19, 'a few past the line, no more');
  assert.strictEqual(run(c, "blockPlan(0, 150).full"), 0);
  assert.strictEqual(run(c, "blockPlan(100, 300).size"), 20);
  assert.deepStrictEqual(run(c, "[blocksNew(null, 8), blocksNew(5, 8), blocksNew(8, 5)]"), [0, 3, 0]);
});
test('milestones: confetti only for the first protein target of a week and a weekly goal kept', c => {
  // Wednesday 2025-01-08: Monday and Tuesday of that week are 6 and 7 January
  const first = (day, hits, T = 150) => run(c, `(() => { const P = ${JSON.stringify(hits)}; return firstProteinOfWeek('${day}', ${T}, k => P[k] || 0, weekStart, shift); })()`);
  assert.strictEqual(first('2025-01-08', { '2025-01-08': 152 }), true, 'nothing earlier in the week');
  assert.strictEqual(first('2025-01-08', { '2025-01-07': 155, '2025-01-08': 152 }), false, 'Tuesday already hit it');
  assert.strictEqual(first('2025-01-08', { '2025-01-05': 160, '2025-01-08': 152 }), true, 'a Sunday of the week before does not count');
  assert.strictEqual(first('2025-01-08', { '2025-01-08': 140 }), false, 'under the target is nothing');
  assert.strictEqual(first('2025-01-06', { '2025-01-06': 150 }), true, 'Monday itself, exactly on the target');
  assert.strictEqual(first('2025-01-08', { '2025-01-08': 152 }, 0), false, 'no target, no milestone');
  // a weekly goal kept, by the kind of goal the week review set
  const R = { rows: [{ key: 'protein', now: 140 }, { key: 'steps', now: 7000 }, { key: 'sleep', now: 6.9 }, { key: 'kcal', now: 1650 }], foodDays: 5, L: { per: 3, lifts: 3 } };
  const T = { protein: 150, stepGoal: 9000, kcal: 1600 }, OKX = { share: 0.9, steps: 0.8, sleepAvg: 6.5, kcal: 0.1 };
  const kept = why => run(c, `weekGoalKept('${why}', ${JSON.stringify(R)}, ${JSON.stringify(T)}, ${JSON.stringify(OKX)})`);
  assert.deepStrictEqual(['protein', 'steps', 'sleep', 'kcal', 'logging', 'lift', 'rate', 'nope'].map(kept), [true, false, true, true, true, true, false, false]);
  assert.strictEqual(run(c, `weekGoalKept('protein', { rows: [{ key: 'protein', now: null }], foodDays: 2, L: {} }, ${JSON.stringify(T)}, ${JSON.stringify(OKX)})`), false, 'a week without the days to say is not kept');
});
test('the liquid ring: tilt reads in the screen frame, is filtered, and the surface slops and settles', c => {
  const ang = (x, y, o) => run(c, `tiltAngle(${x}, ${y}, ${o || 0})`);
  assert.strictEqual(ang(0, 9.8), 0, 'upright');
  assert.ok(Math.abs(ang(-4.9, 8.49) - 30) < 0.1, 'turned 30° clockwise: gravity moves to the left of the phone');
  assert.ok(Math.abs(ang(4.9, 8.49) + 30) < 0.1);
  assert.strictEqual(ang(0, 0.4), null, 'flat on a table the angle is noise: held');
  assert.strictEqual(ang(NaN, 9), null);
  // the same tilt, however the screen is turned, is the same angle of the phone to the world
  assert.ok(Math.abs(ang(9.8, 0, 90)) < 0.1 && Math.abs(ang(0, -9.8, 180)) < 0.1 && Math.abs(ang(-9.8, 0, 270)) < 0.1, 'landscape and upside down read upright');
  assert.ok(Math.abs(ang(-9.8, 0) - 90) < 0.1 && Math.abs(ang(0, 9.8, 360)) < 0.1);
  // the filter moves part of the way, takes the short way round, and starts at the first sample
  assert.strictEqual(run(c, "lowpass(null, 12, 0.016)"), 12);
  const l = run(c, "lowpass(0, 40, 0.016)");
  assert.ok(l > 0 && l < 40 && l < 10, `a jump of 40° is not followed at once (${l})`);
  assert.ok(run(c, "lowpass(170, -170, 0.5)") > 170 || run(c, "lowpass(170, -170, 0.5)") < -170, 'across ±180 it goes the short way');
  assert.ok(Math.abs(run(c, "lowpass(0, 40, 5)") - 40) < 1e-3, 'given time it arrives');
  assert.ok(Math.abs(run(c, 'fluidSlope(30)') - Math.tan(Math.PI / 6)) < 1e-9 && run(c, 'fluidSlope(90)') < 2.3 && run(c, 'fluidSlope(null)') === 0, 'a tilt is a slope, held short of vertical');
});
// The water in the ring (fluidStep): helpers the tests read it with. The volume above the level, and the angle of the
// best straight line through the surface.
const FLUIDX = `const vol = F => F.h.reduce((a, b) => a + b, 0) * F.dx;
  const ang = F => { let a = 0, b = 0; for (let i = 0; i < F.n; i++) { const x = fluidX(F, i); a += x * F.h[i]; b += x * x; } return Math.atan(a / b) * 180 / Math.PI; };
  let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;`;
test('the liquid ring: the water settles level at the tilt, slopping past a little, the same at 60 and 120 Hz', c => {
  const sim = hz => run(c, `(() => { ${FLUIDX} const F = fluidNew(); F.s = fluidSlope(20); let peak = 0;
    for (let i = 0; i < 10 * ${hz}; i++) { fluidStep(F, 1 / ${hz}); peak = Math.max(peak, ang(F)); } return { a: ang(F), peak, e: fluidEnergy(F), v: vol(F) }; })()`);
  for (const hz of [60, 120]) {
    const s = sim(hz);
    assert.ok(s.peak > 20.5 && s.peak < 34, `${hz} Hz: it slops past the tilt and back (peak ${s.peak.toFixed(1)}°)`);
    assert.ok(Math.abs(s.a - 20) < 0.05 && s.e < 1e-6, `${hz} Hz: and comes to rest at it (${s.a.toFixed(3)}°, energy ${s.e})`);
    assert.ok(Math.abs(s.v) < 1e-12, `${hz} Hz: with no water made or lost`);
  }
  const a = sim(60), b = sim(120);
  assert.ok(Math.abs(a.peak - b.peak) < 1, `the frame rate does not change how it moves (${a.peak.toFixed(2)}° and ${b.peak.toFixed(2)}°)`);
  // a push sideways (the phone flicked to the right): the water is left behind, piling up on the left, then settles back
  const p = run(c, `(() => { ${FLUIDX} const F = fluidNew(); F.push = 0.5; for (let i = 0; i < 12; i++) fluidStep(F, 1 / 60); const during = ang(F);
    F.push = 0; let past = 0; for (let i = 0; i < 600; i++) { fluidStep(F, 1 / 60); past = Math.max(past, ang(F)); } return { during, past, end: ang(F) }; })()`);
  assert.ok(p.during < -5, `pushed right, the water heaps on the left (${p.during.toFixed(1)}°)`);
  assert.ok(p.past > 2, `let go, it sloshes past level with its own momentum (${p.past.toFixed(1)}°)`);
  assert.ok(Math.abs(p.end) < 0.05, 'and comes back to rest');
});
test('the liquid ring: with no input the energy only falls, and it stays bounded for any frame up to 50 ms', c => {
  // a drop and a stir, then left alone at four frame rates: the energy never rises from one frame to the next, and dies
  const r = run(c, `(() => { const out = [];
    for (const dt of [1 / 120, 1 / 60, 1 / 30, 0.05, 0.2]) { const F = fluidNew(); fluidPoke(F, -0.4, 2); fluidStir(F, 0.3, 3, 0.05);
      const e0 = fluidEnergy(F); let prev = e0, grew = 0;
      for (let t = 0; t < 6; t += Math.min(dt, 0.05)) { fluidStep(F, dt); const e = fluidEnergy(F); if (e > prev * (1 + 1e-9)) grew++; prev = e; }
      out.push({ dt, e0, grew, end: prev }); } return out; })()`);
  for (const x of r) {
    assert.strictEqual(x.grew, 0, `frames of ${(x.dt * 1000).toFixed(1)} ms: the energy never grew`);
    assert.ok(x.end < x.e0 * 1e-3, `frames of ${(x.dt * 1000).toFixed(1)} ms: and died away (${x.end} of ${x.e0})`);
  }
  // anything at all, every frame, at random frame times up to 50 ms: finite, inside the ring, no water made or lost
  const s = run(c, `(() => { ${FLUIDX} const F = fluidNew(); let top = 0;
    for (let i = 0; i < 4000; i++) { if (rnd() < 0.2) fluidPoke(F, rnd() * 2 - 1, (rnd() - 0.5) * 20); if (rnd() < 0.2) fluidStir(F, rnd() * 2 - 1, (rnd() - 0.5) * 60, 0.05);
      F.s = fluidSlope((rnd() - 0.5) * 200); F.push = (rnd() - 0.5) * 3; fluidStep(F, rnd() * 0.05); for (const h of F.h) top = Math.max(top, Math.abs(h)); }
    return { top, v: vol(F), ok: F.h.every(Number.isFinite) && F.u.every(Number.isFinite) }; })()`);
  assert.ok(s.ok && s.top < 4, `bounded (largest height ${s.top.toFixed(2)} radii)`);
  assert.ok(Math.abs(s.v) < 1e-9, `the volume, so the kcal level, is kept through it all (${s.v})`);
});
test('the liquid ring: a drop sends a wave each way that meets the wall; a finger dragged through leaves a wake', c => {
  const d = run(c, `(() => { ${FLUIDX} const F = fluidNew(); fluidPoke(F, 0, 1.2, 0.07); const dip = fluidAt(F, 0); let wall = 0, at = 0;
    for (let i = 0; i < 90; i++) { fluidStep(F, 1 / 60); if (fluidWall(F) > wall) { wall = fluidWall(F); at = i; } } return { dip, wall, at, v: vol(F) }; })()`);
  assert.ok(d.dip === 0, 'a drop moves the water, not its height at once');
  assert.ok(d.wall > 0.02 && d.at > 3 && d.at < 40, `the wave reaches the wall some frames later (${d.at}, ${d.wall.toFixed(3)})`);
  assert.ok(Math.abs(d.v) < 1e-12);
  const after = run(c, `(() => { ${FLUIDX} const F = fluidNew(); fluidPoke(F, 0, 1.2, 0.07); fluidStep(F, 1 / 60); return fluidAt(F, 0) - fluidAt(F, 0.6); })()`);
  assert.ok(after < -0.01, `where it fell, a dip (${after.toFixed(3)})`);
  // a finger from left to right through the water, as the canvas feeds it: the water goes with it and heaps ahead of it
  const w = run(c, `(() => { ${FLUIDX} const F = fluidNew(); for (let i = 0; i <= 20; i++) { const x = -0.6 + i * 0.06; fluidStir(F, x, 3.6, 1 / 60); fluidPoke(F, x, 1.1 / 60, 0.09); fluidStep(F, 1 / 60); }
    let flow = 0; for (const u of F.u) flow += u; return { flow, ahead: fluidAt(F, 0.75), behind: fluidAt(F, -0.6), v: vol(F) }; })()`);
  assert.ok(w.flow > 0.5, `the water flows the way the finger went (${w.flow.toFixed(2)})`);
  assert.ok(w.ahead > 0.05 && w.behind < 0, `heaped ahead (${w.ahead.toFixed(2)}), a trough behind (${w.behind.toFixed(2)})`);
  assert.ok(Math.abs(w.v) < 1e-12, 'and none made or lost');
});
test('the morning orb: the pacer sets its size, each beat adds a small pulse that falls away', c => {
  assert.strictEqual(run(c, "orbSize(0, null, 800)"), 0.18);
  assert.strictEqual(run(c, "orbSize(1, null, 800)"), 1);
  assert.strictEqual(run(c, "orbSize(null, null, 800)"), 0.5, 'with no pacer it rests half open');
  const r = run(c, "[0, 60, 150, 400, 900].map(a => orbSize(null, a, 800))");
  assert.ok(r[1] > 0.5 && r[2] > r[0] && r[2] <= 0.5 + 0.046, `a beat lifts it a hair (${r})`);
  assert.ok(r[3] < r[2] && r[4] === 0.5, 'and it falls back');
  assert.ok(run(c, "orbSize(1, 100, 800)") <= 1, 'never past full');
});
test('one workout sent by two watch apps counts once, as the copy with more heart rate', c => {
  const k = run(c, 'todayKey()'), t = run(c, `Date.parse('${k}T07:00')`);
  run(c, `S.ex['${k}'] = [cleanEx({ s: ${t}, e: ${t + 36e5}, k: 'Running', src: 'Zepp', h: [[140, 3000]] }), cleanEx({ s: ${t + 6e4}, e: ${t + 36e5}, k: 'Running', src: 'Gadgetbridge', h: [[141, 1200], [150, 1200]] }), cleanEx({ s: ${t + 72e5}, e: ${t + 9e6}, k: 'Walking', src: 'Zepp', h: [] })]; memo.clear()`);
  const ss = run(c, `sessions('${k}').map(s => s.app + ':' + s.kind)`);
  assert.deepStrictEqual(ss, ['Gadgetbridge:Running', 'Zepp:Walking']);
  assert.strictEqual(run(c, `S.ex['${k}'].length`), 3);
});

test('widget: the same three numbers as Today, as plain values, with kcal left or over and no night said as such', c => {
  const k = run(c, 'todayKey()');
  run(c, `S.food['${k}'] = [{ id: 'a', n: 'Rice', u: '1', k: 600, p: 12, m: 'lunch', q: 1 }]; for (let i = 1; i <= 28; i++) S.sleep[shift('${k}', -i)] = 8; S.sleep['${k}'] = 7.25; memo.clear()`);
  const W = run(c, 'widgetData()'), D = run(c, 'trioData()'), T = run(c, 'targets()');
  assert.strictEqual(W.day, k);
  assert.deepStrictEqual([D.fuel.eaten, D.fuel.target, D.fuel.left], [600, T.kcal, T.kcal - 600]);
  assert.strictEqual(W.fuel.u, 'left'); assert.strictEqual(W.fuel.over, false);
  assert.ok(Math.abs(W.fuel.f - 600 / T.kcal) < 1e-9);
  assert.strictEqual(W.line, `${run(c, `fmt(${T.kcal - 600})`)} kcal left · 600 of ${run(c, `fmt(${T.kcal})`)}`);
  assert.deepStrictEqual([W.sleep.v, W.sleep.u, W.sleep.l], ['7:15', 'hours', 'A little short']);
  assert.ok(Math.abs(W.sleep.f - 7.25 / 8) < 1e-9);
  assert.strictEqual(W.rec.z, D.rec.level);
  assert.strictEqual(W.rec.v, D.rec.score != null ? String(D.rec.score) : D.rec.only ? String(D.rec.only.n) : '–');
  // Over the target, and no night yet.
  run(c, `S.food['${k}'][0].k = ${T.kcal + 250}; delete S.sleep['${k}']; memo.clear()`);
  const O = run(c, 'widgetData()');
  assert.deepStrictEqual([O.fuel.u, O.fuel.over, O.fuel.v, O.sleep.v, O.sleep.u, O.sleep.f], ['over', true, '250', '–', 'no night', 0]);
  assert.ok(/^250 kcal over · /.test(O.line));
  assert.ok(JSON.stringify(O).length < 4000, 'fits what the widget accepts');
  // Handed over when the app goes to the background and after each sync.
  const nat = fs.readFileSync(path.join(root, 'native.js'), 'utf8');
  assert.ok(/NEV\.pause = \(\) => \{[^\n]*widgetPush\(\)/.test(nat));
  assert.ok(/NEV\['hc-data'\][^]*?save\(\);\s*widgetPush\(\);/.test(nat));
  assert.ok(fs.readFileSync(path.join(root, 'android/app/src/main/AndroidManifest.xml'), 'utf8').includes('android:name=".TodayWidget"'));
});

test('native shell: Today handed over as plain values, with a card\'s link or act as data the shell sends back', c => {
  const k = run(c, 'todayKey()');
  // Today's own pieces (view-today.js, ui.js) are not loaded here: stand-ins with their shape.
  run(c, `var nextMeal = () => 'lunch', MEAL_IC = { breakfast: 'sunrise', lunch: 'sun', snack: 'cup', dinner: 'moon' }; function nextAction() { return { id: 'meal', c: 'var(--fuel)', icon: 'sun', t: 'Lunch not logged', s: '<b>x</b>', b: 'Log lunch', at: 'data-act="addto" data-m="lunch"' }; }`);
  assert.deepStrictEqual(run(c, `shellGo('data-act="addto" data-m="lunch"')`), { act: 'addto', d: { m: 'lunch' } });
  assert.deepStrictEqual(run(c, `shellGo('href="#review-brief"')`), { href: '#review-brief' });
  assert.strictEqual(run(c, `shellGo('')`), null);
  // An empty day: nothing measured is shown as a figure.
  const E = run(c, 'shellToday()');
  assert.deepStrictEqual([E.steps.v, E.weight.today, E.weight.spark.length, E.meals.length], [null, null, 0, 4]);
  assert.ok(E.meals.every(m => m.n === 0 && m.k === 0));
  assert.ok(E.next.t && E.next.b && (E.next.go.act || E.next.go.href));
  // A logged lunch and steps reach it as they are.
  run(c, `S.food['${k}'] = [{ id: 'a', n: 'Rice', u: '1', k: 600, p: 12, m: 'lunch', q: 1 }]; S.steps['${k}'] = 4210; memo.clear()`);
  const D = run(c, 'shellToday()');
  assert.deepStrictEqual(D.meals.find(m => m.m === 'lunch'), { m: 'lunch', l: 'Lunch', n: 1, k: 600, p: 12, due: D.meals.find(m => m.m === 'lunch').due, icon: 'sun' });
  assert.strictEqual(D.steps.v, 4210); assert.strictEqual(D.fuel.eaten, 600);
  assert.ok(!/[<>]/.test(JSON.stringify(D)), 'no markup reaches the shell');
  // Every act the shell can send is one the page answers.
  const nat = fs.readFileSync(path.join(root, 'native.js'), 'utf8'), app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  // The page tells the shell where it is after every drawing, even one that throws part way (a + that looked stuck).
  assert.ok(/NEV\.act = /.test(nat) && /function render\(\) \{ try \{ renderPage\(\); \} finally \{ shellPush\(\); \} \}/.test(app));
});

test('widget: a second line with protein left, steps and the last HRV (a figure not there yet is left out), and each ring opens its own screen', c => {
  const k = run(c, 'todayKey()'), T = run(c, 'targets()');
  run(c, `S.food['${k}'] = [{ id: 'a', n: 'Dal', u: '1', k: 400, p: 20, m: 'lunch', q: 1 }]; S.steps['${k}'] = 4210; S.hrv['${run(c, `shift('${k}', -1)`)}'] = { rmssd: 52.4, hr: 60 }; memo.clear()`);
  assert.strictEqual(run(c, 'widgetData().line2'), `Protein ${T.protein - 20} g left · 4,210 steps · HRV 52 yesterday`);
  // A morning check older than two days is not shown as if it were current.
  run(c, `S.hrv['${run(c, `shift('${k}', -5)`)}'] = S.hrv['${run(c, `shift('${k}', -1)`)}']; delete S.hrv['${run(c, `shift('${k}', -1)`)}']; memo.clear()`);
  assert.strictEqual(run(c, 'widgetData().line2'), `Protein ${T.protein - 20} g left · 4,210 steps`);
  run(c, `delete S.steps['${k}']; for (const d of Object.keys(S.hrv)) delete S.hrv[d]; S.food['${k}'][0].p = ${T.protein + 5}; memo.clear()`);
  assert.strictEqual(run(c, 'widgetData().line2'), 'Protein done');
  assert.ok(JSON.stringify(run(c, 'widgetData()')).length < 4000);
  // The widget: a ring is a link to its screen, the second line is drawn, and every hash passes the app's own check.
  const A = f => fs.readFileSync(path.join(root, 'android/app/src/main', f), 'utf8'), kt = A('java/app/health/TodayWidget.kt'), lay = A('res/layout/widget_today.xml'), main = A('java/app/health/MainActivity.kt');
  for (const id of ['zone_rec', 'zone_fuel', 'zone_sleep', 'widget_line2']) { assert.ok(lay.includes(`@+id/${id}`), id); assert.ok(kt.includes(`R.id.${id}`), id); }
  const hashes = [...kt.matchAll(/open\(c, \d+, "([^"]+)"\)/g)].map(m => m[1]);
  assert.deepStrictEqual(hashes, ['today', 'recovery-rec', 'food', 'recovery-sleep']);
  const re = new RegExp(main.match(/getStringExtra\("hash"\)\?\.takeIf \{ Regex\("([^"]+)"\)/)[1]);
  for (const h of hashes) assert.ok(re.test(h), `${h} passes the hash check`);
  assert.ok(A('java/app/health/HrvWidget.kt').includes('R.id.widget_line2, android.view.View.GONE'), 'the HRV widget has no second line');
});

test('shortcuts: the three the phone offers are exactly the three the page opens', () => {
  const kt = fs.readFileSync(path.join(root, 'android/app/src/main/java/app/health/MainActivity.kt'), 'utf8');
  const nat = fs.readFileSync(path.join(root, 'native.js'), 'utf8');
  const set = JSON.parse('[' + kt.match(/SHORTCUTS = setOf\(([^)]*)\)/)[1] + ']');
  const js = JSON.parse(nat.match(/NEV\.shortcut = r => \{ if \((\[[^\]]*\])/)[1].replace(/'/g, '"'));
  assert.deepStrictEqual(set, ['food', 'weigh', 'check']);
  assert.deepStrictEqual(js, set);
  for (const id of set) assert.ok(kt.includes(`Triple("${id}", `), id);
  for (const d of ['sc_food', 'sc_weigh', 'sc_check']) assert.ok(fs.existsSync(path.join(root, `android/app/src/main/res/drawable/${d}.xml`)), d);
});

test('early illness: resting HR up AND HRV down on both of the last two nights, each against its own baseline, never on less', c => {
  const t = run(c, 'todayKey()');
  // Five weeks of the watch: resting heart rate 54–56, overnight HRV 45–55 ms.
  const seed = (days = 40) => run(c, `S.rhr = {}; S.wx = {}; S.hrv = {}; for (let i = 0; i < ${days}; i++) { const d = shift('${t}', -i); S.rhr[d] = 54 + (i % 3); S.wx[d] = { hv: 45 + (i % 5) * 2.5 }; } memo.clear()`);
  const set = (i, rhr, hv) => run(c, `S.rhr[shift('${t}', -${i})] = ${rhr}; S.wx[shift('${t}', -${i})] = { hv: ${hv} }; memo.clear()`);
  seed();
  let I = run(c, 'illness()');
  assert.deepStrictEqual([I.ready, I.on, I.missing], [true, false, []]);
  set(0, 63, 36); set(1, 62, 37);
  I = run(c, 'illness()');
  assert.ok(I.on, JSON.stringify(I.nights));
  assert.deepStrictEqual(I.nights.map(n => [n.rhr.src, n.hrv.src, n.rhr.up, n.hrv.low]), [['watch', 'watch', true, true], ['watch', 'watch', true, true]]);
  assert.ok(Math.abs(I.nights[1].rhr.m - 55) < 0.2);
  // One night only, or one signal only: nothing.
  set(1, 55, 50); assert.strictEqual(run(c, 'illness().on'), false, 'one night is not a pattern');
  set(1, 62, 50); assert.strictEqual(run(c, 'illness().on'), false, 'HRV normal the night before');
  set(1, 62, 37); set(0, 56, 36); assert.strictEqual(run(c, 'illness().on'), false, 'resting HR within 3 bpm');
  // A night the watch was off the wrist does not count for HRV, and is said so.
  set(0, 63, 36);
  run(c, `S.sleepx['${t}'] = { on: -60, off: 420, d: 60, l: 300, r: 60, w: 20 }; S.hrd['${t}'] = Array(288).fill(0); S.hrd[shift('${t}', -1)] = Array(288).fill(60); memo.clear()`);
  I = run(c, 'illness()');
  assert.deepStrictEqual([I.on, I.ready, I.missing], [false, false, ['no HRV for last night']]);
  run(c, `delete S.sleepx['${t}']; delete S.hrd['${t}']; delete S.hrd[shift('${t}', -1)]; memo.clear()`);
  // Too little baseline: not read, and what is missing is said.
  seed(20); set(0, 63, 36); set(1, 62, 37);
  I = run(c, 'illness()');
  assert.strictEqual(I.on, false);
  assert.deepStrictEqual(I.missing, ['resting heart rate needs 2 more days of baseline', 'HRV needs 2 more nights of baseline']);
});
test('early illness: a strap reading is never read against the watch baseline', c => {
  const t = run(c, 'todayKey()');
  run(c, `for (let i = 0; i < 40; i++) { const d = shift('${t}', -i); S.rhr[d] = 55; S.wx[d] = { hv: 50 + (i % 4) }; } S.rhr[shift('${t}', -3)] = 57; memo.clear()`);
  // Two strap mornings, heart rate 65 and HRV 30, with no strap baseline: HRV falls back to the watch; resting HR is the strap's and has no baseline.
  run(c, `S.hrv['${t}'] = { rmssd: 30, hr: 65, q: 95 }; S.hrv[shift('${t}', -1)] = { rmssd: 30, hr: 65, q: 95 }; memo.clear()`);
  const I = run(c, 'illness()');
  const mode = run(c, 'rhrMode()');
  if (mode === 'strap') assert.ok(I.missing.some(m => /resting heart rate needs/.test(m)), JSON.stringify(I.missing));
  assert.strictEqual(I.on, false);
  assert.deepStrictEqual(I.nights.map(n => n.hrv.src), ['watch', 'watch']);
});

test('low blood oxygen in sleep: only from nights with enough readings and the watch on, only with 5 nights, only when 3 are under 92%', c => {
  const t = run(c, 'todayKey()');
  const night = (i, v, n = 6, lo = v - 2) => run(c, `S.wx[shift('${t}', -${i})] = cleanWx({ o2n: ${v}, o2c: ${n}, o2l: ${lo} }); memo.clear()`);
  for (let i = 0; i < 4; i++) night(i, i < 3 ? 90.5 : 96);
  let O = run(c, 'spo2Nights()');
  assert.deepStrictEqual([O.on, O.ready, O.need, O.low.length], [false, false, 1, 3], 'four nights are not enough');
  night(5, 96);
  O = run(c, 'spo2Nights()');
  assert.deepStrictEqual([O.on, O.ready, O.low.length, O.nights.length], [true, true, 3, 5]);
  night(1, 96); assert.strictEqual(run(c, 'spo2Nights().on'), false, 'two low nights are not repeated enough');
  // A night with two readings, or with the watch off, is left out and said so.
  night(1, 89, 2);
  O = run(c, 'spo2Nights()');
  assert.deepStrictEqual([O.on, O.left.map(x => x[1])], [false, ['2 readings']]);
  night(1, 89);
  run(c, `S.sleepx['${t}'] = { on: -60, off: 420, d: 60, l: 300, r: 60, w: 20 }; S.hrd['${t}'] = Array(288).fill(0); S.hrd[shift('${t}', -1)] = Array(288).fill(60); memo.clear()`);
  O = run(c, 'spo2Nights()');
  assert.deepStrictEqual([O.on, O.low.length, O.left.map(x => x[1])], [false, 2, ['watch off during the night']]);
  // The day's average (o2), with daytime spot checks in it, is never read for this.
  run(c, `for (let i = 0; i < 14; i++) S.wx[shift('${t}', -i)] = { o2: 85 }; memo.clear()`);
  assert.deepStrictEqual(run(c, '[spo2Nights().on, spo2Nights().nights.length]'), [false, 0]);
  assert.deepStrictEqual(run(c, 'cleanWx({ o2n: 60, o2c: 0, o2l: 40 })'), null, 'impossible values are not kept');
});

test('history: a chunk read back fills older days, never takes away a workout already here, and stops after two empty chunks', c => {
  run(c, 'var renderSoft = () => {}, paintSync = () => {}, widgetPush = () => {}');
  const t = run(c, 'todayKey()'), d = n => run(c, `shift('${t}', -${n})`);
  run(c, `S.ex['${d(100)}'] = [{ s: Date.parse('${d(100)}T08:00'), e: Date.parse('${d(100)}T09:00'), k: 'Run', src: 'Zepp', h: [] }]; S.ex['${d(105)}'] = [{ s: Date.parse('${d(105)}T08:00'), e: Date.parse('${d(105)}T09:00'), k: 'Walk', src: 'Zepp', h: [] }]`);
  run(c, 'S.meta.sync = Date.now() - 6e4; S.meta.fresh = null');
  const before = run(c, 'S.meta.sync');
  c.P = { from: d(120), to: d(31), days: { [d(100)]: { st: 9000 }, [d(110)]: { st: 7000, rh: 55 } }, ex: [{ s: Date.parse(`${d(110)}T07:00`), e: Date.parse(`${d(110)}T07:40`), k: 'Walk', src: 'Gadgetbridge', h: [] }, { s: Date.parse(`${d(100)}T18:00`), e: Date.parse(`${d(100)}T18:30`), k: 'Walk', src: 'Gadgetbridge', h: [] }], win: [], read: Date.now() };
  run(c, `NEV['hc-data'](P)`);
  assert.deepStrictEqual(run(c, `[S.steps['${d(100)}'], S.steps['${d(110)}'], S.rhr['${d(110)}']]`), [9000, 7000, 55]);
  assert.deepStrictEqual(run(c, `S.ex['${d(100)}'].map(x => x.k)`), ['Run'], 'a day with a workout keeps it');
  assert.deepStrictEqual(run(c, `S.ex['${d(105)}'].map(x => x.k)`), ['Walk'], 'a day the chunk has nothing for keeps its own');
  assert.deepStrictEqual(run(c, `S.ex['${d(110)}'].map(x => x.k)`), ['Walk'], 'an empty day is filled');
  assert.deepStrictEqual(run(c, 'S.meta.back'), { to: d(120), empty: 0, done: false, at: run(c, 'S.meta.back.at') });
  assert.strictEqual(run(c, 'S.meta.sync'), before, 'a chunk from the past is not a sync');
  assert.strictEqual(run(c, 'S.meta.fresh'), null, 'and says nothing about how fresh the watch data is');
  c.E = { from: d(210), to: d(121), days: {}, ex: [], win: [] };
  run(c, `NEV['hc-data'](E)`); assert.deepStrictEqual(run(c, '[S.meta.back.empty, S.meta.back.done]'), [1, false]);
  c.E2 = { from: d(300), to: d(211), days: {}, ex: [], win: [] };
  run(c, `NEV['hc-data'](E2)`); assert.deepStrictEqual(run(c, '[S.meta.back.empty, S.meta.back.done, S.meta.back.to]'), [2, true, d(300)]);
  // It survives a reload, and a normal sync still replaces its own range of workouts as before.
  assert.deepStrictEqual(run(c, 'sanitize(JSON.parse(JSON.stringify(S))).meta.back.done'), true);
  c.N = { from: d(2), to: t, days: {}, ex: [], win: [] };
  run(c, `S.ex['${d(1)}'] = [{ s: Date.parse('${d(1)}T08:00'), e: Date.parse('${d(1)}T09:00'), k: 'Run', src: 'Zepp', h: [] }]; NEV['hc-data'](N)`);
  assert.strictEqual(run(c, `S.ex['${d(1)}']`), undefined, 'a workout deleted in the watch app goes in a normal sync');
  const kt = fs.readFileSync(path.join(root, 'android/app/src/main/java/app/health/HealthReader.kt'), 'utf8');
  assert.ok(/optInt\("end", 0\)/.test(kt) && /LocalDate\.now\(zone\)\.minusDays\(end\.toLong\(\)\)/.test(kt), 'the reader can read a window ending in the past');
});

atest('Gadgetbridge: minutes at 100 steps a minute or more are counted for the day, from that day’s watch only', async c => {
  gbBox(c);
  c.raw = await gbRaw(c);
  // Half an hour of brisk walking on 1 June from the Bip 6, and the old Bip's 50 a minute stays not brisk.
  const G = JSON.parse(JSON.stringify(await vm.runInContext(`(() => { const db = sqliteOpen(raw), s = Date.UTC(2026, 5, 1, 8) / 1000;
    return gbRead({ has: n => db.has(n), tables: db.tables, each: (n, fn) => db.each(n, n === 'HUAMI_EXTENDED_ACTIVITY_SAMPLE' ? r => fn(r.timestamp >= s && r.timestamp < s + 1800 ? Object.assign({}, r, { steps: 112 }) : r) : fn) }); })()`, c)));
  assert.deepStrictEqual([G.days['2026-06-01'].bm, G.days['2026-06-02'].bm], [30, undefined]);
});

test('skin temperature in sleep: read only against its own series, a nudge to readiness and a reason beside the illness notice, never the notice alone', c => {
  const t = run(c, 'todayKey()');
  run(c, `S.rhr = {}; S.wx = {}; for (let i = 0; i < 40; i++) { const d = shift('${t}', -i); S.rhr[d] = 54 + (i % 3); S.wx[d] = { hv: 45 + (i % 5) * 2.5, sk: 33.4 + (i % 3) * 0.1, skc: 30 }; } memo.clear()`);
  let K = run(c, 'skinDev(todayKey())');
  assert.ok(Math.abs(K.m - 33.5) < 0.02 && K.up === false, JSON.stringify(K));
  run(c, `S.wx['${t}'].sk = 34.3; memo.clear()`);
  K = run(c, 'skinDev(todayKey())');
  assert.ok(K.up && Math.abs(K.dev - 0.8) < 0.05);
  assert.ok(run(c, 'readiness().why').some(w => w[1] === 'Skin temperature in sleep +0.8 °C from your usual'), 'a nudge to the day');
  // Raised on both nights with HRV and resting HR normal: no illness notice.
  run(c, `S.wx[shift('${t}', -1)].sk = 34.2; memo.clear()`);
  assert.deepStrictEqual(run(c, '[illness().on, illness().skinUp]'), [false, true]);
  // With the pattern, it is one more reason; the absolute and the change-from-baseline series are never mixed.
  run(c, `S.rhr['${t}'] = 63; S.rhr[shift('${t}', -1)] = 62; S.wx['${t}'].hv = 36; S.wx[shift('${t}', -1)].hv = 37; memo.clear()`);
  assert.ok(run(c, 'illness().on'));
  run(c, `S.wx['${t}'] = { hv: 36, skd: 0.9, skc: 30 }; memo.clear()`);
  assert.deepStrictEqual(run(c, 'skinDev(todayKey())'), { v: 0.9, need: 14 }, 'a change-from-baseline night is not read against absolute nights');
  run(c, `S.wx['${t}'] = { hv: 36, sk: 34.3, skc: 1 }; memo.clear()`);
  assert.strictEqual(run(c, 'skinDev(todayKey())'), null, 'one reading is not a night');
});


// ---------- the strap's recordings ----------
const T0 = 1763700000000;
test('a recording keeps time: beats lost in transit become a gap, the clock stays true, and no difference crosses it', c => {
  c.r = strapSynth('morning', T0);
  const X = run(c, '(() => { const X = recSeries(r); return { gaps: X.gaps, runs: X.runs, dur: X.dur, n: X.n, last: X.E[X.E.length - 1] }; })()');
  assert.strictEqual(X.gaps.length, 1, 'one stretch lost');
  assert.ok(X.gaps[0][1] - X.gaps[0][0] > 2.5 && X.gaps[0][1] - X.gaps[0][0] < 5, `gap ${JSON.stringify(X.gaps)}`);
  assert.ok(Math.abs(X.dur - 360) < 2, `duration ${X.dur} against 360 s recorded`);
  assert.ok(X.runs.length >= 2 && X.runs.every(([a, b]) => b > a), 'the gap splits the runs');
  // Every beat as sent comes back exactly: the strap's 1/1024 s units, lossless.
  assert.deepStrictEqual(run(c, 'recRaw(r).map(x => Math.round(x * 1.024))'), c.r.ru);
});
test('edits never change the recording: an excluded stretch, a trim, a dropped beat and one kept as sent', c => {
  c.r = strapSynth('morning', T0);
  const base = run(c, 'analyse(recSeries(r))');
  assert.ok(base.q < 100 && base.q > 97, 'the planted ectopic and missed beats are corrected');
  run(c, 'r2 = Object.assign({}, r, { edits: { ex: [[100, 160]], trim: [30, 330] } })');
  const ex = run(c, '(() => { const X = recSeries(r2), A = analyse(X); let inEx = 0; for (let k = 0; k < X.n; k++) { const m = X.T[k] - X.rr[k] / 2000; if (X.inc[k] && ((m >= 100 && m < 160) || m < 30 || m > 330)) inEx++; } return { inEx, dur: A.dur, n: A.n }; })()');
  assert.strictEqual(ex.inEx, 0, 'nothing excluded is counted');
  assert.ok(ex.dur > 230 && ex.dur < 245, `analysed ${ex.dur} s of 300 − 60`);
  assert.deepStrictEqual(run(c, 'r2.ru'), c.r.ru, 'the beats themselves are untouched');
  const i = run(c, '(() => { const X = recSeries(r); for (let k = 0; k < X.n; k++) if (X.fix[k] === 1) return X.src[k]; })()');
  run(c, `r3 = Object.assign({}, r, { edits: { beat: { ${i}: 'keep' } } }); r4 = Object.assign({}, r, { edits: { beat: { ${i}: 'drop' } } })`);
  const kept = run(c, '(() => { const X = recSeries(r3); return [X.n, [...X.fix].filter(f => f === 6).length]; })()'), whole = run(c, 'recSeries(r).n');
  assert.deepStrictEqual(kept, [whole - 1, 1], 'kept as sent: the missed beat is one long beat again');
  assert.ok(run(c, 'analyse(recSeries(r3)).rmssd') > base.rmssd * 1.2, 'and RMSSD shows what the correction was protecting');
  assert.ok(run(c, 'recSeries(r4).runs.length') > run(c, 'recSeries(r).runs.length'), 'a dropped beat breaks its run');
});
test('cardio: α1 falls with effort, and the first threshold is found where it crosses 0.75', c => {
  c.r = strapSynth('cardio', T0);
  const tl = run(c, 'timeline(recSeries(r), { step: 15, win: 60, br: false })').filter(p => p.a1 != null);
  const early = tl.slice(0, 10).map(p => p.a1), late = tl.slice(-10).map(p => p.a1), m = a => a.reduce((x, y) => x + y) / a.length;
  assert.ok(m(early) > 1 && m(late) < 0.75, `α1 ${m(early).toFixed(2)} early, ${m(late).toFixed(2)} late`);
  const th = run(c, 'a1Cross(timeline(recSeries(r), { step: 15, win: 60, br: false }), 0.75)');
  assert.ok(th && th.hr > 125 && th.hr < 166, JSON.stringify(th));
  const L = run(c, 'hrLoad(recSeries(r), 185)');
  assert.ok(Math.abs(L.z.reduce((a, b) => a + b) - 1500) < 60 && L.trimp > 40, JSON.stringify(L));
});
test('standing up: heart rate rises, and the 30:15 ratio reads the pause around the 30th beat', c => {
  c.r = strapSynth('ortho', T0);
  const R = run(c, 'ratio3015(recSeries(r), 150)');
  assert.ok(R && R.r > 1.04, JSON.stringify(R));
  const pm = run(c, 'perMinute(recSeries(r))');
  assert.ok(pm[4].hr > pm[0].hr + 12 && pm[4].rmssd < pm[0].rmssd / 2, 'standing: faster and less variable');
});
test('a recording read against the same person\'s own: the smallest worthwhile change is half an SD', c => {
  const O = run(c, 'ownRef(Math.log(40), [3.9, 4.0, 4.1, 4.0, 3.95, 4.05, 4.0])');
  assert.ok(Math.abs(O.swc - 0.5 * O.s) < 1e-9 && O.word === 'below' && O.n === 7, JSON.stringify(O));
  // The same 7 earlier mornings Recovery needs to set your usual range (hrvState), so the two never disagree.
  assert.strictEqual(run(c, 'ownRef(4, [4, 4.1, 4, 4.1, 4, 4.1]).m'), undefined, 'under 7 earlier ones there is no usual');
});
test('what a recording may hold: hostile or broken input is cut down to known, bounded fields', c => {
  c.bad = Object.assign(strapSynth('morning', T0), { id: 'r1763700000000', kind: 'evil', who: '<script>', ru: [500, 'x', 1e9, 1100].concat(Array(30).fill(1000)), __proto__: { x: 1 },
    edits: { ex: [[5, 3], [1, 2]], beat: { 3: 'keep', nope: 'drop', 4: 'burn' }, trim: [9, 1] }, marks: [[1, '<b>hi</b>'], ['x', 'y']], x: { a: [1, { b: 'c' }], constructor: 1 }, ref: { s: 'food', k: '2026-01-01' } });
  const r = run(c, 'cleanRec(bad)');
  assert.strictEqual(r.kind, 'raw'); assert.strictEqual(r.who, 'me'); assert.strictEqual(r.ru.length, 32);
  assert.deepStrictEqual(r.edits, { ex: [[1, 2]], beat: { 3: 'keep' } });
  assert.strictEqual(r.ref, undefined); assert.ok(!Object.prototype.hasOwnProperty.call(r.x, 'constructor'));
  assert.strictEqual(run(c, "cleanRec({ id: 'x', t0: 1 })"), null);
  // An interval kept exactly as the strap sent it, even a pause no single beat makes (two missed beats at 45 bpm).
  assert.deepStrictEqual(run(c, "cleanRec({ id: 'r1763700000001', t0: 1763700000000, kind: 'spot', ru: [1000, 2800, 150, 1000] }).ru"), [1000, 2800, 150, 1000]);
  const noAt = t => t.replace(/"at":\d+/, '');
  assert.strictEqual(noAt(run(c, 'JSON.stringify(cleanRec(cleanRec(bad)))')), noAt(run(c, 'JSON.stringify(cleanRec(bad))')), 'idempotent');
  assert.deepStrictEqual(run(c, "sanitize({ people: [{ id: 'pab12cd', n: ' Asha ', by: 1990, sex: 'f' }, { id: 'bad', n: 'x' }, { id: 'pzz99zz' }] }).people"), [{ id: 'pab12cd', n: 'Asha', sex: 'f', by: 1990 }]);
});
atest('the store: old morning checks become recordings once, an edit reaches the verdict, and moving one to someone else takes it out of yours', async c => {
  const k = run(c, 'todayKey()'), raw = strapSynth('morning', T0).ru.map(u => Math.round(u * 1000 / 1024)).slice(0, 300);
  c.raw = raw;
  run(c, `{ const m = hrvMetrics(raw); S.hrv['${k}'] = cleanHrv({ rmssd: r1(m.rmssd), hr: r1(m.hr), q: m.q, t: Date.now(), rr: raw, pos: 'lying' }); }`);
  assert.strictEqual(await vm.runInContext('recInit()', c), 'ls', 'no IndexedDB here: localStorage');
  let list = run(c, 'recList()');
  assert.strictEqual(list.length, 1); assert.deepStrictEqual(list[0].ref, { s: 'hrv', k }); assert.strictEqual(list[0].kind, 'morning');
  run(c, 'recMigrate(); recMigrate()');
  assert.strictEqual(run(c, 'recList().length'), 1, 'migrating again adds nothing');
  // Exclude a stretch: the morning check the verdict reads follows.
  const before = run(c, `S.hrv['${k}'].rmssd`), id = list[0].id;
  run(c, `{ const r = recGet('${id}'); recSyncS(recPut(Object.assign({}, r, { edits: { ex: [[0, 150]] } }))); }`);
  const after = run(c, `S.hrv['${k}']`);
  assert.ok(after.rmssd !== before && after.rr.length < raw.length - 100, `RMSSD ${before} → ${after.rmssd}, beats ${after.rr.length}`);
  // To someone else: out of your morning checks; undo puts it back.
  run(c, "S.people = [{ id: 'pasha01', n: 'Asha' }]");
  run(c, `undo = recMove(recGet('${id}'), 'pasha01')`);
  assert.strictEqual(run(c, `S.hrv['${k}']`), undefined, 'not in your data any more');
  assert.deepStrictEqual(run(c, `[recGet('${id}').who, recGet('${id}').ref ?? null]`), ['pasha01', null]);
  run(c, 'undo()');
  assert.ok(run(c, `!!S.hrv['${k}'] && recGet('${id}').who === 'me'`), 'undone');
  // The store was written through: a fresh load finds the recording with its edit.
  const stored = JSON.parse(run(c, "localStorage.getItem('health.recs')"));
  assert.ok(stored.some(r => r.id === id && r.edits?.ex), 'kept in storage');
  // A backup carries every recording; merging it back keeps the newer edit of each.
  const B = JSON.parse(run(c, 'backupText()'));
  assert.strictEqual(B.recs.length, 1);
  B.recs[0].note = 'older'; B.recs[0].at -= 1e6;
  assert.deepStrictEqual(run(c, `recMerge(${JSON.stringify(B.recs)})`), { added: 0, newer: 0 });
  B.recs[0].note = 'newer'; B.recs[0].at += 2e6;
  assert.deepStrictEqual(run(c, `recMerge(${JSON.stringify(B.recs)})`), { added: 0, newer: 1 });
  assert.strictEqual(run(c, `recGet('${id}').note`), 'newer');
});
atest('a draft left by a session that never ended is kept, marked recovered, never thrown away', async c => {
  run(c, `RSTORE.queue = []; recPut(Object.assign(${JSON.stringify(strapSynth('spot', T0))}, { live: true }))`);
  await vm.runInContext('recInit()', c);
  const r = run(c, `recGet('r${T0}')`);
  assert.deepStrictEqual([r.live, r.rcv, r.inc], [undefined, true, true]);
  assert.strictEqual(run(c, 'recList().length'), 1);
});

// ---------- the screens, the week, day tags ----------
// The same files the phone loads (index.html's list, all but app.js), in a sandbox with just enough of a page that
// every screen can be drawn as text. A screen that throws, or a part that falls back to "could not be shown",
// fails here instead of on the phone.
function screens(raw, native) {
  const store = new Map(), noop = () => {}, el = { addEventListener: noop, style: { setProperty: noop }, classList: { toggle: noop, add: noop, remove: noop } };
  const ctx = {
    console: { ...console, error: noop }, Date, Math, JSON, Number, String, Object, Array, Set, Map, Blob, Intl, setTimeout, clearTimeout, setInterval: noop,
    scrollY: 0, innerHeight: 915, innerWidth: 412,
    localStorage: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    document: { querySelector: () => null, querySelectorAll: () => [], addEventListener: noop, documentElement: el, scripts: [], createElement: () => el, body: el, getElementById: () => null },
    addEventListener: noop, matchMedia: () => ({ matches: false, addEventListener: noop }), navigator: {}, CSS: { supports: () => false },
    performance: { now: () => Date.now() }, location: { hash: '', origin: 'https://x', pathname: '/' }, history: {},
  };
  ctx.self = ctx; ctx.window = ctx;
  if (native) ctx.HealthNative = native;
  vm.createContext(ctx);
  const files = fs.readFileSync(path.join(root, 'index.html'), 'utf8').match(/src="[^"]+"/g).map(x => x.slice(5, -1).split('?')[0]).filter(f => f !== 'app.js');
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
  ctx.raw = raw || {};
  vm.runInContext("var S = sanitize(raw), tab = 'today', overlay = null, pending = null, day = todayKey(), lastToday = day, cat = 'usual', query = '', installEvt = null, BUILD = 'test'; settleTargets();", ctx);
  return ctx;
}
const PARTS = ['vToday()', 'vFood()', "(SUB.recovery = 'rec', vRecovery())", "(SUB.recovery = 'sleep', vRecovery())", "(SUB.recovery = 'cardio', vRecovery())",
  "(SUB.review = 'energy', vReview())", "(SUB.review = 'week', vReview())", "(SUB.review = 'body', vReview())", "(SUB.review = 'long', vReview())", "(SUB.review = 'links', vReview())",
  'vMe()', 'vLog()', 'vDay()', 'vDay(tlCompact(shift(todayKey(), -1)))', "vStrap('live')", "vStrap('sessions')", "vStrap('trends')", "vStrap('cal')", 'vWatch()', 'vSetFeel()'];
const drawAll = c => { for (const code of PARTS) { const h = vm.runInContext(code, c); assert.ok(typeof h === 'string' && h.length > 200, `${code} drew nothing`); assert.ok(!/could not be shown/.test(h), `${code}: ${(h.match(/could not be shown \([^)]*\)/) || [''])[0]}`); } };
test('every tab and every part of it draws on six weeks of data, with nothing falling back to "could not be shown"', () => drawAll(screens(seedV3())));
test('every tab and part draws on a first day with no data at all', () => drawAll(screens({})));
test('the usage log: touches, jobs, ripples and warnings come to a summary, a Usage page and text for Claude', () => {
  const c = screens(seedV3());
  const r = run(c, `TR.on = true; const n = Date.now(), E = [{ k: 'life', e: 'open', t: n - 6e5 }, { k: 'tap', g: 'tap', a: 'q:lunch', s: 'today', ok: 1, fx: 'save', n: 9, cms: 20, c: [['readiness verdict', 1, 4]], r: [['kcal eaten', 100, 400]], t: n - 5e5 },
    { k: 'tap', g: 'tap', a: 'dead touch', s: 'food', ok: 0, fx: '', dead: 'div.card in "Lunch"', t: n - 4e5 }, { k: 'job', j: 'log food', taps: 2, sec: 6, ok: 1, t: n - 3e5 },
    { k: 'warn', w: 'watch-quiet', d: 'Zepp last wrote 4 h ago', t: n - 2e5 },
    { k: 'tap', g: 'tap', a: 'q:dinner', s: 'add', ok: 1, fx: 'render', lat: 280, fr: 20, drop: 9, lf: 120, rn: 1, rms: 260, p: [['paint', 180], ['fitAfter', 50]], lo: [['refreshAdd', 240]], t: n - 1.5e5 },
    { k: 'sheet', e: 'open', n: 'weigh', by: 'weigh', ms: 90, ok: 1, t: n - 1.4e5 }, { k: 'sheet', e: 'close', n: 'weigh', by: 'back gesture', sec: 4, t: n - 1.3e5 },
    { k: 'sheet', e: 'open', n: 'log', by: 'log', ok: 0, t: n - 1.2e5 }, { k: 'life', e: 'hide', t: n }];
    TRV.U = trSummary(E, 7); ({ text: trText(TRV.U), page: vUsage(), figs: trFigs(), U: TRV.U })`);
  assert.strictEqual(r.U.minutes, 10);
  assert.deepStrictEqual(r.U.jobs[0], { j: 'log food', n: 1, done: 1, taps: 2, sec: 6 });
  assert.match(r.text, /q:lunch → kcal eaten: 1/);
  assert.match(r.text, /watch-quiet: 1, Zepp last wrote/);
  assert.match(r.page, /Copy for Claude/);
  assert.match(r.page, /div\.card in &quot;Lunch&quot; on food/);
  assert.ok(r.figs['kcal target'] > 0 && 'verdict' in r.figs);
  // How it felt: the slow quick-add with where its time went, the sheet that showed and the one that did not.
  assert.match(r.text, /- q:dinner: 1×, 280 \/ 280 ms, dropped 9, draw 260 ms; paint 180, fitAfter 50; long: refreshAdd 240/);
  assert.match(r.text, /- sheet weigh: 1, shown 1, 90 \/ 90 ms; by weigh; closed back gesture 1; 4 s/);
  assert.match(r.text, /- sheet log: 1, shown 0/);
  assert.match(r.page, /1 did not show/);
});
test('the week: a change is called real only when its 95% interval is clear of zero', () => {
  const c = screens(seedV3());
  const end = run(c, 'weekEnd()');
  // Steps: about 10,000 a day last week, about 5,000 this week: real. Sleep the same both weeks: about the same.
  run(c, `for (let i = 0; i < 14; i++) { const k = shift('${end}', -i); S.steps[k] = (i < 7 ? 5000 : 10000) + (i % 3) * 200; S.sleep[k] = 7 + (i % 2) * 0.2; S.manual.steps[k] = 1; } save();`);
  const rows = run(c, `weekRows('${end}').rows.map(r => ({ key: r.key, clear: !!r.C?.clear, now: r.now, was: r.was }))`);
  const st = rows.find(r => r.key === 'steps'), sl = rows.find(r => r.key === 'sleep');
  assert.ok(st.clear && st.now < st.was, 'halved steps are a real change');
  assert.ok(!sl.clear, 'the same sleep is not');
  assert.match(run(c, `weekChange(weekRows('${end}').rows.find(r => r.key === 'sleep'))`), /about the same/);
});
test('the week’s one focus: fewer than four complete days first, then protein under 90% of target, then short sleep', () => {
  const c = screens(seedV3());
  run(c, 'S.food = {}; save()');
  const T = run(c, 'targets()');
  const R = (o, food = 7) => `({ end: todayKey(), foodDays: ${food}, L: { per: 3, lifts: 3 }, rows: [{ key: 'protein', now: ${o.p ?? T.protein} }, { key: 'sleep', now: ${o.sl ?? 7.5} }, { key: 'steps', now: ${o.st ?? T.stepGoal} }, { key: 'kcal', now: ${o.k ?? T.kcal} }] })`;
  assert.match(run(c, `weekFocus(${R({}, 3)}).t`), /four complete days/);
  // 88% of target: short by the one rule every screen uses (90%), where the week used to accept 85%.
  assert.match(run(c, `weekFocus(${R({ p: T.protein * 0.88 })}).t`), /^Protein/);
  assert.match(run(c, `weekFocus(${R({ p: T.protein * 0.92 })}).t`), /Keep it as it is/);
  assert.match(run(c, `weekFocus(${R({ sl: 6.2 })}).t`), /Sleep/);
  assert.match(run(c, `weekFocus(${R({ k: T.kcal * 1.15 })}).t`), /^Calories/);
  assert.match(run(c, `weekFocus(${R({ st: T.stepGoal * 0.7 })}).t`), /^Steps/);
});
test('one rule for "on target": a day at 85% of the calorie target is under everywhere, at 95% on target everywhere', () => {
  const c = screens(seedV3());
  const T = run(c, 'targets()'), k = run(c, "shift(todayKey(), -1)");
  for (const [f, good] of [[0.85, false], [0.95, true], [1.12, false]]) {
    run(c, `S.food['${k}'] = [{ id: 'x', n: 'x', u: '1', k: ${Math.round(T.kcal * f)}, p: 10, fb: 0, cat: 'quick', q: 1, m: 'lunch' }]; S.full['${k}'] = true; save();`);
    assert.strictEqual(run(c, `dayColor('${k}')`) === 'var(--good)', good, `Food strip at ${f}`);
  }
});
test('day tags: answered days count, unanswered days are left out, and alcohol the evening before shows in morning HRV', () => {
  const c = screens({});
  assert.deepStrictEqual(run(c, "[cleanTags(['alc', 'none']), cleanTags(['none']), cleanTags(['bogus']), cleanTags(['str', 'alc'])]"), [['alc'], ['none'], null, ['alc', 'str']]);
  // 120 mornings; every third evening had alcohol and the morning after reads 25% lower. The last 30 days were never answered.
  run(c, `for (let i = 120; i >= 1; i--) { const k = shift(todayKey(), -i), y = shift(k, -1), alc = i % 3 === 0;
    S.hrv[k] = { rmssd: (alc ? 30 : 40) * (1 + ((i * 7) % 5 - 2) / 100), hr: 58, q: 95 };
    if (i > 30) S.tags[y] = alc ? ['alc'] : ['none']; } save();`);
  const f = run(c, "hrvDrivers().factors.find(x => x.id === 'alc')");
  assert.strictEqual(f.status, 'tested');
  assert.ok(f.holds, 'survives the correction');
  assert.ok(Math.abs(f.eff + 25) < 4, `about −25%: ${f.eff}`);
  assert.ok(f.n1 + f.n0 <= 92, `unanswered days left out (${f.n1} + ${f.n0})`);
  assert.strictEqual(run(c, "hrvDrivers().factors.find(x => x.id === 'caf').n1"), 0, 'never tagged: no mornings after it');
  // Survives a backup round trip.
  assert.deepStrictEqual(run(c, `sanitize(JSON.parse(JSON.stringify(S))).tags['${run(c, "Object.keys(S.tags)[0]")}']`), run(c, "S.tags[Object.keys(S.tags)[0]]"));
});
test('a resting pair the watch read too rarely says so, and what to do, instead of waiting for ever', () => {
  const c = screens(seedV3());
  const t = run(c, 'Date.now() - 3600e3');
  run(c, `S.calr['${t}'] = { s: 61.4, d: 180, q: 99 }; calWindows(3);`);
  run(c, `mergeSync({ from: shift(todayKey(), -2), to: todayKey(), days: {}, win: [{ s: ${t}, e: ${t + 180000}, n: 1, few: true }] })`);
  assert.strictEqual(run(c, `S.calr['${t}'].hn`), 1);
  assert.strictEqual(run(c, `sanitize(JSON.parse(JSON.stringify(S))).calr['${t}'].hn`), 1, 'kept');
  const h = run(c, `calrCard('${t}')`);
  assert.match(h, /too few readings/); assert.match(h, /start a workout on the watch/);
  // A later sync with enough readings fills it in as usual.
  run(c, `calWindows(3); mergeSync({ from: shift(todayKey(), -2), to: todayKey(), days: {}, win: [{ s: ${t}, e: ${t + 180000}, a: 64.2, n: 180 }] })`);
  assert.deepStrictEqual(run(c, `S.calr['${t}'].h`), { a: 64.2, n: 180 });
  assert.doesNotMatch(run(c, `calrCard('${t}')`), /too few/);
});
test('reads made in the background are merged on open, oldest first, as a sync', () => {
  const d = new Date(), k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const q = [{ from: k, to: k, days: { [k]: { st: 4000 } }, read: Date.now() - 7200e3 }, { from: k, to: k, days: { [k]: { st: 6500 } }, read: Date.now() - 3600e3 }];
  let taken = 0;
  const c = screens({}, { hcBgTake: () => { taken++; return taken > 1 ? '[]' : JSON.stringify(q); }, hcBgInfo: () => JSON.stringify({ last: Date.now() - 3600e3, waiting: 2 }) });
  assert.strictEqual(run(c, 'hcBgIn()'), 2);
  assert.strictEqual(run(c, `S.steps['${k}']`), 6500, 'the newer read wins');
  assert.ok(run(c, 'S.meta.sync') > Date.now() - 3700e3);
  assert.strictEqual(run(c, 'hcBgIn()'), 0, 'taken once');
});

// ---- one figure, one word (audit wave 1) ----
test('no banned synonym for a shared word appears in the app (words.js holds the one wording)', c => {
  const banned = run(c, 'BANNED'), hits = [];
  for (const f of fs.readdirSync(root).filter(f => f.endsWith('.js') && f !== 'words.js')) {
    fs.readFileSync(path.join(root, f), 'utf8').split('\n').forEach((line, i) => {
      for (const w of banned) if (line.toLowerCase().includes(w)) hits.push(`${f}:${i + 1} "${w}"`);
    });
  }
  assert.deepStrictEqual(hits, []);
});
test('the burn the target uses is the burn Food shows once the model is sure, and its label says which it is', c => {
  c.raw = seedV3(); run(c, 'S = sanitize(raw); memo.clear()');
  const T = run(c, 'targets()'), B = run(c, 'burnUsed()');
  assert.ok(T.model.sd <= 150 && T.measured != null, `sd ${T.model.sd}`);
  assert.strictEqual(T.trust, 1);
  assert.strictEqual(Math.round(T.tdee), Math.round(T.model.E), 'target burn = measured burn');
  assert.strictEqual(B.label, 'Burn, yours');
  assert.doesNotMatch(B.label, /%/);
  // While the model is still unsure, a measured burn far below the formula is held within 25% of it, and says so.
  run(c, 'memo.clear(); const em = energyModel; energyModel = (...a) => Object.assign({}, em(...a), { sd: 200, conf: "good", E: 1500 }); memo.clear()');
  const T2 = run(c, 'targets()'), B2 = run(c, 'burnUsed()');
  assert.ok(T2.held, 'held');
  assert.ok(T2.tdee >= T2.formula * 0.75 - 1 && T2.tdee < T2.formula, `${T2.tdee} vs ${T2.formula}`);
  assert.strictEqual(B2.label, 'Burn used');
  assert.match(B2.note, /1,500 is held within 25% of the formula/);
});
test('recovery gives no number from one signal: it shows that signal, and which of the four it rests on', c => {
  c.raw = seedV3(); run(c, 'S = sanitize(raw); var SCRUB = {}, PRESS = {}, SWIPE = {};');
  for (const f of ['ui.js', 'view-today.js', 'view-recovery.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), c, { filename: f });
  let R = run(c, 'memo.clear(), recoveryScore()');
  assert.strictEqual(R.parts.length, 1, 'the seed has HRV alone today');
  assert.strictEqual(R.score, null);
  assert.strictEqual(R.only.id, 'hrv');
  assert.deepStrictEqual(R.signals.map(x => x.on), [true, false, false, false]);
  let hero = run(c, 'recoveryHero()'), trio = run(c, 'trio()');
  assert.match(hero, /HRV \d+ ms, (in|a little off|well off) your usual/);
  assert.match(hero, /aria-label="1 of 4 signals: HRV"/);
  assert.match(trio, /aria-label="1 of 4 signals: HRV"/);
  assert.doesNotMatch(hero + trio, /<small>%|<span>%<\/span>/);
  assert.strictEqual(run(c, 'widgetData().rec.v'), String(R.only.n));
  // With sleep as well there are two signals: a number, no "%", and two filled pips.
  const k = run(c, 'todayKey()');
  run(c, `S.sleep['${k}'] = 7.5; S.sleepx['${k}'] = { d: 80, l: 250, r: 100, w: 20, on: -30 }; memo.clear()`);
  R = run(c, 'recoveryScore()');
  assert.ok(R.score != null && R.parts.length >= 2);
  hero = run(c, 'recoveryHero()');
  assert.match(hero, new RegExp(`>${R.score}(</span>)?</b><span>recovery`));
  assert.match(hero, new RegExp(`aria-label="${R.parts.length} of 4 signals`));
  assert.match(run(c, 'widgetData().rec.u'), /of 4 signals/);
});
test('the verdict has one word on every screen, and data checks one count wording', c => {
  assert.strictEqual(run(c, 'ZONE.go[0]'), run(c, 'VERDICT_WORD.go'));
  assert.strictEqual(run(c, 'checksLine({ bad: 1, look: 4, ok: 20, na: 0 })'), '1 off · 4 worth a look · 20 passed');
  const me = fs.readFileSync(path.join(root, 'view-me.js'), 'utf8'), ck = fs.readFileSync(path.join(root, 'view-checks.js'), 'utf8');
  // Both read the one fact (facts.js), so the count can only print one way.
  assert.match(me, /'Data checks', factText\('checks'\), 'checks', [^\n]*, 'checks'\)/);
  assert.match(me, /t\.key \? fact\(t\.key\)/);
  assert.strictEqual(run(c, 'checksLine({ bad: 1, look: 4, ok: 20, na: 0 }, true)'), '1 off · 4 worth a look');
  assert.match(ck, /function checkLine\(\) \{ return fact\('checks'\); \}/);
  assert.match(run(c, 'FACT_TEXT.checks({ word: checksLine({ bad: 1, look: 0, ok: 3, na: 0 }, true) })'), /^1 off$/);
});
test('a spread or interval over days that do not differ is not shown as a finding', c => {
  c.raw = seedV3(); run(c, 'S = sanitize(raw); var SCRUB = {}, PRESS = {}, SWIPE = {};');
  for (const f of ['ui.js', 'view-review.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), c, { filename: f });
  const P = run(c, 'memo.clear(), intakePatterns()');
  assert.ok(P.full >= 3 && P.flat && P.sd == null, 'the seed logs the same total every day');
  assert.ok(P.weekend.flat);
  const html = run(c, 'patternsCard()');
  assert.doesNotMatch(html, /±0|0 to 0/);
  assert.match(html, /too few different days to tell/);
  assert.strictEqual(run(c, 'varied([5, 5, 5])'), false); assert.strictEqual(run(c, 'varied([1350, 1352, 1361], 3, 10)'), false); assert.strictEqual(run(c, 'varied([1, 2, 3])'), true);
  // Days that do differ still get their spread.
  run(c, `Object.keys(S.food).sort().forEach((k, i) => { S.food[k][0].q = (S.food[k][0].q || 1) * (1 + (i % 5) * 0.2); }); memo.clear()`);
  const P2 = run(c, 'intakePatterns()');
  assert.ok(!P2.flat && P2.sd > 0, `sd ${P2.sd}`);
});

// ---------- your other device (sync.js) ----------
test('a new tablet meeting the phone takes all its history and overwrites nothing on the phone', c => {
  c.raw = seedV3();
  run(c, `phone = sanitize(raw); pad = sanitize({}); pad.weights['2020-01-02'] = 80;
    r1 = devMerge(pad, JSON.parse(JSON.stringify(phone)), null, 0); r2 = devMerge(phone, JSON.parse(JSON.stringify(pad)), null, 0)`);
  assert.deepStrictEqual(run(c, 'pad.weights'), Object.assign({ '2020-01-02': 80 }, run(c, 'sanitize(raw).weights')));
  assert.deepStrictEqual(run(c, 'pad.profile'), run(c, 'phone.profile'), 'the richer device wins the profile on a first meeting');
  assert.strictEqual(run(c, "phone.weights['2020-01-02']"), 80, 'the tablet’s own record reaches the phone');
  assert.strictEqual(run(c, 'r1.got.removed + r2.got.removed'), 0, 'a first meeting deletes nothing');
  assert.strictEqual(run(c, 'devUnits(phone).size'), run(c, 'devUnits(pad).size'));
});
test('after meeting, an edit or a deletion on one device reaches the other, and the other’s edits survive', c => {
  c.raw = seedV3();
  run(c, `A = sanitize(raw); B = sanitize({}); clone = x => JSON.parse(JSON.stringify(x));
    bB = devMerge(B, clone(A), null).base; bA = devMerge(A, clone(B), null).base;
    k = Object.keys(A.weights).sort(); A.weights[k[0]] = 77.7; delete A.weights[k[1]]; A.meta.edit = 2e12;
    B.weights[k[2]] = 66.6; B.meta.edit = 1.9e12;
    bB = devMerge(B, clone(A), bB, A.meta.edit).base;   // the tablet reads the phone
    bA = devMerge(A, clone(B), bA, B.meta.edit).base;   // then the phone reads the tablet`);
  for (const who of ['A', 'B']) {
    assert.strictEqual(run(c, `${who}.weights[k[0]]`), 77.7, who);
    assert.strictEqual(run(c, `${who}.weights[k[1]]`), undefined, who + ': the deletion travels');
    assert.strictEqual(run(c, `${who}.weights[k[2]]`), 66.6, who + ': the other device’s edit survives');
  }
  // Nothing changed since: meeting again changes nothing on either side.
  assert.strictEqual(run(c, 'r = devMerge(A, clone(B), bA, 0).got; r.added + r.changed + r.removed'), 0);
  assert.strictEqual(run(c, 'r = devMerge(B, clone(A), bB, 0).got; r.added + r.changed + r.removed'), 0);
});
test('a meal logged on each device the same day keeps both, and steps keep the higher count', c => {
  run(c, `A = sanitize({}); B = sanitize({}); clone = x => JSON.parse(JSON.stringify(x)); d = '2026-03-03';
    A.food[d] = [{ id: 'poha', n: 'Pohe', k: 270, q: 1, m: 'breakfast', t: 1.7e12 }]; A.steps[d] = 4000;
    bA = devMerge(A, clone(B), null).base; bB = devMerge(B, clone(A), null).base;
    A.food[d].push({ id: 'dahi', n: 'Dahi', k: 90, q: 1, m: 'lunch', t: 1.7e12 + 5 }); A.steps[d] = 6000;
    B.food[d] = B.food[d].concat([{ id: 'usal', n: 'Usal', k: 200, q: 1, m: 'dinner', t: 1.7e12 + 9 }]); B.steps[d] = 5000;
    devMerge(A, clone(B), bA, 0)`);
  assert.deepStrictEqual(run(c, 'A.food[d].map(e => e.id)'), ['poha', 'dahi', 'usal']);
  assert.strictEqual(run(c, 'A.steps[d]'), 6000);
});
test('the sync file is recognised and merged through the same path the app uses', c => {
  c.raw = seedV3();
  run(c, `S = sanitize({}); DEV.me = 'Pad'; P = { app: 'health-sync', v: 1, from: 'Nord CE 5', at: Date.now(), edit: 1, state: Object.assign(sanitize(raw), { recs: [] }) };
    got = devTakeIn({ name: 'Health sync - Nord CE 5 abcd.json', at: 123, text: JSON.stringify(P) })`);
  assert.strictEqual(run(c, 'got.who'), 'Nord CE 5');
  assert.ok(run(c, 'got.days') > 30);
  assert.strictEqual(run(c, 'Object.keys(S.weights).length'), Object.keys(run(c, 'sanitize(raw).weights')).length);
  assert.strictEqual(run(c, "devMemo().seen['Health sync - Nord CE 5 abcd.json']"), 123);
  assert.strictEqual(run(c, "devTakeIn({ name: 'x', at: 1, text: '{\"app\":\"other\"}' })"), null, 'any other file is left alone');
  assert.strictEqual(run(c, "devTakeIn({ name: 'x', at: 1, text: '{\"app\":\"health-sy' })"), null, 'a file caught mid-copy waits');
});

test('looking in the sync folder every few seconds repaints only when something came in', () => {
  const { N, st } = fakePhone();
  const c = screens(seedV3(), N);
  run(c, `paints = 0; renderSoft = () => { paints++ }; devInfo(); DEV.folder = 'Sync'`);
  run(c, `NEV.devsync({ scanned: 0, files: [], peers: [] })`);
  run(c, `paints = 0; NEV.devsync({ scanned: 0, files: [], peers: [] }); NEV.devsync({ scanned: 0, files: [], peers: [] })`);
  assert.strictEqual(run(c, 'paints'), 0, 'nothing new: the screen is left alone');
  run(c, `NEV.devsync({ scanned: 0, files: [{ name: 'Health sync - Nord CE 5 abcd.json', at: 5 }], peers: [] })`);
  assert.strictEqual(run(c, 'paints'), 1, 'the other device wrote: painted');
  const P = { app: 'health-sync', v: 1, from: 'Nord CE 5', at: Date.now(), edit: Date.now(), state: { weights: { '2026-01-05': 79.5 }, recs: [] } };
  st.files.push(JSON.stringify({ name: 'Health sync - Nord CE 5 abcd.json', at: 6, text: JSON.stringify(P) }));
  run(c, `paints = 0; NEV.devsync({ scanned: 1, files: [{ name: 'Health sync - Nord CE 5 abcd.json', at: 6 }], peers: [] })`);
  assert.strictEqual(run(c, "S.weights['2026-01-05']"), 79.5);
  assert.strictEqual(run(c, 'paints'), 1, 'merged: painted');
  assert.ok(run(c, 'DEV_QUIET <= 3000 && DEV_LOOK <= 5000'), 'written within seconds, looked for within seconds');
});
test('a pull asked while older history is read back reads the last few days as soon as that chunk lands', () => {
  const reads = [];
  const { N } = fakePhone({ hcRead: j => reads.push(JSON.parse(j)) });
  const c = screens(seedV3(), N);
  c.reads = reads;
  run(c, `renderSoft = () => {}; paintSync = () => {}; widgetPush = () => {}; SYNC.status = { granted: ['x'] }; S.meta.back = null; backStep()`);
  assert.ok(run(c, 'SYNC.busy && SYNC.back'));
  run(c, 'syncNow()');
  assert.strictEqual(run(c, 'reads.length'), 1, 'not read twice at once');
  assert.ok(run(c, 'SYNC.again'));
  run(c, `NEV['hc-data']({ from: shift(todayKey(), -120), to: shift(todayKey(), -31), days: {}, ex: [], win: [], read: Date.now() })`);
  assert.ok(!run(c, 'SYNC.back || SYNC.again'));
});

// ---------- restore points, reminders answered from the notification, the sync chip (batch A) ----------
// A phone for the page: the calls the page makes into the Android side, recorded.
function fakePhone(extra = {}) {
  const st = { q: [], acked: [], notes: [], plans: [], files: [], dev: { folder: 'Sync', me: 'Pad 3 wxyz', peers: [], bg: 0, bgErr: '' } };
  const N = Object.assign({
    info: () => '{}', remindAllowed: () => true, remind: j => st.plans.push(JSON.parse(j)), notifyNow: (id, title, text, hash) => st.notes.push({ id, title, text, hash }),
    actPeek: () => JSON.stringify(st.q), actAck: ids => { const d = JSON.parse(ids); st.acked.push(...d); st.q = st.q.filter(a => !d.includes(a.id)); },
    devStatus: () => JSON.stringify(st.dev), devScan: () => {}, devWrite: () => {}, devTake: () => st.files.shift() ?? null,
  }, extra);
  return { N, st };
}
test('restore points: several are kept, each Undo goes back to its own copy, and an undo wipes none of the others', c => {
  run(c, `S = sanitize({}); S.weights['2026-01-01'] = 80; a = snapshot('Before importing a backup');
    S.weights['2026-01-02'] = 81; b = snapshot('Before syncing with Pad 3', true);
    S.weights['2026-01-03'] = 82;`);
  assert.deepStrictEqual(run(c, 'snapList().map(x => x.why)'), ['Before syncing with Pad 3', 'Before importing a backup']);
  // The import's Undo, tapped after a sync took its own copy, still goes back to before the import.
  assert.ok(run(c, 'restoreSnapshot(a)'));
  assert.deepStrictEqual(run(c, 'Object.keys(S.weights)'), ['2026-01-01']);
  assert.deepStrictEqual(run(c, 'snapList().map(x => x.why)'), ['Before undo', 'Before syncing with Pad 3', 'Before importing a backup'], 'the undo kept a copy and wiped none');
  // And the undo itself can be undone.
  assert.ok(run(c, 'restoreSnapshot(snapList()[0].id)'));
  assert.deepStrictEqual(run(c, 'Object.keys(S.weights)'), ['2026-01-01', '2026-01-02', '2026-01-03']);
  assert.strictEqual(run(c, "restoreSnapshot('nope')"), false);
  // A browser holds the copies in localStorage beside the data: three at most, and fewer when they are large.
  run(c, `for (let i = 0; i < 5; i++) snapshot('copy ' + i)`);
  assert.strictEqual(run(c, 'snapList().length'), 3);
  run(c, `S.profile.big = 'x'.repeat(1.4e6); snapshot('big one'); snapshot('big two')`);
  assert.deepStrictEqual(run(c, 'snapList().map(x => x.why)'), ['big two'], 'only the newest when two would not fit');
  // The single copy older versions kept becomes the first of the list.
  run(c, `localStorage.setItem(SNAP, JSON.stringify({ at: 1.75e12, why: 'Before erasing everything', data: sanitize({ weights: { '2026-02-02': 70 } }) })); snapCache = undefined`);
  assert.deepStrictEqual(run(c, 'snapList().map(x => x.why)'), ['Before erasing everything']);
  assert.ok(run(c, 'restoreSnapshot()'));
  assert.strictEqual(run(c, "S.weights['2026-02-02']"), 70);
});
test('data checks: the native engine checks not run yet (Vault.kt sends null) leave Data checks, Heart and Insights drawn', () => {
  // Before Today, Food, Heart, Insights or You has been checked once, Vault.kt has no file for it and sends null.
  const stats = JSON.stringify({ saved: Date.now(), state: 1000, today: null, food: null, heart: null, insights: null, you: null, handover: null });
  const { N } = fakePhone({ vaultRead: () => null, vaultWrite: () => {}, vaultFlush: () => {}, vaultStats: () => stats, vaultPoints: () => '[]', recAll: () => '[]', recBin: () => '[]' });
  const c = screens(seedV3(), N);
  const C = run(c, 'runChecks()');
  for (const id of ['s-today', 's-food', 's-heart', 's-insights', 's-you']) assert.strictEqual(C.find(x => x.id === id)?.status, 'na', id);
  for (const p of ["vChecks()", "(SUB.recovery = 'rec', vRecovery())", "(SUB.review = 'brief', vReview())", "(SUB.review = 'long', vReview())"]) assert.doesNotMatch(String(run(c, p)), /could not be shown/, p);
  // And once a check has run, its differences are listed as before.
  const S2 = JSON.stringify({ today: { n: 3, same: 2, at: Date.now(), diffAt: Date.now(), diffs: ['kcal 1800 against 1790'] } });
  const c2 = screens(seedV3(), fakePhone({ vaultRead: () => null, vaultWrite: () => {}, vaultFlush: () => {}, vaultStats: () => S2, vaultPoints: () => '[]', recAll: () => '[]', recBin: () => '[]' }).N);
  const T = run(c2, "runChecks().find(x => x.id === 's-today')");
  assert.strictEqual(T.status, 'look');
  assert.strictEqual(T.items.length, 1);
});
test('restore points in the app: syncs are marked, kept apart from imports, and listed in Backup and data', () => {
  const files = new Map();
  const { N } = fakePhone({
    vaultRead: () => null, vaultWrite: () => {}, vaultFlush: () => {}, vaultStats: () => '{}', vaultPoints: () => '[]', recAll: () => '[]', recBin: () => '[]',
    // As Vault.kt: one file each, the newest 8, and of the "-sync" ones only the newest 4.
    snapAdd: (j, sync) => { const at = JSON.parse(j).at; let n = at; while (files.has(`${n}${sync ? '-sync' : ''}.json`)) n++; const name = `${n}${sync ? '-sync' : ''}.json`; files.set(name, j);
      const all = [...files.keys()].sort().reverse(); all.filter(x => x.includes('-sync')).slice(4).forEach(x => files.delete(x)); [...files.keys()].sort().reverse().slice(8).forEach(x => files.delete(x)); return name; },
    snapList: () => JSON.stringify([...files.keys()].sort().reverse().map(name => ({ name, at: +name.slice(0, 13), why: JSON.parse(files.get(name)).why, bytes: files.get(name).length }))),
    snapGet: name => files.get(name) ?? null,
  });
  const c = screens(seedV3(), N);
  const imp = run(c, `S.profile.h = 171; snapshot('Before importing a backup')`);
  run(c, `for (let i = 0; i < 6; i++) { S.steps['2026-01-0' + (i + 1)] = 1000 + i; P = { app: 'health-sync', v: 1, from: 'Nord CE 5 abcd', at: Date.now(), edit: Date.now(), state: Object.assign(sanitize({ steps: { ['2026-02-0' + (i + 1)]: 5000 } }), { recs: [] }) };
    devTakeIn({ name: 'Health sync - Nord CE 5 abcd.json', at: 100 + i, text: JSON.stringify(P) }); }`);
  const L = run(c, 'snapList()');
  assert.strictEqual(L.filter(x => /^Before syncing with Nord CE 5$/.test(x.why)).length, 4, 'four sync copies kept');
  assert.ok(L.some(x => x.id === imp), 'six syncs later, the import’s copy is still there');
  assert.ok(run(c, `restoreSnapshot(${JSON.stringify(imp)})`));
  assert.strictEqual(run(c, 'S.profile.h'), 171);
  const html = run(c, 'vSetData()');
  assert.match(html, /Before recent changes/);
  assert.match(html, /Before importing a backup/);
  assert.strictEqual((html.match(/data-hold="snaprestore"/g) || []).length, run(c, 'snapList().length'));
  // A sync that changes nothing keeps no copy.
  const n = run(c, 'snapList().length');
  run(c, `devTakeIn({ name: 'Health sync - Nord CE 5 abcd.json', at: 999, text: JSON.stringify(P) })`);
  assert.strictEqual(run(c, 'snapList().length'), n);
});
test('reminders: the weigh-in takes a typed weight, the food log offers yesterday’s breakfast, and what is done is told to the other device', () => {
  const { N, st } = fakePhone();
  const c = screens(seedV3(), N);
  const k = run(c, 'todayKey()'), y = run(c, 'shift(todayKey(), -1)'), t1 = run(c, 'shift(todayKey(), 1)');
  run(c, `S.settings.remAm = '06:00'; S.settings.remPm = '23:59'; delete S.weights['${k}']; delete S.manual.weights['${k}'];
    S.food['${y}'] = [{ id: 'poha', n: 'Pohe (1 plate)', k: 270, q: 1, m: 'breakfast' }, { id: 'tea', n: 'Tea', k: 60, q: 1, m: 'breakfast' }, { id: 'dal', n: 'Dal', k: 200, q: 1, m: 'lunch' }];
    S.food['${k}'] = []; delete S.food['${t1}']; save(); remindPlan()`);
  const plan = st.plans.pop(), pm = plan.items.find(x => x.id === 'pm' + k), am = plan.items.find(x => x.id === 'am' + t1);
  assert.deepStrictEqual([pm.act, pm.k, pm.from, pm.label], ['meal', k, y, 'Pohe, Tea']);
  assert.strictEqual(plan.items.find(x => x.id === 'pm' + t1).act, undefined, 'tomorrow: today’s breakfast is not in yet');
  assert.deepStrictEqual([am.act, am.k], ['weight', t1]);
  assert.ok(!plan.done.includes('am' + k) && !plan.done.includes('pm' + k));
  // Weighed in and three meals logged: today's reminders are done, and the plan says so for the other device.
  run(c, `S.hrv['${k}'] = S.hrv[Object.keys(S.hrv).pop()] || null; if (!S.hrv['${k}']) delete S.hrv['${k}']; setManual('weights', '${k}', 81.2);
    S.food['${k}'] = ['breakfast', 'lunch', 'dinner'].map(m => ({ id: 'dal', n: 'Dal', k: 200, q: 1, m })); save(); remindPlan()`);
  const done = st.plans.pop().done;
  assert.ok(done.includes('pm' + k), 'food log done');
  assert.strictEqual(done.includes('am' + k), run(c, `!strapInUse() || !!S.hrv['${k}']`), 'the weigh-in, done when nothing else is due that morning');
});
test('answers from a notification are taken in once: saved before the queue drops them, never doubled, never lost', () => {
  const { N, st } = fakePhone();
  let atAck = null;
  N.actAck = ids => { atAck = c.localStorage.getItem('health.v1'); const d = JSON.parse(ids); st.acked.push(...d); st.q = st.q.filter(a => !d.includes(a.id)); };
  const c = screens(seedV3(), N);
  const k = run(c, 'todayKey()'), y = run(c, 'shift(todayKey(), -1)'), t0 = Date.now();
  run(c, `delete S.weights['${k}']; delete S.manual.weights['${k}']; S.food['${y}'] = [{ id: 'poha', n: 'Pohe', k: 270, q: 1, m: 'breakfast', t: 1.7e12 }]; S.food['${k}'] = []; save(); DEV.folder = null`);
  st.q.push({ id: 'w' + t0, kind: 'weight', k, kg: 82.4, t: t0 }, { id: 'mpm' + k, kind: 'meal', m: 'breakfast', k, from: y, t: t0 + 5 });
  assert.strictEqual(run(c, 'actIn()'), 2);
  assert.strictEqual(run(c, `S.weights['${k}']`), 82.4);
  assert.strictEqual(run(c, `S.manual.weights['${k}']`), 1, 'a typed weight, like one typed in the app');
  assert.deepStrictEqual(run(c, `S.food['${k}'].map(e => [e.id, e.m, e.t])`), [['poha', 'breakfast', t0 + 5]]);
  assert.deepStrictEqual(st.acked, ['w' + t0, 'mpm' + k]);
  assert.ok(atAck && JSON.parse(atAck).weights[k] === 82.4 && JSON.parse(atAck).meta.acts['mpm' + k], 'on the disk before the queue let go');
  // A crash after applying but before the queue dropped them: the same answers come again and change nothing.
  st.q.push({ id: 'w' + t0, kind: 'weight', k, kg: 82.4, t: t0 }, { id: 'mpm' + k, kind: 'meal', m: 'breakfast', k, from: y, t: t0 + 5 });
  assert.strictEqual(run(c, 'actIn()'), 0);
  assert.strictEqual(run(c, `S.food['${k}'].length`), 1, 'no second breakfast');
  assert.strictEqual(st.q.length, 0, 'and the queue is emptied');
  // A second "same breakfast" (another reminder) once breakfast is in adds nothing; a later typed weight does not
  // overwrite one already typed for the day.
  st.q.push({ id: 'mpm-other', kind: 'meal', m: 'breakfast', k, from: y, t: t0 + 9 }, { id: 'w2', kind: 'weight', k, kg: 90, t: t0 + 9 });
  run(c, 'actIn()');
  assert.strictEqual(run(c, `S.food['${k}'].length`), 1);
  assert.strictEqual(run(c, `S.weights['${k}']`), 82.4);
  // Nonsense never gets in: a weight a body cannot have, a day in the future, a breakfast from nowhere.
  st.q.push({ id: 'w3', kind: 'weight', k: '2099-01-01', kg: 80 }, { id: 'w4', kind: 'weight', k, kg: 900 }, { id: 'x', kind: 'rm -rf', k });
  run(c, `delete S.weights['${k}']; delete S.manual.weights['${k}']; actIn()`);
  assert.strictEqual(run(c, `S.weights['${k}']`), undefined);
  assert.strictEqual(st.q.length, 0);
});
test('answers from a notification wait for the first look in the sync folder, and undoing that sync keeps them', () => {
  const { N, st } = fakePhone();
  const c = screens(seedV3(), N);
  const k = run(c, 'todayKey()'), t0 = Date.now();
  run(c, `var render = () => {}, renderSoft = () => {}; delete S.weights['${k}']; delete S.manual.weights['${k}']; save(); devInfo(); devScan(); TOASTS = []; toast = (m, ms, u) => TOASTS.push({ m, u })`);
  st.q.push({ id: 'w' + t0, kind: 'weight', k, kg: 79.9, t: t0 });
  assert.strictEqual(run(c, 'actIn()'), 0, 'waits while the folder is being read');
  assert.strictEqual(st.q.length, 1);
  const P = { app: 'health-sync', v: 1, from: 'Nord CE 5 abcd', at: Date.now(), edit: Date.now(), state: Object.assign(run(c, "sanitize({ steps: { '2026-02-02': 12345 } })"), { recs: [] }) };
  st.files.push(JSON.stringify({ name: 'Health sync - Nord CE 5 abcd.json', at: 5, text: JSON.stringify(P) }));
  run(c, `NEV.devsync({ scanned: 1, files: [{ name: 'Health sync - Nord CE 5 abcd.json', at: 5 }], peers: [{ who: 'Nord CE 5 abcd', at: Date.now(), fg: Date.now() }] })`);
  assert.strictEqual(run(c, `S.weights['${k}']`), 79.9);
  assert.strictEqual(run(c, "S.steps['2026-02-02']"), 12345);
  const undo = run(c, 'TOASTS.findIndex(t => /^Synced with/.test(t.m))');
  assert.ok(undo >= 0, 'the sync says what came in');
  run(c, `TOASTS[${undo}].u.fn()`);
  assert.strictEqual(run(c, "S.steps['2026-02-02']"), undefined, 'the sync is undone');
  assert.strictEqual(run(c, `S.weights['${k}']`), 79.9, 'the weight typed into the reminder is not');
});
test('a morning check with the screen off ends in one notification, in the words Today uses', () => {
  const { N, st } = fakePhone();
  const c = screens(seedV3(), N);
  const k = run(c, 'todayKey()');
  run(c, `S.hrv['${k}'] = cleanHrv({ rmssd: 48.2, hr: 55, q: 98, t: Date.now() }); save()`);
  assert.strictEqual(run(c, `checkNotify(true, '${k}')`), false, 'on screen: the result card says it');
  run(c, 'document.hidden = true');
  assert.strictEqual(run(c, `checkNotify(true, '${k}')`), true);
  const R = run(c, `readiness('${k}').level`), W = run(c, `[VERDICT_WORD[readiness('${k}').level], VERDICT_DO[readiness('${k}').level][0]]`);
  assert.deepStrictEqual(st.notes[0], { id: 'check' + k, title: `${W[0]}: ${W[1].charAt(0).toLowerCase()}${W[1].slice(1)}`, text: `HRV 48.2 ms. ${run(c, `VERDICT_DO['${R}'][1]`)}`, hash: 'recovery' });
  run(c, `checkNotify(false, '${k}', 'Only 60% of beats were clean, so no result was saved.')`);
  assert.deepStrictEqual([st.notes[1].title, st.notes[1].text], ['Morning check not saved', 'Only 60% of beats were clean, so no result was saved.']);
  const h9 = fs.readFileSync(path.join(root, 'h9.js'), 'utf8');
  assert.strictEqual((h9.match(/if \(me\) checkNotify\(/g) || []).length, 2, 'both ends of hrMorningDone notify');
});
test('the sync chip on Today: when this device last looked, with whom, and red when failing or stale', () => {
  const { N, st } = fakePhone();
  const c = screens(seedV3(), N);
  const now = Date.now();
  run(c, 'DEV.folder = null');
  assert.strictEqual(run(c, 'devChip()'), '', 'only once sync is set up');
  assert.doesNotMatch(run(c, 'vToday()'), /devchip/);
  run(c, `DEV.folder = 'Sync'; DEV.ok = ${now - 120000}; DEV.peers = [{ name: 'Health sync - Nord CE 5 abcd.json', at: ${now - 3600e3} }]; DEV.status = []`);
  assert.deepStrictEqual(run(c, 'devHealth()'), { bad: false, line: 'Synced 2 min ago with Nord CE 5' });
  assert.match(run(c, 'vToday()'), /class="syncdot devchip "[^>]*><i><\/i>Synced 2 min ago with Nord CE 5/);
  // The status file is newer than the sync file: it counts as heard from.
  run(c, `DEV.peers[0].at = ${now - 5 * 864e5}; DEV.status = [{ who: 'Nord CE 5 abcd', at: ${now - 3600e3}, fg: 0 }]`);
  assert.strictEqual(run(c, 'devHealth().bad'), false);
  run(c, `DEV.status = []`);
  assert.deepStrictEqual(run(c, 'devHealth()'), { bad: true, line: 'No sync from Nord CE 5 for 5 d' });
  run(c, `DEV.peers[0].at = ${now}; DEV.err = 'Could not read the sync folder: gone'`);
  assert.deepStrictEqual(run(c, 'devHealth()'), { bad: true, line: 'Sync failing', why: 'Could not read the sync folder: gone' });
  assert.match(run(c, 'devChip()'), /devchip err/);
  // A failure in the background counts until a look from the open app goes well.
  run(c, `DEV.err = ''; DEV.bgErr = 'no permission'; DEV.bg = ${now - 60000}; DEV.ok = ${now - 120000}`);
  assert.strictEqual(run(c, 'devHealth().bad'), true);
  run(c, `DEV.ok = ${now}`);
  assert.strictEqual(run(c, 'devHealth().bad'), false);
  run(c, 'DEV.peers = []; DEV.status = []');
  assert.deepStrictEqual(run(c, 'devHealth()'), { bad: false, line: 'Sync set up · no other device yet' });
  // What the Android side reports reaches the chip.
  st.dev = { folder: 'Sync', me: 'Pad 3 wxyz', peers: [{ who: 'Nord CE 5 abcd', at: now - 6e4, fg: now - 6e4 }], bg: now - 3e5, bgErr: '' };
  run(c, 'devInfo()');
  assert.deepStrictEqual(run(c, 'DEV.status.map(p => p.who)'), ['Nord CE 5 abcd']);
});
test('the Android side: internet only for GitHub updates, every new receiver private, and the bridge has what the page calls', () => {
  const A = p => fs.readFileSync(path.join(root, 'android/app/src/main', p), 'utf8');
  const man = A('AndroidManifest.xml'), bridge = A('java/app/health/Bridge.kt');
  // The one use of the internet is Updater.kt asking GitHub for this repository's release, over https, to a fixed list of hosts.
  const upd = A('java/app/health/Updater.kt'), main = A('java/app/health/MainActivity.kt'), net = A('res/xml/network_security_config.xml');
  assert.match(man, /android:networkSecurityConfig="@xml\/network_security_config"/);
  assert.match(net, /cleartextTrafficPermitted="false"/);
  assert.match(net, /<certificates src="system" \/>/);
  assert.doesNotMatch(net, /src="user"/);
  assert.match(upd, /const val LATEST = "https:\/\/api\.github\.com\/repos\/yoyo196204-hub\/Health\/releases\/latest"/);
  assert.match(upd, /url\.protocol != "https" \|\| url\.host !in HOSTS/);
  assert.match(upd, /instanceFollowRedirects = false/);
  assert.match(upd, /val v = verify\(part\)/);
  const hosts = upd.match(/val HOSTS = setOf\(([^)]*)\)/)[1].match(/"[^"]+"/g).map(h => h.slice(1, -1)).sort();
  assert.deepStrictEqual(hosts, ['api.github.com', 'github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com']);
  for (const kt of fs.readdirSync(path.join(root, 'android/app/src/main/java/app/health'), { recursive: true }).filter(f => f.endsWith('.kt') && f !== 'Updater.kt'))
    assert.doesNotMatch(fs.readFileSync(path.join(root, 'android/app/src/main/java/app/health', kt), 'utf8'), /openConnection\(|HttpURLConnection|OkHttp|Socket\(/, kt);
  // The page inside the app still reaches nothing outside it: every request is answered from the app's files or refused.
  assert.match(main, /assets\.shouldInterceptRequest\(req\.url\)\s*\?: WebResourceResponse\("text\/plain", "utf-8", 404/);
  assert.match(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), /default-src 'self';[^"]*connect-src 'self'/);
  for (const r of ['RemindReceiver', 'ActReceiver']) assert.match(man, new RegExp(`android:name="\\.${r}" android:exported="false"`));
  for (const m of ['snapAdd', 'snapList', 'snapGet', 'actPeek', 'actAck', 'notifyNow', 'devStatus', 'devScan', 'devTake', 'remind'])
    assert.match(bridge, new RegExp(`@JavascriptInterface fun ${m}\\(`), m);
  // Kotlin allows one val per declaration: "val a = 1, b = 2" does not build.
  for (const f of fs.readdirSync(path.join(root, 'android/app/src/main/java/app/health'), { recursive: true }).filter(f => f.endsWith('.kt')))
    fs.readFileSync(path.join(root, 'android/app/src/main/java/app/health', f), 'utf8').split('\n').forEach((l, i) => assert.doesNotMatch(l, /^\s*(val|var) \w+(: [\w<>?]+)? = [^,()]+, \w+ =/, `${f}:${i + 1}`));
});

// ---------- data safety (safe.js): damaged copies on open, checked backups, and sync that cannot go backwards ----------
// A saved copy as this version writes it: seeded data, cleaned, with a save counter.
const saved = (c, seq = 20) => run(c, `JSON.stringify(Object.assign(sanitize(raw), { meta: Object.assign(sanitize(raw).meta, { seq: ${seq} }) }))`);
function phoneWith(c0, { vault = null, points = {}, local = null }) {
  const st = { state: vault, snaps: {} };
  const N = {
    info: () => '{}', vaultRead: () => st.state, vaultWrite: j => { st.state = j; }, vaultFlush: () => {}, vaultStats: () => '{}', recAll: () => '[]', recBin: () => '[]',
    vaultPoints: () => JSON.stringify(Object.entries(points).map(([name, p]) => ({ kind: 'day', name, at: p.at, bytes: p.text.length }))),
    vaultPoint: (k, name) => points[name]?.text ?? null,
    snapAdd: j => { const n = `${1.7e12 + Object.keys(st.snaps).length}.json`; st.snaps[n] = j; return n; }, snapGet: n => st.snaps[n] ?? null,
    snapList: () => JSON.stringify(Object.keys(st.snaps).map(name => ({ name, at: +name.slice(0, 13), why: JSON.parse(st.snaps[name]).why }))),
  };
  const c = screens(c0.raw, N);
  run(c, local != null ? `localStorage.setItem(KEY, ${JSON.stringify(local)})` : 'localStorage.removeItem(KEY)');
  return { c, st };
}
test('on open, a truncated file in the app is replaced by the newest good restore point, chosen by save counter not by file time', c => {
  c.raw = seedV3();
  const good = saved(c, 30), older = saved(c, 10), full = run(c, 'Object.keys(sanitize(raw).weights).length');
  // A clock that jumped forward made the older point look newer by its file time.
  const { c: p } = phoneWith(c, { vault: good.slice(0, good.length >> 1), points: { 'a.json': { at: 2e12, text: older }, 'b.json': { at: 1.7e12, text: good } } });
  run(p, 'S = load()');
  assert.strictEqual(run(p, 'Object.keys(S.weights).length'), full);
  assert.strictEqual(run(p, 'S.meta.seq'), 30, 'the point with the higher save counter');
  assert.match(run(p, 'loadNote'), /restore point/);
  assert.ok(run(p, "errList().some(e => e.d && /vault copy was unreadable/.test(e.m))"), 'logged as a data problem');
});
test('on open, bad JSON with no daily backup comes back from the copy kept before the last change', c => {
  c.raw = seedV3();
  run(c, "S = sanitize(raw); S.meta.seq = 5; snapshot('Before importing a backup'); localStorage.setItem(KEY, '{\"v\":4,\"weights\":{');");
  run(c, 'S = load()');
  assert.ok(run(c, 'Object.keys(S.lifts).length') > 0);
  assert.match(run(c, 'loadNote'), /unreadable/);
  assert.strictEqual(run(c, "localStorage.getItem(KEY + '.corrupt')"), '{"v":4,"weights":{');
});
test('on open, half-written records are repaired from the restore point, newer records are kept, and the repair can be undone', c => {
  c.raw = seedV3();
  const whole = JSON.parse(saved(c, 40)), d = Object.keys(whole.hrv).sort().pop(), f = Object.keys(whole.food).sort()[0];
  const damaged = JSON.parse(JSON.stringify(whole));
  damaged.hrv[d] = { rmssd: 41 };                        // the heart rate never written
  damaged.food[f] = [{ id: 'x' }];                        // an entry cut off
  damaged.weights['2099-01-01'] = 80; delete damaged.weights['2099-01-01'];
  const today = run(c, 'todayKey()'); damaged.waist[today] = 88.5; damaged.meta.seq = 41;   // made after the point
  run(c, `localStorage.setItem(KEY + '.bak', ${JSON.stringify(JSON.stringify(whole))}); localStorage.setItem(KEY, ${JSON.stringify(JSON.stringify(damaged))})`);
  run(c, 'S = load()');
  assert.deepStrictEqual(run(c, `S.hrv['${d}']`), JSON.parse(JSON.stringify(whole.hrv[d])), 'the morning check is whole again');
  assert.strictEqual(run(c, `S.food['${f}'].length`), whole.food[f].length);
  assert.strictEqual(run(c, `S.waist['${today}']`), 88.5, 'what was written after the point stays');
  assert.strictEqual(run(c, 'SAFE.report.n'), 2);
  assert.match(run(c, 'loadNote'), /2 records brought back/);
  assert.ok(run(c, 'SAFE.undo'));
  assert.ok(run(c, 'restoreSnapshot(SAFE.undo)'));
  assert.strictEqual(run(c, `S.hrv['${d}']`), undefined, 'Undo goes back to the copy as it was read');
});
test('on open, a copy missing records the last save counted is filled back in, and an ordinary open repairs nothing', c => {
  c.raw = seedV3();
  run(c, 'S = sanitize(raw); save(); saveFlush()');
  run(c, "localStorage.setItem(KEY + '.bak', localStorage.getItem(KEY))");
  run(c, 'S = load()');
  assert.strictEqual(run(c, 'SAFE.report'), null, 'a whole copy is left alone');
  assert.strictEqual(run(c, 'dataErrors().length'), 0);
  // Something cut forty days of food from the copy without a save of the app's own.
  run(c, "const o = JSON.parse(localStorage.getItem(KEY)); for (const k of Object.keys(o.food).slice(0, 40)) delete o.food[k]; localStorage.setItem(KEY, JSON.stringify(o))");
  const before = run(c, 'Object.keys(S.food).length');
  run(c, 'S = load()');
  assert.strictEqual(run(c, 'Object.keys(S.food).length'), before);
  assert.strictEqual(run(c, 'SAFE.report.n'), Math.min(40, before));
});
test('on open, a clock that jumped cannot leave the last edit in the future, and entries dated ahead are counted', () => {
  const c = screens({}); c.raw = seedV3(); run(c, 'localStorage.removeItem(KEY)');
  run(c, "S = sanitize(raw); S.meta.edit = Date.now() + 5 * 365 * DAY; S.weights[shift(todayKey(), 400)] = 80; save(); saveFlush(); S = load()");
  assert.ok(run(c, 'S.meta.edit <= Date.now()'));
  assert.strictEqual(run(c, 'SAFE.future'), 1);
  assert.match(run(c, 'healthCard()'), /Dated after today/);
});
test('backups: one read back the same counts, one that differs is flagged, and one older than 3 days asks gently', () => {
  const c = screens({}); c.raw = seedV3();
  run(c, 'S = sanitize(raw)');
  assert.deepStrictEqual(run(c, 'safeAttention().map(a => a.line)'), ['No backup yet']);
  run(c, "bkDone(true, 'Documents', bkSum('x'))");
  assert.deepStrictEqual(run(c, 'safeAttention()'), []);
  assert.match(run(c, 'healthCard()'), /Documents/);
  run(c, 'S.meta.bkv.at -= 4 * DAY');
  assert.deepStrictEqual(run(c, 'safeAttention().map(a => a.line)'), ['Last checked backup 4 days ago']);
  assert.match(run(c, 'storeDot()'), /href="#set-data"/);
  run(c, "bkDone(false, 'Documents', 'x')");
  assert.strictEqual(run(c, 'safeAttention()[0].line'), 'Last backup failed its check');
  // A sum stays with the data through a save and a load.
  run(c, 'save(); saveFlush(); S = load()');
  assert.strictEqual(run(c, 'S.meta.bkv.ok'), false);
});
atest('backups: an export is read back from its file and compared before it counts', async c => {
  c.raw = seedV3();
  run(c, 'S = sanitize(raw); t = backupText()');
  await vm.runInContext("bkCheckText(t, new Blob([t]), 'a file')", c);
  assert.strictEqual(run(c, 'S.meta.bkv.ok'), true);
  await vm.runInContext("bkCheckText(t, new Blob([t.slice(0, -40)]), 'a file')", c);
  assert.strictEqual(run(c, 'S.meta.bkv.ok'), false, 'a cut-off file does not count');
});
test('backups: the app reads its backup back with the same checksum the page sends', c => {
  const files = fs.readFileSync(path.join(root, 'android/app/src/main/java/app/health/Files.kt'), 'utf8');
  const bridge = fs.readFileSync(path.join(root, 'android/app/src/main/java/app/health/Bridge.kt'), 'utf8');
  assert.match(bridge, /fun backupWrite\(json: String, manual: Boolean, sum: String\)/);
  assert.match(bridge, /fun saveFileChecked\(/);
  // Files.sum, as Kotlin runs it: 32-bit FNV-1a over UTF-16 units, then the length, both in base 36.
  assert.match(files, /var h = 0x811c9dc5\.toInt\(\)/); assert.match(files, /h = h xor c\.code; h \*= 16777619/);
  assert.match(files, /\(h\.toLong\(\) and 0xffffffffL\)\.toString\(36\) \+ s\.length\.toString\(36\)/);
  const kt = s => { let h = 0x811c9dc5 | 0; for (const ch of s.split('')) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36) + s.length.toString(36); };
  for (const t of ['', '{"a":1}', 'ünïcødé 🏋️ data', run(c, 'JSON.stringify(sanitize({}))')]) assert.strictEqual(run(c, `bkSum(${JSON.stringify(t)})`), kt(t));
});
test('errors that touch your data are logged with where they happened and counted in Storage health', () => {
  const c = screens({});
  run(c, "logError(new Error('x'), 'store:keep undo copy', true); logError(new Error('y'), 'ui:thing')");
  assert.strictEqual(run(c, 'dataErrors().length'), 1);
  assert.match(run(c, 'errText()'), /store:keep undo copy.*\[data\] x/);
  assert.match(run(c, 'S = sanitize({}); healthCard()'), /Problems this week/);
});
// Two devices, each writing its own file; the files as the other reads them.
function twoDevices(c) {
  run(c, `devFile = (st, who, seq, inst = 'i-' + who) => { const state = JSON.stringify(Object.assign({}, st, { recs: [] }));
    return JSON.stringify({ app: 'health-sync', v: 2, from: who, at: Date.now(), edit: st.meta.edit, seq, inst, sum: bkSum(state), state: JSON.parse(state) }); }`);
}
test('sync: two devices that change the same record in the same moment end up with the same value', c => {
  run(c, `A = sanitize({ weights: { '2026-03-01': 80 } }); B = sanitize({ weights: { '2026-03-01': 80 } });
    const bA = devMerge(A, JSON.parse(JSON.stringify(B)), null, 0, 'Tab', 'Phone').base, bB = devMerge(B, JSON.parse(JSON.stringify(A)), null, 0, 'Phone', 'Tab').base;
    const t = Date.now(); A.weights['2026-03-01'] = 81; A.meta.edit = t; B.weights['2026-03-01'] = 82; B.meta.edit = t;
    const a0 = JSON.parse(JSON.stringify(A)), b0 = JSON.parse(JSON.stringify(B));
    devMerge(A, b0, bA, t, 'Tab', 'Phone'); devMerge(B, a0, bB, t, 'Phone', 'Tab');`);
  assert.strictEqual(run(c, "A.weights['2026-03-01']"), run(c, "B.weights['2026-03-01']"));
  // Also on a first meeting with as much history on each side.
  run(c, `A = sanitize({ steps: { '2026-03-02': 100 } }); B = sanitize({ steps: { '2026-03-03': 5 } }); A.profile.h = 170; B.profile.h = 180;
    const a1 = JSON.parse(JSON.stringify(A)); devMerge(A, JSON.parse(JSON.stringify(B)), null, 0, 'Tab', 'Phone'); devMerge(B, a1, null, 0, 'Phone', 'Tab');`);
  assert.strictEqual(run(c, 'A.profile.h'), run(c, 'B.profile.h'));
});
test('sync: an edit from a clock in the future does not win over a later real edit', c => {
  run(c, `A = sanitize({ weights: { '2026-03-01': 80 } }); B = sanitize({ weights: { '2026-03-01': 80 } });
    const bA = devMerge(A, JSON.parse(JSON.stringify(B)), null, 0, 'Tab', 'Phone').base;
    B.weights['2026-03-01'] = 70; B.meta.edit = Date.now() + 3 * 365 * DAY;   // the tablet's clock ran years ahead
    A.weights['2026-03-01'] = 81; A.meta.edit = Date.now();
    devMerge(A, JSON.parse(JSON.stringify(B)), bA, B.meta.edit, 'Tab', 'Phone');`);
  assert.strictEqual(run(c, "A.weights['2026-03-01']"), 81);
});
test('sync: an older copy of the other device’s file is skipped, so it cannot undo newer data', () => {
  const { N, st } = fakePhone();
  const c = screens({}, N);
  twoDevices(c);
  run(c, `T = sanitize({ weights: { '2026-03-01': 80 } }); T.meta.edit = Date.now() - 1000;
    old = devFile(T, 'Pad 3 wxyz', 10); T.weights['2026-03-01'] = 79; T.meta.edit = Date.now(); now = devFile(T, 'Pad 3 wxyz', 12);`);
  run(c, "devTakeIn({ name: 'Health sync - Pad 3 wxyz.json', at: 1, text: old }); devTakeIn({ name: 'Health sync - Pad 3 wxyz.json', at: 2, text: now })");
  assert.strictEqual(run(c, "S.weights['2026-03-01']"), 79);
  // A folder-sync app puts the older file back.
  const r = run(c, "devTakeIn({ name: 'Health sync - Pad 3 wxyz.json', at: 3, text: old })");
  assert.strictEqual(r.stale, true);
  assert.strictEqual(run(c, "S.weights['2026-03-01']"), 79, 'the newer weigh-in stays');
  assert.strictEqual(run(c, 'devMemo().seen["Health sync - Pad 3 wxyz.json"]'), 3, 'not read again until it changes');
  // A reinstalled tablet counts from zero again: its new install is met afresh, not skipped.
  run(c, "T.weights['2026-03-04'] = 78; devTakeIn({ name: 'Health sync - Pad 3 wxyz.json', at: 4, text: devFile(T, 'Pad 3 wxyz', 1, 'fresh') })");
  assert.strictEqual(run(c, "S.weights['2026-03-04']"), 78);
  assert.ok(st);
});
test('sync: a file caught while it is still being written is not taken in, and is read again when it changes', () => {
  const { N } = fakePhone();
  const c = screens({}, N);
  twoDevices(c);
  run(c, "T = sanitize({ weights: { '2026-03-01': 80 } }); T.meta.edit = Date.now(); f = devFile(T, 'Pad 3 wxyz', 5)");
  // Cut mid-file, and a whole file whose state does not match its checksum (two writers at once).
  assert.strictEqual(run(c, "devTakeIn({ name: 'Health sync - Pad 3 wxyz.json', at: 1, text: f.slice(0, f.length - 30) })"), null);
  assert.strictEqual(run(c, "devTakeIn({ name: 'Health sync - Pad 3 wxyz.json', at: 2, text: f.replace('\"2026-03-01\":80', '\"2026-03-01\":60') })"), null);
  assert.strictEqual(run(c, "S.weights['2026-03-01']"), undefined);
  assert.strictEqual(run(c, 'devMemo().seen?.["Health sync - Pad 3 wxyz.json"]'), undefined, 'left to be read again');
  run(c, "devTakeIn({ name: 'Health sync - Pad 3 wxyz.json', at: 3, text: f })");
  assert.strictEqual(run(c, "S.weights['2026-03-01']"), 80);
  // This device's own file carries the same guards.
  const P = JSON.parse(run(c, 'DEV.me = "Phone abcd"; devPayload()'));
  assert.deepStrictEqual([P.v, typeof P.seq, typeof P.inst, run(c, `bkSum(${JSON.stringify(JSON.stringify(P.state))})`) === P.sum], [2, 'number', 'string', true]);
});

// ---------- trust in the numbers: the patterns of one real backup, rebuilt from synthetic data (trust-fixture.js) ----------
const trust = c => { c.raw = trustState(); run(c, 'S = sanitize(raw); memo.clear()'); return c; };
test('the watch is the app that supplies sleep and heart rate, with friendly names and unknown ids as "another app"', c => {
  trust(c);
  assert.strictEqual(run(c, 'wornWatch()'), 'Gadgetbridge');
  assert.strictEqual(run(c, 'watchApp()'), 'Gadgetbridge');
  assert.strictEqual(run(c, `appLabel('FitbitMobile')`), 'Fitbit');
  assert.strictEqual(run(c, `appLabel(${JSON.stringify(OPAQUE)})`), 'another app');
  assert.deepStrictEqual(run(c, 'dataApps()'), ['Gadgetbridge', 'Fitbit', 'another app']);
});
test('steps far below the walks the watch recorded are caught, left out, and the better source wins', c => {
  trust(c);
  const k = d => run(c, `shift(todayKey(), -${d})`);
  // 114 to 599 steps on days with a 40-minute walk: under half of the 2,000 the walk implies.
  for (const d of [0, 1, 2]) assert.ok(run(c, `stepsLow('${k(d)}')`) != null, `day -${d} flagged`);
  for (const d of [3, 4]) assert.strictEqual(run(c, `stepsLow('${k(d)}')`), null, 'over half of what a 40-minute walk implies');
  for (const d of [1, 2]) assert.strictEqual(run(c, `stepsOn('${k(d)}')`), null, 'left out of averages');
  // Gadgetbridge's per-minute steps for the same days arrive: Auto takes them, and a chosen source is used as chosen.
  run(c, `mergeSync({ days: { '${k(2)}': { st: 599, sb: { ${JSON.stringify(OPAQUE)}: 599, Gadgetbridge: 6100 } } } }); memo.clear()`);
  assert.strictEqual(run(c, `S.steps['${k(2)}']`), 6100);
  run(c, `S.settings.stepSrc = ${JSON.stringify(OPAQUE)}; stepsRepick(); memo.clear()`);
  assert.strictEqual(run(c, `S.steps['${k(2)}']`), 599);
  run(c, `S.settings.stepSrc = 'auto'; stepsRepick(); memo.clear()`);
  assert.strictEqual(run(c, `S.steps['${k(2)}']`), 6100, 'never a sum of the two');
  // Data checks list the remaining days.
  vm.runInContext('var SETPAGES = {};', c);
  vm.runInContext(fs.readFileSync(path.join(root, 'view-checks.js'), 'utf8'), c, { filename: 'view-checks.js' });
  const C = run(c, "memo.clear(), runChecks().find(x => x.id === 'a-low')");
  assert.strictEqual(C.status, 'look');
  assert.ok(C.items.length >= 2 && C.items.every(i => i.k !== k(2)), 'the day fixed by the better source is not listed');
});
test('the phone’s step counter is one source under every id Health Connect gives it, and stands in where the watch missed walks', c => {
  trust(c);
  const k = d => run(c, `shift(todayKey(), -${d})`), A = 'J9bf760590c593689bdcd944a4d4b8645', B = 'J914c36286ee2385a9bb5a886842ae086';
  run(c, `S = sanitize(Object.assign({}, S, { stb: { '${k(6)}': { ${A}: 300, ${B}: 3738, Gadgetbridge: 102 }, '${k(7)}': { ${A}: 5900, Gadgetbridge: 5000 } } })); memo.clear()`);
  assert.deepStrictEqual(run(c, `S.stb['${k(6)}']`), { 'This phone': 3738, Gadgetbridge: 102 }, 'the fullest count, never their sum');
  assert.strictEqual(run(c, `appLabel('${A}')`), 'This phone');
  assert.strictEqual(run(c, `stepPick('${k(6)}')`), 3738, 'the watch was off most of the day');
  assert.strictEqual(run(c, `stepPick('${k(7)}')`), 5000, 'close counts stay the watch’s');
  // A day the phone counted is read even though the watch was off; the watch's own count that day is not.
  run(c, `delete S.ex['${k(6)}']; S.hrd['${k(6)}'] = Array(288).fill(0).map((_, i) => i < 24 ? 70 : 0); S.steps['${k(6)}'] = 3738; memo.clear()`);
  assert.deepStrictEqual([run(c, `validDay('${k(6)}')`), run(c, `stepsOn('${k(6)}')`)], [false, 3738]);
  run(c, `S.steps['${k(6)}'] = 102; memo.clear()`);
  assert.strictEqual(run(c, `stepsOn('${k(6)}')`), null);
});
test('a cardio trace cut short by the screen going off is rebuilt from its recording, once, and a whole one is left alone', c => {
  const t0 = T0, k = run(c, `dk(new Date(${t0}))`), rec = strapSynth('cardio', t0);
  c.rec = Object.assign(rec, { ref: { s: 'cardio', k, t: t0 } });
  run(c, `RSTORE.map.set(rec.id, cleanRec(rec)); S.cardio['${k}'] = [cleanCardio({ t: ${t0}, dur: 1400, avg: 128, max: 164, z: [500, 500, 300, 100], tr: Array(38).fill(120) })]`);
  assert.strictEqual(run(c, 'cardioRepair()'), 1);
  const x = run(c, `S.cardio['${k}'][0]`);
  assert.strictEqual(x.tr.length, 280);
  assert.ok(x.tr[2] < 105 && x.tr[270] > 145 && x.tr.filter(v => !v).length <= 1, `the ramp is there: ${x.tr[2]} → ${x.tr[270]}`);
  assert.ok(x.a1.length > 25 && x.a1[2][1] > x.a1[x.a1.length - 3][1], 'α1 falls as it gets harder');
  assert.deepStrictEqual([x.avg, x.max, x.z], [128, 164, [500, 500, 300, 100]], 'what was counted from the beats stands');
  assert.strictEqual(run(c, 'cardioRepair()'), 0, 'not done twice');
});
test('a confirmed resting heart rate above 100 stays on screen but never enters a baseline', c => {
  trust(c);
  const k = run(c, 'shift(todayKey(), -10)');
  assert.strictEqual(run(c, `S.rhr['${k}']`), 119, 'kept as confirmed');
  assert.strictEqual(run(c, `restingHR('${k}')`), null);
  assert.strictEqual(run(c, `restingHR('${k}', true).odd`), true);
  assert.ok(run(c, 'hrProfile().rest') < 70, 'resting rate from plausible days only');
  const base = run(c, `range(28).map(d => restingHR(d)?.v).filter(v => v != null)`);
  assert.ok(base.every(v => v <= 100));
});
test('weigh-ins more than 30 days apart are two stretches: no trend, slope or burn is drawn across the gap', c => {
  trust(c);
  const start = run(c, 'shift(todayKey(), -24)');
  assert.strictEqual(run(c, 'segStart()'), start);
  assert.strictEqual(run(c, 'weightGaps().length'), 1);
  assert.strictEqual(run(c, `weighCheck('${start}', 95.15)`), null, 'the first weigh-in after a gap is not a typo');
  assert.strictEqual(run(c, `series().find(x => x.k === '${start}').t`), 95.15, 'the trend starts again');
  assert.strictEqual(run(c, 'energyModel().hist[0].k'), start);
  const fW = run(c, 'factOf("weight")');
  assert.ok(fW.value > 93.8 && fW.value < 95.2, `trend ${fW.value}`);
  assert.strictEqual(fW.since, start);
});
test('a partial day is left out of the burn, skipped differs from not logged, and the burn learns from the pattern', c => {
  trust(c);
  assert.strictEqual(run(c, 'isComplete(todayKey())'), false, 'today has only lunch');
  // Breakfast is logged on 4 of 24 days: a past day with lunch and dinner is complete without it.
  assert.deepStrictEqual(run(c, 'usualMeals(todayKey())'), ['lunch', 'dinner']);
  assert.strictEqual(run(c, 'isComplete(shift(todayKey(), -1))'), true);
  // Skipping breakfast and dinner today still leaves today partial until dinner is logged or skipped.
  run(c, "S.skip[todayKey()] = ['breakfast']; memo.clear()");
  assert.deepStrictEqual(run(c, 'mealsMissing(todayKey())'), ['dinner']);
  assert.strictEqual(run(c, 'isComplete(todayKey())'), false);
  // Someone who logs breakfast every day: a day without it is missing a meal, not a light day.
  run(c, "for (const k of range(20, shift(todayKey(), -2))) S.food[k].push({ id: 'b', n: 'b', u: '1', k: 300, p: 10, fb: 1, c: 30, ft: 10, q: 1, m: 'breakfast' }); memo.clear()");
  assert.strictEqual(run(c, 'isComplete(shift(todayKey(), -1))'), false);
  // The burn: about 1,900 kcal eaten while losing about 0.85 kg in 24 days is a burn near 2,150, not the formula, and
  // nothing from the weigh-ins of a year ago.
  trust(c);
  const B = run(c, 'factOf("burn")'), M = run(c, '({ E: energyModel().E, conf: energyModel().conf, nI: energyModel().nI })');
  assert.ok(M.nI >= 22 && M.nI <= 24, `complete days ${M.nI}`);
  assert.notStrictEqual(B.confidence, 'formula');
  assert.ok(B.value > 1950 && B.value < 2450, `burn ${B.value}`);
  assert.ok(B.lo < B.value && B.hi > B.value);
});
test('openGym is off by default without openGym sets, hides what depends on it, and the training days agree', c => {
  trust(c);
  assert.strictEqual(run(c, 'ogOn()'), false);
  assert.strictEqual(run(c, 'ogPlanStale()'), false);
  assert.strictEqual(run(c, 'trainDays()'), 2, 'with openGym off, the days on Profile');
  run(c, "var el = { dataset: { v: 'on' } }; S.settings.og = 'on'; S.profile.days = trainDays(); memo.clear()");
  assert.strictEqual(run(c, 'trainDays()'), 3, 'with openGym on, the programme’s');
  assert.strictEqual(run(c, 'S.profile.days'), 3, 'and Profile follows');
  // Turning it on by hand is kept; 'auto' turns on once sets arrive.
  run(c, "S.settings.og = 'auto'; S.lifts[shift(todayKey(), -1)] = { prog: 'ppl3', day: 'P', ex: {}, src: 'og' }; memo.clear()");
  assert.strictEqual(run(c, 'ogOn()'), true);
});
test('facts: one shape for every figure, and recovery says plainly when the strap has not been used', c => {
  trust(c);
  for (const key of ['burn', 'burnUsed', 'kcal', 'protein', 'recovery', 'verdict', 'hrvRange', 'sleep', 'weight']) {
    const F = run(c, `factOf('${key}')`);
    for (const f of ['value', 'lo', 'hi', 'n', 'sources', 'confidence', 'word']) assert.ok(f in F, `${key}.${f}`);
    assert.strictEqual(typeof run(c, `factText('${key}')`), 'string');
  }
  const R = run(c, 'factOf("recovery")');
  assert.strictEqual(R.strap.stale, true);
  assert.match(R.note, /no strap morning check since/i);
  // A burn held near the formula is never labelled as yours (A1).
  const U = run(c, 'factOf("burnUsed")');
  if (U.confidence !== 'good') assert.notStrictEqual(U.word, 'Burn, yours');
});

// ---------- Batch 2: coaching ----------
// A state like the one real backup (a heavy man eating about 1,900 kcal on logged days, breakfast on 4 of 24, today only lunch so
// far), but with a KNOWN true burn, so the energy model can be checked against the truth. Every value is made up.
function burnState({ trueBurn = 2300, days = 60, partial = 0 } = {}) {
  const S0 = trustState(), dk = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const day = n => { const d = new Date(); d.setHours(12); d.setDate(d.getDate() - n); return dk(d); };
  let r = 5; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  S0.weights = {}; S0.waist = {}; S0.food = {}; S0.steps = {}; S0.stb = {}; S0.ex = {}; S0.full = {}; S0.skip = {}; S0.hrv = {};
  const meal = (m, kcal, p) => ({ id: 'x' + m, n: m, u: '1 plate', k: kcal, p, fb: 5, c: Math.round(kcal * 0.5 / 4), ft: Math.round(kcal * 0.3 / 9), q: 1, m });
  let W = 98;
  for (let n = days; n >= 0; n--) {
    const k = day(n);
    S0.weights[k] = Math.round((W + (rnd() - 0.5) * 0.7) * 10) / 10; S0.steps[k] = 8000; S0.stb[k] = { Gadgetbridge: 8000 };
    const eaten = 1900 + (rnd() - 0.5) * 300;
    W += (eaten - trueBurn) / 7400;
    if (n === 0) continue;
    // A partial day: only lunch was written down (the rest was eaten and not logged); the true intake is the same.
    if (n % 6 === 3 && n / 6 < partial + 1) S0.food[k] = [meal('lunch', 950, 35)];
    else { S0.food[k] = [meal('lunch', Math.round(eaten / 2), 35), meal('dinner', Math.round(eaten / 2), 35)]; if (n % 6 === 0) S0.food[k].push(meal('breakfast', 350, 15)); }
  }
  S0.meta.stp = null; S0.meta.tgt = null;
  return S0;
}
const burn = (c, o) => { c.raw = burnState(o); run(c, 'S = sanitize(raw); memo.clear()'); return c; };
test('the burn learned from logged days converges on the true burn, and partial days teach it nothing', c => {
  burn(c);
  const M = run(c, '({ E: energyModel().E, sd: energyModel().sd, nI: energyModel().nI, conf: energyModel().conf })');
  assert.ok(Math.abs(M.E - 2300) < 200, `learned ${Math.round(M.E)} against a true 2,300`);
  assert.ok(M.nI >= 40 && M.sd < 200, `${M.nI} complete days, sd ${Math.round(M.sd)}`);
  // The same days with the partial ones (lunch only) logged at all, and with them not logged at all, learn exactly the same.
  burn(c, { partial: 8 });
  const withPartial = run(c, 'energyModel().E'), partialDays = run(c, 'Object.keys(S.food).filter(k => !isComplete(k)).length');
  assert.ok(partialDays >= 8, `${partialDays} partial days`);
  run(c, 'for (const k of Object.keys(S.food)) if (!isComplete(k)) delete S.food[k]; memo.clear()');
  assert.ok(Math.abs(run(c, 'energyModel().E') - withPartial) < 1e-6, 'a partial day moves the burn by nothing');
  // Counted as complete by mistake, they would teach the burn that this person eats far less than they do.
  burn(c, { partial: 8 });
  run(c, 'for (const k of Object.keys(S.food)) if (!isComplete(k)) S.full[k] = true; memo.clear()');
  assert.ok(run(c, 'energyModel().E') < withPartial - 60, 'the guard matters: logged as complete, the same days pull the burn down');
});
test('the calorie target follows the measured burn once reliable, by at most 150 a week, says why, and has an off switch', c => {
  burn(c);
  const T = run(c, '({ r: targets().reliable, f: targets().follow, tr: targets().trust, formula: targets().formula, m: targets().measured, live: targets().live })');
  assert.ok(T.r && T.f && T.tr > 0.6, `reliable ${T.r} trust ${T.tr}`);
  // Last week's target was 1,550, built on a lower burn: it moves 150, not all the way, and the note says why.
  run(c, "S.meta.tgt = { k: 1550, p: 150, at: shift(weekStart(), -7), sig: targetSig(), d: Math.round(targets().tdee) - 120 }; memo.clear(); settleTargets(); memo.clear()");
  const k1 = run(c, 'S.meta.tgt.k'), N = run(c, 'factOf("kcalNote")');
  assert.ok(T.live > 1700, `the live target ${T.live} is well above 1,550`);
  assert.strictEqual(k1, 1700, 'capped at 150 a week');
  assert.strictEqual(N.on, true);
  assert.match(N.word, /Target moved 1,550 → 1,700: your logged days show you burn more\. It moves at most 150 at a time\./);
  // Held for the week, unless the held target leaves under half the deficit: then once, early, by one step.
  run(c, "S.meta.tgt = { k: targets().live + 400, p: 150, at: weekStart(), sig: targetSig(), d: 2900 }; memo.clear()");
  assert.deepStrictEqual(run(c, '[settleTargets(), S.meta.tgt.k - targets().live, S.meta.tgt.e, settleTargets()]'), [true, 250, 1, false]);
  run(c, "S.meta.tgt = { k: targets().live + 100, p: 150, at: weekStart(), sig: targetSig(), d: 2900 }; memo.clear()");
  assert.strictEqual(run(c, 'settleTargets()'), false, 'a small difference waits for Monday');
  // Off: the target is the formula's, whatever the measured burn says, and the measured figure is shown, not used.
  run(c, "S.settings.followBurn = 'off'; S.meta.tgt = null; memo.clear(); settleTargets(); memo.clear()");
  const off = run(c, '({ tr: targets().trust, tdee: targets().tdee, formula: targets().formula, label: burnUsed().label, note: burnUsed().note })');
  assert.strictEqual(off.tr, 0); assert.strictEqual(off.tdee, off.formula); assert.strictEqual(off.label, 'Burn, formula');
  assert.match(off.note, /Follow my measured burn is off/);
  assert.match(run(c, 'sureText("kcal")'), /^Textbook formula/, 'a target on the formula never says it is sure');
  // Too few complete days: not reliable, so the formula stands even with the switch on.
  burn(c, { days: 12 });
  assert.strictEqual(run(c, 'targets().reliable'), false);
  assert.strictEqual(run(c, 'targets().trust'), 0);
});
test('the step target is the 60th percentile of your last nine good days, moves both ways, never during a day, never past the ceiling', c => {
  burn(c);
  assert.match(fs.readFileSync(path.join(root, 'app.js'), 'utf8'), /settleTargets\(\);\s*settleProtein\(\);/, 'render settles the week');
  const put = (n, v) => run(c, `S.steps[shift(todayKey(), -${n})] = ${v}; S.stb[shift(todayKey(), -${n})] = { Gadgetbridge: ${v} }; delete S.ex[shift(todayKey(), -${n})]`);
  run(c, 'S.steps = {}; S.stb = {}; S.ex = {}');
  // The trial's own worked shape: nine days, the sixth smallest (Adams 2013).
  [3000, 1000, 9000, 5000, 2000, 7000, 4000, 8000, 6000].forEach((v, i) => put(i + 1, v)); run(c, 'memo.clear()');
  assert.strictEqual(run(c, 'factOf("stepTarget").value'), 6000);
  assert.strictEqual(run(c, 'targets().stepGoal'), 6000, 'one figure everywhere');
  // Today's own steps never move today's goal; an old day past the nine does not either.
  put(0, 20000); put(12, 20000); run(c, 'memo.clear()');
  assert.strictEqual(run(c, 'factOf("stepTarget").value'), 6000);
  // It goes down as well as up, and says from what.
  run(c, 'S.steps = {}; S.stb = {}'); [2000, 2000, 2000, 2000, 2000, 2000, 6000, 6000, 6000, 6000, 6000].forEach((v, i) => put(i + 1, v)); run(c, 'memo.clear()');
  assert.strictEqual(run(c, 'factOf("stepTarget").value'), 2000);
  assert.strictEqual(run(c, 'stepGoalOn(shift(todayKey(), -5))'), null, 'too few days before it');
  put(1, 2000); [2, 3, 4, 5].forEach(n => put(n, 2000)); [6, 7, 8, 9, 10].forEach(n => put(n, 6000)); run(c, 'memo.clear()');
  assert.deepStrictEqual(run(c, '[factOf("stepTarget").value, factOf("stepTarget").was]'), [6000, 6000]);
  put(1, 100); run(c, `S.ex[shift(todayKey(), -1)] = [{ s: 1, e: 2400001, k: 'Walk', src: 'Gadgetbridge', h: [[105, 2400]] }]; memo.clear()`);
  assert.strictEqual(run(c, 'stepRun(range(28, shift(todayKey(), -1))).vals.includes(100)'), false, 'a broken day is left out');
  for (let n = 1; n <= 9; n++) put(n, 3000); put(10, 3000); put(1, 9000); for (const n of [2, 3, 4]) put(n, 5000); run(c, 'memo.clear()');
  assert.match(run(c, 'factOf("stepTarget").word'), /^Up from 3,000 yesterday\.$/);
  for (let n = 1; n <= 9; n++) put(n, 14000); run(c, 'memo.clear()');
  assert.strictEqual(run(c, 'factOf("stepTarget").value'), 10000, 'capped at the ceiling');
  assert.match(run(c, 'factOf("stepTarget").word'), /ceiling/);
  // Fixed by you: that number.
  run(c, "S.settings.stepMode = 'fixed'; S.settings.stepFixed = 6000; memo.clear()");
  assert.strictEqual(run(c, 'factOf("stepTarget").value'), 6000);
  assert.match(run(c, 'factOf("stepTarget").word'), /Fixed by you/);
  // Under a week of counts: an estimate, called one.
  run(c, "S.settings.stepMode = 'auto'; S.steps = {}; S.stb = {}; memo.clear()");
  assert.strictEqual(run(c, 'factOf("stepTarget").mode'), 'start');
});
test('heart-rate drift: steady minutes 5 to 20 only, read against your own earlier sessions of the same kind', c => {
  run(c, 'S.cardio = {}');
  const put = (n, tr, kind = 'incline') => run(c, `S.cardio[shift(todayKey(), -${n})] = [{ t: ${1e12 + 1e8 - n}, kind: '${kind}', dur: 1300, avg: 150, max: 160, z: [0, 0, 1300, 0], tr: ${JSON.stringify(tr)} }]; memo.clear()`);
  const flat = (a, b) => Array.from({ length: 260 }, (_, i) => (i < 60 ? 100 : i < 150 ? a : b));
  put(9, flat(150, 156)); assert.strictEqual(run(c, 'Math.round(drifts()[0].d * 100) / 100'), 4, '156 over 150');
  assert.match(run(c, 'driftWords(driftRead(drifts()[0].t))'), /^3 more steady sessions of the same kind \(incline walk\)/);
  put(8, flat(150, 200)); put(7, flat(150, 153).slice(0, 239)); put(6, flat(150, 153).map((x, i) => (i > 150 && i < 180 ? 0 : x))); put(5, flat(150, 150), 'run');
  assert.strictEqual(run(c, 'drifts().length'), 2, 'a changed pace, a short session and lost contact are left out');
  put(8, flat(150, 156)); put(7, flat(150, 156)); put(1, flat(150, 153));
  assert.deepStrictEqual(run(c, '(D => [D.n, Math.round(D.was * 100) / 100, D.word])(driftRead(drifts()[0].t))'), [3, 4, 'less']);
  put(1, flat(150, 156)); assert.strictEqual(run(c, 'driftRead(drifts()[0].t).word'), 'same');
  put(1, flat(150, 159)); assert.strictEqual(run(c, 'driftRead(drifts()[0].t).word'), 'more');
});
test('hard cardio is offered only at your usual recovery, never two days running, at most twice in a week', c => {
  run(c, "S.cardio = {}; S.ex = {}; S.lifts = {}; readiness = () => ({ level: LV, why: [] }); illness = () => ({ on: SICK })");
  const kind = (lv, hard = [], sick = false) => run(c, `var LV = '${lv}', SICK = ${sick}; S.cardio = {}; for (const n of ${JSON.stringify(hard)}) S.cardio[shift(todayKey(), -n)] = [{ t: 1e12 + n, kind: 'run', dur: 1500, z: [0, 0, 1300, 0] }]; memo.clear(); trainToday().kind`);
  assert.deepStrictEqual([kind('go'), kind('go', [1]), kind('go', [2]), kind('go', [2, 5]), kind('go', [2, 7])], ['hard', 'easy', 'hard', 'easy', 'hard']);
  assert.deepStrictEqual([kind('care'), kind('easy'), kind('unknown'), kind('go', [], true), kind('go', [0])], ['easy', 'easy', 'feel', 'rest', 'done']);
});
// Every script of the page, without a browser, at a moment of the day, on six ordinary weeks.
function wholePage(at) {
  const c = require('./contradict.js').page(new Date(at)); c.raw = seedV3(new Date(at));
  run(c, 'var S = sanitize(raw); var day = todayKey(); var trainDay = null; memo.clear()'); return c;
}
test('your usual meal: foods on half of at least 4 logged days, as you last had them, in one tap with Undo', () => {
  const c = wholePage('2026-11-20T13:00:00');
  const eat = (n, ...ids) => run(c, `S.food[shift(todayKey(), -${n})] = ${JSON.stringify(ids)}.map(([id, q]) => ({ id, n: id, u: '1', k: 100, p: 3, fb: 1, cat: 'x', q, m: 'lunch' })); memo.clear()`);
  run(c, 'S.food = {}'); eat(1, ['chapati', 3], ['dal', 1]); eat(2, ['chapati', 2], ['dal', 1]); eat(4, ['chapati', 2], ['bhaji', 1]);
  assert.strictEqual(run(c, "usualMeal('lunch')"), null, 'three days is a guess');
  eat(6, ['chapati', 2]);
  assert.deepStrictEqual(run(c, "usualMeal('lunch').items.map(e => [e.id, e.q])"), [['chapati', 3], ['dal', 1]]);
  assert.strictEqual(run(c, "usualMeal('lunch').k"), 400);
  assert.match(run(c, "mealChips('lunch', shift(todayKey(), -1)).join('')"), /copyusual/);
  assert.ok(!/Yesterday/.test(run(c, "mealChips('lunch', shift(todayKey(), -1)).join('')")), 'the same meal is not offered twice');
  eat(20, ['fish', 1]); assert.ok(!run(c, "usualMeal('lunch').items.some(e => e.id === 'fish')"));
});
test('after a short night the Next card plans a filling snack, inside the same calories', () => {
  const at = (h, sl) => { const c = wholePage(`2026-11-20T${h}:00:00`); return [run(c, `S.sleep[todayKey()] = ${sl}; S.food[todayKey()] = ['breakfast', 'lunch', 'dinner'].map(m => ({ id: 'whey', n: 'Whey', u: '1', k: 120, p: 30, fb: 0, cat: 'x', q: 1, m })); S.weights[todayKey()] = 90; memo.clear(); nextAction()`), run(c, 'targets().kcal')]; };
  const [N, kcal] = at(16, 5.2);
  assert.strictEqual(N.id, 'snack'); assert.match(N.s, /^Same calories, more protein\. .+ gives \d+ g\.$/);
  assert.strictEqual(at(16, 7)[0].id, 'meal'); assert.notStrictEqual(at(21, 5.2)[0].id, 'snack');
  assert.strictEqual(at(16, 7)[1], kcal, 'the target does not move');
});
test('every swipe on a list has its own handler, so one screen cannot take another one’s', () => {
  const src = require('./stamp.js').assets().filter(f => f.endsWith('.js')).map(f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')).join('\n');
  const made = [...src.matchAll(/^SWIPE\.(\w+) =/gm)].map(m => m[1]), used = new Set([...src.matchAll(/data-swipe="(\w+)"/g)].map(m => m[1]));
  assert.strictEqual(new Set(made).size, made.length, `twice: ${made.filter((x, i) => made.indexOf(x) !== i)}`);
  for (const u of used) assert.ok(made.includes(u), `${u} does nothing`);
});
test('protein comes in steps: the first you do not reach, up one on a Monday once met, never back, whole when off', c => {
  burn(c);
  const eat = p => run(c, `for (let n = 0; n <= 20; n++) S.food[shift(todayKey(), -n)] = ['lunch', 'dinner'].map(m => ({ id: 'x', m, q: 1, n: 'X', u: '1', k: 900, p: ${p / 2}, c: 0, ft: 0, fb: 0 })); memo.clear()`);
  const go = () => run(c, 'S.meta.pr && (S.meta.pr.at = shift(weekStart(), -7)); settleProtein(); memo.clear(); S.meta.pr.r');
  const full = run(c, 'S.meta.pr = null, memo.clear(), targets().full');
  assert.strictEqual(run(c, 'targets().protein'), full, 'the whole target until there are days to read');
  eat(full * 0.35);
  assert.strictEqual(go(), 0);
  assert.strictEqual(run(c, 'targets().protein'), Math.round(full * 0.5 / 5) * 5);
  assert.ok(run(c, 'targets().perMeal < liveTargets().perMeal'), 'each meal asks for its share of the step');
  assert.match(run(c, 'factOf("protein").word'), /^Step 1 of 3 to/);
  assert.strictEqual(run(c, 'settleProtein()'), false, 'once a week');
  assert.strictEqual(go(), 0, 'not met: it holds');
  eat(full * 0.5);
  assert.strictEqual(go(), 1);
  assert.match(run(c, 'factOf("protein").word'), /^Up from \d+ g: you reached it/);
  eat(full * 0.2); assert.strictEqual(go(), 1, 'never taken back');
  eat(full * 0.7); assert.strictEqual(go(), 2);
  assert.strictEqual(run(c, 'targets().protein'), full);
  // Someone already eating enough starts on the whole target; off is the whole target.
  run(c, 'S.meta.pr = null'); eat(full); run(c, 'settleProtein(); memo.clear()');
  assert.deepStrictEqual(run(c, '[S.meta.pr.r, targets().step]'), [2, null]);
  run(c, "S.meta.pr = { r: 0, at: todayKey(), from: 0 }; S.settings.proteinUp = 'off'; memo.clear()");
  assert.strictEqual(run(c, 'targets().protein'), full);
  run(c, 'S.meta.tnote = { from: 1750, to: 1900, at: todayKey(), why: "burn", capped: true, seen: false }; S = sanitize(JSON.parse(JSON.stringify(S)))');
  assert.deepStrictEqual(run(c, '[S.meta.pr.r, S.meta.tnote.to, S.meta.tnote.capped, S.settings.proteinUp]'), [0, 1900, true, 'off'], 'both survive a round trip');
});
test('the protein closer offers three Indian foods sized to the gap, prefers what you log, and skips a skipped meal', c => {
  trust(c);
  // The parts of the app that live in the screens: the meal that is due and the foods you logged lately.
  run(c, "var NEXT = 'snack'; function nextMeal() { return NEXT; } var mealName = m => m; function recentFoods() { return []; }");
  const mealOf = m => run(c, `NEXT = '${m}'; memo.clear(); proteinClose(todayKey(), 15).m`);
  const P = run(c, "memo.clear(), NEXT = 'snack', proteinClose(todayKey(), 15)");
  assert.ok(P.gap > 80, `a gap of ${P.gap} g (35 g eaten of ${P.target})`);
  assert.strictEqual(P.m, 'snack'); assert.strictEqual(P.left, 2, 'snack and dinner are still to come');
  assert.strictEqual(P.picks.length, 3);
  assert.strictEqual(new Set(P.picks.map(x => x.kind)).size, 3, 'three different kinds of food');
  assert.strictEqual(P.share, Math.round(Math.min(P.gap, Math.max(15, Math.min(40, P.gap / 2)))));
  for (const x of P.picks) {
    assert.ok(x.p >= 8 && x.p <= P.share * 1.6, `${x.n} ${x.p} g against a share of ${P.share}`);
    assert.ok(run(c, `!!food(${JSON.stringify(x.id)})`), x.id);
  }
  // The ones you log often come first, and a food that is mostly protein is offered even if the app did not list it.
  run(c, "S.freq = { snack: { egg: 40 } }; memo.clear()");
  assert.ok(run(c, "proteinClose(todayKey(), 15).picks.some(x => x.id === 'egg')"), 'eggs, logged often');
  // Dinner is skipped: nothing is offered for it, and the gap is not shared with it.
  run(c, "S.skip[todayKey()] = ['dinner']; memo.clear()");
  const sk = run(c, "NEXT = 'snack', proteinClose(todayKey(), 15)");
  assert.strictEqual(sk.left, 1);
  assert.ok(sk.share >= P.share);
  assert.strictEqual(mealOf('dinner'), null, 'a skipped dinner is never the meal to add to');
  assert.strictEqual(run(c, "mealDue(todayKey(), 'dinner')"), false);
  assert.strictEqual(run(c, "mealDue(todayKey(), 'snack')"), true);
  // Logging one of the three shrinks the gap by about that much, and the figures come from the one fact.
  const F0 = run(c, "NEXT = 'snack', memo.clear(), factOf('proteinGap')");
  assert.strictEqual(typeof run(c, "factText('proteinGap')"), 'string');
  assert.strictEqual(F0.value, F0.gap);
  const pick = F0.picks[0];
  run(c, `S.food[todayKey()].push({ id: ${JSON.stringify(pick.id)}, n: 'x', u: '1', k: ${pick.k}, p: ${pick.p}, fb: 0, q: 1, m: 'snack' }); memo.clear()`);
  assert.strictEqual(run(c, "factOf('proteinGap').gap"), F0.gap - pick.p);
  // Done: nothing to close.
  run(c, "S.food[todayKey()].push({ id: 'big', n: 'x', u: '1', k: 100, p: 500, fb: 0, q: 1, m: 'dinner' }); memo.clear()");
  assert.strictEqual(run(c, "proteinClose(todayKey(), 15).picks.length"), 0);
  assert.match(run(c, "factOf('proteinGap').word"), /on track/);
});
test('the morning check fact: days since the last, and what a lapse costs, from the strap that is paired', c => {
  trust(c);
  const F = run(c, 'factOf("morningCheck")');
  assert.strictEqual(F.owned, true); assert.strictEqual(F.value, 26); assert.strictEqual(F.lapsed, true); assert.strictEqual(F.confidence, 'low');
  assert.match(F.word, /26 days since the last strap check: recovery runs on the watch's overnight HRV alone/);
  run(c, "S.hrv[shift(todayKey(), -3)] = { rmssd: 48, hr: 58, q: 95 }; memo.clear()");
  const G = run(c, 'factOf("morningCheck")');
  assert.strictEqual(G.value, 3); assert.strictEqual(G.lapsed, false); assert.strictEqual(G.confidence, 'good'); assert.match(G.word, /3 days since the last/);
  assert.doesNotMatch(G.word, /watch/);
  run(c, "S.hrv[todayKey()] = { rmssd: 48, hr: 58, q: 95 }; memo.clear()");
  assert.strictEqual(run(c, 'factOf("morningCheck").done'), true);
  // No strap, no check ever: nothing to ask.
  run(c, "S.hrv = {}; S.meta.h9 = null; memo.clear()");
  assert.strictEqual(run(c, 'factOf("morningCheck").owned'), false); assert.strictEqual(run(c, 'factOf("morningCheck").confidence'), 'none');
});

// ---------- Batch 5: experiments, confidence in words, the weekly review ----------
// A deterministic wobble, so the synthetic days are the same on every run.
function wobble(seed = 7) { let x = seed; return () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648 - 0.5; }; }
// Morning HRV (the strap's check) for `n` days ending `end` days ago, around `mu` ms.
function hrvDays(c, from, to, mu, seed) {
  const r = wobble(seed);
  for (let i = from; i >= to; i--) run(c, `S.hrv[shift(todayKey(), -${i})] = { rmssd: ${(mu + r() * 8).toFixed(1)}, hr: 58, q: 95 }`);
}
test('an experiment reads the outcome against your own baseline: likely, no clear change, or too little data', c => {
  // 28 baseline mornings around 40 ms, then a 14-day test that ended four days ago with mornings around 49.
  hrvDays(c, 50, 19, 40, 3); hrvDays(c, 18, 0, 49, 5);
  run(c, "S.exps[shift(todayKey(), -18)] = { c: 'bed', o: 'hrv', n: 14 }; memo.clear()");
  const R = run(c, 'expRead(expList()[0])');
  assert.strictEqual(R.done, true); assert.strictEqual(R.verdict, 'likely'); assert.strictEqual(R.good, true);
  assert.strictEqual(R.nA, 14, 'each day of the test is read on the morning after');
  assert.ok(R.nB >= 25, `baseline of ${R.nB}`);
  assert.ok(R.lo > 0 && R.d > 5 && R.d < 13, `+${R.d} ms (${R.lo} to ${R.hi})`);
  assert.ok(['moderate', 'large'].includes(R.size));
  assert.match(run(c, 'expWords(expRead(expList()[0]))'), /^Likely change, (moderate|large) for the better: \d+ ms higher \(\d+ to \d+\), 14 days against \d+ before\.$/);
  // The same test where nothing changed: the interval includes zero, and it says so.
  run(c, "S.hrv = {}"); hrvDays(c, 50, 0, 40, 11); run(c, 'memo.clear()');
  const N = run(c, 'expRead(expList()[0])');
  assert.strictEqual(N.verdict, 'none'); assert.ok(N.lo < 0 && N.hi > 0);
  assert.match(run(c, 'expWords(expRead(expList()[0]))'), /^No clear change: /);
  // Too little: no baseline but the first morning (which still shows the day before the change).
  run(c, "S.hrv = {}"); hrvDays(c, 18, 0, 49, 5); run(c, 'memo.clear()');
  assert.strictEqual(run(c, 'expRead(expList()[0]).verdict'), 'few');
  assert.match(run(c, 'expWords(expRead(expList()[0]))'), /^Too little data: 1 baseline day of 7\.$/);
});
test('while a test runs, a change that clears zero is only leaning: no verdict before the last day', c => {
  hrvDays(c, 40, 10, 40, 3); hrvDays(c, 9, 0, 52, 5);
  run(c, "S.exps[shift(todayKey(), -10)] = { c: 'bed', o: 'hrv', n: 21 }; memo.clear()");
  const R = run(c, 'expRead(expActive())');
  assert.strictEqual(R.done, false); assert.strictEqual(R.day, 11); assert.strictEqual(R.of, 21);
  assert.strictEqual(R.verdict, 'lean');
  assert.match(run(c, 'expWords(expRead(expActive()))'), /^Leaning better: .* Wait for day 21\.$/);
  // Too early: two mornings in, there is nothing to say yet, and the words say how many there are.
  run(c, "delete S.exps[shift(todayKey(), -10)]; S.exps[shift(todayKey(), -2)] = { c: 'bed', o: 'hrv', n: 14 }; memo.clear()");
  assert.strictEqual(run(c, 'expRead(expActive()).verdict'), 'few');
  assert.match(run(c, 'expWords(expRead(expActive()))'), /^Too little data: 2 of 7 days so far\.$/);
});
test('the weight outcome compares the trend, in kg a week, not single weigh-ins', c => {
  const r = wobble(9);
  for (let i = 45; i >= 15; i--) run(c, `S.weights[shift(todayKey(), -${i})] = ${(90 + r() * 0.8).toFixed(2)}`);
  for (let i = 14; i >= 1; i--) run(c, `S.weights[shift(todayKey(), -${i})] = ${(90 - (14 - i) * 0.1 + r() * 0.8).toFixed(2)}`);
  run(c, "S.exps[shift(todayKey(), -14)] = { c: 'pbreak', o: 'weight', n: 14 }; memo.clear()");
  const R = run(c, 'expRead(expList()[0])');
  assert.strictEqual(R.verdict, 'likely'); assert.strictEqual(R.good, true);
  assert.ok(R.d < -0.4 && R.d > -1.1, `${R.d} kg a week`);
  assert.match(run(c, 'expEffect(expRead(expList()[0]))'), /kg a week faster down/);
});
test('an experiment counts the days the change was kept, and a change kept on too few days is said to say little', c => {
  hrvDays(c, 50, 0, 40, 3);
  run(c, "S.exps[shift(todayKey(), -14)] = { c: 'caf', o: 'hrv', n: 14 }");
  // Tags answered on 10 of the 14 days: late caffeine on 6 of them.
  for (let i = 14; i >= 5; i--) run(c, `S.tags[shift(todayKey(), -${i})] = ${i % 5 < 3 ? "['caf']" : "['none']"}`);
  run(c, 'memo.clear()');
  const R = run(c, 'expRead(expList()[0])');
  assert.strictEqual(R.told, 10); assert.strictEqual(R.yes + R.no, 10);
  assert.strictEqual(R.no, 6); assert.strictEqual(R.lowKept, true);
  assert.strictEqual(R.kept.filter(v => v === null).length, 4, 'unanswered days are unknown, never kept');
  assert.strictEqual(run(c, "factOf('experiment').confidence"), 'low', 'a change kept on too few days cannot be sure');
});
test('starting and ending a test: one at a time, never without a baseline, and ended on day one it goes', c => {
  assert.strictEqual(run(c, "expStart('bed', 'hrv', 14)"), false, 'no baseline: no start');
  hrvDays(c, 30, 1, 40, 3); run(c, 'memo.clear()');
  assert.strictEqual(run(c, "expStart('bed', 'hrv', 15)"), false, 'only 14, 21 or 28 days');
  assert.strictEqual(run(c, "expStart('bed', 'hrv', 14)"), true);
  assert.strictEqual(run(c, "expStart('dinner', 'hrv', 14)"), false, 'one at a time');
  assert.strictEqual(run(c, 'expActive().start'), run(c, 'todayKey()'));
  assert.strictEqual(run(c, 'expEnd(todayKey())'), 'gone');
  assert.strictEqual(run(c, 'expList().length'), 0);
  // Ended part way: kept, with its last day yesterday.
  run(c, "S.exps[shift(todayKey(), -5)] = { c: 'dinner', o: 'rhr', n: 21 }");
  assert.strictEqual(run(c, 'expEnd(shift(todayKey(), -5))'), true);
  assert.strictEqual(run(c, 'S.exps[shift(todayKey(), -5)].end'), run(c, 'shift(todayKey(), -1)'));
  assert.strictEqual(run(c, 'expActive()'), null); assert.strictEqual(run(c, 'expPast().length'), 1);
  // The step target is fixed at the start.
  run(c, "for (const k of range(30)) S.steps[k] = 9000; memo.clear()");
  assert.strictEqual(run(c, "expStart('steps', 'steps', 21)"), true);
  assert.strictEqual(run(c, 'S.exps[todayKey()].x'), run(c, "factOf('stepTarget').value"));
});
test('experiments and weekly reviews are stored, cleaned and merged like any other dated record', c => {
  c.raw = { exps: { '2026-11-01': { c: 'bed', o: 'hrv', n: 14, x: -30, end: '2026-11-08' }, '2026-11-20': { c: 'nope', o: 'hrv', n: 14 }, '2026-11-21': { c: 'bed', o: 'hrv', n: 400 }, bad: { c: 'bed', o: 'hrv', n: 14 } },
    reviews: { '2026-11-29': { at: 1764400000000, m: ['Weight −0.4 kg', '<b>x</b>'], l: { food: 5, wt: 9, sl: 7 }, keep: { t: 'Steps', ev: 'steps' }, change: { t: 'Protein to 135 g', ev: 'protein' } }, '2026-11-22': { m: [] } } };
  run(c, 'S = sanitize(raw)');
  assert.deepStrictEqual(run(c, 'S.exps'), { '2026-11-01': { c: 'bed', o: 'hrv', n: 14, x: -30, end: '2026-11-08' } });
  const V = run(c, "S.reviews['2026-11-29']");
  assert.deepStrictEqual(V.l, { food: 5, sl: 7 }, 'a count over 7 days is dropped');
  assert.deepStrictEqual(V.keep, { t: 'Steps', ev: 'steps' });
  assert.strictEqual(run(c, "S.reviews['2026-11-22']"), undefined, 'no time saved: not a review');
  assert.strictEqual(run(c, 'JSON.stringify(sanitize(JSON.parse(JSON.stringify(S))))'), run(c, 'JSON.stringify(S)'));
  assert.ok(run(c, "DEV_DATED.includes('exps') && DEV_DATED.includes('reviews')"), 'the other device gets them');
});
test('every derived figure says what stands behind it and how sure it is, in words, from the fact itself', c => {
  c.raw = seedV3(); run(c, 'S = sanitize(raw); memo.clear()');
  for (const k of ['burn', 'burnUsed', 'kcal', 'weight', 'stepTarget', 'recovery', 'verdict', 'hrvRange', 'experiment']) {
    const t = run(c, `sureText('${k}')`), F = run(c, `factOf('${k}')`);
    assert.ok(typeof t === 'string' && t.length < 48, `${k}: "${t}"`);
    if (F.confidence !== 'none' && F.value != null && F.confidence !== 'formula' && k !== 'verdict') assert.ok(t.startsWith(String(F.n)), `${k}: "${t}" from n ${F.n}`);
    assert.match(run(c, `sureOf('${k}')`), new RegExp(`^<span class="fsure" data-sure="${k}">`));
  }
  assert.match(run(c, "sureText('weight')"), /^\d+ weigh-ins · (sure|a rough guide)$/);
  assert.match(run(c, "sureText('verdict')"), /^\d of 4 signals · |^No data yet$/);
  // The burn while it is still learning: the formula, said so.
  run(c, 'const em1 = energyModel; energyModel = (...a) => Object.assign({}, em1(...a), { conf: "calibrating" }); memo.clear()');
  assert.match(run(c, "sureText('burn')"), /^Textbook formula · \d+ complete days? so far$/);
  // No test running: nothing to be sure of.
  assert.strictEqual(run(c, "sureText('experiment')"), 'No data yet');
});
test('the weekly review: what moved, the days logged of seven, one thing to keep and one to change, saved as seen', c => {
  c.raw = seedV3(); run(c, 'S = sanitize(raw); var SCRUB = {}, PRESS = {}, SWIPE = {};');
  for (const f of ['ui.js', 'view-watch.js', 'view-review.js', 'week.js', 'view-tests.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), c, { filename: f });
  run(c, 'memo.clear()');
  const end = run(c, 'weekEnd()'), W = run(c, 'weekRitual(weekEnd())');
  assert.deepStrictEqual(W.logged.map(x => x.id).slice(0, 4), ['food', 'wt', 'sl', 'st']);
  const days = run(c, 'range(7, weekEnd())');
  assert.strictEqual(W.logged[1].n, days.filter(k => c.S.weights[k] != null).length, 'weigh-ins counted from the days themselves');
  for (const x of W.logged) { assert.strictEqual(x.days.length, 7); assert.strictEqual(x.days.filter(Boolean).length, x.n); }
  assert.ok(W.change && W.change.t === run(c, 'weekFocus(weekRows(weekEnd())).t'), 'change is the week focus');
  assert.ok(!W.keep || W.keep.t !== W.change.t, 'never keep what is to change');
  assert.ok(W.moved.length <= 3);
  // Saved: as it was seen, and the card on Today goes.
  run(c, 'weekSave(weekEnd())');
  const V = run(c, 'S.reviews[weekEnd()]');
  assert.strictEqual(run(c, 'S.meta.wk'), end);
  assert.deepStrictEqual(V.change, W.change); assert.strictEqual(V.l.food, W.logged[0].n);
  assert.strictEqual(run(c, 'weekDue()'), '');
  // A later change to the data does not rewrite what was decided.
  run(c, 'for (const k of range(7, weekEnd())) delete S.food[k]; memo.clear()');
  assert.match(run(c, 'reviewSaved(weekEnd())'), new RegExp(W.change.t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(run(c, 'vRitual({ end: weekEnd() })'), /Save again/);
  // A week with nothing saved offers the review.
  assert.match(run(c, 'reviewSaved(shift(weekEnd(), -7))'), /data-act="ritual"/);
});

// ---------- the day's timeline (timeline.js) ----------
// A day built by hand: woke 06:30, a timed breakfast, lunch and dinner, a strap session, hourly steps and the 5-minute curve.
function tlSeed(c, k) {
  run(c, `S = sanitize({}); memo.clear(); var TK = ${JSON.stringify(k)};
    var at = (d, h, m) => tlAt(d, h * 60 + m);
    S.sleepx[TK] = { d: 80, l: 250, r: 90, w: 20, on: -60, off: 390 };
    S.sleepx[shift(TK, 1)] = { d: 80, l: 250, r: 90, w: 20, on: -45 };
    S.food[TK] = [{ id: 'poha', n: 'Pohe', u: '1 plate', k: 270, p: 6, fb: 3, cat: 'x', q: 1, m: 'breakfast', t: at(TK, 7, 40) },
      { id: 'whey', n: 'Whey', u: '1 scoop', k: 120, p: 24, fb: 0, cat: 'x', q: 1, m: 'breakfast', t: at(TK, 7, 55) },
      { id: 'dal', n: 'Dal', u: '1 katori', k: 150, p: 16, fb: 3, cat: 'x', q: 1, m: 'lunch', t: at(TK, 13, 10) },
      { id: 'paneer', n: 'Paneer', u: '100 g', k: 290, p: 18, fb: 0, cat: 'x', q: 1, m: 'dinner', t: at(TK, 20, 30) },
      { id: 'chai', n: 'Chai', u: '1 cup', k: 90, p: 2, fb: 0, cat: 'x', q: 1, m: 'snack' }];
    S.hrd[TK] = Array.from({ length: 288 }, (_, i) => i < 78 ? 55 : 70 + (i % 7));
    S.sth[TK] = Array.from({ length: 24 }, (_, i) => i < 7 ? 0 : i === 18 ? 2400 : 300);
    S.cardio[TK] = [{ t: at(TK, 18, 0), dur: 1800, avg: 128, max: 151, z: [0, 1200, 600, 0], tr: Array.from({ length: 360 }, (_, i) => 100 + (i === 200 ? 51 : i % 20)) }];
    S.tags[TK] = ['caf'];`);
}
test('timeline: an empty day is nothing at all, not an empty chart', c => {
  assert.strictEqual(run(c, `tlDay(todayKey())`), null);
  // Only a day tag, with no time: still nothing to put on an axis.
  run(c, `S.tags[todayKey()] = ['alc']`);
  assert.strictEqual(run(c, `tlDay(todayKey())`), null);
});
test('timeline: events in time order, meals grouped, untimed food marked approximate, tags kept off the axis', c => {
  const k = run(c, 'shift(todayKey(), -3)'); tlSeed(c, k);
  const D = run(c, `tlDay(TK)`);
  const ts = D.ev.map(e => e.t);
  assert.deepStrictEqual(ts, ts.slice().sort((a, b) => a - b), 'sorted');
  assert.deepStrictEqual(D.ev.map(e => e.kind).filter(x => x !== 'meal'), ['night', 'wake', 'cardio', 'bed']);
  const meals = D.ev.filter(e => e.kind === 'meal');
  assert.strictEqual(meals.length, 4, 'breakfast (two foods in 15 min) is one meal, plus lunch, the chai and dinner');
  assert.deepStrictEqual(meals.map(m => [m.kcal, m.p]), [[390, 30], [150, 16], [90, 2], [290, 18]]);
  assert.ok(meals[2].approx && !meals[0].approx, 'the untimed chai is approximate, at the usual snack time');
  assert.deepStrictEqual(D.untimed, [{ kind: 'tag', tag: 'caf' }]);
  assert.ok(D.a < D.wake && D.wake - D.a === 30 * 60000, 'the axis starts half an hour before waking');
  assert.ok(D.steps.length > 10 && D.steps.every(s => s.v > 0), 'hours with no steps are not bars');
});
test('timeline: a day that runs past midnight keeps its night, its late session and the curve after twelve', c => {
  const k = run(c, 'shift(todayKey(), -3)'); tlSeed(c, k);
  run(c, `S.sleepx[shift(TK, 1)].on = 75; S.hrd[shift(TK, 1)] = Array.from({ length: 288 }, () => 61);
    S.lifts[TK] = { prog: 'hfb', day: 'A', ex: { legpress: [[100, 9]] }, t0: at(TK, 23, 20), t1: at(shift(TK, 1), 0, 25) }; S.lifts[TK] = sanitize({ lifts: S.lifts }).lifts[TK] || S.lifts[TK]; memo.clear()`);
  const D = run(c, `tlDay(TK)`);
  assert.ok(D.bed > D.t1, 'going to sleep at 01:15 is after this day ends');
  assert.ok(D.b >= D.bed + 30 * 60000, 'the axis reaches past it');
  const lift = D.ev.find(e => e.kind === 'lift');
  assert.ok(lift && lift.end > D.t1 && lift.t < D.t1, 'the session spans midnight as one block');
  assert.ok(D.raw.t.some(t => t > D.t1 && t < D.bed), 'heart rate after midnight comes from the next day\'s curve');
  assert.ok(D.raw.t.every((t, i, a) => !i || t > a[i - 1]), 'one line in time order');
});
test('timeline: a 23-hour and a 25-hour day are drawn to their real length', c => {
  const was = process.env.TZ;
  process.env.TZ = 'Europe/London';
  try {
    for (const [k, hours, skipped] of [['2026-03-29', 23, 12], ['2026-10-25', 25, 0]]) {
      run(c, `S = sanitize({}); memo.clear(); S.hrd['${k}'] = Array.from({ length: 288 }, (_, i) => 60 + i % 30); S.sth['${k}'] = Array.from({ length: 24 }, () => 500);`);
      const B = run(c, `tlBounds('${k}')`);
      assert.strictEqual(B.hours, hours, k);
      const D = run(c, `tlDay('${k}')`);
      const all = run(c, `(() => { const t = [], v = []; tlHrd('${k}', -Infinity, Infinity, S, t, v); return t; })()`);
      assert.strictEqual(all.length, 288 - skipped, `${k}: the bins the clock skipped have no moment`);
      assert.ok(all.every((t, i, a) => !i || t > a[i - 1]), `${k}: no moment twice`);
      assert.ok(D.raw.t.every((t, i, a) => !i || t > a[i - 1]), `${k}: the drawn line in time order`);
      const hrs = run(c, `[...Array(24).keys()].filter(h => tlAt('${k}', h * 60) != null).length`);
      assert.strictEqual(hrs, hours === 23 ? 23 : 24, `${k}: hourly steps by the clock`);
      assert.ok(D.steps.every(s => s.t + 36e5 > D.a && s.t < D.b));
      if (hours === 25) assert.ok(all.some((t, i, a) => i && t - a[i - 1] > 50 * 60000), 'the hour that happens twice shows once, then a gap');
      assert.strictEqual(run(c, `tlAt('${k}', 90)`) === null, hours === 23, '01:30 does not exist the day the clocks go forward');
    }
  } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
});
test('timeline: a dense day is kept to a few hundred points with every peak and trough', c => {
  const k = run(c, 'shift(todayKey(), -3)'); tlSeed(c, k);
  run(c, `S.cardio[TK].push({ t: at(TK, 10, 0), dur: 7200, avg: 120, max: 187, z: [0, 0, 0, 0], tr: Array.from({ length: 1440 }, (_, i) => i === 777 ? 187 : i === 900 ? 41 : 110 + (i * 37) % 23) });
    S.lab[TK] = [{ kind: 'live', t: at(TK, 15, 0), dur: 3600, rmssd: 40, hr: 70, ser: Array.from({ length: 720 }, (_, i) => [i * 5, 65 + i % 9]) }];`);
  const D = run(c, `tlDay(TK)`);
  assert.ok(D.raw.t.length > 2400, `raw ${D.raw.t.length}`);
  assert.ok(D.hr.t.length <= 2 * 360, `kept ${D.hr.t.length}`);
  assert.strictEqual(Math.max(...D.hr.v), Math.max(...D.raw.v), 'the highest beat survives');
  assert.strictEqual(Math.min(...D.hr.v), Math.min(...D.raw.v), 'and the lowest');
  assert.strictEqual(Math.max(...D.hr.v), 187);
  assert.ok(D.hr.t.every((t, i, a) => !i || t >= a[i - 1]), 'still in time order');
  // The 5-minute curve gives way to the strap inside its session, never both at once.
  const s = run(c, 'at(TK, 10, 0)'), e = s + 7195000;
  assert.ok(!D.raw.t.some((t, i) => t > s && t < e && (t - s) % 5000 !== 0), 'no watch points inside the strap session');
  // tlDown on its own: a single spike in 100,000 points.
  const r = run(c, `(() => { const t = [], v = []; for (let i = 0; i < 100000; i++) { t.push(i * 1000); v.push(i === 54321 ? 222 : i === 7 ? 1 : 60 + (i % 13)); } const o = tlDown(t, v, 300); return { n: o.t.length, max: Math.max(...o.v), min: Math.min(...o.v), at: o.t[o.v.indexOf(222)] }; })()`);
  assert.ok(r.n <= 600 && r.max === 222 && r.min === 1 && r.at === 54321000, JSON.stringify(r));
});
test('timeline: the readout says what was so at a moment, and the cursor is drawn to events', c => {
  const k = run(c, 'shift(todayKey(), -3)'); tlSeed(c, k);
  const R = run(c, `tlRead(tlDay(TK), at(TK, 18, 10))`);
  assert.strictEqual(R.steps.v, 2400);
  assert.ok(R.hr && R.hr.v >= 100, 'the strap trace inside the session');
  assert.deepStrictEqual(R.on.map(e => e.kind), ['cardio']);
  assert.strictEqual(R.kcal, 390 + 150 + 90, 'what was eaten so far, the approximate chai at its usual time included');
  const before = run(c, `tlRead(tlDay(TK), at(TK, 6, 0))`);
  assert.strictEqual(before.kcal, 0); assert.strictEqual(before.steps, null);
  assert.strictEqual(run(c, `tlSnap(tlDay(TK), at(TK, 13, 0), 20 * 60000).e.kind`), 'meal');
  assert.strictEqual(run(c, `tlSnap(tlDay(TK), at(TK, 11, 0), 20 * 60000)`), null, 'nothing near: no detent');
});
test('timeline: the one sentence needs a real gap, and says how sure only against a week of your own days', c => {
  const k = run(c, 'shift(todayKey(), -3)'); tlSeed(c, k);
  const I = run(c, `tlDay(TK).insight`);
  assert.strictEqual(I.kind, 'protein');
  assert.match(I.text, /^Longest stretch without protein: 7 h 20, from 13:10\.$/);
  assert.strictEqual(I.usual, null, 'no usual from a single day');
  // Two weeks of days with the same meals: now it is said against them, with how sure.
  run(c, `for (let i = 1; i <= 14; i++) { const d = shift(TK, -i), o = tlAt(d, 0) - tlAt(TK, 0); S.food[d] = S.food[TK].map(f => f.t ? Object.assign({}, f, { t: f.t + o }) : f); S.sleepx[d] = S.sleepx[TK]; } memo.clear()`);
  assert.match(run(c, `tlDay(TK).insight.usual`), /^Usually 7 h 20 · 14 days · fairly sure$/);
  // A day with a protein meal every few hours: nothing worth saying about protein (the still hours come next).
  run(c, `for (const [h, m] of [[10, 30], [17, 0]]) S.food[TK].push({ id: 'dahi', n: 'Dahi', u: '1 katori', k: 100, p: 12, fb: 0, cat: 'x', q: 1, m: 'snack', t: at(TK, h, m) }); S.sth[TK] = S.sth[TK].map(() => 900); memo.clear()`);
  assert.strictEqual(run(c, `tlDay(TK).insight`), null);
  // Three still afternoon hours.
  run(c, `S.sth[TK][14] = S.sth[TK][15] = S.sth[TK][16] = 120; memo.clear()`);
  assert.match(run(c, `tlDay(TK).insight.text`), /^3 hours under 250 steps, from 14:00\.$/);
});
test('timeline: hourly steps are stored, cleaned and deletable like the curve', c => {
  const k = run(c, 'todayKey()');
  const S2 = run(c, `sanitize({ sth: { '${k}': Array.from({ length: 24 }, (_, i) => i === 3 ? -5 : i === 4 ? 99999 : i * 10), 'x': [1], '2026-01-01': [1, 2] } })`);
  assert.deepStrictEqual(Object.keys(S2.sth), [k]);
  assert.strictEqual(S2.sth[k][3], 0); assert.strictEqual(S2.sth[k][4], 0); assert.strictEqual(S2.sth[k][23], 230);
  assert.ok('sth' in S2.gone, 'a deleted day is remembered so a sync cannot bring it back');
});
test('what is not logged is named: a stream short of what its figures need, with what that costs', c => {
  run(c, `S = sanitize({}); const T0 = todayKey();
    for (const k of range(40)) { S.food[k] = ['breakfast', 'lunch', 'dinner'].map(m => ({ id: 'x', n: 'x', u: '1', k: 600, p: 30, fb: 5, q: 1, m })); S.weights[k] = 90 + (dayNum(k) % 3) / 10; S.sleep[k] = 7; }
    S.waist[T0] = 100; memo.clear();`);
  assert.deepStrictEqual(run(c, 'missingData()'), [], 'everything logged: nothing to say');
  assert.strictEqual(run(c, 'watchOff()'), null);
  assert.strictEqual(typeof run(c, 'energyModel().rate'), 'number');
  // Ten nights off, the food log quiet for a week, and one weigh-in in a fortnight.
  run(c, `for (const k of range(10, shift(T0, -3))) delete S.sleep[k]; for (const k of range(7, shift(T0, -1))) delete S.food[k];
    for (const k of range(14)) delete S.weights[k]; S.weights[T0] = 90; S.waist = { [shift(T0, -20)]: 100 }; memo.clear();`);
  assert.deepStrictEqual(run(c, 'missingData().map(x => x.t.split(":")[0])'), ['Food', 'Weight', 'Waist', 'Sleep']);
  assert.deepStrictEqual(run(c, '[watchOff().n, watchOff().to === shift(T0, -3)]'), [10, true]);
  assert.match(run(c, 'recoveryNote(recoveryScore())'), /^No nights from the watch .* rests on 3 nights\.$/);
  assert.strictEqual(run(c, 'energyModel().rate'), undefined, 'one weigh-in in 14 days gives no rate');
  assert.match(run(c, 'sureText("weight")'), /^1 weigh-in in 14 days · a rough guide$/);
  // A fresh install lists what to start with, and never claims the watch was off.
  run(c, 'S = sanitize({}); memo.clear()');
  assert.deepStrictEqual(run(c, 'missingData().map(x => x.t)'), ['Food: 0 of the last 7 days complete', 'Weight: none yet', 'Waist: none yet']);
  assert.strictEqual(run(c, 'watchOff()'), null);
});
test('recovery is called sure on 3 signals, but not while the watch has nights missing', c => {
  run(c, `S = sanitize({}); const T2 = todayKey(); for (const k of range(40)) { S.sleep[k] = 7 + (dayNum(k) % 3) / 5; S.rhr[k] = 60 + dayNum(k) % 3; S.wx[k] = { hv: 58 + dayNum(k) % 7, rr: 14 + (dayNum(k) % 3) / 5 }; } memo.clear();`);
  assert.ok(run(c, 'factOf("recovery").n') >= 3); assert.strictEqual(run(c, 'factOf("recovery").confidence'), 'good');
  run(c, `for (const k of range(5, shift(T2, -3))) { delete S.sleep[k]; delete S.rhr[k]; delete S.wx[k]; } memo.clear();`);
  assert.ok(run(c, 'factOf("recovery").n') >= 3 && !!run(c, 'watchOff()'), 'as many signals, after a gap');
  assert.strictEqual(run(c, 'factOf("recovery").confidence'), 'some');
});
test('a signal that is off names what it lines up with in the last two days, and says when nothing does', c => {
  run(c, `S = sanitize({}); const T3 = todayKey(); for (const k of range(40)) { S.sleep[k] = 7.5; S.sleepx[k] = { on: 660, d: 90, r: 90, l: 270, a: 5 }; S.steps[k] = 6000; S.rhr[k] = gapDays(k, T3) < 7 ? 66 : 60; } memo.clear();`);
  assert.ok(run(c, 'readiness().why.length') > 0); assert.strictEqual(run(c, 'linesUp()'), 'Nothing you logged in the last two days explains it.');
  run(c, 'S.sleepx[shift(T3, -1)].on = 540; memo.clear()'); assert.match(run(c, 'linesUp()'), /^Nothing/, 'an early night is not a late one');
  run(c, 'S.sleepx[shift(T3, -1)].on = 780; S.tags[T3] = ["ill"]; memo.clear()'); assert.strictEqual(run(c, 'linesUp()'), 'Lines up with feeling ill and a night begun 2 h late.');
  run(c, 'for (const k of range(7)) S.rhr[k] = 60; memo.clear()'); assert.strictEqual(run(c, 'linesUp()'), '', 'nothing is off: nothing to explain');
  run(c, 'S = sanitize({}); memo.clear()'); assert.strictEqual(run(c, 'linesUp()'), '', 'a fresh install explains nothing');
});
test('recovery after a gap: a low week with last night back at the usual is a nudge, not an easy day', c => {
  run(c, `S = sanitize({}); const T1 = todayKey(); for (const k of range(28, shift(T1, -11))) S.wx[k] = { hv: 58 + dayNum(k) % 7 };
    S.wx[shift(T1, -2)] = { hv: 44 }; S.wx[shift(T1, -1)] = { hv: 44 }; S.wx[T1] = { hv: 45 }; memo.clear();`);
  assert.deepStrictEqual(run(c, '[nightly("hv", todayKey(), true).state, readiness().why[0][0]]'), ['low', 2]);
  run(c, 'S.wx[T1] = { hv: 67 }; memo.clear()');
  assert.deepStrictEqual(run(c, '[nightly("hv", todayKey(), true).state, readiness().why[0][0], readiness().level]'), ['low', 1, 'care']);
  assert.match(run(c, 'readiness().why[0][1]'), /but last night was back to 67$/);
});

(async () => {
  for (const [name, fn] of later) {
    try { await fn(sandbox()); passed++; console.log('  ok  ', name); }
    catch (e) { failed++; console.log('  FAIL', name, '\n       ', e.message); }
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
