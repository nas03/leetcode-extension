// What makes the Python the extension inserts runnable (BACKLOG P1-5). LeetCode's Python3 starter does not run as it
// is: the body of its method is a line of spaces, which Python refuses, and its annotations name `List`, `Optional` and
// the like, which exist only once `typing` is imported. Its calls are the problem's own examples (BACKLOG P1-5b):
// `exampleInputs` reads the input of each from the description, `sampleCalls` makes each a call of the starter's method.
// Pure: no I/O, no `vscode` import. The crawler's `fetchProblem` uses it when the setting `leetcode.makeRunnable` (BACKLOG
// P1-5c) is on.
import { INPUT } from './examples';

/** The import that makes the names of LeetCode's annotations exist. */
const TYPING_IMPORT = 'from typing import *';

/** The line under which a program of its own starts: Python runs it from a file, and skips it when the file is imported. */
const MAIN_GUARD = 'if __name__ == "__main__":';

/** One level of indentation, as Python's own style guide writes it. */
const INDENT = '    ';

/**
 * A line that opens a body LeetCode may leave empty: a `def` or a `class` on one line, ending with a colon. Only these
 * two: the starter has no other empty block, and a line that merely ends with a colon may be a comment's.
 */
const OPENER = /^\s*(?:def|class)\s+\w+.*:\s*$/;

/** The spaces and tabs `line` starts with. */
function indentation(line: string): string {
  return line.slice(0, line.length - line.trimStart().length);
}

/** A `class` line: its body is empty only where nothing more indented follows its blank line (BACKLOG P2-403). */
const CLASS_OPENER = /^\s*class\s/;

/**
 * Whether the body of the class whose line is `lines[at]` goes on below the blank line after it: the first line past that
 * one that is neither blank nor a comment — a comment is no body to Python — is more indented than the class line. A design
 * problem's starter puts an empty line between its class line and its first method (LRU Cache, as captured).
 */
function classGoesOn(lines: readonly string[], at: number): boolean {
  const depth = indentation(lines[at]).length;
  const next = lines.slice(at + 2).find(line => line.trim() !== '' && !line.trimStart().startsWith('#'));
  return next !== undefined && indentation(next).length > depth;
}

/** `code` with `pass` in every body LeetCode left empty: in the place of the blank line after a line that opens a body —
 * `OPENER`, a line of spaces is blank too —, four spaces deeper than that line; and after such a line that is the last of
 * `code`. A blank line after any other line stays, and so does one after a `class` line whose body goes on below it
 * (`classGoesOn`; BACKLOG P2-403). */
function withPassBodies(code: string): string {
  const lines = code.split('\n');
  const filled = lines.map((line, index) => {
    const opener = lines[index - 1];
    if (opener === undefined || !OPENER.test(opener) || line.trim() !== '') {
      return line;
    }
    return CLASS_OPENER.test(opener) && classGoesOn(lines, index - 1) ? line : `${indentation(opener)}${INDENT}pass`;
  });
  const last = lines[lines.length - 1];
  if (last !== undefined && OPENER.test(last)) {
    filled.push(`${indentation(last)}${INDENT}pass`);
  }
  return filled.join('\n');
}

/**
 * The text that stands below a problem's docstring in a file made runnable (BACKLOG P1-5a): `from typing import *`, a
 * blank line, then `code` — LeetCode's starter — with `pass` in every empty body (`withPassBodies`) and without every
 * whitespace at its end (`\s+`): the line breaks, and with them spaces and tabs — a last line of spaces goes too, unless
 * it is an empty body, which is `pass` by then —, the spaces at the end of a line of code, and every other character `\s`
 * names, a no-break space or a vertical tab among them. That is wider than the rule `formatProblemContent`
 * (`./python.ts`) writes a starter by, which leaves the line breaks at its end out and keeps a line of spaces there
 * (BACKLOG P2-66; P2-375). `calls` are statements, one per line, in the order given: with at least one, two blank lines
 * and `if __name__ == "__main__":` follow, each call indented by four spaces under it; with none, the text ends with the code.
 */
