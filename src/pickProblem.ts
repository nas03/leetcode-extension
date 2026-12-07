// The list of "LeetCode: Fetch Problem": the user types into it, a search runs once they stop typing, and a pick hands
// the problem on. This command then fetches it and inserts it (`fetchAndInsert`); "LeetCode: New Problem File" puts it
// into a file of its own (src/newFile.ts) and shows the same list. The problem is fetched in the language the setting
// `leetcode.language` and the language of the active file choose (`problemLanguage`, src/text/languages.ts; BACKLOG P1-1d). The
// list, the delay, the setting and everything a command shows are injected, so a test drives it with a list of its own and a
// crawler that never reaches LeetCode.
import * as vscode from 'vscode';
import { FAVOURITES_STORE_KEY, Favourite, favouritesAsListed, favouritesFirst, favouritesOf, FavouritesStore, isStarred, toggledFavourites } from './favourites';
import { fetchAndInsert, FetchAndInsertDeps, isOutputChannel, isTerminalBuffer, noEditorMessage, outputPanelMessage, terminalBufferMessage, ProblemSelection } from './fetchAndInsert';
import { languageSetting } from './languageSetting';
import { pickedProblem } from './pickedProblem';
import { parseSearchQuery } from './search/query';
import type { LeetCodeCrawler, LeetCodeProblemInfo } from './leetcodeCrawler';
import { noIcons } from './text/icons';
import { problemLanguage, unsupportedLanguageMessage } from './text/languages';

/**
 * What the command needs of the crawler: the search, the fetch of a picked problem, the problem list it keeps for the rows of
 * the favourites (BACKLOG P2-122), and whether it keeps one — for the row that says a search waits for its download (BACKLOG
 * P2-49). The last two are optional: a crawler a test makes may lack them; the favourites are then listed as they were kept, and
 * the list says nothing of a wait for the problem list — as it does of a `keepsProblemList` that throws (`waitsForProblemList`, BACKLOG P2-367).
 */
export type PickCrawler = Pick<LeetCodeCrawler, 'searchProblems' | 'fetchProblem'> & Partial<Pick<LeetCodeCrawler, 'keptProblemList' | 'keepsProblemList'>>;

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
  /** The focused row, which a click on a star leaves focused (BACKLOG P1-6), as the row that says a search waits for the problem list does when it comes and when it goes (BACKLOG P2-366). Optional, as the two below. */
  activeItems?: readonly vscode.QuickPickItem[];
  /** Whether new rows keep the list where it was scrolled to: set while a star is shown, and while that row comes or goes with the same problem focused. */
  keepScrollPosition?: boolean;
  /** A button of a row was clicked: the star (BACKLOG P1-6). Optional: a list without it offers no star. */
  onDidTriggerItemButton?(listener: (event: vscode.QuickPickItemButtonEvent<vscode.QuickPickItem>) => unknown): vscode.Disposable;
}

/**
 * What a command that shows the list needs beyond the crawler: the list and the delay (`pickProblem`), the setting that names the
 * language (`pickAndFetchProblem` alone), and what the fetch command shows once a problem is picked and where it puts the problem
 * (`insertPositionSetting`). Each has a default of VS Code's own.
 */
// `beforeEdit` stays out: it is the seam's step for the suite (BACKLOG P2-181), which no command gives
export type PickProblemDeps = Omit<FetchAndInsertDeps, 'fetchProblem' | 'beforeEdit'> & {
  /** Makes the list the user types into. Default: `vscode.window.createQuickPick()`. */
  createQuickPick?(): ProblemList;
  /**
   * How long, in milliseconds, the command waits after a keystroke before it searches. Default: 50 (BACKLOG P2-54) — 300 until then, from
   * when every search asked LeetCode; a search over the kept problem list asks for nothing.
   */
  searchDelay?: number;
  /** Reads the setting `leetcode.language`, as VS Code holds it. Default: `languageSetting` (src/languageSetting.ts). */
  languageSetting?(): unknown;
  /**
   * Where the favourites are kept (BACKLOG P1-6): given, every row has a star that stars or unstars its problem, the favourites
   * come first in a search's rows and are listed before anything is typed. Default: none — no star, and no favourites listed.
   * The registered commands give the store `activate` hands over (`useFavourites`).
   */
  favourites?: FavouritesStore;
};

