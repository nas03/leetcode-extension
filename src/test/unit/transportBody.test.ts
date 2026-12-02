import axios, { AxiosAdapter } from 'axios';
import { afterEach, describe, expect, it } from 'vitest';
import { axiosTransport, LeetCodeError, responseData } from '../../leetcodeApi';
import { LeetCodeCrawler } from '../../leetcodeCrawler';

// BACKLOG P2-74. A body a transport resolves with is JSON by contract: what `JSON.parse` makes of LeetCode's text, or that text when it is
// none — a page or an empty body. So it has no accessor and no hole in a list, and the crawler reads its fields past `request` unguarded.
// Through an injected transport a `question` getter that throws makes `fetchProblem`, `fetchDailyProblem` and `fetchHints` reject with a plain
// `Error`, and a list of hints with a hole is resolved with, hole and all [executed 2026-12-03]: not through the default transport, which axios
// keeps to the contract by its defaults — asked for no `responseType`, it parses a string body and keeps the string when that fails [read in
// axios 1.21.1, `lib/defaults/index.js`, `transformResponse`]. This file holds it to that. It takes axios as it is, where the specs of the API
// module mock it, and puts an adapter of its own in axios's defaults, one that answers inside the process and counts its calls: `afterEach`
// holds every spec to one call, so a transport that goes by another adapter — an `adapter` option of its own — turns every spec red, once
// its request has been made.

/**
 * The adapter in place of axios's own: answers every request with `text`, as HTTP 200 — the body as the adapter that speaks HTTP hands it to
 * the transform after decoding LeetCode's bytes [read: `responseData.toString(responseEncoding)` in axios's `lib/adapters/http.js`] — and
 * counts its calls in `answers`.
 */
const answering = { text: '', answers: 0 };
const adapterOfTheSpec: AxiosAdapter = async (config) => {
  answering.answers++;
  return { data: answering.text, status: 200, statusText: 'OK', headers: {}, config };
};

/** The adapter axios chooses when a request asks for none: put back after every spec. */
const adapterOfAxios = axios.defaults.adapter;

/** Makes axios answer every request with `text`. */
function leetCodeAnswersWith(text: string): void {
  answering.text = text;
  axios.defaults.adapter = adapterOfTheSpec;
}

/** The body the default transport resolves with when LeetCode answers `text`, and its `data`, question and hints: an answer's shape. */
async function answerTo(text: string): Promise<{ body: unknown; data: Record<string, unknown>; question: Record<string, unknown>; hints: unknown[] }> {
  leetCodeAnswersWith(text);
  const body = await axiosTransport('query q { a }', {});
  const data = (body as { data: Record<string, unknown> }).data;
  const question = data.question as Record<string, unknown>;
  return { body, data, question, hints: question.hints as unknown[] };
}

/** What `responseData` makes of `body`: its kind and message, or undefined when it takes the body. */
function verdictOn(body: unknown): { leetCodeError: boolean; kind?: string; message?: string } | undefined {
  try {
    responseData(body);
    return undefined;
  } catch (error) {
    return { leetCodeError: error instanceof LeetCodeError, kind: (error as LeetCodeError).kind, message: (error as Error).message };
  }
}

/** The text of an answer to the hints query, with a value of each kind JSON has: strings, a boolean, null and a number. */
const hintsAnswer = '{"data":{"question":{"hints":["Keep each number in a hash map.","Use <code>nums[i] &lt; 0</code>"],"paidOnly":false,"of":null,"count":2}}}';

const noData = { leetCodeError: true, kind: 'blocked', message: 'LeetCode did not return data, but an error page or an empty body. Try again later.' };

afterEach(() => {
  axios.defaults.adapter = adapterOfAxios;
  const answers = answering.answers;
  answering.answers = 0;
  // Every spec sends one request, and the adapter of the spec answered it: none reached a socket
  expect(answers).toBe(1);
});

describe('the body the default transport resolves with', () => {
  it("is what JSON.parse makes of LeetCode's JSON", async () => {
    leetCodeAnswersWith(hintsAnswer);

    const body = await axiosTransport('query questionHints($titleSlug: String!) { question(titleSlug: $titleSlug) { hints } }', { titleSlug: 'two-sum' });

    expect(body).toStrictEqual(JSON.parse(hintsAnswer));
  });

  // What `toStrictEqual` cannot tell of the spec above: a getter that reads as the property would. A body that is no answer — a text —
  // gives no `data` or no question to look at, and the look throws
  it('has no accessor: every property of it, of its `data`, of its question and of its list is a data property', async () => {
    const { body, data, question, hints } = await answerTo(hintsAnswer);
    const dataPropertiesOnly = (object: object): boolean => Object.values(Object.getOwnPropertyDescriptors(object)).every((descriptor) => 'value' in descriptor);

    expect([body as object, data, question, hints].every(dataPropertiesOnly)).toBe(true);
  });

  it('has no hole: the keys of its list are its indices', async () => {
    expect(Object.keys((await answerTo(hintsAnswer)).hints)).toEqual(['0', '1']);
  });

  // The point of the contract: `fetchHints` reads `data.question.hints` and each of its elements with no guard, and hands them over as text
  it('is read by `fetchHints` with no guard, through the default transport', async () => {
    leetCodeAnswersWith(hintsAnswer);

    expect(await new LeetCodeCrawler({ transport: axiosTransport }).fetchHints('two-sum')).toEqual(['Keep each number in a hash map.', "Use 'nums[i] < 0'"]);
  });

  // Axios keeps a text it cannot parse (`silentJSONParsing`), and `responseData` refuses it: the message README's Troubleshooting has for it
  it.each([
    ['a page LeetCode sends instead of an answer', '<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta http-equiv="content-type" content="text/html; charset=utf-8">'],
    ['an empty body', ''],
    ['a text that is neither', 'upstream connect error'],
  ])('is the text itself when LeetCode sends %s, and `responseData` refuses it as `blocked`', async (_, text) => {
    leetCodeAnswersWith(text);

    const body = await axiosTransport('query q { a }', {});

    expect(body).toBe(text);
    expect(verdictOn(body)).toEqual(noData);
  });

  it.each([
    ['null', 'null'],
    ['a number', '7'],
    ['a list', '[]'],
    ['a string', '"ok"'],
  ])('is JSON that is no response with data when LeetCode sends %s, and `responseData` refuses it as `blocked`', async (_, text) => {
    leetCodeAnswersWith(text);

    const body = await axiosTransport('query q { a }', {});

    expect(body).toStrictEqual(JSON.parse(text));
    expect(verdictOn(body)).toEqual(noData);
  });

  it("is refused as `blocked` by `fetchHints` when it is no answer, through the default transport", async () => {
    leetCodeAnswersWith('<!DOCTYPE html>\n<html lang="en">');

    await expect(new LeetCodeCrawler({ transport: axiosTransport }).fetchHints('two-sum')).rejects.toMatchObject({ name: 'LeetCodeError', kind: 'blocked' });
  });
});
