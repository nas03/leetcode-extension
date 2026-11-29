// The file a LeetCode problem gets when it is put into one of its own ("LeetCode: New Problem File", BACKLOG P1-9):
// how that file is named and where it goes. Pure: no `vscode` import and no I/O.
import { isAbsolute, join } from 'path';

/** The folder the files go into when `leetcode.workspaceFolder` is empty: one named `leetcode` in the workspace's first folder. */
const DEFAULT_FOLDER = 'leetcode';

/** The extension of a problem file: the extension inserts Python3 starter code only. */
const FILE_EXTENSION = 'py';

/**
 * The name of a problem's file: LeetCode's number of the problem, a hyphen, LeetCode's own slug and the extension —
 * `1-two-sum.py`. The slug is the one LeetCode sends, not one made from the title ("Pascal's Triangle" is
 * `pascals-triangle`), and everything in it that is not a letter, a digit or a hyphen becomes a hyphen, so that it
 * cannot name a path outside the folder. A number that is not a whole number (`parseInt` gives NaN for an id that
 * does not begin with a number) is left out: the file is then named by its slug alone.
 */
export function solutionFileName(problemNumber: number, titleSlug: string): string {
  const slug = `${titleSlug.replace(/[^A-Za-z0-9-]/g, '-')}.${FILE_EXTENSION}`;
  return Number.isInteger(problemNumber) ? `${problemNumber}-${slug}` : slug;
}

/**
 * The folder the problem files go into, as an absolute path, or undefined when there is none. `setting` is
 * `leetcode.workspaceFolder`: an absolute path, used as it is, or a path inside the workspace's first folder. Empty
 * or blank: a folder named `leetcode` in the workspace's first folder. `workspaceFolders` are the workspace's
 * folders as absolute paths, in the order VS Code lists them.
 */
export function solutionFolder(setting: string, workspaceFolders: readonly string[]): string | undefined {
  const configured = setting.trim();
  if (isAbsolute(configured)) {
    return configured;
  }
  const first = workspaceFolders[0];
  return first === undefined ? undefined : join(first, configured || DEFAULT_FOLDER);
}
