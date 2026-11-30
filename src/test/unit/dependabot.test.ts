import { readdirSync, readFileSync } from 'fs';
import { load } from 'js-yaml';
import { resolve } from 'path';
import { describe, expect, it } from 'vitest';

/**
 * `.github/dependabot.yml` (P2-6). Dependabot runs on GitHub only, so this is the local check that the file stays
 * valid YAML, covers what the repository has that has a version, holds no key these specs do not read, and never
 * asks for an update `npm run check` refuses: a pull request that bumps a dependency the gate pins is red until a
 * human closes it. What Dependabot makes of the file on GitHub is not checked from here.
 */

interface Group {
    'dependency-type'?: string;
    'update-types'?: string[];
}

interface IgnoreRule {
    'dependency-name': string;
    'update-types'?: string[];
}

interface Update {
    'package-ecosystem': string;
    directory: string;
    schedule: { interval: string };
    groups?: Record<string, Group>;
    ignore?: IgnoreRule[];
}

interface DependabotConfig {
    version: number;
    updates: Update[];
}

/** A job runs steps, or it makes one call of a reusable workflow (`uses`). */
interface Workflow {
    jobs: Record<string, { uses?: string; steps?: { uses?: string }[] }>;
}

interface Manifest {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
}

// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const root = resolve(__dirname, '..', '..', '..');
const read = (file: string): string => readFileSync(resolve(root, file), 'utf8');

const config = load(read('.github/dependabot.yml')) as DependabotConfig;
// Absent when package.json has no dependencies of that kind.
const { dependencies = {}, devDependencies = {} } = JSON.parse(read('package.json')) as Manifest;

/** The entries for `ecosystem` at the repository root. One for a folder of its own is not among them. */
const entries = (ecosystem: string): Update[] =>
    config.updates.filter((entry) => entry['package-ecosystem'] === ecosystem && entry.directory === '/');
const update = (ecosystem: string): Update | undefined => entries(ecosystem)[0];
const npm = update('npm');

/** `value` alone, or nothing. */
const listed = (value: string | undefined): string[] => (value === undefined ? [] : [value]);
/** The keys of an object, in alphabetical order. */
const sorted = (value: object): string[] => Object.keys(value).sort();

/**
 * The `update-types` of every rule of `entry` that ignores `name`: none for a dependency no rule names (`[]`),
 * an empty list for a rule that ignores all of its updates (`[[]]`).
 */
const ignored = (entry: Update | undefined, name: string): string[][] =>
    (entry?.ignore ?? []).filter((rule) => rule['dependency-name'] === name).map((rule) => rule['update-types'] ?? []);

/**
 * The devDependencies `npm run check` pins in `src/test/unit/manifest.test.ts`, each with the rules the pin needs,
 * in the shape `ignored` returns: `[[]]` is one rule that ignores every update.
 */
const pinned: Record<string, readonly (readonly string[])[]> = {
    // The types follow the `engines.vscode` floor (`~1.74.0`), so no newer version passes the gate.
    '@types/vscode': [[]],
    // 12 cannot load in the oldest VS Code, so the test runner stays on 10.x (P2-5).
    mocha: [['version-update:semver-major']],
    // 5.x until typescript-eslint supports 6.1+/7 (P2-170).
    typescript: [['version-update:semver-major']]
};

