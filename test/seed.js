// Builds a realistic v3 (old-format) state: 45 days of weigh-ins, steps, sleep, food, HRV and lifting sessions
// stored by exercise name, the way Health saved them before the training library. Used by the tests and screenshots.
function seedV3(today = new Date()) {
  const dk = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const day = n => { const d = new Date(today); d.setHours(12); d.setDate(d.getDate() - n); return dk(d); };
  let r = 7; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  const S = { v: 3, profile: { sex: 'm', dob: '1999-12-18', h: 183, w0: 94.5, waist0: 110, days: 3, equip: 'gym', shoulder: true },
    weights: {}, waist: {}, steps: {}, sleep: {}, rhr: {}, sleepx: {}, manual: { weights: {}, steps: {}, sleep: {} }, wx: {}, ex: {}, food: {}, full: {},
    lifts: {}, prehab: {}, hrv: {}, cardio: {}, pairs: {}, calr: {}, wmin: {}, custom: [], freq: {}, meta: {}, settings: { evening: 'off' } };
  const meals = [['breakfast', [['poha', 'Pohe', '1 plate', 270, 6, 3], ['whey', 'Whey protein', '1 scoop', 120, 24, 0]]],
    ['lunch', [['chapati', 'Chapati / poli', '1 medium', 100, 3, 3, 3], ['bhaji', 'Bhaji', '1 katori', 120, 3, 4], ['varan', 'Varan', '1 katori', 140, 7, 3]]],
    ['dinner', [['chapati', 'Chapati / poli', '1 medium', 100, 3, 3, 2], ['usal', 'Usal', '1 katori', 200, 11, 7]]]];
  const order = ['A', 'B', 'C'], plan = {
    A: [['Leg press', 100], ['DB bench press, neutral grip', 22], ['Seated cable row', 45], ['Romanian deadlift', 60], ['Cable face pull', 15], ['Plank', 0]],
    B: [['DB split squat', 14], ['Lat pulldown, neutral grip', 50], ['Incline DB press, 30°', 20], ['Hip thrust', 70], ['DB lateral raise, scapular plane', 6], ['Dead bug', 0]],
    C: [['Hack squat', 80], ['Landmine press', 25], ['Chest-supported row', 40], ['Leg curl', 35], ['DB curl', 10], ['Triceps pushdown', 25]] };
  let li = 0;
  for (let n = 44; n >= 1; n--) {
    const k = day(n);
    S.weights[k] = Math.round((94.2 - (44 - n) * 0.075 + (rnd() - 0.5) * 1.2) * 10) / 10; S.manual.weights[k] = 1;
    S.steps[k] = Math.round(5000 + rnd() * 5000);
    S.sleep[k] = Math.round((6 + rnd() * 2.2) * 10) / 10;
    S.sleepx[k] = { d: 70, l: 220, r: 90, w: 20, on: -60 + Math.round(rnd() * 60), hr: 56 + Math.round(rnd() * 4) };
    S.rhr[k] = 58 + Math.round(rnd() * 5);
    if (n % 3 !== 0) {
      S.food[k] = [];
      for (const [m, items] of meals) for (const [id, nm, u, kc, p, fb, q] of items) S.food[k].push({ id, n: nm, u, k: kc, p, fb, cat: 'roti', q: q || 1, m });
    }
    if (rnd() > 0.35) S.hrv[k] = { rmssd: Math.round((42 + (rnd() - 0.5) * 14) * 10) / 10, hr: 57 + Math.round(rnd() * 4), q: 92 };
    if (n % 2 === 0 && n > 2) {
      const L = order[li++ % 3], prog = Math.floor(li / 3);
      const ex = {};
      for (const [name, w] of plan[L]) ex[name] = [0, 1, 2].map(s => [w ? w + prog * 2.5 : null, (name === 'Plank' ? 40 : 9) + Math.min(3, prog) - (s === 2 ? 1 : 0)]);
      S.lifts[k] = { day: L, ex };
    }
  }
  S.waist[day(30)] = 108; S.waist[day(10)] = 106.5;
  S.cardio[day(5)] = [{ t: today.getTime() - 5 * 864e5, kind: 'walk', dur: 1800, avg: 118, max: 131, z: [300, 1500, 0, 0] }];
  return S;
}

