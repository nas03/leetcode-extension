import { axiosTransport, CodeSnippet, DailyChallengeData, LeetCodeError, QuestionData, QuestionListData, QuestionListEntry, QuestionListFilters, responseData, transportError, Transport } from './leetcodeApi';
import type { ListedProblem } from './search/local';
import { parseSearchQuery } from './search/query';
import { htmlToText } from './text/html';
import { uncommentClassDefinitions } from './text/python';

export interface LeetCodeProblem {
  title: string;
  description: string;
  difficulty: string;
  codeSnippet: string;
  problemNumber: number;
  /** The names of the topics LeetCode files the problem under, in LeetCode's order; none for a problem it files under none. */
  topics: string[];
  /** Where LeetCode shows the problem: `https://leetcode.com/problems/<slug>/`, by the slug the fetch asked LeetCode with. */
  url: string;
  /**
   * Whether the docstring starts with the problem's header: its title, its number and difficulty, its topics and its
   * URL. It is what the setting `leetcode.showHeader` said when the problem was fetched — the lines are
   * `formatProblemContent`'s. The fields they are written from stay on the problem either way: a command names the
   * title and the difficulty in its message.
   */
  showHeader: boolean;
}

export interface LeetCodeProblemInfo {
  questionId: string;
  title: string;
  titleSlug: string;
  difficulty: string;
}

interface CacheEntry<T> {
  data: T;
  timestamp: number;
}

/** True for an entry of `codeSnippets`: an object with string `lang`, `langSlug` and `code`. */
function isSnippet(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { lang, langSlug, code } = value as CodeSnippet;
  return [lang, langSlug, code].every(field => typeof field === 'string');
}

/** True for an entry of `topicTags`: an object with a string `name`. */
function isTopicTag(value: unknown): value is { name: string } {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  return typeof (value as { name?: unknown }).name === 'string';
}

/** The error for an answer of a shape the extension must not read: reading it would crash, or insert "undefined" into the file. */
function unexpectedShapeError(problemName: string, problemNumber: number): LeetCodeError {
  return new LeetCodeError('blocked', `LeetCode's answer for "${problemName}" (${problemNumber}) has an unexpected shape — the extension may need an update.`);
}

/**
 * The names of a question's `topicTags`, in LeetCode's order: none for null, as for an empty list. Throws a
 * LeetCodeError when LeetCode sent anything else — a list it is not, an entry without a name, no field at all.
 * Checked apart from `hasLeetCodeShape`, and only once the problem can be inserted: the captured answers to
 * the query as it was (src/test/unit/responses/) carry no `topicTags`, and a Premium-only problem or one
 * without a Python3 snippet keeps the kind of its own error.
 */
function topicNames(topicTags: unknown, problemName: string, problemNumber: number): string[] {
  if (topicTags === null) {
    return [];
  }
  if (!Array.isArray(topicTags) || !topicTags.every(isTopicTag)) {
    throw unexpectedShapeError(problemName, problemNumber);
  }
  return topicTags.map(topic => topic.name);
}

/**
 * Where LeetCode shows a problem: `https://leetcode.com/problems/<slug>/`. The slug is the one the fetch asked
 * LeetCode with, one made from the name included: LeetCode answered a problem to it, so it is one of the problem's.
 */
function problemUrl(titleSlug: string): string {
  return `https://leetcode.com/problems/${titleSlug}/`;
}

/**
 * True for a `question` as LeetCode sends it: strings `questionId`, `title` and `difficulty`, a `content`
 * that is a string or null (null for Premium-only problems), and `codeSnippets` null or a list of snippets.
 * Anything else is a shape the extension must not read. `topicTags` is not among them: `topicNames` reads
 * it, and only once the problem can be inserted (BACKLOG P1-10a).
 */
