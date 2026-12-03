/**
 * The download of VS Code behind `npm run test:ext`, under a deadline. Pure (no `vscode`), and in a module of its own so
 * that a unit test can call it: `src/test/runTest.ts` starts VS Code as soon as it is loaded.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync } from 'fs';
import { constants, tmpdir } from 'os';
import { isAbsolute, join, relative, sep } from 'path';
import type { ProgressReportStage, ProgressReporter } from '@vscode/test-electron';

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
 * into `tar`, a zip read into memory on Windows — there is nothing to remove, and the message says so (INFRA-38). The folders
 * of `unmarked` go with the archive. A removal that fails is named, and the download's error is thrown all the same.
 *
 * A signal of `endingSignals` while the call runs (INFRA-21) removes that archive too, and then `end`s the process as the
 * signal would have: by default its listeners are taken off and the signal is sent again, which no listener then holds.
 * The library's own cleanup does not run when the process ends so, and `runTests` installs its handlers for the test run
 * alone. Once the call is over the listeners are gone, finished or failed.
 *
 * Past the deadline the call goes on in this process until it exits, which the launcher does once it has reported. `downloadVSCode`
 * gives the library a folder of the run's own, so what is left to that call is written there — to a folder removed with the archive
 * (`unmarked`), or by a process on its way out. Where the library is still writing into a folder of `unmarked` when it is removed — its
 * unzip is a child, and goes on after the call —, the removal can fail: it is named. Before INFRA-20a what was left went into the cache's
 * own folder of the install, under `.vscode-test`, which another run could be extracting into at the time — the lanes share it — and
 * would go on marking complete, with files missing.
 */
