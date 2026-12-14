'use strict';
// The logic behind the toys, with no screen in it, so the engine tests can run every rule: the weigh-in dial's
// snapping and limits, the pinch portions, the protein blocks, when a milestone is worth confetti, how a tilt reads
// as a surface angle, how the water in the kcal ring moves, and how the morning orb breathes. The drawing and the fingers are in toys.js. Every toy here
// replaces something dull or answers a real job; none holds a figure of its own (figures come from facts.js and the
// sane.js bounds, never from here).

// ---------- the weigh-in dial ----------
// A wheel with a tick every `step` and a notch every `per` ticks (every kg on the scale, every 5 cm on the tape).
// Everything is counted in ticks (an integer is a value the wheel can rest on), so rounding never drifts.
const DIAL = {
  deg: 2.5,           // degrees of wheel for one tick
  R: 150,             // radius of the wheel in px: a tick is R * deg in radians, 6.5 px under the needle
  mu: 4,              // friction: a spun wheel loses this share of its speed each second (e^-mu per second)
  rest: 6,            // below this many ticks a second it is at rest, and settles on a tick
  spec: { weights: { step: 0.1, per: 10 }, waist: { step: 0.5, per: 10 } },
};
const dialSpec = s => DIAL.spec[s] || DIAL.spec.weights;
const dialPx = () => DIAL.R * DIAL.deg * Math.PI / 180;
// The tick a value sits on, and the value of a tick (rounded, so 81.30000000000001 never reaches a field).
const dialIdx = (s, v) => Math.round(v / dialSpec(s).step);
const dialVal = (s, i) => +(i * dialSpec(s).step).toFixed(2);
// The first and last tick the wheel may rest on: the plausible range of sane.js, and nothing past it.
function dialRange(s) { const b = SANE[s] || [0, 1000], st = dialSpec(s).step; return [Math.ceil(b[0] / st - 1e-9), Math.floor(b[1] / st + 1e-9)]; }
function dialClamp(s, t) { const [lo, hi] = dialRange(s); return Math.min(hi, Math.max(lo, t)); }
// A value onto the nearest tick inside the range; a value that is not a number is not taken at all.
function dialSnap(s, v) { return typeof v === 'number' && Number.isFinite(v) ? dialVal(s, dialClamp(s, dialIdx(s, v))) : null; }
// Ticks and whole notches passed going from tick a to tick b, for the haptics.
function dialCross(s, a, b) {
  const per = dialSpec(s).per, ia = Math.round(a), ib = Math.round(b);
  return { ticks: Math.abs(ia - ib), notches: Math.abs(Math.floor(ia / per) - Math.floor(ib / per)) };
}
// Where the wheel sits for a position t (in ticks, fractional while it moves): the notch it is in, how far into it, and
// the rotation in degrees. The ticks repeat every notch, so the wheel only ever turns through one notch; the labels
// (the notch's number) are what change when it passes a whole one, which looks the same as a wheel that turned on.
function dialPose(s, t) {
  const per = dialSpec(s).per, n = Math.floor(t / per), sub = t - n * per;
  return { n, sub, deg: -sub * DIAL.deg };
}
// One frame of a spun wheel: speed (ticks a second) decays as e^(-mu t); the distance is exact whatever the frame
// time. Held at the ends, where it stops dead (hit tells the caller to say so once).
function dialGlide(s, t, v, dt) {
  const k = Math.exp(-DIAL.mu * dt), [lo, hi] = dialRange(s);
  let x = t + v * (1 - k) / DIAL.mu, vel = v * k, hit = false;
  if (x <= lo) { x = lo; vel = 0; hit = true; } else if (x >= hi) { x = hi; vel = 0; hit = true; }
  return { t: x, v: vel, hit };
}
// Where a spin would come to rest if nothing stopped it, snapped to a tick inside the range.
const dialLanding = (s, t, v) => dialClamp(s, Math.round(t + v / DIAL.mu));

