/**
 * BACKLOG P2-172. Every other spec drives a command through its seam with a crawler of its own; that each `register*` wires the command VS
 * Code runs to that seam, with the activation's crawler, was held command by command, not for all of them together. Here every command
 * `package.json` contributes is run by its id, through `vscode.commands.executeCommand`, as the Command Palette runs it — the activation's
 * own crawler, no dep of the spec's —, on a path that needs no user input, and each must show its seam's own message, the one a run of that
 * path shows. The table of commands is compared with the manifest's list and with the `leetcode.` commands VS Code has registered, so a
 * command added to either is red here until it has its row.
 *
 * The path is the one with no editor open, and for the commands that need none:
 * - "New Problem File" reads `leetcode.language` before its list opens: set to a value that names no language, it reports that;
 * - "Refresh Problem List" asks LeetCode under VS Code's progress notification: `vscode.window.withProgress` is replaced for the spec by one
 *   whose progress throws at its first report, which comes before the crawler is asked — the seam reports the cause, `Error: …`, and
 *   LeetCode is asked nothing (the suite is offline);
 * - "Show Hints", "Open Problem in Browser" and "Copy Problem Link" fall back on the problem the activation's crawler fetched last, which no
 *   spec before this one has it fetch. A browser opened or the clipboard written would be no message of the seam's own, so the hints
 *   command runs first: with no problem remembered it reports none, and the spec stops at its assertion before the two link commands run
 *   when it reports anything else. Its progress — were a problem remembered — is the replaced one, which rejects: no request either.
 *
 * The messages are recorded as `src/test/suite/defaultMessages.test.ts` records them: `vscode.window` is neither frozen nor sealed, and its
 * functions are writable data properties (CLAUDE.md, Gotchas); `setup` asserts each replacement took, and `teardown` puts VS Code's back.
 */
import * as assert from 'assert';
import * as vscode from 'vscode';
import { noEditorMessage } from '../../fetchAndInsert';
import { unsupportedLanguageMessage } from '../../text/languages';

const EXTENSION_ID = 'nas03.leetcode-problem-fetcher';

/** What a command asked `vscode.window` to show: which of the two functions, and the message. */
type Shown = [kind: 'error' | 'information', message: string];

/** A value of `leetcode.language` that names no language LeetCode's starters are offered in: LeetCode's slug of Python 2, as newFile.test.ts's specs have it. */
const NO_LANGUAGE = 'python';

/** The title of the progress notification of "Refresh Problem List", as `src/refreshList.ts` writes it: the one progress the replacement runs. */
const REFRESH_TITLE = 'Refreshing the problem list...';

/** What the replaced progress throws at its first report: the cause the refresh then reports. */
const NO_PROGRESS = 'the spec of P2-172 shows no progress';

/** The messages the extension raises itself, as their modules write them (each module's own specs state them too). */
const noLinkMessage = 'No problem link found. No open file starts with the comments of a problem with its URL line, and no problem was fetched since the extension was loaded. Fetch a problem, or open such a file.';
const noHintsProblemMessage = 'No problem found to show hints for. No open file starts with the comments of a problem with its URL line, and no problem was fetched since the extension was loaded. Fetch a problem, or open such a file.';

/**
 * Each contributed command, in the order the spec runs them, with the one message the path shows. Show Hints comes before the two link
 * commands on purpose (above).
 */
const COMMANDS: readonly { command: string; expected: Shown }[] = [
    { command: 'leetcode.fetchProblem', expected: ['error', noEditorMessage] },
    { command: 'leetcode.fetchDailyProblem', expected: ['error', noEditorMessage] },
    { command: 'leetcode.newProblemFile', expected: ['error', unsupportedLanguageMessage(NO_LANGUAGE)] },
    { command: 'leetcode.refreshProblemList', expected: ['error', `Error: ${NO_PROGRESS}`] },
    { command: 'leetcode.showHints', expected: ['error', noHintsProblemMessage] },
    { command: 'leetcode.openProblemInBrowser', expected: ['error', noLinkMessage] },
    { command: 'leetcode.copyProblemLink', expected: ['error', noLinkMessage] },
    { command: 'leetcode.runExamples', expected: ['error', 'Run Examples needs a Python file open in the editor: open the file of your solution and run it again.'] },
    { command: 'leetcode.debugExamples', expected: ['error', 'Debug Examples needs a Python file open in the editor: open the file of your solution and run it again.'] },
];

