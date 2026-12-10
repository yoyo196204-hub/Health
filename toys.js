'use strict';
// The toys with a job (rules in play.js, looks in play.css). Each replaces something dull or answers a real job, has a
// plain button or key that does the same, follows the motion, haptics and sound settings in You › Feel, moves only
// transform and opacity (the canvases aside), reads no layout while a finger or the phone is moving, and stops when
// the page is hidden:
//   1. the weigh-in dial          a wheel you spin, in place of typing on a keypad
//   2. the liquid kcal ring       the ring on Today holds liquid that follows the tilt of the phone
//   3. the pinch                  two fingers on a logged food change its portion
//   4. protein blocks             logged protein as blocks on Food that drop in and settle
//   5. the completion squash      a finished Due card squashes once, with the done haptic
//   6. the morning orb            a breathing orb, with the strap's heart beat in it
// Milestone confetti (which logs earn it) is decided in play.js and drawn by celebrate() in depth.js.

// ---------- 1. the weigh-in dial ----------
// Markup: a wheel (turned by one transform) of ticks that repeat every notch, so it only ever rotates through one
// notch; the numbers on it are rewritten when a whole notch goes by, which looks like a wheel that turned on.
const DIALX = { g: null };   // the finger holding a dial, if any
// Puts the wheel at position t (ticks, fractional while moving): one transform, and the numbers when a notch changes.
function dialPaint(el, t) {
  const s = el.dataset.s, P = dialPose(s, t), sp = dialSpec(s);
  el._t = t;
  if (el._n !== P.n) {
    el._n = P.n;
    for (const tx of el.querySelectorAll('text')) { const v = dialVal(s, (P.n + +tx.dataset.k) * sp.per); tx.textContent = Number.isInteger(v) ? v : ''; }
  }
  el.firstElementChild.style.transform = `rotate(${P.deg.toFixed(3)}deg)`;
}
// The value changed tick: tell the sheet, the slider's reader, and the hand (a soft tick, firmer at each whole notch).
function dialEmit(el, t) {
  const s = el.dataset.s, i = Math.round(t), was = +el.dataset.t;
  if (i === was) return;
  const C = dialCross(s, was, i);
  el.dataset.t = i;
  const v = dialVal(s, i), unit = s === 'weights' ? 'kg' : 'cm';
  el.setAttribute('aria-valuenow', v); el.setAttribute('aria-valuetext', `${v.toFixed(1)} ${unit}`);
  buzz(C.notches ? 'notch' : 'detent');
  SCRUB[el.dataset.dial]?.(v);
}
function dialHalt(el) { el._anim?.stop(); el._anim = null; cancelAnimationFrame(el._raf); el._raf = 0; el.classList.remove('spin'); }
// To a tick on a spring, with no value emitted (the value was set from outside: a button, or typing).
function dialTo(kind, v) {
  const el = document.querySelector(`.dial[data-dial="${kind}"]`);
  if (!el || DIALX.g?.el === el) return;
  dialHalt(el);
  const to = dialClamp(el.dataset.s, dialIdx(el.dataset.s, v));
  el.dataset.t = to;
  el.setAttribute('aria-valuenow', dialVal(el.dataset.s, to));
  el._anim = springRun({ from: el._t ?? to, to, w: 'medium', eps: 0.02, onUpdate: x => dialPaint(el, x), onDone: () => { el._anim = null; dialPaint(el, to); } });
}
// One tick (or one notch) from a key or a button, a plain way to do what the wheel does.
function dialStep(el, d) {
  const s = el.dataset.s, to = dialClamp(s, Math.round(el._t ?? +el.dataset.t) + d);
  dialHalt(el);
  if (to === Math.round(el._t)) { buzz('warn'); return; }
  el._anim = springRun({ from: el._t, to, w: 'light', eps: 0.02, onUpdate: x => { dialPaint(el, x); }, onDone: () => { el._anim = null; dialPaint(el, to); } });
  dialEmit(el, to);
}
// After a render: every dial on screen is drawn at its value (and the one that was spinning is not carried over).
function dialsAfter() {
  for (const el of document.querySelectorAll('.dial')) { el._n = undefined; dialPaint(el, +el.dataset.t); }
}
(() => {
  const PX = () => dialPx();
  // Comes to rest: onto the nearest tick, on a light spring.
  const settle = el => {
    const to = dialClamp(el.dataset.s, Math.round(el._t));
    el.classList.remove('spin');
    el._anim = springRun({ from: el._t, to, v: 0, w: 'light', eps: 0.02,
      onUpdate: x => { dialPaint(el, x); dialEmit(el, x); }, onDone: () => { el._anim = null; dialPaint(el, to); dialEmit(el, to); } });
  };
  document.addEventListener('pointerdown', e => {
    const el = e.target.closest?.('.dial');
    if (!el || e.button > 0) return;
    dialHalt(el);
    el._t ??= +el.dataset.t;
    DIALX.g = { el, id: e.pointerId, x0: e.clientX, t0: el._t, tr: tracker(), warned: false, at: performance.now() };
    DIALX.g.tr.add(e.clientX, 0);
    try { el.setPointerCapture(e.pointerId); } catch (err) { /* not capturable */ }
    el.classList.add('held');
  });
  document.addEventListener('pointermove', e => {
    const g = DIALX.g;
    if (!g || e.pointerId !== g.id) return;
    g.tr.add(e.clientX, 0); g.at = performance.now();
    const [lo, hi] = dialRange(g.el.dataset.s), raw = g.t0 - (e.clientX - g.x0) / PX(), t = Math.min(hi, Math.max(lo, raw));
    if (t !== raw && !g.warned) { g.warned = true; buzz('warn'); } else if (t === raw) g.warned = false;
    dialPaint(g.el, t); dialEmit(g.el, t);
  });
  const up = e => {
    const g = DIALX.g;
    if (!g || (e.pointerId != null && e.pointerId !== g.id)) return;
    DIALX.g = null;
    const el = g.el;
    el.classList.remove('held');
    // A finger that stopped before it lifted leaves no speed behind (the tracker keeps the last 80 ms it saw).
    const v = performance.now() - g.at > 90 ? 0 : -g.tr.v()[0] / PX();
    if (Math.abs(v) < DIAL.rest * 2 || !motionOK() || e.type === 'pointercancel') return settle(el);
    // A spin: friction takes the speed, each tick that passes is felt, and it settles on a tick when it is slow.
    el.classList.add('spin');
    let t = el._t, vel = v, last = performance.now();
    const roll = now => {
      if (!el.isConnected || document.hidden) { el._raf = 0; if (el.isConnected) settle(el); return; }
      const R = dialGlide(el.dataset.s, t, vel, Math.min(0.05, (now - last) / 1000));
      last = now; t = R.t; vel = R.v;
      dialPaint(el, t); dialEmit(el, t);
      if (R.hit) { buzz('warn'); el._raf = 0; return settle(el); }
      if (Math.abs(vel) > DIAL.rest) el._raf = requestAnimationFrame(roll); else { el._raf = 0; settle(el); }
    };
    el._raf = requestAnimationFrame(roll);
  };
  document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
  document.addEventListener('keydown', e => {
    const el = e.target.closest?.('.dial');
    if (!el) return;
    const per = dialSpec(el.dataset.s).per, d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -per, PageUp: per }[e.key];
    if (!d) return;
    e.preventDefault(); dialStep(el, d);
  });
  // The page hidden: nothing keeps spinning.
  document.addEventListener('visibilitychange', () => { if (document.hidden) for (const el of document.querySelectorAll('.dial.spin')) { dialHalt(el); settle(el); } });
})();

