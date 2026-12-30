'use strict';
// One source of truth for every figure the user sees on more than one screen. Each fact is worked out here, once, and
// returns the same shape: { value, lo, hi, n, sources, confidence, word }. A screen never computes its own version: it
// prints fact(key), which is factText(key) inside a span marked data-fact, so test/browser.js can render every screen
// and fail if one figure prints two ways.
//
// confidence: 'none' (nothing to show), 'formula' (a textbook estimate, not yet yours), 'low', 'some' or 'good'.

const FACTS = {
  // What you burn a day. Your own figure (energy.js) once it is past calibrating; until then the formula, said so. A
  // figure from inputs that look wrong is not shown at all.
  burn() {
    const M = energyModel(), own = M.E != null && M.conf !== 'calibrating' && !M.unclean;
    const value = M.unclean ? null : own ? M.E : targets().formula; // the textbook figure the target and the burn card use
    return {
      value, lo: own ? M.lo : value * 0.85, hi: own ? M.hi : value * 1.15, n: M.nI || 0,
      sources: own ? ['food log', 'weigh-ins'] : ['formula'], confidence: M.unclean ? 'none' : own ? (M.conf === 'tight' ? 'good' : M.conf === 'good' ? 'some' : 'low') : 'formula',
      word: burnWords(M),
    };
  },
  // The burn the calorie target is built on (burnUsed, model.js): yours, the formula, a blend, or yours held near the
  // formula. Its label says which, so it is never called "yours" when it is not (A1).
  burnUsed() {
    const T = targets(), B = burnUsed(T);
    return { value: B.v, lo: null, hi: null, n: T.model.nI || 0, sources: T.trust ? ['food log', 'weigh-ins', 'formula'] : ['formula'],
      confidence: T.trust >= 1 ? 'good' : T.trust ? 'some' : 'formula', word: B.label };
  },
  kcal() { const T = targets(); return { value: T.kcal, lo: null, hi: null, n: T.trust > 0 ? T.model.nI : T.complete, sources: ['burn', 'pace'], confidence: !(T.trust > 0) ? 'formula' : T.locked && T.model.conf === 'tight' ? 'good' : 'some', word: 'kcal a day' }; },
  // The day's protein target: the whole of it, or the step towards it you are on (proteinStep, model.js).
  protein() { const T = targets(), P = T.step; return { value: T.protein, lo: null, hi: null, n: 1, sources: P ? ['weight', 'height', 'food log'] : ['weight', 'height'], confidence: 'good', 
    word: proteinRose() ? `Up from ${protAt(S.meta.pr.from, T.full)} g: you reached it.` : P ? `Step ${P.i + 1} of ${P.of} to ${T.full} g.` : 'g a day', full: T.full, step: P ? P.i + 1 : null }; },
  // Recovery: a score only from 2 of the 4 signals (A2); with one, that signal stands alone and there is no score.
  recovery() {
    const RS = recoveryScore(), on = (RS.signals || []).filter(s => s.on), st = strapState();
    const confidence = RS.score == null ? (RS.only ? 'low' : 'none') : on.length >= 3 && !watchOff() ? 'good' : 'some';
    return { value: RS.score, lo: null, hi: null, n: on.length, sources: on.map(s => s.label), confidence, word: ZONE[RS.level][0], strap: st, note: recoveryNote(RS, st) };
  },
  // The day's verdict: one vocabulary (VERDICT_WORD, words.js) wherever it is named.
  verdict() { const R = readiness(); return { value: R.level, lo: null, hi: null, n: R.why.length, sources: Object.keys(R.src).filter(k => R.src[k]), confidence: R.level === 'unknown' ? 'none' : 'some', word: VERDICT_WORD[R.level] }; },
  // Your usual HRV range: the strap's morning checks; without a strap baseline, the watch's overnight HRV against its own.
  hrvRange() {
    const V = hrvState();
    if (V.lo) return { value: V.roll ?? V.now?.rmssd ?? null, lo: V.lo, hi: V.hi, n: V.n, sources: ['strap'], confidence: V.provisional ? 'low' : 'good', word: RANGE };
    const N = nightly('hv', todayKey(), true);
    if (N.lo) return { value: N.roll ?? N.now, lo: N.lo, hi: N.hi, n: N.n, sources: ['watch overnight'], confidence: 'low', word: RANGE };
    return { value: null, lo: null, hi: null, n: V.n || 0, sources: [], confidence: 'none', word: RANGE };
  },
  sleep() {
    const D = trioData().sleep;
    return { value: D.h, lo: null, hi: null, n: D.h == null ? 0 : 1, sources: ['watch'], confidence: D.h == null ? 'none' : 'good', word: D.word, need: D.need };
  },
  // The weight trend: the model's filtered weight, from the current stretch of weigh-ins only (no gap bridged).
  weight() {
    const T = targets(), M = T.model, G = weightGaps().slice(-1)[0];
    // No weigh-ins: no value. The profile's start weight is a starting point, never a reading.
    const v = M.W ?? (series().length ? T.wt : null);
    return { value: v, lo: M.sdW && v != null ? v - 1.96 * M.sdW : null, hi: M.sdW && v != null ? v + 1.96 * M.sdW : null, n: M.nW || 0, sources: ['weigh-ins'],
      confidence: M.nW >= 6 && M.nR >= RATE_MIN ? 'good' : M.nW ? 'low' : 'none', recent: M.nR, word: M.rate != null ? `${sign(M.rate, 2)} kg a week` : 'trend', since: G ? G.to : null };
  },
  // What is left of today's protein, and the three foods that would close it at the next meal (proteinClose, model.js).
  // value: grams short of the target. word: the same in a sentence. picks, m (the meal), behind (short for the hour).
  proteinGap() {
    const P = proteinClose(), at = P.m ? mealName(P.m).toLowerCase() : null;
    const word = P.gap <= PCLOSE.done ? 'Protein is on track.' : `${P.gap} g short of ${P.target}.${P.picks.length && at ? ` ${P.picks.map(x => x.n).join(', ')} at ${at} would add ${P.picks.reduce((a, x) => a + x.p, 0)} g.` : ''}`;
    return Object.assign({ value: P.gap, lo: null, hi: null, n: P.picks.length, sources: ['food log', 'weight'], confidence: 'good', word }, P);
  },
  // The step target: yours and fixed, or the one that follows your own last nine days (stepPlan, model.js).
  stepTarget() {
    const P = targets().stepPlan;
    let word;
    if (P.mode === 'fixed') word = 'Fixed by you.';
    else if (P.mode === 'start') word = 'An estimate for now.';
    else if (P.t >= STEP.ceil) word = `At the ${fmt(STEP.ceil)} ceiling.`;
    else if (P.was != null && P.t !== P.was) word = `${P.t > P.was ? 'Up' : 'Down'} from ${fmt(P.was)} yesterday.`;
    else word = `From your last ${P.n} days.`;
    return { value: P.t, lo: null, hi: null, n: P.n, sources: ['steps'], confidence: P.mode === 'start' ? 'formula' : 'good', word, mode: P.mode, was: P.was };
  },
  // The morning strap check: days since the last, and what is lost when it lapses. A strap that is paired and not
  // checked for more than a week leaves recovery on the watch's overnight HRV alone.
  morningCheck() {
    const st = strapState(), k = todayKey(), days = st.last ? gapDays(st.last, k) : null, done = !!S.hrv[k], lapsed = st.owned && (days == null || days > 7);
    const word = !st.owned ? '' : done ? 'Morning check done.'
      : lapsed ? `${days == null ? 'No strap check yet' : `${plural(days, 'day')} since the last strap check`}: recovery runs on the watch's overnight HRV alone.`
      : days == null ? 'Not done yet.' : days === 0 ? 'Not done yet.' : `${plural(days, 'day')} since the last.`;
    return { value: days, lo: null, hi: null, n: Object.keys(S.hrv).filter(d => gapDays(d, k) < 28).length, sources: ['strap'], confidence: !st.owned ? 'none' : lapsed ? 'low' : 'good', word, owned: st.owned, done, lapsed };
  },
  // Why the calorie target last moved (S.meta.tnote), for a week or until read.
  kcalNote() {
    const n = S.meta.tnote, k = todayKey(), on = !!n && gapDays(n.at, k) < 7;
    const word = !n ? '' : `Target moved ${fmt(n.from)} → ${fmt(n.to)}: ${n.why === 'burn' ? `your logged days show you burn ${n.to > n.from ? 'more' : 'less'}` : 'your steps and training changed'}.${n.capped ? ` It moves at most ${TARGET_STEP} at a time.` : ''}`;
    return { value: n ? n.to : null, lo: null, hi: null, n: n ? 1 : 0, sources: n?.why === 'burn' ? ['food log', 'weigh-ins'] : ['formula'], confidence: n ? 'good' : 'none', word, on, seen: !!n?.seen };
  },
  // The experiment running now, or the one that ended in the last fortnight (experiments.js): its verdict in a sentence.
  experiment() {
    const R = self.expNow ? expNow() : null;
    if (!R) return { value: null, lo: null, hi: null, n: 0, sources: [], confidence: 'none', word: '' };
    const confidence = R.verdict === 'few' ? (R.nA + R.nB ? 'low' : 'none') : !R.done || R.lowKept ? 'low' : Math.min(R.nA, R.nB) >= 14 ? 'good' : 'some';
    return { value: R.verdict, lo: R.lo ?? null, hi: R.hi ?? null, n: R.nA, nB: R.nB, sources: [R.O.t], confidence, word: expWords(R), read: R };
  },
  // Data checks: one count, one phrase (checksLine, words.js).
  checks() { const s = checkSummary(); return { value: s.bad + s.look, lo: null, hi: null, n: s.all, sources: ['data checks'], confidence: 'good', word: checksLine(s, true) }; },
};
// The one way each figure prints.
const FACT_TEXT = {
  burn: F => F.value == null ? DASH : fmt(F.value),
  burnUsed: F => fmt(F.value),
  kcal: F => fmt(F.value),
  protein: F => String(F.value),
  recovery: F => F.value == null ? DASH : String(F.value),
  verdict: F => F.word,
  hrvRange: F => F.lo ? `${Math.round(F.lo)}–${Math.round(F.hi)}` : DASH,
  sleep: F => F.value == null ? DASH : `${Math.floor(F.value)}:${String(Math.round((F.value % 1) * 60)).padStart(2, '0')}`,
  weight: F => F.value == null ? DASH : String(r1(F.value)),
  checks: F => F.word,
  proteinGap: F => String(F.value),
  stepTarget: F => fmt(F.value),
  morningCheck: F => F.value == null ? DASH : String(F.value),
  kcalNote: F => F.word,
  experiment: F => F.word || DASH,
};
function factOf(key) { return cached('F' + key, () => FACTS[key]()); }
function factText(key) { return FACT_TEXT[key](factOf(key)); }
function fact(key) { return `<span data-fact="${key}">${factText(key)}</span>`; }

