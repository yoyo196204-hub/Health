'use strict';
// Today: the day in one screen. Three rings (how recovered you are, what is left to eat, how you slept), what is due,
// the day's food with every meal one tap from adding, the one thing your data most wants you to know, and the body.
// The log button lives here too: everything you might log, from any screen.

// The app's link to the watch: status, one tap to sync, or the one-time connect step.
function syncLine() {
  if (!NATIVE) return '';
  const st = SYNC.status;
  if (st && st.sdk !== 'ok') return `<p class="syncline flag" id="syncline">${st.sdk === 'update' ? 'Health Connect needs an update from the Play Store.' : 'Health Connect is not available on this phone.'}</p>`;
  if (st && !st.granted?.length) return `<div class="callout" id="syncline"><b>Bring in your watch data</b>` +
    `<span class="sub">Steps, sleep, heart rate, workouts and weight arrive by themselves from Health Connect. Nothing leaves the phone.</span>` +
    `<button class="solid" data-act="hcask">Allow access</button></div>`;
  // Two different times, said apart: when the watch app last passed data to Health Connect (how fresh the numbers
  // really are), and when this app last read it. "Synced 1 min ago" alone would look fresh while showing old data.
  const W = watchWrote(), lag = watchLagging(), F = S.meta.fresh;
  const wrote = W ? `${esc(W.src || 'The watch')} passed data on ${ago(W.w)}` : '';
  const text = SYNC.busy ? 'Reading Health Connect…' : SYNC.err ? esc(SYNC.err)
    : !S.meta.sync ? 'Not read yet'
    : W ? `${wrote}${freshParts().length ? ` · ${freshParts().join(', ')}` : ''}` : `Read ${ago(S.meta.sync)}`;
  const sub = SYNC.busy || SYNC.err || !S.meta.sync ? '' : lag
    ? `Nothing new from ${esc(W.src || 'the watch')} for ${ago(W.w).replace(/ ago$/, '')}. ${esc(W.src || 'The watch app')} only passes data on when it syncs with the watch: open it, let it sync, and come back.`
    : `Health read it ${ago(F?.read || S.meta.sync)}${F?.err?.length ? ` · ${plural(F.err.length, 'kind')} could not be read` : ''}`;
  return `<div class="syncline ${SYNC.err ? 'err' : lag ? 'lag' : ''}" id="syncline"><span class="grow">` +
    `<span>${text}</span>${sub ? `<span class="sub small">${sub}</span>` : ''}</span>${watchAppHere() && (lag || !W)
        ? `<button class="mini" data-act="zepp">Open ${watchApp()}</button>`
        : ''}<button class="mini" data-act="sync" ${SYNC.busy ? 'disabled' : ''} aria-label="Read Health Connect now">${SYNC.busy ? '…' : '↻'}</button>` +
    `</div>`;
}
// A fresh install or a reinstall: offer the backup once. It goes for good when you dismiss it, choose a backup
// folder, import, or once there is anything in the app at all, including watch data.
function welcome() {
  if (!NATIVE || S.meta.welcomed || BACKUP.folder) return '';
  if (['food', 'weights', 'lifts', 'steps', 'sleep', 'hrv', 'cardio'].some(k => Object.keys(S[k]).length)) return '';
  return `<div class="callout"><button class="x" data-act="welcomed" aria-label="Dismiss">×</button><b>New here, or reinstalled?</b><span class="sub">If you have a backup from before, bring it in first. Otherwise choose a folder and the app keeps a copy there every day.</span>
    <div class="rowb"><button class="solid" data-act="import">Import a backup</button><button class="ghost" data-act="bkpick">Choose backup folder</button></div><input type="file" id="imp" accept="application/json,.json" hidden></div>`;
}
function miniStages(sx) {
  if (sx.seg?.length) {
    const end = Math.max(...sx.seg.map(([o, l]) => o + l));
    return `<svg class="mhyp" viewBox="0 0 120 24" preserveAspectRatio="none" aria-hidden="true">${sx.seg.map(([o, l, c]) => `<rect class="st${c}" x="${(o / end * 120).toFixed(2)}" y="${STAGE[c][1] * 6}" width="${Math.max(0.5, l / end * 120).toFixed(2)}" height="5" rx="1"/>`).join('')}</svg>`;
  }
  const t = sx.d + sx.l + sx.r + sx.w;
  return t ? `<div class="zbar thin">${[['st1', sx.w], ['st2', sx.l], ['st3', sx.d], ['st4', sx.r]].map(([c, v]) => v ? `<i class="${c}" style="flex:${v}"></i>` : '').join('')}</div>` : '';
}
// The measurements the app relies on that are due today and not done yet, each one tap away. Nothing here is
// nagging for its own sake: each one feeds a number elsewhere (the HRV range, the weight trend, the waist line).
function dueList() {
  const k = todayKey(), h = new Date().getHours(), out = [];
  if (strapState().owned && !S.hrv[k] && h >= 4 && h < 12) out.push({ id: 'hrv', t: 'Morning check', s: 'Two minutes lying down with the H9, before getting up. Your HRV range is built from these.', href: '#recovery-rec' });
  // A scale that writes to Health Connect fills this in; ask only when nothing has come in today.
  if (S.weights[k] == null && h >= 5 && h < 12) out.push({ id: 'weight', t: 'Weigh in', s: 'After the toilet, before food or water: the same conditions each day are what make the trend honest.', field: 'weights' });
  const lastWaist = Object.keys(S.waist).sort().pop();
  if (!lastWaist || gapDays(lastWaist, k) >= 7) out.push({ id: 'waist', t: 'Waist, once a week', s: 'Tape level, midway between the lowest rib and the top of the hip bone, after breathing out. Same spot every time.', field: 'waist' });
  // The shoulder check and a stale openGym plan are cards of their own on Today, not items here.
  if (NATIVE && BACKUP.folder && S.meta.backup && gapDays(S.meta.backup, k) >= 3) out.push({ id: 'bk', t: 'Backup has stopped', s: `Last written ${dateLabel(S.meta.backup)}. Choose the folder again.`, href: '#set-data' });
  return out;
}

