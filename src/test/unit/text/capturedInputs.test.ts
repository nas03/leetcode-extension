import { readdirSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it } from 'vitest';
import { LeetCodeCrawler } from '../../../leetcodeCrawler';
import { htmlToText } from '../../../text/html';
import { isPython, languageBySlug } from '../../../text/languages';
import { uncommentClassDefinitions } from '../../../text/python';
import { exampleInputs, sampleCalls } from '../../../text/runnable';

// BACKLOG P2-62. The Input: lines of LeetCode's captured descriptions: the input of each example as `exampleInputs` reads it, and the call
// `sampleCalls` makes of it with the starter LeetCode gives the problem (`src/text/runnable.ts`). Until now the rules of P1-5b rested on one
// description written to LeetCode's shape (`twoSumQuestion`, `src/test/unit/fixtures.ts`; P2-14); these are LeetCode's own. What they decided
// is in the record of P2-62: an input that stands between single quotes — where `htmlToText` puts inline code; LeetCode states Two Sum's
// examples so, its description having no code block — is read without them, a rule widened; a design problem's label is `Input` with no colon,
// so that no input is read of its examples; and no description states in an input a no-break space, a backslash, a boolean, an integer with a
// leading zero or a name alone in inline code — none LeetCode's, as far as these show. A capture of another shape turns a spec here red, and
// the record says what that reopens.
//
// Captured from LeetCode and copied byte for byte into src/test/unit/responses/, each by its source as CLAUDE.md's "Network" convention asks
// (BACKLOG P2-299, P2-436). `combine-two-tables.json` is the investigation's of 2026-11-28 (handoff/repro/text-pipeline/live/); the rest a human
// captured from 2026-11-30 to 2026-12-02 with scripts of .claude/loop/live-capture/, the one that made each named with the record that names it:
// P1-1a `combine-two-tables.json`;
// P2-59, P2-62 and P2-63 the `live-*.json` of 2026-11-30 — two-sum, add-two-numbers, merge-k-sorted-lists, minimum-window-substring,
// binary-tree-maximum-path-sum, lru-cache, find-median-from-data-stream, reverse-bits, number-of-1-bits, second-highest-salary and
// word-frequency —, each made with capture.mjs; P2-171 `live-binary-tree-inorder-traversal.json` (2026-12-01, capture3.mjs); and the ten
// `live-examples-*.json`: four of P2-87's five (2026-11-30, capture2.mjs), P2-182's two (2026-12-01, capture3.mjs), P2-193's two
// (2026-12-01, capture4.mjs) and P2-194's two (2026-12-02, capture5.mjs).

/** A captured answer, as read here: its `question` with the description LeetCode sent and the starters it offers. */
interface Answer {
  data: { question: { questionId: string; content: string | null; codeSnippets: Snippet[] | null } };
}

/** One starter as LeetCode serves it in a `question` answer. */
interface Snippet {
  langSlug: string;
  code: string;
}

/** The folder of the captures. */
const RESPONSES = resolve(__dirname, '..', 'responses');

/** The capture `file` under `responses/`, as JSON parses it; of another shape than `Answer` where it asked for other fields. */
function captured(file: string): Answer {
  return JSON.parse(readFileSync(resolve(RESPONSES, file), 'utf8')) as Answer;
}

/** The description of the capture `file` as LeetCode sent it; an empty string where it holds none. */
const contentOf = (file: string): string => captured(file)?.data?.question?.content ?? '';

/** Whether the capture `file` holds a description. */
const holdsDescription = (file: string): boolean => typeof captured(file)?.data?.question?.content === 'string';

/** The description of the capture `file` as text with its examples kept: what the crawler reads the inputs of the examples from. */
const keptOf = (file: string): string => htmlToText(contentOf(file), { keepExamples: true });

