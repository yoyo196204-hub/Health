// PreToolUse hook for Bash: before any `git commit`, check the subject line and run the fast tests.
// Exit 2 blocks the commit and tells Claude why (the rules are in CLAUDE.md and CONTRIBUTING.md).
'use strict';
const { spawnSync } = require('child_process'), path = require('path');
let input = '';
process.stdin.on('data', d => (input += d)).on('end', () => {
  let cmd;
  try { cmd = JSON.parse(input).tool_input?.command || ''; } catch { process.exit(0); }
  if (!/\bgit\b[^\n;&|]*\bcommit\b/.test(cmd)) process.exit(0);
  const root = process.env.CLAUDE_PROJECT_DIR || path.join(__dirname, '..', '..');
  const problems = [];

  // The subject: from a heredoc message, or the first -m.
  let msg = null;
  const here = cmd.match(/<<-?\s*['"]?(\w+)['"]?\s*\n([\s\S]*?)\n\s*\1\b/);
  if (here) msg = here[2];
  else {
    const m = cmd.match(/(?:-m|--message)(?:=|\s+)(?:"((?:[^"\\]|\\.)*)"|'([^']*)')/);
    if (m) msg = m[1] ?? m[2];
  }
  if (msg !== null) {
    const subject = msg.split('\n').map(s => s.trim()).find(Boolean) || '';
    if (subject.length > 72) problems.push(`Subject is ${subject.length} characters; the limit is 72: "${subject}"`);
    if (/\.$/.test(subject)) problems.push(`Subject ends with a full stop: "${subject}"`);
    if (/^(Added|Adds|Fixed|Fixes|Updated|Updates|Changed|Changes|Removed|Removes)\b/.test(subject))
      problems.push(`Subject is not in the imperative mood (write "Add", not "Added" or "Adds"): "${subject}"`);
  }
  if (problems.length) {
    process.stderr.write('Commit blocked (see CONTRIBUTING.md › Commit messages):\n- ' + problems.join('\n- ') + '\n');
    process.exit(2);
  }

  for (const t of ['test/run.js', 'test/contradict.js']) {
    const r = spawnSync('node', [t], { cwd: root, encoding: 'utf8', env: { ...process.env, TZ: 'UTC' } });
    if (r.status !== 0) {
      const lines = (r.stdout + r.stderr).split('\n');
      // Each failure and the reason on the line under it; anything else (a crash) falls back to the tail.
      const out = lines.flatMap((l, i) => /^\s*FAIL\b|[1-9]\d* contradiction/.test(l) ? [l, lines[i + 1] || ''] : []).slice(0, 40).join('\n');
      process.stderr.write(`Commit blocked: node ${t} failed. Fix the cause; never skip or weaken a test.\n` +
        (out || (r.stdout + r.stderr).slice(-3000)) +
        ((/stamp/i.test(r.stdout + r.stderr) ? '\nIf the stamp is out of date, run: node test/stamp.js' : '') + (/parity/i.test(r.stdout + r.stderr) ? '\nIf the parity fixtures are stale, run: TZ=UTC node test/parity.js' : '')) + '\n');
      process.exit(2);
    }
  }
});
