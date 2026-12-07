import { describe, expect, it } from 'vitest';
import type { LeetCodeProblem } from '../../../leetcodeCrawler';
import { documentLines } from '../../../insertPosition';
import { htmlToText } from '../../../text/html';
import { CommentStyle, LANGUAGES } from '../../../text/languages';
import { docstringUrl, formatProblemComments, formatProblemContent, problemComments, problemUrl, urlLine } from '../../../text/python';
// A description and the starters as LeetCode sent them (problem 175), captured on 2026-11-28 and copied byte for byte, by its source as
// CLAUDE.md's "Network" convention asks (BACKLOG P2-299, P2-398): handoff/repro/text-pipeline/live/combine-two-tables.json
import sqlProblem from '../responses/combine-two-tables.json';

// BACKLOG P1-1b. The header and the description of a problem in the comment syntax of its language — the one its row of `LANGUAGES`
// (src/text/languages.ts) names — and LeetCode's starter code under it. Python3's docstring is `describe('formatProblemContent')` in
// python.test.ts, whose specs stayed as they were; here every syntax, by its exact lines.

/** A small problem as `fetchProblem` hands it to the extension, with the header on; the language it is written in is each spec's choice. */
const anotherUrl = 'https://leetcode.com/problems/add-two-numbers/';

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

  // What does end a line comment early — a line separator, a carriage return — is made harmless before (`textLines`; BACKLOG P2-68, the describe below)
  it.each(LINE)('%s: writes the description as LeetCode wrote it: a closer, quotes, a \\u and a backslash end no line comment', (slug, prefix) => {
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

  // Python3's included, where until P1-1b a blank line followed the docstring. The last two are blank line breaks with a CR in them (P2-374)
  it.each(['', ' ', '\n', '  \n \n', '\r\n', ' \r\n \r\n', '\r'])('leaves a starter of %j out, in every language: the text is the comments alone', (codeSnippet) => {
    for (const language of LANGUAGES) {
      expect(lines(written(language.slug, { codeSnippet }))).toEqual(lines(written(language.slug)).slice(0, -STARTER.length));
    }
  });

  // A kernel reads a shebang on the first line of a file alone. No capture shows a starter that opens with one: the captured Bash starter,
  // Word Frequency's, opens with a comment (live-word-frequency.json; BACKLOG P2-59)
  it.each(LANGUAGES)('$name: keeps a shebang that the starter opens with on the first line of the file, above the description', (language) => {
    expect(lines(written(language.slug, { codeSnippet: `#!/usr/bin/env bash\n${problem.codeSnippet}` }))).toEqual(['#!/usr/bin/env bash', ...lines(written(language.slug))]);
  });

  // The starters of the captured problem 175 (src/test/unit/responses/combine-two-tables.json) are comments alone, and stay under the
  // description as LeetCode sent them, but for the line break each ends with (the spec below; BACKLOG P2-66): with it, the file ended
  // with a blank line (KNOWN QUIRK, flipped on purpose)
  it.each([
    { index: 0, slug: 'mysql', line: '# Write your MySQL query statement below' },
    { index: 1, slug: 'mssql', line: '/* Write your T-SQL query statement below */' },
    { index: 2, slug: 'postgresql', line: '-- Write your PostgreSQL query statement below' },
    { index: 3, slug: 'oraclesql', line: '/* Write your PL/SQL query statement below */' },
  ])('keeps a starter that is a comment alone: $slug, with LeetCode\'s starter for the captured problem 175', ({ index, slug, line }) => {
    const starter = sqlProblem.data.question.codeSnippets[index].code;
    // The premise of what follows: LeetCode's starter is that one line, ending with a line break
    expect(starter).toBe(`${line}\n`);
    // A blank line, the starter's one line, and the line break the text ends with
    expect(lines(written(slug, { codeSnippet: starter })).slice(-3)).toEqual(['', line, '']);
  });

  // BACKLOG P2-66. The line breaks at a starter's end are left out, so that every file ends with one: a starter LeetCode sends ending
  // with one gave a file that ended with a blank line — the four SQL starters of the captured problem 175 do, Python3's end without one.
  // A line break is `\n` or `\r\n`: no capture shows a starter with CRLF line endings (src/test/unit/leetcodeCrawler.network.test.ts),
  // and the last three rows are of that kind, the last mixing the two
  it.each(LANGUAGES)('$name: leaves the line breaks at a starter\'s end out: the file ends with one line break, whatever LeetCode sent', (language) => {
    const without = formatProblemContent(written(language.slug));
    // The premise of what follows: the text ends with one line break and nothing after it
    expect(without.endsWith('\n')).toBe(true);
    expect(without.endsWith('\n\n')).toBe(false);
    for (const lineBreaks of ['\n', '\n\n', '\n\n\n', '\r\n', '\r\n\r\n', '\n\r\n']) {
      expect(formatProblemContent(written(language.slug, { codeSnippet: `${problem.codeSnippet}${lineBreaks}` }))).toBe(without);
    }
  });

  // The line breaks alone. A line of spaces at a starter's end stays: most captured Python3 starters end with one, the empty body of
  // their method, and Python3's files are as they were (python.test.ts)
  it.each(LANGUAGES)('$name: keeps a line of spaces at a starter\'s end: the line breaks alone are left out', (language) => {
    const without = lines(written(language.slug));
    expect(lines(written(language.slug, { codeSnippet: `${problem.codeSnippet}\n  ` }))).toEqual([...without.slice(0, -1), '  ', '']);
  });

  // BACKLOG P2-374 — P2-66's pin, flipped on purpose. The line endings inside a starter are made LF, as the description's are and as the
  // crawler makes a Python starter's when it is made runnable (`runnableStarter`): a starter LeetCode sends with CRLF line endings, or with
  // a carriage return alone, gave a file of two line endings under a description whose lines end in LF. No capture shows a starter with such
  // line endings (src/test/unit/leetcodeCrawler.network.test.ts): the starters of these rows are the test's
  /** A starter as LeetCode sent it, with other line endings than LF, and the same one with LF: the first is written as the second. */
  const OTHER_LINE_ENDINGS: readonly (readonly [sent: string, withLf: string])[] = [
    ['a\r\nb\r\n\r\n', 'a\nb'], // P2-66's pin had the starter's first two lines come out `a\r` and `b`
    ['a\rb\r\r', 'a\nb'], // a carriage return alone
    ['a\r\nb\rc\nd', 'a\nb\nc\nd'], // the three mixed
    ['a\r\n  \r\n', 'a\n  '], // the line of spaces at the end stays, as it does with LF
    ['#!/usr/bin/env bash\r\nfirst line of the starter\r\n\r\nthird line', `#!/usr/bin/env bash\n${problem.codeSnippet}`], // the shebang too
  ];

  it.each(LANGUAGES)('$name: makes the line endings inside a starter LF, whatever LeetCode sent: the file holds one line ending', (language) => {
    for (const [sent, withLf] of OTHER_LINE_ENDINGS) {
      // The premises of what follows: the starter as sent holds a carriage return and is not the one with LF, whose text holds none.
      // A red names the starter it was written from
      expect(sent.includes('\r'), `the starter as sent: ${JSON.stringify(sent)}`).toBe(true);
      expect(sent, `the starter as sent: ${JSON.stringify(sent)}`).not.toBe(withLf);
      const expected = formatProblemContent(written(language.slug, { codeSnippet: withLf }));
      expect(expected.includes('\r'), `the starter with LF: ${JSON.stringify(withLf)}`).toBe(false);
      expect(formatProblemContent(written(language.slug, { codeSnippet: sent })), `the starter as sent: ${JSON.stringify(sent)}`).toBe(expected);
    }
  });

  it.each(['fortran', 'Python3', ' golang', ''])('writes a problem whose language the table does not hold (%j) in Python3\'s docstring, as every problem was', (language) => {
    expect(formatProblemContent(written(language))).toBe(formatProblemContent(written('python3')));
  });

  // The captured problem 175 has no Python3 starter: `LeetCode: Fetch Problem` writes it in another language since BACKLOG P1-1d.
  // Written in MySQL, the language of its first starter: the header, the description and a starter that is a comment come out as
  // comments alone, and one line break at the end, the one LeetCode's starter ends with left out (P2-66)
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
    expect(text.slice(-4)).toEqual(['# The result format is in the following example.', '', '# Write your MySQL query statement below', '']);
    // Between them the rest of the description, each line under the prefix
    expect(text.slice(8, -4)).toEqual(description.split('\n').slice(4, -1).map(line => (line === '' ? '#' : `# ${line}`)));
  });

  // BACKLOG P2-68. What can end a line comment early. A line comment runs to the end of its line, and `textLines` splits the description on
  // LF alone; the title, a topic and the URL it did not split. A line separator — U+2028, U+2029 — or a carriage return left in one of those
  // lines would end the comment in a language that counts it a line break, and the rest of that line would be code. A description holds
  // none once `htmlToText` is done with it — P2-16 makes each of them a line feed and drops every other control character but tab — and the
  // comments are built as though it might: in a line comment every text takes the path of a description's. There the description's lines end,
  // and a field of the header keeps its line, the layout the extension reads the header back by: its lines are joined by a space.
  // What each language counts a line break was read in none of their references (the loop is offline: rule 9), so the path is one for every
  // row of the line-comment kind and holds whatever that is: a line of comment holds none of these characters then. A docstring and a
  // block comment are as they were: nothing inside a line ends those
  describe('what can end a line comment early (BACKLOG P2-68)', () => {
    // Characters not typed into a source file (CLAUDE.md, Gotchas)
    const char = (code: number): string => String.fromCharCode(code);

    /** The line separator U+2028. */
    const separator = char(0x2028);

    /** `text` as a line comment of `prefix` writes it: the prefix, a space and the text, the prefix alone for a blank line. */
    const comment = (prefix: string, text: string): string => (text === '' ? prefix : `${prefix} ${text}`);

    /** The header of `problem` in a line comment of `prefix`. */
    const headerIn = (prefix: string): string[] => HEADER.map(text => comment(prefix, text));

    /** The description of `problem` in a line comment of `prefix`, under the blank line that follows the header. */
    const descriptionIn = (prefix: string): string[] => [prefix, ...DESCRIPTION.map(text => comment(prefix, text))];

    /** The languages whose comments are not line comments: a docstring or a block comment. */
    const NOT_LINE = LANGUAGES.filter(language => language.comments.kind !== 'line');

    /** A line break that a line of `textLines` can hold besides the LF it was split on. */
    const BREAKS = [
      ['the line separator U+2028', separator],
      ['the paragraph separator U+2029', char(0x2029)],
      ['a carriage return', '\r'],
      ['a carriage return and a line feed', '\r\n'],
    ] as const;

    it.each(LINE.flatMap(([slug, prefix]) => BREAKS.map(([what, lineBreak]) => ({ slug, prefix, what, lineBreak }))))(
      '$slug: a description line holding $what is written on two lines of comment', ({ slug, prefix, lineBreak }) => {
        expect(lines(written(slug, { description: `first${lineBreak}second` }))).toEqual([...headerIn(prefix), prefix, `${prefix} first`, `${prefix} second`, ...UNDER_COMMENTS]);
      },
    );

    /** A field of the header with the separator in it, and the lines the header is then written on in a line comment of `prefix`: its ordinary ones but the field's, which keeps its line. */
    const FIELDS = (prefix: string) => [
      { field: 'the title', changes: { title: `Two${separator}Sum` }, header: [`${prefix} Two Sum`, ...headerIn(prefix).slice(1)], address: problem.url },
      { field: 'the difficulty', changes: { difficulty: `Me${separator}dium` }, header: [...headerIn(prefix).slice(0, 1), `${prefix} LeetCode 1 - Difficulty: Me dium`, ...headerIn(prefix).slice(2)], address: problem.url },
      { field: 'a topic', changes: { topics: ['Array', `Hash${separator}Table`] }, header: [...headerIn(prefix).slice(0, 2), `${prefix} Topics: Array, Hash Table`, ...headerIn(prefix).slice(3)], address: problem.url },
      // The address has a space in it now: it is no address, and none is handed on
      { field: 'the URL', changes: { url: `https://leetcode.com/${separator}problems/two-sum/` }, header: [...headerIn(prefix).slice(0, 3), `${prefix} URL: https://leetcode.com/ problems/two-sum/`], address: undefined },
    ];

    // A header's field keeps its line: the header's layout is what the extension reads it back by — the number line right under the title,
    // which finds the comments on a fetch again —, and the break is made harmless there, a space
    it.each(LINE.flatMap(([slug, prefix]) => FIELDS(prefix).map(({ field, changes, header, address }) => ({ slug, prefix, field, changes, header, address }))))(
      '$slug: $field with a line separator in it keeps its line, the separator a space: the comments are found again', ({ slug, prefix, changes, header, address }) => {
        const fetched = written(slug, changes);
        const text = formatProblemContent(fetched);
        const comments = [...header, ...descriptionIn(prefix)];

        expect(text.split('\n')).toEqual([...comments, ...UNDER_COMMENTS]);
        expect(problemComments(fetched, text.split('\n'))).toEqual({ start: 0, end: comments.length - 1 });
        expect(problemUrl(text)).toBe(address);
      },
    );

    /** A field of the header with a separator at an edge of its value, two in a row, or beside a space, in a line comment of `prefix`: the lines the header is written on. */
    const EDGES = (prefix: string) => [
      { field: 'the title with a separator at each end', changes: { title: `${separator}Two Sum${separator}` }, header: headerIn(prefix) },
      { field: 'the difficulty with two separators in a row', changes: { difficulty: `Me${separator}${separator}dium` }, header: [...headerIn(prefix).slice(0, 1), `${prefix} LeetCode 1 - Difficulty: Me dium`, ...headerIn(prefix).slice(2)] },
      { field: 'a topic with a separator at its end', changes: { topics: ['Array', `Hash Table${separator}`] }, header: headerIn(prefix) },
      { field: 'the URL with a separator at its end', changes: { url: `${problem.url}${separator}` }, header: headerIn(prefix) },
      { field: 'the title with a space on each side of its separator', changes: { title: `Two ${separator} Sum` }, header: headerIn(prefix) },
      { field: 'the difficulty with a separator at its start', changes: { difficulty: `${separator}Easy` }, header: headerIn(prefix) },
      { field: 'the URL with a separator at its start', changes: { url: `${separator}${problem.url}` }, header: headerIn(prefix) },
      // A value that is a separator alone leaves its label the line, as an empty difficulty does
      { field: 'the difficulty that is a separator alone', changes: { difficulty: separator }, header: [...headerIn(prefix).slice(0, 1), `${prefix} LeetCode 1 - Difficulty: `, ...headerIn(prefix).slice(2)] },
      // A title blank once its control characters are dropped gets no title line, as for a blank title (BACKLOG P2-51), and the number line
      // opens the header. One that is a separator alone gets none either, with the path or without it — `String.prototype.trim` removes the
      // separator by itself (it is green under "no text takes the path"): a control, like the last row
      { field: 'the title that is control characters alone', changes: { title: ` ${char(0x01)} ` }, header: headerIn(prefix).slice(1) },
      { field: 'the title that is a separator alone', changes: { title: separator }, header: headerIn(prefix).slice(1) },
      // No separator: the field is written as LeetCode wrote it, spaces and all
      { field: 'the title with a space at each end and no separator', changes: { title: ' Two Sum ' }, header: [`${prefix}  Two Sum `, ...headerIn(prefix).slice(1)] },
    ];

    // The header keeps the layout the extension reads it back by, whatever a field of it held: its lines are an ordinary header's, or name
    // the same things in the same places, so the comments are found again and the URL line is read
    it.each(LINE.flatMap(([slug, prefix]) => EDGES(prefix).map(({ field, changes, header }) => ({ slug, prefix, field, changes, header }))))(
      '$slug: $field leaves the header an ordinary one\'s, or naming the same things where they are: the comments are found again, and the URL is read', ({ slug, prefix, changes, header }) => {
        const fetched = written(slug, changes);
        const text = formatProblemContent(fetched);
        const comments = [...header, ...descriptionIn(prefix)];

        expect(text.split('\n')).toEqual([...comments, ...UNDER_COMMENTS]);
        expect(problemComments(fetched, text.split('\n'))).toEqual({ start: 0, end: comments.length - 1 });
        expect(problemUrl(text)).toBe(problem.url);
      },
    );

    // The control characters a description loses in `htmlToText` (html.test.ts) are dropped here too, in the header as in the description;
    // a tab stays, as it does there
    it.each(LINE)('%s: a control character in the title, in the URL and in a description line is dropped, as a description loses it in htmlToText; a tab stays', (slug, prefix) => {
      expect(lines(written(slug, {
        title: `Two${char(0x85)}Sum`,
        url: `https://leetcode.com/problems/two-sum/${char(0x0b)}`,
        description: `first${char(0x85)}second\nthird\tfourth`,
      }))).toEqual([
        `${prefix} TwoSum`,
        ...headerIn(prefix).slice(1, 3),
        `${prefix} URL: https://leetcode.com/problems/two-sum/`,
        prefix,
        `${prefix} firstsecond`,
        `${prefix} third\tfourth`,
        ...UNDER_COMMENTS,
      ]);
    });

    // LeetCode's own way of writing one: an entity in the HTML. `htmlToText` makes it a line feed (P2-16), and the description's line is two
    it.each(LINE)('%s: a line separator LeetCode writes as an entity ends a line of the description, as htmlToText makes it', (slug, prefix) => {
      expect(lines(written(slug, { description: htmlToText('<p>first&#8232;second</p>') }))).toEqual([...headerIn(prefix), prefix, `${prefix} first`, `${prefix} second`, ...UNDER_COMMENTS]);
    });

    // The other kinds of comment are as they were: nothing inside a line ends a docstring or a block comment, so a separator stays where
    // it is — no line to VS Code, the title still on the line the comments open with, which `problemComments` finds
    it.each(NOT_LINE)('$name: keeps a line separator where it is, in the title and in a description line', (language) => {
      const opener = language.comments.kind === 'docstring' ? 'r"""' : '/*';
      const closer = language.comments.kind === 'docstring' ? '"""' : '*/';
      const fetched = written(language.slug, { title: `Two${separator}Sum`, description: `first${separator}second` });
      const text = formatProblemContent(fetched);
      const expected = [opener, `Two${separator}Sum`, ...HEADER.slice(1), '', `first${separator}second`, closer, ...UNDER_COMMENTS];

      expect(text.split('\n')).toEqual(expected);
      // One line of the document to VS Code, where a line feed or a carriage return would be two: found, as an ordinary header is
      expect(problemComments(fetched, text.split(/\r?\n/))).toEqual({ start: 0, end: expected.length - UNDER_COMMENTS.length - 1 });
    });

    // Not so with a line feed or a carriage return: those end a line of the document, as `documentLines` counts them. Up to BACKLOG P2-386 a
    // KNOWN QUIRK row stood here for each of the two and of these languages — a title holding one was written on the lines LeetCode gave,
    // and its comments were not found again —; the describe below holds what is built instead
    describe('a field of the header keeps its line in a docstring and a block comment (BACKLOG P2-386)', () => {
      /** A line break that ends a line of the document, as `documentLines` counts them. */
      const ENDS_A_LINE = [['a line feed', '\n'], ['a carriage return', '\r']] as const;

      /** The lines `lines` as the comments of `language` hold them: between the line that opens them and the line that closes them. */
      const framed = (language: (typeof NOT_LINE)[number], lines: readonly string[]): string[] => {
        const docstring = language.comments.kind === 'docstring';
        return [docstring ? 'r"""' : '/*', ...lines, docstring ? '"""' : '*/'];
      };

      /** A field of the header with `lineBreak` in it, and the lines the header is then written on: its ordinary ones but the field's, which keeps its line. */
      const KEPT = (lineBreak: string) => [
        { field: 'the title', changes: { title: `Two${lineBreak}Sum` }, header: ['Two Sum', ...HEADER.slice(1)], address: problem.url },
        { field: 'the difficulty', changes: { difficulty: `Me${lineBreak}dium` }, header: [...HEADER.slice(0, 1), 'LeetCode 1 - Difficulty: Me dium', ...HEADER.slice(2)], address: problem.url },
        { field: 'a topic', changes: { topics: ['Array', `Hash${lineBreak}Table`] }, header: [...HEADER.slice(0, 2), 'Topics: Array, Hash Table', ...HEADER.slice(3)], address: problem.url },
        // The address has a space in it now: it is no address, and none is handed on
        { field: 'the URL', changes: { url: `https://leetcode.com/${lineBreak}problems/two-sum/` }, header: [...HEADER.slice(0, 3), 'URL: https://leetcode.com/ problems/two-sum/'], address: undefined },
      ];

      /** A line break that ends a line of the document, and a field of the header holding it (`KEPT`). */
      const FIELD_WITH_A_BREAK = ENDS_A_LINE.flatMap(([what, lineBreak]) => KEPT(lineBreak).map(row => ({ what, ...row })));

      // The header keeps the layout the extension reads it back by, as a line comment's does (`FIELDS`): the number line right under the
      // title finds the comments on a fetch again — written as LeetCode gave it, the title was two lines of the document, and the number
      // line was no longer right under the title's first —, and the URL line is read
      it.each(NOT_LINE.flatMap(language => FIELD_WITH_A_BREAK.map(row => ({ name: language.name, language, ...row }))))(
        '$name: $field with $what in it keeps its line, the line break a space: the comments are found again, and the URL is read',
        ({ language, changes, header, address }) => {
          const fetched = written(language.slug, changes);
          const text = formatProblemContent(fetched);
          const comments = framed(language, [...header, '', ...DESCRIPTION]);

          expect(text.split('\n')).toEqual([...comments, ...UNDER_COMMENTS]);
          expect(problemComments(fetched, documentLines(text))).toEqual({ start: 0, end: comments.length - 1 });
          expect(problemUrl(text)).toBe(address);
        },
      );

      /** A field of the header with `lineBreak` at an edge of its value, two in a row, or beside a space, and the lines the header is then written on: its ordinary ones, or naming the same things where they are. */
      const EDGES_OF_A_LINE = (lineBreak: string) => [
        { field: 'the title with a line break at each end', changes: { title: `${lineBreak}Two Sum${lineBreak}` }, header: HEADER },
        { field: 'the title with two line breaks in a row', changes: { title: `Two${lineBreak}${lineBreak}Sum` }, header: HEADER },
        { field: 'the title with a space on each side of its line break', changes: { title: `Two ${lineBreak} Sum` }, header: HEADER },
        { field: 'the difficulty with a line break at its start', changes: { difficulty: `${lineBreak}Easy` }, header: HEADER },
        { field: 'a topic with a line break at its end', changes: { topics: ['Array', `Hash Table${lineBreak}`] }, header: HEADER },
        { field: 'the URL with a line break at its end', changes: { url: `${problem.url}${lineBreak}` }, header: HEADER },
        // A value that is a line break alone leaves its label the line, as an empty difficulty does
        { field: 'the difficulty that is a line break alone', changes: { difficulty: lineBreak }, header: [...HEADER.slice(0, 1), 'LeetCode 1 - Difficulty: ', ...HEADER.slice(2)] },
      ];

      /** A line break that ends a line of the document, and a field of the header holding it at an edge of its value, two in a row, or beside a space. */
      const EDGE_WITH_A_BREAK = ENDS_A_LINE.flatMap(([what, lineBreak]) => EDGES_OF_A_LINE(lineBreak).map(row => ({ what, ...row })));

      it.each(NOT_LINE.flatMap(language => EDGE_WITH_A_BREAK.map(row => ({ name: language.name, language, ...row }))))(
        '$name: $field leaves the header an ordinary one\'s, or naming the same things where they are: the comments are found again, and the URL is read',
        ({ language, changes, header }) => {
          const fetched = written(language.slug, changes);
          const text = formatProblemContent(fetched);
          const comments = framed(language, [...header, '', ...DESCRIPTION]);

          expect(text.split('\n')).toEqual([...comments, ...UNDER_COMMENTS]);
          expect(problemComments(fetched, documentLines(text))).toEqual({ start: 0, end: comments.length - 1 });
          expect(problemUrl(text)).toBe(problem.url);
        },
      );

      /** A title that is line breaks alone, with what makes it so in `problem`. */
      const TITLES_OF_LINE_BREAKS = [['a line break alone', '\n'], ['a carriage return and spaces', ' \r ']] as const;

      // A title that is a line break alone, or line breaks and spaces, is blank once its lines are joined, and gets no title line, as an
      // empty or a blank one does (BACKLOG P2-51): the number line opens the header, by which the comments are found again. A control:
      // green before P2-386 too — `String.prototype.trim` removes a line break by itself, and the title was left out then as now
      it.each(NOT_LINE.flatMap(language => TITLES_OF_LINE_BREAKS.map(([title, asSent]) => ({ name: language.name, language, title, asSent }))))(
        '$name: a title that is $title gets no title line, as a blank one: the comments are found again, and the URL is read',
        ({ language, asSent }) => {
          const fetched = written(language.slug, { title: asSent });
          const text = formatProblemContent(fetched);
          const comments = framed(language, [...HEADER.slice(1), '', ...DESCRIPTION]);

          expect(text.split('\n')).toEqual([...comments, ...UNDER_COMMENTS]);
          expect(problemComments(fetched, documentLines(text))).toEqual({ start: 0, end: comments.length - 1 });
          expect(problemUrl(text)).toBe(problem.url);
        },
      );

      // A control. In a docstring and a block comment a field with no line break in it is written as LeetCode wrote it, the spaces at its
      // edges too: its lines are joined where a line break splits them and nowhere else. A line comment's row is in `EDGES` (P2-68)
      it.each(NOT_LINE)('$name: a title with a space at each end and no line break is written as LeetCode wrote it, and its comments are found again', (language) => {
        const fetched = written(language.slug, { title: ' Two Sum ' });
        const text = formatProblemContent(fetched);
        const comments = framed(language, [' Two Sum ', ...HEADER.slice(1), '', ...DESCRIPTION]);

        expect(text.split('\n')).toEqual([...comments, ...UNDER_COMMENTS]);
        expect(problemComments(fetched, documentLines(text))).toEqual({ start: 0, end: comments.length - 1 });
      });
    });

    // Read back (BACKLOG P2-91): the lines of a description with a separator in a line are the extension's, so a fetch of the problem again
    // finds them line for line, and a comment of the user's right under them stays. The document is the test's own: written by a path that
    // left the separator in its line, the two lines would not be the description's, and the user's comment would go with them
    it.each(LINE)('%s: the comments of a description with a line separator in a line are found again, and a comment of the user\'s under them stays', (slug, prefix) => {
      const document = [...headerIn(prefix), prefix, `${prefix} first`, `${prefix} second`, `${prefix} mine`, 'x = my solution', ''];

      expect(problemComments(written(slug, { description: `first${separator}second` }), document)).toEqual({ start: 0, end: headerIn(prefix).length + 2 });
    });
  });

  // BACKLOG P2-390 (decided by a human, 2026-12-02). Python source cannot hold a NUL: a Python3 file whose header held one was refused whole, by
  // anything that compiles it — the describe of P2-13 in python.test.ts has Python refuse it —, and a field of the header does not go through
  // `htmlToText`, where a description loses its NULs. So a NUL is dropped from the header's fields before they are written, in every kind of
  // comment. No evidence that LeetCode sends one in any of them. A description handed on with one is written as it was, as none is: the decision
  // is the header's, and no spec holds that
  describe('a NUL in a field of the header (BACKLOG P2-390)', () => {
    // The character is made, not typed (CLAUDE.md, Gotchas)
    const nul = String.fromCharCode(0);

    /** What the comments of a language are, for the titles of the specs. */
    const KIND = { docstring: 'a docstring', block: 'a block comment', line: 'a line comment' } as const;

    /** A field of the header with a NUL in it, and what makes it so in `problem`. */
    const FIELDS: readonly (readonly [field: string, changes: Partial<LeetCodeProblem>])[] = [
      ['the title', { title: `Two${nul} Sum` }],
      ['the difficulty', { difficulty: `E${nul}asy` }],
      ['a topic', { topics: ['Array', `Hash${nul} Table`] }],
      ['the URL', { url: `https://leetcode.com/problems/two${nul}-sum/` }],
    ];

    // The header keeps the layout the extension reads it back by: its lines are an ordinary header's, so the comments are found again, and
    // the URL line is read as an address — with the NUL in it, it was handed on as one
    it.each(LANGUAGES.flatMap(language => FIELDS.map(([field, changes]) => ({ name: language.name, slug: language.slug, kind: KIND[language.comments.kind], field, changes }))))(
      '$name, in $kind: a NUL in $field is dropped before it is written: the header is an ordinary one\'s, the comments are found again, and the URL is read',
      ({ slug, changes }) => {
        const fetched = written(slug, changes);
        const text = formatProblemContent(fetched);
        // The comments of the problem as it ordinarily is: the header's four lines and the description under them
        const comments = lines(written(slug)).slice(0, -UNDER_COMMENTS.length);

        expect(text).not.toContain(nul);
        expect(text.split('\n')).toEqual([...comments, ...UNDER_COMMENTS]);
        expect(problemComments(fetched, text.split('\n'))).toEqual({ start: 0, end: comments.length - 1 });
        expect(problemUrl(text)).toBe(problem.url);
      },
    );

    // A title that is a NUL alone, or NULs and spaces, is blank once the NULs are dropped, and gets no title line, as an empty or a blank one
    // does (BACKLOG P2-51): the number line opens the header, by which the comments are found again
    /** A title that is NULs alone, or NULs and spaces: blank once the NULs are dropped, with what makes it so in `problem`. */
    const BLANK_TITLES = [['a NUL alone', nul], ['NULs and spaces', ` ${nul} ${nul} `]] as const;

    it.each(LANGUAGES.flatMap(language => BLANK_TITLES.map(([title, asSent]) => ({ name: language.name, slug: language.slug, lineComment: language.comments.kind === 'line', title, asSent }))))(
      '$name: a title that is $title gets no title line, as a blank one: the comments are found again, and the URL is read',
      ({ slug, lineComment, asSent }) => {
        const fetched = written(slug, { title: asSent });
        const text = formatProblemContent(fetched);
        const withTitle = lines(written(slug));
        // A docstring and a block comment open with a line of their own; then the header's lines, the title's the first of them
        const titleLine = lineComment ? 0 : 1;

        expect(text).not.toContain(nul);
        expect(text.split('\n')).toEqual(withTitle.filter((_, at) => at !== titleLine));
        expect(problemComments(fetched, text.split('\n'))).toEqual({ start: 0, end: withTitle.length - UNDER_COMMENTS.length - 2 });
        expect(problemUrl(text)).toBe(problem.url);
      },
    );
  });
});

