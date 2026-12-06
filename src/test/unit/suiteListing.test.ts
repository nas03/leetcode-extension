import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// BACKLOG INFRA-118. The extension suite is loaded file by file: `src/test/suite/index.ts` names each spec file in a call of `mocha.addFile`,
// and a spec file it does not name is never loaded — green by running nothing [executed 2026-12-02, VS Code 1.148.0; the item's Why: with the
// line that names `suiteRun.test.js` dropped for one run, `npm run test:ext` was green — `273 passing, 4 pending`, exit 0 — with no word of
// its four specs]. So the entry and the folder are held to each other here, each way: every `*.test.ts` of the folder is named under its own
// name (`foo.test.ts` as `'foo.test.js'`), and every file the entry names is a spec file of the folder. A file of the list that is missing
// fails the run before a test ran (P2-79's record); here it is red at `npm run check` too. The entry is read as TypeScript: a call of `addFile`
// of a shape this reading cannot read, and a text that does not parse, are refused — never read as "nothing named". Not seen, and
// INFRA-199's: a file added in no call of `addFile` (`mocha.files.push(…)`, the method kept under another name); the same file named twice;
// a call in a branch never taken, or on an instance never run. Not held here: that a file named holds a spec at all — the run holds it since
// INFRA-198, `runMocha` (`src/test/suite/index.ts`) rejecting a run in which a file it added ran no test — and which file is listed last,
// the terminal's (`src/test/unit/terminalBuffer.test.ts`).

// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
/** The suite's folder, and the entry that lists its spec files. */
const SUITE = resolve(__dirname, '..', 'suite');
const ENTRY = 'index.ts';

/**
 * `text` — the entry — parsed as TypeScript. A text that does not parse is refused by its first diagnostic: the parser gives nodes of such a
 * text still, and a reading of it may find nothing (BACKLOG P2-372).
 */
function parse(text: string): ts.SourceFile {
    const source = ts.createSourceFile(ENTRY, text, ts.ScriptTarget.Latest, true);
    const { parseDiagnostics } = source as unknown as { parseDiagnostics?: ts.DiagnosticWithLocation[] };
    if (parseDiagnostics === undefined) {
        throw new Error(`a SourceFile made by typescript ${ts.version} has no parseDiagnostics: this reading asks for it`);
    }
    const [first] = parseDiagnostics;
    if (first !== undefined) {
        const line = source.getLineAndCharacterOfPosition(first.start).line + 1;
        throw new Error(`${ENTRY}, line ${line}, does not parse: ${ts.flattenDiagnosticMessageText(first.messageText, ' ')}`);
    }
    return source;
}

/** The name `call` calls — `mocha.addFile(…)`: `addFile`; `mocha['addFile'](…)`: `addFile`; `addFile(…)`: `addFile` —, or `undefined`: a call of a call, an element access by a computed name. */
function called(call: ts.CallExpression): string | undefined {
    const callee = call.expression;
    if (ts.isPropertyAccessExpression(callee)) {
        return callee.name.text;
    }
    if (ts.isElementAccessExpression(callee) && ts.isStringLiteralLike(callee.argumentExpression)) {
        return callee.argumentExpression.text;
    }
    return ts.isIdentifier(callee) ? callee.text : undefined;
}

/** The file `call` adds, where `call` is `addFile(path.resolve(__dirname, '<file>.js'))` — the entry's one way of naming a spec file of its folder —; else `undefined`. */
function fileAdded(call: ts.CallExpression): string | undefined {
    const [argument] = call.arguments;
    if (call.arguments.length !== 1 || argument === undefined || !ts.isCallExpression(argument) || !ts.isPropertyAccessExpression(argument.expression)) {
        return undefined;
    }
    const { expression, name } = argument.expression;
    const [folder, file] = argument.arguments;
    if (name.text !== 'resolve' || !ts.isIdentifier(expression) || expression.text !== 'path' || argument.arguments.length !== 2
        || folder === undefined || !ts.isIdentifier(folder) || folder.text !== '__dirname' || file === undefined || !ts.isStringLiteralLike(file)) {
        return undefined;
    }
    return file.text;
}

