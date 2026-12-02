/**
 * What the launcher of the extension tests does when its own output fails (INFRA-10). Pure (no `vscode`), and in a module of
 * its own so that a unit test can call it: `src/test/runTest.ts` starts VS Code as soon as it is loaded.
 *
 * [executed 2026-11-29] `npm run test:ext:floor 2>&1 | head -24`: `head` exited first, and runTests' write of what VS Code
 * printed to the launcher's stdout failed with EPIPE. That error had no listener, so the launcher died of it, and its VS Code
 * stayed behind holding the profile's lock: the runs after it failed with "Running extension tests from the command line is
 * currently only supported if no other instance of Code is running".
 */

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
