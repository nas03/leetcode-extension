import { readdirSync, readFileSync } from 'fs';
import { relative, resolve } from 'path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * `tsconfig.node16.json` (INFRA-148). The extension runs in the extension host of the oldest VS Code `engines.vscode` admits, on
 * Node v16.14.2 (VS Code 1.74.0), while `@types/node` follows the Node of the tooling, 22 (manifest.test.ts): `tsconfig.json` so
 * accepts in the extension's own sources a call that exists from Node 17 on, and esbuild's `--target=node16` lowers syntax, not
 * APIs. That file compiles those sources against the types of Node 16 instead, and `npm run check` runs it (`npm run
 * compile:node16`). The first four specs hold the file to what it reads; the last four run the compile in this process, as the
 * file has it and with a source of the spec's own that calls what Node 16 lacks.
 */

/** The fields of the file these specs read. */
interface Config {
    extends?: string;
    compilerOptions: Record<string, unknown>;
    files: string[];
}

interface Manifest {
    scripts: Record<string, string>;
}

// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const root = resolve(__dirname, '..', '..', '..');
const read = (file: string): string => readFileSync(resolve(root, file), 'utf8');
/** A path of the tree as it is written from the root, with `/` on every system. */
const slashed = (path: string): string => relative(root, path).split('\\').join('/');
const text = (diagnostic: ts.Diagnostic): string => ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ');

/** Every file under `folder`, at any depth, whose name ends in one of `extensions`. */
function filesUnder(folder: string, extensions: string[]): string[] {
    return readdirSync(resolve(root, folder), { recursive: true, encoding: 'utf8' })
        .map((name) => slashed(resolve(root, folder, name)))
        .filter((path) => extensions.some((extension) => path.endsWith(extension)))
        .sort();
}

/** A tsconfig file as the compiler reads it, comments allowed: its fields, and what they resolve to. */
function readConfig(file: string): { raw: Record<string, unknown>; parsed: ts.ParsedCommandLine; errors: ts.Diagnostic[] } {
    const path = resolve(root, file);
    const loaded = ts.readConfigFile(path, ts.sys.readFile);
    const parsed = ts.parseJsonConfigFileContent(loaded.config, ts.sys, root, undefined, path);
    return { raw: loaded.config, parsed, errors: [loaded.error, ...parsed.errors].filter((error) => error !== undefined) as ts.Diagnostic[] };
}

/**
 * The compile `config` describes, on `rootNames` and `extra` — files of the spec's own, served from memory and written nowhere.
 * What the compiler reports, and the files it read.
 */
function compile(config: ts.ParsedCommandLine, rootNames: string[], extra: Record<string, string> = {}): { diagnostics: readonly ts.Diagnostic[]; sources: string[] } {
    // A path is looked up as it is given and in lower case: the compiler's own keys are lower-cased where the file system is.
    const served = new Map(Object.entries(extra).flatMap(([path, content]) => {
        const full = resolve(root, path);
        return [[full, content], [full.toLowerCase(), content]] as const;
    }));
    const content = (path: string): string | undefined => served.get(path) ?? served.get(path.toLowerCase());
    const host = ts.createCompilerHost(config.options);
    const { fileExists, readFile, getSourceFile } = host;
    host.getCurrentDirectory = () => root;
    host.fileExists = (path) => content(path) !== undefined || fileExists(path);
    host.readFile = (path) => content(path) ?? readFile(path);
    host.getSourceFile = (path, languageVersionOrOptions, onError, shouldCreateNewSourceFile) =>
        content(path) === undefined
            ? getSourceFile(path, languageVersionOrOptions, onError, shouldCreateNewSourceFile)
            : ts.createSourceFile(path, content(path) ?? '', languageVersionOrOptions, true);
    const program = ts.createProgram([...rootNames, ...Object.keys(extra).map((path) => resolve(root, path))], config.options, host);
    return { diagnostics: ts.getPreEmitDiagnostics(program), sources: program.getSourceFiles().map((source) => slashed(source.fileName)).sort() };
}

const manifest = JSON.parse(read('package.json')) as Manifest;
const floor = readConfig('tsconfig.node16.json');
const { extends: extended, compilerOptions, files } = floor.raw as unknown as Config;
const base = readConfig('tsconfig.json');

/**
 * A source of `src/` that calls what no Node 16 has, each in the way it is reached — an export of a module (Node 18.14's), a global
 * (17.0's), a member of a global (20.16's and 22.3's) —, beside what Node 16 has. (Not `util.parseArgs`, which is 16.17's as well as
 * 18.3's: it is missing from the floor's v16.14.2 and from the types of 16.18.126, but from no other Node 16.)
 */
const mutant = 'src/node16-mutant.ts';
const mutantText = [
    "import { availableParallelism } from 'os';",
    "import { format, promisify } from 'util';",
    'export const node16 = [format, promisify, process.exit];',
    'export const newer = [availableParallelism, structuredClone, process.getBuiltinModule];'
].join('\n');