// ---------- the top of Today ----------
// A small pill for how fresh the watch data is; tap it to read Health Connect now. The full line (with what to do
// about it) appears under the title only when something needs you.
function syncPill() {
  if (!NATIVE) return '';
  const st = SYNC.status, W = watchWrote(), lag = watchLagging();
  const cls = SYNC.busy ? 'busy' : SYNC.err || (st && st.sdk !== 'ok') ? 'err' : lag ? 'lag' : '';
  const txt = SYNC.busy ? 'Syncing' : !S.meta.sync ? 'Not synced' : W ? ago(W.w).replace(/ ago$/, '') : ago(S.meta.sync).replace(/ ago$/, '');
  return `<button class="syncdot ${cls}" data-act="sync" aria-label="${esc(txt)}: read Health Connect now"><i></i>${esc(txt)}</button>`;
}
function needsSyncLine() {
  if (!NATIVE) return false;
  const st = SYNC.status;
  return (st && (st.sdk !== 'ok' || !st.granted?.length)) || !!SYNC.err || watchLagging();
}
// ---------- Next ----------
// The one thing most worth doing now, from a fixed order: the morning check (it only counts on waking), the meal that is
// due, protein behind for the hour, a session that is due, the weigh-in. One line and one button; nothing due says so.
// The keyboard's Done in the weigh-in field saves, as the Save button does.
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'wgin') { e.preventDefault(); todayAct('wgin', e.target); todayAct('wgsave'); } });
function nextAction() {
  const k = todayKey(), h = new Date().getHours(), m = nextMeal(), MC = factOf('morningCheck');
  // A strap that is paired and not checked today is offered first thing, one tap to start (the strap itself is only
  // reached after that tap: nothing connects by itself). With the check lapsed, the card says what that costs.
  if (MC.owned && !MC.done && h >= 4 && h < 12) return { id: 'hrv', c: 'var(--heart)', icon: 'heart', t: 'Morning check not done', s: MC.lapsed ? MC.word : '', rem: S.settings.remAm === 'off', b: 'Start morning check', at: 'data-act="amstart"' };
  // After a short night, the calories stay and a filling snack is planned (EVID sleep): in the afternoon, when a snack is
  // the meal due, and otherwise when nothing else is.
  const sl = sleepOn(k), Q = sl != null && sl < SHORT_NIGHT && h >= 11 && h < 20 && !totals(k, 'snack').n ? proteinClose(k) : null, pick = Q && Q.kcalLeft >= 150 ? Q.picks[0] : null;
  const snack = pick && { id: 'snack', m: 'snack', c: 'var(--sleep)', icon: 'sleep', t: 'Short night: plan a filling snack', s: `Same calories, more protein. ${pick.n} gives ${pick.p} g.`, b: 'Add snack', at: 'data-act="addto" data-m="snack"', picks: Q.picks };
  if (snack && m === 'snack') return snack;
  if (h >= 6 && mealDue(k, m)) return { id: 'meal', m, c: 'var(--fuel)', icon: MEAL_IC[m], t: `${mealName(m)} not logged`, b: `Log ${mealName(m).toLowerCase()}`, at: `data-act="addto" data-m="${m}"` };
  const pd = proteinDue();
  if (pd) return pd;
  const did = nextDay(shift(k, 1)), plan = sessionPlan(shift(k, 1), did), last = Object.keys(S.lifts).filter(x => x < k).sort().pop();
  if (ogOn() && plan.lifts.length && !S.lifts[k] && h >= 6 && h < 21 && (!last || gapDays(last, k) >= 2) && readiness().level !== 'easy')
    return { id: 'session', c: 'var(--move)', icon: 'train', t: `${plan.name} is due`, b: 'Start session', at: 'data-act="nextgo"' };
  if (S.weights[k] == null && h >= 5 && h < 12) return { id: 'weight', c: 'var(--body)', icon: 'body', t: 'No weigh-in yet today', b: 'Weigh in', at: 'data-act="weigh" data-s="weights"' };
  if (snack) return snack;
  if (NATIVE && !BACKUP.folder && Object.keys(S.food).length >= 3) return { id: 'backup', c: 'var(--accent)', icon: 'copy', t: 'No backup yet', s: 'Pick a folder once. A copy goes there every day.', b: 'Choose folder', at: 'data-act="bkpick"' };
  return { id: 'none', c: 'var(--good)', icon: 'check', t: 'All done for now', b: 'Your week', at: 'href="#review-brief"' };
}
// The Next card is Today's Due card (flow.js): the same card, the same done state, as on every tab.
function nextCard() { return dueCard('today', 'Next'); }
// The three numbers the day turns on: how recovered you are, what is left to eat, and how you slept.
function trio() {
  const D = trioData(), [zw, zc] = ZONE[D.rec.level], { score, only } = D.rec, { eaten, target, left } = D.fuel, sl = D.sleep.h;
  const rec = ring('t-rec', score != null ? score / 100 : 0, { c: zc, size: 92, stroke: 8, glow: score != null,
    inner: score != null ? `<b class="num">${fact('recovery')}</b>${pips(D.rec.signals)}` : only ? `<b class="num">${only.n}</b><span>${only.u} ${only.id === 'whrv' ? 'HRV' : only.label}</span>${pips(D.rec.signals)}` : `<b>${DASH}</b><span>${D.rec.level === 'unknown' ? 'learning' : ''}</span>` });
  const fuel = ring('t-fuel', eaten / target, { c: left < 0 ? 'var(--bad)' : 'var(--fuel)', size: 92, stroke: 8, glow: true, over: eaten > target,
    inner: `<b class="num">${fmt(Math.abs(left))}</b><span>${left < 0 ? 'over' : 'left'}</span>` });
  // The ring holds water to play with while motion is on (toys.js), protein a layer at its bottom; otherwise it is the plain ring.
  const fuelR = liquidOn() ? fuel.replace('</svg>', `</svg>${liquidHtml(clamp(eaten / target, 0, 1), 92, left < 0, D.fuel.pro)}`) : fuel;
  const slp = ring('t-sleep', sl != null ? sl / D.sleep.need : 0, { c: 'var(--sleep)', size: 92, stroke: 8, glow: sl != null,
    inner: sl != null ? `<b class="num">${fact('sleep')}</b><span>hours</span>` : `<b>${DASH}</b><span>no night</span>` });
  return `<section class="card trio" style="--tint:${zc}">
    <a class="tri" href="#recovery-rec" style="--c:${zc}" data-why="score">${rec}<span class="tl">Recovery</span><span class="ts">${fact('verdict')}</span></a>
    <a class="tri" href="#food" data-act="gotoday" style="--c:var(--fuel)" data-why="kcal">${fuelR}<span class="tl">kcal</span><span class="ts" style="color:var(--soft)">${fmt(eaten)} of ${fact('kcal')}</span></a>
    <a class="tri" href="#recovery-sleep" style="--c:var(--sleep)" data-why="sleep">${slp}<span class="tl">Sleep</span><span class="ts">${D.sleep.word}</span></a></section>`;
}
// Early illness (illness() in model.js): shown only when both signals are clearly off for two nights in a row.
function illReasons(I) {
  const [a, b] = I.nights, src = x => x === 'strap' ? 'strap' : 'watch';
  return [`Resting heart rate ${Math.round(a.rhr.v)} and ${Math.round(b.rhr.v)} bpm; your usual is ${Math.round(a.rhr.m)} (${src(b.rhr.src)})`,
    `HRV ${Math.round(a.hrv.v)} and ${Math.round(b.hrv.v)} ms; ${RANGE} is ${Math.round(b.hrv.lo)}–${Math.round(b.hrv.hi)} (${b.hrv.src === 'strap' ? 'strap, morning' : 'watch, overnight'})`]
    .concat(I.skinUp ? [`Skin temperature in sleep ${sign(a.skin.dev, 1)} and ${sign(b.skin.dev, 1)} °C from your usual (watch)`] : []);
}
// The calorie target moved: said once, with why (S.meta.tnote), until you have read it or a week has passed.
function targetNote() {
  const F = factOf('kcalNote');
  if (!F.on || F.seen) return '';
  return `<div class="callout"><b>${esc(F.word)}</b><div class="rowb"><button class="solid" data-act="tnoteok">Got it</button><a class="ghost link" href="#set-goal">Targets</a></div></div>`;
}
function illCard() {
  const I = illness();
  if (!I.on) return '';
  return `<div class="callout ill"><b>Take it easy today</b>
    <span class="sub">Two nights in a row, your resting heart rate has been clearly above your usual and your HRV below your usual range. This pattern often comes a day or so before a cold or other infection. It is not a diagnosis: rest, drink, and see how you feel.</span>
    <ul class="illwhy">${illReasons(I).map(t => `<li>${esc(t)}</li>`).join('')}</ul>${why('ill', 'How this is read')}</div>`;
}
// Low blood oxygen in sleep (spo2Nights() in model.js): only on repeated low nights, with enough nights to say so.
function o2Card() {
  const O = spo2Nights();
  if (!O.on) return '';
  const lowest = Math.min(...O.low.map(n => n.v));
  return `<div class="callout ill"><b>Blood oxygen was low on several nights</b>
    <span class="sub">In sleep it averaged under ${O2_LOW}% on ${O.low.length} of your last ${plural(O.nights.length, 'measured night')} (lowest ${r1(lowest)}%). That is worth mentioning to a doctor. Wrist SpO2 is not medical grade and can read low, so this is a reason to ask, not a finding.</span>
    ${why('spo2', 'How this is read')}</div>`;
}
// What is due today, each one tap from being done: at most three, as full rows (nothing hidden off the side of the
// screen). The meal due now leads unless the morning check is waiting; in the morning, yesterday's day tags are asked
// for in place, one tap each, because the morning check is read against the day before.
function nowList() {
  const k = todayKey(), D = dueList(), items = [], T = targets(), hr = new Date().getHours();
  const m = nextMeal(), mt = totals(k, m), lead = nextAction().id;
  // What the Next card already asks for is not asked twice.
  for (const x of D.filter(x => x.id !== lead)) {
    if (x.id === 'weight') items.push(['body', 'var(--body)', 'Weigh in', 'After the toilet, before food or water', 'data-act="weigh" data-s="weights"', 'before food']);
    else if (x.id === 'waist') items.push(['tape', 'var(--body)', 'Waist', 'Weekly, at the navel', 'data-act="weigh" data-s="waist"', 'weekly']);
    else if (x.id === 'hrv') items.push(['heart', 'var(--heart)', 'Morning check', '1–5 minutes lying still with the strap', `href="${x.href}"`, 'lying still']);
    else items.push(['check', x.id === 'bk' ? 'var(--bad)' : 'var(--move)', x.t, x.s.replace(/<[^>]+>/g, ''), `href="${x.href}"`]);
  }
  const y = shift(k, -1), ask = hr >= 5 && hr < 14 && (!S.tags[y] || TAGNOW === y) && (strapInUse() || Object.keys(S.wx).some(d => S.wx[d]?.hv != null));
  if (!items.length && !ask) return '';
  const row = ([icn, c, t, s, at]) => `<${at.startsWith('href') ? 'a' : 'button'} class="nw" ${at} style="--c:${c}"><span class="ti">${ic(icn)}</span>` +
    `<span class="grow"><b>${esc(t)}</b><span class="sub">${esc(s)}</span></span><span class="chev">›</span></${at.startsWith('href') ? 'a' : 'button'}>`;
  const tags = ask ? `<div class="nw tags" style="--c:var(--sleep)"><div class="tagtop"><span class="ti">${ic('sleep')}</span><b>${DAYTAG_ASK}</b></div>${dayTagChips(y, S.tags[y] || [], true)}</div>` : '';
  // Two or three things due sit side by side as tiles (one row of the screen, not three); one alone keeps its full line.
  const shown = items.slice(0, 3), tile = ([icn, c, t, s, at, sh]) => `<${at.startsWith('href') ? 'a' : 'button'} class="nwt" ${at} style="--c:${c}" aria-label="${esc(t)}: ${esc(s)}">` +
    `<span class="ti">${ic(icn)}</span><b>${esc(t)}</b><span class="sub">${esc(sh || s)}</span>` +
    `</${at.startsWith('href') ? 'a' : 'button'}>`;
  const list = shown.length >= 2 ? `<div class="nwtiles n${shown.length}">${shown.map(tile).join('')}</div>` : shown.map(row).join('');
  return `<section class="nowlist" aria-label="Due today">${list}${tags}</section>`;
}
// Today's meals in one card: each meal one tap from adding, with its kcal and protein. The kcal left are in the ring
// above, the protein left on the meal due, and the macros and what to eat next on Food, so none is repeated here.
function fuelCard() {
  const k = todayKey(), T = targets(), t = totals(k), due = nextMeal();
  const rows = MEALS.map(([m, l]) => {
    const mt = totals(k, m);
    return `<button class="mtile ${mt.n ? 'has' : ''} ${m === due && !mt.n ? 'due' : ''}" data-act="addto" data-m="${m}" aria-label="${l}: ${mt.n ? `${fmt(mt.k)} kcal, add more` : 'add'}">` +
      `<span class="mi">${ic(MEAL_IC[m])}</span><span class="ml">${l}</span>${mt.n ? `<b class="num">${fmt(mt.k)}</b>` +
      `<span class="msub">${Math.round(mt.p)} g protein</span>` : `<b class="add">${ic('plus')}</b>` +
      `<span class="msub">${m === due ? 'due now' : 'empty'}</span>`}</button>`;
  }).join('');
  return `<section class="card" id="fuel" aria-label="Meals: ${Math.round(t.p)} of ${T.protein} g protein"><div class="mtiles">${rows}</div></section>`;
}
// The one thing your data says that is most worth knowing today, in one line: the tap opens where it is explained.
function insightCard() {
  const H = headline();
  if (!H.length) return '';
  // A deck: today's starts where the date puts it, and a fling brings up the next (motion.js).
  const start = new Date().getDate() % H.length, i = (start + (deckI ?? 0)) % H.length, h = H[i];
  const c = { food: 'var(--fuel)', heart: 'var(--heart)', sleep: 'var(--sleep)', body: 'var(--body)', move: 'var(--move)', train: 'var(--move)' }[h.dom] || 'var(--accent)';
  const many = H.length > 1;
  return `<a class="card tap insight ${many ? 'deck' : ''} ${deckI ? 'enter' : ''}" href="${h.href}" ${many ? 'data-fling="deck"' : ''} data-k="ins${i}">` +
    `<span class="ico" style="--c:${c}">${ic('spark')}</span><span>` +
    `<span class="eyebrow">From your data${many ? ` · ${(i - start + H.length) % H.length + 1} of ${H.length}` : ''}</span>` +
    `<b>${esc(h.t)}</b></span><span class="chev">›</span>${many ? `<span class="deckdots">${H.map((_, j) => `<i class="${j === i ? 'on' : ''}">` +
    `</i>`).join('')}</span>` : ''}</a>`;
}
// The first week: what to do first, in place of claims there is no data for yet (dataDays in insights.js).
function startCard() {
  const left = DATA_MIN - dataDays(), strap = strapInUse();
  return `<section class="card insight start"><span class="ico" style="--c:var(--accent)">${ic('spark')}</span><span>` +
    `<span class="eyebrow">Getting started · ${plural(left, 'day')} to go</span><b>Weigh in, log each meal${strap ? ', do the morning check' : ', wear the watch to bed'}</b>` +
    `<span class="sub">Your own figures start after a week of data.</span></span></section>`;
}
// The body and movement side by side: the weight trend with its rate, and today's steps against the goal.
function bodyMove() {
  const k = todayKey(), T = targets(), M = T.model, stRaw = S.steps[k], st = stRaw || 0, A = activityWeek(), goal = factOf('stepTarget').value;
  const ser = series().filter(x => gapDays(x.k, k) < 30), w = S.weights[k];
  let spark = '';
  if (ser.length >= 2) {
    const v = ser.map(x => x.t), lo = Math.min(...v), hi = Math.max(...v), span = Math.max(1, gapDays(ser[0].k, k));
    const pts = ser.map(x => [(gapDays(ser[0].k, x.k) / span * 120).toFixed(1), (34 - (x.t - lo) / (hi - lo || 1) * 28).toFixed(1)]);
    spark = `<svg class="mspark" viewBox="0 0 120 38" preserveAspectRatio="none" style="--c:var(--body)" aria-hidden="true"><path class="fill" d="M${pts.map(p => p.join(',')).join('L')}L120,38L0,38Z"/><path d="M${pts.map(p => p.join(',')).join('L')}"/></svg>`;
  }
  const rate = M.rate ?? (T.slope != null ? T.slope * 7 : null);
  return `<div class="duo slim">
    <button class="card tap" data-act="weigh" data-s="weights" data-why="trend" style="text-align:left;font:inherit;color:inherit;border:0">
      <span class="eyebrow">Weight ${w != null ? '· today' : '· trend'}</span>
      <div class="dualrow"><span class="kpi"><b class="num">${w != null ? r1(w) : fact('weight')}<i>kg</i></b><span class="sub">${rate != null ? `${sign(rate, 2)} kg a week` : 'weigh in for the rate'}${w != null ? `<br>trend ${fact('weight')} kg` : ''}${sureOf('weight')}</span></span>${spark}</div></button>
    <section class="card tap mvcard" data-why="steps"><a class="mvlink" href="#review-long">
      <span class="eyebrow">Move</span>
      <div class="dualrow">${ring('t-steps', st / goal, { c: 'var(--move)', size: 46, stroke: 8, cls: 'mvring', inner: stRaw == null ? `<b class="num">${DASH}</b>` : `<b class="num">${Math.round(Math.min(999, st / goal * 100))}<i>%</i></b>` })}<span class="kpi">` +
        `<b class="num">${stRaw == null ? DASH : fmt(st)}</b><span class="sub">of ${fact('stepTarget')} steps${A.n ? `<br>${Math.round(A.who)}/150 active min/wk` : ''}</span>` +
        `</span></div></a><p class="sub small mvwhy">${why('steps', sureOf('stepTarget'))}</p></section></div>`;
}
// Last night: length, stages, heart rate asleep, and how regular the week's sleep has been.
function nightCard() {
  const k = todayKey(), sx = S.sleepx[k], sl = S.sleep[k], Q = sri();
  if (sl == null && !sx) return '';
  const prev = range(28, shift(k, -1)), H = versus(sx?.hr, prev.map(d => S.sleepx[d]?.hr));
  return `<button class="card tap" data-act="dayx" data-k="${k}" style="display:block;width:100%;text-align:left;font:inherit;color:inherit;border:0">${cardHead('Last night', 'sleep', 'var(--sleep)', '<span class="chev">›</span>')}
    ${stats([[sl != null ? `${Math.floor(sl)}<i>h</i> ${Math.round((sl % 1) * 60)}<i>m</i>` : DASH, 'asleep'],
        [sx?.hr ? `${Math.round(sx.hr)}<i>bpm</i>` : DASH, `heart rate asleep${H.word && H.word !== 'usual' ? `, ${H.word}` : ''}`],
        [Q.v != null ? Math.round(Q.v) : DASH, Q.v != null ? 'regularity (SRI)' : 'regularity after 5 nights']])}
    ${sx ? miniStages(sx) : ''}</button>`;
}
// Training on Today is one card and two buttons: the next session in openGym (exercises, loads, today's guidance),
// and what you have lifted. When the plan in openGym is out of date, the card says so in one line.
function trainCard() {
  if (!ogOn()) return '';
  const k = todayKey(), did = nextDay(shift(k, 1)), plan = sessionPlan(shift(k, 1), did), R = readiness();
  if (!plan.lifts.length) return '';
  const never = !S.meta.ogplan, stale = never || ogPlanStale();
  return `<section class="card trcard">${cardHead(S.lifts[k] ? 'Done today · next in openGym' : 'Next in openGym', 'train', 'var(--move)', '<button class="more-link" data-act="trainlog">History ›</button>')}
    <div class="trrow"><div class="trnext"><b>${esc(plan.name)}</b><span class="sub">${esc(plan.focus)}</span><span class="sub ease lv-${R.level}"><span class="dot"></span>${EASE[R.level][0]}</span></div><button class="solid" data-act="nextgo">Session</button></div>
    ${stale ? `<a class="trplan" href="#set-train">${never ? 'Put your plan in openGym' : 'Plan changed: send it to openGym again'}<span class="chev">›</span></a>` : ''}</section>`;
}
// ---------- evening ----------
// From the chosen hour (or from 18:00 while the phone is dark) until 5 in the morning Today is the calm one: warmer, lower
// colours (depth.css, html.evening), the noisy cards put away, and what is left to close the day, with last night's sleep. It only changes how
// Today is drawn; nothing is written. 'Off' keeps Today as it is all day.
function evening() {
  const e = S.settings.evening;
  if (e === 'off') return false;
  const h = new Date().getHours();
  return h >= +e || h < 5 || (h >= 18 && matchMedia('(prefers-color-scheme: dark)').matches);
}
// Puts the class on the page; true when it changed. The colours cross-fade on a spring (depth.css).
function applyEvening() {
  const root = document.documentElement, on = evening(), was = root.classList.contains('evening');
  const t = S.settings.theme, dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  root.classList.toggle('evening', on); root.classList.toggle('edark', dark);
  return on !== was;
}
if (typeof setInterval === 'function') setInterval(() => { if (applyEvening() && tab === 'today' && !overlay && !pop) renderSoft(); }, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && applyEvening() && tab === 'today' && !overlay && !pop) renderSoft(); });
// Tomorrow, in one line: the lift in openGym, else the first thing the morning asks for.
function tomorrow() {
  const k = todayKey();
  if (ogOn()) { const plan = sessionPlan(shift(k, 1), nextDay(shift(k, 1))); if (plan.lifts.length) return { t: plan.name, s: plan.focus, at: 'href="#set-train"' }; }
  if (strapState().owned) return { t: 'Morning check', s: 'Lying still, before getting up', at: 'href="#recovery-rec"' };
  return { t: 'Weigh in', s: 'Before food or water', at: 'data-act="weigh" data-s="weights"' };
}
// What is left to close the day: protein still to go, tomorrow's first thing, and one calm line about the night.
function closeCard() {
  const k = todayKey(), T = targets(), left = Math.round(T.protein - totals(k).p), tm = tomorrow(), need = trioData().sleep.need;
  const tag = at => at.startsWith('href') ? 'a' : 'button';
  return `<section class="card close" aria-label="Close the day"><div class="cl2">
    <a class="cl" href="#food" style="--c:var(--pro)"><span class="eyebrow">Protein</span>${left > 0 ? `<b class="num">${left}<i>g to go</i></b>` : '<b class="num">Done</b>'}</a>
    <${tag(tm.at)} class="cl" ${tm.at} style="--c:var(--sleep)"><span class="eyebrow">Tomorrow</span><b>${esc(tm.t)}</b><span class="sub">${esc(tm.s)}</span></${tag(tm.at)}></div>
    <p class="sub wind">Lights low. Sleep needs about ${r1(need)} h.</p></section>`;
}
// Wide screens: four live tiles under the rings, each one tap from its screen (hidden on a phone, styles.css).
function liveCard() {
  const k = todayKey(), T = targets(), t = totals(k), st = S.steps[k] || 0, goal = factOf('stepTarget').value;
  const left = Math.round(T.protein - t.p), hk = Object.keys(S.hrv).sort().pop(), hv = hk ? S.hrv[hk]?.rmssd : null;
  const days = range(7), tk = days.map(d => totals(d).k), logged = tk.filter(x => x > 0), avg = logged.length ? mean(logged) : null;
  const hrv = days.map(d => S.hrv[d]?.rmssd ?? null), hv7 = hrv.filter(x => x != null), lo = Math.min(...hv7), hi = Math.max(...hv7);
  const hbars = days.map((d, i) => `<i class="${d === k ? 'on' : ''}" style="--f:${hrv[i] == null ? 0 : hi > lo ? (.3 + .7 * (hrv[i] - lo) / (hi - lo)).toFixed(3) : .6}"></i>`).join('');
  const bars = days.map((d, i) => `<i class="${d === k ? 'on' : ''}" style="--f:${clamp(tk[i] / (T.kcal * 1.2), 0, 1).toFixed(3)}"></i>`).join('');
  const fill = (f, c) => `<span class="lbar" style="--f:${clamp(f, 0, 1).toFixed(3)};--c:${c}"></span>`;
  return `<section class="live" aria-label="Live">
    <a class="lt card tap" href="#food" style="--c:var(--pro)"><span class="eyebrow">Protein</span><b class="num">${left > 0 ? `${left}<i>g left</i>` : 'Done'}</b>${fill(T.protein ? t.p / T.protein : 0, 'var(--pro)')}<span class="sub">${Math.round(t.p)} of ${T.protein} g</span></a>
    <a class="lt card tap" href="#review-long" style="--c:var(--move)"><span class="eyebrow">Steps</span><b class="num">${fmt(st)}</b>${fill(goal ? st / goal : 0, 'var(--move)')}<span class="sub">of ${fmt(goal)}</span></a>
    <a class="lt card tap" href="#recovery-rec" style="--c:var(--heart)"><span class="eyebrow">HRV</span><b class="num">${hv ? `${Math.round(hv)}<i>ms</i>` : DASH}</b>${hk ? `<span class="lweek" aria-hidden="true">${hbars}</span>` : ''}<span class="sub">${hk ? `morning ${dateLabel(hk)}` : 'no morning check yet'}</span></a>
    <a class="lt card tap" href="#review-week" style="--c:var(--fuel)"><span class="eyebrow">Week</span><b class="num">${avg != null ? `${fmt(Math.round(avg))}<i>kcal</i>` : DASH}</b><span class="lweek" aria-hidden="true">${bars}</span></a></section>`;
}
function vToday() {
  const h = new Date().getHours(), greet = h < 5 ? 'Late night' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  return `${appbar(greet, dateLabel(todayKey(), { weekday: 'long', day: 'numeric', month: 'long' }), syncPill() + tlLink(todayKey()))}
    ${devChip()}${storeDot()}${welcome()}${needsSyncLine() ? syncLine() : ''}${evening() ? '' : part(hintCard)}
    ${evening() ? `${part(targetNote)}${part(illCard)}${part(o2Card)}<div class="hero">${part(nextCard)}${part(trio)}</div>${part(closeCard)}${part(fuelCard)}${part(nightCard)}` : `${part(targetNote)}${part(illCard)}${part(o2Card)}<div class="hero">${part(nextCard)}${part(weekDue)}${part(trio)}</div>${part(liveCard)}${part(updCard)}${part(nowList)}${weekDue() ? '' : part(dataDays() < DATA_MIN ? startCard : insightCard)}${part(fuelCard)}${part(shoulderCard)}${part(trainCard)}${part(nightCard)}${part(bodyMove)}`}`;
}