// ---------- 2. the liquid kcal ring ----------
// A canvas in the middle of the ring on Today: liquid at the level of what is eaten against the target, its surface
// held level as the phone tips (devicemotion, the sensor shake-to-undo already listens to), rippled when food is
// logged. Not drawn when the motion setting is off or the phone has no sensor: the ring is then as it was. The canvas
// is only ever visible after the first real sensor reading.
const LQ = { st: { a: 0, v: 0, amp: 0, ph: 0 }, target: 0, raw: null, at: 0, sensor: false, dead: false, level: null, goal: 0, raf: 0, last: 0, el: null, ctx: null,
  col: '', colAt: 0, listening: false, ok: typeof DeviceMotionEvent !== 'undefined', t0: 0 };
function liqSensor(e) {
  const g = e.accelerationIncludingGravity;
  if (!g || g.x == null || g.y == null) return;
  const a = tiltAngle(g.x, g.y, screen.orientation?.angle || 0), now = performance.now();
  if (!LQ.sensor) { LQ.sensor = true; LQ.el?.classList.add('on'); }
  if (a == null) return;
  LQ.target = lowpass(LQ.raw, a, (now - LQ.at) / 1000);
  LQ.raw = LQ.target; LQ.at = now;
  // Only wake the loop when the surface has somewhere to go.
  if (Math.abs(angleDiff(LQ.st.a, LQ.target)) > 0.4) liqWake();
}
function liqWake() { if (!LQ.raf && !document.hidden && LQ.el?.isConnected) { LQ.last = performance.now(); LQ.raf = requestAnimationFrame(liqFrame); } }
function liqColors() {
  const cs = getComputedStyle(document.documentElement);
  return { c: cs.getPropertyValue(LQ.over ? '--bad' : '--fuel').trim() || '#e08a2e', ink: cs.getPropertyValue('--ink').trim() || '#222' };
}
function liqFrame(now) {
  LQ.raf = 0;
  const el = LQ.el;
  if (!el || !el.isConnected || document.hidden) return;
  const dt = Math.min(0.05, (now - LQ.last) / 1000); LQ.last = now;
  sloshStep(LQ.st, LQ.sensor ? LQ.target : 0, dt);
  // the level eases to where it should be, without overshooting, so a log fills it
  const goal = LQ.goal, lv = LQ.level ?? goal;
  LQ.level = lv + (goal - lv) * (1 - Math.exp(-dt * 5));
  liqDraw(el);
  const moving = Math.abs(LQ.st.v) > 0.3 || Math.abs(angleDiff(LQ.st.a, LQ.sensor ? LQ.target : 0)) > 0.12 || LQ.st.amp > 0.01 || Math.abs(goal - LQ.level) > 0.002;
  // At rest it keeps drawing a slow shimmer only while a ripple lives; otherwise it sleeps until the phone moves.
  if (moving) LQ.raf = requestAnimationFrame(liqFrame);
}
function liqDraw(el) {
  const ctx = el.getContext('2d'), W = el.width, c = W / 2, r = W * 0.41 - 1;
  if (!ctx) return;
  if (!LQ.col || performance.now() - LQ.colAt > 2500) { LQ.colAt = performance.now(); LQ.cols = liqColors(); LQ.col = LQ.cols.c; }
  ctx.clearRect(0, 0, W, W);
  const f = Math.max(0, Math.min(1, LQ.level ?? 0));
  if (f <= 0.004) return;
  const ang = -LQ.st.a * Math.PI / 180, amp = LQ.st.amp, ph = LQ.st.ph;
  ctx.save();
  ctx.beginPath(); ctx.arc(c, c, r, 0, Math.PI * 2); ctx.clip();
  // The surface line: level from the bottom of the circle, tilted by the tilt, with two small waves that grow with a ripple.
  const y0 = c + r - f * 2 * r, k = W / 100, steps = 24, pts = [];
  for (let i = 0; i <= steps; i++) {
    const x = (i / steps) * (W + 4 * k) - 2 * k, dx = x - c;
    const wave = (Math.sin(dx / (7 * k) + ph) * 1.1 + Math.sin(dx / (3.6 * k) - ph * 1.7) * 0.5) * k * (0.35 + amp * 2.2);
    pts.push([x, y0 + Math.tan(Math.max(-1.2, Math.min(1.2, ang))) * dx + wave]);
  }
  const col = LQ.col;
  ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
  for (const p of pts) ctx.lineTo(p[0], p[1]);
  ctx.lineTo(W + 4 * k, W + 4 * k); ctx.lineTo(-2 * k, W + 4 * k); ctx.closePath();
  ctx.globalAlpha = 0.34; ctx.fillStyle = col; ctx.fill();
  // a second, paler layer behind the surface gives it depth; the surface itself is a crisp line so the level reads in either theme
  ctx.globalAlpha = 0.55; ctx.strokeStyle = col; ctx.lineWidth = Math.max(1.4, 1.5 * k); ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (const p of pts) ctx.lineTo(p[0], p[1]); ctx.stroke();
  ctx.restore();
}
// After a render: find the canvas, set its level, ripple if the level rose, listen for the sensor once.
function liquidAfter() {
  const el = document.querySelector('#view canvas.liq');
  if (!el) { LQ.el = null; return; }
  const f = +el.dataset.f, was = LQ.goal;
  LQ.el = el; LQ.over = el.dataset.over === '1'; LQ.col = ''; LQ.goal = f;
  if (LQ.sensor) el.classList.add('on');
  if (LQ.level == null) LQ.level = f;
  else if (f > was + 0.004 && !document.hidden) LQ.st.amp = Math.min(1, LQ.st.amp + 0.35 + Math.min(0.5, (f - was) * 3));
  if (!LQ.listening) {
    LQ.listening = true; LQ.t0 = performance.now();
    addEventListener('devicemotion', liqSensor, { passive: true });
    // No reading within two seconds: no sensor here, and the ring stays as it was.
    setTimeout(() => { if (!LQ.sensor) { LQ.dead = true; removeEventListener('devicemotion', liqSensor); document.querySelectorAll('canvas.liq').forEach(x => x.remove()); } }, 2000);
  }
  liqDraw(el); liqWake();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { LQ.at = performance.now(); liqWake(); } });
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => setTimeout(() => { LQ.col = ''; if (LQ.el?.isConnected) liqDraw(LQ.el); }, 60));

