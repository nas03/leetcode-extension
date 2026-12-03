import { readdirSync, readFileSync } from 'fs';
import { join, resolve, sep } from 'path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { LeetCodeError } from '../../leetcodeApi';
import type { LeetCodeProblem } from '../../leetcodeCrawler';
import { createProblemFile, hasCode, ProblemFileDeps, solutionFileName, solutionFolder, solutionFolderOfSetting } from '../../problemFile';
import { fileEnding, LANGUAGES, languageBySlug } from '../../text/languages';

// BACKLOG P1-9, "LeetCode: New Problem File". P1-9a: how such a file is named and where it goes (`solutionFileName`,
// `solutionFolder`); P1-9d: the value VS Code holds for the setting, turned into that folder
// (`solutionFolderOfSetting`). P1-9b: the seam that puts a picked problem into the file, `createProblemFile`, on fakes that record
// every call — nothing here touches a disk or reaches LeetCode. The command's function (P1-9d) binds the folder, the file
// system (`src/problemFileDisk.ts`, P1-9c), the editor and the messages to it.
// BACKLOG P1-1f: the file is named by the extension of the language the problem is written in too, and the seam is told it.
// BACKLOG P2-80: a language that shares its extension with another says LeetCode's slug of itself before it in the name (`fileEnding`,
// src/text/languages.ts), so that no two languages name one file; the seam is told what ends the name, no more.

describe('solutionFileName', () => {
  it("names a file after LeetCode's number of the problem and its own slug", () => {
    // LeetCode's slug of "Pascal's Triangle" is `pascals-triangle`, not the "pascal-s-triangle" its title would give
    // (CLAUDE.md, Gotchas). The slug is taken as given: that the pick's own slug reaches the name is `createProblemFile`'s
    // to prove
    expect(solutionFileName(1, 'two-sum', 'py')).toBe('1-two-sum.py');
    expect(solutionFileName(118, 'pascals-triangle', 'py')).toBe('118-pascals-triangle.py');
  });

  // BACKLOG P1-1f. [the language, the file it names for Two Sum], one row per language of the table (src/text/languages.ts), the
  // names written out. Since BACKLOG P2-80 a language that shares its extension with another and is not the first of them — Pandas,
  // MS SQL Server, PostgreSQL, Oracle — says LeetCode's slug of itself before the extension (`fileEnding`), so that no two languages
  // name one file: what the command does with a file of the same problem in another language is the suite's
  // (src/test/suite/newFile.test.ts)
  const ofLanguages: [string, string][] = [
    ['python3', '1-two-sum.py'],
    ['pythondata', '1-two-sum.pythondata.py'],
    ['java', '1-two-sum.java'],
    ['cpp', '1-two-sum.cpp'],
    ['c', '1-two-sum.c'],
    ['csharp', '1-two-sum.cs'],
    ['javascript', '1-two-sum.js'],
    ['typescript', '1-two-sum.ts'],
    ['golang', '1-two-sum.go'],
    ['kotlin', '1-two-sum.kt'],
    ['swift', '1-two-sum.swift'],
    ['rust', '1-two-sum.rs'],
    ['dart', '1-two-sum.dart'],
    ['ruby', '1-two-sum.rb'],
    ['bash', '1-two-sum.sh'],
    ['mysql', '1-two-sum.sql'],
    ['mssql', '1-two-sum.mssql.sql'],
    ['postgresql', '1-two-sum.postgresql.sql'],
    ['oraclesql', '1-two-sum.oraclesql.sql'],
  ];

  it.each(ofLanguages)('names the file of a problem written in %s as the file of that language alone', (slug, file) => {
    const language = languageBySlug(slug);
    expect(language, `the row of ${slug}`).toBeDefined();
    expect(solutionFileName(1, 'two-sum', language ? fileEnding(language) : '')).toBe(file);
  });

  it('ends the name with what it is given, as it is: a language told apart before the extension included', () => {
    // Not checked, by the decision of BACKLOG P2-80: the ending comes from the table through `fileEnding`, whose every value the
    // table above names
    expect(solutionFileName(175, 'combine-two-tables', 'postgresql.sql')).toBe('175-combine-two-tables.postgresql.sql');
  });

  it('names the file of every language of the table: one added there without a row above has none here', () => {
    expect(ofLanguages.map(([slug]) => slug)).toEqual(LANGUAGES.map(language => language.slug));
  });

  it('refuses a slug that is blank or not a string: `1-.py` would be the file of every such problem', () => {
    const message = 'This problem has no slug, so there is no name for its file.';
    expect(() => solutionFileName(1, '', 'py')).toThrow(message);
    expect(() => solutionFileName(1, '  ', 'py')).toThrow(message);
    // The type says string; what a pick carries at run time is not checked by it
    expect(() => solutionFileName(1, undefined as unknown as string, 'py')).toThrow(message);
  });

  it('writes a hyphen for whatever is not a letter, a digit or a hyphen, so that the slug cannot name a path outside the folder', () => {
    expect(solutionFileName(1, '../../two/sum', 'py')).toBe('1-------two-sum.py');
    expect(solutionFileName(1, 'a b:c?', 'py')).toBe('1-a-b-c-.py');
  });

  // `parseInt` gives NaN for an id that does not begin with a number
  it('names a problem whose number is not a whole number by its slug alone', () => {
    expect(solutionFileName(NaN, 'two-sum', 'py')).toBe('two-sum.py');
  });
});

