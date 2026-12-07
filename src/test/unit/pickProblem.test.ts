import { readFileSync } from 'fs';
import { resolve } from 'path';
import type * as vscode from 'vscode';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FAVOURITES_STORE_KEY, FavouritesStore } from '../../favourites';
import { LeetCodeError, Transport } from '../../leetcodeApi';
import { LeetCodeCrawler } from '../../leetcodeCrawler';
import { PickCrawler, pickProblem, ProblemList } from '../../pickProblem';
import { ListedProblem } from '../../search/local';
import { capturedDifficulties, capturedPaidOnly, capturedTitles } from './capturedList';
import { noWait } from './fixtures';

/**
 * The row that says a search waits for LeetCode's problem list (BACKLOG P2-49): the first search of a day downloads the list before it can
 * answer, and until then the list was busy with no row and no word. `pickProblem` with a list of the spec's own — as `readme.test.ts` gives
 * it one —, a crawler whose search waits for the test and says whether it keeps the list, and the clock of the fake timers, so that the
 * pause after a keystroke is the command's own default and nothing rests on a real delay. What only VS Code's own list can show — that the
 * row stays listed whatever is typed — is in src/test/suite/pickProblem.test.ts; what the real crawler answers is its own spec's
 * (src/test/unit/leetcodeCrawler.network.test.ts), and three specs join the two: the row in each case that shows it (BACKLOG P2-369). The
 * row among the rows the list shows — under the favourites, in place of a failed search's row, through a newer search, a click on a
 * star and a search asked once the crawler keeps the list — has a spec each. The focus and the scroll where that row comes and goes
 * (BACKLOG P2-366) have their specs after them. The
 * command's pause after a keystroke, and that each keystroke starts it again (BACKLOG P2-54), has its spec after those.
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
const downloadingRow = { label: "Awaiting LeetCode's catalogue", detail: "LeetCode's problem list is being downloaded, before the search can answer", alwaysShow: true };

// BACKLOG P2-424. The row of a failed search as the command makes it: its label names Enter, which shows the cause whole — the row's one line cuts a
// cause that is long (P2-22's record) —, and the cause is on the row itself (`cause`), for it is what Enter shows
const failureLabel = 'Search error — press Enter to show the whole cause';
const failureRowOf = (cause: string) => ({ label: failureLabel, detail: cause, alwaysShow: true, cause });

/** What the user does with the list of the spec's own — and where the focus is, which the test sets as the arrow keys move it (BACKLOG P2-366). */
interface Use {
    /** Types `value`. */
    type(value: string): void;
    /** Enter: on `row`, or on the first row when none is given. */
    pick(row?: vscode.QuickPickItem): void;
    /** Escape. */
    escape(): void;
    /** How many times the command disposed of the list. */
    disposed: number;
    /** Clicks the star of the row labelled `label`. */
    star(label: string): void;
    /** The focused row: the test sets it as the arrow keys move the focus; the command sets it where it gives the focus back. */
    activeItems: readonly vscode.QuickPickItem[];
    /** Each value `keepScrollPosition` was set to: true before the rows are set and false after them, where the command keeps the scroll. */
    readonly scrollKept: boolean[];
}

