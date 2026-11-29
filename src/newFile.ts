// The command "LeetCode: New Problem File" (BACKLOG P1-9d, P1-9f): a picked problem put into its own file. The problem
// is picked in the list of "Fetch LeetCode Problem" (`pickProblem`, src/pickProblem.ts), one list for both commands.
// The work is the seam's (`createProblemFile`, src/problemFile.ts); this module hands the seam VS Code's and Node's
// functions: the folder of the setting `leetcode.workspaceFolder`, the disk, the editor, the progress and the messages.
// The list, the delay, the folder, the progress and the messages can be replaced through `deps`, so that a test drives
// the list, writes into a folder of its own and reads what would have been shown.
import * as vscode from 'vscode';
import type { ProblemSelection } from './fetchAndInsert';
import type { LeetCodeCrawler } from './leetcodeCrawler';
import { createProblemFile, ProblemFileDeps, solutionFolderOfSetting } from './problemFile';
import { fileExists, writeNewFile } from './problemFileDisk';
import { pickProblem, PickCrawler, PickListDeps } from './pickProblem';

/**
 * What a test may replace: the folder, and what the command shows. The rest — LeetCode, the disk, the editor —
 * is the command's own. Each has a default: the folder of `leetcode.workspaceFolder` and of the workspace's folders,
 * VS Code's progress notification ("Creating the problem file...") and VS Code's two messages.
 */
export type NewFileCommandDeps = Partial<Pick<ProblemFileDeps<ProblemSelection>, 'folder' | 'withProgress' | 'showErrorMessage' | 'showInformationMessage'>>;

/**
 * Put `problem` — the one the user picked — into its own file and show it, as `createProblemFile` does it: in the
 * folder that `leetcode.workspaceFolder` names (by default one named `leetcode` in the workspace's first folder),
 * written to disk without writing over anything. Whatever goes wrong, the seam's messages say.
 */
export async function newProblemFile(crawler: Pick<LeetCodeCrawler, 'fetchProblem'>, problem: ProblemSelection, deps: NewFileCommandDeps = {}): Promise<void> {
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

/**
 * What a test may replace when the command runs: the list and the delay it searches after (`pickProblem`), and the
 * progress and the two messages, which reach `newProblemFile` as they are given. The folder is not among them: the
 * command reads it from the setting `leetcode.workspaceFolder` and the workspace's folders. Each has a default of VS Code's own.
 */
export type PickNewFileDeps = PickListDeps & Pick<NewFileCommandDeps, 'withProgress' | 'showErrorMessage' | 'showInformationMessage'>;

/**
 * Runs the command with `crawler`: shows the list of "Fetch LeetCode Problem" (`pickProblem`) and, when the user picks a
 * problem, puts it into a file of its own (`newProblemFile`) and shows the file. No file needs to be open, as nothing is
 * inserted into an editor: the command asks for one neither before the list opens nor after the pick. Resolves once the
 * list is closed and, when a problem was picked, the file is made or opened.
 */
export async function pickAndNewProblemFile(crawler: PickCrawler, deps: PickNewFileDeps = {}): Promise<void> {
    const selected = await pickProblem(crawler, deps);
    if (!selected) {
        return;
    }
    // The pick as the list made it: LeetCode's number, the title and LeetCode's own slug, handed on as they are. What
    // goes wrong from here is the seam's to report, through the messages given here
    await newProblemFile(crawler, selected, {
        withProgress: deps.withProgress,
        showErrorMessage: deps.showErrorMessage,
        showInformationMessage: deps.showInformationMessage,
    });
}

/**
 * Registers the command. `crawler` is given so that a test can pass one that never reaches LeetCode.
 */
export function registerNewProblemFile(crawler: PickCrawler): vscode.Disposable {
    return vscode.commands.registerCommand('leetcode.newProblemFile', () => pickAndNewProblemFile(crawler));
}
