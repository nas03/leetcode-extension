import { describe, expect, it } from 'vitest';
import { htmlToText } from '../../../text/html';
import { exampleCases } from '../../../text/exampleCases';
import { RunnableCases, runnerScript, SOLUTION_MODULE } from '../../../text/runnerScript';
import addTwoNumbers from '../responses/live-examples-add-two-numbers.json';
import maxPathSum from '../responses/live-examples-binary-tree-maximum-path-sum.json';
import lruCache from '../responses/live-examples-lru-cache.json';
import removeDuplicates from '../responses/live-examples-remove-duplicates-from-sorted-array.json';
import removeElement from '../responses/live-examples-remove-element.json';
import rotateArray from '../responses/live-examples-rotate-array.json';
import twoSum from '../responses/live-examples-two-sum.json';

// BACKLOG P1-11d: the script of the runner of "LeetCode: Run Examples". Its Python is pinned by its text: the unit specs of the script run no Python (P1-11e's
// suite starts a real one, P2-87's pythonReads.test.ts has one read its texts and run it, and P2-111's runnerPrelude.test.ts has one run it on what its prelude
// gives). The examples are those `exampleCases` reads from LeetCode's answers as captured on 2026-11-30 (`live-examples-*.json`, `fetchExamples`' own query)
// — and on 2026-12-01 for a method that returns nothing (P2-182) —, their test cases line by line as the crawler hands them over (P2-95).
// Each capture by its source, as CLAUDE.md's "Network" convention asks (BACKLOG P2-299, P2-398): every one a human's, made with a script of
// .claude/loop/live-capture/, unauthenticated, and copied byte for byte; what it holds is in the record of the item named with it —
//   live-examples-two-sum.json, live-examples-add-two-numbers.json, live-examples-binary-tree-maximum-path-sum.json, live-examples-lru-cache.json
//     (2026-11-30, capture2.mjs; BACKLOG P2-87)
//   live-examples-rotate-array.json (2026-12-01, capture3.mjs; BACKLOG P2-182)
//   live-examples-remove-duplicates-from-sorted-array.json, live-examples-remove-element.json (2026-12-02, capture5.mjs; BACKLOG P2-194)

/** The examples `exampleCases` reads from a captured answer to `fetchExamples`' query, which must be runnable. */
function captured(capture: { data: { question: { content: string; exampleTestcases: string; metaData: string } } }): RunnableCases {
  const { content, exampleTestcases, metaData } = capture.data.question;
  const cases = exampleCases({ description: htmlToText(content, { keepExamples: true }), testcases: exampleTestcases.split('\n'), metaData });
  if (cases.kind === 'refused') {
    throw new Error(`not runnable: ${cases.reason}`);
  }
  return cases;
}

/** The lines of `text` from the one that is `first` to the one that is `last`, both included: a block of the script. */
function block(text: string, first: string, last: string): string {
  const lines = text.split('\n');
  const from = lines.indexOf(first);
  const to = lines.indexOf(last, from);
  expect(from, first).toBeGreaterThanOrEqual(0);
  expect(to, last).toBeGreaterThan(from);
  return lines.slice(from, to + 1).join('\n');
}

const twoSumScript = runnerScript(captured(twoSum), '/home/ada/leetcode/1.two-sum.py');

/** The `count` lines of the Two Sum script above its line `line`: the comment of what the line names. */
function linesBefore(line: string, count: number): string[] {
  const lines = twoSumScript.split('\n');
  const at = lines.indexOf(line);
  expect(at, line).toBeGreaterThanOrEqual(count);
  return lines.slice(at - count, at);
}
/** The script of a design problem as captured (BACKLOG P2-88). */
const lruScript = runnerScript(captured(lruCache), '/s.py');