/** What the list itself needs: the list, the delay, the favourites and the message Enter on a failed search's row shows (`failureRow`). `pickProblem` takes no more than this. */
export type PickListDeps = Pick<PickProblemDeps, 'createQuickPick' | 'searchDelay' | 'favourites' | 'showErrorMessage'>;

// The store the registered commands keep the favourites in: this extension's `globalState`, which `activate` hands over
let favouritesOfActivation: FavouritesStore | undefined;

/** Hands over the store the registered commands keep the favourites in (BACKLOG P1-6). `activate` gives its `globalState`. */
export function useFavourites(store: FavouritesStore | undefined): void {
  favouritesOfActivation = store;
}

/** The store the registered commands keep the favourites in; `undefined` until `activate` gave one. */
export function favouritesStore(): FavouritesStore | undefined {
  return favouritesOfActivation;
}

/** The star of a row: full on a favourite, which a click unstars, empty on any other problem, which a click stars. */
function starButton(starred: boolean): vscode.QuickInputButton {
  return starred
    ? { iconPath: new vscode.ThemeIcon('star-full'), tooltip: 'Remove from favourites' }
    : { iconPath: new vscode.ThemeIcon('star-empty'), tooltip: 'Add to favourites' };
}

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
 * The row a failed search leaves in the list: its label says that this is no problem and names Enter, and under it stands
 * the cause — on one line, which VS Code ends with an ellipsis where the cause is longer than the row is wide (BACKLOG P2-22), and with
 * its `$(` made harmless, for VS Code reads `$(name)` in a detail as an icon and drops the name from the text (BACKLOG P2-23a;
 * `noIcons`, src/text/icons.ts). One failure is
 * one row, not one toast per search. `alwaysShow` keeps the row listed whatever is typed (VS Code hides the rows that do not match
 * what is typed), and as it is no `ProblemRow`, Enter on it fetches nothing: it closes the list and shows the cause whole
 * (`pickProblem`). The cause is on the row itself as it came — a notification shows it so, reading no icon of it —, for the row is
 * what Enter hands over.
 */
interface FailureRow extends vscode.QuickPickItem {
  /** The cause, as it came: what Enter shows. */
  cause: string;
}

/** The label of the row of a failed search: it names the key that shows the cause. */
const FAILURE_ROW_LABEL = 'Search error — press Enter to show the whole cause';

function failureRow(cause: string): FailureRow {
  return { label: FAILURE_ROW_LABEL, detail: noIcons(cause), alwaysShow: true, cause };
}

function isFailureRow(item: vscode.QuickPickItem | ProblemSelection | undefined): item is FailureRow {
  return item !== undefined && 'cause' in item;
}

/**
 * The row that says a search waits for LeetCode's problem list (BACKLOG P2-49): the crawler keeps none, so the list is downloaded
 * before the search can answer. The same row in each case that is so (BACKLOG P2-369): the first search of a day, which downloads the
 * list itself; a search asked once the kept list is a day old, which downloads it again; and a search asked while "LeetCode: Refresh
 * Problem List" downloads the list into a crawler that kept nothing — the refresh's download, which the search shares. The detail
 * says each case (BACKLOG P2-369, a human's decision). On the list from the moment such a search is asked until it answers, under the
 * rows the list shows: the favourites listed before anything was typed stay above it — as the command sets the rows; once text is
 * typed VS Code lists the rows that match in an order of its own (BACKLOG P2-410) — and
 * stay pickable, for they are no answer of the search; a row of a failed search gives way to it, as the rows are made again from the
 * problems alone. Like that row it stays listed whatever is typed (`alwaysShow`) and is no `ProblemRow`: Enter on it closes the list and
 * fetches nothing.
 *
 * The label holds no word a search is likely to type — not `list`, `problem` or `download` — (BACKLOG P2-368, a human's decision).
 * Under text that a label holds, VS Code lists the row by its own match among the favourites that match, above one whose line
 * matches worse, and the keystroke after puts the focus on the first row listed: Enter there closed the list on the row, which is
 * no problem. So what the list is and what is waited for is the detail's to say. The first word begins with two letters — `aw` — that no
 * word of the five captured pages' titles begins with, 500 of LeetCode's problems: read on VS Code's own list, letters typed that match a
 * label from its first letter put it above a favourite whose word begins with them (`fe` over `Transaction Fee`, with a label
 * `Fetching…`), where a word of the label's that begins so stays under it (`le`, `ca`, `co`). A label can only be less likely to match,
 * never unable to: VS Code matches the letters typed, a space for a space (BACKLOG P2-306).
 */
