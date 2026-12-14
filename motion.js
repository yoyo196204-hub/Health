'use strict';
// Physics for everything a finger moves. Each moved thing is a mass on a spring: it follows the finger 1:1, and on
// release it carries the finger's velocity into a spring (toward rest, or toward gone), so a flick travels, a slow
// drag settles back, and nothing just snaps. The same springs, sampled into CSS linear() easings, drive every CSS
// transition in the app, so taps and drags move with one physics.
//
// What it adds:
// - Sheets: drag down from anywhere on the sheet (not only the handle); once its content is scrolled to the top the
//   same finger pulls the sheet. The page behind recedes (smaller, dimmer, rounded) as the sheet rises, and comes
//   forward as you pull it down, so a sheet is a layer above the page, not a box drawn on it.
// - Banners, callouts and anything marked data-fling: fling sideways to dismiss. They tilt with the drag like a card
//   held at the bottom, fly off with the flick's speed, and the space they leave closes up.
// - The insight card on Today is a deck: fling it for the next thing your data says.
// - The toast: fling it sideways or down.

// ---------- springs ----------
// Three weights, defined here once and used for everything that moves: light for chips, pills and the tab bar's
// indicator (quick, a little bounce), medium for cards and rows, heavy for sheets and whole pages (slower, almost no
// overshoot, as something with more mass). k is stiffness, c damping (mass 1); zeta is their damping ratio, which
// also shapes the CSS easings below, so a CSS transition and a JS spring of the same weight move alike.
// Leaving is the same spring, stiffer (springRun's out): the same damping ratio, so the same character and no new
// overshoot, moving sqrt(OUT) times faster. Everything that goes away uses it: arriving and leaving are one motion at two speeds.
const OUT = 2.2;
const SPRING = { light: { k: 900, c: 42 }, medium: { k: 450, c: 34 }, heavy: { k: 260, c: 31 } };
for (const w of Object.values(SPRING)) w.zeta = w.c / (2 * Math.sqrt(w.k));
// A damped spring integrated in small fixed steps. Give it a weight (w), or k and c. v in units per second.
// Anything it moves can be caught: stop() leaves it where it is, so a finger landing on it holds it there.
function springRun({ from, to, v = 0, w, k, c, out, onUpdate, onDone, eps = 0.25 }) {
  const W = SPRING[w] || SPRING.medium;
  k ??= W.k; c ??= W.c;
  if (out) { k *= OUT; c *= Math.sqrt(OUT); }   // leaving: the same spring, stiffer
  let x = from, vel = v, last = performance.now(), id = 0, stopped = false;
  if (!motionOK()) { onUpdate(to); onDone?.(); return { stop() {}, at: () => to }; }
  const step = now => {
    if (stopped) return;
    MOVE.t = performance.now();
    let dt = Math.min(0.064, (now - last) / 1000); last = now;
    while (dt > 0) { const h = Math.min(dt, 1 / 240); vel += (-k * (x - to) - c * vel) * h; x += vel * h; dt -= h; }
    if (Math.abs(x - to) < eps && Math.abs(vel) < eps * 10) { x = to; onUpdate(to); onDone?.(); return; }
    onUpdate(x); id = requestAnimationFrame(step);
  };
  id = requestAnimationFrame(step);
  return { stop() { stopped = true; cancelAnimationFrame(id); }, at: () => x, v: () => vel };
}
// Where a flick would carry something if nothing stopped it (the iOS projection, deceleration 0.998 per ms).
function project(v, d = 0.998) { return (v / 1000) * d / (1 - d); }
// Past a limit, a drag gives less and less: the resistance of a rubber band.
function rubber(x, dim = 400, k = 0.55) { return (1 - 1 / (x * k / dim + 1)) * dim; }
// Finger velocity in px/s over the last 80 ms.
function tracker() {
  const pts = [];
  return {
    add(x, y) { const t = performance.now(); pts.push([t, x, y]); while (pts.length > 2 && t - pts[0][0] > 80) pts.shift(); },
    // A finger that rested before it lifted carries nothing: the last move must be recent, or the speed is zero.
    v() { if (pts.length < 2 || performance.now() - pts[pts.length - 1][0] > 90) return [0, 0]; const a = pts[0], b = pts[pts.length - 1], dt = Math.max(1, b[0] - a[0]) / 1000; return [(b[1] - a[1]) / dt, (b[2] - a[2]) / dt]; },
  };
}
// A spring sampled into a CSS linear() easing, so CSS transitions move like the JS springs. zeta is the damping
// ratio: under 1 overshoots a little, as a real thing with mass does.
function springEasing(zeta, steps = 48) {
  const w = 2 * Math.PI / 0.62, wd = w * Math.sqrt(Math.max(1e-4, 1 - zeta * zeta)), T = 5.2 / (zeta * w), pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps * T;
    pts.push(zeta < 1 ? 1 - Math.exp(-zeta * w * t) * (Math.cos(wd * t) + zeta * w / wd * Math.sin(wd * t)) : 1 - Math.exp(-w * t) * (1 + w * t));
  }
  pts[pts.length - 1] = 1;
  return `linear(${pts.map(p => +p.toFixed(4)).join(', ')})`;
}

