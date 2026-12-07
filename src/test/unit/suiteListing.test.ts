import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// BACKLOG INFRA-118. The extension suite is loaded file by file: `src/test/suite/index.ts` names each spec file in a call of `mocha.addFile`,
// and a spec file it does not name is never loaded — green by running nothing [executed 2026-12-02, VS Code 1.148.0; the item's Why: with the
// line that names `suiteRun.test.js` dropped for one run, `npm run test:ext` was green — `273 passing, 4 pending`, exit 0 — with no word of
// its four specs]. So the entry and the folder are held to each other here, each way: every `*.test.ts` of the folder, at any depth, is named
// under its own name (`foo.test.ts` as `'foo.test.js'`; in a folder of the folder, `'sub/foo.test.js'`), and every file the entry loads is a
// spec file of the folder. A file of the list that is missing fails the run before a test ran (P2-79's record); here it is red at
// `npm run check` too. The entry is read as TypeScript, and since INFRA-199 for what a run loads (`filesAddedIn`): a call of `addFile` of a
// shape this reading cannot read, and a text that does not parse, are refused — never read as "nothing named" —, and so is a call that no path
// through the body of `run()` reaches, or after which no run takes the instance it adds to, and a file named twice on one path. Not held: a
// file added in no call of `addFile` (`mocha.files.push(…)`, the method kept under another name); a branch dead by a condition the reading
// cannot evaluate, which it takes either way (`1 === 2`, `false && x`); what an expression statement it does not read changes — a call of
// anything else, an assignment to a property or an element (`mocha.files = […]`), refused only where it holds a call of `addFile` —; an
// instance seen only as a name bound to `new Mocha(…)` in the body of `run()`, and a run only as `runMocha(<name>)` or `<name>.run(…)`: one
// made or run another way is refused as never run; an instance run a second time on one path, which mocha 10.8.2 refuses (INFRA-234); that
// a file named holds a spec at all — the run holds it since INFRA-198, `runMocha` (`src/test/suite/index.ts`) rejecting a run in which a file
// it added ran no test — and which file is listed last, the terminal's (`src/test/unit/terminalBuffer.test.ts`).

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

/**
 * The file `call` adds, where `call` is the entry's way of naming a spec file of its folder — `addFile(path.resolve(__dirname, '<file>.js'))`,
 * or with a folder of the folder between: `path.resolve(__dirname, '<folder>', '<file>.js')` —, as the disk lists it; else `undefined`.
 */
function fileAdded(call: ts.CallExpression): string | undefined {
    const [argument] = call.arguments;
    if (call.arguments.length !== 1 || argument === undefined || !ts.isCallExpression(argument) || !ts.isPropertyAccessExpression(argument.expression)) {
        return undefined;
    }
    const { expression, name } = argument.expression;
    const [folder, ...parts] = argument.arguments;
    if (name.text !== 'resolve' || !ts.isIdentifier(expression) || expression.text !== 'path' || folder === undefined || !ts.isIdentifier(folder)
        || folder.text !== '__dirname' || parts.length === 0) {
        return undefined;
    }
    const names: string[] = [];
    for (const part of parts) {
        if (!ts.isStringLiteralLike(part)) {
            return undefined;
        }
        names.push(part.text);
    }
    return join(...names);
}

/** What the reading makes of an expression: the `new Mocha(…)` that made an instance — the instance's name to the reading —, the truth of a literal, or `undefined` for what it cannot read. */
type Value = ts.NewExpression | boolean | undefined;

/** A call of `addFile` that a path reached, and the file it names. */
interface Added {
    readonly call: ts.CallExpression;
    readonly file: string;
}

/** A path through the body of `run()`: what each name reads as on it, the calls that added a file to each instance on it, and the files its runs have loaded. */
interface Path {
    readonly values: Map<string, Value>;
    readonly added: Map<ts.NewExpression, Added[]>;
    readonly run: string[];
}

/** The paths this reading walks through the body of `run()` at most: each branch it cannot decide doubles them. */
const MOST_PATHS = 64;

const instance = (value: Value): value is ts.NewExpression => value !== undefined && typeof value !== 'boolean';

