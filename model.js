'use strict';
// Everything the app concludes from your data. Each function says what it uses; the evidence
// behind each choice is in EVID (data.js) and is one tap away wherever the number is shown.

// Training days a week: the programme's while openGym is in use (it is what you train), else the days you gave on Profile.
// One figure, so the plan, the burn formula and the week's count never disagree.
function trainDays() { return typeof ogOn === 'function' && ogOn() && PROGRAMS[S.settings.prog] ? PROGRAMS[S.settings.prog].per : S.profile.days; }
function ageYears() { return (Date.now() - Date.parse(S.profile.dob)) / (365.25 * DAY); }

// ---------- food ----------
// Totals for a day or one meal. Carbs and fat are summed only over entries that know them (a maker that states just
// energy and protein, or an old entry); kn is the energy those entries cover, so a split is never shown as complete
// when part of the day is unknown.
function totals(key, meal) { return cached(`TT${key}${meal || ''}`, () => totalsOf(key, meal)); }
function totalsOf(key, meal) {
  const t = { k: 0, p: 0, fb: 0, c: 0, ft: 0, kn: 0, n: 0 };
  for (const e of S.food[key] || []) if (!meal || e.m === meal) {
    t.k += e.k * e.q; t.p += e.p * e.q; t.fb += e.fb * e.q; t.n++;
    if (e.c != null && e.ft != null) { t.c += e.c * e.q; t.ft += e.ft * e.q; t.kn += e.k * e.q; }
  }
  return t;
}
// Every built-in food as one shape: { id, n, u, k, p, c, ft, fb, cat, g (grams in one unit, if known), src, ref }.
// Home dishes carry src 'recipe' (an estimate from typical recipes); see data.js for the packaged and raw sources.
const FOODIDX = new Map();
for (const f of FOODS) FOODIDX.set(f[0], { id: f[0], n: f[1], u: f[2], k: f[3], p: f[4], c: f[5], ft: f[6], fb: f[7], cat: f[8], g: GRAMS[f[0]] || unitGrams(f[2]), src: 'recipe' });
for (const f of PANEL_FOODS) FOODIDX.set(f.id, f);
// "100 g", "50 g dry", "1 glass (250 ml)": the grams written in the unit itself.
function unitGrams(u) { const m = /(\d+(?:\.\d+)?)\s*(g|ml)\b/.exec(u || ''); return m ? +m[1] : null; }
function food(id) { return FOODIDX.get(id) || S.custom.find(x => x.id === id) || kiranaFood(id) || offFood(id) || wholeFood(id); }
function allFoods() { return [...FOODIDX.values()].concat(S.custom); }
// Energy that the macros themselves account for: 4 kcal/g protein and carbs, 9 fat, 2 fibre (FAO). A panel or an
// entry that disagrees with its own macros by more than about a fifth has a typo somewhere.
function atwater(f) { return f.c == null || f.ft == null ? null : 4 * f.p + 4 * f.c + 9 * f.ft + 2 * (f.fb || 0); }
function atwaterOff(f) { const a = atwater(f); return a == null || !f.k ? null : (f.k - a) / Math.max(f.k, a); }
// Entries logged before carbs and fat were kept: filled in from the food they came from, only where the stored
// energy and protein still match it exactly (so an entry from a food that has since changed is left alone).
function backfillMacros() {
  let n = 0;
  for (const list of Object.values(S.food)) for (const e of list) {
    if (e.c != null) continue;
    const f = FOODIDX.get(e.id);
    if (!f || f.c == null || f.k !== e.k || f.p !== e.p) continue;
    Object.assign(e, { c: f.c, ft: f.ft }); if (f.g && !e.g) e.g = f.g; if (f.src && !e.src) e.src = f.src; n++;
  }
  return n;
}
// One portion in words: "1½ × 1 katori · about 225 g", or "65 g" for something weighed by the gram.
function qtxt(q) { const w = Math.floor(q), f = { 25: '¼', 50: '½', 75: '¾' }[Math.round((q - w) * 100)]; return f && w < 10 && Math.abs((q - w) * 100 - Math.round((q - w) * 100)) < 1e-6 ? (w || '') + f : String(+q.toFixed(2)); }
function portion(e) {
  const g = e.g ? e.q * e.g : null;
  if (g != null && /^100 (g|ml)$/.test(e.u)) return `${Math.round(g)} ${e.u.slice(4)}`;
  const ml = / ml\b/.test(e.u) ? 'ml' : 'g', u = e.q === 1 ? e.u : /^1 [a-z]/i.test(e.u) ? e.u.slice(2) : e.u;
  return `${e.q === 1 && /^1 /.test(e.u) ? '' : `${qtxt(e.q)} × `}${u}${g != null && !/\(\d/.test(e.u) ? ` · about ${Math.round(g)} ${ml}` : g != null && e.q !== 1 ? ` · ${Math.round(g)} ${ml}` : ''}`;
}
const mealLogged = (k, m) => (S.food[k] || []).some(e => e.m === m), mealSkipped = (k, m) => !!S.skip?.[k]?.includes(m);
function mainMeals(k) { return MAIN_MEALS.filter(m => mealLogged(k, m)).length; }
// Main meals neither logged nor marked skipped: missing, not zero.
function mealsMissing(k) { return MAIN_MEALS.filter(m => !mealLogged(k, m) && !mealSkipped(k, m)); }
// The main meals you usually eat: logged on at least half of the days with food within four weeks either side of k
// (up to today), once there are 5 such days; before that, all three.
function usualMeals(k) {
  return cached('UM' + k, () => {
    const now = todayKey(), ds = range(57, shift(k, 28)).filter(d => d !== k && d <= now && S.food[d]);
    return ds.length < 5 ? MAIN_MEALS.slice() : MAIN_MEALS.filter(m => ds.filter(d => mealLogged(d, m)).length >= ds.length / 2);
  });
}
// A day counts toward the burn estimate only if it looks complete, unless you say otherwise. Complete: at least 1,000
// kcal, and every main meal logged or marked skipped, except that a past day may lack one meal you do not usually
// log (someone who skips breakfast need not say so daily). Today is never complete until each main meal is logged or
// skipped: a day with only lunch so far is partial, and a partial day would teach the burn that you eat little.
function isComplete(k) {
  // A day past the plausible total (sane.js) stays on Food but counts toward nothing, unless you said it is right.
  if (!dayKcalOk(k)) return false;
  if (S.full[k] != null) return S.full[k];
  return cached('IC' + k, () => {
    if (totals(k).k < 1000) return false;
    const miss = mealsMissing(k);
    if (!miss.length) return true;
    if (k >= todayKey()) return false;
    return miss.length === 1 && mainMeals(k) >= 2 && !usualMeals(k).includes(miss[0]);
  });
}

// ---------- weight ----------
// Weigh-ins more than GAP_DAYS apart are two stretches, not one: nothing is known about the weeks between, so no
// trend, slope or burn is drawn across them. The trend starts again from the first weigh-in after the gap.
const GAP_DAYS = 30;
// Follow my measured burn (You › Goal): the target uses your own burn once it rests on this many complete days and its 95%
// interval is narrower than the formula's own (sd in kcal). It fades out as weigh-ins stop, never drops at once: a week without
// the scale used to hand the target back to the textbook, and raise it.
const BURN_FOLLOW = { days: 14, sd: 300 };
function weightGaps() {
  return cached('wGaps', () => {
    const ks = Object.keys(S.weights).filter(k => sane('weights', S.weights[k])).sort(), out = [];
    for (let i = 1; i < ks.length; i++) { const d = gapDays(ks[i - 1], ks[i]); if (d > GAP_DAYS) out.push({ from: ks[i - 1], to: ks[i], days: d }); }
    return out;
  });
}
// The first weigh-in of the stretch that `end` falls in: where every trend and the burn model start.
function segStart(end = todayKey()) {
  const g = weightGaps().filter(x => x.to <= end).pop();
  return g ? g.to : null;
}
// Smoothed weight: scale readings swing 1–2 kg on water and gut contents alone.
function series() {
  return cached('series', () => {
    let t = null, prev = null;
    return Object.keys(S.weights).filter(k => sane('weights', S.weights[k])).sort().map(k => {
      const w = S.weights[k], gap = prev ? gapDays(prev, k) : 1;
      t = t == null || gap > GAP_DAYS ? w : t + (1 - Math.pow(0.9, gap)) * (w - t);
      prev = k;
      return { k, w, t };
    });
  });
}
function trendOn(k) { let t = null; for (const s of series()) { if (s.k <= k) t = s.t; else break; } return t; }
// kg per day over the last 21 days: Theil–Sen through the raw weigh-ins; null until there is enough.
function slope() {
  return cached('slope', () => {
    const from = [shift(todayKey(), -21), segStart() || ''].sort().pop();
    const pts = Object.keys(S.weights).filter(k => k >= from && sane('weights', S.weights[k])).map(k => [Date.parse(k + 'T12:00') / DAY, S.weights[k]]);
    if (pts.length < 6) return null;
    const xs = pts.map(p => p[0]);
    if (Math.max(...xs) - Math.min(...xs) < 10) return null;
    return theilSen(pts).m;
  });
}
// The same slope with its 95% interval, kg per day, for how sure a projected date is.
function slopeCI() {
  return cached('slopeCI', () => {
    const from = [shift(todayKey(), -21), segStart() || ''].sort().pop();
    const pts = Object.keys(S.weights).filter(k => k >= from && sane('weights', S.weights[k])).map(k => [Date.parse(k + 'T12:00') / DAY, S.weights[k]]);
    return pts.length >= 6 ? theilSenCI(pts) : null;
  });
}
// A weigh-in far from the trend is usually a typo or a heavy meal; ask before trusting it.
function weighCheck(k, v) {
  const t = trendOn(shift(k, -1)), last = series().filter(x => x.k < k).pop();
  // After a long gap there is no trend to be far from.
  if (t == null || gapDays(last.k, k) > GAP_DAYS) return null;
  const d = v - t;
  return Math.abs(d) > Math.max(2.5, t * 0.03) ? d : null;
}