// One dismiss rule for everything a finger throws away (a sheet, a side panel, a card, the toast): let go with the
// thing past 45% of its size once its momentum is added (project), or flick it faster than DISMISS.v px/s. The detent
// buzzes at exactly the 45% mark, so the haptic says what letting go would do.
const DISMISS = { frac: 0.45, v: 1000 };
function dismissed(pos, v, size) { return pos + project(v) > size * DISMISS.frac || v > DISMISS.v; }
function armedAt(pos, size) { return pos > size * DISMISS.frac; }
(() => {
  try {
    if (!CSS.supports('transition-timing-function', 'linear(0, 1)')) return;
    const r = document.documentElement.style;
    // The CSS names, by weight (--spring, --snap and --glide are aliases of them in styles.css).
    r.setProperty('--spring-light', springEasing(SPRING.light.zeta * 0.85));
    r.setProperty('--spring-medium', springEasing(SPRING.medium.zeta * 0.85));
    r.setProperty('--spring-heavy', springEasing(SPRING.heavy.zeta));
    // A ring filling: a looser spring, so it sloshes past its mark and settles like liquid (depth.css).
    r.setProperty('--liquid', springEasing(0.42));
  } catch (e) { /* the cubic-bezier fallbacks in styles.css stay */ }
})();

// ---------- lists that move ----------
// FLIP for anything that changes place in a list (a row removed, a card inserted, a day turned): the new layout is
// drawn at once, then each item that moved is put back where it was (the `translate` property, so a swipe's own
// transform is untouched) and let go on a medium spring. An item already moving is measured where it is on screen, so a
// second change in the middle of the first carries on from the position and speed it had: nothing snaps.
const FLIPSEL = '.mlist > li, .nextcard, :scope > .card, :scope > section, :scope > .block, .due';
function flipRead(root) {
  if (!root || !motionOK() || document.hidden) return null;
  const els = root.querySelectorAll(FLIPSEL), m = new Map();
  if (els.length > 80) return null;
  for (const el of els) if (!el.classList.contains('swiping') && !el.closest('.flinging')) m.set(el, el.getBoundingClientRect().top);
  return m;
}
function flipPlay(m) {
  if (!m) return;
  for (const [el, top0] of m) {
    if (!el.isConnected || el.style.display === 'none') continue;
    const dy = top0 - el.getBoundingClientRect().top;
    if (Math.abs(dy) < 1.5 || Math.abs(dy) > innerHeight * 1.5) continue;
    const cur = el._flip, off = (cur ? cur.at() : 0) + dy, v = cur?.v ? cur.v() : 0;
    cur?.stop();
    el.style.translate = `0 ${off.toFixed(1)}px`;
    el._flip = springRun({ from: off, to: 0, v, w: 'medium', eps: 0.4,
      onUpdate: x => { el.style.translate = Math.abs(x) > 0.1 ? `0 ${x.toFixed(1)}px` : ''; },
      onDone: () => { el._flip = null; el.style.translate = ''; } });
  }
}
// Change the page with fn and let whatever moved glide. root is where to look (the view by default).
function flipRun(fn, root = document.getElementById('view')) { const m = flipRead(root); fn(); flipPlay(m); }

// ---------- where a sheet comes from ----------
// A sheet opened by a tap on a card or tile (and not morphed out of it, depth.js) grows from that card: it starts
// at the card's size, centred on it, and springs to its place. gx, gy and gs are the offset and scale it starts from.
const TAP = { r: null, t: 0 };
document.addEventListener('click', e => {
  const el = e.target.closest?.('.card.tap, .tile, .ds, .mtile, .navrow, .wvrow, [data-why], .qa');
  TAP.r = el && !el.closest('#sheet') ? el.getBoundingClientRect() : null; TAP.t = performance.now();
}, true);
function sheetOrigin(sh) {
  const o = TAP.r;
  if (!o || performance.now() - TAP.t > 600 || !o.width) return;
  const r = sh.getBoundingClientRect();
  sh.style.setProperty('--gx', `${(o.left + o.width / 2 - (r.left + r.width / 2)).toFixed(0)}px`);
  sh.style.setProperty('--gy', `${(o.top + o.height / 2 - (r.top + r.height / 2)).toFixed(0)}px`);
  sh.style.setProperty('--gs', clamp(o.width / r.width, 0.35, 0.92).toFixed(2));
  sh.classList.add('grow'); TAP.r = null;
}

