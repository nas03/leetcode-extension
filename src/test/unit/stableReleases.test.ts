import { EventEmitter } from 'events';
import { readFileSync } from 'fs';
import { IncomingMessage } from 'http';
import { resolve } from 'path';
import { Readable } from 'stream';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getJson, requestTimeoutMs, stableReleasesUrl } from '../stableReleases';

/**
 * The request by which CI finds out which VS Code it will download, before the download resolves it (src/test/stableReleases.ts; BACKLOG
 * INFRA-12a). The update service is not asked: `https.get` stands in for it, and each spec hands `getJson` an answer or a failure of its
 * own. What an answer is read as is `newestStable`'s (vscodeVersion.test.ts).
 */

const https = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('https', () => https);

// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const root = resolve(__dirname, '..', '..', '..');
// @vscode/test-electron's module of the download: where alone the address it asks the update service at, and its timeout of a request, are written.
const librarySource = () => readFileSync(resolve(root, 'node_modules', '@vscode', 'test-electron', 'out', 'download.js'), 'utf8');

/** A request as `getJson` reads it: the time it is told to wait and what to do then, and whether it was destroyed. */
interface FakeRequest extends EventEmitter {
  setTimeout: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
}

/** What the service answers the next request with: a status and the body in its chunks; nothing, when a spec says the answer never comes. */
let reply: [number, ...string[]] | undefined;

/** The request of each call of `getJson`, in order: `requests[0]` is the one a spec has just asked for. */
let requests: FakeRequest[] = [];

/** A response as `https.get` hands it to its callback, as `getJson` then reads it. */
const answer = (statusCode: number, ...body: string[]): IncomingMessage =>
  Object.assign(Readable.from(body), { statusCode }) as unknown as IncomingMessage;

beforeEach(() => {
  reply = undefined;
  requests = [];
  https.get.mockReset();
  https.get.mockImplementation((_url: unknown, callback: (response: IncomingMessage) => void) => {
    const request = Object.assign(new EventEmitter(), {
      setTimeout: vi.fn(),
      // As Node's: destroying a request with an error makes it emit that error.
      destroy: vi.fn((error?: Error) => request.emit('error', error)),
    });
    requests.push(request);
    // An answer arrives after `getJson` has its listeners on the request, as a real one does.
    if (reply) {
      const body = reply;
      queueMicrotask(() => callback(answer(...body)));
    }
    return request;
  });
});

describe('where and for how long src/test/stableReleases.ts asks the update service', () => {
  it('asks where @vscode/test-electron asks, as its own module spells the address, with released=true as it asks', () => {
    // Read from the library's own module: an address of this file's own could drift from the one the download resolves by.
    const address = /`(https:\/\/update\.code\.visualstudio\.com\/api\/releases\/stable)`/.exec(librarySource())?.[1]; // inside the library's backticks
    expect(address, "the update service's address, as the library's out/download.js spells it").toBeDefined();
    expect(stableReleasesUrl).toBe(`${address}?released=true`);
    // Both ways the library asks: by its own timeout, and by the options' — the way it goes for an extension, which `npm run test:ext` takes.
    expect(librarySource()).toContain('fetchStableVersions)(true, timeout)');
    expect(librarySource()).toContain('fetchStableVersions)(true, options.timeout)');
  });

  it('gives the request as long as the library gives one of its own', () => {
    expect(requestTimeoutMs).toBe(15_000);
    expect(librarySource()).toContain('timeout = 15_000');
  });
});

describe('getJson: the answer of the update service, read as JSON', () => {
  const url = stableReleasesUrl;

  it('asks the address it is given, once, and resolves with the body as it was, from the chunks it came in', async () => {
    reply = [200, '["1.148.0",', '"1.147.2"]'];
    await expect(getJson(url, 15_000)).resolves.toEqual(['1.148.0', '1.147.2']);
    expect(https.get).toHaveBeenCalledTimes(1);
    expect(https.get.mock.calls[0][0]).toBe(url);
  });

  it('rejects, naming the status, when the answer is not 200, whatever its body reads as', async () => {
    for (const status of [301, 404, 503]) {
      reply = [status, '["1.148.0"]'];
      await expect(getJson(url, 15_000), String(status)).rejects.toThrow(`${url} answered HTTP ${status}`);
    }
  });

  it('rejects, naming the address, when the body is not JSON', async () => {
    reply = [200, '<html>', 'maintenance</html>'];
    await expect(getJson(url, 15_000)).rejects.toThrow(`${url} did not answer JSON`);
  });

  it('rejects with what the connection failed with', async () => {
    const pending = getJson(url, 15_000);
    requests[0].emit('error', new Error('getaddrinfo ENOTFOUND update.code.visualstudio.com'));
    await expect(pending).rejects.toThrow('ENOTFOUND update.code.visualstudio.com');
  });

  it('rejects with what the answer failed with after it began', async () => {
    // An answer that began and broke off: its stream fails before it ends, and it never ends.
    const broken = Object.assign(new Readable({ read() {} }), { statusCode: 200 }) as unknown as IncomingMessage;
    https.get.mockImplementation((_url: unknown, callback: (response: IncomingMessage) => void) => {
      queueMicrotask(() => callback(broken));
      return Object.assign(new EventEmitter(), { setTimeout: vi.fn(), destroy: vi.fn() });
    });
    const pending = getJson(url, 15_000);
    // Once the answer's listeners are on: it was handed over in a microtask.
    await new Promise((resolve) => setImmediate(resolve));
    broken.emit('error', new Error('aborted'));
    await expect(pending).rejects.toThrow('aborted');
  });

  it('rejects, saying how long it waited, when the answer falls silent for the time given, and ends the request with that error', async () => {
    const pending = getJson(url, 500);
    // The socket's timeout is told the time given. What Node does then is its own: the request is destroyed with the error and emits it.
    expect(requests[0].setTimeout.mock.calls[0][0]).toBe(500);
    requests[0].setTimeout.mock.calls[0][1]();
    await expect(pending).rejects.toThrow(`${url} did not answer within 500 ms`);
    expect(requests[0].destroy).toHaveBeenCalledTimes(1);
  });

  it('rejects the same way on a clock of its own, from the request on: a lookup or a connection that never ends has no socket to time', async () => {
    // The socket's timeout is not fired here: nothing is left to end this request but the clock.
    await expect(getJson(url, 30)).rejects.toThrow(`${url} did not answer within 30 ms`);
    expect(requests[0].destroy).toHaveBeenCalledTimes(1);
  });

  it('keeps no clock once the answer is in, so that a process with nothing else to do ends', async () => {
    vi.useFakeTimers();
    try {
      reply = [200, '["1.148.0"]'];
      await expect(getJson(url, 15_000)).resolves.toEqual(['1.148.0']);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});