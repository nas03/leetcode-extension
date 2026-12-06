/**
 * Drives "LeetCode: Fetch Problem" inside VS Code through its seam, `pickAndFetchProblem`: with a list of the test's
 * own instead of the QuickPick — typed into, picked from and closed by the test — and a crawler whose search waits for
 * the test. The insert runs on a real document. Nothing here reaches LeetCode or waits for user input
 * (CLAUDE.md, "UI seam"); the messages are recorded, not shown. The last group runs the command on VS Code's own
 * QuickPick, for what only the real list can show, and the one after it with the setting `leetcode.language` read from VS Code.
 */
import * as assert from 'assert';
import * as vscode from 'vscode';
import { favouritesStore, globalState } from '../../extension';
import { outputPanelMessage } from '../../fetchAndInsert';
import { FAVOURITES_STORE_KEY, FavouritesStore, SyncedStore, syncFavourites } from '../../favourites';
import { LeetCodeError, Transport } from '../../leetcodeApi';
import { LeetCodeCrawler, LeetCodeProblem, ProblemListStore } from '../../leetcodeCrawler';
import { pickAndNewProblemFile } from '../../newFile';
import { PickCrawler, PickProblemDeps, pickAndFetchProblem, ProblemList } from '../../pickProblem';
import { FakeList } from './fakeList';
import { withOutputChannel } from './outputPanel';
import { ListedProblem, searchProblemList } from '../../search/local';
import { formatProblemContent } from '../../text/python';
import { AUTO, unsupportedLanguageMessage } from '../../text/languages';
import { capturedDifficulties, capturedPaidOnly, capturedProblems } from '../unit/capturedList';
import { openUntitled } from './untitled';

// BACKLOG P1-1d. The first suite gives no reader of `leetcode.language` in its specs, so the command's own reads VS Code, where the
// setting is at `auto` unless a test wrote it. The last suite writes one and puts it back in its teardown: a run stopped in between
// would leave it in the profile the runs share, and the next run would fetch in it. So the file starts from the default, whatever
// an earlier run left. (`suiteSetup` is this interface's root hook: `before` is typed, and not defined here)
suiteSetup(async () => {
    await vscode.workspace.getConfiguration('leetcode').update('language', undefined, vscode.ConfigurationTarget.Global);
});

/** Two problems as `searchProblems` resolves with them, in a search's order: the lowest number first; neither is Premium-only on LeetCode. */
const twoSum: ListedProblem = { questionId: '1', title: 'Two Sum', titleSlug: 'two-sum', difficulty: 'Easy', paidOnly: false };
const pascalsTriangle: ListedProblem = { questionId: '118', title: "Pascal's Triangle", titleSlug: 'pascals-triangle', difficulty: 'Easy', paidOnly: false };

/** The rows the command makes of them. */
const twoSumRow = { label: '0001. Two Sum', description: 'Difficulty: Easy', detail: 'two-sum', problemNumber: 1, problemName: 'Two Sum', titleSlug: 'two-sum' };
const pascalsTriangleRow = { label: "0118. Pascal's Triangle", description: 'Difficulty: Easy', detail: 'pascals-triangle', problemNumber: 118, problemName: "Pascal's Triangle", titleSlug: 'pascals-triangle' };

/** What a search rejects with when LeetCode cannot be reached: the message, and the row the command makes of it — its label names Enter, which shows the cause whole (BACKLOG P2-424). */
const unreachable = 'Could not reach LeetCode (Network Error). Check your internet connection, then try again.';
const unreachableRow = { label: 'Search error — press Enter to show the whole cause', detail: unreachable, alwaysShow: true, cause: unreachable };

// BACKLOG P2-49. The row the command makes to say a search waits for LeetCode's problem list — the crawler keeps none: the first search
// of a day downloads it before it can answer, and a refresh with nothing kept on its way, or a list gone stale, has the search wait too
// (BACKLOG P2-369)
const downloadingRow = { label: "Awaiting LeetCode's catalogue", detail: "LeetCode's problem list is being downloaded, before the search can answer", alwaysShow: true };

// BACKLOG P1-3. Four more problems, for a difficulty prefix: LeetCode's numbers, titles and slugs as known on 2026-11-30 — the loop is
// offline —. The difficulties of the nine problems of this file are LeetCode's own since BACKLOG P2-298: the first spec holds each to the
// captured pages of the list for the page that holds it. So are their flags of Premium-only since BACKLOG P2-379, held by the spec after it:
// 170 Premium-only and the eight others free, as the pages say them [read 2026-12-02, one entry a command line]. With Two Sum (Easy) they make a
// list of five: three of its four "sum" titles are Medium, and Two Sum III is Easy
const threeSum: ListedProblem = { questionId: '15', title: '3Sum', titleSlug: '3sum', difficulty: 'Medium', paidOnly: false };
const twoSumII: ListedProblem = { questionId: '167', title: 'Two Sum II - Input Array Is Sorted', titleSlug: 'two-sum-ii-input-array-is-sorted', difficulty: 'Medium', paidOnly: false };
const twoSumIII: ListedProblem = { questionId: '170', title: 'Two Sum III - Data structure design', titleSlug: 'two-sum-iii-data-structure-design', difficulty: 'Easy', paidOnly: true };
const keysAndRooms: ListedProblem = { questionId: '841', title: 'Keys and Rooms', titleSlug: 'keys-and-rooms', difficulty: 'Medium', paidOnly: false };

/** The rows the command makes of them: unmarked, as the rows of every search without a difficulty prefix are; of a Premium-only problem, with "Premium" beside the difficulty (BACKLOG P2-55). */
const threeSumRow = { label: '0015. 3Sum', description: 'Difficulty: Medium', detail: '3sum', problemNumber: 15, problemName: '3Sum', titleSlug: '3sum' };
const twoSumIIRow = { label: '0167. Two Sum II - Input Array Is Sorted', description: 'Difficulty: Medium', detail: 'two-sum-ii-input-array-is-sorted', problemNumber: 167, problemName: 'Two Sum II - Input Array Is Sorted', titleSlug: 'two-sum-ii-input-array-is-sorted' };
const twoSumIIIRow = { label: '0170. Two Sum III - Data structure design', description: 'Difficulty: Easy (Premium)', detail: 'two-sum-iii-data-structure-design', problemNumber: 170, problemName: 'Two Sum III - Data structure design', titleSlug: 'two-sum-iii-data-structure-design' };
const keysAndRoomsRow = { label: '0841. Keys and Rooms', description: 'Difficulty: Medium', detail: 'keys-and-rooms', problemNumber: 841, problemName: 'Keys and Rooms', titleSlug: 'keys-and-rooms' };

// BACKLOG P2-56. A problem whose title holds "tree" and, with two words between, "sum": LeetCode's number, title and slug as known on
// 2026-12-02 — the loop is offline —; Hard, as the captured page of the problems 101 to 200 says (BACKLOG P2-298), and not Premium-only
const maximumPathSum: ListedProblem = { questionId: '124', title: 'Binary Tree Maximum Path Sum', titleSlug: 'binary-tree-maximum-path-sum', difficulty: 'Hard', paidOnly: false };
const maximumPathSumRow = { label: '0124. Binary Tree Maximum Path Sum', description: 'Difficulty: Hard', detail: 'binary-tree-maximum-path-sum', problemNumber: 124, problemName: 'Binary Tree Maximum Path Sum', titleSlug: 'binary-tree-maximum-path-sum' };

// BACKLOG P2-399. Two problems for a space typed where the line has none: LeetCode's number, title and slug as the captured pages of the list give
// them [read 2026-12-03, one entry a command line] — 51 on the page of the problems 1 to 100, Hard and free; 606 on that of 601 to 700, Medium
// and free —. The two specs after the suite opens hold each to its page, as they do the seven above. N-Queens: "n" and "queens" are one word
// of the title, about a hyphen. Construct String from Binary Tree: "str" is in its title twice, in "Construct" and in "String"
const nQueens: ListedProblem = { questionId: '51', title: 'N-Queens', titleSlug: 'n-queens', difficulty: 'Hard', paidOnly: false };
const constructString: ListedProblem = { questionId: '606', title: 'Construct String from Binary Tree', titleSlug: 'construct-string-from-binary-tree', difficulty: 'Medium', paidOnly: false };

/** The rows the command makes of them: unmarked, as every row of a search without a difficulty prefix is. */
const nQueensRow = { label: '0051. N-Queens', description: 'Difficulty: Hard', detail: 'n-queens', problemNumber: 51, problemName: 'N-Queens', titleSlug: 'n-queens' };
const constructStringRow = { label: '0606. Construct String from Binary Tree', description: 'Difficulty: Medium', detail: 'construct-string-from-binary-tree', problemNumber: 606, problemName: 'Construct String from Binary Tree', titleSlug: 'construct-string-from-binary-tree' };

/** The same row with the mark of one that stays listed whatever is typed: the rows of a search typed with a difficulty prefix. */
function alwaysShown(row: vscode.QuickPickItem): vscode.QuickPickItem {
    return { ...row, alwaysShow: true };
}

/** A problem as `fetchProblem` resolves with it. */
const pascalsTriangleProblem: LeetCodeProblem = {
    title: "Pascal's Triangle",
    description: "Given an integer 'numRows', return the first numRows of Pascal's triangle.",
    difficulty: 'Easy',
    codeSnippet: 'class Solution:\n    def generate(self, numRows: int) -> List[List[int]]:\n        ',
    problemNumber: 118,
    // Both in the header of the docstring, as the setting `leetcode.showHeader` has it by default (BACKLOG P1-10b)
    topics: ['Array', 'Dynamic Programming'],
    url: 'https://leetcode.com/problems/pascals-triangle/',
    showHeader: true,
    // Python3: the language a fetch is asked for when none is given (BACKLOG P1-1c). The answer is the test's, whatever language the
    // command asked for; what it asks for is this suite's
    language: 'python3',
};

/** What the command asked the crawler for a problem: the number, the title, LeetCode's slug and the language (BACKLOG P1-1d). */
type Fetched = [number, string, string | undefined, string | undefined];

/** One search as the command asked it. The test settles it when it chooses. */
interface Asked {
    query: string;
    limit: number | undefined;
    /** When the command asked, on the clock of the timers (`performance.now()`), which the wall clock's granularity does not round (BACKLOG P2-54). */
    at: number;
    resolve(problems: ListedProblem[]): void;
    reject(error: unknown): void;
}

/**
 * A crawler whose search waits for the test: each request is added to `asked`. Its fetch answers with Pascal's
 * Triangle and records what it was asked for in `fetched`: the number, the title, the slug and the language.
 */
function crawlerAskedBy(asked: Asked[], fetched: Fetched[] = []): PickCrawler {
    return {
        searchProblems: (query, limit) => new Promise((resolve, reject) => {
            asked.push({ query, limit, at: performance.now(), resolve, reject });
        }),
        fetchProblem: async (problemNumber, problemName, titleSlug, language) => {
            fetched.push([problemNumber, problemName, titleSlug, language]);
            return pascalsTriangleProblem;
        },
    };
}

/**
 * `crawlerAskedBy`, for a crawler that keeps no problem list (BACKLOG P2-49): each search waits for the test, as a search of the real
 * crawler's then waits for the list to download, and the crawler says it keeps none.
 */
function crawlerKeepingNoList(asked: Asked[], fetched: Fetched[] = []): PickCrawler {
    return { ...crawlerAskedBy(asked, fetched), keepsProblemList: () => false };
}

/**
 * A crawler whose search is the real one over `problems`, a list of the test's own — as `searchProblems` runs over the list the
 * crawler keeps —, and whose fetch answers Pascal's Triangle, as `crawlerAskedBy`'s does. Each search's text goes to `asked`, as
 * the command typed it.
 */
function crawlerOver(problems: ListedProblem[], asked: string[], fetched: Fetched[] = []): PickCrawler {
    return {
        ...crawlerAskedBy([], fetched),
        searchProblems: async (query, limit, first) => {
            asked.push(query);
            return searchProblemList(problems, query, limit ?? 10, first);
        },
    };
}

