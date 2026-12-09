'use strict';
// Fitting every screen size: the phone's font size, numbers that never get cut, and the columns on wide screens.
//
// - Text size. Inside the Android app the WebView's own text zoom is held at 100% (MainActivity.kt) and the phone's
//   font size arrives here instead, as APP.fontScale. Every font size in styles.css is multiplied by it once, at start,
//   capped at 1.3×: the size test/fit.js checks every screen at, so a larger phone font never breaks a layout. In
//   Chrome the browser handles its own text size and this does nothing. (test/fit.js sets self.HEALTH_TS to try it.)
// - Numbers. A figure that would not fit its box is made smaller until it does (at most to 70%), never cut off with "…".
// - Columns. On a tab at 900 px and wider the cards are laid out as balanced columns (as wide as a phone, 340 px at
//   least): each card goes into the column that is shortest so far, so no column ends far below the other. A card
//   marked full width in styles.css (column-span: all) runs across all of them; one with --span: 2 across two.

const TS = (() => {
  const v = +self.HEALTH_TS || +(typeof APP !== 'undefined' && APP && APP.fontScale) || 1;
  return Number.isFinite(v) ? Math.round(clamp(v, 0.85, 1.3) * 100) / 100 : 1;
})();

function scaleType(k) {
  if (Math.abs(k - 1) < 0.01) return;
  document.documentElement.style.setProperty('--ts', String(k));
  const SIZE = /(^|\s)(\d*\.?\d+)px(?=[\s/])/;
  const walk = rules => {
    for (const r of rules) {
      const st = r.style;
      if (st) {
        const fs = st.getPropertyValue('font-size'), font = st.getPropertyValue('font');
        if (fs && /px|vw|vh|cqi|rem/.test(fs)) st.setProperty('font-size', `calc(${fs} * ${k})`, st.getPropertyPriority('font-size'));
        // `font: 600 12px var(--sans)` keeps its size inside the shorthand until the variable is known.
        else if (!fs && font && SIZE.test(font)) st.setProperty('font', font.replace(SIZE, (m, s, n) => `${s}${Math.round(n * k * 100) / 100}px`), st.getPropertyPriority('font'));
      }
      if (r.cssRules) walk(r.cssRules);
    }
  };
  for (const sh of document.styleSheets) { try { walk(sh.cssRules); } catch (e) { /* another origin's sheet: none in the app */ } }
}
scaleType(TS);

// ---------- numbers that shrink to fit ----------
// The big figures: ring centres, tiles, the add page's running total, the week's numbers. Each is first drawn at its
// own size; one that is wider than its box steps down until it fits.
const FIT_SEL = '.ring b, .ring .v, .wkt b, .mtile b, .stats b, .tile b, .addfoot b, .big, [data-fit]';
function fitNums(root = document) {
  for (const el of root.querySelectorAll(FIT_SEL)) {
    if (el.style.fontSize) el.style.fontSize = '';
    const box = el.parentElement;
    if (!box || !el.offsetWidth) continue;
    const over = el.scrollWidth - el.clientWidth > 1 || box.scrollWidth - box.clientWidth > 1;
    if (!over) continue;
    const base = parseFloat(getComputedStyle(el).fontSize);
    for (let f = 0.92; f >= 0.7; f -= 0.06) {
      el.style.fontSize = `${(base * f).toFixed(1)}px`;
      if (el.scrollWidth - el.clientWidth <= 1 && box.scrollWidth - box.clientWidth <= 1) break;
    }
  }
}

