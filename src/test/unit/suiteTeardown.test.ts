import { readdirSync, readFileSync } from 'fs';
import { resolve, sep } from 'path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// BACKLOG P2-65. A suite of `src/test/suite/extension.test.ts` writes a setting into the user settings of the test's profile and shows an
// untitled document. Its `teardown` puts the setting back, checks that it is back at its default, and closes the editors — in that order
// up to P2-65, so that a failed check threw out of the teardown before the editors were closed. Executed, in a mocha 10.8.2 of the
// suite's own on VS Code 1.149.0 [2026-12-03], with after-each hooks — what the `tdd` `teardown` is — and with after-all ones: the next
// suite ran, and its test found the dirty untitled document the one before had typed into (after an after-each failure, the tests of the
// suite's own after the failed one do not run); and a hook registered before another that closes the editors, failing, kept that one from
// running. The editors are closed first now. A run that passes shows nothing of the order of a teardown's statements, so the files are
// read here as TypeScript — since BACKLOG P2-405 every spec file of `src/test/suite`, at any depth: its suite of `leetcode.workspaceFolder`
// in `newFile.test.ts` checked its setting before it closed the editors, where the reading of `extension.test.ts` alone did not look. A
// teardown that both closes the editors and checks a setting is judged: no statement ahead of the closing may write a setting or check one;
// and in a suite of the table no hook writes a setting or checks without closing, for a second hook may be registered before the one that
// closes. A close made inside a function written in the hook, or under a condition, a loop or a `try`, reads as none: it may not be made;
// a write or a check made under a condition counts all the same. Not judged: a teardown that closes no editor or checks nothing — the two
// suites that close the editors and write a setting and check none are left so by a human's decision (P2-405). Not seen: a hook whose function is written elsewhere and handed over by name; whether a statement awaits its
// call; a check that does not go through `assert`; a setting written with a key that is no string literal; a command run through an
// element access; a `return` or a `throw` ahead of the close in the same block, past which the close reads as made (BACKLOG P2-406).

// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const SUITE = resolve(__dirname, '..', 'suite');

/** Every spec file of the suite's folder, at any depth — a `*.test.ts` —, by its path under `src/test/suite` with `/` between folders, sorted. */
const FILES = readdirSync(SUITE, { recursive: true, encoding: 'utf8' })
    .map((file) => file.split(sep).join('/'))
    .filter((file) => file.endsWith('.test.ts'))
    .sort();

/**
 * The suites of the suite's folder whose teardown closes the editors, writes a setting back and checks it, by file and title: the files in
 * the order of `FILES`, a file's suites in its order. The Why of P2-65 names the first of `extension.test.ts` as the one that closed first
 * already; P2-405 the one of `newFile.test.ts` named for `leetcode.workspaceFolder`, which did not.
 */
const CHECKED: [file: string, suite: string][] = [
    // Its teardown puts VS Code's own functions and the setting leetcode.language back, and checks them (BACKLOG P2-172)
    ['commands.test.ts', 'every contributed command, run by VS Code'],
    ['daily.test.ts', 'the setting leetcode.language, as Fetch Daily Problem reads it'],
    // Its teardown puts VS Code's own functions back and checks them, and writes no setting: the reading takes every check through `assert`
    // for one (`WRITES_NONE`)
    ['defaultMessages.test.ts', "the commands' default messages"],
    ['extension.test.ts', 'the setting leetcode.makeRunnable'],
    ['extension.test.ts', 'the setting leetcode.showHeader'],
    ['fetchAndInsert.test.ts', 'the setting leetcode.insertPosition, from VS Code'],
    ['newFile.test.ts', 'the setting leetcode.workspaceFolder'],
    ['newFile.test.ts', 'LeetCode: New Problem File'],
    ['pickProblem.test.ts', 'the setting leetcode.language, as LeetCode: Fetch Problem reads it'],
];

/** The suites of the table whose teardown closes the editors and checks, and writes no setting. */
const WRITES_NONE = ["defaultMessages.test.ts, the commands' default messages"];

