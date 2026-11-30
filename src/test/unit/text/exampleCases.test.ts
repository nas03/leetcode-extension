import { describe, expect, it } from 'vitest';
import { htmlToText } from '../../../text/html';
import { ExampleCases, ExamplesSource, exampleCases, exampleOutputs } from '../../../text/exampleCases';
import addTwoNumbers from '../responses/live-examples-add-two-numbers.json';
import maxPathSum from '../responses/live-examples-binary-tree-maximum-path-sum.json';
import lruCache from '../responses/live-examples-lru-cache.json';
import twoSumExamples from '../responses/live-examples-two-sum.json';
import mergeKLists from '../responses/live-merge-k-sorted-lists.json';
import minWindow from '../responses/live-minimum-window-substring.json';
import numberOf1Bits from '../responses/live-number-of-1-bits.json';
import twoSum from '../responses/live-two-sum.json';

// BACKLOG P1-11c: each example as the runner of "LeetCode: Run Examples" takes it. Everything is LeetCode's as captured on 2026-11-30
// (src/test/unit/responses/, the descriptions as `htmlToText` writes them with their examples kept): the answers to `fetchExamples`' own query for Two Sum, Add
// Two Numbers, Binary Tree Maximum Path Sum and LRU Cache (`live-examples-*.json`) whole; for Merge k Sorted Lists, Minimum Window Substring and Number of 1
// Bits the description alone (`live-*.json`), their test cases and `metaData` as remembered (P2-87). LeetCode sends `exampleTestcases` as one text, which the
// crawler hands over line by line (P2-95; `examples.test.ts` feeds its result to `exampleCases`): it stands here as the one text of `testcases`.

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

/** The examples of a problem, as `exampleCases` resolves with them: per example, its arguments as `name=expression` and its expected output. */
function cases(result: ExampleCases): { method: string; returns: string; examples: [string[], string][] } | ExampleCases {
  return result.kind === 'cases'
    ? { method: result.method, returns: result.returns, examples: result.examples.map(example => [example.arguments.map(arg => `${arg.name}=${arg.expression}`), example.expected] as [string[], string]) }
    : result;
}

describe('exampleOutputs', () => {
  it.each([
    ['live-two-sum.json (code spans)', twoSum, ["'[0,1]'", "'[1,2]'", "'[0,1]'"]],
    ['live-examples-add-two-numbers.json (a code block)', addTwoNumbers, ['[7,0,8]', '[0]', '[8,9,9,9,0,0,0,1]']],
    ['live-number-of-1-bits.json (spans of its own)', numberOf1Bits, ['3', '1', '30']],
    ['live-minimum-window-substring.json', minWindow, ['"BANC"', '"a"', '""']],
    ['live-examples-lru-cache.json (a design problem: a line Output without its colon)', lruCache, []],
  ])('reads the Output: lines of %s', (_capture, capture, outputs) => {
    expect(exampleOutputs(text(capture))).toEqual(outputs);
  });

  it('reads a label in any case, after any indentation, and an empty string where nothing follows it; not a line where it stands later', () => {
    expect(exampleOutputs('Example 1:\n\tOUTPUT :  [1, 2] \noutput:\nThe Output: 4\nOutputs: 5\n  Output:7')).toEqual(['[1, 2]', '', '7']);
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
    ['design', 'className', { metaData: JSON.stringify({ className: 'LRUCache', name: 'f', params: [{ name: 'x', type: 'integer' }], return: { type: 'integer' } }) }],
    ['design', 'classname, as remembered of LeetCode', { metaData: JSON.stringify({ classname: 'LRUCache', constructor: { params: [] }, methods: [] }) }],
    ['design', 'systemDesign', { metaData: JSON.stringify({ systemDesign: true, name: 'f', params: [{ name: 'x', type: 'integer' }], return: { type: 'integer' } }) }],
    ['type', 'a parameter of a type not known', { metaData: meta('cloneGraph', [['node', 'Node']], 'Node') }, 'Node'],
    ['type', 'a list of a type not known', { metaData: meta('f', [['x', 'list<Node>']], 'integer') }, 'list<Node>'],
    ['type', 'a return of a type not known', { metaData: meta('f', [['x', 'integer']], 'Node') }, 'Node'],
    ['type', 'a void return', { metaData: meta('rotate', [['x', 'integer']], 'void') }, 'void'],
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

  it('refuses a design problem as captured — LRU Cache: a `metaData` with `classname`, `params` and `return`, no Output: line — by design, before anything else', () => {
    expect(JSON.parse(lruCache.data.question.metaData)).toMatchObject({ classname: 'LRUCache', systemdesign: true, params: [{}, {}], return: { type: 'list<String>' } });
    expect(exampleCases(captured(lruCache))).toEqual({ kind: 'refused', reason: 'design' });
  });

  it('reads the captured `metaData` as it stands: CRLF line endings, fields of its own (`size`, `manual`, `dealloc`)', () => {
    expect([addTwoNumbers, maxPathSum].map(capture => capture.data.question.metaData.includes('\r\n'))).toEqual([true, true]);
    expect(JSON.parse(twoSumExamples.data.question.metaData)).toMatchObject({ return: { type: 'integer[]', size: 2 }, manual: false });
  });
});
