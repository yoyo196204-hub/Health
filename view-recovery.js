'use strict';
// Recovery: one verdict for today, the morning check, and the trends behind it.

const VERDICT = VERDICT_DO;
// No night from the watch: the one step that brings it, in place of a dash.
function nightHint() {
  if (!NATIVE) return "";
  return `<p class="sub small hint">No night synced. Open ${watchApp()}, then pull down here.${NATIVE && watchAppHere() ? ` <button class="link" data-act="zepp">Open ${watchApp()}</button>` : ''}</p>`;
}
// Recovery as one number, in its zone, with every part it is made of: each part against your usual, the dot
// left of centre when it counts against today. Tap a part for its section.
// Each part of the number: its value against your usual (z, left of centre counts against today), and the section
// it is read in. The four parts are always listed: one that has nothing today says so, in its place, instead of vanishing.
function heroParts(RS) {
  const sec = { hrv: 'rc-hrv', whrv: 'rc-night', rhr: 'rc-rhr', sleep: 'rc-sleep', br: 'rc-night' };
  return RS.parts.map(p => ({ l: p.label, note: p.note, v: p.val, z: clamp(p.z, -2.5, 2.5), to: sec[p.id] })).concat([
    [['hrv', 'whrv'], 'HRV', 'rc-hrv', strapInUse() ? 'do a morning check' : watchSends('hrv', 'hv') ? `sync ${watchApp()}` : `${watchApp()} sends none`],
    [['rhr'], 'Resting HR', 'rc-rhr', 'none yet today'],
    [['sleep'], 'Sleep', 'rc-sleep', `sync ${watchApp()}`], [['br'], 'Breathing', 'rc-night', watchSends('breathing', 'br') ? `sync ${watchApp()}` : `${watchApp()} sends none`],
  ].filter(([ids]) => !RS.parts.some(p => ids.includes(p.id))).map(([, l, to, why]) => ({ l, note: why, v: DASH, z: null, to })));
}
function recoveryHero() {
  const RS = recoveryScore(), R = RS.R, [head, sub] = VERDICT[R.level], [zw, zc] = ZONE[R.level];
  const parts = heroParts(RS).map(p => {
    if (p.z == null) return `<button class="part rowbtn none" data-act="jump" data-to="${p.to}"><span class="pl">${p.l}<i>${p.note}</i></span><span class="zmeter"></span><b>${DASH}</b></button>`;
    const z = p.z, c = z <= -1 ? 'var(--bad)' : z <= -0.5 ? 'var(--mid)' : 'var(--good)';
    return `<button class="part rowbtn" data-act="jump" data-to="${p.to}"><span class="pl">${p.l}<i>${esc(p.note)}</i></span><span class="zmeter" style="--c:${c}"><i style="left:${(50 + z * 20).toFixed(1)}%"></i></span><b>${p.v}</b></button>`;
  }).join('');
  const O = RS.only, on = (RS.signals || []).filter(x => x.on).length;
  const inner = RS.score != null ? `<b class="num">${fact('recovery')}</b><span>recovery</span>${pips(RS.signals)}`
    : O ? `<b class="num">${O.n}<small>${O.u === 'hours' ? '' : ' ' + O.u}</small></b><span>${O.id === 'whrv' ? 'HRV' : O.label}</span>${pips(RS.signals)}` : `<b>${DASH}</b><span>learning</span>`;
  // What it rests on, and plainly when the strap you own has not been used: recovery then runs on the watch alone.
  const note = factOf('recovery').note;
  const rests = `${sureOf('verdict')}.${O && RS.score == null ? ` ${O.label} ${O.val}, ${O.word}.` : ''}${note ? ` ${note}` : ''}`;
  return `<section class="card rhero lv-${R.level}" style="--c:${zc}">
    <div class="rh-top">${ring('rec', RS.score != null ? RS.score / 100 : 0, { c: zc, size: 112, stroke: 9, glow: RS.score != null, inner })}
      <div><span class="zone">${fact('verdict')}</span><h2>${head}</h2><p class="sub">${sub}</p></div></div>
    ${parts ? `<div class="parts">${parts}</div>` : ''}
    ${R.why.length ? `<ul class="reasons">${R.why.map(([, t, ev]) => `<li><a href="#why-${ev}">${t}</a></li>`).join('')}</ul>` : ''}
    <p class="sub small amline">${rests ? rests + ' ' : ''}${S.hrv[todayKey()] ? `Morning check done · ${r1(S.hrv[todayKey()].rmssd)} ms. ` : ''}${why('score', 'How the number is made')}</p>
    ${amCardDue() || S.hrv[todayKey()] ? '' : strapState().owned ? `<div class="rowb"><button class="solid" data-act="amstart">Start morning check</button></div>`
      : NATIVE && watchAppHere() && !R.src.night ? `<div class="rowb"><button class="solid" data-act="zepp">Sync ${watchApp()}</button></div>` : ''}
    ${R.src.night ? '' : nightHint()}</section>`;
}
// How well the usual range is pinned down: the 95% interval of its middle (1.96 SD over the root of the checks it rests
// on), against ±10% of it. A few checks: wide; four weeks of them: narrow.
function hrvRangeSure(V) { const s = Math.log(V.hi / V.lo), n = Math.max(1, Math.min(V.n, 28)); return 1.96 * s / Math.sqrt(n) / 0.1; }
// The figures behind the HRV card, for the page (hrvSection) and the shell (native.js shellHeart) alike.
function hrvData() {
  const V = hrvState(), days = range(30), dots = {}, line = {};
  for (const k of days) {
    if (S.hrv[k]) dots[k] = S.hrv[k].rmssd;
    const W = hrvState(k); if (W.roll && W.week >= 3) line[k] = W.roll;
  }
  const read = k => dots[k] != null || line[k] ? `${dateLabel(k)}${dots[k] != null ? ` · ${r1(dots[k])} ms` : ''}${line[k] ? ` · 7-day ${r1(line[k])}` : ''}` : '';
  const status = !V.lo ? `${plural(V.n, 'reading')} so far. ${V.need} more and ${RANGE} appears.`
    : !V.state ? `${upper1(RANGE)} is ${fact('hrvRange')} ms${V.provisional ? ' (provisional until 2 weeks of readings)' : ''}. Three readings this week give a 7-day average to compare with it.`
    : `7-day average ${r1(V.roll)} ms is ${V.state === 'low' ? 'below'
        : V.state === 'high' ? 'above' : 'inside'} ${RANGE} of ${fact('hrvRange')} ms${V.provisional ? ' (provisional)' : ''}.${V.state === 'high'
        ? ' Usually good; persistently high after hard training can mean saturation.' : ''}`;
  const pat = V.state && V.hrDelta != null
      ? ` Morning heart rate over the same days: ${sign(V.hrDelta, 1)} bpm against the baseline weeks${V.state === 'low'
      ? (V.hrDelta >= 3 ? ', the pattern that usually means fatigue, illness, short sleep or alcohol.'
      : ', so the fall in HRV is the weaker kind of signal.') : '.'}` : '';
  const text = V.state === 'normal' && !V.provisional ? '' : status + (V.state === 'low' ? pat : '');
  const hist = Object.keys(S.hrv).sort().reverse().slice(0, 60).map(k => [k, `${r1(S.hrv[k].rmssd)} ms · ${Math.round(S.hrv[k].hr)} bpm${S.hrv[k].q ? ` · ${S.hrv[k].q}% clean` : ''}`]);
  return { V, days, dots, line, read, text, flag: V.state === 'low', hist };
}
function hrvSection(bare) {
  const { V, days, dots, line, read, text, flag, hist } = hrvData();
  const c = chart({ days, dots, line, band: V.lo ? [V.lo, V.hi] : null, fy: v => Math.round(v), h: 130, now: true, read });
  const body = `${stats([[V.now ? r1(V.now.rmssd) : DASH, 'today, ms'], [V.roll ? r1(V.roll) : DASH, '7-day average'], [V.lo ? `${fact('hrvRange')}${sure(hrvRangeSure(V), `${upper1(RANGE)} ${r1(V.lo)} to ${r1(V.hi)} ms, from ${plural(V.n, 'morning check')}${V.provisional ? ', provisional' : ''}`)}` : DASH, 'usual range']])}
    ${c}${c ? legend([['dot', 'daily'], ['line', '7-day average'], ['band', RANGE]]) : ''}
    ${text ? para(text, flag ? 'flag' : 'sub') : ''}
    ${historyList('Every morning check', hist, 'hrv')}`;
  return bare ? body : sec('Morning HRV', body, { why: ['hrv', 'How it is read'], id: 'rc-hrv' });
}
function rhrData() {
  const days = range(30), dots = {}, R = rhrTrend(), C = calibration();
  for (const k of days) { const r = restingHR(k, true); if (r) dots[k] = { v: r.v, hollow: r.src === 'watch' || r.odd }; }
  const sleepHr = {}; for (const k of days) if (S.sleepx[k]?.hr) sleepHr[k] = S.sleepx[k].hr;
  const read = k => dots[k] || sleepHr[k] ? `${dateLabel(k)}${dots[k] ? ` · resting ${Math.round(dots[k].v)}` : ''}${sleepHr[k] ? ` · asleep ${Math.round(sleepHr[k])}` : ''} bpm` : '';
  const mode = rhrMode(), note = mode === 'both' ? `Strap mornings are used as they are; watch days are shifted by ${sign(-C.rest.bias, 1)} bpm to match the strap.`
    : mode === 'watch' ? 'From the watch alone until 5 mornings have both a morning check and a watch reading; mixing them earlier would show the change of device as a change in you.'
    : 'From morning checks with the strap.';
  const st = [[R.now ? Math.round(R.now) : DASH, 'resting, 7 days'], [R.delta != null ? sign(R.delta, 1) : DASH, 'bpm vs 3 weeks before'], [sleepStats(7).hr ? Math.round(sleepStats(7).hr) : DASH, 'sleeping, 7 days']];
  return { days, dots, sleepHr, read, mode, note, st };
}
function rhrSection(bare) {
  const { days, dots, sleepHr, read, mode, note, st } = rhrData();
  const c = chart({ days, dots, line: sleepHr, fy: v => Math.round(v), h: 130, read });
  const body = `${stats(st)}
    ${c}${c ? legend([['dot', 'resting, strap'], ['dot hollow', 'resting, watch'], ['line', 'sleeping, watch']]) : ''}${mode === 'both' ? '' : para(note)}`;
  return bare ? body : sec('Resting heart rate', body, { why: ['rhr', 'What moves it'], id: 'rc-rhr' });
}
function sleepData() {
  const L = sleepStats(14), days = range(14), bars = {};
  for (const k of days) if (S.sleep[k] != null) bars[k] = { v: S.sleep[k], cls: S.sleep[k] < OK.sleepLow ? 'low' : S.sleep[k] >= OK.sleep ? 'ok' : '' };
  const read = k => bars[k] ? `${dateLabel(k, { weekday: 'short', day: 'numeric', month: 'short' })} · ${r1(bars[k].v)} h` : '';
  const Q = sri(), J = socialJetlag();
  // One line: how long, how regular, and the one thing to change if there is one.
  const reg = Q.v != null ? `regularity ${Math.round(Q.v)} (${{ high: 'more regular than most', typical: 'typical', low: 'less regular than most', verylow: 'among the least regular' }[Q.band]})`
    : L.midSd != null ? `timing ±${Math.round(L.midSd)} min` : '';
  const fix = J.v != null && J.v >= 1 ? `Weekends run ${r1(J.v)} h later: wake within an hour of your weekday time.`
    : L.avg != null && L.avg < OK.sleepAvg ? 'Short: protect sleep before cutting calories.'
    : (Q.band === 'low' || Q.band === 'verylow' || (L.midSd ?? 0) > 60) ? 'A fixed wake time, days off included, is the lever.' : '';
  const left = L.out ? ` ${plural(L.out, 'night')} left out: watch off during it.` : '';
  const line = L.avg != null ? `${r1(L.avg)} h a night${reg ? ` · ${reg}` : ''}.${left} ${fix} ${why('sleep', 'Why it matters')}` : `Bars under 6 h are marked. ${why('sleep', 'Why sleep matters here')}`;
  // The last seven nights, newest first: how long, against your own usual, and when.
  const nights = range(7).reverse().filter(k => S.sleep[k] != null || S.sleepx[k]).map(k => {
    const x = S.sleepx[k], V = versus(S.sleep[k], range(28, shift(k, -1)).map(d => S.sleep[d]));
    const t = [x?.on != null ? `${hm(x.on)}–${hm(x.off ?? x.on + (x.bed || x.d + x.l + x.r + x.w))}` : '', x?.hr ? `sleeping ${Math.round(x.hr)} bpm` : ''].filter(Boolean).join(' · ');
    return { k, x, V, d: dateLabel(k, { weekday: 'short', day: 'numeric', month: 'short' }), h: S.sleep[k] != null ? `${r1(S.sleep[k])} h` : DASH, t };
  });
  return { days, bars, read, line, nights };
}
function sleepSection() {
  const { days, bars, read, line, nights: N } = sleepData();
  const c = chart({ days, bars, goal: 7, zero: true, fy: v => r1(v), h: 140, read });
  const nights = N.map(({ k, x, V, d, h, t }) => {
    return `<li><button class="rowbtn" data-act="dayx" data-k="${k}"><span class="grow">` +
      `<span class="nm">${d} · ${h}${V.word && V.word !== 'usual' ? ` <span class="vw ${V.z < 0 ? 'bad' : 'good'}">${V.word}</span>` : ''}</span>
      ${x ? miniStages(x) : ''}<span class="sub">${t}</span></span><span class="chev">›</span></button></li>`;
  }).join('');
  const list = nights ? `<ul class="list nights">${nights}</ul>` : '';
  // On a tablet the nights are a card of their own, so they sit in the next column beside the chart.
  const tm = sleepTiming();
  if (WIDE.matches && list) return sec('Sleep, 14 nights', `${c}${para(line)}${tm}`, { why: ['regular', 'Timing'], id: 'rc-sleep' }) + sec('Night by night', list, { id: 'rc-nights' });
  return sec('Sleep, 14 nights', `${c}${para(line)}${tm}
    ${list ? `<h3>Night by night</h3>${list}` : ''}`, { why: ['regular', 'Timing'], id: 'rc-sleep' });
}
// When each of the last 30 nights began and ended, as a bar from falling asleep to waking, with your usual times as
// dashed lines: how regular the nights are shows at a glance. Touch or drag to read a night.
function sleepTimingData() {
  const days = range(30), N = {};
  for (const k of days) {
    const x = S.sleepx[k]; if (x?.on == null) continue;
    const a = x.on; let b = x.off ?? a + (x.bed || x.d + x.l + x.r + x.w);
    while (b <= a) b += 1440;
    if (b - a >= 60 && b - a <= 960) N[k] = [a, b];
  }
  const ks = Object.keys(N); if (ks.length < 5) return null;
  const on = median(ks.map(k => N[k][0])), off = median(ks.map(k => N[k][1]));
  const y0 = Math.floor(Math.min(...ks.map(k => N[k][0])) / 60) * 60, y1 = Math.ceil(Math.max(...ks.map(k => N[k][1])) / 60) * 60;
  const step = y1 - y0 > 600 ? 180 : 120;
  const rd = days.map(k => N[k] ? `${dateLabel(k, { weekday: 'short', day: 'numeric', month: 'short' })} · ${hm(N[k][0])}–${hm(N[k][1])}` : `${dateLabel(k)}: ${DASH}`);
  return { days, N, on, off, y0, y1, step, rd, last: days.findLastIndex(k => N[k]) };
}
function sleepTiming() {
  const D = sleepTimingData(); if (!D) return '';
  const { days, N, on, off, y0, y1, step, rd, last } = D;
  const W = 340, H = 150, L = 34, R = 6, T = 20, B = 20, n = days.length, X = i => L + i / (n - 1) * (W - L - R), Y = v => T + (v - y0) / (y1 - y0) * (H - T - B);
  const bw = Math.max(3, (W - L - R) / n * 0.6);
  let s = `<svg class="chart rd tm" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`Asleep and awake times, 30 nights: usually ${hm(on)} to ${hm(off)}`)}" data-read="${esc(JSON.stringify(rd))}" data-x="${L},${W - R},${W}" data-i="${last}" tabindex="0">`;
  for (let v = Math.ceil(y0 / step) * step; v <= y1; v += step) s += `<line class="grid" x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/><text x="0" y="${(Y(v) + 3.5).toFixed(1)}">${hm(v)}</text>`;
  days.forEach((k, i) => { if (N[k]) s += `<rect class="b${Math.abs(N[k][0] - on) > 60 ? ' off' : ''}" x="${(X(i) - bw / 2).toFixed(1)}" y="${Y(N[k][0]).toFixed(1)}" width="${bw.toFixed(1)}" height="${(Y(N[k][1]) - Y(N[k][0])).toFixed(1)}" rx="${(bw / 2).toFixed(1)}"/>`; });
  for (const v of [on, off]) s += `<line class="goal" x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/>`;
  const ix = [0, Math.floor((n - 1) / 2), n - 1];
  s += ix.map((i, j) => `<text class="x" x="${X(i).toFixed(1)}" y="${H - 4}" text-anchor="${['start', 'middle', 'end'][j]}">${dateLabel(days[i])}</text>`).join('');
  s += `<line class="cur" x1="0" x2="0" y1="${T - 2}" y2="${H - B}" style="transform:translateX(${X(last).toFixed(1)}px)"/><text class="rdout" x="${W - R}" y="11" text-anchor="end">${esc(rd[last])}</text>`;
  return `${s}</svg>${legend([['goal', `usual ${hm(on)}–${hm(off)}`], ['b off', 'over an hour off']])}`;
}
// Phone use late in the evening beside that night's sleep and the Bip's overnight HRV (ScreenTime.kt reads it, on
// the phone only, once Usage access is allowed in Android settings). A night is keyed by the morning it ends on.
const SCR = { at: 0 };
function scrAsk() { if (Date.now() - SCR.at < 30 * 60e3) return; SCR.at = Date.now(); nat('scrRead', 10); }
if (typeof NEV !== 'undefined') NEV.screen = r => {
  if (!r?.nights) return;
  for (const [k, v] of Object.entries(r.nights)) { const x = cleanScr(v); if (DATE.test(k) && x) S.scr[k] = x; }
  save();
  if (tab === 'recovery' && SUB.recovery === 'sleep') renderView();
};
// Minutes on the phone after 10 pm (steps 8 to 31 of the 20:00 to 04:00 night).
const scrLate = k => S.scr[k].b.slice(8).reduce((a, b) => a + b, 0);
// Nights with more and less phone after 10 pm, split at your median: when you fell asleep, and overnight HRV.
function scrLink() {
  const ks = Object.keys(S.scr).filter(k => S.sleepx[k]?.on != null);
  if (ks.length < 14) return { n: ks.length };
  const med = median(ks.map(scrLate)), hi = ks.filter(k => scrLate(k) > med), lo = ks.filter(k => scrLate(k) <= med);
  const hv = a => a.map(k => S.wx[k]?.hv).filter(Number.isFinite);
  return { n: ks.length, hi: hi.length, lo: lo.length, on: wvCompare(hi.map(k => S.sleepx[k].on), lo.map(k => S.sleepx[k].on)), hv: wvCompare(hv(hi), hv(lo)) };
}
// Phone after 10 pm, as figures: not offered (null), not allowed yet ({ ask }), or the nights and what they show.
const SCR_ASK = 'See late phone use beside that night’s sleep and next-morning HRV. Allow Usage access for Health in Android settings; it stays on the phone.';
const SCR_WAIT = 'Allowed. Nights show here from tomorrow; Android keeps about a week of detail, so the app saves each night as it reads it.';
function screenData() {
  if (typeof NATIVE?.scrAllowed !== 'function') return null;
  if (nat('scrAllowed') !== true) return { ask: true };
  scrAsk();
  const days = range(30), bars = {};
  for (const k of days) if (S.scr[k]) bars[k] = scrLate(k);
  const read = k => S.scr[k] ? `${dateLabel(k, { weekday: 'short', day: 'numeric', month: 'short' })} · ${scrLate(k)} min${Object.keys(S.scr[k].a)[0] ? ` · ${Object.keys(S.scr[k].a)[0]}` : ''}` : '';
  return { days, bars, read, line: screenLine() };
}
function screenSection() {
  const D = screenData(); if (!D) return '';
  const opt = { why: ['screen', 'The evidence'], id: 'rc-screen' };
  if (D.ask) return sec('Phone after 10 pm', `${para(SCR_ASK)}<div class="rowb"><button class="solid" data-act="scrallow">Open Usage access</button></div>`, opt);
  const c = chart({ days: D.days, bars: D.bars, zero: true, fy: v => Math.round(v), h: 120, c: 'var(--sleep)', read: D.read });
  if (!c) return sec('Phone after 10 pm', para(SCR_WAIT), opt);
  return sec('Phone after 10 pm', `${c}${para(D.line)}`, opt);
}
function screenLine() {
  const L = scrLink(), side = (C, u, more, less) => !C ? '' : C.clear
    ? `${Math.round(Math.abs(C.d))} ${u} ${C.d > 0 ? more : less} (95% interval ${Math.round(C.lo)} to ${Math.round(C.hi)})`
    : `no clear difference (${Math.round(C.lo)} to ${Math.round(C.hi)} ${u})`;
  const line = L.n < 14 ? `${L.n} of 14 nights with sleep so far; then your heavier and lighter phone nights are compared.`
    : `On your ${L.hi} heavier phone nights against ${L.lo} lighter: asleep ${side(L.on, 'min', 'later', 'earlier')}${L.hv ? `; overnight HRV ${side(L.hv, 'ms', 'higher', 'lower')}` : ''}. A link, not a cause.`;
  return line;
}
// What the Bip measures while you sleep, each against its own normal: overnight HRV, breathing rate, blood oxygen in
// sleep (read only for repeated low nights), and for interest the VO2max estimate.
// The figures behind it, for the page and the shell alike: each chart's series and the words under it.
function nightData() {
  const days = range(30), WH = nightly('hv', todayKey(), true), BR = nightly('br'), O = spo2Nights(), o2 = {}, hv = {}, br = {};
  for (const k of days) { const x = S.wx[k]; if (x?.hv) hv[k] = x.hv; if (x?.br) br[k] = x.br; if (x?.o2) o2[k] = x.o2; }
  if (Object.keys(hv).length + Object.keys(br).length + Object.keys(o2).length < 2 && !O.nights.length && !O.left.length) return null;
  const vo = Object.keys(S.wx).sort().reverse().find(k => S.wx[k].vo);
  const o2v = Object.values(o2);
  const lastK = Object.keys(S.wx).sort().pop(), prev = lastK ? range(28, shift(lastK, -1)) : [];
  const word = (f, v) => { const V = versus(v, prev.map(d => S.wx[d]?.[f])); return V.word ? ` Last night: <b>${V.word}</b> for you (z ${sign(V.z, 1)}).` : ''; };
  return {
    days, hv, br,
    hvBand: WH.lo ? [WH.lo, WH.hi] : null, hvRead: k => hv[k] ? `${dateLabel(k)} · ${Math.round(hv[k])} ms` : '',
    hvText: WH.lo
      ? `7-day average ${WH.roll ? Math.round(WH.roll) + ' ms' : DASH} against its own range of ${Math.round(WH.lo)}–${Math.round(WH.hi)} ms. ${V7(WH)} Kept apart from the strap's morning check: a different measurement, and one Amazfit has not published a validation for.${lastK && S.wx[lastK].hv ? word('hv', S.wx[lastK].hv) : ''}`
      : `${plural(WH.n, 'night')} so far; its own range appears after ${WH.need} more.`,
    brBand: BR.base != null ? [BR.base - Math.max(1, 2 * BR.sd), BR.base + Math.max(1, 2 * BR.sd)] : null, brRead: k => br[k] ? `${dateLabel(k)} · ${r1(br[k])} a minute` : '',
    brText: BR.base != null
      ? `Usually ${r1(BR.base)} breaths a minute${BR.now != null ? `; last night ${r1(BR.now)}` : ''}. A rise of 1 or more above your usual, beyond the shaded spread, often comes with infection or fever before you feel it, so it nudges the day's verdict.`
      : `${plural(BR.n, 'night')} so far; a baseline needs ${BR.need} more.`,
    more: o2v.length || O.nights.length || O.left.length || vo ? `${o2v.length || O.nights.length || O.left.length ? o2Line(O)
        : ''} ${vo ? `VO2max estimate ${r1(S.wx[vo].vo)} (${dateLabel(vo)}): a watch estimate, useful as a trend over months.` : ''}` : '',
  };
}
function nightSection() {
  const D = nightData(); if (!D) return '';
  const { days } = D;
  const c1 = chart({ days, dots: D.hv, band: D.hvBand, fy: v => Math.round(v), read: D.hvRead });
  const c2 = chart({ days, dots: D.br, band: D.brBand, fy: v => r1(v), h: 120, read: D.brRead });
  return sec('Overnight, from the watch', `${c1 ? `<h3>Overnight HRV</h3>${c1}${para(D.hvText)}` : ''}
    ${c2 ? `<h3>Breathing rate in sleep</h3>${c2}${para(D.brText)}` : ''}
    ${D.more ? para(D.more)
        : ''}`, { why: ['night', 'How these are read'], id: 'rc-night' });
}
// Blood oxygen in sleep, in one sentence: what it was over the last two weeks, or what it still needs.
function o2Line(O) {
  const left = O.left.length ? ` ${plural(O.left.length, 'night')} left out: under ${O2_READS} readings in the sleep or the watch off.` : '';
  if (!O.nights.length) return `Blood oxygen in sleep: no night has ${O2_READS} or more readings inside the sleep yet; turn on all-day blood-oxygen monitoring for the watch.${left} ${why('spo2', 'How')}`;
  const avg = r1(mean(O.nights.map(n => n.v)));
  const head = O.on ? `<b>Blood oxygen in sleep under ${O2_LOW}% on ${O.low.length} of ${plural(O.nights.length, 'night')}</b> in the last two weeks: worth mentioning to a doctor.`
    : `Blood oxygen in sleep: ${avg}% on average over ${plural(O.nights.length, 'night')} in the last two weeks${O.low.length ? `, under ${O2_LOW}% on ${O.low.length}` : ''}.${O.ready ? '' : ` ${plural(O.need, 'more night')} before it is read for low nights.`}`;
  return `${head} Wrist SpO2 is not medical grade.${left} ${why('spo2', 'How')}`;
}
function V7(W) { return W.state === 'low' ? 'Below range: a nudge toward an easier day when there is no strap reading.' : W.state === 'high' ? 'Above range.' : W.state ? 'Inside range.' : ''; }
// The watch against the strap, in one row: its status and the pairs so far. The table and the how live in Strap › Calibrate.
function calRow() {
  const K = calState(), C = K.C;
  const word = { never: 'Not calibrated', due: 'Check overdue', drift: 'Drifted: recalibrate', ok: 'Calibrated' }[K.due];
  const line = `${C.rest.n} morning ${C.rest.n === 1 ? 'pair' : 'pairs'}${C.rest.bias != null ? ` (watch ${sign(C.rest.bias, 1)} bpm)` : ''} · ${C.ex.n} shared ${C.ex.n === 1 ? 'workout' : 'workouts'}${C.ex.bias != null ? ` (${sign(C.ex.bias, 1)} bpm)` : ''}`;
  return `<a class="navrow card calrow ${K.due === 'ok' ? 'good' : K.due === 'never' ? '' : 'bad'}" href="#strap-cal">` +
    `<span class="ic" style="--c:var(--move)">${ic('watch')}</span><span class="grow">` +
    `<span class="nm">Watch against strap · ${word}</span><span class="sub">${line}</span></span><span class="chev">›</span></a>`;
}
// One line under the heart rate: whether the early-illness pattern can be read yet, and what it found.
function illLine() {
  const I = illness();
  const t = I.on ? `<b>Seen two nights in a row.</b> ${illReasons(I).map(esc).join('. ')}.`
    : I.ready ? 'Not seen in the last two nights.'
    : `Not read yet: ${esc(I.missing.join('; '))}.`;
  return `<p class="sub illline">Early sign of illness: ${t} ${why('ill', 'How')}</p>`;
}
// Morning HRV and resting heart rate share one card: a switch picks which 30 days are drawn, so two charts never stack.
const HT = { k: 'hrv' };
function trendSection() {
  const k = HT.k === 'rhr' ? 'rhr' : 'hrv';
  return `<section class="block trends" id="rc-hrv"><i id="rc-rhr" class="anchor"></i><div class="mh"><h2>30 days</h2>${k === 'hrv' ? why('hrv', 'How it is read') : why('rhr', 'What moves it')}</div>
    ${seg('htr', [['hrv', 'Morning HRV'], ['rhr', 'Resting heart rate']], k, 'tight')}${k === 'hrv' ? hrvSection(true) : rhrSection(true)}</section>`;
}
// The morning check earns a card of its own only when there is something to do with it: a check running or just
// finished, or a strap that is known and today's check not done. Otherwise its state is one line in the hero.
function amCardDue() { if (typeof HR === 'undefined') return false; return !!(HR.mode === 'morning' || (HR.result?.type === 'morning') || HR.msg || HR.conn === 'on' || (S.meta.h9 && !S.hrv[todayKey()])); }
function vRecovery() {
  const H = hrProfile(), nav = subnav('recovery', [['rec', 'Recovery'], ['sleep', 'Sleep'], ['cardio', 'Cardio']]), on = SUB.recovery;
  // Until this morning's check is done (or a session is running), it comes first: it is what the day's number waits for.
  const amFirst = !S.hrv[todayKey()] && (new Date().getHours() < 12 || HR.mode === 'morning') && strapInUse();
  const body = on === 'sleep' ? part(sleepSection) + part(screenSection) + part(nightSection)
    : on === 'cardio' ? `<div class="cardiobody">${part(cardioHeart)}${part(calRow)}</div>`
    : `${amFirst ? '' : part(recoveryHero)}${amCardDue() ? sec('Morning check', strapBlock('morning') + strapMsg(), { why: ['hrv', 'Why mornings'] }) : ''}${amFirst ? part(recoveryHero) : ''}${part(trendSection)}${part(illLine)}`;
  return `${appbar('Heart', `Resting ${H.restDefault ? '~' : ''}${H.rest} · max ${H.maxSrc === 'formula' ? '~' : ''}${H.max} bpm${H.restDefault || H.maxSrc === 'formula' ? ' (est.)' : ''}`, `${strapPill()}${NATIVE ? syncPill() : ''}`)}${part(ctxLine)}${nav}${part(dueCard, 'recovery')}${body}${watchRow()}`;
}
// The watch's own page, next to the strap's.
function watchRow() {
  const n = Object.keys(S.wx).length + Object.keys(S.steps).length ? Math.max(Object.keys(S.wx).length, Object.keys(S.steps).length) : 0;
  return `<section class="card wvnav"><a class="navrow strapnav watchnav" href="#watch">` +
    `<span class="ic" style="--c:var(--move)">${ic('watch')}</span><span class="grow">` +
    `<span class="nm">Everything the watch recorded</span>` +
    `<span class="sub">${n ? plural(n, 'day') : 'Once the watch syncs'}</span>` +
    `</span><span class="chev">›</span></a></section>`;
}
// The strap at the top of Heart: its state at a glance, and the way into its own page.
function strapPill() {
  const on = HR.conn === 'on';
  return `<a class="strappill ${on ? 'on' : ''}${HR.mode ? ' rec' : ''}" href="#strap-live" aria-label="The strap">${ic('strap')}<span class="num">${on ? `${HR.bpm ?? DASH}` : 'Strap'}</span></a>`;
}
// Loaded: this file ran to the end.
(self.LOADED ||= []).push('view-recovery.js');