function hasLeetCodeShape(question: unknown): boolean {
  if (typeof question !== 'object' || question === null) {
    return false;
  }
  const { questionId, title, difficulty, content, codeSnippets } = question as Record<string, unknown>;
  const snippets = codeSnippets === null || (Array.isArray(codeSnippets) && codeSnippets.every(isSnippet));
  return [questionId, title, difficulty].every(field => typeof field === 'string')
    && (typeof content === 'string' || content === null) && snippets;
}

/**
 * The problem list query, as the search and `fetchProblemList` send it. It asks for the fields the extension
 * reads — `questionFrontendId` and `isPaidOnly` under the names the extension gives them — and for more that it
 * has always asked for; an excerpt of a captured answer is in `src/test/unit/leetcodeCrawler.network.test.ts`.
 */
const PROBLEM_LIST_QUERY = `
  query problemsetQuestionList($categorySlug: String, $limit: Int, $skip: Int, $filters: QuestionListFilterInput) {
    problemsetQuestionList: questionList(
      categorySlug: $categorySlug
      limit: $limit
      skip: $skip
      filters: $filters
    ) {
      total: totalNum
      questions: data {
        acRate
        difficulty
        freqBar
        frontendQuestionId: questionFrontendId
        isFavor
        paidOnly: isPaidOnly
        status
        title
        titleSlug
        topicTags {
          name
          id
          slug
        }
        hasSolution
        hasVideoSolution
      }
    }
  }
`;

/** The most entries LeetCode answers one request of the problem list with, whatever `limit` asks for. */
const PROBLEM_LIST_PAGE = 100;

/** The error message for an answer to `PROBLEM_LIST_QUERY` whose list is not a list of entries. */
const UNEXPECTED_LIST_SHAPE = `LeetCode's answer to the search has an unexpected shape — the extension may need an update.`;

/**
 * True for an entry of the problem list: an object with string `frontendQuestionId`, `title`, `titleSlug` and
 * `difficulty`, and a boolean `paidOnly`.
 */
function isListEntry(value: unknown): value is QuestionListEntry {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { frontendQuestionId, title, titleSlug, difficulty, paidOnly } = value as QuestionListEntry;
  return [frontendQuestionId, title, titleSlug, difficulty].every(field => typeof field === 'string') && typeof paidOnly === 'boolean';
}

/**
 * The list of a `problemsetQuestionList` answer: its entries, checked, and the `total` LeetCode sent with them —
 * not checked here, as a search does not read it. Throws a LeetCodeError when LeetCode sent no list or one of
 * another shape: neither may be shown, or cached, as a search without matches.
 */
function questionList(data: QuestionListData): { total: unknown; questions: QuestionListEntry[] } {
  const list: unknown = data.problemsetQuestionList;
  if (list === null || typeof list !== 'object') {
    throw new LeetCodeError('blocked', 'LeetCode did not return the problem list. Try again in a few minutes.');
  }
  const { questions, total } = list as { questions?: unknown; total?: unknown };
  if (!Array.isArray(questions) || !questions.every(isListEntry)) {
    throw new LeetCodeError('blocked', UNEXPECTED_LIST_SHAPE);
  }
  return { total, questions };
}

/** Today's challenge in a `DailyChallengeData` answer. */
type DailyChallenge = NonNullable<DailyChallengeData['activeDailyCodingChallengeQuestion']>;

/**
 * True for today's challenge as LeetCode sends it: an object whose `question` has string `questionId`,
 * `title` and `titleSlug`. Anything else is a shape the extension must not read.
 */
function isDailyChallenge(value: unknown): value is DailyChallenge {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { question } = value as DailyChallenge;
  if (typeof question !== 'object' || question === null) {
    return false;
  }
  const { questionId, title, titleSlug } = question;
  return [questionId, title, titleSlug].every(field => typeof field === 'string');
}

/** No reader of `leetcode.keepExamples` given: the examples are removed, as they are by default. */
const examplesRemoved = (): boolean => false;

/** No reader of `leetcode.showHeader` given: the problem carries its header, as it does by default. */
const headerShown = (): boolean => true;

