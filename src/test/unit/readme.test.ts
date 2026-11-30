import { readdirSync, readFileSync } from 'fs';
import { resolve, sep } from 'path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { LeetCodeCrawler } from '../../leetcodeCrawler';
import { ListedProblem, searchProblemList } from '../../search/local';
import { formatProblemContent, uncommentClassDefinitions } from '../../text/python';
import { treeSnippet, twoSumQuestion } from './fixtures';

// `README.md` (P0-12b). The README ships in the VSIX, and nothing else notices when it falls behind the code:
// up to 1.0.4 it showed the 1.0.1 shortcut, an insert "at cursor position" where the code inserts at the top
// of the file, and a hand-written demo with `-` bullets where the code emits `•`. So the README is read here
// like the other specs read their config file, and held to what `package.json` declares, to the messages the
// code raises (each way: INFRA-8), to the files under `src/`, to the text it builds and to what the search
// lists (INFRA-7).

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
// is not inserted (`src/fetchAndInsert.ts`), of a problem file that is not made (`src/problemFile.ts`), of a link
// that is not found, opened or copied (`src/problemLink.ts`), of hints that are not shown (`src/showHints.ts`) — and of a
// language the table names (`src/text/languages.ts`).
const sources = ['src/leetcodeApi.ts', 'src/leetcodeCrawler.ts', 'src/fetchAndInsert.ts', 'src/problemFile.ts', 'src/problemLink.ts', 'src/showHints.ts', 'src/text/languages.ts'].map(read);

/** The lines of the table whose first line is `header`: from it to the first line after it that is no row of a table. */
function table(header: string): string[] {
  const start = readme.indexOf(header);
  expect(start, `"${header}" in README.md`).toBeGreaterThan(-1);
  const lines = readme.slice(start).split('\n');
  const end = lines.findIndex((line, index) => index > 0 && !line.startsWith('|'));
  return end < 0 ? lines : lines.slice(0, end);
}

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

// The other way round (BACKLOG INFRA-8). The spec above asks the code for each piece the table names; nothing asked the
// README for a message, so a new LeetCodeError without a row kept the gate green. So the sources are read here as
// TypeScript, not as text: every `new LeetCodeError(…)` under `src/` that is not a spec, with the message its source types.

/** A `LeetCodeError` a source raises: where, its kind, the argument of its message as it is typed (runs of whitespace made one
 * space), the messages the argument can be as its source types them, and whether the spec cannot read all of them. */
interface Raised {
  file: string;
  line: number;
  kind: string;
  argument: string;
  messages: string[];
  unreadable: boolean;
}

/** The message a literal is, as its source types it — a template keeps its `${…}` —; none for anything else. */
function literal(node: ts.Expression, source: ts.SourceFile): string | undefined {
  if (ts.isTemplateExpression(node)) {
    return node.getText(source).slice(1, -1);
  }
  return ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) ? node.text : undefined;
}

/**
 * The expressions an argument ends in: itself; what parentheses hold; both branches of a conditional; what a constant of the
 * module's top level is declared with — one declared inside a function is not followed. So a call or a concatenation ends in
 * itself, which `literal` cannot read.
 */
function leavesOf(expression: ts.Expression, constants: Map<string, ts.Expression>): ts.Expression[] {
  if (ts.isParenthesizedExpression(expression)) {
    return leavesOf(expression.expression, constants);
  }
  if (ts.isConditionalExpression(expression)) {
    return [...leavesOf(expression.whenTrue, constants), ...leavesOf(expression.whenFalse, constants)];
  }
  const declared = ts.isIdentifier(expression) ? constants.get(expression.text) : undefined;
  return declared ? leavesOf(declared, constants) : [expression];
}

