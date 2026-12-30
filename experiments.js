'use strict';
// Experiments (n-of-1): change one thing for a set number of days, then see whether one outcome moved against your own
// baseline, the same measure over the four weeks before the start.
//
// Read the way a single-person trial should be read (Kravitz & Duan, AHRQ 2014; Schork, Nature 2015):
//  • One change and one outcome, chosen before it starts, so nothing is picked after the fact.
//  • The baseline is yours: the outcome on the days before the start, not a population norm.
//  • Lagged the way the physiology runs: a change made in the day shows in the next morning's heart rate, HRV or night.
//  • Honest about time: daily values are autocorrelated, so the standard error is widened by √((1+r)/(1−r)) from the
//    lag-1 autocorrelation of both stretches, and the degrees of freedom shrink with it.
//  • The weight outcome is the trend, not a mean: the slope (Theil–Sen) of the weigh-ins in each stretch, in kg a week.
//  • A verdict only at the end. While it runs, a change that already clears zero is "leaning", never "likely": looking
//    every day and stopping at the first good answer finds changes that are not there.
//  • Too few values on either side is said as that, with how many there are.
// It is a before-and-after comparison, not a randomised trial: a cold, a festival or a new job in the same weeks can
// move the outcome too. The evidence sheet (EVID.experiment) says so and says how to check (run it again).

const EXP_BASE = 28;     // days before the start that make the baseline
const EXP_MIN = 7;       // values each side needs before any verdict
const EXP_WT = 5;        // weigh-ins each side for a weight trend
const EXP_DAYS = [14, 21, 28];
const EXP_KEPT = 0.6;    // below this share of days kept, the result does not speak to the change

// The changes you can test. kept(k, x): true, false, or null (the data cannot tell). x is fixed at the start.
const EXP_CHANGES = {
  pbreak: { t: 'Protein at breakfast', o: 'weight', ev: 'spread',
    how: () => `${liveTargets().perMeal} g or more at breakfast`,
    kept: k => {
      if ((S.skip[k] || []).includes('breakfast')) return false;
      const b = (S.food[k] || []).some(e => e.m === 'breakfast');
      if (!b) return isComplete(k) ? false : null;
      return totals(k, 'breakfast').p >= liveTargets().perMeal;
    } },
  caf: { t: 'Last caffeine by 2 pm', o: 'sleep', ev: 'hrvdrivers',
    how: () => 'Answer the day tags on Today',
    kept: k => { const v = tagOn(k, 'caf'); return v == null ? null : !v; } },
  steps: { t: 'A daily step target', o: 'weight', ev: 'steps',
    x: () => factOf('stepTarget').value, how: x => `${fmt(x)} steps a day`,
    kept: (k, x) => { const v = stepsOn(k); return v == null ? null : v >= x; } },
  bed: { t: 'Bed 30 minutes earlier', o: 'hrv', ev: 'regular',
    // Your usual time of falling asleep over the baseline, less half an hour (minutes from midnight, before it negative).
    x: () => { const on = range(EXP_BASE).map(k => S.sleepx[k]?.on).filter(v => v != null); return on.length >= EXP_MIN ? Math.round(median(on) - 30) : null; },
    how: x => x == null ? 'Asleep half an hour earlier' : `Asleep by ${hm(x)}`,
    kept: (k, x) => { const on = S.sleepx[shift(k, 1)]?.on; return on == null || x == null ? null : on <= x + 10; } },
  dinner: { t: 'Dinner by 8 pm', o: 'rhr', ev: 'rhr',
    how: () => 'Last food logged by 20:00',
    kept: k => { const h = lastMealHour(k); return h == null ? null : h <= 20; } },
};
// The outcomes. lag: days from the change to where it shows. better: the direction that is good. slope: a trend.
// whole: a day's figure is only known once the day is over (today's steps are still counting).
const EXP_OUT = {
  rhr: { t: 'Resting heart rate', s: 'resting HR', u: 'bpm', dp: 1, better: -1, lag: 1, f: k => restingHR(k)?.v ?? null },
  // HRV: the strap's morning checks where the baseline has them, otherwise the watch's own overnight HRV; never mixed.
  hrv: { t: 'Morning HRV', s: 'HRV', u: 'ms', dp: 0, better: 1, lag: 1, f: k => saneHrv(S.hrv[k]) ? S.hrv[k].rmssd : null, alt: k => nightWorn(k) === false ? null : S.wx[k]?.hv ?? null },
  sleep: { t: 'Sleep', s: 'sleep', u: 'h', dp: 1, better: 1, lag: 1, f: sleepOn },
  weight: { t: 'Weight trend', s: 'weight trend', u: 'kg a week', dp: 2, better: -1, lag: 0, slope: true, f: k => S.weights[k] ?? null },
  steps: { t: 'Steps', s: 'steps', u: 'steps', dp: 0, better: 1, lag: 0, whole: true, f: stepsOn },
};
const EXP_VERDICT = { few: 'Too little data', none: 'No clear change', lean: 'Leaning', likely: 'Likely change' };

