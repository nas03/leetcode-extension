import { EventEmitter } from 'events';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'fs';
import { createRequire } from 'module';
import { tmpdir } from 'os';
import { join, resolve, sep } from 'path';
import ts from 'typescript';
import type { RunnerTask, RunnerTestCase, TestContext } from 'vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BACKOFF_BASE_MS, LeetCodeError, MAX_RETRY_AFTER_MS, retryDelayMs, Transport, transportError } from '../../leetcodeApi';
import { FAVOURITES_STORE_KEY } from '../../favourites';
import { LeetCodeCrawler, ProblemListStore } from '../../leetcodeCrawler';
import { PickCrawler, pickProblem, ProblemList } from '../../pickProblem';
import { TIME_LIMIT_MS } from '../../runExamples';
import { ListedProblem, searchProblemList } from '../../search/local';
import { showHints } from '../../showHints';
import { hintRows } from '../../text/hints';
import { LANGUAGES, ProblemLanguage, problemLanguage } from '../../text/languages';
import { docstringUrl, formatProblemContent, problemUrl, uncommentClassDefinitions } from '../../text/python';
import { underDeadline } from '../vscodeDownload';
import { capturedDifficulties, capturedPaidOnly } from './capturedList';
import { noWait, tooManyRequests, treeSnippet, twoSumQuestion } from './fixtures';
// Captured by a human on 2026-11-30 (`.claude/loop/live-capture/capture.mjs`, unauthenticated, HTTP 200), byte for byte (BACKLOG P2-59)
import twoSumCapture from './responses/live-two-sum.json';

// `pickProblem` takes `vscode` for the list it opens when a command is given none, and to register the command. Neither runs
// here: the specs below give it a list of their own. And for the star of a row, where the favourites are given (BACKLOG P2-410's
// spec): a `ThemeIcon`, mocked as a class that keeps the id it is given, as src/test/unit/pickProblem.test.ts mocks it
vi.mock('vscode', () => ({
  window: {},
  commands: {},
  ThemeIcon: class {
    id: string;

    constructor(id: string) {
      this.id = id;
    }
  },
}));

// `README.md` (P0-12b). The README ships in the VSIX, and nothing else notices when it falls behind the code:
// up to 1.0.4 it showed the 1.0.1 shortcut, an insert "at cursor position" where the code inserts at the top
// of the file, and a hand-written demo with `-` bullets where the code emits `•`. So the README is read here
// like the other specs read their config file, and held to what `package.json` declares, to the messages the
// code raises or shows (each way: INFRA-8, INFRA-36), to the files under `src/`, to the text it builds, to what the search
// lists (INFRA-7), to the numbers it states for the search (INFRA-35) and to every number it states with one of their units (INFRA-41).

interface Manifest {
  description: string;
  engines: { vscode: string };
  contributes: {
    commands: { command: string; title: string; category: string }[];
    keybindings: { key: string; mac?: string }[];
    configuration?: { properties: Record<string, unknown> };
  };
  scripts: Record<string, string>;
}

// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const root = resolve(__dirname, '..', '..', '..');
const read = (file: string): string => readFileSync(resolve(root, file), 'utf8');
const manifest = JSON.parse(read('package.json')) as Manifest;
// Whatever the checkout and the editors left: Windows may check a file out with CRLF, and an editor may trim the
// trailing spaces of a line or keep them. A reader sees none of that, so none of it may fail a spec. Applied to
// the README and to the text the code builds, so that both are compared as a reader sees them.
const lines = (text: string): string => text.replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '');
const readme = lines(read('docs/REFERENCE.md'));

// The text between the fences of the n-th fenced block of the README in `language`; a block ends with a newline.
function fencedBlock(language: string, n: number): string {
  const blocks = [...readme.matchAll(new RegExp('```' + language + '\\n([\\s\\S]*?)```', 'g'))].map((match) => match[1]);
  expect(blocks[n], `${language} block ${n} of README.md`).toBeDefined();
  return blocks[n];
}

// The n-th fenced `python` block of the README.
function pythonBlock(n: number): string {
  return fencedBlock('python', n);
}

// A keybinding of `package.json` as the README spells a chord: `alt+cmd+j cmd+l` → `Option+Cmd+J Cmd+L`.
function notation(chord: string, mac: boolean): string {
  const names: Record<string, string> = { ctrl: 'Ctrl', shift: 'Shift', alt: mac ? 'Option' : 'Alt', cmd: 'Cmd' };
  const key = (part: string): string => names[part] ?? part[0].toUpperCase() + part.slice(1);
  return chord.split(' ').map((stroke) => stroke.split('+').map(key).join('+')).join(' ');
}

// The modules that raise the messages of the Troubleshooting table: LeetCode's errors, and those of a problem that
// is not inserted (`src/fetchAndInsert.ts`), of a problem file that is not made (`src/problemFile.ts`), of a link
// that is not found, opened or copied (`src/problemLink.ts`), of hints that are not shown (`src/showHints.ts`) — and of a
// language the table names (`src/text/languages.ts`) — and of examples that are not run (`src/runExamples.ts`), with the lines of the
// runner's report (`src/text/runnerScript.ts`) — and of examples that are not debugged (`src/debugExamples.ts`) —, and the label of a failed search's row (`src/pickProblem.ts`).
// Their names are kept beside their texts: GOTCHAS.md's bullet on this file gives its reader the same list, and is held to it (INFRA-15).
const sourceNames = ['src/leetcodeApi.ts', 'src/leetcodeCrawler.ts', 'src/fetchAndInsert.ts', 'src/problemFile.ts', 'src/problemLink.ts', 'src/showHints.ts', 'src/text/languages.ts',
  'src/runExamples.ts', 'src/text/runnerScript.ts', 'src/debugExamples.ts', 'src/pickProblem.ts'];
const sources = sourceNames.map(read);
// CLAUDE.md and GOTCHAS.md as a reader sees them: the line endings of the checkout and an editor's trimming of a line's end are not read (INFRA-15).
const claude = lines(read('CLAUDE.md'));
const gotchas = lines(read('GOTCHAS.md'));

/** The lines of the table whose first line is `header`: from it to the first line after it that is no row of a table. */
function table(header: string): string[] {
  const start = readme.indexOf(header);
  expect(start, `"${header}" in README.md`).toBeGreaterThan(-1);
  const lines = readme.slice(start).split('\n');
  const end = lines.findIndex((line, index) => index > 0 && !line.startsWith('|'));
  return end < 0 ? lines : lines.slice(0, end);
}

/** The pieces of the table a row's first column holds: the backticked spans, with "…" and "(…)" (the problem's title and number) removed. */
const spansOf = (row: string): string[] => [...row.split('|')[1].matchAll(/`([^`]+)`/g)]
  .map((match) => match[1].replace(/"…"|\(…\)/g, '').trim())
  .filter((piece) => piece !== '');

// The messages the Troubleshooting table names: the pieces of each row's first column. The other columns are written for the reader, not spelled by the code.
function troubleshootingPieces(): string[] {
  return table('| The message contains').filter((row) => row.startsWith('| `')).flatMap(spansOf);
}

// The other way round (BACKLOG INFRA-8, INFRA-36). The spec above asks the code for each piece the table names; nothing asked the
// README for a message, so a new LeetCodeError without a row kept the gate green. So the sources are read here as
// TypeScript, not as text: every `new LeetCodeError(…)` under `src/` that is not a spec, with the message its source types — and, since
// INFRA-36, every `new Error(…)` there and every message handed to a call of `SHOWN_BY`: the commands' own messages, which no LeetCodeError carries.

/** The calls a source shows a message by, through a dep or `vscode.window`. Of them, `SHOWN_AS_ERROR` show what a user looks up as an error. */
const SHOWN_BY = ['showErrorMessage', 'showWarningMessage', 'showInformationMessage'];
const SHOWN_AS_ERROR = ['showErrorMessage', 'showWarningMessage'];

/** A message a source raises or shows: where; whether it is raised — as a `LeetCodeError` or an `Error` — or shown by a call, and `how`: the
 * `LeetCodeError`'s kind, `Error`, or the call's name; the argument of the message as it is typed (runs of whitespace made one space), the
 * messages the argument can be as its source types them, and whether the spec cannot read all of them. */
interface MessageSite {
  file: string;
  line: number;
  raised: boolean;
  how: string;
  argument: string;
  messages: string[];
  unreadable: boolean;
}

/** The message a literal is, as its source types it — a template keeps its `${…}` —; none for anything else. */
function literal(node: ts.Expression, source: ts.SourceFile): string | undefined {
  if (ts.isTemplateExpression(node)) {
    return node.getText(source).slice(1, -1);
  }
  return ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) ? node.text : undefined;
}

/**
 * What a name is declared with where it stands (INFRA-213): the initializer of the nearest declaration around it — a parameter's
 * ends the search with nothing to follow; a block's or the module's gives what it was declared with, which a `declare` leaves out.
 * Up to INFRA-36 a constant of the module's top level was followed under a name that a function shadows, its message read where the
 * function's own is raised or shown.
 */
function declaredFor(name: ts.Identifier): ts.Expression | undefined {
  for (let node: ts.Node | undefined = name.parent; node; node = node.parent) {
    if (ts.isFunctionLike(node) && node.parameters.some((parameter) => ts.isIdentifier(parameter.name) && parameter.name.text === name.text)) {
      return undefined;
    }
    if (ts.isBlock(node) || ts.isSourceFile(node)) {
      for (const statement of node.statements) {
        if (ts.isVariableStatement(statement)) {
          const declared = statement.declarationList.declarations.find(({ name: declared }) => ts.isIdentifier(declared) && declared.text === name.text);
          if (declared) {
            return declared.initializer;
          }
        }
      }
    }
  }
  return undefined;
}

/**
 * The expressions an argument ends in: itself; what parentheses hold; both branches of a conditional; what a name is declared with
 * where it stands (`declaredFor`, each name followed once). So a call or a concatenation ends in itself, which `literal` cannot read.
 */
function leavesOf(expression: ts.Expression, followed: Set<number> = new Set()): ts.Expression[] {
  if (ts.isParenthesizedExpression(expression)) {
    return leavesOf(expression.expression, followed);
  }
  if (ts.isConditionalExpression(expression)) {
    return [...leavesOf(expression.whenTrue, followed), ...leavesOf(expression.whenFalse, followed)];
  }
  const declared = ts.isIdentifier(expression) && !followed.has(expression.pos) ? declaredFor(expression) : undefined;
  if (!declared) {
    return [expression];
  }
  followed.add(expression.pos);
  return leavesOf(declared, followed);
}

/** `a ?? b` or `a || b` (INFRA-213: a default may be written with either): either side may be the call. */
function isChoice(node: ts.Node): node is ts.BinaryExpression {
  return ts.isBinaryExpression(node) && (node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken
    || node.operatorToken.kind === ts.SyntaxKind.BarBarToken);
}

/** The expression a call's name is read of: what parentheses hold, and under a `??` or `||` the left side. */
function leftmost(expression: ts.Expression): ts.Expression {
  while (ts.isParenthesizedExpression(expression) || isChoice(expression)) {
    expression = ts.isParenthesizedExpression(expression) ? expression.expression : expression.left;
  }
  return expression;
}

/** The name a call is made by — `showErrorMessage` itself, a property of something (`deps.showErrorMessage`), or the dependency of a
 * default (`(deps.showErrorMessage ?? …)(…)`, `(deps.showErrorMessage || …)(…)`) —; nothing for any other callee. */
function callName(callee: ts.Expression): string {
  const read = leftmost(callee);
  return ts.isPropertyAccessExpression(read) ? read.name.text : ts.isIdentifier(read) ? read.text : '';
}

/**
 * A source read as TypeScript: every message it raises or shows, in the order of its text, and — since INFRA-213 — each name of
 * `SHOWN_BY` it writes where the reader accounts for no call of it, as `${line}: ${the name as written}`. The reader reads a call by its
 * shape, and a line in a shape it cannot read shows a message no site sees: so the names are read too — a site's, an alias's declaration's, a
 * property's value in an object literal handing the call on and a type's are accounted for, and any other is named.
 */
function readSource(file: string, text: string): { sites: MessageSite[]; unaccounted: string[] } {
  // The fourth argument sets each node's parent, which a walk up from a name needs
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const sites: { line: number; raised: boolean; how: string; node: ts.Expression }[] = [];
  // The names the reader accounts for
  const accounted = new Set<ts.Node>();
  /** A name of `SHOWN_BY` written as a value — `deps.showErrorMessage`, `showErrorMessage` called by its own name, `deps['showErrorMessage']` —; a property's, a declaration's or an import's own name is none. */
  const isName = (node: ts.Node): boolean =>
    (ts.isPropertyAccessExpression(node) && SHOWN_BY.includes(node.name.text))
    || (ts.isIdentifier(node) && !('name' in node.parent && node.parent.name === node)
      && !ts.isImportSpecifier(node.parent) && !ts.isExportSpecifier(node.parent) && SHOWN_BY.includes(node.text))
    || (ts.isStringLiteral(node) && ts.isElementAccessExpression(node.parent) && node.parent.argumentExpression === node && SHOWN_BY.includes(node.text));
  /** The call an expression makes is accounted for: what its name is read of, where that is a name of `SHOWN_BY` */
  const account = (expression: ts.Expression | undefined): void => {
    const read = expression === undefined ? undefined : leftmost(expression);
    if (read && isName(read)) {
      accounted.add(read);
    }
  };
  // The names a dep's call is given under: `const report = deps.showErrorMessage ?? …` makes `report(…)` a call of `showErrorMessage`, and so does
  // `const { showErrorMessage: say } = deps` for `say(…)` — called as itself, after its declaration, in the function it is declared in (the module's
  // top level, for one declared there). An alias of an alias is one too (INFRA-213) — each is declared before the next names it, as a `const` must
  // be —, so the names are read as they are gathered
  const aliases: { name: string; call: string; declared: ts.Node; scope: ts.Node }[] = [];
  /** The call of `SHOWN_BY` a callee makes: by its own name, or by the name it is an alias of. */
  const shownCallOf = (callee: ts.Expression): string => {
    const name = callName(callee);
    if (SHOWN_BY.includes(name)) {
      return name;
    }
    const read = leftmost(callee);
    const alias = ts.isIdentifier(read) ? aliases.find((alias) => alias.name === read.text && alias.declared.end <= read.getStart(source) && read.end <= alias.scope.end) : undefined;
    return alias?.call ?? '';
  };
  const collect = (node: ts.Node): void => {
    if ((ts.isVariableDeclaration(node) || ts.isBindingElement(node)) && ts.isIdentifier(node.name)) {
      // The property a binding names: the one spelled out — `const { showErrorMessage: say } = deps` —, else the name it binds
      const aliased = ts.isVariableDeclaration(node) ? (node.initializer ? shownCallOf(node.initializer) : '')
        : node.propertyName === undefined ? node.name.text
          : ts.isIdentifier(node.propertyName) || ts.isStringLiteral(node.propertyName) ? node.propertyName.text : '';
      if (SHOWN_BY.includes(aliased)) {
        let scope: ts.Node = node;
        while (!ts.isFunctionLike(scope) && !ts.isSourceFile(scope)) {
          scope = scope.parent;
        }
        aliases.push({ name: node.name.text, call: aliased, declared: node, scope });
        // A declaration's initializer, and the property a name destructured from deps is given by — `const { showErrorMessage: say } = deps` —
        const given = ts.isVariableDeclaration(node) ? node.initializer : node.propertyName;
        account(given !== undefined && !ts.isComputedPropertyName(given) ? given : undefined);
      }
    }
    ts.forEachChild(node, collect);
  };
  collect(source);
  // The default of a dep's call — the right side of a `??` or `||` whose left side names one of `SHOWN_BY`, `deps.showErrorMessage ?? ((message: string) =>
  // vscode.window.showErrorMessage(message))` — hands the message it is given on to VS Code: what is shown there is shown by the call that gave the message,
  // which is read where it stands, and is no message of the source's own. So a call under a default is no site; under any other `??` — the answer of a call,
  // taken as one of two — a call is a site as anywhere
  const defaultOf = (node: ts.Node): ts.Node | undefined => (isChoice(node) && SHOWN_BY.includes(callName(node.left)) ? node.right : undefined);
  const visit = (node: ts.Node, underDefault: boolean): void => {
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      // The compiler sees to the arguments — a kind and a message for a LeetCodeError, its message second; a message first for the rest
      const args = node.arguments ?? [];
      const called = ts.isCallExpression(node) && !underDefault ? shownCallOf(node.expression) : '';
      const raisedAs = callName(node.expression);
      // An error by any name, as a class is named: constructed — `Error`, `LeetCodeError`, a built-in's —, or called as `Error` may be without `new` (INFRA-213)
      const isLeetCodeError = raisedAs === 'LeetCodeError';
      const raised = /^[A-Z]/.test(raisedAs) && raisedAs.endsWith('Error');
      // A site's call, and a call under a default, which hands a message on
      if (raised || called || underDefault) {
        account(node.expression);
      }
      const how = isLeetCodeError ? (ts.isStringLiteral(args[0]) ? args[0].text : args[0]?.getText(source)) ?? '' : raised ? 'Error' : called;
      const message = isLeetCodeError ? args[1] : args[0];
      if ((raised || called) && message) {
        sites.push({ line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, raised, how, node: message });
      }
    }
    // A property's value in an object literal hands the call on under its own name — a deps object made with
    // `{ showErrorMessage: deps.showErrorMessage ?? … }`, its calls read where they are made. Under another key the call goes on under a name
    // the reader does not read, so its name is read as any other's
    if (ts.isPropertyAssignment(node) && ts.isObjectLiteralExpression(node.parent)
      && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) && SHOWN_BY.includes(node.name.text)) {
      account(node.initializer);
    }
    const fallback = defaultOf(node);
    ts.forEachChild(node, (child) => visit(child, underDefault || child === fallback));
  };
  visit(source, false);
  // In a type — `typeof vscode.window.showErrorMessage` — and in a doc comment a name calls nothing
  const inType = (node: ts.Node): boolean => {
    for (let up: ts.Node | undefined = node.parent; up; up = up.parent) {
      if (ts.isTypeNode(up) || ts.isJSDoc(up)) {
        return true;
      }
      if (ts.isStatement(up) || ts.isSourceFile(up)) {
        return false;
      }
    }
    return false;
  };
  const unaccounted: string[] = [];
  const gather = (node: ts.Node): void => {
    if (isName(node) && !accounted.has(node) && !inType(node)) {
      // An element's access is named whole: `deps['showErrorMessage']`
      const written = ts.isStringLiteral(node) ? node.parent.getText(source) : node.getText(source);
      unaccounted.push(`${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}: ${written}`);
    }
    ts.forEachChild(node, gather);
  };
  gather(source);
  const read = sites.map((site) => {
    const leaves = leavesOf(site.node);
    return {
      file, line: site.line, raised: site.raised, how: site.how, argument: site.node.getText(source).replace(/\s+/g, ' ').trim(),
      messages: leaves.flatMap((leaf) => literal(leaf, source) ?? []),
      unreadable: leaves.some((leaf) => literal(leaf, source) === undefined),
    };
  });
  return { sites: read, unaccounted };
}

/** Every message a TypeScript source raises or shows, in the order of its text. */
function messagesIn(file: string, text: string): MessageSite[] {
  return readSource(file, text).sites;
}

/** Each name of `SHOWN_BY` a source writes where the reader accounts for no call of it, as `${line}: ${the name as written}`: a message shown by a line the
 * reader cannot read, to be written as it reads one or — a shape it should read — for the reader to be taught (INFRA-213). */
function unaccountedIn(file: string, text: string): string[] {
  return readSource(file, text).unaccounted;
}

/** Every TypeScript file under `src/` outside `src/test/`: the extension's sources, the specs left out. */
const modules: string[] = readdirSync(resolve(root, 'src'), { recursive: true, encoding: 'utf8' })
  .map((entry) => entry.split(sep).join('/'))
  .filter((entry) => entry.endsWith('.ts') && !entry.startsWith('test/'))
  .map((entry) => `src/${entry}`);

/** The messages a source builds in a way the spec cannot read — a call, a concatenation —, each by the argument as it is typed, runs of whitespace made one
 * space, and with a piece of its row of the Troubleshooting table: the row a user reads for it, not a failure of its own. A name here that no source raises or
 * shows any more fails the spec, so the list cannot outlive its message. */
const NAMED_BY_HAND: Record<string, string> = {
  // `noEditorMessage`: the constant of `src/fetchAndInsert.ts`, imported by `src/daily.ts` and `src/pickProblem.ts` — a constant of another module is not followed
  'noEditorMessage': 'No active editor found',
  // `outputPanelMessage` (`src/fetchAndInsert.ts`, shown by the two commands as well; BACKLOG P2-42) — the same
  'outputPanelMessage': 'The Output panel cannot hold the problem',
  // `terminalBufferMessage` (`src/fetchAndInsert.ts`, shown by the two commands as well; BACKLOG P2-58) — the same
  'terminalBufferMessage': "The terminal's accessible buffer cannot hold the problem",
  'unsupportedLanguageMessage(choice.unsupported)': '"leetcode.language" is set to',
  'folderInTheWayMessage(file)': "A folder is where the problem's file should go",
  // `src/showHints.ts`: what the file's URL line holds — its address, or a text that is none (BACKLOG P2-389) — is put into its message by a call
  'line === undefined ? noProblemMessage : noProblemInLineMessage(line.text)': 'No LeetCode problem is named by the URL line of the active file',
  // `selected.cause` (`src/pickProblem.ts`): the cause of a failed search, shown whole on Enter — a message of LeetCode's, under the label of its row
  'selected.cause': 'Search error — press Enter to show the whole cause',
  // `src/problemFileDisk.ts`: the message of a failed folder creation, thrown on and shown by the seam behind `Error: `
  'error instanceof Error ? error.message : String(error)': 'Error:',
};

