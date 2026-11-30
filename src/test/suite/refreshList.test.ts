/**
 * Drives "LeetCode: Refresh Problem List" (BACKLOG P0-10f) inside VS Code: what the command runs, with the real
 * crawler and VS Code's own progress, on the extension's own `globalState` (`globalState()`, src/extension.ts) and a
 * transport that answers like LeetCode and never leaves the machine. Nothing here reaches LeetCode or waits for user
 * input (CLAUDE.md, "UI seam"); the messages are recorded, not shown.
 */
import * as assert from 'assert';
import * as vscode from 'vscode';
import { refreshProblemList, RefreshListDeps } from '../../refreshList';
import { globalState } from '../../extension';
import { LeetCodeCrawler } from '../../leetcodeCrawler';
import { Transport } from '../../leetcodeApi';
import { noWait } from '../unit/fixtures';

const EXTENSION_ID = 'nas03.leetcode-problem-fetcher'; // <publisher>.<name> from package.json
/** The key the crawler keeps the list under (src/leetcodeCrawler.ts). */
const STORE_KEY = 'problemList';
const COMMAND_ID = 'leetcode.refreshProblemList';

/** What the command was asked to show. */
interface Shown {
    information: string[];
    errors: string[];
}

function nothingShown(): Shown {
    return { information: [], errors: [] };
}

/** `deps` that record the messages instead of showing them. The progress is VS Code's own, as the command shows it. */
function recording(shown: Shown): RefreshListDeps {
    return {
        showErrorMessage: (message) => { shown.errors.push(message); },
        showInformationMessage: (message) => { shown.information.push(message); },
    };
}

/** A transport that answers like LeetCode listing `count` problems, in pages of 100, and counts its requests. */
function leetCode(count: number): { transport: Transport; requests: () => number } {
    let requests = 0;
    const questions = Array.from({ length: count }, (_, index) => ({
        frontendQuestionId: String(index + 1), title: `Problem ${index + 1}`, titleSlug: `problem-${index + 1}`, difficulty: 'Easy', paidOnly: false,
    }));
    return {
        requests: () => requests,
        transport: async (_query, variables) => {
            requests++;
            const { skip } = variables as { skip: number };
            return { data: { problemsetQuestionList: { total: count, questions: questions.slice(skip, skip + 100) } } };
        },
    };
}

/** The extension's own store, which `activate` gave its crawler: the test is given it after the activation. */
function store(): vscode.Memento {
    const found = globalState();
    assert.ok(found, 'the extension is active, so activate was given its globalState');
    return found;
}

suite('LeetCode: Refresh Problem List', () => {
    // The store is the one the real activation uses: no test finds the list another left, and a later run finds none
    suiteSetup(async () => {
        await vscode.extensions.getExtension(EXTENSION_ID)?.activate();
    });

    setup(async () => {
        await store().update(STORE_KEY, undefined);
    });

    suiteTeardown(async () => {
        await store().update(STORE_KEY, undefined);
    });

    test('fetches the list again although the store holds one younger than a day, and reports how many problems it holds', async () => {
        // An activation fetched the list; a later one answers a search from the store's list, without asking LeetCode —
        // and so misses the problem LeetCode published since
        const first = leetCode(150);
        await new LeetCodeCrawler({ transport: first.transport, listStore: store() }).fetchProblemList();
        assert.strictEqual(first.requests(), 2);
        const later = leetCode(151);
        const crawler = new LeetCodeCrawler({ transport: later.transport, listStore: store() });
        assert.deepStrictEqual(await crawler.searchProblems('151'), []);
        assert.strictEqual(later.requests(), 0);

        // No file is open: the command needs none
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
        assert.strictEqual(vscode.window.activeTextEditor, undefined);
        const shown = nothingShown();

        await refreshProblemList(crawler, recording(shown));

        assert.strictEqual(later.requests(), 2);
        assert.deepStrictEqual(shown.information, ['Problem list refreshed: 151 problems.']);
        assert.deepStrictEqual(shown.errors, []);
        // The search finds the new problem now, and the store holds the new list
        assert.deepStrictEqual((await crawler.searchProblems('151')).map(problem => problem.questionId), ['151']);
        assert.strictEqual(later.requests(), 2);
        assert.strictEqual(store().get<{ problems: unknown[] }>(STORE_KEY)?.problems.length, 151);
    });

    test('runs the crawler it is given: its fetch of the list, once, and reports what it resolved with', async () => {
        const real = new LeetCodeCrawler({ transport: leetCode(2).transport });
        let calls = 0;
        // A crawler of the test's own, around the real one: it counts the calls
        const crawler = { refreshProblemList: () => { calls++; return real.refreshProblemList(); } };
        const shown = nothingShown();

        await refreshProblemList(crawler, recording(shown));

        assert.strictEqual(calls, 1);
        assert.deepStrictEqual(shown.information, ['Problem list refreshed: 2 problems.']);
        assert.deepStrictEqual(shown.errors, []);
    });

    test('when LeetCode does not deliver the list, it reports the cause and the store keeps the list it held', async () => {
        await new LeetCodeCrawler({ transport: leetCode(150).transport, listStore: store() }).fetchProblemList();
        // Stated first, so that the line below compares the store's list to one
        const before = store().get<{ problems: unknown[] }>(STORE_KEY);
        assert.strictEqual(before?.problems.length, 150);
        const shown = nothingShown();

        await refreshProblemList(new LeetCodeCrawler({ transport: async () => { throw new Error('Network Error'); }, listStore: store(), wait: noWait }), recording(shown));

        assert.deepStrictEqual(shown.errors, ['Error: Could not reach LeetCode (Network Error). Check your internet connection, then try again.']);
        assert.deepStrictEqual(shown.information, []);
        assert.deepStrictEqual(store().get(STORE_KEY), before);
    });

    // BACKLOG P2-98: Cancel on the progress. The progress is the test's own, handing the task the token of a
    // `CancellationTokenSource`, as VS Code hands it the token of its Cancel button
    test('Cancel on its progress stops the download: nothing is shown, no page more is asked, and the store keeps the list it held', async () => {
        await new LeetCodeCrawler({ transport: leetCode(150).transport, listStore: store() }).fetchProblemList();
        const before = store().get<{ problems: unknown[] }>(STORE_KEY);
        assert.strictEqual(before?.problems.length, 150);
        let requests = 0;
        const source = new vscode.CancellationTokenSource();
        // The first page is answered; the second is asked for and never answered, and the user cancels then
        const transport: Transport = async (_query, variables) => {
            requests++;
            if ((variables as { skip: number }).skip > 0) {
                source.cancel();
                return new Promise(() => undefined);
            }
            return leetCode(250).transport(_query, variables);
        };
        const shown = nothingShown();
        const reports: unknown[] = [];

        await refreshProblemList(new LeetCodeCrawler({ transport, listStore: store() }), {
            ...recording(shown),
            withProgress: (task) => task({ report: (value) => { reports.push(value); } }, source.token),
        });

        assert.deepStrictEqual(shown.errors, []);
        assert.deepStrictEqual(shown.information, []);
        assert.strictEqual(requests, 2);
        assert.deepStrictEqual(store().get(STORE_KEY), before);
        // The progress was not told the download was done
        assert.deepStrictEqual(reports, [{ increment: 0, message: 'Downloading the problem list from LeetCode...' }]);
        source.dispose();
    });

    test('is registered under its id, which the Command Palette runs', async () => {
        const commands = await vscode.commands.getCommands();

        assert.ok(commands.includes(COMMAND_ID), `Command ${COMMAND_ID} missing from ${commands.length} registered commands`);
    });
});
