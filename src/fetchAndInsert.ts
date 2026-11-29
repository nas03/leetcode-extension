// What a command does once it has a problem, picked or looked up as today's challenge: fetch the problem,
// format it and insert it at the top of an editor. The fetch is injected, and so is everything the seam shows
// (progress, messages): a test drives it with a fake fetch and reads what it would have shown, without
// reaching LeetCode.
import * as vscode from 'vscode';
import type { LeetCodeProblem } from './leetcodeCrawler';
import { formatProblemContent } from './text/python';

/**
 * The problem the user picked: LeetCode's number, its title and LeetCode's own slug — the one the search returned, which
 * a file of the problem's own is named after (`solutionFileName`), so a pick cannot be without one.
 */
export interface ProblemSelection {
  problemNumber: number;
  problemName: string;
  titleSlug: string;
}

/** A task that reports its progress, as VS Code passes one to `window.withProgress`. */
export type ProgressTask = (progress: vscode.Progress<{ increment?: number; message?: string }>) => Promise<void>;

/** What `fetchAndInsert` needs from the rest of the extension. The UI functions default to VS Code's own. */
export interface FetchAndInsertDeps<TProblem = ProblemSelection> {
  /**
   * Fetches the problem to insert: the one that was picked, or whichever `problem` otherwise stands for.
   * Rejects when LeetCode cannot provide it.
   */
  fetchProblem(problem: TProblem): Promise<LeetCodeProblem>;
  /**
   * Runs `task` under a progress indicator and settles when it is done. Default: VS Code's progress notification.
   * `Thenable` is what VS Code's `withProgress` returns, so a fake can hand the task straight to it.
   */
  withProgress?(task: ProgressTask): Thenable<void>;
  /** Default: `vscode.window.showErrorMessage`. */
  showErrorMessage?(message: string): unknown;
  /** Default: `vscode.window.showInformationMessage`. */
  showInformationMessage?(message: string): unknown;
}

/**
 * Fetch the problem — the one that was picked, or the one the given fetch looks up — and insert it, as a
 * Python docstring followed by its starter code, at the top of `editor()`'s document. A failed fetch or a
 * missing editor is reported as an error message, and nothing is inserted then. `editor` is a function
 * because the editor is read once the fetch is done.
 */
export async function fetchAndInsert<TProblem>(
  editor: () => vscode.TextEditor | undefined,
  problem: TProblem,
  deps: FetchAndInsertDeps<TProblem>,
): Promise<void> {
  const withProgress = deps.withProgress ?? ((task: ProgressTask) =>
    vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Fetching LeetCode problem...', cancellable: false }, task));
  const showErrorMessage = deps.showErrorMessage ?? ((message: string) => vscode.window.showErrorMessage(message));
  const showInformationMessage = deps.showInformationMessage ?? ((message: string) => vscode.window.showInformationMessage(message));

  await withProgress(async (progress) => {
    try {
      progress.report({ increment: 0, message: 'Connecting to LeetCode...' });

      const fetched = await deps.fetchProblem(problem);

      progress.report({ increment: 50, message: 'Problem fetched, inserting into editor...' });

      const target = editor();
      if (!target) {
        showErrorMessage('No active editor found. Please open a file first.');
        return;
      }

      // Insert at the beginning of the file
      await target.edit((editBuilder) => {
        editBuilder.insert(new vscode.Position(0, 0), formatProblemContent(fetched));
      });

      progress.report({ increment: 100, message: 'Done!' });

      showInformationMessage(`Successfully fetched problem: ${fetched.title} (${fetched.difficulty})`);
    } catch (error) {
      showErrorMessage(`Error: ${error instanceof Error ? error.message : String(error)}`);
    }
  });
}
