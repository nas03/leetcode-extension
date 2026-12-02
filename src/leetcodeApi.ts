import axios from 'axios';

/** LeetCode's public GraphQL endpoint: every request is one unauthenticated JSON POST. */
export const GRAPHQL_URL = 'https://leetcode.com/graphql/';

/**
 * What the caller asks of one request: `timeoutMs`, the milliseconds after which it is given up (BACKLOG P1-14), and `signal`,
 * aborted when the caller gives it up — at the deadline, by `sendWithTimeout` (BACKLOG P2-97).
 */
export interface TransportOptions {
	timeoutMs?: number;
	signal?: AbortSignal;
}

/**
 * Sends one GraphQL request and resolves with the parsed response body; rejects when the
 * request fails. `transportError` and `responseData` turn both into typed errors.
 *
 * The body is JSON by contract (BACKLOG P2-74): what `JSON.parse` makes of LeetCode's text, or that text when it is none. So it has no
 * accessor and no hole in a list, and the crawler reads its fields past `request` with no guard — a body otherwise is an injected transport's
 * alone to give, and can make a read reject with a plain `Error`, or a list come back with a hole. `responseData` refuses a body that is no
 * response with data. The default transport keeps to the contract by the defaults of axios, which `src/test/unit/transportBody.test.ts`
 * holds it to.
 */
export type Transport = (query: string, variables: Record<string, unknown>, options?: TransportOptions) => Promise<unknown>;

/**
 * What axios rejects with at a cancel, by its message and its code: an `Error` "canceled" whose `code` is `ERR_CANCELED` — axios's own is a
 * `CanceledError`, named so and carrying `__CANCEL__`, read by nothing here. The rejection of a request its caller gives up —
 * `sendWithTimeout`, once the caller's `signal` is aborted (BACKLOG P2-320), and the crawler's wait before a retry, ended by the problem
 * list's stop (BACKLOG P2-365) —, built here for both (BACKLOG P2-384): a new error at every call; the caller, which gave the request up,
 * reports its own reason in its place.
 */
export function cancelledError(): Error & { code: string } {
	return Object.assign(new Error('canceled'), { code: 'ERR_CANCELED' });
}

/**
 * The default transport. With `timeoutMs`, axios gives the request up after that long (`ECONNABORTED`); with `signal`, as soon
 * as the signal is aborted (BACKLOG P2-97).
 */
export const axiosTransport: Transport = async (query, variables, options) => {
	const response = await axios.post(GRAPHQL_URL, { query, variables }, {
		headers: {
			'Content-Type': 'application/json',
			'User-Agent': 'Mozilla/5.0'
		},
		...(options?.timeoutMs === undefined ? {} : { timeout: options.timeoutMs }),
		...(options?.signal === undefined ? {} : { signal: options.signal })
	});
	return response.data;
};

/**
 * Sends one request through `transport` with a deadline of `timeoutMs` (BACKLOG P1-14). The transport is told the deadline
 * (axios gives the request up at it); a transport that has not settled by then — one that ignores it — is given up all the
 * same: the request rejects with what axios rejects with at its own timeout, `ECONNABORTED` "timeout of Nms exceeded",
 * which `transportError` reports as `timeout`. The timer is cleared as soon as the transport settles. At the deadline the
 * transport's `signal` is aborted too, so that the request given up does not go on in the background; the request rejects
 * with the deadline all the same, whatever the transport rejects with once aborted (BACKLOG P2-97).
 *
 * `signal` is the caller's (BACKLOG P2-320: the problem list's download, stopped by its cap or by Cancel): once it is aborted, the
 * transport's signal is aborted at once and the deadline's timer cleared, and the request rejects with what axios rejects with
 * at a cancel, `ERR_CANCELED` "canceled" — the caller, which gave it up, reports its own reason. With `signal` aborted already,
 * nothing is sent.
 */
