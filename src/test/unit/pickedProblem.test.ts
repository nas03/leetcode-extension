import { describe, expect, it } from 'vitest';
import { capturedDifficulties } from './capturedList';
import type { LeetCodeProblemInfo } from '../../leetcodeCrawler';
import { pickedProblem } from '../../pickedProblem';

// BACKLOG P1-9e. What the list hands over on a pick, made of an entry of the search as `searchProblems` resolves with
// them. The slug is the point of the fixture: "Pascal's Triangle" would give `pascal-s-triangle` if the slug of a pick were
// made from its title (`nameToSlug`, CLAUDE.md Gotchas), so a pick that did that is red here.

/** An entry as `searchProblems` resolves with it: LeetCode's own slug is not what its title would give. */
const pascalsTriangle: LeetCodeProblemInfo = { questionId: '118', title: "Pascal's Triangle", titleSlug: 'pascals-triangle', difficulty: 'Easy' };

describe('pickedProblem', () => {
  it('is the number, the title and the slug of the search entry, with the slug as LeetCode sent it', () => {
    expect(pickedProblem(pascalsTriangle)).toEqual({ problemNumber: 118, problemName: "Pascal's Triangle", titleSlug: 'pascals-triangle' });
  });

  it('takes the number from the id, whatever the title says', () => {
    expect(pickedProblem({ ...pascalsTriangle, questionId: '1' })).toEqual({ problemNumber: 1, problemName: "Pascal's Triangle", titleSlug: 'pascals-triangle' });
  });

  // As the list made a pick before this module: a file of such a problem is then named by its slug alone (`solutionFileName`)
  it('gives NaN for an id that does not begin with a number, as parseInt does', () => {
    expect(pickedProblem({ ...pascalsTriangle, questionId: '' }).problemNumber).toBeNaN();
  });

  it('is a new object every time: the row it is spread into can take a label of its own', () => {
    const first = pickedProblem(pascalsTriangle);

    expect(pickedProblem(pascalsTriangle)).not.toBe(first);
    expect(first).toEqual(pickedProblem(pascalsTriangle));
  });

  // BACKLOG P2-380. The entry is written by hand, so its difficulty is LeetCode's own: the captured page of the problems 101 to 200 gives
  // 118 the same. The page is asked first whether it holds the problem, so that the reading is of one entry and not of none. A favourite's
  // entry has four fields: no flag of Premium-only is spelled here
  it("spells LeetCode's own difficulty: the captured page of the list gives its problem the same", () => {
    expect(capturedDifficulties.has(pascalsTriangle.questionId)).toBe(true);
    expect(pascalsTriangle.difficulty).toBe(capturedDifficulties.get(pascalsTriangle.questionId));
  });
});