// ---------- how sure each figure is, in words ----------
// Every derived figure (a burn, a target, a trend, a verdict) is shown with what stands behind it and how sure it is,
// worked out here from the fact itself, so the words can never disagree with the figure: "23 complete days ·
// fairly sure". Printed by sureOf(key), marked data-sure, and test/browser.js checks it reads the same everywhere and
// sits in every card that shows one of these figures.
const SURE_WORD = { none: 'no data yet', formula: 'a textbook estimate', low: 'a rough guide', some: 'fairly sure', good: 'sure' };
// What each figure is counted in: [how many, of what].
const SURE_BASIS = {
  burn: F => [F.n, 'complete day'], burnUsed: F => [F.n, 'complete day'], kcal: F => [F.n, 'complete day'],
  stepTarget: F => [F.n, 'step day'],
  recovery: F => [F.n, 'signal', 4], verdict: () => [factOf('recovery').n, 'signal', 4],
  hrvRange: F => [F.n, F.sources[0] === 'strap' ? 'morning check' : 'night'],
  experiment: F => [F.n, 'day'],
};
// The verdict is as sure as the recovery signals behind it.
const SURE_FROM = { verdict: 'recovery' };
// The step target says how it is set in the same breath: "9 recent days · sure", "9 days, up from 3,400 · sure".
const SURE_OWN = {
  // A trend is as good as its last fortnight: with few weigh-ins there, those are counted, and no rate is given.
  weight: F => F.value == null ? 'No data yet' : F.recent >= RATE_MIN ? `${plural(F.n, 'weigh-in')} · ${SURE_WORD[F.confidence]}` : `${F.recent ? plural(F.recent, 'weigh-in') : 'No weigh-in'} in 14 days · ${SURE_WORD.low}`,
  stepTarget: F => F.mode === 'fixed' ? 'Fixed by you' : F.mode === 'start' ? `An estimate · ${plural(F.n, 'step day')} so far`
    : F.value >= STEP.ceil ? `Levels off at ${fmt(STEP.ceil)} · ${SURE_WORD[F.confidence]}`
    : F.was != null && F.value !== F.was ? `${plural(F.n, 'day')}, ${F.value > F.was ? 'up' : 'down'} from ${fmt(F.was)} · ${SURE_WORD[F.confidence]}` : `${plural(F.n, 'recent day')} · ${SURE_WORD[F.confidence]}`,
};
function sureText(key) {
  if (SURE_OWN[key]) return SURE_OWN[key](factOf(key));
  const F = factOf(key), C = SURE_FROM[key] ? factOf(SURE_FROM[key]).confidence : F.confidence, [n, unit, of] = SURE_BASIS[key](F);
  const N = of ? `${n} of ${of} ${of === 1 ? unit : unit + 's'}` : plural(n, unit);
  if (C === 'none' || F.value == null && C !== 'formula') return n ? `${upper1(N)} · not enough yet` : 'No data yet';
  if (C === 'formula') return `Textbook formula · ${N} so far`;
  return `${upper1(N)} · ${SURE_WORD[C]}`;
}
function sureOf(key) { return `<span class="fsure" data-sure="${key}">${sureText(key)}</span>`; }

