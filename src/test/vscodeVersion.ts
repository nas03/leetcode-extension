/**
 * What `src/test/runTest.ts` decides before it starts VS Code: the version to run the extension tests on,
 * and the profile to give it. Pure, and in a module of its own, so that a unit test can call it: the
 * launcher starts VS Code as soon as it is loaded.
 */
import { createHash } from 'crypto';
import { join } from 'path';

/** The switch of `npm run test:ext:floor`. */
export const floorSwitch = '--floor';

/**
 * The environment variable through which `runTest.ts` tells the suite which VS Code version it asked for; the
 * suite fails a run on any other version (`src/test/suite/index.ts`). Unset for the newest stable release.
 */
export const expectedVersionEnv = 'LEETCODE_TEST_VSCODE_VERSION';

/**
 * The environment variable through which `runTest.ts` tells the suite of its second launch — the window with a folder open
 * (BACKLOG P2-36) — which folder that is. Set, the suite runs `workspaceFolder.test.js` alone (`src/test/suite/index.ts`);
 * unset in the first launch, which opens no folder.
 */
export const workspaceFolderEnv = 'LEETCODE_TEST_WORKSPACE_FOLDER';

/**
 * The `version` to hand to `runTests`. Without `--floor` in `argv` it is `undefined`: @vscode/test-electron
 * then picks the newest stable VS Code that satisfies engines.vscode, i.e. the latest release. With it, it is
 * the oldest version that range admits (`^1.74.0` and `~1.74.0` → `1.74.0`): the VS Code the extension
 * promises to run on. `npm run check` only compiles against that version's API; `npm run test:ext` runs
 * the newest one.
 *
 *
 * @throws when `--floor` is given and engines.vscode names no version (`floorOf`).
 */
export function vscodeVersion(
    argv: readonly string[],
    manifest: { engines?: { vscode?: unknown } },
): string | undefined {
    if (!argv.includes(floorSwitch)) {
        return undefined;
    }
    return floorOf(manifest.engines?.vscode);
}

/**
 * The oldest version `range` admits: `^1.74.0` and `~1.74.0` → `1.74.0`. One rule for the launcher and for
 * the manifest spec (`src/test/unit/manifest.test.ts`).
 *
 * @throws when the range names no such version. Falling back to the newest release would pass a run that was
 * asked for on the floor without running on it.
 */
export function floorOf(range: unknown): string {
    const floor = typeof range === 'string' ? /^[\^~](\d+\.\d+\.\d+)$/.exec(range)?.[1] : undefined;
    if (!floor) {
        throw new Error(
            `engines.vscode of package.json is ${JSON.stringify(range)}; only ^x.y.z and ~x.y.z name a floor`,
        );
    }
    return floor;
}

/**
 * The `--user-data-dir` to give VS Code: a short path under the system temp dir (macOS limits the length of
 * the socket paths VS Code creates in a profile). The checkout's profile for the newest release is shared
 * by every run of it; a named version gets one of its own, so that `npm run test:ext:floor` and
 * `npm run test:ext` write no profile the other reads, and an instance of one that is still running keeps
 * its lock out of the other's way. Same inputs, same path — as short for a named version as without one.
 */
export function profileDir(tmp: string, extensionPath: string, version?: string): string {
    const key = version === undefined ? extensionPath : `${extensionPath}\n${version}`;
    const id = createHash('sha1').update(key).digest('hex').slice(0, 8);
    return join(tmp, `vscode-test-${id}`);
}
