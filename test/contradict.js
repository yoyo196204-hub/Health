// Contradictions: node test/contradict.js (also run by test/run.js). For hundreds of generated days it collects every
// verdict and piece of advice the app would show that day (the recovery verdict and what it says to do, the training
// card, the early-illness card, the Next card, the strap's reading of the morning check, the food coach, the Insights
// brief, the week's one focus) and fails if any two disagree: "Train as planned" beside "Keep today easy", "protein to
// go" with protein already past its target, "Keep: protein" beside "Next week: protein to 135".
//
// The days come from scenarios built on test/seed.js: a fresh user on day one, six ordinary weeks, an ill week, a week
// of short nights, a travel week with nothing synced, a binge weekend, a lifter well over every target, and wild or
// missing values. Each is read at three times of day, as the person would open the app.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const { seedV3 } = require('./seed.js');
const { assets } = require('./stamp.js');
const root = path.join(__dirname, '..');
const SRC = assets().filter(f => f.endsWith('.js') && f !== 'app.js').map(f => [f, fs.readFileSync(path.join(root, f), 'utf8')]);
const SCRIPTS = SRC.map(([f, s]) => new vm.Script(s, { filename: f }));

// A page without a browser, whose clock reads `now`.
function page(now) {
  const store = new Map(), T = +now;
  class D extends Date { constructor(...a) { if (a.length) super(...a); else super(T); } static now() { return T; } }
  const noop = () => {}, el = { classList: { toggle: noop, add: noop, remove: noop }, style: { setProperty: noop } };
  const ctx = {
    console, Date: D, Math, JSON, Number, String, Object, Array, Set, Map, Blob, Intl, setTimeout, clearTimeout,
    localStorage: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    toast: noop, navigator: {}, addEventListener: noop, scrollY: 0, innerWidth: 412, innerHeight: 915, matchMedia: () => ({ matches: false, addEventListener: noop }), requestAnimationFrame: noop, location: { origin: 'https://x', pathname: '/', hash: '' },
    document: { querySelector: () => null, querySelectorAll: () => [], addEventListener: noop, documentElement: el, body: el },
  };
  ctx.self = ctx; ctx.window = ctx;
  vm.createContext(ctx);
  for (const s of SCRIPTS) s.runInContext(ctx);
  return ctx;
}

// ---------- the days ----------
const dk = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const back = (now, n) => { const d = new Date(now); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - n); return dk(d); };
const meals = { breakfast: [['poha', 'Pohe', '1 plate', 270, 6, 3, 1], ['whey', 'Whey protein', '1 scoop', 120, 24, 0, 1]],
  lunch: [['chapati', 'Chapati / poli', '1 medium', 100, 3, 3, 3], ['varan', 'Varan', '1 katori', 140, 7, 3, 1]],
  dinner: [['chapati', 'Chapati / poli', '1 medium', 100, 3, 3, 2], ['usal', 'Usal', '1 katori', 200, 11, 7, 1]] };
// A day that meets its targets: whey and paneer at each meal, fibre from fruit and salad.
const good = { breakfast: [['whey', 'Whey protein', '1 scoop', 120, 24, 0, 2], ['peru', 'Guava', '1 medium', 70, 2, 9, 1]],
  lunch: [['chapati', 'Chapati / poli', '1 medium', 100, 3, 3, 2], ['paneer', 'Paneer bhurji', '1 katori', 260, 18, 2, 1], ['dahi', 'Dahi', '1 katori', 100, 8, 0, 1], ['koshimbir', 'Koshimbir', '1 katori', 60, 2, 4, 1]],
  dinner: [['chapati', 'Chapati / poli', '1 medium', 100, 3, 3, 2], ['chicken', 'Chicken curry', '1 katori', 250, 26, 2, 1.5], ['usal', 'Usal', '1 katori', 200, 11, 7, 1]] };
