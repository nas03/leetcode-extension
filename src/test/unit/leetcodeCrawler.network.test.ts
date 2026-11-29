import axios from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LeetCodeError, Transport } from '../../leetcodeApi';
import { LeetCodeCrawler } from '../../leetcodeCrawler';
import { graphqlResponse, questionListFixture, RawQuestion, treeSnippet, twoSumQuestion } from './fixtures';

// Captured from LeetCode on 2026-11-28 and copied byte for byte out of the git-ignored `handoff/`:
//   handoff/repro/api-probe/responses/r07-details-paid-missing-ranges.json (HTTP 200)
//   handoff/repro/api-probe/responses/r10-daily.json (HTTP 400)
//   handoff/repro/text-pipeline/live/combine-two-tables.json
import paidOnlyResponse from './responses/r07-details-paid-missing-ranges.json';
import graphqlErrorsResponse from './responses/r10-daily.json';
import sqlProblemResponse from './responses/combine-two-tables.json';

// axios is a CommonJS package consumed via a default import. Vitest replaces
// the module for every importer (including src/leetcodeApi.ts) and the
// factory must expose the same `default` shape the product code relies on.
vi.mock('axios', () => ({
  default: { post: vi.fn() },
}));

const post = vi.mocked(axios.post);
const GRAPHQL_URL = 'https://leetcode.com/graphql/';

