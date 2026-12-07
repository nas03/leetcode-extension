/**
 * BACKLOG P1-11e. What "LeetCode: Run Examples" does behind its seam, `runExamples`: the file and the problem it runs, the script it writes and where,
 * the Python it starts, and what the Output channel says — with fakes for LeetCode, the editor, the messages, Python and the channel, and with a
 * real `python3` on real files, where the machine has one. Nothing here reaches LeetCode or waits for user input (CLAUDE.md, "UI seam").
 */
import * as assert from 'assert';
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import type Mocha from 'mocha';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { ExamplesCrawler, interpreterOf, PythonRun, pythonInterpreter, RunEditor, runExamples, runExamplesCommand, RunExamplesDeps, RunOutcome, RunOutput } from '../../runExamples';
import { LeetCodeCrawler } from '../../leetcodeCrawler';
import type { LeetCodeExamples, LeetCodeProblem } from '../../leetcodeCrawler';
import { LeetCodeError } from '../../leetcodeApi';
import { capturedCrawler } from './captured';
import { lineOfTheHalf } from './packageHalf';
// The captures `capturedCrawler` reads here, `live-examples-<slug>.json`, each by its source as CLAUDE.md's "Network" convention asks (BACKLOG
// P2-299, P2-398): a human's, made with a script of .claude/loop/live-capture/, unauthenticated, and what it holds in the record of the item named
// with it — lru-cache, add-two-numbers and binary-tree-maximum-path-sum (2026-11-30, capture2.mjs; BACKLOG P2-87); rotate-array and
// merge-sorted-array (2026-12-01, capture3.mjs; BACKLOG P2-182); reorder-list and flatten-binary-tree-to-linked-list (2026-12-01, capture4.mjs;
// BACKLOG P2-193); remove-duplicates-from-sorted-array and remove-element (2026-12-02, capture5.mjs; BACKLOG P2-194)

/** Min Stack's examples as remembered, for no capture holds them (BACKLOG P2-87): the first is LeetCode's, the second is written here, so that each example makes its own instance. */
const minStackExamples: LeetCodeExamples = {
  description: 'Example 1:\n\nInput\n["MinStack","push","push","push","getMin","pop","top","getMin"]\n[[],[-2],[0],[-3],[],[],[],[]]\nOutput\n[null,null,null,null,-3,null,0,-2]\n\n'
    + 'Example 2:\n\nInput\n["MinStack","push","push","getMin","top"]\n[[],[1],[-1],[],[]]\nOutput\n[null,null,null,-1,-1]',
  testcases: ['["MinStack","push","push","push","getMin","pop","top","getMin"]', '[[],[-2],[0],[-3],[],[],[],[]]', '["MinStack","push","push","getMin","top"]', '[[],[1],[-1],[],[]]'],
  metaData: JSON.stringify({
    classname: 'MinStack', systemdesign: true, constructor: { params: [] },
    methods: [
      { name: 'push', params: [{ name: 'val', type: 'integer' }], return: { type: 'void' } }, { name: 'pop', params: [], return: { type: 'void' } },
      { name: 'top', params: [], return: { type: 'integer' } }, { name: 'getMin', params: [], return: { type: 'integer' } },
    ],
  }),
};

/** Two Sum's examples as `fetchExamples` resolves with them for LeetCode's answer (`live-examples-two-sum.json`, its `Output:` lines and test cases). */
const twoSumExamples: LeetCodeExamples = {
  description: 'Example 1:\n\nInput: nums = [2,7,11,15], target = 9\nOutput: [0,1]\n\nExample 2:\n\nInput: nums = [3,2,4], target = 6\nOutput: [1,2]\n\n'
    + 'Example 3:\n\nInput: nums = [3,3], target = 6\nOutput: [0,1]',
  testcases: ['[2,7,11,15]', '9', '[3,2,4]', '6', '[3,3]', '6'],
  metaData: JSON.stringify({ name: 'twoSum', params: [{ name: 'nums', type: 'integer[]' }, { name: 'target', type: 'integer' }], return: { type: 'integer[]' } }),
};

/** The head of a file the extension wrote for Two Sum: a docstring whose `URL:` line names it. */
const twoSumHeader = 'r"""\n1. Two Sum\nURL: https://leetcode.com/problems/two-sum/\n"""\n';

/**
 * A crawler that answers `examples` (or rejects with it, an error) and remembers `last` as the problem fetched last — which Run Examples must not read
 * (P2-110); each slug asked is written to `asked`.
 */
function fakeCrawler(examples: LeetCodeExamples | Error, asked: string[], last?: string): ExamplesCrawler & Pick<LeetCodeCrawler, 'lastFetchedProblem'> {
  return {
    fetchExamples: async (slug: string) => {
      asked.push(slug);
      if (examples instanceof Error) {
        throw examples;
      }
      return examples;
    },
    lastFetchedProblem: () => (last === undefined ? undefined : { url: last } as LeetCodeProblem),
  };
}

/** An editor of a saved Python file at `fileName` that holds `text`. */
function editorOf(text: string, fileName: string, overrides: Partial<RunEditor['document']> = {}): RunEditor {
  const document = { getText: () => text, languageId: 'python', fileName, uri: vscode.Uri.file(fileName), isUntitled: false, isDirty: false, save: async () => true };
  return { document: { ...document, ...overrides } };
}

/** An Output channel that records its lines, and whether it was cleared and shown. */
function recordingOutput(): RunOutput & { lines: string[]; shown: boolean; cleared: boolean } {
  const output = {
    lines: [] as string[], shown: false, cleared: false,
    clear() { output.cleared = true; output.lines = []; },
    appendLine(line: string) { output.lines.push(line); },
    show() { output.shown = true; },
  };
  return output;
}

/** Whether `python3` can be started on this machine. */
const hasPython3 = spawnSync('python3', ['--version'], { timeout: 5000 }).status === 0;

/**
 * `body` run with Python writing bytecode as it does by default, whatever the extension host was started with (BACKLOG INFRA-72): the two variables that have
 * an interpreter write none, or write it elsewhere than beside a file it imports, are out of the environment of a process the body starts, and are put back
 * after it as they were — also when it throws. A spec that holds the folder of a solution to what it held is a proof only so.
 */
async function bytecodeByDefault(body: () => Promise<void>): Promise<void> {
  const names = ['PYTHONDONTWRITEBYTECODE', 'PYTHONPYCACHEPREFIX'];
  const held = names.map((name) => [name, process.env[name]] as const);
  names.forEach((name) => { delete process.env[name]; });
  try {
    await body();
  } finally {
    held.forEach(([name, value]) => {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    });
  }
}

/**
 * The first lines of the body of a solution whose run tells what environment its Python saw (BACKLOG P2-303, from the parked `a639b21`): as the file is imported it
 * prints the two variables `bytecodeByDefault` takes out — `None` for one it does not see —, flushed at once, so that the line is not lost when the run is stopped.
 */
const printsWhatItSaw = 'import os\nprint("bytecode", os.environ.get("PYTHONDONTWRITEBYTECODE"), os.environ.get("PYTHONPYCACHEPREFIX"), flush=True)\n\n\n';
/** What that line says when the run's Python saw neither variable. */
const sawNeither = 'bytecode None None';

/**
 * `body` run with both variables set in the extension host's environment — as a session that has Python write no bytecode has them, `PYTHONPYCACHEPREFIX` naming
 * `prefix` —, and put back after it as they were (BACKLOG P2-303). Around `bytecodeByDefault`, it has the wrapper take something out whatever the host was started
 * with: what the run's Python printed (`printsWhatItSaw`) then shows that the wrapper did, and a wrapper that took nothing out is red, not green.
 */
async function withBytecodeVariablesSet(prefix: string, body: () => Promise<void>): Promise<void> {
  const held = [['PYTHONDONTWRITEBYTECODE', process.env.PYTHONDONTWRITEBYTECODE], ['PYTHONPYCACHEPREFIX', process.env.PYTHONPYCACHEPREFIX]] as const;
  process.env.PYTHONDONTWRITEBYTECODE = '1';
  process.env.PYTHONPYCACHEPREFIX = prefix;
  try {
    await body();
    // `bytecodeByDefault` put them back as it found them
    assert.deepStrictEqual([process.env.PYTHONDONTWRITEBYTECODE, process.env.PYTHONPYCACHEPREFIX], ['1', prefix], 'the two variables are back after the run');
  } finally {
    held.forEach(([name, value]) => {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    });
  }
}

