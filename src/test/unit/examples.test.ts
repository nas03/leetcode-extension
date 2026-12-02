import { describe, expect, it, vi } from 'vitest';
import { LeetCodeError, Transport } from '../../leetcodeApi';
import { LeetCodeCrawler } from '../../leetcodeCrawler';
import { htmlToText } from '../../text/html';
import { exampleCases } from '../../text/exampleCases';
import { exampleInputs } from '../../text/runnable';
import { graphqlResponse, noWait, questionListFixture, twoSumQuestion } from './fixtures';
// Captured from LeetCode and copied byte for byte into src/test/unit/responses/, each by its source as CLAUDE.md's "Network" convention asks (BACKLOG P2-299).
// Each human's script sits in .claude/loop/live-capture/, and what the capture holds is in the record of the item named with it:
//   live-examples-two-sum.json, live-examples-add-two-numbers.json, live-examples-binary-tree-maximum-path-sum.json, live-examples-lru-cache.json,
//     live-examples-meeting-rooms.json (captured by a human on 2026-11-30 with capture2.mjs, unauthenticated, HTTP 200;
//     BACKLOG P2-87): answers to this very query — `exampleTestcases` one string, an argument per line;
//     `metaData` a string, CRLF in two of them; all three fields null for the Premium-only Meeting Rooms
//   live-examples-rotate-array.json, live-examples-merge-sorted-array.json (captured by a human on 2026-12-01 with capture3.mjs, this query,
//     unauthenticated, HTTP 200; BACKLOG P2-182): the same query for two problems whose method returns nothing
//   live-examples-reorder-list.json, live-examples-flatten-binary-tree-to-linked-list.json (captured by a human on 2026-12-01 with capture4.mjs, this query,
//     unauthenticated, HTTP 200; BACKLOG P2-193): the same query for two such problems, over a linked list and over a tree
//   r10-daily.json (captured on 2026-11-28; handoff/repro/api-probe/responses/r10-daily.json, HTTP 400): LeetCode's refusal of a query that
//     asked for a field it does not serve on that query. Read here as what a refusal of the examples' two fields would come back as
import addTwoNumbersResponse from './responses/live-examples-add-two-numbers.json';
import dailyRefusedResponse from './responses/r10-daily.json';
import flattenResponse from './responses/live-examples-flatten-binary-tree-to-linked-list.json';
import lruCacheResponse from './responses/live-examples-lru-cache.json';
import maxPathSumResponse from './responses/live-examples-binary-tree-maximum-path-sum.json';
import meetingRoomsResponse from './responses/live-examples-meeting-rooms.json';
import mergeSortedArrayResponse from './responses/live-examples-merge-sorted-array.json';
import reorderListResponse from './responses/live-examples-reorder-list.json';
import rotateArrayResponse from './responses/live-examples-rotate-array.json';
import twoSumResponse from './responses/live-examples-two-sum.json';

// BACKLOG P1-11b, the request of "LeetCode: Run Examples" (the command is P1-11f; nothing calls the request yet), and P2-95, the shape of its answer
// as captured. The examples of a problem are LeetCode's to give when the command runs: the description with its examples kept, `exampleTestcases`
// and `metaData`. The crawler asks for the three in a request of their own and keeps nothing. The answers below are LeetCode's as captured, but for
// the shapes no capture holds (an empty text of test cases, the refusals of an unexpected shape) and a short description where no spec reads it.

/** One request as the crawler sent it. */
interface Request {
  query: string;
  variables: Record<string, unknown>;
}

/** Two Sum's answer to the examples query, as captured: `exampleTestcases` is one text, `"[2,7,11,15]\n9\n[3,2,4]\n6\n[3,3]\n6"`. */
const twoSumExamples = twoSumResponse.data.question;

/** Two Sum's `metaData` as captured: the text of a JSON object, which the crawler does not read. */
const twoSumMetaData = twoSumExamples.metaData;

/**
 * Two Sum's test cases as the crawler hands them over: the lines of the captured text, written out here so that a crawler that reads the text otherwise
 * hands back another list. They are in an order that no sort gives back (see "hands the test cases back" below).
 */
const twoSumTestcases = ['[2,7,11,15]', '9', '[3,2,4]', '6', '[3,3]', '6'];

/** A description short enough to read, for answers whose text no spec reads. */
const shortContent = '<p>Given an array of integers <code>nums</code>, return the indices of the two numbers that add up to <code>target</code>.</p>';

/** The body of an answer to the examples query, with `question` as given — what a transport resolves with. */
const examplesAnswer = (question: unknown): unknown => graphqlResponse({ question }).data;

/** A transport that records its requests in `requests` and answers each with `body`, a response body: Two Sum's captured answer by default. */
function leetCode(requests: Request[], body: unknown = twoSumResponse): Transport {
  return async (query, variables) => {
    requests.push({ query, variables });
    return body;
  };
}

