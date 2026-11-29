import { spawnSync } from 'child_process';
import { createHash } from 'crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'fs';
import { createServer } from 'http';
import { createRequire } from 'module';
import { AddressInfo } from 'net';
import { tmpdir } from 'os';
import { join } from 'path';
import { Duplex } from 'stream';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * The parts of `scripts/test/keybinding.test.js` that need no VS Code: its deadlines (a window that stops answering must
 * fail the probe, not hang it), its removal of a profile, its reading of VS Code's log and its refusals. What the probe does
 * with real windows and real keys is measured by running it.
 */

interface DevTools {
  send(method: string, params?: object): Promise<unknown>;
  close(): void;
}

interface Probe {
  /** Calls `read` until it gives something truthy; undefined after `timeout` ms; rejects when a read has not settled by then. */
  waitFor<T>(read: () => T | Promise<T>, timeout?: number): Promise<T | undefined>;
  connect(url: string, deadline?: number): Promise<DevTools>;
  /** What VS Code logged for the last key it received, or undefined while the log has not caught up. */
  resolution(lines: string[]): { chord: boolean; command: string | null; invoked: string | null } | undefined;
  removeProfile(dir: string, delays?: number[]): Promise<boolean>;
  /** What the probe can see of a command, to tell that a chord ran it: an expression of the workbench page that is true while
   * the command shows it, and what it is. */
  SHOWN: Record<string, { seen: string; what: string }>;
  /** The keys of a chord the probe presses with the extension: all of them for a command of SHOWN, the first key alone for any other. */
  pressedKeys(command: string, keys: string[][]): string[][];
  /** `download()` — @vscode/test-electron's download of VS Code — under a deadline. When the call did not finish, the archive
   * it staged in `tmp` since it began is removed. */
  downloadVSCode(download: () => Promise<string>, folders?: { tmp?: string; deadline?: number }): Promise<string>;
}

// Loaded by Node itself, not transformed: the script is CommonJS, and it starts VS Code only where it is `require.main`.
// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const root = join(__dirname, '..', '..', '..');
const script = join(root, 'scripts', 'test', 'keybinding.test.js');
const probe = createRequire(join(__dirname, 'keybindingProbe.test.ts'))(script) as Probe;

