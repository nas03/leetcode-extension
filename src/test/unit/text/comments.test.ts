import { describe, expect, it } from 'vitest';
import type { LeetCodeProblem } from '../../../leetcodeCrawler';
import { htmlToText } from '../../../text/html';
import { CommentStyle, LANGUAGES } from '../../../text/languages';
import { formatProblemContent } from '../../../text/python';
import sqlProblem from '../responses/combine-two-tables.json';

// BACKLOG P1-1b. The header and the description of a problem in the comment syntax of its language — the one its row of `LANGUAGES`
// (src/text/languages.ts) names — and LeetCode's starter code under it. Python3's docstring is `describe('formatProblemContent')` in
// python.test.ts, whose specs stayed as they were; here every syntax, by its exact lines.

/** A small problem as `fetchProblem` hands it to the extension, with the header on; the language it is written in is each spec's choice. */
const problem: Omit<LeetCodeProblem, 'language'> = {
  title: 'Two Sum',
  description: 'Given an array of integers nums, return indices of the two numbers such that they add up to target.\n\nConstraints:\n• 2 <= nums.length <= 10^4',
  // Three lines of the test's own, a blank one between: what goes under the comments is seen line by line
  codeSnippet: 'first line of the starter\n\nthird line',
  difficulty: 'Easy',
  problemNumber: 1,
  topics: ['Array', 'Hash Table'],
  url: 'https://leetcode.com/problems/two-sum/',
  showHeader: true,
};

/** `problem`, written in the language LeetCode names `slug`, with `changes`. */
function written(slug: string, changes: Partial<LeetCodeProblem> = {}): LeetCodeProblem {
  return { ...problem, language: slug, ...changes };
}

/** Every line of the text `formatProblemContent` writes for `p`. */
const lines = (p: LeetCodeProblem): string[] => formatProblemContent(p).split('\n');

/** The four lines of the header of `problem`, as LeetCode's text, before any syntax writes them. */
const HEADER = ['Two Sum', 'LeetCode 1 - Difficulty: Easy', 'Topics: Array, Hash Table', 'URL: https://leetcode.com/problems/two-sum/'];

/** The four lines of the description of `problem`, as LeetCode's text. */
const DESCRIPTION = [
  'Given an array of integers nums, return indices of the two numbers such that they add up to target.',
  '', // the description keeps its own blank lines
  'Constraints:',
  '• 2 <= nums.length <= 10^4',
];

/** A blank line and the starter of `problem`, as given: what goes under the comments. */
const STARTER = ['', 'first line of the starter', '', 'third line'];

/** What follows the comments of `problem`: the starter, and the newline the text ends with. */
const UNDER_COMMENTS = [...STARTER, ''];

/** The languages of the table whose comments are line comments, each with its prefix. */
const LINE = LANGUAGES.flatMap(language => (language.comments.kind === 'line' ? [[language.slug, language.comments.prefix] as const] : []));

/** The languages of the table whose comments are a block comment. */
const BLOCK = LANGUAGES.filter(language => language.comments.kind === 'block').map(language => language.slug);

