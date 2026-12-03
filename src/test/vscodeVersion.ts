/**
 * What `src/test/runTest.ts` decides before it starts VS Code: the version to run the extension tests on,
 * and the profile to give it; and the two versions CI's step outputs before it restores the VS Code build
 * (`src/test/ciVersions.ts`; BACKLOG INFRA-12a). Pure, and in a module of its own, so that a unit test can call it: the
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

/** A release as the update service lists one, and as @vscode/test-electron names the folder it unpacks one into: `x.y.z`, and nothing else. */
const release = /^\d+\.\d+\.\d+$/;

const isRelease = (entry: unknown): entry is string => typeof entry === 'string' && release.test(entry);

/** `value` as a message shows it: as JSON, cut to its first 80 characters — an error page is longer and says no more. */
const shown = (value: unknown): string => (JSON.stringify(value) ?? String(value)).slice(0, 80);

/**
 * Whether `range` — `^x.y.z` or `~x.y.z`, the two forms `floorOf` reads — admits the release `version`: one not below the
 * floor, of the major the range names and, under `~`, of its minor too. Semver's rule for the two — save for a major of 0,
 * where semver's caret keeps the minor and no VS Code range ever had it —, which is what @vscode/test-electron asks semver of
 * each stable release before it downloads `stable` (its out/download.js, `fetchTargetInferredVersion`).
 *
 * @throws when `range` names no version (`floorOf`).
 */
export function admits(range: unknown, version: string): boolean {
    const [floorMajor, floorMinor, floorPatch] = floorOf(range).split('.').map(Number);
    const [major, minor, patch] = version.split('.').map(Number);
    const below =
        major < floorMajor || (major === floorMajor && (minor < floorMinor || (minor === floorMinor && patch < floorPatch)));
    const ofTheMinor = typeof range === 'string' && range.startsWith('~') ? minor === floorMinor : true;
    return major === floorMajor && ofTheMinor && !below;
}

/**
 * The VS Code `stable` resolves to for an extension whose `engines.vscode` is `range`: the first release of `listed` — the
 * update service's stable releases, whose first the library takes for the newest — that the range admits, and the newest
 * listed when it admits none, as
 * @vscode/test-electron falls back to it with a warning. CI asks for the list before the download does, to key its cache on the
 * build (BACKLOG INFRA-12a; the step that asks is `src/test/ciVersions.ts`), so this is the library's rule as its module spells it. Asked of a list
 * that is not one, it refuses: a build named that is not the one the run downloads.
 *
 * @throws when `listed` is not a list, or its first entry is not a release (one after it that is not is passed over, as the library passes
 * it over), and when `range` names no version (`floorOf`).
 */
export function newestStable(listed: unknown, range: unknown): string {
    if (!Array.isArray(listed) || listed.length === 0) {
        throw new Error(`the update service answered ${shown(listed)}, not a list of the stable releases`);
    }
    // The first entry is the newest, which the library falls back on: it must be a release. An entry after it that is not one is passed
    // over, as the library's `semver.satisfies` answers false for it — the live list holds "0.10.6-release" at 367 [read in CI run
    // 47046266281, 2026-12-03], which refused every run up to then
    if (!isRelease(listed[0])) {
        throw new Error(`the update service's list of the stable releases holds ${shown(listed[0])} at 0: its newest entry is a release, x.y.z`);
    }
    const releases: string[] = listed.filter(isRelease);
    const admitted = releases.find((version) => admits(range, version));
    return admitted === undefined ? releases[0] : admitted;
}

/**
 * The argument by which CI's step is asked for the floor's build alone — `node out/test/ciVersions.js floor` —: the step of the job that
 * runs on the floor (`.github/workflows/ci.yml`, `npm run test:ext:floor`). Asked so, the step asks the update service nothing, whose
 * answer it ends the process for where it cannot read it: that job runs on a version `package.json` names, and @vscode/test-electron asks
 * the service nothing for a version it is named. A human's decision (BACKLOG INFRA-124).
 */
export const floorArgument = 'floor';

/**
 * The line CI's step outputs when it is asked for the floor alone (`stepAsk`): `floor=<version>`, the oldest version `range` admits — as
 * `ciVersionLines` writes it —, read without the update service's list.
 *
 * @throws when `range` names no version (`floorOf`).
 */
export function floorLine(range: unknown): string {
    return `floor=${floorOf(range)}`;
}

/**
 * What CI's step (`src/test/ciVersions.ts`) was asked for by its arguments: `argv` is all of `process.argv`, as a process is given it — the
 * executable and the script's name first, then what was typed after it. Nothing typed: both builds, the update service asked for the
 * stable release. `floor` (`floorArgument`): the floor's line alone, nothing asked.
 *
 * @throws when anything else is typed: a word the step does not know is read as neither — the lines name the build of a job's cache —, and
 * the step ends before it asks for anything.
 */
export function stepAsk(argv: readonly string[]): 'both' | 'floor' {
    const typed = argv.slice(2);
    if (typed.length === 0) {
        return 'both';
    }
    if (typed.length === 1 && typed[0] === floorArgument) {
        return 'floor';
    }
    throw new Error(`node out/test/ciVersions.js was given ${JSON.stringify(typed)}: nothing, for both builds, or floor, for the floor's alone`);
}

/**
 * What CI's step outputs before it restores the VS Code build (`src/test/ciVersions.ts`; BACKLOG INFRA-12a): `stable=<version>`
 * and `floor=<version>`, in that order — the two builds a run downloads —, both found before the step prints or writes either.
 *
 * @throws as `newestStable` and `floorOf`.
 */
export function ciVersionLines(listed: unknown, range: unknown): string[] {
    return [`stable=${newestStable(listed, range)}`, floorLine(range)];
}
