import { listFiles, PackageManager } from '@vscode/vsce';
import { execFileSync } from 'child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join, resolve } from 'path';
import { describe, expect, it } from 'vitest';
import { floorOf } from '../vscodeVersion';

/**
 * `package.json`, `package-lock.json`, `.gitignore` and `.vscodeignore` (P0-12a, INFRA-6, INFRA-32). Each fact below could be
 * undone by a hand edit that nothing else notices: `npx vsce ls` is read by eye, and the compiler accepts whichever
 * `@types/vscode` a range happens to install.
 */

interface Manifest {
    engines: { vscode: string };
    activationEvents?: string[];
    contributes: { commands: { command: string }[] };
    devDependencies: Record<string, string>;
    main: string;
    scripts: Record<string, string>;
    vsce?: { dependencies?: boolean };
}

// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const root = resolve(__dirname, '..', '..', '..');
const read = (file: string): string => readFileSync(resolve(root, file), 'utf8');

/**
 * True when an ignore file keeps `name` out: its last line that names `name` exactly is not a `!` negation, which
 * is how git and vsce decide. A line must be spelled as the file is named: a glob that covers it too (`*.lock`, a
 * `bun.lock` behind any folder) does not count, on purpose — the ignore files are pinned to the lines they have.
 */
function ignoring(text: string, name: string): boolean {
    const lines = text.split('\n').map((line) => line.trim()).filter((line) => line !== '' && !line.startsWith('#'));
    const naming = lines.filter((line) => line.replace(/^!/, '') === name);
    const last = naming[naming.length - 1];
    return last !== undefined && !last.startsWith('!');
}
const ignores = (file: string, name: string): boolean => ignoring(read(file), name);

const manifest = JSON.parse(read('package.json')) as Manifest;
// The copy `npm ci` installed from package-lock.json: the one the compiler reads.
const installedTypes = JSON.parse(read('node_modules/@types/vscode/package.json')) as { version: string };

/** The oldest version `engines.vscode` admits; fails the test when the range is neither `^x.y.z` nor `~x.y.z`. */
function engineFloor(): string {
    // Read as `npm run test:ext:floor` reads it (src/test/vscodeVersion.ts): one rule for both.
    return floorOf(manifest.engines.vscode);
}

/** True when `a.b.c` is at least `want` (`"1.74.0"`). */
function atLeast(version: string, want: string): boolean {
    const [major = 0, minor = 0] = version.split('.').map(Number);
    const [wantMajor = 0, wantMinor = 0] = want.split('.').map(Number);
    return major > wantMajor || (major === wantMajor && minor >= wantMinor);
}

