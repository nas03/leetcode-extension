import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it } from 'vitest';

// BACKLOG P1-9f: the command `LeetCode: New Problem File`. What it does with a problem — the list, then the file — runs
// inside VS Code (src/test/suite/newFile.test.ts, `pickAndNewProblemFile`), as does the list itself for both commands
// (src/test/suite/pickProblem.test.ts). What a unit spec can hold is what the Command Palette runs: the contribution and
// the registration, which VS Code ties together outside the extension.

// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const root = resolve(__dirname, '..', '..', '..');
const read = (file: string): string => readFileSync(resolve(root, file), 'utf8');
const manifest = JSON.parse(read('package.json')) as { contributes: { commands: { command: string; title: string; category: string }[] } };

describe('the command LeetCode: New Problem File', () => {
  // As for the daily command (src/test/unit/daily.test.ts). The Command Palette lists what package.json contributes and
  // runs whatever registered that id: a typo in either leaves a command that does nothing when run, which no other spec
  // would notice. The registrations are matched as statements, so that a commented-out line cannot stand in for them
  it('package.json contributes "LeetCode: New Problem File" under the id src/newFile.ts registers, which the extension registers', () => {
    const command = manifest.contributes.commands.find(entry => `${entry.category}: ${entry.title}` === 'LeetCode: New Problem File');

    expect(command).toBeDefined();
    expect(read('src/newFile.ts')).toContain(`registerCommand('${command?.command}', `);
    expect(read('src/extension.ts')).toMatch(/^ {4}context\.subscriptions\.push\(registerNewProblemFile\(crawler\)\);$/m);
  });
});