function downloadingRow(): vscode.QuickPickItem {
  return {
    label: "Awaiting LeetCode's catalogue",
    detail: "LeetCode's problem list is being downloaded, before the search can answer",
    alwaysShow: true,
  };
}

/**
 * Whether the search asked waits for LeetCode's problem list (BACKLOG P2-49): the crawler's word, read as the search is asked. `current` says
 * that it is the latest search — an older one's word would end the wait a newer search keeps. A crawler that says nothing of the list is
 * answered `false`: one without `keepsProblemList`, and one whose method throws (BACKLOG P2-367). Read in a `try` of its own: thrown into
 * the search's own `try`, it ended the search as a failed one — its message as the row of a failed search — and left the answer, asked for
 * already, awaited by nothing, so a rejection of it was one nothing handled.
 */
function waitsForProblemList(crawler: PickCrawler, current: boolean): boolean {
  if (!current || crawler.keepsProblemList === undefined) {
    return false;
  }
  try {
    return !crawler.keepsProblemList();
  } catch {
    // Said nothing of the list: as a crawler without the method
    return false;
  }
}

/**
 * A problem as a row of the list. The number is padded with zeros so that an alphabetical sort is a numerical
 * sort too: "0001. Two Sum", "0010. Regular Expression Matching".
 *
 * `alwaysShow` is for the rows of a search typed with a difficulty prefix ("e:", "m:", "h:"; BACKLOG P1-3). VS Code's list
 * hides every row whose line does not match what is typed, and no line of a problem contains the prefix: unmarked, such a
 * search lists nothing. Marked, its rows stay whatever is typed, as the row of a failed search does, and the search alone
 * filters. The rows of every other search are left to VS Code's filter.
 *
 * The row says the problem's difficulty, and of a Premium-only problem — LeetCode gives its description to subscribers only, so
 * a pick of it ends in a message — it says so beside it, "Difficulty: Easy (Premium)": before the pick (BACKLOG P2-55, a human's
 * decision). Plain text, for VS Code may read `$(name)` in a row as an icon (BACKLOG P2-23). The problem list alone says it of a
 * problem (`ListedProblem`): a favourite as it was kept does not, and its row says the difficulty alone. LeetCode's title, difficulty
 * and slug go into the three lines of the row with their `$(` made harmless (`noIcons`; BACKLOG P2-23a), for VS Code reads `$(name)`
 * in each of the three as an icon; what a pick hands over — the number, the title and the slug — is as the search returned it.
 */
