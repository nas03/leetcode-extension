import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it } from 'vitest';
import * as ts from 'typescript';
import { htmlToText } from '../../../text/html';
import { Literal, parseLiteral, pythonLiteral } from '../../../text/literal';

// BACKLOG P1-11a, the first slice of "LeetCode: Run Examples": the value of an example as LeetCode writes it — `[2,7,11,15]`, `"abcabcbb"`, `null`,
// `[1,null,2,3]` — read into a tree (`parseLiteral`), and written back as Python writes it (`pythonLiteral`). LeetCode states each argument of an example as such
// a text in `exampleTestcases`, and its expected output in an `Output:` line of the description; the script that runs a solution is written from both (BACKLOG
// P1-11c, P1-11d). The values here are LeetCode's where a capture under src/test/unit/responses/ states one, and else as remembered: no capture states a
// boolean or an escape. That the texts `pythonLiteral` writes are Python's is read here from Python's reference alone; a real `python3` reads them in
// pythonReads.test.ts (BACKLOG P2-87).
// The captures read here by name, each by its source as CLAUDE.md's "Network" convention asks (BACKLOG P2-299, P2-398): every one a human's,
// made on 2026-11-30 with capture.mjs of .claude/loop/live-capture/, unauthenticated, and copied byte for byte — live-add-two-numbers.json,
// live-binary-tree-maximum-path-sum.json, live-merge-k-sorted-lists.json, live-minimum-window-substring.json, live-number-of-1-bits.json,
// live-reverse-bits.json, live-two-sum.json, live-find-median-from-data-stream.json and live-lru-cache.json; what they hold is in BACKLOG P2-62's record

const none: Literal = { kind: 'null' };
const yes: Literal = { kind: 'boolean', value: true };
const no: Literal = { kind: 'boolean', value: false };
const number = (text: string): Literal => ({ kind: 'number', text });
const string = (value: string): Literal => ({ kind: 'string', value });
const list = (...items: Literal[]): Literal => ({ kind: 'list', items });

/** The escape of `what` as LeetCode writes it: a backslash and it. Written from its pieces, so that an escape of a character is not read as that character here. */
const escaped = (what: string): string => `\\${what}`;

/** What `pythonLiteral` writes for the value LeetCode writes as `text`; the spec it is called in fails when `text` is no literal. */
function python(text: string): string {
  const literal = parseLiteral(text);
  expect(literal, text).toBeDefined();
  return literal === undefined ? '' : pythonLiteral(literal);
}

/** The captured description `capture`, as `htmlToText` writes it with the examples kept, by lines. */
function descriptionLines(capture: string): string[] {
  const { data } = JSON.parse(readFileSync(resolve(__dirname, '..', 'responses', capture), 'utf8')) as { data: { question: { content: string } } };
  return htmlToText(data.question.content, { keepExamples: true }).split('\n');
}

/** What follows `Output:` on each line that starts with it, in the captured description `capture`. */
function outputTexts(capture: string): string[] {
  return descriptionLines(capture)
    .filter(line => /^\s*Output:/.test(line))
    .map(line => line.replace(/^\s*Output:/, '').trim());
}

