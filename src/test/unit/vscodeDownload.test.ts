import { spawn, spawnSync } from 'child_process';
import { EventEmitter } from 'events';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { createRequire } from 'module';
import { tmpdir } from 'os';
import { basename, dirname, join, resolve, sep } from 'path';
import type { ProgressReport } from '@vscode/test-electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadDeadlineMs, downloadVSCode, endAsInterrupted, endingSignals, underDeadline } from '../vscodeDownload';
import type { DownloadWhere } from '../vscodeDownload';

/**
 * The deadline on the download of VS Code behind `npm run test:ext` (INFRA-18). `src/test/runTest.ts` starts VS Code as
 * soon as it is loaded, so what it does to the download is in `src/test/vscodeDownload.ts`, pure, and is tried here. The
 * launcher itself is read as text, for the statements that hand the download to that module. The first group tries the
 * deadline, the signals and the staged archive (`underDeadline`); the second the rule of the cache around it (INFRA-20a);
 * the third where the library stages its archive and what a run that is gone leaves (INFRA-20b).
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

// An archive as @vscode/test-electron stages one while it downloads a zip off Windows: by this name.
const archive = (dir: string, name = 'vscode-test-1.zip') => join(dir, name);

// Where the library stages it while a call of the helper's runs: the folder `os.tmpdir()` names then, which the helper makes the
// temporary folder of the run's own (INFRA-20b). A download that stages one here does to the folders what the library does.
const libraryArchive = (): string => archive(tmpdir());

// @vscode/test-electron's module of the download: where alone it is written what the library stages while it downloads (INFRA-38).
const librarySource = () => readFileSync(resolve(root, 'node_modules', '@vscode', 'test-electron', 'out', 'download.js'), 'utf8');

/** The name the library gives the archive it stages, as its own module spells it, with its milliseconds fixed. */
function stagedArchiveName(): string {
  const template = /`(vscode-test-\$\{Date\.now\(\)\}\.zip)`/.exec(librarySource())?.[1]; // inside the library's backticks
  expect(template, 'the name @vscode/test-electron gives the archive it stages, as its out/download.js spells it').toBeDefined();
  return template?.replace('${Date.now()}', '1') ?? '';
}

/** The message `underDeadline` fails with when `download` has not finished 100 ms after it began. */
function failureMessage(download: () => Promise<string>, tmp: string): Promise<string> {
  return underDeadline(download, { tmp, deadline: 100 }).then(() => '', (error: Error) => error.message);
}

