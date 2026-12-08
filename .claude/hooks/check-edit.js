// PostToolUse hook for Edit/Write: a quick check of the file just changed.
// Exit 2 sends the error back to Claude, so a broken file is fixed at once instead of at commit time.
'use strict';
const { spawnSync } = require('child_process'), path = require('path');
let input = '';
process.stdin.on('data', d => (input += d)).on('end', () => {
  let file;
  try { file = JSON.parse(input).tool_input?.file_path; } catch { process.exit(0); }
  if (!file) process.exit(0);
  const root = process.env.CLAUDE_PROJECT_DIR || path.join(__dirname, '..', '..');
  const rel = path.relative(root, path.resolve(file));
  if (rel.startsWith('..')) process.exit(0);
  const runs = [];
  if (/\.js$/.test(rel)) runs.push(['node', ['--check', rel]]);
  if (rel === 'styles.css') runs.push(['node', ['test/css.js']]);
  for (const [cmd, args] of runs) {
    const r = spawnSync(cmd, args, { cwd: root, encoding: 'utf8' });
    if (r.status !== 0) {
      process.stderr.write(`${cmd} ${args.join(' ')} failed for ${rel}:\n${(r.stdout + r.stderr).slice(-3000)}`);
      process.exit(2);
    }
  }
});
