import { describe, expect, it } from 'vitest';
import { documentLines, Insertion, insertion, InsertPosition, insertPosition } from '../../insertPosition';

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
