'use strict';
// The toys with a job (rules in play.js, looks in play.css). Each replaces something dull or answers a real job, has a
// plain button or key that does the same, follows the motion, haptics and sound settings in You › Feel, moves only
// transform and opacity (the canvases aside), reads no layout while a finger or the phone is moving, and stops when
// the page is hidden:
//   1. the weigh-in dial          a wheel you spin, in place of typing on a keypad
//   2. the liquid kcal ring       the ring on Today holds water: tilt it, push it, run a finger through it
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
// A canvas in the middle of the ring on Today: water at the level of what is eaten against the target (play.js moves
// it). The phone's tilt (devicemotion, the sensor shake-to-undo already listens to) is the water's gravity and a push
// sideways sloshes it; a finger dragged through it parts it and leaves a wake; once you are playing, a tap drops a
// drop. Food logged pours in from the top and the level rises; Undo drains it. Protein is a denser layer at the
// bottom: the share of the water that protein is of its target. The motion setting off: the plain ring.
// The water claims only a touch that starts in it and then moves or is held: a quick tap still opens Food.
// Nothing runs at rest, off screen, or with the page hidden.
const LQ = { F: fluidNew(), target: 0, raw: null, at: 0, push: 0, sensor: false, level: null, goal: 0, pro: 0, raf: 0, last: 0, el: null, ctx: null,
  col: '', colAt: 0, cols: null, listening: false, vis: true, io: null, over: false,
  g: null, fin: null, play: 0, swallow: 0, wallWas: 0, buzzAt: 0,
  pour: null, drops: new Float64Array(6 * 4) };   // up to six drops in the air: x, y (radii, up), speed, alive
