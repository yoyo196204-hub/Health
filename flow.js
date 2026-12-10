'use strict';
// One way of working on every tab: Due → Do → Done. Each tab opens with what is due there (one card, one action, the
// same look everywhere); the action is one tap or one gesture away; and finishing it always answers the same way: a
// haptic, a toast with Undo, and the card settling into a done state before it makes way for the next thing due.
// Also here: the app opening where you need it (the morning check, the meal that is due), what a pull to refresh
// brought in, and the gestures (swipe up on a ring, double-tap a meal, shake to undo, hold a number for its why).
// Every gesture has a button or a key that does the same, listed in You › Feel.

// ---------- Due ----------
// What is due on each tab, or null. Today's is the Next card (nextAction in view-today.js); the others ask for the
// one thing their tab is for. Each item: id, colour, icon, title, button, the button's attributes, and what it reads
// once done.
// Protein behind for the hour: the gap, and three foods to close it at the next meal, each one tap (dueRender). Shared by
// Today's Next card and Food's Due card; the figures are factOf('proteinGap').
function proteinDue() {
  const P = factOf('proteinGap');
  if (!P.behind || !P.m) return null;
  return { id: 'protein', m: P.m, c: 'var(--pro)', icon: 'bolt', t: `Protein ${P.have} of ${P.target} g: ${factText('proteinGap')} to go`, b: 'Add protein', at: `data-act="addto" data-m="${P.m}"`, picks: P.picks };
}
const DUE = {
  today: () => nextAction(),
  food: () => {
    const k = todayKey(), h = new Date().getHours(), m = nextMeal();
    if (day !== k || h < 6) return null;
    if (mealDue(k, m)) return { id: 'meal', m, c: 'var(--fuel)', icon: MEAL_IC[m], t: `${mealName(m)} not logged`, b: `Log ${mealName(m).toLowerCase()}`, at: `data-act="addto" data-m="${m}"` };
    return proteinDue();
  },
  recovery: () => {
    // The morning check, when due, is the first section of the tab already: it is not asked for twice.
    if (SUB.recovery !== 'rec' || amCardDue()) return null;
    const k = todayKey(), h = new Date().getHours();
    if (NATIVE && S.sleep[k] == null && h >= 5 && h < 14 && SYNC.status?.granted?.length) return { id: 'night', c: 'var(--sleep)', icon: 'sleep', t: 'Last night not synced yet', b: 'Sync now', at: 'data-act="sync"' };
    return null;
  },
  // Insights: the data checks that are off lead its brief already (checkBanner), and last week opens it: nothing more
  // is asked for here.
  review: () => null,
};
// What a finished item reads as, in the done state.
const DONE_WORDS = { hrv: 'Morning check done', meal: m => `${mealName(m)} logged`, protein: 'Protein on track', session: 'Session logged', weight: 'Weighed in', night: 'Night synced' };
const FLOW = { last: {}, show: {}, saveT: 0, undo: null, timer: 0 };
// A change to the data: what was due a moment ago may be done now.
const flowPlainSave = save;
// eslint-disable-next-line no-global-assign
save = function (...a) { FLOW.saveT = Date.now(); return flowPlainSave.apply(this, a); };