// BACKLOG P1-4b. A problem fetched again into a document that holds its comments: they are replaced, not written in a second time. Which
// lines are the problem's is `problemComments`'s, and what stands in their place is `formatProblemComments`'s (src/text/python.ts); whether
// they are replaced is `insertion`'s (src/test/unit/insertPosition.test.ts), and what the seam does on a real document the suite's
// (src/test/suite/fetchAndInsert.test.ts).
describe('the comments of a problem, found in a document and written again in their place', () => {
  /** Every line of the text for the problem written in `slug` with `changes`, but the blank line, the starter and the final line break: the comments. */
  const commentsOf = (slug: string, changes: Partial<LeetCodeProblem> = {}): string[] => lines(written(slug, changes)).slice(0, -UNDER_COMMENTS.length);

  /** A document as a fetch and the user leave it: `above`, the comments of the problem written in `slug` with `changes`, then `code` of the user's. */
  const file = (slug: string, changes: Partial<LeetCodeProblem> = {}, above: string[] = [], code: string[] = ['x = my solution', '']): string[] =>
    [...above, ...commentsOf(slug, changes), ...code];

  /** The languages whose comments are a docstring. */
  const DOCSTRING = ['python3', 'pythondata'];

  // The block is the comments alone: from the line they open on to their last, and the code under it is not theirs
  it.each(LANGUAGES)('$name: finds its comments from the line they open on to their last line', (language) => {
    const comments = commentsOf(language.slug);
    const document = file(language.slug);
    // The premise of what follows: the comments open the document — with a line of their own, or with the title under the prefix —, and the
    // line after them is the user's
    const first = language.comments.kind === 'docstring' ? 'r"""' : language.comments.kind === 'block' ? language.comments.open : `${language.comments.prefix} Two Sum`;
    expect(document[0]).toBe(first);
    expect(document[comments.length]).toBe('x = my solution');

    expect(problemComments(written(language.slug), document)).toEqual({ start: 0, end: comments.length - 1 });
  });

  // The comments are looked for under blank lines; a docstring, which Python lets stand under a shebang, an encoding line and comments,
  // under those too
  it.each(LANGUAGES)('$name: finds its comments under blank lines', (language) => {
    const start = 2;

    expect(problemComments(written(language.slug), file(language.slug, {}, ['', '']))).toEqual({ start, end: start + commentsOf(language.slug).length - 1 });
  });

  // A shebang that a starter opens with stands on the first line of the file, above the comments (`formatProblemContent`), in every language:
  // the comments are found under it, and it is not theirs
  it.each(LANGUAGES)('$name: finds its comments under a shebang, which stays out of the block', (language) => {
    const comments = commentsOf(language.slug);

    expect(problemComments(written(language.slug), ['#!/usr/bin/env bash', ...file(language.slug)])).toEqual({ start: 1, end: comments.length });
  });

  // BACKLOG P2-15. A fetch at `top` puts the comments below a shebang and an encoding declaration the file starts with (`insertion`,
  // src/insertPosition.ts): fetched again, they are found there — under a `#` line comment's declaration too, which is no line of theirs
  it.each(LANGUAGES)('$name: finds its comments under a shebang and an encoding declaration, where a fetch at top puts them', (language) => {
    const comments = commentsOf(language.slug);

    expect(problemComments(written(language.slug), ['#!/usr/bin/env bash', '# -*- coding: utf-8 -*-', ...file(language.slug)])).toEqual({ start: 2, end: comments.length + 1 });
    expect(problemComments(written(language.slug), ['# -*- coding: utf-8 -*-', ...file(language.slug)])).toEqual({ start: 1, end: comments.length });
  });

  // The text as the extension writes it for a Bash starter that opens with a shebang: the shebang first, the comments under it
  it('bash: finds the comments of a text that opens with the shebang of its starter, under the shebang', () => {
    const withShebang = written('bash', { codeSnippet: '#!/usr/bin/env bash\necho hi' });
    // The text the first fetch wrote, and a line of the user's under it
    const document = [...lines(withShebang).slice(0, -1), 'echo my solution'];

    // The premise of what follows: the first line is the shebang, and under it the comments `problem` has in Bash
    expect(document[0]).toBe('#!/usr/bin/env bash');
    expect(document.slice(1)).toEqual([...commentsOf('bash'), '', 'echo hi', 'echo my solution']);

    expect(problemComments(withShebang, document)).toEqual({ start: 1, end: commentsOf('bash').length });
  });

  // From the same line the two link commands read the docstring's URL from: the docstring replaced is the docstring they read
  it.each(DOCSTRING)('%s: finds its docstring under a shebang, an encoding line, comments and blank lines, where docstringUrl reads it', (slug) => {
    const document = file(slug, {}, ['#!/usr/bin/env python3', '# -*- coding: utf-8 -*-', '', '# My solutions', '']);
    const start = 5;

    expect(docstringUrl(document.join('\n'))).toBe(problem.url);
    expect(problemComments(written(slug), document)).toEqual({ start, end: start + commentsOf(slug).length - 1 });
  });

  // Only the comments of the problem fetched are its: another problem's are left alone, and the number is read whole
  it.each(LANGUAGES)('$name: does not find the comments of another problem', (language) => {
    expect(problemComments(written(language.slug), file(language.slug, { problemNumber: 2 }))).toBeUndefined();
    // 1 is not the start of 12, nor does 12 end in the 1 that is asked for
    expect(problemComments(written(language.slug), file(language.slug, { problemNumber: 12 }))).toBeUndefined();
    expect(problemComments(written(language.slug, { problemNumber: 12 }), file(language.slug))).toBeUndefined();
  });

  // The header is what tells the extension's comments from the user's. With `leetcode.showHeader` off there is none: the comments are not
  // found, and the problem goes in a second time (README, Quick Start) — a description that opens with the number line's text makes none
  it.each(LANGUAGES)('$name: does not find its comments when they were written with the header off', (language) => {
    const headerOff = { showHeader: false, description: `LeetCode 1 - Difficulty: Easy\n\n${problem.description}` };

    expect(problemComments(written(language.slug), file(language.slug, headerOff))).toBeUndefined();
    // With the header on, the number line under the title is the header's, wherever the description says so
    expect(problemComments(written(language.slug), file(language.slug, { description: headerOff.description }))).toEqual({
      start: 0,
      end: commentsOf(language.slug, { description: headerOff.description }).length - 1,
    });
  });

  // The header is looked for where the extension writes it: the title on the line the comments open on, the number under it. So comments
  // of the user's are not found, whatever their lines say
  it.each([
    ['a docstring of the user\'s own', 'python3', ['r"""', 'My solutions', '"""', '', 'x = my solution', '']],
    ['a block comment of the user\'s own', 'java', ['/*', 'My solutions', '*/', '', 'x = my solution', '']],
    ['line comments of the user\'s own, with //', 'golang', ['// My solutions', '// LeetCode is where I practise', '', 'x = my solution', '']],
    ['line comments of the user\'s own, with #', 'mysql', ['# My solutions', '# LeetCode is where I practise', '', 'x = my solution', '']],
    ['line comments of the user\'s own, with --', 'postgresql', ['-- My solutions', '-- LeetCode is where I practise', '', 'x = my solution', '']],
    ['a line of the user\'s between the opening quotes and the title', 'python3', ['r"""', 'My note', 'Two Sum', 'LeetCode 1 - Difficulty: Easy', '"""', '', 'x = my solution', '']],
    ['a comment of the user\'s right above the title', 'golang', ['// My solutions', '// Two Sum', '// LeetCode 1 - Difficulty: Easy', '//', '// Given an array.', 'x = my solution', '']],
    ['a comment of the user\'s above the title, a blank line between', 'golang', ['// My solutions', '', '// Two Sum', '// LeetCode 1 - Difficulty: Easy', '//', '// Given an array.', 'x = my solution', '']],
    ['the number line in another case', 'python3', ['r"""', 'Two Sum', 'LeetCode 1 - difficulty: Easy', '"""', '', 'x = my solution', '']],
    ['the number line without its word "Difficulty"', 'python3', ['r"""', 'Two Sum', 'LeetCode 1 - Easy', '"""', '', 'x = my solution', '']],
    ['line comments without the space after the prefix', 'golang', ['//Two Sum', '//LeetCode 1 - Difficulty: Easy', '//', '// Given an array.', 'x = my solution', '']],
  ] as const)('does not find %s', (_, slug, document) => {
    expect(problemComments(written(slug), document)).toBeUndefined();
  });

  // Comments are looked for at the start of the document alone
  it.each(LANGUAGES)('$name: does not find its comments under code of the user\'s', (language) => {
    expect(problemComments(written(language.slug), ['x = my_solution', ...file(language.slug)])).toBeUndefined();
  });

  // A docstring ends at its closing quotes and a block comment at its closer: with that line gone there is no block to take the place of
  it.each([...DOCSTRING, ...BLOCK])('%s: does not find its comments when the line that closes them is gone', (slug) => {
    const document = file(slug);
    const closer = commentsOf(slug).length - 1;
    // The premise of what follows: the last of the comments closes them
    expect(document[closer]).toBe(DOCSTRING.includes(slug) ? '"""' : '*/');
    document.splice(closer, 1);

    expect(problemComments(written(slug), document)).toBeUndefined();
  });

  // A line comment has no line that closes it: its comments end with their last line, and what follows is not theirs
  it.each(LINE)('%s: ends its comments at their last line, before the blank line and any comment of the user\'s under it', (slug, prefix) => {
    expect(problemComments(written(slug), file(slug, {}, [], ['', `${prefix} mine`, 'x = my solution', '']))).toEqual({ start: 0, end: commentsOf(slug).length - 1 });
  });

  // BACKLOG P2-91. A line comment has no line that closes it, and read to its last comment line its comments took a comment of the user's
  // written right under the description with them. What tells that comment from the description's last lines is what the extension writes:
  // where the document holds the comments of the problem fetched now, line for line, and comment lines under them, those are not the
  // description's, and the comments end at the extension's last line. What stands under them — the blank line gone or kept, code or nothing —
  // is not looked at. The second document ends without a line break: its last line is a comment line, and nothing follows it
  const UNDER = [
    ['a comment of the user\'s right under them, the blank line between gone', (prefix: string) => [`${prefix} mine`, 'x = my solution', '']],
    ['comment lines of the user\'s right under them, the last line of a file that ends without a line break', (prefix: string) => [`${prefix} mine`, `${prefix} yours`]],
    ['a comment of the user\'s right under them and the blank line under that', (prefix: string) => [`${prefix} mine`, '', 'x = my solution', '']],
  ] as const;

  it.each(LINE.flatMap(([slug, prefix]) => UNDER.map(([under, code]) => ({ slug, prefix, under, code }))))(
    '$slug: ends its comments at their last line under $under', ({ slug, prefix, code }) => {
      const comments = commentsOf(slug);
      const document = [...comments, ...code(prefix)];

      // The premise of what follows: the comments end with a comment line, and the line under it is one too
      expect(comments[comments.length - 1].startsWith(prefix)).toBe(true);
      expect(document[comments.length].startsWith(prefix)).toBe(true);

      expect(problemComments(written(slug), document)).toEqual({ start: 0, end: comments.length - 1 });
    });

  // The comments the extension writes are looked for where the comments open, not at the document's first line
  it.each(LINE)('%s: ends its comments at their last line under a shebang and a blank line, under a comment of the user\'s', (slug, prefix) => {
    const comments = commentsOf(slug);
    const start = 2;

    expect(problemComments(written(slug), ['#!/usr/bin/env bash', '', ...comments, `${prefix} mine`, 'x = my solution', ''])).toEqual({ start, end: start + comments.length - 1 });
  });

  // The starters of the captured problem 175 (src/test/unit/responses/combine-two-tables.json) are comments — in the syntax of the
  // description for MySQL and PostgreSQL. With the blank line between gone, LeetCode's starter line stands under the description as a
  // comment line: it is not the description's either, and it is not written over
  it.each([
    { index: 0, slug: 'mysql' },
    { index: 2, slug: 'postgresql' },
  ])('$slug: the comment that LeetCode\'s starter is, right under the description with the blank line between gone, is not the description\'s', ({ index, slug }) => {
    const question = sqlProblem.data.question;
    const fetched = written(slug, {
      title: question.title,
      description: htmlToText(question.content, { keepExamples: false }),
      codeSnippet: question.codeSnippets[index].code,
      difficulty: question.difficulty,
      problemNumber: 175,
      topics: [],
      url: 'https://leetcode.com/problems/combine-two-tables/',
    });
    const comments = formatProblemComments(fetched).split('\n');
    const starter = question.codeSnippets[index].code.trimEnd();
    const commentsStyle = LANGUAGES.find((language) => language.slug === slug)?.comments;

    // The premise of what follows: the starter is a comment line of the description's syntax, under a blank line as the text is written
    expect(commentsStyle?.kind === 'line' && starter.startsWith(commentsStyle.prefix)).toBe(true);
    expect(lines(fetched).slice(comments.length, comments.length + 3)).toEqual(['', starter, '']);

    expect(problemComments(fetched, [...comments, starter, ''])).toEqual({ start: 0, end: comments.length - 1 });
  });

  // The rule rests on the lines the extension writes for the problem fetched now — and, since BACKLOG P2-293, on those of every description
  // the fetch hands on (`descriptions`: both ways of `leetcode.keepExamples`, from one answer). Comments written with the setting the other
  // way are those lines too: a comment of the user's right under them stays. Up to P2-293 they were read to their last comment line, and
  // such a comment went with them (KNOWN QUIRK, flipped on purpose)
  const INTRO = 'Given an array of integers nums, return indices of the two numbers such that they add up to target.';
  const EXAMPLE = 'Example:\n• Input: nums = [2,7,11,15], target = 9\n• Output: [0,1]';
  /** `problem.description` with its examples, where LeetCode puts them: between the text and the constraints. */
  const withExamples = `${INTRO}\n\n${EXAMPLE}\n\nConstraints:\n• 2 <= nums.length <= 10^4`;

  /** Both ways of the setting, as `fetchProblem` hands them on: the examples kept, and removed (`problem.description`). */
  const descriptions = [withExamples, problem.description];

  it.each([
    ['written with the examples kept, and fetched without them', { description: withExamples }, {}],
    ['written without the examples, and fetched with them', {}, { description: withExamples }],
  ] as const)('golang: comments %s end at their last line: a comment of the user\'s right under them is not theirs (P2-293)', (_, writtenWith, fetchedWith) => {
    const document = file('golang', writtenWith, [], ['// mine', 'x = my solution', '']);
    const old = commentsOf('golang', writtenWith);
    const fetched = commentsOf('golang', fetchedWith);

    // The premise of what follows: the document does not hold the comments of the problem fetched now, line for line
    expect(document.slice(0, fetched.length)).not.toEqual(fetched);

    expect(problemComments(written('golang', { ...fetchedWith, descriptions }), document)).toEqual({ start: 0, end: old.length - 1 });
  });

  // Where the document holds the comments of no description the fetch handed on — LeetCode changed it since, or a line was edited —, nothing
  // tells a comment of the user's under them from the description's last lines: read to the last comment line, as before P2-91. KNOWN QUIRK
  // (pinned, not endorsed; BACKLOG P2-293: no answer of LeetCode's holds the description as it was)
  it('golang: KNOWN QUIRK: comments of a description that none of the fetch\'s is are read to their last comment line: a comment of the user\'s under them goes with them', () => {
    const changed = { description: `${INTRO} Changed since.` };
    const document = file('golang', changed, [], ['// mine', 'x = my solution', '']);
    const old = commentsOf('golang', changed);

    expect(problemComments(written('golang', { descriptions }), document)).toEqual({ start: 0, end: old.length });
  });

  // The other way round: a description that was longer and says the same up to its last line — fetched with the examples kept, where they
  // end the description, and now without them — ends where it does, the longest of the descriptions the document holds: its lines go, and a
  // comment of the user's under them stays. Up to P2-293 it ended where the fetched one does, and those lines stayed (KNOWN QUIRK, flipped
  // on purpose)
  /** `problem.description` with its examples after its constraints: the same lines, and more after them. */
  const longer = `${problem.description}\n\n${EXAMPLE}`;
  const LONGER = [
    ['a comment of the user\'s under them, the blank line between gone', (prefix: string) => [`${prefix} mine`, 'x = my solution', '']],
    ['nothing of the user\'s under them, the blank line as the text writes it', () => ['', 'x = my solution', '']],
  ] as const;

  it.each(LONGER)('golang: comments written from a description that is the fetched one with more lines at its end end where it does, with %s (P2-293)', (_, code) => {
    const document = file('golang', { description: longer }, [], code('//'));
    const old = commentsOf('golang', { description: longer });

    // The premise of what follows: the old comments are the fetched ones, line for line, and more lines after them
    expect(old.slice(0, commentsOf('golang').length)).toEqual(commentsOf('golang'));
    expect(old.length).toBeGreaterThan(commentsOf('golang').length);

    expect(problemComments(written('golang', { descriptions: [longer, problem.description] }), document)).toEqual({ start: 0, end: old.length - 1 });
  });

  // BACKLOG P2-293. A line the editor trimmed on save (`files.trimTrailingWhitespace`) is still the extension's. Problem 175 (the capture)
  // with its examples kept ends three lines in a space; written so in MySQL, the file saved trimmed, then fetched without the examples: the
  // comments end at their last line, and a comment of the user's right under them stays
  it('mysql: comments of problem 175 written with the examples kept and trimmed on save end at their last line, fetched without them', () => {
    const question = sqlProblem.data.question;
    const asFetched = (keepExamples: boolean): LeetCodeProblem => written('mysql', {
      title: question.title,
      description: htmlToText(question.content, { keepExamples }),
      descriptions: [htmlToText(question.content, { keepExamples: true }), htmlToText(question.content, { keepExamples: false })],
      codeSnippet: question.codeSnippets[0].code,
      difficulty: question.difficulty,
      problemNumber: 175,
      topics: [],
      url: 'https://leetcode.com/problems/combine-two-tables/',
    });
    const old = formatProblemComments(asFetched(true)).split('\n');
    const saved = old.map((line) => line.trimEnd());
    // The premise of what follows: the save trimmed lines — three, as the item counted —, and the comment under them is one too
    expect(old.filter((line, index) => line !== saved[index])).toHaveLength(3);
    expect(LANGUAGES.find((language) => language.slug === 'mysql')?.comments).toMatchObject({ kind: 'line', prefix: '#' });

    expect(problemComments(asFetched(false), [...saved, '# mine', 'SELECT 1;', ''])).toEqual({ start: 0, end: old.length - 1 });
  });

  /** Problem 175 (the capture) in MySQL, fetched with its examples kept and handed both descriptions. What the spec under it (BACKLOG
   * P2-293) takes, and the two KNOWN QUIRK specs under that one too (BACKLOG P2-341); none asserts what this asserts (BACKLOG P2-370). */
  const problem175 = (): { fetched: LeetCodeProblem; old: string[]; shorter: string[] } => {
    const question = sqlProblem.data.question;
    const kept = htmlToText(question.content, { keepExamples: true });
    const removed = htmlToText(question.content, { keepExamples: false });
    const fetched = written('mysql', {
      title: question.title,
      description: kept,
      descriptions: [kept, removed],
      codeSnippet: question.codeSnippets[0].code,
      difficulty: question.difficulty,
      problemNumber: 175,
      topics: [],
      url: 'https://leetcode.com/problems/combine-two-tables/',
    });
    const old = formatProblemComments(fetched).split('\n');
    const shorter = formatProblemComments({ ...fetched, description: removed }).split('\n');
    // The premise of every spec that takes it: the shorter one is the kept one cut where its examples begin — one line above their
    // blank comment, two above the example's heading — and the heading is in the kept one once
    expect(old.slice(0, shorter.length)).toEqual(shorter);
    expect(old[shorter.length]).toBe('#');
    expect(old[shorter.length + 1]).toBe('# Example 1:');
    expect(old.filter(line => line === '# Example 1:')).toHaveLength(1);
    return { fetched, old, shorter };
  };

  // Problem 175's description without its examples is the one with them, cut short (src/test/unit/leetcodeCrawler.network.test.ts). Written
  // with the examples kept, one of their lines changed since — edited, or changed on LeetCode —, and fetched with them again: the document
  // holds the shorter one line for line, and goes on as the longer one does before it parts from it. That is the longer one, and it is read
  // to its last comment line: ended at the shorter one's last line, its examples would stay under the new comments as a second copy
  it('mysql: comments of problem 175 written with the examples kept and changed in them since are read to their last comment line', () => {
    const { fetched, old, shorter } = problem175();
    // An example's line, two lines past the shorter one's end, changed
    const changed = old.map((line, index) => (index === shorter.length + 2 ? `${line} (changed)` : line));
    // The shorter one ends where the examples begin, and the example's heading stands two lines past its end — the helper's premises;
    // of this spec: the line under that heading is changed
    expect(changed[shorter.length + 2]).not.toBe(old[shorter.length + 2]);

    expect(problemComments(fetched, [...changed, '', 'SELECT 1;', ''])).toEqual({ start: 0, end: old.length - 1 });
    // The control: written without the examples, a comment of the user's right under them — the document parts from the longer one at
    // once, where the helper's blank comment `#` stands —, and fetched with them: the shorter one, and the comment stays
    expect(problemComments(fetched, [...shorter, '# mine', 'SELECT 1;', ''])).toEqual({ start: 0, end: shorter.length - 1 });
  });

  // BACKLOG P2-341. Two limits of that rule, each KNOWN QUIRK (pinned, not endorsed): the first waits for a rule a human decides, and the
  // second is what comparing lines cannot see. Both are shown on problem 175, as `problem175()` above hands it out: `old` the comments
  // written with its examples kept, `shorter` those of the description without them, one line above the blank comment that opens the examples
  // First: the longer one is told from a comment of the user's under the shorter one by one line — the first past the shorter one's end, which
  // the document must hold as the longer one writes it. Where the longer one was changed in that line itself, the blank line gone or
  // something written on it, the document passes for the shorter one with a comment of the user's under it: the comments end at the
  // shorter one's last line, and the examples written under them stay — a second copy under the new comments
  it.each([
    ['gone', (lines: string[], at: number) => lines.filter((_, index) => index !== at)],
    ['changed', (lines: string[], at: number) => lines.map((line, index) => (index === at ? '# changed since' : line))],
  ] as const)('mysql: KNOWN QUIRK: comments of problem 175 written with the examples kept, the blank comment past the shorter one %s, are ended at the shorter one\'s last line: the examples stay', (_, change) => {
    const { fetched, old, shorter } = problem175();
    const document = [...change(old, shorter.length), '', 'SELECT 1;', ''];
    // The premise of what follows: under the shorter one the document holds the kept one's lines from its first example on, in order
    expect(document.slice(shorter.length).filter(line => line !== '# changed since')).toEqual([...old.slice(shorter.length + 1), '', 'SELECT 1;', '']);

    const found = problemComments(fetched, document);
    expect(found).toEqual({ start: 0, end: shorter.length - 1 });
    // The document after the fetch: the new comments — the kept one's — where the old ones were, and under them what the document had
    // past the shorter one. The example's heading is in it twice
    expect(found).toBeDefined();
    const { start, end } = found ?? { start: -1, end: -1 };
    const after = [...document.slice(0, start), ...formatProblemComments(fetched).split('\n'), ...document.slice(end + 1)];
    expect(after.filter(line => line === '# Example 1:')).toHaveLength(2);
  });

  // Second: a line is held with the whitespace at its end left out (P2-293), and the longer one's line there — the first past the shorter
  // one's end — is blank. A blank comment of the user's right under the shorter one is that line too, `# ` as much as `#` to the letter: the
  // document is read as the longer one and to its last comment line, the blank comment and a comment of the user's under it going with the
  // old comments. With a word in it the comment stays, as the control of the P2-293 spec holds and its own under it. Of the two rows,
  // `# ` is the whitespace's doing, and `#` is the extension's own blank line, which no comparison of lines tells from it
  it.each([
    ['"# "', '# '],
    ['"#"', '#'],
  ])('mysql: KNOWN QUIRK: a blank comment of the user\'s right under the shorter one, %s, is read as the description\'s: it and a comment under it go with the old comments', (_, blank) => {
    const { fetched, shorter } = problem175();

    expect(problemComments(fetched, [...shorter, blank, '# mine', 'SELECT 1;', ''])).toEqual({ start: 0, end: shorter.length + 1 });
    // The control: the same comment with no blank one above it stays
    expect(problemComments(fetched, [...shorter, '# mine', 'SELECT 1;', ''])).toEqual({ start: 0, end: shorter.length - 1 });
  });

  // Nothing else tells them apart: a docstring of the user's that carries the header, where the extension writes it, is taken for the extension's
  it('finds a docstring that copies the header, line for line', () => {
    expect(problemComments(written('python3'), ['r"""', 'Two Sum', 'LeetCode 1 - Difficulty: Easy', '"""', '', 'x = my solution', ''])).toEqual({ start: 0, end: 3 });
  });

  it.each(LANGUAGES)('$name: writes the comments again as the first lines of its text, and no line break after the last', (language) => {
    const again = formatProblemComments(written(language.slug));

    expect(again.split('\n')).toEqual(commentsOf(language.slug));
    expect(again.endsWith('\n')).toBe(false);
  });

  // A shebang stands above the description on the first line of a file. It is the starter's, and the starter is not written again
  it.each(LANGUAGES)('$name: writes the comments again without the shebang of the starter', (language) => {
    expect(formatProblemComments(written(language.slug, { codeSnippet: `#!/usr/bin/env bash\n${problem.codeSnippet}` }))).toBe(formatProblemComments(written(language.slug)));
  });

  // What the document holds afterwards: the new comments where the old ones were, the lines above them and the code under them as they were —
  // as though the problem had been fetched into the document with that code from the start. And the next fetch finds them in turn
  it.each(LANGUAGES)('$name: in the place of the old comments, they make the document a fetch into it with the code there writes', (language) => {
    const description = 'Given an array of integers nums.\n\nA description of another length, that says LeetCode 1 - Difficulty: Easy in a paragraph of its own';
    const again = written(language.slug, { description });
    const document = file(language.slug);
    const found = problemComments(written(language.slug), document);
    expect(found, 'the comments before').toBeDefined();
    const { start, end } = found ?? { start: -1, end: -1 };
    const after = [...document.slice(0, start), ...formatProblemComments(again).split('\n'), ...document.slice(end + 1)];

    expect(after).toEqual([...commentsOf(language.slug, { description }), 'x = my solution', '']);
    expect(problemComments(again, after)).toEqual({ start, end: start + commentsOf(language.slug, { description }).length - 1 });
  });
});

