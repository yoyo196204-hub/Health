'use strict';
// The day's timeline (#day, #day-YYYYMMDD): one day as a single story on one axis of time, worked out by timeline.js.
// Lanes from the top: what you ate (a dot sized by its kcal, filled by its share of protein; hollow when the time was
// not logged), training and other sessions as blocks, heart rate as a line, steps as a bar an hour, then the clock.
// The night at either end is a wash across every lane. A layer with nothing that day is not drawn at all.
//
// A finger (or a mouse) on the chart puts a cursor there and the readout above says what was so at that moment: heart
// rate, steps that hour, what was going on, and what had been eaten so far. Near an event the cursor is drawn onto it
// with a detent. Two fingers spread the chart from the whole day to a 2-hour window; let go past 45% of the way (or
// with a flick) and it springs to the 2-hour window, else back (the app's one dismiss rule, motion.js DISMISS). A double
// tap, the zoom button or + and - do the same. The header band turns the days (zones.js), as on Food; so do the
// arrows in the header and, with the chart focused, Page Up and Page Down. ← and → on the chart step from event to event.
//
// Drawing: two canvases, one over the other. The lanes are drawn when the day, the size or the zoom changes; a moving
// cursor redraws only the top one. Nothing is drawn unless something changed (one frame each time), nothing is
// allocated per frame (the line's points live in one Float32Array), and with nothing moving no frame is asked for.

const TLV = { k: null, D: null, base: null, top: null, wrap: null, W: 0, H: 0, dpr: 1, lanes: null, col: null, theme: '',
  va: 0, vb: 0, z: 0, zc: 0, cur: null, snap: null, dirty: 0, raf: 0, anim: null, g: null, xs: null, ys: null, read: '' };
const TL_ZOOM = 2 * 36e5;            // the near view: two hours
const TL_SNAP_PX = 14;               // the cursor is drawn to an event this close, in CSS px
const TL_KIND = { lift: 'Strength', workout: 'Workout', cardio: 'Cardio', lab: 'Strap session', check: 'Morning check', wake: 'Woke', bed: 'Asleep', night: 'Asleep' };