// The card at the top of a tab: due, or just done. `eyebrow` names it (Today's is "Next").
function dueCard(t, eyebrow = 'Due') {
  const N = DUE[t]?.(), live = t === tab && !overlay, now = Date.now();
  if (live) {
    const was = FLOW.last[t], same = was && N && N.id === was.id && N.m === was.m, where = `${SUB[t] || ''}|${day}`;
    // It went away because of something you just did, on the same part of the same day: it is done, not merely gone.
    if (was && was.id !== 'none' && !same && was.where === where && now - FLOW.saveT < 4000 && dueMet(was)) { FLOW.show[t] = { N: was, until: now + 2600 }; clearTimeout(FLOW.timer); FLOW.timer = setTimeout(() => dueSettle(t), 2700); }
    FLOW.last[t] = N && N.id !== 'none' ? { ...N, where } : null;
  }
  const D = FLOW.show[t];
  if (D && D.until > now) return dueRender(D.N, eyebrow, true);
  if (D) delete FLOW.show[t];
  return N ? dueRender(N, eyebrow) : '';
}
// Whether what was due is now actually done (not merely gone because the hour or the part of the tab changed).
function dueMet(N) {
  const k = todayKey();
  return { meal: () => !!totals(k, N.m).n, weight: () => S.weights[k] != null, hrv: () => !!S.hrv[k], session: () => !!S.lifts[k], night: () => S.sleep[k] != null, protein: () => true }[N.id]?.() ?? false;
}
// The done state gives way to what is due next, but never under a finger: a row being swiped keeps its place.
function dueSettle(t) {
  if (tab !== t) return;
  if (WARM.down || performance.now() - WARM.input < 600) { FLOW.timer = setTimeout(() => dueSettle(t), 400); return; }
  renderSoft();
}
function dueRender(N, eyebrow, settled = false) {
  const none = N.id === 'none', w = DONE_WORDS[N.id];
  if (settled) {
    // Done: a tick in its colour, what was done, and Undo (the same Undo as the toast, and a shake).
    return `<section class="card nextcard done settled" style="--c:${N.c}" aria-label="${eyebrow}" data-k="due-done">` +
      `<span class="ti">${ic('check')}</span><span class="grow"><span class="eyebrow">Done</span><b>${esc(typeof w === 'function' ? w(N.m) : w || 'Done')}</b></span>` +
      `${FLOW.undo ? '<button class="ghost mini2" data-act="undolast">Undo</button>' : ''}</section>`;
  }
  const tag = N.at.startsWith('href') ? 'a' : 'button', k = todayKey();
  // Protein: the three foods that close the gap at the next meal, logged at the size shown, one tap each.
  const pc = N.picks && day === k ? N.picks.map(x => `<button class="chip" data-act="q" data-m="${N.m}" data-id="${esc(x.id)}" data-d="${x.q}" aria-label="Add ${esc(x.n)}, ${x.p} g protein, to ${mealName(N.m).toLowerCase()}">+ ${esc(x.n)}${x.q === 1 ? '' : ` ×${qtxt(x.q)}`} <span class="muted">${x.p} g</span></button>`) : [];
  // The meal that is due: yesterday's again, or your usual, in one tap from here (the diary day must be today). On Food
  // its own card, just below, carries the same.
  const chips = pc.length ? pc : N.id === 'meal' && day === k && tab !== 'food' ? mealChips(N.m, shift(k, -1), undefined, 1) : [];
  const sub = N.s ? `<span class="sub small">${esc(N.s)}</span>` : '';
  const rem = N.rem && NATIVE ? `<button class="chip" data-act="remam" data-v="07:30">Remind me at 7:30</button>` : '';
  return `<section class="card nextcard ${none ? 'done' : ''} ${chips.length || rem ? 'haschips' : ''}" style="--c:${N.c}" aria-label="${eyebrow}" data-k="due-${N.id}">` +
    `<span class="ti">${ic(N.icon)}</span><span class="grow"><span class="eyebrow">${eyebrow}</span><b>${esc(N.t)}</b>${sub}</span>` +
    `<${tag} class="${none ? 'ghost' : 'solid'} mini2" ${N.at}>${esc(N.b)}</${tag}>${chips.length || rem ? `<div class="mempty">${chips.join('')}${rem}</div>` : ''}</section>`;
}

// ---------- Done: one confirmation, everywhere ----------
// Every toast that carries Undo is remembered for two minutes: the done card's Undo, a shake and Ctrl+Z all reach it.
const flowPlainToast = toast;
// eslint-disable-next-line no-global-assign
toast = function (msg, ms, action) {
  if (action && action.label === 'Undo' && typeof action.fn === 'function') {
    const rec = { msg: String(msg).split(' · ')[0], t: Date.now() }, fn = action.fn;
    rec.fn = () => { if (FLOW.undo === rec) FLOW.undo = null; fn(); };
    FLOW.undo = rec;
    action = { ...action, fn: rec.fn };
  }
  return flowPlainToast(msg, ms, action);
};
// A save that finished something: the saved haptic, and a toast with Undo. undo() puts the data back; the save and
// the redraw after it are done here.
function doneToast(msg, undo, ms = 5000) {
  buzz('ok');
  toast(msg, ms, { label: 'Undo', fn: () => { undo(); save(); render(); buzz('tick'); toast('Undone'); } });
}
function undoLast() {
  const U = FLOW.undo;
  if (!U || Date.now() - U.t > 120000) { FLOW.undo = null; buzz('warn'); toast('Nothing to undo'); return false; }
  const before = $('#toast')?.textContent;
  $('#toast')?.classList.remove('show');
  U.fn();
  if ($('#toast')?.textContent === before) { buzz('tick'); toast(`Undone: ${U.msg}`); }
  return true;
}
addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !e.target.closest?.('input, textarea, [contenteditable]')) { e.preventDefault(); undoLast(); }
});

