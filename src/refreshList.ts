// The command "LeetCode: Refresh Problem List" (BACKLOG P0-10f): LeetCode's problem list, fetched again whatever the
// list kept for 24 hours says, so that a problem published since it was fetched is found. Every search runs over the
// list the crawler keeps, and nothing asks for it again before it is a day old. The crawler does the fetch
// (`refreshProblemList`); the progress and the messages can be replaced through `deps`, as the other commands' can, so
// that a test reads what would have been shown.
import * as vscode from 'vscode';
import type { FetchAndInsertDeps } from './fetchAndInsert';
import type { LeetCodeCrawler } from './leetcodeCrawler';

/** What the command needs of the crawler: the fetch of the list again. */
export type RefreshListCrawler = Pick<LeetCodeCrawler, 'refreshProblemList'>;

/** What the command shows. Each has a default of VS Code's own. */
export type RefreshListDeps = Pick<FetchAndInsertDeps, 'withProgress' | 'showErrorMessage' | 'showInformationMessage'>;

/**
 * Runs the command with `crawler`: asks LeetCode for the problem list again and keeps it, whatever the list kept so
 * far says, then reports how many problems it holds. When LeetCode does not deliver it, the command reports the cause
 * and the list kept so far stays. No file needs to be open. `deps` replaces what the command shows (it defaults to
 * VS Code's own), so that a test can read it instead of showing it.
 */
export async function refreshProblemList(crawler: RefreshListCrawler, deps: RefreshListDeps = {}): Promise<void> {
  const withProgress = deps.withProgress ?? ((task) =>
    vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Refreshing the problem list...', cancellable: false }, task));
  const showErrorMessage = deps.showErrorMessage ?? ((message: string) => vscode.window.showErrorMessage(message));
  const showInformationMessage = deps.showInformationMessage ?? ((message: string) => vscode.window.showInformationMessage(message));

  await withProgress(async (progress) => {
    try {
      progress.report({ increment: 0, message: 'Downloading the problem list from LeetCode...' });
      const problems = await crawler.refreshProblemList();
      progress.report({ increment: 100, message: 'Done!' });
      showInformationMessage(`Problem list refreshed: ${problems.length} problems.`);
    } catch (error) {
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
