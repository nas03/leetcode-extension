import { describe, expect, it } from 'vitest';
import { LeetCodeCrawler } from '../../leetcodeCrawler';
import { listSnippet, treeSnippet, twoSumQuestion } from './fixtures';

/**
 * uncommentClassDefinitions and nameToSlug are `private` on LeetCodeCrawler.
 * They are pure string transforms, so the tests reach them through a narrow
 * structural cast instead of widening the product API.
 */
interface PureInternals {
  uncommentClassDefinitions(code: string): string;
  nameToSlug(name: string): string;
}
const internals = (): PureInternals => new LeetCodeCrawler() as unknown as PureInternals;

describe('uncommentClassDefinitions', () => {
  it('uncomments the TreeNode block but keeps the "Definition for" comment line', () => {
    const out = internals().uncommentClassDefinitions(treeSnippet);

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
    const out = internals().uncommentClassDefinitions(listSnippet);

    expect(out).toContain('class ListNode:');
    expect(out).toContain('        self.next = next');
    expect(out).toContain('class Solution:');
    // Nothing after the block is touched.
    expect(out).toContain('    def mergeTwoLists(self, list1: Optional[ListNode], list2: Optional[ListNode]) -> Optional[ListNode]:');
    expect(out).not.toMatch(/^#\s*class/m);
  });

  it('leaves code without definition comments byte-for-byte identical', () => {
    const code = twoSumQuestion.codeSnippets[1].code;
    expect(internals().uncommentClassDefinitions(code)).toBe(code);
  });

  it('does not treat an ordinary "# class" comment outside a definition block as a class', () => {
    const code = '# class Foo is not defined here\nclass Solution:\n    pass';
    expect(internals().uncommentClassDefinitions(code)).toBe(code);
  });
});

describe('nameToSlug', () => {
  it('lowercases, replaces non-alphanumerics with dashes and trims dashes', () => {
    const c = internals();
    expect(c.nameToSlug('Two Sum')).toBe('two-sum');
    expect(c.nameToSlug('String to Integer (atoi)')).toBe('string-to-integer-atoi');
    expect(c.nameToSlug('  Binary Tree Inorder Traversal ')).toBe('binary-tree-inorder-traversal');
  });
});