/**
 * The control of the two specs that hold the folder of a solution (BACKLOG INFRA-73): whether a plain import of a file in `folder` — beside the solution — writes a
 * `__pycache__` folder there when neither variable is set, as `pythonReads.test.ts`'s control asks (INFRA-72). Where it writes none — an interpreter of its own, a
 * `pyvenv.cfg`, a `sitecustomize` —, the runner's line could be dropped and the two would stay green, so they skip themselves. The two variables are taken out of
 * the control's own environment, not by `bytecodeByDefault`: a wrapper that took nothing out is then red by what the run's Python printed (P2-303), not skipped.
 * What the control wrote is removed: the folder holds what it held before.
 */
function writesBytecodeWithNothingSet(folder: string): boolean {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.PYTHONDONTWRITEBYTECODE;
  delete env.PYTHONPYCACHEPREFIX;
  const probe = path.join(folder, 'bytecode_probe.py');
  const cache = path.join(folder, '__pycache__');
  assert.ok(!fs.existsSync(cache), 'the control is given a folder with no __pycache__, which it would read as its own and remove');
  fs.writeFileSync(probe, 'probed = True\n');
  try {
    // The folder is put on sys.path by the control itself: with PYTHONSAFEPATH set, -c adds none
    const control = spawnSync('python3', ['-c', 'import sys; sys.path.insert(0, ""); import bytecode_probe'], { cwd: folder, encoding: 'utf8', timeout: 10_000, env });
    assert.deepStrictEqual([control.status, control.stderr], [0, ''], 'the control imports its file');
    return fs.existsSync(cache);
  } finally {
    fs.rmSync(probe, { force: true });
    fs.rmSync(cache, { recursive: true, force: true });
  }
}

