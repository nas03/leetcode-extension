import { describe, expect, it, vi } from 'vitest';
import { LeetCodeError, Transport } from '../../leetcodeApi';
import { LeetCodeCrawler } from '../../leetcodeCrawler';
import { graphqlResponse, noWait, twoSumQuestion } from './fixtures';
// Captured from LeetCode on 2026-11-28 and copied byte for byte out of the git-ignored `handoff/`:
//   handoff/repro/api-probe/responses/r10-daily.json (HTTP 400): LeetCode's refusal of a query that asked for a field
//   it does not serve on that query. Read here as what a refusal of `hints` would come back as.
import dailyRefusedResponse from './responses/r10-daily.json';
// Captured from LeetCode on 2026-11-30, by a human, with the crawler's own query and unauthenticated (BACKLOG P2-73): every answer HTTP 200,
// copied byte for byte into src/test/unit/responses/ (commit 8853559); made with capture2.mjs of .claude/loop/live-capture/, the source
// CLAUDE.md's "Network" convention asks a header to name (BACKLOG P2-299, P2-398). What the four show:
//   live-hints-two-sum.json: three hints, plain sentences; the second holds HTML, three names in <code> tags
//   live-hints-add-two-numbers.json, live-hints-combine-two-tables.json: "hints": [] — LeetCode lists no hints for them
//   live-hints-meeting-rooms.json: "hints": null — a Premium-only problem
import addTwoNumbersResponse from './responses/live-hints-add-two-numbers.json';
import combineTwoTablesResponse from './responses/live-hints-combine-two-tables.json';
import meetingRoomsResponse from './responses/live-hints-meeting-rooms.json';
import twoSumResponse from './responses/live-hints-two-sum.json';

// BACKLOG P1-10e, the request half of "LeetCode: Show Hints" (the command is P1-10h). LeetCode keeps a problem's hints behind
// `hints` on `question(titleSlug:)`, and the crawler asks for that field alone, so that a field LeetCode may not serve fails
// the command alone. The answers below are LeetCode's as captured where a capture holds the case ("[captured]", BACKLOG P2-73), and
// written to the shape the captures show where none does.

/** One request as the crawler sent it. */
interface Request {
  query: string;
  variables: Record<string, unknown>;
}

/**
 * Three strings as the hints of a problem, in an order that no sort gives back: not by length, not alphabetical, nor either
 * reversed. Plain text: `fetchHints` leaves a hint that is plain as it is.
 */
const hints = [
  'Check every pair of numbers, and stop at the first pair that adds up to the target.',
  'That is too slow.',
  'Keep each number in a hash map, and look for the target minus it.',
];

/**
 * Two Sum's three hints as `fetchHints` hands them over: their text as captured, and in the second the `<code>` tags gone, what
 * they held in single quotes as a docstring shows it (`htmlToText`).
 */
