import { readdirSync, readFileSync } from 'fs';
import { resolve } from 'path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { LANGUAGES } from '../../text/languages';

// BACKLOG P2-201b. The hazard of P2-201a where no helper stands: `vscode.workspace.openTextDocument({ language, content })` written inline
// in a spec opens an untitled document under the first name VS Code finds free — on 1.74.0 the name of a document the spec before
// closed, whose closing may take the new one (CLAUDE.md, Gotchas). The helper `openUntitled` (`src/test/suite/untitled.ts`) reads the
// document back and opens again. So the suite's sources are read here as TypeScript, and a spec of the files this item covers is red
// where it opens an untitled document with `openTextDocument` — handed an object literal, or nothing, which opens an empty one —, not
// only where the opening fails. Since P2-201c every spec file of the suite that opens one asks the helper, and one spec reads every
// TypeScript file of the folder: one added to the suite since is held too, whatever its name. Seen since P2-343, where the reading was
// blind: a callee behind a wrapper `unwrapped` knows — parentheses, `!` or `as` in the table's rows —, taken off the callee as off an
// argument. Not seen: an object built elsewhere and handed over by name; a first argument that is no object literal on its face — an
// `await`, a conditional —, which reads as a file on disk; and the function under another name — renamed, or reached as
// `workspace['openTextDocument']` —; nothing in the suite does any of these.
//
// The helper is asked (language, content): two strings, which the compiler cannot tell apart when a call swaps them. So the reading
// holds the order of every call the suite makes: the first argument names a language — a string literal `LANGUAGES` holds, by
// LeetCode's slug or by one VS Code gives its files, or a name that starts with `language` —, and the second names none. No call the
// reading accepts is accepted with its arguments the other way round, and a spec swaps every call there is.

// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const suite = resolve(__dirname, '..', 'suite');

/**
 * The spec files that ask `openUntitled` (BACKLOG P2-201b, P2-201c) — every spec file of the suite that opens an untitled document, and
 * no other, as a spec holds. A spec file that opens none is not named here; that no file of the suite's folder opens one with
 * `openTextDocument`, the helper's own module alone excepted, is read from the folder by a spec of its own.
 */
const THROUGH_THE_HELPER = [
    'acceptance.test.ts',
    'daily.test.ts',
    'defaultMessages.test.ts',
    'extension.test.ts',
    'fetchAndInsert.test.ts',
    'newFile.test.ts',
    'pickProblem.test.ts',
    'problemLink.test.ts',
    'showHints.test.ts',
];

/** Every language a string literal can name to the reading: LeetCode's slug of a row of `LANGUAGES`, and each one VS Code gives its files. */
const LANGUAGES_NAMED = new Set(LANGUAGES.flatMap((row) => [row.slug, ...row.editorLanguages]));

function parse(file: string, text: string): ts.SourceFile {
    return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
}

/** A file of the suite's folder, parsed; one that is not there is an error naming its path. */
function sourceOf(entry: string): ts.SourceFile {
    return parse(`src/test/suite/${entry}`, readFileSync(resolve(suite, entry), 'utf8'));
}

/**
 * Every call in `source` of a function called `name` — `vscode.workspace.name(…)`, a bare `name(…)`, `name?.(…)` —, in order. A name in
 * a comment or in a string is no call. The callee is read with its wrappers off (`unwrapped`, whose list is its own): `(name)(…)`,
 * `name!(…)` and `(name as …)(…)` are calls of `name` too (BACKLOG P2-343).
 */