/** A list of the spec's own, as the extension suite gives the command one (`src/test/suite/fakeList.ts`): what the command sets, and what the test makes the user do with it. */
function ownList(): ProblemList & Use {
    const nothing = { dispose: () => undefined };
    const typed: ((value: string) => unknown)[] = [];
    const accepted: (() => unknown)[] = [];
    const hidden: (() => unknown)[] = [];
    const clicked: ((event: vscode.QuickPickItemButtonEvent<vscode.QuickPickItem>) => unknown)[] = [];
    let kept = false;
    const list: ProblemList & Use = {
        placeholder: undefined,
        matchOnDescription: true,
        matchOnDetail: true,
        busy: false,
        items: [],
        selectedItems: [],
        activeItems: [],
        scrollKept: [],
        get keepScrollPosition(): boolean {
            return kept;
        },
        set keepScrollPosition(keep: boolean) {
            kept = keep;
            list.scrollKept.push(keep);
        },
        show: () => undefined,
        onDidChangeValue: (listener) => { typed.push(listener); return nothing; },
        onDidAccept: (listener) => { accepted.push(listener); return nothing; },
        onDidHide: (listener) => { hidden.push(listener); return nothing; },
        onDidTriggerItemButton: (listener) => { clicked.push(listener); return nothing; },
        type: (value) => { typed.forEach((listener) => listener(value)); },
        pick: (row = list.items[0]) => { list.selectedItems = [row]; accepted.forEach((listener) => listener()); },
        escape: () => { hidden.forEach((listener) => listener()); },
        disposed: 0,
        dispose: () => { list.disposed += 1; },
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
        expect(list.items).toEqual([failureRowOf(unreachable)]);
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

    // BACKLOG P2-369. The row's detail says "the first search of the day", and the list shows the row in two other cases too. They are told apart
    // by the crawler alone, `keepsProblemList()` being false in each (src/test/unit/leetcodeCrawler.network.test.ts); nothing in it is VS Code's,
    // for the command makes the same row of that answer. The detail said the first case alone; worded for each since a human's decision of
    // 2026-12-03, it is held here in each case.
    /** LeetCode's page of the problem list as `fetchProblemList` reads it: Two Sum alone, the id as `frontendQuestionId`. */
    const pageOfTwoSum = () => ({
        data: {
            problemsetQuestionList: {
                total: 1,
                questions: [{ frontendQuestionId: twoSum.questionId, title: twoSum.title, titleSlug: twoSum.titleSlug, difficulty: twoSum.difficulty, paidOnly: twoSum.paidOnly }],
            },
        },
    });
    // A day: a fetched list is kept for one (`PROBLEM_LIST_TTL` of the crawler), and is not served past it. A minute: the pause after a failed
    // download of the list (`LIST_RETRY_PAUSE_MS`), for which a search asks LeetCode for nothing (BACKLOG P2-450)
    const DAY = 24 * 60 * 60 * 1000;
    const MINUTE = 60 * 1000;

    it('is what the list shows while a refresh with nothing kept downloads the list: the search shares that download and asks for no request of its own', async () => {
        let release: () => void = () => undefined;
        const gate = new Promise<void>((resolveGate) => { release = resolveGate; });
        const transport = vi.fn<Transport>(async () => {
            await gate;
            return pageOfTwoSum();
        });
        const crawler = new LeetCodeCrawler({ transport });
        const list = ownList();
        const run = opened(list, crawler);

        // The refresh of "LeetCode: Refresh Problem List", into a crawler that kept nothing: its one page waits for the spec
        const refresh = crawler.refreshProblemList();
        await settled();
        expect(transport).toHaveBeenCalledTimes(1);
        expect(crawler.keepsProblemList()).toBe(false);

        await typed(list, 'two');
        expect(transport).toHaveBeenCalledTimes(1);
        expect(list.items).toEqual([downloadingRow]);
        expect(list.busy).toBe(true);

        release();
        await refresh;
        await settled();
        expect(labels(list)).toEqual(['0001. Two Sum']);
        expect(list.busy).toBe(false);
        expect(transport).toHaveBeenCalledTimes(1);

        list.escape();
        await run;
    });

    it('is what the list shows once the kept list is a day old, the list open meanwhile: the search downloads the list again, and the answer replaces the row', async () => {
        let release: () => void = () => undefined;
        const gate = new Promise<void>((resolveGate) => { release = resolveGate; });
        let requests = 0;
        const transport = vi.fn<Transport>(async () => {
            // The download of the day before answers at once; the search's waits for the spec
            requests += 1;
            if (requests > 1) {
                await gate;
            }
            return pageOfTwoSum();
        });
        const crawler = new LeetCodeCrawler({ transport });
        await crawler.fetchProblemList();
        const list = ownList();
        const run = opened(list, crawler, storeOf([pascalsTriangle]));
        expect(labels(list)).toEqual(["0118. Pascal's Triangle"]);
        expect(crawler.keepsProblemList()).toBe(true);

        // A day passes with the list open, and nothing is asked until a search is
        vi.setSystemTime(Date.now() + DAY);
        expect(crawler.keepsProblemList()).toBe(false);
        expect(transport).toHaveBeenCalledTimes(1);

        await typed(list, 'two');
        expect(transport).toHaveBeenCalledTimes(2);
        expect(labels(list)).toEqual(["0118. Pascal's Triangle", downloadingRow.label]);
        expect(list.items.at(-1)).toEqual(downloadingRow);
        expect(list.busy).toBe(true);

        release();
        await settled();
        await settled();
        expect(labels(list)).toEqual(['0001. Two Sum']);
        expect(list.busy).toBe(false);
        expect(transport).toHaveBeenCalledTimes(2);

        list.escape();
        await run;
    });

    // BACKLOG P2-48, a human's decision of 2026-11-30. The day after, LeetCode cannot be reached: the search waits for the refresh to fail —
    // the row says so meanwhile — and is then answered from the list saved the day before; no row of a failed search comes. For a minute
    // after that failure the next searches ask LeetCode for nothing (BACKLOG P2-450, a human's decision of 2026-12-04 — until it the next
    // search tried LeetCode again, seven calls of the transport in all —), and a minute on a search tries LeetCode again. What the crawler
    // answers is its own spec's (src/test/unit/leetcodeCrawler.network.test.ts)
    it('gives way to the rows of the list saved, and no row of a failed search, once the kept list is a day old and LeetCode cannot refresh it', async () => {
        let release: () => void = () => undefined;
        const gate = new Promise<void>((resolveGate) => { release = resolveGate; });
        let offline = false;
        const transport = vi.fn<Transport>(async () => {
            if (offline) {
                // The first try of the refresh waits for the spec; it fails, as the two after it do at once
                await gate;
                throw new Error('Network Error');
            }
            return pageOfTwoSum();
        });
        const crawler = new LeetCodeCrawler({ transport, wait: noWait });
        await crawler.fetchProblemList();
        const list = ownList();
        const run = opened(list, crawler);
        // A day passes with the list open, and LeetCode cannot be reached from then on
        vi.setSystemTime(Date.now() + DAY);
        offline = true;

        await typed(list, 'two');
        expect(transport).toHaveBeenCalledTimes(2);
        expect(list.items).toEqual([downloadingRow]);
        expect(list.busy).toBe(true);

        release();
        await settled();
        await settled();
        expect(labels(list)).toEqual(['0001. Two Sum']);
        expect(list.busy).toBe(false);
        // The day before's download, and the refresh's three tries of its first page (BACKLOG P1-7)
        expect(transport).toHaveBeenCalledTimes(4);
        expect(crawler.keepsProblemList()).toBe(false);

        // The next search, a moment on, is answered from the saved list at once: LeetCode is asked for nothing, and the row is gone
        // once it has answered
        await typed(list, 'sum');
        expect(transport).toHaveBeenCalledTimes(4);
        expect(labels(list)).toEqual(['0001. Two Sum']);
        expect(list.busy).toBe(false);

        // A minute on, a search tries LeetCode again, and is answered from the saved list again
        vi.setSystemTime(Date.now() + MINUTE);
        await typed(list, 'two');
        expect(transport).toHaveBeenCalledTimes(7);
        expect(labels(list)).toEqual(['0001. Two Sum']);
        expect(list.busy).toBe(false);

        list.escape();
        await run;
    });

    it('is named in README as the list shows it', async () => {
        const list = ownList();
        const asked: Asked[] = [];
        const run = opened(list, crawlerAskedBy(asked, () => false));
        await typed(list, '8');

        const readme = readFileSync(resolve(__dirname, '..', '..', '..', 'docs', 'REFERENCE.md'), 'utf8').replace(/\r\n/g, '\n');
        expect(readme).toContain(`\`${list.items.at(-1)?.label}\``);

        list.escape();
        await run;
    });

    // BACKLOG P2-368, a human's decision of 2026-12-03: the label is reworded so that it holds no word a search is likely to type — not
    // `list`, `problem` or `download`. The row is marked `alwaysShow`, and on VS Code's own list, once text is typed, VS Code lists the rows
    // that match it in an order of its own (BACKLOG P2-410): with `problem` and `list` in the label it listed the row above a favourite whose
    // line matched worse, and the keystroke after put the focus on it, where Enter closes the list on a row that is no problem. A label can
    // only be less likely to match, never unable to. What a search types is a problem's number or a title's words: no digit is in the label,
    // and no word of it is a word of a title of the five captured pages — the 500 problems of LeetCode's list the loop has offline. The
    // first word's two first letters are held too: read on VS Code's own list [2026-12-03, 1.149.0, the record of P2-368 in BACKLOG], the
    // letters typed matching a label from its first letter went above a favourite whose word began with them — `fe` over `Transaction
    // Fee` with a label `Fetching…` — where a word of the label's that began so stayed under it (`le`, `ca`, `co`). So no word of a
    // captured title begins with them. Where VS Code lists the row under the three words is the suite's reading (src/test/suite/pickProblem.test.ts)
    // BACKLOG P2-420: the label is read from the list — from the row the command makes while a search waits for a crawler that keeps no
    // list — and not from this file's constant `downloadingRow`, which the other specs hold to the row the command makes. So a label
    // changed in the command alone turns this spec red too: it stands on its own. A failure of it names the titles read — the five
    // captured pages', 500 of LeetCode's problems, the list the loop has offline (rule 9) — for a word of a title past them is not seen
    // here; widening them needs a human's capture of the rest of the list.
    it("holds no word a search is likely to type: not `list`, `problem` or `download`, no digit, and no word or word's start of a captured title — the five captured pages' 500", async () => {
        const list = ownList();
        const asked: Asked[] = [];
        const run = opened(list, crawlerAskedBy(asked, () => false));
        await typed(list, '8');
        // The search is asked and has not answered, and no favourite is kept: the row the command makes is the list's one row, its last
        expect(asked).toHaveLength(1);
        expect(list.items).toHaveLength(1);
        const row = list.items.at(-1);
        list.escape();
        await run;

        expect(row?.label, 'the row on the list has a label').toBeTypeOf('string');
        const label = row?.label.toLowerCase() ?? '';
        for (const word of ['list', 'problem', 'download']) {
            expect(label.includes(word), `"${word}" in the label`).toBe(false);
        }
        expect(label, 'the label holds no digit: a number typed does not match it').not.toMatch(/[0-9]/);

        // The titles the label's words are held against — the count held too, for the two checks and this spec's title say it in a failure
        expect(capturedTitles, "the titles read are the five captured pages' 500").toHaveLength(500);
        const titleWords = new Set(capturedTitles.flatMap((title) => title.toLowerCase().split(/[^a-z0-9']+/)));
        const read = "the titles read are the five captured pages' 500, and a word of a title past them is not seen";
        for (const word of label.split(' ')) {
            expect(titleWords.has(word), `"${word}" of the label is a word of a captured title: ${read}`).toBe(false);
        }
        const start = label.split(' ')[0].slice(0, 2);
        expect([...titleWords].filter((word) => word.startsWith(start)), `a word of a captured title begins with "${start}": ${read}`).toEqual([]);
        // The controls: the reading knows a title's word where there is one, and a word beginning with two letters where there is one —
        // `fetching` for a first word would have found `fee`
        expect(titleWords.has('list')).toBe(true);
        expect(titleWords.has('sum')).toBe(true);
        expect([...titleWords].filter((word) => word.startsWith('fe'))).toContain('fee');
    });
});

// BACKLOG P2-367. The crawler's word on the problem list — `keepsProblemList()`, read as a search is asked (BACKLOG P2-49) — was read inside the search's own
// `try`: a method that threw ended the search as a failed one, its message as the row of a failed search, and the answer — asked for already — was awaited by
// nothing, so a rejection of it was one nothing handled. Found in the review of P2-49, and out of reach of the real crawler, whose method reads memory and the
// store [read; `keptListToServe`, src/leetcodeCrawler.ts]. The word is read in a `try` of its own since: a crawler whose method throws is one that says nothing
// of the list, and the search's answer or failure reaches the list as it does for a crawler without the method — the first row of each table, the control.
// A rejection nothing handles is Node's to report, to every listener of `process`. Heard here through a listener of the spec's own, and asserted on:
// while that one is on, vitest's own reports none (GOTCHAS.md, the bullet on a listener a spec puts on `unhandledRejection`), so the spec says what it
// heard itself and the listener comes off in `finally` and in `afterEach` — were the assertion left out, a rejection nothing awaited would be green
describe('a crawler whose `keepsProblemList()` throws (BACKLOG P2-367)', () => {
    /**
     * What reached the listener the failure's spec puts on `process`: the rejection of the search's answer, were it awaited by nothing. The listener is
     * the describe's, so that `afterEach` takes it off too: in a spec that never settles — a timeout — the spec's own `finally` does not run, and left
     * on it would keep vitest from naming every rejection nothing handles after it (GOTCHAS.md, the bullet on a listener a spec puts on `unhandledRejection`)
     */
    let unhandled: unknown[] = [];
    const hear = (reason: unknown): void => { unhandled.push(reason); };

    beforeEach(() => {
        vi.useFakeTimers();
        unhandled = [];
    });

    afterEach(() => {
        process.off('unhandledRejection', hear);
        vi.useRealTimers();
    });

    /** The crawlers of the two tables: one that says nothing of the list, as a crawler without the method — the control —, and one whose method throws. */
    const crawlers: [string, (() => boolean) | undefined][] = [
        ['says nothing of the list', undefined],
        ['has a `keepsProblemList()` that throws', (): boolean => { throw new Error('the store is gone'); }],
    ];
    const unreachable = 'Could not reach LeetCode (Network Error). Check your internet connection, then try again.';

    it.each(crawlers)('gets the answer of a search in its rows, as for a crawler that %s', async (_, keeps) => {
        const list = ownList();
        const asked: Asked[] = [];
        const run = opened(list, crawlerAskedBy(asked, keeps));

        // No row meanwhile: neither the row that says a search waits for the problem list nor the row of a failed search with the thrown message
        await typed(list, '8');
        expect(asked).toHaveLength(1);
        expect(labels(list)).toEqual([]);
        expect(list.busy).toBe(true);

        asked[0].resolve([twoSum]);
        await settled();
        expect(labels(list)).toEqual(['0001. Two Sum']);
        expect(list.busy).toBe(false);

        list.escape();
        await run;
    });

    it.each(crawlers)('gets the failure of a search as the row of a failed search, the rejection handled, as for a crawler that %s', async (_, keeps) => {
        const list = ownList();
        const asked: Asked[] = [];
        process.on('unhandledRejection', hear);
        try {
            const run = opened(list, crawlerAskedBy(asked, keeps));
            await typed(list, '8');
            asked[0].reject(new LeetCodeError('network', unreachable));
            await settled();
            // Read first: before BACKLOG P2-367 the list had the thrown message as its failure row, and this was the rejection nothing awaited
            expect(unhandled).toEqual([]);
            // The search's own failure, not the method's message
            expect(list.items).toEqual([failureRowOf(unreachable)]);
            expect(list.busy).toBe(false);
            list.escape();
            await run;
        } finally {
            process.off('unhandledRejection', hear);
        }
    });
});

// BACKLOG P2-366. VS Code puts the focus on the first row it lists and scrolls back to the top whenever rows are set, so on its own list the row that
// says a search waits for the problem list took the focus off the row walked to when it came, and the answer took it when the row went — the suite's
// reading, on that list (src/test/suite/pickProblem.test.ts). The command now gives the focus back to the problem focused before, with the scroll kept,
// where the rows hold it: as a click on a star does (BACKLOG P1-6), which goes through the same way since, and keeps the scroll whatever is focused —
// the row clicked must not move under the pointer. The list here says where the focus is —
// the test sets it, and reads what the command set —; `keepScrollPosition` true before the rows and false after them is the scroll's being kept. The
// pause after a keystroke is the command's own default here, under the fake clock
describe('the focus and the scroll where the row comes and goes (BACKLOG P2-366)', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('the row comes: the problem focused is focused again among the rows made again, and the scroll was kept while they were set', async () => {
        const list = ownList();
        const asked: Asked[] = [];
        const run = opened(list, crawlerAskedBy(asked, () => false), storeOf([pascalsTriangle, twoSum]));

        // Walked to the second favourite; the keystroke makes no rows again
        list.activeItems = [list.items[1]];
        list.type('tw');
        // One millisecond short of the command's pause: the row is not there yet, and nothing touched the focus
        await vi.advanceTimersByTimeAsync(49);
        expect(labels(list)).toEqual(["0118. Pascal's Triangle", '0001. Two Sum']);
        expect(list.scrollKept).toEqual([]);

        await vi.advanceTimersByTimeAsync(1);
        expect(labels(list)).toEqual(["0118. Pascal's Triangle", '0001. Two Sum', downloadingRow.label]);
        // The focused row is Two Sum's, made again — the new row, not the one focused before —, and the scroll was kept across the setting
        expect(list.activeItems).toHaveLength(1);
        expect(list.activeItems[0]?.label).toBe('0001. Two Sum');
        expect(list.activeItems[0]).toBe(list.items[1]);
        expect(list.scrollKept).toEqual([true, false]);

        list.escape();
        await run;
    });

    it('the answer ends the wait: the problem focused is focused again among the rows of the answer, and the scroll was kept', async () => {
        const list = ownList();
        const asked: Asked[] = [];
        const run = opened(list, crawlerAskedBy(asked, () => false), storeOf([pascalsTriangle, twoSum]));

        list.activeItems = [list.items[1]];
        await typed(list, 'tw');
        expect(labels(list)).toEqual(["0118. Pascal's Triangle", '0001. Two Sum', downloadingRow.label]);

        // Walked to the first meanwhile. The answer's rows are the two favourites, each part in the search's order: Pascal's Triangle is its second now
        list.activeItems = [list.items[0]];
        asked[0].resolve([twoSum, pascalsTriangle]);
        await settled();
        expect(labels(list)).toEqual(['0001. Two Sum', "0118. Pascal's Triangle"]);
        expect(list.activeItems).toHaveLength(1);
        expect(list.activeItems[0]?.label).toBe("0118. Pascal's Triangle");
        expect(list.activeItems[0]).toBe(list.items[1]);
        // Kept twice: as the row came and as it went
        expect(list.scrollKept).toEqual([true, false, true, false]);

        list.escape();
        await run;
    });

    // The search that waited for nothing had no time to be walked through: its answer is as any search's — on VS Code's list the focus goes to
    // the first row
    it("a search that waited for nothing leaves the focus and the scroll to VS Code: its rows are set, and nothing else", async () => {
        const list = ownList();
        const asked: Asked[] = [];
        const run = opened(list, crawlerAskedBy(asked, () => true), storeOf([pascalsTriangle, twoSum]));

        list.activeItems = [list.items[1]];
        await typed(list, 'tw');
        expect(labels(list)).toEqual(["0118. Pascal's Triangle", '0001. Two Sum']);
        const focused = list.activeItems[0];
        expect(list.scrollKept).toEqual([]);

        // The answer sets the rows — the same problems, made again —, and the command gives the focus to none of them: the row focused before is
        // the one the test set still, an object the new rows do not hold
        asked[0].resolve([twoSum, pascalsTriangle]);
        await settled();
        expect(labels(list)).toEqual(['0001. Two Sum', "0118. Pascal's Triangle"]);
        expect(list.items).not.toContain(focused);
        expect(list.activeItems).toHaveLength(1);
        expect(list.activeItems[0]).toBe(focused);
        expect(list.scrollKept).toEqual([]);

        list.escape();
        await run;
    });

    it('an answer that holds not the problem focused leaves both to VS Code', async () => {
        const list = ownList();
        const asked: Asked[] = [];
        const run = opened(list, crawlerAskedBy(asked, () => false), storeOf([pascalsTriangle, twoSum]));

        list.activeItems = [list.items[1]];
        await typed(list, 'tw');
        const focused = list.activeItems[0];
        expect(list.scrollKept).toEqual([true, false]);

        // Pascal's Triangle alone: Two Sum's row goes, and with it the focus the command could keep
        asked[0].resolve([pascalsTriangle]);
        await settled();
        expect(labels(list)).toEqual(["0118. Pascal's Triangle"]);
        expect(list.items).not.toContain(focused);
        expect(list.activeItems).toHaveLength(1);
        expect(list.activeItems[0]).toBe(focused);
        // The row's coming alone
        expect(list.scrollKept).toEqual([true, false]);

        list.escape();
        await run;
    });

    it('the row itself focused — no problem —: the answer leaves both to VS Code', async () => {
        const list = ownList();
        const asked: Asked[] = [];
        const run = opened(list, crawlerAskedBy(asked, () => false));

        // No favourites: the row alone, and nothing focused as it comes
        await typed(list, '8');
        expect(list.items).toEqual([downloadingRow]);
        expect(list.scrollKept).toEqual([]);

        const onTheRow = list.items[0];
        list.activeItems = [onTheRow];
        asked[0].resolve([twoSum]);
        await settled();
        expect(labels(list)).toEqual(['0001. Two Sum']);
        // The command gave the focus to no row: the one the test set is focused still
        expect(list.activeItems).toHaveLength(1);
        expect(list.activeItems[0]).toBe(onTheRow);
        expect(list.scrollKept).toEqual([]);

        list.escape();
        await run;
    });

    it('the row goes with no answer — a newer search asked once the crawler keeps the list —: the problem focused is focused again, and the scroll was kept', async () => {
        const list = ownList();
        const asked: Asked[] = [];
        let keeps = false;
        const run = opened(list, crawlerAskedBy(asked, () => keeps), storeOf([pascalsTriangle, twoSum]));

        list.activeItems = [list.items[1]];
        await typed(list, '8');
        expect(labels(list)).toEqual(["0118. Pascal's Triangle", '0001. Two Sum', downloadingRow.label]);
        expect(list.scrollKept).toEqual([true, false]);

        // Walked to the first meanwhile
        list.activeItems = [list.items[0]];
        keeps = true;
        await typed(list, '84');
        expect(labels(list)).toEqual(["0118. Pascal's Triangle", '0001. Two Sum']);
        expect(list.activeItems).toHaveLength(1);
        expect(list.activeItems[0]?.label).toBe("0118. Pascal's Triangle");
        expect(list.activeItems[0]).toBe(list.items[0]);
        expect(list.scrollKept).toEqual([true, false, true, false]);

        list.escape();
        await run;
    });

    // A click on a star goes through the same way since (BACKLOG P1-6): the problem focused is focused again among the rows made again, with
    // the scroll kept — as the suite's two StarList specs hold it on a list of their own (src/test/suite/pickProblem.test.ts)
    it("a click on a star with a problem row focused: that problem's row made again is focused, and the scroll was kept", async () => {
        const list = ownList();
        const asked: Asked[] = [];
        const run = opened(list, crawlerAskedBy(asked, () => false), storeOf([twoSum]));

        await typed(list, 'two');
        expect(labels(list)).toEqual(['0001. Two Sum', downloadingRow.label]);
        list.activeItems = [list.items[0]];

        list.star('0001. Two Sum');
        await settled();
        expect(labels(list)).toEqual(['0001. Two Sum', downloadingRow.label]);
        expect(list.activeItems).toHaveLength(1);
        expect(list.activeItems[0]).toBe(list.items[0]);
        expect(list.items[0].buttons?.[0]?.tooltip).toBe('Add to favourites');
        // The click alone: no row was focused as the row came
        expect(list.scrollKept).toEqual([true, false]);

        list.escape();
        await run;
    });

    // A star's click keeps the scroll whatever is focused, as before BACKLOG P2-366: the row clicked must not move under the pointer (BACKLOG
    // P1-6). With the row itself focused — no problem —, the command gives the focus to no row: VS Code's first row has it
    it('a click on a star with no problem row focused: the rows are made again with the scroll kept, and the focus is left to VS Code', async () => {
        const list = ownList();
        const asked: Asked[] = [];
        const run = opened(list, crawlerAskedBy(asked, () => false), storeOf([pascalsTriangle, twoSum]));

        await typed(list, 'two');
        expect(labels(list)).toEqual(["0118. Pascal's Triangle", '0001. Two Sum', downloadingRow.label]);
        const onTheRow = list.items[2];
        list.activeItems = [onTheRow];

        list.star("0118. Pascal's Triangle");
        await settled();
        expect(labels(list)).toEqual(["0118. Pascal's Triangle", '0001. Two Sum', downloadingRow.label]);
        expect(list.items[0].buttons?.[0]?.tooltip).toBe('Add to favourites');
        // The scroll was kept while the rows were set, and the command gave the focus to no row — not to the row made again of the one focused
        expect(list.scrollKept).toEqual([true, false]);
        expect(list.items).not.toContain(onTheRow);
        expect(list.activeItems).toHaveLength(1);
        expect(list.activeItems[0]).toBe(onTheRow);

        list.escape();
        await run;
    });

    // The one place that makes the rows again and keeps nothing: a keystroke. VS Code puts the focus on the first row at every value change
    // (CLAUDE.md, Gotchas), and whether the command gives it back is a human's decision (BACKLOG P2-376)
    it("a keystroke that makes the rows again — the prefix typed away — keeps neither", async () => {
        const list = ownList();
        const asked: Asked[] = [];
        const run = opened(list, crawlerAskedBy(asked, () => true), storeOf([twoSum]));

        await typed(list, 'm: two');
        asked[0].resolve([twoSum]);
        await settled();
        expect(labels(list)).toEqual(['0001. Two Sum']);
        expect(list.items[0]?.alwaysShow).toBe(true);
        list.activeItems = [list.items[0]];

        // The rows are made again, unmarked (BACKLOG P2-295), in the turn of the keystroke: the command gives the focus to no new row — the test's
        // row is the one focused still, an object the new rows do not hold —, and the scroll was not asked for
        list.type('two');
        expect(labels(list)).toEqual(['0001. Two Sum']);
        expect(list.items[0]?.alwaysShow).toBeUndefined();
        expect(list.activeItems).toHaveLength(1);
        expect(list.activeItems[0]?.alwaysShow).toBe(true);
        expect(list.items).not.toContain(list.activeItems[0]);
        expect(list.scrollKept).toEqual([]);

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

// BACKLOG P2-424, a human's decision of 2026-12-03. The row of a failed search shows its cause on one line, which VS Code ends with an ellipsis where the cause is
// long — P2-22's record —, and once the list was closed nothing of the failure remained. So the label names Enter, and Enter on the row closes the list and shows
// the cause whole, through `showErrorMessage`: an error notification. VS Code's own list is the suite's; the default — VS Code's own — a case of defaultMessages.test.ts
describe('the row of a failed search (BACKLOG P2-424)', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    const unreachable = 'Could not reach LeetCode (Network Error). Check your internet connection, then try again.';

    /** Each message the command was asked for through `showErrorMessage`, with how many times the list was disposed by then. */
    type Shown = [disposed: number, message: string];

    /** A list of the spec's own with its error messages recorded, for a crawler that keeps the problem list as `keeps` says: each search waits for the test. */
    function openedRecording(keeps: () => boolean = () => true): { list: ProblemList & Use; asked: Asked[]; errors: Shown[]; run: Promise<unknown> } {
        const list = ownList();
        const asked: Asked[] = [];
        const errors: Shown[] = [];
        const run = pickProblem(crawlerAskedBy(asked, keeps), {
            createQuickPick: () => list,
            showErrorMessage: (message) => { errors.push([list.disposed, message]); },
        });
        return { list, asked, errors, run };
    }

    /** `openedRecording`, a search typed and failed with `rejection`: the row of the failure is on the list. */
    async function failed(rejection: unknown): Promise<ReturnType<typeof openedRecording>> {
        const opened = openedRecording();
        await typed(opened.list, 'tw');
        opened.asked[0].reject(rejection);
        await settled();
        return opened;
    }

    // A search the crawler fails with a typed error, and one it fails with a value that is no Error — the crawler never makes one, and the row reads either
    const failures = [
        ['a LeetCodeError', new LeetCodeError('network', unreachable), unreachable],
        ['a string that is no Error', 'LeetCode is down', 'LeetCode is down'],
    ] as const;

    it.each(failures)('names Enter in its label, with the cause under it: the search failed with %s', async (_, rejection, cause) => {
        const { list, errors, run } = await failed(rejection);
        expect(list.items).toEqual([failureRowOf(cause)]);
        expect(list.busy).toBe(false);
        // Nothing is shown as the search fails: the row alone says it (P0-9b)
        expect(errors).toEqual([]);

        list.escape();
        await run;
    });

    it.each(failures)('Enter on the row closes the list and shows the cause once, through `showErrorMessage`, the list disposed first: %s', async (_, rejection, cause) => {
        const { list, errors, run } = await failed(rejection);

        list.pick();
        await expect(run).resolves.toBeUndefined();
        expect(errors).toEqual([[1, cause]]);
        expect(list.disposed).toBe(1);
    });

    it('Enter on the row while a newer search is on its way shows the cause, and that search\'s answer reaches nothing', async () => {
        const { list, asked, errors, run } = await failed(new LeetCodeError('network', unreachable));

        // The crawler keeps the list, so no row of a wait comes: the row stays while the newer search is on its way (P0-9b), and Enter takes it
        await typed(list, 'two');
        expect(asked).toHaveLength(2);
        expect(list.busy).toBe(true);
        expect(list.items).toEqual([failureRowOf(unreachable)]);
        list.pick();
        await expect(run).resolves.toBeUndefined();
        expect(errors).toEqual([[1, unreachable]]);

        // The answer comes to a list that is gone
        asked[1].resolve([twoSum]);
        await settled();
        expect(list.items).toEqual([failureRowOf(unreachable)]);
        expect(errors).toEqual([[1, unreachable]]);
        expect(list.disposed).toBe(1);
    });

    // With the row focused and selected when Escape is pressed: this list focuses nothing and selects nothing until the test moves the focus or picks, and
    // [executed 2026-12-03] a mutant that resolved with the failure row selected at the hide — so the cause shown on Escape — was green in this spec while
    // nothing was. What VS Code's own list holds when it is hidden is the suite's to read, on its own QuickPick (`src/test/suite/pickProblem.test.ts`)
    it('Escape on the row closes the list and shows nothing', async () => {
        const { list, errors, run } = await failed(new LeetCodeError('network', unreachable));

        list.activeItems = list.items;
        list.selectedItems = list.items;
        list.escape();
        await expect(run).resolves.toBeUndefined();
        expect(errors).toEqual([]);
        expect(list.disposed).toBe(1);
    });

    // Not every row that is no problem: the row that says a search waits for the problem list (BACKLOG P2-49), Enter on which closes the list as this row does
    it('Enter on the row that says a search waits for the problem list closes the list and shows nothing', async () => {
        const { list, errors, run } = openedRecording(() => false);

        await typed(list, '8');
        expect(list.items).toEqual([downloadingRow]);
        list.pick();
        await expect(run).resolves.toBeUndefined();
        expect(errors).toEqual([]);
        expect(list.disposed).toBe(1);
    });

    // The row gone, a newer search having answered: nothing of its cause is left to show
    it('after a newer search replaced the row, Enter on a problem row picks it and shows nothing', async () => {
        const { list, asked, errors, run } = await failed(new LeetCodeError('network', unreachable));

        await typed(list, 'two');
        expect(asked).toHaveLength(2);
        asked[1].resolve([twoSum]);
        await settled();
        expect(labels(list)).toEqual(['0001. Two Sum']);

        list.pick();
        await expect(run).resolves.toEqual({ problemNumber: 1, problemName: 'Two Sum', titleSlug: 'two-sum' });
        expect(errors).toEqual([]);
    });

    // A cause of more lines than one — the longest of P2-22's record (BACKLOG P2-22, its (3)) —, and a second search failing after the first: nothing is
    // shown through either failure (P0-9b), and Enter shows the cause whole, its line breaks kept
    it('shows a cause of three lines whole on Enter, and nothing through a second failed search', async () => {
        const rejected = 'LeetCode rejected the query (HTTP 400) — the extension may need an update.\n'
            + 'LeetCode said: Cannot query field "frontendQuestionId" on type "QuestionNode".\n'
            + 'Did you mean "frontendPreviews", "canSeeQuestion", "questionId", "randomQuestionUrl" or "challengeQuestion"?';
        const { list, asked, errors, run } = await failed(new LeetCodeError('graphql', rejected));

        // Typed on, the next search failing too: still nothing
        await typed(list, 'two');
        expect(asked).toHaveLength(2);
        asked[1].reject(new LeetCodeError('graphql', rejected));
        await settled();
        expect(list.items).toEqual([failureRowOf(rejected)]);
        expect(errors).toEqual([]);

        list.pick();
        await expect(run).resolves.toBeUndefined();
        expect(errors).toEqual([[1, rejected]]);
    });

    // What a user reads: the label as README names it (its Troubleshooting)
    it('is named in README as the list shows it', async () => {
        const { list, run } = await failed(new LeetCodeError('network', unreachable));

        const readme = readFileSync(resolve(__dirname, '..', '..', '..', 'docs', 'REFERENCE.md'), 'utf8').replace(/\r\n/g, '\n');
        expect(readme).toContain(`\`${list.items[0]?.label}\``);

        list.escape();
        await run;
    });
});

// BACKLOG P2-23a. VS Code reads `$(name)` in the label, in the description and in the detail of a row of a list as a theme icon, and the name is gone
// from the text (CLAUDE.md, Gotchas). So the cause under the row of a failed search goes into its `detail` through `noIcons` (src/text/icons.ts), and
// LeetCode's title, difficulty and slug into the three lines of a problem row. What a pick and what Enter hand over is as it came: a notification reads
// no icon, and the fetch asks LeetCode for the problem by what the search returned. The function's own spec is src/test/unit/text/icons.test.ts

/** The zero-width space (U+200B) `noIcons` puts between a `$` and the `(` after it: by its code, for the Read listing shows it as nothing. */
const ZERO_WIDTH_SPACE = String.fromCharCode(0x200b);

describe('the cause of a failed search in its row (BACKLOG P2-23a)', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    // The three of the item's Done when, and two `$(` in one cause
    it.each(['$(error) x', '$(no-such-icon) x', '$(x', '$(one) and $(two)'])('the row shows the cause under it with its `$(` made harmless, and keeps the cause as it came for Enter: %s', async (foreign) => {
        const cause = `Could not reach LeetCode (${foreign}). Check your internet connection, then try again.`;
        const list = ownList();
        const asked: Asked[] = [];
        const errors: [disposed: number, message: string][] = [];
        const run = pickProblem(crawlerAskedBy(asked), {
            createQuickPick: () => list,
            showErrorMessage: (message) => { errors.push([list.disposed, message]); },
        });

        await typed(list, 'tw');
        asked[0].reject(new LeetCodeError('network', cause));
        await settled();
        const row = list.items[0];
        expect(list.items).toHaveLength(1);
        expect(row?.label).toBe(failureLabel);
        expect(row?.detail).toBe(cause.split('$(').join(`$${ZERO_WIDTH_SPACE}(`));
        expect(row?.detail?.includes('$(')).toBe(false);
        expect((row as { cause?: string } | undefined)?.cause).toBe(cause);

        list.pick();
        await expect(run).resolves.toBeUndefined();
        expect(errors).toEqual([[1, cause]]);
    });
});

describe('the label, the description and the detail of a problem row (BACKLOG P2-23a)', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('hold LeetCode\'s title, difficulty and slug with their `$(` made harmless; a pick hands over the three as the search returned them', async () => {
        const problem: ListedProblem = { questionId: '1', title: '$(error) Two Sum', titleSlug: '$(x-two-sum', difficulty: '$(m)edium', paidOnly: true };
        const list = ownList();
        const run = opened(list, { searchProblems: async () => [problem], fetchProblem: async () => { throw new Error('a problem was picked: none is fetched here'); } });

        await typed(list, 'two');
        expect(list.items).toEqual([{
            problemNumber: 1,
            problemName: '$(error) Two Sum',
            titleSlug: '$(x-two-sum',
            label: `0001. $${ZERO_WIDTH_SPACE}(error) Two Sum`,
            description: `Difficulty: $${ZERO_WIDTH_SPACE}(m)edium (Premium)`,
            detail: `$${ZERO_WIDTH_SPACE}(x-two-sum`,
        }]);

        list.pick();
        await expect(run).resolves.toEqual({ problemNumber: 1, problemName: '$(error) Two Sum', titleSlug: '$(x-two-sum' });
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

// BACKLOG P2-451, a human's decision of 2026-12-04. Since BACKLOG P2-48 a search typed once the kept list is a day old is answered from the list
// saved once LeetCode has failed to refresh it, and the favourites went on shown as they were kept — the title and the difficulty of the day
// they were starred, nothing of Premium — until a young list was kept again: offline for a morning, all morning. The crawler now hands out the
// list a failed download serves in LeetCode's place (`keptProblemList`, src/test/unit/leetcodeCrawler.network.test.ts), and the list shows the
// favourites by it: with what the list kept from before says of them now, as the rows of a search do (BACKLOG P2-122, P2-55). The real crawler
// over a page of the spec's own; what only VS Code's own list can show is the suite's (src/test/suite/pickProblem.test.ts)
describe('the favourites before anything is typed, once LeetCode cannot refresh the list kept from before (BACKLOG P2-451)', () => {
    // A day: a fetched list is kept for one (`PROBLEM_LIST_TTL` of the crawler). A minute: the pause after a failed download of the list
    // (`LIST_RETRY_PAUSE_MS`), past which a search asks LeetCode again (BACKLOG P2-450)
    const DAY = 24 * 60 * 60 * 1000;
    const MINUTE = 60 * 1000;

    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('are shown by the list saved from the failure on — its title, its difficulty and whether it is Premium-only — where before they were as they were kept', async () => {
        // LeetCode's answer to the problem-list query: two problems as the captured page of the problems 101 to 200 lists them. That it does
        // is stated first — its difficulty and its flag are held to the page —; the titles are written as LeetCode writes them
        const page = { data: { problemsetQuestionList: { total: 2, questions: [
            { frontendQuestionId: '167', title: 'Two Sum II - Input Array Is Sorted', titleSlug: 'two-sum-ii-input-array-is-sorted', difficulty: 'Medium', paidOnly: false },
            { frontendQuestionId: '170', title: 'Two Sum III - Data structure design', titleSlug: 'two-sum-iii-data-structure-design', difficulty: 'Easy', paidOnly: true },
        ] } } };
        for (const question of page.data.problemsetQuestionList.questions) {
            expect(question.difficulty, question.frontendQuestionId).toBe(capturedDifficulties.get(question.frontendQuestionId));
            expect(question.paidOnly, question.frontendQuestionId).toBe(capturedPaidOnly.get(question.frontendQuestionId));
        }
        let offline = false;
        let release: () => void = () => undefined;
        const gate = new Promise<void>((resolveGate) => { release = resolveGate; });
        const transport = vi.fn<Transport>(async () => {
            if (offline) {
                // The first try of the download waits for the spec; it fails, as the two after it do at once
                await gate;
                throw new Error('Network Error');
            }
            return page;
        });
        const crawler = new LeetCodeCrawler({ transport, wait: noWait });
        await crawler.fetchProblemList();
        // Starred on a day LeetCode wrote the first title in lower case and called it Hard: four fields, nothing of Premium. So a favourite
        // shown as kept differs from the list's row in all three — the title, the difficulty and the Premium mark
        const list = ownList();
        const run = opened(list, crawler, storeOf([
            { questionId: '167', title: 'Two Sum II - Input array is sorted', titleSlug: 'two-sum-ii-input-array-is-sorted', difficulty: 'Hard' },
            { questionId: '170', title: 'Two Sum III - Data structure design', titleSlug: 'two-sum-iii-data-structure-design', difficulty: 'Easy' },
        ]));
        const shown = (): (string | undefined)[] => list.items.map((row) => `${row.label} | ${row.description}`);
        /** A favourite's row as the list shows it before anything is typed: the description as `premium` makes it. */
        const rowOf = (id: string, title: string, difficulty: string, premium: boolean): string =>
            `${id.padStart(4, '0')}. ${title} | Difficulty: ${difficulty}${premium ? ' (Premium)' : ''}`;
        const byTheList = [
            rowOf('167', 'Two Sum II - Input Array Is Sorted', 'Medium', false),
            rowOf('170', 'Two Sum III - Data structure design', 'Easy', true),
        ];
        const asKept = [
            rowOf('167', 'Two Sum II - Input array is sorted', 'Hard', false),
            rowOf('170', 'Two Sum III - Data structure design', 'Easy', false),
        ];
        // While the list is young, LeetCode's own words for both
        expect(shown()).toEqual(byTheList);

        // A day passes, and LeetCode cannot be reached from then on. With nothing failed yet, the favourites are as they were kept
        vi.setSystemTime(Date.now() + DAY);
        offline = true;
        list.type('');
        expect(shown()).toEqual(asKept);

        // A search waits for the download, which fails, and is answered from the list saved: the list of the command goes on saying
        // that a search waits for LeetCode (BACKLOG P2-49)
        await typed(list, 'two');
        expect(labels(list)).toEqual(['0167. Two Sum II - Input array is sorted', '0170. Two Sum III - Data structure design', downloadingRow.label]);
        release();
        await settled();
        await settled();
        expect(labels(list)).toEqual(['0167. Two Sum II - Input Array Is Sorted', '0170. Two Sum III - Data structure design']);
        expect(crawler.keepsProblemList()).toBe(false);

        // The text cleared: the favourites by the list saved, no longer as they were kept
        list.type('');
        expect(shown()).toEqual(byTheList);

        // A minute on, past the pause after the failure (BACKLOG P2-450): still that list — and the asking is no request
        vi.setSystemTime(Date.now() + MINUTE);
        list.type('');
        expect(shown()).toEqual(byTheList);
        // The download of the day before, and the refresh's three tries of its first page (BACKLOG P1-7)
        expect(transport).toHaveBeenCalledTimes(4);

        list.escape();
        await run;
    });
});