export function runnableCode(code: string, calls: readonly string[]): string {
  const filled = withPassBodies(code).replace(/\s+$/, '');
  if (calls.length === 0) {
    return `${TYPING_IMPORT}\n\n${filled}`;
  }
  return [TYPING_IMPORT, '', filled, '', '', MAIN_GUARD, ...calls.map(call => `${INDENT}${call}`)].join('\n');
}

// The calls (BACKLOG P1-5b). LeetCode states the input of an example as `Input: nums = [2,7,11,15], target = 9`: its
// names are the parameters of the starter's method, its values literals that every language reads alike. An input is
// read as tokens, so that a comma inside a string or inside brackets belongs to a value, and `null` inside a string
// stays what it is.

/** The kinds of a token, in the order of the alternatives of `TOKEN`. */
const TOKEN_KINDS = ['string', 'number', 'word', 'sign', 'space', 'other'] as const;

/** A piece of an input as LeetCode writes it: a string in double quotes with its escapes, a number with its sign, a word, one sign (`[](){},=:`), a run of spaces and tabs, or one other character. */
interface Token {
  kind: typeof TOKEN_KINDS[number];
  text: string;
}

/** One token at a time, from where each stands (`y`): the last alternative takes any one character, so none is skipped. */
const TOKEN = /("(?:[^"\\]|\\.)*")|([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)|([A-Za-z_]\w*)|([[\],=():{}])|([ \t]+)|([\s\S])/gy;

/** What Python writes for the three words LeetCode writes outside a string. */
const PYTHON_WORDS: ReadonlyMap<string, string> = new Map([['null', 'None'], ['true', 'True'], ['false', 'False']]);

/**
 * An integer with a leading zero (`00000000000000000000000000001011`, the bits of a number written to their full width). Python
 * refuses it — an integer only, not `0.5` —, so it is no literal: the file would not run. `00`, which Python takes, is
 * refused as well: LeetCode does not write it. No captured description states an input so (BACKLOG P2-62): Reverse Bits and
 * Number of 1 Bits state a decimal number and write the bits in the explanation. The rule stays: a file holding one would not run.
 */
const LEADING_ZERO_INTEGER = /^[+-]?0\d+$/;

/** `text` as its tokens, the spaces included: a value stands in the call as LeetCode wrote it. */
function tokenize(text: string): Token[] {
  return [...text.matchAll(TOKEN)].map(groups => ({ kind: TOKEN_KINDS[groups.slice(1).findIndex(group => group !== undefined)], text: groups[0] }));
}

/** Whether the token at `at` is the sign `text`. */
function isSign(tokens: Token[], at: number, text: string): boolean {
  return tokens[at]?.kind === 'sign' && tokens[at].text === text;
}

/** The first index from `from` whose token is no space. */
function skipSpaces(tokens: Token[], from: number): number {
  while (tokens[from]?.kind === 'space') {
    from++;
  }
  return from;
}

/**
 * The index after the literal that starts at `from`, or `undefined` when the tokens there are none. A literal is what
 * Python reads of LeetCode's: a number, a string in double quotes, `null`, `true` or `false`, or a list of those between
 * `[` and `]`, separated by commas. Spaces may stand around them.
 */
function valueEnd(tokens: Token[], from: number): number | undefined {
  let at = skipSpaces(tokens, from);
  const first = tokens[at];
  if (first?.kind === 'number') {
    return LEADING_ZERO_INTEGER.test(first.text) ? undefined : at + 1;
  }
  if (first?.kind === 'string' || (first?.kind === 'word' && PYTHON_WORDS.has(first.text))) {
    return at + 1;
  }
  if (!isSign(tokens, at, '[')) {
    return undefined;
  }
  at = skipSpaces(tokens, at + 1);
  if (isSign(tokens, at, ']')) {
    return at + 1;
  }
  for (;;) {
    const end = valueEnd(tokens, at);
    if (end === undefined) {
      return undefined;
    }
    at = skipSpaces(tokens, end);
    if (isSign(tokens, at, ']')) {
      return at + 1;
    }
    if (!isSign(tokens, at, ',')) {
      return undefined;
    }
    at++;
  }
}

