// The command "LeetCode: New Problem File" (BACKLOG P1-9d, P1-9f): a picked problem put into its own file. The problem
// is picked in the list of "LeetCode: Fetch Problem" (`pickProblem`, src/pickProblem.ts), one list for both commands.
// The work is the seam's (`createProblemFile`, src/problemFile.ts); this module hands the seam VS Code's and Node's
// functions: the folder of the setting `leetcode.workspaceFolder`, the disk, the editor, the progress and the messages —
// and what ends the file's name: the extension of the language asked for — the problem's own, unless LeetCode writes it in the one
// language sharing the file that it offers (BACKLOG P2-60) —, or LeetCode's slug of the language
// before it where another language shares the extension (`fileEnding`, src/text/languages.ts; BACKLOG P2-80). The language is the one the setting
// `leetcode.language` names when the command runs, Python3 at `auto`: no editor is read, as nothing is inserted into one
// (`problemLanguage`, src/text/languages.ts; BACKLOG P1-1f).
// The list, the delay, the folder, the setting, the progress and the messages can be replaced through `deps`, so that a
// test drives the list, writes into a folder of its own and reads what would have been shown.
import * as vscode from 'vscode';
import type { ProblemSelection } from './fetchAndInsert';
import type { LeetCodeCrawler } from './leetcodeCrawler';
import { languageSetting } from './languageSetting';
import { createProblemFile, ProblemFileDeps, solutionFolderOfSetting } from './problemFile';
import { fillEmptyFile, realPath, whatIsAt, writeNewFile } from './problemFileDisk';
import { favouritesStore, pickProblem, PickCrawler, PickListDeps } from './pickProblem';
import { fileEnding, LanguageChoice, problemLanguage, unsupportedLanguageMessage } from './text/languages';

/**
 * What a test may replace: the folder, the setting that names the language, and what the command shows. The rest —
 * LeetCode, the disk, the editor — is the command's own. Each has a default: the folder of `leetcode.workspaceFolder` and
 * of the workspace's folders, the setting `leetcode.language` as VS Code holds it, VS Code's progress notification
 * ("Creating the problem file...") and VS Code's two messages.
 */
export type NewFileCommandDeps = Partial<Pick<ProblemFileDeps<ProblemSelection>, 'folder' | 'withProgress' | 'showErrorMessage' | 'showInformationMessage'>> & {
    /** Reads the setting `leetcode.language`, as VS Code holds it. Default: `languageSetting` (src/languageSetting.ts). */
    languageSetting?(): unknown;
};

/**
 * The language a problem's own file is written in, from the setting as `reader` reads it: the one `leetcode.language`
 * names or, at `auto`, Python3. No editor's language can decide, as the command reads none (BACKLOG P1-9f), so
 * `problemLanguage` is asked with none. A value that names no language the extension supports comes back as it was set.
 */
function chosenLanguage(reader: NewFileCommandDeps['languageSetting']): LanguageChoice {
    return problemLanguage((reader ?? languageSetting)(), undefined);
}

/**
 * The document of the file at `path` that is open in VS Code — of two or more, the one with unsaved edits, else the first of
 * `textDocuments` —, or undefined when there is none. Both paths are compared as the file's real path (`realPath`,
 * src/problemFileDisk.ts): a folder named through a link to it, or in another case on a disk that ignores case, is the document's,
 * whatever the spelling VS Code opened it by (BACKLOG P2-331; a clean document too since P2-464, a human's decision).
 */
async function openDocumentAt(path: string): Promise<vscode.TextDocument | undefined> {
    const real = await realPath(path);
    let first: vscode.TextDocument | undefined;
    for (const document of vscode.workspace.textDocuments) {
        // A document of no file on disk — an untitled one, a terminal's buffer — has no path to compare, whatever its URI says of one
        if (document.uri.scheme === 'file' && await realPath(document.uri.fsPath) === real) {
            if (document.isDirty) {
                return document;
            }
            first ??= document;
        }
    }
    return first;
}

/**
 * Put `problem` — the one the user picked — into its own file and show it, as `createProblemFile` does it: in the
 * folder that `leetcode.workspaceFolder` names (by default one named `leetcode` in the workspace's first folder),
 * written to disk without writing over anything — in the language the setting `leetcode.language` names when this
 * runs, Python3 at `auto`, and named by that language. A setting that names no language the
 * extension supports is reported, and nothing is looked for, fetched or written. Whatever else goes wrong, the seam's
 * messages say.
 */
