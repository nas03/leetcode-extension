import { spawnSync } from 'child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { debugConfiguration } from '../../../text/debugConfiguration';
import { Literal, pythonLiteral } from '../../../text/literal';
import { RunnableCases, runnerScript } from '../../../text/runnerScript';

// BACKLOG P2-87. The specs of P1-11a to P1-11d pin texts they say are Python's without running Python: a string "escaped as Python escapes it", "every other
// character as it is" and a number "as Python reads it" (literal.test.ts), and a path "as Python reads a string" (runnerScript.test.ts). Here a real `python3`
// reads them, where the machine has one — as the suite's specs of P1-11e have it: a CI runner does, a developer's machine may not. `ast.literal_eval` reads
// each text `pythonLiteral` writes, and the runner's script runs on examples that hold the characters in question. Python reports what it read by code points,
// so that a lone surrogate and a character outside the BMP are compared with no encoding between.

/** Whether `python3` can be started on this machine. */
const hasPython3 = spawnSync('python3', ['--version'], { timeout: 5000 }).status === 0;

/** Reads each text it is given on its input as the literal of a source file, and writes what it read: a string by the code points of its characters, a list item by item, a number, a boolean or nothing by its type and by its text. */
const READER = `import ast, json, sys


def describe(value):
    if isinstance(value, str):
        return ["str", [ord(char) for char in value]]
    if isinstance(value, list):
        return ["list", [describe(item) for item in value]]
    return [type(value).__name__, repr(value)]


readings = []
for text in json.loads(sys.stdin.buffer.read().decode("utf-8")):
    readings.append(describe(ast.literal_eval(text)))
sys.stdout.buffer.write(json.dumps(readings).encode("ascii"))
`;

/** What a real `python3` reads each text of `texts` as, as `READER` describes it. */
function readWithPython(texts: readonly string[]): unknown {
  const run = spawnSync('python3', ['-c', READER], { input: JSON.stringify(texts), encoding: 'utf8', timeout: 20_000 });
  expect([run.status, run.stderr], texts.join('\n')).toEqual([0, '']);
  return JSON.parse(run.stdout);
}

/**
 * What Python wrote in text mode, its line breaks as on macOS and Linux: on Windows Python's text mode ends a line with `\r\n`, in the report's file and on
 * its output alike (INFRA-185, CI run 47090259084: `'PASS example 1\r'`), and the extension reads either (`/\r?\n/`, src/runExamples.ts). Elsewhere the text
 * as it came, so that a `\r` there stays red.
 */
const fromPython = (text: string): string => (process.platform === 'win32' ? text.split('\r\n').join('\n') : text);

/** The code points of the characters of `value`. */
const points = (value: string): number[] => Array.from(value, char => char.codePointAt(0) ?? 0);
const string = (value: string): Literal => ({ kind: 'string', value });
const number = (text: string): Literal => ({ kind: 'number', text });
const list = (...items: Literal[]): Literal => ({ kind: 'list', items });

// Characters that are not typed into a source file (CLAUDE.md, Gotchas): a line separator, a lone surrogate, the delete character, and one outside the BMP
const lineSeparator = String.fromCharCode(0x2028);
const loneSurrogate = String.fromCharCode(0xd800);
const deleted = String.fromCharCode(0x7f);
const face = String.fromCodePoint(0x1F600);
const accented = 'caf' + String.fromCharCode(0xe9);

/** How the report writes a character its file cannot hold (BACKLOG P2-196): by its code — a backslash, `u` and four digits of hex —, the text `pythonLiteral` writes for a lone surrogate in the script. The backslash is made, not typed (CLAUDE.md, Gotchas). */
const byCode = (point: number): string => `${String.fromCharCode(0x5c)}u${point.toString(16).padStart(4, '0')}`;

/** A text as Python reads it: its kind, the literal it is written for, the text `pythonLiteral` writes, and what Python reads it as. */
type Row = readonly [string, Literal, string, unknown];

