'use strict';
// The logic behind the toys, with no screen in it, so the engine tests can run every rule: the weigh-in dial's
// snapping and limits, the pinch portions, the protein blocks, when a milestone is worth confetti, how a tilt reads
// as a surface angle, and how the morning orb breathes. The drawing and the fingers are in toys.js. Every toy here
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
// The surface itself: a mass on a spring toward the filtered tilt, lightly damped, so it overshoots and settles like
// liquid does. amp is a ripple added by an event (food logged), decaying by itself.
const SLOSH = { k: 70, c: 8, ripple: 0.9 };
function sloshStep(st, target, dt) {
  dt = Math.min(0.05, Math.max(0, dt));
  st.v += (SLOSH.k * angleDiff(st.a, target) - SLOSH.c * st.v) * dt;
  st.v = Math.max(-720, Math.min(720, st.v));
  st.a += st.v * dt;
  st.amp *= Math.exp(-SLOSH.ripple * 3.2 * dt);
  st.ph += dt * 7;
  return st;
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
// Whether the kcal ring on Today holds liquid: the phone may have a sensor (toys.js drops it after two seconds without a reading) and motion is on.
const liquidOn = () => typeof LQ !== 'undefined' && LQ.ok && !LQ.dead && !still();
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
// The canvas, as markup, for a ring of `size` px whose inner circle is (50 - stroke - 1) of 100 of it.
function liquidHtml(frac, size, over) {
  return `<canvas class="liq" width="${Math.round(size * dpr())}" height="${Math.round(size * dpr())}" data-f="${frac.toFixed(4)}" data-over="${over ? 1 : 0}" aria-hidden="true"></canvas>`;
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
