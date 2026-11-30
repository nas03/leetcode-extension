// The list of "LeetCode: Fetch Problem": the user types into it, a search runs once they stop typing, and a pick hands
// the problem on. This command then fetches it and inserts it (`fetchAndInsert`); "LeetCode: New Problem File" puts it
// into a file of its own (src/newFile.ts) and shows the same list. The problem is fetched in the language the setting
// `leetcode.language` and the language of the active file choose (`problemLanguage`, src/text/languages.ts; BACKLOG P1-1d). The
// list, the delay, the setting and everything a command shows are injected, so a test drives it with a list of its own and a
// crawler that never reaches LeetCode.
import * as vscode from 'vscode';
import { fetchAndInsert, FetchAndInsertDeps, noEditorMessage, ProblemSelection } from './fetchAndInsert';
import { languageSetting } from './languageSetting';
import { pickedProblem } from './pickedProblem';
import { parseSearchQuery } from './search/query';
import type { LeetCodeCrawler, LeetCodeProblemInfo } from './leetcodeCrawler';
import { problemLanguage, unsupportedLanguageMessage } from './text/languages';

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

/**
 * What a command that shows the list needs beyond the crawler: the list and the delay (`pickProblem`), the setting that names the
 * language (`pickAndFetchProblem` alone), and what the fetch command shows once a problem is picked and where it puts the problem
 * (`insertPositionSetting`). Each has a default of VS Code's own.
 */
export type PickProblemDeps = Omit<FetchAndInsertDeps, 'fetchProblem'> & {
  /** Makes the list the user types into. Default: `vscode.window.createQuickPick()`. */
  createQuickPick?(): ProblemList;
  /** How long, in milliseconds, the command waits after a keystroke before it searches. Default: 300. */
  searchDelay?: number;
  /** Reads the setting `leetcode.language`, as VS Code holds it. Default: `languageSetting` (src/languageSetting.ts). */
  languageSetting?(): unknown;
};

/** What the list itself needs: the list and the delay. `pickProblem` takes no more than this. */
export type PickListDeps = Pick<PickProblemDeps, 'createQuickPick' | 'searchDelay'>;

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
 *
 * `alwaysShow` is for the rows of a search typed with a difficulty prefix ("e:", "m:", "h:"; BACKLOG P1-3). VS Code's list
 * hides every row whose line does not match what is typed, and no line of a problem contains the prefix: unmarked, such a
 * search lists nothing. Marked, its rows stay whatever is typed, as the row of a failed search does, and the search alone
 * filters. The rows of every other search are left to VS Code's filter.
 */
function toRow(problem: LeetCodeProblemInfo, alwaysShow: boolean): ProblemRow {
  // What a pick hands over is on the row (`pickedProblem`): the list resolves with it when the row is picked
  const row: ProblemRow = {
    ...pickedProblem(problem),
    label: `${problem.questionId.padStart(4, '0')}. ${problem.title}`,
    description: `Difficulty: ${problem.difficulty}`,
    detail: problem.titleSlug,
  };
  if (alwaysShow) {
    row.alwaysShow = true;
  }
  return row;
}

/**
 * Runs the command with `crawler`: shows the list (`pickProblem`) and, when the user picks a problem, fetches it and
 * inserts it into the editor that was active when the command ran (`fetchAndInsert`) — at the top of its document, or
 * where the cursor is as the setting `leetcode.insertPosition` says —, whichever file is in front by then. The
 * problem is fetched in the language the setting `leetcode.language` and the language of that
 * editor's document choose (`problemLanguage`): the one the setting names, whatever the document's; under `auto`, the
 * setting's default, the document's language, and Python3 for a document in a language the extension does not write in.
 *
 * With no editor at all, the command reports that and ends before the list opens; so it does when the setting names no
 * language the extension supports. Resolves once the list is closed and, when a problem was picked, its fetch and
 * insert are done. `deps` replaces the list, the delay, the setting and what the command shows (they default to VS
 * Code's own), so that a test can drive the command and read what it would have shown.
 */
export async function pickAndFetchProblem(crawler: PickCrawler, deps: PickProblemDeps = {}): Promise<void> {
  const showErrorMessage = deps.showErrorMessage ?? ((message: string) => vscode.window.showErrorMessage(message));

  // Read before the list opens: the problem goes into the file that is active now, whatever the user does while
  // LeetCode answers. Without an editor the command ends here — there is nothing to search for.
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    showErrorMessage(noEditorMessage);
    return;
  }

  // The language is chosen from that same document, here and not after the pick: the problem is written in the language of
  // the file it goes into, whatever the user does meanwhile. A setting that names no language the extension supports is
  // reported here, before the list opens: nothing is then searched for
  const choice = problemLanguage((deps.languageSetting ?? languageSetting)(), editor.document.languageId);
  if ('unsupported' in choice) {
    showErrorMessage(unsupportedLanguageMessage(choice.unsupported));
    return;
  }

  const selected = await pickProblem(crawler, deps);
  if (!selected) {
    return;
  }

  await fetchAndInsert(editor, selected, {
    withProgress: deps.withProgress,
    insertPositionSetting: deps.insertPositionSetting,
    showErrorMessage,
    showInformationMessage: deps.showInformationMessage,
    fetchProblem: (problem) => crawler.fetchProblem(problem.problemNumber, problem.problemName, problem.titleSlug, choice.language.slug),
  });
}

/**
 * Shows the list with `crawler` and resolves with the problem picked — LeetCode's number, the title and LeetCode's own
 * slug, as the search returned them (`pickedProblem`) — or with undefined when the list is closed without a pick: with
 * Escape, on an empty list or on the row of a failed search, which is no problem. A search that fails leaves that one
 * row, which says the cause (`failureRow`); nothing pops up. Resolves once the list is closed, and an answer still on
 * its way then reaches nothing.
 *
 * Typed with a difficulty prefix ("e:", "m:", "h:"), a search runs over the problems of that difficulty alone — read by the
 * search (`searchProblemList`), as the rest of the query is —, and its rows stay listed whatever is typed (`toRow`).
 */
export async function pickProblem(crawler: PickCrawler, deps: PickListDeps = {}): Promise<ProblemSelection | undefined> {
  const { createQuickPick = quickPickOfVSCode, searchDelay = 300 } = deps;

  const quickPick = createQuickPick();
  quickPick.placeholder = 'Number, title or "number. title"; e:, m: or h: first for a difficulty';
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
          // The rows of a search typed with a difficulty prefix are shown whatever is typed: the search has filtered by it,
          // and VS Code's own filter would hide them all, as no line contains the prefix (`toRow`)
          quickPick.items = problems.map(problem => toRow(problem, parseSearchQuery(value).difficulty !== null));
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

  return selected;
}

/**
 * Registers the command. `crawler` is given so that a test can pass one that never reaches LeetCode.
 */
export function registerFetchProblem(crawler: PickCrawler): vscode.Disposable {
  return vscode.commands.registerCommand('leetcode.fetchProblem', () => pickAndFetchProblem(crawler));
}