describe('the compile against the types of Node 16 (tsconfig.node16.json, INFRA-148)', () => {
    it('is in the gate: `npm run check` runs `npm run compile:node16`, which compiles tsconfig.node16.json', () => {
        expect(manifest.scripts['compile:node16']).toBe('tsc -p ./tsconfig.node16.json');
        expect(manifest.scripts.check.split(' && ')).toContain('npm run compile:node16');
    });

    it('compiles `src/` without `src/test`, and nothing else: the extension\'s own sources are all it reads of the tree', () => {
        // Every file a call could go into — a new one is matched as the old ones are —, and no file of the tooling, which runs on
        // Node 22 and may call what Node 22 has. What a folder of `include` matches: .ts and .tsx (.d.ts ends in .ts); a .json file
        // is in the compile only where a source imports it, and never among these names. The entry of the types (the spec after this
        // one) is the one file of the compile outside `src/`.
        const own = filesUnder('src', ['.ts', '.tsx']).filter((path) => !path.startsWith('src/test/'));
        expect(floor.parsed.fileNames.map(slashed).sort()).toEqual([...own, 'node_modules/node16-types/index.d.ts'].sort());
        expect(floor.errors.map(text)).toEqual([]);
    });

    it('is the compile of `tsconfig.json` but for two options: `noEmit`, and no package of node_modules/@types loaded whole', () => {
        const options = floor.parsed.options as Record<string, unknown>;
        const ofBase = base.parsed.options as Record<string, unknown>;
        const same = (key: string): boolean => JSON.stringify(options[key]) === JSON.stringify(ofBase[key]);
        expect(extended).toBe('./tsconfig.json');
        expect(compilerOptions).toEqual({ noEmit: true, types: [] });
        // `configFilePath` is each file's own name, no option of the compile.
        const differing = [...new Set([...Object.keys(options), ...Object.keys(ofBase)])].filter((key) => key !== 'configFilePath' && !same(key));
        expect(differing.sort()).toEqual(['noEmit', 'types']);
    });

    it('names the entry of Node 16\'s types: `@types/node` at 16, installed outside node_modules/@types', () => {
        // `tsconfig.json` loads every package of node_modules/@types whole, imported or not, so a second copy of the Node types there
        // is in every compile — and the spec before the last one says what that would hide. The alias lives beside that folder
        // (`node16-types`, package.json; its major is pinned in manifest.test.ts, and .github/dependabot.yml's rule follows the pin).
        const installed = JSON.parse(read('node_modules/node16-types/package.json')) as { name: string; version: string };
        expect(files).toEqual(['./node_modules/node16-types/index.d.ts']);
        expect([installed.name, installed.version.startsWith('16.')], `${installed.name}@${installed.version}`).toEqual(['@types/node', true]);
    });

    it('compiles as it stands — nothing to report —, and of node_modules/@types the types of VS Code alone are in it', () => {
        const { diagnostics, sources } = compile(floor.parsed, floor.parsed.fileNames);
        expect(diagnostics.map(text)).toEqual([]);
        expect(sources.filter((path) => path.includes('node_modules/@types/'))).toEqual(['node_modules/@types/vscode/index.d.ts']);
        expect(sources).toContain('node_modules/node16-types/index.d.ts');
    }, 20_000);

    it('refuses a source that calls what Node 16 lacks — an export of a module, a global, a member of a global — and nothing else in it', () => {
        const { diagnostics } = compile(floor.parsed, floor.parsed.fileNames, { [mutant]: mutantText });
        // The code and what it points at: the name of each call, and no diagnostic on the line above it, which Node 16 has.
        const pointedAt = (diagnostic: ts.Diagnostic): string => mutantText.slice(diagnostic.start, (diagnostic.start ?? 0) + (diagnostic.length ?? 0));
        expect(diagnostics.map((diagnostic) => [diagnostic.code, pointedAt(diagnostic)])).toEqual([
            [2305, 'availableParallelism'], // no exported member
            [2304, 'structuredClone'], // cannot find name
            [2339, 'getBuiltinModule'] // no such property
        ]);
    }, 20_000);

    it('which `tsconfig.json` accepts: the same source compiles against the Node types of the tooling', () => {
        // The Why of the item, run: the main compile is green on a call the floor\'s host cannot make.
        expect(compile(base.parsed, [], { [mutant]: mutantText }).diagnostics.map(text)).toEqual([]);
    }, 20_000);

    it('which `tsconfig.json` does not: it loads every package of node_modules/@types whole, imported or not, which is why these types live outside it', () => {
        // [executed 2026-12-02, eight packages] All of node_modules/@types is in the compile of `tsconfig.json` on a source that
        // names none of them. With `skipLibCheck`, as `tsconfig.json` has it, a second copy of the Node types among them is
        // reported by nothing: 375 diagnostics with library checks on, none without — so the alias's place is held here, not there.
        const { sources } = compile(base.parsed, [], { [mutant]: mutantText });
        const types = readdirSync(resolve(root, 'node_modules/@types')).sort();
        expect(types.length).toBeGreaterThan(1);
        for (const name of types) {
            expect(sources.some((path) => path.startsWith(`node_modules/@types/${name}/`)), name).toBe(true);
        }
        expect(sources.some((path) => path.startsWith('node_modules/node16-types/'))).toBe(false);
    }, 20_000);
});