/** The messages a source types whole that no row names, each as its source types it, and why (INFRA-36): an error raised for another part of the extension to read —
 * by its code, or by what `transportError` makes of it —, which no user sees, named with the row of the message shown in its place; or a success message, which has
 * nothing to look up — an information message is asked for a row as an error is. A name here that no source types any more fails the spec, and so does one that has a row. */
const WITHOUT_ROW: Record<string, string> = {
  'canceled': "what a request, or the wait before a retry, its caller gives up rejects with (`cancelledError`): `request` catches it and throws the stop's reason in its place — the list's download reports its own, and no user reads this",
  'timeout of ${timeoutMs}ms exceeded': "the deadline's rejection, which `transportError` reports as LeetCode did not answer in time",
  "EEXIST: the file is no longer empty, '${path}'": 'read by its code by the seam, which opens the file instead: `already exists: it was opened, not changed.`',
  "EEXIST: a link is at the path, '${path}'": 'read by its code by the seam, which opens the file instead: `already exists: it was opened, not changed.`',
  'Successfully fetched problem: ${fetched.title} (${fetched.difficulty})${said}': 'a success message: nothing to look up',
  "Replaced the description of ${fetched.title} (${fetched.difficulty}). The code below it is unchanged, and the starter code was not written again${said === '' ? '.' : said}":
    'a success message: nothing to look up',
  "${empty ? `Filled the empty ${name}` : `Created ${name}`} with ${fetched.title} (${fetched.difficulty})${otherLanguage === '' ? '.' : `. ${otherLanguage}.`}":
    'a success message: nothing to look up',
  'Problem list refreshed: ${problems.length} problems.': 'a success message: nothing to look up',
};

/** The titles of the commands `package.json` contributes, as a row of the table names a command to say which one shows its message: `LeetCode: Run Examples`. */
const commandTitles = manifest.contributes.commands.map((command) => `${command.category}: ${command.title}`);

/**
 * The pieces of the table that name no failure of their own, and so stand for no message by themselves (INFRA-36's second decision). `Error:` — the table's piece, its
 * space cut — begins a message a command shows as an error, the prefix it puts before a message that is not its own (VS Code's, the operating system's, LeetCode's), and
 * nowhere else is it a failure's name. The rest never stand: tails of advice, a row's piece as its placeholders leave it, and the name of a request, which says not what
 * went wrong with it. Each must be a piece of the table's.
 */
const NOT_A_FAILURE: Record<string, 'begins a message shown as an error' | 'never'> = {
  'Error:': 'begins a message shown as an error',
  'the extension may need an update': 'never',
  'Try again later.': 'never',
  'has no': 'never',
  'The examples of': 'never',
  "LeetCode's answer about the hints of": 'never',
  "LeetCode's answer about the examples of": 'never',
};

/** Whether a piece of the table names no failure, and so stands for no message by itself: one of `NOT_A_FAILURE`'s, or a command's title. */
function namesNoFailure(piece: string): boolean {
  return NOT_A_FAILURE[piece] !== undefined || commandTitles.includes(piece);
}

/** Whether a piece of the table stands for `message` — it names a failure or, of those that name none, is `Error:` beginning a message shown as an error. `how` is the message's. */
function stands(piece: string, message: string, how: string): boolean {
  return message.includes(piece) && (!namesNoFailure(piece)
    || (NOT_A_FAILURE[piece] === 'begins a message shown as an error' && SHOWN_AS_ERROR.includes(how) && message.startsWith(piece)));
}

/** Whether a row of the table names a piece of `message`: one of its pieces stands for it. */
function hasRow(message: string, how: string, pieces: string[]): boolean {
  return pieces.some((piece) => stands(piece, message, how));
}

/** The commands whose messages a module shows or raises (INFRA-213): the seam of `LeetCode: Fetch Problem` serves two commands, as does the list, and `src/text/languages.ts`
 * every command that asks for a language. A module in `SERVES_NONE` serves none and is held to any row — the crawler and the API raise for every command alike, and the
 * rows of what they raise name the commands that show it. */
const COMMANDS_OF: Partial<Record<string, string[]>> = {
  'src/daily.ts': ['LeetCode: Fetch Daily Problem'],
  'src/debugExamples.ts': ['LeetCode: Debug Examples'],
  'src/fetchAndInsert.ts': ['LeetCode: Fetch Problem', 'LeetCode: Fetch Daily Problem'],
  'src/newFile.ts': ['LeetCode: New Problem File'],
  'src/pickProblem.ts': ['LeetCode: Fetch Problem', 'LeetCode: New Problem File'],
  'src/problemFile.ts': ['LeetCode: New Problem File'],
  'src/problemLink.ts': ['LeetCode: Open Problem in Browser', 'LeetCode: Copy Problem Link'],
  'src/refreshList.ts': ['LeetCode: Refresh Problem List'],
  'src/runExamples.ts': ['LeetCode: Run Examples'],
  'src/showHints.ts': ['LeetCode: Show Hints'],
  'src/text/languages.ts': ['LeetCode: Fetch Problem', 'LeetCode: Fetch Daily Problem', 'LeetCode: New Problem File'],
};

/** The modules that raise or show a message and serve no command of their own (INFRA-213): the API and the crawler raise for every command alike, and what the disk raises the
 * seam reads by its code or shows behind `Error: `. Every module that raises or shows a message is in this list or in `COMMANDS_OF`: a module new to the tree is red until it is
 * named by one — its commands told, or its serving none said. */
const SERVES_NONE = ['src/leetcodeApi.ts', 'src/leetcodeCrawler.ts', 'src/problemFileDisk.ts'];

/** The commands a row of the table names: a row says which command shows its message — `LeetCode: Run Examples` —, and one that names none is every command's. */
const commandsOfRow = (row: string): string[] => commandTitles.filter((title) => row.includes(title));

/** The commands named by the rows that stand for `message` of the module `file`, where each names one and none a command of the module's (INFRA-213): a message is held to
 * a row of its own command's or of no command's — as `Error: ` is —, never to another command's alone. Empty where a row stands for it, and for a module that serves no
 * command of its own, whose rows may name the commands that show what it raises. */
function commandsOfAnotherRow(message: string, how: string, file: string): string[] {
  const own = COMMANDS_OF[file];
  if (own === undefined) {
    return [];
  }
  const named = table('| The message contains').filter((row) => spansOf(row).some((piece) => stands(piece, message, how))).map(commandsOfRow);
  return named.length > 0 && named.every((titles) => titles.length > 0 && titles.every((title) => !own.includes(title))) ? [...new Set(named.flat())] : [];
}

/** The readable messages of `sites` that no row names: where each is, how it is raised or shown, and the message. */
function withoutRow(sites: MessageSite[], pieces: string[]): string[] {
  return sites.flatMap(({ file, line, how, messages }) =>
    messages.filter((message) => !hasRow(message, how, pieces)).map((message) => `${file}:${line} (${how}): ${message}`));
}

/** Every message the extension's sources raise or show. */
const messageSites = (): MessageSite[] => modules.flatMap((file) => messagesIn(file, read(file)));

/** Of `sites`, those shown as an error or a warning: what a user looks up as an error. */
const shownAsErrors = (sites: MessageSite[]): MessageSite[] => sites.filter((site) => !site.raised && SHOWN_AS_ERROR.includes(site.how));

describe('what a source raises or shows', () => {
  it('is read as TypeScript: a string, a template, either branch of a conditional and a constant declared where it is read — nothing else', () => {
    const source = [
      "// new LeetCodeError('blocked', 'in a comment: not code')",
      'const SAID = `LeetCode said: ${said}`;',
      "const SHADOWED = 'declared at the top level';",
      "throw new LeetCodeError('network', 'Could not reach LeetCode (unknown error).');",
      'throw new LeetCodeError(\'network\', `Could not reach LeetCode.`);',
      "throw new LeetCodeError('timeout', ('LeetCode did not answer in time.'));",
      "return new LeetCodeError('graphql', SAID, { cause });",
      "return new LeetCodeError('blocked', outage ? `LeetCode had a server error${http}.` : `LeetCode refused the request${http}.`, { cause: error });",
      "return new LeetCodeError('blocked', outage ? `LeetCode had a server error${http}.` : messageOf(outage));",
      "throw new LeetCodeError('blocked', said.join(' '));",
      "function inFunction() { const SHADOWED = 'declared in a function'; return new LeetCodeError('blocked', SHADOWED); }",
      "function inFunctionToo() { const MESSAGE = 'declared in a function'; return new LeetCodeError('blocked', MESSAGE); }",
      "throw new Error('a plain Error, read since INFRA-36');",
      'throw new LeetCodeError(',
      "  'blocked',",
      '  messageOf(',
      '    outage),',
      ');',
      'throw new Error(SHADOWED);',
      'new Error();',
      'deps.showErrorMessage(noEditorMessage, INSTALL_PYTHON);',
      "vscode.window.showWarningMessage('A warning of the workbench');",
      'showInformationMessage(`No hints to show: ${slug}.`);',
      "progress.report({ increment: 100, message: 'Done!' });",
      'function aliased() { const report = deps.showErrorMessage ?? ((message: string) => vscode.window.showErrorMessage(message));',
      '  report("LeetCode\'s answer has no examples"); report(`Error: ${causeOf(error)}`); }',
      '(deps.showErrorMessage ?? ((message: string) => vscode.window.showErrorMessage(message)))(`Error: ${causeOf(error)}`);',
      "(deps.showErrorMessage('shown: a call under any other ??') ?? deps.showWarningMessage('shown: the ?? takes the answer of a call, and is no default'));",
      'report("called outside the function that declares the alias");',
      // A property's value in an object literal hands the call on
      'const handed = { showInformationMessage: deps.showInformationMessage ?? (message => vscode.window.showInformationMessage(message)) };',
      "throw Error('a plain Error, called as it may be without new');",
      "throw new TypeError('a built-in error by another name, read as a plain Error is');",
      'const byBar = deps.showErrorMessage || ((message: string) => vscode.window.showErrorMessage(message));',
      'byBar("a default written with ||");',
      'const tell = deps.showWarningMessage ?? ((message: string) => vscode.window.showWarningMessage(message));',
      'const say = tell;',
      'say("called by an alias of an alias");',
      'const { showErrorMessage: named } = deps;',
      'named("called by a name destructured from deps");',
      'function parametered(SHADOWED: string) { return new LeetCodeError(\'blocked\', SHADOWED); }',
    ].join('\n');
    const read = messagesIn('x.ts', source);

    // Line, whether raised, how, the messages and whether all of them were read — the lines of `source`, one-based; the file is left out. A call
    // under a default of a dep — the right side of a `??` or `||` whose left side names one of `SHOWN_BY` — hands a message on and is no site; under any other `??` it is
    // one; `new Error()`, a `message` that is no argument of these calls and a call of another name are none either. A dep's call is known under the name it
    // is given (`report`: called as itself, in the function that declares it), by a default's dependency and by the name of an alias (INFRA-213)
    expect(read.map(({ line, raised, how, messages, unreadable }) => [line, raised, how, messages, unreadable])).toEqual([
      [4, true, 'network', ['Could not reach LeetCode (unknown error).'], false],
      [5, true, 'network', ['Could not reach LeetCode.'], false],
      [6, true, 'timeout', ['LeetCode did not answer in time.'], false],
      [7, true, 'graphql', ['LeetCode said: ${said}'], false],
      [8, true, 'blocked', ['LeetCode had a server error${http}.', 'LeetCode refused the request${http}.'], false],
      [9, true, 'blocked', ['LeetCode had a server error${http}.'], true],
      [10, true, 'blocked', [], true],
      // A function's own constant is read where it stands, not the module's that its name shadows (INFRA-213)
      [11, true, 'blocked', ['declared in a function'], false],
      [12, true, 'blocked', ['declared in a function'], false],
      [13, true, 'Error', ['a plain Error, read since INFRA-36'], false],
      [14, true, 'blocked', [], true],
      [19, true, 'Error', ['declared at the top level'], false],
      [21, false, 'showErrorMessage', [], true],
      [22, false, 'showWarningMessage', ['A warning of the workbench'], false],
      [23, false, 'showInformationMessage', ['No hints to show: ${slug}.'], false],
      [26, false, 'showErrorMessage', ["LeetCode's answer has no examples"], false],
      [26, false, 'showErrorMessage', ['Error: ${causeOf(error)}'], false],
      [27, false, 'showErrorMessage', ['Error: ${causeOf(error)}'], false],
      [28, false, 'showErrorMessage', ['shown: a call under any other ??'], false],
      [28, false, 'showWarningMessage', ['shown: the ?? takes the answer of a call, and is no default'], false],
      // INFRA-213: an error by any name, constructed or called; a default written with `||`; an alias of an alias; a name destructured from `deps`;
      // and a parameter that shadows a constant: nothing declared to follow
      [31, true, 'Error', ['a plain Error, called as it may be without new'], false],
      [32, true, 'Error', ['a built-in error by another name, read as a plain Error is'], false],
      [34, false, 'showErrorMessage', ['a default written with ||'], false],
      [37, false, 'showWarningMessage', ['called by an alias of an alias'], false],
      [39, false, 'showErrorMessage', ['called by a name destructured from deps'], false],
      [40, true, 'blocked', [], true],
    ]);
    // The argument as typed is a name of `NAMED_BY_HAND`: its line breaks and indentation make it no other name, and a template keeps its backticks
    expect(read.find((site) => site.line === 14)?.argument).toBe('messageOf( outage)');
    expect(read.find((site) => site.line === 27)?.argument).toBe('`Error: ${causeOf(error)}`');
  });
  // BACKLOG INFRA-213. The reader reads a call by its shape, and what it cannot read is no site: a message shown by a line in such a shape was asked for no
  // row and nothing was red. So each name of the three is read for where it stands, and one that no site, no alias's declaration, no property's value handing the
  // call on and no type accounts for names its line. In the tree a line so written is made one the reader reads, or the reader is taught
  it('names each place a source writes a message call by a shape the reader cannot read, and finds none in the tree (BACKLOG INFRA-213)', () => {
    const unread = [
      "deps['showErrorMessage']('by the access of an element');",
      "(deps.show ?? deps.showErrorMessage)('the right side of a ?? whose left names none of the three');",
      "deps.showErrorMessage.call(undefined, 'through .call');",
      "deps.showErrorMessage.bind(deps)('through .bind');",
      "(choice ? deps.showErrorMessage : keep)('a callee chosen by a conditional');",
      'function defaulted(show = deps.showErrorMessage) { show("a default written in a parameter"); }',
      'this.report = deps.showErrorMessage;',
      'helper(deps.showErrorMessage);',
      'const underAnotherKey = { show: deps.showErrorMessage };',
    ].join('\n');
    // None a site: the reader read nothing, and what is red is the names
    expect(messagesIn('x.ts', unread)).toEqual([]);
    expect(unaccountedIn('x.ts', unread)).toEqual([
      "1: deps['showErrorMessage']",
      '2: deps.showErrorMessage',
      '3: deps.showErrorMessage',
      '4: deps.showErrorMessage',
      '5: deps.showErrorMessage',
      '6: deps.showErrorMessage',
      '7: deps.showErrorMessage',
      '8: deps.showErrorMessage',
      '9: deps.showErrorMessage',
    ]);
    // Accounted for: a site's call — by its own name, a dep's, vscode's —, an alias's declaration and the call of its default, the property a name
    // destructured from deps is given by, a property's value in an object literal under one of the three names, and a type's
    const accounted = [
      "showErrorMessage('by its own name');",
      "deps.showWarningMessage('by a dep');",
      'vscode.window.showInformationMessage("by the window of vscode");',
      'const report = deps.showErrorMessage ?? ((message: string) => vscode.window.showErrorMessage(message));',
      'report("by an alias");',
      'const handed = { showInformationMessage: deps.showInformationMessage ?? (message => vscode.window.showInformationMessage(message)) };',
      'let typed: typeof vscode.window.showWarningMessage;',
      'const { showErrorMessage: said } = deps;',
      'said("by a name destructured from deps");',
      "const quoted = { 'showInformationMessage': deps.showInformationMessage };",
    ].join('\n');
    expect(unaccountedIn('x.ts', accounted)).toEqual([]);
    // The tree
    expect(modules.flatMap((file) => unaccountedIn(file, read(file)).map((name) => `${file}:${name}`))).toEqual([]);
  });
});

// The search text of the README (BACKLOG INFRA-7). P0-9 and P0-10 changed what the search does — one kept list, searched
// in memory — and no spec saw the README fall behind. Each input of "Search Examples" and the "8" the README shows
// elsewhere are held here to the search over a list of the problems the text names. The rules themselves are
// `src/test/unit/search/local.test.ts`'s to pin.

/**
 * A problem of that list. No search reads the slug, so the slug is made of the id and the title; the difficulty is LeetCode's, and so is
 * whether LeetCode makes the problem Premium-only — free where none is given, as for 508 alone, which no captured page holds (BACKLOG P2-379).
 */
function listed(questionId: string, title: string, difficulty: 'Easy' | 'Medium' | 'Hard', paidOnly = false): ListedProblem {
  return {
    questionId,
    title,
    titleSlug: `${questionId} ${title}`.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    difficulty,
    paidOnly,
  };
}

/**
 * LeetCode's problems as the README's search text names them, each with neighbours that make what it says a result of the
 * search's rules: a problem between Two Sum and 3Sum, numbers that share a first digit, two more titled "Two Sum", and — for a
 * difficulty prefix (BACKLOG P1-3) — a Hard problem and a Medium one under the first digit 8. The list is in no order of its
 * own, so that lowest-number-first is the search's doing.
 * LeetCode's numbers and titles as known on 2026-11-30 — not a capture, the loop being offline —, and as the captured page gives 51
 * (BACKLOG P2-399); their difficulties are LeetCode's own for the eighteen that the captured pages of the list hold, which the spec 'the
 * catalogue's difficulties are LeetCode's own' reads back (BACKLOG P2-298), and as known the same day for 508 alone, which no page holds. Their
 * flags of Premium-only are LeetCode's for the same eighteen — 170 Premium-only, as the page of the problems 101 to 200 says —, which the spec
 * after it reads back (BACKLOG P2-379); 508's is free by default.
 */
const catalogue: ListedProblem[] = [
  listed('841', 'Keys and Rooms', 'Medium'),
  listed('16', '3Sum Closest', 'Medium'),
  listed('80', 'Remove Duplicates from Sorted Array II', 'Medium'),
  listed('1', 'Two Sum', 'Easy'),
  listed('842', 'Split Array into Fibonacci Sequence', 'Medium'),
  listed('84', 'Largest Rectangle in Histogram', 'Hard'),
  listed('17', 'Letter Combinations of a Phone Number', 'Medium'),
  listed('840', 'Magic Squares In Grid', 'Medium'),
  listed('18', '4Sum', 'Medium'),
  listed('82', 'Remove Duplicates from Sorted List II', 'Medium'),
  listed('167', 'Two Sum II - Input Array Is Sorted', 'Medium'),
  listed('8', 'String to Integer (atoi)', 'Medium'),
  listed('15', '3Sum', 'Medium'),
  listed('2', 'Add Two Numbers', 'Medium'),
  listed('170', 'Two Sum III - Data structure design', 'Easy', true),
  listed('81', 'Search in Rotated Sorted Array II', 'Medium'),
  // For a title typed with its words apart (BACKLOG P2-56): "tree" and, after it, "sum" — two words between in 124, none in 508, whose
  // "tree" is the end of "Subtree"
  listed('124', 'Binary Tree Maximum Path Sum', 'Hard'),
  listed('508', 'Most Frequent Subtree Sum', 'Medium'),
  // For a space typed where the title has none (BACKLOG P2-399): "n" and "queens" are one word of 51, about a hyphen
  listed('51', 'N-Queens', 'Hard'),
];

/** The limit the command gives a search (`src/pickProblem.ts`): at most 10 problems. */
const SEARCH_LIMIT = 10;

/** What the search lists over the catalogue, as the rows of the list write their numbers: "0001", "0841". */
function listedAs(query: string): string[] {
  return searchProblemList(catalogue, query, SEARCH_LIMIT).map(problem => problem.questionId.padStart(4, '0'));
}

/** The rows of "Search Examples": what was typed, and what the row says is found. */
function searchExamples(): Map<string, string> {
  const start = readme.indexOf('### Search Examples');
  const end = readme.indexOf('\n### ', start);
  expect(start, '"Search Examples" in README.md').toBeGreaterThan(-1);
  expect(end, 'a heading after "Search Examples"').toBeGreaterThan(start);
  const rows = readme.slice(start, end).split('\n').filter(row => row.startsWith('| `'));
  return new Map(rows.map((row) => {
    const cells = row.split('|');
    return [cells[1].trim().replace(/^`|`$/g, ''), cells[2].trim()];
  }));
}

/** For each input of "Search Examples", the problems the search lists first — the numbers its row names. */
const FIRST_LISTED: [input: string, first: string[]][] = [
  ['841', ['0841']],
  // Typed with the zeros the list pads it with (BACKLOG P2-43)
  ['0841', ['0841']],
  ['84',['0084', '0840', '0841', '0842']],
  ['Two Sum', ['0001', '0167']],
  ['sum', ['0001', '0015', '0016', '0018']],
  // The title's words apart, each after the one before it (BACKLOG P2-56)
  ['tree sum', ['0124', '0508']],
  ['841. Keys', ['0841']],
  // A difficulty prefix before each form: a title, a number, and alone (BACKLOG P1-3)
  ['e: sum', ['0001']],
  ['h: 8', ['0084']],
  ['m:', ['0002', '0008']],
];

// The numbers the README states for the search (BACKLOG INFRA-35): how long the list waits after a keystroke, the most problems it shows,
// how long a fetched problem is kept and how long the problem list is. The code's were a spec's, the README's nobody's: it could state
// another number with the gate green. Each is read from the README here, and the code is held to what was read.

