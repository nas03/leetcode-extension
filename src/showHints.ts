// The command "LeetCode: Show Hints": what it does (`showHints`, BACKLOG P1-10g) and its registration (BACKLOG P1-10h). The problem is
// found as the two commands of a link find it (src/problemLink.ts; BACKLOG P2-67, and P2-290 for this command): the slug in the `URL:` line
// of the active editor's comments — a Python docstring or the comments of another language, `urlLine` (src/text/python.ts), which reads
// the line as the link commands read the address on it, `problemUrl` —, the problem the file holds, and when the file has no `URL:` line,
// the slug of the problem the crawler last resolved with (`lastFetchedProblem()`). A `URL:` line of the file's that names no problem — an
// address that is no problem's page, an explore card's, pasted into the line by hand; or a text that is no address, `URL: see the contest
// page` — is reported, and the remembered problem is not asked for in its place (BACKLOG P2-381, P2-389; the examples commands refuse such
// a file since P2-110). To the two link commands a line that holds no address is as no line, as before: they fall back on the problem
// fetched last. Its hints are asked for in a request of their own (`fetchHints`), under a progress indicator, and a
// QuickPick reveals them one at a time. The editor, the list, the progress and the messages can be replaced through `deps`, as the
// other commands' can, so that a test reads what would have been shown.
import * as vscode from 'vscode';
import { editorOfAFile } from './fetchAndInsert';
import type { LeetCodeCrawler } from './leetcodeCrawler';
import { HintRow, hintList, problemSlug } from './text/hints';
import { UrlLine, urlLine } from './text/python';

/** What the function needs of the crawler: the hints of a problem, and the problem `fetchProblem` last resolved with. */
export type HintsCrawler = Pick<LeetCodeCrawler, 'fetchHints' | 'lastFetchedProblem'>;

/** What it reads of an editor: the text of its document. */
export type HintsEditor = { document: Pick<vscode.TextDocument, 'getText'> };

/**
 * The part of a QuickPick the list uses. VS Code's own is one — `quickPickOfVSCode` below is declared to return this type, so the
 * compiler holds it to that — and so is an object a test makes.
 */
export interface HintList {
  title: string | undefined;
  placeholder: string | undefined;
  /** The text typed into the list. A hint is revealed with it cleared (BACKLOG P2-81). */
  value: string;
  matchOnDescription: boolean;
  matchOnDetail: boolean;
  items: readonly vscode.QuickPickItem[];
  show(): void;
  hide(): void;
  dispose(): void;
  onDidAccept(listener: () => unknown): vscode.Disposable;
  onDidHide(listener: () => unknown): vscode.Disposable;
}

/**
 * What a test may replace. Each has a default of VS Code's own: the active editor, read when the function runs; the QuickPick; the
 * progress notification; the two kinds of message.
 */
export interface ShowHintsDeps {
  /** Default: `vscode.window.activeTextEditor` — `undefined` when no file is open, and when it is the terminal's accessible buffer (BACKLOG P2-58). */
  activeEditor?(): HintsEditor | undefined;
  /** Makes the list the hints are revealed in. Default: `vscode.window.createQuickPick()`. */
  createQuickPick?(): HintList;
  /**
   * Runs `task` under a progress indicator and resolves with what `task` resolves with — `undefined` when the request failed, which
   * `task` reports itself. Default: VS Code's progress notification.
   */
  withProgress?(task: () => Thenable<string[] | undefined>): Thenable<string[] | undefined>;
  /** Default: `vscode.window.showErrorMessage`. */
  showErrorMessage?(message: string): unknown;
  /** Default: `vscode.window.showInformationMessage`. */
  showInformationMessage?(message: string): unknown;
}

/**
 * Shown when neither the active file nor the crawler names a problem: no comments of a problem stand at the top of the active
 * file — with `leetcode.showHeader` off they have no `URL:` line, and under imports or other code they are not read —, and no
 * fetch has resolved since the extension was activated.
 */