function tlCompact(k) { return k.replace(/-/g, ''); }
function tlKeyOf(s) {
  const k = /^\d{8}$/.test(s || '') ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}` : todayKey();
  return /^\d{4}-\d{2}-\d{2}$/.test(k) && k <= todayKey() && !Number.isNaN(new Date(k + 'T12:00').getTime()) ? k : todayKey();
}
function tlData(k) { return cached('TLD' + k, () => tlDay(k)); }

// The way in from Today and Food: an icon in the header, beside the day it opens.
function tlLink(k) { return `<a class="tlgo" href="#day-${tlCompact(k)}" aria-label="${k === todayKey() ? 'Today' : dateLabel(k)} as a timeline">${ic('wave')}</a>`; }

// ---------- the page ----------
function vDay(key) {
  const k = tlKeyOf(key), D = tlData(k), today = todayKey(), nx = shift(k, 1);
  const eyebrow = k === today ? 'Today' : k === shift(today, -1) ? 'Yesterday' : dateLabel(k, { year: 'numeric' });
  const btn = (to, dir) => to > today ? `<button class="nav" disabled aria-label="${dir > 0 ? 'Next' : 'Previous'} day">${ic(dir > 0 ? 'fwd' : 'back')}</button>`
    : `<button class="nav" data-act="tlday" data-v="${to}" aria-label="${dir > 0 ? 'Next' : 'Previous'} day">${ic(dir > 0 ? 'fwd' : 'back')}</button>`;
  const back = `<button class="nav" data-act="close" aria-label="Back">${ic('back')}</button>`;
  const head = masthead(dateLabel(k, { weekday: 'short', day: 'numeric', month: 'short' }), eyebrow,
    { before: back, after: `<span class="tlnav">${btn(shift(k, -1), -1)}${btn(nx, 1)}${D ? `<button class="nav tlzoom" data-act="tlzoom" aria-label="Zoom to two hours" aria-pressed="false">${ic('search')}</button>` : ''}</span>` });
  if (!D) return `${head}<section class="card tlnone">${para('Nothing timed this day.')}</section>`;
  const chips = D.untimed.map(u => u.kind === 'tag' ? `<span class="chip" style="--c:var(--fuel)">${DAYTAGS.find(x => x[0] === u.tag)?.[1] || u.tag}</span>`
    : u.kind === 'weight' ? `<span class="chip" style="--c:var(--body)">${ic('body')}${r1(u.v)} kg</span>`
    : `<span class="chip" style="--c:var(--accent)">${ic('train')}${u.day}</span>`).join('');
  const I = D.insight;
  const ins = I ? `<section class="card tlins" data-t="${I.t}" data-e="${I.end}"><p>${esc(I.text)}</p><p class="sub small">${I.usual ? `${esc(I.usual)} · ` : ''}${why('timeline', 'How')}</p></section>` : '';
  return `${head}<div class="tlgrid">
    <div class="tlmain"><div class="stats tlread" aria-live="polite">${tlReadHtml(D, null)}</div>
      <div class="tlwrap" data-k="${k}" data-keep><canvas class="tlcv" data-k="${k}" aria-hidden="true"></canvas><canvas class="tlcur" data-k="${k}" tabindex="0" role="slider" aria-label="Time of day" aria-valuemin="${D.a}" aria-valuemax="${D.b}" aria-valuenow="${D.a}"></canvas></div></div>
    <div class="tlside">${chips ? `<div class="chips tlchips">${chips}</div>` : ''}${ins}</div></div>`;
}

// What the readout says: at the cursor, or with none the day as a whole. Figures only, each with its unit.
function tlReadHtml(D, x) {
  const cell = (v, u) => `<div><b class="num">${v}</b><span class="sub">${u}</span></div>`;
  if (x == null) {
    const meals = D.ev.filter(e => e.kind === 'meal'), kcal = meals.reduce((n, e) => n + e.kcal, 0), p = meals.reduce((n, e) => n + e.p, 0);
    const st = D.steps ? D.steps.reduce((n, s) => n + s.v, 0) : null, hv = D.hr ? D.hr.v : null;
    return [cell(D.wake != null ? tlClock(D.wake) : DASH, 'woke'), D.hr ? cell(`${Math.min(...hv)}–${Math.max(...hv)}`, 'bpm') : '',
      st != null ? cell(fmt(st), 'steps') : '', meals.length ? cell(fmt(kcal), `kcal · ${p} g protein`) : ''].join('');
  }
  const R = tlRead(D, x), on = TLV.snap?.e || R.on[R.on.length - 1] || null;
  return [cell(tlClock(x), on ? tlLabel(on) : DASH), D.hr ? cell(R.hr ? R.hr.v : DASH, 'bpm') : '', D.steps ? cell(R.steps ? fmt(R.steps.v) : 0, 'steps this hour') : '',
    cell(fmt(R.kcal), `kcal · ${R.p} g protein so far`)].join('');
}
function tlLabel(e) {
  if (e.kind === 'meal') return `${mealName(e.m)} · ${fmt(e.kcal)} kcal · ${e.p} g${e.approx ? ' · time not logged' : ''}`;
  if (e.kind === 'lift') return `${TL_KIND.lift} ${e.day} · ${plural(e.sets, 'set')}`;
  if (e.kind === 'workout') return esc(e.k);
  if (e.kind === 'cardio') return `${TL_KIND.cardio}${e.avg ? ` · avg ${e.avg}` : ''}`;
  if (e.kind === 'check') return `${TL_KIND.check} · ${e.rmssd} ms`;
  if (e.kind === 'night') return `${TL_KIND.night} · ${e.h} h`;
  return TL_KIND[e.kind] || '';
}

// ---------- geometry ----------
// The lanes for a width: [name, top, height]. Taller on a wide screen; only the lanes that have something in them.
function tlLanes(D, W) {
  const wide = W >= 640, L = {}; let y = 6;
  const has = k => D.ev.some(e => e.kind === k);
  if (has('meal') || has('check')) { L.ev = [y, wide ? 56 : 46]; y += L.ev[1]; }
  if (['lift', 'workout', 'cardio', 'lab'].some(has)) { L.blk = [y + 4, 16]; y += 26; }
  if (D.hr) { L.hr = [y + 6, wide ? Math.round(clamp(Math.min(W * 0.3, innerHeight * 0.3), 120, 300)) : 104]; y += L.hr[1] + 12; }
  if (D.steps) { L.st = [y + 4, wide ? 64 : 46]; y += L.st[1] + 8; }
  L.ax = [y + 2, 18]; y += 22;
  return { L, H: y };
}
function tlX(t) { return (t - TLV.va) / (TLV.vb - TLV.va) * TLV.W; }
function tlT(x) { return TLV.va + x / TLV.W * (TLV.vb - TLV.va); }
// The window for zoom z (0 the whole day, 1 two hours), around zc: spans are eased in log space, so the zoom feels even.
function tlWindow() {
  const D = TLV.D, whole = D.b - D.a, span = Math.exp(Math.log(whole) + (Math.log(Math.min(whole, TL_ZOOM)) - Math.log(whole)) * clamp(TLV.z, -0.15, 1.15));
  const c = clamp(TLV.zc, D.a + span / 2, D.b - span / 2);
  TLV.va = span >= whole ? D.a - (span - whole) / 2 : c - span / 2; TLV.vb = TLV.va + span;
}
function tlColors() {
  const cs = getComputedStyle(document.documentElement), v = n => cs.getPropertyValue(n).trim();
  return { ink: v('--ink'), soft: v('--soft'), faint: v('--faint'), line: v('--line2'), heart: v('--heart'), move: v('--move'), fuel: v('--fuel'),
    pro: v('--pro'), sleep: v('--sleep'), accent: v('--accent'), bg: v('--bg'), body: v('--body'), font: v('--sans') || 'system-ui' };
}

// ---------- drawing ----------
function tlSize(cv, W, H, dpr) {
  const w = Math.round(W * dpr), h = Math.round(H * dpr);
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  cv.style.height = H + 'px';
}
// The lanes, for the window TLV.va … TLV.vb.
function tlDrawBase(cv, D, W, H, lanes, C) {
  const g = cv.getContext('2d'), dpr = TLV.dpr, L = lanes.L;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  const X = t => (t - TLV.va) / (TLV.vb - TLV.va) * W, inView = (a, b) => b >= TLV.va && a <= TLV.vb;
  // The night at either end, and the sentence's stretch, as washes behind everything.
  g.globalAlpha = 0.12; g.fillStyle = C.sleep;
  for (const e of D.ev) if (e.kind === 'night' && inView(e.t, e.end)) g.fillRect(X(e.t), 0, X(e.end) - X(e.t), L.ax[0]);
  if (D.bed != null) g.fillRect(X(D.bed), 0, W - X(D.bed) + 1, L.ax[0]);
  const I = D.insight;
  if (I && inView(I.t, I.end)) { g.globalAlpha = 0.09; g.fillStyle = I.kind === 'protein' ? C.fuel : C.move; g.fillRect(X(I.t), 0, X(I.end) - X(I.t), L.ax[0]); }
  g.globalAlpha = 1;
  // Hours: a hairline at each, a label where there is room.
  const span = TLV.vb - TLV.va, step = span <= 3 * 36e5 ? 15 * 60000 : span <= 8 * 36e5 ? 36e5 : span <= 16 * 36e5 ? 2 * 36e5 : 3 * 36e5;
  g.font = `600 11px ${C.font}`; g.textAlign = 'center'; g.textBaseline = 'top';
  g.strokeStyle = C.line; g.lineWidth = 1;
  // Steps are on the clock: from the first whole hour before the window, by real time (a 25-hour day labels 01:00 twice).
  const d0 = new Date(TLV.va); d0.setMinutes(0, 0, 0);
  for (let t = d0.getTime(); t <= TLV.vb; t += step) {
    if (t < TLV.va) continue;
    const x = Math.round(X(t)) + 0.5, d = new Date(t), lab = hm(d.getHours() * 60 + d.getMinutes());
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x, L.ax[0]); g.stroke();
    if (x > 14 && x < W - 14) { g.fillStyle = C.soft; g.fillText(lab, x, L.ax[0] + 3); }
  }
  // Steps: a bar an hour.
  if (L.st) {
    const [y0, h] = L.st, mx = Math.max(500, ...D.steps.map(s => s.v));
    g.fillStyle = C.move;
    for (const s of D.steps) {
      if (!inView(s.t, s.t + 36e5)) continue;
      const x0 = X(s.t), x1 = X(s.t + 36e5), bh = Math.max(2, s.v / mx * h);
      g.globalAlpha = 0.75; tlRound(g, x0 + 1.5, y0 + h - bh, Math.max(1, x1 - x0 - 3), bh, Math.min(4, (x1 - x0) / 4)); g.fill();
    }
    g.globalAlpha = 1;
  }
  // Heart rate: the line, broken where there was none, between its own low and high with a little room.
  if (L.hr) {
    const [y0, h] = L.hr, T = D.hr.t, V = D.hr.v, n = T.length;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < n; i++) { if (V[i] < lo) lo = V[i]; if (V[i] > hi) hi = V[i]; }
    lo = Math.floor(lo / 10) * 10 - 5; hi = Math.ceil(hi / 10) * 10 + 5;
    TLV.hrLo = lo; TLV.hrHi = hi;
    if (!TLV.xs || TLV.xs.length < n) { TLV.xs = new Float32Array(n); TLV.ys = new Float32Array(n); }
    const xs = TLV.xs, ys = TLV.ys;
    for (let i = 0; i < n; i++) { xs[i] = X(T[i]); ys[i] = y0 + h - (V[i] - lo) / (hi - lo) * h; }
    g.strokeStyle = C.heart; g.lineWidth = 1.75; g.lineJoin = 'round'; g.lineCap = 'round';
    g.beginPath();
    let pen = false;
    for (let i = 0; i < n; i++) {
      if (xs[i] < -20 || xs[i] > W + 20) { pen = false; continue; }
      if (!pen || T[i] - T[i - 1] > TL.GAP) g.moveTo(xs[i], ys[i]); else g.lineTo(xs[i], ys[i]);
      pen = true;
    }
    g.stroke();
    g.fillStyle = C.faint; g.textAlign = 'left'; g.textBaseline = 'top';
    g.fillText(String(hi - 5), 2, y0 - 2); g.textBaseline = 'bottom'; g.fillText(String(lo + 5), 2, y0 + h + 2);
  }
  // Sessions: rounded blocks.
  if (L.blk) {
    const [y0, h] = L.blk;
    for (const e of D.ev) {
      if (!e.end || e.kind === 'night' || !inView(e.t, e.end)) continue;
      const x0 = X(e.t), w = Math.max(4, X(e.end) - x0);
      g.fillStyle = e.kind === 'lift' ? C.accent : e.kind === 'lab' ? C.sleep : C.heart;
      g.globalAlpha = e.approx ? 0.45 : 0.9; tlRound(g, x0, y0, w, h, 5); g.fill();
    }
    g.globalAlpha = 1;
  }
  // Meals: a dot sized by kcal (area), the inner disc the share of them from protein (area); hollow when the time is
  // your usual, not logged.
  if (L.ev) {
    const [y0, h] = L.ev, cy = y0 + h / 2, rMax = h / 2 - 2;
    for (const e of D.ev) {
      const x = X(e.t);
      if (x < -rMax || x > W + rMax) continue;
      if (e.kind === 'meal') {
        const r = clamp(Math.sqrt(e.kcal / 900) * rMax, 4, rMax), rp = e.kcal ? clamp(r * Math.sqrt(4 * e.p / e.kcal), 0, r - 1.5) : 0;
        g.beginPath(); g.arc(x, cy, r, 0, 6.2832);
        if (e.approx) { g.setLineDash([3, 3]); g.strokeStyle = C.fuel; g.lineWidth = 1.5; g.stroke(); g.setLineDash([]); }
        else { g.fillStyle = C.fuel; g.globalAlpha = 0.85; g.fill(); g.globalAlpha = 1; }
        if (rp > 1) { g.beginPath(); g.arc(x, cy, rp, 0, 6.2832); g.fillStyle = C.pro; g.fill(); }
      } else if (e.kind === 'check') {
        g.beginPath(); g.moveTo(x, cy - 7); g.lineTo(x + 6, cy); g.lineTo(x, cy + 7); g.lineTo(x - 6, cy); g.closePath(); g.fillStyle = C.heart; g.fill();
      }
    }
  }
  // Waking and going to sleep: a tick through every lane.
  g.strokeStyle = C.sleep; g.lineWidth = 2;
  for (const t of [D.wake, D.bed]) if (t != null && t >= TLV.va && t <= TLV.vb) { const x = Math.round(X(t)); g.beginPath(); g.moveTo(x, 0); g.lineTo(x, L.ax[0]); g.stroke(); }
}
function tlRound(g, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
// The cursor: a line through the lanes and a dot on the heart-rate line.
function tlDrawTop() {
  const cv = TLV.top, D = TLV.D, g = cv.getContext('2d'), dpr = TLV.dpr, W = TLV.W, H = TLV.H, C = TLV.col, L = TLV.lanes.L;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  if (TLV.cur == null) return;
  const x = Math.round(tlX(TLV.cur)) + 0.5;
  g.strokeStyle = TLV.snap ? C.ink : C.soft; g.lineWidth = TLV.snap ? 2 : 1.25;
  g.beginPath(); g.moveTo(x, 0); g.lineTo(x, L.ax[0]); g.stroke();
  if (L.hr) {
    const h = tlHrAt(D, TLV.cur);
    if (h) { const [y0, hh] = L.hr, y = y0 + hh - (h.v - TLV.hrLo) / (TLV.hrHi - TLV.hrLo) * hh; g.beginPath(); g.arc(tlX(h.t), y, 4.5, 0, 6.2832); g.fillStyle = C.heart; g.fill(); g.lineWidth = 2; g.strokeStyle = C.bg; g.stroke(); }
  }
}
// One frame for whatever changed, then nothing until something does.
function tlKick(what) {
  TLV.dirty |= what;
  if (!TLV.raf) TLV.raf = requestAnimationFrame(tlFrame);
}
function tlFrame() {
  TLV.raf = 0;
  if (!TLV.top?.isConnected) return;
  const d = TLV.dirty; TLV.dirty = 0;
  if (d & 1) { tlWindow(); tlDrawBase(TLV.base, TLV.D, TLV.W, TLV.H, TLV.lanes, TLV.col); }
  if (d & 3) tlDrawTop();
  if (d & 4) tlReadout();
}
function tlReadout() {
  const el = TLV.wrap?.parentElement?.querySelector('.tlread');
  if (!el) return;
  const html = tlReadHtml(TLV.D, TLV.cur);
  if (html !== TLV.read) { TLV.read = html; el.innerHTML = html; }
  if (TLV.cur != null) { TLV.top.setAttribute('aria-valuenow', Math.round(TLV.cur)); TLV.top.setAttribute('aria-valuetext', el.textContent); }
}

// ---------- after a render ----------
function tlAfter() {
  const top = document.querySelector('#view canvas.tlcur');
  // The page takes the whole width of a wide screen (styles.css body.tlpage), like a tab's dashboard.
  document.body.classList.toggle('tlpage', overlay?.type === 'day');
  if (!top) { if (TLV.top) { TLV.anim?.stop(); TLV.top = TLV.base = TLV.wrap = null; } return; }
  const k = top.dataset.k, D = tlData(k), theme = document.documentElement.className + (document.documentElement.dataset.theme || '') + matchMedia('(prefers-color-scheme: dark)').matches;
  const fresh = TLV.top !== top || TLV.D !== D;
  // The same day redrawn around it: the canvases are kept as they are (data-keep); only the readout is put back.
  if (!fresh && theme === TLV.theme) { TLV.read = ''; tlReadout(); tlZoomBtn(); return; }
  if (TLV.k !== k) { TLV.cur = null; TLV.snap = null; TLV.z = 0; TLV.zc = D.a; TLV.anim?.stop(); TLV.anim = null; }
  Object.assign(TLV, { k, D, top, base: top.previousElementSibling, wrap: top.parentElement, theme, col: tlColors(), read: '' });
  if (TL_RO) { TL_RO.disconnect(); TL_RO.observe(TLV.wrap); }
  if (TLV.cur != null && (TLV.cur < D.a || TLV.cur > D.b)) TLV.cur = null;
  tlLayout();
  tlReadout(); tlZoomBtn();
}
// Sizes, read once when the page is drawn and when the window changes size, never while a finger moves.
function tlLayout() {
  if (!TLV.wrap?.isConnected) return;
  TLV.W = TLV.wrap.clientWidth || 320; TLV.dpr = Math.min(3, devicePixelRatio || 1);
  TLV.lanes = tlLanes(TLV.D, TLV.W); TLV.H = TLV.lanes.H;
  tlSize(TLV.base, TLV.W, TLV.H, TLV.dpr); tlSize(TLV.top, TLV.W, TLV.H, TLV.dpr);
  tlWindow(); tlDrawBase(TLV.base, TLV.D, TLV.W, TLV.H, TLV.lanes, TLV.col); tlDrawTop();
}
// The box can settle after the page is drawn (fonts, the rail, a phone turned): drawn again at the size it took.
const TL_RO = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { if (TLV.wrap?.isConnected && Math.abs(TLV.wrap.clientWidth - TLV.W) >= 1) tlLayout(); }) : null;
if (!TL_RO) addEventListener('resize', () => { if (TLV.top?.isConnected) { clearTimeout(TLV.rs); TLV.rs = setTimeout(tlLayout, 120); } });
// A neighbouring day under the header band (zones.js ghosts): its lanes, drawn once, no cursor.
function tlGhost(root) {
  for (const top of root.querySelectorAll('canvas.tlcur')) {
    const D = tlData(top.dataset.k), wrap = top.parentElement, W = wrap.clientWidth || 320, lanes = tlLanes(D, W), keep = [TLV.va, TLV.vb];
    const dpr = Math.min(2, devicePixelRatio || 1), was = TLV.dpr;
    TLV.dpr = dpr; TLV.va = D.a; TLV.vb = D.b;
    tlSize(top.previousElementSibling, W, lanes.H, dpr);
    tlDrawBase(top.previousElementSibling, D, W, lanes.H, lanes, TLV.col || tlColors());
    [TLV.va, TLV.vb] = keep; TLV.dpr = was;
  }
}

// ---------- the cursor ----------
// The cursor at x px: drawn onto an event within TL_SNAP_PX, with a detent as it arrives at one.
function tlCursorAt(x) {
  const D = TLV.D, t = clamp(tlT(x), D.a, D.b), tol = TL_SNAP_PX / TLV.W * (TLV.vb - TLV.va), s = tlSnap(D, t, tol);
  const was = TLV.snap;
  TLV.snap = s; TLV.cur = s ? s.t : t;
  if (s && (!was || was.t !== s.t)) buzz('detent');
  // Zoomed in, the window follows a cursor that reaches its edge.
  if (TLV.z > 0.5) {
    const m = (TLV.vb - TLV.va) * 0.08;
    if (TLV.cur < TLV.va + m || TLV.cur > TLV.vb - m) { TLV.zc += TLV.cur < TLV.va + m ? TLV.cur - (TLV.va + m) : TLV.cur - (TLV.vb - m); tlKick(1); }
  }
  tlKick(2 | 4);
}
function tlZoomTo(z, v = 0) {
  TLV.anim?.stop();
  if (TLV.cur != null) TLV.zc = TLV.cur; else if (TLV.z <= 0.01) TLV.zc = (TLV.va + TLV.vb) / 2;
  TLV.anim = springRun({ from: TLV.z, to: z, v, w: 'medium', eps: 0.002, onUpdate: x => { TLV.z = x; tlKick(1); }, onDone: () => { TLV.anim = null; tlZoomBtn(); } });
  buzz('tick');
}
function tlZoomBtn() {
  const b = document.querySelector('#view .tlzoom');
  if (b) { const on = TLV.z > 0.5; b.setAttribute('aria-pressed', String(on)); b.classList.toggle('on', on); b.setAttribute('aria-label', on ? 'The whole day' : 'Zoom to two hours'); }
}
function tlAct(a, el) {
  if (a === 'tlday') { buzz('tick'); const dir = el.dataset.v > tlKeyOf(overlay?.key) ? 1 : -1; if (!pagerStep(dir)) tlGo(el.dataset.v); return true; }
  if (a === 'tlzoom') { tlZoomTo(TLV.z > 0.5 ? 0 : 1); return true; }
  return false;
}
// The days either side, for the header band (zones.js pagerSides): drawn as they would be, without their ids.
function tlSides() {
  const k0 = tlKeyOf(overlay?.key);
  const at = d => {
    const k = shift(k0, d);
    if (k > todayKey()) return null;
    return { key: 'tl' + k, y: 0, go: () => tlGo(k), html: () => { GHOST = true; try { return vDay(tlCompact(k)).replace(/(<[a-z][\w-]*\s[^>]*?)\sid="/g, '$1 data-gid="'); } catch (e) { return ''; } finally { GHOST = false; } } };
  };
  return { kind: 'day', prev: at(-1), next: at(1) };
}
// One day along, from the arrows, the keys or the header band: the address changes in place.
function tlGo(k) {
  if (!k || k > todayKey()) return;
  history.replaceState(history.state, '', `#day-${tlCompact(k)}`);
  const focused = document.activeElement === TLV.top;
  overlay = Object.assign({}, overlay, { type: 'day', key: tlCompact(k) });
  renderView(); scrollTo(0, 0);
  // Turned from the keyboard: the new day's chart has the keys, as the old one had.
  if (focused) document.querySelector('#view canvas.tlcur')?.focus({ preventScroll: true });
}