const READ: readonly Row[] = [
  // As it is: between the quotes, with no escape
  ['the line separator U+2028', string(lineSeparator), `"${lineSeparator}"`, ['str', [0x2028]]],
  ['the delete character', string(deleted), `"${deleted}"`, ['str', [0x7f]]],
  ['a character outside the BMP', string(face), `"${face}"`, ['str', [0x1F600]]],
  ['a character outside ASCII', string(accented), `"${accented}"`, ['str', [0x63, 0x61, 0x66, 0xe9]]],
  // By an escape: the four digits of a code, the short escapes, the quote and the backslash
  ['a lone surrogate', string(loneSurrogate), '"\\ud800"', ['str', [0xd800]]],
  ['a control character below a space', string(String.fromCharCode(0x1)), '"\\u0001"', ['str', [1]]],
  ['the line break, the tab, the return, the backspace and the form feed', string('\n\t\r\b\f'), '"\\n\\t\\r\\b\\f"', ['str', [10, 9, 13, 8, 12]]],
  ['the quote and the backslash', string('"\\'), '"\\"\\\\"', ['str', [0x22, 0x5c]]],
  // A number by the text LeetCode wrote it in: a float stays a float and an integer an integer
  ['a float by its zeros', number('2.00000'), '2.00000', ['float', '2.0']],
  ['an integer past 2^53', number('9007199254740993'), '9007199254740993', ['int', '9007199254740993']],
  ['a number in exponent form', number('1e-7'), '1e-7', ['float', '1e-07']],
  // A list, and a boolean
  ['a list of values, among them nothing and a list', list(number('1'), { kind: 'null' }, list(string('a'))), '[1, None, ["a"]]', ['list', [['int', '1'], ['NoneType', 'None'], ['list', [['str', [0x61]]]]]]],
  ['true', { kind: 'boolean', value: true }, 'True', ['bool', 'True']],
];