describe('runnerScript', () => {
  it("starts with the problem's own part: the path, the module name, the method, the helper of its return, and each example", () => {
    expect(twoSumScript.split('\n').slice(0, 11)).toEqual([
      '# The runner of "LeetCode: Run Examples", written by the LeetCode Problem Fetcher extension: it imports the file below, calls the method of',
      '# Solution on each example of the problem, and reports PASS or FAIL for each to the file its first argument names, else to the error output.',
      'SOLUTION_PATH = "/home/ada/leetcode/1.two-sum.py"',
      'SOLUTION_MODULE = "leetcode_solution"',
      'METHOD = "twoSum"',
      'RETURNS = "as_returned"',
      'EXAMPLES = [',
      // Each example's arguments by name, built anew by a function at each call, and its expected output
      '    (lambda: dict(nums=[2, 7, 11, 15], target=9), [0, 1]),',
      '    (lambda: dict(nums=[3, 2, 4], target=6), [1, 2]),',
      '    (lambda: dict(nums=[3, 3], target=6), [0, 1]),',
      ']',
    ]);
  });

  it('builds the arguments of a linked list and of a tree by their helpers, and turns the return back by its own', () => {
    const addScript = runnerScript(captured(addTwoNumbers), '/s.py').split('\n');
    expect(addScript.slice(5, 11)).toEqual([
      'RETURNS = "list_node_values"',
      'EXAMPLES = [',
      '    (lambda: dict(l1=list_node([2, 4, 3]), l2=list_node([5, 6, 4])), [7, 0, 8]),',
      '    (lambda: dict(l1=list_node([0]), l2=list_node([0])), [0]),',
      '    (lambda: dict(l1=list_node([9, 9, 9, 9, 9, 9, 9]), l2=list_node([9, 9, 9, 9])), [8, 9, 9, 9, 0, 0, 0, 1]),',
      ']',
    ]);
    const treeScript = runnerScript(captured(maxPathSum), '/s.py').split('\n');
    expect(treeScript.slice(4, 10)).toEqual([
      'METHOD = "maxPathSum"',
      'RETURNS = "as_returned"',
      'EXAMPLES = [',
      '    (lambda: dict(root=tree_node([1, 2, 3])), 6),',
      '    (lambda: dict(root=tree_node([-10, 9, 20, None, None, 15, 7])), 42),',
      ']',
    ]);
    const tree: RunnableCases = { kind: 'cases', method: 'invertTree', returns: 'tree_node', examples: [{ arguments: [{ name: 'root', expression: 'tree_node([2, 1, 3])' }], expected: '[2, 3, 1]' }] };
    expect(runnerScript(tree, '/s.py').split('\n')[5]).toBe('RETURNS = "tree_node_values"');
  });

  it('names a helper the script defines for each return type', () => {
    for (const returns of ['value', 'list_node', 'tree_node'] as const) {
      const script = runnerScript({ kind: 'cases', method: 'f', returns, examples: [] }, '/s.py');
      const helper = /^RETURNS = "(\w+)"$/m.exec(script)?.[1];
      expect(script.split('\n')).toContain(`def ${helper}(${returns === 'value' ? 'value' : returns === 'list_node' ? 'head' : 'root'}):`);
    }
  });

  // The path as Python reads a string, whatever characters it holds: a quote, a backslash of a Windows path, a line break, a character beyond ASCII
  it.each([
    ['a path of plain characters', '/home/ada/leetcode/1.two-sum.py', '"/home/ada/leetcode/1.two-sum.py"'],
    ['a Windows path', 'C:\\Users\\ada\\1.two-sum.py', '"C:\\\\Users\\\\ada\\\\1.two-sum.py"'],
    ['a quote', '/home/ada/"quoted"/s.py', '"/home/ada/\\"quoted\\"/s.py"'],
    ['a line break', '/home/ada/a\nb/s.py', '"/home/ada/a\\nb/s.py"'],
    ['a character beyond ASCII', '/home/ada/bài tập/s.py', '"/home/ada/bài tập/s.py"'],
  ])('writes the path of the file as Python writes a string: %s', (_, path, written) => {
    const lines = runnerScript(captured(twoSum), path).split('\n');
    expect(lines[2]).toBe(`SOLUTION_PATH = ${written}`);
    // Nothing else of the script holds the path: it is read from that one name
    expect(lines.filter(line => line.includes(written))).toHaveLength(1);
  });

  it('imports the file by its path under a module name of its own, so that a main block of the file runs nothing on import', () => {
    expect(SOLUTION_MODULE).toBe('leetcode_solution');
    expect(SOLUTION_MODULE).not.toBe('__main__');
    expect(block(twoSumScript, 'def load():', '    return module')).toBe([
      'def load():',
      // Nothing is written beside the file: an interpreter that writes bytecode put a __pycache__ folder there for the import (BACKLOG INFRA-72)
      "    # Nothing is written beside the file, into the user's project: an interpreter that writes bytecode would put a __pycache__ folder there for the file, and",
      '    # for what it imports (BACKLOG INFRA-72)',
      '    sys.dont_write_bytecode = True',
      "    # Before the file's folder goes on sys.path: a heapq.py or random.py beside the solution is not the prelude's",
      '    names = prelude()',
      '    sys.path.insert(0, os.path.dirname(os.path.abspath(SOLUTION_PATH)))',
      '    # A loader of its own: a file whose name does not end in .py is Python source too',
      '    loader = importlib.machinery.SourceFileLoader(SOLUTION_MODULE, SOLUTION_PATH)',
      '    spec = importlib.util.spec_from_file_location(SOLUTION_MODULE, SOLUTION_PATH, loader=loader)',
      '    module = importlib.util.module_from_spec(spec)',
      "    # The names a solution uses on LeetCode without importing them: LeetCode's prelude, typing's (List, Optional) and the two node classes. The",
      "    # file's own imports and definitions take their place",
      '    vars(module).update(names)',
      "    # Registered before it runs, as importlib's recipe does: a dataclass of the file looks its module up there",
      '    sys.modules[SOLUTION_MODULE] = module',
      '    spec.loader.exec_module(module)',
      '    return module',
    ].join('\n'));
  });

  // BACKLOG INFRA-72: README says that nothing is written into the project, and the import is where an interpreter that writes bytecode put a __pycache__ folder
  // beside the solution. pythonReads.test.ts has a real python3 run the script and holds what the folder of the solution holds after it
  it('has the interpreter write no bytecode before the prelude and the file are imported: one line sets it, the first statement of load()', () => {
    const statements = block(twoSumScript, 'def load():', '    return module').split('\n').filter((line) => !line.trimStart().startsWith('#'));
    expect(statements[1]).toBe('    sys.dont_write_bytecode = True');
    expect(twoSumScript.split('\n').filter((line) => line.includes('dont_write_bytecode'))).toEqual(['    sys.dont_write_bytecode = True']);
  });

  it("puts LeetCode's prelude in the file's namespace: typing's names, then collections', heapq's, bisect's, math's, itertools' and functools' but a builtin's, the modules, the node classes (P2-99)", () => {
    expect(twoSumScript.split('\n').slice(12, 15)).toEqual(['import builtins', 'import importlib', 'import importlib.machinery']);
    expect(block(twoSumScript, 'PRELUDE_NAMES = ("collections", "heapq", "bisect", "math", "itertools", "functools")', '    names.update({name: importlib.import_module(name) for name in PRELUDE_MODULES})')).toBe([
      'PRELUDE_NAMES = ("collections", "heapq", "bisect", "math", "itertools", "functools")',
      'PRELUDE_MODULES = PRELUDE_NAMES + ("operator", "string", "re", "random", "copy")',
      '',
      '',
      'def prelude():',
      "    # typing's names first (List, Optional): those of collections take their place where both have one, as typing's Counter cannot be called",
      '    names = {name: getattr(typing, name) for name in typing.__all__}',
      '    for module_name in PRELUDE_NAMES:',
      '        module = importlib.import_module(module_name)',
      '        public = getattr(module, "__all__", [name for name in dir(module) if not name.startswith("_")])',
      "        # A builtin stays the builtin: math's pow would take pow(a, b, mod) away",
      '        names.update({name: getattr(module, name) for name in public if not hasattr(builtins, name)})',
      '    names.update({name: importlib.import_module(name) for name in PRELUDE_MODULES})',
    ].join('\n'));
  });

  // BACKLOG P2-111, a human's decision: the prelude stays the remembered one until its source is read, and the names of sortedcontainers are put in behind a guard.
  // What the script does with them is run by a real python3 in runnerPrelude.test.ts; here its lines
  it("says of the prelude that it is LeetCode's as remembered, not as captured, and names LeetCode's help page on its language environments as the source to check", () => {
    expect(linesBefore('PRELUDE_NAMES = ("collections", "heapq", "bisect", "math", "itertools", "functools")', 3)).toEqual([
      "# LeetCode's prelude, as remembered and not as captured: a Python 3 solution runs there with much of the standard library imported already, so a solution",
      "# copied from LeetCode uses deque, Counter, heappush, bisect_left, inf, lru_cache or accumulate without an import (BACKLOG P2-99). The source to check it",
      "# against is LeetCode's help page on its language environments (BACKLOG P2-111)",
    ]);
  });

  it("gives the names of the package sortedcontainers when it can be imported, and nothing when it cannot: the guard's two branches", () => {
    expect(linesBefore('SORTEDCONTAINERS = ("SortedList", "SortedDict", "SortedSet")', 2)).toEqual([
      "# The names of the package sortedcontainers, third-party: LeetCode's Python is remembered to give them to a solution too. The prelude gives them when the",
      '# package can be imported by the interpreter that runs the examples, and not when it cannot: a NameError for one of them then says what to install (last_line)',
    ]);
    expect(block(twoSumScript, '    names.update({name: importlib.import_module(name) for name in PRELUDE_MODULES})', '    return names')).toBe([
      '    names.update({name: importlib.import_module(name) for name in PRELUDE_MODULES})',
      '    try:',
      '        package = importlib.import_module("sortedcontainers")',
      '    except ImportError:',
      '        # It cannot be imported: nothing is given',
      '        pass',
      '    else:',
      '        names.update({name: getattr(package, name) for name in SORTEDCONTAINERS})',
      '    names.update(ListNode=ListNode, TreeNode=TreeNode)',
      '    return names',
    ].join('\n'));
    // The names the package is asked for, each: a solution copied from LeetCode uses them without an import
    expect(twoSumScript).toContain('SORTEDCONTAINERS = ("SortedList", "SortedDict", "SortedSet")\n');
  });

  it('ends the line of a NameError for one of those names with what to install: the last line of the traceback, then pip install sortedcontainers', () => {
    expect(block(twoSumScript, 'def last_line(error):', '    return line')).toBe([
      'def last_line(error):',
      '    line = traceback.format_exception_only(type(error), error)[-1].strip()',
      '    # A name of the package that the file uses, where the package cannot be imported. With it importable the prelude gives the name, and no such NameError arises',
      '    if isinstance(error, NameError) and any(f"name \'{name}\' is not defined" in str(error) for name in SORTEDCONTAINERS):',
      '        line += ". The package sortedcontainers cannot be imported by this interpreter: pip install sortedcontainers"',
      '    return line',
    ].join('\n'));
  });

  it("holds LeetCode's two node classes, the builders `exampleCases` writes, and the two that turn a node back into LeetCode's list", () => {
    expect(block(twoSumScript, 'class ListNode:', '        self.next = next')).toBe([
      'class ListNode:',
      '    def __init__(self, val=0, next=None):',
      '        self.val = val',
      '        self.next = next',
    ].join('\n'));
    expect(block(twoSumScript, 'class TreeNode:', '        self.right = right')).toBe([
      'class TreeNode:',
      '    def __init__(self, val=0, left=None, right=None):',
      '        self.val = val',
      '        self.left = left',
      '        self.right = right',
    ].join('\n'));
    expect(block(twoSumScript, 'def list_node(values):', '    return head')).toBe([
      'def list_node(values):',
      '    head = None',
      '    for value in reversed(values):',
      '        head = ListNode(value, head)',
      '    return head',
    ].join('\n'));
    expect(block(twoSumScript, 'def tree_node(values):', '    return root')).toBe([
      'def tree_node(values):',
      '    if not values or values[0] is None:',
      '        return None',
      '    root = TreeNode(values[0])',
      '    level = [root]',
      '    index = 1',
      '    while level and index < len(values):',
      '        following = []',
      '        for node in level:',
      '            if index < len(values) and values[index] is not None:',
      '                node.left = TreeNode(values[index])',
      '                following.append(node.left)',
      '            index += 1',
      '            if index < len(values) and values[index] is not None:',
      '                node.right = TreeNode(values[index])',
      '                following.append(node.right)',
      '            index += 1',
      '        level = following',
      '    return root',
    ].join('\n'));
    expect(block(twoSumScript, 'def list_node_values(head):', '    return values')).toBe([
      'def list_node_values(head):',
      '    values = []',
      '    seen = set()',
      '    while head is not None:',
      '        if id(head) in seen:',
      '            raise ValueError("the linked list has a cycle")',
      '        seen.add(id(head))',
      '        values.append(head.val)',
      '        head = head.next',
      '    return values',
    ].join('\n'));
    expect(block(twoSumScript, 'def tree_node_values(root):', '    return values')).toBe([
      'def tree_node_values(root):',
      '    values = []',
      '    seen = set()',
      '    queue = [root]',
      '    for node in queue:',
      '        if node is None:',
      '            values.append(None)',
      '            continue',
      '        if id(node) in seen:',
      '            raise ValueError("the tree has a cycle")',
      '        seen.add(id(node))',
      '        values.append(node.val)',
      '        queue.append(node.left)',
      '        queue.append(node.right)',
      '    while values and values[-1] is None:',
      '        values.pop()',
      '    return values',
    ].join('\n'));
  });

  // P1-11c's review: an output of a `double` is stated rounded (`2.00000`), so a float is compared as a number, with LeetCode's tolerance
  it('compares a float as a number with a tolerance, a boolean with a boolean alone, and a list item by item', () => {
    expect(block(twoSumScript, 'def same(got, expected):', '    return got == expected')).toBe([
      'def same(got, expected):',
      '    if isinstance(got, bool) or isinstance(expected, bool):',
      '        return got is expected',
      '    if isinstance(got, float) or isinstance(expected, float):',
      '        return is_number(got) and is_number(expected) and math.isclose(got, expected, rel_tol=1e-5, abs_tol=1e-5)',
      '    if isinstance(expected, list):',
      '        return isinstance(got, (list, tuple)) and len(got) == len(expected) and all(same(g, e) for g, e in zip(got, expected))',
      '    return got == expected',
    ].join('\n'));
  });

  it('calls the method of a new Solution on each example by name, and writes a line for a pass, for a fail and for a method that raises, then the count', () => {
    expect(block(twoSumScript, '    for number, (arguments, expected) in enumerate(EXAMPLES, start=1):', '    return passed == len(EXAMPLES)')).toBe([
      '    for number, (arguments, expected) in enumerate(EXAMPLES, start=1):',
      '        # The comparison too: an __eq__ that raises, or an integer too large for a float, is this example\'s FAIL. And exit(): its SystemExit',
      '        # would end the thread without a word',
      '        try:',
      '            got = globals()[RETURNS](getattr(solution(), METHOD)(**arguments()))',
      '            if same(got, expected):',
      '                line = f"PASS example {number}"',
      '                passed += 1',
      '            else:',
      '                line = f"FAIL example {number}: got {as_text(got)}, expected {as_text(expected)}"',
      // A method that raises, `exit()` among it: the last line of the traceback, and the next example runs
      '        except (Exception, SystemExit) as error:',
      '            line = f"FAIL example {number}: raised {last_line(error)}"',
      '        report(line)',
      '    report(f"{passed}/{len(EXAMPLES)} examples passed")',
      '    return passed == len(EXAMPLES)',
    ].join('\n'));
    // The last line of a traceback: the exception's type and message (`ZeroDivisionError: division by zero`). What else `last_line` ends a line with is a spec
    // of its own (P2-111)
    expect(twoSumScript).toContain('def last_line(error):\n    line = traceback.format_exception_only(type(error), error)[-1].strip()\n');
  });

  // BACKLOG P2-182: a method that returns nothing changes an argument in place — the runner calls it, then compares that argument after the call with the output
  it('of a problem whose method returns nothing, as LeetCode answered Rotate Array: names the argument it changes, and its loop calls the method, then compares that argument', () => {
    const script = runnerScript(captured(rotateArray), '/s.py');
    const lines = script.split('\n');
    expect(lines.slice(0, 12)).toEqual([
      '# The runner of "LeetCode: Run Examples", written by the LeetCode Problem Fetcher extension: it imports the file below, calls the method of',
      '# Solution on each example of the problem, which returns nothing and changes an argument in place, and reports PASS or FAIL for each to the',
      '# file its first argument names, else to the error output: what is compared is the argument after the call.',
      'SOLUTION_PATH = "/s.py"',
      'SOLUTION_MODULE = "leetcode_solution"',
      'METHOD = "rotate"',
      'RETURNS = "as_returned"',
      'CHANGED = "nums"',
      'EXAMPLES = [',
      '    (lambda: dict(nums=[1, 2, 3, 4, 5, 6, 7], k=3), [5, 6, 7, 1, 2, 3, 4]),',
      '    (lambda: dict(nums=[-1, -100, 3, 99], k=2), [3, 99, -1, -100]),',
      ']',
    ]);
    expect(block(script, '    for number, (arguments, expected) in enumerate(EXAMPLES, start=1):', '    return passed == len(EXAMPLES)')).toEqual([
      '    for number, (arguments, expected) in enumerate(EXAMPLES, start=1):',
      "        # The comparison too: an __eq__ that raises, or an integer too large for a float, is this example's FAIL. And exit(): its SystemExit",
      '        # would end the thread without a word',
      '        try:',
      '            # A method that returns nothing changes an argument in place: what is compared is that argument after the call',
      '            args = arguments()',
      '            getattr(solution(), METHOD)(**args)',
      '            got = globals()[RETURNS](args[CHANGED])',
      '            if same(got, expected):',
      '                line = f"PASS example {number}"',
      '                passed += 1',
      '            else:',
      '                line = f"FAIL example {number}: got {as_text(got)}, expected {as_text(expected)}"',
      '        except (Exception, SystemExit) as error:',
      '            line = f"FAIL example {number}: raised {last_line(error)}"',
      '        report(line)',
      '    report(f"{passed}/{len(EXAMPLES)} examples passed")',
      '    return passed == len(EXAMPLES)',
    ].join('\n'));
    // Around its loop, what a method that returns something has: the head of `run`, and all that follows the loop
    const head = (text: string): string => text.slice(text.indexOf('def run(report):'), text.indexOf('    passed = 0'));
    const tail = (text: string): string => text.slice(text.indexOf('    return passed == len(EXAMPLES)'));
    expect([head(script), tail(script)]).toEqual([head(twoSumScript), tail(twoSumScript)]);
    // A method that returns something names no argument
    expect(lines.filter(line => /^(METHOD|RETURNS|CHANGED) =/.test(line))).toEqual(['METHOD = "rotate"', 'RETURNS = "as_returned"', 'CHANGED = "nums"']);
    expect(twoSumScript).not.toContain('CHANGED');
  });

  // BACKLOG P2-194: a method that returns how many first elements of an argument count — the runner compares that number and those elements, sorted where LeetCode's judge sorts them
  it('of a problem whose method returns how many first elements of an argument count, as LeetCode answered Remove Element: names the argument, whether its judge sorts, and its loop compares the number and those elements', () => {
    const script = runnerScript(captured(removeElement), '/s.py');
    const lines = script.split('\n');
    expect(lines.slice(0, 13)).toEqual([
      '# The runner of "LeetCode: Run Examples", written by the LeetCode Problem Fetcher extension: it imports the file below, calls the method of',
      '# Solution on each example of the problem, which returns how many first elements of an argument count, and reports PASS or FAIL for each to',
      '# the file its first argument names, else to the error output: what is compared is that number and those elements after the call.',
      'SOLUTION_PATH = "/s.py"',
      'SOLUTION_MODULE = "leetcode_solution"',
      'METHOD = "removeElement"',
      'RETURNS = "as_returned"',
      'CHANGED = "nums"',
      'SORTED = True',
      'EXAMPLES = [',
      '    (lambda: dict(nums=[3, 2, 2, 3], val=3), [2, [2, 2]]),',
      '    (lambda: dict(nums=[0, 1, 2, 2, 3, 0, 4, 2], val=2), [5, [0, 1, 4, 0, 3]]),',
      ']',
    ]);
    expect(block(script, '    for number, (arguments, expected) in enumerate(EXAMPLES, start=1):', '    return passed == len(EXAMPLES)')).toEqual([
      '    for number, (arguments, expected) in enumerate(EXAMPLES, start=1):',
      "        # The comparison too: an __eq__ that raises, or an integer too large for a float, is this example's FAIL. And exit(): its SystemExit",
      '        # would end the thread without a word',
      '        try:',
      '            # What is compared is the number the method returns, and as many first elements of the argument after the call: past them, LeetCode compares nothing',
      '            args = arguments()',
      '            returned = getattr(solution(), METHOD)(**args)',
      '            # A number LeetCode\'s typed judge would refuse — a float, a bool, nothing — is this example\'s FAIL, whatever it equals (BACKLOG P2-351). A whole number of',
      '            # another type — numpy\'s int64 — counts as the int its __index__ gives (BACKLOG P2-362)',
      '            try:',
      '                count = operator.index(returned)',
      '            except TypeError:',
      '                count = None',
      '            whole = count is not None and not isinstance(returned, bool)',
      '            changed = list(globals()[RETURNS](args[CHANGED]))',
      '            kept = changed[:count] if whole and count >= 0 else changed',
      '            got = [count, sorted(kept) if SORTED and whole else kept]',
      '            expected = [expected[0], sorted(expected[1]) if SORTED else expected[1]]',
      '            if not whole:',
      '                line = f"FAIL example {number}: returned {as_text(returned)}, expected the whole number {as_text(expected[0])}"',
      '            elif same(got, expected):',
      '                line = f"PASS example {number}"',
      '                passed += 1',
      '            else:',
      '                line = f"FAIL example {number}: got {as_text(got)}, expected {as_text(expected)}"',
      '        except (Exception, SystemExit) as error:',
      '            line = f"FAIL example {number}: raised {last_line(error)}"',
      '        report(line)',
      '    report(f"{passed}/{len(EXAMPLES)} examples passed")',
      '    return passed == len(EXAMPLES)',
    ].join('\n'));
    // The imports of the script, `operator` among them: its index reads the number returned. The head is every problem's (held below)
    expect(block(script, 'import builtins', 'import typing')).toBe([
      'import builtins', 'import importlib', 'import importlib.machinery', 'import importlib.util', 'import json', 'import math', 'import operator', 'import os',
      'import sys', 'import threading', 'import traceback', 'import typing',
    ].join('\n'));
    // Around its loop, what a method that returns something has
    const head = (text: string): string => text.slice(text.indexOf('def run(report):'), text.indexOf('    passed = 0'));
    const tail = (text: string): string => text.slice(text.indexOf('    return passed == len(EXAMPLES)'));
    expect([head(script), tail(script)]).toEqual([head(twoSumScript), tail(twoSumScript)]);
    // Remove Duplicates' judge sorts nothing; no other problem names SORTED
    const duplicates = runnerScript(captured(removeDuplicates), '/s.py').split('\n');
    expect(duplicates.slice(5, 10)).toEqual(['METHOD = "removeDuplicates"', 'RETURNS = "as_returned"', 'CHANGED = "nums"', 'SORTED = False', 'EXAMPLES = [']);
    expect([twoSumScript, runnerScript(captured(rotateArray), '/s.py')].map(text => /^SORTED = /m.test(text))).toEqual([false, false]);
  });

  it('of a problem whose method returns nothing and changes a linked list: the helper of the argument\'s type turns it back after the call', () => {
    const list: RunnableCases = {
      kind: 'cases', method: 'reorderList', returns: 'list_node', changed: 'head',
      examples: [{ arguments: [{ name: 'head', expression: 'list_node([1, 2, 3, 4])' }], expected: '[1, 4, 2, 3]' }],
    };
    // The problem's own part: from the method to the examples
    const lines = runnerScript(list, '/s.py').split('\n');
    expect(lines.slice(lines.findIndex(line => line.startsWith('METHOD = ')), lines.indexOf('EXAMPLES = ['))).toEqual(['METHOD = "reorderList"', 'RETURNS = "list_node_values"', 'CHANGED = "head"']);
  });

  it('reports a file that cannot be imported, or has no class Solution, and runs no example', () => {
    expect(block(twoSumScript, 'def run(report):', '    passed = 0')).toBe([
      'def run(report):',
      '    try:',
      '        module = load()',
      '    except (Exception, SystemExit) as error:',
      '        report(f"ERROR the file {SOLUTION_PATH} could not be imported: {last_line(error)}")',
      '        return False',
      '    solution = getattr(module, "Solution", None)',
      '    if not isinstance(solution, type):',
      '        report(f"ERROR the file {SOLUTION_PATH} has no class Solution")',
      '        return False',
      '    passed = 0',
    ].join('\n'));
  });

  // BACKLOG P2-88: a design problem's examples call the methods they name, in order, on one instance that the first call makes
  it('of a design problem: says what it does, names no method of its own, and lists each example as its calls — the method, the helper of its return or None, its arguments, the output expected — the class\'s first', () => {
    const lines = lruScript.split('\n');
    expect(lines.slice(0, 3)).toEqual([
      '# The runner of "LeetCode: Run Examples", written by the LeetCode Problem Fetcher extension: it imports the file below, makes the class of',
      '# each example by its first call, calls the methods it names on it in order, and reports PASS or FAIL for each example to the file its first',
      '# argument names, else to the error output.',
    ]);
    expect(lines.slice(5, 11)).toEqual([
      'EXAMPLES = [',
      '    [',
      '        ("LRUCache", None, lambda: dict(capacity=2), None),',
      '        ("put", None, lambda: dict(key=1, value=1), None),',
      '        ("put", None, lambda: dict(key=2, value=2), None),',
      '        ("get", "as_returned", lambda: dict(key=1), 1),',
    ]);
    expect(lines.slice(15, 19)).toEqual([
      '        ("get", "as_returned", lambda: dict(key=3), 3),',
      '        ("get", "as_returned", lambda: dict(key=4), 4),',
      '    ],',
      ']',
    ]);
    expect(lines.filter(line => /^(METHOD|RETURNS) =/.test(line))).toEqual([]);
    // A method that returns a node: by the helper that turns it back
    const codec: RunnableCases = { kind: 'design', className: 'Codec', examples: [[{ method: 'Codec', arguments: [], returns: undefined, expected: 'None' },
      { method: 'deserialize', arguments: [{ name: 'data', expression: '"[1,2,3]"' }], returns: 'tree_node', expected: '[1, 2, 3]' }]] };
    expect(runnerScript(codec, '/s.py').split('\n').slice(5, 9)).toEqual([
      'EXAMPLES = [', '    [', '        ("Codec", None, lambda: dict(), None),', '        ("deserialize", "tree_node_values", lambda: dict(data="[1,2,3]"), [1, 2, 3]),',
    ]);
  });

  it('of a design problem: looks for the class its calls make, and runs the calls of each example on one instance, in order, to the first that fails', () => {
    expect(block(lruScript, 'def run(report):', '    passed = 0')).toBe([
      'def run(report):',
      '    try:',
      '        module = load()',
      '    except (Exception, SystemExit) as error:',
      '        report(f"ERROR the file {SOLUTION_PATH} could not be imported: {last_line(error)}")',
      '        return False',
      '    solution = getattr(module, "LRUCache", None)',
      '    if not isinstance(solution, type):',
      '        report(f"ERROR the file {SOLUTION_PATH} has no class LRUCache")',
      '        return False',
      '    passed = 0',
    ].join('\n'));
    expect(block(lruScript, '    for number, calls in enumerate(EXAMPLES, start=1):', '    return passed == len(EXAMPLES)')).toBe([
      '    for number, calls in enumerate(EXAMPLES, start=1):',
      '        # Each example gets an instance of its own, made by its first call, and its arguments built anew, so that one example\'s changes do not reach the next',
      '        instance = None',
      '        line = f"PASS example {number}"',
      '        failed = False',
      '        for at, (method, returns, arguments, expected) in enumerate(calls, start=1):',
      '            # The comparison too: an __eq__ that raises, or an integer too large for a float, is this example\'s FAIL. And exit(): its SystemExit',
      '            # would end the thread without a word. A failed call ends its example: the calls after it are not made',
      '            try:',
      '                if at == 1:',
      '                    instance = solution(**arguments())',
      '                elif returns is None:',
      '                    # A method LeetCode says returns nothing: what it returns is not looked at',
      '                    getattr(instance, method)(**arguments())',
      '                else:',
      '                    got = globals()[returns](getattr(instance, method)(**arguments()))',
      '                    if not same(got, expected):',
      '                        line = f"FAIL example {number}, call {at} ({method}): got {as_text(got)}, expected {as_text(expected)}"',
      '                        failed = True',
      '                        break',
      '            except (Exception, SystemExit) as error:',
      '                line = f"FAIL example {number}, call {at} ({method}): raised {last_line(error)}"',
      '                failed = True',
      '                break',
      '        if not failed:',
      '            passed += 1',
      '        report(line)',
      '    report(f"{passed}/{len(EXAMPLES)} examples passed")',
      '    return passed == len(EXAMPLES)',
    ].join('\n'));
  });

  // What the user's code prints goes to the output: the report is not mixed with it
  it('writes the report to the file the first argument names, else to the error output, in a thread with a large stack and a high recursion limit', () => {
    expect(block(twoSumScript, 'def main():', '    main()')).toBe([
      'def main():',
      '    stream = open(sys.argv[1], "w", encoding="utf-8", errors="backslashreplace") if len(sys.argv) > 1 else sys.stderr',
      '',
      '    def report(line):',
      '        stream.write(line + "\\n")',
      '        stream.flush()',
      '',
      '    outcome = []',
      '    sys.setrecursionlimit(100000)',
      '    try:',
      '        threading.stack_size(512 * 1024 * 1024)',
      '    except (ValueError, RuntimeError):',
      '        pass',
      '    worker = threading.Thread(target=lambda: outcome.append(run(report)))',
      '    worker.start()',
      '    worker.join()',
      '    sys.exit(0 if outcome == [True] else 1)',
      '',
      '',
      'if __name__ == "__main__":',
      '    main()',
    ].join('\n'));
    // Nothing of the script prints: every line of the report goes through `report`
    expect(twoSumScript).not.toMatch(/\bprint\(/);
  });

  it('is indented by four spaces, with no tab, and ends with one line break', () => {
    expect(twoSumScript).not.toContain('\t');
    expect(twoSumScript.split('\n').every(line => /^(?: {4})*\S|^$/.test(line))).toBe(true);
    expect(twoSumScript.endsWith('    main()\n')).toBe(true);
  });
});