/** `deps` on the list given — the test's own or VS Code's: no delay, and the messages recorded in `shown`. */
function onList(list: ProblemList, shown: string[]): PickProblemDeps {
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

/**
 * A QuickPick of VS Code's own for the command, kept open when the focus leaves it (`ignoreFocusOut`). VS Code hides a list that loses
 * the focus, and the window loses it whenever another window takes the desktop's focus: another VS Code starting, a click elsewhere.
 * Hidden so halfway through a spec, the list took no command and no keystroke and fired no event any more, and the spec failed with
 * "the focus reaches row 2: not within 2 s" (BACKLOG INFRA-43) [executed 2026-11-30, VS Code 1.148.0]. Escape, Enter and another
 * input UI shown still hide it. The command sets no `ignoreFocusOut` of its own, so the spec's value stays.
 */
function ownQuickPick(): vscode.QuickPick<vscode.QuickPickItem> {
    const pick = vscode.window.createQuickPick();
    pick.ignoreFocusOut = true;
    return pick;
}

/** The label of the focused row of a real QuickPick; undefined when no row has the focus. */
function focusedLabel(pick: vscode.QuickPick<vscode.QuickPickItem>): string | undefined {
    return pick.activeItems[0]?.label;
}

/**
 * The workbench's own "select next": the focus moves to the next listed row, and past the last back to the first. VS Code moves
 * it within a few milliseconds, and the move is waited for after it; before it nothing is waited: asked right after the move before, a
 * move took every time on 1.148.0 and on 1.74.0 (BACKLOG INFRA-60; CLAUDE.md, Gotchas). A new set of rows arriving after a move undoes
 * it; `listedLabels` waits 150 ms once its rows are set, before its first move. Resolves with the label the focus came to.
 */
async function moveFocus(pick: vscode.QuickPick<vscode.QuickPickItem>, what: string): Promise<string | undefined> {
    const before = focusedLabel(pick);
    await vscode.commands.executeCommand('workbench.action.quickOpenSelectNext');
    await until(() => focusedLabel(pick) !== undefined && focusedLabel(pick) !== before, what);
    return focusedLabel(pick);
}

/**
 * The labels of the rows as VS Code lists them, from the first of those the command set. The 150 ms first are for the rows'
 * arrival: a move asked at once after rows are set is undone by it, the focus being put on the new rows' first a few milliseconds
 * on (BACKLOG INFRA-60). Once they have arrived, the focus is moved to that first row, wherever VS Code lists it, and then from
 * row to row as many times as there are rows. A row VS Code hides is never reached, so the label before it comes round again in
 * its place. The focus is left on the last row listed.
 */
async function listedLabels(pick: vscode.QuickPick<vscode.QuickPickItem>): Promise<(string | undefined)[]> {
    await pause(150);
    for (let moves = 0; moves < pick.items.length && focusedLabel(pick) !== pick.items[0].label; moves++) {
        await moveFocus(pick, 'the focus moves on');
    }
    const labels = [focusedLabel(pick)];
    for (let step = 1; step < pick.items.length; step++) {
        labels.push(await moveFocus(pick, `the focus reaches row ${step + 1}`));
    }
    return labels;
}

/**
 * The labels of the rows VS Code lists, from the focused row round to it, the focus left where it was. The caller sees that the focus is on
 * VS Code's first listed row, on which it is put whenever rows are set and at every value change (CLAUDE.md, Gotchas): from any other row a
 * walk reads the listed rows as a cycle, which of them is listed first being told by the focus alone (BACKLOG P2-368). `listedLabels` reads
 * as many labels as there are rows — it walks to `items[0]` first —, so it needs every row listed; the rows VS Code hides are left out here.
 * Two rows at least must be listed: with one, the move finds no other row and fails its own wait. Fails the test when the walk does not come
 * round in as many moves as there are rows.
 */
async function listedRound(pick: vscode.QuickPick<vscode.QuickPickItem>): Promise<string[]> {
    const first = focusedLabel(pick);
    assert.ok(first !== undefined, 'a row has the focus');
    const labels = [first];
    for (let moves = 0; moves < pick.items.length; moves++) {
        const next = await moveFocus(pick, 'the focus moves on');
        assert.ok(next !== undefined, 'a row has the focus');
        if (next === first) {
            return labels;
        }
        labels.push(next);
    }
    return assert.fail(`the walk does not come round to ${first}: ${labels.join(' | ')}`);
}

/**
 * Runs the command on a real QuickPick, with the search of the real one over `problems`, types `text` and resolves once the search
 * is answered: the list has stopped waiting with its rows, and VS Code's filter has had its time over them.
 */
async function typedOnQuickPick(problems: ListedProblem[], text: string, fetched: Fetched[] = []):
    Promise<{ pick: vscode.QuickPick<vscode.QuickPickItem>; run: Promise<void> }> {
    const pick = ownQuickPick();
    const run = pickAndFetchProblem(crawlerOver(problems, [], fetched), onList(pick, []));
    pick.value = text;
    await until(() => !pick.busy && pick.items.length > 0, 'the search is answered');
    // VS Code filters on its own time
    await pause(200);
    return { pick, run };
}

suite('LeetCode: Fetch Problem', () => {
    // The command reads the editor before its list opens, and ends at once without one (P0-9c). So that the
    // specs of the list run as they do for a user with a file open, one is shown before each. Untitled: needs no
    // workspace and writes nothing to disk. A spec of the command without an editor closes them first.
    setup(async () => {
        await vscode.window.showTextDocument(await openUntitled('python', 'x = 1\n'));
    });

    // No dirty untitled editor is left open for later tests.
    teardown(async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    });

    // BACKLOG P2-298. The problems of this file are written by hand, so their difficulties are held to LeetCode's for every one that the
    // captured pages of the list hold — all nine: 1, 15 and 51 on the page of the problems 1 to 100, 118, 124, 167 and 170 on that of 101 to
    // 200, 606 on that of 601 to 700, 841 on that of 801 to 900 —, as `src/test/unit/leetcodeCrawler.network.test.ts` holds its lists. Which
    // they are is stated first, so that the reading is of nine and not of none (sorted: the problems are declared in no order of their own).
    // The nine are named here by hand: a problem declared in this file joins the reading when it is added to this list
    test('the difficulties of the problems of this file are LeetCode\'s own: each is what the captured pages of the list give it', () => {
        const onThePages = [twoSum, pascalsTriangle, threeSum, twoSumII, twoSumIII, keysAndRooms, maximumPathSum, nQueens, constructString]
            .filter(problem => capturedDifficulties.has(problem.questionId));
        assert.deepStrictEqual(onThePages.map(problem => problem.questionId).sort(), ['1', '118', '124', '15', '167', '170', '51', '606', '841']);
        for (const problem of onThePages) {
            assert.strictEqual(problem.difficulty, capturedDifficulties.get(problem.questionId), problem.questionId);
        }
    });

    // BACKLOG P2-379. The same nine for whether LeetCode makes the problem Premium-only, held to the captured pages as the spec above holds the
    // difficulties. Which the pages give Premium-only is stated first, so that the reading is of some and not of none. The two pages written by
    // hand further down — the spec of P2-122's and that of P2-55 — are read the same way, in place
    test('the flags of Premium-only of the problems of this file are LeetCode\'s own: each is what the captured pages of the list give it', () => {
        const onThePages = [twoSum, pascalsTriangle, threeSum, twoSumII, twoSumIII, keysAndRooms, maximumPathSum, nQueens, constructString]
            .filter(problem => capturedPaidOnly.has(problem.questionId));
        assert.deepStrictEqual(onThePages.map(problem => problem.questionId).sort(), ['1', '118', '124', '15', '167', '170', '51', '606', '841']);
        assert.deepStrictEqual(onThePages.filter(problem => capturedPaidOnly.get(problem.questionId)).map(problem => problem.questionId), ['170']);
        for (const problem of onThePages) {
            assert.strictEqual(problem.paidOnly, capturedPaidOnly.get(problem.questionId), problem.questionId);
        }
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

        // The forms a search takes, the difficulty prefix among them (BACKLOG P1-3)
        assert.strictEqual(list.placeholder, 'Number, title or "number. title"; e:, m: or h: first for a difficulty');
        assert.strictEqual(list.matchOnDescription, false);
        assert.strictEqual(list.matchOnDetail, false);
        assert.deepStrictEqual(list.items, [twoSumRow, pascalsTriangleRow]);

        list.escape();
        await run;
        assert.strictEqual(list.shown, 1);
        assert.strictEqual(list.disposed, 1);
        assert.deepStrictEqual(shown, []);
    });

    // BACKLOG P2-55, a human's decision. LeetCode gives the description of a Premium-only problem to subscribers only, and a pick of one ends in
    // that message: the row says so before the pick, "Premium" beside the difficulty and in plain text — no `$(…)`, which VS Code may read as an
    // icon (P2-23). The search is the real one over a list of the test's own. Of its four problems Two Sum III alone is Premium-only
    test('the row of a Premium-only problem says so beside its difficulty, in plain text; the other rows say the difficulty alone', async () => {
        const list = new FakeList();
        const asked: string[] = [];
        const shown: string[] = [];
        const run = pickAndFetchProblem(crawlerOver([twoSum, threeSum, twoSumII, twoSumIII], asked), onList(list, shown));

        list.type('two sum');
        await until(() => asked.length === 1 && !list.busy, 'the search is answered');
        assert.deepStrictEqual(list.items.map((row) => row.label), ['0001. Two Sum', '0167. Two Sum II - Input Array Is Sorted', '0170. Two Sum III - Data structure design']);
        assert.deepStrictEqual(list.items.map((row) => row.description), ['Difficulty: Easy', 'Difficulty: Medium', 'Difficulty: Easy (Premium)']);

        // Typed with a difficulty prefix: the same said, in rows made to stay listed whatever is typed
        list.type('e: two sum');
        await until(() => asked.length === 2 && !list.busy, 'the second search is answered');
        assert.deepStrictEqual(list.items, [alwaysShown(twoSumRow), alwaysShown(twoSumIIIRow)]);

        list.escape();
        await run;
        assert.deepStrictEqual(shown, []);
    });

    // BACKLOG P1-3. A search typed with a difficulty prefix. The command asks the crawler for the text as typed — the prefix is the
    // search's to read —, and the rows it makes of the answer carry the mark of a row that stays listed whatever is typed: VS Code's
    // own list hides a row whose line does not match what is typed, and no line of a problem contains "m:" (the suite below, on that
    // list). The search here is the real one over a list of the test's own
    test('a search typed with a difficulty prefix is asked for as typed, lists the problems of that difficulty alone, and its rows are made to stay listed', async () => {
        const list = new FakeList();
        const asked: string[] = [];
        const shown: string[] = [];
        const run = pickAndFetchProblem(crawlerOver([twoSum, threeSum, twoSumIII, twoSumII], asked), onList(list, shown));

        // With a title: of the three "Two Sum" problems, Two Sum II alone is Medium
        list.type('m: two sum');
        await until(() => !list.busy, 'the list stops waiting');
        assert.deepStrictEqual(asked, ['m: two sum']);
        assert.deepStrictEqual(list.items, [alwaysShown(twoSumIIRow)]);

        // Alone: every problem of the difficulty, lowest number first
        list.type('m:');
        await until(() => asked.length === 2 && !list.busy, 'the second search is answered');
        assert.deepStrictEqual(list.items, [alwaysShown(threeSumRow), alwaysShown(twoSumIIRow)]);

        // The prefix typed away: the same list is searched as a whole, and its rows are left to VS Code's filter, unmarked
        list.type('two sum');
        await until(() => asked.length === 3 && !list.busy, 'the third search is answered');
        assert.deepStrictEqual(asked, ['m: two sum', 'm:', 'two sum']);
        assert.deepStrictEqual(list.items, [twoSumRow, twoSumIIRow, twoSumIIIRow]);

        list.escape();
        await run;
        assert.deepStrictEqual(shown, []);
    });

    // BACKLOG P2-86. What the list holds from a keystroke to the answer of the search the keystroke starts: the command sets the list
    // waiting and leaves the rows as they were, for every search alike, and only an empty input clears them at once. So the rows of a
    // prefixed search, made to stay listed whatever is typed, are the list's until the newer search answers, and Enter takes the row it
    // shows then. That they stay is the loop's decision; the reasons are in the item's record. Both searches wait for the test, so no
    // reading here rests on a timing. The two forms the item names: typed on, and the prefix typed away
    test('the rows of a search typed with a difficulty prefix stay until the search typed on answers; Enter before that fetches one of them', async () => {
        const list = new FakeList();
        const asked: Asked[] = [];
        const fetched: Fetched[] = [];
        const shown: string[] = [];
        const run = pickAndFetchProblem(crawlerAskedBy(asked, fetched), onList(list, shown));

        list.type('m: two');
        await until(() => asked.length === 1, 'the first search is asked');
        asked[0].resolve([twoSumII]);
        await until(() => !list.busy, 'the list stops waiting');
        assert.deepStrictEqual(list.items, [alwaysShown(twoSumIIRow)]);

        // In the turn of the keystroke: the pause after it has only begun
        list.type('m: two zzz');
        assert.strictEqual(list.busy, true, 'the list waits for the newer search');
        assert.deepStrictEqual(list.items, [alwaysShown(twoSumIIRow)], 'the rows stay meanwhile');
        // And once that search is asked, while its answer is on its way
        await until(() => asked.length === 2, 'the second search is asked');
        assert.strictEqual(asked[1].query, 'm: two zzz');
        assert.strictEqual(list.busy, true, 'the list waits for the newer search');
        assert.deepStrictEqual(list.items, [alwaysShown(twoSumIIRow)], 'the rows stay meanwhile');

        list.pick();
        await run;
        assert.deepStrictEqual(fetched, [[167, 'Two Sum II - Input Array Is Sorted', 'two-sum-ii-input-array-is-sorted', 'python3']]);
        assert.deepStrictEqual(shown, ["Successfully fetched problem: Pascal's Triangle (Easy)"]);
    });

    // BACKLOG P2-295. The prefix typed away, the text left is an ordinary query: the rows stay, unmarked in the turn of the keystroke, so
    // that VS Code's filter narrows them as it does a search's without the prefix (on VS Code's own list: the last spec of the suite)
    test('the prefix typed away, the rows of such a search stay unmarked until the search typed without it replaces them', async () => {
        const list = new FakeList();
        const asked: Asked[] = [];
        const shown: string[] = [];
        const run = pickAndFetchProblem(crawlerAskedBy(asked), onList(list, shown));

        list.type('m: two');
        await until(() => asked.length === 1, 'the first search is asked');
        asked[0].resolve([twoSumII]);
        await until(() => !list.busy, 'the list stops waiting');

        list.type('two');
        assert.strictEqual(list.busy, true, 'the list waits for the newer search');
        assert.deepStrictEqual(list.items, [twoSumIIRow], 'the rows stay, unmarked in the turn of the keystroke');
        await until(() => asked.length === 2, 'the second search is asked');
        assert.strictEqual(list.busy, true, 'the list waits for the newer search');
        assert.deepStrictEqual(list.items, [twoSumIIRow], 'the rows stay unmarked meanwhile');

        asked[1].resolve([twoSum, twoSumII, twoSumIII]);
        await until(() => !list.busy, 'the list stops waiting');
        // The rows of a search without the prefix: unmarked, left to VS Code's filter
        assert.deepStrictEqual(list.items, [twoSumRow, twoSumIIRow, twoSumIIIRow], 'the newer search replaces them');

        list.escape();
        await run;
        assert.deepStrictEqual(shown, []);
    });

    // One list for both commands (`pickProblem`): `LeetCode: New Problem File` searches with the prefix too
    test('the list of LeetCode: New Problem File takes a difficulty prefix too: it is the same list', async () => {
        const list = new FakeList();
        const fetched: Fetched[] = [];
        const shown: string[] = [];
        const run = pickAndNewProblemFile(crawlerOver([twoSum, threeSum, twoSumII], [], fetched), onList(list, shown));

        // Two Sum is the one Easy problem of the three
        list.type('e:');
        await until(() => !list.busy, 'the list stops waiting');
        assert.deepStrictEqual(list.items, [alwaysShown(twoSumRow)]);

        list.escape();
        await run;
        assert.deepStrictEqual(fetched, []);
        assert.deepStrictEqual(shown, []);
    });

    // BACKLOG P2-54. The command's pause after a keystroke is 50 ms. It was 300, from when every search asked LeetCode: a search over the
    // kept problem list takes a fraction of a millisecond (the item's record), so the pause was most of the time between the last keystroke
    // and the rows. The digit is the unit specs', under fake timers: from the README, by the reader `delay` (src/test/unit/readme.test.ts),
    // and against each keystroke (src/test/unit/pickProblem.test.ts). Read here, on the host's own clock, is that the command waits: a
    // lower bound alone, for a busy host starts the search later, never earlier — and the half of the pause, a margin for a host not
    // measured (the floor's, Windows'), since the digit is the unit specs' and a command that does not wait reads a millisecond or two.
    // `performance.now()` is the clock of the timers, which the granularity of the wall clock does not round. The keystrokes are typed in
    // one turn, where no timer of the host's runs between them: with a pause of the test's own between two, a host slow enough to let the
    // command's pause end there would rightly ask for the earlier text
    test('after a keystroke the command waits before it searches, and asks only for what was typed last', async () => {
        const list = new FakeList();
        const asked: Asked[] = [];
        // No delay of the test's own: the command's
        const run = pickAndFetchProblem(crawlerAskedBy(asked), { ...onList(list, []), searchDelay: undefined });

        list.type('t');
        list.type('tw');
        list.type('two');
        const lastKeystroke = performance.now();
        await until(() => asked.length >= 1, 'LeetCode is asked');
        // Were the pause not started again at each keystroke, the searches of the two before would follow within milliseconds
        await pause(20);

        assert.deepStrictEqual(asked.map((search) => [search.query, search.limit]), [['two', 10]], 'one search, for what was typed last');
        // Half the command's 50 ms
        assert.ok(asked[0].at - lastKeystroke >= 25, `the search started ${asked[0].at - lastKeystroke} ms after the last keystroke`);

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

        asked[0].reject(new LeetCodeError('network', unreachable));
        await pause(20);

        assert.deepStrictEqual(shown, []);
        assert.deepStrictEqual(list.items, [], 'the earlier failure leaves no row either');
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

    // How the latest search reports a failure (P0-9b): the rows that were on screen make way for one row that says
    // the cause, and no message is shown as it fails — Enter on the row shows the cause whole (BACKLOG P2-424, below). The list
    // starts empty, so a row is put on screen first: that it goes can then be seen
    for (const [rejection, cause] of [
        [new LeetCodeError('network', unreachable), unreachable],
        // A rejection that is not an Error: the crawler never makes one
        ['LeetCode is down', 'LeetCode is down'],
    ] as const) {
        test(`a failed search replaces the rows with one that says the cause, and shows no message: ${cause}`, async () => {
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

            assert.deepStrictEqual(list.items, [{ ...unreachableRow, detail: cause, cause }]);
            assert.deepStrictEqual(shown, []);
            list.escape();
            await run;
        });
    }

    /**
     * Runs the command on the test's list and types a search LeetCode cannot be reached for. Resolves once the row
     * of that failure is in the list; `fetched` records what a pick would fetch.
     */
    async function failedSearchOnList(fetched: Fetched[] = []): Promise<{ list: FakeList; asked: Asked[]; shown: string[]; run: Promise<void> }> {
        const list = new FakeList();
        const asked: Asked[] = [];
        const shown: string[] = [];
        const run = pickAndFetchProblem(crawlerAskedBy(asked, fetched), onList(list, shown));
        list.type('pasc');
        await until(() => asked.length === 1, 'the search is asked');
        asked[0].reject(new LeetCodeError('network', unreachable));
        await until(() => !list.busy, 'the list stops waiting');
        return { list, asked, shown, run };
    }

    test('the row of a failed search stays while a newer search is on its way, and that search replaces it', async () => {
        const { list, asked, shown, run } = await failedSearchOnList();

        list.type('two');
        await until(() => asked.length === 2, 'the second search is asked');
        assert.strictEqual(list.busy, true, 'the newer search is on its way');
        assert.deepStrictEqual(list.items, [unreachableRow], 'the row stays meanwhile');

        asked[1].resolve([twoSum]);
        await until(() => !list.busy, 'the list stops waiting');
        assert.deepStrictEqual(list.items, [twoSumRow]);
        assert.deepStrictEqual(shown, []);
        list.escape();
        await run;
    });

    test('a newer search that fails too replaces the row, and neither failure shows a message', async () => {
        const { list, asked, shown, run } = await failedSearchOnList();
        const rateLimited = 'LeetCode is rate-limiting requests (HTTP 429). Wait a minute, then try again.';

        list.type('two');
        await until(() => asked.length === 2, 'the second search is asked');
        asked[1].reject(new LeetCodeError('rate-limited', rateLimited));
        await until(() => !list.busy, 'the list stops waiting');

        assert.deepStrictEqual(list.items, [{ ...unreachableRow, detail: rateLimited, cause: rateLimited }]);
        assert.deepStrictEqual(shown, []);
        list.escape();
        await run;
    });

    test('an empty input removes the row', async () => {
        const { list, shown, run } = await failedSearchOnList();
        assert.deepStrictEqual(list.items, [unreachableRow]);

        list.type('   ');

        assert.deepStrictEqual(list.items, []);
        assert.strictEqual(list.busy, false);
        assert.deepStrictEqual(shown, []);
        list.escape();
        await run;
    });

    // BACKLOG P2-424, a human's decision of 2026-12-03. The row is no problem still, and Enter on it shows the cause whole: the row's one line cuts a cause that
    // is long (P2-22's record). Which of VS Code's functions shows it is the case of the default in src/test/suite/defaultMessages.test.ts
    test('Enter on the row fetches nothing, closes the list and shows the cause', async () => {
        const fetched: Fetched[] = [];
        const { list, shown, run } = await failedSearchOnList(fetched);
        assert.deepStrictEqual(shown, [], 'nothing is shown before Enter');

        list.pick(list.items[0]);
        await run;

        assert.deepStrictEqual(fetched, []);
        assert.deepStrictEqual(shown, [unreachable]);
        assert.strictEqual(list.disposed, 1);
    });

    // The spec above reads both message functions through one recorder: here the cause is read to go through the error one alone, and once the list is
    // closed — the command is done with the list when it asks for the message
    test('the cause goes through the error messages alone, once the list is disposed', async () => {
        const list = new FakeList();
        const asked: Asked[] = [];
        const errors: [number, string][] = [];
        const informations: string[] = [];
        const run = pickAndFetchProblem(crawlerAskedBy(asked), {
            ...onList(list, []),
            showErrorMessage: (message) => { errors.push([list.disposed, message]); },
            showInformationMessage: (message) => { informations.push(message); },
        });
        list.type('pasc');
        await until(() => asked.length === 1, 'the search is asked');
        asked[0].reject(new LeetCodeError('network', unreachable));
        await until(() => !list.busy, 'the list stops waiting');

        list.pick(list.items[0]);
        await run;

        assert.deepStrictEqual(errors, [[1, unreachable]]);
        assert.deepStrictEqual(informations, []);
    });

    // With the row selected when Escape is pressed: the test's list selects nothing until a pick, and the cause is to be Enter's alone whatever the list holds
    // when it closes. VS Code's own list at a hide — the row focused, none selected — is the spec of that below, on its own QuickPick
    test('Escape on the row closes the list and shows nothing: the cause is shown by Enter alone', async () => {
        const { list, shown, run } = await failedSearchOnList();

        list.selectedItems = list.items;
        list.escape();
        await run;

        assert.deepStrictEqual(shown, []);
        assert.strictEqual(list.disposed, 1);
    });

    // The row gone, a newer search having answered: a pick then fetches the problem, and nothing of the cause is shown
    test('after a newer search replaced the row, a pick of a problem row fetches it and shows no cause', async () => {
        const fetched: Fetched[] = [];
        const { list, asked, shown, run } = await failedSearchOnList(fetched);

        list.type('two');
        await until(() => asked.length === 2, 'the second search is asked');
        asked[1].resolve([twoSum]);
        await until(() => !list.busy, 'the list stops waiting');
        assert.deepStrictEqual(list.items, [twoSumRow]);

        list.pick(list.items[0]);
        await run;

        assert.deepStrictEqual(fetched, [[1, 'Two Sum', 'two-sum', 'python3']]);
        assert.deepStrictEqual(shown, ["Successfully fetched problem: Pascal's Triangle (Easy)"]);
    });

    // One list for both commands (`pickProblem`): the list of "LeetCode: New Problem File" shows the cause the same way, and no file is made — had the pick
    // gone on to `newProblemFile`, its message that no folder is open would be shown too: no folder is, and no reader of the setting is given
    test('the list of LeetCode: New Problem File shows the cause on Enter the same way, and no file is made', async () => {
        const list = new FakeList();
        const asked: Asked[] = [];
        const shown: string[] = [];
        const run = pickAndNewProblemFile(crawlerAskedBy(asked), onList(list, shown));
        list.type('pasc');
        await until(() => asked.length === 1, 'the search is asked');
        asked[0].reject(new LeetCodeError('network', unreachable));
        await until(() => !list.busy, 'the list stops waiting');
        assert.deepStrictEqual(list.items, [unreachableRow]);

        list.pick(list.items[0]);
        await run;

        assert.deepStrictEqual(shown, [unreachable]);
    });

    // BACKLOG P2-49. The first search of a day downloads LeetCode's problem list before it can answer, and until then the list was busy with
    // no row and no word. While such a search waits — the crawler says it keeps no problem list —, the list says so in one row, from the
    // moment the search is asked until it answers. What else the row does is in src/test/unit/pickProblem.test.ts
    test('while a search waits for LeetCode\'s problem list, the list says so in one row, and the answer replaces it', async () => {
        const list = new FakeList();
        const asked: Asked[] = [];
        const shown: string[] = [];
        const run = pickAndFetchProblem(crawlerKeepingNoList(asked), onList(list, shown));

        list.type('84');
        await until(() => asked.length === 1, 'the search is asked');
        assert.strictEqual(list.busy, true, 'the list waits for the problem list');
        assert.deepStrictEqual(list.items, [downloadingRow]);

        asked[0].resolve([pascalsTriangle]);
        await until(() => !list.busy, 'the list stops waiting');
        assert.deepStrictEqual(list.items, [pascalsTriangleRow]);
        assert.deepStrictEqual(shown, []);

        list.escape();
        await run;
    });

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

        asked[0].reject(new LeetCodeError('network', unreachable));
        await pause(20);

        assert.strictEqual(list.disposed, 1);
        assert.deepStrictEqual(list.items, []);
        assert.deepStrictEqual(shown, []);
    });

    test("picking a row fetches that problem by number, title and LeetCode's slug, and inserts it", async () => {
        // Untitled: needs no workspace and writes nothing to disk. Shown, so it is the active editor the command inserts into.
        const document = await openUntitled('python', 'x = 1\n');
        await vscode.window.showTextDocument(document);
        const fetched: Fetched[] = [];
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

        // The file is Python's and the setting is at auto: the language of the file (BACKLOG P1-1d, the specs below)
        assert.deepStrictEqual(fetched, [[118, "Pascal's Triangle", 'pascals-triangle', 'python3']]);
        // The document afterwards: the problem as `formatProblemContent` builds it, above the line the document started with
        assert.strictEqual(document.getText(), formatProblemContent(pascalsTriangleProblem) + 'x = 1\n');
        assert.deepStrictEqual(shown, ["Successfully fetched problem: Pascal's Triangle (Easy)"]);
        assert.strictEqual(list.disposed, 1);
    });

    // BACKLOG P1-4a. Where the picked problem goes: by the setting `leetcode.insertPosition`, which the command hands to the seam with
    // its other deps. The rule is the seam's suite's (src/test/suite/fetchAndInsert.test.ts), which also reads the setting from VS Code.
    test('set to cursor, the picked problem goes where the cursor is, not above the first line', async () => {
        // Untitled: needs no workspace and writes nothing to disk. Shown, so it is the active editor the command reads and inserts into.
        const document = await openUntitled('python', 'first\nsecond\n');
        const editor = await vscode.window.showTextDocument(document);
        // Further in the first line: the problem starts below it
        editor.selection = new vscode.Selection(0, 3, 0, 3);
        const fetched: Fetched[] = [];
        const list = new FakeList();
        const shown: string[] = [];

        const run = pickAndFetchProblem(crawlerAskedBy([], fetched), { ...onList(list, shown), insertPositionSetting: () => 'cursor' });

        list.pick(twoSumRow);
        await run;

        assert.strictEqual(document.getText(), 'first\n' + formatProblemContent(pascalsTriangleProblem) + 'second\n');
        assert.deepStrictEqual(shown, ["Successfully fetched problem: Pascal's Triangle (Easy)"]);
    });

    // BACKLOG P1-4b. Picked again into the file that holds it, the problem replaces the description it wrote before: the starter is not written in
    // twice. The command hands the seam nothing new for it. What is replaced and where is the seam's suite's (src/test/suite/fetchAndInsert.test.ts)
    test('picked again into the file that holds it, the problem replaces its description: the starter is not written in twice', async () => {
        // Untitled: needs no workspace and writes nothing to disk. Shown, so it is the active editor the command inserts into.
        const document = await openUntitled('python', 'x = 1\n');
        await vscode.window.showTextDocument(document);
        const shown: string[] = [];

        for (let pick = 0; pick < 2; pick++) {
            const list = new FakeList();
            const run = pickAndFetchProblem(crawlerAskedBy([]), onList(list, shown));
            list.pick(twoSumRow);
            await run;
        }

        // The document afterwards: what the first pick wrote — the file was asked for the problem twice, and holds it once
        assert.strictEqual(document.getText(), formatProblemContent(pascalsTriangleProblem) + 'x = 1\n');
        assert.deepStrictEqual(shown, [
            "Successfully fetched problem: Pascal's Triangle (Easy)",
            "Replaced the description of Pascal's Triangle (Easy). The code below it is unchanged, and the starter code was not written again.",
        ]);
    });

    // BACKLOG P1-1d. The language the problem is fetched in: the one the setting `leetcode.language` names, or, at `auto`, the
    // language of the file that is active when the command runs (`problemLanguage`, src/text/languages.ts). The reader of the
    // setting is the test's here; VS Code's own is the suite below. What a file looks like in another language is in
    // src/test/unit/text/comments.test.ts (P1-1b): the answer is the test's to give, a Python problem in every row
    for (const [caseName, setting, languageId, language] of [
        ['the language the setting names', 'golang', 'python', 'golang'],
        ['at auto, the language of the file', AUTO, 'java', 'java'],
        ['at auto, Python3 for a file in a language the extension does not write in', AUTO, 'plaintext', 'python3'],
        // What a typo in settings.json leaves: a value of another type counts as the default
        ['at auto for a setting of another type', true, 'java', 'java'],
    ] as const) {
        test(`fetches the problem in ${caseName}`, async () => {
            // Untitled: needs no workspace and writes nothing to disk. Shown, so it is the active editor the command reads
            const document = await openUntitled(languageId, 'x = 1\n');
            await vscode.window.showTextDocument(document);
            assert.strictEqual(document.languageId, languageId, 'VS Code gives the document the language it was opened with');
            const fetched: Fetched[] = [];
            const list = new FakeList();
            const shown: string[] = [];
            const run = pickAndFetchProblem(crawlerAskedBy([], fetched), { ...onList(list, shown), languageSetting: () => setting });

            list.pick(twoSumRow);
            await run;

            assert.deepStrictEqual(fetched, [[1, 'Two Sum', 'two-sum', language]]);
            // The answer is the test's: the Python problem, above the line the document started with
            assert.strictEqual(document.getText(), formatProblemContent(pascalsTriangleProblem) + 'x = 1\n');
            assert.deepStrictEqual(shown, ["Successfully fetched problem: Pascal's Triangle (Easy)"]);
        });
    }

    // The file is in a language the extension writes in: the setting decides alone, and is reported alone
    test('a setting that names no language the extension supports is reported before the list opens: nothing is searched, fetched or inserted', async () => {
        // Untitled: needs no workspace and writes nothing to disk. Shown, so it is the active editor the command reads
        const document = await openUntitled('java', 'x = 1\n');
        await vscode.window.showTextDocument(document);
        const fetched: Fetched[] = [];
        const list = new FakeList();
        const asked: Asked[] = [];
        // Recorded apart, as `onList` does not: that it is an error, and that nothing else is said
        const errors: string[] = [];
        const information: string[] = [];
        // `python` is what VS Code calls Python. LeetCode's Python 2 is `python` too, which the extension leaves out
        const run = pickAndFetchProblem(crawlerAskedBy(asked, fetched), {
            ...onList(list, []),
            showErrorMessage: (message) => { errors.push(message); },
            showInformationMessage: (message) => { information.push(message); },
            languageSetting: () => 'python',
        });
        // Escape, should a list have opened after all: no test waits for input
        list.escape();
        await run;

        assert.deepStrictEqual(errors, [unsupportedLanguageMessage('python')]);
        assert.deepStrictEqual(information, []);
        assert.strictEqual(list.shown, 0);
        assert.deepStrictEqual(asked, []);
        assert.deepStrictEqual(fetched, []);
        assert.strictEqual(document.getText(), 'x = 1\n');
    });

    test('with no file open, the missing file is what is reported: it comes before a setting that names no language', async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
        const fetched: Fetched[] = [];
        const list = new FakeList();
        const shown: string[] = [];

        const run = pickAndFetchProblem(crawlerAskedBy([], fetched), { ...onList(list, shown), languageSetting: () => 'python' });
        // Escape, should a list have opened after all: no test waits for input
        list.escape();
        await run;

        assert.deepStrictEqual(shown, ['No active editor found. Please open a file first.']);
        assert.strictEqual(list.shown, 0);
        assert.deepStrictEqual(fetched, []);
    });

    test('closing the list without a pick fetches nothing and inserts nothing', async () => {
        // Untitled: needs no workspace and writes nothing to disk. Shown, so it is the active editor the command inserts into.
        const document = await openUntitled('python', 'x = 1\n');
        await vscode.window.showTextDocument(document);
        const fetched: Fetched[] = [];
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
        const fetched: Fetched[] = [];
        const list = new FakeList();
        const run = pickAndFetchProblem(crawlerAskedBy([], fetched), onList(list, []));

        list.pick();
        await run;

        assert.deepStrictEqual(fetched, []);
        assert.strictEqual(list.shown, 1);
        assert.strictEqual(list.disposed, 1);
    });

    test('with no file open, the command reports that at once: no list opens, and nothing is searched or fetched', async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
        const fetched: Fetched[] = [];
        const list = new FakeList();
        const asked: Asked[] = [];
        const shown: string[] = [];

        const run = pickAndFetchProblem(crawlerAskedBy(asked, fetched), onList(list, shown));
        // Escape, should a list have opened after all: no test waits for input
        list.escape();
        await run;

        assert.deepStrictEqual(shown, ['No active editor found. Please open a file first.']);
        assert.strictEqual(list.shown, 0);
        assert.deepStrictEqual(asked, []);
        assert.deepStrictEqual(fetched, []);
    });

    // BACKLOG P2-42. With the Output panel focused and no file shown, VS Code's active editor is the channel's — the premise is `showOutputChannel`'s —,
    // and it cannot hold the problem: an edit of it resolves `true` and changes nothing [executed 2026-12-04, VS Code 1.74.0 and 1.149.0]. So it is
    // reported as with no file open, before the list opens; up to this item the list opened, the problem was fetched, and the message said it was
    // inserted. The file the suite shows before each spec (`setup`) is closed first, as by the spec above: a channel shown right after that file was
    // shown left it the active editor, the channel's among the visible editors [executed 2026-12-04, VS Code 1.149.0, three runs; the floor not so run];
    // where VS Code leaves another editor the active one, `showOutputChannel` shows the channel's document as a text editor (`./outputPanel.ts`)
    test('with the Output panel focused, it is reported at once: no list opens, and nothing is searched or fetched', async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
        await withOutputChannel(async () => {
            const fetched: Fetched[] = [];
            const list = new FakeList();
            const asked: Asked[] = [];
            const shown: string[] = [];
            const run = pickAndFetchProblem(crawlerAskedBy(asked, fetched), onList(list, shown));
            // Escape, should a list have opened after all: no test waits for input
            list.escape();
            await run;

            assert.deepStrictEqual(shown, [outputPanelMessage]);
            assert.strictEqual(list.shown, 0);
            assert.deepStrictEqual(asked, []);
            assert.deepStrictEqual(fetched, []);
        });
    });

    /** The message of an insert that did not happen, as `src/fetchAndInsert.ts` spells it. */
    const editRejected = 'Could not insert the problem: the file that was active when you ran the command did not take it. Open that file and run the command again.';

    /**
     * Runs the command with a document shown first and picks Pascal's Triangle. LeetCode's answer then waits for
     * the test: `answer(problem)` lets it continue. Resolves once the fetch is on its way.
     */
    async function pickedAndFetching(): Promise<{ first: vscode.TextDocument; shown: string[]; answer(problem: LeetCodeProblem): void; run: Promise<void> }> {
        // Untitled: needs no workspace and writes nothing to disk. Shown, so it is the active editor when the command runs
        const first = await openUntitled('python', 'first\n');
        await vscode.window.showTextDocument(first);
        const asked: Asked[] = [];
        const shown: string[] = [];
        let answer: (problem: LeetCodeProblem) => void = () => undefined;
        let fetching = 0;
        const list = new FakeList();
        const run = pickAndFetchProblem({
            ...crawlerAskedBy(asked),
            fetchProblem: () => {
                fetching++;
                return new Promise<LeetCodeProblem>((resolve) => { answer = resolve; });
            },
        }, onList(list, shown));

        list.type('pasc');
        await until(() => asked.length === 1, 'the search is asked');
        asked[0].resolve([pascalsTriangle]);
        await until(() => list.items.length === 1, 'the list has its row');
        list.pick();
        await until(() => fetching === 1, 'LeetCode is asked for the problem');
        return { first, shown, answer, run };
    }

    // Untitled: needs no workspace and writes nothing to disk
    async function openSecond(options?: vscode.TextDocumentShowOptions) {
        const second = await openUntitled('python', 'second\n');
        await vscode.window.showTextDocument(second, options);
        return second;
    }

    test('the problem goes into the file that was active when the command ran, not into one shown beside it meanwhile', async () => {
        const { first, shown, answer, run } = await pickedAndFetching();
        // Shown in a group of its own, so that the first file stays in view
        const second = await openSecond({ viewColumn: vscode.ViewColumn.Beside });
        assert.strictEqual(vscode.window.activeTextEditor?.document, second);
        answer(pascalsTriangleProblem);
        await run;

        assert.strictEqual(first.getText(), formatProblemContent(pascalsTriangleProblem) + 'first\n');
        assert.strictEqual(second.getText(), 'second\n');
        assert.deepStrictEqual(shown, ["Successfully fetched problem: Pascal's Triangle (Easy)"]);
    });

    // The first file is still open, but another one is in front of its group: VS Code refuses an edit to its editor then
    // (measured in VS Code 1.74.0 and 1.148.0), so the seam shows the first file again and inserts there; nothing goes into the
    // other file. BACKLOG P2-41 (decided by a human, 2026-11-30): up to it the insert was reported as not done — this spec said so,
    // and was changed on purpose, under that decision
    test('a file shown in its place meanwhile takes nothing: the file the command ran in is shown again and takes the problem', async () => {
        const { first, shown, answer, run } = await pickedAndFetching();
        const second = await openSecond();
        answer(pascalsTriangleProblem);
        await run;

        assert.strictEqual(first.getText(), formatProblemContent(pascalsTriangleProblem) + 'first\n');
        assert.strictEqual(second.getText(), 'second\n');
        // In front of its group again, over the file shown in its place. Where the focus goes then — into the file shown again, when the
        // file shown in its place had it (P2-185) — is `fetchAndInsert.test.ts`'s to state (BACKLOG P2-180, P2-185)
        assert.ok(vscode.window.visibleTextEditors.some((visible) => visible.document === first));
        assert.ok(!vscode.window.visibleTextEditors.some((visible) => visible.document === second));
        assert.deepStrictEqual(shown, ["Successfully fetched problem: Pascal's Triangle (Easy)"]);
    });

    // BACKLOG P2-301. Since BACKLOG P2-60 a problem LeetCode offers in Pandas alone comes in Pandas when Python3 is asked for, and no
    // message said so: the starter alone did. The problem's two languages differ, and the message says so
    test('says when the problem came in another language than the one asked for', async () => {
        const { first, shown, answer, run } = await pickedAndFetching();
        // As the crawler resolves with it: written in Pandas, LeetCode's starter for it, and the language asked for said beside it
        const inPandas: LeetCodeProblem = {
            ...pascalsTriangleProblem,
            language: 'pythondata',
            askedLanguage: 'python3',
            codeSnippet: 'import pandas as pd\n\ndef generate(numRows: int) -> pd.DataFrame:\n    ',
        };
        answer(inPandas);
        await run;

        assert.strictEqual(first.getText(), formatProblemContent(inPandas) + 'first\n');
        assert.deepStrictEqual(shown, ["Successfully fetched problem: Pascal's Triangle (Easy). LeetCode has no Python3 starter for it, so it came in Pandas."]);
    });

    // BACKLOG P2-41: a file closed meanwhile is not opened again — the insert is reported as not done
    test('a file closed meanwhile takes nothing, and the insert is reported as not done', async () => {
        const { first, shown, answer, run } = await pickedAndFetching();
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
        answer(pascalsTriangleProblem);
        await run;

        assert.ok(!vscode.workspace.textDocuments.includes(first), 'the file is closed');
        assert.strictEqual(vscode.window.activeTextEditor, undefined);
        assert.deepStrictEqual(shown, [editRejected]);
    });

    // The real crawler, on a transport that answers in full as soon as it is asked. Since BACKLOG P0-10e a search takes the problem
    // list, which the crawler keeps for a day (P0-10c): the list's one page is the only request, and the search keeps nothing of its own
    test("the problem list a search took is still kept when the list is opened again: the same search asks LeetCode once", async () => {
        const requests: { query: string; variables: unknown }[] = [];
        // LeetCode's answer to the problem-list query: one page, holding the one problem
        const page = { data: { problemsetQuestionList: { total: 1, questions: [{ frontendQuestionId: '118', title: "Pascal's Triangle", titleSlug: 'pascals-triangle', difficulty: 'Easy', paidOnly: false }] } } };
        // BACKLOG P2-380. The page is written by hand and spells a difficulty and a flag: each is LeetCode's own, held to the captured pages
        // of the list — they hold 118 —, as the spec of P2-122 reads its page further down
        const onTheCapturedPages = page.data.problemsetQuestionList.questions.filter(question => capturedDifficulties.has(question.frontendQuestionId));
        assert.deepStrictEqual(onTheCapturedPages.map(question => question.frontendQuestionId), ['118']);
        for (const question of onTheCapturedPages) {
            assert.strictEqual(question.difficulty, capturedDifficulties.get(question.frontendQuestionId), question.frontendQuestionId);
            assert.strictEqual(question.paidOnly, capturedPaidOnly.get(question.frontendQuestionId), question.frontendQuestionId);
        }
        const crawler = new LeetCodeCrawler({
            transport: async (query, variables) => {
                requests.push({ query, variables });
                return page;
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
        // That request is the list's page, as the crawler downloads the list — no search with keywords
        assert.deepStrictEqual(requests[0].variables, { categorySlug: '', limit: 100, skip: 0, filters: {} });
    });
});

/**
 * VS Code's own QuickPick instead of the test's list, for what only the real one can show: it hides the rows that do
 * not match what is typed. A value is typed by writing the QuickPick's `value`, which fires `onDidChangeValue` as a
 * keystroke does, and `activeItems` — the focused row, in a list of one row — says whether the row is listed
 * (measured in VS Code 1.74.0 and 1.148.0).
 */
suite("LeetCode: Fetch Problem, on VS Code's own QuickPick", () => {
    // A file is open, as there must be one for the command to open its list (see the suite above)
    setup(async () => {
        await vscode.window.showTextDocument(await openUntitled('python', 'x = 1\n'));
    });

    // A failed test can leave the QuickPick open: the workbench's own close ends the command then. No untitled
    // editor is left open for later tests.
    teardown(async () => {
        await vscode.commands.executeCommand('workbench.action.closeQuickOpen');
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    });

    /** Runs the command on a real QuickPick and types a search LeetCode cannot be reached for. Resolves once the list stops waiting. */
    async function failedSearchOnQuickPick(fetched: Fetched[]):
        Promise<{ pick: vscode.QuickPick<vscode.QuickPickItem>; asked: Asked[]; shown: string[]; run: Promise<void> }> {
        const pick = ownQuickPick();
        const asked: Asked[] = [];
        const shown: string[] = [];
        const run = pickAndFetchProblem(crawlerAskedBy(asked, fetched), onList(pick, shown));
        pick.value = 'pasc';
        await until(() => asked.length === 1, 'the search is asked');
        asked[0].reject(new LeetCodeError('network', unreachable));
        await until(() => !pick.busy, 'the list stops waiting');
        return { pick, asked, shown, run };
    }

    test('the row of a failed search is listed and stays listed whatever is typed; no message is shown', async () => {
        // The row itself is the one the specs above state; here only the real list's filtering is in question
        const { pick, asked, shown, run } = await failedSearchOnQuickPick([]);
        assert.deepStrictEqual(shown, []);

        // 'pasc' matches nothing in the row, and it is listed all the same
        await until(() => pick.activeItems.length === 1, 'the row is listed');
        assert.deepStrictEqual(pick.activeItems, [unreachableRow]);

        // Another value the row does not match: VS Code hides rows that do not match what is typed
        pick.value = 'zzzz';
        await until(() => asked.length === 2, 'the newer search is asked');
        // VS Code filters on its own time, and `activeItems` is read after it could
        await pause(200);
        assert.deepStrictEqual(pick.activeItems, [unreachableRow], 'the row is still listed');
        assert.deepStrictEqual(shown, []);

        // Hidden with the row still focused: no message then either — the cause is shown by Enter alone (BACKLOG P2-424). [read 2026-12-03, VS Code 1.149.0 and
        // 1.74.0, by a line since removed: at the hide `activeItems` held the row and `selectedItems` was empty. A mutant that resolved with the focused row — so
        // showed the cause on Escape — is red here by this assertion alone, the test's own list having no focus to give]
        pick.hide();
        await run;
        assert.deepStrictEqual(shown, []);
    });

    // BACKLOG P2-424: Enter shows the cause, as on the test's list (the suite above); here that the real list's accept reaches it
    test('Enter on the row fetches nothing, closes the list and shows the cause', async () => {
        const fetched: Fetched[] = [];
        const { pick, shown, run } = await failedSearchOnQuickPick(fetched);
        // What the list was accepted with: read in the event, before the command disposes the list
        let accepted: readonly vscode.QuickPickItem[] = [];
        pick.onDidAccept(() => { accepted = pick.selectedItems; });

        let returned = false;
        let rejected = false;
        run.then(() => { returned = true; }, () => { rejected = true; returned = true; });
        // The workbench's own Enter. It is no command of the extension API, as the close the activation spec of
        // extension.test.ts relies on is not
        await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');

        await until(() => returned, 'the command returns once the row is accepted');
        assert.deepStrictEqual(accepted, [unreachableRow], 'the list was accepted on the row, not closed');
        assert.strictEqual(rejected, false, 'the command did not reject');
        assert.deepStrictEqual(fetched, []);
        assert.deepStrictEqual(shown, [unreachable]);
    });

    // BACKLOG P2-49. The first search of a day downloads LeetCode's problem list before it can answer, and until then the list was busy with
    // no row and no word. While such a search waits — the crawler says it keeps no problem list —, the list says so in one row, from the
    // moment the search is asked until it answers: here on VS Code's own list, with the search answered by hand. 'zzzz' is in no line of
    // the row, and it is listed all the same, as the row of a failed search is. The rest of what the row does is in src/test/unit/pickProblem.test.ts
    test('while a search waits for LeetCode\'s problem list, the list says so in one row whatever is typed, and the answer replaces it', async () => {
        const pick = ownQuickPick();
        const asked: Asked[] = [];
        const run = pickAndFetchProblem(crawlerKeepingNoList(asked), onList(pick, []));
        pick.value = 'zzzz';
        await until(() => asked.length === 1, 'the search is asked');
        assert.strictEqual(pick.busy, true, 'the list waits for the problem list');

        await until(() => pick.activeItems.length === 1, 'the row is listed');
        assert.deepStrictEqual(pick.activeItems, [downloadingRow]);

        // The control: the same row without the mark that keeps a row listed whatever is typed. VS Code hides it, as any row whose line does
        // not match what is typed
        pick.items = [{ ...downloadingRow, alwaysShow: undefined }];
        await pause(200);
        assert.deepStrictEqual(pick.activeItems, [], 'the control: VS Code hides the row without the mark');
        pick.items = [downloadingRow];
        await until(() => pick.activeItems.length === 1, 'the row is listed again');

        // The search is answered by hand: the row goes with the answer
        asked[0].resolve([pascalsTriangle]);
        await until(() => !pick.busy, 'the search is answered');
        assert.deepStrictEqual(pick.items, [pascalsTriangleRow], 'the answer replaces the row');

        pick.hide();
        await run;
    });

    // BACKLOG P2-49. The row is no problem: Enter on it closes the list and fetches nothing, as on the row of a failed search — and shows no message,
    // that row's cause being no cause (BACKLOG P2-424)
    test('Enter on the row that says a search waits for the problem list closes the list and fetches nothing', async () => {
        const pick = ownQuickPick();
        const asked: Asked[] = [];
        const fetched: Fetched[] = [];
        const shown: string[] = [];
        const run = pickAndFetchProblem(crawlerKeepingNoList(asked, fetched), onList(pick, shown));
        pick.value = 'zzzz';
        await until(() => asked.length === 1, 'the search is asked');
        await until(() => pick.activeItems.length === 1, 'the row is listed and has the focus');
        // What the list was accepted with: read in the event, before the command disposes the list
        let accepted: readonly vscode.QuickPickItem[] = [];
        pick.onDidAccept(() => { accepted = pick.selectedItems; });

        // The workbench's own Enter, as in 'Enter on the row fetches nothing, closes the list and shows the cause'
        await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
        await run;
        assert.deepStrictEqual(accepted, [downloadingRow], 'the list was accepted on the row, not closed');
        assert.deepStrictEqual(fetched, []);
        assert.deepStrictEqual(shown, []);
    });

    // BACKLOG P2-49. The favourite listed before stays above the row, with the focus on it, so Enter fetches it while the search still waits
    test('the row is listed under a favourite that matches what is typed, with the focus on the favourite: Enter fetches it meanwhile', async () => {
        const pick = ownQuickPick();
        const asked: Asked[] = [];
        const fetched: Fetched[] = [];
        const shown: string[] = [];
        const run = pickAndFetchProblem(crawlerKeepingNoList(asked, fetched), { ...onList(pick, shown), favourites: storeOf([kept(pascalsTriangle)]) });
        pick.value = 'pasc';
        await until(() => asked.length === 1, 'the search is asked');
        // VS Code filters on its own time
        await pause(200);

        assert.strictEqual(focusedLabel(pick), "0118. Pascal's Triangle", 'the focus is on the favourite, listed first');
        // The walk: on to the row under the favourite, and past it back to the favourite, the two rows listed
        assert.strictEqual(await moveFocus(pick, 'the focus moves on'), downloadingRow.label, 'the row is listed under the favourite');
        assert.strictEqual(await moveFocus(pick, 'the focus moves back'), "0118. Pascal's Triangle");
        assert.strictEqual(asked.length, 1, 'the search still waits');

        await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
        await run;
        assert.deepStrictEqual(fetched, [[118, "Pascal's Triangle", 'pascals-triangle', 'python3']]);
        assert.deepStrictEqual(shown, ["Successfully fetched problem: Pascal's Triangle (Easy)"]);
    });

    // BACKLOG P1-3. No line of a problem contains "m:", so on the real list a search typed with that prefix would list nothing: its
    // rows always show (`toRow`). Every row is listed, from the search's first to its last, and no problem of another difficulty
    // is among them. Three rows, and the focus read before the walk: with two, rows read round from the first are the same in the
    // reverse order
    test('the rows of a search typed with a difficulty prefix are listed although no line matches what is typed, in the search\'s order', async () => {
        const { pick, run } = await typedOnQuickPick([twoSum, threeSum, twoSumIII, twoSumII, keysAndRooms], 'm:');

        // The focus is on the row listed first, and that is the search's first
        await until(() => focusedLabel(pick) === threeSumRow.label, 'the focus is on the first row of the search');
        // Two Sum and Two Sum III are Easy; the Medium ones by number: 15, 167, 841
        assert.deepStrictEqual(await listedLabels(pick), [threeSumRow.label, twoSumIIRow.label, keysAndRoomsRow.label]);

        // The control: the same three rows without the mark. VS Code lists none of them, as no line contains "m:"
        pick.items = [threeSumRow, twoSumIIRow, keysAndRoomsRow];
        await pause(200);
        assert.deepStrictEqual(pick.activeItems, []);

        pick.hide();
        await run;
    });

    test('Enter on a row of such a search fetches that problem', async () => {
        // Untitled: needs no workspace and writes nothing to disk. Shown, so it is the active editor the command inserts into
        const document = await openUntitled('python', 'x = 1\n');
        await vscode.window.showTextDocument(document);
        const fetched: Fetched[] = [];
        const { pick, run } = await typedOnQuickPick([twoSum, threeSum, twoSumIII, twoSumII, keysAndRooms], 'm:', fetched);

        // The walk leaves the focus on the last row listed: Keys and Rooms
        assert.deepStrictEqual(await listedLabels(pick), [threeSumRow.label, twoSumIIRow.label, keysAndRoomsRow.label]);
        await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
        await run;

        assert.deepStrictEqual(fetched, [[841, 'Keys and Rooms', 'keys-and-rooms', 'python3']]);
        assert.strictEqual(document.getText(), formatProblemContent(pascalsTriangleProblem) + 'x = 1\n');
    });

    // BACKLOG P2-25. The same for a search without the difficulty prefix: its rows are unmarked, and VS Code's own filter lists them (P1-3). "sum" is in the
    // titles of Two Sum and 3Sum and so in both lines; the search lists the two, by number, and Keys and Rooms — among the problems searched — matches
    // nothing. VS Code lists both rows, in an order of its own that is not in question here (BACKLOG P2-410), and the walk (`listedLabels`) reads both
    // listed and leaves the focus on 3Sum. The workbench's own Enter hands the command that row: the fetch is asked for its number, title and slug, and
    // the problem goes above the first line of the document that was active. Until P2-25, on the real list, Enter on a row that VS Code's filter kept
    // listed read the fetch alone (the spec below, BACKLOG P2-56) or the fetch and the message (P2-295's, further down, on a row of a prefixed search
    // once the prefix was typed away), and the document nowhere: that was read on a row of a prefixed search alone (the spec above, P1-3)
    test('Enter on a row of a search without the prefix, among the rows VS Code lists itself, fetches that problem and inserts it into the document', async () => {
        // Untitled: needs no workspace and writes nothing to disk. Shown, so it is the active editor the command inserts into
        const document = await openUntitled('python', 'x = 1\n');
        await vscode.window.showTextDocument(document);
        const fetched: Fetched[] = [];
        const { pick, run } = await typedOnQuickPick([twoSum, threeSum, keysAndRooms], 'sum', fetched);

        // No `alwaysShow` on either row: VS Code lists them because their lines hold what was typed, and would hide them otherwise
        assert.deepStrictEqual(pick.items, [twoSumRow, threeSumRow], 'the search lists the two problems whose title holds "sum", their rows unmarked');
        assert.deepStrictEqual(await listedLabels(pick), [twoSumRow.label, threeSumRow.label], "VS Code's own list shows both rows");
        assert.strictEqual(focusedLabel(pick), threeSumRow.label, 'the focus is on 3Sum when Enter is pressed');

        // The workbench's own Enter, as in 'Enter on a row of such a search fetches that problem'
        await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
        await run;

        assert.deepStrictEqual(fetched, [[15, '3Sum', '3sum', 'python3']], 'the fetch is asked for the number, the title and the slug of the row that had the focus');
        assert.strictEqual(document.getText(), formatProblemContent(pascalsTriangleProblem) + 'x = 1\n', 'the problem went above the first line of the document that was active');
    });

    // BACKLOG P2-56 (a human's decision of 2026-11-30). A title is matched by its words, each somewhere after the one before it. "tree sum" is
    // in no title as the text was typed, and the search lists 0124 Binary Tree Maximum Path Sum for it: until P2-56 the list was empty. The
    // real list shows the row — its line holds the words as typed —, and Enter fetches the problem
    test('a title typed with its words apart: the search lists the problem whose title holds them in that order, VS Code shows its row, and Enter fetches it', async () => {
        const fetched: Fetched[] = [];
        const { pick, run } = await typedOnQuickPick([twoSum, keysAndRooms, maximumPathSum, threeSum], 'tree sum', fetched);

        assert.deepStrictEqual(pick.items, [maximumPathSumRow], 'the search lists that problem alone');
        await until(() => pick.activeItems.length === 1 && !pick.busy, 'the row is listed');
        assert.deepStrictEqual(pick.activeItems, [maximumPathSumRow], "VS Code's list shows the row");

        await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
        await run;

        assert.deepStrictEqual(fetched, [[124, 'Binary Tree Maximum Path Sum', 'binary-tree-maximum-path-sum', 'python3']]);
    });

    // The same row with no command running, so that what lists it and what hides it is VS Code's filter alone. The words in the title's
    // order are in the line as typed, and the row is shown; the other way round — what "sum two" is for Two Sum, which LeetCode's
    // search found — the line does not match, and a search that listed such a row would show nothing (BACKLOG P2-56: no loss). The
    // row is waited for first: a list just shown reads empty before VS Code has listed anything, which would pass for hidden
    test("the words of a title in the other order: VS Code's own list hides the row, so the search's finding nothing there is no loss", async () => {
        const pick = ownQuickPick();
        pick.items = [maximumPathSumRow];
        pick.show();
        // The premise: the words as the line has them, apart from each other — the row is listed
        pick.value = 'tree sum';
        await until(() => pick.activeItems.length === 1, 'the row is listed');
        assert.deepStrictEqual(pick.activeItems, [maximumPathSumRow]);
        // The other way round: the row that was listed goes — a list that had it and has it no more
        pick.value = 'sum tree';
        await until(() => pick.activeItems.length === 0, 'VS Code hides the row');

        pick.hide();
        pick.dispose();
    });

    /**
     * BACKLOG P2-399. Resolves once the `search`-th search of a QuickPick the command runs over `crawlerOver` is answered — `asked` is that
     * crawler's —: the list has stopped waiting with its rows, and VS Code's filter has had its time over them.
     */
    async function answered(pick: vscode.QuickPick<vscode.QuickPickItem>, asked: string[], search: number): Promise<void> {
        await until(() => asked.length >= search && !pick.busy && pick.items.length > 0, `search ${search} is answered`);
        // VS Code filters on its own time
        await pause(200);
    }

    // BACKLOG P2-399 (a human's decision of 2026-12-03: as now, and the README says so). The search takes the words of a title however much
    // whitespace separates them, a word ending anywhere in the title — at a hyphen, inside a word —, and VS Code's own filter needs a space typed
    // to find a space of the line [five readings on 1.149.0, its source unread; BACKLOG P2-306] — a need and not the whole rule: the third spec
    // reads a row hidden whose line has a space between its two "str". So for such a text the search finds its problems and the list shows none
    // of them: an empty list, as for a text that matches nothing — of a search without a difficulty prefix, whose rows stay whatever is typed
    // (BACKLOG P1-3). The rows are read listed first, under a text their lines hold — a list just shown, or just answered, reads empty before VS
    // Code has listed anything, which would pass for hidden (BACKLOG P2-56) —, and then gone under the text: a list that had them and has them no more
    test('two spaces between the words: the search finds its problems, and VS Code\'s own list shows none of them', async () => {
        const pick = ownQuickPick();
        const asked: string[] = [];
        const run = pickAndFetchProblem(crawlerOver([twoSum, threeSum, twoSumIII, twoSumII, keysAndRooms], asked), onList(pick, []));

        // One space: the three problems are listed — in an order of VS Code's own, which is not in question here
        pick.value = 'two sum';
        await answered(pick, asked, 1);
        assert.deepStrictEqual((await listedLabels(pick)).sort(), [twoSumRow.label, twoSumIIRow.label, twoSumIIIRow.label].sort());

        // Two spaces: the command asks for the text as typed, the search finds the same three problems, and VS Code lists none of them
        pick.value = 'two  sum';
        await answered(pick, asked, 2);
        assert.deepStrictEqual(asked, ['two sum', 'two  sum'], 'the command asked for the text as typed');
        assert.deepStrictEqual(pick.items, [twoSumRow, twoSumIIRow, twoSumIIIRow], 'the search finds the same three problems');
        assert.deepStrictEqual(pick.activeItems, [], "VS Code's list shows none of them");

        // A difficulty prefix exempts the rows (BACKLOG P1-3): marked to stay listed whatever is typed, two spaces or none
        pick.value = 'm: two  sum';
        await answered(pick, asked, 3);
        assert.deepStrictEqual(pick.items, [alwaysShown(twoSumIIRow)], 'the search finds the Medium problem alone, its row marked to stay listed');
        assert.deepStrictEqual(pick.activeItems, [alwaysShown(twoSumIIRow)], "VS Code's list shows the row, two spaces and all");

        pick.hide();
        await run;
    });

    // The same for one space where the title has none. N-Queens: the line has a hyphen where the text typed has the space
    test('a space where the title has a hyphen: `n queens` finds N-Queens, and VS Code\'s own list shows nothing', async () => {
        const pick = ownQuickPick();
        const asked: string[] = [];
        const run = pickAndFetchProblem(crawlerOver([twoSum, nQueens, keysAndRooms], asked), onList(pick, []));

        // The word as the title has it: the row is listed
        pick.value = 'queens';
        await answered(pick, asked, 1);
        assert.deepStrictEqual(pick.activeItems, [nQueensRow], "VS Code's list shows the row");

        // "n" and, after it, "queens": the search finds the problem, and VS Code hides its row
        pick.value = 'n queens';
        await answered(pick, asked, 2);
        assert.deepStrictEqual(pick.items, [nQueensRow], 'the search finds the problem');
        assert.deepStrictEqual(pick.activeItems, [], "VS Code's list shows nothing");

        pick.hide();
        await run;
    });

    // And the same word typed twice, once for each of the two the title holds — in "Construct" and in "String": no line holds "str str"
    test('a space where the title has none: `str str` finds the problem whose title holds "str" twice, and VS Code\'s own list shows nothing', async () => {
        const pick = ownQuickPick();
        const asked: string[] = [];
        const run = pickAndFetchProblem(crawlerOver([twoSum, constructString, keysAndRooms], asked), onList(pick, []));

        // A word of the title: the row is listed
        pick.value = 'string';
        await answered(pick, asked, 1);
        assert.deepStrictEqual(pick.activeItems, [constructStringRow], "VS Code's list shows the row");

        // "str", then "str" again after it: the search finds the problem, and VS Code hides its row
        pick.value = 'str str';
        await answered(pick, asked, 2);
        assert.deepStrictEqual(pick.items, [constructStringRow], 'the search finds the problem');
        assert.deepStrictEqual(pick.activeItems, [], "VS Code's list shows nothing");

        pick.hide();
        await run;
    });

    // BACKLOG INFRA-34b (a human's decision of 2026-11-30). The fallback of "number. title" is gone (src/search/local.ts): "number. title" lists
    // the title matches whose number starts with the number and nothing when none does, where it listed every title match. So "4. Keys",
    // "7. Keys" and "41. Keys" — 841 starts with none of them — list nothing, and VS Code's own list shows nothing. Until INFRA-34b the search
    // listed 0841 Keys and Rooms for all three, by the fallback, and VS Code's filter hid the row for the first two — their texts are in no line
    // of it — and listed it for "41. Keys", whose text is in `0841. Keys and Rooms` [executed 2026-11-30, macOS, VS Code 1.148.0 and 1.74.0,
    // by a throwaway spec; CLAUDE.md, Gotchas]. Each spec reads the row listed first, under a text the search finds: the list can show that
    // row, so the empty list read under the input is the search's doing — a list that shows nothing from the start would pass for it
    // (BACKLOG P2-56). The unit specs ask the search alone for the same (src/test/unit/search/local.test.ts)
    for (const typed of ['4. Keys', '7. Keys', '41. Keys']) {
        test(`"${typed}": the search lists nothing, and VS Code's own list shows nothing`, async () => {
            const pick = ownQuickPick();
            const asked: string[] = [];
            const run = pickAndFetchProblem(crawlerOver([twoSum, keysAndRooms], asked), onList(pick, []));

            // The premise: "Rooms" is a word of the title, so the search lists the problem and its line matches what was typed
            pick.value = 'Rooms';
            await answered(pick, asked, 1);
            assert.deepStrictEqual(pick.activeItems, [keysAndRoomsRow], 'the premise: the row is listed');

            pick.value = typed;
            // Not `answered`, which waits for rows: this search has none. The list stops being busy once its answer is in
            await until(() => asked.length >= 2 && !pick.busy, 'search 2 is answered');
            assert.deepStrictEqual(asked, ['Rooms', typed], 'the command asked for the text as typed');
            assert.deepStrictEqual(pick.items, [], 'the search lists nothing: no fallback to the title matches');
            // VS Code's list follows on its own time, waited for as the rows going are above: no pause of a fixed length on a slow runner
            await until(() => pick.activeItems.length === 0, "VS Code's list is empty");

            pick.hide();
            await run;
        });
    }

    // BACKLOG P2-86. What the real list holds after a keystroke, until the search it starts answers. That search is asked at once here —
    // no delay of the test's — and left unanswered, so what is read is the list while the answer is on its way, which is what the
    // pause after the keystroke leaves it too (the suite above reads the turn of the keystroke). The control comes first — a row of a
    // search without the prefix is VS Code's to filter, and it is hidden once the typed text is in no line of it, before the newer
    // search answers, which empties the list; that is what the rows of a prefixed search went through before they were made to stay
    // listed (P1-3) —, and then those rows: still listed, with Enter taking the row the user sees focused
    test('a row of a search without the prefix is hidden once the text typed on is in no line of it, before the newer search answers', async () => {
        const pick = ownQuickPick();
        const asked: Asked[] = [];
        const run = pickAndFetchProblem(crawlerAskedBy(asked), onList(pick, []));
        pick.value = 'two';
        await until(() => asked.length === 1, 'the first search is asked');
        asked[0].resolve([twoSumII]);
        await until(() => pick.activeItems.length === 1 && !pick.busy, 'the row is listed');

        // The test never answers the second search, and the command leaves the row in the list (read below), so the row's going is VS
        // Code's alone. That search is waited for first: on 1.74.0 the row reads gone before it is asked, on 1.148.0 after it [executed
        // 2026-12-01]
        pick.value = 'two zzz';
        await until(() => asked.length === 2, 'the second search is asked');
        await until(() => pick.activeItems.length === 0, 'VS Code hides the row');

        assert.deepStrictEqual(pick.items, [twoSumIIRow], 'the command left the row where it was: VS Code hid it');
        assert.strictEqual(pick.busy, true, 'the list waits for the newer search');

        pick.hide();
        await run;
    });

    test('the rows of a search typed with a difficulty prefix are still listed before the newer search answers, and Enter then fetches the focused row', async () => {
        const pick = ownQuickPick();
        const asked: Asked[] = [];
        const fetched: Fetched[] = [];
        const shown: string[] = [];
        const run = pickAndFetchProblem(crawlerAskedBy(asked, fetched), onList(pick, shown));
        pick.value = 'm: two';
        await until(() => asked.length === 1, 'the first search is asked');
        asked[0].resolve([twoSumII]);
        await until(() => pick.activeItems.length === 1 && !pick.busy, 'the row is listed and the list stops waiting');

        // Typed on to what is no line of the row: unmarked, VS Code would hide it (the spec above)
        pick.value = 'm: two zzz';
        await until(() => asked.length === 2, 'the second search is asked');
        assert.strictEqual(asked[1].query, 'm: two zzz');
        // VS Code filters on its own time, and `activeItems` is read after it could
        await pause(200);
        assert.deepStrictEqual(pick.activeItems, [alwaysShown(twoSumIIRow)], 'the row is still listed');
        assert.strictEqual(pick.busy, true, 'the list waits for the newer search');

        // The workbench's own Enter, as in 'Enter on a row of such a search fetches that problem'
        await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
        await run;

        assert.deepStrictEqual(fetched, [[167, 'Two Sum II - Input Array Is Sorted', 'two-sum-ii-input-array-is-sorted', 'python3']]);
        assert.deepStrictEqual(shown, ["Successfully fetched problem: Pascal's Triangle (Easy)"]);
    });

    // BACKLOG P2-295. The prefix typed away, the text left is an ordinary query, and the rows of the prefixed search are unmarked in the
    // turn of the keystroke: VS Code's own filter narrows them before the newer search answers — a row whose line holds the text stays
    // listed, and Enter takes it; one whose line does not is hidden, as in the first spec of this pair. No search here is answered after
    // the first, so what is read is VS Code's filter over the rows the command left
    test('the prefix typed away, the rows of such a search are left to VS Code filter before the newer search answers: one that matches stays, and Enter fetches it', async () => {
        const pick = ownQuickPick();
        const asked: Asked[] = [];
        const fetched: Fetched[] = [];
        const shown: string[] = [];
        const run = pickAndFetchProblem(crawlerAskedBy(asked, fetched), onList(pick, shown));
        pick.value = 'm: two';
        await until(() => asked.length === 1, 'the first search is asked');
        asked[0].resolve([twoSumII, keysAndRooms]);
        await until(() => pick.activeItems.length === 1 && !pick.busy, 'the rows are listed and the list stops waiting');
        assert.deepStrictEqual(pick.items, [alwaysShown(twoSumIIRow), alwaysShown(keysAndRoomsRow)]);
        // Whether a row is listed is read from the focus: "select next" moves it to the next listed row, and from the last back to the
        // first, so with one row listed it stays where it is. A move takes within a few milliseconds (BACKLOG INFRA-60). The control:
        // with both rows listed it reaches the second
        const next = async (): Promise<string | undefined> => {
            await vscode.commands.executeCommand('workbench.action.quickOpenSelectNext');
            await pause(150);
            return focusedLabel(pick);
        };
        await pause(150);
        assert.strictEqual(await next(), keysAndRoomsRow.label, 'both rows are listed');

        // "two" is in the line of Two Sum II alone: the other row goes, unmarked, before the newer search answers
        pick.value = 'two';
        await until(() => asked.length === 2, 'the second search is asked');
        assert.deepStrictEqual(pick.items, [twoSumIIRow, keysAndRoomsRow], 'the command unmarked the rows');
        assert.strictEqual(asked[1].query, 'two');
        // VS Code filters on its own time, and the rows are read after it could
        await pause(200);
        assert.strictEqual(focusedLabel(pick), twoSumIIRow.label, 'the row that matches is listed');
        assert.strictEqual(await next(), twoSumIIRow.label, 'VS Code lists the row that matches alone');
        assert.strictEqual(pick.busy, true, 'the list waits for the newer search');

        // Typed back to "tw": still in that line alone
        pick.value = 'tw';
        await until(() => asked.length === 3, 'the third search is asked');
        await pause(200);
        assert.strictEqual(focusedLabel(pick), twoSumIIRow.label, 'the row that matches is listed');
        assert.strictEqual(await next(), twoSumIIRow.label, 'VS Code lists the row that matches alone');

        await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
        await run;
        assert.deepStrictEqual(fetched, [[167, 'Two Sum II - Input Array Is Sorted', 'two-sum-ii-input-array-is-sorted', 'python3']]);
        assert.deepStrictEqual(shown, ["Successfully fetched problem: Pascal's Triangle (Easy)"]);
    });

    /**
     * BACKLOG P2-340. The list before a keystroke: `typed` is answered with two rows whose line holds "two" — Two Sum II and Two Sum III —,
     * marked to stay listed whatever is typed when `marked` is set, and the focus is moved to the second. The newer search is never answered.
     */
    async function twoRowsFocusedOnTheSecond(typed: string, marked: boolean):
        Promise<{ pick: vscode.QuickPick<vscode.QuickPickItem>; asked: Asked[]; run: Promise<void> }> {
        const pick = ownQuickPick();
        const asked: Asked[] = [];
        const run = pickAndFetchProblem(crawlerAskedBy(asked), onList(pick, []));
        pick.value = typed;
        await until(() => asked.length === 1, 'the first search is asked');
        asked[0].resolve([twoSumII, twoSumIII]);
        await until(() => pick.activeItems.length === 1 && !pick.busy, 'the rows are listed and the list stops waiting');
        assert.deepStrictEqual(pick.items, marked ? [alwaysShown(twoSumIIRow), alwaysShown(twoSumIIIRow)] : [twoSumIIRow, twoSumIIIRow]);
        // The 150 ms first: a move asked at once after rows are set is undone by their arrival (BACKLOG INFRA-60)
        await pause(150);
        assert.strictEqual(await moveFocus(pick, 'the focus reaches the second row'), twoSumIIIRow.label, 'the focus is on the second row');
        return { pick, asked, run };
    }

    // BACKLOG P2-340. Where the focus is once the prefix is typed away: "m: two" answered with two rows, the focus on the second, then "two"
    // typed — the command makes the rows anew, unmarked (P2-295) —, and the focus is on the first, before the newer search answers. [executed
    // 2026-12-02, macOS arm64, on 1.148.0 and 1.74.0 by a throwaway probe since removed, read 120 ms after the keystroke: 30 of 30 on each; this
    // spec reads once, 200 ms after it, and is green on 1.74.0, 1.148.0 and 1.149.0] The second spec is the control: the same at a keystroke that
    // draws nothing again, in an ordinary search. So it is VS Code's doing at every value change — its list puts the focus on the first row —,
    // and the rows made anew find it there and move it no further; the same was seen in a list of VS Code's own with no command and with rows
    // left marked [executed, the same day, on 1.148.0 and 1.74.0]. The two pin VS Code's doing on purpose, as a KNOWN QUIRK tags the extension's own;
    // whether the command gives the focus back is a human's decision (BACKLOG P2-376). Both rows match the text typed, so that no row is
    // hidden and the focus's going is not VS Code's hiding the row under it, as it is where a row stops matching (the spec above); that the
    // second row is listed still is read after
    test('the prefix typed away, the focus on the second of two rows that match the text left is on the first', async () => {
        const { pick, asked, run } = await twoRowsFocusedOnTheSecond('m: two', true);

        pick.value = 'two';
        await until(() => asked.length === 2, 'the second search is asked');
        assert.strictEqual(asked[1].query, 'two');
        assert.deepStrictEqual(pick.items, [twoSumIIRow, twoSumIIIRow], 'the command unmarked the rows');
        // VS Code draws the rows on its own time, and `activeItems` is read after it could
        await pause(200);
        assert.strictEqual(focusedLabel(pick), twoSumIIRow.label, 'the focus is on the first row');
        assert.strictEqual(pick.busy, true, 'the list waits for the newer search');
        assert.strictEqual(await moveFocus(pick, 'the focus reaches the second row'), twoSumIIIRow.label, 'the second row is listed still');

        pick.hide();
        await run;
    });

    test('a keystroke that redraws nothing, in an ordinary search: the focus on the second of two rows that match is on the first too', async () => {
        const { pick, asked, run } = await twoRowsFocusedOnTheSecond('two', false);
        const rows = [...pick.items];

        // Typed on to what is in the line of both rows: the command leaves them until the newer search answers (BACKLOG P2-86)
        pick.value = 'two s';
        await until(() => asked.length === 2, 'the second search is asked');
        // The same two row objects: the command drew nothing again
        assert.strictEqual(pick.items[0], rows[0], 'the command left the rows as they were');
        assert.strictEqual(pick.items[1], rows[1]);
        await pause(200);
        assert.strictEqual(focusedLabel(pick), twoSumIIRow.label, 'the focus is on the first row, the rows untouched');
        assert.strictEqual(await moveFocus(pick, 'the focus reaches the second row'), twoSumIIIRow.label, 'the second row is listed still');

        pick.hide();
        await run;
    });

    // BACKLOG P2-366. Where the focus is when the row that says a search waits for the problem list comes and when it goes, on VS Code's own list, on
    // a list longer than the window shows. VS Code puts the focus on the first row it lists and scrolls back to the top whenever rows are set:
    // [executed 2026-12-03, macOS arm64, VS Code 1.149.0, the page read through its debugging port, in a run since removed: with the focus on the
    // eleventh of forty rows and the list scrolled to it — 170 px —, the row's coming left the focus on the first row and the list at the top; the
    // answer that ended the wait left the focus on VS Code's first row of its own] So the command gives the focus back to the problem focused before,
    // with the scroll kept, as a click on a star does (`showProblems`, src/pickProblem.ts): [executed, the same run: the focus on the eleventh row
    // and the list where it was scrolled after the row came; the answer holding the problem focused left it focused, from a list scrolled 698 px].
    // This spec reads the focused row alone before the row comes, after it came and after it went — the scroll is no API's, and was read from the
    // page in that run since removed, on 1.149.0 alone (CLAUDE.md, Gotchas) —; what the command sets for the scroll is src/test/unit/pickProblem.test.ts's.
    // The walk between the keystroke and the row's coming needs a pause longer than the command's, where nobody walks; that after the row came is
    // the user's during the wait, which lasts as long as the download does
    test('the row that says a search waits for the problem list leaves the focused row focused when it comes and when it goes', async () => {
        const pick = ownQuickPick();
        const asked: Asked[] = [];
        // Forty favourites of LeetCode's own, more than the list shows at once; every line of them holds what is typed, the first character of
        // each row's number, so VS Code hides none — read below, by one walk round
        const forty = capturedProblems.slice(0, 40);
        const line = (problem: ListedProblem): string => `${problem.questionId.padStart(4, '0')}. ${problem.title}`;
        const lines = forty.map(line);
        assert.strictEqual(lines[0], '0001. Two Sum', 'the captured page lists Two Sum first');
        // The answer the test gives: two of the shortest lines and the longest of the forty. VS Code lists rows by its own match score, and its
        // first of the three is not the long one [executed 2026-12-03, macOS arm64, VS Code 1.149.0: listed 0015, 0018, 0003] — read here on a
        // list of VS Code's own with no command, as the premise of what follows: with the focus left to VS Code as the answer came, it would go to
        // that first row and not to the problem focused before, which is what tells the command's giving it back from VS Code's doing
        const answer = [forty[14], forty[17], forty[2]];
        const answerLines = answer.map(line);
        assert.deepStrictEqual(answerLines, ['0015. 3Sum', '0018. 4Sum', '0003. Longest Substring Without Repeating Characters']);
        const control = ownQuickPick();
        control.matchOnDescription = false;
        control.matchOnDetail = false;
        control.items = answerLines.map((label) => ({ label }));
        control.show();
        control.value = '0';
        await pause(250);
        const ofVSCode = focusedLabel(control);
        control.hide();
        control.dispose();
        assert.notStrictEqual(ofVSCode, undefined, 'a row of the control has the focus');
        assert.notStrictEqual(ofVSCode, answerLines[2], "VS Code's first row of the answer is not the longest line");
        // 150 ms, the fixed wait the walks use (`listedLabels`), between the control's list and the command's
        await pause(150);
        // The pause after the keystroke is the spec's — 1200 ms, where the command's own is 50, which leaves nobody the time to walk —: the walk
        // below must be over before the search is asked, for the row's coming mid-walk undoes the move in flight
        const run = pickAndFetchProblem(crawlerKeepingNoList(asked), { ...onList(pick, []), favourites: storeOf(forty.map(kept)), searchDelay: 1200 });
        pick.value = '0';
        // VS Code lists the rows in its own order under the typed text and puts the focus on the first of them, on its own time
        await pause(200);
        const first = focusedLabel(pick);
        assert.notStrictEqual(first, undefined, 'a row has the focus');
        // One walk round, as far as there are rows: it reaches every row only if VS Code lists all forty
        const reached: (string | undefined)[] = [first];
        for (let step = 1; step < forty.length; step++) {
            reached.push(await moveFocus(pick, 'the focus reaches the next row'));
        }
        assert.deepStrictEqual(reached.slice().sort(), lines.slice().sort(), 'VS Code lists all forty');
        // The walk leaves the focus on the row before the first, past the first screen
        const before = focusedLabel(pick);
        assert.notStrictEqual(before, first, 'the focus is off the first row');
        // A machine too slow for the walk in the second the spec leaves it fails here by name, where the row came between two moves; a row
        // landing while one is in flight fails in the move's own wait
        assert.strictEqual(asked.length, 0, 'the walk is over before the search is asked');

        // The row comes: the same favourites made again, with the row under them
        await until(() => asked.length === 1, 'the search is asked');
        assert.deepStrictEqual(pick.items.at(-1), downloadingRow, 'the row is on the list');
        // VS Code draws the rows on its own time, and `activeItems` is read after it could
        await pause(200);
        assert.strictEqual(focusedLabel(pick), before, 'the row came: the focused row is focused still');

        // Walked on while the search waits, to the problem of the longest line — the one the control says VS Code does not list first of the
        // three —; the answer holds it
        for (let step = 0; focusedLabel(pick) !== answerLines[2]; step++) {
            assert.ok(step <= forty.length, 'the walk reaches the problem: VS Code lists it, as every favourite');
            await moveFocus(pick, 'the focus moves on');
        }
        assert.notStrictEqual(answerLines[2], before);
        asked[0].resolve(answer);
        await until(() => !pick.busy, 'the search is answered');
        assert.strictEqual(pick.items.length, 3, 'the row went with the answer');
        await pause(200);
        assert.strictEqual(focusedLabel(pick), answerLines[2], "the row went: the problem focused is focused still, among the answer's rows");

        pick.hide();
        await run;
    });

    // BACKLOG P2-368, a human's decision of 2026-12-03. Where the row that says a search waits for the problem list stands under typed text,
    // and which row has the focus there. The row is marked `alwaysShow`, and once text is typed VS Code lists the rows that match it in an
    // order of its own (BACKLOG P2-410), the row among them as its label matches. The label was `Downloading LeetCode's problem list`,
    // and [executed 2026-12-03, macOS arm64, VS Code 1.149.0 and 1.74.0] with `download` typed VS Code listed the row above `9002.
    // Download Manager`, the one row matching, and with `list` typed above `0021. Merge Two Sorted Lists`; the keystroke after put the
    // focus on the first row listed — the row —, and Enter on it closed the list. The label is `Awaiting LeetCode's catalogue` now: it holds
    // no word a search is likely to type (held by a unit spec, src/test/unit/pickProblem.test.ts), and under every word of the table VS Code
    // lists the row under the favourites that match [executed, the same day and versions], the focus on the first of them, so Enter fetches
    // a problem. The table's first five rows type the words the decision names and the control that stood before; its last two type the
    // start of a word of the label that titles' words begin with too — `LeetCode's` as `Letter`, `catalogue` as `Cat` —, where the row stays
    // under the favourite. Each row is one run of the command — the favourites kept, the word typed, and the favourites VS Code lists above
    // the row, in its order; the favourites whose line does not hold the word it hides. The word is typed in two steps, the row being on the
    // list from the first: when it comes, the focus is on a favourite, and the command's giving the focus back to the problem focused before
    // (BACKLOG P2-366) keeps it there; typed on, the focus is on the first row VS Code lists, as at every value change (BACKLOG P2-340). The
    // order is read by a walk from the focus after the second step, on VS Code's first listed row; from the focus after the first it would be
    // read turned round — a walk reads the rows as a cycle. No title of the five captured pages holds "problem" or "download" [read
    // 2026-12-03, `git grep -o` over `src/test/unit/responses/`], so those two favourites are the test's own, as is `Cat and Mouse`, of a
    // problem past the last captured page
    const line = (problem: ListedProblem): string => `${problem.questionId.padStart(4, '0')}. ${problem.title}`;
    const ofThePage = (slug: string): ListedProblem => {
        const problem = capturedProblems.find((entry) => entry.titleSlug === slug);
        assert.ok(problem, `the captured page holds the problem ${slug}`);
        return problem;
    };
    const rotateList = ofThePage('rotate-list');
    const mergeTwoSortedLists = ofThePage('merge-two-sorted-lists');
    const problemSolver: ListedProblem = { questionId: '9001', title: 'Problem Solver', titleSlug: 'problem-solver', difficulty: 'Easy', paidOnly: false };
    const downloadManager: ListedProblem = { questionId: '9002', title: 'Download Manager', titleSlug: 'download-manager', difficulty: 'Easy', paidOnly: false };
    // LeetCode's own number and title, of a problem past the last captured page
    const catAndMouse: ListedProblem = { questionId: '913', title: 'Cat and Mouse', titleSlug: 'cat-and-mouse', difficulty: 'Hard', paidOnly: true };
    const letterCombinations = ofThePage('letter-combinations-of-a-phone-number');
    const five = [rotateList, mergeTwoSortedLists, twoSum, problemSolver, downloadManager];
    const places: { word: string; keptProblems: ListedProblem[]; inLabel: boolean; above: string[] }[] = [
        { word: 'list', keptProblems: [mergeTwoSortedLists], inLabel: false, above: [line(mergeTwoSortedLists)] },
        { word: 'list', keptProblems: five, inLabel: false, above: [line(rotateList), line(mergeTwoSortedLists)] },
        { word: 'problem', keptProblems: five, inLabel: false, above: [line(problemSolver)] },
        { word: 'download', keptProblems: five, inLabel: false, above: [line(downloadManager)] },
        { word: 'sum', keptProblems: five, inLabel: false, above: [line(twoSum)] },
        // The label's words after the first begin as titles' words do — `LeetCode's` as `Letter`, `catalogue` as `Cat` —: typed on the way
        // to such a title, the row is under the favourite
        { word: 'le', keptProblems: [letterCombinations], inLabel: true, above: [line(letterCombinations)] },
        { word: 'cat', keptProblems: [catAndMouse], inLabel: true, above: [line(catAndMouse)] },
    ];
    for (const { word, keptProblems, inLabel, above } of places) {
        test(`under "${word}" typed while the search waits, with ${keptProblems.length === 1 ? 'one favourite kept' : `${keptProblems.length} favourites kept`}: where VS Code lists the row that says so among the favourites, and which row has the focus`, async () => {
            assert.strictEqual(downloadingRow.label.toLowerCase().includes(word), inLabel, inLabel ? 'the word is in the label of the row' : 'the word is in no part of the label');
            // A fixture is a claim too: each favourite the table names is kept, and its line holds the word
            for (const label of above) {
                assert.ok(keptProblems.some((problem) => line(problem) === label && problem.title.toLowerCase().includes(word)), `kept, its line holding the word: ${label}`);
            }
            // ... and each kept favourite whose line holds the word is one the table names: what VS Code lists above the row is every match
            const matching = keptProblems.filter((problem) => problem.title.toLowerCase().includes(word)).map(line);
            assert.deepStrictEqual([...matching].sort(), [...above].sort(), 'each favourite whose line holds the word is in the table');
            const pick = ownQuickPick();
            const asked: Asked[] = [];
            const run = pickAndFetchProblem(crawlerKeepingNoList(asked), { ...onList(pick, []), favourites: storeOf(keptProblems.map(kept)) });
            // The first step: the word without its last letter. The search is asked, and the row comes
            pick.value = word.slice(0, -1);
            await until(() => asked.length === 1, 'the search is asked');
            assert.deepStrictEqual(pick.items.at(-1), downloadingRow, 'the row came, the last of the rows as the command sets them');
            // VS Code filters on its own time, and `activeItems` is read after it could
            await pause(250);
            // A favourite has the focus: whether or not VS Code lists the row first under the first step's text, the command's giving the
            // focus back to the problem focused before (BACKLOG P2-366) keeps it there
            assert.ok(keptProblems.some((problem) => line(problem) === focusedLabel(pick)), `the row came: the focus is on a favourite: ${focusedLabel(pick)}`);
            // Typed on to the word
            pick.value = word;
            await pause(250);
            // The focus is on the first row VS Code lists, as at every value change (BACKLOG P2-340): a favourite, so Enter there fetches a
            // problem and does not close the list on the row
            assert.strictEqual(focusedLabel(pick), above[0], 'typed on: the focus is on the first row VS Code lists, a favourite');
            // The order is read by a walk from the focus, on VS Code's first listed row; from any other row a walk reads the rows turned
            // round, as a cycle
            const listed = await listedRound(pick);
            assert.deepStrictEqual(listed, [...above, downloadingRow.label], 'VS Code lists each favourite that matches the word, the row under them; the others are hidden');
            assert.strictEqual(asked.length, 2, 'the two searches were asked, the later one still waiting');

            pick.hide();
            await run;
        });
    }

    // BACKLOG P2-410, a human's decision of 2026-12-04. Under text typed the list is in VS Code's order, not the command's. The command sets its rows —
    // before anything is typed the favourites as kept; a search's with the favourites first and each part lowest number first — and asks VS Code for no
    // order of its own: `sortByLabel` is a proposed API, which a published extension cannot declare. Under text typed, in a search without a
    // difficulty prefix, VS Code lists the rows that match by its own match score, which is not always another order than the one set. [executed
    // 2026-12-03, macOS arm64, VS Code 1.149.0 and 1.74.0, the same on both: forty rows of the captured page of the problems 1 to 100 set in
    // reverse order, and `0` typed — in every line, so none is hidden —, were listed 0015, 0018, 0001, 0016, 0036, 0037, 0038, 0027 first; of three
    // rows, 0015, 0018 and the longest line of the page, VS Code's first was not the longest] [executed 2026-12-07, macOS arm64, VS Code 1.149.0, by
    // a throwaway since removed, on a list of VS Code's own: those three, set with the longest first, were listed 0015, 0018 and it under `0`, and
    // as set under `s` and `u`; the search's ten rows for 8, as set under `8`; its seven for sum, as set under `sum`] So README says what VS Code
    // lists: its sentences and the command's order are src/test/unit/readme.test.ts's, and VS Code's order is read here, on VS Code's own list.
    // Three problems of the captured page whose numbers hold `0` — in every line, so none is hidden —, in the search's order, lowest number
    // first, and kept in another. The control reads VS Code's order first, on a list of VS Code's own with no command: with nothing typed the
    // first row as set has the focus, and under `0` typed another row has it. Then the command's list, the three kept as favourites: nothing
    // typed, `0` typed, and the search answered in its own order. The focus is VS Code's first listed row, put there whenever rows are set and
    // at every value change (CLAUDE.md, Gotchas), and each reading waits for it. Under a difficulty prefix typed no line matches the text and
    // VS Code lists the rows in the order set — the search's first row focused, read once on both versions by a third reading since removed —,
    // of which README says nothing: the decision's letter is the favourites first only while nothing is typed (the item's record names the rest)
    test("under text typed VS Code lists the rows in an order of its own — the favourites not as kept, a search's rows not as the search listed them", async () => {
        const ofTheSearch = [ofThePage('longest-substring-without-repeating-characters'), ofThePage('3sum'), ofThePage('4sum')];
        // A fixture is a claim too: the search lists them lowest number first, by a text of their titles
        assert.deepStrictEqual(searchProblemList(ofTheSearch, 's', 10), ofTheSearch, 'the search lists them lowest number first');
        const searchLines = ofTheSearch.map(line);
        assert.deepStrictEqual(searchLines, ['0003. Longest Substring Without Repeating Characters', '0015. 3Sum', '0018. 4Sum']);
        // Kept in another order, whose first is neither the search's first nor the row VS Code lists first under `0` below
        const asKept = [ofTheSearch[2], ofTheSearch[0], ofTheSearch[1]];
        const keptLines = asKept.map(line);
        assert.deepStrictEqual(keptLines, ['0018. 4Sum', '0003. Longest Substring Without Repeating Characters', '0015. 3Sum']);

        // VS Code's order, on a list of its own with no command, the rows set in the search's order
        const control = ownQuickPick();
        control.matchOnDescription = false;
        control.matchOnDetail = false;
        control.items = searchLines.map((label) => ({ label }));
        control.show();
        await until(() => focusedLabel(control) === searchLines[0], "with nothing typed, a list of VS Code's own with no command lists the rows as set");
        control.value = '0';
        await until(() => focusedLabel(control) !== undefined && focusedLabel(control) !== searchLines[0], "with `0` typed, VS Code's own list takes the focus off the first row as set: its order is not the search's");
        const ofVSCode = focusedLabel(control);
        control.hide();
        control.dispose();
        assert.notStrictEqual(ofVSCode, keptLines[0], "the row VS Code lists first is not the first favourite kept");

        // The command, the three kept as favourites in another order than the search's
        const pick = ownQuickPick();
        const asked: Asked[] = [];
        const run = pickAndFetchProblem(crawlerAskedBy(asked), { ...onList(pick, []), favourites: storeOf(asKept.map(kept)) });
        // With nothing typed, the favourites as kept: the first kept is VS Code's first row
        await until(() => focusedLabel(pick) === keptLines[0], 'with nothing typed, the first favourite as kept has the focus');
        pick.value = '0';
        await until(() => asked.length === 1, 'the search is asked');
        // The rows stay until the search answers, and VS Code lists them meanwhile in its own order
        await until(() => focusedLabel(pick) === ofVSCode, "typed on: the first row VS Code lists is its own — neither the first favourite kept nor the search's first");
        // The focus is moved off VS Code's first row, so that the answer's rows are seen to put it back there
        assert.notStrictEqual(await moveFocus(pick, 'the focus moves on'), ofVSCode);
        asked[0].resolve(ofTheSearch);
        await until(() => !pick.busy && pick.items.length === 3, 'the search is answered');
        assert.deepStrictEqual(pick.items.map((row) => row.label), searchLines, "the command set the search's rows in the search's order");
        await until(() => focusedLabel(pick) === ofVSCode, "answered: the first row VS Code lists is its own again, not the search's first");

        pick.hide();
        await run;
    });
});

// BACKLOG P1-1d. The setting `leetcode.language`, from VS Code's own configuration to the fetch: the command's own reader
// (`languageSetting`, src/languageSetting.ts), which a command falls back to when it is given no other. What the choice makes of
// the value is the first suite's, and src/test/unit/text/languages.test.ts's.
suite('the setting leetcode.language, as LeetCode: Fetch Problem reads it', () => {
    // A test writes the setting into the user settings of this test's profile. It is put back afterwards, whatever the test came
    // to, and checked: a language left behind would have every later run of the command fetch in it, or (a value that names none)
    // open no list at all. The editors are closed first, so that a failed check leaves none open either.
    teardown(async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
        await vscode.workspace.getConfiguration('leetcode').update('language', undefined, vscode.ConfigurationTarget.Global);
        assert.strictEqual(vscode.workspace.getConfiguration('leetcode').get<unknown>('language'), 'auto', 'the setting leetcode.language is back at its default');
    });

    // At `auto` from VS Code the command asks for the language of the file: the spec of the pick in the first suite, which gives
    // no reader and opens a Python file
    test('read from VS Code: set to a language, the command fetches in it', async () => {
        // Untitled: needs no workspace and writes nothing to disk. Shown, so it is the active editor the command reads
        await vscode.window.showTextDocument(await openUntitled('java', 'x = 1\n'));
        await vscode.workspace.getConfiguration('leetcode').update('language', 'golang', vscode.ConfigurationTarget.Global);
        // That VS Code stored the value is the premise of what follows, so it is read back, from an object obtained now (CLAUDE.md, Gotchas)
        assert.strictEqual(vscode.workspace.getConfiguration('leetcode').get<unknown>('language'), 'golang');
        const fetched: Fetched[] = [];
        const list = new FakeList();
        // No reader is given: the command's own reads VS Code. The file is Java's, so the language can only be the setting's
        const run = pickAndFetchProblem(crawlerAskedBy([], fetched), onList(list, []));

        list.pick(twoSumRow);
        await run;

        assert.deepStrictEqual(fetched, [[1, 'Two Sum', 'two-sum', 'golang']]);
    });
});

