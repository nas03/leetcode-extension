import { describe, expect, it } from 'vitest';
import { hintList, hintRows, problemSlug } from '../../../text/hints';

// BACKLOG P1-10f, the pure part of "LeetCode: Show Hints" (the function of the command is P1-10g, the command P1-10h). A row of a list in VS Code is one
// line, cut off at the width of the list, so a hint — prose of any length — is shown in rows of at most 50 characters. And the problem whose hints are
// asked for is named by the slug in the address of its page: the address is what a docstring's `URL:` line gives, and the problem the crawler remembers.

describe('hintRows', () => {
  it('wraps a hint at its spaces into rows of at most 50 characters, filling each row before the next begins', () => {
    expect(hintRows('Check every pair of numbers, and stop at the first pair that adds up to the target.')).toEqual([
      // 50 characters: the row is full, and "pair" is the first word that did not fit
      'Check every pair of numbers, and stop at the first',
      'pair that adds up to the target.',
    ]);
  });

  // The space before a word counts: with 47 characters, a space and three more the row would hold 51
  it.each([
    [46, ['a'.repeat(46) + ' bbb']],
    [47, ['a'.repeat(47), 'bbb']],
  ])('a row takes a word only when it and the space before it fit: a word of 3 after one of %i characters', (length, rows) => {
    expect(hintRows(`${'a'.repeat(length)} bbb`)).toEqual(rows);
  });

  it('gives a hint that fits one row that row alone, without the spaces around it', () => {
    expect(hintRows('  That is too slow.  ')).toEqual(['That is too slow.']);
  });

  it('reads a tab, a line break or a run of spaces as the one space between two words', () => {
    expect(hintRows('That is\ttoo   slow.\nTry a hash map.')).toEqual(['That is too slow. Try a hash map.']);
  });

  it('cuts a word longer than 50 characters into rows of 50 characters, after ending the row before it, and starts the next row with the next word', () => {
    expect(hintRows(`a ${'x'.repeat(110)} b`)).toEqual(['a', 'x'.repeat(50), 'x'.repeat(50), 'x'.repeat(10), 'b']);
  });

  it('gives a word of exactly 100 characters two rows, and no empty third one', () => {
    expect(hintRows('x'.repeat(100))).toEqual(['x'.repeat(50), 'x'.repeat(50)]);
  });

  it('never cuts a character in two: one from outside the Basic Multilingual Plane takes two of the 50 units of UTF-16', () => {
    // `fromCodePoint`, not `fromCharCode`: 0x1F600 does not fit one unit of UTF-16, and `fromCharCode` keeps the low 16 bits of it — another character, of one unit
    expect(String.fromCharCode(0x1F600).length).toBe(1);
    const face = String.fromCodePoint(0x1F600);
    expect(face.length).toBe(2);

    expect(hintRows(face.repeat(51))).toEqual([face.repeat(50), face]);
  });

  it('gives no row for a hint that is blank: empty, or spaces alone', () => {
    expect([...hintRows(''), ...hintRows(' \t\n')]).toEqual([]);
  });
});

describe('hintList', () => {
  /** Three hints as LeetCode lists them: of two rows, one and two. */
  const hints = [
    'Check every pair of numbers, and stop at the first pair that adds up to the target.',
    'That is too slow.',
    'Keep each number in a hash map, and look for the target minus it.',
  ];
  const first = [{ label: 'Check every pair of numbers, and stop at the first', hint: 1 }, { label: 'pair that adds up to the target.' }];
  const second = [{ label: 'That is too slow.', hint: 2 }];
  const third = [{ label: 'Keep each number in a hash map, and look for the', hint: 3 }, { label: 'target minus it.' }];

  it('lists the first `shown` hints, the newest on top and the rows of each in the order of its text, the first row of a hint tagged with its number', () => {
    expect(hintList(hints, 1)).toEqual(first);
    expect(hintList(hints, 2)).toEqual([...second, ...first]);
    expect(hintList(hints, 3)).toEqual([...third, ...second, ...first]);
  });

  it('lists all the hints for a `shown` past the last, and none for none or less', () => {
    expect(hintList(hints, 4)).toEqual([...third, ...second, ...first]);
    expect(hintList(hints, 0)).toEqual([]);
    expect(hintList(hints, -1)).toEqual([]);
  });

  it('gives a hint that is blank no row, and so no tag: its number is missing from the list', () => {
    expect(hintList(['Zebra moths fly at dusk.', '', 'A hash map finds the partner.'], 3)).toEqual([
      { label: 'A hash map finds the partner.', hint: 3 },
      { label: 'Zebra moths fly at dusk.', hint: 1 },
    ]);
  });
});

describe('problemSlug', () => {
  // The addresses the extension writes end with a slash (`problemUrl`, src/leetcodeCrawler.ts); one written by hand in a docstring's `URL:` line may not
  it.each([
    ['https://leetcode.com/problems/two-sum/', 'two-sum'],
    ['https://leetcode.com/problems/two-sum', 'two-sum'],
    ['http://leetcode.com/problems/pascals-triangle/', 'pascals-triangle'],
    ['https://leetcode.com/problems/two-sum/description/', 'two-sum'],
    ['https://leetcode.com/problems/two-sum?slugs=1#content', 'two-sum'],
    ['https://leetcode.com/problems/two-sum#content', 'two-sum'],
    // The host is not looked at
    ['https://leetcode.cn/problems/two-sum/', 'two-sum'],
    // BACKLOG P2-83. A path may stand before `problems/`: the address of a problem's page in a contest, written by hand in a docstring's
    // `URL:` line — no file the extension writes holds one. Up to P2-83 the slug was read only right after the host, and this gave none
    ['https://leetcode.com/contest/weekly-contest-121/problems/string-without-aaa-or-bbb/', 'string-without-aaa-or-bbb'],
    // An empty part before is a path too
    ['https://leetcode.com//problems/two-sum/', 'two-sum'],
    // Of the `problems/` of a path the last one with text after it is read. No address of LeetCode's holds it more than once: the rows hold
    // which of them is taken — of the first row, no path read first would give `a` and a prefix as short as possible `b`
    ['https://leetcode.com/problems/a/problems/b/problems/two-sum/', 'two-sum'],
    ['https://leetcode.com/problems/two-sum/problems/', 'two-sum'],
    // The text after a `?` or a `#` is no path: a `problems/` in it is not looked for
    ['https://leetcode.com/problems/two-sum/?next=/problems/pascals-triangle', 'two-sum'],
    ['https://leetcode.com/problems/two-sum#/problems/pascals-triangle', 'two-sum'],
  ])('reads the slug of %s', (url, slug) => {
    expect(problemSlug(url)).toBe(slug);
  });

  it.each([
    ['https://leetcode.com/'],
    ['https://leetcode.com/problemset/'],
    ['https://leetcode.com/problems/'],
    ['https://leetcode.com/problems//'],
    // `problems/` with nothing after it names no problem, with a path before it as without one
    ['https://leetcode.com/contest/weekly-contest-121/problems/'],
    ['https://leetcode.com/contest/weekly-contest-121/'],
    ['https://leetcode.com/?next=/problems/two-sum'],
    ['ftp://leetcode.com/problems/two-sum/'],
    // The scheme as `docstringUrl` reads it, in lower case
    ['HTTPS://leetcode.com/problems/two-sum/'],
    ['see https://leetcode.com/problems/two-sum/'],
    ['two-sum'],
    [undefined],
  ])('gives none for %s', (url) => {
    expect(problemSlug(url)).toBeUndefined();
  });
});