/**
 * A reader of a number the README states: the phrasing it reads the number in — "50 ms", "10 problems" — and the spec that holds the code
 * to what it reads, one thing (BACKLOG INFRA-71). A reader's spec reads its number through `numberStated`, which keeps what the reader read,
 * and the catch-all of INFRA-41 takes a number as read from what a reader's spec read in the run alone: a reader whose spec is deleted, or
 * emptied, reads nothing, and the numbers its phrasing covers are red in the catch-all, the reader named. A spec declared in this file
 * that has not run when the catch-all runs has its body run there (INFRA-115).
 */
interface Reader {
  /**
   * The phrasing the README states its number in: each group of the pattern holds one — its digits, or a word `NUMBER_WORDS` reads, the
   * "five" and the "ten" of "five to ten seconds" (INFRA-70).
   */
  readonly pattern: RegExp;
  /**
   * A phrasing the list of the catch-all of INFRA-41 does not read, by design: it states its number with no unit — "above `120`" —, in
   * words — "five to ten seconds", "about a minute" —, or with a unit the list does not have — "at most 50 characters" (INFRA-40) —,
   * and the list reads digits with a unit.
   */
  readonly unlisted?: true;
  /** The title of its spec. */
  readonly title: string;
  /** Its spec: what holds the code to the number. `stated` gives it the number as `numberStated` reads it from this reader. */
  readonly holds: (stated: () => number) => Promise<void>;
  /**
   * What its spec read in this run of the file — the matches of `pattern` when it read —; none until its spec reads. Set as it reads,
   * before the reading's own two checks: a number the README states nowhere in the phrasing, or in two ways, is the spec's red alone.
   */
  read?: RegExpMatchArray[];
}

/**
 * A number the README states in a word, as a retry's waits are — "waits five to ten seconds", "about a minute" —, read as its digits are
 * (INFRA-70); "half a second" and "twice at most" since INFRA-117.
 */
const NUMBER_WORDS = new Map(Object.entries({ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, a: 1, half: 0.5, twice: 2 }));

/**
 * The numbers the README states everywhere `reader` reads them — "50"; "10"; the "five" and the "ten" of a range —, one list per place; the
 * reader's from then on. A spec that reads fails when no place states them, or when two places disagree: the README is then not one voice
 * on what the code does.
 */
function readBy(reader: Reader): number[] {
  reader.read = [...readme.matchAll(reader.pattern)];
  const stated = reader.read.map((match) => match.slice(1).map((text) => NUMBER_WORDS.get(text) ?? Number(text)));
  expect(stated.length, `a number stated where ${reader.pattern} reads one`).toBeGreaterThan(0);
  expect(new Set(stated.map(String)).size, `one number where the README states ${stated.map(String).join('; ')}`).toBe(1);
  return stated[0];
}

/** The one number the README states everywhere `reader` reads it — "50 ms", "10 problems". */
function numberStated(reader: Reader): number {
  return readBy(reader)[0];
}

/** The two numbers of the range the README states everywhere `reader` reads it — "five to ten seconds", "46 to 48 seconds". */
function rangeStated(reader: Reader): [number, number] {
  return readBy(reader) as [number, number];
}

/**
 * A reader's spec, as the `it` of its reader runs it: what holds the code to the number the reader reads. The catch-all of INFRA-41 runs it
 * for a reader whose spec the runner has not run when it runs (INFRA-115).
 */
function specOf(reader: Reader): Promise<void> {
  return reader.holds(() => numberStated(reader));
}

// The diagram of "How It Works" (BACKLOG INFRA-42). It drew three boxes — "User Input", "LeetCode API", "Format & Insert" — with no stage for
// the search of its own, and "Python3 Code" under LeetCode's, although the README's text says that every search runs over the problem list in
// memory and that the setting `leetcode.language` chooses the starter. So the diagram is read box by box, and held to that text.

/**
 * The boxes of the diagram of "How It Works", from left to right: each one's title — the first line in it — and what is written with it — the
 * box's other lines and the lines under the boxes —, with line breaks made spaces, so that a sentence wrapped over lines reads as one. A box is
 * a `┌───┐` of the diagram's first line. A line under the boxes holds the text of several boxes, each cut from the next by more than one
 * space, and a piece belongs to the box it starts in; the text under one box starts in one column.
 */
function diagramBoxes(): { title: string; text: string }[] {
  const diagram = /^## [^\n]*How It Works\n\s*```\n([\s\S]*?)\n```/m.exec(readme)?.[1] ?? '';
  expect(diagram, 'the diagram of "How It Works" in README.md').not.toBe('');
  const [frame = '', ...rest] = diagram.split('\n');
  // Where each box begins and ends, by character: a `┌───┐` of the diagram's first line
  const spans = [...frame.matchAll(/┌─+┐/g)].map((match) => {
    const from = match.index ?? 0;
    return [from, from + match[0].length - 1] as const;
  });
  expect(spans.length, 'the boxes of the diagram, on its first line').toBeGreaterThan(0);
  const written: string[][] = spans.map(() => []);
  // Where the text under each box starts: the column of its first line, or none read yet
  const columns: (number | undefined)[] = [];
  for (const line of rest) {
    // A line of box drawing alone — the bottom of the boxes, the joins to their text, `│` and `▼` — or a blank one says nothing
    if (/^[\s│▼└┘─]*$/.test(line)) {
      continue;
    }
    // A line in the boxes: `│` stands where every box begins and where it ends. Its piece of a box goes to that box
    if (spans.every(([from, to]) => line[from] === '│' && line[to] === '│')) {
      spans.forEach(([from, to], box) => {
        const piece = line.slice(from + 1, to).trim();
        if (piece !== '') {
          written[box].push(piece);
        }
      });
      continue;
    }
    // A line under the boxes holds the text of several boxes: its pieces, each cut from the next by more than one space, go to the boxes
    // they start in — and the text under one box starts in one column
    for (const match of line.matchAll(/\S+(?: \S+)*/g)) {
      const at = match.index ?? 0;
      const under = spans.findIndex(([from, to]) => from <= at && at <= to);
      expect(under, `"${match[0]}": text of the diagram under a box`).toBeGreaterThan(-1);
      expect(at, `"${match[0]}": the column the text under its box starts in — or two spaces cut its sentence in two`).toBe(columns[under] ?? at);
      columns[under] = at;
      written[under].push(match[0]);
    }
  }
  return written.map(([title = '', ...text]) => ({ title, text: text.join(' ') }));
}

/** A list of the spec's own, as the extension suite gives the command one (`src/test/suite/pickProblem.test.ts`): the user types into it, and closes it. */
function specList(): ProblemList & { type(value: string): void; escape(): void } {
  const typed: ((value: string) => unknown)[] = [];
  const hidden: (() => unknown)[] = [];
  const nothing = { dispose: () => undefined };
  return {
    placeholder: undefined, matchOnDescription: true, matchOnDetail: true, busy: false, items: [], selectedItems: [],
    show: () => undefined,
    dispose: () => undefined,
    onDidChangeValue: (listener) => { typed.push(listener); return nothing; },
    onDidAccept: () => nothing,
    onDidHide: (listener) => { hidden.push(listener); return nothing; },
    type: (value) => { typed.forEach((listener) => listener(value)); },
    escape: () => { hidden.forEach((listener) => listener()); },
  };
}

/** A search as the command asked the crawler for it: the text typed, and the most problems to list. */
interface Search { text: string; limit: number | undefined }

/**
 * `pickProblem` on a list of the spec's own, with the clock of the fake timers — which stay faked: a spec restores them. The user types
 * `text`, the clock moves on by `elapsed` milliseconds, and the list is closed. Resolves with what the command asked by then and with
 * the labels of the rows the list shows then. The search is the real one over the catalogue, so the rows are what the command makes of
 * as many problems as it asked for.
 */
async function typedFor(text: string, elapsed: number): Promise<{ asked: Search[]; rows: string[] }> {
  const list = specList();
  const asked: Search[] = [];
  const crawler: PickCrawler = {
    searchProblems: (query, limit) => {
      asked.push({ text: query, limit });
      return Promise.resolve(searchProblemList(catalogue, query, limit ?? 0));
    },
    fetchProblem: async () => { throw new Error('a problem was picked: none is picked here'); },
  };
  vi.useFakeTimers();
  const run = pickProblem(crawler, { createQuickPick: () => list });
  list.type(text);
  await vi.advanceTimersByTimeAsync(elapsed);
  const askedByThen = [...asked];
  const rows = list.items.map((row) => row.label);
  list.escape();
  await run;
  return { asked: askedByThen, rows };
}

/** LeetCode's answer to the problem list query: the catalogue on one page — all of its problems fit on one. */
const catalogueList: Transport = async () => ({
  data: { problemsetQuestionList: { total: catalogue.length, questions: catalogue.map(({ questionId, ...problem }) => ({ frontendQuestionId: questionId, ...problem })) } },
});

/**
 * A LeetCode that counts `count` problems — as many as this version reads at most (BACKLOG INFRA-40) — and answers each page of the
 * list query from `skip` on: at most `limit` entries, and never more than 100, whatever `limit` asks for.
 */
function leetCodeListing(count: number): Transport {
  return async (_query, variables) => {
    const { limit, skip } = variables as { limit: number; skip: number };
    const questions = Array.from({ length: Math.max(0, Math.min(limit, 100, count - skip)) }, (_, at) => {
      const n = skip + at + 1;
      return { frontendQuestionId: String(n), title: `Problem ${n}`, titleSlug: `problem-${n}`, difficulty: 'Easy', paidOnly: false };
    });
    return { data: { problemsetQuestionList: { total: count, questions } } };
  };
}

/** The clock a kept list or problem is read from: a fetch, then the moment the README's keeping is up. */
const NOW = Date.parse('2026-11-30T12:00:00Z');

/** A LeetCode that answers nothing, each try of a request. */
const neverAnswers: Transport = () => new Promise(() => undefined);

/** A LeetCode that answers each try of a request with an HTTP 429 — with the `Retry-After` given, or without one. */
const answers429 = (retryAfter?: string): Transport => async () => {
  throw tooManyRequests(retryAfter);
};

/**
 * The seconds of the fake clock, which start at 0, by which a request of a crawler at the defaults of its settings is reported — rejected
 * for good —, when LeetCode answers each try with what `transport` gives and the wait before a retry is at `end` of its range: 0 the
 * shortest, 1 the longest. The clock and the timers are faked; a spec restores them (INFRA-70).
 */
async function reportedAfterSeconds(transport: Transport, end: 0 | 1): Promise<number> {
  vi.useRealTimers();
  vi.useFakeTimers();
  vi.setSystemTime(0);
  let at = -1;
  new LeetCodeCrawler({ transport, random: () => end }).fetchProblem(1, 'Two Sum', 'two-sum').catch(() => { at = Date.now(); });
  // Ten minutes: past any time the README states for a request
  await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
  expect(at, 'the request reported within ten minutes').toBeGreaterThan(-1);
  return at / 1000;
}

/**
 * How many tries a request of a crawler at the defaults of its settings was given — the first and each retry — before it was reported for
 * good, when LeetCode answers each try with what `transport` gives. The clock and the timers are faked; a spec restores them (INFRA-117).
 */
async function triesOf(transport: Transport): Promise<number> {
  vi.useRealTimers();
  vi.useFakeTimers();
  const sent = vi.fn<Transport>(transport);
  let reported = false;
  new LeetCodeCrawler({ transport: sent, random: () => 0 }).fetchProblem(1, 'Two Sum', 'two-sum').catch(() => { reported = true; });
  // Ten minutes: past any time the README states for a request
  await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
  // Reported by then: tries that outran the clock would be counted too few, and the count would point at the retries
  expect(reported, 'the request reported within ten minutes').toBe(true);
  return sent.mock.calls.length;
}