/** Every capture under responses/ that holds a description: nineteen descriptions in twenty-three files — a `live-examples-*.json` of a `question` capture holds its description (`TWINS`). */
const CAPTURES = [
  'combine-two-tables.json',
  'live-add-two-numbers.json',
  'live-binary-tree-inorder-traversal.json',
  'live-binary-tree-maximum-path-sum.json',
  'live-examples-add-two-numbers.json',
  'live-examples-binary-tree-maximum-path-sum.json',
  'live-examples-flatten-binary-tree-to-linked-list.json',
  'live-examples-lru-cache.json',
  'live-examples-merge-sorted-array.json',
  'live-examples-remove-duplicates-from-sorted-array.json',
  'live-examples-remove-element.json',
  'live-examples-reorder-list.json',
  'live-examples-rotate-array.json',
  'live-examples-two-sum.json',
  'live-find-median-from-data-stream.json',
  'live-lru-cache.json',
  'live-merge-k-sorted-lists.json',
  'live-minimum-window-substring.json',
  'live-number-of-1-bits.json',
  'live-reverse-bits.json',
  'live-second-highest-salary.json',
  'live-two-sum.json',
  'live-word-frequency.json',
] as const;

/** The `live-examples-*.json` captures — answers to `fetchExamples`' own query, which offer no starter — that hold the description of a `question` capture. */
const TWINS = [
  ['live-examples-add-two-numbers.json', 'live-add-two-numbers.json'],
  ['live-examples-binary-tree-maximum-path-sum.json', 'live-binary-tree-maximum-path-sum.json'],
  ['live-examples-lru-cache.json', 'live-lru-cache.json'],
  ['live-examples-two-sum.json', 'live-two-sum.json'],
] as const;

/** The starter of the capture `file` that the crawler makes runnable — Python3's or Pandas' (`isPython`) —, as LeetCode sent it; `undefined` where the capture offers none. */
function pythonSnippetIn(file: string): Snippet | undefined {
  return captured(file)?.data?.question?.codeSnippets?.find(({ langSlug }) => {
    const language = languageBySlug(langSlug);
    return language !== undefined && isPython(language);
  });
}

/** That starter as the crawler hands it over: its class definitions uncommented; `undefined` where the capture offers none. */
function starterIn(file: string): string | undefined {
  const snippet = pythonSnippetIn(file);
  return snippet === undefined ? undefined : uncommentClassDefinitions(snippet.code);
}

/** The starter of a row of `WITH_STARTER`; an error names a capture that offers none. */
function starterOf(file: string): string {
  const starter = starterIn(file);
  if (starter === undefined) {
    throw new Error(`${file} offers no starter the crawler makes runnable`);
  }
  return starter;
}

/**
 * The twelve `question` captures whose starter the crawler makes runnable: ten of Python3, two of Pandas. Per capture, the input of each
 * example as `exampleInputs` reads it, and the calls `sampleCalls` makes of them with the starter as the crawler hands it over.
 */
