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
    const value = M.unclean ? null : own ? M.E : M.formula;
    return {
      value, lo: own ? M.lo : value * 0.85, hi: own ? M.hi : value * 1.15, n: M.nI || 0,
      sources: own ? ['food log', 'weigh-ins'] : ['formula'], confidence: M.unclean ? 'none' : own ? (M.conf === 'tight' || M.conf === 'good' ? 'good' : 'some') : 'formula',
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
  kcal() { const T = targets(); return { value: T.kcal, lo: null, hi: null, n: T.complete, sources: ['burn', 'pace'], confidence: T.locked ? 'good' : 'some', word: 'kcal a day' }; },
  protein() { const T = targets(); return { value: T.protein, lo: null, hi: null, n: 1, sources: ['weight', 'height'], confidence: 'good', word: 'g a day' }; },
  // Recovery: a score only from 2 of the 4 signals (A2); with one, that signal stands alone and there is no score.
  recovery() {
    const RS = recoveryScore(), on = (RS.signals || []).filter(s => s.on), st = strapState();
    const confidence = RS.score == null ? (RS.only ? 'low' : 'none') : on.length >= 3 ? 'good' : 'some';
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
    const v = M.W ?? T.wt;
    return { value: v, lo: M.sdW ? v - 1.96 * M.sdW : null, hi: M.sdW ? v + 1.96 * M.sdW : null, n: M.nW || 0, sources: ['weigh-ins'],
      confidence: M.nW >= 6 ? 'good' : M.nW ? 'low' : 'none', word: M.rate != null ? `${sign(M.rate, 2)} kg a week` : 'trend', since: G ? G.to : null };
  },
  // What is left of today's protein, and the three foods that would close it at the next meal (proteinClose, model.js).
  // value: grams short of the target. word: the same in a sentence. picks, m (the meal), behind (short for the hour).
  proteinGap() {
    const P = proteinClose(), at = P.m ? mealName(P.m).toLowerCase() : null;
    const word = P.gap <= PCLOSE.done ? 'Protein is on track.' : `${P.gap} g short of ${P.target}.${P.picks.length && at ? ` ${P.picks.map(x => x.n).join(', ')} at ${at} would add ${P.picks.reduce((a, x) => a + x.p, 0)} g.` : ''}`;
    return Object.assign({ value: P.gap, lo: null, hi: null, n: P.picks.length, sources: ['food log', 'weight'], confidence: 'good', word }, P);
  },
  // The step target: yours and fixed, or the one that starts at your own median and grows (stepPlan, model.js).
  stepTarget() {
    const T = targets(), P = T.stepPlan, med = P.med;
    let word;
    if (P.mode === 'fixed') word = 'Fixed by you.';
    else if (P.mode === 'start') word = 'An estimate for now.';
    else if (P.t >= STEP.ceil) word = `At the ${fmt(STEP.ceil)} ceiling.`;
    else if (P.t > P.base) word = `Up from ${fmt(P.base)}.`;
    else word = 'From your median.';
    // The full reasoning, with your numbers, is the evidence sheet (EVID.steps); this is its first line.
    const more = P.mode === 'auto' && P.t < STEP.ceil ? ` Reviewed ${dateLabel(P.next, { day: 'numeric', month: 'short' })}.` : '';
    return { value: P.t, lo: null, hi: null, n: stepRun(range(28, shift(todayKey(), -1))).vals.length, sources: ['steps'], confidence: P.mode === 'start' ? 'formula' : 'good', word, long: word + more, mode: P.mode, base: P.base, median: med, next: P.next || null };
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
    const word = !n ? '' : `Target moved ${fmt(n.from)} → ${fmt(n.to)}: ${n.why === 'burn' ? `your logged days show you burn ${n.to > n.from ? 'more' : 'less'}` : 'your steps and training changed'}.${n.capped ? ` It moves at most ${TARGET_STEP} a week.` : ''}`;
    return { value: n ? n.to : null, lo: null, hi: null, n: n ? 1 : 0, sources: n?.why === 'burn' ? ['food log', 'weigh-ins'] : ['formula'], confidence: n ? 'good' : 'none', word, on, seen: !!n?.seen };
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
};
function factOf(key) { return cached('F' + key, () => FACTS[key]()); }
function factText(key) { return FACT_TEXT[key](factOf(key)); }
function fact(key) { return `<span data-fact="${key}">${factText(key)}</span>`; }

// ---------- the strap's place in recovery ----------
// Whether you have a strap and when its last morning check was. Owning one (paired, or any check ever) with no check in
// STRAP_DAYS means recovery runs on the watch alone, and the readiness copy says so plainly.
function strapState() {
  const ks = Object.keys(S.hrv).sort(), last = ks[ks.length - 1] || null, owned = !!S.meta.h9 || !!last;
  return { owned, last, stale: owned && (!last || gapDays(last, todayKey()) >= STRAP_DAYS) };
}
function recoveryNote(RS, st = strapState()) {
  const watchOnly = (RS.parts || []).some(p => p.id === 'whrv') && !(RS.parts || []).some(p => p.id === 'hrv');
  if (st.stale && watchOnly) return `From the watch's overnight HRV only: no strap morning check since ${st.last ? dateLabel(st.last, { day: 'numeric', month: 'short' }) : 'you paired it'}.`;
  if (st.stale) return `No strap morning check since ${st.last ? dateLabel(st.last, { day: 'numeric', month: 'short' }) : 'you paired it'}.`;
  return '';
}

// Loaded: this file ran to the end.
(self.LOADED ||= []).push('facts.js');