function liqSensor(e) {
  const g = e.accelerationIncludingGravity;
  if (!g || g.x == null || g.y == null) return;
  const o = screen.orientation?.angle || 0, a = tiltAngle(g.x, g.y, o), now = performance.now();
  if (!LQ.sensor) LQ.sensor = true;
  // The phone pushed sideways (a flick or a shake): the water is left behind and sloshes past. Small jitters are not a push.
  const L = e.acceleration, lx = L && L.x != null ? screenGravity(L.x, L.y || 0, o)[0] : 0;
  const push = Math.abs(lx) < 0.6 ? 0 : Math.max(-1.5, Math.min(1.5, lx / 9.81));
  if (a != null) { LQ.target = lowpass(LQ.raw, a, (now - LQ.at) / 1000, 0.1); LQ.raw = LQ.target; LQ.at = now; }
  const moved = push !== 0 || LQ.push !== 0 || Math.abs(fluidSlope(LQ.target) - LQ.F.s) > 0.004;
  LQ.push = push;
  if (moved) liqWake();
}
function liqWake() { if (!LQ.raf && !document.hidden && LQ.vis && LQ.el?.isConnected) { LQ.last = performance.now(); LQ.raf = requestAnimationFrame(liqFrame); } }
function liqColors() {
  const cs = getComputedStyle(document.documentElement);
  return { c: cs.getPropertyValue(LQ.over ? '--bad' : '--fuel').trim() || '#e08a2e', p: cs.getPropertyValue('--pro').trim() || '#1d84d4' };
}
// The surface's height (radii, up from the middle) at x.
const liqTop = x => (LQ.level ?? LQ.goal) * 2 - 1 + fluidAt(LQ.F, x);
function liqFrame(now) {
  LQ.raf = 0;
  const el = LQ.el, F = LQ.F;
  if (!el || !el.isConnected || document.hidden || !LQ.vis) return;
  const dt = Math.min(0.05, (now - LQ.last) / 1000); LQ.last = now;
  F.s = fluidSlope(LQ.sensor ? LQ.target : 0); F.push = LQ.push;
  // A finger in the water: it parts it where it is and carries it along as it moves.
  const f = LQ.fin;
  if (f) {
    if (f.y < liqTop(f.x) + 0.06) { fluidStir(F, f.x, f.vx, dt); fluidPoke(F, f.x, 1.1 * dt, 0.09); }
    f.vx *= Math.exp(-8 * dt);
  }
  // Pouring: a stream from the top lands at x and the level rises with it; draining, the level falls with a dip.
  const P = LQ.pour, goal = LQ.goal;
  let lv = LQ.level ?? goal;
  if (P) {
    P.t += dt;
    const k = Math.min(1, P.t / P.dur);
    lv = P.from + (goal - P.from) * (1 - Math.pow(1 - k, 1.6));
    if (P.up) fluidPoke(F, P.x, 1.6 * dt, 0.07); else fluidPoke(F, 0, -0.5 * dt, 0.25);
    if (P.t >= P.dur + (P.up ? 0.18 : 0)) { if (P.up) fluidPoke(F, P.x, 0.35, 0.08); LQ.pour = null; }
  } else lv += (goal - lv) * (1 - Math.exp(-dt * 6));
  LQ.level = lv;
  // Drops in the air fall onto the surface and ring it.
  let air = false;
  for (let i = 0; i < LQ.drops.length; i += 4) {
    const D = LQ.drops;
    if (!D[i + 3]) continue;
    D[i + 2] -= 9 * dt; D[i + 1] += D[i + 2] * dt; D[i] += F.s * D[i + 2] * dt * -1;
    if (D[i + 1] <= liqTop(D[i])) { D[i + 3] = 0; fluidPoke(F, Math.max(-0.95, Math.min(0.95, D[i])), 0.9 + Math.min(1.2, -D[i + 2] * 0.25), 0.07); } else air = true;
  }
  fluidStep(F, dt);
  // A wave meeting the wall: a very soft tick (rate-limited; buzz() is silent when haptics are off or subtle).
  const wall = fluidWall(F);
  if (wall > 0.07 && LQ.wallWas <= 0.07 && now - LQ.buzzAt > 240) { LQ.buzzAt = now; buzz('detent'); }
  LQ.wallWas = wall;
  liqDraw(el);
  const moving = f || P || air || fluidEnergy(F) > 1e-4 || Math.abs(goal - lv) > 0.002 || LQ.push !== 0 || Math.abs(fluidSlope(LQ.sensor ? LQ.target : 0) - F.s) > 1e-4;
  // At rest (what is left moving is under a tenth of a pixel) it is put exactly flat at its slope and sleeps until
  // the phone moves, a finger lands or food is logged.
  if (moving) LQ.raf = requestAnimationFrame(liqFrame);
  else { fluidRest(F); LQ.level = goal; liqDraw(el); }
}
// The drawing's geometry for this frame, and where a point in radii lands on the canvas (no closures made per frame).
const LD = { c: 0, r: 1, base: 0, pk: 0 };
const liqPx = x => LD.c + x * LD.r, liqPy = y => LD.c - y * LD.r, liqPp = i => liqPy(-1 + LD.pk * (LD.base + LQ.F.h[i] + 1));
function liqDraw(el) {
  const ctx = el.getContext('2d'), W = el.width, c = W / 2, r = W * 0.41 - 1, F = LQ.F, n = F.n;
  if (!ctx) return;
  if (!LQ.col || performance.now() - LQ.colAt > 2500) { LQ.colAt = performance.now(); LQ.cols = liqColors(); LQ.col = LQ.cols.c; }
  ctx.clearRect(0, 0, W, W);
  const lv = Math.max(0, Math.min(1, LQ.level ?? 0)), k = W / 100, base = lv * 2 - 1;
  LD.c = c; LD.r = r; LD.base = base;
  ctx.save();
  ctx.beginPath(); ctx.arc(c, c, r, 0, Math.PI * 2); ctx.clip();
  ctx.lineJoin = 'round';
  // The stream while pouring, and drops in the air, in the water's colour.
  const P = LQ.pour;
  if (P && P.up && P.t < P.dur + 0.18) {
    const head = Math.min(1, P.t / 0.16), tail = Math.max(0, (P.t - P.dur) / 0.18), land = base + fluidAt(F, P.x);
    const y0 = 1.05 - tail * (1.05 - land), y1 = 1.05 - head * (1.05 - land), wob = Math.sin(P.t * 23) * 0.012;
    ctx.globalAlpha = 0.6; ctx.strokeStyle = LQ.col; ctx.lineCap = 'round'; ctx.lineWidth = Math.max(1.2, 2.2 * k * (1 - 0.5 * tail));
    ctx.beginPath(); ctx.moveTo(liqPx(P.x + F.s * (1.05 - y0)), liqPy(y0)); ctx.lineTo(liqPx(P.x + wob + F.s * (1.05 - y1)), liqPy(y1)); ctx.stroke();
  }
  ctx.globalAlpha = 0.6; ctx.fillStyle = LQ.col;
  for (let i = 0; i < LQ.drops.length; i += 4) if (LQ.drops[i + 3]) { ctx.beginPath(); ctx.arc(liqPx(LQ.drops[i]), liqPy(LQ.drops[i + 1]), Math.max(1.2, 1.6 * k), 0, Math.PI * 2); ctx.fill(); }
  if (lv > 0.004) {
    const x0 = -1.06, x1 = 1.06, bot = W + 2;
    // The water: one path along the columns' tops, down to the protein layer (or the bottom); protein its own colour
    // below that, the same share of each column as protein is of its target (all of it once the target is met). The
    // two never overlap, so neither muddies.
    const pk = LD.pk = LQ.pro > 0.004 ? Math.min(1, LQ.pro) : 0;
    ctx.beginPath(); ctx.moveTo(liqPx(x0), liqPy(base + F.h[0]));
    for (let i = 0; i < n; i++) ctx.lineTo(liqPx(fluidX(F, i)), liqPy(base + F.h[i]));
    ctx.lineTo(liqPx(x1), liqPy(base + F.h[n - 1]));
    if (pk > 0) { ctx.lineTo(liqPx(x1), liqPp(n - 1)); for (let i = n - 1; i >= 0; i--) ctx.lineTo(liqPx(fluidX(F, i)), liqPp(i)); ctx.lineTo(liqPx(x0), liqPp(0)); } else { ctx.lineTo(liqPx(x1), bot); ctx.lineTo(liqPx(x0), bot); }
    ctx.closePath(); ctx.globalAlpha = 0.34; ctx.fill();
    if (pk > 0) {
      ctx.beginPath(); ctx.moveTo(liqPx(x0), liqPp(0));
      for (let i = 0; i < n; i++) ctx.lineTo(liqPx(fluidX(F, i)), liqPp(i));
      ctx.lineTo(liqPx(x1), liqPp(n - 1)); ctx.lineTo(liqPx(x1), bot); ctx.lineTo(liqPx(x0), bot); ctx.closePath();
      ctx.globalAlpha = 0.34; ctx.fillStyle = LQ.cols.p; ctx.fill();
    }
    // The surface itself is a crisp line, so the level reads in either theme.
    ctx.globalAlpha = 0.6; ctx.strokeStyle = LQ.col; ctx.lineWidth = Math.max(1.4, 1.5 * k);
    ctx.beginPath(); ctx.moveTo(liqPx(x0), liqPy(base + F.h[0]));
    for (let i = 0; i < n; i++) ctx.lineTo(liqPx(fluidX(F, i)), liqPy(base + F.h[i]));
    ctx.lineTo(liqPx(x1), liqPy(base + F.h[n - 1])); ctx.stroke();
  }
  ctx.restore();
}
// A drop let go at x, y (radii): it falls onto the surface, or rings it at once from under the surface.
function liqDrop(x, y) {
  if (y <= liqTop(x)) { fluidPoke(LQ.F, x, 1.2, 0.07); return liqWake(); }
  const D = LQ.drops;
  let i = 0; while (i < D.length - 4 && D[i + 3]) i += 4;
  D[i] = x; D[i + 1] = Math.min(0.95, y); D[i + 2] = 0; D[i + 3] = 1;
  liqWake();
}
// After a render: find the canvas, set its level, pour or drain if it changed, listen for the sensor once.
function liquidAfter() {
  const el = document.querySelector('#view canvas.liq');
  if (!el) { LQ.el = null; LQ.fin = LQ.g = null; return; }
  const f = +el.dataset.f, was = LQ.goal;
  if (LQ.el !== el) { LQ.io?.disconnect(); LQ.vis = true; if ('IntersectionObserver' in self) { LQ.io = new IntersectionObserver(es => { LQ.vis = es[es.length - 1].isIntersecting; if (LQ.vis) liqWake(); }); LQ.io.observe(el); } }
  LQ.el = el; LQ.over = el.dataset.over === '1'; LQ.col = ''; LQ.goal = f; LQ.pro = Math.min(1, +el.dataset.p || 0);
  el.classList.add('on');
  if (LQ.level == null) LQ.level = f;
  else if (Math.abs(f - was) > 0.004 && !document.hidden) {
    const up = f > was;
    LQ.pour = { up, from: LQ.level, t: 0, dur: Math.min(1.1, 0.45 + Math.abs(f - was) * 2), x: up ? 0.18 : 0 };
  }
  if (!LQ.listening) {
    LQ.listening = true;
    addEventListener('devicemotion', liqSensor, { passive: true });
    // No reading within two seconds: no sensor here. The water stays level and a finger still plays it.
    setTimeout(() => { if (!LQ.sensor) removeEventListener('devicemotion', liqSensor); }, 2000);
  }
  liqDraw(el); liqWake();
}
(() => {
  // Where a finger is on the canvas, in radii from the middle (y up). The box is read once, when the finger lands.
  const at = (g, e) => [(e.clientX - g.cx) / g.r, (g.cy - e.clientY) / g.r];
  const claim = () => {
    const g = LQ.g;
    if (!g || g.on) return;
    clearTimeout(g.t); g.on = true; LQ.fin = { x: g.x, y: g.y, vx: 0 };
    try { LQ.el?.setPointerCapture(g.id); } catch (e) { /* the pointer has gone */ }
    liqWake();
  };
  document.addEventListener('pointerdown', e => {
    const el = e.target;
    if (el !== LQ.el || !el.isConnected || !liquidOn() || LQ.g || e.button > 0) return;
    const b = el.getBoundingClientRect(), g = { id: e.pointerId, cx: b.left + b.width / 2, cy: b.top + b.height / 2, r: b.width * 0.41, on: false, t: 0, moved: 0 };
    const [x, y] = at(g, e);
    if (x * x + y * y > 1) return;
    Object.assign(g, { x, y, x0: e.clientX, y0: e.clientY, tl: e.timeStamp });
    LQ.g = g;
    // A mouse would start dragging the link the ring sits in.
    if (e.pointerType === 'mouse') e.preventDefault();
    // Playing already: the finger has the water from the start. Otherwise held still a moment, or moved, it does.
    if (performance.now() < LQ.play) claim(); else g.t = setTimeout(claim, 260);
  });
  document.addEventListener('pointermove', e => {
    const g = LQ.g;
    if (!g || e.pointerId !== g.id) return;
    const [x, y] = at(g, e), dts = Math.max(0.004, (e.timeStamp - g.tl) / 1000);
    g.moved = Math.max(g.moved, Math.hypot(e.clientX - g.x0, e.clientY - g.y0));
    if (!g.on && g.moved > 6) claim();
    if (g.on && LQ.fin) { const f = LQ.fin; f.vx = f.vx * 0.3 + 0.7 * (x - f.x) / dts; f.x = Math.max(-1, Math.min(1, x)); f.y = y; if (!LQ.raf) liqWake(); }
    g.x = x; g.y = y; g.tl = e.timeStamp;
  }, { passive: true });
  const up = e => {
    const g = LQ.g;
    if (!g || e.pointerId !== g.id) return;
    clearTimeout(g.t); LQ.g = null;
    if (!g.on) return;
    LQ.fin = null;
    // A drop where the finger let go without travelling; the click this touch may end in is not a tap on the card.
    if (e.type === 'pointerup' && g.moved < 10) liqDrop(Math.max(-0.9, Math.min(0.9, g.x)), g.y);
    LQ.swallow = performance.now() + 450; LQ.play = performance.now() + 4000;
    liqWake();
  };
  document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
  document.addEventListener('click', e => { if (performance.now() < LQ.swallow && e.target === LQ.el) { LQ.swallow = 0; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  document.addEventListener('contextmenu', e => { if (e.target === LQ.el) e.preventDefault(); });
})();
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
  const ph = breathPhases(s.brPat === 'sit' ? 'rf' : s.brPat, s.brRate), cyc = ph.reduce((a, p) => a + p[1], 0);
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
