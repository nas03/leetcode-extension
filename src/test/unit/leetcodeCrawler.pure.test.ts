import { describe, expect, it } from 'vitest';
import { LeetCodeCrawler } from '../../leetcodeCrawler';
import { listSnippet, treeSnippet, twoSumQuestion } from './fixtures';

/**
 * cleanHtmlContent and uncommentClassDefinitions are `private` on
 * LeetCodeCrawler. They are pure string transforms, so the tests reach them
 * through a narrow structural cast instead of widening the product API.
 */
interface PureInternals {
  cleanHtmlContent(html: string): string;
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

describe('cleanHtmlContent', () => {
  it('keeps the prose and constraints, drops the Examples section', () => {
    const text = internals().cleanHtmlContent(twoSumQuestion.content);

    expect(text).toContain("Given an array of integers 'nums' and an integer 'target'");
    expect(text).toContain('You can return the answer in any order');
    expect(text).toContain('Only one valid answer exists.');
    expect(text).not.toContain('Example 1');
    expect(text).not.toContain('Input:');
    expect(text).not.toContain('Explanation:');
    expect(text).not.toContain('<p>');
    expect(text).not.toContain('<code>');
  });

  it('decodes entities, converts <sup> to ^ and renders <li> as bullets', () => {
    const text = internals().cleanHtmlContent(twoSumQuestion.content);

    expect(text).toContain("• '2 <= nums.length <= 10^4'");
    expect(text).toContain("• '-10^9 <= nums[i] <= 10^9'");
    expect(text).toContain('• Only one valid answer exists.');
    expect(text).toContain("'O(n^2)'");
    expect(text).not.toContain('&lt;');
    expect(text).not.toContain('&nbsp;');
  });

  it('renders <pre> blocks that survive (no Examples heading) as plain lines', () => {
    // KNOWN QUIRK (pinned, not endorsed): the <pre> handler indents code by four
    // spaces, but the whitespace cleanup at the end of cleanHtmlContent collapses
    // runs of spaces and strips a single leading space after each newline, so no
    // indentation survives. Harmless today because <pre> blocks normally live in
    // the removed Examples section.
    const text = internals().cleanHtmlContent('<p>Return the answer.</p><pre>a + b\n  c</pre>');

    expect(text).toBe('Return the answer.\n\na + b\nc');
  });

  it('collapses runs of blank lines and trims the ends', () => {
    const text = internals().cleanHtmlContent('<p>one</p><p></p><p></p><p>two</p>');

    expect(text.startsWith('one')).toBe(true);
    expect(text.endsWith('two')).toBe(true);
    expect(text).not.toMatch(/\n{3,}/);
  });

  it('degrades gracefully on empty input', () => {
    expect(internals().cleanHtmlContent('')).toBe('');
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
