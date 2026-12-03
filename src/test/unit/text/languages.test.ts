import { describe, expect, it } from 'vitest';
// Captured on 2026-11-28 and copied byte for byte, by its source as CLAUDE.md's "Network" convention asks (BACKLOG P2-299, P2-398):
// handoff/repro/text-pipeline/live/combine-two-tables.json (BACKLOG P1-1a)
import sqlProblem from '../responses/combine-two-tables.json';
// Captured by a human on 2026-11-30, byte for byte (`.claude/loop/live-capture/capture.mjs`; BACKLOG P2-59)
import secondHighestSalary from '../responses/live-second-highest-salary.json';
import twoSum from '../responses/live-two-sum.json';
import wordFrequency from '../responses/live-word-frequency.json';
import {
  AUTO, fileEnding, isPython, LANGUAGES, languageByEditor, languageBySlug, LanguageChoice, languageToWrite, otherLanguageNote, problemLanguage, ProblemLanguage, PYTHON,
  unsupportedLanguageMessage,
} from '../../../text/languages';

// BACKLOG P1-1a. The languages a problem can be written in — one row of the table for each — and the choice between them: what
// the setting `leetcode.language` says, with the language of the editor the problem goes into. A row is pinned here as it was
// decided: every row's slug and name is held to a captured answer of LeetCode's — the five database languages to problem 175's
// since P1-1a, the other fourteen to the captures of 2026-11-30 since BACKLOG P2-59.

/** Every language the three captures offer, by the slug LeetCode names its starter by, each once. */
function offeredByCaptures(): string[] {
  return [...new Set([twoSum, wordFrequency, secondHighestSalary].flatMap(capture => capture.data.question.codeSnippets.map(snippet => snippet.langSlug)))].sort();
}

/** One row of the table as a line: its slug, its name, the languages of VS Code it takes (a dash for none), the extension of its files, and its comment syntax. */
function row({ slug, name, editorLanguages, fileExtension, comments }: ProblemLanguage): string[] {
  const syntax = comments.kind === 'docstring' ? 'docstring' : comments.kind === 'block' ? `${comments.open} ${comments.close}${comments.unicodeEscapes ? ', reads \\u' : ''}` : `${comments.prefix} line`;
  return [slug, name, editorLanguages.join(' ') || '-', fileExtension, syntax];
}

/** The slug of the language a choice hands on, or `unsupported: ` and the value of the setting. */
function chosen(choice: LanguageChoice): string {
  return 'language' in choice ? choice.language.slug : `unsupported: ${choice.unsupported}`;
}

/** The row of the table LeetCode names by `slug`: a slug the table does not hold fails the spec that names one. */
function rowOf(slug: string): ProblemLanguage {
  const language = languageBySlug(slug);
  if (language === undefined) {
    throw new Error(`LANGUAGES holds no language LeetCode names ${slug}`);
  }
  return language;
}

