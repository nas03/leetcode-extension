/**
 * CI's step before it restores the VS Code build (`.github/workflows/ci.yml`; BACKLOG INFRA-12a, INFRA-12b): finds out which VS Code
 * the run will download, before anything downloads it. Invoked as `node out/test/ciVersions.js`, once `npm run compile` or
 * `npm run check` has built `out/` — with the argument `floor` for the floor's build alone. Runs in plain Node (NOT inside
 * VS Code), so it must never import 'vscode'.
 *
 * Prints `stable=<version>` — the newest stable release, which `npm run test:ext` and the keybinding probe download — and
 * `floor=<version>` — the oldest version `engines.vscode` admits, which `npm run test:ext:floor` runs —, and appends both to
 * the file the variable `GITHUB_OUTPUT` names, where a step's outputs come from on GitHub Actions: one `name=value` a line.
 *
 * Both are found before either is printed or written. An answer it cannot read — the service not reached, a status other than 200,
 * a body that is not a list of releases — ends the process with 1 and leaves no line: a run that cannot name the build it would
 * test on does not start its tests. That is INFRA-12b's decision, for a human to ratify; the library itself falls back to a build
 * it finds in its cache folder, and with nothing restored there is none. A file it cannot write to ends the process with 1 as
 * well, the two lines printed and the cause named.
 *
 * Asked for `floor` (`stepAsk`, `src/test/vscodeVersion.ts`) — the step of the job that runs on the floor —, the step outputs that
 * line alone, printed and appended, and asks the update service nothing (INFRA-124, a human's decision): that job's build is
 * `engines.vscode`'s, and an outage of the service, which fails the other jobs, does not fail it. Any other argument ends the
 * process with 1 before anything is asked.
 *
 * The rules are in modules of their own, for unit tests: this file asks the update service as soon as it is loaded, as
 * `src/test/runTest.ts` starts VS Code, and the unit spec loads it with `https` mocked.
 */
import { appendFileSync, readFileSync } from 'fs';
import * as path from 'path';
import { getJson, requestTimeoutMs, stableReleasesUrl } from './stableReleases';
import { ciVersionLines, floorLine, stepAsk } from './vscodeVersion';

async function main(): Promise<void> {
    // Read first: a word the step does not know ends it before anything is asked.
    const asked = stepAsk(process.argv);
    // __dirname = <repo>/out/test  ->  repo root is two levels up.
    const manifest = JSON.parse(readFileSync(path.resolve(__dirname, '..', '..', 'package.json'), 'utf8')) as {
        engines?: { vscode?: unknown };
    };
    // Both are found before either is printed or written: an answer refused leaves the file as it was, not with one version of two.
    // Asked for the floor alone, nothing is asked of the update service (INFRA-124).
    const lines =
        asked === 'floor'
            ? [floorLine(manifest.engines?.vscode)]
            : ciVersionLines(await getJson(stableReleasesUrl, requestTimeoutMs), manifest.engines?.vscode);
    for (const line of lines) {
        console.log(`[ci] ${line}`);
    }
    // GitHub Actions sets it for a step; run by hand the step finds it absent, and then only prints.
    const outputFile = process.env.GITHUB_OUTPUT;
    if (outputFile !== undefined) {
        try {
            appendFileSync(outputFile, `${lines.join('\n')}\n`);
        } catch (error) {
            // The lines are in the log already: found they were.
            console.error(`[ci] the VS Code versions were found, but not written to ${JSON.stringify(outputFile)}:`, error);
            process.exit(1);
        }
    }
}

main().catch((error: unknown) => {
    console.error('[ci] the VS Code versions of this run were not found:', error);
    process.exit(1);
});