// ---------- the pinch: a portion ----------
const PORTIONS = [0.5, 1, 1.5, 2];
// The stop nearest a free amount.
function portionSnap(raw) {
  if (!Number.isFinite(raw)) return 1;
  return PORTIONS.reduce((a, b) => Math.abs(b - raw) < Math.abs(a - raw) ? b : a);
}
// A pinch of scale s on an entry now at q0 lands on the stop nearest q0 * s.
const portionPinch = (q0, s) => portionSnap(q0 * s);
// The stepper: the next stop up or down from where an amount is (an amount between two stops steps to the one in
// that direction; at the ends it stays).
function portionStep(q, dir) {
  if (dir > 0) return PORTIONS.find(p => p > q + 1e-9) ?? PORTIONS[PORTIONS.length - 1];
  return [...PORTIONS].reverse().find(p => p < q - 1e-9) ?? PORTIONS[0];
}
// What an entry comes to at an amount, and whether that amount may be kept (the same food bounds as typing it).
const portionMacros = (e, q) => ({ k: Math.round(e.k * q), p: Math.round(e.p * q * 10) / 10 });
const portionOk = (e, q) => saneItem({ k: e.k, q });
const qtext = q => (q === 0.5 ? '½' : q === 1.5 ? '1½' : String(q));

// ---------- protein as blocks ----------
// A block is ten grams (twenty on a very large target), laid in a row as many as the target needs, and a few more past
// it. Full blocks, then the part of the next one.
function blockPlan(have, target) {
  const size = target > 240 ? 20 : 10, need = Math.max(1, Math.ceil(target / size)), h = Math.max(0, have) / size;
  const full = Math.floor(h + 1e-9), slots = Math.min(need + 4, Math.max(need, Math.ceil(h - 1e-9)));
  return { size, slots, full: Math.min(full, slots), part: full >= slots ? 0 : +(h - full).toFixed(3), at: target / size, crossed: have >= target };
}
// Blocks that are new since the last time the row was drawn (they drop in; the rest are already there).
const blocksNew = (was, now) => (was == null ? 0 : Math.max(0, now - was));

// ---------- milestones: what is worth confetti ----------
// Confetti is for the rare: the first protein target hit of a week (Monday to Sunday), and a weekly goal kept.
// Ordinary logs, and the daily step goal, get the toast and the haptic they always had, nothing more.
function firstProteinOfWeek(day, target, proteinOn, weekStartOf, shiftBy) {
  if (!(target > 0) || !(proteinOn(day) >= target)) return false;
  const ws = weekStartOf(day);
  for (let k = ws; k < day; k = shiftBy(k, 1)) if (proteinOn(k) >= target) return false;
  return true;
}
// The goal set for a week (week.js weekFocus, by its `why`) and the next week's numbers: kept or not. A goal that is
// "keep it as it is" is never a milestone, and a figure the week lacks the days for is not kept.
function weekGoalKept(why, R, T, OK) {
  const g = k => R.rows.find(r => r.key === k)?.now;
  const has = v => v != null && Number.isFinite(v);
  switch (why) {
    case 'protein': return has(g('protein')) && g('protein') >= T.protein * OK.share;
    case 'steps': return has(g('steps')) && g('steps') >= T.stepGoal * OK.steps;
    case 'sleep': return has(g('sleep')) && g('sleep') >= OK.sleepAvg;
    case 'kcal': return has(g('kcal')) && g('kcal') <= T.kcal * (1 + OK.kcal);
    case 'logging': return R.foodDays >= 4;
    case 'lift': return !!R.L.per && R.L.lifts >= R.L.per;
    default: return false;
  }
}

