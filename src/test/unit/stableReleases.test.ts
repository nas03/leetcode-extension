import { spawnSync } from 'child_process';
import { EventEmitter } from 'events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { IncomingMessage } from 'http';
import { tmpdir } from 'os';
import { dirname, join, resolve } from 'path';
import { Readable } from 'stream';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getJson, requestTimeoutMs, stableReleasesUrl } from '../stableReleases';
import { floorArgument, floorOf } from '../vscodeVersion';

/**
 * The request by which CI finds out which VS Code it will download, before the download resolves it (src/test/stableReleases.ts), and the
 * step that makes it (src/test/ciVersions.ts; BACKLOG INFRA-12a, INFRA-12b). The update service is not asked: `https.get` stands in for it,
 * and each spec hands `getJson` an answer or a failure of its own. What an answer is read as is `newestStable`'s (vscodeVersion.test.ts).
 * Asked for the floor alone, the step asks the service nothing (INFRA-124); what it is asked for is `stepAsk`'s (that file).
 */

const https = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('https', () => https);

// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const root = resolve(__dirname, '..', '..', '..');
// @vscode/test-electron's module of the download: where alone the address it asks the update service at, and its timeout of a request, are written.
// Read in the library itself, as the download's helpers are in `vscodeDownload.test.ts`. Red after a bump of the library means read its `download`
// again and remake the reading — the two specs of the first describe below: the address, the two ways it asks and the timeout —, and
// `stableReleasesUrl` and `requestTimeoutMs` with it where the library's own ask has changed. The library gets no rule in `.github/dependabot.yml`
// (INFRA-116): that red is the signal to read the library again, not to pin it.
const librarySource = () => readFileSync(resolve(root, 'node_modules', '@vscode', 'test-electron', 'out', 'download.js'), 'utf8');
// The floor of package.json as it is: what the step outputs for `floor`, read by the rule the step reads it with.
const { engines } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { engines: { vscode: string } };
const floor = floorOf(engines.vscode);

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

