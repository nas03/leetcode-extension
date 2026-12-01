import { readdirSync, readFileSync } from 'fs';
import { join, resolve } from 'path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * BACKLOG P2-270. `src/test/suite/defaultMessages.test.ts` (P2-37) catches a command's message shown through the wrong function of
 * `vscode.window` because every module shows its messages through a default of its `deps` — `deps.showErrorMessage ?? (… =>
 * vscode.window.showErrorMessage(…))` —, which those specs run. A use of `vscode.window.show*Message` anywhere else would be run by
 * none of them. So the sources under `src/` (the specs left out) are read with the TypeScript compiler, and every reference to one
 * of those functions must sit in a function that is the right-hand side of `deps.<name> ?? …`.
 */

// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const root = resolve(__dirname, '..', '..', '..');

/** The functions of `vscode.window` that show a notification. */
const MESSAGE_FUNCTIONS = new Set(['showErrorMessage', 'showInformationMessage', 'showWarningMessage']);

/** `node` with the parentheses around it skipped, upwards. */
function outsideParentheses(node: ts.Node): ts.Node {
  let current = node;
  while (ts.isParenthesizedExpression(current.parent)) {
    current = current.parent;
  }
  return current;
}

/** True when `node` is the right-hand side of `deps.<name> ?? node`, parentheses aside, and `<name>` is a message function's. */
function isDepsDefault(node: ts.Node): boolean {
  const outer = outsideParentheses(node);
  const parent = outer.parent;
  return ts.isBinaryExpression(parent)
    && parent.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken
    // The function is then the right-hand side: the left one is `deps.<name>`, no function
    && ts.isPropertyAccessExpression(parent.left)
    && ts.isIdentifier(parent.left.expression) && parent.left.expression.text === 'deps'
    && MESSAGE_FUNCTIONS.has(parent.left.name.text);
}

/** True when `node` is `vscode.window`, read by its names: no spacing or comment inside it hides it. */
function isVscodeWindow(node: ts.Node): node is ts.PropertyAccessExpression {
  return ts.isPropertyAccessExpression(node) && node.name.text === 'window' && ts.isIdentifier(node.expression) && node.expression.text === 'vscode';
}

/**
 * The lines (1-based) of `text` where `vscode.window.show*Message` is referred to outside a default of `deps`: the reference's nearest
 * enclosing function must be the right-hand side of `deps.<name> ?? …`, `<name>` a message function's. So that no other form escapes the
 * reader, `vscode` must be imported as `import * as vscode from 'vscode'` alone, and `vscode.window` used only to name one of its members
 * (`vscode.window.<name>`): an import by name, an alias, a destructuring or an element access of it is a line here too.
 */
function strayMessageCalls(fileName: string, text: string): number[] {
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const lines: number[] = [];
  const stray = (node: ts.Node): void => { lines.push(source.getLineAndCharacterOfPosition(node.getStart()).line + 1); };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && node.moduleSpecifier.text === 'vscode') {
      const bindings = node.importClause?.namedBindings;
      if (node.importClause?.name !== undefined || bindings === undefined || !ts.isNamespaceImport(bindings) || bindings.name.text !== 'vscode') {
        stray(node);
      }
    }
    if (isVscodeWindow(node) && !(ts.isPropertyAccessExpression(node.parent) && node.parent.expression === node)) {
      stray(node);
    }
    if (ts.isPropertyAccessExpression(node) && MESSAGE_FUNCTIONS.has(node.name.text) && isVscodeWindow(node.expression)) {
      let enclosing: ts.Node | undefined = node.parent;
      while (enclosing !== undefined && !ts.isFunctionLike(enclosing)) {
        enclosing = enclosing.parent;
      }
      if (enclosing === undefined || !isDepsDefault(enclosing)) {
        stray(node);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return lines;
}

describe('strayMessageCalls', () => {
  // Each form the modules use, and each a reader that looked at less would let through
  it.each([
    ['a default of deps', 'const show = deps.showErrorMessage ?? ((message: string) => vscode.window.showErrorMessage(message));', []],
    ['a default without parentheses', 'x({ show: deps.showInformationMessage ?? (message => vscode.window.showInformationMessage(message)) });', []],
    ['a default called at once', '(deps.showErrorMessage ?? ((message: string) => vscode.window.showErrorMessage(message)))(`Error`);', []],
    ['a call of its own', 'function f() {\n  vscode.window.showErrorMessage("no");\n}', [2]],
    ['the function handed on as a value', 'const deps2 = { showInformationMessage: vscode.window.showInformationMessage };', [1]],
    ['a default of something else than deps', 'const show = options.show ?? ((m: string) => vscode.window.showErrorMessage(m));', [1]],
    ['the left-hand side of ??', 'const show = ((m: string) => vscode.window.showErrorMessage(m)) ?? deps.showErrorMessage;', [1]],
    ['a warning, called inside a default but in a function of its own', 'deps.x ?? (() => { const g = () => vscode.window.showWarningMessage("w"); g(); });', [1]],
    ['a call at the top level', 'vscode.window.showWarningMessage("w");', [1]],
    ['a default of deps that is no message function', 'const p = deps.withProgress ?? (() => vscode.window.showErrorMessage("e"));', [1]],
    ['spacing inside the name', 'function f() {\n  vscode .window. showErrorMessage("no");\n}', [2]],
    ['window imported by name', "import { window } from 'vscode';\nwindow.showErrorMessage('no');", [1]],
    ['vscode imported under another name', "import * as code from 'vscode';", [1]],
    ['vscode as a default import', "import vscode from 'vscode';", [1]],
    ['an alias of window', 'const w = vscode.window;\nw.showErrorMessage("no");', [1]],
    ['a destructuring of window', 'const { showErrorMessage } = vscode.window;', [1]],
    ['an element access', 'vscode.window["showErrorMessage"]("no");', [1]],
    ['the import and a use of another member', "import * as vscode from 'vscode';\nvscode.window.showTextDocument(doc);", []],
  ] as const)('%s', (_, text, expected) => {
    expect(strayMessageCalls('fixture.ts', text)).toEqual(expected);
  });
});

describe("the sources' messages", () => {
  it('show a message of vscode.window only through a default of deps, so that the suite runs each', () => {
    // `encoding` is named because only that overload of `readdirSync` is typed as strings
    const sources = readdirSync(resolve(root, 'src'), { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts') && !file.startsWith(join('test', '')));
    // The premise: the modules that show messages are among them
    expect(sources).toEqual(expect.arrayContaining(['fetchAndInsert.ts', 'newFile.ts', 'showHints.ts', 'runExamples.ts']));

    const stray = sources.flatMap((file) =>
      strayMessageCalls(file, readFileSync(resolve(root, 'src', file), 'utf8')).map((line) => `src/${file}:${line}`));
    expect(stray).toEqual([]);
  });
});
