/**
 * BACKLOG P2-79. The suite's own run: `runMocha` (./index) ends a run on the failures the runner reports, and on them alone a run in which
 * no test was counted is green — the suite's files emptied by a merge, their `suite` blocks lost —, for it reports none. Each spec hands
 * `runMocha` a runner of its own. Its tests are added to its root suite in code and none is loaded from a file: a file loaded through mocha
 * binds its interface's globals (`suite`, `test`, `setup`…) to that runner, and the suite's own are bound to the suite's. Its reporter keeps
 * what the default one keeps of a run and prints nothing: the default one would write the inner run's summary, and its failures, into
 * this run's output. Each inner run leaves the process as it found it (`runAndRelease`): a run binds two listeners to the process, for
 * what is uncaught and what is rejected with no handler, and a listener of a run that is over throws back what it is given, from inside
 * the process's own handler. The extension host of 1.148.0 wraps such a listener in one that swallows the throw; that of 1.74.0 wraps
 * none, and the process ends where nothing does [executed 2026-12-02 in a plain Node, v24.22.1, not in that host: a status of 7].
 * The last hook of this suite holds the process to what it held before its first spec.
 * BACKLOG INFRA-198: a file added to the runner that runs no test of its own while others ran is red too. Those specs hand `runMocha` files
 * of their own, written to a folder of the suite's under the temporary folder and loaded by mocha as the entry's are: under its default
 * interface, `bdd`, whose globals (`describe`, `it`) are none of the suite's (`tdd`: `suite`, `test`), each file of a name of its own, for
 * mocha loads a file through `require`. That the suite's own files are counted — the interface setting each test's `file` — is the suite's
 * own run, which names every file of the entry that ran no test.
 */
import * as assert from 'assert';
import * as fs from 'fs';
import Mocha from 'mocha';
import * as os from 'os';
import * as path from 'path';
import { removeFolder } from './everyOS';
import { runMocha, silentFilesMessage } from './index';

/** The message of a run in which the runner counted no test (CLAUDE.md, Testing), as a human reads it in a red run. */
const noTestsMessage = 'No extension test ran: the runner counted no test.';

/** What the default reporter keeps of a run, without its output. */
class Silent extends Mocha.reporters.Base {}

suite('the suite\'s run: green only when a test ran (P2-79)', () => {
    /** What the process's two lists of listeners numbered before the first spec of this suite: the same after the last. */
    const bound = { uncaught: -1, unhandled: -1 };

    /** A runner with `tests` on its root suite, and no other. */
    function runnerWith(...tests: Mocha.Test[]): Mocha {
        const mocha = new Mocha({ reporter: Silent });
        tests.forEach((test) => mocha.suite.addTest(test));
        return mocha;
    }

    /** Runs `mocha` through `runMocha`, then disposes it: what its run left bound to the process is unbound, however the run ended. */
    async function runAndRelease(mocha: Mocha): Promise<void> {
        const before = process.listeners('uncaughtException');
        try {
            await runMocha(mocha);
        } finally {
            mocha.dispose();
            // `dispose` hands its removal the listener unwrapped, and the host of 1.148.0 bound a wrapper for it: there it removes
            // nothing. What is bound now and was not before the run is removed here.
            process.listeners('uncaughtException').filter((listener) => !before.includes(listener))
                .forEach((listener) => process.removeListener('uncaughtException', listener));
        }
    }

    /** The folder of the files this suite hands its runners (INFRA-198), and how many it wrote: each file has a name of its own. */
    let folder = '';
    let written = 0;

    /** A runner of one file per text, each written to `folder` under a name of its own, as the entry adds its files; and their paths. */
    function runnerOfFiles(...texts: string[]): { mocha: Mocha; files: string[] } {
        const mocha = new Mocha({ reporter: Silent });
        const files = texts.map((text) => {
            written += 1;
            const file = path.join(folder, `file${written}.test.js`);
            fs.writeFileSync(file, text);
            mocha.addFile(file);
            return file;
        });
        return { mocha, files };
    }

    suiteSetup(() => {
        bound.uncaught = process.listenerCount('uncaughtException');
        bound.unhandled = process.listenerCount('unhandledRejection');
        folder = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-suite-run-'));
    });
    // The folder goes after the check of the process, so that a removal that fails cannot skip it.
    suiteTeardown(async () => {
        try {
            checkProcess();
        } finally {
            if (folder !== '') {
                await removeFolder(folder);
            }
        }
    });
    function checkProcess(): void {
        assert.deepStrictEqual(
            [process.listenerCount('uncaughtException'), process.listenerCount('unhandledRejection')],
            [bound.uncaught, bound.unhandled],
            'a run of this suite is over and still bound to the process',
        );
    }

    test('a run in which the runner counted no test rejects, and the message says so', async () => {
        await assert.rejects(runAndRelease(runnerWith()), { message: noTestsMessage });
    });

    test('a run of one passing test resolves: one is a run', async () => {
        await runAndRelease(runnerWith(new Mocha.Test('passes', () => undefined)));
    });

    test('a run of one pending test resolves: the runner counts a test that ended, whatever way it ended', async () => {
        await runAndRelease(runnerWith(new Mocha.Test('pending', function (this: Mocha.Context) { this.skip(); })));
    });

    test('a failed test ends the run with the count in its message', async () => {
        const failing = new Mocha.Test('fails', () => { throw new Error('the failure of a run of this spec'); });
        await assert.rejects(runAndRelease(runnerWith(failing)), { message: '1 extension test(s) failed.' });
    });

    test('a file of the run that ran no test while another did rejects the run, naming that file (INFRA-198)', async () => {
        const { mocha, files } = runnerOfFiles(
            'it(\'passes\', () => undefined);\n',
            'describe(\'its specs were lost\', () => undefined);\n',
        );
        await assert.rejects(runAndRelease(mocha), { message: silentFilesMessage([files[1]]) });
    });

    test('the message names each file that ran no test, by its base name', () => {
        assert.strictEqual(
            silentFilesMessage([path.join(folder, 'a.test.js'), path.join(folder, 'b.test.js')]),
            'No extension test ran from a.test.js, b.test.js, which the suite\'s entry names.',
        );
    });

    test('files that each ran a test resolve: the runner names the file of each test that ended (INFRA-198)', async () => {
        await runAndRelease(runnerOfFiles(
            'it(\'passes\', () => undefined);\n',
            'describe(\'a block\', () => { it(\'passes too\', () => undefined); });\n',
        ).mocha);
    });

    test('a file whose one test is pending ran a test: it is counted as the run counts it (INFRA-198)', async () => {
        await runAndRelease(runnerOfFiles(
            'it(\'passes\', () => undefined);\n',
            'it.skip(\'left out\', () => undefined);\n',
        ).mocha);
    });

    test('a failure and a file that ran no test are both said (INFRA-198)', async () => {
        const { mocha, files } = runnerOfFiles(
            'it(\'fails\', () => { throw new Error(\'the failure of a run of this spec\'); });\n',
            '// no spec\n',
        );
        await assert.rejects(runAndRelease(mocha), { message: `1 extension test(s) failed. ${silentFilesMessage([files[1]])}` });
    });
});
