'use strict';
// Insights: what your data says, one part at a time (energy, body, the long game, the links that are real for you).

const grade = (v, hit, part) => v >= hit ? 2 : v >= part ? 1 : 0;
// Each cell: value shown and 0 (off) / 1 (partial) / 2 (on target); null = no data.
function dayCells(k, T) {
  const t = totals(k), V = S.hrv[k] ? hrvState(k) : null, st = S.steps[k], sl = S.sleep[k], full = S.food[k] && isComplete(k);
  const ss = sessions(k), act = ss.reduce((a, s) => a + (s.z[1] + 2 * (s.z[2] + s.z[3])) / 60, 0);
  return {
    kcal: t.n ? { v: (t.k / 1000).toFixed(1), s: !full ? 1 : t.k > T.kcal * (1 + OK.kcal) ? 0 : t.k >= T.kcal * (1 - OK.kcal) ? 2 : 1, x: full ? t.k : null, part: !full } : null,
    protein: t.n ? { v: Math.round(t.p), s: grade(t.p, T.protein * OK.share, T.protein * 0.7), x: t.p } : null,
    fibre: t.n ? { v: Math.round(t.fb), s: grade(t.fb, T.fibre * OK.share, T.fibre * 0.6), x: t.fb } : null,
    steps: st ? { v: (st / 1000).toFixed(1), s: grade(st, T.stepGoal, T.stepGoal * OK.steps), x: st } : null,
    sleep: sl ? { v: r1(sl), s: grade(sl, OK.sleep, OK.sleepLow), x: sl } : null,
    train: S.lifts[k] ? { v: S.lifts[k].day, s: 2 } : ss.length ? { v: Math.round(act) || '♥', s: 2 } : null,
    hrv: V && V.lo ? { v: Math.round(V.now.rmssd), s: V.day === 'low' ? 0 : 2, x: V.now.rmssd } : V ? { v: Math.round(S.hrv[k].rmssd), s: 1, x: S.hrv[k].rmssd } : null,
  };
}
// The week as text, for sharing with a coach or a doctor.
function shareWeek(T, cells, E) {
  const avg = key => { const v = cells.map(c => c[key]).filter(c => c && c.x != null); return v.length ? mean(v.map(c => c.x)) : null; };
  const A = activityWeek(), L = sleepStats(7), R = rhrTrend(), wk = T.slope == null ? null : T.slope * 7;
  const lines = [`Week to ${dateLabel(todayKey(), { day: 'numeric', month: 'long' })}`,
    `Weight trend ${r1(T.wt)} kg${wk != null ? ` (${sign(wk, 2)} kg/week)` : ''}`,
    `Calories ${avg('kcal') ? fmt(avg('kcal')) : '–'} of ${fmt(T.kcal)} · protein ${avg('protein') ? Math.round(avg('protein')) : '–'} of ${T.protein} g · fibre ${avg('fibre') ? Math.round(avg('fibre')) : '–'} g`,
    `Steps ${avg('steps') ? fmt(avg('steps')) : '–'} a day · active minutes ${Math.round(A.who)} · strength days ${A.strengthDays}`,
    `Sleep ${L.avg != null ? r1(L.avg) + ' h' : '–'} · resting HR ${R.now ? Math.round(R.now) : '–'} bpm`];
  if (E.implied != null) lines.push(`Burn learned from intake and weight: ${fmt(E.implied)} ± ${fmt(1.96 * E.sd)} kcal/day`);
  return lines.join('\n');
}
// ---------- Insights ----------
// What the data says, one part at a time: your energy (the burn your body has shown, and how you eat), the body, the
// long game, and the links that are real in your own data. The headlines live on Today; nothing here repeats them.
// The burn the model has learned, its interval over time, and what it means this week.
function burnCard() {
  const T = targets(), M = T.model, E = energy();
  if (M.E == null) return sec('Your energy', para('Weigh in on a few mornings and log some complete days: your own burn is learned from both, and the interval narrows week by week.'), { why: ['burn', 'How'] });
  const hist = M.hist.slice(-90), days = hist.map(h => h.k), line = {}, ci = {}, bars = {};
  for (const h of hist) { line[h.k] = h.E; ci[h.k] = [h.E - 1.96 * h.sdE, h.E + 1.96 * h.sdE]; const t = S.food[h.k] && isComplete(h.k) ? totals(h.k).k : null; if (t != null) bars[h.k] = { v: t, cls: 'dim' }; }
  const c = days.length >= 7 ? chart({ days, line, ci, bars, goal: T.kcal, c: 'var(--fuel)', fy: v => fmt(v), h: 170, now: true }) : '';
  const conf = { calibrating: 'Learning', rough: 'Rough', good: 'Good', tight: 'Tight' }[M.conf];
  const wk = M.week, fatWk = wk ? wk.bal * 7 / M.rho : null;
  return `<section class="card" id="in-burn">${cardHead('Your energy', 'bolt', 'var(--fuel)', why('burn', 'how'))}
    <div class="burnkpi"><span class="kpi"><b class="num">${fmt(M.E)}<i>kcal a day</i></b><span class="sub">you burn, ±${fmt(1.96 * M.sd)} (95%)</span></span><span class="confbadge ${M.conf}">${conf}</span></div>
    ${c}${c ? legend([['line c-fuel', 'your burn, learned'], ['band c-fuel', '95% interval'], ['bar c-fuel', 'complete days eaten'], ['goal', 'target']]) : ''}
    ${stats([[fmt(M.formula), 'textbook burn'], [`${sign(M.gap)}<i>%</i>`, 'yours vs textbook'], [fmt(M.rho), 'kcal in 1 kg of change']])}
    ${wk ? para(`Last 7 days: ${fmt(wk.intake)} kcal a day on ${plural(wk.n, 'complete day')}, a ${wk.bal < 0 ? 'deficit' : 'surplus'} of <b>${fmt(Math.abs(wk.bal))}</b> kcal a day: about ${r1(Math.abs(fatWk))} kg a week of body ${wk.bal < 0 ? 'lost' : 'gained'}, ${Math.round(M.fatShare * 100)}% of it fat.`) : ''}
    <details class="inner"><summary>The ledger, 21 days</summary>${table([
      trow(`Eaten, ${plural(E.n, 'complete day')}`, E.intake == null ? DASH : `${fmt(E.intake)} kcal`),
      trow(`Weight trend${M.rate == null ? '' : `, ${sign(M.rate, 2)} kg a week`}`, M.rate == null ? DASH : `${sign(M.rate / 7 * M.rho, 0)} kcal`),
      trow('Burn, learned', `${fmt(M.E)} kcal`),
      trow('Burn by formula', `${fmt(T.formula)} kcal`),
      trow(`Target, ${Math.round(T.trust * 100)}% from your data`, `${fmt(T.kcal)} kcal`, 'strong')])}</details></section>`;
}
// The body: the scale's readings and the filter's trend through them, what has changed, and where the trend leads.
function bodyCard() {
  const T = targets(), M = T.model, p = S.profile, St = strength(), P = projection();
  const waist = P.waistNow, cut = P.cut, dW = (M.W ?? T.wt) - p.w0, dWaist = waist - p.waist0, hasWaist = Object.keys(S.waist).length > 0;
  const read = dW > -0.5 ? 'Too early to read' : !St || !hasWaist ? 'Needs a waist measurement and two sessions per lift to read'
    : St.pct >= -2 && dWaist < 0 ? 'Consistent with fat loss, muscle held' : St.pct < -5 ? 'Weight is falling with strength: muscle at risk' : 'Mixed signals; give it two more weeks';
  const hist = M.hist || [], days = hist.slice(-120).map(h => h.k);
  const wchart = days.length >= 7 ? chart({ days, dots: Object.fromEntries(days.filter(k => S.weights[k] != null).map(k => [k, S.weights[k]])), line: Object.fromEntries(hist.slice(-120).map(h => [h.k, h.W])), c: 'var(--body)', now: true }) : '';
  const bf = bodyFat();
  return `<section class="card" id="in-body">${cardHead('Body', 'body', 'var(--body)', why('comp', 'how to read it'))}
    ${wchart ? wchart + legend([['dot', 'weigh-ins'], ['line c-body', 'trend, scale noise filtered out']]) : para('Weigh in on two mornings and the trend line starts here.')}
    ${stats([[`${r1(M.W ?? T.wt)}<i>kg</i>`, M.rate != null ? `trend, ${sign(M.rate, 2)} kg a week` : 'trend'], [`${r1(bf.pct)}<i>%</i>`, bf.src === 'rfm' ? 'body fat, from waist' : 'body fat, from BMI'], [St ? `${sign(St.pct, 0)}<i>%</i>` : DASH, St ? `strength, ${plural(St.n, 'lift')}` : 'strength']])}
    ${para(`${read}. Since the start: ${sign(dW, 1)} kg, ${sign(dWaist, 1)} cm waist. ${why('waist', `Waist ÷ height ${(waist / p.h).toFixed(2)}${waist > cut ? `, ${r1(waist - cut)} cm above ${cut}` : ''}`)}`, read.includes('risk') ? 'flag' : 'sub')}
    ${P.items.length ? `<table class="ahead">${P.items.map(i => trow(`${i.label} <i>${r1(i.togo)} kg to go</i>`, i.date ? `≈ ${dateLabel(i.date, { month: 'short', year: 'numeric' })}<i class="ci">${i.early && (i.late || i.open) ? `${dateLabel(i.early, { month: 'short', year: '2-digit' })} – ${i.late ? dateLabel(i.late, { month: 'short', year: '2-digit' }) : 'later'}` : ''}</i>` : DASH)).join('')}</table>
      ${para(`${P.rate != null && P.rate < -0.05 ? `At ${r1(-P.rate)} kg a week; the range under each date is the 95% interval of that rate over 21 days.` : 'Dates appear once the trend is falling.'} ${P.perKg ? `Your waist moves ${r1(P.perKg)} cm per kg.` : ''} ${why('project', 'How projected')}`)}` : ''}
    <div class="rowb tight"><button class="ghost" data-act="weigh" data-s="weights">${ic('body', 'width="17" height="17" style="fill:none;stroke:currentColor;stroke-width:1.9"')} Weigh in</button><button class="ghost" data-act="weigh" data-s="waist">${ic('tape', 'width="17" height="17" style="fill:none;stroke:currentColor;stroke-width:1.9"')} Waist</button></div>
    ${historyList('Every weigh-in', Object.keys(S.weights).sort().reverse().slice(0, 120).map(k => [k, `${kg(S.weights[k])} kg${S.manual.weights[k] ? '' : ' · from the watch or scale'}`]), 'weights')}
    ${historyList('Every waist reading', Object.keys(S.waist).sort().reverse().map(k => [k, `${kg(S.waist[k])} cm`]), 'waist')}</section>`;
}
// What moves what: only the links that are real in your own data (the 95% interval clear of zero), each with its
// effect and how to test it. Everything not clear yet is one line that opens.
function linksCard() {
  const L = allLinks(), clear = L.filter(l => l.status === 'clear'), rest = L.filter(l => ['hint', 'none'].includes(l.status)), wait = L.filter(l => l.status === 'need');
  const row = l => {
    const m = Math.max(Math.abs(l.elo), Math.abs(l.ehi), 1e-6) * 1.12, x = v => (50 + v / m * 50).toFixed(1), col = l.status === 'clear' ? 'var(--good)' : 'var(--soft)';
    const lab = l.status === 'clear' ? (l.agrees ? 'Clear' : 'Clear · unexpected') : l.status === 'hint' ? 'Hint' : 'No link yet';
    return `<div class="lrow"><div class="lt"><b>${l.x} → ${l.y}<span class="lst ${l.status === 'clear' && !l.agrees ? 'odd' : l.status}">${lab}</span></b><span class="sub">${l.status === 'none' ? `No clear effect across ${l.n} days` : `<b>${effText(l)}</b> per ${l.xu}, ${l.n} days`}</span></div>
      <div class="forest" style="--c:${col}" aria-hidden="true"><i class="zero"></i><i class="cib" style="left:${x(l.elo)}%;width:${(x(l.ehi) - x(l.elo)).toFixed(1)}%"></i><i class="pt" style="left:${x(l.eff)}%"></i></div>
      ${l.status === 'clear' ? `<span class="ltest">${l.test}</span>` : ''}</div>`;
  };
  const more = rest.length + wait.length, wn = wearNote(range(120), true);
  return `<section class="card" id="in-links">${cardHead('What moves what', 'insight', 'var(--sleep)', why('links', 'read with care'))}
    ${clear.length ? `<div class="lrows">${clear.map(row).join('')}</div>` : para(L.length ? 'No link is clear in your data yet. The more days you log, the sooner one shows.' : 'Links need 14 days with both halves of a pair.')}
    ${wn ? `<p class="sub small">${wn}.</p>` : ''}
    ${more ? `<details class="inner"><summary>Not clear yet · ${more}</summary>${rest.length ? `<div class="lrows">${rest.map(row).join('')}</div>` : ''}${wait.length ? `<div class="lneed">${wait.map(l => `<span>${l.x} → ${l.y}: ${l.need} more days</span>`).join('')}</div>` : ''}</details>` : ''}</section>`;
}
// What moves your HRV: the day before each morning check, factor by factor, kept only when it survives the correction
// for testing several at once. The rest is one line that opens.
function hrvDriversCard() {
  const D = hrvDrivers(), F = D.factors, hold = F.filter(f => f.holds), other = F.filter(f => f.status === 'tested' && !f.holds), wait = F.filter(f => f.status === 'need');
  const forest = f => { const m = Math.max(Math.abs(f.lo), Math.abs(f.hi), 1) * 1.12, x = v => (50 + v / m * 50).toFixed(1);
    return `<div class="forest" style="--c:${f.holds ? 'var(--good)' : 'var(--soft)'}" aria-hidden="true"><i class="zero"></i><i class="cib" style="left:${x(f.lo)}%;width:${(x(f.hi) - x(f.lo)).toFixed(1)}%"></i><i class="pt" style="left:${x(f.eff)}%"></i></div>`; };
  const row = f => `<div class="lrow"><div class="lt"><b>${f.x}<span class="lst ${f.holds ? 'clear' : 'none'}">${f.holds ? 'Holds' : 'Not clear'}</span></b>
      <span class="sub">Morning HRV <b>${sign(f.eff, 0)}%</b> <span class="ci">(${sign(f.lo, 0)} to ${sign(f.hi, 0)}%)</span> ${f.yes}, against ${f.no}: ${f.n1} and ${f.n0} mornings</span></div>
      ${forest(f)}${f.holds ? `<span class="ltest">Test it: ${f.test}</span>` : ''}</div>`;
  if (D.mornings < 2 * DRV_MIN) return `<section class="card" id="in-hrvd">${cardHead('What moves your HRV', 'heart', 'var(--heart)', why('hrvdrivers', 'how'))}${para(`${plural(D.mornings, 'morning check')} in the last six months. Each factor needs ${DRV_MIN} mornings after it and ${DRV_MIN} without; take the check most mornings.`)}</section>`;
  const more = other.length + wait.length;
  return `<section class="card" id="in-hrvd">${cardHead('What moves your HRV', 'heart', 'var(--heart)', why('hrvdrivers', 'how'))}
    ${hold.length ? `<div class="lrows">${hold.map(row).join('')}</div>` : para(D.tested ? `Nothing holds yet after correcting for ${plural(D.tested, 'factor')} tested at once.` : 'No factor has enough mornings on both sides yet.')}
    ${para(`From ${plural(D.mornings, 'morning check')} in six months, each against its own 15-day average. Association, not proof: a day you train hard may also be a day you sleep less. The way to know is a self-experiment: change one thing for a week, then back, twice over (ABAB).`, 'sub small')}
    ${more ? `<details class="inner"><summary>Not clear or not testable yet · ${more}</summary>${other.length ? `<div class="lrows">${other.map(row).join('')}</div>` : ''}
      ${wait.length ? `<div class="lneed">${wait.map(f => `<span>${f.x}: ${[f.n1 < DRV_MIN ? `${DRV_MIN - f.n1} more days after it` : '', f.n0 < DRV_MIN ? `${DRV_MIN - f.n0} more days without it` : ''].filter(Boolean).join(', ')} (${f.n1} and ${f.n0} so far)</span>`).join('')}</div>` : ''}</details>` : ''}
    ${Object.keys(S.tags).length < 2 * DRV_MIN ? para('Alcohol, late caffeine, illness and stress are tested from the day tags: the log button › What the day held, or Today in the morning, one tap each. A day you never answer is left out.', 'sub small') : ''}</section>`;
}
// How you eat across the week: logging, consistency, the weekday profile, weekends, protein spread.
function patternsCard() {
  const P = intakePatterns(), T = targets();
  if (P.full < 3) return '';
  const top = Math.max(T.kcal * 1.2, ...P.byWd.filter(v => v != null)), wl = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  const bars = `<div class="wdbars">${P.byWd.map((v, i) => `<div class="${i >= 5 ? 'we' : ''}"><i style="height:${v != null ? Math.max(3, v / top * 70).toFixed(1) : 0}px;animation-delay:${i * 40}ms"></i><b>${v != null ? (v / 1000).toFixed(1) + 'k' : ''}</b><span>${wl[i]}</span></div>`).join('')}</div>`;
  const W = P.weekend;
  return `<section class="card" id="in-patterns">${cardHead('How you eat', 'food', 'var(--fuel)', why('logging', 'why logging matters'))}
    ${stats([[`${P.logged}<i>/ ${P.days}</i>`, 'days logged, 4 weeks'], [`${P.on}<i>/ ${P.full}</i>`, 'complete days within 10% of target'], [P.sd != null ? `±${fmt(P.sd)}` : DASH, 'kcal day to day']])}
    <h3>By day of the week, 8 weeks</h3>${bars}
    ${W ? para(W.lo > 100 ? `Weekends run <b>${fmt(W.d)}</b> kcal higher than weekdays (95% interval ${fmt(W.lo)} to ${fmt(W.hi)}): about ${fmt(W.d * 2 / 7)} kcal a day of the week's deficit.` : W.hi < -100 ? `Weekends run ${fmt(-W.d)} kcal lower than weekdays.` : `Weekends and weekdays are alike (difference ${sign(W.d, 0)} kcal, interval ${fmt(W.lo)} to ${fmt(W.hi)}).`) : ''}
    ${P.pAvg != null ? para(`Protein: ${Math.round(P.pAvg)} g a day on average against ${T.protein}.`) : ''}</section>`;
}
// ---------- the brief ----------
// Everything the app reads, on one screen, in three lists: what to do more of, what to cut down, what to keep. Each
// line is one of your numbers against the threshold the evidence sets, never a paragraph; the study is one tap away
// and its grade is shown (1 trials or meta-analyses, 2 cohorts or validated methods, 3 smaller or n-of-1). At most
// three lines a list, the largest gap first. Then what was read: how many days of each stream, and what is missing.
const BRIEF_MAX = 3;
function briefData(end = todayKey()) {
  return cached('BR' + end, () => {
    const more = [], cut = [], keep = [], T = targets(), P = intakePatterns(end), M = self.markers ? markers(end) : [];
    const days = range(28, end), full = days.filter(k => S.food[k] && isComplete(k));
    const add = (list, w, t, v, ev) => list.push({ w, t, v, ev });
    const by = id => M.find(m => m.id === id);
    // Behaviours the cohorts reward: more of them, while under the band where the benefit levels off.
    const st = by('steps'); if (st?.st != null) (st.st < 2 ? add(more, st.st === 0 ? 0.40 : 0.2, 'Steps', `${st.v} a day · aim ${fmt(ageYears() >= 60 ? 6000 : 8000)}`, 'steps') : add(keep, 0, 'Steps', `${st.v} a day`, 'steps'));
    const sm = by('str'); if (sm) (sm.st === 2 ? add(keep, 0, 'Strength training', `${sm.v} min a week`, 'msa') : sm.at > 140 ? add(cut, 0.05, 'Strength volume', `${sm.v} min a week · cohort benefit fades past 140`, 'msa') : add(more, sm.st === 0 ? 0.15 : 0.08, 'Strength training', `${sm.v} min a week · aim 30–60`, 'msa'));
    const ae = by('aer'); if (ae) (ae.st === 2 ? add(keep, 0, 'Active minutes', `${ae.v} a week`, 'zones') : add(more, ae.st === 0 ? 0.14 : 0.07, 'Active minutes', `${ae.v} a week · WHO 150`, 'zones'));
    const sl = by('sleep'); if (sl?.st != null) (sl.st === 2 ? add(keep, 0, 'Sleep', `${sl.v} h a night`, 'sleepdur') : sl.at > 9 ? add(cut, 0.05, 'Time asleep', `${sl.v} h · over 9`, 'sleepdur') : add(more, sl.st === 0 ? 0.12 : 0.06, 'Sleep', `${sl.v} h · aim 7–9`, 'sleepdur'));
    const sr = by('sri'); if (sr?.st != null) (sr.st === 2 ? add(keep, 0, 'Sleep regularity', `SRI ${sr.v}`, 'regular') : add(more, sr.st === 0 ? 0.10 : 0.04, 'Regular sleep times', `SRI ${sr.v} · median 81`, 'regular'));
    const sj = by('sjl'); if (sj?.st != null && sj.st < 2) add(cut, sj.st === 0 ? 0.08 : 0.04, 'Weekend clock shift', `${sj.v} h · keep under 1`, 'sjl');
    // Food: protein (daily and at each main meal), fibre, and energy against the target on complete days.
    if (P.pAvg != null && full.length >= 5) (P.pAvg >= T.protein * 0.9 ? add(keep, 0, 'Protein', `${Math.round(P.pAvg)} g a day`, 'protein') : add(more, 0.13, 'Protein', `${Math.round(P.pAvg)} g a day · target ${T.protein}`, 'protein'));
    if (P.protein && P.protein.pct < 50) add(more, 0.09, 'Protein at each meal', `${P.protein.hit} of ${P.protein.tot} meals reached ${T.perMeal} g`, 'spread');
    const fb = full.slice(-14).map(k => totals(k).fb).filter(v => v > 0);
    if (fb.length >= 5) (mean(fb) >= T.fibre * 0.9 ? add(keep, 0, 'Fibre', `${Math.round(mean(fb))} g a day`, 'fibre') : add(more, 0.06, 'Fibre', `${Math.round(mean(fb))} g a day · target ${T.fibre}`, 'fibre'));
    if (P.avg != null && full.length >= 5) {
      const d = P.avg - T.kcal;
      if (d > T.kcal * OK.kcal) add(cut, 0.2 + d / T.kcal, 'Calories', `${fmt(P.avg)} a day · target ${fmt(T.kcal)} (+${fmt(d)})`, 'kcal');
      else if (d >= -T.kcal * OK.kcal) add(keep, 0, 'Calories on target', `${fmt(P.avg)} a day`, 'kcal');
    }
    if (P.weekend && P.weekend.lo > 100) add(cut, 0.1, 'Weekend eating', `+${fmt(P.weekend.d)} kcal a day (95% ${fmt(P.weekend.lo)} to ${fmt(P.weekend.hi)})`, 'logging');
    // Outcomes the cohorts read: shown where they are off, as the thing the behaviours above move.
    const wh = by('whtr'); if (wh?.st != null && wh.st < 2) add(cut, 0.12, 'Waist', `${wh.v} of height · under 0.5`, 'waist');
    // What your own HRV says, only factors that survived the false-discovery correction.
    if (self.hrvDrivers) for (const f of hrvDrivers(end).factors.filter(f => f.holds)) {
      const v = `HRV ${sign(f.eff, 0)}% ${f.yes} (95% ${sign(f.lo, 0)} to ${sign(f.hi, 0)})`;
      if (f.id === 'ill' || f.id === 'hard' || f.id === 'load') continue;
      (f.eff < 0 ? add(cut, 0.1 + Math.abs(f.eff) / 100, f.x.replace(/ the day before$/, ''), v, 'hrvdrivers') : add(keep, 0, f.x.replace(/ the day before$/, ''), v, 'hrvdrivers'));
    }
    const top = a => a.sort((x, y) => y.w - x.w).slice(0, BRIEF_MAX);
    // What was read in the last four weeks: each stream, its days, and an empty one named.
    const n = o => days.filter(k => o[k] != null && (!Array.isArray(o[k]) || o[k].length)).length;
    const read = [['food days', full.length], ['weigh-ins', n(S.weights)], ['waists', n(S.waist)], ['strap checks', n(S.hrv)], ['watch nights', n(S.sleep)], ['step days', n(S.steps)], ['sessions', n(S.lifts) + n(S.cardio)]];
    return { more: top(more), cut: top(cut), keep: keep.slice(0, BRIEF_MAX), nMore: more.length, nCut: cut.length, nKeep: keep.length, read };
  });
}
function briefCard() {
  const B = briefData(), lv = ev => EVID[ev]?.lv;
  const li = x => `<li><a href="#why-${x.ev}"><span class="bt">${esc(x.t)}</span><span class="bv">${x.v}</span>${lv(x.ev) ? `<i class="lv lv${lv(x.ev)}" title="Grade of the evidence">${lv(x.ev)}</i>` : ''}</a></li>`;
  const list = (cls, h, a, all, empty) => `<div class="bl ${cls}"><h3>${h}${all > a.length ? ` <span class="sub">${a.length} of ${all}</span>` : ''}</h3>${a.length ? `<ul>${a.map(li).join('')}</ul>` : `<p class="sub">${empty}</p>`}</div>`;
  const missing = B.read.filter(([, c]) => !c).map(([l]) => l);
  return `<section class="card brief" id="in-brief">${cardHead('Last 4 weeks', 'insight', 'var(--sleep)', why('markers', 'Grades'))}
    ${list('more', 'Do more', B.more, B.nMore, 'Nothing below its evidence band.')}
    ${list('cut', 'Cut down', B.cut, B.nCut, 'Nothing over its band.')}
    <div class="bl keep"><h3>Keep</h3>${B.keep.length ? `<div class="bkeep">${B.keep.map(x => `<a href="#why-${x.ev}" title="${esc(x.v)}">${esc(x.t)}</a>`).join('')}${B.nKeep > B.keep.length ? `<span class="sub">+${B.nKeep - B.keep.length}</span>` : ''}</div>` : '<p class="sub">Nothing in its best band yet.</p>'}</div>
    <p class="sub small bread">Read: ${B.read.filter(([, c]) => c).map(([l, c]) => c === 1 ? `1 ${l.replace(/s$/, '').replace(/s /, ' ')}` : `${c} ${l}`).join(' · ') || 'nothing yet'}.${missing.length ? ` None: ${missing.join(', ')}.` : ''}</p></section>`;
}
// The week at the top of the brief: the figures Eating and Week used to open on, six tiles, each one tap from its
// detail. The burn the model has learned stands beside what was eaten, so the headline of Eating is here too.
function briefWeek() {
  const end = weekEnd(), R = weekRows(end), M = targets().model, g = k => R.rows.find(r => r.key === k), W = R.W;
  const tile = (href, label, v, c, muted) => `<a class="wkt ${muted ? 'muted' : ''}" href="${href}"><span class="wkl">${label}</span><b class="num">${v}</b>${c}</a>`;
  const row = (href, r, label) => r.now == null ? tile(href, label, DASH, `<span class="wkchg same">${r.n} of ${r.need} days</span>`, true) : tile(href, label, weekVal(r, r.now), weekChange(r) || '<span class="wkchg same">first week</span>');
  const wt = W.now == null ? tile('#review-body', 'Weight', DASH, `<span class="wkchg same">${W.n} of 3 weigh-ins</span>`, true)
    : tile('#review-body', 'Weight', `${r1(W.now)} <i>kg</i>`, W.change == null ? '<span class="wkchg same">first week</span>' : `<span class="wkchg ${W.change <= 0.05 ? 'good' : W.change > 0.3 ? 'bad' : ''}">${sign(W.change, 1)} kg</span>`);
  const burn = M.E == null ? tile('#review-energy', 'You burn', DASH, '<span class="wkchg same">learning</span>', true)
    : tile('#review-energy', 'You burn', `${fmt(M.E)}`, `<span class="wkchg same">±${fmt(1.96 * M.sd)} kcal</span>`);
  const lbl = k => dateLabel(k, { day: 'numeric', month: 'short' });
  return `<div class="bwk"><div class="bwh"><span class="eyebrow">${lbl(shift(end, -6))} – ${lbl(end)} · vs week before</span><a class="link" href="#review-week">Any week ›</a></div>
    <div class="wk">${wt}${burn}${row('#review-energy', g('kcal'), 'Calories')}${row('#review-energy', g('protein'), 'Protein')}${row('#review-week', g('steps'), 'Steps')}${row('#review-week', g('sleep'), 'Sleep')}</div></div>`;
}
// Insights: four parts. Eating and Week are folded into the brief (their figures are its top row); their full pages
// still open from those figures, under the brief, with a way back.
const REVIEW_MORE = { energy: 'Eating', week: 'Week' };
function vReview() {
  const parts = [['brief', 'Brief'], ['body', 'Body'], ['long', 'Long run'], ['links', 'Links']];
  const deep = REVIEW_MORE[SUB.review] ? SUB.review : null;
  const nav = deep ? `<nav class="subnav" aria-label="Parts of this page"><div class="seg">${parts.map(([v, l]) => `<button class="${v === 'brief' ? 'on' : ''}" aria-pressed="${v === 'brief'}" data-act="sub" data-t="review" data-v="${v}">${l}</button>`).join('')}</div></nav>` : subnav('review', parts);
  const on = deep || SUB.review;
  const back = deep ? `<button class="backrow" data-act="sub" data-t="review" data-v="brief">${ic('back')}<span>Brief</span><b>${REVIEW_MORE[deep]}</b></button>` : '';
  const body = on === 'brief' ? part(briefWeek) + part(briefCard) : on === 'week' ? part(weekPart) : on === 'body' ? part(bodyCard) : on === 'long' ? part(markersCard) : on === 'links' ? part(hrvDriversCard) + part(linksCard) : part(burnCard) + part(weekCard, targets()) + part(proteinGridCard) + part(patternsCard);
  return `${appbar('Insights', 'What your data says', `<button class="mini" data-act="shareweek" aria-label="Share this week">Share</button>`)}
    ${part(checkBanner)}${nav}${back}${body}${part(checkRow)}`;
}
// Loaded: this file ran to the end.
(self.LOADED ||= []).push('view-review.js');
