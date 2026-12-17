'use strict';
// Where a finger can move what. One sideways swipe used to mean five things, decided by where it landed and shown
// nowhere; now each kind of movement has its own place on the screen, and the page as a whole moves only from where
// that is the point:
//
// - The tab bar: slide a finger along it to scrub between the tabs. A liquid indicator stretches from icon to icon
//   under the finger, ticks as it reaches each one, and the page turns to that tab as it does.
// - The header band (the title and date at the top of a tab, with Food's week strip): the pager. The neighbouring
//   page is drawn beside this one and moves exactly with the finger; let go and the pair carries the flick's speed
//   into a heavy spring, snapping to the page the flick would have reached; a finger can catch them mid-flight. Past
//   the first and last page it stretches like rubber. Small dots in the band show where you are. On Food the band
//   turns the days; on a page over a tab (You, a setting, the strap) it takes you back, the page below showing
//   through as the top one slides off.
// - The content: a sideways swipe belongs to the thing under the finger (a row, a chart, a carousel; feel.js and
//   motion.js). The page itself never moves from there.
// - The top of the page: pull down to sync (feel.js).
// - The very edges of the screen: the phone's own back gesture. Nothing here starts there.
// - Hold a card that opens a detail sheet: the sheet peeks up; slide up to keep it open, let go to put it away.
//
// Every one of them has a tap or a key that does the same (You › Feel lists them): the tabs, the arrow keys, the
// day strip, Back, a tap on the card. Only transform and opacity change while a finger moves, and nothing reads the
// layout then: the sizes needed are read when the finger lands. On a wide screen, where a tab is laid out in several
// columns, there is no whole-page swipe at all: the rail is the way between tabs.

// ---------- the tab bar's indicator ----------
// One pill under the tab icons, placed by transform alone. Between two tabs it stretches: its leading edge runs ahead
// and its trailing edge lags, so it pours from one icon into the next and gathers there.
const PILL = { el: null, at: null, f: 0 };
function pillGeo() {
  const nav = $('#tabs'), links = nav ? [...nav.querySelectorAll('a')] : [];
  if (!links.length || !links[0].offsetWidth) return null;
  const vert = WIDE.matches, a0 = links[0];
  const w = vert ? 60 : 56, h = vert ? 32 : 30, top = vert ? 6 : 3;
  PILL.at = { vert, w, h, c: links.map(a => vert ? a.offsetTop + top + h / 2 : a.offsetLeft + a.offsetWidth / 2), cross: vert ? a0.offsetLeft + a0.offsetWidth / 2 : a0.offsetTop + top + h / 2 };
  return PILL.at;
}
// f: a position along the tabs (0 Today … 3 Insights), fractional between them. live: under a finger, no easing.
function pillPlace(f, live) {
  const G = PILL.at || pillGeo(), el = PILL.el || (PILL.el = $('#tabs .tabpill'));
  if (!G || !el) return;
  PILL.f = f;
  const n = G.c.length - 1, i = clamp(Math.floor(f), 0, Math.max(0, n - 1)), t = clamp(f - i, -0.6, 1.6);
  const at = s => G.c[i] + (G.c[Math.min(n, i + 1)] - G.c[i]) * s;
  // Inside the row the edges ease differently; past either end the pill keeps its size and only travels, a little.
  const lead = t < 0 || t > 1 ? t : 1 - (1 - t) * (1 - t), trail = t < 0 || t > 1 ? t : t * t;
  const half = (G.vert ? G.h : G.w) / 2, lo = at(trail) - half, hi = at(lead) + half, len = hi - lo;
  const stretch = len / (half * 2), squash = 1 - Math.min(0.22, (stretch - 1) * 0.12);
  el.classList.toggle('live', !!live);
  el.style.transform = G.vert
    ? `translate3d(${(G.cross - G.w / 2 * squash).toFixed(1)}px, ${lo.toFixed(1)}px, 0) scale(${squash.toFixed(3)}, ${stretch.toFixed(3)})`
    : `translate3d(${lo.toFixed(1)}px, ${(G.cross - G.h / 2 * squash).toFixed(1)}px, 0) scale(${stretch.toFixed(3)}, ${squash.toFixed(3)})`;
}
// After each drawing: the pill eases to the tab on screen (or fades away on a page that is no tab's).
function pillSync() {
  const i = TABS.indexOf(tab), el = PILL.el || (PILL.el = $('#tabs .tabpill'));
  if (!el || SCRUB_T.on || PG.g || PG.anim) return;
  el.style.opacity = i < 0 || overlay ? '0' : '';
  if (i >= 0) pillPlace(i, false);
}
addEventListener('resize', () => { PILL.at = null; requestAnimationFrame(pillSync); });

