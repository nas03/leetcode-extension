// The problem as the extension inserts it: the description in the comments of the problem's language (BACKLOG P1-1b) — a
// Python docstring for Python3, a block comment or a line comment for the other languages of `./languages.ts` — above
// LeetCode's starter code, with the class definitions LeetCode ships as Python comments (TreeNode, ListNode, etc.)
// uncommented. And read back from a document: the URL of the header of the comments it starts with — `docstringUrl` from a Python docstring,
// `problemUrl` from the comments of every language (BACKLOG P2-67) —, and the header's `URL:` line itself, which tells a line that holds
// no address from none (`urlLine`, BACKLOG P2-389).
// Pure: no I/O, no `vscode` import. `LeetCodeProblem` is a type-only import: erased when compiled, so this
// module never loads the crawler.
import type { LeetCodeProblem } from '../leetcodeCrawler';
import { leadingLines } from '../insertPosition';
import { lineBreaksOfPlainText } from './html';
import { CommentStyle, LANGUAGES, languageBySlug, ProblemLanguage, PYTHON } from './languages';

/**
 * Uncomment class definitions in the code snippet (TreeNode, ListNode, etc.)
 * LeetCode provides these as comments, but we want them as actual code
 *
 * LeetCode format:
 * # Definition for a binary tree node.
 * # class TreeNode:
 * #     def __init__(self, val=0, left=None, right=None):
 * #         self.val = val
 */
