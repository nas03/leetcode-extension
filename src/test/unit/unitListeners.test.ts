import { readdirSync, readFileSync } from 'fs';
import { resolve, sep } from 'path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// BACKLOG INFRA-218. A listener a unit spec puts on `process` for `unhandledRejection` or `uncaughtException` stands between vitest and a rejection, or an
// exception, nothing handles, for as long as it is on (GOTCHAS.md, the bullet on a listener a unit spec puts on `unhandledRejection`): the spec stays green and
// the run ends red by that error alone where none is on. The one spec that puts one on — the failure's of P2-367, `pickProblem.test.ts` — asserts what it heard
// and takes the listener off in the `finally` of a `try` and in an `afterEach`, which alone runs where the spec never settles, a timeout. One left on — added
// without the `finally`, or one a refactor loses — would keep every such rejection out of the run's report after it, and nothing would say so. So every
// TypeScript file of `src/test/unit` — each `.ts`, at any depth — is read here as TypeScript, as `suiteCaptures.test.ts` reads the suite's folder, and a binding
// `process.on(event, listener)` — the event one of the two, a string literal; the listener a name, written bare: wrapped in parentheses, `as` or `!` it
// reads as bound without a name — is red unless its file takes it off by that name, `process.off(event, listener)` or
// `process.removeListener(event, listener)`, in the `finally` of a `try` and in an `afterEach` — the hook by its bare name or through a name, as
// `test.afterEach` is written —: standing in the block of the `finally`, in no function written inside it — a call written in one runs at another
// time, or never —, and in the callback handed to the hook, in no function written inside that. A `finally` inside the hook's callback is the hook's
// alone: it runs where a spec never settles, not where its body throws. Red too is a listener bound without a name, a function written in the call, for
// no `process.off` takes it off by one; and one taken off by `process.removeAllListeners(event)` alone is never taken off here, rightly, for that
// would take vitest's own off with it. Not read: `process.on` for another event — the signals of `brokenOutput.test.ts` —, or with an event that is no
// literal, a `const`'s among them; a binding through `addListener`, `prependListener` or `once`, through another name for `process` —
// `globalThis.process` among them — or an element access, and the same for what takes off; a hook imported under another name, or with its callback
// handed over by name and written elsewhere; whether the `try` holds the binding, whether the call that takes off is made under a condition, and which
// suite's hook it is — any of the file counts; two listeners under one name in a file are one here. Not measured: whether a listener left on outlives
// its file. This file binds none: the calls its rows hold are the text of a reading on text of its own.

// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const UNIT = 'src/test/unit';

/** The two events of `process` on which a listener of a spec's stands between vitest and a rejection, or an exception, nothing handles. */
const EVENTS = ['unhandledRejection', 'uncaughtException'];

/** What takes a listener off, where `process.on` puts one on. */
const OFFS = ['off', 'removeListener'];

/**
 * The files of the unit folder that put a listener of the two events on `process`: every file that does, and no other, as a spec holds. A spec that comes to put
 * one on rightly is added here; a reading gone blind to bindings would list none of them.
 */
const BINDING = ['pickProblem.test.ts'];

/**
 * `text` parsed as TypeScript, parents set. A text that does not parse is refused by its first diagnostic: the parser gives nodes of such a text still, and a
 * reading of it may find nothing (BACKLOG P2-372).
 */
function parse(file: string, text: string): ts.SourceFile {
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const { parseDiagnostics } = source as unknown as { parseDiagnostics?: ts.DiagnosticWithLocation[] };
    if (parseDiagnostics === undefined) {
        throw new Error(`a SourceFile made by typescript ${ts.version} has no parseDiagnostics: this reading asks for it`);
    }
    const [first] = parseDiagnostics;
    if (first !== undefined) {
        throw new Error(`${file}, line ${source.getLineAndCharacterOfPosition(first.start).line + 1}, does not parse: ${ts.flattenDiagnosticMessageText(first.messageText, ' ')}`);
    }
    return source;
}

/** A call of `process` for one of the two events: `process.on(event, listener)`, `process.off(event, listener)`, `process.removeListener(event, listener)`. */
type Call = { call: ts.CallExpression; method: string; event: string; listener: ts.Expression };

