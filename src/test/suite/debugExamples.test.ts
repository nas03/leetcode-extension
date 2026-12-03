/**
 * BACKLOG P1-12a. What "LeetCode: Debug Examples" does behind its seam, `debugExamples`: the file and the problem it debugs, the debug configuration it
 * hands VS Code, the script it writes and how long it is kept, and the message without the Python extension — with fakes for LeetCode, the editor, the
 * messages, the extensions and the debugger. Nothing here reaches LeetCode, starts a debugger or waits for user input (CLAUDE.md, "UI seam").
 */
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { DebugCrawler, debugExamples, debugExamplesCommand, DebugExamplesDeps, INSTALL_PYTHON, removeDebugFolder, removeDebugFolderNow } from '../../debugExamples';
import type { RunEditor } from '../../runExamples';
import type { LeetCodeExamples } from '../../leetcodeCrawler';
import { LeetCodeError } from '../../leetcodeApi';
import type { PythonLaunchConfiguration } from '../../text/debugConfiguration';
import { exampleCases } from '../../text/exampleCases';
import { runnerScript } from '../../text/runnerScript';
import { capturedCrawler } from './captured';
// The captures `capturedCrawler` reads here, `live-examples-<slug>.json`, each by its source as CLAUDE.md's "Network" convention asks (BACKLOG
// P2-299, P2-398): a human's, made with a script of .claude/loop/live-capture/, unauthenticated, and what it holds in the record of the item named
// with it — lru-cache (2026-11-30, capture2.mjs; BACKLOG P2-87), rotate-array (2026-12-01, capture3.mjs; BACKLOG P2-182)

/** Two Sum's examples as `fetchExamples` resolves with them (the same as in runExamples.test.ts). */
const twoSumExamples: LeetCodeExamples = {
  description: 'Example 1:\n\nInput: nums = [2,7,11,15], target = 9\nOutput: [0,1]\n\nExample 2:\n\nInput: nums = [3,2,4], target = 6\nOutput: [1,2]\n\n'
    + 'Example 3:\n\nInput: nums = [3,3], target = 6\nOutput: [0,1]',
  testcases: ['[2,7,11,15]', '9', '[3,2,4]', '6', '[3,3]', '6'],
  metaData: JSON.stringify({ name: 'twoSum', params: [{ name: 'nums', type: 'integer[]' }, { name: 'target', type: 'integer' }], return: { type: 'integer[]' } }),
};

/** The head of a file the extension wrote for Two Sum: a docstring whose `URL:` line names it. */
const twoSumHeader = 'r"""\n1. Two Sum\nURL: https://leetcode.com/problems/two-sum/\n"""\n';

/** A crawler that answers `examples` (or rejects with it, an error); each slug asked is written to `asked`. */
function fakeCrawler(examples: LeetCodeExamples | Error, asked: string[]): DebugCrawler {
  return {
    fetchExamples: async (slug: string) => {
      asked.push(slug);
      if (examples instanceof Error) {
        throw examples;
      }
      return examples;
    },
  };
}

/** An editor of a saved Python file at `fileName` that holds `text`. */
function editorOf(text: string, fileName: string, overrides: Partial<RunEditor['document']> = {}): RunEditor {
  const document = { getText: () => text, languageId: 'python', fileName, uri: vscode.Uri.file(fileName), isUntitled: false, isDirty: false, save: async () => true };
  return { document: { ...document, ...overrides } };
}

/** Lets the promises queued so far settle. */
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