// BACKLOG P1-6. The favourites: a star on every row of the list, which stars or unstars its problem in the store the command is
// given; the favourites first among a search's rows, and listed before anything is typed. The list is the test's own, with the
// buttons VS Code's has; the store is a map of the test's own. That the registered commands keep them in the extension's own
// `globalState` is the last spec. The pure part — what is kept, and read back — is in src/test/unit/favourites.test.ts.

/** A list whose rows' buttons the test can click, as VS Code's QuickPick has them. */
class StarList extends FakeList {
    activeItems: readonly vscode.QuickPickItem[] = [];
    /** Each value `keepScrollPosition` was set to. */
    readonly scrollKept: boolean[] = [];
    private readonly clicked: ((event: vscode.QuickPickItemButtonEvent<vscode.QuickPickItem>) => void)[] = [];

    onDidTriggerItemButton(listener: (event: vscode.QuickPickItemButtonEvent<vscode.QuickPickItem>) => unknown): vscode.Disposable {
        this.clicked.push(listener);
        return new vscode.Disposable(() => undefined);
    }

    set keepScrollPosition(keep: boolean) {
        this.scrollKept.push(keep);
    }

    /** The user clicks the star of the row labelled `label`. */
    star(label: string): void {
        const item = this.items.find((row) => row.label === label);
        const button = item?.buttons?.[0];
        assert.ok(item && button, `a star on the row ${label}`);
        this.clicked.forEach((listener) => listener({ item, button }));
    }
}