(() => {
  // pointers on the chart: one is the cursor, two are the zoom.
  const P = new Map();
  let pinch = null, lastTap = 0;
  const local = e => e.clientX - TLV.box.left;
  document.addEventListener('pointerdown', e => {
    if (e.target !== TLV.top || !TLV.D || e.button > 0) return;
    if (!P.size) TLV.box = TLV.top.getBoundingClientRect();
    P.set(e.pointerId, e.clientX);
    if (P.size === 2) {
      const [a, b] = [...P.values()];
      TLV.anim?.stop(); TLV.anim = null;
      pinch = { d0: Math.max(24, Math.abs(a - b)), z0: TLV.z, tr: tracker(), c: tlT((a + b) / 2 - TLV.box.left) };
      TLV.zc = pinch.c;
      return;
    }
    if (P.size > 2) return;
    TLV.anim?.stop(); TLV.anim = null;
    try { TLV.top.setPointerCapture(e.pointerId); } catch (err) { /* gone already */ }
    TLV.g = { id: e.pointerId, x0: e.clientX, y0: e.clientY, at: e.timeStamp };
    tlCursorAt(local(e));
  });
  document.addEventListener('pointermove', e => {
    if (!TLV.top || (e.target !== TLV.top && !P.has(e.pointerId))) return;
    if (!P.has(e.pointerId)) {
      // A mouse over the chart moves the cursor without a button held.
      if (e.pointerType === 'mouse' && TLV.D) { TLV.box = TLV.top.getBoundingClientRect(); tlCursorAt(local(e)); }
      return;
    }
    P.set(e.pointerId, e.clientX);
    if (pinch && P.size === 2) {
      const [a, b] = [...P.values()], d = Math.max(24, Math.abs(a - b)), whole = TLV.D.b - TLV.D.a;
      // The spread of the fingers, as a share of the way from the whole day to two hours.
      const full = Math.log(whole / Math.min(whole, TL_ZOOM)) || 1, z = clamp(pinch.z0 + Math.log(d / pinch.d0) / full, -0.15, 1.15);
      pinch.tr.add(z * 1000, 0); TLV.z = z; tlKick(1);
      return;
    }
    if (TLV.g && e.pointerId === TLV.g.id) tlCursorAt(local(e));
  }, { passive: true });
  const up = e => {
    if (!P.has(e.pointerId)) return;
    P.delete(e.pointerId);
    if (pinch) {
      if (P.size) return;
      // Let go past 45% of the way in (or flicked in), it springs to the near view; otherwise back to the whole day.
      // (In thousandths of the way, so the rule's speeds read as they do for a sheet.)
      const v = pinch.tr.v()[0] / 1000, inward = pinch.z0 < 0.5;
      const pos = inward ? TLV.z : 1 - TLV.z, vel = inward ? v : -v;
      const go = dismissed(pos * 1000, vel * 1000, 1000) ? (inward ? 1 : 0) : (inward ? 0 : 1);
      pinch = null; TLV.g = null;
      tlZoomTo(go, v);
      return;
    }
    const g = TLV.g;
    if (!g || e.pointerId !== g.id) return;
    TLV.g = null;
    // A double tap: zoom in around it, or back out.
    if (e.type === 'pointerup' && Math.hypot(e.clientX - g.x0, e.clientY - g.y0) < 8 && e.timeStamp - g.at < 300) {
      if (e.timeStamp - lastTap < 350) { lastTap = 0; tlZoomTo(TLV.z > 0.5 ? 0 : 1); } else lastTap = e.timeStamp;
    }
  };
  document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
  // Keys on the focused chart: ← → from event to event, Home and End, + and - to zoom, Page Up and Down the days.
  document.addEventListener('keydown', e => {
    if (e.target !== TLV.top || !TLV.D || e.ctrlKey || e.metaKey || e.altKey) return;
    const D = TLV.D, at = TLV.cur ?? D.a, pts = [...new Set(D.ev.flatMap(x => x.end && x.kind !== 'night' ? [x.t, x.end] : [x.kind === 'night' ? x.end : x.t]))].filter(t => t >= D.a && t <= D.b).sort((p, q) => p - q);
    let to = null;
    if (e.key === 'ArrowRight') to = pts.find(t => t > at + 1000) ?? D.b;
    else if (e.key === 'ArrowLeft') to = [...pts].reverse().find(t => t < at - 1000) ?? D.a;
    else if (e.key === 'Home') to = D.a; else if (e.key === 'End') to = D.b;
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); return tlZoomTo(1); }
    else if (e.key === '-') { e.preventDefault(); return tlZoomTo(0); }
    else if (e.key === 'PageUp' || e.key === 'PageDown') { e.preventDefault(); return tlGo(shift(TLV.k, e.key === 'PageUp' ? -1 : 1)); }
    else if (e.key === 'Escape' && TLV.cur != null) { TLV.cur = null; TLV.snap = null; return tlKick(2 | 4); }
    if (to == null) return;
    e.preventDefault();
    TLV.zc = to;
    tlCursorAt(tlX(to));
  });
  document.addEventListener('contextmenu', e => { if (e.target === TLV.top) e.preventDefault(); });
})();
(self.LOADED ||= []).push('view-timeline.js');