// ---------- 3. the pinch ----------
// Two fingers on a logged food: its portion follows the spread of the fingers, snapping to ½, 1, 1½ and 2 with a firm
// detent at each, and the row's kcal and protein change under the fingers. Lifting commits it, with Undo. Without
// a pinch: a food's own sheet has the same stops as buttons, and + and - on a focused row step them.
const PINCH = { g: null };
function entryAt(li) { const i = +li.dataset.i, list = S.food[day] || []; return { list, i, e: list[i] }; }
function pinchShow(li, e, q) {
  const M = portionMacros(e, q);
  li.querySelector('.kc')?.firstChild && (li.querySelector('.kc').firstChild.nodeValue = fmt(M.k));
  const sub = li.querySelector('.sub'); if (sub) sub.textContent = `×${qtext(q)} · ${M.p} g protein`;
}
function portionCommit(e, q, list, i) {
  const was = e.q;
  if (q === was || !portionOk(e, q)) return false;
  e.q = q; save(); render();
  toast(`${e.n} ×${qtext(q)} · ${fmt(e.k * q)} kcal`, 5000, { label: 'Undo', fn: () => { const x = (S.food[day] || [])[i]; if (x && x.id === e.id) { x.q = was; save(); render(); buzz('tick'); } } });
  return true;
}
(() => {
  document.addEventListener('touchstart', e => {
    if (e.touches.length !== 2) { if (PINCH.g && e.touches.length > 2) pinchEnd(true); return; }
    const a = e.touches[0].target.closest?.('.mlist li[data-i]'), b = e.touches[1].target.closest?.('.mlist li[data-i]');
    if (!a || a !== b || e.target.closest?.('input, select, textarea')) return;
    const { list, i, e: ent } = entryAt(a);
    if (!ent) return;
    const t = e.touches;
    PINCH.g = { li: a, i, ent, list, q0: ent.q, q: ent.q, d0: Math.max(24, Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)) };
    a.classList.add('pinching');
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    const g = PINCH.g;
    if (!g) return;
    if (e.touches.length !== 2) return;
    e.preventDefault();
    const t = e.touches, q = portionPinch(g.q0, Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) / g.d0);
    if (q === g.q || !portionOk(g.ent, q)) return;
    g.q = q; buzz('notch'); pinchShow(g.li, g.ent, q);
  }, { passive: false });
  const pinchEnd = cancel => {
    const g = PINCH.g;
    if (!g) return;
    PINCH.g = null; g.li.classList.remove('pinching');
    // The save and the redraw wait until the frame that lets go has been drawn (never inside the touch handler).
    afterFrame(() => { if (cancel || g.q === g.q0) render(); else portionCommit(g.ent, g.q, g.list, g.i); });
  };
  document.addEventListener('touchend', e => { if (PINCH.g && e.touches.length < 2) pinchEnd(false); });
  document.addEventListener('touchcancel', () => pinchEnd(true));
  // + and - on a focused row: the same stops, one at a time.
  document.addEventListener('keydown', e => {
    if (e.key !== '+' && e.key !== '-' && e.key !== '=') return;
    const li = e.target.closest?.('.mlist li[data-i]');
    if (!li || e.ctrlKey || e.metaKey) return;
    const { list, i, e: ent } = entryAt(li);
    if (!ent) return;
    e.preventDefault();
    const q = portionStep(ent.q, e.key === '-' ? -1 : 1);
    if (q === ent.q) { buzz('warn'); return; }
    if (portionCommit(ent, q, list, i)) buzz('notch');
  });
})();

