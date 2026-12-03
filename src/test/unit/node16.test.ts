import { ESLint } from 'eslint';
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
    // A path is looked up as it is given and in lower case: the compiler's own keys are lower-cased where the file system is. On
    // Windows it asks with `/` where `resolve` writes `\` (CI run 47090259084: `File 'D:/a/…/src/node16-mutant.ts' not found`), so
    // each path is served with `/` too (INFRA-185).
    const forms = (full: string): string[] => [full, full.split('\\').join('/')].flatMap((path) => [path, path.toLowerCase()]);
    const served = new Map(Object.entries(extra).flatMap(([path, content]) => forms(resolve(root, path)).map((form) => [form, content] as const)));
    const content = (path: string): string | undefined => served.get(path) ?? served.get(path.toLowerCase());
    const host = ts.createCompilerHost(config.options);
    const { fileExists, readFile, getSourceFile, directoryExists } = host;
    // The folders of those files are told of as existing too, in either form: a package served from memory is imported, and a
    // triple-slash reference in one of its files resolved, as one on disk would be (INFRA-154).
    const servedFolders = new Set(Object.keys(extra).flatMap((path) => forms(resolve(root, path, '..'))));
    host.getCurrentDirectory = () => root;
    host.fileExists = (path) => content(path) !== undefined || fileExists(path);
    host.directoryExists = (path) => servedFolders.has(path) || (directoryExists?.(path) ?? false);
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

/**
 * What a file of that compile brings in besides its own code (INFRA-154). That compile refuses a typed call of what Node 16 lacks, and
 * only that: each of these lets a call pass it, as does a file of the tree that the compile is not to read. A module declared in the file
 * (`declare module 'util' {…}`, in a `.d.ts` or a `.ts`), the global scope augmented (`declare global {…}`), a file that is no module —
 * its declarations go into the global scope, where one named as the types of Node name theirs merges with them — and a triple-slash
 * reference, which brings a file, a package of types (`types="node"`: the tooling's) or a library into the compile. Nothing of these in a
 * file that is a module and keeps to itself.
 */
