'use strict';
// Big screens: the OnePlus Pad 3 (about 1,413 × 1,000 in landscape, 1,000 × 1,413 upright) and any window 900 px or
// wider. Phones never reach any of this: every rule here asks the screen's width first.
//
// - Food as two panes: the day's diary on the left, adding (search, lists, quick add) always open on the right.
//   #add-<meal> opens Food with that meal in the pane, so every way in (Today's meal tiles, the log sheet) lands there.
// - Detail beside the list: in landscape, sheets (a night, an entry, a data check's record), evidence pages and strap
//   recordings open in a panel down the right edge. The page moves over and stays live, so tapping the next night
//   swaps the panel instead of closing it. Back, Escape and a swipe to the right close it.
// - Keyboard (the Pad's keyboard cover): 1–4 the tabs, N the log sheet, / food search, Escape closes. Never while
//   typing in a field.

const WIDE = matchMedia('(min-width: 900px)');
const SIDEQ = matchMedia('(min-width: 1100px) and (orientation: landscape)');
const PANE = { m: null };

// A page drawn in the panel or sheet over another screen: an evidence page always; a strap recording when it was
// opened in landscape (route() gives it the screen under it).
function overSide(o = overlay) { return !!o && (o.type === 'why' || (o.type === 'rec' && 'under' in o)); }
function underOf(o) { return overSide(o) ? o.under : o; }
// The meal in Food's add pane, or null when there is no pane (a phone, another tab, a page over Food).
function paneMeal() { return !underOf(overlay) && tab === 'food' && WIDE.matches ? (PANE.m ||= nextMeal()) : null; }
// The meal being added to: the add page's on a phone, the pane's on a tablet.
function addMeal() { return overlay?.type === 'add' ? overlay.key : paneMeal(); }
// A strap recording opened in landscape: its own page, inside the panel.
function sidePage(key) {
  return `<div class="scrim" data-act="close"></div><aside class="sheet page" role="dialog" aria-label="Recording" data-key="rec-${esc(key)}">${part(vRec, key)}</aside>`;
}

// After each drawing: whether the sheet is a side panel, and the row that opened it kept in sight.
let sideFrom = null;
function wideAfter() {
  const b = document.body, sh = $('#sheet .sheet'), side = !!sh && SIDEQ.matches;
  const was = b.classList.contains('docked');
  b.classList.toggle('docked', side);
  if (side) document.documentElement.classList.remove('sheet-up');
  // The page has just become narrower: the row tapped may have moved off screen.
  if (side && !was && sideFrom?.isConnected) {
    const r = sideFrom.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) sideFrom.scrollIntoView({ block: 'center' });
  }
  if (!side) sideFrom = null;
  // Measured in the next frame, with the layout the browser does for it anyway, not forced inside render().
  if (WIDE.matches) requestAnimationFrame(chartText);
}
// A chart is drawn 340 units wide and scaled to its column, so in a wide column its labels grew with it. Each chart
// gets --k, the scale back to about the size its labels have on a phone (styles.css, tablets).
function chartText() {
  if (!WIDE.matches) return;
  for (const s of document.querySelectorAll('#view svg.chart, #view svg.wvchart, #sheet svg.chart, #sheet svg.wvchart')) {
    const w = s.viewBox?.baseVal?.width, cw = s.clientWidth;
    if (w && cw) s.style.setProperty('--k', Math.min(1.2, w / cw * 1.1).toFixed(3));
  }
}
let chartT = 0;
addEventListener('resize', () => { clearTimeout(chartT); chartT = setTimeout(chartText, 150); });
document.addEventListener('click', e => { if (SIDEQ.matches && !e.target.closest('#sheet')) sideFrom = e.target.closest('[data-act], a, [role=button]'); }, true);
SIDEQ.addEventListener?.('change', () => renderSoft());

// Swiping the panel to the right closes it, as dragging a sheet down does on a phone.
(() => {
  let g = null;
  const NOT = 'input, textarea, select, [data-scrub], .chips, .seg.scroll, .wave, .trace, .bx, .orb, .scrub, canvas, [data-swipe]';
  const shut = () => pop ? closePop() : overSide() ? goBack() : closeSheet();
  document.addEventListener('touchstart', e => {
    g = null;
    const sh = e.target.closest('#sheet .sheet');
    if (!sh || !document.body.classList.contains('docked') || e.touches.length !== 1 || e.target.closest(NOT)) return;
    const t = e.touches[0];
    g = { sh, x0: t.clientX, y0: t.clientY, dx: 0, on: false, t0: performance.now() };
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (!g) return;
    const t = e.touches[0], dx = t.clientX - g.x0, dy = t.clientY - g.y0;
    if (!g.on) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { g = null; return; }
      if (dx < 12) return;
      g.on = true; g.sh.style.transition = 'none';
    }
    e.preventDefault();
    g.dx = Math.max(0, dx);
    g.sh.style.transform = `translate3d(${g.dx.toFixed(1)}px, 0, 0)`;
  }, { passive: false });
  const end = () => {
    if (!g?.on) { g = null; return; }
    const { sh, dx } = g, fast = dx / Math.max(1, performance.now() - g.t0) > 0.6;
    sh.style.transition = '';
    if (dx > sh.offsetWidth * 0.35 || (fast && dx > 40)) { sh.style.transform = 'translate3d(105%, 0, 0)'; buzz('tick'); setTimeout(shut, motionOK() ? 220 : 0); }
    else sh.style.transform = '';
    g = null;
  };
  document.addEventListener('touchend', end); document.addEventListener('touchcancel', end);
})();

// The pack list (1.4 MB) is read when the pane's search or its packs are first wanted, as the add page does on a phone.
const packsWanted = e => { if (e.target.closest?.('#addpane #q, #addpane [data-c="kirana"]')) offLoad().catch(err => logError(err, 'wide:packs')); };
document.addEventListener('focusin', packsWanted);
document.addEventListener('pointerdown', packsWanted, true);

// ---------- keyboard ----------
function keyAct(e) {
  if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.repeat) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
  const k = e.key;
  if (k === 'Escape') { if (!pop && !overlay && pending) closeSheet(); return; }
  if (/^[1-4]$/.test(k)) {
    const to = TABS[+k - 1];
    e.preventDefault();
    if (pop) pop = null;
    if (location.hash !== '#' + to || overlay) location.hash = to; else render();
    return;
  }
  if (k === 'n' || k === 'N') { e.preventDefault(); ACT.log(); return; }
  if (k === '/') {
    e.preventDefault();
    if (pop) pop = null;
    // Already beside the diary: straight into the search.
    if (paneMeal() && $('#q')) { $('#q').focus(); return; }
    if (overlay?.type === 'add') { $('#q')?.focus(); return; }
    addNext = 'find';
    location.hash = `add-${PANE.m && WIDE.matches ? PANE.m : nextMeal()}`;
  }
}
addEventListener('keydown', keyAct);

(self.LOADED ||= []).push('wide.js');