export async function underDeadline(
    download: () => Promise<string>,
    {
        tmp = tmpdir(),
        deadline = downloadDeadlineMs,
        signals = process,
        end = endAsSignalled,
        unmarked = [],
    }: DeadlineOptions = {},
): Promise<string> {
    const before = names(tmp);
    // What the call left and no run uses: the archive it staged since it began, and the folders of `unmarked`, whole.
    const removeLeft = (): void => {
        for (const name of names(tmp)) {
            if (!before.includes(name) && stagedArchive.test(name)) {
                removed(join(tmp, name));
            }
        }
        for (const folder of unmarked) {
            removed(folder);
        }
    };
    const listeners = endingSignals.map((signal) => {
        const listener = (): void => {
            stopListening();
            removeLeft();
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
            `the download of VS Code did not finish within ${deadline} ms: it kept coming slowly, or its extraction hung — neither ends by itself in @vscode/test-electron. Where the library stages the archive in the temporary folder — a zip, on macOS — it is removed; where it streams a .tar.gz into tar, on Linux, or reads a zip into memory, on Windows, it staged none. The folder of the run's own under .vscode-test that the library was extracting into is removed; where the library is still writing into it, that can fail — it is named — and the writing goes on until it ends. Run again on a faster line, or raise downloadDeadlineMs in src/test/vscodeDownload.ts`,
            download(),
        );
    } catch (error) {
        removeLeft();
        throw error;
    } finally {
        stopListening();
    }
}

/** Options of `underDeadline`. */
export interface DeadlineOptions {
    tmp?: string;
    deadline?: number;
    signals?: SignalSource;
    end?: (signal: NodeJS.Signals) => void;
    /** Folders of the run's own in which nothing complete is while the call runs: removed with the archive when the call did not finish. */
    unmarked?: string[];
}

/** Removes `path` — a file, or a folder with all that is in it —, naming it when that fails: what is left is for a hand. */
function removed(path: string): void {
    try {
        rmSync(path, { recursive: true, force: true });
    } catch {
        console.error(`left ${path}: remove it by hand`);
    }
}

/** What `downloadVSCode` hands the library: where it keeps installs, and how it reports its progress — left out, the library reports its own way. */
export interface DownloadWhere {
    cachePath: string;
    reporter?: ProgressReporter;
}

/** Options of `downloadVSCode`: those of the deadline, and the cache. */
export type InstallOptions = Omit<DeadlineOptions, 'unmarked'> & {
    /** The folder the builds are kept in, `.vscode-test`, which the lanes share. */
    cache: string;
};

/** The stage @vscode/test-electron reports first, once it has resolved the version — its `ResolvedVersion` —, by the value of its enum: the module is loaded for its types alone. */
const resolvedStage = 'resolvedVersion' as ProgressReportStage.ResolvedVersion;

/** What ends the library's first call: thrown from its reporter at the first report, which names the version where that report is the resolved one. */
class Resolved extends Error {
    constructor(readonly version: string | undefined) {
        super('the version is resolved');
    }
}

/** The library's mark that an install is whole (`COMPLETE_FILE_NAME` in its out/download.js). */
const complete = 'is-complete';

/** Whether `folder` is an install the library holds complete. */
const holdsComplete = (folder: string): boolean => existsSync(join(folder, complete));

/** The reporter of the first call: it stops the library at its first report, before the library looks in the cache, removes anything or downloads. */
const stopping: ProgressReporter = {
    report(event) {
        throw new Resolved(event.stage === resolvedStage ? event.version : undefined);
    },
    error() {},
};

/**
 * The version `download` resolves, asked for before the library looks in the cache, removes anything or downloads: a reporter of this
 * module's throws at the library's first report, and the call ends there. A call that ends another way is that: the library's own failure is
 * thrown, and one that answers without naming the version — a library other than the one read — has installed into the cache itself, and its
 * answer stands, as before INFRA-20a.
 *
 * @returns the version named, or `undefined` where none was before the library was stopped.
 */
async function askedFor(download: (where: DownloadWhere) => Promise<string>, cache: string): Promise<{ version?: string; answer?: string }> {
    try {
        return { answer: await download({ cachePath: cache, reporter: stopping }) };
    } catch (error) {
        if (error instanceof Resolved) {
            return { version: error.version };
        }
        throw error;
    }
}

/**
 * The folder of the cache that holds an install of `version` complete, where it does: the library's folder for it, named by a platform and
 * the version — `vscode-<platform>-<version>` —, with the library's mark in it.
 */
function installHeld(cache: string, version: string): string | undefined {
    const suffix = `-${version}`;
    return names(cache).find((name) => name.startsWith('vscode-') && name.endsWith(suffix) && holdsComplete(join(cache, name)));
}

/**
 * The install the library answered with, in the folder of this run (`own`), put under the cache: by one rename, so that a run which finds
 * the folder there finds it whole. Its name is the library's. Found there complete already, it is another run's, moved first: that one is the
 * answer, and this run's goes with `own`. A folder of that name without the library's mark is one the code before INFRA-20a left,
 * extracting into the cache itself: removed first, as the library removes one before it downloads into it again.
 *
 * @returns the executable's path, where the cache holds it.
 * @throws when the library's answer is not in `own`, and when the rename fails with no complete install in its place.
 */
function intoPlace(answer: string, own: string, cache: string): string {
    // The executable lies under the folder of the install — on macOS three folders down, in the app —, and that folder is a direct child of
    // the folder the library was given: the first name of the answer's path from there.
    const inside = relative(own, answer);
    const [name, ...under] = inside.split(sep);
    if (name === undefined || name === '' || name === '..' || isAbsolute(inside)) {
        throw new Error(`${answer} is not in the folder this run gave @vscode/test-electron`);
    }
    const target = join(cache, name);
    // Without the library's mark, the folder is what the code before INFRA-20a left — half an install, which no run uses: the library
    // removes one before it downloads into it again.
    if (existsSync(target) && !holdsComplete(target)) {
        rmSync(target, { recursive: true, force: true });
    }
    try {
        renameSync(join(own, name), target);
    } catch (error) {
        // A folder is there, complete: another run's install, moved into place first. That one is the answer.
        if (!holdsComplete(target)) {
            throw error;
        }
    }
    return join(target, ...under);
}

/**
 * The download of VS Code for the launcher, kept in `cache`: `download` — @vscode/test-electron's `downloadAndUnzipVSCode` — is given a
 * cache path, and a reporter where it is to be stopped; all of it under a deadline (`underDeadline`).
 *
 * INFRA-20a. The library extracts into `cachePath/vscode-<platform>-<version>`, removes that folder at the start of every attempt and marks
 * it complete once its own extraction ended. Two runs that download one build into the one cache folder each remove what the other wrote,
 * and the first to finish marks the folder complete while the other is still extracting into it. So the library is asked first for the
 * version it resolved, and stopped there (`askedFor`); it is handed the cache itself only where the cache holds that install complete
 * (`installHeld`) — as the first call resolved it. On that call the library resolves the version anew — by the update service's answer,
 * kept from the first call or asked for again —, and the answer is its own. Else it downloads into a folder of this run's own under the
 * cache, and the install is moved into place from there by one rename (`intoPlace`): a run that finds the folder there finds it whole,
 * and one that finds another run's install there keeps that and loses its own. No run waits for another; runs that start together on
 * one build download it each.
 *
 * The folder of the run's own is removed when the call did not finish — past the deadline, by its own failure, on a signal —, with the
 * archive the library staged, and once the install has left it. Where the library was still writing into it — past the deadline the call
 * goes on, and the library's unzip is a child that a signal sent to the launcher alone does not end —, that removal can fail, and is
 * named (`underDeadline`).
 *
 * @returns the executable's path, in the cache.
 */
export async function downloadVSCode(
    download: (where: DownloadWhere) => Promise<string>,
    { cache, ...options }: InstallOptions,
): Promise<string> {
    const own: string[] = [];
    return underDeadline(() => install(download, cache, own), { ...options, unmarked: own });
}

/** `downloadVSCode`'s work under the deadline. `own` is given the folder of the run's own as soon as there is one, for `unmarked`. */
async function install(download: (where: DownloadWhere) => Promise<string>, cache: string, own: string[]): Promise<string> {
    const { version, answer } = await askedFor(download, cache);
    // Answered at the first call, or with the version named and an install of it held complete: as before INFRA-20a, in the cache itself.
    if (version === undefined || installHeld(cache, version) !== undefined) {
        return answer ?? download({ cachePath: cache });
    }
    mkdirSync(cache, { recursive: true });
    const folder = mkdtempSync(join(cache, `download-${process.pid}-`));
    own.push(folder);
    const executable = intoPlace(await download({ cachePath: folder }), folder, cache);
    removed(folder); // empty by now: the install has left it
    return executable;
}