export class LeetCodeCrawler {
  // Cache for search results and problem details
  private searchCache: Map<string, CacheEntry<LeetCodeProblemInfo[]>> = new Map();
  private problemCache: Map<string, CacheEntry<LeetCodeProblem>> = new Map();
  private readonly CACHE_TTL = 5 * 60 * 1000; // 5 minutes cache TTL
  private readonly transport: Transport;
  private readonly keepExamples: () => boolean;
  private readonly showHeader: () => boolean;

  /**
   * `transport` sends every request to LeetCode (axios, unless a test injects a fake one).
   * `keepExamples` says whether the examples stay in a problem's description (the setting
   * `leetcode.keepExamples`, which `src/extension.ts` reads for it). It is asked at every fetch of a
   * problem, never here once, so that a changed setting applies at once. It must not throw.
   * `showHeader` says whether a problem carries its header, the lines `formatProblemContent` writes above its
   * description (the setting `leetcode.showHeader`). It is asked at every fetch as well, and must not throw.
   */
  constructor({ transport = axiosTransport, keepExamples = examplesRemoved, showHeader = headerShown }: { transport?: Transport; keepExamples?: () => boolean; showHeader?: () => boolean } = {}) {
    this.transport = transport;
    this.keepExamples = keepExamples;
    this.showHeader = showHeader;
  }

  /**
   * Check if cache entry is still valid
   */
  private isCacheValid<T>(entry: CacheEntry<T> | undefined): boolean {
    if (!entry) return false;
    return Date.now() - entry.timestamp < this.CACHE_TTL;
  }

  /**
   * Clear all caches
   */
  public clearCache(): void {
    this.searchCache.clear();
    this.problemCache.clear();
  }

  /**
   * Send a GraphQL query and resolve with its `data` object. Rejects with a LeetCodeError for
   * every failure, so a failed request is never mistaken for a missing problem or an empty search.
   */
  private async request<T extends object>(query: string, variables: Record<string, unknown>): Promise<T> {
    try {
      return responseData<T>(await this.transport(query, variables));
    } catch (error) {
      throw transportError(error);
    }
  }

  /**
   * Request one window of the problem list and resolve with its entries. Rejects with a
   * LeetCodeError when the request fails or the answer has no usable list.
   */
  private async requestQuestionList(limit: number, skip: number, filters: QuestionListFilters): Promise<QuestionListEntry[]> {
    const data = await this.request<QuestionListData>(PROBLEM_LIST_QUERY, { categorySlug: '', limit, skip, filters });
    return questionList(data).questions;
  }

