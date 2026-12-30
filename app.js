'use strict';
// State, routing and events. Screens are in view-*.js; the maths in model.js, energy.js, insights.js and train.js;
// storage in store.js; haptics, motion, gestures and sheets in feel.js.

// Every script ends by adding itself to LOADED. If any is missing, the files on this phone are from two
// different versions (an update that arrived halfway, or a file that failed to load). Starting anyway would
// show broken screens, so the app stops here, says why, and offers a clean reload. Stored data is not touched.
(function boot() {
  const want = [...document.scripts].map(s => (s.getAttribute('src') || '').split('?')[0]).filter(Boolean);
  const missing = want.filter(f => f !== 'app.js' && !(self.LOADED || []).includes(f));
  if (!missing.length) return;
  document.body.className = '';
  document.getElementById('view').innerHTML = '<div style="max-width:30rem;margin:18vh auto 0;padding:0 20px;font:16px/1.5 system-ui,sans-serif;text-align:center">' +
    '<h1 style="font:700 26px system-ui,sans-serif;margin:0 0 10px">Health didn’t load completely</h1>' +
    '<p style="opacity:.7">An update arrived halfway, so some files on this phone are from the old version. Your data is safe; nothing has been changed.</p>' +
    '<button id="reboot" style="font:600 16px system-ui,sans-serif;border:0;border-radius:999px;padding:14px 26px;background:#ffad3b;color:#1d1302;margin-top:10px">Reload</button>' +
    '<p style="opacity:.6;font-size:13px;margin-top:18px">Not loaded: ' + missing.join(', ') + '</p></div>';
  document.getElementById('reboot').onclick = () => {
    const go = () => location.replace(location.pathname + '?r=' + Date.now() + location.hash);
    (self.caches ? caches.keys().then(ks => Promise.all(ks.map(k => caches.delete(k)))) : Promise.resolve()).then(go, go);
  };
  throw new Error('Health stopped: not loaded ' + missing.join(', '));
})();

let S = load();
let tab = 'today', overlay = null, pending = null, day = todayKey(), lastToday = day;
let cat = 'usual', query = '', installEvt = null, softQueued = false;

// The four tabs, in the order a swipe moves through them. Me is reached from the face at the top of every tab.
const VIEWS = { today: vToday, food: vFood, recovery: vRecovery, review: vReview, me: vMe };
const TABS = ['today', 'food', 'recovery', 'review'];
const ALIAS = { heart: 'recovery', trend: 'review', insights: 'review', train: 'today', training: 'today', diary: 'food' };
const POPS = { fedit: p => vFoodEdit(p.i), portion: p => vPortion(p), cedit: p => vCustomEdit(p), plate: p => vPlateSave(p), exinfo: p => vExInfo(p.id), cardioadd: () => vCardioAdd(), cardioinfo: p => vCardioInfo(p), sess: p => vSession(p), next: () => vNext(), train: () => vTrain(),
  hrvinfo: p => vHrvInfo(p), labinfo: p => vLabInfo(p), person: p => vPersonEdit(p), recmark: p => vRecMark(p), recedit: p => vRecEdit(p), dayx: p => vDayDetail(p), log: p => vLog(p), weigh: p => vWeigh(p), ritual: p => vRitual(p) };
const PAGES = ['add', 'why', 'set', 'lab', 'beats', 'scan', 'strap', 'rec', 'person', 'watch', 'day'];
const FULL = ['set', 'lab', 'beats', 'scan', 'strap', 'rec', 'person', 'watch', 'day'];
const scrollMem = {};
const BUILD = (document.querySelector('script[src^="app.js"]')?.getAttribute('src').split('v=')[1]) || 'dev';

// ---------- drawing the screen ----------
// A re-render on the same screen is applied as a patch (morph): only what changed is touched, so a ring eases to its
// new length, a number counts to its new value, the keyboard and the scroll stay where they are, and nothing
// flickers. A new screen is drawn fresh.
function sameNode(a, b) {
  if (a.nodeType !== b.nodeType) return false;
  if (a.nodeType !== 1) return true;
  if (a.tagName !== b.tagName) return false;
  for (const k of ['id', 'data-k', 'data-i', 'data-id', 'data-key']) { const x = a.getAttribute(k), y = b.getAttribute(k); if (x != null && y != null && x !== y) return false; }
  return true;
}
const keyed = n => n.nodeType === 1 && (n.id || n.hasAttribute('data-i') || n.hasAttribute('data-k') || n.hasAttribute('data-id'));
function morphAttrs(a, b) {
  const focused = a === document.activeElement;
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name) && !(name === 'open' && a.tagName === 'DETAILS')) a.removeAttribute(name);
  for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
  if (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA') {
    if (!focused && a.type !== 'file') { const v = b.getAttribute('value') ?? ''; if (a.type === 'checkbox' || a.type === 'radio') a.checked = b.hasAttribute('checked'); else if (a.value !== v) a.value = v; }
  } else if (a.tagName === 'SELECT' && !focused) a.value = [...b.options].find(o => o.hasAttribute('selected'))?.value ?? a.value;
}
function morphKids(a, b) {
  let ac = a.firstChild, bc = b.firstChild;
  while (bc) {
    const next = bc.nextSibling;
    if (!ac) { a.appendChild(bc); bc = next; continue; }
    if (sameNode(ac, bc)) { morphNode(ac, bc); ac = ac.nextSibling; bc = next; continue; }
    // Look ahead a little for this node (a row removed above it), otherwise put the new one in.
    let m = ac.nextSibling, hops = 0;
    while (m && hops < 4 && !(keyed(bc) && sameNode(m, bc))) { m = m.nextSibling; hops++; }
    if (m && hops < 4 && keyed(bc)) { while (ac !== m) { const n = ac.nextSibling; a.removeChild(ac); ac = n; } morphNode(ac, bc); ac = ac.nextSibling; }
    else a.insertBefore(bc, ac);
    bc = next;
  }
  while (ac) { const n = ac.nextSibling; a.removeChild(ac); ac = n; }
}
function morphNode(a, b) {
  if (a.nodeType === 3 || a.nodeType === 8) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
  morphAttrs(a, b);
  // A canvas keeps what is drawn on it; the screen that owns it redraws it.
  if (a.tagName === 'CANVAS' || a.hasAttribute('data-keep')) return;
  morphKids(a, b);
}
function paint(el, html, fresh) {
  if (fresh || !el.firstChild) { el.innerHTML = html; return; }
  const t = document.createElement('template');
  t.innerHTML = html;
  // Whatever changes place in the view (a row removed, a card inserted) glides there on a spring instead of jumping.
  const fl = el.id === 'view' ? flipRead(el) : null;
  morphKids(el, t.content);
  flipPlay(fl);
}
let screenKey = '';

