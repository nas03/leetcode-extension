import { axiosTransport, cancelledError, CodeSnippet, DailyChallengeData, ExamplesData, HintsData, LeetCodeError, QuestionData, QuestionListData, QuestionListEntry, MAX_RETRIES, responseData, retryDelayMs, sendWithTimeout, transportError, Transport } from './leetcodeApi';
import { ListedProblem, searchProblemList } from './search/local';
import { htmlToText } from './text/html';
import { isPython, LANGUAGES, languageBySlug, languageToWrite, ProblemLanguage, PYTHON } from './text/languages';
import { uncommentClassDefinitions } from './text/python';
import { exampleInputs, runnableCode, sampleCalls } from './text/runnable';

export interface LeetCodeProblem {
  title: string;
  description: string;
  difficulty: string;
  /**
   * LeetCode's starter code in the problem's language (`language`), as LeetCode sent it — unless the language is Python
   * (Python3, Pandas): there its class definitions are uncommented, and, for a problem fetched with the setting
   * `leetcode.makeRunnable` on, it is made runnable (`src/text/runnable.ts`): the typing import above it, `pass` in
   * every empty body under a one-line `def` or `class`, and a main block with a call for each example. It is what stands
   * below the description's comments — as `formatProblemContent` (`src/text/python.ts`) writes it: with LF line endings and without
   * the line breaks at its end (BACKLOG P2-66, P2-374); as LeetCode sent it, line endings included, is what the crawler hands on.
   */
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
  /**
   * The language the problem is written in — that of its starter code and of the comments `formatProblemContent` writes its
   * header and description in: LeetCode's `langSlug`, the key of a row of `LANGUAGES` (`src/text/languages.ts`). The language
   * `fetchProblem` was asked for (BACKLOG P1-1c), Python3 when none was; or, LeetCode offering no starter in it and exactly one
   * in a language that shares its file, that one — Pandas for Python3, a SQL dialect for MySQL, and never from a language only
   * the setting names (BACKLOG P2-60, `languageToWrite`).
   */
  language: string;
  /**
   * The language `fetchProblem` was asked for — LeetCode's `langSlug` of a row of `LANGUAGES` —, beside `language`, the one the problem
   * is written in. The two differ when LeetCode has no starter in the language asked for and exactly one in a language that shares its
   * file (BACKLOG P2-60): a command's message then says so (`otherLanguageNote`, src/text/languages.ts; BACKLOG P2-301). Absent on a
   * problem the crawler did not build — one a test hands a command —, and then no message speaks of another language.
   */
  askedLanguage?: string;
  /**
   * Every description the extension may have written for the problem from this answer of LeetCode's: the text `htmlToText` makes of its
   * content with the examples kept and with them removed — both ways of the setting `leetcode.keepExamples`, whichever this fetch used
   * (BACKLOG P2-293). What tells the comments of an earlier fetch in a document from a comment of the user's right under them, for a
   * language of line comments (`problemComments`). Absent on a problem `fetchProblem` did not build: only `description` is then known.
   */
  descriptions?: readonly string[];
}

export interface LeetCodeProblemInfo {
  questionId: string;
  title: string;
  titleSlug: string;
  difficulty: string;
}

/**
 * The examples of a problem as `fetchExamples` resolves with them (BACKLOG P1-11b): what a runner needs to call a solution on each example.
 * The first two are read into one record per example by the module of BACKLOG P1-11c; no command asks for them before P1-11e.
 */
