'use strict';
// The week in review: Monday to Sunday against the week before, each figure with the days it rests on, and a change
// called real only when it is clear of the day-to-day spread (Welch's 95% interval on the daily values). Then one
// thing for the next week, the largest gap against an evidence-based target. On Today from Sunday evening through
// Monday until it is read; any week from Insights › Week.
//
// Nothing is filled in: a figure with too few days says how many it has instead of a number, and a day the watch
// was not worn, or a food day not marked complete, is not counted as a zero.

// The Sunday that ends the week to review: today from 17:00 on a Sunday, otherwise the Sunday before.
function weekEnd(now = new Date()) {
  const d = new Date(now), dow = d.getDay();
  if (dow === 0 && d.getHours() >= 17) return dk(d);
  d.setDate(d.getDate() - (dow === 0 ? 7 : dow));
  return dk(d);
}
const WK_NEED = 4;   // days a week needs for a daily average
function weekRows(end) {
  return cached('WK' + end, () => {
    const T = targets(), cur = range(7, end), prev = range(7, shift(end, -7)), kgw = T.wt;
    const vals = (days, f) => days.map(f).filter(v => v != null && Number.isFinite(v));
    const row = (key, label, f, o = {}) => {
      const a = vals(cur, f), b = vals(prev, f), need = o.need ?? WK_NEED;
      const now = a.length >= need ? mean(a) : null, was = b.length >= need ? mean(b) : null;
      const C = now != null && was != null ? wvCompare(a, b) : null;
      return Object.assign({ key, label, now, was, n: a.length, need, C }, o);
    };
    const full = k => S.food[k] && isComplete(k);
    const rows = [
      row('kcal', 'Calories', k => full(k) ? totals(k).k : null, { unit: 'kcal', target: T.kcal, d: 0, better: 'near', why: 'logging' }),
      row('protein', 'Protein', k => full(k) ? totals(k).p : null, { unit: 'g', target: T.protein, d: 0, better: 'up', why: 'protein' }),
      row('fibre', 'Fibre', k => full(k) ? totals(k).fb : null, { unit: 'g', target: T.fibre, d: 0, better: 'up', why: 'fibre' }),
      row('steps', 'Steps', k => S.steps[k] ?? null, { unit: '', target: T.stepGoal, d: 0, better: 'up', why: 'steps' }),
      row('sleep', 'Sleep', sleepOn, { unit: 'h', target: OK.sleep, d: 1, better: 'up', why: 'sleepdur' }),
      row('rhr', 'Resting heart rate', k => restingHR(k)?.v ?? null, { unit: 'bpm', d: 0, better: 'down', why: 'rhr' }),
      row('hrv', 'Morning HRV', k => S.hrv[k] ? Math.log(S.hrv[k].rmssd) : null, { unit: 'ms', d: 0, better: 'up', why: 'hrv', need: 3, ln: true }),
    ];
    // Weight: the smoothed trend at each Sunday, not an average of raw weigh-ins.
    const t1 = trendOn(end), t0 = trendOn(shift(end, -7)), wn = cur.filter(k => S.weights[k] != null).length;
    const W = { key: 'weight', label: 'Weight trend', unit: 'kg', n: wn, need: 3, now: wn >= 3 ? t1 : null, was: t0, d: 1, why: 'trend' };
    if (W.now != null && t0 != null) { W.change = t1 - t0; W.pct = W.change / kgw * 100; }
    // Training: sessions done against the plan's days.
    const lifts = cur.filter(k => S.lifts[k]).length, liftsB = prev.filter(k => S.lifts[k]).length, A = activityWeek(end), Ab = activityWeek(shift(end, -7));
    const L = { key: 'train', label: 'Training', lifts, liftsB, per: prog()?.per || null, who: A.who, whoB: Ab.who, why: 'zones' };
    // The HRV row reads the strap's way: the week's mean ln RMSSD against your usual range.
    const V = hrvState(end);
    return { end, rows, W, L, V, foodDays: cur.filter(full).length };
  });
}
// One focus for the next week: the first of these that the data shows, in order of what moves the outcome most.
function weekFocus(R) {
  const g = k => R.rows.find(r => r.key === k), T = targets();
  const p = g('protein'), sl = g('sleep'), st = g('steps'), kc = g('kcal');
  if (R.foodDays < 4) return { t: 'Log four complete days', b: `Only ${plural(R.foodDays, 'day')} marked complete; your burn is learned from complete days.`, why: 'logging' };
  if (p.now != null && p.now < T.protein * OK.share) return { t: `Protein to ${T.protein} g`, b: `You averaged ${Math.round(p.now)} g. About ${T.perMeal} g at each main meal gets there.`, why: 'protein' };
  // Enough protein in the day, but not at each meal: the refinement, with foods from your own log.
  const PM = proteinMeals(R.end, 7);
  if (PM.tot >= 9 && PM.pct < 50 && PM.short) return { t: `${PM.target} g protein at ${PM.short.label.toLowerCase()}`, b: `${PM.hit} of ${PM.tot} main meals reached ${PM.target} g this week; ${PM.short.label.toLowerCase()} the least often (${PM.short.hit} of ${PM.short.logged}), about ${Math.round(PM.short.gap)} g short.${PM.fix.length ? ` From your own foods: ${fixText(PM.fix)}.` : ''}`, why: 'spread' };
  if (sl.now != null && sl.now < OK.sleepAvg) return { t: 'Sleep at least 7 hours', b: `You averaged ${r1(sl.now)} h.`, why: 'sleep' };
  if (kc.now != null && kc.now > T.kcal * (1 + OK.kcal)) return { t: `Calories to ${fmt(T.kcal)}`, b: `You averaged ${fmt(kc.now)} kcal on complete days, ${fmt(kc.now - T.kcal)} over.`, why: 'kcal' };
  if (st.now != null && st.now < T.stepGoal * OK.steps) return { t: `Steps to ${fmt(T.stepGoal)}`, b: `You averaged ${fmt(st.now)}.`, why: 'steps' };
  if (R.L.per && R.L.lifts < R.L.per) return { t: `All ${R.L.per} sessions`, b: `${R.L.lifts} of ${R.L.per} done.`, why: 'lift' };
  return { t: 'Keep it as it is', b: 'Every target was met or close. Change nothing for a week.', why: 'rate' };
}
function weekVal(r, v) {
  if (v == null) return DASH;
  const x = r.ln ? Math.exp(v) : v;
  return `${r.d ? r1(x) : fmt(x)}${r.unit && r.unit !== '' ? ` <i>${r.unit}</i>` : ''}`;
}
// A change in words: real only when its 95% interval excludes zero, otherwise "about the same".
function weekChange(r) {
  if (r.now == null || r.was == null) return '';
  const C = r.C;
  if (!C || !C.clear) return '<span class="wkchg same">about the same</span>';
  const d = r.ln ? Math.exp(r.now) - Math.exp(r.was) : C.d, good = r.better === 'up' ? d > 0 : r.better === 'down' ? d < 0 : r.target ? Math.abs(r.now - r.target) < Math.abs(r.was - r.target) : null;
  return `<span class="wkchg ${good == null ? '' : good ? 'good' : 'bad'}">${sign(d, r.d || 0)} ${r.unit === 'kcal' ? '' : r.unit}</span>`;
}
function wkCard(end = weekEnd()) {
  const R = weekRows(end), F = weekFocus(R), start = shift(end, -6);
  const lbl = k => dateLabel(k, { day: 'numeric', month: 'short' });
  // Each figure a tile, three to a row: the label, the week's value, and its change (or how many days it still needs).
  const tile = (label, v, c, muted) => `<div class="wkt ${muted ? 'muted' : ''}"><span class="wkl">${label}</span><b class="num">${v}</b>${c || ''}</div>`;
  const SHORT = { 'Resting heart rate': 'Resting HR', 'Weight trend': 'Weight', 'Morning HRV': 'HRV' }, lb = r => why(r.why, SHORT[r.label] || r.label);
  const tr = r => r.now == null ? tile(lb(r), DASH, `<span class="wkchg same">${r.n} of ${r.need} days</span>`, true) : tile(lb(r), weekVal(r, r.now), weekChange(r));
  const W = R.W, V = R.V;
  const wline = W.now == null ? `<span class="sub">${W.n} weigh-ins; needs 3</span>` : `${r1(W.now)} <i>kg</i>`;
  const wchg = W.change == null ? '' : `<span class="wkchg ${Math.abs(W.pct) <= 1 && W.change <= 0.05 ? 'good' : W.change > 0.3 ? 'bad' : ''}">${sign(W.change, 1)} kg · ${sign(W.pct, 1)}%</span>`;
  const hrvNote = V.state ? `HRV week ${V.state === 'normal' ? 'inside' : V.state === 'low' ? 'below' : 'above'} ${RANGE} (${Math.round(V.lo)}–${Math.round(V.hi)} ms).` : '';
  const head = `<div class="eyebrow">Week ${lbl(start)} – ${lbl(end)}</div><div class="mh"><h2>The week in numbers</h2>${why('week', 'How')}</div>`;
  const table = `<div class="wk">
    ${W.now == null ? tile(lb(W), DASH, `<span class="wkchg same">${W.n} weigh-ins; needs 3</span>`, true) : tile(lb(W), wline, wchg)}
    ${R.rows.map(tr).join('')}
    ${tile(why('lift', 'Lifting'), `${R.L.lifts}${R.L.per ? ` <i>of ${R.L.per}</i>` : ''}`, `<span class="wkchg same">${R.L.liftsB} the week before</span>`)}
    ${tile(why('zones', 'Active min'), Math.round(R.L.who), `<span class="wkchg ${R.L.who >= 150 ? 'good' : ''}">WHO: 150</span>`)}</div>`;
  const foot = hrvNote ? `<p class="sub small">${hrvNote}</p>` : '';
  const focus = `<div class="wkfocus"><span class="eyebrow">Next week</span><b>${F.t}</b><p class="sub">${F.b} ${why(F.why, 'Why')}</p></div>`;
  return `<section class="block wkrev">${head}${table}${focus}${foot}<div class="rowb"><button class="ghost" data-act="wkshare" data-v="${end}">Share this week</button></div></section>`;
}
// The week in three cards, for Today: what moved (a change clear of the day-to-day spread), what held, and the one
// focus; the whole week is a tap away on the focus card's heading. Built from weekRows and weekFocus, the same facts as Insights › Week, so the two never differ.
function weekReview(end = weekEnd()) {
  const R = weekRows(end), F = weekFocus(R), W = R.W;
  const name = r => ({ 'Resting heart rate': 'Resting HR', 'Weight trend': 'Weight', 'Morning HRV': 'HRV' })[r.label] || r.label;
  const val = r => weekVal(r, r.now).replace(/<[^>]*>/g, '');
  const moved = [], held = [];
  if (W.change != null) (Math.abs(W.change) >= 0.2 ? moved : held).push({ t: `Weight ${sign(W.change, 1)} kg`, good: W.change <= 0.05 });
  for (const r of R.rows) {
    if (r.now == null) continue;
    if (r.C?.clear) {
      const d = r.ln ? Math.exp(r.now) - Math.exp(r.was) : r.C.d, good = r.better === 'up' ? d > 0 : r.better === 'down' ? d < 0 : r.target ? Math.abs(r.now - r.target) < Math.abs(r.was - r.target) : null;
      moved.push({ t: `${name(r)} ${sign(d, r.d || 0)}${r.unit && r.unit !== 'kcal' ? ' ' + r.unit : ''}`, good });
    } else if (r.was != null) held.push({ t: `${name(r)} ${val(r)}` });
  }
  const list = a => `<ul class="wkrl">${a.slice(0, 3).map(x => `<li class="${x.good == null ? '' : x.good ? 'good' : 'bad'}">${esc(x.t)}</li>`).join('')}</ul>`;
  return [
    { k: 'moved', h: 'What moved', body: moved.length ? list(moved) : '<p class="sub">Nothing past day-to-day wobble.</p>' },
    { k: 'held', h: 'What held', body: held.length ? list(held.slice(0, 2)) : `<p class="sub">Too few days to say.</p>` },
    { k: 'focus', h: `Next week: ${F.t}`, body: '', why: F.why },
  ];
}
// On Today, at the top, from Sunday 17:00 through the week after, until it is marked done: the review as three cards to
// swipe, with buttons to step through them (swiping is never the only way) and one to put it away.
function weekDue() {
  const end = weekEnd();
  if (S.meta.wk === end || gapDays(end, todayKey()) > 6) return '';
  if (Object.keys(S.food).length + Object.keys(S.steps).length < 5) return '';
  const C = weekReview(end), lbl = k => dateLabel(k, { day: 'numeric', month: 'short' });
  return `<section class="wkrv" aria-roledescription="carousel" aria-label="Your week, ${lbl(shift(end, -6))} to ${lbl(end)}">
    <div class="wkrv-track" id="wkrv" tabindex="0">${C.map((c, i) => `<article class="card wkrv-c wkrv-${c.k}" aria-roledescription="slide" aria-label="${i + 1} of 3">` +
      `<h2>${c.k === 'focus' ? `<a href="#review-week" data-act="wkopen" data-v="${end}">${esc(c.h)}</a>` : esc(c.h)}</h2>${c.body}${c.why ? why(c.why, 'Why') : ''}</article>`).join('')}</div>
    <div class="wkrv-nav"><button class="nav" data-act="wkrv" data-d="-1" aria-label="Previous card">${ic('back')}</button>` +
      `<span class="deckdots" aria-hidden="true">${C.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('')}</span>` +
      `<button class="nav fwd" data-act="wkrv" data-d="1" aria-label="Next card">${ic('back')}</button>` +
      `<span class="wkrv-end"><button class="nav wkrv-x" data-act="wkopen" data-v="${end}" data-stay="1" aria-label="Done with this week" title="Done">${ic('check')}</button></span></div></section>`;
}
// The dots follow the card in view, however it got there.
function wkrvDots(t) {
  const i = Math.round(t.scrollLeft / Math.max(1, t.clientWidth));
  t.parentElement.querySelectorAll('.deckdots i').forEach((d, j) => d.classList.toggle('on', j === i));
}
document.addEventListener('scroll', e => { if (e.target?.id === 'wkrv') wkrvDots(e.target); }, true);
function weekText(end) {
  const R = weekRows(end), F = weekFocus(R), W = R.W;
  const lines = [`Week ${dateLabel(shift(end, -6), { day: 'numeric', month: 'short' })} – ${dateLabel(end, { day: 'numeric', month: 'short' })}`];
  if (W.now != null) lines.push(`Weight trend ${r1(W.now)} kg${W.change != null ? ` (${sign(W.change, 1)} kg)` : ''}`);
  for (const r of R.rows) lines.push(`${r.label}: ${r.now == null ? `not enough days (${r.n})` : `${(r.ln ? Math.exp(r.now) : r.now).toFixed(r.d || 0)} ${r.unit}`.trim()}`);
  lines.push(`Lifting ${R.L.lifts}${R.L.per ? ` of ${R.L.per}` : ''} · active minutes ${Math.round(R.L.who)}`);
  const M = targets().model;
  if (M.E != null) lines.push(`Burn learned from intake and weight: ${fmt(M.E)} ± ${fmt(1.96 * M.sd)} kcal a day (95%)`);
  lines.push(`Next week: ${F.t}`);
  return lines.join('\n');
}
function weekAct(a, el) {
  if (a === 'wkopen') { WKV.end = null; S.meta.wk = el.dataset.v; save(); if (el.dataset.stay) { render(); return true; } return false; }
  if (a === 'wkrv') { const t = $('#wkrv'); if (t) { t.scrollBy({ left: +el.dataset.d * t.clientWidth, behavior: motionOK() ? 'smooth' : 'auto' }); buzz('tick'); } return true; }
  if (a === 'wkshare') { shareText('My week', weekText(el.dataset.v)); return true; }
  if (a === 'wkprev' || a === 'wknext') { WKV.end = shift(WKV.end || weekEnd(), a === 'wkprev' ? -7 : 7); if (WKV.end > weekEnd()) WKV.end = weekEnd(); buzz('tick'); render(); return true; }
  return false;
}
// Insights › Week: any past week, stepped back and forth.
const WKV = { end: null };
function weekPart() {
  const end = WKV.end || weekEnd(), last = end >= weekEnd();
  return `<div class="wknav"><button class="nav" data-act="wkprev" aria-label="Week before">${ic('back')}</button><span>${dateLabel(shift(end, -6), { day: 'numeric', month: 'short' })} – ${dateLabel(end, { day: 'numeric', month: 'short', year: 'numeric' })}</span><button class="nav fwd" data-act="wknext" aria-label="Week after" ${last ? 'disabled' : ''}>${ic('back')}</button></div>${wkCard(end)}`;
}
// Loaded: this file ran to the end.
(self.LOADED ||= []).push('week.js');