const log = (S, k, upto, f = 1, M = meals) => {
  S.food[k] = [];
  for (const m of ['breakfast', 'lunch', 'dinner'].slice(0, upto))
    for (const [id, n, u, kc, p, fb, q] of M[m]) S.food[k].push({ id, n, u, k: kc, p, fb, cat: 'roti', q: q * f, m });
};
// What today holds at each time of day: the night and the morning check by 07:30, food as the day goes.
function today(S, now, o = {}) {
  const k = dk(now), h = now.getHours();
  if (o.night !== false) { S.sleep[k] = o.sleep ?? 7.2; S.rhr[k] = o.rhr ?? 60; S.sleepx[k] = { d: 70, l: 220, r: 90, w: 20, on: -30, hr: o.rhr ? o.rhr - 2 : 58 }; }
  if (o.check !== false && (S.meta.h9 = 1, Object.keys(S.hrv).length)) S.hrv[k] = { rmssd: o.hrv ?? 42, hr: o.hr ?? 58, q: 95 };
  if (o.food !== false) { const upto = h < 10 ? 0 : h < 15 ? 1 : h < 19 ? 2 : 3; if (upto) log(S, k, upto, o.f || 1, o.M); }
}
const SCEN = {
  // Day one: a profile and nothing else.
  fresh: (now, j) => {
    const S = { v: 3, profile: { sex: 'f', dob: '1990-03-02', h: 164, w0: 70, days: 3, equip: 'gym' }, weights: {}, meta: {} };
    if (j > 0) for (let n = j; n >= 1; n--) { S.weights = S.weights || {}; S.weights[back(now, n)] = 70 - (j - n) * 0.05; }
    return S;
  },
  normal: (now) => { const S = seedV3(now); today(S, now); return S; },
  // Ill from j days ago: resting heart rate up 8, HRV down a third, nights a little short.
  ill: (now, j) => {
    const S = seedV3(now);
    for (let n = Math.min(j, 6); n >= 1; n--) { const k = back(now, n); S.rhr[k] += 8; if (S.hrv[k]) { S.hrv[k].rmssd = Math.round(S.hrv[k].rmssd * 0.62); S.hrv[k].hr += 7; } else S.hrv[k] = { rmssd: 27, hr: 66, q: 93 }; }
    today(S, now, j ? { rhr: 68, hrv: 26, hr: 66, sleep: 6.4 } : {});
    return S;
  },
  short: (now, j) => {
    const S = seedV3(now);
    for (let n = Math.min(j, 7); n >= 1; n--) S.sleep[back(now, n)] = 4.6 + (n % 3) * 0.4;
    today(S, now, { sleep: j ? 4.8 : 7 });
    return S;
  },
  // Away: nothing synced, no checks, no food for the last j days.
  travel: (now, j) => {
    const S = seedV3(now);
    for (let n = Math.min(j, 9); n >= 1; n--) { const k = back(now, n); for (const g of ['steps', 'sleep', 'rhr', 'sleepx', 'hrv', 'food', 'weights', 'lifts']) delete S[g][k]; }
    today(S, now, { night: j % 2 === 0, check: j % 3 === 0, food: j % 2 === 1 });
    return S;
  },
  // The weekend before: two and a half times the usual intake on Saturday and Sunday.
  binge: (now) => {
    const S = seedV3(now);
    for (let n = 1; n <= 28; n++) { const k = back(now, n), d = new Date(k + 'T12:00'); if (d.getDay() % 6 === 0) log(S, k, 3, 2.5); else if (!S.food[k]) log(S, k, 3); S.full[k] = 1; }
    today(S, now);
    return S;
  },
  // Well over every target: four times the whey, double portions.
  lifter: (now) => {
    const S = seedV3(now);
    for (let n = 1; n <= 28; n++) { const k = back(now, n); log(S, k, 3, 2); S.food[k].push({ id: 'whey', n: 'Whey protein', u: '1 scoop', k: 120, p: 24, fb: 0, cat: 'roti', q: 4, m: 'snack' }); S.full[k] = 1; }
    today(S, now, { f: 2 });
    const k = dk(now); if (S.food[k]) S.food[k].push({ id: 'whey', n: 'Whey protein', u: '1 scoop', k: 120, p: 24, fb: 0, cat: 'roti', q: 4, m: 'breakfast' });
    return S;
  },
  // Every target met for four weeks: enough protein, fibre, steps and sleep, then a week that slips in one of them.
  good: (now, j) => {
    const S = seedV3(now), slip = ['none', 'sleep', 'steps', 'protein', 'kcal'][j % 5];
    for (let n = 1; n <= 28; n++) {
      const k = back(now, n), last = n <= 7 + ((now.getDay() + 6) % 7);
      log(S, k, 3, last && slip === 'kcal' ? 1.6 : 1, last && slip === 'protein' ? meals : good); S.full[k] = 1;
      S.steps[k] = last && slip === 'steps' ? 3500 : 9800; S.sleep[k] = last && slip === 'sleep' ? 5.6 : 7.6;
    }
    today(S, now, { M: good, sleep: 7.5 });
    return S;
  },
  // One hard morning in an ordinary week: HRV well down and heart rate up on today's check, nothing else off.
  strain: (now, j) => { const S = seedV3(now); today(S, now, { hrv: 24 + j, hr: 64 + (j % 3) }); return S; },
  // Values a broken sync or a typo could leave: zero, huge, negative, missing.
  wild: (now, j) => {
    const S = seedV3(now), w = [0, 400, -3, 1e6, null, NaN, 12.5, 45][j % 8];
    for (let n = 1; n <= 10; n++) { const k = back(now, n); S.steps[k] = w; S.sleep[k] = n % 2 ? w : 7; S.rhr[k] = n % 3 ? w : 60; if (S.hrv[k]) S.hrv[k].rmssd = n % 2 ? w : 40; S.weights[k] = n % 4 ? S.weights[k] : w; }
    today(S, now, { hrv: w || 40, rhr: w || 60, sleep: w });
    return S;
  },
  // A broken import: every 5th weigh-in 248.6 kg and every 7th 38.2, steps 0 / 98,765, nights of 0.3 / 14.5 h, HRV
  // 4.2 / 212 ms, resting HR 31 / 118, and on the latest day 60 entries of 4,999 kcal × 9.5 with a 110-character name.
  extreme: (now, j) => extreme(seedV3(now), now, j),
  // Little data: a weigh-in or two a week, a few logged days, no strap.
  sparse: (now, j) => {
    const S = seedV3(now);
    for (const g of ['weights', 'food', 'hrv', 'steps', 'sleep', 'rhr', 'sleepx']) for (const k of Object.keys(S[g])) if (dayNo(now, k) % (g === 'weights' ? 4 : 5) !== j % 3) delete S[g][k];
    today(S, now, { check: false, night: j % 2 === 0 });
    return S;
  },
};
const dayNo = (now, k) => Math.round((new Date(dk(now) + 'T12:00') - new Date(k + 'T12:00')) / 864e5);
function extreme(S, now, j = 0) {
  today(S, now);
  const ks = Object.keys(S.weights).sort();
  ks.forEach((k, i) => { if (i % 5 === 4) S.weights[k] = 248.6; else if (i % 7 === 6) S.weights[k] = 38.2; });
  let i = 0;
  for (const k of Object.keys(S.steps).sort()) S.steps[k] = i++ % 2 ? 98765 : 0;
  i = 0; for (const k of Object.keys(S.sleep).sort()) S.sleep[k] = i++ % 2 ? 14.5 : 0.3;
  i = 0; for (const k of Object.keys(S.hrv).sort()) S.hrv[k].rmssd = i++ % 2 ? 212 : 4.2;
  i = 0; for (const k of Object.keys(S.rhr).sort()) S.rhr[k] = i++ % 2 ? 118 : 31;
  const k = Object.keys(S.food).sort().pop() || dk(now);
  S.food[k] = (S.food[k] || []).concat(Array.from({ length: 60 }, (_, n) => ({ id: 'x' + n, n: 'Extremely large thali with everything on the menu and a second helping of every single dish, plus dessert ' + n, u: '1 plate', k: 4999, p: 40, fb: 5, cat: 'roti', q: 9.5, m: ['breakfast', 'lunch', 'dinner', 'snack'][n % 4] })));
  Object.assign(S.profile, { h: 211, dob: '1931-05-04' });
  return S;
}

