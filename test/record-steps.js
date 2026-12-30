'use strict';
// The scripts record.js walks: each a state, a moment, and what a finger does. A step is ['go', address],
// ['act', act, data, link], ['tap', a control's label, which], ['set', a field's label, value, which],
// ['scrub', ruler, value], ['query', words], ['ev', event, data], ['undo'], ['back'] or ['wait', ms].
const { seedV3, seedDays } = require('./seed.js');
const MORN = '2026-11-20T07:30:00+05:30', NOON = '2026-11-20T13:10:00+05:30', EVE = '2026-11-20T21:20:00+05:30';
const T = '2026-11-20', Y = '2026-11-19';
const seed = now => { const s = seedV3(new Date(now)); s.meta = Object.assign({}, s.meta, { welcomed: true }); return s; };
const lunch = now => { const s = seed(now); s.food[T] = (s.food[Y] || []).filter(e => e.m === 'breakfast').map(e => ({ ...e })); return s; };
// A watch's days, made up but steady: every figure the watch page reads, a weekly habit and a slow change in some.
const watched = now => { const s = seed(now); s.wx = {}; for (let i = 0; i < 500; i++) { const k = new Date(Date.parse('2026-11-20') - i * 864e5).toISOString().slice(0, 10), w = Math.sin(i * 12.9898) * 43758.5453, r = w - Math.floor(w), sun = (i - 5) % 7 === 0;
  if (r > 0.94) continue;
  s.steps[k] = Math.round(5000 + r * 5000 - i * 3 - (sun ? 2500 : 0)); s.rhr[k] = Math.round(58 + r * 5 + i / 60);
  s.wx[k] = { bm: Math.round(r * 40), di: Math.round(s.steps[k] * 0.72), fl: Math.round(r * 12), ak: Math.round(300 + r * 200), hv: Math.round(40 + r * 14 - i / 40), vo: 41 + Math.round(r * 10) / 10, o2n: 95 + Math.round(r * 30) / 10, br: 14 + Math.round(r * 10) / 10, sk: 33 + Math.round(r * 10) / 10, wm: Math.round(500 + r * 800), ss: Math.round(20 + r * 30) }; }
  s.meta.sync = Date.parse(now) - 36e5; return s; };
// The same with a test running, two that ended, a factor and a link that hold, and a review saved.
const ran = now => { const s = watched(now); s.exps = { '2026-09-01': { c: 'dinner', o: 'rhr', n: 14 }, '2026-10-01': { c: 'steps', o: 'steps', n: 21, x: 7000 }, '2026-11-05': { c: 'bed', o: 'sleep', n: 21, x: 1380 } };
  s.reviews = { '2026-11-15': { at: Date.parse('2026-11-16T09:00:00+05:30'), m: ['Weight −0.6 kg'], l: { food: 6, wt: 7, sl: 7, st: 6 }, keep: { t: 'Steps', ev: 'steps' }, change: { t: 'Protein to 135 g', ev: 'protein' }, exp: 'Bed 30 minutes earlier: day 11 of 21' } };
  for (const k of Object.keys(s.food)) for (const e of s.food[k]) { const w = Math.sin(k.slice(-2) * 7.7) * 0.25; e.q = Math.round((e.q || 1) * (1 + w) * 100) / 100; }
  for (const k of Object.keys(s.hrv)) { const d = new Date(Date.parse(k) - 864e5).toISOString().slice(0, 10), alc = +k.slice(-2) % 4 === 0; s.tags = s.tags || {}; s.tags[d] = alc ? ['alc'] : ['none']; if (alc) s.hrv[k].rmssd = Math.round(s.hrv[k].rmssd * 0.7); }
  return s; };