/**
 * A path the specs write with `/`, as the platform writes it: itself on macOS and Linux, with `\` on Windows, where the code's
 * `join` writes that (INFRA-185, CI run 47090259084: `expected '\ws\leetcode' to be '/ws/leetcode'`). Only a path the code joins
 * is so written; one it hands back as given (an absolute setting) is compared as given.
 */
const native = (path: string): string => path.split('/').join(sep);

describe('solutionFolder', () => {
  // [the folder it gives, the setting, its value, the workspace folders]. POSIX paths, a joined one as the platform writes it (`native`)
  const cases: [string | undefined, string, string, string[]][] = [
    [native('/ws/leetcode'), 'unset', '', ['/ws', '/other']],
    [native('/ws/leetcode'), 'blank', '  ', ['/ws']],
    [undefined, 'unset, and no folder is open', '', []],
    ['/elsewhere/solutions', 'an absolute path', '/elsewhere/solutions', ['/ws']],
    ['/elsewhere/solutions', 'an absolute path, and no folder is open', '/elsewhere/solutions', []],
    ['/elsewhere/solutions', 'an absolute path with blanks around it', '  /elsewhere/solutions  ', ['/ws']],
    [native('/ws/solutions'), 'a relative path', 'solutions', ['/ws', '/other']],
    // What the README says the setting accepts (P1-9f): `~` is a folder name like any other, and `..` leaves the first folder
    [native('/ws/~/leetcode'), "a relative path that starts with `~`, which is not expanded", '~/leetcode', ['/ws']],
    [native('/x'), 'a relative path with `..`, which leaves the first workspace folder', '../x', ['/ws', '/other']],
    [undefined, 'a relative path, and no folder is open', 'solutions', []],
  ];

  it.each(cases)('is %j when the setting is %s', (expected, _, setting, workspaceFolders) => {
    expect(solutionFolder(setting, workspaceFolders)).toBe(expected);
  });
});

// BACKLOG P1-9d. A settings.json can hold any JSON: what VS Code hands over for the setting is checked before it
// reaches `solutionFolder`, which takes a string.
describe('solutionFolderOfSetting', () => {
  // [the folder it gives, the setting's value, the workspace folders]. POSIX paths, as above
  const notStrings: [string | undefined, unknown, string[]][] = [
    [native('/ws/leetcode'), undefined, ['/ws', '/other']],
    [native('/ws/leetcode'), 7, ['/ws']],
    [native('/ws/leetcode'), true, ['/ws']],
    [native('/ws/leetcode'), null, ['/ws']],
    [native('/ws/leetcode'), { folder: '/elsewhere/solutions' }, ['/ws']],
    // A value whose text would be an absolute path: a command that turned the value into a string would put the files
    // there, and no other row of this table would notice
    [native('/ws/leetcode'), ['/elsewhere/solutions'], ['/ws']],
    [undefined, ['/elsewhere/solutions'], []],
  ];

  it.each(notStrings)('is %j when the setting holds %j', (expected, setting, workspaceFolders) => {
    expect(solutionFolderOfSetting(setting, workspaceFolders)).toBe(expected);
  });

  it('gives the folder of a string as `solutionFolder` does', () => {
    expect(solutionFolderOfSetting('/elsewhere/solutions', [])).toBe('/elsewhere/solutions');
    expect(solutionFolderOfSetting('solutions', ['/ws', '/other'])).toBe(native('/ws/solutions'));
    expect(solutionFolderOfSetting('  ', ['/ws'])).toBe(native('/ws/leetcode'));
  });
});

/**
 * The problem the QuickPick hands over: LeetCode's number, the title and LeetCode's own slug — which is not the one
 * its title would give (`nameToSlug` makes "pascal-s-triangle" of it: CLAUDE.md, Gotchas).
 */
const pick = { problemNumber: 118, problemName: "Pascal's Triangle", titleSlug: 'pascals-triangle' };

/** The file the pick names (P1-9a), written out: the specs below do not take the seam's word for it. */
const name = '118-pascals-triangle.py';