describe('package.json', () => {
    it('names an icon the Marketplace takes: a PNG of at most 1024 by 1024 pixels', () => {
        // The Marketplace refused the upload of the 2048-by-2048 icon [2026-12-02, the human's upload]: "The provided icon
        // image exceeds the maximum allowed dimensions of 1024 by 1024 pixels". A PNG states its size in the IHDR chunk,
        // the first after the 8-byte signature: width at byte 16, height at byte 20, big-endian.
        const icon = readFileSync(resolve(root, (manifest as { icon?: string }).icon ?? ''));
        expect(icon.subarray(1, 4).toString('latin1')).toBe('PNG');
        const [width, height] = [icon.readUInt32BE(16), icon.readUInt32BE(20)];
        expect(width).toBeGreaterThanOrEqual(128);
        expect(width).toBeLessThanOrEqual(1024);
        expect(height).toBeLessThanOrEqual(1024);
    });

    it('compiles against the API of the oldest VS Code it declares support for', () => {
        // `^1.74.0` installs the newest 1.x of the types (1.107.0 until 2026-11-29), and the compiler then accepts
        // what only a newer VS Code has. `~` keeps the types on the version named in engines.vscode.
        const floor = engineFloor();
        expect(manifest.devDependencies['@types/vscode']).toBe(`~${floor}`);
        expect(installedTypes.version.startsWith(`${floor.slice(0, floor.lastIndexOf('.'))}.`), installedTypes.version).toBe(true);
    });

    it('keeps the test runner on a version that loads in the oldest VS Code it declares support for', () => {
        // [executed 2026-11-29] mocha 12.0.3 is an ES module (engines.node "^20.19.0 || >=22.12.0"), and the
        // extension host of VS Code 1.74.0 cannot require() one: `npm run test:ext:floor` then failed in
        // out/test/suite/index.js before a test ran, while `npm run test:ext` on the newest VS Code stayed
        // green (P2-5). 10.8.2 passed on both; 11 was not tried. To allow another major, run `npm run
        // test:ext:floor` with it and change this line; move it with the floor (`engines.vscode`; P2-3 kept 1.74.0).
        expect(manifest.devDependencies.mocha).toMatch(/^\^10\./);
        // The cause that was measured, whatever the major: the installed runner is not an ES module, which
        // the floor's extension host cannot require().
        const installedRunner = JSON.parse(read('node_modules/mocha/package.json')) as { type?: string };
        expect(installedRunner.type, 'an ES module cannot be require()d on the floor').not.toBe('module');
    });

    it('keeps the compiler on TypeScript 5, inside the range typescript-eslint supports (P2-170)', () => {
        // Under a human's decision of 2026-11-30 (BACKLOG P2-170) the compiler stays on 5.x until typescript-eslint supports
        // 6.1+/7; .github/dependabot.yml ignores its major updates as long as this line stands. To move, change both.
        expect(manifest.devDependencies.typescript).toMatch(/^\^5\./);        // What the linter declares it supports, read from the installed typescript-eslint: `typescript >=a.b.c <x.y.z`.
        const linter = JSON.parse(read('node_modules/typescript-eslint/package.json')) as { peerDependencies: Record<string, string> };
        const below = /<(\d+\.\d+\.\d+)/.exec(linter.peerDependencies.typescript)?.[1];
        expect(below, linter.peerDependencies.typescript).toBeDefined();
        const installedCompiler = (JSON.parse(read('node_modules/typescript/package.json')) as { version: string }).version;
        expect(atLeast(installedCompiler, below ?? '0.0.0'), `typescript ${installedCompiler}, typescript-eslint wants <${below}`).toBe(false);
    });

    it('compiles the tooling against the Node types of the oldest Node CI runs (INFRA-11)', () => {
        // As `@types/vscode` follows the floor: a newer major of the types lets the compiler accept what Node 22 lacks, and the
        // launcher, the probe and vsce 4 run on Node 22 in CI. vite 8 asks `^20.19.0 || >=22.12.0` of them (CLAUDE.md, "Install
        // order"). Dependabot opened a pull request for 26 while nothing pinned the major; .github/dependabot.yml ignores its
        // majors as long as this line stands. Move it with CI's oldest Node.
        expect(manifest.devDependencies['@types/node']).toMatch(/^\^22\./);
        // Every line of ci.yml that names `node-version` but the matrix's reference is read, or refused: `'20'`, `20.x`, `lts/*`
        // or a `node-version-file:` passed over would leave an older Node unseen.
        const versions: number[] = [];
        for (const line of read('.github/workflows/ci.yml').split('\n').filter((text) => text.includes('node-version'))) {
            if (/^\s*(?:node-version|name): (?:Node )?\$\{\{ matrix\.node-version \}\}\s*$/.test(line)) {
                continue;
            }
            const match = /node-version: (?:\[([\d, ]+)\]|(\d+))\s*$/.exec(line);
            expect(match, `a node-version line this spec does not read: ${line.trim()}`).not.toBeNull();
            versions.push(...(match?.[1] ?? match?.[2] ?? '').split(',').map(Number));
        }
        expect(versions.length, 'node-version lines read from ci.yml').toBeGreaterThan(0);
        expect(Math.min(...versions)).toBe(22);
    });

    it('compiles the extension\'s own sources against the types of the floor\'s Node, installed under an alias (INFRA-148)', () => {
        // The spec above follows the Node of the tooling. The extension itself runs on the Node of the oldest VS Code's extension
        // host, v16.14.2 (1.74.0), and `tsconfig.node16.json` compiles `src/` outside `src/test` against the types of that Node
        // (`npm run compile:node16`, in `npm run check`; src/test/unit/node16.test.ts holds it). They are `@types/node` at 16 under
        // another name: in node_modules/@types every package is loaded whole by `tsconfig.json`, Node 22's types and these at once.
        // A major of the alias would make that compile a second compile against Node 22; .github/dependabot.yml ignores its majors
        // as long as this line stands. Move it with the floor (`engines.vscode`).
        expect(manifest.devDependencies['node16-types']).toMatch(/^npm:@types\/node@\^16\./);
    });

    it('declares onStartupFinished as its one activation event, and no onCommand: entry', () => {
        // Changed on purpose (BACKLOG P1-8b), under a human's decision of 2026-11-30: the extension activates once VS Code has
        // started, so that its status-bar item is there before any command ran. Up to then this spec pinned the list as
        // absent. `onStartupFinished` exists since VS Code 1.46, below the floor. Any other entry stays out: since VS Code
        // 1.74.0 a command under contributes.commands activates the extension that contributes it, so an onCommand: entry
        // for it only repeats that, and `*` would activate it before start-up finished.
        expect(manifest.activationEvents).toEqual(['onStartupFinished']);
        expect(manifest.contributes.commands.map((command) => command.command)).toContain('leetcode.fetchProblem');
        // On an older VS Code than 1.74.0 the command would need the entry back.
        expect(atLeast(engineFloor(), '1.74.0'), 'engines.vscode floor').toBe(true);
    });

    it('declares no allowScripts: npm is answered on no install script, and the warning at `npm ci` is expected (INFRA-32)', () => {
        // [executed 2026-11-30, npm 11.16.0, macOS arm64] `npm ci` ends with `npm warn allow-scripts 2 packages have install scripts
        // not yet covered by allowScripts: @vscode/vsce-sign@2.1.1 (postinstall: node ./src/postinstall.js), fsevents@2.3.3 (install:
        // (install scripts present))` and `Run npm approve-scripts --allow-scripts-pending to review, or npm approve-scripts <pkg>
        // to allow`. A human decided that the warning is expected and that no entry answers it (INFRA-32): this fails the gate on an
        // entry in either file. To answer on purpose, change this line and the `npm ci` row of CLAUDE.md with it. Where
        // `npm approve-scripts` writes an answer was not read (npm's reference is offline for the loop), and an answer elsewhere —
        // a project `.npmrc`, of which there is none — fails nothing here. [read] vsce 4.1.1 calls the one package's module in its
        // `package` command for `--signTool` alone, and the other package declares no install script at all.
        // INFRA-32's decision, as a human read it (2026-11-30, INFRA-37): "no `allowScripts` entry; the script runs" — for
        // esbuild's postinstall too, which puts the platform binary in place (P2-150). In the one install that was looked at,
        // npm had run `@vscode/vsce-sign`'s postinstall: by that decision. Whether a script is to run is a human's to say,
        // not this spec's: it pins the entry and the mark alone.
        expect(read('package.json').includes('allowScripts'), 'package.json names allowScripts').toBe(false);
        expect(read('package-lock.json').includes('allowScripts'), 'package-lock.json names allowScripts').toBe(false);
    });
});

