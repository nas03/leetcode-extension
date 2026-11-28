#!/usr/bin/env node
// PreToolUse hook (matcher: Bash). Denies outward-facing actions — git push, publishing,
// PRs, releases — in any spelling the permission rules cannot see (git -C . push,
// /usr/bin/git push, sh -c "git push", env-prefixed, wrapped, chained...).
// Layer 1 (permissions.deny in .claude/settings.json) is the primary guard; this hook
// fails open on a crash, so keep it simple and dependency-free.
'use strict';

const WRAPPERS = new Set(['timeout', 'time', 'nice', 'nohup', 'stdbuf', 'command', 'builtin',
  'noglob', 'env', 'sudo', 'exec']);
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh']);

function base(tok) {
  return tok.replace(/^.*\//, '');
}

// Split a command line into simple-command segments on && || ; | & newline, $( and backticks.
function segments(cmd) {
  return cmd.split(/&&|\|\||[;|&\n`]|\$\(|\)/).map((s) => s.trim()).filter(Boolean);
}

// Very small shell-ish tokenizer: handles '…' and "…" quoting, keeps quoted text as one token.
function tokenize(seg) {
  const out = [];
  const re = /"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(seg))) {
    out.push(m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3].replace(/["']/g, ''));
  }
  return out;
}

// Conservative regex for payloads of sh -c / eval / xargs.
const PAYLOAD_RE = /\bgit\b[^\n]*\bpush\b|\b(vsce|ovsx|npm|yarn|pnpm|bun)\b[^\n]*\bpublish\b|\bgh\s+(pr\s+create|release)\b/;

function checkTokens(toks) {
  let i = 0;
  // Skip leading env assignments and wrappers (and wrapper options like `timeout 30`, `nice -n 5`).
  for (;;) {
    if (i >= toks.length) return null;
    const t = toks[i];
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(t)) { i++; continue; }
    if (WRAPPERS.has(base(t))) {
      i++;
      while (i < toks.length && (/^-/.test(toks[i]) || /^\d+[smhd]?$/.test(toks[i]) ||
        /^[A-Za-z_][A-Za-z0-9_]*=/.test(toks[i]))) i++;
      continue;
    }
    break;
  }
  const cmd = base(toks[i]);
  const rest = toks.slice(i + 1);

  if (SHELLS.has(cmd)) {
    const ci = rest.findIndex((t) => /^-[a-z]*c[a-z]*$/.test(t));
    if (ci >= 0 && rest[ci + 1] !== undefined) {
      const inner = check(rest[ci + 1]);
      if (inner) return inner;
      if (PAYLOAD_RE.test(rest[ci + 1])) return `shell payload: ${rest[ci + 1]}`;
    }
    return null;
  }
  if (cmd === 'eval' || cmd === 'xargs') {
    const payload = rest.join(' ');
    const inner = check(payload);
    if (inner) return inner;
    if (PAYLOAD_RE.test(payload)) return `${cmd} payload: ${payload}`;
    return null;
  }
  if (cmd === 'git') {
    let j = 0;
    while (j < rest.length) {
      const t = rest[j];
      if (t === '-C' || t === '-c' || t === '--git-dir' || t === '--work-tree' || t === '--namespace') { j += 2; continue; }
      if (/^-/.test(t)) { j++; continue; }
      break;
    }
    if (rest[j] === 'push') return 'git push';
    return null;
  }
  if (cmd === 'vsce' || cmd === 'ovsx') {
    return rest.includes('publish') ? `${cmd} publish` : null;
  }
  if (['npm', 'yarn', 'pnpm', 'bun'].includes(cmd)) {
    const nonFlag = rest.filter((t) => !/^-/.test(t));
    if (nonFlag[0] === 'publish') return `${cmd} publish`;
    if (nonFlag[0] === 'run' && /^publish/.test(nonFlag[1] || '')) return `${cmd} run publish`;
    return null;
  }
  if (cmd === 'npx' || cmd === 'bunx' || cmd === 'pnpx') {
    const nonFlag = rest.filter((t) => !/^-/.test(t));
    const pkg = (nonFlag[0] || '').replace(/@[\d^~.x*]+$/, '');
    if ((pkg === 'vsce' || pkg === '@vscode/vsce' || pkg === 'ovsx') && nonFlag.includes('publish')) {
      return `${cmd} ${pkg} publish`;
    }
    return null;
  }
  if (cmd === 'gh') {
    const nonFlag = rest.filter((t) => !/^-/.test(t));
    if (nonFlag[0] === 'pr' && nonFlag[1] === 'create') return 'gh pr create';
    if (nonFlag[0] === 'release') return 'gh release';
    if (nonFlag[0] === 'repo' && nonFlag[1] === 'create') return 'gh repo create';
    return null;
  }
  return null;
}

function check(cmd) {
  for (const seg of segments(cmd)) {
    const r = checkTokens(tokenize(seg));
    if (r) return r;
  }
  return null;
}

module.exports = { check };

if (require.main === module) {
  let data = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => { data += c; });
  process.stdin.on('end', () => {
    let input;
    try { input = JSON.parse(data); } catch { process.exit(0); }
    const command = input && input.tool_input && input.tool_input.command;
    if (typeof command !== 'string') process.exit(0);
    const hit = check(command);
    if (hit) {
      process.stdout.write(JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: `Blocked outward-facing action (${hit}). Pushing, publishing, PRs and releases are done by a human in this repo — see CLAUDE.md "Autonomy rules".`,
        },
      }));
    }
    process.exit(0);
  });
}
