// What makes the Python the extension inserts runnable (BACKLOG P1-5). LeetCode's Python3 starter does not run as it
// is: the body of its method is a line of spaces, which Python refuses, and its annotations name `List`, `Optional` and
// the like, which exist only once `typing` is imported. Pure: no I/O, no `vscode` import.
// Nothing uses this yet: the setting of BACKLOG P1-5c turns it on, and P1-5b builds the calls.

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

/** `code` with `pass` in every body LeetCode left empty: in the place of the blank line after a line that opens a body —
 * `OPENER`, a line of spaces is blank too —, four spaces deeper than that line; and after such a line that is the last of
 * `code`. A blank line after any other line stays. */
function withPassBodies(code: string): string {
  const lines = code.split('\n');
  const filled = lines.map((line, index) => {
    const opener = lines[index - 1];
    return opener !== undefined && OPENER.test(opener) && line.trim() === '' ? `${indentation(opener)}${INDENT}pass` : line;
  });
  const last = lines[lines.length - 1];
  if (last !== undefined && OPENER.test(last)) {
    filled.push(`${indentation(last)}${INDENT}pass`);
  }
  return filled.join('\n');
}

/**
 * The text that stands below a problem's docstring in a file made runnable (BACKLOG P1-5a): `from typing import *`, a
 * blank line, then `code` — LeetCode's starter — with `pass` in every empty body (`withPassBodies`) and without the blank
 * lines at its end. `calls` are statements, one per line, in the order given: with at least one, two blank lines and
 * `if __name__ == "__main__":` follow, each call indented by four spaces under it; with none, the text ends with the code.
 */
export function runnableCode(code: string, calls: readonly string[]): string {
  const filled = withPassBodies(code).replace(/\s+$/, '');
  if (calls.length === 0) {
    return `${TYPING_IMPORT}\n\n${filled}`;
  }
  return [TYPING_IMPORT, '', filled, '', '', MAIN_GUARD, ...calls.map(call => `${INDENT}${call}`)].join('\n');
}
