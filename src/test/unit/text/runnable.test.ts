import { describe, expect, it } from 'vitest';
import { htmlToText } from '../../../text/html';
import { uncommentClassDefinitions } from '../../../text/python';
import { exampleInputs, runnableCode, sampleCalls } from '../../../text/runnable';
import { listSnippet, treeSnippet, twoSumQuestion } from '../fixtures';

// The code of a runnable file (BACKLOG P1-5a): what `runnableCode` puts below a problem's docstring once the setting of
// P1-5c is on, and the calls it is given (BACKLOG P1-5b): the input of each example, which `exampleInputs` reads from the
// description and `sampleCalls` makes a call of the starter's method. Each spec states the values themselves; what the
// crawler does with them under the setting is in src/test/unit/leetcodeCrawler.network.test.ts.

/** LeetCode's Python3 starter for Two Sum: one method, its body a line of spaces. */
const twoSumStarter = twoSumQuestion.codeSnippets[1].code;

/** Two calls, as `sampleCalls` builds them from Two Sum's examples: one statement each. */
const twoSumCalls = ['print(Solution().twoSum(nums=[2,7,11,15], target=9))', 'print(Solution().twoSum(nums=[3,2,4], target=6))'];

describe('runnableCode', () => {
  it('writes the typing import above the starter, a blank line between, and no main block without a call', () => {
    // Every body has code here, so nothing of the starter changes — the blank line between two methods included
    const starter = ['class Solution:', '    def __init__(self):', '        self.stack = []', '', '    def peek(self) -> int:', '        return self.stack[-1]'].join('\n');

    expect(runnableCode(starter, [])).toBe(['from typing import *', '', ...starter.split('\n')].join('\n'));
  });

  it("writes pass where Two Sum's starter has a line of spaces for a body, four spaces deeper than its def", () => {
    expect(runnableCode(twoSumStarter, []).split('\n')).toEqual([
      'from typing import *',
      '',
      'class Solution:',
      '    def twoSum(self, nums: List[int], target: int) -> List[int]:',
      '        pass',
    ]);
  });

  it.each([
    // Nothing follows the def: the pass line is added
    ['a def that is the last line of the starter',
      ['class Solution:', '    def lengthOfLongestSubstring(self, s: str) -> int:'].join('\n'),
      ['class Solution:', '    def lengthOfLongestSubstring(self, s: str) -> int:', '        pass']],
    ['a class whose body is the blank line after it',
      ['class Trie:', '    '].join('\n'),
      ['class Trie:', '    pass']],
    // An empty line, not one of spaces: the pass goes where the def puts it, not where the blank line's own indentation does
    ['a def followed by an empty line',
      ['class Solution:', '    def reverseLeftWords(self, s: str, k: int) -> str:', ''].join('\n'),
      ['class Solution:', '    def reverseLeftWords(self, s: str, k: int) -> str:', '        pass']],
    ['a class that is the last line of the starter', 'class Trie:', ['class Trie:', '    pass']],
  ])('writes pass for %s', (_name, starter, code) => {
    expect(runnableCode(starter, []).split('\n')).toEqual(['from typing import *', '', ...code]);
  });

  it('leaves a blank line that follows a line ending with a colon which is neither a def nor a class', () => {
    // LeetCode's class definition as it ships it, as a comment
    const starter = ['# Definition for singly-linked list.', '# class ListNode:', '', 'class Solution:', '    def reverseList(self, head: Optional[ListNode]) -> Optional[ListNode]:', '        '].join('\n');

    expect(runnableCode(starter, []).split('\n')).toEqual([
      'from typing import *',
      '',
      '# Definition for singly-linked list.',
      '# class ListNode:',
      '',
      'class Solution:',
      '    def reverseList(self, head: Optional[ListNode]) -> Optional[ListNode]:',
      '        pass',
    ]);
  });

  // A design problem's starter, as LeetCode writes LRU Cache's: an empty line between the class line and its first method. The class's
  // body goes on under that line, so it is no empty body (BACKLOG P2-403)
  it.each([
    ['an empty line', ''],
    ['a line of spaces', '    '],
  ])('leaves %s after a class line where the class goes on below it, more indented: no pass above its methods', (_name, blank) => {
    const starter = ['class LRUCache:', blank, '    def __init__(self, capacity: int):', '        ', '', '    def get(self, key: int) -> int:', '        '].join('\n');

    expect(runnableCode(starter, []).split('\n')).toEqual([
      'from typing import *',
      '',
      'class LRUCache:',
      blank,
      '    def __init__(self, capacity: int):',
      '        pass',
      '',
      '    def get(self, key: int) -> int:',
      '        pass',
    ]);
  });

  it('fills the blank lines after a class line whose body is empty: no line follows them more indented than the class line — a comment, which is no body to Python, counting for none', () => {
    const starter = ['class Empty:', '', '', 'class Commented:', '', '    # a comment alone', 'class Solution:', '    def f(self) -> int:', '        '].join('\n');

    expect(runnableCode(starter, []).split('\n')).toEqual([
      'from typing import *',
      '',
      'class Empty:',
      '    pass',
      '',
      'class Commented:',
      '    pass',
      '    # a comment alone',
      'class Solution:',
      '    def f(self) -> int:',
      '        pass',
    ]);
  });

  it('writes pass in every empty body of a starter with several methods', () => {
    const starter = ['class MinStack:', '    def __init__(self):', '        self.stack = []', '    def push(self, val: int) -> None:', '        ', '    def pop(self) -> None:', '        ', '    def top(self) -> int:', '        ', '    def getMin(self) -> int:', '        '].join('\n');

    expect(runnableCode(starter, []).split('\n')).toEqual([
      'from typing import *',
      '',
      'class MinStack:',
      '    def __init__(self):',
      '        self.stack = []',
      '    def push(self, val: int) -> None:',
      '        pass',
      '    def pop(self) -> None:',
      '        pass',
      '    def top(self) -> int:',
      '        pass',
      '    def getMin(self) -> int:',
      '        pass',
    ]);
  });

  it('writes each call on a line of its own under if __name__ == "__main__":, two blank lines below the starter', () => {
    expect(runnableCode(twoSumStarter, twoSumCalls).split('\n')).toEqual([
      'from typing import *',
      '',
      'class Solution:',
      '    def twoSum(self, nums: List[int], target: int) -> List[int]:',
      '        pass',
      '',
      '',
      'if __name__ == "__main__":',
      '    print(Solution().twoSum(nums=[2,7,11,15], target=9))',
      '    print(Solution().twoSum(nums=[3,2,4], target=6))',
    ]);
  });

  it('leaves out the blank lines at the end of the starter, with calls below the code too', () => {
    expect(runnableCode(`${twoSumStarter}\n\n\n`, [])).toBe(runnableCode(twoSumStarter, []));
    expect(runnableCode(`${twoSumStarter}\n\n\n`, twoSumCalls)).toBe(runnableCode(twoSumStarter, twoSumCalls));
  });

  it('leaves out every whitespace at the end of the starter, not its line breaks alone — a last line of spaces or tabs, and the spaces at the end of a line of code (BACKLOG P2-375)', () => {
    // What goes is every whitespace, as the doc comment of `runnableCode` says. `formatProblemContent` (src/text/python.ts), writing a starter as
    // LeetCode sent it but for its line endings, made LF (BACKLOG P2-374), leaves the line breaks at its end out and keeps a line of spaces there
    // (BACKLOG P2-66): the two rules are not one. The line before the end is code and no `def`, so `withPassBodies` fills none of what follows it
    const body = ['class Solution:', '    def lengthOfLongestSubstring(self, s: str) -> int:', '        return 1'].join('\n');
    const code = ['from typing import *', '', ...body.split('\n')];
    const ends = [
      '\n    ',      // a last line of spaces
      '\n\t',        // a last line of tabs
      '   ',         // the spaces at the end of the last line of code, with no line break after them
      '\n    \n\n',  // a line of spaces, then two blank lines
      '\n \n\t\n',   // blank lines of spaces and of a tab
      '\n\n    ',    // two blank lines, then a line of spaces
      `\n${String.fromCharCode(0xb)}`,   // a vertical tab: a whitespace that `\s` names and is no line break, space or tab
      `\n${String.fromCharCode(0xa0)}`,  // a no-break space, another
    ];
    for (const end of ends) {
      expect(runnableCode(`${body}${end}`, []).split('\n'), JSON.stringify(end)).toEqual(code);
      expect(runnableCode(`${body}${end}`, ['print(1)']).split('\n'), JSON.stringify(end)).toEqual([...code, '', '', 'if __name__ == "__main__":', '    print(1)']);
    }
    // A line of spaces that is an empty body is made `pass` before anything is left out: Two Sum's starter ends in one, under its def, and ends as that pass
    expect(runnableCode(`${twoSumStarter}\n\n\n`, []).split('\n').slice(-1)).toEqual(['        pass']);
  });

  it("keeps a body that has code: the class definition LeetCode ships as comments, once it is uncommented", () => {
    expect(runnableCode(uncommentClassDefinitions(treeSnippet), ['print(Solution().inorderTraversal(root=[1, None, 2, 3]))']).split('\n')).toEqual([
      'from typing import *',
      '',
      '# Definition for a binary tree node.',
      'class TreeNode:',
      '    def __init__(self, val=0, left=None, right=None):',
      '        self.val = val',
      '        self.left = left',
      '        self.right = right',
      'class Solution:',
      '    def inorderTraversal(self, root: Optional[TreeNode]) -> List[int]:',
      '        pass',
      '',
      '',
      'if __name__ == "__main__":',
      '    print(Solution().inorderTraversal(root=[1, None, 2, 3]))',
    ]);
  });
});

