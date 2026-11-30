// The Python the extension inserts: the problem as a raw docstring and LeetCode's starter code, with the class
// definitions LeetCode ships as comments (TreeNode, ListNode, etc.) uncommented. And read back from a document: the URL
// of the docstring's header.
// Pure: no I/O, no `vscode` import. `LeetCodeProblem` is a type-only import: erased when compiled, so this
// module never loads the crawler.
import type { LeetCodeProblem } from '../leetcodeCrawler';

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
 * Format problem content as a raw Python docstring (`r"""…"""`) with code. The docstring starts with the problem's
 * header — its title; its number and difficulty; its topics, as LeetCode files them, on one line, left out for a problem
 * LeetCode files under none; and its URL on LeetCode — unless the problem was fetched with the setting
 * `leetcode.showHeader` off (`showHeader`): then it holds the description alone.
 */
export function formatProblemContent(problem: LeetCodeProblem): string {
  const lines: string[] = [];

  // Start triple-quoted raw docstring
  lines.push('r"""');
  if (problem.showHeader) {
    lines.push(docstringText(problem.title));
    lines.push(docstringText(`LeetCode ${problem.problemNumber} - Difficulty: ${problem.difficulty}`));
    if (problem.topics.length > 0) {
      lines.push(docstringText(`Topics: ${problem.topics.join(', ')}`));
    }
    lines.push(docstringText(`${URL_LINE}${problem.url}`));
    lines.push('');
  }

  // Description as docstring content
  const descriptionLines = problem.description.split('\n');
  for (const line of descriptionLines) {
    lines.push(docstringText(line));
  }

  // End triple-quoted docstring
  lines.push('"""');
  lines.push('');

  // Code snippet
  lines.push(problem.codeSnippet);
  lines.push('');

  return lines.join('\n');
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
