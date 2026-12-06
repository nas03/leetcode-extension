/**
 * BACKLOG P2-4. The end-to-end acceptance pass: every command the extension contributes, run through its seam inside VS Code on ONE real
 * crawler whose transport answers from LeetCode's captured answers (`src/test/unit/responses/`) — so the parsing, the formatting, the
 * caches and `lastFetchedProblem` are the extension's own, and only the network is replaced. The editors and files are real; the lists,
 * the progress, the messages, the browser, the clipboard and the debugger are recorded instead of shown (CLAUDE.md, "UI seam"). Run
 * Examples starts a real `python3` on a known-good and a known-bad solution. Each spec says what the user sees and holds no more of the
 * wording than the command's own suite does: those suites pin the details, this one pins that the pieces fit. The requests each command
 * sends (`asked`) are pinned on purpose, as an end-to-end check: a change that adds or drops a request to LeetCode updates them here.
 */
import * as assert from 'assert';
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import type Mocha from 'mocha';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { fetchDailyProblem } from '../../daily';
import { debugExamples, removeDebugFolder } from '../../debugExamples';
import type { Transport } from '../../leetcodeApi';
import { LeetCodeCrawler } from '../../leetcodeCrawler';
import { pickAndNewProblemFile } from '../../newFile';
import { pickAndFetchProblem } from '../../pickProblem';
import { copyProblemLink, openProblemInBrowser } from '../../problemLink';
import { refreshProblemList } from '../../refreshList';
import { runExamples, RunOutput } from '../../runExamples';
import { HintList, showHints } from '../../showHints';
import { pythonLiteral } from '../../text/literal';
import { captured } from './captured';
import { capturedDifficulties, capturedPaidOnly } from '../unit/capturedList';
import { asVSCodeWritesIt, removeFolder } from './everyOS';
import { FakeList } from './fakeList';
import { openUntitled } from './untitled';
// The captures read here by name, each by its source as CLAUDE.md's "Network" convention asks (BACKLOG P2-299, P2-398); every one a human's,
// made with a script of .claude/loop/live-capture/, unauthenticated, and what it holds in the record of the item named with it:
//   live-two-sum.json (2026-11-30, capture.mjs; BACKLOG P2-46, P2-62), live-hints-two-sum.json (2026-11-30, capture2.mjs; BACKLOG P2-73),
//   live-examples-two-sum.json (2026-11-30, capture2.mjs; BACKLOG P2-87), live-binary-tree-inorder-traversal.json (2026-12-01, capture3.mjs;
//   BACKLOG P2-171); the pages of the problem list through `capturedList.ts`, whose header names theirs

/** The repository, from `out/test/suite`. */
const root = path.resolve(__dirname, '../../..');

/** What the specs below run, by command: compared with what package.json contributes, so a new command fails here until it is covered. */
const covered = [
  'leetcode.fetchProblem', 'leetcode.fetchDailyProblem', 'leetcode.newProblemFile', 'leetcode.refreshProblemList', 'leetcode.openProblemInBrowser',
  'leetcode.copyProblemLink', 'leetcode.showHints', 'leetcode.runExamples', 'leetcode.debugExamples',
];

const twoSumUrl = 'https://leetcode.com/problems/two-sum/';
const inorderUrl = 'https://leetcode.com/problems/binary-tree-inorder-traversal/';

/**
 * LeetCode, as far as the commands ask it, for Two Sum: its problem, hints and examples as captured; a problem list of Two Sum and Binary Tree
 * Inorder Traversal — the tree problem of BACKLOG P2-171, whose problem is captured too — and a daily challenge that is Two Sum, written in the
 * shape of the captures (`live-list-page-skip100.json`, `live-daily.json`), which hold other problems. Each request's operation is recorded in
 * `asked`; any other query, and a problem asked for that is neither, fails the spec.
 */