// ---------- the sheet as a layer ----------
// How far the top sheet is open (0 to 1) is written straight onto the few things that show it: the page behind
// recedes (a little smaller and lower) and the scrim darkens. Only transform and opacity change, on those elements
// alone, so a drag never makes the browser restyle or repaint the page: it stays at the screen's refresh rate.
// While a finger holds the sheet they follow the finger; otherwise CSS eases them.
let liftP = 0;
function liftTo(p, live) {
  const b = document.body, v = document.getElementById('view'), scrim = document.querySelector('#sheet .scrim');
  p = clamp(p, 0, 1); liftP = p;
  b.classList.toggle('lifting', !!live);
  const page = v && !b.classList.contains('adding') && !b.classList.contains('setting');
  if (page) {
    // The page shrinks toward the middle of what is on screen, not toward the middle of the whole long page.
    if (!live || !v.style.transformOrigin) v.style.transformOrigin = `50% ${Math.round(scrollY + innerHeight / 2)}px`;
    v.style.transform = p > 0.001 ? `translate3d(0, ${(p * 10).toFixed(1)}px, 0) scale(${(1 - p * 0.05).toFixed(4)})` : '';
    if (p <= 0.001 && !live) v.style.transformOrigin = '';
  }
  if (scrim) scrim.style.opacity = live ? p.toFixed(3) : '';
}
// The sheet slides in on a spring when it first appears (feel.js sheetEntered adds .enter) and the page recedes.
function sheetLift() {
  const open = document.body.classList.contains('sheet-open');
  if (document.body.classList.contains('lifting')) return;
  if (open || liftP) liftTo(open ? 1 : 0, false);
}

