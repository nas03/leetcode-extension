/**
 * Extension test launcher. Runs in plain Node (NOT inside VS Code), so it must
 * never import 'vscode'. Invoked by `npm run test:ext` as `node ./out/test/runTest.js`.
 *
 * runTests() downloads a VS Code build into ./.vscode-test on first use, launches an
 * Extension Development Host with this extension loaded, and runs the suite found at
 * extensionTestsPath. It resolves 0 on success and REJECTS with TestRunFailedError
 * when VS Code exits non-zero (a failing or crashing test).
 */
import * as crypto from 'crypto';
import * as os from 'os';
import * as path from 'path';
import { runTests } from '@vscode/test-electron';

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
        // runs in different worktrees from sharing a profile.
        const projectId = crypto.createHash('sha1').update(extensionDevelopmentPath).digest('hex').slice(0, 8);
        const userDataDir = path.join(os.tmpdir(), `vscode-test-${projectId}`);

        // No `version` is passed on purpose: @vscode/test-electron picks the newest
        // stable VS Code that satisfies engines.vscode in package.json (^1.74.0),
        // i.e. the latest stable release. Pin with `version: '1.74.0'` to test the floor.
        await runTests({
            extensionDevelopmentPath,
            extensionTestsPath,
            launchArgs: [`--user-data-dir=${userDataDir}`],
        });
        process.exit(0);
    } catch (err) {
        console.error('[test:ext] Extension test run FAILED:', err);
        process.exit(1);
    }
}

void main();