const WITH_STARTER: readonly (readonly [file: string, inputs: readonly string[], calls: readonly string[]])[] = [
  // In paragraphs, each input in one piece of inline code; the description has no code block
  ['live-two-sum.json', ["'nums = [2,7,11,15], target = 9'", "'nums = [3,2,4], target = 6'", "'nums = [3,3], target = 6'"], [
    'print(Solution().twoSum(nums=[2,7,11,15], target=9))',
    'print(Solution().twoSum(nums=[3,2,4], target=6))',
    'print(Solution().twoSum(nums=[3,3], target=6))',
  ]],
  ['live-add-two-numbers.json', ['l1 = [2,4,3], l2 = [5,6,4]', 'l1 = [0], l2 = [0]', 'l1 = [9,9,9,9,9,9,9], l2 = [9,9,9,9]'], [
    'print(Solution().addTwoNumbers(l1=[2,4,3], l2=[5,6,4]))',
    'print(Solution().addTwoNumbers(l1=[0], l2=[0]))',
    'print(Solution().addTwoNumbers(l1=[9,9,9,9,9,9,9], l2=[9,9,9,9]))',
  ]],
  // In spans of their own, in a paragraph and in no code block: plain text once the span is taken off
  ['live-binary-tree-inorder-traversal.json', ['root = [1,null,2,3]', 'root = [1,2,3,4,5,null,8,null,null,6,7,9]', 'root = []', 'root = [1]'], [
    'print(Solution().inorderTraversal(root=[1,None,2,3]))',
    'print(Solution().inorderTraversal(root=[1,2,3,4,5,None,8,None,None,6,7,9]))',
    'print(Solution().inorderTraversal(root=[]))',
    'print(Solution().inorderTraversal(root=[1]))',
  ]],
  ['live-binary-tree-maximum-path-sum.json', ['root = [1,2,3]', 'root = [-10,9,20,null,null,15,7]'], [
    'print(Solution().maxPathSum(root=[1,2,3]))',
    'print(Solution().maxPathSum(root=[-10,9,20,None,None,15,7]))',
  ]],
  // Design problems: `Input` with no colon, the calls and their arguments on the lines below — no input, and no call
  ['live-lru-cache.json', [], []],
  ['live-find-median-from-data-stream.json', [], []],
  ['live-merge-k-sorted-lists.json', ['lists = [[1,4,5],[1,3,4],[2,6]]', 'lists = []', 'lists = [[]]'], [
    'print(Solution().mergeKLists(lists=[[1,4,5],[1,3,4],[2,6]]))',
    'print(Solution().mergeKLists(lists=[]))',
    'print(Solution().mergeKLists(lists=[[]]))',
  ]],
  ['live-minimum-window-substring.json', ['s = "ADOBECODEBANC", t = "ABC"', 's = "a", t = "a"', 's = "a", t = "aa"'], [
    'print(Solution().minWindow(s="ADOBECODEBANC", t="ABC"))',
    'print(Solution().minWindow(s="a", t="a"))',
    'print(Solution().minWindow(s="a", t="aa"))',
  ]],
  // The bits of a number: a decimal in the input, the bits in the explanation
  ['live-number-of-1-bits.json', ['n = 11', 'n = 128', 'n = 2147483645'], [
    'print(Solution().hammingWeight(n=11))',
    'print(Solution().hammingWeight(n=128))',
    'print(Solution().hammingWeight(n=2147483645))',
  ]],
  ['live-reverse-bits.json', ['n = 43261596', 'n = 2147483644'], ['print(Solution().reverseBits(n=43261596))', 'print(Solution().reverseBits(n=2147483644))']],
  // Database problems in Pandas: `Input:` alone on its line, a table on the lines below
  ['combine-two-tables.json', [''], []],
  ['live-second-highest-salary.json', ['', ''], []],
];

/**
 * The captures that hold a description and offer no starter the crawler makes runnable: the six `live-examples-*.json` whose problem has no
 * `question` capture, and Word Frequency, which offers Bash alone. The input of each example as `exampleInputs` reads it; no call is made
 * here, there being no starter of LeetCode's to make it with.
 */
const DESCRIPTION_ALONE: readonly (readonly [file: string, inputs: readonly string[]])[] = [
  ['live-examples-flatten-binary-tree-to-linked-list.json', ['root = [1,2,5,3,4,null,6]', 'root = []', 'root = [0]']],
  ['live-examples-merge-sorted-array.json', ['nums1 = [1,2,3,0,0,0], m = 3, nums2 = [2,5,6], n = 3', 'nums1 = [1], m = 1, nums2 = [], n = 0', 'nums1 = [0], m = 0, nums2 = [1], n = 1']],
  ['live-examples-remove-duplicates-from-sorted-array.json', ['nums = [1,1,2]', 'nums = [0,0,1,1,1,2,2,3,3,4]']],
  ['live-examples-remove-element.json', ['nums = [3,2,2,3], val = 3', 'nums = [0,1,2,2,3,0,4,2], val = 2']],
  ['live-examples-reorder-list.json', ['head = [1,2,3,4]', 'head = [1,2,3,4,5]']],
  ['live-examples-rotate-array.json', ['nums = [1,2,3,4,5,6,7], k = 3', 'nums = [-1,-100,3,99], k = 2']],
  // No Input: line at all
  ['live-word-frequency.json', []],
];