// The experiment running now (one at a time), and the ones that ended, newest first.
function expList() { return Object.keys(S.exps || {}).sort().reverse().map(k => Object.assign({ start: k }, S.exps[k])); }
function expLast(E) { return E.end || shift(E.start, E.n - 1); }
function expActive(now = todayKey()) { return expList().find(E => !E.end && expLast(E) >= now) || null; }
function expPast(now = todayKey()) { return expList().filter(E => E.end || expLast(E) < now); }

// How many baseline values an outcome has for an experiment starting on `start`.
function expBaseline(o, start = todayKey()) {
  const O = EXP_OUT[o], days = range(EXP_BASE, shift(start, -1)).map(k => shift(k, O.lag));
  const main = days.map(O.f).filter(v => v != null && Number.isFinite(v));
  const alt = O.alt && main.length < EXP_MIN ? days.map(O.alt).filter(v => v != null && Number.isFinite(v)) : null;
  const use = alt && alt.length > main.length ? alt : main, need = O.slope ? EXP_WT : EXP_MIN;
  return { n: use.length, need, ok: use.length >= need, watch: use === alt };
}

// The comparison. Welch's difference of means, widened for autocorrelation; for a trend, the difference of slopes.
function expCompare(a, b, slope) {
  if (slope) {
    const A = theilSenCI(a), B = theilSenCI(b);
    if (!A || !B) return null;
    const h = Math.hypot((A.hi - A.lo) / 2, (B.hi - B.lo) / 2), d = A.m - B.m;
    return { d, lo: d - h, hi: d + h, es: null, now: A.m, was: B.m };
  }
  const va = a.map(p => p[1]), vb = b.map(p => p[1]), sa = sd(va), sb = sd(vb);
  if (sa == null || sb == null) return null;
  const r = clamp((lag1(Object.fromEntries(a)) + lag1(Object.fromEntries(b))) / 2, 0, 0.8), infl = Math.sqrt((1 + r) / (1 - r));
  const qa = sa * sa / va.length, qb = sb * sb / vb.length, se = Math.sqrt(qa + qb) * infl;
  const df = Math.max(2, (qa + qb) ** 2 / ((qa * qa) / Math.max(1, va.length - 1) + (qb * qb) / Math.max(1, vb.length - 1)) / (infl * infl));
  const d = mean(va) - mean(vb), t = t975(df);
  return { d, lo: d - t * se, hi: d + t * se, es: sb > 0 ? d / sb : null, now: mean(va), was: mean(vb), df };
}
// One experiment read as of `now`: its progress, how often the change was kept, and the verdict on the outcome.
function expRead(E, now = todayKey()) {
  return cached(`EXP${E.start}${E.c}${E.o}${E.n}${E.end || ''}${now}`, () => {
    const C = EXP_CHANGES[E.c], O = EXP_OUT[E.o], last = expLast(E);
    const ran = range(gapDays(E.start, now < last ? now : last) + 1, now < last ? now : last).filter(k => k >= E.start);
    // Days whose outcome can be seen already (a morning measure shows the day after).
    const seen = ran.filter(k => O.whole ? shift(k, O.lag) < now : shift(k, O.lag) <= now);
    const base = range(EXP_BASE, shift(E.start, -1)), B0 = expBaseline(E.o, E.start), f = B0.watch ? O.alt : O.f;
    const pts = days => days.map(k => { const v = f(shift(k, O.lag)); return v != null && Number.isFinite(v) ? [k, v] : null; }).filter(Boolean);
    const pa = pts(seen), pb = pts(base);
    // Weight trend: x in weeks from the start of each stretch.
    const wk = (p, k0) => p.map(([k, v]) => [gapDays(k0, k) / 7, v]);
    const ks = ran.map(k => C.kept(k, E.x)), yes = ks.filter(v => v === true).length, no = ks.filter(v => v === false).length;
    const done = now > last || !!E.end, need = O.slope ? EXP_WT : EXP_MIN;
    const out = { E, C, O, start: E.start, last, day: ran.length, of: E.n, done, kept: ks, yes, no, told: yes + no, nA: pa.length, nB: pb.length, need, watch: B0.watch };
    out.keptShare = out.told ? yes / out.told : null;
    out.lowKept = out.told >= 3 && out.keptShare < EXP_KEPT;
    // Too few: a trend also needs its weigh-ins to span a week or more.
    const span = p => p.length ? gapDays(p[0][0], p[p.length - 1][0]) : 0;
    const few = pa.length < need || pb.length < need || (O.slope && (span(pa) < 7 || span(pb) < 7));
    const R = few ? null : expCompare(O.slope ? wk(pa, E.start) : pa, O.slope ? wk(pb, base[0]) : pb, O.slope);
    if (!R) return Object.assign(out, { verdict: 'few' });
    Object.assign(out, R);
    const clear = R.lo > 0 || R.hi < 0;
    out.good = clear ? Math.sign(R.d) === O.better : null;
    out.verdict = !clear ? 'none' : done ? 'likely' : 'lean';
    const a = R.es == null ? null : Math.abs(R.es);
    out.size = a == null ? null : a < 0.2 ? 'tiny' : a < 0.5 ? 'small' : a < 0.8 ? 'moderate' : 'large';
    return out;
  });
}
// The effect in words: "3.1 bpm lower (1.2 to 5.0)"; a trend "0.21 kg a week faster down (0.05 to 0.37)".
function expEffect(R, ci = true) {
  if (R.d == null) return '';
  const O = R.O, f = v => O.u === 'steps' ? fmt(Math.abs(v)) : Math.abs(v).toFixed(O.dp), sg = v => (v > 0 ? '+' : v < 0 ? '−' : '±') + f(v), lo = Math.min(Math.abs(R.lo), Math.abs(R.hi)), hi = Math.max(Math.abs(R.lo), Math.abs(R.hi));
  const cross = R.lo < 0 && R.hi > 0;
  const dir = O.slope ? (R.d < 0 ? 'faster down' : 'slower down') : R.d < 0 ? 'lower' : 'higher';
  const unit = O.slope ? ' kg a week' : O.u === 'steps' ? ' steps' : ` ${O.u}`;
  return `${f(R.d)}${unit} ${dir}${ci ? ` (${cross ? `${sg(R.lo)} to ${sg(R.hi)}` : `${f(lo)} to ${f(hi)}`})` : ''}`;
}
// The verdict as one plain sentence: what it is, how big, and what it rests on.
function expWords(R) {
  const n = `${R.nA} days against ${R.nB} before`;
  if (R.verdict === 'few') {
    const side = R.nB < R.need ? `${plural(R.nB, 'baseline day')} of ${R.need}` : `${R.nA} of ${R.need} days so far`;
    return `${EXP_VERDICT.few}: ${side}.`;
  }
  if (R.verdict === 'none') return `${EXP_VERDICT.none}: ${expEffect(R)}, ${n}.`;
  const sz = R.size && R.size !== 'tiny' ? `${R.size} ` : '';
  if (R.verdict === 'lean') return `${EXP_VERDICT.lean} ${R.good ? 'better' : 'worse'}: ${expEffect(R)}. Wait for day ${R.of}.`;
  return `${EXP_VERDICT.likely}, ${sz}${R.good ? 'for the better' : 'for the worse'}: ${expEffect(R)}, ${n}.`;
}
// The experiment that facts.js reports: the one running, or the last one if it ended in the past fortnight.
function expNow(now = todayKey()) {
  const A = expActive(now) || expPast(now).find(E => gapDays(expLast(E), now) <= 14);
  return A ? expRead(A, now) : null;
}
// Starting and ending. One at a time, never without a baseline; a start is today, and x (the step target, the bedtime) is fixed now.
function expStart(c, o, n) {
  if (!EXP_CHANGES[c] || !EXP_OUT[o] || !EXP_DAYS.includes(n) || expActive() || !expBaseline(o).ok) return false;
  const k = todayKey(), x = EXP_CHANGES[c].x ? EXP_CHANGES[c].x() : null;
  S.exps[k] = Object.assign({ c, o, n }, x != null ? { x } : {});
  return true;
}
function expEnd(start, now = todayKey()) {
  const E = S.exps[start];
  if (!E || E.end) return false;
  // Ended on its first day: nothing to compare, so it goes (the caller offers Undo).
  if (start >= now) { delete S.exps[start]; return 'gone'; }
  E.end = shift(now, -1) < shift(start, E.n - 1) ? shift(now, -1) : shift(start, E.n - 1);
  return true;
}
// Loaded: this file ran to the end.
(self.LOADED ||= []).push('experiments.js');