// ---------- the log button ----------
// Everything that can be logged, from any screen: the meals (the one that is due first), a quick number, the scale,
// the tape, and the strap.
// ---------- day tags ----------
// What the day held that nothing else records: one tap each, for today or yesterday (the morning check is read
// against the day before, so before noon yesterday comes first while it is unanswered).
let TAGK = null, TAGNOW = null;   // TAGNOW: the day being answered on Today, kept on screen until the app is closed
function tagDay() {
  const t = todayKey(), y = shift(t, -1);
  if (TAGK === t || TAGK === y) return TAGK;
  return new Date().getHours() < 12 && !S.tags[y] ? y : t;
}
function tagRow() {
  const k = tagDay(), on = S.tags[k] || [], t = todayKey();
  return `<div class="tagrow">${seg('tagday', [[shift(t, -1), 'Yesterday'], [t, 'Today']], k, 'tight')}
    ${dayTagChips(k, on)}
    <p class="sub small">${on.length ? 'Answered: what is not lit counts as not that day.' : 'Not answered yet: this day is left out of what moves your HRV.'}</p></div>`;
}
// The Log sheet folds the strap's tools into one tile when no strap has been used lately; a tap opens them.
const LOGX = { strap: false };
function vLog() {
  const k = overlay ? day : tab === 'food' ? day : todayKey(), m = nextMeal(), when = k === todayKey() ? 'today' : dateLabel(k, { weekday: 'long', day: 'numeric', month: 'short' });
  const tile = (icn, c, l, s, at, next) => `<${at.startsWith('href') ? 'a' : 'button'} class="qa ${next ? 'next' : ''}" ${at} style="--c:${c}" data-i="${icn}"><span class="qi">${ic(icn)}</span><span class="ql">${l}</span>${s ? `<span class="qs">${s}</span>` : ''}</${at.startsWith('href') ? 'a' : 'button'}>`;
  const meals = MEALS.map(([mm, l]) => { const t = totals(k, mm); return tile(MEAL_IC[mm], 'var(--fuel)', l, t.n ? `${fmt(t.k)} kcal` : '', `data-act="addto" data-m="${mm}" data-k="${k}"`, mm === m && k === todayKey()); }).join('');
  const strap = strapInUse(), open = strap || LOGX.strap;
  const strapTiles = `${tile('strap', 'var(--heart)', 'Strap', HR.conn === 'on' ? `${HR.bpm ?? DASH} bpm`
        : `${recList().length} sessions`, 'href="#strap-live" data-act="popnav"')}${tile('heart', 'var(--heart)',
        strap ? 'Morning check' : 'Morning', S.hrv[todayKey()] ? 'done' : '', 'href="#recovery-rec" data-act="popnav"')}${tile('breathe',
        'var(--pro)', 'Breathe', '', 'href="#lab-breathe" data-act="popnav"')}${tile('pulse', 'var(--heart)', 'Spot check', '',
        'href="#lab-spot" data-act="popnav"')}${tile('insight', 'var(--heart)', 'Live', '',
        'href="#lab-live" data-act="popnav"')}${tile('wave', 'var(--good)', 'Resonance', 'finder',
        'href="#lab-rf" data-act="popnav"')}${tile('stand', 'var(--sleep)', 'Stand-up', 'test',
        'href="#lab-ortho" data-act="popnav"')}`;
  return `${sheetTop(`Log · ${when}`, 'What happened?', 'log')}
    <div class="eyebrow qlabel">Food</div>
    <div class="qgrid">${meals}${tile('bolt', 'var(--fuel)', 'Quick kcal', 'a meal out',
        `data-act="addto" data-m="${m}" data-k="${k}" data-c="quick"`)}${tile('copy', 'var(--fuel)', 'Plates',
        `${S.plates.length + THALI.length}`, `data-act="addto" data-m="${m}" data-k="${k}" data-c="thali"`)}${tile('search',
        'var(--fuel)', 'Search', 'any food', `data-act="addto" data-m="${m}" data-k="${k}" data-c="find"`)}${tile('scan', 'var(--fuel)',
        'Barcode', 'a pack', `data-act="scango" data-m="${m}" data-k="${k}"`)}</div>
    <div class="eyebrow qlabel">Body</div>
    <div class="qgrid">${tile('body', 'var(--body)', 'Weight', S.weights[todayKey()] != null ? `${kg(S.weights[todayKey()])} kg`
        : '', 'data-act="weigh" data-s="weights"')}${tile('tape', 'var(--body)', 'Waist', '',
        'data-act="weigh" data-s="waist"')}${tile('move', 'var(--move)', 'Cardio', '', 'data-act="cardioadd"')}${tile('sleep',
        'var(--sleep)', 'Your day', '', `data-act="dayx" data-k="${todayKey()}"`)}</div>
    <div class="eyebrow qlabel">What the day held</div>${tagRow()}
    <div class="eyebrow qlabel">${open ? 'Heart, with the strap' : 'Heart'}</div>
    <div class="qgrid">${open ? strapTiles : `${tile('heart', 'var(--heart)', 'Recovery', '', 'href="#recovery-rec" data-act="popnav"')}${tile('breathe',
        'var(--pro)', 'Breathe', '', 'href="#lab-breathe" data-act="popnav"')}${tile('strap', 'var(--heart)', 'Strap tools', '5 more', 'data-act="logstrap"')}`}</div>` +
      `</aside>`;
}