// Moving between screens or opening a sheet changes nothing in the data, so what was worked out from it is kept:
// the learned burn, the links and the patterns are not worked out again just to show another tab. Anything that
// changes the data goes through save(), which clears it; so does a new day.
let viewOnly = false, memoDay = todayKey();
function renderView() { viewOnly = true; render(); }
// Opening a sheet changes nothing on the page under it: only the sheet is drawn, not the whole screen again (which
// on a slow phone is most of the time a sheet took to appear). Anything that changes data still goes through render().
let sheetOnly = false;
function renderSheet() { sheetOnly = true; renderView(); }
// The page a full-screen overlay opens, by its type; anything else is a tab.
const PAGE_VIEWS = { lab: vLab, beats: vBeatsGone, strap: vStrap, rec: vRec, person: vPerson, watch: vWatch, scan: vScan, day: vDay };
function pageView(base, adding, setting) {
  if (adding) return vAdd(base.key);
  const page = PAGE_VIEWS[base?.type];
  return page ? page(base.key) : setting ? vSet(base.key) : VIEWS[tab]();
}
// The sheet over the page: an import waiting for a yes, then a pop-up, then an evidence sheet.
const IMPORT_VIEWS = { halftone: vHalftone, opengym: vOpenGym, strap: vStrapImport };
function sheetView() {
  if (pending) return (IMPORT_VIEWS[pending.type] || vImport)(pending);
  if (pop && POPS[pop.kind]) return part(POPS[pop.kind], pop);
  return overlay?.type === 'why' ? vWhy(overlay.key) : overSide() ? sidePage(overlay.key) : '';
}
function banners() {
  const note = loadNote ? `<p class="flag banner">${loadNote} ${SAFE.undo ? '<button class="link" data-act="repairundo">Undo</button> ' : ''}<button class="link" data-act="dismissnote" data-dismiss>OK</button></p>` : '';
  const failed = !saveFailed ? '' : VH
    ? `Your changes could not be written to the app’s files (${esc(VAULT.err || 'unknown error')}). Free some space on the phone; the app keeps trying.`
    : 'Storage is full or blocked: changes are not being kept. Export a backup from You › Backup and data.';
  return note + (failed ? `<p class="flag banner">${failed}</p>` : '');
}
// A failure in one screen must never blank the app or touch stored data.
// The frame (Shell.kt) is told where the page is after every drawing, even one that failed part way: a drawing that
// threw before telling it left the frame's own screen on top of a sheet that had opened underneath, so + looked stuck.
function render() { try { renderPage(); } finally { shellPush(); } }
function renderPage() {
  if (!viewOnly || memoDay !== todayKey()) memo.clear();
  viewOnly = false; memoDay = todayKey(); softQueued = false;
  // The week's calorie target, then the step of the protein target you are on (model.js).
  settleTargets();
  settleProtein();
  // An evidence sheet (or, in landscape, a recording) opened from a page keeps that page underneath it.
  const base = underOf(overlay);
  const adding = base?.type === 'add' && MEALS.some(m => m[0] === base.key), setting = FULL.includes(base?.type);
  const key = base ? `${base.type}-${base.key}` : tab + (tab === 'food' ? day : '');
  const only = sheetOnly && key === screenKey && !!$('#view').firstChild;
  sheetOnly = false;
  const docked = document.body.classList.contains('docked');
  try {
    if (!only) paint($('#view'), banners() + pageView(base, adding, setting), key !== screenKey);
    const sv = sheetView();
    // A sheet that was closed is kept while it leaves (motion.js); one opened over it starts from where it is.
    if (!sv && leaveSheet()) { /* leaving */ } else { if (sv) sheetTakeBefore(); paint($('#sheet'), sv, !$('#sheet .sheet')); }
    screenKey = key;
  } catch (err) {
    console.error(err);
    logError(err);
    screenKey = '';
    $('#sheet').innerHTML = '';
    $('#view').innerHTML = `${masthead('This screen failed', 'Your data is untouched')}${para(esc(err.message))}
      <div class="rowb"><button class="solid" data-act="export">Export backup</button><a class="ghost link" href="#today">Go to Today</a></div>`;
  }
  document.body.classList.toggle('adding', adding);
  document.body.classList.toggle('setting', setting);
  const sheetUp = !!$('#sheet').innerHTML.trim();
  document.body.classList.toggle('sheet-open', sheetUp);
  // Black behind the page while a sheet is up, so the page recedes onto it (a class, not :has(), so it costs nothing).
  document.documentElement.classList.toggle('sheet-up', sheetUp && !adding && !setting);
  document.body.classList.toggle('noFab', tab === 'me' && !overlay);
  // A tab (not a page over it): on a wide screen its cards flow into columns (styles.css, tablets).
  document.body.classList.toggle('dash', !adding && !setting && !(base && base.type !== 'why'));
  // A tab part with a single card (Insights › Long run) is drawn as one column, not half an empty screen.
  const dash = document.body.classList.contains('dash') && matchMedia('(min-width: 700px)').matches;
  if (!only) colsOne($('#view'), dash);
  $$('#tabs a').forEach(a => a.classList.toggle('on', !overlay && a.hash === '#' + tab));
  $('#tabs').style.setProperty('--i', Math.max(0, TABS.indexOf(tab)));
  $('#tabs').style.setProperty('--on', TABS.includes(tab) ? 1 : 0);
  $('#tabs').style.setProperty('--tc', TABC[tab] || 'var(--accent)');
  document.documentElement.classList.toggle('still', !motionOK());
  // Each finishing touch on its own: one that throws is logged and the rest still run (a sheet left without its
  // entrance, or the frame left untold, is a sheet that never appears).
  const fit = () => { if (only && docked === document.body.classList.contains('docked')) fitNums($('#sheet')); else fitAfter(); };
  for (const f of [wideAfter, fit, sheetEntered, sheetTakeAfter, sheetLift, settle, ctxAfter, depthAfter, zonesAfter, liveKick, labKick, bxKick, stuKick, toysAfter, tlAfter, warm]) {
    try { f(); } catch (e) { logError(e, 'render:after'); }
  }
}
// The other tabs, worked out ahead in the phone's idle moments after a screen is drawn: their figures land in the
// cache, so moving to them later is a redraw, not a recalculation. One part per idle moment, and only while the
// phone is idle; any change to the data starts it again.
const WARM = { gen: -1, todo: [], input: 0, down: false };
// A part can take a tenth of a second on a slow phone, and nothing can cut in while it runs: so none starts while a
// finger is on the screen (a drag that follows it would stutter) or in the moment after it lifts, while what it let
// go of springs home. A scroll is left alone: the browser moves the page without waiting for the app.
for (const t of ['pointerdown', 'pointerup', 'pointercancel', 'keydown']) {
  addEventListener(t, () => { WARM.input = performance.now(); if (t.startsWith('pointer')) WARM.down = t === 'pointerdown'; }, { capture: true, passive: true });
}
function warm() {
  if (typeof requestIdleCallback !== 'function' || WARM.gen === memo.gen) return;
  WARM.gen = memo.gen;
  const parts = { recovery: ['rec', 'sleep', 'cardio'], review: ['brief', 'energy', 'week', 'body', 'long', 'links'] };
  WARM.todo = TABS.flatMap(t => parts[t] ? parts[t].map(p => [t, p]) : [[t]]).filter(([t, p]) => !(t === tab && (!p || SUB[t] === p)));
  const step = dl => {
    if (WARM.gen !== memo.gen || !WARM.todo.length) return;
    // A page or a recording is up: stop, and start again with the next drawing.
    if (overlay || pop || HR.mode) { WARM.gen = -1; return; }
    if (dl.timeRemaining() < 20) return requestIdleCallback(step);
    // (A finger held past 4 s, or one whose lifting was never seen, no longer holds it back.)
    // Nor while something on screen is still moving (a spring, a number counting, a toast sliding in), for up to 3 s.
    const quiet = performance.now() - WARM.input;
    if (quiet < 350 || (WARM.down && quiet < 4000) || (moving() && quiet < 3000)) return setTimeout(() => requestIdleCallback(step), 200);
    const [t, p] = WARM.todo.shift(), was = SUB[t];
    try { if (p) SUB[t] = p; VIEWS[t](); } catch (e) { /* shown, and logged, when the screen is opened */ }
    if (p) SUB[t] = was;
    if (WARM.todo.length) requestIdleCallback(step);
  };
  requestIdleCallback(step);
}
// Renders caused by the watch or the strap wait until you have finished typing in a field.
function renderSoft() {
  if (document.activeElement?.matches?.('input:not([type=checkbox]), select, textarea')) { softQueued = true; return; }
  render();
}
document.addEventListener('focusout', () => setTimeout(() => { if (softQueued && !document.activeElement?.matches?.('input, select, textarea')) render(); }, 250));

