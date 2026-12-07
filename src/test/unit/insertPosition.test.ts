import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it } from 'vitest';
import { documentLines, Insertion, insertion, InsertPosition, insertPosition, lineAfter } from '../../insertPosition';

// BACKLOG P1-4a. Where a fetched problem goes into a document: the rule of the setting `leetcode.insertPosition`, pure. What the
// seam makes of it on a real editor — the cursor read when the problem is inserted, a selection, a document with CRLF line endings,
// the setting as VS Code holds it — is in src/test/suite/fetchAndInsert.test.ts; what package.json contributes and where the README
// documents the setting, in src/test/unit/settings.test.ts.

/** A cursor: a line and a character, as `vscode.Position` has them. */
const cursor = (line: number, character: number) => ({ line, character });

/** A place in a document, as `insertion` is to resolve with it. */
const place = (line: number, character: number, lineBreakBefore = false): Insertion => ({ line, character, lineBreakBefore });

describe('the setting leetcode.insertPosition, read as a position', () => {
  // The settings editor offers a drop-down and starts from the default. A value typed by hand that the setting does not offer —
  // another case, another type — names no other place: the problem goes in as by default, and nothing is reported
  it.each([
    ['the default', 'top', 'top'],
    ['cursor', 'cursor', 'cursor'],
    ['no value', undefined, 'top'],
    ['the default in another case', 'Top', 'top'],
    ['cursor in another case', 'Cursor', 'top'],
    ['cursor in capitals', 'CURSOR', 'top'],
    ['an empty string', '', 'top'],
    ['a boolean', true, 'top'],
    ['a number', 0, 'top'],
    ['null', null, 'top'],
    ['an array', ['cursor'], 'top'],
    ['an object', {}, 'top'],
  ] as const)('reads %s (%j) as %s', (_, setting, position) => {
    expect(insertPosition(setting)).toBe(position);
  });
});

describe('where the problem goes in a document', () => {
  // A document is its lines. The last is empty when the document ends with a line break, as splitting a text into lines leaves it:
  // "below the last line" is then a place the document has, and otherwise it is made — the text starts on a new line (`lineBreakBefore`)
  const PLACES: [caseName: string, position: InsertPosition, lines: string[], cursor: { line: number; character: number }, expected: Insertion][] = [
    ['above the first line, wherever the cursor is', 'top', ['a', 'b', 'c'], cursor(2, 1), place(0, 0)],
    ["above the cursor's line: the cursor is at that line's start", 'cursor', ['a', 'b', 'c'], cursor(1, 0), place(1, 0)],
    ["below the cursor's line: the cursor is further in it", 'cursor', ['a', 'b', 'c'], cursor(1, 2), place(2, 0)],
    ['above the first line: the cursor is at the start of it', 'cursor', ['a', 'b', 'c'], cursor(0, 0), place(0, 0)],
    ["below the first line: the cursor is further in it", 'cursor', ['a', 'b', 'c'], cursor(0, 1), place(1, 0)],
    ['above an empty last line: the cursor is at the start of it', 'cursor', ['a', 'b', ''], cursor(2, 0), place(2, 0)],
    ['above an empty last line: the cursor is at the end of the line before it', 'cursor', ['a', 'b', ''], cursor(1, 1), place(2, 0)],
    ["below the last line, on a new line: the cursor is at that line's end, and the document ends with no line break", 'cursor', ['a', 'b'], cursor(1, 1), place(1, 1, true)],
    ['below the last line, on a new line: the cursor is in the middle of it', 'cursor', ['abc'], cursor(0, 1), place(0, 3, true)],
    // A character outside the BMP is two units to VS Code's character, as to a string's length: the line ends after both. (Such a
    // character is made from its code point: `fromCharCode` would keep its low 16 bits and give another)
    ['below the last line, on a new line: the cursor is before a character outside the BMP, and the line ends after its two units', 'cursor', ['a', 'ab' + String.fromCodePoint(0x1F600)], cursor(1, 2), place(1, 4, true)],
    ['at the top of an empty document: the cursor is at its start', 'cursor', [''], cursor(0, 0), place(0, 0)],
  ];

  it.each(PLACES)('%s', (_, position, lines, at, expected) => {
    expect(insertion(position, lines, at)).toEqual(expected);
  });

  // The lines are read, not counted: a line's length is what its end is, whatever stands in it
  it('ends the last line where its text ends, whatever the line holds', () => {
    expect(insertion('cursor', ['a', '  b  '], cursor(1, 1))).toEqual(place(1, 5, true));
    expect(insertion('cursor', ['a', '...'], cursor(1, 3))).toEqual(place(1, 3, true));
  });
});