describe('LANGUAGES', () => {
  it('holds one row for each language it supports, as decided', () => {
    expect(LANGUAGES.map(row)).toEqual([
      ['python3', 'Python3', 'python', 'py', 'docstring'],
      ['pythondata', 'Pandas', '-', 'py', 'docstring'],
      ['java', 'Java', 'java', 'java', '/* */, reads \\u'],
      ['cpp', 'C++', 'cpp', 'cpp', '/* */'],
      ['c', 'C', 'c', 'c', '/* */'],
      ['csharp', 'C#', 'csharp', 'cs', '/* */'],
      ['javascript', 'JavaScript', 'javascript javascriptreact', 'js', '/* */'],
      ['typescript', 'TypeScript', 'typescript typescriptreact', 'ts', '/* */'],
      ['golang', 'Go', 'go', 'go', '// line'],
      ['kotlin', 'Kotlin', 'kotlin', 'kt', '// line'],
      ['swift', 'Swift', 'swift', 'swift', '// line'],
      ['rust', 'Rust', 'rust', 'rs', '// line'],
      ['dart', 'Dart', 'dart', 'dart', '// line'],
      ['ruby', 'Ruby', 'ruby', 'rb', '# line'],
      ['bash', 'Bash', 'shellscript', 'sh', '# line'],
      ['mysql', 'MySQL', 'sql', 'sql', '# line'],
      ['mssql', 'MS SQL Server', '-', 'sql', '-- line'],
      ['postgresql', 'PostgreSQL', '-', 'sql', '-- line'],
      ['oraclesql', 'Oracle', '-', 'sql', '-- line'],
    ]);
  });

  it('names each language of a captured answer as LeetCode did (problem 175)', () => {
    const snippets = sqlProblem.data.question.codeSnippets;
    // All five of them: an empty capture would make what follows prove nothing
    expect(snippets).toHaveLength(5);
    for (const { lang, langSlug } of snippets) {
      expect(languageBySlug(langSlug)?.name, langSlug).toBe(lang);
    }
  });

  // BACKLOG P2-59. The other fourteen, to the captures a human made on 2026-11-30: Two Sum's holds thirteen of them and Word Frequency's
  // Bash; Second Highest Salary's names the five above again. [the capture, how many languages it offers]: a capture that lost one would
  // make what follows prove nothing, so each is counted first. A language the table leaves out is not named here. The spec below holds
  // that the captures offer every row of the table, and none it leaves out but the six of P2-59's decision: so every row is named by one
  // of these three, and a seventh among them is red there
  it.each([
    ['live-two-sum.json', twoSum, 19],
    ['live-word-frequency.json', wordFrequency, 1],
    ['live-second-highest-salary.json', secondHighestSalary, 5],
  ])('names each language %s offers as LeetCode did, as far as the table holds it', (_file, capture, count) => {
    const snippets = capture.data.question.codeSnippets;
    expect(snippets).toHaveLength(count);
    for (const { lang, langSlug } of snippets) {
      const language = languageBySlug(langSlug);
      if (language !== undefined) expect(language.name, langSlug).toBe(lang);
    }
  });

  it("has every row of it offered by a capture, which offers no language it leaves out but the six of P2-59's decision", () => {
    const offered = offeredByCaptures();
    // Python — a second Python, which the editor could not tell from Python3 —, PHP, Scala, Elixir, Erlang and Racket: nothing asks for
    // them, and a row joins the table by an item of its own, with the setting's list and README's
    expect(offered.filter(slug => languageBySlug(slug) === undefined)).toEqual(['elixir', 'erlang', 'php', 'python', 'racket', 'scala']);
    expect(LANGUAGES.map(language => language.slug).filter(slug => !offered.includes(slug))).toEqual([]);
  });

  it('gives each language of VS Code to one row alone', () => {
    // Two rows with one language of VS Code would make the editor's choice depend on the order of the table
    const ofEditors = LANGUAGES.flatMap(language => [...language.editorLanguages]);
    expect(new Set(ofEditors).size).toBe(ofEditors.length);
  });

  it('is Python3 that a problem falls back to', () => {
    expect(PYTHON.slug).toBe('python3');
    expect(languageBySlug('python3')).toBe(PYTHON);
  });
});

describe('languageBySlug', () => {
  it('finds a language by the slug LeetCode names its starter code by', () => {
    expect(languageBySlug('golang')?.name).toBe('Go');
    expect(languageBySlug('mysql')?.fileExtension).toBe('sql');
  });

  // `python` was LeetCode's Python 2
  it.each(['Python3', 'python', ' golang', 'golang ', ''])('finds nothing for %j: a slug is exact', slug => {
    expect(languageBySlug(slug)).toBeUndefined();
  });
});

describe('languageByEditor', () => {
  // The `languageId` VS Code gives a document, and the row of the table it chooses
  it.each([
    ['python', 'python3'],
    ['java', 'java'],
    // It extends `c`: a lookup by prefix would take C's row
    ['csharp', 'csharp'],
    ['javascriptreact', 'javascript'],
    ['typescriptreact', 'typescript'],
    ['go', 'golang'],
    ['shellscript', 'bash'],
    ['sql', 'mysql'],
  ])('takes %j as %j', (editorLanguage, slug) => {
    expect(languageByEditor(editorLanguage)?.slug).toBe(slug);
  });

  it.each(['plaintext', 'html', 'php', 'pgsql', ''])('finds nothing for %j', editorLanguage => {
    expect(languageByEditor(editorLanguage)).toBeUndefined();
  });
});

