/**
 * Extension test launcher. Runs in plain Node (NOT inside VS Code), so it must
 * never import 'vscode'. Invoked by `npm run test:ext` as `node ./out/test/runTest.js`, and by
 * `npm run test:ext:floor` with `--floor`.
 *
 * runTests() runs the suite found at extensionTestsPath in an Extension Development Host with this extension
 * loaded. It resolves 0 on success and REJECTS with TestRunFailedError when VS Code exits non-zero (a failing or
 * crashing test). The VS Code build is downloaded into ./.vscode-test on first use, under a deadline of its own
 * (src/test/vscodeDownload.ts).
 */
import { mkdtempSync, readFileSync, realpathSync } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { downloadAndUnzipVSCode, runTests, TestOptions } from '@vscode/test-electron';
import { expectedVersionEnv, profileDir, vscodeVersion, workspaceFolderEnv } from './vscodeVersion';
import { downloadVSCode } from './vscodeDownload';
import { endRunWhenOutputFails, interruptRun, interruptWhenSignalled, removedOnExit } from './brokenOutput';

async function main(): Promise<void> {
    // A run piped into `head` loses its output: that is an interrupt, which ends the VS Code it started (INFRA-10).
    endRunWhenOutputFails([process.stdout, process.stderr], interruptRun);
    try {
        // __dirname = <repo>/out/test  ->  repo root is two levels up.
        const extensionDevelopmentPath = path.resolve(__dirname, '..', '..');
        // Directory containing the compiled suite entry (out/test/suite/index.js),
        // which must export `run(): Promise<void>`.
        const extensionTestsPath = path.resolve(__dirname, 'suite');

        // macOS rejects Unix-socket paths >= 103 chars (VS Code creates
        // <user-data-dir>/<tag>-main.sock). @vscode/test-electron defaults the
        // user-data-dir to <cwd>/.vscode-test/user-data, which is too long inside a
        // Claude Code worktree (.claude/worktrees/<id>/) and VS Code dies with
        // "listen EINVAL". Point it at a short, per-project directory under the
        // system temp dir instead. Passing --user-data-dir also keeps the test host
        // isolated from the user's real profile; the short hash keeps concurrent
        // runs in different worktrees from sharing a profile — and runs of different VS Code versions
        // (src/test/vscodeVersion.ts).
        // By default no `version` is passed, on purpose: @vscode/test-electron picks the newest
        // stable VS Code that satisfies engines.vscode in package.json (^1.74.0),
        // i.e. the latest stable release. With `--floor` it is the oldest version that range
        // admits, read from package.json.
        const version = vscodeVersion(
            process.argv,
            JSON.parse(readFileSync(path.resolve(extensionDevelopmentPath, 'package.json'), 'utf8')),
        );
        const userDataDir = profileDir(os.tmpdir(), extensionDevelopmentPath, version);
        console.log(`[test:ext] VS Code ${version ?? 'newest stable release'}, profile ${userDataDir}`);

        const options: TestOptions = {
            extensionDevelopmentPath,
            extensionTestsPath,
            version,
            // The suite refuses to pass on another VS Code version than the one asked for.
            extensionTestsEnv: version === undefined ? undefined : { [expectedVersionEnv]: version },
            launchArgs: [`--user-data-dir=${userDataDir}`],
        };
        // runTests downloads VS Code itself when it is given no executable, with no deadline for that. The library keeps what it
        // downloads in ./.vscode-test of the working directory — the repository's root under npm; the cache is named for it, as the
        // keybinding probe names it —, and a download goes into a folder of this run's own there, moved into place once it is
        // complete (INFRA-20a).
        const cache = path.join(extensionDevelopmentPath, '.vscode-test');
        const vscodeExecutablePath = await downloadVSCode((where) => downloadAndUnzipVSCode({ ...options, ...where }), { cache });
        await interruptWhenSignalled(process, interruptRun, () => runTests({ ...options, vscodeExecutablePath }));
        await runInFolder({ ...options, vscodeExecutablePath });
        process.exit(0);
    } catch (err) {
        console.error('[test:ext] Extension test run FAILED:', err);
        process.exit(1);
    }
}

/**
 * The second launch (BACKLOG P2-36): the same VS Code with a folder open, for the one spec that needs one —
 * `src/test/suite/workspaceFolder.test.ts`, which the suite runs alone when `workspaceFolderEnv` names the folder. The window
 * of the first launch never gets a folder: one added while it runs is not told to the extension host reliably, and the
 * profile the runs share opens it again next time (P1-9d). So the folder is given at start-up, as a positional argument,
 * and the profile is a fresh one of this launch's own; both are temporary directories, removed when the launch is over.
 */
async function runInFolder(options: TestOptions & { vscodeExecutablePath: string }): Promise<void> {
    // Its real path: on macOS the temporary directory is reached through a symlink, and VS Code is handed the path it names
    const folder = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'leetcode-ws-')));
    // Short, under the system temp dir, as `profileDir` is: VS Code puts its sockets in it
    const userDataDir = mkdtempSync(path.join(os.tmpdir(), 'vscode-ws-'));
    // The library ends the launcher itself once it has handled a SIGINT and VS Code has closed with status 0 — a failed output is
    // such an interrupt (src/test/brokenOutput.ts), and so are a SIGTERM and a SIGHUP since INFRA-152 —, and the `finally` below does
    // not run then. Both are removed on its exit too.
    const removeBoth = removedOnExit([folder, userDataDir]);
    console.log(`[test:ext] the same VS Code with the folder ${folder} open, profile ${userDataDir}`);
    try {
        await interruptWhenSignalled(process, interruptRun, () => runTests({
            ...options,
            extensionTestsEnv: { ...options.extensionTestsEnv, [workspaceFolderEnv]: folder },
            launchArgs: [folder, `--user-data-dir=${userDataDir}`],
        }));
    } finally {
        removeBoth();
    }
}

void main();