/**
 * The files the entry `text` adds to mocha, in the text's order: every call of `addFile`, whatever object it is called on. A call of another
 * shape is refused by its line — skipped, it would name nothing, and a file it adds that the folder does not hold would pass —, and so is a
 * text that does not parse.
 */
function filesAddedIn(text: string): string[] {
    const source = parse(text);
    const files: string[] = [];
    const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node) && called(node) === 'addFile') {
            const file = fileAdded(node);
            if (file === undefined) {
                const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
                throw new Error(`${ENTRY}, line ${line}, adds a file this reading cannot read — ${node.getText(source)}: it reads addFile(path.resolve(__dirname, '<file>.js')) alone`);
            }
            files.push(file);
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return files;
}

/**
 * The spec files of `folder`, at any depth, as the entry names them — `foo.test.ts` as `foo.test.js`; in a folder of the folder, under the
 * path the disk gave it. A folder that cannot be read throws.
 */
function specFilesIn(folder: string): string[] {
    return readdirSync(folder, { recursive: true, encoding: 'utf8' })
        .filter((name) => name.endsWith('.test.ts'))
        .map((name) => `${name.slice(0, -'.ts'.length)}.js`)
        .sort();
}

/**
 * How the entry of `folder` and its spec files do not hold to each other: `unnamed`, the spec files the entry does not name, and `noSpecFile`,
 * the files the entry names that are no spec files of the folder — missing, or there and no spec file. The folder is read first, so that a
 * folder that cannot be read throws its own error, and then an entry that cannot be read: nothing is read as empty.
 */
function mismatchesIn(folder: string): { unnamed: string[]; noSpecFile: string[] } {
    const files = specFilesIn(folder);
    const listed = filesAddedIn(readFileSync(resolve(folder, ENTRY), 'utf8'));
    return {
        unnamed: files.filter((file) => !listed.includes(file)),
        noSpecFile: listed.filter((file) => !files.includes(file)),
    };
}

/** What `call` throws, as an error; `undefined` when it throws nothing. */
function thrownBy(call: () => unknown): NodeJS.ErrnoException | undefined {
    try {
        call();
        return undefined;
    } catch (error) {
        return error as NodeJS.ErrnoException;
    }
}

describe('src/test/suite/index.ts and the spec files of src/test/suite/ (BACKLOG INFRA-118)', () => {
    it('names every spec file of the folder under its own name', () => {
        // A spec file the entry does not name is never loaded: the run is green, and nothing says the file is there
        expect(mismatchesIn(SUITE).unnamed).toEqual([]);
    });

    it('names no file that is not a spec file of the folder', () => {
        // A file of the list that is missing ends the run before a test ran; here the gate says it first
        expect(mismatchesIn(SUITE).noSpecFile).toEqual([]);
    });
});