function callsOf(source: ts.SourceFile, name: string): ts.CallExpression[] {
    const found: ts.CallExpression[] = [];
    const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node)) {
            const callee = unwrapped(node.expression);
            const called = ts.isPropertyAccessExpression(callee) ? callee.name : ts.isIdentifier(callee) ? callee : undefined;
            if (called !== undefined && called.text === name) {
                found.push(node);
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
}

/** `expression` with what only wraps another taken off: parentheses, `as`, a type assertion, `!`, `satisfies`. */
function unwrapped(expression: ts.Expression): ts.Expression {
    if (ts.isParenthesizedExpression(expression) || ts.isAsExpression(expression) || ts.isTypeAssertionExpression(expression)
        || ts.isNonNullExpression(expression) || ts.isSatisfiesExpression(expression)) {
        return unwrapped(expression.expression);
    }
    return expression;
}

/** Whether `call` of `openTextDocument` opens an untitled document: it is handed an object literal — a spread makes one too —, or nothing at all, which opens an empty one. Handed anything else, it names a file on disk. */
function opensUntitled(call: ts.CallExpression): boolean {
    const [argument] = call.arguments;
    return argument === undefined || ts.isObjectLiteralExpression(unwrapped(argument));
}

/** Whether `argument` of `openUntitled` names a language: a string literal `LANGUAGES` holds, or a name that starts with `language`. */
function namesLanguage(argument: ts.Expression): boolean {
    if (ts.isStringLiteralLike(argument)) {
        return LANGUAGES_NAMED.has(argument.text);
    }
    return ts.isIdentifier(argument) && argument.text.startsWith('language');
}

/** Why a call of `openUntitled` is not asked (language, content); `undefined` when it is. */
function orderFault(call: ts.CallExpression): string | undefined {
    const [language, content] = call.arguments;
    if (call.arguments.length !== 2 || language === undefined || content === undefined) {
        return `asked for ${call.arguments.length} argument${call.arguments.length === 1 ? '' : 's'}`;
    }
    if (!namesLanguage(language) || namesLanguage(content)) {
        return `asked (${language.getText()}, ${content.getText()}): the language comes first, a string literal LANGUAGES holds or a name starting with "language"`;
    }
    return undefined;
}

/** `call`'s text with its two arguments the other way round. Asked of a call with two alone: its callers see to that. */
function withArgumentsSwapped(source: ts.SourceFile, call: ts.CallExpression): string {
    const text = call.getText(source);
    const start = call.getStart(source);
    const [language, content] = call.arguments;
    return `${text.slice(0, call.arguments.pos - start)}${content.getText(source)}, ${language.getText(source)}${text.slice(call.arguments.end - start)}`;
}

/** For each call of `openUntitled` in `text`, whether the reading accepts its arguments. */
function accepted(text: string): boolean[] {
    return callsOf(parse('probe.ts', text), 'openUntitled').map((call) => orderFault(call) === undefined);
}

/** `call`'s place: its file and line. */
function at(source: ts.SourceFile, call: ts.CallExpression): string {
    return `${source.fileName}:${source.getLineAndCharacterOfPosition(call.getStart(source)).line + 1}`;
}

/** Where `source` opens an untitled document with `openTextDocument`, each by its line. */
function inlineOpens(source: ts.SourceFile): string[] {
    return callsOf(source, 'openTextDocument').filter(opensUntitled).map((call) => at(source, call));
}

describe("the suite's untitled documents, read from its sources as TypeScript (BACKLOG P2-201b)", () => {
    const entries = readdirSync(suite).filter((entry) => entry.endsWith('.ts')).sort();
    const every = entries.map(sourceOf);

    it('reads the files it names, and finds calls of both functions in the suite', () => {
        expect(entries).toEqual(expect.arrayContaining([...THROUGH_THE_HELPER, 'untitled.ts']));
        expect(every.flatMap((source) => callsOf(source, 'openUntitled')).length).toBeGreaterThan(0);
        expect(every.flatMap((source) => callsOf(source, 'openTextDocument')).length).toBeGreaterThan(0);
    });

    it.each(THROUGH_THE_HELPER)('%s: every untitled document is opened through openUntitled, none with openTextDocument', (entry) => {
        const source = sourceOf(entry);
        // A file that stops asking the helper altogether is not "nothing found": it changed its documents, and this table is to change with it
        expect(callsOf(source, 'openUntitled').length, 'the helper is asked in this file').toBeGreaterThan(0);
        expect(inlineOpens(source), 'openUntitled(language, content) of src/test/suite/untitled.ts reads an untitled document back; openTextDocument does not')
            .toEqual([]);
    });

    // Every TypeScript file of the suite's folder, whatever its name — the spec files and the modules they share —, not a table's. The one
    // opening with openTextDocument that stays is the helper's own, and that it is seen is the control: on the sources as they are the
    // reading is not blind. A file that opens one inline — changed, or added to the suite since — is red here before any table names it
    it('no file of the suite opens an untitled document with openTextDocument but the helper', () => {
        const files = every.flatMap((source) => callsOf(source, 'openTextDocument').filter(opensUntitled).map(() => source.fileName));
        expect(files, 'openUntitled(language, content) of src/test/suite/untitled.ts reads an untitled document back; openTextDocument does not')
            .toEqual(['src/test/suite/untitled.ts']);
    });

    // The table names the spec files that ask the helper — all of them, and no other. A spec file that starts to ask it is added to the
    // table, where its own spec asks the helper of that file, so that one changed to files on disk is not "nothing found"; one that stops is taken out
    it('the table names every spec file that asks the helper, and no other', () => {
        const asking = every.filter((source) => source.fileName.endsWith('.test.ts') && callsOf(source, 'openUntitled').length > 0);
        expect(asking.map((source) => source.fileName)).toEqual(THROUGH_THE_HELPER.map((entry) => `src/test/suite/${entry}`));
    });

    it('every call of openUntitled in the suite is asked (language, content)', () => {
        const wrong = every.flatMap((source) => callsOf(source, 'openUntitled').flatMap((call) => {
            const fault = orderFault(call);
            return fault === undefined ? [] : [`${at(source, call)}: openUntitled is ${fault}.`];
        }));
        expect(wrong).toEqual([]);
    });

    it('and none would be with its arguments the other way round: every call of the suite, swapped, is refused', () => {
        const calls = every.flatMap((source) => callsOf(source, 'openUntitled').map((call) => ({ source, call })));
        // At least one call of the helper for each file of the table: were the suite to make no call, nothing would be swapped
        expect(calls.length).toBeGreaterThanOrEqual(THROUGH_THE_HELPER.length);
        // A call with another count than two has no pair to swap: the spec before names it
        const passed = calls
            .filter(({ call }) => call.arguments.length === 2)
            .filter(({ source, call }) => accepted(withArgumentsSwapped(source, call)).includes(true))
            .map(({ source, call }) => at(source, call));
        expect(passed, 'accepted with its arguments the other way round').toEqual([]);
    });

    // The reading on text of its own: what opens an untitled document, and what a file on disk
    it.each([
        ["await vscode.workspace.openTextDocument({ language: 'python', content: 'x = 1\\n' });", [true]],
        ["vscode.workspace.openTextDocument({ content: 'other' })", [true]],
        ['vscode.workspace.openTextDocument()', [true]],
        ['vscode.workspace.openTextDocument(({ language, content } as { language: string; content: string }))', [true]],
        ["const { openTextDocument } = vscode.workspace; openTextDocument({ language, content });", [true]],
        ["vscode.workspace.openTextDocument?.({ language: 'python', content: '' })", [true]],
        // The callee behind parentheses, `!` and `as` is the callee still (BACKLOG P2-343), and such a callee handed a file opens none
        ["(vscode.workspace.openTextDocument)({ language: 'python', content: 'x = 1\\n' })", [true]],
        ["vscode.workspace.openTextDocument!({ language: 'python', content: 'x = 1\\n' })", [true]],
        ['(vscode.workspace.openTextDocument as typeof vscode.workspace.openTextDocument)({ content: "other" })', [true]],
        ['(vscode.workspace.openTextDocument as typeof vscode.workspace.openTextDocument)(vscode.Uri.file(file))', [false]],
        ['vscode.workspace.openTextDocument({ ...base, content: "x" })', [true]],
        ['vscode.workspace.openTextDocument(vscode.Uri.file(file))', [false]],
        ['vscode.workspace.openTextDocument(file)', [false]],
        ['vscode.workspace.openTextDocument(<vscode.Uri>uri)!', [false]],
        ['vscode.window.showTextDocument(await vscode.workspace.openTextDocument(document))', [false]],
        ["// vscode.workspace.openTextDocument({ language: 'python', content: 'x = 1\\n' });", []],
        ["const text = 'vscode.workspace.openTextDocument({ language: \"python\" });';", []],
    ])('in %s, openTextDocument opens an untitled document: %j', (text, opens) => {
        expect(callsOf(parse('probe.ts', text), 'openTextDocument').map(opensUntitled)).toEqual(opens);
    });

    // The reading on text of its own: the four shapes the suite writes, right and swapped, and what is no (language, content) at all.
    // A language `LANGUAGES` does not hold is named by a variable, as `plaintext` is in pickProblem.test.ts, daily.test.ts and newFile.test.ts.
    // `callsOf` reads both functions, so a helper behind a wrapper on its callee is asked its order too (BACKLOG P2-343)
    it.each([
        ["openUntitled('python', 'x = 1\\n')", [true]],
        ["openUntitled('java', text)", [true]],
        ["openUntitled(languageId, 'x = 1\\n')", [true]],
        ['openUntitled(language, content)', [true]],
        ["openUntitled('python3', 'x = 1\\n')", [true]],
        ["(openUntitled as typeof openUntitled)('python', 'x = 1\\n')", [true]],
        ["(openUntitled as typeof openUntitled)('x = 1\\n', 'python')", [false]],
        ["openUntitled('x = 1\\n', 'python')", [false]],
        ["openUntitled(text, 'python')", [false]],
        ["openUntitled('x = 1\\n', languageId)", [false]],
        ['openUntitled(content, language)', [false]],
        ["openUntitled('python')", [false]],
        ["openUntitled()", [false]],
        ["openUntitled('python', 'x = 1\\n', 1)", [false]],
        ["openUntitled('plaintext', 'x = 1\\n')", [false]],
        ["openUntitled(setting === 'auto' ? 'python' : setting, 'x = 1\\n')", [false]],
    ])('in %s, openUntitled is asked (language, content): %j', (text, acceptedCalls) => {
        expect(accepted(text)).toEqual(acceptedCalls);
    });
});
