import { describe, expect, it, vi } from 'vitest';
import { LeetCodeError, Transport } from '../../leetcodeApi';
import { LeetCodeCrawler } from '../../leetcodeCrawler';
import { htmlToText } from '../../text/html';
import { exampleInputs } from '../../text/runnable';
import { graphqlResponse, noWait, questionListFixture, twoSumQuestion } from './fixtures';
// Captured from LeetCode and copied byte for byte into src/test/unit/responses/:
//   live-two-sum.json, live-add-two-numbers.json (2026-11-30, HTTP 200): two descriptions — `content`, the only of the three fields a capture holds
//   r07-details-paid-missing-ranges.json (2026-11-28, HTTP 200): a Premium-only problem's answer to the problem query, `content: null`. Read here
//     as what `content` is in an answer to the examples query
//   r10-daily.json (2026-11-28, HTTP 400): LeetCode's refusal of a query that asked for a field it does not serve on that query. Read here
//     as what a refusal of the examples' two fields would come back as
import addTwoNumbersResponse from './responses/live-add-two-numbers.json';
import dailyRefusedResponse from './responses/r10-daily.json';
import paidOnlyResponse from './responses/r07-details-paid-missing-ranges.json';
import twoSumResponse from './responses/live-two-sum.json';

// BACKLOG P1-11b, the request of "LeetCode: Run Examples" (the command is P1-11f; nothing calls the request yet). The examples of a problem are
// LeetCode's to give when the command runs: the description with its examples kept, `exampleTestcases` and `metaData`. The crawler asks for the
// three in a request of their own and keeps nothing. No capture of an answer to this query is under src/test/ (P2-87): every answer below is
// written to the shape the backlog names — `exampleTestcases` a list of strings, `metaData` a string —, except `content`, which is a captured
// description wherever a spec reads the text it becomes.

/** One request as the crawler sent it. */
interface Request {
  query: string;
  variables: Record<string, unknown>;
}

/**
 * Two Sum's `exampleTestcases` as LeetCode is remembered to serve it (P2-87): one text per parameter, the value of each example on a line of
 * its own. Two texts have two orders, and each is some sort's: this one is neither the ascending order by code unit nor by length, so a crawler that
 * sorts hands back another list. One that sorts descending is caught by the three texts of "hands the test cases back" below.
 */
const twoSumTestcases = ['[2,7,11,15]\n[3,2,4]\n[3,3]', '9\n6\n6'];

/** Two Sum's `metaData` as LeetCode is remembered to serve it (P2-87): the text of a JSON object, which the crawler does not read. */
const twoSumMetaData = '{"name":"twoSum","params":[{"name":"nums","type":"List<Integer>"},{"name":"target","type":"integer"}],"return":{"type":"List<Integer>"}}';

/** The question of an answer to the examples query for Two Sum: its description as captured, the other two fields as remembered. */
const twoSumExamples = { content: twoSumResponse.data.question.content, exampleTestcases: twoSumTestcases, metaData: twoSumMetaData };

/** A description short enough to read, for answers whose text no spec reads. */
const shortContent = '<p>Given an array of integers <code>nums</code>, return the indices of the two numbers that add up to <code>target</code>.</p>';

/** The body of an answer to the examples query, with `question` as given — what a transport resolves with. */
const examplesAnswer = (question: unknown): unknown => graphqlResponse({ question }).data;