suite('runExamples (P1-11e)', () => {
  let parent: string;
  let messages: string[];
  let asked: string[];
  let started: { interpreter: string; args: string[]; cwd: string; script: string }[];
  let output: ReturnType<typeof recordingOutput>;

  setup(() => {
    parent = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-run-test-'));
    messages = [];
    asked = [];
    started = [];
    output = recordingOutput();
  });
  teardown(() => { fs.rmSync(parent, { recursive: true, force: true }); });

  /** Deps with a fake Python that ends as `run` says, after writing `report` to the report file; the script it was given is recorded. */
  function deps(editor: RunEditor | undefined, run: PythonRun, report = ''): RunExamplesDeps {
    return {
      activeEditor: () => editor,
      withProgress: (_title, task) => task(),
      showErrorMessage: (message) => { messages.push(message); },
      folder: () => parent,
      interpreter: () => 'python-of-test',
      output: () => output,
      startPython: async (interpreter, args, options) => {
        started.push({ interpreter, args, cwd: options.cwd, script: fs.readFileSync(args[0], 'utf8') });
        fs.writeFileSync(args[1], report);
        return run;
      },
    };
  }
  const ended = (code: number | null, signal: string | null = null, stdout = '', stderr = ''): PythonRun => ({ kind: 'ended', code, signal, stdout, stderr });
  const solution = (): string => path.join(parent, 'two_sum.py');

  test('no editor: a message, and nothing is asked or started', async () => {
    assert.strictEqual(await runExamples(fakeCrawler(twoSumExamples, asked, 'https://leetcode.com/problems/two-sum/'), deps(undefined, ended(0))), 'no-editor');
    assert.deepStrictEqual(messages, ['Run Examples needs a Python file open in the editor: open the file of your solution and run it again.']);
    assert.deepStrictEqual([asked, started, output.lines], [[], [], []]);
  });

  test('a file that is not Python: a message, and nothing is asked or started', async () => {
    const editor = editorOf(twoSumHeader, solution(), { languageId: 'javascript' });
    assert.strictEqual(await runExamples(fakeCrawler(twoSumExamples, asked), deps(editor, ended(0))), 'not-python');
    assert.deepStrictEqual(messages, ['Run Examples runs Python alone: the active file is not a Python file.']);
    assert.deepStrictEqual([asked, started], [[], []]);
  });

  test('a file never saved: a message; a file with changes is saved first', async () => {
    const untitled = editorOf(twoSumHeader, 'Untitled-1', { isUntitled: true });
    assert.strictEqual(await runExamples(fakeCrawler(twoSumExamples, asked), deps(untitled, ended(0))), 'unsaved');
    const virtual = editorOf(twoSumHeader, solution(), { uri: vscode.Uri.parse('vscode-vfs://github/someone/two_sum.py') });
    assert.strictEqual(await runExamples(fakeCrawler(twoSumExamples, asked), deps(virtual, ended(0))), 'unsaved');
    assert.deepStrictEqual(messages, Array(2).fill('Run Examples runs a file on disk: save the active file to a folder on this machine first.'));
    let saved = 0;
    const dirty = editorOf(twoSumHeader, solution(), { isDirty: true, save: async () => { saved++; return true; } });
    assert.strictEqual(await runExamples(fakeCrawler(twoSumExamples, asked), deps(dirty, ended(0), 'PASS example 1\n')), 'passed');
    assert.strictEqual(saved, 1);
    const refused = editorOf(twoSumHeader, solution(), { isDirty: true, save: async () => false });
    assert.strictEqual(await runExamples(fakeCrawler(twoSumExamples, asked), deps(refused, ended(0))), 'unsaved');
    assert.strictEqual(started.length, 1);
  });

  test('no problem named by the file: a message, and LeetCode is not asked — with no problem fetched, and with one (P2-110)', async () => {
    const editor = editorOf('class Solution: pass\n', solution());
    assert.strictEqual(await runExamples(fakeCrawler(twoSumExamples, asked), deps(editor, ended(0))), 'no-problem');
    assert.strictEqual(await runExamples(fakeCrawler(twoSumExamples, asked, 'https://leetcode.com/problems/pascals-triangle/'), deps(editor, ended(0))), 'no-problem');
    assert.deepStrictEqual(messages, Array(2).fill('No LeetCode problem found in the active file: it does not start with a problem\'s docstring whose URL line names a LeetCode problem. Fetch the problem into the file first.'));
    assert.deepStrictEqual([asked, started], [[], []]);
  });

  // Changed on purpose (P2-110): this spec pinned the fallback on the problem fetched last, which the human's decision removed
  test('the problem: the file\'s URL line alone, whatever was fetched last', async () => {
    const last = 'https://leetcode.com/problems/pascals-triangle/';
    await runExamples(fakeCrawler(twoSumExamples, asked, last), deps(editorOf(twoSumHeader, solution()), ended(0), 'x\n'));
    assert.deepStrictEqual(asked, ['two-sum']);
  });

  // BACKLOG P2-83. The same for a `URL:` line written by hand as a contest page's address — a path before `problems/`; the contest is made
  // up. Up to P2-83 it named no problem, and the file was refused
  test('the problem: a URL line that names it through a contest page\'s address, as the extension\'s own address (P2-83)', async () => {
    const header = twoSumHeader.replace('https://leetcode.com/problems/two-sum/', 'https://leetcode.com/contest/weekly-contest-121/problems/two-sum/');
    assert.notStrictEqual(header, twoSumHeader, 'the premise: the header holds a contest page\'s address');
    assert.strictEqual(await runExamples(fakeCrawler(twoSumExamples, asked, 'https://leetcode.com/problems/pascals-triangle/'), deps(editorOf(header, solution()), ended(0), 'x\n')), 'passed');
    assert.deepStrictEqual([asked, messages], [['two-sum'], []]);
  });

  test('a failed request: `Error: …` with its cause, and Python is not started', async () => {
    const error = new LeetCodeError('network', 'Could not reach LeetCode.');
    assert.strictEqual(await runExamples(fakeCrawler(error, asked), deps(editorOf(twoSumHeader, solution()), ended(0))), 'fetch-failed');
    assert.deepStrictEqual(messages, ['Error: Could not reach LeetCode.']);
    assert.deepStrictEqual(started, []);
  });

  test('examples that cannot be run: the reason, and Python is not started', async () => {
    // Changed on purpose (P2-88): the first row pinned the refusal of every design problem; a design problem is run since, and this one's `metaData` names a class and nothing else
    const design = { ...twoSumExamples, metaData: JSON.stringify({ classname: 'LRUCache', systemdesign: true }) };
    assert.strictEqual(await runExamples(fakeCrawler(design, asked), deps(editorOf(twoSumHeader, solution()), ended(0))), 'refused');
    const typed = { ...twoSumExamples, metaData: twoSumExamples.metaData.replace('"integer"', '"Node"') };
    assert.strictEqual(await runExamples(fakeCrawler(typed, asked), deps(editorOf(twoSumHeader, solution()), ended(0))), 'refused');
    // A method that returns nothing for which LeetCode names no argument it changes (P2-182 reads the one it names): not run, and the message names `void`, as README says (P2-96)
    const inPlace = JSON.stringify({ name: 'twoSum', params: [{ name: 'nums', type: 'integer[]' }, { name: 'target', type: 'integer' }], return: { type: 'void' } });
    assert.strictEqual(await runExamples(fakeCrawler({ ...twoSumExamples, metaData: inPlace }, asked), deps(editorOf(twoSumHeader, solution()), ended(0))), 'refused');
    assert.deepStrictEqual(messages, [
      'The examples of "two-sum" cannot be run: LeetCode\'s description of its method, or of the class of a design problem, is not one the extension reads.',
      'The examples of "two-sum" cannot be run: it takes or returns a type the extension cannot build (Node).',
      'The examples of "two-sum" cannot be run: it takes or returns a type the extension cannot build (void).',
    ]);
    assert.deepStrictEqual(started, []);
  });

  test('the script: written to a folder of its own under the temporary folder, run with a report file, the folder removed after', async () => {
    const report = 'PASS example 1\nFAIL example 2: got [2,1], expected [1,2]\nPASS example 3\n2/3 examples passed\n';
    const outcome = await runExamples(fakeCrawler(twoSumExamples, asked), deps(editorOf(twoSumHeader, solution()), ended(1, null, 'hello\n'), report));
    assert.strictEqual(outcome, 'failed');
    assert.strictEqual(started.length, 1);
    const [{ interpreter, args, cwd, script }] = started;
    assert.strictEqual(interpreter, 'python-of-test');
    assert.strictEqual(path.dirname(path.dirname(args[0])), parent);
    assert.notStrictEqual(path.dirname(args[0]), parent, 'a folder of its own, made for the run');
    assert.deepStrictEqual([path.basename(args[0]), args[1]], ['runner.py', path.join(path.dirname(args[0]), 'report.txt')]);
    assert.strictEqual(cwd, parent);
    assert.ok(script.includes(`\nSOLUTION_PATH = ${JSON.stringify(solution())}\n`), script.slice(0, 600));
    assert.ok(script.includes('\nMETHOD = "twoSum"\n'), script.slice(0, 600));
    assert.deepStrictEqual(fs.readdirSync(parent), [], 'the folder of the run is removed');
    assert.deepStrictEqual(output.lines, [
      `Examples of "two-sum" on ${solution()}, with python-of-test:`,
      'PASS example 1', 'FAIL example 2: got [2,1], expected [1,2]', 'PASS example 3', '2/3 examples passed',
      '--- printed by the solution ---', 'hello',
    ]);
    assert.deepStrictEqual([output.cleared, output.shown, messages], [true, true, []]);
  });

  test('a Python that cannot be started, is stopped at the time limit, ends by a signal or with another exit code: said in the channel', async () => {
    const editor = editorOf(twoSumHeader, solution());
    const lastLine = async (run: PythonRun, report = ''): Promise<string> => {
      assert.strictEqual(await runExamples(fakeCrawler(twoSumExamples, asked), { ...deps(editor, run, report), timeLimitMs: 2500 }), 'not-run');
      assert.ok(output.shown);
      return output.lines[output.lines.length - 1];
    };
    assert.strictEqual(await lastLine({ kind: 'not-started', message: 'spawn python-of-test ENOENT' }),
      'Python could not be started (python-of-test): spawn python-of-test ENOENT. Set "python.defaultInterpreterPath" to a Python 3 interpreter.');
    assert.strictEqual(await lastLine({ kind: 'timeout', stdout: '', stderr: '' }, 'PASS example 1\n'),
      'Python was stopped after 2.5 seconds: the examples did not finish in time.');
    assert.deepStrictEqual(output.lines.slice(1), ['PASS example 1', 'Python was stopped after 2.5 seconds: the examples did not finish in time.']);
    assert.strictEqual(await lastLine(ended(null, 'SIGSEGV')), 'Python ended by the signal SIGSEGV.');
    assert.deepStrictEqual(await lastLine(ended(2, null, '', 'python: can\'t open file\n')), 'python: can\'t open file');
    assert.ok(output.lines.includes('Python ended with exit code 2 before it reported on the examples.'));
    // Exit code 1 with no report: the script did not run (a Python 2 reads none of it), not an example that failed
    assert.strictEqual(await lastLine(ended(1, null, '', '  File "runner.py", line 3\n')), '  File "runner.py", line 3');
    assert.ok(output.lines.includes('Python ended with exit code 1 before it reported on the examples.'));
    assert.deepStrictEqual(messages, []);
    assert.deepStrictEqual(fs.readdirSync(parent), []);
  });

  test('a failure to write the script or to start Python: `Error: …`, and the folder is removed', async () => {
    const failing = { ...deps(editorOf(twoSumHeader, solution()), ended(0)), startPython: async () => { throw new Error('spawn EINVAL'); } };
    assert.strictEqual(await runExamples(fakeCrawler(twoSumExamples, asked), failing), 'not-run');
    const unwritable = { ...deps(editorOf(twoSumHeader, solution()), ended(0)), writeFile: async () => { throw new Error('ENOSPC: no space left on device'); } };
    assert.strictEqual(await runExamples(fakeCrawler(twoSumExamples, asked), unwritable), 'not-run');
    assert.deepStrictEqual(messages, ['Error: spawn EINVAL', 'Error: ENOSPC: no space left on device']);
    assert.deepStrictEqual(fs.readdirSync(parent), []);
  });

  test('the interpreter: the fallback of this system — `python` on Windows, `python3` elsewhere (INFRA-210) —, as `python.defaultInterpreterPath` is not set in the test profile (no Python extension in it)', () => {
    assert.strictEqual(vscode.extensions.getExtension('ms-python.python'), undefined);
    const fallback = process.platform === 'win32' ? 'python' : 'python3';
    assert.strictEqual(pythonInterpreter(), fallback);
    assert.strictEqual(pythonInterpreter(vscode.Uri.file(solution())), fallback);
  });

  test('the interpreter: the value the user set, the folder\'s before the workspace\'s before the user\'s; never the default; where none is set, by the system (INFRA-210)', () => {
    const home = '/home/someone';
    // Each system on whatever system the run is on: `src/test/unit/interpreter.test.ts` has every platform Node names
    for (const [platform, fallback] of [['win32', 'python'], ['darwin', 'python3'], ['linux', 'python3']] as const) {
      assert.strictEqual(interpreterOf(undefined, undefined, home, platform), fallback, `${platform}: nothing inspected`);
      assert.strictEqual(interpreterOf({ defaultValue: 'python' }, undefined, home, platform), fallback, `${platform}: the default alone`);
      assert.strictEqual(interpreterOf({ globalValue: '   ' }, undefined, home, platform), fallback, `${platform}: a blank value`);
      assert.strictEqual(interpreterOf({ globalValue: 3 }, undefined, home, platform), fallback, `${platform}: not a string`);
    }
    // With no platform given, this system's
    assert.strictEqual(interpreterOf(undefined, undefined, home), process.platform === 'win32' ? 'python' : 'python3');
    assert.strictEqual(interpreterOf({ defaultValue: 'python', globalValue: ' /usr/bin/python3.12 ' }, undefined, home), '/usr/bin/python3.12');
    assert.strictEqual(interpreterOf({ globalValue: '/g', workspaceValue: '/w' }, undefined, home), '/w');
    assert.strictEqual(interpreterOf({ globalValue: '/g', workspaceValue: '/w', workspaceFolderValue: '/f' }, undefined, home), '/f');
    assert.strictEqual(interpreterOf({ workspaceValue: '${workspaceFolder}/.venv/bin/python' }, '/work/lc', home), '/work/lc/.venv/bin/python');
    assert.strictEqual(interpreterOf({ workspaceValue: '${workspaceFolder}/.venv/bin/python' }, undefined, home), '${workspaceFolder}/.venv/bin/python');
    assert.strictEqual(interpreterOf({ globalValue: '~/.pyenv/shims/python' }, undefined, home), '/home/someone/.pyenv/shims/python');
    assert.strictEqual(interpreterOf({ globalValue: '/opt/~/python' }, undefined, home), '/opt/~/python');
  });

  test('the command (P1-11f): registered by the extension, and runs runExamplesCommand, which reports a rejection as `Error: …`', async () => {
    const extension = vscode.extensions.getExtension('nas03.leetcode-problem-fetcher');
    await extension?.activate();
    assert.ok((await vscode.commands.getCommands(true)).includes('leetcode.runExamples'));
    const rejecting = { ...deps(editorOf(twoSumHeader, solution()), ended(0)), withProgress: async () => { throw new Error('The progress indicator is not available'); } };
    assert.strictEqual(await runExamplesCommand(fakeCrawler(twoSumExamples, asked), rejecting), 'not-run');
    assert.deepStrictEqual(messages, ['Error: The progress indicator is not available']);
    // Without a rejection it is the function's outcome
    assert.strictEqual(await runExamplesCommand(fakeCrawler(twoSumExamples, asked), deps(undefined, ended(0))), 'no-editor');
  });

  test('a real python3 on a real file: the examples run, a pass and a fail, and the solution\'s prints apart', async function (this: Mocha.Context) {
    if (!hasPython3) {
      this.skip();
    }
    // The control's start of Python is in the budget too (INFRA-73)
    this.timeout(30_000);
    // Where Python writes no bytecode even with nothing set, the folder read below would prove nothing (INFRA-73)
    if (!writesBytecodeWithNothingSet(parent)) {
      this.skip();
    }
    // The folder of the solution is read after the run (INFRA-72), the two variables set around the wrapper (P2-303)
    await withBytecodeVariablesSet(path.join(parent, 'bytecode'), () => bytecodeByDefault(async () => {
      fs.writeFileSync(solution(), `${twoSumHeader}${printsWhatItSaw}class Solution:\n    def twoSum(self, nums: List[int], target: int) -> List[int]:\n`
        + '        print("called", target)\n        if target == 6 and nums == [3, 3]:\n            return [1, 0]\n'
        + '        seen = {}\n        for i, n in enumerate(nums):\n            if target - n in seen:\n                return [seen[target - n], i]\n            seen[n] = i\n');
      const real: RunExamplesDeps = {
        activeEditor: () => editorOf(fs.readFileSync(solution(), 'utf8'), solution()),
        withProgress: (_title, task) => task(),
        showErrorMessage: (message) => { messages.push(message); },
        folder: () => parent,
        interpreter: () => 'python3',
        output: () => output,
      };
      assert.strictEqual(await runExamples(fakeCrawler(twoSumExamples, asked), real), 'failed');
      assert.deepStrictEqual(output.lines, [
        `Examples of "two-sum" on ${solution()}, with python3:`,
        'PASS example 1', 'PASS example 2', 'FAIL example 3: got [1,0], expected [0,1]', '2/3 examples passed',
        // The run's Python saw neither variable, as it printed when the file was imported: the folder below is the runner's doing (P2-303)
        '--- printed by the solution ---', sawNeither, 'called 9', 'called 6', 'called 6',
      ]);
      assert.deepStrictEqual(fs.readdirSync(parent), ['two_sum.py']);
      const missing = await runExamples(fakeCrawler(twoSumExamples, asked), { ...real, interpreter: () => path.join(parent, 'no-python') });
      assert.strictEqual(missing, 'not-run');
      assert.match(output.lines[1], /^Python could not be started \(.*no-python\): spawn .*ENOENT\./);
    }));
  });

  test('a real python3: a solution that uses LeetCode\'s prelude without importing it runs (P2-99)', async function (this: Mocha.Context) {
    if (!hasPython3) {
      this.skip();
    }
    this.timeout(20_000);
    fs.writeFileSync(solution(), `${twoSumHeader}class Solution:\n    @lru_cache(None)\n    def check(self) -> bool:\n`
      + '        heap = []\n        heappush(heap, 3)\n        heappush(heap, 1)\n        return (heappop(heap) == 1 and deque([1]).popleft() == 1 and Counter("aab")["a"] == 2\n'
      + '                and defaultdict(int)[0] == 0 and inf > 10**9 and gcd(4, 6) == 2 and list(accumulate([1, 2])) == [1, 3]\n'
      + '                and bisect_left([1, 3], 2) == 1 and reduce(lambda a, b: a + b, [1, 2]) == 3 and pow(2, 10, 7) == 2\n'
      + '                and math.isqrt(10) == 3 and string.ascii_lowercase[0] == "a" and re.sub("a", "b", "a") == "b"\n'
      + '                and isinstance(random.random(), float) and copy.deepcopy([1]) == [1] and operator.add(1, 2) == 3)\n\n'
      + '    def twoSum(self, nums: List[int], target: int) -> List[int]:\n        assert self.check()\n'
      + '        seen = {}\n        for i, n in enumerate(nums):\n            if target - n in seen:\n                return [seen[target - n], i]\n            seen[n] = i\n');
    assert.strictEqual(await runExamples(fakeCrawler(twoSumExamples, asked), {
      activeEditor: () => editorOf(fs.readFileSync(solution(), 'utf8'), solution()), withProgress: (_title, task) => task(),
      showErrorMessage: (message) => { messages.push(message); }, folder: () => parent, interpreter: () => 'python3', output: () => output,
    }), 'passed', output.lines.join('\n'));
    assert.deepStrictEqual(output.lines.slice(1), ['PASS example 1', 'PASS example 2', 'PASS example 3', '3/3 examples passed']);
    // The file's own definitions and imports take the prelude's place; a heapq.py beside it is not the prelude's
    fs.writeFileSync(path.join(parent, 'heapq.py'), 'raise RuntimeError("not the heapq of the standard library")\n');
    fs.writeFileSync(solution(), `${twoSumHeader}from math import gcd as Counter\n\ndef inf():\n    return 9\n\nclass Solution:\n`
      + '    def twoSum(self, nums, target):\n        assert Counter(4, 6) == 2 and inf() == 9 and heappop([1]) == 1\n'
      + '        return [0, 1] if target != 6 else ([1, 2] if nums[0] == 3 and nums[1] == 2 else [0, 1])\n');
    assert.strictEqual(await runExamples(fakeCrawler(twoSumExamples, asked), {
      activeEditor: () => editorOf(fs.readFileSync(solution(), 'utf8'), solution()), withProgress: (_title, task) => task(),
      showErrorMessage: (message) => { messages.push(message); }, folder: () => parent, interpreter: () => 'python3', output: () => output,
    }), 'passed', output.lines.join('\n'));
  });

  // BACKLOG P2-111: `SortedList`, `SortedDict` and `SortedSet` are given when the interpreter can import the package sortedcontainers; when it cannot, the line of
  // the `NameError` for one of them says what to install. Which of the two this machine's python3 does is asked of it, so that the spec says the same on either
  // machine — and one title for both halves says nowhere which ran: the half it took is printed to the run's log before its first run (`lineOfTheHalf` of
  // ./packageHalf; BACKLOG INFRA-202).
  test('a real python3: a solution that uses sortedcontainers without importing it passes when the interpreter has the package, and each line of its failure says what to install when it has not (P2-111)', async function (this: Mocha.Context) {
    if (!hasPython3) {
      this.skip();
    }
    this.timeout(20_000);
    const hasPackage = spawnSync('python3', ['-c', 'import sortedcontainers'], { timeout: 5000 }).status === 0;
    console.log(lineOfTheHalf(hasPackage));
    fs.writeFileSync(solution(), `${twoSumHeader}class Solution:\n    def twoSum(self, nums: List[int], target: int) -> List[int]:\n`
      + '        assert list(SortedList([3, 1, 2])) == [1, 2, 3] and list(SortedDict(b=2, a=1)) == ["a", "b"] and sorted(SortedSet([3, 1, 1])) == [1, 3]\n'
      + '        seen = {}\n        for i, n in enumerate(nums):\n            if target - n in seen:\n                return [seen[target - n], i]\n            seen[n] = i\n');
    assert.strictEqual(await runExamples(fakeCrawler(twoSumExamples, asked), real(solution())), hasPackage ? 'passed' : 'failed', output.lines.join('\n'));
    assert.deepStrictEqual(output.lines.slice(1), hasPackage ? ['PASS example 1', 'PASS example 2', 'PASS example 3', '3/3 examples passed'] : [
      ...[1, 2, 3].map((at) => `FAIL example ${at}: raised NameError: name 'SortedList' is not defined. The package sortedcontainers cannot be imported by this interpreter: pip install sortedcontainers`),
      '0/3 examples passed',
    ]);
  });

  /** Deps that start a real `python3` on the saved Python file at `fileName`, as the other specs' fakes do not. */
  function real(fileName: string): RunExamplesDeps {
    return {
      activeEditor: () => editorOf(fs.readFileSync(fileName, 'utf8'), fileName),
      withProgress: (_title, task) => task(),
      showErrorMessage: (message) => { messages.push(message); },
      folder: () => parent, interpreter: () => 'python3', output: () => output,
    };
  }

  // BACKLOG P2-88: the calls of each example of a design problem run in order on one instance, which the first call makes
  test('a real python3 on a design problem, LRU Cache as LeetCode answered it: the calls run in order; a failure names its call and ends the example; a call that raises; no class of the problem', async function (this: Mocha.Context) {
    if (!hasPython3) {
      this.skip();
    }
    this.timeout(20_000);
    const file = path.join(parent, 'lru_cache.py');
    const header = 'r"""\n146. LRU Cache\nURL: https://leetcode.com/problems/lru-cache/\n"""\n';
    const run = (body: string): Promise<RunOutcome> => { fs.writeFileSync(file, header + body); return runExamples(capturedCrawler('lru-cache'), real(file)); };
    assert.strictEqual(await run('class LRUCache:\n    def __init__(self, capacity):\n        self.capacity, self.values, self.order = capacity, {}, []\n\n'
      + '    def get(self, key):\n        print("get", key)\n        if key not in self.values:\n            return -1\n        self.order.remove(key)\n        self.order.append(key)\n        return self.values[key]\n\n'
      + '    def put(self, key, value):\n        print("put", key)\n        self.order.append(key)\n        self.values[key] = value\n        if len(self.values) > self.capacity:\n            del self.values[self.order.pop(0)]\n'), 'passed', output.lines.join('\n'));
    assert.deepStrictEqual(output.lines.slice(1, 3), ['PASS example 1', '1/1 examples passed']);
    assert.deepStrictEqual(output.lines.slice(4), ['put 1', 'put 2', 'get 1', 'put 3', 'get 2', 'put 4', 'get 1', 'get 3', 'get 4']);
    // Call 4 fails: the calls after it are not made, as what the solution printed says
    assert.strictEqual(await run('class LRUCache:\n    def __init__(self, capacity):\n        pass\n\n    def get(self, key):\n        print("get", key)\n        return 0\n\n'
      + '    def put(self, key, value):\n        print("put", key)\n'), 'failed');
    assert.deepStrictEqual(output.lines.slice(1), ['FAIL example 1, call 4 (get): got 0, expected 1', '0/1 examples passed', '--- printed by the solution ---', 'put 1', 'put 2', 'get 1']);
    assert.strictEqual(await run('class LRUCache:\n    def __init__(self, capacity):\n        pass\n\n    def get(self, key):\n        return -1\n\n    def put(self, key, value):\n        raise KeyError(key)\n'), 'failed');
    assert.strictEqual(output.lines[1], 'FAIL example 1, call 2 (put): raised KeyError: 1');
    assert.strictEqual(await run('class Solution:\n    pass\n'), 'failed');
    assert.deepStrictEqual(output.lines.slice(1), [`ERROR the file ${file} has no class LRUCache`]);
    assert.deepStrictEqual(messages, []);
  });

  test('a real python3 on a design problem of two examples: each makes its own instance, as the second\'s pass says (P2-88)', async function (this: Mocha.Context) {
    if (!hasPython3) {
      this.skip();
    }
    this.timeout(20_000);
    const file = path.join(parent, 'min_stack.py');
    fs.writeFileSync(file, 'r"""\n155. Min Stack\nURL: https://leetcode.com/problems/min-stack/\n"""\nclass MinStack:\n'
      + '    def __init__(self):\n        self.items, self.least = [], []\n\n    def push(self, val):\n        self.items.append(val)\n        self.least.append(min(val, self.least[-1]) if self.least else val)\n\n'
      + '    def pop(self):\n        self.least.pop()\n        return self.items.pop()\n\n    def top(self):\n        return self.items[-1]\n\n    def getMin(self):\n        return self.least[-1]\n');
    assert.strictEqual(await runExamples(fakeCrawler(minStackExamples, asked), real(file)), 'passed', output.lines.join('\n'));
    // pop returns what it popped, as many write it: a method LeetCode says returns nothing is not compared with the None of its output
    // The first example leaves [-2, 0] in its instance: made on it, the second example's getMin would give -2 where -1 is expected
    assert.deepStrictEqual(output.lines.slice(1), ['PASS example 1', 'PASS example 2', '2/2 examples passed']);
  });

  // BACKLOG P2-182: a method that returns nothing and changes an argument in place — LeetCode's `metaData` names the argument, and the runner compares it after the call
  test('a real python3 on a problem whose method returns nothing, Rotate Array as LeetCode answered it: the argument is compared after the call; one that leaves it alone fails', async function (this: Mocha.Context) {
    if (!hasPython3) {
      this.skip();
    }
    this.timeout(20_000);
    const file = path.join(parent, 'rotate_array.py');
    const header = 'r"""\n189. Rotate Array\nURL: https://leetcode.com/problems/rotate-array/\n"""\n';
    const run = (body: string): Promise<RunOutcome> => { fs.writeFileSync(file, header + body); return runExamples(capturedCrawler('rotate-array'), real(file)); };
    assert.strictEqual(await run('class Solution:\n    def rotate(self, nums: List[int], k: int) -> None:\n        print("given", nums)\n'
      + '        k %= len(nums)\n        nums[:] = nums[len(nums) - k:] + nums[:len(nums) - k]\n'), 'passed', output.lines.join('\n'));
    // Each example's argument is built anew, as what the solution printed says: the first example's turn does not reach the second
    assert.deepStrictEqual(output.lines.slice(1), [
      'PASS example 1', 'PASS example 2', '2/2 examples passed', '--- printed by the solution ---', 'given [1, 2, 3, 4, 5, 6, 7]', 'given [-1, -100, 3, 99]',
    ]);
    // Rebinding the name leaves the argument as it was, as LeetCode refuses it: what the method returned instead is not looked at
    assert.strictEqual(await run('class Solution:\n    def rotate(self, nums: List[int], k: int) -> None:\n        nums = nums[len(nums) - k:] + nums[:len(nums) - k]\n'
      + '        return nums\n'), 'failed');
    assert.deepStrictEqual(output.lines.slice(1), [
      'FAIL example 1: got [1,2,3,4,5,6,7], expected [5,6,7,1,2,3,4]', 'FAIL example 2: got [-1,-100,3,99], expected [3,99,-1,-100]', '0/2 examples passed',
    ]);
    assert.deepStrictEqual(messages, []);
  });

  test('a real python3 on a problem whose method returns nothing and takes four parameters, Merge Sorted Array as LeetCode answered it: the argument LeetCode names is the one compared', async function (this: Mocha.Context) {
    if (!hasPython3) {
      this.skip();
    }
    this.timeout(20_000);
    const file = path.join(parent, 'merge_sorted_array.py');
    fs.writeFileSync(file, 'r"""\n88. Merge Sorted Array\nURL: https://leetcode.com/problems/merge-sorted-array/\n"""\nclass Solution:\n'
      + '    def merge(self, nums1: List[int], m: int, nums2: List[int], n: int) -> None:\n        while m and n:\n            if nums1[m - 1] > nums2[n - 1]:\n'
      + '                nums1[m + n - 1] = nums1[m - 1]\n                m -= 1\n            else:\n                nums1[m + n - 1] = nums2[n - 1]\n                n -= 1\n        nums1[:n] = nums2[:n]\n');
    assert.strictEqual(await runExamples(capturedCrawler('merge-sorted-array'), real(file)), 'passed', output.lines.join('\n'));
    assert.deepStrictEqual(output.lines.slice(1), ['PASS example 1', 'PASS example 2', 'PASS example 3', '3/3 examples passed']);
  });

  // BACKLOG P2-194: a method that returns how many first elements of an argument count — Remove Duplicates from Sorted Array as LeetCode answered it: the number and those elements, in order
  test('a real python3 on a problem whose method returns how many first elements of an argument count, Remove Duplicates from Sorted Array as LeetCode answered it: the number and those elements are compared, in order', async function (this: Mocha.Context) {
    if (!hasPython3) {
      this.skip();
    }
    this.timeout(20_000);
    const file = path.join(parent, 'remove_duplicates.py');
    const header = 'r"""\n26. Remove Duplicates from Sorted Array\nURL: https://leetcode.com/problems/remove-duplicates-from-sorted-array/\n"""\n';
    const run = (body: string): Promise<RunOutcome> => { fs.writeFileSync(file, header + body); return runExamples(capturedCrawler('remove-duplicates-from-sorted-array'), real(file)); };
    // The distinct values written over the first elements: what stands past them is not compared
    assert.strictEqual(await run('class Solution:\n    def removeDuplicates(self, nums: List[int]) -> int:\n        k = 0\n        for value in nums:\n'
      + '            if k == 0 or nums[k - 1] != value:\n                nums[k] = value\n                k += 1\n        return k\n'), 'passed', output.lines.join('\n'));
    assert.deepStrictEqual(output.lines.slice(1), ['PASS example 1', 'PASS example 2', '2/2 examples passed']);
    // The right number, the right values in another order: this judge sorts nothing, so it fails
    assert.strictEqual(await run('class Solution:\n    def removeDuplicates(self, nums: List[int]) -> int:\n        distinct = sorted(set(nums), reverse=True)\n'
      + '        nums[:len(distinct)] = distinct\n        return len(distinct)\n'), 'failed');
    assert.deepStrictEqual(output.lines.slice(1), [
      'FAIL example 1: got [2,[2,1]], expected [2,[1,2]]', 'FAIL example 2: got [5,[4,3,2,1,0]], expected [5,[0,1,2,3,4]]', '0/2 examples passed',
    ]);
    // The right number, the argument left as it was: its first elements are compared, and fail
    assert.strictEqual(await run('class Solution:\n    def removeDuplicates(self, nums: List[int]) -> int:\n        return len(set(nums))\n'), 'failed');
    assert.deepStrictEqual(output.lines.slice(1), [
      'FAIL example 1: got [2,[1,1]], expected [2,[1,2]]', 'FAIL example 2: got [5,[0,0,1,1,1]], expected [5,[0,1,2,3,4]]', '0/2 examples passed',
    ]);
    // BACKLOG P2-351: the argument cut to the distinct values, and a number that is no int returned — a float equal to the one expected, a bool, nothing. LeetCode's typed judge
    // refuses each; the float passed while every element was compared
    const cut = 'class Solution:\n    def removeDuplicates(self, nums: List[int]) -> int:\n        nums[:] = sorted(set(nums))\n';
    assert.strictEqual(await run(cut + '        return float(len(nums))\n'), 'failed');
    assert.deepStrictEqual(output.lines.slice(1), [
      'FAIL example 1: returned 2.0, expected the whole number 2', 'FAIL example 2: returned 5.0, expected the whole number 5', '0/2 examples passed',
    ]);
    assert.strictEqual(await run(cut + '        return len(nums) > 0\n'), 'failed');
    assert.deepStrictEqual(output.lines.slice(1), [
      'FAIL example 1: returned true, expected the whole number 2', 'FAIL example 2: returned true, expected the whole number 5', '0/2 examples passed',
    ]);
    assert.strictEqual(await run(cut), 'failed');
    assert.deepStrictEqual(output.lines.slice(1), [
      'FAIL example 1: returned null, expected the whole number 2', 'FAIL example 2: returned null, expected the whole number 5', '0/2 examples passed',
    ]);
    // BACKLOG P2-362: a whole number of another type — numpy's int64, for which this file's class stands, numpy not being installed — counts as the int its __index__ gives: the
    // examples pass where the return was refused as no int, and another number fails as an int's does, shown as that int. The class is to keep having no __eq__ and no __repr__:
    // compared as it is, it is equal to no number, so a runner that compares it as it is fails here, and its line would hold an address
    const count = 'class Count:\n    def __init__(self, value):\n        self.value = value\n\n    def __index__(self):\n        return self.value\n\n\n';
    assert.strictEqual(await run(count + cut + '        return Count(len(nums))\n'), 'passed', output.lines.join('\n'));
    assert.deepStrictEqual(output.lines.slice(1), ['PASS example 1', 'PASS example 2', '2/2 examples passed']);
    assert.strictEqual(await run(count + cut + '        return Count(len(nums) + 1)\n'), 'failed');
    assert.deepStrictEqual(output.lines.slice(1), [
      'FAIL example 1: got [3,[1,2]], expected [2,[1,2]]', 'FAIL example 2: got [6,[0,1,2,3,4]], expected [5,[0,1,2,3,4]]', '0/2 examples passed',
    ]);
    // An __index__ that gives no int, or raises: a TypeError — Python's, for a value that is no int, or the __index__'s own — refuses the example by the line that names what was
    // returned, as a return with no __index__ is refused; another exception is this example's raised line, and the next example runs. The class says itself in its repr, for that line
    const indexed = (body: string): string => `class Count:\n    def __repr__(self):\n        return "Count()"\n\n    def __index__(self):\n        ${body}\n\n\n`;
    for (const body of ['return 2.0', 'raise TypeError("no")']) {
      assert.strictEqual(await run(indexed(body) + cut + '        return Count()\n'), 'failed', body);
      assert.deepStrictEqual(output.lines.slice(1), [
        'FAIL example 1: returned Count(), expected the whole number 2', 'FAIL example 2: returned Count(), expected the whole number 5', '0/2 examples passed',
      ], body);
    }
    assert.strictEqual(await run(indexed('raise ValueError("why")') + cut + '        return Count()\n'), 'failed');
    assert.deepStrictEqual(output.lines.slice(1), ['FAIL example 1: raised ValueError: why', 'FAIL example 2: raised ValueError: why', '0/2 examples passed']);
    assert.deepStrictEqual(messages, []);
  });

  // BACKLOG P2-194: … and Remove Element, whose judge sorts the elements it compares: an order other than the one its Output: line states passes
  test('a real python3 on Remove Element as LeetCode answered it: the number and those elements are compared sorted, as its judge sorts them; a solution that leaves the argument as it was fails', async function (this: Mocha.Context) {
    if (!hasPython3) {
      this.skip();
    }
    this.timeout(20_000);
    const file = path.join(parent, 'remove_element.py');
    const header = 'r"""\n27. Remove Element\nURL: https://leetcode.com/problems/remove-element/\n"""\n';
    const run = (body: string): Promise<RunOutcome> => { fs.writeFileSync(file, header + body); return runExamples(capturedCrawler('remove-element'), real(file)); };
    // The values kept in their order: [0,1,3,0,4] where example 2 states [0,1,4,0,3]
    assert.strictEqual(await run('class Solution:\n    def removeElement(self, nums: List[int], val: int) -> int:\n        k = 0\n        for value in nums:\n'
      + '            if value != val:\n                nums[k] = value\n                k += 1\n        print(nums[:k])\n        return k\n'), 'passed', output.lines.join('\n'));
    assert.deepStrictEqual(output.lines.slice(1), ['PASS example 1', 'PASS example 2', '2/2 examples passed', '--- printed by the solution ---', '[2, 2]', '[0, 1, 3, 0, 4]']);
    // The right number, the argument left as it was
    assert.strictEqual(await run('class Solution:\n    def removeElement(self, nums: List[int], val: int) -> int:\n        return len(nums) - nums.count(val)\n'), 'failed');
    assert.deepStrictEqual(output.lines.slice(1), [
      'FAIL example 1: got [2,[2,3]], expected [2,[2,2]]', 'FAIL example 2: got [5,[0,1,2,2,3]], expected [5,[0,0,1,3,4]]', '0/2 examples passed',
    ]);
    // A number other than the one expected fails, whatever the elements
    assert.strictEqual(await run('class Solution:\n    def removeElement(self, nums: List[int], val: int) -> int:\n        nums[:] = [n for n in nums if n != val] + [val]\n        return len(nums)\n'), 'failed');
    assert.deepStrictEqual(output.lines.slice(1), [
      'FAIL example 1: got [3,[2,2,3]], expected [2,[2,2]]', 'FAIL example 2: got [6,[0,0,1,2,3,4]], expected [5,[0,0,1,3,4]]', '0/2 examples passed',
    ]);
    // BACKLOG P2-351: nothing returned, and an argument whose items cannot be sorted against each other: the line says what was returned — nothing is sorted for it
    assert.strictEqual(await run('class Solution:\n    def removeElement(self, nums: List[int], val: int) -> int:\n        nums[:] = [None, 1]\n'), 'failed');
    assert.deepStrictEqual(output.lines.slice(1), [
      'FAIL example 1: returned null, expected the whole number 2', 'FAIL example 2: returned null, expected the whole number 5', '0/2 examples passed',
    ]);
    assert.deepStrictEqual(messages, []);
  });

  // BACKLOG P2-193: the same where the argument changed in place is a linked list — Reorder List as LeetCode answered it: the list is read back from the nodes given, after the call
  test('a real python3 on a problem whose method returns nothing and changes a linked list, Reorder List as LeetCode answered it: the list is read back after the call; a new list returned in its place fails, and one that leaves the list with a cycle fails as a list with a cycle', async function (this: Mocha.Context) {
    if (!hasPython3) {
      this.skip();
    }
    this.timeout(20_000);
    const file = path.join(parent, 'reorder_list.py');
    const header = 'r"""\n143. Reorder List\nURL: https://leetcode.com/problems/reorder-list/\n"""\n';
    const run = (body: string): Promise<RunOutcome> => { fs.writeFileSync(file, header + body); return runExamples(capturedCrawler('reorder-list'), real(file)); };
    // The second half reversed and the two halves woven: the nodes given are linked anew, none made
    assert.strictEqual(await run('class Solution:\n    def reorderList(self, head: ListNode) -> None:\n        slow = fast = head\n        while fast.next and fast.next.next:\n'
      + '            slow, fast = slow.next, fast.next.next\n        tail, slow.next = slow.next, None\n        previous = None\n        while tail:\n'
      + '            tail.next, previous, tail = previous, tail, tail.next\n        first, second = head, previous\n        while second:\n'
      + '            first.next, second.next, first, second = second, first.next, first.next, second.next\n'), 'passed', output.lines.join('\n'));
    assert.deepStrictEqual(output.lines.slice(1), ['PASS example 1', 'PASS example 2', '2/2 examples passed']);
    // A chain of new nodes returned, the nodes given left as they were: what is read back is the list given, as LeetCode names the parameter it does
    // — what the method returned is not looked at
    assert.strictEqual(await run('class Solution:\n    def reorderList(self, head):\n        return ListNode(1, ListNode(4, ListNode(2, ListNode(3))))\n'), 'failed');
    assert.deepStrictEqual(output.lines.slice(1), [
      'FAIL example 1: got [1,2,3,4], expected [1,4,2,3]', 'FAIL example 2: got [1,2,3,4,5], expected [1,5,2,4,3]', '0/2 examples passed',
    ]);
    // BACKLOG P2-360: the passing solution with one assignment left out — the first half's last node is not cut off from the second half, `slow.next = None`.
    // The nodes given are linked anew and left so that the list read back from the one given reaches a node twice: the line names a list, not a return the
    // method does not make, and the next example runs
    assert.strictEqual(await run('class Solution:\n    def reorderList(self, head: ListNode) -> None:\n        slow = fast = head\n        while fast.next and fast.next.next:\n'
      + '            slow, fast = slow.next, fast.next.next\n        tail = slow.next\n        previous = None\n        while tail:\n'
      + '            tail.next, previous, tail = previous, tail, tail.next\n        first, second = head, previous\n        while second:\n'
      + '            first.next, second.next, first, second = second, first.next, first.next, second.next\n'), 'failed', output.lines.join('\n'));
    assert.deepStrictEqual(output.lines.slice(1), [
      'FAIL example 1: raised ValueError: the linked list has a cycle', 'FAIL example 2: raised ValueError: the linked list has a cycle', '0/2 examples passed',
    ]);
    assert.deepStrictEqual(messages, []);
  });

  // BACKLOG P2-193: … and a tree — Flatten Binary Tree to Linked List as LeetCode answered it: the tree is read back after the call, a child that is missing as null
  test('a real python3 on a problem whose method returns nothing and changes a tree, Flatten Binary Tree to Linked List as LeetCode answered it: the tree is read back after the call; one left as it was fails, and one with its left pointers kept fails as a tree with a cycle', async function (this: Mocha.Context) {
    if (!hasPython3) {
      this.skip();
    }
    this.timeout(20_000);
    const file = path.join(parent, 'flatten.py');
    const header = 'r"""\n114. Flatten Binary Tree to Linked List\nURL: https://leetcode.com/problems/flatten-binary-tree-to-linked-list/\n"""\n';
    const run = (body: string): Promise<RunOutcome> => { fs.writeFileSync(file, header + body); return runExamples(capturedCrawler('flatten-binary-tree-to-linked-list'), real(file)); };
    // Each subtree flattened by its own call, its left chain moved under its root on the right and the right subtree hung on at its end
    assert.strictEqual(await run('class Solution:\n    def flatten(self, root: TreeNode) -> None:\n        if root is None:\n            return\n'
      + '        self.flatten(root.left)\n        self.flatten(root.right)\n        right = root.right\n        root.right = root.left\n'
      + '        root.left = None\n        node = root\n        while node.right:\n            node = node.right\n        node.right = right\n'), 'passed', output.lines.join('\n'));
    assert.deepStrictEqual(output.lines.slice(1), ['PASS example 1', 'PASS example 2', 'PASS example 3', '3/3 examples passed']);
    // A chain of new nodes returned, right for the first example, the tree given left as it was: what is read back is the tree given. The empty tree and the
    // one node are flattened by doing nothing — the first example alone tells
    assert.strictEqual(await run('class Solution:\n    def flatten(self, root):\n        chain = None\n        for value in reversed([1, 2, 3, 4, 5, 6]):\n'
      + '            chain = TreeNode(value, None, chain)\n        return chain\n'), 'failed');
    assert.deepStrictEqual(output.lines.slice(1), [
      'FAIL example 1: got [1,2,5,3,4,null,6], expected [1,null,2,null,3,null,4,null,5,null,6]', 'PASS example 2', 'PASS example 3', '2/3 examples passed',
    ]);
    // BACKLOG P2-302: the chain linked in pre-order on right, the left pointers left as they were — a node is reached twice when the tree is read back, and the
    // line names a tree, not a return the method does not make
    assert.strictEqual(await run('class Solution:\n    def flatten(self, root):\n        order = []\n        stack = [root] if root else []\n'
      + '        while stack:\n            node = stack.pop()\n            order.append(node)\n            stack.extend(child for child in (node.right, node.left) if child)\n'
      + '        for node, following in zip(order, order[1:]):\n            node.right = following\n'), 'failed');
    assert.deepStrictEqual(output.lines.slice(1), [
      'FAIL example 1: raised ValueError: the tree has a cycle', 'PASS example 2', 'PASS example 3', '2/3 examples passed',
    ]);
    assert.deepStrictEqual(messages, []);
  });

  // BACKLOG P2-87: the runner written from a captured answer for a problem of linked lists — the lists are built by their helper, and the return is read back by its own
  test('a real python3 on a problem of linked lists, Add Two Numbers as LeetCode answered it: the lists are built and the return read back; a solution that passes, one that fails, and one that returns a list with a cycle fails as a list with a cycle', async function (this: Mocha.Context) {
    if (!hasPython3) {
      this.skip();
    }
    this.timeout(20_000);
    const file = path.join(parent, 'add_two_numbers.py');
    const header = 'r"""\n2. Add Two Numbers\nURL: https://leetcode.com/problems/add-two-numbers/\n"""\n';
    const run = (body: string): Promise<RunOutcome> => { fs.writeFileSync(file, header + body); return runExamples(capturedCrawler('add-two-numbers'), real(file)); };
    assert.strictEqual(await run('class Solution:\n    def addTwoNumbers(self, l1: ListNode, l2: ListNode) -> ListNode:\n        head = node = ListNode()\n'
      + '        carry = 0\n        while l1 or l2 or carry:\n            if l1:\n                carry += l1.val\n                l1 = l1.next\n'
      + '            if l2:\n                carry += l2.val\n                l2 = l2.next\n            node.next = ListNode(carry % 10)\n            node, carry = node.next, carry // 10\n'
      + '        return head.next\n'), 'passed', output.lines.join('\n'));
    assert.deepStrictEqual(output.lines.slice(1), ['PASS example 1', 'PASS example 2', 'PASS example 3', '3/3 examples passed']);
    // No carry is kept from one digit to the next: in the first example 4 + 6 gives its 0, but the digit after is 7 where 8 is expected; in the third four 9s come out 8s and the last digit is missing
    assert.strictEqual(await run('class Solution:\n    def addTwoNumbers(self, l1, l2):\n        head = node = ListNode()\n'
      + '        while l1 or l2:\n            total = (l1.val if l1 else 0) + (l2.val if l2 else 0)\n            node.next = ListNode(total % 10)\n'
      + '            node = node.next\n            l1 = l1.next if l1 else None\n            l2 = l2.next if l2 else None\n        return head.next\n'), 'failed');
    assert.deepStrictEqual(output.lines.slice(1), [
      'FAIL example 1: got [7,0,7], expected [7,0,8]', 'PASS example 2', 'FAIL example 3: got [8,8,8,8,9,9,9], expected [8,9,9,9,0,0,0,1]', '1/3 examples passed',
    ]);
    // A list where a linked list is expected: the helper that reads the return back raises, and the example is a FAIL
    assert.strictEqual(await run('class Solution:\n    def addTwoNumbers(self, l1, l2):\n        return [7, 0, 8]\n'), 'failed');
    assert.deepStrictEqual(output.lines.slice(1), [
      'FAIL example 1: raised AttributeError: \'list\' object has no attribute \'val\'', 'FAIL example 2: raised AttributeError: \'list\' object has no attribute \'val\'',
      'FAIL example 3: raised AttributeError: \'list\' object has no attribute \'val\'', '0/3 examples passed',
    ]);
    // BACKLOG P2-425: a list returned whose last node links back to its first — a node is reached twice as the return is read back, and the line names the
    // list as a list with a cycle, where a walk with no such check would not end; each example runs
    assert.strictEqual(await run('class Solution:\n    def addTwoNumbers(self, l1, l2):\n        head = ListNode(7, ListNode(0, ListNode(8)))\n'
      + '        head.next.next.next = head\n        return head\n'), 'failed', output.lines.join('\n'));
    assert.deepStrictEqual(output.lines.slice(1), [
      'FAIL example 1: raised ValueError: the linked list has a cycle', 'FAIL example 2: raised ValueError: the linked list has a cycle',
      'FAIL example 3: raised ValueError: the linked list has a cycle', '0/3 examples passed',
    ]);
    assert.deepStrictEqual(messages, []);
  });

  // BACKLOG P2-87: … and for a problem of trees — the tree is built by its helper from LeetCode's list, a missing node included, and the return is a value
  test('a real python3 on a problem of trees, Binary Tree Maximum Path Sum as LeetCode answered it: the tree is built with its missing nodes; a solution that passes, and one that fails', async function (this: Mocha.Context) {
    if (!hasPython3) {
      this.skip();
    }
    this.timeout(20_000);
    const file = path.join(parent, 'max_path_sum.py');
    const header = 'r"""\n124. Binary Tree Maximum Path Sum\nURL: https://leetcode.com/problems/binary-tree-maximum-path-sum/\n"""\n';
    const run = (body: string): Promise<RunOutcome> => { fs.writeFileSync(file, header + body); return runExamples(capturedCrawler('binary-tree-maximum-path-sum'), real(file)); };
    assert.strictEqual(await run('class Solution:\n    def maxPathSum(self, root: Optional[TreeNode]) -> int:\n        best = float("-inf")\n\n'
      + '        def visit(node):\n            nonlocal best\n            if node is None:\n                return 0\n'
      + '            left, right = max(visit(node.left), 0), max(visit(node.right), 0)\n            best = max(best, node.val + left + right)\n'
      + '            return node.val + max(left, right)\n\n        visit(root)\n        return best\n'), 'passed', output.lines.join('\n'));
    assert.deepStrictEqual(output.lines.slice(1), ['PASS example 1', 'PASS example 2', '2/2 examples passed']);
    // Every path is taken to pass through the root, which LeetCode's description says it need not: the second example's best path hangs under 20
    assert.strictEqual(await run('class Solution:\n    def maxPathSum(self, root):\n        def gain(node):\n            if node is None:\n'
      + '                return 0\n            return node.val + max(gain(node.left), gain(node.right), 0)\n'
      + '        return root.val + max(gain(root.left), 0) + max(gain(root.right), 0)\n'), 'failed');
    assert.deepStrictEqual(output.lines.slice(1), ['PASS example 1', 'FAIL example 2: got 34, expected 42', '1/2 examples passed']);
    assert.deepStrictEqual(messages, []);
  });

  test('a real python3 whose solution prints more than is kept: the first 100000 characters, and a line that says so', async function (this: Mocha.Context) {
    if (!hasPython3) {
      this.skip();
    }
    this.timeout(20_000);
    fs.writeFileSync(solution(), `${twoSumHeader}class Solution:\n    def twoSum(self, nums, target):\n        print("x" * 60000)\n        return [0, 1]\n`);
    await runExamples(fakeCrawler(twoSumExamples, asked), {
      activeEditor: () => editorOf(fs.readFileSync(solution(), 'utf8'), solution()), withProgress: (_title, task) => task(),
      showErrorMessage: (message) => { messages.push(message); }, folder: () => parent, interpreter: () => 'python3', output: () => output,
    });
    const at = output.lines.indexOf('--- printed by the solution ---');
    assert.deepStrictEqual(output.lines.slice(at + 1).map((line) => line.length), [60000, 39999, 49]);
    assert.strictEqual(output.lines[output.lines.length - 1], '(cut: only the first 100000 characters are shown)');
  });

  // INFRA-211. Python's text mode ends a line with `\r\n` on Windows, which read 39998 there for the 39999 above (CI run 47095637443): a line break
  // counts one character on every system. Written as bytes, so that macOS and Linux get the `\r\n` too — its `\r` flushed alone, then 0.2 s before
  // its `\n`, so that the two come in chunks of their own where the pipe gives them so
  test('a real python3 whose solution prints lines ended by \\r\\n: each line break counts one character of the 100000', async function (this: Mocha.Context) {
    if (!hasPython3) {
      this.skip();
    }
    this.timeout(20_000);
    const write = '        sys.stdout.buffer.write(b"x" * 60000 + b"\\r")\n        sys.stdout.buffer.flush()\n        time.sleep(0.2)\n'
      + '        sys.stdout.buffer.write(b"\\n")\n        sys.stdout.buffer.flush()\n';
    fs.writeFileSync(solution(), `${twoSumHeader}import sys\nimport time\nclass Solution:\n    def twoSum(self, nums, target):\n${write}        return [0, 1]\n`);
    await runExamples(fakeCrawler(twoSumExamples, asked), {
      activeEditor: () => editorOf(fs.readFileSync(solution(), 'utf8'), solution()), withProgress: (_title, task) => task(),
      showErrorMessage: (message) => { messages.push(message); }, folder: () => parent, interpreter: () => 'python3', output: () => output,
    });
    const at = output.lines.indexOf('--- printed by the solution ---');
    assert.deepStrictEqual(output.lines.slice(at + 1).map((line) => line.length), [60000, 39999, 49]);
    assert.ok(output.lines.every((line) => !line.includes('\r')), 'no line holds a \\r');
  });

  test('a real python3 stopped at the time limit', async function (this: Mocha.Context) {
    if (!hasPython3) {
      this.skip();
    }
    // The control's start of Python is in the budget too (INFRA-73)
    this.timeout(30_000);
    // Where Python writes no bytecode even with nothing set, the folder read below would prove nothing (INFRA-73)
    if (!writesBytecodeWithNothingSet(parent)) {
      this.skip();
    }
    // The folder of the solution is read after the run (INFRA-72), the two variables set around the wrapper (P2-303)
    await withBytecodeVariablesSet(path.join(parent, 'bytecode'), () => bytecodeByDefault(async () => {
      fs.writeFileSync(solution(), `${twoSumHeader}${printsWhatItSaw}class Solution:\n    def twoSum(self, nums, target):\n        while True:\n            pass\n`);
      const outcome = await runExamples(fakeCrawler(twoSumExamples, asked), {
        activeEditor: () => editorOf(fs.readFileSync(solution(), 'utf8'), solution()), withProgress: (_title, task) => task(),
        showErrorMessage: (message) => { messages.push(message); }, folder: () => parent, interpreter: () => 'python3', output: () => output, timeLimitMs: 3000,
      });
      assert.strictEqual(outcome, 'not-run');
      // What the run's Python printed before it was stopped: it saw neither variable (P2-303). The line needs Python started and the solution imported
      // within the limit, so the limit is 3 s, not 1.5 s as before P2-303
      assert.deepStrictEqual(output.lines.slice(1), ['Python was stopped after 3 seconds: the examples did not finish in time.', '--- printed by the solution ---', sawNeither]);
      assert.deepStrictEqual(fs.readdirSync(parent), ['two_sum.py']);
    }));
  });
});
