/**
 * LeetCode's problem list as the captured pages of it under `responses/` hold it, for the spec of a list of LeetCode's problems written by
 * hand (BACKLOG P2-298): every problem of the list that the pages hold is looked up among them, and its difficulty is the page's — as the
 * spec of BACKLOG P2-85 first read one page for its list (`leetcodeCrawler.network.test.ts`, 'title query "sum"'), which reads them all
 * through this module now. A problem the pages do not hold is absent here, so that such a spec says which it expects to find and reads no other.
 * Whether LeetCode makes a problem Premium-only is read the same way since BACKLOG P2-379 (`capturedPaidOnly`, under the difficulties).
 *
 * Five pages of 100 entries each, as LeetCode answered the list query: the problems 1 to 100, 101 to 200, 601 to 700, 701 to 800 and 801
 * to 900. The page of 101 to 200 was captured on 2026-11-30, the other four on 2026-12-02. Each by its source, as CLAUDE.md's "Network"
 * convention asks (BACKLOG P2-299, P2-398): all five a human's, made with a script of .claude/loop/live-capture/ and copied byte for byte —
 * `live-list-page-skip100.json` with capture.mjs (BACKLOG P2-47's record), `live-list-page-skip0.json`, `-skip600`, `-skip700` and
 * `-skip800.json` with capture6.mjs (BACKLOG P2-298's).
 *
 * Imported, as the unit specs import their captures (`src/test/unit/search/local.test.ts`). The extension suite imports this module too,
 * from `out/`, where its files run: the compiler carries each page there with it — a JSON file is written to `out/` when a file of the program
 * imports it, and not otherwise [executed 2026-12-02: after `npm run compile` the five pages are under `out/test/unit/responses/`; while no spec
 * imported the four newer ones, they were not]. The problems of the first page are handed out as `ListedProblem`s since BACKLOG P2-366 (`capturedProblems`, last).
 */
import type { ListedProblem } from '../../search/local';
import skip0 from './responses/live-list-page-skip0.json';
import skip100 from './responses/live-list-page-skip100.json';
import skip600 from './responses/live-list-page-skip600.json';
import skip700 from './responses/live-list-page-skip700.json';
import skip800 from './responses/live-list-page-skip800.json';

const pages = [skip0, skip100, skip600, skip700, skip800];

/** Each problem's difficulty as the captured pages give it, by id. */
export const capturedDifficulties: ReadonlyMap<string, string> = new Map(
  pages
    .flatMap(page => page.data.problemsetQuestionList.questions)
    .map(question => [question.frontendQuestionId, question.difficulty] as const),
);

/**
 * Each problem's `paidOnly` as the captured pages give it, by id: the problems of `capturedDifficulties` under the same ids, Premium-only
 * where the page says so [read 2026-12-02, `git grep -o` over the five pages, one entry a line: of the problems that the hand-written lists
 * hold, 170 and 800 alone].
 */
export const capturedPaidOnly: ReadonlyMap<string, boolean> = new Map(
  pages
    .flatMap(page => page.data.problemsetQuestionList.questions)
    .map(question => [question.frontendQuestionId, question.paidOnly] as const),
);

/**
 * The titles of the five pages as LeetCode wrote them, in the pages' order: the words a search is likely to type, as far as the loop
 * has LeetCode's list offline — 500 of its problems (BACKLOG P2-368).
 */
export const capturedTitles: readonly string[] = pages.flatMap(page => page.data.problemsetQuestionList.questions.map(question => question.title));

/**
 * The problems of the page of the problems 1 to 100 as LeetCode lists them, in its order — the number, the title, the slug, the difficulty and
 * whether LeetCode makes the problem Premium-only —, as `searchProblems` resolves with them: a list of LeetCode's own, written by no hand, for
 * a spec that needs many rows, as the suite's list long enough to scroll (BACKLOG P2-366).
 */
export const capturedProblems: readonly ListedProblem[] = skip0.data.problemsetQuestionList.questions.map((question) => ({
  questionId: question.frontendQuestionId,
  title: question.title,
  titleSlug: question.titleSlug,
  difficulty: question.difficulty,
  paidOnly: question.paidOnly,
}));