/** Every such call in `source`, in the order of the text, the event a string literal: looked for in every function, for where a call stands is read after. */
function callsIn(source: ts.SourceFile): Call[] {
    const found: Call[] = [];
    const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node)) {
            const callee = node.expression;
            const [event, listener] = node.arguments;
            if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && callee.expression.text === 'process' && ts.isIdentifier(callee.name)
                && event !== undefined && ts.isStringLiteralLike(event) && EVENTS.includes(event.text) && listener !== undefined) {
                found.push({ call: node, method: callee.name.text, event: event.text, listener });
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
}

/**
 * Whether `call` stands in the callback handed to the hook — `afterEach(…)`, by its bare name or through a name —, in no function written inside that
 * callback: written in one, it runs at another time, or never. The top level of a file is no callback.
 */
function inAfterEach(call: ts.CallExpression): boolean {
    let node: ts.Node = call;
    while (node.parent !== undefined && !ts.isFunctionLike(node)) {
        node = node.parent;
    }
    const hook = node.parent;
    return isAfterEach(hook) && hook.arguments[0] === node;
}

/** Whether `node` is a call of the hook — `afterEach(…)`, by its bare name or through a name, as `test.afterEach(…)` and `describe.afterEach(…)` are written. */
function isAfterEach(node: ts.Node | undefined): node is ts.CallExpression {
    if (node === undefined || !ts.isCallExpression(node)) {
        return false;
    }
    const callee = node.expression;
    return ts.isIdentifier(callee) && callee.text === 'afterEach'
        || ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && ts.isIdentifier(callee.name) && callee.name.text === 'afterEach';
}

/**
 * Whether `call` stands in the block of a `finally`, in no function written inside it, and outside every `afterEach`: a `finally` there is the hook's own,
 * which runs where a spec never settles and not where its body throws.
 */
function inFinally(call: ts.CallExpression): boolean {
    let child: ts.Node = call;
    for (let node: ts.Node | undefined = call.parent; node !== undefined && !ts.isFunctionLike(node); child = node, node = node.parent) {
        if (ts.isTryStatement(node) && node.finallyBlock === child) {
            return !inAfterEach(call);
        }
    }
    return false;
}

/** A binding of one of the two events: its line, the event, the listener as written, its name — `null` where it is bound without one —, and what is wrong with it: nothing, where it comes off as the item asks. */
type Binding = { line: number; event: string; written: string; listener: string | null; faults: string[] };

/**
 * `files` read, each by its name and its text: the bindings of the two events in each, with what is wrong with each — bound without a name; never taken off in
 * its file, by that name from that event; taken off in no `finally`; taken off in no `afterEach` —, the last two together where it is taken off in neither.
 */
function read(files: [string, string][]): { entry: string; bound: Binding[] }[] {
    return files.map(([entry, text]) => {
        const source = parse(entry, text);
        const calls = callsIn(source);
        const bound = calls.filter((one) => one.method === 'on').map((one): Binding => {
            const listener = ts.isIdentifier(one.listener) ? one.listener.text : null;
            const line = source.getLineAndCharacterOfPosition(one.call.getStart(source)).line + 1;
            if (listener === null) {
                return { line, event: one.event, written: one.listener.getText(source), listener, faults: ['bound without a name'] };
            }
            const offs = calls.filter((other) => OFFS.includes(other.method) && other.event === one.event && ts.isIdentifier(other.listener)
                && other.listener.text === listener);
            const faults: string[] = [];
            if (offs.length === 0) {
                faults.push('never taken off');
            } else {
                if (!offs.some((other) => inFinally(other.call))) {
                    faults.push('taken off in no finally');
                }
                if (!offs.some((other) => inAfterEach(other.call))) {
                    faults.push('taken off in no afterEach');
                }
            }
            return { line, event: one.event, written: one.listener.getText(source), listener, faults };
        });
        return { entry, bound };
    });
}

/** A row of the reading on text of its own: a binding's line, the listener's name and what is wrong with it. */
type Read = [number, string | null, string[]];