describe('problemLanguage', () => {
  it.each([
    ['java', 'python', 'java'],
    ['mysql', undefined, 'mysql'],
    ['pythondata', 'python', 'pythondata'],
    ['bash', 'plaintext', 'bash'],
  ])('takes the language the setting names (%j), whatever the language of the editor (%j) is', (setting, editorLanguage, slug) => {
    expect(chosen(problemLanguage(setting, editorLanguage))).toBe(slug);
  });

  it.each([
    ['python', 'python3'],
    ['cpp', 'cpp'],
    ['javascriptreact', 'javascript'],
    ['sql', 'mysql'],
    ['shellscript', 'bash'],
  ])('with the setting at auto, takes the language of the editor: %j is %j', (editorLanguage, slug) => {
    expect(chosen(problemLanguage(AUTO, editorLanguage))).toBe(slug);
  });

  it.each([
    ['no editor', undefined],
    ['a document in a language the table does not hold', 'plaintext'],
    ['PHP, which the table leaves out', 'php'],
  ])('with the setting at auto, falls back to Python3 with %s', (_case, editorLanguage) => {
    expect(problemLanguage(AUTO, editorLanguage)).toEqual({ language: PYTHON });
  });

  it.each([
    ['unset', undefined],
    ['null', null],
    ['a number', 15],
    ['a list', ['java']],
  ])('reads a setting that is %s as the default, auto', (_case, setting) => {
    // The editor decides, and Python3 stands in where it names none
    expect(chosen(problemLanguage(setting, 'java'))).toBe('java');
    expect(problemLanguage(setting, 'plaintext')).toEqual({ language: PYTHON });
  });

  it.each(['fortran', 'Auto', 'AUTO', 'Python3', 'python', ' golang', 'golang ', ''])(
    'hands a setting of %j back as unsupported, whatever the language of the editor',
    setting => {
      expect(problemLanguage(setting, 'java')).toEqual({ unsupported: setting });
      expect(problemLanguage(setting, undefined)).toEqual({ unsupported: setting });
    },
  );
});

// BACKLOG P1-1c. The crawler uncomments the class definitions of a Python starter, and makes it runnable under `leetcode.makeRunnable`.
// Both are Python's, and this is what tells the table's two Python rows from its other seventeen
describe('isPython', () => {
  it('is true for Python3 and Pandas alone, the rows whose starter code is Python', () => {
    expect(LANGUAGES.filter(isPython).map(language => language.slug)).toEqual(['python3', 'pythondata']);
  });
});

