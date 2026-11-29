// The Python the extension inserts: the problem as a raw docstring and LeetCode's starter code, with the class
// definitions LeetCode ships as comments (TreeNode, ListNode, etc.) uncommented.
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
    lines.push(docstringText(`URL: ${problem.url}`));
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