describe('src/test/ciVersions.ts: the step CI runs before it restores the VS Code build', () => {
  // It asks the update service as soon as it is loaded, so each spec loads it afresh — with its arguments, the answer and the output
  // file of its own, and with what it would end the process with caught —, and reads what it printed, wrote and ended with.
  let output: string;
  let previous: string | undefined;
  // The worker's own command line, put back after each spec: a spec's is the step's, as plain Node gives a script.
  let ownArgv: string[];
  let exits: unknown[][];
  let printed: unknown[][];
  let reported: unknown[][];
  // The compiled step, as CI runs it: `node out/test/ciVersions.js`.
  const script = join(root, 'out', 'test', 'ciVersions.js');

  beforeEach(() => {
    // First, so that the worker's command line is put back whatever fails below.
    ownArgv = process.argv;
    process.argv = [ownArgv[0], script];
    output = join(mkdtempSync(join(tmpdir(), 'ci-versions-')), 'github-output');
    // The file a step on GitHub Actions writes its outputs to, as the step reads the variable; here it is this spec's file.
    previous = process.env.GITHUB_OUTPUT;
    process.env.GITHUB_OUTPUT = output;
    exits = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never).mock.calls;
    printed = vi.spyOn(console, 'log').mockImplementation(() => undefined).mock.calls;
    reported = vi.spyOn(console, 'error').mockImplementation(() => undefined).mock.calls;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.argv = ownArgv;
    if (previous === undefined) {
      delete process.env.GITHUB_OUTPUT;
    } else {
      process.env.GITHUB_OUTPUT = previous;
    }
    rmSync(dirname(output), { recursive: true, force: true });
  });

  /**
   * Loads the step with what was typed after its name — `node out/test/ciVersions.js <given>` —; it asks the service as it loads, and the
   * request it made is then the last of `requests`.
   */
  const load = async (...given: string[]): Promise<void> => {
    process.argv = [ownArgv[0], script, ...given];
    vi.resetModules();
    await import('../ciVersions');
  };

  /**
   * The service as a step that must not ask finds it: asked, it fails at once — no answer is on its way, and no clock is left to end a later
   * spec. Returns nothing on purpose: what a `beforeEach` hook returns, the runner calls again as the spec's cleanup (vitest's
   * `getBeforeHookCleanupCallback`), and the mock `mockImplementation` hands back would be asked then.
   */
  const askedOfNothing = (): void => {
    https.get.mockImplementation(() => {
      throw new Error('the update service was asked');
    });
  };

  /** A macrotask: past the microtasks of the answer, the reading, the printing and the writing. */
  const settled = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

  const run = async (): Promise<void> => {
    await load();
    await settled();
  };

  it('prints the two versions and appends them, one name=value a line, to the file GITHUB_OUTPUT names', async () => {
    // What the file held is kept: the lines are appended.
    writeFileSync(output, 'earlier=kept\n');
    reply = [200, '["1.148.0",', '"1.147.2"]'];
    await run();
    expect(printed).toEqual([['[ci] stable=1.148.0'], [`[ci] floor=${floor}`]]);
    expect(readFileSync(output, 'utf8')).toBe(`earlier=kept\nstable=1.148.0\nfloor=${floor}\n`);
    expect(exits).toEqual([]);
    // Asked once, where and for as long as `getJson` asks — the library's address and time (the specs above).
    expect(https.get).toHaveBeenCalledTimes(1);
    expect(https.get.mock.calls[0][0]).toBe(stableReleasesUrl);
    expect(requests[0].setTimeout.mock.calls[0][0]).toBe(requestTimeoutMs);
  });

  it('prints them and writes no file where GITHUB_OUTPUT names none: the step run by hand', async () => {
    delete process.env.GITHUB_OUTPUT;
    reply = [200, '["1.148.0"]'];
    await run();
    expect(printed).toEqual([['[ci] stable=1.148.0'], [`[ci] floor=${floor}`]]);
    expect(existsSync(output)).toBe(false);
    expect(exits).toEqual([]);
  });

  it('reads the range from package.json as it loads: the floor and the stable release follow it', async () => {
    // A manifest of this spec's own in place of the repository's — its floor is not the repository's, so one written into the step
    // would show —; under ~ the stable release is the newest of the range's minor, not the newest listed.
    vi.doMock('fs', async (importOriginal) => {
      const actual = await importOriginal<typeof import('fs')>();
      const read = actual.readFileSync;
      return {
        ...actual,
        readFileSync: ((file: Parameters<typeof read>[0], encoding: Parameters<typeof read>[1]) =>
          String(file).endsWith('package.json') ? '{"engines":{"vscode":"~1.80.2"}}' : read(file, encoding)) as typeof read,
      };
    });
    try {
      reply = [200, '["1.148.0", "1.80.2",', ' "1.147.2"]'];
      await run();
      expect(printed).toEqual([['[ci] stable=1.80.2'], ['[ci] floor=1.80.2']]);
      expect(readFileSync(output, 'utf8')).toBe('stable=1.80.2\nfloor=1.80.2\n');
      expect(exits).toEqual([]);
    } finally {
      vi.doUnmock('fs');
    }
  });

  it.each([
    [503, '["1.148.0"]', 'answered HTTP 503'],
    [200, '{"versions":[]}', 'not a list of the stable releases'],
  ])('ends the process with 1, reporting an answer of %s it cannot read, and writes no line', async (status, body, piece) => {
    reply = [status, body];
    await run();
    expect(exits).toEqual([[1]]);
    expect(reported).toHaveLength(1);
    expect(reported[0][0]).toBe('[ci] the VS Code versions of this run were not found:');
    expect(String(reported[0][1])).toContain(piece);
    expect(printed).toEqual([]);
    expect(existsSync(output)).toBe(false);
  });

  it('ends the process with 1, reporting what the connection failed with, and writes no line', async () => {
    await load();
    // No answer comes: the request fails, as one does where the service cannot be reached.
    requests[0].emit('error', new Error('getaddrinfo ENOTFOUND update.code.visualstudio.com'));
    await settled();
    expect(exits).toEqual([[1]]);
    expect(reported).toHaveLength(1);
    expect(String(reported[0][1])).toContain('ENOTFOUND update.code.visualstudio.com');
    expect(printed).toEqual([]);
    expect(existsSync(output)).toBe(false);
  });

  it('ends the process with 1, reporting a file it cannot write to, with the two versions printed', async () => {
    // A directory where the file should be: nothing is appended to one.
    process.env.GITHUB_OUTPUT = dirname(output);
    reply = [200, '["1.148.0"]'];
    await run();
    expect(printed).toEqual([['[ci] stable=1.148.0'], [`[ci] floor=${floor}`]]);
    expect(exits).toEqual([[1]]);
    expect(reported).toHaveLength(1);
    expect(reported[0][0]).toBe(`[ci] the VS Code versions were found, but not written to ${JSON.stringify(dirname(output))}:`);
    expect(String(reported[0][1])).toMatch(/EISDIR|EPERM|EACCES/);
  });

  // INFRA-124, a human's decision. The job that runs on the floor (`npm run test:ext:floor`) runs on a version package.json names, and
  // @vscode/test-electron asks the update service nothing for a version it is named: asked for the floor alone, the step asks nothing,
  // so that an outage of the service — which fails the other jobs — does not fail that job, as it did not before the step existed.
  describe('asked for the floor alone: `node out/test/ciVersions.js floor`, the step of the job that runs on the floor', () => {
    beforeEach(askedOfNothing);

    it('prints and appends the floor alone — no stable line —, asks the update service nothing, and does not end the process', async () => {
      await load(floorArgument);
      await settled();
      expect(https.get).not.toHaveBeenCalled();
      expect(printed).toEqual([[`[ci] floor=${floor}`]]);
      expect(readFileSync(output, 'utf8')).toBe(`floor=${floor}\n`);
      expect(exits).toEqual([]);
    });

    it('ends the process with 1, reporting a file it cannot write to, with the floor printed', async () => {
      // A directory where the file should be: nothing is appended to one.
      process.env.GITHUB_OUTPUT = dirname(output);
      await load(floorArgument);
      await settled();
      expect(printed).toEqual([[`[ci] floor=${floor}`]]);
      expect(exits).toEqual([[1]]);
      expect(reported).toHaveLength(1);
      expect(reported[0][0]).toBe(`[ci] the VS Code versions were found, but not written to ${JSON.stringify(dirname(output))}:`);
      expect(https.get).not.toHaveBeenCalled();
    });
  });

  it('ends the process with 1, naming an argument it does not know, before it asks for anything, and writes no line', async () => {
    askedOfNothing();
    await load('flooor');
    await settled();
    expect(https.get).not.toHaveBeenCalled();
    expect(exits).toEqual([[1]]);
    expect(reported).toHaveLength(1);
    expect(reported[0][0]).toBe('[ci] the VS Code versions of this run were not found:');
    expect(String(reported[0][1])).toContain('node out/test/ciVersions.js was given ["flooor"]:');
    expect(printed).toEqual([]);
    expect(existsSync(output)).toBe(false);
  });

  it('run by plain Node, as the floor job runs it — `node out/test/ciVersions.js floor` —, prints and appends the floor, ends with 0, and opens no connection', () => {
    // A repository of this spec's own: the step and the two modules it reads, compiled with tsconfig.json's own options — as `npm run
    // compile` emits them —, over a manifest whose floor is not the repository's: a floor written into the step would show.
    const repo = mkdtempSync(join(tmpdir(), 'ci-floor-'));
    try {
      const { options } = ts.parseJsonConfigFileContent(ts.readConfigFile(resolve(root, 'tsconfig.json'), ts.sys.readFile).config, ts.sys, root);
      // No map is written beside the files, so the comment that names one is left out with the option.
      const compilerOptions = { ...options, sourceMap: false };
      writeFileSync(join(repo, 'package.json'), '{"engines":{"vscode":"~1.80.2"}}');
      for (const source of ['test/ciVersions.ts', 'test/stableReleases.ts', 'test/vscodeVersion.ts']) {
        const { outputText } = ts.transpileModule(readFileSync(resolve(root, 'src', source), 'utf8'), { compilerOptions });
        mkdirSync(dirname(resolve(repo, 'out', source)), { recursive: true });
        writeFileSync(resolve(repo, 'out', source.replace(/\.ts$/, '.js')), outputText);
      }
      // Loaded into the same Node before the step: a socket it would open — the update service's, by whichever module — ends the
      // process at once, before a byte leaves it, so a step that asked would not pass.
      writeFileSync(join(repo, 'no-network.cjs'), [
        "const end = () => { require('node:fs').writeSync(2, 'the step opened a connection\\n'); process.exit(2); };",
        "require('node:https').get = end;",
        "require('node:net').Socket.prototype.connect = end;",
      ].join('\n'));
      const outputFile = join(repo, 'github-output');
      const step = (...given: string[]) =>
        spawnSync(process.execPath, ['--require', join(repo, 'no-network.cjs'), join(repo, 'out', 'test', 'ciVersions.js'), ...given], {
          encoding: 'utf8',
          env: { ...process.env, GITHUB_OUTPUT: outputFile },
          timeout: 10_000,
        });

      const asked = step(floorArgument);
      expect([asked.error, asked.status, asked.stdout, asked.stderr]).toEqual([undefined, 0, '[ci] floor=1.80.2\n', '']);
      expect(readFileSync(outputFile, 'utf8')).toBe('floor=1.80.2\n');

      // The guard is seen to trip: without the argument the step asks the update service, and that run is cut at its socket.
      const both = step();
      expect([both.status, both.stderr]).toEqual([2, 'the step opened a connection\n']);

      // A manifest that names no floor: the step ends with 1, names the range, and leaves the file as it was.
      writeFileSync(join(repo, 'package.json'), '{"engines":{"vscode":">=1.74.0"}}');
      const refused = step(floorArgument);
      expect([refused.status, refused.stdout]).toEqual([1, '']);
      expect(refused.stderr).toContain('engines.vscode of package.json is ">=1.74.0"; only ^x.y.z and ~x.y.z name a floor');
      expect(readFileSync(outputFile, 'utf8')).toBe('floor=1.80.2\n');
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 60_000);
});