/** The input of every example of the nineteen descriptions, as `exampleInputs` reads them; the four twins left out. */
const INPUTS: string[] = CAPTURES.flatMap(file => (TWINS.some(([twin]) => twin === file) ? [] : exampleInputs(keptOf(file))));

/** The code blocks of `content` — a table's schema, an example's lines —, and the inline code and the spans that follow an Input: label: where LeetCode states an input. */
function inputCodeOf(content: string): string[] {
  const blocks = content.match(/<pre\b[^>]*>[\s\S]*?<\/pre>/gi) ?? [];
  const afterLabel = content.match(/Input:\s*<\/strong>\s*<(?:code|span)\b[^>]*>[\s\S]*?<\/(?:code|span)>/gi) ?? [];
  return [...blocks, ...afterLabel];
}

/** Every piece of inline code of `content`, in the prose too. */
const inlineCodeOf = (content: string): string[] => content.match(/<code\b[^>]*>[\s\S]*?<\/code>/gi) ?? [];

/** A no-break space as HTML writes it — an entity, named or by its code — or the character itself. */
const NO_BREAK_SPACE = new RegExp(`&(?:nbsp|#x0*a0|#0*160);|${String.fromCharCode(0xa0)}`, 'i');

/** An integer with a leading zero, as a token of an input: `00000000000000000000000000001011`, `010`; not `0.5`, nor a `0` alone. */
const LEADING_ZERO = /(?<![\w.])[+-]?0\d+(?![\w.])/;