// The reading on a folder of the spec's own, where each way is seen red and each refusal seen. What the suite's folder holds is the two
// specs above' to say.
describe('the reading, on a folder of its own', () => {
    /** An entry as the suite's writes it: the line that adds a file, once for each of `files`, and nothing else. */
    function entry(...files: string[]): string {
        return ["import Mocha from 'mocha';", "import * as path from 'path';", 'const mocha = new Mocha();',
            ...files.map((file) => `    mocha.addFile(path.resolve(__dirname, '${file}'));`)].join('\n');
    }

    let folder: string;
    beforeEach(() => {
        folder = mkdtempSync(join(tmpdir(), 'suite-listing-'));
        writeFileSync(join(folder, 'a.test.ts'), '');
        writeFileSync(join(folder, 'b.test.ts'), '');
        writeFileSync(join(folder, 'helper.ts'), '');
        writeFileSync(join(folder, ENTRY), entry('a.test.js', 'b.test.js'));
    });
    afterEach(() => {
        rmSync(folder, { recursive: true, force: true });
    });

    it('holds an entry that names each spec file of its folder, and nothing else', () => {
        expect(mismatchesIn(folder)).toEqual({ unnamed: [], noSpecFile: [] });
    });

    it('names a spec file whose line the entry lost', () => {
        writeFileSync(join(folder, ENTRY), entry('a.test.js'));
        expect(mismatchesIn(folder)).toEqual({ unnamed: ['b.test.js'], noSpecFile: [] });
    });

    it('names a file the entry adds that the folder does not hold', () => {
        unlinkSync(join(folder, 'b.test.ts'));
        expect(mismatchesIn(folder)).toEqual({ unnamed: [], noSpecFile: ['b.test.js'] });
    });

    it('names a file the entry adds that is no spec file', () => {
        writeFileSync(join(folder, ENTRY), entry('a.test.js', 'b.test.js', 'helper.js'));
        expect(mismatchesIn(folder)).toEqual({ unnamed: [], noSpecFile: ['helper.js'] });
    });

    it('names a spec file kept in a folder of the folder, which the entry cannot name', () => {
        mkdirSync(join(folder, 'sub'));
        writeFileSync(join(folder, 'sub', 'c.test.ts'), '');
        expect(mismatchesIn(folder)).toEqual({ unnamed: [join('sub', 'c.test.js')], noSpecFile: [] });
    });

    it('does not pass on a folder it cannot read', () => {
        // The error is the folder's own, by its path: one of the entry's would mean the folder was read as empty
        expect(thrownBy(() => mismatchesIn(join(folder, 'nowhere')))).toMatchObject({ code: 'ENOENT', path: join(folder, 'nowhere') });
    });

    it('does not pass on an entry it cannot read', () => {
        unlinkSync(join(folder, ENTRY));
        expect(thrownBy(() => mismatchesIn(folder))).toMatchObject({ code: 'ENOENT', path: join(folder, ENTRY) });
    });
});

// What the entry's text is read as: its calls, parsed — a line that is a comment is not one —; a call of a shape the reading does not know
// is refused, with what it would have to be.
describe('filesAddedIn', () => {
    it('reads each call of addFile, however its callee is spelled, and no line that is a comment', () => {
        const text = [
            "// mocha.addFile(path.resolve(__dirname, 'in-a-comment.test.js'));",
            "mocha.addFile(path.resolve(__dirname, 'a.test.js'));",
            "    mocha['addFile'](path.resolve(__dirname, 'b.test.js'));",
            "    addFile(path.resolve(__dirname, 'c.test.js'));",
        ].join('\n');
        expect(filesAddedIn(text)).toEqual(['a.test.js', 'b.test.js', 'c.test.js']);
    });

    it('names nothing for a text that adds nothing', () => {
        expect(filesAddedIn('')).toEqual([]);
    });

    // [the shape, the text, the line of the call, the call as its text has it]
    it.each([
        ['a name held in a variable', "const file = 'a.test.js';\nmocha.addFile(path.resolve(__dirname, file));", 2, 'mocha.addFile(path.resolve(__dirname, file))'],
        ['a template with a substitution', 'mocha.addFile(path.resolve(__dirname, `a.${ext}`));', 1, 'mocha.addFile(path.resolve(__dirname, `a.${ext}`))'],
        ['another folder', "mocha.addFile(path.resolve(other, 'a.test.js'));", 1, `mocha.addFile(path.resolve(other, 'a.test.js'))`],
        ['a path of three parts', "mocha.addFile(path.resolve(__dirname, 'sub', 'a.test.js'));", 1, "mocha.addFile(path.resolve(__dirname, 'sub', 'a.test.js'))"],
        ['a bare name', "mocha.addFile('a.test.js');", 1, "mocha.addFile('a.test.js')"],
    ])('refuses %s', (_shape, text, line, call) => {
        // The whole message, and nothing more in it: an Error is compared by its message whole, where a string is looked for as a part
        expect(() => filesAddedIn(text)).toThrowError(new Error(`index.ts, line ${line}, adds a file this reading cannot read — ${call}: it reads addFile(path.resolve(__dirname, '<file>.js')) alone`));
    });

    it('refuses a text that does not parse', () => {
        expect(() => filesAddedIn('mocha.addFile(path.resolve(__dirname, ;')).toThrow(/^index\.ts, line 1, does not parse: /);
    });
});