export function sendWithTimeout(transport: Transport, query: string, variables: Record<string, unknown>, timeoutMs: number, signal?: AbortSignal): Promise<unknown> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const abort = new AbortController();
	let giveUp = (): void => undefined;
	const deadline = new Promise<never>((_, reject) => {
		timer = setTimeout(() => {
			reject(Object.assign(new Error(`timeout of ${timeoutMs}ms exceeded`), { code: 'ECONNABORTED' }));
			abort.abort();
		}, timeoutMs);
		giveUp = () => {
			reject(cancelledError());
			abort.abort();
		};
	});
	if (signal?.aborted) {
		giveUp();
		return deadline.finally(() => clearTimeout(timer));
	}
	signal?.addEventListener('abort', giveUp, { once: true });
	// A transport that throws instead of returning a promise rejects too, as an async call would
	const sent = (async () => transport(query, variables, { timeoutMs, signal: abort.signal }))();
	return Promise.race([sent, deadline]).finally(() => {
		clearTimeout(timer);
		signal?.removeEventListener('abort', giveUp);
	});
}

/** What went wrong, so callers can branch without matching on message text. */
export type LeetCodeErrorKind =
	| 'not-found'     // LeetCode has no problem with that slug
	| 'paid-only'     // the description is only served to Premium subscribers
	| 'no-snippet'    // the problem has no starter code in the language asked for
	| 'unsupported-language' // a language this extension does not support was asked for: LeetCode is not asked
	| 'network'       // the request could not reach LeetCode
	| 'timeout'       // LeetCode did not answer in time
	| 'rate-limited'  // HTTP 429
	| 'blocked'       // LeetCode answered, but without usable data (an HTTP error, an HTML page) or in an unexpected shape
	| 'graphql'       // LeetCode rejected the query (GraphQL `errors`)
	| 'cancelled';    // the caller cancelled the request (the problem list's download, BACKLOG P2-98): no failure to report

/** The typed error every failure is reported as. `cause` keeps the underlying error. */
export class LeetCodeError extends Error {
	constructor(readonly kind: LeetCodeErrorKind, message: string, options?: { cause?: unknown }) {
		super(message, options);
		this.name = 'LeetCodeError';
	}
}

/** A starter-code template LeetCode offers for a problem. */
export interface CodeSnippet {
	lang: string;
	langSlug: string;
	code: string;
}

/** A topic LeetCode files a problem under. The extension asks for the topic's name alone. */
export interface TopicTag {
	name: string;
}

/**
 * `data` of the `question(titleSlug:)` query. `content` and `codeSnippets` are null for Premium-only problems.
 * `topicTags` is a list or null (BACKLOG P1-10a: no capture of this query's answer holds the field; P2-46).
 */
export interface QuestionData {
	question: {
		questionId: string;
		title: string;
		content: string | null;
		difficulty: string;
		codeSnippets: CodeSnippet[] | null;
		topicTags: TopicTag[] | null;
	} | null;
}

/** One problem as the problem-list query returns it: the fields the extension reads, `paidOnly` being `isPaidOnly` under the name the extension gives it. */
export interface QuestionListEntry {
	frontendQuestionId: string;
	title: string;
	titleSlug: string;
	difficulty: string;
	paidOnly: boolean;
}

/**
 * `data` of the `problemsetQuestionList` query, which the crawler sends with no filters for pages of the whole list —
 * the search runs over that list in memory. `problemsetQuestionList` is null when LeetCode answers without a list
 * (never seen in the 2026-11-28 captures); the crawler reports it as an error rather than as a list without problems.
 */
export interface QuestionListData {
	problemsetQuestionList: {
		total: number;
		questions: QuestionListEntry[];
	} | null;
}

/**
 * `data` of the `activeDailyCodingChallengeQuestion` query, which names today's daily coding challenge.
 * No capture of a successful answer is under `src/test/`: the fields are those the crawler's query asks
 * for. The challenge is null when LeetCode answers without one; the crawler reports that as an error
 * rather than as nothing to insert. The question has `questionId` but no `frontendQuestionId`: LeetCode
 * refuses a query that asks for it (HTTP 400, captured in `responses/r10-daily.json`).
 */