describe('the bundle (P2-1)', () => {
    it('is what VS Code loads: esbuild writes it over the out/extension.js that tsc wrote, at every compile', () => {
        // The suite imports out/extension.js for what activate() stored (globalState(), statusBarItem()): with main on the
        // file the bundle replaces, the module VS Code activated and the module the suite reads are one.
        expect(manifest.main).toBe('./out/extension.js');
        expect(manifest.scripts.compile).toBe('tsc -p ./ && npm run bundle');
        expect(manifest.scripts['vscode:prepublish']).toBe('npm run compile');
        const bundle = manifest.scripts.bundle.split(' ');
        expect(bundle[0]).toBe('esbuild');
        expect(bundle).toContain('./src/extension.ts');
        expect(bundle).toContain('--bundle');
        expect(bundle).toContain('--outfile=out/extension.js');
        expect(bundle).toContain('--external:vscode');
        expect(bundle).toContain('--format=cjs');
        expect(bundle).toContain('--platform=node');
        // The floor's extension host runs Node v16.14.2 (VS Code 1.74.0, CLAUDE.md Gotchas); a later target can emit syntax it
        // cannot parse. Move it with the floor (`engines.vscode`; P2-3 kept 1.74.0).
        expect(bundle).toContain('--target=node16');
        expect(manifest.devDependencies.esbuild).toBeDefined();
    });

    it('ships alone: vsce adds no runtime dependency, and .vscodeignore lets in nothing of out/ but the bundle', () => {
        // axios is inside the bundle. "vsce": { "dependencies": false } is read by vsce's package and publish commands whatever
        // their command line [read: vsce 4.1.1, patchOptionsWithManifest]; `vsce ls` does not read it, so node_modules/** keeps
        // its listing the same.
        expect(manifest.vsce?.dependencies).toBe(false);
        expect(ignores('.vscodeignore', 'node_modules/**')).toBe(true);
        expect(ignores('.vscodeignore', 'out/**')).toBe(true);
        expect(ignores('.vscodeignore', 'out/extension.js')).toBe(false);
        const lines = read('.vscodeignore').split('\n').map((line) => line.trim());
        expect(lines.indexOf('!out/extension.js'), 'the negation comes after out/**').toBeGreaterThan(lines.indexOf('out/**'));
    });

    it('is the one script vsce lists: as `vsce ls` lists the package, and as its package command does (no dependencies)', async () => {
        // vsce's own listing, offline: the lines above are matched literally, and a glob such as `!out/**/*.js` would pass them
        // and ship tsc's copies. The bundle exists once `npm run compile` ran (`npm run check` runs it first).
        const wanted = ['CHANGELOG.md', 'LICENSE', 'README.md', 'leetcode.png', 'package.json'];
        if (existsSync(resolve(root, 'out', 'extension.js'))) {
            wanted.push('out/extension.js');
        }
        for (const packageManager of [PackageManager.Npm, PackageManager.None]) {
            const files = await listFiles({ cwd: root, packageManager });
            expect([...files].sort(), PackageManager[packageManager]).toEqual([...wanted].sort());
        }
    }, 30_000);
});

