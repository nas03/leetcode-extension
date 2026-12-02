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
 */
import * as assert from 'assert';
import Mocha from 'mocha';
import { runMocha } from './index';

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

    suiteSetup(() => {
        bound.uncaught = process.listenerCount('uncaughtException');
        bound.unhandled = process.listenerCount('unhandledRejection');
    });
    suiteTeardown(() => {
        assert.deepStrictEqual(
            [process.listenerCount('uncaughtException'), process.listenerCount('unhandledRejection')],
            [bound.uncaught, bound.unhandled],
            'a run of this suite is over and still bound to the process',
        );
    });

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
});
