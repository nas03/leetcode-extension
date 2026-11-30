// The value of an example as LeetCode writes it (BACKLOG P1-11a): `[2,7,11,15]`, `"abcabcbb"`, `null`, `[1,null,2,3]`, a list among lists. `parseLiteral` reads it
// into a tree and `pythonLiteral` writes the same value as Python writes it. LeetCode states each argument of an example as such a text in `exampleTestcases`, and
// its expected output in an `Output:` line of the description; the script that runs a solution on its examples is written from both (BACKLOG P1-11c, P1-11d).
// Pure: no I/O, no `vscode` import, so that vitest reads it.

/**
 * A value as LeetCode writes it in an example. Nothing is what a missing node of a tree or of a linked list is written as (`[1,null,2,3]`). A number is kept by
 * the text LeetCode wrote it in, which Python reads as it is: `2.00000` stays a float where `2` would be an integer, and every digit of an integer past 2^53
 * stays, where JavaScript's number loses them. A string stands without its quotes, its escapes read.
 */
export type Literal =
  | { readonly kind: 'null' }
  | { readonly kind: 'boolean'; readonly value: boolean }
  | { readonly kind: 'number'; readonly text: string }
  | { readonly kind: 'string'; readonly value: string }
  | { readonly kind: 'list'; readonly items: readonly Literal[] };

/** The whitespace around the values of a literal: what JSON reads as such — spaces, tabs, line breaks. No other character is one. */
const WHITESPACE = /[ \t\r\n]+/y;

/**
 * A number as LeetCode writes it and Python reads it: a sign; digits with no leading zero — Python refuses `01`, and `00`, which it takes, is no number LeetCode
 * writes —; a fraction; an exponent. The digits alone are not optional.
 */
const NUMBER = /[+-]?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;

/** A string as LeetCode writes it: in double quotes, any character but the quote and the backslash, and the escapes of JSON. */
const STRING = /"(?:[^"\\]|\\["\\/bfnrt]|\\u[0-9a-fA-F]{4})*"/y;

/** What the escape of one character stands for, by that character. */
const ESCAPES: Readonly<Record<string, string>> = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };

/** `null`, `true` and `false`: the values LeetCode writes as a word. */
const WORDS: readonly (readonly [string, Literal])[] = [['null', { kind: 'null' }], ['true', { kind: 'boolean', value: true }], ['false', { kind: 'boolean', value: false }]];

/** The most lists one inside another that a literal holds. The reader recurses on every level; LeetCode's literals go two or three deep (`List<List<Integer>>` is two), as remembered. */
const MAX_DEPTH = 16;

/** A value as it stands in a text, and where it ends. */
interface Reading {
  literal: Literal;
  end: number;
}

/** What `pattern` reads at `at` of `text` — it is sticky, so it reads there and nowhere else —; `undefined` when it reads nothing. */
function matched(pattern: RegExp, text: string, at: number): string | undefined {
  pattern.lastIndex = at;
  return pattern.exec(text)?.[0];
}

/** `at`, past the whitespace that stands there. */
function pastWhitespace(text: string, at: number): number {
  return at + (matched(WHITESPACE, text, at)?.length ?? 0);
}

/** What stands between the quotes of a string as LeetCode writes it: each escape read as JSON reads it. */
function unescaped(quoted: string): string {
  return quoted.slice(1, -1).replace(/\\(u[0-9a-fA-F]{4}|.)/g, (_escape, what: string) =>
    what[0] === 'u' ? String.fromCharCode(parseInt(what.slice(1), 16)) : ESCAPES[what]);
}

/**
 * The value that starts at `at` of `text`, past any whitespace, and where it ends: a word of `WORDS`, a number, a string or a list — unless that would stand deeper
 * than `MAX_DEPTH` lists. `undefined` when none does. `depth` is how many lists the value stands in.
 */
function valueAt(text: string, at: number, depth: number): Reading | undefined {
  at = pastWhitespace(text, at);
  const word = WORDS.find(([written]) => text.startsWith(written, at));
  if (word !== undefined) {
    return { literal: word[1], end: at + word[0].length };
  }
  const digits = matched(NUMBER, text, at);
  if (digits !== undefined) {
    return { literal: { kind: 'number', text: digits }, end: at + digits.length };
  }
  const quoted = matched(STRING, text, at);
  if (quoted !== undefined) {
    return { literal: { kind: 'string', value: unescaped(quoted) }, end: at + quoted.length };
  }
  return text[at] === '[' && depth < MAX_DEPTH ? listAt(text, at + 1, depth + 1) : undefined;
}

/** The list whose `[` ends at `at`, and where it ends: values separated by commas, closed by `]`. `undefined` when no list follows. `depth` is how many lists it stands in, its own counted. */
function listAt(text: string, at: number, depth: number): Reading | undefined {
  const items: Literal[] = [];
  let end = pastWhitespace(text, at);
  if (text[end] === ']') {
    return { literal: { kind: 'list', items }, end: end + 1 };
  }
  for (;;) {
    const item = valueAt(text, end, depth);
    if (item === undefined) {
      return undefined;
    }
    items.push(item.literal);
    // After a value come the closing bracket, or a comma and the next value — which the next turn reads, so a comma before the bracket is refused
    end = pastWhitespace(text, item.end);
    if (text[end] === ']') {
      return { literal: { kind: 'list', items }, end: end + 1 };
    }
    if (text[end] !== ',') {
      return undefined;
    }
    end++;
  }
}

/**
 * The value `text` holds as LeetCode writes it in an example (a `Literal`), or `undefined` unless the whole of `text` is one value. A value is `null`, `true` or
 * `false`; a number; a string in double quotes, with the escapes of JSON; or a list of values between `[` and `]`, nested at most `MAX_DEPTH` lists deep, a comma
 * between two and none after the last. Spaces, tabs and line breaks may stand around a value. Anything else is no value: a string in single quotes, an escape JSON
 * does not have, a second value, text after the one, a list nested deeper.
 */
export function parseLiteral(text: string): Literal | undefined {
  const value = valueAt(text, 0, 0);
  return value !== undefined && pastWhitespace(text, value.end) === text.length ? value.literal : undefined;
}

/**
 * The same value as Python writes it: `None`, `True`, `False`; a number by the text LeetCode wrote it in; a string in double quotes, escaped as Python escapes
 * it — `\"` and `\\`, the short escapes `\n`, `\t`, `\r`, `\b` and `\f`, a control character below a space by the four digits of its code, and every other
 * character as it is —; a list as `[a, b]`, an empty one as `[]`. `JSON.stringify` writes a string: every escape it writes is one Python reads to the same
 * character.
 */
export function pythonLiteral(literal: Literal): string {
  switch (literal.kind) {
    case 'null':
      return 'None';
    case 'boolean':
      return literal.value ? 'True' : 'False';
    case 'number':
      return literal.text;
    case 'string':
      return JSON.stringify(literal.value);
    case 'list':
      return `[${literal.items.map(pythonLiteral).join(', ')}]`;
  }
}
