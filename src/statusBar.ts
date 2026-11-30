// The status-bar item that runs "LeetCode: Fetch Problem" (BACKLOG P1-8b): one click, without the Command Palette or the
// chord. `contributes` has no place for a status-bar item, so it is made here, with its text as a literal of this module. The
// extension activates on `onStartupFinished` (a human's decision, 2026-11-30), so the item is there once VS Code has started.
import * as vscode from 'vscode';

/** What the item shows: `$(code)` is the codicon VS Code draws in its place. */
export const STATUS_BAR_TEXT = '$(code) LeetCode';

/** What the item shows on hover. */
export const STATUS_BAR_TOOLTIP = 'LeetCode: Fetch Problem';

/** The command a click on the item runs. */
export const STATUS_BAR_COMMAND = 'leetcode.fetchProblem';

/**
 * Makes the item, on the left of the status bar, and shows it. The caller disposes of it: `activate` pushes it to the
 * extension's subscriptions, so it goes with the extension.
 */
export function createFetchStatusBarItem(): vscode.StatusBarItem {
  const item = vscode.window.createStatusBarItem('leetcode.fetchProblem', vscode.StatusBarAlignment.Left);
  // The name the status bar's own context menu lists the item under, where a user can hide it
  item.name = 'LeetCode';
  item.text = STATUS_BAR_TEXT;
  item.tooltip = STATUS_BAR_TOOLTIP;
  item.command = STATUS_BAR_COMMAND;
  item.show();
  return item;
}