// The readers, each with the phrasing the README states its number in and the spec that holds the code to it (INFRA-71): the specs are run
// from this table below, in its order. The catch-all of INFRA-41 reads the phrasings themselves and no copy.
const READERS: Record<string, Reader> = {
  delay: {
    pattern: /A search starts (\d+) ms after you stop typing/g,
    title: 'the delay after the last keystroke: the search starts no earlier',
    holds: async (stated) => {
      const delay = stated();
      // That each keystroke starts the wait again is a unit spec's (src/test/unit/pickProblem.test.ts, BACKLOG P2-54) and the extension suite's

      // One millisecond short of it: nothing is asked
      expect((await typedFor('8', delay - 1)).asked, 'asked before the README\'s delay').toEqual([]);
      // At it: what was typed is
      expect((await typedFor('8', delay)).asked.map((search) => search.text)).toEqual(['8']);
    },
  },
  // "at\n  most" too: the README wraps the Favourites sentence across a line break
  limit: {
    pattern: /at\s+most (\d+) problems/gi,
    title: 'the most problems the list shows: the command asks for that many, and lists no more',
    holds: async (stated) => {
      const limit = stated();
      // A text every problem of the catalogue contains, so that more problems match than may be listed
      const text = 's';
      expect(searchProblemList(catalogue, text, catalogue.length)).toHaveLength(catalogue.length);

      // A minute of the fake clock, past any delay: another delay is not this spec's red
      const { asked, rows } = await typedFor(text, 60_000);

      expect(asked, 'what the command asked the crawler').toEqual([{ text, limit }]);
      expect(rows, 'the rows the list shows').toHaveLength(limit);
    },
  },
  hours: {
    pattern: /ke(?:eps|pt) for (\d+) hours/g,
    title: 'how long the problem list is kept: a younger list is served without a request, and one that old is asked for again',
    holds: async (stated) => {
      const hours = stated();
      const kept = hours * 60 * 60 * 1000;
      // The clock alone: promises settle as they always do
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(NOW);
      const transport = vi.fn<Transport>(catalogueList);
      const crawler = new LeetCodeCrawler({ transport });

      await crawler.fetchProblemList();
      vi.setSystemTime(NOW + kept - 1);
      expect(await crawler.fetchProblemList()).toHaveLength(catalogue.length);
      expect(transport, 'requests for a list younger than the README says').toHaveBeenCalledTimes(1);

      vi.setSystemTime(NOW + kept);
      await crawler.fetchProblemList();
      expect(transport, 'requests for a list as old as the README says').toHaveBeenCalledTimes(2);

      // The README says the same in words — "a day old", "once a day", "the first search each day" —. While it does, the hours are a day's.
      // Read after the requests, so that a number the code does not go by is reported as that first
      if (/each day|\ba day\b/.test(readme)) {
        expect(hours, 'hours, where the README also says "a day"').toBe(24);
      }
    },
  },
  minutes: {
    pattern: /fetched is kept for\s+(\d+) minutes/g,
    title: 'how long a fetched problem is kept: a younger one is served without a request, and one that old is asked for again',
    holds: async (stated) => {
      const kept = stated() * 60 * 1000;
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(NOW);
      const transport = vi.fn<Transport>(async () => ({ data: { question: twoSumQuestion } }));
      const crawler = new LeetCodeCrawler({ transport });
      const fetched = () => crawler.fetchProblem(1, 'Two Sum', 'two-sum');

      await fetched();
      vi.setSystemTime(NOW + kept - 1);
      await fetched();
      expect(transport, 'requests for a problem younger than the README says').toHaveBeenCalledTimes(1);

      vi.setSystemTime(NOW + kept);
      await fetched();
      expect(transport, 'requests for a problem as old as the README says').toHaveBeenCalledTimes(2);
    },
  },
  // Since INFRA-41. The README states it in four places, three ways: "given 2 minutes in all", "The 2 minutes count", "list 2 minutes at most"
  download: {
    pattern: /(\d+) minutes (?:in all|count|at most)/g,
    title: 'how long the download of the problem list is given: it has not ended one millisecond short of the README\'s minutes, and at it has ended with its message and kept nothing',
    holds: async (stated) => {
      const given = stated() * 60 * 1000;
      // The clock and the timers: the download waits on both
      vi.useFakeTimers();
      // A LeetCode that answers nothing, each page given longer than the download by the deadline of its own request
      const transport = vi.fn<Transport>(() => new Promise(() => undefined));
      const update = vi.fn<ProblemListStore['update']>(async () => undefined);
      const result = new LeetCodeCrawler({ transport, listStore: { get: () => undefined, update }, requestTimeoutSeconds: () => 600 }).fetchProblemList();
      result.catch(() => undefined);
      /** Whether the download has ended by now, as the clock has it. */
      const ended = async (): Promise<boolean> => {
        let settled = false;
        result.then(() => { settled = true; }, () => { settled = true; });
        await vi.advanceTimersByTimeAsync(0);
        return settled;
      };

      // One millisecond short of it: still downloading
      await vi.advanceTimersByTimeAsync(given - 1);
      expect(await ended(), 'the download ended before the README\'s minutes').toBe(false);

      // At it: ended with the message the README names — "ends with `The problem list could not be downloaded in time` and keeps nothing" —
      await vi.advanceTimersByTimeAsync(1);
      expect(await ended(), 'the download had not ended at the README\'s minutes').toBe(true);
      await expect(result).rejects.toMatchObject({ kind: 'timeout', message: expect.stringContaining('The problem list could not be downloaded in time') });
      expect(update, 'lists kept by a download that did not end in time').not.toHaveBeenCalled();
    },
  },
  // Since BACKLOG P2-450. "For a minute after such a failure the searches that follow run over that saved list at once" under "Refresh
  // Problem List": in words, as the download of VS Code's time is. The clock alone is faked: a list fetched a day before is not served
  // without a request, and the pause is counted from the failure of the download it starts
  listRetryPause: {
    pattern: /For (\w+) minutes? after such a failure/g,
    unlisted: true,
    title: 'how long no download of the problem list is started for a search after one failed: one millisecond short of the README\'s time a search asks LeetCode for nothing, and at it a download starts',
    holds: async (stated) => {
      const pause = stated() * 60 * 1000;
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(0);
      const saved = { fetchedAt: -24 * 60 * 60 * 1000, problems: [{ questionId: '1', title: 'Two Sum', titleSlug: 'two-sum', difficulty: 'Easy', paidOnly: false }] };
      const asked = vi.fn<Transport>().mockRejectedValue(new Error('Network Error'));
      // The store hands the list back as JSON keeps it, as `globalState` does
      const crawler = new LeetCodeCrawler({ transport: asked, listStore: { get: () => JSON.parse(JSON.stringify(saved)), update: async () => undefined }, wait: noWait });
      /** A search, answered from the list saved once LeetCode has failed, and how many requests that took in all. */
      const search = async () => {
        await expect(crawler.searchProblems('1')).resolves.toEqual(saved.problems);
        return asked.mock.calls.length;
      };

      // The first search downloads, and LeetCode cannot be reached: the first page three times (BACKLOG P1-7), and the failure is dated now
      const failed = await search();
      expect(failed, 'requests of a download LeetCode cannot be reached for').toBeGreaterThan(0);
      // One millisecond short of the README's time: asked for nothing; at it: a download of its own, costing the same again
      vi.setSystemTime(pause - 1);
      expect(await search(), 'requests one millisecond short of the README\'s time after the failure').toBe(failed);
      vi.setSystemTime(pause);
      expect(await search(), 'requests at the README\'s time after the failure').toBe(2 * failed);
    },
  },
  // Since INFRA-70. The README states the download's deadline once more in seconds and without its unit: "With `leetcode.requestTimeoutSeconds` above `120`, a page that is not answered ends with that message"
  downloadSeconds: {
    pattern: /`leetcode.requestTimeoutSeconds` above `(\d+)`/g,
    unlisted: true,
    title: 'how long the download of the problem list is given, in seconds: a page whose request is given longer is given up by the download first, with its message',
    holds: async (stated) => {
      const seconds = stated();
      vi.useFakeTimers();
      vi.setSystemTime(0);
      // A page LeetCode never answers, its request given a second longer than the download
      const result = new LeetCodeCrawler({ transport: neverAnswers, listStore: { get: () => undefined, update: async () => undefined }, requestTimeoutSeconds: () => seconds + 1 }).fetchProblemList();
      // The millisecond of the fake clock at which the download ended, read once as it does — not the clock at the reading, were it early
      let endedAt = -1;
      result.then(() => { endedAt = Date.now(); }, () => { endedAt = Date.now(); });

      // One millisecond short of it: still downloading, the request's deadline being the later
      await vi.advanceTimersByTimeAsync(seconds * 1000 - 1);
      expect(endedAt, 'the download ended before the README\'s seconds').toBe(-1);
      // At it: ended with the download's message — "a page that is not answered ends with that message, not with `LeetCode did not answer in time`" —
      await vi.advanceTimersByTimeAsync(1);
      expect(endedAt, 'the download had not ended at the README\'s seconds').toBe(seconds * 1000);
      await expect(result).rejects.toMatchObject({ kind: 'timeout', message: expect.stringContaining('The problem list could not be downloaded in time') });
    },
  },
  // Since INFRA-70. The README states it in the Troubleshooting row of `LeetCode did not answer in time`: "(15 seconds by default)"
  requestTimeout: {
    pattern: /(\d+) seconds by default/g,
    title: 'the deadline of a request by default: one LeetCode never answers is given up at the README\'s seconds, and sent again after the shortest wait',
    holds: async (stated) => {
      const deadline = stated() * 1000;
      vi.useFakeTimers();
      const transport = vi.fn<Transport>(neverAnswers);
      new LeetCodeCrawler({ transport, random: () => 0 }).fetchProblem(1, 'Two Sum', 'two-sum').catch(() => undefined);

      // The deadline and the shortest wait before a retry, one millisecond short: the first try alone
      await vi.advanceTimersByTimeAsync(deadline + BACKOFF_BASE_MS / 2 - 1);
      expect(transport, 'tries of a request LeetCode has not answered').toHaveBeenCalledTimes(1);
      // One millisecond more: sent again — so the first try was given up at the deadline
      await vi.advanceTimersByTimeAsync(1);
      expect(transport, 'tries once the deadline and the shortest wait have passed').toHaveBeenCalledTimes(2);
    },
  },
  // Since INFRA-70. "The run is stopped after 10 seconds" under "Run Examples"; "did not finish in 10 seconds" in its Troubleshooting row
  runLimit: {
    pattern: /(?:stopped after|did not finish in) (\d+) seconds/g,
    title: 'how long "Run Examples" lets Python run: it is stopped at the README\'s seconds',
    holds: async (stated) => {
      // What `runExamples` gives the Python it starts when no limit is given (`deps.timeLimitMs ?? TIME_LIMIT_MS`); the suite's specs of the
      // command give one of their own
      expect(TIME_LIMIT_MS, 'the limit of a run, as the command gives it').toBe(stated() * 1000);
    },
  },
  // Since INFRA-70. "up to 30 seconds" in Settings; "a `Retry-After` of 30 seconds" in the sentence after it
  retryAfter: {
    pattern: /(?:up to|`Retry-After` of) (\d+) seconds/g,
    title: 'the longest `Retry-After` a retry waits for: the README\'s seconds to the millisecond, and one second more is reported at once',
    holds: async (stated) => {
      const cap = stated();
      // An HTTP 429 with LeetCode's `Retry-After` in seconds, as the crawler classifies it
      const limited = (retryAfter: string) => transportError(tooManyRequests(retryAfter));
      expect(retryDelayMs(limited(String(cap)), 0, () => 0, NOW), 'the wait for a `Retry-After` of the README\'s seconds').toBe(cap * 1000);
      expect(retryDelayMs(limited(String(cap + 1)), 0, () => 0, NOW), 'a retry after a `Retry-After` one second longer').toBeUndefined();
    },
  },
  rateLimitWait: {
    pattern: /waits (\w+) to (\w+)\s+seconds before each of the two retries/g,
    unlisted: true,
    title: 'how long an HTTP 429 without a `Retry-After` waits before each retry: from the README\'s first number to its second',
    holds: async () => {
      const [shortest, longest] = rangeStated(READERS.rateLimitWait);
      // An HTTP 429 without a `Retry-After`, as the crawler classifies it; the wait at the ends of its jitter
      const delay = (random: number) => retryDelayMs(transportError(tooManyRequests()), 0, () => random, NOW);
      expect(delay(0), 'the shortest wait').toBe(shortest * 1000);
      expect(delay(1), 'the longest wait').toBe(longest * 1000);
    },
  },
  // Since INFRA-70. Each number below follows from a reader's above: it is held to what the code makes of those
  worstRateLimitWait: {
    pattern: /at worst (\d+) seconds of waiting/g,
    title: 'the wait of an HTTP 429 without a `Retry-After` at its worst, to its message — what follows from the wait before each retry',
    holds: async (stated) => {
      expect(await reportedAfterSeconds(answers429(), 1), 'the seconds to the message, both waits at their longest').toBe(stated());
    },
  },
  reportedAfter: {
    pattern: /reported after (\d+) to (\d+) seconds/g,
    title: 'when a request LeetCode never answers is reported, from the README\'s first seconds to its second — what follows from the deadline and the waits',
    holds: async () => {
      const [soonest, latest] = rangeStated(READERS.reportedAfter);
      // The README rounds a half second down: 46.5 s is "46"
      expect(Math.floor(await reportedAfterSeconds(neverAnswers, 0)), 'the soonest').toBe(soonest);
      expect(await reportedAfterSeconds(neverAnswers, 1), 'the latest').toBe(latest);
    },
  },
  aboutAMinute: {
    pattern: /after about (a) minute and/g,
    unlisted: true,
    title: 'when a request LeetCode keeps rate-limiting is reported, "about a minute" — what follows from the longest `Retry-After`',
    holds: async (stated) => {
      expect(await reportedAfterSeconds(answers429(String(MAX_RETRY_AFTER_MS / 1000)), 1), 'the seconds to the message').toBe(stated() * 60);
    },
  },
  // Since INFRA-117. The waits before a failed request is sent again, in words: "after half a second to a second, then after one to two
  // seconds". A retry of a request that did not answer in time, as the crawler waits for it (`retryDelayMs`): half of `BACKOFF_BASE_MS` to all
  // of it before the first retry, of twice that before the second
  firstRetryWait: {
    pattern: /after (\w+) a second\s+to (\w+) seconds?, then/g,
    unlisted: true,
    title: 'the wait before the first retry of a failed request: from the README\'s first number to its second',
    holds: async () => {
      const [shortest, longest] = rangeStated(READERS.firstRetryWait);
      // A request that did not answer in time, as the crawler classifies it; the wait at the ends of its jitter
      const delay = (random: number) => retryDelayMs(new LeetCodeError('timeout', 't'), 0, () => random, NOW);
      expect(delay(0), 'the shortest wait').toBe(shortest * 1000);
      expect(delay(1), 'the longest wait').toBe(longest * 1000);
    },
  },
  secondRetryWait: {
    pattern: /then after (\w+) to (\w+) seconds/g,
    unlisted: true,
    title: 'the wait before the second retry of a failed request: from the README\'s first number to its second',
    holds: async () => {
      const [shortest, longest] = rangeStated(READERS.secondRetryWait);
      const delay = (random: number) => retryDelayMs(new LeetCodeError('timeout', 't'), 1, () => random, NOW);
      expect(delay(0), 'the shortest wait').toBe(shortest * 1000);
      expect(delay(1), 'the longest wait').toBe(longest * 1000);
    },
  },
  // Since INFRA-117. How many times a request is sent again (`MAX_RETRIES`), in words and in four phrasings: "is sent again, twice at most",
  // "before each of the two retries", "asked at most two times more than there are pages", "share those two retries"
  retries: {
    pattern: /(?:is sent again, |each of the |at most |share those )(\w+)(?: at most|\s+retries|\s+times more)/g,
    unlisted: true,
    title: 'how many times a request LeetCode never answers is sent again: the first try and one for each of the README\'s times, and no more',
    holds: async (stated) => {
      expect(await triesOf(neverAnswers), 'tries of a request LeetCode never answers').toBe(stated() + 1);
    },
  },
  // Since INFRA-117. "reported … after about a minute and three answers": each answer is a try
  answers: {
    pattern: /minute and (\w+) answers/g,
    unlisted: true,
    title: 'how many answers a request LeetCode keeps rate-limiting is given before its message: the README\'s answers, each one a try',
    holds: async (stated) => {
      expect(await triesOf(answers429(String(MAX_RETRY_AFTER_MS / 1000))), 'tries of a request LeetCode keeps rate-limiting').toBe(stated());
    },
  },
  // Since INFRA-40. Three numbers more that the README states and no spec read from it: with no unit, with a unit the list does not have,
  // and in words. The first two were held by specs that state their numbers by hand (leetcodeCrawler.network.test.ts, text/hints.test.ts);
  // the third was nobody's: vscodeDownload.test.ts tries deadlines of its own and holds the probe's constant to the module's. Between the
  // words any whitespace is read, so that a line of the README wrapped elsewhere turns no reader red.
  // The Troubleshooting row of `LeetCode says it lists`: "LeetCode counts more problems than this version of the extension reads (10000)"
  listMax: {
    pattern: /this version of the extension reads\s+\((\d+)\)/g,
    unlisted: true,
    title: 'the most problems this version reads: a list LeetCode counts at exactly that many comes back whole, and one it counts above is refused at its first page',
    holds: async (stated) => {
      const most = stated();
      // At exactly the most: read whole, the last problem of it the last one LeetCode lists
      const whole = await new LeetCodeCrawler({ transport: leetCodeListing(most) }).fetchProblemList();
      expect(whole, 'problems read of a list as long as the README says this version reads').toHaveLength(most);
      expect(whole[whole.length - 1]?.questionId).toBe(String(most));

      // One more: refused once the first page is in, before a second is asked for
      const asked = vi.fn<Transport>(leetCodeListing(most + 1));
      await expect(new LeetCodeCrawler({ transport: asked }).fetchProblemList()).rejects.toMatchObject({
        kind: 'blocked',
        message: `LeetCode says it lists ${most + 1} problems, more than the ${most} this version of the extension can read. The extension may need an update.`,
      });
      expect(asked, 'pages asked for of a list longer than the README says this version reads').toHaveBeenCalledTimes(1);
    },
  },
  // Since INFRA-40. "wrapped in rows of at most 50 characters" under "Show Hints"; "at most 50 characters each" in the tree's line for text/hints.ts
  hintWidth: {
    pattern: /at most\s+(\d+)\s+characters/g,
    unlisted: true,
    title: 'the width of a row of a hint: a hint as wide is one row, one character more is wrapped at its space, a longer word is cut to it, and a shorter one is one row',
    holds: async (stated) => {
      const width = stated();
      // A word shorter than the width and one after it fill a row to the width exactly: no word is cut here, each fits
      const full = `${'x'.repeat(width - 3)} ab`;
      expect(full, 'a hint as wide as the README says a row may be').toHaveLength(width);
      expect(hintRows(full)).toEqual([full]);
      // The same word one letter longer: one character wider than a row may be, so the row ends before it and the next begins with it
      const over = `${'x'.repeat(width - 3)} abc`;
      expect(over, 'a hint one character wider than the README says a row may be').toHaveLength(width + 1);
      expect(hintRows(over)).toEqual(['x'.repeat(width - 3), 'abc']);
      // A word wider than a row is cut into rows of the width, its last one what is left: the cut keeps to the width too
      expect(hintRows('x'.repeat(width + 1))).toEqual(['x'.repeat(width), 'x']);
      expect(hintRows('a shorter one')).toEqual(['a shorter one']);
    },
  },
  // Since INFRA-40. "A download of VS Code that has not finished after ten minutes fails the run" under "Automated Tests and CI": in words, so
  // the list of the catch-all reads no number there. The keybinding probe downloads through this module since INFRA-20c, so its
  // run states the same time (keybindingProbe.test.ts holds the probe to it)
  downloadDeadline: {
    pattern: /has not finished after\s+(\w+)\s+minutes/g,
    unlisted: true,
    title: 'how long the download of VS Code is given: one that ends one millisecond short of the README\'s minutes resolves, and one still going at them fails with its message',
    holds: async (stated) => {
      const given = stated() * 60 * 1000;
      // The clock and the timers: the deadline is a timer
      vi.useFakeTimers();
      // A folder of the spec's own under the temporary folder — at the deadline the module removes from `tmp` an archive the download
      // staged, and in the system's folder that could be one a run of the suite has staged —, and an emitter of the spec's own for the
      // signals. The deadline is the module's default
      const tmp = mkdtempSync(join(tmpdir(), 'readme-download-'));
      const signals = new EventEmitter();
      /** `promise` with how it stands read beside it: `pending` until it settles, then how it did. */
      const tracked = (promise: Promise<unknown>) => {
        const state = { settled: 'pending' as 'pending' | 'resolved' | 'rejected' };
        promise.then(() => { state.settled = 'resolved'; }, () => { state.settled = 'rejected'; });
        return state;
      };
      try {
        // Ends one millisecond short of the deadline: still going two milliseconds short, over one short
        const inTime = underDeadline(() => new Promise<string>((resolve) => { setTimeout(() => resolve('the executable'), given - 1); }), { tmp, signals });
        const inTimeState = tracked(inTime);
        await vi.advanceTimersByTimeAsync(given - 2);
        expect(inTimeState.settled, 'two milliseconds before the README\'s minutes').toBe('pending');
        await vi.advanceTimersByTimeAsync(1);
        expect(inTimeState.settled, 'one millisecond before the README\'s minutes, its download being over').toBe('resolved');
        await expect(inTime).resolves.toBe('the executable');

        // Never ends: still going one millisecond short of the deadline; failed at it, with the message that names it
        const late = underDeadline(() => new Promise<string>(() => undefined), { tmp, signals });
        const lateState = tracked(late);
        await vi.advanceTimersByTimeAsync(given - 1);
        expect(lateState.settled, 'the download failed before the README\'s minutes').toBe('pending');
        await vi.advanceTimersByTimeAsync(1);
        expect(lateState.settled, 'the download had not failed at the README\'s minutes').toBe('rejected');
        await expect(late).rejects.toThrow(`the download of VS Code did not finish within ${given} ms`);
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    },
  },
};

/**
 * What the README's project structure lists under `src/`, each with the path the tree gives it under `src/`: `extension.ts`, `search/query.ts`,
 * `test/unit/`. An entry is a line after the `src/` line that starts with its `│` and carries `├── `; a comment that runs on to a second line
 * carries none, and is not an entry. Read so, `src/` must not be the last entry of the tree: the children of that one start with spaces, and
 * end the reading at once. A tree without its heading, or without a `src/` line, is refused by name (INFRA-15: the reading was the spec's own).
 */
function srcTreeEntries(markdown: string): string[] {
  const start = markdown.indexOf('### Project Structure');
  expect(start, '### Project Structure in README.md').toBeGreaterThan(-1);
  const end = markdown.indexOf('### Building', start);
  expect(end, '### Building after it').toBeGreaterThan(start);
  const block = markdown.slice(start, end).split('\n');
  const srcLine = block.findIndex((line) => /^[├└]── src\//.test(line));
  expect(srcLine, 'the `src/` line of the tree').toBeGreaterThan(-1);
  const listed: string[] = [];
  for (const line of block.slice(srcLine + 1)) {
    if (!line.startsWith('│')) break;
    const entry = /[├└]── (\S+)/.exec(line)?.[1];
    if (entry) {
      listed.push(entry);
    }
  }
  return listed;
}

/**
 * The paths the Layout of CLAUDE.md lists under `src/`, in its order: `src/extension.ts`, `src/search/query.ts`, `src/test/unit/`. An entry
 * is a line of the fenced block under the heading "## Layout" — a line of its own — that starts, at the block's left margin, with a path under
 * `src/`, and its path is the line's first word; a line that goes on from an entry's is indented, so is no entry — and one so begun at the margin
 * is read as an entry, were it meant to go on, red then by the path it names. What the Layout lists outside `src/` is read by nothing:
 * those entries name what a human keeps or lets go. A CLAUDE.md without the heading, or without a block under it, is refused by name.
 */
function layoutSrcEntries(markdown: string): string[] {
  const start = markdown.indexOf('\n## Layout\n');
  expect(start, 'the heading "## Layout" of CLAUDE.md, a line of its own').toBeGreaterThan(-1);
  const end = markdown.indexOf('\n## ', start + 1);
  const block = /```[^\n]*\n([\s\S]*?)```/.exec(markdown.slice(start + 1, end === -1 ? undefined : end))?.[1];
  expect(block, 'a fenced block under "## Layout" of CLAUDE.md').toBeDefined();
  const listed: string[] = [];
  for (const line of (block ?? '').split('\n')) {
    const path = /^src\/\S+/.exec(line)?.[0];
    if (path) {
      listed.push(path);
    }
  }
  return listed;
}

/**
 * The modules GOTCHAS.md's bullet on the README names as those behind the Troubleshooting table's messages: the backticked spans in the
 * brackets after "the module that raises or shows it", whatever lies between them. The brackets run to their own closer — a bracket of one
 * level deeper within them does not close them —, and every backticked span in them is read, so a backticked word that is no module is red by
 * its name. A bullet without the brackets is refused by name.
 */
function gotchasSources(markdown: string): string[] {
  const listed = /the module that raises or shows it \(([^()]*(?:\([^()]*\)[^()]*)*)\)/.exec(markdown)?.[1];
  expect(listed, 'GOTCHAS.md: in its bullet on the README, the modules in the brackets after "the module that raises or shows it"').toBeDefined();
  return [...(listed ?? '').matchAll(/`([^`\n]+)`/g)].map((match) => match[1]);
}

describe('README.md', () => {
  // The specs that drive `pickProblem` here fake the clock, and restore it in a `finally`; a spec that times out past it would leave the clock
  // faked for the specs after it (BACKLOG P2-410's spec is the first to fake it outside the describe of INFRA-35, which restores it in its own)
  afterEach(() => {
    vi.useRealTimers();
  });

  it('only calls npm scripts that exist in package.json', () => {
    // `npm test` runs the script `test`; `npm ci` is a command of npm's own, not a script.
    const called = [...readme.matchAll(/npm (?:run )?([\w:-]+)/g)]
      .map((match) => match[1])
      .filter((name) => name !== 'ci');
    expect(called.length).toBeGreaterThan(0);
    for (const name of called) {
      expect(manifest.scripts, `npm ${name}`).toHaveProperty(name);
    }
  });

  it('shows in its shortcut table every shortcut package.json contributes', () => {
    // Only the table: the same chord elsewhere in the README would hide a stale row, as the 1.0.1 chord stayed
    // in one line after the table was updated.
    const table = readme.slice(readme.indexOf('### Keyboard Shortcut'), readme.indexOf('### Quick Start'));
    expect(table.length).toBeGreaterThan(0);
    for (const binding of manifest.contributes.keybindings) {
      if (binding.mac) {
        expect(table).toContain(`\`${notation(binding.mac, true)}\``);
      }
      expect(table).toContain(`\`${notation(binding.key, false)}\``);
    }
  });

  it('names every command as the Command Palette shows it: the category package.json contributes, then the title', () => {
    for (const command of manifest.contributes.commands) {
      expect(readme).toContain(`\`${command.category}: ${command.title}\``);
    }
  });

  // BACKLOG P2-4: the three tables a reader checks the extension against — features, shortcuts, settings — hold what package.json
  // contributes, and the shortcut and settings tables nothing else
  it('names every contributed command in its features table', () => {
    const table = readme.slice(readme.indexOf('## ✨ Features'), readme.indexOf('## 🚀 Usage'));
    expect(table.length).toBeGreaterThan(0);
    for (const command of manifest.contributes.commands) {
      expect(table, command.command).toContain(`${command.category}: ${command.title}`);
    }
  });

  // The spec above finds each chord anywhere in the table; this one finds it in the row of its own command, whatever the rows' order
  it('gives its shortcut table one row per keybinding package.json contributes: the row of its command, with its chords', () => {
    const table = readme.slice(readme.indexOf('### Keyboard Shortcut'), readme.indexOf('### Quick Start'));
    const rows = table.split('\n').filter((line) => line.startsWith('| `'));
    const bindings = manifest.contributes.keybindings as { command: string; key: string; mac?: string }[];
    expect(rows).toHaveLength(bindings.length);
    for (const binding of bindings) {
      const command = manifest.contributes.commands.find((contributed) => contributed.command === binding.command);
      expect(command, binding.command).toBeDefined();
      const row = rows.filter((line) => line.startsWith(`| \`${command?.category}: ${command?.title}\``));
      expect(row, `the row of ${binding.command}`).toHaveLength(1);
      expect(row[0]).toContain(`\`${notation(binding.key, false)}\``);
      if (binding.mac) {
        expect(row[0]).toContain(`\`${notation(binding.mac, true)}\``);
      }
    }
  });

  // INFRA-63. The section says which chords the keybinding probe pressed to the end — those whose effect it can see (`SHOWN` of
  // scripts/test/keybinding.test.js, which its own spec holds to the manifest) — and of which it pressed the first key alone. A chord
  // contributed and missing from both lists failed nothing until now. Where each was measured is in no code: it is read from CI by a human.
  it('says of every chord in its "Keyboard Shortcut" section what the keybinding probe does with it: the chords whose commands the probe can see run their commands, and of the others the second keys were not pressed', () => {
    // Read as a reader sees it: a line break inside a paragraph is a space, and the sentences wrap at any word.
    const section = readme.slice(readme.indexOf('### Keyboard Shortcut'), readme.indexOf('### Quick Start')).replace(/(?<!\n)\n(?!\n)/g, ' ');
    expect(section.length).toBeGreaterThan(0);
    // Loaded by Node itself, as src/test/unit/keybindingProbe.test.ts loads it: the script starts VS Code only where it is `require.main`.
    const { SHOWN } = createRequire(join(__dirname, 'readme.test.ts'))(join(root, 'scripts', 'test', 'keybinding.test.js')) as { SHOWN: Record<string, unknown> };
    const title = (command: string): string => {
      const contributed = manifest.contributes.commands.find(({ command: name }) => name === command);
      expect(contributed, command).toBeDefined();
      return `${contributed?.category}: ${contributed?.title}`;
    };
    /** The backticked names the section lists from `from` to `to`, each of which it holds once. */
    const listed = (from: string, to: string): string[] => {
      expect(section.split(from), `"${from}" once in the section`).toHaveLength(2);
      const start = section.indexOf(from);
      const end = section.indexOf(to, start);
      expect(end, `"${to}" after "${from}" in the section`).toBeGreaterThan(start);
      return [...section.slice(start + from.length, end).matchAll(/`([^`]+)`/g)].map((match) => match[1]);
    };
    const sorted = (names: string[]): string[] => [...names].sort();
    const chords = (manifest.contributes.keybindings as { command: string; key: string }[]).filter(({ key }) => key.includes(' '));
    const seen = Object.keys(SHOWN);
    expect(seen.length).toBeGreaterThan(0);
    expect(sorted(listed('the chords of ', ' run their commands'))).toEqual(sorted(seen.map(title)));
    expect(sorted(listed('the second keys of ', ' were not pressed'))).toEqual(
      sorted(chords.map(({ command }) => command).filter((command) => !seen.includes(command)).map(title)),
    );
  });

  it('lists in its settings table every setting package.json contributes, with its default, and no other', () => {
    const table = readme.slice(readme.indexOf('### Settings'), readme.indexOf('## 📸 Demo'));
    const rows = table.split('\n').filter((line) => line.startsWith('| `leetcode.'));
    const properties = Object.entries(manifest.contributes.configuration?.properties ?? {}) as [string, { default: unknown }][];
    expect(properties.length).toBeGreaterThan(0);
    // A string's default as the table shows it: in backticks, and the empty string as "(empty)"
    const shownDefault = (value: unknown): string => (value === '' ? '*(empty)*' : `\`${String(value)}\``);
    expect(rows.map((row) => row.split('|').slice(1, 3).map((cell) => cell.trim()))).toEqual(
      properties.map(([name, property]) => [`\`${name}\``, shownDefault(property.default)]));
  });

  // The whole file, not [Unreleased] alone: a release moves its entries under a version of their own, and an empty [Unreleased] is right then
  it('is matched by CHANGELOG.md: it names every contributed command and setting (BACKLOG P2-4)', () => {
    const changelog = lines(read('CHANGELOG.md'));
    for (const command of manifest.contributes.commands) {
      expect(changelog, command.command).toContain(`${command.category}: ${command.title}`);
    }
    for (const setting of Object.keys(manifest.contributes.configuration?.properties ?? {})) {
      expect(changelog, setting).toContain(`\`${setting}\``);
    }
  });

  // The spec above asks for the title once, anywhere in the README. Where a reader looks for a command: a row of the features table,
  // a Usage section of its own, and — for what can go wrong — the Troubleshooting table, whose summary names it and which has a row
  // for each message the command shows itself, the command named in the row. Held for this command alone: no spec asks the README
  // for the other commands' own messages (BACKLOG INFRA-36)
  it('gives LeetCode: Run Examples a features row, a Usage section and a Troubleshooting row for each message it shows itself (BACKLOG P1-11f)', () => {
    const title = '`LeetCode: Run Examples`';
    expect(table('| Feature | Description |').filter((row) => row.includes(title))).toHaveLength(1);
    const section = readme.indexOf('### Run Examples');
    expect(section, '"### Run Examples" in README.md').toBeGreaterThan(-1);
    expect(readme.slice(section, readme.indexOf('\n### ', section + 1))).toContain(title);
    const summary = readme.split('\n').find((line) => line.startsWith('<summary><strong>') && line.includes('or a search fails</strong>'));
    expect(summary).toMatch(/examples are not run/);
    const rows = table('| The message contains').filter((row) => row.includes(title));
    for (const piece of ['Run Examples needs a Python file open in the editor', 'Run Examples runs Python alone', 'Run Examples runs a file on disk',
      'No LeetCode problem found in the active file', 'The examples of', 'Error: ']) {
      expect(rows.some((row) => row.includes(`\`${piece}\``)), `a row for a message containing "${piece}"`).toBe(true);
    }
    const errorRow = rows.find((row) => row.includes('`Error: `')) ?? '';
    for (const message of ['`LeetCode has no problem "…"`', "`LeetCode's answer about the examples of`", '`is a LeetCode Premium problem`']) {
      expect(errorRow).toContain(message);
    }
    for (const piece of ['Python could not be started', 'Python was stopped after', 'Python ended by the signal', 'Python ended with exit code', 'ERROR the file']) {
      expect(table('| The message contains').some((row) => row.split('|')[1].includes(`\`${piece}\``)), `a row for "${piece}"`).toBe(true);
    }
  });

  it('gives LeetCode: Debug Examples a features row, a Usage section and a Troubleshooting row for each message it shows itself (BACKLOG P1-12b)', () => {
    const title = '`LeetCode: Debug Examples`';
    expect(table('| Feature | Description |').filter((row) => row.includes(title))).toHaveLength(1);
    const section = readme.indexOf('### Debug Examples');
    expect(section, '"### Debug Examples" in README.md').toBeGreaterThan(-1);
    const text = readme.slice(section, readme.indexOf('\n## ', section + 1));
    // The two things a debugger's user would expect otherwise (P1-12a's review)
    for (const piece of [title, 'Uncaught Exceptions', 'input()']) {
      expect(text).toContain(piece);
    }
    const summary = readme.split('\n').find((line) => line.startsWith('<summary><strong>') && line.includes('or a search fails</strong>'));
    expect(summary).toMatch(/examples are not run or debugged/);
    const rows = table('| The message contains').filter((row) => row.includes(title));
    for (const piece of ['Debug Examples needs a Python file open in the editor', 'Debug Examples debugs Python alone', 'Debug Examples debugs a file on disk',
      'Debug Examples needs the Python extension', 'No LeetCode problem found in the active file', 'cannot be debugged', 'The debugger did not start', 'Error: ']) {
      expect(rows.some((row) => row.includes(`\`${piece}\``)), `a row for a message containing "${piece}"`).toBe(true);
    }
  });

  it('says in "Debug Examples" where its script is written and that no bytecode is left beside the solution, as the code does (BACKLOG INFRA-186)', () => {
    const section = readme.indexOf('### Debug Examples');
    const text = readme.slice(section, readme.indexOf('\n### ', section + 1));
    const source = read('src/debugExamples.ts');
    // The folder's name as the command makes it, and the two moments it is removed: the next run and the deactivation
    expect(source).toContain("'leetcode-debug-'");
    expect(text).toContain('`leetcode-debug-…`');
    expect(source).toMatch(/await removeDebugFolder\(\);\s+let folder/);
    expect(source).toContain('dispose: removeDebugFolderNow');
    expect(text).toMatch(/removed at the next run of the command or when the extension stops/);
    // No bytecode: the runner the command writes is Run Examples' script, which sets it before it imports the solution
    expect(source).toContain('runnerScript(cases, document.fileName)');
    expect(read('src/text/runnerScript.ts')).toContain('sys.dont_write_bytecode = True');
    expect(text).toMatch(/no `__pycache__` folder beside your solution/);
  });

  it('gives LeetCode: Show Hints a features row, a Usage section and a Troubleshooting row for each message it shows itself (BACKLOG P1-10h)', () => {
    const title = '`LeetCode: Show Hints`';

    expect(table('| Feature | Description |').filter((row) => row.includes(title))).toHaveLength(1);
    const section = readme.indexOf('### Show Hints');
    expect(section, '"### Show Hints" in README.md').toBeGreaterThan(-1);
    expect(readme.slice(section, readme.indexOf('\n### ', section + 1))).toContain(title);

    // The summary of the first block of Troubleshooting, the one with the table: what went wrong, as a reader scans for it
    const summary = readme.split('\n').find((line) => line.startsWith('<summary><strong>') && line.includes('or a search fails</strong>'));
    expect(summary).toBeDefined();
    expect(summary).toMatch(/hints/i);

    // The two messages of its own, and `Error: ` with the cause. That row names the two messages a request for hints fails with
    // that are its own (P1-10e): of `LeetCode has no problem "…"`, the row above advises a search, and this command searches nothing.
    // The third message is the line's that names no problem (BACKLOG P2-381)
    const rows = table('| The message contains').filter((row) => row.includes(title));
    for (const piece of ['No problem found to show hints for', 'No LeetCode problem is named by the URL line of the active file', 'No hints to show', 'Error: ']) {
      expect(rows.some((row) => row.includes(`\`${piece}\``)), `a row for a message containing "${piece}"`).toBe(true);
    }
    // Two rows carry `Error: `, each read by what else it names: the row with the two messages of P1-10e, and the row the two link
    // commands have for a message of VS Code's own — `showHints` rejects when VS Code's progress notification or its list does, and
    // the command reports that as `Error: …` too (BACKLOG P2-274)
    const errorRows = rows.filter((row) => row.includes('`Error: `'));
    expect(errorRows).toHaveLength(2);
    const leetCodeRow = errorRows.find((row) => row.includes('`LeetCode has no problem "…"`')) ?? '';
    expect(leetCodeRow).toContain("`LeetCode's answer about the hints of`");
    // A Premium-only problem's hints are for subscribers: the crawler reports it as one (BACKLOG P2-73), and the row names that message
    expect(leetCodeRow).toContain('`is a LeetCode Premium problem`');
    // The hints come as HTML and are listed as text (BACKLOG P2-73): the section says so by a hint of LeetCode's and what the list shows
    const usage = readme.slice(section, readme.indexOf('\n### ', section + 1));
    expect(usage).toContain("the list shows its text: `say 'x'`, where");
    expect(usage).toContain("LeetCode's hint says `say <code>x</code>`");
    // The command in the column of the message, where `troubleshootingPieces` reads and a reader scans for it
    const vsCodeRow = errorRows.find((row) => row.includes("VS Code's message"))?.split('|')[1] ?? '';
    expect(vsCodeRow, "the message of the row for `Error: ` and then VS Code's message").toContain(title);
  });

  it('names the oldest VS Code package.json declares support for', () => {
    // `^1.74.0` and `~1.74.0` are both read as "1.74".
    const floor = /^[\^~](\d+\.\d+)\.\d+$/.exec(manifest.engines.vscode)?.[1];
    expect(floor, `engines.vscode is "${manifest.engines.vscode}"`).toBeDefined();
    expect(readme).toContain(`VS Code ${floor}+`);
  });

  it('sends contributors to BACKLOG.md', () => {
    const start = readme.indexOf('## 🤝 Contributing');
    const end = readme.indexOf('## 📄 License');
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    expect(readme.slice(start, end)).toContain('](../BACKLOG.md)');
  });

  describe('links within the page to a heading by GitHub\'s slug of it (BACKLOG P2-467)', () => {
    // GitHub's slug of a heading, as remembered of its slugger and not run on GitHub: the text lowercased, every character that is no
    // letter, mark, digit, connector, space or hyphen dropped — an emoji among them, though not the variation selector after one,
    // which is a mark —, each space a hyphen; a slug met before gets `-1`, `-2`, … So `## 📸 Demo` is `#-demo`. Where the
    // Marketplace lands is not read (the item's decision: a known limit).
    const slugOf = (heading: string): string =>
      heading.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '').replace(/ /g, '-');
    const headingSlugs = (text: string): Set<string> => {
      const seen = new Map<string, number>();
      const slugs = new Set<string>();
      let fenced = false;
      for (const line of text.split('\n')) {
        if (line.startsWith('```')) fenced = !fenced;
        const heading = fenced ? null : /^#{1,6} (.+)$/.exec(line);
        if (!heading) continue;
        const slug = slugOf(heading[1].trim());
        const count = seen.get(slug) ?? 0;
        seen.set(slug, count + 1);
        slugs.add(count === 0 ? slug : `${slug}-${count}`);
      }
      return slugs;
    };
    // Every in-page link: a Markdown link's `(#…)` and an HTML anchor's `href="#…"`, its fragment decoded as a browser does.
    const pageLinks = (text: string): string[] =>
      [...text.matchAll(/\]\(#([^)\s]*)\)|href="#([^"]*)"/g)].map((match) => decodeURIComponent(match[1] ?? match[2]));

    it.each([
      ['📸 Demo', '-demo'],
      ['✨ Features', '-features'],
      ['⚙️ How It Works', `${String.fromCharCode(0xfe0f)}-how-it-works`],
      ['❓ Troubleshooting', '-troubleshooting'],
      ['Show Hints', 'show-hints'],
      ['✨ Key Features Shown:', '-key-features-shown'],
      ['Before (Manual Process)', 'before-manual-process'],
    ])('slugs %j as %j', (heading, slug) => {
      expect(slugOf(heading)).toBe(slug);
    });

    it('numbers a slug met again, skips the lines of a fenced block, and reads both forms of a link', () => {
      const text = '## A\n```\n# Not a heading\n```\n## A\n[x](#a-1) <a href="#%EF%B8%8F-b">';
      expect([...headingSlugs(text)]).toEqual(['a', 'a-1']);
      expect(pageLinks(text)).toEqual(['a-1', `${String.fromCharCode(0xfe0f)}-b`]);
    });

    it('points every link within README.md at one of its headings', () => {
      const slugs = headingSlugs(readme);
      const links = pageLinks(readme);
      expect(links.length).toBeGreaterThan(0);
      expect(links.filter((link) => !slugs.has(link)), `headings: ${[...slugs].join(' ')}`).toEqual([]);
    });
  });

  it('lists under src/ in its project structure every file outside the folders of specs, those folders, and nothing else', () => {
    // Up to 1.0.4 the tree named two source files, and every module added since went unlisted: nothing noticed.
    // An entry is read with the path the tree gives it under `src/`: `extension.ts`, `search/query.ts`.
    const listed = srcTreeEntries(readme);

    // What is under `src/`: every TypeScript file outside the two folders of specs, and those two folders. A spec
    // itself is not listed by name, nor is a file of another type.
    // `encoding` is named because only that overload of `readdirSync` is typed as strings.
    const specFolders = ['test/unit/', 'test/suite/'];
    const present = readdirSync(resolve(root, 'src'), { recursive: true, encoding: 'utf8' })
      .map((entry) => entry.split(sep).join('/'))
      .filter((entry) => entry.endsWith('.ts') && !specFolders.some((folder) => entry.startsWith(folder)))
      .concat(specFolders);

    expect(listed.sort()).toEqual(present.sort());
  });

  describe('lists in the Layout of CLAUDE.md what the project structure lists under src/, and gives in GOTCHAS.md the modules behind the table (INFRA-15)', () => {
    // Up to INFRA-15 the Layout was what told an iteration which file does what, and nothing noticed a file it lacked: written, this
    // spec was red at once on `src/favourites.ts`, of P1-6, which the tree listed and the Layout did not.
    it('the Layout: no entry under src/ is stale, none is missing and none is listed twice', () => {
      // The two lists are compared with each other, not each with the folder again: the tree is held to the folder by the spec above, one
      // rule of what is listed, and the Layout to the tree. The Layout's order is its own. What one lists and the other does not is named:
      // a diff of two lists of forty paths is read with difficulty.
      const tree = srcTreeEntries(readme).map((entry) => `src/${entry}`);
      const layout = layoutSrcEntries(claude);
      expect({
        stale: layout.filter((entry) => !tree.includes(entry)),
        missing: tree.filter((entry) => !layout.includes(entry)),
        twice: layout.filter((entry, at) => layout.indexOf(entry) !== at),
      }, 'the Layout of CLAUDE.md against the README\'s tree: stale there, missing there, listed twice').toEqual({ stale: [], missing: [], twice: [] });
    });

    it('GOTCHAS.md names, as the modules behind the Troubleshooting table\'s messages, those of `sourceNames` — and no other', () => {
      expect(gotchasSources(gotchas).sort(), 'the list of GOTCHAS.md, as `sourceNames` has it').toEqual([...sourceNames].sort());
    });

    describe('the readings, on text of the spec itself', () => {
      it('a tree: the entries under src/ are those of the lines after its line that start with its bar, up to the first that does not', () => {
        const tree = '### Project Structure\n\n```\nleetcode-extension/\n├── src/                # TypeScript\n│   ├── extension.ts        # one\n│   │   goes on\n│   ├── search/query.ts     # two\n│   └── test/unit/          # three\n├── out/                # four\n└── README.md\n```\n\n### Building\n';
        expect(srcTreeEntries(tree)).toEqual(['extension.ts', 'search/query.ts', 'test/unit/']);
        expect(() => srcTreeEntries('### Project Structure\n\n```\n└── README.md\n```\n\n### Building\n')).toThrow('the `src/` line of the tree');
        expect(() => srcTreeEntries('# README\n')).toThrow('### Project Structure in README.md');
      });

      it('a Layout: an entry is a line that starts with a path under src/ and its path is the first word; an indented line is none, and so is a line of another block', () => {
        const layout = '# CLAUDE.md\n\n## Layout\n\n```\nsrc/extension.ts        activate(): one crawler; keepExamples() reads\n                        the setting\nsrc/search/query.ts     parseSearchQuery\nsrc/test/unit/          specs\n.github/workflows/      CI\n\nscripts/loop.sh         driver\n```\n\n## Data flow\n\n```\nsrc/inAnotherBlock.ts\n```\n';
        expect(layoutSrcEntries(layout)).toEqual(['src/extension.ts', 'src/search/query.ts', 'src/test/unit/']);
      });

      it('a CLAUDE.md without the heading, or with no block under it, is refused by name', () => {
        expect(() => layoutSrcEntries('# CLAUDE.md\n\n## Layout and data flow\n\n```\nsrc/extension.ts\n```\n')).toThrow('the heading "## Layout" of CLAUDE.md, a line of its own');
        expect(() => layoutSrcEntries('# CLAUDE.md\n\n## Layout\n\nNo block.\n\n## Data flow\n')).toThrow('a fenced block under "## Layout" of CLAUDE.md');
      });

      it('GOTCHAS.md: the modules are the backticked paths in the brackets, whatever lies between them; a bullet without the brackets is refused by name', () => {
        const bullet = '- `README.md` is held to the code by `src/test/unit/readme.test.ts`: every piece of an error message its\n  Troubleshooting table names must occur in the module that raises or shows it (`src/leetcodeApi.ts`,\n  `src/pickProblem.ts` — extend that list), and more.\n';
        expect(gotchasSources(bullet)).toEqual(['src/leetcodeApi.ts', 'src/pickProblem.ts']);
        // A bracket of one level deeper does not close the list; a backticked word in it is read as a module, and red by its name.
        const nested = bullet.replace('(`src/leetcodeApi.ts`,', '(`src/leetcodeApi.ts` (since P2-1),').replace('— extend that list),', '— extend),');
        expect(gotchasSources(nested)).toEqual(['src/leetcodeApi.ts', 'src/pickProblem.ts']);
        expect(gotchasSources(nested.replace('since P2-1', 'since `P2-1`'))).toEqual(['src/leetcodeApi.ts', 'P2-1', 'src/pickProblem.ts']);
        expect(() => gotchasSources('- `README.md` is held to the code by `src/test/unit/readme.test.ts`: no list here.\n')).toThrow('GOTCHAS.md: in its bullet on the README');
      });
    });
  });

  it('names the error messages of its Troubleshooting table the way the code spells them', () => {
    const pieces = troubleshootingPieces();
    expect(pieces.length).toBeGreaterThan(10);
    for (const piece of pieces) {
      expect(sources.some((source) => source.includes(piece)), piece).toBe(true);
    }
  });

  // A message as its source types it, a row when one of the table's pieces occurs in it — one that stands for a message, as `NOT_A_FAILURE` says (INFRA-36)
  it('gives a row of its Troubleshooting table to every LeetCodeError the sources raise (BACKLOG INFRA-8)', () => {
    const raised = messageSites().filter((site) => site.raised && site.how !== 'Error');
    // A reader that read nothing would read nothing
    expect(raised.length).toBeGreaterThan(0);
    expect(withoutRow(raised, troubleshootingPieces()), 'no row of the Troubleshooting table names a piece of these messages').toEqual([]);
  });

  // BACKLOG INFRA-36. The spec above read `new LeetCodeError(` alone, so a message a command showed of its own — no active editor, a link that is not
  // found —, a plain Error and an information message without a row kept the gate green. The same reader reads them
  it('gives a row of its Troubleshooting table to every message the sources show as an error or a warning (BACKLOG INFRA-36)', () => {
    const pieces = troubleshootingPieces();
    const shown = shownAsErrors(messageSites());
    // An error shown was read. A warning is asked for a row as an error is, and the tree shows none today: that way is held on a source of three calls,
    // through the same reader and the same choice — the information message is left out
    expect(shown.filter((site) => site.how === 'showErrorMessage').length).toBeGreaterThan(0);
    const ways = shownAsErrors(messagesIn('x.ts', ["showErrorMessage('an error')", "deps.showWarningMessage('a warning')", "showInformationMessage('an information')"].join('\n')));
    expect(ways.map(({ line, how }) => [line, how])).toEqual([[1, 'showErrorMessage'], [2, 'showWarningMessage']]);
    expect(withoutRow(shown, pieces), 'no row of the Troubleshooting table names a piece of these messages').toEqual([]);
    // The pieces that name no failure are pieces of the table: a row reworded is red here until the list is
    for (const piece of Object.keys(NOT_A_FAILURE)) {
      expect(pieces, `NOT_A_FAILURE: ${piece}`).toContain(piece);
    }
  });

  // INFRA-36's second decision: a piece of another row stands for a message no longer where it names no failure of its own
  it('counts a piece that names no failure as it may: `Error:` beginning a message shown as an error, the others never (BACKLOG INFRA-36)', () => {
    const pieces = troubleshootingPieces();
    // The pieces of the table a message holds, read before `hasRow` judges them: a message refused below holds the piece refused, and no other
    const piecesOf = (message: string): string[] => [...new Set(pieces.filter((piece) => message.includes(piece)))];
    // `Error: ` begins what a command shows as an error: a message of VS Code's, of the operating system's, of LeetCode's
    expect(hasRow('Error: no document', 'showErrorMessage', pieces)).toBe(true);
    // A warning as much: it is shown as an error is
    expect(hasRow('Error: no document', 'showWarningMessage', pieces)).toBe(true);
    // Anywhere else in a message shown it names no failure, and an error raised with it has no command that put it there
    expect(piecesOf('Could not open the file. Error: no document')).toEqual(['Error:']);
    expect(hasRow('Could not open the file. Error: no document', 'showErrorMessage', pieces)).toBe(false);
    expect(hasRow('Error: in the answer', 'blocked', pieces)).toBe(false);
    // A tail of advice, and what is left of a piece by its placeholders, stand for no message alone
    expect(hasRow('LeetCode kept its answer — the extension may need an update.', 'blocked', pieces)).toBe(false);
    expect(hasRow('The answer has no list in it', 'blocked', pieces)).toBe(false);
    // The name of a request, and a command's title, which a row names to say which command shows its message
    expect(piecesOf('The examples of "two-sum" could not be read')).toEqual(['The examples of']);
    expect(piecesOf("LeetCode's answer about the examples of \"two-sum\" came without metaData.")).toEqual(["LeetCode's answer about the examples of"]);
    expect(piecesOf('LeetCode: Run Examples could not start Python')).toEqual(['LeetCode: Run Examples']);
    expect(hasRow('The examples of "two-sum" could not be read', 'showErrorMessage', pieces)).toBe(false);
    expect(hasRow("LeetCode's answer about the examples of \"two-sum\" came without metaData.", 'blocked', pieces)).toBe(false);
    expect(hasRow('LeetCode: Run Examples could not start Python', 'showErrorMessage', pieces)).toBe(false);
    // Each piece of `NOT_A_FAILURE` on a message of itself alone, text before and after it, shown as an error: refused, and the one piece the message holds.
    // An entry taken out takes its row of this loop with it: the list is the decision's, in INFRA-36's record
    for (const piece of Object.keys(NOT_A_FAILURE)) {
      expect(piecesOf(`Before: ${piece} after.`), piece).toEqual([piece]);
      expect(hasRow(`Before: ${piece} after.`, 'showErrorMessage', pieces), piece).toBe(false);
    }
    // Beside a piece that names a failure each is nothing: the message has its row
    expect(hasRow("LeetCode's answer has an unexpected shape — the extension may need an update.", 'blocked', pieces)).toBe(true);
    expect(hasRow('The examples of "two-sum" cannot be run: the method is not read.', 'showErrorMessage', pieces)).toBe(true);
  });

  // BACKLOG INFRA-36. A plain Error is asked for a row as a LeetCodeError is, and an information message as an error shown; those with none are named in
  // WITHOUT_ROW with why — an error raised for another part of the extension to read, or a success message —, so that a new one is red until it is given a row or named
  it('names in WITHOUT_ROW each plain Error and each information message a source types whole that no row names, and no other (BACKLOG INFRA-36)', () => {
    const typed = messageSites().filter((site) => !site.unreadable && (site.how === 'Error' || site.how === 'showInformationMessage'));
    const without = [...new Set(typed.flatMap((site) => site.messages.filter((message) => !hasRow(message, site.how, troubleshootingPieces()))))].sort();
    // The messages no row names, as their sources type them; a name here that has a row now, or that no source types any more, is red by the same reading
    expect(without, 'messages no row names: give each its row, or name it in WITHOUT_ROW with why').toEqual(Object.keys(WITHOUT_ROW).sort());
  });

  // What the spec cannot read is named by hand, with a piece of the table; the same argument at two sites is one name
  it('names by hand what it cannot read, each with a piece of the table, and no name outlives its argument (BACKLOG INFRA-8, INFRA-36)', () => {
    const unreadable = [...new Set(messageSites().filter((site) => site.unreadable).map(({ argument }) => argument))].sort();
    expect(unreadable, 'messages the spec cannot read: name the row of each in NAMED_BY_HAND').toEqual(Object.keys(NAMED_BY_HAND).sort());
    for (const piece of Object.values(NAMED_BY_HAND)) {
      expect(troubleshootingPieces(), `NAMED_BY_HAND: ${piece}`).toContain(piece);
    }
    // A piece names a failure (INFRA-213): one that names none stands for no message, and `Error:` stands at a site shown as an error or at a plain Error, which a
    // command shows behind the prefix — nowhere else is the way out a row of another kind
    for (const [argument, piece] of Object.entries(NAMED_BY_HAND)) {
      const sites = messageSites().filter((site) => site.unreadable && site.argument === argument);
      expect(!namesNoFailure(piece) || (piece === 'Error:' && sites.length > 0 && sites.every((site) => site.how === 'Error' || SHOWN_AS_ERROR.includes(site.how))),
        `NAMED_BY_HAND: ${argument} names no failure by ${piece}`).toBe(true);
    }
  });

  // BACKLOG INFRA-213 (a). A message was held to a row of any command's: one shown by a module that serves other commands passed by the row of `LeetCode: Run Examples`. A
  // row that names a command is that command's alone; one that names none is every command's
  it('holds a message to a row that names one of its module\'s commands or none, and never to another command\'s alone (BACKLOG INFRA-213)', () => {
    // The table's commands are the manifest's, and each command's is here with a module of the tree: a new command is added with its module
    for (const [file, titles] of Object.entries(COMMANDS_OF)) {
      expect(modules, file).toContain(file);
      for (const title of titles ?? []) {
        expect(commandTitles, `${file}: ${title}`).toContain(title);
      }
    }
    for (const title of commandTitles) {
      expect(Object.values(COMMANDS_OF).flat(), title).toContain(title);
    }
    // Every module that raises or shows a message is in `COMMANDS_OF` or, serving no command of its own, in `SERVES_NONE`: a module new to the tree is classified before a
    // message of it passes, and a name in either that no message of the tree needs is red
    const withMessages = [...new Set(messageSites().map(({ file }) => file))].sort();
    expect(withMessages.filter((file) => COMMANDS_OF[file] === undefined), 'modules that raise or show a message and are in neither table: name their commands in COMMANDS_OF, or name them in SERVES_NONE').toEqual(SERVES_NONE);
    expect(Object.keys(COMMANDS_OF).filter((file) => !withMessages.includes(file))).toEqual(['src/text/languages.ts']);
    // Shown by a module that serves none of the commands its row names: named. By a module of that command's, with a message one of whose rows names none — as the rows
    // of `Error: ` are, beside rows of four commands — and with one no row stands for: nothing
    expect(commandsOfAnotherRow('Run Examples runs a file on disk: save the active file first.', 'showErrorMessage', 'src/debugExamples.ts')).toEqual(['LeetCode: Run Examples']);
    expect(commandsOfAnotherRow('Debug Examples debugs Python alone: the active file is not a Python file.', 'showErrorMessage', 'src/debugExamples.ts')).toEqual([]);
    expect(commandsOfAnotherRow('Error: no document', 'showErrorMessage', 'src/debugExamples.ts')).toEqual([]);
    expect(commandsOfAnotherRow('No row stands for this message', 'showErrorMessage', 'src/debugExamples.ts')).toEqual([]);
    // A module that serves no command of its own is held to any row: the crawler raises `LeetCode has no problem "…"`, whose rows are Show Hints' and Run Examples'
    expect(commandsOfAnotherRow('LeetCode has no problem "two-sum" (1).', 'not-found', 'src/leetcodeCrawler.ts')).toEqual([]);
    // The tree
    const ofAnotherCommand = (message: string, how: string, file: string, line: number): string[] => {
      const commands = commandsOfAnotherRow(message, how, file);
      return commands.length === 0 ? [] : [`${file}:${line} (${how}): ${message} — its rows name ${commands.join(', ')}, none of this module's`];
    };
    expect(messageSites().flatMap(({ file, line, how, messages }) => messages.flatMap((message) => ofAnotherCommand(message, how, file, line)))).toEqual([]);
  });

  // BACKLOG P2-298. The catalogue is written by hand, and README's search text is held to what the search lists over it: so its difficulties
  // are held to LeetCode's for every problem of it that the captured pages of the list hold — eighteen of the nineteen: 1, 2, 8 and the
  // rest up to 170 on the pages of the problems 1 to 100 and 101 to 200, 51 on the first of them, 840 to 842 on that of 801 to 900 —, as
  // `src/test/unit/leetcodeCrawler.network.test.ts` holds its lists. Which they are is stated first, so that a reading that found none
  // could not pass (sorted: the catalogue is in no order of its own), and so is the one problem no page holds
  it("the catalogue's difficulties are LeetCode's own: every problem the captured pages hold has the difficulty they give it (BACKLOG P2-298)", () => {
    const onThePages = catalogue.filter(problem => capturedDifficulties.has(problem.questionId));
    expect(onThePages.map(problem => problem.questionId).sort()).toEqual(
      ['1', '124', '15', '16', '167', '17', '170', '18', '2', '51', '8', '80', '81', '82', '84', '840', '841', '842']);
    for (const problem of onThePages) {
      expect(problem.difficulty, problem.questionId).toBe(capturedDifficulties.get(problem.questionId));
    }
    // 508, Most Frequent Subtree Sum: its difficulty is as known
    expect(catalogue.filter(problem => !capturedDifficulties.has(problem.questionId)).map(problem => problem.questionId)).toEqual(['508']);
  });

  // BACKLOG P2-379. The catalogue's flags of Premium-only are LeetCode's for the same eighteen, held to the captured pages as its difficulties are
  // in the spec above: 170 Premium-only, as the page of the problems 101 to 200 says — the catalogue had it free until that item. Which the pages
  // give Premium-only is stated first, so that the reading is of some and not of none, and so is the one problem no page holds, its flag read nowhere
  it("the catalogue's flags of Premium-only are LeetCode's own: every problem the captured pages hold has the flag they give it (BACKLOG P2-379)", () => {
    const onThePages = catalogue.filter(problem => capturedPaidOnly.has(problem.questionId));
    expect(onThePages.map(problem => problem.questionId).sort()).toEqual(
      ['1', '124', '15', '16', '167', '17', '170', '18', '2', '51', '8', '80', '81', '82', '84', '840', '841', '842']);
    expect(onThePages.filter(problem => capturedPaidOnly.get(problem.questionId)).map(problem => problem.questionId)).toEqual(['170']);
    for (const problem of onThePages) {
      expect(problem.paidOnly, problem.questionId).toBe(capturedPaidOnly.get(problem.questionId));
    }
    // 508 is on no page: its flag is read nowhere
    expect(catalogue.filter(problem => !capturedPaidOnly.has(problem.questionId)).map(problem => problem.questionId)).toEqual(['508']);
  });

  it('names in Search Examples every input it is held to, and for each the problems the search lists first (BACKLOG INFRA-7)', () => {
    const rows = searchExamples();
    // A row added to the table is held to nothing until it is named here
    expect([...rows.keys()].sort()).toEqual(FIRST_LISTED.map(([input]) => input).sort());

    for (const [input, first] of FIRST_LISTED) {
      expect(listedAs(input).slice(0, first.length), `${input}: what the search lists first`).toEqual(first);
      // The README's half of the tie: its row names each of them, each after the one before it
      const row = rows.get(input) ?? '';
      let namedAt = -1;
      for (const id of first) {
        namedAt = row.indexOf(id, namedAt + 1);
        expect(namedAt, `${input}: its row names ${id} after the one before it`).toBeGreaterThan(-1);
      }
    }
  });

  // BACKLOG INFRA-34b (a human's decision of 2026-11-30). The fallback of "number. title" is gone: "number. title" lists the title matches whose
  // number starts with the number and nothing when none does, where it listed every title match. The row says what the search lists for its input and
  // nothing of a fallback — INFRA-34a's sentence went with the fallback —, held to its text here
  it('says of "841. Keys" what the search lists, and nothing of a fallback (BACKLOG INFRA-34b)', () => {
    expect(searchExamples().get('841. Keys')).toBe('The problems whose title contains "Keys" and whose number starts with 841 — 0841, Keys and Rooms');
    // Which is the search's: 0841 alone for the row's input, and nothing for a number that is not 841's
    expect(listedAs('841. Keys')).toEqual(['0841']);
    expect(listedAs('7. Keys')).toEqual([]);
    expect(listedAs('41. Keys')).toEqual([]);
  });

  it('shows 8 finding 8, 80, 81 and 82 first, in its features row and in Quick Start (BACKLOG INFRA-7)', () => {
    // `(e.g., "8" → 8, 80, 81, 82, ...)` and "By number prefix: `8` (8, 80, 81, 82, ..., the lowest numbers first)"
    const shown = [...readme.matchAll(/"8" → (\d+(?:, \d+)*)|`8` \((\d+(?:, \d+)*)/g)].map(match => match[1] ?? match[2]);
    expect(shown.length).toBe(2);

    const first = searchProblemList(catalogue, '8', SEARCH_LIMIT).map(problem => problem.questionId);
    // However many numbers a place shows, they are the search's first ones
    for (const numbers of shown) {
      const shownNumbers = numbers.split(', ');
      expect(shownNumbers, `${shownNumbers.length} numbers shown`).toEqual(first.slice(0, shownNumbers.length));
    }
  });

  // BACKLOG P2-399 (a human's decision of 2026-12-03). The search finds a title by its words whatever whitespace separates them, and VS Code's own
  // list then shows only the lines that match what was typed, spaces among them, so that — of a search without a difficulty prefix, whose rows
  // stay whatever is typed — two spaces between the words, or a space where the title has none, leave the list empty [executed 2026-12-03, macOS
  // arm64, VS Code 1.149.0 and 1.74.0: three specs of src/test/suite/pickProblem.test.ts, on `two  sum`, `n queens` and `str str`; README names
  // the first two]. Which lines VS Code hides cannot be asked here: the paragraph is held to saying so, to the prefix's exempting a search, its
  // examples to being ones measured — pinned by hand, as "841. Keys"'s were until INFRA-39 read them from the suite's table, and are no
  // more since INFRA-34b sent that row's sentence with the fallback: another is measured before it is written —, and to the search's
  // finding what it says of each
  it('says that two spaces, or a space where the title has none, show nothing, naming the inputs measured on VS Code\'s own list (BACKLOG P2-399)', () => {
    // Read as a reader sees it: a line break inside a paragraph is a space
    const flat = readme.replace(/(?<!\n)\n(?!\n)/g, ' ');
    const start = flat.indexOf('Two spaces between the words, or a space where the title has none, show nothing');
    expect(start, 'the sentence of BACKLOG P2-399').toBeGreaterThan(-1);
    const end = flat.indexOf('. ', start);
    expect(end, 'the sentence ends').toBeGreaterThan(start);
    const sentence = flat.slice(start, end);

    // Of a search without a difficulty prefix alone: the rows of one typed with it stay listed whatever is typed (BACKLOG P1-3)
    const leadIn = flat.slice(flat.lastIndexOf('\n\n', start), start);
    expect(leadIn, 'the paragraph says the sentence is of a search without a difficulty prefix').toContain('for a search without `e:`, `m:` or `h:`');

    const typed = [...sentence.matchAll(/`([^`]+)`/g)].map((match) => match[1]);
    expect(typed, 'the inputs the sentence says show nothing: the ones measured').toEqual(['two  sum', 'n queens']);

    // What it says each finds is the search's: problems for the first, and for the other the problem named beside it
    expect(listedAs('two  sum').length, '`two  sum`: the search finds problems').toBeGreaterThan(0);
    expect(searchProblemList(catalogue, 'n queens', SEARCH_LIMIT).map((problem) => problem.title), '`n queens`: what the search lists').toEqual(['N-Queens']);
    expect(sentence, '`n queens`: the sentence names what it finds').toContain('`n queens` (N-Queens)');
  });

  // BACKLOG P2-410 (a human's decision of 2026-12-04). Once text is typed, in a search without a difficulty prefix, VS Code lists the rows that match
  // in an order of its own — by its match score, which is not always another order than the one set —, and the rows the command sets, with the
  // favourites first and each part lowest number first, are not what the list shows then [executed 2026-12-03, macOS arm64, VS Code 1.149.0 and
  // 1.74.0; one spec reads it on VS Code's own list: src/test/suite/pickProblem.test.ts]. `sortByLabel` is a proposed API a published extension
  // cannot declare, so the command leaves the order under text typed to VS Code, and README says so: in "Search Examples", of every search; in
  // "Favourites", of the favourites; in the features row. The decision's letter is "the favourites first only while nothing is typed", and README
  // says no more: of the order under a difficulty prefix — as set where no line matches, read once on both versions — it says nothing yet (the
  // item P2-410's record names). The sentences are held here to their text, and what they say of the command to its code — the search's order is
  // the rows the command sets, with the favourites first; before anything is typed they are the favourites, in the order they were starred; and
  // the command asks VS Code for no order of its own, for under one asked for and kept, the sentences would be false
  it('says that under text typed, in a search without a difficulty prefix, VS Code lists the rows that match in an order of its own — lowest number first and the favourites first being what the search lists, not what the list shows (BACKLOG P2-410)', async () => {
    // What README says of it, where: each sentence whole, so that the order is not promised without its condition
    const sentences = {
      everySearch: [
        "The list shows at most 10 problems, lowest number first: that is the search's order.",
        'Of those, VS Code shows only the lines that match what you typed, and lists them in an order of its own, by its match score:',
      ],
      favourites: [
        '**In a search**, the favourites among the problems found come first, each part lowest number first — that is the order the extension sets its rows in.',
        'In a search without `e:`, `m:` or `h:` at its start, under text you have typed, the order is VS Code\'s own (see "Search Examples"): the favourites are among the rows that match, and need not come first.',
        'They lead the list while nothing is typed.',
      ],
      feature: 'the favourites are listed before you type, and come first among the problems a search finds — though under text you have typed, in a search without `e:`, `m:` or `h:`, the order of the list is VS Code\'s own',
    };
    // Read as a reader sees it: a line break inside a paragraph, and the indent of a wrapped line, are one space
    const flat = readme.replace(/\s+/g, ' ');
    const from = flat.indexOf('### Search Examples');
    const to = flat.indexOf('### Favourites');
    const end = flat.indexOf('### Daily Challenge');
    expect(from, '"Search Examples", then "Favourites", then "Daily Challenge" in README.md').toBeGreaterThan(-1);
    expect(to).toBeGreaterThan(from);
    expect(end).toBeGreaterThan(to);
    for (const sentence of sentences.everySearch) {
      expect(flat.slice(from, to), '"Search Examples": the order under text typed').toContain(sentence);
    }
    for (const sentence of sentences.favourites) {
      expect(flat.slice(to, end), '"Favourites": the order under text typed').toContain(sentence);
    }
    expect(table('| Feature | Description |').find((line) => line.includes('**Favourites**')) ?? '', 'the features row "Favourites"').toContain(sentences.feature);

    // What the sentences say of the command is the code's. A list of the spec's own that keeps the name of each property the command sets on it
    const set: string[] = [];
    const list = new Proxy(specList(), {
      set(target, property, value) {
        set.push(String(property));
        return Reflect.set(target, property, value);
      },
    });
    const label = (problem: ListedProblem): string => `${problem.questionId.padStart(4, '0')}. ${problem.title}`;
    const of = (slug: string): ListedProblem => {
      const problem = catalogue.find((entry) => entry.titleSlug === slug);
      expect(problem, `the catalogue holds the problem ${slug}`).toBeDefined();
      return problem as ListedProblem;
    };
    // Starred with the higher number first: an order the search does not list them in, as is read below
    const starred = [of('18-4sum'), of('1-two-sum')];
    const slugs = new Set(starred.map((problem) => problem.titleSlug));
    const store = {
      kept: starred as unknown,
      get<T>(key: string): T | undefined {
        return key === FAVOURITES_STORE_KEY ? store.kept as T : undefined;
      },
      async update(): Promise<void> {
        throw new Error('no star is clicked here');
      },
    };
    const crawler: PickCrawler = {
      searchProblems: (query, limit) => Promise.resolve(searchProblemList(catalogue, query, limit ?? 0)),
      fetchProblem: async () => { throw new Error('a problem was picked: none is picked here'); },
    };
    vi.useFakeTimers();
    try {
      const run = pickProblem(crawler, { createQuickPick: () => list, favourites: store });
      // "Before you type ... the list shows your favourites, in the order you starred them"
      expect(list.items.map((row) => row.label), 'before anything is typed').toEqual(starred.map(label));
      // A search: "that is the search's order" — the search's rows, lowest number first, "the favourites among the problems found come first, each part
      // lowest number first"
      list.type('sum');
      await vi.advanceTimersByTimeAsync(1000);
      const found = searchProblemList(catalogue, 'sum', SEARCH_LIMIT);
      const place = (problem: ListedProblem): number => found.findIndex((entry) => entry.titleSlug === problem.titleSlug);
      expect(found.length, 'the search finds more than the favourites').toBeGreaterThan(starred.length);
      expect(place(starred[1]), 'the search lists the problem starred second first: not the order starred').toBeLessThan(place(starred[0]));
      expect(list.items.map((row) => row.label), "a search's rows").toEqual([
        ...found.filter((problem) => slugs.has(problem.titleSlug)),
        ...found.filter((problem) => !slugs.has(problem.titleSlug)),
      ].map(label));
      // And the command asked VS Code for no order of its own — `sortByLabel` is one, and others may come. That the names are the command's, read
      // on this list: the rows went to it by name
      expect(set, 'the properties the command sets on the list').toContain('items');
      expect(set.filter((name) => /sort/i.test(name)), 'the properties set on the list that order its rows').toEqual([]);
      list.escape();
      await run;
    } finally {
      vi.useRealTimers();
    }
  });

  // BACKLOG INFRA-35. A number is read from the README, and the code is held to it: another number in the README alone is red, and so is
  // another in the code alone. "About 42 requests" is not read: it follows LeetCode's count, which the README does not state.
  describe('states numbers of the search that are the code\'s (BACKLOG INFRA-35)', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    // Each spec is its reader's, and no other's (INFRA-71): a reader is its phrasing and the spec that holds the code to it, one thing in
    // READERS, and the spec reads through its own reader — the loop does not read for it, or an emptied body would count as a spec. The
    // specs run in the table's order, and before the catch-all of INFRA-41, which takes a number as read from what they read here — and
    // runs the body of one the runner has not run by then, wherever in the file it is declared (INFRA-115).
    for (const reader of Object.values(READERS)) {
      it(reader.title, () => specOf(reader));
    }

    it('shows in its diagram the problems the search lists first for what it says was typed', () => {
      // The first box of "How It Works" — `"8"` on the line under "User Input" —, and under the search of the second box, the problem list's:
      // `8, 80, 81...`, read as the first text of its line — so nothing is written under the first box on that line (the boxes: the spec
      // after this describe)
      const typed = /User Input[^\n]*\n│\s+"(\d+)"/.exec(readme)?.[1] ?? '';
      const shown = /problem list:[^\n]*\n\s+(\d+(?:, \d+)*)\.\.\./.exec(readme)?.[1] ?? '';
      expect(typed, 'what the diagram says was typed').not.toBe('');
      expect(shown, 'what the diagram says the search lists').not.toBe('');

      const first = searchProblemList(catalogue, typed, SEARCH_LIMIT).map((problem) => problem.questionId);
      // However many numbers the diagram shows, they are the search's first ones
      expect(shown.split(', ')).toEqual(first.slice(0, shown.split(', ').length));
    });
  });

  // BACKLOG INFRA-41. Each reader knows one phrasing, so the README could state one of its numbers otherwise and the gate stayed green:
  // "waits 300 ms" in a sentence of its own; "2 minutes" for the download of the problem list, four places since P2-98. So every number the
  // README states with one of their units is listed, and each is read by a reader — what a reader's spec read in the run (INFRA-71) — or
  // named as no code's. A number with a unit the list does not have — "10 results", "42 requests" — or with none is the next phrasing:
  // nothing here reads it. Until INFRA-70 the list had no `seconds`, and it read a unit in its plural alone, after whitespace alone.
  describe('states no number with a unit of the search\'s numbers that no reader reads (BACKLOG INFRA-41)', () => {
    // The units the readers know a number in, each in every form the README could state it in (INFRA-70): plural or singular — "hours",
    // "1 hour" —, abbreviated — "hr", "5 min", "3 secs" —; behind a hyphen — "24-hour" — or an entity — "300&nbsp;ms" —. One stated with
    // them is read by a reader, or named in the catch-all as no code's
    const UNITS = 'ms|milliseconds?|s|secs?|seconds?|problems?|minutes?|mins?|hours?|hrs?';

    /**
     * A number and its unit: the digits and the unit — of `UNITS` —, with nothing, whitespace, a hyphen or an entity between them, in any
     * case. A rate's unit is read too (INFRA-117): behind a slash, after a word — "42 requests/second" — or after none — "42/s" —, and
     * after "per" — "5 per second".
     */
    const statedWithUnit = (): RegExp => new RegExp(`\\d+(?:\\.\\d+)?(?:\\s|&nbsp;|-)*(?:[A-Za-z]*\\s*/\\s*|per\\s+)?(?:${UNITS})\\b`, 'gi');

    it('reads a unit in its singular, abbreviated and hyphenated forms, behind an entity, and as a rate\'s: behind a slash or after "per" (INFRA-70, INFRA-117)', () => {
      // A sentence, and what the list reads in it: each number with its unit as written. A number it takes for one with a unit and is not
      // — a year, "the 2000s" — is flagged like any other in the spec below; this README holds none, and one it held would be named there
      const rows: [sentence: string, read: string[]][] = [
        ['keeps it for 1 hour', ['1 hour']],
        ['waits 5 min', ['5 min']],
        ['a 24-hour download', ['24-hour']],
        ['given 300&nbsp;ms', ['300&nbsp;ms']],
        ['1 second, 3 secs, 2 hrs, one problem', ['1 second', '3 secs', '2 hrs']],
        // Since INFRA-117. A rate — its unit behind a slash, after a word or after none, or after "per" — is a number with a unit too; a number
        // that is followed by no unit is read as none, whatever lies between
        ['about 42 requests/second', ['42 requests/second']],
        ['about 42 requests / second', ['42 requests / second']],
        ['about 42/s', ['42/s']],
        ['asked 5 per second', ['5 per second']],
        ['42 requests in all', []],
        ['in the 2000s', ['2000s']],
        ['that many seconds, twice at most', []],
      ];
      for (const [sentence, read] of rows) {
        expect([...sentence.matchAll(statedWithUnit())].map((match) => match[0]), sentence).toEqual(read);
      }
    });

    /**
     * Every test under `tasks` of the runner, of a suite and of a suite's suite. Asked of the file at run time — `task.file` of the test
     * that runs —, it sees a spec declared anywhere in the file, in a suite after this one included (INFRA-115).
     */
    function testsUnder(tasks: RunnerTask[]): RunnerTestCase[] {
      return tasks.flatMap((task) => (task.type === 'test' ? [task] : testsUnder(task.tasks)));
    }
    /** Whether the runner has finished `spec`: its result says `pass` or `fail` then, and nothing while it waits or is skipped. */
    const ran = (spec: RunnerTestCase): boolean => spec.result?.state === 'pass' || spec.result?.state === 'fail';
    /** The catch-all, as its `it` runs it; the spec after it runs it again, with none of their specs run before it (INFRA-115). */
    const catchAll = async ({ task }: TestContext): Promise<void> => {
      const stated = statedWithUnit();
      // What is no code's: each names the place the README states its number in — a pattern with the `g` flag, as `matchAll` reads them —.
      // A name whose place is gone is red below, and so is a number it should have named: it is then read by no reader. A number the list
      // takes for one with a unit and is not — a year, "the 2000s" — is flagged like any other, and would be named here, as "5 seconds" is
      const NO_CODE: Record<string, RegExp> = {
        'the time a problem takes by hand, a guess in "Why This Extension?"': /\*\*Time: \d+-\d+ minutes per problem\*\*/g,
        'the time the extension takes, a guess in "After (With This Extension)"': /\*\*Time: \d+ seconds\*\*/g,
      };
      // A reader whose spec has not read in this run (INFRA-115). In the file's order each runs before this spec; alone — by its title,
      // under `.only` —, before them in a shuffle, or declared after it, one has not, and every number was red with "not run before this
      // spec". So the file is asked for the reader's spec: one it does not declare is red here, by its reader — deleted, or never
      // registered —; one declared that the runner has not run has its body run here, as its `it` was given; one that ran and read nothing
      // is left to the message below
      for (const [of, reader] of Object.entries(READERS)) {
        if (reader.read !== undefined) continue;
        const spec = testsUnder(task.file.tasks).find((candidate) => candidate.name === reader.title);
        expect.soft(spec, `no spec of this file is titled "${reader.title}": the reader ${of} has none — deleted, or never registered`).toBeDefined();
        if (spec === undefined || ran(spec)) continue;
        try {
          await specOf(reader);
        } finally {
          // As the `afterEach` of their suite does after each of them: a body leaves the clock and the timers faked
          vi.useRealTimers();
        }
      }

      // What the readers' specs read in this run, and nothing else (INFRA-71): a reader whose spec is deleted, or emptied, is not among it
      const read = Object.values(READERS).flatMap((reader) => reader.read ?? []);
      const named = Object.entries(NO_CODE).map(([of, pattern]) => {
        expect(readme, `named as no code's — ${of} —, and stated nowhere in README.md`).toMatch(pattern);
        return [...readme.matchAll(pattern)];
      });
      /** Whether `hit` lies inside a match of `among`. */
      const inside = (hit: RegExpMatchArray, among: RegExpMatchArray[]): boolean =>
        among.some((match) => (match.index ?? 0) <= (hit.index ?? 0) && (hit.index ?? 0) + hit[0].length <= (match.index ?? 0) + match[0].length);

      const hits = [...readme.matchAll(stated)];
      // The list finds what the phrasings find — a phrasing's match holds a number it sees —, from the readers whose specs read and from the
      // others alike: a list that saw nothing would pass for that
      for (const [of, reader] of Object.entries(READERS)) {
        for (const match of [...readme.matchAll(reader.pattern)]) {
          // An `unlisted` phrasing states its number with no unit, in words, or with a unit the list does not have: the list, which reads digits with a unit, sees none in it by design
          expect.soft(reader.unlisted === true || hits.some((hit) => inside(hit, [match])), `the list sees no number in "${match[0]}", which the reader ${of} reads`).toBe(true);
        }
      }

      const lines = readme.split('\n');
      /** Whether a line starts a block — a list item, a table row, an HTML tag, a fence — or holds no text: a sentence lies between two such lines. */
      const bounds = (text: string): boolean => text.trim() === '' || /^ *(?:[-*+] |\d+\. |\||<|```)/.test(text);
      /**
       * The sentence the character at `at` of the README lies in, as one line: inside the block of its line `line` — from the line that
       * bounds the block above it to the line before the one that bounds it below —, from the sentence end before it to the one after
       * it: a full stop, `!` or `?` and a space. The README wraps a sentence over lines, so its line alone can show a piece of it.
       */
      const sentenceAt = (at: number, line: number): string => {
        let first = line - 1;
        while (first > 0 && !bounds(lines[first])) first -= 1;
        let last = line;
        while (last < lines.length && !bounds(lines[last])) last += 1;
        const block = lines.slice(first, last).join('\n');
        const inBlock = at - lines.slice(0, first).join('\n').length - (first > 0 ? 1 : 0);
        const stops = [...block.matchAll(/[.!?]\s/g)].map((stop) => (stop.index ?? 0) + 2);
        return block.slice(stops.filter((stop) => stop <= inBlock).pop() ?? 0, stops.find((stop) => stop > inBlock) ?? block.length).replace(/\s+/g, ' ').trim();
      };

      for (const hit of hits) {
        const line = readme.slice(0, hit.index).split('\n').length;
        // The readers whose phrasing covers this number and whose spec read nothing in this run: a reader left without its spec, or whose
        // spec is emptied or fails before it reads — one not run before this spec was run above
        const unread = Object.entries(READERS)
          .filter(([, reader]) => reader.read === undefined && inside(hit, [...readme.matchAll(reader.pattern)]))
          .map(([of]) => of);
        expect.soft(inside(hit, read) || named.some((matches) => inside(hit, matches)),
          `README.md:${line} states "${hit[0]}" in "${sentenceAt(hit.index ?? 0, line)}" — a number with a unit of the search's numbers, and no reader reads it. `
          + (unread.length > 0
            ? `The reader ${unread.join(', ')} reads this phrasing, but its spec read nothing in this run: deleted, emptied, or failed before it read.`
            : 'Give it a reader that holds the code to it — a phrasing and a spec in READERS, as the download of the problem list has —, or name it in NO_CODE of this spec as no code\'s.'))
          .toBe(true);
      }
    };
    it('every number the README states with one of their units is read by a reader, or is named here as no code\'s', catchAll);

    it('is green with none of their specs run before it: it runs the body of each itself (INFRA-115)', async (context) => {
      // The catch-all as the runner runs it alone — by its title, under `.only` —, or before the specs of the readers in a shuffle: every
      // reader as before its spec read, and each of their specs as the runner holds one it has not run — those that have run; one still
      // running, where the tests of a file run together, is left alone. Both are put back after
      const titles = Object.values(READERS).map((reader) => reader.title);
      const specs = testsUnder(context.task.file.tasks).filter((spec) => titles.includes(spec.name) && ran(spec));
      const results = specs.map((spec) => spec.result);
      const read = Object.values(READERS).map((reader) => reader.read);
      specs.forEach((spec) => { spec.result = undefined; });
      Object.values(READERS).forEach((reader) => { delete reader.read; });
      try {
        await catchAll(context);
      } finally {
        specs.forEach((spec, at) => { spec.result = results[at]; });
        Object.values(READERS).forEach((reader, at) => { reader.read = read[at]; });
      }
    });
  });

  // BACKLOG INFRA-42. What the README's text says: every search runs over the problem list the extension keeps, which is downloaded once a
  // day, and asks LeetCode for nothing ("Fast & Cached"; step 2 under the diagram); LeetCode is asked for the problem picked (step 3); the
  // starter code is the one of the language `leetcode.language` chooses — the file's language by default, Python3 otherwise (Settings). The
  // first and the last are held to the code here, each way; the second — that a problem is asked of LeetCode — every spec of a fetch is.
  it('draws in its diagram what its text says of a search, of the problem picked and of the starter code (BACKLOG INFRA-42, INFRA-44)', async () => {
    const boxes = diagramBoxes();
    // The stages from left to right: what is typed, the search — over a list of the extension's own, before LeetCode's box —, LeetCode, the file
    expect(boxes.map((box) => box.title)).toEqual(['User Input', 'Problem List', 'LeetCode API', 'Format & Insert']);
    const [, list, leetCode, inserted] = boxes.map((box) => box.text);

    // A search runs over the problem list the extension keeps, and asks LeetCode for nothing: the matches are written under the list's box,
    // right after its search (their values are INFRA-35's spec's, above)
    expect(list).toMatch(/Search in the problem list: \d+(?:, \d+)*\.\.\./);
    expect(list).toContain('No search asks LeetCode; the list is downloaded once a day');
    // And so it is: two searches over the kept list, one request — the list's
    const transport = vi.fn<Transport>(catalogueList);
    const crawler = new LeetCodeCrawler({ transport });
    await crawler.searchProblems('8');
    await crawler.searchProblems('Keys');
    expect(transport, 'requests for two searches over the kept list').toHaveBeenCalledTimes(1);

    // The problem picked is what LeetCode is asked for: written under LeetCode's box
    expect(leetCode).toContain('Fetch the problem picked: description and starter code');

    // The starter is in the language the setting `leetcode.language` chooses: the file's language by default, Python3 otherwise. The last
    // line under the last box says what the default does (BACKLOG INFRA-44, a human's decision of 2026-11-30) — in parentheses, wrapped
    // over the lines it needs at the column of that box's text, as every sentence under a box is. A setting package.json contributes, whose
    // default leaves the language to the file's — Python3 for the `.py` file of Quick Start, Java for a `.java` file — and is Python3
    // otherwise: for a file in none of the languages the extension writes in, and without an editor (`problemLanguage`,
    // src/text/languages.ts)
    expect(inserted).toContain('in the language leetcode.language chooses (the file\'s language by default, Python3 otherwise)');
    const language = manifest.contributes.configuration?.properties['leetcode.language'] as { default?: unknown } | undefined;
    expect(language, '`leetcode.language`, as package.json contributes it').toBeDefined();
    const atDefault = (editorLanguage: string | undefined): string => {
      const chosen = problemLanguage(language?.default, editorLanguage);
      return 'language' in chosen ? chosen.language.slug : chosen.unsupported;
    };
    expect(atDefault('python'), 'the language the setting\'s default chooses for a Python file').toBe('python3');
    expect(atDefault('java'), 'the language the setting\'s default chooses for a Java file: the file\'s language by default').toBe('java');
    const ofNoLanguage = 'the language the setting\'s default chooses for a file in none of the languages the extension writes in';
    expect(atDefault('plaintext'), `${ofNoLanguage}: Python3 otherwise`).toBe('python3');
    expect(atDefault(undefined), 'the language the setting\'s default chooses without an editor: Python3 otherwise').toBe('python3');
  });

  // BACKLOG P2-76. Up to it the marketplace's description, the README's opening sentence and the rows "Clean Docstrings" and "Starter Code"
  // named Python3 alone, as if the extension wrote no other language. A human's decision (2026-11-30): both texts name every language — the
  // file's by default, Python3 otherwise, or the one `leetcode.language` names —, and the two rows say another language comes with the setting.
  it('names in the marketplace description and in its opening every language the extension writes, and how one is chosen (BACKLOG P2-76)', () => {
    const opening = readme.split('\n').find((line) => line.startsWith('A powerful Cursor/VS Code extension')) ?? '';
    expect(opening, 'the README\'s opening sentence').not.toBe('');
    for (const [name, text] of [['package.json\'s description', manifest.description], ['the README\'s opening', opening]]) {
      // As many languages as the extension writes in (src/text/languages.ts), and how the one written is chosen
      expect(text, name).toContain(`in ${LANGUAGES.length} of the languages LeetCode offers`);
      expect(text, name).toContain('the language of your file by default, Python3 otherwise, or the one the setting');
      expect(text, name).toMatch(/the setting `?leetcode\.language`? names/);
      expect(text, name).not.toMatch(/default Python3|Python3 starter code/);
    }
    // And so the default chooses: the file's language, Python3 for a file in none of them and without an editor
    const language = manifest.contributes.configuration?.properties['leetcode.language'] as { default?: unknown } | undefined;
    const atDefault = (editorLanguage: string | undefined): string => {
      const chosen = problemLanguage(language?.default, editorLanguage);
      return 'language' in chosen ? chosen.language.slug : chosen.unsupported;
    };
    expect([atDefault('go'), atDefault('plaintext'), atDefault(undefined)]).toEqual(['golang', 'python3', 'python3']);

    const features = table('| Feature | Description |');
    for (const title of ['Clean Docstrings', 'Starter Code']) {
      const row = features.find((line) => line.includes(`**${title}**`));
      expect(row, `the features row "${title}"`).toBeDefined();
      expect(row, title).toContain('the setting `leetcode.language`');
    }
  });

  // BACKLOG INFRA-69. The section "Daily Challenge" ended its sentence "so a Python docstring with Python3's starter code by default" — the
  // reading the diagram gave until INFRA-44 —, as if a `.java` file got Python at the default. A human's decision (2026-12-02): the sentence
  // says what the default does, in INFRA-44's words
  it('says in "Daily Challenge" what the default chooses — the language of the file, Python3 otherwise — and so today\'s challenge is written in it (BACKLOG INFRA-69)', async () => {
    // Read as one line, wherever the paragraph is wrapped
    const section = readme.slice(readme.indexOf('### Daily Challenge'), readme.indexOf('### New Problem File')).replace(/\n/g, ' ');
    expect(section.length).toBeGreaterThan(0);
    expect(section).toContain('the setting `leetcode.language` and that file choose (see "Settings"), so, by default, a docstring or comments in the language of the file, with its starter code; Python3 otherwise');

    // And so today's challenge is written, in the pieces the daily command uses: the command (src/daily.ts) asks the crawler for the
    // language that `problemLanguage` chose for the setting's default and the active file's language — that choice is the extension
    // suite's (src/test/suite/daily.test.ts) — and that is the one the challenge is asked for in here, written as that language writes
    // it: a block comment above Java's starter for a `.java` file, a docstring above Python3's for a file in none of the languages
    // the extension writes in. One request answers the lookup, one the problem: no network
    const language = manifest.contributes.configuration?.properties['leetcode.language'] as { default?: unknown } | undefined;
    const crawler = new LeetCodeCrawler({
      transport: async (query) => ({ data: query.includes('activeDailyCodingChallengeQuestion')
        ? { activeDailyCodingChallengeQuestion: { question: { questionId: '1', title: 'Two Sum', titleSlug: 'two-sum' } } }
        : { question: twoSumQuestion } }),
    });
    const dailyInto = async (editorLanguage: string): Promise<string | undefined> => {
      const chosen = problemLanguage(language?.default, editorLanguage);
      return 'language' in chosen ? lines(formatProblemContent(await crawler.fetchDailyProblem(chosen.language.slug))) : undefined;
    };
    expect(await dailyInto('java')).toMatch(/^\/\*\nTwo Sum\n[\s\S]*\n\*\/\n\nclass Solution \{\n/);
    expect(await dailyInto('plaintext')).toMatch(/^r"""\nTwo Sum\n[\s\S]*\n"""\n\nclass Solution:\n/);
  });

  it('shows as its demo the text the extension inserts for Two Sum', async () => {
    // One request, answered with the fixture: no network. A transport resolves with the response body.
    const crawler = new LeetCodeCrawler({ transport: async () => ({ data: { question: twoSumQuestion } }) });
    const inserted = lines(formatProblemContent(await crawler.fetchProblem(1, 'Two Sum', 'two-sum')));

    expect(pythonBlock(0)).toBe(inserted);
  });

  // BACKLOG P2-75. Since P1-1d a problem is written in the comments of another language too, and the demo showed Python3's alone: a reader
  // could not see what a Java file gets. The block is the same fetch of Two Sum in Java, from the starter fixtures.ts keeps for it
  it('shows as its java block the text the extension inserts for Two Sum in Java (BACKLOG P2-75)', async () => {
    const crawler = new LeetCodeCrawler({ transport: async () => ({ data: { question: twoSumQuestion } }) });
    const inserted = lines(formatProblemContent(await crawler.fetchProblem(1, 'Two Sum', 'two-sum', 'java')));

    expect(inserted, 'the description in a block comment, above the Java starter').toMatch(/^\/\*\nTwo Sum\n[\s\S]*\n\*\/\n\nclass Solution \{\n/);
    expect(fencedBlock('java', 0)).toBe(inserted);
  });

  // BACKLOG P2-77, P2-67. Since P1-1d a problem is written in the comments of another language too, and since P2-67 the link commands read
  // the `URL:` line from each of them (`problemUrl`), where `docstringUrl` reads a Python docstring alone: a file written in another
  // language's comments gives its own address, as a Python file does. Up to P2-67 it gave none, and the commands fell back on the problem
  // fetched last. The section "Problem Link" says the first and what the fallback gives in the cases that remain
  it('says in "Problem Link" that a file written in another language\'s comments gives its own address, and what the fallback gives (BACKLOG P2-77, P2-67)', async () => {
    const crawler = new LeetCodeCrawler({ transport: async () => ({ data: { question: twoSumQuestion } }) });
    const python = formatProblemContent(await crawler.fetchProblem(1, 'Two Sum', 'two-sum'));
    const java = formatProblemContent(await crawler.fetchProblem(1, 'Two Sum', 'two-sum', 'java'));
    expect(problemUrl(python), 'the address of the Python file').toBe('https://leetcode.com/problems/two-sum/');
    expect(problemUrl(java), 'the address of the Java file, with the same header').toBe('https://leetcode.com/problems/two-sum/');
    expect(docstringUrl(java), 'from the docstring alone').toBeUndefined();

    // Read as one line, wherever the paragraph is wrapped
    const section = readme.slice(readme.indexOf('### Problem Link'), readme.indexOf('### Show Hints')).replace(/\n/g, ' ');
    expect(section.length).toBeGreaterThan(0);
    // The cases as the sentence lists them. The sentence is matched before anything is asked of what it lists: a pattern that
    // matches nothing gave no text, and nothing was absent from that (found by a mutant of BACKLOG P2-290, on the spec after this one)
    const cases = /When the active file gives none — (.*?) —, the address is/.exec(section)?.[1];
    expect(cases, 'the cases where the active file gives no address').toBe('`leetcode.showHeader` is off, another file is active, no file is open');
    expect(section).toContain('a Python docstring, or the comments of another language');
    expect(section).toContain("the file's own problem only when it was the last one fetched, otherwise another one's");
  });

  // BACKLOG P2-290, P2-67. Since P1-1d a problem is written in the comments of another language too. The hints command found its problem
  // as the link commands did up to P2-67 — the `URL:` line of a Python docstring alone (`docstringUrl`) —, so in a file written in another
  // language's comments it fell back on the problem fetched last: the hints of another problem, when another was fetched since. Since
  // P2-290 it reads `problemUrl`, as they do since P2-67. The section "Show Hints" and its row of Troubleshooting say what is read, as
  // "Problem Link" does; the command itself is held to the file here, by what it asks LeetCode for
  it('says in "Show Hints" that a file written in another language\'s comments names its own problem, whose hints the command asks for (BACKLOG P2-290, P2-67)', async () => {
    const crawler = new LeetCodeCrawler({ transport: async () => ({ data: { question: twoSumQuestion } }) });
    const python = formatProblemContent(await crawler.fetchProblem(1, 'Two Sum', 'two-sum'));
    const java = formatProblemContent(await crawler.fetchProblem(1, 'Two Sum', 'two-sum', 'java'));
    expect(problemUrl(java), 'the address of the Java file, with the same header').toBe('https://leetcode.com/problems/two-sum/');
    expect(docstringUrl(java), 'from the docstring alone').toBeUndefined();

    // The crawler remembers another problem than the file's — Pascal's Triangle, by its address on the problem fetched above —, so that
    // the file is shown to come first: what the command asks LeetCode for is the file's problem with the Python file and with the Java
    // one, and the remembered one where the file names none. A problem LeetCode lists no hints for ends the run with a message and no
    // list, so the command resolves here without one
    const remembered = { ...await crawler.fetchProblem(1, 'Two Sum', 'two-sum'), url: 'https://leetcode.com/problems/pascals-triangle/' };
    for (const [file, text, slug] of [
      ['Python', python, 'two-sum'],
      ['Java', java, 'two-sum'],
      ['no problem', 'x = 1\n', 'pascals-triangle'],
    ] as const) {
      const asked: string[] = [];
      const shown: string[] = [];
      await showHints({ lastFetchedProblem: () => remembered, fetchHints: async (askedFor) => { asked.push(askedFor); return []; } }, {
        activeEditor: () => ({ document: { getText: () => text } }),
        withProgress: (task) => task(),
        showErrorMessage: (message) => { shown.push(message); },
        showInformationMessage: (message) => { shown.push(message); },
      });
      expect(asked, `the ${file} file: the problem asked for`).toEqual([slug]);
      expect(shown, `the ${file} file: what was shown`).toEqual([`No hints to show: LeetCode lists none for the problem "${slug}".`]);
    }

    // Read as one line, wherever the paragraph is wrapped
    const section = readme.slice(readme.indexOf('### Show Hints'), readme.indexOf('### Run Examples')).replace(/\n/g, ' ');
    expect(section.length).toBeGreaterThan(0);
    expect(section).toContain('a Python docstring, or the comments of another language');
    expect(section).not.toContain('a docstring that stands under imports is not read');
    // The cases as the sentence lists them. The sentence is matched before anything is asked of what it lists: a pattern that
    // matches nothing gave no text, and nothing was absent from that (the mutant of BACKLOG P2-290's record, B)
    const cases = /When the active file names none — (.*?) —, the problem is/.exec(section)?.[1];
    expect(cases, 'the cases where the active file names no problem').toBe('`leetcode.showHeader` is off, another file is active, no file is open');
    expect(section).toContain('the problem is the one the extension fetched last since VS Code loaded it');
    const row = table('| The message contains').find((line) => line.includes('`No problem found to show hints for`'));
    expect(row, 'the Troubleshooting row of the message').toBeDefined();
    expect(row).toContain('no open file starts with the comments of a problem with its `URL:` line');
    expect(row).toContain('or open a file that starts with such comments');
    expect(row).not.toContain('docstring');
  });

  // BACKLOG P2-381, a human's decision — the integrator's, at the user's request —, as P2-110's for the examples commands. A `URL:` line
  // whose address names no problem of LeetCode's — an explore card's page, pasted into the line by hand; `problems/` with nothing after
  // it — gave no slug, and the command fell back on the problem fetched last: the hints of another problem, under a list titled with its
  // slug. Since P2-381 the line is reported and LeetCode is asked for nothing; where the file gives no address at all the fallback
  // stands (the spec above). The section "Show Hints" and a row of Troubleshooting say so; the command itself is held to the file
  // here, by what it asks LeetCode for
  it('says in "Show Hints" that a URL line naming no problem is reported, and the command reports it without asking LeetCode (BACKLOG P2-381)', async () => {
    const crawler = new LeetCodeCrawler({ transport: async () => ({ data: { question: twoSumQuestion } }) });
    const python = formatProblemContent(await crawler.fetchProblem(1, 'Two Sum', 'two-sum'));
    expect(problemUrl(python), 'the premise: the file names its problem in its URL line').toBe('https://leetcode.com/problems/two-sum/');
    // The crawler remembers another problem than the file's, Pascal's Triangle: had the command fallen back on it, it would be asked for
    const remembered = { ...await crawler.fetchProblem(1, 'Two Sum', 'two-sum'), url: 'https://leetcode.com/problems/pascals-triangle/' };
    for (const address of [
      'https://leetcode.com/explore/interview/card/top-interview-questions-easy/127/arrays/546/',
      'https://leetcode.com/problems/',
      'https://leetcode.com/problemset/',
    ]) {
      const file = python.replace('https://leetcode.com/problems/two-sum/', address);
      expect(problemUrl(file), 'the premise: the file names the address in its URL line').toBe(address);
      // With another problem remembered — had the command fallen back on it, it would be asked for — and with nothing remembered: the
      // line is what is wrong either way, and the message is the line's (the review of P2-381)
      for (const [what, lastFetchedProblem] of [['another problem remembered', () => remembered], ['nothing remembered', () => undefined]] as const) {
        const asked: string[] = [];
        const shown: string[] = [];
        await showHints({ lastFetchedProblem, fetchHints: async (askedFor) => { asked.push(askedFor); return []; } }, {
          activeEditor: () => ({ document: { getText: () => file } }),
          withProgress: (task) => task(),
          showErrorMessage: (message) => { shown.push(message); },
          showInformationMessage: (message) => { shown.push(message); },
        });
        expect(asked, `${address}, ${what}: the problem asked for`).toEqual([]);
        expect(shown, `${address}, ${what}: what was shown`).toEqual([`No LeetCode problem is named by the URL line of the active file: ${address}. Show Hints asks LeetCode for the hints of the problem that line names, and for no other: the problem fetched last is not used in its place. Fetch the problem into the file again, or correct the line.`]);
      }
    }

    // Read as one line, wherever the paragraph is wrapped
    const section = readme.slice(readme.indexOf('### Show Hints'), readme.indexOf('### Run Examples')).replace(/\n/g, ' ');
    expect(section).toContain('A `URL:` line whose address names no problem');
    expect(section).toContain('the problem fetched last is not used in its place');
    const row = table('| The message contains').find((line) => line.includes('`No LeetCode problem is named by the URL line of the active file`'));
    expect(row, 'the Troubleshooting row of the message').toBeDefined();
    expect(row).toContain('`LeetCode: Show Hints`');
    expect(row).toContain('The problem fetched last is not asked for in its place');
    expect(row).toContain('Nothing was asked of LeetCode');
  });

  // BACKLOG P2-389, found by P2-381. A `URL:` line that holds no address at all — `URL: see the contest page`, written by hand; one left
  // empty — read as no `URL:` line, and the command fell back on the problem fetched last, as a line whose address names no problem did
  // before P2-381. Since P2-389 the line is reported by P2-381's message, which gives what the line holds; the two link commands read the
  // line as before, as no address (`problemUrl`). The section "Show Hints" and the row of Troubleshooting say so; the command itself is
  // held to the file here, by what it asks LeetCode for
  it('says in "Show Hints" that a URL line holding no address is reported too, and the command reports it without asking LeetCode (BACKLOG P2-389)', async () => {
    const crawler = new LeetCodeCrawler({ transport: async () => ({ data: { question: twoSumQuestion } }) });
    const python = formatProblemContent(await crawler.fetchProblem(1, 'Two Sum', 'two-sum'));
    expect(problemUrl(python), 'the premise: the file names its problem in its URL line').toBe('https://leetcode.com/problems/two-sum/');
    // The crawler remembers another problem than the file's, Pascal's Triangle: had the command fallen back on it, it would be asked for
    const remembered = { ...await crawler.fetchProblem(1, 'Two Sum', 'two-sum'), url: 'https://leetcode.com/problems/pascals-triangle/' };
    const tail = 'Show Hints asks LeetCode for the hints of the problem that line names, and for no other: the problem fetched last is not used in its place. Fetch the problem into the file again, or correct the line.';
    for (const [held, expected] of [
      ['see the contest page', `No LeetCode problem is named by the URL line of the active file: see the contest page. ${tail}`],
      ['https://leetcode.com/two sum/', `No LeetCode problem is named by the URL line of the active file: https://leetcode.com/two sum/. ${tail}`],
      // A line left empty names none all the same: the message gives nothing after its colon
      ['', `No LeetCode problem is named by the URL line of the active file. ${tail}`],
    ] as const) {
      const file = python.replace('URL: https://leetcode.com/problems/two-sum/', `URL: ${held}`);
      expect(file.split('\n').filter((line) => line.startsWith('URL: ')), 'the premise: the file holds one URL line').toEqual([`URL: ${held}`]);
      expect(problemUrl(file), 'the premise: the link commands read no address from the line, as from no line').toBeUndefined();
      // With another problem remembered — had the command fallen back on it, it would be asked for — and with nothing remembered: the
      // line is what is wrong either way, and the message is the line's
      for (const [what, lastFetchedProblem] of [['another problem remembered', () => remembered], ['nothing remembered', () => undefined]] as const) {
        const asked: string[] = [];
        const shown: string[] = [];
        await showHints({ lastFetchedProblem, fetchHints: async (askedFor) => { asked.push(askedFor); return []; } }, {
          activeEditor: () => ({ document: { getText: () => file } }),
          withProgress: (task) => task(),
          showErrorMessage: (message) => { shown.push(message); },
          showInformationMessage: (message) => { shown.push(message); },
        });
        expect(asked, `"${held}", ${what}: the problem asked for`).toEqual([]);
        expect(shown, `"${held}", ${what}: what was shown`).toEqual([expected]);
      }
    }

    // Read as one line, wherever the paragraph is wrapped
    const section = readme.slice(readme.indexOf('### Show Hints'), readme.indexOf('### Run Examples')).replace(/\n/g, ' ');
    expect(section).toContain('A `URL:` line that holds no address');
    expect(section).toContain('the problem fetched last is not used in its place');
    // What the two link commands make of such a line is said beside it
    expect(section).toContain('To the two link commands such a line is as no `URL:` line');
    const row = table('| The message contains').find((line) => line.includes('`No LeetCode problem is named by the URL line of the active file`'));
    expect(row, 'the Troubleshooting row of the message; the rest of it is the spec of P2-381\'s, above').toBeDefined();
    expect(row).toContain('or one that holds no address');
  });

  // BACKLOG P2-308, from the review of P2-67. Since P1-1b a problem is written in the comments of its language — a Python docstring, a block
  // comment, a line comment —, and README said "the docstring" of the header and of the examples in three places: the features row "Topics and
  // Link" and the rows of `leetcode.keepExamples` and `leetcode.showHeader`, as though a Java file carried no header and kept no examples.
  // The three say "the comments" now, as "Problem Link" and "Show Hints" do; what they say of the comments is held to the code here, in each
  // of the three kinds of comment — the capture offers a starter in each language taken
  it('says in "Topics and Link" and in the rows of leetcode.keepExamples and leetcode.showHeader that the header and the examples are in the comments of every language (BACKLOG P2-308)', async () => {
    // One request each, answered with the capture: no network. A crawler made without a reader does what the setting's default does. The
    // file as the extension writes it, and the lines its comments hold without their syntax: what stands between a docstring's and a block
    // comment's marks, and after a line comment's prefix, up to the first line that is no comment
    const fetched = async (language: ProblemLanguage, readers: { keepExamples?: () => boolean; showHeader?: () => boolean } = {}) => {
      const crawler = new LeetCodeCrawler({ transport: async () => twoSumCapture, ...readers });
      const file = lines(formatProblemContent(await crawler.fetchProblem(1, 'Two Sum', 'two-sum', language.slug)));
      const { comments } = language;
      const fileLines = file.split('\n');
      let texts: string[];
      if (comments.kind === 'docstring') {
        texts = file.slice('r"""\n'.length, file.indexOf('\n"""\n')).split('\n');
      } else if (comments.kind === 'block') {
        texts = file.slice(comments.open.length + 1, file.indexOf(`\n${comments.close}\n`)).split('\n');
      } else {
        texts = fileLines.slice(0, fileLines.findIndex((line) => !line.startsWith(comments.prefix))).map((line) => line.slice(comments.prefix.length + 1));
      }
      return { file, texts };
    };
    // The header the comments start with: the title; the number and the difficulty; the topics; the URL on LeetCode; the blank line that ends it
    const header = ['Two Sum', 'LeetCode 1 - Difficulty: Easy', 'Topics: Array, Hash Table', 'URL: https://leetcode.com/problems/two-sum/', ''];
    // One language of each kind of comment; a fetch in a language the capture offers no starter in would be refused
    const languages = LANGUAGES.filter((language) => ['python3', 'java', 'golang'].includes(language.slug));
    expect(languages.map((language) => [language.slug, language.comments.kind]), 'a language of each kind of comment').toEqual([
      ['python3', 'docstring'], ['java', 'block'], ['golang', 'line'],
    ]);
    for (const language of languages) {
      const where = `in a ${language.name} file`;
      // "Topics and Link": the header of the comments names the problem's topics and its URL on LeetCode — read back as the link commands
      // read it —, and by default the Examples section is left out
      const asFetched = await fetched(language);
      expect(asFetched.texts.slice(0, header.length), `the header ${where}`).toEqual(header);
      expect(problemUrl(asFetched.file), `the URL line ${where}`).toBe('https://leetcode.com/problems/two-sum/');
      expect(asFetched.texts.includes('Example 1:'), `the examples by default ${where}`).toBe(false);
      // `leetcode.keepExamples` on: kept, as plain text, under the same header
      const kept = await fetched(language, { keepExamples: () => true });
      expect(kept.texts.slice(0, header.length), `the header with the examples kept ${where}`).toEqual(header);
      expect(kept.texts.includes('Example 1:'), `the examples kept ${where}`).toBe(true);
      // `leetcode.showHeader` off: the description and the starter alone — the description as it stands under the header, nothing above it
      const bare = await fetched(language, { showHeader: () => false });
      expect(bare.texts, `without the header ${where}`).toEqual(asFetched.texts.slice(header.length));
      expect(problemUrl(bare.file), `the URL line without the header ${where}`).toBeUndefined();
    }

    // The three rows, with what each says of the comments — held to the code above. Each is asked for before anything is asked of it: a row
    // not found is red, not green with nothing absent from it. Each says "the comments", a Python docstring or another language's, as
    // "Problem Link" does; none says "the docstring" of them
    const settings = table('| Setting | Default | Effect |');
    const rows: [string, string | undefined, string[]][] = [
      ['the features row "Topics and Link"', table('| Feature | Description |').find((row) => row.includes('**Topics and Link**')),
        ['names the problem\'s topics and its URL on LeetCode', 'a setting leaves the header out']],
      ['the row of `leetcode.keepExamples`', settings.find((row) => row.startsWith('| `leetcode.keepExamples`')),
        ['left out of', 'Turn this on to keep it, as plain text']],
      ['the row of `leetcode.showHeader`', settings.find((row) => row.startsWith('| `leetcode.showHeader`')),
        ['start with the problem\'s header', 'Turn this off to insert the description and the starter code alone']],
    ];
    for (const [which, row, said] of rows) {
      expect(row, which).toBeDefined();
      const text = row ?? '';
      expect(text, `${which}: the comments of every language`).toContain('a Python docstring, or the comments of another language');
      expect(text, `${which}: not a docstring alone`).not.toMatch(/[Tt]he docstring/);
      for (const claim of said) expect(text, `${which}: "${claim}"`).toContain(claim);
    }
  });

  // BACKLOG P2-408, from the build of P2-308: step 5 of "How It Works" said "Places the docstring and the starter code", of what every
  // language's comments carry. It says "the comments" now, as the rows above do — what the comments hold is held to the code there
  it('says in step 5 of "How It Works" that the comments of every language are inserted (BACKLOG P2-408)', () => {
    const start = readme.indexOf('5. **Insert**:');
    expect(start, 'step 5 of "How It Works"').toBeGreaterThan(-1);
    // The step up to the blank line that ends the list, read as one line wherever it is wrapped
    const step = readme.slice(start, readme.indexOf('\n\n', start)).replace(/\n\s*/g, ' ');
    expect(step).toContain('Places the comments — a Python docstring, or the comments of another language — and the starter code');
    expect(step).not.toMatch(/docstring\b(?!, or the comments of another language)/i);
    expect(step).toContain('the description is replaced and the starter code is not written again');
  });

  it('shows the uncommented TreeNode definition as the extension writes it', () => {
    // The definition comment and the class, up to where LeetCode's starter code goes on with `class Solution:`.
    const definition = uncommentClassDefinitions(treeSnippet).split('\nclass Solution:')[0] + '\n';

    expect(pythonBlock(1)).toBe(definition);
  });

  it('shows the runnable file the extension inserts for Two Sum with leetcode.makeRunnable on (BACKLOG P1-5c)', async () => {
    // With the setting on, the starter code is made runnable (src/text/runnable.ts): the typing import, `pass` in the empty
    // body and a main block with a call per example
    const crawler = new LeetCodeCrawler({ transport: async () => ({ data: { question: twoSumQuestion } }), makeRunnable: () => true });
    const inserted = lines(formatProblemContent(await crawler.fetchProblem(1, 'Two Sum', 'two-sum')));

    // From the docstring's closing quotes on: the docstring is the demo's, which the spec above holds to the code
    expect(pythonBlock(2)).toBe(inserted.slice(inserted.indexOf('\n"""\n') + 1));
  });
});


