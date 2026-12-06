import { spawnSync } from 'child_process';
import { readdirSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it } from 'vitest';
import { isPython, languageBySlug } from '../../../text/languages';
import { uncommentClassDefinitions } from '../../../text/python';
import { runnableCode } from '../../../text/runnable';

// BACKLOG P2-63. The starters of LeetCode's captured answers — their line endings and their empty bodies — on which the rules of P1-5a rest:
// `withPassBodies` (`src/text/runnable.ts`) writes `pass` under a one-line `def` or `class` where a blank line follows, and `runnableStarter`
// (`src/leetcodeCrawler.ts`) makes a starter's line endings LF where the setting `leetcode.makeRunnable` is on. The starters of the other specs
// are written; these are LeetCode's. Decided on them in the record of P2-63: the rules of P1-5a are not widened, and a starter is not made LF
// where the setting is off. A capture of another shape turns a spec here red, and the record says what that reopens.
//
// Captured from LeetCode and copied byte for byte into src/test/unit/responses/, each by its source as CLAUDE.md's "Network" convention asks
// (BACKLOG P2-299). Each human's script sits in .claude/loop/live-capture/, and what a capture holds is in the record of the item named with it:
//   combine-two-tables.json (captured on 2026-11-28; handoff/repro/text-pipeline/live/combine-two-tables.json; BACKLOG P1-1a)
//   live-two-sum.json, live-add-two-numbers.json, live-merge-k-sorted-lists.json, live-minimum-window-substring.json,
//     live-binary-tree-maximum-path-sum.json, live-lru-cache.json, live-find-median-from-data-stream.json, live-reverse-bits.json,
//     live-number-of-1-bits.json, live-second-highest-salary.json, live-word-frequency.json (captured by a human on 2026-11-30 with
//     capture.mjs, the crawler's own query, unauthenticated; BACKLOG P2-63's record names them, P2-59's the languages)
//   live-binary-tree-inorder-traversal.json (captured by a human on 2026-12-01 with capture3.mjs, the crawler's own query, unauthenticated;
//     BACKLOG P2-171's record)

// Whether `python3` can be started on this machine, as `python.test.ts` asks. Where it cannot, the specs that have Python read the starters
// skip themselves (BACKLOG P2-13)
const hasPython3 = spawnSync('python3', ['--version'], { timeout: 5000 }).status === 0;

/** One starter as LeetCode serves it in a `question` answer. */
interface Snippet {
  lang: string;
  langSlug: string;
  code: string;
}

/** A captured `question` answer: the fields read here. LeetCode's answer for a Premium-only problem holds `codeSnippets: null`. */
interface Answer {
  data: { question: { questionId: string; title: string; codeSnippets: Snippet[] | null } };
}

/** The folder of the captures. */
const RESPONSES = resolve(__dirname, '..', 'responses');

/** The `question` of the captured answer in the file `file` under `responses/`, as JSON parses it; `undefined` where the file holds none. */
function questionIn(file: string): Answer['data']['question'] | undefined {
  const { data } = JSON.parse(readFileSync(resolve(RESPONSES, file), 'utf8')) as Partial<Answer>;
  return data?.question;
}

/** The starters the capture `file` holds: `undefined` where it holds none — it asked for other fields, or LeetCode answered `null`. */
function startersIn(file: string): Snippet[] | undefined {
  const snippets = questionIn(file)?.codeSnippets;
  return Array.isArray(snippets) ? snippets : undefined;
}

/**
 * The thirteen captured answers that hold starters, by the number of their problem: ten problems in nineteen languages, two database
 * problems in five and one in Bash alone.
 */
const CAPTURES = [
  'live-two-sum.json',
  'live-add-two-numbers.json',
  'live-merge-k-sorted-lists.json',
  'live-minimum-window-substring.json',
  'live-binary-tree-inorder-traversal.json',
  'live-binary-tree-maximum-path-sum.json',
  'live-lru-cache.json',
  'combine-two-tables.json',
  'live-second-highest-salary.json',
  'live-reverse-bits.json',
  'live-number-of-1-bits.json',
  'live-word-frequency.json',
  'live-find-median-from-data-stream.json',
] as const;

