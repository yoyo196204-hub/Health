'use strict';
// A frame meter for the real phone and tablet (You › Feel › Developer). Hidden until turned on: tap the build number
// at the foot of You seven times, as on Android; Off in the section hides it again. Started, it records for 30 s
// every frame the page draws (the gap between one requestAnimationFrame and the next) and every long task the
// browser reports (a stretch of over 50 ms in which nothing else could run), while you use the app as usual. Then
// it shows the worst and 95th-percentile frame and the long tasks, with Copy, so the numbers can be compared with
// test/profile.js. Nothing is stored in your data and nothing leaves the device; the switch itself is a setting of
// this device only (localStorage), not part of a backup.
const METER = { on: false, t0: 0, last: 0, gaps: [], long: [], raf: 0, po: null, timer: 0, res: null, SECS: 30 };
function meterDev() { try { return localStorage.getItem('health.dev') === '1'; } catch (e) { return false; } }
function meterDevSet(on) {
  try { if (on) localStorage.setItem('health.dev', '1'); else localStorage.removeItem('health.dev'); } catch (e) { /* storage blocked: stays off */ }
  if (!on) meterStop(false);
}
function meterFrame(now) {
  if (!METER.on) return;
  METER.gaps.push(now - METER.last); METER.last = now;
  METER.raf = requestAnimationFrame(meterFrame);
}
function meterStart() {
  if (METER.on) return;
  Object.assign(METER, { on: true, gaps: [], long: [], res: null, t0: performance.now(), last: performance.now() });
  try {
    METER.po = new PerformanceObserver(l => { for (const e of l.getEntries()) METER.long.push(e.duration); });
    METER.po.observe({ type: 'longtask' });
  } catch (e) { METER.po = null; }   // a WebView without long tasks: frames only
  METER.raf = requestAnimationFrame(now => { METER.last = now; METER.raf = requestAnimationFrame(meterFrame); });
  METER.timer = setTimeout(() => meterStop(true), METER.SECS * 1000);
}
function meterStop(keep) {
  if (!METER.on) return;
  METER.on = false; cancelAnimationFrame(METER.raf); clearTimeout(METER.timer);
  try { METER.po?.disconnect(); } catch (e) { /* gone already */ }
  METER.po = null;
  if (keep) METER.res = meterSum(METER.gaps, METER.long, (performance.now() - METER.t0) / 1000);
  if (typeof renderSoft === 'function') renderSoft();
}
// The summary: frames over 17 ms miss a 60 Hz refresh, over 34 ms are two missed (a visible stutter).
function meterSum(gaps, long, secs) {
  const s = gaps.slice().sort((a, b) => a - b), q = p => s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0;
  const r = x => Math.round(x * 10) / 10;
  return { secs: Math.round(secs), frames: s.length, fps: secs ? Math.round(s.length / secs) : 0, median: r(q(0.5)), p95: r(q(0.95)), p99: r(q(0.99)),
    worst: r(s[s.length - 1] || 0), over17: s.filter(x => x > 17.5).length, over34: s.filter(x => x > 34).length, over50: s.filter(x => x > 50).length,
    long: long.length, longWorst: r(Math.max(0, ...long)), longTotal: Math.round(long.reduce((a, b) => a + b, 0)),
    screen: `${innerWidth}x${innerHeight}@${devicePixelRatio || 1}`, build: typeof BUILD !== 'undefined' ? BUILD : '' };
}
function meterText(m = METER.res) {
  if (!m) return '';
  return [`Frame meter, ${m.secs} s, screen ${m.screen}, build ${m.build}`,
    `frames ${m.frames} (${m.fps}/s), median ${m.median} ms, p95 ${m.p95} ms, p99 ${m.p99} ms, worst ${m.worst} ms`,
    `over 17 ms ${m.over17}, over 34 ms ${m.over34}, over 50 ms ${m.over50}`,
    `long tasks ${m.long}, worst ${m.longWorst} ms, total ${m.longTotal} ms`].join('\n');
}
// The section in You › Feel. Hidden behind its own switch; the meter itself is only offered once it is on.
function meterSection() {
  const dev = meterDev(), m = METER.res;
  const sw = seg('devmeter', [['off', 'Off'], ['on', 'On']], dev ? 'on' : 'off');
  if (!dev) return '';
  const run = METER.on
    ? `<p class="sub small" role="status">Recording for ${METER.SECS} s. Use the app as usual.</p><div class="rowb tight"><button class="mini" data-act="meterstop">Stop</button></div>`
    : `<div class="rowb tight"><button class="solid" data-act="meterstart">Measure frames for ${METER.SECS} s</button>${m ? '<button class="mini" data-act="metercopy">Copy</button>' : ''}</div>`;
  const out = m && !METER.on ? table([trow('Worst frame', `${m.worst} ms`), trow('95th percentile', `${m.p95} ms`), trow('Frames over 34 ms', `${m.over34} of ${m.frames}`),
    trow('Long tasks', m.long ? `${m.long}, worst ${m.longWorst} ms` : 'none')]) : '';
  return sec('Developer', sw + run + out);
}
// Seven taps on the build number at the foot of You, each within 1.5 s of the last, turn the Developer section on.
(() => {
  let n = 0, last = 0;
  document.addEventListener('click', e => {
    if (!e.target.closest?.('#view .buildno')) return;
    const now = Date.now();
    n = now - last < 1500 ? n + 1 : 1; last = now;
    if (n < 7) return;
    n = 0;
    if (!meterDev()) { meterDevSet(true); toast('Developer section on: You › Feel'); }
  });
})();
// Loaded: this file ran to the end.
(self.LOADED ||= []).push('meter.js');