/** A store of the test's own, as `globalState` is one: what it keeps, and what it was asked to keep. */
function storeOf(kept: unknown): FavouritesStore & { kept: unknown; writes: unknown[] } {
    const store = {
        kept,
        writes: [] as unknown[],
        get<T>(key: string): T | undefined {
            return key === FAVOURITES_STORE_KEY ? store.kept as T : undefined;
        },
        update(key: string, value: unknown): Promise<void> {
            assert.strictEqual(key, FAVOURITES_STORE_KEY);
            store.writes.push(value);
            store.kept = value;
            return Promise.resolve();
        },
    };
    return store;
}

/** Each row as its label and its star: the icon's id and the tooltip; `none` for a row without one. */
function stars(list: ProblemList): string[] {
    return list.items.map((row) => {
        const button = row.buttons?.[0];
        return button === undefined ? `${row.label}: none` : `${row.label}: ${(button.iconPath as vscode.ThemeIcon).id} (${button.tooltip})`;
    });
}

/** A favourite as it is kept: the four fields of a problem, `paidOnly` left out. */
function kept(problem: ListedProblem): { questionId: string; title: string; titleSlug: string; difficulty: string } {
    return { questionId: problem.questionId, title: problem.title, titleSlug: problem.titleSlug, difficulty: problem.difficulty };
}

