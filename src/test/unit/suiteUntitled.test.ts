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
// only where the opening fails. Not seen: an object built elsewhere and handed over by name; a first argument that is no object literal
// on its face — an `await`, a conditional —, which reads as a file on disk; and the function under another name, renamed or reached as
// `workspace['openTextDocument']`; nothing in the suite does any of these.
//
// The helper is asked (language, content): two strings, which the compiler cannot tell apart when a call swaps them. So the reading
// holds the order of every call the suite makes: the first argument names a language — a string literal `LANGUAGES` holds, by
// LeetCode's slug or by one VS Code gives its files, or a name that starts with `language` —, and the second names none. No call the
// reading accepts is accepted with its arguments the other way round, and a spec swaps every call there is.

// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const suite = resolve(__dirname, '..', 'suite');

/**
 * The spec files whose every untitled document is opened through `openUntitled` (BACKLOG P2-201b). Not among them yet:
 * `extension.test.ts`, `newFile.test.ts` and `acceptance.test.ts` still open inline — P2-201c takes them, and adds them here.
 */
const THROUGH_THE_HELPER = [
    'daily.test.ts',
    'defaultMessages.test.ts',
    'fetchAndInsert.test.ts',
    'pickProblem.test.ts',
    'problemLink.test.ts',
    'showHints.test.ts',
];

/** The spec files P2-201c has yet to take. */
const NOT_YET = ['acceptance.test.ts', 'extension.test.ts', 'newFile.test.ts'];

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
 * a comment or in a string is no call.
 */
function callsOf(source: ts.SourceFile, name: string): ts.CallExpression[] {
    const found: ts.CallExpression[] = [];
    const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node)) {
            const callee = node.expression;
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
        expect(entries).toEqual(expect.arrayContaining([...THROUGH_THE_HELPER, ...NOT_YET, 'untitled.ts']));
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

    // The reading is not blind on the sources as they are: it sees the one opening with openTextDocument that stays — the helper's own —,
    // and the inline openings of each file P2-201c has yet to take
    it('sees an opening with openTextDocument where there is one: the helper, and each file P2-201c has yet to take', () => {
        expect(inlineOpens(sourceOf('untitled.ts'))).toHaveLength(1);
        for (const entry of NOT_YET) {
            expect(inlineOpens(sourceOf(entry)).length, entry).toBeGreaterThan(0);
        }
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
        // At least the helper's callers of the six files: were the suite to make no call, nothing would be swapped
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
    // A language `LANGUAGES` does not hold is named by a variable, as `plaintext` is in pickProblem.test.ts
    it.each([
        ["openUntitled('python', 'x = 1\\n')", [true]],
        ["openUntitled('java', text)", [true]],
        ["openUntitled(languageId, 'x = 1\\n')", [true]],
        ['openUntitled(language, content)', [true]],
        ["openUntitled('python3', 'x = 1\\n')", [true]],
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