describe("the Input: lines of LeetCode's captured descriptions (BACKLOG P2-62)", () => {
  it('are read from every capture under responses/ that holds a description, and from no other file', () => {
    // A capture that comes to hold a description is read by nothing here until it is listed in CAPTURES
    const holding = readdirSync(RESPONSES).filter(file => file.endsWith('.json') && holdsDescription(file));
    expect(holding.sort()).toEqual([...CAPTURES].sort());
  });

  it.each(TWINS)('%s holds the description of %s, byte for byte', (file, twin) => {
    expect(contentOf(file)).toBe(contentOf(twin));
  });

  it('are twenty-three files, each read in one of three ways: twelve with a starter, the four twins and the seven alone', () => {
    expect([...WITH_STARTER.map(([file]) => file), ...TWINS.map(([file]) => file), ...DESCRIPTION_ALONE.map(([file]) => file)].sort()).toEqual([...CAPTURES].sort());
  });

  it('offer a starter the crawler makes runnable in the twelve, and in no other capture: ten of Python3, and the two database problems in Pandas', () => {
    expect(CAPTURES.filter(file => starterIn(file) !== undefined).sort()).toEqual(WITH_STARTER.map(([file]) => file).sort());
    // The slug of each, in the order of WITH_STARTER
    expect(WITH_STARTER.map(([file]) => pythonSnippetIn(file)?.langSlug)).toEqual([...Array(10).fill('python3'), 'pythondata', 'pythondata']);
  });

  it.each(WITH_STARTER)('%s: the inputs as exampleInputs reads them, and the calls as sampleCalls makes them', (file, inputs, calls) => {
    expect(exampleInputs(keptOf(file))).toEqual(inputs);
    expect(sampleCalls(starterOf(file), inputs)).toEqual(calls);
  });

  it.each(DESCRIPTION_ALONE)('%s: the inputs as exampleInputs reads them, with no starter to make a call of them', (file, inputs) => {
    expect(exampleInputs(keptOf(file))).toEqual(inputs);
  });

  // The composition the crawler makes of the three, `runnableStarter` (`src/leetcodeCrawler.ts`), on a description of each kind: what a
  // file fetched with the setting on holds below its starter
  it('give LeetCode\'s Two Sum, fetched with the setting `leetcode.makeRunnable` on, a main block with a call for each of its three examples', async () => {
    const crawler = new LeetCodeCrawler({ transport: async () => captured('live-two-sum.json'), makeRunnable: () => true });

    const { codeSnippet } = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');

    expect(codeSnippet.split('\n').slice(-4)).toEqual([
      'if __name__ == "__main__":',
      '    print(Solution().twoSum(nums=[2,7,11,15], target=9))',
      '    print(Solution().twoSum(nums=[3,2,4], target=6))',
      '    print(Solution().twoSum(nums=[3,3], target=6))',
    ]);
  });

  it('give a design problem fetched the same way, LeetCode\'s LRU Cache, no main block: no input is read of its examples', async () => {
    const crawler = new LeetCodeCrawler({ transport: async () => captured('live-lru-cache.json'), makeRunnable: () => true });

    const { codeSnippet } = await crawler.fetchProblem(146, 'LRU Cache', 'lru-cache');

    // Made runnable — the typing import above the starter —, and no main block
    expect(codeSnippet.split('\n').slice(0, 3)).toEqual(['from typing import *', '', 'class LRUCache:']);
    expect(codeSnippet).not.toContain('if __name__');
  });

  it('state an input in a code block, after the label in a span of its own, or after the label in inline code: the nineteen files with an Input: line, each in one markup — a span in three alone, inline code in Two Sum —, and the last two in no code block', () => {
    const afterLabelIn = (file: string, tag: 'code' | 'span'): boolean => new RegExp(`Input:\\s*</strong>\\s*<${tag}\\b`).test(contentOf(file));
    const inABlock = (file: string): boolean => /<pre\b[^>]*>[^<]*<strong>Input:/i.test(contentOf(file));
    // A file with an Input: line, the label read by `exampleInputs` — in the nineteen, an empty input of a database problem counting
    const withLabel = CAPTURES.filter(file => exampleInputs(keptOf(file)).length > 0);

    // The label in a code block in fourteen files — twelve descriptions, a database problem's alone on its line among them
    expect(withLabel).toHaveLength(19);
    expect(withLabel.filter(inABlock)).toHaveLength(14);
    expect(withLabel.filter(file => afterLabelIn(file, 'span'))).toEqual(['live-binary-tree-inorder-traversal.json', 'live-number-of-1-bits.json', 'live-reverse-bits.json']);
    expect(withLabel.filter(file => afterLabelIn(file, 'code'))).toEqual(['live-examples-two-sum.json', 'live-two-sum.json']);
    // Every one of the nineteen in at least one of the three
    expect(withLabel.filter(file => inABlock(file) || afterLabelIn(file, 'span') || afterLabelIn(file, 'code'))).toHaveLength(withLabel.length);
    // And no code block where the last two stand
    expect(withLabel.filter(file => !inABlock(file) && /<pre\b/i.test(contentOf(file)))).toEqual([]);
  });

  it('state an input in inline code in Two Sum alone, three times in each of its two captures — one piece, and it the whole of the input —, and never a name alone', () => {
    const afterLabel = (content: string): number => content.split(/Input:\s*<\/strong>\s*<code>/g).length - 1;
    // A piece of inline code that holds the whole input ends the paragraph
    const whole = (content: string): number => content.split(/Input:\s*<\/strong>\s*<code>[^<]*<\/code><\/p>/g).length - 1;
    const nameAlone = (content: string): number => content.split(/Input:\s*<\/strong>\s*<code>\w+<\/code>\s*=/g).length - 1;

    // Per capture: the labels that a piece of inline code follows, those whose piece is the whole input, and those whose piece is a name alone
    expect(CAPTURES.map((file): [string, number, number, number] => [file, afterLabel(contentOf(file)), whole(contentOf(file)), nameAlone(contentOf(file))]).filter(([, after, wholeInput, alone]) => after + wholeInput + alone > 0)).toEqual([
      ['live-examples-two-sum.json', 3, 3, 0],
      ['live-two-sum.json', 3, 3, 0],
    ]);
    // The second search reads a name alone where one stands
    expect(nameAlone('<strong>Input:</strong> <code>nums</code> = [2,7,11,15]')).toBe(1);
    // And read from the inputs themselves: a single quote is in Two Sum's three alone, the inputs of its row of WITH_STARTER as
    // `exampleInputs` reads them, so no other input states inline code — a whole input or a name alone
    expect(INPUTS.filter(input => input.includes("'"))).toEqual(WITH_STARTER.find(([file]) => file === 'live-two-sum.json')?.[1]);
  });

  it('write a design problem\'s label as Input with no colon — LRU Cache in its two captures, Find Median from Data Stream in one —, which no input is read from', () => {
    expect(CAPTURES.flatMap(file => contentOf(file).split('<strong>Input</strong>').slice(1).map(() => file))).toEqual([
      'live-examples-lru-cache.json',
      'live-find-median-from-data-stream.json',
      'live-lru-cache.json',
    ]);
  });

  it("are forty inputs in the nineteen descriptions: thirty-seven that state name = value — Two Sum's three between the quotes of inline code —, and three that are empty", () => {
    expect(INPUTS).toHaveLength(40);
    expect(INPUTS.filter(input => input === '')).toHaveLength(3);
    expect(INPUTS.filter(input => input !== '' && !/^'?\w+ = /.test(input))).toEqual([]);
  });

  it('give a database problem no call either way — Combine Two Tables, Second Highest Salary: no input is read of its examples, and its Pandas starter is a function in no class, so no method is found for an input written as name = value', () => {
    expect(sampleCalls(starterOf('combine-two-tables.json'), ['person = [1], address = [2]'])).toEqual([]);
    expect(sampleCalls(starterOf('live-second-highest-salary.json'), ['employee = [1]'])).toEqual([]);
  });

  it('hold no character outside printable ASCII in any input: no no-break space in a value, nor around an equals sign', () => {
    expect(INPUTS.filter(input => [...input].some(character => character.charCodeAt(0) < 0x20 || character.charCodeAt(0) > 0x7e))).toEqual([]);
    // Nor does LeetCode write one, as an entity or as the character, where it states an input. In inline code of the prose it does — so the
    // search is scoped to the code blocks and to what follows the label, and reads what stands there: Two Sum's three inputs
    expect(CAPTURES.filter(file => inputCodeOf(contentOf(file)).some(block => NO_BREAK_SPACE.test(block)))).toEqual([]);
    expect(inputCodeOf(contentOf('live-two-sum.json')).length).toBe(3);
    expect(CAPTURES.filter(file => inlineCodeOf(contentOf(file)).some(code => NO_BREAK_SPACE.test(code)))).toEqual(['live-second-highest-salary.json']);
  });

  it('hold no backslash in any input — no escape in a string, neither JSON\'s nor Python\'s —, nor where LeetCode states an input', () => {
    expect(INPUTS.filter(input => input.includes('\\'))).toEqual([]);
    expect(CAPTURES.filter(file => inputCodeOf(contentOf(file)).some(block => block.includes('\\')))).toEqual([]);
  });

  it('hold no boolean in any input: null is LeetCode\'s, in four inputs — lists of nodes —, but true and false are in none', () => {
    expect(INPUTS.filter(input => /\bnull\b/.test(input))).toHaveLength(4);
    expect(INPUTS.filter(input => /\b(?:true|false)\b/.test(input))).toEqual([]);
  });

  it('state the bits of a number as a decimal in the input — Reverse Bits and Number of 1 Bits — and write the bits in the explanation: no input holds an integer with a leading zero', () => {
    expect(INPUTS.filter(input => LEADING_ZERO.test(input))).toEqual([]);
    expect(['live-reverse-bits.json', 'live-number-of-1-bits.json'].map(file => keptOf(file).split('\n').filter(line => /^\s*input\b/i.test(line) && /[01]{8,}/.test(line)))).toEqual([[], []]);
    expect(keptOf('live-reverse-bits.json')).toContain('43261596 | 00000010100101000001111010011100');
    expect(keptOf('live-number-of-1-bits.json')).toContain('The input binary string 10000000');
    // The search reads a leading zero where one stands, and nowhere else
    expect(['v = 00000000000000000000000000001011', 'v = [1, 010, 2]', 'v = 00', 'v = 0.5', 'v = [1,0,0]'].filter(input => LEADING_ZERO.test(input))).toEqual(['v = 00000000000000000000000000001011', 'v = [1, 010, 2]', 'v = 00']);
  });
});
