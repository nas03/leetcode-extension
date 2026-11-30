import { describe, expect, it } from 'vitest';
import sqlProblem from '../responses/combine-two-tables.json';
import {
  AUTO, isPython, LANGUAGES, languageByEditor, languageBySlug, LanguageChoice, problemLanguage, ProblemLanguage, PYTHON, unsupportedLanguageMessage,
} from '../../../text/languages';

// BACKLOG P1-1a. The languages a problem can be written in — one row of the table for each — and the choice between them: what
// the setting `leetcode.language` says, with the language of the editor the problem goes into. Nothing uses the module yet, so
// a row is pinned here as it was decided: five are held to a captured answer of LeetCode's, and the other fourteen have no
// capture behind them (BACKLOG P2-59).

/** One row of the table as a line: its slug, its name, the languages of VS Code it takes (a dash for none), the extension of its files, and its comment syntax. */
function row({ slug, name, editorLanguages, fileExtension, comments }: ProblemLanguage): string[] {
  const syntax = comments.kind === 'docstring' ? 'docstring' : comments.kind === 'block' ? `${comments.open} ${comments.close}${comments.unicodeEscapes ? ', reads \\u' : ''}` : `${comments.prefix} line`;
  return [slug, name, editorLanguages.join(' ') || '-', fileExtension, syntax];
}

/** The slug of the language a choice hands on, or `unsupported: ` and the value of the setting. */
function chosen(choice: LanguageChoice): string {
  return 'language' in choice ? choice.language.slug : `unsupported: ${choice.unsupported}`;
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

describe('unsupportedLanguageMessage', () => {
  it('names the value as it was set, and every language the extension supports', () => {
    expect(unsupportedLanguageMessage('fortran')).toBe(
      '"leetcode.language" is set to "fortran", which this extension does not support. Set it to "auto" or to one of: python3, pythondata, java, cpp, c, csharp, javascript, typescript, golang, kotlin, swift, rust, dart, ruby, bash, mysql, mssql, postgresql, oraclesql.',
    );
  });
});