// Screen changes animate, and the browser may finish an older one after a newer one has started (Done, then a tab,
// in quick succession). Each change is numbered, and only the latest is ever applied: the screen always matches
// the address.
let routeSeq = 0;
function route() {
  const seq = ++routeSeq;
  let [a, b] = (location.hash.slice(1) || 'today').split('-');
  a = ALIAS[a] || a;
  // The older beat-by-beat addresses open the recording's own page.
  if (a === 'beats') { const r = bxRec(b || ''); if (r) { location.replace(`#rec-${r.id}`); return; } }
  const was = overlay, wasTab = tab;
  let next = null, nextTab = tab;
  if (PAGES.includes(a)) next = { type: a, key: b };
  else if (VIEWS[a]) {
    nextTab = a;
    // #recovery-sleep, #review-links…: a tab can be opened at one of its parts. A strap recording that is running
    // brings up the part it lives in.
    if (b && a in SUB) SUB[a] = b;
    else if (a === 'recovery' && nextTab !== wasTab && HR.mode) SUB.recovery = HR.mode === 'morning' ? 'rec' : HR.mode === 'workout' || HR.mode === 'hrr' ? 'cardio' : SUB.recovery;
  }
  if (next?.type === 'why' && was) next.under = underOf(was);
  // On a tablet: a recording opens beside the list in landscape, and adding food is Food's own pane (wide.js).
  if (next?.type === 'rec' && SIDEQ.matches) next.under = was ? underOf(was) : null;
  if (next?.type === 'add' && WIDE.matches && MEALS.some(m => m[0] === next.key)) {
    history.replaceState(history.state, '', '#food');
    if (!paneMeal() || PANE.m !== next.key) { query = ''; cat = addNext && addNext !== 'find' ? addNext : 'usual'; ADDORDER.meal = null; }
    PANE.m = next.key; next = null; nextTab = 'food';
  }
  // The pane's whole foods load in an idle moment once the tab is drawn; the large pack list waits for the search (wide.js).
  if (!next && nextTab === 'food' && WIDE.matches) (self.requestIdleCallback || setTimeout)(() => wholeLoad().catch(e => logError(e, 'app:food lists')), { timeout: 1500 });
  if (next?.type === 'add') { offLoad().catch(e => logError(e, 'app:food lists')); wholeLoad().catch(e => logError(e, 'app:food lists')); }
  if (next?.type === 'add' && was?.type !== 'add') { query = ''; cat = addNext && addNext !== 'find' ? addNext : 'usual'; ADDORDER.meal = null; }
  const page = o => o && (o.type === 'add' || FULL.includes(o.type));
  // A page turned by the header band, the tab bar or the arrow keys has already moved there under the finger: it is
  // drawn in place, with no transition of its own (zones.js). Anything else that moves the screen ends a page turn.
  const landing = pagerLanding();
  if (!landing && (PG.kind || PG.anim)) pagerDone();
  let dir = null, top = false;
  if (overSide(next) || overSide(was)) dir = null;
  else if (page(next) && was?.type === 'add' && next.type === 'add') { dir = null; }
  else if (page(next) && !(page(was) && was.key === next.key)) { dir = 'push'; top = true; if (!page(was)) scrollMem[wasTab] = scrollY; }
  else if (!page(next) && page(was)) dir = 'pop';
  else if (!next && !was && nextTab !== wasTab) {
    if (nextTab === 'me') { dir = 'push'; scrollMem[wasTab] = scrollY; top = true; }
    else if (wasTab === 'me') dir = 'pop';
    else { dir = TABS.indexOf(nextTab) > TABS.indexOf(wasTab) ? 'fwd' : 'back'; top = true; if (!landing) buzz('tick'); }
  }
  // What a page opened from a tab (or from You) lies over, for the header band's Back (zones.js).
  if (dir === 'push') UNDER[next ? `${next.type}-${next.key}` : nextTab] = page(was) ? null : { tab: wasTab };
  const go = () => {
    if (seq !== routeSeq) return;
    overlay = next; tab = nextTab; pop = null;
    renderView();
    if (top) scrollTo(0, 0);
    else if (dir === 'pop') scrollTo(0, scrollMem[tab] || 0);
    if (addNext === 'find' && addMeal()) setTimeout(() => typeIn($('#q')), 60);
    if (addNext === 'find' && addMeal()) SHELL.find++;
    addNext = null;
    if (landing) pagerLanded();
  };
  // From tab to tab on a phone (a tap or the tab bar's slide): drawn at once, sliding in from its side (zones.js),
  // unless a tapped ring is morphing into it.
  const morphs = typeof MORPH !== 'undefined' && MORPH.src && performance.now() - MORPH.src.t < 600;
  if ((dir === 'fwd' || dir === 'back') && !landing && !morphs && !WIDE.matches) { go(); slideIn(dir === 'fwd' ? 1 : -1); }
  else dir && !landing ? transition(dir, go) : go();
}
function goBack() { if (history.length > 1) history.back(); else location.hash = tab; }
function refreshAdd() { if (paneMeal()) return render(); const m = overlay.key; paint($('#rows'), addRows(m)); $('#foot').innerHTML = addFoot(m); settle(); }
// The app may stay open past midnight: the view moves on with the date if you were looking at today.
function rollDay() { const t = todayKey(); if (t !== lastToday) { if (day === lastToday) day = t; lastToday = t; return true; } return false; }
// What the phone itself says about light and dark, once it has said it (NEV.night): the page's own view of it can lag.
const NIGHT = { dark: null };
if (typeof NEV !== 'undefined') NEV.night = r => { if (NIGHT.dark !== !!r?.dark) { NIGHT.dark = !!r?.dark; if (S.settings.theme === 'system') applyTheme(); } };
function applyTheme() {
  const t = S.settings.theme, root = document.documentElement;
  if (t === 'system') delete root.dataset.theme; else root.dataset.theme = t;
  const dark = t === 'dark' || (t === 'system' && (NIGHT.dark ?? matchMedia('(prefers-color-scheme: dark)').matches));
  if (t === 'system' && NIGHT.dark != null) root.dataset.theme = dark ? 'dark' : 'light';
  nat('setTheme', dark, t);
  // Each meta keeps its own scheme's colour under 'system'; a chosen theme puts its colour on both.
  document.querySelectorAll('meta[name="theme-color"]').forEach(m => m.setAttribute('content', t === 'system' ? (/dark/.test(m.media) ? '#0c0c0b' : '#f6f5f2') : dark ? '#0c0c0b' : '#f6f5f2'));
  applyEvening();
}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);