// ---------- the liquid ring: tilt ----------
// The phone's gravity (accelerationIncludingGravity: x to the right, y to the top, in m/s² as Android reports it),
// turned into the screen's frame for the way the screen is held (screen.orientation.angle), then into how many
// degrees the phone is turned clockwise from upright. The surface is drawn the other way, to stay level.
function screenGravity(gx, gy, orient = 0) {
  const a = ((Math.round(orient / 90) % 4) + 4) % 4 * 90;
  return a === 90 ? [-gy, gx] : a === 180 ? [-gx, -gy] : a === 270 ? [gy, -gx] : [gx, gy];
}
function tiltAngle(gx, gy, orient = 0) {
  const [sx, sy] = screenGravity(gx, gy, orient);
  // Lying flat, gravity is nearly all on z and the angle is noise: hold level.
  if (!Number.isFinite(sx) || !Number.isFinite(sy) || Math.hypot(sx, sy) < 2.5) return null;
  return Math.atan2(-sx, sy) * 180 / Math.PI + 0;
}
const angleDiff = (a, b) => ((b - a + 540) % 360) - 180;
// A low-pass filter: the sensor is jittery, so it moves a share of the way to each sample, a share that depends on
// the time since the last one (tau is how long it takes to cover two thirds of a step).
function lowpass(prev, sample, dt, tau = 0.16) {
  if (prev == null) return sample;
  return prev + angleDiff(prev, sample) * (1 - Math.exp(-Math.max(0, dt) / tau));
}
// The water itself: a row of columns across the ring's inner circle, each a height above the level (h, in radii) with
// the flow between neighbours at the faces between them (u; nothing flows through the walls at the two ends). This
// is the shallow-water wave equation, so a wave travels, meets the wall and comes back, crosses another and dies
// away. Water only ever moves from one column to the next, so the volume (and the level the kcal fixes) never
// changes, whatever the waves do. Gravity across the screen (the tilt, as a slope s) and the phone being pushed
// sideways (push, in g) pull the flow; the surface comes to rest at the slope where the two balance.
// Stepped in slices of at most `sub` seconds (semi-implicit Euler: the flow first, then the heights from the new
// flow), so it is stable whatever the frame rate and however long a frame (up to the 50 ms cap).
const FLUID = { n: 56, c: 5.2, sub: 1 / 300, damp: 2.3, visc: 0.012, drag: 0.5, umax: 5, tilt: 1.15 };
function fluidNew(n = FLUID.n) {
  return { n, dx: 2 / n, h: new Float64Array(n), u: new Float64Array(n + 1), w: new Float64Array(n + 1), s: 0, push: 0 };
}
// The slope the surface settles at for a tilt of `deg` (the angle tiltAngle gives), held short of vertical.
const fluidSlope = deg => Math.tan(Math.max(-FLUID.tilt, Math.min(FLUID.tilt, (deg || 0) * Math.PI / 180)));
function fluidStep(F, dt) {
  dt = Math.min(0.05, Math.max(0, dt || 0));
  if (!(dt > 0)) return F;
  const k = Math.ceil(dt / FLUID.sub - 1e-9), hs = dt / k, n = F.n, dx = F.dx, h = F.h, u = F.u, w = F.w;
  const G = FLUID.c * FLUID.c, S = F.s - F.push, damp = Math.exp(-FLUID.damp * hs), nu = FLUID.visc * hs / (dx * dx), dr = FLUID.drag * hs, um = FLUID.umax;
  for (let s = 0; s < k; s++) {
    for (let j = 1; j < n; j++) u[j] -= hs * G * ((h[j] - h[j - 1]) / dx - S);
    for (let j = 1; j < n; j++) w[j] = u[j] + nu * (u[j - 1] - 2 * u[j] + u[j + 1]);
    for (let j = 1; j < n; j++) { let v = w[j] * damp; v -= dr * v * Math.abs(v); u[j] = v > um ? um : v < -um ? -um : v; }
    for (let i = 0; i < n; i++) h[i] -= hs * (u[i + 1] - u[i]) / dx;
  }
  return F;
}
// Where column i and face j sit across the ring, from -1 (left wall) to 1 (right wall).
const fluidX = (F, i) => -1 + (i + 0.5) * F.dx;
// The energy in the water beyond rest at the slope it is pulled to: what is still moving, and how far the surface is
// from flat at that slope. No input, and it only falls.
function fluidEnergy(F) {
  const G = FLUID.c * FLUID.c, S = F.s - F.push;
  let e = 0;
  for (let j = 1; j < F.n; j++) e += 0.5 * F.u[j] * F.u[j];
  for (let i = 0; i < F.n; i++) { const d = F.h[i] - S * fluidX(F, i); e += 0.5 * G * d * d; }
  return e * F.dx;
}
// Still: flat at the slope it is pulled to, nothing flowing (the volume is the same: the slope is level on average).
function fluidRest(F) { const S = F.s - F.push; F.u.fill(0); for (let i = 0; i < F.n; i++) F.h[i] = S * fluidX(F, i); return F; }
// The height of the surface at a point (between two columns, the line between them).
function fluidAt(F, x) {
  const p = Math.max(0, Math.min(F.n - 1, (x + 1) / F.dx - 0.5)), i = Math.min(F.n - 2, Math.floor(p)), t = p - i;
  return F.h[i] * (1 - t) + F.h[i + 1] * t;
}
// How far the surface stands from rest at either wall: a wave arriving there (for the haptic).
function fluidWall(F) { const S = F.s - F.push; return Math.max(Math.abs(F.h[0] - S * fluidX(F, 0)), Math.abs(F.h[F.n - 1] - S * fluidX(F, F.n - 1))); }
// A finger or a drop: water pushed out from x (k > 0 opens a dip that springs back and sends a wave each way; k < 0
// draws water in to a hump), over a width of about w. Only the flow is touched, so no water is made or lost.
function fluidPoke(F, x, k, w = 0.1) {
  for (let j = 1; j < F.n; j++) { const d = (-1 + j * F.dx - x) / w; if (d > -3 && d < 3) F.u[j] += k * d * Math.exp(0.5 - 0.5 * d * d); }
  return F;
}
// A finger dragged through the water carries it along: the flow near x moves toward the finger's speed vx (radii a
// second), as much as the finger is in it, and leaves a wake behind.
function fluidStir(F, x, vx, dt, w = 0.13) {
  const a = 1 - Math.exp(-5 * Math.max(0, Math.min(0.05, dt))), um = FLUID.umax;
  vx = Math.max(-um, Math.min(um, vx));
  for (let j = 1; j < F.n; j++) { const d = (-1 + j * F.dx - x) / w; if (d > -3 && d < 3) F.u[j] += (vx - F.u[j]) * a * Math.exp(-0.5 * d * d); }
  return F;
}