suite('LeetCode: Fetch Problem, its favourites', () => {
    setup(async () => {
        await vscode.window.showTextDocument(await openUntitled('python', 'x = 1\n'));
    });

    teardown(async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    });

    test('a click on the star of a row stars its problem in the store, and the row shows it in its place; a second click unstars it', async () => {
        const list = new StarList();
        const asked: Asked[] = [];
        const store = storeOf(undefined);
        const run = pickAndFetchProblem(crawlerAskedBy(asked), { ...onList(list, []), favourites: store });

        list.type('two sum');
        await until(() => asked.length === 1, 'LeetCode is asked');
        asked[0].resolve([twoSum, pascalsTriangle]);
        await until(() => !list.busy, 'the list stops waiting');
        assert.deepStrictEqual(stars(list), [
            '0001. Two Sum: star-empty (Add to favourites)',
            "0118. Pascal's Triangle: star-empty (Add to favourites)",
        ]);

        // The focus is on Two Sum, as VS Code moves it with the arrow keys; the star clicked is Pascal's Triangle's
        list.activeItems = [list.items[0]];
        list.star("0118. Pascal's Triangle");
        await until(() => store.writes.length === 1 && list.items[1].buttons?.[0].tooltip === 'Remove from favourites', 'the star is kept');
        // The new row of the focused problem is focused, and the list was kept scrolled while its rows were replaced
        assert.strictEqual(list.activeItems.length, 1);
        assert.strictEqual(list.activeItems[0], list.items[0]);
        assert.deepStrictEqual(list.scrollKept, [true, false]);
        assert.deepStrictEqual(store.writes, [[kept(pascalsTriangle)]]);
        // Not moved: the row clicked stays under the pointer
        assert.deepStrictEqual(stars(list), [
            '0001. Two Sum: star-empty (Add to favourites)',
            "0118. Pascal's Triangle: star-full (Remove from favourites)",
        ]);
        // What a row hands over on a pick is as it was
        assert.deepStrictEqual(list.items.map((row) => ({ ...row, buttons: undefined })), [{ ...twoSumRow, buttons: undefined }, { ...pascalsTriangleRow, buttons: undefined }]);

        list.star('0001. Two Sum');
        await until(() => store.writes.length === 2, 'the second star is kept');
        list.star("0118. Pascal's Triangle");
        await until(() => store.writes.length === 3 && list.items[1].buttons?.[0].tooltip === 'Add to favourites', 'the unstar is kept');
        assert.deepStrictEqual(store.writes[2], [kept(twoSum)]);
        assert.deepStrictEqual(stars(list), [
            '0001. Two Sum: star-full (Remove from favourites)',
            "0118. Pascal's Triangle: star-empty (Add to favourites)",
        ]);

        list.escape();
        await run;
    });

    // BACKLOG P2-340. The prefix typed away, the rows are drawn again unmarked (P2-295), and a star clicked before the search typed without it
    // answers draws them again from what the list shows then: they stay unmarked, as the rows of a search without the prefix are — left to
    // VS Code's filter —, with the star shown, the focused row focused and the scroll kept, as in the spec above. The rows are read in the
    // turn of the keystroke — unmarked, before the search typed without the prefix is asked — and again once the star is clicked, while the
    // newer search is asked and left unanswered: nothing of the list changes from that keystroke to the answer, so the star draws from what the
    // keystroke left
    test('a star clicked after the prefix was typed away, before the newer search answers: the rows are made again and stay unmarked', async () => {
        const list = new StarList();
        const asked: Asked[] = [];
        const store = storeOf(undefined);
        const run = pickAndFetchProblem(crawlerAskedBy(asked), { ...onList(list, []), favourites: store });

        // A row without its star: what it hands over on a pick, and its mark of one that stays listed whatever is typed
        const unstarred = (row: vscode.QuickPickItem): vscode.QuickPickItem => ({ ...row, buttons: undefined });
        const rows = (): vscode.QuickPickItem[] => list.items.map(unstarred);

        list.type('m: two');
        await until(() => asked.length === 1, 'the first search is asked');
        asked[0].resolve([twoSumII, keysAndRooms]);
        await until(() => !list.busy, 'the list stops waiting');
        assert.deepStrictEqual(rows(), [twoSumIIRow, keysAndRoomsRow].map((row) => unstarred(alwaysShown(row))), 'the rows of a search typed with the prefix are marked');

        // The focus is on Keys and Rooms, as the arrow keys put it; the star clicked is Two Sum II's
        list.activeItems = [list.items[1]];

        list.type('two');
        // In the turn of the keystroke, before the search typed without the prefix is asked: unmarked already, and nothing has drawn them again
        assert.deepStrictEqual(rows(), [twoSumIIRow, keysAndRoomsRow].map(unstarred), 'the command unmarked the rows in the turn of the keystroke');
        await until(() => asked.length === 2, 'the newer search is asked');
        assert.strictEqual(asked[1].query, 'two');
        assert.strictEqual(list.busy, true, 'the list waits for the newer search');
        list.star('0167. Two Sum II - Input Array Is Sorted');
        await until(() => store.writes.length === 1 && list.items[0].buttons?.[0].tooltip === 'Remove from favourites', 'the star is kept');

        assert.deepStrictEqual(rows(), [twoSumIIRow, keysAndRoomsRow].map(unstarred), 'the rows stay unmarked');
        assert.deepStrictEqual(stars(list), [
            '0167. Two Sum II - Input Array Is Sorted: star-full (Remove from favourites)',
            '0841. Keys and Rooms: star-empty (Add to favourites)',
        ]);
        assert.deepStrictEqual(store.writes, [[kept(twoSumII)]]);
        // The new row of the problem focused is focused, and the list was kept scrolled while its rows were replaced
        assert.strictEqual(list.activeItems.length, 1);
        assert.strictEqual(list.activeItems[0], list.items[1]);
        assert.deepStrictEqual(list.scrollKept, [true, false]);

        // The answer of the newer search replaces them: the rows of a search without the prefix, unmarked
        asked[1].resolve([twoSum, twoSumII, keysAndRooms]);
        await until(() => !list.busy, 'the list stops waiting');
        assert.deepStrictEqual(rows(), [twoSumRow, twoSumIIRow, keysAndRoomsRow].map(unstarred), 'the newer search replaces them');

        list.escape();
        await run;
    });

    test("the favourites come first among a search's rows, each part in the search's order", async () => {
        const list = new StarList();
        const asked: Asked[] = [];
        // Starred in another order than the search's: the search's wins
        const store = storeOf([kept(keysAndRooms), kept(pascalsTriangle)]);
        const run = pickAndFetchProblem(crawlerAskedBy(asked), { ...onList(list, []), favourites: store });

        list.type('a');
        await until(() => asked.length === 1, 'LeetCode is asked');
        asked[0].resolve([twoSum, threeSum, pascalsTriangle, keysAndRooms]);
        await until(() => !list.busy, 'the list stops waiting');

        assert.deepStrictEqual(list.items.map((row) => row.label), ["0118. Pascal's Triangle", '0841. Keys and Rooms', '0001. Two Sum', '0015. 3Sum']);
        assert.deepStrictEqual(store.writes, []);

        list.escape();
        await run;
    });

    // BACKLOG P2-120: the favourites the search is given come before its limit, not only among its 10 rows
    test('a favourite that matches is listed first even when ten problems with lower numbers match too', async () => {
        const list = new StarList();
        const asked: string[] = [];
        const sums: ListedProblem[] = Array.from({ length: 12 }, (_, index) => ({
            questionId: String(index + 1), title: `Sum ${index + 1}`, titleSlug: `sum-${index + 1}`, difficulty: 'Easy', paidOnly: false,
        }));
        const store = storeOf([kept(sums[11])]);
        const run = pickAndFetchProblem(crawlerOver(sums, asked), { ...onList(list, []), favourites: store });

        list.type('sum');
        await until(() => asked.length === 1 && !list.busy && list.items.length > 0, 'the search is listed');
        assert.deepStrictEqual(list.items.map((row) => row.label), ['0012. Sum 12', ...sums.slice(0, 9).map((problem) => `${problem.questionId.padStart(4, '0')}. ${problem.title}`)]);

        list.escape();
        await run;
    });

    test('before anything is typed, and once the text is cleared, the favourites are listed, and Enter on one fetches it', async () => {
        const list = new StarList();
        const asked: Asked[] = [];
        const fetched: Fetched[] = [];
        const store = storeOf([kept(pascalsTriangle), kept(twoSum)]);
        const run = pickAndFetchProblem(crawlerAskedBy(asked, fetched), { ...onList(list, []), favourites: store });

        // In the order they were starred, LeetCode not asked
        assert.deepStrictEqual(stars(list), [
            "0118. Pascal's Triangle: star-full (Remove from favourites)",
            '0001. Two Sum: star-full (Remove from favourites)',
        ]);

        list.type('3sum');
        await until(() => asked.length === 1, 'LeetCode is asked');
        asked[0].resolve([threeSum]);
        await until(() => !list.busy, 'the list stops waiting');
        list.type('');
        assert.deepStrictEqual(list.items.map((row) => row.label), ["0118. Pascal's Triangle", '0001. Two Sum']);
        assert.strictEqual(asked.length, 1);

        list.pick(list.items[0]);
        await run;
        assert.deepStrictEqual(fetched, [[118, "Pascal's Triangle", 'pascals-triangle', 'python3']]);
    });

    // BACKLOG P2-122. A favourite was listed as it was when starred — a title LeetCode capitalised since, a difficulty it changed —
    // until it was unstarred and starred again. The kept problem list says how LeetCode lists the problem now, and the rows take
    // its title and difficulty from there. The crawler is the real one, over a store of the test's: a first activation downloads
    // the list into it, and the command gets a crawler of a later activation, which reads the list from there
    test('before anything is typed, a favourite is listed with the title and the difficulty the kept problem list holds for its slug', async () => {
        const list = new StarList();
        const asked: Asked[] = [];
        const fetched: Fetched[] = [];
        const values = new Map<string, unknown>();
        const listStore: ProblemListStore = {
            // Read back as JSON keeps it, as a later activation reads what a store holds
            get: <T>(key: string): T | undefined => {
                const value = values.get(key);
                return value === undefined ? undefined : JSON.parse(JSON.stringify(value)) as T;
            },
            update: async (key, value) => { values.set(key, value); },
        };
        // LeetCode's answer to the problem-list query: one page, with Two Sum II capitalised and Medium
        const page = { data: { problemsetQuestionList: { total: 3, questions: [
            { frontendQuestionId: '15', title: '3Sum', titleSlug: '3sum', difficulty: 'Medium', paidOnly: false },
            { frontendQuestionId: '118', title: "Pascal's Triangle", titleSlug: 'pascals-triangle', difficulty: 'Easy', paidOnly: false },
            { frontendQuestionId: '167', title: 'Two Sum II - Input Array Is Sorted', titleSlug: 'two-sum-ii-input-array-is-sorted', difficulty: 'Medium', paidOnly: false },
        ] } } };
        // BACKLOG P2-298. The page is written by hand and spells three difficulties: each is LeetCode's, held to the captured pages of the
        // list — they hold all three —, as the first spec of this file holds the nine problems of it; and since BACKLOG P2-379 each flag of
        // Premium-only too, as the spec after it holds them — the pages give the three free
        const onTheCapturedPages = page.data.problemsetQuestionList.questions.filter(question => capturedDifficulties.has(question.frontendQuestionId));
        assert.deepStrictEqual(onTheCapturedPages.map(question => question.frontendQuestionId).sort(), ['118', '15', '167']);
        for (const question of onTheCapturedPages) {
            assert.strictEqual(question.difficulty, capturedDifficulties.get(question.frontendQuestionId), question.frontendQuestionId);
            assert.strictEqual(question.paidOnly, capturedPaidOnly.get(question.frontendQuestionId), question.frontendQuestionId);
        }
        let requests = 0;
        const leetCode: Transport = async () => { requests++; return page; };
        await new LeetCodeCrawler({ transport: leetCode, listStore }).fetchProblemList();
        const crawler = new LeetCodeCrawler({ transport: leetCode, listStore });
        // Starred on a day LeetCode wrote Two Sum II's title as here and called it Easy; the third is in no list of LeetCode's
        const unlisted: ListedProblem = { questionId: '230', title: 'Kth Smallest Element in a BST', titleSlug: 'kth-smallest-element-in-a-bst', difficulty: 'Medium', paidOnly: true };
        const store = storeOf([kept(pascalsTriangle), kept({ ...twoSumII, title: 'Two Sum II - Input array is sorted', difficulty: 'Easy' }), kept(unlisted)]);
        const run = pickAndFetchProblem({ ...crawlerAskedBy(asked, fetched), keptProblemList: () => crawler.keptProblemList() }, { ...onList(list, []), favourites: store });

        // In the order they were starred, each with the title and the difficulty the list holds for its slug, and as it was kept
        // where the list does not hold it. LeetCode was asked for the list's page alone
        const rows = [
            "0118. Pascal's Triangle | Difficulty: Easy",
            '0167. Two Sum II - Input Array Is Sorted | Difficulty: Medium',
            '0230. Kth Smallest Element in a BST | Difficulty: Medium',
        ];
        const asShown = (): string[] => list.items.map((row) => `${row.label} | ${row.description}`);
        assert.deepStrictEqual(asShown(), rows);
        assert.deepStrictEqual(stars(list), [
            "0118. Pascal's Triangle: star-full (Remove from favourites)",
            '0167. Two Sum II - Input Array Is Sorted: star-full (Remove from favourites)',
            '0230. Kth Smallest Element in a BST: star-full (Remove from favourites)',
        ]);
        assert.strictEqual(requests, 1);

        // Once the text is cleared: the same rows, and no search more
        list.type('3sum');
        await until(() => asked.length === 1, 'LeetCode is asked');
        asked[0].resolve([threeSum]);
        await until(() => !list.busy, 'the list stops waiting');
        list.type('');
        assert.deepStrictEqual(asShown(), rows);
        assert.strictEqual(asked.length, 1);
        assert.strictEqual(requests, 1);
        // The rows alone changed: nothing was written to the favourites for them
        assert.deepStrictEqual(store.writes, []);

        // A star clicked in that view keeps what its row shows: unstarred, the row stays with an empty star; starred again — at
        // the end, as a star puts a problem —, with the title and the difficulty as the list holds them. The rows stay as they are
        // until the list is drawn again
        list.star('0167. Two Sum II - Input Array Is Sorted');
        await until(() => store.writes.length === 1 && list.items[1].buttons?.[0].tooltip === 'Add to favourites', 'the unstar is kept');
        list.star('0167. Two Sum II - Input Array Is Sorted');
        await until(() => store.writes.length === 2 && list.items[1].buttons?.[0].tooltip === 'Remove from favourites', 'the star is kept again');

        assert.deepStrictEqual(store.writes, [[kept(pascalsTriangle), kept(unlisted)], [kept(pascalsTriangle), kept(unlisted), kept(twoSumII)]]);
        assert.deepStrictEqual(asShown(), rows);

        // What the renamed row hands over on a pick is what it shows: the problem LeetCode knows by that slug
        list.pick(list.items[1]);
        await run;
        assert.deepStrictEqual(fetched, [[167, 'Two Sum II - Input Array Is Sorted', 'two-sum-ii-input-array-is-sorted', 'python3']]);
        assert.strictEqual(requests, 1);
    });

    // BACKLOG P2-55. A Premium-only favourite says so too, where the kept problem list says it of the problem: what the list says of the problem
    // now is shown with its title and its difficulty (the spec above, P2-122). A favourite the list does not hold is as it was kept — four
    // fields, nothing of Premium — and its row says the difficulty alone. The list of the store is the real crawler's, over a page of the test's own
    test('before anything is typed, a favourite the kept problem list says Premium-only says so in its row; one the list does not hold says nothing', async () => {
        const list = new StarList();
        const values = new Map<string, unknown>();
        const listStore: ProblemListStore = {
            get: <T>(key: string): T | undefined => {
                const value = values.get(key);
                return value === undefined ? undefined : JSON.parse(JSON.stringify(value)) as T;
            },
            update: async (key, value) => { values.set(key, value); },
        };
        // LeetCode's answer to the problem-list query: one page, with Two Sum III Premium-only, as the captured page of the problems 101 to 200
        // says it. Its two difficulties are LeetCode's, read as the spec above reads them, and, since BACKLOG P2-379, its two flags of
        // Premium-only too
        const page = { data: { problemsetQuestionList: { total: 2, questions: [
            { frontendQuestionId: '1', title: 'Two Sum', titleSlug: 'two-sum', difficulty: 'Easy', paidOnly: false },
            { frontendQuestionId: '170', title: 'Two Sum III - Data structure design', titleSlug: 'two-sum-iii-data-structure-design', difficulty: 'Easy', paidOnly: true },
        ] } } };
        const onTheCapturedPages = page.data.problemsetQuestionList.questions.filter(question => capturedDifficulties.has(question.frontendQuestionId));
        assert.deepStrictEqual(onTheCapturedPages.map(question => question.frontendQuestionId), ['1', '170']);
        for (const question of onTheCapturedPages) {
            assert.strictEqual(question.difficulty, capturedDifficulties.get(question.frontendQuestionId), question.frontendQuestionId);
            assert.strictEqual(question.paidOnly, capturedPaidOnly.get(question.frontendQuestionId), question.frontendQuestionId);
        }
        const leetCode: Transport = async () => page;
        await new LeetCodeCrawler({ transport: leetCode, listStore }).fetchProblemList();
        const crawler = new LeetCodeCrawler({ transport: leetCode, listStore });
        // Starred in the order of the rows. LeetCode makes Similar RGB Color Premium-only too — the captured page of the problems 701 to 800 says
        // so [read 2026-12-02] —, but the crawler's list does not hold it: nothing kept of the favourite says so
        const similarRgbColor = { questionId: '800', title: 'Similar RGB Color', titleSlug: 'similar-rgb-color', difficulty: 'Easy' };
        // BACKLOG P2-380. A favourite is kept with four fields: its difficulty alone is LeetCode's here, as the captured page of the problems
        // 701 to 800 gives 800. Whether LeetCode makes the problem Premium-only is for a listed entry to say, and none of it is spelled here
        assert.strictEqual(similarRgbColor.difficulty, capturedDifficulties.get(similarRgbColor.questionId), '800');
        const store = storeOf([similarRgbColor, kept(twoSumIII)]);
        const run = pickAndFetchProblem({ ...crawlerAskedBy([]), keptProblemList: () => crawler.keptProblemList() }, { ...onList(list, []), favourites: store });

        assert.deepStrictEqual(list.items.map((row) => `${row.label} | ${row.description}`), [
            '0800. Similar RGB Color | Difficulty: Easy',
            '0170. Two Sum III - Data structure design | Difficulty: Easy (Premium)',
        ]);

        list.escape();
        await run;
    });

    // The kept list is read for a view that lists a favourite, and not at all without one: with no favourite nothing of it is needed
    test('the kept problem list is read for the favourites alone: once for a view that has one, and not at all without one', async () => {
        let reads = 0;
        const keptList = (): ListedProblem[] => { reads++; return []; };
        const none = new StarList();
        const first = pickAndFetchProblem({ ...crawlerAskedBy([]), keptProblemList: keptList }, { ...onList(none, []), favourites: storeOf(undefined) });

        assert.deepStrictEqual(none.items, []);
        assert.strictEqual(reads, 0);
        none.escape();
        await first;

        const list = new StarList();
        const run = pickAndFetchProblem({ ...crawlerAskedBy([]), keptProblemList: keptList }, { ...onList(list, []), favourites: storeOf([kept(twoSum)]) });

        // At the opening, and once more each time the text is cleared
        assert.deepStrictEqual(stars(list), ['0001. Two Sum: star-full (Remove from favourites)']);
        assert.strictEqual(reads, 1);
        list.type('');
        assert.strictEqual(reads, 2);
        list.escape();
        await run;
    });

    // VS Code's `globalState` holds the change in memory before the write that fails: the rows show what the store holds, either way
    test('a store whose write fails: the rows show what it holds afterwards, and the list goes on', async () => {
        const list = new StarList();
        const asked: Asked[] = [];
        const store = storeOf(undefined);
        let refused = 0;
        store.update = (_key, value) => {
            refused++;
            // The first write is refused and nothing held, the second is held in memory and refused all the same
            if (refused === 2) {
                store.kept = value;
            }
            return Promise.reject(new Error('disk full'));
        };
        const shown: string[] = [];
        const run = pickAndFetchProblem(crawlerAskedBy(asked), { ...onList(list, shown), favourites: store });

        list.type('1');
        await until(() => asked.length === 1, 'LeetCode is asked');
        asked[0].resolve([twoSum]);
        await until(() => !list.busy, 'the list stops waiting');
        list.star('0001. Two Sum');
        await until(() => refused === 1, 'the store is asked');
        await pause(20);
        assert.deepStrictEqual(stars(list), ['0001. Two Sum: star-empty (Add to favourites)']);

        list.star('0001. Two Sum');
        await until(() => refused === 2 && list.items[0].buttons?.[0].tooltip === 'Remove from favourites', 'the row shows what the store holds');
        list.escape();
        await run;
        assert.deepStrictEqual(shown, []);
    });

    test('the registered commands keep the favourites in the extension\'s own globalState', () => {
        const found = globalState();
        assert.ok(found, 'the extension is active');
        assert.strictEqual(favouritesStore(), found);
    });

    // BACKLOG P2-121. Settings Sync carries the key of the favourites: VS Code's `globalState` of this version offers what
    // `syncFavourites` calls — the floor's (1.74.0) too, where `npm run test:ext:floor` runs this —, and takes the key without
    // complaint. VS Code gives no way to read the synced keys back.
    test('the extension\'s own globalState takes the key of the favourites for Settings Sync', () => {
        const found = globalState();
        assert.ok(found, 'the extension is active');
        assert.strictEqual(typeof (found as Partial<SyncedStore>).setKeysForSync, 'function');
        syncFavourites(found as unknown as SyncedStore);
    });
});
