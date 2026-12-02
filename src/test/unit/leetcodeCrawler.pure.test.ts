import { getEventListeners } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LeetCodeCrawler } from '../../leetcodeCrawler';

/**
 * nameToSlug is `private` on LeetCodeCrawler. It is a pure string transform, so
 * the tests reach it through a narrow structural cast instead of widening the
 * product API. (uncommentClassDefinitions, the crawler's other private transform,
 * moved to src/text/python.ts and is tested in text/python.test.ts.)
 * `wait` is reached the same way: it is the crawler's wait before a retry, the module's `waitFor` unless a test gives its own.
 */
interface PureInternals {
  nameToSlug(name: string): string;
  wait(ms: number, signal?: AbortSignal): Promise<void>;
}
const internals = (): PureInternals => new LeetCodeCrawler() as unknown as PureInternals;

describe('nameToSlug', () => {
  it('lowercases, replaces non-alphanumerics with dashes and trims dashes', () => {
    const c = internals();
    expect(c.nameToSlug('Two Sum')).toBe('two-sum');
    expect(c.nameToSlug('String to Integer (atoi)')).toBe('string-to-integer-atoi');
    expect(c.nameToSlug('  Binary Tree Inorder Traversal ')).toBe('binary-tree-inorder-traversal');
  });
});

// BACKLOG P2-365: a request of the problem list's download gives the wait before its retry the stop's `signal`, and the wait is over at
// the stop — its timer cleared, not left to run out on its own. The download's specs (leetcodeCrawler.network.test.ts) hold the
// crawler to that; what the wait itself does with a signal is held here. A stop is always at an abort: what axios rejects with then,
// `ERR_CANCELED` "canceled", is what the wait rejects with — the caller reports the stop's own reason
describe('the wait before a retry, given a signal (BACKLOG P2-365)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** What axios rejects with at a cancel. */
  const CANCELLED = { message: 'canceled', code: 'ERR_CANCELED' };

  /** How many listeners for the abort a signal holds: the wait's own, while it listens. */
  const listenersOf = (signal: AbortSignal): number => getEventListeners(signal, 'abort').length;

  it('resolves after its milliseconds, and listens to the signal no longer then', async () => {
    const controller = new AbortController();
    const waiting = internals().wait(500, controller.signal);
    let settled = false;
    waiting.then(() => { settled = true; });
    expect(listenersOf(controller.signal)).toBe(1);

    await vi.advanceTimersByTimeAsync(499);
    expect(settled).toBe(false);
    expect(vi.getTimerCount()).toBe(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(listenersOf(controller.signal)).toBe(0);
  });

  it('a signal aborted during the wait ends it at once: the wait rejects as axios does at a cancel, and its timer is cleared', async () => {
    const controller = new AbortController();
    const waiting = internals().wait(30_000, controller.signal);
    let outcome: unknown = 'pending';
    waiting.then(() => { outcome = 'resolved'; }, (error: unknown) => { outcome = error; });
    await vi.advanceTimersByTimeAsync(100);
    expect(outcome).toBe('pending');
    expect(vi.getTimerCount()).toBe(1);
    expect(listenersOf(controller.signal)).toBe(1);

    controller.abort();
    await vi.advanceTimersByTimeAsync(0);

    expect(outcome).toMatchObject(CANCELLED);
    expect(vi.getTimerCount()).toBe(0);
    // Its one listener is gone with the abort, which the wait asked to hear once
    expect(listenersOf(controller.signal)).toBe(0);
    // The wait is over: no timer comes back with the 30 s
    await vi.advanceTimersByTimeAsync(60 * 1000);
    expect(outcome).toMatchObject(CANCELLED);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a signal aborted already ends the wait before it begins: the wait rejects at once, and neither timer nor listener is set', async () => {
    const controller = new AbortController();
    controller.abort();
    let outcome: unknown = 'pending';

    internals().wait(30_000, controller.signal).then(() => { outcome = 'resolved'; }, (error: unknown) => { outcome = error; });
    await vi.advanceTimersByTimeAsync(0);

    expect(outcome).toMatchObject(CANCELLED);
    expect(vi.getTimerCount()).toBe(0);
    expect(listenersOf(controller.signal)).toBe(0);
  });
});