/** A small problem, as the crawler resolves with it. */
const problem: LeetCodeProblem = {
  title: "Pascal's Triangle",
  description: "Given an integer numRows, return the first numRows of Pascal's triangle.",
  difficulty: 'Easy',
  codeSnippet: 'class Solution:\n    def generate(self, numRows: int) -> List[List[int]]:\n        ',
  problemNumber: 118,
  // Both in the header of the docstring, as the setting `leetcode.showHeader` has it by default (BACKLOG P1-10b)
  topics: ['Array', 'Dynamic Programming'],
  url: 'https://leetcode.com/problems/pascals-triangle/',
  showHeader: true,
  // Python3: the language a fetch is asked for when none is given (BACKLOG P1-1c), and the one `New Problem File` asks for at `auto`
  // (BACKLOG P1-1f: what a command asks for is its suite's). The fake fetch below answers it whatever extension the deps name
  language: 'python3',
};

/** POSIX paths; the file's, which the seam joins, as the platform writes it (`native`). */
const folder = '/ws/leetcode';
const file = native(`${folder}/${name}`);

/** What a new file holds: the problem as `formatProblemContent` writes it (src/test/unit/text/python.test.ts). */
const content = [
  'r"""',
  "Pascal's Triangle",
  'LeetCode 118 - Difficulty: Easy',
  'Topics: Array, Dynamic Programming',
  'URL: https://leetcode.com/problems/pascals-triangle/',
  '',
  "Given an integer numRows, return the first numRows of Pascal's triangle.",
  '"""',
  '',
  'class Solution:',
  '    def generate(self, numRows: int) -> List[List[int]]:',
  '        ',
  '',
].join('\n');

/** What the user may have written into the file by the time the command finds it again. */
const solution = 'class Solution:\n    def generate(self, numRows: int) -> List[List[int]]:\n        return []\n';

/** What the seam says of a file it found, or did not write because it found it. */
const alreadyExists = `${name} already exists: it was opened, not changed.`;

/** One thing the seam asked of its `deps`, in order. */
type Call = `exists ${string}` | 'fetch' | `write ${string}` | `fill ${string}` | `open ${string}`;

/** What the seam asked to be shown. */
interface Shown {
  /** The problems the fetch was asked for. */
  fetched: unknown[];
  progress: { increment?: number; message?: string }[];
  information: string[];
  errors: string[];
}

function nothingShown(): Shown {
  return { fetched: [], progress: [], information: [], errors: [] };
}

/** What the fake `deps` does out of the ordinary. */
interface Fake {
  /** `folder()` answers that there is none. */
  noFolder?: boolean;
  /** Files that exist already: absolute path → content. */
  files?: Map<string, string>;
  /** Folders at a path (BACKLOG P2-33). */
  folders?: string[];
  /** What the call rejects with. */
  fetch?: unknown;
  exists?: unknown;
  write?: unknown;
  fill?: unknown;
  open?: unknown;
  /** A file that shows up at the path after the seam tested for it. */
  appeared?: string;
}

/** What Node reports when an exclusive create finds a file: the one failed write the seam does not report. */
function eexist(): Error {
  return Object.assign(new Error('EEXIST: file already exists'), { code: 'EEXIST' });
}

/**
 * `deps` over a fake disk (`files`) and the folder above. Every call goes into `calls` and everything shown into
 * `shown`. Like the real one, the write makes a file only: something at the path makes it reject.
 */
function fakeDeps(calls: Call[], shown: Shown, fake: Fake = {}): { deps: ProblemFileDeps<typeof pick>; files: Map<string, string> } {
  const files = fake.files ?? new Map<string, string>();
  return {
    files,
    deps: {
      folder: () => fake.noFolder ? undefined : folder,
      // Python's (`name` above): the specs of another ending say so
      fileEnding: 'py',
      whatIsAt: async (path) => {
        calls.push(`exists ${path}`);
        if (fake.exists !== undefined) {
          throw fake.exists;
        }
        if (fake.folders?.includes(path)) {
          return 'folder';
        }
        const text = files.get(path);
        return text === undefined ? 'nothing' : text === '' ? 'empty' : 'file';
      },
      fetchProblem: async (picked) => {
        calls.push('fetch');
        shown.fetched.push(picked);
        if (fake.fetch !== undefined) {
          throw fake.fetch;
        }
        return problem;
      },
      writeFile: async (path, text) => {
        calls.push(`write ${path}`);
        if (fake.appeared !== undefined) {
          files.set(path, fake.appeared);
        }
        if (files.has(path)) {
          throw eexist();
        }
        if (fake.write !== undefined) {
          throw fake.write;
        }
        files.set(path, text);
      },
      // Into a file that holds nothing, else it rejects with EEXIST — the real one rejects with ENOENT for a file that is gone, which
      // `fill` stands for here
      fillEmptyFile: async (path, text) => {
        calls.push(`fill ${path}`);
        if (fake.appeared !== undefined) {
          files.set(path, fake.appeared);
        }
        if (fake.fill !== undefined) {
          throw fake.fill;
        }
        if (files.get(path) !== '') {
          throw eexist();
        }
        files.set(path, text);
      },
      openFile: async (path) => {
        calls.push(`open ${path}`);
        if (fake.open !== undefined) {
          throw fake.open;
        }
      },
      withProgress: (task) => task({ report: (value) => { shown.progress.push(value); } }),
      showErrorMessage: (message) => { shown.errors.push(message); },
      showInformationMessage: (message) => { shown.information.push(message); },
    },
  };
}

