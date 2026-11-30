import { readdirSync, readFileSync } from 'fs';
import { resolve, sep } from 'path';
import { describe, expect, it } from 'vitest';
import { LeetCodeCrawler } from '../../leetcodeCrawler';
import { formatProblemContent, uncommentClassDefinitions } from '../../text/python';
import { treeSnippet, twoSumQuestion } from './fixtures';

// `README.md` (P0-12b). The README ships in the VSIX, and nothing else notices when it falls behind the code:
// up to 1.0.4 it showed the 1.0.1 shortcut, an insert "at cursor position" where the code inserts at the top
// of the file, and a hand-written demo with `-` bullets where the code emits `•`. So the README is read here
// like the other specs read their config file, and held to what `package.json` declares, to the messages the
// code raises, to the files under `src/` and to the text it builds.

interface Manifest {
  engines: { vscode: string };
  contributes: {
    commands: { command: string; title: string }[];
    keybindings: { key: string; mac?: string }[];
  };
  scripts: Record<string, string>;
}

// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const root = resolve(__dirname, '..', '..', '..');
const read = (file: string): string => readFileSync(resolve(root, file), 'utf8');
const manifest = JSON.parse(read('package.json')) as Manifest;
// Whatever the checkout and the editors left: Windows may check a file out with CRLF, and an editor may trim the
// trailing spaces of a line or keep them. A reader sees none of that, so none of it may fail a spec. Applied to
// the README and to the text the code builds, so that both are compared as a reader sees them.
const lines = (text: string): string => text.replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '');
const readme = lines(read('README.md'));

// The text between the fences of the n-th fenced `python` block of the README; a block ends with a newline.
function pythonBlock(n: number): string {
  const blocks = [...readme.matchAll(/```python\n([\s\S]*?)```/g)].map((match) => match[1]);
  expect(blocks[n], `python block ${n} of README.md`).toBeDefined();
  return blocks[n];
}

// A keybinding of `package.json` as the README spells a chord: `alt+cmd+j cmd+l` → `Option+Cmd+J Cmd+L`.
function notation(chord: string, mac: boolean): string {
  const names: Record<string, string> = { ctrl: 'Ctrl', shift: 'Shift', alt: mac ? 'Option' : 'Alt', cmd: 'Cmd' };
  const key = (part: string): string => names[part] ?? part[0].toUpperCase() + part.slice(1);
  return chord.split(' ').map((stroke) => stroke.split('+').map(key).join('+')).join(' ');
}

// The modules that raise the messages of the Troubleshooting table: LeetCode's errors, and those of a problem that
// is not inserted (`src/fetchAndInsert.ts`), of a problem file that is not made (`src/problemFile.ts`) and of a link
// that is not found, opened or copied (`src/problemLink.ts`).
const sources = ['src/leetcodeApi.ts', 'src/leetcodeCrawler.ts', 'src/fetchAndInsert.ts', 'src/problemFile.ts', 'src/problemLink.ts'].map(read);