function leetCode(asked: string[]): Transport {
  return async (query, variables) => {
    const operation = /query\s+(\w+)/.exec(query)?.[1] ?? query;
    asked.push(operation);
    switch (operation) {
      case 'questionContent':
        switch (variables.titleSlug) {
          case 'two-sum': return captured('live-two-sum.json');
          case 'binary-tree-inorder-traversal': return captured('live-binary-tree-inorder-traversal.json');
          default: throw new Error(`a problem the acceptance pass does not answer: ${String(variables.titleSlug)}`);
        }
      case 'questionHints': return captured('live-hints-two-sum.json');
      case 'questionExamples': return captured('live-examples-two-sum.json');
      case 'problemsetQuestionList':
        return { data: { problemsetQuestionList: { total: 2, questions: [
          { difficulty: 'Easy', frontendQuestionId: '1', paidOnly: false, title: 'Two Sum', titleSlug: 'two-sum' },
          { difficulty: 'Easy', frontendQuestionId: '94', paidOnly: false, title: 'Binary Tree Inorder Traversal', titleSlug: 'binary-tree-inorder-traversal' },
        ] } } };
      case 'activeDailyCodingChallengeQuestion':
        return { data: { activeDailyCodingChallengeQuestion: { question: { questionId: '1', title: 'Two Sum', titleSlug: 'two-sum' } } } };
      default: throw new Error(`a query the acceptance pass does not answer: ${operation}`);
    }
  };
}

/**
 * The problem list of the two list commands: the suite's own list (`FakeList`, BACKLOG P2-44), which the test types into and presses
 * Enter on as a user does, waiting for each step (BACKLOG P2-273). Its own list started `matchOnDescription` and `matchOnDetail` at
 * `false`, `FakeList` starts them at `true`: no matter, for `pickProblem` sets both to `false` before it shows the list.
 */
class TypedList extends FakeList {
  /** Types `text`, waits for a row whose label holds `label`, presses Enter on it, and the list closes. */
  async typeAndPick(text: string, label: string): Promise<void> {
    // Typed once the command shows the list and listens to it, whatever it does before
    await until(() => this.shown > 0 && this.typed.length > 0 && this.accepted.length > 0, 'the problem list, shown and listened to');
    this.type(text);
    await until(() => this.items.some((row) => row.label.includes(label)), `a row "${label}" for "${text}"`);
    this.pick(this.items.find((row) => row.label.includes(label)));
    this.escape();
  }
}

/** The hints' list: the test presses Enter until the list closes, as a user who reads every hint does. */
class HintsShown implements HintList {
  title: string | undefined;
  placeholder: string | undefined;
  value = '';
  matchOnDescription = true;
  matchOnDetail = true;
  items: readonly vscode.QuickPickItem[] = [];
  shown = false;
  private readonly accepted: (() => unknown)[] = [];
  private readonly hidden: (() => unknown)[] = [];
  show(): void { this.shown = true; }
  hide(): void { this.hidden.forEach((listener) => listener()); }
  dispose(): void { /* nothing to dispose */ }
  onDidAccept(listener: () => unknown): vscode.Disposable { this.accepted.push(listener); return new vscode.Disposable(() => undefined); }
  onDidHide(listener: () => unknown): vscode.Disposable { this.hidden.push(listener); return new vscode.Disposable(() => undefined); }
  enter(): void { this.accepted.forEach((listener) => listener()); }
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Resolves once `ready()` holds; fails the spec when it still does not 5 s later. */
async function until(ready: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 500 && !ready(); i++) {
    await pause(10);
  }
  assert.ok(ready(), `${what}: not within 5 s`);
}

const hasPython3 = spawnSync('python3', ['--version']).status === 0;

/** Skips a spec that needs a real python3 where the machine has none — but not on CI, where its absence fails the spec. */
function needsPython3(context: Mocha.Context): void {
  if (!hasPython3) {
    assert.ok(process.env.CI === undefined, 'python3 cannot be started on CI: the acceptance pass runs the examples with a real one');
    context.skip();
  }
}