const noProblemMessage = 'No problem found to show hints for. No open file starts with the comments of a problem with its URL line, and no problem was fetched since the extension was loaded. Fetch a problem, or open such a file.';

/**
 * Shown when the `URL:` line of the active file's comments names no problem of LeetCode's: it holds an address that is no problem's page
 * — an explore card's, `https://leetcode.com/explore/…`, pasted into the line by hand; `https://leetcode.com/problems/`, with nothing
 * after its `problems/` (BACKLOG P2-381, a human's decision, as P2-110's for the examples commands) —, or it holds no address at all —
 * `see the contest page` after `URL:`, or nothing (BACKLOG P2-389). The message gives what the line holds. The problem fetched last is
 * not asked for in its place: the line is what the file says of its problem, and it names none.
 */
const noProblemInLineMessage = (text: string): string =>
  `No LeetCode problem is named by the URL line of the active file${text === '' ? '' : `: ${text}`}. Show Hints asks LeetCode for the hints of the problem that line names, and for no other: the problem fetched last is not used in its place. Fetch the problem into the file again, or correct the line.`;

/** VS Code's own list, when the function is given no other. */
const quickPickOfVSCode = (): HintList => vscode.window.createQuickPick();

/**
 * The `URL:` line of the active editor's comments — a Python docstring or another language's, `urlLine` (BACKLOG P2-67, P2-290, P2-389):
 * what the line holds and whether that is an address —, or `undefined` when the file has no such line: no file is open, or its comments
 * stand under imports or other code, or `leetcode.showHeader` is off. A line that holds no address is a line here, where it is none to the
 * two link commands, which read the address alone (`problemUrl`).
 */
function lineOf(editor: HintsEditor | undefined): UrlLine | undefined {
  return editor === undefined ? undefined : urlLine(editor.document.getText());
}

/**
 * The slug of the problem whose hints are shown. The file comes first — it is the problem the user is looking at —: the slug its
 * `URL:` line names. Where the file has no `URL:` line, the slug of the problem the crawler last resolved with. Where its line names
 * no problem — an address that is no problem's page, or a text that is no address —, `undefined`: `showHints` reports the line, and
 * the remembered problem is not asked for in its place (BACKLOG P2-381, P2-389). `undefined` too with no problem at all.
 */
function hintsSlug(crawler: HintsCrawler, line: UrlLine | undefined): string | undefined {
  const named = line?.address === undefined ? undefined : problemSlug(line.address);
  return named ?? (line === undefined ? problemSlug(crawler.lastFetchedProblem()?.url) : undefined);
}

/** A row of the list: the text of a hint, and — on the first row of a hint alone — which hint it is. `alwaysShow` keeps it listed whatever is typed. */
function toRow(row: HintRow): vscode.QuickPickItem {
  return { label: row.label, ...(row.hint === undefined ? {} : { description: `Hint ${row.hint}` }), alwaysShow: true };
}

/** A thrown value as the text of a message: an `Error` by its message, anything else as `String` prints it. */
function causeOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * What "LeetCode: Show Hints" does with `crawler`. The problem is the one at hand (`hintsSlug`); with none, that is reported and
 * LeetCode is asked for nothing — and so it is for a `URL:` line of the active file that names no problem, by an address that is no
 * problem's page (BACKLOG P2-381) as by a text that is no address (BACKLOG P2-389), the problem fetched last not asked for in its place.
 * Its hints are asked for under a progress indicator; a failed request is reported as `Error: …`,
 * and a problem LeetCode lists no hints for by a message. Else a QuickPick reveals the hints one at a time: the first when
 * the hints arrive and the next on Enter, the newest on top and with its rows together (each is revealed with the text typed
 * into the list cleared, for while text stands VS Code may list the rows in another order; BACKLOG P2-81); Enter on the
 * last hint, Escape and the focus leaving close the list.
 * Resolves with how many hints were revealed — none when no list opened. It rejects when the progress indicator does
 * (`withProgress`); a failed request it reports itself.
 */
