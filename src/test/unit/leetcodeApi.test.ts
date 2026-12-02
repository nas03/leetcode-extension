import axios from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axiosTransport, cancelledError, LeetCodeError, LeetCodeErrorKind, responseData, sendWithTimeout, Transport, TransportOptions, transportError } from '../../leetcodeApi';
// Captured from LeetCode on 2026-11-28 and copied byte for byte out of the git-ignored `handoff/`:
// handoff/repro/api-probe/responses/r10-daily.json — the body that came with HTTP 400 for an invalid query.
import graphqlErrorsResponse from './responses/r10-daily.json';

// axios is a CommonJS package consumed via a default import; the factory must expose the same `default` shape.
vi.mock('axios', () => ({
  default: { post: vi.fn() },
}));

const post = vi.mocked(axios.post);

/** What axios rejects with when LeetCode answers outside 2xx: the status and the parsed body. */
function httpError(status: number, data?: unknown): Error {
  return Object.assign(new Error(`Request failed with status code ${status}`), { response: { status, data } });
}

/**
 * Opening of the 83 KB HTML page LeetCode sent for a malformed query, as HTTP 499 — an excerpt, not a copy
 * (handoff/repro/api-probe/responses/r13-malformed.txt: Django's "403 Forbidden — CSRF verification failed").
 */
const csrfPage = '<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta http-equiv="content-type" content="text/html; charset=utf-8">';