describe('formatProblemContent in the comment syntax of the problem\'s language', () => {
  // One language of each syntax, its lines written out: a line comment with `//` and one with `--` (MySQL's `#` is the captured
  // problem 175's, at the end of this file), and a block comment
  it.each([
    {
      slug: 'golang',
      expected: [
        '// Two Sum',
        '// LeetCode 1 - Difficulty: Easy',
        '// Topics: Array, Hash Table',
        '// URL: https://leetcode.com/problems/two-sum/',
        '//', // between the header and the description
        '// Given an array of integers nums, return indices of the two numbers such that they add up to target.',
        '//',
        '// Constraints:',
        '// • 2 <= nums.length <= 10^4',
        ...UNDER_COMMENTS,
      ],
    },
    {
      slug: 'postgresql',
      expected: [
        '-- Two Sum',
        '-- LeetCode 1 - Difficulty: Easy',
        '-- Topics: Array, Hash Table',
        '-- URL: https://leetcode.com/problems/two-sum/',
        '--',
        '-- Given an array of integers nums, return indices of the two numbers such that they add up to target.',
        '--',
        '-- Constraints:',
        '-- • 2 <= nums.length <= 10^4',
        ...UNDER_COMMENTS,
      ],
    },
    { slug: 'java', expected: ['/*', ...HEADER, '', ...DESCRIPTION, '*/', ...UNDER_COMMENTS] },
  ])('writes $slug in its comments, line by line', ({ slug, expected }) => {
    expect(lines(written(slug))).toEqual(expected);
  });

  /** The text for `problem` in a language whose comments are `comments`, line by line. */
  function textIn(comments: CommentStyle): string[] {
    if (comments.kind === 'docstring') {
      return ['r"""', ...HEADER, '', ...DESCRIPTION, '"""', ...UNDER_COMMENTS];
    }
    if (comments.kind === 'block') {
      return [comments.open, ...HEADER, '', ...DESCRIPTION, comments.close, ...UNDER_COMMENTS];
    }
    const comment = (text: string): string => (text === '' ? comments.prefix : `${comments.prefix} ${text}`);
    return [...HEADER.map(comment), comments.prefix, ...DESCRIPTION.map(comment), ...UNDER_COMMENTS];
  }

  // Every row of the table, Python3's and Pandas' among them: the syntax is its row's
  it.each(LANGUAGES)('writes $name as the comment syntax of its row says', (language) => {
    expect(lines(written(language.slug))).toEqual(textIn(language.comments));
  });

  it.each(LANGUAGES)('$name: with the header off, holds no line of the header and no blank line before the description', (language) => {
    // A docstring and a block comment open with a line of their own; then four lines of header and a blank one
    const opener = language.comments.kind === 'line' ? 0 : 1;
    const withHeader = lines(written(language.slug));
    expect(lines(written(language.slug, { showHeader: false }))).toEqual([...withHeader.slice(0, opener), ...withHeader.slice(opener + 5)]);
  });

  it.each(LANGUAGES)('$name: leaves the Topics line out for a problem LeetCode files under no topic', (language) => {
    const withTopics = lines(written(language.slug));
    expect(lines(written(language.slug, { topics: [] }))).toEqual(withTopics.filter(line => !line.endsWith('Topics: Array, Hash Table')));
  });

  // The header's blank line and the description's own are the prefix alone, as the lines above state; a line of spaces is not blank
  it('writes a line of spaces of a description as the prefix, its space and the spaces', () => {
    expect(lines(written('golang', { description: 'first\n \nlast' })).slice(5, 8)).toEqual(['// first', '//  ', '// last']);
  });

  it.each(LINE)('%s: writes the description as LeetCode wrote it: nothing in a line can end a line comment', (slug, prefix) => {
    expect(lines(written(slug, { description: 'Open */, """quoted""", \\u0041 and a backslash \\' }))).toEqual([
      `${prefix} Two Sum`,
      `${prefix} LeetCode 1 - Difficulty: Easy`,
      `${prefix} Topics: Array, Hash Table`,
      `${prefix} URL: https://leetcode.com/problems/two-sum/`,
      prefix,
      `${prefix} Open */, """quoted""", \\u0041 and a backslash \\`,
      ...UNDER_COMMENTS,
    ]);
  });

  // A */ of the description would end a block comment there, and the rest of the description would be read as code
  it.each(BLOCK)('%s: gives every */ of the description a backslash before its slash, which the comment keeps', (slug) => {
    expect(lines(written(slug, { description: 'Open /* and close */ here, and */ again' }))).toEqual([
      '/*',
      ...HEADER,
      '',
      'Open /* and close *\\/ here, and *\\/ again',
      '*/',
      ...UNDER_COMMENTS,
    ]);
  });

  it('gives the */ of the title, of a topic and of the URL the same backslashes as one of the description', () => {
    expect(lines(written('java', { title: 'A */ B', topics: ['x */ y'], url: 'https://leetcode.com/problems/*/' })).slice(1, 5)).toEqual([
      'A *\\/ B',
      'LeetCode 1 - Difficulty: Easy',
      'Topics: x *\\/ y',
      'URL: https://leetcode.com/problems/*\\/',
    ]);
  });

  /** `count` backslashes, then `rest`. */
  const backslashes = (count: number, rest: string): string => `${'\\'.repeat(count)}${rest}`;

  /** The text for `problem` in Java, with `description` as its description. */
  const javaText = (description: string): string[] => ['/*', ...HEADER, '', description, '*/', ...UNDER_COMMENTS];

  // Java turns \u escapes into their characters before it looks for comments (JLS 3.3): an ill-formed one — \u12, a \u at the end of a
  // line — is a compile error, and a well-formed one may be a line break, or */ itself. So every run of backslashes before a u that Java
  // would read gets one more backslash, which makes it a run it does not read. It reads an escape when the backslash before the u has an
  // even number of backslashes before it
  it.each([1, 3, 5])('Java: gives a run of %i backslashes before a u one more', (count) => {
    expect(lines(written('java', { description: backslashes(count, 'u0041') }))).toEqual(javaText(backslashes(count + 1, 'u0041')));
  });

  it.each([2, 4])('Java: leaves a run of %i backslashes before a u as LeetCode wrote it: it reads no escape there', (count) => {
    expect(lines(written('java', { description: backslashes(count, 'u0041') }))).toEqual(javaText(backslashes(count, 'u0041')));
  });

  it.each([
    ['an escape cut short', backslashes(1, 'u12'), backslashes(2, 'u12')],
    ['a backslash and a u at the end of a line', `Ends in ${backslashes(1, 'u')}`, `Ends in ${backslashes(2, 'u')}`],
    ['an escape right after a quote', `"${backslashes(1, 'u0041')}"`, `"${backslashes(2, 'u0041')}"`],
    ['two escapes that spell the closer', backslashes(1, 'u002a') + backslashes(1, 'u002f'), backslashes(2, 'u002a') + backslashes(2, 'u002f')],
    ['an escape of the line break', backslashes(1, 'u000a'), backslashes(2, 'u000a')],
  ])('Java: makes %s of a description harmless', (_, description, text) => {
    expect(lines(written('java', { description }))).toEqual(javaText(text));
  });

  it('Java: leaves a backslash that no u follows as LeetCode wrote it', () => {
    expect(lines(written('java', { description: 'A path like C:\\Users\\name' }))).toEqual(javaText('A path like C:\\Users\\name'));
  });

  it.each(BLOCK.filter(slug => slug !== 'java'))('%s: leaves a \\u of a description as LeetCode wrote it: Java alone reads escapes in comments', (slug) => {
    expect(lines(written(slug, { description: backslashes(1, 'u0041') }))).toEqual(['/*', ...HEADER, '', backslashes(1, 'u0041'), '*/', ...UNDER_COMMENTS]);
  });

  // Python3's included, where until P1-1b a blank line followed the docstring
  it.each(['', ' ', '\n', '  \n \n'])('leaves a starter of %j out, in every language: the text is the comments alone', (codeSnippet) => {
    for (const language of LANGUAGES) {
      expect(lines(written(language.slug, { codeSnippet }))).toEqual(lines(written(language.slug)).slice(0, -STARTER.length));
    }
  });

  // A kernel reads a shebang on the first line of a file alone (a Bash starter may open with one: BACKLOG P2-59)
  it.each(LANGUAGES)('$name: keeps a shebang that the starter opens with on the first line of the file, above the description', (language) => {
    expect(lines(written(language.slug, { codeSnippet: `#!/usr/bin/env bash\n${problem.codeSnippet}` }))).toEqual(['#!/usr/bin/env bash', ...lines(written(language.slug))]);
  });

  // The starters of the captured problem 175 (src/test/unit/responses/combine-two-tables.json) are comments alone, and stay under the
  // description as LeetCode sent them. KNOWN QUIRK (pinned, not endorsed; BACKLOG P2-66): each ends with a newline, which leaves a blank
  // line at the end of the file — its last, empty line
  it.each([
    { index: 0, slug: 'mysql', end: ['', '# Write your MySQL query statement below', '', ''] },
    { index: 1, slug: 'mssql', end: ['', '/* Write your T-SQL query statement below */', '', ''] },
    { index: 2, slug: 'postgresql', end: ['', '-- Write your PostgreSQL query statement below', '', ''] },
    { index: 3, slug: 'oraclesql', end: ['', '/* Write your PL/SQL query statement below */', '', ''] },
  ])('keeps a starter that is a comment alone: $slug, with LeetCode\'s starter for the captured problem 175', ({ index, slug, end }) => {
    const starter = sqlProblem.data.question.codeSnippets[index].code;
    expect(lines(written(slug, { codeSnippet: starter })).slice(-end.length)).toEqual(end);
  });

  it.each(['fortran', 'Python3', ' golang', ''])('writes a problem whose language the table does not hold (%j) in Python3\'s docstring, as every problem was', (language) => {
    expect(formatProblemContent(written(language))).toBe(formatProblemContent(written('python3')));
  });

  // The captured problem 175 has no Python3 starter: `Fetch LeetCode Problem` writes it in another language since BACKLOG P1-1d.
  // Written in MySQL, the language of its first starter: the header, the description and a starter that is a comment come out as
  // comments alone, and a blank line at the end (P2-66)
  it('writes the captured problem 175 in MySQL as comments alone', () => {
    const question = sqlProblem.data.question;
    const description = htmlToText(question.content, { keepExamples: false });
    const text = lines({
      title: question.title,
      description,
      difficulty: question.difficulty,
      codeSnippet: question.codeSnippets[0].code,
      problemNumber: 175,
      topics: [],
      url: 'https://leetcode.com/problems/combine-two-tables/',
      showHeader: true,
      language: 'mysql',
    });

    expect(text.slice(0, 8)).toEqual([
      '# Combine Two Tables',
      '# LeetCode 175 - Difficulty: Easy',
      '# URL: https://leetcode.com/problems/combine-two-tables/', // the capture holds no topics: no Topics line
      '#',
      "# Table: 'Person'",
      '#',
      '#     +-------------+---------+',
      '#     | Column Name | Type    |',
    ]);
    expect(text.slice(-5)).toEqual(['# The result format is in the following example.', '', '# Write your MySQL query statement below', '', '']);
    // Between them the rest of the description, each line under the prefix
    expect(text.slice(8, -5)).toEqual(description.split('\n').slice(4, -1).map(line => (line === '' ? '#' : `# ${line}`)));
  });
});
