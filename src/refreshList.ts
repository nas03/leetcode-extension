// The command "LeetCode: Refresh Problem List" (BACKLOG P0-10f): LeetCode's problem list, fetched again whatever the
// list kept for 24 hours says, so that a problem published since it was fetched is found. Every search runs over the
// list the crawler keeps, and nothing asks for it again before it is a day old. The crawler does the fetch
// (`refreshProblemList`); the progress and the messages can be replaced through `deps`, as the other commands' can, so
// that a test reads what would have been shown.
import * as vscode from 'vscode';
import type { FetchAndInsertDeps } from './fetchAndInsert';
import { LeetCodeError } from './leetcodeApi';
import type { LeetCodeCrawler, ListCancellation } from './leetcodeCrawler';

/** What the command needs of the crawler: the fetch of the list again. */
export type RefreshListCrawler = Pick<LeetCodeCrawler, 'refreshProblemList'>;

/** The task the command runs under its progress: it is handed the progress and the token of its Cancel button, as VS Code hands them. */
export type CancellableProgressTask = (progress: vscode.Progress<{ increment?: number; message?: string }>, token: ListCancellation) => Promise<void>;

/**
 * What the command shows. Each has a default of VS Code's own: `withProgress` is VS Code's progress notification, with a Cancel
 * button (BACKLOG P2-98) whose token the task is handed.
 */
export type RefreshListDeps = Pick<FetchAndInsertDeps, 'showErrorMessage' | 'showInformationMessage'> & {
  withProgress?(task: CancellableProgressTask): Thenable<void>;
};

/**
 * Runs the command with `crawler`: asks LeetCode for the problem list again and keeps it, whatever the list kept so
 * far says, then reports how many problems it holds. When LeetCode does not deliver it, the command reports the cause
 * and the list kept so far stays. Cancel on its progress stops the download and shows nothing: the list kept so far stays
 * (BACKLOG P2-98). No file needs to be open. `deps` replaces what the command shows (it defaults to
 * VS Code's own), so that a test can read it instead of showing it.
 */
export async function refreshProblemList(crawler: RefreshListCrawler, deps: RefreshListDeps = {}): Promise<void> {
  const withProgress = deps.withProgress ?? ((task) =>
    vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Refreshing the problem list...', cancellable: true }, task));
  const showErrorMessage = deps.showErrorMessage ?? ((message: string) => vscode.window.showErrorMessage(message));
  const showInformationMessage = deps.showInformationMessage ?? ((message: string) => vscode.window.showInformationMessage(message));

  await withProgress(async (progress, token) => {
    try {
      progress.report({ increment: 0, message: 'Downloading the problem list from LeetCode...' });
      const problems = await crawler.refreshProblemList(token);
      progress.report({ increment: 100, message: 'Done!' });
      showInformationMessage(`Problem list refreshed: ${problems.length} problems.`);
    } catch (error) {
      // Cancelled by the user: no failure to report
      if (error instanceof LeetCodeError && error.kind === 'cancelled') {
        return;
      }
      showErrorMessage(`Error: ${error instanceof Error ? error.message : String(error)}`);
    }
  });
}

/**
 * Registers the command. `crawler` is given so that a test can pass one that never reaches LeetCode.
 */
export function registerRefreshProblemList(crawler: RefreshListCrawler): vscode.Disposable {
  return vscode.commands.registerCommand('leetcode.refreshProblemList', () => refreshProblemList(crawler));
}
