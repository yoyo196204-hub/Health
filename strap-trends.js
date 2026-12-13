'use strict';
// Two parts of the strap's page (view-strap.js): Trends, what the strap says over weeks, and Calibrate, how far the
// watch can be trusted against it and when to check again.
//
// Trends read each measure the way the studies behind it do:
//  - Morning HRV as ln RMSSD: its 7-day mean against your own 60-day normal (mean ± half an SD, the smallest worthwhile
//    change; Plews 2012, Buchheit 2014), and its 7-day coefficient of variation, which rises when something is
//    disturbing you before the mean moves (Plews 2012). A week's mean needs 3 or more mornings (Plews 2014).
//  - The aerobic threshold from α1 (Rogers 2021) and heart-rate recovery in the first minute (Cole 1999), each with a
//    Theil–Sen direction and its 95% interval. Recovery is compared only between sessions stopped at a similar heart
//    rate (within 10 bpm of your usual), since it depends on how hard you were going (Buchheit 2009).
// Calibrate keeps the watch honest: Bland–Altman agreement (bias and 95% limits) for resting mornings and shared
// workouts, a check every 6 weeks, and a drift test after each new pair (the latest three against the line so far: their mean outside 1.96·σ/√3 and two of the three each outside the 95% limits, on the same side),
// because watch firmware, strap fit and season change the wrist's error (Bent 2020).

