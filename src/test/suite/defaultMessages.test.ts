/**
 * BACKLOG P2-37. Every other spec hands each command's seam functions that record its messages, so the defaults — VS Code's
 * `showErrorMessage` and `showInformationMessage` — were run by no test, and the two swapped turned nothing red. Here each command's
 * seam runs with no message deps at all, once for each kind of message it shows by default.
 *
 * How a spec is sure which one was shown: the extension API reports nothing about a notification, so the two functions of
 * `vscode.window` are replaced for the spec by ones that record what they are asked to show, and put back after it. That works
 * because [executed 2026-12-01, VS Code 1.148.0] `vscode.window` is neither frozen nor sealed, its `showErrorMessage` is a
 * writable data property, and the object the specs import is the one the extension's modules call: a replaced `showErrorMessage`
 * received the message of `newProblemFile`'s default; these specs pass on 1.74.0 too. `setup` asserts the replacement took, so a VS Code that
 * stopped allowing it fails loudly instead of passing on nothing. Nothing reaches LeetCode or waits for user input.
 */
import * as assert from 'assert';
import { mkdtemp, writeFile } from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { fetchDailyProblem } from '../../daily';
import { debugExamplesCommand } from '../../debugExamples';
import { fetchAndInsert, noEditorMessage } from '../../fetchAndInsert';
import type { LeetCodeProblem } from '../../leetcodeCrawler';
import { LeetCodeError } from '../../leetcodeApi';
import { newProblemFile, pickAndNewProblemFile } from '../../newFile';
import { pickAndFetchProblem, PickCrawler, pickProblem } from '../../pickProblem';
import { copyProblemLink, openProblemInBrowser } from '../../problemLink';
import { refreshProblemList } from '../../refreshList';
import { runExamplesCommand } from '../../runExamples';
import { showHintsCommand } from '../../showHints';
import { unsupportedLanguageMessage } from '../../text/languages';
import { formatProblemContent } from '../../text/python';
import { removeFolder } from './everyOS';
import { openUntitled } from './untitled';

/** A problem as the crawler resolves with it: "Pascal's Triangle", as src/test/suite/newFile.test.ts has it. */
const resolved: LeetCodeProblem = {
    title: "Pascal's Triangle",
    description: "Given an integer 'numRows', return the first numRows of Pascal's triangle.",
    difficulty: 'Easy',
    codeSnippet: 'class Solution:\n    def generate(self, numRows: int) -> List[List[int]]:\n        ',
    problemNumber: 118,
    topics: ['Array', 'Dynamic Programming'],
    url: 'https://leetcode.com/problems/pascals-triangle/',
    showHeader: true,
    language: 'python3',
};
const pick = { problemNumber: 118, problemName: "Pascal's Triangle", titleSlug: 'pascals-triangle' };

/** A crawler for a run that ends before LeetCode is asked: any call is a failure of the spec. */
const neverAsked = new Proxy({}, { get: (_target, name) => () => { throw new Error(`the crawler was asked: ${String(name)}`); } });

/** What a command asked `vscode.window` to show: which of the two functions, and the message. */
type Shown = [kind: 'error' | 'information', message: string];

/** The messages the extension raises itself, as their modules write them (each module's own specs state them too). */
const noLinkMessage = "No problem link found. No open file starts with the comments of a problem with its URL line, and no problem was fetched since the extension was loaded. Fetch a problem, or open such a file.";
const noHintsProblemMessage = "No problem found to show hints for. No open file starts with the comments of a problem with its URL line, and no problem was fetched since the extension was loaded. Fetch a problem, or open such a file.";
const noFolderMessage = 'No folder to put the problem file in. Open a folder in VS Code, or set "leetcode.workspaceFolder" to an absolute path.';