// Where the sheet is (px below its resting place) and the spring moving it, if any. A spring on a sheet is heavy.
function sheetMove(sh, x, h = sh._h || sh.offsetHeight) {
  sh._off = x; sh.style.transition = 'none';
  sh.style.transform = Math.abs(x) > 0.1 ? `translate3d(0, ${x.toFixed(1)}px, 0)` : '';
  liftTo(1 - Math.max(0, x) / h, true);
}
// Away: down off the screen, then whatever closes it. Home: back up to rest. Either can be caught on the way.
function sheetAway(sh, v = 0, then) {
  const h = sh._h || sh.offsetHeight;
  sh._anim?.stop();
  sh._anim = springRun({ from: sh._off || 0, to: h + 40, v: Math.max(v, 600), w: 'heavy', out: true, eps: 2,
    onUpdate: x => sheetMove(sh, x, h),
    onDone: () => { sh._anim = null; sh._gone = true; sh.style.transition = ''; document.body.classList.remove('lifting'); liftTo(0, false); (then || (sh._leaving ? () => leaveEnd(sh) : sheetShut))(); } });
}
function sheetHome(sh, v = 0) {
  const h = sh._h || sh.offsetHeight;
  sh._anim?.stop();
  sh._anim = springRun({ from: sh._off || 0, to: 0, v, w: 'heavy',
    onUpdate: x => sheetMove(sh, x, h),
    onDone: () => { sh._anim = null; sh._off = 0; sh.style.transform = ''; requestAnimationFrame(() => { if (!sh._anim) sh.style.transition = ''; }); document.body.classList.remove('lifting'); liftTo(1, false); } });
}
function sheetShut() { pop ? closePop() : overlay?.type === 'why' ? goBack() : closeSheet(); }
// ---------- a sheet that has been closed leaves the way a dragged one does ----------
// However a sheet is closed (its X, Done, a tap on the dimmed page, Escape, the phone's back gesture) the app has
// already forgotten it by the time the page is redrawn; the drawn sheet is kept for the length of its exit and slides
// down on the leaving spring, the page behind coming forward with it. It is a ghost: nothing in it can be tapped, but a
// finger landing on it catches it where it is, as it would a sheet being dragged, and carries it on from there.
function leaveSheet() {
  const box = document.getElementById('sheet'), sh = box?.querySelector('.sheet');
  if (!sh || sh._leaving) return !!sh;
  if (sh._gone) return false;   // already carried off by a finger: it only has to be taken out
  if (!motionOK() || document.hidden || document.body.classList.contains('docked') || sh.classList.contains('peek') || document.body.classList.contains('lifting')) return false;
  sh._leaving = true; sh._h = sh.offsetHeight; sh.classList.remove('enter'); sh.classList.add('leaving'); sh.setAttribute('aria-hidden', 'true');
  box.querySelector('.scrim')?.removeAttribute('data-act'); box.classList.add('leaving');
  sheetAway(sh, 0);
  return true;
}
function leaveEnd(sh) {
  const box = document.getElementById('sheet');
  if (!sh._leaving || !box || sh.parentNode !== box) return;
  box.innerHTML = ''; box.classList.remove('leaving'); popKey = '';
  document.body.classList.remove('sheet-open', 'lifting'); document.documentElement.classList.remove('sheet-up');
  liftTo(0, false);
  // The phone's own Today and tab bar wait under a sheet: they come back only once the shell hears it has gone.
  if (typeof shellPush === 'function') shellPush();
}
// A sheet opened while another is still leaving starts from where that one is (and its speed), so nothing jumps.
let sheetTake = null;
function sheetTakeBefore() {
  const sh = document.querySelector('#sheet .sheet');
  if (!sh?._leaving) return;
  sheetTake = { off: sh._off || 0, v: sh._anim?.v?.() || 0 };
  sh._anim?.stop(); sh._anim = null; document.getElementById('sheet').innerHTML = ''; document.getElementById('sheet').classList.remove('leaving');
  document.body.classList.remove('lifting');
}
function sheetTakeAfter() {
  const t = sheetTake; sheetTake = null;
  const sh = document.querySelector('#sheet .sheet');
  if (!t || !sh || t.off < 6 || !motionOK()) return;
  sh.classList.remove('enter'); sh._h = sh.offsetHeight;
  sheetMove(sh, t.off, sh._h); sheetHome(sh, t.v); sheetGuard();
}
// Turning the phone: what was measured for a sheet is measured again the next time it is needed.
addEventListener('resize', () => { const sh = document.querySelector('#sheet .sheet'); if (sh && !sh._anim) sh._h = 0; });
// The window changed under the page (turned, split, made a pop-up window) or the app went away and came back: a gesture
// can have lost its finger's end there, and an animation its frames. Whatever was left part way is put where it
// belongs: a peek goes back down, a sheet stopped part way returns to rest, one that was leaving is taken out, and
// the page comes forward when no sheet is left over it.
function sheetSettle() {
  if (typeof PEEK !== 'undefined') PEEK.cancel?.();
  const sh = document.querySelector('#sheet .sheet');
  if (!sh) {
    document.body.classList.remove('sheet-open', 'lifting'); document.documentElement.classList.remove('sheet-up');
    liftTo(0, false);
    return;
  }
  sh._h = 0;
  if (sh._leaving) { if (!sh._anim) leaveEnd(sh); return; }
  if (sh._anim || sh._gone) return;
  sh.classList.remove('peek');
  if (Math.abs(sh._off || 0) > 1) sheetHome(sh); else document.body.classList.remove('lifting');
}
// A sheet still part way well after its rise or its spring should have ended (frames that stopped coming) is put where
// it belongs, and the error log says what was left, so a sheet can never stay stuck and a stall is seen, not guessed at.
// A sheet a finger holds, one leaving, a peek and a hidden page are left alone.
const SHEET_GUARD_MS = 1500;
function sheetGuard() {
  clearTimeout(sheetGuard.t);
  sheetGuard.t = setTimeout(() => {
    const sh = document.querySelector('#sheet .sheet');
    if (!sh || sh._leaving || sh._gone || sh.classList.contains('peek') || document.hidden) return;
    const rise = (sh.getAnimations?.() || []).filter(a => a.playState !== 'finished');
    const spring = !!sh._anim && performance.now() - MOVE.t > 500;
    if (!rise.length && !spring) return;
    logError(new Error(`A sheet stopped part way and was put in place (${rise.length ? 'its rise was still running' : 'its spring had no frames'})`), 'sheet:guard');
    rise.forEach(a => { try { a.finish(); } catch (e) { a.cancel(); } });
    sh.classList.remove('enter', 'grow');
    if (spring) { sh._anim.stop(); sh._anim = null; sh._off = 0; sh.style.transform = ''; sh.style.transition = ''; }
    document.body.classList.remove('lifting'); liftTo(1, false);
  }, SHEET_GUARD_MS);
}
let settleW = innerWidth, settleT = 0;
addEventListener('resize', () => {
  // The keyboard changes only the height; a width that changes is a new window.
  if (Math.abs(innerWidth - settleW) < 40) return;
  settleW = innerWidth; clearTimeout(settleT); settleT = setTimeout(sheetSettle, 120);
});
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (typeof PEEK !== 'undefined') PEEK.cancel?.(); } else sheetSettle(); });
addEventListener('pageshow', sheetSettle);
(() => {
  let g = null;
  const NOT = 'input, textarea, select, [data-scrub], svg.rd, .chips, .seg.scroll, .wave, .trace, .bx, .orb, .scrub, .dial, canvas';
  document.addEventListener('touchstart', e => {
    g = null;
    const sh = e.target.closest('#sheet .sheet');
    // A side panel on a tablet closes sideways instead (wide.js); a peek is held by its own finger (zones.js).
    if (!sh || e.touches.length !== 1 || document.body.classList.contains('docked') || sh.classList.contains('peek')) return;
    const t = e.touches[0];
    // Caught on its way home or away: it stops under the finger, and the finger has it from there.
    const caught = !!sh._anim && Math.abs(sh._off || 0) > 1;
    sh._anim?.stop(); sh._anim = null;
    if (!caught && e.target.closest(NOT)) return;
    sh._h = sh.offsetHeight;
    g = { sh, x0: t.clientX, y0: t.clientY, base: caught ? t.clientY - sh._off : null, lastY: t.clientY, off: caught ? sh._off : 0, tr: tracker(), h: sh._h };
    if (caught) { sh.style.transition = 'none'; buzz('press'); }
    g.tr.add(t.clientX, t.clientY);
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (!g) return;
    const t = e.touches[0], down = t.clientY > g.lastY;
    g.tr.add(t.clientX, t.clientY);
    if (g.base == null) {
      // Sideways first: leave it to whatever scrolls sideways inside the sheet.
      if (Math.abs(t.clientX - g.x0) > 12 && Math.abs(t.clientX - g.x0) > Math.abs(t.clientY - g.y0)) { g = null; return; }
      // The content scrolls until it is at its top; from there, the same downward finger takes the sheet.
      if (down && g.sh.scrollTop <= 0 && t.clientY - g.y0 > 4) g.base = t.clientY;
      g.lastY = t.clientY;
      return;
    }
    e.preventDefault();
    const d = t.clientY - g.base;
    // Down follows the finger; up past where it sits stretches a little and resists.
    g.off = d >= 0 ? d : -rubber(-d, 120);
    g.sh.style.transition = 'none';
    sheetMove(g.sh, g.off, g.h);
    const armed = armedAt(g.off, g.h);
    if (armed !== !!g.armed) { g.armed = armed; buzz('detent'); }
    g.lastY = t.clientY;
  }, { passive: false });
  const end = () => {
    if (!g) return;
    const { sh } = g;
    if (g.base == null) { g = null; return; }
    const v = g.tr.v()[1];
    if (sh._leaving || dismissed(g.off, v, g.h)) { buzz('swipe'); sheetAway(sh, v); } else sheetHome(sh, v);
    g = null;
  };
  document.addEventListener('touchend', end); document.addEventListener('touchcancel', end);
  // A mouse can drag the handle.
  let m = null;
  document.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'mouse') return;
    const sh = e.target.closest('#sheet .sheet');
    if (!sh || !e.target.closest('.grab, .sheet > .eyebrow, .sheet > h1')) return;
    m = { sh, y0: e.clientY, tr: tracker(), h: sh.offsetHeight }; m.tr.add(e.clientX, e.clientY);
  });
  document.addEventListener('pointermove', e => {
    if (!m) return;
    m.tr.add(e.clientX, e.clientY); m.off = Math.max(0, e.clientY - m.y0);
    m.sh.style.transition = 'none'; sheetMove(m.sh, m.off, m.h);
  });
  document.addEventListener('pointerup', () => {
    if (!m) return;
    const v = m.tr.v()[1]; m.sh._off = m.off; m.sh._h = m.h;
    (dismissed(m.off, v, m.h) ? sheetAway : sheetHome)(m.sh, v); m = null;
  });
})();
// What closes a sheet that is neither a pop nor an address: an import or openGym confirmation.
function closeSheet() { if (pending) { pending = null; render(); } else goBack(); }

