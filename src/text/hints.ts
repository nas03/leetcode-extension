// What "LeetCode: Show Hints" shows a hint as, and how it names the problem whose hints it asks for (BACKLOG P1-10f). Pure: no I/O, no `vscode`
// import, so that vitest reads it. The function of the command is built over it (src/showHints.ts, BACKLOG P1-10g).
import { noIcons } from './icons';

/**
 * The most characters a row of a hint holds. A row of a list in VS Code is one line, cut off at the width of the list, so rows are kept short enough to
 * be read in full whatever the font — 50 characters, chosen and not measured in VS Code (a fact for a human to see: BACKLOG P1-10g, its Notes).
 */
const ROW_WIDTH = 50;

/**
 * The rows a hint becomes. Its words — whatever spaces, tabs or line breaks separate them — are run into one paragraph and wrapped at the spaces into
 * rows of at most 50 characters: a row takes a word when it fits with the space before it, and the next row begins with that word otherwise. A word
 * longer than 50 characters would be cut off by the list, so it is cut here instead, between code points and never inside one: the row before it ends,
 * the word fills rows of 50 characters to its last one, and that last one is a row of its own, so that no row starts with the end of a word. A hint
 * that is blank — empty, or spaces alone — gives no row. The wrap counts what `length` counts, the units of UTF-16, of the hint as it came, and a cut
 * counts code points: a row never holds more than 50 characters of the hint, and where it meets characters of two units it holds fewer.
 *
 * The wrap over, each row goes through `noIcons` (src/text/icons.ts; BACKLOG P2-23b): a hint is LeetCode's text, and VS Code reads `$(name)` in the
 * label of a row as an icon and drops the name from the text (CLAUDE.md, Gotchas). The zero-width space that is put in draws nothing, so a row is
 * still as wide as what it holds of the hint; put in before the wrap it would count a character, and a row would hold one character less of the hint
 * for each `$(` in it. Where a cut parts a `$(` — a `$` ending one row and the `(` starting the next — no row holds one, and nothing is made harmless.
 */
export function hintRows(hint: string): string[] {
  const rows: string[] = [];
  let row = '';
  for (const word of hint.split(/\s+/)) {
    if (word === '') {
      continue;
    }
    const characters = Array.from(word);
    if (characters.length > ROW_WIDTH) {
      if (row !== '') {
        rows.push(row);
        row = '';
      }
      for (let at = 0; at < characters.length; at += ROW_WIDTH) {
        rows.push(characters.slice(at, at + ROW_WIDTH).join(''));
      }
      continue;
    }
    if (row === '') {
      row = word;
    } else if (row.length + 1 + word.length <= ROW_WIDTH) {
      row += ` ${word}`;
    } else {
      rows.push(row);
      row = word;
    }
  }
  if (row !== '') {
    rows.push(row);
  }
  return rows.map(noIcons);
}

/** A row of the list of hints: its text, and — on the first row of a hint alone — which hint it is, counted from the first one LeetCode lists. */
export interface HintRow {
  label: string;
  hint?: number;
}

/**
 * The rows of the list once `shown` hints are revealed, from the first one LeetCode lists: the rows of each hint one after the other, in the order of
 * its text, and the newest hint on top — the one just revealed, which is the one to read. The first row of a hint is tagged with its number; a hint
 * that is blank gives no row, and so no tag: its number is missing from the list. All the hints for a `shown` past the last, and none for none or less.
 */
export function hintList(hints: readonly string[], shown: number): HintRow[] {
  // Reversed as hints, not as rows: the rows of one hint keep the order of its text
  return hints.slice(0, Math.max(0, shown))
    .map((hint, index) => hintRows(hint).map((label, row) => ({ label, ...(row === 0 ? { hint: index + 1 } : {}) })))
    .reverse()
    .flat();
}

/**
 * The slug in the address of a problem's page on LeetCode: the text after the last `problems/` of the address's path — the part before a
 * `?` or a `#` —, up to a slash, a `?`, a `#` or the end. `https://leetcode.com/problems/two-sum/` gives `two-sum`, as the addresses the
 * crawler writes are made (`problemUrl`, src/leetcodeCrawler.ts), and so does the address without its last slash. A path may stand before
 * `problems/`, an empty part too: the address of a problem's page in a contest, `https://leetcode.com/contest/<contest>/problems/<slug>/`,
 * written by hand in a `URL:` line — no file the extension writes holds one —, gives the problem's slug (BACKLOG P2-83). Of the `problems/` of
 * a path the last one with text after it is read: `https://leetcode.com/problems/two-sum/problems/` gives `two-sum`, and
 * `https://leetcode.com/problems/`, with nothing after its only one, gives `undefined`. The host is not looked at: the address is LeetCode's
 * when the crawler wrote it, and the user's when the `URL:` line was written by hand. That line `formatProblemContent`
 * writes — with `leetcode.showHeader` on — into the comments of any language (src/text/python.ts); `docstringUrl` reads
 * it back from a Python docstring alone and `problemUrl` from every syntax `LANGUAGES` names (BACKLOG P2-67). Any other
 * address, and no address, give `undefined`.
 */
export function problemSlug(url: string | undefined): string | undefined {
  // What stands before `problems/` is taken as long as it can be, so that of a path holding `problems/` more than once the last with text after it is read
  return url?.match(/^https?:\/\/[^/?#]+(?:\/[^?#]*)?\/problems\/([^/?#]+)/)?.[1];
}
