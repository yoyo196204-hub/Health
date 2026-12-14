'use strict';
// Depth and life: what makes the app feel like one solid, moving thing rather than boxes that swap.
//
// - Shared-element morphs: a tapped ring or card becomes the screen it opens (the Recovery ring the Heart hero, the
//   kcal ring Food's ring, a night its detail sheet, a meal its add page) and back. The browser's View Transitions
//   API does it where it exists (Android WebView and Chrome 111+): one snapshot, taken only for a tap that morphs,
//   never for a swipe. Elsewhere the target is moved from where the source was with a FLIP spring (transform only).
// - Living numbers: a ring's number counts to its new value; a ring that fills shimmers once.
// - The ambient tint: a faint wash of the recovery colour at the top of every screen.
// - Small celebrations: the protein target and the step goal, once a day each, a burst paired with the 'done' haptic.
// - Pull to refresh: the page stretches on a rubber band, a ring fills to the line, and the result ("+1 night ·
//   3 workouts") shows in the indicator itself.
// Everything here waits on motionOK() (the system's reduced-motion setting and the app's own Motion setting), and
// moves only transform and opacity.

// ---------- shared-element morphs ----------
// What a tap on `src` morphs into: `part` is the piece of the source that moves (the ring inside a ring tile), `to`
// the element on the new screen it becomes (the first match). A source inside the sheet never morphs.
const MORPHS = [
  { src: '.trio a[href="#recovery-rec"]', part: '.ring', to: '#view .rhero .ring' },
  { src: '.trio a[href="#food"]', part: '.ring', to: '#view .fsum .ring' },
  { src: '.trio a[href="#recovery-sleep"]', part: '.ring', to: '#view .subnav ~ :is(.card, section)' },
  { src: '[data-act="dayx"]', to: '#sheet .sheet' },
  { src: '.mtile[data-act="addto"]', to: '#addpane, #view .addhead' },
  { src: '.nextcard [data-act="addto"]', up: '.nextcard', to: '#addpane, #view .addhead' },
];
const MORPH = { src: null, t: 0, on: false };
function morphing() { return MORPH.on; }
document.addEventListener('click', e => {
  MORPH.src = null;
  // A held card peeking its sheet (zones.js) moves it with the finger, not with a morph.
  if (!e.target.closest || e.target.closest('#sheet') || e.defaultPrevented || (typeof PEEK !== 'undefined' && PEEK.opening)) return;
  for (const m of MORPHS) {
    const el = e.target.closest(m.src);
    if (!el) continue;
    const from = (m.up && el.closest(m.up)) || (m.part && el.querySelector(m.part)) || el;
    MORPH.src = { el: from, m, t: performance.now() };
    return;
  }
}, true);
// The morph a recent tap asked for, once: anything later (a swipe, a timer) moves the usual way.
function morphTake() {
  const s = MORPH.src;
  MORPH.src = null;
  if (!s || performance.now() - s.t > 600 || !s.el.isConnected || !motionOK() || document.hidden) return null;
  return s;
}
// Runs fn (which draws the new screen) as a morph when a tap asked for one. Returns false when it did not, so the
// caller moves the usual way.
function morphRun(fn) {
  const s = morphTake();
  if (!s) return false;
  const name = 'morph';
  const target = () => { const t = document.querySelector(s.m.to); return t && t.getClientRects().length ? t : null; };
  if (document.startViewTransition) {
    MORPH.on = true;
    s.el.style.viewTransitionName = name;
    let vt;
    try {
      vt = document.startViewTransition(() => {
        if (s.el.isConnected) s.el.style.viewTransitionName = '';
        fn();
        const t = target();
        if (t) { t.style.viewTransitionName = name; MORPH.dest = t; }
        document.documentElement.classList.add('morphing');
      });
    } catch (e) { MORPH.on = false; s.el.style.viewTransitionName = ''; fn(); return true; }
    const done = () => {
      MORPH.on = false;
      document.documentElement.classList.remove('morphing');
      if (MORPH.dest) MORPH.dest.style.viewTransitionName = '';
      if (s.el.isConnected) s.el.style.viewTransitionName = '';
      MORPH.dest = null;
    };
    vt.finished.then(done, done);
    return true;
  }
  // FLIP: draw the new screen, then move its target from where the source was, on a spring.
  const a = s.el.getBoundingClientRect();
  MORPH.on = true;
  try { fn(); } finally { MORPH.on = false; }
  const t = target();
  if (!t?.animate) { fresh('fwd'); return true; }
  const b = t.getBoundingClientRect(), sx = a.width / Math.max(1, b.width), sy = a.height / Math.max(1, b.height);
  const ease = getComputedStyle(document.documentElement).getPropertyValue('--spring').trim() || 'cubic-bezier(.3, 1.35, .5, 1)';
  t.animate([{ transformOrigin: '0 0', transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${sx}, ${sy})`, opacity: 0.6 },
    { transformOrigin: '0 0', transform: 'none', opacity: 1 }], { duration: 480, easing: ease });
  fresh('fwd');
  return true;
}

// ---------- living numbers ----------
// A ring's middle number counts from what it showed last to what it shows now (only on a change, never from zero on
// first sight, so moving between tabs stays calm). Only the number's own text node changes.
const NUM = { last: {}, full: {}, anim: new WeakMap() };
const NUMRE = /^-?\d{1,3}(,\d{3})*(\.\d+)?$|^-?\d+(\.\d+)?$/;
function countUp(node, from, to, dec, commas) {
  const f = new Intl.NumberFormat('en', { minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: commas });
  const t0 = performance.now(), D = 720, id = {};
  NUM.anim.set(node, id);
  const step = now => {
    if (NUM.anim.get(node) !== id || !node.isConnected) return;
    MOVE.t = performance.now();
    const k = Math.min(1, (now - t0) / D), e = 1 - Math.pow(1 - k, 4);
    node.nodeValue = f.format(from + (to - from) * e);
    if (k < 1) requestAnimationFrame(step);
  };
  node.nodeValue = f.format(from);
  requestAnimationFrame(step);
}
function liveNumbers() {
  const ok = motionOK();
  for (const ring of document.querySelectorAll('#view [data-ring], #sheet [data-ring]')) {
    const key = ring.dataset.ring, b = ring.querySelector(':scope > div > b.num');
    const node = b?.firstChild;
    if (node && node.nodeType === 3 && !b.hasAttribute('data-to')) {
      const txt = node.nodeValue.trim();
      if (NUMRE.test(txt)) {
        const v = +txt.replace(/,/g, ''), was = NUM.last[key];
        NUM.last[key] = v;
        if (ok && was != null && was !== v && NUM.anim.get(node) == null) countUp(node, was, v, (txt.split('.')[1] || '').length, txt.includes(',') || Math.abs(v) >= 10000);
      }
    }
    // A ring that is (or has just become) full shimmers once: once a session, or again when it fills anew.
    const fg = ring.querySelector('circle.fg:not(.fg2)'), full = !!fg && +fg.dataset.dash >= 99.5 && !ring.querySelector('.fg2');
    ring.classList.toggle('full', full);
    if (full && !NUM.full[key] && ok) {
      ring.classList.remove('shine'); void ring.offsetWidth; ring.classList.add('shine');
      setTimeout(() => ring.classList.remove('shine'), 1900);
    }
    NUM.full[key] = full;
  }
}

// ---------- the ambient tint ----------
// The recovery colour, very faint, behind the top of every screen: the day's state is felt before it is read.
const AMB = { gen: -1, c: '' };
function ambient() {
  if (AMB.gen === memo.gen) return;
  AMB.gen = memo.gen;
  let c = '';
  try { const lv = recoveryScore(todayKey()).level; c = lv && lv !== 'unknown' ? ZONE[lv]?.[1] || '' : ''; } catch (e) { c = ''; }
  if (c === AMB.c) return;
  AMB.c = c;
  const r = document.documentElement;
  if (c) r.style.setProperty('--amb', c); else r.style.removeProperty('--amb');
  r.classList.toggle('amb', !!c);
}

// ---------- small celebrations ----------
// The protein target of the week's first day it is met (milestones() in view-food.js calls in), a weekly goal kept
// (toys.js), and the step goal (seen here, when a sync carries the day's steps over it: toast and haptic only). A burst of the domain's colour from where the number is, with the 'done'
// haptic and its sound, nothing that stays on screen.
const CELE = { steps: undefined };
function celebrated(kind) {
  try {
    const c = JSON.parse(localStorage.getItem('health.cele') || '{}'), k = todayKey();
    if (c.d === k && c.k?.includes(kind)) return true;
    localStorage.setItem('health.cele', JSON.stringify({ d: k, k: c.d === k ? [...(c.k || []), kind] : [kind] }));
  } catch (e) { /* no storage: it may show twice, nothing worse */ }
  return false;
}
// Confetti is for the rare (play.js): the first protein target of a week and a weekly goal kept. The daily step goal
// keeps its toast and its haptic, with no burst, so confetti still means something when it comes. `force`: already
// checked once for its own period (the week), not once for the day.
function celebrate(kind, force = false) {
  if (!force && celebrated(kind)) return;
  const spots = { protein: ['.mac[style*="--pro"]', '#foot', '#fuel'], week: ['.wkrv', '#fuel'] }[kind] || [];
  const c = kind === 'protein' ? 'var(--pro)' : kind === 'week' ? 'var(--good)' : 'var(--move)';
  if (kind === 'steps') { buzz('done'); toast(`Step goal reached: ${fmt(S.steps[todayKey()] || 0)}`, 2600); return; }
  if (!motionOK()) return;
  const at = spots.map(s => document.querySelector(s)).find(el => el && el.getClientRects().length);
  const r = at?.getBoundingClientRect(), x = r ? r.left + r.width / 2 : innerWidth / 2, y = r ? r.top + Math.min(r.height / 2, 60) : innerHeight * 0.3;
  const box = document.createElement('div');
  box.className = 'burst'; box.setAttribute('aria-hidden', 'true');
  box.style.cssText = `left:${x.toFixed(0)}px;top:${y.toFixed(0)}px;--c:${c}`;
  for (let i = 0; i < 14; i++) {
    const d = document.createElement('i'), a = i / 14 * Math.PI * 2 + Math.random() * 0.4, R = 38 + Math.random() * 34, s = 0.6 + Math.random() * 0.7;
    if (i % 3 === 0) d.className = 'alt';
    box.appendChild(d);
    d.animate([{ transform: 'translate(-50%, -50%) scale(0.2)', opacity: 1 },
      { transform: `translate(calc(-50% + ${(Math.cos(a) * R).toFixed(1)}px), calc(-50% + ${(Math.sin(a) * R).toFixed(1)}px)) scale(${s.toFixed(2)})`, opacity: 1, offset: 0.55 },
      { transform: `translate(calc(-50% + ${(Math.cos(a) * R * 1.25).toFixed(1)}px), calc(-50% + ${(Math.sin(a) * R * 1.25 + 14).toFixed(1)}px)) scale(0)`, opacity: 0 }],
      { duration: 820 + Math.random() * 200, easing: 'cubic-bezier(.2, .8, .3, 1)', fill: 'forwards' });
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 1200);
  at?.animate?.([{ transform: 'scale(1)' }, { transform: 'scale(1.06)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: 520, easing: 'cubic-bezier(.3, 1.4, .5, 1)' });
}
function stepsWatch() {
  const k = todayKey(), st = S.steps[k] ?? 0, goal = targets().stepGoal, was = CELE.steps;
  CELE.steps = { k, st };
  if (was && was.k === k && was.st < goal && st >= goal && goal > 0) celebrate('steps');
}

// ---------- pull to refresh: what came in ----------
// The counts that changed since the pull began, short enough for the indicator: "+1 night · 3 workouts".
function refreshShort(a, b) {
  const d = k => b[k] - a[k];
  const parts = [d('nights') > 0 && plural(d('nights'), 'night'), d('workouts') > 0 && plural(d('workouts'), 'workout'),
    d('lifts') > 0 && plural(d('lifts'), 'session'), d('weights') > 0 && plural(d('weights'), 'weigh-in'), d('steps') > 0 && plural(d('steps'), 'day') + ' of steps'].filter(Boolean);
  return parts.length ? `+${parts.slice(0, 3).join(' · ')}` : 'Up to date';
}
// The indicator turns into a pill with the result, holds it a moment, then the page springs back up.
function ptrDone(text, ok) {
  const p = $('#ptr'), v = $('#view');
  if (!p) return false;
  const b = p.querySelector('b');
  if (b) b.textContent = text;
  p.classList.remove('spin'); p.classList.toggle('bad', !ok); p.classList.add('said');
  clearTimeout(ptrDone.t);
  ptrDone.t = setTimeout(() => { p.classList.remove('said', 'bad'); ptrSpin(false); if (v) { v.style.transition = ''; v.style.transform = ''; } }, 1700);
  return true;
}

// ---------- after each drawing ----------
// The numbers move with the drawing; the tint and the step check (which may work out the recovery score on a screen
// that did not need it) wait for an idle moment, so they never add to the time a screen takes to appear.
function depthAfter() {
  try { liveNumbers(); } catch (e) { logError(e, 'depth'); }
  if (depthAfter.q) return;
  depthAfter.q = true;
  (self.requestIdleCallback || setTimeout)(() => {
    depthAfter.q = false;
    try { ambient(); stepsWatch(); } catch (e) { logError(e, 'depth'); }
  }, { timeout: 1200 });
}

// Loaded: this file ran to the end.
(self.LOADED ||= []).push('depth.js');