/** `expr` as the entry writes it: `(…)` and `await …` unwrapped. */
function unwrapped(expr: ts.Expression): ts.Expression {
    return ts.isParenthesizedExpression(expr) || ts.isAwaitExpression(expr) ? unwrapped(expr.expression) : expr;
}

/**
 * The files the entry loads, each once, in the order a run first loads them: the body of the function `run()` that VS Code calls is walked
 * path by path — a branch whose condition the reading cannot evaluate is taken either way —, and a call of `addFile` is listed only where a
 * path reaches it and a run after it takes the instance it adds to (`runMocha(mocha)`, `mocha.run(…)`). Refused, each by its line: a call of
 * another shape — skipped, it would name nothing, and a file it adds that the folder does not hold would pass —; a text that does not parse;
 * an entry with other than one function `run()` with a body; a statement the reading does not walk (a loop among them: it may run no time);
 * a file named twice on one path (its second naming loads nothing: `require`'s cache, BACKLOG P2-44); a call no path reaches, or after
 * which no run takes what it is added to, or whose instance or run is of a shape this reading does not see. Not read: a condition that is
 * no literal, no name bound to one and no `!` of either; the header names the rest.
 */
function filesAddedIn(text: string): string[] {
    const source = parse(text);
    const line = (node: ts.Node): number => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    const files = new Map<ts.CallExpression, string>();
    const collect = (node: ts.Node): void => {
        if (ts.isCallExpression(node) && called(node) === 'addFile') {
            const file = fileAdded(node);
            if (file === undefined) {
                throw new Error(`${ENTRY}, line ${line(node)}, adds a file this reading cannot read — ${node.getText(source)}: it reads addFile(path.resolve(__dirname, '<file>.js')) and addFile(path.resolve(__dirname, '<folder>', '<file>.js')) alone`);
            }
            files.set(node, file);
        }
        ts.forEachChild(node, collect);
    };
    collect(source);
    const runs = source.statements.filter((statement): statement is ts.FunctionDeclaration & { body: ts.Block } =>
        ts.isFunctionDeclaration(statement) && statement.name?.text === 'run' && statement.body !== undefined);
    const [run] = runs;
    if (run === undefined || runs.length !== 1) {
        throw new Error(`${ENTRY} names ${runs.length} functions run() with a body: this reading walks one, the function VS Code calls`);
    }
    const loaded = new Set<ts.CallExpression>();
    const reached = new Set<ts.CallExpression>();
    const never = new Map<ts.CallExpression, string>();
    const listed: string[] = [];
    let forks = 0;
    /** What the reading makes of `expr` on `path`: an instance is its `new Mocha(…)`. */
    const valueOf = (expr: ts.Expression | undefined, path: Path): Value => {
        if (expr === undefined) {
            return undefined;
        }
        if (ts.isNewExpression(expr) && ts.isIdentifier(expr.expression)) {
            return expr.expression.text === 'Mocha' ? expr : undefined;
        }
        if (expr.kind === ts.SyntaxKind.TrueKeyword) {
            return true;
        }
        if (expr.kind === ts.SyntaxKind.FalseKeyword || expr.kind === ts.SyntaxKind.NullKeyword) {
            return false;
        }
        if (ts.isNumericLiteral(expr)) {
            return Number(expr.text) !== 0;
        }
        if (ts.isStringLiteralLike(expr)) {
            return expr.text !== '';
        }
        if (ts.isPrefixUnaryExpression(expr) && expr.operator === ts.SyntaxKind.ExclamationToken) {
            const operand = valueOf(expr.operand, path);
            return typeof operand === 'boolean' ? !operand : undefined;
        }
        return ts.isIdentifier(expr) ? path.values.get(expr.text) : undefined;
    };
    /** The instance `call` is made on — of `addFile`, of `run` —: what its object reads as, or `undefined` where there is none, as in a bare `addFile(…)`. */
    const madeOn = (call: ts.CallExpression, path: Path): Value => {
        const callee = call.expression;
        return ts.isPropertyAccessExpression(callee) || (ts.isElementAccessExpression(callee) && ts.isStringLiteralLike(callee.argumentExpression))
            ? valueOf(callee.expression, path) : undefined;
    };
    /** The instance `call` runs, where `call` is `runMocha(mocha)` or `mocha.run(…)`, `mocha['run'](…)`; else `undefined`. */
    const runOf = (call: ts.CallExpression, path: Path): Value => {
        const callee = call.expression;
        return ts.isIdentifier(callee) && callee.text === 'runMocha' && call.arguments.length === 1 ? valueOf(call.arguments[0], path)
            : called(call) === 'run' ? madeOn(call, path) : undefined;
    };
    /** A run of `made` on `path`: each call that added a file to it on the path is loaded, and a file loaded twice on the path is refused. */
    const runWith = (made: Value, path: Path): void => {
        if (!instance(made)) {
            return;
        }
        for (const { call, file } of path.added.get(made) ?? []) {
            if (path.run.includes(file)) {
                throw new Error(`${ENTRY}, line ${line(call)}, names ${file} twice on one path through run(): the second naming loads nothing, require answering from its cache (BACKLOG P2-44)`);
            }
            path.run.push(file);
            loaded.add(call);
            if (!listed.includes(file)) {
                listed.push(file);
            }
        }
    };
    const fork = (path: Path): Path => {
        if (++forks >= MOST_PATHS) {
            throw new Error(`${ENTRY}: more than ${MOST_PATHS} paths run through run(), more than this reading walks`);
        }
        return {
            values: new Map(path.values),
            added: new Map([...path.added].map(([made, calls]): [ts.NewExpression, Added[]] => [made, [...calls]])),
            run: [...path.run],
        };
    };
    /** Every call of `addFile` under `node` is one no path reaches, for `why`. */
    const dead = (node: ts.Node, why: string): void => {
        if (ts.isCallExpression(node) && called(node) === 'addFile') {
            never.set(node, why);
        }
        ts.forEachChild(node, (child) => dead(child, why));
    };
    /**
     * `statement` on `path`, then `next` with the path as it stands — unless the path ends there, at a return or a throw. A dead statement, one
     * no path reaches, only names its calls. The statements this reading does not walk are refused by their line, whatever they hold.
     */
    const one = (statement: ts.Statement, path: Path, next: (path: Path) => void, why?: string): void => {
        if (why !== undefined) {
            dead(statement, why);
        } else if (ts.isBlock(statement)) {
            block(statement.statements, path, next);
        } else if (ts.isVariableStatement(statement)) {
            for (const { name, initializer } of statement.declarationList.declarations) {
                if (ts.isIdentifier(name)) {
                    path.values.set(name.text, valueOf(initializer, path));
                }
            }
            next(path);
        } else if (ts.isIfStatement(statement)) {
            const { expression, thenStatement, elseStatement } = statement;
            const condition = valueOf(unwrapped(expression), path);
            const neverTaken = condition === undefined ? undefined : `in a branch never taken: the condition on line ${line(statement)} is ${condition}`;
            one(thenStatement, condition === undefined ? fork(path) : path, next, condition === false ? neverTaken : undefined);
            if (elseStatement !== undefined) {
                one(elseStatement, condition === true ? path : fork(path), next, condition === true ? neverTaken : undefined);
            } else if (condition !== true) {
                next(path);
            }
        } else if (ts.isReturnStatement(statement)) {
            const returned = statement.expression === undefined ? undefined : unwrapped(statement.expression);
            if (returned !== undefined && ts.isCallExpression(returned)) {
                runWith(runOf(returned, path), path);
            }
        } else if (ts.isThrowStatement(statement)) {
            // The path ends: what was added to an instance on it is loaded where another path runs it
        } else if (ts.isExpressionStatement(statement)) {
            const expression = unwrapped(statement.expression);
            if (!ts.isCallExpression(expression)) {
                // An assignment names its instance anew: what was added to the one it named is that instance's still
                if (ts.isBinaryExpression(expression) && expression.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(expression.left)) {
                    path.values.set(expression.left.text, valueOf(expression.right, path));
                }
            } else if (called(expression) === 'addFile') {
                const made = madeOn(expression, path);
                const file = files.get(expression);
                reached.add(expression);
                if (instance(made) && file !== undefined) {
                    path.added.set(made, [...path.added.get(made) ?? [], { call: expression, file }]);
                }
            } else {
                runWith(runOf(expression, path), path);
            }
            next(path);
        } else if (ts.isEmptyStatement(statement)) {
            // A stray semicolon is nothing; the path goes on
            next(path);
        } else {
            throw new Error(`${ENTRY}, line ${line(statement)}, holds a statement this reading does not walk — ${ts.SyntaxKind[statement.kind]}: it walks a block, a declaration, an assignment, if, return, throw, an empty statement and a call of addFile, runMocha or run`);
        }
    };
    /** The statements of a block on `path`, one after the other; those past a return or a throw are never reached. A name the block declares is the outer one's again after it. */
    const block = (statements: readonly ts.Statement[], path: Path, next: (path: Path) => void): void => {
        const outer = new Map(path.values);
        // The list carries the kind of its declarations, a `let` or a `const` — a `var` is the outer one's, bound anew —; each declaration carries none
        const declared = statements.filter(ts.isVariableStatement).filter((statement) => (statement.declarationList.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const)) !== 0)
            .flatMap((statement) => statement.declarationList.declarations.flatMap((declaration) => ts.isIdentifier(declaration.name) ? [declaration.name.text] : []));
        const step = (index: number, at: Path): void => {
            const current = statements[index];
            if (current === undefined) {
                for (const name of declared) {
                    const before = outer.get(name);
                    if (before === undefined) {
                        at.values.delete(name);
                    } else {
                        at.values.set(name, before);
                    }
                }
                next(at);
            } else if (ts.isReturnStatement(current) || ts.isThrowStatement(current)) {
                one(current, at, () => undefined);
                for (const after of statements.slice(index + 1)) {
                    dead(after, `after a ${ts.isReturnStatement(current) ? 'return' : 'throw'} on line ${line(current)}`);
                }
            } else {
                one(current, at, (then) => step(index + 1, then));
            }
        };
        step(0, path);
    };
    block(run.body.statements, { values: new Map(), added: new Map(), run: [] }, () => undefined);
    for (const [call, file] of files) {
        if (!loaded.has(call)) {
            throw new Error(reached.has(call) ? `${ENTRY}, line ${line(call)}, adds ${file} — and no run takes what it is added to afterwards, or the instance, or the run, is one this reading cannot see`
                : `${ENTRY}, line ${line(call)}, adds ${file} on a path that never runs it — ${never.get(call) ?? 'no path from run() reaches it: outside the body of run(), inside an expression of it, or past a return on every path'}`);
        }
    }
    return listed;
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

