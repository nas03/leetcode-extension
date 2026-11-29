/**
 * The problem list on VS Code's own `globalState` (BACKLOG P0-10c): the crawler keeps the list it fetched there from
 * one activation to the next, and a crawler made later — as a later activation makes one — reads it back without
 * asking LeetCode. The store is the extension's own, the one `activate` hands its crawler. The transport never leaves
 * the machine: a LeetCode that lists 4,124 problems, as many as it listed on 2026-11-28, with titles and slugs of
 * the length of real ones. What VS Code takes to keep the list is logged, for BACKLOG to record.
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

/** A transport that answers like LeetCode listing `PROBLEM_COUNT` problems, in pages of 100, and counts its requests. */
function leetCode(): { transport: Transport; requests: () => number } {
    let requests = 0;
    return {
        requests: () => requests,
        transport: async (_query, variables) => {
            requests++;
            const { skip } = variables as { skip: number };
            const questions = Array.from({ length: Math.min(100, PROBLEM_COUNT - skip) }, (_, index) => {
                const number = skip + index + 1;
                const [title, titleSlug] = TITLES[(number - 1) % TITLES.length];
                return { frontendQuestionId: String(number), title, titleSlug, difficulty: 'Medium', paidOnly: number % 7 === 0 };
            });
            return { data: { problemsetQuestionList: { total: PROBLEM_COUNT, questions } } };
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
});