// BACKLOG P2-80. What ends the name of a problem's file in a language. Up to P2-80 a language's file was named by its extension alone, so
// the languages that share one — Python3 and Pandas, the four SQL dialects — shared a file: one made in MySQL was opened for PostgreSQL
describe('fileEnding', () => {
  // [the language, what ends the name of its file]. A language that has its extension to itself, and the first of the languages that
  // share one, are named by the extension; the others say LeetCode's slug of themselves before it
  it.each([
    ['python3', 'py'],
    ['java', 'java'],
    ['bash', 'sh'],
    ['mysql', 'sql'],
    ['pythondata', 'pythondata.py'],
    ['mssql', 'mssql.sql'],
    ['postgresql', 'postgresql.sql'],
    ['oraclesql', 'oraclesql.sql'],
  ])('ends the file of %s with %j', (slug, ending) => {
    const language = languageBySlug(slug);
    expect(language, `the row of ${slug}`).toBeDefined();
    expect(language && fileEnding(language)).toBe(ending);
  });

  it('gives no two languages one file: each that shares an extension with another is told apart by its slug', () => {
    expect(new Set(LANGUAGES.map(fileEnding)).size).toBe(LANGUAGES.length);
    // Every language of the table is covered by a row above or by the table of `solutionFileName` (src/test/unit/problemFile.test.ts)
    expect(LANGUAGES.filter(language => fileEnding(language) !== language.fileExtension).map(language => language.slug)).toEqual(['pythondata', 'mssql', 'postgresql', 'oraclesql']);
  });

  it('keeps the extension alone only for the language VS Code gives a file of that extension to: under auto that file asks for no other of them', () => {
    // The first of the languages that share an extension is the one whose `editorLanguages` VS Code names such a file by — `python`
    // is Python3's and `sql` is MySQL's —, and every other of them is given no document of VS Code's. Were a later one to take such a
    // document, a file named by the extension alone would be two languages' under `auto` again. What such a file is written in when
    // LeetCode has no starter in the language it asks for is `languageToWrite`'s below (BACKLOG P2-60)
    for (const language of LANGUAGES) {
      const sharing = LANGUAGES.filter(row => row.fileExtension === language.fileExtension);
      const byExtensionAlone = fileEnding(language) === language.fileExtension;
      expect(byExtensionAlone, language.slug).toBe(sharing.length === 1 || (sharing[0] === language && sharing.slice(1).every(row => row.editorLanguages.length === 0)));
    }
  });

  it('reads a row by its slug and its extension, not by its place in memory: a copy of one names the same file', () => {
    expect(fileEnding({ ...PYTHON })).toBe('py');
    // Pandas as a copy of Python3's row with another slug
    expect(fileEnding({ ...PYTHON, slug: 'pythondata' })).toBe('pythondata.py');
  });

  // `solutionFileName` takes what it is given as it is (BACKLOG P2-80's decision): the shape of it is held here, for every row
  it('is letters or digits, and at most one dot, for every language of the table', () => {
    for (const language of LANGUAGES) {
      expect(fileEnding(language), language.slug).toMatch(/^[a-z0-9]+(\.[a-z0-9]+)?$/);
    }
  });
});

// BACKLOG P2-60. The language a problem is written in, from the language asked for and those LeetCode offers a starter in. Under `auto` a
// `python` file asks for Python3 and a `sql` file for MySQL, and a problem LeetCode offered in Pandas alone or in one SQL dialect that was
// not MySQL was refused as `no-snippet`, although the file could hold it. Up to P2-60 nothing here answered: the crawler took the language
// asked for or none. What the crawler does with it is in src/test/unit/leetcodeCrawler.network.test.ts (the specs named P2-60)
describe('languageToWrite', () => {
  // [the language asked for, the slugs LeetCode offers, the slug of the language written in]. Asked for and offered: that one, whatever
  // else LeetCode offers. Not offered, and exactly one language that shares its file is: that one, since the file holds it — Pandas shares
  // Python3's `.py`, MS SQL Server, PostgreSQL and Oracle share MySQL's `.sql`
  it.each([
    ['python3', ['python3', 'java'], 'python3'],
    ['python3', ['pythondata'], 'pythondata'],
    ['python3', ['java', 'pythondata'], 'pythondata'],
    ['mysql', ['postgresql'], 'postgresql'],
    ['mysql', ['mssql', 'java'], 'mssql'],
    ['mysql', ['oraclesql'], 'oraclesql'],
    ['mysql', ['mysql', 'postgresql', 'pythondata'], 'mysql'],
    ['java', ['java'], 'java'],
  ])('asked for %j with LeetCode offering %j, writes in %j', (slug, offered, written) => {
    expect(languageToWrite(rowOf(slug), offered)?.slug).toBe(written);
  });

  // [the case, the language asked for, the slugs LeetCode offers]. None of them shares the file of the language asked for, or two do —
  // which of two is nobody's choice —, or the setting alone can name the language asked for: named, it is not swapped for another
  it.each([
    ['nothing at all', 'mysql', []],
    ['nothing at all', 'python3', []],
    ['no language the table holds', 'python3', ['php', 'python', 'scala']],
    ['two languages of its file', 'mysql', ['mssql', 'postgresql']],
    ['three languages of its file', 'mysql', ['mssql', 'postgresql', 'oraclesql']],
    // Two Sum: LeetCode offers Python3 and no Pandas
    ['a language only the setting names', 'pythondata', ['python3', 'java']],
    ['a language only the setting names', 'postgresql', ['mysql']],
    // Java has its file to itself: none shares it to be taken
    ['a language with a file of its own', 'java', ['cpp', 'python3', 'mysql', 'pythondata']],
  ])('writes in none with %s: asked for %j with LeetCode offering %j', (_case, slug, offered) => {
    expect(languageToWrite(rowOf(slug), offered)).toBeUndefined();
  });

  // The same as `fileEnding`: a copy of a row is as much the language as the row is
  it('reads a row by its slug and its file, not by its place in memory: a copy of Python3\'s row is Python3, and gives Pandas as the table holds it', () => {
    expect(languageToWrite({ ...PYTHON }, ['python3', 'java'])).toEqual({ ...PYTHON });
    expect(languageToWrite({ ...PYTHON }, ['pythondata'])).toBe(rowOf('pythondata'));
  });

  // What the two tables above rest on: every language that shares its file with another is reached from one row alone — the row whose
  // `editorLanguages` VS Code names such a file by, the first of them —
  it('takes another language from Python3 and MySQL alone, of the rows that share a file with one', () => {
    // Every other language of its file offered alone: the table has none to give for a language that has its file to itself
    const takenFrom = LANGUAGES.filter(language => LANGUAGES.some(other => other.slug !== language.slug && other.fileExtension === language.fileExtension && languageToWrite(language, [other.slug]) === other));
    expect(takenFrom.map(language => language.slug)).toEqual(['python3', 'mysql']);
  });
});

