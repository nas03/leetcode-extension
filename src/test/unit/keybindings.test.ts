import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it } from 'vitest';

/**
 * The default chords of `package.json` (BACKLOG P1-13a). What a real VS Code does with them only
 * `scripts/test/keybinding.test.js` sees; this holds the manifest to the rules that probe relies on: one chord per command,
 * all under the prefix P0-11b measured free, none twice.
 */

interface Manifest {
  contributes: {
    commands: { command: string; title?: string; category?: string }[];
    keybindings: { command: string; key: string; mac?: string; when?: string }[];
  };
}

// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const manifest = JSON.parse(readFileSync(resolve(__dirname, '..', '..', '..', 'package.json'), 'utf8')) as Manifest;
const { commands, keybindings } = manifest.contributes;

// The first key of every chord: one VS Code binds to nothing in an editor (P0-11b, INFRA-3), so the extension takes nothing of VS Code's.
const PREFIX = { key: 'ctrl+alt+j', mac: 'alt+cmd+j' };

// The `when` of each command's chord. Only the fetch inserts into an editor that must have the focus. The others need none — no
// file open, the link and the hints commands work on the problem fetched last —, and the daily command must not ask for one: the
// probe presses its chord with no editor, where the command shows its message before LeetCode is asked, and `editorTextFocus`
// keeps the chord from starting there (INFRA-19; P2-58). `!terminalFocus` leaves the first key to a focused terminal's shell,
// which may bind `ctrl+alt+j` itself (readline's M-C-j, by the review of P1-13a; not measured); the probe's state of the daily command has no terminal.
const WHEN: Record<string, string | undefined> = {
  'leetcode.fetchProblem': 'editorTextFocus',
  'leetcode.fetchDailyProblem': '!terminalFocus',
  'leetcode.newProblemFile': '!terminalFocus',
  'leetcode.refreshProblemList': '!terminalFocus',
  'leetcode.openProblemInBrowser': '!terminalFocus',
  'leetcode.copyProblemLink': '!terminalFocus',
  'leetcode.showHints': '!terminalFocus',
  // It runs the file of the focused editor (P1-11f)
  'leetcode.runExamples': 'editorTextFocus',
  // It debugs the file of the focused editor, as Run Examples runs it (P1-12b)
  'leetcode.debugExamples': 'editorTextFocus',
};

describe('package.json keybindings (P1-13a)', () => {
  it('gives every command a title', () => {
    expect(commands.length).toBeGreaterThan(0);
    for (const { command, title } of commands) {
      expect(typeof title === 'string' && title.trim() !== '', `${command} has a title`).toBe(true);
    }
  });

  // VS Code shows a command as `<category>: <title>` in the Command Palette and in Keyboard Shortcuts. One category for all
  // lists them together; a title that kept the prefix would read "LeetCode: LeetCode: …" (BACKLOG P1-13b, the human's decision)
  it('puts every command in the category LeetCode, with a title that does not name LeetCode again (P1-13b)', () => {
    for (const { command, title, category } of commands) {
      expect(category, `the category of ${command}`).toBe('LeetCode');
      expect(title, `the title of ${command}`).not.toMatch(/leetcode/i);
    }
  });

  // The human's decision on P1-13b: the palette reads `LeetCode: Fetch Problem`, not `LeetCode: Fetch LeetCode Problem`
  it('names the fetch Fetch Problem (P1-13b)', () => {
    expect(commands.find(({ command }) => command === 'leetcode.fetchProblem')?.title).toBe('Fetch Problem');
  });

  it('gives every command exactly one chord, and no chord to a command it does not contribute', () => {
    for (const { command } of commands) {
      expect(keybindings.filter((binding) => binding.command === command), `the chords of ${command}`).toHaveLength(1);
    }
    const contributed = new Set(commands.map(({ command }) => command));
    for (const { command } of keybindings) {
      expect(contributed.has(command), `${command} is a contributed command`).toBe(true);
    }
  });

  it.each(['key', 'mac'] as const)('spells each %s chord as two keys under the prefix, the second one of the same modifier', (field) => {
    for (const binding of keybindings) {
      const chord = binding[field];
      expect(chord, `${binding.command} has a ${field}`).toBeDefined();
      const keys = (chord ?? '').split(' ');
      expect(keys, `${binding.command}: ${chord}`).toHaveLength(2);
      expect(keys[0], `${binding.command}: ${chord}`).toBe(PREFIX[field]);
      expect(keys[1], `${binding.command}: ${chord}`).toMatch(field === 'mac' ? /^cmd\+[a-z]$/ : /^ctrl\+[a-z]$/);
    }
  });

  it.each(['key', 'mac'] as const)('binds no %s chord twice', (field) => {
    const chords = keybindings.map((binding) => binding[field]);
    expect(chords.filter((chord, index) => chords.indexOf(chord) !== index)).toEqual([]);
  });

  // The last character is the whole second key's letter only because the spec above holds every second key to one letter
  it('gives the Mac and the Windows/Linux chord of a command the same letter', () => {
    for (const { command, key, mac } of keybindings) {
      expect(mac?.slice(-1), command).toBe(key.slice(-1));
    }
  });

  // Cmd+H, Cmd+M and Cmd+Q belong to macOS (hide, minimize, quit) and Cmd+W closes the window: none is a second key here.
  it('uses no key macOS takes for itself as a second key', () => {
    for (const { command, mac } of keybindings) {
      expect(['cmd+h', 'cmd+m', 'cmd+q', 'cmd+w'], `${command}: ${mac}`).not.toContain(mac?.split(' ')[1]);
    }
  });

  it('gives each chord the when clause of its command', () => {
    expect(Object.keys(WHEN).sort()).toEqual(commands.map(({ command }) => command).sort());
    for (const { command, when } of keybindings) {
      expect(when, command).toBe(WHEN[command]);
    }
  });
});
