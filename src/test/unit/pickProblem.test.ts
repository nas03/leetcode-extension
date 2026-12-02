import { readFileSync } from 'fs';
import { resolve } from 'path';
import type * as vscode from 'vscode';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FAVOURITES_STORE_KEY, FavouritesStore } from '../../favourites';
import { LeetCodeError, Transport } from '../../leetcodeApi';
import { LeetCodeCrawler } from '../../leetcodeCrawler';
import { PickCrawler, pickProblem, ProblemList } from '../../pickProblem';
import { ListedProblem } from '../../search/local';
import { capturedDifficulties, capturedPaidOnly } from './capturedList';

/**
 * The row that says a search waits for LeetCode's problem list (BACKLOG P2-49): the first search of a day downloads the list before it can
 * answer, and until then the list was busy with no row and no word. `pickProblem` with a list of the spec's own — as `readme.test.ts` gives
 * it one —, a crawler whose search waits for the test and says whether it keeps the list, and the clock of the fake timers, so that the
 * pause after a keystroke is the command's own default and nothing rests on a real delay. What only VS Code's own list can show — that the
 * row stays listed whatever is typed — is in src/test/suite/pickProblem.test.ts; what the real crawler answers is its own spec's
 * (src/test/unit/leetcodeCrawler.network.test.ts), and the last spec here joins the two. The row among the rows the list shows — under
 * the favourites, in place of a failed search's row, through a newer search, a click on a star and a search asked once the crawler
 * keeps the list — has a spec each. The command's pause after a keystroke, and that each keystroke starts it again (BACKLOG P2-54),
 * has its spec after them.
 */

// `pickProblem` takes `vscode` for the list it opens when a command is given none — none is opened here — and for the star of a row, a
// `ThemeIcon`: mocked as a class that keeps the id it is given
vi.mock('vscode', () => ({
    window: {},
    commands: {},
    ThemeIcon: class {
        id: string;

        constructor(id: string) {
            this.id = id;
        }
    },
}));

/** Two problems as `searchProblems` resolves with them: LeetCode's numbers, titles and slugs as known; neither is Premium-only. */
const twoSum: ListedProblem = { questionId: '1', title: 'Two Sum', titleSlug: 'two-sum', difficulty: 'Easy', paidOnly: false };
const pascalsTriangle: ListedProblem = { questionId: '118', title: "Pascal's Triangle", titleSlug: 'pascals-triangle', difficulty: 'Easy', paidOnly: false };

/** The row that says a search waits for LeetCode's problem list, as the command makes it. */
const downloadingRow = { label: "Downloading LeetCode's problem list", detail: 'The first search of the day downloads it, before the search can answer', alwaysShow: true };

/** What the user does with the list of the spec's own. */
interface Use {
    /** Types `value`. */
    type(value: string): void;
    /** Enter: on `row`, or on the first row when none is given. */
    pick(row?: vscode.QuickPickItem): void;
    /** Escape. */
    escape(): void;
    /** Clicks the star of the row labelled `label`. */
    star(label: string): void;
}

/** A list of the spec's own, as the extension suite gives the command one (`src/test/suite/fakeList.ts`): what the command sets, and what the test makes the user do with it. */
function ownList(): ProblemList & Use {
    const nothing = { dispose: () => undefined };
    const typed: ((value: string) => unknown)[] = [];
    const accepted: (() => unknown)[] = [];
    const hidden: (() => unknown)[] = [];
    const clicked: ((event: vscode.QuickPickItemButtonEvent<vscode.QuickPickItem>) => unknown)[] = [];
    const list: ProblemList & Use = {
        placeholder: undefined,
        matchOnDescription: true,
        matchOnDetail: true,
        busy: false,
        items: [],
        selectedItems: [],
        show: () => undefined,
        dispose: () => undefined,
        onDidChangeValue: (listener) => { typed.push(listener); return nothing; },
        onDidAccept: (listener) => { accepted.push(listener); return nothing; },
        onDidHide: (listener) => { hidden.push(listener); return nothing; },
        onDidTriggerItemButton: (listener) => { clicked.push(listener); return nothing; },
        type: (value) => { typed.forEach((listener) => listener(value)); },
        pick: (row = list.items[0]) => { list.selectedItems = [row]; accepted.forEach((listener) => listener()); },
        escape: () => { hidden.forEach((listener) => listener()); },
        star: (label) => {
            const item = list.items.find((row) => row.label === label);
            const button = item?.buttons?.[0];
            if (item === undefined || button === undefined) {
                throw new Error(`no star on the row ${label}`);
            }
            clicked.forEach((listener) => listener({ item, button }));
        },
    };
    return list;
}