describe('bun.lock', () => {
    it('is no longer in the git index', () => {
        // `git ls-files --error-unmatch` exits 1 for a path the index does not hold, and 128 outside a repository.
        let status = 0;
        try {
            execFileSync('git', ['ls-files', '--error-unmatch', 'bun.lock'], { cwd: root, stdio: 'pipe' });
        } catch (error) {
            const failure = error as { code?: string; status?: number | null };
            if (failure.code === 'ENOENT') {
                throw new Error('git was not found on the PATH; this spec reads the git index', { cause: error });
            }
            status = failure.status ?? 0;
        }
        expect(status, 'exit status of git ls-files --error-unmatch bun.lock; 0 means it is still tracked').toBe(1);
    });

    it('stays ignored by git and out of the package', () => {
        // A copy that bun writes again, or that an old checkout still has, must not come back through either door.
        expect(ignores('.gitignore', 'bun.lock')).toBe(true);
        expect(ignores('.vscodeignore', 'bun.lock')).toBe(true);
    });
});

/** An entry of a lockfile's `packages`, by the fields these specs read. */
type LockEntry = { inBundle?: unknown; integrity?: unknown; link?: unknown; name?: unknown; resolved?: unknown; version?: unknown };

/**
 * The package an entry of a lockfile's `packages` is: its `name` where it has one — an alias writes the real package's there, and
 * `node16-types` is `@types/node` —, else the last of its path after `node_modules/`, or the whole path of an entry filed outside it
 * (INFRA-33, INFRA-219).
 */
function lockName(path: string, entry: LockEntry): string {
    if (typeof entry.name === 'string') {
        return entry.name;
    }
    const after = path.lastIndexOf('node_modules/');
    return after === -1 ? path : path.slice(after + 'node_modules/'.length);
}

/**
 * For every entry of a lockfile's `packages` but the root's, what keeps it from vouching for a package from the npm registry: one line
 * per fault, naming the entry (INFRA-33).
 *
 * A package from the registry is vouched for by the address of its tarball and by its hash, and the address is derived and not read:
 * `https://registry.npmjs.org/<name>/-/<basename>-<version>.tgz`, `<basename>` being `<name>` without its scope. So a `resolved` of
 * `"x"`, or the right address with the scope's folder left out, is red. A link, a bundled dependency and a dependency from git are
 * vouched for by something else — a folder, another package's tarball, a git address —, and the tree allows none: one that comes is
 * named here, and what it should vouch for is decided that day.
 */
function lockfileFaults(packages: Record<string, LockEntry>): string[] {
    const faults: string[] = [];
    const shown = (value: unknown): string => typeof value === 'string' ? `"${value}"` : 'absent';
    for (const [path, entry] of Object.entries(packages)) {
        if (path === '') {
            continue; // the project itself: fetched from nowhere
        }
        if (entry.link === true) {
            faults.push(`${path}: a link to ${shown(entry.resolved)} — a folder on the disk, no package from the registry; none is allowed`);
        } else if (entry.inBundle === true) {
            faults.push(`${path}: bundled in the package above it — kept under another's tarball and hash, none of its own; none is allowed`);
        } else {
            const name = lockName(path, entry);
            const version = typeof entry.version === 'string' ? entry.version : '';
            const url = `https://registry.npmjs.org/${name}/-/${name.slice(name.lastIndexOf('/') + 1)}-${version}.tgz`;
            if (entry.resolved !== url) {
                faults.push(`${path}: resolved ${shown(entry.resolved)} is not the registry's URL of ${name}@${version}: ${url}`);
            }
            if (typeof entry.integrity !== 'string' || entry.integrity.trim() === '') {
                faults.push(`${path}: no integrity`);
            }
        }
    }
    return faults;
}

