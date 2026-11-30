// The problem as the extension inserts it: the description in the comments of the problem's language (BACKLOG P1-1b) — a
// Python docstring for Python3, a block comment or a line comment for the other languages of `./languages.ts` — above
// LeetCode's starter code, with the class definitions LeetCode ships as Python comments (TreeNode, ListNode, etc.)
// uncommented. And read back from a document: the URL of the docstring's header.
// Pure: no I/O, no `vscode` import. `LeetCodeProblem` is a type-only import: erased when compiled, so this
// module never loads the crawler.
import type { LeetCodeProblem } from '../leetcodeCrawler';
import { CommentStyle, languageBySlug, ProblemLanguage, PYTHON } from './languages';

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

/** How the header names where LeetCode shows the problem: the line `URL: <address>`, which `formatProblemContent` writes and `docstringUrl` reads back. */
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
 * The lines of the header and of the description, as LeetCode wrote them: what every comment syntax writes between its
 * comments (`commentLines`).
 */
function textLines(problem: LeetCodeProblem): string[] {
  const lines: string[] = [];
  if (problem.showHeader) {
    lines.push(problem.title, `LeetCode ${problem.problemNumber} - Difficulty: ${problem.difficulty}`);
    if (problem.topics.length > 0) {
      lines.push(`Topics: ${problem.topics.join(', ')}`);
    }
    lines.push(`${URL_LINE}${problem.url}`, '');
  }
  lines.push(...problem.description.split('\n'));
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
 * takes the line as it is: nothing in a line can end a comment that runs to the end of its line.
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
 * The header and the description of `problem` in the comments of `language`, one line of comment for a line of text: a raw
 * docstring; a block comment, each line between an opener and a closer of their own; a line comment — the prefix, a space and
 * the text, and the prefix alone for a blank line.
 */
function commentLines(problem: LeetCodeProblem, language: ProblemLanguage): string[] {
  const { comments } = language;
  const texts = textLines(problem).map(text => commentText(comments, text));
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
 * a blank line, and the starter code as LeetCode sent it. The header is the title; the number and difficulty; the topics, as
 * LeetCode files them, on one line, left out for a problem LeetCode files under none; and the URL on LeetCode — unless the
 * problem was fetched with the setting `leetcode.showHeader` off (`showHeader`): then the comments hold the description alone.
 *
 * `problem.language` is LeetCode's slug of a row of `LANGUAGES` (`./languages.ts`); a slug the table does not hold — none the
 * crawler builds — is written as Python3 is. A starter that is blank — empty, or blank lines alone — is left out. One that
 * opens with a shebang keeps it on the first line of the file, where alone a kernel reads it: above the description, the rest
 * of the starter under it. The text ends with a newline.
 */
export function formatProblemContent(problem: LeetCodeProblem): string {
  // Blank, or blank lines alone: nothing goes under the comments
  const starter = problem.codeSnippet.trim() === '' ? [] : problem.codeSnippet.split('\n');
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
 * The URL in the header of the docstring a document starts with — the `URL:` line `formatProblemContent` writes —,
 * or undefined when the document holds none to read (BACKLOG P1-10c). `text` is the whole document.
 *
 * The docstring is the first line that is neither blank nor a comment, and it must be the one the extension writes,
 * `r"""` on a line of its own: a shebang, an encoding line, a comment or a blank line may stand above it, as Python lets
 * them. The header is what follows, up to its first blank line or to the docstring's closing quotes: the description
 * after it may say `URL: ` too, and so may the code, and neither is the header. The first line of the header that begins
 * with `URL: ` gives the address, the spaces around it taken off — when it is one: `http://` or `https://` and the rest
 * of the address, with no space in it. A `URL:` line that holds anything else is not handed on, to a browser or to the
 * clipboard. With the setting `leetcode.showHeader` off the docstring has no header: the description stands where the
 * header is, and its first paragraph is read the same way (none of LeetCode's begins with a `URL:` line). A document
 * that holds none of this gives no URL.
 */
export function docstringUrl(text: string): string | undefined {
  // Either line ending: a document with CRLF holds the same lines
  const lines = text.split(/\r?\n/);
  // No such line at all (`-1`) reads as no opener
  const opener = lines.findIndex(line => line.trim() !== '' && !line.trimStart().startsWith('#'));
  if (lines[opener] !== 'r"""') {
    return undefined;
  }
  for (const line of lines.slice(opener + 1)) {
    if (line.trim() === '' || line.startsWith('"""')) {
      break;
    }
    if (line.startsWith(URL_LINE)) {
      const address = line.slice(URL_LINE.length).trim();
      return /^https?:\/\/\S+$/.test(address) ? address : undefined;
    }
  }
  return undefined;
}