const ACT = {
  close: () => goBack(),
  meback: () => { if (history.length > 1) history.back(); else location.hash = 'today'; },
  popclose: () => closePop(),
  dismissnote: () => { loadNote = ''; render(); },
  q: el => {
    const m = el.dataset.m, f = pickFood(el.dataset.id), d = +el.dataset.d, was = (S.food[day] || []).some(x => x.m === m && x.id === f?.id);
    const inAdd = overlay?.type === 'add' || !!el.closest('#addpane');
    // From the diary, a chip pressed twice in a moment is one press (in the add list, + and − repeat on purpose).
    if (!inAdd && d > 0 && doubleTap(`${day}|${m}|${el.dataset.id}`)) return;
    const sn = snapDay();
    bump(m, f, d);
    if (!inAdd && f && d > 0 && !was) addedToast(`${f.n} · ${whereTo(m)}`, sn, f.k * d, d);
    return inAdd ? refreshAdd() : render();
  },
  // Held in the shell's add list: the same portion sheet as a hold on the page's row.
  portionof: el => { if (el.dataset.id && el.dataset.m) PRESS.food(el); },
  thali: el => { const [name, parts] = THALI[+el.dataset.i], sn = snapDay(), b = totals(day).k; for (const [id, n] of parts) bump(el.dataset.m, food(id), n); buzz('ok'); addedToast(`${name} · ${whereTo(el.dataset.m)}`, sn, totals(day).k - b); refreshAdd(); },
  cat: el => {
    cat = el.dataset.c; if (cat !== 'quick') query = ''; buzz('tick'); render();
    $('#chips button.on')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: motionOK() ? 'smooth' : 'auto' });
  },
  custom: el => {
    const v = customValues();
    if (CUSTOM.basis === '100' && v.g == null) { buzz('warn'); return toast('Enter the serving size in grams, so the panel per 100 g can be turned into a serving'); }
    const f = cleanFood({ id: 'x' + Date.now(), n: $('#c_n').value, u: $('#c_u').value.trim() || (v.g ? `${v.g} g` : ''), k: v.k, p: v.p, c: v.c, ft: v.ft, fb: v.fb, g: v.g, src: 'mine', cat: 'mine', bc: CUSTOM.bc }, false);
    if (!f) { buzz('warn'); return toast('Name and kcal are needed'); }
    if (S.custom.length >= 300) { buzz('warn'); return toast('Limit of 300 own foods reached'); }
    const sn = snapDay(); S.custom.push(f); CUSTOM.bc = null; bump(el.dataset.m, f, 1); buzz('ok'); render();
    addedToast(`${f.n} · ${whereTo(el.dataset.m)}`, sn, f.k);
  },
  cbasis: el => { CUSTOM.basis = el.dataset.v; buzz('tick'); $$('.seg button[data-act="cbasis"]').forEach(b => b.classList.toggle('on', b.dataset.v === CUSTOM.basis)); customCheck(); },
  quick: el => {
    const k = num($('#k_k').value, 1, 5000), p = num($('#k_p').value, 0, 500) ?? 0, c = num($('#k_c')?.value, 0, 1000), ft = num($('#k_ft')?.value, 0, 500);
    if (k == null) { buzz('warn'); return toast('Enter the calories'); }
    const f = { id: 'q' + Date.now(), n: $('#k_n').value.trim().slice(0, 60) || 'Quick add', u: 'entry', k, p, fb: 0, cat: 'quick' };
    if (c != null && ft != null) Object.assign(f, { c, ft });
    query = '';
    const sn = snapDay(); bump(el.dataset.m, f, 1); buzz('ok'); addedToast(`${fmt(k)} kcal · ${whereTo(el.dataset.m)}`, sn, k); render();
  },
  delcustom: el => {
    const f = S.custom.find(x => x.id === el.dataset.id);
    if (!f) return;
    const i = S.custom.indexOf(f), fr = Object.fromEntries(Object.keys(S.freq).map(m => [m, S.freq[m][f.id]]));
    S.custom.splice(i, 1);
    for (const m in S.freq) delete S.freq[m][f.id];
    save();
    if (pop?.kind === 'cedit') closePop(); else refreshAdd();
    undoable(`${f.n} removed from your foods`, () => { S.custom.splice(i, 0, f); for (const m in fr) if (fr[m]) S.freq[m][f.id] = fr[m]; });
  },
  copy: el => {
    const items = S.food[shift(day, -1)].filter(x => x.m === el.dataset.m), added = items.map(x => ({ ...x }));
    (S.food[day] ||= []).push(...added); save(); buzz('ok'); render();
    toast(`${plural(added.length, 'food')} copied from yesterday`, 5000, { label: 'Undo', fn: () => { const L = S.food[day] || []; for (const x of added) { const j = L.indexOf(x); if (j >= 0) L.splice(j, 1); } if (!L.length) delete S.food[day]; save(); render(); } });
  },
  day: el => { const d = +el.dataset.d; transition(d < 0 ? 'back' : 'fwd', () => { day = shift(day, d); if (day > todayKey()) day = todayKey(); buzz('tick'); render(); }); },
  today: () => transition('fwd', () => { day = todayKey(); buzz('tick'); render(); }),
  full: () => {
    const was = S.full[day], on = !isComplete(day), T = targets(), k = totals(day).k;
    S.full[day] = on; save(); buzz('tick'); render();
    // A day marked complete teaches the burn model what you eat: one with too little in it teaches it wrong.
    if (on && k < T.kcal * FS.thin) { buzz('warn'); toast(`Only ${fmt(k)} kcal logged. Marked complete, it would teach your burn that you eat this little.`, 7000, { label: 'Undo', fn: () => { if (was === undefined) delete S.full[day]; else S.full[day] = was; save(); render(); } }); }
  },
  // One tap on an empty main meal: you skipped it, so the day can be complete without it. A second tap takes it back.
  skip: el => {
    const m = el.dataset.m;
    if (!MAIN_MEALS.includes(m)) return;
    const L = S.skip[day] || [], on = !L.includes(m);
    S.skip[day] = on ? [...L, m] : L.filter(x => x !== m);
    if (!S.skip[day].length) delete S.skip[day];
    save(); buzz('tick'); render();
  },
  profile: () => {
    const dob = $('#p_dob').value, age = (Date.now() - Date.parse(dob)) / (365.25 * DAY);
    Object.assign(S.profile, {
      sex: $('#p_sex').value, dob: DATE.test(dob) && age >= 12 && age <= 100 ? dob : S.profile.dob,
      h: num($('#p_h').value, 120, 230) ?? S.profile.h, w0: num($('#p_w0').value, 30, 250) ?? S.profile.w0,
      waist0: num($('#p_waist0').value, 40, 200) ?? S.profile.waist0, days: $('#p_days') ? +$('#p_days').value : trainDays(),
    });
    save(); buzz('ok'); render(); toast('Profile saved');
  },
  muscle: el => { mapSel = mapSel === el.dataset.m ? null : el.dataset.m; buzz('tick'); render(); },
  rmread: el => {
    const s = el.dataset.s, k = el.dataset.k, was = S[s][k], man = S.manual[s]?.[k];
    if (was == null) return;
    // A value the watch or a scale sent would come back with the next sync; remembering the removal keeps it gone.
    const tomb = !man && GONE.includes(s);
    delete S[s][k]; if (S.manual[s]) delete S.manual[s][k];
    if (tomb) S.gone[s][k] = 1;
    save(); render();
    undoable(`${dateLabel(k)} removed`, () => { S[s][k] = was; if (man) S.manual[s][k] = man; if (tomb) delete S.gone[s][k]; });
  },
  refresh: () => refreshAll(),
  install: () => { installEvt?.prompt(); installEvt = null; },
  // In a browser the text handed to the download is read back from its Blob and checked (safe.js); in the app,
  // Files.kt reads the file back.
  export: () => {
    S.meta.exported = todayKey(); save();
    const text = backupText(), name = `health-${todayKey()}.json`;
    if (NATIVE) nat('saveFileChecked', name, 'application/json', text, bkSum(text));
    else { const blob = saveText(name, text); bkCheckText(text, blob, 'a downloaded file').then(() => { render(); toast('Exported and checked'); }); }
    render();
  },
  // The repair made on open, undone: the data goes back to the copy as it was read.
  repairundo: () => { if (SAFE.undo && restoreSnapshot(SAFE.undo)) { SAFE.undo = null; SAFE.report = null; loadNote = ''; render(); toast('Repair undone'); } else toast('That copy could not be read'); },
  import: () => $('#imp').click(),
  importok: () => {
    const sid = snapshot('Before importing a backup');
    const recs = pending.recs;
    S = sanitize(pending.data); S.meta.welcomed = true; pending = null; save(); applyTheme(); buzz('done');
    // The backup's recordings join the ones here: nothing here is removed, and a newer edit wins.
    if (Array.isArray(recs)) recMerge(recs);
    recMigrate();
    render();
    toast('Imported', 7000, { label: 'Undo', fn: () => { restoreSnapshot(sid); applyTheme(); render(); toast('Import undone'); } });
    syncNow();
  },
  importno: () => { pending = null; render(); },
  move: () => moveToApp(),
  // The button turns to Syncing… at once (the read itself takes a few seconds); a tap while one runs says so.
  sync: () => { buzz('tick'); if (NATIVE && SYNC.busy) return toast('Already reading Health Connect'); watchSync(true); syncNow(); if (NATIVE) renderSoft(); },
  stepsrc: el => { S.settings.stepSrc = el.dataset.v; const n = stepsRepick(); save(); buzz('ok'); render(); if (n) toast(`Steps taken again for ${plural(n, 'day')}`); },
  hcwrite: el => { S.settings.hcWrite = el.dataset.v; save(); buzz('ok'); render(); if (el.dataset.v === 'on') hcwPush(); },
  fullsync: () => syncNow(90),
  hcask: () => hcAsk(),
  zepp: () => openZepp(),
  scrallow: () => { buzz('tick'); nat('scrOpen'); },
  htr: el => { if (HT.k === el.dataset.v) return; HT.k = el.dataset.v; buzz('tick'); renderView(); },
  jump: el => {
    const id = el.dataset.to, owner = SUBOF[id];
    if ((id === 'rc-rhr' || id === 'rc-hrv') && HT.k !== id.slice(3)) { HT.k = id.slice(3); renderView(); }
    // A section in another part of the tab: that part first, then the section.
    if (!document.getElementById(id) && owner && owner[0] === tab) { SUB[tab] = owner[1]; renderView(); }
    const t = document.getElementById(id);
    if (t) { buzz('tick'); t.scrollIntoView({ block: 'start', behavior: motionOK() ? 'smooth' : 'auto' }); }
  },
  // A part of a long tab: the row stays where it is on screen and the part below it changes.
  sub: el => {
    if (SUB[el.dataset.t] === el.dataset.v) return;
    SUB[el.dataset.t] = el.dataset.v; buzz('tick');
    // Where the row sits in the page when not stuck: right under whatever is above it.
    const nav = $('#view > .subnav'), prev = nav?.previousElementSibling;
    const top = prev ? prev.offsetTop + prev.offsetHeight + Math.max(parseFloat(getComputedStyle(prev).marginBottom) || 0, parseFloat(getComputedStyle(nav).marginTop) || 0) : 0;
    renderView();
    if (scrollY > top) scrollTo(0, top);
    fresh(null);
  },
  bkpick: () => { S.meta.welcomed = true; save(); nat('backupPick'); },
  // The log button: everything you might log, from anywhere.
  log: () => { if (pop?.kind === 'log') return closePop(); openPop({ kind: 'log' }); },
};