/** A transport that records its requests in `requests` and answers each with `body`, a response body. */
function leetCode(requests: Request[], body: unknown = examplesAnswer(twoSumExamples)): Transport {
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

  it("resolves with the description as text, its examples kept, and LeetCode's test cases and `metaData` as LeetCode sent them", async () => {
    // The fixture's order is neither the ascending order by code unit nor by length, so an answer the crawler sorted is not this one
    expect([...twoSumTestcases].sort()).not.toEqual(twoSumTestcases);
    expect([...twoSumTestcases].sort((a, b) => a.length - b.length)).not.toEqual(twoSumTestcases);

    expect(await new LeetCodeCrawler({ transport: leetCode([]) }).fetchExamples('two-sum')).toEqual({
      description: htmlToText(twoSumResponse.data.question.content, { keepExamples: true }),
      testcases: twoSumTestcases,
      metaData: twoSumMetaData,
    });
  });

  // Two texts have two orders, and each is some sort's. Three, written for this spec in the shape remembered for a problem of three parameters, are in an order
  // that no sort gives back — by code unit or by length, ascending or descending, nor the reverse —, so a crawler that sorts by any of them hands back another list
  it("hands the test cases back in LeetCode's order, which no sort gives back", async () => {
    const testcases = ['[3,4,5,6]\n[3,5,10,6,9]\n[2,3,4]', '[1,2,3,3]\n[1,2,3,4,6]\n[1,1,1]', '[50,10,40,70]\n[20,20,100,70,60]'];
    // The fixture's claim: 30, 29 and 31 characters, and `[3`, `[1` and `[5` first
    expect(testcases.map(testcase => testcase.length)).toEqual([30, 29, 31]);
    const ascending = [(a: string, b: string) => (a < b ? -1 : 1), (a: string, b: string) => a.length - b.length];
    for (const order of ascending) {
      expect([...testcases].sort(order)).not.toEqual(testcases);
      expect([...testcases].sort(order).reverse()).not.toEqual(testcases);
    }

    const resolved = await new LeetCodeCrawler({ transport: leetCode([], examplesAnswer({ content: shortContent, exampleTestcases: testcases, metaData: '{}' })) }).fetchExamples('pascals-triangle');

    expect(resolved.testcases).toEqual(testcases);
  });

  it('keeps the examples in the description whatever the reader of `leetcode.keepExamples` says', async () => {
    // Add Two Numbers states its examples in a code block: three inputs, each on a line of its own. The description a file holds by default
    // has none — the capture's claim, as `exampleInputs` reads it
    const content = addTwoNumbersResponse.data.question.content;
    expect(exampleInputs(htmlToText(content))).toEqual([]);

    const resolved = await new LeetCodeCrawler({ transport: leetCode([], examplesAnswer({ content, exampleTestcases: [], metaData: '{}' })), keepExamples: () => false }).fetchExamples('add-two-numbers');

    expect(exampleInputs(resolved.description)).toEqual(['l1 = [2,4,3], l2 = [5,6,4]', 'l1 = [0], l2 = [0]', 'l1 = [9,9,9,9,9,9,9], l2 = [9,9,9,9]']);
  });

  // What a problem without examples comes back with — an empty list or null — is not captured (P2-87). An empty list is a list of strings,
  // and BACKLOG P1-11c refuses a problem with no example by a reason of its own
  it('resolves with an empty list of test cases for a problem LeetCode lists none for', async () => {
    const resolved = await new LeetCodeCrawler({ transport: leetCode([], examplesAnswer({ content: shortContent, exampleTestcases: [], metaData: '{}' })) }).fetchExamples('two-sum');

    expect(resolved.testcases).toEqual([]);
  });

  it('reports a problem LeetCode has no answer for as `fetchHints` does, by the slug it asked with', async () => {
    await expect(new LeetCodeCrawler({ transport: leetCode([], graphqlResponse({ question: null }).data) }).fetchExamples('pascals-triangle')).rejects.toMatchObject({
      name: 'LeetCodeError',
      kind: 'not-found',
      message: 'LeetCode has no problem "pascals-triangle". It may have been removed or renamed.',
    });
  });

  // [captured, the problem query] A Premium-only problem's answer holds `content: null`, and `codeSnippets: null` with it. What the other two fields
  // hold in an answer to the examples query is not captured (P2-87): the kind of the error is this one whatever they hold. (`fetchProblem` reads
  // the whole shape first: there a `title` that is no string is `blocked`, Premium-only or not)
  it.each([
    ['the other two fields null, as the captured answer holds `codeSnippets`', { exampleTestcases: null, metaData: null }],
    ['no other field', {}],
    ['the other two fields as for any other problem', { exampleTestcases: twoSumTestcases, metaData: twoSumMetaData }],
  ])('reports a Premium-only problem by its slug: %s', async (_, fields) => {
    const transport = leetCode([], examplesAnswer({ content: paidOnlyResponse.data.question.content, ...fields }));

    await expect(new LeetCodeCrawler({ transport }).fetchExamples('missing-ranges')).rejects.toMatchObject({
      name: 'LeetCodeError',
      kind: 'paid-only',
      message: '"missing-ranges" is a LeetCode Premium problem: its examples are only available to subscribers.',
    });
  });

  // Reading such an answer would crash, or hand a runner a test case that is not text
  it.each([
    ['a question that is not an object', 'two-sum'],
    ['a question without `content`', { exampleTestcases: twoSumTestcases, metaData: twoSumMetaData }],
    ['`content` a number', { content: 1, exampleTestcases: twoSumTestcases, metaData: twoSumMetaData }],
    ['a question without `exampleTestcases`', { content: shortContent, metaData: twoSumMetaData }],
    ['`exampleTestcases` null', { content: shortContent, exampleTestcases: null, metaData: twoSumMetaData }],
    ['`exampleTestcases` a string', { content: shortContent, exampleTestcases: '[2,7,11,15]', metaData: twoSumMetaData }],
    ['a test case that is not a string', { content: shortContent, exampleTestcases: ['[2,7,11,15]', 9], metaData: twoSumMetaData }],
    ['a question without `metaData`', { content: shortContent, exampleTestcases: twoSumTestcases }],
    ['`metaData` null', { content: shortContent, exampleTestcases: twoSumTestcases, metaData: null }],
    ['`metaData` an object, not the text of one', { content: shortContent, exampleTestcases: twoSumTestcases, metaData: { name: 'twoSum' } }],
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
