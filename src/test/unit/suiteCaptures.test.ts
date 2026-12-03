import { readdirSync, readFileSync } from 'fs';
import { resolve, sep } from 'path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// BACKLOG P2-378. The suite reads LeetCode's captured answers through `src/test/suite/captured.ts` (P2-195): `captured(file)` and
// `capturedCrawler(slug)` read a capture of `src/test/unit/responses/` for a spec file. Up to P2-195 three spec files had a reader of its
// own; since, a spec file added to the suite — or one of those — can read a capture inline again, and the gate stays green: the duplication
// P2-195 took out is back, and nothing is red. So every TypeScript file of `src/test/suite` — each `.ts`, at any depth — is read here as
// TypeScript, as `src/test/unit/suiteUntitled.test.ts` reads the folder, and a string of a file but the helper's own that names the folder of
// the captures (`unit/responses`) is red: a string literal — an import's path among them, for a capture imported as a module is read inline
// too —, a template with no substitution, or the head, a middle or the tail of a template with. A comment is no string: three spec files
// name the folder in a comment, which stays. The problem list's pages are read for three spec files by `src/test/unit/capturedList.ts`, a
// module of its own as the helper is; the files that take it are tabled too (the item's Notes). A file asks a module by a static taking of
// it — an import, a re-export from it, `import x = require('…')` —, and each table is exactly the files that ask, so that a table changed
// alone is not "nothing found". Not seen: a path built of pieces — `path.join(__dirname, '..', 'unit', 'responses')` — or held in a name;
// the folder spelled with other separators; either module under another specifier than its own; a `require()` or an `import()`; a file
// outside the folder that reads a capture inline. This spec reads no capture: the names of captures its rows hold are the text of a reading
// on text of its own, each inside a longer string, so `captureHeaders.test.ts` reads this file as reading none.

// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const suite = resolve(__dirname, '..', 'suite');

/** The suite's one reader of a capture, `captured(file)` and `capturedCrawler(slug)` (BACKLOG P2-195). */
const HELPER = 'captured.ts';

/** How a file of the suite's folder names the helper's module in an import; a `.js` ending is read as `.ts`. */
const HELPER_MODULE = './captured';

/** How a spec file of the suite names `src/test/unit/capturedList.ts`, which reads the problem list's captured pages for it. */
const LIST_MODULE = '../unit/capturedList';

/** The folder of the captures, as a string of a path names it. */
const CAPTURES = 'unit/responses';

/**
 * The files that read a capture through the helper (BACKLOG P2-378) — every file of the suite that asks it, and no other, as a spec
 * holds. A spec file that reads no capture is not named here; that no file of the suite's folder names the folder of the captures in a
 * string, the helper's own alone excepted, is read from the folder by a spec of its own.
 */
const THROUGH_THE_HELPER = [
    'acceptance.test.ts',
    'debugExamples.test.ts',
    'runExamples.test.ts',
    'showHints.test.ts',
];

/** The files that take the problem list from the captures, through `src/test/unit/capturedList.ts` — every file of the suite that does, and no other, as a spec holds. */
const THROUGH_THE_LIST = [
    'acceptance.test.ts',
    'newFile.test.ts',
    'pickProblem.test.ts',
];

function parse(file: string, text: string): ts.SourceFile {
    return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
}

/** A file of the suite's folder, parsed; one that is not there is an error naming its path. */
function sourceOf(entry: string): ts.SourceFile {
    return parse(`src/test/suite/${entry}`, readFileSync(resolve(suite, entry), 'utf8'));
}

/** `node`'s place: its file and line. */
function at(source: ts.SourceFile, node: ts.Node): string {
    return `${source.fileName}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}`;
}

/**
 * Whether `node` is a piece of a string as the source writes it: a string literal, a template with no substitution, or the head, a middle
 * or the tail of a template with. A comment is none of these, whatever it holds.
 */
function isStringPiece(node: ts.Node): node is ts.StringLiteralLike | ts.TemplateHead | ts.TemplateMiddle | ts.TemplateTail {
    return ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node);
}