// The last ten days as a watch and a strap leave them: 5-minute heart rate, traces, stages of the night, workouts, openGym's own sets.
const worn = now => { const s = watched(now); seedDays(s, new Date(now)); const k = '2026-11-18', t = Date.parse(k + 'T07:00:00+05:30');
  (s.cardio[k] ||= []).push({ t, kind: 'walk', dur: 1500, avg: 121, max: 139, z: [300, 1100, 100, 0], tr: Array.from({ length: 300 }, (_, i) => i % 97 === 0 ? 0 : 96 + Math.round(i / 8)), a1: [[300, 1.1], [600, 0.9], [900, 0.72], [1200, 0.61]], vt1: 128, hrr: 24, hr0: 139 });
  (s.cardio['2026-11-14'] ||= []).push({ t: Date.parse('2026-11-14T18:00:00+05:30'), kind: 'run', dur: 1200, avg: 140, max: 150, z: [100, 500, 600, 0], a1: [[300, 1.1], [600, 0.92]] });
  (s.cardio['2026-11-12'] ||= []).push({ t: Date.parse('2026-11-12T07:00:00+05:30'), kind: 'run', dur: 1200, avg: 132, max: 148, z: [200, 700, 300, 0], a1: [[300, 1], [600, 0.7]], vt1: 133 });
  s.cardio['2026-11-10'] = [{ dur: 2700, kind: 'cycle', t: Date.parse('2026-11-10T18:00:00+05:30'), m: 1, eff: 'vig', z: [0, 0, 2700, 0] }];
  // Four incline walks at a steady pace, each creeping up a little less than the one before.
  ['2026-11-09', '2026-11-11', '2026-11-13', '2026-11-17'].forEach((k, n) => (s.cardio[k] ||= []).push({ t: Date.parse(k + 'T08:00:00+05:30'), kind: 'incline', dur: 1300, avg: 150, max: 160, z: [0, 200, 1100, 0], tr: Array.from({ length: 260 }, (_, i) => i < 50 ? 100 + i : 146 + (i % 3) + Math.round(i / (24 + n * 14))) }));
  const L = s.lifts[Object.keys(s.lifts).sort().pop()], id = Object.keys(L.ex)[0]; L.sx = { [id]: 'niggle' }; L.ex['og:0025'] = [[40, 8], [40, 8]]; Object.assign(s.hrv[Y], { rr: Array.from({ length: 180 }, (_, i) => i === 60 ? 1800 : i === 90 ? 420 : Math.round(960 + 40 * Math.sin(i / 2.2) + 25 * Math.sin(i / 6))), pos: 'lying', dur: 180 }); s.meta.h9 = { id: 'AA:BB', name: 'Polar H9 1234', t: 1 };
  return s; };