// ---------- balanced columns on wide screens ----------
const COLS = { ro: null, raf: 0, U: 4, GAP: 22, MIN: 340 };
function colsLayout() {
  const v = $('#view');
  if (!v) return;
  const on = document.body.classList.contains('dash') && WIDE.matches && !v.classList.contains('one');
  const items = [...v.children];
  if (!on) {
    if (v.classList.contains('mason')) { v.classList.remove('mason'); for (const e of items) { e.style.gridRow = ''; e.style.gridColumn = ''; } }
    COLS.ro?.disconnect();
    return;
  }
  const cs = getComputedStyle(v), avail = v.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const most = clamp(Math.floor((avail + COLS.GAP) / (COLS.MIN + COLS.GAP)), 1, 3);
  v.classList.add('mason');
  // Widths first (they decide each card's height), then every height in one read, for each column count tried.
  const measure = n => {
    v.style.setProperty('--cols', n);
    const span = items.map(e => {
      const s = getComputedStyle(e), want = parseInt(s.getPropertyValue('--span'), 10);
      return want > 0 ? Math.min(want, n) : s.columnSpan === 'all' || s.position === 'absolute' ? n : 1;
    });
    items.forEach((e, i) => { e.style.gridRow = ''; e.style.gridColumn = `span ${span[i]}`; });
    const hs = items.map(e => { const s = getComputedStyle(e); return Math.max(1, Math.ceil((e.offsetHeight + parseFloat(s.marginTop) + parseFloat(s.marginBottom)) / COLS.U)); });
    return Object.assign({ n, span, hs }, colsPlan(n, span, hs));
  };
  // More columns, unless fewer end far more evenly (three short cards are better as two columns than three).
  let plan = measure(most);
  if (most > 2) {
    const two = measure(2), lim = innerHeight * 0.25 / COLS.U;
    if (plan.spread > lim && two.spread < plan.spread) plan = two; else measure(most);
  }
  items.forEach((e, i) => {
    e.style.gridColumn = `${plan.at[i][0] + 1} / span ${plan.span[i]}`;
    e.style.gridRow = `${plan.at[i][1] + 1} / span ${plan.hs[i]}`;
  });
  // A card that grows or shrinks later (a chart drawn, a fold opened, the font arriving) moves the others.
  if (typeof ResizeObserver === 'function') {
    COLS.ro ||= new ResizeObserver(() => { cancelAnimationFrame(COLS.raf); COLS.raf = requestAnimationFrame(colsCheck); });
    COLS.ro.disconnect();
    items.forEach(e => COLS.ro.observe(e));
  }
}
// Where each card goes: the columns' ends as even as possible. Cards keep their order within a column, and a card
// marked full width starts below everything above it. Up to 11 cards between two full-width ones are tried every
// way (3^11 is about 177,000 tries, a few ms); more are placed each in the shortest column so far.
function colsPlan(n, span, hs) {
  const at = [], col = Array(n).fill(0);
  const place = (i, c, col) => { const s = span[i], top = Math.max(...col.slice(c, c + s)); for (let k = c; k < c + s; k++) col[k] = top + hs[i]; return top; };
  const starts = i => { const out = []; for (let c = 0; c + span[i] <= n; c++) out.push(c); return out; };
  let i = 0;
  while (i < span.length) {
    if (span[i] === n) { const top = Math.max(...col); at[i] = [0, top]; col.fill(top + hs[i]); i++; continue; }
    let j = i; while (j < span.length && span[j] !== n) j++;
    const seg = []; for (let k = i; k < j; k++) seg.push(k);
    let best = null;
    if (seg.length <= 11 && n > 1) {
      const pick = Array(seg.length).fill(0), opts = seg.map(starts);
      const go = d => {
        if (d === seg.length) {
          const c2 = col.slice(); seg.forEach((k, x) => place(k, opts[x][pick[x]], c2));
          const hi = Math.max(...c2), score = (hi - Math.min(...c2)) * 4 + hi;
          if (!best || score < best.score) best = { score, pick: pick.slice() };
          return;
        }
        for (let o = 0; o < opts[d].length; o++) { pick[d] = o; go(d + 1); }
      };
      go(0);
      seg.forEach((k, x) => { const c = opts[x][best.pick[x]]; at[k] = [c, place(k, c, col)]; });
    } else {
      for (const k of seg) {
        let c0 = 0, top = Infinity;
        for (const c of starts(k)) { const t = Math.max(...col.slice(c, c + span[k])); if (t < top) { top = t; c0 = c; } }
        at[k] = [c0, place(k, c0, col)];
      }
    }
    i = j;
  }
  return { at, spread: Math.max(...col) - Math.min(...col) };
}
// Laid out again only when a card's height no longer matches the rows it was given.
function colsCheck() {
  const v = $('#view');
  if (!v?.classList.contains('mason')) return;
  for (const e of v.children) {
    const m = /span (\d+)/.exec(e.style.gridRow), s = getComputedStyle(e);
    const h = e.offsetHeight + parseFloat(s.marginTop) + parseFloat(s.marginBottom);
    if (!m || Math.ceil(h / COLS.U) !== +m[1]) return colsLayout();
  }
}
addEventListener('resize', () => { cancelAnimationFrame(COLS.raf); COLS.raf = requestAnimationFrame(() => { colsLayout(); fitNums(); }); });

// After each drawing (app.js render()).
function fitAfter() { fitNums(); colsLayout(); }

(self.LOADED ||= []).push('size.js');
