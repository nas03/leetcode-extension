// The search over a list of problems that is in memory already — every problem LeetCode lists, fetched once (BACKLOG
// P0-10): nothing is asked per search. `searchProblems` uses it for a number alone (P0-10d); for a title it still asks
// LeetCode (P0-10e). Pure: no I/O, no `vscode` import. `LeetCodeProblemInfo` is a type-only import, erased when compiled.
import type { LeetCodeProblemInfo } from '../leetcodeCrawler';
import { parseSearchQuery } from './query';

/** A problem as the full list holds it: what a search returns, and whether LeetCode makes the problem Premium-only. */
export interface ListedProblem extends LeetCodeProblemInfo {
  paidOnly: boolean;
}

/** The number of an id that is one ("8", "841"); undefined for an id that is not ("LCP 06"). */
function numberOf(id: string): number | undefined {
  return /^\d+$/.test(id) ? Number(id) : undefined;
}

/** Lowest number first. An id that is not a number comes after every number, in the order of the ids. */
function byNumber(a: ListedProblem, b: ListedProblem): number {
  const aNumber = numberOf(a.questionId);
  const bNumber = numberOf(b.questionId);
  if (aNumber === undefined && bNumber === undefined) {
    return a.questionId < b.questionId ? -1 : a.questionId > b.questionId ? 1 : 0;
  }
  if (aNumber === undefined) {
    return 1;
  }
  if (bNumber === undefined) {
    return -1;
  }
  return aNumber - bNumber;
}

/**
 * The problems of `problems` that `query` asks for, lowest number first and at most `limit` of them (a negative `limit`
 * counts as none) — the entries of the list itself, not copies. The query is read by `parseSearchQuery`. A number alone
 * matches every id that starts with it. A title matches every problem whose title contains the text, whatever the case.
 * "number. title" matches the title matches whose id starts with the number and, when there are none, all the title
 * matches: a number that matches nothing then does not hide the problems the title names (README, "Search Examples").
 * A query that is empty matches nothing. `problems` is left as it is.
 */
export function searchProblemList(problems: readonly ListedProblem[], query: string, limit: number): ListedProblem[] {
  const { numberPrefix, searchQuery } = parseSearchQuery(query);
  const titles = searchQuery === ''
    ? []
    : problems.filter(problem => problem.title.toLowerCase().includes(searchQuery.toLowerCase()));

  let matches: ListedProblem[];
  if (numberPrefix === null) {
    // A title — or nothing typed
    matches = titles;
  } else if (searchQuery === '') {
    // A number alone
    matches = problems.filter(problem => problem.questionId.startsWith(numberPrefix));
  } else {
    const numbered = titles.filter(problem => problem.questionId.startsWith(numberPrefix));
    matches = numbered.length > 0 ? numbered : titles;
  }

  // `filter` gives an array of its own, so the list given is not sorted. A negative limit would make `slice` count
  // from the end, so it counts as 0
  return matches.sort(byNumber).slice(0, Math.max(0, limit));
}