export async function showHints(crawler: HintsCrawler, deps: ShowHintsDeps = {}): Promise<number> {
  const showErrorMessage = deps.showErrorMessage ?? ((message: string) => vscode.window.showErrorMessage(message));
  // The terminal's accessible buffer is no file of the user's: read as no editor, the problem fetched last at hand (BACKLOG P2-58)
  const activeEditor = deps.activeEditor ?? (() => editorOfAFile(vscode.window.activeTextEditor));
  // The line is kept: one that names no problem is reported by what it holds, where no `URL:` line at all is the case of `noProblemMessage`
  const line = lineOf(activeEditor());
  const slug = hintsSlug(crawler, line);
  if (slug === undefined) {
    showErrorMessage(line === undefined ? noProblemMessage : noProblemInLineMessage(line.text));
    return 0;
  }

  const withProgress = deps.withProgress ?? ((task: () => Thenable<string[] | undefined>) =>
    vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Fetching hints from LeetCode...', cancellable: false }, task));
  // The failure is caught inside the task, as the fetch's is (`fetchAndInsert`): the progress indicator ends without an error of its own
  const hints = await withProgress(async () => {
    try {
      return await crawler.fetchHints(slug);
    } catch (error) {
      showErrorMessage(`Error: ${causeOf(error)}`);
      return undefined;
    }
  });
  if (hints === undefined) {
    return 0;
  }
  if (hints.length === 0) {
    const showInformationMessage = deps.showInformationMessage ?? ((message: string) => vscode.window.showInformationMessage(message));
    showInformationMessage(`No hints to show: LeetCode lists none for the problem "${slug}".`);
    return 0;
  }

  const quickPick = (deps.createQuickPick ?? quickPickOfVSCode)();
  // Typed text is matched against a row's text alone, never against the number of its hint: the list is read, not searched
  quickPick.matchOnDescription = false;
  quickPick.matchOnDetail = false;
  quickPick.title = `Hints for ${slug}`;
  let shown = 0;
  const reveal = (): void => {
    shown++;
    // Each hint is revealed with the list's text cleared (BACKLOG P2-81): while text stands, VS Code orders the rows its
    // own way — with every hint of three revealed and "the" typed, the rows that contain it are listed first —, and a
    // hint revealed under text standing would not be on top with its rows together
    quickPick.value = '';
    quickPick.items = hintList(hints, shown).map(toRow);
    quickPick.placeholder = `Hint ${shown} of ${hints.length}. ${shown < hints.length ? 'Enter: next hint' : 'Enter: close'}.`;
  };
  reveal();
  quickPick.show();
  // Hidden is how the list ends, whatever ended it: Enter on the last hint, Escape, the focus leaving. Enter on any other
  // hint leaves the list open — `onDidAccept` does not hide it — and reveals the next one
  const revealed = await new Promise<number>((resolve) => {
    quickPick.onDidAccept(() => {
      if (shown < hints.length) {
        reveal();
      } else {
        quickPick.hide();
      }
    });
    quickPick.onDidHide(() => { resolve(shown); });
  });
  quickPick.dispose();
  return revealed;
}

/**
 * Runs the command with `crawler`: `showHints`, with what `deps` replaces. Resolves with what the function resolves with — how
 * many hints were revealed —, and with none when the function rejects, which it does when the progress indicator does
 * (`withProgress`): the cause is shown as `Error: …`, for a command that rejected would tell the user nothing.
 */
export async function showHintsCommand(crawler: HintsCrawler, deps: ShowHintsDeps = {}): Promise<number> {
  try {
    return await showHints(crawler, deps);
  } catch (error) {
    const showErrorMessage = deps.showErrorMessage ?? ((message: string) => vscode.window.showErrorMessage(message));
    showErrorMessage(`Error: ${causeOf(error)}`);
    return 0;
  }
}

/**
 * Registers the command. `crawler` is given so that a test can pass one that never reaches LeetCode.
 */
export function registerShowHints(crawler: HintsCrawler): vscode.Disposable {
  return vscode.commands.registerCommand('leetcode.showHints', () => showHintsCommand(crawler));
}