const CAL_DUE = 42;
// ---------- trends ----------
function hrvSeries(days) {
  const ln = {}; for (const k of days) { const h = S.hrv[k]; if (h?.rmssd) ln[k] = Math.log(h.rmssd); }
  return ln;
}
// The newest resting reading, always first: RMSSD and heart rate against your own usual band (ln RMSSD ± half its
// SD, the smallest worthwhile change; Plews 2012) from the same kind and position, and against the reading before.
// One word for what it means, never a paragraph. Tap for the recording.
function latestData(who = 'me') {
  const r = recList({ who }).find(x => (x.kind === 'morning' || x.kind === 'spot') && !x.inc);
  const A = r ? recRead(r)?.A : null;
  // Your morning checks are also kept day by day (synced, imported, or from before recordings existed): when the
  // newest of those is newer than the newest recording, it is the latest reading.
  const ks = who === 'me' ? Object.keys(S.hrv).sort() : [], k = ks[ks.length - 1];
  const kt = k ? (S.hrv[k].t || new Date(k + 'T07:00').getTime()) : 0;
  if (k && (!A || kt > r.t0 + 60000)) {
    const x = S.hrv[k], prev = ks.slice(-31, -1).map(d => S.hrv[d]);
    return { day: k, title: 'Morning check', when: kt, A: { rmssd: x.rmssd, ln: Math.log(x.rmssd), hr: x.hr }, ref: ownRef(Math.log(x.rmssd), prev.map(v => Math.log(v.rmssd))), hrRef: ownRef(x.hr, prev.map(v => v.hr)),
      prev: prev.length ? prev[prev.length - 1] : null, n: prev.length };
  }
  if (!A) return null;
  const peers = recPeers(r, 30).map(x => ({ x, A: recRead(x)?.A })).filter(p => p.A);
  const prev = peers[0];
  return { r, title: recTitle(r), when: r.t0, A, ref: ownRef(A.ln, peers.map(p => p.A.ln)), hrRef: ownRef(A.hr, peers.map(p => p.A.hr)), prev: prev ? { rmssd: prev.A.rmssd, hr: prev.A.hr } : null, n: peers.length };
}
// The newest reading in one word, its tone and what to do: [head, tone, act].
function latestWord(L) {
  const { r, ref, hrRef } = L;
  // Lower HRV with a higher heart rate is the pattern that usually means strain; one alone is the weaker signal.
  const word = ref.word == null ? ['Learning your usual', '', `${L.n} earlier of this kind; a band appears from 7`]
    : ref.word === 'within' ? [`In ${RANGE}`, 'good', VERDICT_DO.go[0]]
    : ref.word === 'above' ? (hrRef.word === 'above' ? ['Higher than usual', 'good', 'Train as planned, and ease off if you feel flat'] : ['Recovered', 'good', 'A good day for a hard session if one is planned'])
    : hrRef.word === 'above' ? ['Under strain', 'bad', 'Keep today easy: rest, a walk or easy cardio'] : ['A little low', 'warn', 'Train as planned but add nothing extra; check again tomorrow'];
  // Your own morning check feeds the day's verdict, so what to do is the verdict's (dayCall in strap-read.js).
  if (L.day && ref.word != null) { const R = readiness(L.day); if (R.level !== 'unknown') word[2] = VERDICT_DO[R.level][0]; }
  // A recording says it in the same words as its own page.
  if (r) { const T = recTakeaway(r, recRead(r)); if (T) { word[0] = T.head; word[2] = T.act.replace(/\.$/, ''); word[1] = T.tone === 'bad' ? 'bad' : T.tone === 'warn' ? 'warn' : T.tone === 'none' ? '' : 'good'; } }
  return word;
}
function latestCard(who = 'me', line = false) {
  const L = latestData(who);
  if (!L) return '';
  const { r, A, ref, prev } = L, d = new Date(L.when), word = latestWord(L);
  const cell = (v, l, d) => `<div><b class="num">${v}</b><span class="sub">${l}</span>${d || ''}</div>`;
  const chg = (a, b, unit, better) => { if (b == null) return ''; const d = a - b, cls = Math.abs(d) < 0.5 ? '' : (d > 0) === (better === 'up') ? 'good' : 'bad'; return `<span class="ltd ${cls}">${sign(d, 0)} ${unit} vs last</span>`; };
  const open = r ? `href="#rec-${r.id}"` : `role="button" tabindex="0" data-act="hrinfo" data-k="${L.day}"`;
  // With the strap on, the live figures lead: the latest reading shrinks to one row.
  if (line) return `<a class="card navrow latestline lv-${word[1]}" ${open}><span class="grow"><span class="nm">${word[0]} · ${r1(A.rmssd)} ms</span><span class="sub">Latest ${esc(L.title.toLowerCase())}, ${esc(dateLabel(dk(d), { weekday: 'short', day: 'numeric', month: 'short' }))}${ref.lo != null ? ` · usual ${bandTxt(ref)} ms` : ''}</span></span><span class="chev">›</span></a>`;
  return `<a class="card latest lv-${word[1]}" ${open}><div class="mh"><div><span class="eyebrow">Latest · ${esc(L.title)} · ${esc(dateLabel(dk(d), { weekday: 'short', day: 'numeric', month: 'short' }))}${L.day && !S.hrv[L.day].t ? '' : ` · ${hm(d.getHours() * 60 + d.getMinutes())}`}</span><h2>${word[0]}</h2></div><span class="chev">›</span></div>
    <div class="ltrow">${cell(`${r1(A.rmssd)}<i>ms</i>`, 'RMSSD', chg(A.rmssd, prev?.rmssd, 'ms', 'up'))}${cell(ref.lo != null ? bandTxt(ref) : DASH, `your usual${ref.n ? `, ${ref.n}` : ''}`)}${cell(`${Math.round(A.hr)}<i>bpm</i>`, 'heart rate', chg(A.hr, prev?.hr, 'bpm', 'down'))}</div>
    <p class="ltact">${word[2]}.</p></a>`;
}
// Morning HRV over 60 days: each morning, the 7-day mean against your usual range, its day-to-day variation, and the
// week's verdict as [tone, head, why, act] (null without 3 mornings this week). Figures only: stuTrends draws them.
function hrvTrend() {
  const now = todayKey(), d60 = range(60), ln = hrvSeries(range(120)), got = d60.filter(k => ln[k] != null);
  if (got.length < 7) return { d60, got: got.length };
  const vals = got.map(k => ln[k]), m = mean(vals), s = sd(vals) || 0, lo = Math.exp(m - 0.5 * s), hi = Math.exp(m + 0.5 * s);
  const roll = {}, cvs = {};
  for (const k of d60) {
    const w = range(7, k).filter(x => ln[x] != null).map(x => ln[x]);
    if (w.length >= 3) roll[k] = Math.exp(mean(w));
    if (w.length >= 4) cvs[k] = sd(w) / mean(w) * 100;
  }
  const dots = Object.fromEntries(got.map(k => [k, Math.exp(ln[k])]));
  const last7 = range(7).filter(k => ln[k] != null), wk = last7.length >= 3 ? Math.exp(mean(last7.map(k => ln[k]))) : null;
  const cvNow = cvs[now] ?? cvs[shift(now, -1)], cvUsual = median(Object.values(cvs));
  const where = wk == null ? null : wk < lo ? 'below' : wk > hi ? 'above' : 'inside';
  const unsettled = cvNow != null && cvUsual != null && cvNow > cvUsual * 1.5;
  const T = wk == null ? null : unsettled ? ['warn', 'Unsettled', `Mornings swung more than usual (${r1(cvNow)}% against ${r1(cvUsual)}%), often a few days before HRV drops.`, 'Hold training steady and protect sleep.']
    : where === 'inside' ? ['good', 'Steady', `${Math.round(wk)} ms this week, inside ${RANGE} (${Math.round(lo)}–${Math.round(hi)}).`, 'Keep the plan.']
    : where === 'above' ? ['good', 'Trending up', `${Math.round(wk)} ms this week, above ${RANGE} (${Math.round(lo)}–${Math.round(hi)}).`, 'A good week to push, if you want to.']
    : ['bad', 'Trending down', `${Math.round(wk)} ms this week, below ${RANGE} (${Math.round(lo)}–${Math.round(hi)}).`, 'Make the next few days easier and sleep more.'];
  return { d60, got: got.length, lo, hi, roll, cvs, dots, last7: last7.length, wk, cvNow: cvNow ?? null, cvUsual, where, T };
}
// A direction once there are 5 points: Theil–Sen per month with its 95% interval, clear when the interval misses 0.
function trendDir(pts) {
  if (pts.length < 5) return { n: pts.length };
  const T = theilSenCI(pts.map(([k, v]) => [gapDays(pts[0][0], k) / 30.4, v]));
  return T ? { n: pts.length, m: T.m, lo: T.lo, hi: T.hi, clear: T.lo > 0 || T.hi < 0 } : { n: pts.length };
}
// The aerobic threshold and first-minute recovery over a year, recovery only from sessions stopped near your usual.
function cardioTrend() {
  const now = todayKey(), ses = [];
  for (const k of Object.keys(S.cardio).sort()) for (const c of S.cardio[k]) if (!c.m) ses.push({ k, ...c });
  const yr = ses.filter(x => gapDays(x.k, now) <= 365);
  const vt = yr.filter(x => x.vt1).map(x => [x.k, x.vt1]);
  const hr0s = yr.filter(x => x.hrr != null).map(x => x.hr0), mid = median(hr0s);
  const hrr = yr.filter(x => x.hrr != null && Math.abs(x.hr0 - mid) <= 10).map(x => [x.k, x.hrr]);
  return { since: yr.length ? yr[0].k : null, vt, mid, hrr, vtDir: trendDir(vt), hrrDir: trendDir(hrr) };
}
function stuTrends() {
  const H = hrvTrend(), { d60 } = H;
  let hrvBody, trendTake = '';
  if (H.got < 7) hrvBody = para(`${plural(H.got, 'morning check')} in the last 60 days. The trend needs 7; your usual range 14. Take one most mornings on waking, lying still.`);
  else {
    const { lo, hi, roll, cvs, dots, wk, cvNow, cvUsual, where } = H;
    const verdict = wk == null ? `Only ${plural(H.last7, 'morning')} this week: a weekly mean needs 3 or more.`
      : `This week's mean <b>${Math.round(wk)} ms</b> is <b>${where}</b> ${RANGE} of ${Math.round(lo)}–${Math.round(hi)} ms.`
        + (cvNow != null && cvUsual != null ? ` Its day-to-day variation is ${r1(cvNow)}% (usually ${r1(cvUsual)}%)${cvNow > cvUsual * 1.5 ? ': <b>unsettled</b>, often the first sign of strain, poor sleep or illness' : ''}.` : '');
    if (wk != null) {
      const { T } = H;
      trendTake = `<section class="card take tk-${T[0]}"><span class="eyebrow">Your last 7 mornings</span><h2>${T[1]}</h2><p>${T[2]}</p><p class="tkact"><b>What to do</b>${T[3]}</p></section>`;
    } else trendTake = `<section class="card take tk-none"><span class="eyebrow">Your last 7 mornings</span><h2>Not enough mornings this week</h2><p>${plural(H.last7, 'morning check')} in 7 days; a trend needs 3.</p><p class="tkact"><b>What to do</b><button class="link" data-act="amstart">Start a morning check</button></p></section>`;
    hrvBody = `${chart({ days: d60, dots, line: roll, band: [lo, hi], fy: v => Math.round(v), c: 'var(--heart)', now: true })}
      ${legend([['dot', 'each morning'], ['line', '7-day mean'], ['band', 'your usual (±½ SD)']])}${wk == null ? para(verdict) : ''}
      ${stats([[`${H.last7}/7`, 'mornings this week'], [`${H.got}`, 'in 60 days'], [cvNow != null ? `${r1(cvNow)}%` : DASH, 'variation, 7 days']], 'three')}`;
  }
  // Cardio: threshold and recovery, each with a direction once there are enough sessions.
  const now = todayKey(), CT = cardioTrend(), { vt, hrr, mid } = CT;
  const dir = (D, unit, better) => {
    if (D.n < 5) return `${plural(D.n, 'session')}; a direction needs 5.`;
    if (D.m == null) return '';
    const T = D;
    return T.clear ? `<b>${T.m > 0 ? 'Rising' : 'Falling'}</b> ${r1(Math.abs(T.m))} ${unit} a month (95% interval ${sign(T.lo, 1)} to ${sign(T.hi, 1)})${Math.sign(T.m) === better ? ', the direction fitness takes' : ''}.`
      : `<b>No clear direction</b> yet (95% interval ${sign(T.lo, 1)} to ${sign(T.hi, 1)} ${unit} a month).`;
  };
  const sparkDays = CT.since ? range(Math.min(365, gapDays(CT.since, now) + 1)) : [];
  const vtBody = vt.length ? `${vt.length >= 2 ? chart({ days: sparkDays, dots: Object.fromEntries(vt), fy: v => Math.round(v), c: 'var(--move)', h: 120 }) : ''}${para(`Latest <b>${vt[vt.length - 1][1]} bpm</b>. ${dir(CT.vtDir, 'bpm', 1)}`)}`
    : para('Not found yet. A cardio session that starts easy and climbs steadily past moderate (20 minutes or more) lets α1 cross 0.75.');
  const hrrBody = hrr.length ? `${hrr.length >= 2 ? chart({ days: sparkDays, dots: Object.fromEntries(hrr), fy: v => Math.round(v), c: 'var(--move)', h: 120 }) : ''}${para(`Latest <b>${hrr[hrr.length - 1][1]} bpm</b> in the first minute, from sessions stopped near ${Math.round(mid)} bpm. ${dir(CT.hrrDir, 'bpm', 1)} Under 12 bpm after hard effort is worth mentioning to a doctor (Cole 1999).`)}`
    : para('End a cardio session with the Recovery minute, standing still, to measure it.');
  return `${trendTake}${sec('Morning HRV', hrvBody, { why: ['hrv', 'How it is read'] })}
    ${sec('Aerobic threshold', vtBody, { why: ['dfa', 'The method'] })}
    ${sec('Heart-rate recovery', hrrBody, { why: ['hrr', 'Why it matters'] })}`;
}