describe('axiosTransport', () => {
  it('POSTs query and variables as JSON to the GraphQL endpoint and resolves with the body', async () => {
    const body = { data: { question: null } };
    post.mockResolvedValue({ data: body });

    const result = await axiosTransport('query q { a }', { titleSlug: 'two-sum' });

    expect(post).toHaveBeenCalledWith(
      'https://leetcode.com/graphql/',
      { query: 'query q { a }', variables: { titleSlug: 'two-sum' } },
      { headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0' } },
    );
    expect(result).toBe(body);
  });

  it('rejects with the request error untouched', async () => {
    const failure = httpError(503);
    post.mockRejectedValue(failure);

    await expect(axiosTransport('query q { a }', {})).rejects.toBe(failure);
  });

  // BACKLOG P1-14: axios gives the request up at the deadline itself, so the socket is not left open
  it('hands a deadline to axios as its timeout', async () => {
    post.mockResolvedValue({ data: {} });

    await axiosTransport('query q { a }', {}, { timeoutMs: 15000 });

    expect(post).toHaveBeenLastCalledWith(
      'https://leetcode.com/graphql/',
      { query: 'query q { a }', variables: {} },
      { headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0' }, timeout: 15000 },
    );
  });

  // BACKLOG P2-97: the signal sendWithTimeout aborts at the deadline is axios's, so that the request is given up with the wait for it
  it('hands the signal it is given to axios', async () => {
    post.mockResolvedValue({ data: {} });
    const signal = new AbortController().signal;

    await axiosTransport('query q { a }', {}, { timeoutMs: 15000, signal });

    expect(post).toHaveBeenLastCalledWith(
      'https://leetcode.com/graphql/',
      { query: 'query q { a }', variables: {} },
      { headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0' }, timeout: 15000, signal },
    );
    expect(post.mock.lastCall?.[2]?.signal).toBe(signal);
  });
});

// BACKLOG P1-14. The deadline itself, on fake timers; what the crawler does with it is in leetcodeCrawler.network.test.ts
describe('sendWithTimeout', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('rejects at the deadline with what axios rejects with at its own timeout, which is a timeout', async () => {
    const result = sendWithTimeout(() => new Promise(() => undefined), 'query q { a }', {}, 2000);
    const caught = result.catch((error: unknown) => error);

    await vi.advanceTimersByTimeAsync(2000);
    const error = await caught;

    expect(error).toMatchObject({ code: 'ECONNABORTED', message: 'timeout of 2000ms exceeded' });
    expect(transportError(error)).toMatchObject({ kind: 'timeout', message: 'LeetCode did not answer in time. Try again.' });
  });

  it('a transport that throws instead of returning a promise rejects with what it threw, and leaves no timer', async () => {
    const failure = new Error('thrown');

    await expect(sendWithTimeout(() => { throw failure; }, 'query q { a }', {}, 2000)).rejects.toBe(failure);
    expect(vi.getTimerCount()).toBe(0);
  });

  // BACKLOG P2-97. The request given up at the deadline is aborted there, not left to go on in the background
  it('aborts the signal it hands the transport at the deadline, and not a millisecond before', async () => {
    const transport = vi.fn((_query: string, _variables: Record<string, unknown>, _options?: TransportOptions) => new Promise<unknown>(() => undefined));
    const caught = sendWithTimeout(transport, 'query q { a }', {}, 2000).catch((error: unknown) => error);
    const signal = transport.mock.calls[0][2]?.signal;

    expect(signal).toBeInstanceOf(AbortSignal);
    expect(transport.mock.calls[0][2]?.timeoutMs).toBe(2000);
    await vi.advanceTimersByTimeAsync(1999);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signal?.aborted).toBe(true);
    expect(await caught).toMatchObject({ code: 'ECONNABORTED', message: 'timeout of 2000ms exceeded' });
  });

  // What axios rejects with once its signal is aborted (a cancellation) is not what the request is reported as: the deadline is
  it('rejects with the deadline even when the transport rejects as its signal is aborted', async () => {
    const cancelled = Object.assign(new Error('canceled'), { code: 'ERR_CANCELED' });
    const transport: Transport = (_query, _variables, options) => new Promise((_, reject) => {
      options?.signal?.addEventListener('abort', () => reject(cancelled));
    });
    const caught = sendWithTimeout(transport, 'query q { a }', {}, 2000).catch((error: unknown) => error);

    await vi.advanceTimersByTimeAsync(2000);

    expect(await caught).toMatchObject({ code: 'ECONNABORTED', message: 'timeout of 2000ms exceeded' });
  });

  it('never aborts the signal of a request answered before the deadline', async () => {
    const transport = vi.fn((_query: string, _variables: Record<string, unknown>, _options?: TransportOptions) => Promise.resolve<unknown>({ data: {} }));

    await expect(sendWithTimeout(transport, 'query q { a }', {}, 2000)).resolves.toEqual({ data: {} });
    await vi.advanceTimersByTimeAsync(5000);

    expect(transport.mock.calls[0][2]?.signal?.aborted).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  // BACKLOG P2-320. A caller that gives the request up — the problem list's download, stopped by its cap or by Cancel — aborts it
  // there through a signal of its own, and its deadline's timer goes with it
  it("aborts the signal it hands the transport as soon as the caller's signal is aborted, rejects, and leaves no timer", async () => {
    const transport = vi.fn((_query: string, _variables: Record<string, unknown>, _options?: TransportOptions) => new Promise<unknown>(() => undefined));
    const caller = new AbortController();
    const caught = sendWithTimeout(transport, 'query q { a }', {}, 600_000, caller.signal).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(1000);
    const signal = transport.mock.calls[0][2]?.signal;
    expect(signal?.aborted).toBe(false);
    expect(signal).not.toBe(caller.signal);

    caller.abort();

    expect(signal?.aborted).toBe(true);
    expect(await caught).toMatchObject({ code: 'ERR_CANCELED', message: 'canceled' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("sends nothing when the caller's signal is aborted already, and leaves no timer", async () => {
    const transport = vi.fn((_query: string, _variables: Record<string, unknown>, _options?: TransportOptions) => Promise.resolve<unknown>({ data: {} }));
    const caller = new AbortController();
    caller.abort();

    await expect(sendWithTimeout(transport, 'query q { a }', {}, 2000, caller.signal)).rejects.toMatchObject({ code: 'ERR_CANCELED' });
    expect(transport).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a request answered before its caller's signal is aborted is answered, and the abort that follows reaches it no more", async () => {
    const transport = vi.fn((_query: string, _variables: Record<string, unknown>, _options?: TransportOptions) => Promise.resolve<unknown>({ data: {} }));
    const caller = new AbortController();

    await expect(sendWithTimeout(transport, 'query q { a }', {}, 2000, caller.signal)).resolves.toEqual({ data: {} });
    caller.abort();

    expect(transport.mock.calls[0][2]?.signal?.aborted).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});

// BACKLOG P2-384. What axios rejects with at a cancel is built in one place: `sendWithTimeout` above rejects with it once its caller's
// signal is aborted, and so does the crawler's wait before a retry when the problem list's stop ends it (its specs are in
// leetcodeCrawler.pure.test.ts, each with the error's message and code of its own). Until now each module built its own copy
describe('cancelledError', () => {
  it('is what axios rejects with at a cancel: an Error "canceled" whose code is ERR_CANCELED', () => {
    const error = cancelledError();

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe('canceled');
    expect(error.code).toBe('ERR_CANCELED');
  });

  // A function, not one error kept: every request given up rejects with an error of its own, its stack included
  it('is a new error at every call', () => {
    expect(cancelledError()).not.toBe(cancelledError());
  });
});

describe('LeetCodeError', () => {
  const kinds: LeetCodeErrorKind[] = ['not-found', 'paid-only', 'no-snippet', 'unsupported-language', 'network', 'timeout', 'rate-limited', 'blocked', 'graphql', 'cancelled'];

  it.each(kinds.map(kind => [kind]))('is an Error named LeetCodeError that carries its kind (%s) and its cause', (kind) => {
    const cause = new Error('underlying');

    const error = new LeetCodeError(kind, 'what happened', { cause });

    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ name: 'LeetCodeError', kind, message: 'what happened' });
    expect(error.cause).toBe(cause);
  });

  it('has no cause when none is given', () => {
    expect(new LeetCodeError('network', 'what happened').cause).toBeUndefined();
  });
});

describe('transportError', () => {
  it.each([
    ['a network failure', new Error('Network Error'), 'network', 'Could not reach LeetCode (Network Error). Check your internet connection, then try again.'],
    ['a timeout', Object.assign(new Error('timeout exceeded'), { code: 'ECONNABORTED' }), 'timeout', 'LeetCode did not answer in time. Try again.'],
    // The OS's code, met when the connection times out before the request's own deadline (P1-14).
    ['an OS timeout', Object.assign(new Error('connect ETIMEDOUT'), { code: 'ETIMEDOUT' }), 'timeout', 'LeetCode did not answer in time. Try again.'],
    ['HTTP 429', httpError(429), 'rate-limited', 'LeetCode is rate-limiting requests (HTTP 429). Wait a minute, then try again.'],
    ['HTTP 429 with a GraphQL-shaped body', httpError(429, graphqlErrorsResponse), 'rate-limited', 'LeetCode is rate-limiting requests (HTTP 429). Wait a minute, then try again.'],
    // The status decides before the body does, as for 429.
    ['HTTP 408', httpError(408), 'timeout', 'LeetCode did not answer in time (HTTP 408). Try again.'],
    ['HTTP 408 with a GraphQL-shaped body', httpError(408, graphqlErrorsResponse), 'timeout', 'LeetCode did not answer in time (HTTP 408). Try again.'],
    // A page or an empty body is how LeetCode's website answers a request it does not accept (the captured
    // 499 page came for a malformed query). Waiting does not help, so the message does not suggest it might.
    ['HTTP 404', httpError(404), 'blocked', 'LeetCode refused the request (HTTP 404) and returned no data. Try again later; if it keeps happening, the extension may need an update.'],
    ['an HTML page with HTTP 499', httpError(499, csrfPage), 'blocked', 'LeetCode refused the request (HTTP 499) and returned no data. Try again later; if it keeps happening, the extension may need an update.'],
    ['HTTP 403 with a JSON body that has no GraphQL `errors`', httpError(403, { detail: 'Nope.' }), 'blocked', 'LeetCode refused the request (HTTP 403) and returned no data. Try again later.'],
    ['HTTP 400 with GraphQL `errors` (captured body)', httpError(400, graphqlErrorsResponse), 'graphql', 'LeetCode rejected the query (HTTP 400) — the extension may need an update. LeetCode said: Cannot query field "frontendQuestionId" on type "QuestionNode". Did you mean "frontendPreviews", "canSeeQuestion", "questionId", "randomQuestionUrl" or "challengeQuestion"?'],
    ['HTTP 503', httpError(503), 'blocked', 'LeetCode had a server error (HTTP 503). Try again in a few minutes.'],
    // An outage is not an answer about the query, whatever its body says.
    ['HTTP 502 with a GraphQL-shaped body', httpError(502, graphqlErrorsResponse), 'blocked', 'LeetCode had a server error (HTTP 502). Try again in a few minutes.'],
    // Unreachable with axios, which resolves on 2xx: a transport that still rejects was not refused.
    ['a rejection with a 2xx status', httpError(200, { data: { question: null } }), 'blocked', 'LeetCode answered the request (HTTP 200), but its answer could not be read. Try again.'],
    ['a rejection with a 2xx status and GraphQL `errors`', httpError(200, graphqlErrorsResponse), 'graphql', 'LeetCode rejected the query (HTTP 200) — the extension may need an update. LeetCode said: Cannot query field "frontendQuestionId" on type "QuestionNode". Did you mean "frontendPreviews", "canSeeQuestion", "questionId", "randomQuestionUrl" or "challengeQuestion"?'],
  ])('reports %s as a typed error that keeps the request error as `cause`', (_, rejection, kind, message) => {
    const error = transportError(rejection);

    expect(error).toBeInstanceOf(LeetCodeError);
    expect(error).toMatchObject({ kind, message });
    expect(error.cause).toBe(rejection);
  });

  // Unreachable with axios, which reports a finite number
  it.each([
    ['NaN', NaN],
    ['Infinity', Infinity],
  ])('reports a status of %s as a request without a status, so the message never prints it', (_, status) => {
    const error = transportError(httpError(status, { detail: 'Nope.' }));

    expect(error).toMatchObject({
      kind: 'blocked',
      message: 'LeetCode refused the request and returned no data. Try again later.',
    });
    expect(error.cause).toMatchObject({ response: { status } });
  });

  it('keeps a LeetCodeError it is given', () => {
    const error = new LeetCodeError('rate-limited', 'slow down');

    expect(transportError(error)).toBe(error);
  });

  it.each([
    ['a string', 'string failure', 'string failure'],
    ['a plain object', { foo: 1 }, 'unknown error'],
    ['an Error without a message', new Error(), 'unknown error'],
    // A Symbol cannot be put into a message; this used to throw a TypeError
    ['an Error whose message is a Symbol', Object.assign(new Error('replaced'), { message: Symbol('failure') }), 'unknown error'],
  ])('reports %s as a network failure', (_, rejection, detail) => {
    expect(transportError(rejection)).toMatchObject({
      kind: 'network',
      message: `Could not reach LeetCode (${detail}). Check your internet connection, then try again.`,
    });
  });

  // transportError runs inside the crawler's catch: an error it threw would escape as a plain Error
  it('reports a rejection that cannot be read as a network failure, instead of throwing', () => {
    const rejection = {
      get response(): object {
        throw new Error('the getter threw');
      },
    };

    const error = transportError(rejection);

    expect(error).toMatchObject({
      kind: 'network',
      message: 'Could not reach LeetCode (unknown error). Check your internet connection, then try again.',
    });
    expect(error.cause).toBe(rejection);
  });

  // BACKLOG P2-9, a human's decision of 2026-11-30: a rejection whose `response` is a record and whose later read throws stays
  // `network`, although LeetCode may have answered — `blocked` was the other way. Only an injected transport can reject so.
  it.each([
    ['whose `status` getter throws', { get status(): number { throw new Error('the status getter threw'); } }],
    ['whose `data` getter throws', { status: 400, get data(): object { throw new Error('the data getter threw'); } }],
    ['whose GraphQL `errors` entry throws from `String()`', { status: 400, data: { errors: [{ toString(): string { throw new Error('toString threw'); } }] } }],
  ])('reports a rejection whose response is a record and %s as a network failure, the rejection kept as its cause', (_, response) => {
    const rejection = { response };

    const error = transportError(rejection);

    expect(error).toMatchObject({
      kind: 'network',
      message: 'Could not reach LeetCode (unknown error). Check your internet connection, then try again.',
    });
    expect(error.cause).toBe(rejection);
  });
});

describe('responseData', () => {
  it("returns the response's `data` object", () => {
    const data = { question: { title: 'Two Sum' } };

    expect(responseData({ data })).toBe(data);
  });

  it.each([
    // The captured body: LeetCode's answer to a query for a field that does not exist.
    [graphqlErrorsResponse, 'LeetCode said: Cannot query field "frontendQuestionId" on type "QuestionNode"'],
    // Entries that are not objects with a message are still reported, not dropped.
    [{ errors: [{ message: 'Oops' }, 'broke'] }, 'LeetCode said: Oops broke'],
    // `errors` win over `data`: a partial answer is not returned as if it were complete.
    [{ errors: [{ message: 'Oops' }], data: { question: { title: 'Two Sum' } } }, 'LeetCode said: Oops'],
  ])('throws a graphql error for a body with `errors`', (body, said) => {
    expect(() => responseData(body)).toThrow(LeetCodeError);
    expect(() => responseData(body)).toThrow('LeetCode rejected the query — the extension may need an update. ' + said);
  });

  it.each([
    ['an HTML page', csrfPage],
    ['an empty body', ''],
    ['a bare null', null],
    ['a body without data', {}],
    ['null data without errors', { data: null }],
  ])('throws a blocked error for %s', (_, body) => {
    expect(() => responseData(body)).toThrow(LeetCodeError);
    expect(() => responseData(body)).toThrow('LeetCode did not return data, but an error page or an empty body. Try again later.');
  });
});