suite('acceptance: every command on one crawler and captured LeetCode answers (P2-4)', () => {
  let folder: string;
  let asked: string[];
  let crawler: LeetCodeCrawler;
  let errors: string[];
  let information: string[];
  /** The messages and the progress of a command, recorded. */
  let shown: { showErrorMessage(message: string): void; showInformationMessage(message: string): void; withProgress<T>(task: (progress: vscode.Progress<object>) => Thenable<T>): Thenable<T> };

  setup(async () => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-acceptance-'));
    asked = [];
    errors = [];
    information = [];
    // A crawler of the test's own, so nothing it keeps reaches another suite; the list lives in its memory alone
    crawler = new LeetCodeCrawler({ transport: leetCode(asked) });
    shown = {
      showErrorMessage: (message) => { errors.push(message); },
      showInformationMessage: (message) => { information.push(message); },
      withProgress: (task) => task({ report: () => undefined }),
    };
    await vscode.workspace.getConfiguration('leetcode').update('workspaceFolder', undefined, vscode.ConfigurationTarget.Global);
  });
  teardown(async () => {
    await vscode.workspace.getConfiguration('leetcode').update('workspaceFolder', undefined, vscode.ConfigurationTarget.Global);
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await removeDebugFolder();
    // Retried: on Windows the folder answered ENOTEMPTY right after its editors were closed (CI run 47689371191; CLAUDE.md, Gotchas)
    await removeFolder(folder);
  });

  /** "LeetCode: Fetch Problem" into a new Python file on disk, shown in an editor: the user types "two sum" and picks Two Sum. */
  async function fetchedIntoFile(): Promise<vscode.TextEditor> {
    const file = path.join(folder, 'two_sum.py');
    fs.writeFileSync(file, '');
    const editor = await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(file));
    const list = new TypedList();
    const run = pickAndFetchProblem(crawler, { ...shown, createQuickPick: () => list, searchDelay: 0, languageSetting: () => 'auto', insertPositionSetting: () => 'top' });
    await list.typeAndPick('two sum', 'Two Sum');
    await run;
    return editor;
  }

  /** Replaces the text of `editor`'s file with `text` and saves it. */
  async function saved(editor: vscode.TextEditor, text: string): Promise<void> {
    const document = editor.document;
    const edit = new vscode.WorkspaceEdit();
    edit.replace(document.uri, new vscode.Range(document.positionAt(0), document.positionAt(document.getText().length)), text);
    assert.ok(await vscode.workspace.applyEdit(edit));
    assert.ok(await document.save());
  }

  test('covers every command package.json contributes', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { contributes: { commands: { command: string }[] } };
    assert.deepStrictEqual(manifest.contributes.commands.map((command) => command.command).sort(), [...covered].sort());
  });

  // BACKLOG P2-380. The problem list `leetCode` answers with is written by hand, "in the shape of the captures", which hold other problems:
  // its difficulties and its flags are LeetCode's own, held to the captured page of the problems 1 to 100 as
  // `src/test/suite/pickProblem.test.ts` holds its pages. The transport is asked for that page as a search asks it: the page is its literal alone
  test("the problem list of the pass spells LeetCode's own difficulty and flag for Two Sum and Binary Tree Inorder Traversal", async () => {
    const answer = await leetCode([])('query problemsetQuestionList', {}) as { data: { problemsetQuestionList: { questions: { frontendQuestionId: string; difficulty: string; paidOnly: boolean }[] } } };
    const onTheCapturedPages = answer.data.problemsetQuestionList.questions.filter(question => capturedDifficulties.has(question.frontendQuestionId));
    assert.deepStrictEqual(onTheCapturedPages.map(question => question.frontendQuestionId), ['1', '94']);
    for (const question of onTheCapturedPages) {
      assert.strictEqual(question.difficulty, capturedDifficulties.get(question.frontendQuestionId), question.frontendQuestionId);
      assert.strictEqual(question.paidOnly, capturedPaidOnly.get(question.frontendQuestionId), question.frontendQuestionId);
    }
  });

  test('Fetch Problem: a search over the downloaded list, then the problem as a docstring with its header and the Python3 starter code', async () => {
    const editor = await fetchedIntoFile();
    const text = editor.document.getText();
    assert.deepStrictEqual(errors, []);
    assert.ok(text.includes(`URL: ${twoSumUrl}`), text);
    assert.ok(text.includes('Two Sum'), text);
    assert.ok(text.includes('def twoSum(self, nums'), text);
    // The examples are left out by default
    assert.ok(!text.includes('Example 1'), text);
    assert.deepStrictEqual(asked, ['problemsetQuestionList', 'questionContent']);
  });

  // BACKLOG P2-171. A tree problem as LeetCode answers it (captured): its python3 starter defines `TreeNode` in comments above the class, and
  // the extension writes that definition as code. The lines are the capture's own with each `# ` taken off, written out here — not computed by
  // `uncommentClassDefinitions` —, so a starter left commented, or uncommented otherwise, is red. A list entry whose number is not one (`LCP …`)
  // is no part of the pass: LeetCode's list as captured holds none (the item's Decision of 2026-12-01)
  test('Fetch Problem, a tree problem: its commented TreeNode written as code above the Solution class', async () => {
    const file = path.join(folder, 'inorder.py');
    fs.writeFileSync(file, '');
    const editor = await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(file));
    const list = new TypedList();
    const run = pickAndFetchProblem(crawler, { ...shown, createQuickPick: () => list, searchDelay: 0, languageSetting: () => 'auto', insertPositionSetting: () => 'top' });
    await list.typeAndPick('inorder', 'Binary Tree Inorder Traversal');
    await run;
    // Whatever line ending the file took (CLAUDE.md, Gotchas)
    const text = editor.document.getText().replace(/\r\n/g, '\n');
    assert.deepStrictEqual(errors, []);
    assert.ok(text.includes(`URL: ${inorderUrl}`), text);
    const starter = [
      '# Definition for a binary tree node.',
      'class TreeNode:',
      '    def __init__(self, val=0, left=None, right=None):',
      '        self.val = val',
      '        self.left = left',
      '        self.right = right',
      'class Solution:',
      '    def inorderTraversal(self, root: TreeNode | None) -> list[int]:',
    ].join('\n');
    assert.ok(text.includes(starter), text);
    assert.ok(!text.includes('# class TreeNode'), text);
    assert.deepStrictEqual(asked, ['problemsetQuestionList', 'questionContent']);
  });

  test('Fetch Daily Problem: today\'s challenge into the active editor, with no search', async () => {
    const editor = await vscode.window.showTextDocument(await openUntitled('python', ''));
    await fetchDailyProblem(crawler, { ...shown, languageSetting: () => 'auto', insertPositionSetting: () => 'top' });
    assert.deepStrictEqual(errors, []);
    assert.ok(editor.document.getText().includes(`URL: ${twoSumUrl}`), editor.document.getText());
    assert.deepStrictEqual(asked, ['activeDailyCodingChallengeQuestion', 'questionContent']);
  });

  test('New Problem File: the picked problem in a file of its own, in the folder of leetcode.workspaceFolder, opened', async () => {
    const problems = path.join(folder, 'problems');
    await vscode.workspace.getConfiguration('leetcode').update('workspaceFolder', problems, vscode.ConfigurationTarget.Global);
    const list = new TypedList();
    const run = pickAndNewProblemFile(crawler, { ...shown, createQuickPick: () => list, searchDelay: 0, languageSetting: () => 'auto' });
    await list.typeAndPick('1', 'Two Sum');
    await run;
    assert.deepStrictEqual(errors, []);
    const file = path.join(problems, '1-two-sum.py');
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(text.includes(`URL: ${twoSumUrl}`) && text.includes('def twoSum(self, nums'), text);
    assert.strictEqual(vscode.window.activeTextEditor?.document.fileName, asVSCodeWritesIt(file));
  });

  test('Refresh Problem List: the list is downloaded again, though one is kept, and its count reported', async () => {
    await crawler.fetchProblemList();
    await refreshProblemList(crawler, { ...shown, withProgress: (task) => task({ report: () => undefined }, { isCancellationRequested: false, onCancellationRequested: () => ({ dispose: () => undefined }) }) });
    assert.deepStrictEqual(errors, []);
    assert.strictEqual(information.length, 1);
    assert.match(information[0], /\b2\b/);
    assert.deepStrictEqual(asked, ['problemsetQuestionList', 'problemsetQuestionList']);
  });

  test('Open Problem in Browser and Copy Problem Link: the URL of the fetched file, without asking LeetCode again', async () => {
    await fetchedIntoFile();
    const before = asked.length;
    information.length = 0;
    const opened: string[] = [];
    const copied: string[] = [];
    const links = { ...shown, openExternal: async (target: vscode.Uri) => { opened.push(target.toString(true)); return true; }, writeText: async (text: string) => { copied.push(text); } };
    await openProblemInBrowser(crawler, links);
    await copyProblemLink(crawler, links);
    assert.deepStrictEqual([opened, copied, errors], [[twoSumUrl], [twoSumUrl], []]);
    assert.strictEqual(information.length, 1, 'Copy Problem Link says what it copied');
    assert.strictEqual(asked.length, before);
  });

  test('Show Hints: the hints of the problem in the active file, one more at each Enter, until the last closes the list', async () => {
    await fetchedIntoFile();
    const list = new HintsShown();
    const run = showHints(crawler, { ...shown, createQuickPick: () => list, withProgress: (task) => task() });
    await until(() => list.shown, 'the hints\' list');
    for (let i = 0; i < 10; i++) {
      list.enter();
    }
    const hints = (captured('live-hints-two-sum.json') as { data: { question: { hints: string[] } } }).data.question.hints;
    assert.strictEqual(await run, hints.length);
    assert.deepStrictEqual(errors, []);
    assert.strictEqual(asked[asked.length - 1], 'questionHints');
  });

  /** "LeetCode: Run Examples" on the fetched file, its starter method given `body`, with a real python3; resolves with the outcome and the channel's lines. */
  async function runWith(body: string): Promise<{ outcome: string; lines: string[] }> {
    const editor = await fetchedIntoFile();
    await saved(editor, `${editor.document.getText().trimEnd()}\n${body}`);
    const lines: string[] = [];
    const output: RunOutput = { clear: () => { lines.length = 0; }, appendLine: (line) => { lines.push(line); }, show: () => undefined };
    const outcome = await runExamples(crawler, { showErrorMessage: shown.showErrorMessage, withProgress: (_title, task) => task(), folder: () => folder, interpreter: () => 'python3', output: () => output });
    return { outcome, lines };
  }

  test('Run Examples, a known-good solution: every example passes, with a real python3', async function (this: Mocha.Context) {
    needsPython3(this);
    this.timeout(30_000);
    const { outcome, lines } = await runWith('        seen = {}\n        for i, n in enumerate(nums):\n            if target - n in seen:\n'
      + '                return [seen[target - n], i]\n            seen[n] = i\n');
    assert.deepStrictEqual([outcome, errors], ['passed', []], lines.join('\n'));
    assert.ok(lines.includes('3/3 examples passed'), lines.join('\n'));
  });

  test('Run Examples, a known-bad solution: the examples it gets wrong fail, with what came back', async function (this: Mocha.Context) {
    needsPython3(this);
    this.timeout(30_000);
    const { outcome, lines } = await runWith('        return [0, 0]\n');
    assert.deepStrictEqual([outcome, errors], ['failed', []], lines.join('\n'));
    assert.ok(lines.some((line) => line.startsWith('FAIL') && line.includes('[0,0]')), lines.join('\n'));
  });

  test('Debug Examples: without the Python extension, the message that offers to install it; with a debugger, the runner is handed to it', async () => {
    const editor = await fetchedIntoFile();
    // The test VS Code has no Python extension: the command stops at its message, whose button is not pressed here
    for (const id of ['ms-python.python', 'ms-python.debugpy']) {
      assert.strictEqual(vscode.extensions.getExtension(id), undefined, `the test VS Code has ${id}`);
    }
    assert.strictEqual(await debugExamples(crawler, { ...shown, withProgress: (_title, task) => task(), folder: () => folder }), 'no-debugger');
    assert.strictEqual(errors.length, 1);
    assert.ok(errors[0].includes('ms-python.python'), errors[0]);
    // As far as the test VS Code allows: a debugger of the test's own, given the runner of the file's examples
    errors.length = 0;
    const started: { program: string; cwd?: string }[] = [];
    const outcome = await debugExamples(crawler, {
      ...shown, withProgress: (_title, task) => task(), folder: () => folder, installed: () => true,
      startDebugging: async (configuration) => { started.push(configuration); return true; },
    });
    assert.deepStrictEqual([outcome, errors], ['started', []]);
    assert.strictEqual(started.length, 1);
    // As the runner writes it, a Python string: on Windows its backslashes doubled, so the plain path is no part of it (INFRA-211)
    const solutionPath = `SOLUTION_PATH = ${pythonLiteral({ kind: 'string', value: editor.document.fileName })}`;
    assert.ok(fs.readFileSync(started[0].program, 'utf8').includes(solutionPath), 'the runner imports the file of the editor');
    assert.strictEqual(asked[asked.length - 1], 'questionExamples');
  });
});