export interface DailyChallengeData {
	activeDailyCodingChallengeQuestion: {
		question: {
			questionId: string;
			title: string;
			titleSlug: string;
		};
	} | null;
}

/**
 * `data` of the `questionHints` query, which asks a question for its `hints` alone (the crawler's `fetchHints`, BACKLOG P1-10e).
 * As captured (`src/test/unit/responses/live-hints-*.json`, 2026-11-30): `hints` is a list of strings that are HTML — Two Sum's
 * second hint holds `<code>` tags —, an empty list for a problem LeetCode lists no hints for (`add-two-numbers`,
 * `combine-two-tables`), and null for a Premium-only problem (`meeting-rooms`), which the crawler reports as `paid-only` (P2-73).
 * `question` is null when LeetCode has no such problem, as with the problem query.
 */
export interface HintsData {
	question: {
		hints: string[] | null;
	} | null;
}

/**
 * `data` of the `questionExamples` query, which asks a question for the fields of its examples alone (the crawler's `fetchExamples`,
 * BACKLOG P1-11b). As captured (`src/test/unit/responses/live-examples-*.json`, 2026-11-30): `exampleTestcases` is one string, the
 * value of one argument on each line, those of an example following the last's (`"[2,7,11,15]\n9\n[3,2,4]\n6\n[3,3]\n6"`, Two Sum), and
 * `metaData` a string, the text of a JSON object, its line endings CRLF in some answers. For a Premium-only problem all three are null
 * (`meeting-rooms`). What a problem without examples comes back with is not captured. `question` is null when LeetCode has no such
 * problem, as with the others.
 */
