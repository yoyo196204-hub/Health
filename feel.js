'use strict';
// How the app feels: haptics, motion between screens, sheets, toasts with undo, press-and-hold for anything that
// removes data, and numbers that move to their new value instead of jumping. Nothing here touches stored data.

// ---------- haptics ----------
// A small vocabulary, used consistently: press = a finger lands on something that responds; tick = a value or choice
// changed, or a gesture crossed its threshold; swipe = a swipe committed; ok = something was saved; done = a whole
// session or check finished; warn = refused, out of range, or a cue that needs you; heavy = data was removed;
// notch = a whole unit passing on a dial (firmer than the detent of a tick), inhale, exhale, hold = the breathing pacer. Inside the app the phone's own haptic engine plays them, composed from
// its haptic primitives where it has them; in Chrome, short vibrations of the same shape.
// One touch never buzzes twice: a lighter haptic within 90 ms of another is dropped.
const ACT_HOLD = {};   // actions that need a press and hold, filled in by each screen
const SWIPE = {};      // what a committed swipe on [data-swipe] does, filled in by each screen
const HAPTIC = { press: [5], detent: [4], notch: [15], tick: [9], swipe: [8, 30, 12], ok: [18], done: [16, 60, 16, 60, 40], warn: [34, 50, 34], heavy: [40],
  inhale: [8, 40, 12, 40, 16, 40, 22], exhale: [22, 40, 16, 40, 10], hold: [6] };