const go = (...h) => h.map(x => ['go', x]), act = (a, d, h) => ['act', a, d || {}, h];
exports.scenes = () => [
  { name: 'settings', now: MORN, state: seed(MORN), steps: [
    ...go('set-goal'), ['tap', 'Slow'], ['tap', 'Maintain'], ['tap', 'Faster'], ['tap', 'Higher · 2.0 g/kg'], ['tap', 'Off'], ['tap', 'Off', 1], ['tap', 'Fixed'], ['tap', '+'], ['tap', '−'], ['tap', 'Recalculate now'], ['tap', 'Why these'], act('close'), act('close'),
    ...go('set-train'), ['tap', 'Upper / lower, four days'], ['tap', 'Dumbbells at home'], ['tap', 'Protect a sore shoulder'], ['tap', '2:00'], ['tap', '2 kg'], act('close'),
    ...go('set-profile'), ['set', 'Height, cm', '180'], ['set', 'Start weight, kg', '96'], ['set', 'Sex', 'f'], ['tap', 'Save profile'], act('close'),
    ...go('set-remind'), ['tap', '07:00'], ['tap', 'Sun'], ['tap', '21:30'], act('close'), ...go('set-feel'), ['tap', 'Subtle'], ['tap', 'Saved'], ['tap', 'Every touch'], ['tap', 'Loud'], ['tap', 'Play anyway'], ['tap', 'Reduced'], ['tap', 'Light'], ['tap', '9 pm'], ['tap', 'Every gesture'], act('close'),
    ...go('me', 'set-evid'), act('close'), act('meback'),
  ] },
  { name: 'why', now: MORN, state: seed(MORN), steps: ['kcal', 'burn', 'steps', 'zones', 'lift', 'lock', 'sleep', 'waist'].flatMap(k => [['go', `why-${k}`], act('close')]) },
  { name: 'food', now: NOON, state: lunch(NOON), steps: [
    ...go('food'), act('q', { m: 'lunch', id: 'chapati', d: '1' }), ['undo'], act('q', { m: 'lunch', id: 'chapati', d: '1' }), ['wait', 5200], ['wait', 3000],
    act('copy', { m: 'dinner' }), ['undo'], act('copyusual', { m: 'dinner' }), ['undo'], act('skip', { m: 'dinner' }), act('skip', { m: 'dinner' }), act('full'), ['undo'], act('fsumtog'), act('fsumtog'),
    act('gday', { k: Y }), act('gday', { k: '2026-11-17' }), act('full'), act('today'),
    ['ev', 'swipe', { s: 'fdelrow', i: 0, id: '' }], ['undo'], ['ev', 'swipe', { s: 'fagain', i: 0, id: '' }], ['ev', 'portion', { i: 0, id: '', q: 1.5 }], ['undo'],
    act('fedit', { i: '0' }), ['tap', '+'], ['tap', '2'], ['scrub', 'fq', '1.25'], ['tap', 'Snacks'], ['tap', 'Save as my food'], ['tap', 'Remove'], ['undo'],
    act('psaveopen', { m: 'breakfast' }), ['set', 'Name it', 'My breakfast'], ['tap', 'Save plate'],
  ] },
  { name: 'add', now: NOON, state: lunch(NOON), steps: [
    act('addto', { m: 'lunch', k: T }), act('q', { m: 'lunch', id: 'chapati', d: '1' }), act('q', { m: 'lunch', id: 'chapati', d: '0.5' }), act('q', { m: 'lunch', id: 'chapati', d: '-0.5' }),
    ...['recent', 'thali', 'dal', 'raw', 'kirana', 'amul', 'usual'].map(c => act('cat', { c })), act('cat', { c: 'thali' }), act('thali', { m: 'lunch', i: '0' }), ['undo'],
    ['query', 'roti'], ['query', 'good day'], ['query', 'chapti'], ['query', 'tofu'], ['query', 'poha'], ['query', 'zzqqx'], ['query', ''],
    act('portionof', { id: 'varan', m: 'lunch' }), ['tap', '+'], ['tap', '−'], ['tap', '1½'], ['scrub', 'pq', '2.25'], ['tap', 'Dinner'], ['tap', 'Add to dinner'], ['undo'],
    act('cat', { c: 'quick' }), ['set', 'What, optional', 'Thali out'], ['set', 'kcal', '900'], ['set', 'Protein g', '30'], ['tap', 'Add'],
    act('cat', { c: 'mine' }), ['tap', 'Per serving'], ['set', 'Name', 'Test bar'], ['set', 'Serving, e.g. 1 bar', '1 bar'], ['set', 'kcal', '210'], ['set', 'Protein g', '20'], ['tap', 'Save and add'],
    act('addmeal', { v: 'dinner' }), act('close'),
  ] },
  { name: 'scan', now: NOON, state: lunch(NOON), steps: [...go('food'), act('scango', { m: 'snack', k: T }), ['set', 'Barcode number', '8901063093287'], ['wait', 1500], ['tap', 'Choose amount'], act('popclose'), ['tap', 'Another'], ['set', 'Barcode number', '8901063093288'], ['tap', 'Look up'], ['set', 'Barcode number', '4006381333931'], ['wait', 600], ['tap', 'Enter its label'], act('close')] },
  { name: 'log', now: MORN, state: seed(MORN), steps: [
    act('log'), act('tagday', { v: T }), act('daytag', { k: T, v: 'alc' }), act('daytag', { k: T, v: 'none' }), act('logstrap'), act('weigh', { s: 'weights' }), act('wgnat', { do: 'wgsave', k: T, v: '91.2' }), ['undo'],
    act('weigh', { s: 'weights' }), act('wgnat', { do: 'wgsave', k: T, v: '99.9' }), act('weigh', { s: 'waist' }), act('wgday', { v: Y }), act('wgnat', { do: 'wgsave', k: Y, v: '101.5' }), act('weigh', { s: 'waist' }), act('popclose'),
  ] },
  { name: 'tabs', now: MORN, state: seed(MORN), steps: [...go('recovery-rec'), act('htr', { v: 'rhr' }), act('sub', { t: 'recovery', v: 'sleep' }), ...go('review'), act('sub', { t: 'review', v: 'body' }), ...go('why-waist'), act('close'), ...go('me', 'today', 'recovery-sleep', 'review-brief')] },
  { name: 'watch', now: NOON, state: watched(NOON), steps: [...go('watch'), ...['year', 'all', 'week', 'month'].map(v => act('wvrange', { v })), act('wvcat', { v: 'air' }), act('wvcat', { v: 'body' }), ...go('watch-steps'), ...['year', 'all', 'week', 'month'].map(v => act('wvrange', { v })), act('close'), ...go('watch-hrv', 'why-night'), act('close'), ...go('watch-bf', 'watch-weight')] },
  { name: 'day', now: NOON, state: watched(NOON), steps: [...go('day'), act('tlday', { v: Y }), act('tlday', { v: '2026-11-18' }), act('close'), ...go('day-20261110', 'why-timeline'), act('close'), ...go('day-20250101')] },
  { name: 'parts', now: NOON, state: watched(NOON), steps: [...go('review-energy'), ['tap', 'The ledger, 21 days'], ...go('review-week'), act('wkprev'), act('wkprev'), act('wknext'), ...go('review-tests'), ['tap', 'A daily step target'], ['tap', 'Resting heart rate'], ['tap', '21 days'], ['tap', 'Start today'], ['tap', 'End now'], ['undo'], ...go('review-long', 'review-links'), ['tap', 'Not clear yet · 10'], ...go('review-week'), ['tap', 'Review'], ['tap', 'Save again']] },
  { name: 'ran', now: NOON, state: ran(NOON), steps: [...go('review-tests', 'review-week', 'review-energy', 'review-links'), act('ritual'), ['tap', 'Save again']] },
  { name: 'train', now: NOON, state: worn(NOON), steps: [act('nextgo'), ['tap', 'Shoulder routine · 5 min'], act('popclose'), act('trainlog'), ['tap', 'Muscles, last 7 days'], act('popclose'),
    ...['2026-11-18', '2026-11-16', '2026-11-14'].map(k => act('sessinfo', { k })), act('popclose'), act('cardioadd'), ['tap', 'Cycle'], ['tap', '+'], ['tap', 'Vigorous · few words'], ['tap', 'Save'], ['undo'],
    act('cardioadd'), ['tap', 'Save'], act('sxk', { k: '2026-11-16', id: 'db-bench', v: 'pain' }), act('sxk', { k: '2026-11-16', id: 'db-bench', v: 'pain' })] },
  { name: 'cardio', now: NOON, state: worn(NOON), steps: [...go('recovery-cardio'), ['tap', 'Every estimate · 2'], act('cardioinfo', { k: '2026-11-18', t: String(Date.parse('2026-11-18T07:00:00+05:30')), src: 'strap' }), act('popclose'),
    act('cardioinfo', { k: '2026-11-17', t: String(Date.parse('2026-11-17T08:00:00+05:30')), src: 'strap' }), act('popclose'),
    act('cardioinfo', { k: '2026-11-10', t: String(Date.parse('2026-11-10T18:00:00+05:30')), src: 'manual' }), act('popclose')] },
  { name: 'dayx', now: NOON, state: worn(NOON), steps: [T, Y, '2026-11-18', '2026-11-12', '2026-08-01'].map(k => act('dayx', { k })).concat([act('popclose')]).concat([T, Y, '2026-11-13'].flatMap(k => [act('hrinfo', { k }), act('popclose')])) },
  { name: 'data', now: EVE, state: seed(EVE), steps: [...go('set-data'), ['tap', '3 months'], ['tap', 'Training'], act('close')] },
];
