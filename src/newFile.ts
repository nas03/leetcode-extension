// The command "LeetCode: New Problem File" (BACKLOG P1-9d): a picked problem put into its own file. The work is the
// seam's (`createProblemFile`, src/problemFile.ts); this module hands the seam VS Code's and Node's functions — the
// folder of the setting `leetcode.workspaceFolder`, the disk, the editor, the progress and the messages. The folder,
// the progress and the messages can be replaced through `deps`, so that a test writes into a folder of its own and
// reads what would have been shown.
import * as vscode from 'vscode';
import type { ProblemSelection } from './fetchAndInsert';
import type { LeetCodeCrawler } from './leetcodeCrawler';
import { createProblemFile, ProblemFileDeps, ProblemFileIdentity, solutionFolderOfSetting } from './problemFile';
import { fileExists, writeNewFile } from './problemFileDisk';

/**
 * The pick the command takes: the problem the QuickPick hands over, with LeetCode's slug that it must carry —
 * without one there is no name for its file.
 */
type PickedProblem = ProblemSelection & ProblemFileIdentity;

/**
 * What a test may replace: the folder, and what the command shows. The rest — LeetCode, the disk, the editor —
 * is the command's own. Each has a default: the folder of `leetcode.workspaceFolder` and of the workspace's folders,
 * VS Code's progress notification ("Creating the problem file...") and VS Code's two messages.
 */
export type NewFileCommandDeps = Partial<Pick<ProblemFileDeps<PickedProblem>, 'folder' | 'withProgress' | 'showErrorMessage' | 'showInformationMessage'>>;

/**
 * Put `problem` — the one the user picked — into its own file and show it, as `createProblemFile` does it: in the
 * folder that `leetcode.workspaceFolder` names (by default one named `leetcode` in the workspace's first folder),
 * written to disk without writing over anything. Whatever goes wrong, the seam's messages say.
 */
export async function newProblemFile(crawler: Pick<LeetCodeCrawler, 'fetchProblem'>, problem: PickedProblem, deps: NewFileCommandDeps = {}): Promise<void> {
    await createProblemFile(problem, {
        // The pick as the crawler takes it: the number, the title and LeetCode's own slug
        fetchProblem: picked => crawler.fetchProblem(picked.problemNumber, picked.problemName, picked.titleSlug),
        // Both read when the seam asks for the folder: the setting as VS Code holds it then — a value that is not a
        // string counts as unset — and the workspace's folders
        folder: deps.folder ?? (() => solutionFolderOfSetting(
            vscode.workspace.getConfiguration('leetcode').get<unknown>('workspaceFolder'),
            (vscode.workspace.workspaceFolders ?? []).map(folder => folder.uri.fsPath))),
        fileExists,
        writeFile: writeNewFile,
        openFile: async path => { await vscode.window.showTextDocument(vscode.Uri.file(path)); },
        withProgress: deps.withProgress ?? (task => vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Creating the problem file...', cancellable: false }, task)),
        showErrorMessage: deps.showErrorMessage ?? (message => vscode.window.showErrorMessage(message)),
        showInformationMessage: deps.showInformationMessage ?? (message => vscode.window.showInformationMessage(message)),
    });
}
