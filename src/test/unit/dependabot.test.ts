import { existsSync, readdirSync, readFileSync } from 'fs';
import { load } from 'js-yaml';
import { resolve, sep } from 'path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { floorOf } from '../vscodeVersion';

/**
 * `.github/dependabot.yml` (P2-6). Dependabot runs on GitHub only, so this is the local check that the file stays
 * valid YAML, covers what the repository has that has a version, holds no key these specs do not read, and never
 * asks for an update `npm run check` refuses: a pull request that bumps a dependency the gate pins is red until a
 * human closes it. One exception, by a human's decision (INFRA-116): `@vscode/test-electron` gets no rule, and a bump of
 * it that turns the gate red is the signal to read the library again. What Dependabot makes of the file on GitHub is
 * not checked from here.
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
    allow?: Record<string, string>[];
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
    engines: { vscode: string };
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
}

// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const root = resolve(__dirname, '..', '..', '..');
const read = (file: string): string => readFileSync(resolve(root, file), 'utf8');

const config = load(read('.github/dependabot.yml')) as DependabotConfig;
// Absent when package.json has no dependencies of that kind.
const manifest = JSON.parse(read('package.json')) as Manifest;
const { dependencies = {}, devDependencies = {} } = manifest;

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

/** What one `expect(manifest.devDependencies…)` line of the gate pins: `every` version (`~<floor>`), or the `major` it names. */
type Pin = { name: string; every: true } | { name: string; major: number };