// BACKLOG P2-15. At `top` the text goes below a shebang and an encoding declaration the document starts with: a kernel reads a shebang on
// the first line alone, and Python an encoding declaration on the first or the second line alone — on the second where the first is blank
// or a comment [executed 2026-12-07, Python 3, a file of Latin-1 bytes: run with the declaration under a blank line and under a comment,
// refused under `x=1`]. Below them the docstring is the first statement still, as Python lets comments stand above it
describe('at top, below a shebang and an encoding declaration the document starts with', () => {
  const CODING = '# -*- coding: latin-1 -*-';
  it.each([
    ['a shebang alone', ['#!/usr/bin/env python3', 'x = 1', ''], place(1, 0)],
    ['an encoding declaration alone', [CODING, 'x = 1', ''], place(1, 0)],
    ['the shorter form of the declaration', ['# coding=utf-8', 'x = 1'], place(1, 0)],
    ['the declaration indented, as Python reads it', ['  # vim: set fileencoding=utf-8 :', 'x = 1'], place(1, 0)],
    ['a shebang and an encoding declaration', ['#!/usr/bin/env python3', CODING, 'x = 1', ''], place(2, 0)],
    ['a comment and an encoding declaration under it', ['# a comment', CODING, 'x = 1'], place(2, 0)],
    ['a blank line and an encoding declaration under it', ['', CODING, 'x = 1'], place(2, 0)],
    ['a shebang, a comment under it and a declaration on the third line, which Python does not read', ['#!/bin/sh', '# a comment', CODING], place(1, 0)],
    // A document of a shebang alone, no line break after it: the text starts on a new line, as below any last line
    ['a shebang that is the whole document, with no line break', ['#!/usr/bin/env python3'], place(0, 22, true)],
    ['a shebang and a declaration that are the whole document, with no line break', ['#!/bin/sh', CODING], place(1, CODING.length, true)],
  ] as const)('goes below %s', (_, lines, expected) => {
    expect(insertion('top', lines, cursor(0, 0))).toEqual(expected);
  });

  // What Python does not honour stays under the text, as any line does
  it.each([
    ['a declaration on the third line', ['# a comment', '# another', CODING, 'x = 1']],
    ['a declaration under code', ['x = 1', CODING]],
    ['a shebang that is not on the first line', ['', '#!/usr/bin/env python3']],
    ['a shebang indented', [' #!/usr/bin/env python3', 'x = 1']],
    ['a comment that names no encoding', ['# coding is fun', 'x = 1']],
    ['code that holds the words', ['coding = 1', 'x = 1']],
  ] as const)('goes above the first line with %s', (_, lines) => {
    expect(insertion('top', lines, cursor(0, 0))).toEqual(place(0, 0));
  });
  // A shebang alone on the first line is read once: the line under it is no shebang of the file's, however it reads
  it('takes the first line alone for a shebang', () => {
    expect(insertion('top', ['#!/bin/sh', '#!/bin/bash', 'x = 1'], cursor(0, 0))).toEqual(place(1, 0));
  });

  // At `cursor` the cursor decides, as before: a cursor at the document's start puts the text above the shebang
  it('leaves `cursor` to the cursor', () => {
    expect(insertion('cursor', ['#!/usr/bin/env python3', CODING, 'x = 1'], cursor(0, 0))).toEqual(place(0, 0));
  });
});

// What the seam gives the rule for a document's lines. A line of VS Code's is ended by each of its three line breaks: a lone CR is
// one, as CRLF and LF are. Split on LF and CRLF alone, a document with CR line breaks gives fewer lines than VS Code counts, and a
// cursor on one of the missing lines reads a line that is not there
describe('the lines of a document', () => {
  it('are ended by each of the three line breaks VS Code counts, and by nothing else', () => {
    expect(documentLines('a\r\nb\rc\nd')).toEqual(['a', 'b', 'c', 'd']);
    // The last line is empty when the text ends with a line break, and an empty text is one empty line
    expect(documentLines('a\r\n')).toEqual(['a', '']);
    expect(documentLines('')).toEqual(['']);
    // A line separator that is no line break to VS Code stays in its line
    expect(documentLines(`a${String.fromCharCode(0x2028)}b`)).toEqual([`a${String.fromCharCode(0x2028)}b`]);
  });
});