describe('the download of VS Code behind npm run test:ext (src/test/vscodeDownload.ts)', () => {
  // Each download stands in for @vscode/test-electron's and does to the folders what that does: it stages its archive where `os.tmpdir()`
  // points while it runs (`staged`). `tmp` stands for the temporary folder the runs share. The deadline is the spec's: the launcher's is ten
  // minutes. It is given no cache: what the rule of the cache adds is the next group's.

  it('gives the executable path of a download that finishes in time', async () =>
    withTempDir(async (tmp) => {
      const executable = await underDeadline(async () => {
        writeFileSync(libraryArchive(), 'the archive, staged while it comes');
        return '/cache/vscode-darwin-arm64-1.148.0/Visual Studio Code.app';
      }, { tmp });
      expect(executable).toBe('/cache/vscode-darwin-arm64-1.148.0/Visual Studio Code.app');
      // After a download that finished nothing of the run is in the folder the runs share: the library removes its archive itself, and
      // the temporary folder of the run's own it was staged in goes with it (INFRA-20b).
      expect(readdirSync(tmp)).toEqual([]);
    }));

  it('fails after the stated time when the download has not finished, saying so, and removes the archive it staged and nothing else', async () =>
    withTempDir(async (tmp) => {
      writeFileSync(archive(tmp, 'vscode-test-0.zip'), 'an archive a run that was killed left');
      writeFileSync(join(tmp, 'vscode-test-abc'), 'a profile of the extension tests, no archive');
      const started = Date.now();
      const run = underDeadline(async () => {
        writeFileSync(libraryArchive(), 'half the archive');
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

  // INFRA-20c. CLAUDE.md and the README say "ten minutes" of the probe too. Until INFRA-20c the probe had a copy of this helper with
  // a constant of its own, held to `downloadDeadlineMs` here; it now requires this module compiled and names no time: where none is
  // given, the deadline is this constant's, and the message of it names this file. What the probe hands the module, and that its run
  // fails at this time, is `src/test/unit/keybindingProbe.test.ts`'s to hold.
  it('is the keybinding probe\'s download: the probe takes this module compiled, from out/test/vscodeDownload.js, and states no time of its own', () => {
    const probe = readFileSync(resolve(root, 'scripts', 'test', 'keybinding.test.js'), 'utf8');
    expect(probe).not.toMatch(/DOWNLOAD_DEADLINE/);
    expect(probe).toMatch(/^ {2}const compiled = path\.join\(repo, 'out', 'test', 'vscodeDownload\.js'\);$/m);
    expect(probe).toMatch(/^ {2}return downloadHelper\(repo\)\.downloadVSCode\(download, \{ cache: path\.join\(repo, '\.vscode-test'\), tmp, deadline, signals, end: \(\) => \{\} \}\);$/m);
    // And it is compiled — `npm run check` compiles before it tests —: this module's deadline and signals are the compiled module's,
    // which the probe loads by default.
    const file = resolve(root, 'out', 'test', 'vscodeDownload.js');
    expect(existsSync(file), `${file} is missing: run npm run compile first`).toBe(true);
    const compiled = createRequire(join(__dirname, 'vscodeDownload.test.ts'))(file) as { downloadDeadlineMs: number; endingSignals: readonly string[] };
    expect(compiled.downloadDeadlineMs).toBe(downloadDeadlineMs);
    expect([...compiled.endingSignals]).toEqual([...endingSignals]);
  });

  it('removes the archive of a download that fails by itself too, and is that failure which is thrown', async () =>
    withTempDir(async (tmp) => {
      const shared = tmpdir();
      const run = underDeadline(async () => {
        writeFileSync(libraryArchive(), 'half the archive');
        throw new Error('Failed to download and unzip VS Code 1.148.0');
      }, { tmp });
      await expect(run).rejects.toThrow('Failed to download and unzip VS Code 1.148.0');
      expect(readdirSync(tmp)).toEqual([]);
      expect(tmpdir(), 'TMPDIR what it was').toBe(shared);
    }));

  // INFRA-38. What becomes of the archive is @vscode/test-electron's doing, and the message says it for each of its ways, as the
  // last spec here reads them in the library's own out/download.js: a zip off Windows is staged in a temporary folder of the run's own
  // (INFRA-20b), and is removed with it; a .tar.gz — streamed into tar as it comes — and a zip on Windows — read into memory — are never
  // staged, and the folder is removed empty. Each download here does to the folders what the library does. The message's sentences are
  // pinned as written, platforms named: a message reworded turns its spec red, and the sentence here is changed with it.
  it('says that the archive is removed with the temporary folder of the run\'s own where the library stages one — a zip off Windows, under the name the library gives it — and removes both', async () =>
    withTempDir(async (tmp) => {
      const shared = tmpdir();
      const message = await failureMessage(async () => {
        // By the name the library gives it, read from its own module before the download begins.
        writeFileSync(archive(tmpdir(), stagedArchiveName()), 'half the archive');
        return new Promise<never>(() => {});
      }, tmp);
      expect(message).toContain('Where the library stages the archive — a zip, on macOS —, it is in a temporary folder of this run\'s own, which is removed whole with it;');
      // And what else the deadline removes: the folder under the cache that the library extracts into (`downloadVSCode`), and what is left of it.
      expect(message).toContain('The folder of the run\'s own under .vscode-test that the library was extracting into is removed; where the library is still writing into it, that can fail — it is named —, the writing goes on until it ends, and the next run removes what is left.');
      expect(readdirSync(tmp)).toEqual([]);
      expect(tmpdir(), 'TMPDIR what it was').toBe(shared);
    }));

  it('says that none is staged where the library streams a .tar.gz into tar, or reads a zip into memory', async () =>
    withTempDir(async (tmp) => {
      const shared = tmpdir();
      // As the library streams a .tar.gz, this writes nothing: tar fills a folder of the cache.
      const message = await failureMessage(async () => new Promise<never>(() => {}), tmp);
      expect(message).toContain('where it streams a .tar.gz into tar, on Linux, or reads a zip into memory, on Windows, it stages none, and that folder is removed empty.');
      expect(readdirSync(tmp)).toEqual([]); // the stand-in staged nothing, as the library stages nothing, and the empty folder is gone
      expect(tmpdir(), 'TMPDIR what it was').toBe(shared);
    }));

  // INFRA-38. Read in @vscode/test-electron itself: the transpiled text of 3.1.0's out/download.js, the only place where it is written
  // what the library stages. Red after a bump of the library means read its unzipVSCode again — a library that stages elsewhere leaves the
  // archive in the folder the runs share, where nothing of it looks (INFRA-20b), and one that stages under another name changes the
  // message of the deadline — the launcher's, and the probe's since its download is this module's (INFRA-20c). The library gets no rule in
  // `.github/dependabot.yml`: this red is the signal to read the library again, not to pin it (INFRA-116).
  it('reads in the library where an archive is staged: a zip off Windows, under the name that is removed; a .tar.gz is piped into tar', () => {
    const library = librarySource();
    // Two ways with an archive, told by its name: a zip, and everything else — the .tar.gz of a Linux build.
    expect(library).toMatch(/const isZip = fileName\?\.endsWith\('zip'\) \?\? url\.endsWith\('\.zip'\);/);
    expect(library).toMatch(/format: isZip \? 'zip' : 'tgz'/);
    // The staged file is where `os.tmpdir()` points — which `TMPDIR` turns to a folder of the run's own for the call (INFRA-20b) —, by
    // the name `stagedArchiveName` reads.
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
    it(`removes the archive it staged when ${signal} comes during the download, and then ends`, async () =>
      withTempDir(async (tmp) => {
        writeFileSync(archive(tmp, 'vscode-test-0.zip'), 'an archive a run that was killed left');
        const shared = tmpdir();
        const signals = new EventEmitter();
        const ended: { signal: string; left: string[]; tmpdir: string }[] = [];
        const end = (by: NodeJS.Signals) => ended.push({ signal: by, left: readdirSync(tmp).sort(), tmpdir: tmpdir() });
        let staged!: () => void;
        const arrived = new Promise<void>((resolve) => (staged = resolve));
        void underDeadline(async () => {
          writeFileSync(libraryArchive(), 'half the archive');
          staged();
          return new Promise<never>(() => {});
        }, { tmp, signals, end });
        await arrived;
        expect(signals.listenerCount(signal), 'a listener while it downloads').toBe(1);
        signals.emit(signal);
        // Removed before the end — the archive with the temporary folder of the run's own it was staged in (INFRA-20b) —, and only
        // the archive of this download; its listeners are gone before it ends — by default with status 1 (INFRA-161).
        expect(ended).toEqual([{ signal, left: ['vscode-test-0.zip'], tmpdir: shared }]);
        for (const each of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
          expect(signals.listenerCount(each), each).toBe(0);
        }
      }));
  }

  it('leaves no listener behind once the download is over, finished or failed: a signal after it is not its business', async () =>
    withTempDir(async (tmp) => {
      const signals = new EventEmitter();
      const end = vi.fn();
      await underDeadline(async () => 'the executable', { tmp, signals, end });
      await expect(underDeadline(async () => {
        throw new Error('Failed to download');
      }, { tmp, signals, end })).rejects.toThrow('Failed to download');
      for (const each of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
        expect(signals.listenerCount(each), each).toBe(0);
      }
      expect(end).not.toHaveBeenCalled();
    }));

  // INFRA-161, a human's decision of 2026-12-04: an interrupt ends the launcher with 1 in a launch — SIGINT through the library's handler,
  // SIGTERM and SIGHUP through `interruptWhenSignalled` —, and so in the download, once what it staged is removed: one status for a shell.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    it(`ends the process by default with status 1 when ${signal} comes, as an interrupt of a launch ends it, once its folder is gone and its listeners are off (INFRA-161)`, async () =>
      withTempDir(async (tmp) => {
        const signals = new EventEmitter();
        const shared = tmpdir();
        const seen: { status: unknown; left: string[]; listeners: number; tmpdir: string }[] = [];
        const kill = vi.spyOn(process, 'kill').mockImplementation(() => true);
        const exit = vi.spyOn(process, 'exit').mockImplementation(((status?: number) => {
          seen.push({ status, left: readdirSync(tmp), listeners: endingSignals.reduce((n, each) => n + signals.listenerCount(each), 0), tmpdir: tmpdir() });
        }) as never);
        try {
          let staged!: () => void;
          const arrived = new Promise<void>((resolve) => (staged = resolve));
          void underDeadline(async () => {
            writeFileSync(libraryArchive(), 'half the archive');
            staged();
            return new Promise<never>(() => {});
          }, { tmp, signals });
          await arrived;
          signals.emit(signal);
          expect(seen).toEqual([{ status: 1, left: [], listeners: 0, tmpdir: shared }]);
          // No signal sent again: its own status (128 + its number) would be a shell's `$?` for the download alone.
          expect(kill).not.toHaveBeenCalled();
        } finally {
          kill.mockRestore();
          exit.mockRestore();
        }
      }));
  }

  it('ends with status 1 and sends no signal', () => {
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => true);
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    try {
      endAsInterrupted();
      expect(exit.mock.calls).toEqual([[1]]);
      expect(kill).not.toHaveBeenCalled();
    } finally {
      kill.mockRestore();
      exit.mockRestore();
    }
  });

  // Permissions hold nobody back as root, and on Windows they do not stop a folder from being removed.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('names the temporary folder of the run\'s own it cannot remove, and fails with the download all the same', async () =>
    withTempDir(async (tmp) => {
      const named = vi.spyOn(console, 'error').mockImplementation(() => {});
      let own = '';
      try {
        await expect(underDeadline(async () => {
          writeFileSync(libraryArchive(), 'half the archive');
          own = tmpdir();
          chmodSync(tmp, 0o500); // as if the folder were held: nothing inside `tmp` can be removed from it any more
          return new Promise<never>(() => {});
        }, { tmp, deadline: 100 })).rejects.toThrow('the download of VS Code did not finish within 100 ms');
        // The archive in it went; the folder itself could not leave the folder the runs share. Named once: it is the folder that is removed, not the archive apart.
        expect(named).toHaveBeenCalledTimes(1);
        expect(named).toHaveBeenCalledWith(`left ${own}: remove it by hand`);
        expect(readdirSync(own)).toEqual([]);
      } finally {
        named.mockRestore();
        chmodSync(tmp, 0o700);
      }
    }));
});

// INFRA-20a. The rule of the cache, tried without a VS Code: each download here stands in for @vscode/test-electron's and does what that
// does to the cache path it is given, as its out/download.js has it — the last spec reads it there. The lanes share `.vscode-test`, and the
// library removes the folder of an install at the start of every attempt and marks it complete when its own ends: two runs that download
// one build into the one folder each remove what the other wrote.
describe('a download goes into a folder of the run\'s own and is moved into place once it is complete (INFRA-20a)', () => {
  const install = 'vscode-testplatform-1.148.0'; // as the library names the folder of an install: vscode-<platform>-<version>
  const mark = join(install, 'is-complete');
  const executable = (folder: string): string => join(folder, install, 'Visual Studio Code.app', 'Contents', 'MacOS', 'Code');

  // The launcher gives no temporary folder, and the helper's own is the machine's: each download here would stage in it, and sweep it
  // (INFRA-20b). For this group the machine's is a folder of the spec's own — `os.tmpdir()` reads `TMPDIR` —, gone after each spec.
  let machine: string;
  let had: string | undefined;
  beforeEach(() => {
    had = process.env.TMPDIR;
    machine = mkdtempSync(join(tmpdir(), 'vscode-download-'));
    process.env.TMPDIR = machine;
  });
  afterEach(() => {
    if (had === undefined) {
      delete process.env.TMPDIR;
    } else {
      process.env.TMPDIR = had;
    }
    rmSync(machine, { recursive: true, force: true });
  });

  /** An install complete in `folder`, as the library leaves one; `code` is what its executable holds. */
  function held(folder: string, code = 'the executable'): void {
    const file = executable(folder);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, code);
    writeFileSync(join(folder, mark), '');
  }

  /** A report of the library's, by the name of its stage: the values of its enum are strings. */
  const report = (stage: string, fields: object = {}): ProgressReport => ({ stage, ...fields }) as ProgressReport;

  interface Library {
    /** What the library does from asking for the archive's location to having the install; asked for nothing, it has it at once. */
    downloading?: (where: DownloadWhere) => void | Promise<void>;
    /** A library that names no version first: it reports nothing, and downloads into the cache path it is given. */
    silent?: boolean;
  }

  /**
   * @vscode/test-electron's `download`, as the helper hands it a cache path: the version it resolved is reported first; an install complete
   * there is its answer; else the archive's location is asked for — where a reporter can stop it —, then `downloading`, and an install
   * complete is left there, its mark written last.
   */
  function library({ downloading, silent }: Library = {}): (where: DownloadWhere) => Promise<string> {
    return async (where) => {
      const say = silent ? () => {} : (event: ProgressReport) => where.reporter?.report(event);
      say(report('resolvedVersion', { version: '1.148.0' }));
      if (!existsSync(join(where.cachePath, mark))) {
        say(report('resolvingCDNLocation', { url: 'https://update.code.visualstudio.com/1.148.0/darwin/stable' }));
        await downloading?.(where);
        held(where.cachePath);
      }
      return executable(where.cachePath);
    };
  }

  it('hands the library the cache itself only where the cache holds the install complete, and that answer is the library\'s own', async () =>
    withTempDir(async (cache) => {
      held(cache);
      const download = vi.fn(library());
      expect(await downloadVSCode(download, { cache })).toBe(executable(cache));
      // Asked twice: once for the version it resolved, stopped by a reporter of the helper's; then as before, to answer.
      expect(download.mock.calls.map(([where]) => where.cachePath)).toEqual([cache, cache]);
      expect(download.mock.calls[0]?.[0].reporter).toBeDefined();
      expect(download.mock.calls[1]?.[0].reporter).toBeUndefined();
      expect(readdirSync(cache)).toEqual([install]);
    }));

  it('stops the library at the version it resolved, gives it a folder of the run\'s own under the cache, and moves the install into place', async () =>
    withTempDir(async (cache) => {
      const download = vi.fn(library());
      expect(await downloadVSCode(download, { cache })).toBe(executable(cache));
      const given = download.mock.calls.map(([where]) => where.cachePath);
      expect(given).toHaveLength(2);
      expect(given[0]).toBe(cache);
      // Under the cache — one volume, which the rename needs —, gone once the install is out of it, and named with the run's pid, by
      // which the next run removes it where this one is gone before the end (INFRA-20b).
      expect(dirname(given[1] ?? '')).toBe(cache);
      expect(basename(given[1] ?? '').startsWith(`download-${process.pid}-`)).toBe(true);
      expect(existsSync(given[1] ?? '')).toBe(false);
      expect(readdirSync(cache)).toEqual([install]);
      expect(readdirSync(join(cache, install)).sort()).toEqual(['Visual Studio Code.app', 'is-complete']);
    }));

  it('makes the cache folder where there is none, as the first download on a fresh checkout needs', async () =>
    withTempDir(async (tmp) => {
      const cache = join(tmp, '.vscode-test');
      expect(await downloadVSCode(library(), { cache })).toBe(executable(cache));
      expect(readdirSync(cache)).toEqual([install]);
    }));

  it('two runs started together against an empty folder end with one complete install, and neither fails', async () =>
    withTempDir(async (cache) => {
      let arrived = 0;
      let both!: () => void;
      const downloading = new Promise<void>((resolve) => (both = resolve));
      // Each download waits until both are downloading, as two runs that began together are.
      const run = library({ downloading: () => {
        arrived += 1;
        if (arrived === 2) {
          both();
        }
        return downloading;
      } });
      const answers = await Promise.all([downloadVSCode(run, { cache }), downloadVSCode(run, { cache })]);
      expect(answers).toEqual([executable(cache), executable(cache)]);
      expect(readdirSync(cache)).toEqual([install]);
      expect(existsSync(join(cache, mark))).toBe(true);
    }));

  it('keeps another run\'s install found in place complete, and removes its own with its folder', async () =>
    withTempDir(async (cache) => {
      const download = vi.fn(library({ downloading: () => held(cache, 'another run\'s executable') }));
      expect(await downloadVSCode(download, { cache })).toBe(executable(cache));
      expect(readFileSync(executable(cache), 'utf8')).toBe('another run\'s executable');
      expect(readdirSync(cache)).toEqual([install]);
      expect(readdirSync(join(cache, install)).sort()).toEqual(['Visual Studio Code.app', 'is-complete']);
    }));

  it('removes a folder of that version in the cache that holds no mark before the install is moved into place', async () =>
    withTempDir(async (cache) => {
      // Left by the code before INFRA-20a, which extracted into the cache: half an install, which no run can use.
      mkdirSync(join(cache, install, 'Visual Studio Code.app'), { recursive: true });
      writeFileSync(join(cache, install, 'Visual Studio Code.app', 'half'), '');
      expect(await downloadVSCode(library(), { cache })).toBe(executable(cache));
      expect(readdirSync(join(cache, install, 'Visual Studio Code.app'))).toEqual(['Contents']);
      expect(existsSync(join(cache, mark))).toBe(true);
    }));

  it('removes the folder of the run\'s own when the call did not finish past the deadline: nothing of it stays under the cache', async () =>
    withTempDir(async (cache) => {
      const run = downloadVSCode(library({ downloading: (where) => {
        expect(dirname(where.cachePath)).toBe(cache);
        writeFileSync(join(where.cachePath, 'half the install'), '');
        return new Promise<never>(() => {}); // one that keeps coming slowly, or an extraction that hangs
      } }), { cache, deadline: 100 });
      await expect(run).rejects.toThrow('the download of VS Code did not finish within 100 ms');
      expect(readdirSync(cache)).toEqual([]);
    }));

  it('removes it when the call fails by itself too, and is that failure which is thrown', async () =>
    withTempDir(async (cache) => {
      const run = downloadVSCode(library({ downloading: (where) => {
        writeFileSync(join(where.cachePath, 'half the install'), '');
        throw new Error('Failed to download and unzip VS Code 1.148.0');
      } }), { cache });
      await expect(run).rejects.toThrow('Failed to download and unzip VS Code 1.148.0');
      expect(readdirSync(cache)).toEqual([]);
    }));

  it('removes it, before the process ends, when a signal comes during the download', async () => {
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
      await withTempDir(async (cache) => {
        const signals = new EventEmitter();
        let staged!: () => void;
        const arrived = new Promise<void>((resolve) => (staged = resolve));
        void downloadVSCode(library({ downloading: (where) => {
          writeFileSync(join(where.cachePath, 'half the install'), '');
          staged();
          return new Promise<never>(() => {});
        } }), { cache, signals, end: () => {} });
        await arrived;
        signals.emit(signal);
        expect(readdirSync(cache), signal).toEqual([]);
      });
    }
  });

  // The cache is a folder of the temporary one's own: an answer from outside names `..` for the library's folder, and were it not refused,
  // that is what would be removed in its place — here the temporary folder, nowhere more.
  it('refuses an answer outside the folder it gave the library, and removes that folder', async () =>
    withTempDir(async (tmp) => {
      const cache = join(tmp, 'cache');
      const run = downloadVSCode(async (where) => {
        where.reporter?.report(report('resolvedVersion', { version: '1.148.0' }));
        return executable('/elsewhere');
      }, { cache });
      await expect(run).rejects.toThrow(`${executable('/elsewhere')} is not in the folder this run gave @vscode/test-electron`);
      expect(readdirSync(cache)).toEqual([]);
    }));

  // The answer naming the folder the run gave would have the install's folder be the cache itself, and that is removed in its place.
  it('refuses the folder it gave as the answer, and the cache keeps what it holds', async () =>
    withTempDir(async (cache) => {
      writeFileSync(join(cache, 'kept'), "a file of the cache's");
      const run = downloadVSCode(async (where) => {
        where.reporter?.report(report('resolvedVersion', { version: '1.148.0' }));
        return where.cachePath;
      }, { cache });
      await expect(run).rejects.toThrow('is not in the folder this run gave @vscode/test-electron');
      expect(readdirSync(cache)).toEqual(['kept']);
    }));

  // An install is known by the library's name for it, vscode-<platform>-<version>, and by its mark: a folder that ends in the version
  // and holds the mark but is not so named is no install of it, and the cache is not handed over on its account.
  it('ignores a folder that ends in the version and holds the library\'s mark but is not named as the library names an install', async () =>
    withTempDir(async (cache) => {
      mkdirSync(join(cache, 'old-testplatform-1.148.0'));
      writeFileSync(join(cache, 'old-testplatform-1.148.0', 'is-complete'), '');
      const download = vi.fn(library());
      expect(await downloadVSCode(download, { cache })).toBe(executable(cache));
      // Asked for a folder of the run's own, as where nothing is held: under the cache, and gone once the install is out of it.
      expect(dirname(download.mock.calls[1]?.[0].cachePath ?? '')).toBe(cache);
      expect(readdirSync(cache).sort()).toEqual(['old-testplatform-1.148.0', install]);
    }));

  // What the library's unzip does when the run ends inside its extraction: it goes on writing into the folder of the run's own while
  // that is removed, and the removal fails. [executed 2026-12-03, macOS, a stand-in for it: rmSync fails ENOTEMPTY]
  // Permissions hold nobody back as root, and on Windows they do not stop a folder from being removed.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('names the folder of the run\'s own it cannot remove, and fails with the deadline all the same', async () =>
    withTempDir(async (cache) => {
      const named = vi.spyOn(console, 'error').mockImplementation(() => {});
      let own = '';
      try {
        const run = downloadVSCode(library({ downloading: (where) => {
          own = where.cachePath;
          chmodSync(cache, 0o500); // as if the folder were held: the cache lets nothing be removed from it any more
          return new Promise<never>(() => {});
        } }), { cache, deadline: 100 });
        await expect(run).rejects.toThrow('the download of VS Code did not finish within 100 ms');
        expect(named).toHaveBeenCalledWith(`left ${own}: remove it by hand`);
      } finally {
        named.mockRestore();
        chmodSync(cache, 0o700);
      }
    }));

  it('takes what the library leaves in the cache as the answer where it names no version first, as before INFRA-20a', async () =>
    withTempDir(async (cache) => {
      const download = vi.fn(library({ silent: true }));
      expect(await downloadVSCode(download, { cache })).toBe(executable(cache));
      expect(download).toHaveBeenCalledTimes(1);
      expect(readdirSync(cache)).toEqual([install]);
    }));

  it('throws the failure of the library\'s own while it resolves the version, and leaves nothing', async () =>
    withTempDir(async (cache) => {
      const download = vi.fn(async (): Promise<string> => {
        throw new Error('getaddrinfo ENOTFOUND update.code.visualstudio.com');
      });
      const run = downloadVSCode(download, { cache });
      await expect(run).rejects.toThrow('getaddrinfo ENOTFOUND update.code.visualstudio.com');
      // Asked once: a failure of its own is not tried again by asking for the download.
      expect(download).toHaveBeenCalledTimes(1);
      expect(readdirSync(cache)).toEqual([]);
    }));

  // Read in @vscode/test-electron itself: the rule stands on what its out/download.js does. Red after a bump of the library means read
  // its `download` again.
  it('reads in the library what the rule stands on', () => {
    const source = librarySource();
    // In `download` the first report names the version, once it is resolved: before it nothing is reported, removed or downloaded.
    const body = source.slice(source.indexOf('async function download(options = {}) {'));
    const resolved = body.indexOf('reporter.report({ stage: progress_js_1.ProgressReportStage.ResolvedVersion, version: version.toString() });');
    expect(resolved).toBeGreaterThan(0);
    expect(body.slice(0, resolved)).not.toMatch(/\.report\(|rm\(|downloadVSCodeArchive\(|unzipVSCode\(/);
    // Nor does what `download` asks for the version before that report: its own functions, from the first to the archive's.
    const resolving = source.slice(source.indexOf('async function fetchTargetStableVersion('), source.indexOf('function getFilename('));
    expect(resolving.length).toBeGreaterThan(1000);
    expect(resolving).not.toMatch(/\.report\(|rm\(|downloadVSCodeArchive\(|unzipVSCode\(/);
    const progress = readFileSync(resolve(root, 'node_modules', '@vscode', 'test-electron', 'out', 'progress.js'), 'utf8');
    expect(progress).toMatch(/ProgressReportStage\["ResolvedVersion"\] = "resolvedVersion";/);
    // Then the folder of the install is looked at: one that holds the library's mark is answered, by the stable road.
    expect(body.slice(resolved)).toMatch(/^reporter\.report\(\{ stage: progress_js_1\.ProgressReportStage\.ResolvedVersion, version: version\.toString\(\) \}\);\n {4}const downloadedPath = path\.resolve\(cachePath, makeDownloadDirName\(platform, version\)\);\n {4}if \(fs\.existsSync\(path\.join\(downloadedPath, COMPLETE_FILE_NAME\)\)\) \{/);
    expect(source).toMatch(/const COMPLETE_FILE_NAME = 'is-complete';/);
    // The mark is written once the library's own extraction ended, and a folder is removed before each download into it: one without
    // the mark no run can use.
    expect(source).toMatch(/await unzipVSCode\(reporter, downloadedPath, platform, download\);\n {12}await fs\.promises\.writeFile\(path\.join\(downloadedPath, COMPLETE_FILE_NAME\), ''\);/);
    expect(source).toMatch(/await fs\.promises\.rm\(downloadedPath, \{ recursive: true, force: true \}\);\n {12}const download = await downloadVSCodeArchive\(\{/);
    // The folder is named by platform and version — by `version.id` —, and the executable is resolved under it. The version the rule
    // is told is `Version.toString()`: the same string for a released version, whereupon the folder of a held install is found.
    expect(source).toMatch(/const makeDownloadDirName = \(platform, version\) => `vscode-\$\{platform\}-\$\{version\.id\}`;/);
    const util = readFileSync(resolve(root, 'node_modules', '@vscode', 'test-electron', 'out', 'util.js'), 'utf8');
    expect(util).toMatch(/toString\(\) \{\n {8}return this\.id \+ \(this\.isReleased \? '' : UNRELEASED_SUFFIX\);\n {4}\}/);
    expect(util).toMatch(/function downloadDirToExecutablePath\(dir, platform\) \{/);
    for (const branch of [/return path\.resolve\(dir, 'Code\.exe'\);/, /return resolveDarwinAppExecutable\(path\.resolve\(dir, 'Visual Studio Code\.app'\)\);/, /return path\.resolve\(dir, 'code'\);/]) {
      expect(util).toMatch(branch);
    }
  });
});

// INFRA-20b. Where the library stages its archive, and what a run that is gone leaves: tried without a VS Code. The library stages its
// archive where `os.tmpdir()` points — the temporary folder the runs share —, and names it by the time of its making alone. The sweep of
// INFRA-18, every archive that appeared in that folder since the call began, met another run's in progress ever since INFRA-20a lets two
// runs download together: it removed it, and that run's unzip failed. And a run killed with SIGKILL, or one whose last removal failed,
// leaves its folders under the cache and under the temporary folder: each is named with the run's pid, by which the next run removes them.
describe('the library stages its archive in a temporary folder of the run\'s own, and what a run that is gone left is removed by the next run (INFRA-20b)', () => {
  // The name of the folder of the run's own, as the helper gives it: the claim the sweep stands on [executed 2026-12-03, Node v24.18.0,
  // macOS: `mkdtemp` ends it with six letters and digits].
  const ownName = /^download-(\d+)-[A-Za-z0-9]{6}$/;

  /** The pid of a child that has ended: that of a run that is gone. */
  function gone(): number {
    const child = spawnSync(process.execPath, ['-e', '']);
    expect(child.status).toBe(0);
    expect(child.pid).toBeDefined();
    return child.pid ?? 0;
  }

  /** A folder of a run's own with half an install in it, as a run that is gone left it. */
  function left(...path: string[]): string {
    mkdirSync(join(...path, 'half'), { recursive: true });
    writeFileSync(join(...path, 'half', 'install'), '');
    return join(...path);
  }

  /**
   * The folder the library stages in while the call runs, as it reads it: `os.tmpdir()`. On Windows that reads `TEMP`, then `TMP`, never
   * `TMPDIR` (INFRA-195; CI run 47090259084: the machine's own temporary folder came back), and the library stages no file there — a zip it
   * reads into memory (INFRA-38) —: there the folder the helper names in `TMPDIR` is read instead, so that what can hold does — the folder
   * of the run's own made under `tmp`, named with the pid, and removed —, and that the library stages in it is held on macOS and Linux alone.
   */
  const stagedIn = (): string => (process.platform === 'win32' ? process.env.TMPDIR ?? '' : tmpdir());

  /** Puts `TMPDIR` back as `had`: unset where it was not set. */
  function putBack(had: string | undefined): void {
    if (had === undefined) {
      delete process.env.TMPDIR;
    } else {
      process.env.TMPDIR = had;
    }
  }

  // What the rule stands on, read of Node itself: `os.tmpdir()` is not a value held from its first call. On Windows it reads TEMP.
  it.skipIf(process.platform === 'win32')('stands on os.tmpdir() reading TMPDIR at each call', async () =>
    withTempDir(async (dir) => {
      const had = process.env.TMPDIR;
      try {
        delete process.env.TMPDIR;
        const before = tmpdir();
        process.env.TMPDIR = join(dir, 'one');
        expect(tmpdir()).toBe(join(dir, 'one'));
        process.env.TMPDIR = join(dir, 'two');
        expect(tmpdir()).toBe(join(dir, 'two'));
        delete process.env.TMPDIR;
        expect(tmpdir()).toBe(before);
      } finally {
        putBack(had);
      }
    }));

  it('the library stages its archive in a temporary folder of the run\'s own while the call runs — under the folder the runs share, named with the run\'s pid —, gone with the archive once the call is over', async () =>
    withTempDir(async (tmp) => {
      const shared = tmpdir();
      let own = '';
      const executable = await underDeadline(async () => {
        own = stagedIn(); // read as the library reads it when it stages
        writeFileSync(archive(own), 'the archive, staged while it comes');
        return '/cache/vscode-darwin-arm64-1.148.0/Visual Studio Code.app';
      }, { tmp });
      expect(executable).toBe('/cache/vscode-darwin-arm64-1.148.0/Visual Studio Code.app');
      // Not the folder the runs share: a folder of the run's own under it.
      expect(dirname(own)).toBe(tmp);
      expect(own.startsWith(join(tmp, `download-${process.pid}-`))).toBe(true);
      expect(ownName.test(basename(own))).toBe(true);
      // Gone with what was in it, and `TMPDIR` what it was.
      expect(existsSync(own)).toBe(false);
      expect(tmpdir()).toBe(shared);
      expect(readdirSync(tmp)).toEqual([]);
    }));

  it('leaves another run\'s archive in the folder the runs share alone, and removes its own with its folder, when the call does not finish', async () =>
    withTempDir(async (tmp) => {
      const other = archive(tmp, 'vscode-test-1700000000000.zip');
      const shared = tmpdir();
      let own = '';
      const run = underDeadline(async () => {
        own = stagedIn();
        writeFileSync(archive(own), 'half the archive');
        // Another run stages its archive in the folder the runs share while this one downloads: it appeared since this call began —
        // the archive the sweep of INFRA-18 met.
        writeFileSync(other, "another run's archive, half of it");
        return new Promise<never>(() => {}); // one that keeps coming slowly, or an extraction that hangs
      }, { tmp, deadline: 100 });
      await expect(run).rejects.toThrow('the download of VS Code did not finish within 100 ms');
      expect(readFileSync(other, 'utf8')).toBe("another run's archive, half of it");
      expect(existsSync(own)).toBe(false);
      expect(readdirSync(tmp)).toEqual(['vscode-test-1700000000000.zip']);
      expect(tmpdir(), 'TMPDIR what it was').toBe(shared);
    }));

  it('leaves TMPDIR as it found it — as it was written, and unset where it was not set —, the archive staged in a folder of the run\'s own either way', async () =>
    withTempDir(async (tmp) => {
      const had = process.env.TMPDIR;
      try {
        // As Linux's runner leaves it, and as a shell hands it over — with a trailing slash, which `os.tmpdir()` drops.
        for (const asFound of [undefined, `${tmpdir()}${sep}`] as const) {
          putBack(asFound);
          const before = tmpdir();
          let own = '';
          await underDeadline(async () => {
            own = stagedIn();
            return 'the executable';
          }, { tmp });
          expect(dirname(own), String(asFound)).toBe(tmp);
          expect(process.env.TMPDIR).toBe(asFound);
          expect(tmpdir()).toBe(before);
        }
        expect(readdirSync(tmp)).toEqual([]);
      } finally {
        putBack(had);
      }
    }));

  it('puts TMPDIR back only where it still names the folder of the run\'s own: what another set it to during the call stands', async () =>
    withTempDir(async (tmp) => {
      const had = process.env.TMPDIR;
      try {
        const elsewhere = join(tmp, 'elsewhere');
        mkdirSync(elsewhere);
        await underDeadline(async () => {
          process.env.TMPDIR = elsewhere; // as another might, while the call runs
          return 'the executable';
        }, { tmp });
        expect(process.env.TMPDIR).toBe(elsewhere);
        // The folder of the run's own went all the same.
        expect(readdirSync(tmp)).toEqual(['elsewhere']);
      } finally {
        putBack(had);
      }
    }));

  // Two calls of one process are two runs started together, as the spec of INFRA-20a tries them: the launcher makes one. The second
  // stages in the first one's folder; neither may leave `TMPDIR` naming a folder that is gone, whichever ends first.
  it('two calls of one process, whichever ends first: both stage in the first one\'s folder, and TMPDIR is what it was when both are over', async () =>
    withTempDir(async (tmp) => {
      const had = process.env.TMPDIR;
      try {
        const shared = tmpdir();
        for (const firstEndsFirst of [true, false]) {
          const own: string[] = [];
          const call = (wait: Promise<void>): Promise<string> => underDeadline(async () => {
            own.push(stagedIn());
            await wait;
            return 'the executable';
          }, { tmp });
          let release!: () => void;
          const gate = new Promise<void>((resolve) => (release = resolve));
          const starts = firstEndsFirst ? [call(Promise.resolve()), call(gate)] : [call(gate), call(Promise.resolve())];
          // The one that ends first waits for nothing.
          expect(await starts[firstEndsFirst ? 0 : 1]).toBe('the executable');
          release();
          expect(await Promise.all(starts)).toEqual(['the executable', 'the executable']);
          expect(own).toHaveLength(2);
          expect(own[1]).toBe(own[0]);
          expect(dirname(own[0])).toBe(tmp);
          expect(existsSync(own[0])).toBe(false);
          expect(process.env.TMPDIR).toBe(had);
          expect(tmpdir()).toBe(shared);
          expect(readdirSync(tmp)).toEqual([]);
        }
      } finally {
        putBack(had);
      }
    }));

  it('removes the folders of a run that is gone from the cache and from the folder the runs share, and keeps those of a run that lives and what is not so named', async () =>
    withTempDir(async (tmp) => {
      const cache = join(tmp, 'cache');
      mkdirSync(cache);
      const living = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)']);
      try {
        // After the other process started, so that the number is neither its nor — no process being started until the call — one taken again.
        const dead = String(gone());
        const ofGone = [left(cache, `download-${dead}-AbC123`), left(tmp, `download-${dead}-Zy9876`)];
        // A run that lives: this one — a call removes nothing of its own while it runs —, and another process's.
        const alivePid = String(living.pid);
        const ofLiving = [left(cache, `download-${process.pid}-AbC123`), left(tmp, `download-${process.pid}-Zy9876`), left(cache, `download-${alivePid}-AbC123`)];
        // And one that is there and not this one's to signal: the system's first process, where there is one — Windows has none.
        const notOurs = process.platform === 'win32' ? [] : [left(cache, 'download-1-AbC123')];
        // Not the name of the folder of a run, whatever number is in it: another's folders stay.
        const ofOthers = [left(tmp, `download-${dead}-AbC12`), left(tmp, `download-${dead}-AbC1234`), left(tmp, `downloads-${dead}-AbC123`), left(tmp, `download-${dead}_AbC123`)];
        const kept = archive(tmp, 'vscode-test-1700000000000.zip');
        writeFileSync(kept, "an archive in the folder the runs share, no folder of a run's");
        const download = vi.fn(async (): Promise<string> => '/cache/vscode-testplatform-1.148.0/Code'); // names no version first: its answer stands, and nothing is downloaded
        expect(await downloadVSCode(download, { cache, tmp })).toBe('/cache/vscode-testplatform-1.148.0/Code');
        for (const folder of ofGone) {
          expect(existsSync(folder), folder).toBe(false);
        }
        for (const folder of [...ofLiving, ...notOurs, ...ofOthers]) {
          expect(existsSync(join(folder, 'half', 'install')), folder).toBe(true);
        }
        expect(existsSync(kept)).toBe(true);
      } finally {
        living.kill();
      }
    }));

  // Permissions hold nobody back as root, and on Windows they do not stop a folder from being removed.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('names a folder of a run that is gone it cannot remove, downloads all the same, and removes it on the next call', async () =>
    withTempDir(async (tmp) => {
      const named = vi.spyOn(console, 'error').mockImplementation(() => {});
      const folder = left(tmp, `download-${gone()}-AbC123`);
      const held = join(folder, 'half');
      const cache = join(tmp, 'cache');
      const download = vi.fn(async (): Promise<string> => '/cache/vscode-testplatform-1.148.0/Code');
      try {
        chmodSync(held, 0o500); // as if the install were held: nothing inside that folder can be removed any more
        expect(await downloadVSCode(download, { cache, tmp })).toBe('/cache/vscode-testplatform-1.148.0/Code');
        expect(named).toHaveBeenCalledTimes(1);
        expect(named).toHaveBeenCalledWith(`left ${folder}: remove it by hand`);
        expect(existsSync(join(held, 'install'))).toBe(true);
        // What is left stays for the next run, which tries again.
        chmodSync(held, 0o700);
        expect(await downloadVSCode(download, { cache, tmp })).toBe('/cache/vscode-testplatform-1.148.0/Code');
        expect(existsSync(folder)).toBe(false);
        expect(named).toHaveBeenCalledTimes(1);
      } finally {
        named.mockRestore();
        if (existsSync(held)) {
          chmodSync(held, 0o700);
        }
      }
    }));
});

describe('src/test/runTest.ts', () => {
  it('downloads under that deadline and hands runTests the executable, so that runTests downloads nothing itself', () => {
    // runTests downloads VS Code when it is given no executable, and has no deadline for that.
    const source = readFileSync(resolve(root, 'src', 'test', 'runTest.ts'), 'utf8');
    expect(source).toMatch(/^ {8}const vscodeExecutablePath = await downloadVSCode\(\(where\) => downloadAndUnzipVSCode\(\{ \.\.\.options, \.\.\.where \}\), \{ cache \}\);$/m);
    // And it names the cache — the library's own is the working directory's, not the repository's —, where the keybinding probe keeps its build too.
    expect(source).toMatch(/^ {8}const cache = path\.join\(extensionDevelopmentPath, '\.vscode-test'\);$/m);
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
