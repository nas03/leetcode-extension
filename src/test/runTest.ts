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
import { readFileSync } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { downloadAndUnzipVSCode, runTests, TestOptions } from '@vscode/test-electron';
import { expectedVersionEnv, profileDir, vscodeVersion } from './vscodeVersion';
import { downloadVSCode } from './vscodeDownload';

async function main(): Promise<void> {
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
        // runTests downloads VS Code itself when it is given no executable, with no deadline for that.
        const vscodeExecutablePath = await downloadVSCode(() => downloadAndUnzipVSCode(options));
        await runTests({ ...options, vscodeExecutablePath });
        process.exit(0);
    } catch (err) {
        console.error('[test:ext] Extension test run FAILED:', err);
        process.exit(1);
    }
}

void main();