export async function newProblemFile(crawler: Pick<LeetCodeCrawler, 'fetchProblem'>, problem: ProblemSelection, deps: NewFileCommandDeps = {}): Promise<void> {
    const showErrorMessage = deps.showErrorMessage ?? ((message: string) => vscode.window.showErrorMessage(message));

    // Read before the seam runs: the language names the file, which is looked for before anything is fetched
    const choice = chosenLanguage(deps.languageSetting);
    if ('unsupported' in choice) {
        showErrorMessage(unsupportedLanguageMessage(choice.unsupported));
        return;
    }
    const language = choice.language;

    // The document `whatIsAt` finds open, when it finds one: `openFile` shows that one then, by its own URI. VS Code makes a document of each
    // spelling of a file's path, so shown by the command's spelling the file would open a second time — in front of the one with the edits
    // (BACKLOG P2-331, P2-423), or beside a clean one (P2-464)
    let openDocument: vscode.Uri | undefined;

    await createProblemFile(problem, {
        // The pick as the crawler takes it: the number, the title and LeetCode's own slug — and the language chosen
        fetchProblem: picked => crawler.fetchProblem(picked.problemNumber, picked.problemName, picked.titleSlug, language.slug),
        // Both read when the seam asks for the folder: the setting as VS Code holds it then — a value that is not a
        // string counts as unset — and the workspace's folders
        folder: deps.folder ?? (() => solutionFolderOfSetting(
            vscode.workspace.getConfiguration('leetcode').get<unknown>('workspaceFolder'),
            (vscode.workspace.workspaceFolders ?? []).map(folder => folder.uri.fsPath))),
        // An empty file open with unsaved edits counts as one with content: filled on disk, it would change under the edits, and a save
        // would meet VS Code's "file is newer" conflict. So it is shown as it is and reported as existing (BACKLOG P2-271, a human's
        // decision) — the open document found by the file's real path, whatever the spelling of the folder (P2-331). A file with content
        // open with unsaved edits is looked for the same way and shown by that document (BACKLOG P2-423, a human's decision): up to it the
        // file was shown by the command's spelling and opened a second time — clean, in front of the document with the edits. A document open
        // with no unsaved edit is the one shown too, the file on the disk taken as it is — an empty one filled, one with content opened
        // (BACKLOG P2-464, a human's decision): up to it a second document of the file was opened by the command's spelling
        whatIsAt: async path => {
            const found = await whatIsAt(path);
            if (found !== 'empty' && found !== 'file') {
                return found;
            }
            const document = await openDocumentAt(path);
            openDocument = document?.uri;
            return document?.isDirty ? 'file' : found;
        },
        // Not the extension alone where another language shares it: such a language's file says so in its name (BACKLOG P2-80)
        fileEnding: fileEnding(language),
        writeFile: writeNewFile,
        fillEmptyFile,
        openFile: async path => { await vscode.window.showTextDocument(openDocument ?? vscode.Uri.file(path)); },
        withProgress: deps.withProgress ?? (task => vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Creating the problem file...', cancellable: false }, task)),
        showErrorMessage,
        showInformationMessage: deps.showInformationMessage ?? (message => vscode.window.showInformationMessage(message)),
    });
}

/**
 * What a test may replace when the command runs: the list and the delay it searches after (`pickProblem`), the setting
 * that names the language, and the progress and the two messages, which reach `newProblemFile` as they are given. The
 * folder is not among them: the command reads it from the setting `leetcode.workspaceFolder` and the workspace's folders.
 * Each has a default of VS Code's own.
 */
export type PickNewFileDeps = PickListDeps & Pick<NewFileCommandDeps, 'withProgress' | 'showErrorMessage' | 'showInformationMessage' | 'languageSetting'>;

/**
 * Runs the command with `crawler`: shows the list of "LeetCode: Fetch Problem" (`pickProblem`) and, when the user picks a
 * problem, puts it into a file of its own (`newProblemFile`) and shows the file — in the language the setting
 * `leetcode.language` names, Python3 at `auto`. The setting is read before the list opens, as `LeetCode: Fetch Problem`
 * reads it: a value that names no language the extension supports is reported there, and nothing is searched for. It is
 * read again when the pick is handled, as `newProblemFile` reads it when it runs, and that reading decides: the file is
 * written in the language the setting names by then, and a value that names none by then is reported at the pick. No file
 * needs to be open, as nothing is inserted into an editor: the command asks for one neither before the list opens nor
 * after the pick. Resolves once the list is closed and, when a problem was picked, the file is made or opened.
 */
export async function pickAndNewProblemFile(crawler: PickCrawler, deps: PickNewFileDeps = {}): Promise<void> {
    const showErrorMessage = deps.showErrorMessage ?? ((message: string) => vscode.window.showErrorMessage(message));

    const choice = chosenLanguage(deps.languageSetting);
    if ('unsupported' in choice) {
        showErrorMessage(unsupportedLanguageMessage(choice.unsupported));
        return;
    }

    const selected = await pickProblem(crawler, deps);
    if (!selected) {
        return;
    }
    // The pick as the list made it: LeetCode's number, the title and LeetCode's own slug, handed on as they are. What
    // goes wrong from here is the seam's to report, through the messages given here. The reader of the setting is handed on
    // too: `newProblemFile` reads the language again when it runs
    await newProblemFile(crawler, selected, {
        withProgress: deps.withProgress,
        showErrorMessage: deps.showErrorMessage,
        showInformationMessage: deps.showInformationMessage,
        languageSetting: deps.languageSetting,
    });
}

/**
 * Registers the command. `crawler` is given so that a test can pass one that never reaches LeetCode.
 */
export function registerNewProblemFile(crawler: PickCrawler): vscode.Disposable {
    return vscode.commands.registerCommand('leetcode.newProblemFile', () => pickAndNewProblemFile(crawler, { favourites: favouritesStore() }));
}