SWIPE.rmread = el => ACT.rmread(el);
// A link to the address already open fires no hashchange: it goes back to the top of that screen or part, so a tap
// on Today from Today, or on a review tile that names the part already shown, still answers.
document.addEventListener('click', e => {
  const l = e.target.closest?.('a[href^="#"]');
  if (!l || e.defaultPrevented || l.closest('[data-act]') || l.getAttribute('href') !== (location.hash || '#today')) return;
  e.preventDefault(); buzz('tick');
  scrollTo({ top: 0, behavior: motionOK() ? 'smooth' : 'auto' });
  route();
});
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el || el.tagName === 'INPUT') return;
  // The click that ends a press-and-repeat has already been counted.
  if (el.dataset.repeat && e.isTrusted && repeated === el.dataset.repeat) { repeated = ''; return; }
  const a = el.dataset.act;
  if (ACT[a]) return ACT[a](el);
  const ta = todayAct(a, el);
  if (ta === 'nav') { e.preventDefault(); return; }
  if (ta || flowAct(a, el) || scanAct(a, el) || trainAct(a, el) || foodAct(a, el) || setAct(a, el) || ogAct(a, el) || devAct(a) || labAct(a, el) || stuAct(a, el) || recAct(a, el) || bxAct(a, el) || checkAct(a, el) || wvAct(a, el) || weekAct(a, el) || expAct(a, el) || tlAct(a, el)) return;
  if (a.startsWith('hr')) return hrAct(a, el);
  if (a.startsWith('w')) return watchAct(a);
});
// The custom food form as one serving, whichever way the panel was typed in. Per 100 g needs the serving's weight.
function customValues() {
  const n = id => num($(id)?.value, 0, 5000), g = num($('#c_g')?.value, 1, 5000);
  const x = CUSTOM.basis === '100' ? (g != null ? g / 100 : null) : 1, sc = v => v == null || x == null ? null : Math.round(v * x * 10) / 10;
  return { g, k: sc(n('#c_k')), p: sc(n('#c_p')) ?? 0, c: sc(n('#c_c')), ft: sc(n('#c_ft')), fb: sc(n('#c_fb')) ?? 0 };
}
// As the panel is typed: what one serving comes to, and whether its energy agrees with its own macros.
function customCheck() {
  const el = $('#c_chk');
  if (!el) return;
  const v = customValues();
  if (v.k == null) { el.textContent = ''; return; }
  const off = atwaterOff(v), serving = `One serving: ${fmt(v.k)} kcal · ${v.p} g protein${v.c != null ? ` · ${v.c} g carbs` : ''}${v.ft != null ? ` · ${v.ft} g fat` : ''}.`;
  el.className = off != null && Math.abs(off) > 0.2 ? 'flag small' : 'sub small';
  el.textContent = off != null && Math.abs(off) > 0.2 ? `${serving} Its energy and macros disagree by ${Math.round(Math.abs(off) * 100)}%: check the numbers against the pack.` : serving;
}
document.addEventListener('input', e => {
  if (e.target.id === 'fg') { foodAct('fg', e.target); return; }
  if (['fqin', 'pqin', 'pg'].includes(e.target.id)) { foodAct(e.target.id, e.target); return; }
  if (e.target.id === 'scancode') { scanTyped(e.target); return; }
  if (e.target.id === 'wgin') { todayAct('wgin', e.target); return; }
  if (/^c_/.test(e.target.id)) { customCheck(); return; }
  if (e.target.id !== 'q') return;
  query = e.target.value;
  paint($('#rows'), addRows(addMeal()));
  const clr = $('.searchbar .clr'); if (clr) clr.hidden = !query;
  $$('#chips button').forEach(b => b.classList.toggle('on', !query && b.dataset.c === cat));
});
// Saved without re-rendering, so the keyboard and focus stay put between fields.
document.addEventListener('change', e => {
  const el = e.target;
  if (el.dataset.log) {
    const stream = el.dataset.log, v = num(el.value, ...LIMITS[stream]), prev = S[stream][day], prevMan = S.manual[stream]?.[day];
    if (MANUAL.includes(stream)) setManual(stream, day, v);
    else if (v == null) delete S[stream][day]; else S[stream][day] = v;
    if (v == null && el.value !== '') { el.value = ''; buzz('warn'); toast('That value is out of range'); }
    el.closest('label')?.querySelector('.src')?.remove();
    save();
    const off = stream === 'weights' && v != null ? weighCheck(day, v) : null;
    if (off != null) {
      buzz('warn');
      toast(`${sign(off, 1)} kg from your trend. A typo?`, 7000, { label: 'Undo', fn: () => { if (prev == null) setManual(stream, day, null); else { S[stream][day] = prev; if (!prevMan) delete S.manual[stream][day]; } save(); render(); } });
    } else if (v != null) buzz('ok');
    if (el.closest('.ci, label.due') && v != null) softQueued = true;
  }
  else if (el.dataset.lift) logLift(el);
  else if (el.dataset.act === 'prehab') { if (el.checked) S.prehab[day] = true; else delete S.prehab[day]; save(); buzz(el.checked ? 'ok' : 'tick'); render(); }
  else if (el.dataset.act === 'bxraw') bxAct('bxraw', el);
  else if (el.dataset.act === 'shoulder') { S.profile.shoulder = el.checked; save(); buzz('tick'); render(); }
  else if (el.dataset.act === 'cutg') { CUT.groups[el.dataset.v] = el.checked; buzz('tick'); render(); }
  else if (el.id === 'wfile' && el.files.length) { watchRead(el.files); el.value = ''; }
  else if (el.id === 'ogimp' && el.files[0]) { const f = el.files[0]; el.value = ''; ogFile(f); }
  else if ((el.id === 'imp' || el.id === 'htimp') && el.files[0]) {
    const f = el.files[0]; el.value = '';
    if (f.size > 30e6) { buzz('warn'); return toast('That file is too large to be a backup'); }
    f.text().then(txt => {
      // An openGym backup or spreadsheet picked here goes the openGym way: added, never replacing anything.
      if (strapFileRead(txt, f.name)) return;
      const og = ogParse(txt);
      if (og && !og.error) return ogReceive(txt, f.name, '', false);
      const data = JSON.parse(txt), ht = halftoneProfiles(data);
      if (ht) {
        if (!ht.length) throw new Error('empty');
        const pick = ht.reduce((b, x, i) => x.conv.days > ht[b].conv.days ? i : b, 0);
        pending = { type: 'halftone', profiles: ht, pick, from: f.name };
      } else {
        if (!obj(data) || !data.profile || !data.food) throw new Error('bad file');
        pending = { type: 'import', data: sanitize(data), from: f.name, recs: Array.isArray(data.recs) ? data.recs : null };
      }
      render();
    }).catch(() => { buzz('warn'); toast('That file is not a Health, Halftone or openGym backup'); });
  }
});