// ---------- context: open where you need it ----------
// Once a day each: before 11, with the strap in use and no check yet, the app opens on the morning check (with Skip,
// and a way to stop it for good); at a meal time with that meal not logged, Today opens with its tile in focus.
// Only when the app opens on Today, never over a screen you chose.
const MEAL_HOURS = { breakfast: [7, 11], lunch: [12, 15], snack: [16, 18], dinner: [19, 22] };
const CTX = { am: false, meal: null };
function ctxSeen(kind, v) {
  let s = {};
  try { s = JSON.parse(localStorage.getItem('health.ctx') || '{}') || {}; } catch (e) { /* first time */ }
  if (v === undefined) return s[kind];
  s[kind] = v;
  try { localStorage.setItem('health.ctx', JSON.stringify(s)); } catch (e) { /* asked again next time, nothing worse */ }
}
function ctxOpen() {
  // Screen tests drive the clock and the screens themselves.
  if (navigator.webdriver && !self.CTX_TEST) return;
  const h = location.hash.slice(1);
  if ((h && h !== 'today') || overlay || pop || pending) return;
  const k = todayKey(), hr = new Date().getHours();
  if (S.settings.amOpen !== 'off' && strapInUse() && !S.hrv[k] && hr >= 4 && hr < 11 && ctxSeen('am') !== k) {
    ctxSeen('am', k); CTX.am = true; SUB.recovery = 'rec';
    history.replaceState(null, '', '#recovery-rec');
    return 'am';
  }
  const m = nextMeal(), [a, b] = MEAL_HOURS[m];
  if (S.settings.mealOpen !== 'off' && hr >= a && hr < b && !totals(k, m).n && ctxSeen('meal') !== k + m) {
    ctxSeen('meal', k + m); CTX.meal = m;
    if (h) history.replaceState(null, '', '#today');
    return 'meal';
  }
  return '';
}
// The line over Heart when the app opened there by itself: Skip goes to Today; Don't stops it for good.
function ctxLine() {
  if (!CTX.am || tab !== 'recovery' || S.hrv[todayKey()]) return '';
  return `<div class="ctxline" role="status"><span class="grow">Opened for your morning check</span>` +
    `<button class="mini" data-act="ctxskip">Skip</button><button class="mini" data-act="ctxoff">Not in the mornings</button></div>`;
}
// After a render: the meal the app opened for is brought into view and focused, once.
function ctxAfter() {
  if (!CTX.meal || tab !== 'today' || overlay) return;
  const el = document.querySelector(`#fuel .mtile[data-m="${CTX.meal}"]`);
  CTX.meal = null;
  if (!el) return;
  el.classList.add('focusnow');
  el.scrollIntoView({ block: 'center', behavior: 'auto' });
  try { el.focus({ preventScroll: true }); } catch (e) { /* older WebView */ }
  setTimeout(() => el.classList.remove('focusnow'), 2400);
}
// Back from the phone's home screen after a while: the same rules, as if opened fresh.
let ctxHidden = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { ctxHidden = Date.now(); return; }
  if (ctxHidden && Date.now() - ctxHidden > 30 * 6e4 && (location.hash === '#today' || !location.hash) && !overlay && !pop) {
    const r = ctxOpen();
    if (r === 'am') route(); else if (r === 'meal') { renderView(); ctxAfter(); }
  }
});