// ---------- the strap's place in recovery ----------
// Whether you have a strap and when its last morning check was. Owning one (paired, or any check ever) with no check in
// STRAP_DAYS means recovery runs on the watch alone, and the readiness copy says so plainly.
function strapState() {
  const ks = Object.keys(S.hrv).sort(), last = ks[ks.length - 1] || null, owned = !!S.meta.h9 || !!last;
  return { owned, last, stale: owned && (!last || gapDays(last, todayKey()) >= STRAP_DAYS) };
}
// The latest run of WATCH_OFF or more nights the watch did not record, among the last fortnight's, while it can still
// colour this week: how many, and the first and last of them. Null when it has never recorded a night before it.
const WATCH_OFF = 3;
function watchOff(k = todayKey()) {
  const off = range(14, shift(k, -1)).filter(d => sleepOn(d) == null);
  let to = off[off.length - 1], from = to, n = 1;
  if (!to || gapDays(to, k) >= 7) return null;
  while (off.includes(shift(from, -1))) { from = shift(from, -1); n++; }
  return n >= WATCH_OFF && Object.keys(S.sleep).some(d => d < from) ? { from, to, n, whole: n === 14 } : null;
}
function recoveryNote(RS, st = strapState()) {
  const off = watchOff();
  if (off) return off.whole ? 'The watch recorded no nights in the last two weeks.' : `No nights from the watch ${off.from.slice(0, 7) === off.to.slice(0, 7) ? +off.from.slice(8) : dateLabel(off.from, { day: 'numeric', month: 'short' })}–${dateLabel(off.to, { day: 'numeric', month: 'short' })}, so this week rests on ${plural(range(7).filter(d => sleepOn(d) != null).length, 'night')}.`;
  const watchOnly = (RS.parts || []).some(p => p.id === 'whrv') && !(RS.parts || []).some(p => p.id === 'hrv');
  if (st.stale && watchOnly) return `From the watch's overnight HRV only: no strap morning check since ${st.last ? dateLabel(st.last, { day: 'numeric', month: 'short' }) : 'you paired it'}.`;
  if (st.stale) return `No strap morning check since ${st.last ? dateLabel(st.last, { day: 'numeric', month: 'short' }) : 'you paired it'}.`;
  return '';
}

