// The command "LeetCode: Fetch Daily Problem": no QuickPick, and nothing is picked. Today's daily coding
// challenge is looked up and inserted the way a picked problem is — through `fetchAndInsert`, whose fetch
// does the lookup.
import * as vscode from 'vscode';
import { FetchAndInsertDeps, fetchAndInsert } from './fetchAndInsert';
import type { LeetCodeCrawler } from './leetcodeCrawler';

/** What the command shows. The fetch is not among it: that is always the crawler's `fetchDailyProblem`. */
export type DailyCommandDeps = Pick<FetchAndInsertDeps, 'withProgress' | 'showErrorMessage' | 'showInformationMessage'>;

/**
 * Runs the command with `crawler`: looks up today's daily coding challenge and inserts it at the top of the
 * active editor, with the progress, the messages and the errors of a picked problem. `deps` replaces what
 * the command shows (it defaults to VS Code's own), so that a test can read it instead of showing it.
 */
export async function fetchDailyProblem(crawler: Pick<LeetCodeCrawler, 'fetchDailyProblem'>, deps: DailyCommandDeps = {}): Promise<void> {
  // Nothing was picked: the fetch looks the challenge up itself, so no problem is handed to it
  await fetchAndInsert(() => vscode.window.activeTextEditor, undefined, {
    ...deps,
    fetchProblem: () => crawler.fetchDailyProblem(),
  });
}

/**
 * Registers the command. `crawler` is given so that a test can pass one that never reaches LeetCode.
 */
export function registerFetchDailyProblem(crawler: Pick<LeetCodeCrawler, 'fetchDailyProblem'>): vscode.Disposable {
  return vscode.commands.registerCommand('leetcode.fetchDailyProblem', () => fetchDailyProblem(crawler));
}
