/**
 * The problem list on VS Code's own `globalState` (BACKLOG P0-10c): the crawler keeps the list it fetched there from
 * one activation to the next, and a crawler made later — as a later activation makes one — reads it back without
 * asking LeetCode. The store is the extension's own, the one `activate` hands its crawler. The transport never leaves
 * the machine: a LeetCode that lists 4,124 problems, as many as it listed on 2026-11-28, with titles and slugs of
 * the length of real ones. What VS Code takes to keep the list is logged, for BACKLOG to record.
 * Two crawlers over the one store stand for two windows (BACKLOG P2-57): what one refreshes, the other takes from the store.
 */
import * as assert from 'assert';
import { performance } from 'perf_hooks';
import * as vscode from 'vscode';
import { Transport } from '../../leetcodeApi';
import { LeetCodeCrawler } from '../../leetcodeCrawler';
import { globalState } from '../../extension';

const EXTENSION_ID = 'nas03.leetcode-problem-fetcher'; // <publisher>.<name> from package.json
/** The key the crawler keeps the list under (src/leetcodeCrawler.ts). */
const STORE_KEY = 'problemList';
const PROBLEM_COUNT = 4124;

/** Problems of LeetCode, for titles and slugs of their length; the list's problems take them in turn. */
const TITLES: [title: string, titleSlug: string][] = [
    ['Two Sum', 'two-sum'],
    ['Longest Substring Without Repeating Characters', 'longest-substring-without-repeating-characters'],
    ['Median of Two Sorted Arrays', 'median-of-two-sorted-arrays'],
    ['Regular Expression Matching', 'regular-expression-matching'],
    ['String to Integer (atoi)', 'string-to-integer-atoi'],
    ['Minimum Number of Coins to be Added', 'minimum-number-of-coins-to-be-added'],
    ['Longest Cycle in a Graph', 'longest-cycle-in-a-graph'],
    ['Number of Nodes in the Sub-Tree With the Same Label', 'number-of-nodes-in-the-sub-tree-with-the-same-label'],
];

/**
 * A transport that answers like LeetCode listing as many problems as `count` says — in pages of 100 —, and counts its
 * requests. `count` is asked at each request, so that a spec can make LeetCode's list grow.
 */
function leetCode(count: () => number = () => PROBLEM_COUNT): { transport: Transport; requests: () => number } {
    let requests = 0;
    return {
        requests: () => requests,
        transport: async (_query, variables) => {
            requests++;
            const { skip } = variables as { skip: number };
            const questions = Array.from({ length: Math.min(100, count() - skip) }, (_, index) => {
                const number = skip + index + 1;
                const [title, titleSlug] = TITLES[(number - 1) % TITLES.length];
                return { frontendQuestionId: String(number), title, titleSlug, difficulty: 'Medium', paidOnly: number % 7 === 0 };
            });
            return { data: { problemsetQuestionList: { total: count(), questions } } };
        },
    };
}