// ---------- fling to dismiss ----------
// Anything dismissable: a .callout or .banner with its own close button, or anything marked data-fling (whose value
// is what to do). It moves with the finger sideways, turning a little about a point below it, as a card held at its
// bottom edge does; let go past half its width, or flick it, and it flies off at the flick's speed while the space
// it leaves closes; otherwise it springs back, overshooting a touch.
const FLING = {};      // what a fling on [data-fling] does, filled in by each screen
(() => {
  let g = null;
  const SEL = '[data-fling], .callout:has(> .x), .banner:has([data-dismiss]), #toast.show';
  const NOT = 'input, textarea, select, [data-scrub], svg.rd, .chips, .seg, .wave, .trace, .bx, .dial';
  // w: the card's width, read once when the finger lands, so moving it never asks the browser to lay out the page.
  const place = (el, x, y = 0, w = el._w || 300) => {
    el._x = x; el._y = y;
    const rot = x / w * 7, o = 1 - Math.min(0.6, Math.abs(x) / w * 0.6 + Math.max(0, y) / 300);
    el.style.transform = el.id === 'toast' ? `translate(calc(-50% + ${x.toFixed(1)}px), ${y.toFixed(1)}px)` : `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${rot.toFixed(2)}deg)`;
    el.style.opacity = o.toFixed(3);
  };
  const done = el => {
    if (el.id === 'toast') { el.classList.remove('show'); toastFn = null; el.style.transform = el.style.opacity = ''; return; }
    // A deck keeps its place: the next card takes it.
    const f = FLING[el.dataset.fling];
    if (f?.stay) { el.style.transform = el.style.opacity = el.style.transition = ''; return f(el); }
    // The space closes: the card leaves the layout at once and everything below glides up into its place (FLIP,
    // transform only), while its action runs, so a dismissal never animates height, margin or padding.
    flipRun(() => { el.style.display = 'none'; });
    const act = el.dataset.fling;
    if (act && FLING[act]) return FLING[act](el);
    (el.querySelector(':scope > .x, [data-dismiss]'))?.click();
    setTimeout(() => { if (el.isConnected) { el.style.display = ''; el.style.transform = el.style.opacity = el.style.transition = ''; } }, 700);
  };
  document.addEventListener('touchstart', e => {
    g = null;
    if (e.touches.length !== 1) return;
    const el = e.target.closest(SEL);
    if (!el || e.target.closest(NOT) || pagerBusy()) return;
    const t = e.touches[0];
    // Caught in flight (flying off, or springing home): it stops under the finger, which has it from there.
    const caught = !!el._anim && Math.abs(el._x || 0) > 1;
    el._anim?.stop(); el._anim = null;
    if (!caught) el._w = el.offsetWidth || 300;
    g = { el, x0: t.clientX - (caught ? el._x : 0), y0: t.clientY, tr: tracker(), x: caught ? el._x : 0, y: 0, toast: el.id === 'toast', w: el._w || 300, axis: caught ? 'x' : null };
    if (caught) { el.style.transition = 'none'; el.classList.add('flinging'); buzz('press'); }
    g.tr.add(t.clientX, t.clientY);
    if (g.toast) clearTimeout(toast.t);
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (!g) return;
    const t = e.touches[0], dx = t.clientX - g.x0, dy = t.clientY - g.y0;
    g.tr.add(t.clientX, t.clientY);
    if (!g.axis) {
      if (Math.hypot(dx, dy) < 8) return;
      g.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : g.toast && dy > 0 ? 'y' : null;
      if (!g.axis) { g = null; return; }
      g.el.style.transition = 'none'; g.el.classList.remove('pressed'); g.el.classList.add('flinging');
    }
    e.preventDefault();
    g.x = g.axis === 'x' ? dx : 0; g.y = g.axis === 'y' ? Math.max(-rubber(-Math.min(0, dy), 60), dy) : 0;
    place(g.el, g.x, g.y);
    const armed = armedAt(Math.abs(g.x), g.w) || armedAt(g.y, 155);
    if (armed !== !!g.armed) { g.armed = armed; buzz('detent'); }
  }, { passive: false });
  const end = () => {
    if (!g) return;
    const s = g; g = null;
    if (!s.axis) { if (s.toast) toast.t = setTimeout(() => s.el.classList.remove('show'), 1800); return; }
    const [vx, vy] = s.tr.v(), w = s.w, el = s.el;
    const goX = s.axis === 'x' && dismissed(Math.abs(s.x), Math.sign(s.x || vx) * vx, w), goY = s.axis === 'y' && dismissed(s.y, vy, 155);
    el.classList.remove('flinging');
    if (goX || goY) {
      buzz('swipe');
      const dir = goX ? Math.sign(s.x + project(vx)) || 1 : 0, toX = dir * (innerWidth + w) * 0.9;
      el._anim = springRun({ from: goX ? s.x : s.y, to: goX ? toX : 200, v: goX ? vx : vy, w: 'medium', out: true, eps: 4,
        onUpdate: p => goX ? place(el, p, 0) : place(el, 0, p), onDone: () => { el._anim = null; el._x = 0; done(el); } });
    } else {
      const ax = s.axis === 'x';
      el._anim = springRun({ from: ax ? s.x : s.y, to: 0, v: ax ? vx : vy, w: 'medium',
        onUpdate: p => ax ? place(el, p, 0) : place(el, 0, p),
        onDone: () => { el._anim = null; el._x = 0; el.style.transform = el.style.opacity = el.style.transition = ''; if (s.toast) toast.t = setTimeout(() => el.classList.remove('show'), 2200); } });
    }
  };
  document.addEventListener('touchend', end); document.addEventListener('touchcancel', end);
})();

