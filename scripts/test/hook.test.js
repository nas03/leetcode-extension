// Table test for .claude/hooks/block-outward-actions.js. Run: node scripts/test/hook.test.js
'use strict';
const path = require('path');
const { execFileSync } = require('child_process');
const HOOK = path.join(__dirname, '..', '..', '.claude', 'hooks', 'block-outward-actions.js');

const ALLOW = [
  'git commit -m "docs: explain vsce publish"',
  "git commit -m 'chore: never git push from the loop'",
  'npm run package', 'npm run check', 'npm test', 'npm ci',
  'git status --short', 'git log --oneline -10', 'git add src/extension.ts',
  'npx vsce ls', 'npx vsce package', 'echo pushing is forbidden',
  'git switch -c wip/P0-4', 'gh pr view 3', 'git stash list',
];
const DENY = [
  'git push', 'git push origin main', 'git -C . push origin main', '/usr/bin/git push',
  'git -c user.name=x push', 'sh -c "git push"', 'bash -c "cd /tmp; git push --force"',
  'FOO=1 git push', 'timeout 30 git push', 'nohup git push &', 'git add . && git push',
  'npm test; git push', 'echo $(git push)', 'vsce publish', 'npx vsce publish',
  'npx @vscode/vsce publish', 'npx @vscode/vsce@2.32.0 publish', 'bunx vsce publish',
  'ovsx publish', 'npm publish', 'npm run publish', 'yarn publish', 'pnpm publish',
  'gh pr create --fill', 'gh release create v1.0.5', 'eval git push',
  'echo main | xargs git push origin',
];

function run(cmd) {
  const out = execFileSync('node', [HOOK], {
    input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: cmd } }),
  }).toString();
  return out.includes('"deny"') ? 'deny' : 'allow';
}

let fail = 0;
for (const c of ALLOW) if (run(c) !== 'allow') { fail++; console.log('FALSE DENY :', c); }
for (const c of DENY) if (run(c) !== 'deny') { fail++; console.log('FALSE ALLOW:', c); }
// Garbage stdin must fail open (exit 0, no output).
const g = execFileSync('node', [HOOK], { input: 'not json' }).toString();
if (g !== '') { fail++; console.log('garbage stdin produced output'); }
console.log(`${ALLOW.length + DENY.length + 1} cases, ${fail} failures`);
process.exit(fail ? 1 : 0);