suite('the problem list on globalState (BACKLOG P0-10c)', () => {
    // Not left in the profile, whatever a test came to: a later run must find no list it did not fetch
    suiteTeardown(async () => {
        await globalState()?.update(STORE_KEY, undefined);
    });

    test('a fetched list is kept in globalState, and a later crawler reads it from there without asking LeetCode', async () => {
        await vscode.extensions.getExtension(EXTENSION_ID)?.activate();
        const store = globalState();
        assert.ok(store, 'the extension is active, so activate was given its globalState');
        await store.update(STORE_KEY, undefined);
        assert.strictEqual(store.get(STORE_KEY), undefined);

        const first = leetCode();
        const fetchStarted = performance.now();
        const fetched = await new LeetCodeCrawler({ transport: first.transport, listStore: store }).fetchProblemList();
        const fetchMs = performance.now() - fetchStarted;

        assert.strictEqual(first.requests(), 42);
        assert.strictEqual(fetched.length, PROBLEM_COUNT);
        // What VS Code holds for the crawler: the list, dated by this run
        const stored = store.get<{ fetchedAt: unknown; problems: unknown[] }>(STORE_KEY);
        assert.ok(stored);
        assert.strictEqual(typeof stored.fetchedAt, 'number');
        assert.ok(Math.abs((stored.fetchedAt as number) - Date.now()) < 60_000);
        assert.deepStrictEqual(stored.problems, fetched);

        const later = leetCode();
        const readStarted = performance.now();
        const read = await new LeetCodeCrawler({ transport: later.transport, listStore: store }).fetchProblemList();
        const readMs = performance.now() - readStarted;

        assert.strictEqual(later.requests(), 0);
        assert.deepStrictEqual(read, fetched);

        // What VS Code takes for the list itself: to keep it, and to hand it out. Written once more for the clock
        await store.update(STORE_KEY, undefined);
        const writeStarted = performance.now();
        await store.update(STORE_KEY, stored);
        const writeMs = performance.now() - writeStarted;
        const getStarted = performance.now();
        store.get(STORE_KEY);
        const getMs = performance.now() - getStarted;
        console.log(`[P0-10c] ${PROBLEM_COUNT} problems: ${JSON.stringify(stored).length} characters as JSON. globalState keeps them in ${writeMs.toFixed(1)} ms and hands them out in ${getMs.toFixed(2)} ms; the crawler fetched and kept them in ${fetchMs.toFixed(1)} ms and read them back in ${readMs.toFixed(1)} ms, LeetCode answering at once.`);
    });

    // BACKLOG P2-57. Two crawlers over the one store stand for two windows, each with a memory of its own: the first refreshes,
    // and the second, whose memory holds the list from before, takes the list the first stored — on the store VS Code gave the
    // extension — and searches over it, LeetCode asked for nothing. Not two windows: whether the extension host of one sees what
    // another stored is a check for a human, the suite opening one window alone (README says so)
    test('a crawler whose memory holds an older list than the store takes the store\'s, as a second window does after a refresh in the first', async () => {
        await vscode.extensions.getExtension(EXTENSION_ID)?.activate();
        const store = globalState();
        assert.ok(store, 'the extension is active, so activate was given its globalState');
        await store.update(STORE_KEY, undefined);

        let listed = PROBLEM_COUNT;
        const leetcode = leetCode(() => listed);
        const first = new LeetCodeCrawler({ transport: leetcode.transport, listStore: store });
        const second = new LeetCodeCrawler({ transport: leetcode.transport, listStore: store });
        /** When the store's list was fetched: after each fetch above, the list both windows keep. */
        const dated = () => (store.get(STORE_KEY) as { fetchedAt: number }).fetchedAt;
        await first.fetchProblemList();
        await second.fetchProblemList();
        const datedBefore = dated();
        // LeetCode's list grew since, and the first window refreshes: its list is dated after the one in the second window's
        // memory, which the clock tells apart by milliseconds
        await new Promise<void>(resolve => setTimeout(resolve, 5));
        listed = PROBLEM_COUNT + 1;
        await first.refreshProblemList();
        assert.ok(dated() > datedBefore, `the refreshed list is dated after the list the second window keeps (${dated()} after ${datedBefore}); if it is not, the clock was put back, and what follows does not read the crawler`);

        const asked = leetcode.requests();
        const tookStarted = performance.now();
        const found = await second.searchProblems(String(PROBLEM_COUNT + 1));
        const tookMs = performance.now() - tookStarted;
        const servedStarted = performance.now();
        await second.searchProblems('1', 10);
        const servedMs = performance.now() - servedStarted;

        assert.deepStrictEqual(found.map(problem => problem.questionId), [String(PROBLEM_COUNT + 1)]);
        assert.strictEqual(leetcode.requests(), asked);
        // What asking the store at every search costs, for BACKLOG to record: the search that took the store's list — handed out,
        // and every problem of it checked —, and one over the list in memory since, the store asked and checked again
        console.log(`[P2-57] ${PROBLEM_COUNT + 1} problems: a search took the store's list in ${tookMs.toFixed(2)} ms; the next, over the list in memory and the store asked again, ${servedMs.toFixed(2)} ms.`);
    });
});
