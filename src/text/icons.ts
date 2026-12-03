// What a QuickPick makes of `$(…)`: text from without, shown as it came (BACKLOG P2-23a). Pure: no I/O, no `vscode` import, so that
// vitest reads it. The commands that put text from without into a row of a list call it where they make the row.

/** A zero-width space (U+200B), written by its code: typed into a source, it shows as nothing (CLAUDE.md, Gotchas). */
const ZERO_WIDTH_SPACE = String.fromCharCode(0x200b);

/**
 * `text` for a row of a QuickPick, with every `$(` in it made harmless. VS Code reads `$(name)` in a row's label, in its
 * description and in its detail as a theme icon: the name is drawn as the icon and is gone from the text, and so is a name it has no
 * icon for (CLAUDE.md, Gotchas). So text from without — LeetCode's, the network's, a line of the user's own file — that holds `$(` would
 * not be shown as it came. A zero-width space is put between the `$` and the `(` of each: VS Code then finds no `$(`, and draws the text
 * as it came, to the eye. Text without `$(` is returned as it is, and a `$` with no parenthesis after it is left where it is. What this
 * returns holds no `$(`, so of its own answer it makes the same again.
 */
export function noIcons(text: string): string {
  return text.replace(/\$\(/g, () => `$${ZERO_WIDTH_SPACE}(`);
}