/**
 * The suites whose teardown removes its folder in a `finally`, so that a failed check leaves no folder of `mkdtemp` behind: P2-405's, and
 * the one of `defaultMessages.test.ts` its review named.
 */
const REMOVES_IN_FINALLY: [file: string, suite: string][] = [
    ['defaultMessages.test.ts', "the commands' default messages"],
    ['newFile.test.ts', 'the setting leetcode.workspaceFolder'],
];

/**
 * The command of VS Code that closes every editor, and the hooks of mocha's `tdd` interface that run after tests: `teardown` after each
 * test of its suite (`afterEach`), `suiteTeardown` once a suite's tests are done.
 */
const CLOSE_EDITORS = 'workbench.action.closeAllEditors';
const HOOKS = ['teardown', 'suiteTeardown'];

/**
 * `text` parsed as TypeScript, parents set. A text that does not parse is refused by its first diagnostic: the parser gives nodes of such a
 * text still, and a reading of it may find nothing (BACKLOG P2-372).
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

/** `file` of `FILES` parsed, named by its path under `src/test/suite`. */
function source(file: string): ts.SourceFile {
    return parse(file, readFileSync(resolve(SUITE, file), 'utf8'));
}

/** `expression` with what only wraps another taken off: parentheses, `as`, a type assertion, `!`, `satisfies`. */
function unwrapped(expression: ts.Expression): ts.Expression {
    if (ts.isParenthesizedExpression(expression) || ts.isAsExpression(expression) || ts.isTypeAssertionExpression(expression)
        || ts.isNonNullExpression(expression) || ts.isSatisfiesExpression(expression)) {
        return unwrapped(expression.expression);
    }
    return expression;
}

/** The name `call` calls — `vscode.commands.executeCommand(…)`: `executeCommand`; `teardown(…)`: `teardown` —, or `undefined`: an element access, a call of a call. */
function called(call: ts.CallExpression): string | undefined {
    const callee = unwrapped(call.expression);
    if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.name)) {
        return callee.name.text;
    }
    return ts.isIdentifier(callee) ? callee.text : undefined;
}

const isFunctionLike = (node: ts.Node): boolean =>
    ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)
    || ts.isConstructorDeclaration(node) || ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node);

/** Whether what is written under `node` runs by a condition, by a loop or by an exception: a call made there may not be made. */
function isConditional(node: ts.Node): boolean {
    const logical = ts.isBinaryExpression(node) && [
        ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken,
    ].includes(node.operatorToken.kind);
    return logical || ts.isIfStatement(node) || ts.isConditionalExpression(node) || ts.isForStatement(node) || ts.isForOfStatement(node)
        || ts.isForInStatement(node) || ts.isWhileStatement(node) || ts.isDoStatement(node) || ts.isSwitchStatement(node) || ts.isTryStatement(node)
        || ts.isCatchClause(node);
}

/**
 * Every call in `node`, in the order of the text, each with whether it is made under a condition, a loop or a `try`; not looking into a
 * function declared or written inside `node`: its code runs at another time, or never.
 */
function callsIn(node: ts.Node): { call: ts.CallExpression; conditional: boolean }[] {
    const found: { call: ts.CallExpression; conditional: boolean }[] = [];
    const visit = (child: ts.Node, conditional: boolean): void => {
        if (isFunctionLike(child)) {
            return;
        }
        if (ts.isCallExpression(child)) {
            found.push({ call: child, conditional });
        }
        ts.forEachChild(child, (grandchild) => visit(grandchild, conditional || isConditional(child)));
    };
    visit(node, false);
    return found;
}

/** Whether `call` runs `command` of VS Code: `executeCommand(command, …)`, the command a string literal names. */
function runs(call: ts.CallExpression, command: string): boolean {
    const [argument] = call.arguments;
    return called(call) === 'executeCommand' && argument !== undefined && ts.isStringLiteralLike(argument) && argument.text === command;
}

/** Whether `call` checks something through `assert`: `assert.strictEqual(…)`, `assert(…)`. */
function checks(call: ts.CallExpression): boolean {
    const callee = unwrapped(call.expression);
    return (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && callee.expression.text === 'assert')
        || (ts.isIdentifier(callee) && callee.text === 'assert');
}

