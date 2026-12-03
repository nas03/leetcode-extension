import { describe, expect, it } from 'vitest';
import { htmlToText } from '../../../text/html';
import { designCases, designOutputs, DesignCases, ExampleCases, ExamplesSource, exampleCases, exampleOutputs, Returned } from '../../../text/exampleCases';
import addTwoNumbers from '../responses/live-examples-add-two-numbers.json';
import maxPathSum from '../responses/live-examples-binary-tree-maximum-path-sum.json';
import flatten from '../responses/live-examples-flatten-binary-tree-to-linked-list.json';
import findMedian from '../responses/live-find-median-from-data-stream.json';
import lruCache from '../responses/live-examples-lru-cache.json';
import twoSumExamples from '../responses/live-examples-two-sum.json';
import mergeKLists from '../responses/live-merge-k-sorted-lists.json';
import mergeSortedArray from '../responses/live-examples-merge-sorted-array.json';
import minWindow from '../responses/live-minimum-window-substring.json';
import numberOf1Bits from '../responses/live-number-of-1-bits.json';
import removeDuplicates from '../responses/live-examples-remove-duplicates-from-sorted-array.json';
import removeElement from '../responses/live-examples-remove-element.json';
import reorderList from '../responses/live-examples-reorder-list.json';
import rotateArray from '../responses/live-examples-rotate-array.json';
import twoSum from '../responses/live-two-sum.json';

// BACKLOG P1-11c: each example as the runner of "LeetCode: Run Examples" takes it. Everything is LeetCode's as captured on 2026-11-30
// (src/test/unit/responses/, the descriptions as `htmlToText` writes them with their examples kept): the answers to `fetchExamples`' own query for Two Sum, Add
// Two Numbers, Binary Tree Maximum Path Sum and LRU Cache (`live-examples-*.json`) whole — and, captured on 2026-12-01 for a method that returns nothing, Rotate
// Array and Merge Sorted Array (P2-182), and for such a method over a linked list and over a tree, Reorder List and Flatten Binary Tree to Linked List (P2-193) —;
// for Merge k Sorted Lists, Minimum Window Substring, Number of 1 Bits and Find Median from Data Stream the description alone (`live-*.json`), their test
// cases and `metaData` as remembered (P2-87). LeetCode sends `exampleTestcases` as one text, which the crawler hands over line by line (P2-95;
// `examples.test.ts` feeds its result to `exampleCases`): it stands here as the one text of `testcases`.
// Each capture by its source, as CLAUDE.md's "Network" convention asks (BACKLOG P2-299, P2-398): every one a human's, made with a script of
// .claude/loop/live-capture/, unauthenticated, and copied byte for byte; what it holds is in the record of the item named with it —
//   live-two-sum.json, live-merge-k-sorted-lists.json, live-minimum-window-substring.json, live-number-of-1-bits.json,
//     live-find-median-from-data-stream.json (2026-11-30, capture.mjs; BACKLOG P2-62)
//   live-examples-two-sum.json, live-examples-add-two-numbers.json, live-examples-binary-tree-maximum-path-sum.json, live-examples-lru-cache.json
//     (2026-11-30, capture2.mjs; BACKLOG P2-87)
//   live-examples-rotate-array.json, live-examples-merge-sorted-array.json (2026-12-01, capture3.mjs; BACKLOG P2-182)
//   live-examples-reorder-list.json, live-examples-flatten-binary-tree-to-linked-list.json (2026-12-01, capture4.mjs; BACKLOG P2-193)
//   live-examples-remove-duplicates-from-sorted-array.json, live-examples-remove-element.json (2026-12-02, capture5.mjs; BACKLOG P2-194)

/** A captured answer to `fetchExamples`' query, as the source `exampleCases` reads: the description as text, the test cases as their one text. */
function captured(capture: { data: { question: { content: string; exampleTestcases: string; metaData: string } } }): ExamplesSource {
  const { content, exampleTestcases, metaData } = capture.data.question;
  return { description: htmlToText(content, { keepExamples: true }), testcases: [exampleTestcases], metaData };
}

/** The captured description of `capture`, as text with its examples kept. */
const text = (capture: { data: { question: { content: string | null } } }): string => htmlToText(capture.data.question.content ?? '', { keepExamples: true });

/** A `metaData` text: the method `name`, its parameters as `[name, type]`, its return type. */
function meta(name: string, params: [string, string][], returns: string): string {
  return JSON.stringify({ name, params: params.map(([param, type]) => ({ name: param, type })), return: { type: returns } });
}

const twoSumSource = captured(twoSumExamples);

/**
 * The examples of a problem, as `exampleCases` resolves with them: per example, its arguments as `name=expression` and its expected output — and, of a method that returns nothing, the
 * argument it changes (P2-182).
 */
function cases(result: ExampleCases): { method: string; returns: string; changed?: string; sized?: { sorted: boolean }; examples: [string[], string][] } | ExampleCases {
  return result.kind === 'cases'
    ? {
      method: result.method, returns: result.returns, changed: result.changed, sized: result.sized,
      examples: result.examples.map(example => [example.arguments.map(arg => `${arg.name}=${arg.expression}`), example.expected] as [string[], string]),
    }
    : result;
}

/** The `metaData` of a method that returns nothing, as LeetCode writes it for Rotate Array (`live-examples-rotate-array.json`): `output` names, by `paramindex`, the argument its output is read from. */
function inPlace(name: string, params: [string, string][], paramindex: unknown): string {
  return JSON.stringify({ name, params: params.map(([param, type]) => ({ name: param, type })), return: { type: 'void' }, output: { paramindex } });
}

/** A call of a design problem's example as the specs write it: its method, its arguments as `name=expression`, what returns (nothing: compared with nothing) and the output expected. */
const call = (method: string, args: string[], returns?: Returned, expected = 'None'): [string, string[], string | undefined, string] => [method, args, returns, expected];

/** A design problem's examples, as `designCases` resolves with them: per example, per call, what `call` writes. */
function design(result: DesignCases): { className: string; examples: [string, string[], string | undefined, string][][] } | DesignCases {
  return result.kind === 'design'
    ? { className: result.className, examples: result.examples.map(example => example.map(one => call(one.method, one.arguments.map(arg => `${arg.name}=${arg.expression}`), one.returns, one.expected))) }
    : result;
}