// ---------- the pager ----------
// The page and its neighbours as one strip. PG.g is a finger on it; PG.anim the spring carrying it; PG.x how far it
// has moved (px, + towards the previous page). The neighbours are drawn into #ghosts, beside the page, only for as
// long as they can be seen.
const PG = { g: null, anim: null, x: 0, W: 0, kind: '', side: {}, landing: null, i: 0 };
const PAGE_GAP = 12;
// A page that is not one of the tabs, and the screen under it: what Back returns to (recorded by route() when the
// page was opened from a tab). Without one, Back still works, over a plain background.
const UNDER = {};
function pagerKey() { return overlay ? `${overlay.type}-${overlay.key}` : tab; }
function pagerOK() {
  return !WIDE.matches && !pop && !pending && !document.body.classList.contains('sheet-open') && !(typeof HR !== 'undefined' && HR.mode)
    && !$('#ptr')?.classList.contains('pull') && !(overlay && (overlay.type === 'add' || overlay.type === 'why' || overlay.type === 'scan'));
}
// The band: the header of the screen, and Food's week strip under it.
function bandAt(t) {
  if (!t.closest || t.closest('input, select, textarea, [data-scrub]')) return null;
  return t.closest('#view > header.appbar, #view > header.top, #view > .dstrip');
}
// What lies to each side, as { kind, prev, next }; each side { key, html(), go(), y } or null.
function pagerSides() {
  // The day's timeline turns the days, as Food does; Back is its button and the phone's own gesture.
  if (overlay?.type === 'day') return tlSides();
  if (overlay || tab === 'me') {
    const U = UNDER[pagerKey()];
    return { kind: 'back', prev: { key: 'back', y: U ? scrollMem[U.tab] || 0 : 0, html: () => U ? ghostOf(U.tab) : '', go: () => goBack() }, next: null };
  }
  if (tab === 'food') {
    const at = d => { const k = shift(day, d); return k > todayKey() ? null : { key: 'day' + k, y: 0, html: () => ghostOf('food', k), go: () => { day = k; render(); scrollTo(0, 0); } }; };
    return { kind: 'day', prev: at(-1), next: at(1) };
  }
  const i = TABS.indexOf(tab);
  if (i < 0) return { kind: '', prev: null, next: null };
  const at = j => TABS[j] ? { key: TABS[j], y: 0, html: () => ghostOf(TABS[j]), go: () => { location.hash = TABS[j]; } } : null;
  return { kind: 'tab', prev: at(i - 1), next: at(i + 1), i };
}
// A tab drawn as it would be if you were on it, without becoming it: nothing it shows is saved or counted as seen.
let GHOST = false;
// The neighbours' markup, made in an idle moment after each drawing (ghostWarm), so a finger landing on the band
// only has to lay them out. Kept for as long as nothing they show can have changed.
const GHOSTC = { key: '', map: new Map() };
function ghostKey() { return `${memo.gen}|${todayKey()}|${day}|${tab}|${overlay ? pagerKey() : ''}|${JSON.stringify(SUB)}`; }
function ghostOf(t, d) {
  const k = ghostKey();
  if (GHOSTC.key !== k) { GHOSTC.key = k; GHOSTC.map.clear(); }
  const id = `${t}|${d || ''}`;
  // Without ids: they belong to the page on screen.
  if (!GHOSTC.map.has(id)) GHOSTC.map.set(id, ghostMake(t, d).replace(/(<[a-z][\w-]*\s[^>]*?)\sid="/g, '$1 data-gid="'));
  return GHOSTC.map.get(id);
}
function ghostWarm() {
  if (WIDE.matches || PG.kind || pop || (typeof WARM !== 'undefined' && WARM.down)) return;
  try { const P = pagerSides(); P.prev?.html(); P.next?.html(); } catch (e) { /* drawn when the finger lands */ }
}
function ghostMake(t, d) {
  const was = { tab, overlay, day };
  // Another day's figures must not stay in the shared cache under keys that do not name their day.
  const keep = d && d !== day ? [...memo] : null;
  GHOST = true; tab = t; overlay = null; if (d) day = d;
  try { return banners() + VIEWS[t](); } catch (e) { return ''; } finally {
    GHOST = false; tab = was.tab; overlay = was.overlay; day = was.day;
    if (keep) { Map.prototype.clear.call(memo); for (const [k, v] of keep) memo.set(k, v); }
  }
}
// A neighbour, laid beside the page: its markup without ids (they belong to the page on screen), its rings and bars
// already at their values (on the real page they ease there from where they were).
function ghostBuild(T) {
  let box = $('#ghosts');
  if (!box) { box = document.createElement('div'); box.id = 'ghosts'; box.setAttribute('aria-hidden', 'true'); box.inert = true; $('#view').after(box); }
  const m = document.createElement('main');
  m.className = 'vg';
  m.innerHTML = T.html();
  for (const el of m.querySelectorAll('[data-dash]')) el.setAttribute('stroke-dasharray', `${el.dataset.dash} 100`);
  for (const el of m.querySelectorAll('[data-w]')) el.style.width = el.dataset.w + '%';
  // Not laid out until the strip first moves its way (pagerApply): a finger landing pays for neither page, and a
  // swipe pays for the one it heads to.
  m.style.display = 'none';
  box.appendChild(m);
  return m;
}
function ghostShow(s) {
  if (!s?.el || !s.el.style.display) return;
  s.el.style.display = '';
  // Its figures are fitted in the frame that lays it out anyway, not by a layout forced here.
  if (typeof fitNums === 'function') requestAnimationFrame(() => { if (s.el.isConnected) fitNums(s.el); });
  // A day's timeline has its lanes drawn on a canvas, which markup alone leaves blank.
  if (s.el.querySelector('canvas.tlcur')) requestAnimationFrame(() => { if (s.el.isConnected) tlGhost(s.el); });
}
// Lays out the strip for a gesture: the sides drawn, the sizes read (once, here, never while the finger moves).
function pagerPrep() {
  // A strip still in hand, moving or landing is the one to keep; one merely left set up (no finger, no motion) may
  // belong to a page since left, its sides drawn for that page, so it is laid out again for this one.
  if (PG.kind && (PG.g || PG.anim || PG.landing)) return true;
  if (PG.kind) pagerDone();
  const P = pagerSides();
  if (!P.kind || (!P.prev && !P.next)) return false;
  PG.kind = P.kind; PG.i = P.i ?? 0; PG.W = innerWidth; PG.x = 0;
  PG.side = { prev: P.prev && { ...P.prev, el: ghostBuild(P.prev) }, next: P.next && { ...P.next, el: ghostBuild(P.next) } };
  document.body.classList.add('paging', 'pg-' + PG.kind);
  const v = $('#view');
  v.style.transition = 'none';
  if (PG.kind === 'tab') { pillGeo(); }
  pagerApply(0);
  return true;
}
// Everything in the strip moved to x: the page exactly with the finger, its neighbours beside it (a page being
// taken back slides off the one under it, which comes forward from a little behind).
function pagerApply(x) {
  PG.x = x;
  const v = $('#view'), W = PG.W, { prev, next } = PG.side;
  if (x > 0.05) ghostShow(prev); else if (x < -0.05) ghostShow(next);
  v.style.transform = Math.abs(x) > 0.05 ? `translate3d(${x.toFixed(1)}px, 0, 0)` : '';
  if (PG.kind === 'back') {
    if (prev) {
      const p = clamp(x / W, 0, 1);
      prev.el.style.transform = `translate3d(${(-W * 0.3 * (1 - p)).toFixed(1)}px, ${-prev.y}px, 0)`;
      prev.el.style.opacity = (0.55 + 0.45 * p).toFixed(3);
    }
    return;
  }
  if (prev) prev.el.style.transform = `translate3d(${(x - W - PAGE_GAP).toFixed(1)}px, ${-prev.y}px, 0)`;
  if (next) next.el.style.transform = `translate3d(${(x + W + PAGE_GAP).toFixed(1)}px, ${-next.y}px, 0)`;
  // The tab bar's indicator rides along, unless a finger on the tab bar is the one moving it.
  if (PG.kind === 'tab' && !SCRUB_T.on) pillPlace(PG.i - x / (W + PAGE_GAP), true);
}
// The strip let go of, or caught: back to just the page, nothing beside it.
function pagerDone() {
  PG.anim?.stop(); PG.anim = null; PG.g = null; PG.kind = ''; PG.side = {}; PG.landing = null; PG.x = 0;
  $('#ghosts')?.remove();
  const v = $('#view');
  if (v) { v.style.transform = ''; requestAnimationFrame(() => { if (!PG.kind) v.style.transition = ''; }); }
  document.body.classList.remove('paging', 'pg-tab', 'pg-day', 'pg-back');
  pillSync();
}
// The page the strip came to rest on becomes the page: the address or the day changes, the new screen is drawn
// exactly where its picture was, and the picture goes. route() calls pagerLanded() once it has drawn.
function pagerLand(side) {
  const S2 = PG.side[side];
  if (!S2) return pagerDone();
  PG.landing = { at: performance.now(), kind: PG.kind };
  if (PG.kind === 'day') { S2.go(); pagerDone(); return; }
  S2.go();
  // The address did not change (it already was this one): nothing will draw, so let go here.
  setTimeout(() => { if (PG.landing && performance.now() - PG.landing.at > 380) pagerDone(); }, 400);
}
function pagerLanding() { return !!PG.landing; }
// The strip is moving or held: a finger landing now is catching it, not starting anything under it.
function pagerBusy() { return !!(PG.g || (PG.anim && PG.kind)); }
function pagerLanded() { if (PG.landing) pagerDone(); }
// Let go at x with velocity v: the flick's projected stop decides the page (never more than one), and a heavy spring
// carries the strip there from the finger's speed.
function pagerRelease(v) {
  const W = PG.W + PAGE_GAP, to = PG.x + project(v);
  let side = to < -W / 2 && PG.side.next ? 'next' : to > W / 2 && PG.side.prev ? 'prev' : null;
  // A flick against the way the page was going wins over how far it had gone.
  if (side === 'next' && v > 300) side = null;
  if (side === 'prev' && v < -300) side = null;
  const target = side === 'next' ? -W : side === 'prev' ? W : 0;
  if (side) { buzz('swipe'); hintDone(); }
  PG.anim = springRun({ from: PG.x, to: target, v, w: 'heavy', eps: 0.5, onUpdate: pagerApply,
    onDone: () => { PG.anim = null; if (side) pagerLand(side); else pagerDone(); } });
}
// One page along without a finger: the arrow keys and the tab bar's scrub. A strip still moving is first brought to
// rest where it was going.
function pagerStep(dir, to) {
  if (PG.g) return false;
  if (PG.anim) { PG.anim.stop(); PG.anim = null; const s = PG.x < 0 ? 'next' : PG.x > 0 ? 'prev' : null; if (s && Math.abs(PG.x) > PG.W / 2) pagerLand(s); else pagerDone(); }
  if (!pagerOK() || !motionOK()) return false;
  if (!pagerPrep()) return false;
  const side = dir > 0 ? 'next' : 'prev';
  if (!PG.side[side] || (to && PG.side[side].key !== to)) { pagerDone(); return false; }
  const W = PG.W + PAGE_GAP;
  PG.anim = springRun({ from: 0, to: dir > 0 ? -W : W, v: dir > 0 ? -1200 : 1200, w: 'heavy', eps: 0.5, onUpdate: pagerApply,
    onDone: () => { PG.anim = null; pagerLand(side); } });
  return true;
}

(() => {
  const T = { x0: 0, y0: 0, tr: null };
  document.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) { if (PG.g) { PG.g = null; pagerRelease(0); } return; }
    const t = e.touches[0];
    // Caught: a finger landing anywhere on a strip still moving stops it under the finger, and has it from there.
    if (PG.anim && PG.kind) {
      PG.anim.stop(); PG.anim = null;
      PG.g = { x0: t.clientX - PG.x, y0: t.clientY, axis: 'x', tr: tracker(), caught: true };
      PG.g.tr.add(t.clientX, t.clientY);
      buzz('press');
      return;
    }
    if (edgeTouch(t.clientX) || !bandAt(e.target) || !pagerOK()) return;
    if (!pagerPrep()) return;
    PG.g = { x0: t.clientX, y0: t.clientY, axis: null, tr: tracker() };
    PG.g.tr.add(t.clientX, t.clientY);
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    const g = PG.g;
    if (!g) return;
    const t = e.touches[0], dx = t.clientX - g.x0, dy = t.clientY - g.y0;
    g.tr.add(t.clientX, t.clientY);
    if (!g.axis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      g.axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
      // Up and down: the page scrolls (or, at the top, the pull to sync takes it); the strip is put away.
      if (g.axis === 'y') { pagerDone(); return; }
      // The finger has travelled 8 px before the page starts to follow: start from here, so it does not jump.
      g.x0 += Math.sign(dx) * 8;
    }
    if (e.cancelable) e.preventDefault();
    const d = t.clientX - g.x0, W = PG.W;
    // Past the last page (or before the first) it gives like a rubber band.
    const x = d < 0 && !PG.side.next ? -rubber(-d, W * 0.5) : d > 0 && !PG.side.prev ? rubber(d, W * 0.5) : clamp(d, -W - PAGE_GAP, W + PAGE_GAP);
    pagerApply(x);
    // The line: let go beyond it and the page turns. A detent as it is crossed, either way.
    const over = (x < -W / 2 && PG.side.next) ? -1 : (x > W / 2 && PG.side.prev) ? 1 : 0;
    if (over !== (g.over || 0)) { g.over = over; buzz('detent'); }
  }, { passive: false });
  const end = cancel => {
    const g = PG.g;
    if (!g) return;
    PG.g = null;
    if (!g.axis) { if (!g.caught) pagerDone(); else pagerRelease(0); return; }
    if (g.axis !== 'x') return;
    pagerRelease(cancel ? 0 : g.tr.v()[0]);
  };
  document.addEventListener('touchend', () => end(false));
  // A touch the phone took back is not a release: the strip settles where it was, at no speed.
  document.addEventListener('touchcancel', () => end(true));
})();