/** One search as the command asked it: the text typed, which the test settles when it chooses. */
interface Asked {
    /** What was typed when the command asked. */
    text: string;
    resolve(problems: ListedProblem[]): void;
    reject(error: unknown): void;
}

/**
 * A crawler whose search waits for the test, as the extension suite's does (`crawlerAskedBy`, src/test/suite/pickProblem.test.ts). `keeps` is
 * what it says of LeetCode's problem list; left out, the crawler says nothing of it.
 */
function crawlerAskedBy(asked: Asked[], keeps?: () => boolean): PickCrawler {
    return {
        searchProblems: (text) => new Promise<ListedProblem[]>((resolve, reject) => { asked.push({ text, resolve, reject }); }),
        fetchProblem: async () => { throw new Error('a problem was picked: none is fetched here'); },
        ...(keeps === undefined ? {} : { keepsProblemList: keeps }),
    };
}

/** The store of the favourites, as the extension suite gives the command one (`storeOf`): what it holds, which a click on a star rewrites. */
function storeOf(favourites: unknown): FavouritesStore {
    const store = {
        kept: favourites,
        get<T>(key: string): T | undefined {
            return key === FAVOURITES_STORE_KEY ? store.kept as T : undefined;
        },
        async update(_key: string, value: unknown): Promise<void> {
            store.kept = value;
        },
    };
    return store;
}

/** `pickProblem` on `list` with `crawler`, and with the favourites of `store` when one is given. No delay of the spec's own: the pause after a keystroke is the command's default. */
function opened(list: ProblemList & Use, crawler: PickCrawler, store?: FavouritesStore): Promise<unknown> {
    return pickProblem(crawler, { createQuickPick: () => list, ...(store === undefined ? {} : { favourites: store }) });
}

/**
 * Types `text` and lets the command's pause after a keystroke pass: the search is asked, and what it does to the list at once is done. A
 * second of the fake clock: past the command's pause — 50 ms since BACKLOG P2-54 —, so that these specs rest on no digit of it, and short
 * of a request's deadline.
 */
async function typed(list: ProblemList & Use, text: string): Promise<void> {
    list.type(text);
    await vi.advanceTimersByTimeAsync(1000);
}

/** Lets what was settled — an answer the test gave, a page LeetCode gave — reach the list. */
function settled(): Promise<void> {
    return vi.advanceTimersByTimeAsync(0).then(() => undefined);
}

/** The labels of the rows the list shows. */
function labels(list: ProblemList): (string | undefined)[] {
    return list.items.map((row) => row.label);
}