/** Runs `body` on a fresh folder under the system's temporary folder, which is gone afterwards. */
async function withTempDir(body: (dir: string) => void | Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'kb-probe-'));
  try {
    await body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * A DevTools endpoint on 127.0.0.1 that takes the WebSocket handshake and never answers a message: a workbench page that
 * stopped answering with its socket still open. One that is `silent` does not answer the handshake either.
 */
async function deafEndpoint({ silent = false } = {}): Promise<{ url: string; stop(): void }> {
  const sockets = new Set<Duplex>();
  const server = createServer();
  server.on('connection', (socket) => sockets.add(socket));
  server.on('upgrade', (request, socket) => {
    sockets.add(socket);
    if (!silent) {
      const key = String(request.headers['sec-websocket-key']);
      const accept = createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
      socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    }
  });
  const { port } = await new Promise<AddressInfo>((done) => server.listen(0, '127.0.0.1', () => done(server.address() as AddressInfo)));
  return { url: `ws://127.0.0.1:${port}/devtools/page/1`, stop: () => { sockets.forEach((socket) => socket.destroy()); server.close(); } };
}

describe('the keybinding probe without a VS Code (scripts/test/keybinding.test.js)', () => {
  it('waitFor: gives what a read gives, undefined when nothing came in time — and rejects a read that never settles, where it hung the probe', async () => {
    let reads = 0;
    expect(await probe.waitFor(() => (++reads > 2 ? 'ready' : undefined), 2000)).toBe('ready');
    expect(await probe.waitFor(() => undefined, 100)).toBeUndefined();
    const started = Date.now();
    await expect(probe.waitFor(() => new Promise<never>(() => {}), 200)).rejects.toThrow(
      "VS Code's window stopped answering: a read did not settle within 200 ms",
    );
    expect(Date.now() - started).toBeLessThan(2000);
  });

  let endpoint: { url: string; stop(): void } | undefined;
  afterEach(() => endpoint?.stop());

  it('connect: gives up on a DevTools call that is never answered, with the socket still open', async () => {
    endpoint = await deafEndpoint();
    const cdp = await probe.connect(endpoint.url, 200); // the handshake is taken: it is the answer that does not come
    await expect(cdp.send('Runtime.evaluate', { expression: '1' })).rejects.toThrow('VS Code did not answer DevTools "Runtime.evaluate" within 200 ms');
    cdp.close();
  });

  it('connect: gives up on a connection that never opens', async () => {
    endpoint = await deafEndpoint({ silent: true });
    await expect(probe.connect(endpoint.url, 200)).rejects.toThrow(`cannot connect to ${endpoint.url} within 200 ms`);
  });

  it('connect: fails a call in flight as soon as the connection is closed, and every call after it', async () => {
    endpoint = await deafEndpoint();
    const cdp = await probe.connect(endpoint.url, 200);
    const inFlight = cdp.send('Runtime.evaluate', { expression: '1' });
    cdp.close();
    // A message sent on a closing socket is dropped without an answer: before, the probe waited out the deadline for it
    // — which would say here that VS Code did not answer within 200 ms.
    await expect(inFlight).rejects.toThrow('the probe closed the DevTools connection');
    await expect(cdp.send('Runtime.evaluate', { expression: '1' })).rejects.toThrow('the probe closed the DevTools connection');
  });

  it('resolution: knows no command from the summary of a key alone, and names it once its own line is there', () => {
    // VS Code's troubleshooting log as the probe reads it, the "[KeybindingService]:" of each line taken off.
    const received = '| Received keydown event - modifiers: 4, code: KeyL, keyCode: 76, key: l';
    const summary = '\\ From 1 keybinding entries, no when clauses matched the context.';
    const invoking = '+ Invoking command leetcode.fetchProblem.';
    expect(probe.resolution([received])).toBeUndefined();
    // The line can come in a later message than the summary, which is why the probe reads the log again after a pause.
    expect(probe.resolution([received, summary])).toEqual({ chord: false, command: null, invoked: null });
    expect(probe.resolution([received, summary, invoking])).toEqual({ chord: false, command: null, invoked: 'leetcode.fetchProblem' });
  });

  it('pressedKeys: presses a chord to the end for a command the probe can see, and no further than its first key for any other', () => {
    const keys = [['alt', 'cmd', 'j'], ['cmd', 'l']];
    const three = [...keys, ['ctrl', 'y']];
    expect(probe.pressedKeys('leetcode.fetchProblem', keys)).toEqual(keys);
    expect(probe.pressedKeys('leetcode.fetchProblem', three)).toEqual(three);
    // VS Code logs "Invoking command" before the command runs, and a command may ask LeetCode, open a browser or write the
    // clipboard: pressing its chord to the end proves nothing the probe could read. Such a chord is reported as skipped.
    expect(probe.pressedKeys('leetcode.fetchDailyProblem', keys)).toEqual([['alt', 'cmd', 'j']]);
    // A key before the last would run nothing itself, but it completes a shorter chord that starts the same way.
    expect(probe.pressedKeys('leetcode.fetchDailyProblem', three)).toEqual([['alt', 'cmd', 'j']]);
    expect(probe.pressedKeys('probe.nothing', keys)).toEqual([['alt', 'cmd', 'j']]);
  });

  it('SHOWN: names the two commands that open a list — commands package.json contributes — and says what it sees of each', () => {
    // A chord whose command is not here is never pressed to the end, and one that is no longer contributed would be waited for.
    expect(Object.keys(probe.SHOWN)).toEqual(['leetcode.fetchProblem', 'leetcode.newProblemFile']);
    const { contributes } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    for (const [command, { seen, what }] of Object.entries(probe.SHOWN)) {
      expect(contributes.commands.map((entry: { command: string }) => entry.command)).toContain(command);
      expect(what).toMatch(/\S/);
      // An expression that is always true would let the chord pass on the log alone.
      expect(seen).toContain('quick-input-widget');
    }
  });

  it('removeProfile: removes the profile of an ended instance', () =>
    withTempDir(async (dir) => {
      mkdirSync(join(dir, 'user'));
      writeFileSync(join(dir, 'user', 'state.vscdb'), '');
      expect(await probe.removeProfile(dir)).toBe(true);
      expect(existsSync(join(dir, 'user'))).toBe(false);
    }));

  // Permissions hold nobody back as root, and on Windows they do not stop a folder from being removed: there the profile
  // goes, and this spec would say nothing.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('removeProfile: names a profile that stays — a file of it is still held — and does not throw', async () => {
    const parent = mkdtempSync(join(tmpdir(), 'kb-probe-'));
    const dir = join(parent, 'vsc-kb-held');
    mkdirSync(dir);
    chmodSync(parent, 0o500); // nothing inside the parent can be removed any more
    try {
      expect(await probe.removeProfile(dir, [0, 0, 0])).toBe(false);
      expect(existsSync(dir)).toBe(true);
    } finally {
      chmodSync(parent, 0o700);
      rmSync(parent, { recursive: true, force: true });
    }
  });

  // An archive as @vscode/test-electron stages one in the temporary folder while it downloads: by this name.
  const archive = (tmp: string, name = 'vscode-test-1.zip') => join(tmp, name);

  describe('the download of VS Code', () => {
    // Each download stands in for @vscode/test-electron's and does to the folder what that does. The deadline is the
    // spec's: the probe's is ten minutes.

    it('gives the executable path of a download that finishes in time', async () =>
      withTempDir(async (tmp) => {
        const executable = await probe.downloadVSCode(async () => {
          writeFileSync(archive(tmp), 'the archive, staged while it comes');
          return '/cache/vscode-darwin-arm64-1.148.0/Visual Studio Code.app';
        }, { tmp });
        expect(executable).toBe('/cache/vscode-darwin-arm64-1.148.0/Visual Studio Code.app');
        // After a download that finished the folder is the library's: it removes its archive itself.
        expect(readdirSync(tmp)).toEqual(['vscode-test-1.zip']);
      }));

    it('fails after the stated time when the download has not finished, saying so, and removes the archive it staged and nothing else', async () =>
      withTempDir(async (tmp) => {
        writeFileSync(archive(tmp, 'vscode-test-0.zip'), 'an archive a run that was killed left');
        writeFileSync(join(tmp, 'vscode-test-abc'), 'a profile of the extension tests, no archive');
        const started = Date.now();
        const run = probe.downloadVSCode(async () => {
          writeFileSync(archive(tmp), 'half the archive');
          writeFileSync(join(tmp, 'notes-1.zip'), "another program's zip, made while the download ran");
          return new Promise<never>(() => {}); // one that keeps coming slowly, or an extraction that hangs
        }, { tmp, deadline: 200 });
        await expect(run).rejects.toThrow('the download of VS Code did not finish within 200 ms');
        // After the stated time, not before it: a deadline that fired at once would pass everything else here.
        expect(Date.now() - started).toBeGreaterThanOrEqual(190);
        expect(Date.now() - started).toBeLessThan(2000);
        // What else is in the folder stays: what was there before the call began, and a zip that is not the library's archive.
        expect(readdirSync(tmp).sort()).toEqual(['notes-1.zip', 'vscode-test-0.zip', 'vscode-test-abc']);
      }));

    it('removes the archive of a download that fails by itself too, and is that failure which is thrown', async () =>
      withTempDir(async (tmp) => {
        const run = probe.downloadVSCode(async () => {
          writeFileSync(archive(tmp), 'half the archive');
          throw new Error('Failed to download and unzip VS Code 1.148.0');
        }, { tmp });
        await expect(run).rejects.toThrow('Failed to download and unzip VS Code 1.148.0');
        expect(readdirSync(tmp)).toEqual([]);
      }));

    // Permissions hold nobody back as root, and on Windows they do not stop a file from being removed.
    it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('names an archive it cannot remove, and fails with the download all the same', async () =>
      withTempDir(async (tmp) => {
        const named = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
          await expect(probe.downloadVSCode(async () => {
            writeFileSync(archive(tmp), 'half the archive');
            chmodSync(tmp, 0o500); // as if the archive were held: nothing inside the folder can be removed any more
            return new Promise<never>(() => {});
          }, { tmp, deadline: 100 })).rejects.toThrow('the download of VS Code did not finish within 100 ms');
          expect(named).toHaveBeenCalledWith(`left ${archive(tmp)}: remove it by hand`);
        } finally {
          named.mockRestore();
          chmodSync(tmp, 0o700);
        }
      }));
  });

  describe('the probe started', () => {
    // Node's own switch that takes the global WebSocket away: with it, the Node running this spec stands in for an older one.
    const withoutWebSocket = '--no-experimental-websocket';

    it('on a Node without a WebSocket, says at once that it needs Node 22 or later', () =>
      withTempDir((dir) => {
        writeFileSync(join(dir, 'typeof.cjs'), 'process.stdout.write(typeof WebSocket)');
        // Without this, a Node that no longer knows the switch would start the real probe below, in a VS Code of its own.
        const check = spawnSync(process.execPath, [withoutWebSocket, join(dir, 'typeof.cjs')], { encoding: 'utf8' });
        expect([check.status, check.stdout, check.stderr]).toEqual([0, 'undefined', '']);

        const run = spawnSync(process.execPath, [withoutWebSocket, script], { encoding: 'utf8', timeout: 20_000 });
        expect(run.error).toBeUndefined();
        expect(run.status).toBe(1);
        expect(run.stderr).toContain('this probe needs Node 22 or later');
      }));

    it('without a compiled extension, refuses to run before it starts a VS Code', () =>
      withTempDir((repo) => {
        // A copy of the script in a repository of its own: the script takes the repository from the folder it lies in.
        mkdirSync(join(repo, 'scripts', 'test'), { recursive: true });
        copyFileSync(script, join(repo, 'scripts', 'test', 'keybinding.test.js'));
        symlinkSync(join(root, 'node_modules'), join(repo, 'node_modules'), 'junction'); // for @vscode/test-electron
        const keybindings = [{ command: 'probe.nothing', key: 'ctrl+k ctrl+l', mac: 'cmd+k cmd+l' }];
        writeFileSync(join(repo, 'package.json'), JSON.stringify({ main: './out/extension.js', contributes: { keybindings } }));

        const run = spawnSync(process.execPath, [join(repo, 'scripts', 'test', 'keybinding.test.js')], { encoding: 'utf8', timeout: 20_000 });
        expect(run.error).toBeUndefined();
        expect(run.status).toBe(1);
        expect(run.stderr).toContain('out/extension.js is missing');
        // It said so before it asked for a VS Code: the download would have gone into the repository.
        expect(run.stdout).toBe('');
        expect(existsSync(join(repo, '.vscode-test'))).toBe(false);
      }));
  });
});
