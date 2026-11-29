/**
 * Drives "Fetch LeetCode Problem" inside VS Code through its seam, `pickAndFetchProblem`: with a list of the test's
 * own instead of the QuickPick — typed into, picked from and closed by the test — and a crawler whose search waits for
 * the test. The insert runs on a real document. Nothing here reaches LeetCode or waits for user input
 * (CLAUDE.md, "UI seam"); the messages are recorded, not shown.
 */
import * as assert from 'assert';
import * as vscode from 'vscode';
import { LeetCodeError } from '../../leetcodeApi';
import { LeetCodeCrawler, LeetCodeProblem, LeetCodeProblemInfo } from '../../leetcodeCrawler';
import { PickCrawler, PickProblemDeps, pickAndFetchProblem, ProblemList } from '../../pickProblem';
import { formatProblemContent } from '../../text/python';

/** Two problems as `searchProblems` resolves with them, in a search's order: the lowest number first. */
const twoSum: LeetCodeProblemInfo = { questionId: '1', title: 'Two Sum', titleSlug: 'two-sum', difficulty: 'Easy' };
const pascalsTriangle: LeetCodeProblemInfo = { questionId: '118', title: "Pascal's Triangle", titleSlug: 'pascals-triangle', difficulty: 'Easy' };

/** The rows the command makes of them. */
const twoSumRow = { label: '0001. Two Sum', description: 'Difficulty: Easy', detail: 'two-sum', problemNumber: 1, problemName: 'Two Sum', titleSlug: 'two-sum' };
const pascalsTriangleRow = { label: "0118. Pascal's Triangle", description: 'Difficulty: Easy', detail: 'pascals-triangle', problemNumber: 118, problemName: "Pascal's Triangle", titleSlug: 'pascals-triangle' };

/** A problem as `fetchProblem` resolves with it. */
const pascalsTriangleProblem: LeetCodeProblem = {
    title: "Pascal's Triangle",
    description: "Given an integer 'numRows', return the first numRows of Pascal's triangle.",
    difficulty: 'Easy',
    codeSnippet: 'class Solution:\n    def generate(self, numRows: int) -> List[List[int]]:\n        ',
    problemNumber: 118,
};

/** The list the command works on: what the command sets, and what the test can make the user do with it. */
class FakeList implements ProblemList {
    placeholder = '';
    matchOnDescription = true;
    matchOnDetail = true;
    busy = false;
    items: readonly vscode.QuickPickItem[] = [];
    selectedItems: readonly vscode.QuickPickItem[] = [];
    shown = 0;
    disposed = 0;
    private readonly typed: ((value: string) => void)[] = [];
    private readonly accepted: (() => void)[] = [];
    private readonly hidden: (() => void)[] = [];

    show(): void {
        this.shown++;
    }

    dispose(): void {
        this.disposed++;
    }

    onDidChangeValue(listener: (value: string) => unknown): vscode.Disposable {
        this.typed.push(listener);
        return new vscode.Disposable(() => undefined);
    }

    onDidAccept(listener: () => unknown): vscode.Disposable {
        this.accepted.push(listener);
        return new vscode.Disposable(() => undefined);
    }

    onDidHide(listener: () => unknown): vscode.Disposable {
        this.hidden.push(listener);
        return new vscode.Disposable(() => undefined);
    }

    /** The user types `value`: the command hears the change. */
    type(value: string): void {
        this.typed.forEach((listener) => listener(value));
    }

    /** The user presses Enter: on `row`, or on the first row when none is given. */
    pick(row?: vscode.QuickPickItem): void {
        this.selectedItems = row === undefined ? this.items.slice(0, 1) : [row];
        this.accepted.forEach((listener) => listener());
    }

    /** The user presses Escape. */
    escape(): void {
        this.hidden.forEach((listener) => listener());
    }
}

/** One search as the command asked it. The test settles it when it chooses. */
interface Asked {
    query: string;
    limit: number | undefined;
    /** When the command asked. */
    at: number;
    resolve(problems: LeetCodeProblemInfo[]): void;
    reject(error: unknown): void;
}

/**
 * A crawler whose search waits for the test: each request is added to `asked`. Its fetch answers with Pascal's
 * Triangle and records what it was asked for in `fetched`: number, title and slug.
 */