suite('every contributed command, run by VS Code', () => {
    type Replaced = 'showErrorMessage' | 'showInformationMessage' | 'withProgress';
    const window = vscode.window as unknown as Record<Replaced, unknown>;
    const originals = { showErrorMessage: window.showErrorMessage, showInformationMessage: window.showInformationMessage, withProgress: window.withProgress };
    let shown: Shown[];
    /** The titles of the progress notifications the commands asked for. */
    let progressTitles: (string | undefined)[];
    /** The source of the token the replaced progress hands its task, disposed after the spec. */
    let tokens: vscode.CancellationTokenSource;

    setup(async () => {
        shown = [];
        progressTitles = [];
        tokens = new vscode.CancellationTokenSource();
        window.showErrorMessage = (message: string) => { shown.push(['error', message]); return Promise.resolve(undefined); };
        window.showInformationMessage = (message: string) => { shown.push(['information', message]); return Promise.resolve(undefined); };
        window.withProgress = (options: vscode.ProgressOptions, task: (progress: vscode.Progress<unknown>, token: vscode.CancellationToken) => Thenable<unknown>) => {
            progressTitles.push(options.title);
            if (options.title !== REFRESH_TITLE) {
                return Promise.reject(new Error(`${NO_PROGRESS}: ${String(options.title)}`));
            }
            return task({ report: () => { throw new Error(NO_PROGRESS); } }, tokens.token);
        };
        // The premise of the spec: what the commands call is the recorder
        for (const name of Object.keys(originals) as Replaced[]) {
            assert.notStrictEqual(vscode.window[name], originals[name], `vscode.window.${name} was replaced`);
        }
        await vscode.extensions.getExtension(EXTENSION_ID)?.activate();
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    });
    // The editors closed first, then VS Code's own functions and the setting back, and checked (BACKLOG P2-65, P2-405)
    teardown(async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
        window.showErrorMessage = originals.showErrorMessage;
        window.showInformationMessage = originals.showInformationMessage;
        window.withProgress = originals.withProgress;
        tokens.dispose();
        await vscode.workspace.getConfiguration('leetcode').update('language', undefined, vscode.ConfigurationTarget.Global);
        assert.strictEqual(vscode.window.showErrorMessage, originals.showErrorMessage);
        assert.strictEqual(vscode.window.showInformationMessage, originals.showInformationMessage);
        assert.strictEqual(vscode.window.withProgress, originals.withProgress);
        assert.strictEqual(vscode.workspace.getConfiguration('leetcode').get<unknown>('language'), 'auto', 'the setting leetcode.language is back at its default');
    });

    test('the table names every command the manifest contributes, and every leetcode. command VS Code has registered', async () => {
        const extension = vscode.extensions.getExtension(EXTENSION_ID);
        assert.ok(extension, `${EXTENSION_ID} is not installed in the test host`);
        const contributed = (extension.packageJSON.contributes.commands as { command: string }[]).map(({ command }) => command);
        const table = COMMANDS.map(({ command }) => command);
        assert.deepStrictEqual([...table].sort(), [...contributed].sort(), 'the commands of the table and of package.json');
        const registered = (await vscode.commands.getCommands(true)).filter((command) => command.startsWith('leetcode.'));
        assert.deepStrictEqual([...registered].sort(), [...table].sort(), 'the leetcode. commands VS Code has registered and the table');
    });

    test('each, run by its id with no editor open, shows its seam\'s own message', async () => {
        assert.strictEqual(vscode.window.activeTextEditor, undefined, 'the premise: no editor is open');
        await vscode.workspace.getConfiguration('leetcode').update('language', NO_LANGUAGE, vscode.ConfigurationTarget.Global);
        // The premise of New Problem File's row, read back from an object obtained now (CLAUDE.md, Gotchas)
        assert.strictEqual(vscode.workspace.getConfiguration('leetcode').get<unknown>('language'), NO_LANGUAGE);

        for (const { command, expected } of COMMANDS) {
            shown = [];
            await vscode.commands.executeCommand(command);
            // One command at a time, and the spec stops at the first that shows anything else: Show Hints' row stands before the link commands'
            assert.deepStrictEqual(shown, [expected], `what ${command} showed`);
        }
        // The one progress asked for is the refresh's, which asked LeetCode nothing: no other command got as far as a request
        assert.deepStrictEqual(progressTitles, [REFRESH_TITLE]);
    });
});