function toRow(problem: LeetCodeProblemInfo, alwaysShow: boolean, favourites?: readonly Favourite[]): ProblemRow {
  // What a pick hands over is on the row (`pickedProblem`): the list resolves with it when the row is picked
  const premiumOnly = 'paidOnly' in problem && problem.paidOnly === true;
  const row: ProblemRow = {
    ...pickedProblem(problem),
    label: noIcons(`${problem.questionId.padStart(4, '0')}. ${problem.title}`),
    description: noIcons(`Difficulty: ${problem.difficulty}${premiumOnly ? ' (Premium)' : ''}`),
    detail: noIcons(problem.titleSlug),
  };
  if (alwaysShow) {
    row.alwaysShow = true;
  }
  // With the favourites given, a star: a row made without them is as it was before BACKLOG P1-6
  if (favourites !== undefined) {
    row.buttons = [starButton(isStarred(favourites, problem.titleSlug))];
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
 * With no editor at all, the command reports that and ends before the list opens — and with an Output channel as the active editor, which
 * cannot hold the problem (BACKLOG P2-42) —; so it does when the setting names no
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
  // The Output panel focused: VS Code's active editor is then the channel's, which cannot hold the problem (BACKLOG P2-42)
  if (isOutputChannel(editor.document)) {
    showErrorMessage(outputPanelMessage);
    return;
  }
  // The terminal's accessible buffer focused: VS Code's active editor is then that buffer, which is no file of the user's (BACKLOG P2-58)
  if (isTerminalBuffer(editor.document)) {
    showErrorMessage(terminalBufferMessage);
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
 * row, which says the cause (`failureRow`); nothing pops up while the list is open. Enter on that row closes the list and
 * shows the cause whole, once the list is closed, through `deps.showErrorMessage` — VS Code's error notification by default,
 * which stays in its notification centre (BACKLOG P2-424, a human's decision). A search that waits for LeetCode's problem
 * list — the crawler keeps none (`keepsProblemList`) and the search is not one answered from the list saved after a failed
 * download (BACKLOG P2-450), so the list is downloaded first, by the search as the first search of a day does or by a refresh
 * the search shares — is said by one row under the rows the list shows, from the moment it is asked until it answers
 * (`downloadingRow`).
 * Resolves once the list is closed, and an answer still on its way then reaches nothing.
 *
 * Typed with a difficulty prefix ("e:", "m:", "h:"), a search runs over the problems of that difficulty alone — read by the
 * search (`searchProblemList`), as the rest of the query is —, and its rows stay listed whatever is typed (`toRow`) until the next
 * search answers, or until the prefix is typed away: they are then left to VS Code's filter at once (BACKLOG P2-295).
 */
export async function pickProblem(crawler: PickCrawler, deps: PickListDeps = {}): Promise<ProblemSelection | undefined> {
  const { createQuickPick = quickPickOfVSCode, searchDelay = 50, favourites: store } = deps;
  const showErrorMessage = deps.showErrorMessage ?? ((message: string) => vscode.window.showErrorMessage(message));

  const quickPick = createQuickPick();
  quickPick.placeholder = 'Number, title or "number. title"; e:, m: or h: first for a difficulty';
  quickPick.matchOnDescription = false;
  quickPick.matchOnDetail = false;

  let searchTimeout: NodeJS.Timeout | undefined;
  // The number of the search that started last. Only its answer reaches the list: an earlier search that LeetCode
  // answers later would otherwise overwrite the newer rows, and end the wait for them.
  let latestSearch = 0;

  // The favourites as the store holds them now: read at each use, so that a star clicked in another window counts too
  const favourites = (): Favourite[] | undefined => store === undefined ? undefined : favouritesOf(store.get(FAVOURITES_STORE_KEY));
  // The problems the rows show, and whether they stay listed whatever is typed: a click on a star makes the rows again from them
  let shown: { problems: readonly LeetCodeProblemInfo[]; alwaysShow: boolean } = { problems: [], alwaysShow: false };
  // Whether the search asked last waits for LeetCode's problem list (BACKLOG P2-49): the list says so in a row under those it shows
  // (`downloadingRow`), which a click on a star makes again with them
  let waitingForList = false;
  /**
   * The rows of the list, as `problems` and the flag that says whether they stay listed whatever is typed. `again` says that the rows replace
   * others that stood, and by what (BACKLOG P2-366): `'wait'`, the row that says a search waits for the problem list coming or going, or the
   * answer of a search that waited; `'star'`, a star clicked. VS Code puts the focus on the first row it lists and scrolls back to the top
   * whenever rows are set, the same rows made again among them [executed 2026-12-03, macOS arm64, VS Code 1.149.0, the page read through its
   * debugging port], so the problem focused before is looked for among the rows and focused again — VS Code scrolls to a row it is told to
   * focus —, the list kept scrolled where it was meanwhile. For a star the scroll is kept whatever is focused, for the row clicked must not
   * move under the pointer (BACKLOG P1-6). For the wait the scroll is kept only where the focus is given back: where no problem row is focused,
   * or its problem is not among the rows, both are VS Code's — its first row, scrolled to, so that the row Enter takes stays in view —, as at
   * every making of the rows without `again`.
   */
  const showProblems = (problems: readonly LeetCodeProblemInfo[], alwaysShow: boolean, again?: 'wait' | 'star'): void => {
    shown = { problems, alwaysShow };
    const starred = favourites();
    const rows = problems.map(problem => toRow(problem, alwaysShow, starred));
    const next = waitingForList ? [...rows, downloadingRow()] : rows;
    const focused = again === undefined ? undefined : quickPick.activeItems?.[0];
    const refocused = isProblemRow(focused) ? next.find((row) => isProblemRow(row) && row.titleSlug === focused.titleSlug) : undefined;
    if (refocused === undefined && again !== 'star') {
      quickPick.items = next;
      return;
    }
    quickPick.keepScrollPosition = true;
    quickPick.items = next;
    if (refocused !== undefined) {
      quickPick.activeItems = [refocused];
    }
    quickPick.keepScrollPosition = false;
  };
  // Before anything is typed, and once the text is cleared: the favourites, in the order they were starred — each with the title and
  // the difficulty the kept problem list holds for its slug (BACKLOG P2-122) — by the list saved too, from a failed download of the
  // list on (BACKLOG P2-451) —, as it was kept where the list does not hold it. LeetCode
  // is asked for nothing: what the crawler keeps is read, and nothing at all when there is no favourite
  const showFavourites = (): void => {
    const starred = favourites() ?? [];
    showProblems(starred.length === 0 ? starred : favouritesAsListed(starred, crawler.keptProblemList?.()), false);
  };

  quickPick.onDidChangeValue((value) => {
    clearTimeout(searchTimeout);
    const search = ++latestSearch;

    if (!value || value.trim().length === 0) {
      waitingForList = false;
      showFavourites();
      quickPick.busy = false;
      return;
    }

    // The rows stay until the search below answers — a prefixed search's too, as their mark keeps them listed whatever is typed —, and
    // Enter before that takes the row the list shows: clearing them here would blank the list after every keystroke of such a search
    // (BACKLOG P2-86). With the prefix typed away the text left is an ordinary query: the rows are unmarked at once, so that VS Code's
    // own filter narrows them to those whose line matches it, as it does the rows of a search without the prefix (P2-295)
    if (shown.alwaysShow && parseSearchQuery(value).difficulty === null) {
      showProblems(shown.problems, false);
    }
    quickPick.busy = true;

    searchTimeout = setTimeout(async () => {
      try {
        // The favourites that match come first before the search's limit of 10, not only among its 10 rows (BACKLOG P2-120). Read once,
        // so that the search and the order of its rows go by the same favourites
        const starred = favourites() ?? [];
        const answer = crawler.searchProblems(value, 10, new Set(starred.map((favourite) => favourite.titleSlug)));
        // A search waits for LeetCode's problem list when the crawler keeps none: the list is downloaded before it can answer, by the
        // search as the first search of a day does or by a refresh the search shares. The list says so meanwhile (`downloadingRow`), from
        // here — read as the search is asked — until the answer
        // (BACKLOG P2-49); a crawler that says nothing of the list gets no such row: one without the method, or one whose method throws
        // (`waitsForProblemList`, BACKLOG P2-367). The rows stay under it, as they do while any search
        // waits (BACKLOG P2-86). Read anew at each search asked, and the rows made again when the answer changed: a row left by a search
        // whose answer was dropped for a newer one goes with that newer search. The rows made again are the same problems: the focus and the
        // scroll stay where they were, as the rows stay (BACKLOG P2-366)
        const waits = waitsForProblemList(crawler, search === latestSearch);
        if (waits !== waitingForList) {
          waitingForList = waits;
          showProblems(shown.problems, shown.alwaysShow, 'wait');
        }
        const problems = await answer;
        if (search === latestSearch) {
          // A search that waited for the problem list may have left the user the time to walk down the rows: the row focused then stays
          // focused when the answer replaces them, where the answer holds its problem (BACKLOG P2-366). A search that waited for nothing
          // is VS Code's own: its first row is focused, as at any search
          const waited = waitingForList;
          waitingForList = false;
          // The rows of a search typed with a difficulty prefix are shown whatever is typed: the search has filtered by it,
          // and VS Code's own filter would hide them all, as no line contains the prefix (`toRow`)
          // The favourites among them first, each part in the search's order (BACKLOG P1-6)
          showProblems(favouritesFirst(problems, starred), parseSearchQuery(value).difficulty !== null, waited ? 'wait' : undefined);
        }
      } catch (error) {
        if (search === latestSearch) {
          waitingForList = false;
          shown = { problems: [], alwaysShow: false };
          quickPick.items = [failureRow(error instanceof Error ? error.message : String(error))];
        }
      } finally {
        if (search === latestSearch) {
          quickPick.busy = false;
        }
      }
    }, searchDelay);
  });

  // A click on a row's star stars or unstars its problem, in the store, and the rows show it: in their place, so that the row
  // clicked does not move under the pointer, the list stays scrolled where it was and the focused row stays focused. The rows
  // show what the store holds afterwards, whether it kept the change or not: VS Code's `globalState` holds a change in memory
  // before the write that may fail, so a row must not claim the star was refused
  let closed = false;
  quickPick.onDidTriggerItemButton?.(async (event) => {
    const item = event.item;
    const problem = isProblemRow(item) ? shown.problems.find((entry) => entry.titleSlug === item.titleSlug) : undefined;
    if (store === undefined || problem === undefined) {
      return;
    }
    try {
      await store.update(FAVOURITES_STORE_KEY, toggledFavourites(favourites() ?? [], problem));
    } catch {
      // Shown below as the store holds it
    }
    if (!closed) {
      // In their place: the rows are the same problems, and the way `showProblems` keeps the focus and the scroll does the rest — the scroll
      // whatever is focused, as above (BACKLOG P2-366)
      showProblems(shown.problems, shown.alwaysShow, 'star');
    }
  });

  // Before anything is typed: the favourites (none without a store)
  showFavourites();
  quickPick.show();

  // What the list ended with: a problem picked, the row of a failed search accepted — its cause is to be shown once the list is closed —, or nothing
  const selected = await new Promise<ProblemSelection | FailureRow | undefined>((resolve) => {
    quickPick.onDidAccept(() => {
      const item = quickPick.selectedItems[0];
      if (isProblemRow(item)) {
        resolve({ problemNumber: item.problemNumber, problemName: item.problemName, titleSlug: item.titleSlug });
      } else {
        resolve(isFailureRow(item) ? item : undefined);
      }
    });

    quickPick.onDidHide(() => {
      resolve(undefined);
    });
  });

  // The list is gone: an answer still on its way, or a search still waiting for its delay, must not reach it
  clearTimeout(searchTimeout);
  latestSearch++;
  closed = true;
  quickPick.dispose();

  // Enter on the row of a failed search (`failureRow`): the whole cause, shown once the list is closed. Not awaited: the command
  // ends when its message is up, as a command's does that reports an error
  if (isFailureRow(selected)) {
    showErrorMessage(selected.cause);
    return undefined;
  }
  return selected;
}

/**
 * Registers the command. `crawler` is given so that a test can pass one that never reaches LeetCode.
 */
export function registerFetchProblem(crawler: PickCrawler): vscode.Disposable {
  return vscode.commands.registerCommand('leetcode.fetchProblem', () => pickAndFetchProblem(crawler, { favourites: favouritesStore() }));
}