const HAPTIC_RANK = { press: 0, hold: 0, detent: 1, tick: 1, notch: 2, swipe: 2, inhale: 2, exhale: 2, ok: 3, warn: 4, heavy: 4, done: 5 };
const HAPTIC_OUTCOME = new Set(['ok', 'done', 'warn', 'heavy', 'inhale', 'exhale']);
let lastBuzz = { t: 0, r: -1 };
function buzz(kind) {
  const mode = S?.settings?.haptics || 'full';
  const now = performance.now(), r = HAPTIC_RANK[kind] ?? 1;
  if (now - lastBuzz.t < 90 && r <= lastBuzz.r) return;
  // The press already answered this touch: the tick of the choice it makes would be a second buzz for one tap.
  if (kind === 'tick' && lastBuzz.r === 0 && now - lastBuzz.t < 320) return;
  lastBuzz = { t: now, r };
  sfx(kind);
  // A buzz is kept for something that happened (saved, finished, refused, removed) and for a dial passing a step under
  // the finger. A finger landing on a button and a choice changing are seen, not felt: buzzing for them made every
  // touch vibrate. Subtle keeps only the outcomes.
  if (kind === 'press' || kind === 'tick' || kind === 'hold') return;
  if (mode === 'off' || (mode === 'subtle' && !HAPTIC_OUTCOME.has(kind))) return;
  if (NATIVE && nat('haptic', kind) === true) return;
  try { navigator.vibrate?.(HAPTIC[kind] || 8); } catch (e) { /* no vibration here */ }
}
// ---------- sounds ----------
// Short tones made on the spot (no sound files), one for each haptic, so a sound always means what its buzz means:
// press a soft click under the finger, tick and detent a faint tick, swipe a quick rising sweep, ok a two-note rise,
// done a three-note chord, warn a falling pair, heavy a low thump. The strap has its own: a rising fifth when it
// connects, the same falling when it drops, a bell when a measurement starts, and on the breathing pacer a low note
// to breathe in and a lower one to breathe out, so the pacer can be followed with the eyes closed.
// Key moments plays the saves, finishes, refusals, removals and strap cues; Every touch adds press, tick and swipe.
//
// Why a sound can stay silent, each one checked and said by the test button in You › Feel (sfxWhy):
// - the browser lets a page make sound only after a tap: the first tap anywhere unlocks it (audioUnlock below);
// - inside the app, the phone on vibrate or silent (the alert slider) means quiet, unless you choose otherwise;
// - the tones go out at the phone's media volume, so media volume 0 is silence.
const SFX = {
  press: [[2400, 0, .018, .05, 'triangle']],
  detent: [[3000, 0, .014, .035, 'triangle']],
  notch: [[2000, 0, .022, .07, 'triangle']],
  hold: [[1200, 0, .03, .04, 'sine']],
  tick: [[1760, 0, .03, .06, 'sine']],
  swipe: [[880, 0, .1, .07, 'sine', 1480]],
  ok: [[880, 0, .14, .2], [1318.5, .06, .2, .18]],
  done: [[1046.5, 0, .5, .17], [1318.5, .07, .5, .15], [1568, .14, .7, .15]],
  warn: [[466, 0, .16, .2, 'triangle'], [370, .11, .22, .2, 'triangle']],
  heavy: [[180, 0, .22, .28, 'sine', 90]],
  connect: [[659.3, 0, .22, .18], [987.8, .09, .35, .18]],
  lost: [[987.8, 0, .2, .18], [659.3, .1, .35, .18]],
  start: [[1568, 0, .9, .14], [3136, 0, .5, .03]],
  inhale: [[392, 0, 1.1, .12, 'sine', 523.3]], exhale: [[392, 0, 1.3, .11, 'sine', 293.7]],
};
const SFX_KEY = new Set(['ok', 'done', 'warn', 'heavy', 'connect', 'lost', 'start', 'inhale', 'exhale']);
const SFX_VOL = { soft: 0.45, normal: 1, loud: 1.8 };
let actx = null, phoneAt = 0, phone = null;
// What the phone says about sound, asked at most every 3 seconds (the alert slider can move at any time).
function phoneAudio() {
  if (!NATIVE) return null;
  const now = Date.now();
  if (now - phoneAt > 3000 || !phone) { phoneAt = now; phone = parse(nat('audio')) || { ringer: nat('ringer') || 'normal', media: null }; }
  return phone;
}
// Why a sound would not be heard now, or '' if it would.
function sfxWhy(kind = 'ok') {
  const mode = S?.settings?.sound || 'key';
  if (mode === 'off') return 'off';
  if (mode === 'key' && !SFX_KEY.has(kind)) return 'key';
  const p = phoneAudio();
  if (p && S?.settings?.sndRing !== 'always' && (p.ringer === 'silent' || p.ringer === 'vibrate')) return p.ringer;
  if (p && p.media === 0) return 'media';
  if (!actx || actx.state !== 'running') return 'locked';
  return '';
}
function sfx(kind) {
  const notes = SFX[kind], why = sfxWhy(kind);
  if (!notes || (why && why !== 'locked')) return why;
  try {
    actx ||= new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    if (actx.state !== 'running') actx.resume().catch(() => {}); // refused until a tap: the next sound tries again
    const t0 = actx.currentTime + .005, out = actx.createGain();
    out.gain.value = SFX_VOL[S?.settings?.sndVol] || 1; out.connect(actx.destination);
    for (const [f, at, len, vol, type = 'sine', to] of notes) {
      const o = actx.createOscillator(), g = actx.createGain(), t = t0 + at;
      o.type = type; o.frequency.setValueAtTime(f, t);
      if (to) o.frequency.exponentialRampToValueAtTime(to, t + len * .8);
      // A quick rise and an exponential fall: a struck tone, not a beep.
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + Math.min(.008, len / 3)); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + len + .02);
    }
  } catch (e) { return 'none'; }
  return why;
}
// The first tap (and the first after the phone suspended audio, as it does in the background) unlocks sound:
// the audio context is made or resumed inside the tap itself, which is the only moment a browser allows it.
// A silent sample is played so the phone's audio path is already awake when the first real tone comes.
function audioUnlock() {
  if (S?.settings?.sound === 'off' || (actx && actx.state === 'running')) return;
  // Where audio stays suspended (no output, a WebView that refuses), not tried again on every tap: making the context
  // is a long task inside the touch handler.
  const now = performance.now();
  if (actx && now - (audioUnlock.t || 0) < 3000) return;
  audioUnlock.t = now;
  try {
    actx ||= new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    actx.resume().catch(() => {}); // refused until a tap: the next sound tries again
    const b = actx.createBuffer(1, 1, 22050), src = actx.createBufferSource();
    src.buffer = b; src.connect(actx.destination); src.start(0);
  } catch (e) { /* no audio here */ }
}
// Done once the tap's movement has settled and the phone is idle, not inside it or during the movement: Chromium lets a page start sound at any time after a tap (sticky
// activation), and making the audio context is a long task that would delay what the tap shows.
for (const t of ['pointerup', 'touchend', 'keydown', 'click']) document.addEventListener(t, () => { if (!(actx && actx.state === 'running') && !audioUnlock.q) { audioUnlock.q = true; whenStill(() => { audioUnlock.q = false; audioUnlock(); }); } }, { capture: true, passive: true });
// Work a touch asks for (a save, a redraw) runs after the next frame has been drawn, so what the finger did shows
// first and the work never sits inside the touch handler.
// Focus a field from a script and bring up the keyboard with it (the app asks Android for it: Bridge.kt keyboard).
function typeIn(el) {
  if (!el) return;
  try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); }
  if (document.activeElement === el && typeof nat === 'function') nat('keyboard');
}
function afterFrame(fn) { requestAnimationFrame(() => setTimeout(fn, 0)); }
// Whether something on screen is moving: a spring or a number counting (they mark MOVE.t on each frame) or a CSS
// transition or animation that ends. Work that can wait (the other tabs worked out ahead, the save's write) waits
// for it, since a long task in the middle of a movement is a visible stutter.
const MOVE = { t: 0 };
function moving() {
  const now = performance.now();
  if (now - MOVE.t < 120) return true;
  // Asking the page for its animations walks every element: the answer is kept for 100 ms.
  if (now - (MOVE.askedAt || 0) < 100) return MOVE.css;
  MOVE.askedAt = now;
  try { MOVE.css = document.getAnimations().some(a => a.playState === 'running' && a.effect?.getComputedTiming?.().iterations !== Infinity); } catch (e) { MOVE.css = false; }
  return MOVE.css;
}
// Work that can wait, done once nothing is moving and the phone is idle (at most `most` ms later).
function whenStill(fn, most = 2000) {
  const t0 = performance.now(), idle = self.requestIdleCallback || (f => setTimeout(() => f({ timeRemaining: () => 8 }), 50));
  const go = () => idle(() => { if (moving() && performance.now() - t0 < most) go(); else fn(); }, { timeout: 400 });
  go();
}
// A long list worked through in slices of a few milliseconds, each in an idle moment with nothing moving, so building
// an index of thousands of foods never holds up a frame. Resolves when every item is done.
function sliced(items, each, ms = 6) {
  return new Promise(ok => {
    let i = 0;
    const step = () => {
      const end = performance.now() + ms;
      while (i < items.length && performance.now() < end) each(items[i++]);
      if (i < items.length) whenStill(step, 600); else ok();
    };
    whenStill(step, 600);
  });
}
function motionOK() {
  const m = S?.settings?.motion || 'system';
  return m === 'full' || (m === 'system' && !matchMedia('(prefers-reduced-motion: reduce)').matches);
}

