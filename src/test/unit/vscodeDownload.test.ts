import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { describe, expect, it, vi } from 'vitest';
import { downloadDeadlineMs, downloadVSCode } from '../vscodeDownload';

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
    expect(source).toMatch(/^ {8}await runTests\(\{ \.\.\.options, vscodeExecutablePath \}\);$/m);
  });

  // BACKLOG P2-36. The one spec of the window with a folder open runs only in the launcher's second launch: were that launch
  // dropped, the spec would never run and `npm run test:ext` would stay green. So the statements that start it are read here
  it('starts the same VS Code a second time, with a folder open, after the first run passed', () => {
    const source = readFileSync(resolve(root, 'src', 'test', 'runTest.ts'), 'utf8');
    expect(source).toMatch(/^ {8}await runTests\(\{ \.\.\.options, vscodeExecutablePath \}\);\n {8}await runInFolder\(\{ \.\.\.options, vscodeExecutablePath \}\);$/m);
    expect(source).toMatch(/^ {12}launchArgs: \[folder, `--user-data-dir=\$\{userDataDir\}`\],$/m);
    // And the suite's entry runs the spec when the launcher names the folder. That it runs that spec alone is not read here:
    // the rest of the suite in that window would fail newFile.test.ts, whose specs assert that no folder is open
    const index = readFileSync(resolve(root, 'src', 'test', 'suite', 'index.ts'), 'utf8');
    expect(index).toMatch(/^ {4}if \(process\.env\[workspaceFolderEnv\] !== undefined\) \{\n {8}mocha\.addFile\(path\.resolve\(__dirname, 'workspaceFolder\.test\.js'\)\);$/m);
  });
});