/** Every `LeetCodeError` a TypeScript source raises, in the order of its text. */
function raisedIn(file: string, text: string): Raised[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
  const constants = new Map<string, ts.Expression>();
  const sites: { line: number; kind: string; node: ts.Expression }[] = [];
  // The `const` statements of the module's top level
  for (const statement of source.statements) {
    if (ts.isVariableStatement(statement)) {
      for (const { name, initializer } of statement.declarationList.declarations) {
        if (ts.isIdentifier(name) && initializer) {
          constants.set(name.text, initializer);
        }
      }
    }
  }
  const visit = (node: ts.Node): void => {
    // The compiler sees to two arguments, a kind and a message
    const [kind, message] = ts.isNewExpression(node) && node.expression.getText(source) === 'LeetCodeError' ? node.arguments ?? [] : [];
    if (kind && message) {
      sites.push({
        line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
        kind: ts.isStringLiteral(kind) ? kind.text : kind.getText(source),
        node: message,
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return sites.map((site) => {
    const leaves = leavesOf(site.node, constants);
    return {
      file, line: site.line, kind: site.kind, argument: site.node.getText(source).replace(/\s+/g, ' ').trim(),
      messages: leaves.flatMap((leaf) => literal(leaf, source) ?? []),
      unreadable: leaves.some((leaf) => literal(leaf, source) === undefined),
    };
  });
}

/** Every TypeScript file under `src/` outside `src/test/`: the extension's sources, the specs left out. */
const modules: string[] = readdirSync(resolve(root, 'src'), { recursive: true, encoding: 'utf8' })
  .map((entry) => entry.split(sep).join('/'))
  .filter((entry) => entry.endsWith('.ts') && !entry.startsWith('test/'))
  .map((entry) => `src/${entry}`);

/**
 * The messages a source builds in a way the spec cannot read — a call, a concatenation —, each by the argument as it is typed, runs
 * of whitespace made one space, and with a piece of its row of the Troubleshooting table. A name here that no source raises any more fails the spec, so the list
 * cannot outlive its message.
 */
const NAMED_BY_HAND: Record<string, string> = {};

describe('what a source raises', () => {
  it('is read as TypeScript: a string, a template, either branch of a conditional and a top-level constant — nothing else', () => {
    const source = [
      "// new LeetCodeError('blocked', 'in a comment: not code')",
      'const SAID = `LeetCode said: ${said}`;',
      "const SHADOWED = 'declared at the top level';",
      "throw new LeetCodeError('network', 'Could not reach LeetCode (unknown error).');",
      'throw new LeetCodeError(\'network\', `Could not reach LeetCode.`);',
      "throw new LeetCodeError('timeout', ('LeetCode did not answer in time.'));",
      "return new LeetCodeError('graphql', SAID, { cause });",
      "return new LeetCodeError('blocked', outage ? `LeetCode had a server error${http}.` : `LeetCode refused the request${http}.`, { cause: error });",
      "return new LeetCodeError('blocked', outage ? `LeetCode had a server error${http}.` : messageOf(outage));",
      "throw new LeetCodeError('blocked', said.join(' '));",
      "function inFunction() { const SHADOWED = 'declared in a function'; return new LeetCodeError('blocked', SHADOWED); }",
      "function inFunctionToo() { const MESSAGE = 'declared in a function'; return new LeetCodeError('blocked', MESSAGE); }",
      "throw new Error('no LeetCodeError');",
      'throw new LeetCodeError(',
      "  'blocked',",
      '  messageOf(',
      '    outage),',
      ');',
    ].join('\n');
    const raised = raisedIn('x.ts', source);

    // Line, kind, messages and whether all of them were read — the lines of `source`, one-based; the file is left out
    expect(raised.map(({ line, kind, messages, unreadable }) => [line, kind, messages, unreadable])).toEqual([
      [4, 'network', ['Could not reach LeetCode (unknown error).'], false],
      [5, 'network', ['Could not reach LeetCode.'], false],
      [6, 'timeout', ['LeetCode did not answer in time.'], false],
      [7, 'graphql', ['LeetCode said: ${said}'], false],
      [8, 'blocked', ['LeetCode had a server error${http}.', 'LeetCode refused the request${http}.'], false],
      [9, 'blocked', ['LeetCode had a server error${http}.'], true],
      [10, 'blocked', [], true],
      [11, 'blocked', ['declared at the top level'], false],
      [12, 'blocked', [], true],
      [14, 'blocked', [], true],
    ]);
    // The argument as typed is a name of `NAMED_BY_HAND`: its line breaks and indentation make it no other name
    expect(raised[raised.length - 1].argument).toBe('messageOf( outage)');
  });
});

// The search text of the README (BACKLOG INFRA-7). P0-9 and P0-10 changed what the search does — one kept list, searched
// in memory — and no spec saw the README fall behind. Each input of "Search Examples" and the "8" the README shows
// elsewhere are held here to the search over a list of the problems the text names. The rules themselves — the fallback
// of "number. title" among them — are `src/test/unit/search/local.test.ts`'s to pin.

/** A problem of that list. No search reads the slug or the difficulty, so the slug is made of the id and the title. */
function listed(questionId: string, title: string): ListedProblem {
  return {
    questionId,
    title,
    titleSlug: `${questionId} ${title}`.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    difficulty: 'Easy',
    paidOnly: false,
  };
}

/**
 * LeetCode's problems as the README's search text names them, each with neighbours that make what it says a result of the
 * search's rules: a problem between Two Sum and 3Sum, numbers that share a first digit, two more titled "Two Sum". The list is
 * in no order of its own, so that lowest-number-first is the search's doing.
 * LeetCode's numbers and titles as known on 2026-11-30 — not a capture, the loop being offline.
 */
const catalogue: ListedProblem[] = [
  listed('841', 'Keys and Rooms'),
  listed('16', '3Sum Closest'),
  listed('80', 'Remove Duplicates from Sorted Array II'),
  listed('1', 'Two Sum'),
  listed('842', 'Split Array into Fibonacci Sequence'),
  listed('84', 'Largest Rectangle in Histogram'),
  listed('17', 'Letter Combinations of a Phone Number'),
  listed('840', 'Magic Squares In Grid'),
  listed('18', '4Sum'),
  listed('82', 'Remove Duplicates from Sorted List II'),
  listed('167', 'Two Sum II - Input Array Is Sorted'),
  listed('8', 'String to Integer (atoi)'),
  listed('15', '3Sum'),
  listed('2', 'Add Two Numbers'),
  listed('170', 'Two Sum III - Data structure design'),
  listed('81', 'Search in Rotated Sorted Array II'),
];

/** The limit the command gives a search (`src/pickProblem.ts`): at most 10 problems. */
const SEARCH_LIMIT = 10;

/** What the search lists over the catalogue, as the rows of the list write their numbers: "0001", "0841". */
function listedAs(query: string): string[] {
  return searchProblemList(catalogue, query, SEARCH_LIMIT).map(problem => problem.questionId.padStart(4, '0'));
}

/** The rows of "Search Examples": what was typed, and what the row says is found. */
function searchExamples(): Map<string, string> {
  const start = readme.indexOf('### Search Examples');
  const end = readme.indexOf('\n### ', start);
  expect(start, '"Search Examples" in README.md').toBeGreaterThan(-1);
  expect(end, 'a heading after "Search Examples"').toBeGreaterThan(start);
  const rows = readme.slice(start, end).split('\n').filter(row => row.startsWith('| `'));
  return new Map(rows.map((row) => {
    const cells = row.split('|');
    return [cells[1].trim().replace(/^`|`$/g, ''), cells[2].trim()];
  }));
}

/** For each input of "Search Examples", the problems the search lists first — the numbers its row names. */
const FIRST_LISTED: [input: string, first: string[]][] = [
  ['841', ['0841']],
  ['84', ['0084', '0840', '0841', '0842']],
  ['Two Sum', ['0001', '0167']],
  ['sum', ['0001', '0015', '0016', '0018']],
  ['841. Keys', ['0841']],
];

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

  // The spec above asks for the title once, anywhere in the README. Where a reader looks for a command: a row of the features table,
  // a Usage section of its own, and — for what can go wrong — the Troubleshooting table, whose summary names it and which has a row
  // for each message the command shows itself, the command named in the row. Held for this command alone: no spec asks the README
  // for the other commands' own messages (BACKLOG INFRA-36)
  it('gives LeetCode: Show Hints a features row, a Usage section and a Troubleshooting row for each message it shows itself (BACKLOG P1-10h)', () => {
    const title = '`LeetCode: Show Hints`';

    expect(table('| Feature | Description |').filter((row) => row.includes(title))).toHaveLength(1);
    const section = readme.indexOf('### Show Hints');
    expect(section, '"### Show Hints" in README.md').toBeGreaterThan(-1);
    expect(readme.slice(section, readme.indexOf('\n### ', section + 1))).toContain(title);

    // The summary of the first block of Troubleshooting, the one with the table: what went wrong, as a reader scans for it
    const summary = readme.split('\n').find((line) => line.startsWith('<summary><strong>') && line.includes('Search error'));
    expect(summary).toBeDefined();
    expect(summary).toMatch(/hints/i);

    // The two messages of its own, and `Error: ` with the cause. That row names the two messages a request for hints fails with
    // that are its own (P1-10e): of `LeetCode has no problem "…"`, the row above advises a search, and this command searches nothing
    const rows = table('| The message contains').filter((row) => row.includes(title));
    for (const piece of ['No problem found to show hints for', 'No hints to show', 'Error: ']) {
      expect(rows.some((row) => row.includes(`\`${piece}\``)), `a row for a message containing "${piece}"`).toBe(true);
    }
    const errorRow = rows.find((row) => row.includes('`Error: `')) ?? '';
    expect(errorRow).toContain('`LeetCode has no problem "…"`');
    expect(errorRow).toContain("`LeetCode's answer about the hints of`");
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

  it('gives a row of its Troubleshooting table to every LeetCodeError the sources raise (BACKLOG INFRA-8)', () => {
    const pieces = troubleshootingPieces();
    const raised = modules.flatMap((file) => raisedIn(file, read(file)));
    // A reader that read nothing would read nothing
    expect(raised.length).toBeGreaterThan(0);

    // A message as its source types it, a row when one of the table's pieces occurs in it
    const withoutRow = raised.flatMap(({ file, line, kind, messages }) =>
      messages.filter((message) => !pieces.some((piece) => message.includes(piece)))
        .map((message) => `${file}:${line} (${kind}): ${message}`));
    expect(withoutRow, 'no row of the Troubleshooting table names a piece of these messages').toEqual([]);

    // What the spec cannot read is named by hand, with a piece of the table; the same argument at two sites is one name
    const unreadable = [...new Set(raised.filter((raised) => raised.unreadable).map(({ argument }) => argument))].sort();
    expect(unreadable, 'messages the spec cannot read: name the row of each in NAMED_BY_HAND').toEqual(Object.keys(NAMED_BY_HAND).sort());
    for (const piece of Object.values(NAMED_BY_HAND)) {
      expect(pieces, `NAMED_BY_HAND: ${piece}`).toContain(piece);
    }
  });

  it('names in Search Examples every input it is held to, and for each the problems the search lists first (BACKLOG INFRA-7)', () => {
    const rows = searchExamples();
    // A row added to the table is held to nothing until it is named here
    expect([...rows.keys()].sort()).toEqual(FIRST_LISTED.map(([input]) => input).sort());

    for (const [input, first] of FIRST_LISTED) {
      expect(listedAs(input).slice(0, first.length), `${input}: what the search lists first`).toEqual(first);
      // The README's half of the tie: its row names each of them, each after the one before it
      const row = rows.get(input) ?? '';
      let namedAt = -1;
      for (const id of first) {
        namedAt = row.indexOf(id, namedAt + 1);
        expect(namedAt, `${input}: its row names ${id} after the one before it`).toBeGreaterThan(-1);
      }
    }
  });

  it('shows 8 finding 8, 80, 81 and 82 first, in its features row and in Quick Start (BACKLOG INFRA-7)', () => {
    // `(e.g., "8" → 8, 80, 81, 82, ...)` and "By number prefix: `8` (8, 80, 81, 82, ..., the lowest numbers first)"
    const shown = [...readme.matchAll(/"8" → (\d+(?:, \d+)*)|`8` \((\d+(?:, \d+)*)/g)].map(match => match[1] ?? match[2]);
    expect(shown.length).toBe(2);

    const first = searchProblemList(catalogue, '8', SEARCH_LIMIT).map(problem => problem.questionId);
    // However many numbers a place shows, they are the search's first ones
    for (const numbers of shown) {
      const shownNumbers = numbers.split(', ');
      expect(shownNumbers, `${shownNumbers.length} numbers shown`).toEqual(first.slice(0, shownNumbers.length));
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

