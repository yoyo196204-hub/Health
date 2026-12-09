// The stylesheet's shape: node test/css.js (also run by test/run.js). A browser drops a whole rule, @media block
// included, when a stray declaration or brace sits where a selector should be, and says nothing. One stray line once
// switched off every phone-width rule. This walks styles.css outside comments and strings and fails on: a declaration
// at the top level or directly inside an @media/@supports block, a closing brace with nothing open, a block left open,
// and a font shorthand size.js cannot read back (below).
'use strict';
const fs = require('fs'), path = require('path');
function cssProblems(src) {
  const out = [], stack = [];   // 'group' (an at-rule that holds rules) or 'rule' (a block of declarations)
  let pre = '', line = 1, preLine = 1;
  const holdsRules = () => !stack.length || stack[stack.length - 1] === 'group';
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '\n') line++;
    if (ch === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); if (e < 0) { out.push(`line ${line}: comment never closed`); break; } line += (src.slice(i, e).match(/\n/g) || []).length; i = e + 1; continue; }
    if (ch === '"' || ch === "'") { let j = i + 1; while (j < src.length && src[j] !== ch) { if (src[j] === '\\') j++; j++; } if (holdsRules()) pre += src.slice(i, j + 1); i = j; continue; }
    if (!holdsRules()) {
      if (ch === '{') stack.push('rule');       // nested rule inside a style rule: fine, but keep the depth
      else if (ch === '}') stack.pop();
      continue;
    }
    if (ch === '{') {
      const p = pre.trim();
      if (!p) out.push(`line ${line}: a block with no selector`);
      else if (/^@(media|supports|layer|container|document)\b/.test(p)) stack.push('group');
      else stack.push('rule');
      if (/;/.test(p.replace(/^@[\s\S]*$/, ''))) out.push(`line ${preLine}: a declaration outside any rule ("${p.split(';')[0].trim().slice(0, 60)}") swallows the block after it`);
      pre = ''; continue;
    }
    if (ch === '}') {
      if (pre.trim()) out.push(`line ${preLine}: "${pre.trim().slice(0, 60)}" sits outside any rule`);
      if (!stack.length) out.push(`line ${line}: a closing brace with nothing open`);
      else stack.pop();
      pre = ''; continue;
    }
    if (ch === ';' && /^\s*@(import|charset|namespace|layer)\b/.test(pre)) { pre = ''; continue; }
    if (!pre.trim() && !/\s/.test(ch)) preLine = line;
    pre += ch;
  }
  if (stack.length) out.push(`end of file: ${stack.length} block(s) never closed`);
  // The phone's font size is applied by size.js, which reads each rule's font size back through the browser. A `font:`
  // shorthand holding var() in a rule that also sets another font-* property cannot be read back, so that rule's text
  // would stay small: such a rule spells its font out in longhands.
  const noComments = src.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '));
  for (const m of noComments.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    const body = m[2];
    if (/(^|[;\s])font:[^;}]*var\(/.test(body) && /(^|[;\s])font-[a-z-]+\s*:/.test(body))
      out.push(`line ${noComments.slice(0, m.index + m[1].length).split('\n').length}: "${m[1].trim().slice(0, 50)}" mixes a font: shorthand holding var() with another font-* property (size.js cannot scale it)`);
  }
  return out;
}
if (require.main === module) {
  const p = cssProblems(fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8'));
  for (const x of p) console.log('  FAIL styles.css', x);
  console.log(p.length ? `\n${p.length} problem(s)` : 'styles.css: every rule is where a browser will keep it');
  process.exit(p.length ? 1 : 0);
}
module.exports = { cssProblems };