describe('createProblemFile', () => {
  it("puts the problem into the pick's file, as a picked one is inserted, and opens the file", async () => {
    const calls: Call[] = [];
    const shown = nothingShown();
    const { deps, files } = fakeDeps(calls, shown);

    await createProblemFile(pick, deps);

    // The file is named after LeetCode's own slug, not after the title (that would give "118-pascal-s-triangle.py"),
    // and the pick reaches the fetch whole
    expect(calls).toEqual([`exists ${file}`, 'fetch', `write ${file}`, `open ${file}`]);
    expect(shown.fetched).toEqual([pick]);
    expect(files.get(file)).toBe(content);
    expect(shown.progress).toEqual([
      { increment: 0, message: 'Connecting to LeetCode...' },
      { increment: 50, message: 'Problem fetched, creating the file...' },
      { increment: 100, message: 'Done!' },
    ]);
    expect(shown.information).toEqual([`Created ${name} with Pascal's Triangle (Easy).`]);
    expect(shown.errors).toEqual([]);
  });

  // BACKLOG P1-1f. What ends the file's name is `deps.fileEnding`: that of the language the command chose, which the seam does not
  // know. So a problem made in another language gets a file of its own beside the Python one, and that one is left as it is. The
  // answer is the fake's — a Python problem whatever ending the deps name —: what a file looks like in another language is the
  // suite's (src/test/suite/newFile.test.ts)
  it('names the file by the ending the deps give, and leaves a file of the same problem in another language as it is', async () => {
    const calls: Call[] = [];
    const shown = nothingShown();
    const javaFile = native(`${folder}/118-pascals-triangle.java`);
    const { deps, files } = fakeDeps(calls, shown, { files: new Map([[file, solution]]) });

    await createProblemFile(pick, { ...deps, fileEnding: 'java' });

    expect(calls).toEqual([`exists ${javaFile}`, 'fetch', `write ${javaFile}`, `open ${javaFile}`]);
    expect(files.get(javaFile)).toBe(content);
    expect(files.get(file)).toBe(solution);
    expect(shown.information).toEqual(["Created 118-pascals-triangle.java with Pascal's Triangle (Easy)."]);
    expect(shown.errors).toEqual([]);
  });

  // BACKLOG P2-80. A language told apart in the name (`fileEnding`, src/text/languages.ts). Up to P2-80 the languages that share an
  // extension shared one name, so the Python file here was looked for for Pandas too, and opened for it. Since it each is looked for
  // by its own name alone: neither is the other's file
  it('names the file of a language told apart by what the deps give, and does not look for the file of the language that keeps the extension', async () => {
    const calls: Call[] = [];
    const shown = nothingShown();
    const pandasFile = native(`${folder}/118-pascals-triangle.pythondata.py`);
    const { deps, files } = fakeDeps(calls, shown, { files: new Map([[file, solution]]) });

    await createProblemFile(pick, { ...deps, fileEnding: 'pythondata.py' });

    expect(calls).toEqual([`exists ${pandasFile}`, 'fetch', `write ${pandasFile}`, `open ${pandasFile}`]);
    expect(files.get(pandasFile)).toBe(content);
    expect(files.get(file)).toBe(solution);
    expect(shown.information).toEqual(["Created 118-pascals-triangle.pythondata.py with Pascal's Triangle (Easy)."]);
    expect(shown.errors).toEqual([]);
  });

  it('names the file of the language that keeps the extension by it alone, and does not look for a file of a language told apart', async () => {
    const calls: Call[] = [];
    const shown = nothingShown();
    // MySQL keeps `sql`: its file is the one named by the extension alone, whatever file of another dialect is there
    const mysqlFile = native(`${folder}/118-pascals-triangle.sql`);
    const postgresqlFile = native(`${folder}/118-pascals-triangle.postgresql.sql`);
    const { deps, files } = fakeDeps(calls, shown, { files: new Map([[postgresqlFile, solution]]) });

    await createProblemFile(pick, { ...deps, fileEnding: 'sql' });

    expect(calls).toEqual([`exists ${mysqlFile}`, 'fetch', `write ${mysqlFile}`, `open ${mysqlFile}`]);
    expect(files.get(mysqlFile)).toBe(content);
    expect(files.get(postgresqlFile)).toBe(solution);
    expect(shown.information).toEqual(["Created 118-pascals-triangle.sql with Pascal's Triangle (Easy)."]);
    expect(shown.errors).toEqual([]);
  });

  // BACKLOG P2-301. A problem that came in another language than the one asked for — as the crawler resolves with one LeetCode offers in
  // Pandas alone, asked for in Python3 (BACKLOG P2-60) —: the message says so, of a file made and of an empty one filled alike. What a file
  // looks like in Pandas is the suite's (src/test/suite/newFile.test.ts)
  it.each([['nothing', `Created ${name}`], ['empty', `Filled the empty ${name}`]])(
    'says when the problem came in another language than the one asked for, with %s at the path',
    async (found, said) => {
      const calls: Call[] = [];
      const shown = nothingShown();
      const { deps, files } = fakeDeps(calls, shown, { files: new Map<string, string>(found === 'empty' ? [[file, '']] : []) });
      const starter = 'import pandas as pd\n\ndef generate(numRows: int) -> pd.DataFrame:\n    ';
      const fetched: LeetCodeProblem = { ...problem, language: 'pythondata', askedLanguage: 'python3', codeSnippet: starter };

      await createProblemFile(pick, { ...deps, fetchProblem: async (picked) => { shown.fetched.push(picked); return fetched; } });

      expect(calls).toEqual([`exists ${file}`, `${found === 'empty' ? 'fill' : 'write'} ${file}`, `open ${file}`]);
      expect(shown.fetched).toEqual([pick]);
      // The description as Python3's, for Pandas' is a docstring too, above Pandas' starter
      expect(files.get(file)).toBe(`${content.slice(0, content.indexOf('class Solution:'))}${starter}\n`);
      expect(shown.information).toEqual([`${said} with Pascal's Triangle (Easy). LeetCode has no Python3 starter for it, so it came in Pandas.`]);
      expect(shown.errors).toEqual([]);
    },
  );

  it('opens a file that exists already, leaves it as it is and does not ask LeetCode', async () => {
    const calls: Call[] = [];
    const shown = nothingShown();
    const { deps, files } = fakeDeps(calls, shown, { files: new Map([[file, solution]]) });

    await createProblemFile(pick, deps);

    expect(calls).toEqual([`exists ${file}`, `open ${file}`]);
    expect(shown.fetched).toEqual([]);
    expect(files.get(file)).toBe(solution);
    expect(shown.progress).toEqual([]);
    expect(shown.information).toEqual([alreadyExists]);
    expect(shown.errors).toEqual([]);
  });

  it('opens the file, and does not write over it, when something appears at its path after the test', async () => {
    // A request to LeetCode lies between the test and the write: a second run of the command can create the file there
    const calls: Call[] = [];
    const shown = nothingShown();
    const appeared = 'what the user typed into the file in the meantime';
    const { deps, files } = fakeDeps(calls, shown, { appeared });

    await createProblemFile(pick, deps);

    expect(calls).toEqual([`exists ${file}`, 'fetch', `write ${file}`, `open ${file}`]);
    expect(files.get(file)).toBe(appeared);
    expect(shown.information).toEqual([alreadyExists]);
    expect(shown.errors).toEqual([]);
  });

  // BACKLOG P2-33, a human's decision: an empty file (zero bytes) is filled as a new one, never overwriting a byte; a file with any
  // content is opened as it is (the spec above); a folder at the path is not opened, and is reported by a message that names the path
  it('fills an empty file at the path as a new one: the problem is fetched and written into it, and the file opened', async () => {
    const calls: Call[] = [];
    const shown = nothingShown();
    const { deps, files } = fakeDeps(calls, shown, { files: new Map([[file, '']]) });

    await createProblemFile(pick, deps);

    expect(calls).toEqual([`exists ${file}`, 'fetch', `fill ${file}`, `open ${file}`]);
    expect(shown.fetched).toEqual([pick]);
    expect(files.get(file)).toBe(content);
    expect(shown.progress).toEqual([
      { increment: 0, message: 'Connecting to LeetCode...' },
      { increment: 50, message: 'Problem fetched, creating the file...' },
      { increment: 100, message: 'Done!' },
    ]);
    expect(shown.information).toEqual([`Filled the empty ${name} with Pascal's Triangle (Easy).`]);
    expect(shown.errors).toEqual([]);
  });

  it('opens an empty file that is no longer empty when the problem arrives, and does not write over what came into it', async () => {
    const calls: Call[] = [];
    const shown = nothingShown();
    const appeared = 'what the user typed into the empty file in the meantime';
    const { deps, files } = fakeDeps(calls, shown, { files: new Map([[file, '']]), appeared });

    await createProblemFile(pick, deps);

    expect(calls).toEqual([`exists ${file}`, 'fetch', `fill ${file}`, `open ${file}`]);
    expect(files.get(file)).toBe(appeared);
    expect(shown.information).toEqual([alreadyExists]);
    expect(shown.errors).toEqual([]);
  });

  it('a file of a single character is no empty file: it is opened as it is, and LeetCode is not asked', async () => {
    const calls: Call[] = [];
    const shown = nothingShown();
    const { deps, files } = fakeDeps(calls, shown, { files: new Map([[file, '\n']]) });

    await createProblemFile(pick, deps);

    expect(calls).toEqual([`exists ${file}`, `open ${file}`]);
    expect(files.get(file)).toBe('\n');
    expect(shown.information).toEqual([alreadyExists]);
  });

  it('reports a folder at the path by a message that names it: nothing is opened, fetched or written', async () => {
    const calls: Call[] = [];
    const shown = nothingShown();
    const { deps, files } = fakeDeps(calls, shown, { folders: [file] });

    await createProblemFile(pick, deps);

    expect(calls).toEqual([`exists ${file}`]);
    expect([...files]).toEqual([]);
    expect(shown.progress).toEqual([]);
    expect(shown.errors).toEqual([
      `A folder is where the problem's file should go: ${file}. Rename or move the folder, then run the command again.`,
    ]);
    expect(shown.information).toEqual([]);
  });

  it('with no folder to put the file in, reports that and asks for nothing', async () => {
    const calls: Call[] = [];
    const shown = nothingShown();
    const { deps, files } = fakeDeps(calls, shown, { noFolder: true });

    await createProblemFile(pick, deps);

    expect(calls).toEqual([]);
    expect([...files]).toEqual([]);
    expect(shown.progress).toEqual([]);
    expect(shown.errors).toEqual([
      'No folder to put the problem file in. Open a folder in VS Code, or set "leetcode.workspaceFolder" to an absolute path.',
    ]);
    expect(shown.information).toEqual([]);
  });

  // The search lets an empty slug through (it checks only that `titleSlug` is a string); the name refuses one
  it('reports a pick whose slug is empty, and asks for nothing', async () => {
    const calls: Call[] = [];
    const shown = nothingShown();
    const { deps, files } = fakeDeps(calls, shown);

    await createProblemFile({ ...pick, titleSlug: '' }, deps);

    expect(calls).toEqual([]);
    expect([...files]).toEqual([]);
    expect(shown.errors).toEqual(['Error: This problem has no slug, so there is no name for its file.']);
    expect(shown.information).toEqual([]);
  });

  // [what fails, the fake's instruction, the calls made up to it, what is shown, what is on disk afterwards]
  const refused = Object.assign(new Error("EACCES: permission denied, open '/ws/leetcode/118-pascals-triangle.py'"), { code: 'EACCES' });
  const unshown = new Error('the document cannot be shown');
  const failures: [string, Fake, Call[], string, string | undefined][] = [
    ['the fetch is rejected', { fetch: new LeetCodeError('network', 'Could not reach LeetCode (Network Error).') }, [`exists ${file}`, 'fetch'], 'Error: Could not reach LeetCode (Network Error).', undefined],
    ['the fetch rejects with what is not an Error', { fetch: 'LeetCode is down' }, [`exists ${file}`, 'fetch'], 'Error: LeetCode is down', undefined],
    ['the file cannot be written', { write: refused }, [`exists ${file}`, 'fetch', `write ${file}`], `Error: ${refused.message}`, undefined],
    ['the new file cannot be opened', { open: unshown }, [`exists ${file}`, 'fetch', `write ${file}`, `open ${file}`], 'Error: the document cannot be shown', content],
    ['the file cannot be looked for', { exists: new Error('stat failed') }, [`exists ${file}`], 'Error: stat failed', undefined],
    ['the existing file cannot be opened', { files: new Map([[file, solution]]), open: unshown }, [`exists ${file}`, `open ${file}`], 'Error: the document cannot be shown', solution],
    ['the file that appeared cannot be opened', { appeared: solution, open: unshown }, [`exists ${file}`, 'fetch', `write ${file}`, `open ${file}`], 'Error: the document cannot be shown', solution],
    // BACKLOG P2-33: the empty file cannot be written into (gone meanwhile, no permission); it stays as it was
    ['the empty file cannot be filled', { files: new Map([[file, '']]), fill: refused }, [`exists ${file}`, 'fetch', `fill ${file}`], `Error: ${refused.message}`, ''],
  ];

  it.each(failures)('reports it as "Error: <message>" and shows no success message when %s', async (_, fake, calls, message, onDisk) => {
    const actual: Call[] = [];
    const shown = nothingShown();
    const { deps, files } = fakeDeps(actual, shown, fake);

    await createProblemFile(pick, deps);

    expect(actual).toEqual(calls);
    expect(files.get(file)).toBe(onDisk);
    expect(shown.errors).toEqual([message]);
    expect(shown.information).toEqual([]);
  });

  it('reports a dependency that throws, instead of rejecting', async () => {
    const calls: Call[] = [];
    const shown = nothingShown();
    const { deps } = fakeDeps(calls, shown);
    // For example a setting that is not a string, read where the folder is computed
    const broken: ProblemFileDeps<typeof pick> = {
      ...deps,
      folder: () => { throw new TypeError('setting.trim is not a function'); },
    };

    await expect(createProblemFile(pick, broken)).resolves.toBeUndefined();

    expect(calls).toEqual([]);
    expect(shown.errors).toEqual(['Error: setting.trim is not a function']);
  });
});