// ---------- moving between screens ----------
// A new screen is there on the next frame: no snapshot of the old one first (the View Transitions API captures the
// whole screen before it can draw the new one, which a phone feels as lag). It fades in over a sixth of a second;
// a page pushed on top slides in a little from the side it came from. dir is 'fwd', 'back', 'push' or 'pop'.
function transition(dir, fn) {
  // A tap on a ring or card that opens this screen morphs into it instead (depth.js).
  if (typeof morphRun === 'function' && morphRun(fn)) return;
  fn();
  if (motionOK() && !document.hidden) fresh(dir);
}
function fresh(dir) {
  const v = $('#view');
  if (!v || !motionOK()) return;
  v.classList.remove('fresh'); void v.offsetWidth;
  v.dataset.dir = dir || ''; v.classList.toggle('fixkids', !!v.querySelector(':scope > .addfoot')); v.classList.add('fresh');
  clearTimeout(fresh.t); fresh.t = setTimeout(() => v.classList.remove('fresh'), 400);
}

// ---------- toast ----------
let toastFn = null;
function toast(msg, ms = 2400, action = null) {
  const t = $('#toast');
  if (!t) return;
  t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button type="button">${esc(action.label)}</button>` : ''}`;
  toastFn = action?.fn || null;
  t.classList.remove('show'); void t.offsetWidth; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.classList.remove('show'); toastFn = null; }, ms);
}
// After anything is removed: one tap puts it back.
function undoable(msg, undo) { buzz('heavy'); toast(msg, 6000, { label: 'Undo', fn: () => { undo(); save(); render(); buzz('tick'); toast('Put back'); } }); }
document.addEventListener('click', e => {
  if (!e.target.closest('#toast button') || !toastFn) return;
  const fn = toastFn; toastFn = null; $('#toast').classList.remove('show'); fn();
});

// ---------- sheets ----------
// A sheet that is not its own address (editing an entry, a confirmation) sits on the history stack, so the
// phone's back gesture closes it like any other screen.
let pop = null, popKey = '';
// A sheet opened while one is up (the next night, beside the list on a tablet) takes its place in history.
function openPop(p) { if (pop && history.state?.pop) history.replaceState({ pop: 1 }, ''); else history.pushState({ pop: 1 }, ''); pop = p; buzz('tick'); if (!(typeof morphRun === 'function' && morphRun(renderSheet))) renderSheet(); }
function closePop() { if (!pop) return; if (history.state?.pop) history.back(); else { pop = null; render(); } }
// Closing a sheet changes no figure (a sheet that saved something has already cleared them, in save()): the page is
// drawn again from the figures it already had, not worked out afresh.
addEventListener('popstate', () => { if (pop) { pop = null; renderView(); } });
// The sheet slides in only when it first appears, not on every re-render while it is open.
function sheetEntered() {
  const sh = $('#sheet .sheet'), key = sh ? (sh.dataset.key || sh.getAttribute('aria-label')) : '';
  // A sheet a card morphs into (depth.js) grows from the card instead of rising.
  // A sheet that peeks out of a held card (zones.js) is moved by the finger instead.
  if (sh && key !== popKey && motionOK() && !(typeof morphing === 'function' && morphing()) && !(typeof PEEK !== 'undefined' && PEEK.on)) { sheetOrigin(sh); sh.classList.add('enter'); sheetGuard(); }
  popKey = key;
}
// Dragging a sheet down to dismiss it lives in motion.js, with the rest of the physics.

