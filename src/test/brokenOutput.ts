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
 * Interrupts the run as Ctrl+C would. While runTests has VS Code running it listens for SIGINT [read: @vscode/test-electron
 * 2.x, `innerRunTests`]: its handler sends SIGINT to that VS Code, and once it has closed, the launcher exits with status 1. So
 * does the download's handler (`downloadVSCode`), which removes what it staged. With no listener no VS Code runs, and the
 * launcher exits with status 1 at once: nobody reads what it would print.
 */
export function interruptRun(): void {
    if (process.listenerCount('SIGINT') > 0) {
        process.emit('SIGINT', 'SIGINT');
    } else {
        process.exit(1);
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
