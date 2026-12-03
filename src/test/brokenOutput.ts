/**
 * What the launcher of the extension tests does when its own output fails (INFRA-10), and what that leaves to do when the
 * library ends the launcher itself (INFRA-146). In a module of its own so that a unit test can call it: `src/test/runTest.ts`
 * starts VS Code as soon as it is loaded.
 *
 * [executed 2026-11-29] `npm run test:ext:floor 2>&1 | head -24`: `head` exited first, and runTests' write of what VS Code
 * printed to the launcher's stdout failed with EPIPE. That error had no listener, so the launcher died of it, and its VS Code
 * stayed behind holding the profile's lock: the runs after it failed with "Running extension tests from the command line is
 * currently only supported if no other instance of Code is running".
 *
 * `removedOnExit` (INFRA-146) is for what an interrupt leaves behind: the library then ends the launcher itself, past any `finally`. No
 * `vscode` here either, but the disk and the process: a spec runs the compiled module in a Node of its own.
 */
import { rmSync } from 'fs';
import { SignalSource } from './vscodeDownload';

/** What emits a failed write: `process.stdout`, `process.stderr`, or an emitter of a spec's own. */
export interface Output {
    on(event: 'error', listener: (error: Error) => void): unknown;
}

/**
 * Listens for an error of each of `streams`, which then no longer ends the process, and calls `interrupt` on the first one:
 * once, whichever stream fails and however many errors follow — every write after it fails too.
 */
export function endRunWhenOutputFails(streams: Output[], interrupt: () => void): void {
    let interrupted = false;
    for (const stream of streams) {
        stream.on('error', () => {
            if (!interrupted) {
                interrupted = true;
                interrupt();
            }
        });
    }
}

/**
 * ms the launcher gives VS Code to close after its interrupt, before it asks for the forceful close (INFRA-159): three times the
 * longest close measured on the first signal — [executed 2026-12-02, macOS, VS Code 1.149.0, seven runs: 1.1 to 1.6 s; 1.74.0, one
 * run: 1.0 s] INFRA-146 —, so that none only slower is cut short. A main process that does not take the signal holds the launcher
 * for ever: [executed 2026-12-03, macOS arm64, VS Code 1.149.0, the integrator's run, the record of INFRA-159] stopped, with the
 * launcher's output closed, it ran 90 s on, VS Code's eight processes with it. With the second signal: [executed the same day, a
 * throwaway around the library's own runTests, the real VS Code's main process stopped] the launcher ended 5.16 s after the
 * interrupt, with status 1, the tree of VS Code killed.
 */
export const forcefulCloseMs = 5_000;

/**
 * Interrupts the run as Ctrl+C would. While runTests has VS Code running it listens for SIGINT [read: @vscode/test-electron
 * 3.1.0, `innerRunTests`]: its handler sends SIGINT to that VS Code, and once it has closed, the launcher exits with status 1. So
 * does the download's handler (`downloadVSCode`), which removes what it staged. With no listener no VS Code runs, and the
 * launcher exits with status 1 at once: nobody reads what it would print.
 *
 * SIGINT is emitted again `againAfterMs` later where the launcher still runs then, VS Code not having closed (INFRA-159): a second
 * Ctrl+C, which the library's second handler answers by killing the tree of its VS Code, and the status is 1 as after the first;
 * where nothing listens by then, the launcher ends with status 1 as at the first. A launcher whose VS Code closed in time has
 * exited before — the library's `process.exit(1)` once it has handled a SIGINT and VS Code has closed —, and the timer keeps no
 * process up by itself. What it has to say goes to stderr: the failed stdout may be what brought the interrupt about. The time is
 * the launcher's where what is given is none — this is handed on as a callback, and a listener of a signal is called with the
 * signal's name, which is no number.
 */