  /**
   * Fetch problem details from LeetCode using problem number and name. The examples stay in the description
   * when `keepExamples` says so at this call, and the problem carries its header when `showHeader` does
   * (BACKLOG P1-10b); it is cached under both values. The problem carries its topics and its URL too
   * (BACKLOG P1-10a).
   * @param problemNumber The problem number
   * @param problemName The problem name
   * @param titleSlug Optional: The exact titleSlug from LeetCode (more reliable than converting name)
   * @throws LeetCodeError For every failure: not-found, paid-only, no-snippet, or a failed request
   *   (network, timeout, rate-limited, blocked, graphql)
   */
  async fetchProblem(problemNumber: number, problemName: string, titleSlug?: string): Promise<LeetCodeProblem> {
    // Use provided titleSlug if available, otherwise convert problem name to slug format
    let problemSlug: string;
    if (titleSlug) {
      problemSlug = titleSlug;
    } else {
      problemSlug = this.nameToSlug(problemName);
    }

    // Read at every fetch, and part of the cache key, by its prefix: a problem cached under the other value is
    // not served
    const keepExamples = this.keepExamples();
    const showHeader = this.showHeader();

    // Check cache first
    const cacheKey = `${keepExamples ? 'examples' : 'problem'}:${showHeader ? 'header' : 'no-header'}:${problemSlug}`;
    const cachedProblem = this.problemCache.get(cacheKey);
    if (this.isCacheValid(cachedProblem)) {
      return cachedProblem!.data;
    }
    
    // GraphQL query to get problem details
    const query = `
      query questionContent($titleSlug: String!) {
        question(titleSlug: $titleSlug) {
          questionId
          title
          content
          difficulty
          codeSnippets {
            lang
            langSlug
            code
          }
          topicTags {
            name
          }
        }
      }
    `;

    const data = await this.request<QuestionData>(query, { titleSlug: problemSlug });
    const question = data.question;
    if (!question) {
      throw new LeetCodeError('not-found', `LeetCode has no problem "${problemName}" (${problemNumber}). It may have been removed or renamed.`);
    }
    // Reading an answer of another shape would crash, or insert "undefined" into the file
    if (!hasLeetCodeShape(question)) {
      throw unexpectedShapeError(problemName, problemNumber);
    }
    const { content, codeSnippets } = question;
    if (content === null) {
      // LeetCode serves the description of Premium-only problems to subscribers only
      throw new LeetCodeError('paid-only', `"${question.title}" (${question.questionId}) is a LeetCode Premium problem: its description is only available to subscribers.`);
    }

    // Find Python3 code snippet
    const snippets = codeSnippets ?? [];
    const pythonSnippet = snippets.find(snippet => snippet.langSlug === 'python3' || snippet.lang === 'Python3');

    if (!pythonSnippet) {
      const languages = snippets.map(snippet => snippet.lang).join(', ');
      const offered = languages ? ` (it offers: ${languages})` : '';
      throw new LeetCodeError('no-snippet', `"${question.title}" (${question.questionId}) has no Python3 starter code on LeetCode${offered}. This extension inserts Python3 only.`);
    }

    // LeetCode's topics for the problem: read now that the problem can be inserted, and before anything is cached
    const topics = topicNames(question.topicTags, problemName, problemNumber);

    // Clean HTML content and convert to plain text/markdown
    const description = htmlToText(content, { keepExamples });

    // Uncomment class definitions (TreeNode, ListNode, etc.)
    const processedCode = uncommentClassDefinitions(pythonSnippet.code);

    const result: LeetCodeProblem = {
      title: question.title,
      description: description,
      difficulty: question.difficulty,
      codeSnippet: processedCode,
      problemNumber: parseInt(question.questionId) || problemNumber,
      topics: topics,
      url: problemUrl(problemSlug),
      showHeader: showHeader
    };

    // Store in cache
    this.problemCache.set(cacheKey, { data: result, timestamp: Date.now() });

    return result;
  }

  /**
   * Fetch today's daily coding challenge: the problem LeetCode features today, fetched and built like one
   * the user picked. Two requests — which problem it is, then that problem — so a failure of either is
   * reported like a failed fetch.
   * @throws LeetCodeError For every failure: a failed request (network, timeout, rate-limited, blocked,
   *   graphql), an answer without today's challenge or in another shape (blocked), and then whatever
   *   `fetchProblem` reports (not-found, paid-only, no-snippet, …)
   */
  async fetchDailyProblem(): Promise<LeetCodeProblem> {
    // LeetCode names today's challenge here. Its question has `questionId` but no `frontendQuestionId`:
    // asking for that is HTTP 400 (captured in src/test/unit/responses/r10-daily.json)
    const query = `
      query activeDailyCodingChallengeQuestion {
        activeDailyCodingChallengeQuestion {
          question {
            questionId
            title
            titleSlug
          }
        }
      }
    `;

    const data = await this.request<DailyChallengeData>(query, {});
    const challenge: unknown = data.activeDailyCodingChallengeQuestion;
    if (challenge === null) {
      // Reading on would throw a TypeError, not a LeetCodeError
      throw new LeetCodeError('blocked', `LeetCode did not return today's daily challenge. Try again in a few minutes.`);
    }
    if (!isDailyChallenge(challenge)) {
      // Reading on would crash, or fetch a problem called "undefined"
      throw new LeetCodeError('blocked', `LeetCode's answer about today's daily challenge has an unexpected shape — the extension may need an update.`);
    }
    const { questionId, title, titleSlug } = challenge.question;
    return this.fetchProblem(parseInt(questionId) || 0, title, titleSlug);
  }