/** Whether `call` writes a setting: `update(key, …)`, the key a string literal. */
function writes(call: ts.CallExpression): boolean {
    const [key] = call.arguments;
    return called(call) === 'update' && key !== undefined && ts.isStringLiteralLike(key);
}

/** A hook of the suite: its call, the suite it is written in, and what each statement of its body does. */
interface Hook {
    call: ts.CallExpression;
    /** The title of the nearest `suite(…)` around the call; `undefined` in no suite. */
    suite: string | undefined;
    /** Per statement of the hook's body, in order. */
    marks: { closes: boolean; writes: boolean; checks: boolean }[];
}

/** The title of the nearest call of `suite` around `node` — a string literal —; `undefined` in no suite. */
function suiteOf(node: ts.Node): string | undefined {
    for (let above = node; above.parent !== undefined; above = above.parent) {
        if (ts.isCallExpression(above) && called(above) === 'suite') {
            const [title] = above.arguments;
            if (title !== undefined && ts.isStringLiteralLike(title)) {
                return title.text;
            }
        }
    }
    return undefined;
}

/** Every hook of `source` — a call of `teardown` or of `suiteTeardown` —, in the order of the text. */
function hooks(source: ts.SourceFile): Hook[] {
    const found: Hook[] = [];
    const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node) && HOOKS.includes(called(node) ?? '')) {
            const [hook] = node.arguments;
            const body = hook !== undefined && (ts.isArrowFunction(hook) || ts.isFunctionExpression(hook)) ? hook.body : undefined;
            // A block's statements; a body that is one expression — `teardown(() => emitter.dispose())` — is its one statement
            const statements: ts.Node[] = body === undefined ? [] : ts.isBlock(body) ? [...body.statements] : [body];
            found.push({
                call: node,
                suite: suiteOf(node),
                marks: statements.map((statement) => {
                    const calls = callsIn(statement);
                    // A write or a check made under a condition counts all the same: it may throw ahead of the closing
                    return {
                        closes: calls.some(({ call, conditional }) => !conditional && runs(call, CLOSE_EDITORS)),
                        writes: calls.some(({ call }) => writes(call)),
                        checks: calls.some(({ call }) => checks(call)),
                    };
                }),
            });
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
}

/** Whether the hook is of the kind P2-65 is of: it closes the editors, and it checks a setting. */
function judged(hook: Hook): boolean {
    return hook.marks.some((mark) => mark.closes) && hook.marks.some((mark) => mark.checks);
}

/**
 * Whether the hook writes a setting or checks something and closes the editors nowhere. Of no kind to the reading on its own, in a suite
 * whose other hook closes them it is the hazard again: mocha runs a suite's hooks of one kind in the order they are registered and stops
 * at the first that fails, so one registered before the closing hook throws first.
 */
function careless(hook: Hook): boolean {
    return !hook.marks.some((mark) => mark.closes) && hook.marks.some((mark) => mark.writes || mark.checks);
}

/** What the hook's body does nowhere: it closes the editors nowhere, writes no setting, checks nothing. */
function missing(hook: Hook): string[] {
    return (['closes', 'writes', 'checks'] as const)
        .filter((kind) => !hook.marks.some((mark) => mark[kind]))
        .map((kind) => ({ closes: 'closes the editors nowhere', writes: 'writes no setting', checks: 'checks nothing' })[kind]);
}

/**
 * Why a judged hook leaves a failed check ahead of the closing of the editors; `undefined` where the editors are closed before every
 * statement that writes a setting or checks one.
 */
function fault(hook: Hook): string | undefined {
    const first = hook.marks.findIndex((mark) => mark.closes);
    const ahead = hook.marks.flatMap((mark, index) => (index < first && (mark.writes || mark.checks)
        ? [`statement ${index + 1} ${mark.checks ? 'checks a setting' : 'writes a setting'}`]
        : []));
    return ahead.length === 0 ? undefined : `${ahead.join(' and ')} before statement ${first + 1} closes the editors`;
}