/** Two Sum's description with its examples kept: what the extension makes of the fixture with `leetcode.keepExamples` on. */
const twoSumWithExamples = htmlToText(twoSumQuestion.content, { keepExamples: true });

describe('exampleInputs', () => {
  it("reads the input of each of Two Sum's examples from the description with its examples kept, in the order of the text", () => {
    // What htmlToText makes of an example's lines: a code block's, each indented by four spaces, the label as LeetCode wrote it
    expect(twoSumWithExamples.split('\n').filter(line => /^\s*input/i.test(line))).toEqual([
      '    Input: nums = [2,7,11,15], target = 9',
      '    Input: nums = [3,2,4], target = 6',
    ]);
    expect(exampleInputs(twoSumWithExamples)).toEqual(['nums = [2,7,11,15], target = 9', 'nums = [3,2,4], target = 6']);
  });

  it('reads no input from a description whose examples are removed', () => {
    expect(exampleInputs(htmlToText(twoSumQuestion.content))).toEqual([]);
  });

  it('takes what follows the label on its line — after its indentation, the label in any case — with the spaces around it taken off', () => {
    const text = ['    Input: s = "abcabcbb"', '\tinput:x = 121', '  INPUT : n = 10', 'Input:   board = [["5","3"],["6","7"]]   '].join('\n');

    expect(exampleInputs(text)).toEqual(['s = "abcabcbb"', 'x = 121', 'n = 10', 'board = [["5","3"],["6","7"]]']);
  });

  it('reads an empty input where nothing follows the label on its line: one per such line, in the order of the text', () => {
    // A design problem's examples: `Input:` alone on its line, its calls and their arguments on the lines below
    const text = [
      'Example 1:',
      '',
      '    Input: ',
      '    ["MinStack","push","push","push","top","pop","getMin","pop","top"]',
      '    Output: ',
      '    [null,null,null,null,3,null,-1,null,2]',
      '',
      'Example 2:',
      '',
      '    Input:',
      '    Output:',
    ].join('\n');

    expect(exampleInputs(text)).toEqual(['', '']);
  });

  it('reads no line in which Input: does not start what stands after its indentation', () => {
    const text = ['    Explanation: nums[0] + nums[1] == 9. Input: nums = [2,7,11,15]', '    Reinput: x = 1', 'Input is given: x = 1'].join('\n');

    expect(exampleInputs(text)).toEqual([]);
  });
});