// BACKLOG P2-67. The URL of the header, read back from the text `formatProblemContent` writes for every language of the table: `problemUrl`
// finds it under a line comment's prefix or between a block comment's opener and closer, where `docstringUrl` reads a Python docstring
// alone — so in a file of any other language the two link commands fell back on the problem fetched last, another problem's link when
// another was fetched since. That the writer and the reader agree is shown on the writer's own text for each row of the table; the
// reader's rules for the syntaxes that are not a docstring's are on documents of the test's own, as `docstringUrl`'s are in
// python.test.ts. What the two commands do with what they read is the suite's (src/test/suite/problemLink.test.ts)
describe('the URL of the header, read back from the comments of every language', () => {
  const url = problem.url;

  it.each(LANGUAGES)('$name: reads the URL from the text formatProblemContent writes, whatever the line ending of the document', (language) => {
    const text = formatProblemContent(written(language.slug));

    expect(problemUrl(text)).toBe(url);
    expect(problemUrl(text.split('\n').join('\r\n'))).toBe(url);
  });

  // Blank lines may stand above the comments, and the shebang a starter opens with stands on the first line of the file, above the
  // description, in every language
  it.each(LANGUAGES)('$name: reads it under blank lines, and under the shebang of the starter', (language) => {
    const withShebang = formatProblemContent(written(language.slug, { codeSnippet: `#!/usr/bin/env bash\n${problem.codeSnippet}` }));

    // The premise of what follows: the shebang is the first line, and the comments open under it
    expect(withShebang.split('\n')[0]).toBe('#!/usr/bin/env bash');
    expect(problemUrl(withShebang)).toBe(url);
    expect(problemUrl(['', '  ', ...lines(written(language.slug))].join('\n'))).toBe(url);
  });

  // With the header off the comments hold the description alone, and its first paragraph is read as a header is: none of LeetCode's
  // begins with a URL line. What follows a blank line is not the header
  it.each(LANGUAGES)('$name: reads none from a text written with the header off, and the first paragraph of its description as a header', (language) => {
    const headerOff = (description: string): string => formatProblemContent(written(language.slug, { showHeader: false, description }));

    expect(problemUrl(headerOff(problem.description))).toBeUndefined();
    expect(problemUrl(headerOff(`URL: ${url}`))).toBe(url);
    expect(problemUrl(headerOff(`Given the root of a binary tree.\n\nURL: ${url}`))).toBeUndefined();
  });

  // The URL line is handed to a browser and to the clipboard: it is read only when it holds an address, `http://` or `https://` and the
  // rest of it with no space in
  it.each(LANGUAGES)('$name: reads none from a URL line that is not an address', (language) => {
    for (const address of ['leetcode.com/problems/two-sum/', 'file:///etc/hosts', 'javascript:alert(1)', 'https://two sum/']) {
      expect(problemUrl(formatProblemContent(written(language.slug, { url: address }))), address).toBeUndefined();
    }
    expect(problemUrl(formatProblemContent(written(language.slug, { url: 'http://localhost:8000/a' })))).toBe('http://localhost:8000/a');
  });

  // Comments are read at the start of the document alone
  it.each(LANGUAGES)('$name: reads none from its comments under code', (language) => {
    expect(problemUrl(['x = my_solution', ...lines(written(language.slug))].join('\n'))).toBeUndefined();
  });

  /** A document of the test's own that carries no header the extension writes: what it is, and its lines. */
  type NoHeader = readonly [what: string, document: readonly string[]];

  const line = `URL: ${url}`;

  // A block comment opens with `/*` on a line of its own and ends at the line its closer ends — as `problemComments` holds it for a re-fetch.
  // What the header's lines must be to give an address is `docstringUrl`'s rule, held in python.test.ts; here what is the syntax's own
  const BLOCK_NONE: readonly NoHeader[] = [
    ['a header without a URL line, the description saying one after its blank line', ['/*', 'Two Sum', '', line, '*/']],
    ['a URL line after the closer', ['/*', 'Two Sum', '*/', line]],
    // The address runs into the closer, so that only the closer's line being left out makes it none
    ["a URL line on the closer's line", ['/*', `${line.slice(0, -1)}*/`]],
    ['an opener with text on its line', ['/* Two Sum', line]],
    // The whitespace an editor may leave on a line's end does not keep the closer from closing
    ['a closer with trailing whitespace', ['/*', 'Two Sum', '*/   ', line]],
    ['a URL line that is no address, before the address', ['/*', 'URL: see the printed sheet', line, '*/']],
  ];

  it.each(BLOCK.flatMap(slug => BLOCK_NONE.map(([what, document]) => [slug, what, document] as const)))('%s: reads none from %s', (slug, _, document) => {
    expect(problemUrl(document.join('\n'))).toBeUndefined();
    // BACKLOG P2-389: `urlLine` gives the address `problemUrl` does — none here, from no line or from one that holds none
    expect(urlLine(document.join('\n'))?.address).toBeUndefined();
  });

  /** For a language whose comments are line comments of `prefix`: what `BLOCK_NONE` is for a block comment. */
  const lineNone = (prefix: string): readonly NoHeader[] => [
    ['a URL line after the blank comment line that ends the header', [`${prefix} Two Sum`, prefix, `${prefix} ${line}`]],
    ['line comments without the space after the prefix', [`${prefix}${line}`]],
    ["the code's URL line right under the comments, with no blank line between", [`${prefix} Two Sum`, line]],
    ['a URL line that is no address, before the address', [`${prefix} URL: see the printed sheet`, `${prefix} ${line}`]],
  ];

  it.each(LINE.flatMap(([slug, prefix]) => lineNone(prefix).map(([what, document]) => [slug, what, document] as const)))('%s: reads none from %s', (slug, _, document) => {
    expect(problemUrl(document.join('\n'))).toBeUndefined();
    // BACKLOG P2-389: the address `problemUrl` gives, as in the block comment's table — none
    expect(urlLine(document.join('\n'))?.address).toBeUndefined();
  });

  // `#` opens a Python comment and the line comments of three languages of the table. A Python file is read by the docstring its `#`
  // comments may stand above, whatever they say — of the syntaxes whose comments the document starts with, the docstring's is the one
  // read —, and where the docstring gives no URL the comments above it are not turned to
  it('reads a Python file by the docstring under its # comments, whatever URL line they hold', () => {
    const comments = [`# URL: ${anotherUrl}`];

    expect(problemUrl([...comments, ...lines(written('python3'))].join('\n'))).toBe(url);
    expect(problemUrl([...comments, ...lines(written('python3', { showHeader: false }))].join('\n'))).toBeUndefined();
  });

  // With no docstring in it, a document of `#` comments is read as the line comments Ruby, Bash and MySQL write
  it('reads a document of # comments with no docstring in it as line comments', () => {
    expect(problemUrl(['# Two Sum', '# LeetCode 1 - Difficulty: Easy', `# URL: ${url}`, '#', '# Given an array of integers nums.'].join('\n'))).toBe(url);
  });

  // `docstringUrl` stays the docstring's reader, which the two examples commands read a Python file by (BACKLOG P2-110): `problemUrl` is
  // the link commands'
  it.each(LANGUAGES.filter(language => language.comments.kind !== 'docstring'))('$name: docstringUrl reads none from its text', (language) => {
    expect(docstringUrl(formatProblemContent(written(language.slug)))).toBeUndefined();
  });
});