describe('parseLiteral', () => {
  it.each([
    ['null', none],
    ['true', yes],
    ['false', no],
    ['9', number('9')],
    ['-123', number('-123')],
    ['0', number('0')],
    ['2.00000', number('2.00000')],
    ['1e-7', number('1e-7')],
    ['-2147483648', number('-2147483648')],
    ['"abcabcbb"', string('abcabcbb')],
    ['""', string('')],
    ['"   -42"', string('   -42')],
    ['"4193 with words"', string('4193 with words')],
    ['[]', list()],
  ])('reads %s as one value', (text, literal) => {
    expect(parseLiteral(text)).toEqual(literal);
  });

  it('keeps a number by its text, where the number JavaScript makes of it differs: a float by its zeros, an integer past 2^53 by its digits', () => {
    // Claims about JavaScript, without which the rest would say nothing: a spec that kept the number would pass as well
    expect(JSON.parse('2.00000')).toBe(2);
    expect(JSON.parse('9007199254740993')).toBe(9007199254740992);

    expect(parseLiteral('2.00000')).toEqual(number('2.00000'));
    expect(parseLiteral('9007199254740993')).toEqual(number('9007199254740993'));
  });

  it('reads a list of values, among them nothing, a list, and an empty list', () => {
    // Add Two Numbers' first input, the input of a tree, Merge k Sorted Lists' first input, two rows of a Sudoku board
    expect(parseLiteral('[2,4,3]')).toEqual(list(number('2'), number('4'), number('3')));
    expect(parseLiteral('[-10,9,20,null,null,15,7]')).toEqual(list(number('-10'), number('9'), number('20'), none, none, number('15'), number('7')));
    expect(parseLiteral('[[1,4,5],[1,3,4],[2,6]]')).toEqual(list(list(number('1'), number('4'), number('5')), list(number('1'), number('3'), number('4')), list(number('2'), number('6'))));
    expect(parseLiteral('[["5","3","."],["6",".","1"]]')).toEqual(list(list(string('5'), string('3'), string('.')), list(string('6'), string('.'), string('1'))));
    expect(parseLiteral('[[],[[]]]')).toEqual(list(list(), list(list())));
  });

  it('lets spaces, tabs and line breaks stand around a value, and around the values of a list', () => {
    expect(parseLiteral(' 9\n')).toEqual(number('9'));
    expect(parseLiteral('[ 2,\t7,\r\n 11 , 15\t]')).toEqual(list(number('2'), number('7'), number('11'), number('15')));
  });

  it('reads a list nested 16 deep, the most it reads: the reader recurses on every level, and one deeper is no literal', () => {
    // Claims about the fixture: a list of a list, and nothing else, with a bracket for each level
    const nested = (depth: number): string => `${'['.repeat(depth)}${']'.repeat(depth)}`;
    expect(nested(16)).toHaveLength(32);
    expect(parseLiteral(nested(2))).toEqual(list(list()));

    expect(parseLiteral(nested(16))).toBeDefined();
    expect(parseLiteral(nested(17))).toBeUndefined();
    expect(parseLiteral(`[1, ${nested(16)}]`)).toBeUndefined();
  });

  it.each([
    // The escape as LeetCode writes it, and the character it stands for
    ['"a\\"b"', 'a"b'],
    ['"a\\\\b"', 'a\\b'],
    // JSON's escape for the slash, which Python does not have: read here, so that Python is given the character
    ['"a\\/b"', 'a/b'],
    ['"\\b\\f\\n\\r\\t"', '\b\f\n\r\t'],
    // The input of Longest Absolute File Path
    ['"dir\\n\\tsubdir1\\n\\tsubdir2\\n\\t\\tfile.ext"', 'dir\n\tsubdir1\n\tsubdir2\n\t\tfile.ext'],
    ['"' + escaped('u0041') + escaped('u00e9') + '"', 'A' + String.fromCharCode(0xe9)],
    ['"中文"', '中文'],
  ])('reads the escapes of %s as JSON reads them', (text, value) => {
    expect(parseLiteral(text)).toEqual(string(value));
  });

  it('reads the two escapes of a surrogate as the one character outside the Basic Multilingual Plane that they write', () => {
    const text = `"${escaped('ud83d')}${escaped('ude00')}"`;
    const face = String.fromCodePoint(0x1F600);
    // Claims about the fixture: the escapes stand in the text, and the character is of two units of UTF-16
    expect(text).toHaveLength(14);
    expect(face).toHaveLength(2);

    expect(parseLiteral(text)).toEqual(string(face));
  });

  it('reads an escaped backslash before a `u` and four hex digits as a backslash and then text: no escape', () => {
    const written = '\\' + 'u0041';
    expect(written).toHaveLength(6);
    // The text holds a quote, the escaped backslash, the four digits and the quote
    const text = `"${escaped('\\')}u0041"`;
    expect(text).toHaveLength(9);

    expect(parseLiteral(text)).toEqual(string(written));
  });

  // The descriptions captured on 2026-11-30 (src/test/unit/responses/). As `htmlToText` writes them with their examples kept, a problem states an output in three
  // shapes: in a code block, indented — `    Output: [7,0,8]` —; in a paragraph, as a code span, which the conversion sets in single quotes — `Output: '[0,1]'`, Two
  // Sum's —; in a paragraph, as a span of LeetCode's own, left as it is — `Output: 3`. The quotes are the conversion's and not LeetCode's: the command that reads
  // them takes them off before it parses (BACKLOG P1-11c).
  it.each([
    ['live-add-two-numbers.json', ['[7,0,8]', '[0]', '[8,9,9,9,0,0,0,1]']],
    ['live-binary-tree-maximum-path-sum.json', ['6', '42']],
    ['live-merge-k-sorted-lists.json', ['[1,1,2,3,4,4,5,6]', '[]', '[]']],
    ['live-minimum-window-substring.json', ['"BANC"', '"a"', '""']],
    ['live-number-of-1-bits.json', ['3', '1', '30']],
    ['live-reverse-bits.json', ['964176192', '1073741822']],
    ['live-two-sum.json', ["'[0,1]'", "'[1,2]'", "'[0,1]'"]],
  ])('reads every value the captured description in %s states as an output', (capture, stated) => {
    expect(outputTexts(capture)).toEqual(stated);
    for (const value of stated) {
      expect(parseLiteral(value.replace(/^'(.*)'$/, '$1')), value).toBeDefined();
    }
  });

  // A design problem states no `Output:` line: a code block holds a line `Output` alone and, under it, a list with what each call returns — nothing for a call
  // that returns nothing
  it.each([
    ['live-find-median-from-data-stream.json', '[null, null, null, 1.5, null, 2.0]', list(none, none, none, number('1.5'), none, number('2.0'))],
    ['live-lru-cache.json', '[null, null, null, 1, null, -1, null, -1, 3, 4]', list(none, none, none, number('1'), none, number('-1'), none, number('-1'), number('3'), number('4'))],
  ])('reads the output the captured description of the design problem in %s states under a line Output', (capture, stated, literal) => {
    const lines = descriptionLines(capture);
    expect(lines[lines.findIndex(line => line.trim() === 'Output') + 1].trim()).toBe(stated);
    expect(parseLiteral(stated)).toEqual(literal);
  });

  it.each([
    // Nothing, or a bracket alone
    [''],
    [' '],
    ['['],
    [','],
    // What JavaScript or Python writes for a value, and LeetCode does not
    ['undefined'],
    ['None'],
    ['NaN'],
    ['Infinity'],
    ['NULL'],
    ['True'],
    // A string in single quotes — how a docstring marks a code span, and no literal of LeetCode's —, a tuple, an object
    ["'abc'"],
    ['()'],
    ['{"a": 1}'],
    // An integer with a leading zero: `01` and `-01`, which Python refuses, and `00`, which Python takes but LeetCode does not write
    ['01'],
    ['00'],
    ['-01'],
    ['[1, 007]'],
    // A no-break space between two values: of the whitespace of a literal JSON reads four characters, and this is none of them
    ['[1,' + String.fromCharCode(0xa0) + '2]'],
    // A string that is not one of LeetCode's: unterminated, or with an escape JSON does not have
    ['"abc'],
    ['"abc\\"'],
    ['"a\\x41"'],
    ["\"a\\'\""],
    ['"a' + escaped('u00g0') + '"'],
    ['"a' + escaped('u004') + '"'],
    // A second value, or text after the one
    ['nullx'],
    ['truex'],
    ['1x'],
    ['1 2'],
    ['"a" "b"'],
    ['[1] 2'],
    ['[0,1] Explanation: because nums[0] + nums[1] == 9'],
    // A list without its commas, with one too many, without its closing bracket, or with a value missing
    ['[1 2]'],
    ['[1,,2]'],
    ['[,1]'],
    ['[1,]'],
    ['[1'],
    ['1]'],
    ['[1]]'],
  ])('gives undefined for %j: not one value as LeetCode writes it', (text) => {
    expect(parseLiteral(text)).toBeUndefined();
  });
});