addEventListener('keydown', e => { if (e.key === 'Escape') { if (pop) closePop(); else if (overlay) goBack(); } });

// ---------- swipes in the content ----------
// Sideways in the content belongs to the thing under the finger, never to the page: the page itself moves only from
// its header band (zones.js). One rule for every row: left takes it away, right adds. Left past a third of a row
// marked data-swipe removes it, with Undo; right on a row that also has data-again (a logged food) logs it again, and
// right on a food in the add list opens any amount. What a swipe will do shows behind the row as it moves, in its
// colour, and turns solid with a detent when letting go would do it. The row follows the finger exactly; let go and
// it carries the finger's speed into a spring, so a flick travels and a slow drag settles; a finger landing on a row
// that is still moving catches it where it is. Nothing starts at the very edges, which belong to the phone's own back
// gesture.
// Android 15's back gesture (OxygenOS included) takes about 24 dp in from either edge, wider at its higher
// sensitivities: nothing of the app's starts there, rows included, so a back swipe never also deletes a row.
const EDGE = 28;
function edgeTouch(x) { return x < EDGE || x > innerWidth - EDGE; }
(() => {
  let st = null;
  const place = (el, x) => { el._x = x; el.style.transition = 'none'; el.style.transform = Math.abs(x) > 0.1 ? `translate3d(${x.toFixed(1)}px, 0, 0)` : ''; };
  const home = (el, v, after) => {
    el._anim = springRun({ from: el._x || 0, to: 0, v, w: 'medium', onUpdate: x => place(el, x),
      onDone: () => { el._anim = null; el.style.transform = ''; requestAnimationFrame(() => { if (!el._anim) el.style.transition = ''; }); el.classList.remove('swiping'); after?.(); } });
  };
  document.addEventListener('touchstart', e => {
    st = null;
    if (e.touches.length !== 1) return;
    const t = e.touches[0], x = t.clientX;
    // A finger landing while the page is being turned catches the page (zones.js), not the row under it.
    if (edgeTouch(x) || pagerBusy() || e.target.closest('#toast, input, select, textarea')) return;
    const row = e.target.closest('[data-swipe]'), food = !row && e.target.closest('.foods li[data-press]');
    const el = row || (food && !e.target.closest('button') ? food : null);
    if (!el) return;
    // Caught on its way home: it stops under the finger.
    const caught = !!el._anim && Math.abs(el._x || 0) > 1;
    el._anim?.stop(); el._anim = null;
    el.getAnimations?.().forEach(a => a.cancel());
    st = { kind: row ? 'row' : 'amount', el, x0: x - (caught ? el._x : 0), y0: t.clientY, tr: tracker(), axis: caught ? 'x' : null };
    if (caught) { st.w = el.offsetWidth; el.style.transition = 'none'; el.classList.add('swiping'); }
    st.tr.add(x, t.clientY);
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (!st) return;
    const t = e.touches[0], dx = t.clientX - st.x0, dy = t.clientY - st.y0;
    st.tr.add(t.clientX, t.clientY);
    if (!st.axis) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      st.axis = Math.abs(dx) > Math.abs(dy) * 1.4 ? 'x' : 'y';
      if (st.axis === 'y') { st = null; return; }
      st.el.style.transition = 'none';
      // Read once: a size read on every move after the row has moved would make the browser lay the page out again
      // for each touch event, which is what drops frames on a phone.
      if (st.kind === 'row') { st.w = st.el.offsetWidth; st.el.classList.add('swiping'); }
    }
    st.dx = dx;
    if (st.kind === 'amount') {
      const d = Math.max(0, dx), r = d < 70 ? d : 70 + rubber(d - 70, 120);
      place(st.el, r);
      const now = d > 64;
      if (now !== !!st.armed) { st.armed = now; st.el.classList.toggle('pressing', now); buzz('detent'); }
    } else {
      const two = st.el.dataset.swipe === 'hrresdone', w = st.w, again = !two && dx > 0 && st.el.dataset.again;
      // Right on a row that adds: it follows to the line, then gives like a rubber band (the row stays; only its copy
      // is logged). Right on a row that only removes: a short stretch, nothing more.
      const d = two || dx < 0 ? dx : again ? (dx < w * 0.33 ? dx : w * 0.33 + rubber(dx - w * 0.33, 160)) : rubber(dx, 60);
      place(st.el, d);
      const now = Math.abs(dx) > w * (two ? 0.28 : 0.33) && (two || again || dx < 0);
      st.el.classList.toggle('armed', now && !again);
      st.el.classList.toggle('armr', now && !!again);
      if (now !== !!st.armed) { st.armed = now; buzz('detent'); }
    }
  }, { passive: true });
  const end = cancel => {
    if (!st || !st.axis) { st = null; return; }
    const { kind, el, dx = el._x || 0, w = 0 } = st, v = cancel ? 0 : st.tr.v()[0], to = dx + project(v);
    st = null;
    if (kind === 'amount') {
      el.classList.remove('pressing');
      const go = !cancel && dx > 64;
      home(el, v);
      if (go && PRESS.food) { buzz('ok'); PRESS.food(el); }
      return;
    }
    const two = el.dataset.swipe === 'hrresdone', again = !two && dx > 0 && el.dataset.again;
    // Where the flick would carry it decides, so a short fast flick commits and a long slow drag let go early does not.
    const go = !cancel && (two ? Math.abs(to) > w * 0.4 : again ? dx > w * 0.33 || (to > w * 0.5 && dx > 40) : dismissed(-dx, -v, w) && dx < -20);
    el.classList.remove('armed', 'armr');
    if (go && again) {
      // The row springs home and its copy is logged: it stays, so there is nothing to put back but the new entry.
      // The save and the redraw wait until it is home, so they never cost a frame of the spring.
      buzz('swipe');
      home(el, v, () => { if (el.isConnected) SWIPE[el.dataset.again]?.(el); });
    } else if (go) {
      buzz('swipe');
      const dir = Math.sign(to) || -1, fire = () => { el.classList.remove('swiping'); if (!el.isConnected) return; const f = SWIPE[el.dataset.swipe]; if (f) f(el); else el.style.transform = el.style.opacity = ''; };
      // Off the side at the flick's speed, then the space it leaves closes up, as a flung card's does, and only then
      // does it leave the data (and the redraw that follows lands when nothing is moving).
      el._anim = springRun({ from: dx, to: dir * w * 1.1, v: dir < 0 ? Math.min(v, -900) : Math.max(v, 900), w: 'medium', out: true, eps: 3,
        onUpdate: x => { place(el, x); el.style.opacity = (1 - Math.min(1, Math.abs(x) / w)).toFixed(3); },
        onDone: () => {
          el._anim = null;
          if (el.tagName !== 'LI' || !el.isConnected || !motionOK()) return fire();
          // The row leaves the layout at once and the rows below glide up (FLIP), then it leaves the data.
          flipRun(() => { el.style.display = 'none'; });
          fire();
        } });
    } else home(el, v);
  };
  document.addEventListener('touchend', () => end(false));
  // A touch the phone took back (its own back gesture, a call) is not a release: whatever moved springs home.
  document.addEventListener('touchcancel', () => end(true));
})();
SWIPE.hrresdone = () => hrAct('hrresdone');
// The first time a row that goes both ways is on screen, it shows once what is behind it: a nudge left, then right,
// and never again on this phone. A touch on it stops the nudge at once.
function swipePeek() {
  if (swipePeek.done || !motionOK() || document.hidden) return;
  try { if (localStorage.getItem('health.peek')) { swipePeek.done = true; return; } } catch (e) { return; }
  const el = document.querySelector('#view li[data-again]');
  if (!el?.animate) return;
  const r = el.getBoundingClientRect();
  if (r.top < 60 || r.bottom > innerHeight - 90) return;
  swipePeek.done = true;
  try { localStorage.setItem('health.peek', '1'); } catch (e) { /* shown again next time, nothing worse */ }
  el.classList.add('swiping');
  const a = el.animate([{ transform: 'none' }, { transform: 'translateX(-54px)', offset: 0.28 }, { transform: 'none', offset: 0.5 },
    { transform: 'translateX(54px)', offset: 0.78 }, { transform: 'none' }], { duration: 1700, delay: 700, easing: 'cubic-bezier(.45, 0, .25, 1)' });
  const off = () => el.classList.remove('swiping');
  a.onfinish = off; a.oncancel = off;
}