const twoSumHintsAsText = [
  "A really brute force way would be to search for all possible pairs of numbers but that would be too slow. Again, it's best to try out brute force solutions just for completeness. It is from these brute force solutions that you can come up with optimizations.",
  "So, if we fix one of the numbers, say 'x', we have to scan the entire array to find the next number 'y' which is 'value - x' where value is the input parameter. Can we change our array somehow so that this search becomes faster?",
  'The second train of thought is, without changing the array, can we use additional space somehow? Like maybe a hash map to speed up the search?',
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

  // [captured 2026-11-30] The fixture is a claim too: three hints, plain sentences, the second alone in HTML — three names in <code> tags
  it('the capture of Two Sum holds three hints, the second alone in HTML', () => {
    expect(twoSumResponse.data.question.hints).toHaveLength(3);
    expect(twoSumResponse.data.question.hints.map((hint) => /<\/?[a-z]+[^>]*>/.test(hint))).toEqual([false, true, false]);
  });

  it("resolves with Two Sum's hints as LeetCode's capture gives them, each as text: the tags gone and what they held in single quotes", async () => {
    expect(await new LeetCodeCrawler({ transport: leetCode([], twoSumResponse) }).fetchHints('two-sum')).toEqual(twoSumHintsAsText);
  });

  // No capture holds a hint in these shapes: read from `htmlToText`, as the HTML of a description is
  it.each([
    ['an entity in its code', 'Use <code>nums[i] &lt; 0</code>', "Use 'nums[i] < 0'"],
    ['bold and italic', '<strong>Brute force</strong> is <em>too slow</em>', 'Brute force is too slow'],
    ['a superscript and a subscript', 'x<sup>2</sup> and a<sub>i</sub>', 'x^2 and a_i'],
    ['two paragraphs', '<p>First.</p><p>Then.</p>', 'First.\n\nThen.'],
    ['a list', '<ul><li>Sort.</li><li>Two pointers.</li></ul>', '• Sort.\n\n• Two pointers.'],
    // Blank, it adds no row to the list (BACKLOG P1-10g)
    ['tags alone', '<p></p>', ''],
  ])('resolves with a hint as text from %s', async (_, html, text) => {
    expect(await new LeetCodeCrawler({ transport: leetCode([], hintsAnswer([html])) }).fetchHints('two-sum')).toEqual([text]);
  });

  // A hint is no description: nothing of it is cut as an examples section is, though it start as one
  it('keeps a hint whole that starts with "Example:", where the examples of a description are cut out', async () => {
    expect(await new LeetCodeCrawler({ transport: leetCode([], hintsAnswer(['Example 1: sorted, the pairs that add up are next to each other.'])) }).fetchHints('two-sum'))
      .toEqual(['Example 1: sorted, the pairs that add up are next to each other.']);
  });

  // [captured 2026-11-30] Two problems LeetCode lists no hints for are answered with an empty list, and not with null
  it.each([
    ['Add Two Numbers', addTwoNumbersResponse],
    ['Combine Two Tables', combineTwoTablesResponse],
  ])('resolves with an empty list for %s, as captured', async (_, body) => {
    expect(body).toEqual({ data: { question: { hints: [] } } });
    expect(await new LeetCodeCrawler({ transport: leetCode([], body) }).fetchHints('two-sum')).toEqual([]);
  });

  // [captured 2026-11-30, live-hints-meeting-rooms.json] A Premium-only problem is answered with null, where a problem LeetCode lists no hints
  // for is answered with [] (the two captures above). Reported as the Premium problem it is, as `fetchProblem` and `fetchExamples` report
  // one — not as an answer of an unexpected shape, which asks for an update of the extension (BACKLOG P2-73: up to it null was `blocked`)
  it('reports a Premium-only problem by its slug, from the capture', async () => {
    expect(meetingRoomsResponse).toEqual({ data: { question: { hints: null } } });
    await expect(new LeetCodeCrawler({ transport: leetCode([], meetingRoomsResponse) }).fetchHints('meeting-rooms')).rejects.toMatchObject({
      name: 'LeetCodeError',
      kind: 'paid-only',
      message: '"meeting-rooms" is a LeetCode Premium problem: its hints are only available to subscribers.',
    });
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
    // `hints` null is no unexpected shape since BACKLOG P2-73: a Premium-only problem's answer, reported as that ("as captured" above)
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
      // The failed request is a Premium-only problem's answer since BACKLOG P2-73: `paid-only` now, `blocked` before — a failure either way
      return { data: { question: variables.titleSlug === 'two-sum' ? { hints: null } : { hints: ['Keep each number in a hash map.'] } } };
    } });
    const problem = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');

    await crawler.fetchHints('two-sum').catch(() => undefined);
    await crawler.fetchHints('pascals-triangle');

    expect(crawler.lastFetchedProblem()).toBe(problem);
    expect(requests.map(request => request.variables.titleSlug)).toEqual(['two-sum', 'two-sum', 'pascals-triangle']);
  });
});