describe("the row that says a search waits for LeetCode's problem list (BACKLOG P2-49)", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('is on the list from the moment the search is asked until it answers, and the list waits meanwhile', async () => {
        const list = ownList();
        const asked: Asked[] = [];
        const run = opened(list, crawlerAskedBy(asked, () => false));

        // At the keystroke: the pause after it has only begun — 49 ms of the command's 50 (BACKLOG P2-54)
        list.type('8');
        await vi.advanceTimersByTimeAsync(49);
        expect(asked).toHaveLength(0);
        expect(labels(list)).toEqual([]);
        expect(list.busy).toBe(true);

        await vi.advanceTimersByTimeAsync(1);
        expect(asked).toHaveLength(1);
        expect(list.items).toEqual([downloadingRow]);
        expect(list.busy).toBe(true);

        asked[0].resolve([twoSum]);
        await settled();
        expect(labels(list)).toEqual(['0001. Two Sum']);
        expect(list.busy).toBe(false);

        list.escape();
        await run;
    });

    // The crawler that keeps the list answers from it at once, and a crawler that says nothing of it is not one the list speaks for
    it.each([
        ['keeps the list', () => true],
        ['says nothing of it', undefined],
    ])('is not on the list while a search waits for a crawler that %s', async (_, keeps) => {
        const list = ownList();
        const asked: Asked[] = [];
        const run = opened(list, crawlerAskedBy(asked, keeps));

        await typed(list, '8');
        expect(asked).toHaveLength(1);
        expect(labels(list)).toEqual([]);
        expect(list.busy).toBe(true);

        list.escape();
        await run;
    });

    it('stands under the favourites listed before anything was typed, and Enter on one of them picks it meanwhile', async () => {
        const list = ownList();
        const asked: Asked[] = [];
        const run = opened(list, crawlerAskedBy(asked, () => false), storeOf([pascalsTriangle, twoSum]));

        expect(labels(list)).toEqual(["0118. Pascal's Triangle", '0001. Two Sum']);
        await typed(list, 'two');
        expect(asked).toHaveLength(1);
        expect(labels(list)).toEqual(["0118. Pascal's Triangle", '0001. Two Sum', downloadingRow.label]);
        // The stars are the favourites'; the row has none
        expect(list.items.map((row) => row.buttons?.length)).toEqual([1, 1, undefined]);

        list.pick(list.items[1]);
        await expect(run).resolves.toEqual({ problemNumber: 1, problemName: 'Two Sum', titleSlug: 'two-sum' });
    });

    it('stays through a click on the star of a favourite, which makes the rows again', async () => {
        const list = ownList();
        const asked: Asked[] = [];
        const run = opened(list, crawlerAskedBy(asked, () => false), storeOf([twoSum]));

        await typed(list, 'two');
        expect(labels(list)).toEqual(['0001. Two Sum', downloadingRow.label]);

        // Unstarred: the row stays listed with an empty star, as it does without a wait (BACKLOG P2-122)
        list.star('0001. Two Sum');
        await settled();
        expect(labels(list)).toEqual(['0001. Two Sum', downloadingRow.label]);
        expect(list.items[0].buttons?.[0]?.tooltip).toBe('Add to favourites');
        expect(list.busy).toBe(true);

        list.escape();
        await run;
    });

    const unreachable = 'Could not reach LeetCode (Network Error). Check your internet connection, then try again.';

    // With the favourites given: the favourites listed before are under no failed search's row, and not under the row again once the
    // next search waits
    it('takes the place of the row of a failed search, and a failed answer shows the failure row alone', async () => {
        const list = ownList();
        const asked: Asked[] = [];
        const run = opened(list, crawlerAskedBy(asked, () => false), storeOf([twoSum]));

        await typed(list, 'tw');
        expect(labels(list)).toEqual(['0001. Two Sum', downloadingRow.label]);
        asked[0].reject(new LeetCodeError('network', unreachable));
        await settled();
        expect(list.items).toEqual([{ label: 'Search error', detail: unreachable, alwaysShow: true }]);
        expect(list.busy).toBe(false);

        // Typed on: the next search waits for the list, and the row that told of the failure gives way — to the row alone: the favourites
        // of before are no answer of a search, and come back when the input is cleared
        await typed(list, 'two');
        expect(asked).toHaveLength(2);
        expect(list.items).toEqual([downloadingRow]);

        asked[1].resolve([twoSum]);
        await settled();
        expect(labels(list)).toEqual(['0001. Two Sum']);

        list.escape();
        await run;
    });

    it('goes when the input is cleared, with the list no longer waiting', async () => {
        const list = ownList();
        const asked: Asked[] = [];
        const run = opened(list, crawlerAskedBy(asked, () => false), storeOf([twoSum]));

        await typed(list, 'tw');
        expect(labels(list)).toEqual(['0001. Two Sum', downloadingRow.label]);

        list.type('');
        expect(labels(list)).toEqual(['0001. Two Sum']);
        expect(list.busy).toBe(false);

        list.escape();
        await run;
    });

    it('stays while a newer search is typed and waits too: the older answer changes nothing, the newer one replaces it', async () => {
        const list = ownList();
        const asked: Asked[] = [];
        const run = opened(list, crawlerAskedBy(asked, () => false));

        await typed(list, '8');
        await typed(list, '84');
        expect(asked).toHaveLength(2);
        expect(list.items).toEqual([downloadingRow]);

        asked[0].resolve([pascalsTriangle]);
        await settled();
        expect(list.items).toEqual([downloadingRow]);
        expect(list.busy).toBe(true);

        asked[1].resolve([twoSum]);
        await settled();
        expect(labels(list)).toEqual(['0001. Two Sum']);
        expect(list.busy).toBe(false);

        list.escape();
        await run;
    });

    it('goes with the next search asked once the crawler keeps the list, though the waiting search has not answered', async () => {
        const list = ownList();
        const asked: Asked[] = [];
        let keeps = false;
        const run = opened(list, crawlerAskedBy(asked, () => keeps));

        await typed(list, '8');
        expect(list.items).toEqual([downloadingRow]);

        keeps = true;
        await typed(list, '84');
        expect(asked).toHaveLength(2);
        expect(labels(list)).toEqual([]);
        expect(list.busy).toBe(true);

        list.escape();
        await run;
    });

    it('is no problem: Enter on it resolves with nothing', async () => {
        const list = ownList();
        const asked: Asked[] = [];
        const run = opened(list, crawlerAskedBy(asked, () => false));

        await typed(list, '8');
        expect(list.items).toEqual([downloadingRow]);
        list.pick(list.items[0]);
        await expect(run).resolves.toBeUndefined();
    });

    // The real crawler, asked for the list as the search is: the row is the list's while LeetCode's page is on its way, and the rows once it came
    it('is what the list shows while the real crawler downloads the list, and the answer replaces it', async () => {
        let release: () => void = () => undefined;
        const gate = new Promise<void>((resolveGate) => { release = resolveGate; });
        const transport = vi.fn<Transport>(async () => {
            await gate;
            // LeetCode's shape of the entry: the id as `frontendQuestionId`
            const { questionId, ...problem } = pascalsTriangle;
            return { data: { problemsetQuestionList: { total: 1, questions: [{ frontendQuestionId: questionId, ...problem }] } } };
        });
        const list = ownList();
        const run = opened(list, new LeetCodeCrawler({ transport }));

        await typed(list, '118');
        expect(transport).toHaveBeenCalledTimes(1);
        expect(list.items).toEqual([downloadingRow]);
        expect(list.busy).toBe(true);

        release();
        await settled();
        await settled();
        expect(labels(list)).toEqual(["0118. Pascal's Triangle"]);
        expect(list.busy).toBe(false);

        list.escape();
        await run;
    });

    it('is named in README as the list shows it', async () => {
        const list = ownList();
        const asked: Asked[] = [];
        const run = opened(list, crawlerAskedBy(asked, () => false));
        await typed(list, '8');

        const readme = readFileSync(resolve(__dirname, '..', '..', '..', 'README.md'), 'utf8').replace(/\r\n/g, '\n');
        expect(readme).toContain(`\`${list.items.at(-1)?.label}\``);

        list.escape();
        await run;
    });
});