describe('package-lock.json', () => {
    it('names for every package where its tarball came from, and its hash', () => {
        // Without `resolved` and `integrity` an entry vouches for nothing: `npm ci` takes whatever the registry serves
        // under that name and version. npm writes both for a package it resolves itself and keeps a package it did not
        // as its entry was, so an entry that lost them once stays that way through every install after (INFRA-6).
        // Since INFRA-33 an entry vouches for a package from the registry alone: the address is the one derived from its name and
        // version (`lockfileFaults`), and a link, a bundled dependency and a dependency from git are allowed none.
        const { packages } = JSON.parse(read('package-lock.json')) as { packages: Record<string, LockEntry> };
        expect(lockfileFaults(packages), 'entries not vouched for by the registry').toEqual([]);
    });

    it('allows no link, no bundled dependency and no dependency from git: each is named, with what it holds', () => {
        // No lockfile at hand holds one of the three [read 2026-12-03: not this one, and none of those under the global node_modules
        // four folders down], and one is not made here, which takes an `npm install` or a `git` that the loop does not run. So each row
        // is written from the code of npm 11.16.0 that writes such an entry and reads it back (`@npmcli/arborist/lib/shrinkwrap.js`)
        // and copied from nowhere: a link is `resolved` — the path of its target, from the root — and `link: true`, with no integrity; a
        // bundled dependency is marked `inBundle`, with the address and the hash or without; a dependency from git keeps its address as
        // `resolved`, with an integrity or without. Whether the rows are right was left unread — a known limit by a human's decision of
        // 2026-12-04 (BACKLOG INFRA-217): a link or a bundled dependency that comes without its mark is refused by its address and hash all the
        // same, save a bundled dependency written with both of its own, which is named by nothing — its mark alone names it (CLAUDE.md, Gotchas).
        const git = 'git+ssh://git@github.com/x/foo.git#0123456789abcdef0123456789abcdef01234567';
        const registry = 'https://registry.npmjs.org/foo/-/foo-1.0.0.tgz';
        const rows: [string, Record<string, LockEntry>, string[]][] = [
            ['a link', { 'node_modules/leaf': { resolved: 'packages/leaf', link: true } }, [
                'node_modules/leaf: a link to "packages/leaf" — a folder on the disk, no package from the registry; none is allowed'
            ]],
            ['a bundled dependency', {
                'node_modules/foo': { version: '1.0.0', resolved: registry, integrity: 'sha512-abc' },
                'node_modules/foo/node_modules/bar': { version: '2.0.0', inBundle: true }
            }, [
                'node_modules/foo/node_modules/bar: bundled in the package above it — kept under another\'s tarball and hash, none of its own; none is allowed'
            ]],
            ['a bundled dependency with an address and a hash of its own', {
                'node_modules/foo/node_modules/bar': { version: '2.0.0', resolved: 'https://registry.npmjs.org/bar/-/bar-2.0.0.tgz', integrity: 'sha512-abc', inBundle: true }
            }, [
                'node_modules/foo/node_modules/bar: bundled in the package above it — kept under another\'s tarball and hash, none of its own; none is allowed'
            ]],
            ['a dependency from git, without an integrity', { 'node_modules/foo': { version: '1.0.0', resolved: git } }, [
                `node_modules/foo: resolved "${git}" is not the registry's URL of foo@1.0.0: ${registry}`,
                'node_modules/foo: no integrity'
            ]],
            ['a dependency from git, with an integrity', { 'node_modules/foo': { version: '1.0.0', resolved: git, integrity: 'sha512-abc' } }, [
                `node_modules/foo: resolved "${git}" is not the registry's URL of foo@1.0.0: ${registry}`
            ]],
            ['a package from the registry that lost both (INFRA-6)', { 'node_modules/foo': { version: '1.0.0' } }, [
                `node_modules/foo: resolved absent is not the registry's URL of foo@1.0.0: ${registry}`,
                'node_modules/foo: no integrity'
            ]],
            ['a resolved of "x"', { 'node_modules/foo': { version: '1.0.0', resolved: 'x', integrity: 'sha512-abc' } }, [
                `node_modules/foo: resolved "x" is not the registry's URL of foo@1.0.0: ${registry}`
            ]],
            ['the right address with an integrity that is blank', { 'node_modules/foo': { version: '1.0.0', resolved: registry, integrity: '  ' } }, [
                'node_modules/foo: no integrity'
            ]],
            ['the right address with an integrity that is not a string', { 'node_modules/foo': { version: '1.0.0', resolved: registry, integrity: 42 } }, [
                'node_modules/foo: no integrity'
            ]]
        ];
        for (const [kind, packages, wanted] of rows) {
            expect(lockfileFaults(packages), kind).toEqual(wanted);
        }
    });

    it('names an entry whose URL differs by one character, and a scoped name spelled without its folder', () => {
        // The lockfile's own entries, changed in memory: each fault names its entry alone and no other.
        const { packages } = JSON.parse(read('package-lock.json')) as { packages: Record<string, LockEntry> };
        const copy = (): Record<string, LockEntry> => JSON.parse(JSON.stringify(packages)) as Record<string, LockEntry>;
        const axios = 'node_modules/axios';
        expect(packages[axios].resolved, 'axios is in the lockfile with a resolved URL of its name').toBe(`https://registry.npmjs.org/axios/-/axios-${packages[axios].version}.tgz`);
        const typo = copy();
        typo[axios].resolved = (packages[axios].resolved as string).replace('/-/axios-', '/-/bxios-');
        expect(lockfileFaults(typo)).toEqual([
            `node_modules/axios: resolved "${typo[axios].resolved}" is not the registry's URL of axios@${typo[axios].version}: ${packages[axios].resolved}`
        ]);
        // The alias: its address is derived from `@types/node`, its `name`, and not from `node16-types`, its path.
        const alias = 'node_modules/node16-types';
        expect(packages[alias].name).toBe('@types/node');
        const folderless = copy();
        folderless[alias].resolved = (packages[alias].resolved as string).replace('registry.npmjs.org/@types/node/', 'registry.npmjs.org/node/');
        expect(folderless[alias].resolved).not.toBe(packages[alias].resolved);
        expect(lockfileFaults(folderless)).toEqual([
            `node_modules/node16-types: resolved "${folderless[alias].resolved}" is not the registry's URL of @types/node@${folderless[alias].version}: ${packages[alias].resolved}`
        ]);
    });

    it('names an entry filed outside node_modules, with no name, by its path', () => {
        // (a) of INFRA-219. A path outside `node_modules/` has no last `node_modules/` to take its name from, and the name was read after
        // the twelfth character of the path — nothing, for most. npm writes `name` to an entry alone where its package is named otherwise
        // than as its node or as its folder, and for the root's (`metaFromNode`, lines 234 to 241 of npm 11.16.0's
        // `@npmcli/arborist/lib/shrinkwrap.js`), and a node is named by its folder (`node.js`, lines 137 to 140), so an entry filed there,
        // its package named as its folder, has none [both read 2026-12-04]. No entry of this tree's lockfile is filed outside `node_modules/`
        // but the root's [read the same day], and the row is written, not copied.
        expect(lockfileFaults({ 'packages/leaf': { version: '1.0.0', resolved: 'https://registry.npmjs.org/leaf/-/leaf-1.0.0.tgz', integrity: 'sha512-abc' } })).toEqual([
            'packages/leaf: resolved "https://registry.npmjs.org/leaf/-/leaf-1.0.0.tgz" is not the registry\'s URL of packages/leaf@1.0.0: '
            + 'https://registry.npmjs.org/packages/leaf/-/leaf-1.0.0.tgz'
        ]);
    });

    it('holds cross-spawn above the range of its advisory, as INFRA-13 moved it (eslint\'s, dev-only)', () => {
        // [executed 2026-12-02] `npm audit`: cross-spawn 7.0.0 - 7.0.6, critical, GHSA-ghv9-86vm-4v8m (command injection on Windows
        // when spawning batch files); `npm update cross-spawn` moved it to 7.1.2 inside eslint's `^7.0.6`. A lockfile written
        // again from an older state would bring 7.0.6 back without a word: npm's summary counts and does not name.
        // Every copy, a nested one too. A major other than 7 is red on purpose: eslint asks `^7.0.6`, and another major is a
        // change to read, and this line to move with it.
        const { packages } = JSON.parse(read('package-lock.json')) as { packages: Record<string, { version?: string }> };
        const copies = Object.entries(packages).filter(([path]) => path === 'node_modules/cross-spawn' || path.endsWith('/node_modules/cross-spawn'));
        expect(copies.length, 'cross-spawn entries in the lockfile').toBeGreaterThan(0);
        for (const [path, { version = '0.0.0' }] of copies) {
            const [major = 0, minor = 0, patch = 0] = version.split('.').map(Number);
            expect(major === 7 && (minor > 0 || patch > 6), `${path} ${version}`).toBe(true);
        }
    });

    it('carries `hasInstallScript` for three packages alone: npm\'s mark, on the three its warning names (INFRA-32, P2-1)', () => {
        // The mark is npm's, not a script: [read] fsevents declares none (the spec above says so), and only this entry says it has
        // one. The three that npm's allow-scripts warning names at `npm ci` on macOS (the spec above quotes it; on Linux `fsevents`,
        // `os: darwin`, is not installed). A package with the mark that comes, or one that goes, changes what that warning says,
        // and with it the `npm ci` row of CLAUDE.md. esbuild came with P2-1 (`postinstall: node install.js`); npm 11.16.0 ran it [executed
        // 2026-11-30: it had put the native binary at node_modules/esbuild/bin/esbuild]; esbuild's own code finds the platform
        // package npm installs as an optional dependency [read: lib/main.js, generateBinPath]; a run without it was not tried.
        type Entry = { hasInstallScript?: unknown };
        const { packages } = JSON.parse(read('package-lock.json')) as { packages: Record<string, Entry> };
        const withScript = Object.entries(packages).filter(([, entry]) => entry.hasInstallScript === true).map(([path]) => path);
        expect(withScript, 'entries with an install script; the npm ci row of CLAUDE.md names them').toEqual([
            'node_modules/@vscode/vsce-sign',
            'node_modules/esbuild',
            'node_modules/fsevents'
        ]);
    });
});