describe('hasCode', () => {
  // Exported for the disk too (src/problemFileDisk.ts, BACKLOG P2-34), so its answer is pinned on its own.
  // [the error, the code asked for, the answer]
  const eexist = Object.assign(new Error('EEXIST: file already exists'), { code: 'EEXIST' });
  it.each([
    ['an error that carries the code asked for', eexist, 'EEXIST', true],
    ['the same error, asked for another code', eexist, 'ENOENT', false],
    ['an error without a code', new Error('no code of its own'), 'EEXIST', false],
    ['a code that is not a string', Object.assign(new Error('not one of Node'), { code: 42 }), '42', false],
    ['null', null, 'EEXIST', false],
    ['undefined', undefined, 'undefined', false],
    ['a string', 'EEXIST', 'EEXIST', false],
    ['a number', 42, '42', false],
    ['an object without the property, asked for "undefined"', {}, 'undefined', false],
  ] as const)('%s', (_, error, code, expected) => {
    expect(hasCode(error, code)).toBe(expected);
  });
});

/**
 * BACKLOG P2-34. The seam reads the `code` of an error a dep rejects with — `EEXIST` is "something is at the path now", and no
 * failure —, and the disk behind three of those deps reads the `code` of Node's own errors — `ENOENT` and `ENOTDIR` are "nothing is
 * there" (src/problemFileDisk.ts). One helper serves both: `hasCode`, exported by this module and taken by the disk from it; P1-9c
 * left a private copy of it in the disk's module. The sources are read as TypeScript, so that a second reader of an error's code —
 * under whatever name, for a code of its own or for one code written out — is red.
 */

// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const root = resolve(__dirname, '..', '..', '..');

/** `node` with the parentheses around it skipped, upwards. */
function withoutParentheses(node: ts.Node): ts.Node {
  let current = node;
  while (ts.isParenthesizedExpression(current)) {
    current = current.expression;
  }
  return current;
}

/** True when `node` is `<something>.code`, parentheses and an optional chain apart. */
function readsCode(node: ts.Node): boolean {
  const read = withoutParentheses(node);
  return ts.isPropertyAccessExpression(read) && ts.isIdentifier(read.name) && read.name.text === 'code';
}

/** True when `node` declares a function — a function, a method, an accessor, a constructor, an arrow —; a function type is none. */
function declaresFunction(node: ts.Node): node is ts.FunctionLikeDeclaration {
  return ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node) || ts.isArrowFunction(node) || ts.isFunctionExpression(node)
    || ts.isGetAccessor(node) || ts.isSetAccessor(node) || ts.isConstructorDeclaration(node);
}

/**
 * The functions of `text` whose own body compares a `.code`, by `===` or by `!==`, with one of their own parameters or with a
 * string written out — "does this error carry this code", for any code or for one —, each as its name (`?` for a function that has
 * none), in the order of the source. A function declared inside a function is a reader of its own: the one around it is not named
 * for it. Not read: a loose `==`; an element access, `error['code']`; a code destructured into a local first, or reached through a
 * name of the module's; a number written out — an exit status compared with `0` is no code of Node's.
 */