// ---------- the morning orb ----------
// How far open the orb is (0 to 1): the pacer's size when it is on, a resting half when it is off, plus a short pulse
// after each heart beat (a quick rise, a slow fall) so the orb beats with the heart without ever jittering.
function orbSize(pacer, beatAge, beatMs) {
  const base = pacer == null ? 0.5 : 0.18 + 0.82 * pacer;
  const span = Math.min(900, Math.max(300, beatMs || 800));
  const k = beatAge == null || beatAge < 0 ? 1 : Math.min(1, beatAge / span);
  const pulse = k >= 1 ? 0 : Math.pow(1 - k, 2.2) * Math.sin(Math.min(1, k * 6) * Math.PI / 2);
  return Math.min(1, base + pulse * 0.045);
}

// ---------- markup (drawn by toys.js; here so every screen can build it, and the engine tests can read it) ----------
// Motion is off wherever there is no page to move (the engine tests), as it is under reduced motion.
const still = () => typeof motionOK !== 'function' || !motionOK();
const dpr = () => Math.min(2, (typeof devicePixelRatio === 'number' && devicePixelRatio) || 1);
// Whether the kcal ring on Today holds liquid: whenever motion is on (a finger or a mouse plays it; a sensor adds the tilt).
const liquidOn = () => typeof LQ !== 'undefined' && !still();
function dialHtml(kind, s, v) {
  const sp = dialSpec(s), cx = 150, R = DIAL.R, rad = d => d * Math.PI / 180;
  let minor = '', major = '', labels = '';
  for (let j = -30; j <= 39; j++) {
    const a = rad(j * DIAL.deg), n = ((j % sp.per) + sp.per) % sp.per === 0, len = n ? 18 : 10;
    const seg = `M${(cx + R * Math.sin(a)).toFixed(1)} ${(cx - R * Math.cos(a)).toFixed(1)}L${(cx + (R - len) * Math.sin(a)).toFixed(1)} ${(cx - (R - len) * Math.cos(a)).toFixed(1)}`;
    if (n) major += seg; else minor += seg;
  }
  for (let k = -3; k <= 3; k++) labels += `<text x="${cx}" y="${cx - (R - 34)}" transform="rotate(${(k * sp.per * DIAL.deg).toFixed(2)} ${cx} ${cx})" data-k="${k}"></text>`;
  const [lo, hi] = dialRange(s), t = dialIdx(s, v), unit = s === 'weights' ? 'kg' : 'cm';
  return `<div class="dial" data-dial="${kind}" data-s="${s}" data-t="${t}" role="slider" tabindex="0" aria-label="${s === 'weights' ? 'Weight' : 'Waist'}, spin or use the arrow keys" ` +
    `aria-valuemin="${dialVal(s, lo)}" aria-valuemax="${dialVal(s, hi)}" aria-valuenow="${dialVal(s, t)}" aria-valuetext="${dialVal(s, t).toFixed(1)} ${unit}">` +
    `<div class="dialwheel"><svg viewBox="0 0 300 300" aria-hidden="true"><circle class="rim" cx="${cx}" cy="${cx}" r="${R}"/>` +
    `<path class="t" d="${minor}"/><path class="t n" d="${major}"/>${labels}</svg></div><span class="needle"></span></div>`;
}
// The canvas, as markup, for a ring of `size` px whose inner circle is (50 - stroke - 1) of 100 of it: kcal eaten
// against the target (frac), and protein against its own target (pro), a denser layer at the bottom of the same water.
function liquidHtml(frac, size, over, pro = 0) {
  return `<canvas class="liq" width="${Math.round(size * dpr())}" height="${Math.round(size * dpr())}" data-f="${frac.toFixed(4)}" data-p="${Math.max(0, Math.min(1, pro || 0)).toFixed(4)}" data-over="${over ? 1 : 0}" aria-hidden="true"></canvas>`;
}
const PB = { was: {} };
function proteinBlocks(have, target, label) {
  // A tab drawn beside the page for the pager (zones.js) is a picture: it neither drops blocks nor uses them up.
  const B = blockPlan(have, target), key = day, now = B.full + (B.part > 0 ? 1 : 0), ghost = typeof GHOST !== 'undefined' && GHOST, fresh = !still() && !ghost ? blocksNew(PB.was[key], now) : 0;
  if (!ghost) PB.was[key] = now;
  let h = '';
  for (let n = 0; n < B.slots; n++) {
    const on = n < B.full, part = n === B.full && B.part > 0, isNew = (on || part) && n >= now - fresh;
    h += `<i class="${on ? 'on' : part ? 'part' : ''}${isNew ? ' new' : ''}${n >= Math.ceil(B.at) ? ' past' : ''}" style="--n:${Math.max(0, n - (now - fresh))}${part ? `;--f:${B.part}` : ''}"></i>`;
  }
  const lineAt = (B.at / B.slots * 100).toFixed(2);
  return `<div class="pstack" role="img" aria-label="${esc(label)}" style="--slots:${B.slots}"><div class="pblocks">${h}</div>` +
    `<span class="pline${B.crossed ? ' met' : ''}" style="left:${lineAt}%"></span></div>`;
}
function orbHtml() { return `<canvas id="amorb" class="amorb" width="${Math.round(168 * dpr())}" height="${Math.round(168 * dpr())}" aria-hidden="true"></canvas>`; }
// Loaded: this file ran to the end.
(self.LOADED ||= []).push('play.js');