/** The tokens of a value as Python writes them: as LeetCode wrote them, `null`, `true` and `false` as `None`, `True` and `False`. */
function asPython(tokens: Token[]): string {
  return tokens.map(token => (token.kind === 'word' ? PYTHON_WORDS.get(token.text) ?? token.text : token.text)).join('');
}

/**
 * `input` without a single quote at each end: the whole of an input in inline code, as `htmlToText` writes it — LeetCode states
 * Two Sum's examples so, in paragraphs and in no code block (BACKLOG P2-62). As it is where a quote stands at one end alone, or
 * is the whole of it.
 */
function withoutInlineCode(input: string): string {
  return input.length > 1 && input.startsWith("'") && input.endsWith("'") ? input.slice(1, -1) : input;
}

/**
 * The pieces `name = value` that `input` is made of, by name, or `undefined` unless it reads as that whole: a name, an
 * equals sign and a literal, then a comma and the next piece, and no name twice. Nothing (`''`) reads no way. An input in
 * inline code, between single quotes, is read without them (`withoutInlineCode`).
 */
function readInput(input: string): Map<string, Token[]> | undefined {
  const tokens = tokenize(withoutInlineCode(input));
  const pieces = new Map<string, Token[]>();
  let at = skipSpaces(tokens, 0);
  for (;;) {
    const name = tokens[at];
    if (name?.kind !== 'word') {
      return undefined;
    }
    at = skipSpaces(tokens, at + 1);
    if (!isSign(tokens, at, '=')) {
      return undefined;
    }
    at = skipSpaces(tokens, at + 1);
    const end = valueEnd(tokens, at);
    if (end === undefined || pieces.has(name.text)) {
      return undefined;
    }
    pieces.set(name.text, tokens.slice(at, end));
    at = skipSpaces(tokens, end);
    if (at === tokens.length) {
      return pieces;
    }
    if (!isSign(tokens, at, ',')) {
      return undefined;
    }
    at = skipSpaces(tokens, at + 1);
  }
}

/** A `def` on one line: its indentation, its name and what stands between its parentheses. */
const DEF = /^(\s*)def\s+(\w+)\s*\((.*)\)\s*(?:->\s*[^:]+)?:\s*$/;

/** A class on one line: its indentation and its name. */
const CLASS = /^(\s*)class\s+(\w+)/;

/** A method of a starter that a call can be made of. */
interface Method {
  /** The class the `def` stands in */
  owner: string;
  name: string;
  /** In the order of the `def`, `self` left out */
  parameters: string[];
}

/**
 * The names of the parameters in `list`, what stands between the parentheses of a `def`, in their order and `self` left
 * out; `undefined` when one is not read as a name that nothing, its annotation or its default follows (`*args` is not).
 * The commas that separate the parameters are those outside brackets: inside them one belongs to an annotation or to a
 * default.
 */
function parameterNames(list: string): string[] | undefined {
  const tokens = tokenize(list).filter(token => token.kind !== 'space');
  const parameters: Token[][] = [[]];
  let depth = 0;
  for (const token of tokens) {
    if (token.kind === 'sign') {
      if (/^[([{]$/.test(token.text)) {
        depth++;
      } else if (/^[)\]}]$/.test(token.text)) {
        depth--;
      } else if (token.text === ',' && depth === 0) {
        parameters.push([]);
        continue;
      }
    }
    parameters[parameters.length - 1].push(token);
  }
  const names: string[] = [];
  for (const [name, after] of parameters) {
    // A parameter is a name that its annotation or its default may follow: `nums`, `nums: List[int]`, `nums: List[int] = []`
    const followed = after === undefined || (after.kind === 'sign' && (after.text === ':' || after.text === '='));
    if (name?.kind !== 'word' || !followed) {
      return undefined;
    }
    if (name.text !== 'self') {
      names.push(name.text);
    }
  }
  return names;
}