/** The faults of every judged hook of `source`, each where it is written. */
function faults(source: ts.SourceFile): string[] {
    return hooks(source).filter(judged).flatMap((hook) => {
        const why = fault(hook);
        const line = source.getLineAndCharacterOfPosition(hook.call.getStart(source)).line + 1;
        return why === undefined ? [] : [`${source.fileName}:${line} (${hook.suite ?? 'no suite'}): ${why}`];
    });
}

/** The reading of the one hook in `text`: whether it is judged, and its fault. */
function read(text: string): { judged: boolean; fault?: string } {
    const [hook, ...others] = hooks(parse('probe.ts', text));
    if (hook === undefined || others.length > 0) {
        throw new Error('the text is to hold one hook');
    }
    return { judged: judged(hook), fault: fault(hook) };
}

/** How many hooks in `text` write a setting or check something and close the editors nowhere. */
function carelessIn(text: string): number {
    return hooks(parse('probe.ts', text)).filter(careless).length;
}

/**
 * Per call of `removeFolder` in the hook's function — not in a function written inside it —, in the order of the text: whether it is
 * written in the `finally` block of a `try` of that function, which runs though the statements before it throw.
 */
function removals(hook: ts.CallExpression): boolean[] {
    const [body] = hook.arguments;
    if (body === undefined) {
        return [];
    }
    return callsIn(body.kind === ts.SyntaxKind.ArrowFunction || body.kind === ts.SyntaxKind.FunctionExpression ? (body as ts.ArrowFunction).body : body)
        .filter(({ call }) => called(call) === 'removeFolder')
        .map(({ call }) => {
            for (let above: ts.Node = call; above !== body; above = above.parent) {
                if (ts.isTryStatement(above.parent) && above.parent.finallyBlock === above) {
                    return true;
                }
            }
            return false;
        });
}

