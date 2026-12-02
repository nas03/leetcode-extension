// The script of the runner of "LeetCode: Run Examples" (BACKLOG P1-11d): the Python that imports the user's file, calls the method of `Solution` on each
// example `exampleCases` read (BACKLOG P1-11c) — and, for a design problem, makes the class of each example by its first call and calls the rest of its
// methods on it (BACKLOG P2-88), and a method that returns nothing is judged by the argument it changes, after the call (BACKLOG P2-182), and one that returns
// how many of an argument's first elements count by that number and those elements (BACKLOG P2-194) — and says, for
// each, whether what came back is what was expected. The function behind the command writes it to a file and starts Python on it (BACKLOG P1-11e). Pure:
// no I/O, no `vscode` import. The Python is pinned by its text alone: nothing here runs it.
import { DesignCall, ExampleCases, Returned } from './exampleCases';
import { pythonLiteral } from './literal';

/** What `exampleCases` resolves with for a problem whose examples can be run: a method's, or a design problem's. */
export type RunnableCases = Extract<ExampleCases, { kind: 'cases' | 'design' }>;

/** The module name the user's file is imported under: not `__main__`, so a main block of the file (`if __name__ == "__main__":`) runs nothing on import. */
export const SOLUTION_MODULE = 'leetcode_solution';

/** The helper of the script that turns what the method returns into what is compared with the expected output, by the return type. */
const AS_LEETCODE: Readonly<Record<Returned, string>> = {
  value: 'as_returned',
  list_node: 'list_node_values',
  tree_node: 'tree_node_values',
};

/**
 * The part of the script that is the same for every problem, around the class its calls name and the loop of `run` of its kind (`PLAIN`, `IN_PLACE`, `SIZED`, `DESIGN`): LeetCode's two node classes,
 * the builders `exampleCases` writes an argument with (`list_node`, `tree_node`), the two that turn a node back into LeetCode's list, the comparison, and the run. A float is
 * compared with a tolerance of 1e-5, as an output of a `double` is stated rounded (`2.00000`); a boolean is equal to a boolean alone. Each example gets an instance of its own
 * and its arguments built anew, so that one example's changes do not reach the next. A call that raises — `SystemExit` of an `exit()` among it — or a comparison that raises is
 * a FAIL with the last line of its traceback, and the next example runs. The names of the package `sortedcontainers` — `SortedList`, `SortedDict`, `SortedSet` — are
 * given when the interpreter that runs the examples can import it, and not when it cannot: the line of a `NameError` for one of them then ends with `pip install
 * sortedcontainers` (BACKLOG P2-111). The run is in a thread with a large stack and a high recursion limit: LeetCode's tests reach deeper than Python's default of
 * 1000 calls. The report goes to the file the first argument names, else to the error output: what the user's code prints goes to the output, apart from it (what it
 * writes to the error output does not, so the function behind the command names a file, P1-11e). The file is opened with `errors="backslashreplace"`: a character UTF-8
 * cannot hold — a lone surrogate in what came back, in what was expected or in the last line of a traceback — is written by its code, so that the line is written and the
 * examples after it run; with the file strict, the report of that line raised, the thread of the run ended there and the examples after it did not (BACKLOG P2-196).
 * The exit code is 0 when every example passed, else 1.
 */