// ---------- daily targets ----------
// The live figures move a little every day; the target you see is held for the week (settleTargets).
function liveTargets() {
  return cached('TL', () => {
    const p = S.profile, set = S.settings, ser = series(), wt = ser.length ? ser[ser.length - 1].t : p.w0;
    // Steps: the last week's days worn 10 h or more (or not known), once there are 4; else the last four weeks'.
    const s7 = stepRun(range(7)).vals, s28 = stepRun(range(28)).vals, st = s7.length >= WEAR_WEEK ? s7 : s28;
    const steps = st.length ? mean(st) : 2000;
    // Lifting sessions a week: what you actually did over the last four weeks once there is that much history,
    // otherwise the days you said you train.
    const firstLift = Object.keys(S.lifts).sort()[0], perWk = firstLift && gapDays(firstLift, todayKey()) >= 28 ? range(28).filter(liftedOn).length / 4 : trainDays();
    const F = formulaBurn(wt, steps, perWk), bmr = F.bmr, formula = F.tdee;
    // Your own burn, from the energy model (energy.js): the scale and the complete days of food, together.
    const full = range(21).filter(k => S.food[k] && isComplete(k));
    const intake = full.length ? mean(full.map(k => totals(k).k)) : null, sl = slope(), M = energyModel();
    const measured = M.E != null && M.conf !== 'calibrating' ? M.E : null;
    // "Follow my measured burn" (You › Targets): on, the target leans on your own burn once it is reliable (enough complete
    // days, and an interval still narrower than the formula's own, BURN_FOLLOW); off, it stays on the formula and the measured burn is only shown.
    const follow = set.followBurn !== 'off', reliable = measured != null && M.nI >= BURN_FOLLOW.days && M.sd <= BURN_FOLLOW.sd;
    // Lean on your data as its interval narrows: none at sd 300 kcal (the formula's own error), fully at sd 150. While
    // it is still narrowing, the data may pull the burn at most 25% from the formula: early weeks are noisy. Once the
    // model is that sure (sd ≤ 150) your own burn is used as measured; a figure below the formula is not wrong for
    // being low, and holding it would show one burn on Food and use another for the target.
    const trust = measured == null || !follow || !reliable ? 0 : clamp((300 - M.sd) / 150, 0, 1);
    const pulled = measured == null ? formula : trust >= 1 ? measured : clamp(measured, formula * 0.75, formula * 1.25);
    const held = measured != null && pulled !== measured;
    const tdee = formula + trust * (pulled - formula);
    const pace = PACE[set.pace][1], rho = rhoOf(wt, bodyFat().pct).rho;
    const deficit = Math.min(pace / 100 * wt * rho / 7, 0.25 * tdee);
    const live = Math.max(p.sex === 'm' ? 1600 : 1400, Math.round((tdee - deficit) / 50) * 50);
    const ref = 25 * (p.h / 100) ** 2, adj = wt > ref ? ref + 0.25 * (wt - ref) : wt, pf = set.protein === 'high' ? 2.0 : 1.6;
    const base = Math.round((steps + 1000) / 500) * 500;
    // The step target that follows you (stepPlan); the fixed rule it replaces is only the start until there are 7 days.
    const oldGoal = steps >= 8000 ? clamp(Math.round(steps / 500) * 500, 8000, 10000) : clamp(base, 3000, 8000), SP = stepPlan(oldGoal);
    return {
      wt, bmr, formula, tdee, perWk, measured, trust, held, follow, reliable, complete: full.length, intake, deficit, live, adj, slope: sl, steps, pf, rho, model: M, stepPlan: SP,
      liveProtein: Math.round(pf * adj / 5) * 5, perMeal: Math.round(0.4 * adj / 5) * 5,
      stepGoal: SP.t,
      bmi: wt / (p.h / 100) ** 2,
    };
  });
}
function targetSig() { const p = S.profile, s = S.settings; return [s.pace, s.protein, p.sex, p.dob, p.h, trainDays()].join('|'); }
function weekStart(k = todayKey()) { const d = new Date(k + 'T12:00'); return shift(k, -((d.getDay() + 6) % 7)); }
// Recalculated on Mondays; one update moves calories by 150 kcal at most. A changed profile or goal applies at once. A
// move is remembered with its reason (S.meta.tnote) so the app can say what changed and why (factOf('kcalNote')).
// Once in a week it moves early: when your own burn says the held target leaves under half the deficit you chose (SLACK).
const TARGET_STEP = 150, SLACK = 0.5;
function settleTargets() {
  const t = S.meta.tgt, sig = targetSig(), same = t && t.sig === sig, week = same && t.at >= weekStart();
  if (week && t.e) return false;
  const L = liveTargets(), slack = week && L.trust > 0 && L.live < t.k && L.tdee - t.k < L.deficit * SLACK;
  if (week && !slack) return false;
  const k = same ? Math.round(clamp(L.live, t.k - TARGET_STEP, t.k + TARGET_STEP) / 50) * 50 : L.live;
  S.meta.tgt = { k, p: L.liveProtein, at: todayKey(), sig, d: Math.round(L.tdee), ...(slack ? { e: 1 } : {}) };
  if (same && k !== t.k) {
    // Burn-led when your own burn is in the target and it moved the same way; otherwise the formula's steps and training.
    const dBurn = t.d != null ? L.tdee - t.d : 0, burn = L.trust > 0 && Math.sign(dBurn) === Math.sign(k - t.k) && Math.abs(dBurn) >= 25;
    S.meta.tnote = { from: t.k, to: k, at: todayKey(), why: burn ? 'burn' : 'steps', capped: Math.abs(L.live - t.k) > TARGET_STEP, seen: false };
  }
  save();
  return true;
}
function targets() {
  return cached('T', () => {
    const L = liveTargets(), t = S.meta.tgt, locked = !!t && t.sig === targetSig();
    const kcal = locked ? t.k : L.live, full = locked ? t.p : L.liveProtein, step = proteinStep(full), protein = step ? protAt(step.i, full) : full;
    return Object.assign({}, L, { kcal, protein, full, step, perMeal: step ? Math.min(L.perMeal, Math.round(protein / 3 / 5) * 5) : L.perMeal, locked, next: shift(weekStart(), 7), fibre: Math.max(30, Math.round(15 * kcal / 1000)) });
  });
}

// The burn the target is built on, named for what it is. Food and Insights show the measured burn; this says whether
// the target uses that same figure, the formula, a blend of the two, or the measured figure held near the formula.
function burnUsed(T = targets()) {
  const v = T.tdee, m = T.measured;
  if (m == null || !T.trust) return { v, label: 'Burn, formula', note: m == null ? '' : !T.follow ? `Your measured ${fmt(m)} is shown, not used: Follow my measured burn is off` : `Measured burn ${fmt(m)} is not sure enough yet to use` };
  if (T.held) return { v, label: 'Burn used', note: `Your measured ${fmt(m)} is held within 25% of the formula (${fmt(T.formula)}) until the model is surer` };
  if (T.trust >= 1) return { v, label: 'Burn, yours', note: '' };
  return { v, label: 'Burn, blended', note: `${Math.round(T.trust * 100)}% your measured ${fmt(m)}, the rest the formula ${fmt(T.formula)}` };
}

// ---------- the step target that follows you ----------
// Each day's goal is the 60th percentile of your own last nine days with a count (days the watch was off, or whose
// count looks broken, are left out: stepsOn): a day you already manage about four times in ten, so it is a small reach
// and never a leap. It moves with you, up and down, and only between days, never during one. It never passes STEP.ceil,
// where the benefit flattens (Paluch 2022). A fixed target you set yourself (You › Goal) replaces all of this.
const STEP = { min: 1000, ceil: 10000, days: 9, need: 7, at: 0.6 };
function stepGoalOn(k) {
  const v = stepRun(range(28, shift(k, -1))).vals.slice(-STEP.days);
  if (v.length < STEP.need) return null;
  return clamp(Math.round(v.sort((a, b) => a - b)[Math.ceil(STEP.at * v.length) - 1] / 100) * 100, STEP.min, STEP.ceil);
}
// { mode, t (the target), was (yesterday's, if there was one), n (the days it is read from) }.
function stepPlan(fallback) {
  const s = S.settings, k = todayKey(), n = Math.min(STEP.days, stepRun(range(28, shift(k, -1))).vals.length);
  if (s.stepMode === 'fixed' && s.stepFixed) return { mode: 'fixed', t: s.stepFixed, was: null, n };
  const t = stepGoalOn(k);
  return t == null ? { mode: 'start', t: fallback, was: null, n } : { mode: 'auto', t, was: stepGoalOn(shift(k, -1)), n };
}

