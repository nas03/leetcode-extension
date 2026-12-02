/**
 * The download of VS Code behind `npm run test:ext`, under a deadline. Pure (no `vscode`), and in a module of its own so
 * that a unit test can call it: `src/test/runTest.ts` starts VS Code as soon as it is loaded.
 */
import { readdirSync, rmSync } from 'fs';
import { tmpdir } from 'os';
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

/**
 * `download()` — @vscode/test-electron's `downloadAndUnzipVSCode` — under a deadline, which the library gives the call none
 * of as a whole. When the call did not finish — past the deadline, or by its own failure — the archive it staged in
 * `tmp` since it began is removed where the library stages one: a zip off Windows. Where it stages none — a .tar.gz streamed
 * into `tar`, a zip read into memory on Windows — there is nothing to remove, and the message says so (INFRA-38). A removal
 * that fails is named, and the download's error is thrown all the same.
 *
 * Past the deadline the call goes on in this process until it exits, which the launcher does once it has reported. Left to
 * it is a folder it was extracting into under `.vscode-test`. Another run may be extracting the same version into that
 * folder at the time — the lanes share `.vscode-test` — and what would be removed under that run it would go on marking
 * complete, with files missing. Without that mark, `is-complete`, the library never uses a folder, and it removes one
 * before it downloads into it again.
 */
export async function downloadVSCode(
    download: () => Promise<string>,
    { tmp = tmpdir(), deadline = downloadDeadlineMs }: { tmp?: string; deadline?: number } = {},
): Promise<string> {
    const before = names(tmp);
    try {
        return await within(
            deadline,
            `the download of VS Code did not finish within ${deadline} ms: it kept coming slowly, or its extraction hung — neither ends by itself in @vscode/test-electron. Where the library stages the archive in the temporary folder — a zip, on macOS — it is removed; where it streams a .tar.gz into tar, on Linux, or reads a zip into memory, on Windows, it staged none. A folder it was extracting into under .vscode-test stays until the next download removes it. Run again on a faster line, or raise downloadDeadlineMs in src/test/vscodeDownload.ts`,
            download(),
        );
    } catch (error) {
        for (const name of names(tmp)) {
            if (!before.includes(name) && stagedArchive.test(name)) {
                try {
                    rmSync(join(tmp, name), { force: true });
                } catch {
                    console.error(`left ${join(tmp, name)}: remove it by hand`);
                }
            }
        }
        throw error;
    }
}
