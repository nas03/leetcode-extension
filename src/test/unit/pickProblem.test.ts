import { readFileSync } from 'fs';
import { resolve } from 'path';
import type * as vscode from 'vscode';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FavouritesStore } from '../../favourites';
import { Transport } from '../../leetcodeApi';
import { LeetCodeCrawler } from '../../leetcodeCrawler';
import { PickCrawler, pickProblem, ProblemList } from '../../pickProblem';
import { ListedProblem } from '../../search/local';

/**
 * The row that says a search waits for LeetCode's problem list (BACKLOG P2-49): the first search of a day downloads the list before it can
 * answer, and until then the list was busy with no row and no word. `pickProblem` with a list of the spec's own — as `readme.test.ts` gives
 * it one —, a crawler whose search waits for the test and says whether it keeps the list, and the clock of the fake timers, so that the
 * pause after a keystroke is the command's own default and nothing rests on a real delay. What only VS Code's own list can show — that the
 * row stays listed whatever is typed — is in src/test/suite/pickProblem.test.ts; what the real crawler answers is its own spec's
 * (src/test/unit/leetcodeCrawler.network.test.ts), and the last spec here joins the two. The row among the rows the list shows — under
 * the favourites, in place of a failed search's row, through a newer search and a click on a star — is BACKLOG P2-49b's.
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
}

/** A list of the spec's own, as the extension suite gives the command one (`src/test/suite/fakeList.ts`): what the command sets, and what the test makes the user do with it. */
function ownList(): ProblemList & Use {
    const nothing = { dispose: () => undefined };
    const typed: ((value: string) => unknown)[] = [];
    const accepted: (() => unknown)[] = [];
    const hidden: (() => unknown)[] = [];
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
        type: (value) => { typed.forEach((listener) => listener(value)); },
        pick: (row = list.items[0]) => { list.selectedItems = [row]; accepted.forEach((listener) => listener()); },
        escape: () => { hidden.forEach((listener) => listener()); },
    };
    return list;
}

/** One search as the command asked it: the test settles it when it chooses. */
interface Asked {
    resolve(problems: ListedProblem[]): void;
    reject(error: unknown): void;
}

/**
 * A crawler whose search waits for the test, as the extension suite's does (`crawlerAskedBy`, src/test/suite/pickProblem.test.ts). `keeps` is
 * what it says of LeetCode's problem list; left out, the crawler says nothing of it.
 */
function crawlerAskedBy(asked: Asked[], keeps?: () => boolean): PickCrawler {
    return {
        searchProblems: () => new Promise<ListedProblem[]>((resolve, reject) => { asked.push({ resolve, reject }); }),
        fetchProblem: async () => { throw new Error('a problem was picked: none is fetched here'); },
        ...(keeps === undefined ? {} : { keepsProblemList: keeps }),
    };
}

/** `pickProblem` on `list` with `crawler`, and with the favourites of `store` when one is given. No delay of the spec's own: the pause after a keystroke is the command's default. */
function opened(list: ProblemList & Use, crawler: PickCrawler, store?: FavouritesStore): Promise<unknown> {
    return pickProblem(crawler, { createQuickPick: () => list, ...(store === undefined ? {} : { favourites: store }) });
}

/** Types `text` and lets the command's pause after a keystroke pass: the search is asked, and what it does to the list at once is done. */
async function typed(list: ProblemList & Use, text: string): Promise<void> {
    list.type(text);
    await vi.advanceTimersByTimeAsync(300);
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

        // At the keystroke: the pause after it has only begun
        list.type('8');
        await vi.advanceTimersByTimeAsync(299);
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