describe('sampleCalls', () => {
  /** A starter with one method of one parameter: for the values LeetCode writes. */
  const valueStarter = ['class Solution:', '    def value(self, v) -> None:', '        pass'].join('\n');

  /** Two inputs of Two Sum, as `exampleInputs` reads them. */
  const twoSumInputs = ['nums = [2,7,11,15], target = 9', 'nums = [3,2,4], target = 6'];

  it("writes each of Two Sum's examples as a call of its method: one statement per input, in the order of the inputs", () => {
    expect(sampleCalls(twoSumStarter, twoSumInputs)).toEqual(twoSumCalls);
    expect(sampleCalls(twoSumStarter, [])).toEqual([]);
  });

  it("gives runnableCode the calls of Two Sum, read from the description with its examples kept", () => {
    expect(runnableCode(twoSumStarter, sampleCalls(twoSumStarter, exampleInputs(twoSumWithExamples)))).toBe(runnableCode(twoSumStarter, twoSumCalls));
  });

  it("names the class the def stands in, whatever it is called, and no __init__: Solution, not the TreeNode and the ListNode of the starters' comments; Codec when that is the class", () => {
    expect(sampleCalls(uncommentClassDefinitions(treeSnippet), ['root = [1,null,2,3]', 'val = 1, left = null, right = 2', 'inorderTraversal = 1'])).toEqual([
      'print(Solution().inorderTraversal(root=[1,None,2,3]))',
    ]);
    expect(sampleCalls(uncommentClassDefinitions(listSnippet), ['list1 = [1,2,4], list2 = [1,3,4]', 'next = 2'])).toEqual([
      'print(Solution().mergeTwoLists(list1=[1,2,4], list2=[1,3,4]))',
    ]);
    // The shape of LeetCode's starter for the problem that serializes a tree: a class of another name
    const codec = ['class Codec:', '    def serialize(self, root):', '        pass'].join('\n');

    expect(sampleCalls(codec, ['root = [1,2,3]'])).toEqual(['print(Codec().serialize(root=[1,2,3]))']);
  });

  it('gives no call for a def whose parameters are not all read as names: one with *args', () => {
    const code = ['class Solution:', '    def f(self, x: int, *args) -> None:', '        pass'].join('\n');

    expect(sampleCalls(code, ['x = 1'])).toEqual([]);
  });

  it('takes the first method whose parameters the names are, and writes the arguments in the order of its def', () => {
    const code = [
      'class Solution:',
      '    def twoSum(self, nums: List[int], target: int) -> List[int]:',
      '        pass',
      '',
      '    def twoSumAgain(self, nums: List[int], target: int) -> List[int]:',
      '        pass',
      '',
      '    def lengthOfLongestSubstring(self, s: str) -> int:',
      '        pass',
    ].join('\n');

    expect(sampleCalls(code, ['target = 9, nums = [2,7,11,15]', 's = "abcabcbb"', 'nums = [3,2,4], target = 6'])).toEqual([
      'print(Solution().twoSum(nums=[2,7,11,15], target=9))',
      'print(Solution().lengthOfLongestSubstring(s="abcabcbb"))',
      'print(Solution().twoSum(nums=[3,2,4], target=6))',
    ]);
  });

  it('reads the parameters of a def past their annotations and their defaults: a comma inside those is no separator', () => {
    const code = [
      'class Solution:',
      '    def search(self, nums: List[int] = [4,5,6], target: int = 7, found: List[bool] = [true, false]) -> int:',
      '        pass',
    ].join('\n');

    expect(sampleCalls(code, ['found = [false, true], target = 7, nums = [4,5,6]'])).toEqual([
      'print(Solution().search(nums=[4,5,6], target=7, found=[False, True]))',
    ]);
  });

  it('gives no call for a def that is not on one line, and for one that stands in no class', () => {
    const overTwoLines = ['class Solution:', '    def findWordsContaining(', '        self, words: List[str], x: str', '    ) -> List[int]:', '        pass'].join('\n');
    const inNoClass = ['def twoSum(nums: List[int], target: int) -> List[int]:', '    pass'].join('\n');
    const input = 'nums = [2,7,11,15], target = 9';

    expect(sampleCalls(overTwoLines, [input])).toEqual([]);
    expect(sampleCalls(inNoClass, [input])).toEqual([]);
  });

  it.each([
    ['a parameter missing', 'nums = [2,7,11,15]'],
    ['a name that is no parameter', 'nums = [2,7,11,15], target = 9, pick = 6'],
    ['a name given twice', 'nums = [2,7,11,15], nums = [3,2,4], target = 9'],
    ['self, which is left out of the parameters', 'self = null, nums = [2,7,11,15], target = 9'],
    ['a value with no name', 'nums, target = [2,7,11,15], 9'],
    ['a comma after the last piece', 'nums = [2,7,11,15], target = 9,'],
    ['nothing at all', ''],
  ])('gives no call for an input with %s', (_name, input) => {
    expect(sampleCalls(twoSumStarter, [input])).toEqual([]);
  });

  it.each([
    ['an integer', 'v = 123', 'v=123'],
    ['a negative integer', 'v = -123', 'v=-123'],
    ['zero', 'v = 0', 'v=0'],
    ['a decimal', 'v = 2.00000', 'v=2.00000'],
    ['a decimal that starts with zero', 'v = 0.5', 'v=0.5'],
    ['a number with an exponent', 'v = 1e5', 'v=1e5'],
    ['a decimal with no digit after its point', 'v = 5.', 'v=5.'],
    ['a decimal with no digit before its point', 'v = .5', 'v=.5'],
    ['a string', 'v = "abcabcbb"', 'v="abcabcbb"'],
    ['a string with a comma, brackets and an escaped double quote in it', 'v = "a,[b],\\"c\\""', 'v="a,[b],\\"c\\""'],
    ['a string with null, true and false in it', 'v = "null is true, false too"', 'v="null is true, false too"'],
    ['null', 'v = null', 'v=None'],
    ['true', 'v = true', 'v=True'],
    ['false', 'v = false', 'v=False'],
    ['an empty list', 'v = []', 'v=[]'],
    ['an empty list with a space in it', 'v = [ ]', 'v=[ ]'],
    ['a list with spaces before its commas and its closing bracket', 'v = [1 , 2 ]', 'v=[1 , 2 ]'],
    ['a list of numbers as LeetCode writes it, and one with the spaces a reader puts in', 'v = [[2,7,11,15], [3, 2, 4]]', 'v=[[2,7,11,15], [3, 2, 4]]'],
    ['a list of strings', 'v = ["flower","flow","flight"]', 'v=["flower","flow","flight"]'],
    ['a list with null, true and false in it', 'v = [1,null,true,false]', 'v=[1,None,True,False]'],
  ])('takes %s, and writes the argument as it stands on the right', (_name, input, argument) => {
    expect(sampleCalls(valueStarter, [input])).toEqual([`print(Solution().value(${argument}))`]);
  });

  it.each([
    ['a string in single quotes', "v = 'abc'"],
    ['a tuple', 'v = (1, 2)'],
    ['a dictionary', 'v = {"a": 1}'],
    ['a name', 'v = x'],
    ['a sum', 'v = 1 + 2'],
    ['a list that is not closed', 'v = [1, 2'],
    ['a string that is not closed', 'v = "abc'],
    ['a list with a comma and nothing after it', 'v = [1, 2,]'],
    ['a word that is no literal, True among them', 'v = True'],
  ])('gives no call for a value that is %s', (_name, input) => {
    expect(sampleCalls(valueStarter, [input])).toEqual([]);
  });

  it('gives no call for an integer with a leading zero — the bits of a number written to their full width, as no capture states them: alone and in a list —, and for 00, which Python takes and LeetCode does not write', () => {
    expect(sampleCalls(valueStarter, ['v = 00000000000000000000000000001011', 'v = [1, 010, 2]', 'v = 00'])).toEqual([]);
  });

  it("reads an input between single quotes — where htmlToText puts inline code; LeetCode states Two Sum's examples so (BACKLOG P2-62) — as what stands between them, and only when a quote is the first and the last character of it", () => {
    expect(sampleCalls(valueStarter, ["'v = 123'"])).toEqual(['print(Solution().value(v=123))']);
    // The last string may end in a single quote: the quote taken off is the input's last character
    expect(sampleCalls(valueStarter, ["'v = \"abc'\"'"])).toEqual(['print(Solution().value(v="abc\'"))']);
    // One quote, at either end alone, is no inline code. Were only the first quote looked for, both ends would come off the first input
    // and the rest would read as v = 12; only the last, both off the second — which starts with a space, as the reading skips — and
    // v = 123: a call, where no inline code stands
    expect(sampleCalls(valueStarter, ["'v = 123", " v = 123'"])).toEqual([]);
  });

  it('gives no call for a design problem, whose examples state their calls as a list — on the lines under a label Input: that stands alone, or on the line of the label', () => {
    const text = [
      'Example 1:',
      '',
      '    Input: ',
      '    ["MinStack","push","push","push","top","pop","getMin","pop","top"]',
      '    Output: ',
      '    [null,null,null,null,3,null,-1,null,2]',
      '',
      'Example 2:',
      '',
      '    Input: ["MinStack", "push", "pop"]',
      '    Output: [null, null, 0]',
    ].join('\n');
    const code = ['class MinStack:', '    def __init__(self):', '        self.stack = []', '    def push(self, val: int) -> None:', '        ', '    def pop(self) -> None:', '        ', '    def top(self) -> int:', '        ', '    def getMin(self) -> int:', '        '].join('\n');

    expect(sampleCalls(code, exampleInputs(text))).toEqual([]);
  });

  it('leaves out the inputs that give no call, the others in their order', () => {
    expect(sampleCalls(twoSumStarter, ['nums = [3,2,4], target = 6', '', 'nums = [2,7,11,15], target = 9, pick = 6', 'nums = [2,7,11,15], target = 9'])).toEqual([
      twoSumCalls[1],
      twoSumCalls[0],
    ]);
  });
});
