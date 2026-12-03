/**
 * Static fixture data for tests. Never imported by product code.
 *
 * The HTML below mirrors the shape of LeetCode's GraphQL `question.content`
 * field (paragraphs, <strong class="example"> headings, <pre> blocks,
 * <code>, <sup>, HTML entities). It is a representative snapshot, not a live
 * capture, so tests must not depend on LeetCode's current markup beyond this.
 */

/** Shape of the `question` object returned by the `questionContent` query. */
export const twoSumQuestion = {
  questionId: '1',
  title: 'Two Sum',
  difficulty: 'Easy',
  // Two Sum's topics, as a captured entry of the problem list names them (`capturedListEntry` in
  // leetcodeCrawler.network.test.ts) — an entry has an `id` and a `slug` too, which the problem query does not ask for.
  // Written, not captured, for this query: no capture of its answer holds the field (BACKLOG P1-10a, P2-46)
  topicTags: [{ name: 'Array' }, { name: 'Hash Table' }],
  content: [
    '<p>Given an array of integers <code>nums</code>&nbsp;and an integer <code>target</code>, return <em>indices of the two numbers such that they add up to <code>target</code></em>.</p>',
    '<p>You may assume that each input would have <strong><em>exactly</em> one solution</strong>, and you may not use the <em>same</em> element twice.</p>',
    '<p>You can return the answer in <strong>any order</strong>.</p>',
    '<p><strong class="example">Example 1:</strong></p>',
    '<pre>',
    '<strong>Input:</strong> nums = [2,7,11,15], target = 9',
    '<strong>Output:</strong> [0,1]',
    '<strong>Explanation:</strong> Because nums[0] + nums[1] == 9, we return [0, 1].',
    '</pre>',
    '<p><strong class="example">Example 2:</strong></p>',
    '<pre>',
    '<strong>Input:</strong> nums = [3,2,4], target = 6',
    '<strong>Output:</strong> [1,2]',
    '</pre>',
    '<p><strong>Constraints:</strong></p>',
    '<ul>',
    '\t<li><code>2 &lt;= nums.length &lt;= 10<sup>4</sup></code></li>',
    '\t<li><code>-10<sup>9</sup> &lt;= nums[i] &lt;= 10<sup>9</sup></code></li>',
    '\t<li><strong>Only one valid answer exists.</strong></li>',
    '</ul>',
    '<p><strong>Follow-up:&nbsp;</strong>Can you come up with an algorithm that is less than <code>O(n<sup>2</sup>)</code>&nbsp;time complexity?</p>',
  ].join('\n'),
  codeSnippets: [
    { lang: 'C++', langSlug: 'cpp', code: 'class Solution {\npublic:\n    vector<int> twoSum(vector<int>& nums, int target) {\n        \n    }\n};' },
    {
      lang: 'Python3',
      langSlug: 'python3',
      code: ['class Solution:', '    def twoSum(self, nums: List[int], target: int) -> List[int]:', '        '].join('\n'),
    },
    { lang: 'Java', langSlug: 'java', code: 'class Solution {\n    public int[] twoSum(int[] nums, int target) {\n        \n    }\n}' },
  ],
};

/** A Python3 snippet exactly as LeetCode ships it for tree problems. */
export const treeSnippet = [
  '# Definition for a binary tree node.',
  '# class TreeNode:',
  '#     def __init__(self, val=0, left=None, right=None):',
  '#         self.val = val',
  '#         self.left = left',
  '#         self.right = right',
  'class Solution:',
  '    def inorderTraversal(self, root: Optional[TreeNode]) -> List[int]:',
  '        ',
].join('\n');

/** A Python3 snippet exactly as LeetCode ships it for linked-list problems. */
export const listSnippet = [
  '# Definition for singly-linked list.',
  '# class ListNode:',
  '#     def __init__(self, val=0, next=None):',
  '#         self.val = val',
  '#         self.next = next',
  'class Solution:',
  '    def mergeTwoLists(self, list1: Optional[ListNode], list2: Optional[ListNode]) -> Optional[ListNode]:',
  '        ',
].join('\n');

/** Shape of one entry in `problemsetQuestionList.questions`: the fields the crawler reads. */
export interface RawQuestion {
  frontendQuestionId: string;
  title: string;
  titleSlug: string;
  difficulty: string;
  paidOnly: boolean;
  [key: string]: unknown;
}

/**
 * Mixed problem list used for the numeric-prefix ("8") search path. Its difficulties and its flags of Premium-only are LeetCode's own, all seven:
 * held to the captured pages of the list for every problem of it that they hold by the spec 'a difficulty prefix ("h:") is answered from the list'
 * of `leetcodeCrawler.network.test.ts` and by the one after it (BACKLOG P2-298, P2-379) — 800 Premium-only, as the page of the problems 701 to
 * 800 says; the list had it free until P2-379.
 */
export const questionListFixture: RawQuestion[] = [
  { frontendQuestionId: '1', title: 'Two Sum', titleSlug: 'two-sum', difficulty: 'Easy', paidOnly: false },
  { frontendQuestionId: '8', title: 'String to Integer (atoi)', titleSlug: 'string-to-integer-atoi', difficulty: 'Medium', paidOnly: false },
  { frontendQuestionId: '80', title: 'Remove Duplicates from Sorted Array II', titleSlug: 'remove-duplicates-from-sorted-array-ii', difficulty: 'Medium', paidOnly: false },
  { frontendQuestionId: '86', title: 'Partition List', titleSlug: 'partition-list', difficulty: 'Medium', paidOnly: false },
  { frontendQuestionId: '800', title: 'Similar RGB Color', titleSlug: 'similar-rgb-color', difficulty: 'Easy', paidOnly: true },
  { frontendQuestionId: '85', title: 'Maximal Rectangle', titleSlug: 'maximal-rectangle', difficulty: 'Hard', paidOnly: false },
  { frontendQuestionId: '4', title: 'Median of Two Sorted Arrays', titleSlug: 'median-of-two-sorted-arrays', difficulty: 'Hard', paidOnly: false },
];

/**
 * The crawler's wait before a retry (BACKLOG P1-7), given to a crawler whose spec counts the tries of a failed request and not the
 * time between them: it waits for nothing. That the waits are what they are is in leetcodeCrawler.network.test.ts, on fake timers.
 */
export const noWait = (): Promise<void> => Promise.resolve();

/** Wraps a payload the way the axios response exposes it to the crawler. */
export function graphqlResponse(payload: unknown): { data: { data: unknown } } {
  return { data: { data: payload } };
}

/**
 * What axios rejects with when LeetCode answers outside 2xx: the status and the parsed body. One copy for every spec file that hands a
 * transport such a failure (BACKLOG P2-388).
 */
export function httpError(status: number, data?: unknown): Error {
  return Object.assign(new Error(`Request failed with status code ${status}`), { response: { status, data } });
}

/**
 * What axios rejects with for an HTTP 429, with the answer's headers as Node gives them: in lower case — `retry-after`, when a
 * `Retry-After` is given. One copy for the specs of the crawler and of the README (BACKLOG P2-388).
 */
export function tooManyRequests(retryAfter?: string): Error {
  const headers = retryAfter === undefined ? {} : { 'retry-after': retryAfter };
  return Object.assign(new Error('Request failed with status code 429'), { response: { status: 429, data: '', headers } });
}
