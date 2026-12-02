/**
 * LeetCode's problem list as the captured pages of it under `responses/` hold it, for the spec of a list of LeetCode's problems written by
 * hand (BACKLOG P2-298): every problem of the list that the pages hold is looked up among them, and its difficulty is the page's — as the
 * spec of BACKLOG P2-85 first read one page for its list (`leetcodeCrawler.network.test.ts`, 'title query "sum"'), which reads them all
 * through this module now. A problem the pages do not hold is absent here, so that such a spec says which it expects to find and reads no other.
 *
 * Five pages of 100 entries each, as LeetCode answered the list query: the problems 1 to 100, 101 to 200, 601 to 700, 701 to 800 and 801
 * to 900. The page of 101 to 200 was captured on 2026-11-30, the other four on 2026-12-02. Only difficulties are read: what the pages say
 * of Premium-only is no spec's yet (BACKLOG P2-379).
 *
 * Imported, as the unit specs import their captures (`src/test/unit/search/local.test.ts`). The extension suite imports this module too,
 * from `out/`, where its files run: the compiler carries each page there with it — a JSON file is written to `out/` when a file of the program
 * imports it, and not otherwise [executed 2026-12-02: after `npm run compile` the five pages are under `out/test/unit/responses/`; while no spec
 * imported the four newer ones, they were not].
 */
import skip0 from './responses/live-list-page-skip0.json';
import skip100 from './responses/live-list-page-skip100.json';
import skip600 from './responses/live-list-page-skip600.json';
import skip700 from './responses/live-list-page-skip700.json';
import skip800 from './responses/live-list-page-skip800.json';

/** Each problem's difficulty as the captured pages give it, by id. */
export const capturedDifficulties: ReadonlyMap<string, string> = new Map(
  [skip0, skip100, skip600, skip700, skip800]
    .flatMap(page => page.data.problemsetQuestionList.questions)
    .map(question => [question.frontendQuestionId, question.difficulty] as const),
);
