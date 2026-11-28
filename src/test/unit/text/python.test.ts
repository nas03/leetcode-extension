import { describe, expect, it } from 'vitest';
import type { LeetCodeProblem } from '../../../leetcodeCrawler';
import { formatProblemContent, uncommentClassDefinitions } from '../../../text/python';
import { listSnippet, treeSnippet, twoSumQuestion } from '../fixtures';

describe('uncommentClassDefinitions', () => {
  it('uncomments the TreeNode block but keeps the "Definition for" comment line', () => {
    const out = uncommentClassDefinitions(treeSnippet);

    expect(out.split('\n')).toEqual([
      '# Definition for a binary tree node.',
      'class TreeNode:',
      '    def __init__(self, val=0, left=None, right=None):',
      '        self.val = val',
      '        self.left = left',
      '        self.right = right',
      'class Solution:',
      '    def inorderTraversal(self, root: Optional[TreeNode]) -> List[int]:',
      '        ',
    ]);
  });

  it('uncomments the ListNode block and stops at the first non-comment line', () => {
    const out = uncommentClassDefinitions(listSnippet);

    expect(out).toContain('class ListNode:');
    expect(out).toContain('        self.next = next');
    expect(out).toContain('class Solution:');
    // Nothing after the block is touched.
    expect(out).toContain('    def mergeTwoLists(self, list1: Optional[ListNode], list2: Optional[ListNode]) -> Optional[ListNode]:');
    expect(out).not.toMatch(/^#\s*class/m);
  });

  it('leaves code without definition comments byte-for-byte identical', () => {
    const code = twoSumQuestion.codeSnippets[1].code;
    expect(uncommentClassDefinitions(code)).toBe(code);
  });

  it('does not treat an ordinary "# class" comment outside a definition block as a class', () => {
    const code = '# class Foo is not defined here\nclass Solution:\n    pass';
    expect(uncommentClassDefinitions(code)).toBe(code);
  });
});

describe('formatProblemContent', () => {
  /** A small problem as `fetchProblem` hands it to the extension. */
  const problem: LeetCodeProblem = {
    title: 'Binary Tree Inorder Traversal',
    description: 'Given the root of a binary tree, return the inorder traversal of its nodes.\n\nConstraints:\n• -100 <= Node.val <= 100',
    difficulty: 'Easy',
    codeSnippet: uncommentClassDefinitions(treeSnippet),
    problemNumber: 94,
  };

  /** Every line of the text `formatProblemContent` returns for `problem`, in order. */
  const expectedLines = [
    '"""',
    'Binary Tree Inorder Traversal',
    'LeetCode 94 - Difficulty: Easy',
    '', // between the heading and the description
    'Given the root of a binary tree, return the inorder traversal of its nodes.',
    '', // the description keeps its own blank lines
    'Constraints:',
    '• -100 <= Node.val <= 100',
    '"""',
    '', // between the docstring and the code
    '# Definition for a binary tree node.',
    'class TreeNode:',
    '    def __init__(self, val=0, left=None, right=None):',
    '        self.val = val',
    '        self.left = left',
    '        self.right = right',
    'class Solution:',
    '    def inorderTraversal(self, root: Optional[TreeNode]) -> List[int]:',
    '        ', // the snippet's last line, its indentation included
    '', // the text ends with one newline
  ];

  it('returns the docstring followed by the starter code, line by line', () => {
    expect(formatProblemContent(problem).split('\n')).toEqual(expectedLines);
  });

  // The last '' of `expectedLines` is that newline: the text is its lines joined with '\n', nothing appended.
  it('ends with one newline after the last code line, and nothing after it', () => {
    expect(formatProblemContent(problem)).toBe(`${expectedLines.slice(0, -1).join('\n')}\n`);
  });

  // KNOWN QUIRK (pinned, not endorsed): the description is copied between plain `"""` quotes, whatever it
  // contains, so Python does not read it as LeetCode wrote it: `"""` ends the docstring early, `\U` and `\N`
  // without a valid continuation are errors, a backslash before the line end removes the line break, and
  // `\n` or `\x41` turn into a newline and an "A" (P0-6).
  it.each([
    ['a triple quote', 'Print """quoted""" text.'],
    ['an escape Python rejects', 'A path like C:\\Users\\name'],
    ['a trailing backslash', 'Ends in a backslash \\'],
    ['escape sequences', 'Line one\\nLine two, then \\x41'],
  ])('copies a description with %s between the quotes unchanged', (_, description) => {
    const text = formatProblemContent({ ...problem, description });

    expect(text).toContain(`\n\n${description}\n"""\n\n`);
  });
});