function bringsIn(path: string, text: string): string[] {
    const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
    const found: string[] = [];
    const visit = (node: ts.Node): void => {
        // `declare global {…}` and `global {…}` carry the flag; a namespace named so carries none.
        if (ts.isModuleDeclaration(node)) {
            if (ts.isStringLiteral(node.name)) found.push(`declares module '${node.name.text}'`);
            else if (node.flags & ts.NodeFlags.GlobalAugmentation) found.push('augments the global scope');
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    if (!ts.isExternalModule(source)) found.push("is no module: its declarations are the global scope's");
    const { referencedFiles, typeReferenceDirectives, libReferenceDirectives } = source;
    if (referencedFiles.length + typeReferenceDirectives.length + libReferenceDirectives.length > 0) found.push('has a triple-slash reference');
    return found;
}

describe('the routes around that compile that its types do not see (INFRA-154)', () => {
    /** The one file `tsconfig.node16.json` names beside the sources: the entry of Node 16's types. */
    const typesEntry = floor.parsed.fileNames.filter((name) => name.includes('node16-types'));
    /** A call of what no Node 16 has, alone in its file. */
    const call = "export const newer = process.getBuiltinModule('fs');";
    /** `process` given the member, as the types of Node 16 name it, `NodeJS.Process`; in a `.d.ts` it is ambient without `declare`. */
    const nodeProcess = 'namespace NodeJS {\n    interface Process {\n        getBuiltinModule(id: string): unknown;\n    }\n}';
    /** The global scope, augmented with it, by a file that is a module. */
    const augmented = `export {};\ndeclare global {\n    ${nodeProcess}}\n`;
    /** `util` given the member that the floor's v16.14.2 lacks, declared by a file that is a module. */
    const declared = "declare module 'util' {\n    export function parseArgs(args: string[]): void;\n}";
    const uses = "import { parseArgs } from 'util';\nexport const args = [parseArgs([])];";

    describe('ESLint, run as `npm run lint` runs it, on sources of the spec\'s own', () => {
        const eslint = new ESLint({ cwd: root });
        /** The rules that report on `code` were it at `filePath`: one name per problem. */
        const rulesOn = async (filePath: string, code: string): Promise<(string | null)[]> =>
            (await eslint.lintText(code, { filePath })).flatMap((result) => result.messages.map((message) => message.ruleId));

        it('is in the gate: `npm run check` runs `npm run lint`', () => {
            expect(manifest.scripts.check.split(' && ')).toContain('npm run lint');
        });

        it.each([
            ['a `require()`', "export const os = require('os');", '@typescript-eslint/no-require-imports'],
            ['`import os = require(…)`', "import os = require('os');\nexport const x = os;", '@typescript-eslint/no-require-imports'],
            ['a `require` made by `createRequire`', "import { createRequire } from 'module';\nexport const os = createRequire(__filename)('os');", 'no-restricted-imports'],
            ['`module` by a namespace import', "import * as mod from 'module';\nexport const os = mod.createRequire(__filename)('os');", 'no-restricted-imports'],
            ['`createRequire` from `node:module`, under another name', "import { createRequire as cr } from 'node:module';\nexport const os = cr(__filename)('os');", 'no-restricted-imports'],
            ['a `require` reached through `process.mainModule`', "export const os = process.mainModule?.require('os');", 'no-restricted-properties'],
            ['the same, written `process[\'mainModule\']`', "export const os = process['mainModule']?.require('os');", 'no-restricted-properties'],
            ['a `@ts-ignore`', "// @ts-ignore\nexport const x: number = 'a';", '@typescript-eslint/ban-ts-comment'],
            ['a `@ts-nocheck`', "// @ts-nocheck\nexport const x: number = 'a';", '@typescript-eslint/ban-ts-comment'],
            ['a `@ts-expect-error`, with a description', "// @ts-expect-error why\nexport const x: number = 'a';", '@typescript-eslint/ban-ts-comment'],
        ])('refuses %s in the extension\'s own sources, by one rule', async (_, code, rule) => {
            expect(await rulesOn('src/probe.ts', code)).toEqual([rule]);
        });

        it.each([
            ['a `require` made by `createRequire`', "import { createRequire } from 'module';\nexport const os = createRequire(__filename)('os');"],
            ['a `require` reached through `process.mainModule`', "export const os = process.mainModule?.require('os');"],
            ['a `@ts-expect-error`, with a description', "// @ts-expect-error why\nexport const x: number = 'a';"],
        ])('reports nothing on %s in a spec of src/test, where the block stops', async (_, code) => {
            expect(await rulesOn('src/test/unit/probe.ts', code)).toEqual([]);
        });

        it('covers by its `files` the other names a source can have: `.tsx`, `.mts` and `.cts`', async () => {
            const code = "import { createRequire } from 'module';\nexport const os = createRequire(__filename)('os');";
            for (const extension of ['tsx', 'mts', 'cts']) {
                expect(await rulesOn(`src/probe.${extension}`, code), extension).toEqual(['no-restricted-imports']);
            }
        });

        it('reports nothing on a `require` reached under another name, which is left open on purpose: a cast to `any` is the visible way around the types', async () => {
            expect(await rulesOn('src/probe.ts', "const p = process;\nexport const os = p.mainModule?.require('os');")).toEqual([]);
            expect(await rulesOn('src/probe.ts', "const { createRequire } = await import('module');\nexport const os = createRequire(__filename)('os');")).toEqual([]);
        });

        it('reports nothing on a source that keeps to typed imports', async () => {
            expect(await rulesOn('src/probe.ts', "import { format } from 'util';\nexport const x = format('%s', 1);")).toEqual([]);
        });
    });

    describe('the Why of the item, run: each route passes both compiles', () => {
        /** What each compile reports on `files` of the spec's own, each with the types it reads: Node 16\'s, then the tooling\'s. */
        const reports = (files: Record<string, string>): string[][] => [
            compile(floor.parsed, typesEntry, files).diagnostics.map(text),
            compile(base.parsed, [], files).diagnostics.map(text)
        ];

        it.each([
            ['a `require()` is `any` to the compiler', { [mutant]: "export const args = [require('os').availableParallelism(), require('util').parseArgs([])];" }],
            ['a `require` made by `createRequire`', { [mutant]: "import { createRequire } from 'module';\nconst require16 = createRequire(__filename);\nexport const args = [require16('os').availableParallelism(), require16('util').parseArgs([])];" }],
            ['a `require` reached through `process.mainModule`', { [mutant]: "export const args = [process.mainModule?.require('os').availableParallelism()];" }],
            ['a `@ts-ignore`', { [mutant]: "// @ts-ignore\nimport { availableParallelism } from 'os';\nexport const x = availableParallelism();" }],
            ['a `@ts-nocheck`', { [mutant]: `// @ts-nocheck\n${mutantText}` }],
            ['a `@ts-expect-error` on a line that has an error under the tooling\'s types too', { [mutant]: "declare let n: number;\n// @ts-expect-error why\nexport const newer = [(n = 'a'), structuredClone(1), process.getBuiltinModule('fs')];" }],
            ['a module declared in a `.d.ts`', { 'src/augmented.d.ts': declared, [mutant]: uses }],
            ['a module declared in a `.ts`', { 'src/augmented.ts': `import 'util';\n${declared}\nexport {};\n`, [mutant]: uses }],
            ['the global scope augmented', { 'src/augmented.ts': augmented, [mutant]: call }],
            ['a `.d.ts` that is no module', { 'src/globals.d.ts': `declare ${nodeProcess}`, [mutant]: call }],
            ['a `.ts` that is no module', { 'src/globals.ts': `declare ${nodeProcess}`, [mutant]: call }],
            ['a triple-slash reference to the tooling\'s types of Node', { [mutant]: `/// <reference types="node" />\n${mutantText}` }],
            ['a triple-slash reference to a file outside src/', { 'globals.d.ts': `declare ${nodeProcess}`, [mutant]: `/// <reference path="../globals.d.ts" />\n${call}` }],
            ['an import from outside src/', { 'types/globals.d.ts': augmented, [mutant]: `import '../types/globals';\n${call}` }],
            ['a package\'s types that reference Node\'s types', {
                'node_modules/probe/index.d.ts': '/// <reference types="node" />\nexport const x: number = 1;\n',
                [mutant]: "import { x } from 'probe';\nexport const newer = [x, process.getBuiltinModule('fs')];"
            }],
        ])('%s', (_, files) => {
            expect(reports(files)).toEqual([[], []]);
        }, 20_000);

        it('— save `@ts-expect-error` on a line the tooling\'s types find clean, which the compile of tsconfig.json refuses: an unused directive', () => {
            const files = { [mutant]: "// @ts-expect-error why\nimport { availableParallelism } from 'os';\nexport const x = availableParallelism();" };
            expect(reports(files)).toEqual([[], ["Unused '@ts-expect-error' directive."]]);
        }, 20_000);
    });

    describe('the guard: what the compile reads, and what each file of it brings in', () => {
        /**
         * What the compile may read besides the extension's own sources: the libraries, the types of VS Code, those of Node 16 under their
         * alias, and the types of what the sources import. Nothing under an `@types` folder, at any depth, but the types of VS Code at the
         * top of node_modules: the tooling's types of Node come in so, and another copy of VS Code's than the floor's would. What a
         * package's own types declare of the global scope is not read: a package is a human's decision.
         */
        const allowed = (path: string): boolean =>
            path.startsWith('node_modules/') && (!path.includes('/@types/') || path.startsWith('node_modules/@types/vscode/'));
        /**
         * What is wrong with what the compile reads with `files` of the spec's own added: a file it may not read, or what an own source
         * brings in. The whole tree for `wholeTree`; Node 16's types alone otherwise, for what a row asks of is in its own files.
         */
        const around = (files: Record<string, string> = {}, wholeTree = false): string[] =>
            compile(floor.parsed, wholeTree ? floor.parsed.fileNames : typesEntry, files).sources.flatMap((path) => {
                // Data a source imports: nothing is declared in it.
                if (path.startsWith('src/') && path.endsWith('.json')) return [];
                const ownSource = path.startsWith('src/') && !path.startsWith('src/test/');
                return ownSource ? bringsIn(path, files[path] ?? read(path)).map((found) => `${path} ${found}`)
                    : allowed(path) ? [] : [`${path} is read`];
            });
        const script = "is no module: its declarations are the global scope's";

        it('finds nothing wrong as the tree stands: the compile reads the extension\'s own sources, each bringing nothing in, and of the tree nothing else', () => {
            expect(around({}, true)).toEqual([]);
        }, 20_000);

        it.each([
            [[`src/augmented.d.ts declares module 'util'`, `src/augmented.d.ts ${script}`], 'a `.d.ts` that declares a module', { 'src/augmented.d.ts': `${declared}\n` }],
            [['src/augmented.ts declares module \'util\''], 'a `.ts` that declares a module', { 'src/augmented.ts': `import 'util';\n${declared}\nexport {};\n` }],
            [['src/augmented.d.ts declares module \'untyped\''], 'a module declared in shorthand', { 'src/augmented.d.ts': "declare module 'untyped';\nexport {};\n" }],
            [['src/augmented.ts augments the global scope'], 'the global scope augmented', { 'src/augmented.ts': augmented }],
            [['src/augmented.ts augments the global scope'], 'the same by `global {…}`, without `declare`', { 'src/augmented.ts': augmented.replace('declare global', 'global') }],
            [[`src/globals.d.ts ${script}`], 'a `.d.ts` that is no module', { 'src/globals.d.ts': `declare ${nodeProcess}` }],
            [[`src/globals.ts ${script}`], 'a `.ts` that is no module', { 'src/globals.ts': `declare ${nodeProcess}` }],
            [['globals.d.ts is read', 'src/node16-mutant.ts has a triple-slash reference'], 'a triple-slash reference to a file outside src/', { 'globals.d.ts': `declare ${nodeProcess}`, [mutant]: `/// <reference path="../globals.d.ts" />\n${call}` }],
            [['src/node16-mutant.ts has a triple-slash reference'], 'a triple-slash reference to a library', { [mutant]: `/// <reference lib="es2022" />\n${call}` }],
            [['types/globals.d.ts is read'], 'an import from outside src/', { 'types/globals.d.ts': augmented, [mutant]: `import '../types/globals';\n${call}` }],
            [['src/test/unit/probe.ts is read'], 'a spec, added to the compile', { 'src/test/unit/probe.ts': 'export const x = 1;\n' }],
            [[], 'a namespace named `global`, in a module', { 'src/own.ts': 'export {};\nnamespace global {\n    export const x = 1;\n}\n' }],
            [[], 'a `.d.ts` that is a module and exports a type of its own', { 'src/own.d.ts': 'export interface Own {\n    a: number;\n}\n' }],
            [[], 'a module with an ambient declaration of its own', { 'src/own.ts': "import { format } from 'util';\ndeclare const own: string;\nexport const x = [format, own];\n" }],
            [[], 'data in a `.json` under src/, which a source imports', { 'src/data.json': '{"a": 1}\n', [mutant]: "import data from './data.json';\nexport const x = [data.a];" }],
        ])('answers %j on %s', (red, _, files) => {
            expect(around(files)).toEqual(red);
        }, 20_000);

        it('answers the reference and every file of those types as read, on a triple-slash reference to the tooling\'s types of Node', () => {
            const red = around({ [mutant]: `/// <reference types="node" />\n${mutantText}` });
            expect(red[red.length - 1]).toBe('src/node16-mutant.ts has a triple-slash reference');
            expect(red.length).toBeGreaterThan(20);
            expect(red.slice(0, -1).every((line) => line.startsWith('node_modules/@types/node/') && line.endsWith(' is read'))).toBe(true);
        }, 20_000);

        it('answers every file of the tooling\'s types as read on a package whose types reference them, which a source imports', () => {
            const red = around({
                'node_modules/probe/index.d.ts': '/// <reference types="node" />\nexport const x: number = 1;\n',
                [mutant]: "import { x } from 'probe';\nexport const newer = [x, process.getBuiltinModule('fs')];"
            });
            expect(red.length).toBeGreaterThan(20);
            expect(red.every((line) => line.startsWith('node_modules/@types/node/') && line.endsWith(' is read'))).toBe(true);
        }, 20_000);

        it('allows under node_modules no package of an `@types` folder, at any depth, but the types of VS Code at its top', () => {
            const read = [
                'node_modules/@types/vscode/index.d.ts',
                'node_modules/@types/node/index.d.ts',
                'node_modules/probe/node_modules/@types/node/index.d.ts',
                'node_modules/probe/node_modules/@types/vscode/index.d.ts',
                'node_modules/node16-types/index.d.ts',
                'node_modules/axios/index.d.ts',
                'node_modules/typescript/lib/lib.es5.d.ts'
            ];
            expect(read.filter(allowed)).toEqual([
                'node_modules/@types/vscode/index.d.ts',
                'node_modules/node16-types/index.d.ts',
                'node_modules/axios/index.d.ts',
                'node_modules/typescript/lib/lib.es5.d.ts'
            ]);
        });
    });
});
