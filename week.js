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
      row('steps', 'Steps', k => stepsOn(k), { unit: '', target: T.stepGoal, d: 0, better: 'up', why: 'steps' }),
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
    const L = { key: 'train', label: 'Training', lifts, liftsB, per: ogOn() ? prog()?.per || null : null, who: A.who, whoB: Ab.who, why: 'zones' };
    // The HRV row reads the strap's way: the week's mean ln RMSSD against your usual range.
    const V = hrvState(end);
    return { end, rows, W, L, V, foodDays: cur.filter(full).length };
  });
}
// One focus for the next week: the first of these that the data shows, in order of what moves the outcome most.
function weekFocus(R) {
  const g = k => R.rows.find(r => r.key === k), T = targets();
  const p = g('protein'), sl = g('sleep'), st = g('steps'), kc = g('kcal');
  if (R.foodDays < 4) return { t: 'Log four complete days', b: `${R.foodDays ? `Only ${plural(R.foodDays, 'day')}` : 'No day was'} marked complete; your burn is learned from complete days.`, why: 'logging' };
  if (p.now != null && p.now < T.protein * OK.share) return { t: `Protein to ${T.protein} g`, b: `You averaged ${Math.round(p.now)} g. About ${T.perMeal} g at each main meal gets there.`, why: 'protein' };
  // Enough protein in the day, but not at each meal: the refinement, with foods from your own log.
  const PM = proteinMeals(R.end, 7);
  if (!T.step && PM.tot >= 9 && PM.pct < 50 && PM.short) return { t: `${PM.target} g protein at ${PM.short.label.toLowerCase()}`, b: `${PM.hit} of ${PM.tot} main meals reached ${PM.target} g this week; ${PM.short.label.toLowerCase()} the least often (${PM.short.hit} of ${PM.short.logged}), about ${Math.round(PM.short.gap)} g short.${PM.fix.length ? ` From your own foods: ${fixText(PM.fix)}.` : ''}`, why: 'spread' };
  if (sl.now != null && sl.now < OK.sleepAvg) return { t: 'Sleep at least 7 hours', b: `You averaged ${r1(sl.now)} h.`, why: 'sleep' };
  if (kc.now != null && kc.now > T.kcal * (1 + OK.kcal)) return { t: `Calories to ${fmt(T.kcal)}`, b: `You averaged ${fmt(kc.now)} kcal on complete days, ${fmt(kc.now - T.kcal)} over.`, why: 'kcal' };
  if (st.now != null && st.now < T.stepGoal * OK.steps) return { t: `Steps to ${fmt(T.stepGoal)}`, b: `You averaged ${fmt(st.now)}.`, why: 'steps' };
  if (R.L.per && R.L.lifts < R.L.per) return { t: `All ${R.L.per} sessions`, b: `${R.L.lifts} of ${R.L.per} done.`, why: 'lift' };
  return { t: 'Keep it as it is', b: 'Every target was met or close. Change nothing for a week.', why: 'rate' };
}
// A week's figure as its number and its unit ("66", "g"), and drawn with the unit in small type.
function weekValParts(r, v) {
  if (v == null) return [DASH, ''];
  const x = r.ln ? Math.exp(v) : v;
  return [String(r.d ? r1(x) : fmt(x)), r.unit || ''];
}
function weekVal(r, v) { const [n, u] = weekValParts(r, v); return `${n}${u ? ` <i>${u}</i>` : ''}`; }
// A change in words: real only when its 95% interval excludes zero, otherwise "about the same". As its words and its
// colour ('good', 'bad', 'same' or none), or null when there is no week before to compare with.
function weekChangeData(r) {
  if (r.now == null || r.was == null) return null;
  const C = r.C;
  if (!C || !C.clear) return { t: 'about the same', cls: 'same' };
  const d = r.ln ? Math.exp(r.now) - Math.exp(r.was) : C.d, good = r.better === 'up' ? d > 0 : r.better === 'down' ? d < 0 : r.target ? Math.abs(r.now - r.target) < Math.abs(r.was - r.target) : null;
  return { t: `${sign(d, r.d || 0)} ${r.unit === 'kcal' ? '' : r.unit}`, cls: good == null ? '' : good ? 'good' : 'bad' };
}
function weekChange(r) { const c = weekChangeData(r); return c ? `<span class="wkchg ${c.cls}">${c.t}</span>` : ''; }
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
// What moved in the week (a change clear of the day-to-day spread) and what held, from weekRows: the same facts as
// Insights › Week, so the two never differ.
function weekMoves(end) {
  const R = weekRows(end), W = R.W, moved = [], held = [];
  const name = r => ({ 'Resting heart rate': 'Resting HR', 'Weight trend': 'Weight', 'Morning HRV': 'HRV' })[r.label] || r.label;
  const val = r => weekVal(r, r.now).replace(/<[^>]*>/g, '');
  if (W.change != null) (Math.abs(W.change) >= 0.2 ? moved : held).push({ t: `Weight ${sign(W.change, 1)} kg`, good: W.change <= 0.05 });
  for (const r of R.rows) {
    if (r.now == null) continue;
    if (r.C?.clear) {
      const d = r.ln ? Math.exp(r.now) - Math.exp(r.was) : r.C.d, good = r.better === 'up' ? d > 0 : r.better === 'down' ? d < 0 : r.target ? Math.abs(r.now - r.target) < Math.abs(r.was - r.target) : null;
      moved.push({ t: `${name(r)} ${sign(d, r.d || 0)}${r.unit && r.unit !== 'kcal' ? ' ' + r.unit : ''}`, good });
    } else if (r.was != null) held.push({ t: `${name(r)} ${val(r)}` });
  }
  return { moved, held };
}
// The week in two lines, for Today: what moved, and the one focus. The rest is the review a tap away (vRitual).
function weekReview(end = weekEnd()) {
  const F = weekFocus(weekRows(end)), { moved } = weekMoves(end);
  const line = a => a.slice(0, 2).map(x => `<span class="${x.good == null ? '' : x.good ? 'good' : 'bad'}">${esc(x.t)}</span>`).join(' · ');
  return [
    { k: 'moved', h: 'Moved', body: moved.length ? line(moved) : 'Nothing past day-to-day wobble' },
    { k: 'focus', h: 'Next week', body: esc(F.t), why: F.why },
  ];
}