// ---------- the protein target, a step at a time ----------
// Far below the full target, the full figure is one you miss every day. So it comes in three steps (half, seven tenths,
// all of it): you start on the first your complete days do not already reach, and move up one on a Monday once they
// average nine tenths of it. A step is never taken back. Off (You › Goal), it is the full target from the start.
const PROT = { steps: [0.5, 0.7, 1], days: 14, need: 5, met: 0.9 };
const protAt = (i, full) => Math.round(full * PROT.steps[i] / 5) * 5;
function proteinAvg() {
  const d = range(PROT.days, shift(todayKey(), -1)).filter(k => S.food[k] && isComplete(k));
  return { n: d.length, avg: d.length ? mean(d.map(k => totals(k).p)) : null };
}
// Run on every draw (cheap): sets the first step, and looks again each Monday.
function settleProtein() {
  const p = S.meta.pr, ws = weekStart();
  if (S.settings.proteinUp === 'off' || (p && p.at >= ws)) return false;
  const A = proteinAvg(), full = liveTargets().liveProtein, met = i => A.avg >= protAt(i, full) * PROT.met;
  if (A.n < PROT.need) return false;
  const first = PROT.steps.findIndex((x, i) => !met(i)), r = p ? Math.min(2, p.r + (met(p.r) ? 1 : 0)) : first < 0 ? 2 : first;
  S.meta.pr = { r, at: todayKey(), from: p ? p.r : r };
  save();
  return true;
}
// It went up in the last seven days.
const proteinRose = () => { const p = S.meta.pr; return S.settings.proteinUp !== 'off' && !!p && p.r > p.from && gapDays(p.at, todayKey()) < 7; };
// The step you are on, or null when the target is the whole one: { i (0 or 1), of, full }.
function proteinStep(full) {
  const p = S.meta.pr;
  return S.settings.proteinUp === 'off' || !p || p.r >= PROT.steps.length - 1 ? null : { i: p.r, of: PROT.steps.length, full };
}

// ---------- closing the protein gap ----------
// What is left of the day's protein, and three foods you can log at the next meal that would do most of it. The next
// meal is the first still to come that is neither logged nor marked skipped (a skipped main meal is not eaten, so it is
// never offered); the gap is shared over the meals left, at least 15 g and at most 40 g a meal (a meal's response to
// protein levels off, so more than that at once adds little: model.js, spread). Each food is sized to that share. Foods
// you log often come first; the rest are the Indian protein foods the app carries.
// The meal the hour belongs to: breakfast to 11, lunch to 15, a snack to 18, then dinner.
function nextMeal() { const h = new Date().getHours(); return h < 11 ? 'breakfast' : h < 15 ? 'lunch' : h < 18 ? 'snack' : 'dinner'; }
// Every different food logged in the last three weeks, newest first, with its numbers as you last logged it, so an
// edited entry or a quick add comes back exactly as it was.
function recentFoods() {
  return cached('recentFoods', () => {
    const seen = new Map();
    for (const k of Object.keys(S.food).sort().reverse().slice(0, 21)) for (const e of [...S.food[k]].reverse()) if (!seen.has(e.id)) seen.set(e.id, e);
    return [...seen.values()].slice(0, 40);
  });
}
// ---------- a meal as you usually have it ----------
// The foods logged at a meal on at least half of the days you logged it, over the last 14, each as you last had it. It
// needs 4 such days: before that a usual is a guess.
const USUAL_MEAL = { days: 14, need: 4, share: 0.5 };
function usualMeal(m, k = todayKey()) {
  return cached(`UL${m}${k}`, () => {
    const ds = range(USUAL_MEAL.days, shift(k, -1)).filter(d => mealLogged(d, m)), n = {}, last = {};
    if (ds.length < USUAL_MEAL.need) return null;
    for (const d of ds) {
      const day = {};
      for (const e of S.food[d]) if (e.m === m) day[e.id] = day[e.id] ? { ...day[e.id], q: day[e.id].q + e.q } : e;
      for (const id in day) { n[id] = (n[id] || 0) + 1; last[id] = day[id]; }
    }
    const items = Object.keys(n).sort().filter(id => n[id] >= ds.length * USUAL_MEAL.share).map(id => last[id]);
    return items.length ? { items, k: items.reduce((a, e) => a + e.k * e.q, 0) } : null;
  });
}
// How the chip that logs it reads: the food itself when there is one, otherwise how many.
function usualMealWord(U) {
  const e = U.items[0];
  return U.items.length > 1 ? `Your usual, ${U.items.length} foods` : `Usual ${e.n.replace(/ \(.*| \/.*/, '').toLowerCase()}${e.q === 1 ? '' : ` ×${qtxt(e.q)}`}`;
}
const PCLOSE = { min: 15, max: 40, done: 8 };
const CLOSERS = { dairy: ['paneer', 'amul_hp_paneer', 'curd', 'amul_dahi', 'greek', 'amul_hp_milk', 'amul_pbm', 'amul_pshake', 'epigamia'], egg: ['egg', 'omelette', 'egg_white_omelette'],
  legume: ['soya', 'soya_bhaji', 'moong_chilla', 'sprouts', 'usal', 'sattu', 'chana', 'tofu'], powder: ['whey'] };