// A pin of manifest.test.ts, as it is written: `expect(manifest.devDependencies.mocha).toMatch(/^\^10\./)`,
// `expect(manifest.devDependencies['@types/vscode']).toBe(`~${floor}`)`, or — for a dependency installed under an alias —
// `expect(manifest.devDependencies['node16-types']).toMatch(/^npm:@types\/node@\^16\./)`.
const PIN = /expect\(manifest\.devDependencies(?:\.(\w+)|\['([^']+)'\])\)\.(?:toMatch\(\/\^(?:npm:[\w@-]+(?:\\\/[\w@-]+)*@)?\\\^(\d+)\\\.\/\)|toBe\(`~\$\{floor\}`\))/g;

/**
 * The pins of the gate, read from the source of `src/test/unit/manifest.test.ts` (INFRA-11). Every line that names
 * `devDependencies` must be one pin of the two forms, a `toBeDefined()`, or the field of the manifest's type: any other —
 * a pin written through a variable, with a message, negated — is refused, not passed over, for a pin this reader does not
 * know would have no rule and the specs below would ask for none. A pin in a comment counts as a pin: red, not green.
 */
function pinsIn(source: string): Pin[] {
    const pins: Pin[] = [];
    for (const line of source.split('\n').filter((text) => text.includes('devDependencies'))) {
        const found = [...line.matchAll(PIN)];
        if (found.length === 1) {
            const [match] = found;
            const name = match[1] ?? match[2];
            pins.push(match[3] === undefined ? { name, every: true } : { name, major: Number(match[3]) });
        } else if (!/^\s*devDependencies\??: Record<string, string>;\s*$/.test(line) && !/^\s*expect\(manifest\.devDependencies\.\w+\)\.toBeDefined\(\);\s*$/.test(line)) {
            throw new Error(`manifest.test.ts names devDependencies in a form pinsIn does not read — teach pinsIn the new form: ${line.trim()}`);
        }
    }
    if (pins.length === 0) {
        throw new Error('manifest.test.ts holds no pin pinsIn reads — teach pinsIn the new form');
    }
    return pins;
}

/**
 * The ignore rules the pins need, in the shape `ignored` returns, for the pins `package.json` still keeps: `[[]]` ignores every
 * update of a dependency held on the floor (`~<floor>`), and a semver-major rule keeps one on its major. A pin the manifest
 * left — `@types/vscode` no longer `~<floor>`, `mocha` on another major — needs no rule, and a rule for it outlives its pin.
 */
function rulesFor(pins: Pin[], devDependencies: Record<string, string>, floor: string): Record<string, string[][]> {
    const rules: Record<string, string[][]> = {};
    for (const pin of pins) {
        // An alias names its package before its range: `npm:@types/node@^16.18.126` is `@types/node`, at `^16.18.126`.
        const range = (devDependencies[pin.name] ?? '').replace(/^npm:(?:@[^/]+\/)?[^@]+@/, '');
        if ('every' in pin ? range === `~${floor}` : range.startsWith(`^${pin.major}.`)) {
            rules[pin.name] = 'every' in pin ? [[]] : [['version-update:semver-major']];
        }
    }
    return rules;
}

const pinned = rulesFor(pinsIn(read('src/test/unit/manifest.test.ts')), devDependencies, floorOf(manifest.engines.vscode));

// INFRA-116, a human's decision: the one dependency the rule in the file's comment does not hold. Test files read the transpiled `out/`
// folder of `@vscode/test-electron` to hold this repository's tooling to what the library does, and a bump that recompiles that folder
// turns the gate red for the reading's sake alone. That red is the signal to read the library again and remake the reading: the library
// is neither pinned nor ignored. The comment names the library and each of those files, which are found from the tree by their code
// naming a file of the library by a path — in their strings, not in their comments —, as `namesTheLibrary` reads one. This file is left
// out of them: its code names the library to hold the others to it.
const LIBRARY = '@vscode/test-electron';

/**
 * The text of a string in a source: a literal's; a template's, with `?` where a substitution stands; two strings concatenated. Nothing
 * for any other node.
 */
function textOf(node: ts.Node): string | undefined {
    if (ts.isStringLiteralLike(node)) {
        return node.text;
    }
    if (ts.isTemplateExpression(node)) {
        return node.head.text + node.templateSpans.map((span) => `?${span.literal.text}`).join('');
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
        const left = textOf(node.left);
        const right = textOf(node.right);
        // A name on either side makes it no string.
        if (left !== undefined && right !== undefined) {
            return left + right;
        }
    }
    return undefined;
}

/** Whether a joined path goes on under the library's folder: its slash, and a character after it — a spread's `?` among them. The folder alone, to its slash or without it, does not. */
const goesUnder = (path: string): boolean => {
    const at = path.indexOf(`${LIBRARY}/`);
    return at !== -1 && at + LIBRARY.length + 1 < path.length;
};

/**
 * Whether the code of a TypeScript source names a file of the library by a path — under the library's own folder,
 * `node_modules/@vscode/test-electron/out/…` (INFRA-196, a human's decision): a string with a path under that folder in it, or one
 * list — the arguments of a call, the elements of an array — that joins it from its parts, its strings one after the other, a spread
 * standing for the rest. The folder's name alone names no file: the stand-in a spec makes for the library is no reading. A name in
 * the list is no part of a path — it may be anything —, and two lists are not one path. An import of the package names none; one of a
 * file under its folder is a path like any other.
 */
function namesTheLibrary(source: string): boolean {
    let found = false;
    const visit = (node: ts.Node): void => {
        const children: ts.Node[] = [];
        node.forEachChild((child) => {
            children.push(child);
            visit(child);
        });
        // The runs of strings in the list, each joined as a path of its parts; a node that is no string and no spread ends the run.
        const runs: string[] = [''];
        for (const child of children) {
            const text = textOf(child);
            if (text !== undefined) {
                runs[runs.length - 1] += `/${text}`;
            } else if (ts.isSpreadElement(child)) {
                runs[runs.length - 1] += '/?';
            } else {
                runs.push('');
            }
        }
        if (runs.some(goesUnder)) {
            found = true;
        }
    };
    visit(ts.createSourceFile('spec.ts', source, ts.ScriptTarget.Latest, true));
    return found;
}

/** Every TypeScript file under src/test, by its path from that folder; this file alone left out. */
const testFiles = (): string[] =>
    readdirSync(resolve(root, 'src/test'), { recursive: true, encoding: 'utf8' })
        .filter((file) => file.endsWith('.ts') && resolve(root, 'src/test', file) !== __filename)
        .map((file) => file.split(sep).join('/'));

/** Those of them whose code names a file of the library by a path: the readings of its transpiled out/ folder. */
const readersOfTheLibrary = (): string[] => testFiles().filter((file) => namesTheLibrary(readFileSync(resolve(root, 'src/test', file), 'utf8')));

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

    it('allows version updates of the development dependencies alone, and still ignores every runtime dependency', () => {
        // Runtime dependencies ship in the VSIX; a new version of one is a human's decision (BACKLOG.md, P2-2). `allow` by
        // dependency type limits the version updates to the devDependencies (INFRA-11, the item's proposal). Both are written
        // from memory, offline: until a human reads Dependabot's reference (INFRA-147) the ignore rule per runtime dependency
        // stays beside it — which, as P2-6's review remembers it, also suppresses that dependency's security updates.
        expect(npm?.allow).toEqual([{ 'dependency-type': 'development' }]);
        expect(Object.keys(dependencies).length, 'runtime dependencies of package.json').toBeGreaterThan(0);
        for (const name of Object.keys(dependencies)) {
            // A rule without `update-types` leaves no update to propose.
            expect(ignored(npm, name), name).toEqual([[]]);
        }
        expect(Object.values(npm?.groups ?? {}).map((group) => group['dependency-type'])).toEqual(['development']);
    });

    it('names for every entry an ecosystem this repository has and a folder that holds what it reads', () => {
        // An entry for a folder of its own is not among `entries` (the root's): nothing else reads what it names.
        for (const entry of config.updates) {
            const where = `${entry['package-ecosystem']} at ${entry.directory}`;
            expect(['github-actions', 'npm'], where).toContain(entry['package-ecosystem']);
            expect(entry.directory, where).toMatch(/^\//);
            if (entry['package-ecosystem'] === 'npm') {
                expect(existsSync(resolve(root, `.${entry.directory}`, 'package.json')), `${where}: a package.json`).toBe(true);
            } else {
                // The workflows are read from .github/workflows under the folder named: the root's are the only ones.
                expect(entry.directory, where).toBe('/');
            }
        }
    });

    it('groups the minor and patch updates, and leaves every major version a pull request of its own', () => {
        // One major is one decision (TypeScript 6/7: BACKLOG.md, P2-170), and one that breaks the gate must not hold up
        // the updates that pass it. The list is compared without its order, which means nothing to Dependabot.
        const groups = Object.values(npm?.groups ?? {});
        expect(groups).toHaveLength(1);
        expect([...(groups[0]['update-types'] ?? [])].sort()).toEqual(['minor', 'patch']);
    });

    it('reads the pins of the gate from manifest.test.ts, and needs a rule for a pin only while package.json keeps it', () => {
        const source = [
            "expect(manifest.devDependencies['@types/vscode']).toBe(`~${floor}`);",
            'expect(manifest.devDependencies.mocha).toMatch(/^\\^10\\./);',
            "expect(manifest.devDependencies['node16-types']).toMatch(/^npm:@types\\/node@\\^16\\./);",
            'expect(manifest.devDependencies.esbuild).toBeDefined();'
        ].join('\n');
        const pins = pinsIn(source);
        expect(pins).toEqual([{ name: '@types/vscode', every: true }, { name: 'mocha', major: 10 }, { name: 'node16-types', major: 16 }]);
        const major = [['version-update:semver-major']];
        expect(rulesFor(pins, { '@types/vscode': '~1.74.0', mocha: '^10.8.2', 'node16-types': 'npm:@types/node@^16.18.126' }, '1.74.0')).toEqual({
            '@types/vscode': [[]],
            mocha: major,
            'node16-types': major
        });
        // The floor moved, or the runner let another major in: the pin is gone from package.json, and so is the rule's reason.
        expect(rulesFor(pins, { '@types/vscode': '~1.80.0', mocha: '^11.0.0', 'node16-types': 'npm:@types/node@^22.1.0' }, '1.74.0')).toEqual({});
        // A pin in a form the reader does not know is refused, not read as no pin.
        expect(() => pinsIn(`${source}\nexpect(manifest.devDependencies.vitest).toMatch(/^\\^5/);`)).toThrow('teach pinsIn the new form');
        expect(() => pinsIn('')).toThrow('teach pinsIn the new form');
        for (const other of [
            'const { devDependencies } = manifest;',
            "expect(manifest.devDependencies.mocha, 'the runner').toMatch(/^\\^10\\./);",
            'expect(manifest.devDependencies.mocha).not.toMatch(/^\\^11\\./);'
        ]) {
            expect(() => pinsIn(`${source}\n${other}`), other).toThrow('teach pinsIn the new form');
        }
        // What manifest.test.ts pins today, read so: the five the gate holds on purpose.
        expect(Object.keys(pinned).sort()).toEqual(['@types/node', '@types/vscode', 'mocha', 'node16-types', 'typescript']);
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

    // INFRA-116, a human's decision: the one exception to the rule the file's comment states.
    it('keeps @vscode/test-electron out of every rule, and the comment names the library and exactly the test files whose code names a file of it', () => {
        // A development dependency, so its updates are allowed and grouped; pinned by no line of the gate and ignored by no rule: every
        // version Dependabot finds comes in a pull request, and one that turns the gate red is the signal to read the library again.
        expect(devDependencies[LIBRARY], 'a development dependency of package.json').toBeDefined();
        expect(pinsIn(read('src/test/unit/manifest.test.ts')).map((pin) => pin.name), 'the pins of the gate').not.toContain(LIBRARY);
        expect(ignored(npm, LIBRARY)).toEqual([]);
        // The exception is written where the rule is: in the comment above the file's first key, from the line that names the library on.
        const lines = read('.github/dependabot.yml').split('\n');
        const firstKey = lines.findIndex((line) => line.trim() !== '' && !line.startsWith('#'));
        const opens = lines.slice(0, Math.max(0, firstKey)).findIndex((line) => line.includes('`' + LIBRARY + '`'));
        expect(opens, 'the line that names the library, in the comment above the file\'s first key').toBeGreaterThan(-1);
        const exception = lines.slice(Math.max(0, opens), Math.max(0, firstKey)).map((line) => line.replace(/^# ?/, '')).join(' ');
        // What it says is the decision, as worded: the library gets no rule, and a red after a bump of it is the signal.
        expect(exception).toContain('`@vscode/test-electron` gets no rule');
        expect(exception).toContain('the signal to read the library again and remake the reading');
        // INFRA-196, a human's decision: the rule of the list is written there too — the library's own folder counts, its name alone does not.
        expect(exception).toContain("The folder's name alone names no file");
        // It names each test file whose code names a file of the library by a path, and no other: whole names of files, and only from the
        // line that names the library on. A reading added is red until it is named there, and a name is red once its file names none.
        const readers = readersOfTheLibrary();
        expect(readers.length, 'the test files whose code names a file of the library by a path').toBeGreaterThan(0);
        expect([...exception.matchAll(/[\w./-]+\.ts\b/g)].map(([name]) => name).sort()).toEqual([...readers].sort());
    });

    // INFRA-196, a human's decision: a path under the library's own folder counts, the folder's name alone does not.
    it('counts a file whose code names a path under the library\'s own folder — whole, joined from its parts, or with a spread for the rest — and not the folder alone', () => {
        // The stand-in the keybinding probe's spec makes for the library (keybindingProbe.test.ts): the library's folder, and its package.json from the name.
        const standsIn = [
            "const library = join(repo, 'node_modules', '@vscode', 'test-electron');",
            "writeFileSync(join(library, 'package.json'), JSON.stringify({ name: '@vscode/test-electron', version: '0.0.0', main: 'index.js' }));"
        ].join('\n');
        for (const [form, source, counted] of [
            // A string under the folder: whole, in a template, from the folder alone, a file of the folder's that is not in out/, and a deep import.
            ['written whole', "read('node_modules/@vscode/test-electron/out/download.js');", true],
            ['whole in a template', 'read(`${root}/node_modules/@vscode/test-electron/out/download.js`);', true],
            ['whole, from the folder alone', "read('@vscode/test-electron/out/download.js');", true],
            ['a file of the folder that is not in out/', "read('node_modules/@vscode/test-electron/killTree.sh');", true],
            ['a deep import', "import { download } from '@vscode/test-electron/out/download';", true],
            // The path joined in one list from its parts — the arguments of a call, the elements of an array, the sides of a concatenation —,
            // the rest in a spread.
            ['joined from its parts', "readFileSync(resolve(root, 'node_modules', '@vscode', 'test-electron', 'out', 'download.js'), 'utf8');", true],
            ['joined from its parts, in an array', "['node_modules', '@vscode', 'test-electron', 'out', 'download.js'].join('/')", true],
            ['the rest in a spread', "const library = (...under: string[]): string => resolve(root, 'node_modules', '@vscode', 'test-electron', ...under);", true],
            ['concatenated, both strings', "read('node_modules/@vscode/test-electron/' + 'out/download.js')", true],
            // The folder's name alone names no file, to its slash included: the stand-in a spec makes for the library is no reading.
            ['the folder, joined', standsIn.split('\n')[0], false],
            ['the stand-in, its package.json from the name', standsIn, false],
            ['the folder, written whole', "const library = '@vscode/test-electron';", false],
            ['the folder, to its slash', "const library = '@vscode/test-electron/';", false],
            ['the package imported', "import { runTests } from '@vscode/test-electron';", false],
            ['another package, its name beginning with the library\'s', "read('node_modules/@vscode/test-electron-util/out/x.js');", false],
            ['the package mocked', "vi.mock('@vscode/test-electron', () => ({ runTests: vi.fn() }));", false],
            // What is no string under the folder: a name may be anything — a callback of a mock among it —, and two lists are not one path.
            ['the rest in a name', "join(repo, 'node_modules', '@vscode', 'test-electron', file)", false],
            ['the folder to its slash, the rest in a name', "read('node_modules/@vscode/test-electron/' + file)", false],
            ['in a comment', '// for @vscode/test-electron/out/download.js', false],
            ['the parts in two lists', "join(join(repo, 'node_modules', '@vscode', 'test-electron'), 'out', 'download.js')", false]
        ] as const) {
            expect(namesTheLibrary(source), form).toBe(counted);
        }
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
                ? ['allow', 'directory', 'groups', 'ignore', 'package-ecosystem', 'schedule']
                : ['directory', 'package-ecosystem', 'schedule'];
            expect(sorted(entry), entry['package-ecosystem']).toEqual(keys);
        }
    });

    it('holds only the keys these specs read: the allow rules', () => {
        // `dependency-name` beside the type would narrow it; another type (`all`, `production`) would let the runtime tree in.
        expect((npm?.allow ?? []).map(sorted)).toEqual([['dependency-type']]);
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
            '@types/node': [['dependency-name', 'update-types']],
            '@types/vscode': [['dependency-name']],
            mocha: [['dependency-name', 'update-types']],
            'node16-types': [['dependency-name', 'update-types']],
            typescript: [['dependency-name', 'update-types']]
        });
    });
});
