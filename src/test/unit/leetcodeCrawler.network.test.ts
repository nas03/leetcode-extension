import axios from 'axios';
import * as fs from 'fs';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isTransient, LeetCodeError, retryAfterMsOf, retryDelayMs, Transport, transportError } from '../../leetcodeApi';
import { cacheTtlMinutesOf, LeetCodeCrawler, ListCancellation, LIST_RETRY_PAUSE_MS, PROBLEM_LIST_DEADLINE_MS, ProblemListStore, requestTimeoutSecondsOf } from '../../leetcodeCrawler';
import { htmlToText } from '../../text/html';
import { LANGUAGES } from '../../text/languages';
import { graphqlResponse, httpError, noWait, questionListFixture, RawQuestion, tooManyRequests, treeSnippet, twoSumQuestion } from './fixtures';

// Captured from LeetCode on 2026-11-28 and copied byte for byte out of the git-ignored `handoff/`:
//   handoff/repro/api-probe/responses/r07-details-paid-missing-ranges.json (HTTP 200)
//   handoff/repro/api-probe/responses/r10-daily.json (HTTP 400)
//   handoff/repro/text-pipeline/live/combine-two-tables.json
import paidOnlyResponse from './responses/r07-details-paid-missing-ranges.json';
import graphqlErrorsResponse from './responses/r10-daily.json';
import sqlProblemResponse from './responses/combine-two-tables.json';
// Captured by a human on 2026-11-30 (`.claude/loop/live-capture/capture.mjs`, unauthenticated, HTTP 200), byte for byte: answers to the
// problem query as the crawler sends it since P1-10a, `topicTags { name }` asked (BACKLOG P2-46)
import twoSumCapture from './responses/live-two-sum.json';
import lruCacheCapture from './responses/live-lru-cache.json';
import meetingRoomsCapture from './responses/live-meeting-rooms.json';
import secondHighestSalaryCapture from './responses/live-second-highest-salary.json';
import wordFrequencyCapture from './responses/live-word-frequency.json';
// Captured by a human, byte for byte: a page of LeetCode's problem list on 2026-11-30 (`.claude/loop/live-capture/capture.mjs`, the crawler's
// own query for the list, `limit: 100, skip: 100`, unauthenticated, HTTP 200; the problems 101 to 200) and four more on 2026-12-02 — all five as
// `capturedList.ts` reads them, from which the spec 'title query "sum"' takes the difficulties of the hand-written list below (BACKLOG P2-85, P2-298)
import { capturedDifficulties, capturedPaidOnly } from './capturedList';
// Captured by a human on 2026-11-30, byte for byte, by the same script and query: the page of the problems 101 to 200 — which
// `capturedList.ts` reads with four more pages — and the page past the end of the list, `skip: 4200`, which held `total` and no entry. The
// specs on them are in `fetchProblemList` (BACKLOG P2-47)
import capturedPastEndPage from './responses/live-list-page-past-end.json';
import capturedFullPage from './responses/live-list-page-skip100.json';

// axios is a CommonJS package consumed via a default import. Vitest replaces
// the module for every importer (including src/leetcodeApi.ts) and the
// factory must expose the same `default` shape the product code relies on.
vi.mock('axios', () => ({
  default: { post: vi.fn() },
}));

const post = vi.mocked(axios.post);
const GRAPHQL_URL = 'https://leetcode.com/graphql/';

/**
 * Opening of the 83 KB HTML page LeetCode sent for a malformed query, as HTTP 499
 * (handoff/repro/api-probe/responses/r13-malformed.txt: Django's "403 Forbidden — CSRF verification failed").
 */
const csrfPage = '<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta http-equiv="content-type" content="text/html; charset=utf-8">';

function questionListResponse(questions: RawQuestion[]) {
  return graphqlResponse({ problemsetQuestionList: { total: questions.length, questions } });
}

/**
 * First entry of the problem list LeetCode answered for `categorySlug: "", limit: 200, skip: 0,
 * filters: {}` — an excerpt, the capture is too large to copy
 * (handoff/repro/api-probe/responses/r03-list-200.json, HTTP 200). LeetCode sends more fields than
 * the extension reads, and the id as a string.
 */
const capturedListEntry = {
  acRate: 58.164140379075256,
  difficulty: 'Easy',
  freqBar: null,
  frontendQuestionId: '1',
  isFavor: false,
  paidOnly: false,
  status: null,
  title: 'Two Sum',
  titleSlug: 'two-sum',
  topicTags: [
    { name: 'Array', id: 'VG9waWNUYWdOb2RlOjU=', slug: 'array' },
    { name: 'Hash Table', id: 'VG9waWNUYWdOb2RlOjY=', slug: 'hash-table' },
  ],
  hasSolution: true,
  hasVideoSolution: true,
};

/** Problem number `n` as the list shows it. Every seventh problem is Premium-only, so the flag is not one value throughout. */
function listed(n: number): RawQuestion {
  return { frontendQuestionId: String(n), title: `Problem ${n}`, titleSlug: `problem-${n}`, difficulty: 'Easy', paidOnly: n % 7 === 0 };
}

/**
 * A fake LeetCode that lists `count` problems this way — the pages of its list, as the crawler asks for them: `total` on
 * every page, and the page from `skip` on, at most `limit` entries and never more than 100.
 */
function leetCodeListing(count: number): Transport {
  const questions = Array.from({ length: count }, (_, index) => listed(index + 1));
  return async (_query, variables) => {
    const { limit, skip } = variables as { limit: number; skip: number };
    return graphqlResponse({ problemsetQuestionList: { total: count, questions: questions.slice(skip, skip + Math.min(limit, 100)) } }).data;
  };
}

/**
 * Problems whose titles share a word, "sum", for a search by title (BACKLOG P0-10e): LeetCode's numbers and titles, written for
 * these specs and not captured. `paidOnly` is LeetCode's own too (BACKLOG P2-379): 170 Premium-only, so that both values occur. In
 * an order that is neither alphabetical nor by number, so that the order of a search is seen to be the search's. The difficulties
 * are LeetCode's own, all eight: the spec 'title query "sum"' holds each to the captured pages of the list for the page that holds it
 * (BACKLOG P2-85, P2-298), and the one after it holds the flags.
 */
const sumProblems: RawQuestion[] = [
  { frontendQuestionId: '112', title: 'Path Sum', titleSlug: 'path-sum', difficulty: 'Easy', paidOnly: false },
  { frontendQuestionId: '1', title: 'Two Sum', titleSlug: 'two-sum', difficulty: 'Easy', paidOnly: false },
  { frontendQuestionId: '170', title: 'Two Sum III - Data structure design', titleSlug: 'two-sum-iii-data-structure-design', difficulty: 'Easy', paidOnly: true },
  { frontendQuestionId: '167', title: 'Two Sum II - Input Array Is Sorted', titleSlug: 'two-sum-ii-input-array-is-sorted', difficulty: 'Medium', paidOnly: false },
  { frontendQuestionId: '15', title: '3Sum', titleSlug: '3sum', difficulty: 'Medium', paidOnly: false },
  { frontendQuestionId: '39', title: 'Combination Sum', titleSlug: 'combination-sum', difficulty: 'Medium', paidOnly: false },
  { frontendQuestionId: '16', title: '3Sum Closest', titleSlug: '3sum-closest', difficulty: 'Medium', paidOnly: false },
  { frontendQuestionId: '653', title: 'Two Sum IV - Input is a BST', titleSlug: 'two-sum-iv-input-is-a-bst', difficulty: 'Easy', paidOnly: false },
];

/** The `skip` of every request a `vi.fn<Transport>` got. */
function skipsOf(transport: { mock: { calls: unknown[][] } }): number[] {
  return transport.mock.calls.map(call => (call[1] as { skip: number }).skip);
}

/** Awaits a promise that must reject and returns what it was rejected with. */
async function rejectionOf(promise: Promise<unknown>): Promise<Error> {
  return promise.then(
    () => {
      throw new Error('expected the promise to reject, but it resolved');
    },
    (reason: unknown) => reason as Error,
  );
}

