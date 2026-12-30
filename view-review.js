'use strict';
// Insights: what your data says, one part at a time (energy, body, the long game, the links that are real for you).

// ---------- Insights ----------
// What the data says, one part at a time: your energy (the burn your body has shown, and how you eat), the body, the
// long game, and the links that are real in your own data. The headlines live on Today; nothing here repeats them.
// A projected date's range as months, never mistaken for days: "Feb – Mar 2027", "Dec 2026 – Jan 2027", "Feb 2027 or later".
// Within one month it says nothing more than the date above it.
function monthSpan(a, b) {
  const m = k => dateLabel(k, { month: 'short' }), y = k => k.slice(0, 4);
  if (!b) return `${m(a)} ${y(a)} or later`;
  if (a.slice(0, 7) === b.slice(0, 7)) return '';
  return y(a) === y(b) ? `${m(a)} – ${m(b)} ${y(b)}` : `${m(a)} ${y(a)} – ${m(b)} ${y(b)}`;
}
// The last week's complete days against the burn, in words: a gap inside the burn's own error is not called a deficit.
function weekBalance(M) {
  const wk = M.week, b = Math.abs(wk.bal), err = 1.96 * M.sd, days = wk.n === 7 ? 'Last 7 days' : `Last 7 days, ${wk.n} complete`;
  if (b < err) return `${days}: <b>${fmt(b)}</b> kcal a day ${wk.bal < 0 ? 'under' : 'over'} your burn. That is inside its ±${fmt(err)}, so your weight decides.`;
  return `${days}: <b>${fmt(b)}</b> kcal a day ${wk.bal < 0 ? 'under' : 'over'} your burn, ~${r1(b * 7 / M.rho)} kg a week.`;
}
// The burn the model has learned, its interval over time, and what it means this week.
function burnCard() {
  const T = targets(), M = T.model, E = energy();
  if (M.unclean) return sec('Your energy', `<div class="burnkpi"><span class="kpi"><b class="num">${DASH}</b><span class="sub">${NO_CLEAN}</span>${burnSure(M)}</span></div>${para('Some weigh-ins or logged days look wrong: see <a href="#set-checks">Data checks</a>.')}`, { why: ['burn', 'How'] });
  if (M.E == null) return sec('Your energy', para('Weigh in on a few mornings and log some complete days: your burn is learned from both.'), { why: ['burn', 'How'] });
  const hist = M.hist.slice(-90), days = hist.map(h => h.k), line = {}, ci = {}, bars = {};
  for (const h of hist) { line[h.k] = h.E; ci[h.k] = [h.E - 1.96 * h.sdE, h.E + 1.96 * h.sdE]; const t = S.food[h.k] && isComplete(h.k) ? totals(h.k).k : null; if (t != null) bars[h.k] = { v: t, cls: 'dim' }; }
  const c = days.length >= 7 ? chart({ days, line, ci, bars, goal: T.kcal, c: 'var(--fuel)', fy: v => fmt(v), h: 130, now: true }) : '';
  const wk = M.week;
  return `<section class="card" id="in-burn">${cardHead('Your energy', 'bolt', 'var(--fuel)', why('burn', 'how'))}
    <div class="burnkpi"><span class="kpi"><b class="num">${fact('burn')}<i>kcal a day</i></b>${burnSure(M)}${sureOf('burn')}</span></div>
    ${c}${c ? legend([['line c-fuel', 'your burn'], ['band c-fuel', '95% interval'], ['bar c-fuel', 'days eaten'], ['goal', 'target']]) : ''}
    ${stats([[fmt(T.formula), 'textbook burn'], [`${sign((M.E - T.formula) / T.formula * 100)}<i>%</i>`, 'yours vs textbook'], [fmt(M.rho), 'kcal in 1 kg of change']])}
    ${wk ? para(weekBalance(M)) : ''}
    <details class="inner"><summary>The ledger, 21 days</summary>${table([
      trow(`Eaten, ${plural(E.n, 'complete day')}`, E.intake == null ? DASH : `${fmt(E.intake)} kcal`),
      trow(`Weight trend${M.rate == null ? '' : `, ${sign(M.rate, 2)} kg a week`}`, M.rate == null ? DASH : `${sign(M.rate / 7 * M.rho, 0)} kcal`),
      trow('You burn', `${fact('burn')} kcal`),
      trow('Burn by formula', `${fmt(T.formula)} kcal`),
      trow(`Target, ${Math.round(T.trust * 100)}% from your data${sureOf('kcal')}`, `${fact('kcal')} kcal`, 'strong')])}</details></section>`;
}
// The body: the scale's readings and the filter's trend through them, what has changed, and where the trend leads.
function bodyParts() {
  const T = targets(), M = T.model, p = S.profile, St = strength(), P = projection();
  // After a gap of a month or more, "since the start" is since the first weigh-in of this stretch, and the gap is named.
  const G = weightGaps().slice(-1)[0], w0 = G ? S.weights[G.to] : p.w0;
  const weighed = M.W != null || series().length > 0, dW = weighed ? (M.W ?? T.wt) - w0 : 0;
  // Waist change only between two tape readings of this stretch: the profile's start waist is not a measurement.
  const wks = Object.keys(S.waist).sort().filter(k => !G || k >= G.to), waist = P.waistNow, cut = P.cut, hasWaist = wks.length > 0;
  const dWaist = wks.length >= 2 ? S.waist[wks[wks.length - 1]] - S.waist[wks[0]] : null;
  const since = [weighed ? `${sign(dW, 1)} kg` : 'no weigh-ins yet', ...(dWaist != null ? [`${sign(dWaist, 1)} cm waist`] : [])].join(', ');
  const read = dW > -0.5 ? 'Too early to read'
    // No lifting is tracked, so there is no strength to wait for: weight and waist are the whole picture.
    : !ogOn() && dWaist != null ? (dWaist < 0 ? 'Weight and waist are both down, as fat loss should look' : 'Weight is down but your waist is not; give it two more weeks')
    : !ogOn() ? 'Needs two waist measurements to read' : !St || !hasWaist ? `Needs ${[!hasWaist && 'a waist measurement', !St && 'two sessions per lift'].filter(Boolean).join(' and ')} to read`
    : St.pct >= -2 && dWaist != null && dWaist < 0 ? 'Consistent with fat loss, muscle held' : St.pct < -5 ? 'Weight is falling with strength: muscle at risk' : 'Mixed signals; give it two more weeks';
  const hist = (M.hist || []).slice(-120), days = hist.map(h => h.k);
  const dots = Object.fromEntries(days.filter(k => S.weights[k] != null).map(k => [k, S.weights[k]])), weighIns = Object.keys(S.weights),
    // Drawn only while a weigh-in of the last week holds it: past that it is the food log's guess, not your weight.
    line = Object.fromEntries(hist.filter(h => weighIns.some(k => k <= h.k && gapDays(k, h.k) <= 7)).map(h => [h.k, h.W]));
  const look = k => dots[k] != null || line[k] != null ? `${dateLabel(k)}${dots[k] != null ? ` · ${kg(dots[k])} kg` : ''}${line[k] != null ? ` · trend ${r1(line[k])}` : ''}` : '';
  return { T, M, p, St, P, G, since, read, waist, cut, days, dots, line, look, bf: bodyFat() };
}
function bodyCard() {
  const { M, p, St, P, G, since, read, waist, cut, days, dots, line, look, bf } = bodyParts();
  const wchart = days.length >= 7 ? chart({ days, dots, line, c: 'var(--body)', now: true, read: look }) : '';
  return `<section class="card" id="in-body">${cardHead('Body', 'body', 'var(--body)', why('comp', 'how to read it'))}
    ${wchart ? wchart + legend([['dot', 'weigh-ins'], ['line c-body', 'trend, noise filtered']]) : para('Weigh in on two mornings and the trend line starts here.')}
    ${G ? para(`No weigh-ins ${dateLabel(G.from)} to ${dateLabel(G.to)}. The trend starts again from ${dateLabel(G.to)}.`, 'sub small') : ''}
    ${stats([[`${fact('weight')}<i>kg</i>`, `${M.rate != null ? `trend, ${sign(M.rate, 2)} kg a week` : 'trend'}${sureOf('weight')}`],
        [`${r1(bf.pct)}<i>%</i>`, bf.src === 'rfm' ? 'body fat, from waist' : 'body fat, from BMI'],
        [St ? `${sign(St.pct, 0)}<i>%</i>` : DASH, St ? `strength, ${plural(St.n, 'lift')}` : 'strength']])}
    ${para(`${read}. ${G ? `Since ${dateLabel(G.to)}` : 'Since the start'}: ${since}. ${waist != null ? why('waist', `Waist ÷ height ${(waist / p.h).toFixed(2)}${waist > cut ? `, ${r1(waist - cut)} cm above ${cut}` : ''}`) : why('waist', 'Waist not measured yet')}`, read.includes('risk') ? 'flag' : 'sub')}
    ${P.items.length ? `<table class="ahead">${P.items.map(i => trow(`${i.label} <i>${r1(i.togo)} kg to go</i>`, i.date
        ? `≈ ${dateLabel(i.date, { month: 'short', year: 'numeric' })}<i class="ci">${i.early && (i.late || i.open) ? monthSpan(i.early, i.late) : ''}</i>` : DASH)).join('')}</table>
      ${para(`${P.rate != null && P.rate < -0.05 ? `At ${r1(-P.rate)} kg a week.` : 'Dates appear once the trend is falling.'} ${why('project', 'How projected')}`, 'sub small')}` : ''}
    <div class="rowb tight"><button class="ghost" data-act="weigh" data-s="weights">${ic('body', 'width="17" height="17" style="fill:none;stroke:currentColor;stroke-width:1.9"')} Weigh in</button>` +
      `<button class="ghost" data-act="weigh" data-s="waist">${ic('tape', 'width="17" height="17" style="fill:none;stroke:currentColor;stroke-width:1.9"')} Waist</button>` +
      `</div>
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
    ${clear.length ? `<div class="lrows">${clear.map(row).join('')}</div>` : para(L.length ? 'No link is clear yet. Keep logging.' : 'Links need 14 days with both halves of a pair.')}
    ${wn ? `<p class="sub small">${wn}.</p>` : ''}
    ${more ? `<details class="inner">` +
      `<summary>Not clear yet · ${more}</summary>${rest.length ? `<div class="lrows">${rest.map(row).join('')}</div>` : ''}${wait.length ? `<div class="lneed">${wait.map(l => `<span>${l.x} → ${l.y}: ${l.need} more days</span>`).join('')}</div>` : ''}</details>` : ''}</section>`;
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
  if (D.mornings < 2 * DRV_MIN) return `<section class="card" id="in-hrvd">${cardHead('What moves your HRV', 'heart',
      'var(--heart)', why('hrvdrivers', 'how'))}${para(`${plural(D.mornings, 'morning check')} in the last six months. Each factor needs ${DRV_MIN} mornings after it and ${DRV_MIN} without; take the check most mornings.`)}</section>`;
  const more = other.length + wait.length;
  return `<section class="card" id="in-hrvd">${cardHead('What moves your HRV', 'heart', 'var(--heart)', why('hrvdrivers', 'how'))}
    ${hold.length ? `<div class="lrows">${hold.map(row).join('')}</div>${para(`From ${plural(D.mornings, 'morning check')}. Association, not proof.`, 'sub small')}` : para(`Nothing holds yet, from ${plural(D.mornings, 'morning check')}.`)}
    ${more ? `<details class="inner"><summary>Not clear yet · ${more}</summary>${other.length ? `<div class="lrows">${other.map(row).join('')}</div>` : ''}
      ${wait.length ? `<div class="lneed">${wait.map(f => `<span>${f.x}: ${[f.n1 < DRV_MIN
          ? `${DRV_MIN - f.n1} more days after it` : '', f.n0 < DRV_MIN ? `${DRV_MIN - f.n0} more days without it`
          : ''].filter(Boolean).join(', ')} (${f.n1} and ${f.n0} so far)</span>`).join('')}</div>` : ''}</details>` : ''}
    ${Object.keys(S.tags).length < 2 * DRV_MIN ? para('Answer the morning day tags on Today to test alcohol, caffeine, illness and stress.', 'sub small') : ''}</section>`;
}
// How you eat across the week: logging, consistency, the weekday profile, weekends. (Protein is on the Brief.)
function patternsCard() {
  const P = intakePatterns(), T = targets();
  if (P.full < 3) return '';
  const top = Math.max(T.kcal * 1.2, ...P.byWd.filter(v => v != null)), wl = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  const bars = `<div class="wdbars">${P.byWd.map((v, i) => `<div class="${i >= 5 ? 'we' : ''}">` +
    `<i style="height:${v != null ? Math.max(3, v / top * 70).toFixed(1) : 0}px;animation-delay:${i * 40}ms"></i>` +
    `<b>${v != null ? (v / 1000).toFixed(1) + 'k' : ''}</b><span>${wl[i]}</span></div>`).join('')}</div>`;
  const W = P.weekend;
  return `<section class="card" id="in-patterns">${cardHead('How you eat', 'food', 'var(--fuel)', why('logging', 'why logging matters'))}
    ${stats([[`${P.logged}<i>/ ${P.days}</i>`, 'days logged, 4 weeks'], [`${P.on}<i>/ ${P.full}</i>`, 'complete days within 10%'], [P.sd != null && P.avg ? `${fmt(P.avg)}${sure(P.sd / P.avg / 0.5, `Complete days differ by ±${fmt(P.sd)} kcal (1 SD)`)}` : DASH, P.flat ? TOO_FEW : 'kcal a day, spread']])}
    <h3>By day of the week, 8 weeks</h3>${bars}
    ${W?.flat ? para(`Weekends against weekdays: ${TOO_FEW}.`, 'sub') : W ? para(W.lo > 100 ? `Weekends run <b>${fmt(W.d)}</b> kcal higher than weekdays.` : W.hi < -100 ? `Weekends run ${fmt(-W.d)} kcal lower than weekdays.` : 'Weekends and weekdays are alike.') : ''}</section>`;
}
// ---------- the brief ----------
// Everything the app reads, on one screen, in three lists: what to do more of, what to cut down, what to keep. Each
// line is one of your numbers against the threshold the evidence sets, never a paragraph; the study is one tap away
// and its grade is shown (1 trials or meta-analyses, 2 cohorts or validated methods, 3 smaller or n-of-1). At most
// three lines a list, the largest gap first. A source with nothing in the four weeks is named under it.
const BRIEF_MAX = 3;
// The week focus's subject, as the brief's evidence key.
const FOCUS_EV = { protein: 'protein', spread: 'protein', sleep: 'sleepdur', kcal: 'kcal', steps: 'steps' };
function briefData(end = todayKey()) {
  return cached('BR' + end, () => {
    const more = [], cut = [], keep = [], T = targets(), P = intakePatterns(end), M = self.markers ? markers(end) : [];
    const days = range(28, end), full = days.filter(k => S.food[k] && isComplete(k));
    const add = (list, w, t, v, ev) => list.push({ w, t, v, ev });
    const by = id => M.find(m => m.id === id);
    // Behaviours the cohorts reward: more of them, while under the band where the benefit levels off.
    const st = by('steps'); if (st?.st != null) (st.st < 2 ? add(more, st.st === 0 ? 0.40 : 0.2, 'Steps', `${st.v} · aim ${fmt(ageYears() >= 60 ? 6000 : 8000)}`, 'steps') : add(keep, 0, 'Steps', `${st.v}`, 'steps'));
    const sm = by('str'); if (sm) (sm.st === 2 ? add(keep, 0, 'Strength training', `${sm.v} min a week`, 'msa') : add(more, sm.st === 0 ? 0.15 : 0.08, 'Strength training', `${sm.v} min a week · aim 30–60`, 'msa'));
    const ae = by('aer'); if (ae) (ae.st === 2 ? add(keep, 0, 'Active minutes', `${ae.v} a week`, 'zones') : add(more, ae.st === 0 ? 0.14 : 0.07, 'Active minutes', `${ae.v}/150 a week`, 'zones'));
    const sl = by('sleep'); if (sl?.st != null) (sl.st === 2 ? add(keep, 0, 'Sleep', `${sl.v} h a night`, 'sleepdur') : sl.at > 9 ? add(cut, 0.05, 'Time asleep', `${sl.v} h · over 9`, 'sleepdur') : add(more, sl.st === 0 ? 0.12 : 0.06, 'Sleep', `${sl.v} h · aim 7–9`, 'sleepdur'));
    const sr = by('sri'); if (sr?.st != null) (sr.st === 2 ? add(keep, 0, 'Sleep regularity', `SRI ${sr.v}`, 'regular') : add(more, sr.st === 0 ? 0.10 : 0.04, 'Regular sleep times', `SRI ${sr.v} · median 81`, 'regular'));
    const sj = by('sjl'); if (sj?.st != null && sj.st < 2) add(cut, sj.st === 0 ? 0.08 : 0.04, 'Weekend clock shift', `${sj.v} h · keep under 1`, 'sjl');
    // Food: protein (daily and at each main meal), fibre, and energy against the target on complete days.
    if (P.pAvg != null && full.length >= 5) (P.pAvg >= T.protein * 0.9 ? add(keep, 0, 'Protein', `${Math.round(P.pAvg)} g`, 'protein') : add(more, 0.13, 'Protein', `${Math.round(P.pAvg)} g · target ${T.protein}`, 'protein'));
    if (!T.step && P.protein && P.protein.pct < 50) add(more, 0.09, 'Protein at each meal', `${P.protein.hit}/${P.protein.tot} meals at ${T.perMeal} g`, 'spread');
    const fb = full.slice(-14).map(k => totals(k).fb).filter(v => v > 0);
    if (fb.length >= 5) (mean(fb) >= T.fibre * 0.9 ? add(keep, 0, 'Fibre', `${Math.round(mean(fb))} g`, 'fibre') : add(more, 0.06, 'Fibre', `${Math.round(mean(fb))} g · target ${T.fibre}`, 'fibre'));
    if (P.avg != null && full.length >= 5) {
      const d = P.avg - T.kcal;
      if (d > T.kcal * OK.kcal) add(cut, 0.2 + d / T.kcal, 'Calories', `${fmt(P.avg)} · target ${fmt(T.kcal)} (+${fmt(d)})`, 'kcal');
      else if (d >= -T.kcal * OK.kcal) add(keep, 0, 'Calories on target', `${fmt(P.avg)} kcal`, 'kcal');
    }
    if (P.weekend && !P.weekend.flat && P.weekend.lo > 100) add(cut, 0.1, 'Weekend eating', `+${fmt(P.weekend.d)} kcal a day (95% ${fmt(P.weekend.lo)} to ${fmt(P.weekend.hi)})`, 'logging');
    // Outcomes the cohorts read: shown where they are off, as the thing the behaviours above move.
    const wh = by('whtr'); if (wh?.st != null && wh.st < 2) add(cut, 0.12, 'Waist', `${wh.v} of height · under 0.5`, 'waist');
    // What your own HRV says, only factors that survived the false-discovery correction.
    if (self.hrvDrivers) for (const f of hrvDrivers(end).factors.filter(f => f.holds)) {
      const v = `HRV ${sign(f.eff, 0)}% ${f.yes} (95% ${sign(f.lo, 0)} to ${sign(f.hi, 0)})`;
      if (f.id === 'ill' || f.id === 'hard' || f.id === 'load') continue;
      (f.eff < 0 ? add(cut, 0.1 + Math.abs(f.eff) / 100, f.x.replace(/ the day before$/, ''), v, 'hrvdrivers') : add(keep, 0, f.x.replace(/ the day before$/, ''), v, 'hrvdrivers'));
    }
    // The week's one focus (week.js) is about the last week, these lists about four. A subject the last week slipped on
    // is not one to "keep", even when four weeks still average well: it would sit beside "Next week: steps to …".
    const we = end === todayKey() ? weekEnd() : weekEnd(new Date(end + 'T12:00')), fev = FOCUS_EV[weekFocus(weekRows(we)).why];
    if (fev) for (let i = keep.length - 1; i >= 0; i--) if (keep[i].ev === fev) keep.splice(i, 1);
    const top = a => a.sort((x, y) => y.w - x.w).slice(0, BRIEF_MAX);
    // Every line's own figure as a number, so the week before can be set beside it (briefChange).
    const all = {};
    for (const x of [...more, ...cut, ...keep]) { x.n = briefNum(x.v); all[x.t] = x; }
    return { more: top(more), cut: top(cut), keep: keep.slice(0, BRIEF_MAX), nMore: more.length, nCut: cut.length, nKeep: keep.length, all };
  });
}
// A line's figure: the first number in it ("3/12 meals" as a share), and how it is shown ("66 g", "3/12").
function briefNum(v) {
  const m = /([+−-]?[\d,]*\.?\d+)(?:\/([\d,]+))?(?: (g|h|kcal|min)\b)?/.exec(String(v).replace(/<[^>]*>/g, ''));
  if (!m) return null;
  const a = parseFloat(m[1].replace(/,/g, '').replace('−', '-')), b = m[2] ? parseFloat(m[2].replace(/,/g, '')) : null;
  return { v: b ? a / b : a, s: m[0], a: m[1], d: b };
}
// What changed: the same line four weeks back from a week ago (briefData on the same facts), as an arrow and its figure.
// Under "Do more" up is the good way, under "Cut down" down; a change under 3% is level. As its words, its colour and
// last week's line ('was'), or "new" when there is nothing to set beside it.
function briefChangeData(x, P, good) {
  const p = P.all[x.t];
  if (!x.n || !p?.n) return { t: 'new', cls: 'new', was: '' };
  const d = x.n.v - p.n.v, lvl = Math.abs(d) <= Math.abs(p.n.v) * 0.03, up = d > 0;
  const cls = lvl ? 'same' : good == null ? '' : (up === (good === 'up')) ? 'good' : 'bad';
  return { t: lvl ? '→ same' : `${up ? '↑' : '↓'} from ${p.n.d && p.n.d === x.n.d ? p.n.a : p.n.s}`, cls, was: `Last week: ${p.v.replace(/<[^>]*>/g, '')}` };
}
function briefChange(x, P, good) {
  const c = briefChangeData(x, P, good);
  return c.cls === 'new' ? `<span class="bchg new">new</span>` : `<span class="bchg ${c.cls}" title="${esc(c.was)}">${esc(c.t)}</span>`;
}
// The three lists as values: each line, its figure, its change and the grade of its evidence; what to keep, with its
// arrow on last week; and the sources with nothing read. briefCard draws them; the shell's Insights shows the same.
function briefCardData() {
  const B = briefData(), P = briefData(shift(todayKey(), -7)), lv = ev => EVID[ev]?.lv || 0;
  // With nothing graded there is nothing to say of any band.
  const none = B.nMore + B.nCut + B.nKeep ? '' : 'Not enough logged yet.';
  const list = (cls, h, a, all, empty) => ({ cls, h, of: all > a.length ? `${a.length} of ${all}` : '', empty: a.length ? '' : empty,
    items: a.map(x => ({ href: `#why-${x.ev}`, t: x.t, v: x.v, lv: lv(x.ev), chg: briefChangeData(x, P, cls === 'more' ? 'up' : 'down') })) });
  const keep = B.keep.map(x => {
    const p = P.all[x.t], d = x.n && p?.n ? x.n.v - p.n.v : null, lvl = d == null || Math.abs(d) <= Math.abs(p.n.v) * 0.03;
    return { href: `#why-${x.ev}`, t: x.t, s: `${x.v}${p ? `; last week ${p.v}` : ''}`, arr: lvl ? '' : d > 0 ? '↑' : '↓' };
  });
  return {
    lists: [list('more', 'Do more', B.more, B.nMore, none || 'Nothing below its evidence band.'), list('cut', 'Cut down', B.cut, B.nCut, none || 'Nothing over its band.')],
    keep: { items: keep, more: B.nKeep > B.keep.length ? `+${B.nKeep - B.keep.length}` : '', empty: B.keep.length ? '' : none || 'Nothing in its best band yet.' },
    gaps: missingData(),
  };
}
function briefCard() {
  const D = briefCardData(), K = D.keep;
  const li = x => `<li><a href="${x.href}"><span class="bt">${esc(x.t)}</span><span class="bv">${x.v} ${x.chg.cls === 'new' ? `<span class="bchg new">new</span>`
    : `<span class="bchg ${x.chg.cls}" title="${esc(x.chg.was)}">${esc(x.chg.t)}</span>`}</span>${x.lv ? `<i class="lv lv${x.lv}" title="Grade of the evidence">${x.lv}</i>` : ''}</a></li>`;
  const list = L => `<div class="bl ${L.cls}"><h3>${L.h}${L.of ? ` <span class="sub">${L.of}</span>` : ''}</h3>${L.items.length ? `<ul>${L.items.map(li).join('')}</ul>` : `<p class="sub">${L.empty}</p>`}</div>`;
  return `<section class="card brief" id="in-brief">${cardHead('Last 4 weeks', 'insight', 'var(--sleep)', why('markers', 'Grades'))}
    ${list(D.lists[0])}
    ${list(D.lists[1])}
    <div class="bl keep"><h3>Keep</h3>${K.items.length
        ? `<div class="bkeep">${K.items.map(x => `<a href="${x.href}" title="${esc(x.s)}">${esc(x.t)}${x.arr ? ` <i class="karr" aria-label="${x.arr === '↑' ? 'up' : 'down'} on last week">${x.arr}</i>` : ''}</a>`).join('')}${K.more
        ? `<span class="sub">${K.more}</span>` : ''}</div>` : `<p class="sub">${K.empty}</p>`}</div>
    ${D.gaps.length ? `<div class="bl gaps"><h3>Not logged</h3><ul>${D.gaps.map(x => `<li><a href="${x.href}"><span class="bt">${esc(x.t)}</span><span class="bv">${esc(x.s)}</span></a></li>`).join('')}</ul></div>` : ''}</section>`;
}
// The week at the top of the brief: the figures Eating and Week used to open on, six tiles, each one tap from its
// detail. The burn the model has learned stands beside what was eaten, so the headline of Eating is here too. As values
// (briefWeek draws them; the shell's Insights shows the same): each tile's figure and unit, its change in words and
// colour, and for the burn its bar and how sure it is.
function briefWeekData() {
  const end = weekEnd(), R = weekRows(end), M = targets().model, g = k => R.rows.find(r => r.key === k), W = R.W;
  const tile = (href, l, [v, u], chg, muted = false) => ({ href, l, v, u, muted, chg, sure: null, fs: '' });
  const same = t => ({ t, cls: 'same' });
  const row = (href, r, l) => r.now == null ? tile(href, l, [DASH, ''], same(`${r.n} of ${r.need} days`), true) : tile(href, l, weekValParts(r, r.now), weekChangeData(r) || same('first week'));
  const wt = W.now == null ? tile('#review-body', 'Weight', [DASH, ''], same(`${W.n} of 3 weigh-ins`), true)
    : tile('#review-body', 'Weight', [String(r1(W.now)), 'kg'], W.change == null ? same('first week') : { t: `${sign(W.change, 1)} kg`, cls: W.change <= 0.05 ? 'good' : W.change > 0.3 ? 'bad' : '' });
  const F = factOf('burn'), learning = F.confidence === 'formula' || F.value == null;
  const burn = { ...tile('#review-energy', 'You burn', [factText('burn'), ''], learning ? same(M.unclean ? 'unclear' : 'learning') : null, learning), sure: burnSureData(M), fs: sureText('burn'), fact: 'burn' };
  const lbl = k => dateLabel(k, { day: 'numeric', month: 'short' });
  return { range: `${lbl(shift(end, -6))} – ${lbl(end)} · vs week before`,
    tiles: [wt, burn, row('#review-energy', g('kcal'), 'Calories'), row('#review-energy', g('protein'), 'Protein'), row('#review-week', g('steps'), 'Steps'), row('#review-week', g('sleep'), 'Sleep')] };
}
function briefWeek() {
  const D = briefWeekData(), M = targets().model;
  const tile = x => `<a class="wkt ${x.muted ? 'muted' : ''}" href="${x.href}"><span class="wkl">${x.l}</span><b class="num">${x.fact ? fact(x.fact) : x.v}${x.u ? ` <i>${x.u}</i>` : ''}</b>` +
    `${x.chg ? `<span class="wkchg ${x.chg.cls}">${x.chg.t}</span>` : ''}${x.fact ? burnSure(M) + sureOf(x.fact) : ''}</a>`;
  return `<div class="bwk"><div class="bwh"><span class="eyebrow">${D.range}</span><a class="link" href="#review-week">Any week ›</a></div>
    <div class="wk">${D.tiles.map(tile).join('')}</div></div>`;
}
// Whether anything in the links holds: a factor that moves your HRV, or a link clear of zero.
function linksHold() {
  return cached('LHOLD', () => (self.hrvDrivers ? hrvDrivers().factors.some(f => f.holds) : false) || allLinks().some(l => l.status === 'clear'));
}
// Until a link holds, Links is this one line on the brief, not a tab of "not clear yet". It opens the full part.
function linksLineData() {
  const D = self.hrvDrivers ? hrvDrivers() : { mornings: 0, tested: 0 }, need = 2 * DRV_MIN;
  return { t: 'No link holds yet', s: D.mornings < need ? `${plural(D.mornings, 'morning check')}, need ~${need}` : `${plural(D.tested, 'factor')} tested`, href: '#review-links' };
}
// One line that opens a part: its words and where it goes.
function lineLink(L) { return `<a class="card tap linkline" href="${L.href}"><span class="grow"><b>${esc(L.t)}</b><span class="sub">${L.s}</span></span><span class="chev">›</span></a>`; }
function linksLine() { return lineLink(linksLineData()); }
// Insights: three parts, four once a link holds. Eating, Week and Tests are folded into the brief (their figures are its top
// row), and so is Links while nothing holds; their full pages still open from the brief, under it, with a way back.
const REVIEW_MORE = { energy: 'Eating', week: 'Week', tests: 'Tests' };
function vReview() {
  const holds = linksHold(), more = holds ? REVIEW_MORE : { ...REVIEW_MORE, links: 'Links' };
  const parts = [['brief', 'Brief'], ['body', 'Body'], ['long', 'Long run'], ...(holds ? [['links', 'Links']] : [])];
  const deep = more[SUB.review] ? SUB.review : null;
  const nav = deep ? `<nav class="subnav" aria-label="Parts of this page">` +
    `<div class="seg">${parts.map(([v, l]) => `<button class="${v === 'brief' ? 'on' : ''}" aria-pressed="${v === 'brief'}" data-act="sub" data-t="review" data-v="${v}">${l}</button>`).join('')}</div>` +
    `</nav>` : subnav('review', parts);
  const on = deep || SUB.review;
  const back = deep ? `<button class="backrow" data-act="sub" data-t="review" data-v="brief">${ic('back')}<span>Brief</span><b>${more[deep]}</b></button>` : '';
  const body = on === 'brief' ? part(briefWeek) + part(briefCard) + part(expLine) + (holds ? '' : part(linksLine)) : on === 'week' ? part(weekPart) : on === 'tests' ? testsPart() : on === 'body' ? part(bodyCard) : on === 'long' ? part(markersCard) : on === 'links' ? part(hrvDriversCard) + part(linksCard) : part(burnCard) + part(patternsCard);
  return `${appbar('Insights', 'What your data says')}
    ${on === 'brief' ? part(checkBanner) : ''}${nav}${part(dueCard, 'review')}${back}${body}${part(checkRow)}`;
}
// Loaded: this file ran to the end.
(self.LOADED ||= []).push('view-review.js');