/**
 * The `### ` headings of a changelog, each with the `## ` version it is under — `[Unreleased] › Development` —, in the file's order. A
 * `### ` heading above the first version is under `''`.
 */
function changelogHeadings(text: string): string[] {
  let version = '';
  const headings: string[] = [];
  for (const line of lines(text).split('\n')) {
    if (line.startsWith('## ')) {
      version = line.slice(3);
    } else if (line.startsWith('### ')) {
      headings.push(`${version} › ${line.slice(4)}`);
    }
  }
  return headings;
}

/** Each heading that comes a second time under one version, once per time it comes again. */
const repeatedHeadings = (text: string): string[] =>
  changelogHeadings(text).filter((heading, at, all) => all.indexOf(heading) < at);

// A lane adds its bullet under whichever `### Development` of [Unreleased] comes last, and a reader looking for the section found two, as
// for `### Fixed` (BACKLOG INFRA-165). The whole file is read: a release moves [Unreleased] under its version, published sections included.
describe('CHANGELOG.md (BACKLOG INFRA-165)', () => {
  it('names a heading that comes twice under one version, and not one that comes once under each of two', () => {
    const text = '# Changelog\n\n## [Unreleased]\n\n### Fixed\n\n- a\n\n### Development\n\n- b\n\n### Fixed  \n\n- c\n\n## 1.0.5\n\n### Fixed\n\n- d\n### Development\r\n### Development\n';
    expect(changelogHeadings(text)).toEqual(['[Unreleased] › Fixed', '[Unreleased] › Development', '[Unreleased] › Fixed',
      '1.0.5 › Fixed', '1.0.5 › Development', '1.0.5 › Development']);
    expect(repeatedHeadings(text)).toEqual(['[Unreleased] › Fixed', '1.0.5 › Development']);
    expect(repeatedHeadings('## [Unreleased]\n\n### Fixed\n\n## 1.0.5\n\n### Fixed\n')).toEqual([]);
  });

  it('has each heading once under each version', () => {
    const changelog = read('CHANGELOG.md');
    const headings = changelogHeadings(changelog);
    // Read, not vacuous: the newest version's sections are among what the reading found — `[Unreleased]` while it stands,
    // the version it is renamed to at a release (1.1.0's rename turned the old anchor red).
    const newest = headings[0]?.split(' › ')[0];
    expect(newest, 'the first `## ` heading of CHANGELOG.md').toBeDefined();
    expect(headings).toContain(`${newest} › Development`);
    expect(headings).toContain(`${newest} › Fixed`);
    expect(repeatedHeadings(changelog)).toEqual([]);
  });
});