suite('debugExamples (P1-12a)', () => {
  let parent: string;
  let messages: string[];
  let asked: string[];
  let started: { configuration: PythonLaunchConfiguration; script: string; folderThen: boolean }[];

  setup(() => {
    parent = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-debug-test-'));
    messages = [];
    asked = [];
    started = [];
  });
  teardown(async () => {
    await removeDebugFolder();
    fs.rmSync(parent, { recursive: true, force: true });
  });

  /** Deps with `installed` extensions and a debugger that answers `answer` (or throws it, an error); what it was given is recorded. */
  function deps(editor: RunEditor | undefined, installed: string[] = ['ms-python.debugpy', 'ms-python.python'], answer: boolean | Error = true): DebugExamplesDeps {
    return {
      activeEditor: () => editor,
      withProgress: (_title, task) => task(),
      showErrorMessage: (message) => { messages.push(message); },
      installed: (id) => installed.includes(id),
      installPython: async () => { throw new Error('not installed in a test'); },
      folder: () => parent,
      startDebugging: async (configuration) => {
        started.push({ configuration, script: fs.readFileSync(configuration.program, 'utf8'), folderThen: fs.existsSync(path.dirname(configuration.program)) });
        if (answer instanceof Error) {
          throw answer;
        }
        return answer;
      },
    };
  }
  const solution = (): string => path.join(parent, 'two_sum.py');
  const folders = (): string[] => fs.readdirSync(parent).filter((name) => name.startsWith('leetcode-debug-'));

  test('hands VS Code an inline debugpy configuration of the runner, in the folder of the file, and keeps the script until the next run', async () => {
    const crawler = fakeCrawler(twoSumExamples, asked);
    assert.strictEqual(await debugExamples(crawler, deps(editorOf(twoSumHeader + 'class Solution: ...\n', solution()))), 'started');
    assert.deepStrictEqual([messages, asked], [[], ['two-sum']]);
    assert.strictEqual(started.length, 1);
    const { configuration, script } = started[0];
    const folder = path.dirname(configuration.program);
    assert.strictEqual(path.dirname(folder), parent);
    assert.ok(path.basename(folder).startsWith('leetcode-debug-'), folder);
    assert.deepStrictEqual(configuration, {
      type: 'debugpy', request: 'launch', name: 'LeetCode: Debug Examples (two-sum)', program: path.join(folder, 'runner.py'), args: [],
      cwd: parent, console: 'internalConsole', justMyCode: true, env: { PYTHONIOENCODING: 'utf-8' },
    });
    // Run Examples' runner, as it writes it for the file of the editor and the examples of the problem
    const cases = exampleCases(twoSumExamples);
    if (cases.kind === 'refused') {
      assert.fail(`Two Sum's examples refused: ${cases.reason}`);
    }
    assert.strictEqual(script, runnerScript(cases, solution()));
    // The session runs on the script, and a restart of it runs the script again: it stays, through a run that starts nothing
    assert.deepStrictEqual(folders(), [path.basename(folder)]);
    assert.strictEqual(await debugExamples(crawler, deps(undefined)), 'no-editor');
    assert.deepStrictEqual(folders(), [path.basename(folder)]);
    // The next session's script takes its place
    assert.strictEqual(await debugExamples(crawler, deps(editorOf(twoSumHeader, solution()))), 'started');
    const next = path.dirname(started[1].configuration.program);
    assert.notStrictEqual(next, folder);
    assert.deepStrictEqual(folders(), [path.basename(next)]);
    // And goes when the extension is deactivated, at once: VS Code waits for no promise of a disposable
    removeDebugFolderNow();
    assert.deepStrictEqual(folders(), []);
    await removeDebugFolder();
  });

  // BACKLOG P2-88b: a design problem is debugged as it is run — the runner of its calls, made on one instance per example
  test('debugs a design problem, LRU Cache as LeetCode answered it: the runner of its calls, as Run Examples writes it', async () => {
    const crawler = capturedCrawler('lru-cache');
    const file = path.join(parent, 'lru_cache.py');
    const header = 'r"""\n146. LRU Cache\nURL: https://leetcode.com/problems/lru-cache/\n"""\n';
    assert.strictEqual(await debugExamples(crawler, deps(editorOf(header + 'class LRUCache: ...\n', file))), 'started');
    assert.deepStrictEqual(messages, []);
    assert.strictEqual(started.length, 1);
    assert.strictEqual(started[0].configuration.name, 'LeetCode: Debug Examples (lru-cache)');
    const cases = exampleCases(await crawler.fetchExamples('lru-cache'));
    if (cases.kind !== 'design') {
      assert.fail(`LRU Cache's examples not read as a design problem's: ${cases.kind}`);
    }
    assert.strictEqual(started[0].script, runnerScript(cases, file));
  });

  // BACKLOG P2-182: a method that returns nothing and changes an argument in place is debugged as it is run — the runner that compares the argument after the call
  test('debugs a problem whose method returns nothing, Rotate Array as LeetCode answered it: the runner that compares the argument after the call', async () => {
    const crawler = capturedCrawler('rotate-array');
    const file = path.join(parent, 'rotate_array.py');
    const header = 'r"""\n189. Rotate Array\nURL: https://leetcode.com/problems/rotate-array/\n"""\n';
    assert.strictEqual(await debugExamples(crawler, deps(editorOf(header + 'class Solution: ...\n', file))), 'started');
    assert.deepStrictEqual(messages, []);
    assert.strictEqual(started.length, 1);
    assert.strictEqual(started[0].configuration.name, 'LeetCode: Debug Examples (rotate-array)');
    const cases = exampleCases(await crawler.fetchExamples('rotate-array'));
    if (cases.kind !== 'cases' || cases.changed !== 'nums') {
      assert.fail(`Rotate Array's examples not read as those of a method that returns nothing: ${cases.kind}`);
    }
    assert.strictEqual(started[0].script, runnerScript(cases, file));
    assert.ok(started[0].script.includes('\nCHANGED = "nums"\n'), started[0].script.slice(0, 600));
  });

  test('names the debugger type python for an older Python extension without ms-python.debugpy', async () => {
    assert.strictEqual(await debugExamples(fakeCrawler(twoSumExamples, asked), deps(editorOf(twoSumHeader, solution()), ['ms-python.python'])), 'started');
    assert.strictEqual(started[0].configuration.type, 'python');
  });

  test('without the Python extension: a message with an install button, before LeetCode is asked; the button installs it', async () => {
    const shown: { message: string; items: string[] }[] = [];
    let installs = 0;
    const withButton: DebugExamplesDeps = {
      ...deps(editorOf(twoSumHeader, solution()), []),
      showErrorMessage: async (message, ...items) => { shown.push({ message, items }); return items[0]; },
      installPython: async () => { installs++; },
    };
    assert.strictEqual(await debugExamples(fakeCrawler(twoSumExamples, asked), withButton), 'no-debugger');
    await settled();
    assert.deepStrictEqual(shown, [{
      message: 'Debug Examples needs the Python extension (ms-python.python), whose debugger it starts: install it, then run the command again.',
      items: [INSTALL_PYTHON],
    }]);
    assert.deepStrictEqual([installs, asked, started, folders()], [1, [], [], []]);
    // Dismissed: nothing is installed
    const dismissed: DebugExamplesDeps = { ...withButton, showErrorMessage: async () => undefined };
    assert.strictEqual(await debugExamples(fakeCrawler(twoSumExamples, asked), dismissed), 'no-debugger');
    await settled();
    assert.strictEqual(installs, 1);
  });

  test('an install that fails is reported as Error', async () => {
    const failing: DebugExamplesDeps = {
      ...deps(editorOf(twoSumHeader, solution()), []),
      showErrorMessage: (message, ...items) => { messages.push(message); return Promise.resolve(items[0]); },
    };
    assert.strictEqual(await debugExamples(fakeCrawler(twoSumExamples, asked), failing), 'no-debugger');
    await settled();
    await settled();
    assert.strictEqual(messages[1], 'Error: not installed in a test');
  });

  // The test VS Code loads the extensions of @vscode/test-electron's own folder under .vscode-test/ (runTest.ts passes no --extensions-dir), where none is installed
  test('the default finds no Python extension in the test profile, which has none', async () => {
    const own = deps(editorOf(twoSumHeader, solution()));
    delete own.installed;
    assert.strictEqual(await debugExamples(fakeCrawler(twoSumExamples, asked), own), 'no-debugger');
  });

  test('no editor, a file that is not Python, a file never saved: a message each, and nothing is asked or started', async () => {
    const crawler = fakeCrawler(twoSumExamples, asked);
    assert.strictEqual(await debugExamples(crawler, deps(undefined)), 'no-editor');
    assert.strictEqual(await debugExamples(crawler, deps(editorOf(twoSumHeader, solution(), { languageId: 'javascript' }))), 'not-python');
    assert.strictEqual(await debugExamples(crawler, deps(editorOf(twoSumHeader, 'Untitled-1', { isUntitled: true }))), 'unsaved');
    const virtual = editorOf(twoSumHeader, solution(), { uri: vscode.Uri.parse('vscode-vfs://github/someone/two_sum.py') });
    assert.strictEqual(await debugExamples(crawler, deps(virtual)), 'unsaved');
    assert.strictEqual(await debugExamples(crawler, deps(editorOf(twoSumHeader, solution(), { isDirty: true, save: async () => false }))), 'unsaved');
    assert.deepStrictEqual(messages, [
      'Debug Examples needs a Python file open in the editor: open the file of your solution and run it again.',
      'Debug Examples debugs Python alone: the active file is not a Python file.',
      ...Array(3).fill('Debug Examples debugs a file on disk: save the active file to a folder on this machine first.'),
    ]);
    assert.deepStrictEqual([asked, started], [[], []]);
    let saved = 0;
    const dirty = editorOf(twoSumHeader, solution(), { isDirty: true, save: async () => { saved++; return true; } });
    assert.strictEqual(await debugExamples(crawler, deps(dirty)), 'started');
    assert.strictEqual(saved, 1);
  });

  test('without the Python extension and without a problem in the file, the debugger is what is reported first', async () => {
    assert.strictEqual(await debugExamples(fakeCrawler(twoSumExamples, asked), deps(editorOf('class Solution: ...\n', solution()), [])), 'no-debugger');
    assert.deepStrictEqual([messages, asked], [['Debug Examples needs the Python extension (ms-python.python), whose debugger it starts: install it, then run the command again.'], []]);
  });

  // BACKLOG P2-83. A `URL:` line written by hand as a contest page's address — a path before `problems/`; the contest is made up — names
  // its problem as the extension's own address does. Up to P2-83 it named none, and the file was refused
  test('a file whose URL line names its problem through a contest page\'s address is debugged (P2-83)', async () => {
    const header = twoSumHeader.replace('https://leetcode.com/problems/two-sum/', 'https://leetcode.com/contest/weekly-contest-121/problems/two-sum/');
    assert.notStrictEqual(header, twoSumHeader, 'the premise: the header holds a contest page\'s address');
    assert.strictEqual(await debugExamples(fakeCrawler(twoSumExamples, asked), deps(editorOf(header + 'class Solution: ...\n', solution()))), 'started');
    assert.deepStrictEqual([messages, asked], [[], ['two-sum']]);
    assert.strictEqual(started[0].configuration.name, 'LeetCode: Debug Examples (two-sum)');
  });

  test('a file whose docstring names no problem is refused: no problem fetched before is debugged instead (P2-110)', async () => {
    assert.strictEqual(await debugExamples(fakeCrawler(twoSumExamples, asked), deps(editorOf('class Solution: ...\n', solution()))), 'no-problem');
    assert.deepStrictEqual(messages, ['No LeetCode problem found in the active file: it does not start with a problem\'s docstring whose URL line names a LeetCode problem. Fetch the problem into the file first.']);
    assert.deepStrictEqual([asked, started], [[], []]);
  });

  test('a failed request and a problem whose examples cannot be run: a message, and no debugger', async () => {
    const editor = editorOf(twoSumHeader, solution());
    const failed = new LeetCodeError('network', 'Could not reach LeetCode.');
    assert.strictEqual(await debugExamples(fakeCrawler(failed, asked), deps(editor)), 'fetch-failed');
    // Changed on purpose (P2-88): the row pinned the refusal of every design problem; a design problem is debugged since, and this one's `metaData` names a class and nothing else
    const design = { ...twoSumExamples, metaData: JSON.stringify({ classname: 'LRUCache', systemdesign: true }) };
    assert.strictEqual(await debugExamples(fakeCrawler(design, asked), deps(editor)), 'refused');
    assert.deepStrictEqual(messages, [
      'Error: Could not reach LeetCode.',
      'The examples of "two-sum" cannot be debugged: LeetCode\'s description of its method, or of the class of a design problem, is not one the extension reads.',
    ]);
    assert.deepStrictEqual([started, folders()], [[], []]);
  });

  test('a debugger that does not start, or throws: a message, and the script is removed at once', async () => {
    const editor = editorOf(twoSumHeader, solution());
    assert.strictEqual(await debugExamples(fakeCrawler(twoSumExamples, asked), deps(editor, undefined, false)), 'not-started');
    assert.strictEqual(await debugExamples(fakeCrawler(twoSumExamples, asked), deps(editor, undefined, new Error('no debug adapter'))), 'not-started');
    assert.deepStrictEqual(messages, [
      'The debugger did not start: check that the Python extension and its Python Debugger are installed and enabled, and that an interpreter is selected (Python: Select Interpreter), then run the command again.',
      'Error: no debug adapter',
    ]);
    assert.deepStrictEqual(started.map((start) => start.folderThen), [true, true]);
    assert.deepStrictEqual(folders(), []);
  });

  test('the command (P1-12b): registered by the extension, and runs debugExamplesCommand, which reports a rejection as `Error: …`', async () => {
    const extension = vscode.extensions.getExtension('nas03.leetcode-problem-fetcher');
    await extension?.activate();
    assert.ok((await vscode.commands.getCommands(true)).includes('leetcode.debugExamples'));
    const rejecting: DebugExamplesDeps = { ...deps(editorOf(twoSumHeader, solution())), withProgress: async () => { throw new Error('The progress indicator is not available'); } };
    assert.strictEqual(await debugExamplesCommand(fakeCrawler(twoSumExamples, asked), rejecting), 'not-started');
    assert.deepStrictEqual([messages, started], [['Error: The progress indicator is not available'], []]);
    // Without a rejection it is the function's outcome
    assert.strictEqual(await debugExamplesCommand(fakeCrawler(twoSumExamples, asked), deps(editorOf(twoSumHeader, solution()))), 'started');
  });

  test('two runs close together: the folder of the first is removed when the second is kept', async () => {
    const crawler = fakeCrawler(twoSumExamples, asked);
    const runs = await Promise.all([debugExamples(crawler, deps(editorOf(twoSumHeader, solution()))), debugExamples(crawler, deps(editorOf(twoSumHeader, solution())))]);
    assert.deepStrictEqual(runs, ['started', 'started']);
    assert.strictEqual(folders().length, 1);
  });
});
