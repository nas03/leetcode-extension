/**
 * Test suite entry. Runs INSIDE the Extension Development Host, so importing 'vscode'
 * is allowed here (but not in runTest.ts). VS Code calls run() and exits non-zero if
 * the returned promise rejects.
 */
import * as path from 'path';
// Default import on purpose: this repo sets esModuleInterop, under which the VS Code
// sample's `import * as Mocha from 'mocha'` fails to compile (TS2351, "not constructable").
import Mocha from 'mocha';

export function run(): Promise<void> {
    // 10s per test: extension activation and opening documents can exceed Mocha's 2s default.
    // 'tdd' provides suite()/test()/setup()/teardown() (as in the official VS Code samples);
    // 'bdd' would only provide describe()/it() and suite() would be "not defined".
    const mocha = new Mocha({ ui: 'tdd', color: true, timeout: 10_000 });

    // Tests MUST be loaded through addFile(): Mocha installs describe()/it() on the
    // global object only while it loads a file. A bare `import './extension.test'`
    // would throw "describe is not defined". No `glob` dependency is needed while the
    // suite is small; add more entries here as test files are added.
    mocha.addFile(path.resolve(__dirname, 'extension.test.js'));
    mocha.addFile(path.resolve(__dirname, 'fetchAndInsert.test.js'));
    mocha.addFile(path.resolve(__dirname, 'daily.test.js'));

    return new Promise<void>((resolve, reject) => {
        mocha.run((failures) => {
            if (failures > 0) {
                reject(new Error(`${failures} extension test(s) failed.`));
            } else {
                resolve();
            }
        });
    });
}
