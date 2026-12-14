'use strict';
// Insights › Tests: one change, tried for two to four weeks, read against your own baseline (experiments.js). A form to
// start one, the one running with its days as dots and its verdict so far, and the ones that ended, each a swipe from
// gone (with Undo).

// The form's choices while it is open.
const EXPV = { c: 'pbreak', o: null, n: 14 };
const expOut = () => EXPV.o || EXP_CHANGES[EXPV.c].o;
// The days as dots: kept, not kept, not known, still to come.
function expDots(R) {
  const d = Array.from({ length: R.of }, (_, i) => i < R.kept.length ? (R.kept[i] === true ? 'on' : R.kept[i] === false ? 'off' : 'unk') : 'to');
  return `<span class="xdots" role="img" aria-label="Kept on ${R.yes} of ${R.day} days">${d.map(c => `<i class="${c}"></i>`).join('')}</span>`;
}
// The effect against zero, as the Links part draws it.
function expForest(R) {
  if (R.d == null) return '';
  const m = Math.max(Math.abs(R.lo), Math.abs(R.hi), 1e-6) * 1.12, x = v => (50 + v / m * 50).toFixed(1);
  const col = R.verdict === 'none' ? 'var(--soft)' : R.good ? 'var(--good)' : 'var(--bad)';
  return `<div class="forest" style="--c:${col}" aria-hidden="true"><i class="zero"></i><i class="cib" style="left:${x(R.lo)}%;width:${(x(R.hi) - x(R.lo)).toFixed(1)}%"></i><i class="pt" style="left:${x(R.d)}%"></i></div>`;
}
function expStartCard() {
  const C = EXP_CHANGES[EXPV.c], o = expOut(), B = expBaseline(o), x = C.x ? C.x() : null;
  const chips = (act, items, cur) => `<div class="chips wrap">${items.map(([v, l]) => `<button class="${v === cur ? 'on' : ''}" aria-pressed="${v === cur}" data-act="${act}" data-v="${v}">${l}</button>`).join('')}</div>`;
  const base = B.ok ? `Baseline: ${plural(B.n, 'day')}${B.watch ? ' from the watch' : ''}.` : `Needs ${B.need} days of ${EXP_OUT[o].s} before starting; ${B.n} so far.`;
  return `<section class="card" id="ex-start">${cardHead('Test one change', 'insight', 'var(--sleep)', why('experiment', 'How'))}
    <p class="xlab">Change</p>${chips('expc', Object.entries(EXP_CHANGES).map(([k, v]) => [k, v.t]), EXPV.c)}
    <p class="sub small">${esc(C.how(x))}</p>
    <p class="xlab">Watch</p>${chips('expo', Object.entries(EXP_OUT).map(([k, v]) => [k, v.t]), o)}
    ${seg('expn', EXP_DAYS.map(n => [n, `${n} days`]), EXPV.n)}
    <p class="sub ${B.ok ? '' : 'flag'}">${base}</p>
    <div class="rowb"><button class="solid" data-act="expgo" ${B.ok ? '' : 'disabled'}>Start today</button></div></section>`;
}
function expActiveCard() {
  const R = expRead(expActive());
  return `<section class="card" id="ex-now">${cardHead(`${esc(R.C.t)} → ${R.O.s}`, 'insight', 'var(--sleep)', why('experiment', 'How'))}
    <div class="xprog"><b class="num">${R.day}<i>/ ${R.of}</i></b><span class="sub">days · kept on ${R.yes}${R.told < R.day ? `, ${R.day - R.told} unknown` : ''}</span></div>
    ${meter2(R.day / R.of, 'var(--sleep)', null, false, 'exp')}${expDots(R)}
    <p class="xverd"><b data-fact="experiment">${factText('experiment')}</b></p>${expForest(R)}${sureOf('experiment')}
    ${R.lowKept ? `<p class="flag small">Kept on ${R.yes} of ${R.told} days: the result cannot speak to the change.</p>` : ''}
    <div class="rowb"><button class="ghost" data-act="expend" data-k="${R.start}">End now</button></div></section>`;
}
function expPastCard() {
  const P = expPast().slice(0, 20);
  if (!P.length) return '';
  const row = E => { const R = expRead(E), w = EXP_VERDICT[R.verdict];
    return `<li data-swipe="exprm" data-k="${E.start}"><span class="grow"><span class="nm">${esc(R.C.t)} → ${R.O.s}</span><span class="sub">${dateLabel(E.start, { day: 'numeric', month: 'short' })} · ${plural(R.day, 'day')} · <b class="${R.verdict === 'likely' ? (R.good ? 'up' : 'down') : ''}">${w}</b>${R.d != null ? ` · ${expEffect(R, false)}` : ''}</span></span></li>`; };
  return `<section class="card" id="ex-past">${cardHead('Tests you ran', 'insight', 'var(--sleep)')}<ul class="list swipelist">${P.map(row).join('')}</ul></section>`;
}
function testsPart() { return (expActive() ? part(expActiveCard) : part(expStartCard)) + part(expPastCard); }
// On the brief: one line that opens Tests, with the one running.
function expLine() {
  const A = expActive(), R = A ? expRead(A) : null;
  return `<a class="card tap linkline" href="#review-tests"><span class="grow"><b>${R ? `${esc(R.C.t)}: day ${R.day} of ${R.of}` : 'Test one change'}</b>` +
    `<span class="sub">${R ? EXP_VERDICT[R.verdict] : 'Against your baseline'}</span></span><span class="chev">›</span></a>`;
}
function expAct(a, el) {
  if (a === 'expc') { EXPV.c = el.dataset.v; EXPV.o = null; buzz('tick'); render(); return true; }
  if (a === 'expo') { EXPV.o = el.dataset.v; buzz('tick'); render(); return true; }
  if (a === 'expn') { EXPV.n = +el.dataset.v; buzz('tick'); render(); return true; }
  if (a === 'expgo') {
    if (!expStart(EXPV.c, expOut(), EXPV.n)) { buzz('warn'); return true; }
    save(); buzz('ok'); render(); toast(`Day 1 of ${EXPV.n}. Change only this.`);
    return true;
  }
  if (a === 'expend') {
    const k = el.dataset.k, was = JSON.parse(JSON.stringify(S.exps[k] || null)), r = expEnd(k);
    if (!r) return true;
    save(); render();
    undoable(r === 'gone' ? 'Test removed' : 'Test ended', () => { S.exps[k] = was; });
    return true;
  }
  return false;
}
// Swipe an ended test away, with Undo.
SWIPE.exprm = el => { const k = el.dataset.k, was = S.exps[k]; if (!was) return; delete S.exps[k]; save(); render(); undoable('Test removed', () => { S.exps[k] = was; }); };
// Loaded: this file ran to the end.
(self.LOADED ||= []).push('view-tests.js');