export interface LeetCodeExamples {
  /** The description as `htmlToText` writes it with its examples kept: its `Output:` lines state what the solution returns for an example. */
  description: string;
  /**
   * LeetCode's `exampleTestcases`, line by line: LeetCode sends one text, the value of one argument on each line, the arguments of an example in the order of
   * the parameters and the examples one after another (`live-examples-two-sum.json`: `"[2,7,11,15]\n9\n[3,2,4]\n6\n[3,3]\n6"`; BACKLOG P2-95).
   */
  testcases: string[];
  /** LeetCode's `metaData` as LeetCode sent it: the text of a JSON object. Unread here. */
  metaData: string;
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
 * The error for a problem LeetCode offers no starter in `language`, a row of `LANGUAGES` (BACKLOG P1-1c). The message names the
 * language and, when LeetCode offers others, those. It says how to ask for one LeetCode offers: the slugs — what the setting
 * `leetcode.language` takes — of those this extension supports; and when there is none, that there is none. It is the same for every
 * language, Python3 included: since BACKLOG P1-1d a command asks for Python3 when the setting is `auto` and the file is in no other
 * language, and setting it is then what gets the user a language LeetCode offers. Since BACKLOG P2-60 it is not raised when exactly one
 * language that shares the file of `language` has a starter and `language` is one a file's language names (`languageToWrite`): that
 * one is written in instead.
 */
function noSnippetError(title: string, questionId: string, language: ProblemLanguage, snippets: CodeSnippet[]): LeetCodeError {
  const offered = snippets.map(snippet => snippet.lang).join(', ');
  const offers = offered === '' ? '' : ` (it offers: ${offered})`;
  const head = `"${title}" (${questionId}) has no ${language.name} starter code on LeetCode${offers}.`;
  const supported = snippets.filter(snippet => languageBySlug(snippet.langSlug) !== undefined).map(snippet => snippet.langSlug).join(', ');
  return new LeetCodeError('no-snippet', supported === ''
    ? `${head} LeetCode offers it in no language this extension supports.`
    : `${head} Set "leetcode.language" to one of those this extension supports: ${supported}.`);
}

/**
 * The error for a language this extension does not support, asked of `fetchProblem` or of `fetchDailyProblem` (BACKLOG P1-1c). LeetCode is
 * not asked for it:
 * a starter in a language outside `LANGUAGES` would be written in Python3's comments, the only ones `formatProblemContent` has for
 * a slug the table does not hold. No command asks for one: `LeetCode: Fetch Problem` reports a value of the setting `leetcode.language`
 * that names no language before the crawler is asked (P1-1d), so what reaches here is a caller's mistake.
 */
function unsupportedLanguageError(language: string): LeetCodeError {
  return new LeetCodeError('unsupported-language', `"${language}" is not a language this extension supports. Its languages are: ${LANGUAGES.map(row => row.slug).join(', ')}.`);
}

/**
 * The names of a question's `topicTags`, in LeetCode's order: none for null, as for an empty list. Throws a
 * LeetCodeError when LeetCode sent anything else — a list it is not, an entry without a name, no field at all.
 * Checked apart from `hasLeetCodeShape`, and only once the problem can be inserted: the answers captured to
 * the query before P1-10a (src/test/unit/responses/) carry no `topicTags`, and a Premium-only problem or one
 * without a Python3 snippet keeps the kind of its own error. LeetCode serves the field, a list of `{ name }`,
 * for those too (the `live-*.json` captures of 2026-11-30, BACKLOG P2-46).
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
 * The problem list query, as `fetchProblemList` sends it — with no filters, for a page of the whole list. It asks for what the extension
 * reads alone (BACKLOG P2-45): `total`, and of each entry the five fields `isListEntry` reads — `questionFrontendId` and `isPaidOnly`
 * under the names the extension gives them. Every one of them, under the same alias, is asked by the query LeetCode answered in the
 * capture, which asked for more (`acRate`, `freqBar`, `isFavor`, `status`, `topicTags`, `hasSolution`, `hasVideoSolution`); an excerpt
 * of that answer is in `src/test/unit/leetcodeCrawler.network.test.ts`.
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
        difficulty
        frontendQuestionId: questionFrontendId
        paidOnly: isPaidOnly
        title
        titleSlug
      }
    }
  }
`;

/** The most entries LeetCode answers one request of the problem list with, whatever `limit` asks for. */
const PROBLEM_LIST_PAGE = 100;

/** The error message for an answer to `PROBLEM_LIST_QUERY` that does not hold the whole list: no list of entries, fewer problems than LeetCode counts, or a page at or past its own `total`. */
const UNEXPECTED_LIST_SHAPE = `LeetCode's answer to the problem list has an unexpected shape — the extension may need an update.`;

/** The error message for an answer to `PROBLEM_LIST_QUERY` without a problem list — or with one LeetCode counts as empty. */
const NO_PROBLEM_LIST = 'LeetCode did not return the problem list. Try again in a few minutes.';

/**
 * The most problems this version pages through: 100 pages. LeetCode listed about 4,100 on 2026-11-28, so a `total`
 * above it is no true count. Every page holds `PROBLEM_LIST_PAGE` entries but the last (BACKLOG P0-10c), so this is
 * what bounds the requests.
 */
const PROBLEM_LIST_MAX = 100 * PROBLEM_LIST_PAGE;

/**
 * The longest the download of the problem list may take, all its pages and their retries together (BACKLOG P2-98, a human's
 * decision of 2026-11-30): each request has a deadline of its own, and about 42 of them could otherwise keep a search or a
 * refresh waiting for ten minutes.
 */
export const PROBLEM_LIST_DEADLINE_MS = 2 * 60 * 1000;

/** The error message for a download of the problem list that has not ended by `PROBLEM_LIST_DEADLINE_MS`. */
const LIST_TIMED_OUT = 'The problem list could not be downloaded in time: LeetCode did not deliver all its pages within 2 minutes. Try again.';

/**
 * How long no download of the problem list is started for a search after one failed (BACKLOG P2-450, a human's decision of 2026-12-04):
 * each search that has a list saved is answered from it meanwhile, at once. A failure costs three tries of a page — seconds where LeetCode
 * refuses the connection, the request's deadline three times where it never answers —, and a search is asked at every keystroke. A refresh run
 * on purpose (`refreshProblemList()`) asks LeetCode whenever it is run.
 */
export const LIST_RETRY_PAUSE_MS = 60 * 1000;

/** The message of the `cancelled` error a call rejects with once its caller cancelled it. Nothing shows it. */
const LIST_CANCELLED = 'The download of the problem list was cancelled.';

/**
 * What a caller cancels its wait for the problem list with (BACKLOG P2-98): VS Code's `CancellationToken` is one, which
 * the crawler is handed without importing `vscode`.
 */
export interface ListCancellation {
  readonly isCancellationRequested: boolean;
  onCancellationRequested(listener: () => unknown): { dispose(): unknown };
}

/**
 * The end of a download that is stopped before it is over: `reason` once it is stopped, and `stopped`, which rejects
 * with it then. A request of the download stops waiting for its answer, or for its retry, at once; `signal` is aborted then
 * too, so that the request on its way is aborted with its deadline's timer, not left to that deadline (BACKLOG P2-320), and
 * the wait before a retry loses its timer (BACKLOG P2-365).
 */
interface Stop {
  reason?: LeetCodeError;
  readonly stopped: Promise<never>;
  readonly signal: AbortSignal;
}

/** A `Stop` and the function that stops it, with the error its requests then reject with; only the first stop counts. */
function stopper(): { stop: Stop; fire: (reason: LeetCodeError) => void } {
  let reject!: (reason: LeetCodeError) => void;
  const stopped = new Promise<never>((_, rejectWith) => {
    reject = rejectWith;
  });
  // Raced by the requests alone: one that is not waiting when the stop comes must not leave it unhandled
  stopped.catch(() => undefined);
  const abort = new AbortController();
  const stop: Stop = { stopped, signal: abort.signal };
  return {
    stop,
    fire: (reason) => {
      if (stop.reason === undefined) {
        stop.reason = reason;
        reject(reason);
        abort.abort();
      }
    },
  };
}

/** The download of the problem list that is on its way: what it resolves with, how many calls wait for it, and its stop. */
interface ListDownload {
  readonly promise: Promise<ListedProblem[]>;
  waiters: number;
  cancel(): void;
}

/** How long a fetched problem list is served without a request. */
const PROBLEM_LIST_TTL = 24 * 60 * 60 * 1000;

/** The key the problem list is kept under, in the store a crawler is given. */
const PROBLEM_LIST_STORE_KEY = 'problemList';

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

/** True for a problem as the list holds it: an object with string `questionId`, `title`, `titleSlug` and `difficulty`, and a boolean `paidOnly`. */
function isListedProblem(value: unknown): value is ListedProblem {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { questionId, title, titleSlug, difficulty, paidOnly } = value as ListedProblem;
  return [questionId, title, titleSlug, difficulty].every(field => typeof field === 'string') && typeof paidOnly === 'boolean';
}

/** The problem list as the store keeps it: when LeetCode answered it, in milliseconds since the epoch, and the problems. */
interface StoredProblemList {
  fetchedAt: number;
  problems: ListedProblem[];
}

/**
 * True for a stored problem list: when it was fetched, a number, and its problems — at least one, as LeetCode's list
 * is never empty —, each of the list's shape. Anything else is of another shape and is not read: the fetch that
 * follows puts a new list in its place.
 */
function isStoredList(value: unknown): value is StoredProblemList {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { fetchedAt, problems } = value as StoredProblemList;
  return typeof fetchedAt === 'number' && Array.isArray(problems) && problems.length > 0 && problems.every(isListedProblem);
}

/**
 * Whether a list fetched at `fetchedAt` — milliseconds since the epoch — is still served without a request: it was
 * fetched less than `PROBLEM_LIST_TTL` ago. One dated in the future was not: the clock was put back, and asking
 * LeetCode again dates the list right.
 */
function isFresh(fetchedAt: number): boolean {
  const age = Date.now() - fetchedAt;
  return age >= 0 && age < PROBLEM_LIST_TTL;
}

/**
 * Keeps the problem list from one activation of the extension to the next (BACKLOG P0-10c). VS Code's `globalState`
 * is one — `src/extension.ts` hands it to the crawler —, and a test gives a fake. A value is kept as JSON keeps it.
 */
export interface ProblemListStore {
  /** The value kept under `key`; `undefined` for none. It must not throw. */
  get<T>(key: string): T | undefined;
  /** Keeps `value` under `key`, and resolves once it is kept; rejects when it cannot be. */
  update(key: string, value: unknown): PromiseLike<void>;
}

/**
 * The list of a `problemsetQuestionList` answer: its entries, checked, and the `total` LeetCode sent with them —
 * not checked here: `downloadProblemList` alone reads it, and defensively. Throws a LeetCodeError when LeetCode sent
 * no list or one of another shape: neither may be kept as the problem list, which every search is answered from.
 */
function questionList(data: QuestionListData): { total: unknown; questions: QuestionListEntry[] } {
  const list: unknown = data.problemsetQuestionList;
  if (list === null || typeof list !== 'object') {
    throw new LeetCodeError('blocked', NO_PROBLEM_LIST);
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

/** The minutes a fetched problem is served from the crawler's cache when no other is set: the default of `leetcode.cacheTtlMinutes`. */
export const DEFAULT_CACHE_TTL_MINUTES = 5;

/**
 * The minutes of the setting `leetcode.cacheTtlMinutes` (BACKLOG P1-8a) as `value` gives them: a finite number of 0 or more is
 * used as it is — 0 serves nothing from the cache —, anything else (a negative number, a string, nothing) is the default.
 */
export function cacheTtlMinutesOf(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : DEFAULT_CACHE_TTL_MINUTES;
}

/** The seconds a request is given before it is given up as a `timeout` when no other is set: the default of `leetcode.requestTimeoutSeconds`. */
export const DEFAULT_REQUEST_TIMEOUT_SECONDS = 15;

/** The most seconds `leetcode.requestTimeoutSeconds` takes: ten minutes, far inside what a timer can count. */
export const MAX_REQUEST_TIMEOUT_SECONDS = 600;

/**
 * The seconds of the setting `leetcode.requestTimeoutSeconds` (BACKLOG P1-14) as `value` gives them: a finite number of 1 to 600
 * is used as it is, anything else (0, a negative number, more than 600, a string, nothing) is the default. No value turns the
 * deadline off.
 */
export function requestTimeoutSecondsOf(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 1 && value <= MAX_REQUEST_TIMEOUT_SECONDS ? value : DEFAULT_REQUEST_TIMEOUT_SECONDS;
}

/** No reader of `leetcode.keepExamples` given: the examples are removed, as they are by default. */
const examplesRemoved = (): boolean => false;

/** No reader of `leetcode.showHeader` given: the problem carries its header, as it does by default. */
const headerShown = (): boolean => true;

/** No reader of `leetcode.makeRunnable` given: the starter stands as LeetCode wrote it, as it does by default. */
const starterAsWritten = (): boolean => false;

/**
 * A Python starter made runnable (BACKLOG P1-5c, the setting `leetcode.makeRunnable`): `runnableCode` of
 * `code` — the starter, its line endings made LF as the description's are — and of a call for each of the problem's examples
 * (`sampleCalls`). The calls are read from the description converted with its examples kept, so an example's input is found
 * whether or not the docstring keeps the examples (`leetcode.keepExamples`). The text is Python's, so `fetchProblem` gives it
 * a Python starter alone, by `isPython` (BACKLOG P1-1c).
 */
function runnableStarter(content: string, code: string): string {
  const starter = code.replace(/\r\n?/g, '\n');
  return runnableCode(starter, sampleCalls(starter, exampleInputs(htmlToText(content, { keepExamples: true }))));
}

/**
 * Resolves after `ms` milliseconds: the wait before a retry, on the timers a test can fake. With a `signal`, one aborted first ends
 * the wait where it stands: its timer is cleared, so that it does not run out on its own — up to the 30 s a 429's `Retry-After`
 * asks for (BACKLOG P2-365) —, and the promise rejects with what axios rejects with at a cancel, `ERR_CANCELED` "canceled", as
 * `sendWithTimeout` does (`cancelledError`, BACKLOG P2-384): the caller, which gave the wait up, reports its own reason (`request`,
 * with the stop's). With `signal` aborted already, nothing is waited.
 */
const waitFor = (ms: number, signal?: AbortSignal): Promise<void> => new Promise<void>((resolve, reject) => {
  if (signal !== undefined && signal.aborted) {
    // Aborted already: the wait is over before it begins, and no timer is set
    reject(cancelledError());
    return;
  }
  const timer = setTimeout(() => {
    signal?.removeEventListener('abort', giveUp);
    resolve();
  }, ms);
  const giveUp = (): void => {
    clearTimeout(timer);
    reject(cancelledError());
  };
  signal?.addEventListener('abort', giveUp, { once: true });
});

/** The retries a request may still make (BACKLOG P1-7): its own, or shared by the pages of the problem list. */
interface RetryBudget {
  retries: number;
}

export class LeetCodeCrawler {
  // Cache for problem details. A search has no cache: it runs over the problem list, which is kept for a day (below).
  // Nothing evicts an entry, and nothing calls `clearCache()` (BACKLOG P2-35, a human's decision of 2026-11-30): an entry past
  // `cacheTtlMinutes` is not served, and is replaced when its problem is fetched again. That is safe: an entry is a few KB of
  // text, and there is one per problem and per way of the settings it was fetched with: bounded by what a user fetches in one session
  private problemCache: Map<string, CacheEntry<LeetCodeProblem>> = new Map();
  /** The problem `fetchProblem` last resolved with — from the cache too —, handed out by `lastFetchedProblem()` (BACKLOG P1-10c). */
  private lastFetched?: LeetCodeProblem;
  /** The minutes a problem is served from the cache (the setting `leetcode.cacheTtlMinutes`), asked at every look at a cached one. */
  private readonly cacheTtlMinutes: () => number;
  private readonly transport: Transport;
  /** The seconds a request is given before it is given up (the setting `leetcode.requestTimeoutSeconds`), asked at every request. */
  private readonly requestTimeoutSeconds: () => number;
  /** The jitter of a retry's wait, from 0 to 1 (`retryDelayMs`): `Math.random` unless a test gives its own. */
  private readonly random: () => number;
  /**
   * Resolves after the milliseconds it is given: the wait before a retry. Given the signal of the download's stop as well, an abort
   * ends the wait where it stands — its timer cleared — and the promise rejects as axios does at a cancel (BACKLOG P2-365).
   */
  private readonly wait: (ms: number, signal?: AbortSignal) => Promise<void>;
  private readonly keepExamples: () => boolean;
  private readonly showHeader: () => boolean;
  private readonly makeRunnable: () => boolean;
  /** The problem list as it was last fetched, or read from the store, and when LeetCode answered it (BACKLOG P0-10c). */
  private keptList?: StoredProblemList;
  /** The fetch of the problem list that is on its way, while one is: every call until it arrives shares it. */
  private listFetch?: ListDownload;
  /**
   * When the last download of the problem list failed, in milliseconds since the epoch (BACKLOG P2-450) — a failure of LeetCode's, never a
   * download cancelled. For `LIST_RETRY_PAUSE_MS` from then a search that has a list saved is answered from it at once, and no download
   * starts (`currentProblemList`); and from then until a download ends well the list saved is what `keptProblemList()` hands out where no
   * young one is kept (`listStandingIn`, BACKLOG P2-451). In memory alone, as long as the crawler lives; a download that ends well clears
   * it, so that it says whether a download has failed since the last that ended well — a download cancelled after a failure leaves it set.
   */
  private listFailedAt?: number;
  private readonly listStore?: ProblemListStore;

  /**
   * `transport` sends every request to LeetCode (axios, unless a test injects a fake one).
   * `keepExamples` says whether the examples stay in a problem's description (the setting
   * `leetcode.keepExamples`, which `src/extension.ts` reads for it). It is asked at every fetch of a
   * problem, never here once, so that a changed setting applies at once. It must not throw.
   * `showHeader` says whether a problem carries its header, the lines `formatProblemContent` writes above its
   * description (the setting `leetcode.showHeader`). It is asked at every fetch as well, and must not throw.
   * `makeRunnable` says whether the starter code a problem carries is made runnable (the setting `leetcode.makeRunnable`).
   * It is asked at every fetch as well, and must not throw.
   * `cacheTtlMinutes` says for how many minutes a fetched problem is served from the cache (the setting
   * `leetcode.cacheTtlMinutes`; 0 serves none from it). It is asked each time a cached problem could be served, so that a
   * changed setting applies to the problems cached already, and must not throw.
   * `requestTimeoutSeconds` says after how many seconds a request LeetCode has not answered is given up as a `timeout` (the
   * setting `leetcode.requestTimeoutSeconds`, BACKLOG P1-14). It is asked at every request, and must not throw.
   * `random` picks the jitter of the wait before a failed request is sent again (BACKLOG P1-7): a number from 0 to 1.
   * `wait` is that wait: it resolves after the milliseconds it is given (a timer, unless a test gives its own). It is given the
   * signal of the problem list's download when the request is one of its pages: aborted, the wait is over before the time — the
   * timer cleared, and the promise rejected as axios is at a cancel —, and the caller reports the stop's reason.
   *
   * `listStore` keeps the problem list from one activation of the extension to the next; with none given, the
   * list lives in the crawler's memory for as long as the crawler does.
   */
  constructor({ transport = axiosTransport, keepExamples = examplesRemoved, showHeader = headerShown, makeRunnable = starterAsWritten, cacheTtlMinutes = () => DEFAULT_CACHE_TTL_MINUTES, requestTimeoutSeconds = () => DEFAULT_REQUEST_TIMEOUT_SECONDS, random = Math.random, wait = waitFor, listStore }: { transport?: Transport; keepExamples?: () => boolean; showHeader?: () => boolean; makeRunnable?: () => boolean; cacheTtlMinutes?: () => number; requestTimeoutSeconds?: () => number; random?: () => number; wait?: (ms: number, signal?: AbortSignal) => Promise<void>; listStore?: ProblemListStore } = {}) {
    this.transport = transport;
    this.random = random;
    this.wait = wait;
    this.requestTimeoutSeconds = requestTimeoutSeconds;
    this.keepExamples = keepExamples;
    this.showHeader = showHeader;
    this.makeRunnable = makeRunnable;
    this.cacheTtlMinutes = cacheTtlMinutes;
    this.listStore = listStore;
  }

  /**
   * Check if cache entry is still valid: younger than the minutes `leetcode.cacheTtlMinutes` sets at this call. One dated in
   * the future is not: the clock was put back after it was cached, as `isFresh` has it of the problem list (BACKLOG P2-92).
   */
  private isCacheValid<T>(entry: CacheEntry<T> | undefined): boolean {
    if (!entry) return false;
    const age = Date.now() - entry.timestamp;
    return age >= 0 && age < this.cacheTtlMinutes() * 60 * 1000;
  }

  /**
   * Clear all caches. The problem list is forgotten in memory alone (BACKLOG P0-10c): the store keeps it, and the
   * next call takes it from there while it is younger than a day — or, older, when LeetCode cannot be asked for a new one
   * (BACKLOG P2-48) — and, after a failed download, as the favourites' list (BACKLOG P2-451), the time of that failure not being
   * forgotten here. A list fetched again on purpose is `refreshProblemList()`.
   */
  public clearCache(): void {
    this.problemCache.clear();
    this.keptList = undefined;
  }

  /**
   * Send a GraphQL query and resolve with its `data` object. Rejects with a LeetCodeError for
   * every failure, so a failed request is never mistaken for a missing problem or an empty search.
   */
  private async request<T extends object>(query: string, variables: Record<string, unknown>, budget: RetryBudget = { retries: MAX_RETRIES }, stop?: Stop): Promise<T> {
    // With a `stop` (the problem list's, BACKLOG P2-98), neither the answer nor the wait before a retry is waited for once it
    // is stopped: the request rejects with the stop's reason, and nothing more is sent
    const until = <V>(promise: Promise<V>): Promise<V> => (stop === undefined ? promise : Promise.race([promise, stop.stopped]));
    // A failure that may pass is sent again (BACKLOG P1-7), while `budget` has retries left: each request has its own,
    // and the pages of the problem list share one, so that a LeetCode that fails does not get about 42 × 3 requests
    for (let retry = 0; ; retry++) {
      if (stop?.reason !== undefined) {
        throw stop.reason;
      }
      try {
        // The deadline is read at each try, so that a changed setting applies to the next one (BACKLOG P1-14)
        // The stop's signal aborts the request on its way at the stop (BACKLOG P2-320)
        return responseData<T>(await until(sendWithTimeout(this.transport, query, variables, this.requestTimeoutSeconds() * 1000, stop?.signal)));
      } catch (error) {
        // Stopped: the stop's reason, whatever the request failed with, and no retry
        if (stop?.reason !== undefined) {
          throw stop.reason;
        }
        const failure = transportError(error);
        const delay = budget.retries > 0 ? retryDelayMs(failure, retry, this.random, Date.now()) : undefined;
        if (delay === undefined) {
          throw failure;
        }
        budget.retries--;
        // The stop's signal ends the wait before the retry at the stop, its timer cleared (BACKLOG P2-365)
        await until(this.wait(delay, stop?.signal));
      }
    }
  }

  /**
   * Fetch problem details from LeetCode using problem number and name, in `language`. The examples stay in the
   * description when `keepExamples` says so at this call, and the problem carries its header when `showHeader` does
   * (BACKLOG P1-10b), and its starter code is made runnable when `makeRunnable` does (BACKLOG P1-5c); it is
   * cached under all three values and under the language. The problem carries its topics and its URL too
   * (BACKLOG P1-10a), and from here on it is the one `lastFetchedProblem()` hands out (BACKLOG P1-10c), a
   * fetch answered from the cache included.
   * @param problemNumber The problem number
   * @param problemName The problem name
   * @param titleSlug Optional: The exact titleSlug from LeetCode (more reliable than converting name)
   * @param language Optional: the language to fetch the problem in, the slug of a row of `LANGUAGES`
   *   (`src/text/languages.ts`; BACKLOG P1-1c) — LeetCode's `langSlug`, the name of the starter picked. Python3 when
   *   none is given. It is the problem's `language`: that of its starter and of the comments of its description —
   *   unless LeetCode has no starter in it and exactly one in a language that shares its file, which is written instead
   *   (BACKLOG P2-60, `languageToWrite`: Pandas for Python3, a SQL dialect for MySQL; never from a language only the
   *   setting names). The cache holds the problem under the language asked for.
   *   A Python starter alone (Python3's, Pandas') has its class definitions uncommented and is made runnable; another
   *   language's stands as LeetCode sent it.
   * @throws LeetCodeError For every failure: not-found, paid-only, no-snippet, unsupported-language, or a failed
   *   request (network, timeout, rate-limited, blocked, graphql)
   */
  async fetchProblem(problemNumber: number, problemName: string, titleSlug?: string, language: string = PYTHON.slug): Promise<LeetCodeProblem> {
    // Use provided titleSlug if available, otherwise convert problem name to slug format
    let problemSlug: string;
    if (titleSlug) {
      problemSlug = titleSlug;
    } else {
      problemSlug = this.nameToSlug(problemName);
    }

    // The row of the language asked for. One the table does not hold is refused here, before anything else is read or asked:
    // LeetCode would answer a starter that `formatProblemContent` wrote in Python3's comments
    const row = languageBySlug(language);
    if (row === undefined) {
      throw unsupportedLanguageError(language);
    }

    // Read at every fetch, and part of the cache key, by its prefix: a problem cached under another value is
    // not served
    const keepExamples = this.keepExamples();
    const showHeader = this.showHeader();
    const makeRunnable = this.makeRunnable();

    // Check cache first
    const cacheKey = `${keepExamples ? 'examples' : 'problem'}:${showHeader ? 'header' : 'no-header'}:${makeRunnable ? 'runnable' : 'starter'}:${language}:${problemSlug}`;
    const cachedProblem = this.problemCache.get(cacheKey);
    if (this.isCacheValid(cachedProblem)) {
      this.lastFetched = cachedProblem!.data;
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

    // Find the starter code of the language asked for: the snippet LeetCode names by its slug (BACKLOG P1-1c)
    const snippets = codeSnippets ?? [];
    let starter = snippets.find(snippet => snippet.langSlug === language);

    // None in the language asked for: when exactly one language that shares its file has one — Pandas for Python3, a SQL dialect for
    // MySQL —, the problem is written in that one instead, and the file holds it (BACKLOG P2-60, `languageToWrite`); the starter of no
    // other language is. `row` when LeetCode has none to give: then the language asked for is reported, as before
    const written = starter === undefined ? languageToWrite(row, snippets.map(snippet => snippet.langSlug)) ?? row : row;
    if (starter === undefined && written.slug !== language) {
      starter = snippets.find(snippet => snippet.langSlug === written.slug);
    }

    if (!starter) {
      throw noSnippetError(question.title, question.questionId, row, snippets);
    }

    // LeetCode's topics for the problem: read now that the problem can be inserted, and before anything is cached
    const topics = topicNames(question.topicTags, problemName, problemNumber);

    // Clean HTML content and convert to plain text/markdown
    const description = htmlToText(content, { keepExamples });

    // Uncomment class definitions (TreeNode, ListNode, etc.): LeetCode ships them as comments in a Python starter alone
    const python = isPython(written);
    const processedCode = python ? uncommentClassDefinitions(starter.code) : starter.code;

    const result: LeetCodeProblem = {
      title: question.title,
      description: description,
      difficulty: question.difficulty,
      // Made runnable when the setting says so at this fetch and the starter is Python's; as it was otherwise
      codeSnippet: makeRunnable && python ? runnableStarter(content, processedCode) : processedCode,
      problemNumber: parseInt(question.questionId) || problemNumber,
      topics: topics,
      url: problemUrl(problemSlug),
      showHeader: showHeader,
      // The language the problem is written in, whose row's comments the description follows (formatProblemContent): the one asked
      // for, or the one of its file that LeetCode offers (BACKLOG P2-60); and the one asked for, said beside it (BACKLOG P2-301)
      language: written.slug,
      askedLanguage: language,
      // Both ways of `leetcode.keepExamples` from this one answer: what an earlier fetch with the other may have written (BACKLOG P2-293)
      descriptions: keepExamples ? [description, htmlToText(content, { keepExamples: false })] : [htmlToText(content, { keepExamples: true }), description],
    };

    // Store in cache
    this.problemCache.set(cacheKey, { data: result, timestamp: Date.now() });
    this.lastFetched = result;

    return result;
  }

  /**
   * The problem `fetchProblem` last resolved with — a fetch the cache answered included —, or undefined until one did
   * (BACKLOG P1-10c): the URL of a problem, for a command that runs when no fetch is at hand. A fetch that rejects
   * leaves it as it was. It is no answer kept to be served again, so `clearCache()` forgets it not; it lives as long
   * as the crawler does.
   */
  public lastFetchedProblem(): LeetCodeProblem | undefined {
    return this.lastFetched;
  }

  /**
   * Fetch today's daily coding challenge: the problem LeetCode features today, fetched and built like one
   * the user picked. Two requests — which problem it is, then that problem — so a failure of either is
   * reported like a failed fetch.
   * @param language Optional: the language to fetch the challenge in, as `fetchProblem` takes it (BACKLOG P1-1c). Python3
   *   when none is given; a language the table does not hold is refused before the lookup
   * @throws LeetCodeError For every failure: unsupported-language (before anything is asked), a failed request
   *   (network, timeout, rate-limited, blocked, graphql), an answer without today's challenge or in another
   *   shape (blocked), and then whatever `fetchProblem` reports (not-found, paid-only, no-snippet, …)
   */
  async fetchDailyProblem(language: string = PYTHON.slug): Promise<LeetCodeProblem> {
    // Refused as `fetchProblem` refuses it, but before the lookup: LeetCode is not asked which problem it is either
    if (languageBySlug(language) === undefined) {
      throw unsupportedLanguageError(language);
    }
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
    return this.fetchProblem(parseInt(questionId) || 0, title, titleSlug, language);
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
   * Search for LeetCode problems by query: a number ("8", "841."), a title ("Two Sum") or "number. title" ("1. Two Sum").
   * Every form is answered from the problem list that `fetchProblemList` keeps for a day (BACKLOG P0-10c), searched in memory
   * by `searchProblemList` (`src/search/local.ts`; P0-10d, P0-10e): at most `limit` problems, lowest number first, each with its
   * `paidOnly` — for a number, those whose id starts with it; for a title, those whose title holds every word of the text, in the
   * order typed and whatever the case (BACKLOG P2-56).
   * So a search makes no request of its own and keeps no results: another one runs over the same list. The matches whose slug is
   * among `first` (the favourites, BACKLOG P2-120) come first, before the limit. When the list cannot be fetched, the search
   * rejects with that LeetCodeError — unless a list fetched before is kept, however old: then the search runs over that one
   * (BACKLOG P2-48; `fetchProblemList`), and for a minute after that failure every search runs over it at once, with no
   * download started (BACKLOG P2-450).
   * @throws LeetCodeError For every failure (network, timeout, rate-limited, blocked, graphql): a failed
   *   search rejects instead of resolving without matches, and nothing is kept — with the error of the list that
   *   could not be fetched, unless a list fetched before is kept, which is served then (BACKLOG P2-48)
   */
  async searchProblems(query: string, limit: number = 10, first?: ReadonlySet<string>): Promise<ListedProblem[]> {
    // The list through `fetchProblemList()`, whose entries are copies: `searchProblemList` hands out the entries it is given,
    // and what a caller changes must not reach a list kept for a day
    return searchProblemList(await this.fetchProblemList(), query, limit, first);
  }

  /**
   * Every problem LeetCode lists, in LeetCode's order, each problem with its `paidOnly` (BACKLOG P0-10b).
   *
   * A list fetched less than 24 hours ago is served without a request, from memory or from the store, which keeps
   * it from one activation to the next (P0-10c) — the store's when it was fetched later than the one in memory, as
   * another window's refresh is (BACKLOG P2-57). None, an older one or one of another shape is fetched again and
   * stored, and calls made while that fetch is on its way share it, its failure included. Nothing of a failed fetch
   * is kept but the time it failed, which holds the searches after it back for a minute (BACKLOG P2-450). When the
   * fetch fails and a list fetched before is kept — in memory or in the store, however old —, the call resolves with
   * that one instead, and the next call fetches again (BACKLOG P2-48, a human's decision of 2026-11-30) — unless it
   * comes within `LIST_RETRY_PAUSE_MS` of the failure, a minute: then no download starts, and the saved list answers
   * at once (BACKLOG P2-450, a human's decision of 2026-12-04). With none kept it rejects, at each call, and
   * `refreshProblemList()` rejects as before. Each call resolves with a list of its own: changing it changes nothing
   * the crawler keeps. `clearCache()` forgets the list in memory alone.
   *
   * The list is whole or there is none: an empty one is refused like one LeetCode did not return, no page comes back
   * empty, short of what `total` leaves it, or at or past its own `total` (BACKLOG P2-446), and a `total` above
   * `PROBLEM_LIST_MAX` is refused at the first page. A fetched list is kept for a day, and one that silently lacked
   * problems would hide them for that long.
   * @throws LeetCodeError For every failure: a failed request (network, timeout, rate-limited, blocked, graphql), an
   *   answer without a list, with an empty one or in another shape, and one that lists fewer problems than it counts
   *   (blocked) — unless a list fetched before is kept, which is served then (BACKLOG P2-48)
   */
  async fetchProblemList(): Promise<ListedProblem[]> {
    return (await this.currentProblemList()).map(problem => ({ ...problem }));
  }

  /**
   * Asks LeetCode for the problem list again and keeps what came, whatever the crawler keeps in memory and the store
   * hold (BACKLOG P0-10f): for "LeetCode: Refresh Problem List" (`src/refreshList.ts`), run for a list that may lack
   * a problem published since it was fetched. From here on every search runs over the list it resolved with, each
   * call a list of its own.
   *
   * A fetch that is on its way is shared, not started over: it asks LeetCode for the list again already, whatever
   * the store said — and so are calls made while one is on its way. When the fetch fails nothing is kept: the list
   * kept so far stays where it was, in memory and in the store, as young as it was.
   *
   * `cancellation` cancels this call (BACKLOG P2-98): it rejects at once with a `cancelled` LeetCodeError, which is no failure
   * to report. The download itself stops — no page and no retry is asked for any more, and nothing of it is kept — unless
   * another call still waits for it; a call made after it starts a download of its own.
   *
   * Run on purpose, it asks LeetCode whenever it is run: the pause after a failed download (BACKLOG P2-450) holds back searches
   * alone, and this command is the user's way to make the extension try. Its failure starts that pause for the searches after it,
   * and with a list saved makes that the favourites' until a download ends well (BACKLOG P2-451), before any search ran.
   * @throws LeetCodeError For every failure, those of `fetchProblemList` when it fetches: a failed request (network,
   *   timeout, rate-limited, blocked, graphql), an answer without the list, with an empty one or in another shape,
   *   and one that lists fewer problems than it counts (blocked); `cancelled` once `cancellation` is
   */
  async refreshProblemList(cancellation?: ListCancellation): Promise<ListedProblem[]> {
    return (await this.downloadedProblemList(cancellation)).map(problem => ({ ...problem }));
  }

  /**
   * The problem list the crawler keeps when LeetCode answered it less than a day ago — from memory, or from the store when
   * its list was fetched later (`keptListToServe`, BACKLOG P2-57) —; and, with none that young, the list saved since a download
   * of it failed, until one ends well (`listStandingIn`, BACKLOG P2-451): what a search is served in LeetCode's place then
   * (BACKLOG P2-48), however old. `undefined` when it keeps neither: none was saved, or the last is older than a day and no
   * download has failed since the last that ended well. LeetCode is asked for nothing, and no download starts or is waited for:
   * the list of "LeetCode: Fetch Problem" shows its favourites with the titles and the difficulties this list holds for them
   * before anything is typed (BACKLOG P2-122), where a download would not be waited for — by the list kept from before too,
   * offline. A download on its way changes none of that: the list kept so far is answered while one is on its way — through a
   * refresh too —, and `undefined` while one is, when nothing is kept. `keepsProblemList()` is another word: false for the list
   * saved, which says that a search waits for LeetCode (BACKLOG P2-49). Each call answers with a list of its own: changing it
   * changes nothing the crawler keeps.
   */
  keptProblemList(): ListedProblem[] | undefined {
    return (this.keptListToServe() ?? this.listStandingIn())?.problems.map(problem => ({ ...problem }));
  }

  /**
   * Whether the crawler keeps a problem list LeetCode answered less than a day ago: the list `keptProblemList()` hands out
   * while one is, asked here without copying it. A search answers from a kept list at once; with none kept, `searchProblems` downloads
   * the list first, as the first search of a day does — unless a failed download's pause is on and a list is saved (BACKLOG
   * P2-450): this reads false then, and the search answers from that list at once all the same. So the list of "LeetCode:
   * Fetch Problem" asks this as a search is asked, and says that it waits for the download while this is false (BACKLOG
   * P2-49). False while nothing is kept, a download on its way or not; true while a list fetched less than a day ago is kept,
   * from memory or from the store (`keptListToServe`), a refresh on its way or not. False for the list saved that
   * `keptProblemList()` hands out after a failed download, within the pause and past it (BACKLOG P2-451): that list serves the
   * favourites, and a search waits for LeetCode again past the pause. LeetCode is asked for nothing, and no download starts.
   */
  keepsProblemList(): boolean {
    return this.keptListToServe() !== undefined;
  }

  /**
   * The kept problem list itself, for `fetchProblemList` alone to copy: the one fetched less than a day ago — from
   * memory, or from the store —, else the one every call fetches until it has arrived. When that fetch fails and a list
   * fetched before is kept, however old, that one is served instead (BACKLOG P2-48, a human's decision of 2026-11-30):
   * nothing of the failure is kept but the time it failed, and the next call fetches again — from `LIST_RETRY_PAUSE_MS`
   * after it on. Before that, with a list saved, the search is answered from it at once and no download starts (BACKLOG
   * P2-450, a human's decision of 2026-12-04). With no list kept, the failure is the call's, at each call: the pause is for a
   * search that has a list to answer from.
   *
   * LeetCode's failures alone are answered so: a rejection that is no `LeetCodeError` is a defect of the crawler's own —
   * only an injected transport or wait can make one —, and is thrown on as it was, for a saved list must not hide it. A
   * `cancelled` error cannot reach here: this call waits for no token, and a download is cancelled by its last waiter alone.
   */
  private async currentProblemList(): Promise<ListedProblem[]> {
    const kept = this.keptListToServe();
    if (kept !== undefined) {
      return kept.problems;
    }
    // Within the pause after a failed download, the list saved answers at once and no download starts (BACKLOG P2-450)
    if (this.listDownloadHeld()) {
      const saved = this.savedList();
      if (saved !== undefined) {
        return saved.problems;
      }
    }
    // Nothing younger than a day: the list as a fetch downloads it now
    try {
      return await this.downloadedProblemList();
    } catch (error) {
      if (!(error instanceof LeetCodeError)) {
        throw error;
      }
      const saved = this.savedList();
      if (saved === undefined) {
        throw error;
      }
      return saved.problems;
    }
  }

  /**
   * The list as a fetch downloads it now: one fetch for every call until it has arrived, and for its failure too. The
   * download is given `PROBLEM_LIST_DEADLINE_MS` in all (BACKLOG P2-98): past it, every call waiting for it rejects with a
   * `timeout`, and nothing more is asked. A call cancelled through `cancellation` stops waiting at once; the last call to
   * stop waiting stops the download too, which a later call then does not share.
   */
  private downloadedProblemList(cancellation?: ListCancellation): Promise<ListedProblem[]> {
    if (cancellation?.isCancellationRequested) {
      return Promise.reject(new LeetCodeError('cancelled', LIST_CANCELLED));
    }
    if (this.listFetch === undefined) {
      const { stop, fire } = stopper();
      const deadline = setTimeout(() => fire(new LeetCodeError('timeout', LIST_TIMED_OUT)), PROBLEM_LIST_DEADLINE_MS);
      const download: ListDownload = {
        waiters: 0,
        cancel: () => fire(new LeetCodeError('cancelled', LIST_CANCELLED)),
        // Noted before any call waiting for the download is told, so that a search asked right after it is answered from the list saved
        promise: this.fetchAndKeepProblemList(stop)
          .catch((error: unknown) => {
            this.noteListFailure(error);
            throw error;
          })
          .finally(() => {
            clearTimeout(deadline);
            // A download stopped by its last caller was let go of already: the one a later call started is not this one
            if (this.listFetch === download) {
              this.listFetch = undefined;
            }
          }),
      };
      this.listFetch = download;
    }
    return this.waitForDownload(this.listFetch, cancellation);
  }

  /**
   * Notes a failed download of the problem list, for the pause before the next one a search starts (BACKLOG P2-450): LeetCode's failures
   * alone, dated as of now. A download that was cancelled is no failure of LeetCode's, and a rejection that is no LeetCodeError is a defect
   * of the crawler's own (BACKLOG P2-48), which a saved list must not hide by waiting either.
   */
  private noteListFailure(error: unknown): void {
    if (error instanceof LeetCodeError && error.kind !== 'cancelled') {
      this.listFailedAt = Date.now();
    }
  }

  /**
   * Whether no download of the problem list is to start for a search now: less than `LIST_RETRY_PAUSE_MS` since the last one failed (BACKLOG
   * P2-450). False while none failed, and from the moment the pause is over. False too when the failure is dated in the future — the clock
   * was put back since —, as a list dated in the future is no young one (`isFresh`): the pause ends with the clock, and does not last
   * until the clock has caught up with the failure.
   */
  private listDownloadHeld(): boolean {
    if (this.listFailedAt === undefined) {
      return false;
    }
    const since = Date.now() - this.listFailedAt;
    return since >= 0 && since < LIST_RETRY_PAUSE_MS;
  }

  /** What `download` settles with, for one call — or the `cancelled` error as soon as `cancellation` is (BACKLOG P2-98). */
  private waitForDownload(download: ListDownload, cancellation?: ListCancellation): Promise<ListedProblem[]> {
    download.waiters++;
    return new Promise<ListedProblem[]>((resolve, reject) => {
      let waiting = true;
      // Assigned before any listener can run: a token cancelled already was refused before the download was joined
      // eslint-disable-next-line prefer-const
      let subscription: { dispose(): unknown } | undefined;
      const leave = (): boolean => {
        if (!waiting) {
          return false;
        }
        waiting = false;
        download.waiters--;
        subscription?.dispose();
        return true;
      };
      subscription = cancellation?.onCancellationRequested(() => {
        if (!leave()) {
          return;
        }
        if (download.waiters === 0) {
          // No call waits for it any more: it is stopped, and let go of at once, so that the next call starts a download of its own
          download.cancel();
          if (this.listFetch === download) {
            this.listFetch = undefined;
          }
        }
        reject(new LeetCodeError('cancelled', LIST_CANCELLED));
      });
      download.promise.then(
        (problems) => { if (leave()) { resolve(problems); } },
        (error: unknown) => { if (leave()) { reject(error); } },
      );
    });
  }

  /**
   * The list served without a request, for `fetchProblemList` and `keptProblemList`: the one in memory when it was fetched
   * less than a day ago — unless the store holds one that LeetCode answered later, and that is as young (BACKLOG P2-57) —,
   * and `undefined` when neither does.
   *
   * The store is asked at every call, whether or not memory holds a list. Each VS Code window has a crawler of its own,
   * and `refreshProblemList()` renews the memory of the window that ran it and the store: a crawler that went on over its
   * own list without asking again searched over the list from before the refresh until that was a day old. A store's list
   * is taken for being the later one, never for being the store's: one fetched before the list in memory leaves that list
   * as it is — a store that could not be written after a refresh still holds the list from before it —, and so does one
   * dated in the future or of another shape.
   */
  private keptListToServe(): StoredProblemList | undefined {
    return this.listTakenFrom(isFresh);
  }

  /**
   * The list saved, for a search to run over when LeetCode cannot be asked for a younger one (BACKLOG P2-48): the list in
   * memory or in the store, whichever LeetCode answered later, as `keptListToServe` takes it — and of any age. One older
   * than a day is saved, and one dated in the future, which a clock put back: it is the list LeetCode answered last.
   * `undefined` when neither holds one of the list's shape. It is served by `currentProblemList` once the fetch of a list
   * failed, and for `LIST_RETRY_PAUSE_MS` after that with no fetch tried (BACKLOG P2-450), and dated as it was: the call after
   * the pause fetches again. It is handed out by `keptProblemList()` from a failure on, for as long as one stands in
   * (`listStandingIn`, BACKLOG P2-451).
   */
  private savedList(): StoredProblemList | undefined {
    return this.listTakenFrom(() => true);
  }

  /**
   * The list a failed download of the problem list serves in LeetCode's place, for `keptProblemList()` (BACKLOG P2-451, a human's
   * decision of 2026-12-04): the list saved (`savedList`), of any age, from a failure of LeetCode's on — a search's download or a
   * refresh run on purpose, whichever failed last —, until a download ends well (`listFailedAt`). `undefined` while no download of LeetCode's
   * has failed since the last that ended well — none was made, or none but a cancelled one since —, and with no list saved: nothing stands
   * in then; a download cancelled after a failure is no answer of LeetCode's, and the list stands in as before. While a list LeetCode
   * answered less than a day ago is kept — another window's refresh, stored meanwhile (BACKLOG P2-57) —, that is the list handed out, the
   * young one read first (`keptProblemList`), and the favourites are shown by it.
   */
  private listStandingIn(): StoredProblemList | undefined {
    return this.listFailedAt === undefined ? undefined : this.savedList();
  }

  /**
   * The list in memory or in the store, whichever LeetCode answered later (BACKLOG P2-57), among those `take` says yes of,
   * by the time each was fetched: `isFresh` for the list served without a request, any age for the list saved. The list
   * taken from the store is kept in memory in place of the crawler's own.
   */
  private listTakenFrom(take: (fetchedAt: number) => boolean): StoredProblemList | undefined {
    const kept = this.keptList !== undefined && take(this.keptList.fetchedAt) ? this.keptList : undefined;
    const stored = this.storedList(take);
    if (stored === undefined || (kept !== undefined && stored.fetchedAt <= kept.fetchedAt)) {
      return kept;
    }
    this.keptList = stored;
    return stored;
  }

  /**
   * The store's list when `take` says yes of the time it was fetched, else `undefined`: no store, nothing stored, or a
   * value of another shape. It is kept in memory by `listTakenFrom` alone, when it is the list taken.
   */
  private storedList(take: (fetchedAt: number) => boolean): StoredProblemList | undefined {
    const stored: unknown = this.listStore?.get(PROBLEM_LIST_STORE_KEY);
    return isStoredList(stored) && take(stored.fetchedAt) ? stored : undefined;
  }

  /**
   * Asks LeetCode for the problem list and keeps what came: in memory, and in the store when the crawler has one.
   * Resolves with the list kept; nothing is kept when LeetCode fails to list it.
   */
  private async fetchAndKeepProblemList(stop: Stop): Promise<ListedProblem[]> {
    const problems = await this.downloadProblemList(stop);
    // Stopped once the last page had come: nothing of a stopped download is kept. Defensive: every stop rejects through the
    // request it falls in, and no timer runs between the last page and here
    if (stop.reason !== undefined) {
      throw stop.reason;
    }
    const fetched: StoredProblemList = { fetchedAt: Date.now(), problems };
    // LeetCode answered: from here no list stands in for its, whichever failed before (BACKLOG P2-451)
    this.listFailedAt = undefined;
    // Kept in memory first: a store that cannot keep the list is no failure of the fetch
    this.keptList = fetched;
    if (this.listStore !== undefined) {
      try {
        await this.listStore.update(PROBLEM_LIST_STORE_KEY, fetched);
      } catch {
        // In memory for as long as the crawler lives; the next activation asks LeetCode again
      }
    }
    return problems;
  }

  /**
   * The problem list query with no filters, one page of `PROBLEM_LIST_PAGE` after the other, until the answer's
   * `total` is reached. Resolves with the whole list; one that fails after its first page rejects and leaves nothing
   * behind. Once `stop` is stopped, no page is asked for any more (BACKLOG P2-98).
   */
  private async downloadProblemList(stop: Stop): Promise<ListedProblem[]> {
    const problems: ListedProblem[] = [];
    // One budget of retries for all the pages (BACKLOG P1-7): the list costs at most `MAX_RETRIES` requests more than its pages
    const budget: RetryBudget = { retries: MAX_RETRIES };
    for (let skip = 0; ; skip += PROBLEM_LIST_PAGE) {
      const data = await this.request<QuestionListData>(PROBLEM_LIST_QUERY, { categorySlug: '', limit: PROBLEM_LIST_PAGE, skip, filters: {} }, budget, stop);
      const { total, questions } = questionList(data);
      // Read here alone, and it is what ends the requests: a count of problems is a whole number, 0 or more
      if (!(typeof total === 'number' && Number.isInteger(total) && total >= 0)) {
        throw new LeetCodeError('blocked', UNEXPECTED_LIST_SHAPE);
      }
      // A count that is no true count: refused here, so that no more than 100 pages are ever asked for
      if (total > PROBLEM_LIST_MAX) {
        throw new LeetCodeError('blocked', `LeetCode says it lists ${total} problems, more than the ${PROBLEM_LIST_MAX} this version of the extension can read. The extension may need an update.`);
      }
      // Not LeetCode's list, which is never empty: it held about 4,100 problems on 2026-11-28. One fetched is kept
      // for a day, and an empty one would hide every problem for that long. Never captured
      if (total === 0) {
        throw new LeetCodeError('blocked', NO_PROBLEM_LIST);
      }
      // Whole or none: no page comes back empty, and each holds at least as many entries as `total` leaves it — 100,
      // but fewer on the last page. One that holds more is taken: LeetCode's list grew while it was being asked for.
      // A page that comes back short was never captured: LeetCode's came back full to the last on 2026-11-30 (BACKLOG P2-47). A last
      // page that holds more, and a `total` that changes between pages, were not captured either: the specs hold the rule
      // A page at or past its own `total` is refused first, whatever it holds (BACKLOG P2-446, a human's decision of 2026-12-04): where
      // `total` has shrunk to the `skip` in hand or below it, `total - skip` is 0 or negative and the check below refuses no page
      // that holds entries. LeetCode's page past the end is empty, as captured; one with entries there was never seen
      if (total <= skip || questions.length === 0 || questions.length < Math.min(PROBLEM_LIST_PAGE, total - skip)) {
        throw new LeetCodeError('blocked', UNEXPECTED_LIST_SHAPE);
      }
      for (const { frontendQuestionId, title, titleSlug, difficulty, paidOnly } of questions) {
        problems.push({ questionId: frontendQuestionId, title, titleSlug, difficulty, paidOnly });
      }
      if (skip + PROBLEM_LIST_PAGE >= total) {
        return problems;
      }
    }
  }

  /**
   * Fetch the hints of a problem from LeetCode, in a request of their own that asks for `hints` alone (BACKLOG P1-10e): a
   * hint is a spoiler, and a field LeetCode may not serve then fails this request alone. Resolves with LeetCode's hints, in
   * its order, each as text — LeetCode sends a hint as HTML, as it does the description (BACKLOG P2-73) —: an empty list for a
   * problem it lists no hints for. Nothing is kept: every call asks LeetCode, and the problem `lastFetchedProblem()` hands out is
   * left as it was.
   * @param titleSlug LeetCode's own slug of the problem
   * @throws LeetCodeError For every failure: a failed request (network, timeout, rate-limited, blocked, graphql), an
   *   answer without the problem (not-found), one whose `hints` is null (paid-only: LeetCode serves the hints of Premium-only
   *   problems to subscribers, and answers a problem without hints with an empty list) and one of another shape, `hints` not a
   *   list of strings (blocked)
   */
  async fetchHints(titleSlug: string): Promise<string[]> {
    const query = `
      query questionHints($titleSlug: String!) {
        question(titleSlug: $titleSlug) {
          hints
        }
      }
    `;

    const data = await this.request<HintsData>(query, { titleSlug });
    const question: unknown = data.question;
    if (question === null) {
      throw new LeetCodeError('not-found', `LeetCode has no problem "${titleSlug}". It may have been removed or renamed.`);
    }
    // Read as unknown: only `T` of the request says what the answer is. Reading on would crash, or show a hint that is not text
    const hints: unknown = typeof question === 'object' ? (question as { hints?: unknown }).hints : undefined;
    // Apart from the shape, and before it: a Premium-only problem's answer holds null here (`live-hints-meeting-rooms.json`), where
    // LeetCode answers a problem it lists no hints for with an empty list (`live-hints-add-two-numbers.json`; BACKLOG P2-73)
    if (hints === null) {
      // LeetCode serves the hints of Premium-only problems to subscribers only
      throw new LeetCodeError('paid-only', `"${titleSlug}" is a LeetCode Premium problem: its hints are only available to subscribers.`);
    }
    if (!Array.isArray(hints) || !hints.every(hint => typeof hint === 'string')) {
      throw new LeetCodeError('blocked', `LeetCode's answer about the hints of "${titleSlug}" has an unexpected shape — the extension may need an update.`);
    }
    // Each hint is HTML, and is handed over as text, as the description is. The examples are kept: a hint is no description, and
    // nothing of it is to be cut as a section of examples is — one that starts with "Example:" stays whole (BACKLOG P2-73)
    return hints.map(hint => htmlToText(hint, { keepExamples: true }));
  }

  /**
   * Fetch the examples of a problem from LeetCode, in a request of their own that asks for `content`, `exampleTestcases` and `metaData`
   * alone (BACKLOG P1-11b). The examples are LeetCode's to give when a command runs: by default the docstring holds none
   * (`leetcode.keepExamples` is off), and a file opened after a restart names its problem by its `URL:` line alone. They are not asked
   * for with the problem: every captured answer to the problem query, and every fixture written by hand, answers that query as it is, so
   * two fields more would make each an answer of an unexpected shape — and a field LeetCode does not serve fails this request alone, as
   * with the hints. Resolves with the description as text, its examples kept whatever `leetcode.keepExamples` says, LeetCode's test
   * cases — one text, an argument per line — as its lines, and `metaData` as LeetCode sent it. Nothing is kept: every call asks
   * LeetCode, and the problem `lastFetchedProblem()` hands out is left as it was. No command calls it before BACKLOG P1-11e.
   * @param titleSlug LeetCode's own slug of the problem
   * @throws LeetCodeError For every failure: a failed request (network, timeout, rate-limited, blocked, graphql), an answer without the
   *   problem (not-found), one whose `content` is null (paid-only: LeetCode serves the description of Premium-only problems to
   *   subscribers, and `exampleTestcases` and `metaData` are null with it) and one of another shape — `exampleTestcases` a list among
   *   them (blocked)
   */
  async fetchExamples(titleSlug: string): Promise<LeetCodeExamples> {
    const query = `
      query questionExamples($titleSlug: String!) {
        question(titleSlug: $titleSlug) {
          content
          exampleTestcases
          metaData
        }
      }
    `;

    const data = await this.request<ExamplesData>(query, { titleSlug });
    const question: unknown = data.question;
    if (question === null) {
      throw new LeetCodeError('not-found', `LeetCode has no problem "${titleSlug}". It may have been removed or renamed.`);
    }
    // Read as unknown: only `T` of the request says what the answer is. Reading on would crash, or hand a runner a test case that is not text
    const fields: Record<string, unknown> = typeof question === 'object' ? question as Record<string, unknown> : {};
    const { content, exampleTestcases, metaData } = fields;
    // Before the other two fields are read, and apart from them: for a Premium-only problem they are null too (`live-examples-meeting-rooms.json`),
    // and no shape of theirs decides the kind of this error
    if (content === null) {
      // LeetCode serves the description of Premium-only problems to subscribers only, its examples with it
      throw new LeetCodeError('paid-only', `"${titleSlug}" is a LeetCode Premium problem: its examples are only available to subscribers.`);
    }
    // `exampleTestcases` is one text (P2-95): a list is no answer captured, and is refused as any other shape
    if (typeof content !== 'string' || typeof exampleTestcases !== 'string' || typeof metaData !== 'string') {
      throw new LeetCodeError('blocked', `LeetCode's answer about the examples of "${titleSlug}" has an unexpected shape — the extension may need an update.`);
    }
    // An empty text is no line: no test case at all, which `exampleCases` refuses by a reason of its own
    const testcases = exampleTestcases === '' ? [] : exampleTestcases.split('\n');
    return { description: htmlToText(content, { keepExamples: true }), testcases, metaData };
  }
}

