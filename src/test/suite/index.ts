/**
 * Test suite entry. Runs INSIDE the Extension Development Host, so importing 'vscode'
 * is allowed here (but not in runTest.ts). VS Code calls run() and exits non-zero if
 * the returned promise rejects.
 */
import * as path from 'path';
// Default import on purpose: this repo sets esModuleInterop, under which the VS Code
// sample's `import * as Mocha from 'mocha'` fails to compile (TS2351, "not constructable").
import Mocha from 'mocha';
import * as vscode from 'vscode';
import { expectedVersionEnv, workspaceFolderEnv } from '../vscodeVersion';

export function run(): Promise<void> {
    // `npm run test:ext:floor` names the version it asked for. The launcher only prints the version it resolved
    // and trusts a build it finds downloaded, so the run must not pass on another VS Code.
    const expected = process.env[expectedVersionEnv];
    if (expected !== undefined && vscode.version !== expected) {
        throw new Error(`These extension tests were asked for VS Code ${expected} and run on ${vscode.version}.`);
    }

    // Which VS Code, on which Node, runs the suite: `npm run test:ext:floor` is the only run on the oldest
    // VS Code the extension declares, and the runner must load on that Node (CLAUDE.md, Gotchas).
    console.log(`Extension tests on VS Code ${vscode.version} (${process.version}).`);

    // 10s per test: extension activation and opening documents can exceed Mocha's 2s default.
    // 'tdd' provides suite()/test()/setup()/teardown() (as in the official VS Code samples);
    // 'bdd' would only provide describe()/it() and suite() would be "not defined".
    const mocha = new Mocha({ ui: 'tdd', color: true, timeout: 10_000 });

    // Tests MUST be loaded through addFile(): Mocha installs describe()/it() on the
    // global object only while it loads a file. A bare `import './extension.test'`
    // would throw "describe is not defined". No `glob` dependency is needed while the
    // suite is small; add more entries here as test files are added.
    // The launcher's second launch, the window with a folder open, runs the one spec that needs it, and nothing else
    // (BACKLOG P2-36): the other specs assume a window without a folder.
    if (process.env[workspaceFolderEnv] !== undefined) {
        mocha.addFile(path.resolve(__dirname, 'workspaceFolder.test.js'));
        return runMocha(mocha);
    }
    mocha.addFile(path.resolve(__dirname, 'extension.test.js'));
    mocha.addFile(path.resolve(__dirname, 'fetchAndInsert.test.js'));
    mocha.addFile(path.resolve(__dirname, 'pickProblem.test.js'));
    mocha.addFile(path.resolve(__dirname, 'errorCause.test.js'));
    mocha.addFile(path.resolve(__dirname, 'daily.test.js'));
    mocha.addFile(path.resolve(__dirname, 'newFile.test.js'));
    mocha.addFile(path.resolve(__dirname, 'refreshList.test.js'));
    mocha.addFile(path.resolve(__dirname, 'problemList.test.js'));
    mocha.addFile(path.resolve(__dirname, 'problemLink.test.js'));
    mocha.addFile(path.resolve(__dirname, 'showHints.test.js'));
    mocha.addFile(path.resolve(__dirname, 'runExamples.test.js'));
    mocha.addFile(path.resolve(__dirname, 'debugExamples.test.js'));
    mocha.addFile(path.resolve(__dirname, 'defaultMessages.test.js'));
    mocha.addFile(path.resolve(__dirname, 'acceptance.test.js'));
    mocha.addFile(path.resolve(__dirname, 'suiteRun.test.js'));
    // Last, and to stay so: its specs focus the terminal's accessible buffer, which stays the active editor (BACKLOG P2-70b)
    mocha.addFile(path.resolve(__dirname, 'terminalBuffer.test.js'));

    return runMocha(mocha);
}

/** The message of a run in which the runner counted no test: red, for such a run proves nothing (BACKLOG P2-79). */
const noTestsMessage = 'No extension test ran: the runner counted no test.';

/**
 * Runs the files added to `mocha`; rejects when the runner counted no test, and when a test failed. The count is read from the runner
 * where a spec of the suite can hand it one that counts none (`src/test/suite/suiteRun.test.ts`): it is `runner.stats.tests`, which
 * mocha raises as each test ends (a pass, a failure or a pending one), and a runner that reports no stats reads as counting none.
 * Exported for that spec alone; VS Code calls `run()` (BACKLOG P2-79).
 */
export function runMocha(mocha: Mocha): Promise<void> {
    return new Promise<void>((resolve, reject) => {
        const runner = mocha.run((failures) => {
            if ((runner.stats?.tests ?? 0) === 0) {
                reject(new Error(noTestsMessage));
            } else if (failures > 0) {
                reject(new Error(`${failures} extension test(s) failed.`));
            } else {
                resolve();
            }
        });
    });
}