// ---------- the log button, held ----------
// Hold + and the three foods you log most at the meal due now rise out of it, where the thumb already is. Slide onto
// one and let go, or let go and tap one: it is logged at the amount you last chose, with Undo. A plain tap still
// opens Log. The day is the one Log would use (the day on Food, otherwise today).
const QUICK = { on: false, drag: false, k: null, m: null, ids: [], hot: null, x0: 0, y0: 0 };
function quickPicks(m) {
  // Your own count at this meal, discounted when you have not logged it in three weeks; then your other meals; then
  // the usual foods, so a new phone still offers three.
  const fr = S.freq[m] || {}, all = {}, recent = new Map(recentFoods().map(e => [e.id, e]));
  for (const mm in S.freq) for (const id in S.freq[mm]) all[id] = (all[id] || 0) + S.freq[mm][id];
  const score = id => (fr[id] || 0) * (recent.has(id) ? 1 : 0.3) + (all[id] || 0) * 0.05;
  const ids = [...new Set([...Object.keys(all).sort((a, b) => score(b) - score(a)), ...USUAL[m]])];
  const out = [];
  for (const id of ids) {
    const f = recent.get(id) || food(id);
    if (f && f.cat !== 'quick') out.push({ f, q: recent.get(id)?.q || 1 });
    if (out.length === 3) break;
  }
  return out;
}
function quickOpen() {
  if (pop) return ACT.log();
  const fab = $('#fab');
  if (!fab || QUICK.on) return;
  QUICK.k = overlay ? day : tab === 'food' ? day : todayKey(); QUICK.m = nextMeal();
  const picks = quickPicks(QUICK.m);
  QUICK.ids = picks.map(x => [x.f, x.q]);
  let el = $('#quick');
  if (!el) { el = document.createElement('div'); el.id = 'quick'; document.body.appendChild(el); }
  el.innerHTML = `<div class="qk-list" role="menu" aria-label="Log in one tap"><p class="qk-h">${esc(mealName(QUICK.m))}${QUICK.k === todayKey() ? '' : ` · ${dateLabel(QUICK.k, { weekday: 'long' })}`}</p>` +
    picks.map((x, i) => `<button type="button" role="menuitem" data-qk="${i}" style="--n:${i}"><b>${esc(x.f.n.replace(/ \(.*| \/.*/, ''))}</b>` +
      `<span>${esc(portion({ ...x.f, q: x.q }))} · ${fmt(x.f.k * x.q)} kcal</span></button>`).join('') + '</div>';
  // Out of the button: above it on a phone (the bar is at the bottom), beside it in a tablet's rail.
  const r = fab.getBoundingClientRect(), L = el.firstElementChild, rail = r.top < innerHeight / 2;
  L.classList.toggle('down', rail);
  L.style.left = rail ? `${Math.round(r.right + 12)}px` : `${Math.round(clamp(r.left + r.width / 2 - 140, 12, innerWidth - 292))}px`;
  L.style.top = rail ? `${Math.round(r.top)}px` : '';
  L.style.bottom = rail ? '' : `${Math.round(innerHeight - r.top + 12)}px`;
  QUICK.on = true; QUICK.hot = null; shellPush();
  document.body.classList.add('quick');
  void el.offsetWidth; el.classList.add('on');
  history.pushState({ quick: 1 }, '');
}
function quickClose(back = true) {
  if (!QUICK.on) return;
  QUICK.on = false; QUICK.hot = null; shellPush();
  document.body.classList.remove('quick');
  const el = $('#quick');
  el?.classList.remove('on');
  setTimeout(() => { if (!QUICK.on && el) el.innerHTML = ''; }, 260);
  if (back && history.state?.quick) history.back();
}
function quickLog(i) {
  const pick = QUICK.ids[+i];
  if (!pick) return quickClose();
  const [f, q] = pick, k = QUICK.k, m = QUICK.m;
  // Felt at once; saved and drawn once the list has faded, so the save never costs a frame of the fade.
  buzz('ok'); quickClose();
  setTimeout(() => quickCommit(f, q, k, m), motionOK() ? 200 : 0);
}
function quickCommit(f, q, k, m) {
  const was = day;
  day = k;
  const sn = snapDay(k);
  bump(m, f, q);
  day = was;
  render();
  addedToast(`${f.n.replace(/ \(.*| \/.*/, '')} · ${whereTo(m, k)}`, sn, f.k * q, q);
}
PRESS.fab = () => { quickOpen(); QUICK.drag = QUICK.on; };
PRESS.fab.buzz = 'tick';
(() => {
  const hotAt = (x, y) => document.elementFromPoint(x, y)?.closest?.('#quick [data-qk]') || null;
  const setHot = b => {
    if (b === QUICK.hot) return;
    QUICK.hot?.classList.remove('hot'); QUICK.hot = b; b?.classList.add('hot');
    if (b) buzz('detent');
  };
  // The finger that held + can slide straight onto a food: the one under it lights, and letting go there logs it.
  document.addEventListener('pointerdown', e => { QUICK.x0 = e.clientX; QUICK.y0 = e.clientY; }, { capture: true, passive: true });
  // Once a frame, not on every move: lighting one restyles it, and the next look-up would make the browser restyle
  // the page again before it can say what is under the finger.
  let at = null;
  document.addEventListener('pointermove', e => {
    if (!QUICK.on || !QUICK.drag) return;
    if (!at) requestAnimationFrame(() => { const p = at; at = null; if (QUICK.on && QUICK.drag) setHot(hotAt(p[0], p[1])); });
    at = [e.clientX, e.clientY];
  }, { passive: true });
  document.addEventListener('pointercancel', () => { QUICK.drag = false; setHot(null); }, true);
  document.addEventListener('pointerup', e => {
    if (!QUICK.on || !QUICK.drag) return;
    QUICK.drag = false;
    const b = hotAt(e.clientX, e.clientY);
    if (b) return quickLog(b.dataset.qk);
    // Let go on the button: the menu stays for a tap. Slid off to nothing: it closes.
    if (Math.hypot(e.clientX - QUICK.x0, e.clientY - QUICK.y0) > 24) quickClose();
  }, true);
  document.addEventListener('click', e => {
    // The click that ends the hold itself was already swallowed (feel.js, long press).
    if (!QUICK.on || e.defaultPrevented) return;
    const b = e.target.closest('#quick [data-qk]');
    e.preventDefault(); e.stopPropagation();
    if (b) quickLog(b.dataset.qk); else { buzz('tick'); quickClose(); }
  }, true);
  for (const [t, f] of [['popstate', () => quickClose(false)], ['hashchange', () => quickClose(false)], ['keydown', e => { if (e.key === 'Escape') quickClose(); }]]) globalThis.addEventListener?.(t, f);
})();