// ---------- calibrate ----------
// Every pair of a strap reading and the watch's for the same thing, with its date.
function calPairs() {
  return cached('calPairs', () => {
    const now = todayKey();
    const rest = Object.keys(S.hrv).filter(k => rhrBase(k) != null && gapDays(k, now) <= 180).sort().map(k => ({ k, w: S.rhr[k], s: S.hrv[k].hr }));
    const ex = [];
    for (const k of Object.keys(S.cardio).sort()) for (const c of S.cardio[k]) { const p = c.t && S.pairs[c.t]; if (p && p.n >= 20) ex.push({ k, w: p.a, s: c.avg }); }
    // Resting pairs taken on purpose: the strap and the watch over the same 3 still minutes. The watch's own minutes
    // from Health Connect win over a number typed from the watch face (that is one glance, not an average).
    const same = Object.keys(S.calr || {}).sort().map(t => { const x = S.calr[t], w = x.h?.a ?? x.w; return w == null ? null : { k: dk(new Date(+t)), t, w, s: x.s, src: x.h ? 'hc' : 'typed', n: x.h?.n }; })
      .filter(x => x && gapDays(x.k, now) <= 365);
    return { rest, ex, same };
  });
}
// When to check again, and whether the latest pairs have moved away from the correction in use.
function calState() {
  const C = calibration(), P = calPairs(), now = todayKey();
  const last = a => a.length ? a[a.length - 1].k : null, lastEx = last(P.ex), lastRest = last(P.rest);
  const age = lastEx ? gapDays(lastEx, now) : null;
  let drift = null;
  if (P.ex.length >= LINE_N + 3) {
    // The latest three against the correction made from the pairs before them.
    const old = P.ex.slice(0, -3), L = exLine(old.map(x => [x.w, x.s])), E = agreement(old.map(x => [x.w, x.s]));
    const fix = w => L.on ? L.m * w + L.b : w - E.bias, res = P.ex.slice(-3).map(x => x.s - fix(x.w)), off = mean(res);
    // Drift needs both, so one odd session (a loose band, a cold wrist) never flags it:
    //  1. the three together sit outside what chance allows for a mean of three: |mean| > 1.96·σ/√3;
    //  2. at least two of the three are each outside the 95% limits, on the same side.
    const sd = L.on ? L.se : (E.sd || 0), lim = 1.96 * sd;
    if (sd > 0) {
      const side = Math.sign(off), beyond = res.filter(r => Math.abs(r) > lim && Math.sign(r) === side).length;
      drift = { off, lim, meanLim: 1.96 * sd / Math.sqrt(3), beyond, out: Math.abs(off) > 1.96 * sd / Math.sqrt(3) && beyond >= 2 };
    }
  }
  const due = !P.ex.length ? 'never' : drift?.out ? 'drift' : age > CAL_DUE ? 'due' : 'ok';
  return { C, P, lastEx, lastRest, age, drift, due };
}
// Bland–Altman: the difference (watch − strap) against the mean of the two, with the bias and its 95% limits.
function baPlot(P, C) {
  const pts = P.rest.map(x => ({ ...x, r: 1 })).concat(P.same.map(x => ({ ...x, q: 1 })), P.ex);
  if (pts.length < 3) return '';
  const xs = pts.map(p => (p.w + p.s) / 2), ys = pts.map(p => p.w - p.s);
  // Each kind has its own bias and limits, drawn only across the heart rates it covers.
  const span = a => a.length ? [Math.min(...a.map(p => (p.w + p.s) / 2)) - 3, Math.max(...a.map(p => (p.w + p.s) / 2)) + 3] : null;
  const groups = [[C.rest, span(P.rest)], [agreement(P.same.map(x => [x.w, x.s])), span(P.same)], [C.ex, span(P.ex)]].filter(([A, sp]) => A.bias != null && sp);
  const lines = groups.flatMap(([A]) => [A.bias, A.lo, A.hi]);
  let x0 = Math.min(...xs) - 5, x1 = Math.max(...xs) + 5, y0 = Math.min(...ys, ...lines, -5) - 2, y1 = Math.max(...ys, ...lines, 5) + 2;
  const W = 340, H = 180, L = 30, R = 8, T = 8, B = 22, X = v => L + (v - x0) / (x1 - x0) * (W - L - R), Y = v => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  let s = `<svg class="chart baplot" viewBox="0 0 ${W} ${H}" role="img" aria-label="Watch minus strap against their mean">`;
  s += niceTicks(y0, y1).map(v => `<line class="grid" x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/><text x="0" y="${(Y(v) + 3.5).toFixed(1)}">${v > 0 ? '+' : ''}${v}</text>`).join('');
  s += `<line class="zero" x1="${L}" x2="${W - R}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}"/>`;
  for (const [A, [a, b]] of groups) s += [[A.bias, 'bias'], [A.lo, 'loa'], [A.hi, 'loa']].map(([v, c]) => `<line class="${c}" x1="${X(a).toFixed(1)}" x2="${X(b).toFixed(1)}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/>`).join('');
  s += pts.map((p, i) => { const tt = `<title>${dateLabel(p.k)}: watch ${Math.round(p.w)}, strap ${Math.round(p.s)}</title>`, st = `style="--d:${Math.min(i, 30) * 20}ms"`;
    return p.q ? `<rect class="same" ${st} x="${(X(xs[i]) - 3.4).toFixed(1)}" y="${(Y(ys[i]) - 3.4).toFixed(1)}" width="6.8" height="6.8" rx="1">${tt}</rect>`
      : `<circle class="${p.r ? 'hollow' : ''}" ${st} cx="${X(xs[i]).toFixed(1)}" cy="${Y(ys[i]).toFixed(1)}" r="3.2">${tt}</circle>`; }).join('');
  s += niceTicks(x0, x1).map(v => `<text class="x" x="${X(v).toFixed(1)}" y="${H - 5}" text-anchor="middle">${v}</text>`).join('');
  return s + '</svg>' + legend([['dot hollow', 'morning check vs watch resting'], ['sq', 'resting pair, same minutes'], ['dot', 'shared workouts'], ['line', 'bias'], ['dash', '95% limits']]);
}
function stuCal() {
  const K = calState(), { C, P } = K;
  const status = ({ never: () => ['Not calibrated', 'No paired workout yet: watch heart rate is used as it reads.', 'bad'],
    due: () => ['Check overdue', `Last checked ${plural(K.age, 'day')} ago; the rule is every ${CAL_DUE / 7} weeks, because wrist error shifts with firmware, band fit and season. One paired cardio session.`, 'mid'],
    drift: () => ['The watch has drifted', `The last three shared workouts average ${sign(K.drift.off, 1)} bpm off the correction (chance allows ±${r1(K.drift.meanLim)} for three), and ${K.drift.beyond} of them are each outside its ±${Math.round(K.drift.lim)} bpm limits. Two or three more paired sessions re-fit it.`, 'bad'],
    ok: () => ['Calibrated', `Last checked ${dateLabel(K.lastEx, { day: 'numeric', month: 'long' })}; due again around ${dateLabel(shift(K.lastEx, CAL_DUE), { day: 'numeric', month: 'long' })}.`, 'good'] })[K.due]();
  const row = (label, A, need) => `<tr><td>${label}</td><td>${A.n}</td><td>${A.bias == null ? `${need - A.n} more` : `${sign(A.bias, 1)} bpm`}</td><td>${A.lo == null ? DASH : `${sign(A.lo, 0)} to ${sign(A.hi, 0)}`}</td></tr>`;
  return `<section class="block calstat ${status[2]}"><div class="mh"><div><div class="eyebrow">Amazfit against the H9</div><h2>${status[0]}</h2></div>${why('devices', 'How this works')}</div>${para(status[1], 'sub small')}
      <table class="cal"><tr><th></th><th>Pairs</th><th>Watch reads</th><th>95% within</th></tr>${row('Mornings', C.rest, 5)}${row('At rest, same minutes', agreement(P.same.map(x => [x.w, x.s])), 5)}${row('Workouts', C.ex, 3)}</table>
      ${C.lineOn ? para(`In use: strap = ${C.line.m.toFixed(2)} × watch ${C.line.b < 0 ? '−' : '+'} ${Math.round(Math.abs(C.line.b))}, within ±${Math.round(1.96 * C.line.se)} bpm (95%).`) : C.exOn ? para(`In use: watch workout heart rate shifted by ${sign(-C.ex.bias, 1)} bpm.`) : ''}
      ${baPlot(P, C)}
      <details class="inner"><summary>Reading the rows and the plot</summary>${para('Mornings: the strap\'s morning check against the watch\'s own resting figure for that day, which corrects that figure. At rest, same minutes: both read over the same 3 still minutes, which is how close the watch\'s sensor is at rest. Workouts: shared cardio sessions.', 'sub small')}${para('Each dot is one reading taken with both: how far the watch was from the strap (up: watch higher) at that heart rate. A cloud that tilts means the watch errs more as effort rises.', 'sub small')}</details></section>
    ${calBandSection()}
    ${calrSection()}`;
}

