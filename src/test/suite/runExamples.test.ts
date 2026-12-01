/**
 * BACKLOG P1-11e. What "LeetCode: Run Examples" does behind its seam, `runExamples`: the file and the problem it runs, the script it writes and where,
 * the Python it starts, and what the Output channel says — with fakes for LeetCode, the editor, the messages, Python and the channel, and once with a
 * real `python3` on a real file, where the machine has one. Nothing here reaches LeetCode or waits for user input (CLAUDE.md, "UI seam").
 */
import * as assert from 'assert';
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import type Mocha from 'mocha';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { ExamplesCrawler, interpreterOf, PythonRun, pythonInterpreter, RunEditor, runExamples, runExamplesCommand, RunExamplesDeps, RunOutput } from '../../runExamples';
import type { LeetCodeCrawler, LeetCodeExamples, LeetCodeProblem } from '../../leetcodeCrawler';
import { LeetCodeError } from '../../leetcodeApi';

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
const hasPython3 = spawnSync('python3', ['--version']).status === 0;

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

  test('a failed request: `Error: …` with its cause, and Python is not started', async () => {
    const error = new LeetCodeError('network', 'Could not reach LeetCode.');
    assert.strictEqual(await runExamples(fakeCrawler(error, asked), deps(editorOf(twoSumHeader, solution()), ended(0))), 'fetch-failed');
    assert.deepStrictEqual(messages, ['Error: Could not reach LeetCode.']);
    assert.deepStrictEqual(started, []);
  });

  test('examples that cannot be run: the reason, and Python is not started', async () => {
    const design = { ...twoSumExamples, metaData: JSON.stringify({ classname: 'LRUCache', systemdesign: true, constructor: { params: [] }, methods: [] }) };
    assert.strictEqual(await runExamples(fakeCrawler(design, asked), deps(editorOf(twoSumHeader, solution()), ended(0))), 'refused');
    const typed = { ...twoSumExamples, metaData: twoSumExamples.metaData.replace('"integer"', '"Node"') };
    assert.strictEqual(await runExamples(fakeCrawler(typed, asked), deps(editorOf(twoSumHeader, solution()), ended(0))), 'refused');
    // A method that returns nothing changes its argument in place: not run, and the message names `void`, as README says (P2-96)
    const inPlace = JSON.stringify({ name: 'twoSum', params: [{ name: 'nums', type: 'integer[]' }, { name: 'target', type: 'integer' }], return: { type: 'void' } });
    assert.strictEqual(await runExamples(fakeCrawler({ ...twoSumExamples, metaData: inPlace }, asked), deps(editorOf(twoSumHeader, solution()), ended(0))), 'refused');
    assert.deepStrictEqual(messages, [
      'The examples of "two-sum" cannot be run: it is a design problem, whose examples call a class of their own, not Solution.',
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

  test('the interpreter: python3, as `python.defaultInterpreterPath` is not set in the test profile (no Python extension in it)', () => {
    assert.strictEqual(vscode.extensions.getExtension('ms-python.python'), undefined);
    assert.strictEqual(pythonInterpreter(), 'python3');
    assert.strictEqual(pythonInterpreter(vscode.Uri.file(solution())), 'python3');
  });

  test('the interpreter: the value the user set, the folder\'s before the workspace\'s before the user\'s; never the default', () => {
    const home = '/home/someone';
    assert.strictEqual(interpreterOf(undefined, undefined, home), 'python3');
    assert.strictEqual(interpreterOf({ defaultValue: 'python' }, undefined, home), 'python3');
    assert.strictEqual(interpreterOf({ defaultValue: 'python', globalValue: ' /usr/bin/python3.12 ' }, undefined, home), '/usr/bin/python3.12');
    assert.strictEqual(interpreterOf({ globalValue: '/g', workspaceValue: '/w' }, undefined, home), '/w');
    assert.strictEqual(interpreterOf({ globalValue: '/g', workspaceValue: '/w', workspaceFolderValue: '/f' }, undefined, home), '/f');
    assert.strictEqual(interpreterOf({ globalValue: '   ' }, undefined, home), 'python3');
    assert.strictEqual(interpreterOf({ globalValue: 3 }, undefined, home), 'python3');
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
    this.timeout(20_000);
    fs.writeFileSync(solution(), `${twoSumHeader}class Solution:\n    def twoSum(self, nums: List[int], target: int) -> List[int]:\n`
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
      '--- printed by the solution ---', 'called 9', 'called 6', 'called 6',
    ]);
    assert.deepStrictEqual(fs.readdirSync(parent), ['two_sum.py']);
    const missing = await runExamples(fakeCrawler(twoSumExamples, asked), { ...real, interpreter: () => path.join(parent, 'no-python') });
    assert.strictEqual(missing, 'not-run');
    assert.match(output.lines[1], /^Python could not be started \(.*no-python\): spawn .*ENOENT\./);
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

  test('a real python3 stopped at the time limit', async function (this: Mocha.Context) {
    if (!hasPython3) {
      this.skip();
    }
    this.timeout(20_000);
    fs.writeFileSync(solution(), `${twoSumHeader}class Solution:\n    def twoSum(self, nums, target):\n        while True:\n            pass\n`);
    const outcome = await runExamples(fakeCrawler(twoSumExamples, asked), {
      activeEditor: () => editorOf(fs.readFileSync(solution(), 'utf8'), solution()), withProgress: (_title, task) => task(),
      showErrorMessage: (message) => { messages.push(message); }, folder: () => parent, interpreter: () => 'python3', output: () => output, timeLimitMs: 1500,
    });
    assert.strictEqual(outcome, 'not-run');
    assert.deepStrictEqual(output.lines.slice(1), ['Python was stopped after 1.5 seconds: the examples did not finish in time.']);
    assert.deepStrictEqual(fs.readdirSync(parent), ['two_sum.py']);
  });
});
