'use strict';
// Plausibility: what one body and one day can hold. A broken import, a scale that lost its user or a typo can write a
// 248 kg weigh-in, 98,765 steps or a 47,000 kcal plate; believed, one such value turns the burn negative and the trend
// into fiction. So every value is checked against what is physiologically possible before any figure uses it.
//
// Nothing is thrown away. A value that fails is moved, as it was, from its series into S.held, where the models never
// read it, and listed under You › Data checks with two answers: "It's right, use it" (kept in S.ok so it is never held
// again) or "Delete it". hold() runs on every load and import (sanitize) and on every save, so no write path (typing,
// a backup, Health Connect, a watch export, Halftone, openGym) can skip it. The readers in model.js check the bounds a
// second time, so a figure cannot be built from an implausible value even between a write and its save.

// Bounds per signal. Wide enough for real people at the edges (a 33 bpm athlete, a 14 h night after illness), narrow
// enough that a unit or sync error falls outside.
const SANE = {
  weights: [30, 300], waist: [45, 200], steps: [1, 60000], sleep: [1.5, 14], rhr: [33, 110],
  rmssd: [6, 200], hrvHr: [30, 120], bf: [3, 60], height: [120, 230], age: [13, 100],
};
// Weigh-ins: more than this far from the median of the others within ±10 days is a different person or a typo. Real
// change is far slower: ~1 kg a week at most outside water swings of 1–2 kg.
const WEIGH_JUMP = { kg: 3.5, share: 0.04, days: 10, near: 3 };
// Food: one entry above 2,500 kcal or 6 portions is asked about when typed; above 6,000 kcal or 20 portions it is
// held. A day above 10,000 kcal is kept on Food but left out of the burn and every average.
const FOOD_SANE = { ask: 2500, askQ: 6, item: 6000, q: 20, day: 10000 };
// The burn the model may report: at most 6,000 kcal (expedition level), and at least 0.8 × the resting rate. Bed rest
// runs about 1.1 × BMR; the burn here is what your log implies, and logs under-read by 10–30%, so a little below 1.1
// is honest, while below 0.8 the log or the scale is missing something.
const BURN_SANE = { bmr: 0.8, hi: 6000 }, RATE_SANE = 2.5;   // kg a week the weight trend can move
const RATE_MIN = 3;   // weigh-ins in 14 days before that trend is given a rate
const HELD = ['weights', 'waist', 'steps', 'sleep', 'rhr', 'hrv', 'food'];

// What may enter a baseline ("your usual"), the trend or a model: narrower than what may be stored. A value you
// confirmed with "It's right, use it" stays on screen as it is, but one implausible for its kind never sets your
// usual: a resting heart rate above 100 is tachycardia or a watch reading while you moved, not your resting rate.
const BASE_SANE = { rhr: [33, 100], hrvHr: [30, 100] };
function baseOk(s, v) { const b = BASE_SANE[s]; return sane(s, v) && (!b || (v >= b[0] && v <= b[1])); }
// The watch's resting heart rate for a day, only where it may enter a baseline.
function rhrBase(k) { const v = S.rhr[k]; return v != null && baseOk('rhr', v) ? v : null; }
function sane(s, v) { const b = SANE[s]; return typeof v === 'number' && Number.isFinite(v) && (!b || (v >= b[0] && v <= b[1])); }
function saneHrv(x) { return !!x && sane('rmssd', x.rmssd) && sane('hrvHr', x.hr); }
function saneItem(e) { return e.q <= FOOD_SANE.q && e.k * e.q <= FOOD_SANE.item; }
// Asked before an entry is added: "Is this right?"
function askItem(k, q) { return k * q > FOOD_SANE.ask || q > FOOD_SANE.askQ; }

// Weigh-ins that sit far from the others around them. `w` is the series without anything already held.
function weighOdd(w, ok = {}) {
  const ks = Object.keys(w).sort(), n = ks.map(dayNum), out = [];
  for (let i = 0; i < ks.length; i++) {
    if (ok[ks[i]] === w[ks[i]]) continue;
    const near = [];
    for (let j = i - 1; j >= 0 && n[i] - n[j] <= WEIGH_JUMP.days; j--) near.push(w[ks[j]]);
    for (let j = i + 1; j < ks.length && n[j] - n[i] <= WEIGH_JUMP.days; j++) near.push(w[ks[j]]);
    if (near.length < WEIGH_JUMP.near) continue;
    const m = median(near);
    if (Math.abs(w[ks[i]] - m) > Math.max(WEIGH_JUMP.kg, m * WEIGH_JUMP.share)) out.push(ks[i]);
  }
  return out;
}

