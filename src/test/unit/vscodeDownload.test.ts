import { EventEmitter } from 'events';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { describe, expect, it, vi } from 'vitest';
import { downloadDeadlineMs, downloadVSCode, endAsSignalled } from '../vscodeDownload';

/**
 * The deadline on the download of VS Code behind `npm run test:ext` (INFRA-18). `src/test/runTest.ts` starts VS Code as
 * soon as it is loaded, so what it does to the download is in `src/test/vscodeDownload.ts`, pure, and is tried here. The
 * launcher itself is read as text, for the two statements that hand the download to that module.
 */

// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const root = resolve(__dirname, '..', '..', '..');

/** Runs `body` on a fresh folder under the system's temporary folder, which is gone afterwards. */
async function withTempDir(body: (dir: string) => void | Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'vscode-download-'));
  try {
    await body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// An archive as @vscode/test-electron stages one in the temporary folder while it downloads: by this name.
const archive = (dir: string, name = 'vscode-test-1.zip') => join(dir, name);

// @vscode/test-electron's module of the download: where alone it is written what the library stages while it downloads (INFRA-38).
const librarySource = () => readFileSync(resolve(root, 'node_modules', '@vscode', 'test-electron', 'out', 'download.js'), 'utf8');

/** The name the library gives the archive it stages, as its own module spells it, with its milliseconds fixed. */
function stagedArchiveName(): string {
  const template = /`(vscode-test-\$\{Date\.now\(\)\}\.zip)`/.exec(librarySource())?.[1]; // inside the library's backticks
  expect(template, 'the name @vscode/test-electron gives the archive it stages, as its out/download.js spells it').toBeDefined();
  return template?.replace('${Date.now()}', '1') ?? '';
}

/** The message `downloadVSCode` fails with when `download` has not finished 100 ms after it began. */
function failureMessage(download: () => Promise<string>, tmp: string): Promise<string> {
  return downloadVSCode(download, { tmp, deadline: 100 }).then(() => '', (error: Error) => error.message);
}

describe('the download of VS Code behind npm run test:ext (src/test/vscodeDownload.ts)', () => {
  // Each download stands in for @vscode/test-electron's and does to the folder what that does. The deadline is the spec's:
  // the launcher's is ten minutes.

  it('gives the executable path of a download that finishes in time', async () =>
    withTempDir(async (tmp) => {
      const executable = await downloadVSCode(async () => {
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
      const run = downloadVSCode(async () => {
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

  it('states the same time as the keybinding probe', () => {
    // CLAUDE.md and the README say "ten minutes" of both; nothing else holds the two constants together.
    const probe = readFileSync(resolve(root, 'scripts', 'test', 'keybinding.test.js'), 'utf8');
    const stated = /const DOWNLOAD_DEADLINE = ([\d_]+);/.exec(probe)?.[1];
    expect(Number(stated?.replace(/_/g, ''))).toBe(downloadDeadlineMs);
  });

  it('removes the archive of a download that fails by itself too, and is that failure which is thrown', async () =>
    withTempDir(async (tmp) => {
      const run = downloadVSCode(async () => {
        writeFileSync(archive(tmp), 'half the archive');
        throw new Error('Failed to download and unzip VS Code 1.148.0');
      }, { tmp });
      await expect(run).rejects.toThrow('Failed to download and unzip VS Code 1.148.0');
      expect(readdirSync(tmp)).toEqual([]);
    }));

  // INFRA-38. What becomes of the archive is @vscode/test-electron's doing, and the message says it for each of its ways, as the
  // last spec here reads them in the library's own out/download.js: a zip off Windows is staged in the temporary folder, and is
  // removed; a .tar.gz — streamed into tar as it comes — and a zip on Windows — read into memory — are never staged, and there is
  // nothing to remove. Each download here does to the folder what the library does. The message's two sentences are pinned as
  // written, platforms named: a message reworded turns its spec red, and the sentence here is changed with it.
  it('says that the archive is removed where the library stages one — a zip off Windows, under the name the library gives it — and removes it', async () =>
    withTempDir(async (tmp) => {
      // Read before the download begins: a library that stages under another name fails here, by its own message.
      const staged = join(tmp, stagedArchiveName());
      const message = await failureMessage(async () => {
        writeFileSync(staged, 'half the archive');
        return new Promise<never>(() => {});
      }, tmp);
      expect(message).toContain('Where the library stages the archive in the temporary folder — a zip, on macOS — it is removed;');
      expect(readdirSync(tmp)).toEqual([]);
    }));

  it('says that none is staged where the library streams a .tar.gz into tar, or reads a zip into memory', async () =>
    withTempDir(async (tmp) => {
      // As the library streams a .tar.gz, this writes nothing to the temporary folder: tar fills a folder of the cache.
      const message = await failureMessage(async () => new Promise<never>(() => {}), tmp);
      expect(message).toContain('where it streams a .tar.gz into tar, on Linux, or reads a zip into memory, on Windows, it staged none.');
      expect(readdirSync(tmp)).toEqual([]); // the stand-in staged nothing, as the library stages nothing
    }));

  // INFRA-38. Read in @vscode/test-electron itself: the transpiled text of 3.1.0's out/download.js, the only place where it is written
  // what the library stages. Red after a bump of the library means read its unzipVSCode again — a library that stages elsewhere, or
  // under another name, changes the message of both modules and what their patterns look for (`stagedArchive`, `STAGED_ARCHIVE`).
  it('reads in the library where an archive is staged: a zip off Windows, under the name that is removed; a .tar.gz is piped into tar', () => {
    const library = librarySource();
    // Two ways with an archive, told by its name: a zip, and everything else — the .tar.gz of a Linux build.
    expect(library).toMatch(/const isZip = fileName\?\.endsWith\('zip'\) \?\? url\.endsWith\('\.zip'\);/);
    expect(library).toMatch(/format: isZip \? 'zip' : 'tgz'/);
    // The staged file is in the temporary folder, by the name `stagedArchiveName` reads.
    expect(library).toMatch(/path\.join\(\(0, os_1\.tmpdir\)\(\), `vscode-test-\$\{Date\.now\(\)\}\.zip`\)/);
    // It is written once, in the else of the library's own test for Windows — its comment above names the way —: in the zip way,
    // and off Windows. The tar.gz way stages none.
    expect(library.match(/createWriteStream\(stagingFile\)/g)).toHaveLength(1);
    expect(library).toMatch(/else \{\s*\/\/ darwin or \*nix sync\s*await pipelineAsync\(stream, fs\.createWriteStream\(stagingFile\)\);/);
    // On Windows the zip is read into memory.
    expect(library).toMatch(/if \(process\.platform === 'win32'\) \{\s*const \[buffer, JSZip\] = await Promise\.all\(\[\(0, util_2\.streamToBuffer\)\(stream\), import\('jszip'\)\]\);/);
    // The tar.gz way hands the stream to tar as it comes.
    expect(library).toMatch(/spawnDecompressorChild\('tar', \['-xzf', '-', [^\n]*\], stream\);/);
  });

  // INFRA-21. A signal that ends the launcher while it downloads: the library's own cleanup does not run, and runTests has no
  // handler yet. The signals are an emitter of the spec's own, and `end` stands in for ending the process.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    it(`removes the archive it staged when ${signal} comes during the download, and then ends as the signal would have`, async () =>
      withTempDir(async (tmp) => {
        writeFileSync(archive(tmp, 'vscode-test-0.zip'), 'an archive a run that was killed left');
        const signals = new EventEmitter();
        const ended: { signal: string; left: string[] }[] = [];
        const end = (by: NodeJS.Signals) => ended.push({ signal: by, left: readdirSync(tmp).sort() });
        let staged!: () => void;
        const arrived = new Promise<void>((resolve) => (staged = resolve));
        void downloadVSCode(async () => {
          writeFileSync(archive(tmp), 'half the archive');
          staged();
          return new Promise<never>(() => {});
        }, { tmp, signals, end });
        await arrived;
        expect(signals.listenerCount(signal), 'a listener while it downloads').toBe(1);
        signals.emit(signal);
        // Removed before the end, and only the archive of this download; its listeners are gone, so the signal sent again is
        // the default's, which ends the process.
        expect(ended).toEqual([{ signal, left: ['vscode-test-0.zip'] }]);
        for (const each of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
          expect(signals.listenerCount(each), each).toBe(0);
        }
      }));
  }

  it('leaves no listener behind once the download is over, finished or failed: a signal after it is not its business', async () =>
    withTempDir(async (tmp) => {
      const signals = new EventEmitter();
      const end = vi.fn();
      await downloadVSCode(async () => 'the executable', { tmp, signals, end });
      await expect(downloadVSCode(async () => {
        throw new Error('Failed to download');
      }, { tmp, signals, end })).rejects.toThrow('Failed to download');
      for (const each of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
        expect(signals.listenerCount(each), each).toBe(0);
      }
      expect(end).not.toHaveBeenCalled();
    }));

  it('ends the process by default: the signal sent again to itself once its listeners are gone', async () =>
    withTempDir(async (tmp) => {
      const signals = new EventEmitter();
      const kill = vi.spyOn(process, 'kill').mockImplementation(() => true);
      try {
        let staged!: () => void;
        const arrived = new Promise<void>((resolve) => (staged = resolve));
        void downloadVSCode(async () => {
          writeFileSync(archive(tmp), 'half the archive');
          staged();
          return new Promise<never>(() => {});
        }, { tmp, signals });
        await arrived;
        signals.emit('SIGTERM');
        expect(kill).toHaveBeenCalledWith(process.pid, 'SIGTERM');
        expect(readdirSync(tmp)).toEqual([]);
      } finally {
        kill.mockRestore();
      }
    }));

  it('exits with 128 + the signal\'s number where the signal cannot be sent again, as SIGHUP on Windows', () => {
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => {
      throw Object.assign(new Error('kill ENOSYS'), { code: 'ENOSYS' });
    });
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    try {
      endAsSignalled('SIGHUP');
      expect(kill).toHaveBeenCalledWith(process.pid, 'SIGHUP');
      expect(exit).toHaveBeenCalledWith(129);
    } finally {
      kill.mockRestore();
      exit.mockRestore();
    }
  });

  // Permissions hold nobody back as root, and on Windows they do not stop a file from being removed.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('names an archive it cannot remove, and fails with the download all the same', async () =>
    withTempDir(async (tmp) => {
      const named = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        await expect(downloadVSCode(async () => {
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

describe('src/test/runTest.ts', () => {
  it('downloads under that deadline and hands runTests the executable, so that runTests downloads nothing itself', () => {
    // runTests downloads VS Code when it is given no executable, and has no deadline for that.
    const source = readFileSync(resolve(root, 'src', 'test', 'runTest.ts'), 'utf8');
    expect(source).toMatch(/^ {8}const vscodeExecutablePath = await downloadVSCode\(\(\) => downloadAndUnzipVSCode\(options\)\);$/m);
    expect(source).toMatch(/^ {8}await interruptWhenSignalled\(process, interruptRun, \(\) => runTests\(\{ \.\.\.options, vscodeExecutablePath \}\)\);$/m);
  });

  // BACKLOG P2-36. The one spec of the window with a folder open runs only in the launcher's second launch: were that launch
  // dropped, the spec would never run and `npm run test:ext` would stay green. So the statements that start it are read here
  it('starts the same VS Code a second time, with a folder open, after the first run passed', () => {
    const source = readFileSync(resolve(root, 'src', 'test', 'runTest.ts'), 'utf8');
    expect(source).toMatch(/^ {8}await interruptWhenSignalled\(process, interruptRun, \(\) => runTests\(\{ \.\.\.options, vscodeExecutablePath \}\)\);\n {8}await runInFolder\(\{ \.\.\.options, vscodeExecutablePath \}\);$/m);
    expect(source).toMatch(/^ {12}launchArgs: \[folder, `--user-data-dir=\$\{userDataDir\}`\],$/m);
    // And the suite's entry runs the spec when the launcher names the folder. That it runs that spec alone is not read here:
    // the rest of the suite in that window would fail newFile.test.ts, whose specs assert that no folder is open
    const index = readFileSync(resolve(root, 'src', 'test', 'suite', 'index.ts'), 'utf8');
    expect(index).toMatch(/^ {4}if \(process\.env\[workspaceFolderEnv\] !== undefined\) \{\n {8}mocha\.addFile\(path\.resolve\(__dirname, 'workspaceFolder\.test\.js'\)\);$/m);
  });
});