// ---------- what a pull brought in ----------
// A compact strip under the top: a new night, workouts, a weigh-in, a lifting session, each a tap from where it is shown.
function chgSnap() {
  return { sleep: new Set(Object.keys(S.sleep)), weights: new Set(Object.keys(S.weights)), lifts: new Set(Object.keys(S.lifts)),
    ex: Object.values(S.ex).reduce((a, x) => a + x.length, 0) + Object.values(S.cardio).reduce((a, x) => a + x.length, 0) };
}
function chgItems(was) {
  if (!was) return [];
  const now = chgSnap(), out = [], fresh = (a, b) => [...b].filter(x => !a.has(x)).sort();
  const nights = fresh(was.sleep, now.sleep), wts = fresh(was.weights, now.weights), lifts = fresh(was.lifts, now.lifts), ex = now.ex - was.ex;
  if (nights.length) { const n = nights[nights.length - 1], v = S.sleep[n]; out.push(['sleep', 'var(--sleep)', nights.length > 1 ? plural(nights.length, 'night') : `Night ${Math.floor(v)}:${String(Math.round((v % 1) * 60)).padStart(2, '0')}`, 'recovery-sleep']); }
  if (ex > 0) out.push(['move', 'var(--move)', plural(ex, 'workout'), 'recovery-cardio']);
  if (wts.length) out.push(['body', 'var(--body)', `Weight ${r1(S.weights[wts[wts.length - 1]])} kg`, 'review-body']);
  if (lifts.length) out.push(['train', 'var(--move)', plural(lifts.length, 'lifting session'), 'today']);
  return out;
}
// Shown when a pull brought something; false when it brought nothing (the caller then says so in a toast).
function chgShow(was) {
  const items = chgItems(was);
  if (!items.length) return false;
  let el = $('#chg');
  if (!el) { el = document.createElement('div'); el.id = 'chg'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.innerHTML = `<span class="chg-h">New</span>${items.map(([icn, c, t, to]) => `<a class="chgi" href="#${to}" data-act="chggo" style="--c:${c}">${ic(icn)}<span>${esc(t)}</span></a>`).join('')}` +
    `<button class="chgx" data-act="chgx" aria-label="Dismiss">×</button>`;
  el.dataset.fling = 'chg';
  void el.offsetWidth; el.classList.add('on');
  clearTimeout(chgShow.t); chgShow.t = setTimeout(chgHide, 12000);
  buzz('ok');
  return true;
}
function chgHide() { const el = $('#chg'); if (!el) return; el.classList.remove('on'); el.style.transform = el.style.opacity = ''; }
FLING.chg = chgHide;
FLING.chg.stay = true;

// ---------- gestures ----------
// Swipe up on a ring: log for it. The ring follows the finger up, ticks at the line, and springs home as the log opens.
const UPLOG = {
  rec: () => (strapState().owned && !S.hrv[todayKey()] ? todayAct('amstart') : navTo('recovery-rec')),
  fuel: () => (pop ? closePop() : 0, QUICK && $('#fab') && quickPicks(nextMeal()).length ? quickOpen() : todayAct('addto', { dataset: { m: nextMeal() } })),
  sleep: () => openPop({ kind: 'dayx', k: todayKey() }),
  steps: () => todayAct('cardioadd', {}) || trainAct('cardioadd', { dataset: {} }),
  weight: () => todayAct('weigh', { dataset: { s: 'weights' } }),
};
(() => {
  let g = null;
  document.addEventListener('touchstart', e => {
    g = null;
    const el = e.target.closest('[data-up]');
    if (!el || e.touches.length !== 1 || pop || overlay) return;
    const t = e.touches[0];
    g = { el, ring: el.querySelector('.ring') || el, x0: t.clientX, y0: t.clientY, tr: tracker(), dy: 0 };
    g.tr.add(t.clientX, t.clientY);
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (!g) return;
    const t = e.touches[0], dx = t.clientX - g.x0, dy = t.clientY - g.y0;
    g.tr.add(t.clientX, t.clientY);
    if (!g.axis) {
      if (Math.hypot(dx, dy) < 8) return;
      g.axis = dy < 0 && Math.abs(dy) > Math.abs(dx) * 1.3 ? 'up' : null;
      if (!g.axis) { g = null; return; }
      g.ring.style.transition = 'none';
    }
    g.dy = Math.min(0, dy);
    g.ring.style.transform = `translate3d(0, ${(-rubber(-g.dy, 90)).toFixed(1)}px, 0) scale(${(1 + Math.min(0.08, -g.dy / 900)).toFixed(3)})`;
    const armed = g.dy < -44;
    if (armed !== !!g.armed) { g.armed = armed; g.el.classList.toggle('uparmed', armed); buzz('tick'); }
  }, { passive: true });
  const end = () => {
    if (!g) return;
    const s = g; g = null;
    if (!s.axis) return;
    const v = s.tr.v()[1], go = s.armed || (v < -700 && s.dy < -20), from = -rubber(-s.dy, 90);
    s.el.classList.remove('uparmed');
    springRun({ from, to: 0, v: v * 0.3, k: 520, c: 26, onUpdate: x => { s.ring.style.transform = Math.abs(x) > 0.2 ? `translate3d(0, ${x.toFixed(1)}px, 0)` : ''; },
      onDone: () => { s.ring.style.transform = s.ring.style.transition = ''; } });
    if (go) { buzz('swipe'); hintDone('up'); UPLOG[s.el.dataset.up]?.(); }
  };
  document.addEventListener('touchend', end); document.addEventListener('touchcancel', () => { if (g) g.armed = false; end(); });
  // A swipe that starts on a ring is the ring's, not the page's: no click follows it.
  document.addEventListener('click', e => { if (e.target.closest?.('[data-up]') && document.querySelector('.uparmed')) e.preventDefault(); }, true);
  // Arrow up on a focused ring does the same.
  document.addEventListener('keydown', e => {
    const el = e.target.closest?.('[data-up]');
    if (!el || e.key !== 'ArrowUp' || e.altKey || e.ctrlKey) return;
    e.preventDefault(); buzz('tick'); UPLOG[el.dataset.up]?.();
  });
})();

// Double-tap a meal on Today: the same as the last time you had it, logged again. A single tap still opens the meal,
// a moment later; Enter opens it at once, and Shift+Enter logs it again.
function mealAgain(m) {
  const k = todayKey();
  let from = null;
  for (let i = 1; i <= 21 && !from; i++) { const d = shift(k, -i); if ((S.food[d] || []).some(x => x.m === m)) from = d; }
  if (!from) { buzz('warn'); toast(`No ${mealName(m).toLowerCase()} logged in the last three weeks`); return; }
  const was = day; day = k;
  const sn = snapDay(k), items = S.food[from].filter(x => x.m === m).map(x => ({ ...x })), kcal = items.reduce((a, x) => a + x.k * x.q, 0);
  (S.food[k] ||= []).push(...items);
  save(); day = was; buzz('ok'); render();
  hintDone('again');
  addedToast(`${mealName(m)} as on ${from === shift(k, -1) ? 'yesterday' : dateLabel(from, { weekday: 'long' })} · ${fmt(kcal)} kcal`, sn, kcal);
}
(() => {
  let t = null, last = null;
  document.addEventListener('click', e => {
    const el = e.target.closest?.('#fuel .mtile[data-m]');
    if (!el || !e.isTrusted) return;
    const m = el.dataset.m;
    // A keyboard press: no waiting for a second one.
    if (!e.detail) { if (e.shiftKey) { e.preventDefault(); e.stopPropagation(); mealAgain(m); } return; }
    e.preventDefault(); e.stopPropagation();
    if (t && last === m) { clearTimeout(t); t = null; last = null; mealAgain(m); return; }
    clearTimeout(t); last = m;
    t = setTimeout(() => { t = null; last = null; if (el.isConnected) todayAct('addto', el); }, 260);
  }, true);
})();

// Shake the phone: undo the last change, after one tap to confirm (a phone in a pocket shakes too). Inside the app
// only, and it can be turned off in You › Feel. Ctrl+Z, and the done card's Undo, do the same without shaking.
(() => {
  if (!NATIVE || typeof DeviceMotionEvent === 'undefined') return;
  let peaks = [], quietUntil = 0;
  addEventListener('devicemotion', e => {
    if (S.settings.shake === 'off' || document.hidden) return;
    const a = e.acceleration?.x != null ? e.acceleration : null, g = e.accelerationIncludingGravity;
    const mag = a ? Math.hypot(a.x, a.y, a.z) : g ? Math.abs(Math.hypot(g.x, g.y, g.z) - 9.81) : 0, now = Date.now();
    if (now < quietUntil || mag < 13) return;
    if (peaks.length && now - peaks[peaks.length - 1] < 90) return;
    peaks = peaks.filter(p => now - p < 900); peaks.push(now);
    if (peaks.length < 3) return;
    peaks = []; quietUntil = now + 2000;
    const U = FLOW.undo;
    if (!U || now - U.t > 120000) { buzz('warn'); toast('Nothing to undo'); return; }
    buzz('tick'); hintDone('shake');
    flowPlainToast(`Undo: ${U.msg}?`, 6000, { label: 'Undo', fn: () => undoLast() });
  });
})();

// Hold any number: what it means (its why sheet). Found from the number itself (data-why), or from the Why link of the
// card it sits in. A number with nothing to explain it does not respond. The Why links do the same with a tap.
let whyPressed = false;
(() => {
  let t = null, el = null, x0 = 0, y0 = 0;
  const stop = () => { clearTimeout(t); t = null; el?.classList.remove('whypress'); el = null; };
  document.addEventListener('pointerdown', e => {
    const n = e.target.closest?.('.num, [data-why]');
    if (!n || e.button > 0 || e.target.closest('[data-press], [data-hold], [data-scrub], [data-repeat], [data-swipe], input, select, textarea, .sheet .amount')) return;
    const key = whyKey(n);
    if (!key) return;
    stop(); el = n; x0 = e.clientX; y0 = e.clientY; whyPressed = false;
    t = setTimeout(() => {
      const k = key; stop(); whyPressed = true; buzz('ok'); hintDone('why');
      navTo('why-' + k);
    }, 500);
    n.classList.add('whypress');
  }, { passive: true });
  document.addEventListener('pointermove', e => { if (el && Math.hypot(e.clientX - x0, e.clientY - y0) > 9) stop(); }, { passive: true });
  ['pointerup', 'pointercancel', 'scroll'].forEach(x => document.addEventListener(x, stop, { capture: true, passive: true }));
  document.addEventListener('pointerup', () => { if (whyPressed) setTimeout(() => { whyPressed = false; }, 350); }, true);
  document.addEventListener('click', e => { if (whyPressed) { whyPressed = false; e.stopPropagation(); e.preventDefault(); } }, true);
  document.addEventListener('contextmenu', e => { if (e.target.closest?.('.num, [data-why]') && whyKey(e.target.closest('.num, [data-why]'))) e.preventDefault(); });
})();
function whyKey(n) {
  const own = n.closest('[data-why]')?.dataset.why;
  if (own && EVID[own]) return own;
  const box = n.closest('.card, .block, .sheet, .nwt, .navrow');
  const a = box?.querySelector('a.why[href^="#why-"], a.info[href^="#why-"]');
  const k = a?.getAttribute('href').slice(5);
  return k && EVID[k] ? k : null;
}

// Tabs: a swipe that is let go past its line carries on with the finger's speed, and the next tab springs in from the
// side it came from (feel.js tracks the finger; this is the follow-through).
function tabFling(el, dx, v, to) {
  const w = innerWidth, dir = dx < 0 ? -1 : 1;
  el.style.transform = el.style.opacity = '';
  if (!motionOK()) { location.hash = to; return; }
  // The new tab arrives from where the finger was taking the old one, still moving at the finger's speed.
  addEventListener('hashchange', () => setTimeout(() => {
    const V = $('#view');
    V.classList.remove('fresh');
    const from = clamp(dx * 0.45, -w * 0.3, w * 0.3) - dir * w * 0.18;
    springRun({ from: -from * 0.6, to: 0, v: clamp(v * 1000 * dir * 0.25, -900, 900), k: 520, c: 40, eps: 0.5,
      onUpdate: p => { V.style.transform = Math.abs(p) > 0.3 ? `translate3d(${p.toFixed(1)}px, 0, 0)` : ''; V.style.opacity = (1 - Math.min(0.5, Math.abs(p) / w * 2)).toFixed(3); },
      onDone: () => { V.style.transform = V.style.opacity = ''; } });
  }), { once: true });
  location.hash = to;
}

// ---------- the one-time hint ----------
// The first time Today is shown after this arrives: one line naming the new gestures, put away by trying one, by OK,
// or by a fling. All of them are listed in You › Feel.
function hintCard() {
  if (hintSeen()) return '';
  return `<div class="callout hint" data-fling="hintok"><button class="x" data-act="hintok" aria-label="Dismiss">×</button><b>New ways to log</b>` +
    `<span class="sub">Swipe up on a ring to log for it. Double-tap a meal to repeat it. Hold a number for its why.</span>` +
    `<div class="rowb"><button class="solid" data-act="hintok">Got it</button><a class="ghost link" href="#set-feel">All gestures</a></div></div>`;
}
// Kept on this phone, not in your data: it is about this copy of the app, not about you.
function hintSeen() { try { return !!localStorage.getItem('health.gesthint'); } catch (e) { return true; } }
function hintDone() { try { localStorage.setItem('health.gesthint', todayKey()); } catch (e) { /* shown again, nothing worse */ } }
FLING.hintok = () => { hintDone(); renderView(); };

// ---------- You › Feel: every gesture, and what does the same without it ----------
const GESTURES = [
  ['Swipe up on a ring', 'Log for it: food, the morning check, cardio, the night', 'Arrow up on the ring, or the Log button'],
  ['Double-tap a meal on Today', 'The same as last time, again', 'Shift+Enter on the meal, or Yesterday’s on the Next card'],
  ['Hold a number', 'What it means', 'The Why link on its card'],
  ['Swipe across a tab', 'The next or previous tab', 'The tab bar'],
  ['Swipe a row', 'Left removes it, right adds it again', 'Tap the row: Remove is inside'],
  ['Pull down at the top', 'Sync, then a strip of what is new', 'The sync button at the top'],
  ['Hold the + button', 'Your three usual foods for this meal', 'Tap + for everything'],
  ...(NATIVE ? [['Shake the phone', 'Undo the last change, after one tap', 'Ctrl+Z, or Undo on the toast']] : []),
];
function feelGestures() {
  const s = S.settings;
  return sec('Gestures', `<ul class="list gest">${GESTURES.map(([g, d, alt]) => `<li><span class="grow"><span class="nm">${g}</span><span class="sub">${d}. Or: ${alt}.</span></span></li>`).join('')}</ul>` +
    (NATIVE ? `<h3>Shake to undo</h3>${seg('shake', [['on', 'On'], ['off', 'Off']], s.shake)}` : '') +
    // Once a day each, and only when the app opens on Today (ctxOpen).
    `<h3>Opens by itself on</h3>${seg('amOpen', [['on', 'Morning check'], ['off', 'Off']], s.amOpen)}${seg('mealOpen', [['on', 'Meal due'], ['off', 'Off']], s.mealOpen)}`);
}

// ---------- actions ----------
function flowAct(a, el) {
  if (a === 'undolast') { undoLast(); return true; }
  if (a === 'uplog') { buzz('tick'); UPLOG[el.dataset.v]?.(); return true; }
  if (a === 'hintok') { hintDone(); buzz('tick'); renderView(); return true; }
  if (a === 'remam') {
    S.settings.remAm = el.dataset.v; save(); remindPlan(); buzz('tick'); render();
    doneToast(`Reminder at ${el.dataset.v} for the morning check`, () => { S.settings.remAm = 'off'; remindPlan(); });
    return true;
  }
  if (a === 'chgx') { chgHide(); return true; }
  if (a === 'chggo') { chgHide(); return false; }
  if (a === 'ctxskip') { CTX.am = false; buzz('tick'); location.hash = 'today'; return true; }
  if (a === 'ctxoff') {
    CTX.am = false; S.settings.amOpen = 'off'; save(); location.hash = 'today';
    doneToast('The app will open on Today', () => { S.settings.amOpen = 'on'; });
    return true;
  }
  if (a === 'shake' || a === 'amOpen' || a === 'mealOpen') { S.settings[a] = el.dataset.v; save(); buzz('tick'); render(); return true; }
  return false;
}
// Loaded: this file ran to the end.
(self.LOADED ||= []).push('flow.js');
