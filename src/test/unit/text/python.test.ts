import { spawnSync } from 'child_process';
import { describe, expect, it } from 'vitest';
import type { LeetCodeProblem } from '../../../leetcodeCrawler';
import { htmlToText } from '../../../text/html';
import { docstringUrl, formatProblemComments, formatProblemContent, problemComments, uncommentClassDefinitions } from '../../../text/python';
import { runnableCode } from '../../../text/runnable';
import { listSnippet, treeSnippet, twoSumQuestion } from '../fixtures';

// Whether `python3` can be started on this machine, as `pythonReads.test.ts` asks. Where it cannot, the specs that have Python read
// the docstring skip themselves (BACKLOG P2-13)
const hasPython3 = spawnSync('python3', ['--version'], { timeout: 5000 }).status === 0;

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
  /** A description with backslashes in it, and what it holds: the table of the spec below and of Python's, at the end of this describe. */
  const BACKSLASHES: [string, string][] = [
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
  ];

  it.each(BACKSLASHES)('keeps %s of the description as LeetCode wrote it', (_, description) => {
    expect(linesWith(description)).toEqual(around(description));
  });

  // Three quotes in a row end the docstring; before P0-6 the rest of the description became code. A run of
  // three or more quotes keeps its first two and gets a backslash before each of the others, which Python
  // leaves in the text. One or two quotes in a row are left as they are.
  /**
   * A description with a run of quotes in it, as LeetCode wrote it, and the text the docstring is written in: the table of the spec
   * below and of Python's.
   */
  const RUNS: [string, string, string][] = [
    ['a run of three quotes', 'Print """quoted""" text.', 'Print ""\\"quoted""\\" text.'],
    ['a run of four quotes', '""""', '""\\"\\"'],
    ['a run of six quotes', '""""""', '""\\"\\"\\"\\"'],
    ['a run at the start of a line', '"""\nInput: 1', '""\\"\nInput: 1'],
    ['a run that ends the description', 'Output: """"', 'Output: ""\\"\\"'],
    ['two quotes', 'An empty string "" or x', 'An empty string "" or x'],
  ];

  it.each(RUNS)('keeps %s inside the docstring', (_, description, written) => {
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

  /**
   * The descriptions of the spec below and of Python's: a run of three to eight quotes, each next to quotes and backslashes of
   * LeetCode's own, on the first line and on the last one, right before the closing quotes.
   */
  function generatedRuns(): string[] {
    const descriptions: string[] = [];
    for (let length = 3; length <= 8; length++) {
      for (const [before, after] of [['', ''], ['', 'x'], ['', '\\'], ['\\"', ''], ['""\\"', '"'], ['\\\\"', '""']]) {
        const run = `"`.repeat(length);
        descriptions.push(`${before}${run}${after}\n${before}${run}${after}`);
      }
    }
    return descriptions;
  }

  // A run of three to eight quotes, on its own and next to quotes and backslashes of LeetCode's own, on the
  // first line and on the last one, right before the closing quotes.
  it('ends its docstring at the closing quotes for every run of quotes in a description', () => {
    for (const description of generatedRuns()) {
      const text = linesWith(description).join('\n');

      expect(docstringEnd(text), JSON.stringify(description)).toBe(text.indexOf('\n"""') + 4);
    }
  });

  // BACKLOG P2-13. The specs above assert the text of the docstring, and `docstringEnd` re-implements one rule of a Python string literal.
  // Here Python itself reads it: `ast.parse` each text `formatProblemContent` returns — for every row of the two tables, for every
  // generated run and for the header's fields with runs of quotes in them —, and the docstring Python reads is the lines the extension
  // wrote between `r"""` and `"""`. So the string ends where the extension closes it: ended before its last line, what Python read
  // would be shorter. The starter is the fixture's as `leetcode.makeRunnable` writes it (`runnableCode`, with no calls): LeetCode's own
  // has an empty body, which Python refuses whatever stands above it — the control, that a refusal is read and not assumed.
  describe.skipIf(!hasPython3)('a real python3 reads the docstring (P2-13)', () => {
    /**
     * What Python makes of a text: the module's docstring, once it accepted the text — `null` where the module opens with nothing of
     * the kind —; or the error it refused it with, its type and its message.
     */
    type Reading = { accepted: true; docstring: string | null } | { accepted: false; error: string };

    /**
     * `python3 -c`, reading a JSON list of texts off its input and writing a JSON list of readings: `ast.parse` for each. A NUL makes
     * it refuse with a `ValueError`, not a `SyntaxError`.
     */
    const PARSER = `import ast, json, sys


readings = []
for text in json.loads(sys.stdin.buffer.read().decode("utf-8")):
    try:
        module = ast.parse(text)
    except SyntaxError as error:
        readings.append({"accepted": False, "error": type(error).__name__ + ": " + error.msg})
    except ValueError as error:
        readings.append({"accepted": False, "error": type(error).__name__ + ": " + str(error)})
    else:
        first = module.body[0] if module.body else None
        docstring = first.value.value if isinstance(first, ast.Expr) and isinstance(first.value, ast.Constant) else None
        readings.append({"accepted": True, "docstring": docstring if isinstance(docstring, str) else None})
sys.stdout.buffer.write(json.dumps(readings).encode("ascii"))
`;

    /** What Python makes of each text of `texts`, in their order. */
    function read(texts: readonly string[]): Reading[] {
      const run = spawnSync('python3', ['-c', PARSER], { input: JSON.stringify(texts), encoding: 'utf8', timeout: 20_000 });
      expect([run.status, run.stderr], texts.join('\n')).toEqual([0, '']);
      const readings: unknown = JSON.parse(run.stdout);
      // One reading a text: an answer of another shape is Python's to explain, not a diff's
      expect(readings, run.stdout).toHaveLength(texts.length);
      return readings as Reading[];
    }

    /** The fixture's starter as `leetcode.makeRunnable` writes it where the examples give no call: with `pass` in the empty body. */
    const STARTER = runnableCode(problem.codeSnippet, []);

    /** `problem` with another description, above the starter Python accepts. */
    const withDescription = (description: string): LeetCodeProblem => ({ ...problem, description, codeSnippet: STARTER });

    /**
     * The reading of a text whose docstring is what the extension wrote for `of`: the comments with `r"""` and `"""` taken off, a line
     * break being left at each end, as the quotes stand on lines of their own.
     */
    const written = (of: LeetCodeProblem): Reading => ({ accepted: true, docstring: formatProblemComments(of).slice(4, -3) });

    /** The header's fields with runs of quotes in them, as the specs above give them. */
    const TITLE_WITH_RUNS: LeetCodeProblem = { ...problem, title: 'Say """hi"""', codeSnippet: STARTER };
    const TOPIC_AND_URL_WITH_RUNS: LeetCodeProblem = {
      ...problem, topics: ['Say """hi"""'], url: 'https://leetcode.com/problems/""""/', codeSnippet: STARTER,
    };

    /** Every text the first spec reads: what it holds, and the problem. */
    const CASES: readonly (readonly [string, LeetCodeProblem])[] = [
      ...BACKSLASHES.map(([holds, description]): [string, LeetCodeProblem] => [holds, withDescription(description)]),
      ...RUNS.map(([holds, description]): [string, LeetCodeProblem] => [holds, withDescription(description)]),
      ...generatedRuns().map((description, at): [string, LeetCodeProblem] => [`generated run ${at + 1}`, withDescription(description)]),
      ['a title with a run of quotes in it', TITLE_WITH_RUNS],
      ['a topic and a URL with runs of quotes in them', TOPIC_AND_URL_WITH_RUNS],
    ];

    it('accepts the text of every row of the two tables and of every generated run, and reads each docstring as written between its quotes', () => {
      // Six lengths of a run, each next to the six pairs of a text and one that may stand around it
      expect(generatedRuns()).toHaveLength(36);

      // Readings by what each text holds, so that a red run names the row
      const readings = read(CASES.map(([, of]) => formatProblemContent(of)));
      const named = (reading: (at: number) => unknown): Record<string, unknown> =>
        Object.fromEntries(CASES.map(([holds], at) => [`${at + 1} ${holds}`, reading(at)]));

      expect(named((at) => readings[at])).toEqual(named((at) => written(CASES[at][1])));
    });

    // The control. `src/text/runnable.ts` says it of the starter by reading; here Python says it. The message's first words alone are
    // held: its end names the line, in the words of the Python run
    it("refuses the fixture's starter as the crawler hands it over, by itself and under its docstring: its empty body", () => {
      const refused = expect.objectContaining({ accepted: false, error: expect.stringMatching(/^IndentationError: expected an indented block/) });

      expect(read([problem.codeSnippet, formatProblemContent(problem)])).toEqual([refused, refused]);
    });

    // BACKLOG P2-390 (decided by a human, 2026-12-02; up to it a KNOWN QUIRK row, pinned and not endorsed). Python source cannot hold a NUL. A
    // description's never reaches the docstring: `htmlToText` drops every NUL of the HTML first. A field of the header does not go through
    // it, and its NUL is dropped before the field is written (`fieldIn`), in every kind of comment (comments.test.ts): Python accepts the
    // file. The control is the same text with a NUL put back into the header — Python's refusal is the premise, read here and not assumed of
    // a text the extension no longer writes. No evidence that LeetCode sends one in any of the four fields
    it('accepts a text whose fields of the header held a NUL: none reaches it, as none does from a description; with one put back, Python refuses it', () => {
      // The character is made, not typed (CLAUDE.md, Gotchas)
      const nul = String.fromCharCode(0);
      const described = withDescription(htmlToText(`<p>Given a${nul}b.</p>`));
      /** The header's four fields, each with a NUL in it. */
      const asSent: LeetCodeProblem = {
        ...problem, title: `Binary Tree${nul} Inorder Traversal`, difficulty: `E${nul}asy`, topics: [`Depth-${nul}First Search`, 'Tree', 'Binary Tree'],
        url: `https://leetcode.com/problems/binary-tree-inorder${nul}-traversal/`, codeSnippet: STARTER,
      };
      // Python 3.10 raises a ValueError for a NUL in a source, 3.12 a SyntaxError of the same message [read in CI run 47013268234, ubuntu-latest's
      // python3, 2026-12-03]; either is the refusal, and nothing else is
      const refused = expect.objectContaining({
        accepted: false, error: expect.stringMatching(/^(ValueError|SyntaxError): source code string cannot contain null bytes/),
      });

      expect(read([formatProblemContent(described), formatProblemContent(asSent)])).toEqual([written(described), written(withDescription(problem.description))]);
      expect(read([formatProblemContent(asSent).replace('Inorder Traversal', `Inorder${nul}Traversal`)])).toEqual([refused]);
    });

    // A carriage return inside a line: Python reads a line break for it. From a description through `htmlToText` it is a line feed already
    // (P0-7a, P2-16), and a description handed on as it is keeps its carriage return: the docstring is read with a line feed where it stood.
    // A field of the header keeps its line instead, in a docstring as in a line comment (BACKLOG P2-386): a title of a carriage return is
    // written `Two Sum`, and Python reads one title line — up to that item it was a title of two lines (comments.test.ts)
    it('reads a carriage return inside a line as a line break: from a description it is a line feed before the docstring is written', () => {
      const throughHtml = withDescription(htmlToText('<p>Given a\rb.</p>'));
      const asHanded = withDescription('Given a\rb.');
      const titled = (title: string): LeetCodeProblem => ({ ...problem, title, codeSnippet: STARTER });

      expect(throughHtml.description).toBe('Given a\nb.');
      expect(read([formatProblemContent(throughHtml), formatProblemContent(asHanded), formatProblemContent(titled('Two\rSum'))])).toEqual([
        written(throughHtml),
        written(throughHtml),
        written(titled('Two Sum')),
      ]);
    });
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