function codeReaders(fileName: string, text: string): string[] {
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const found: string[] = [];
  const isReader = (fn: ts.FunctionLikeDeclaration): boolean => {
    if (fn.body === undefined) {
      return false;
    }
    const parameters = new Set(fn.parameters.flatMap((parameter) => (ts.isIdentifier(parameter.name) ? [parameter.name.text] : [])));
    // The code asked for: a parameter of the function's own, or one written out
    const askedFor = (node: ts.Node): boolean => {
      const asked = withoutParentheses(node);
      return ts.isStringLiteral(asked) || (ts.isIdentifier(asked) && parameters.has(asked.text));
    };
    const compares = (left: ts.Node, right: ts.Node): boolean => (readsCode(left) && askedFor(right)) || (readsCode(right) && askedFor(left));
    const visit = (node: ts.Node): boolean => {
      // A function declared inside is read on its own
      if (ts.isFunctionLike(node)) {
        return false;
      }
      if (
        ts.isBinaryExpression(node)
        && (node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken || node.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken)
        && compares(node.left, node.right)
      ) {
        return true;
      }
      return ts.forEachChild(node, visit) ?? false;
    };
    return visit(fn.body);
  };
  const visit = (node: ts.Node): void => {
    if (declaresFunction(node) && isReader(node)) {
      const declared = ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node) ? node.name : ts.isVariableDeclaration(node.parent) ? node.parent.name : undefined;
      found.push(declared !== undefined && ts.isIdentifier(declared) ? declared.text : '?');
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** The modules `text` imports `name` from by that name, and how many times it calls `name`: through that name alone. */
function importedAndCalled(fileName: string, text: string, name: string): { from: string[]; calls: number } {
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const from: string[] = [];
  let calls = 0;
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const bindings = node.importClause?.namedBindings;
      if (bindings !== undefined && ts.isNamedImports(bindings) && bindings.elements.some((element) => element.name.text === name)) {
        from.push(node.moduleSpecifier.text);
      }
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === name) {
      calls += 1;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { from, calls };
}

describe('codeReaders', () => {
  // Each form a copy could take, and each a reader that looked at less would let through. [the source, what it reads]
  it.each([
    ['the helper', "export function hasCode(error: unknown, code: string): boolean {\n  return typeof error === 'object' && (error as { code?: unknown }).code === code;\n}", ['hasCode']],
    ['the operands swapped', 'function carries(code: string, error: unknown) {\n  return code === error.code;\n}', ['carries']],
    ['an optional chain', 'const has = (error: unknown, code: string) => error?.code === code;', ['has']],
    ['parentheses around either side', 'function has(error: unknown, code: string) {\n  return (error.code) === (code);\n}', ['has']],
    ['the negated compare', 'function lacks(error: unknown, code: string) {\n  return error.code !== code;\n}', ['lacks']],
    ['a copy for one code alone: the code written out', "function isEexist(error: unknown) {\n  return (error as { code?: unknown }).code === 'EEXIST';\n}", ['isEexist']],
    ['the code written out in a method: the file system read by hand', "class Disk {\n  whatIsAt(error: unknown) {\n    return error.code === 'ENOENT' ? 'nothing' : 'file';\n  }\n}", ['whatIsAt']],
    ['a method', 'class Disk {\n  fails(error: unknown, code: string) {\n    return this.error.code === code;\n  }\n}', ['fails']],
    ['a function inside a function: the inner one alone', 'function outer(error: unknown) {\n  const inner = (failure: unknown, code: string) => failure.code === code;\n  return inner;\n}', ['inner']],
    ['two readers, in the order of the source', 'const a = (error: unknown, code: string) => error.code === code;\nconst b = (error: unknown, code: string) => code === error.code;', ['a', 'b']],
    ['a number written out: an exit status', 'function ran(run: { code: number }) {\n  return run.code === 0;\n}', []],
    ['a code compared with a name that is no parameter of the function', 'function f(error: unknown) {\n  return error.code === expected;\n}', []],
    ['a loose compare, which is not read', 'function f(error: unknown, code: string) {\n  return error.code == code;\n}', []],
    ['an element access, which is not read', "function f(error: unknown, code: string) {\n  return error['code'] === code;\n}", []],
    ['a code destructured into a local first, which is not read', 'function f(error: { code?: unknown }, code: string) {\n  const { code: carried } = error;\n  return carried === code;\n}', []],
    ['a function type, which has no body', 'type Reader = (error: unknown, code: string) => boolean;', []],
    ['another property of the error, compared with the parameter', 'function f(error: unknown, code: string) {\n  return error.errno === code;\n}', []],
  ] as const)('%s', (_, text, expected) => {
    expect(codeReaders('fixture.ts', text)).toEqual(expected);
  });
});

describe("one reader of an error's code for the seam and the disk (BACKLOG P2-34)", () => {
  it('is declared once among the TypeScript sources under src/, the specs left out: hasCode, in this module', () => {
    // `encoding` is named because only that overload of `readdirSync` is typed as strings
    const sources = readdirSync(resolve(root, 'src'), { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts') && !file.startsWith(join('test', '')));
    // The premise: both modules are among them
    expect(sources).toEqual(expect.arrayContaining(['problemFile.ts', 'problemFileDisk.ts']));

    const readers = sources.flatMap((file) => codeReaders(file, readFileSync(resolve(root, 'src', file), 'utf8')).map((reader) => `src/${file} ${reader}`));
    // A private copy of the helper — `failsWith`, which P1-9c left in the disk's module — is a second reader here
    expect(readers).toEqual(['src/problemFile.ts hasCode']);
  });

  it('is taken by the disk from this module, and called in both', () => {
    const disk = importedAndCalled('problemFileDisk.ts', readFileSync(resolve(root, 'src', 'problemFileDisk.ts'), 'utf8'), 'hasCode');
    expect(disk.from).toEqual(['./problemFile']);
    expect(disk.calls).toBeGreaterThan(0);
    // This module declares it and takes it from nowhere
    const seam = importedAndCalled('problemFile.ts', readFileSync(resolve(root, 'src', 'problemFile.ts'), 'utf8'), 'hasCode');
    expect(seam.from).toEqual([]);
    expect(seam.calls).toBeGreaterThan(0);
  });
});