// ---------- the weekly review ----------
// Once a week, one calm screen: what moved, what was logged and what was missed (a dot a day), one thing to keep and one
// to change. Done saves it under the week's Sunday as it was seen then (S.reviews), so looking back reads what you
// decided, not what today's data would say. It opens from the week's card on Today and from Insights › Week.
const RV_STREAMS = [
  ['food', 'Food', k => !!(S.food[k] && isComplete(k))],
  ['wt', 'Weigh-ins', k => S.weights[k] != null],
  ['sl', 'Nights', k => sleepOn(k) != null],
  ['st', 'Steps', k => stepsOn(k) != null],
  ['hrv', 'Strap', k => !!S.hrv[k], () => strapState().owned],
];
function weekRitual(end = weekEnd()) {
  return cached('RV' + end, () => {
    const R = weekRows(end), F = weekFocus(R), days = range(7, end), { moved } = weekMoves(end);
    const logged = RV_STREAMS.filter(x => !x[3] || x[3]()).map(([id, label, f]) => { const d = days.map(f); return { id, label, days: d, n: d.filter(Boolean).length }; });
    // Keep: the best of the last four weeks (the brief's Keep), never the thing to change; else a good move; else the logging.
    const change = { t: F.t, ev: F.why };
    const B = self.briefData ? briefData(end) : { keep: [] }, bk = B.keep.find(x => x.ev !== F.why), good = moved.find(x => x.good);
    const food = logged.find(x => x.id === 'food');
    const keep = bk ? { t: bk.t, ev: bk.ev } : good ? { t: good.t } : food && food.n >= 5 ? { t: 'Logging most days', ev: 'logging' } : null;
    // An experiment that ran in the week: where it stands, in one line.
    const E = self.expList ? expList().find(e => e.start <= end && expLast(e) >= shift(end, -6)) : null, X = E ? expRead(E, end) : null;
    const exp = X ? `${X.C.t}: ${X.done ? EXP_VERDICT[X.verdict].toLowerCase() : `day ${X.day} of ${X.of}`}` : null;
    // What Bean says first: the logging when most of it is there, else what went well, else where to start.
    const say = food && food.n >= 5 ? `Food logged ${food.n} days of 7. That is what makes the rest work.` : good ? `${good.t}. That one is yours.` : food && food.n ? `Food logged ${food.n} ${food.n === 1 ? 'day' : 'days'} of 7. Next week, one more.` : 'A quiet week. One meal logged is a fresh start.';
    const up = proteinRose() ? `Protein steps up to ${targets().protein} g now: you reached the last step.` : null;
    return { end, moved: moved.slice(0, 3), logged, keep, change, exp, say, up };
  });
}
function weekSave(end) {
  const W = weekRitual(end);
  S.reviews[end] = { at: Date.now(), m: W.moved.map(x => x.t), l: Object.fromEntries(W.logged.map(x => [x.id, x.n])), keep: W.keep, change: W.change, exp: W.exp };
  S.meta.wk = end;
}
// Bean, drawn once: a bubble with a petal for each thing logged on most days, and what it says.
function beanSays(say, up, petals) {
  const r = a => 40 * (1 + 0.07 * Math.cos(petals * a)), pts = Array.from({ length: 73 }, (_, i) => { const a = i / 72 * 2 * Math.PI; return `${(50 + r(a) * Math.cos(a)).toFixed(1)},${(50 + r(a) * Math.sin(a)).toFixed(1)}`; });
  return `<div class="rvbean" data-n="${petals}"><svg viewBox="0 0 100 100" aria-hidden="true"><polygon points="${pts.join(' ')}"/><ellipse cx="32" cy="29" rx="8" ry="5"/><circle cx="37" cy="48" r="4"/><circle cx="63" cy="48" r="4"/><path d="M42 58q8 8 16 0"/></svg><p><b>${esc(say)}</b>${up ? `<span class="sub">${esc(up)}</span>` : ''}</p></div>`;
}
// The sheet. Calm: no figures beyond what moved, the days as dots, and two lines to act on.
function vRitual(p) {
  const end = p.end || weekEnd(), W = weekRitual(end), saved = S.reviews[end], lbl = k => dateLabel(k, { day: 'numeric', month: 'short' });
  const dots = x => `<span class="rvdots" role="img" aria-label="${x.label}: ${x.n} of 7 days">${x.days.map(d => `<i class="${d ? 'on' : ''}"></i>`).join('')}</span>`;
  const moved = W.moved.length ? W.moved.map(x => `<span class="${x.good == null ? '' : x.good ? 'good' : 'bad'}">${esc(x.t)}</span>`).join('') : '<span class="sub">Nothing past day-to-day wobble</span>';
  const one = (h, x, cls) => `<div class="rvone ${cls}"><span class="eyebrow">${h}</span>${x ? `<b>${esc(x.t)}</b>${x.ev && EVID[x.ev] ? why(x.ev, 'Why') : ''}` : '<span class="sub">Nothing clear yet</span>'}</div>`;
  return `${sheetTop(`${lbl(shift(end, -6))} – ${lbl(end)}`, 'Your week', 'ritual')}<div class="ritual">
    ${beanSays(W.say, W.up, W.logged.filter(x => x.n >= 5).length)}
    <section class="rvs">${one('One thing to change', W.change, 'change')}</section>
    <section class="rvs"><h3>Moved</h3><div class="rvmoved">${moved}</div></section>
    <section class="rvs"><h3>Logged</h3><div class="rvlog">${W.logged.map(x => `<div class="rvrow"><span>${x.label}</span>${dots(x)}<b class="num">${x.n}<i>/7</i></b></div>`).join('')}</div></section>
    <section class="rvs">${one('Keep', W.keep, 'keep')}</section>
    ${W.exp ? `<p class="sub small rvexp"><a href="#review-tests" data-act="popnav">${esc(W.exp)} ›</a></p>` : ''}
    <div class="rowb"><button class="solid" data-act="ritualdone" data-v="${end}">${saved ? 'Save again' : 'Done for this week'}</button></div></div></aside>`;
}
// A saved review, as it was saved, for Insights › Week.
function reviewSaved(end) {
  const V = S.reviews[end];
  if (!V) return `<div class="rvsaved none"><button class="ghost" data-act="ritual" data-v="${end}" aria-label="Review this week">Review</button></div>`;
  const l = RV_STREAMS.filter(([id]) => V.l[id] != null).map(([id, label]) => `${label} ${V.l[id]}/7`).join(' · ');
  return `<div class="rvsaved"><span class="eyebrow">Your review · ${dateLabel(dk(new Date(V.at)), { day: 'numeric', month: 'short' })}</span>
    <dl><div><dt>Keep</dt><dd>${V.keep ? esc(V.keep.t) : DASH}</dd></div><div><dt>Change</dt><dd>${V.change ? esc(V.change.t) : DASH}</dd></div></dl>
    <p class="sub small">${l}${V.exp ? ` · ${esc(V.exp)}` : ''}</p></div>`;
}
// On Today, under the Next card, from Sunday 17:00 through the week after, until put away: one compact card of two
// lines (what moved, next week's focus), the focus a tap from the whole week and Review a tap from the weekly review.
function weekDue() {
  const end = weekEnd();
  if (S.meta.wk === end || gapDays(end, todayKey()) > 6) return '';
  if (Object.keys(S.food).length + Object.keys(S.steps).length < 5) return '';
  const C = weekReview(end), lbl = k => dateLabel(k, { day: 'numeric', month: 'short' });
  return `<section class="card wkrv" data-end="${end}" data-fling="wkdone" aria-label="Your week, ${lbl(shift(end, -6))} to ${lbl(end)}">` +
    `<div class="wkrv-h"><span class="eyebrow">Last week</span><button class="wkrv-go" data-act="ritual" data-v="${end}">Review</button>` +
    `<button class="wkrv-x" data-act="wkopen" data-v="${end}" data-stay="1" aria-label="Done with this week" title="Done">${ic('check')}</button></div>` +
    `<dl class="wkrv-l">${C.map(c => `<div class="wkrv-${c.k}"><dt>${c.h}</dt><dd>${c.k === 'focus' ? `<a href="#review-week" data-act="wkopen" data-v="${end}">${c.body} ›</a>` : c.body}</dd></div>`).join('')}</dl></section>`;
}
function weekText(end) {
  const R = weekRows(end), F = weekFocus(R), W = R.W;
  const lines = [`Week ${dateLabel(shift(end, -6), { day: 'numeric', month: 'short' })} – ${dateLabel(end, { day: 'numeric', month: 'short' })}`];
  if (W.now != null) lines.push(`Weight trend ${r1(W.now)} kg${W.change != null ? ` (${sign(W.change, 1)} kg)` : ''}`);
  for (const r of R.rows) lines.push(`${r.label}: ${r.now == null ? `not enough days (${r.n})` : `${(r.ln ? Math.exp(r.now) : r.now).toFixed(r.d || 0)} ${r.unit}`.trim()}`);
  lines.push(`Lifting ${R.L.lifts}${R.L.per ? ` of ${R.L.per}` : ''} · active minutes ${Math.round(R.L.who)}`);
  const M = targets().model;
  if (factOf('burn').confidence !== 'formula' && M.E != null) lines.push(`Burn learned from intake and weight: ${factText('burn')} ± ${fmt(1.96 * M.sd)} kcal a day (95%)`);
  lines.push(`Next week: ${F.t}`);
  return lines.join('\n');
}
function weekAct(a, el) {
  if (a === 'wkopen') { WKV.end = null; S.meta.wk = el.dataset.v; save(); if (el.dataset.stay) { render(); return true; } return false; }
  if (a === 'ritual') { openPop({ kind: 'ritual', end: el.dataset.v }); return true; }
  if (a === 'ritualdone') { weekSave(el.dataset.v); save(); buzz('done'); closePop(); toast('Saved. Insights › Week keeps it.'); return true; }
  if (a === 'wkshare') { shareText('My week', weekText(el.dataset.v)); return true; }
  if (a === 'wkprev' || a === 'wknext') { WKV.end = shift(WKV.end || weekEnd(), a === 'wkprev' ? -7 : 7); if (WKV.end > weekEnd()) WKV.end = weekEnd(); buzz('tick'); render(); return true; }
  return false;
}
// Fling the week's card away: the same as its ✓.
if (typeof FLING !== 'undefined') FLING.wkdone = el => { S.meta.wk = el.dataset.end; save(); render(); };
// Insights › Week: any past week, stepped back and forth, with the review you saved for it.
const WKV = { end: null };
function weekPart() {
  const end = WKV.end || weekEnd(), last = end >= weekEnd();
  return `<div class="wknav"><button class="nav" data-act="wkprev" aria-label="Week before">${ic('back')}</button><span>${dateLabel(shift(end, -6), { day: 'numeric', month: 'short' })} – ${dateLabel(end, { day: 'numeric', month: 'short', year: 'numeric' })}</span><button class="nav fwd" data-act="wknext" aria-label="Week after" ${last ? 'disabled' : ''}>${ic('back')}</button></div>${wkCard(end)}${reviewSaved(end)}`;
}
// Loaded: this file ran to the end.
(self.LOADED ||= []).push('week.js');