/** Where `source` names the folder of the captures in a string, each by its line; an import's path is a string too. */
function namesTheFolderIn(source: ts.SourceFile): string[] {
    const found: string[] = [];
    const visit = (node: ts.Node): void => {
        if (isStringPiece(node) && node.text.includes(CAPTURES)) {
            found.push(at(source, node));
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
}

/** The places in `text`, a TypeScript of the spec's own, that name the folder of the captures in a string. */
function namesTheFolderInText(text: string): string[] {
    return namesTheFolderIn(parse('probe.ts', text));
}

/**
 * The module `statement` takes, where it is a static taking of one at the top level of a file — an import, whatever names it takes, a
 * re-export from (`export { a } from '…'`, `export * from '…'`), or `import x = require('…')` —, by its specifier; else `undefined`.
 */
function moduleTaken(statement: ts.Statement): string | undefined {
    if (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) {
        return statement.moduleSpecifier !== undefined && ts.isStringLiteral(statement.moduleSpecifier) ? statement.moduleSpecifier.text : undefined;
    }
    if (ts.isImportEqualsDeclaration(statement) && ts.isExternalModuleReference(statement.moduleReference)) {
        return ts.isStringLiteral(statement.moduleReference.expression) ? statement.moduleReference.expression.text : undefined;
    }
    return undefined;
}

/** Whether `source` takes the module that a file of the suite spells `specifier` — whatever names it takes —, by a static taking of it. A `require()` and an `import()` are not read. */
function importsFrom(source: ts.SourceFile, specifier: string): boolean {
    return source.statements.some((statement) => {
        const taken = moduleTaken(statement);
        return taken === specifier || taken === `${specifier}.js`;
    });
}

describe("the suite's captures, read from its sources as TypeScript (BACKLOG P2-378)", () => {
    const entries = readdirSync(suite, { recursive: true, encoding: 'utf8' })
        .map((entry) => entry.split(sep).join('/'))
        .filter((entry) => entry.endsWith('.ts'))
        .sort();
    const every = entries.map(sourceOf);
    const pathsOf = (table: readonly string[]): string[] => table.map((entry) => `src/test/suite/${entry}`);

    it('reads the files that the helper and both tables name, and finds both modules asked in the suite', () => {
        expect(entries).toEqual(expect.arrayContaining([HELPER, ...THROUGH_THE_HELPER, ...THROUGH_THE_LIST]));
        // Not vacuous: were the reading blind to a module, or a table emptied, the specs after would say nothing of it
        expect(every.filter((source) => importsFrom(source, HELPER_MODULE)).length).toBeGreaterThan(0);
        expect(every.filter((source) => importsFrom(source, LIST_MODULE)).length).toBeGreaterThan(0);
    });

    it.each(THROUGH_THE_HELPER)('%s: reads its captures through the helper, naming the folder of the captures in no string', (entry) => {
        const source = sourceOf(entry);
        // A file that stops asking the helper altogether is not "nothing found": it changed its captures, and this table is to change with it
        expect(importsFrom(source, HELPER_MODULE), 'the helper is asked in this file').toBe(true);
        expect(namesTheFolderIn(source), 'a capture is read through captured(file) and capturedCrawler(slug) of src/test/suite/captured.ts')
            .toEqual([]);
    });

    // Every TypeScript file of the suite's folder, whatever its name — the spec files and the modules they share —, not a table's. The one
    // naming the folder is the helper's own, and that it is seen is the control: on the sources as they are the reading is not blind. A
    // file that reads a capture inline — changed, or added to the suite since — is red here before any table names it
    it('no file of the suite names the folder of the captures in a string but the helper', () => {
        const naming = every.flatMap((source) => namesTheFolderIn(source).map(() => source.fileName));
        expect(naming, 'a capture is read through captured(file) and capturedCrawler(slug) of src/test/suite/captured.ts')
            .toEqual(['src/test/suite/captured.ts']);
    });

    // Each table names the files that ask a module — all of them, and no other. A file that starts to ask it is added to the table, so
    // that one changed is not "nothing found"; one that stops is taken out
    it('the table names every file that asks the helper, and no other', () => {
        expect(every.filter((source) => importsFrom(source, HELPER_MODULE)).map((source) => source.fileName)).toEqual(pathsOf(THROUGH_THE_HELPER));
    });

    it('and the other every file that takes the problem list from the captures, and no other', () => {
        expect(every.filter((source) => importsFrom(source, LIST_MODULE)).map((source) => source.fileName)).toEqual(pathsOf(THROUGH_THE_LIST));
    });

    // The reading on text of its own: what names the folder of the captures — the first is the reader P2-195 took out of
    // debugExamples.test.ts —, and what only looks like it. The last two are the limit the item's Done when leaves: a path built of pieces
    it.each([
        ['the inline reader P2-195 took out of debugExamples.test.ts',
            "JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../src/test/unit/responses/live-examples-lru-cache.json'), 'utf8'))", ['probe.ts:1']],
        ['a string literal naming the folder alone', "const captures = path.resolve(__dirname, '../../../src/test/unit/responses');", ['probe.ts:1']],
        ['a double-quoted string', 'const captures = "../unit/responses";', ['probe.ts:1']],
        ['a template with no substitution', 'const file = `../unit/responses/live-hints-two-sum.json`;', ['probe.ts:1']],
        ['the head of a template with', 'path.resolve(__dirname, `../../../src/test/unit/responses/live-examples-${slug}.json`)', ['probe.ts:1']],
        ['the middle of a template with', 'path.resolve(base, `${root}/src/test/${name}/unit/responses/${file}`)', ['probe.ts:1']],
        ['the tail of a template with', 'path.resolve(base, `${root}/src/test/unit${name}/unit/responses`)', ['probe.ts:1']],
        ["an import's path: a capture imported as a module", "import hints from '../unit/responses/live-hints-two-sum.json';", ['probe.ts:1']],
        ["a string in a template's substitution", "const p = `${read('../unit/responses')}`;", ['probe.ts:1']],
        ['the folder named twice, on two lines', "const a = '../unit/responses';\nconst b = `${x}src/test/unit/responses`;", ['probe.ts:1', 'probe.ts:2']],
        ['the folder named in a line comment alone', '// src/test/unit/responses/combine-two-tables.json\nconst x = 1;', []],
        ['the folder named in a JSDoc and in a block comment, a quote in each', "/** '../unit/responses' */\n/* \"../unit/responses\" */\nconst x = 1;", []],
        ["a string naming the folder's parent alone, or a folder of another name", "const a = 'src/test/unit'; const b = '../unit/capturedList'; const c = path.join(root, 'responses');", []],
        ['the folder built of pieces: not seen', "const dir = path.join(__dirname, '..', 'unit', 'responses');", []],
        ['its two words joined as the file runs: not seen', "const dir = ['unit', 'responses'].join('/');", []],
    ])('%s: the folder of the captures is named where the row says', (_title, text, places) => {
        expect(namesTheFolderInText(text)).toEqual(places);
    });

    // What asks a module: a static taking of it at the top level, whatever names it takes — an import, a re-export from it, an
    // `import x = require`. Not seen: another spelling of its path, a re-export of a name already imported, a require() call, an import()
    it.each([
        ["import { captured } from './captured';", HELPER_MODULE, true],
        ["import { capturedCrawler as on } from './captured';", HELPER_MODULE, true],
        ["import * as captured from './captured.js';", HELPER_MODULE, true],
        ["export { captured } from './captured';", HELPER_MODULE, true],
        ["export * from './captured';", HELPER_MODULE, true],
        ["import captured = require('./captured');", HELPER_MODULE, true],
        ["import { capturedDifficulties, capturedPaidOnly } from '../unit/capturedList';", LIST_MODULE, true],
        ["import { capturedProblems } from '../unit/capturedList.js';", LIST_MODULE, true],
        ["export { capturedDifficulties } from '../unit/capturedList';", LIST_MODULE, true],
        ["import { capturedDifficulties } from '../unit/capturedList';", HELPER_MODULE, false],
        ["import { captured } from './captured';", LIST_MODULE, false],
        ["import { captured } from '../suite/captured';", HELPER_MODULE, false],
        ["import { captured } from './captured';\nexport { captured };", HELPER_MODULE, true],
        ["export { captured };", HELPER_MODULE, false],
        ["const { captured } = require('./captured');", HELPER_MODULE, false],
        ["const { captured } = await import('./captured');", HELPER_MODULE, false],
    ])('%s asks the module spelled %s: %s', (text, specifier, asked) => {
        expect(importsFrom(parse('probe.ts', text), specifier)).toBe(asked);
    });
});