const helpers = (className: string, run: string): string => `import builtins
import importlib
import importlib.machinery
import importlib.util
import json
import math
import operator
import os
import sys
import threading
import traceback
import typing


class ListNode:
    def __init__(self, val=0, next=None):
        self.val = val
        self.next = next


class TreeNode:
    def __init__(self, val=0, left=None, right=None):
        self.val = val
        self.left = left
        self.right = right


def list_node(values):
    head = None
    for value in reversed(values):
        head = ListNode(value, head)
    return head


def tree_node(values):
    if not values or values[0] is None:
        return None
    root = TreeNode(values[0])
    level = [root]
    index = 1
    while level and index < len(values):
        following = []
        for node in level:
            if index < len(values) and values[index] is not None:
                node.left = TreeNode(values[index])
                following.append(node.left)
            index += 1
            if index < len(values) and values[index] is not None:
                node.right = TreeNode(values[index])
                following.append(node.right)
            index += 1
        level = following
    return root


def as_returned(value):
    return value


def list_node_values(head):
    values = []
    seen = set()
    while head is not None:
        if id(head) in seen:
            raise ValueError("the linked list has a cycle")
        seen.add(id(head))
        values.append(head.val)
        head = head.next
    return values


def tree_node_values(root):
    values = []
    seen = set()
    queue = [root]
    for node in queue:
        if node is None:
            values.append(None)
            continue
        if id(node) in seen:
            raise ValueError("the tree has a cycle")
        seen.add(id(node))
        values.append(node.val)
        queue.append(node.left)
        queue.append(node.right)
    while values and values[-1] is None:
        values.pop()
    return values


def is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def same(got, expected):
    if isinstance(got, bool) or isinstance(expected, bool):
        return got is expected
    if isinstance(got, float) or isinstance(expected, float):
        return is_number(got) and is_number(expected) and math.isclose(got, expected, rel_tol=1e-5, abs_tol=1e-5)
    if isinstance(expected, list):
        return isinstance(got, (list, tuple)) and len(got) == len(expected) and all(same(g, e) for g, e in zip(got, expected))
    return got == expected


def as_text(value):
    try:
        return json.dumps(value, separators=(",", ":"), ensure_ascii=False)
    except (TypeError, ValueError):
        return repr(value)


# The names of the package sortedcontainers, third-party: LeetCode's Python is remembered to give them to a solution too. The prelude gives them when the
# package can be imported by the interpreter that runs the examples, and not when it cannot: a NameError for one of them then says what to install (last_line)
SORTEDCONTAINERS = ("SortedList", "SortedDict", "SortedSet")


def last_line(error):
    line = traceback.format_exception_only(type(error), error)[-1].strip()
    # A name of the package that the file uses, where the package cannot be imported. With it importable the prelude gives the name, and no such NameError arises
    if isinstance(error, NameError) and any(f"name '{name}' is not defined" in str(error) for name in SORTEDCONTAINERS):
        line += ". The package sortedcontainers cannot be imported by this interpreter: pip install sortedcontainers"
    return line


# LeetCode's prelude, as remembered and not as captured: a Python 3 solution runs there with much of the standard library imported already, so a solution
# copied from LeetCode uses deque, Counter, heappush, bisect_left, inf, lru_cache or accumulate without an import (BACKLOG P2-99). The source to check it
# against is LeetCode's help page on its language environments (BACKLOG P2-111)
PRELUDE_NAMES = ("collections", "heapq", "bisect", "math", "itertools", "functools")
PRELUDE_MODULES = PRELUDE_NAMES + ("operator", "string", "re", "random", "copy")


def prelude():
    # typing's names first (List, Optional): those of collections take their place where both have one, as typing's Counter cannot be called
    names = {name: getattr(typing, name) for name in typing.__all__}
    for module_name in PRELUDE_NAMES:
        module = importlib.import_module(module_name)
        public = getattr(module, "__all__", [name for name in dir(module) if not name.startswith("_")])
        # A builtin stays the builtin: math's pow would take pow(a, b, mod) away
        names.update({name: getattr(module, name) for name in public if not hasattr(builtins, name)})
    names.update({name: importlib.import_module(name) for name in PRELUDE_MODULES})
    try:
        package = importlib.import_module("sortedcontainers")
    except ImportError:
        # It cannot be imported: nothing is given
        pass
    else:
        names.update({name: getattr(package, name) for name in SORTEDCONTAINERS})
    names.update(ListNode=ListNode, TreeNode=TreeNode)
    return names


def load():
    # Nothing is written beside the file, into the user's project: an interpreter that writes bytecode would put a __pycache__ folder there for the file, and
    # for what it imports (BACKLOG INFRA-72)
    sys.dont_write_bytecode = True
    # Before the file's folder goes on sys.path: a heapq.py or random.py beside the solution is not the prelude's
    names = prelude()
    sys.path.insert(0, os.path.dirname(os.path.abspath(SOLUTION_PATH)))
    # A loader of its own: a file whose name does not end in .py is Python source too
    loader = importlib.machinery.SourceFileLoader(SOLUTION_MODULE, SOLUTION_PATH)
    spec = importlib.util.spec_from_file_location(SOLUTION_MODULE, SOLUTION_PATH, loader=loader)
    module = importlib.util.module_from_spec(spec)
    # The names a solution uses on LeetCode without importing them: LeetCode's prelude, typing's (List, Optional) and the two node classes. The
    # file's own imports and definitions take their place
    vars(module).update(names)
    # Registered before it runs, as importlib's recipe does: a dataclass of the file looks its module up there
    sys.modules[SOLUTION_MODULE] = module
    spec.loader.exec_module(module)
    return module


def run(report):
    try:
        module = load()
    except (Exception, SystemExit) as error:
        report(f"ERROR the file {SOLUTION_PATH} could not be imported: {last_line(error)}")
        return False
    solution = getattr(module, "${className}", None)
    if not isinstance(solution, type):
        report(f"ERROR the file {SOLUTION_PATH} has no class ${className}")
        return False
${run}


def main():
    stream = open(sys.argv[1], "w", encoding="utf-8", errors="backslashreplace") if len(sys.argv) > 1 else sys.stderr

    def report(line):
        stream.write(line + "\\n")
        stream.flush()

    outcome = []
    sys.setrecursionlimit(100000)
    try:
        threading.stack_size(512 * 1024 * 1024)
    except (ValueError, RuntimeError):
        pass
    worker = threading.Thread(target=lambda: outcome.append(run(report)))
    worker.start()
    worker.join()
    sys.exit(0 if outcome == [True] else 1)


if __name__ == "__main__":
    main()
`;