// ---------- the ruler ----------
// [data-scrub] is a tape of ticks under a fixed needle. Dragging moves the tape; each step that passes the needle
// ticks, and the value is handed to SCRUB[kind] as it changes. Let go fast and it keeps rolling, slowing down, and
// settles on a step. Arrow keys move it one step.
const SCRUB = {};
function scrubTo(kind, v) {
  const el = document.querySelector(`[data-scrub="${kind}"]`);
  if (!el || el.dataset.drag) return;
  const { step, min, max, px } = el.dataset, x = -((clamp(v, +min, +max) - +min) / +step) * +px;
  el.dataset.v = v; el.setAttribute('aria-valuenow', v);
  const tape = el.firstElementChild; tape.style.transition = 'transform .45s var(--spring)'; tape.style.transform = `translateX(${x.toFixed(1)}px)`;
}
(() => {
  let g = null;
  const geo = el => ({ step: +el.dataset.step, min: +el.dataset.min, max: +el.dataset.max, px: +el.dataset.px });
  const place = (el, off) => { el.firstElementChild.style.transform = `translateX(${off.toFixed(1)}px)`; };
  const valAt = (G, off) => clamp(Math.round(-off / G.px) * G.step + G.min, G.min, G.max);
  const emit = (el, v) => {
    v = +v.toFixed(4);
    if (v === +el.dataset.v) return;
    el.dataset.v = v; el.setAttribute('aria-valuenow', v); buzz('detent'); SCRUB[el.dataset.scrub]?.(v);
  };
  document.addEventListener('pointerdown', e => {
    const el = e.target.closest('[data-scrub]');
    if (!el) return;
    const G = geo(el), off0 = -((+el.dataset.v - G.min) / G.step) * G.px;
    g = { el, G, x0: e.clientX, off0, off: off0, last: [[performance.now(), e.clientX]], id: e.pointerId };
    el.dataset.drag = '1'; el.firstElementChild.style.transition = 'none';
    try { el.setPointerCapture(e.pointerId); } catch (err) { /* not capturable */ }
    cancelAnimationFrame(el._roll);
  });
  document.addEventListener('pointermove', e => {
    if (!g || e.pointerId !== g.id) return;
    const { G } = g, lo = -((G.max - G.min) / G.step) * G.px;
    let off = g.off0 + (e.clientX - g.x0);
    off = off > 0 ? off * 0.3 : off < lo ? lo + (off - lo) * 0.3 : off;
    g.off = off; place(g.el, off); emit(g.el, valAt(G, off));
    g.last.push([performance.now(), e.clientX]); if (g.last.length > 5) g.last.shift();
  });
  const end = e => {
    if (!g || (e.pointerId != null && e.pointerId !== g.id)) return;
    const { el, G } = g, L = g.last, dt = L.length > 1 ? L[L.length - 1][0] - L[0][0] : 0;
    let v = dt > 0 ? (L[L.length - 1][1] - L[0][1]) / dt : 0, off = g.off;
    const lo = -((G.max - G.min) / G.step) * G.px;
    g = null;
    const settle = () => {
      const target = clamp(Math.round(off / G.px) * G.px, lo, 0);
      el.firstElementChild.style.transition = 'transform .4s var(--spring)'; place(el, target); emit(el, valAt(G, target)); delete el.dataset.drag;
    };
    if (Math.abs(v) < 0.25 || !motionOK()) return settle();
    let t = performance.now();
    const roll = now => {
      const ms = now - t; t = now;
      off = clamp(off + v * ms, lo, 0); v *= Math.pow(0.994, ms);
      place(el, off); emit(el, valAt(G, off));
      if (Math.abs(v) > 0.03 && off > lo && off < 0) el._roll = requestAnimationFrame(roll); else settle();
    };
    el._roll = requestAnimationFrame(roll);
  };
  document.addEventListener('pointerup', end); document.addEventListener('pointercancel', end);
  document.addEventListener('keydown', e => {
    const el = e.target.closest?.('[data-scrub]');
    if (!el || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    const G = geo(el), v = clamp(+el.dataset.v + (e.key === 'ArrowRight' ? G.step : -G.step), G.min, G.max);
    emit(el, v); scrubTo(el.dataset.scrub, v);
  });
})();

// ---------- reading a chart ----------
// A chart drawn with read (ui.js chart) can be touched or dragged: a cursor follows the finger from day to day, ticks
// on each one, and the top line reads that day. Arrow keys step it.
(() => {
  let g = null;
  const at = (el, i) => {
    const R = JSON.parse(el.dataset.read), [l, r] = el.dataset.x.split(',').map(Number), n = R.length;
    i = clamp(i, 0, n - 1);
    if (i === +el.dataset.i) return;
    el.dataset.i = i;
    el.querySelector('.cur').style.transform = `translateX(${(l + (n > 1 ? i / (n - 1) : 0.5) * (r - l)).toFixed(1)}px)`;
    el.querySelector('.rdout').textContent = R[i]; buzz('detent');
  };
  const fromX = (el, x) => {
    const b = el.getBoundingClientRect(), [l, r, w] = el.dataset.x.split(',').map(Number), n = JSON.parse(el.dataset.read).length;
    return Math.round(((x - b.left) / b.width * w - l) / (r - l) * (n - 1));
  };
  document.addEventListener('pointerdown', e => {
    const el = e.target.closest?.('svg.rd');
    if (!el) return;
    g = { el, id: e.pointerId }; el.classList.add('on');
    try { el.setPointerCapture(e.pointerId); } catch (err) { /* not capturable */ }
    at(el, fromX(el, e.clientX));
  });
  document.addEventListener('pointermove', e => { if (g && e.pointerId === g.id) at(g.el, fromX(g.el, e.clientX)); });
  const end = e => { if (g && e.pointerId === g.id) { g.el.classList.remove('on'); g = null; } };
  document.addEventListener('pointerup', end); document.addEventListener('pointercancel', end);
  document.addEventListener('keydown', e => {
    const el = e.target.closest?.('svg.rd');
    if (!el || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault(); at(el, +el.dataset.i + (e.key === 'ArrowRight' ? 1 : -1));
  });
})();

// ---------- pull to refresh ----------
// From the top of any tab, pull down: the page stretches after the finger on a rubber band, a ring fills as it nears
// the line and ticks when it crosses it, and letting go there fetches everything at once while the page holds open
// a little. What came in shows in the indicator itself (depth.js ptrDone). Only transforms move.
const PTR_AT = 64;
(() => {
  let y0 = null, x0 = 0, armed = false, active = false, pull = 0;
  const el = () => $('#ptr');
  const blocked = t => document.body.classList.contains('sheet-open') || document.body.classList.contains('adding') || document.body.classList.contains('setting')
    || t.closest('input, textarea, select, [data-fling], .callout, .banner, #toast, .chips, .jumps, .seg, .sheet, .wave, .trace, .cards, .todo, [data-swipe], .orb, .bx, .scrub, svg.rd, .dial, canvas.liq, #fab, #quick');
  document.addEventListener('touchstart', e => {
    y0 = null;
    if (scrollY > 2 || e.touches.length > 1 || blocked(e.target) || REFRESH.on || pagerBusy()) return;
    y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; armed = false; active = false; pull = 0;
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (y0 == null) return;
    // The header band's pager has the finger (zones.js): this is a page turn, not a pull.
    if (PG.g?.axis === 'x') { y0 = null; return; }
    const dy = e.touches[0].clientY - y0, dx = Math.abs(e.touches[0].clientX - x0), p = el(), v = $('#view');
    if (!active) {
      if (dy > 10 && dy > dx * 1.6 && scrollY <= 2) { active = true; p.classList.add('pull'); if (v) v.style.transition = 'none'; }
      else if (dy < -4 || dx > 14) { y0 = null; return; }
      else return;
    }
    // The further it goes the harder it pulls back, so it never just stops.
    pull = rubber(Math.max(0, dy - 10), 200, 0.9);
    const k = Math.min(1, pull / PTR_AT);
    if (motionOK() && v) v.style.transform = pull > 0.5 ? `translate3d(0, ${(pull * 0.85).toFixed(1)}px, 0)` : '';
    p.style.transform = `translate(-50%, ${pull.toFixed(1)}px) scale(${(0.6 + 0.4 * k).toFixed(3)})`;
    p.style.opacity = Math.min(1, pull / 30).toFixed(2);
    p.style.setProperty('--p', k.toFixed(3));
    p.style.setProperty('--turn', `${(pull / PTR_AT * 220).toFixed(0)}deg`);
    const now = pull >= PTR_AT;
    if (now !== armed) { armed = now; p.classList.toggle('armed', armed); buzz('detent'); }
  }, { passive: true });
  const end = () => {
    if (y0 == null) return;
    y0 = null;
    const p = el(), v = $('#view');
    if (!active) return;
    active = false; p.classList.remove('pull', 'armed');
    if (v) v.style.transition = '';
    if (armed) { if (motionOK() && v) v.style.transform = `translate3d(0, ${PTR_AT - 8}px, 0)`; refreshAll(); }
    else { if (v) v.style.transform = ''; ptrSpin(false); }
    armed = false;
  };
  document.addEventListener('touchend', end); document.addEventListener('touchcancel', end);
})();
function ptrSpin(on) {
  const p = $('#ptr');
  if (!p) return;
  p.classList.toggle('spin', on);
  p.style.transform = on ? `translate(-50%, ${PTR_AT - 8}px)` : '';
  p.style.opacity = on ? '1' : '';
  if (on) p.style.setProperty('--p', '1');
  // Done: the page springs back up from where the pull held it.
  if (!on && !p.classList.contains('said')) { const v = $('#view'); if (v && v.style.transform.startsWith('translate3d(0,')) v.style.transform = ''; }
}

// ---------- press and hold ----------
// Removing data takes a deliberate 0.9-second hold; the button fills as you hold it.
(() => {
  let timer = null, el = null, fired = false;
  const stop = () => { clearTimeout(timer); timer = null; el?.classList.remove('holding'); el = null; };
  document.addEventListener('pointerdown', e => {
    const b = e.target.closest('[data-hold]');
    if (!b || b.disabled) return;
    el = b; fired = false; b.classList.add('holding'); buzz('tick');
    timer = setTimeout(() => { const a = b.dataset.hold; stop(); fired = true; buzz('heavy'); (ACT_HOLD[a] || ACT[a])?.(b); }, 900);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => document.addEventListener(t, e => { if (el && (t !== 'pointerleave' || e.target === el)) stop(); }, true));
  document.addEventListener('click', e => {
    if (!e.target.closest('[data-hold]')) return;
    e.preventDefault();
    if (fired) { fired = false; return; }
    toast('Press and hold to confirm');
  });
})();

// ---------- long press ----------
// Holding anything marked data-press for 0.45 s opens its fuller choice (a food: any amount, any meal; a logged
// entry: everything about it). A plain tap still does the quick thing. The finger must stay put: a scroll or a
// swipe that starts on the row cancels it, and the click that ends a long press is swallowed.
const PRESS = {};      // what a long press on [data-press] does, filled in by each screen
let pressed = false;
(() => {
  let t = null, x0 = 0, y0 = 0, el = null;
  const stop = () => { clearTimeout(t); t = null; el?.classList.remove('pressing'); el = null; };
  document.addEventListener('pointerdown', e => {
    const b = e.target.closest('[data-press]');
    if (!b || e.target.closest('button.step, .x, input, select, textarea') || e.button > 0) return;
    stop(); el = b; x0 = e.clientX; y0 = e.clientY; pressed = false;
    b.classList.add('pressing');
    t = setTimeout(() => { const f = PRESS[b.dataset.press]; stop(); if (!f) return; pressed = true; buzz(f.buzz || 'ok'); f(b); }, 450);
  }, { passive: true });
  document.addEventListener('pointermove', e => { if (el && Math.hypot(e.clientX - x0, e.clientY - y0) > 9) stop(); }, { passive: true });
  ['pointerup', 'pointercancel', 'scroll'].forEach(x => document.addEventListener(x, stop, { capture: true, passive: true }));
  // If no click follows the long press (the finger slid off), the next real tap must not be swallowed.
  document.addEventListener('pointerup', () => { if (pressed) setTimeout(() => { pressed = false; }, 350); }, true);
  document.addEventListener('contextmenu', e => { if (e.target.closest('[data-press]')) e.preventDefault(); });
  document.addEventListener('click', e => { if (pressed) { pressed = false; e.stopPropagation(); e.preventDefault(); } }, true);
})();

// ---------- hold to repeat ----------
// Steppers repeat while held: a short pause, then faster. The button is found again on every step, because
// the screen may have been redrawn underneath it. The click that ends the hold is swallowed.
let repeated = '';
(() => {
  let t = null;
  const stop = () => { clearTimeout(t); t = null; };
  document.addEventListener('pointerdown', e => {
    const b = e.target.closest('[data-repeat]');
    if (!b) return;
    const key = b.dataset.repeat;
    let n = 0;
    repeated = '';
    const go = () => { const el = document.querySelector(`[data-repeat="${CSS.escape(key)}"]`); if (!el) return stop(); n++; repeated = key; el.click(); t = setTimeout(go, n < 6 ? 150 : 70); };
    t = setTimeout(go, 420);
  });
  ['pointerup', 'pointercancel'].forEach(x => document.addEventListener(x, stop, true));
})();

// ---------- numbers that move ----------
// Elements with data-to count from data-from; arcs with data-dash ease from their old length to the new one.
const last = {};
function settle() {
  if (!motionOK()) { for (const el of $$('[data-w]')) { el.style.width = el.dataset.w + '%'; delete el.dataset.w; } return; }
  for (const el of $$('[data-to]')) {
    const from = +el.dataset.from, to = +el.dataset.to, fmtf = el.dataset.fmt === 'int' ? fmt : x => r1(x);
    if (!Number.isFinite(from) || from === to) continue;
    const t0 = performance.now(), D = 520;
    el.textContent = fmtf(from);
    const step = t => { MOVE.t = performance.now(); const k = Math.min(1, (t - t0) / D), e = 1 - (1 - k) ** 3; el.textContent = fmtf(from + (to - from) * e); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
  for (const el of $$('[data-dash]')) {
    const to = el.dataset.dash;
    requestAnimationFrame(() => requestAnimationFrame(() => el.setAttribute('stroke-dasharray', `${to} 100`)));
  }
  for (const el of $$('[data-w]')) { const w = el.dataset.w; delete el.dataset.w; requestAnimationFrame(() => requestAnimationFrame(() => { el.style.width = w + '%'; })); }
  for (const el of $$('[data-flash]')) if (el.dataset.flash === FLASH) el.classList.add('flash');
  FLASH = '';
  swipePeek();
}
let FLASH = '';
function flash(id) { FLASH = id; }
// Loaded: this file ran to the end.
(self.LOADED ||= []).push('feel.js');
