import { describe, expect, it } from 'vitest';
import { Transport } from '../../leetcodeApi';
import { LeetCodeCrawler } from '../../leetcodeCrawler';
import { noWait, twoSumQuestion } from './fixtures';

// BACKLOG P1-10c. The problem `fetchProblem` last resolved with, which the crawler hands out through `lastFetchedProblem()`:
// what a command finds a problem's link from when the active file's docstring carries none (P1-10d). On an injected transport:
// nothing here reaches LeetCode.

/** "Pascal's Triangle": the Two Sum answer with another number, title and slug, so that two problems are told apart. */
const pascalsTriangle = { ...twoSumQuestion, questionId: '118', title: "Pascal's Triangle" };

const twoSumUrl = 'https://leetcode.com/problems/two-sum/';
const pascalsTriangleUrl = 'https://leetcode.com/problems/pascals-triangle/';

/**
 * A LeetCode that answers each problem query with the problem of the slug asked for — every other slug gets Two Sum —,
 * and rejects with `Network Error` for a slug in `unreachable`. Each slug asked for is pushed onto `requests`.
 */
function leetCode(requests: string[], unreachable: string[] = []): Transport {
  return async (_query, variables) => {
    const { titleSlug } = variables as { titleSlug: string };
    requests.push(titleSlug);
    if (unreachable.includes(titleSlug)) {
      throw new Error('Network Error');
    }
    return { data: { question: titleSlug === 'pascals-triangle' ? pascalsTriangle : twoSumQuestion } };
  };
}

describe('lastFetchedProblem', () => {
  it('is undefined until a fetch resolves with a problem, and a crawler does not see what another resolved with', async () => {
    const crawler = new LeetCodeCrawler({ transport: leetCode([]) });

    expect(crawler.lastFetchedProblem()).toBeUndefined();

    await crawler.fetchProblem(1, 'Two Sum', 'two-sum');

    expect(crawler.lastFetchedProblem()?.url).toBe(twoSumUrl);
    expect(new LeetCodeCrawler({ transport: leetCode([]) }).lastFetchedProblem()).toBeUndefined();
  });

  it('is the problem the last fetch resolved with: of two problems, the second', async () => {
    const crawler = new LeetCodeCrawler({ transport: leetCode([]) });

    await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
    const second = await crawler.fetchProblem(118, "Pascal's Triangle", 'pascals-triangle');

    expect(second.url).toBe(pascalsTriangleUrl);
    expect(crawler.lastFetchedProblem()).toEqual(second);
  });

  it('is set by a fetch the cache answers too: a problem fetched again is the last one again', async () => {
    const requests: string[] = [];
    const crawler = new LeetCodeCrawler({ transport: leetCode(requests) });

    await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
    await crawler.fetchProblem(118, "Pascal's Triangle", 'pascals-triangle');
    const again = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');

    // Two requests for three fetches: the third was answered from the cache
    expect(requests).toEqual(['two-sum', 'pascals-triangle']);
    expect(crawler.lastFetchedProblem()).toEqual(again);
  });

  it('is today\'s challenge once the daily fetch resolved with it', async () => {
    const crawler = new LeetCodeCrawler({
      transport: async (_query, variables) => ({
        data: 'titleSlug' in variables
          ? { question: pascalsTriangle }
          : { activeDailyCodingChallengeQuestion: { question: { questionId: '118', title: "Pascal's Triangle", titleSlug: 'pascals-triangle' } } },
      }),
    });

    await crawler.fetchDailyProblem();

    expect(crawler.lastFetchedProblem()?.url).toBe(pascalsTriangleUrl);
  });

  it('is not changed by a fetch that rejects: none is remembered when there was none, and the one before stays', async () => {
    const crawler = new LeetCodeCrawler({ transport: leetCode([], ['pascals-triangle']), wait: noWait });

    await expect(crawler.fetchProblem(118, "Pascal's Triangle", 'pascals-triangle')).rejects.toThrow('Could not reach LeetCode');
    expect(crawler.lastFetchedProblem()).toBeUndefined();

    const twoSum = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
    await expect(crawler.fetchProblem(118, "Pascal's Triangle", 'pascals-triangle')).rejects.toThrow('Could not reach LeetCode');

    expect(crawler.lastFetchedProblem()).toEqual(twoSum);
  });

  // It is what the crawler last resolved with, not an answer kept to be served again: `clearCache()` makes the next fetch ask
  // LeetCode, and does not undo that
  it('stays through clearCache(), which makes the next fetch ask LeetCode again', async () => {
    const requests: string[] = [];
    const crawler = new LeetCodeCrawler({ transport: leetCode(requests) });

    const twoSum = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
    crawler.clearCache();

    expect(crawler.lastFetchedProblem()).toEqual(twoSum);

    await crawler.fetchProblem(1, 'Two Sum', 'two-sum');

    expect(requests).toEqual(['two-sum', 'two-sum']);
    expect(crawler.lastFetchedProblem()).toEqual(twoSum);
  });
});