// README.md is the short guide since 2026-12-07 (the user: "less technical term, only guide"); the full text, which the specs
// above hold to the code, is docs/REFERENCE.md. The guide still names every command and its two shortcuts, so it is held to
// package.json here: a command added, renamed or rebound without its row in the guide is red.
describe('README.md, the short guide', () => {
  const guide = read('README.md').replace(/\r\n/g, '\n');
  const manifest = JSON.parse(read('package.json')) as {
    contributes: { commands: { command: string; title: string; category?: string }[]; keybindings: { command: string; key: string; mac: string }[] };
  };
  /** `ctrl+alt+j ctrl+l` as the guide writes it: each key of a chord in its own code span, `Option` for `alt` on a Mac. */
  const written = (chord: string, mac: boolean): string =>
    chord
      .split(' ')
      .map((press) => '`' + press.split('+').map((key) => (key === 'alt' && mac ? 'Option' : key === 'cmd' ? 'Cmd' : key.length === 1 ? key.toUpperCase() : key[0].toUpperCase() + key.slice(1))).join('+') + '`')
      .join(' ');
  const rowOf = (title: string): string | undefined => guide.split('\n').find((line) => line.startsWith(`| **LeetCode: ${title}** |`));

  it('gives every contributed command a row of the commands table, by its title as the Command Palette shows it', () => {
    const missing = manifest.contributes.commands.filter(({ title }) => rowOf(title) === undefined).map(({ title }) => title);
    expect(missing).toEqual([]);
    expect(manifest.contributes.commands.length).toBeGreaterThan(0);
  });

  it('writes in the row of each command its shortcut on Windows and Linux and on a Mac, as package.json binds them', () => {
    const wrong = manifest.contributes.keybindings.flatMap(({ command, key, mac }) => {
      const title = manifest.contributes.commands.find((entry) => entry.command === command)?.title ?? command;
      const row = rowOf(title) ?? '';
      return [written(key, false), written(mac, true)].filter((chord) => !row.includes(`| ${chord} |`)).map((chord) => `${title}: ${chord}`);
    });
    expect(wrong).toEqual([]);
    expect(written('ctrl+alt+j ctrl+l', false)).toBe('`Ctrl+Alt+J` `Ctrl+L`');
    expect(written('alt+cmd+j cmd+l', true)).toBe('`Option+Cmd+J` `Cmd+L`');
  });

  it('sends the reader to the full reference, which docs/REFERENCE.md is', () => {
    expect(guide).toContain('https://github.com/nas03/leetcode-extension/blob/main/docs/REFERENCE.md');
    expect(read('docs/REFERENCE.md')).toContain('## ❓ Troubleshooting');
  });
});