beforeEach(() => {
  post.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('fetchProblem', () => {
  it('requests the titleSlug, picks python3 and cleans the description', async () => {
    post.mockResolvedValue(graphqlResponse({ question: twoSumQuestion }));

    const problem = await new LeetCodeCrawler().fetchProblem(1, 'Two Sum', 'two-sum');

    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toBe(GRAPHQL_URL);
    const body = post.mock.calls[0][1] as { variables: { titleSlug: string } };
    expect(body.variables).toEqual({ titleSlug: 'two-sum' });
    expect((post.mock.calls[0][2] as { headers: Record<string, string> }).headers['Content-Type']).toBe('application/json');

    expect(problem).toEqual({
      title: 'Two Sum',
      difficulty: 'Easy',
      problemNumber: 1,
      description: expect.stringContaining("Given an array of integers 'nums'"),
      codeSnippet: twoSumQuestion.codeSnippets[1].code,
      topics: ['Array', 'Hash Table'],
      url: 'https://leetcode.com/problems/two-sum/',
      // The header is written above the description by default (BACKLOG P1-10b)
      showHeader: true,
      // Python3, the language asked for when none is (BACKLOG P1-1c; the specs of the language are at the end of this file)
      language: 'python3',
      // And the language asked for is said beside it, the same one here (BACKLOG P2-301)
      askedLanguage: 'python3',
      // The description both ways of `leetcode.keepExamples`, from this one answer (BACKLOG P2-293): the spec after the next
      descriptions: [expect.stringContaining('Example 1'), problem.description],
    });
    expect(problem.description).not.toContain('Example 1');
  });

  // BACKLOG P2-293. What tells the comments of an earlier fetch from a comment of the user's under them (`problemComments`): the description
  // both ways of the setting, from the one answer, whichever way this fetch went. Problem 175, whose examples end its description, and three of
  // whose lines end in a space with them kept (src/test/unit/text/comments.test.ts reads a document of it)
  it.each([true, false])('hands on the description both ways of leetcode.keepExamples from one answer, the setting %s', async (keepExamples) => {
    // The capture predates `topicTags`, which the query has asked for since BACKLOG P1-10a: none, as `sqlQuestion` below gives it
    const transport = vi.fn<Transport>().mockResolvedValue(graphqlResponse({ question: { ...sqlProblemResponse.data.question, topicTags: null } }).data);
    const crawler = new LeetCodeCrawler({ transport, keepExamples: () => keepExamples });

    const problem = await crawler.fetchProblem(175, 'Combine Two Tables', 'combine-two-tables', 'mysql');

    const content = sqlProblemResponse.data.question.content;
    const kept = htmlToText(content, { keepExamples: true });
    const removed = htmlToText(content, { keepExamples: false });
    // The premise: the two differ, and one is the other with more lines at its end
    expect(kept).not.toBe(removed);
    expect(kept.startsWith(removed)).toBe(true);
    expect(problem.descriptions).toEqual([kept, removed]);
    expect(problem.description).toBe(keepExamples ? kept : removed);
    // One request for both
    expect(transport).toHaveBeenCalledTimes(1);
  });

  // BACKLOG P1-10a. The topics and the URL are handed on with the problem; the header shows them since BACKLOG P1-10b
  it('asks LeetCode for the problem\'s topics', async () => {
    const transport = vi.fn<Transport>().mockResolvedValue(graphqlResponse({ question: twoSumQuestion }).data);

    await new LeetCodeCrawler({ transport }).fetchProblem(1, 'Two Sum', 'two-sum');

    // Each on a line of its own, so that a mistyped field (`topicTag`) cannot pass as part of another
    const query = transport.mock.calls[0][0];
    expect(query).toMatch(/^[ \t]+topicTags \{$/m);
    expect(query).toMatch(/^[ \t]+name$/m);
  });

  it('gives the URL by the slug the fetch asked LeetCode with', async () => {
    // The transport answers every slug with Two Sum: that LeetCode answers a slug at all is what makes the slug its own
    const transport = vi.fn<Transport>().mockResolvedValue(graphqlResponse({ question: twoSumQuestion }).data);
    const crawler = new LeetCodeCrawler({ transport });

    // LeetCode's own slug, not "pascal-s-triangle", the one its title would give
    const bySlug = await crawler.fetchProblem(118, "Pascal's Triangle", 'pascals-triangle');
    // With no slug given, the one the crawler makes of the name
    const byName = await crawler.fetchProblem(94, 'Binary Tree Inorder Traversal');

    expect(bySlug.url).toBe('https://leetcode.com/problems/pascals-triangle/');
    expect(byName.url).toBe('https://leetcode.com/problems/binary-tree-inorder-traversal/');
  });

  it.each([
    ['an empty list', []],
    ['null', null],
  ])('gives no topics for %s', async (_, topicTags) => {
    post.mockResolvedValue(graphqlResponse({ question: { ...twoSumQuestion, topicTags } }));

    const problem = await new LeetCodeCrawler().fetchProblem(1, 'Two Sum', 'two-sum');

    expect(problem.topics).toEqual([]);
  });

  it('gives the topics in LeetCode\'s order, not sorted', async () => {
    // An order no sort gives back: not alphabetical, not by length, and the reverse of neither. Two Sum's topics (the
    // first spec) are alphabetical already, so they cannot tell LeetCode's order from a sorted one
    const topicTags = [{ name: 'Depth-First Search' }, { name: 'Tree' }, { name: 'Binary Tree' }];
    post.mockResolvedValue(graphqlResponse({ question: { ...twoSumQuestion, topicTags } }));

    const problem = await new LeetCodeCrawler().fetchProblem(1, 'Two Sum', 'two-sum');

    expect(problem.topics).toEqual(['Depth-First Search', 'Tree', 'Binary Tree']);
  });

  // Reading such an answer would crash, or put "undefined" into the topics
  it.each([
    ['topics that are not a list', 'Array'],
    ['no `topicTags` field', undefined],
    ['a topic that is not an object', [null]],
    ['a topic without a name', [{ slug: 'array' }]],
    ['a topic whose name is not a string', [{ name: 7 }]],
  ])('rejects with a typed "blocked" error for an unexpected shape: %s', async (_, topicTags) => {
    post.mockResolvedValue(graphqlResponse({ question: { ...twoSumQuestion, topicTags } }));

    const error = await rejectionOf(new LeetCodeCrawler().fetchProblem(1, 'Two Sum', 'two-sum'));

    expect(error).toBeInstanceOf(LeetCodeError);
    expect(error).toMatchObject({
      kind: 'blocked',
      message: 'LeetCode\'s answer for "Two Sum" (1) has an unexpected shape — the extension may need an update.',
    });
  });

  // Read once the problem can be inserted: a Premium-only problem and one without a Python3 snippet keep their kinds. The two
  // captured answers are answers to a query that asked for no topics (their specs above)
  it('reports why a problem cannot be inserted before it reads the topics', async () => {
    post.mockResolvedValue(graphqlResponse({ question: { ...twoSumQuestion, topicTags: 'Array', codeSnippets: [] } }));

    await expect(new LeetCodeCrawler().fetchProblem(1, 'Two Sum', 'two-sum')).rejects.toMatchObject({ kind: 'no-snippet' });
  });

  it('caches nothing of an answer whose topics it cannot read', async () => {
    const transport = vi.fn<Transport>()
      .mockResolvedValueOnce(graphqlResponse({ question: { ...twoSumQuestion, topicTags: 'Array' } }).data)
      .mockResolvedValue(graphqlResponse({ question: twoSumQuestion }).data);
    const crawler = new LeetCodeCrawler({ transport });

    await expect(crawler.fetchProblem(1, 'Two Sum', 'two-sum')).rejects.toMatchObject({ kind: 'blocked' });
    const problem = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');

    // Asked for again: the answer that could not be read was not kept
    expect(transport).toHaveBeenCalledTimes(2);
    expect(problem.topics).toEqual(['Array', 'Hash Table']);
  });

  it('derives the slug from the name when no titleSlug is given', async () => {
    post.mockResolvedValue(graphqlResponse({ question: twoSumQuestion }));

    await new LeetCodeCrawler().fetchProblem(1, 'Two Sum');

    const body = post.mock.calls[0][1] as { variables: { titleSlug: string } };
    expect(body.variables.titleSlug).toBe('two-sum');
  });

  // BACKLOG P2-71. What only the uncommented starter meets, line for line. LeetCode's starter holds the class as a comment,
  // `# class TreeNode:`, which `toContain('class TreeNode:')` was satisfied by: this spec stayed green with `uncommentClassDefinitions`
  // never called, and two others alone went red
  it('uncomments class definitions in the returned snippet', async () => {
    post.mockResolvedValue(
      graphqlResponse({
        question: {
          questionId: '94',
          title: 'Binary Tree Inorder Traversal',
          difficulty: 'Easy',
          content: '<p>Given the root of a binary tree, return the inorder traversal of its nodes.</p>',
          codeSnippets: [{ lang: 'Python3', langSlug: 'python3', code: treeSnippet }],
          topicTags: [{ name: 'Tree' }, { name: 'Depth-First Search' }],
        },
      }),
    );

    const problem = await new LeetCodeCrawler().fetchProblem(94, 'Binary Tree Inorder Traversal', 'binary-tree-inorder-traversal');

    // The fixture's claim: LeetCode ships the class as a comment, so the table's second line, `class TreeNode:`, is not the
    // starter's `# class TreeNode:`
    expect(treeSnippet.split('\n')[1]).toBe('# class TreeNode:');
    // The starter as `uncommentClassDefinitions` writes it (src/test/unit/text/python.test.ts) and nothing else: the definition
    // comment kept, the class uncommented, the rest as LeetCode sent it — `leetcode.makeRunnable` is off, so no import and no
    // main block are added
    expect(problem.codeSnippet.split('\n')).toEqual([
      '# Definition for a binary tree node.',
      'class TreeNode:',
      '    def __init__(self, val=0, left=None, right=None):',
      '        self.val = val',
      '        self.left = left',
      '        self.right = right',
      'class Solution:',
      '    def inorderTraversal(self, root: Optional[TreeNode]) -> List[int]:',
      '        ',
    ]);
    expect(problem.problemNumber).toBe(94);
  });

  it('rejects with a typed "not found" error when the question is null', async () => {
    post.mockResolvedValue(graphqlResponse({ question: null }));

    await expect(new LeetCodeCrawler().fetchProblem(1, 'Two Sum', 'two-sum')).rejects.toMatchObject({
      kind: 'not-found',
      message: 'LeetCode has no problem "Two Sum" (1). It may have been removed or renamed.',
    });
  });

  it('rejects with a typed "paid-only" error instead of "not found" (captured response, problem 163)', async () => {
    // LeetCode answers HTTP 200 with `content: null, codeSnippets: null` for a Premium-only problem.
    post.mockResolvedValue({ data: paidOnlyResponse });

    await expect(new LeetCodeCrawler().fetchProblem(163, 'Missing Ranges', 'missing-ranges')).rejects.toMatchObject({
      kind: 'paid-only',
      message: '"Missing Ranges" (163) is a LeetCode Premium problem: its description is only available to subscribers.',
    });
  });

  // Python3's message is the other languages' since BACKLOG P1-1d, when `LeetCode: Fetch Problem` began to ask for the language its
  // setting and the file choose: it says how to ask for one LeetCode offers, and no longer that this extension inserts Python3 only
  it('rejects with a typed "no snippet" error when there is no python3 snippet', async () => {
    post.mockResolvedValue(graphqlResponse({ question: { ...twoSumQuestion, codeSnippets: [] } }));

    await expect(new LeetCodeCrawler().fetchProblem(1, 'Two Sum', 'two-sum')).rejects.toMatchObject({
      kind: 'no-snippet',
      message: '"Two Sum" (1) has no Python3 starter code on LeetCode. LeetCode offers it in no language this extension supports.',
    });
  });

  // BACKLOG P2-60. Up to it this read the message of `no-snippet` on the capture: LeetCode offers problem 175 in no Python3 and in Pandas —
  // which shares Python3's file (`.py`) and is the one language of it that LeetCode offers. A Python file asks for Python3 (`auto`) and
  // holds Pandas' starter, so Pandas is what the problem is written in
  it('fetches the captured SQL problem 175 in Pandas when it is asked for in Python3: the one language sharing Python3\'s file that LeetCode offers', async () => {
    // The capture predates `topicTags`, which the query asks for since BACKLOG P1-10a: an answer without it cannot be inserted
    post.mockResolvedValue(graphqlResponse({ question: { ...sqlProblemResponse.data.question, topicTags: null } }));
    const pandas = sqlProblemResponse.data.question.codeSnippets.find(snippet => snippet.langSlug === 'pythondata');

    const problem = await new LeetCodeCrawler().fetchProblem(175, 'Combine Two Tables', 'combine-two-tables');

    // The fixture's claim: the capture holds Pandas' starter, the one that imports pandas
    expect(pandas?.code).toContain('import pandas as pd');
    expect(problem).toMatchObject({ language: 'pythondata', codeSnippet: pandas?.code });
    // BACKLOG P2-301. The problem says which language was asked for beside the one it is written in: what a command's message reads to say
    // that the problem came in another
    expect(problem).toMatchObject({ askedLanguage: 'python3' });
  });

  // BACKLOG P2-301. Asked for in Pandas, the same problem is written in Pandas — the same capture, field for field — and the two languages
  // are one: nothing is to be said of another
  it('says the language asked for beside the one written in: both Pandas, for the captured problem 175 asked for in Pandas', async () => {
    post.mockResolvedValue(graphqlResponse({ question: { ...sqlProblemResponse.data.question, topicTags: null } }));

    const problem = await new LeetCodeCrawler().fetchProblem(175, 'Combine Two Tables', 'combine-two-tables', 'pythondata');

    expect(problem).toMatchObject({ language: 'pythondata', askedLanguage: 'pythondata' });
  });

  // Python3's message with languages to ask for: a problem LeetCode offers in a language that shares no file with Python3
  it('lists the languages LeetCode does offer for a problem without python3, none of them sharing Python3\'s file', async () => {
    post.mockResolvedValue(graphqlResponse({ question: { ...twoSumQuestion, codeSnippets: [{ lang: 'MySQL', langSlug: 'mysql', code: '# Write your MySQL query statement below\n' }] } }));

    await expect(new LeetCodeCrawler().fetchProblem(1, 'Two Sum', 'two-sum')).rejects.toMatchObject({
      kind: 'no-snippet',
      message: '"Two Sum" (1) has no Python3 starter code on LeetCode (it offers: MySQL). Set "leetcode.language" to one of those this extension supports: mysql.',
    });
  });

  // Which message a kind carries is pinned by leetcodeApi.test.ts. Here only the class matters:
  // a failed request must reject as a typed error and keep the request error as `cause`
  it.each([
    ['a network failure', new Error('Network Error'), 'network'],
    ['a timeout', Object.assign(new Error('timeout exceeded'), { code: 'ECONNABORTED' }), 'timeout'],
    ['HTTP 404', httpError(404), 'blocked'],
    ['HTTP 429', httpError(429), 'rate-limited'],
    ['an HTML page with HTTP 499', httpError(499, csrfPage), 'blocked'],
    ['HTTP 400 with GraphQL `errors` (captured body)', httpError(400, graphqlErrorsResponse), 'graphql'],
  ])('rejects with a typed error for %s and keeps the request error as `cause`', async (_, rejection, kind) => {
    post.mockRejectedValue(rejection);

    const error = await rejectionOf(new LeetCodeCrawler({ wait: noWait }).fetchProblem(1, 'Two Sum', 'two-sum'));

    expect(error).toBeInstanceOf(LeetCodeError);
    expect(error).toMatchObject({ kind });
    expect(error.cause).toBe(rejection);
  });

  it('reports GraphQL `errors` served with HTTP 200 (captured body) instead of "not found"', async () => {
    post.mockResolvedValue({ data: graphqlErrorsResponse });

    await expect(new LeetCodeCrawler().fetchProblem(1, 'Two Sum', 'two-sum')).rejects.toMatchObject({
      kind: 'graphql',
      message: expect.stringContaining('LeetCode rejected the query — the extension may need an update.'),
    });
  });

  it.each([
    ['an HTML page', csrfPage],
    ['no data', {}],
  ])('reports %s served with HTTP 200 as a blocked response', async (_, body) => {
    post.mockResolvedValue({ data: body });

    await expect(new LeetCodeCrawler().fetchProblem(1, 'Two Sum', 'two-sum')).rejects.toMatchObject({
      kind: 'blocked',
    });
  });

  it('does not retry with a name-derived slug when the given slug returns nothing', async () => {
    post.mockResolvedValue(graphqlResponse({ question: null }));

    await expect(new LeetCodeCrawler().fetchProblem(118, "Pascal's Triangle", 'pascals-triangle')).rejects.toMatchObject({
      kind: 'not-found',
    });
    expect(post).toHaveBeenCalledTimes(1);
  });

  // Reading such an answer used to crash (`[null]` is not a snippet) or insert "undefined" into the file
  it.each([
    ['no description', { content: undefined }],
    ['no title', { title: undefined }],
    ['a snippet list that is not a list', { codeSnippets: {} }],
    ['a snippet that is not an object', { codeSnippets: [null] }],
    ['a snippet without code', { codeSnippets: [{ lang: 'Python3', langSlug: 'python3' }] }],
  ])('rejects with a typed "blocked" error for an unexpected shape: %s', async (_, override) => {
    post.mockResolvedValue(graphqlResponse({ question: { ...twoSumQuestion, ...override } }));

    const error = await rejectionOf(new LeetCodeCrawler().fetchProblem(1, 'Two Sum', 'two-sum'));

    expect(error).toBeInstanceOf(LeetCodeError);
    expect(error).toMatchObject({
      kind: 'blocked',
      message: 'LeetCode\'s answer for "Two Sum" (1) has an unexpected shape — the extension may need an update.',
    });
  });

  it('sends its request through an injected transport instead of axios', async () => {
    const transport = vi.fn<Transport>().mockResolvedValue(graphqlResponse({ question: twoSumQuestion }).data);

    const problem = await new LeetCodeCrawler({ transport }).fetchProblem(1, 'Two Sum', 'two-sum');

    expect(post).not.toHaveBeenCalled();
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport.mock.calls[0][1]).toEqual({ titleSlug: 'two-sum' });
    expect(problem.title).toBe('Two Sum');
  });

  it('serves a repeated fetch from cache without touching the network', async () => {
    post.mockResolvedValue(graphqlResponse({ question: twoSumQuestion }));
    const crawler = new LeetCodeCrawler();

    const first = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
    const second = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');

    expect(post).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);

    crawler.clearCache();
    await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
    expect(post).toHaveBeenCalledTimes(2);
  });
});

describe('searchProblems', () => {
  // BACKLOG P0-10d, P0-10e. Every form of the query is answered from the problem list, which `fetchProblemList` keeps for a day
  // (P0-10b, P0-10c): a number alone since P0-10d, a title and "number. title" since P0-10e. A number alone used to be answered from
  // windows of that list — 200 asked, 100 answered — placed by the number's value: 2 to 4 requests per search, and none that reached
  // the ids above 4000 for a prefix like "41". The other two forms asked LeetCode's `searchKeywords` for every query (further down)
  it('numeric query "8": takes the problem list and returns only ids starting with 8, ascending', async () => {
    post.mockResolvedValue(questionListResponse(questionListFixture));

    const results = await new LeetCodeCrawler().searchProblems('8', 10);

    // The list's page as `fetchProblemList` asks for it, not a window placed for the prefix. The fixture holds seven problems: one page
    expect(post).toHaveBeenCalledTimes(1);
    expect((post.mock.calls[0][1] as { variables: Record<string, unknown> }).variables).toEqual({ categorySlug: '', limit: 100, skip: 0, filters: {} });
    // The list's entries as they are, with `paidOnly`. The fixture holds 86 before 800 and 85 after it
    expect(results).toEqual([
      { questionId: '8', title: 'String to Integer (atoi)', titleSlug: 'string-to-integer-atoi', difficulty: 'Medium', paidOnly: false },
      { questionId: '80', title: 'Remove Duplicates from Sorted Array II', titleSlug: 'remove-duplicates-from-sorted-array-ii', difficulty: 'Medium', paidOnly: false },
      { questionId: '85', title: 'Maximal Rectangle', titleSlug: 'maximal-rectangle', difficulty: 'Hard', paidOnly: false },
      { questionId: '86', title: 'Partition List', titleSlug: 'partition-list', difficulty: 'Medium', paidOnly: false },
      { questionId: '800', title: 'Similar RGB Color', titleSlug: 'similar-rgb-color', difficulty: 'Easy', paidOnly: true },
    ]);
  });

  it('numeric query honours the limit', async () => {
    post.mockResolvedValue(questionListResponse(questionListFixture));

    const results = await new LeetCodeCrawler().searchProblems('8', 2);

    expect(results.map(r => r.questionId)).toEqual(['8', '80']);
  });

  // BACKLOG P2-120. The favourites' slugs the list hands over come first, before the limit: Similar RGB Color is the fifth match of "8"
  it('lists the matches among the slugs it is given first, before the limit', async () => {
    post.mockResolvedValue(questionListResponse(questionListFixture));

    const results = await new LeetCodeCrawler().searchProblems('8', 2, new Set(['similar-rgb-color']));

    expect(results.map(r => r.questionId)).toEqual(['800', '8']);
  });

  // BACKLOG P1-3. A difficulty prefix is one more form of the query, read by the search over the list as every form is: the list's page
  // is still the only request, and the prefix is sent as no keyword and no filter
  it('a difficulty prefix ("h:") is answered from the list: its problems of that difficulty alone, and the list\'s page is the only request', async () => {
    post.mockResolvedValue(questionListResponse(questionListFixture));

    // BACKLOG P2-298. `questionListFixture` (`src/test/unit/fixtures.ts`) is written by hand too: its difficulties are LeetCode's own, held
    // here to the captured pages of the list for every problem of it that they hold — all seven: 800 on the page of the problems 701 to 800,
    // the rest on that of 1 to 100 —, as 'title query "sum"' holds its list. Which they are is stated first (sorted: the fixture is in no
    // order of its own)
    const onThePages = questionListFixture.filter(problem => capturedDifficulties.has(problem.frontendQuestionId));
    expect(onThePages.map(problem => problem.frontendQuestionId).sort()).toEqual(['1', '4', '8', '80', '800', '85', '86']);
    for (const problem of onThePages) {
      expect(problem.difficulty, problem.frontendQuestionId).toBe(capturedDifficulties.get(problem.frontendQuestionId));
    }

    // The fixture holds two Hard problems (4, 85) and three Medium ones whose id starts with 8 (8, 80, 86); 85 is Hard
    expect((await new LeetCodeCrawler().searchProblems('h:', 10)).map(r => r.questionId)).toEqual(['4', '85']);
    expect((await new LeetCodeCrawler().searchProblems('m: 8', 10)).map(r => r.questionId)).toEqual(['8', '80', '86']);

    // One page a search: the list's, as `fetchProblemList` asks for it
    expect(post).toHaveBeenCalledTimes(2);
    for (const call of post.mock.calls) {
      expect((call[1] as { variables: Record<string, unknown> }).variables).toEqual({ categorySlug: '', limit: 100, skip: 0, filters: {} });
    }
  });

  // BACKLOG P2-379. `questionListFixture`'s flags of Premium-only are LeetCode's own too, all seven, held to the captured pages as its difficulties
  // are in the spec above. Which the pages give Premium-only is stated first, so that the reading is of some and not of none: 800 — the list had
  // it free until that item, where the page of the problems 701 to 800 says Premium-only
  it("the fixture's flags of Premium-only are LeetCode's own: every problem the captured pages hold has the flag they give it", () => {
    const onThePages = questionListFixture.filter(problem => capturedPaidOnly.has(problem.frontendQuestionId));
    expect(onThePages.map(problem => problem.frontendQuestionId).sort()).toEqual(['1', '4', '8', '80', '800', '85', '86']);
    expect(onThePages.filter(problem => capturedPaidOnly.get(problem.frontendQuestionId)).map(problem => problem.frontendQuestionId)).toEqual(['800']);
    for (const problem of onThePages) {
      expect(problem.paidOnly, problem.frontendQuestionId).toBe(capturedPaidOnly.get(problem.frontendQuestionId));
    }
  });

  it('numeric query "41": downloads the whole list, and finds the problems above 4000, which no window asked for', async () => {
    const transport = vi.fn<Transport>(leetCodeListing(4124));

    const results = await new LeetCodeCrawler({ transport }).searchProblems('41', 20);

    expect(transport.mock.calls.map(call => call[1])).toEqual(
      Array.from({ length: 42 }, (_, page) => ({ categorySlug: '', limit: 100, skip: page * 100, filters: {} })),
    );
    // Of the 36 problems whose id starts with 41 — 41, 410 to 419 and 4100 to 4124 —, the lowest twenty. The old windows
    // stopped at 4000: their last asked for 200 entries from the 391st on and was answered 100 — the 490th at most
    expect(results.map(r => r.questionId)).toEqual([
      '41', '410', '411', '412', '413', '414', '415', '416', '417', '418', '419',
      '4100', '4101', '4102', '4103', '4104', '4105', '4106', '4107', '4108',
    ]);
    // An entry as the list says it: every seventh problem of this list is Premium-only
    expect(results[4]).toEqual({ questionId: '413', title: 'Problem 413', titleSlug: 'problem-413', difficulty: 'Easy', paidOnly: true });
  });

  it('downloads the list once: a number search repeated, and one for another number, ask LeetCode for nothing more', async () => {
    const transport = vi.fn<Transport>(leetCodeListing(250));
    const crawler = new LeetCodeCrawler({ transport });

    await crawler.searchProblems('8', 10);
    await crawler.searchProblems('8', 10);
    const others = await crawler.searchProblems('12', 10);

    // The list's three pages, for the first search alone: the other two are answered by the list kept
    expect(skipsOf(transport)).toEqual([0, 100, 200]);
    expect(others.map(r => r.questionId)).toEqual(['12', '120', '121', '122', '123', '124', '125', '126', '127', '128']);
  });

  // The search hands out entries of the list, which is kept for a day: they must be copies, or a caller would change what
  // every later search is answered from
  it('the entries a number search resolves with are the caller\'s own: what the caller changes is in no later search', async () => {
    const transport = vi.fn<Transport>(leetCodeListing(250));
    const crawler = new LeetCodeCrawler({ transport });

    const results = await crawler.searchProblems('80', 10);
    results[0].title = 'Changed';

    // 80 is among the problems both searches list
    const later = await crawler.searchProblems('8', 10);
    expect(later.map(r => r.questionId)).toContain('80');
    expect(later.find(problem => problem.questionId === '80')?.title).toBe('Problem 80');
  });

  // Which message a kind carries is pinned by leetcodeApi.test.ts. Here only the class matters:
  // a number search must reject as a typed error — the error of the list it could not take — and keep the request error as `cause`
  it.each([
    ['a network failure', new Error('Network Error'), 'network', 3],
    ['a timeout', Object.assign(new Error('timeout exceeded'), { code: 'ECONNABORTED' }), 'timeout', 3],
    ['HTTP 429', httpError(429), 'rate-limited', 3],
    ['an HTML page with HTTP 499', httpError(499, csrfPage), 'blocked', 1],
    ['HTTP 400 with GraphQL `errors` (captured body)', httpError(400, graphqlErrorsResponse), 'graphql', 1],
  ])('a number search rejects with a typed error for %s and keeps the request error as `cause`', async (_, rejection, kind, tries) => {
    post.mockRejectedValue(rejection);

    const error = await rejectionOf(new LeetCodeCrawler({ wait: noWait }).searchProblems('8', 10));

    expect(error).toBeInstanceOf(LeetCodeError);
    expect(error).toMatchObject({ kind });
    expect(error.cause).toBe(rejection);
    // The list's first page is the request that fails — tried three times when the failure may pass (BACKLOG P1-7), else
    // once: no page after it is asked for
    expect(post).toHaveBeenCalledTimes(tries);
    expect(post.mock.calls.every((call) => (call[1] as { variables: { skip: number } }).variables.skip === 0)).toBe(true);
  });

  // The list is whole or there is none (BACKLOG P0-10c): a number search reports an unusable list as its own error, by the
  // list's message — one row for each of the three a `blocked` answer about the list's shape or size can carry
  it.each([
    ['no list', null, 'LeetCode did not return the problem list. Try again in a few minutes.'],
    [
      'an entry that does not say whether the problem is Premium-only',
      { total: 1, questions: [{ frontendQuestionId: '8', title: 'String to Integer (atoi)', titleSlug: 'string-to-integer-atoi', difficulty: 'Medium' }] },
      "LeetCode's answer to the problem list has an unexpected shape — the extension may need an update.",
    ],
    [
      'a count above 10,000 problems',
      { total: 10001, questions: [] },
      'LeetCode says it lists 10001 problems, more than the 10000 this version of the extension can read. The extension may need an update.',
    ],
  ])('a number search rejects with a typed "blocked" error when LeetCode\'s list is of another shape: %s', async (_, list, message) => {
    post.mockResolvedValue(graphqlResponse({ problemsetQuestionList: list }));

    const error = await rejectionOf(new LeetCodeCrawler().searchProblems('8', 10));

    expect(error).toBeInstanceOf(LeetCodeError);
    expect(error).toMatchObject({ kind: 'blocked', message });
    expect(post).toHaveBeenCalledTimes(1);
  });

  // BACKLOG P0-10e. A title search used to send LeetCode `searchKeywords` with the query and to list what LeetCode answered for the
  // words of the title. It takes the problem list now, as a number alone does (above), and matches the text against the titles itself
  it('title query "sum": takes the problem list, and lists the problems whose title contains the text, lowest number first', async () => {
    // BACKLOG P2-85. The list is written by hand, so its difficulties are held to LeetCode's for every problem of it that a captured page of
    // the list holds, as `src/test/unit/search/local.test.ts` does for its own list. 170 is Easy on the page of the problems 101 to 200; the
    // list said Medium until that item. Which problems these are is stated first, so that the reading is of some and not of none (sorted: the
    // list is in no order of its own). BACKLOG P2-298: three on that page — 112, 167 and 170 —, and since four more pages were captured, all
    // eight: 1, 15, 16 and 39 on that of the problems 1 to 100, 653 on that of 601 to 700
    const onThePages = sumProblems.filter(problem => capturedDifficulties.has(problem.frontendQuestionId));
    expect(onThePages.map(problem => problem.frontendQuestionId).sort()).toEqual(['1', '112', '15', '16', '167', '170', '39', '653']);
    for (const problem of onThePages) {
      expect(problem.difficulty, problem.frontendQuestionId).toBe(capturedDifficulties.get(problem.frontendQuestionId));
    }

    post.mockResolvedValue(questionListResponse(sumProblems));

    const results = await new LeetCodeCrawler().searchProblems('sum', 10);

    // One request: the list's page, as `fetchProblemList` asks for it, with no keywords. The fixture holds eight problems: one page
    expect(post).toHaveBeenCalledTimes(1);
    expect((post.mock.calls[0][1] as { variables: Record<string, unknown> }).variables).toEqual({ categorySlug: '', limit: 100, skip: 0, filters: {} });
    // Every problem whose title contains "sum", whatever the case — all eight —, lowest number first: an order the fixture has not.
    // Each as the list says it, `paidOnly` included, which the remote search stripped
    expect(results).toEqual([
      { questionId: '1', title: 'Two Sum', titleSlug: 'two-sum', difficulty: 'Easy', paidOnly: false },
      { questionId: '15', title: '3Sum', titleSlug: '3sum', difficulty: 'Medium', paidOnly: false },
      { questionId: '16', title: '3Sum Closest', titleSlug: '3sum-closest', difficulty: 'Medium', paidOnly: false },
      { questionId: '39', title: 'Combination Sum', titleSlug: 'combination-sum', difficulty: 'Medium', paidOnly: false },
      { questionId: '112', title: 'Path Sum', titleSlug: 'path-sum', difficulty: 'Easy', paidOnly: false },
      { questionId: '167', title: 'Two Sum II - Input Array Is Sorted', titleSlug: 'two-sum-ii-input-array-is-sorted', difficulty: 'Medium', paidOnly: false },
      { questionId: '170', title: 'Two Sum III - Data structure design', titleSlug: 'two-sum-iii-data-structure-design', difficulty: 'Easy', paidOnly: true },
      { questionId: '653', title: 'Two Sum IV - Input is a BST', titleSlug: 'two-sum-iv-input-is-a-bst', difficulty: 'Easy', paidOnly: false },
    ]);
  });

  // BACKLOG P2-379. The same eight for whether LeetCode makes the problem Premium-only: the list's flags are LeetCode's own too, held to the captured
  // pages as its difficulties are in the spec above. Which the pages give Premium-only is stated first, so that the reading is of some and not of none
  it("the flags of Premium-only of the eight of 'title query \"sum\"' are LeetCode's own: every problem the captured pages hold has the flag they give it", () => {
    const onThePages = sumProblems.filter(problem => capturedPaidOnly.has(problem.frontendQuestionId));
    expect(onThePages.map(problem => problem.frontendQuestionId).sort()).toEqual(['1', '112', '15', '16', '167', '170', '39', '653']);
    expect(onThePages.filter(problem => capturedPaidOnly.get(problem.frontendQuestionId)).map(problem => problem.frontendQuestionId)).toEqual(['170']);
    for (const problem of onThePages) {
      expect(problem.paidOnly, problem.frontendQuestionId).toBe(capturedPaidOnly.get(problem.frontendQuestionId));
    }
  });

  it('a title is matched whatever the case and by its words in the order typed, and at most `limit` problems are listed', async () => {
    post.mockResolvedValue(questionListResponse(sumProblems));
    const crawler = new LeetCodeCrawler();

    const upper = await crawler.searchProblems('TWO sUm', 10);
    const five = await crawler.searchProblems('sum', 5);
    // BACKLOG P2-56 (a human's decision of 2026-11-30). The list is matched by its words, one at a time and in the order typed:
    // "two input" is in no title as the text was typed, and by its words in two of the four
    const apart = await crawler.searchProblems('two input', 10);
    // LeetCode's search matched the words of a title with no order of their own, so "sum two" found Two Sum. Decided on purpose
    // (P2-56): the words are matched in the order typed, and "sum two" has them in the order of no title of this list — Two Sum has
    // them the other way round —, so it finds nothing. It is no loss: VS Code's own list hides a row whose line does not match what
    // was typed
    const reversed = await crawler.searchProblems('sum two', 10);

    expect(upper.map(r => r.questionId)).toEqual(['1', '167', '170', '653']);
    expect(five.map(r => r.questionId)).toEqual(['1', '15', '16', '39', '112']);
    expect(apart.map(r => r.questionId)).toEqual(['167', '653']);
    expect(reversed).toEqual([]);
  });

  it('"number. title": the title matches whose number starts with the number, and nothing when none does', async () => {
    post.mockResolvedValue(questionListResponse(sumProblems));

    const numbered = await new LeetCodeCrawler().searchProblems('16. sum', 10);
    const others = await new LeetCodeCrawler().searchProblems('7. Two Sum', 10);

    // Of the eight title matches, two — not 170, whose number starts with 17
    expect(numbered.map(r => r.questionId)).toEqual(['16', '167']);
    // No title match has a number that starts with 7: nothing is listed — until BACKLOG INFRA-34b (a human's decision of 2026-11-30)
    // the four title matches were, by the fallback
    expect(others).toEqual([]);
  });

  // The title used to be LeetCode's to match, and the number only a filter on what LeetCode answered for it
  it('"number. title" lists no problem whose number starts with the number but whose title does not contain the text', async () => {
    post.mockResolvedValue(questionListResponse(questionListFixture));

    const results = await new LeetCodeCrawler().searchProblems('8. String to Integer', 10);

    // 80, 85, 86 and 800 start with 8; only 8 is "String to Integer (atoi)"
    expect(results.map(r => r.questionId)).toEqual(['8']);
  });

  it('reads a list entry as LeetCode sends it, and resolves with it as the list holds it (excerpt of a captured answer)', async () => {
    post.mockResolvedValue(graphqlResponse({ problemsetQuestionList: { total: 1, questions: [capturedListEntry] } }));

    // BACKLOG P2-380. The entry is typed by hand from a capture too large to copy, so it spells a difficulty and a flag of LeetCode's: each is
    // the captured page of the problems 1 to 100's, the page asked first whether it holds the problem. `premium`, in the spec below on an
    // entry's `paidOnly`, is 1 Premium-only by design — both values in one excerpt
    expect(capturedDifficulties.has(capturedListEntry.frontendQuestionId)).toBe(true);
    expect(capturedListEntry.difficulty).toBe(capturedDifficulties.get(capturedListEntry.frontendQuestionId));
    expect(capturedListEntry.paidOnly).toBe(capturedPaidOnly.get(capturedListEntry.frontendQuestionId));

    const results = await new LeetCodeCrawler().searchProblems('two', 10);

    expect(results).toEqual([{ questionId: '1', title: 'Two Sum', titleSlug: 'two-sum', difficulty: 'Easy', paidOnly: false }]);
  });

  it('sends its requests through an injected transport instead of axios', async () => {
    const transport = vi.fn<Transport>().mockResolvedValue(questionListResponse(sumProblems).data);

    const results = await new LeetCodeCrawler({ transport }).searchProblems('Sum', 10);

    expect(post).not.toHaveBeenCalled();
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport.mock.calls[0][0]).toContain('query problemsetQuestionList(');
    expect(transport.mock.calls[0][1]).toEqual({ categorySlug: '', limit: 100, skip: 0, filters: {} });
    expect(results.map(r => r.questionId)).toEqual(['1', '15', '16', '39', '112', '167', '170', '653']);
  });

  // The search keeps no results of its own since P0-10e: what it takes is the list, kept by `fetchProblemList` (BACKLOG P0-10c)
  it('the list is kept for the searches that follow, whatever their form, and a later activation reads it from the store', async () => {
    const transport = vi.fn<Transport>().mockResolvedValue(questionListResponse(sumProblems).data);
    let stored: unknown;
    const store: ProblemListStore = {
      get: <T>() => stored as T | undefined,
      // As VS Code's store keeps a value: as JSON, a copy that shares nothing with what was kept
      update: async (_key, value) => { stored = JSON.parse(JSON.stringify(value)); },
    };
    const crawler = new LeetCodeCrawler({ transport, listStore: store });

    const sums = await crawler.searchProblems('sum', 10);
    const twoSums = await crawler.searchProblems('Two Sum', 10);
    const numbered = await crawler.searchProblems('1. sum', 10);
    const byNumber = await crawler.searchProblems('16', 10);

    // The list's one page, for the first search alone: each form is answered by the list kept. "1. sum": the six title matches
    // whose number starts with 1
    expect(transport).toHaveBeenCalledTimes(1);
    expect([sums, twoSums, numbered, byNumber].map(problems => problems.map(problem => problem.questionId))).toEqual([
      ['1', '15', '16', '39', '112', '167', '170', '653'],
      ['1', '167', '170', '653'],
      ['1', '15', '16', '112', '167', '170'],
      ['16', '167'],
    ]);

    // A later activation: its first search reads the list from the store and asks LeetCode for nothing
    const later = vi.fn<Transport>().mockResolvedValue(questionListResponse(sumProblems).data);
    const read = await new LeetCodeCrawler({ transport: later, listStore: store }).searchProblems('sum', 10);

    expect(later).not.toHaveBeenCalled();
    expect(read).toEqual(sums);
  });

  // Used to resolve with [] (after a console.error), which the QuickPick shows as "no matches".
  // The extension shows this message in its list, under the row of a failed search (`failureRow`, src/pickProblem.ts)
  it('rejects when the request fails instead of resolving with [] as if nothing matched', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    post.mockRejectedValue(new Error('Network Error'));

    const error = await rejectionOf(new LeetCodeCrawler({ wait: noWait }).searchProblems('Two Sum', 10));

    expect(error).toBeInstanceOf(LeetCodeError);
    expect(error).toMatchObject({
      kind: 'network',
      message: 'Could not reach LeetCode (Network Error). Check your internet connection, then try again.',
    });
    expect(errorSpy).not.toHaveBeenCalled();
  });

  // Which message a kind carries is pinned by leetcodeApi.test.ts. Here only the class matters:
  // a failed search must reject as a typed error and keep the request error as `cause`
  it.each([
    ['a network failure', new Error('Network Error'), 'network'],
    ['a timeout', Object.assign(new Error('timeout exceeded'), { code: 'ECONNABORTED' }), 'timeout'],
    ['HTTP 429', httpError(429), 'rate-limited'],
    ['an HTML page with HTTP 499', httpError(499, csrfPage), 'blocked'],
    ['HTTP 400 with GraphQL `errors` (captured body)', httpError(400, graphqlErrorsResponse), 'graphql'],
  ])('rejects with a typed error for %s and keeps the request error as `cause`', async (_, rejection, kind) => {
    post.mockRejectedValue(rejection);

    const error = await rejectionOf(new LeetCodeCrawler({ wait: noWait }).searchProblems('Two Sum', 10));

    expect(error).toBeInstanceOf(LeetCodeError);
    expect(error).toMatchObject({ kind });
    expect(error.cause).toBe(rejection);
  });

  it.each([
    ['an HTML page', csrfPage, 'blocked'],
    ['GraphQL `errors` (captured body)', graphqlErrorsResponse, 'graphql'],
  ])('rejects with a typed error for %s served with HTTP 200', async (_, body, kind) => {
    post.mockResolvedValue({ data: body });

    await expect(new LeetCodeCrawler().searchProblems('Two Sum', 10)).rejects.toMatchObject({ kind });
  });

  // The list's first page is the one request that fails — three tries, as a network failure may pass (BACKLOG P1-7) —, so no
  // page after it is asked for. Every search downloads the list when none is kept (BACKLOG P0-10d, P0-10e): by number, by title
  // and in the form "number. title"
  it.each(['1', 'Two Sum', '1. Two Sum'])('a "%s" query rejects as a typed error too, after three tries of the first page', async (query) => {
    post.mockRejectedValue(new Error('Network Error'));

    await expect(new LeetCodeCrawler({ wait: noWait }).searchProblems(query, 10)).rejects.toMatchObject({ kind: 'network' });
    expect(post).toHaveBeenCalledTimes(3);
  });

  // BACKLOG P0-10d. The list has three pages; the second is rate-limited, so the third is never asked for — and it is the one
  // that holds most of the matches: a list that is not whole answers nothing
  it('fails a number search when a page of the list fails, instead of answering from a partial list', async () => {
    const rejection = httpError(429);
    let failing = true;
    const leetCode = leetCodeListing(250);
    const transport = vi.fn<Transport>(async (query, variables) => {
      if (failing && (variables as { skip: number }).skip === 100) {
        throw rejection;
      }
      return leetCode(query, variables);
    });
    const crawler = new LeetCodeCrawler({ transport, wait: noWait });

    const error = await rejectionOf(crawler.searchProblems('21', 10));

    expect(error).toBeInstanceOf(LeetCodeError);
    expect(error).toMatchObject({ kind: 'rate-limited' });
    expect(error.cause).toBe(rejection);
    // The second page is tried three times (BACKLOG P1-7)
    expect(skipsOf(transport)).toEqual([0, 100, 100, 100]);

    // Nothing of the failed search is cached: the same search asks LeetCode again, from the first page on, and lists the
    // matches of every page — 21 from the first, 210 to 218 from the third
    failing = false;
    const results = await crawler.searchProblems('21', 10);

    expect(skipsOf(transport)).toEqual([0, 100, 100, 100, 0, 100, 200]);
    expect(results.map(r => r.questionId)).toEqual(['21', '210', '211', '212', '213', '214', '215', '216', '217', '218']);
  });

  it('caches nothing from a failed search: the same query asks LeetCode again, and lists its matches once LeetCode answers', async () => {
    const crawler = new LeetCodeCrawler({ wait: noWait });
    // Three failures: the search's request and its two retries (BACKLOG P1-7)
    post.mockRejectedValueOnce(new Error('Network Error')).mockRejectedValueOnce(new Error('Network Error')).mockRejectedValueOnce(new Error('Network Error'));
    post.mockResolvedValue(questionListResponse(sumProblems));

    await expect(crawler.searchProblems('Two Sum', 10)).rejects.toBeInstanceOf(LeetCodeError);
    const results = await crawler.searchProblems('Two Sum', 10);

    expect(post).toHaveBeenCalledTimes(4);
    // The list holds eight problems whose title contains "sum"; the search lists the four that contain "Two Sum"
    expect(results.map(r => r.questionId)).toEqual(['1', '167', '170', '653']);
  });

  // Used to be shown, and cached for 5 minutes, as "no matches"
  it('reports an answer without a problem list as an error instead of "no matches", and caches nothing', async () => {
    post.mockResolvedValueOnce(graphqlResponse({ problemsetQuestionList: null }));
    post.mockResolvedValue(questionListResponse(sumProblems));
    const crawler = new LeetCodeCrawler();

    const error = await rejectionOf(crawler.searchProblems('Two Sum', 10));

    expect(error).toBeInstanceOf(LeetCodeError);
    expect(error).toMatchObject({
      kind: 'blocked',
      message: 'LeetCode did not return the problem list. Try again in a few minutes.',
    });

    const results = await crawler.searchProblems('Two Sum', 10);
    expect(post).toHaveBeenCalledTimes(2);
    expect(results.map(r => r.questionId)).toEqual(['1', '167', '170', '653']);
  });

  // Reading such an answer used to crash, or list a problem without a title
  it.each([
    ['a list without entries', { total: 1 }],
    ['entries that are not a list', { total: 1, questions: {} }],
    ['an entry that is not an object', { total: 1, questions: [null] }],
    ['an entry without an id', { total: 1, questions: [{ title: 'Two Sum', titleSlug: 'two-sum', difficulty: 'Easy' }] }],
    ['an entry without a title', { total: 1, questions: [{ frontendQuestionId: '1', titleSlug: 'two-sum', difficulty: 'Easy' }] }],
    ['an entry that does not say whether the problem is Premium-only', { total: 1, questions: [{ frontendQuestionId: '1', title: 'Two Sum', titleSlug: 'two-sum', difficulty: 'Easy' }] }],
  ])('rejects with a typed "blocked" error for an unexpected shape: %s', async (_, list) => {
    post.mockResolvedValue(graphqlResponse({ problemsetQuestionList: list }));

    const error = await rejectionOf(new LeetCodeCrawler().searchProblems('Sum', 10));

    expect(error).toBeInstanceOf(LeetCodeError);
    expect(error).toMatchObject({
      kind: 'blocked',
      message: "LeetCode's answer to the problem list has an unexpected shape — the extension may need an update.",
    });
  });

  // Used to be cached for 5 minutes, by the normalised query and the limit. Since P0-10e a search keeps nothing of its own:
  // every query and every limit is answered from the list kept — the one request is its page —, and neither the case of a query
  // nor the whitespace around it changes what it finds
  it('keeps no results of its own: whatever the query, its case or the limit, a search asks LeetCode for nothing once the list is kept', async () => {
    post.mockResolvedValue(questionListResponse(sumProblems));
    const crawler = new LeetCodeCrawler();

    const first = await crawler.searchProblems('Two Sum', 10);
    const padded = await crawler.searchProblems('  two sum ', 10);
    const five = await crawler.searchProblems('sum', 5);

    expect(post).toHaveBeenCalledTimes(1);
    expect(padded).toEqual(first);
    expect(first.map(r => r.questionId)).toEqual(['1', '167', '170', '653']);
    expect(five.map(r => r.questionId)).toEqual(['1', '15', '16', '39', '112']);
  });
});

