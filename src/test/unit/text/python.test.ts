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
    // Not shown until BACKLOG P1-10b: the two are on the problem since P1-10a
    topics: ['Tree', 'Depth-First Search'],
    url: 'https://leetcode.com/problems/binary-tree-inorder-traversal/',
  };

  /** Every line of the text `formatProblemContent` returns for `problem`, in order. */
  const expectedLines = [
    'r"""', // a raw docstring: Python copies every backslash in it as it is written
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

  /** The lines `formatProblemContent` returns for `problem` with another description. */
  const linesWith = (description: string): string[] => formatProblemContent({ ...problem, description }).split('\n');

  /** `expectedLines` with its description replaced by `description`: what the function returns when it copies one as given. */
  const around = (description: string): string[] => [...expectedLines.slice(0, 4), ...description.split('\n'), ...expectedLines.slice(8)];

  // The description sits in a raw docstring, so Python takes every backslash as LeetCode wrote it. Between
  // plain quotes `\n` became a line break and `\x41` an "A", `\u12`, `\U12` and a lone `\N` were errors,
  // and a backslash before a line break removed the break (P0-6).
  it.each([
    ['an escaped double quote', 'Return \\"YES\\" or \\"NO\\".'],
    ['an escaped single quote', "It\\'s a string"],
    ['an escaped backslash', 'A path like C:\\\\Users\\\\name'],
    ['a bell escape', '\\a'],
    ['a backspace escape', 'A\\bB'],
    ['a form feed escape', 'A\\fB'],
    ['a line feed escape', 'Line one\\nLine two'],
    ['a carriage return escape', 'A\\rB'],
    ['a tab escape', 'A\\tB'],
    ['a vertical tab escape', 'A\\vB'],
    ['an octal escape', '\\101'],
    ['a hex escape', 'Then \\x41'],
    ['a truncated hex escape', '\\x4'],
    ['a 16-bit escape', '\\u0041'],
    ['a truncated 16-bit escape', '\\u12'],
    ['a 32-bit escape', 'A \\U0001F600'],
    ['a truncated 32-bit escape', 'C:\\Users'],
    ['a named character', '\\N{LATIN SMALL LETTER A}'],
    ['a lone \\N', 'The regex \\N matches a digit'],
    ['an escape Python does not know', 'The regex \\d+\\s*'],
    ['a line continuation', 'First \\\nsecond'],
    ['a backslash before the closing quotes', 'Ends in a backslash \\'],
  ])('keeps %s of the description as LeetCode wrote it', (_, description) => {
    expect(linesWith(description)).toEqual(around(description));
  });

  // Three quotes in a row end the docstring; before P0-6 the rest of the description became code. A run of
  // three or more quotes keeps its first two and gets a backslash before each of the others, which Python
  // leaves in the text. One or two quotes in a row are left as they are.
  it.each([
    ['a run of three quotes', 'Print """quoted""" text.', 'Print ""\\"quoted""\\" text.'],
    ['a run of four quotes', '""""', '""\\"\\"'],
    ['a run of six quotes', '""""""', '""\\"\\"\\"\\"'],
    ['a run at the start of a line', '"""\nInput: 1', '""\\"\nInput: 1'],
    ['a run that ends the description', 'Output: """"', 'Output: ""\\"\\"'],
    ['two quotes', 'An empty string "" or x', 'An empty string "" or x'],
  ])('keeps %s inside the docstring', (_, description, written) => {
    expect(linesWith(description)).toEqual(around(written));
  });

  it('gives a run of quotes in the title the same backslashes', () => {
    expect(formatProblemContent({ ...problem, title: 'Say """hi"""' }).split('\n').slice(0, 4)).toEqual([
      'r"""',
      'Say ""\\"hi""\\"',
      'LeetCode 94 - Difficulty: Easy',
      '',
    ]);
  });

  /**
   * Where Python ends the docstring at the start of `text`, by the rule of its reference for string
   * literals: a backslash carries the character after it, and three quotes in a row end the string.
   * The index is just past those quotes.
   */
  function docstringEnd(text: string): number {
    let quotes = 0;
    for (let i = 4; i < text.length; i++) {
      if (text[i] === '\\') {
        i += 1;
        quotes = 0;
      } else if (text[i] === '"') {
        if (++quotes === 3) {
          return i + 1;
        }
      } else {
        quotes = 0;
      }
    }
    return -1;
  }

  // A run of three to eight quotes, on its own and next to quotes and backslashes of LeetCode's own, on the
  // first line and on the last one, right before the closing quotes.
  it('ends its docstring at the closing quotes for every run of quotes in a description', () => {
    for (let length = 3; length <= 8; length++) {
      for (const [before, after] of [['', ''], ['', 'x'], ['', '\\'], ['\\"', ''], ['""\\"', '"'], ['\\\\"', '""']]) {
        const run = `"`.repeat(length);
        const description = `${before}${run}${after}\n${before}${run}${after}`;
        const text = linesWith(description).join('\n');

        expect(docstringEnd(text), JSON.stringify(description)).toBe(text.indexOf('\n"""') + 4);
      }
    }
  });
});
