import { describe, expect, it } from 'vitest';
import { uncommentClassDefinitions } from '../../../text/python';
import { runnableCode } from '../../../text/runnable';
import { treeSnippet, twoSumQuestion } from '../fixtures';

// The code of a runnable file (BACKLOG P1-5a): what `runnableCode` puts below a problem's docstring once the setting of
// P1-5c is on. Nothing uses it yet, so each spec states the text itself.

/** LeetCode's Python3 starter for Two Sum: one method, its body a line of spaces. */
const twoSumStarter = twoSumQuestion.codeSnippets[1].code;

/** Two calls, as P1-5b is to build them: one statement each. */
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
