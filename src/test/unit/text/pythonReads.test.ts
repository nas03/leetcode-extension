import { spawnSync } from 'child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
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

  /**
   * The runner's script, started as the command starts it (src/runExamples.ts), on a solution that returns its argument and prints the code points of its characters: one
   * example per text of `texts`, whose expected output is what `expected` gives. How Python ended, and what it wrote to the report and to its output.
   */
  function runRunner(texts: readonly string[], expected: (value: string) => string): { status: number | null; stderr: string; stdout: string; reported: string } {
    const folder = mkdtempSync(join(tmpdir(), 'leetcode-python-reads-'));
    try {
      const solution = join(folder, 'solution.py');
      const report = join(folder, 'report.txt');
      writeFileSync(solution, 'class Solution:\n    def identity(self, text):\n        print([ord(char) for char in text])\n        return text\n');
      const cases: RunnableCases = {
        kind: 'cases', method: 'identity', returns: 'value',
        examples: texts.map(value => ({ arguments: [{ name: 'text', expression: pythonLiteral(string(value)) }], expected: pythonLiteral(string(expected(value))) })),
      };
      writeFileSync(join(folder, 'runner.py'), runnerScript(cases, solution));
      const run = spawnSync('python3', [join(folder, 'runner.py'), report], { cwd: folder, encoding: 'utf8', timeout: 20_000, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
      return { status: run.status, stderr: run.stderr, stdout: run.stdout, reported: readFileSync(report, 'utf8') };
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
  // was expected, each as the extension wrote it. A lone surrogate is left out here: its FAIL line cannot be written (BACKLOG P2-196)
  it('compares what comes back with the output: another output fails every example, and the line names both', () => {
    const encodable = values.filter(value => value !== loneSurrogate);
    const run = runRunner(encodable, value => value + 'x');
    expect([run.status, run.stderr], run.stdout).toEqual([1, '']);
    expect(run.reported.split('\n')).toEqual([
      ...encodable.map((value, at) => `FAIL example ${at + 1}: got "${value}", expected "${value}x"`), `0/${encodable.length} examples passed`, '',
    ]);
  });
});

// BACKLOG INFRA-72. README says that nothing is written into the project; importing the file is where an interpreter that writes bytecode put a __pycache__ folder
// beside it. The two variables named below have an interpreter write none, or write it elsewhere than beside a file it imports: the control and the runner both start
// without them, whatever this process was given. The control imports the file as Python does when nothing is set — where even that writes none, the line of the
// runner could be dropped and the spec would pass, so there it says so by skipping itself
describe.skipIf(!hasPython3)('the runner writes nothing beside the solution (INFRA-72)', () => {
  it('where the interpreter writes bytecode: no __pycache__ folder is left beside the solution', ({ skip }) => {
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
      const run = spawnSync('python3', [join(folder, 'runner.py'), report], { cwd: folder, encoding: 'utf8', timeout: 20_000, env });
      expect([run.status, run.stderr], run.stdout).toEqual([0, '']);
      expect(readFileSync(report, 'utf8').split('\n')).toEqual(['PASS example 1', '1/1 examples passed', '']);
      expect(readdirSync(folder).sort()).toEqual(['report.txt', 'runner.py', 'solution.py']);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