// ---------- what the app says ----------
// Each claim: where it is shown, the subject, and its stance on it.
const train = t => /keep today easy|make today easier|take it easy|rest, a walk/i.test(t) ? 'easy'
  : /listen to your body|add nothing extra|skip anything extra/i.test(t) ? 'care'
  : /train as planned|hard session|start session/i.test(t) ? 'go' : null;
function claims(c) {
  const g = n => vm.runInContext(n, c), out = [], say = (src, subj, stance, text) => stance && out.push({ src, subj, stance, text });
  const k = c.todayKey(), R = c.readiness(), T = c.targets(), t = c.totals(k);
  // The day's verdict, as Today and Heart word it, and the training card under it.
  say('verdict', 'train', R.level === 'unknown' ? null : R.level, g('VERDICT_DO')[R.level][0]);
  say('training card', 'train', train(g('EASE')[R.level][0]), g('EASE')[R.level][0]);
  if (c.illness().on) say('illness card', 'train', 'easy', 'Take it easy today');
  // Hard cardio is only for a day the verdict is at your usual.
  const G = c.trainToday(); say('cardio', 'train', G.kind === 'hard' ? 'go' : train(G.t), G.t);
  const N = c.nextAction();
  if (N.id === 'snack') say('Next', 'kcal-day', 'room', N.t);
  say('Next', 'train', N.id === 'session' ? 'session' : null, N.t);
  if (N.id === 'protein') say('Next', 'protein-day', 'more', N.t);
  // The strap's reading of this morning's check, if there was one.
  const m = c.S.hrv[k];
  if (m) {
    const r = { id: 'today', kind: 'morning', who: 'me', pos: 'lying', t0: Date.now(), ref: { s: 'hrv', k } };
    const tk = c.recTakeaway(r, c.recRead(r));
    if (tk) { say('strap read', 'train', train(tk.act), `${tk.head}: ${tk.act}`); say('strap read', 'train', tk.head === g('VERDICT_WORD').go ? 'go' : null, tk.head); }
    const L = /class="ltact">([^<]*)</.exec(c.latestCard('me'));
    if (L) say('strap: latest', 'train', train(L[1]), L[1]);
  }
  // The food coach for today, against today's totals.
  const line = c.coach(T, t, k);
  if (/protein to go|protein short|start with .*protein|light on protein/i.test(line)) say('food coach', 'protein-day', 'more', line);
  if (/protein done/i.test(line)) say('food coach', 'protein-day', 'enough', line);
  if (/kcal over/i.test(line)) say('food coach', 'kcal-day', 'less', line);
  if (t.p >= T.protein) say('totals', 'protein-day', 'enough', `${Math.round(t.p)} of ${T.protein} g`);
  if (t.k > T.kcal + 100) say('totals', 'kcal-day', 'less', `${Math.round(t.k)} of ${T.kcal} kcal`);
  if (t.k < T.kcal - 100) say('totals', 'kcal-day', 'room', `${Math.round(t.k)} of ${T.kcal} kcal`);
  if (/whatever calories remain|kcal left/i.test(line) && t.k < T.kcal) say('food coach', 'kcal-day', 'room', line);
  // Insights: the brief's three lists and the week's one focus, shown on the same page.
  const B = c.briefData(), subj = x => ({ Protein: 'protein', 'Protein at each meal': 'protein', Sleep: 'sleep', 'Time asleep': 'sleep', Steps: 'steps', Calories: 'kcal', 'Calories on target': 'kcal', 'Weekend eating': 'kcal', Fibre: 'fibre' })[x.t];
  for (const x of B.more) say('brief: do more', subj(x), 'more', `${x.t} ${x.v}`);
  for (const x of B.cut) say('brief: cut down', subj(x), 'less', `${x.t} ${x.v}`);
  for (const x of B.keep) say('brief: keep', subj(x), 'keep', `${x.t} ${x.v}`);
  const F = c.weekFocus(c.weekRows(c.weekEnd()));
  const fs = { protein: ['protein', 'more'], spread: ['protein', 'more'], sleep: ['sleep', 'more'], kcal: ['kcal', 'less'], steps: ['steps', 'more'], logging: null, lift: null }[F.why];
  if (fs) say('week focus', fs[0], fs[1], F.t);
  if (F.why === 'rate') for (const s of ['protein', 'sleep', 'kcal', 'steps']) say('week focus', s, 'keep', F.t);
  // The review on Today says the same focus, from the same facts.
  const rv = c.weekReview(c.weekEnd()).find(x => x.k === 'focus');
  if (fs && rv) say('week review', fs[0], rv.body === c.esc(F.t) ? fs[1] : 'differs', rv.body);
  return out;
}
// Stances that cannot stand side by side on one subject.
const CLASH = { train: [['go', 'easy'], ['go', 'care'], ['care', 'easy'], ['session', 'easy']], 'protein-day': [['more', 'enough']], 'kcal-day': [['less', 'room']],
  protein: [['more', 'keep'], ['more', 'differs'], ['less', 'differs']], sleep: [['more', 'keep'], ['less', 'more']], steps: [['more', 'keep']], kcal: [['less', 'keep'], ['less', 'differs']], fibre: [['more', 'keep']] };