export interface ExamplesData {
	question: {
		content: string | null;
		exampleTestcases: string | null;
		metaData: string | null;
	} | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

// Advice that claims nothing about the cause: no capture shows that these answers go away by waiting (BACKLOG P2-8)
const TRY_LATER = 'Try again later.';
const UPDATE_HINT = 'Try again later; if it keeps happening, the extension may need an update.';

/**
 * A `graphql` error when the body carries GraphQL `errors`, else undefined. LeetCode reports
 * invalid queries as HTTP 400 with such a body, so the status is not always known.
 */
function graphqlError(body: unknown, status?: number, cause?: unknown): LeetCodeError | undefined {
	const errors = isRecord(body) ? body.errors : undefined;
	if (!Array.isArray(errors) || errors.length === 0) {
		return undefined;
	}
	const messages = errors.map((error: unknown) => (isRecord(error) && typeof error.message === 'string' ? error.message : String(error)));
	const http = status === undefined ? '' : ` (HTTP ${status})`;
	return new LeetCodeError('graphql', `LeetCode rejected the query${http} — the extension may need an update. LeetCode said: ${messages.join(' ')}`, { cause });
}

/**
 * The `data` object of a GraphQL response body. Throws a LeetCodeError when the body carries
 * `errors`, or is not a response with data (an HTML page or an empty body is a string, …).
 * Only "it is an object" is checked: `T` documents the query's shape, so read fields that may
 * be missing defensively.
 */
export function responseData<T extends object>(body: unknown): T {
	const error = graphqlError(body);
	if (error) {
		throw error;
	}
	if (!isRecord(body) || !isRecord(body.data)) {
		throw new LeetCodeError('blocked', `LeetCode did not return data, but an error page or an empty body. ${TRY_LATER}`);
	}
	return body.data as T;
}

/** The error for a request that failed without an HTTP error to classify it: LeetCode could not be reached. */
function networkError(error: unknown, detail: string): LeetCodeError {
	return new LeetCodeError('network', `Could not reach LeetCode (${detail || 'unknown error'}). Check your internet connection, then try again.`, { cause: error });
}

/**
 * The classification of a rejection, read from whatever of it can be read. Throws only when the
 * rejection itself cannot be read; `transportError` reports that as an error too.
 */
function classifyRejection(error: unknown): LeetCodeError {
	if (error instanceof LeetCodeError) {
		return error;
	}
	const response = isRecord(error) && isRecord(error.response) ? error.response : undefined;
	if (response) {
		// axios reports a finite number; anything else (an injected transport) counts as no status
		const status = typeof response.status === 'number' && Number.isFinite(response.status) ? response.status : undefined;
		if (status === 429) {
			return new LeetCodeError('rate-limited', 'LeetCode is rate-limiting requests (HTTP 429). Wait a minute, then try again.', { cause: error });
		}
		if (status === 408) {
			return new LeetCodeError('timeout', 'LeetCode did not answer in time (HTTP 408). Try again.', { cause: error });
		}
		const http = status === undefined ? '' : ` (HTTP ${status})`;
		// A 2xx answer is not a refusal: LeetCode answered, but the transport did not deliver the answer
		// (unreachable with axios, which resolves on 2xx)
		if (status !== undefined && status >= 200 && status < 300) {
			return graphqlError(response.data, status, error)
				?? new LeetCodeError('blocked', `LeetCode answered the request${http}, but its answer could not be read. Try again.`, { cause: error });
		}
		// A server error is an outage, not an answer about the query — whatever its body says
		const outage = status !== undefined && status >= 500;
		// A page or an empty body is not an answer from LeetCode's API: the captured 499 page is what its
		// website sends for a request it does not accept (a malformed query), so it gets the hint of an update
		const advice = isRecord(response.data) ? TRY_LATER : UPDATE_HINT;
		return (outage ? undefined : graphqlError(response.data, status, error))
			?? new LeetCodeError('blocked', outage
				? `LeetCode had a server error${http}. Try again in a few minutes.`
				: `LeetCode refused the request${http} and returned no data. ${advice}`, { cause: error });
	}
	const code = isRecord(error) ? error.code : undefined;
	if (code === 'ECONNABORTED' || code === 'ETIMEDOUT') {
		return new LeetCodeError('timeout', 'LeetCode did not answer in time. Try again.', { cause: error });
	}
	// Keep the detail of what was thrown: the message of an Error, or a string as it is
	const detail = typeof error === 'string' ? error : error instanceof Error ? error.message : '';
	// A detail that is not a string (a Symbol) cannot be put into a message
	return networkError(error, typeof detail === 'string' ? detail : '');
}

/**
 * Turns whatever a transport rejected with into a LeetCodeError. A LeetCodeError is kept as it
 * is; an HTTP error (axios shape: `response.status`, `response.data`) is classified by its
 * status and body; anything else means LeetCode could not be reached. Never throws itself, so a
 * caller's `catch` always ends up with a LeetCodeError.
 */
export function transportError(error: unknown): LeetCodeError {
	try {
		return classifyRejection(error);
	} catch {
		// A rejection that cannot even be read (an object whose getter throws) is reported like one without a detail. So is one whose
		// `response` is a record and a later read of it throws, although LeetCode may have answered then: it stays `network`, the
		// rejection kept as `cause` (BACKLOG P2-9, a human's decision of 2026-11-30). Only an injected transport rejects so.
		return networkError(error, '');
	}
}

/** How many times a request that failed for a passing cause is sent again, at most (BACKLOG P1-7): three tries in all. */
export const MAX_RETRIES = 2;

/** The wait before the first retry is half of this to all of it, before the second twice that (BACKLOG P1-7). */
export const BACKOFF_BASE_MS = 1000;

/**
 * The wait before a retry of an HTTP 429 that carries no `Retry-After` is half of this to all of it, before either retry (BACKLOG
 * P2-100, a human's decision of 2026-11-30): a rate limit is not likely to pass within the second of the backoff.
 */
export const RATE_LIMIT_BASE_MS = 10_000;

/**
 * The longest `Retry-After` a retry waits for (BACKLOG P1-7). LeetCode asking for a longer wait is reported at once as
 * `rate-limited` ("Wait a minute, then try again"): the progress a command shows cannot be cancelled.
 */
export const MAX_RETRY_AFTER_MS = 30_000;

/** The HTTP status of the rejection a LeetCodeError was made from, when it had one. */
function statusOf(cause: unknown): number | undefined {
	const response = isRecord(cause) && isRecord(cause.response) ? cause.response : undefined;
	const status = response?.status;
	return typeof status === 'number' && Number.isFinite(status) ? status : undefined;
}

/**
 * The milliseconds a `Retry-After` header asks for, read at `now`: a whole number of seconds, or an HTTP date (a date
 * gone by is 0). Anything else — no header, a negative number, a fraction, a word — is undefined.
 */
export function retryAfterMsOf(value: unknown, now: number): number | undefined {
	const text = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : undefined;
	if (text === undefined || text === '') {
		return undefined;
	}
	if (/^\d+$/.test(text)) {
		return Number(text) * 1000;
	}
	// An HTTP date names a weekday and a time zone: no bare number or word passes Date.parse with both
	if (!/^[A-Za-z]{3}, /.test(text)) {
		return undefined;
	}
	const date = Date.parse(text);
	return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

/** The `Retry-After` header of the answer a LeetCodeError was made from, by any case of its name (axios gives it in lower case). */
function retryAfterHeader(cause: unknown): unknown {
	const response = isRecord(cause) && isRecord(cause.response) ? cause.response : undefined;
	const headers = response !== undefined && isRecord(response.headers) ? response.headers : undefined;
	if (headers === undefined) {
		return undefined;
	}
	const name = Object.keys(headers).find((key) => key.toLowerCase() === 'retry-after');
	return name === undefined ? undefined : headers[name];
}

/**
 * Whether a request that failed with `error` may succeed when sent again (BACKLOG P1-7): LeetCode could not be reached
 * (`network`), did not answer in time (`timeout`), is rate-limiting (`rate-limited`), or had a server error (HTTP 5xx).
 * An answer about the query — a refusal, GraphQL `errors`, data of an unexpected shape — is sent again to no purpose.
 */
export function isTransient(error: LeetCodeError): boolean {
	if (error.kind === 'network' || error.kind === 'timeout' || error.kind === 'rate-limited') {
		return true;
	}
	const status = statusOf(error.cause);
	return error.kind === 'blocked' && status !== undefined && status >= 500;
}

/**
 * The milliseconds to wait before `retry` (0 for the first retry, 1 for the second) of a request that failed with
 * `error`, or undefined when it is not sent again: the error is not transient (`isTransient`), or LeetCode's `Retry-After`
 * asks for longer than `MAX_RETRY_AFTER_MS`. A 429 with a `Retry-After` waits what it asks; a 429 without one (or with one that
 * cannot be read) waits `RATE_LIMIT_BASE_MS`, 5 to 10 s, before either retry (BACKLOG P2-100); every other transient failure waits
 * `BACKOFF_BASE_MS × 2^retry`. Both are jittered: times a factor from 0.5 to 1 that `random` (0 to 1) picks.
 */
export function retryDelayMs(error: LeetCodeError, retry: number, random: () => number, now: number): number | undefined {
	try {
		return delayOf(error, retry, random, now);
	} catch {
		// A rejection that cannot be read twice (a getter that throws): reported as it was classified, not sent again, so that
		// the caller's `catch` still ends up with the LeetCodeError
		return undefined;
	}
}

function delayOf(error: LeetCodeError, retry: number, random: () => number, now: number): number | undefined {
	if (!isTransient(error)) {
		return undefined;
	}
	if (error.kind === 'rate-limited') {
		const asked = retryAfterMsOf(retryAfterHeader(error.cause), now);
		if (asked !== undefined) {
			return asked <= MAX_RETRY_AFTER_MS ? asked : undefined;
		}
		return RATE_LIMIT_BASE_MS * (0.5 + random() / 2);
	}
	return BACKOFF_BASE_MS * 2 ** retry * (0.5 + random() / 2);
}