/** The `metaData` of a design problem as LeetCode writes it (`live-examples-lru-cache.json`): its class, what its constructor takes, and its methods. */
function designMeta(className: string, constructor: [string, string][], ...methods: [string, [string, string][], string][]): string {
  const parameters = (params: [string, string][]): { name: string; type: string }[] => params.map(([name, type]) => ({ name, type }));
  return JSON.stringify({
    classname: className, systemdesign: true, constructor: { params: parameters(constructor) },
    methods: methods.map(([name, params, returns]) => ({ name, params: parameters(params), return: { type: returns } })),
  });
}

describe('exampleOutputs', () => {
  it.each([
    ['live-two-sum.json (code spans)', twoSum, ["'[0,1]'", "'[1,2]'", "'[0,1]'"]],
    ['live-examples-add-two-numbers.json (a code block)', addTwoNumbers, ['[7,0,8]', '[0]', '[8,9,9,9,0,0,0,1]']],
    ['live-number-of-1-bits.json (spans of its own)', numberOf1Bits, ['3', '1', '30']],
    ['live-minimum-window-substring.json', minWindow, ['"BANC"', '"a"', '""']],
    ['live-examples-lru-cache.json (a design problem: a line Output without its colon)', lruCache, []],
    ['live-examples-rotate-array.json (a method that returns nothing)', rotateArray, ['[5,6,7,1,2,3,4]', '[3,99,-1,-100]']],
    ['live-examples-merge-sorted-array.json (a method that returns nothing)', mergeSortedArray, ['[1,2,2,3,5,6]', '[1]', '[1]']],
    ['live-examples-reorder-list.json (a method that returns nothing over a linked list)', reorderList, ['[1,4,2,3]', '[1,5,2,4,3]']],
    ['live-examples-flatten-binary-tree-to-linked-list.json (a method that returns nothing over a tree)', flatten, ['[1,null,2,null,3,null,4,null,5,null,6]', '[]', '[0]']],
    ['live-examples-remove-duplicates-from-sorted-array.json (a number, then the argument)', removeDuplicates, ['2, nums = [1,2,_]', '5, nums = [0,1,2,3,4,_,_,_,_,_]']],
    ['live-examples-remove-element.json (a number, then the argument)', removeElement, ['2, nums = [2,2,_,_]', '5, nums = [0,1,4,0,3,_,_,_]']],
  ])('reads the Output: lines of %s', (_capture, capture, outputs) => {
    expect(exampleOutputs(text(capture))).toEqual(outputs);
  });

  it('reads a label in any case, after any indentation, and an empty string where nothing follows it; not a line where it stands later', () => {
    expect(exampleOutputs('Example 1:\n\tOUTPUT :  [1, 2] \noutput:\nThe Output: 4\nOutputs: 5\n  Output:7')).toEqual(['[1, 2]', '', '7']);
  });
});

// BACKLOG P2-88a: a design problem states no `Output:` line — what each call returned stands on the line under a line `Output` alone
describe('designOutputs', () => {
  it.each([
    ['live-examples-lru-cache.json', lruCache, ['[null, null, null, 1, null, -1, null, -1, 3, 4]']],
    ['live-find-median-from-data-stream.json', findMedian, ['[null, null, null, 1.5, null, 2.0]']],
  ])('reads the output of each example of the design problem in %s: the line under a line Output', (_capture, capture, outputs) => {
    expect(designOutputs(text(capture))).toEqual(outputs);
  });

  it('reads a label in any case, and an empty string where no line follows; not a line Output with its colon, which exampleOutputs reads', () => {
    expect(designOutputs('Input\n[1]\nOutput\n[2]\n  output  \n[3]\nOutput: 4\nOutput\n')).toEqual(['[2]', '[3]', '']);
    expect(exampleOutputs('Output\n[2]')).toEqual([]);
    // A description that ends on the line Output: no line follows it
    expect(designOutputs('Output')).toEqual(['']);
  });
});