// BACKLOG P1-4b. The comments of a problem that the document holds where the text would go — which lines they are is `problemComments`'s
// (src/text/python.ts, src/test/unit/text/comments.test.ts) — are replaced: the text takes their place instead of going in above them, into
// them or under them. What the seam makes of it on a real document is the suite's.
describe('where the problem goes when the document holds its comments', () => {
  // The comments are lines 2 to 5: under them a blank line and the code
  const document = ['#!/usr/bin/env python3', '', 'r"""', 'Two Sum', 'LeetCode 1 - Difficulty: Easy', '"""', '', 'class Solution:', '    pass'];
  const comments = { start: 2, end: 5 };
  const replaced: Insertion = { line: 2, character: 0, lineBreakBefore: false, replacesThrough: 5 };

  // At `top` the text goes above the first line, and the comments are what the document starts with, wherever the cursor is
  it.each([[0, 0], [0, 19], [1, 0], [2, 6], [4, 12], [5, 3], [8, 8]] as const)('at top, the cursor at %i:%i: they are replaced', (line, character) => {
    expect(insertion('top', document, cursor(line, character), comments)).toEqual(replaced);
  });

  // At `cursor` the text goes by the cursor's line. With the cursor in the comments it would go into them, and above them right above them:
  // the comments are replaced there
  it.each([[0, 0], [0, 19], [1, 0], [2, 0], [2, 6], [3, 2], [5, 0], [5, 3]] as const)('at cursor, the cursor at %i:%i, in the comments or above them: they are replaced', (line, character) => {
    expect(insertion('cursor', document, cursor(line, character), comments)).toEqual(replaced);
  });

  // Below the comments the text goes where it would without them: a second copy, as the setting says
  it.each([
    ['on the blank line under them, at its start', 6, 0, place(6, 0)],
    ['on the blank line under them, further in it', 6, 1, place(7, 0)],
    ['in the code under them, at the start of its first line', 7, 0, place(7, 0)],
    ['in the code under them, further in it', 7, 8, place(8, 0)],
  ] as const)('at cursor, the cursor %s: where it would go without the comments', (_, line, character, expected) => {
    expect(insertion('cursor', document, cursor(line, character), comments)).toEqual(expected);
  });

  // With no comments to replace — `undefined`, as the seam passes it for another problem's, or nothing —, the place is as it was
  it('with no comments to replace, the place is as it was without them', () => {
    for (const [position, at] of [['top', cursor(8, 8)], ['cursor', cursor(3, 2)], ['cursor', cursor(8, 8)]] as const) {
      expect(insertion(position, document, at, undefined)).toEqual(insertion(position, document, at));
    }
    // What that is for a cursor at the start of a line of the comments: above that line — had they been given, they would have been replaced
    expect(insertion('cursor', document, cursor(3, 0))).toEqual(place(3, 0));
  });

  // README, Quick Start, tells the user the same: what is replaced and what stays, and where the cursor has to be at `cursor`
  it('is what the README tells the user of a problem fetched again', () => {
    const readme = readFileSync(resolve(__dirname, '..', '..', '..', 'docs', 'REFERENCE.md'), 'utf8').replace(/\r\n/g, '\n');

    // Either line break: the README is read as a reader sees it, wrapped as its editor left it
    const said = (sentence: string): RegExp => new RegExp(sentence.trim().split(/\s+/).map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'));

    expect(readme).toMatch(said(`the description is replaced, not put in twice: the code under it stays as it is, and the starter code is not written again.`));
    expect(readme).toMatch(said(`With \`leetcode.insertPosition\` set to \`cursor\`, the description is replaced when the cursor is in it or above it; below it, the problem goes in where the cursor is, as a second copy.`));
  });
});

// BACKLOG P2-90 (a human's decision, 2026-11-30): once the problem is in, the cursor stands on the line after it. Which line that is, from the
// place the text went to and the text, is `lineAfter`'s, pure. That the seam puts the cursor of the real editor there is the suite's
// (src/test/suite/fetchAndInsert.test.ts, its suite of the setting) and, with `vscode` mocked, src/test/unit/fetchAndInsert.test.ts.
describe('the line the cursor stands on once the problem is in', () => {
  /** The problem's text as the seam inserts it — as `formatProblemContent` writes it —: the description's lines, a blank line and the starter's, six lines, and a line break after the last. */
  const text = ['"""', 'Two Sum', '"""', '', 'class Solution:', '    pass', ''].join('\n');

  it.each([
    ['above the first line', place(0, 0), text, 6],
    ["above the cursor's line", place(1, 0), text, 7],
    ["below the cursor's line", place(2, 0), text, 8],
    ['below the last line of a document that ends with no line break, on a new line', place(1, 1, true), text, 8],
    ['a text of one line, ending with a line break', place(3, 0), '"""\n', 4],
  ] as const)('is the line after the problem written %s', (_, where, written, expected) => {
    expect(lineAfter(where, written)).toBe(expected);
  });

  // README, Settings, tells the user the same
  it('is where the README says the cursor stands once the problem is in', () => {
    const readme = readFileSync(resolve(__dirname, '..', '..', '..', 'docs', 'REFERENCE.md'), 'utf8').replace(/\r\n/g, '\n');

    // Either line break: the README is read as a reader sees it, wrapped as its editor left it
    const said = (sentence: string): RegExp => new RegExp(sentence.trim().split(/\s+/).map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'));

    expect(readme).toMatch(said('Once the problem is in, the cursor stands on the line after it, at its start.'));
    expect(readme).toMatch(said('When the description of the same problem is replaced instead, the extension moves no cursor: VS Code puts it.'));
  });
});