const MEAL_ORDER = ['breakfast', 'lunch', 'snack', 'dinner'];
// A main meal marked skipped is not due, whatever the hour.
function mealDue(k, m = nextMeal()) { return !totals(k, m).n && !(MAIN_MEALS.includes(m) && mealSkipped(k, m)); }
function proteinClose(k = todayKey(), h = new Date().getHours()) {
  const T = targets(), t = totals(k), have = t.p, gap = Math.max(0, T.protein - have), want = Math.round(T.protein * clamp((h - 7) / 14, 0, 1));
  const out = { have: Math.round(have), target: T.protein, gap: Math.round(gap), want, behind: h >= 11 && Math.round(have) < want - 20, m: null, left: 0, share: 0, picks: [], kcalLeft: Math.round(T.kcal - t.k) };
  const order = MEAL_ORDER.slice(MEAL_ORDER.indexOf(nextMeal())), open = order.filter(m => !totals(k, m).n && !(MAIN_MEALS.includes(m) && mealSkipped(k, m)));
  out.m = open[0] || order.find(m => !(MAIN_MEALS.includes(m) && mealSkipped(k, m))) || null;
  out.left = Math.max(1, open.length);
  if (!out.m || gap <= PCLOSE.done) return out;
  const share = out.share = Math.round(Math.min(gap, clamp(gap / out.left, PCLOSE.min, PCLOSE.max)));
  const own = {}, kind = {};
  for (const m in S.freq) for (const id in S.freq[m]) own[id] = (own[id] || 0) + S.freq[m][id];
  for (const kd in CLOSERS) for (const id of CLOSERS[kd]) kind[id] = kd;
  const recent = new Set(recentFoods().map(e => e.id));
  // Foods you log often that are mostly protein are offered too, as their own kind.
  const pool = new Set(Object.keys(kind));
  for (const id of Object.keys(own).sort((a, b) => own[b] - own[a]).slice(0, 12)) { const f = food(id); if (f && f.cat !== 'quick' && f.p >= 8 && f.k && f.p * 4 / f.k >= 0.2) pool.add(id); }
  const cands = [];
  for (const id of pool) {
    const f = food(id);
    if (!f || !f.k || !(f.p > 0)) continue;
    let q = 1, best = 1e9;
    for (const x of [0.5, 1, 1.5, 2, 2.5, 3]) { const d = Math.abs(f.p * x - share); if (f.p * x >= 8 && d < best - 1e-9) { best = d; q = x; } }
    if (best === 1e9) continue;
    const p = f.p * q, kc = f.k * q, dens = p * 4 / kc, over = kc > Math.max(0, out.kcalLeft) + 150;
    const score = 1.5 * Math.log1p(own[id] || 0) + (recent.has(id) ? 0.5 : 0) + 2 * dens + (1 - Math.min(1, Math.abs(p - share) / share)) - (over ? 1.5 : 0);
    cands.push({ id, n: f.n.replace(/ \(.*| \/.*/, ''), kind: kind[id] || 'own', q, p: Math.round(p), k: Math.round(kc), score, own: own[id] || 0 });
  }
  cands.sort((a, b) => b.score - a.score);
  const used = new Set();
  for (const c of cands) {
    if (out.picks.length === 3) break;
    if (used.has(c.kind) && c.kind !== 'own') continue;
    used.add(c.kind); out.picks.push(c);
  }
  return out;
}

// ---------- heart: personal zones and calibration ----------
// Watch against strap, paired on the same mornings and the same workouts.
function calibration() {
  return cached('C', () => {
    const now = todayKey();
    const rest = Object.keys(S.hrv).filter(k => rhrBase(k) != null && gapDays(k, now) <= 180).map(k => [S.rhr[k], S.hrv[k].hr]);
    const ex = [];
    for (const k in S.cardio) for (const c of S.cardio[k]) { const p = c.t && S.pairs[c.t]; if (p && p.n >= 20) ex.push([p.a, c.avg]); }
    const R = agreement(rest), E = agreement(ex), L = exLine(ex);
    return { rest: R, ex: E, line: L, restOn: R.n >= 5, exOn: E.n >= 3, lineOn: !!L.on };
  });
}
// Wrist error grows with effort and arm movement (Bent 2020), so one fixed offset can be right at an easy pace and wrong
// in a hard one. Once there are 6 workouts worn with both, spread over at least 30 bpm of the strap's average, the
// watch is mapped to the strap by a straight line (least squares, strap on watch), with the residual error shown. A
// slope outside 0.6–1.4 means the pairs are not yet telling a line apart from noise, so the fixed offset stays.
const LINE_N = 6, LINE_SPAN = 30;
function exLine(pairs) {
  const n = pairs.length, ys = pairs.map(p => p[1]), span = n ? Math.max(...ys) - Math.min(...ys) : 0, out = { n, span };
  if (n < LINE_N || span < LINE_SPAN) return out;
  const f = linfit(pairs);
  if (!f) return out;
  const res = pairs.map(([x, y]) => y - (f.m * x + f.b)), se = Math.sqrt(res.reduce((a, r) => a + r * r, 0) / (n - 2));
  return Object.assign(out, { m: f.m, b: f.b, se, on: f.m >= 0.6 && f.m <= 1.4 });
}
// A watch workout reading on the strap's scale: the line once there is one, else the fixed offset, else as it is.
function watchFix(bpm, C = calibration()) { return C.lineOn ? C.line.m * bpm + C.line.b : C.exOn ? bpm - C.ex.bias : bpm; }
// One consistent resting-HR series. Until the watch is calibrated, mixing sources would show jumps that are
// only the change of device, so the source with more days in the last 4 weeks is used alone.
function rhrMode() {
  return cached('rhrMode', () => {
    if (calibration().restOn) return 'both';
    const d = range(28), strap = d.filter(k => S.hrv[k]).length, watch = d.filter(k => rhrBase(k) != null).length;
    return watch > strap ? 'watch' : 'strap';
  });
}
// For any conclusion: a value outside what a resting rate can be (rhrBase, sane.js) is left out, even one you confirmed.
// show: for drawing the day itself, where a confirmed value is kept (marked odd).
function restingHR(k, show = false) {
  const mode = rhrMode(), C = calibration();
  if (mode !== 'watch' && saneHrv(S.hrv[k]) && baseOk('hrvHr', S.hrv[k].hr)) return { v: S.hrv[k].hr, src: 'strap' };
  if (show && S.rhr[k] != null && !baseOk('rhr', S.rhr[k]) && S.ok?.rhr?.[k] === S.rhr[k]) return { v: S.rhr[k], src: 'watch', odd: true };
  // The watch's figure only from a day it was worn long enough to know your resting rate (or not known).
  if (mode !== 'strap' && rhrBase(k) != null && validDay(k) !== false) return mode === 'both' ? { v: S.rhr[k] - C.rest.bias, src: 'watch', adj: true } : { v: S.rhr[k], src: 'watch' };
  return null;
}
function hrProfile() {
  return cached('H', () => {
    const est = Math.round(208 - 0.7 * ageYears()), now = todayKey(), peaks = [];
    for (const k in S.cardio) if (gapDays(k, now) <= 365) for (const c of S.cardio[k]) if (c.max) peaks.push(c.max);
    const seen = peaks.length ? Math.max(...peaks) : null, useSeen = seen != null && seen > est;
    const strap = range(21).map(k => S.hrv[k]?.hr).filter(v => v && baseOk('hrvHr', v)), C = calibration();
    let rest = 70, restSrc = 'a default until there are 3 morning checks';
    if (strap.length >= 3) { rest = median(strap); restSrc = `median of ${strap.length} morning checks with the strap`; }
    else {
      const w = range(21).map(rhrBase).filter(v => v != null);
      if (w.length >= 3) { rest = median(w) - (C.restOn ? C.rest.bias : 0); restSrc = C.restOn ? 'from the watch, corrected to the strap' : 'from the watch'; }
    }
    rest = Math.round(rest);
    const max = useSeen ? seen : est;
    return { est, max, maxSrc: useSeen ? 'seen' : 'formula', rest, restSrc, restDefault: restSrc.startsWith('a default'), zones: [0.4, 0.6, 0.9].map(f => Math.round(rest + f * (max - rest))) };
  });
}
function zoneOf(bpm, H = hrProfile()) { return bpm < H.zones[0] ? 0 : bpm < H.zones[1] ? 1 : bpm < H.zones[2] ? 2 : 3; }

// ---------- HRV, the way the trials used it ----------
// Your usual range = baseline mean ± 0.5 SD of ln RMSSD; the 7-day rolling mean is what gets compared.
function hrvState(k = todayKey()) {
  return cached('V' + k, () => {
    const ln = d => Math.log(S.hrv[d].rmssd);
    const keys = Object.keys(S.hrv).filter(d => d <= k && gapDays(d, k) < 60 && saneHrv(S.hrv[d])).sort();
    const week = keys.filter(d => gapDays(d, k) < 7).map(ln), now = S.hrv[k] || null;
    let base = keys.filter(d => gapDays(d, k) >= 7).slice(-28).map(ln), provisional = false;
    if (base.length < 10) { base = keys.slice(-35).map(ln); provisional = true; }
    const out = { now, n: keys.length, week: week.length };
    if (base.length < 7) return Object.assign(out, { need: 7 - base.length });
    const m = mean(base), s = sd(base), swc = Math.max(0.5 * s, 0.03);
    const lo = m - swc, hi = m + swc, at = x => x < lo ? 'low' : x > hi ? 'high' : 'normal';
    Object.assign(out, { provisional, base: Math.exp(m), lo: Math.exp(lo), hi: Math.exp(hi), baseCv: s / m * 100 });
    if (now) out.day = at(Math.log(now.rmssd));
    if (week.length >= 3) { const r = mean(week); Object.assign(out, { roll: Math.exp(r), state: at(r), cv: week.length >= 4 ? sd(week) / r * 100 : null }); }
    // Morning heart rate from the same checks, this week against the baseline weeks: read with HRV, it tells the
    // common pattern (HRV down, heart rate up) from the less common one (both down).
    const hrOf = ds => ds.map(d => S.hrv[d].hr), bk = keys.filter(d => gapDays(d, k) >= 7).slice(-28), wk = keys.filter(d => gapDays(d, k) < 7);
    if (bk.length >= 7 && wk.length >= 3) out.hrDelta = mean(hrOf(wk)) - mean(hrOf(bk));
    return out;
  });
}
// ---------- what the watch measures overnight ----------
// The Bip's own overnight HRV and breathing rate, each against its own baseline: never mixed with the strap's
// morning check, which is a different measurement (asleep, wrist light, the watch's own algorithm, against two
// minutes lying awake with an ECG strap). Amazfit's overnight HRV has no published validation, so it can only
// ever turn the day to "listen to your body", never to "keep it easy", and only on days without a strap reading.
function nightly(field, k = todayKey(), log = false) {
  return cached(`N${field}${k}`, () => {
    const f = d => { const v = S.wx[d]?.[field]; return v == null ? null : log ? Math.log(v) : v; };
    const keys = Object.keys(S.wx).filter(d => d <= k && gapDays(d, k) < 45 && f(d) != null).sort();
    const week = keys.filter(d => gapDays(d, k) < 7).map(f), base = keys.filter(d => gapDays(d, k) >= 7).slice(-28).map(f);
    const back = x => log ? Math.exp(x) : x, out = { n: keys.length, now: S.wx[k]?.[field] ?? null };
    if (base.length < 10) return Object.assign(out, { need: 10 - base.length });
    const m = mean(base), s = sd(base);
    Object.assign(out, { base: back(m), sd: s, lo: back(m - Math.max(0.5 * s, log ? 0.03 : 0.2)), hi: back(m + Math.max(0.5 * s, log ? 0.03 : 0.2)) });
    if (week.length >= 3) { const r = mean(week); out.roll = back(r); out.state = r < m - Math.max(0.5 * s, log ? 0.03 : 0.2) ? 'low' : r > m + Math.max(0.5 * s, log ? 0.03 : 0.2) ? 'high' : 'normal'; }
    if (out.now != null) out.z = s ? ((log ? Math.log(out.now) : out.now) - m) / s : 0;
    return out;
  });
}
// Resting heart rate this week against the three weeks before.
function rhrTrend(k = todayKey()) {
  const vals = ks => ks.map(d => restingHR(d)?.v).filter(v => v != null);
  const now = vals(range(7, k)), base = vals(range(21, shift(k, -7)));
  return { now: now.length ? mean(now) : null, delta: now.length >= 3 && base.length >= 7 ? mean(now) - mean(base) : null, n: now.length };
}
// The strap counts as in use when it is connected now, a morning check was saved in the last 10 days, or it was paired
// in the last 10 days. Having paired it once is not enough: someone who wears a watch every day and the strap now and
// then is not asked for a strap check every morning, and the watch's own nights stand in for it.
const STRAP_DAYS = 10;
function strapInUse(k = todayKey()) {
  if (typeof HR !== 'undefined' && HR.conn === 'on') return true;
  if (S.meta.h9?.t && Date.now() - S.meta.h9.t < STRAP_DAYS * 864e5) return true;
  return Object.keys(S.hrv).some(d => d <= k && gapDays(d, k) < STRAP_DAYS);
}
// Whether the watch passes a kind of night data at all: Health Connect's last read saw some, or a night in the last
// 30 days carries it. Used to say "Zepp sends none" instead of asking for something that will never come.
function watchSends(kind, field) {
  if (S.meta.fresh?.k?.[kind]) return true;
  return Object.keys(S.wx).some(d => S.wx[d]?.[field] != null && gapDays(d, todayKey()) < 30);
}
// One verdict for the day from everything that bears on recovery. Each reason carries its weight and evidence.
// A night this short raises hunger the next day (EVID sleep), and costs the day's readiness a point.
const SHORT_NIGHT = 6;
function readiness(k = todayKey()) {
  return cached('R' + k, () => {
    const V = hrvState(k), R = rhrTrend(k), sl = sleepOn(k), why = [];
    if (V.state === 'low') why.push([3, `HRV 7-day average ${Math.round(V.roll)} ms, below ${RANGE} of ${Math.round(V.lo)}–${Math.round(V.hi)}${V.hrDelta == null ? '' : V.hrDelta >= 3 ? `, with morning heart rate ${sign(V.hrDelta)} bpm: the usual pattern of fatigue, illness, short sleep or alcohol` : `; morning heart rate is not raised (${sign(V.hrDelta)} bpm), so this is the weaker pattern`}`, 'hrv']);
    else if (V.day === 'low') {
      // Low with heart rate up on the same check is the strap's clearest single-morning sign of strain (strap-read.js),
      // so the day says so too; low alone is only a nudge.
      const H = ownRef(V.now.hr, Object.keys(S.hrv).filter(d => d < k).sort().slice(-30).map(d => S.hrv[d].hr));
      if (H.word === 'above') why.push([3, `This morning's HRV ${r1(V.now.rmssd)} ms is below ${RANGE} with heart rate up (${Math.round(V.now.hr)} bpm): the clearest single-morning sign of strain`, 'hrv']);
      else why.push([1, `This morning's HRV ${r1(V.now.rmssd)} ms is below ${RANGE}; the weekly average is still inside it`, 'hrv']);
    }
    if (R.delta != null && R.delta >= 5) why.push([2, `Resting heart rate ${sign(R.delta)} bpm above the previous three weeks`, 'rhr']);
    else if (R.delta != null && R.delta >= 3) why.push([1, `Resting heart rate ${sign(R.delta)} bpm above the previous three weeks`, 'rhr']);
    if (sl != null && sl < SHORT_NIGHT) why.push([1, `${r1(sl)} h of sleep last night`, 'sleep']);
    else { const n3 = range(3, k).map(sleepOn).filter(v => v != null); if (n3.length === 3 && mean(n3) < OK.sleepAvg) why.push([1, `${r1(mean(n3))} h of sleep a night over the last three`, 'sleep']); }
    const sx = S.sleepx[k], sh = sleepStats(28, shift(k, -1));
    const shr = sleepHrOn(k);
    if (shr && sh.hr && shr - sh.hr >= 4) why.push([1, `Sleeping heart rate ${Math.round(shr)}, ${Math.round(shr - sh.hr)} above your 4-week average`, 'rhr']);
    // The watch overnight: only when the strap has no verdict of its own this week. A low week weighs like resting heart
    // rate 5 bpm up; a single low night stays a nudge.
    const WH = nightly('hv', k, true), BR = nightly('br', k);
    if (!V.state && WH.state === 'low') {
      // Last night back at your usual or better: the week is still low, but it is turning, so it is only a nudge.
      const back = WH.z != null && WH.z >= 0;
      why.push([back ? 1 : 2, `The watch's overnight HRV, 7-day average ${Math.round(WH.roll)} ms, is below its own range of ${Math.round(WH.lo)}–${Math.round(WH.hi)}${back ? `, but last night was back to ${Math.round(WH.now)}` : ''}`, 'night']);
    }
    // A day without a morning check: last night stands in, read against the watch's own nights, and still only a nudge.
    else if (!V.now && WH.z != null && WH.z <= -1.5) why.push([1, `No morning check today, and the watch's overnight HRV last night (${Math.round(WH.now)} ms) is well below its usual ${Math.round(WH.base)}`, 'night']);
    // Breathing rate during sleep rises with fever and infection, often before you feel it (Natarajan 2020).
    if (BR.now != null && BR.base != null && BR.now - BR.base >= Math.max(1, 2 * BR.sd)) why.push([1, `Breathing rate in sleep ${r1(BR.now)} a minute, ${r1(BR.now - BR.base)} above your usual ${r1(BR.base)}`, 'night']);
    // Skin temperature in sleep raised above your own usual: like breathing rate, a nudge only (Smarr 2020).
    const SK = skinDev(k);
    if (SK?.up) why.push([1, `Skin temperature in sleep ${sign(SK.dev, 1)} °C from your usual`, 'night']);
    const score = why.reduce((a, w) => a + w[0], 0), known = !!(V.state || WH.state || R.delta != null); // a heart signal; sleep alone is no verdict
    const level = !known ? 'unknown' : score >= 3 ? 'easy' : score >= 1 ? 'care' : 'go';
    const src = { strap: !!V.now, week: !!V.state, night: sl != null || !!sx || !!S.wx[k] };
    return { level, why: why.sort((a, b) => b[0] - a[0]), V, R, WH, BR, src };
  });
}

// ---------- skin temperature in sleep ----------
// The wrist's temperature through the main sleep, as a change from your own usual: it rises with fever and infection,
// often before symptoms (Smarr 2020, Mason 2022). Wrist temperature is not body temperature, so it is only ever read
// against itself: one series per night (the absolute figure where the watch app gives one, otherwise its change from
// the device's baseline, never the two mixed), the four weeks before the last week as the usual, at least 14 nights,
// each with 2 or more readings inside the sleep and the watch worn through. Raised: 0.5 °C or more and 1.5 SD above.
const SK_BASE = 14, SK_UP = 0.5;
function skinOn(d, f) { const x = S.wx[d]; return x?.[f] != null && (x.skc || 0) >= 2 && nightWorn(d) !== false ? x[f] : null; }
function skinDev(d, ref = shift(d, -1)) {
  return cached(`SK${d}${ref}`, () => {
    const f = S.wx[d]?.sk != null ? 'sk' : S.wx[d]?.skd != null ? 'skd' : null, v = f ? skinOn(d, f) : null;
    if (v == null) return null;
    const base = range(28, shift(ref, -7)).map(x => skinOn(x, f)).filter(x => x != null);
    if (base.length < SK_BASE) return { v, need: SK_BASE - base.length };
    const m = mean(base), s = sd(base), dev = v - m;
    return { v, m, s, dev, up: dev >= Math.max(SK_UP, 1.5 * s) };
  });
}

// ---------- early illness ----------
// Resting heart rate clearly above your own usual AND HRV below your usual range, both on each of the last two
// nights, is the pattern wearables have seen a day or more before symptoms of infection (Mishra 2020: resting heart
// rate; Radin 2020: resting heart rate across a population; Hirten 2021: HRV). It is only a reason to take it easy,
// never a diagnosis, and it is only read when both signals have a baseline of their own: 14 values from the four
// weeks before the last week. Each signal is read against values from the same source only (strap with strap,
// watch with watch), and the watch's overnight HRV only from nights it was worn through.
const ILL_BASE = 14;
function illBase(vals) { return vals.length < ILL_BASE ? null : { m: mean(vals), s: sd(vals), n: vals.length }; }
function illRhr(d, ref) {
  const r = restingHR(d);
  if (!r) return null;
  const B = illBase(range(28, shift(ref, -7)).map(x => restingHR(x)).filter(x => x && x.src === r.src).map(x => x.v));
  if (!B) return { v: r.v, src: r.src, need: ILL_BASE - range(28, shift(ref, -7)).map(x => restingHR(x)).filter(x => x && x.src === r.src).length };
  const up = r.v - B.m >= Math.max(3, 1.5 * B.s);
  return { v: r.v, src: r.src, m: B.m, s: B.s, up };
}
function illHrv(d, ref) {
  const base = range(28, shift(ref, -7));
  const strap = () => { const B = illBase(base.filter(x => S.hrv[x]).map(x => Math.log(S.hrv[x].rmssd))); return B && S.hrv[d] ? [S.hrv[d].rmssd, B, 'strap'] : null; };
  const watch = () => {
    const ok = x => S.wx[x]?.hv != null && nightWorn(x) !== false, B = illBase(base.filter(ok).map(x => Math.log(S.wx[x].hv)));
    return B && ok(d) ? [S.wx[d].hv, B, 'watch'] : null;
  };
  const got = strap() || watch();
  if (!got) {
    const have = Math.max(base.filter(x => S.hrv[x]).length, base.filter(x => S.wx[x]?.hv != null && nightWorn(x) !== false).length);
    return { need: Math.max(0, ILL_BASE - have), none: !S.hrv[d] && !(S.wx[d]?.hv != null && nightWorn(d) !== false) };
  }
  const [v, B, src] = got, lo = Math.exp(B.m - B.s), hi = Math.exp(B.m + B.s);
  return { v, src, lo, hi, low: Math.log(v) < B.m - B.s };
}
function illness(k = todayKey()) {
  return cached('ILL' + k, () => {
    const ref = shift(k, -1), nights = [ref, k].map(d => ({ k: d, rhr: illRhr(d, ref), hrv: illHrv(d, ref), skin: skinDev(d, ref) }));
    const out = { on: false, nights, missing: [] };
    for (const n of nights) {
      const when = n.k === k ? 'last night' : 'the night before';
      if (!n.rhr) out.missing.push(`no resting heart rate for ${when}`);
      else if (n.rhr.need) out.missing.push(`resting heart rate needs ${plural(n.rhr.need, 'more day')} of baseline`);
      if (n.hrv?.need != null) out.missing.push(n.hrv.need ? `HRV needs ${plural(n.hrv.need, 'more night')} of baseline` : `no HRV for ${when}`);
    }
    out.missing = [...new Set(out.missing)];
    out.ready = !out.missing.length;
    out.on = out.ready && nights.every(n => n.rhr.up && n.hrv.low);
    // Skin temperature is not part of the rule; raised on both nights, it is one more reason shown with it.
    out.skinUp = nights.every(n => n.skin?.up);
    return out;
  });
}

// ---------- low blood oxygen in sleep ----------
// Repeated nights whose blood oxygen in sleep averages under about 92% are worth mentioning to a doctor (in healthy
// adults it stays around 95–98% through the night; a mean under 92% is uncommon without a breathing or lung problem).
// Wrist SpO2 is not medical grade: it reads several points off, and low with a loose strap, cold hands or lying on the
// arm, so one night means nothing. Read only from nights with at least 3 readings inside the main sleep and the watch
// worn through, over the last 14 days; said only with 5 such nights, and only when 3 or more of them are under 92%.
const O2_LOW = 92, O2_READS = 3, O2_NIGHTS = 5, O2_REPEAT = 3;
function spo2Nights(k = todayKey()) {
  return cached('O2' + k, () => {
    const days = range(14, k), nights = [], left = [];
    for (const d of days) {
      const x = S.wx[d];
      if (x?.o2n == null) continue;
      if ((x.o2c || 0) < O2_READS) left.push([d, `${plural(x.o2c || 0, 'reading')}`]);
      else if (nightWorn(d) === false) left.push([d, 'watch off during the night']);
      else nights.push({ k: d, v: x.o2n, n: x.o2c, lo: x.o2l ?? null });
    }
    const low = nights.filter(n => n.v < O2_LOW), ready = nights.length >= O2_NIGHTS;
    return { nights, low, left, ready, need: Math.max(0, O2_NIGHTS - nights.length), on: ready && low.length >= O2_REPEAT };
  });
}

// ---------- wear time ----------
// How long the watch was on the wrist each day. A day's steps, or a night's sleep, from a watch that spent half of it
// on the table is not that day; accelerometer studies count a day only at 10 hours worn and a week only with 4 such
// days, with non-wear as any hour or more with nothing recorded (Troiano 2008). Here "nothing" is no heart rate in a
// 5-minute bin (S.hrd, the last 45 days), or, for older days, the worn minutes a history file gave (wx.wm: a minute
// with a step or a heart rate). A day with neither is unknown: kept, never called valid.
const WEAR_H = 10, WEAR_WEEK = 4, NONWEAR_BINS = 12;
// Minutes worn in a day of 288 five-minute bins: all of it except runs of an hour or more without a reading.
function wornMin(bins, upTo = 288) {
  let off = 0, gap = 0;
  for (let i = 0; i <= upTo; i++) {
    if (i < upTo && !bins[i]) gap++;
    else { if (gap >= NONWEAR_BINS) off += gap; gap = 0; }
  }
  return (upTo - off) * 5;
}
function wear(k) {
  return cached('WR' + k, () => {
    const now = new Date(), today = k === todayKey(), upTo = today ? Math.floor((now.getHours() * 60 + now.getMinutes()) / 5) : 288;
    if (S.hrd[k]) return { min: wornMin(S.hrd[k], upTo), src: 'hr', today };
    const wm = S.wx[k]?.wm;
    return wm != null ? { min: wm, src: 'file', today } : null;
  });
}
// true: worn 10 h or more. false: worn less (today only once the day is over). null: not known.
function validDay(k) {
  const w = wear(k);
  if (!w) return null;
  return w.min >= WEAR_H * 60 ? true : w.today ? null : false;
}
// The day's steps for any trend or model: none from a day the watch was worn under 10 h. A count you typed stands.
// A count far below the walks the watch itself recorded (stepsLow) is left out too, and listed in Data checks.
// A day counted by the phone, not the watch, does not depend on the watch being worn.
function stepsOn(k) { const v = S.steps[k]; return v == null || !sane('steps', v) ? null : S.manual.steps[k] ? v : (validDay(k) !== false || stepsByOther(k)) && stepsLow(k) == null ? v : null; }
function stepsByOther(k) { const by = S.stb[k], w = wornWatch(); return !!by && !!w && by[w] !== S.steps[k] && Object.values(by).includes(S.steps[k]); }
// ---------- sources: which app is the watch, and which source each metric comes from ----------
// Health Connect names the apps that wrote data by package; the app shows a friendly name, and an id it does not know
// (a long opaque string) as "another app". Known apps only: never a guess from the id itself.
const APP_NAMES = { Zepp: 'Zepp', Gadgetbridge: 'Gadgetbridge', FitbitMobile: 'Fitbit', Fitbit: 'Fitbit', 'Google Fit': 'Google Fit', Fitness: 'Google Fit',
  'Samsung Health': 'Samsung Health', Shealth: 'Samsung Health', 'Mi Fitness': 'Mi Fitness', 'Polar Flow': 'Polar Flow', Polarflow: 'Polar Flow',
  'Health Connect': 'Health Connect', Healthdata: 'Health Connect', openGym: 'openGym', Connectmobile: 'Garmin Connect', 'Garmin Connect': 'Garmin Connect' };
const WATCH_APPS = ['Zepp', 'Gadgetbridge', 'Mi Fitness', 'Polar Flow', 'Garmin Connect', 'Fitbit', 'Samsung Health'];
function appLabel(x) {
  if (!x) return 'another app';
  if (APP_NAMES[x]) return APP_NAMES[x];
  if (srcKey(x) === THIS_PHONE) return THIS_PHONE;
  // A plain word or two (an app named after itself) reads as it is; anything with digits or past 20 letters is an id.
  return /^[A-Za-z][A-Za-z ]{1,19}$/.test(x) ? x : 'another app';
}
// The watch you wear: the app that supplies your sleep and heart rate, not whichever app wrote last. A phone app can
// write steps, or nothing, and still have written most recently. Falls back to the watch app Health Connect named,
// then to the app behind most watch workouts.
const WORN_KINDS = ['sleep', 'heart', 'resting', 'hrv', 'spo2', 'breathing', 'exercise'];
function wornWatch() {
  return cached('wornWatch', () => {
    const F = S.meta.fresh, n = {};
    for (const kd of WORN_KINDS) { const a = appLabel(F?.k?.[kd]?.src); if (WATCH_APPS.includes(a)) n[a] = (n[a] || 0) + 1; }
    const best = Object.keys(n).sort((a, b) => n[b] - n[a])[0];
    if (best) return best;
    const ex = {};
    for (const k of range(60)) for (const e of S.ex[k] || []) { const a = appLabel(e.src); if (WATCH_APPS.includes(a)) ex[a] = (ex[a] || 0) + 1; }
    const exb = Object.keys(ex).sort((a, b) => ex[b] - ex[a])[0];
    if (exb) return exb;
    const w = appLabel(F?.watch);
    return WATCH_APPS.includes(w) ? w : null;
  });
}
// Every app that passed data, in friendly names, the watch first.
function dataApps() {
  const w = wornWatch(), names = [...new Set((S.meta.fresh?.apps || []).map(appLabel))];
  return w ? [w, ...names.filter(x => x !== w)] : names;
}
// The sources that gave steps on any day in the last 90, for the choice in Data sources.
function stepSources() {
  const n = {};
  for (const k of range(90)) for (const a of Object.keys(S.stb[k] || {})) n[a] = (n[a] || 0) + 1;
  return Object.keys(n).sort((a, b) => n[b] - n[a]);
}
// Implausibly few steps for what the watch itself saw that day: walks, runs and hikes it recorded (at least 50 steps a
// minute walking, 120 running), and minutes at 100 steps a minute or more. Only with enough of that evidence to
// expect 1,000 steps or more, and only when the count is under half of it. Today is read only against what has
// already happened. Returns the steps expected, or null when the count is plausible.
const STEP_RATE = { Walk: 50, Hike: 50, Run: 120 };
function stepsExpected(k) {
  let e = 0;
  for (const x of S.ex[k] || []) { const r = STEP_RATE[x.k]; if (r) e += r * (x.e - x.s) / 6e4; }
  const bm = S.wx[k]?.bm;
  if (bm) e = Math.max(e, 100 * bm);
  return e;
}
function stepsLow(k, v = S.steps[k]) {
  if (v == null) return null;
  const e = stepsExpected(k);
  return e >= 1000 && v < 0.5 * e ? Math.round(e) : null;
}
// The day's steps from its sources ({ app: steps }): the one you chose, else the watch you wear, else the most any one
// source counted. Never a sum: two sources count the same steps. A source that plainly undercounts (stepsLow) gives
// way to one that does not. So does a watch that another source clearly outcounts: two counters worn by one person see
// the same steps, so one that has many more saw walks the other missed (the watch off, or the hand still on a rail or
// a trolley).
const STEP_MISS = { times: 1.5, more: 1000 };
function stepPick(k, by = S.stb[k], fallback = null) {
  if (!by || !Object.keys(by).length) return fallback;
  const pref = S.settings.stepSrc;
  if (pref && pref !== 'auto' && by[pref] != null) return by[pref];
  const w = wornWatch(), order = Object.keys(by).sort((a, b) => by[b] - by[a]);
  const first = w && by[w] != null ? w : order[0];
  if (stepsLow(k, by[first]) != null) { const better = order.find(a => stepsLow(k, by[a]) == null); if (better) return by[better]; }
  const top = by[order[0]];
  return top >= STEP_MISS.times * by[first] && top - by[first] >= STEP_MISS.more ? top : by[first];
}
// After the choice changes: every synced day takes its steps from the chosen source again. Typed days stand.
function stepsRepick() {
  let n = 0;
  for (const k of Object.keys(S.stb)) {
    if (S.manual.steps[k] || S.gone?.steps?.[k]) continue;
    const v = stepPick(k);
    if (v != null && v !== S.steps[k]) { S.steps[k] = v; n++; }
  }
  return n;
}
// A run of days read for steps: the values that count, and how many were left out for wear.
function stepRun(days) {
  const vals = [], out = [];
  for (const k of days) if (S.steps[k] != null) { const v = stepsOn(k); if (v == null) out.push(k); else vals.push(v); }
  return { vals, out, valid: days.filter(k => S.steps[k] != null && validDay(k) === true).length };
}
// Was the watch on through the night? A gap of an hour or more without heart rate inside the sleep window means the
// "sleep" may be a watch lying still; the night is then left out. Unknown (no 5-minute data for it) keeps the night.
function nightWorn(k) {
  return cached('NW' + k, () => {
    const x = S.sleepx[k];
    if (!x || x.on == null) return null;
    const len = x.off != null && x.off > x.on ? x.off - x.on : x.bed || x.d + x.l + x.r + x.w;
    if (!len) return null;
    const a = S.hrd[shift(k, -1)], b = S.hrd[k];
    let gap = 0, worst = 0;
    for (let m = Math.floor(x.on / 5) * 5; m < x.on + len; m += 5) {
      const bins = m < 0 ? a : b, i = m < 0 ? 288 + m / 5 : m / 5;
      if (!bins || i < 0 || i >= 288) return null;
      gap = bins[i] ? 0 : gap + 1; worst = Math.max(worst, gap);
    }
    return worst < NONWEAR_BINS;
  });
}
// The night's sleep for any conclusion: none from a night the watch was off for an hour or more. Typed sleep stands.
function sleepOn(k) { const v = S.sleep[k]; return v == null || !sane('sleep', v) ? null : S.manual.sleep[k] || nightWorn(k) !== false ? v : null; }
// Heart rate asleep, only from a night the watch was on through.
function sleepHrOn(k) { return nightWorn(k) === false ? null : S.sleepx[k]?.hr ?? null; }
// Days and nights left out for wear in a run of days, in words: "3 days left out: watch worn under 10 h".
function wearNote(days, nights = false) {
  const d = days.filter(k => S.steps[k] != null && stepsOn(k) == null).length, n = nights ? days.filter(k => S.sleep[k] != null && sleepOn(k) == null).length : 0;
  return [d ? `${plural(d, 'day')} left out: watch worn under ${WEAR_H} h` : '', n ? `${plural(n, 'night')} left out: watch off during it` : ''].filter(Boolean).join('; ');
}

// ---------- sleep ----------
function midpoint(k) {
  if (nightWorn(k) === false && !S.manual.sleep[k]) return null;
  const x = S.sleepx[k];
  if (!x || x.on == null) return null;
  return x.on + (x.bed || x.d + x.l + x.r + x.w || (S.sleep[k] || 0) * 60) / 2;
}
// Every sleep conclusion rests on how long and when: total sleep and timing, which watches measure reasonably. Stages
// (deep, light, REM) agree with a sleep lab only moderately (de Zambotti 2019; Chinoy 2021), so nothing here reads them;
// they are drawn on the screens as description only.
function sleepStats(n = 14, end = todayKey()) {
  return cached(`L${n}${end}`, () => {
    const ks = range(n, end).filter(k => sleepOn(k) != null), X = ks.map(k => S.sleepx[k]).filter(Boolean);
    const mids = ks.map(midpoint).filter(v => v != null), ons = X.map(x => x.on).filter(v => v != null);
    const hrs = ks.map(k => sleepHrOn(k)).filter(Boolean);
    return {
      n: ks.length, avg: ks.length ? mean(ks.map(sleepOn)) : null, out: range(n, end).filter(k => S.sleep[k] != null && sleepOn(k) == null).length,
      mid: mids.length >= 3 ? mean(mids) : null,
      midSd: mids.length >= 5 ? sd(mids) : null, onSd: ons.length >= 5 ? sd(ons) : null,
      hr: hrs.length >= 3 ? mean(hrs) : null,
    };
  });
}

// ---------- activity ----------
const STRENGTH = /strength|weight|lift|calisthenics|crossfit/i, CALM = /yoga|stretch|breath|pilates|meditat/i;
function overlapMs(a0, a1, b0, b1) { return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0)); }
// Strap sessions and watch workouts for a day. A watch workout recorded alongside a strap session is dropped:
// the strap is the better instrument. Watch heart rate is put on the strap's scale once there are 3 paired workouts
// (a fixed offset), or by a line through effort once there are 6 spread over 30 bpm (watchFix).
function sessions(k) {
  return cached('X' + k, () => {
    const H = hrProfile(), C = calibration(), fix = C.lineOn || C.exOn;
    const strap = (S.cardio[k] || []).map((c, i) => Object.assign({ src: c.m ? 'manual' : 'strap', i, kind: (KINDS.find(x => x[0] === c.kind) || KINDS[KINDS.length - 1])[1], t: c.t, dur: c.dur, avg: c.avg ?? null, max: c.max ?? null, z: c.z, eff: c.eff },
      c.m ? { load: null, noLoad: 'typed, no heart rate' } : c.tr ? trimpOf(c.tr.filter(Boolean).map(b => [b, 5]), H) : { load: null, noLoad: 'no heart-rate trace kept' }));
    // One session sent by two watch apps (Zepp and Gadgetbridge, or the watch and openGym) is counted once: of any two
    // overlapping by more than half, the one with more heart rate is kept. The other stays stored, only not counted.
    const exs = (S.ex[k] || []).slice().sort((a, b) => (b.og ? 1e9 : 0) + b.h.length - ((a.og ? 1e9 : 0) + a.h.length)), kept = [];
    for (const w of exs) if (!kept.some(x => overlapMs(x.s, x.e, w.s, w.e) > 0.5 * Math.min(x.e - x.s, w.e - w.s))) kept.push(w);
    const watch = kept.filter(w => !strap.some(c => c.t && overlapMs(c.t, c.t + c.dur * 1000, w.s, w.e) > 0.5 * Math.min(c.dur * 1000, w.e - w.s))).map(w => {
      const z = [0, 0, 0, 0], d = (w.e - w.s) / 1000;
      let sum = 0, secs = 0, max = 0;
      for (const [b, s] of w.h) { const c = watchFix(b, C); z[zoneOf(c, H)] += s; sum += c * s; secs += s; max = Math.max(max, c); }
      const noHr = secs < 60;
      if (noHr && !STRENGTH.test(w.k) && !CALM.test(w.k)) z[1] = d;   // a deliberate workout with no heart rate counts as moderate
      // Load from the watch only once its workout heart rate is on the strap's scale.
      const L = noHr ? { load: null, noLoad: 'no heart rate' } : !fix ? { load: null, noLoad: 'watch not yet matched to the strap' } : trimpOf(w.h.map(([b, s]) => [watchFix(b, C), s]), H);
      return Object.assign({ src: 'watch', kind: w.og ? w.ti || 'openGym workout' : w.k, app: w.src, og: !!w.og, t: w.s, dur: d, avg: secs ? sum / secs : null, max: max || null, z, noHr, corrected: fix && !noHr, strength: w.og || STRENGTH.test(w.k) }, L);
    });
    return [...strap, ...watch].sort((a, b) => (a.t || 0) - (b.t || 0));
  });
}
// ---------- heart-rate drift ----------
// At a steady pace heart rate creeps up as you warm and dry out (EVID drift); less creep on the same session is a sign of
// better endurance. Read over the same minutes every time, 5 to 20, the second half against the first, so a longer
// session does not look worse. Held back when the strap lost contact for over a fifth of either half, or when the pace
// changed (the minutes spread over more than 15 bpm). The trace holds one figure every 5 seconds, 0 for no contact.
const DRIFT = { from: 60, mid: 150, to: 240, ok: 0.8, spread: 15, need: 3, last: 5, same: 1 };
function driftOf(c) {
  const tr = c.tr;
  if (c.m || !tr || tr.length < DRIFT.to) return null;
  const a = tr.slice(DRIFT.from, DRIFT.mid).filter(Boolean), b = tr.slice(DRIFT.mid, DRIFT.to).filter(Boolean);
  if (Math.min(a.length, b.length) < (DRIFT.mid - DRIFT.from) * DRIFT.ok) return null;
  const mins = [];
  for (let i = DRIFT.from; i < DRIFT.to; i += 12) { const x = tr.slice(i, i + 12).filter(Boolean); if (x.length) mins.push(mean(x)); }
  if (Math.max(...mins) - Math.min(...mins) > DRIFT.spread) return null;
  return { d: (mean(b) / mean(a) - 1) * 100, hr: mean(a.concat(b)) };
}
// Every steady strap session's drift, newest first; and one read against the ones of its own kind before it.
function drifts() {
  return cached('DR', () => {
    const out = [];
    for (const k of Object.keys(S.cardio).sort().reverse()) for (const c of S.cardio[k].slice().reverse()) { const D = driftOf(c); if (D) out.push({ k, t: c.t, kind: c.kind || 'cardio', ...D }); }
    return out;
  });
}
function driftRead(t) {
  const all = drifts(), i = all.findIndex(x => x.t === t);
  if (i < 0) return null;
  const x = all[i], before = all.slice(i + 1).filter(y => y.kind === x.kind).slice(0, DRIFT.last), was = before.length >= DRIFT.need ? median(before.map(y => y.d)) : null;
  return { ...x, n: before.length, was, word: was == null ? null : x.d <= was - DRIFT.same ? 'less' : x.d >= was + DRIFT.same ? 'more' : 'same' };
}
// What it says, in a sentence: against your own earlier ones, or how many it still needs.
function driftWords(D) {
  const kind = (KINDS.find(x => x[0] === D.kind) || KINDS[KINDS.length - 1])[1].toLowerCase();
  if (D.was == null) return `${plural(DRIFT.need - D.n, 'more steady session')} of the same kind (${kind}) and it is read against your own.`;
  const u = `your usual ${sign(D.was, 1)}%`;
  return D.word === 'less' ? `Less than ${u}: a sign of better endurance.` : D.word === 'more' ? `More than ${u}. Heat, a short night or little water do this too.` : `Like ${u}.`;
}
// The heart rate the watch saw during a lifting day's session: the openGym workout Health Connect has for that day,
// or failing that any strength workout the watch recorded.
function liftHr(k) {
  const ss = sessions(k).filter(x => x.src === 'watch' && x.strength && !x.noHr);
  const L = S.lifts[k], near = L?.t0 ? ss.find(x => overlapMs(x.t, x.t + x.dur * 1000, L.t0, L.t1 || L.t0 + 36e5) > 0) : null;
  return near || ss.find(x => x.og) || ss[0] || null;
}
function liftedOn(k) { return !!S.lifts[k] || sessions(k).some(s => s.strength); }
// WHO: moderate minutes plus twice the vigorous, and muscle-strengthening days.
function activityWeek(end = todayKey()) {
  return cached('A' + end, () => {
    let mod = 0, vig = 0, n = 0;
    for (const k of range(7, end)) for (const s of sessions(k)) { mod += s.z[1] / 60; vig += (s.z[2] + s.z[3]) / 60; n++; }
    return { mod, vig, who: mod + 2 * vig, n, strengthDays: range(7, end).filter(liftedOn).length };
  });
}
// ---------- training load ----------
// Edwards' zone TRIMP (1993), from Banister's training impulse (1991): minutes in each tenth of maximum heart rate from
// 50% up, times 1 to 5. Only from heart rate that is really there: the strap's trace, or the watch's once it is on the
// strap's scale; a session without either is left out and named, never guessed.
function trimpOf(hist, H = hrProfile()) {
  const z = [0, 0, 0, 0, 0];
  for (const [b, s] of hist) { const f = b / H.max; if (f >= 0.5) z[Math.min(4, Math.floor((f - 0.5) * 10 + 1e-9))] += s / 60; }
  return { load: z.reduce((a, m, i) => a + m * (i + 1), 0), ez: z };
}
// The last 7 days against the usual week of the last 28, and Foster's monotony (1998: the week's mean daily load over
// its SD) as context. Not the acute:chronic ratio as an injury risk: that reading does not hold up (Impellizzeri 2020).
function trainingLoad(end = todayKey()) {
  return cached('TL' + end, () => {
    const days = range(28, end), daily = {}, out = [];
    for (const k of days) {
      daily[k] = 0;
      for (const s of sessions(k)) { if (s.load != null) daily[k] += s.load; else if (s.dur >= 600) out.push({ k, why: s.noLoad, kind: s.kind }); }
    }
    // Lifting logged with no timed session behind it has no heart rate at all.
    for (const k of days) if (S.lifts[k] && !sessions(k).some(s => s.strength)) out.push({ k, why: 'no heart rate', kind: 'Lifting' });
    const wk = range(7, end), loads = wk.map(k => daily[k]), week = loads.reduce((a, b) => a + b, 0);
    const n7 = wk.reduce((a, k) => a + sessions(k).filter(s => s.load != null).length, 0);
    // The usual week only once there are four weeks of training records to take it from.
    const first = [S.cardio, S.ex, S.lifts].map(o => Object.keys(o).filter(k => k <= end).sort()[0]).filter(Boolean).sort()[0];
    const span = first ? gapDays(first, end) + 1 : 0, usual = span >= 28 ? days.reduce((a, k) => a + daily[k], 0) / 4 : null;
    const m = mean(loads), s = sd(loads), mono = n7 >= 2 && s > 0 ? m / s : null;
    return { week, usual, n7, mono, span, daily, out: out.filter(o => wk.includes(o.k)), out28: out.length };
  });
}
// ---------- energy ledger ----------
function energy() {
  const T = targets(), M = T.model, full = range(21).filter(k => S.food[k] && isComplete(k));
  const delta = T.slope == null ? null : T.slope * T.rho, implied = M.E != null && M.conf !== 'calibrating' ? M.E : null;
  const watch = range(21).map(k => S.wx[k]?.tk).filter(v => v != null);
  return { n: full.length, intake: T.intake, delta, implied, sd: M.sd, gap: implied == null ? null : (implied - T.formula) / T.formula * 100, watch: watch.length >= 7 ? mean(watch) : null, M };
}

