// Dead code: node test/dead.js (also run by test/run.js). Every top-level function in the app's own scripts must be
// used somewhere else: by another script, by index.html, or by the Android side that calls into the page. One that is
// only defined fails, so code the app no longer reaches is deleted, not left to drift.
'use strict';
const fs = require('fs'), path = require('path');
const { assets, lazy } = require('./stamp.js');
const root = path.join(__dirname, '..');
// Engine functions that nothing in the app calls yet but tests pin, kept on purpose. Each needs its reason.
const PINNED = {
  rrStats: 'hrv.js: the measures of any stretch of corrected beats, pinned equal to hrvMetrics',
  rollingRmssd: 'hrv.js: RMSSD over the last w beats, pinned by its test',
};
function walk(d, out = []) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (!['build', '.gradle', 'node_modules'].includes(e.name)) walk(p, out); }
    else if (/\.(java|kt)$/.test(e.name)) out.push(p);
  }
  return out;
}
function unused() {
  const files = [...assets().filter(f => f.endsWith('.js')), ...lazy(), 'sw.js'];
  const src = files.map(f => [f, fs.readFileSync(path.join(root, f), 'utf8')]);
  const other = [fs.readFileSync(path.join(root, 'index.html'), 'utf8'),
    ...walk(path.join(root, 'android')).map(f => fs.readFileSync(f, 'utf8'))].join('\n');
  const all = src.map(x => x[1]).join('\n') + '\n' + other, out = [];
  for (const [f, s] of src)
    for (const m of s.matchAll(/^(?:async\s+)?function\*?\s+([\w$]+)/gm)) {
      const n = m[1], uses = all.match(new RegExp(`(?<![\\w$.])${n.replace(/\$/g, '\\$')}(?![\\w$])`, 'g')).length;
      if (uses < 2 && !PINNED[n]) out.push(`${f}: ${n}`);
    }
  return out;
}
if (require.main === module) {
  const u = unused();
  console.log(u.length ? `Defined and never used:\n  ${u.join('\n  ')}` : 'no dead functions');
  process.exit(u.length ? 1 : 0);
}
module.exports = { unused, PINNED };