describe('pythonLiteral', () => {
  it.each([
    [none, 'None'],
    [yes, 'True'],
    [no, 'False'],
    // A float stays a float and an integer an integer: the text is LeetCode's
    [number('2.00000'), '2.00000'],
    [string('abc'), '"abc"'],
    [string(''), '""'],
    [list(), '[]'],
    [list(number('1'), none, string('a')), '[1, None, "a"]'],
    [list(list(number('1'), number('4'), number('5')), list(number('2'), number('6'))), '[[1, 4, 5], [2, 6]]'],
  ])('writes %j as %s', (literal, text) => {
    expect(pythonLiteral(literal)).toBe(text);
  });

  it.each([
    ['a character outside ASCII, as it is', 'caf' + String.fromCharCode(0xe9) + ' ' + String.fromCodePoint(0x1F600), '"caf' + String.fromCharCode(0xe9) + ' ' + String.fromCodePoint(0x1F600) + '"'],
    ['the quote and the backslash, escaped', '"\\', '"' + '\\"' + '\\\\' + '"'],
    ['the line break, the tab, the return, the backspace and the form feed, by their escapes', '\n\t\r\b\f', '"\\n\\t\\r\\b\\f"'],
    ['a control character below a space, which has no short escape, by its code', String.fromCharCode(0x1), `"${escaped('u0001')}"`],
    // The one control character of ASCII above a space: written as it is
    ['the delete character, as it is', String.fromCharCode(0x7f), `"${String.fromCharCode(0x7f)}"`],
  ])('writes a string as Python writes %s', (_kind, value, text) => {
    expect(pythonLiteral(string(value))).toBe(text);
  });

  it.each([
    ['[2,7,11,15]', '[2, 7, 11, 15]'],
    ['9', '9'],
    ['"abcabcbb"', '"abcabcbb"'],
    ['[1,null,2,3]', '[1, None, 2, 3]'],
    ['[[1,4,5],[1,3,4],[2,6]]', '[[1, 4, 5], [1, 3, 4], [2, 6]]'],
    ['[null,null,null,null,-3,null,0,-2]', '[None, None, None, None, -3, None, 0, -2]'],
    ['2.00000', '2.00000'],
  ])('writes %s, as LeetCode states an argument or an output, as %s', (leetcode, text) => {
    expect(python(leetcode)).toBe(text);
  });

  it('writes a string of LeetCode as the string Python writes for the same value', () => {
    // Texts that are LeetCode's and Python's alike: escape for escape the same
    for (const text of ['"dir\\n\\tsubdir1\\n\\t\\tfile.ext"', '"a\\"b"', '"a\\\\b"', '"A' + String.fromCharCode(0xe9) + '"']) {
      expect(python(text)).toBe(text);
    }
    // Read, and written as what they stand for: the escape of the slash, and an escape by a character's code
    expect(python('"a\\/b"')).toBe('"a/b"');
    expect(python(`"${escaped('u0041')}bc"`)).toBe('"Abc"');
  });
});