describe.skipIf(!hasPython3)('a real python3 reads what pythonLiteral writes (P2-87)', () => {
  it.each(READ)('reads %s as the value it stands for', (_kind, literal, written, read) => {
    expect(pythonLiteral(literal)).toBe(written);
    expect(readWithPython([written])).toEqual([read]);
  });

  it('reads the path of the runner as the path it was written for, whatever characters it holds', () => {
    const paths = ['/home/ada/leetcode/1.two-sum.py', 'C:\\Users\\ada\\1.two-sum.py', '/home/ada/"quoted"/s.py', '/home/ada/a\nb/s.py', '/home/ada/bài tập/s.py'];
    const cases: RunnableCases = { kind: 'cases', method: 'f', returns: 'value', examples: [] };
    const prefix = 'SOLUTION_PATH = ';
    const written = paths.map(path => runnerScript(cases, path).split('\n')[2].slice(prefix.length));
    expect(readWithPython(written)).toEqual(paths.map(path => ['str', points(path)]));
  });

  /** The texts of the examples: each of the characters in question, and one outside ASCII. */
  const values = [lineSeparator, loneSurrogate, deleted, face, accented];

  /** The solutions the runner is given, each with one method of an argument `text`: one that returns its argument and prints the code points of its characters, and one that raises a `ValueError` with it — whose message is the argument as it is, where a `KeyError`'s is the `repr` of its, which escapes a lone surrogate already. */
  const RETURNING = 'class Solution:\n    def identity(self, text):\n        print([ord(char) for char in text])\n        return text\n';
  const RAISING = 'class Solution:\n    def identity(self, text):\n        raise ValueError(text)\n';

  /**
   * The runner's script, started as the command starts it (src/runExamples.ts), on the solution `code` gives (`RETURNING` by default): one example per text of `texts`, whose expected
   * output is what `expected` gives. How Python ended, and what it wrote to the report and to its output. With `debugged`, started as Debug Examples starts it
   * (src/text/debugConfiguration.ts): no argument, so the report is the error output, and the environment's `PYTHONIOENCODING` the configuration's (BACKLOG P2-300).
   */
  function runRunner(texts: readonly string[], expected: (value: string) => string, code: string = RETURNING, debugged = false): { status: number | null; stderr: string; stdout: string; reported: string } {
    const folder = mkdtempSync(join(tmpdir(), 'leetcode-python-reads-'));
    try {
      const solution = join(folder, 'solution.py');
      const report = join(folder, 'report.txt');
      writeFileSync(solution, code);
      const cases: RunnableCases = {
        kind: 'cases', method: 'identity', returns: 'value',
        examples: texts.map(value => ({ arguments: [{ name: 'text', expression: pythonLiteral(string(value)) }], expected: pythonLiteral(string(expected(value))) })),
      };
      writeFileSync(join(folder, 'runner.py'), runnerScript(cases, solution));
      const encoding = debugged ? debugConfiguration('debugpy', 'identity', join(folder, 'runner.py'), solution).env.PYTHONIOENCODING : 'utf-8';
      const env = { ...process.env, PYTHONIOENCODING: encoding };
      const run = spawnSync('python3', [join(folder, 'runner.py'), ...(debugged ? [] : [report])], { cwd: folder, encoding: 'utf8', timeout: 20_000, env });
      return debugged
        ? { status: run.status, stderr: '', stdout: fromPython(run.stdout), reported: fromPython(run.stderr) }
        : { status: run.status, stderr: fromPython(run.stderr), stdout: fromPython(run.stdout), reported: fromPython(readFileSync(report, 'utf8')) };
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }

  it("runs the runner's script on examples that hold them: each reaches the solution as the value the extension holds", () => {
    const run = runRunner(values, value => value);
    expect([run.status, run.stderr], run.stdout).toEqual([0, '']);
    expect(run.reported.split('\n')).toEqual([...values.map((_value, at) => `PASS example ${at + 1}`), `${values.length}/${values.length} examples passed`, '']);
    // What reached the solution: the characters of each argument, by their code points
    expect(run.stdout.split('\n')).toEqual([...values.map(value => `[${points(value).join(', ')}]`), '']);
  });

  // What a PASS alone does not say: an argument and an output misread alike would pass too. Another output fails every example, and the line names what came back and what
  // was expected, each as the extension wrote it. A lone surrogate is left out here: by its code its FAIL line is written, in the two specs after this one (BACKLOG P2-196)
  it('compares what comes back with the output: another output fails every example, and the line names both', () => {
    const encodable = values.filter(value => value !== loneSurrogate);
    const run = runRunner(encodable, value => value + 'x');
    expect([run.status, run.stderr], run.stdout).toEqual([1, '']);
    expect(run.reported.split('\n')).toEqual([
      ...encodable.map((value, at) => `FAIL example ${at + 1}: got "${value}", expected "${value}x"`), `0/${encodable.length} examples passed`, '',
    ]);
  });

  // BACKLOG P2-196. The report's file is UTF-8, which cannot hold a lone surrogate. With the file opened strictly — as it was — the FAIL line of the example holding one was built,
  // for `as_text` keeps the character as it is, and raised in `report`, outside the try of the example: the thread of the run ended there with a traceback on the error output, the
  // examples after it did not run and Python ended with exit code 1. The file is opened with `errors="backslashreplace"`: a character it cannot hold is written by its code. The
  // examples are those of the record: the line separator, the lone surrogate and the delete character
  it('writes the FAIL line of an example holding a lone surrogate by its code, and the examples after it run (P2-196)', () => {
    const texts = [lineSeparator, loneSurrogate, deleted];
    const run = runRunner(texts, value => value + 'x');
    expect([run.status, run.stderr], run.stdout).toEqual([1, '']);
    expect(run.reported.split('\n')).toEqual([
      `FAIL example 1: got "${lineSeparator}", expected "${lineSeparator}x"`,
      `FAIL example 2: got "${byCode(0xd800)}", expected "${byCode(0xd800)}x"`,
      `FAIL example 3: got "${deleted}", expected "${deleted}x"`,
      `0/${texts.length} examples passed`, '',
    ]);
  });

  // The handler is the stream's, not `as_text`'s alone: of the two ways the Done when names the stream's was taken, and this is what tells them apart — the last line of a traceback
  // holds the character too, and by its code it is written. With the escape in `as_text` alone this line ended the run
  it('writes by its code a lone surrogate in the last line of the traceback of a method that raises too, and the example after it runs (P2-196)', () => {
    const run = runRunner([loneSurrogate, 'a'], value => value, RAISING);
    expect([run.status, run.stderr], run.stdout).toEqual([1, '']);
    expect(run.reported.split('\n')).toEqual([`FAIL example 1: raised ValueError: ${byCode(0xd800)}`, 'FAIL example 2: raised ValueError: a', '0/2 examples passed', '']);
  });

  // BACKLOG P2-300. Debug Examples starts the runner with no argument, and the report goes to the error output — Python's own stream, whose handler writes a character its encoding
  // cannot hold by its code. The lines of the two specs above, read from there: the examples after the one holding a lone surrogate run, and the error output holds nothing else
  it('writes the same lines to the error output when started as Debug Examples starts it, with no argument (P2-300)', () => {
    const texts = [lineSeparator, loneSurrogate, deleted];
    const failing = runRunner(texts, value => value + 'x', RETURNING, true);
    expect(failing.status, failing.stdout).toBe(1);
    expect(failing.reported.split('\n')).toEqual([
      `FAIL example 1: got "${lineSeparator}", expected "${lineSeparator}x"`,
      `FAIL example 2: got "${byCode(0xd800)}", expected "${byCode(0xd800)}x"`,
      `FAIL example 3: got "${deleted}", expected "${deleted}x"`,
      `0/${texts.length} examples passed`, '',
    ]);
    const raising = runRunner([loneSurrogate, 'a'], value => value, RAISING, true);
    expect(raising.status, raising.stdout).toBe(1);
    expect(raising.reported.split('\n')).toEqual([`FAIL example 1: raised ValueError: ${byCode(0xd800)}`, 'FAIL example 2: raised ValueError: a', '0/2 examples passed', '']);
  });
});

// BACKLOG INFRA-72. README says that nothing is written into the project; importing the file is where an interpreter that writes bytecode put a __pycache__ folder
// beside it. The two variables named below have an interpreter write none, or write it elsewhere than beside a file it imports: the control and the runner both start
// without them, whatever this process was given. The control imports the file as Python does when nothing is set — where even that writes none, the line of the
// runner could be dropped and the spec would pass, so there it says so by skipping itself.
// BACKLOG INFRA-74. The runner is started as each command starts it, each start read from the command's own code. Run Examples gives the report's file as the
// argument (src/runExamples.ts). Debug Examples gives VS Code the fields of a configuration (src/text/debugConfiguration.ts): the script with no argument, in
// the folder of the solution, so the report is the error output. There a plain `python3` stands in for the interpreter the debugger would start: the suite's
// profile has no Python extension, so no debugpy session starts here, and what a real one leaves beside the solution is not measured

/** How a command starts the runner in `folder`, where the solution is `solution.py` and the report's file is `report`: what `python3` is given, the folder it starts in, what is added to its environment, and whether the report is read from its file or from the error output. */
type Start = (folder: string, report: string) => { command: string[]; cwd: string; env: NodeJS.ProcessEnv; reportIsFile: boolean };

/** The two starts, by their titles. */
const STARTS: readonly [string, Start][] = [
  ['Run Examples, with the report\'s file as the argument', (folder, report) => ({ command: [join(folder, 'runner.py'), report], cwd: folder, env: {}, reportIsFile: true })],
  ['Debug Examples, from the fields of its configuration, with no argument', (folder) => {
    const configuration = debugConfiguration('debugpy', 'answer', join(folder, 'runner.py'), join(folder, 'solution.py'));
    return { command: [configuration.program, ...configuration.args], cwd: configuration.cwd, env: configuration.env, reportIsFile: false };
  }],
];

describe.skipIf(!hasPython3)('the runner writes nothing beside the solution, started as each command starts it (INFRA-72, INFRA-74)', () => {
  /** The control of the folder, then the runner started by `start`, and the folder held after it. */
  function holdsFolderAfter(start: Start, skip: () => void): void {
    const env: NodeJS.ProcessEnv = { ...process.env, PYTHONIOENCODING: 'utf-8' };
    ['PYTHONDONTWRITEBYTECODE', 'PYTHONPYCACHEPREFIX'].forEach((name) => { delete env[name]; });
    const folder = mkdtempSync(join(tmpdir(), 'leetcode-python-bytecode-'));
    try {
      const solution = join(folder, 'solution.py');
      const report = join(folder, 'report.txt');
      const cache = join(folder, '__pycache__');
      writeFileSync(solution, 'class Solution:\n    def answer(self):\n        return 42\n');
      // The folder is put on sys.path by the control itself: with PYTHONSAFEPATH set, -c adds none
      const control = spawnSync('python3', ['-c', 'import sys; sys.path.insert(0, ""); import solution'], { cwd: folder, encoding: 'utf8', timeout: 20_000, env });
      expect([control.status, control.stderr]).toEqual([0, '']);
      if (!existsSync(cache)) {
        skip();
        return;
      }
      // A cache left there would be read by the runner's import, and would say nothing of what the runner writes
      rmSync(cache, { recursive: true, force: true });
      const cases: RunnableCases = { kind: 'cases', method: 'answer', returns: 'value', examples: [{ arguments: [], expected: pythonLiteral(number('42')) }] };
      writeFileSync(join(folder, 'runner.py'), runnerScript(cases, solution));
      // The environment is the control's with what the start adds. The report is read from where the start puts it, and the other output is held empty
      const { command, cwd, env: added, reportIsFile } = start(folder, report);
      const run = spawnSync('python3', command, { cwd, encoding: 'utf8', timeout: 20_000, env: { ...env, ...added } });
      expect([run.status, reportIsFile ? run.stderr : run.stdout], reportIsFile ? run.stdout : run.stderr).toEqual([0, '']);
      const reported = fromPython(reportIsFile ? readFileSync(report, 'utf8') : run.stderr);
      expect(reported.split('\n')).toEqual(['PASS example 1', '1/1 examples passed', '']);
      // The folder holds the solution and the runner alone: no __pycache__, and the report's file only where the start gives one
      expect(readdirSync(folder).sort()).toEqual(reportIsFile ? ['report.txt', 'runner.py', 'solution.py'] : ['runner.py', 'solution.py']);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }

  for (const [title, start] of STARTS) {
    it(`started as ${title}: where the interpreter writes bytecode, no __pycache__ folder is left beside the solution`, ({ skip }) => holdsFolderAfter(start, skip));
  }
});