// ---------- the scale and the tape ----------
// A number that is easy to set with a thumb: steppers, a ruler, and the field itself. It starts at your trend, says
// how far from it you are, and asks before keeping a reading far off it.
const WG = { s: 'weights', v: null, k: null, bad: false };   // bad: the field holds a number that does not count
function wgBase(s) {
  if (s === 'waist') { const wk = Object.keys(S.waist).sort().pop(); return wk ? S.waist[wk] : S.profile.waist0; }
  return r1(energyModel().W ?? trendOn(todayKey()) ?? S.profile.w0);
}
// Where the dial opens: the last reading before that day (the next one is nearly always close to it), else the trend.
function wgStart(s, k) { const last = Object.keys(S[s]).filter(x => x < k).sort().pop(); return last ? S[s][last] : wgBase(s); }
function vWeigh() {
  const s = WG.s, isW = s === 'weights', k = WG.k || todayKey(), base = wgBase(s), step = isW ? 0.1 : 0.5;
  const last = Object.keys(S[s]).filter(x => x < k).sort().pop();
  // The dial starts at the last reading (the next is nearly always close to it), not at a made-up number.
  const v = WG.v ?? S[s][k] ?? wgStart(s, k), d = v - base;
  // The very first reading: an empty field, not a made-up starting number to save by mistake.
  const first = !Object.keys(S[s]).length && WG.v == null;
  return `${sheetTop(isW ? 'After the toilet, before food or water' : 'Midway between the lowest rib and the hip bone, after breathing out', isW ? 'Weigh in' : 'Waist', `weigh-${s}`)}
    ${seg('wgday', [[todayKey(), 'Today'], [shift(todayKey(), -1), 'Yesterday']], k, 'tight')}
    <div class="amount"><button class="step" data-act="wg" data-d="-1" data-repeat="wg-" aria-label="Less">−</button>` +
      `<label class="qbox"><input id="wgin" class="qin num" type="number" inputmode="decimal" step="${step}" value="${first ? '' : r1(v)}" placeholder="${r1(base)}" enterkeyhint="done" aria-label="${isW ? 'Weight in kg' : 'Waist in cm'}">` +
      `<span>${isW ? 'kg' : 'cm'}</span></label>` +
      `<button class="step" data-act="wg" data-d="1" data-repeat="wg+" aria-label="More">+</button></div>
    ${dialHtml('wg', s, dialSnap(s, v) ?? base)}
    <p class="sub center num" id="wgnote">${first ? `Your first ${isW ? 'weigh-in' : 'waist'}: spin the dial or tap the number` : isW
        ? `${Math.abs(d) < 0.05 ? 'On' : `${sign(d, 1)} kg from`} your trend of ${r1(base)} kg`
        : `${Math.abs(d) < 0.25 ? 'Same as' : `${sign(d, 1)} cm from`} the last, ${r1(base)} cm`}${last ? ` · last ${dateLabel(last,
        { weekday: 'short', day: 'numeric', month: 'short' })}` : ''}</p>
    <div class="rowb">${S[s][k] != null ? '<button class="ghost" data-act="wgdel">Remove</button>' : ''}<span class="grow"></span><button class="solid" data-act="wgsave">Save ${isW ? 'weight' : 'waist'}</button></div></aside>`;
}
// The dial's callback (toys.js): the value is kept at once; the number beside the wheel is rewritten at most every 90 ms
// while it spins, since each rewrite is a layout, and for the last tick after it stops.
SCRUB.wg = v => {
  WG.v = v; WG.bad = false;
  if (SCRUB.wg.t) return;
  SCRUB.wg.t = setTimeout(() => { SCRUB.wg.t = 0; const i = $('#wgin'); if (i && document.activeElement !== i && WG.v != null) i.value = r1(WG.v); wgNote(); }, 90);
};
function wgNote() {
  const el = $('#wgnote'), base = wgBase(WG.s), d = WG.v - base;
  if (el && !Object.keys(S[WG.s]).length) el.firstChild.textContent = `Your first ${WG.s === 'weights' ? 'weigh-in' : 'waist'}: ${r1(WG.v)} ${WG.s === 'weights' ? 'kg' : 'cm'}`;
  else if (el) el.firstChild.textContent = WG.s === 'weights' ? `${Math.abs(d) < 0.05 ? 'On' : `${sign(d, 1)} kg from`} your trend of ${r1(base)} kg` : `${Math.abs(d) < 0.25 ? 'Same as' : `${sign(d, 1)} cm from`} the last, ${r1(base)} cm`;
}
function todayAct(a, el) {
  if (a === 'tnoteok') { if (S.meta.tnote) S.meta.tnote.seen = true; save(); buzz('tick'); render(); return true; }
  if (a === 'logstrap') { LOGX.strap = true; buzz('tick'); renderView(); return true; }
  if (a === 'tagday') { TAGK = el.dataset.v; buzz('tick'); renderView(); return true; }
  if (a === 'daytag') {
    const k = el.dataset.k, v = el.dataset.v, was = S.tags[k] || [];
    let next = v === 'none' ? (was.includes('none') ? [] : ['none']) : was.includes(v) ? was.filter(x => x !== v) : [...was.filter(x => x !== 'none'), v];
    next = cleanTags(next);
    if (next) S.tags[k] = next; else delete S.tags[k];
    TAGK = k; if (el.dataset.now) TAGNOW = k; save(); buzz(next?.includes(v) ? 'ok' : 'tick'); render(); return true;
  }
  if (a === 'amstart') {
    STU.run = 'morning'; if (HR.result && HR.result.type !== 'morning') HR.result = null; navTo('strap-live');
    // The strap already on and beating: the check starts now, not after a second tap (its first minute settles anyway).
    if (HR.conn === 'on' && !HR.mode && HR.contact !== false && WEAR.who === 'me') { hrStart('morning'); toast('Morning check started. Lie still.'); }
    return true;
  }
  if (a === 'gotoday') { if (tab !== 'food') day = todayKey(); return false; }
  if (a === 'popnav') { const h = el.getAttribute('href'); if (!h) return false; navTo(h.slice(1)); return 'nav'; }
  if (a === 'addto') {
    day = el.dataset.k || todayKey(); addNext = el.dataset.c || null;
    navTo(`add-${el.dataset.m}`);
    return true;
  }
  if (a === 'weigh') {
    WG.s = el.dataset.s || 'weights'; WG.v = null; WG.k = todayKey(); WG.bad = false; if (pop) { pop = { kind: 'weigh' }; render(); buzz('tick'); } else openPop({ kind: 'weigh' });
    // The dial opens at your last reading: spin it, or tap the number to type it instead (the keyboard's Done saves).
    return true;
  }
  // Save or Remove in the shell's sheet (Sheet.kt): the day and the number set there, then the page's own act.
  if (a === 'wgnat') {
    if (pop?.kind !== 'weigh') return true;
    if ([todayKey(), shift(todayKey(), -1)].includes(el.dataset.k)) WG.k = el.dataset.k;
    const v = el.dataset.v ? +el.dataset.v : NaN; WG.v = Number.isFinite(v) ? v : null; WG.bad = false;
    return todayAct(el.dataset.do === 'wgdel' ? 'wgdel' : 'wgsave', el);
  }
  if (a === 'wgday') { WG.k = el.dataset.v; WG.v = null; WG.bad = false; buzz('tick'); render(); return true; }
  if (a === 'wg') {
    const step = WG.s === 'weights' ? 0.1 : 0.5, cur = WG.v ?? S[WG.s][WG.k || todayKey()] ?? wgStart(WG.s, WG.k || todayKey());
    WG.v = r1(Math.round((cur + step * +el.dataset.d) / step) * step); WG.bad = false; buzz('tick');
    const i = $('#wgin'); if (i) i.value = r1(WG.v);
    dialTo('wg', WG.v); wgNote(); return true;
  }
  if (a === 'wgin') { const v = num(el.value, ...LIMITS[WG.s]); WG.bad = v == null && el.value !== ''; if (v != null) { WG.v = v; dialTo('wg', v); wgNote(); } return true; }
  if (a === 'wgsave' || a === 'wgdel') {
    const s = WG.s, k = WG.k || todayKey(), prev = S[s][k], prevMan = S.manual[s]?.[k];
    // What the field says is what is saved: spun or typed, and never a stale number behind a typed one that did not count.
    const typed = a === 'wgdel' || WG.bad ? null : num(WG.v ?? $('#wgin')?.value ?? prev ?? wgStart(s, k), ...LIMITS[s]), v = typed == null ? null : r1(typed);
    // Never an implausible value (sane.js), whether it was spun or typed.
    if (a === 'wgsave' && (v == null || !sane(s, v))) { buzz('warn'); toast($('#wgin')?.value === '' ? 'Type a number first' : 'That value is out of range'); return true; }
    if (MANUAL.includes(s)) setManual(s, k, v); else if (v == null) delete S[s][k]; else S[s][k] = r1(v);
    save(); closePop();
    const off = s === 'weights' && v != null ? weighCheck(k, v) : null, undo = { label: 'Undo',
        fn: () => { if (prev == null) { if (MANUAL.includes(s)) setManual(s, k, null); else delete S[s][k]; } else { S[s][k] = prev; if (MANUAL.includes(s) && !prevMan) delete S.manual[s][k]; } save(); render(); } };
    if (off != null) { buzz('warn'); toast(`${sign(off, 1)} kg from your trend. A typo?`, 7000, undo); }
    else { buzz(v == null ? 'heavy' : 'ok'); toast(v == null ? 'Removed' : `${r1(v)} ${s === 'weights' ? 'kg' : 'cm'} saved`, 5000, undo); }
    return true;
  }
  return false;
}
// Out of an open sheet to another screen: the sheet's own history entry becomes the new screen, so one back
// gesture returns to where you were, not to a screen with a closed sheet.
let addNext = null;
function navTo(hash) {
  if (pop && history.state?.pop) { pop = null; history.replaceState(null, '', '#' + hash); route(); }
  else { pop = null; location.hash = hash; }
}
// The app's shortcuts (long-press the icon; MainActivity.kt): log food for the meal due now, weigh in, or the
// morning check. Each opens the same screen the matching row on Today does.
function shortcut(to) {
  if (to === 'food') { day = todayKey(); addNext = null; return navTo(`add-${nextMeal()}`); }
  if (to === 'check') return navTo('recovery-rec');
  if (to !== 'weigh') return;
  const weigh = () => todayAct('weigh', { dataset: { s: 'weights' } });
  if (location.hash === '#today' && !overlay) return weigh();
  addEventListener('hashchange', () => setTimeout(weigh), { once: true });
  navTo('today');
}
// Loaded: this file ran to the end.
(self.LOADED ||= []).push('view-today.js');
