// The search over a list of problems that is in memory already — every problem LeetCode lists, fetched once and kept (BACKLOG
// P0-10): nothing is asked per search. `searchProblems` answers every form of a query with it (P0-10d, P0-10e). Pure: no I/O, no
// `vscode` import. `LeetCodeProblemInfo` is a type-only import, erased when compiled.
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
 * Whether `title` holds every word of `words` in the order they are given — each somewhere after the one before it —, whatever the
 * case (BACKLOG P2-56, a human's decision: a title is matched by its words, as LeetCode's search matched them — there with no order
 * of their own, here in the order typed). Each word is taken
 * where it is first found after the one before it, which leaves the most of the title for the words to come: words that are in a
 * title in this order anywhere are in it in the order found this way. No word at all: so for every title.
 */
function holdsWordsInOrder(title: string, words: readonly string[]): boolean {
  const lower = title.toLowerCase();
  let after = 0;
  for (const word of words) {
    const at = lower.indexOf(word, after);
    if (at === -1) {
      return false;
    }
    after = at + word.length;
  }
  return true;
}

/**
 * The problems of `problems` that `query` asks for, lowest number first and at most `limit` of them (a negative `limit`
 * counts as none) — the entries of the list itself, not copies. The query is read by `parseSearchQuery`. A number alone
 * matches every id that starts with it. A title matches every problem whose title holds every word of the text, in the order
 * typed and whatever the case — each somewhere after the one before it, whatever lies between them and however much whitespace
 * separates the words typed (BACKLOG P2-56).
 * "number. title" matches the title matches whose id starts with the number, and nothing when none does: no fallback to the title
 * matches (BACKLOG INFRA-34b, a human's decision; README, "Search Examples").
 * A leading `e:`, `m:` or `h:` narrows every one of these forms to the problems LeetCode gives that difficulty, whatever
 * the case it sends it in, and names every one of them when nothing follows it (BACKLOG P1-3).
 * The matches whose slug is among `first` — the favourites (BACKLOG P2-120) — come before the others, each part lowest number
 * first, and before the limit is applied: a favourite that matches is listed even when ten other matches have lower numbers.
 * A query that is empty matches nothing. `problems` is left as it is.
 */
export function searchProblemList(problems: readonly ListedProblem[], query: string, limit: number, first: ReadonlySet<string> = new Set()): ListedProblem[] {
  const { difficulty, numberPrefix, searchQuery } = parseSearchQuery(query);
  // The problems LeetCode gives the difficulty a prefix names — whatever the case it sends it in —, and none for a query without
  // the prefix
  const ofTheDifficulty = difficulty === null
    ? undefined
    : problems.filter(problem => problem.difficulty.toLowerCase() === difficulty);
  // What follows the prefix is matched among the problems of the difficulty, or among all of them. Neither is sorted: `matches`
  // is, and `problems` must be left as it is
  const candidates = ofTheDifficulty ?? problems;
  // The words of the title text, in the order typed: the whitespace between them — however much — is where one ends and the next
  // begins. Lower-cased once, as `holdsWordsInOrder` lower-cases the titles
  const words = searchQuery === '' ? [] : searchQuery.toLowerCase().split(/\s+/);
  const titles = searchQuery === ''
    ? []
    : candidates.filter(problem => holdsWordsInOrder(problem.title, words));

  let matches: ListedProblem[];
  if (numberPrefix === null && searchQuery === '') {
    // A difficulty alone ("m:"): every problem of it, in the array its filter made. Nothing typed at all: nothing
    matches = ofTheDifficulty ?? [];
  } else if (numberPrefix === null) {
    // A title
    matches = titles;
  } else if (searchQuery === '') {
    // A number alone
    matches = candidates.filter(problem => problem.questionId.startsWith(numberPrefix));
  } else {
    // "number. title": no fallback to the title matches when none of them has the number (BACKLOG INFRA-34b)
    matches = titles.filter(problem => problem.questionId.startsWith(numberPrefix));
  }

  // `filter` gives an array of its own, so the list given is not sorted. A negative limit would make `slice` count
  // from the end, so it counts as 0
  const sorted = matches.sort(byNumber);
  const ordered = [...sorted.filter(problem => first.has(problem.titleSlug)), ...sorted.filter(problem => !first.has(problem.titleSlug))];
  return ordered.slice(0, Math.max(0, limit));
}