suite("the commands' default messages", () => {
    type Replaced = 'showErrorMessage' | 'showInformationMessage';
    const window = vscode.window as unknown as Record<Replaced, unknown>;
    const originals = { showErrorMessage: window.showErrorMessage, showInformationMessage: window.showInformationMessage };
    let shown: Shown[];
    /** What each call gave its function after the message: the options — `{ modal: true }` makes a dialog of a notification — or the buttons. */
    let after: unknown[][];
    let root: string;

    setup(async () => {
        shown = [];
        after = [];
        root = await mkdtemp(path.join(os.tmpdir(), 'leetcode-default-messages-'));
        window.showErrorMessage = (message: string, ...rest: unknown[]) => { shown.push(['error', message]); after.push(rest); return Promise.resolve(undefined); };
        window.showInformationMessage = (message: string, ...rest: unknown[]) => { shown.push(['information', message]); after.push(rest); return Promise.resolve(undefined); };
        // The premise of every spec here: what the seams call is the recorder
        assert.notStrictEqual(vscode.window.showErrorMessage, originals.showErrorMessage, 'vscode.window.showErrorMessage was replaced');
        assert.notStrictEqual(vscode.window.showInformationMessage, originals.showInformationMessage, 'vscode.window.showInformationMessage was replaced');
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    });
    // VS Code's own functions back, whatever the spec came to, and checked: the specs after this file show real messages. The editors are
    // closed first, so that a failed check leaves none to the next suite (BACKLOG P2-65, P2-405)
    teardown(async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
        window.showErrorMessage = originals.showErrorMessage;
        window.showInformationMessage = originals.showInformationMessage;
        try {
            assert.strictEqual(vscode.window.showErrorMessage, originals.showErrorMessage);
            assert.strictEqual(vscode.window.showInformationMessage, originals.showInformationMessage);
        } finally {
            await removeFolder(root);
        }
    });

    /** An untitled Python document in an editor, for a command that inserts into one. */
    async function pythonEditor(): Promise<vscode.TextEditor> {
        return vscode.window.showTextDocument(await openUntitled('python', ''));
    }

    /** What a search rejects with when LeetCode cannot be reached, as src/test/suite/pickProblem.test.ts names it. */
    const unreachable = 'Could not reach LeetCode (Network Error). Check your internet connection, then try again.';

    /** Resolves once `ready()` holds. Fails the test when it still does not 2 s later. */
    async function until(ready: () => boolean, what: string): Promise<void> {
        for (let i = 0; i < 400 && !ready(); i++) {
            await new Promise((resolve) => setTimeout(resolve, 5));
        }
        assert.ok(ready(), `${what}: not within 2 s`);
    }

    /** BACKLOG P2-424. The list of "LeetCode: Fetch Problem" on a QuickPick of VS Code's own, for a search LeetCode cannot be reached for, and the workbench's
     * Enter on the row of that failure: the list's seam then shows the cause, through the default that is its own. */
    async function enterOnTheRowOfAFailedSearch(): Promise<void> {
        const pick = vscode.window.createQuickPick();
        // Kept open when the focus leaves it: VS Code hides a list that loses the desktop's focus, and it then takes no command
        pick.ignoreFocusOut = true;
        const crawler: PickCrawler = {
            searchProblems: async () => { throw new LeetCodeError('network', unreachable); },
            fetchProblem: async () => { throw new Error('a problem was picked: none is fetched here'); },
        };
        const run = pickProblem(crawler, { createQuickPick: () => pick, searchDelay: 0 });
        // What the list held when it was accepted: read in the event, before the command disposes the list. `undefined` until then
        let accepted: readonly vscode.QuickPickItem[] | undefined;
        pick.onDidAccept(() => { accepted = pick.selectedItems; });
        let returned = false;
        run.then(() => { returned = true; }, () => { returned = true; });
        try {
            pick.value = 'pasc';
            // Waited for: the row listed and focused. The workbench's Enter takes the list's focused row, and its tree is given the rows a moment after
            // the command sets them — an Enter in that moment was seen accepted with no row, and no cause shown [2026-12-03, 1.149.0, once in four runs,
            // the first form of this wait, `!pick.busy && pick.items.length === 1`: the assertion's detail was cut, and the cause is read, not seen]
            await until(() => pick.activeItems.length === 1, 'the row of the failed search is listed and has the focus');
            // The workbench's own Enter, as the list's own specs press it
            await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
            await until(() => returned, 'the list is closed once the row is accepted');
        } finally {
            // Left open by a failure above: the workbench's own close ends the list
            await vscode.commands.executeCommand('workbench.action.closeQuickOpen');
        }
        await run;
        assert.deepStrictEqual(accepted?.map((row) => row.detail), [unreachable], 'the list was accepted on the row of the failure');
    }

    // `runs` names the default of `deps` whose function shows the case's message — `<module under src/> <its top-level function> <the
    // message function>` —, so that `src/test/unit/defaultMessages.test.ts` holds every default of the sources to a case here (BACKLOG P2-272).
    // `alone` says that the message is the one argument of each call (BACKLOG P2-424): the Decision's is a notification, not a modal dialog —
    // the options would be a second argument —, with no button. [executed 2026-12-03, VS Code 1.149.0] A default that passed `{ modal: true }`
    // was green in the unit suite and in the extension suite, every recorder taking the message alone: each call's other arguments are
    // recorded now (`after`), and a case with `alone` reads them
    const cases: readonly { command: string; runs: string; run: () => Promise<unknown>; expected: Shown[]; alone?: boolean }[] = [
        // LeetCode: Fetch Problem — its error default is its own, its information default the seam's (`fetchAndInsert`)
        { command: 'LeetCode: Fetch Problem, with no editor', runs: 'pickProblem.ts pickAndFetchProblem showErrorMessage', run: () => pickAndFetchProblem(neverAsked as PickCrawler), expected: [['error', noEditorMessage]] },
        {
            command: 'LeetCode: Fetch Problem, its seam inserting a problem', runs: 'fetchAndInsert.ts fetchAndInsert showInformationMessage',
            run: async () => fetchAndInsert(await pythonEditor(), pick, { fetchProblem: async () => resolved, insertPositionSetting: () => 'top' }),
            expected: [['information', "Successfully fetched problem: Pascal's Triangle (Easy)"]],
        },
        {
            command: 'LeetCode: Fetch Problem, its seam when LeetCode fails', runs: 'fetchAndInsert.ts fetchAndInsert showErrorMessage',
            run: async () => fetchAndInsert(await pythonEditor(), pick, { fetchProblem: async () => { throw new Error('boom'); } }),
            expected: [['error', 'Error: boom']],
        },
        // LeetCode: Fetch Problem, Enter on the row of a failed search — the list's error default is its own (`pickProblem`), and it is VS Code's error notification
        {
            command: 'LeetCode: Fetch Problem, Enter on the row of a failed search', runs: 'pickProblem.ts pickProblem showErrorMessage',
            run: enterOnTheRowOfAFailedSearch,
            expected: [['error', unreachable]],
            alone: true,
        },
        // LeetCode: Fetch Daily Problem — its error default is handed to the seam, its information default is the seam's
        { command: 'LeetCode: Fetch Daily Problem, with no editor', runs: 'daily.ts fetchDailyProblem showErrorMessage', run: () => fetchDailyProblem(neverAsked as never), expected: [['error', noEditorMessage]] },
        {
            command: 'LeetCode: Fetch Daily Problem, inserting the problem', runs: 'fetchAndInsert.ts fetchAndInsert showInformationMessage',
            run: async () => { await pythonEditor(); await fetchDailyProblem({ fetchDailyProblem: async () => resolved }, { languageSetting: () => 'auto', insertPositionSetting: () => 'top' }); },
            expected: [['information', "Successfully fetched problem: Pascal's Triangle (Easy)"]],
        },
        {
            command: 'LeetCode: Fetch Daily Problem, when LeetCode fails', runs: 'daily.ts fetchDailyProblem showErrorMessage',
            run: async () => { await pythonEditor(); await fetchDailyProblem({ fetchDailyProblem: async () => { throw new Error('boom'); } }, { languageSetting: () => 'auto' }); },
            expected: [['error', 'Error: boom']],
        },
        // LeetCode: New Problem File — the command's own error default before its list opens, then `newProblemFile`'s two
        {
            command: 'LeetCode: New Problem File, with a setting that names no language', runs: 'newFile.ts pickAndNewProblemFile showErrorMessage',
            run: () => pickAndNewProblemFile(neverAsked as PickCrawler, { languageSetting: () => 'python' }),
            expected: [['error', unsupportedLanguageMessage('python')]],
        },
        {
            command: 'LeetCode: New Problem File, with no folder', runs: 'newFile.ts newProblemFile showErrorMessage',
            run: () => newProblemFile(neverAsked as never, pick, { folder: () => undefined, languageSetting: () => 'auto' }),
            expected: [['error', noFolderMessage]],
        },
        {
            command: 'LeetCode: New Problem File, making the file', runs: 'newFile.ts newProblemFile showInformationMessage',
            run: () => newProblemFile({ fetchProblem: async () => resolved }, pick, { folder: () => root, languageSetting: () => 'auto' }),
            expected: [['information', "Created 118-pascals-triangle.py with Pascal's Triangle (Easy)."]],
        },
        // LeetCode: Refresh Problem List
        {
            command: 'LeetCode: Refresh Problem List, refreshed', runs: 'refreshList.ts refreshProblemList showInformationMessage',
            run: () => refreshProblemList({ refreshProblemList: async () => [] }),
            expected: [['information', 'Problem list refreshed: 0 problems.']],
        },
        {
            command: 'LeetCode: Refresh Problem List, when LeetCode fails', runs: 'refreshList.ts refreshProblemList showErrorMessage',
            run: () => refreshProblemList({ refreshProblemList: async () => { throw new Error('boom'); } }),
            expected: [['error', 'Error: boom']],
        },
        // LeetCode: Open Problem in Browser — it shows errors alone
        {
            command: 'LeetCode: Open Problem in Browser, with no link', runs: 'problemLink.ts openProblemInBrowser showErrorMessage',
            run: () => openProblemInBrowser({ lastFetchedProblem: () => undefined }),
            expected: [['error', noLinkMessage]],
        },
        // LeetCode: Copy Problem Link
        {
            command: 'LeetCode: Copy Problem Link, with no link', runs: 'problemLink.ts copyProblemLink showErrorMessage',
            run: () => copyProblemLink({ lastFetchedProblem: () => undefined }),
            expected: [['error', noLinkMessage]],
        },
        {
            command: 'LeetCode: Copy Problem Link, copied', runs: 'problemLink.ts copyProblemLink showInformationMessage',
            run: () => copyProblemLink({ lastFetchedProblem: () => resolved }, { writeText: async () => undefined }),
            expected: [['information', `Problem link copied to the clipboard: ${resolved.url}`]],
        },
        // LeetCode: Show Hints
        {
            command: 'LeetCode: Show Hints, with no problem', runs: 'showHints.ts showHints showErrorMessage',
            run: () => showHintsCommand({ lastFetchedProblem: () => undefined, fetchHints: async () => [] }),
            expected: [['error', noHintsProblemMessage]],
        },
        {
            command: 'LeetCode: Show Hints, for a problem with none', runs: 'showHints.ts showHints showInformationMessage',
            run: () => showHintsCommand({ lastFetchedProblem: () => resolved, fetchHints: async () => [] }),
            expected: [['information', 'No hints to show: LeetCode lists none for the problem "pascals-triangle".']],
        },
        // BACKLOG P2-381. The `URL:` line of the active file names no problem: reported through the same default, from a file of the
        // spec's own — Pascal's Triangle's with an explore card's address in place of the problem's —, with a problem remembered that
        // must not be asked for
        {
            command: 'LeetCode: Show Hints, with a URL line that names no problem', runs: 'showHints.ts showHints showErrorMessage',
            run: async () => {
                const address = 'https://leetcode.com/explore/interview/card/top-interview-questions-easy/127/arrays/546/';
                await vscode.window.showTextDocument(await openUntitled('python', formatProblemContent(resolved).replace(resolved.url, address)));
                await showHintsCommand({ lastFetchedProblem: () => resolved, fetchHints: async () => { throw new Error('the problem fetched last was asked for'); } });
            },
            expected: [['error', 'No LeetCode problem is named by the URL line of the active file: https://leetcode.com/explore/interview/card/top-interview-questions-easy/127/arrays/546/. Show Hints asks LeetCode for the hints of the problem that line names, and for no other: the problem fetched last is not used in its place. Fetch the problem into the file again, or correct the line.']],
        },
        // LeetCode: Run Examples and LeetCode: Debug Examples — they show errors alone
        {
            command: 'LeetCode: Run Examples, with no editor', runs: 'runExamples.ts runExamples showErrorMessage',
            run: () => runExamplesCommand(neverAsked as never),
            expected: [['error', 'Run Examples needs a Python file open in the editor: open the file of your solution and run it again.']],
        },
        {
            command: 'LeetCode: Debug Examples, with no editor', runs: 'debugExamples.ts debugExamples showErrorMessage',
            run: () => debugExamplesCommand(neverAsked as never),
            expected: [['error', 'Debug Examples needs a Python file open in the editor: open the file of your solution and run it again.']],
        },
        // The commands that wrap a function have a default of their own, for when the function rejects — as it does when its progress
        // indicator does. The two examples commands get that far with a saved Python file whose docstring names the problem
        {
            command: 'LeetCode: Show Hints, when its progress indicator fails', runs: 'showHints.ts showHintsCommand showErrorMessage',
            run: () => showHintsCommand({ lastFetchedProblem: () => resolved, fetchHints: async () => [] }, { withProgress: () => Promise.reject(new Error('boom')) }),
            expected: [['error', 'Error: boom']],
        },
        {
            command: 'LeetCode: Run Examples, when its progress indicator fails', runs: 'runExamples.ts runExamplesCommand showErrorMessage',
            run: async () => { await solutionFile(); await runExamplesCommand(neverAsked as never, { withProgress: () => Promise.reject(new Error('boom')) }); },
            expected: [['error', 'Error: boom']],
        },
        {
            command: 'LeetCode: Debug Examples, when its progress indicator fails', runs: 'debugExamples.ts debugExamplesCommand showErrorMessage',
            run: async () => {
                await solutionFile();
                await debugExamplesCommand(neverAsked as never, { installed: () => true, withProgress: () => Promise.reject(new Error('boom')) });
            },
            expected: [['error', 'Error: boom']],
        },
    ];

    /** A saved Python file in the test's folder that starts with the problem's docstring, shown in an editor. */
    async function solutionFile(): Promise<void> {
        const file = path.join(root, '118-pascals-triangle.py');
        await writeFile(file, formatProblemContent(resolved));
        const editor = await vscode.window.showTextDocument(vscode.Uri.file(file));
        // The premise: VS Code reads it as Python, so the commands get past their checks of the file
        assert.strictEqual(editor.document.languageId, 'python');
    }

    for (const { command, run, expected, alone } of cases) {
        test(`${command}: shown through VS Code's own message function of its kind`, async () => {
            await run();
            assert.deepStrictEqual(shown, expected);
            if (alone) {
                assert.deepStrictEqual(after, expected.map(() => []), 'the message is the one argument of each call: no options, so no modal dialog, and no button');
            }
        });
    }
});