// BACKLOG P2-389, found by P2-381. `problemUrl` and `docstringUrl` give the address of the header's `URL:` line alone, so to "LeetCode: Show
// Hints" a line that holds no address — `URL: see the contest page`, written by hand; one left empty — and no `URL:` line at all were one
// case, and the command asked LeetCode for the problem fetched last where the file held the first: the hints of another problem. `urlLine`
// reads the comments as `problemUrl` does and tells the two apart: what stands after `URL:`, and whether that is an address. That `problemUrl`
// goes on giving the address alone — none from a line that holds none, as from no line, which is all the two link commands need — is
// stated beside each reading here, and held by the specs above
describe('the URL line of the header, a line that holds no address told from no URL line', () => {
  const url = problem.url;

  it.each(LANGUAGES)('$name: gives the line the writer wrote: its text is the address, whatever the line ending of the document', (language) => {
    const text = formatProblemContent(written(language.slug));

    expect(urlLine(text)).toEqual({ text: url, address: url });
    expect(urlLine(text.split('\n').join('\r\n'))).toEqual({ text: url, address: url });
  });

  // The texts `docstringUrl`'s spec reads none from (python.test.ts): what the line holds is given as it stands, the spaces around it taken
  // off, and no address with it
  it.each(LANGUAGES)('$name: gives a URL line that holds no address as one whose text is that, and no address — and problemUrl reads none from it', (language) => {
    for (const held of ['see the contest page', 'https://leetcode.com/two sum/', 'leetcode.com/problems/two-sum/', 'file:///etc/hosts', 'javascript:alert(1)', 'ftp://leetcode.com/problems/two-sum/', 'https://']) {
      const text = formatProblemContent(written(language.slug, { url: held }));
      expect(text.split('\n').some((line) => line.endsWith(`URL: ${held}`)), `${held}: the premise: the line is written with that after URL:`).toBe(true);

      expect(urlLine(text), held).toEqual({ text: held, address: undefined });
      expect(problemUrl(text), `${held}: what the two link commands read`).toBeUndefined();
    }
  });

  // A `URL:` line left empty — its space kept, nothing after it — holds no address, in every syntax: it is a line of the header still, and is
  // told from no line
  it.each(LANGUAGES)('$name: a URL line left empty holds no address', (language) => {
    const text = formatProblemContent(written(language.slug, { url: '' }));
    expect(text.split('\n').some((line) => line.endsWith('URL: ')), 'the premise: the line is written with nothing after its space').toBe(true);

    expect(urlLine(text)).toEqual({ text: '', address: undefined });
    expect(problemUrl(text)).toBeUndefined();
  });

  // KNOWN QUIRK (pinned, not endorsed). The same line without the space after its colon — as an editor leaves it that trims the
  // whitespace at a line's end on saving — is not the line the writer writes (`URL_LINE`, its space with it): no `URL:` line is read, in
  // any syntax, and Show Hints falls back on the problem fetched last — the defect of BACKLOG P2-389 in another spelling. Whether `URL:`
  // alone is the line is a human's decision, pending (BACKLOG P2-472); the fix flips this on purpose
  it.each(LANGUAGES)('$name: KNOWN QUIRK (pinned, not endorsed): a URL line left empty and without its space reads as no URL line (BACKLOG P2-472)', (language) => {
    const text = formatProblemContent(written(language.slug, { url: '' })).split('\n').map((line) => (line.endsWith('URL: ') ? line.slice(0, -1) : line)).join('\n');
    expect(text.split('\n').some((line) => line.endsWith('URL:')), 'the premise: the line ends at its colon').toBe(true);

    expect(urlLine(text)).toBeUndefined();
    expect(problemUrl(text)).toBeUndefined();
  });

  // The first line that is the URL line decides, though it holds no address (BACKLOG P2-67): the one after it is not turned to, by either reader.
  // One document of each syntax: a docstring, a block comment, and a line comment of each prefix the table names
  const line = `URL: ${url}`;
  const noAddressFirst: readonly (readonly [string, string])[] = [
    ['a docstring', ['r"""', 'Two Sum', 'URL: see the printed sheet', line].join('\n')],
    ['a block comment', ['/*', 'Two Sum', 'URL: see the printed sheet', line, '*/'].join('\n')],
    ...LINE.map(([slug, prefix]) => [slug, [`${prefix} Two Sum`, `${prefix} URL: see the printed sheet`, `${prefix} ${line}`].join('\n')] as const),
  ];
  it.each(noAddressFirst)('%s: reads the first URL line alone, though it holds no address', (_, text) => {
    expect(urlLine(text)).toEqual({ text: 'see the printed sheet', address: undefined });
    expect(problemUrl(text)).toBeUndefined();
  });

  // No `URL:` line at all: a header written without one — the setting `leetcode.showHeader` off —, and comments that stand under code
  it.each(LANGUAGES)('$name: gives no line where the document has none', (language) => {
    expect(urlLine(formatProblemContent(written(language.slug, { showHeader: false })))).toBeUndefined();
    expect(urlLine(['x = my_solution', ...lines(written(language.slug))].join('\n'))).toBeUndefined();
  });
});
