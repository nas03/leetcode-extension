// Where a fetched problem goes into the document of the editor a command read (BACKLOG P1-4a): where the setting
// `leetcode.insertPosition` says — above the first line, or by the cursor. Pure: no I/O, no `vscode` import. A document is its lines
// and a cursor a line and a character, so vitest can test the rule; the seam (`fetchAndInsert`, src/fetchAndInsert.ts) reads the
// setting, the document and the cursor from the editor and puts the text where the rule says. Where the cursor is left afterwards is
// `lineAfter`'s (BACKLOG P2-90): the line after what went in.

/** What the setting `leetcode.insertPosition` names: `top`, above the first line of the document (the default); `cursor`, by the cursor. */
export type InsertPosition = 'top' | 'cursor';

/**
 * The position the setting `leetcode.insertPosition` names: `cursor` when it says so, as the setting offers it — the word in lower
 * case —, and `top` for anything else. A value the setting does not offer — a typo, another case, another type in settings.json —
 * names no other place: the problem goes in as by default, and nothing is reported. `setting` is the value as a command reads it,
 * whatever its type.
 */
export function insertPosition(setting: unknown): InsertPosition {
  return setting === 'cursor' ? 'cursor' : 'top';
}

/**
 * The lines of a document's text, as VS Code counts them: each of its three line breaks — CRLF, CR and LF — ends a line, and nothing
 * else does (a line separator such as U+2028 stays in its line). The last line is empty when the text ends with a line break. What
 * `insertion` takes for `lines`.
 */
export function documentLines(text: string): readonly string[] {
    return text.split(/\r\n|\r|\n/);
}

/** Where the text goes in a document: a position in it, and whether the text is to start on a line of its own. */
export interface Insertion {
  line: number;
  character: number;
  /** A line break goes before the text: the position is the end of the document's last line, which no line break follows. */
  lineBreakBefore: boolean;
  /**
   * The last of the lines the text takes the place of, when it replaces a block that is in the document already (BACKLOG P1-4b): the
   * text then starts at the block's first line — `line`, character 0 — and stands in for every line up to this one, line breaks
   * included, all but the last's, which stays. `undefined` when nothing is replaced: the text is inserted.
   */
  replacesThrough?: number;
}

/** An encoding declaration as Python reads one, by PEP 263's expression: a comment that holds `coding:` or `coding=` and a name. */
const ENCODING_DECLARATION = /^[ \t\f]*#.*?coding[:=][ \t]*[-\w.]+/;

/**
 * How many lines a document of `lines` starts with that must stay its first (BACKLOG P2-15): a shebang, which a kernel reads on the first
 * line alone — `#!` at its very start —, and an encoding declaration, which Python honours on the first line or on the second, there only
 * under a first line that is blank or a comment (a shebang is one). 0, 1 or 2.
 */
export function leadingLines(lines: readonly string[]): number {
  if (ENCODING_DECLARATION.test(lines[0])) {
    return 1;
  }
  const commentOrBlank = /^[ \t\f]*(#|$)/.test(lines[0]);
  if (commentOrBlank && lines.length > 1 && ENCODING_DECLARATION.test(lines[1])) {
    return 2;
  }
  return lines[0].startsWith('#!') ? 1 : 0;
}

/**
 * Where a fetched problem goes in a document of `lines` — the last of them empty when the document ends with a line break —, lines
 * and characters counted from zero as `vscode` counts them, with the cursor at line `cursor.line` and character `cursor.character`.
 *
 * At `top`: above the first line, wherever the cursor is — below a shebang and an encoding declaration the document starts with, which
 * must stay its first lines (`leadingLines`, BACKLOG P2-15): Python lets them stand above the docstring. At `cursor`: the text goes in as whole lines, and no line of the document
 * is cut in two — the text is lines, the description's opening one (a docstring's quotes, a comment's opener) and the starter code,
 * which belong at the start of lines. It stands above the cursor's line when the cursor is at that line's start, and below that line
 * when the cursor is further in it: before the line the cursor starts, after the line it ends. Below the last line of a document
 * that ends with no line break is no place the document has: the text then starts at that line's end, after a line break of its
 * own (`lineBreakBefore`). Nothing of the document is removed.
 *
 * `replacing` is a block of the lines the comments the extension wrote for the problem take at the start of the document
 * (`problemComments`, src/text/python.ts), when it holds them. Where the text would go is where they are, and they are replaced
 * instead: at `top` always, as they are what the document starts with; at `cursor` when the cursor is on one of their lines or above
 * them — there the text would go into them or right above them. Under them the cursor is left to the rule above, and the problem
 * goes in as a second copy.
 */
export function insertion(
  position: InsertPosition,
  lines: readonly string[],
  cursor: { line: number; character: number },
  replacing?: { readonly start: number; readonly end: number },
): Insertion {
  if (replacing !== undefined && (position === 'top' || cursor.line <= replacing.end)) {
    return { line: replacing.start, character: 0, lineBreakBefore: false, replacesThrough: replacing.end };
  }
  if (position === 'top') {
    // Below a shebang and an encoding declaration the document starts with (BACKLOG P2-15); a document that is no more than them ends
    // with no line break after them — a document that ends with one has an empty last line under them —: the text starts on a new line
    const below = leadingLines(lines);
    return below < lines.length
      ? { line: below, character: 0, lineBreakBefore: false }
      : { line: below - 1, character: lines[below - 1].length, lineBreakBefore: true };
  }
  if (cursor.character === 0) {
    return { line: cursor.line, character: 0, lineBreakBefore: false };
  }
  // The line after the cursor's — the document's last, when no line follows it
  const after = cursor.line + 1;
  return after < lines.length
    ? { line: after, character: 0, lineBreakBefore: false }
    : { line: cursor.line, character: lines[cursor.line].length, lineBreakBefore: true };
}

/**
 * The line the cursor stands on once the problem's text is in the document at `place`: the line after it, wherever the cursor was
 * (BACKLOG P2-90, a human's decision: the cursor follows the problem, ready to write the solution). `text` is the problem's as the edit
 * held it, ending with a line break as `formatProblemContent` writes it (src/text/python.ts): that line break ends the problem's last
 * line, and the empty line it leaves behind when the text is split is none the document gains. Below the last line of a document that
 * ends with no line break (`lineBreakBefore`), the line break before the text makes the line the text starts on: the line after
 * `place.line`.
 */
export function lineAfter(place: Insertion, text: string): number {
  return place.line + (place.lineBreakBefore ? 1 : 0) + documentLines(text).length - 1;
}
