import { spawnSync } from 'child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RunnableCases, runnerScript } from '../../../text/runnerScript';

// BACKLOG P2-111. The names LeetCode's prelude gives a solution that are not the standard library's, run by a real `python3` where the machine has one — as P2-87's
// pythonReads.test.ts has one read its texts. `SortedList`, `SortedDict` and `SortedSet` are given when the interpreter can import the package sortedcontainers, and not
// when it cannot: a `NameError` for one of them then ends with what to install. And `bisect` is the module. The unit specs of the script's text pin its lines
// (runnerScript.test.ts); these run them.

/** Whether `python3` can be started on this machine. */
const hasPython3 = spawnSync('python3', ['--version'], { timeout: 5000 }).status === 0;
/** Whether this machine's `python3` can import the package sortedcontainers: by it a spec says which of the guard's two branches the interpreter as it is takes. */
const hasPackage = hasPython3 && spawnSync('python3', ['-c', 'import sortedcontainers'], { timeout: 5000 }).status === 0;

/** A package named `sortedcontainers` that sorts as the real one does: first on Python's path, it is the one imported, on a machine whose interpreter has the real one too. */
const INSTALLED = [
  'class SortedDict(dict):',
  '    def __init__(self, **values):',
  '        dict.__init__(self, sorted(values.items()))',
  '',
  '',
  'class SortedList(list):',
  '    STAND_IN = True',
  '',
  '    def __init__(self, values=()):',
  '        list.__init__(self, sorted(values))',
  '',
  '',
  'class SortedSet(set):',
  '    pass',
  '',
].join('\n');
/** A package named `sortedcontainers` that cannot be imported, as one that is not installed cannot be: for a machine whose interpreter has the real one. */
const NOT_INSTALLED = 'raise ModuleNotFoundError("No module named \'sortedcontainers\'", name="sortedcontainers")\n';
/** A package named `sortedcontainers` that raises an error of another type as it is imported: an install that is broken. */
const BROKEN = 'raise RuntimeError("broken install")\n';

/** The end of the line a `NameError` for `name`, one of the package's, gets: the last line of the traceback, then what to install. */
const missing = (name: string): string => `name '${name}' is not defined. The package sortedcontainers cannot be imported by this interpreter: pip install sortedcontainers`;

/** A problem of one method, `order`, with one example and no arguments, whose output is what a solution makes of the three names. */
const ORDER: RunnableCases = { kind: 'cases', method: 'order', returns: 'value', examples: [{ arguments: [], expected: '[[1, 2, 3], ["a", "b"], [1, 3], True]' }] };
/** A problem of one method, `where`, with one example and no arguments. */
const WHERE: RunnableCases = { kind: 'cases', method: 'where', returns: 'value', examples: [{ arguments: [], expected: '[1, 1]' }] };
/** A design problem of one class, `Order`: the first call of its example makes it, the second is called on it. */
const DESIGN: RunnableCases = {
  kind: 'design', className: 'Order',
  examples: [[{ method: 'Order', arguments: [], returns: undefined, expected: 'None' }, { method: 'add', arguments: [{ name: 'value', expression: '1' }], returns: undefined, expected: 'None' }]],
};

/** A run of the runner: how Python ended — its exit code and its error output, empty when all went as the script means to —, the file of the solution, and the lines of its report. */
interface Run { readonly status: number | null; readonly stderr: string; readonly file: string; readonly lines: string[] }

/**
 * The runner's script of `cases` on the solution file of `solution`, started as the command starts it (src/runExamples.ts), with `pythonPath` first on Python's path
 * where one is given: how the run ended, and the lines of its report.
 */
