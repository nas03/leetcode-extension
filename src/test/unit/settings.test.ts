import { readFileSync } from 'fs';
import { resolve } from 'path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { AUTO, LANGUAGES } from '../../text/languages';

/**
 * The settings where no other spec looks for them: what `package.json` contributes and where the README documents them.
 * Of `leetcode.keepExamples` (BACKLOG P0-8b) also, that the one crawler the commands share reads it, and (BACKLOG P0-10c)
 * that the crawler's store of the problem list is the activation's `globalState`. What that setting
 * does to a description is in `src/test/unit/text/html.test.ts` and in `leetcodeCrawler.network.test.ts`; read from VS
 * Code's configuration, it is in `src/test/suite/extension.test.ts`, and the folder of `leetcode.workspaceFolder` (P1-9e),
 * as `newProblemFile` reads it, in `src/test/suite/newFile.test.ts`.
 * Of `leetcode.showHeader` (BACKLOG P1-10b), that the same crawler reads it too. What it leaves out of a docstring is in
 * `src/test/unit/text/python.test.ts`; read from VS Code's configuration, in `src/test/suite/extension.test.ts`.
 * Of `leetcode.language` (BACKLOG P1-1d), what package.json contributes and where the README documents it. The crawler does not read
 * it: `LeetCode: Fetch Problem`, `LeetCode: Fetch Daily Problem` and `LeetCode: New Problem File` do, when the command runs
 * (src/test/suite/pickProblem.test.ts, src/test/suite/daily.test.ts, src/test/suite/newFile.test.ts).
 * Of `leetcode.makeRunnable` (BACKLOG P1-5c) the same: the one crawler reads it — the spec of P2-50's, at the end of this file, holds
 * every reader to the literal. What it does to a problem is in `src/test/unit/leetcodeCrawler.network.test.ts`; read from VS Code's
 * configuration, in `src/test/suite/extension.test.ts`.
 * Of the two commands that act on a problem's link (BACKLOG P1-10d), what the Command Palette runs: the contribution and
 * the registration. Of the command that shows a problem's hints (BACKLOG P1-10h) the same, and that it has no default shortcut.
 * Of `leetcode.cacheTtlMinutes` (BACKLOG P1-8a), what package.json contributes and where the README documents it; the one crawler
 * reads it, as the spec of P2-50's holds.
 */

interface Manifest {
  contributes: {
    commands: { command: string; title: string; category: string }[];
    keybindings?: { command: string }[];
    configuration?: { title: string; properties: Record<string, unknown> };
  };
}

// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const root = resolve(__dirname, '..', '..', '..');
const read = (file: string): string => readFileSync(resolve(root, file), 'utf8');
const manifest = JSON.parse(read('package.json')) as Manifest;
const property = (): Record<string, unknown> | undefined =>
  manifest.contributes.configuration?.properties['leetcode.keepExamples'] as Record<string, unknown> | undefined;