describe('.vscodeignore', () => {
    it('lists package-lock.json explicitly', () => {
        // vsce leaves the lockfile out on its own; listing it keeps the package free of it if that default changes.
        expect(ignores('.vscodeignore', 'package-lock.json')).toBe(true);
    });

    it('keeps the tests, the loop tooling and the docs out of the package', () => {
        // What P0-1 listed. `npx vsce ls` is still the proof; this only catches a deleted line.
        const entries = [
            'src/**',
            'out/test/**',
            'scripts/**',
            'handoff/**',
            'CLAUDE.md',
            'GOTCHAS.md',
            'BACKLOG.md',
            'vitest.config.mts',
            'eslint.config.mjs'
        ];
        for (const entry of entries) {
            expect(ignores('.vscodeignore', entry), entry).toBe(true);
        }
    });

    it('names the two folders that a lane worktree holds as symlinks, beside what is in them', () => {
        // `scripts/lanes.sh` makes `.vscode-test` and `handoff` symlinks in every lane worktree, and vsce 4 counts a
        // folder that is a symlink as one file: `folder/**` then hides its contents but not the entry. [executed
        // 2026-11-29] `npx vsce ls` listed both and `npm run package` failed in the secret scan with `EISDIR`; with
        // 2.32.0 the same tree listed neither and was packaged. A line that names the folder is what hides the entry.
        for (const folder of ['.vscode-test', 'handoff']) {
            expect(ignores('.vscodeignore', folder), `the folder itself: ${folder}`).toBe(true);
            expect(ignores('.vscodeignore', `${folder}/**`), `what is in it: ${folder}`).toBe(true);
        }
    });

    it('keeps a log file out, as .gitignore does: vsce reads no .gitignore (INFRA-14)', async () => {
        // vsce walks the folder and filters it with .vscodeignore and its own defaults, which name `npm-debug.log` alone
        // [read: vsce 4.1.1, out/package.js]; `npm test > test.log` at the root would ship without this line.
        expect(ignores('.gitignore', '*.log')).toBe(true);
        expect(ignores('.vscodeignore', '*.log')).toBe(true);
        // [executed 2026-12-02, vsce 4.1.1] With `*.log` alone vsce listed `media/run.log`: to it the line names the root's
        // files, where git reads it at any depth.
        expect(ignores('.vscodeignore', '**/*.log')).toBe(true);
        // vsce's own listing of a folder of the spec's own, holding this .vscodeignore and a log at the root and below it.
        const folder = mkdtempSync(join(tmpdir(), 'vscodeignore-'));
        try {
            writeFileSync(join(folder, 'package.json'), JSON.stringify({ name: 'x', publisher: 'x', version: '0.0.0', engines: { vscode: '^1.74.0' } }));
            writeFileSync(join(folder, '.vscodeignore'), read('.vscodeignore'));
            writeFileSync(join(folder, 'README.md'), 'x');
            writeFileSync(join(folder, 'test.log'), 'x');
            mkdirSync(join(folder, 'media'));
            writeFileSync(join(folder, 'media', 'run.log'), 'x');
            const files = await listFiles({ cwd: folder, packageManager: PackageManager.None });
            expect([...files].sort()).toEqual(['README.md', 'package.json']);
        } finally {
            rmSync(folder, { recursive: true, force: true });
        }
    }, 30_000);

    // The lines of .vscodeignore without a slash: to vsce each names a file at the root alone, where git reads it at any depth.
    // They are read from the file, so that one added is a row below without being listed here. A negation is no row: the one there
    // is, `!out/extension.js`, names a file.
    const linesWithoutSlash = (): string[] =>
        read('.vscodeignore').split('\n').map((line) => line.trim())
            .filter((line) => line !== '' && !line.startsWith('#') && !line.startsWith('!') && !line.includes('/'));
    /** vsce's listing of a folder of the spec's own: this .vscodeignore, a manifest, a readme and the files given. */
    async function listing(files: string[]): Promise<string[]> {
        const folder = mkdtempSync(join(tmpdir(), 'vscodeignore-'));
        try {
            writeFileSync(join(folder, 'package.json'), JSON.stringify({ name: 'x', publisher: 'x', version: '0.0.0', engines: { vscode: '^1.74.0' } }));
            writeFileSync(join(folder, '.vscodeignore'), read('.vscodeignore'));
            writeFileSync(join(folder, 'README.md'), 'x');
            for (const file of files) {
                mkdirSync(dirname(join(folder, file)), { recursive: true });
                writeFileSync(join(folder, file), 'x');
            }
            const listed = await listFiles({ cwd: folder, packageManager: PackageManager.None });
            return [...listed].sort();
        } finally {
            rmSync(folder, { recursive: true, force: true });
        }
    }

    it('has a row for every line without a slash: the three INFRA-145 names and a dot-name are among them', () => {
        // A row that is not collected fails nothing: this holds the rows to the file.
        const lines = linesWithoutSlash();
        for (const named of ['*.vsix', 'bun.lock', 'package-lock.json', '.vscode-test']) {
            expect(lines, named).toContain(named);
        }
    });

    it.each(linesWithoutSlash())('keeps a file out from below the root as from it: %s (INFRA-145)', async (line) => {
        // [executed 2026-12-02, vsce 4.1.1] `*.log` alone let `media/run.log` ship (the spec above): a line without a slash is
        // the root's alone to vsce. So each has a `**/` twin, or is held by vsce's own defaults, which name `**/*.vsix` [read: its
        // out/package.js, defaultIgnore]. The file is the line's name with `*` read as `x`, at the root and one and two folders
        // below it: a twin written `*/` covers the first of those and not the second.
        const name = line.replace(/\*/g, 'x');
        expect(await listing([name, `sub/${name}`, `sub/deeper/${name}`]), line).toEqual(['README.md', 'package.json']);
    }, 30_000);
});