/** What axios rejects with when LeetCode answers outside 2xx: the status and the parsed body. */
function httpError(status: number, data?: unknown): Error {
  return Object.assign(new Error(`Request failed with status code ${status}`), { response: { status, data } });
}

describe('fetchExamples', () => {
  it('asks for the three fields alone, by the slug it is given', async () => {
    const requests: Request[] = [];

    await new LeetCodeCrawler({ transport: leetCode(requests) }).fetchExamples('pascals-triangle');

    expect(requests).toHaveLength(1);
    expect(requests[0].variables).toEqual({ titleSlug: 'pascals-triangle' });
    // The query with its lines trimmed and its blank lines out: three fields under `question`, and no other
    expect(requests[0].query.split('\n').map(line => line.trim()).filter(line => line !== '')).toEqual([
      'query questionExamples($titleSlug: String!) {',
      'question(titleSlug: $titleSlug) {',
      'content',
      'exampleTestcases',
      'metaData',
      '}',
      '}',
    ]);
  });

  // Not two fields of the problem query: every captured answer under src/test/unit/responses/ and every fixture written by hand answers that
  // query as it is, so each would be of an unexpected shape from the day the two were required there (BACKLOG P1-11b, its Notes)
  it('names the two fields of the examples in that query alone: no other request of the crawler carries them', async () => {
    const requests: Request[] = [];
    // Each answer by the name of its query: a field moved from one query to another then shows in the requests alone
    const crawler = new LeetCodeCrawler({ transport: async (query, variables) => {
      requests.push({ query, variables });
      return graphqlResponse(
        query.includes('problemsetQuestionList') ? { problemsetQuestionList: { total: 1, questions: [questionListFixture[0]] } }
          : query.includes('activeDailyCodingChallengeQuestion') ? { activeDailyCodingChallengeQuestion: { question: { questionId: '1', title: 'Two Sum', titleSlug: 'two-sum' } } }
            : query.includes('questionExamples') ? { question: twoSumExamples }
              : query.includes('questionHints') ? { question: { hints: [] } }
                : { question: twoSumQuestion },
      ).data;
    } });

    await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
    await crawler.fetchDailyProblem();
    await crawler.fetchHints('two-sum');
    await crawler.searchProblems('two');
    await crawler.fetchExamples('two-sum');

    // The problem; which problem the daily challenge is (that problem is the one cached just before, so it is not asked for again); the
    // hints; the list; the examples
    expect(requests).toHaveLength(5);
    expect(requests.map(request => ['exampleTestcases', 'metaData'].filter(field => request.query.includes(field)))).toEqual([
      [], [], [], [], ['exampleTestcases', 'metaData'],
    ]);
  });

  it("resolves with the description as text, its examples kept, LeetCode's test cases line by line and `metaData` as LeetCode sent it", async () => {
    // The capture's claim: one text, an argument per line
    expect(twoSumExamples.exampleTestcases).toBe('[2,7,11,15]\n9\n[3,2,4]\n6\n[3,3]\n6');

    expect(await new LeetCodeCrawler({ transport: leetCode([]) }).fetchExamples('two-sum')).toEqual({
      description: htmlToText(twoSumExamples.content, { keepExamples: true }),
      testcases: twoSumTestcases,
      metaData: twoSumMetaData,
    });
  });

  // Add Two Numbers' `metaData` has CRLF line endings, as captured: handed over as it is — `exampleCases` reads it as JSON, which takes both
  it('hands `metaData` over as LeetCode sent it, its CRLF line endings kept', async () => {
    const { metaData } = addTwoNumbersResponse.data.question;
    expect(metaData).toContain('\r\n');

    const resolved = await new LeetCodeCrawler({ transport: leetCode([], addTwoNumbersResponse) }).fetchExamples('add-two-numbers');

    expect(resolved.metaData).toBe(metaData);
    expect(resolved.testcases).toEqual(['[2,4,3]', '[5,6,4]', '[0]', '[0]', '[9,9,9,9,9,9,9]', '[9,9,9,9]']);
  });

  // The lines of Two Sum's captured text are in an order that no sort gives back — by code unit or by length, ascending or descending, nor the reverse —, so a
  // crawler that sorts by any of them hands back another list
  it("hands the test cases back in LeetCode's order, which no sort gives back", async () => {
    const ascending = [(a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0), (a: string, b: string) => a.length - b.length];
    for (const order of ascending) {
      expect([...twoSumTestcases].sort(order)).not.toEqual(twoSumTestcases);
      expect([...twoSumTestcases].sort(order).reverse()).not.toEqual(twoSumTestcases);
    }

    const resolved = await new LeetCodeCrawler({ transport: leetCode([]) }).fetchExamples('two-sum');

    expect(resolved.testcases).toEqual(twoSumTestcases);
  });

  // BACKLOG P2-95: what the crawler hands over is what `exampleCases` (P1-11c) reads — every captured problem that is no design problem gives one record per
  // example, and the design problem is read by its calls, as any other
  it.each([
    ['two-sum', twoSumResponse, 3],
    ['add-two-numbers', addTwoNumbersResponse, 3],
    ['binary-tree-maximum-path-sum', maxPathSumResponse, 2],
    // A method that returns nothing, as captured (P2-182): its argument is what is compared
    ['rotate-array', rotateArrayResponse, 2],
    ['merge-sorted-array', mergeSortedArrayResponse, 3],
    // The same, over a linked list and over a tree (P2-193)
    ['reorder-list', reorderListResponse, 2],
    ['flatten-binary-tree-to-linked-list', flattenResponse, 3],
  ])('hands `exampleCases` the captured %s in the shape it reads', async (slug, body, count) => {
    const resolved = await new LeetCodeCrawler({ transport: leetCode([], body) }).fetchExamples(slug);

    const cases = exampleCases(resolved);
    expect(cases.kind).toBe('cases');
    expect(cases.kind === 'cases' ? cases.examples.length : 0).toBe(count);
  });

  // BACKLOG P2-182: what the crawler hands over of the two captures is read as a method that returns nothing — the argument `metaData` names, by name
  it.each([
    ['rotate-array', rotateArrayResponse, 'rotate', 'nums'],
    ['merge-sorted-array', mergeSortedArrayResponse, 'merge', 'nums1'],
    ['reorder-list', reorderListResponse, 'reorderList', 'head'],
    ['flatten-binary-tree-to-linked-list', flattenResponse, 'flatten', 'root'],
  ])('hands `exampleCases` the captured %s, whose method returns nothing: the argument it changes, by name', async (slug, body, method, changed) => {
    const cases = exampleCases(await new LeetCodeCrawler({ transport: leetCode([], body) }).fetchExamples(slug));

    expect(cases.kind === 'cases' ? [cases.method, cases.changed] : cases).toEqual([method, changed]);
  });

  // Changed on purpose (P2-88): this spec pinned the refusal of a design problem, which is run since
  it('hands `exampleCases` the captured design problem, which it reads as one: one example of ten calls', async () => {
    const resolved = await new LeetCodeCrawler({ transport: leetCode([], lruCacheResponse) }).fetchExamples('lru-cache');
    const cases = exampleCases(resolved);

    expect(resolved.testcases).toHaveLength(2);
    expect(cases.kind === 'design' ? cases.examples.map(example => example.length) : cases).toEqual([10]);
  });

  it('keeps the examples in the description whatever the reader of `leetcode.keepExamples` says', async () => {
    // Add Two Numbers states its examples in a code block: three inputs, each on a line of its own. The description a file holds by default
    // has none — the capture's claim, as `exampleInputs` reads it
    const content = addTwoNumbersResponse.data.question.content;
    expect(exampleInputs(htmlToText(content))).toEqual([]);

    const resolved = await new LeetCodeCrawler({ transport: leetCode([], addTwoNumbersResponse), keepExamples: () => false }).fetchExamples('add-two-numbers');

    expect(exampleInputs(resolved.description)).toEqual(['l1 = [2,4,3], l2 = [5,6,4]', 'l1 = [0], l2 = [0]', 'l1 = [9,9,9,9,9,9,9], l2 = [9,9,9,9]']);
  });

  // What a problem without examples comes back with is not captured. An empty text holds no line, and BACKLOG P1-11c refuses a problem with no example by a
  // reason of its own
  it('resolves with an empty list of test cases for an empty text of them', async () => {
    const resolved = await new LeetCodeCrawler({ transport: leetCode([], examplesAnswer({ content: shortContent, exampleTestcases: '', metaData: '{}' })) }).fetchExamples('two-sum');

    expect(resolved.testcases).toEqual([]);
  });

  it('reports a problem LeetCode has no answer for as `fetchHints` does, by the slug it asked with', async () => {
    await expect(new LeetCodeCrawler({ transport: leetCode([], graphqlResponse({ question: null }).data) }).fetchExamples('pascals-triangle')).rejects.toMatchObject({
      name: 'LeetCodeError',
      kind: 'not-found',
      message: 'LeetCode has no problem "pascals-triangle". It may have been removed or renamed.',
    });
  });

  it('the capture of a Premium-only problem holds all three fields null', () => {
    expect(meetingRoomsResponse.data.question).toEqual({ content: null, exampleTestcases: null, metaData: null });
  });

  // [captured] A Premium-only problem's answer to this query holds all three fields null (`live-examples-meeting-rooms.json`). The kind of the error is this
  // one whatever the other two hold. (`fetchProblem` reads the whole shape first: there a `title` that is no string is `blocked`, Premium-only or not)
  it.each([
    ['the captured answer, all three fields null', meetingRoomsResponse],
    ['no other field', examplesAnswer({ content: null })],
    ['the other two fields as for any other problem', examplesAnswer({ content: null, exampleTestcases: twoSumExamples.exampleTestcases, metaData: twoSumMetaData })],
  ])('reports a Premium-only problem by its slug: %s', async (_, body) => {
    await expect(new LeetCodeCrawler({ transport: leetCode([], body) }).fetchExamples('meeting-rooms')).rejects.toMatchObject({
      name: 'LeetCodeError',
      kind: 'paid-only',
      message: '"meeting-rooms" is a LeetCode Premium problem: its examples are only available to subscribers.',
    });
  });

  // Reading such an answer would crash, or hand a runner a test case that is not text
  it.each([
    ['a question that is not an object', 'two-sum'],
    ['a question without `content`', { exampleTestcases: twoSumExamples.exampleTestcases, metaData: twoSumMetaData }],
    ['`content` a number', { content: 1, exampleTestcases: twoSumExamples.exampleTestcases, metaData: twoSumMetaData }],
    ['a question without `exampleTestcases`', { content: shortContent, metaData: twoSumMetaData }],
    ['`exampleTestcases` null', { content: shortContent, exampleTestcases: null, metaData: twoSumMetaData }],
    // No answer captured holds a list (P2-95): the shape P1-11b had remembered, one text per parameter, and a list of the lines
    ['`exampleTestcases` a list of texts, one per parameter', { content: shortContent, exampleTestcases: ['[2,7,11,15]\n[3,2,4]\n[3,3]', '9\n6\n6'], metaData: twoSumMetaData }],
    ['`exampleTestcases` a list of its lines', { content: shortContent, exampleTestcases: twoSumTestcases, metaData: twoSumMetaData }],
    ['`exampleTestcases` a number', { content: shortContent, exampleTestcases: 9, metaData: twoSumMetaData }],
    ['a question without `metaData`', { content: shortContent, exampleTestcases: twoSumExamples.exampleTestcases }],
    ['`metaData` null', { content: shortContent, exampleTestcases: twoSumExamples.exampleTestcases, metaData: null }],
    ['`metaData` an object, not the text of one', { content: shortContent, exampleTestcases: twoSumExamples.exampleTestcases, metaData: { name: 'twoSum' } }],
    // A body without `data` at all never gets here: `responseData` refuses it with a `blocked` error of its own
    ['a `data` without `question`', undefined],
  ])('rejects with a typed "blocked" error for an unexpected shape: %s', async (_, question) => {
    const transport = vi.fn<Transport>().mockResolvedValue(examplesAnswer(question));

    await expect(new LeetCodeCrawler({ transport }).fetchExamples('two-sum')).rejects.toMatchObject({
      name: 'LeetCodeError',
      kind: 'blocked',
      message: 'LeetCode\'s answer about the examples of "two-sum" has an unexpected shape — the extension may need an update.',
    });
    expect(transport).toHaveBeenCalledTimes(1);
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

    const fetching = new LeetCodeCrawler({ transport, wait: noWait }).fetchExamples('two-sum');
    await expect(fetching).rejects.toBeInstanceOf(LeetCodeError);
    await expect(fetching).rejects.toMatchObject({ kind, cause: rejection });
    expect(transport).toHaveBeenCalledTimes(tries);
  });

  it('asks LeetCode on every call: no answer of it is kept', async () => {
    const requests: Request[] = [];
    const crawler = new LeetCodeCrawler({ transport: leetCode(requests) });

    await crawler.fetchExamples('two-sum');
    await crawler.fetchExamples('two-sum');

    expect(requests).toHaveLength(2);
  });

  // Both a request that is answered and one that fails: either could touch the remembered problem
  it('leaves the problem `fetchProblem` last resolved with as it was, after a failed request and after an answered one', async () => {
    const requests: Request[] = [];
    const crawler = new LeetCodeCrawler({ transport: async (query, variables) => {
      requests.push({ query, variables });
      if (!query.includes('questionExamples')) {
        return { data: { question: twoSumQuestion } };
      }
      return { data: { question: variables.titleSlug === 'two-sum' ? { content: 7 } : twoSumExamples } };
    } });
    const problem = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');

    await crawler.fetchExamples('two-sum').catch(() => undefined);
    await crawler.fetchExamples('pascals-triangle');

    expect(crawler.lastFetchedProblem()).toBe(problem);
    expect(requests.map(request => request.variables.titleSlug)).toEqual(['two-sum', 'two-sum', 'pascals-triangle']);
  });
});