// BACKLOG P0-10b. The searches of P0-10d and P0-10e run over every problem LeetCode lists, and no request gets more
// than 100 entries, whatever `limit` asks for (captured 2026-11-28: 200 asked, 100 answered), so the list comes in
// pages. Every search takes the list (BACKLOG P0-10d, P0-10e, the specs at the top of `searchProblems`).
describe('fetchProblemList', () => {
  /**
   * A store as VS Code's `globalState` is to the crawler (BACKLOG P0-10c): values by key, and what is kept is read back
   * the way a later activation reads it — as JSON keeps it, a copy that shares nothing with what was kept. `values` is
   * what it holds, `update` a record of its writes.
   */
  function fakeStore() {
    const values = new Map<string, unknown>();
    const update = vi.fn<ProblemListStore['update']>(async (key, value) => {
      values.set(key, value);
    });
    const store: ProblemListStore = {
      get: key => {
        const value = values.get(key);
        return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
      },
      update,
    };
    return { store, values, update };
  }

  /**
   * A `vi.fn` that answers the first request with the one page `list` and every later one with an empty page. Every
   * spec that uses it is over on that page; an empty one is an error (BACKLOG P0-10c), so a loop that failed to stop
   * would end in a red spec, not in one that never ends.
   */
  function answeringOnePage(list: unknown) {
    const page = graphqlResponse({ problemsetQuestionList: list }).data;
    return vi.fn<Transport>().mockResolvedValueOnce(page).mockResolvedValue(graphqlResponse({ problemsetQuestionList: { total: 0, questions: [] } }).data);
  }

  // BACKLOG P2-45 (decided by a human, 2026-11-30): the query asks for what the crawler reads alone — `total`, and of an entry the five
  // fields `isListEntry` reads —, each under the alias the captured query gave it, so the query is a subset of one LeetCode answered
  it('asks for `total` and the five fields of an entry the crawler reads, and for nothing else', async () => {
    const transport = vi.fn<Transport>(leetCodeListing(1));

    await new LeetCodeCrawler({ transport }).fetchProblemList();

    // The selection of the query, its words and punctuation alone: what it asks for, whatever the layout
    const selection = transport.mock.calls[0][0].replace(/^[^{]*\{/, '{').match(/[\w$]+|[:{}()]/g)?.join(' ');
    expect(selection).toBe([
      '{ problemsetQuestionList : questionList (',
      'categorySlug : $categorySlug limit : $limit skip : $skip filters : $filters ) {',
      'total : totalNum',
      'questions : data { difficulty frontendQuestionId : questionFrontendId paidOnly : isPaidOnly title titleSlug }',
      '} }',
    ].join(' '));
    // The fields of the captured answer's entry the query no longer asks for: each of them is one more the extension never read
    for (const field of Object.keys(capturedListEntry).filter(key => !['difficulty', 'frontendQuestionId', 'paidOnly', 'title', 'titleSlug'].includes(key))) {
      expect(transport.mock.calls[0][0], field).not.toMatch(new RegExp(`\\b${field}\\b`));
    }
  });

  it('asks for pages of 100 with no filters, until `total` is reached: 42 requests for 4124 problems', async () => {
    const transport = vi.fn<Transport>(leetCodeListing(4124));

    const problems = await new LeetCodeCrawler({ transport }).fetchProblemList();

    expect(post).not.toHaveBeenCalled();
    expect(transport.mock.calls[0][0]).toMatch(/\bpaidOnly: isPaidOnly\b/);
    expect(transport.mock.calls.map(call => call[1])).toEqual(
      Array.from({ length: 42 }, (_, page) => ({ categorySlug: '', limit: 100, skip: page * 100, filters: {} })),
    );
    // 41 pages of 100 and one of 24, in LeetCode's order; each problem as its entry says, Premium-only or not
    expect(problems).toHaveLength(4124);
    expect(problems.slice(0, 2)).toEqual([
      { questionId: '1', title: 'Problem 1', titleSlug: 'problem-1', difficulty: 'Easy', paidOnly: false },
      { questionId: '2', title: 'Problem 2', titleSlug: 'problem-2', difficulty: 'Easy', paidOnly: false },
    ]);
    expect(problems[6]).toEqual({ questionId: '7', title: 'Problem 7', titleSlug: 'problem-7', difficulty: 'Easy', paidOnly: true });
    expect(problems.slice(4098, 4102).map(problem => problem.questionId)).toEqual(['4099', '4100', '4101', '4102']);
    expect(problems[4123]).toEqual({ questionId: '4124', title: 'Problem 4124', titleSlug: 'problem-4124', difficulty: 'Easy', paidOnly: false });
  });

  // The short last page is asked for, and no page beyond the last: 4200 is 42 pages exactly. 10,000 is the most this
  // version reads (BACKLOG P0-10c): 100 pages. No list of 0: LeetCode's is never empty (below)
  it.each([
    [1, 1],
    [100, 1],
    [101, 2],
    [4200, 42],
    [10000, 100],
  ])('a list of %i problem(s) is fetched in %i request(s), and comes back whole', async (count, requests) => {
    const transport = vi.fn<Transport>(leetCodeListing(count));

    const problems = await new LeetCodeCrawler({ transport }).fetchProblemList();

    expect(transport).toHaveBeenCalledTimes(requests);
    expect(problems).toHaveLength(count);
    expect(problems[problems.length - 1]?.questionId).toBe(String(count));
  });

  // BACKLOG P0-10c. One fetched list is kept for a day, and LeetCode's is never empty: it held about 4,100 problems on
  // 2026-11-28. An empty one would hide every problem for that long, so it is reported like an answer without the
  // list, and kept nowhere. Never captured
  it('rejects a list LeetCode counts as empty, as one it did not return, and keeps nothing of it', async () => {
    const transport = vi.fn<Transport>(leetCodeListing(0));
    const { store, values } = fakeStore();

    const error = await rejectionOf(new LeetCodeCrawler({ transport, listStore: store }).fetchProblemList());

    expect(error).toBeInstanceOf(LeetCodeError);
    expect(error).toMatchObject({ kind: 'blocked', message: 'LeetCode did not return the problem list. Try again in a few minutes.' });
    expect(transport).toHaveBeenCalledTimes(1);
    expect(values.size).toBe(0);
  });

  // BACKLOG P0-10c. The list is whole or there is none: one that is fetched is kept for a day, and one that silently
  // lacked problems would hide them for that long. No capture shows LeetCode answering a page that comes back short —
  // its pages are full to the last —, so these pages are written by hand
  /** A fake LeetCode that counts `count` problems, but answers the page of index `skip / 100` with `lengths[index]` entries. */
  function listingShortPages(count: number, lengths: Record<number, number>): Transport {
    const questions = Array.from({ length: count }, (_, index) => listed(index + 1));
    return async (_query, variables) => {
      const { skip } = variables as { skip: number };
      const length = lengths[skip / 100] ?? 100;
      return graphqlResponse({ problemsetQuestionList: { total: count, questions: questions.slice(skip, skip + length) } }).data;
    };
  }

  it.each([
    ['a page that holds 50 of its 100 problems', 300, { 0: 50 }, [0]],
    ['a page that comes back empty before `total` is reached', 300, { 1: 0 }, [0, 100]],
    ['a last page that holds fewer than `total` leaves', 250, { 2: 49 }, [0, 100, 200]],
    ['a last page that comes back empty', 250, { 2: 0 }, [0, 100, 200]],
  ])('rejects for %s, and asks for no page after it: the list would not be whole', async (_, count, lengths, skips) => {
    const transport = vi.fn<Transport>(listingShortPages(count, lengths));

    const error = await rejectionOf(new LeetCodeCrawler({ transport }).fetchProblemList());

    expect(error).toBeInstanceOf(LeetCodeError);
    expect(error).toMatchObject({
      kind: 'blocked',
      message: "LeetCode's answer to the problem list has an unexpected shape — the extension may need an update.",
    });
    expect(skipsOf(transport)).toEqual(skips);
  });

  // BACKLOG P2-47. A human's capture of 2026-11-30 (`.claude/loop/live-capture/capture.mjs`, the crawler's own query, `limit: 100` and
  // `skip` 0 to 4200 — 43 requests in a row, all HTTP 200): `total` 4128 on every page, every page full but the last, which held 28
  // entries, and 4128 entries in all. So LeetCode's pages do not come back short in the middle: a page the table above refuses would be
  // one of a list that changed while it was asked for. Two of its pages are kept, byte for byte, and read here — a full one and
  // the one past the end. What the capture does not show, a page longer than `total` leaves and a `total` that changes between pages,
  // is pinned below as the rule the crawler keeps today, for a human to ratify — save a `total` shrunk to the `skip` in hand or below
  // it, refused since BACKLOG P2-446
  const capturedList = capturedFullPage.data.problemsetQuestionList;
  /** An entry of the captured page as the crawler lists its problem: the five fields the query asks for, and `questionId` for LeetCode's id. */
  const problemOf = ({ frontendQuestionId, title, titleSlug, difficulty, paidOnly }: RawQuestion) => ({ questionId: frontendQuestionId, title, titleSlug, difficulty, paidOnly });

  /**
   * A fake LeetCode that lists 4128 problems as the capture shows its list: every page but the last is the captured full page as LeetCode
   * answered it, the last its first 28 entries — the length the record gives, for that page was not kept —, and a `skip` past the end
   * gets the page past the end as captured.
   */
  function leetCodeAsCaptured(): Transport {
    const { total, questions } = capturedList;
    return async (_query, variables) => {
      const { skip } = variables as { skip: number };
      if (skip >= 4200) {
        return capturedPastEndPage;
      }
      return graphqlResponse({ problemsetQuestionList: { total, questions: skip === 4100 ? questions.slice(0, 28) : questions } }).data;
    };
  }

  it('lists the 4128 problems the capture counted, in 42 pages and none past the end', async () => {
    // The two pages as kept: a full one holds 100 problems, none twice, under one count; the page past the end that count and nothing else
    expect(capturedList.total).toBe(4128);
    expect(capturedList.questions).toHaveLength(100);
    expect(new Set(capturedList.questions.map(question => question.frontendQuestionId)).size).toBe(100);
    expect(capturedPastEndPage).toEqual({ data: { problemsetQuestionList: { total: 4128, questions: [] } } });
    const transport = vi.fn<Transport>(leetCodeAsCaptured());

    const problems = await new LeetCodeCrawler({ transport }).fetchProblemList();

    // 41 pages of 100 and one of 28. 4200 is past the end: the page LeetCode answers there is never asked for — given where a page
    // is due, the spec after this one refuses it
    expect(skipsOf(transport)).toEqual(Array.from({ length: 42 }, (_, page) => page * 100));
    expect(problems).toHaveLength(4128);
    expect(problems.slice(0, 2).map(problem => problem.questionId)).toEqual(['101', '102']);
    expect(problems[100]?.questionId).toBe('101');
    expect(problems[4127]).toEqual(problemOf(capturedList.questions[27]));
  });

  // The page past the end holds `total` and no entry. Answered where a page is due — the list shorter than its `total` says, or counted
  // differently from the page before —, it is a page that comes back empty: refused as the table's are, by its message, and no list is kept
  it('refuses the page past the end, as captured, where a page is due, and keeps nothing', async () => {
    // The captured page answers the first request and a full page every later one, so that a loop that failed to refuse it ends in a red
    // spec and not in one that never ends
    const transport = vi.fn<Transport>()
      .mockResolvedValueOnce(capturedPastEndPage)
      .mockResolvedValue(graphqlResponse({ problemsetQuestionList: { total: 4128, questions: capturedList.questions } }).data);
    const { store, values } = fakeStore();
    const crawler = new LeetCodeCrawler({ transport, listStore: store });

    const error = await rejectionOf(crawler.fetchProblemList());

    expect(error).toMatchObject({
      kind: 'blocked',
      message: "LeetCode's answer to the problem list has an unexpected shape — the extension may need an update.",
    });
    expect(skipsOf(transport)).toEqual([0]);
    expect(values.size).toBe(0);
    expect(crawler.keptProblemList()).toBeUndefined();
  });

  /**
   * A fake LeetCode whose list is counted differently from page to page, as no capture shows: the page of index `skip / 100` says the
   * `total` and holds as many entries as `pages` gives it — `[total, length]` —, its problems numbered from `skip` on. A page it does
   * not name is a list LeetCode counts as empty, an error (above), so that a loop that failed to stop ends in a red spec.
   */
  function listingCountedPerPage(pages: Record<number, readonly [total: number, length: number]>): Transport {
    return async (_query, variables) => {
      const { skip } = variables as { skip: number };
      const [total, length] = pages[skip / 100] ?? [0, 0];
      const questions = Array.from({ length }, (_, index) => listed(skip + index + 1));
      return graphqlResponse({ problemsetQuestionList: { total, questions } }).data;
    };
  }

  // The rule the crawler keeps: a page needs at least what `total` leaves it — never exactly that —, and each page's own `total` is
  // what ends the requests. Where `total` has shrunk to the `skip` in hand or below it, the page in hand is at or past the list's end
  // and has nothing left to hold: refused, by the spec after this table (BACKLOG P2-446)
  it.each([
    ['the last page holds more than `total` leaves: taken', { 0: [150, 100], 1: [150, 60] }, 160, [0, 100]],
    ['a `total` that grows is followed to the new count', { 0: [150, 100], 1: [260, 100], 2: [260, 60] }, 260, [0, 100, 200]],
    ['a `total` that shrinks ends the list at the new count', { 0: [300, 100], 1: [120, 20] }, 120, [0, 100]],
  ] as const)('a list LeetCode counts differently from page to page: %s', async (_, pages, count, skips) => {
    const transport = vi.fn<Transport>(listingCountedPerPage(pages));

    const problems = await new LeetCodeCrawler({ transport }).fetchProblemList();

    expect(skipsOf(transport)).toEqual(skips);
    // Numbered from 1 to the count: none left out and none taken twice
    expect(problems.map(problem => Number(problem.questionId))).toEqual(Array.from({ length: count }, (_, index) => index + 1));
  });

  // A page at or past its own `total` is refused, "whole or none" (BACKLOG P0-10c; P2-446, a human's decision of 2026-12-04): with entries
  // or without them, by the message of a page that comes back short, and nothing is kept. Up to that decision a page that held entries
  // past a smaller `total` was taken, since `total - skip` is negative there and the check of a short page refuses no page that holds
  // entries: 120 problems kept for a day as LeetCode's list where its last page counted 50. The third row is the page past the end as
  // LeetCode captures it, empty, answered where a page is due: refused as it was before the decision
  it.each([
    ['a `total` that shrunk below the page in hand, which yet holds entries', { 0: [300, 100], 1: [50, 20] }],
    ['a `total` that shrunk to where the page in hand begins, which yet holds entries', { 0: [300, 100], 1: [100, 20] }],
    ['a `total` that shrunk below the page in hand, which is empty', { 0: [300, 100], 1: [50, 0] }],
  ] as const)('refuses a page at or past its own `total`, where a page is due: %s, and keeps nothing', async (_, pages) => {
    const transport = vi.fn<Transport>(listingCountedPerPage(pages));
    const { store, values } = fakeStore();
    const crawler = new LeetCodeCrawler({ transport, listStore: store });

    const error = await rejectionOf(crawler.fetchProblemList());

    expect(error).toMatchObject({
      kind: 'blocked',
      message: "LeetCode's answer to the problem list has an unexpected shape — the extension may need an update.",
    });
    expect(skipsOf(transport)).toEqual([0, 100]);
    expect(values.size).toBe(0);
    expect(crawler.keptProblemList()).toBeUndefined();
  });

  // A count that is no true count would be paged through, 100 entries a request. 100 pages — 10,000 problems — is
  // the most this version reads: LeetCode listed about 4,100 on 2026-11-28
  it('rejects a `total` above 10,000 at the first page, before a second is asked for', async () => {
    const transport = vi.fn<Transport>(leetCodeListing(10_001));

    const error = await rejectionOf(new LeetCodeCrawler({ transport }).fetchProblemList());

    expect(error).toBeInstanceOf(LeetCodeError);
    expect(error).toMatchObject({
      kind: 'blocked',
      message: 'LeetCode says it lists 10001 problems, more than the 10000 this version of the extension can read. The extension may need an update.',
    });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('asks for one page at a time: the next request starts once the one before is answered', async () => {
    let inFlight = 0;
    let mostInFlight = 0;
    const leetCode = leetCodeListing(250);
    const transport = vi.fn<Transport>(async (query, variables) => {
      inFlight++;
      mostInFlight = Math.max(mostInFlight, inFlight);
      // Answers after a pause: requests made at once would overlap in it
      await Promise.resolve();
      inFlight--;
      return leetCode(query, variables);
    });

    await new LeetCodeCrawler({ transport }).fetchProblemList();

    expect(transport).toHaveBeenCalledTimes(3);
    expect(mostInFlight).toBe(1);
  });

  it('reads an entry as LeetCode sends it, with its `paidOnly` (excerpt of a captured answer)', async () => {
    // The excerpt has `paidOnly: false` alone; the second entry is the first with `paidOnly: true`
    const premium = { ...capturedListEntry, paidOnly: true };
    const transport = answeringOnePage({ total: 2, questions: [capturedListEntry, premium] });

    const problems = await new LeetCodeCrawler({ transport }).fetchProblemList();

    expect(problems).toEqual([
      { questionId: '1', title: 'Two Sum', titleSlug: 'two-sum', difficulty: 'Easy', paidOnly: false },
      { questionId: '1', title: 'Two Sum', titleSlug: 'two-sum', difficulty: 'Easy', paidOnly: true },
    ]);
  });

  // Which message a kind carries is pinned by leetcodeApi.test.ts. Here only the class matters:
  // a failed request must reject as a typed error and keep the request error as `cause`
  it.each([
    ['a network failure', new Error('Network Error'), 'network'],
    ['a timeout', Object.assign(new Error('timeout exceeded'), { code: 'ECONNABORTED' }), 'timeout'],
    ['HTTP 429', httpError(429), 'rate-limited'],
    ['an HTML page with HTTP 499', httpError(499, csrfPage), 'blocked'],
    ['HTTP 400 with GraphQL `errors` (captured body)', httpError(400, graphqlErrorsResponse), 'graphql'],
  ])('rejects with a typed error for %s and keeps the request error as `cause`', async (_, rejection, kind) => {
    const transport = vi.fn<Transport>().mockRejectedValue(rejection);

    const error = await rejectionOf(new LeetCodeCrawler({ transport, wait: noWait }).fetchProblemList());

    expect(error).toBeInstanceOf(LeetCodeError);
    expect(error).toMatchObject({ kind });
    expect(error.cause).toBe(rejection);
  });

  // A transport resolves with the body itself, where axios resolves with a response that holds it
  it.each([
    ['an HTML page', csrfPage, 'blocked'],
    ['GraphQL `errors` (captured body)', graphqlErrorsResponse, 'graphql'],
  ])('rejects with a typed error for %s served with HTTP 200', async (_, body, kind) => {
    const transport = vi.fn<Transport>().mockResolvedValue(body);

    await expect(new LeetCodeCrawler({ transport }).fetchProblemList()).rejects.toMatchObject({ kind });
  });

  it('rejects when a page after the first fails, and keeps nothing of the pages before it: the next call asks from the first page on', async () => {
    const rejection = httpError(429);
    let failing = true;
    const leetCode = leetCodeListing(250);
    const transport = vi.fn<Transport>(async (query, variables) => {
      if (failing && (variables as { skip: number }).skip === 100) {
        throw rejection;
      }
      return leetCode(query, variables);
    });
    // With a store: a failed fetch must leave nothing there either (BACKLOG P0-10c)
    const { store, values } = fakeStore();
    const crawler = new LeetCodeCrawler({ transport, listStore: store, wait: noWait });

    const error = await rejectionOf(crawler.fetchProblemList());

    expect(error).toBeInstanceOf(LeetCodeError);
    expect(error).toMatchObject({ kind: 'rate-limited' });
    expect(error.cause).toBe(rejection);
    // The failing page is tried three times (BACKLOG P1-7)
    expect(skipsOf(transport)).toEqual([0, 100, 100, 100]);
    expect(values.size).toBe(0);

    failing = false;
    const problems = await crawler.fetchProblemList();

    expect(skipsOf(transport)).toEqual([0, 100, 100, 100, 0, 100, 200]);
    expect(problems).toHaveLength(250);
    expect(problems[0].questionId).toBe('1');
    expect(problems[249].questionId).toBe('250');
    expect(values.get('problemList')).toMatchObject({ problems });
  });

  it('reports an answer without a problem list as an error, as a search reports it', async () => {
    const transport = answeringOnePage(null);

    const error = await rejectionOf(new LeetCodeCrawler({ transport }).fetchProblemList());

    expect(error).toBeInstanceOf(LeetCodeError);
    expect(error).toMatchObject({
      kind: 'blocked',
      message: 'LeetCode did not return the problem list. Try again in a few minutes.',
    });
  });

  // Reading such an answer would crash, or list a problem without a title. `total` is read here alone — it is what
  // ends the requests — so a list without it, or with one that is no count of problems, is of another shape too
  it.each([
    ['a list without entries', { total: 1 }],
    ['entries that are not a list', { total: 1, questions: {} }],
    ['an entry that is not an object', { total: 1, questions: [null] }],
    ['an entry without an id', { total: 1, questions: [{ title: 'Two Sum', titleSlug: 'two-sum', difficulty: 'Easy', paidOnly: false }] }],
    ['an entry that does not say whether the problem is Premium-only', { total: 1, questions: [{ frontendQuestionId: '1', title: 'Two Sum', titleSlug: 'two-sum', difficulty: 'Easy' }] }],
    ['a list without `total`', { questions: [capturedListEntry] }],
    ['a `total` that is not a number', { total: '4124', questions: [] }],
    ['a `total` that is not a whole number', { total: 4124.5, questions: [] }],
    ['a negative `total`', { total: -1, questions: [] }],
  ])('rejects with a typed "blocked" error for an unexpected shape: %s', async (_, list) => {
    const transport = answeringOnePage(list);

    const error = await rejectionOf(new LeetCodeCrawler({ transport }).fetchProblemList());

    expect(error).toBeInstanceOf(LeetCodeError);
    expect(error).toMatchObject({
      kind: 'blocked',
      message: "LeetCode's answer to the problem list has an unexpected shape — the extension may need an update.",
    });
  });

  // BACKLOG P0-10c. A fetched list is kept for 24 hours — in the crawler's memory, and in a store given at construction
  // (VS Code's `globalState`, which `src/extension.ts` hands it) —, so that no window downloads it, in 42 requests,
  // before its first result more than once a day. The clock is the spec's here.
  describe('kept from one call to the next', () => {
    const NOW = Date.parse('2026-11-30T12:00:00Z');
    const DAY = 24 * 60 * 60 * 1000;
    const MINUTE = 60 * 1000;
    const KEY = 'problemList';
    const entry = { questionId: '1', title: 'Two Sum', titleSlug: 'two-sum', difficulty: 'Easy', paidOnly: false };

    beforeEach(() => {
      // The clock alone: promises settle as they always do
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(NOW);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('with no store, a fetched list is kept in memory: a second call is answered without a request, and clearCache() forgets it', async () => {
      const transport = vi.fn<Transport>(leetCodeListing(250));
      const crawler = new LeetCodeCrawler({ transport });

      const first = await crawler.fetchProblemList();
      const second = await crawler.fetchProblemList();

      expect(transport).toHaveBeenCalledTimes(3);
      expect(second).toEqual(first);

      crawler.clearCache();
      await crawler.fetchProblemList();

      expect(transport).toHaveBeenCalledTimes(6);
    });

    it('a fetched list is stored with the time it was fetched, and a new crawler — a later activation — reads it from there', async () => {
      const transport = vi.fn<Transport>(leetCodeListing(250));
      const { store, values, update } = fakeStore();

      const problems = await new LeetCodeCrawler({ transport, listStore: store }).fetchProblemList();

      expect([...values.keys()]).toEqual([KEY]);
      expect(values.get(KEY)).toEqual({ fetchedAt: NOW, problems });
      const later = vi.fn<Transport>(leetCodeListing(250));
      const read = await new LeetCodeCrawler({ transport: later, listStore: store }).fetchProblemList();

      expect(later).not.toHaveBeenCalled();
      expect(read).toEqual(problems);
      // What was read is not stored again
      expect(update).toHaveBeenCalledTimes(1);
    });

    // Two places, each asked on its own: the memory of the same crawler, and the store by a new one — as a later
    // activation would
    it.each([
      ['a moment', 'is', 0],
      ['23 hours, 59 minutes and 59.999 seconds', 'is', DAY - 1],
      ['a day', 'is not', DAY],
      ['three days', 'is not', 3 * DAY],
    ])('a list fetched %s ago %s served without a request', async (_, served, age) => {
      const memory = vi.fn<Transport>(leetCodeListing(250));
      const sameCrawler = new LeetCodeCrawler({ transport: memory });
      const { store } = fakeStore();
      await sameCrawler.fetchProblemList();
      await new LeetCodeCrawler({ transport: vi.fn<Transport>(leetCodeListing(250)), listStore: store }).fetchProblemList();
      vi.setSystemTime(NOW + age);

      const fromMemory = await sameCrawler.fetchProblemList();
      const later = vi.fn<Transport>(leetCodeListing(250));
      const fromStore = await new LeetCodeCrawler({ transport: later, listStore: store }).fetchProblemList();

      // Three pages each time a list is fetched
      expect(memory).toHaveBeenCalledTimes(served === 'is' ? 3 : 6);
      expect(later).toHaveBeenCalledTimes(served === 'is' ? 0 : 3);
      expect(fromStore).toEqual(fromMemory);
      expect(fromStore).toHaveLength(250);
    });

    it('a list the store dates in the future is fetched again: the clock was put back', async () => {
      const { store, values } = fakeStore();
      values.set(KEY, { fetchedAt: NOW + 60_000, problems: [entry] });
      const transport = vi.fn<Transport>(leetCodeListing(150));

      const problems = await new LeetCodeCrawler({ transport, listStore: store }).fetchProblemList();

      expect(transport).toHaveBeenCalledTimes(2);
      expect(values.get(KEY)).toEqual({ fetchedAt: NOW, problems });
    });

    // Reading such a value would crash, or list a problem without a title. One field of a problem at a time, so that
    // no check can go unnoticed
    it.each([
      ['a value that is not an object', 'a list'],
      ['no time it was fetched at', { problems: [entry] }],
      ['a time that is not a number', { fetchedAt: 'today', problems: [entry] }],
      ['no problems', { fetchedAt: NOW }],
      ['no problem in its list, where LeetCode\'s is never empty', { fetchedAt: NOW, problems: [] }],
      ['problems that are not a list', { fetchedAt: NOW, problems: {} }],
      ['a problem that is not an object', { fetchedAt: NOW, problems: [null] }],
      ['a problem without an id', { fetchedAt: NOW, problems: [{ title: 'Two Sum', titleSlug: 'two-sum', difficulty: 'Easy', paidOnly: false }] }],
      ['a problem without a title', { fetchedAt: NOW, problems: [{ questionId: '1', titleSlug: 'two-sum', difficulty: 'Easy', paidOnly: false }] }],
      ['a problem without a slug', { fetchedAt: NOW, problems: [{ questionId: '1', title: 'Two Sum', difficulty: 'Easy', paidOnly: false }] }],
      ['a problem without a difficulty', { fetchedAt: NOW, problems: [{ questionId: '1', title: 'Two Sum', titleSlug: 'two-sum', paidOnly: false }] }],
      ['a problem that does not say whether it is Premium-only', { fetchedAt: NOW, problems: [{ questionId: '1', title: 'Two Sum', titleSlug: 'two-sum', difficulty: 'Easy' }] }],
    ])('a stored list with %s is fetched again, and the fetched list replaces it', async (_, stored) => {
      const { store, values } = fakeStore();
      values.set(KEY, stored);
      const transport = vi.fn<Transport>(leetCodeListing(150));

      const problems = await new LeetCodeCrawler({ transport, listStore: store }).fetchProblemList();

      expect(transport).toHaveBeenCalledTimes(2);
      expect(problems).toHaveLength(150);
      expect(values.get(KEY)).toEqual({ fetchedAt: NOW, problems });
    });

    it('calls made while a fetch is on its way share it: one request a page, however many callers are waiting', async () => {
      let inFlight = 0;
      let mostInFlight = 0;
      const leetCode = leetCodeListing(250);
      const transport = vi.fn<Transport>(async (query, variables) => {
        inFlight++;
        mostInFlight = Math.max(mostInFlight, inFlight);
        await Promise.resolve();
        inFlight--;
        return leetCode(query, variables);
      });
      const crawler = new LeetCodeCrawler({ transport });

      const lists = await Promise.all([crawler.fetchProblemList(), crawler.fetchProblemList(), crawler.fetchProblemList()]);

      expect(transport).toHaveBeenCalledTimes(3);
      expect(mostInFlight).toBe(1);
      expect(lists[1]).toEqual(lists[0]);
      expect(lists[2]).toEqual(lists[0]);
    });

    it('and when the fetch they share fails, each caller is told; nothing is kept, and the next call fetches again', async () => {
      const rejection = httpError(429);
      let failing = true;
      const leetCode = leetCodeListing(150);
      const transport = vi.fn<Transport>(async (query, variables) => {
        if (failing) {
          throw rejection;
        }
        return leetCode(query, variables);
      });
      const { store, values } = fakeStore();
      const crawler = new LeetCodeCrawler({ transport, listStore: store, wait: noWait });

      const errors = await Promise.all([1, 2].map(() => rejectionOf(crawler.fetchProblemList())));

      expect(errors.map(error => (error as LeetCodeError).kind)).toEqual(['rate-limited', 'rate-limited']);
      // One fetch for both callers: its first page, tried three times (BACKLOG P1-7)
      expect(transport).toHaveBeenCalledTimes(3);
      expect(values.size).toBe(0);

      failing = false;
      await crawler.fetchProblemList();

      expect(transport).toHaveBeenCalledTimes(5);
      expect(values.get(KEY)).toMatchObject({ fetchedAt: NOW });
    });

    // Two days on, through `refreshProblemList()` — the road of "LeetCode: Refresh Problem List", which reports the failure
    // (src/refreshList.ts). A search is answered from the saved list instead (BACKLOG P2-48, the describe below)
    it('a refresh that fails leaves the store\'s list as it was', async () => {
      const { store, values } = fakeStore();
      await new LeetCodeCrawler({ transport: vi.fn<Transport>(leetCodeListing(150)), listStore: store }).fetchProblemList();
      vi.setSystemTime(NOW + 2 * DAY);
      // Stated first, so that the line below compares the store's list to one: with nothing ever written it would
      // hold for the wrong reason
      const before = values.get(KEY);
      expect(before).toMatchObject({ fetchedAt: NOW, problems: expect.arrayContaining([expect.objectContaining({ questionId: '150' })]) });
      expect((before as { problems: unknown[] }).problems).toHaveLength(150);

      const failing = vi.fn<Transport>().mockRejectedValue(new Error('Network Error'));
      const error = await rejectionOf(new LeetCodeCrawler({ transport: failing, listStore: store, wait: noWait }).refreshProblemList());

      expect(error).toBeInstanceOf(LeetCodeError);
      expect(values.get(KEY)).toBe(before);
    });

    // BACKLOG P2-48, a human's decision of 2026-11-30: a list older than a day is served when the refresh fails, however old it is, and the
    // refresh is tried again at the next search — since BACKLOG P2-450 at the first one a minute after the failure. Until then a search
    // rejected with the error of the refresh although the list was in the store — pinned here as a KNOWN QUIRK, and flipped on purpose.
    // What the list of "LeetCode: Fetch Problem" shows then is the command's (src/test/unit/pickProblem.test.ts). The clock is the
    // spec's, as above
    describe('a list older than a day, when LeetCode cannot refresh it', () => {
      /** A LeetCode that cannot be reached: every request fails before an answer, and the first page is sent three times (BACKLOG P1-7). */
      const offline = () => vi.fn<Transport>().mockRejectedValue(new Error('Network Error'));

      // The quirk's own two rows, flipped: a later activation — its memory holds nothing —, two days on. A number alone, and a title: every
      // title of the list is "Problem <n>", so the second asks for the titles holding `Problem` and then `8`. Ten are asked for, lowest
      // number first: eleven ids start with 8, and eight problems under 80 hold the digit in their title
      it.each([
        ['8', ['8', '80', '81', '82', '83', '84', '85', '86', '87', '88']],
        ['Problem 8', ['8', '18', '28', '38', '48', '58', '68', '78', '80', '81']],
      ] as const)('a search, "%s", is answered from the list in the store, which stays as it was', async (query, ids) => {
        const { store, values, update } = fakeStore();
        await new LeetCodeCrawler({ transport: vi.fn<Transport>(leetCodeListing(150)), listStore: store }).fetchProblemList();
        vi.setSystemTime(NOW + 2 * DAY);
        // Stated first, so that the lines below compare the store's list to one
        const before = values.get(KEY);
        expect(before).toMatchObject({ fetchedAt: NOW, problems: expect.arrayContaining([expect.objectContaining({ questionId: '8' })]) });
        const leetCode = offline();

        const found = await new LeetCodeCrawler({ transport: leetCode, listStore: store, wait: noWait }).searchProblems(query, 10);

        // The refresh was tried first — its first page three times —, and nothing of its failure was kept: the list is the one from the
        // day before, dated as it was, and written by that day's fetch alone
        expect(skipsOf(leetCode)).toEqual([0, 0, 0]);
        expect(found.map((problem) => problem.questionId)).toEqual(ids);
        expect(values.get(KEY)).toBe(before);
        expect(update).toHaveBeenCalledTimes(1);
      });

      it('is the list in memory too: a crawler with no store answers from the list it fetched two days before', async () => {
        const transport = vi.fn<Transport>(leetCodeListing(150));
        const crawler = new LeetCodeCrawler({ transport, wait: noWait });
        await crawler.fetchProblemList();
        vi.setSystemTime(NOW + 2 * DAY);
        transport.mockRejectedValue(new Error('Network Error'));

        expect((await crawler.searchProblems('8', 3)).map((problem) => problem.questionId)).toEqual(['8', '80', '81']);
        // The fetch of the day before, two pages; then the refresh that failed, its first page three times
        expect(skipsOf(transport)).toEqual([0, 100, 0, 0, 0]);
      });

      it.each([
        ['a day old', DAY],
        ['three days old', 3 * DAY],
        ['forty days old', 40 * DAY],
        ['dated in the future: the clock was put back', -60_000],
      ])('is served however old it is, %s', async (_, age) => {
        const { store, values } = fakeStore();
        values.set(KEY, { fetchedAt: NOW, problems: [entry] });
        vi.setSystemTime(NOW + age);
        const leetCode = offline();

        const found = await new LeetCodeCrawler({ transport: leetCode, listStore: store, wait: noWait }).searchProblems('1');

        expect(found).toEqual([entry]);
        expect(leetCode).toHaveBeenCalledTimes(3);
      });

      // Turned by BACKLOG P2-450, a human's decision of 2026-12-04: until it the second search waited for a download of its own too, six tries
      // of the first page. Now no download starts within a minute of a failure, and the saved list answers at once
      it('tries the refresh first, and again a minute after its failure: once LeetCode answers, its list is kept and its new problem found', async () => {
        const { store, values } = fakeStore();
        await new LeetCodeCrawler({ transport: vi.fn<Transport>(leetCodeListing(150)), listStore: store }).fetchProblemList();
        vi.setSystemTime(NOW + 2 * DAY);
        let leetCode: Transport = offline();
        const transport = vi.fn<Transport>((query, variables) => leetCode(query, variables));
        const crawler = new LeetCodeCrawler({ transport, listStore: store, wait: noWait });

        // A search waits for a download that fails; the next, a moment on, asks LeetCode for nothing
        expect(await crawler.searchProblems('151')).toEqual([]);
        expect(await crawler.searchProblems('151')).toEqual([]);
        expect(skipsOf(transport)).toEqual([0, 0, 0]);
        // The list served is not kept as a young one: the list of the command says it waits at the next search (BACKLOG P2-49). It is the list
        // the command shows its favourites by all the same, from the failure on (BACKLOG P2-451)
        expect(crawler.keepsProblemList()).toBe(false);
        expect(crawler.keptProblemList()).toHaveLength(150);

        // A minute after the failure, to the millisecond: a download of its own, which fails too
        vi.setSystemTime(NOW + 2 * DAY + MINUTE);
        expect(await crawler.searchProblems('151')).toEqual([]);
        expect(skipsOf(transport)).toEqual([0, 0, 0, 0, 0, 0]);

        // LeetCode answers again, a minute after that failure
        leetCode = leetCodeListing(151);
        vi.setSystemTime(NOW + 2 * DAY + 2 * MINUTE);

        expect((await crawler.searchProblems('151')).map((problem) => problem.questionId)).toEqual(['151']);
        // Two pages more, and the store holds the new list, dated now
        expect(skipsOf(transport)).toEqual([0, 0, 0, 0, 0, 0, 0, 100]);
        expect(values.get(KEY)).toMatchObject({ fetchedAt: NOW + 2 * DAY + 2 * MINUTE });
        expect(crawler.keepsProblemList()).toBe(true);
        // And the favourites' list is the one LeetCode answered: young, it is asked for first
        expect(crawler.keptProblemList()).toHaveLength(151);
      });

      // BACKLOG P2-450, a human's decision of 2026-12-04. Until it the refresh was tried again at every search, each keystroke's: offline for a
      // morning, a user paid for each the tries of a page — 1.5 to 3 seconds where LeetCode refuses the connection, 46 to 48 seconds where it
      // never answers — before the saved list answered. Now no download starts within a minute of a failure, and the saved list answers at
      // once. Whatever failed the refresh starts the minute — the two failures of the table of "is served whatever failed the refresh",
      // below —; `tries` is what each costs
      it.each([
        ['no connection', 3, () => offline()],
        ['an answer without the list', 1, () => answeringOnePage(null)],
      ] as const)('answers a search from the saved list at once, starting no download, for a minute after the refresh failed with %s', async (_, tries, leetCodeOf) => {
        const { store, values } = fakeStore();
        values.set(KEY, { fetchedAt: NOW, problems: [entry] });
        vi.setSystemTime(NOW + DAY);
        const leetCode = leetCodeOf();
        const crawler = new LeetCodeCrawler({ transport: leetCode, listStore: store, wait: noWait });

        // The first search waits for the download, and that fails
        expect(await crawler.searchProblems('1')).toEqual([entry]);
        expect(leetCode).toHaveBeenCalledTimes(tries);
        // Nothing of the failure reaches the store, and the list served is not kept as a young one: the list of the command goes on saying
        // that a search waits for LeetCode (BACKLOG P2-49) — and shows its favourites by that same list all the same (BACKLOG P2-451)
        expect(values.get(KEY)).toEqual({ fetchedAt: NOW, problems: [entry] });
        expect(crawler.keepsProblemList()).toBe(false);
        expect(crawler.keptProblemList()).toEqual([entry]);

        // One millisecond short of the minute: asked for nothing, by a search and by fetchProblemList() alike
        vi.setSystemTime(NOW + DAY + LIST_RETRY_PAUSE_MS - 1);
        expect(await crawler.searchProblems('1')).toEqual([entry]);
        expect(await crawler.fetchProblemList()).toEqual([entry]);
        expect(crawler.keptProblemList()).toEqual([entry]);
        expect(leetCode).toHaveBeenCalledTimes(tries);

        // At the minute: a download starts, fails the same way, and the minute begins again from that failure
        vi.setSystemTime(NOW + DAY + LIST_RETRY_PAUSE_MS);
        expect(await crawler.searchProblems('1')).toEqual([entry]);
        expect(leetCode).toHaveBeenCalledTimes(2 * tries);
        expect(await crawler.searchProblems('1')).toEqual([entry]);
        expect(leetCode).toHaveBeenCalledTimes(2 * tries);
        expect(values.get(KEY)).toEqual({ fetchedAt: NOW, problems: [entry] });
        // The favourites' list is the saved one after that failure too
        expect(crawler.keptProblemList()).toEqual([entry]);
      });

      it('is a failure of a refresh run on purpose too: the search after it asks LeetCode for nothing, while the command asks whenever it is run', async () => {
        const { store, values } = fakeStore();
        values.set(KEY, { fetchedAt: NOW, problems: [entry] });
        vi.setSystemTime(NOW + DAY);
        const leetCode = offline();
        const crawler = new LeetCodeCrawler({ transport: leetCode, listStore: store, wait: noWait });

        // "LeetCode: Refresh Problem List", which reports the failure (src/refreshList.ts)
        expect(await rejectionOf(crawler.refreshProblemList())).toMatchObject({ kind: 'network' });
        // From that failure on the saved list is the favourites', before any search was answered from it (BACKLOG P2-451)
        expect(crawler.keptProblemList()).toEqual([entry]);
        expect(await crawler.searchProblems('1')).toEqual([entry]);
        expect(leetCode).toHaveBeenCalledTimes(3);

        // Run again at once, it asks LeetCode again and reports the failure again: run on purpose, it is the user's way to make the
        // extension try. The search after that failure is held back for its minute
        expect(await rejectionOf(crawler.refreshProblemList())).toMatchObject({ kind: 'network' });
        expect(leetCode).toHaveBeenCalledTimes(6);
        expect(await crawler.searchProblems('1')).toEqual([entry]);
        expect(leetCode).toHaveBeenCalledTimes(6);
      });

      it('is no failure when the download was cancelled: the search after a refresh cancelled asks LeetCode, and is held back only once a download has failed', async () => {
        const { store, values } = fakeStore();
        values.set(KEY, { fetchedAt: NOW, problems: [entry] });
        vi.setSystemTime(NOW + DAY);
        let release: () => void = () => undefined;
        const gate = new Promise<void>((resolveGate) => { release = resolveGate; });
        let inFlight: () => void = () => undefined;
        const firstPage = new Promise<void>((resolve) => { inFlight = resolve; });
        const transport = vi.fn<Transport>(async () => {
          inFlight();
          await gate;
          throw new Error('Network Error');
        });
        const crawler = new LeetCodeCrawler({ transport, listStore: store, wait: noWait });
        // A token as VS Code's hands one out (BACKLOG P2-98): `cancel()` calls its listener once
        let cancel: () => void = () => undefined;
        const cancellation: ListCancellation = {
          isCancellationRequested: false,
          onCancellationRequested: (listener) => {
            cancel = () => listener();
            return { dispose: () => undefined };
          },
        };

        // The refresh of the command, cancelled while its first page is on its way. A turn of the loop more, so that the download's
        // own end — which the call rejected before — is over too
        const refresh = crawler.refreshProblemList(cancellation);
        await firstPage;
        expect(transport).toHaveBeenCalledTimes(1);
        cancel();
        expect(await rejectionOf(refresh)).toMatchObject({ kind: 'cancelled' });
        await new Promise<void>((resolve) => { setTimeout(resolve, 0); });
        expect(transport).toHaveBeenCalledTimes(1);
        // No failure of LeetCode's, so no list for the favourites either (BACKLOG P2-451)
        expect(crawler.keptProblemList()).toBeUndefined();

        // The next search downloads: a cancelled download is no failure of LeetCode's, and nothing holds the search back. That download
        // fails, and the search is answered from the saved list
        release();
        expect(await crawler.searchProblems('1')).toEqual([entry]);
        expect(transport).toHaveBeenCalledTimes(4);
        expect(crawler.keptProblemList()).toEqual([entry]);
        // Now a download has failed: the minute after it, no search asks
        expect(await crawler.searchProblems('1')).toEqual([entry]);
        expect(transport).toHaveBeenCalledTimes(4);
        expect(values.get(KEY)).toEqual({ fetchedAt: NOW, problems: [entry] });
      });

      it('holds no search back once the clock reads before the failure: that failure is dated in the future, as a list fetched then is no young one', async () => {
        const { store, values } = fakeStore();
        // Forty days old, so that a clock put back by a minute makes it no young one
        values.set(KEY, { fetchedAt: NOW - 40 * DAY, problems: [entry] });
        vi.setSystemTime(NOW + DAY);
        const leetCode = offline();
        const crawler = new LeetCodeCrawler({ transport: leetCode, listStore: store, wait: noWait });

        expect(await crawler.searchProblems('1')).toEqual([entry]);
        expect(leetCode).toHaveBeenCalledTimes(3);

        // The clock put back by a minute: the search downloads, and is not held for as long as the clock is behind
        vi.setSystemTime(NOW + DAY - MINUTE);
        expect(await crawler.searchProblems('1')).toEqual([entry]);
        expect(leetCode).toHaveBeenCalledTimes(6);
      });

      it('is the list in memory too: a crawler with no store answers at once, after a download of its own failed', async () => {
        const transport = vi.fn<Transport>(leetCodeListing(1));
        const crawler = new LeetCodeCrawler({ transport, wait: noWait });
        const fetched = await crawler.fetchProblemList();
        vi.setSystemTime(NOW + DAY);
        transport.mockRejectedValue(new Error('Network Error'));

        // A day later: the download of one page, three tries, and the list in memory answers; then no request more
        expect(await crawler.searchProblems('1')).toEqual(fetched);
        expect(transport).toHaveBeenCalledTimes(4);
        expect(await crawler.searchProblems('1')).toEqual(fetched);
        expect(transport).toHaveBeenCalledTimes(4);
      });

      it('gives way to a list another window stored meanwhile, as any search does: that one is served, the saved one not', async () => {
        const { store } = fakeStore();
        await new LeetCodeCrawler({ transport: vi.fn<Transport>(leetCodeListing(150)), listStore: store }).fetchProblemList();
        vi.setSystemTime(NOW + 2 * DAY);
        const leetCode = offline();
        const crawler = new LeetCodeCrawler({ transport: leetCode, listStore: store, wait: noWait });
        expect(await crawler.searchProblems('151')).toEqual([]);
        expect(leetCode).toHaveBeenCalledTimes(3);
        expect(crawler.keptProblemList()).toHaveLength(150);

        // Another window refreshes the list in the minute of that failure, and LeetCode answers it: a problem published since is in
        vi.setSystemTime(NOW + 2 * DAY + 1000);
        await new LeetCodeCrawler({ transport: vi.fn<Transport>(leetCodeListing(151)), listStore: store }).refreshProblemList();

        expect((await crawler.searchProblems('151')).map((problem) => problem.questionId)).toEqual(['151']);
        expect(leetCode).toHaveBeenCalledTimes(3);
        expect(crawler.keepsProblemList()).toBe(true);
        // And that young list is the favourites' in its turn, with its problem published since
        expect(crawler.keptProblemList()).toHaveLength(151);

        // A day after that list, no download of this crawler's having ended well since the failure: the note of it stands, and that list —
        // the one saved now — is the favourites' still, not the favourites as kept (BACKLOG P2-463's corollary). The asking starts none
        vi.setSystemTime(NOW + 3 * DAY + 2000);
        expect(crawler.keepsProblemList()).toBe(false);
        expect(crawler.keptProblemList()).toHaveLength(151);
        expect(leetCode).toHaveBeenCalledTimes(3);
      });

      // The pause is for a search that has a list to answer from. With none saved there is nothing to answer with — the loop's reading of the
      // decision, for a human to ratify (BACKLOG P2-461): the search downloads and fails as before, its failure its own each time
      it('holds back no search with no list saved: nothing answers for it, so each search downloads and fails as before', async () => {
        const leetCode = offline();
        const crawler = new LeetCodeCrawler({ transport: leetCode, listStore: fakeStore().store, wait: noWait });

        expect(await rejectionOf(crawler.searchProblems('1'))).toMatchObject({ kind: 'network' });
        expect(await rejectionOf(crawler.searchProblems('1'))).toMatchObject({ kind: 'network' });
        // Each search's download, its first page three times
        expect(leetCode).toHaveBeenCalledTimes(6);
      });

      it('is the one fetched later when memory and the store each keep one, as for a list younger than a day (BACKLOG P2-57)', async () => {
        const { store, values } = fakeStore();
        const transport = vi.fn<Transport>(leetCodeListing(150));
        const mine = new LeetCodeCrawler({ transport, listStore: store, wait: noWait });
        await mine.fetchProblemList();
        // Another window refreshed a minute on: the store holds its list, with a problem published since; this memory does not
        vi.setSystemTime(NOW + 60_000);
        await new LeetCodeCrawler({ transport: vi.fn<Transport>(leetCodeListing(151)), listStore: store }).refreshProblemList();
        const newer = values.get(KEY);
        expect(newer).toMatchObject({ fetchedAt: NOW + 60_000 });
        expect((newer as { problems: unknown[] }).problems).toHaveLength(151);

        // Two days on from the crawler's own list, LeetCode cannot be reached
        vi.setSystemTime(NOW + 2 * DAY);
        transport.mockRejectedValue(new Error('Network Error'));

        expect((await mine.searchProblems('151')).map((problem) => problem.questionId)).toEqual(['151']);
        expect(skipsOf(transport)).toEqual([0, 100, 0, 0, 0]);
        // The favourites' list is that one too, for the same reason
        expect(mine.keptProblemList()).toHaveLength(151);
      });

      // The loop's reading of the decision — "when a refresh fails" —: no failure is told apart, an answer of another shape not either.
      // A human may decide otherwise. Each LeetCode is stated first to fail a search that has no list saved
      it.each([
        ['no connection', 'network', () => offline()],
        ['an answer without the list', 'blocked', () => answeringOnePage(null)],
      ] as const)('is served whatever failed the refresh: %s', async (_, kind, leetCodeOf) => {
        const leetCode = leetCodeOf();
        const nothing = new LeetCodeCrawler({ transport: leetCode, listStore: fakeStore().store, wait: noWait });
        expect(await rejectionOf(nothing.searchProblems('1'))).toMatchObject({ kind });

        const { store, values } = fakeStore();
        values.set(KEY, { fetchedAt: NOW, problems: [entry] });
        vi.setSystemTime(NOW + DAY);
        const saved = new LeetCodeCrawler({ transport: leetCode, listStore: store, wait: noWait });

        expect(await saved.searchProblems('1')).toEqual([entry]);
      });

      it('is none when the store holds a value of another shape: the search rejects with the error of the refresh', async () => {
        const { store, values } = fakeStore();
        values.set(KEY, { fetchedAt: NOW, problems: { 0: entry } });
        vi.setSystemTime(NOW + DAY);

        const error = await rejectionOf(new LeetCodeCrawler({ transport: offline(), listStore: store, wait: noWait }).searchProblems('1'));

        expect(error).toMatchObject({ kind: 'network' });
      });

      it('is what fetchProblemList() resolves with, whole and a list of its own', async () => {
        const { store } = fakeStore();
        await new LeetCodeCrawler({ transport: vi.fn<Transport>(leetCodeListing(150)), listStore: store }).fetchProblemList();
        vi.setSystemTime(NOW + 2 * DAY);
        const crawler = new LeetCodeCrawler({ transport: offline(), listStore: store, wait: noWait });

        const mine = await crawler.fetchProblemList();
        mine[0].title = 'Changed';

        expect(mine).toHaveLength(150);
        expect(mine.at(-1)?.questionId).toBe('150');
        expect((await crawler.fetchProblemList())[0].title).toBe('Problem 1');
        expect((await crawler.searchProblems('1'))[0].title).toBe('Problem 1');
      });

      it('answers every search that shared the one failed download from the saved list', async () => {
        const { store, values } = fakeStore();
        values.set(KEY, { fetchedAt: NOW, problems: [entry] });
        vi.setSystemTime(NOW + DAY);
        const leetCode = offline();
        const crawler = new LeetCodeCrawler({ transport: leetCode, listStore: store, wait: noWait });

        const found = await Promise.all([crawler.searchProblems('1'), crawler.searchProblems('Two')]);

        expect(found).toEqual([[entry], [entry]]);
        // One download for both searches, its first page three times
        expect(skipsOf(leetCode)).toEqual([0, 0, 0]);
      });

      // A rejection that is no LeetCodeError is a defect of the crawler's — here an answer that cannot be read past its request, which only
      // an injected transport can give —: it is thrown on as it was, and the saved list does not hide it. With no list saved too, for the
      // control: the same answer fails a search the same way
      it.each([
        ['with no list saved', false],
        ['with a list saved', true],
      ] as const)('is not served for a rejection that is no LeetCodeError, %s', async (_, saved) => {
        const { store, values } = fakeStore();
        if (saved) {
          values.set(KEY, { fetchedAt: NOW, problems: [entry] });
        }
        vi.setSystemTime(NOW + DAY);
        const broken = vi.fn<Transport>(async () => ({
          data: {
            get problemsetQuestionList(): never {
              throw new Error('The answer cannot be read.');
            },
          },
        }));

        const crawler = new LeetCodeCrawler({ transport: broken, listStore: store, wait: noWait });
        const error = await rejectionOf(crawler.searchProblems('1'));

        expect(error).toBeInstanceOf(Error);
        expect(error).not.toBeInstanceOf(LeetCodeError);
        expect(error).toMatchObject({ message: 'The answer cannot be read.' });
        // Asked once: an answer read past its request is not one a retry is for
        expect(broken).toHaveBeenCalledTimes(1);
        // The next search gets the defect again: it is no failure of LeetCode's, to answer that search from the saved list by (BACKLOG P2-450)
        expect(await rejectionOf(crawler.searchProblems('1'))).toMatchObject({ message: 'The answer cannot be read.' });
        expect(broken).toHaveBeenCalledTimes(2);
      });
    });

    // BACKLOG P2-98's clock — every timer faked —, for the one failure that needs it: the download's cap
    describe('on fake timers', () => {
      beforeEach(() => {
        vi.useFakeTimers();
      });

      afterEach(() => {
        vi.useRealTimers();
      });

      it('is served when the download ends at the cap of 2 minutes: nothing is kept, and no timer is left', async () => {
        const kept = { fetchedAt: Date.now() - DAY, problems: [entry] };
        const update = vi.fn<ProblemListStore['update']>(async () => undefined);
        // The store hands the list back as JSON keeps it, as `globalState` does
        const store: ProblemListStore = { get: () => JSON.parse(JSON.stringify(kept)), update };
        const transport = vi.fn<Transport>(() => new Promise(() => undefined));
        const crawler = new LeetCodeCrawler({ transport, listStore: store, requestTimeoutSeconds: () => 600 });
        const search = crawler.searchProblems('1');
        search.catch(() => undefined);
        let settled = false;
        search.then(() => { settled = true; }, () => { settled = true; });

        await vi.advanceTimersByTimeAsync(PROBLEM_LIST_DEADLINE_MS - 1);
        expect(settled).toBe(false);

        await vi.advanceTimersByTimeAsync(1);
        await expect(search).resolves.toEqual([entry]);
        // The request on its way was asked for once and aborted at the cap
        expect(transport).toHaveBeenCalledTimes(1);
        expect(update).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(0);
        expect(crawler.keepsProblemList()).toBe(false);
      });

      // BACKLOG P2-450: the cap's timeout is a failure like any other. For a minute after it no search asks LeetCode, each answered from the
      // saved list at once; at the minute a search downloads again, and the cap ends that download the same way
      it('and for a minute after that timeout no search asks LeetCode; at the minute one downloads again, and is served the same way at the cap', async () => {
        const kept = { fetchedAt: Date.now() - DAY, problems: [entry] };
        const store: ProblemListStore = { get: () => JSON.parse(JSON.stringify(kept)), update: async () => undefined };
        const transport = vi.fn<Transport>(() => new Promise(() => undefined));
        const crawler = new LeetCodeCrawler({ transport, listStore: store, requestTimeoutSeconds: () => 600 });
        const first = crawler.searchProblems('1');
        await vi.advanceTimersByTimeAsync(PROBLEM_LIST_DEADLINE_MS);
        await expect(first).resolves.toEqual([entry]);
        expect(transport).toHaveBeenCalledTimes(1);

        // One millisecond short of the minute after the failure: asked for nothing, and answered without a timer's passing
        await vi.advanceTimersByTimeAsync(LIST_RETRY_PAUSE_MS - 1);
        await expect(crawler.searchProblems('1')).resolves.toEqual([entry]);
        expect(transport).toHaveBeenCalledTimes(1);

        // At the minute: a download of its own — the request is asked for at once —, which the cap ends
        await vi.advanceTimersByTimeAsync(1);
        const again = crawler.searchProblems('1');
        await vi.advanceTimersByTimeAsync(0);
        expect(transport).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(PROBLEM_LIST_DEADLINE_MS);
        await expect(again).resolves.toEqual([entry]);
        expect(transport).toHaveBeenCalledTimes(2);
        expect(vi.getTimerCount()).toBe(0);
      });
    });

    it('gives every caller a list of its own: what a caller changes is in no later list, and not in the store', async () => {
      const { store, values } = fakeStore();
      const crawler = new LeetCodeCrawler({ transport: vi.fn<Transport>(leetCodeListing(150)), listStore: store });
      const mine = await crawler.fetchProblemList();

      mine[0].title = 'Changed';
      mine.pop();

      expect(mine[0].title).toBe('Changed');
      expect((await crawler.fetchProblemList())[0].title).toBe('Problem 1');
      const stored = (values.get(KEY) as { problems: { title: string }[] }).problems;
      expect(stored).toHaveLength(150);
      expect(stored[0].title).toBe('Problem 1');
    });

    it('a store that cannot keep the list is no failure of the fetch: the list is resolved with, and kept in memory', async () => {
      const update = vi.fn<ProblemListStore['update']>().mockRejectedValue(new Error('The storage is full.'));
      const store: ProblemListStore = { get: () => undefined, update };
      const transport = vi.fn<Transport>(leetCodeListing(150));
      const crawler = new LeetCodeCrawler({ transport, listStore: store });

      const problems = await crawler.fetchProblemList();

      expect(problems).toHaveLength(150);
      expect(await crawler.fetchProblemList()).toEqual(problems);
      expect(transport).toHaveBeenCalledTimes(2);
      expect(update).toHaveBeenCalledTimes(1);
    });

    it('clearCache() forgets the list in memory alone: with a store, the next call is answered from there', async () => {
      const { store } = fakeStore();
      const transport = vi.fn<Transport>(leetCodeListing(150));
      const crawler = new LeetCodeCrawler({ transport, listStore: store });
      await crawler.fetchProblemList();

      crawler.clearCache();
      await crawler.fetchProblemList();

      expect(transport).toHaveBeenCalledTimes(2);
    });

    // BACKLOG P2-122. The favourites of the list are shown before anything is typed, with the titles and the difficulties the kept
    // problem list holds for their slugs: `keptProblemList()` says what is kept, from memory or from the store, and asks LeetCode for
    // nothing — no download is waited for there, and none is started. What the list does with it is in src/test/suite/pickProblem.test.ts
    describe('keptProblemList', () => {
      it('is the list a call fetched, with LeetCode not asked again', async () => {
        const transport = vi.fn<Transport>(leetCodeListing(250));
        const crawler = new LeetCodeCrawler({ transport });
        await crawler.fetchProblemList();

        const kept = crawler.keptProblemList();

        expect(kept).toEqual(await crawler.fetchProblemList());
        expect(kept).toHaveLength(250);
        expect(transport).toHaveBeenCalledTimes(3);
      });

      it('is read from the store by a later activation, kept in memory from then on, and not stored again', async () => {
        const { store, values, update } = fakeStore();
        const problems = await new LeetCodeCrawler({ transport: vi.fn<Transport>(leetCodeListing(150)), listStore: store }).fetchProblemList();
        const read = vi.spyOn(store, 'get');
        const later = vi.fn<Transport>(leetCodeListing(150));
        const crawler = new LeetCodeCrawler({ transport: later, listStore: store });

        const kept = crawler.keptProblemList();
        // Kept in memory from then on: the store holding nothing any more, the next call is answered still
        values.clear();
        const again = crawler.keptProblemList();

        expect(later).not.toHaveBeenCalled();
        expect(kept).toEqual(problems);
        expect(again).toEqual(problems);
        // The store was asked at each call, for a list fetched later (BACKLOG P2-57); nothing was stored again
        expect(read).toHaveBeenCalledTimes(2);
        expect(update).toHaveBeenCalledTimes(1);
      });

      it('is undefined while nothing is kept, and starts no download: no list was fetched, or clearCache() forgot it and there is no store', async () => {
        const transport = vi.fn<Transport>(leetCodeListing(150));
        const crawler = new LeetCodeCrawler({ transport, wait: noWait });

        expect(crawler.keptProblemList()).toBeUndefined();
        expect(transport).not.toHaveBeenCalled();
        await crawler.fetchProblemList();
        crawler.clearCache();

        expect(crawler.keptProblemList()).toBeUndefined();
        // The download the fetch made, and no other: two pages
        expect(transport).toHaveBeenCalledTimes(2);
      });

      it('is the store\'s list again after clearCache(), which forgets the list in memory alone', async () => {
        const { store } = fakeStore();
        const transport = vi.fn<Transport>(leetCodeListing(150));
        const crawler = new LeetCodeCrawler({ transport, listStore: store });
        const fetched = await crawler.fetchProblemList();

        crawler.clearCache();

        expect(crawler.keptProblemList()).toEqual(fetched);
        expect(transport).toHaveBeenCalledTimes(2);
      });

      it.each([
        ['a day old', DAY],
        ['three days old', 3 * DAY],
      ])('is undefined for a list %s, in memory and in the store, and starts no download', async (_, age) => {
        const { store } = fakeStore();
        const sameCrawler = new LeetCodeCrawler({ transport: vi.fn<Transport>(leetCodeListing(150)), listStore: store });
        await sameCrawler.fetchProblemList();
        const later = vi.fn<Transport>(leetCodeListing(150));
        vi.setSystemTime(NOW + age);

        expect(sameCrawler.keptProblemList()).toBeUndefined();
        expect(new LeetCodeCrawler({ transport: later, listStore: store }).keptProblemList()).toBeUndefined();
        expect(later).not.toHaveBeenCalled();
      });

      it('is undefined for a stored list of another shape, as one is not fetched from', () => {
        const { store, values } = fakeStore();
        // Stated first, so that the list below is undefined for the shape and not for a store that holds nothing
        values.set(KEY, { fetchedAt: NOW, problems: [entry] });
        expect(new LeetCodeCrawler({ listStore: store }).keptProblemList()).toEqual([entry]);
        values.set(KEY, { fetchedAt: NOW, problems: { 0: entry } });

        expect(new LeetCodeCrawler({ listStore: store }).keptProblemList()).toBeUndefined();
      });

      it('is undefined while a download is on its way, and the list once it has arrived', async () => {
        let release: () => void = () => undefined;
        const gate = new Promise<void>((resolve) => { release = resolve; });
        let arrived: () => void = () => undefined;
        const firstPage = new Promise<void>((resolve) => { arrived = resolve; });
        const leetCode = leetCodeListing(150);
        const transport = vi.fn<Transport>(async (query, variables) => {
          // The first page waits for the spec; the second follows at once
          if ((variables as { skip: number }).skip === 0) {
            arrived();
            await gate;
          }
          return leetCode(query, variables);
        });
        const crawler = new LeetCodeCrawler({ transport });

        const download = crawler.fetchProblemList();
        await firstPage;
        expect(crawler.keptProblemList()).toBeUndefined();
        release();
        const problems = await download;

        expect(crawler.keptProblemList()).toEqual(problems);
        expect(problems).toHaveLength(150);
      });

      it('is a list of its own: what the caller changes is in no later call, and in no search', async () => {
        const { store, values } = fakeStore();
        const crawler = new LeetCodeCrawler({ transport: vi.fn<Transport>(leetCodeListing(150)), listStore: store });
        await crawler.fetchProblemList();

        const mine = crawler.keptProblemList() ?? [];
        mine[0].title = 'Changed';
        mine.pop();

        expect((await crawler.searchProblems('1', 1))[0].title).toBe('Problem 1');
        expect(crawler.keptProblemList()).toHaveLength(150);
        expect((values.get(KEY) as { problems: unknown[] }).problems).toHaveLength(150);
      });

      // BACKLOG P2-451, a human's decision of 2026-12-04. Since BACKLOG P2-48 a search is answered from the list saved once LeetCode cannot refresh a
      // list a day old, and the favourites went on shown as they were kept — without the list's difficulty and Premium mark — until a young list
      // was kept again: offline for as long as LeetCode is unreachable. Now the list a failed download serves in LeetCode's place is handed out
      // from the failure on, until a download ends well. `keepsProblemList()` is as it was, false for that list, so the list of the command goes
      // on saying that a search waits for LeetCode (BACKLOG P2-49). What the list shows by it is the command's (src/test/unit/pickProblem.test.ts)
      describe('after a download of the list failed', () => {
        /** A LeetCode that cannot be reached: every request fails before an answer, and the first page is sent three times (BACKLOG P1-7). */
        const offline = () => vi.fn<Transport>().mockRejectedValue(new Error('Network Error'));

        /** Lets what was started reach LeetCode's transport. The clock alone is faked here, so this is a real turn of the event loop. */
        function asked(): Promise<void> {
          return new Promise((resolve) => setImmediate(resolve));
        }

        it.each([
          ['a day old', DAY],
          ['forty days old', 40 * DAY],
        ])('is the list saved, %s, that answered a search in place of the list LeetCode did not deliver, from the failure on: LeetCode is asked for nothing', async (_, age) => {
          const { store, values } = fakeStore();
          values.set(KEY, { fetchedAt: NOW, problems: [entry] });
          vi.setSystemTime(NOW + age);
          // A download asked for past the minute of the failure waits for the spec on each of its tries, as it would on LeetCode
          let waiting = false;
          let release: () => void = () => undefined;
          const gate = new Promise<void>((resolveGate) => { release = resolveGate; });
          const leetCode = vi.fn<Transport>(async () => {
            if (waiting) {
              await gate;
            }
            throw new Error('Network Error');
          });
          const crawler = new LeetCodeCrawler({ transport: leetCode, listStore: store, wait: noWait });
          // Stated first: until a download failed, the list is nobody's, and a favourite is as it was kept
          expect(crawler.keptProblemList()).toBeUndefined();

          expect(await crawler.searchProblems('1')).toEqual([entry]);
          expect(leetCode).toHaveBeenCalledTimes(3);
          // Within the minute of the failure: the list the search was answered from, and a list of its own
          const mine = crawler.keptProblemList() ?? [];
          expect(mine).toEqual([entry]);
          mine[0].title = 'Changed';
          expect((values.get(KEY) as { problems: { title: string }[] }).problems[0].title).toBe('Two Sum');
          expect(crawler.keptProblemList()).toEqual([entry]);
          expect(crawler.keepsProblemList()).toBe(false);

          // Past the minute: a search downloads again, and its first page is on its way. The saved list is the favourites' meanwhile, and
          // the asking adds no request
          vi.setSystemTime(NOW + age + LIST_RETRY_PAUSE_MS);
          waiting = true;
          const next = crawler.searchProblems('1');
          await asked();
          expect(leetCode).toHaveBeenCalledTimes(4);
          expect(crawler.keptProblemList()).toEqual([entry]);
          expect(leetCode).toHaveBeenCalledTimes(4);
          // That download fails too — its three tries —: the list is the favourites' after it, as it was before
          release();
          expect(await next).toEqual([entry]);
          expect(crawler.keptProblemList()).toEqual([entry]);
          expect(leetCode).toHaveBeenCalledTimes(6);

          // The list forgotten in memory (`clearCache()`): the store hands the saved one back, and the time of the failure stays
          crawler.clearCache();
          expect(crawler.keptProblemList()).toEqual([entry]);
        });

        it('is so in the crawler that met the failure alone: a later activation answers undefined until one of its own downloads fails', async () => {
          const { store, values } = fakeStore();
          values.set(KEY, { fetchedAt: NOW, problems: [entry] });
          vi.setSystemTime(NOW + 2 * DAY);
          const leetCode = offline();
          const first = new LeetCodeCrawler({ transport: leetCode, listStore: store, wait: noWait });

          expect(await first.searchProblems('1')).toEqual([entry]);
          expect(first.keptProblemList()).toEqual([entry]);

          const later = new LeetCodeCrawler({ transport: leetCode, listStore: store, wait: noWait });
          expect(later.keptProblemList()).toBeUndefined();
          expect(await later.searchProblems('1')).toEqual([entry]);
          expect(later.keptProblemList()).toEqual([entry]);
          // Each crawler's download, its first page three times
          expect(leetCode).toHaveBeenCalledTimes(6);
        });

        it('is the list in memory too, with no store, until clearCache() forgets it', async () => {
          const transport = vi.fn<Transport>(leetCodeListing(150));
          const crawler = new LeetCodeCrawler({ transport, wait: noWait });
          await crawler.fetchProblemList();
          vi.setSystemTime(NOW + 2 * DAY);
          transport.mockRejectedValue(new Error('Network Error'));
          expect((await crawler.searchProblems('8', 3)).map((problem) => problem.questionId)).toEqual(['8', '80', '81']);

          expect(crawler.keptProblemList()).toHaveLength(150);
          expect(crawler.keepsProblemList()).toBe(false);
          // The list in memory alone is the saved one here: forgotten, there is nothing to hand out
          crawler.clearCache();
          expect(crawler.keptProblemList()).toBeUndefined();
        });

        it('is undefined with no list saved: a failed download leaves nothing to hand out, and the asking starts none', async () => {
          const leetCode = offline();
          const crawler = new LeetCodeCrawler({ transport: leetCode, listStore: fakeStore().store, wait: noWait });

          expect(await rejectionOf(crawler.searchProblems('1'))).toMatchObject({ kind: 'network' });

          expect(crawler.keptProblemList()).toBeUndefined();
          expect(leetCode).toHaveBeenCalledTimes(3);
        });

        it('is the list LeetCode delivered once a download ends well — a store that cannot keep it apart —, and undefined a day after that with no failure since', async () => {
          const { store, values, update } = fakeStore();
          values.set(KEY, { fetchedAt: NOW, problems: [entry] });
          vi.setSystemTime(NOW + 2 * DAY);
          let leetCode: Transport = offline();
          const transport = vi.fn<Transport>((query, variables) => leetCode(query, variables));
          const crawler = new LeetCodeCrawler({ transport, listStore: store, wait: noWait });
          expect(await crawler.searchProblems('1')).toEqual([entry]);
          expect(crawler.keptProblemList()).toEqual([entry]);

          // LeetCode answers the next download: its list — one problem, `Problem 1` — is kept in memory, the store failing to keep
          // it, and is the favourites' as any young list is. The failure is forgotten with the list kept, not with the store's write
          leetCode = leetCodeListing(1);
          update.mockRejectedValueOnce(new Error('The storage is full.'));
          vi.setSystemTime(NOW + 2 * DAY + MINUTE);
          const delivered = [{ questionId: '1', title: 'Problem 1', titleSlug: 'problem-1', difficulty: 'Easy', paidOnly: false }];
          expect(await crawler.searchProblems('1')).toEqual(delivered);
          expect(crawler.keptProblemList()).toEqual(delivered);
          expect(crawler.keepsProblemList()).toBe(true);

          // A day after that, with no failure since: nobody's, as after any fetch — no list stands in for one LeetCode delivered,
          // and the store still holds the list saved
          vi.setSystemTime(NOW + 3 * DAY + MINUTE);
          expect(crawler.keptProblemList()).toBeUndefined();
          // The failed download's three tries, and the download LeetCode answered: one page
          expect(transport).toHaveBeenCalledTimes(4);
          expect(values.get(KEY)).toEqual({ fetchedAt: NOW, problems: [entry] });
        });

        it('is the saved list after a failure the clock reads before: the clock was put back, and the failure is a failure still', async () => {
          const { store, values } = fakeStore();
          // Forty days old, so that a clock put back by a minute makes it no young one
          values.set(KEY, { fetchedAt: NOW - 40 * DAY, problems: [entry] });
          vi.setSystemTime(NOW + DAY);
          const leetCode = offline();
          const crawler = new LeetCodeCrawler({ transport: leetCode, listStore: store, wait: noWait });
          expect(await crawler.searchProblems('1')).toEqual([entry]);

          vi.setSystemTime(NOW + DAY - MINUTE);
          expect(crawler.keptProblemList()).toEqual([entry]);
          expect(leetCode).toHaveBeenCalledTimes(3);
        });

        it("is the saved list after a failure and a download cancelled since: a cancel is no answer of LeetCode's, and the list stands in until one ends well", async () => {
          const { store, values } = fakeStore();
          values.set(KEY, { fetchedAt: NOW, problems: [entry] });
          vi.setSystemTime(NOW + DAY);
          // A download asked for past this point waits for the spec on its first page, as it would on LeetCode
          let waiting = false;
          let release: () => void = () => undefined;
          const gate = new Promise<void>((resolveGate) => { release = resolveGate; });
          const leetCode = vi.fn<Transport>(async () => {
            if (waiting) {
              await gate;
            }
            throw new Error('Network Error');
          });
          const crawler = new LeetCodeCrawler({ transport: leetCode, listStore: store, wait: noWait });
          // A token as VS Code's hands one out (BACKLOG P2-98): `cancel()` calls its listener once
          let cancel: () => void = () => undefined;
          const cancellation: ListCancellation = {
            isCancellationRequested: false,
            onCancellationRequested: (listener) => {
              cancel = () => listener();
              return { dispose: () => undefined };
            },
          };

          // A search's download fails: from its failure on the saved list is the favourites'
          expect(await crawler.searchProblems('1')).toEqual([entry]);
          expect(crawler.keptProblemList()).toEqual([entry]);

          // In the minute after it a refresh run on purpose, cancelled while its first page is on its way: no answer of LeetCode's
          waiting = true;
          const refresh = crawler.refreshProblemList(cancellation);
          await asked();
          expect(leetCode).toHaveBeenCalledTimes(4);
          cancel();
          expect(await rejectionOf(refresh)).toMatchObject({ kind: 'cancelled' });
          // The download's own end, which the call rejected before, is waited for: the stopped download asks for no retry
          release();
          await asked();
          expect(leetCode).toHaveBeenCalledTimes(4);
          // No download has ended well since the failure, the last one having been cancelled: the saved list stands in as before
          expect(crawler.keptProblemList()).toEqual([entry]);
          expect(crawler.keepsProblemList()).toBe(false);
        });

        it('is the young list, where one is kept, before the list saved: one the store dates later still stands not in its place', async () => {
          const leetCode = vi.fn<Transport>(leetCodeListing(1));
          const { store, values } = fakeStore();
          const crawler = new LeetCodeCrawler({ transport: leetCode, listStore: store, wait: noWait });
          // This window's list, fetched now and kept in memory; in the store one dated a day on — another window's, and the clock put back
          // since —; and a refresh that fails, so that a failure stands
          const young = await crawler.fetchProblemList();
          values.set(KEY, { fetchedAt: NOW + DAY, problems: [entry] });
          leetCode.mockRejectedValue(new Error('Network Error'));
          expect(await rejectionOf(crawler.refreshProblemList())).toMatchObject({ kind: 'network' });

          // The favourites' list is the young one, and it stays in memory: the two readers the other way round keep the store's in its place
          expect(crawler.keptProblemList()).toEqual(young);
          expect(crawler.keepsProblemList()).toBe(true);
        });
      });
    });

    // BACKLOG P2-49. Whether the crawler keeps LeetCode's problem list, asked without the list: a search answers from a kept list at once, and
    // with none kept it downloads the list first, as the first search of a day does. The list of "LeetCode: Fetch Problem" asks this as a search
    // is asked, and says that it waits for the download while this is false (src/test/unit/pickProblem.test.ts)
    describe('keepsProblemList', () => {
      it('is false while nothing is kept, and starts no download', () => {
        const transport = vi.fn<Transport>(leetCodeListing(150));
        const crawler = new LeetCodeCrawler({ transport });

        expect(crawler.keepsProblemList()).toBe(false);
        expect(transport).not.toHaveBeenCalled();
      });

      /** A page of LeetCode's that waits for the spec: `wait()` is what it waits on, and `answer()` lets it go. */
      function heldPage(): { wait(): Promise<void>; answer(): void } {
        let release: () => void = () => undefined;
        const gate = new Promise<void>((resolve) => { release = resolve; });
        return { wait: () => gate, answer: release };
      }

      /** Lets what was started reach LeetCode's transport. The clock alone is faked here, so this is a real turn of the event loop. */
      function asked(): Promise<void> {
        return new Promise((resolve) => setImmediate(resolve));
      }

      it('is false while a search waits for the download it started, and true once the list is kept', async () => {
        const page = heldPage();
        const leetCode = leetCodeListing(150);
        const transport = vi.fn<Transport>(async (query, variables) => {
          if ((variables as { skip: number }).skip === 0) {
            await page.wait();
          }
          return leetCode(query, variables);
        });
        const crawler = new LeetCodeCrawler({ transport });

        const search = crawler.searchProblems('1', 1);
        await asked();
        expect(transport).toHaveBeenCalledTimes(1);
        expect(crawler.keepsProblemList()).toBe(false);

        page.answer();
        expect((await search).map((problem) => problem.title)).toEqual(['Problem 1']);
        expect(crawler.keepsProblemList()).toBe(true);
        // The download's two pages, and no request more for the search
        expect(transport).toHaveBeenCalledTimes(2);
      });

      it.each([
        ['nothing is kept', false],
        ['a list younger than a day is kept', true],
      ] as const)('while a refresh is on its way and %s, says just that, and is true once the refresh is over', async (_, kept) => {
        const page = heldPage();
        const leetCode = leetCodeListing(150);
        let refreshing = false;
        const transport = vi.fn<Transport>(async (query, variables) => {
          // The refresh's first page alone waits for the spec
          if (refreshing && (variables as { skip: number }).skip === 0) {
            await page.wait();
          }
          return leetCode(query, variables);
        });
        const crawler = new LeetCodeCrawler({ transport });
        if (kept) {
          await crawler.fetchProblemList();
        }

        refreshing = true;
        const refresh = crawler.refreshProblemList();
        await asked();
        expect(transport.mock.calls.length).toBe(kept ? 3 : 1);
        expect(crawler.keepsProblemList()).toBe(kept);

        page.answer();
        await refresh;
        expect(crawler.keepsProblemList()).toBe(true);
      });

      it.each([
        ['in memory', false],
        ['in the store, read by a later activation', true],
      ] as const)('is true for a list younger than a day kept %s, and false once it is a day old', async (_, fromStore) => {
        const { store } = fakeStore();
        const transport = vi.fn<Transport>(leetCodeListing(150));
        const first = new LeetCodeCrawler({ transport, listStore: fromStore ? store : undefined });
        await first.fetchProblemList();
        const crawler = fromStore ? new LeetCodeCrawler({ transport, listStore: store }) : first;
        const requests = transport.mock.calls.length;

        expect(crawler.keepsProblemList()).toBe(true);
        vi.setSystemTime(NOW + DAY);
        expect(crawler.keepsProblemList()).toBe(false);
        // Asking starts no download, at either age
        expect(transport).toHaveBeenCalledTimes(requests);
      });
    });

    // BACKLOG P0-10f. `refreshProblemList()` asks LeetCode for the list again, whatever the crawler keeps in memory and
    // the store hold: a list younger than a day is served until it is a day old, and lacks a problem published since.
    // The command that runs it is in src/refreshList.ts
    describe('refreshProblemList', () => {
      it('asks LeetCode again for a list younger than a day that it keeps in memory, and keeps what came in its place', async () => {
        const transport = vi.fn<Transport>(leetCodeListing(150));
        const crawler = new LeetCodeCrawler({ transport });
        await crawler.fetchProblemList();
        vi.setSystemTime(NOW + DAY - 1);
        // Stated first: one millisecond short of a day, the list is served without a request
        await crawler.fetchProblemList();
        expect(transport).toHaveBeenCalledTimes(2);
        // LeetCode's list grew since
        transport.mockImplementation(leetCodeListing(151));

        const refreshed = await crawler.refreshProblemList();

        // Two pages more, and what they held is the list kept now
        expect(transport).toHaveBeenCalledTimes(4);
        expect(refreshed).toHaveLength(151);
        expect(await crawler.fetchProblemList()).toEqual(refreshed);
        expect(transport).toHaveBeenCalledTimes(4);
      });

      it('asks LeetCode again for a list younger than a day that the store holds: a problem published since is found then, and not before', async () => {
        const { store, values } = fakeStore();
        await new LeetCodeCrawler({ transport: vi.fn<Transport>(leetCodeListing(150)), listStore: store }).fetchProblemList();
        vi.setSystemTime(NOW + DAY - 1);
        // A later activation: its search is answered from the store's list, without a request, and so misses the new problem
        const transport = vi.fn<Transport>(leetCodeListing(151));
        const crawler = new LeetCodeCrawler({ transport, listStore: store });
        expect(await crawler.searchProblems('151')).toEqual([]);
        expect(transport).not.toHaveBeenCalled();

        const refreshed = await crawler.refreshProblemList();

        expect(transport).toHaveBeenCalledTimes(2);
        expect(refreshed).toHaveLength(151);
        expect((await crawler.searchProblems('151')).map(problem => problem.questionId)).toEqual(['151']);
        expect(transport).toHaveBeenCalledTimes(2);
        // The store holds the new list, dated now
        expect(values.get(KEY)).toEqual({ fetchedAt: NOW + DAY - 1, problems: refreshed });
      });

      // A fetch on its way asks LeetCode for the list again already, whatever the store said: a refresh shares it
      // instead of downloading the list a second time
      it('shares a fetch that is on its way, a search\'s included, and calls made while one is share it too', async () => {
        const transport = vi.fn<Transport>(leetCodeListing(250));
        const crawler = new LeetCodeCrawler({ transport });

        // The search starts the download of the list; the two refreshes join it while it is on its way
        const [, refreshed, again] = await Promise.all([crawler.searchProblems('1', 10), crawler.refreshProblemList(), crawler.refreshProblemList()]);

        // One download, of three pages: one of the refresh's own would make six
        expect(transport).toHaveBeenCalledTimes(3);
        expect(refreshed).toHaveLength(250);
        expect(again).toEqual(refreshed);
      });

      // With a store and without one: a search must go on over the list kept so far, and the store must keep it
      it.each([
        ['with no store', false],
        ['with a store', true],
      ])('when the refresh fails, it rejects with that error and the list kept so far stays — %s', async (_, withStore) => {
        const rejection = httpError(429);
        let failing = false;
        const leetCode = leetCodeListing(150);
        const transport = vi.fn<Transport>(async (query, variables) => {
          // The second page: the page before it must not replace the list either
          if (failing && (variables as { skip: number }).skip === 100) {
            throw rejection;
          }
          return leetCode(query, variables);
        });
        const { store, values } = fakeStore();
        const crawler = new LeetCodeCrawler(withStore ? { transport, listStore: store, wait: noWait } : { transport, wait: noWait });
        const kept = await crawler.fetchProblemList();
        const before = values.get(KEY);
        // Stated first, so that the line below compares the store's list to one
        if (withStore) {
          expect(before).toMatchObject({ fetchedAt: NOW });
        }

        failing = true;
        const error = await rejectionOf(crawler.refreshProblemList());

        expect(error).toBeInstanceOf(LeetCodeError);
        expect(error).toMatchObject({ kind: 'rate-limited' });
        expect(error.cause).toBe(rejection);
        // The first page was asked for again and the second failed, three times (BACKLOG P1-7). The list kept so far is served
        // still, without a request
        expect(skipsOf(transport)).toEqual([0, 100, 0, 100, 100, 100]);
        expect(await crawler.fetchProblemList()).toEqual(kept);
        expect(skipsOf(transport)).toEqual([0, 100, 0, 100, 100, 100]);
        expect(values.get(KEY)).toBe(before);
      });

      it('resolves with a list of its own: what the caller changes is in no later search, and not in the store', async () => {
        const { store, values } = fakeStore();
        const crawler = new LeetCodeCrawler({ transport: vi.fn<Transport>(leetCodeListing(150)), listStore: store });

        const mine = await crawler.refreshProblemList();

        mine[0].title = 'Changed';
        mine.pop();

        expect((await crawler.fetchProblemList())[0].title).toBe('Problem 1');
        expect((values.get(KEY) as { problems: unknown[] }).problems).toHaveLength(150);
      });
    });

    // BACKLOG P2-57. Each VS Code window has a crawler of its own, and so a memory of its own; the store is one. A refresh renews the
    // memory of the window that ran it, and the store, and every other window takes the list from the store when it was fetched later
    // than the one in its memory. Two crawlers over one store stand for two windows here; whether one window sees what another
    // stored is for a human to run, the loop's suite opening one window alone
    describe('a list refreshed in another window', () => {
      /**
       * Two crawlers over one store — two windows —, each with the list LeetCode listed at first in its memory: `other` takes
       * it from the store, as a window opened after the first one fetched does. Then LeetCode's list grows by one, a minute on,
       * and `refreshing` refreshes: its memory and the store hold the newer list, `other`'s memory the one from before.
       */
      async function refreshInTheOtherWindow() {
        const { store, values, update } = fakeStore();
        const transport = vi.fn<Transport>(leetCodeListing(150));
        const refreshing = new LeetCodeCrawler({ transport, listStore: store });
        const other = new LeetCodeCrawler({ transport, listStore: store });
        await refreshing.fetchProblemList();
        await other.fetchProblemList();
        vi.setSystemTime(NOW + 60_000);
        transport.mockImplementation(leetCodeListing(151));
        const newer = await refreshing.refreshProblemList();
        return { values, update, transport, refreshing, other, newer };
      }

      it('is taken from the store by the window whose memory is older, which asks LeetCode for nothing and keeps it in memory from then on', async () => {
        const { other, newer, transport, update, values } = await refreshInTheOtherWindow();
        const asked = transport.mock.calls.length;

        const list = await other.fetchProblemList();

        expect(list).toEqual(newer);
        expect(transport.mock.calls.length).toBe(asked);
        // Not stored again — the first window's fetch and its refresh are the two writes —; and kept in memory: with the store
        // cleared, the list is served still
        expect(update).toHaveBeenCalledTimes(2);
        values.clear();
        expect(await other.fetchProblemList()).toEqual(newer);
        expect(transport.mock.calls.length).toBe(asked);
      });

      it('so a search in that window finds the problem published since, without asking LeetCode', async () => {
        const { other, transport } = await refreshInTheOtherWindow();
        const asked = transport.mock.calls.length;

        const found = await other.searchProblems('151');

        expect(found.map(problem => problem.questionId)).toEqual(['151']);
        expect(transport.mock.calls.length).toBe(asked);
      });

      it('and is what that window\'s list shows its favourites by: keptProblemList() answers it, asking LeetCode for nothing too', async () => {
        const { other, newer, transport } = await refreshInTheOtherWindow();
        const asked = transport.mock.calls.length;

        expect(other.keptProblemList()).toEqual(newer);
        expect(transport.mock.calls.length).toBe(asked);
      });

      it('ages from when LeetCode answered it: a day after that, the window that took it fetches the list again', async () => {
        const { other, newer, transport } = await refreshInTheOtherWindow();
        // The list in the window's own memory is a day old now; the one it took was fetched a minute later
        vi.setSystemTime(NOW + DAY);
        expect(await other.fetchProblemList()).toEqual(newer);
        // The first window's fetch and the refresh, two pages each: the second window's own first list came from the store
        expect(transport).toHaveBeenCalledTimes(4);

        vi.setSystemTime(NOW + DAY + 60_000);
        expect(await other.fetchProblemList()).toHaveLength(151);
        // Two pages more: the list was fetched again
        expect(transport).toHaveBeenCalledTimes(6);
      });

      /** A crawler with a store, holding in its memory a list fetched a minute ago; the clock is at NOW, and the store holds that list. */
      async function crawlerWithOlderMemory() {
        const { store, values, update } = fakeStore();
        const transport = vi.fn<Transport>(leetCodeListing(150));
        const crawler = new LeetCodeCrawler({ transport, listStore: store });
        vi.setSystemTime(NOW - 60_000);
        const mine = await crawler.fetchProblemList();
        vi.setSystemTime(NOW);
        return { values, update, transport, crawler, mine };
      }

      // Stated first, so that the rows below are green for their own reason: in their setup a list fetched later is taken
      it('a list in the store fetched after the one in memory is taken, with LeetCode asked for nothing', async () => {
        const { values, transport, crawler } = await crawlerWithOlderMemory();
        values.set(KEY, { fetchedAt: NOW, problems: [entry] });

        expect(await crawler.fetchProblemList()).toEqual([entry]);
        expect(crawler.keptProblemList()).toEqual([entry]);
        expect(transport).toHaveBeenCalledTimes(2);
      });

      // The store's list for being the later one, never for being the store's
      it.each([
        ['fetched before the list in memory', { fetchedAt: NOW - 2 * 60_000, problems: [entry] }],
        ['fetched at the same time', { fetchedAt: NOW - 60_000, problems: [entry] }],
        ['dated in the future', { fetchedAt: NOW + 60_000, problems: [entry] }],
        ['of another shape, though fetched after it', { fetchedAt: NOW, problems: { 0: entry } }],
      ])('a list in the store %s leaves the list in memory as it is, and the store as it was', async (_, stored) => {
        const { values, update, transport, crawler, mine } = await crawlerWithOlderMemory();
        // Another list than the crawler's, which a caller could tell from it: one problem alone
        values.set(KEY, stored);

        expect(await crawler.fetchProblemList()).toEqual(mine);
        expect(crawler.keptProblemList()).toEqual(mine);
        expect(transport).toHaveBeenCalledTimes(2);
        expect(values.get(KEY)).toEqual(stored);
        expect(update).toHaveBeenCalledTimes(1);
      });
    });
  });
});

// BACKLOG P0-8b. Whether the examples stay in a problem's description is the setting `leetcode.keepExamples`. The
// crawler does not read VS Code's settings itself (it stays free of `vscode`): it is given a function that says
// whether they stay — `src/extension.ts` hands it the one that reads the setting — and asks it at every fetch.
describe('the setting leetcode.keepExamples', () => {
  const answer = graphqlResponse({ question: twoSumQuestion }).data;

  it('keeps the examples in the description when the setting is on', async () => {
    const transport = vi.fn<Transport>().mockResolvedValue(answer);

    const problem = await new LeetCodeCrawler({ transport, keepExamples: () => true }).fetchProblem(1, 'Two Sum', 'two-sum');

    expect(problem.description).toContain('Example 1:');
    expect(problem.description).toContain('    Input: nums = [2,7,11,15], target = 9');
    expect(problem.description).toContain('    Output: [1,2]');
    // The rest of the description is as it always was
    expect(problem.description).toContain("Follow-up: Can you come up with an algorithm that is less than 'O(n^2)' time complexity?");
  });

  it('removes them by default: with no reader of the setting, and with one that reads false', async () => {
    const transport = vi.fn<Transport>().mockResolvedValue(answer);

    const crawlers = [new LeetCodeCrawler({ transport }), new LeetCodeCrawler({ transport, keepExamples: () => false })];
    for (const crawler of crawlers) {
      const problem = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
      expect(problem.description).not.toContain('Example 1');
      expect(problem.description).not.toContain('Input:');
    }
  });

  // Read at every fetch, and part of the key of the problem cache
  it('reads the setting at every fetch, so a problem cached under the other value is not served', async () => {
    const transport = vi.fn<Transport>().mockResolvedValue(answer);
    let setting = false;
    const keepExamples = vi.fn(() => setting);
    const crawler = new LeetCodeCrawler({ transport, keepExamples });

    const removed = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
    setting = true;
    const kept = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
    setting = false;
    const again = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');

    expect(keepExamples).toHaveBeenCalledTimes(3);
    // Asked for under the other value, the problem comes from LeetCode again
    expect(transport).toHaveBeenCalledTimes(2);
    expect(removed.description).not.toContain('Example 1');
    expect(kept.description).toContain('Example 1');
    // Back under the first value, that entry is the one that is served
    expect(again).toBe(removed);
  });

  it('caches a problem under the setting: a repeated fetch asks LeetCode once', async () => {
    const transport = vi.fn<Transport>().mockResolvedValue(answer);
    const crawler = new LeetCodeCrawler({ transport, keepExamples: () => true });

    const first = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
    const second = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');

    expect(transport).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);
  });

  // Today's challenge is fetched like a picked problem, so the setting holds for it too
  it('applies to today\'s challenge', async () => {
    const challenge = graphqlResponse({
      activeDailyCodingChallengeQuestion: { question: { questionId: '1', title: 'Two Sum', titleSlug: 'two-sum' } },
    }).data;
    const transport = vi.fn<Transport>().mockImplementation(async query => (query.includes('activeDailyCodingChallengeQuestion') ? challenge : answer));

    const problem = await new LeetCodeCrawler({ transport, keepExamples: () => true }).fetchDailyProblem();

    expect(problem.description).toContain('Example 1:');
  });
});

// BACKLOG P1-10b. Whether a problem carries its header — what `formatProblemContent` writes above its description: the
// title, the number and the difficulty, the topics and the URL — is the setting `leetcode.showHeader`, read as
// `leetcode.keepExamples` is (the block above): a reader given to the crawler, asked at every fetch, and part of the key
// of the problem cache. What the setting does to a docstring is in src/test/unit/text/python.test.ts; read from VS Code's
// configuration, it is in src/test/suite/extension.test.ts.
describe('the setting leetcode.showHeader', () => {
  const answer = graphqlResponse({ question: twoSumQuestion }).data;

  it('on by default, and off only for a problem fetched while the setting is off: the two differ in that alone', async () => {
    const transport = vi.fn<Transport>().mockResolvedValue(answer);

    // With no reader of the setting, and with one that reads true: on, the default
    const withHeader = await new LeetCodeCrawler({ transport }).fetchProblem(1, 'Two Sum', 'two-sum');
    const readTrue = await new LeetCodeCrawler({ transport, showHeader: () => true }).fetchProblem(1, 'Two Sum', 'two-sum');
    const without = await new LeetCodeCrawler({ transport, showHeader: () => false }).fetchProblem(1, 'Two Sum', 'two-sum');

    expect(withHeader.showHeader).toBe(true);
    expect(readTrue.showHeader).toBe(true);
    // The title and the difficulty stay on the problem: a command names them in its message
    expect(without).toEqual({ ...withHeader, showHeader: false });
  });

  // Read at every fetch, and part of the key of the problem cache
  it('reads the setting at every fetch, so a problem cached under the other value is not served', async () => {
    const transport = vi.fn<Transport>().mockResolvedValue(answer);
    let setting = true;
    const showHeader = vi.fn(() => setting);
    const crawler = new LeetCodeCrawler({ transport, showHeader });

    const withHeader = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
    setting = false;
    const without = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
    setting = true;
    const again = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');

    expect(showHeader).toHaveBeenCalledTimes(3);
    // Asked for under the other value, the problem comes from LeetCode again
    expect(transport).toHaveBeenCalledTimes(2);
    expect(withHeader.showHeader).toBe(true);
    expect(without.showHeader).toBe(false);
    // Back under the first value, that entry is the one that is served
    expect(again).toBe(withHeader);
  });

  it('caches a problem under the setting: a repeated fetch asks LeetCode once', async () => {
    const transport = vi.fn<Transport>().mockResolvedValue(answer);
    const crawler = new LeetCodeCrawler({ transport, showHeader: () => false });

    const first = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
    const second = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');

    expect(transport).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);
    expect(first.showHeader).toBe(false);
  });
});

// BACKLOG P1-5c. Whether the starter code a problem carries runs as it is — `from typing import *` above it, `pass` in every
// body LeetCode left empty and a main block with a call of the method for each example (src/text/runnable.ts) — is the setting
// `leetcode.makeRunnable`, read as `leetcode.keepExamples` is (the first of these blocks): a reader given to the crawler, asked
// at every fetch, and part of the key of the problem cache. Read from VS Code's configuration, and through the daily command,
// it is in src/test/suite/extension.test.ts.
describe('the setting leetcode.makeRunnable', () => {
  const answer = graphqlResponse({ question: twoSumQuestion }).data;
  /** Two Sum's starter as the extension inserts it with the setting off: no class definition comes in a comment, so it is as LeetCode wrote it. */
  const starter = twoSumQuestion.codeSnippets[1].code;
  /** Two Sum's starter made runnable: each of its two examples gives a call. */
  const runnable = [
    'from typing import *',
    '',
    'class Solution:',
    '    def twoSum(self, nums: List[int], target: int) -> List[int]:',
    '        pass',
    '',
    '',
    'if __name__ == "__main__":',
    '    print(Solution().twoSum(nums=[2,7,11,15], target=9))',
    '    print(Solution().twoSum(nums=[3,2,4], target=6))',
  ].join('\n');
  /** A transport that answers every request with `question`. */
  const answering = (question: unknown) => vi.fn<Transport>().mockResolvedValue(graphqlResponse({ question }).data);

  it('off by default — with no reader of the setting, and with one that reads false — leaves the starter as it was; on, the problem differs in its code alone', async () => {
    const transport = vi.fn<Transport>().mockResolvedValue(answer);

    const plain = await new LeetCodeCrawler({ transport }).fetchProblem(1, 'Two Sum', 'two-sum');
    const readFalse = await new LeetCodeCrawler({ transport, makeRunnable: () => false }).fetchProblem(1, 'Two Sum', 'two-sum');
    const madeRunnable = await new LeetCodeCrawler({ transport, makeRunnable: () => true }).fetchProblem(1, 'Two Sum', 'two-sum');

    expect(plain.codeSnippet).toBe(starter);
    expect(readFalse).toEqual(plain);
    expect(madeRunnable).toEqual({ ...plain, codeSnippet: runnable });
  });

  // The calls are read from the description converted with its examples kept, so they are found whether or not the docstring keeps them
  it('finds the calls whether or not the docstring keeps the examples', async () => {
    const transport = vi.fn<Transport>().mockResolvedValue(answer);

    const removed = await new LeetCodeCrawler({ transport, makeRunnable: () => true }).fetchProblem(1, 'Two Sum', 'two-sum');
    const kept = await new LeetCodeCrawler({ transport, keepExamples: () => true, makeRunnable: () => true }).fetchProblem(1, 'Two Sum', 'two-sum');

    // The descriptions differ, the examples in one and not in the other; the code is the same
    expect(removed.description).not.toContain('Input:');
    expect(kept.description).toContain('    Input: nums = [2,7,11,15], target = 9');
    expect(removed.codeSnippet).toBe(runnable);
    expect(kept.codeSnippet).toBe(runnable);
  });

  // Read at every fetch, and part of the key of the problem cache
  it('reads the setting at every fetch, so a problem cached under the other value is not served', async () => {
    const transport = vi.fn<Transport>().mockResolvedValue(answer);
    let setting = false;
    const makeRunnable = vi.fn(() => setting);
    const crawler = new LeetCodeCrawler({ transport, makeRunnable });

    const plain = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
    setting = true;
    const madeRunnable = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
    setting = false;
    const again = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');

    expect(makeRunnable).toHaveBeenCalledTimes(3);
    // Asked for under the other value, the problem comes from LeetCode again
    expect(transport).toHaveBeenCalledTimes(2);
    expect(madeRunnable.codeSnippet).toBe(runnable);
    // Back under the first value, that entry is the one that is served
    expect(again).toBe(plain);
  });

  it('caches a problem under the setting: a repeated fetch asks LeetCode once', async () => {
    const transport = vi.fn<Transport>().mockResolvedValue(answer);
    const crawler = new LeetCodeCrawler({ transport, makeRunnable: () => true });

    const first = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
    const second = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');

    expect(transport).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);
  });

  // A starter comes with LF line endings — none of the 201 captured starters holds a carriage return (src/test/unit/text/capturedStarters.test.ts,
  // BACKLOG P2-63). Were one to come with CRLF, the lines `runnableCode` writes would end in LF among lines that end in CRLF, so they are
  // made LF first; with the setting off the starter stands as LeetCode wrote it, line endings included
  it('makes the line endings of a starter with CRLF ones LF when it is made runnable, and leaves them otherwise', async () => {
    const withCrlf = starter.replace(/\n/g, '\r\n');
    const transport = answering({ ...twoSumQuestion, codeSnippets: [{ lang: 'Python3', langSlug: 'python3', code: withCrlf }] });

    const madeRunnable = await new LeetCodeCrawler({ transport, makeRunnable: () => true }).fetchProblem(1, 'Two Sum', 'two-sum');
    const plain = await new LeetCodeCrawler({ transport }).fetchProblem(1, 'Two Sum', 'two-sum');

    expect(madeRunnable.codeSnippet).toBe(runnable);
    expect(plain.codeSnippet).toBe(withCrlf);
  });

  it('gives a problem without an example the import and pass, and no main block', async () => {
    const transport = answering({ ...twoSumQuestion, content: '<p>Given two integers, return their sum.</p>' });

    const problem = await new LeetCodeCrawler({ transport, makeRunnable: () => true }).fetchProblem(1, 'Two Sum', 'two-sum');

    // The runnable code of Two Sum up to the two blank lines before its main block
    expect(problem.codeSnippet).toBe(runnable.split('\n').slice(0, 5).join('\n'));
  });

  // A tree or a linked-list problem: the class definition LeetCode ships as comments is what makes the file run — the `def`
  // line names it in its annotation —, so the runnable code is built from the starter as the extension inserts it, its class
  // definitions uncommented, and not from the starter as LeetCode wrote it
  it('builds the runnable code of a tree problem from the starter with its class definition uncommented', async () => {
    const content = ['<p>Given the <code>root</code> of a binary tree, return the inorder traversal of its nodes\' values.</p>', '<pre>', '<strong>Input:</strong> root = [1,null,2,3]', '</pre>'].join('\n');
    const transport = answering({ ...twoSumQuestion, content, codeSnippets: [{ lang: 'Python3', langSlug: 'python3', code: treeSnippet }] });

    const problem = await new LeetCodeCrawler({ transport, makeRunnable: () => true }).fetchProblem(94, 'Binary Tree Inorder Traversal', 'binary-tree-inorder-traversal');

    expect(problem.codeSnippet).toBe([
      'from typing import *',
      '',
      '# Definition for a binary tree node.',
      'class TreeNode:',
      '    def __init__(self, val=0, left=None, right=None):',
      '        self.val = val',
      '        self.left = left',
      '        self.right = right',
      'class Solution:',
      '    def inorderTraversal(self, root: Optional[TreeNode]) -> List[int]:',
      '        pass',
      '',
      '',
      'if __name__ == "__main__":',
      '    print(Solution().inorderTraversal(root=[1,None,2,3]))',
    ].join('\n'));
  });
});

// BACKLOG P1-1c. The language a problem is fetched in. `fetchProblem(number, name, titleSlug, language)` takes the slug of a row of
// LANGUAGES (src/text/languages.ts) — Python3 when none is given, so that no caller changes — and picks the starter LeetCode names by
// it. The language keys the problem cache, as the three settings above do. What the description and the starter look like in another
// language is in src/test/unit/text/comments.test.ts (P1-1b); today's challenge in the language given is in daily.test.ts. The
// message of a problem without the language asked for is the same for every language, Python3 included since BACKLOG P1-1d (the two
// fetchProblem specs above). The commands that pass a language are `LeetCode: Fetch Problem` and `LeetCode: Fetch Daily Problem`,
// whose suites are src/test/suite/pickProblem.test.ts and src/test/suite/daily.test.ts, and `New Problem File` since P1-1f
// (src/test/suite/newFile.test.ts).
describe('the language of the starter (BACKLOG P1-1c)', () => {
  /** The five starters of the captured answer to problem 175 (`sqlProblemResponse`): LeetCode's slug and the code of each. */
  const captured = sqlProblemResponse.data.question.codeSnippets;
  /**
   * The captured question with the one field its capture predates: the query has asked for `topicTags` since BACKLOG P1-10a, and an
   * answer without it is of an unexpected shape once the problem can be inserted.
   */
  const sqlQuestion = { ...sqlProblemResponse.data.question, topicTags: null };
  /** A transport that answers every request with `question`. */
  const answering = (question: unknown) => vi.fn<Transport>().mockResolvedValue(graphqlResponse({ question }).data);

  // Two Sum's answer holds three starters — C++, Python3 and Java, in that order —, so that one that is not the second is seen to be picked.
  // Its two languages: the one written in and the one asked for (BACKLOG P2-301), the same here
  it.each(twoSumQuestion.codeSnippets.map((snippet, at) => [snippet.langSlug, at] as const))(
    'takes the starter LeetCode names by the slug asked for, %s: the problem differs from Python3\'s in its starter and its two languages alone',
    async (language, at) => {
      const transport = answering(twoSumQuestion);
      const python = await new LeetCodeCrawler({ transport }).fetchProblem(1, 'Two Sum', 'two-sum');

      const problem = await new LeetCodeCrawler({ transport }).fetchProblem(1, 'Two Sum', 'two-sum', language);

      expect(problem).toEqual({ ...python, codeSnippet: twoSumQuestion.codeSnippets[at].code, language, askedLanguage: language });
    },
  );

  // The table's slugs against LeetCode's own, in a captured answer: a slug LeetCode does not name a starter by would report every
  // problem as having none in that language
  it.each(captured.map(snippet => [snippet.langSlug, snippet.code] as const))(
    'takes the starter LeetCode sent for the captured problem 175 in %s, as LeetCode sent it',
    async (language, code) => {
      const problem = await new LeetCodeCrawler({ transport: answering(sqlQuestion) }).fetchProblem(175, 'Combine Two Tables', 'combine-two-tables', language);

      expect(problem).toMatchObject({ language, codeSnippet: code });
    },
  );

  // A language is named to LeetCode by `langSlug` alone (P1-1a): `lang` is only what a message calls it. The first commit took a snippet
  // called `Python3` by its `lang` alone too — that is gone
  it('finds a starter by its langSlug alone, whatever its lang says — and by nothing else: one called Python3, named another slug, is no Python3 starter', async () => {
    const java = { lang: 'Not what LeetCode calls it', langSlug: 'java', code: 'class Solution {}' };
    const impostor = { lang: 'Java', langSlug: 'not-java', code: 'class Impostor {}' };
    const transport = answering({ ...twoSumQuestion, codeSnippets: [impostor, java] });
    const calledPython3 = answering({ ...twoSumQuestion, codeSnippets: [{ lang: 'Python3', langSlug: 'not-python3', code: 'class Impostor {}' }] });

    const problem = await new LeetCodeCrawler({ transport }).fetchProblem(1, 'Two Sum', 'two-sum', 'java');

    expect(problem.codeSnippet).toBe('class Solution {}');
    await expect(new LeetCodeCrawler({ transport: calledPython3 }).fetchProblem(1, 'Two Sum', 'two-sum')).rejects.toMatchObject({ kind: 'no-snippet' });
  });

  // The second row: Python3 is offered and Pandas is not, so a message for Pandas is not Python3's; and the slugs to ask for are only
  // those LeetCode offers
  it.each([
    [
      'the captured problem 175, asked for in Java', sqlQuestion, 175, 'Combine Two Tables', 'combine-two-tables', 'java',
      '"Combine Two Tables" (175) has no Java starter code on LeetCode (it offers: MySQL, MS SQL Server, PostgreSQL, Oracle, Pandas). Set "leetcode.language" to one of those this extension supports: mysql, mssql, postgresql, oraclesql, pythondata.',
    ],
    [
      'Two Sum, asked for in Pandas', twoSumQuestion, 1, 'Two Sum', 'two-sum', 'pythondata',
      '"Two Sum" (1) has no Pandas starter code on LeetCode (it offers: C++, Python3, Java). Set "leetcode.language" to one of those this extension supports: cpp, python3, java.',
    ],
    // BACKLOG P2-60: three dialects share MySQL's file, and which of them is written is nobody's choice; and a language only the setting
    // names — PostgreSQL, offered neither is it — is not swapped for the MySQL LeetCode offers
    [
      'the captured problem 175 without its MySQL starter, asked for in MySQL',
      { ...sqlQuestion, codeSnippets: sqlProblemResponse.data.question.codeSnippets.filter(snippet => snippet.langSlug !== 'mysql') }, 175, 'Combine Two Tables', 'combine-two-tables', 'mysql',
      '"Combine Two Tables" (175) has no MySQL starter code on LeetCode (it offers: MS SQL Server, PostgreSQL, Oracle, Pandas). Set "leetcode.language" to one of those this extension supports: mssql, postgresql, oraclesql, pythondata.',
    ],
    [
      'the captured problem 175 offered in MySQL alone, asked for in PostgreSQL',
      { ...sqlQuestion, codeSnippets: sqlProblemResponse.data.question.codeSnippets.filter(snippet => snippet.langSlug === 'mysql') }, 175, 'Combine Two Tables', 'combine-two-tables', 'postgresql',
      '"Combine Two Tables" (175) has no PostgreSQL starter code on LeetCode (it offers: MySQL). Set "leetcode.language" to one of those this extension supports: mysql.',
    ],
  ])('reports a problem without the language asked for — %s: it names the language, those LeetCode offers, and how to ask for one of them', async (_, question, number, title, slug, language, message) => {
    await expect(new LeetCodeCrawler({ transport: answering(question) }).fetchProblem(number, title, slug, language)).rejects.toMatchObject({ kind: 'no-snippet', message });
  });

  // BACKLOG P2-60. The other side: asked for in the language a `sql` file asks for (`auto`: MySQL), a problem LeetCode offers in one
  // dialect that shares the file is fetched in that one, with the starter LeetCode sent. Python3's case is problem 175 fetched in Pandas
  // (the `fetchProblem` specs above); the last two rows of the table above are of no choice and of a language the setting names
  it.each(['mssql', 'postgresql', 'oraclesql'])(
    'fetches a problem LeetCode offers in %s alone in that language when it is asked for in MySQL: the one language sharing MySQL\'s file that LeetCode offers',
    async (language) => {
      const offered = sqlProblemResponse.data.question.codeSnippets.filter(snippet => snippet.langSlug === language);

      const problem = await new LeetCodeCrawler({ transport: answering({ ...sqlQuestion, codeSnippets: offered }) }).fetchProblem(175, 'Combine Two Tables', 'combine-two-tables', 'mysql');

      expect(problem).toMatchObject({ language, codeSnippet: offered[0].code, askedLanguage: 'mysql' });
    },
  );

  it.each([
    ['languages, none of them one this extension supports', [{ lang: 'PHP', langSlug: 'php', code: '<?php\n' }], ' (it offers: PHP)'],
    ['no language at all', [], ''],
  ])('when LeetCode offers %s, the message says so instead of naming one to ask for', async (_, codeSnippets, offers) => {
    const transport = answering({ ...twoSumQuestion, codeSnippets });

    await expect(new LeetCodeCrawler({ transport }).fetchProblem(1, 'Two Sum', 'two-sum', 'java')).rejects.toMatchObject({
      kind: 'no-snippet',
      message: `"Two Sum" (1) has no Java starter code on LeetCode${offers}. LeetCode offers it in no language this extension supports.`,
    });
  });

  // A slug outside LANGUAGES would give a starter that `formatProblemContent` writes in Python3's comments — the only comments it has
  // for a slug the table does not hold. `python` is what VS Code calls Python: a language id is no slug. No command can ask for one:
  // a value of the setting `leetcode.language` that names no language is reported before the crawler is asked (P1-1d)
  it.each(['php', 'Python3', 'python', ''])('refuses %j before LeetCode is asked', async (language) => {
    const transport = answering(twoSumQuestion);

    const error = await rejectionOf(new LeetCodeCrawler({ transport }).fetchProblem(1, 'Two Sum', 'two-sum', language));

    expect(error).toBeInstanceOf(LeetCodeError);
    expect(error).toMatchObject({
      kind: 'unsupported-language',
      message: `"${language}" is not a language this extension supports. Its languages are: python3, pythondata, java, cpp, c, csharp, javascript, typescript, golang, kotlin, swift, rust, dart, ruby, bash, mysql, mssql, postgresql, oraclesql.`,
    });
    expect(transport).not.toHaveBeenCalled();
  });

  it('caches under the language, as under the settings: asked for in another language, the problem comes from LeetCode again, and back in the first, from the cache', async () => {
    const transport = answering(twoSumQuestion);
    const crawler = new LeetCodeCrawler({ transport });

    const python = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
    // Python3 named is Python3 by default: the same entry
    expect(await crawler.fetchProblem(1, 'Two Sum', 'two-sum', 'python3')).toBe(python);
    const java = await crawler.fetchProblem(1, 'Two Sum', 'two-sum', 'java');

    // Asked for in another language, the problem comes from LeetCode again, and is the last one asked for
    expect(transport).toHaveBeenCalledTimes(2);
    expect(java.codeSnippet).toBe(twoSumQuestion.codeSnippets[2].code);
    expect(crawler.lastFetchedProblem()).toBe(java);

    // Back in the first language, that entry is the one that is served
    expect(await crawler.fetchProblem(1, 'Two Sum', 'two-sum')).toBe(python);
    expect(transport).toHaveBeenCalledTimes(2);
  });

  // LeetCode ships a class definition as comments in a Python starter alone. The tree starter is put under the slug of every row of
  // the table, so that a language that is not Python's cannot pass for holding no such block
  it('uncomments the class definitions of a Python starter alone — Python3\'s and Pandas\' —; every other language\'s stands as LeetCode sent it', async () => {
    const fetched = await Promise.all(LANGUAGES.map(language => new LeetCodeCrawler({
      transport: answering({ ...twoSumQuestion, codeSnippets: [{ lang: language.name, langSlug: language.slug, code: treeSnippet }] }),
    }).fetchProblem(94, 'Binary Tree Inorder Traversal', 'binary-tree-inorder-traversal', language.slug)));
    const byLanguage = new Map(fetched.map(problem => [problem.language, problem.codeSnippet] as const));

    // As LeetCode sent it, in the table's order
    expect([...byLanguage].filter(([, code]) => code === treeSnippet).map(([slug]) => slug)).toEqual([
      'java', 'cpp', 'c', 'csharp', 'javascript', 'typescript', 'golang', 'kotlin', 'swift', 'rust', 'dart', 'ruby', 'bash', 'mysql', 'mssql', 'postgresql', 'oraclesql',
    ]);
    expect([...byLanguage].filter(([, code]) => code !== treeSnippet).map(([slug]) => slug)).toEqual(['python3', 'pythondata']);
    // Both as Python3's always was: the definition comment kept, the class uncommented
    expect(byLanguage.get('python3')).toContain('\nclass TreeNode:');
    expect(byLanguage.get('pythondata')).toBe(byLanguage.get('python3'));
  });

  // `runnableCode` is Python's: above another language's starter it would put a Python import
  it('with leetcode.makeRunnable on, makes a Python starter runnable alone — Python3\'s and Pandas\' —; another language\'s stands as LeetCode sent it (captured problem 175)', async () => {
    const crawler = new LeetCodeCrawler({ transport: answering(sqlQuestion), makeRunnable: () => true });

    const mysql = await crawler.fetchProblem(175, 'Combine Two Tables', 'combine-two-tables', 'mysql');
    const pandas = await crawler.fetchProblem(175, 'Combine Two Tables', 'combine-two-tables', 'pythondata');

    expect(mysql.codeSnippet).toBe('# Write your MySQL query statement below\n');
    // BACKLOG P2-72, decided by a human on 2026-12-03: as now — up to it a KNOWN QUIRK, pinned and not endorsed. A Pandas starter is made
    // runnable too: the typing import above the captured Pandas starter, which names nothing of `typing`'s, and `pass` in its empty body.
    // With the setting off Python refuses that starter, as `capturedStarters.test.ts` reads, and leaving Pandas out of the setting would
    // hand users that file. Its `def` stands in no class, so no example gives a call, and there is no main block
    expect(pandas.codeSnippet).toBe('from typing import *\n\nimport pandas as pd\n\ndef combine_two_tables(person: pd.DataFrame, address: pd.DataFrame) -> pd.DataFrame:\n    pass');
  });
});

// BACKLOG P1-8a. For how many minutes a fetched problem is served from the crawler's cache is the setting `leetcode.cacheTtlMinutes`
// (5 by default, as the cache always kept a problem): a reader given to the crawler, asked each time a cached problem could be
// served. Read from VS Code's configuration, it is in src/test/suite/extension.test.ts. The problem list keeps its own day (above).
describe('the setting leetcode.cacheTtlMinutes', () => {
  const NOW = Date.parse('2026-11-30T12:00:00Z');
  const MINUTE = 60 * 1000;
  const answer = graphqlResponse({ question: twoSumQuestion }).data;

  beforeEach(() => {
    // The clock alone: promises settle as they always do
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** How many requests two fetches of Two Sum make, the second `age` after the first, with the reader `cacheTtlMinutes` (none: undefined). */
  async function requestsFor(age: number, cacheTtlMinutes?: () => number): Promise<number> {
    const transport = vi.fn<Transport>().mockResolvedValue(answer);
    const crawler = new LeetCodeCrawler({ transport, cacheTtlMinutes });

    await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
    vi.setSystemTime(NOW + age);
    await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
    return transport.mock.calls.length;
  }

  // What a value in settings.json comes to: one of 0 or more is the minutes, as written; one the setting does not declare is the default
  it.each([
    [5, 5],
    [0, 0],
    [0.5, 0.5],
    [120, 120],
    [-1, 5],
    [Number.NaN, 5],
    [Number.POSITIVE_INFINITY, 5],
    ['10', 5],
    [true, 5],
    [null, 5],
    [undefined, 5],
  ])('cacheTtlMinutesOf(%s) is %s', (value, minutes) => {
    expect(cacheTtlMinutesOf(value)).toBe(minutes);
  });

  it.each([
    ['with no reader, a problem is served from the cache for 5 minutes', undefined, 5 * MINUTE - 1, 1],
    ['with no reader, a problem is asked for again after 5 minutes', undefined, 5 * MINUTE, 2],
    ['with a reader of 10, a problem is served from the cache for 10 minutes', () => 10, 10 * MINUTE - 1, 1],
    ['with a reader of 10, a problem is asked for again after 10 minutes', () => 10, 10 * MINUTE, 2],
    ['with a reader of 0.5, a problem is asked for again after 30 seconds', () => 0.5, MINUTE / 2, 2],
    ['with a reader of 0, a problem is never served from the cache, not even at once', () => 0, 0, 2],
    // BACKLOG P2-92: an entry dated in the future — the clock was put back after it was cached — is not served, as the problem
    // list's is not (`isFresh`); one asked for at the very millisecond it was cached is
    ['with no reader, a problem is served from the cache at once', undefined, 0, 1],
    ['with no reader, a problem cached a millisecond in the future is asked for again', undefined, -1, 2],
    ['with a reader of 10, a problem cached a minute in the future is asked for again', () => 10, -MINUTE, 2],
  ])('%s', async (_title, reader, age, requests) => {
    expect(await requestsFor(age, reader)).toBe(requests);
  });

  // Asked at the look into the cache, not when the problem was cached: a shorter setting applies to the problems kept already
  it('reads the setting each time a cached problem could be served, so a change applies to a problem cached already', async () => {
    const transport = vi.fn<Transport>().mockResolvedValue(answer);
    let minutes = 10;
    const cacheTtlMinutes = vi.fn(() => minutes);
    const crawler = new LeetCodeCrawler({ transport, cacheTtlMinutes });

    const first = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
    vi.setSystemTime(NOW + 2 * MINUTE);
    const cached = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
    minutes = 1;
    const fetched = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');

    expect(cached).toBe(first);
    expect(fetched).not.toBe(first);
    expect(transport).toHaveBeenCalledTimes(2);
    expect(cacheTtlMinutes).toHaveBeenCalledTimes(2);
  });

  // BACKLOG P2-35, a human's decision of 2026-11-30: the cache is left as it is — nothing evicts an entry. One past its minutes is not
  // served, and is replaced when its problem is fetched again; the entries stay for as long as the crawler lives
  it('nothing evicts a cached problem: entries past their minutes stay, and a fetch again replaces its own, adding none', async () => {
    const transport = vi.fn<Transport>().mockResolvedValue(answer);
    const crawler = new LeetCodeCrawler({ transport });
    const entries = () => (crawler as unknown as { problemCache: Map<string, unknown> }).problemCache.size;

    await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
    await crawler.fetchProblem(1, 'Two Sum', 'two-sum-again');
    expect(entries()).toBe(2);
    vi.setSystemTime(NOW + 24 * 60 * MINUTE);
    await crawler.fetchProblem(1, 'Two Sum', 'two-sum');

    expect(transport).toHaveBeenCalledTimes(3);
    expect(entries()).toBe(2);
  });

  // The name, not a call's form alone: `clearCache ()`, `?.()`, `['clearCache']`, a bound or destructured method are uses too. Comments and
  // the method's declaration are taken out first. `deactivate` is read as written: another form of an empty body is red here, on purpose
  it('no module of the extension uses clearCache(), and deactivate() does nothing', () => {
    const src = path.join(__dirname, '..', '..');
    const sources = fs.readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter(file => file.endsWith('.ts') && !file.startsWith(`test${path.sep}`));
    expect(sources).toContain('leetcodeCrawler.ts');
    const code = (file: string) => fs.readFileSync(path.join(src, file), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '')
      .replace('public clearCache(): void', '');

    expect(code('leetcodeCrawler.ts')).toContain('this.problemCache.clear()');
    expect(sources.filter(file => /\bclearCache\b/.test(code(file)))).toEqual([]);
    expect(fs.readFileSync(path.join(src, 'extension.ts'), 'utf8')).toContain('export function deactivate() {}');
  });
});

// BACKLOG P1-14. Every request has a deadline: the setting `leetcode.requestTimeoutSeconds` (15 by default), a reader given to the
// crawler and asked at every request. A transport that has not answered by then is given up with what axios rejects with at its own
// timeout, `ECONNABORTED` "timeout of Nms exceeded", reported as `timeout`. Read from VS Code's configuration, it is in
// src/test/suite/extension.test.ts.
describe('the setting leetcode.requestTimeoutSeconds (BACKLOG P1-14)', () => {
  const SECOND = 1000;
  const TIMEOUT = 'LeetCode did not answer in time. Try again.';

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** A transport that never answers, as over a connection that hangs. */
  const hanging = () => vi.fn<Transport>(() => new Promise<never>(() => undefined));

  /** Whether `promise` has settled, without waiting for it. */
  async function settled(promise: Promise<unknown>): Promise<boolean> {
    let done = false;
    promise.then(() => { done = true; }, () => { done = true; });
    await vi.advanceTimersByTimeAsync(0);
    return done;
  }

  it.each([
    [5, 5],
    [1, 1],
    [2.5, 2.5],
    [600, 600],
    [0, 15],
    [0.5, 15],
    [601, 15],
    [-1, 15],
    [Number.NaN, 15],
    [Number.POSITIVE_INFINITY, 15],
    ['10', 15],
    [true, 15],
    [null, 15],
    [undefined, 15],
  ])('requestTimeoutSecondsOf(%s) is %s', (value, seconds) => {
    expect(requestTimeoutSecondsOf(value)).toBe(seconds);
  });

  // Every method that asks LeetCode goes through the one request: each is given up at the deadline
  it.each([
    ['fetchProblem', (crawler: LeetCodeCrawler) => crawler.fetchProblem(1, 'Two Sum', 'two-sum')],
    ['fetchDailyProblem', (crawler: LeetCodeCrawler) => crawler.fetchDailyProblem()],
    ['searchProblems', (crawler: LeetCodeCrawler) => crawler.searchProblems('two')],
    ['fetchProblemList', (crawler: LeetCodeCrawler) => crawler.fetchProblemList()],
    ['refreshProblemList', (crawler: LeetCodeCrawler) => crawler.refreshProblemList()],
    ['fetchHints', (crawler: LeetCodeCrawler) => crawler.fetchHints('two-sum')],
    ['fetchExamples', (crawler: LeetCodeCrawler) => crawler.fetchExamples('two-sum')],
  ])('%s: a transport that hangs is given up after 15 seconds by default, as a timeout', async (_name, call) => {
    const transport = hanging();
    // A timeout may pass, so each is tried again (BACKLOG P1-7): here at once, so that the deadlines alone count
    const result = call(new LeetCodeCrawler({ transport, wait: noWait }));
    result.catch(() => undefined);

    await vi.advanceTimersByTimeAsync(15 * SECOND - 1);
    expect(transport, 'not given up before 15 seconds').toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(transport, 'given up at 15 seconds, and tried again').toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(30 * SECOND - 1);
    expect(await settled(result), 'the third try has its 15 seconds too').toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    const error = await result.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LeetCodeError);
    expect(error).toMatchObject({ kind: 'timeout', message: TIMEOUT });
    // What axios rejects with at its own timeout: the cause names the deadline
    expect((error as LeetCodeError).cause).toMatchObject({ code: 'ECONNABORTED', message: 'timeout of 15000ms exceeded' });
    expect(transport).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount(), 'no timer is left').toBe(0);
  });

  // The problem list is asked in pages (P0-10b): each page is one request with a deadline of its own, not one for the whole list
  it('fetchProblemList: each page has its own deadline — two pages of 10 seconds each take 20 and are kept', async () => {
    const listing = leetCodeListing(150);
    const transport = vi.fn<Transport>((query, variables) => new Promise((resolve) => {
      setTimeout(() => resolve(listing(query, variables)), 10 * SECOND);
    }));
    const result = new LeetCodeCrawler({ transport }).fetchProblemList();
    result.catch(() => undefined);

    await vi.advanceTimersByTimeAsync(20 * SECOND);

    await expect(result).resolves.toHaveLength(150);
    expect(transport).toHaveBeenCalledTimes(2);
  });

  it('tells the transport the deadline, in milliseconds', async () => {
    const transport = vi.fn<Transport>().mockResolvedValue(graphqlResponse({ question: twoSumQuestion }).data);

    await new LeetCodeCrawler({ transport }).fetchProblem(1, 'Two Sum', 'two-sum');
    await new LeetCodeCrawler({ transport, requestTimeoutSeconds: () => 3 }).fetchProblem(1, 'Two Sum', 'two-sum');

    expect(transport.mock.calls.map((call) => call[2])).toEqual([{ timeoutMs: 15000, signal: expect.any(AbortSignal) }, { timeoutMs: 3000, signal: expect.any(AbortSignal) }]);
  });

  // A retry (BACKLOG P1-7) is a request of its own: it takes the setting as it is when it is sent
  it('reads the setting at every request: a change applies to the next one', async () => {
    let seconds = 2;
    const requestTimeoutSeconds = vi.fn(() => seconds);
    const transport = hanging();
    const result = new LeetCodeCrawler({ transport, requestTimeoutSeconds, wait: noWait }).fetchHints('two-sum');
    result.catch(() => undefined);
    seconds = 7;

    await vi.advanceTimersByTimeAsync(2 * SECOND);
    await vi.advanceTimersByTimeAsync(7 * SECOND - 1);
    expect(transport.mock.calls.map((call) => call[2])).toEqual([2000, 7000].map((timeoutMs) => ({ timeoutMs, signal: expect.any(AbortSignal) })));
    // BACKLOG P2-97: the request given up at its deadline is aborted, the one sent after it is not
    expect(transport.mock.calls.map((call) => call[2]?.signal?.aborted)).toEqual([true, false]);
    await vi.advanceTimersByTimeAsync(1);
    expect(transport.mock.calls.map((call) => call[2])).toEqual([2000, 7000, 7000].map((timeoutMs) => ({ timeoutMs, signal: expect.any(AbortSignal) })));
    expect(transport.mock.calls.map((call) => call[2]?.signal?.aborted)).toEqual([true, true, false]);
    expect(requestTimeoutSeconds).toHaveBeenCalledTimes(3);
  });

  it('an answer before the deadline is the answer, and its timer is cleared', async () => {
    let answer: (body: unknown) => void = () => undefined;
    const transport = vi.fn<Transport>(() => new Promise((resolve) => { answer = resolve; }));
    const result = new LeetCodeCrawler({ transport }).fetchProblem(1, 'Two Sum', 'two-sum');

    await vi.advanceTimersByTimeAsync(15 * SECOND - 1);
    answer(graphqlResponse({ question: twoSumQuestion }).data);
    await expect(result).resolves.toMatchObject({ title: 'Two Sum' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a failure before the deadline is that failure, not a timeout', async () => {
    const transport = vi.fn<Transport>().mockRejectedValue(httpError(503));

    await expect(new LeetCodeCrawler({ transport, wait: noWait }).fetchProblem(1, 'Two Sum', 'two-sum')).rejects.toMatchObject({ kind: 'blocked' });
    expect(vi.getTimerCount()).toBe(0);
  });

  // The default transport: axios is told the deadline and gives the request up itself — with this very rejection
  it('through axios: the request carries the timeout, and axios\'s own rejection at it is a timeout', async () => {
    post.mockRejectedValue(Object.assign(new Error('timeout of 15000ms exceeded'), { code: 'ECONNABORTED' }));

    await expect(new LeetCodeCrawler({ wait: noWait }).fetchProblem(1, 'Two Sum', 'two-sum')).rejects.toMatchObject({ kind: 'timeout', message: TIMEOUT });
    // Each of the three tries (BACKLOG P1-7)
    expect(post).toHaveBeenCalledTimes(3);
    expect(post.mock.calls.map((call) => call[2])).toEqual(Array(3).fill(expect.objectContaining({ timeout: 15000 })));
  });
});

// BACKLOG P1-7. A request that failed for a cause that may pass — no connection, no answer in time, HTTP 429, a server error — is
// sent again, twice at most, after a jittered backoff; a 429 waits what its `Retry-After` asks, up to 30 seconds. The pages of the
// problem list share the two retries, so a failing LeetCode gets at most two requests more than the pages. On fake timers: the
// crawler's own wait, a timer.
describe('retries (BACKLOG P1-7)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const answer = graphqlResponse({ question: twoSumQuestion }).data;

  /** A transport that rejects with each of `failures` in turn, then answers Two Sum. */
  function failingThenAnswering(...failures: unknown[]) {
    const transport = vi.fn<Transport>().mockResolvedValue(answer);
    for (const failure of failures) {
      transport.mockRejectedValueOnce(failure);
    }
    return transport;
  }

  it.each([
    ['network', new LeetCodeError('network', 'n'), true],
    ['timeout', new LeetCodeError('timeout', 't'), true],
    ['rate-limited', new LeetCodeError('rate-limited', 'r'), true],
    ['blocked by HTTP 503', new LeetCodeError('blocked', 'b', { cause: httpError(503) }), true],
    ['blocked by HTTP 500', new LeetCodeError('blocked', 'b', { cause: httpError(500) }), true],
    ['blocked by HTTP 404', new LeetCodeError('blocked', 'b', { cause: httpError(404) }), false],
    ['blocked by the HTML page of HTTP 499', new LeetCodeError('blocked', 'b', { cause: httpError(499, csrfPage) }), false],
    ['blocked by an answer of an unexpected shape', new LeetCodeError('blocked', 'b'), false],
    ['graphql', new LeetCodeError('graphql', 'g', { cause: httpError(500) }), false],
    ['not-found', new LeetCodeError('not-found', 'x'), false],
    ['paid-only', new LeetCodeError('paid-only', 'x'), false],
  ])('isTransient: %s is %s', (_name, error, transient) => {
    expect(isTransient(error)).toBe(transient);
  });

  const NOW = Date.parse('2026-11-30T12:00:00Z');

  it.each([
    ['5', 5000],
    [' 7 ', 7000],
    ['0', 0],
    [5, 5000],
    ['Mon, 30 Nov 2026 12:00:10 GMT', 10000],
    ['Mon, 30 Nov 2026 11:00:00 GMT', 0],
    ['-1', undefined],
    ['1.5', undefined],
    ['soon', undefined],
    // Whole seconds, however many: more than 30 is no retry (`retryDelayMs`)
    ['2026', 2026000],
    ['', undefined],
    [undefined, undefined],
    [null, undefined],
  ])('retryAfterMsOf(%j) is %s', (value, ms) => {
    expect(retryAfterMsOf(value, NOW)).toBe(ms);
  });

  it('retryDelayMs: a jittered backoff — half to all of 1 s before the first retry, of 2 s before the second', () => {
    const network = new LeetCodeError('network', 'n');

    expect(retryDelayMs(network, 0, () => 0, NOW)).toBe(500);
    expect(retryDelayMs(network, 0, () => 0.5, NOW)).toBe(750);
    expect(retryDelayMs(network, 0, () => 0.999, NOW)).toBeCloseTo(999.5);
    expect(retryDelayMs(network, 1, () => 0, NOW)).toBe(1000);
    expect(retryDelayMs(network, 1, () => 0.999, NOW)).toBeCloseTo(1999);
    expect(retryDelayMs(new LeetCodeError('graphql', 'g'), 0, () => 0, NOW)).toBeUndefined();
  });

  it('retryDelayMs: a 429 waits what its Retry-After asks, whatever the jitter; longer than 30 s is no retry; none is 5 to 10 s', () => {
    const limited = (retryAfter?: string) => transportError(tooManyRequests(retryAfter));

    expect(retryDelayMs(limited('3'), 0, () => 0, NOW)).toBe(3000);
    expect(retryDelayMs(limited('3'), 1, () => 0.9, NOW)).toBe(3000);
    expect(retryDelayMs(limited('30'), 0, () => 0, NOW)).toBe(30000);
    expect(retryDelayMs(limited('31'), 0, () => 0, NOW)).toBeUndefined();
    expect(retryDelayMs(limited('Mon, 30 Nov 2026 12:00:04 GMT'), 0, () => 0, NOW)).toBe(4000);
    // BACKLOG P2-100 (a human's decision): without a Retry-After it can read, a 429 waits 5 to 10 s, jittered, before either retry
    expect(retryDelayMs(limited(), 0, () => 0, NOW)).toBe(5000);
    expect(retryDelayMs(limited(), 0, () => 0.5, NOW)).toBe(7500);
    expect(retryDelayMs(limited(), 0, () => 0.999, NOW)).toBeCloseTo(9995);
    expect(retryDelayMs(limited(), 1, () => 0, NOW)).toBe(5000);
    expect(retryDelayMs(limited(), 1, () => 0.999, NOW)).toBeCloseTo(9995);
    expect(retryDelayMs(limited('soon'), 0, () => 0, NOW)).toBe(5000);
    expect(retryDelayMs(new LeetCodeError('rate-limited', 'r'), 0, () => 0, NOW)).toBe(5000);
    // Every other retried failure keeps the backoff: a 503 too
    expect(retryDelayMs(transportError(httpError(503)), 0, () => 0, NOW)).toBe(500);
    expect(retryDelayMs(new LeetCodeError('timeout', 't'), 1, () => 0, NOW)).toBe(1000);
    // An injected transport may name the header in another case
    const capitalised = transportError(Object.assign(new Error('429'), { response: { status: 429, headers: { 'Retry-After': '2' } } }));
    expect(retryDelayMs(capitalised, 0, () => 0, NOW)).toBe(2000);
  });

  it('a network failure is sent again after the jittered wait, not before, and the answer of the retry is the answer', async () => {
    const transport = failingThenAnswering(new Error('Network Error'));
    const result = new LeetCodeCrawler({ transport, random: () => 0.5 }).fetchProblem(1, 'Two Sum', 'two-sum');

    await vi.advanceTimersByTimeAsync(749);
    expect(transport).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(transport).toHaveBeenCalledTimes(2);
    await expect(result).resolves.toMatchObject({ title: 'Two Sum' });
  });

  it('twice at most: the second retry waits twice the first, and a third failure is the error, with no request after it', async () => {
    const rejection = httpError(503);
    const transport = vi.fn<Transport>().mockRejectedValue(rejection);
    const result = new LeetCodeCrawler({ transport, random: () => 0 }).fetchHints('two-sum');
    result.catch(() => undefined);

    await vi.advanceTimersByTimeAsync(500);
    expect(transport).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(999);
    expect(transport).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(transport).toHaveBeenCalledTimes(3);

    await expect(result).rejects.toMatchObject({ kind: 'blocked', cause: rejection });
    await vi.advanceTimersByTimeAsync(60 * 1000);
    expect(transport).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('the jitter is random\'s: another number, another wait', async () => {
    const transport = failingThenAnswering(new Error('Network Error'));
    const result = new LeetCodeCrawler({ transport, random: () => 0.2 }).fetchProblem(1, 'Two Sum', 'two-sum');

    await vi.advanceTimersByTimeAsync(599);
    expect(transport).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(transport).toHaveBeenCalledTimes(2);
    await expect(result).resolves.toMatchObject({ title: 'Two Sum' });
  });

  it('an HTTP 429 through axios waits the seconds of its Retry-After header, then asks again', async () => {
    post.mockRejectedValueOnce(tooManyRequests('3')).mockResolvedValue(graphqlResponse({ question: twoSumQuestion }));
    const result = new LeetCodeCrawler({ random: () => 0 }).fetchProblem(1, 'Two Sum', 'two-sum');

    await vi.advanceTimersByTimeAsync(2999);
    expect(post).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(post).toHaveBeenCalledTimes(2);
    await expect(result).resolves.toMatchObject({ title: 'Two Sum' });
  });

  // BACKLOG P2-100
  it('an HTTP 429 without Retry-After waits 5 to 10 s before each retry, not the backoff: 5 s, then 5 s more, at no jitter', async () => {
    const transport = failingThenAnswering(tooManyRequests(), tooManyRequests());
    const result = new LeetCodeCrawler({ transport, random: () => 0 }).fetchProblem(1, 'Two Sum', 'two-sum');

    await vi.advanceTimersByTimeAsync(4999);
    expect(transport).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(transport).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(4999);
    expect(transport).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(transport).toHaveBeenCalledTimes(3);
    await expect(result).resolves.toMatchObject({ title: 'Two Sum' });
  });

  it('an HTTP 429 without Retry-After waits up to 10 s at the most jitter', async () => {
    const transport = failingThenAnswering(tooManyRequests());
    const result = new LeetCodeCrawler({ transport, random: () => 0.999 }).fetchProblem(1, 'Two Sum', 'two-sum');

    await vi.advanceTimersByTimeAsync(9994);
    expect(transport).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(transport).toHaveBeenCalledTimes(2);
    await expect(result).resolves.toMatchObject({ title: 'Two Sum' });
  });

  it('an HTTP 429 whose Retry-After asks for more than 30 seconds is reported at once, with no retry', async () => {
    const rejection = tooManyRequests('60');
    const transport = vi.fn<Transport>().mockRejectedValue(rejection);

    await expect(new LeetCodeCrawler({ transport }).fetchProblem(1, 'Two Sum', 'two-sum')).rejects.toMatchObject({
      kind: 'rate-limited',
      message: 'LeetCode is rate-limiting requests (HTTP 429). Wait a minute, then try again.',
      cause: rejection,
    });
    expect(transport).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ['GraphQL `errors` with HTTP 400 (captured body)', httpError(400, graphqlErrorsResponse), 'graphql'],
    ['HTTP 404', httpError(404), 'blocked'],
    ['the HTML page of HTTP 499', httpError(499, csrfPage), 'blocked'],
  ])('a refusal is not sent again: %s', async (_name, rejection, kind) => {
    const transport = vi.fn<Transport>().mockRejectedValue(rejection);

    await expect(new LeetCodeCrawler({ transport }).fetchProblem(1, 'Two Sum', 'two-sum')).rejects.toMatchObject({ kind });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  // As `transportError` is (leetcodeApi.test.ts): what the crawler rejects with is a LeetCodeError, whatever the transport rejected with
  it('a 429 whose headers cannot be read is reported as it is, with no retry', async () => {
    const rejection = { response: { status: 429, get headers(): never { throw new Error('unreadable'); } } };
    const transport = vi.fn<Transport>().mockRejectedValue(rejection);

    const error = await rejectionOf(new LeetCodeCrawler({ transport }).fetchProblem(1, 'Two Sum', 'two-sum'));

    expect(error).toBeInstanceOf(LeetCodeError);
    expect((error as LeetCodeError).kind).toBe('rate-limited');
    expect(error.cause).toBe(rejection);
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('an answer of an unexpected shape is not sent again', async () => {
    const transport = vi.fn<Transport>().mockResolvedValue(csrfPage);

    await expect(new LeetCodeCrawler({ transport }).fetchProblem(1, 'Two Sum', 'two-sum')).rejects.toMatchObject({ kind: 'blocked' });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('each request has retries of its own: a second fetch after one that used both is retried too', async () => {
    const transport = failingThenAnswering(new Error('Network Error'), new Error('Network Error'), new Error('Network Error'), new Error('Network Error'));
    const crawler = new LeetCodeCrawler({ transport, random: () => 0, cacheTtlMinutes: () => 0 });

    const first = crawler.fetchProblem(1, 'Two Sum', 'two-sum');
    first.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(1500);
    await expect(first).rejects.toMatchObject({ kind: 'network' });
    const second = crawler.fetchProblem(1, 'Two Sum', 'two-sum');
    await vi.advanceTimersByTimeAsync(500);

    await expect(second).resolves.toMatchObject({ title: 'Two Sum' });
    expect(transport).toHaveBeenCalledTimes(5);
  });

  // About 42 pages in a row (P0-10b; all answered in the live run of P2-47): retries for each would make a failing LeetCode
  // three times as many requests. The pages share two, and a list that needs more fails, keeping nothing (P0-10c)
  it('the pages of the problem list share two retries: the list costs at most two requests more than its pages', async () => {
    const listing = leetCodeListing(450);
    const tried = new Set<number>();
    // Each of the five pages fails at its first try
    const transport = vi.fn<Transport>(async (query, variables) => {
      const { skip } = variables as { skip: number };
      if (!tried.has(skip)) {
        tried.add(skip);
        throw new Error('Network Error');
      }
      return listing(query, variables);
    });
    const result = new LeetCodeCrawler({ transport, random: () => 0 }).fetchProblemList();
    result.catch(() => undefined);

    await vi.advanceTimersByTimeAsync(10 * 1000);

    await expect(result).rejects.toMatchObject({ kind: 'network' });
    expect(skipsOf(transport)).toEqual([0, 0, 100, 100, 200]);
  });

  it('a list whose pages need two retries in all is fetched whole', async () => {
    const listing = leetCodeListing(450);
    // The first request fails, and the fourth — the third page's first try — too
    const transport = vi.fn<Transport>(listing)
      .mockRejectedValueOnce(httpError(502))
      .mockImplementationOnce(listing)
      .mockImplementationOnce(listing)
      .mockRejectedValueOnce(new Error('Network Error'));
    const result = new LeetCodeCrawler({ transport, random: () => 0 }).fetchProblemList();

    await vi.advanceTimersByTimeAsync(10 * 1000);

    await expect(result).resolves.toHaveLength(450);
    expect(skipsOf(transport)).toEqual([0, 0, 100, 200, 200, 300, 400]);
  });
});

// BACKLOG P2-98 (a human's decision of 2026-11-30): the download of the problem list is given 2 minutes in all, its pages and their
// retries together, and a caller can cancel its wait for it — the download stops when no other call waits for it. On fake timers.
describe('the problem list download: a cap of 2 minutes, and Cancel (BACKLOG P2-98)', () => {
  const TIMED_OUT = 'The problem list could not be downloaded in time: LeetCode did not deliver all its pages within 2 minutes. Try again.';
  const CANCELLED = 'The download of the problem list was cancelled.';

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** A token as VS Code's `CancellationTokenSource` hands one out: `cancel()` sets it and calls its listeners once. */
  function cancellationSource(): { token: ListCancellation; cancel: () => void; listeners: () => number } {
    const listeners = new Set<() => unknown>();
    let requested = false;
    return {
      token: {
        get isCancellationRequested() { return requested; },
        onCancellationRequested: (listener) => {
          listeners.add(listener);
          return { dispose: () => listeners.delete(listener) };
        },
      },
      cancel: () => {
        if (!requested) {
          requested = true;
          [...listeners].forEach(listener => listener());
        }
      },
      listeners: () => listeners.size,
    };
  }

  /** LeetCode listing `count` problems, each page answered `ms` milliseconds after it is asked for. */
  function slowListing(count: number, ms: number): Transport {
    const listing = leetCodeListing(count);
    return async (query, variables) => {
      await new Promise(resolve => setTimeout(resolve, ms));
      return listing(query, variables);
    };
  }

  /** A store that records its writes. */
  function recordingStore() {
    const update = vi.fn<ProblemListStore['update']>(async () => undefined);
    const store: ProblemListStore = { get: () => undefined, update };
    return { store, update };
  }

  it('is the decided 2 minutes', () => {
    expect(PROBLEM_LIST_DEADLINE_MS).toBe(2 * 60 * 1000);
  });

  it('pages each answered inside their own deadline end in a timeout at 2 minutes in all, not before, and nothing more is asked or kept', async () => {
    // 42 pages of 14 s each, every one inside the 15 s of its own deadline: about ten minutes without the cap
    const transport = vi.fn<Transport>(slowListing(4150, 14_000));
    const { store, update } = recordingStore();
    const result = new LeetCodeCrawler({ transport, listStore: store }).fetchProblemList();
    result.catch(() => undefined);

    await vi.advanceTimersByTimeAsync(PROBLEM_LIST_DEADLINE_MS - 1);
    // Pages 1 to 8 came (at 14 s each), the ninth is asked for
    expect(transport).toHaveBeenCalledTimes(9);
    let settled = false;
    result.then(() => { settled = true; }, () => { settled = true; });
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    await expect(result).rejects.toMatchObject({ kind: 'timeout', message: TIMED_OUT });
    expect((await rejectionOf(result))).toBeInstanceOf(LeetCodeError);
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    expect(transport).toHaveBeenCalledTimes(9);
    expect(update).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('counts the retries and their waits too: a LeetCode that hangs is given up at 2 minutes, not after three tries of 15 s per page', async () => {
    const transport = vi.fn<Transport>(() => new Promise(() => undefined));
    const result = new LeetCodeCrawler({ transport, random: () => 0, requestTimeoutSeconds: () => 600 }).fetchProblemList();
    result.catch(() => undefined);

    await vi.advanceTimersByTimeAsync(PROBLEM_LIST_DEADLINE_MS);

    await expect(result).rejects.toMatchObject({ kind: 'timeout', message: TIMED_OUT });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('a timeout leaves nothing behind: the next call downloads the list again, from its first page, and gets it', async () => {
    const transport = vi.fn<Transport>(() => new Promise(() => undefined));
    const crawler = new LeetCodeCrawler({ transport, requestTimeoutSeconds: () => 600 });
    const first = crawler.fetchProblemList();
    first.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(PROBLEM_LIST_DEADLINE_MS);
    await expect(first).rejects.toMatchObject({ kind: 'timeout' });
    transport.mockImplementation(leetCodeListing(150));

    await expect(crawler.fetchProblemList()).resolves.toHaveLength(150);
    expect(skipsOf(transport)).toEqual([0, 0, 100]);
  });

  it('a list downloaded in time clears its deadline: no timer is left, and a later call is served what was kept', async () => {
    const transport = vi.fn<Transport>(slowListing(250, 1000));
    const crawler = new LeetCodeCrawler({ transport });
    const result = crawler.fetchProblemList();

    await vi.advanceTimersByTimeAsync(3000);

    await expect(result).resolves.toHaveLength(250);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(PROBLEM_LIST_DEADLINE_MS);
    await expect(crawler.fetchProblemList()).resolves.toHaveLength(250);
    expect(transport).toHaveBeenCalledTimes(3);
  });

  it('Cancel stops the download at once: the call rejects with a `cancelled` LeetCodeError, no page more is asked, nothing is kept', async () => {
    const transport = vi.fn<Transport>(slowListing(450, 1000));
    const { store, update } = recordingStore();
    const crawler = new LeetCodeCrawler({ transport, listStore: store });
    const source = cancellationSource();
    const result = crawler.refreshProblemList(source.token);
    result.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(1500);
    expect(transport).toHaveBeenCalledTimes(2);

    source.cancel();

    const error = await rejectionOf(result);
    expect(error).toBeInstanceOf(LeetCodeError);
    expect(error).toMatchObject({ kind: 'cancelled', message: CANCELLED });
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    expect(transport).toHaveBeenCalledTimes(2);
    expect(update).not.toHaveBeenCalled();
    expect(source.listeners()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('Cancel during the wait before a retry stops it too: the retry is never sent', async () => {
    const transport = vi.fn<Transport>().mockRejectedValue(new Error('Network Error'));
    const source = cancellationSource();
    const result = new LeetCodeCrawler({ transport, random: () => 0 }).refreshProblemList(source.token);
    result.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(100);
    expect(transport).toHaveBeenCalledTimes(1);
    // The download's deadline, and the timer of the wait before the retry — 500 ms, the backoff's least (BACKLOG P2-365)
    expect(vi.getTimerCount()).toBe(2);

    source.cancel();

    await expect(result).rejects.toMatchObject({ kind: 'cancelled' });
    // The wait's timer is cleared with the download, not left to run out on its own (BACKLOG P2-365)
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60 * 1000);
    expect(transport).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  // BACKLOG P2-320: the request on its way is aborted at the stop, not left to its own deadline — up to 600 s later —, and that
  // deadline's timer is cleared with it. A request deadline of 600 s, so that only the stop can have aborted it
  /** A LeetCode that never answers, and the signal of each request it was sent. */
  function hangingTransport() {
    const transport = vi.fn<Transport>(() => new Promise(() => undefined));
    const signals = () => transport.mock.calls.map(call => call[2]?.signal);
    return { transport, signals };
  }

  it('Cancel aborts the request on its way at once, and leaves no timer of its deadline', async () => {
    const { transport, signals } = hangingTransport();
    const source = cancellationSource();
    const result = new LeetCodeCrawler({ transport, requestTimeoutSeconds: () => 600 }).refreshProblemList(source.token);
    result.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(1000);
    expect(signals()).toHaveLength(1);
    expect(signals()[0]?.aborted).toBe(false);

    source.cancel();
    await expect(result).rejects.toMatchObject({ kind: 'cancelled', message: CANCELLED });

    expect(signals()[0]?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('the cap of 2 minutes aborts the request on its way at once, and leaves no timer of its deadline', async () => {
    const { transport, signals } = hangingTransport();
    const result = new LeetCodeCrawler({ transport, requestTimeoutSeconds: () => 600 }).fetchProblemList();
    result.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(PROBLEM_LIST_DEADLINE_MS - 1);
    expect(signals()[0]?.aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    await expect(result).rejects.toMatchObject({ kind: 'timeout', message: TIMED_OUT });

    expect(signals()).toHaveLength(1);
    expect(signals()[0]?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a cap that falls during the wait a 429 asks for ends the download then, not when the wait is over', async () => {
    // The first page comes after 100 s, the second is refused with a Retry-After of 30 s: its retry would be at 130 s
    const listing = slowListing(250, 100_000);
    const transport = vi.fn<Transport>(listing).mockImplementationOnce(listing).mockRejectedValueOnce(tooManyRequests('30'));
    const result = new LeetCodeCrawler({ transport, requestTimeoutSeconds: () => 600 }).fetchProblemList();
    result.catch(() => undefined);

    await vi.advanceTimersByTimeAsync(PROBLEM_LIST_DEADLINE_MS);

    // At 2 minutes, 10 s before the wait is over; and no retry after it
    await expect(result).rejects.toMatchObject({ kind: 'timeout', message: TIMED_OUT });
    // The wait's timer is cleared with the download, not left to run out on its own (BACKLOG P2-365)
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60 * 1000);
    expect(transport).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  // BACKLOG P2-365: the wait before a retry is given up with the download too. Its timer used to be left to run out on its own — up
  // to the 30 s a 429's `Retry-After` asks for —, although nothing is sent when it fired
  it('Cancel during the wait a 429 asks for clears the timer of that wait at once: none is left, and no retry is sent', async () => {
    // The first page comes at once; the second is refused with a Retry-After of 30 s, and its retry would be asked for at 30 s
    const listing = leetCodeListing(250);
    const transport = vi.fn<Transport>(listing).mockImplementationOnce(listing).mockRejectedValueOnce(tooManyRequests('30'));
    const { store, update } = recordingStore();
    const crawler = new LeetCodeCrawler({ transport, listStore: store });
    const source = cancellationSource();
    const result = crawler.refreshProblemList(source.token);
    result.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(100);
    expect(transport).toHaveBeenCalledTimes(2);
    // The download's deadline, and the timer of the 30 s wait — and nothing else
    expect(vi.getTimerCount()).toBe(2);
    // 100 ms short of the 30 s, the same two and no retry asked for: the download sits in the wait the 429 asked for — a request on
    // its way would have met the 15 s of its own deadline, and a shorter wait have ended
    await vi.advanceTimersByTimeAsync(29_800);
    expect(transport).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(2);

    source.cancel();

    await expect(result).rejects.toMatchObject({ kind: 'cancelled', message: CANCELLED });
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60 * 1000);
    expect(transport).toHaveBeenCalledTimes(2);
    expect(update).not.toHaveBeenCalled();
    expect(source.listeners()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a cancelled download does not poison the next call: it starts a download of its own, from the first page, and keeps it', async () => {
    const transport = vi.fn<Transport>(slowListing(250, 1000));
    const { store, update } = recordingStore();
    const crawler = new LeetCodeCrawler({ transport, listStore: store });
    const source = cancellationSource();
    const cancelled = crawler.refreshProblemList(source.token);
    cancelled.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(1500);
    source.cancel();
    // Called at once, before the stopped download has settled: it must not share it
    const next = crawler.fetchProblemList();
    await expect(cancelled).rejects.toMatchObject({ kind: 'cancelled' });

    await vi.advanceTimersByTimeAsync(5000);

    await expect(next).resolves.toHaveLength(250);
    expect(skipsOf(transport)).toEqual([0, 100, 0, 100, 200]);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('a token cancelled already asks LeetCode nothing', async () => {
    const transport = vi.fn<Transport>(leetCodeListing(150));
    const source = cancellationSource();
    source.cancel();

    await expect(new LeetCodeCrawler({ transport }).refreshProblemList(source.token)).rejects.toMatchObject({ kind: 'cancelled', message: CANCELLED });
    expect(transport).not.toHaveBeenCalled();
  });

  it('a download another call still waits for is not stopped: the cancelled call alone stops waiting, and the other gets the list', async () => {
    const transport = vi.fn<Transport>(slowListing(250, 1000));
    const { store, update } = recordingStore();
    const crawler = new LeetCodeCrawler({ transport, listStore: store });
    // A search's first download of the day, then a refresh that shares it and is cancelled
    const search = crawler.searchProblems('2');
    const source = cancellationSource();
    const refresh = crawler.refreshProblemList(source.token);
    refresh.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(1500);

    source.cancel();

    await expect(refresh).rejects.toMatchObject({ kind: 'cancelled' });
    await vi.advanceTimersByTimeAsync(5000);
    await expect(search).resolves.toHaveLength(10);
    expect(skipsOf(transport)).toEqual([0, 100, 200]);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('a cancellation after the list came changes nothing: the call resolved already, and the list stays kept', async () => {
    const transport = vi.fn<Transport>(leetCodeListing(150));
    const source = cancellationSource();
    const crawler = new LeetCodeCrawler({ transport });

    await expect(crawler.refreshProblemList(source.token)).resolves.toHaveLength(150);
    expect(source.listeners()).toBe(0);
    source.cancel();

    await expect(crawler.fetchProblemList()).resolves.toHaveLength(150);
    expect(transport).toHaveBeenCalledTimes(2);
  });
});

// BACKLOG P2-46. The captures imported at the top are the transport's answers here: the topics are LeetCode's, in LeetCode's order. The
// Premium-only problem and the ones without a starter in the language asked for carry their topics too — a list, not `null` — and keep
// the kind of their own error.
describe('the problem query as LeetCode answered it, with topicTags (captured 2026-11-30)', () => {
  /** A crawler whose transport answers every request with `capture`. */
  const crawlerAnswering = (capture: unknown): LeetCodeCrawler =>
    new LeetCodeCrawler({ transport: (async () => capture) as unknown as Transport, wait: noWait });

  it.each([
    ['Two Sum', twoSumCapture, 1, 'two-sum', 'python3', ['Array', 'Hash Table']],
    ['LRU Cache', lruCacheCapture, 146, 'lru-cache', 'python3', ['Hash Table', 'Linked List', 'Design', 'Doubly-Linked List']],
    // No Python3 starter: asked in a language LeetCode offers, the topics come with it — and asked for in Python3, the problem comes in
    // Pandas since BACKLOG P2-60, the one language sharing Python3's file that the capture offers, the topics with it
    ['Second Highest Salary', secondHighestSalaryCapture, 176, 'second-highest-salary', 'mysql', ['Database']],
    ['Second Highest Salary', secondHighestSalaryCapture, 176, 'second-highest-salary', 'python3', ['Database']],
    ['Word Frequency', wordFrequencyCapture, 192, 'word-frequency', 'bash', ['Shell']],
  ] as const)('%s: the topics are the names of topicTags', async (title, capture, number, slug, language, topics) => {
    // The fixture's claim: the capture holds the field, a list of entries with a string name
    expect(capture.data.question.topicTags.map((tag: { name: string }) => tag.name)).toEqual(topics);

    const problem = await crawlerAnswering(capture).fetchProblem(number, title, slug, language);

    expect(problem.topics).toEqual(topics);
    expect(problem.title).toBe(title);
  });

  it('a Premium-only problem is served with its topics, and rejects as paid-only', async () => {
    const question = meetingRoomsCapture.data.question as { content: unknown; codeSnippets: unknown; topicTags: { name: string }[] };
    expect([question.content, question.codeSnippets]).toEqual([null, null]);
    expect(question.topicTags.map((tag) => tag.name)).toEqual(['Array', 'Sorting', 'Quicksort']);

    await expect(crawlerAnswering(meetingRoomsCapture).fetchProblem(252, 'Meeting Rooms', 'meeting-rooms')).rejects.toMatchObject({ kind: 'paid-only' });
  });

  // Since BACKLOG P2-60 the problem comes in Pandas when Python3 is asked for, the capture offering Pandas (the row above). Java shares
  // a file with no language the capture offers, so asked for in Java the problem is refused
  it('a problem without a Java starter, asked for in Java, rejects as no-snippet: its topics are a list all the same', async () => {
    expect(secondHighestSalaryCapture.data.question.topicTags).toEqual([{ name: 'Database' }]);

    await expect(crawlerAnswering(secondHighestSalaryCapture).fetchProblem(176, 'Second Highest Salary', 'second-highest-salary', 'java'))
      .rejects.toMatchObject({ kind: 'no-snippet' });
  });
});