export function uncommentClassDefinitions(code: string): string {
  const lines = code.split('\n');
  const result: string[] = [];
  let inDefinitionBlock = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Check if this is the start of a definition comment block
    // Matches: "# Definition for ...", "# Definition of ...", etc.
    if (line.match(/^#\s*Definition\s+(for|of)\s+/i)) {
      inDefinitionBlock = true;
      // Keep the definition comment as a regular comment
      result.push(line);
      continue;
    }

    // If we're in a definition block, uncomment class-related lines
    if (inDefinitionBlock) {
      // Check if line starts with "# class"
      if (line.match(/^#\s*class\s+/)) {
        // Remove only "# " (hash + single space) to preserve any following content
        result.push(line.replace(/^# /, ''));
        continue;
      }

      // Indented line inside class (starts with "# " followed by spaces)
      // e.g., "#     def __init__" -> "    def __init__"
      if (line.match(/^# {4}/)) {
        // Remove only "# " to preserve indentation
        result.push(line.replace(/^# /, ''));
        continue;
      }

      // Empty comment line in definition block
      if (line.match(/^#\s*$/)) {
        result.push('');
        continue;
      }

      // End of definition block (non-commented line or different type of comment)
      if (!line.startsWith('#')) {
        inDefinitionBlock = false;
      }
    }

    result.push(line);
  }

  return result.join('\n');
}

/**
 * How the header names where LeetCode shows the problem: the line `URL: <address>`, which `formatProblemContent` writes
 * into the comments of any language under `leetcode.showHeader` (`textLines`). `headerUrlLine` reads it back from the header of those
 * comments, through `docstringUrl` from a Python docstring alone and through `problemUrl` from every syntax `LANGUAGES` names (BACKLOG
 * P2-67), and `urlLine` gives the line itself (BACKLOG P2-389).
 */
const URL_LINE = 'URL: ';

/**
 * `text` for the inside of the raw docstring: as LeetCode wrote it, except that in a run of three or
 * more double quotes every quote after the second gets a backslash, so that no three quotes in a row
 * are left without one. Python ends that string at three quotes in a row that no backslash precedes;
 * in a raw string the backslash itself stays in the text. Nothing else is escaped: a raw string has
 * no escape sequences and no line continuation, so every backslash of the description is copied as
 * LeetCode wrote it.
 */
function docstringText(text: string): string {
  return text.replace(/"+/g, quotes => `${quotes.slice(0, 2)}${quotes.slice(2).replace(/"/g, '\\"')}`);
}

/**
 * The path a problem's text takes before it is written in the comments of `language` (BACKLOG P2-68): a description's
 * (`lineBreaksOfPlainText`, `./html.ts`) in a line comment; none in a docstring or a block comment, which nothing inside a line ends.
 */
function plainIn(language: ProblemLanguage): (text: string) => string {
  return language.comments.kind === 'line' ? lineBreaksOfPlainText : (text: string) => text;
}

// A NUL, which a field of the header loses before it is written (BACKLOG P2-390). The character is made, not typed (CLAUDE.md, Gotchas)
const NUL = String.fromCharCode(0);

// What ends a line of a document, as VS Code counts its lines (`documentLines`, `../insertPosition.ts`): a line feed, or a carriage
// return — alone or before a line feed. A field of the header is split at each of them (BACKLOG P2-386)
const LINE_END = /\r\n?|\n/;

/**
 * The text of a field of the header for the one line the field is written on, in every kind of comment: where the text is more than one
 * line, the lines are joined by a space, each trimmed and a blank one left out. In a line comment the field takes its path first
 * (`plainIn`), and every line break is a line feed by then: a line comment runs to the end of its line, and a line separator — U+2028,
 * U+2029 — or a carriage return in the title, in a topic or in the URL, which nothing else splits, would end the comment in a language
 * that counts it a line break, with the rest of that line as code. In a docstring and a block comment nothing inside a line ends the
 * comments, and a line separator stays in its line; a line feed and a carriage return do not, for each ends a line of the document
 * (BACKLOG P2-386): written as LeetCode wrote it, a title with a line feed in it was two lines of the docstring, and the comments were
 * not found again. The field keeps its line because the header's layout is what the extension reads it back by — the number line right
 * under the title (`problemComments`), the `URL:` line and the first blank line ending the header (`commentHeader`) —, where in a
 * description a line break ends a line. Every control character but tab is dropped on the way in a line comment — and a NUL is, in every
 * kind of comment (BACKLOG P2-390, a human's decision), for Python source cannot hold one: Python refuses a text that does,
 * `ValueError: source code string cannot contain null bytes`, and a field does not go through `htmlToText`, where a description has
 * lost its own first.
 */
function fieldIn(language: ProblemLanguage): (text: string) => string {
  const plain = plainIn(language);
  return (text: string): string => {
    const after = plain(text).split(NUL).join('');
    return LINE_END.test(after) ? after.split(LINE_END).map(piece => piece.trim()).filter(piece => piece !== '').join(' ') : after;
  };
}

/**
 * Whether the header of `problem` opens with its title: not when LeetCode's title is empty or blank (BACKLOG P2-51), nor in a line
 * comment when nothing is left of it once it has taken its path — a title of control characters alone —, nor in any kind of comment
 * when nothing is left of it once its NULs are dropped — a title that is a NUL alone (BACKLOG P2-390) (`fieldIn`). `textLines` writes
 * the title's line by it and `problemComments` looks for the number line by it. A title that is line breaks alone is blank to `trim` as
 * it stands: joining a field's lines (BACKLOG P2-386) changes no answer of this.
 */
function hasTitleLine(problem: LeetCodeProblem, language: ProblemLanguage): boolean {
  return fieldIn(language)(problem.title).trim() !== '';
}

/**
 * The lines of the header and of the description, as LeetCode wrote them: what every comment syntax writes between its
 * comments (`commentLines`).
 *
 * In a line comment every text takes the path of a description's first (`plainIn`; BACKLOG P2-68). The description's lines end where
 * it says — at LF, and at a carriage return, U+2028 or U+2029, each made a LF —, and every control character but tab is dropped there,
 * a NUL kept. A description from `htmlToText` holds none of the first and has lost the second (P2-16): the comments are built as though a
 * fetch might hand one on that did not go through it. The header's fields do not go through `htmlToText`: each keeps its line and loses
 * its NULs, in every kind of comment (BACKLOG P2-390, P2-386), the lines it is split into joined by a space (`fieldIn`). One path for every
 * language of the line-comment kind, so that it holds whatever each counts a line break — none of their references was read, and a line
 * of comment holds none of these characters. A docstring and a block comment take a description's lines as LeetCode wrote them — nothing
 * inside a line ends those —; a field's they take joined where a line feed or a carriage return splits it, each piece trimmed, for each
 * ends a line of the document (`documentLines`, `../insertPosition.ts`), and a field with neither in it as LeetCode wrote it.
 */
function textLines(problem: LeetCodeProblem, language: ProblemLanguage): string[] {
  const plain = plainIn(language);
  const field = fieldIn(language);
  const lines: string[] = [];
  if (problem.showHeader) {
    // A title LeetCode sends empty (or blank) gets no line: a blank one would end the header there (BACKLOG P2-51)
    if (hasTitleLine(problem, language)) {
      lines.push(field(problem.title));
    }
    lines.push(`LeetCode ${problem.problemNumber} - Difficulty: ${field(problem.difficulty)}`);
    if (problem.topics.length > 0) {
      lines.push(`Topics: ${field(problem.topics.join(', '))}`);
    }
    lines.push(`${URL_LINE}${field(problem.url)}`, '');
  }
  lines.push(...plain(problem.description).split('\n'));
  return lines;
}

/**
 * `text` with every Unicode escape Java reads made harmless (JLS 3.3). Java reads one when the backslash before the `u` has
 * an even number of backslashes before it — so a run of an odd length before one or more `u` gets one backslash more, which
 * makes it a run Java does not read, and the backslashes stay in the comment as written. A run of an even length stays, and so
 * does a backslash that no `u` follows.
 */
function harmlessUnicodeEscapes(text: string): string {
  return text.replace(/(\\+)(u+)/g, (escape, backslashes: string) => (backslashes.length % 2 === 1 ? `\\${escape}` : escape));
}

/**
 * A line of the header or of the description as it goes into the comments `comments` names (BACKLOG P1-1b): as LeetCode wrote
 * it, but for what would end them early. A raw docstring takes `docstringText`. In a block comment every closer in the line — a
 * star and then a slash — gets a backslash before its slash, which these languages leave in the comment; an opener stays, as
 * none of them nests block comments. Where `unicodeEscapes` is set, the `\u` escapes are made harmless too. A line comment
 * takes the line as it is: what can end a comment that runs to the end of its line is made harmless before, in `textLines`.
 */
function commentText(comments: CommentStyle, text: string): string {
  switch (comments.kind) {
    case 'docstring':
      return docstringText(text);
    case 'block': {
      const harmless = text.replace(/\*\//g, '*\\/');
      return comments.unicodeEscapes === true ? harmlessUnicodeEscapes(harmless) : harmless;
    }
    default:
      return text;
  }
}

/**
 * The header and the description of `problem` in the comments of `language`, one line of comment for a line of text (`textLines`):
 * a raw docstring; a block comment, each line between an opener and a closer of their own; a line comment — the prefix, a space
 * and the text, and the prefix alone for a blank line.
 */
function commentLines(problem: LeetCodeProblem, language: ProblemLanguage): string[] {
  const { comments } = language;
  const texts = textLines(problem, language).map(text => commentText(comments, text));
  switch (comments.kind) {
    case 'docstring':
      return ['r"""', ...texts, '"""'];
    case 'block':
      return [comments.open, ...texts, comments.close];
    default:
      return texts.map(text => (text === '' ? comments.prefix : `${comments.prefix} ${text}`));
  }
}

/**
 * Format a problem as the extension inserts it: its header and description in the comment syntax of the problem's language
 * (`commentLines`; BACKLOG P1-1b) — for Python3 a raw docstring (`r"""…"""`), as every problem was written until P1-1 —,
 * a blank line, and the starter code as LeetCode sent it, but for its line endings — made LF — and the line breaks at its end. The header is the title — no line for
 * an empty or blank one, nor in a line comment for one its path leaves blank (BACKLOG P2-68), nor for one that is NULs alone, in any kind of
 * comment (BACKLOG P2-390) —; the number and difficulty; the topics, as
 * LeetCode files them, on one line, left out for a problem LeetCode
 * files under none; and the URL on LeetCode — unless the problem was fetched with the setting `leetcode.showHeader` off (`showHeader`):
 * then the comments hold the description alone.
 *
 * `problem.language` is LeetCode's slug of a row of `LANGUAGES` (`./languages.ts`); a slug the table does not hold — none the
 * crawler builds — is written as Python3 is. A starter that is blank — empty, or blank lines alone — is left out. One that
 * opens with a shebang keeps it on the first line of the file, where alone a kernel reads it: above the description, the rest
 * of the starter under it. Its line endings are made LF first, the description's own, whatever LeetCode sent — `\r\n`, and a
 * carriage return alone, each made `\n`, as the crawler makes a Python starter's when it is made runnable (`runnableStarter`) —, so
 * that a file never holds two line endings (BACKLOG P2-374); no capture shows a starter LeetCode sends with any but LF. The text ends
 * with one line break and nothing after it: the line breaks at a starter's end are left out (BACKLOG P2-66) — LeetCode ends a
 * starter with one at times, the captured SQL and Bash starters all do —; a line of spaces at its end stays, the empty body of a
 * Python3 method that most captured Python3 starters end with.
 */
export function formatProblemContent(problem: LeetCodeProblem): string {
  // Its line endings made LF (BACKLOG P2-374); blank, or blank lines alone: nothing goes under the comments
  const code = problem.codeSnippet.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  const starter = code.trim() === '' ? [] : code.split('\n');
  // A kernel reads a shebang on the first line of a file alone, so one a starter opens with is written above the description
  const shebang = starter[0]?.startsWith('#!') ? starter.shift() : undefined;
  return [
    ...(shebang === undefined ? [] : [shebang]),
    ...commentLines(problem, languageBySlug(problem.language) ?? PYTHON),
    ...(starter.length === 0 ? [] : ['', ...starter]),
    '',
  ].join('\n');
}

/**
 * The header and the description of `problem` in the comments of its language, as `formatProblemContent` writes them — and nothing else
 * of its text: no shebang, no blank line, no starter code, and no line break after the last line. It is what a fetch of a problem puts
 * where the comments the extension wrote for it before are found (`problemComments`; BACKLOG P1-4b): they take the block's lines, the
 * last of them keeping its line break.
 */
export function formatProblemComments(problem: LeetCodeProblem): string {
  return commentLines(problem, languageBySlug(problem.language) ?? PYTHON).join('\n');
}

/** The comments the extension wrote for a problem at the start of a document: the line they open on and the line they end on. */
export interface ProblemComments {
  readonly start: number;
  readonly end: number;
}

/** The line of the header that names the problem, as `textLines` writes it — `LeetCode <number> - Difficulty: <difficulty>` —, with the number on its own. */
const NUMBER_LINE = /^LeetCode (\d+) - Difficulty: /;

/**
 * The last line of the comments the extension wrote for a problem whose description is a line comment of `prefix`, where they open at `start`
 * of `lines` — `written` being the comments the extension may have written for that problem: those it writes now, and those of each other
 * description the fetch handed on (`commentLines`; BACKLOG P2-91, P2-293).
 *
 * A line comment has no line that closes it, so its comments end at the last line that starts with the prefix — unless the document holds
 * one of `written` from `start`, line for line. Then they end at the last of those lines — of the longest, where several are held: a
 * description that is another with more lines at its end holds that other too —, and the comment lines under them, if there are any, are not
 * the description's: a comment of the user's right under the description stays through a fetch of the problem again, the blank line the
 * extension writes between gone or kept. A line is held with the whitespace at its end left out on both sides, which an editor may have
 * trimmed on save (P2-293). What stands under those lines is not looked at.
 *
 * Where the document holds none of them there — the comments were written before LeetCode changed the description, or edited since —,
 * nothing tells a comment of the user's under them from the description's last lines, and the comments end where the prefix ends, as they
 * did before P2-91. So too where it holds a shorter one and goes on as a longer one does for a line at least, to part from it further down:
 * the longer one, changed since — ended at the shorter one's last line, its tail would stay under the new comments.
 *
 * Two limits of that, pinned as they are (BACKLOG P2-341). Where the longer one was changed in the first line past the shorter one, the
 * document passes for the shorter one with a comment of the user's under it: the comments end at the shorter one's last line, and the
 * longer one's tail stays. And where the longer one's line there is blank, a blank comment of the user's right under the shorter one is
 * that line too — the prefix alone to the letter, the prefix and a space with the whitespace at its end left out —: the comments are read
 * to their last comment line, the user's with them.
 */
function lineCommentsEnd(lines: readonly string[], start: number, prefix: string, written: readonly (readonly string[])[]): number {
  // A line of the document from `start` on, and a line of comments, compared with the whitespace at their ends left out
  const same = (at: number, line: string | undefined): boolean => line !== undefined && lines[start + at]?.trimEnd() === line.trimEnd();
  const held = written.filter(comments => comments.every((line, index) => same(index, line))).map(comments => comments.length);
  if (held.length > 0) {
    const longest = Math.max(...held);
    // Unless the document goes on as a longer one of them does — its line after the held ones is the document's too — and parts from it
    // further down: that is the longer description, changed since (an example edited, or changed on LeetCode), not a comment of the
    // user's under the shorter, and it is read to its last comment line as below (BACKLOG P2-293)
    const longerChanged = written.some(comments => comments.length > longest && comments.slice(0, longest).every((line, index) => same(index, line)) && same(longest, comments[longest]));
    if (!longerChanged) {
      return start + longest - 1;
    }
  }
  let end = start;
  while (lines[end + 1]?.startsWith(prefix)) {
    end += 1;
  }
  return end;
}

/**
 * The line that opens the docstring a document of `lines` starts with: the first that is neither blank nor a comment — a shebang, an
 * encoding line, a comment or a blank line may stand above a docstring, as Python lets them. `-1` when the document has no such line.
 */
function docstringOpener(lines: readonly string[]): number {
  return lines.findIndex(line => line.trim() !== '' && !line.trimStart().startsWith('#'));
}

/**
 * The line the comments `comments` name open on in a document of `lines`: the first that is neither blank nor a shebang — which a text
 * keeps on the first line of a file, above the description, where alone a kernel reads it (`formatProblemContent`) — and, for a docstring,
 * nor a comment, which Python lets stand above it, an encoding line among them (`docstringOpener`) — and in every syntax not an encoding
 * declaration the document starts with, below which a fetch at `top` puts the comments (`leadingLines`, BACKLOG P2-15). `-1` when the document has no such
 * line. `problemComments` and the two readers of the header's URL, `docstringUrl` and `problemUrl`, look for the comments from this line.
 */
function commentsStart(lines: readonly string[], comments: CommentStyle): number {
  // Under the shebang and the encoding declaration a fetch at `top` keeps on top (`leadingLines`, BACKLOG P2-15): no line of the comments
  const kept = leadingLines(lines);
  return comments.kind === 'docstring'
    ? docstringOpener(lines)
    : lines.findIndex((line, index) => index >= kept && line.trim() !== '' && !line.startsWith('#!'));
}

/**
 * The lines the comments the extension wrote for `problem` take at the start of a document of `lines` — counted as `vscode` counts
 * them, the first and the last —, or undefined when the document holds none there (BACKLOG P1-4b). A fetch of the problem takes their
 * place instead of writing itself in a second time; the code under them is the user's by then and is not touched.
 *
 * The comments are looked for in the syntax of the problem's language, where `formatProblemContent` writes them: at the start of the
 * document, under blank lines and a shebang — and, for a docstring, under an encoding line and comments too, which Python lets stand
 * there; `docstringUrl` reads it from the same line. What tells them from comments of the user's is the header, where the extension writes
 * it: the title on the line the comments open with — for a docstring and a block comment, the line after its opening one —, and under
 * the title the line that names the problem, with the number of `problem`. The comments end where their syntax does: a docstring at
 * its closing quotes, a block comment at the line its closer ends, a line comment at its last line that starts with the prefix — or, where
 * the document holds the comments the extension writes for the problem, line for line, with comment lines under them, at the extension's last
 * line, and those under them are the user's (`lineCommentsEnd`; BACKLOG P2-91) — so too for the comments of each description in
 * `problem.descriptions`, and with the whitespace at a line's end left out (P2-293).
 *
 * So none is found under code, nor with the setting `leetcode.showHeader` off — then there is no header —, nor for another problem,
 * and comments of the user's are not mistaken for them unless they carry the header, line for line where the extension writes it.
 */
export function problemComments(problem: LeetCodeProblem, lines: readonly string[]): ProblemComments | undefined {
  const language = languageBySlug(problem.language) ?? PYTHON;
  const { comments } = language;
  const { kind } = comments;
  const start = commentsStart(lines, comments);
  if (start < 0) {
    return undefined;
  }
  const opens = kind === 'docstring' ? lines[start] === 'r"""' : kind === 'block' ? lines[start] === comments.open : lines[start].startsWith(comments.prefix);
  // The number line: under the title, which is the line the comments open with for a line comment and the one after for the others
  const lead = kind === 'line' ? `${comments.prefix} ` : '';
  // A problem whose title is empty has no title line (`hasTitleLine`): its number line opens the header
  const numberLine = lines[start + (kind === 'line' ? 1 : 2) - (hasTitleLine(problem, language) ? 0 : 1)];
  const number = opens && numberLine?.startsWith(lead) ? NUMBER_LINE.exec(numberLine.slice(lead.length)) : null;
  if (number === null || Number(number[1]) !== problem.problemNumber) {
    return undefined;
  }
  let end: number;
  if (kind === 'line') {
    // The comments written now, and those of each other description the fetch handed on (BACKLOG P2-293)
    const written = [problem.description, ...(problem.descriptions ?? [])].map(description => commentLines({ ...problem, description }, language));
    end = lineCommentsEnd(lines, start, comments.prefix, written);
  } else {
    const closes = kind === 'docstring' ? (line: string) => line.startsWith('"""') : (line: string) => line.trimEnd().endsWith(comments.close);
    end = lines.findIndex((line, index) => index > start && closes(line));
    if (end < 0) {
      return undefined;
    }
  }
  return { start, end };
}

/**
 * The header of the comments a document of `lines` starts with, when they are written in the syntax `comments` names — the text of each
 * of the header's lines with the syntax taken off —, or `undefined` when the document starts with no comments of that syntax. They open
 * on the line `commentsStart` names, as `problemComments` finds them: a docstring is `r"""` on a line of its own, a block comment its
 * opener on a line of its own, and a line comment opens with its first line.
 *
 * The header is what follows the line the comments open with — for a line comment, that line itself —, up to its first blank line or to
 * the line that closes them: a docstring's closing quotes, a block comment's closer. A line comment has no line that closes it: it ends
 * where its prefix does, and each of its lines is the prefix, a space and the text, the prefix alone being a blank line. What stands after
 * the header is not looked at: the description may say `URL: ` and so may the code.
 */
function commentHeader(lines: readonly string[], comments: CommentStyle): string[] | undefined {
  const start = commentsStart(lines, comments);
  const from = start < 0 ? [] : lines.slice(start);
  // The text of a line of the comments with the syntax taken off; `undefined` where the line is none of theirs or closes them
  let read: (line: string) => string | undefined;
  switch (comments.kind) {
    case 'docstring':
      if (from[0] !== 'r"""') {
        return undefined;
      }
      from.shift();
      read = line => (line.startsWith('"""') ? undefined : line);
      break;
    case 'block': {
      const { close } = comments;
      if (from[0] !== comments.open) {
        return undefined;
      }
      from.shift();
      read = line => (line.trimEnd().endsWith(close) ? undefined : line);
      break;
    }
    default: {
      // The prefix, its space and the text
      const lead = `${comments.prefix} `;
      if (from[0]?.startsWith(comments.prefix) !== true) {
        return undefined;
      }
      read = line => (line.startsWith(lead) ? line.slice(lead.length) : undefined);
    }
  }
  const header: string[] = [];
  for (const line of from) {
    const text = read(line);
    // A blank line ends the header
    if (text === undefined || text.trim() === '') {
      break;
    }
    header.push(text);
  }
  return header;
}

/** An address as a header's `URL:` line holds one: `http://` or `https://` and the rest of the address, with no space in it. */
const ADDRESS = /^https?:\/\/\S+$/;

/**
 * What the header's `URL:` line holds (BACKLOG P2-389): `text`, what stands after `URL:` with the spaces around it taken off, and `address`
 * — that text again when it is one; `undefined` where the line holds none, as a line written by hand can: `URL: see the contest page`, or
 * one left empty. Who reads it is `urlLine`'s doc comment's to say.
 */
export interface UrlLine {
  readonly text: string;
  readonly address: string | undefined;
}

/**
 * The first of the header's lines that is its `URL:` line — what it holds, the spaces around it taken off, and whether that is an address
 * (`UrlLine`) —, or `undefined` when no line of the header is. The first line that is the URL line decides, though it holds no address:
 * the one after it is not turned to.
 */
function headerUrlLine(header: readonly string[]): UrlLine | undefined {
  for (const text of header) {
    if (text.startsWith(URL_LINE)) {
      const held = text.slice(URL_LINE.length).trim();
      return { text: held, address: ADDRESS.test(held) ? held : undefined };
    }
  }
  return undefined;
}

/**
 * The address on the header's `URL:` line, when it holds one (`headerUrlLine`). `undefined` when no line of the header is, and when the
 * first that is holds anything else: that is not handed on, to a browser or to the clipboard. The two are one case here; `urlLine` tells
 * them apart.
 */
function headerUrl(header: readonly string[]): string | undefined {
  return headerUrlLine(header)?.address;
}

/**
 * The URL in the header of the docstring a document starts with — the `URL:` line `formatProblemContent` writes —,
 * or undefined when the document holds none to read (BACKLOG P1-10c). `text` is the whole document. The docstring alone, which
 * the two examples commands read, a Python file's being a docstring (BACKLOG P2-110): a problem written in the comments of
 * another language is read by `problemUrl` (P2-67).
 *
 * The docstring is the first line that is neither blank nor a comment, and it must be the one the extension writes,
 * `r"""` on a line of its own: a shebang, an encoding line, a comment or a blank line may stand above it, as Python lets
 * them. The header is what follows, up to its first blank line or to the docstring's closing quotes: the description
 * after it may say `URL: ` too, and so may the code, and neither is the header (`commentHeader`; `headerUrl` reads the address).
 * With the setting `leetcode.showHeader` off the docstring has no header: the description stands where the
 * header is, and its first paragraph is read the same way (none of LeetCode's begins with a `URL:` line). A document
 * that holds none of this gives no URL.
 */
export function docstringUrl(text: string): string | undefined {
  const header = commentHeader(text.split(/\r?\n/), PYTHON.comments);
  return header === undefined ? undefined : headerUrl(header);
}

/**
 * The comment syntaxes `LANGUAGES` names, each once, with Python3's first whatever the table's order. The rows that share a syntax share
 * its constant, so a set by identity keeps one of each; were a row to carry a copy of a syntax, it would be asked twice and read the same.
 */
const COMMENT_SYNTAXES: readonly CommentStyle[] = [...new Set([PYTHON.comments, ...LANGUAGES.map(language => language.comments)])];

/**
 * The header of the comments a document of `text` starts with: of the first syntax whose comments it does, as `problemUrl` and `urlLine`
 * read them (how, `problemUrl`'s doc comment says); `undefined` where the document starts with none.
 */
function commentsHeader(text: string): string[] | undefined {
  // Either line ending: a document with CRLF holds the same lines
  const lines = text.split(/\r?\n/);
  for (const comments of COMMENT_SYNTAXES) {
    const header = commentHeader(lines, comments);
    if (header !== undefined) {
      return header;
    }
  }
  return undefined;
}

/**
 * The URL in the header of the comments a document starts with — the `URL:` line `formatProblemContent` writes — in every syntax
 * `LANGUAGES` names (BACKLOG P2-67): under a line comment's prefix, between a block comment's opener and closer, or in a Python
 * docstring, which is `docstringUrl`'s. Or undefined when the document holds none to read, and when the line holds no address: the
 * two are one case here, and `urlLine` tells them apart (BACKLOG P2-389). `text` is the whole document. It is what the
 * two link commands read (src/problemLink.ts, since P2-67); Show Hints (src/showHints.ts) read it from P2-290 to P2-389, and reads
 * the line itself since. Up to P2-67 the link commands, and up to P2-290 Show Hints, each read
 * a docstring alone, and in a file of any other language fell back on
 * the problem fetched last — another problem's link or hints, when another was fetched since.
 *
 * The comments are looked for where `problemComments` finds them — under blank lines and a shebang, and a docstring under comments
 * too, never under code — and the header is read as a docstring's is (`docstringUrl`): a blank line or the line that closes the comments
 * ends it, and only an address on its `URL:` line is handed on (`headerUrlLine`'s `address`).
 *
 * Of the syntaxes whose comments the document starts with, the first is the one read. `#` opens a Python comment and the line comments
 * of Ruby, Bash and MySQL alike, so the docstring is asked first: a Python file is read by the docstring its `#` comments may stand
 * above, not by them.
 */
export function problemUrl(text: string): string | undefined {
  return urlLine(text)?.address;
}

/**
 * What the `URL:` line of the header of the comments a document starts with holds (`UrlLine`), in every syntax `LANGUAGES` names: the
 * comments read as `problemUrl`'s doc comment says, which gives the address of this line alone. `undefined` when the document has no such
 * line: it starts with no comments, or with a header that has none (BACKLOG P2-389).
 *
 * It is what Show Hints reads (src/showHints.ts). The two link commands need the address alone, and `problemUrl` gives it — for a line
 * that holds no address as for no line, both leaving them the problem fetched last —; Show Hints reports the first and falls back on the
 * second, so the two are told apart here. A line left empty is the URL line while its space stands (`URL: `); written `URL:` without it, no line is read.
 */
export function urlLine(text: string): UrlLine | undefined {
  const header = commentsHeader(text);
  return header === undefined ? undefined : headerUrlLine(header);
}
