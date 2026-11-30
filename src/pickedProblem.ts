// What the list of "LeetCode: Fetch Problem" hands over when the user picks a row (BACKLOG P1-9e): a problem as the search
// returned it, reduced to what a command needs of it. Pure: no `vscode` import and no I/O. `LeetCodeProblemInfo` and
// `ProblemSelection` are type-only imports, erased when compiled, so this module loads neither the crawler nor `fetchAndInsert`.
import type { ProblemSelection } from './fetchAndInsert';
import type { LeetCodeProblemInfo } from './leetcodeCrawler';

/**
 * The pick: LeetCode's number of the problem (`parseInt` of its id), its title, and LeetCode's own slug — the one the
 * search returned, never one made from the title ("Pascal's Triangle" is `pascals-triangle`), because a file of the
 * problem's own is named after it.
 */
export function pickedProblem(entry: LeetCodeProblemInfo): ProblemSelection {
  return { problemNumber: parseInt(entry.questionId), problemName: entry.title, titleSlug: entry.titleSlug };
}
