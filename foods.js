'use strict';
// The food database the app's figures read: a food by its id, from the built-in library (model.js FOODIDX), your own
// foods, the Kirana shelf, the packed foods of Open Food Facts (products.js), and the whole foods and Indian recipes
// (whole.js, indb.js). The lists are read in by scan.js the first time Add food opens; until then a pack or whole food
// is not known here, and the rules that use a food leave it out rather than guess. No drawing here: the engine and the
// native app (engine/Foods.kt) read the same ids the same way, and test/parity.js holds them to it.

// A name for matching: lower case, no accents, words only.
const fnorm = x => String(x).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
let OFF = null;              // { map: code -> line, rows: [[hay, code]] } once products.js is in (scan.js offLoad)

// A product line as a food: one serving as the pack prints it when it gives one in grams, else 100 g (or ml).
function offFood(id) {
  if (!OFF || !/^b\d{8,14}$/.test(id || '')) return null;
  const line = OFF.map.get(id.slice(1));
  if (!line) return null;
  const [code, n, brand, pack, sv, sg, k, p, c, ft, fb, sug, salt, nova, ns] = line.split('|'), x = s => (s === '' ? null : +s);
  const ml = /\bml\b|\bl\b|litre/i.test(pack) && !/\bg\b|kg/i.test(pack), unit = ml ? 'ml' : 'g';
  const g = x(sg) || 100, f = g / 100;
  // Brand first when the name leaves it out; a name typed all in lower case gets its capitals.
  const cap = x => x && x === x.toLowerCase() ? x.replace(/(^|\s)\p{L}/gu, c => c.toUpperCase()) : x;
  const name = cap(brand && !fnorm(n).includes(fnorm(brand).split(' ')[0]) ? `${brand} ${n}` : n);
  const food = { id, n: name.slice(0, 80), u: sg ? `1 serving (${Math.round(g)} ${unit})` : `100 ${unit}`, g, k: Math.round(x(k) * f * 10) / 10, p: r1((x(p) || 0) * f), fb: r1((x(fb) || 0) * f), cat: 'pack', src: 'label',
    bc: code, per100: { k: x(k), p: x(p), c: x(c), ft: x(ft), fb: x(fb), sug: x(sug), salt: x(salt) }, pack, nova: x(nova), ns, unit };
  if (x(c) != null && x(ft) != null) Object.assign(food, { c: r1(x(c) * f), ft: r1(x(ft) * f) });
  const odd = panelOdd(food.per100);
  if (odd) food.odd = odd;
  return food;
}
// A panel that cannot be right as printed or as typed into Open Food Facts: kept (it may be the only entry for your
// pack) but marked, and listed after every pack whose panel adds up.
function panelOdd(P) {
  if (!P || P.k == null) return null;
  if (P.k > 950) return 'more energy than pure fat';
  if (P.k >= 20 && 4 * (P.p || 0) > P.k * 1.05) return 'more energy in protein than in total';
  if (P.sug != null && P.c != null && P.sug > P.c + 0.5) return 'more sugar than carbs';
  if ((P.p || 0) + (P.c || 0) + (P.ft || 0) > 102) return 'over 100 g of nutrients in 100 g';
  return null;
}

// A pack at a portion you name, from its panel per 100 g: the Kirana shelf's plain names and usual amounts.
function offPortion(code, n, g) {
  const f = offFood('b' + code);
  if (!f || f.per100?.k == null) return null;
  const P = f.per100, x = g / 100;
  const o = Object.assign({}, f, { n, g, u: `${g} ${f.unit}`, k: Math.round(P.k * x * 10) / 10, p: r1((P.p || 0) * x), fb: r1((P.fb || 0) * x) });
  if (P.c != null && P.ft != null) Object.assign(o, { c: r1(P.c * x), ft: r1(P.ft * x) });
  return o;
}
// A shelf pack by its id, as the shelf shows it, so what is tapped is what is logged.
const KIRANA_IDX = new Map(KIRANA.flatMap(([, items]) => items.map(([c, n, g]) => [c, [n, g]])));
function kiranaFood(id) { const x = /^b\d{8,14}$/.test(id || '') && KIRANA_IDX.get(id.slice(1)); return x ? offPortion(id.slice(1), ...x) : null; }

// ---------- whole foods (OpenNutrition) and Indian recipes (INDB) ----------
let WHOLE = null;            // { map, rows, indb: { map, rows } } once whole.js and indb.js are in (scan.js wholeLoad)
function wholeFood(id) {
  if (!WHOLE) return null;
  if (/^i(ASC|BFP|OSR)\d{3}$/.test(id || '')) return indbFood(id);
  if (!/^n[A-Za-z0-9]{6,20}$/.test(id || '')) return null;
  const line = WHOLE.map.get(id.slice(1));
  if (!line) return null;
  const [, n, u, sg, k, p, c, ft, fb, sug, tabs] = line.split('|'), x = s => (s === '' ? null : +s), g = +sg, f = g / 100;
  const food = { id, n, u, g, k: Math.round(x(k) * f * 10) / 10, p: r1(x(p) * f), fb: r1((x(fb) || 0) * f), cat: 'whole', src: 'on', tabs,
    per100: { k: x(k), p: x(p), c: x(c), ft: x(ft), fb: x(fb), sug: x(sug) }, unit: / ml\)/.test(u) ? 'ml' : 'g' };
  if (x(c) != null && x(ft) != null) Object.assign(food, { c: r1(x(c) * f), ft: r1(x(ft) * f) });
  return food;
}
// A recipe from the Indian Nutrient Databank, as a food: its own serving, or 100 g.
function indbFood(id) {
  const line = WHOLE?.indb.map.get(id.slice(1));
  if (!line) return null;
  const [, n, u, sg, k, p, c, ft, fb, sug] = line.split('|'), x = s => (s === '' ? null : +s), g = +sg, f = g / 100;
  return { id, n, u, g, k: Math.round(x(k) * f * 10) / 10, p: r1(x(p) * f), c: r1(x(c) * f), ft: r1(x(ft) * f), fb: r1((x(fb) || 0) * f), cat: 'whole', src: 'indb',
    per100: { k: x(k), p: x(p), c: x(c), ft: x(ft), fb: x(fb), sug: x(sug) }, unit: 'g' };
}

// Loaded: this file ran to the end.
(self.LOADED ||= []).push('foods.js');