// ---------- a resting pair ----------
// The watch at rest against the strap over the same minutes. Five minutes sitting or lying still: the first two let
// heart rate settle after moving, the strap's beats over the last three are averaged (corrected as every recording is),
// and the watch's own readings for exactly those three minutes come from Health Connect at the next sync. Outside a
// workout the watch reads about once a minute, so 3 readings are the least that count; starting a workout on the watch
// makes it read every second. Until then, what the watch face shows at the end can be typed in.
const CALR_DUR = 300, CALR_WIN = 180;
const CALR = { t0: 0, timer: null, res: null, msg: '' };
const NOBT = 'This browser has no Bluetooth, so it cannot read the strap. Open Health in the Android app (or Chrome on Android) with the strap on to record it. Pairs recorded there show here once moved across.';
function calrStart() {
  const no = m => { CALR.msg = m; buzz('warn'); render(); return false; };
  if (!strapSupported()) { toast('No Bluetooth in this browser'); return no('nobt'); }
  if (HR.conn !== 'on') { toast('Connect the strap first'); return no('Connect the strap first (Connect, at the top), then press Record again. Wet the electrodes: it only wakes on skin.'); }
  if (HR.mode) { toast('A session is already running'); return no('A strap session is running. Stop it first: a resting pair needs the strap to itself.'); }
  if (WEAR.who !== 'me') { toast('Only your own readings calibrate your watch'); return no('Switch Wearing it back to You: a resting pair calibrates your own watch.'); }
  clearInterval(CALR.timer);
  Object.assign(CALR, { t0: Date.now(), res: null, msg: '' });
  keepAwake(true); buzz('tick'); sfx('start');
  CALR.timer = setInterval(calrTick, 1000);
  render();
  $('#calr_t')?.closest('section')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  return true;
}
function calrStop(why) {
  clearInterval(CALR.timer); CALR.timer = null; CALR.t0 = 0; keepAwake(false);
  CALR.msg = why || '';
  if (why) buzz('warn');
  render();
}
function calrTick() {
  const now = Date.now(), el = (now - CALR.t0) / 1000;
  if (HR.conn !== 'on' || now - HR.last > 15000) return calrStop('Lost the strap, so nothing was saved. Wet the electrodes, check the strap is snug and start again.');
  if (HR.offSkin && now - HR.offSkin > 12000) return calrStop('The strap lost skin contact for over 12 seconds, so nothing was saved. Wet the electrodes and start again.');
  if (el >= CALR_DUR) return calrDone();
  const t = $('#calr_t'), ph = $('#calr_ph'), bar = $('#calr_bar'), hr = $('#calr_hr');
  if (t) t.textContent = clock(CALR_DUR - el);
  if (ph) ph.textContent = el < CALR_DUR - CALR_WIN ? `Settling: sit or lie still, breathe normally. Measuring starts in ${clock(CALR_DUR - CALR_WIN - el)}.` : 'Measuring: stay still. The watch is reading these same minutes.';
  if (bar) bar.style.width = `${(el / CALR_DUR * 100).toFixed(1)}%`;
  if (hr) hr.textContent = HR.bpm ?? DASH;
  if (Math.floor(el) === CALR_DUR - CALR_WIN) { buzz('tick'); sfx('start'); }
}
// The strap's part of the pair, from the beats of the last three minutes; false when they are too few or too noisy.
function calrFromBeats(t0, beats = HR.beats) {
  const ws = t0 + (CALR_DUR - CALR_WIN) * 1000, we = ws + CALR_WIN * 1000;
  const rr = beats.filter(b => b[0] >= ws && b[0] < we).map(b => b[1]);
  if (rr.length < CALR_WIN * 0.6) return { ok: false, why: `Only ${rr.length} beats arrived in the last three minutes; the strap was not reading steadily. Nothing was saved.` };
  const C = rrClean(rr);
  if (C.bad > 0.1) return { ok: false, why: `${Math.round(C.bad * 100)}% of the beats needed correcting (over 10%): too noisy to calibrate against. Wet the electrodes and keep still.` };
  return { ok: true, ws, s: 60000 / mean(C.rr), q: Math.round((1 - C.bad) * 100) };
}
function calrDone() {
  const t0 = CALR.t0, R = calrFromBeats(t0);
  clearInterval(CALR.timer); CALR.timer = null; CALR.t0 = 0; keepAwake(false);
  if (!R.ok) { CALR.msg = R.why; buzz('warn'); return render(); }
  S.calr[String(R.ws)] = { s: r1(R.s), d: CALR_WIN, q: R.q };
  CALR.res = String(R.ws); CALR.msg = '';
  save(); buzz('done'); sfx('done');
  render();
}
function calrRemove(key) {
  const was = S.calr[key];
  if (!was) return;
  delete S.calr[key]; if (CALR.res === key) CALR.res = null; save(); render();
  toast('Pair removed', 5000, { label: 'Undo', fn: () => { S.calr[key] = was; save(); render(); } });
}
function calrType(key) {
  const v = num($('#calr_w')?.value, 30, 200);
  if (v == null || !S.calr[key]) { buzz('warn'); toast('A heart rate between 30 and 200'); return; }
  S.calr[key].w = Math.round(v); save(); buzz('done'); render();
}
// One resting pair, read out: the strap, the watch (from Health Connect, typed, or still to come), the difference.
function calrCard(key) {
  const x = S.calr[key];
  if (!x) return '';
  const w = x.h?.a ?? x.w, when = new Date(+key);
  const sparse = !x.h && x.hn != null;
  const watch = x.h ? `<b>${r1(x.h.a)} bpm</b> from ${plural(x.h.n, 'watch reading')} in Health Connect` : x.w != null ? `<b>${x.w} bpm</b>, typed from the watch face (one glance${sparse ? '' : '; the watch\'s own minutes replace it at the next sync'})` : sparse ? 'too few readings to count' : 'not here yet';
  // The watch has synced past these minutes but read too rarely in them: why, and what works instead.
  const few = sparse ? `<p class="flag small">Health Connect has ${x.hn === 0 ? 'no watch reading' : plural(x.hn, 'watch reading')} in those 3 minutes; 3 are needed. Outside a workout the Bip reads heart rate only every few minutes, unless Zepp's heart-rate monitoring is set to every minute${x.w == null ? ', so this pair will not get one by itself' : ''}. Next time, start a workout on the watch (Indoor walking or Free training) before the 5 minutes: it then reads every second. ${x.w == null ? 'For this one, type what the watch face showed, if you saw it.' : ''}</p>` : '';
  const diff = w != null ? `<p class="calrdiff">Watch − strap: <b class="num">${sign(w - x.s, 1)} bpm</b></p>` : '';
  const ask = x.h ? '' : `<div class="calrw"><label for="calr_w">What the watch showed at the end, bpm</label><div class="row"><input id="calr_w" type="number" inputmode="numeric" min="30" max="200" value="${x.w ?? ''}" placeholder="e.g. 64"><button class="ghost small" data-act="stucalw" data-v="${key}">Save</button></div>
    <p class="sub small">${NATIVE ? `Or open ${watchApp()} so the watch syncs, then come back: Health reads those three minutes from Health Connect by itself.` : 'In the Android app the watch\'s own minutes are read from Health Connect at the next sync.'}</p></div>`;
  return `<div class="calrres"><div class="eyebrow">${dateLabel(dk(when), { day: 'numeric', month: 'short' })} · ${hm(when.getHours() * 60 + when.getMinutes())}–${hm(when.getHours() * 60 + when.getMinutes() + x.d / 60)}</div>
    <p>Strap: <b>${r1(x.s)} bpm</b> over ${x.d / 60} minutes${x.q != null ? `, ${x.q}% of beats clean` : ''}.</p><p>Watch: ${watch}.</p>${diff}${few}${ask}
    <div class="rowb"><button class="ghost small" data-act="stucalx" data-v="${key}">Remove this pair</button></div></div>`;
}
function calrSection() {
  const P = calPairs(), n = P.same.length;
  if (CALR.t0) {
    const el = (Date.now() - CALR.t0) / 1000;
    return sec('A resting pair', `<div class="calrrun"><div class="calrtop"><b class="num" id="calr_t">${clock(CALR_DUR - el)}</b><span class="sub">left · strap <b class="num" id="calr_hr">${HR.bpm ?? DASH}</b> bpm</span></div>
      <div class="calrbar"><i id="calr_bar" style="width:${(el / CALR_DUR * 100).toFixed(1)}%"></i><b style="left:${((CALR_DUR - CALR_WIN) / CALR_DUR * 100).toFixed(1)}%"></b></div>
      <p class="sub" id="calr_ph">${el < CALR_DUR - CALR_WIN ? 'Settling: sit or lie still, breathe normally.' : 'Measuring: stay still.'}</p></div>
      <div class="rowb"><button class="ghost" data-act="stucalstop">Stop, keep nothing</button></div>`);
  }
  // The newest pair still waiting for the watch, so it can be finished, or the one just recorded.
  const waiting = Object.keys(S.calr || {}).sort().reverse().find(t => !S.calr[t].h && S.calr[t].w == null && Date.now() - +t < 3 * DAY);
  const show = CALR.res && S.calr[CALR.res] ? CALR.res : waiting;
  const msg = CALR.msg === 'nobt' ? NOBT : CALR.msg && CALR.msg !== 'nobt-cardio' ? CALR.msg : '';
  const rest = [['Both on', 'Watch snug two fingers above the wrist bone; strap wet and centred. Starting a workout on the watch (Indoor walking or Free training) makes it read every second instead of once a minute.'],
    ['5 min still', 'Sit or lie down and stay still. The first 2 minutes settle; the strap averages the last 3.'],
    ['The watch', 'Its readings of those same 3 minutes come from Health Connect at the next sync. Outside a workout the Bip reads only every few minutes, too rarely for 3 minutes; a workout on the watch fixes that. Without one, type what the watch face shows at the end.']];
  const ride = [['5 min', 'Stand or sit still'], ['10 min', 'Easy: you could sing'], ['10 min', 'Moderate: you can talk in sentences'], ['5 min', 'Hard: a few words at a time'], ['3 min', 'Stand still to recover']];
  const ol = a => `<ol class="calsteps">${a.map(([t, d], i) => `<li style="--d:${i * 50}ms"><b class="num">${t}</b><span>${d}</span></li>`).join('')}</ol>`;
  // Both ways of pairing in one card: what each gives, the two buttons, and how to do each behind one tap.
  return sec('Record a pair', `${para(`Wear watch and strap together: 5 min still (${n} of 5 so far), or a 33-minute cardio session.`, 'sub')}
    <details class="inner"><summary>How, step by step</summary><h3>A resting pair</h3>${ol(rest)}<h3>A paired session</h3>${ol(ride)}
      ${para('Start a workout on the watch and Cardio here at the same moment. Three sessions spread the line across the range of efforts.', 'sub small')}</details>
    ${msg ? `<p class="flag msg" role="status">${esc(msg).replace(/^Connect the strap first/, '<b>Connect the strap first</b>')}</p>` : ''}
    ${CALR.msg === 'nobt-cardio' ? `<p class="flag msg">${NOBT}</p>` : ''}
    <div class="rowb duo2"><button class="solid" data-act="stucalr">Resting pair</button><button class="solid" data-act="stucal">Paired session</button></div>
    ${strapSupported() && HR.conn !== 'on' ? '<div class="rowb"><button class="ghost" data-act="hrconnect">Connect the strap</button></div>' : ''}
    ${show ? calrCard(show) : ''}`, { why: ['devices', 'How this works'] });
}