export function interruptRun(againAfterMs = forcefulCloseMs): void {
    const after = againAfterMs > 0 ? againAfterMs : forcefulCloseMs;
    if (emitInterrupt()) {
        setTimeout(() => {
            console.error(`[test:ext] VS Code has not closed ${after} ms after the interrupt: SIGINT again, the forceful close`);
            emitInterrupt();
        }, after).unref();
    }
}

/** A SIGINT emitted in this process, as Ctrl+C reaches the library's handler; false where nothing listens, whereupon the launcher ends with status 1. */
function emitInterrupt(): boolean {
    if (process.listenerCount('SIGINT') === 0) {
        process.exit(1);
        return false;
    }
    process.emit('SIGINT', 'SIGINT');
    return true;
}

/**
 * `launch` — a `runTests` — with SIGTERM and SIGHUP answered as a failed output is: `interrupt` on each that comes while the launch is
 * pending, and on none once it has settled (INFRA-152). runTests listens for SIGINT alone [read: @vscode/test-electron 3.1.0,
 * `innerRunTests`], so a kill of the launcher or a closed terminal ended it by Node's default, with no `exit` for `removedOnExit` to hear:
 * [executed 2026-12-03, macOS arm64, VS Code 1.149.0, Node v24.22.3; a throwaway under vitest starting the launcher and sending the
 * signal to it once the second launch's suite had printed its line] SIGTERM ended the launcher in 0.1 s with the signal, and its folder
 * and its profile stayed; its VS Code, 9 processes, went on with no one reading it and was gone 4.5 s later. With this, each signal in
 * one run: `Closing VS Code gracefully`, VS Code's `Exit code: 0` after its suite passed, the launcher status 1 after 1.3 s, the folder
 * and the profile gone, and one helper process of that VS Code gone within 3.5 s. So `interrupt` is the launcher's `interruptRun`, and
 * what the library answers a SIGINT with follows: a second one is the forceful close, and the status is 1 (INFRA-10), not the signal's.
 * SIGINT is not among them: Ctrl+C reaches the library's handler itself, and emitted again one press would be the forceful close.
 * Listened for from before `launch` is called. The download needs none: `downloadVSCode` answers all three there itself (INFRA-21).
 */
export async function interruptWhenSignalled<T>(signals: SignalSource, interrupt: () => void, launch: () => Promise<T>): Promise<T> {
    const listeners = (['SIGTERM', 'SIGHUP'] as const).map((signal) => {
        const listener = (): void => interrupt();
        signals.on(signal, listener);
        return { signal, listener };
    });
    try {
        return await launch();
    } finally {
        for (const { signal, listener } of listeners) {
            signals.removeListener(signal, listener);
        }
    }
}

/**
 * Removes each of `paths` when the launcher exits, however it exits, and answers what removes them at once and unbinds the listener
 * (INFRA-146). runTests ends the launcher itself once it has handled a SIGINT and VS Code has closed with status 0 — `process.exit(1)`,
 * in @vscode/test-electron 3.1.0's `innerRunTests` —, and a `finally` around it does not run then: [executed 2026-12-02, macOS arm64,
 * VS Code 1.149.0] with the launcher's output failing once the second launch's suite had passed, that launch's folder (`leetcode-ws-*`)
 * and its profile (`vscode-ws-*`) stayed in the temporary folder. Node runs the listeners of `exit` in `process.exit()`: this still does.
 *
 * At exit each path is tried on its own and one that cannot go is named, for a throw there would come out of the library's
 * `process.exit`. What it answers removes first and unbinds after: should that removal fail, the listener stays for the exit that
 * follows.
 */
export function removedOnExit(paths: string[]): () => void {
    const remove = () => {
        for (const path of paths) {
            rmSync(path, { recursive: true, force: true });
        }
    };
    const onExit = () => {
        for (const path of paths) {
            try {
                rmSync(path, { recursive: true, force: true });
            } catch (error) {
                console.error(`[test:ext] left ${path} (${(error as Error).message}): remove it by hand`);
            }
        }
    };
    process.on('exit', onExit);
    return () => {
        remove();
        process.off('exit', onExit);
    };
}