describe('ignore files', () => {
    it('are read as git and vsce read them: the last line that names a file decides', () => {
        const text = '# bun.lock\n\n  bun.lock \n!out\n!package-lock.json\nout';
        expect(ignoring(text, 'bun.lock')).toBe(true); // a comment is no line, and the spaces do not count
        expect(ignoring(text, 'package-lock.json')).toBe(false); // negated after it was ignored
        expect(ignoring(text, 'out')).toBe(true); // ignored after it was negated
        expect(ignoring(text, 'coverage')).toBe(false); // never named
    });

    it('negate only the bundle in .vscodeignore (out/*.js up to P2-1), nothing in .gitignore', () => {
        // A negation lets files back in, and a broad one (`!out/**`, `!*.lock`) undoes guarded lines without naming
        // them, so the lists are exact.
        const negations = (file: string): string[] =>
            read(file).split('\n').map((line) => line.trim()).filter((line) => line.startsWith('!'));
        expect(negations('.vscodeignore')).toEqual(['!out/extension.js']);
        expect(negations('.gitignore')).toEqual([]);
    });
});

// INFRA-185. The first run of the gate on Windows read sources and docs with CRLF — the runner's git checks out with `core.autocrlf` —, and
// the specs that read them line by line, or a line with its `\n`, were red for it (CI run 47090259084). `.gitattributes` has every text
// file checked out with LF on every system; git's own answer for a source, a doc and the binary icon says the rule is the one in force.
describe('.gitattributes', () => {
    it('checks every text file out with LF, whatever the system: its first rule, which git applies to a source and a doc and not to the icon', () => {
        const rules = read('.gitattributes').split('\n').map((line) => line.trim()).filter((line) => line !== '' && !line.startsWith('#'));
        expect(rules[0]).toBe('* text=auto eol=lf');
        const attributes = execFileSync('git', ['check-attr', 'text', 'eol', '--', 'src/extension.ts', 'GOTCHAS.md'], { cwd: root, encoding: 'utf8' });
        expect(attributes.split('\n').filter((line) => line !== '')).toEqual([
            'src/extension.ts: text: auto', 'src/extension.ts: eol: lf', 'GOTCHAS.md: text: auto', 'GOTCHAS.md: eol: lf',
        ]);
        // `text=auto` leaves a file git finds binary as it is
        const icon = execFileSync('git', ['ls-files', '--eol', '--', 'leetcode.png'], { cwd: root, encoding: 'utf8' });
        expect(icon).toMatch(/^i\/-text\s+w\/-text\s/);
    });
});