function crawlerAskedBy(asked: Asked[], fetched: [number, string, string | undefined][] = []): PickCrawler {
    return {
        searchProblems: (query, limit) => new Promise((resolve, reject) => {
            asked.push({ query, limit, at: Date.now(), resolve, reject });
        }),
        fetchProblem: async (problemNumber, problemName, titleSlug) => {
            fetched.push([problemNumber, problemName, titleSlug]);
            return pascalsTriangleProblem;
        },
    };
}

/** `deps` on the test's own list: no delay, and the messages recorded in `shown`. */
function onList(list: FakeList, shown: string[]): PickProblemDeps {
    return {
        createQuickPick: () => list,
        searchDelay: 0,
        withProgress: (task) => task({ report: () => undefined }),
        showErrorMessage: (message) => { shown.push(message); },
        showInformationMessage: (message) => { shown.push(message); },
    };
}

function pause(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Resolves once `ready()` holds. Fails the test when it still does not 2 s later. */
async function until(ready: () => boolean, what: string): Promise<void> {
    for (let i = 0; i < 400 && !ready(); i++) {
        await pause(5);
    }
    assert.ok(ready(), `${what}: not within 2 s`);
}

suite('Fetch LeetCode Problem', () => {
    // No dirty untitled editor is left open for later tests.
    teardown(async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    });

    test('the problems a search finds are the rows of the list: number, title, difficulty and slug', async () => {
        const list = new FakeList();
        const asked: Asked[] = [];
        const shown: string[] = [];
        const run = pickAndFetchProblem(crawlerAskedBy(asked), onList(list, shown));

        list.type('84');
        await until(() => asked.length === 1, 'LeetCode is asked');
        assert.deepStrictEqual([asked[0].query, asked[0].limit], ['84', 10]);
        asked[0].resolve([twoSum, pascalsTriangle]);
        await until(() => !list.busy, 'the list stops waiting');

        assert.strictEqual(list.placeholder, 'Type problem number, title, or "number. title" (e.g., "1. Two Sum")');
        assert.strictEqual(list.matchOnDescription, false);
        assert.strictEqual(list.matchOnDetail, false);
        assert.deepStrictEqual(list.items, [twoSumRow, pascalsTriangleRow]);

        list.escape();
        await run;
        assert.strictEqual(list.shown, 1);
        assert.strictEqual(list.disposed, 1);
        assert.deepStrictEqual(shown, []);
    });

    test('the search starts 300 ms after the last keystroke and asks for what was typed last', async () => {
        const list = new FakeList();
        const asked: Asked[] = [];
        // No delay of the test's own: the command's
        const run = pickAndFetchProblem(crawlerAskedBy(asked), { ...onList(list, []), searchDelay: undefined });
        const firstKeystroke = Date.now();

        list.type('t');
        await pause(40);
        list.type('tw');
        await pause(40);
        list.type('two');
        await pause(200);
        assert.strictEqual(asked.length, 0, 'nothing is asked while the user types or within 200 ms of the last keystroke');
        await until(() => asked.length === 1, 'LeetCode is asked');

        assert.deepStrictEqual([asked[0].query, asked[0].limit], ['two', 10]);
        // 40 ms + 40 ms of typing, then the command's 300 ms; the clock may be rounded down by 1 ms
        assert.ok(asked[0].at - firstKeystroke >= 379, `the search started ${asked[0].at - firstKeystroke} ms after the first keystroke`);

        list.escape();
        await run;
    });

    /**
     * Runs the command on `list` and types two searches, 'tw' then 'two', both left unanswered. `run` resolves once
     * the list is closed; it is wrapped because an `async` function would wait for a promise it returns.
     */
    async function twoSearches(list: FakeList, asked: Asked[], shown: string[] = []): Promise<{ run: Promise<void> }> {
        const run = pickAndFetchProblem(crawlerAskedBy(asked), onList(list, shown));
        list.type('tw');
        await until(() => asked.length === 1, 'the first search is asked');
        list.type('two');
        await until(() => asked.length === 2, 'the second search is asked');
        return { run };
    }

    test('the answer to an earlier search that LeetCode gives late does not replace the newer rows', async () => {
        const list = new FakeList();
        const asked: Asked[] = [];
        const { run } = await twoSearches(list, asked);

        asked[1].resolve([pascalsTriangle]);
        await until(() => !list.busy, 'the list stops waiting');
        asked[0].resolve([twoSum, pascalsTriangle]);
        await pause(20);

        assert.deepStrictEqual(list.items, [pascalsTriangleRow]);
        list.escape();
        await run;
    });

    test('nor does that answer end the wait for the newer search', async () => {
        const list = new FakeList();
        const asked: Asked[] = [];
        const { run } = await twoSearches(list, asked);

        asked[0].resolve([twoSum]);
        await pause(20);

        assert.strictEqual(list.busy, true, 'the newer search is still on its way');
        assert.deepStrictEqual(list.items, []);

        asked[1].resolve([pascalsTriangle]);
        await until(() => !list.busy, 'the list stops waiting');
        assert.deepStrictEqual(list.items, [pascalsTriangleRow]);
        list.escape();
        await run;
    });

    test('a failure of an earlier search is not shown once a newer one was typed, nor does it end the wait', async () => {
        const list = new FakeList();
        const asked: Asked[] = [];
        const shown: string[] = [];
        const { run } = await twoSearches(list, asked, shown);

        asked[0].reject(new LeetCodeError('network', 'Could not reach LeetCode (Network Error). Check your internet connection, then try again.'));
        await pause(20);

        assert.deepStrictEqual(shown, []);
        assert.strictEqual(list.busy, true, 'the newer search is still on its way');

        asked[1].resolve([pascalsTriangle]);
        await until(() => !list.busy, 'the list stops waiting');
        assert.deepStrictEqual(list.items, [pascalsTriangleRow]);
        assert.deepStrictEqual(shown, []);
        list.escape();
        await run;
    });

    test('an empty input clears the list and ends the wait; an answer that comes then is dropped', async () => {
        const list = new FakeList();
        const asked: Asked[] = [];
        const shown: string[] = [];
        const run = pickAndFetchProblem(crawlerAskedBy(asked), onList(list, shown));

        list.type('tw');
        await until(() => asked.length === 1, 'the search is asked');
        list.type('   ');

        assert.deepStrictEqual(list.items, []);
        assert.strictEqual(list.busy, false);

        asked[0].resolve([twoSum]);
        await pause(20);

        assert.deepStrictEqual(list.items, []);
        assert.strictEqual(list.busy, false);
        assert.deepStrictEqual(shown, []);
        list.escape();
        await run;
    });

    test('closing the list before the search starts: nothing is asked', async () => {
        const list = new FakeList();
        const asked: Asked[] = [];
        const run = pickAndFetchProblem(crawlerAskedBy(asked), { ...onList(list, []), searchDelay: 50 });

        list.type('tw');
        list.escape();
        await run;
        await pause(150);

        assert.strictEqual(asked.length, 0);
    });

    // How the latest search reports a failure: the rows that were on screen go, and one toast names its cause (P0-9b
    // changes this form). The list starts empty, so a row is put on screen first: clearing it can then be seen
    for (const [rejection, cause] of [
        [new LeetCodeError('network', 'Could not reach LeetCode (Network Error). Check your internet connection, then try again.'), 'Could not reach LeetCode (Network Error). Check your internet connection, then try again.'],
        // A rejection that is not an Error: the crawler never makes one
        ['LeetCode is down', 'LeetCode is down'],
    ] as const) {
        test(`a failed search empties the list and shows "Search error: <cause>" once: ${cause}`, async () => {
            const list = new FakeList();
            const asked: Asked[] = [];
            const shown: string[] = [];
            const run = pickAndFetchProblem(crawlerAskedBy(asked), onList(list, shown));

            list.type('pasc');
            await until(() => asked.length === 1, 'the first search is asked');
            asked[0].resolve([pascalsTriangle]);
            await until(() => list.items.length === 1, 'the list has its row');
            list.type('pasca');
            await until(() => asked.length === 2, 'the second search is asked');
            asked[1].reject(rejection);
            await until(() => !list.busy, 'the list stops waiting');

            assert.deepStrictEqual(list.items, []);
            assert.deepStrictEqual(shown, [`Search error: ${cause}`]);
            list.escape();
            await run;
        });
    }

    test('the answer to a search still on its way when the list closes is dropped', async () => {
        const list = new FakeList();
        const asked: Asked[] = [];
        const run = pickAndFetchProblem(crawlerAskedBy(asked), onList(list, []));

        list.type('tw');
        await until(() => asked.length === 1, 'the search is asked');
        list.escape();
        await run;

        asked[0].resolve([twoSum]);
        await pause(20);

        assert.strictEqual(list.disposed, 1);
        assert.deepStrictEqual(list.items, []);
    });

    test('a failure of a search still on its way when the list closes is not shown', async () => {
        const list = new FakeList();
        const asked: Asked[] = [];
        const shown: string[] = [];
        const run = pickAndFetchProblem(crawlerAskedBy(asked), onList(list, shown));

        list.type('tw');
        await until(() => asked.length === 1, 'the search is asked');
        list.escape();
        await run;

        asked[0].reject(new LeetCodeError('network', 'Could not reach LeetCode (Network Error). Check your internet connection, then try again.'));
        await pause(20);

        assert.strictEqual(list.disposed, 1);
        assert.deepStrictEqual(list.items, []);
        assert.deepStrictEqual(shown, []);
    });

    test("picking a row fetches that problem by number, title and LeetCode's slug, and inserts it", async () => {
        // Untitled: needs no workspace and writes nothing to disk. Shown, so it is the active editor the command inserts into.
        const document = await vscode.workspace.openTextDocument({ language: 'python', content: 'x = 1\n' });
        await vscode.window.showTextDocument(document);
        const fetched: [number, string, string | undefined][] = [];
        const list = new FakeList();
        const asked: Asked[] = [];
        const shown: string[] = [];
        const run = pickAndFetchProblem(crawlerAskedBy(asked, fetched), onList(list, shown));

        list.type('pasc');
        await until(() => asked.length === 1, 'the search is asked');
        asked[0].resolve([pascalsTriangle]);
        await until(() => list.items.length === 1, 'the list has its row');
        list.pick();
        await run;

        assert.deepStrictEqual(fetched, [[118, "Pascal's Triangle", 'pascals-triangle']]);
        // The document afterwards: the problem as `formatProblemContent` builds it, above the line the document started with
        assert.strictEqual(document.getText(), formatProblemContent(pascalsTriangleProblem) + 'x = 1\n');
        assert.deepStrictEqual(shown, ["Successfully fetched problem: Pascal's Triangle (Easy)"]);
        assert.strictEqual(list.disposed, 1);
    });

    test('closing the list without a pick fetches nothing and inserts nothing', async () => {
        // Untitled: needs no workspace and writes nothing to disk. Shown, so it is the active editor the command inserts into.
        const document = await vscode.workspace.openTextDocument({ language: 'python', content: 'x = 1\n' });
        await vscode.window.showTextDocument(document);
        const fetched: [number, string, string | undefined][] = [];
        const list = new FakeList();
        const asked: Asked[] = [];
        const shown: string[] = [];
        const run = pickAndFetchProblem(crawlerAskedBy(asked, fetched), onList(list, shown));

        list.type('pasc');
        await until(() => asked.length === 1, 'the search is asked');
        asked[0].resolve([pascalsTriangle]);
        await until(() => list.items.length === 1, 'the list has its row');
        list.escape();
        await run;

        assert.deepStrictEqual(fetched, []);
        assert.strictEqual(document.getText(), 'x = 1\n');
        assert.deepStrictEqual(shown, []);
    });

    test('Enter on an empty list closes it, and nothing is fetched', async () => {
        const fetched: [number, string, string | undefined][] = [];
        const list = new FakeList();
        const run = pickAndFetchProblem(crawlerAskedBy([], fetched), onList(list, []));

        list.pick();
        await run;

        assert.deepStrictEqual(fetched, []);
        assert.strictEqual(list.shown, 1);
        assert.strictEqual(list.disposed, 1);
    });

    test("what a search found is still cached when the list is opened again: the same search asks LeetCode once", async () => {
        const requests: unknown[] = [];
        const crawler = new LeetCodeCrawler({
            // Every search is answered with the one problem, however it is asked
            transport: async (query, variables) => {
                requests.push({ query, variables });
                return { data: { problemsetQuestionList: { questions: [{ frontendQuestionId: '118', title: "Pascal's Triangle", titleSlug: 'pascals-triangle', difficulty: 'Easy' }] } } };
            },
        });

        const first = new FakeList();
        const run = pickAndFetchProblem(crawler, onList(first, []));
        first.type('pascal');
        await until(() => !first.busy && first.items.length === 1, 'the first run has its row');
        first.escape();
        await run;

        const again = new FakeList();
        const rerun = pickAndFetchProblem(crawler, onList(again, []));
        again.type('pascal');
        await until(() => !again.busy, 'the second run is answered');
        again.escape();
        await rerun;

        assert.deepStrictEqual(again.items, [pascalsTriangleRow]);
        assert.strictEqual(requests.length, 1);
    });
});
