import { describe, expect, it, vi } from 'vitest';
import { LeetCodeError, Transport } from '../../leetcodeApi';
import { LeetCodeCrawler } from '../../leetcodeCrawler';
import { graphqlResponse, noWait, twoSumQuestion } from './fixtures';
// Captured from LeetCode on 2026-11-28 and copied byte for byte out of the git-ignored `handoff/`:
//   handoff/repro/api-probe/responses/r10-daily.json (HTTP 400): LeetCode's refusal of a query that asked for a field
//   it does not serve on that query. Read here as what a refusal of `hints` would come back as.
import dailyRefusedResponse from './responses/r10-daily.json';

// BACKLOG P1-10e, the request half of "LeetCode: Show Hints" (the command is P1-10h). LeetCode keeps a problem's hints behind
// `hints` on `question(titleSlug:)`, and the crawler asks for that field alone, so that a field LeetCode may not serve fails
// the command alone. No capture of an answer to this query is under src/test/ (P2-73): every answer below is written to the
// shape the backlog names, `hints` a list of strings.

/** One request as the crawler sent it. */
interface Request {
  query: string;
  variables: Record<string, unknown>;
}

/**
 * Three strings as the hints of a problem, in an order that no sort gives back: not by length, not alphabetical, nor either
 * reversed.
 */
const hints = [
  'Check every pair of numbers, and stop at the first pair that adds up to the target.',
  'That is too slow.',
  'Keep each number in a hash map, and look for the target minus it.',
];

/** `data` of an answer to the hints query, with `hints` as given. */
const hintsAnswer = (hints: unknown): unknown => graphqlResponse({ question: { hints } }).data;

/** A transport that records its requests in `requests` and answers each with `body`, a response body. */
function leetCode(requests: Request[], body: unknown = hintsAnswer(hints)): Transport {
  return async (query, variables) => {
    requests.push({ query, variables });
    return body;
  };
}

/** What axios rejects with when LeetCode answers outside 2xx: the status and the parsed body. */
function httpError(status: number, data?: unknown): Error {
  return Object.assign(new Error(`Request failed with status code ${status}`), { response: { status, data } });
}

describe('fetchHints', () => {
  it('asks for the hints alone, by the slug it is given', async () => {
    const requests: Request[] = [];

    await new LeetCodeCrawler({ transport: leetCode(requests) }).fetchHints('pascals-triangle');

    expect(requests).toHaveLength(1);
    expect(requests[0].variables).toEqual({ titleSlug: 'pascals-triangle' });
    // The query with its lines trimmed and its blank lines out: `hints` under `question`, and no other field
    expect(requests[0].query.split('\n').map(line => line.trim()).filter(line => line !== '')).toEqual([
      'query questionHints($titleSlug: String!) {',
      'question(titleSlug: $titleSlug) {',
      'hints',
      '}',
      '}',
    ]);
  });

  it("resolves with LeetCode's hints, in LeetCode's order", async () => {
    expect(await new LeetCodeCrawler({ transport: leetCode([]) }).fetchHints('pascals-triangle')).toEqual(hints);
  });

  it('resolves with an empty list for a problem LeetCode lists no hints for', async () => {
    expect(await new LeetCodeCrawler({ transport: leetCode([], hintsAnswer([])) }).fetchHints('two-sum')).toEqual([]);
  });

  it('asks LeetCode on every call: no answer of it is kept', async () => {
    const requests: Request[] = [];
    const crawler = new LeetCodeCrawler({ transport: leetCode(requests) });

    await crawler.fetchHints('two-sum');
    await crawler.fetchHints('two-sum');

    expect(requests).toHaveLength(2);
  });

  // Which message a kind carries is pinned by leetcodeApi.test.ts: here that a failed request of each kind comes out typed, with its cause
  // A failure that may pass is tried three times (BACKLOG P1-7), a refusal once
  it.each([
    ['a network failure', new Error('Network Error'), 'network', 3],
    // What axios rejects with at a request's deadline (P1-14)
    ['a timeout', Object.assign(new Error('timeout exceeded'), { code: 'ECONNABORTED' }), 'timeout', 3],
    ['HTTP 429', httpError(429), 'rate-limited', 3],
    // A server error is an outage
    ['HTTP 503', httpError(503), 'blocked', 3],
    ['HTTP 400 with GraphQL `errors` (captured body)', httpError(400, dailyRefusedResponse), 'graphql', 1],
  ])('rejects with a typed error for %s, keeps the request error as `cause` and asks for nothing more', async (_, rejection, kind, tries) => {
    const transport = vi.fn<Transport>().mockRejectedValue(rejection);

    const fetching = new LeetCodeCrawler({ transport, wait: noWait }).fetchHints('two-sum');
    await expect(fetching).rejects.toBeInstanceOf(LeetCodeError);
    await expect(fetching).rejects.toMatchObject({ kind, cause: rejection });
    expect(transport).toHaveBeenCalledTimes(tries);
  });

  // Reading such an answer would crash, or show a hint that is not text
  it.each([
    ['a question that is not an object', { question: 'two-sum' }],
    ['a question without `hints`', { question: {} }],
    ['`hints` null', { question: { hints: null } }],
    ['a hint that is not a string', { question: { hints: ['Keep each number in a hash map.', 7] } }],
    ['`hints` a string', { question: { hints: 'Keep each number in a hash map.' } }],
    // A body without `data` at all never gets here: `responseData` refuses it with a `blocked` error of its own
    ['a `data` without `question`', {}],
  ])('rejects with a typed "blocked" error for an unexpected shape: %s', async (_, data) => {
    const transport = vi.fn<Transport>().mockResolvedValue({ data });

    await expect(new LeetCodeCrawler({ transport }).fetchHints('two-sum')).rejects.toMatchObject({
      name: 'LeetCodeError',
      kind: 'blocked',
      message: 'LeetCode\'s answer about the hints of "two-sum" has an unexpected shape — the extension may need an update.',
    });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('reports a problem LeetCode has no answer for as `fetchProblem` does, by the slug it asked with', async () => {
    await expect(new LeetCodeCrawler({ transport: leetCode([], graphqlResponse({ question: null }).data) }).fetchHints('pascals-triangle')).rejects.toMatchObject({
      name: 'LeetCodeError',
      kind: 'not-found',
      message: 'LeetCode has no problem "pascals-triangle". It may have been removed or renamed.',
    });
  });

  // Both a request that is answered and one that fails: either could touch the remembered problem
  it('leaves the problem `fetchProblem` last resolved with as it was, after a failed request and after an answered one', async () => {
    const requests: Request[] = [];
    const crawler = new LeetCodeCrawler({ transport: async (query, variables) => {
      requests.push({ query, variables });
      if (!query.includes('hints')) {
        return { data: { question: twoSumQuestion } };
      }
      return { data: { question: variables.titleSlug === 'two-sum' ? { hints: null } : { hints: ['Keep each number in a hash map.'] } } };
    } });
    const problem = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');

    await crawler.fetchHints('two-sum').catch(() => undefined);
    await crawler.fetchHints('pascals-triangle');

    expect(crawler.lastFetchedProblem()).toBe(problem);
    expect(requests.map(request => request.variables.titleSlug)).toEqual(['two-sum', 'two-sum', 'pascals-triangle']);
  });
});