// BACKLOG P2-54. The pause after a keystroke is 50 ms — 300 until P2-54, from when every search asked LeetCode. That each keystroke starts
// the wait again, so that nothing is asked while the user types within the pause, and that the search comes for the last text alone, is
// read here under fake timers, at the scale of the digit. What the README states is read by the reader `delay`
// (src/test/unit/readme.test.ts); what the extension host does with the pause is the suite's (src/test/suite/pickProblem.test.ts)
describe('the pause after a keystroke (BACKLOG P2-54)', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('starts again at each keystroke, and the search is asked once it has passed after the last: for the last text alone', async () => {
        const list = ownList();
        const asked: Asked[] = [];
        const run = opened(list, crawlerAskedBy(asked));

        // Typed 30 ms apart: each keystroke comes within the pause of the one before
        list.type('t');
        await vi.advanceTimersByTimeAsync(30);
        list.type('tw');
        await vi.advanceTimersByTimeAsync(30);
        list.type('two');
        // 60 ms after the first: had the wait not started again, the first text would have been searched for 10 ms ago
        expect(asked).toHaveLength(0);

        // One millisecond short of the pause after the last keystroke: still nothing
        await vi.advanceTimersByTimeAsync(49);
        expect(asked).toHaveLength(0);
        // At it: one search, for what was typed last
        await vi.advanceTimersByTimeAsync(1);
        expect(asked.map((search) => search.text)).toEqual(['two']);

        list.escape();
        await run;
    });
});

// BACKLOG P2-380. The two problems of this file are written by hand, so their difficulties are LeetCode's own, held to the captured pages
// of the list for every problem of them that the pages hold — 1 on the page of the problems 1 to 100, 118 on that of 101 to 200 —, and
// since the Notes
// of that item their flags of Premium-only too, as `src/test/suite/pickProblem.test.ts` holds its seven. Which they are is stated first.
// The page the last spec makes of `pascalsTriangle`, in LeetCode's shape, takes all five fields from it
describe("the two problems of this file are LeetCode's own (BACKLOG P2-380)", () => {
    it('each difficulty is what the captured pages of the list give its problem', () => {
        const onThePages = [twoSum, pascalsTriangle].filter(problem => capturedDifficulties.has(problem.questionId));
        expect(onThePages.map(problem => problem.questionId).sort()).toEqual(['1', '118']);
        for (const problem of onThePages) {
            expect(problem.difficulty, problem.questionId).toBe(capturedDifficulties.get(problem.questionId));
        }
    });

    // The pages give neither Premium-only: said, so that the reading tells a page making both Premium-only from one making neither
    it('each flag of Premium-only is what the captured pages of the list give its problem', () => {
        const onThePages = [twoSum, pascalsTriangle].filter(problem => capturedPaidOnly.has(problem.questionId));
        expect(onThePages.map(problem => problem.questionId).sort()).toEqual(['1', '118']);
        expect(onThePages.filter(problem => capturedPaidOnly.get(problem.questionId))).toEqual([]);
        for (const problem of onThePages) {
            expect(problem.paidOnly, problem.questionId).toBe(capturedPaidOnly.get(problem.questionId));
        }
    });
});