// ---------- the tab bar's scrub ----------
// A finger sliding along the tab bar (or down the rail) carries the indicator with it; each tab it reaches ticks, and
// the page turns to it. Let go and the indicator settles on that tab. A tap is still a tap.
const SCRUB_T = { on: false };
(() => {
  let g = null;
  // Where along the bar the finger is, as a position between tabs.
  const fAt = p => {
    const C = PILL.at.c, n = C.length - 1;
    if (p <= C[0]) return -rubber(C[0] - p, 120) / ((C[1] - C[0]) || 1);
    if (p >= C[n]) return n + rubber(p - C[n], 120) / ((C[n] - C[n - 1]) || 1);
    let i = 0; while (i < n - 1 && p > C[i + 1]) i++;
    return i + (p - C[i]) / (C[i + 1] - C[i]);
  };
  document.addEventListener('touchstart', e => {
    g = null; SCRUB_T.until = 0;
    const bar = e.target.closest?.('#tabs');
    if (!bar || e.touches.length !== 1 || e.target.closest('#fab')) return;
    if (!pillGeo()) return;
    const t = e.touches[0];
    g = { p0: PILL.at.vert ? t.clientY : t.clientX, off: 0, on: false, cur: TABS.indexOf(tab) };
    // Positions are along the bar, which is fixed: the offset to the screen is read once, here.
    const r = bar.getBoundingClientRect();
    g.off = PILL.at.vert ? r.top : r.left;
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (!g) return;
    const t = e.touches[0], p = (PILL.at.vert ? t.clientY : t.clientX);
    if (!g.on) {
      if (Math.abs(p - g.p0) < 10) return;
      g.on = SCRUB_T.on = true;
      if (PG.anim) { PG.anim.stop(); PG.anim = null; pagerDone(); }
      const el = PILL.el || $('#tabs .tabpill'); if (el) el.style.opacity = '';
    }
    if (e.cancelable) e.preventDefault();
    const f = fAt(p - g.off);
    pillPlace(f, true);
    const near = clamp(Math.round(f), 0, TABS.length - 1);
    if (near !== g.cur) {
      const from = g.cur; g.cur = near;
      buzz('detent'); hintDone();
      $('#tabs').style.setProperty('--tc', TABC[TABS[near]]);
      // The tab is drawn at once, sliding in from the side the finger is heading (route() and slideIn below): the
      // page keeps up with the finger instead of waiting for a turn to finish.
      const to = TABS[near];
      if (location.hash !== '#' + to || overlay) location.hash = to;
      void from;
    }
  }, { passive: false });
  const end = () => {
    if (!g) return;
    const was = g; g = null;
    if (!was.on) return;
    SCRUB_T.on = false; SCRUB_T.until = performance.now() + 400;
    pillPlace(was.cur, false);
  };
  document.addEventListener('touchend', end); document.addEventListener('touchcancel', end);
  // The tap a slide ends in is not a tap on the tab under it (a new touch is a new tap).
  document.addEventListener('click', e => { if (e.target.closest?.('#tabs a') && performance.now() < (SCRUB_T.until || 0)) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
})();
const TABC = { today: 'var(--accent)', food: 'var(--fuel)', recovery: 'var(--heart)', review: 'var(--sleep)' };

// ---------- a tab drawn by a tap or the tab bar ----------
// A tab reached from the tab bar is drawn at once and slides in, on the medium spring, from the side of the tab it
// comes from, a fifth of the width, as the indicator travels there: the same direction the pager moves, without
// the picture of a neighbour first, so a finger sliding along the bar is never kept waiting.
const SLIDE = { anim: null };
function slideIn(dir) {
  const v = $('#view');
  SLIDE.anim?.stop(); SLIDE.anim = null;
  if (!v || !motionOK()) return;
  const W = Math.round(innerWidth * 0.2);
  v.style.transition = 'none';
  const put = x => { v.style.transform = Math.abs(x) > 0.3 ? `translate3d(${x.toFixed(1)}px, 0, 0)` : ''; v.style.opacity = Math.abs(x) > 0.3 ? (1 - Math.abs(x) / W * 0.5).toFixed(3) : ''; };
  put(dir * W);
  SLIDE.anim = springRun({ from: dir * W, to: 0, w: 'medium', eps: 0.5, onUpdate: put,
    onDone: () => { SLIDE.anim = null; put(0); requestAnimationFrame(() => { if (!SLIDE.anim && !PG.kind) v.style.transition = ''; }); } });
}

// ---------- the arrow keys ----------
// Left and right turn the page, as the header band does: the tabs, the days on Food, Back on a page.
addEventListener('keydown', e => {
  if (!['ArrowLeft', 'ArrowRight'].includes(e.key) || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable], [data-scrub], .seg, [role=slider], canvas') || pop || pending) return;
  const dir = e.key === 'ArrowRight' ? 1 : -1, P = pagerSides();
  const S2 = dir > 0 ? P.next : P.prev;
  if (!S2) return;
  e.preventDefault();
  buzz('tick');
  if (!pagerStep(dir)) S2.go();
});

// ---------- hold a card to peek ----------
// A card or row that opens a detail sheet, held still: the sheet rises a little way out of it, the page receding
// behind. Slide up and the sheet follows the finger; past its line (a detent) it stays open when let go. Let go
// without sliding and it goes back down: nothing was opened. A tap still opens it at once.
const PEEK_ACTS = new Set(['dayx', 'cardioinfo', 'hrvinfo', 'labinfo', 'sess', 'exinfo']);
const PEEK = { on: false, opening: false, swallow: 0 };
function peekable(t) {
  const el = t.closest?.('[data-act]');
  return el && PEEK_ACTS.has(el.dataset.act) && !el.closest('#sheet, [data-swipe]') ? el : null;
}
(() => {
  let g = null;
  const stop = () => { if (g?.t) clearTimeout(g.t); g = null; };
  const open = () => {
    const el = g.el;
    g.t = 0;
    if (!el.isConnected || pop || overlay?.type === 'why') { g = null; return; }
    el.classList.remove('pressed');
    PEEK.on = PEEK.opening = true;
    try { el.click(); } finally { PEEK.opening = false; }
    const sh = $('#sheet .sheet');
    if (!sh || !pop) { PEEK.on = false; g = null; return; }
    buzz('detent'); hintDone();
    sh.classList.add('peek'); sh.classList.remove('enter');
    const h = sh._h = sh.offsetHeight, base = Math.max(0, h - Math.min(h, innerHeight * 0.5));
    Object.assign(g, { sh, h, base, y: g.lastY, open: true, tr: tracker() });
    sheetMove(sh, h, h);
    sh._anim = springRun({ from: h, to: base, w: 'medium', onUpdate: x => sheetMove(sh, x, h), onDone: () => { sh._anim = null; } });
  };
  document.addEventListener('touchstart', e => {
    // A peek still up when a new finger lands lost its own finger's end (the system took the touch: a pop-up window,
    // the notification shade, a call): it goes back down rather than staying stuck over the page.
    if (g?.open) end(true);
    stop(); PEEK.swallow = 0;
    if (e.touches.length !== 1 || pop || !motionOK() || pagerBusy()) return;
    const el = peekable(e.target), t = e.touches[0];
    if (!el || edgeTouch(t.clientX)) return;
    g = { el, x0: t.clientX, y0: t.clientY, lastY: t.clientY, t: setTimeout(open, 380) };
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (!g) return;
    const t = e.touches[0];
    g.lastY = t.clientY;
    if (!g.open) { if (Math.hypot(t.clientX - g.x0, t.clientY - g.y0) > 9) stop(); return; }
    if (e.cancelable) e.preventDefault();
    g.tr.add(t.clientX, t.clientY);
    g.sh._anim?.stop(); g.sh._anim = null;
    const d = g.base + (t.clientY - g.y);
    sheetMove(g.sh, d < 0 ? -rubber(-d, 120) : d, g.h);
    const armed = d < g.base - Math.min(80, g.h * 0.2) || d <= 1;
    if (armed !== !!g.armed) { g.armed = armed; buzz('detent'); }
  }, { passive: false });
  const end = cancel => {
    if (!g) return;
    const s = g; stop();
    if (!s.open) return;
    PEEK.on = false; PEEK.swallow = performance.now() + 500;
    const v = cancel ? 0 : s.tr.v()[1], keep = !cancel && (s.armed || v < -700);
    s.sh.classList.remove('peek');
    if (keep) { buzz('swipe'); sheetHome(s.sh, v); } else sheetAway(s.sh, Math.max(v, 0));
  };
  document.addEventListener('touchend', () => end(false));
  document.addEventListener('touchcancel', () => end(true));
  PEEK.cancel = () => end(true);
  // The click a held finger may still end in has done its work already, whatever is under it now (the sheet's own
  // scrim, by then): a new touch is a new tap.
  document.addEventListener('click', e => { if (performance.now() < PEEK.swallow) { PEEK.swallow = 0; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  document.addEventListener('contextmenu', e => { if (peekable(e.target)) e.preventDefault(); });
})();

// ---------- after each drawing ----------
function zonesAfter() { requestAnimationFrame(pillSync); (self.requestIdleCallback || setTimeout)(ghostWarm, { timeout: 3000 }); }
// Loaded: this file ran to the end.
(self.LOADED ||= []).push('zones.js');