/** `src/extension.ts`, parsed: the crawler `activate` makes is read in it under whatever name its class goes by (`crawlersMadeIn`). */
const extension = ts.createSourceFile('extension.ts', read('src/extension.ts'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

describe('leetcode.keepExamples', () => {
  // The settings editor offers what the type says and starts from the default: `true` here would turn the examples
  // back on for every user
  it('is contributed as a boolean setting that is off by default', () => {
    expect(property()).toEqual({ type: 'boolean', default: false, description: expect.any(String) });
  });

  it('is documented in the README, with the default package.json declares', () => {
    const row = read('docs/REFERENCE.md').split('\n').find((line) => line.startsWith('| `leetcode.keepExamples`'));

    expect(row, 'the row of `leetcode.keepExamples` in README.md').toBeDefined();
    expect(row).toContain(`| \`${property()?.default}\` |`);
  });

  // The crawler is made inside `activate`, where no test reaches: VS Code calls it with its context alone, and the
  // commands then use the crawler they were registered with (`pickAndFetchProblem`, `fetchDailyProblem` — their specs
  // are in src/test/suite/). A crawler made without the reader would remove the examples whatever the setting says,
  // and a second one would have a cache of its own. So this reads the source: one crawler, handed to every command — counted under
  // whatever name its class goes by, an aliased import's too, and with its class named nowhere else (`crawlersMadeIn`,
  // `classNamedElsewhereIn`, BACKLOG P2-330). Which readers the literal names is the spec of P2-50's (at the end of this file), by the
  // value each property is given; this one holds what that one does not state — one crawler, given the store of the problem list as
  // `listStore`, a shorthand property — and no longer the literal's whole line, which every new setting changed and two lanes conflicted
  // on (BACKLOG P2-276, a human's decision)
  it('is read by the one crawler activate makes for every command', () => {
    const made = crawlersMadeIn(extension, extension);

    // One over the whole file, under whatever name: under an aliased import none was counted up to BACKLOG P2-330. The names a red run
    // prints are the class's, as the file spells them
    const names = made.map((crawler) => crawler.expression.getText());
    expect(names, `crawlers made in src/extension.ts: ${names.length === 0 ? 'none' : names.join(', ')}`).toHaveLength(1);
    // And its class named in no other place: a spelling the reading does not follow — a subclass, a new in parentheses — writes it there
    const elsewhere = classNamedElsewhereIn(extension, made);
    expect(elsewhere, `LeetCodeCrawler named elsewhere in src/extension.ts: ${elsewhere.join(', ')}`).toEqual([]);
    // As a shorthand property, as P2-276 held it: under another key the store would be given, and the key not named
    const shorthand = literalOf(made[0])?.properties.filter(ts.isShorthandPropertyAssignment).map((property) => property.name.text);
    expect(shorthand, `the shorthand properties of the literal: ${shorthand?.join(', ')}`).toContain('listStore');
    expect(extension.text).toMatch(/^ {4}context\.subscriptions\.push\(registerFetchProblem\(crawler\)\);$/m);
    expect(extension.text).toMatch(/^ {4}context\.subscriptions\.push\(registerFetchDailyProblem\(crawler\)\);$/m);
    expect(extension.text).toMatch(/^ {4}context\.subscriptions\.push\(registerNewProblemFile\(crawler\)\);$/m);
    expect(extension.text).toMatch(/^ {4}context\.subscriptions\.push\(registerRefreshProblemList\(crawler\)\);$/m);
  });
});

/** A setting as `package.json` contributes it. */
function setting(name: string): Record<string, unknown> | undefined {
  return manifest.contributes.configuration?.properties[name] as Record<string, unknown> | undefined;
}

describe('leetcode.workspaceFolder (BACKLOG P1-9e)', () => {
  // The settings editor offers a text box and starts from the default: an empty one is what leaves the folder to the workspace
  it('is contributed as a string setting that is empty by default', () => {
    expect(setting('leetcode.workspaceFolder')).toEqual({ type: 'string', default: '', description: expect.any(String) });
  });

  it('is documented in the README, with the default package.json declares', () => {
    const row = read('docs/REFERENCE.md').split('\n').find((line) => line.startsWith('| `leetcode.workspaceFolder`'));

    expect(row, 'the row of `leetcode.workspaceFolder` in README.md').toBeDefined();
    // An empty string cannot be shown in a code span, so the row names it in words: the default is empty
    expect(setting('leetcode.workspaceFolder')?.default).toBe('');
    expect(row).toContain('| *(empty)* |');
  });
});

describe('leetcode.showHeader (BACKLOG P1-10b)', () => {
  // The settings editor offers what the type says and starts from the default: `false` here would leave the header out
  // of every docstring
  it('is contributed as a boolean setting that is on by default', () => {
    expect(setting('leetcode.showHeader')).toEqual({ type: 'boolean', default: true, description: expect.any(String) });
  });

  it('is documented in the README, with the default package.json declares and how it is read', () => {
    const row = read('docs/REFERENCE.md').split('\n').find((line) => line.startsWith('| `leetcode.showHeader`'));

    expect(row, 'the row of `leetcode.showHeader` in README.md').toBeDefined();
    expect(row).toContain(`| \`${setting('leetcode.showHeader')?.default}\` |`);
    // Read as `leetcode.keepExamples` is: at every fetch, so that a change applies to the next one. The sentence names every
    // setting read that way, this one among them: one about another setting alone would pass a looser check
    expect(read('docs/REFERENCE.md')).toMatch(/`leetcode\.keepExamples`, `leetcode\.showHeader` and `leetcode\.makeRunnable` are read each time a problem is fetched/);
  });

  // That the one crawler `activate` makes reads the setting too is the spec of `leetcode.keepExamples` above: the one
  // literal it states names all three readers. That this reader reads VS Code's configuration: src/test/suite/extension.test.ts
});

// BACKLOG P2-408, from the build of P2-308. Since P1-1b a problem is written in the comments of its language — a Python docstring, a block
// comment, a line comment —, and the two descriptions VS Code's Settings UI shows said "the docstring", as though a Java file carried no header
// and kept no examples. Each says "the comments" now, as README's rows do since P2-308; what the comments hold in each kind of comment is that
// spec's, in src/test/unit/readme.test.ts
describe('the descriptions of leetcode.keepExamples and leetcode.showHeader (BACKLOG P2-408)', () => {
  it.each([
    ['leetcode.keepExamples', ['Keep the Examples section of a problem in the comments', 'By default the examples are removed.']],
    ['leetcode.showHeader', ['Start the comments a problem is written in', "with the problem's header",
      'Turn this off to insert the description and the starter code alone.']],
  ] as const)('%s says the comments of every language, not the docstring alone', (key, said) => {
    const description = setting(key)?.description;
    expect(description, `the description of ${key}`).toEqual(expect.any(String));
    const text = String(description);
    expect(text).toContain('a Python docstring, or the comments of another language');
    // "docstring" stands only in that phrase: "the inserted docstring", "the docstring" are refused
    expect(text).not.toMatch(/docstring\b(?!, or the comments of another language)/i);
    for (const claim of said) expect(text).toContain(claim);
    // One line, as the Settings UI shows a description
    expect(text).not.toMatch(/[\r\n]/);
  });
});

describe('leetcode.makeRunnable (BACKLOG P1-5c)', () => {
  // The settings editor offers what the type says and starts from the default: `true` here would put the runnable code
  // into every file
  it('is contributed as a boolean setting that is off by default', () => {
    expect(setting('leetcode.makeRunnable')).toEqual({ type: 'boolean', default: false, description: expect.any(String) });
  });

  it('is documented in the README, with the default package.json declares and how it is read', () => {
    const row = read('docs/REFERENCE.md').split('\n').find((line) => line.startsWith('| `leetcode.makeRunnable`'));

    expect(row, 'the row of `leetcode.makeRunnable` in README.md').toBeDefined();
    expect(row).toContain(`| \`${setting('leetcode.makeRunnable')?.default}\` |`);
    // Read at every fetch, as `leetcode.keepExamples` is: the sentence must name this setting
    expect(read('docs/REFERENCE.md')).toMatch(/`leetcode\.makeRunnable` are read each time a problem is fetched/);
  });

  // BACKLOG P2-72, decided by a human on 2026-12-03: a Pandas starter is made runnable as Python3's is, and gets the typing
  // import and `pass` alone — no main block, for its `def` stands in no class, so none of its examples becomes a call. The row
  // and the description named the Python3 starter alone; both say so now. What the crawler writes is held where it always was:
  // the spec of the captured Pandas starter, in `leetcodeCrawler.network.test.ts`
  it('says in the README and in its description that a Pandas starter is made runnable too, and that it gets no main block', () => {
    const row = read('docs/REFERENCE.md').split('\n').find((line) => line.startsWith('| `leetcode.makeRunnable`'));
    const description = setting('leetcode.makeRunnable')?.description;

    expect(row).toContain('A Pandas starter is made runnable too');
    expect(row).toContain('no main block');
    expect(description).toContain('A Pandas starter is made runnable too');
    expect(description).toContain('no main block');
  });

  // BACKLOG P2-421, decided by a human on 2026-12-04: the features row names Pandas beside Python3, and the row of the setting points to
  // "Not built yet" for the second reason a database problem gets no main block — its `Input:` stands alone above a table. That the row's
  // first reason names the captured Pandas starters, and every one of them: `capturedStarters.test.ts`
  it('names Pandas beside Python3 in the features row, and points the row of the setting to "Not built yet" for a database problem\'s input (BACKLOG P2-421)', () => {
    const readme = read('docs/REFERENCE.md');
    const features = readme.split('\n').find((line) => line.startsWith('| 🏃 **A File That Runs**'));
    const row = readme.split('\n').find((line) => line.startsWith('| `leetcode.makeRunnable`'));

    expect(features).toContain('the Python3 or Pandas starter code run as it is');
    expect(features).toContain('for a Python3 method, a main block');
    expect(row).toContain('besides, a database problem\'s `Input:` stands alone above a table (see "Not built yet" under [Demo](#-demo))');
    // What the row points to: the heading its link names, and the paragraph under it giving the same reason
    expect(readme).toMatch(/^## 📸 Demo$/m);
    const demo = readme.slice(readme.indexOf('## 📸 Demo'));
    expect(demo).toMatch(/^Not built yet: /m);
    expect(demo).toMatch(/a database problem, such as Combine Two Tables or Second\s+Highest Salary, whose `Input:` stands alone above a table —\s+gives no call, so its file has no main block/);
    // The description of the setting says what its reason rests on, as the row does
    expect(setting('leetcode.makeRunnable')?.description).toContain('for the def of each of the two Pandas starters captured stands in no class');
  });

  // That the one crawler `activate` makes reads the setting: the spec of `leetcode.keepExamples` above, whose literal
  // names this reader. That this reader reads VS Code's configuration: src/test/suite/extension.test.ts
});

// BACKLOG P1-8a. For how many minutes a fetched problem is served from the crawler's cache. What the crawler does with it is in
// src/test/unit/leetcodeCrawler.network.test.ts; read from VS Code's configuration, in src/test/suite/extension.test.ts. That the one
// crawler `activate` makes reads it: the spec of `leetcode.keepExamples` above, whose literal names this reader.
describe('leetcode.cacheTtlMinutes (BACKLOG P1-8a)', () => {
  // The settings editor offers a number box and starts from the default: 5, the minutes the cache kept a problem before the setting
  // existed. A negative number is refused there: the crawler would read it as the default (`cacheTtlMinutesOf`)
  it('is contributed as a number setting of 0 or more, 5 by default', () => {
    expect(setting('leetcode.cacheTtlMinutes')).toEqual({ type: 'number', default: 5, minimum: 0, description: expect.any(String) });
    expect(String(setting('leetcode.cacheTtlMinutes')?.description)).toMatch(/\b0 asks LeetCode every time/);
  });

  it('is documented in the README, with the default package.json declares and how it is read', () => {
    const row = read('docs/REFERENCE.md').split('\n').find((line) => line.startsWith('| `leetcode.cacheTtlMinutes`'));

    expect(row, 'the row of `leetcode.cacheTtlMinutes` in README.md').toBeDefined();
    expect(row).toContain(`| \`${setting('leetcode.cacheTtlMinutes')?.default}\` |`);
    expect(row).toContain('`0`');
    expect(read('docs/REFERENCE.md')).toMatch(/`leetcode\.cacheTtlMinutes` is read each time a problem could be served from memory, so a\s+change applies at once/);
  });
});

// BACKLOG P1-14. After how many seconds a request LeetCode has not answered is given up. What the crawler does with it is in
// src/test/unit/leetcodeCrawler.network.test.ts; read from VS Code's configuration, in src/test/suite/extension.test.ts. That the one
// crawler `activate` makes reads it: the spec of `leetcode.keepExamples` above, whose literal names this reader.
describe('leetcode.requestTimeoutSeconds (BACKLOG P1-14)', () => {
  // The settings editor offers a number box from 1 to 600 and starts from the default; a value outside is read as the default
  // (`requestTimeoutSecondsOf`), so no value turns the deadline off
  it('is contributed as a number setting of 1 to 600, 15 by default', () => {
    expect(setting('leetcode.requestTimeoutSeconds')).toEqual({ type: 'number', default: 15, minimum: 1, maximum: 600, description: expect.any(String) });
    expect(String(setting('leetcode.requestTimeoutSeconds')?.description)).toContain('LeetCode did not answer in time');
  });

  it('is documented in the README, with the default package.json declares and how it is read', () => {
    const row = read('docs/REFERENCE.md').split('\n').find((line) => line.startsWith('| `leetcode.requestTimeoutSeconds`'));

    expect(row, 'the row of `leetcode.requestTimeoutSeconds` in README.md').toBeDefined();
    expect(row).toContain(`| \`${setting('leetcode.requestTimeoutSeconds')?.default}\` |`);
    expect(row).toContain('`LeetCode did not answer in time`');
    expect(read('docs/REFERENCE.md')).toMatch(/`leetcode\.requestTimeoutSeconds` is read at each request LeetCode is sent, so a change applies to the next one/);
  });
});

// BACKLOG P1-1d. The setting that names the language a problem is written in. What a command does with it is in the suite
// (src/test/suite/pickProblem.test.ts), as src/pickProblem.ts imports `vscode`, which no unit spec loads; the choice between the
// languages is `problemLanguage`'s (src/test/unit/text/languages.test.ts).
describe('leetcode.language (BACKLOG P1-1d)', () => {
  // The settings editor offers a drop-down of the enum and starts from the default. A language as the default would write every
  // problem in it, whatever the file's own; a slug missing from the enum could not be set from the editor; a value LeetCode names
  // no starter by would report every problem as having none in it. So: `auto`, and the slugs of the table, each once
  it('is contributed as a string setting, auto by default, that offers auto and the slugs of the table and nothing else', () => {
    expect(setting('leetcode.language')).toEqual({
      type: 'string',
      default: AUTO,
      enum: [AUTO, ...LANGUAGES.map(language => language.slug)],
      enumDescriptions: expect.any(Array),
      description: expect.any(String),
    });
  });

  // Shown beside its option in the editor: the name LeetCode gives the language, which `golang` and `cpp` do not spell out, and for
  // `auto` what it leaves the choice to
  it('describes auto by what it does, and each language by the name LeetCode gives it, in the order of the enum', () => {
    const descriptions: unknown = setting('leetcode.language')?.enumDescriptions;

    expect(descriptions).toHaveLength(LANGUAGES.length + 1);
    expect(String((descriptions as unknown[])[0])).toMatch(/editor|file/);
    expect((descriptions as unknown[]).slice(1)).toEqual(LANGUAGES.map(language => language.name));
  });

  // Shown under the setting in the editor. The description named one command (P1-1d), then two (P1-1e): every command that reads the
  // setting is named, as one that writes a problem in the language — in the sentence that says which commands do —, so that the next
  // one to read it is not left out unnoticed. Named anywhere else in the text is not enough: the last clause names a command too
  it('names in its description every command that reads the setting', () => {
    const description = String(setting('leetcode.language')?.description);
    const named = description.slice(0, description.indexOf(' write a problem in'));

    expect([...named.matchAll(/"([^"]+)"/g)].map((match) => match[1])).toEqual([
      'LeetCode: Fetch Problem',
      'LeetCode: Fetch Daily Problem',
      'LeetCode: New Problem File',
    ]);
  });

  it('is documented in the README, with the default package.json declares and how it is read', () => {
    const row = read('docs/REFERENCE.md').split('\n').find((line) => line.startsWith('| `leetcode.language`'));

    expect(row, 'the row of `leetcode.language` in README.md').toBeDefined();
    expect(row).toContain(`| \`${setting('leetcode.language')?.default}\` |`);
    // Read when a command runs, not at every fetch as the three settings above are: the crawler is told the language. Every command
    // that reads it is named — three since BACKLOG P1-1f —, so that the sentence about one or two alone does not pass
    expect(read('docs/REFERENCE.md')).toMatch(/`leetcode\.language` is read when `LeetCode: Fetch Problem`, `LeetCode: Fetch Daily Problem` or `LeetCode: New Problem File` runs/);
    // Every command that writes in the language the setting chooses is named in the row, and none is said to always write Python3:
    // up to P1-1f the row said so of `LeetCode: New Problem File`
    expect(row).toContain('`LeetCode: Fetch Problem`, `LeetCode: Fetch Daily Problem` and `LeetCode: New Problem File`');
    expect(row).not.toContain('always writes Python3');
  });
});

// BACKLOG P1-4a. The setting that says where a fetched problem goes in the file it goes into. What the seam makes of it is in the suite
// (src/test/suite/fetchAndInsert.test.ts), which also reads it from VS Code's configuration; the rule is src/test/unit/insertPosition.test.ts's.
describe('leetcode.insertPosition (BACKLOG P1-4a)', () => {
  // The settings editor offers a drop-down of the enum and starts from the default. `cursor` as the default would put every problem
  // where the cursor happens to be, where every problem went above the first line before the setting existed; a value missing from
  // the enum could not be set from the editor; another one offered would be read as `top` all the same (src/insertPosition.ts) —
  // a place promised that does not exist
  it('is contributed as a string setting, top by default, that offers top and cursor and nothing else', () => {
    expect(setting('leetcode.insertPosition')).toEqual({
      type: 'string',
      default: 'top',
      enum: ['top', 'cursor'],
      enumDescriptions: expect.any(Array),
      description: expect.any(String),
    });
  });

  // Shown beside its option in the editor: what each place is, the default saying where the problem went before the setting existed
  it('describes each place in the order of the enum', () => {
    const descriptions: unknown = setting('leetcode.insertPosition')?.enumDescriptions;

    expect(descriptions).toHaveLength(2);
    expect(String((descriptions as unknown[])[0])).toMatch(/above the first line/i);
    expect(String((descriptions as unknown[])[1])).toMatch(/cursor/i);
  });

  // Shown under the setting in the editor: the two commands that read it, by their titles, in the sentence that says which commands
  // insert a problem. A third command that reads the setting is to be named there and here — this reads the description alone, not
  // the sources. `LeetCode: New Problem File` writes a file of its own and reads no cursor: it is not named
  it('names in its description the two commands that read the setting, and no other', () => {
    const description = String(setting('leetcode.insertPosition')?.description);
    const named = description.slice(0, description.indexOf(' insert a problem'));

    expect([...named.matchAll(/"([^"]+)"/g)].map((match) => match[1])).toEqual([
      'LeetCode: Fetch Problem',
      'LeetCode: Fetch Daily Problem',
    ]);
  });

  it('is documented in the README, with the default package.json declares and how it is read', () => {
    const row = read('docs/REFERENCE.md').split('\n').find((line) => line.startsWith('| `leetcode.insertPosition`'));

    expect(row, 'the row of `leetcode.insertPosition` in README.md').toBeDefined();
    expect(row).toContain(`| \`${setting('leetcode.insertPosition')?.default}\` |`);
    // Read when a problem is inserted, not at every fetch and not when the command runs: the cursor is read with it. Every command
    // that reads it is named
    expect(read('docs/REFERENCE.md')).toMatch(/`leetcode\.insertPosition` is read when `LeetCode: Fetch Problem` or `LeetCode: Fetch Daily Problem` is about to insert a problem/);
    // What becomes of a value the setting does not offer is said too, as the paragraph of `leetcode.language` says it of that one
    expect(read('docs/REFERENCE.md')).toMatch(/value the setting does not offer[^.]* is read\s+as `top`/);
    expect(row).toContain('`LeetCode: Fetch Problem` and `LeetCode: Fetch Daily Problem`');
  });
});

// BACKLOG P0-10c. The crawler keeps the problem list it fetched in a store given at construction, so that it is
// downloaded at most once a day. The store the one crawler gets is this extension's `globalState`, which outlives the
// activation. Read here as above, from the source: the crawler is made inside `activate`. What the crawler does with a
// store is in `src/test/unit/leetcodeCrawler.network.test.ts`, and on VS Code's own `globalState` in
// `src/test/suite/problemList.test.ts`.
describe('the store of the problem list', () => {
  it('is the globalState VS Code gave activate, kept where the suite can read it', () => {
    const source = read('src/extension.ts');

    expect(source).toMatch(/^let globalStateOf: vscode\.Memento \| undefined;$/m);
    expect(source).toMatch(/^ {4}const listStore = context\.globalState;$/m);
    expect(source).toMatch(/^ {4}globalStateOf = listStore;$/m);
    expect(source).toMatch(/^ {4}return globalStateOf;$/m);
  });
});

// BACKLOG P1-10d. The two commands that act on a problem's link. They run inside VS Code (src/test/suite/problemLink.test.ts), as
// src/problemLink.ts imports `vscode`, which no unit spec loads. What a unit spec can hold is what the Command Palette runs:
// the contribution and the registration, which VS Code ties together outside the extension — as for the refresh of the list
// (src/test/unit/refreshList.test.ts).
describe('the commands LeetCode: Open Problem in Browser and LeetCode: Copy Problem Link', () => {
  // One row per command, so that a registration missing for one of the two alone is seen. The registrations are matched as
  // statements, so that a commented-out line cannot stand in for them
  it.each([
    ['LeetCode: Open Problem in Browser', 'leetcode.openProblemInBrowser', 'registerOpenProblemInBrowser'],
    ['LeetCode: Copy Problem Link', 'leetcode.copyProblemLink', 'registerCopyProblemLink'],
  ])('package.json contributes %s under the id src/problemLink.ts registers, which the extension registers', (title, id, register) => {
    expect(manifest.contributes.commands.find(entry => `${entry.category}: ${entry.title}` === title)).toEqual({ command: id, title: title.replace(/^LeetCode: /, ''), category: 'LeetCode' });
    expect(read('src/problemLink.ts')).toContain(`registerCommand('${id}', `);
    expect(read('src/extension.ts')).toMatch(new RegExp(`^ {4}context\\.subscriptions\\.push\\(${register}\\(crawler\\)\\);$`, 'm'));
  });
});

// BACKLOG P1-10h. The command that shows a problem's hints. It runs inside VS Code (src/test/suite/showHints.test.ts), as
// src/showHints.ts imports `vscode`. The contribution — the command and its chord — and the registration are VS Code's to tie
// together, which is what this spec holds — as above for the commands of a link. Unit specs load the module with `vscode` mocked,
// and hold what they read there: the message with no editor (src/test/unit/keybindingProbe.test.ts); the slug the command asks
// LeetCode for, and that a `URL:` line naming no problem is reported without asking (src/test/unit/readme.test.ts).
describe('the command LeetCode: Show Hints', () => {
  // Both matched as statements, so that a commented-out line cannot stand in for them. The command runs `showHintsCommand` with the
  // one crawler `activate` made: it is what remembers the problem fetched last, and a crawler of its own would remember none
  it('package.json contributes under the id src/showHints.ts registers, which the extension registers with its one crawler', () => {
    expect(manifest.contributes.commands.find(entry => `${entry.category}: ${entry.title}` === 'LeetCode: Show Hints')).toEqual({ command: 'leetcode.showHints', title: 'Show Hints', category: 'LeetCode' });
    expect(read('src/showHints.ts')).toMatch(/^ {2}return vscode\.commands\.registerCommand\('leetcode\.showHints', \(\) => showHintsCommand\(crawler\)\);$/m);
    expect(read('src/extension.ts')).toMatch(/^ {4}context\.subscriptions\.push\(registerShowHints\(crawler\)\);$/m);
  });

  // Its chord is P1-13a's, under the prefix every chord of the extension shares, whose first key VS Code binds to nothing (CLAUDE.md,
  // Gotchas); src/test/unit/keybindings.test.ts holds every chord to that prefix. The command needs no editor: its `when` only leaves
  // the first key to a focused terminal's shell
  it('contributes the chord P1-13a chose, and no other', () => {
    expect(manifest.contributes.keybindings?.filter(binding => binding.command === 'leetcode.showHints')).toEqual([
      { command: 'leetcode.showHints', key: 'ctrl+alt+j ctrl+i', mac: 'alt+cmd+j cmd+i', when: '!terminalFocus' },
    ]);
  });
});

// BACKLOG P1-11f. The command that runs a problem's examples on the active Python file. It runs inside VS Code
// (src/test/suite/runExamples.test.ts), as src/runExamples.ts imports `vscode`: a unit spec holds the contribution, the registration
// with the one crawler — the one that remembers the problem fetched last — and the chord.
describe('the command LeetCode: Run Examples', () => {
  it('package.json contributes under the id src/runExamples.ts registers, which the extension registers with its one crawler', () => {
    expect(manifest.contributes.commands.find(entry => `${entry.category}: ${entry.title}` === 'LeetCode: Run Examples')).toEqual({ command: 'leetcode.runExamples', title: 'Run Examples', category: 'LeetCode' });
    // Disposed with the extension, the Output channel too: the registration hands both to `Disposable.from`
    expect(read('src/runExamples.ts')).toMatch(/^ {2}return vscode\.Disposable\.from\(vscode\.commands\.registerCommand\('leetcode\.runExamples', \(\) => runExamplesCommand\(crawler\)\), channel\);$/m);
    expect(read('src/runExamples.ts')).toMatch(/^ {2}const channel = \{ dispose: \(\) => \{ outputOfVSCode\?\.dispose\(\); outputOfVSCode = undefined; \} \};$/m);
    expect(read('src/extension.ts')).toMatch(/^ {4}context\.subscriptions\.push\(registerRunExamples\(crawler\)\);$/m);
  });

  // E for Examples, under the prefix every chord shares. It runs the file of the focused editor, as the fetch inserts into it
  it('contributes the chord Option+Cmd+J Cmd+E / Ctrl+Alt+J Ctrl+E in a focused editor, and no other', () => {
    expect(manifest.contributes.keybindings?.filter(binding => binding.command === 'leetcode.runExamples')).toEqual([
      { command: 'leetcode.runExamples', key: 'ctrl+alt+j ctrl+e', mac: 'alt+cmd+j cmd+e', when: 'editorTextFocus' },
    ]);
  });
});

// BACKLOG P1-12b. The command that debugs a problem's examples on the active Python file. It runs inside VS Code
// (src/test/suite/debugExamples.test.ts), as src/debugExamples.ts imports `vscode`: a unit spec holds the contribution, the registration
// with the one crawler, its disposal of the last session's folder, and the chord.
describe('the command LeetCode: Debug Examples', () => {
  it('package.json contributes under the id src/debugExamples.ts registers, which the extension registers with its one crawler', () => {
    expect(manifest.contributes.commands.find(entry => `${entry.category}: ${entry.title}` === 'LeetCode: Debug Examples')).toEqual({ command: 'leetcode.debugExamples', title: 'Debug Examples', category: 'LeetCode' });
    // Disposed with the extension, the folder of the last session too: the registration hands both to `Disposable.from`
    expect(read('src/debugExamples.ts')).toMatch(/^ {2}return vscode\.Disposable\.from\(vscode\.commands\.registerCommand\('leetcode\.debugExamples', \(\) => debugExamplesCommand\(crawler\)\), folder\);$/m);
    expect(read('src/debugExamples.ts')).toMatch(/^ {2}const folder = \{ dispose: removeDebugFolderNow \};$/m);
    expect(read('src/extension.ts')).toMatch(/^ {4}context\.subscriptions\.push\(registerDebugExamples\(crawler\)\);$/m);
  });

  // G for debuG (D is the daily problem's), under the prefix every chord shares. It debugs the file of the focused editor, as Run Examples runs it
  it('contributes the chord Option+Cmd+J Cmd+G / Ctrl+Alt+J Ctrl+G in a focused editor, and no other', () => {
    expect(manifest.contributes.keybindings?.filter(binding => binding.command === 'leetcode.debugExamples')).toEqual([
      { command: 'leetcode.debugExamples', key: 'ctrl+alt+j ctrl+g', mac: 'alt+cmd+j cmd+g', when: 'editorTextFocus' },
    ]);
  });
});

// BACKLOG P1-8b. The status-bar item that runs LeetCode: Fetch Problem. Its text, tooltip and command are read from the item
// itself inside VS Code (src/test/suite/extension.test.ts), as src/statusBar.ts imports `vscode`. What a unit spec can hold is
// that `activate` makes it and hands it to the extension's subscriptions, so that it is disposed with the extension — a
// deactivation no suite spec can bring about. Matched as statements, so that a commented-out line cannot stand in for them
describe('the status-bar item', () => {
  it('is made in activate, kept for the suite and disposed with the extension', () => {
    const source = read('src/extension.ts');

    expect(source).toMatch(/^ {4}const fetchItem = createFetchStatusBarItem\(\);$/m);
    expect(source).toMatch(/^ {4}statusBarItemOf = fetchItem;$/m);
    expect(source).toMatch(/^ {4}context\.subscriptions\.push\(fetchItem\);$/m);
  });

  it('runs the command package.json contributes as LeetCode: Fetch Problem', () => {
    const command = manifest.contributes.commands.find(entry => `${entry.category}: ${entry.title}` === 'LeetCode: Fetch Problem')?.command;

    expect(command).toBe('leetcode.fetchProblem');
    expect(read('src/statusBar.ts')).toMatch(new RegExp(`^export const STATUS_BAR_COMMAND = '${command}';$`, 'm'));
    expect(read('src/statusBar.ts')).toMatch(/^ {2}item\.command = STATUS_BAR_COMMAND;$/m);
  });
});

/**
 * The `new` expressions of the crawler's class inside `within` (BACKLOG P2-330), whatever name the class goes by in `source`: its own, as
 * `import { LeetCodeCrawler } from './leetcodeCrawler'` binds it; an alias's, `LeetCodeCrawler as Crawler`; through a name bound to the
 * module, `crawlerModule.LeetCodeCrawler` (`import * as crawlerModule`, `import crawlerModule = require`); a name a declaration gives it,
 * `const Spare = LeetCodeCrawler`, and a name given to that. Up to P2-330 both specs of the literal read the text `LeetCodeCrawler` alone:
 * a crawler made under another name was counted by neither, and a second one, with a cache of its own, passed both. Not followed: a
 * subclass, the class under parentheses or a non-null assertion, `Reflect.construct`, a name bound to the module by a declaration, the module
 * reached by `import()` or `require()`, and a name bound to the class by anything but a declaration whose initializer is one of its names —
 * each writes the class's name somewhere else, which the first spec refuses (`classNamedElsewhereIn`) —; not closed at all: the class
 * reached without its name being written, and a crawler another module makes and `activate` is given. A name is read without its scope:
 * one shadowed in a function is taken for the class's.
 */
function crawlersMadeIn(source: ts.SourceFile, within: ts.Node): ts.NewExpression[] {
  /** Names the class is bound to. */
  const classes = new Set<string>();
  /** Names bound to the module the class is declared in. */
  const modules = new Set<string>();
  /** Of each declaration that gives one name another: the two, for the class may be reached through a chain of them. */
  const renamings: [name: string, from: string][] = [];
  const isCrawlerModule = (node: ts.Node | undefined): node is ts.StringLiteral =>
    node !== undefined && ts.isStringLiteral(node) && node.text === './leetcodeCrawler';
  const bind = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && isCrawlerModule(node.moduleSpecifier)) {
      const bindings = node.importClause?.namedBindings;
      if (bindings !== undefined && ts.isNamedImports(bindings)) {
        for (const specifier of bindings.elements) {
          if ((specifier.propertyName ?? specifier.name).text === 'LeetCodeCrawler') {
            classes.add(specifier.name.text);
          }
        }
      } else if (bindings !== undefined) {
        modules.add(bindings.name.text);
      }
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)
      && isCrawlerModule(node.moduleReference.expression)) {
      modules.add(node.name.text);
    } else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer !== undefined
      && ts.isIdentifier(node.initializer)) {
      renamings.push([node.name.text, node.initializer.text]);
    }
    ts.forEachChild(node, bind);
  };
  bind(source);
  // A renaming gives the class its name where the name it renames is the class's: as far as such a chain goes
  for (let renamed = true; renamed; ) {
    renamed = false;
    for (const [name, from] of renamings) {
      if (classes.has(from) && !classes.has(name)) {
        classes.add(name);
        renamed = true;
      }
    }
  }
  const made: ts.NewExpression[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isNewExpression(node)) {
      const name = node.expression;
      const isClass = ts.isIdentifier(name) && classes.has(name.text);
      const inModule = ts.isPropertyAccessExpression(name) && ts.isIdentifier(name.expression) && modules.has(name.expression.text)
        && name.name.text === 'LeetCodeCrawler';
      if (isClass || inModule) {
        made.push(node);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(within);
  return made;
}

/**
 * Where else `source` names the crawler's class (BACKLOG P2-330): every `LeetCodeCrawler` identifier outside the imports and outside the
 * `new` expressions `made`, by its parent and its line. A spelling `crawlersMadeIn` does not follow writes the name there — a subclass, `new
 * (LeetCodeCrawler)(…)`, `Reflect.construct(LeetCodeCrawler, …)`, a module name bound by a declaration —, and the file has need of the name
 * in the import and in the one `new` alone. A type annotation naming the class is refused too: the file has needed none.
 */
function classNamedElsewhereIn(source: ts.SourceFile, made: ts.NewExpression[]): string[] {
  const counted = new Set<ts.Node>(made.map((crawler) => crawler.expression));
  const elsewhere: string[] = [];
  const visit = (node: ts.Node): void => {
    if (counted.has(node)) {
      return;
    }
    if (ts.isIdentifier(node) && node.text === 'LeetCodeCrawler' && !ts.isImportSpecifier(node.parent)) {
      elsewhere.push(`${ts.SyntaxKind[node.parent.kind]} on line ${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return elsewhere;
}

/** The literal a crawler is made with, where the first argument of the `new` is one. */
function literalOf(made: ts.NewExpression): ts.ObjectLiteralExpression | undefined {
  const options = made.arguments?.[0];
  return options !== undefined && ts.isObjectLiteralExpression(options) ? options : undefined;
}

/** What the literal a crawler is made with gives — the name, for a shorthand property; the value, for a property assignment — and nothing where there is no literal. */
function givenIn(made: ts.NewExpression): string[] {
  const given: string[] = [];
  for (const property of literalOf(made)?.properties ?? []) {
    if (ts.isShorthandPropertyAssignment(property)) {
      given.push(property.name.text);
    } else if (ts.isPropertyAssignment(property)) {
      given.push(property.initializer.getText());
    }
  }
  return given;
}

// BACKLOG P2-50. The spec of `leetcode.keepExamples` pinned the crawler's literal whole (up to P2-276), so every new setting changed that line,
// two lanes conflicted on it, and a hand that resolves the conflict can drop a reader in the source and in the spec alike — green, and the setting
// then does nothing. This one is not written out: every reader of a setting that `src/extension.ts` exports — an exported function with no
// parameters whose written return type is a `boolean` or a `number`, a declaration or a `const` arrow, read from the source with the
// TypeScript compiler — must be what a property of the literal of a crawler `activate` makes is given, the crawler under whatever name
// its class goes by (`crawlersMadeIn`, BACKLOG P2-330). An exported function with no parameters and no written return type is refused: the
// spec could not tell whether it reads a setting.
describe("the readers of settings in the crawler's literal", () => {
  /**
   * The exported readers of settings of `text`; the exported functions with no parameters whose return type is not written; and what the
   * properties of the literals `activate` makes the crawler with are given (`crawlersMadeIn` finds them, `givenIn` reads them).
   */
  function readersAndLiteral(text: string): { readers: string[]; unwritten: string[]; given: string[] } {
    const source = ts.createSourceFile('extension.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const readers: string[] = [];
    const unwritten: string[] = [];
    const given: string[] = [];
    const exported = (node: ts.Node): boolean => (ts.getCombinedModifierFlags(node as ts.Declaration) & ts.ModifierFlags.Export) !== 0;
    /** A function exported under `name`: a reader, one whose type is not written, or neither. */
    const sort = (name: string, fn: ts.SignatureDeclaration): void => {
      if (fn.parameters.length !== 0 || name === 'activate' || name === 'deactivate') {
        return;
      }
      if (fn.type === undefined) {
        unwritten.push(name);
      } else if (/\b(boolean|number)\b/.test(fn.type.getText())) {
        readers.push(name);
      }
    };
    for (const statement of source.statements) {
      if (ts.isFunctionDeclaration(statement) && statement.name !== undefined && exported(statement)) {
        sort(statement.name.text, statement);
        if (statement.name.text === 'activate') {
          for (const made of crawlersMadeIn(source, statement)) {
            given.push(...givenIn(made));
          }
        }
      } else if (ts.isVariableStatement(statement) && exported(statement)) {
        for (const declaration of statement.declarationList.declarations) {
          const value = declaration.initializer;
          if (ts.isIdentifier(declaration.name) && value !== undefined && (ts.isArrowFunction(value) || ts.isFunctionExpression(value))) {
            sort(declaration.name.text, value);
          }
        }
      }
    }
    return { readers, unwritten, given };
  }

  // The spec's reader, on texts of its own: what it counts as a reader, and what as given to the crawler. A text that makes the
  // crawler imports the class as `src/extension.ts` does, for the crawler is found by the name the import binds (`crawlersMadeIn`):
  // without it the others would be red, and the row of a crawler made outside `activate` would pass for want of a crawler
  /** `text`, preceded by the import of the crawler's class as `src/extension.ts` has it. */
  const importing = (text: string): string => `import { LeetCodeCrawler } from './leetcodeCrawler';\n${text}`;
  it.each([
    ['a reader of a boolean, given', importing('export function a(): boolean { return true; }\nexport function activate() { new LeetCodeCrawler({ a }); }'), ['a'], [], ['a']],
    ['a reader of a number, given under another key', importing('export function n(): number { return 1; }\nexport function activate() { new LeetCodeCrawler({ ttl: n }); }'), ['n'], [], ['n']],
    [
      'a reader given under the key of another: the other is not given',
      importing('export function a(): boolean { return true; }\nexport function b(): boolean { return true; }\nexport function activate() { new LeetCodeCrawler({ a, b: a }); }'),
      ['a', 'b'],
      [],
      ['a', 'a'],
    ],
    ['a const arrow, and a union with undefined', 'export const a = (): boolean => true;\nexport function b(): number | undefined { return 1; }\nexport function activate() {}', ['a', 'b'], [], []],
    ['no written return type', 'export function a() { return true; }\nexport const b = () => 1;\nexport function activate() {}', [], ['a', 'b'], []],
    [
      'no reader: not exported, takes a parameter, returns another type',
      importing('function a(): boolean { return true; }\nexport function b(x: number): boolean { return x > 0; }\nexport function c(): string { return ""; }\nexport function activate() { new LeetCodeCrawler({}); }'),
      [],
      [],
      [],
    ],
    ['a crawler made outside activate gives nothing', importing('export function a(): boolean { return true; }\nconst c = new LeetCodeCrawler({ a });\nexport function activate() {}'), ['a'], [], []],
    [
      "the crawler under an aliased import, made under a name a declaration gives the class: its literal is read (BACKLOG P2-330)",
      "import { LeetCodeCrawler as Crawler } from './leetcodeCrawler';\nconst Spare = Crawler;\nexport function a(): boolean { return true; }\nexport function activate() { new Spare({ a }); }",
      ['a'],
      [],
      ['a'],
    ],
  ] as const)('%s', (_, text, readers, unwritten, given) => {
    expect(readersAndLiteral(text)).toEqual({ readers, unwritten, given });
  });

  it("every exported reader of a setting in src/extension.ts is given to activate's crawler", () => {
    const { readers, unwritten, given } = readersAndLiteral(read('src/extension.ts'));

    // The premise: the two readers P1-10b's review names are among them
    expect(readers).toEqual(expect.arrayContaining(['keepExamples', 'showHeader']));
    expect(unwritten).toEqual([]);
    expect(readers.filter((reader) => !given.includes(reader))).toEqual([]);
  });
});

// BACKLOG P2-330. The specs of the crawler's literal found it by the text `LeetCodeCrawler`, and a crawler made under another name — an
// aliased import's — was counted by neither: a second one, with a cache of its own, passed both. `crawlersMadeIn` follows the class's names,
// the Done when's second road, and both specs read the literal through it; `classNamedElsewhereIn` refuses the name wherever a spelling the
// reading does not follow would write it. These are the two readers on texts of their own; that `src/extension.ts` makes one crawler under
// whatever name and names the class nowhere else is the spec of `leetcode.keepExamples` above.
describe("the crawler's literal under whatever name its class goes by (BACKLOG P2-330)", () => {
  /** The `new` expressions of the crawler's class in `text`, as they are written. */
  const madeIn = (text: string): string[] => {
    const source = ts.createSourceFile('extension.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

    return crawlersMadeIn(source, source).map((made) => made.getText(source));
  };

  it.each([
    ['under its own name', "import { LeetCodeCrawler } from './leetcodeCrawler';\nnew LeetCodeCrawler({});", ['new LeetCodeCrawler({})']],
    ['under an aliased import', "import { LeetCodeCrawler as Crawler } from './leetcodeCrawler';\nnew Crawler({});", ['new Crawler({})']],
    [
      'through a namespace import, and through import … = require',
      "import * as crawlerModule from './leetcodeCrawler';\nimport required = require('./leetcodeCrawler');\nnew crawlerModule.LeetCodeCrawler({});\nnew required.LeetCodeCrawler({});",
      ['new crawlerModule.LeetCodeCrawler({})', 'new required.LeetCodeCrawler({})'],
    ],
    [
      'under a name a declaration gives the class',
      "import { LeetCodeCrawler } from './leetcodeCrawler';\nconst Spare = LeetCodeCrawler;\nnew Spare({});",
      ['new Spare({})'],
    ],
    [
      'under a name given to a name that is given the class later in the text: read at the second pass',
      "import { LeetCodeCrawler } from './leetcodeCrawler';\nexport function activate() { const Spare = First; return new Spare({}); }\nconst First = LeetCodeCrawler;",
      ['new Spare({})'],
    ],
    [
      'twice, under two names',
      "import { LeetCodeCrawler, LeetCodeCrawler as Crawler } from './leetcodeCrawler';\nnew LeetCodeCrawler({ a });\nnew Crawler({ b });",
      ['new LeetCodeCrawler({ a })', 'new Crawler({ b })'],
    ],
    [
      'nowhere: a class of that name from another module, a name a call gives and the module reached by require are not its',
      "import { LeetCodeCrawler } from './other';\nconst Spare = getClass();\nconst required = require('./leetcodeCrawler');\nnew LeetCodeCrawler({});\nnew Spare({});\nnew required.LeetCodeCrawler({});",
      [],
    ],
  ] as const)('the crawler is found %s', (_, text, made) => {
    expect(madeIn(text)).toEqual(made);
  });

  /** Where else `text` names the class: outside the imports and outside the crawlers found in it. */
  const namedElsewhereIn = (text: string): string[] => {
    const source = ts.createSourceFile('extension.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

    return classNamedElsewhereIn(source, crawlersMadeIn(source, source));
  };

  it.each([
    [
      'nowhere else by the import and the crawlers: an aliased import, a namespace import, a name a declaration gives the class',
      "import { LeetCodeCrawler as Crawler } from './leetcodeCrawler';\nimport * as crawlerModule from './leetcodeCrawler';\nconst Spare = Crawler;\nnew Spare({});\nnew crawlerModule.LeetCodeCrawler({});",
      [],
    ],
    [
      'by a subclass',
      "import { LeetCodeCrawler } from './leetcodeCrawler';\nclass Spare extends LeetCodeCrawler {}\nnew Spare({});",
      ['ExpressionWithTypeArguments on line 2'],
    ],
    [
      'by a new in parentheses, and by a new under a non-null assertion',
      "import { LeetCodeCrawler } from './leetcodeCrawler';\nnew (LeetCodeCrawler)({});\nnew LeetCodeCrawler!({});",
      ['ParenthesizedExpression on line 2', 'NonNullExpression on line 3'],
    ],
    [
      'by Reflect.construct',
      "import { LeetCodeCrawler } from './leetcodeCrawler';\nReflect.construct(LeetCodeCrawler, [{}]);",
      ['CallExpression on line 2'],
    ],
    [
      'through a module name a declaration gives, through a name taken from the module, and through the module reached by require',
      "import * as crawlerModule from './leetcodeCrawler';\nconst m = crawlerModule;\nnew m.LeetCodeCrawler({});\nconst C = crawlerModule.LeetCodeCrawler;\nnew C({});\nconst required = require('./leetcodeCrawler');\nnew required.LeetCodeCrawler({});",
      ['PropertyAccessExpression on line 3', 'PropertyAccessExpression on line 4', 'PropertyAccessExpression on line 7'],
    ],
    [
      'by a type annotation, which src/extension.ts has needed none of',
      "import { LeetCodeCrawler } from './leetcodeCrawler';\nlet crawler: LeetCodeCrawler;",
      ['TypeReference on line 2'],
    ],
  ] as const)('the class is named %s', (_, text, elsewhere) => {
    expect(namedElsewhereIn(text)).toEqual(elsewhere);
  });
});