describe("the teardowns of every spec file of src/test/suite, read from their sources as TypeScript (BACKLOG P2-65, P2-405)", () => {
    // Not "nothing read": the folder's spec files are found, the two that hold the suites P2-65 and P2-405 named among them
    it('the spec files of the folder are read, extension.test.ts and newFile.test.ts among them', () => {
        expect(FILES).toEqual(expect.arrayContaining(['extension.test.ts', 'newFile.test.ts']));
    });

    // The table names the suites whose teardown closes the editors and checks a setting: all of them, in every spec file, and no other. A
    // suite that comes to have one is red here until it is added, where the spec after holds its teardown to stay of the kind
    it('the table names every suite whose teardown closes the editors and checks a setting, and no other', () => {
        expect(FILES.flatMap((file) => hooks(source(file)).filter(judged).map((hook) => [file, hook.suite]))).toEqual(CHECKED);
    });

    // Not "nothing found": each suite of the table still has a teardown that closes the editors, writes a setting back and checks it. One
    // that stopped checking — or closing — is named here: it would else be of no kind, and the spec after would say nothing of its order.
    // Nor may a second hook of the suite write a setting or check without closing: registered before the closing one, it is the hazard again
    it.each(CHECKED)('%s, %s: a teardown of the suite closes the editors, writes a setting back and checks it; no hook of it writes or checks without closing', (file, title) => {
        const own = hooks(source(file)).filter((hook) => hook.suite === title);
        expect(own.map(missing), `a teardown of the suite "${title}" in src/test/suite/${file}, and what its body does nowhere`)
            .toContainEqual(WRITES_NONE.includes(`${file}, ${title}`) ? ['writes no setting'] : []);
        expect(own.filter(careless).length, `a hook of the suite "${title}" that writes a setting or checks, and closes the editors nowhere`).toBe(0);
    });

    it('each such teardown closes the editors first: no statement ahead of the closing writes a setting or checks one', () => {
        expect(FILES.flatMap((file) => faults(source(file)))).toEqual([]);
    });

    // P2-405's Done when: the folder goes though the check fail. Each teardown of those suites calls `removeFolder` in a `finally` alone
    it.each(REMOVES_IN_FINALLY)('%s, %s: its teardown removes its folder in a finally, and nowhere else', (file, title) => {
        const own = hooks(source(file)).filter((hook) => hook.suite === title);
        expect(own.map((hook) => removals(hook.call)), `the calls of removeFolder in each hook of the suite "${title}": whether each is in a finally`).toEqual([[true]]);
    });

    const CLOSE = `await vscode.commands.executeCommand('${CLOSE_EDITORS}');`;
    const WRITE = "await vscode.workspace.getConfiguration('leetcode').update('showHeader', undefined, vscode.ConfigurationTarget.Global);";
    const CHECK = "assert.strictEqual(vscode.workspace.getConfiguration('leetcode').get<unknown>('showHeader'), true, 'back at its default');";

    // The reading of the removal on text of its own
    it.each([
        ['removed in a finally after the check', `try { ${CHECK} } finally { await removeFolder(root); }`, [true]],
        ['removed after the check, in no try', `${CHECK} await removeFolder(root);`, [false]],
        ['removed in the try block itself', `try { ${CHECK} await removeFolder(root); } finally { /* nothing */ }`, [false]],
        ['removed in a catch clause', `try { ${CHECK} } catch { await removeFolder(root); }`, [false]],
        ['removed in a finally of a function written in the hook: its code runs at another time', `const later = async () => { try { ${CHECK} } finally { await removeFolder(root); } };`, []],
    ])('a hook in which the folder is %s: read as %j', (_where, body, expected) => {
        const [hook] = hooks(parse('probe.ts', `teardown(async () => { ${body} })`));
        expect(removals(hook.call)).toEqual(expected);
    });

    // The reading on text of its own: every order of the three, what is of no kind, and the shapes a statement can take
    it.each([
        ['the editors closed, the setting written, the setting checked', 'teardown', [CLOSE, WRITE, CHECK], { judged: true, fault: undefined }],
        ['the setting written, the setting checked, the editors closed: the suite of leetcode.showHeader before P2-65', 'teardown', [WRITE, CHECK, CLOSE],
            { judged: true, fault: 'statement 1 writes a setting and statement 2 checks a setting before statement 3 closes the editors' }],
        ['the setting written, the editors closed, the setting checked', 'teardown', [WRITE, CLOSE, CHECK],
            { judged: true, fault: 'statement 1 writes a setting before statement 2 closes the editors' }],
        ['the setting checked, the editors closed, the setting written', 'teardown', [CHECK, CLOSE, WRITE],
            { judged: true, fault: 'statement 1 checks a setting before statement 2 closes the editors' }],
        ['the editors closed, the setting checked, the setting written', 'teardown', [CLOSE, CHECK, WRITE], { judged: true, fault: undefined }],
        ['the editors closed before and after the rest', 'teardown', [CLOSE, WRITE, CHECK, CLOSE], { judged: true, fault: undefined }],
        ['the editors closed, the call not awaited: read as closed', 'teardown', [`vscode.commands.executeCommand('${CLOSE_EDITORS}');`, CHECK],
            { judged: true, fault: undefined }],
        ['the editors closed and the setting written, nothing checked', 'teardown', [CLOSE, WRITE], { judged: false }],
        ['the setting written and checked, no editor closed', 'teardown', [WRITE, CHECK], { judged: false }],
        ['in a suiteTeardown: the setting written, the editors closed, the setting checked', 'suiteTeardown', [WRITE, CLOSE, CHECK],
            { judged: true, fault: 'statement 1 writes a setting before statement 2 closes the editors' }],
        ['the editors closed under a condition ahead of the check: read as closed nowhere', 'teardown', [`if (vscode.window.visibleTextEditors.length > 0) { ${CLOSE} }`, CHECK],
            { judged: false }],
        ['the editors closed under a condition, then again after the check', 'teardown', [`if (open) { ${CLOSE} }`, CHECK, CLOSE],
            { judged: true, fault: 'statement 2 checks a setting before statement 3 closes the editors' }],
        ['the editors closed in a loop and in a try: read as closed nowhere', 'teardown',
            [`for (const editor of vscode.window.visibleTextEditors) { ${CLOSE} }`, `try { ${CLOSE} } catch { /* nothing */ }`, CHECK], { judged: false }],
        ["the editors closed through a function of the teardown's own, called under its name: read as closed nowhere", 'teardown',
            [`const close = () => vscode.commands.executeCommand('${CLOSE_EDITORS}');`, 'await close();', CHECK], { judged: false }],
        ['the closing in a comment and in a string: no call', 'teardown', [`// ${CLOSE}\n`, `const line = "vscode.commands.executeCommand('${CLOSE_EDITORS}')";`, CHECK],
            { judged: false }],
        ['the command a template literal names', 'teardown', ['await vscode.commands.executeCommand(`workbench.action.closeAllEditors`);', CHECK], { judged: true, fault: undefined }],
        ['the callee behind parentheses and a non-null assertion', 'teardown', [`await (vscode.commands.executeCommand!)('${CLOSE_EDITORS}');`, CHECK],
            { judged: true, fault: undefined }],
        ['the check through assert alone', 'teardown', [CLOSE, "assert(vscode.workspace.getConfiguration('leetcode').get<unknown>('showHeader') === true);"],
            { judged: true, fault: undefined }],
        ['a check under a condition ahead of the closing: held, it may throw there', 'teardown', [`if (open) { ${CHECK} }`, CLOSE],
            { judged: true, fault: 'statement 1 checks a setting before statement 2 closes the editors' }],
        ['a setting written under a condition ahead of the closing: held the same', 'teardown', [`if (open) { ${WRITE} }`, CLOSE, CHECK],
            { judged: true, fault: 'statement 1 writes a setting before statement 2 closes the editors' }],
        ['the command run through an element access: no call', 'teardown', [`await vscode.commands['executeCommand']('${CLOSE_EDITORS}');`, CHECK],
            { judged: false }],
        ['the check through expect, not assert: no check', 'teardown', [CLOSE, "expect(vscode.workspace.getConfiguration('leetcode').get<unknown>('showHeader')).toBe(true);"],
            { judged: false }],
        ['a setting written with a key that is a name, ahead of the closing: read as no write', 'teardown',
            ["await vscode.workspace.getConfiguration('leetcode').update(key, undefined, vscode.ConfigurationTarget.Global);", CLOSE, CHECK],
            { judged: true, fault: undefined }],
    ])('in a hook whose statements are, in order, %s', (_order, hook, statements, expected) => {
        expect(read(`${hook}(async () => { ${statements.join(' ')} })`)).toEqual(expected);
    });

    // The reading on text of its own: two hooks of a suite, and whether one writes or checks without closing
    it.each([
        ['a hook that checks, then one of the kind', [[CHECK], [CLOSE, WRITE, CHECK]], 1],
        ['one of the kind, then a hook that writes a setting', [[CLOSE, WRITE, CHECK], [WRITE]], 1],
        ['one of the kind, then a hook that disposes an emitter', [[CLOSE, WRITE, CHECK], ['emitter.dispose()']], 0],
        ['a hook that closes and writes, nothing checked, alone', [[CLOSE, WRITE]], 0],
    ])('%s: %i hooks of the text write or check without closing', (_order, bodies, carelessHooks) => {
        expect(carelessIn(bodies.map((body) => `teardown(async () => { ${body.join(' ')} })`).join('; '))).toBe(carelessHooks);
    });

    it('a text that does not parse is refused, naming its line: not read as holding nothing', () => {
        expect(() => read(`teardown(async () => { ${CLOSE}`)).toThrow('probe.ts, line 1, does not parse');
    });

    // A hook read by its own text alone: its function handed over by name is written elsewhere, and nothing is read of it — for a suite of the
    // table the spec of the table says then that its teardown closes the editors nowhere
    it('a hook whose function is written elsewhere and handed over by name: nothing is read of it', () => {
        expect(read(`const cleanup = async () => { ${CLOSE} ${CHECK} }; teardown(cleanup);`)).toEqual({ judged: false });
    });
});