// ---------- what is not logged ----------
// What the app has too little of to read well, in one list: each stream short of what its figures need, what that costs,
// and where to put it right. A day without a log is left out of every average, never counted as zero.
function missingData() {
  const k = todayKey(), out = [], add = (t, s, href) => out.push({ t, s, href }), day = d => dateLabel(d, { day: 'numeric', month: 'short' });
  const full = range(7, shift(k, -1)).filter(d => S.food[d] && isComplete(d)).length, ws = Object.keys(S.weights).filter(d => d <= k).sort(), wt = Object.keys(S.waist).filter(d => d <= k).sort();
  const near = ws.filter(d => gapDays(d, k) < 14).length, nights = range(14, shift(k, -1)).filter(d => sleepOn(d) != null).length;
  if (full < 5) add(`Food: ${full} of the last 7 days complete`, 'The other days are left out, not counted as zero.', '#food');
  if (near < RATE_MIN) add(ws.length ? `Weight: last on ${day(ws[ws.length - 1])}` : 'Weight: none yet', `${RATE_MIN} weigh-ins a fortnight show which way it is going.`, '#review-body');
  if (!wt.length || gapDays(wt[wt.length - 1], k) >= 14) add(wt.length ? `Waist: last on ${day(wt[wt.length - 1])}` : 'Waist: none yet', 'Body fat is estimated from it.', '#review-body');
  if (nights < 10 && Object.keys(S.sleep).length) add(`Sleep: ${nights} of the last 14 nights`, 'Wear the watch to bed: recovery is read from it.', '#recovery-sleep');
  return out;
}

// Loaded: this file ran to the end.
(self.LOADED ||= []).push('facts.js');