// The last ten days as the watch, the strap and a careful logger would leave them: the watch's 5-minute heart rate and
// hourly steps, foods logged at the time they were eaten, a lifting session and a strap walk with their times, the
// morning check, and the nights either side. For the day's timeline (timeline.js); synthetic, nobody's real data.
function seedDays(S, today = new Date(), days = 10) {
  const dk = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  let r = 3; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  const at = (k, h, m) => { const [y, mo, d] = k.split('-').map(Number); return new Date(y, mo - 1, d, h, m).getTime(); };
  const F = (id, n, u, k, p, m, t) => ({ id, n, u, k, p, fb: 2, cat: 'x', q: 1, m, t });
  for (const s of ['hrd', 'sth', 'hrv', 'tags', 'lifts', 'cardio', 'sleepx', 'food', 'steps', 'sleep']) S[s] ||= {};
  for (let n = days; n >= 0; n--) {
    const D = new Date(today); D.setHours(12); D.setDate(D.getDate() - n); const k = dk(D);
    const wake = 6 * 60 + 10 + Math.round(rnd() * 50), late = n % 4 === 1;
    S.sleepx[k] = { d: 75, l: 230, r: 95, w: 18, on: -50 - Math.round(rnd() * 40), off: wake, hr: 55, lo: 51,
      seg: [[0, 30, 2], [30, 60, 3], [90, 120, 2], [210, 40, 4], [250, 20, 1], [270, 120, 2], [390, 30, 4]] };
    S.sleep[k] = Math.round((wake + 60) / 6) / 10;
    // Heart rate: asleep, waking, a walk at lunch (or a session in the evening), sitting through the afternoon.
    const train = n % 2 === 0, walkH = 13, sessH = 18;
    S.hrd[k] = Array.from({ length: 288 }, (_, i) => {
      const min = i * 5;
      if (min < wake) return 52 + Math.round(rnd() * 5);
      let v = 66 + Math.round(rnd() * 8) + (min > 15 * 60 && min < 16 * 60 ? 6 : 0);
      if (min >= walkH * 60 + 15 && min < walkH * 60 + 45) v = 100 + Math.round(rnd() * 12);
      if (train && min >= sessH * 60 && min < sessH * 60 + 55) v = 105 + Math.round(rnd() * 35);
      if (min > 23 * 60) v = 58 + Math.round(rnd() * 4);
      return v;
    });
    S.sth[k] = Array.from({ length: 24 }, (_, h) => h * 60 + 59 < wake || h >= 23 ? 0 : h === walkH ? 2600 + Math.round(rnd() * 600)
      : h >= 14 && h <= 16 ? 60 + Math.round(rnd() * 140) : h === 8 ? 1400 : 250 + Math.round(rnd() * 700));
    S.steps[k] = S.sth[k].reduce((a, b) => a + b, 0);
    S.hrv[k] = { rmssd: Math.round(38 + rnd() * 12), hr: 56 + Math.round(rnd() * 4), q: 95, t: at(k, Math.floor((wake + 8) / 60), (wake + 8) % 60) };
    const bH = Math.floor((wake + 50) / 60), bM = (wake + 50) % 60;
    S.food[k] = [F('poha', 'Pohe', '1 plate', 270, 6, 'breakfast', at(k, bH, bM)), F('chai', 'Chai', '1 cup', 90, 3, 'breakfast', at(k, bH, bM + 5 > 59 ? 59 : bM + 5)),
      F('dal', 'Dal', '1 katori', 160, 9, 'lunch', at(k, 12, 40)), F('chapati', 'Chapati / poli', '2 medium', 200, 6, 'lunch', at(k, 12, 42)),
      F('dahi', 'Dahi', '1 katori', 100, 6, 'lunch', at(k, 12, 45)), F('chai', 'Chai', '1 cup', 90, 3, 'snack', at(k, 16, 20)),
      F('paneer', 'Paneer bhurji', '1 katori', 320, 20, 'dinner', at(k, late ? 21 : 20, late ? 45 : 15)), F('chapati', 'Chapati / poli', '2 medium', 200, 6, 'dinner', at(k, late ? 21 : 20, late ? 47 : 17))];
    if (n === 0) S.food[k] = S.food[k].filter(f => f.t <= today.getTime());
    if (train && n > 0) S.lifts[k] = { day: ['A', 'B', 'C'][n % 3], ex: { 'Leg press': [[100, 9], [100, 9], [100, 8]], 'Seated cable row': [[45, 10], [45, 10], [45, 9]], 'Plank': [[null, 40], [null, 40]] }, t0: at(k, sessH, 0), t1: at(k, sessH, 55) };
    S.cardio[k] = [{ t: at(k, walkH, 15), kind: 'walk', dur: 1800, avg: 108, max: 121, z: [300, 1500, 0, 0], tr: Array.from({ length: 360 }, (_, i) => 96 + Math.round(10 * Math.sin(i / 25)) + Math.round(rnd() * 6)) }];
    if (n % 3 === 0) S.tags[k] = ['caf'];
  }
  return S;
}
if (typeof module !== 'undefined') module.exports = { seedV3, seedDays };