addEventListener('hashchange', route);
// Turning a tablet (or resizing a window) across 700 px swaps the bottom bar for the rail: draw the columns again.
// The add page open as the window widens becomes Food's pane.
// Across the line between a phone's layout and a tablet's (a pop-up or split window can cross it), the + button moves
// from the tab bar to the rail: the quick log held open beside its old place closes, and any sheet is settled.
WIDE.addEventListener?.('change', () => { if (QUICK.on) quickClose(); sheetSettle(); overlay?.type === 'add' && WIDE.matches ? route() : renderSoft(); });
// Closing the page or the app: anything save() queued is written now.
addEventListener('pagehide', () => { recDraftNow(); flushMirror(); });
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (tab === 'me' && !overlay) render(); });
// Another tab changed the data: reload it rather than overwrite it.
addEventListener('storage', e => { if (e.key === KEY) { S = load(); render(); } });
addEventListener('error', () => toast('Something went wrong. Your data is safe.'));
addEventListener('unhandledrejection', () => toast('Something went wrong. Your data is safe.'));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { recDraftNow(); remindPlan(); return flushMirror(); }
  if (!NATIVE && rollDay()) render();
});

applyTheme();
if (backfillMacros()) save();
dailyBackup();
navigator.storage?.persist?.().catch(() => {}); // the browser may refuse: storage is then best effort, which the app already handles
if (NATIVE) { document.documentElement.classList.add('native'); crashIn(); hcCheck(); backupInfo(); autoBackup(); ogInfo(); ogAuto(); remindStatus(); remindPlan(); strapAuto(); devInfo(); devScan(); actIn(); setInterval(() => { if (!document.hidden) devScan(); }, DEV_LOOK); }
if (recovered) save();
updatedNotice();
// In a browser, IndexedDB may hold a newer copy than localStorage (localStorage was full or cleared).
idbNewer().then(n => { if (n) { S = n; loadNote = 'Restored your latest data from the browser’s second copy.'; save(); render(); } });
recInit().catch(e => { logError(e); RSTORE.ready = true; });
localKeep();
// Opened on Today: the morning check or the meal that is due may come first (flow.js).
ctxOpen();
route();
// Once the first screen is up and the phone is idle: the native engine's check of your data (store.js).
// It waits for a quiet moment (no touch for 4 s), or for the app to be left (NEV.pause), so it never holds up a tap.
if (NATIVE) setTimeout(function look() { if (performance.now() - WARM.input < 4000 || WARM.down) return setTimeout(look, 2000); vaultHandover(); }, 8000);
fresh('fwd');
if (!NATIVE && 'serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
// Loaded: this file ran to the end.
(self.LOADED ||= []).push('app.js');
