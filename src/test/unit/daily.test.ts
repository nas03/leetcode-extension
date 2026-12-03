import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it, vi } from 'vitest';
import { LeetCodeError, Transport } from '../../leetcodeApi';
import { LeetCodeCrawler } from '../../leetcodeCrawler';
import { graphqlResponse, noWait, twoSumQuestion } from './fixtures';
// Captured from LeetCode on 2026-11-28 and copied byte for byte out of the git-ignored `handoff/`:
//   handoff/repro/api-probe/responses/r07-details-paid-missing-ranges.json (HTTP 200)
//   handoff/repro/api-probe/responses/r10-daily.json (HTTP 400)
//   handoff/repro/text-pipeline/live/combine-two-tables.json
import paidOnlyResponse from './responses/r07-details-paid-missing-ranges.json';
import dailyRefusedResponse from './responses/r10-daily.json';
import sqlProblemResponse from './responses/combine-two-tables.json';
// Captured by a human on 2026-11-30 (`.claude/loop/live-capture/capture.mjs`, the crawler's own query, unauthenticated, HTTP 200; BACKLOG
// P2-31a's record names it), byte for byte: LeetCode's answer to the lookup of today's challenge, the one capture of a successful one
import liveDailyResponse from './responses/live-daily.json';

// BACKLOG P1-2, the lookup half of "LeetCode: Fetch Daily Problem". LeetCode names today's daily coding challenge
// in `activeDailyCodingChallengeQuestion`: the crawler asks for it, then fetches that problem like a picked one.

/**
 * `data` of an answer to that query: written to the fields the query asks for, the shape of the one capture of a
 * successful answer (responses/live-daily.json), which the specs of the captured answer below hold the guard to.
 * Captured too is LeetCode's refusal of a lookup that asked for `frontendQuestionId` (responses/r10-daily.json).
 * The default is a problem whose slug is not what its title would give (`nameToSlug` makes "pascal-s-triangle"
 * of it): only the slug LeetCode sends finds it (CLAUDE.md, Gotchas).
 */
const dailyChallenge = (questionId = '118', title = "Pascal's Triangle", titleSlug = 'pascals-triangle') => ({
  activeDailyCodingChallengeQuestion: { question: { questionId, title, titleSlug } },
});

/** `data` of an answer to the problem query: the default challenge, under Two Sum's description and snippets. */
const problemAnswer = { question: { ...twoSumQuestion, ...dailyChallenge().activeDailyCodingChallengeQuestion.question } };

/** One request as the crawler sent it. */
interface Request {
  query: string;
  variables: Record<string, unknown>;
}

/**
 * A transport that records its requests and answers the lookup with `challenge` and the problem query with
 * `problem` — the two requests `fetchDailyProblem` makes —, each a response body.
 */
function leetCode(
  requests: Request[],
  challenge: unknown = graphqlResponse(dailyChallenge()).data,
  problem: unknown = graphqlResponse(problemAnswer).data,
): Transport {
  return async (query, variables) => {
    requests.push({ query, variables });
    return query.includes('activeDailyCodingChallengeQuestion') ? challenge : problem;
  };
}