// ---------- 4. protein as blocks ----------
// On Food: the day's protein as blocks of ten grams in a row, the target a line across it. Blocks that are new since
// the row was last drawn drop in and settle; the line glows once, the first time the target is crossed that day.
// The target line lights up, once a day.
function proteinGlow() {
  if (celebrated('pline') || !motionOK()) return;
  const ln = document.querySelector('#view .pstack .pline');
  if (!ln) return;
  ln.classList.remove('glow'); void ln.offsetWidth; ln.classList.add('glow');
  setTimeout(() => ln.classList.remove('glow'), 2200);
}

// ---------- 5. the completion squash ----------
// A Due card that has just been done is squashed once, as something soft is pressed, and settles, with the done
// haptic. Every card does it the same way (flow.js dueRender marks the done card with the moment it was done).
const SQ = { last: '' };
function squashAfter() {
  const el = document.querySelector('#view .nextcard.settled[data-sq]');
  if (!el || el.dataset.sq === SQ.last) return;
  SQ.last = el.dataset.sq;
  buzz('done');
  if (!motionOK() || !el.animate) return;
  el.animate([{ transform: 'scale(1, 1)' }, { transform: 'scale(1.045, 0.84)', offset: 0.22 }, { transform: 'scale(0.985, 1.06)', offset: 0.5 },
    { transform: 'scale(1.01, 0.99)', offset: 0.75 }, { transform: 'scale(1, 1)' }], { duration: 640, easing: 'cubic-bezier(.3, .6, .4, 1)' });
}