describe('exampleCases', () => {
  // A problem of values, of linked lists, of a list of linked lists, of a tree, of strings and of numbers stated in spans of LeetCode's own
  it.each([
    ['Two Sum (lists of integers; outputs in code spans)', twoSumSource, {
      method: 'twoSum', returns: 'value', examples: [
        [['nums=[2, 7, 11, 15]', 'target=9'], '[0, 1]'],
        [['nums=[3, 2, 4]', 'target=6'], '[1, 2]'],
        [['nums=[3, 3]', 'target=6'], '[0, 1]'],
      ],
    }],
    ['Add Two Numbers (linked lists; `metaData` with CRLF line endings)', captured(addTwoNumbers), {
      method: 'addTwoNumbers', returns: 'list_node', examples: [
        [['l1=list_node([2, 4, 3])', 'l2=list_node([5, 6, 4])'], '[7, 0, 8]'],
        [['l1=list_node([0])', 'l2=list_node([0])'], '[0]'],
        [['l1=list_node([9, 9, 9, 9, 9, 9, 9])', 'l2=list_node([9, 9, 9, 9])'], '[8, 9, 9, 9, 0, 0, 0, 1]'],
      ],
    }],
    ['Merge k Sorted Lists (a list of linked lists)', {
      description: text(mergeKLists),
      testcases: ['[[1,4,5],[1,3,4],[2,6]]\n[]\n[[]]'],
      metaData: meta('mergeKLists', [['lists', 'ListNode[]']], 'ListNode'),
    }, {
      method: 'mergeKLists', returns: 'list_node', examples: [
        [['lists=[list_node([1, 4, 5]), list_node([1, 3, 4]), list_node([2, 6])]'], '[1, 1, 2, 3, 4, 4, 5, 6]'],
        [['lists=[]'], '[]'],
        [['lists=[list_node([])]'], '[]'],
      ],
    }],
    ['Binary Tree Maximum Path Sum (a tree)', captured(maxPathSum), {
      method: 'maxPathSum', returns: 'value', examples: [
        [['root=tree_node([1, 2, 3])'], '6'],
        [['root=tree_node([-10, 9, 20, None, None, 15, 7])'], '42'],
      ],
    }],
    ['Minimum Window Substring (strings)', {
      description: text(minWindow),
      testcases: ['"ADOBECODEBANC"\n"ABC"\n"a"\n"a"\n"a"\n"aa"'],
      metaData: meta('minWindow', [['s', 'string'], ['t', 'String']], 'string'),
    }, {
      method: 'minWindow', returns: 'value', examples: [
        [['s="ADOBECODEBANC"', 't="ABC"'], '"BANC"'],
        [['s="a"', 't="a"'], '"a"'],
        [['s="a"', 't="aa"'], '""'],
      ],
    }],
    ['Number of 1 Bits (outputs in spans of its own)', {
      description: text(numberOf1Bits),
      testcases: ['11\n128\n2147483645'],
      metaData: meta('hammingWeight', [['n', 'int']], 'int'),
    }, {
      method: 'hammingWeight', returns: 'value', examples: [[['n=11'], '3'], [['n=128'], '1'], [['n=2147483645'], '30']],
    }],
    // BACKLOG P2-182: a method that returns nothing changes an argument in place — the one `metaData` names (`changed`) is what the `Output:` states, after the call
    ['Rotate Array (a method that returns nothing: the argument it changes, as LeetCode names it)', captured(rotateArray), {
      method: 'rotate', returns: 'value', changed: 'nums', examples: [
        [['nums=[1, 2, 3, 4, 5, 6, 7]', 'k=3'], '[5, 6, 7, 1, 2, 3, 4]'],
        [['nums=[-1, -100, 3, 99]', 'k=2'], '[3, 99, -1, -100]'],
      ],
    }],
    ['Merge Sorted Array (a method that returns nothing, of four parameters; `metaData` with CRLF line endings)', captured(mergeSortedArray), {
      method: 'merge', returns: 'value', changed: 'nums1', examples: [
        [['nums1=[1, 2, 3, 0, 0, 0]', 'm=3', 'nums2=[2, 5, 6]', 'n=3'], '[1, 2, 2, 3, 5, 6]'],
        [['nums1=[1]', 'm=1', 'nums2=[]', 'n=0'], '[1]'],
        [['nums1=[0]', 'm=0', 'nums2=[1]', 'n=1'], '[1]'],
      ],
    }],
    // BACKLOG P2-193: such a method over a linked list and over a tree — the argument is a node, built by the helper of its type and named by `changed`, as LeetCode answered it
    ['Reorder List (a method that returns nothing over a linked list, as captured)', captured(reorderList), {
      method: 'reorderList', returns: 'list_node', changed: 'head', examples: [
        [['head=list_node([1, 2, 3, 4])'], '[1, 4, 2, 3]'],
        [['head=list_node([1, 2, 3, 4, 5])'], '[1, 5, 2, 4, 3]'],
      ],
    }],
    ['Flatten Binary Tree to Linked List (a method that returns nothing over a tree, as captured)', captured(flatten), {
      method: 'flatten', returns: 'tree_node', changed: 'root', examples: [
        [['root=tree_node([1, 2, 5, 3, 4, None, 6])'], '[1, None, 2, None, 3, None, 4, None, 5, None, 6]'],
        [['root=tree_node([])'], '[]'],
        [['root=tree_node([0])'], '[0]'],
      ],
    }],
    // BACKLOG P2-194: a method that returns how many first elements of an argument count — the number and those elements are compared, as LeetCode's judge does: in order for Remove
    // Duplicates, sorted for Remove Element, whose judge sorts them (`sized`); what stands past them, `_` in the outputs, is not read
    ['Remove Duplicates from Sorted Array (a number, and as many first elements of the argument, in order; as captured)', captured(removeDuplicates), {
      method: 'removeDuplicates', returns: 'value', changed: 'nums', sized: { sorted: false }, examples: [
        [['nums=[1, 1, 2]'], '[2, [1, 2]]'],
        [['nums=[0, 0, 1, 1, 1, 2, 2, 3, 3, 4]'], '[5, [0, 1, 2, 3, 4]]'],
      ],
    }],
    ['Remove Element (a number, and as many first elements of the argument, sorted by its judge; `metaData` with CRLF line endings; as captured)', captured(removeElement), {
      method: 'removeElement', returns: 'value', changed: 'nums', sized: { sorted: true }, examples: [
        [['nums=[3, 2, 2, 3]', 'val=3'], '[2, [2, 2]]'],
        [['nums=[0, 1, 2, 2, 3, 0, 4, 2]', 'val=2'], '[5, [0, 1, 4, 0, 3]]'],
      ],
    }],
  ])('reads each example of %s, in order', (_problem, source, expected) => {
    expect(cases(exampleCases(source))).toEqual(expected);
  });

  it('reads the test cases as lines, whatever texts they stand in: one per example, one per argument, a blank line none', () => {
    const expected = cases(exampleCases(twoSumSource));
    expect(cases(exampleCases({ ...twoSumSource, testcases: ['[2,7,11,15]\n9', '[3,2,4]\n6', '[3,3]\n6'] }))).toEqual(expected);
    expect(cases(exampleCases({ ...twoSumSource, testcases: ['[2,7,11,15]', '9', '[3,2,4]', '6', '[3,3]', '6'] }))).toEqual(expected);
    expect(cases(exampleCases({ ...twoSumSource, testcases: ['[2,7,11,15]\r\n9\n\n[3,2,4]\n6\n  \n[3,3]\n6\n'] }))).toEqual(expected);
  });

  it.each([
    ['integer', '-3', '-3'], ['long', '2147483648', '2147483648'], ['double', '2.00000', '2.00000'], ['float', '0.5', '0.5'],
    ['boolean', 'true', 'True'], ['character', '"a"', '"a"'], ['char', '"."', '"."'], ['String', '"a b"', '"a b"'],
    ['integer[][]', '[[1,2],[3]]', '[[1, 2], [3]]'], ['list<integer>', '[1,2]', '[1, 2]'], ['List<List<String>>', '[["a"],[]]', '[["a"], []]'],
    ['character[][]', '[["5","."]]', '[["5", "."]]'], ['list<string>', '[]', '[]'],
    ['ListNode', '[]', 'list_node([])'], ['TreeNode', '[1,null,2]', 'tree_node([1, None, 2])'], ['TreeNode', '[]', 'tree_node([])'],
    ['list<TreeNode>', '[[1],[2,null,3]]', '[tree_node([1]), tree_node([2, None, 3])]'], ['ListNode[][]', '[[[1]]]', '[[list_node([1])]]'],
  ])('writes an argument of type %s given as %s as %s', (type, given, written) => {
    const result = exampleCases({ description: 'Output: 1', testcases: [given], metaData: meta('f', [['x', type]], 'integer') });
    expect(cases(result)).toEqual({ method: 'f', returns: 'value', examples: [[[`x=${written}`], '1']] });
  });

  it.each([
    ['ListNode', '[1,2]', 'list_node'], ['TreeNode', '[1,null,2]', 'tree_node'], ['listnode', '[]', 'list_node'], ['integer', '7', 'value'],
    ['list<integer>', '[]', 'value'], ['boolean[]', '[true]', 'value'], ['double', '2.00000', 'value'],
  ])('says what a method returning %s, its output stated as %s, returns: %s', (type, output, returns) => {
    const result = exampleCases({ description: `Output: ${output}`, testcases: ['1'], metaData: meta('f', [['x', 'integer']], type) });
    expect(result.kind === 'cases' && result.returns).toBe(returns);
  });

  it.each([
    ['ListNode', '[1,null]'], ['ListNode', '1'], ['TreeNode', '[[1]]'], ['integer', '[7]'], ['integer', 'null'], ['list<integer>', '7'], ['string', '1'],
  ])('refuses a method returning %s whose output is stated as %s by mismatch', (type, output) => {
    expect(exampleCases({ description: `Output: ${output}`, testcases: ['1'], metaData: meta('f', [['x', 'integer']], type) }))
      .toEqual({ kind: 'refused', reason: 'mismatch', detail: `Output: ${output}` });
  });

  it.each([
    ['metaData', 'no JSON', { metaData: '{"name":"twoSum"' }],
    ['metaData', 'a JSON list', { metaData: '[]' }],
    ['metaData', 'JSON null', { metaData: 'null' }],
    ['metaData', 'no name', { metaData: JSON.stringify({ params: [{ name: 'x', type: 'integer' }], return: { type: 'integer' } }) }],
    ['metaData', 'a name that is no Python name', { metaData: meta('two sum', [['x', 'integer']], 'integer') }],
    ['metaData', 'no params', { metaData: JSON.stringify({ name: 'f', return: { type: 'integer' } }) }],
    ['metaData', 'an empty params', { metaData: meta('f', [], 'integer') }],
    ['metaData', 'a parameter without a type', { metaData: JSON.stringify({ name: 'f', params: [{ name: 'x' }], return: { type: 'integer' } }) }],
    ['metaData', 'a parameter that is no object', { metaData: JSON.stringify({ name: 'f', params: ['x'], return: { type: 'integer' } }) }],
    ['metaData', 'a parameter name that is no Python name', { metaData: meta('f', [['x-1', 'integer']], 'integer') }],
    ['metaData', 'a parameter named as a Python keyword', { metaData: meta('f', [['from', 'integer']], 'integer') }],
    ['metaData', 'a method named as a Python keyword', { metaData: meta('lambda', [['x', 'integer']], 'integer') }],
    ['metaData', 'a parameter named twice', { metaData: meta('f', [['x', 'integer'], ['x', 'integer']], 'integer') }],
    ['metaData', 'no return', { metaData: JSON.stringify({ name: 'f', params: [{ name: 'x', type: 'integer' }] }) }],
    ['metaData', 'a return without a type', { metaData: JSON.stringify({ name: 'f', params: [{ name: 'x', type: 'integer' }], return: {} }) }],
    // A design problem's `metaData` by the backlog's spellings and LeetCode's (P2-88b) is read as a design problem's, not as a plain method's — read so, each would be refused by `outputs`
    // but the second, by `metaData`
    ['metaData', 'a design problem by its class name alone, spelled as in the backlog', { metaData: JSON.stringify({ className: 'LRUCache', name: 'f', params: [{ name: 'x', type: 'integer' }], return: { type: 'integer' } }) }],
    ['count', 'a design problem with a constructor and no methods, spelled as in LeetCode\'s answer: the test cases are Two Sum\'s, not its calls', { metaData: JSON.stringify({ classname: 'LRUCache', constructor: { params: [] }, methods: [] }) }],
    ['metaData', 'a design problem by its mark alone, spelled as in the backlog', { metaData: JSON.stringify({ systemDesign: true, name: 'f', params: [{ name: 'x', type: 'integer' }], return: { type: 'integer' } }) }],
    ['type', 'a parameter of a type not known', { metaData: meta('cloneGraph', [['node', 'Node']], 'Node') }, 'Node'],
    ['type', 'a list of a type not known', { metaData: meta('f', [['x', 'list<Node>']], 'integer') }, 'list<Node>'],
    ['type', 'a return of a type not known', { metaData: meta('f', [['x', 'integer']], 'Node') }, 'Node'],
    // A method that returns nothing is run by the argument `metaData` names (P2-182): one for which it names none — no `output`, or an index that is no parameter's — stays refused, as it was
    ['type', 'a void return for which metaData names no argument', { metaData: meta('rotate', [['x', 'integer']], 'void') }, 'void'],
    ['type', 'a void return whose output names no index', { metaData: inPlace('twoSum', [['nums', 'integer[]'], ['target', 'integer']], undefined) }, 'void'],
    ['type', 'a void return whose output names its argument by a text', { metaData: inPlace('twoSum', [['nums', 'integer[]'], ['target', 'integer']], '0') }, 'void'],
    ['type', 'a void return whose output names its argument by a number that is not an integer', { metaData: inPlace('twoSum', [['nums', 'integer[]'], ['target', 'integer']], 0.5) }, 'void'],
    ['type', 'a void return whose output names its argument by a negative number', { metaData: inPlace('twoSum', [['nums', 'integer[]'], ['target', 'integer']], -1) }, 'void'],
    ['type', 'a void return whose output names its argument by the index of no parameter', { metaData: inPlace('twoSum', [['nums', 'integer[]'], ['target', 'integer']], 2) }, 'void'],
    // `void` is matched in lower case alone, as a method of a design problem's is
    ['type', 'a return written `Void`, with an output that names an argument', { metaData: inPlace('rotate', [['x', 'integer']], 0).replace('"void"', '"Void"') }, 'Void'],
    ['type', 'a void return whose argument is of a type not known', { metaData: inPlace('twoSum', [['node', 'Node'], ['target', 'integer']], 0) }, 'Node'],
    ['type', 'a void return whose argument is a list of nodes', { metaData: inPlace('twoSum', [['lists', 'ListNode[]'], ['target', 'integer']], 0) }, 'ListNode[]'],
    ['type', 'a return that is a list of nodes', { metaData: meta('f', [['x', 'integer']], 'ListNode[]') }, 'ListNode[]'],
    ['none', 'no test case', { testcases: [] }],
    ['none', 'test cases of blank lines alone', { testcases: ['', '\n \n'] }],
    ['count', 'a count of test cases that is not a multiple of the parameters', { testcases: ['[2,7,11,15]\n9\n[3,2,4]'] }],
    ['literal', 'an argument that is no literal', { testcases: ["[2,7,11,15]\n9\n'[3,2,4]'\n6\n[3,3]\n6"] }, "'[3,2,4]'"],
    ['literal', 'an argument with a leading zero', { testcases: ['[2,7,11,15]\n09\n[3,2,4]\n6\n[3,3]\n6'] }, '09'],
    ['mismatch', 'an integer given a list', { testcases: ['[2,7,11,15]\n[9]\n[3,2,4]\n6\n[3,3]\n6'] }, 'target = [9]'],
    ['mismatch', 'a list given an integer', { testcases: ['2\n9\n[3,2,4]\n6\n[3,3]\n6'] }, 'nums = 2'],
    ['mismatch', 'texts one per parameter, the shape P1-11b had remembered: an integer given a list', { testcases: ['[2,7,11,15]\n[3,2,4]\n[3,3]', '9\n6\n6'] }, 'target = [3,2,4]'],
    ['outputs', 'an example without an Output: line', { description: twoSumSource.description.replace("Output: '[1,2]'", '') }],
    ['outputs', 'an Output: line too many', { description: `${twoSumSource.description}\nOutput: 1` }],
    ['literal', 'an output that is no literal', { description: twoSumSource.description.replace("Output: '[1,2]'", 'Output: [1,2] (any order)') }, '[1,2] (any order)'],
    ['mismatch', 'an output not of the return type', { description: twoSumSource.description.replace("Output: '[1,2]'", 'Output: 1') }, 'Output: 1'],
    // The argument `output` names is the one whose type the output must be of: here the second parameter, an integer, where Two Sum's outputs are lists
    ['mismatch', 'an output not of the type of the argument a void method changes', { metaData: inPlace('twoSum', [['nums', 'integer[]'], ['target', 'integer']], 1) }, "Output: '[0,1]'"],
    ['literal', 'an output that is empty', { description: twoSumSource.description.replace("Output: '[1,2]'", 'Output:') }, ''],
  ])('refuses by %s: %s', (reason, _what, change, detail?: string) => {
    const result = exampleCases({ ...twoSumSource, ...change });
    expect(result).toEqual(detail === undefined ? { kind: 'refused', reason } : { kind: 'refused', reason, detail });
  });

  it.each([
    ['ListNode', '[1,[2]]'], ['ListNode', '[1,"a"]'], ['ListNode', '[1,null,2]'], ['ListNode[]', '[[1,null]]'], ['ListNode', '1'], ['TreeNode', 'null'], ['ListNode[]', '[1]'], ['list<TreeNode>', '1'],
    ['integer', '"1"'], ['integer', 'null'], ['boolean', '1'], ['string', '1'], ['character', 'null'], ['integer[]', '"[1]"'], ['double', 'true'],
  ])('refuses an argument of type %s given as %s by mismatch', (type, given) => {
    expect(exampleCases({ description: 'Output: 1', testcases: [given], metaData: meta('f', [['x', type]], 'integer') }))
      .toEqual({ kind: 'refused', reason: 'mismatch', detail: `x = ${given}` });
  });

  // BACKLOG P2-182: the captures' claim — a method that returns nothing names, by `output.paramindex`, the argument its output is read from; the problems whose methods return
  // something hold no `output`
  it('the captured metaData of a method that returns nothing: `return` void, and `output` the index of the argument', () => {
    expect([rotateArray, mergeSortedArray, reorderList, flatten].map(capture => JSON.parse(capture.data.question.metaData))).toMatchObject([
      { name: 'rotate', params: [{ name: 'nums', type: 'integer[]' }, { name: 'k', type: 'integer' }], return: { type: 'void' }, output: { paramindex: 0 } },
      { name: 'merge', params: [{ name: 'nums1', type: 'integer[]' }, { name: 'm', type: 'integer' }, { name: 'nums2', type: 'integer[]' }, { name: 'n', type: 'integer' }], return: { type: 'void' }, output: { paramindex: 0 } },
      // Over a linked list and over a tree (P2-193): the same shape, the argument a node
      { name: 'reorderList', params: [{ name: 'head', type: 'ListNode' }], return: { type: 'void' }, output: { paramindex: 0 } },
      { name: 'flatten', params: [{ name: 'root', type: 'TreeNode' }], return: { type: 'void' }, output: { paramindex: 0 } },
    ]);
    expect([twoSumExamples, addTwoNumbers, maxPathSum].map(capture => 'output' in JSON.parse(capture.data.question.metaData))).toEqual([false, false, false]);
  });

  // The argument `output` names is read as a return is. The captures hold an `integer[]`, a `ListNode` and a `TreeNode` (P2-182, P2-193): the other types
  // are written here, by the rule of those — a node by the helper of its type, which the table above holds to the captures
  const read: [string, [string, string][], number, string, string, ReturnType<typeof cases>][] = [
    ['the second parameter, an integer', [['x', 'integer'], ['y', 'integer']], 1, '1\n2', 'Output: 5', { method: 'f', returns: 'value', changed: 'y', examples: [[['x=1', 'y=2'], '5']] }],
    ['a list of lists', [['grid', 'integer[][]']], 0, '[[1,2],[3]]', 'Output: [[3,2],[1]]', { method: 'f', returns: 'value', changed: 'grid', examples: [[['grid=[[1, 2], [3]]'], '[[3, 2], [1]]']] }],
    ['a linked list, turned back by the helper of its type', [['head', 'ListNode']], 0, '[1,2]', 'Output: [1,2]', { method: 'f', returns: 'list_node', changed: 'head', examples: [[['head=list_node([1, 2])'], '[1, 2]']] }],
    ['a tree, turned back by the helper of its type', [['root', 'TreeNode']], 0, '[1,null,2]', 'Output: [1,null,2]', { method: 'f', returns: 'tree_node', changed: 'root', examples: [[['root=tree_node([1, None, 2])'], '[1, None, 2]']] }],
  ];
  it.each(read)('reads the argument a method that returns nothing changes, by the index `output` names: %s', (_what, params, paramindex, testcases, description, expected) => {
    expect(cases(exampleCases({ description, testcases: [testcases], metaData: inPlace('f', params, paramindex) }))).toEqual(expected);
  });

  it('reads no `output` beside a return of a type known: what the method returns is compared, as before', () => {
    const metaData = JSON.stringify({ ...JSON.parse(twoSumExamples.data.question.metaData), output: { paramindex: 0 } });
    expect(cases(exampleCases({ ...twoSumSource, metaData }))).toEqual(cases(exampleCases(twoSumSource)));
    expect(exampleCases({ ...twoSumSource, metaData })).not.toHaveProperty('changed');
  });

  // BACKLOG P2-194: the captures' claim — a method that returns a number names, by `output.paramindex`, the argument whose first elements, as many as it returns (`size` `ret`), are compared
  it('the captured metaData of a method that returns how many first elements of an argument count: `return` integer, `output` the index of the argument and the size `ret`', () => {
    expect([removeDuplicates, removeElement].map(capture => JSON.parse(capture.data.question.metaData))).toMatchObject([
      { name: 'removeDuplicates', params: [{ name: 'nums', type: 'integer[]' }], return: { type: 'integer' }, output: { paramindex: 0, size: 'ret' } },
      { name: 'removeElement', params: [{ name: 'nums', type: 'integer[]' }, { name: 'val', type: 'integer' }], return: { type: 'integer' }, output: { paramindex: 0, size: 'ret' } },
    ]);
    // Their judges as their descriptions state them: Remove Element's sorts the elements before it compares them, Remove Duplicates' does not
    expect([removeDuplicates, removeElement].map(capture => text(capture).includes('sort(nums, 0, k);'))).toEqual([false, true]);
  });

  /** A source of a method `f(nums: integer[], val: integer) -> integer` whose `output` names `nums` by the size `ret`, its one example's output stated as `output`. */
  const sized = (output: string, change: { description?: string; params?: [string, string][]; returns?: string; output?: unknown } = {}): ExamplesSource => ({
    description: change.description ?? `Output: ${output}`,
    testcases: ['[1,2,3]\n4'],
    metaData: JSON.stringify({
      ...JSON.parse(meta('f', change.params ?? [['nums', 'integer[]'], ['val', 'integer']], change.returns ?? 'integer')),
      output: change.output ?? { paramindex: 0, size: 'ret' },
    }),
  });

  it.each([
    ['the elements past the number are not read, a value or `_`', '2, nums = [3,1,7]', '[2, [3, 1]]'],
    ['none of the elements, for a number 0', '0, nums = [_,_,_]', '[0, []]'],
    ['every element, for the number of them', '3, nums = [3,1,2]', '[3, [3, 1, 2]]'],
    ['`_` with spaces around it, and an output in a code span', "'1, nums = [ 5 , _ ,_ ]'", '[1, [5]]'],
    ['a list of strings', '1, nums = ["a",_]', '[1, ["a"]]'],
    ['a string that holds `_` between commas, read as written', '1, nums = ["a,_,b",_]', '[1, ["a,_,b"]]'],
  ])('reads the output of a method that returns how many first elements count: %s', (_what, output, expected) => {
    const params: [string, string][] = output.includes('"') ? [['nums', 'string[]'], ['val', 'integer']] : [['nums', 'integer[]'], ['val', 'integer']];
    const result = exampleCases({ ...sized(output, { params }), testcases: [output.includes('"') ? '["a","b"]\n4' : '[1,2,3]\n4'] });
    expect(cases(result)).toMatchObject({ changed: 'nums', sized: { sorted: false }, examples: [[expect.any(Array), expected]] });
  });

  it.each([
    ['a line `sort(<argument>, …)` in the description: its judge', 'The judge:\n    sort(nums, 0, k); // Sort\nOutput: 1, nums = [1,_]', true],
    ['spaces inside the call', '  sort( nums , 0, k);\nOutput: 1, nums = [1,_]', true],
    ['no such line', 'Output: 1, nums = [1,_]', false],
    ['a sort of another name', 'sort(numbers, 0, k);\nOutput: 1, nums = [1,_]', false],
    ['a sort that is not where its line starts', 'Do not sort(nums, 0, k) here.\nOutput: 1, nums = [1,_]', false],
  ])('says whether the judge sorts the elements it compares: %s', (_what, description, sorted) => {
    const result = exampleCases(sized('', { description }));
    expect(result.kind === 'cases' && result.sized).toEqual({ sorted });
  });

  it.each([
    ['mismatch', 'a number alone', '2', 'Output: 2'],
    ['mismatch', 'the argument alone', 'nums = [1,2]', 'Output: nums = [1,2]'],
    ['mismatch', 'another argument named', '2, val = [1,2]', 'Output: 2, val = [1,2]'],
    ['mismatch', 'a number larger than the list', '3, nums = [1,2]', 'Output: 3, nums = [1,2]'],
    ['mismatch', 'a negative number', '-1, nums = [1,2]', 'Output: -1, nums = [1,2]'],
    ['mismatch', 'a number that is not whole', '1.0, nums = [1,2]', 'Output: 1.0, nums = [1,2]'],
    ['mismatch', 'a `_` among the elements compared', '2, nums = [1,_,3]', 'Output: 2, nums = [1,_,3]'],
    ['mismatch', 'a value that is no list', '1, nums = 4', 'Output: 1, nums = 4'],
    ['mismatch', 'an element compared not of the type of the argument\'s items', '2, nums = [1,"b",_]', 'Output: 2, nums = [1,"b",_]'],
    ['literal', 'a number that is no literal', 'k, nums = [1,2]', 'k, nums = [1,2]'],
    ['literal', 'a list that is no literal', '1, nums = [1,2', '1, nums = [1,2'],
  ])('refuses by %s the output of a method that returns how many first elements count: %s', (reason, _what, output, detail) => {
    expect(exampleCases(sized(output))).toEqual({ kind: 'refused', reason, detail });
  });

  it.each([
    ['a return that is no number', { returns: 'string' }, 'string'],
    ['a return that is a list', { returns: 'integer[]' }, 'integer[]'],
    ['an argument that is no list', { params: [['nums', 'integer'], ['val', 'integer']] as [string, string][] }, 'integer'],
    ['an argument that is a linked list', { params: [['nums', 'ListNode'], ['val', 'integer']] as [string, string][] }, 'ListNode'],
  ])('refuses by type a method whose output has the size `ret`, of %s', (_what, change, detail) => {
    expect(exampleCases(sized('1, nums = [1,_,_]', change))).toEqual({ kind: 'refused', reason: 'type', detail });
  });

  it.each([
    ['a size other than `ret`', { paramindex: 0, size: 'all' }],
    ['an index of no parameter', { paramindex: 2, size: 'ret' }],
  ])('reads no argument beside the return when `output` has %s: the return alone is compared, as before', (_what, output) => {
    expect(cases(exampleCases(sized('7', { output })))).toEqual({ method: 'f', returns: 'value', examples: [[['nums=[1, 2, 3]', 'val=4'], '7']] });
  });

  // Changed on purpose (P2-88b): this spec pinned the refusal `design`, which is gone — a design problem is read by `designCases` and run
  it('hands a design problem as captured — LRU Cache — to `designCases`: what it reads, `exampleCases` resolves with', () => {
    expect(JSON.parse(lruCache.data.question.metaData)).toMatchObject({ classname: 'LRUCache', systemdesign: true, params: [{}, {}], return: { type: 'list<String>' } });
    expect(exampleCases(captured(lruCache))).toEqual(designCases(captured(lruCache)));
    expect(exampleCases(captured(lruCache)).kind).toBe('design');
  });

  // BACKLOG P2-88a: a design problem, whose examples make a class and call its methods, as `designCases` reads it. LRU Cache is LeetCode's as captured; the others are as remembered,
  // for no capture holds them (P2-87) — Min Stack with a second example written here, so that each example has its own calls
  it('reads a design problem as captured — LRU Cache: its calls in order, the class\'s first, a method that returns nothing compared with nothing', () => {
    expect(design(designCases(captured(lruCache)))).toEqual({
      className: 'LRUCache',
      examples: [[
        call('LRUCache', ['capacity=2']), call('put', ['key=1', 'value=1']), call('put', ['key=2', 'value=2']), call('get', ['key=1'], 'value', '1'),
        call('put', ['key=3', 'value=3']), call('get', ['key=2'], 'value', '-1'), call('put', ['key=4', 'value=4']), call('get', ['key=1'], 'value', '-1'),
        call('get', ['key=3'], 'value', '3'), call('get', ['key=4'], 'value', '4'),
      ]],
    });
  });

  it.each([
    ['Min Stack (two examples; methods without parameters)',
      'Example 1:\n\nInput\n["MinStack","push","push","push","getMin","pop","top","getMin"]\n[[],[-2],[0],[-3],[],[],[],[]]\nOutput\n[null,null,null,null,-3,null,0,-2]\n\nExample 2:\n\nInput\n["MinStack","push","push","getMin","top"]\n[[],[1],[-1],[],[]]\nOutput\n[null,null,null,-1,-1]',
      ['["MinStack","push","push","push","getMin","pop","top","getMin"]', '[[],[-2],[0],[-3],[],[],[],[]]', '["MinStack","push","push","getMin","top"]', '[[],[1],[-1],[],[]]'],
      designMeta('MinStack', [], ['push', [['val', 'integer']], 'void'], ['pop', [], 'void'], ['top', [], 'integer'], ['getMin', [], 'integer']), 'MinStack', [
        [call('MinStack', []), call('push', ['val=-2']), call('push', ['val=0']), call('push', ['val=-3']), call('getMin', [], 'value', '-3'), call('pop', []), call('top', [], 'value', '0'), call('getMin', [], 'value', '-2')],
        [call('MinStack', []), call('push', ['val=1']), call('push', ['val=-1']), call('getMin', [], 'value', '-1'), call('top', [], 'value', '-1')],
      ]],
    ['Binary Search Tree Iterator (a constructor that takes a tree)',
      'Example 1:\n\nInput\n["BSTIterator","next","next","hasNext","next","hasNext"]\n[[[7,3,15,null,null,9,20]],[],[],[],[],[]]\nOutput\n[null,3,7,true,9,true]',
      ['["BSTIterator","next","next","hasNext","next","hasNext"]', '[[[7,3,15,null,null,9,20]],[],[],[],[],[]]'],
      designMeta('BSTIterator', [['root', 'TreeNode']], ['next', [], 'integer'], ['hasNext', [], 'boolean']), 'BSTIterator', [
        [call('BSTIterator', ['root=tree_node([7, 3, 15, None, None, 9, 20])']), call('next', [], 'value', '3'), call('next', [], 'value', '7'), call('hasNext', [], 'value', 'True'), call('next', [], 'value', '9'), call('hasNext', [], 'value', 'True')],
      ]],
    ['Logger (a method of two parameters, a string among them)',
      'Example 1:\n\nInput\n["Logger","shouldPrintMessage","shouldPrintMessage"]\n[[],[1,"foo"],[2,"foo"]]\nOutput\n[null,true,false]',
      ['["Logger","shouldPrintMessage","shouldPrintMessage"]', '[[],[1,"foo"],[2,"foo"]]'],
      designMeta('Logger', [], ['shouldPrintMessage', [['timestamp', 'integer'], ['message', 'string']], 'boolean']), 'Logger', [
        [call('Logger', []), call('shouldPrintMessage', ['timestamp=1', 'message="foo"'], 'value', 'True'), call('shouldPrintMessage', ['timestamp=2', 'message="foo"'], 'value', 'False')],
      ]],
    ['Serialize and Deserialize Binary Tree (a method that returns a tree)',
      'Example 1:\n\nInput\n["Codec","serialize","deserialize"]\n[[],[[1,2,3]],["[1,2,3]"]]\nOutput\n[null,"[1,2,3]",[1,2,3]]',
      ['["Codec","serialize","deserialize"]', '[[],[[1,2,3]],["[1,2,3]"]]'],
      designMeta('Codec', [], ['serialize', [['root', 'TreeNode']], 'string'], ['deserialize', [['data', 'string']], 'TreeNode']), 'Codec', [
        [call('Codec', []), call('serialize', ['root=tree_node([1, 2, 3])'], 'value', '"[1,2,3]"'), call('deserialize', ['data="[1,2,3]"'], 'tree_node', '[1, 2, 3]')],
      ]],
  ])('reads a design problem as remembered — %s: each example its calls, in order', (_problem, description, testcases, metaData, className, examples) => {
    expect(design(designCases({ description, testcases, metaData }))).toEqual({ className, examples });
  });

  /** A description of LRU Cache in the form as captured, with one example of the given calls, and its test cases. */
  const stated = (output: string, calls = '["LRUCache","get"]', args = '[[2],[1]]'): Pick<ExamplesSource, 'description' | 'testcases'> =>
    ({ description: `Input\n${calls}\n${args}\nOutput\n${output}`, testcases: [calls, args] });

  it('reads an output stated in a code span: the single quotes `htmlToText` sets a span in are not LeetCode\'s', () => {
    expect(design(designCases({ ...captured(lruCache), ...stated("'[null, 1]'") }))).toEqual({
      className: 'LRUCache', examples: [[call('LRUCache', ['capacity=2']), call('get', ['key=1'], 'value', '1')]],
    });
  });

  it.each([
    ['metaData', 'a class name that is no Python name', { metaData: designMeta('LRU Cache', [], ['get', [['key', 'integer']], 'integer']) }],
    ['metaData', 'no constructor', { metaData: JSON.stringify({ classname: 'LRUCache', methods: [] }) }],
    ['metaData', 'no methods', { metaData: JSON.stringify({ classname: 'LRUCache', constructor: { params: [{ name: 'capacity', type: 'integer' }] } }) }],
    ['metaData', 'a method without a return type', { metaData: designMeta('LRUCache', [['capacity', 'integer']], ['get', [['key', 'integer']], 'integer']).replace('"return":{"type":"integer"}', '"return":{}') }],
    ['metaData', 'two methods of one name', { metaData: designMeta('LRUCache', [], ['get', [['key', 'integer']], 'integer'], ['get', [['other', 'integer']], 'integer']) }],
    // A call finds what it names by its name: a method named as its class would take the class's call — the review's finding
    ['metaData', 'a method named as its class', { metaData: designMeta('LRUCache', [['capacity', 'integer']], ['LRUCache', [['x', 'integer']], 'void']) }],
    ['metaData', 'no class name', { metaData: JSON.stringify({ constructor: { params: [] }, methods: [] }) }],
    ['metaData', 'a plain problem, whose method is all its metaData names', { ...captured(twoSumExamples) }],
    ['type', 'a parameter of a method of a type not known', { metaData: designMeta('LRUCache', [['capacity', 'integer']], ['get', [['key', 'Node']], 'integer']) }, 'Node'],
    ['type', 'a parameter of the constructor of a type not known', { metaData: designMeta('LRUCache', [['cache', 'Node']], ['get', [['key', 'integer']], 'integer']) }, 'Node'],
    ['type', 'a return of a method of a type not known', { metaData: designMeta('LRUCache', [['capacity', 'integer']], ['get', [['key', 'integer']], 'Node']) }, 'Node'],
    ['type', 'a return that is a list of nodes', { metaData: designMeta('LRUCache', [['capacity', 'integer']], ['get', [['key', 'integer']], 'ListNode[]']) }, 'ListNode[]'],
    ['none', 'no test case', { testcases: [] }],
    ['count', 'a line alone', { testcases: ['["LRUCache","get"]'] }],
    ['literal', 'a line that is no literal', { testcases: ['["LRUCache",]', '[[2]]'] }, '["LRUCache",]'],
    ['count', 'lines that are no list of calls and one of their arguments', { testcases: twoSumSource.testcases }],
    ['count', 'calls that are no list', { testcases: ['null', 'null'] }],
    ['count', 'a call without its arguments', { testcases: ['["LRUCache","put"]', '[[2]]'] }],
    ['count', 'a call without a value for each parameter', stated('[null, null, null]', '["LRUCache","put","put"]', '[[2],[1],[2,2]]')],
    ['mismatch', 'a first call that names another class', stated('[null, null, null]', '["MinStack","put","put"]', '[[],[1,1],[2,2]]'), 'call 1: "MinStack"'],
    ['mismatch', 'a call that names a method metaData does not list', stated('[null, null, null]', '["LRUCache","push","put"]', '[[2],[1],[2,2]]'), 'call 2: "push"'],
    ['mismatch', 'a call that is no string', stated('[null, null, 1]', '["LRUCache",1,"get"]', '[[2],[1],[1]]'), 'call 2: 1'],
    ['mismatch', 'a call whose arguments are no list', stated('[null, 1]', '["LRUCache","get"]', '[[2],1]'), 'call 2: "get"'],
    ['mismatch', 'an argument not of the type of its parameter', stated('[null, null, null]', '["LRUCache","put","put"]', '[["2"],[1,1],[2,2]]'), 'call 1 (LRUCache): capacity = "2"'],
    ['outputs', 'no line Output in the description', { description: 'Input\n["LRUCache","get"]\n[[2],[1]]' }],
    ['outputs', 'an output for a second example that the test cases do not hold', { description: `${captured(lruCache).description}\nOutput\n[null]` }],
    ['literal', 'an output that is no literal', stated('[null, x]'), '[null, x]'],
    ['outputs', 'an output that is no list', stated('null')],
    ['outputs', 'not one output per call', stated('[null]')],
    ['mismatch', 'an output stated where nothing is returned: the call of the class', stated('[0, 1]'), 'call 1 (LRUCache): 0'],
    ['mismatch', 'an output stated where nothing is returned: a method LeetCode says returns nothing', stated('[null, 1, 1]', '["LRUCache","put","get"]', '[[2],[1,1],[1]]'), 'call 2 (put): 1'],
    ['mismatch', 'an output not of the type of the method\'s return', stated('[null, "1"]'), 'call 2 (get): "1"'],
  ])('refuses a design problem by %s: %s', (reason, _what, change, detail?: string) => {
    const result = designCases({ ...captured(lruCache), ...change });
    expect(result).toEqual(detail === undefined ? { kind: 'refused', reason } : { kind: 'refused', reason, detail });
  });

  it('reads the captured `metaData` as it stands: CRLF line endings, fields of its own (`size`, `manual`, `dealloc`)', () => {
    expect([addTwoNumbers, maxPathSum].map(capture => capture.data.question.metaData.includes('\r\n'))).toEqual([true, true]);
    expect(JSON.parse(twoSumExamples.data.question.metaData)).toMatchObject({ return: { type: 'integer[]', size: 2 }, manual: false });
  });
});