// Moves every implausible value of `st` into st.held (unless st.ok says it is right). Returns how many moved.
function hold(st) {
  st.held ||= {}; st.ok ||= {};
  for (const s of HELD) { st.held[s] ||= {}; st.ok[s] ||= {}; }
  let n = 0;
  const put = (s, k, v) => { st.held[s][k] = v; n++; };
  for (const s of ['weights', 'waist', 'steps', 'sleep', 'rhr']) {
    const o = st[s] || {}, ok = st.ok[s];
    for (const k of Object.keys(o)) if (ok[k] !== o[k] && !sane(s, o[k])) { put(s, k, o[k]); delete o[k]; }
  }
  if (st.weights) for (const k of weighOdd(st.weights, st.ok.weights)) { put('weights', k, st.weights[k]); delete st.weights[k]; }
  for (const k of Object.keys(st.hrv || {})) if (st.ok.hrv[k] !== st.hrv[k].rmssd && !saneHrv(st.hrv[k])) { put('hrv', k, st.hrv[k]); delete st.hrv[k]; }
  for (const k of Object.keys(st.food || {})) {
    if (st.ok.food[k]) continue;
    const bad = st.food[k].filter(e => !saneItem(e));
    if (!bad.length) continue;
    st.held.food[k] = (st.held.food[k] || []).concat(bad).slice(-80); n += bad.length;
    st.food[k] = st.food[k].filter(saneItem);
    if (!st.food[k].length) delete st.food[k];
  }
  for (const s of HELD) { const ks = Object.keys(st.held[s]).sort(); for (const k of ks.slice(0, Math.max(0, ks.length - 400))) delete st.held[s][k]; }
  return n;
}
// A day's food counts toward the burn and the averages only under the day cap, unless you said it is right.
// S.ok.food: 1 = held entries put back, 2 = the day's total said to be right as well.
function dayKcalOk(k) { return totals(k).k <= FOOD_SANE.day || S.ok?.food?.[k] === 2; }

// Everything held, newest first, for Data checks: [{ s, k, v (the value as stored), t (in words) }].
const HELD_WORD = { weights: 'Weigh-in', waist: 'Waist', steps: 'Steps', sleep: 'Sleep', rhr: 'Resting HR', hrv: 'Morning check', food: 'Food' };
function heldList() {
  const out = [], H = S.held || {};
  const w = { weights: v => `${kg(v)} kg`, waist: v => `${r1(v)} cm`, steps: v => `${fmt(v)} steps`, sleep: v => `${r1(v)} h`, rhr: v => `${Math.round(v)} bpm`,
    hrv: v => `${r1(v.rmssd)} ms · ${Math.round(v.hr)} bpm`, food: a => `${plural(a.length, 'entry', 'entries')}, ${fmt(a.reduce((x, e) => x + e.k * e.q, 0))} kcal` };
  for (const s of HELD) for (const k of Object.keys(H[s] || {})) out.push({ s, k, v: H[s][k], t: w[s](H[s][k]) });
  // Days kept on Food but left out of the burn.
  for (const k of Object.keys(S.food)) if (!dayKcalOk(k)) out.push({ s: 'day', k, v: null, t: `${fmt(totals(k).k)} kcal in the day` });
  return out.sort((a, b) => a.k < b.k ? 1 : a.k > b.k ? -1 : 0);
}
// "It's right, use it": back into its series, and never held again at this value.
function heldUse(s, k) {
  if (s === 'day') { S.ok.food[k] = 2; return; }
  const v = S.held[s]?.[k];
  if (v === undefined) return;
  if (s === 'food') { S.food[k] = (S.food[k] || []).concat(v); S.ok.food[k] ||= 1; }
  else if (s === 'hrv') { S.hrv[k] = v; S.ok.hrv[k] = v.rmssd; }
  else { S[s][k] = v; S.ok[s][k] = v; }
  delete S.held[s][k];
}
// "Delete it": gone for good, and a later sync from the watch or Health Connect does not bring it back.
function heldDrop(s, k) {
  if (S.held[s]?.[k] === undefined) return;
  delete S.held[s][k];
  if (S.gone?.[s]) S.gone[s][k] = 1;
  delete S.manual?.[s]?.[k];
}
// Loaded: this file ran to the end.
(self.LOADED ||= []).push('sane.js');