describe("the unit specs' listeners of `process`, read from their sources as TypeScript (BACKLOG INFRA-218)", () => {
    const entries = readdirSync(resolve(__dirname), { recursive: true, encoding: 'utf8' })
        .map((entry) => entry.split(sep).join('/'))
        .filter((entry) => entry.endsWith('.ts'))
        .sort();
    const every = read(entries.map((entry): [string, string] => [entry, readFileSync(resolve(__dirname, entry), 'utf8')]));
    const path = (entry: string): string => `${UNIT}/${entry}`;

    /** Each binding of `files` that has something wrong with it, by its place, and what. */
    const faultsOf = (files: { entry: string; bound: Binding[] }[]): string[] => files.flatMap((file) => file.bound.filter((one) => one.faults.length > 0).map((one) =>
        `${path(file.entry)}:${one.line}: process.on('${one.event}', ${one.written}) — ${one.faults.join(' and ')}`));

    // Each `.ts` of the folder, at any depth: seventeen are nested, and a listing that stops at the top would read none of them
    it('reads every TypeScript file of the unit folder, at any depth', () => {
        expect(every.map((file) => file.entry)).toEqual(entries);
        expect(entries.filter((entry) => entry.includes('/'))).toContain('text/hints.test.ts');
    });

    // Not vacuous: were the reading blind to a binding — the event under another spelling, the call made through another —, the files would be none, not the
    // table's. A spec that comes to put a listener on rightly is added to the table; one that binds it wrongly is red in the next spec, naming what is missing
    it('names the files that put a listener of the two events on `process`, and they are the table', () => {
        expect(every.filter((file) => file.bound.length > 0).map((file) => path(file.entry))).toEqual(BINDING.map(path));
    });

    it('takes each off by name in the `finally` of a `try` and in an `afterEach`', () => {
        expect(faultsOf(every)).toEqual([]);
    });

    // In its file alone: the item's "in the same file"
    it('a listener taken off in another file is never taken off', () => {
        const files = read([
            ['a.ts', "it('x', () => {\n    process.on('unhandledRejection', hear);\n});"],
            ['b.ts', "afterEach(() => { process.off('unhandledRejection', hear); });\ntry { run(); } finally { process.off('unhandledRejection', hear); }"],
        ]);
        expect(faultsOf(files)).toEqual(["src/test/unit/a.ts:2: process.on('unhandledRejection', hear) — never taken off"]);
    });

    it('a file that does not parse is refused by its first diagnostic, not read as finding nothing', () => {
        expect(() => read([['row.ts', "it('x', () => {"]])).toThrow('row.ts, line 1, does not parse:');
    });

    it('names a listener bound without a name as it is written', () => {
        const files = read([['row.ts', "it('x', () => {\n    process.on('unhandledRejection', this.hear);\n    try { run(); } finally { process.off('unhandledRejection', hear); }\n});"]]);
        expect(faultsOf(files)).toEqual(['src/test/unit/row.ts:2: process.on(\'unhandledRejection\', this.hear) — bound without a name']);
    });

    // The reading on text of its own: what comes off as the item asks — the first three —, what does not, and what only looks like a binding: the last five are
    // the limit the Done when leaves, read by nothing
    it.each<[string, string, Read[]]>([
        ['bound in a spec, and taken off in the `finally` of its `try` and in an `afterEach`',
            "const hear = (): void => {};\nafterEach(() => { process.off('unhandledRejection', hear); });\nit('x', async () => {\n    process.on('unhandledRejection', hear);\n    try { await run(); } finally { process.off('unhandledRejection', hear); }\n});",
            [[4, 'hear', []]]],
        ['by `removeListener`, for `uncaughtException`, in a function expression handed to the hook',
            "const watch = (): void => {};\nafterEach(function () { process.removeListener('uncaughtException', watch); });\nit('x', () => {\n    process.on('uncaughtException', watch);\n    try { run(); } finally { process.removeListener('uncaughtException', watch); }\n});",
            [[4, 'watch', []]]],
        ['with the hook through a name, `test.afterEach`',
            "const hear = (): void => {};\ntest.afterEach(() => { process.off('unhandledRejection', hear); });\nit('x', () => {\n    process.on('unhandledRejection', hear);\n    try { run(); } finally { process.off('unhandledRejection', hear); }\n});",
            [[4, 'hear', []]]],
        ['never taken off',
            "it('x', async () => {\n    process.on('unhandledRejection', hear);\n    await run();\n});",
            [[2, 'hear', ['never taken off']]]],
        ['taken off in neither: at the end of the spec',
            "it('x', async () => {\n    process.on('unhandledRejection', hear);\n    await run();\n    process.off('unhandledRejection', hear);\n});",
            [[2, 'hear', ['taken off in no finally', 'taken off in no afterEach']]]],
        ['taken off in the `finally` alone',
            "it('x', () => {\n    process.on('unhandledRejection', hear);\n    try { run(); } finally { process.off('unhandledRejection', hear); }\n});",
            [[2, 'hear', ['taken off in no afterEach']]]],
        ['taken off in the `afterEach` alone',
            "afterEach(() => { process.off('unhandledRejection', hear); });\nit('x', () => {\n    process.on('unhandledRejection', hear);\n});",
            [[3, 'hear', ['taken off in no finally']]]],
        ['taken off under another name: the listener',
            "const other = (): void => {};\nafterEach(() => { process.off('unhandledRejection', other); });\nit('x', () => {\n    process.on('unhandledRejection', hear);\n    try { run(); } finally { process.off('unhandledRejection', other); }\n});",
            [[4, 'hear', ['never taken off']]]],
        ['taken off under another name: the event',
            "afterEach(() => { process.off('uncaughtException', hear); });\nit('x', () => {\n    process.on('unhandledRejection', hear);\n    try { run(); } finally { process.off('uncaughtException', hear); }\n});",
            [[3, 'hear', ['never taken off']]]],
        ['taken off under another name: the method',
            "const stop = process.off;\nafterEach(() => { stop('unhandledRejection', hear); });\nit('x', () => {\n    process.on('unhandledRejection', hear);\n    try { run(); } finally { stop('unhandledRejection', hear); }\n});",
            [[4, 'hear', ['never taken off']]]],
        ['bound without a name',
            "afterEach(() => { process.off('unhandledRejection', hear); });\nit('x', () => {\n    process.on('unhandledRejection', () => {});\n    try { run(); } finally { process.off('unhandledRejection', hear); }\n});",
            [[3, null, ['bound without a name']]]],
        ["a `finally` inside the `afterEach`'s callback: the hook's alone",
            "afterEach(() => {\n    try { ledger(); } finally { process.off('unhandledRejection', hear); }\n});\nit('x', () => {\n    process.on('unhandledRejection', hear);\n});",
            [[5, 'hear', ['taken off in no finally']]]],
        ['a call written in a function inside the `finally`: at another time, or never',
            "afterEach(() => { process.off('unhandledRejection', hear); });\nit('x', () => {\n    process.on('unhandledRejection', hear);\n    try { run(); } finally { const later = () => process.off('unhandledRejection', hear); }\n});",
            [[3, 'hear', ['taken off in no finally']]]],
        ["a call written in a function inside the `afterEach`'s callback",
            "afterEach(() => { later(() => process.off('unhandledRejection', hear)); });\nit('x', () => {\n    process.on('unhandledRejection', hear);\n    try { run(); } finally { process.off('unhandledRejection', hear); }\n});",
            [[3, 'hear', ['taken off in no afterEach']]]],
        ['a signal: not read', "it('x', () => {\n    process.on('SIGINT', handler);\n});", []],
        ['an event that is no literal: not read', "process.on(event, hear);", []],
        ['through `addListener`: not read', "process.addListener('unhandledRejection', hear);", []],
        ['through another name for `process`: not read', "const p = process; p.on('unhandledRejection', hear);", []],
        ['a mention in a comment and in a string: no node', "// process.on('unhandledRejection', hear);\nconst code = \"process.on('unhandledRejection', hear)\";", []],
    ])('%s: reads as the row says', (_title, text, expected) => {
        expect(read([['row.ts', text]])[0].bound.map((one) => [one.line, one.listener, one.faults])).toEqual(expected);
    });
});