// A pattern with `g` or `y` keeps a cursor, its `lastIndex`. Kept at a module's level it is state of the module's copy — the bundle holds a copy of
// every module (CLAUDE.md, Gotchas) —, written through at every use. So every pattern that keeps a cursor is made where it is read: in
// `src/text/examples.ts` since P2-383 and in this module since P2-395: its three stood at the module's level, their cursor set through the
// parameter of `matched`. The reading here holds the two modules to it, and no other: seven more patterns with a cursor stand at their modules'
// levels in `src/text` [executed 2026-12-05: this reading over the 32 sources of `src/` outside `src/test`, by a throwaway since removed] —
// `TOKEN` of `src/text/runnable.ts` (`gy`), read through `matchAll`, which reads a pattern it makes from `TOKEN`'s cursor, and `ANY_ITEM` of
// `src/text/exampleCases.ts` (`g`) and five of `src/text/html.ts` (`DROPPED_CONTROLS`, `INVISIBLE`, `SPACE_LIKE`, `LINE_SEPARATOR`, `CODE_TAG`),
// each read through `replace` alone [read: `git grep -n lastIndex -- src` names no write of theirs; what the two built-ins do to a cursor was read
// from ECMAScript's `RegExp.prototype[@@matchAll]` and `[@@replace]`, as remembered, not run]. Whether they follow the rule is BACKLOG P2-460's.
describe('the module of the literal (BACKLOG P2-395)', () => {
  /** What the reading says of a pattern constructed where its flags are not written out: it may keep a cursor. */
  const UNREAD = 'unread';

  /** Whether `node` makes a regular expression: a literal, or a `RegExp` it constructs by that name, by `new` or without it; one constructed under another name, behind a property access or a parenthesis is not read. */
  function makesPattern(node: ts.Node): node is ts.RegularExpressionLiteral | ts.NewExpression | ts.CallExpression {
    return ts.isRegularExpressionLiteral(node)
      || ((ts.isNewExpression(node) || ts.isCallExpression(node)) && ts.isIdentifier(node.expression) && node.expression.text === 'RegExp');
  }

  /** The flags a constructed pattern is given: as its second argument writes them out; none where a string is its only argument; `UNREAD` elsewhere. */
  function flagsWritten(given: ts.NodeArray<ts.Expression> | undefined): string {
    const [source, flags] = given ?? [];
    if (flags !== undefined) {
      return ts.isStringLiteralLike(flags) ? flags.text : UNREAD;
    }
    return source !== undefined && (ts.isStringLiteralLike(source) || ts.isTemplateExpression(source)) ? '' : UNREAD;
  }

  /**
   * The flags of every pattern `text` makes at its module's level that keeps a cursor or may: of a regular expression literal, its flags where `g` or
   * `y` is among them; of a `RegExp` constructed there, as `flagsWritten` reads them, where `g` or `y` is among them and where they are `UNREAD`.
   * A pattern made inside a function — a declaration, an expression, an arrow function, a method or a constructor — is made where that function
   * is called, a new one each time, and is not at the module's level; whatever else stands there, a static block of a class among it, is read as
   * at it. Not read: a pattern that a function called at the module's level makes once — one a closure keeps, or one handed to a top-level
   * `const` —, and a `RegExp` constructed under another name, behind a property access or a parenthesis.
   */
  function cursorsAtModuleLevel(text: string): string[] {
    const kept: string[] = [];
    const visit = (node: ts.Node): void => {
      if (makesPattern(node)) {
        const flags = ts.isRegularExpressionLiteral(node) ? node.text.slice(node.text.lastIndexOf('/') + 1) : flagsWritten(node.arguments);
        if (flags.includes('g') || flags.includes('y') || flags === UNREAD) {
          kept.push(flags);
        }
      }
      if (!ts.isFunctionLike(node)) {
        ts.forEachChild(node, visit);
      }
    };
    visit(ts.createSourceFile('module.ts', text, ts.ScriptTarget.Latest, true));
    return kept;
  }

  // What the reading reads, on text of its own
  it.each([
    // A literal at the module's level: by each flag that keeps a cursor, beside another, and with a flag that keeps none
    ['const TAGS = /<p>/g;', ['g']],
    ['const HERE = /x(?=y)/y;', ['y']],
    ['const TAGS = /<p>/igy;', ['igy']],
    ['const HEADING = /^examples?\\s*\\d*/i;', []],
    // Under a declaration at the module's level, in braces, in brackets, in a block, and in the field of a class
    ['const PATTERNS = { tags: /<p>/g, here: /x/y };', ['g', 'y']],
    ['const PATTERNS = [/<p>/g, /^x$/im];', ['g']],
    ['{ const TAGS = /<p>/g; }', ['g']],
    ['class Reader { static tags = /<p>/g; }', ['g']],
    // In a function, a function expression, an arrow function or a method: made where it is read. In the static block of a class: at the module's level
    ['function list(html) { const tags = /<p>/g; return tags.exec(html); }', []],
    ['const make = function () { return /<p>/g; };', []],
    ['export const make = (): RegExp => /<p>/g;', []],
    ['class Reader { read(html) { return /<p>/g.exec(html); } }', []],
    ['class Reader { static tags: RegExp; static { Reader.tags = /<p>/g; } }', ['g']],
    // Not read: a pattern that a function called at the module's level makes once — one a closure keeps, or one handed to a top-level const —;
    // and a `RegExp` under another name, behind a property access or a parenthesis
    ['const read = (() => { const tags = /<p>/g; return (html) => tags.exec(html); })();', []],
    ['const number = (): RegExp => /[0-9]+/y; const NUMBER = number();', []],
    ['const R = RegExp; const TAGS = new R("<p>", "g");', []],
    ['const TAGS = globalThis.RegExp("<p>", "g");', []],
    ['const TAGS = new (RegExp)("<p>", "g");', []],
    // Constructed, by `new` and without it: with its flags written out, with a flag that keeps none, with a string for its only argument
    ["const TAGS = new RegExp('<p>', 'g');", ['g']],
    ['const TAGS = RegExp(source, "gi");', ['gi']],
    ["const TAGS = new RegExp(String.raw`<p>`, 'i');", []],
    ['const LINE = new RegExp(`^${mark}\\d+$`);', []],
    // Constructed where its flags are not written out, and where none is given and the source is no string
    ['const TAGS = new RegExp(source, flags);', [UNREAD]],
    ["const TAGS = new RegExp(source, 'g' + more);", [UNREAD]],
    ['const COPY = RegExp(other);', [UNREAD]],
  ])("%s keeps at its module's level %j", (text, kept) => {
    expect(cursorsAtModuleLevel(text)).toEqual(kept);
  });

  it.each([
    ['src/text/literal.ts'],
    ['src/text/examples.ts'],
  ])("makes every pattern of %s that keeps a cursor where it is read: none is at the module's level", (file) => {
    const kept = cursorsAtModuleLevel(readFileSync(resolve(__dirname, '..', '..', '..', '..', file), 'utf8'));
    expect(kept, `${file}: ${kept.join(', ')} at its module's level`).toEqual([]);
  });
});
