// The commands "LeetCode: Open Problem in Browser" and "LeetCode: Copy Problem Link" (BACKLOG P1-10d). Neither asks
// LeetCode: the link is read from the header of the active file's comments (`problemUrl`, src/text/python.ts) — a Python
// docstring or the comments of another language, BACKLOG P2-67 —, the problem the file holds, and when the file gives
// none, from the problem the crawler last resolved with (`lastFetchedProblem()`). The editor, the browser, the clipboard
// and the messages can be replaced through `deps`, as the other commands' can, so that a test reads what would have
// been opened, written and shown.
import * as vscode from 'vscode';
import { editorOfAFile } from './fetchAndInsert';
import type { LeetCodeCrawler } from './leetcodeCrawler';
import { problemUrl } from './text/python';

/** What the commands need of the crawler: the problem `fetchProblem` last resolved with. */
export type LinkCrawler = Pick<LeetCodeCrawler, 'lastFetchedProblem'>;

/** What a command reads of an editor: the text of its document. */
export type LinkEditor = { document: Pick<vscode.TextDocument, 'getText'> };

/**
 * What a test may replace. Each has a default of VS Code's own: the active editor, read when the command runs;
 * `vscode.env.openExternal`; `vscode.env.clipboard.writeText`; the two notifications.
 */
export interface ProblemLinkDeps {
  /** Default: `vscode.window.activeTextEditor` — `undefined` when no file is open, and when it is the terminal's accessible buffer (BACKLOG P2-58). */
  activeEditor?(): LinkEditor | undefined;
  /** Default: `vscode.env.openExternal`. It resolves false when the link was not opened, and rejects when the opening failed. */
  openExternal?(target: vscode.Uri): Thenable<boolean>;
  /** Default: `vscode.env.clipboard.writeText`. It rejects when the clipboard cannot be written. */
  writeText?(text: string): Thenable<void>;
  /** Default: `vscode.window.showErrorMessage`. */
  showErrorMessage?(message: string): unknown;
  /** Default: `vscode.window.showInformationMessage`. */
  showInformationMessage?(message: string): unknown;
}

/**
 * Shown when neither the active file nor the crawler gives a link: no comments of a problem stand at the top of the
 * active file — with `leetcode.showHeader` off they have no `URL:` line, and under imports or other code they are not
 * read —, and no fetch has resolved since the extension was activated.
 */
const noLinkMessage = 'No problem link found. No open file starts with the comments of a problem with its URL line, and no problem was fetched since the extension was loaded. Fetch a problem, or open such a file.';

/**
 * The link of the problem at hand, as both commands find it: the URL in the header of the active file's comments — a
 * Python docstring or another language's, `problemUrl` (BACKLOG P1-10c, P2-67) —, else the URL of the problem the
 * crawler last resolved with; with neither, `undefined`. The file comes first: it is the problem the user is looking at.
 */
function problemLink(crawler: LinkCrawler, editor: LinkEditor | undefined): string | undefined {
  return (editor === undefined ? undefined : problemUrl(editor.document.getText())) ?? crawler.lastFetchedProblem()?.url;
}

/**
 * Runs "LeetCode: Open Problem in Browser" with `crawler`: opens the link of the problem at hand (`problemLink`) in the
 * browser VS Code opens links in. With no link, that is reported and nothing is opened. So is a link VS Code did not
 * open, and so is the cause when it could not.
 */
export async function openProblemInBrowser(crawler: LinkCrawler, deps: ProblemLinkDeps = {}): Promise<void> {
  const showErrorMessage = deps.showErrorMessage ?? ((message: string) => vscode.window.showErrorMessage(message));
  // The terminal's accessible buffer is no file of the user's: read as no editor, the problem fetched last at hand (BACKLOG P2-58)
  const activeEditor = deps.activeEditor ?? (() => editorOfAFile(vscode.window.activeTextEditor));
  const url = problemLink(crawler, activeEditor());
  if (url === undefined) {
    showErrorMessage(noLinkMessage);
    return;
  }

  const openExternal = deps.openExternal ?? ((target: vscode.Uri) => vscode.env.openExternal(target));
  try {
    // VS Code answers false when its opener did not open the link
    if (!(await openExternal(vscode.Uri.parse(url)))) {
      showErrorMessage(`Could not open the link in a browser: ${url}`);
    }
  } catch (error) {
    showErrorMessage(`Error: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * Runs "LeetCode: Copy Problem Link" with `crawler`: writes the link of the problem at hand (`problemLink`) to the
 * clipboard and says which link it copied. With no link, that is reported and nothing is written; so is the cause when
 * the clipboard cannot be written.
 */
export async function copyProblemLink(crawler: LinkCrawler, deps: ProblemLinkDeps = {}): Promise<void> {
  const showErrorMessage = deps.showErrorMessage ?? ((message: string) => vscode.window.showErrorMessage(message));
  // The terminal's accessible buffer is no file of the user's: read as no editor, the problem fetched last at hand (BACKLOG P2-58)
  const activeEditor = deps.activeEditor ?? (() => editorOfAFile(vscode.window.activeTextEditor));
  const url = problemLink(crawler, activeEditor());
  if (url === undefined) {
    showErrorMessage(noLinkMessage);
    return;
  }

  const showInformationMessage = deps.showInformationMessage ?? ((message: string) => vscode.window.showInformationMessage(message));
  const writeText = deps.writeText ?? ((text: string) => vscode.env.clipboard.writeText(text));
  try {
    await writeText(url);
    showInformationMessage(`Problem link copied to the clipboard: ${url}`);
  } catch (error) {
    showErrorMessage(`Error: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * Registers the command. `crawler` is given so that a test can pass one that never reaches LeetCode.
 */
export function registerOpenProblemInBrowser(crawler: LinkCrawler): vscode.Disposable {
  return vscode.commands.registerCommand('leetcode.openProblemInBrowser', () => openProblemInBrowser(crawler));
}

/**
 * Registers the command. `crawler` is given so that a test can pass one that never reaches LeetCode.
 */
export function registerCopyProblemLink(crawler: LinkCrawler): vscode.Disposable {
  return vscode.commands.registerCommand('leetcode.copyProblemLink', () => copyProblemLink(crawler));
}
