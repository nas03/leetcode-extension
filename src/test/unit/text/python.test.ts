import { describe, expect, it } from 'vitest';
import type { LeetCodeProblem } from '../../../leetcodeCrawler';
import { docstringUrl, formatProblemContent, problemComments, uncommentClassDefinitions } from '../../../text/python';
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
  /** A small problem as `fetchProblem` hands it to the extension, fetched while `leetcode.showHeader` is on (its default). */
  const problem: LeetCodeProblem = {
    title: 'Binary Tree Inorder Traversal',
    description: 'Given the root of a binary tree, return the inorder traversal of its nodes.\n\nConstraints:\n• -100 <= Node.val <= 100',
    difficulty: 'Easy',
    codeSnippet: uncommentClassDefinitions(treeSnippet),
    problemNumber: 94,
    // LeetCode's topics, in LeetCode's order (BACKLOG P1-10a), and where LeetCode shows the problem. The order is one
    // no sort gives back — not alphabetical, not by length, and the reverse of neither — so the `Topics:` line below
    // tells the problem's order from a sorted one
    topics: ['Depth-First Search', 'Tree', 'Binary Tree'],
    url: 'https://leetcode.com/problems/binary-tree-inorder-traversal/',
    showHeader: true,
    // Python3: the language a fetch is asked for when none is given (BACKLOG P1-1c); the other syntaxes are comments.test.ts
    language: 'python3',
  };

  /** Every line of the text `formatProblemContent` returns for `problem`, in order. */
  const expectedLines = [
    'r"""', // a raw docstring: Python copies every backslash in it as it is written
    // The header (BACKLOG P1-10b): the title, the number and the difficulty, the topics on one line, and the URL
    'Binary Tree Inorder Traversal',
    'LeetCode 94 - Difficulty: Easy',
    'Topics: Depth-First Search, Tree, Binary Tree',
    'URL: https://leetcode.com/problems/binary-tree-inorder-traversal/',
    '', // between the header and the description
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
  // The first six lines are `r"""` and the header's five; what comes after the description starts at `'"""'`
  const around = (description: string): string[] => [...expectedLines.slice(0, 6), ...description.split('\n'), ...expectedLines.slice(10)];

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
    expect(formatProblemContent({ ...problem, title: 'Say """hi"""' }).split('\n').slice(0, 6)).toEqual([
      'r"""',
      'Say ""\\"hi""\\"',
      'LeetCode 94 - Difficulty: Easy',
      'Topics: Depth-First Search, Tree, Binary Tree',
      'URL: https://leetcode.com/problems/binary-tree-inorder-traversal/',
      '',
    ]);
  });

  // BACKLOG P1-10b. The two lines the header gained rest on the one field of the query no capture confirms (P2-46)
  it('leaves the Topics line out for a problem LeetCode files under no topic', () => {
    expect(formatProblemContent({ ...problem, topics: [] }).split('\n').slice(0, 6)).toEqual([
      'r"""',
      'Binary Tree Inorder Traversal',
      'LeetCode 94 - Difficulty: Easy',
      'URL: https://leetcode.com/problems/binary-tree-inorder-traversal/',
      '',
      'Given the root of a binary tree, return the inorder traversal of its nodes.',
    ]);
  });

  it('gives a run of quotes in a topic or in the URL the same backslashes as one in the title', () => {
    // LeetCode's text, like the title and the description: three quotes in a row would end the docstring
    const lines = formatProblemContent({ ...problem, topics: ['Say """hi"""'], url: 'https://leetcode.com/problems/""""/' }).split('\n');

    expect(lines.slice(3, 5)).toEqual(['Topics: Say ""\\"hi""\\"', 'URL: https://leetcode.com/problems/""\\"\\"/']);
  });

  // The setting `leetcode.showHeader`. The crawler writes what it read onto the problem (its specs are in
  // leetcodeCrawler.network.test.ts); from VS Code's configuration to a document, in src/test/suite/extension.test.ts
  describe('the setting leetcode.showHeader', () => {
    /** `problem` as the crawler hands it over while the setting is off. */
    const withoutHeader: LeetCodeProblem = { ...problem, showHeader: false };

    it('off, the docstring holds the description alone: no line of the header, and no blank line before the description', () => {
      // The text with the header, without the header's five lines after `r"""`
      expect(formatProblemContent(withoutHeader).split('\n')).toEqual([expectedLines[0], ...expectedLines.slice(6)]);
    });
  });

  // BACKLOG P2-51 (decided by a human, 2026-11-30): a title LeetCode sends empty gets no line in the header — not a refusal, and
  // not a blank first line, which would end the header there and hide its URL from `docstringUrl`
  describe('a problem whose title is empty', () => {
    it('gets a header without a title line, which the URL is read back from and the comments found by', () => {
      for (const title of ['', '   ']) {
        const text = formatProblemContent({ ...problem, title });

        // The text with the header, without its title line
        expect(text.split('\n'), JSON.stringify(title)).toEqual([expectedLines[0], ...expectedLines.slice(2)]);
        expect(docstringUrl(text)).toBe(problem.url);
        // A fetch of the problem again finds the comments it wrote: from `r"""` to the closing quotes
        const lines = text.split('\n');
        expect(problemComments({ ...problem, title }, lines)).toEqual({ start: 0, end: lines.indexOf('"""') });
      }
    });

    it('a title that is not empty keeps its line, and the comments are found by it as before', () => {
      const lines = formatProblemContent(problem).split('\n');

      expect(lines[1]).toBe(problem.title);
      expect(problemComments(problem, lines)).toEqual({ start: 0, end: lines.indexOf('"""') });
    });
  });

  // BACKLOG P1-10c. The text read back by `docstringUrl`: what a command finds a problem's link from when the active file
  // holds the problem (P1-10d). That the writer and the reader agree is shown on the writer's own text; the reader's rules are
  // `describe('docstringUrl')` at the end of this file
  describe('read back by docstringUrl', () => {
    it('gives the URL of the header — with a Topics line or without —, whatever the line ending of the document', () => {
      expect(docstringUrl(formatProblemContent(problem))).toBe(problem.url);
      expect(docstringUrl(formatProblemContent({ ...problem, topics: [] }))).toBe(problem.url);
      // A document with Windows line endings
      expect(docstringUrl(formatProblemContent(problem).split('\n').join('\r\n'))).toBe(problem.url);
    });

    // With the header off the description stands where the header is: its first paragraph is read like one (no description
    // of LeetCode's begins with a URL line), and what follows a blank line is not
    it('reads a docstring written with the header off as one whose description stands where the header is', () => {
      const headerOff = (description: string): string => formatProblemContent({ ...problem, showHeader: false, description });

      expect(docstringUrl(headerOff(problem.description))).toBeUndefined();
      expect(docstringUrl(headerOff(`URL: ${problem.url}`))).toBe(problem.url);
      expect(docstringUrl(headerOff(`Given the root of a binary tree.\n\nURL: ${problem.url}`))).toBeUndefined();
    });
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

// BACKLOG P1-10c. `docstringUrl`: the URL of the header of the docstring a document starts with — where a command finds a
// problem's link before the last problem the crawler resolved with (P1-10d). Above, that it reads the header
// `formatProblemContent` writes; here its rules, on texts of the test's own.
describe('docstringUrl', () => {
  const url = 'https://leetcode.com/problems/two-sum/';

  /** The header of a problem LeetCode files under no topic: what `formatProblemContent` writes up to its blank line. */
  const header = ['Two Sum', 'LeetCode 1 - Difficulty: Easy', `URL: ${url}`];

  /** A document that starts with a docstring: `r"""`, the lines given, and nothing more unless given. */
  const file = (...lines: string[]): string => ['r"""', ...lines].join('\n');

  it('reads the URL of the header', () => {
    expect(docstringUrl(file(...header, '', 'Given an array of integers nums.', '"""', 'class Solution:'))).toBe(url);
  });

  it('reads it from under a shebang, an encoding line, a comment and a blank line, after which Python lets a docstring start', () => {
    const above = ['#!/usr/bin/env python3', '# -*- coding: utf-8 -*-', '    # Solved on 2026-11-30', '', file(...header)];

    expect(docstringUrl(above.join('\n'))).toBe(url);
  });

  it('reads an http address, and takes the spaces from around the address off', () => {
    expect(docstringUrl(file('URL: \thttp://localhost:8000/a  '))).toBe('http://localhost:8000/a');
  });

  // None of these carries the header the extension writes, so none may give a link: a command then falls back on the last
  // problem the crawler resolved with, which is another problem's link if the file is not one of the extension's
  it.each([
    ['an empty document', ''],
    ['blank lines and comments alone', '\n   \n# Two Sum\n'],
    ['a document whose first line is code', `import os\nURL: ${url}`],
    ['a docstring below a line of code', `import os\n${file(`URL: ${url}`)}`],
    ['a docstring of three plain quotes', `"""\nTwo Sum\nURL: ${url}\n"""`],
    ['a docstring in single quotes', `'''\nURL: ${url}\n'''`],
    ['an opener with text on its line', `r"""Two Sum\nURL: ${url}`],
    ['a header without a URL line, the description saying one after its blank line', file('Two Sum', '', `URL: ${url}`)],
    ['a URL line after the closing quotes', file('Two Sum', '"""', `URL: ${url}`)],
    ['a line that begins like the URL line and is another word', file(`URLs: ${url}`)],
    ['a URL line that is indented', file(`  URL: ${url}`)],
    // BACKLOG P2-67. The first line that is the URL line decides, though it holds no address: the one after it is not turned to
    ['a URL line that is no address, before the address', file('URL: see the printed sheet', `URL: ${url}`)],
  ])('reads none from %s', (_, text) => {
    expect(docstringUrl(text)).toBeUndefined();
  });

  // The header's URL line is handed to a browser and to the clipboard (P1-10d): it is read only when it holds an address
  it.each([
    '',
    'leetcode.com/problems/two-sum/',
    'see the printed sheet',
    'file:///etc/hosts',
    'javascript:alert(1)',
    'ftp://leetcode.com/problems/two-sum/',
    'https://',
    'https://two sum/',
  ])('reads none from a URL line whose text is "%s"', (text) => {
    expect(docstringUrl(file(`URL: ${text}`))).toBeUndefined();
  });
});