// The messages the Troubleshooting table names: the backticked spans of its first column, with "…" and "(…)" (the
// problem's title and number) removed. The other columns are written for the reader, not spelled by the code.
function troubleshootingPieces(): string[] {
  const start = readme.indexOf('| The message contains');
  const table = readme.slice(start, readme.indexOf('</details>', start));
  const rows = table.split('\n').filter((row) => row.startsWith('| `'));
  return rows.flatMap((row) => [...row.split('|')[1].matchAll(/`([^`]+)`/g)])
    .map((match) => match[1].replace(/"…"|\(…\)/g, '').trim())
    .filter((piece) => piece !== '');
}

describe('README.md', () => {
  it('only calls npm scripts that exist in package.json', () => {
    // `npm test` runs the script `test`; `npm ci` is a command of npm's own, not a script.
    const called = [...readme.matchAll(/npm (?:run )?([\w:-]+)/g)]
      .map((match) => match[1])
      .filter((name) => name !== 'ci');
    expect(called.length).toBeGreaterThan(0);
    for (const name of called) {
      expect(manifest.scripts, `npm ${name}`).toHaveProperty(name);
    }
  });

  it('shows in its shortcut table every shortcut package.json contributes', () => {
    // Only the table: the same chord elsewhere in the README would hide a stale row, as the 1.0.1 chord stayed
    // in one line after the table was updated.
    const table = readme.slice(readme.indexOf('### Keyboard Shortcut'), readme.indexOf('### Quick Start'));
    expect(table.length).toBeGreaterThan(0);
    for (const binding of manifest.contributes.keybindings) {
      if (binding.mac) {
        expect(table).toContain(`\`${notation(binding.mac, true)}\``);
      }
      expect(table).toContain(`\`${notation(binding.key, false)}\``);
    }
  });

  it('names every command by the title package.json contributes', () => {
    for (const command of manifest.contributes.commands) {
      expect(readme).toContain(`\`${command.title}\``);
    }
  });

  it('names the oldest VS Code package.json declares support for', () => {
    // `^1.74.0` and `~1.74.0` are both read as "1.74".
    const floor = /^[\^~](\d+\.\d+)\.\d+$/.exec(manifest.engines.vscode)?.[1];
    expect(floor, `engines.vscode is "${manifest.engines.vscode}"`).toBeDefined();
    expect(readme).toContain(`VS Code ${floor}+`);
  });

  it('sends contributors to BACKLOG.md', () => {
    const start = readme.indexOf('## 🤝 Contributing');
    const end = readme.indexOf('## 📄 License');
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    expect(readme.slice(start, end)).toContain('](BACKLOG.md)');
  });

  it('lists under src/ in its project structure every file outside the folders of specs, those folders, and nothing else', () => {
    // Up to 1.0.4 the tree named two source files, and every module added since went unlisted: nothing noticed.
    // An entry is read with the path the tree gives it under `src/`: `extension.ts`, `search/query.ts`.
    const start = readme.indexOf('### Project Structure');
    const end = readme.indexOf('### Building', start);
    expect(start, '### Project Structure in README.md').toBeGreaterThan(-1);
    expect(end, '### Building after it').toBeGreaterThan(start);
    const block = readme.slice(start, end).split('\n');
    const srcLine = block.findIndex((line) => /^[├└]── src\//.test(line));
    expect(srcLine, 'the `src/` line of the tree').toBeGreaterThan(-1);
    const listed: string[] = [];
    // The lines after the `src/` line that start with its `│` are what the tree puts under `src/`; an entry of them
    // carries `├── `. A comment that runs on to a second line carries none, and is not an entry. Read so, `src/` must
    // not be the last entry of the tree: the children of that one start with spaces, and end the reading at once.
    for (const line of block.slice(srcLine + 1)) {
      if (!line.startsWith('│')) break;
      const entry = /[├└]── (\S+)/.exec(line)?.[1];
      if (entry) {
        listed.push(entry);
      }
    }

    // What is under `src/`: every TypeScript file outside the two folders of specs, and those two folders. A spec
    // itself is not listed by name, nor is a file of another type.
    // `encoding` is named because only that overload of `readdirSync` is typed as strings.
    const specFolders = ['test/unit/', 'test/suite/'];
    const present = readdirSync(resolve(root, 'src'), { recursive: true, encoding: 'utf8' })
      .map((entry) => entry.split(sep).join('/'))
      .filter((entry) => entry.endsWith('.ts') && !specFolders.some((folder) => entry.startsWith(folder)))
      .concat(specFolders);

    expect(listed.sort()).toEqual(present.sort());
  });

  it('names the error messages of its Troubleshooting table the way the code spells them', () => {
    const pieces = troubleshootingPieces();
    expect(pieces.length).toBeGreaterThan(10);
    for (const piece of pieces) {
      expect(sources.some((source) => source.includes(piece)), piece).toBe(true);
    }
  });

  it('shows as its demo the text the extension inserts for Two Sum', async () => {
    // One request, answered with the fixture: no network. A transport resolves with the response body.
    const crawler = new LeetCodeCrawler({ transport: async () => ({ data: { question: twoSumQuestion } }) });
    const inserted = lines(formatProblemContent(await crawler.fetchProblem(1, 'Two Sum', 'two-sum')));

    expect(pythonBlock(0)).toBe(inserted);
  });

  it('shows the uncommented TreeNode definition as the extension writes it', () => {
    // The definition comment and the class, up to where LeetCode's starter code goes on with `class Solution:`.
    const definition = uncommentClassDefinitions(treeSnippet).split('\nclass Solution:')[0] + '\n';

    expect(pythonBlock(1)).toBe(definition);
  });

  it('shows the runnable file the extension inserts for Two Sum with leetcode.makeRunnable on (BACKLOG P1-5c)', async () => {
    // With the setting on, the starter code is made runnable (src/text/runnable.ts): the typing import, `pass` in the empty
    // body and a main block with a call per example
    const crawler = new LeetCodeCrawler({ transport: async () => ({ data: { question: twoSumQuestion } }), makeRunnable: () => true });
    const inserted = lines(formatProblemContent(await crawler.fetchProblem(1, 'Two Sum', 'two-sum')));

    // From the docstring's closing quotes on: the docstring is the demo's, which the spec above holds to the code
    expect(pythonBlock(2)).toBe(inserted.slice(inserted.indexOf('\n"""\n') + 1));
  });
});