/** An entry as the suite's writes it: `run()` makes one instance, `mocha`, and its body is `lines`, each a statement — none by default. */
function entry(...lines: string[]): string {
    return ["import Mocha from 'mocha';", 'export function run(): Promise<void> {', "    const mocha = new Mocha({ ui: 'tdd' });",
        ...lines.map((line) => `    ${line}`), '}'].join('\n');
}

/** The entry's statement that adds `file`. */
const adds = (file: string): string => `mocha.addFile(path.resolve(__dirname, '${file}'));`;

// The reading on a folder of the spec's own, where each way is seen red and each refusal seen. What the suite's folder holds is the two
// specs above' to say.
describe('the reading, on a folder of its own', () => {
    let folder: string;
    beforeEach(() => {
        folder = mkdtempSync(join(tmpdir(), 'suite-listing-'));
        writeFileSync(join(folder, 'a.test.ts'), '');
        writeFileSync(join(folder, 'b.test.ts'), '');
        writeFileSync(join(folder, 'helper.ts'), '');
        writeFileSync(join(folder, ENTRY), entry(adds('a.test.js'), adds('b.test.js'), 'return runMocha(mocha);'));
    });
    afterEach(() => {
        rmSync(folder, { recursive: true, force: true });
    });

    it('holds an entry that names each spec file of its folder, and nothing else', () => {
        expect(mismatchesIn(folder)).toEqual({ unnamed: [], noSpecFile: [] });
    });

    it('names a spec file whose line the entry lost', () => {
        writeFileSync(join(folder, ENTRY), entry(adds('a.test.js'), 'return runMocha(mocha);'));
        expect(mismatchesIn(folder)).toEqual({ unnamed: ['b.test.js'], noSpecFile: [] });
    });

    it('names a file the entry adds that the folder does not hold', () => {
        unlinkSync(join(folder, 'b.test.ts'));
        expect(mismatchesIn(folder)).toEqual({ unnamed: [], noSpecFile: ['b.test.js'] });
    });

    it('names a file the entry adds that is no spec file', () => {
        writeFileSync(join(folder, ENTRY), entry(adds('a.test.js'), adds('b.test.js'), adds('helper.js'), 'return runMocha(mocha);'));
        expect(mismatchesIn(folder)).toEqual({ unnamed: [], noSpecFile: ['helper.js'] });
    });

    it('names a spec file kept in a folder of the folder that the entry does not name', () => {
        mkdirSync(join(folder, 'sub'));
        writeFileSync(join(folder, 'sub', 'c.test.ts'), '');
        expect(mismatchesIn(folder)).toEqual({ unnamed: [join('sub', 'c.test.js')], noSpecFile: [] });
    });

    it('names a spec file kept in a folder of the folder once the entry names it there', () => {
        // The entry's shape is widened to the folder's depth: a path of three parts names the file as the disk lists it
        mkdirSync(join(folder, 'sub'));
        writeFileSync(join(folder, 'sub', 'c.test.ts'), '');
        writeFileSync(join(folder, ENTRY), entry(adds('a.test.js'), adds('b.test.js'), "mocha.addFile(path.resolve(__dirname, 'sub', 'c.test.js'));", 'return runMocha(mocha);'));
        expect(mismatchesIn(folder)).toEqual({ unnamed: [], noSpecFile: [] });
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
// is refused, with what it would have to be. A call's shape is read before the body of run() is walked, so these texts are asked for no run.
describe('filesAddedIn', () => {
    it('reads each call of addFile, however its callee is spelled, and no line that is a comment', () => {
        const text = entry("// mocha.addFile(path.resolve(__dirname, 'in-a-comment.test.js'));", adds('a.test.js'), "mocha['addFile'](path.resolve(__dirname, 'b.test.js'));",
            'return runMocha(mocha);');
        expect(filesAddedIn(text)).toEqual(['a.test.js', 'b.test.js']);
    });

    it('names nothing for a run() that adds nothing', () => {
        expect(filesAddedIn(entry())).toEqual([]);
    });

    it('names a file in a folder of the folder as the disk lists it', () => {
        expect(filesAddedIn(entry("mocha.addFile(path.resolve(__dirname, 'sub', 'c.test.js'));", 'return runMocha(mocha);'))).toEqual([join('sub', 'c.test.js')]);
    });

    // [the shape, the text, the line of the call, the call as its text has it]
    it.each([
        ['a name held in a variable', "const file = 'a.test.js';\nmocha.addFile(path.resolve(__dirname, file));", 2, 'mocha.addFile(path.resolve(__dirname, file))'],
        ['a template with a substitution', 'mocha.addFile(path.resolve(__dirname, `a.${ext}`));', 1, 'mocha.addFile(path.resolve(__dirname, `a.${ext}`))'],
        ['another folder', "mocha.addFile(path.resolve(other, 'a.test.js'));", 1, `mocha.addFile(path.resolve(other, 'a.test.js'))`],
        ['a folder held in a name', "mocha.addFile(path.resolve(__dirname, sub, 'a.test.js'));", 1, "mocha.addFile(path.resolve(__dirname, sub, 'a.test.js'))"],
        ['a bare name', "mocha.addFile('a.test.js');", 1, "mocha.addFile('a.test.js')"],
    ])('refuses %s', (_shape, text, line, call) => {
        // The whole message, and nothing more in it: an Error is compared by its message whole, where a string is looked for as a part
        expect(() => filesAddedIn(text)).toThrowError(new Error(`index.ts, line ${line}, adds a file this reading cannot read — ${call}: it reads addFile(path.resolve(__dirname, '<file>.js')) and addFile(path.resolve(__dirname, '<folder>', '<file>.js')) alone`));
    });

    it('refuses a text that does not parse', () => {
        expect(() => filesAddedIn('mocha.addFile(path.resolve(__dirname, ;')).toThrow(/^index\.ts, line 1, does not parse: /);
    });
});

// What the entry loads, read by control: the body of run() is walked path by path, and a call of addFile is listed only where a path reaches
// it and a run after it takes the instance it adds to. Each way of not being loaded is seen red on an entry of the spec's own, by the whole
// message. Not refused, and the header's: a branch dead by a condition the reading cannot evaluate, which it takes either way.
describe('the listing is what a run loads (BACKLOG INFRA-199)', () => {
    const listed = entry('if (process.env[workspaceFolderEnv] !== undefined) {', adds('workspaceFolder.test.js'), 'return runMocha(mocha);', '}',
        adds('extension.test.js'), 'return runMocha(mocha);');

    it('takes a branch either way where it cannot read the condition: the second launch of the suite itself', () => {
        expect(filesAddedIn(listed)).toEqual(['workspaceFolder.test.js', 'extension.test.js']);
    });

    it('names the same file for each of two runs, one on each branch: the count of a name is per path', () => {
        // Two launches load their own lists; the file is named twice in the text and once for each run
        expect(filesAddedIn(entry('if (process.env[workspaceFolderEnv] !== undefined) {', adds('a.test.js'), 'return runMocha(mocha);', '}',
            adds('a.test.js'), 'return runMocha(mocha);'))).toEqual(['a.test.js']);
    });

    // [the way, the body of run() after its instance is made, the line of the call that is not loaded, what the message says of it]
    it.each([
        ['in a branch never taken, its condition false', ['if (false) {', adds('a.test.js'), '}', 'return runMocha(mocha);'], 5,
            'on a path that never runs it — in a branch never taken: the condition on line 4 is false'],
        ['in the else of a branch whose condition is true', ['if (true) {', adds('b.test.js'), '} else {', adds('a.test.js'), '}', 'return runMocha(mocha);'], 7,
            'on a path that never runs it — in a branch never taken: the condition on line 4 is true'],
        ['in a branch never taken by a name bound to a literal', ['const onlyFolder = false;', 'if (onlyFolder) {', adds('a.test.js'), '}', 'return runMocha(mocha);'], 6,
            'on a path that never runs it — in a branch never taken: the condition on line 5 is false'],
        ['after a return', ['return runMocha(mocha);', adds('a.test.js')], 5, 'on a path that never runs it — after a return on line 4'],
        ['after a throw', ["throw new Error('x');", adds('a.test.js'), 'return runMocha(mocha);'], 5, 'on a path that never runs it — after a throw on line 4'],
        ['after a return, on the one path that reaches its line', ['if (process.env.X !== undefined) {', '    return runMocha(mocha);', '}', 'return runMocha(mocha);', adds('a.test.js')], 8,
            'on a path that never runs it — after a return on line 7'],
        ['on a second instance, which no run takes', ["const other = new Mocha({ ui: 'tdd' });", "other.addFile(path.resolve(__dirname, 'a.test.js'));", 'return runMocha(mocha);'], 5,
            '— and no run takes what it is added to afterwards, or the instance, or the run, is one this reading cannot see'],
        ['after the only run of its instance', ['runMocha(mocha);', adds('a.test.js')], 5, '— and no run takes what it is added to afterwards, or the instance, or the run, is one this reading cannot see'],
        ['on nothing: a bare addFile(…)', ["addFile(path.resolve(__dirname, 'a.test.js'));", 'return runMocha(mocha);'], 4, '— and no run takes what it is added to afterwards, or the instance, or the run, is one this reading cannot see'],
        ['on an instance whose name another took before the run, as a let would let it', [adds('a.test.js'), 'mocha = new Mocha();', 'return runMocha(mocha);'], 4,
            '— and no run takes what it is added to afterwards, or the instance, or the run, is one this reading cannot see'],
        ['on an instance that a name of a block stood for, the name being the outer one again after the block', ['const other = new Mocha();',
            'if (process.env.X !== undefined) {', '    const mocha = other;', `    ${adds('a.test.js')}`, '}', 'return runMocha(mocha);'], 7,
            '— and no run takes what it is added to afterwards, or the instance, or the run, is one this reading cannot see'],
    ])('refuses a call %s', (_way, lines, line, said) => {
        expect(() => filesAddedIn(entry(...lines))).toThrowError(new Error(`index.ts, line ${line}, adds a.test.js ${said}`));
    });

    it('refuses the same file named twice for one run', () => {
        // `require` answers the second naming from its cache — measured, the item's record —; the line named is the second naming's
        expect(() => filesAddedIn(entry(adds('a.test.js'), adds('a.test.js'), 'return runMocha(mocha);')))
            .toThrowError(new Error('index.ts, line 5, names a.test.js twice on one path through run(): the second naming loads nothing, require answering from its cache (BACKLOG P2-44)'));
    });

    it('refuses the same file named for two instances that one path runs', () => {
        expect(() => filesAddedIn(entry('const other = new Mocha();', adds('a.test.js'), "other.addFile(path.resolve(__dirname, 'a.test.js'));", 'runMocha(mocha);', 'return runMocha(other);')))
            .toThrowError(new Error('index.ts, line 6, names a.test.js twice on one path through run(): the second naming loads nothing, require answering from its cache (BACKLOG P2-44)'));
    });

    it('refuses a call in a loop: a statement this reading does not walk is refused, whatever it holds', () => {
        // A loop may run no time; what it changes is not read. The statement is named by its kind
        expect(() => filesAddedIn(entry('for (const file of files) {', adds('a.test.js'), '}', 'return runMocha(mocha);')))
            .toThrowError(new Error('index.ts, line 4, holds a statement this reading does not walk — ForOfStatement: it walks a block, a declaration, an assignment, if, return, throw, an empty statement and a call of addFile, runMocha or run'));
    });

    // [where the call stands, the text, the line of the call]
    it.each([
        ['outside the body of run()', `${entry()}\nmocha.addFile(path.resolve(__dirname, 'a.test.js'));`, 5],
        ['inside an expression of its body', entry("if (mocha.addFile(path.resolve(__dirname, 'a.test.js'))) {", '}', 'return runMocha(mocha);'), 4],
        ['past a return on each branch of an if, when neither path reaches its line', entry('if (process.env.X !== undefined) {', '    return runMocha(mocha);',
            '} else {', '    return runMocha(mocha);', '}', adds('a.test.js')), 9],
    ])('refuses a call %s', (_where, text, line) => {
        expect(() => filesAddedIn(text)).toThrowError(new Error(`index.ts, line ${line}, adds a.test.js on a path that never runs it — no path from run() reaches it: outside the body of run(), inside an expression of it, or past a return on every path`));
    });

    // [how the instance is run, the statement that runs it]
    it.each([
        ['returned', 'return mocha.run(() => undefined);'],
        ['returned awaited', 'return await mocha.run(() => undefined);'],
        ['called on a path that goes on', 'mocha.run(() => undefined);'],
    ])('names what an instance loads where the instance itself is run, %s', (_how, statement) => {
        expect(filesAddedIn(entry(adds('a.test.js'), statement))).toEqual(['a.test.js']);
    });

    // [how many, the count, the text]
    it.each([
        ['no', 0, ''],
        ['two', 2, `${entry()}\n${entry()}`],
    ])('refuses an entry with %s function run() with a body', (_howMany, count, text) => {
        expect(() => filesAddedIn(text)).toThrowError(new Error(`index.ts names ${count} functions run() with a body: this reading walks one, the function VS Code calls`));
    });

    it('refuses more paths through run() than it walks: seven branches either way make 128', () => {
        expect(() => filesAddedIn(entry(...Array.from({ length: 7 }, () => 'if (process.env.X !== undefined) {}'), 'return runMocha(mocha);')))
            .toThrowError(new Error('index.ts: more than 64 paths run through run(), more than this reading walks'));
    });

    it('names a file added to an instance that a var of a block bound the name to: a var is the outer one, bound anew', () => {
        // A `const` or a `let` of a block is that block's: the name is the outer one's again after it, as the row above has it
        const text = ["import Mocha from 'mocha';", 'export function run(): Promise<void> {', '    var mocha: Mocha;', '    if (process.env.X !== undefined) {',
            '        var mocha = new Mocha();', `        ${adds('a.test.js')}`, '    }', '    return runMocha(mocha);', '}'].join('\n');
        expect(filesAddedIn(text)).toEqual(['a.test.js']);
    });

    it('names what follows an empty statement: a stray semicolon is nothing, and no statement this reading refuses', () => {
        expect(filesAddedIn(entry(';', adds('a.test.js'), 'return runMocha(mocha);'))).toEqual(['a.test.js']);
    });
});