// ---------- agreement by intensity ----------
// Wrist error grows with effort (Bent 2020; Gillinov 2017), so one bias for "workouts" hides where the watch is fine
// and where it is not. Each minute of a strap cardio session that the watch also read is put in a band by the strap's
// heart rate as a share of heart-rate reserve (Karvonen: easy under 60%, moderate 60–80%, hard over 80%), and the
// resting pairs make the rest band. Only steady minutes count (the strap within 10 bpm of the minute before), because
// in a change of pace the wrist lags behind and that lag is not the error being asked about.
// Minutes from one session are not independent: limits from them alone come out too narrow (Bland & Altman 2007). So a
// band needs 20 minutes from at least 3 sessions, the bias's own 95% interval is taken across sessions, and the limits
// use the spread of every minute, which holds both the within- and between-session parts.
const BAND_DEF = [['rest', 'Rest'], ['easy', 'Easy', '< 60%'], ['mod', 'Moderate', '60–80%'], ['hard', 'Hard', '> 80%']];
function strapMinutes(tr) {
  const out = [];
  for (let i = 0; i * 12 + 12 <= tr.length; i++) { const v = tr.slice(i * 12, i * 12 + 12).filter(Boolean); out.push(v.length >= 9 ? mean(v) : null); }
  return out;
}
function calBands() {
  return cached('calBands', () => {
    const H = hrProfile(), R = Math.max(20, H.max - H.rest), by = { rest: [], easy: [], mod: [], hard: [] };
    for (const x of calPairs().same) by.rest.push({ w: x.w, s: x.s, g: x.t });
    for (const k of Object.keys(S.cardio)) for (const c of S.cardio[k]) {
      const W = c.t && S.wmin?.[c.t];
      if (!W || !c.tr) continue;
      const M = strapMinutes(c.tr);
      for (let i = 0; i < Math.min(M.length, W.length); i++) {
        if (M[i] == null || W[i] == null || i === 0 || M[i - 1] == null || Math.abs(M[i] - M[i - 1]) > 10) continue;
        const f = (M[i] - H.rest) / R;
        by[f < 0.6 ? 'easy' : f <= 0.8 ? 'mod' : 'hard'].push({ w: W[i], s: M[i], g: c.t });
      }
    }
    const bpm = f => Math.round(H.rest + f * R);
    return BAND_DEF.map(([id, label, pct]) => {
      const pts = by[id], A = agreement(pts.map(p => [p.w, p.s])), groups = {};
      for (const p of pts) (groups[p.g] ||= []).push(p.w - p.s);
      const gm = Object.values(groups).map(mean), ng = gm.length;
      const enough = id === 'rest' ? pts.length >= 5 : pts.length >= 20 && ng >= 3;
      const bse = ng >= 2 ? sd(gm) / Math.sqrt(ng) : null, tc = ng >= 2 ? t975(ng - 1) : null;
      const range = id === 'rest' ? '' : id === 'easy' ? `under ${bpm(0.6)}` : id === 'mod' ? `${bpm(0.6)}–${bpm(0.8)}` : `over ${bpm(0.8)}`;
      const worst = A.lo == null ? null : Math.max(Math.abs(A.lo), Math.abs(A.hi));
      const verdict = !enough ? 'need' : worst <= 10 && Math.abs(A.bias) <= 3 ? 'trust' : worst <= 15 ? 'rough' : 'off';
      return { id, label, pct, range, n: pts.length, sessions: id === 'rest' ? pts.length : ng, A, enough, verdict, blo: bse != null && id !== 'rest' ? A.bias - tc * bse : null, bhi: bse != null && id !== 'rest' ? A.bias + tc * bse : null };
    });
  });
}
function calBandSection() {
  const B = calBands(), H = hrProfile();
  const word = { trust: ['Trust it', 'good'], rough: ['Roughly', 'mid'], off: ['Not for zones', 'bad'], need: ['Needs more pairs', ''] };
  const rows = B.map(b => {
    const [w, cls] = word[b.verdict], need = b.id === 'rest' ? `${Math.max(0, 5 - b.n)} pairs to go` : [b.n < 20 ? `${20 - b.n} min` : '', b.sessions < 3 ? plural(3 - b.sessions, 'session') : ''].filter(Boolean).join(' · ') + ' to go';
    return `<tr><td>${b.label}<span class="sub small">${b.range ? `${b.range} bpm` : 'still'}</span></td><td>${b.id === 'rest' ? b.n : `${b.n}<span class="sub small">${plural(b.sessions, 'session')}</span>`}</td>
      <td>${b.A.bias == null ? DASH : `${sign(b.A.bias, 1)}`}</td><td>${b.A.lo == null ? DASH : `${sign(b.A.lo, 0)} to ${sign(b.A.hi, 0)}`}</td><td class="bv ${cls}">${b.enough ? w : need}</td></tr>`;
  }).join('');
  const ok = B.filter(b => b.verdict === 'trust').map(b => b.label.toLowerCase()), bad = B.filter(b => b.verdict === 'off' || b.verdict === 'rough').map(b => b.label.toLowerCase());
  const line = !B.some(b => b.enough) ? 'Not enough pairs in any band yet. Resting pairs fill the first row; each paired cardio session fills the others, minute by minute, once the watch\'s minutes are synced.'
    : `${ok.length ? `Trust the watch: <b>${ok.join(', ')}</b> (95% of its readings within ±10 bpm of the strap). ` : ''}${bad.length ? `Not for zones: <b>${bad.join(', ')}</b>; there, read effort from the strap, or take the watch as rough.` : ''}`;
  const ci = B.filter(b => b.enough && b.blo != null).map(b => `${b.label.toLowerCase()} ${sign(b.blo, 1)} to ${sign(b.bhi, 1)}`).join('; ');
  // No band has a single minute yet: what it needs, in one line, instead of a table of dashes.
  if (!B.some(b => b.n)) return `<p class="sub small calneed">Trust by effort appears after 5 resting pairs and 3 paired sessions. ${why('calband', 'How this is read')}</p>`;
  return sec('Where the watch can be trusted', `<table class="cal bands"><tr><th></th><th>Minutes</th><th>Bias</th><th>95% within</th><th></th></tr>${rows}</table>
    ${para(line)}${ci ? para(`The bias itself, across sessions (95% interval): ${ci} bpm.`, 'sub small') : ''}
    <details class="inner"><summary>How the bands are cut</summary>${para(`Bands by the strap's heart rate as a share of your reserve (resting ${H.rest}, maximum ${H.max}). Only steady minutes count. "Trust it" means bias within ±3 bpm and 95% of single readings within ±10 bpm, about half the width of one zone; that cut-off is this app's, not a standard.`, 'sub small')}</details>`, { why: ['calband', 'How this is read'] });
}
// One line on the strap's Live part when a check is due, so it is not forgotten.
function calNudgeText() {
  const K = calState();
  if (K.due === 'ok' || (K.due === 'never' && !Object.keys(S.rhr).length)) return null;
  return K.due === 'drift' ? 'The watch has drifted from the strap.' : K.due === 'never' ? 'Calibrate the watch to the strap.' : 'Time to check the watch against the strap.';
}
function calNudge() {
  if (STU.run || HR.mode) return '';
  const t = calNudgeText();
  return t ? `<a class="callout lite2 calnudge" href="#strap-cal" data-act="stupart" data-v="cal"><span><b>${t}</b> One paired cardio session ›</span></a>` : '';
}
// Loaded: this file ran to the end.
(self.LOADED ||= []).push('strap-trends.js');