/** The name of the class that a `def` on line `at` of `lines`, indented by `depth` characters, stands in: that of the nearest `class` line above it that is less indented; `undefined` when there is none. */
function enclosingClass(lines: string[], at: number, depth: number): string | undefined {
  for (let above = at - 1; above >= 0; above--) {
    const cls = CLASS.exec(lines[above]);
    if (cls !== null && cls[1].length < depth) {
      return cls[2];
    }
  }
  return undefined;
}

/**
 * The methods of `code` in its order: each `def` on one line, other than `__init__`, whose parameters are read, in the
 * class it stands in (`enclosingClass`). A `def` whose parameters run over two lines is no method here, nor is one that
 * stands in no class.
 */
function methods(code: string): Method[] {
  const lines = code.split('\n');
  const found: Method[] = [];
  for (let at = 0; at < lines.length; at++) {
    const def = DEF.exec(lines[at]);
    if (def === null || def[2] === '__init__') {
      continue;
    }
    const parameters = parameterNames(def[3]);
    const owner = enclosingClass(lines, at, def[1].length);
    if (parameters !== undefined && owner !== undefined) {
      found.push({ owner, name: def[2], parameters });
    }
  }
  return found;
}

/**
 * The input of each example of a problem's description (BACKLOG P1-5b). `text` is the description as `htmlToText` writes
 * it with its examples kept. Each line that starts with `Input:` — after its indentation, the label in any case, as
 * `./examples` reads it — gives what follows it on that line, the spaces around it taken off; in the order of the text,
 * and an empty string where nothing follows on the line. As LeetCode writes a design problem, the label is `Input` with no
 * colon: no input is read of its examples at all (BACKLOG P2-62).
 */
export function exampleInputs(text: string): string[] {
  const inputs: string[] = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (INPUT.test(trimmed)) {
      inputs.push(trimmed.replace(INPUT, '').trim());
    }
  }
  return inputs;
}

/**
 * A statement for each of `inputs` — as `exampleInputs` reads them from the description of the problem whose starter
 * is `code` —, in their order; an input that reads no other way gives none. The statement is
 * `print(<Class>().<method>(name=value, …))`. An input gives a call when it reads as pieces `name = value` separated by
 * commas, whose names are exactly the parameters, `self` left out, of a method of `code` (`methods`): the first one
 * whose parameters they are. The arguments follow the order of the `def`, and each value stands as LeetCode wrote it,
 * except `null`, `true` and `false` outside a string, and must be a literal as Python reads LeetCode's (`valueEnd`). An input
 * that stands between single quotes, as `htmlToText` writes inline code (BACKLOG P2-62), is read without them.
 * The crawler's `fetchProblem` makes the calls here when the setting `leetcode.makeRunnable` (BACKLOG P1-5c) is on.
 */
export function sampleCalls(code: string, inputs: readonly string[]): string[] {
  const found = methods(code);
  const calls: string[] = [];
  for (const input of inputs) {
    const pieces = readInput(input);
    if (pieces === undefined) {
      continue;
    }
    const method = found.find(method => method.parameters.length === pieces.size && method.parameters.every(parameter => pieces.has(parameter)));
    if (method === undefined) {
      continue;
    }
    const argumentList = method.parameters.map(parameter => `${parameter}=${asPython(pieces.get(parameter) ?? [])}`).join(', ');
    calls.push(`print(${method.owner}().${method.name}(${argumentList}))`);
  }
  return calls;
}
