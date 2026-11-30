// The script of the runner of "LeetCode: Run Examples" (BACKLOG P1-11d): the Python that imports the user's file, calls the method of `Solution` on each
// example `exampleCases` read (BACKLOG P1-11c) and says, for each, whether what came back is what was expected. The function behind the command writes it to a
// file and starts Python on it (BACKLOG P1-11e). Pure: no I/O, no `vscode` import. The Python is pinned by its text alone: nothing here runs it.
import { ExampleCases, Returned } from './exampleCases';
import { pythonLiteral } from './literal';

/** What `exampleCases` resolves with for a problem whose examples can be run. */
export type RunnableCases = Extract<ExampleCases, { kind: 'cases' }>;

/** The module name the user's file is imported under: not `__main__`, so a main block of the file (`if __name__ == "__main__":`) runs nothing on import. */
export const SOLUTION_MODULE = 'leetcode_solution';

/** The helper of the script that turns what the method returns into what is compared with the expected output, by the return type. */
const AS_LEETCODE: Readonly<Record<Returned, string>> = {
  value: 'as_returned',
  list_node: 'list_node_values',
  tree_node: 'tree_node_values',
};

/**
 * The part of the script that is the same for every problem: LeetCode's two node classes, the builders `exampleCases` writes an argument with (`list_node`,
 * `tree_node`), the two that turn a node back into LeetCode's list, the comparison, and the run. A float is compared with a tolerance of 1e-5, as an output of
 * a `double` is stated rounded (`2.00000`); a boolean is equal to a boolean alone. Each example gets a `Solution` of its own and its arguments built anew, so
 * that one example's changes do not reach the next. A method that raises — `SystemExit` of an `exit()` among it — or a comparison that raises is a FAIL with
 * the last line of its traceback, and the next example runs. The run is in a thread with a large stack and a high recursion limit: LeetCode's tests reach
 * deeper than Python's default of 1000 calls. The report goes to the file the first argument names, else to the error output: what the user's code prints
 * goes to the output, apart from it (what it writes to the error output does not, so the function behind the command names a file, P1-11e). The exit code
 * is 0 when every example passed, else 1.
 */
const HELPERS = `import builtins
import importlib
import importlib.machinery
import importlib.util
import json
import math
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
            raise ValueError("the linked list returned has a cycle")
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
            raise ValueError("the tree returned has a cycle")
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


def last_line(error):
    return traceback.format_exception_only(type(error), error)[-1].strip()


# LeetCode's prelude: a Python 3 solution runs there with much of the standard library imported already, so a solution copied from LeetCode
# uses deque, Counter, heappush, bisect_left, inf, lru_cache or accumulate without an import (BACKLOG P2-99)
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
    names.update(ListNode=ListNode, TreeNode=TreeNode)
    return names


def load():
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
    solution = getattr(module, "Solution", None)
    if not isinstance(solution, type):
        report(f"ERROR the file {SOLUTION_PATH} has no class Solution")
        return False
    passed = 0
    for number, (arguments, expected) in enumerate(EXAMPLES, start=1):
        # The comparison too: an __eq__ that raises, or an integer too large for a float, is this example's FAIL. And exit(): its SystemExit
        # would end the thread without a word
        try:
            got = globals()[RETURNS](getattr(solution(), METHOD)(**arguments()))
            if same(got, expected):
                line = f"PASS example {number}"
                passed += 1
            else:
                line = f"FAIL example {number}: got {as_text(got)}, expected {as_text(expected)}"
        except (Exception, SystemExit) as error:
            line = f"FAIL example {number}: raised {last_line(error)}"
        report(line)
    report(f"{passed}/{len(EXAMPLES)} examples passed")
    return passed == len(EXAMPLES)


def main():
    stream = open(sys.argv[1], "w", encoding="utf-8") if len(sys.argv) > 1 else sys.stderr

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

/** The Python text of a string: as `pythonLiteral` writes one (P1-11a), whatever characters it holds. */
const pythonString = (value: string): string => pythonLiteral({ kind: 'string', value });

/**
 * The text of the runner's script for `cases`, the examples of a problem, and the user's file at `solutionPath`: the problem's own part — the path, the
 * module name, the method, the name of the helper that turns its return back into LeetCode's list, and per example a function that builds its arguments by
 * name and the expected output — above the part every problem shares (`HELPERS`).
 */
export function runnerScript(cases: RunnableCases, solutionPath: string): string {
  const examples = cases.examples.map(example => {
    const args = example.arguments.map(arg => `${arg.name}=${arg.expression}`).join(', ');
    return `    (lambda: dict(${args}), ${example.expected}),`;
  });
  return [
    '# The runner of "LeetCode: Run Examples", written by the LeetCode Problem Fetcher extension: it imports the file below, calls the method of',
    '# Solution on each example of the problem, and reports PASS or FAIL for each to the file its first argument names, else to the error output.',
    `SOLUTION_PATH = ${pythonString(solutionPath)}`,
    `SOLUTION_MODULE = ${pythonString(SOLUTION_MODULE)}`,
    `METHOD = ${pythonString(cases.method)}`,
    `RETURNS = ${pythonString(AS_LEETCODE[cases.returns])}`,
    'EXAMPLES = [',
    ...examples,
    ']',
    '',
    HELPERS,
  ].join('\n');
}