/** What the script says of itself in its first lines, and the loop of `run` once the class is found: per example a line, then the count. */
interface Part {
  readonly comments: readonly string[];
  readonly run: string;
}

/**
 * The loop of `run` for a problem whose examples call one method, with `got` as its step that obtains what is compared with the output: per example that step in a `try`, then a line for a
 * pass, for a fail and for a method that raises; the count at the end. With `refused`, a test and its line: where the test holds after the step, the example fails with that line and
 * nothing is compared.
 */
const loop = (got: string, refused?: { readonly test: string; readonly line: string }): string => `    passed = 0
    for number, (arguments, expected) in enumerate(EXAMPLES, start=1):
        # The comparison too: an __eq__ that raises, or an integer too large for a float, is this example's FAIL. And exit(): its SystemExit
        # would end the thread without a word
        try:
${got}
${refused ? `            if ${refused.test}:
                line = ${refused.line}
            elif` : '            if'} same(got, expected):
                line = f"PASS example {number}"
                passed += 1
            else:
                line = f"FAIL example {number}: got {as_text(got)}, expected {as_text(expected)}"
        except (Exception, SystemExit) as error:
            line = f"FAIL example {number}: raised {last_line(error)}"
        report(line)
    report(f"{passed}/{len(EXAMPLES)} examples passed")
    return passed == len(EXAMPLES)`;

/** Of a problem whose examples call one method: a new `Solution` for each, and what the method returns compared with the output. */
const PLAIN: Part = {
  comments: [
    '# The runner of "LeetCode: Run Examples", written by the LeetCode Problem Fetcher extension: it imports the file below, calls the method of',
    '# Solution on each example of the problem, and reports PASS or FAIL for each to the file its first argument names, else to the error output.',
  ],
  run: loop('            got = globals()[RETURNS](getattr(solution(), METHOD)(**arguments()))'),
};

/**
 * Of a problem whose method returns nothing and changes an argument in place (BACKLOG P2-182): a new `Solution` for each too; the method is called, and the argument `metaData` names
 * (`CHANGED`) is compared with the output after the call, turned back as a return would be (`RETURNS`). What the method returned is not looked at.
 */
const IN_PLACE: Part = {
  comments: [
    '# The runner of "LeetCode: Run Examples", written by the LeetCode Problem Fetcher extension: it imports the file below, calls the method of',
    '# Solution on each example of the problem, which returns nothing and changes an argument in place, and reports PASS or FAIL for each to the',
    '# file its first argument names, else to the error output: what is compared is the argument after the call.',
  ],
  run: loop(`            # A method that returns nothing changes an argument in place: what is compared is that argument after the call
            args = arguments()
            getattr(solution(), METHOD)(**args)
            got = globals()[RETURNS](args[CHANGED])`),
};

/**
 * Of a problem whose method returns how many of an argument's first elements count (BACKLOG P2-194): a new `Solution` for each too; the method is called, and what is compared is the list of
 * what it returned and as many first elements of the argument `metaData` names (`CHANGED`) after the call, those elements sorted when LeetCode's judge sorts them (`SORTED`), and the
 * expected ones with them. As LeetCode's judge, a number not the one expected fails whatever the elements, and a return that is no whole number — a float, a `bool`, nothing — fails with
 * a line of its own, whatever it equals (BACKLOG P2-351); a whole number of another type — `numpy`'s `int64`, as any value with `__index__` — counts as the `int` that gives, and the number
 * compared and cut by is that `int` (BACKLOG P2-362).
 */
const SIZED: Part = {
  comments: [
    '# The runner of "LeetCode: Run Examples", written by the LeetCode Problem Fetcher extension: it imports the file below, calls the method of',
    '# Solution on each example of the problem, which returns how many first elements of an argument count, and reports PASS or FAIL for each to',
    '# the file its first argument names, else to the error output: what is compared is that number and those elements after the call.',
  ],
  run: loop(`            # What is compared is the number the method returns, and as many first elements of the argument after the call: past them, LeetCode compares nothing
            args = arguments()
            returned = getattr(solution(), METHOD)(**args)
            # A number LeetCode's typed judge would refuse — a float, a bool, nothing — is this example's FAIL, whatever it equals (BACKLOG P2-351). A whole number of
            # another type — numpy's int64 — counts as the int its __index__ gives (BACKLOG P2-362)
            try:
                count = operator.index(returned)
            except TypeError:
                count = None
            whole = count is not None and not isinstance(returned, bool)
            changed = list(globals()[RETURNS](args[CHANGED]))
            kept = changed[:count] if whole and count >= 0 else changed
            got = [count, sorted(kept) if SORTED and whole else kept]
            expected = [expected[0], sorted(expected[1]) if SORTED else expected[1]]`,
  { test: 'not whole', line: 'f"FAIL example {number}: returned {as_text(returned)}, expected the whole number {as_text(expected[0])}"' }),
};

