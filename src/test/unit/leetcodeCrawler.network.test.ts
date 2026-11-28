import axios from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LeetCodeCrawler } from '../../leetcodeCrawler';
import { graphqlResponse, questionListFixture, RawQuestion, treeSnippet, twoSumQuestion } from './fixtures';

// axios is a CommonJS package consumed via a default import. Vitest replaces
// the module for every importer (including src/leetcodeCrawler.ts) and the
// factory must expose the same `default` shape the product code relies on.
vi.mock('axios', () => ({
  default: { post: vi.fn() },
}));

const post = vi.mocked(axios.post);
const GRAPHQL_URL = 'https://leetcode.com/graphql/';

function questionListResponse(questions: RawQuestion[]) {
  return graphqlResponse({ problemsetQuestionList: { total: questions.length, questions } });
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
    });
    expect(problem.description).not.toContain('Example 1');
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
        },
      }),
    );

    const problem = await new LeetCodeCrawler().fetchProblem(94, 'Binary Tree Inorder Traversal', 'binary-tree-inorder-traversal');

    expect(problem.codeSnippet).toContain('class TreeNode:');
    expect(problem.codeSnippet).toContain('# Definition for a binary tree node.');
    expect(problem.problemNumber).toBe(94);
  });

  it('rejects with a "not found" error when the question is null', async () => {
    post.mockResolvedValue(graphqlResponse({ question: null }));

    await expect(new LeetCodeCrawler().fetchProblem(1, 'Two Sum', 'two-sum')).rejects.toThrow(
      /Problem "Two Sum" \(1\) not found/,
    );
  });

  it('rejects when there is no python3 snippet', async () => {
    post.mockResolvedValue(graphqlResponse({ question: { ...twoSumQuestion, codeSnippets: [] } }));

    // KNOWN QUIRK (pinned, not endorsed): fetchProblem raises
    // "Python3 code snippet not found for problem: ..." but its catch block
    // rewrites any message containing "not found" into the generic
    // "Problem ... not found" message, hiding the real cause.
    await expect(new LeetCodeCrawler().fetchProblem(1, 'Two Sum', 'two-sum')).rejects.toThrow(
      /Problem "Two Sum" \(1\) not found/,
    );
  });

  it('keeps a failed request as `cause` of the "Failed to fetch problem" error', async () => {
    const networkError = new Error('Network Error');
    post.mockRejectedValue(networkError);

    const error = await rejectionOf(new LeetCodeCrawler().fetchProblem(1, 'Two Sum', 'two-sum'));

    expect(error.message).toBe('Failed to fetch problem: Network Error');
    expect(error.cause).toBe(networkError);
  });

  it('keeps a failed request as `cause` of the "not found" error', async () => {
    const httpError = Object.assign(new Error('Request failed with status code 404'), { response: { status: 404 } });
    post.mockRejectedValue(httpError);

    const error = await rejectionOf(new LeetCodeCrawler().fetchProblem(1, 'Two Sum', 'two-sum'));

    expect(error.message).toBe(
      'Problem "Two Sum" (1) not found. Please verify the problem name matches LeetCode\'s exact title.',
    );
    expect(error.cause).toBe(httpError);
  });

  it('retries with the name-derived slug when the given slug returns nothing', async () => {
    post
      .mockResolvedValueOnce(graphqlResponse({ question: null }))
      .mockResolvedValueOnce(graphqlResponse({ question: twoSumQuestion }));

    const problem = await new LeetCodeCrawler().fetchProblem(1, 'Two Sum', 'wrong-slug');

    expect(problem.title).toBe('Two Sum');
    expect(post).toHaveBeenCalledTimes(2);
    const retry = post.mock.calls[1][1] as { variables: { titleSlug: string } };
    expect(retry.variables.titleSlug).toBe('two-sum');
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
        { frontendQuestionId: '800', title: 'Similar RGB Color', titleSlug: 'similar-rgb-color', difficulty: 'Easy' },
        { frontendQuestionId: '1', title: 'Two Sum', titleSlug: 'two-sum', difficulty: 'Easy' },
        { frontendQuestionId: '8', title: 'String to Integer (atoi)', titleSlug: 'string-to-integer-atoi', difficulty: 'Medium' },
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

  it('returns [] (does not throw) when the request fails', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    post.mockRejectedValue(new Error('Network Error'));

    const results = await new LeetCodeCrawler().searchProblems('Two Sum', 10);

    expect(results).toEqual([]);
    expect(errorSpy).toHaveBeenCalledTimes(1);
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
