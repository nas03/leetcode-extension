// The command "LeetCode: Fetch Daily Problem": no QuickPick, and nothing is picked. Today's daily coding
// challenge is looked up and inserted the way a picked problem is — through `fetchAndInsert`, whose fetch
// does the lookup — in the language the setting `leetcode.language` and the language of the active file choose
// (`problemLanguage`, src/text/languages.ts; BACKLOG P1-1e).
import * as vscode from 'vscode';
import { FetchAndInsertDeps, fetchAndInsert, isOutputChannel, isTerminalBuffer, noEditorMessage, outputPanelMessage, terminalBufferMessage } from './fetchAndInsert';
import { languageSetting } from './languageSetting';
import type { LeetCodeCrawler } from './leetcodeCrawler';
import { problemLanguage, unsupportedLanguageMessage } from './text/languages';

/**
 * What the command needs beyond the crawler: what it shows, the setting that names the language and the one that says where
 * the challenge goes (`insertPositionSetting`, handed on to the seam as it is). The fetch is not
 * among it: that is always the crawler's `fetchDailyProblem`, asked for the language the command chose.
 */
export type DailyCommandDeps = Pick<FetchAndInsertDeps, 'withProgress' | 'insertPositionSetting' | 'showErrorMessage' | 'showInformationMessage'> & {
  /** Reads the setting `leetcode.language`, as VS Code holds it. Default: `languageSetting` (src/languageSetting.ts). */
  languageSetting?(): unknown;
};

/**
 * Runs the command with `crawler`: looks up today's daily coding challenge and inserts it into the
 * editor that was active when the command ran — at the top of its document, or where the cursor is as the setting
 * `leetcode.insertPosition` says —, with the progress, the messages and the errors of a picked
 * problem — in the language the setting `leetcode.language` and that editor's document choose (`problemLanguage`),
 * as `LeetCode: Fetch Problem` writes a picked one (src/pickProblem.ts). With no editor, that is reported, and so is
 * an Output channel as the active editor, which cannot hold the problem (BACKLOG P2-42): each before the setting is read, so before a setting that
 * names no language the extension supports is reported. Each ends the command there, before
 * LeetCode is asked for the challenge and without a progress notification. `deps` replaces the setting and what the
 * command shows (they default to VS Code's own), so that a test can read them instead of showing them.
 */
export async function fetchDailyProblem(crawler: Pick<LeetCodeCrawler, 'fetchDailyProblem'>, deps: DailyCommandDeps = {}): Promise<void> {
  const showErrorMessage = deps.showErrorMessage ?? ((message: string) => vscode.window.showErrorMessage(message));

  // Read when the command runs, as the pick command reads the editor before its list opens: the problem goes into the
  // file that is active now, whatever the user does while LeetCode answers. Without an editor the command ends here —
  // there is nothing to insert the challenge into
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

  // The language is chosen from that same document, before the fetch runs: it is the file's, whatever the user does
  // meanwhile. A setting that names no language the extension supports is reported here, before LeetCode is asked which
  // problem today's challenge is
  const choice = problemLanguage((deps.languageSetting ?? languageSetting)(), editor.document.languageId);
  if ('unsupported' in choice) {
    showErrorMessage(unsupportedLanguageMessage(choice.unsupported));
    return;
  }

  // Nothing was picked: the fetch looks the challenge up itself, in the language chosen, so no problem is handed to it
  await fetchAndInsert(editor, undefined, {
    withProgress: deps.withProgress,
    insertPositionSetting: deps.insertPositionSetting,
    showErrorMessage,
    showInformationMessage: deps.showInformationMessage,
    fetchProblem: () => crawler.fetchDailyProblem(choice.language.slug),
  });
}

/**
 * Registers the command. `crawler` is given so that a test can pass one that never reaches LeetCode.
 */
export function registerFetchDailyProblem(crawler: Pick<LeetCodeCrawler, 'fetchDailyProblem'>): vscode.Disposable {
  return vscode.commands.registerCommand('leetcode.fetchDailyProblem', () => fetchDailyProblem(crawler));
}