/**
 * Of a design problem (BACKLOG P2-88): each example a list of calls — the method, the helper that turns its return back or `None`, a function that builds its arguments by
 * name, and the expected output —, made in order on an instance that the first call, the class's, makes.
 */
const DESIGN: Part = {
  comments: [
    '# The runner of "LeetCode: Run Examples", written by the LeetCode Problem Fetcher extension: it imports the file below, makes the class of',
    '# each example by its first call, calls the methods it names on it in order, and reports PASS or FAIL for each example to the file its first',
    '# argument names, else to the error output.',
  ],
  run: `    passed = 0
    for number, calls in enumerate(EXAMPLES, start=1):
        # Each example gets an instance of its own, made by its first call, and its arguments built anew, so that one example's changes do not reach the next
        instance = None
        line = f"PASS example {number}"
        failed = False
        for at, (method, returns, arguments, expected) in enumerate(calls, start=1):
            # The comparison too: an __eq__ that raises, or an integer too large for a float, is this example's FAIL. And exit(): its SystemExit
            # would end the thread without a word. A failed call ends its example: the calls after it are not made
            try:
                if at == 1:
                    instance = solution(**arguments())
                elif returns is None:
                    # A method LeetCode says returns nothing: what it returns is not looked at
                    getattr(instance, method)(**arguments())
                else:
                    got = globals()[returns](getattr(instance, method)(**arguments()))
                    if not same(got, expected):
                        line = f"FAIL example {number}, call {at} ({method}): got {as_text(got)}, expected {as_text(expected)}"
                        failed = True
                        break
            except (Exception, SystemExit) as error:
                line = f"FAIL example {number}, call {at} ({method}): raised {last_line(error)}"
                failed = True
                break
        if not failed:
            passed += 1
        report(line)
    report(f"{passed}/{len(EXAMPLES)} examples passed")
    return passed == len(EXAMPLES)`,
};

/** The Python text of a string: as `pythonLiteral` writes one (P1-11a), whatever characters it holds. */
const pythonString = (value: string): string => pythonLiteral({ kind: 'string', value });

/** The arguments of a call as Python writes them for a call by name: `nums=[2, 7, 11, 15], target=9`. */
const named = (call: Pick<DesignCall, 'arguments'>): string => call.arguments.map(arg => `${arg.name}=${arg.expression}`).join(', ');

/** The problem's own part of the script: what names the calls — the method, the helper of what is compared, and of a method that returns nothing the argument it changes —, and per example what builds its arguments by name and the output expected. */
function own(cases: RunnableCases): string[] {
  if (cases.kind === 'cases') {
    return [
      `METHOD = ${pythonString(cases.method)}`,
      `RETURNS = ${pythonString(AS_LEETCODE[cases.returns])}`,
      ...(cases.changed === undefined ? [] : [`CHANGED = ${pythonString(cases.changed)}`]),
      ...(cases.sized === undefined ? [] : [`SORTED = ${cases.sized.sorted ? 'True' : 'False'}`]),
      'EXAMPLES = [',
      ...cases.examples.map(example => `    (lambda: dict(${named(example)}), ${example.expected}),`),
      ']',
    ];
  }
  return ['EXAMPLES = [', ...cases.examples.flatMap(example => [
    '    [',
    ...example.map(call => `        (${pythonString(call.method)}, ${call.returns === undefined ? 'None' : pythonString(AS_LEETCODE[call.returns])}, lambda: dict(${named(call)}), ${call.expected}),`),
    '    ],',
  ]), ']'];
}

/**
 * The text of the runner's script for `cases`, the examples of a problem, and the user's file at `solutionPath`: the problem's own part (`own`) — the path and
 * the module name besides — above the part every problem shares (`helpers`), which names the class its calls do: `Solution`, or a design problem's.
 */
export function runnerScript(cases: RunnableCases, solutionPath: string): string {
  const part = cases.kind === 'design' ? DESIGN : cases.sized !== undefined ? SIZED : cases.changed === undefined ? PLAIN : IN_PLACE;
  return [
    ...part.comments,
    `SOLUTION_PATH = ${pythonString(solutionPath)}`,
    `SOLUTION_MODULE = ${pythonString(SOLUTION_MODULE)}`,
    ...own(cases),
    '',
    helpers(cases.kind === 'design' ? cases.className : 'Solution', part.run),
  ].join('\n');
}