/** What axios rejects with when LeetCode answers outside 2xx: the status and the parsed body. */
function httpError(status: number, data?: unknown): Error {
  return Object.assign(new Error(`Request failed with status code ${status}`), { response: { status, data } });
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

describe('fetchDailyProblem', () => {
  it('asks which problem today\'s challenge is, then fetches that problem by LeetCode\'s own slug', async () => {
    const requests: Request[] = [];

    const problem = await new LeetCodeCrawler({ transport: leetCode(requests) }).fetchDailyProblem();

    // LeetCode's own slug, not "pascal-s-triangle", the one its title would give
    expect(requests.map(request => request.variables)).toEqual([{}, { titleSlug: 'pascals-triangle' }]);
    // The problem as a picked one comes out (see the fetchProblem specs)
    expect(problem).toEqual({
      title: "Pascal's Triangle",
      difficulty: 'Easy',
      problemNumber: 118,
      description: expect.stringContaining("Given an array of integers 'nums'"),
      codeSnippet: twoSumQuestion.codeSnippets[1].code,
      // The fixture's topics, and the URL by LeetCode's own slug
      topics: ['Array', 'Hash Table'],
      url: 'https://leetcode.com/problems/pascals-triangle/',
      // The header above them is written by default (BACKLOG P1-10b)
      showHeader: true,
      // As a picked problem's: Python3, the language asked for when none is (BACKLOG P1-1c)
      language: 'python3',
      // And the language asked for, said beside it (BACKLOG P2-301)
      askedLanguage: 'python3',
      // Both ways of `leetcode.keepExamples`, as a picked problem's (BACKLOG P2-293)
      descriptions: [expect.stringContaining('Example 1'), problem.description],
    });
  });

  it('gives what a picked problem gives: the problem is fetched once, and a later pick reads the same entry', async () => {
    const requests: Request[] = [];
    const crawler = new LeetCodeCrawler({ transport: leetCode(requests) });

    const daily = await crawler.fetchDailyProblem();
    const picked = await crawler.fetchProblem(118, "Pascal's Triangle", 'pascals-triangle');

    // The lookup, then one fetch of the problem: the direct fetch was answered from its cache entry
    expect(requests).toHaveLength(2);
    expect(picked).toBe(daily);
  });

  // BACKLOG P2-32 (decided by a human, 2026-11-30): the lookup is not cached. The challenge changes at midnight, and a lookup kept
  // past it would insert yesterday's problem; only the problem itself comes from `fetchProblem`'s cache
  it('asks which problem today\'s challenge is on every run: two runs on one crawler are two lookups and one fetch of the problem', async () => {
    const requests: Request[] = [];
    const crawler = new LeetCodeCrawler({ transport: leetCode(requests) });

    const first = await crawler.fetchDailyProblem();
    const second = await crawler.fetchDailyProblem();

    // The lookup, the problem, the lookup again — and the problem from its cache entry
    expect(requests.map(request => request.variables)).toEqual([{}, { titleSlug: 'pascals-triangle' }, {}]);
    expect(requests[2].query).toContain('activeDailyCodingChallengeQuestion');
    expect(second).toBe(first);
  });

  it('a run after the challenge changed fetches the new challenge, not the one looked up before', async () => {
    const requests: Request[] = [];
    // The first lookup answers Pascal's Triangle, every later one Two Sum: the challenge of the next day
    let lookups = 0;
    const crawler = new LeetCodeCrawler({
      transport: async (query, variables) => {
        requests.push({ query, variables });
        if (query.includes('activeDailyCodingChallengeQuestion')) {
          lookups += 1;
          return graphqlResponse(lookups === 1 ? dailyChallenge() : dailyChallenge('1', 'Two Sum', 'two-sum')).data;
        }
        return graphqlResponse({ question: { ...twoSumQuestion, ...(variables.titleSlug === 'two-sum'
          ? { questionId: '1', title: 'Two Sum', titleSlug: 'two-sum' }
          : dailyChallenge().activeDailyCodingChallengeQuestion.question) } }).data;
      },
    });

    const yesterday = await crawler.fetchDailyProblem();
    const today = await crawler.fetchDailyProblem();

    expect([yesterday.problemNumber, today.problemNumber]).toEqual([118, 1]);
    expect(requests.map(request => request.variables)).toEqual([{}, { titleSlug: 'pascals-triangle' }, {}, { titleSlug: 'two-sum' }]);
  });

  // BACKLOG P1-1c. The language today's challenge is fetched in is handed on to the fetch of the problem
  it('fetches today\'s challenge in the language given (captured SQL problem 175, asked for in MySQL)', async () => {
    const requests: Request[] = [];
    // The captured question, with `topicTags` — its capture predates the query's asking for it (BACKLOG P1-10a)
    const sqlQuestion = { ...sqlProblemResponse.data.question, topicTags: null };
    const crawler = new LeetCodeCrawler({
      transport: leetCode(requests, graphqlResponse(dailyChallenge('175', 'Combine Two Tables', 'combine-two-tables')).data, { data: { question: sqlQuestion } }),
    });

    const problem = await crawler.fetchDailyProblem('mysql');

    // The lookup, then the problem by LeetCode's own slug
    expect(requests.map(request => request.variables)).toEqual([{}, { titleSlug: 'combine-two-tables' }]);
    expect(problem).toMatchObject({ title: 'Combine Two Tables', problemNumber: 175, language: 'mysql', codeSnippet: '# Write your MySQL query statement below\n' });
  });

  it('a challenge and a pick share a cache entry when asked for in the same language alone', async () => {
    const requests: Request[] = [];
    const crawler = new LeetCodeCrawler({ transport: leetCode(requests) });

    const daily = await crawler.fetchDailyProblem('java');
    const inJava = await crawler.fetchProblem(118, "Pascal's Triangle", 'pascals-triangle', 'java');
    const inPython = await crawler.fetchProblem(118, "Pascal's Triangle", 'pascals-triangle');

    // The lookup, the problem in Java, then the problem in Python3
    expect(requests).toHaveLength(3);
    expect(inJava).toBe(daily);
    expect([daily.language, inPython.language]).toEqual(['java', 'python3']);
  });

  // The lookup is a request too: a language the table does not hold is refused before it, as `fetchProblem` refuses one before anything
  it('refuses a language the extension does not support before LeetCode is asked, the lookup included', async () => {
    const transport = vi.fn<Transport>().mockResolvedValue(graphqlResponse(dailyChallenge()).data);

    const error = await rejectionOf(new LeetCodeCrawler({ transport }).fetchDailyProblem('php'));

    expect(error).toBeInstanceOf(LeetCodeError);
    expect(error).toMatchObject({ kind: 'unsupported-language', message: expect.stringContaining('"php" is not a language this extension supports.') });
    expect(transport).not.toHaveBeenCalled();
  });

  // The question of a challenge has no `frontendQuestionId`: LeetCode answers that with HTTP 400
  it('asks for `questionId`, `title` and `titleSlug`, and not for `frontendQuestionId`', async () => {
    const requests: Request[] = [];

    await new LeetCodeCrawler({ transport: leetCode(requests) }).fetchDailyProblem();

    // Each on a line of its own, so that a mistyped field (`titles`) cannot pass as part of another
    for (const field of ['questionId', 'title', 'titleSlug']) {
      expect(requests[0].query).toMatch(new RegExp(`^[ \\t]+${field}$`, 'm'));
    }
    expect(requests[0].query).not.toContain('frontendQuestionId');
  });

  // Which message a kind carries is pinned by leetcodeApi.test.ts. Here only the class matters, and that a
  // failed lookup asks for no problem: a failure that may pass is tried three times (BACKLOG P1-7), a refusal once
  it.each([
    ['a network failure', new Error('Network Error'), 'network', 3],
    ['HTTP 429', httpError(429), 'rate-limited', 3],
    ['HTTP 400 with GraphQL `errors` (captured body)', httpError(400, dailyRefusedResponse), 'graphql', 1],
  ])('rejects with a typed error for %s of the lookup, keeps the request error as `cause` and asks for no problem', async (_, rejection, kind, tries) => {
    const transport = vi.fn<Transport>().mockRejectedValue(rejection);

    const error = await rejectionOf(new LeetCodeCrawler({ transport, wait: noWait }).fetchDailyProblem());

    expect(error).toBeInstanceOf(LeetCodeError);
    expect(error).toMatchObject({ kind });
    expect(error.cause).toBe(rejection);
    expect(transport).toHaveBeenCalledTimes(tries);
    expect(transport.mock.calls.every((call) => /activeDailyCodingChallengeQuestion/.test(call[0]))).toBe(true);
  });

  // Reading such an answer would crash, or fetch a problem called "undefined"
  it.each([
    ['no challenge', {}],
    ['a challenge that is not an object', { activeDailyCodingChallengeQuestion: 'two-sum' }],
    ['a challenge without a question', { activeDailyCodingChallengeQuestion: { date: '2026-11-28', link: '/problems/two-sum/' } }],
    ['a question that is not an object', { activeDailyCodingChallengeQuestion: { question: 'two-sum' } }],
    ['a question without an id', { activeDailyCodingChallengeQuestion: { question: { title: 'Two Sum', titleSlug: 'two-sum' } } }],
    ['a question without a title', { activeDailyCodingChallengeQuestion: { question: { questionId: '1', titleSlug: 'two-sum' } } }],
    ['a question without a slug', { activeDailyCodingChallengeQuestion: { question: { questionId: '1', title: 'Two Sum' } } }],
    ['an id that is not a string', { activeDailyCodingChallengeQuestion: { question: { questionId: 1, title: 'Two Sum', titleSlug: 'two-sum' } } }],
  ])('rejects with a typed "blocked" error for an unexpected shape: %s', async (_, data) => {
    const transport = vi.fn<Transport>().mockResolvedValue({ data });

    const error = await rejectionOf(new LeetCodeCrawler({ transport }).fetchDailyProblem());

    expect(error).toBeInstanceOf(LeetCodeError);
    expect(error).toMatchObject({
      kind: 'blocked',
      message: 'LeetCode\'s answer about today\'s daily challenge has an unexpected shape — the extension may need an update.',
    });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('reports an answer without today\'s challenge as an error, and asks for no problem', async () => {
    const transport = vi.fn<Transport>().mockResolvedValue({ data: { activeDailyCodingChallengeQuestion: null } });

    await expect(new LeetCodeCrawler({ transport }).fetchDailyProblem()).rejects.toMatchObject({
      kind: 'blocked',
      message: 'LeetCode did not return today\'s daily challenge. Try again in a few minutes.',
    });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  // From here on LeetCode answered the lookup; what it says about the problem is reported as for a picked one. Whether LeetCode answers
  // so on a Premium problem's day as the challenge is not captured: BACKLOG P2-31b waits for a capture of such a day
  it('reports a Premium-only challenge (captured answer, problem 163)', async () => {
    const requests: Request[] = [];
    const crawler = new LeetCodeCrawler({ transport: leetCode(requests, graphqlResponse(dailyChallenge('163', 'Missing Ranges', 'missing-ranges')).data, paidOnlyResponse) });

    await expect(crawler.fetchDailyProblem()).rejects.toMatchObject({
      kind: 'paid-only',
      message: '"Missing Ranges" (163) is a LeetCode Premium problem: its description is only available to subscribers.',
    });
  });

  it('names the challenge in the error when LeetCode then has no such problem', async () => {
    const crawler = new LeetCodeCrawler({ transport: leetCode([], undefined, graphqlResponse({ question: null }).data) });

    await expect(crawler.fetchDailyProblem()).rejects.toMatchObject({
      kind: 'not-found',
      message: 'LeetCode has no problem "Pascal\'s Triangle" (118). It may have been removed or renamed.',
    });
  });
});

// BACKLOG P2-31a. The capture imported at the top is the lookup's answer here, as LeetCode sent it: the specs above answer with a shape
// written after the query; these hold that shape, and the guard, to LeetCode's own
describe('the lookup as LeetCode answered it (captured 2026-11-30)', () => {
  const capturedQuestion = liveDailyResponse.data.activeDailyCodingChallengeQuestion.question;
  /** The answer to the problem query: no capture of problem 1459's own is on file, so the fixture's description and snippets stand under the captured question. */
  const answer = { data: { question: { ...twoSumQuestion, ...capturedQuestion } } };

  it('holds the three fields the query asks for, each a string, and nothing else', () => {
    // The fixture's claim: the body is the one BACKLOG P2-31a's record names. The id is a string, as a problem's answer has it
    expect(liveDailyResponse).toEqual({
      data: {
        activeDailyCodingChallengeQuestion: {
          question: { questionId: '1459', title: 'Apply Discount Every n Orders', titleSlug: 'apply-discount-every-n-orders' },
        },
      },
    });
  });

  it('is taken as today\'s challenge: that problem is asked for, and linked, by the slug of the lookup', async () => {
    const requests: Request[] = [];
    const problem = await new LeetCodeCrawler({ transport: leetCode(requests, liveDailyResponse, answer) }).fetchDailyProblem();

    // The lookup, then the problem by the lookup's slug, and the link by the same. This problem's title gives that slug too, so LeetCode's
    // own is not told from the title's here: the specs above, on Pascal's Triangle, tell them apart. The problem's title and number are
    // its own answer's, not the lookup's
    expect(requests.map(request => request.variables)).toEqual([{}, { titleSlug: 'apply-discount-every-n-orders' }]);
    expect(problem.url).toBe('https://leetcode.com/problems/apply-discount-every-n-orders/');
  });

  // Of the lookup, the slug alone reaches a problem LeetCode answers: its title and number are the answer's own. The lookup's title, and
  // its id read as a number, name the challenge where LeetCode answers without the problem
  it('names the challenge LeetCode sent, by its title and its id, when LeetCode then has no such problem', async () => {
    const crawler = new LeetCodeCrawler({ transport: leetCode([], liveDailyResponse, graphqlResponse({ question: null }).data) });

    await expect(crawler.fetchDailyProblem()).rejects.toMatchObject({
      kind: 'not-found',
      message: 'LeetCode has no problem "Apply Discount Every n Orders" (1459). It may have been removed or renamed.',
    });
  });

  // The guard asks a string of each of the three, and an answer of another shape is refused before any problem is asked for. The table
  // above makes a number of the id alone: here the capture has each of its three made one
  it.each(['questionId', 'title', 'titleSlug'] as const)('with `%s` made a number, it is refused as an unexpected shape', async (field) => {
    const question = { ...capturedQuestion, [field]: 1459 };
    const transport = vi.fn<Transport>().mockResolvedValue({ data: { activeDailyCodingChallengeQuestion: { question } } });

    await expect(new LeetCodeCrawler({ transport }).fetchDailyProblem()).rejects.toMatchObject({
      kind: 'blocked',
      message: 'LeetCode\'s answer about today\'s daily challenge has an unexpected shape — the extension may need an update.',
    });
    expect(transport).toHaveBeenCalledTimes(1);
  });
});

describe('the command', () => {
  // __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
  const read = (file: string): string => readFileSync(resolve(__dirname, '..', '..', '..', file), 'utf8');
  const manifest = JSON.parse(read('package.json')) as { contributes: { commands: { command: string; title: string; category: string }[] } };

  // The Command Palette lists what package.json contributes and runs whatever registered that id. A typo in
  // either leaves a command that does nothing when run, which no other spec would notice. The registration is
  // matched as a statement, so that a commented-out line cannot stand in for it
  it('package.json contributes "LeetCode: Fetch Daily Problem" under the id src/daily.ts registers, which the extension registers', () => {
    const command = manifest.contributes.commands.find(entry => `${entry.category}: ${entry.title}` === 'LeetCode: Fetch Daily Problem');

    expect(command).toBeDefined();
    expect(read('src/daily.ts')).toContain(`'${command?.command}'`);
    expect(read('src/extension.ts')).toMatch(/^\s*context\.subscriptions\.push\(registerFetchDailyProblem\(/m);
  });
});