/** What axios rejects with when LeetCode answers outside 2xx: the status and the parsed body. */
function httpError(status: number, data?: unknown): Error {
  return Object.assign(new Error(`Request failed with status code ${status}`), { response: { status, data } });
}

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
    });
    expect(problem.description).not.toContain('Example 1');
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

    expect(problem.codeSnippet).toContain('class TreeNode:');
    expect(problem.codeSnippet).toContain('# Definition for a binary tree node.');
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

  it('rejects with a typed "no snippet" error when there is no python3 snippet', async () => {
    post.mockResolvedValue(graphqlResponse({ question: { ...twoSumQuestion, codeSnippets: [] } }));

    await expect(new LeetCodeCrawler().fetchProblem(1, 'Two Sum', 'two-sum')).rejects.toMatchObject({
      kind: 'no-snippet',
      message: '"Two Sum" (1) has no Python3 starter code on LeetCode. This extension inserts Python3 only.',
    });
  });

  it('lists the languages LeetCode does offer for a problem without python3 (captured SQL problem 175)', async () => {
    post.mockResolvedValue({ data: sqlProblemResponse });

    await expect(new LeetCodeCrawler().fetchProblem(175, 'Combine Two Tables', 'combine-two-tables')).rejects.toMatchObject({
      kind: 'no-snippet',
      message: '"Combine Two Tables" (175) has no Python3 starter code on LeetCode (it offers: MySQL, MS SQL Server, PostgreSQL, Oracle, Pandas). This extension inserts Python3 only.',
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

    const error = await rejectionOf(new LeetCodeCrawler().fetchProblem(1, 'Two Sum', 'two-sum'));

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
  it('numeric query "8": pages through skip offsets and returns only ids starting with 8, ascending', async () => {
    post.mockResolvedValue(questionListResponse(questionListFixture));

    const results = await new LeetCodeCrawler().searchProblems('8', 10);

    // positions: 0 (scanned from the start, and max(0, 8-20)), 60 (80-20), 780 (800-20)
    const skips = post.mock.calls.map(call => (call[1] as { variables: { skip: number } }).variables.skip);
    expect(skips).toEqual([0, 60, 780]);
    for (const call of post.mock.calls) {
      const vars = (call[1] as { variables: Record<string, unknown> }).variables;
      expect(vars).toMatchObject({ categorySlug: '', limit: 200, filters: {} });
    }

    expect(results).toEqual([
      { questionId: '8', title: 'String to Integer (atoi)', titleSlug: 'string-to-integer-atoi', difficulty: 'Medium' },
      { questionId: '80', title: 'Remove Duplicates from Sorted Array II', titleSlug: 'remove-duplicates-from-sorted-array-ii', difficulty: 'Medium' },
      { questionId: '85', title: 'Maximal Rectangle', titleSlug: 'maximal-rectangle', difficulty: 'Hard' },
      { questionId: '86', title: 'Partition List', titleSlug: 'partition-list', difficulty: 'Medium' },
      { questionId: '800', title: 'Similar RGB Color', titleSlug: 'similar-rgb-color', difficulty: 'Easy' },
    ]);
  });

  it('numeric query honours the limit', async () => {
    post.mockResolvedValue(questionListResponse(questionListFixture));

    const results = await new LeetCodeCrawler().searchProblems('8', 2);

    expect(results.map(r => r.questionId)).toEqual(['8', '80']);
  });

  it('title query searches by keywords and sorts by problem number', async () => {
    post.mockResolvedValue(questionListResponse([...questionListFixture].reverse()));

    const results = await new LeetCodeCrawler().searchProblems('Sum', 10);

    expect(post).toHaveBeenCalledTimes(1);
    const vars = (post.mock.calls[0][1] as { variables: Record<string, unknown> }).variables;
    expect(vars).toMatchObject({ limit: 10, skip: 0, filters: { searchKeywords: 'Sum' } });
    expect(results.map(r => r.questionId)).toEqual(['1', '4', '8', '80', '85', '86', '800']);
  });

  it('"number. title" query delegates title matching to the server and filters by number prefix locally', async () => {
    // Title filtering happens server-side (searchKeywords); the client only
    // keeps ids that start with the number prefix. Simulate a loose server
    // response that also contains non-8 matches to prove the local filter.
    post.mockResolvedValue(
      questionListResponse([
        { frontendQuestionId: '800', title: 'Similar RGB Color', titleSlug: 'similar-rgb-color', difficulty: 'Easy', paidOnly: false },
        { frontendQuestionId: '1', title: 'Two Sum', titleSlug: 'two-sum', difficulty: 'Easy', paidOnly: false },
        { frontendQuestionId: '8', title: 'String to Integer (atoi)', titleSlug: 'string-to-integer-atoi', difficulty: 'Medium', paidOnly: false },
      ]),
    );

    const results = await new LeetCodeCrawler().searchProblems('8. String to Integer', 10);

    expect(post).toHaveBeenCalledTimes(1);
    const vars = (post.mock.calls[0][1] as { variables: Record<string, unknown> }).variables;
    expect(vars).toMatchObject({ limit: 50, skip: 0, filters: { searchKeywords: 'String to Integer' } });
    expect(results.map(r => r.questionId)).toEqual(['8', '800']);
  });

  it('"number. title" query falls back to all title matches when none share the prefix', async () => {
    post.mockResolvedValue(questionListResponse([questionListFixture[0]]));

    const results = await new LeetCodeCrawler().searchProblems('7. Two Sum', 10);

    expect(results.map(r => r.questionId)).toEqual(['1']);
  });

  it('reads a list entry as LeetCode sends it (excerpt of a captured answer)', async () => {
    post.mockResolvedValue(graphqlResponse({ problemsetQuestionList: { total: 4124, questions: [capturedListEntry] } }));

    const results = await new LeetCodeCrawler().searchProblems('Two Sum', 10);

    expect(results).toEqual([{ questionId: '1', title: 'Two Sum', titleSlug: 'two-sum', difficulty: 'Easy' }]);
  });

  it('sends its requests through an injected transport instead of axios', async () => {
    const transport = vi.fn<Transport>().mockResolvedValue(questionListResponse(questionListFixture).data);

    const results = await new LeetCodeCrawler({ transport }).searchProblems('Sum', 10);

    expect(post).not.toHaveBeenCalled();
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport.mock.calls[0][0]).toContain('query problemsetQuestionList(');
    expect(transport.mock.calls[0][1]).toEqual({ categorySlug: '', limit: 10, skip: 0, filters: { searchKeywords: 'Sum' } });
    expect(results.map(r => r.questionId)).toEqual(['1', '4', '8', '80', '85', '86', '800']);
  });

  // Used to resolve with [] (after a console.error), which the QuickPick shows as "no matches".
  // The extension shows this message in its list, under "Search error" (src/pickProblem.ts)
  it('rejects when the request fails instead of resolving with [] as if nothing matched', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    post.mockRejectedValue(new Error('Network Error'));

    const error = await rejectionOf(new LeetCodeCrawler().searchProblems('Two Sum', 10));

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

    const error = await rejectionOf(new LeetCodeCrawler().searchProblems('Two Sum', 10));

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

  // A number search needs several windows; "1. Two Sum" is the number + title form
  it.each(['1', '1. Two Sum'])('a "%s" query rejects as a typed error too, after one request', async (query) => {
    post.mockRejectedValue(new Error('Network Error'));

    await expect(new LeetCodeCrawler().searchProblems(query, 10)).rejects.toMatchObject({ kind: 'network' });
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('fails a number search when one of its windows fails, instead of returning a partial list', async () => {
    // Windows for "8": skip 0 answers, skip 60 is rate-limited, so skip 780 is never asked for
    const rejection = httpError(429);
    post.mockImplementation(async (_url, body) => {
      const { skip } = (body as { variables: { skip: number } }).variables;
      if (skip === 60) {
        throw rejection;
      }
      return questionListResponse(skip === 0 ? [questionListFixture[1]] : [questionListFixture[2]]);
    });
    const crawler = new LeetCodeCrawler();

    const error = await rejectionOf(crawler.searchProblems('8', 10));

    expect(error).toBeInstanceOf(LeetCodeError);
    expect(error).toMatchObject({ kind: 'rate-limited' });
    expect(error.cause).toBe(rejection);
    expect(post.mock.calls.map(call => (call[1] as { variables: { skip: number } }).variables.skip)).toEqual([0, 60]);

    // Nothing of the failed search is cached: the same search asks LeetCode again, all three windows
    post.mockResolvedValue(questionListResponse(questionListFixture));
    const results = await crawler.searchProblems('8', 10);

    expect(post).toHaveBeenCalledTimes(5);
    expect(results.map(r => r.questionId)).toEqual(['8', '80', '85', '86', '800']);
  });

  it('caches nothing from a failed search: the same query is asked again once LeetCode answers', async () => {
    const crawler = new LeetCodeCrawler();
    post.mockRejectedValueOnce(new Error('Network Error'));
    post.mockResolvedValue(questionListResponse(questionListFixture));

    await expect(crawler.searchProblems('Sum', 10)).rejects.toBeInstanceOf(LeetCodeError);
    const results = await crawler.searchProblems('Sum', 10);

    expect(post).toHaveBeenCalledTimes(2);
    expect(results.map(r => r.questionId)).toEqual(['1', '4', '8', '80', '85', '86', '800']);
  });

  // Used to be shown, and cached for 5 minutes, as "no matches"
  it('reports an answer without a problem list as an error instead of "no matches", and caches nothing', async () => {
    post.mockResolvedValueOnce(graphqlResponse({ problemsetQuestionList: null }));
    post.mockResolvedValue(questionListResponse(questionListFixture));
    const crawler = new LeetCodeCrawler();

    const error = await rejectionOf(crawler.searchProblems('Sum', 10));

    expect(error).toBeInstanceOf(LeetCodeError);
    expect(error).toMatchObject({
      kind: 'blocked',
      message: 'LeetCode did not return the problem list. Try again in a few minutes.',
    });

    const results = await crawler.searchProblems('Sum', 10);
    expect(post).toHaveBeenCalledTimes(2);
    expect(results.map(r => r.questionId)).toEqual(['1', '4', '8', '80', '85', '86', '800']);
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
      message: "LeetCode's answer to the search has an unexpected shape — the extension may need an update.",
    });
  });

  it('caches by normalised query and limit', async () => {
    post.mockResolvedValue(questionListResponse(questionListFixture));
    const crawler = new LeetCodeCrawler();

    await crawler.searchProblems('Two Sum', 10);
    await crawler.searchProblems('  two sum ', 10);
    expect(post).toHaveBeenCalledTimes(1);

    await crawler.searchProblems('Two Sum', 5);
    expect(post).toHaveBeenCalledTimes(2);
  });
});

// BACKLOG P0-10b. The searches of P0-10d and P0-10e run over every problem LeetCode lists, and no request gets more
// than 100 entries, whatever `limit` asks for (captured 2026-11-28: 200 asked, 100 answered), so the list comes in
// pages. Nothing uses it yet.
describe('fetchProblemList', () => {
  /** Problem number `n` as the list shows it. Every seventh problem is Premium-only, so the flag is not one value throughout. */
  function listed(n: number): RawQuestion {
    return { frontendQuestionId: String(n), title: `Problem ${n}`, titleSlug: `problem-${n}`, difficulty: 'Easy', paidOnly: n % 7 === 0 };
  }

  /** A fake LeetCode that lists `count` problems this way: `total` on every page, and the page from `skip` on — at most `limit` entries, and never more than 100. */
  function leetCodeListing(count: number): Transport {
    const questions = Array.from({ length: count }, (_, index) => listed(index + 1));
    return async (_query, variables) => {
      const { limit, skip } = variables as { limit: number; skip: number };
      return graphqlResponse({ problemsetQuestionList: { total: count, questions: questions.slice(skip, skip + Math.min(limit, 100)) } }).data;
    };
  }

  /** The `skip` of every request a `vi.fn<Transport>` got. */
  function skipsOf(transport: { mock: { calls: unknown[][] } }): number[] {
    return transport.mock.calls.map(call => (call[1] as { skip: number }).skip);
  }

  /**
   * A `vi.fn` that answers the first request with the one page `list` and every later one with an empty page — what the
   * Done-when names as what ends the requests; no capture shows what LeetCode answers past the end of a list.
   */
  function answeringOnePage(list: unknown) {
    const page = graphqlResponse({ problemsetQuestionList: list }).data;
    return vi.fn<Transport>().mockResolvedValueOnce(page).mockResolvedValue(graphqlResponse({ problemsetQuestionList: { total: 0, questions: [] } }).data);
  }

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

  // The short last page is asked for, and no page beyond the last: 4200 is 42 pages exactly
  it.each([
    [0, 1],
    [1, 1],
    [100, 1],
    [101, 2],
    [4200, 42],
  ])('a list of %i problem(s) is fetched in %i request(s), and comes back whole', async (count, requests) => {
    const transport = vi.fn<Transport>(leetCodeListing(count));

    const problems = await new LeetCodeCrawler({ transport }).fetchProblemList();

    expect(transport).toHaveBeenCalledTimes(requests);
    expect(problems).toHaveLength(count);
    expect(problems[problems.length - 1]?.questionId).toBe(count === 0 ? undefined : String(count));
  });

  it('stops at a page that comes back empty, before `total` is reached', async () => {
    // LeetCode counts 300 problems but lists one: the second page is empty, and a third is not asked for
    const transport = vi.fn<Transport>(async (_query, variables) => {
      const { skip } = variables as { skip: number };
      return graphqlResponse({ problemsetQuestionList: { total: 300, questions: skip === 0 ? [listed(1)] : [] } }).data;
    });

    const problems = await new LeetCodeCrawler({ transport }).fetchProblemList();

    expect(skipsOf(transport)).toEqual([0, 100]);
    expect(problems.map(problem => problem.questionId)).toEqual(['1']);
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

    const error = await rejectionOf(new LeetCodeCrawler({ transport }).fetchProblemList());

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
    const crawler = new LeetCodeCrawler({ transport });

    const error = await rejectionOf(crawler.fetchProblemList());

    expect(error).toBeInstanceOf(LeetCodeError);
    expect(error).toMatchObject({ kind: 'rate-limited' });
    expect(error.cause).toBe(rejection);
    expect(skipsOf(transport)).toEqual([0, 100]);

    failing = false;
    const problems = await crawler.fetchProblemList();

    expect(skipsOf(transport)).toEqual([0, 100, 0, 100, 200]);
    expect(problems).toHaveLength(250);
    expect(problems[0].questionId).toBe('1');
    expect(problems[249].questionId).toBe('250');
  });

  it('reports an answer without a problem list as an error, with the message the search gives', async () => {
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
      message: "LeetCode's answer to the search has an unexpected shape — the extension may need an update.",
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
