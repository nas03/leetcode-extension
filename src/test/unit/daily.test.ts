import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it, vi } from 'vitest';
import { LeetCodeError, Transport } from '../../leetcodeApi';
import { LeetCodeCrawler } from '../../leetcodeCrawler';
import { graphqlResponse, twoSumQuestion } from './fixtures';
// Captured from LeetCode on 2026-11-28 and copied byte for byte out of the git-ignored `handoff/`:
//   handoff/repro/api-probe/responses/r07-details-paid-missing-ranges.json (HTTP 200)
//   handoff/repro/api-probe/responses/r10-daily.json (HTTP 400)
import paidOnlyResponse from './responses/r07-details-paid-missing-ranges.json';
import dailyRefusedResponse from './responses/r10-daily.json';

// BACKLOG P1-2, the lookup half of "LeetCode: Fetch Daily Problem". LeetCode names today's daily coding challenge
// in `activeDailyCodingChallengeQuestion`: the crawler asks for it, then fetches that problem like a picked one.

/**
 * `data` of an answer to that query. Not captured: written to the fields the query asks for. What was captured
 * is on file: LeetCode's refusal of a lookup that asked for `frontendQuestionId` (responses/r10-daily.json).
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
      // As a picked problem's: Python3, until the fetch takes a language of its own (BACKLOG P1-1b, P1-1c)
      language: 'python3',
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
  // failed lookup asks for no problem
  it.each([
    ['a network failure', new Error('Network Error'), 'network'],
    ['HTTP 429', httpError(429), 'rate-limited'],
    ['HTTP 400 with GraphQL `errors` (captured body)', httpError(400, dailyRefusedResponse), 'graphql'],
  ])('rejects with a typed error for %s of the lookup, keeps the request error as `cause` and asks for no problem', async (_, rejection, kind) => {
    const transport = vi.fn<Transport>().mockRejectedValue(rejection);

    const error = await rejectionOf(new LeetCodeCrawler({ transport }).fetchDailyProblem());

    expect(error).toBeInstanceOf(LeetCodeError);
    expect(error).toMatchObject({ kind });
    expect(error.cause).toBe(rejection);
    expect(transport).toHaveBeenCalledTimes(1);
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

  // From here on LeetCode answered the lookup; what it says about the problem is reported as for a picked one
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

describe('the command', () => {
  // __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
  const read = (file: string): string => readFileSync(resolve(__dirname, '..', '..', '..', file), 'utf8');
  const manifest = JSON.parse(read('package.json')) as { contributes: { commands: { command: string; title: string }[] } };

  // The Command Palette lists what package.json contributes and runs whatever registered that id. A typo in
  // either leaves a command that does nothing when run, which no other spec would notice. The registration is
  // matched as a statement, so that a commented-out line cannot stand in for it
  it('package.json contributes "LeetCode: Fetch Daily Problem" under the id src/daily.ts registers, which the extension registers', () => {
    const command = manifest.contributes.commands.find(entry => entry.title === 'LeetCode: Fetch Daily Problem');

    expect(command).toBeDefined();
    expect(read('src/daily.ts')).toContain(`'${command?.command}'`);
    expect(read('src/extension.ts')).toMatch(/^\s*context\.subscriptions\.push\(registerFetchDailyProblem\(/m);
  });
});
