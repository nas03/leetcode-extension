// The command "Fetch LeetCode Problem": the list the user types into, a search once they stop typing, and — when they
// pick a row — the fetch and the insert, through `fetchAndInsert`. The list and the delay are injected, and so is
// everything the command shows: a test drives it with a list of its own and a crawler that never reaches LeetCode.
import * as vscode from 'vscode';
import { fetchAndInsert, FetchAndInsertDeps, noEditorMessage, ProblemSelection } from './fetchAndInsert';
import { pickedProblem } from './pickedProblem';
import type { LeetCodeCrawler, LeetCodeProblemInfo } from './leetcodeCrawler';

/** What the command needs of the crawler: the search, and the fetch of a picked problem. */
export type PickCrawler = Pick<LeetCodeCrawler, 'searchProblems' | 'fetchProblem'>;

/**
 * The part of a QuickPick that the command uses. VS Code's own is one — `quickPickOfVSCode` below is declared to
 * return this type, so the compiler holds it to that — and so is an object a test makes: one it types into,
 * picks from and closes itself.
 */
export interface ProblemList {
  placeholder: string | undefined;
  matchOnDescription: boolean;
  matchOnDetail: boolean;
  busy: boolean;
  items: readonly vscode.QuickPickItem[];
  selectedItems: readonly vscode.QuickPickItem[];
  show(): void;
  dispose(): void;
  onDidChangeValue(listener: (value: string) => unknown): vscode.Disposable;
  onDidAccept(listener: () => unknown): vscode.Disposable;
  onDidHide(listener: () => unknown): vscode.Disposable;
}

/** What the command needs beyond the crawler. Each has a default of VS Code's own. */
export type PickProblemDeps = Omit<FetchAndInsertDeps, 'fetchProblem'> & {
  /** Makes the list the user types into. Default: `vscode.window.createQuickPick()`. */
  createQuickPick?(): ProblemList;
  /** How long, in milliseconds, the command waits after a keystroke before it searches. Default: 300. */
  searchDelay?: number;
};

/** VS Code's own list, when the command is given no other. */
const quickPickOfVSCode = (): ProblemList => vscode.window.createQuickPick();

/** A problem as a row of the list: what the user reads, and what the fetch needs. */
interface ProblemRow extends vscode.QuickPickItem {
  problemNumber: number;
  problemName: string;
  titleSlug: string;
}

function isProblemRow(item: vscode.QuickPickItem | undefined): item is ProblemRow {
  return item !== undefined && 'problemNumber' in item && 'problemName' in item && 'titleSlug' in item;
}

/**
 * The row a failed search leaves in the list: its label says that this is no problem, and under it stands the
 * cause. One failure is one row, not one toast per search. `alwaysShow` keeps the row listed whatever is typed
 * (VS Code hides the rows that do not match what is typed), and as it is no `ProblemRow`, Enter on it fetches nothing.
 */
function failureRow(cause: string): vscode.QuickPickItem {
  return { label: 'Search error', detail: cause, alwaysShow: true };
}

/**
 * A problem as a row of the list. The number is padded with zeros so that an alphabetical sort is a numerical
 * sort too: "0001. Two Sum", "0010. Regular Expression Matching".
 */
function toRow(problem: LeetCodeProblemInfo): ProblemRow {
  // What a pick hands over is on the row (`pickedProblem`): the list resolves with it when the row is picked
  return {
    ...pickedProblem(problem),
    label: `${problem.questionId.padStart(4, '0')}. ${problem.title}`,
    description: `Difficulty: ${problem.difficulty}`,
    detail: problem.titleSlug,
  };
}

/**
 * Runs the command with `crawler`: shows the list, searches once the user stops typing, and, when they pick a
 * problem, fetches it and inserts it at the top of the editor that was active when the command ran
 * (`fetchAndInsert`) — whichever file is in front by then. With no editor at all, the command reports that and
 * ends before the list opens. Resolves once the list is closed and, when a problem was picked, its fetch and
 * insert are done. A search that fails leaves one row in the list that says the cause (`failureRow`); nothing
 * pops up. `deps` replaces the list, the delay and what the command shows (they default to VS Code's own), so
 * that a test can drive the command and read what it would have shown.
 */
export async function pickAndFetchProblem(crawler: PickCrawler, deps: PickProblemDeps = {}): Promise<void> {
  const { createQuickPick = quickPickOfVSCode, searchDelay = 300 } = deps;
  const showErrorMessage = deps.showErrorMessage ?? ((message: string) => vscode.window.showErrorMessage(message));

  // Read before the list opens: the problem goes into the file that is active now, whatever the user does while
  // LeetCode answers. Without an editor the command ends here — there is nothing to search for.
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    showErrorMessage(noEditorMessage);
    return;
  }

  const quickPick = createQuickPick();
  quickPick.placeholder = 'Type problem number, title, or "number. title" (e.g., "1. Two Sum")';
  quickPick.matchOnDescription = false;
  quickPick.matchOnDetail = false;

  let searchTimeout: NodeJS.Timeout | undefined;
  // The number of the search that started last. Only its answer reaches the list: an earlier search that LeetCode
  // answers later would otherwise overwrite the newer rows, and end the wait for them.
  let latestSearch = 0;

  quickPick.onDidChangeValue((value) => {
    clearTimeout(searchTimeout);
    const search = ++latestSearch;

    if (!value || value.trim().length === 0) {
      quickPick.items = [];
      quickPick.busy = false;
      return;
    }

    quickPick.busy = true;

    searchTimeout = setTimeout(async () => {
      try {
        const problems = await crawler.searchProblems(value, 10);
        if (search === latestSearch) {
          quickPick.items = problems.map(toRow);
        }
      } catch (error) {
        if (search === latestSearch) {
          quickPick.items = [failureRow(error instanceof Error ? error.message : String(error))];
        }
      } finally {
        if (search === latestSearch) {
          quickPick.busy = false;
        }
      }
    }, searchDelay);
  });

  // Show initial empty state
  quickPick.items = [];
  quickPick.show();

  const selected = await new Promise<ProblemSelection | undefined>((resolve) => {
    quickPick.onDidAccept(() => {
      const item = quickPick.selectedItems[0];
      if (isProblemRow(item)) {
        resolve({ problemNumber: item.problemNumber, problemName: item.problemName, titleSlug: item.titleSlug });
      } else {
        resolve(undefined);
      }
    });

    quickPick.onDidHide(() => {
      resolve(undefined);
    });
  });

  // The list is gone: an answer still on its way, or a search still waiting for its delay, must not reach it
  clearTimeout(searchTimeout);
  latestSearch++;
  quickPick.dispose();

  if (!selected) {
    return;
  }

  await fetchAndInsert(editor, selected, {
    withProgress: deps.withProgress,
    showErrorMessage,
    showInformationMessage: deps.showInformationMessage,
    fetchProblem: (problem) => crawler.fetchProblem(problem.problemNumber, problem.problemName, problem.titleSlug),
  });
}

/**
 * Registers the command. `crawler` is given so that a test can pass one that never reaches LeetCode.
 */
export function registerFetchProblem(crawler: PickCrawler): vscode.Disposable {
  return vscode.commands.registerCommand('leetcode.fetchProblem', () => pickAndFetchProblem(crawler));
}