function clashes(cl) {
  const found = [];
  for (const [subj, pairs] of Object.entries(CLASH)) {
    const on = cl.filter(x => x.subj === subj);
    for (const [a, b] of pairs) { const A = on.find(x => x.stance === a), Bx = on.find(x => x.stance === b); if (A && Bx) found.push(`${subj}: ${A.src} "${A.text}" vs ${Bx.src} "${Bx.text}"`); }
  }
  return found;
}

function days(base = new Date()) {
  const out = [];
  for (const [name, make] of Object.entries(SCEN))
    for (let j = 0; j < 10; j++)
      for (const [h, mi] of [[7, 30], [13, 0], [20, 30]]) {
        const now = new Date(base); now.setDate(now.getDate() - j * 3); now.setHours(h, mi, 0, 0);
        out.push({ name, j, now });
      }
  return out;
}
function readDay({ name, j, now }) {
  const c = page(now);
  c.raw = make(name, now, j);
  vm.runInContext('var S = sanitize(raw); var day = todayKey(); var trainDay = null; memo.clear();', c);
  // The morning check's reading, from the same numbers Health keeps for the day (one recording per morning).
  vm.runInContext(`recPeers = r => Object.keys(S.hrv).filter(d => d < todayKey()).sort().reverse().slice(0, 30).map(d => ({ id: d, d }));
    recRead = r => { const x = S.hrv[r.d || todayKey()]; return x ? { A: { rmssd: x.rmssd, ln: Math.log(x.rmssd), hr: x.hr, q: x.q ?? 95, br: 13 } } : null; };`, c);
  return claims(c);
}
const make = (name, now, j) => SCEN[name](now, j);

if (require.main === module) {
  const all = days(), bad = [], seen = new Map();
  let n = 0;
  for (const d of all) {
    let cl;
    try { cl = readDay(d); } catch (e) { bad.push(`${d.name} day ${d.j} ${d.now.toTimeString().slice(0, 5)}: threw ${e.stack.split('\n').slice(0, 2).join(' ')}`); continue; }
    n++;
    for (const x of clashes(cl)) { const key = x.replace(/\d+/g, '#'); seen.set(key, (seen.get(key) || 0) + 1); if (seen.get(key) === 1) bad.push(`${d.name} day ${d.j} ${d.now.toTimeString().slice(0, 5)}: ${x}`); }
  }
  for (const b of bad) console.log('  FAIL', b);
  console.log(`\n${n} days read across ${Object.keys(SCEN).length} scenarios, ${bad.length} contradiction(s)${bad.length ? '' : ': none'}`);
  process.exit(bad.length || n < 200 ? 1 : 0);
}
module.exports = { days, readDay, clashes, SCEN, page, extreme, make };