// BACKLOG P2-301. Since P2-60 a problem may come in another language than the one asked for, and no message said so: the starter alone did.
// What a command's message says of it, from the problem's two languages. What the crawler does is in
// src/test/unit/leetcodeCrawler.network.test.ts (the specs named P2-301), and the messages of the three commands in their suites
describe('otherLanguageNote', () => {
  // [the language asked for, the language written in, what is said of it]. Both families of `languageToWrite`: Pandas for Python3, and each
  // SQL dialect for MySQL. The languages as LeetCode names them (`name`), not by their slugs; and a language the table does not hold is
  // said by its slug — the crawler refuses one before LeetCode is asked, so no command meets it, and the message must not say `undefined`
  it.each([
    ['python3', 'pythondata', 'LeetCode has no Python3 starter for it, so it came in Pandas'],
    ['mysql', 'mssql', 'LeetCode has no MySQL starter for it, so it came in MS SQL Server'],
    ['mysql', 'postgresql', 'LeetCode has no MySQL starter for it, so it came in PostgreSQL'],
    ['mysql', 'oraclesql', 'LeetCode has no MySQL starter for it, so it came in Oracle'],
    ['python3', 'erlang', 'LeetCode has no Python3 starter for it, so it came in erlang'],
    ['erlang', 'python3', 'LeetCode has no erlang starter for it, so it came in Python3'],
  ])('asked for %j and written in %j: says so', (askedLanguage, language, note) => {
    expect(otherLanguageNote({ askedLanguage, language })).toBe(note);
  });

  // [the language asked for, the language written in]. Asked for in the language it is written in — every row of the table, the four
  // only the setting names included —; and built without saying which language was asked for, as a test's problem is
  const saidNothing: readonly (readonly [asked: string | undefined, written: string])[] = [
    ...LANGUAGES.map((language): [string, string] => [language.slug, language.slug]),
    [undefined, 'pythondata'],
    [undefined, 'python3'],
  ];
  it.each(saidNothing)('asked for %j and written in %j: says nothing', (askedLanguage, language) => {
    expect(otherLanguageNote({ language, askedLanguage })).toBe('');
  });
});

describe('unsupportedLanguageMessage', () => {
  it('names the value as it was set, and every language the extension supports', () => {
    expect(unsupportedLanguageMessage('fortran')).toBe(
      '"leetcode.language" is set to "fortran", which this extension does not support. Set it to "auto" or to one of: python3, pythondata, java, cpp, c, csharp, javascript, typescript, golang, kotlin, swift, rust, dart, ruby, bash, mysql, mssql, postgresql, oraclesql.',
    );
  });
});