function runRunner(cases: RunnableCases, solution: string, pythonPath: string | undefined): Run {
  const folder = mkdtempSync(join(tmpdir(), 'leetcode-runner-prelude-'));
  try {
    const file = join(folder, 'solution.py');
    const report = join(folder, 'report.txt');
    writeFileSync(file, solution);
    writeFileSync(join(folder, 'runner.py'), runnerScript(cases, file));
    const run = spawnSync('python3', [join(folder, 'runner.py'), report], {
      cwd: folder, encoding: 'utf8', timeout: 20_000, env: { ...process.env, PYTHONIOENCODING: 'utf-8', ...(pythonPath === undefined ? {} : { PYTHONPATH: pythonPath }) },
    });
    // The report's lines as on macOS and Linux: Python's text mode ends a line with `\r\n` on Windows (INFRA-185, CI run 47090259084), and the extension reads
    // either (`/\r?\n/`, src/runExamples.ts); elsewhere a `\r` stays in its line, and red.
    const reported = existsSync(report) ? readFileSync(report, 'utf8') : '';
    const text = process.platform === 'win32' ? reported.split('\r\n').join('\n') : reported;
    return { status: run.status, stderr: run.stderr, file, lines: existsSync(report) ? text.split('\n').slice(0, -1) : [] };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** A folder holding a package named `sortedcontainers` of `text`. */
function standIn(text: string): string {
  const folder = mkdtempSync(join(tmpdir(), 'leetcode-sortedcontainers-'));
  writeFileSync(join(folder, 'sortedcontainers.py'), text);
  return folder;
}

/** A site that reports an error, the problem whose script reports there, the solution that raises in it, and the lines of the report it gets by the file's path. */
const RAISES: readonly [site: string, cases: RunnableCases, solution: string, lines: (file: string) => string[]][] = [
  ['a method', ORDER, 'class Solution:\n    def order(self):\n        return list(SortedList([3, 1, 2]))\n', () => [`FAIL example 1: raised NameError: ${missing('SortedList')}`, '0/1 examples passed']],
  ['the file, as it is imported', ORDER, 'EMPTY = SortedDict()\n\n\nclass Solution:\n    def order(self):\n        return list(EMPTY)\n',
    (file) => [`ERROR the file ${file} could not be imported: NameError: ${missing('SortedDict')}`]],
  ['a call of a design problem', DESIGN, 'class Order:\n    def add(self, value):\n        self.values = SortedSet([value])\n',
    () => [`FAIL example 1, call 2 (add): raised NameError: ${missing('SortedSet')}`, '0/1 examples passed']],
];

describe.skipIf(!hasPython3)("a real python3 runs the runner on a solution that uses what LeetCode's prelude gives (P2-111)", () => {
  let installed: string;
  let notInstalled: string;
  let broken: string;
  beforeAll(() => {
    installed = standIn(INSTALLED);
    notInstalled = standIn(NOT_INSTALLED);
    broken = standIn(BROKEN);
  });
  afterAll(() => {
    for (const folder of [installed, notInstalled, broken]) {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  // Where the interpreter as it is cannot import the package, that is the run; where it can, the package that cannot be imported stands first on the path
  const withoutPackage = (): string | undefined => (hasPackage ? notInstalled : undefined);

  it('gives `SortedList`, `SortedDict` and `SortedSet` when the package can be imported: a solution that uses them without an import passes, and it is the package first on the path', () => {
    const run = runRunner(ORDER, 'class Solution:\n    def order(self):\n        return [list(SortedList([3, 1, 2])), list(SortedDict(b=2, a=1)), sorted(SortedSet([3, 1, 1])), SortedList.STAND_IN]\n', installed);
    expect([run.status, run.stderr], run.lines.join('\n')).toEqual([0, '']);
    expect(run.lines).toEqual(['PASS example 1', '1/1 examples passed']);
  });

  // The three sites that report an error: the call of a method, the file as it is imported, a call of a design problem
  it.each(RAISES)('gives nothing when the package cannot be imported: in %s a NameError for one of its names is raised, and its line ends with what to install', (_site, cases, solution, lines) => {
    const run = runRunner(cases, solution, withoutPackage());
    expect([run.status, run.stderr], run.lines.join('\n')).toEqual([1, '']);
    expect(run.lines).toEqual(lines(run.file));
  });

  // The guard passes over an ImportError alone: a package that is there and raises anything else is not passed over in silence
  it('does not pass over a package that raises an error of another type as it is imported: no example runs, and the line names that error', () => {
    const run = runRunner(ORDER, 'class Solution:\n    def order(self):\n        return list(SortedList([3, 1, 2]))\n', broken);
    expect([run.status, run.stderr], run.lines.join('\n')).toEqual([1, '']);
    expect(run.lines).toEqual([`ERROR the file ${run.file} could not be imported: RuntimeError: broken install`]);
  });

  it('ends no line with what to install for a NameError of another name, nor for an error of another type that carries the message of one', () => {
    const other = runRunner(ORDER, 'class Solution:\n    def order(self):\n        return list(NotGiven([3, 1, 2]))\n', withoutPackage());
    expect([other.status, other.lines]).toEqual([1, ["FAIL example 1: raised NameError: name 'NotGiven' is not defined", '0/1 examples passed']]);
    // An error of another type with the message of a NameError for one of the names: the type is read too
    const typed = runRunner(ORDER, 'class Solution:\n    def order(self):\n        raise TypeError("name \'SortedList\' is not defined")\n', withoutPackage());
    expect(typed.lines).toEqual(['FAIL example 1: raised TypeError: name \'SortedList\' is not defined', '0/1 examples passed']);
  });

  it('gives `bisect` as the module: `bisect.bisect_left` and a bare `bisect_left` both work', () => {
    const run = runRunner(WHERE, 'class Solution:\n    def where(self):\n        return [bisect.bisect_left([1, 3], 2), bisect_left([1, 3], 2)]\n', undefined);
    expect([run.status, run.stderr], run.lines.join('\n')).toEqual([0, '']);
    expect(run.lines).toEqual(['PASS example 1', '1/1 examples passed']);
  });

  // README says so: a bare bisect(a, x) is not supported
  it('and a bare `bisect(a, x)` is not supported: the module is called, and the example fails', () => {
    const run = runRunner(WHERE, 'class Solution:\n    def where(self):\n        return bisect([1, 3], 2)\n', undefined);
    // Python 3.12 and later add a hint to the message, ". Did you mean: 'bisect.bisect(...)'?" [read in CI run 46778249713,
    // ubuntu-latest's python3, 2026-12-02]; 3.10 writes none [executed, macOS]. Either is the module called; nothing else is.
    expect(run.status).toBe(1);
    expect(run.lines).toHaveLength(2);
    expect(run.lines[0]).toMatch(/^FAIL example 1: raised TypeError: 'module' object is not callable(\. Did you mean: 'bisect\.bisect\(\.\.\.\)'\?)?$/);
    expect(run.lines[1]).toBe('0/1 examples passed');
  });
});
