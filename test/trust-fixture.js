// A synthetic state with the patterns one real backup showed (none of its data: every value here is made up):
// - Health Connect apps: a phone app that wrote last but supplies nothing worn ('FitbitMobile'), the watch's app
//   ('Gadgetbridge') for sleep, heart rate, HRV, SpO2 and workouts, and an opaque id that writes steps.
// - Steps from the opaque app collapsing over the last five days while the watch recorded a walk each day.
// - Three resting heart rates above 110 confirmed with "It's right, use it".
// - Weigh-ins: about 80-82 kg a year ago, one at 86.3 two months later, nothing for nine months, then about 3.5 weeks
//   going 95.15 to 94.3 kg with the waist 109 to 107 cm.
// - Food: lunch and dinner most days (about 1,900 kcal), breakfast on 4 of 24 days, and today only lunch so far.
// - A strap paired, its last morning check 26 days ago; the watch's overnight HRV every night since.
// - Push/pull/legs (3 days) chosen with 2 training days on Profile, and no openGym sets ever.
const OPAQUE = 'J9bf760590c593689bdcd944a4d4b8';
function trustState(today = new Date()) {
  const dk = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const day = n => { const d = new Date(today); d.setHours(12); d.setDate(d.getDate() - n); return dk(d); };
  const at = (n, h, m = 0) => { const d = new Date(today); d.setDate(d.getDate() - n); d.setHours(h, m, 0, 0); return d.getTime(); };
  let r = 11; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  const S = { v: 4, profile: { sex: 'm', dob: '1990-05-01', h: 178, w0: 95.15, waist0: 109, days: 2, equip: 'gym', shoulder: false },
    settings: { prog: 'ppl3' }, weights: {}, waist: {}, steps: {}, stb: {}, sleep: {}, rhr: {}, sleepx: {}, manual: { weights: {}, steps: {}, sleep: {} }, wx: {}, ex: {},
    food: {}, full: {}, lifts: {}, hrv: {}, ok: { rhr: {} }, meta: { welcomed: true, h9: { id: 'AA:BB:CC:DD:EE:FF', name: 'Polar H9 TEST' } } };
  // A year ago: 80 to 82 kg over two months, then one weigh-in at 86.3.
  for (let n = 370; n >= 310; n -= 3) S.weights[day(n)] = Math.round((80 + (370 - n) / 30 + (rnd() - 0.5) * 0.6) * 10) / 10;
  S.weights[day(295)] = 86.3;
  // The last 24 days: 95.15 to 94.3, every morning, with scale noise.
  for (let n = 24; n >= 0; n--) S.weights[day(n)] = n === 24 ? 95.15 : n === 0 ? 94.3 : Math.round((95.15 - 0.85 * (24 - n) / 24 + (rnd() - 0.5) * 0.5) * 10) / 10;
  S.waist[day(24)] = 109; S.waist[day(0)] = 107;
  const meal = (m, kcal, p) => ({ id: 'x' + m, n: m, u: '1 plate', k: kcal, p, fb: 5, c: Math.round(kcal * 0.5 / 4), ft: Math.round(kcal * 0.3 / 9), q: 1, m });
  for (let n = 24; n >= 1; n--) {
    const k = day(n);
    S.food[k] = [meal('lunch', 950 + Math.round((rnd() - 0.5) * 200), 35), meal('dinner', 900 + Math.round((rnd() - 0.5) * 200), 35)];
    if (n % 6 === 0) S.food[k].push(meal('breakfast', 350, 15));
  }
  S.food[day(0)] = [meal('lunch', 950, 35)];
  for (let n = 60; n >= 0; n--) {
    const k = day(n);
    // Steps from the opaque app; the last five days collapse.
    const st = n <= 4 ? [4176, 1410, 599, 352, 114][4 - n] : 7000 + Math.round(rnd() * 3000);
    S.steps[k] = st; S.stb[k] = { [OPAQUE]: st };
    if (n > 0) { S.sleep[k] = 7 + Math.round(rnd() * 10) / 10; S.sleepx[k] = { d: 90, l: 240, r: 90, w: 20, on: -60, off: 360 }; }
    S.rhr[k] = 60 + Math.round(rnd() * 5);
    S.wx[k] = { hv: Math.round(35 + rnd() * 10), br: 14 + Math.round(rnd() * 10) / 10 };
    // A 40-minute walk each of the last five days, from the watch.
    if (n <= 4) S.ex[k] = [{ s: at(n, 8), e: at(n, 8, 40), k: 'Walk', src: 'Gadgetbridge', h: [[105, 2400]] }];
  }
  // Three implausible resting rates, each confirmed as right.
  for (const [n, v] of [[10, 119], [12, 114], [15, 121]]) { S.rhr[day(n)] = v; S.ok.rhr[day(n)] = v; }
  // Morning checks with the strap, the last 26 days ago.
  for (let n = 60; n >= 26; n -= 2) S.hrv[day(n)] = { rmssd: 40 + Math.round(rnd() * 8), hr: 60 + Math.round(rnd() * 4), q: 95 };
  const now = at(0, 9);
  S.meta.fresh = { read: now, watch: 'FitbitMobile', apps: ['FitbitMobile', 'Gadgetbridge', OPAQUE],
    k: { steps: { w: now, src: OPAQUE }, distance: { w: now, src: OPAQUE }, sleep: { w: now - 3e6, src: 'Gadgetbridge' }, heart: { w: now - 3e6, src: 'Gadgetbridge' },
      resting: { w: now - 3e6, src: 'Gadgetbridge' }, hrv: { w: now - 3e6, src: 'Gadgetbridge' }, spo2: { w: now - 3e6, src: 'Gadgetbridge' }, exercise: { w: now - 3e6, src: 'Gadgetbridge' } } };
  return S;
}
if (typeof module !== 'undefined') module.exports = { trustState, OPAQUE };