// ---------- a deck ----------
// The insight card on Today holds several things your data says. Fling it and the next one comes up from behind.
let deckI = null;
FLING.deck = () => { deckI = (deckI ?? 0) + 1; buzz('tick'); renderView(); };
FLING.deck.stay = true;

// ---------- pressing ----------
// Every tappable thing is a soft key: it sinks under the finger and tips toward where it was touched (as the native
// squish in Look.kt does), sinks a little further the longer it is held, and when let go springs back past its rest
// and wobbles to a stop. Small things sink deeper and wobble more; a big card leans a little. It runs on the
// compositor (Web Animations on transform), so the bounce stays smooth while the tap's work redraws the page.
// Held for a moment, letting go clicks back like a real switch. Once the finger travels it is a scroll, a drag or a
// fling, not a press: the key lets go, and anything that moves with the finger is left to its own gesture.
const SQUISH_SEL = 'a[href], button:not(:disabled), [data-act], [data-press], .tile, label.toggle, label.check, .card.tap, .ds, .duo > .card, .meal.card, summary, [role=button], tr.tapr, .chip, .mtile, .stile';
const SQUISH_NOT = 'input, select, textarea, canvas, [data-hold], [data-repeat], [data-scrub], [data-fling], [data-nosquish], .clr, .meal .plus, #fab, .qk-list button, .dial, svg.rd, .sheet .amount, .flinging, .swiping';
// The release spring as a CSS easing, and the time it takes to settle: zeta is its damping, period its natural swing (s).
const SQUISH = { cache: new Map() };
function squishEase(zeta, period) {
  const k = zeta + '|' + period;
  if (!SQUISH.cache.has(k)) {
    const w = 2 * Math.PI / period, wd = w * Math.sqrt(1 - zeta * zeta), T = 4.6 / (zeta * w), pts = [];
    for (let i = 0; i <= 40; i++) { const t = i / 40 * T; pts.push(1 - Math.exp(-zeta * w * t) * (Math.cos(wd * t) + zeta * w / wd * Math.sin(wd * t))); }
    pts[40] = 1;
    SQUISH.cache.set(k, { easing: `linear(${pts.map(p => +p.toFixed(4)).join(', ')})`, ms: Math.round(T * 1000) });
  }
  return SQUISH.cache.get(k);
}
(() => {
  if (typeof Element === 'undefined' || !('animate' in Element.prototype)) return;
  let g = null;
  const pose = (s, ax, ay, deg) => `perspective(700px) rotate3d(${ax.toFixed(3)}, ${ay.toFixed(3)}, 0, ${deg.toFixed(2)}deg) scale(${s.toFixed(4)})`;
  const REST = 'perspective(700px) rotate3d(0, 1, 0, 0deg) scale(1)';
  // Let go: from wherever it is now, a spring to rest that carries on past it. snap: no bounce (a drag took it over).
  const release = (snap) => {
    if (!g) return;
    const { el, a, t0, small } = g; g = null;
    if (!el.isConnected) { a?.cancel(); return; }
    const now = getComputedStyle(el).transform;
    a?.cancel();
    if (snap || now === 'none') return;
    const held = performance.now() - t0;
    if (held > 180) buzz('detent');
    const sp = squishEase(small ? 0.32 : 0.45, small ? 0.3 : 0.38);
    const b = el.animate([{ transform: now }, { transform: REST }], { duration: sp.ms, easing: sp.easing });
    el._sq = b;
    b.onfinish = b.oncancel = () => { if (el._sq === b) el._sq = null; };
  };
  document.addEventListener('pointerdown', e => {
    if (e.button > 0 || g || !motionOK()) return;
    const el = e.target.closest?.(SQUISH_SEL);
    if (!el || e.target.closest(SQUISH_NOT) || el.style.transform) return;
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8 || r.width > innerWidth * 1.05) return;
    // Something placed with its own transform (centred, rotated) keeps it: only a plain scale (a CSS press) is replaced.
    const m = getComputedStyle(el).transform.match(/^matrix\(([^)]+)\)$/);
    if (m) { const [A, B, C, D, E, F] = m[1].split(',').map(Number); if (Math.abs(B) > 1e-3 || Math.abs(C) > 1e-3 || Math.abs(E) > 0.5 || Math.abs(F) > 0.5 || Math.abs(A - D) > 1e-3) return; }
    else if (getComputedStyle(el).transform !== 'none') return;
    el._sq?.cancel();
    const nx = clamp((e.clientX - r.left) / r.width * 2 - 1, -1, 1), ny = clamp((e.clientY - r.top) / r.height * 2 - 1, -1, 1);
    const big = Math.max(r.width, r.height), small = big < 72;
    const sink = small ? 0.9 : big < 200 ? 0.95 : 0.975;
    // Tip toward the finger: about an axis at right angles to where it landed, less for something large.
    const tilt = 6 * clamp(120 / r.width, 0.25, 1) * Math.hypot(nx, ny);
    const len = Math.hypot(nx, ny) || 1, ax = -ny / len, ay = nx / len;
    const down = pose(sink, ax, ay, tilt), deep = pose(sink - (small ? 0.03 : 0.015), ax, ay, tilt * 1.25);
    // Sinks fast, then keeps sinking slowly while held, as a squishy key does.
    const a = el.animate([{ transform: REST, offset: 0 }, { transform: down, offset: 0.12 }, { transform: deep, offset: 1 }],
      { duration: 900, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'forwards' });
    g = { el, a, t0: performance.now(), x0: e.clientX, y0: e.clientY, id: e.pointerId, small };
  }, { passive: true });
  document.addEventListener('pointermove', e => {
    if (!g || e.pointerId !== g.id || Math.hypot(e.clientX - g.x0, e.clientY - g.y0) < 9) return;
    // A drag that moves the thing itself (a swipe row, a fling card) owns its transform: let go at once.
    release(!!g.el.closest('[data-swipe], [data-fling], .swiping, .flinging, .deck'));
  }, { passive: true });
  addEventListener('pointerup', e => { if (g && e.pointerId === g.id) release(false); }, { capture: true, passive: true });
  addEventListener('pointercancel', () => release(!!g?.el.closest('[data-swipe], [data-fling], .swiping, .flinging, .deck')), { capture: true, passive: true });
  addEventListener('scroll', () => { if (g) release(false); }, { capture: true, passive: true });
})();