/** Every starter of the thirteen answers, with the file it was read from. */
const STARTERS: (Snippet & { file: string })[] = CAPTURES.flatMap(file => (startersIn(file) ?? []).map(snippet => ({ file, ...snippet })));

/** What stands under a line that opens a body of a Python starter: `spaces` — a line of spaces alone, four deeper than it —; `blank` — an empty line; `code` — a line indented deeper that holds something; `none` — nothing, the line is the starter's last; `other` — anything else. */
type Under = 'spaces' | 'blank' | 'code' | 'none' | 'other';

/** `def` after its indentation: the first line of a method — or of a signature that runs over more lines. */
const DEF = /^\s*def\s/;

/** A `class` after its indentation. */
const CLASS = /^\s*class\s/;

/** The spaces and tabs `line` starts with. */
function indentation(line: string): string {
  return line.slice(0, line.length - line.trimStart().length);
}

/** What a Python starter holds of empty bodies: under each of its `def` lines, in order, and under its first `class` line. */
function shapeOf(code: string): { underDefs: Under[]; underClass: Under | 'no class'; oneLine: boolean; indentedComments: number } {
  const lines = code.split('\n');
  const under = (at: number): Under => {
    const next = lines[at + 1];
    if (next === undefined) {
      return 'none';
    }
    const depth = indentation(lines[at]).length;
    if (next.trim() === '') {
      return next.length === depth + 4 ? 'spaces' : next === '' ? 'blank' : 'other';
    }
    return indentation(next).length > depth ? 'code' : 'other';
  };
  const classAt = lines.findIndex(line => CLASS.test(line));
  const defs = lines.filter(line => DEF.test(line));
  return {
    underDefs: lines.flatMap((line, at) => (DEF.test(line) ? [under(at)] : [])),
    underClass: classAt === -1 ? 'no class' : under(classAt),
    // A `def` on one line opens its parentheses on it and ends with a colon, the one after a return annotation included; the first line of
    // one that runs over two ends with another character
    oneLine: defs.every(line => /^\s*def\s+\w+\(.*:\s*$/.test(line)),
    // A comment that stands indented, as one in a body would: LeetCode's own start in the first column
    indentedComments: lines.filter(line => /^\s+#/.test(line)).length,
  };
}

/**
 * The twelve starters the crawler makes runnable — Python3's and Pandas' (`isPython`; LeetCode's `python` slug is of no row of the table) —,
 * as the crawler hands a starter over with the setting `leetcode.makeRunnable` off: `uncommentClassDefinitions` of LeetCode's (`starterOf`).
 * For each: what stands under its `def` lines and under its `class` line (`shapeOf`). An empty body is a line of spaces alone under a
 * one-line `def`, and nothing else is one: the two cases P1-5a left open — a `def` over two lines, a body filled with a comment — are in
 * none of the twelve.
 */
const PYTHON_STARTERS: readonly (readonly [file: string, slug: string, underDefs: Under[], underClass: Under | 'no class'])[] = [
  // An ordinary problem: one method, its body the starter's last line
  ['live-two-sum.json', 'python3', ['spaces'], 'code'],
  // The class definition LeetCode ships as comments, uncommented: its `__init__` has code under it
  ['live-add-two-numbers.json', 'python3', ['code', 'spaces'], 'code'],
  ['live-merge-k-sorted-lists.json', 'python3', ['code', 'spaces'], 'code'],
  ['live-minimum-window-substring.json', 'python3', ['spaces'], 'code'],
  ['live-binary-tree-inorder-traversal.json', 'python3', ['code', 'spaces'], 'code'],
  ['live-binary-tree-maximum-path-sum.json', 'python3', ['code', 'spaces'], 'code'],
  // A design problem: an empty line under the class line, and `__init__` left empty like the other methods
  ['live-lru-cache.json', 'python3', ['spaces', 'spaces', 'spaces'], 'blank'],
  ['live-find-median-from-data-stream.json', 'python3', ['spaces', 'spaces', 'spaces'], 'blank'],
  ['live-number-of-1-bits.json', 'python3', ['spaces'], 'code'],
  ['live-reverse-bits.json', 'python3', ['spaces'], 'code'],
  // A database problem in Pandas: a function in no class, its body the starter's last line
  ['combine-two-tables.json', 'pythondata', ['spaces'], 'no class'],
  ['live-second-highest-salary.json', 'pythondata', ['spaces'], 'no class'],
];

/** The starter of the language `slug` in the capture `file`, as LeetCode sent it. */
function sentOf(file: string, slug: string): string {
  const snippet = startersIn(file)?.find(candidate => candidate.langSlug === slug);
  if (snippet === undefined) {
    throw new Error(`${file} holds no starter in ${slug}`);
  }
  return snippet.code;
}

/** The Python starter of a row of `PYTHON_STARTERS` as the crawler hands it over with the setting off. */
function starterOf(file: string, slug: string): string {
  return uncommentClassDefinitions(sentOf(file, slug));
}

/** The lines the rule of P1-5a fills in a row: the empty body under each of its `def` lines, and the blank line under its `class` line where a design problem leaves one — no empty body, that: the class's body goes on (BACKLOG P2-403). */
const linesFilledOf = (row: typeof PYTHON_STARTERS[number]): number => [...row[2], row[3]].filter(under => under === 'spaces' || under === 'blank').length;

/** The `pass` lines of `code`: one for each blank line the rule of P1-5a fills. */
const passesIn = (code: string): number => code.split('\n').filter(line => /^\s*pass$/.test(line)).length;

/** Three of the twelve made runnable, line by line below the typing import: an ordinary problem, one with its class definition uncommented, and a design problem. */
const MADE_RUNNABLE: readonly (readonly [file: string, slug: string, code: readonly string[]])[] = [
  ['live-two-sum.json', 'python3', ['class Solution:', '    def twoSum(self, nums: list[int], target: int) -> list[int]:', '        pass']],
  [
    'live-add-two-numbers.json',
    'python3',
    [
      '# Definition for singly-linked list.',
      'class ListNode:',
      '    def __init__(self, val=0, next=None):',
      '        self.val = val',
      '        self.next = next',
      'class Solution:',
      '    def addTwoNumbers(self, l1: ListNode | None, l2: ListNode | None) -> ListNode | None:',
      '        pass',
    ],
  ],
  // The `pass` right under the class line stands where LeetCode wrote an empty line: the rule of P1-5a fills the blank line after a
  // `class` line, as it does the one after a `def`. Python takes the file (below). Whether the rule should leave that line alone — the
  // body's first, not its whole — is BACKLOG P2-403's
  [
    'live-lru-cache.json',
    'python3',
    [
      'class LRUCache:',
      '    pass',
      '    def __init__(self, capacity: int):',
      '        pass',
      '',
      '    def get(self, key: int) -> int:',
      '        pass',
      '',
      '    def put(self, key: int, value: int) -> None:',
      '        pass',
      '',
      '',
      '# Your LRUCache object will be instantiated and called as such:',
      '# obj = LRUCache(capacity)',
      '# param_1 = obj.get(key)',
      '# obj.put(key,value)',
    ],
  ],
];

describe("the starters of LeetCode's captured answers (BACKLOG P2-63)", () => {
  it('are read from every capture under responses/ that holds a starter, and from no other file', () => {
    // A capture that comes to hold a starter is read by nothing here until it is listed in CAPTURES
    const holding = readdirSync(RESPONSES).filter(file => file.endsWith('.json') && startersIn(file) !== undefined);
    expect(holding.sort()).toEqual([...CAPTURES].sort());
  });

  it('are 201: nineteen languages for each of ten problems, five for each of the two database ones, and Bash alone for Word Frequency', () => {
    // Each answer by the number of its problem, in the order of CAPTURES
    expect(CAPTURES.map(file => [questionIn(file)?.questionId, startersIn(file)?.length])).toEqual([
      ['1', 19], ['2', 19], ['23', 19], ['76', 19], ['94', 19], ['124', 19], ['146', 19], ['175', 5], ['176', 5], ['190', 19], ['191', 19], ['192', 1], ['295', 19],
    ]);
    expect(STARTERS).toHaveLength(201);
  });

  // The premise of `runnableStarter`, which makes a starter's line endings LF where the setting is on: LeetCode's come so. With the setting
  // off a starter stands as LeetCode wrote it — decided in the record of P2-63, and held by the spec of the crawler on a starter written
  // with CRLF (`leetcodeCrawler.network.test.ts`)
  it('hold no carriage return, any of the 201: LeetCode ends the line of a starter with a line feed alone', () => {
    expect(STARTERS.filter(({ code }) => code.includes('\r')).map(({ file, langSlug }) => `${file} ${langSlug}`)).toEqual([]);
    // None is past the reading by being one line that ends nothing
    expect(STARTERS.filter(({ code }) => !code.includes('\n')).map(({ file, langSlug }) => `${file} ${langSlug}`)).toEqual([]);
  });

  it('has twelve the crawler makes runnable (`isPython`: ten of Python3, two of Pandas); the ten of LeetCode\'s `python` slug are of no row of the table', () => {
    const python = STARTERS.filter(({ langSlug }) => {
      const language = languageBySlug(langSlug);
      return language !== undefined && isPython(language);
    });
    // The twelve, in the order of `PYTHON_STARTERS` — that of `CAPTURES` is another
    expect(python.map(({ file, langSlug }) => [file, langSlug]).sort()).toEqual(PYTHON_STARTERS.map(([file, slug]) => [file, slug]).sort());
    // Python 2's starter, which `LANGUAGES` leaves out (BACKLOG P2-59): not read here
    expect(STARTERS.filter(({ langSlug }) => langSlug === 'python')).toHaveLength(10);
  });

  it.each(PYTHON_STARTERS)('%s in %s: every def on one line, and under each an empty body — a line of spaces alone — or code; no comment in a body', (file, slug, underDefs, underClass) => {
    expect(shapeOf(starterOf(file, slug))).toEqual({ underDefs, underClass, oneLine: true, indentedComments: 0 });
  });

  // BACKLOG P2-421, decided by a human on 2026-12-04: README's row of `leetcode.makeRunnable` gives a Pandas starter no main block, for the `def`
  // of each stands in no class — a reason scoped to the captured Pandas starters, which it names. Every one of them is named there, and each is
  // a `def` in no class: a capture of another Pandas problem is red here until the row names it — or, once a spec holds every captured one so,
  // the row says it unscoped
  it('are named in README\'s row of leetcode.makeRunnable, whose reason for no main block rests on them: the two Pandas starters, each a def in no class (BACKLOG P2-421)', () => {
    const pandas = PYTHON_STARTERS.filter(([, slug]) => slug === 'pythondata');
    expect(pandas.map(([, , , underClass]) => underClass)).toEqual(['no class', 'no class']);
    const [first, second] = pandas.map(([file]) => questionIn(file)?.title);
    const row = readFileSync(resolve(__dirname, '..', '..', '..', '..', 'README.md'), 'utf8').split('\n').find(line => line.startsWith('| `leetcode.makeRunnable`'));
    expect(row).toContain(`the \`def\` of each of the two Pandas starters captured, those of ${first} and ${second}, stands in no class`);
  });

  it('has its longest def line on one line: Add Two Numbers, then the Pandas starter of Combine Two Tables', () => {
    const defLines = PYTHON_STARTERS.flatMap(([file, slug]) => starterOf(file, slug).split('\n').filter(line => DEF.test(line)).map(line => line.trim()));
    expect(defLines).toHaveLength(20);
    expect([...defLines].sort((a, b) => b.length - a.length).slice(0, 2)).toEqual([
      'def addTwoNumbers(self, l1: ListNode | None, l2: ListNode | None) -> ListNode | None:',
      'def combine_two_tables(person: pd.DataFrame, address: pd.DataFrame) -> pd.DataFrame:',
    ]);
  });

  it('carry a class definition shipped as comments in four of the ten Python3 starters, none with an empty comment line in it', () => {
    // Per Python3 starter, in the order of `PYTHON_STARTERS`, as LeetCode sent it: the lines that open a definition block, and the empty
    // comment lines. An empty comment line is the one line of a block that `uncommentClassDefinitions` writes as an empty line of its own
    expect(PYTHON_STARTERS.filter(([, slug]) => slug === 'python3').map(([file]) => {
      const lines = sentOf(file, 'python3').split('\n');
      return [lines.filter(line => /^#\s*Definition\s+(for|of)\s+/.test(line)).length, lines.filter(line => /^#\s*$/.test(line)).length];
    })).toEqual([[0, 0], [1, 0], [1, 0], [0, 0], [1, 0], [1, 0], [0, 0], [0, 0], [0, 0], [0, 0]]);
  });

  it('get a pass where the rule of P1-5a fills a blank line, made runnable: eighteen in the twelve — the empty body under sixteen defs, the blank line under two class lines', () => {
    // Twenty `def` lines in the twelve starters, so that neither count below is short: under four — the `__init__` of a class definition
    // uncommented — stands code, under the other sixteen a line of spaces
    expect(PYTHON_STARTERS.map(row => row[2].length)).toEqual([1, 2, 2, 1, 2, 2, 3, 3, 1, 1, 1, 1]);
    expect(PYTHON_STARTERS.map(row => row[2].filter(under => under === 'spaces').length)).toEqual([1, 1, 1, 1, 1, 1, 3, 3, 1, 1, 1, 1]);
    expect(PYTHON_STARTERS.map(row => passesIn(runnableCode(starterOf(row[0], row[1]), [])))).toEqual(PYTHON_STARTERS.map(row => linesFilledOf(row)));
    expect(PYTHON_STARTERS.reduce((sum, row) => sum + linesFilledOf(row), 0)).toBe(18);
  });

  it.each(MADE_RUNNABLE)('%s in %s made runnable, line by line', (file, slug, code) => {
    expect(runnableCode(starterOf(file, slug), []).split('\n')).toEqual(['from typing import *', '', ...code]);
  });

  // Python itself reads the twelve made runnable, where the machine has a `python3`: `ast.parse` each, and count the `pass` in what it read
  describe.skipIf(!hasPython3)('a real python3 reads the twelve made runnable', () => {
    /** `python3 -c`, reading a JSON list of codes off its input and writing a JSON list: for each, whether `ast.parse` took it — with the number of `pass` in the module —, or the error it refused it with. */
    const PARSER = `import ast, json, sys

readings = []
for code in json.loads(sys.stdin.buffer.read().decode("utf-8")):
    try:
        module = ast.parse(code)
    except SyntaxError as error:
        readings.append({"accepted": False, "error": type(error).__name__ + ": " + error.msg})
    else:
        readings.append({"accepted": True, "passes": sum(isinstance(node, ast.Pass) for node in ast.walk(module))})
sys.stdout.buffer.write(json.dumps(readings).encode("ascii"))
`;

    /** What Python makes of each code of `codes`, in their order. */
    function read(codes: readonly string[]): { accepted: boolean; passes?: number; error?: string }[] {
      const run = spawnSync('python3', ['-c', PARSER], { input: JSON.stringify(codes), encoding: 'utf8', timeout: 20_000 });
      expect([run.status, run.stderr], codes.join('\n')).toEqual([0, '']);
      const readings: unknown = JSON.parse(run.stdout);
      // One reading a code: an answer of another shape is Python's to explain, not a diff's
      expect(readings, run.stdout).toHaveLength(codes.length);
      return readings as { accepted: boolean; passes?: number; error?: string }[];
    }

    it('accepts each of the twelve, with a pass in each empty body and under the class line a design problem leaves blank', () => {
      expect(read(PYTHON_STARTERS.map(([file, slug]) => runnableCode(starterOf(file, slug), [])))).toEqual(PYTHON_STARTERS.map(row => ({ accepted: true, passes: linesFilledOf(row) })));
    });

    // The control: each captured starter has an empty body Python refuses, so the rule of P1-5a is needed for each. The message's first
    // words alone are held: its end names the line, in the words of the Python run
    it("refuses each of the twelve as the crawler hands it over with the setting off: an empty body", () => {
      const refused = { accepted: false, error: expect.stringMatching(/^IndentationError: expected an indented block after function definition/) };
      expect(read(PYTHON_STARTERS.map(([file, slug]) => starterOf(file, slug)))).toEqual(PYTHON_STARTERS.map(() => refused));
    });
  });
});