// ---------- body: where the trend is heading ----------
function projection() {
  return cached('P', () => {
    const p = S.profile, T = targets(), cut = p.sex === 'm' ? 90 : 80;
    const pts = [[p.w0, p.waist0], ...Object.keys(S.waist).sort().map(k => [trendOn(k), S.waist[k]]).filter(x => x[0] != null)];
    const spread = Math.max(...pts.map(x => x[0])) - Math.min(...pts.map(x => x[0]));
    const fit = pts.length >= 3 && spread >= 2 ? linfit(pts) : null, perKg = fit && fit.m > 0.2 && fit.m < 3 ? fit.m : null;
    const waistNow = S.waist[Object.keys(S.waist).sort().pop()] ?? null, rate = T.slope == null ? null : T.slope * 7;
    const h2 = (p.h / 100) ** 2, goals = [];
    const next = Math.floor(T.wt / 5) * 5; if (T.wt - next >= 0.5) goals.push([`${next} kg`, next]);
    if (perKg && waistNow != null && waistNow > cut) goals.push([`Waist ${cut} cm`, T.wt - (waistNow - cut) / perKg]);
    for (const b of [25, 23]) if (T.bmi > b) goals.push([`BMI ${b}`, b * h2]);
    const items = goals.filter(g => g[1] < T.wt).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([label, kg]) => {
      const weeks = rate != null && rate < -0.05 ? (T.wt - kg) / -rate : null, CI = slopeCI();
      // The range: the faster and slower ends of the slope's interval. A slow end that is not falling has no date.
      const wFast = CI && CI.lo < -0.05 / 7 ? (T.wt - kg) / (-CI.lo * 7) : null, wSlow = CI && CI.hi < -0.05 / 7 ? (T.wt - kg) / (-CI.hi * 7) : null;
      const at = w => w != null && w < 260 ? shift(todayKey(), Math.round(w * 7)) : null;
      return { label, kg, togo: T.wt - kg, weeks, date: at(weeks), early: weeks != null ? at(wFast) : null, late: weeks != null ? at(wSlow) : null, open: weeks != null && wSlow == null };
    });
    return { perKg, n: pts.length, rate, waistNow, cut, items };
  });
}

// Loaded: this file ran to the end.
(self.LOADED ||= []).push('model.js');