// ---------- scrolling ----------
// The big title of a tab folds into a small one in a bar that stays at the top, so the page reads as content
// sliding under a fixed lid. The amount is a CSS variable, so the fold follows the finger exactly.
(() => {
  let ticking = false, last = -1, bar = null;
  const upd = () => {
    ticking = false;
    const p = clamp((scrollY - 8) / 56, 0, 1);
    if (!bar || !bar.isConnected) { bar = document.querySelector('#view > .appbar'); last = -1; }
    if (!bar || p === last) return;
    last = p;
    // Only the title bar uses it: set there, nothing else on the page has to be restyled while scrolling.
    bar.style.setProperty('--fold', p.toFixed(3));
  };
  addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(upd); } }, { passive: true });
  self.foldNow = upd;
  upd();
})();
// The tab you are on, tapped again: back to the top, without reaching for it. At the top already, on Food showing
// another day: back to today.
document.addEventListener('click', e => {
  const a = e.target.closest?.('#tabs a');
  if (!a || overlay || pop || a.hash !== '#' + tab) return;
  e.preventDefault();
  if (scrollY > 4) { buzz('tick'); scrollTo({ top: 0, behavior: motionOK() ? 'smooth' : 'auto' }); }
  else if (tab === 'food' && day !== todayKey()) ACT.today();
});
// Loaded: this file ran to the end.
(self.LOADED ||= []).push('motion.js');