// ---------- milestones ----------
// Confetti for a weekly goal kept: once per week, when last week's review is on Today. (The first protein target of a
// week is decided where the target is crossed: view-food.js milestones().)
function weekKeptAfter() {
  const el = document.querySelector('#view .wkrv[data-end]');
  if (!el) return;
  const end = el.dataset.end;
  let seen = '';
  try { seen = localStorage.getItem('health.wkkept') || ''; } catch (e) { return; }
  if (seen === end) return;
  try {
    const prev = weekFocus(weekRows(shift(end, -7)));
    const kept = weekGoalKept(prev.why, weekRows(end), targets(), OK);
    localStorage.setItem('health.wkkept', end);
    if (kept) { buzz('done'); celebrate('week', true); }
  } catch (e) { /* nothing to say */ }
}

// ---------- 6. the morning orb ----------
// During the strap's morning check: an orb that opens and closes with the breathing guide (when it is on in the check's
// settings) and beats with the heart. A canvas; it stops when the page is hidden or the check ends.
const ORB = { raf: 0, el: null, size: 0.5 };
function orbPacer(now) {
  const s = S.settings;
  if (s.amPace !== 'on' || !motionOK()) return null;
  const ph = breathPhases(s.brPat, s.brRate), cyc = ph.reduce((a, p) => a + p[1], 0);
  return breathAt(now, ph, cyc, HR.t0 + SETTLE * 1000).size;
}
function orbFrame(now) {
  ORB.raf = 0;
  const el = document.getElementById('amorb');
  if (!el || document.hidden || HR.mode !== 'morning') return;
  ORB.el = el;
  const t = Date.now(), rr = HR.beats.length ? HR.beats[HR.beats.length - 1][1] : 800, age = HR.nextBeat ? t - (HR.nextBeat - (rr > 270 && rr < 2200 ? rr : 1000)) : null;
  const target = orbSize(orbPacer(t), motionOK() ? age : null, rr);
  ORB.size += (target - ORB.size) * 0.35;
  if (ORB.drawn !== el) { ORB.drawn = el; ORB.col = getComputedStyle(el).color; }
  const ctx = el.getContext('2d'), W = el.width, c = W / 2, r = c * (0.46 + 0.54 * ORB.size), col = ORB.col;
  ctx.clearRect(0, 0, W, W);
  ctx.globalAlpha = 0.16; ctx.fillStyle = col; ctx.beginPath(); ctx.arc(c, c, Math.min(c, r * 1.22), 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 0.34; ctx.beginPath(); ctx.arc(c, c, r, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 0.85; ctx.lineWidth = Math.max(2, W / 80); ctx.strokeStyle = col; ctx.stroke();
  ORB.raf = requestAnimationFrame(orbFrame);
}
function orbKick() { if (!ORB.raf && !document.hidden && document.getElementById('amorb') && HR.mode === 'morning') ORB.raf = requestAnimationFrame(orbFrame); }
document.addEventListener('visibilitychange', () => { if (!document.hidden) orbKick(); });

// ---------- after every render ----------
function toysAfter() {
  try { dialsAfter(); liquidAfter(); squashAfter(); weekKeptAfter(); orbKick(); } catch (e) { logError?.(e); }
}
// Loaded: this file ran to the end.
(self.LOADED ||= []).push('toys.js');
