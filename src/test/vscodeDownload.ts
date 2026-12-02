/**
 * The download of VS Code behind `npm run test:ext`, under a deadline. Pure (no `vscode`), and in a module of its own so
 * that a unit test can call it: `src/test/runTest.ts` starts VS Code as soon as it is loaded.
 */
import { readdirSync, rmSync } from 'fs';
import { constants, tmpdir } from 'os';
import { join } from 'path';

/**
 * ms the download of VS Code may take, extracting included, before the run fails. @vscode/test-electron's own timeouts end
 * a request, and a pause between two bytes of a download, after 15 s, and a download that failed is tried twice more from
 * its start: a download that keeps coming slowly, or an extraction that hangs, has no end of its own. [executed
 * 2026-11-30, macOS] The newest release, 372 MB, came at about 10 MB/s on the line this was measured on: a line sixteen
 * times slower makes it still. The keybinding probe states the same time (`DOWNLOAD_DEADLINE` in
 * `scripts/test/keybinding.test.js`).
 */
export const downloadDeadlineMs = 600_000;

// What @vscode/test-electron names the archive it stages in the temporary folder while it downloads a zip off Windows. A .tar.gz it
// pipes into `tar` as it comes, and a zip on Windows it reads into memory: neither stages a file (its out/download.js; INFRA-38).
const stagedArchive = /^vscode-test-\d+\.zip$/;

/** `promise` as it settled, or a rejection with `message` when it has not settled after `ms`. What it does goes on: no call is ended. */
function within<T>(ms: number, message: string, promise: Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms);
    });
    return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/** The names in `dir`; none where it cannot be read. */
function names(dir: string): string[] {
    try {
        return readdirSync(dir);
    } catch {
        return [];
    }
}

/** The signals that end a run from outside: Ctrl+C, a kill, a closed terminal. */
export const endingSignals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

/** What `downloadVSCode` listens on for those signals: the process, or an emitter of a spec's own. */
export interface SignalSource {
    on(signal: NodeJS.Signals, listener: () => void): unknown;
    removeListener(signal: NodeJS.Signals, listener: () => void): unknown;
}

/**
 * Ends the process as `signal` would have: the signal sent again, which no listener holds once `downloadVSCode`'s are off.
 * Where it cannot be sent — on Windows libuv sends SIGINT and SIGTERM alone [read, not run], and SIGHUP comes when a console
 * is closed — the process exits with 128 + the signal's number, the status a shell reports for it.
 */
export function endAsSignalled(signal: NodeJS.Signals): void {
    try {
        process.kill(process.pid, signal);
    } catch {
        process.exit(128 + constants.signals[signal]);
    }
}

/**
 * `download()` — @vscode/test-electron's `downloadAndUnzipVSCode` — under a deadline, which the library gives the call none
 * of as a whole. When the call did not finish — past the deadline, or by its own failure — the archive it staged in
 * `tmp` since it began is removed where the library stages one: a zip off Windows. Where it stages none — a .tar.gz streamed
 * into `tar`, a zip read into memory on Windows — there is nothing to remove, and the message says so (INFRA-38). A removal
 * that fails is named, and the download's error is thrown all the same.
 *
 * A signal of `endingSignals` while the call runs (INFRA-21) removes that archive too, and then `end`s the process as the
 * signal would have: by default its listeners are taken off and the signal is sent again, which no listener then holds.
 * The library's own cleanup does not run when the process ends so, and `runTests` installs its handlers for the test run
 * alone. Once the call is over the listeners are gone, finished or failed.
 *
 * Past the deadline the call goes on in this process until it exits, which the launcher does once it has reported. Left to
 * it is a folder it was extracting into under `.vscode-test`. Another run may be extracting the same version into that
 * folder at the time — the lanes share `.vscode-test` — and what would be removed under that run it would go on marking
 * complete, with files missing. Without that mark, `is-complete`, the library never uses a folder, and it removes one
 * before it downloads into it again.
 */
export async function downloadVSCode(
    download: () => Promise<string>,
    {
        tmp = tmpdir(),
        deadline = downloadDeadlineMs,
        signals = process,
        end = endAsSignalled,
    }: { tmp?: string; deadline?: number; signals?: SignalSource; end?: (signal: NodeJS.Signals) => void } = {},
): Promise<string> {
    const before = names(tmp);
    const removeStaged = (): void => {
        for (const name of names(tmp)) {
            if (!before.includes(name) && stagedArchive.test(name)) {
                try {
                    rmSync(join(tmp, name), { force: true });
                } catch {
                    console.error(`left ${join(tmp, name)}: remove it by hand`);
                }
            }
        }
    };
    const listeners = endingSignals.map((signal) => {
        const listener = (): void => {
            stopListening();
            removeStaged();
            end(signal);
        };
        signals.on(signal, listener);
        return { signal, listener };
    });
    function stopListening(): void {
        for (const { signal, listener } of listeners) {
            signals.removeListener(signal, listener);
        }
    }
    try {
        return await within(
            deadline,
            `the download of VS Code did not finish within ${deadline} ms: it kept coming slowly, or its extraction hung — neither ends by itself in @vscode/test-electron. Where the library stages the archive in the temporary folder — a zip, on macOS — it is removed; where it streams a .tar.gz into tar, on Linux, or reads a zip into memory, on Windows, it staged none. A folder it was extracting into under .vscode-test stays until the next download removes it. Run again on a faster line, or raise downloadDeadlineMs in src/test/vscodeDownload.ts`,
            download(),
        );
    } catch (error) {
        removeStaged();
        throw error;
    } finally {
        stopListening();
    }
}