describe('Dependabot configuration (.github/dependabot.yml)', () => {
    it('updates the GitHub Actions and the npm dependencies once a week, from the repository root', () => {
        expect(config.version).toBe(2);
        for (const ecosystem of ['github-actions', 'npm']) {
            // By ecosystem, not by position: an entry may come for a folder of its own (the spec after the next says why).
            expect(entries(ecosystem), ecosystem).toHaveLength(1);
        }
        // Every entry, one for a folder of its own included: weekly.
        for (const entry of config.updates) {
            expect(entry.schedule.interval, `${entry['package-ecosystem']} at ${entry.directory}`).toBe('weekly');
        }
    });

    it('uses no action kept in this repository, a workflow of its own excepted', () => {
        // `github-actions` at `/` covers every file under .github/workflows, a reusable workflow kept there included, and
        // what their `uses` name by `owner/repo@version`. An action kept in another folder of this repository
        // (`uses: ./.github/actions/…`) can have a package.json of its own: only an entry for that folder covers that.
        const files = readdirSync(resolve(root, '.github/workflows')).filter((file) => /\.ya?ml$/.test(file));
        const used = files.flatMap((file) => {
            const { jobs } = load(read(`.github/workflows/${file}`)) as Workflow;
            return Object.values(jobs).flatMap((job) => [
                ...listed(job.uses),
                ...(job.steps ?? []).flatMap((step) => listed(step.uses))
            ]);
        });
        expect(used.length).toBeGreaterThan(0);
        for (const uses of used) {
            expect(uses, 'an action kept in this repository can have a package.json: only an entry for its folder covers it')
                .not.toMatch(/^\.{1,2}\/(?!\.github\/workflows\/)/);
        }
    });

    it('ignores every runtime dependency, and keeps the group to development dependencies', () => {
        // Runtime dependencies ship in the VSIX; a new version of one is a human's decision (BACKLOG.md, P2-2). This is
        // all the file can promise of "devDependencies only": whether Dependabot still bumps their dependencies in
        // package-lock.json is not known here (INFRA-11).
        for (const name of Object.keys(dependencies)) {
            // A rule without `update-types` leaves no update to propose.
            expect(ignored(npm, name), name).toEqual([[]]);
        }
        expect(Object.values(npm?.groups ?? {}).map((group) => group['dependency-type'])).toEqual(['development']);
    });

    it('groups the minor and patch updates, and leaves every major version a pull request of its own', () => {
        // One major is one decision (TypeScript 6/7: BACKLOG.md, P2-170), and one that breaks the gate must not hold up
        // the updates that pass it. The list is compared without its order, which means nothing to Dependabot.
        const groups = Object.values(npm?.groups ?? {});
        expect(groups).toHaveLength(1);
        expect([...(groups[0]['update-types'] ?? [])].sort()).toEqual(['minor', 'patch']);
    });

    it('ignores the devDependencies the gate pins, as far as the gate pins them, and nothing else', () => {
        for (const name of Object.keys(devDependencies)) {
            // A rule for any other dependency would silently skip one that could be updated.
            expect(ignored(npm, name), name).toEqual(pinned[name] ?? []);
        }
        // A rule whose name matches nothing skips nothing, so it only misleads.
        const names = (npm?.ignore ?? []).map((rule) => rule['dependency-name']);
        const unknown = names.filter((name) => !(name in devDependencies) && !(name in dependencies));
        expect(unknown, 'rules that name no dependency of package.json').toEqual([]);
    });

    // A key these specs do not read could undo what the ones above check, so the file holds none.

    it('holds only the keys these specs read: the file and every entry', () => {
        // `open-pull-requests-limit: 0` switches an ecosystem off; `versioning-strategy` changes what a bump writes
        // into package.json.
        expect(sorted(config)).toEqual(['updates', 'version']);
        for (const entry of config.updates) {
            // Every entry names its ecosystem, its folder and its schedule; the npm entry at the root also its group
            // and its rules.
            const keys = entry === npm
                ? ['directory', 'groups', 'ignore', 'package-ecosystem', 'schedule']
                : ['directory', 'package-ecosystem', 'schedule'];
            expect(sorted(entry), entry['package-ecosystem']).toEqual(keys);
        }
    });

    it('holds only the keys these specs read: the group', () => {
        // `applies-to: security-updates` would leave the version updates ungrouped.
        expect(Object.values(npm?.groups ?? {}).map(sorted)).toEqual([['dependency-type', 'update-types']]);
    });

    it('holds only the keys these specs read: the ignore rules', () => {
        // `versions` on the `@types/vscode` rule would narrow it to what it names, and the gate pins every version.
        const rules: Record<string, string[][]> = {};
        for (const rule of npm?.ignore ?? []) {
            rules[rule['dependency-name']] = [...(rules[rule['dependency-name']] ?? []), sorted(rule)];
        }
        expect(rules).toEqual({
            axios: [['dependency-name']],
            '@types/vscode': [['dependency-name']],
            mocha: [['dependency-name', 'update-types']],
            typescript: [['dependency-name', 'update-types']]
        });
    });
});