  /**
   * Convert problem name to LeetCode slug format
   * Example: "Two Sum" -> "two-sum", "Binary Tree Inorder Traversal" -> "binary-tree-inorder-traversal"
   */
  private nameToSlug(name: string): string {
    return name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  /**
   * Search for LeetCode problems by query (supports number, title, or "number. title" format)
   * @throws LeetCodeError For every failure (network, timeout, rate-limited, blocked, graphql): a failed
   *   search rejects instead of resolving without matches, and nothing is cached
   */
  async searchProblems(query: string, limit: number = 10): Promise<LeetCodeProblemInfo[]> {
    // Check cache first
    const cacheKey = `search:${query.trim().toLowerCase()}:${limit}`;
    const cachedResults = this.searchCache.get(cacheKey);
    if (this.isCacheValid(cachedResults)) {
      return cachedResults!.data;
    }

    // Parse query - could be "1", "Two Sum", or "1. Two Sum"
    const { numberPrefix, searchQuery } = parseSearchQuery(query);

    // If we have a number prefix (e.g., "8" should match 8, 80, 81, ..., 89, 800, etc.)
    if (numberPrefix !== null && !searchQuery) {
      // For numeric prefix searches, we need to find all problems starting with this prefix
      // E.g., "8" → 8, 80, 81, 82, ..., 89, 800, 801, etc.
      // E.g., "84" → 84, 840, 841, 842, etc.

      const allQuestions: QuestionListEntry[] = [];
      const seen = new Set<string>();

      // Calculate the range of problem numbers we need to cover
      // For prefix "8": covers 8, and 80-89, and 800-899, etc.
      // For prefix "84": covers 84, and 840-849, and 8400-8499, etc.
      const prefixNum = parseInt(numberPrefix);

      // Calculate positions to search based on prefix
      // We need to cover: prefix itself, prefix*10 to prefix*10+9, etc.
      const positionsToSearch: number[] = [];

      // Add the exact number position
      positionsToSearch.push(Math.max(0, prefixNum - 20));

      // Add positions for prefix*10, prefix*100, etc.
      let multiplier = 10;
      while (prefixNum * multiplier <= 4000) { // LeetCode has ~3000+ problems
        const rangeStart = prefixNum * multiplier;
        positionsToSearch.push(Math.max(0, rangeStart - 20));
        multiplier *= 10;
      }

      // Also scan from beginning to catch all matching problems
      positionsToSearch.unshift(0);

      // Fetch problems from calculated positions
      const batchSize = 200;
      const maxRequests = 8;
      let requestsMade = 0;

      // Remove duplicates and sort
      const uniquePositions = [...new Set(positionsToSearch)].sort((a, b) => a - b);
        
      for (const skipValue of uniquePositions) {
        if (requestsMade >= maxRequests) break;

        const qs = await this.requestQuestionList(batchSize, skipValue, {});
        requestsMade++;

        for (const q of qs) {
          if (!seen.has(q.frontendQuestionId)) {
            allQuestions.push(q);
            seen.add(q.frontendQuestionId);
          }
        }

        // If this batch had no results, stop
        if (qs.length === 0) break;
      }
        
      // Filter to only include problems whose number STARTS WITH the prefix
      const filtered = allQuestions.filter(q => q.frontendQuestionId.startsWith(numberPrefix!));

      // Sort by problem number (ascending)
      // This gives: 8, 80, 81, 82, ..., 89, 800, 801, etc.
      filtered.sort((a, b) => {
        const aNum = parseInt(a.frontendQuestionId);
        const bNum = parseInt(b.frontendQuestionId);
        return aNum - bNum;
      });

      const results = filtered.slice(0, limit).map(q => ({
        questionId: q.frontendQuestionId,
        title: q.title,
        titleSlug: q.titleSlug,
        difficulty: q.difficulty
      }));
        
      // Store in cache
      this.searchCache.set(cacheKey, { data: results, timestamp: Date.now() });
      return results;

    } else if (numberPrefix !== null && searchQuery) {
      // Have both number prefix and title - search by title and filter by number prefix
      const filters: QuestionListFilters = {
        searchKeywords: searchQuery
      };

      const questions = await this.requestQuestionList(50, 0, filters);
        
      // Filter by number prefix (e.g., "8" matches 8, 80, 81, etc.)
      let filtered = questions.filter(q => q.frontendQuestionId.startsWith(numberPrefix!));

      // If no prefix match found, return all title matches
      if (filtered.length === 0) {
        filtered = questions;
      }

      // Sort by problem number
      filtered.sort((a, b) => {
        const aNum = parseInt(a.frontendQuestionId);
        const bNum = parseInt(b.frontendQuestionId);
        return aNum - bNum;
      });

      const results = filtered.slice(0, limit).map(q => ({
        questionId: q.frontendQuestionId,
        title: q.title,
        titleSlug: q.titleSlug,
        difficulty: q.difficulty
      }));

      // Store in cache
      this.searchCache.set(cacheKey, { data: results, timestamp: Date.now() });
      return results;
        
    } else {
      // Search by title/keywords only
      const filters: QuestionListFilters = {
        searchKeywords: searchQuery
      };

      const questions = await this.requestQuestionList(limit, 0, filters);
        
      // Sort by problem number (ascending)
      questions.sort((a, b) => {
        const aNum = parseInt(a.frontendQuestionId);
        const bNum = parseInt(b.frontendQuestionId);
        return aNum - bNum;
      });

      const results = questions.map(q => ({
        questionId: q.frontendQuestionId,
        title: q.title,
        titleSlug: q.titleSlug,
        difficulty: q.difficulty
      }));

      // Store in cache
      this.searchCache.set(cacheKey, { data: results, timestamp: Date.now() });
      return results;
    }
  }

  /**
   * Fetch every problem LeetCode lists: the problem list query with no filters, one page of `PROBLEM_LIST_PAGE` after
   * the other, until the answer's `total` is reached or a page comes back empty. Resolves with the whole list in
   * LeetCode's order, each problem with its `paidOnly`. Nothing is kept between two calls, so one that fails after its
   * first page leaves nothing behind: the next asks from the first page on.
   * @throws LeetCodeError For every failure: a failed request (network, timeout, rate-limited, blocked, graphql) and
   *   an answer without a list or in another shape (blocked)
   */
  async fetchProblemList(): Promise<ListedProblem[]> {
    const problems: ListedProblem[] = [];
    for (let skip = 0; ; skip += PROBLEM_LIST_PAGE) {
      const data = await this.request<QuestionListData>(PROBLEM_LIST_QUERY, { categorySlug: '', limit: PROBLEM_LIST_PAGE, skip, filters: {} });
      const { total, questions } = questionList(data);
      // Read here alone, and it is what ends the requests: a count of problems is a whole number, 0 or more
      if (!(typeof total === 'number' && Number.isInteger(total) && total >= 0)) {
        throw new LeetCodeError('blocked', UNEXPECTED_LIST_SHAPE);
      }
      for (const { frontendQuestionId, title, titleSlug, difficulty, paidOnly } of questions) {
        problems.push({ questionId: frontendQuestionId, title, titleSlug, difficulty, paidOnly });
      }
      // An empty page ends the requests too, in case LeetCode lists fewer than it counts
      if (questions.length === 0 || skip + PROBLEM_LIST_PAGE >= total) {
        return problems;
      }
    }
  }
}

