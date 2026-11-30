import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it } from 'vitest';

// BACKLOG P0-10f: the command `LeetCode: Refresh Problem List`. The command itself runs inside VS Code
// (src/test/suite/refreshList.test.ts), as src/refreshList.ts imports `vscode`, which no unit spec loads; what the
// crawler's `refreshProblemList` does is in src/test/unit/leetcodeCrawler.network.test.ts. What a unit spec can hold
// is what the Command Palette runs: the contribution and the registration, which VS Code ties together outside the
// extension.

// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const root = resolve(__dirname, '..', '..', '..');
const read = (file: string): string => readFileSync(resolve(root, file), 'utf8');
const manifest = JSON.parse(read('package.json')) as { contributes: { commands: { command: string; title: string; category: string }[] } };

describe('the command LeetCode: Refresh Problem List', () => {
  // As for the daily command (src/test/unit/daily.test.ts). The Command Palette lists what package.json contributes and
  // runs whatever registered that id: a typo in either leaves a command that does nothing when run, which no other spec
  // would notice. The registrations are matched as statements, so that a commented-out line cannot stand in for them
  it('package.json contributes "LeetCode: Refresh Problem List" under the id src/refreshList.ts registers, which the extension registers', () => {
    const command = manifest.contributes.commands.find(entry => `${entry.category}: ${entry.title}` === 'LeetCode: Refresh Problem List');

    expect(command).toEqual({ command: 'leetcode.refreshProblemList', title: 'Refresh Problem List', category: 'LeetCode' });
    expect(read('src/refreshList.ts')).toContain(`registerCommand('${command?.command}', `);
    expect(read('src/extension.ts')).toMatch(/^ {4}context\.subscriptions\.push\(registerRefreshProblemList\(crawler\)\);$/m);
  });

  // BACKLOG P2-98: VS Code shows a Cancel button on a progress notification only when it is asked for one, which no
  // suite spec can see — the suite hands the command a progress of its own
  it('shows its progress with a Cancel button, whose token it hands to the crawler', () => {
    const source = read('src/refreshList.ts');

    expect(source).toContain(`title: 'Refreshing the problem list...', cancellable: true }, task)`);
    expect(source).toMatch(/^ {6}const problems = await crawler\.refreshProblemList\(token\);$/m);
  });
});
