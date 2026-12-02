import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { favouritesAsListed, favouritesFirst, favouritesOf, isStarred, syncFavourites, toggledFavourites } from '../../favourites';
import type { LeetCodeProblemInfo } from '../../leetcodeCrawler';
import type { ListedProblem } from '../../search/local';
import { capturedDifficulties, capturedPaidOnly } from './capturedList';

// BACKLOG P1-6. The favourites of the list, as they are kept in `globalState` and read back. What the list does with them — the
// star on a row, the favourites first, the store written — is in src/test/suite/pickProblem.test.ts, as src/pickProblem.ts
// imports `vscode`. "Pascal's Triangle" is there so that a favourite known by a slug made from its title would be red.

const twoSum: LeetCodeProblemInfo = { questionId: '1', title: 'Two Sum', titleSlug: 'two-sum', difficulty: 'Easy' };
const threeSum: LeetCodeProblemInfo = { questionId: '15', title: '3Sum', titleSlug: '3sum', difficulty: 'Medium' };
const pascalsTriangle: LeetCodeProblemInfo = { questionId: '118', title: "Pascal's Triangle", titleSlug: 'pascals-triangle', difficulty: 'Easy' };

describe('favouritesOf', () => {
  it('is the entries kept, in their order', () => {
    expect(favouritesOf([pascalsTriangle, twoSum])).toEqual([pascalsTriangle, twoSum]);
  });

  it('is none for nothing kept, or for a value that is no list', () => {
    expect(favouritesOf(undefined)).toEqual([]);
    expect(favouritesOf(null)).toEqual([]);
    expect(favouritesOf({ 0: twoSum, length: 1 })).toEqual([]);
    expect(favouritesOf('two-sum')).toEqual([]);
  });

  it('leaves out an entry of another shape, and keeps the rest', () => {
    const noDifficulty = { questionId: '15', title: '3Sum', titleSlug: '3sum' };
    expect(favouritesOf([null, 'two-sum', { ...twoSum, questionId: 1 }, noDifficulty, { ...threeSum, titleSlug: '' }, pascalsTriangle]))
      .toEqual([pascalsTriangle]);
  });

  it('counts a slug kept twice once, where it was first', () => {
    expect(favouritesOf([twoSum, pascalsTriangle, { ...twoSum, title: 'Two Sum again' }])).toEqual([twoSum, pascalsTriangle]);
  });

  it('keeps the four fields of a problem alone', () => {
    expect(favouritesOf([{ ...twoSum, paidOnly: false, extra: 'x' }])).toEqual([twoSum]);
  });
});

describe('isStarred', () => {
  it('knows a problem by its slug', () => {
    expect(isStarred([pascalsTriangle], 'pascals-triangle')).toBe(true);
    expect(isStarred([pascalsTriangle], 'pascal-s-triangle')).toBe(false);
    expect(isStarred([], 'two-sum')).toBe(false);
  });
});

describe('toggledFavourites', () => {
  it('adds a problem that is no favourite at the end', () => {
    expect(toggledFavourites([twoSum], pascalsTriangle)).toEqual([twoSum, pascalsTriangle]);
  });

  it('takes a favourite out, known by its slug, whatever else the entry says', () => {
    expect(toggledFavourites([twoSum, pascalsTriangle, threeSum], { ...pascalsTriangle, title: 'renamed' })).toEqual([twoSum, threeSum]);
  });

  it('keeps the four fields of the problem alone, and leaves the favourites given as they were', () => {
    const favourites = [twoSum];
    const listed = { ...threeSum, paidOnly: true } as LeetCodeProblemInfo;

    expect(toggledFavourites(favourites, listed)).toEqual([twoSum, threeSum]);
    expect(favourites).toEqual([twoSum]);
  });

  it('gives back what was there when a problem is starred and unstarred', () => {
    expect(toggledFavourites(toggledFavourites([twoSum], threeSum), threeSum)).toEqual([twoSum]);
  });
});

describe('favouritesFirst', () => {
  // The search's order is by number; the favourites were starred in another order, which must not win
  it('puts the favourites first, each part in the order of the problems given', () => {
    const problems = [twoSum, threeSum, pascalsTriangle];

    expect(favouritesFirst(problems, [pascalsTriangle, twoSum])).toEqual([twoSum, pascalsTriangle, threeSum]);
    expect(problems).toEqual([twoSum, threeSum, pascalsTriangle]);
  });

  it('leaves the order as it is without a favourite among the problems', () => {
    expect(favouritesFirst([threeSum, twoSum], [pascalsTriangle])).toEqual([threeSum, twoSum]);
    expect(favouritesFirst([threeSum, twoSum], [])).toEqual([threeSum, twoSum]);
  });
});

// BACKLOG P2-122. The favourites as the list shows them before anything is typed: a favourite whose slug the kept problem list holds
// takes the title and the difficulty LeetCode lists its problem under now — a title capitalised, a difficulty changed —, where up to it
// each stayed as it was when starred. Nothing kept is written: the rows alone change. "Pascal's Triangle" is here as above — a
// favourite is found by its slug —, and a list entry that carries the slug under another number says that the number is not followed.
// BACKLOG P2-55: whether LeetCode makes the problem Premium-only is taken from the list with them, so that the row of a favourite says so.
// The flags of Premium-only here are as the captured pages say them — 167 and 118 free, 170 Premium-only [read 2026-12-02, one entry a
// line] —, but for 170 free in one list of the spec on whether LeetCode makes a favourite Premium-only, by design; held to the pages with
// the difficulties of this file's entries since BACKLOG P2-380, by the two specs at the end of this describe
describe('favouritesAsListed', () => {
  // Starred on a day LeetCode wrote the title as here and called the problem Easy; its list of later has it capitalised and Medium
  const twoSumII: LeetCodeProblemInfo = { questionId: '167', title: 'Two Sum II - Input array is sorted', titleSlug: 'two-sum-ii-input-array-is-sorted', difficulty: 'Easy' };
  const twoSumIIAsListed: ListedProblem = { ...twoSumII, title: 'Two Sum II - Input Array Is Sorted', difficulty: 'Medium', paidOnly: false };
  // The problem of the fixture above, as the list holds it: free
  const pascalsTriangleListed: ListedProblem = { ...pascalsTriangle, paidOnly: false };
  // A problem LeetCode's list no longer holds
  const unlisted: LeetCodeProblemInfo = { questionId: '230', title: 'Kth Smallest Element in a BST', titleSlug: 'kth-smallest-element-in-a-bst', difficulty: 'Medium' };
  // A problem the pages give Premium-only (BACKLOG P2-55): 170, Easy on the page
  const twoSumIII: LeetCodeProblemInfo = { questionId: '170', title: 'Two Sum III - Data structure design', titleSlug: 'two-sum-iii-data-structure-design', difficulty: 'Easy' };
  // The same problem, as the list holds it
  const premiumOnly: ListedProblem = { ...twoSumIII, paidOnly: true };

  it('gives a favourite the title and the difficulty the kept list holds for its slug', () => {
    expect(favouritesAsListed([twoSumII], [twoSumIIAsListed])).toEqual([twoSumIIAsListed]);
  });

  it('leaves the number and the slug as they were starred: a list that holds the slug under another number', () => {
    const underAnotherNumber = { ...twoSumIIAsListed, questionId: '9001' };

    expect(favouritesAsListed([twoSumII], [underAnotherNumber])).toEqual([twoSumIIAsListed]);
  });

  it('finds a favourite by its slug alone, a title being no key', () => {
    // Starred with a title LeetCode no longer uses: the slug finds the problem all the same
    const titledOtherwise = { ...pascalsTriangle, title: 'Pascals triangle' };
    expect(favouritesAsListed([titledOtherwise], [pascalsTriangleListed])).toEqual([pascalsTriangleListed]);
    // A title of the list is not its slug: this favourite's slug is in no list, whatever its title
    const anotherProblem = { ...pascalsTriangle, questionId: '9002', titleSlug: 'pascals-triangle-again' };
    expect(favouritesAsListed([anotherProblem], [pascalsTriangleListed])).toEqual([anotherProblem]);
  });

  // As it was kept, four fields: nothing says it is Premium-only, whatever LeetCode makes of it (BACKLOG P2-55)
  it('leaves a favourite whose slug the kept list does not hold as it was kept', () => {
    expect(favouritesAsListed([unlisted, twoSumII], [twoSumIIAsListed, pascalsTriangleListed])).toEqual([unlisted, twoSumIIAsListed]);
  });

  it('is the favourites as they were kept when no list is kept', () => {
    expect(favouritesAsListed([twoSumII, pascalsTriangle], undefined)).toEqual([twoSumII, pascalsTriangle]);
  });

  it('keeps the order they were starred in, and changes neither the favourites nor the list', () => {
    const favourites = [pascalsTriangle, twoSumII];
    const list = [twoSumIIAsListed, pascalsTriangleListed];

    expect(favouritesAsListed(favourites, list)).toEqual([pascalsTriangleListed, twoSumIIAsListed]);
    expect(favourites).toEqual([pascalsTriangle, twoSumII]);
    expect(list).toEqual([twoSumIIAsListed, pascalsTriangleListed]);
  });

  it('is none for no favourite, with a list kept and without one', () => {
    expect(favouritesAsListed([], [twoSumIIAsListed])).toEqual([]);
    expect(favouritesAsListed([], undefined)).toEqual([]);
  });

  // BACKLOG P2-55. Whether LeetCode makes the problem Premium-only is taken from the kept list with the title and the difficulty, so that the
  // row of a favourite says so as a search's row of the problem does. Both ways: a row that says nothing is the old one
  it('gives a favourite whether LeetCode makes its problem Premium-only, as the kept list says it now', () => {
    expect(favouritesAsListed([twoSumIII], [premiumOnly])).toEqual([premiumOnly]);
    expect(favouritesAsListed([twoSumIII], [{ ...premiumOnly, paidOnly: false }])).toEqual([{ ...twoSumIII, paidOnly: false }]);
  });

  // BACKLOG P2-380. The entries of this file are written by hand, so each difficulty of a problem the captured pages of the list hold is
  // LeetCode's own, held to theirs as `src/test/suite/pickProblem.test.ts` holds its seven: the three problems of the top of the file and
  // this describe's. Which they are is stated first. Left out, named: `twoSumII`, starred Easy where the page says Medium — a difficulty
  // LeetCode changed is this describe's point —; `unlisted`, on no captured page; and every entry the specs spread from these, which takes
  // its difficulty from the one it is spread from
  it("the difficulties of the entries of this file are LeetCode's own: each is what the captured pages of the list give its problem", () => {
    const onThePages = [twoSum, threeSum, pascalsTriangle, twoSumIIAsListed, pascalsTriangleListed, twoSumIII]
      .filter(problem => capturedDifficulties.has(problem.questionId));
    expect(onThePages.map(problem => problem.questionId).sort()).toEqual(['1', '118', '118', '15', '167', '170']);
    for (const problem of onThePages) {
      expect(problem.difficulty, problem.questionId).toBe(capturedDifficulties.get(problem.questionId));
    }
  });

  // Their flags of Premium-only the same way, as the Notes of that item ask. Which the pages give Premium-only is stated first. Left out,
  // named: 170 free in one list of the spec on whether LeetCode makes a favourite Premium-only, by design — both ways are shown there —;
  // 15 Premium-only in the spec of `toggledFavourites` on the four fields kept, by design — a listed entry's flag is shown there to be
  // left out of what is kept —; and 1 free in the spec of `favouritesOf` on the four fields of a problem, as the page says it
  it("the flags of Premium-only of the entries of this file are LeetCode's own: each is what the captured pages of the list give its problem", () => {
    const onThePages = [twoSumIIAsListed, pascalsTriangleListed, premiumOnly].filter(problem => capturedPaidOnly.has(problem.questionId));
    expect(onThePages.map(problem => problem.questionId).sort()).toEqual(['118', '167', '170']);
    expect(onThePages.filter(problem => capturedPaidOnly.get(problem.questionId)).map(problem => problem.questionId)).toEqual(['170']);
    for (const problem of onThePages) {
      expect(problem.paidOnly, problem.questionId).toBe(capturedPaidOnly.get(problem.questionId));
    }
  });
});

// The two registered commands show the list with the store `activate` hands over: its `globalState`. A command module imports
// `vscode`, so what it registers is read here as source, a statement each; that the store is the extension's `globalState` is
// asserted in the suite (src/test/suite/pickProblem.test.ts, the last spec of its favourites)
describe('the favourites of the registered commands', () => {
  const read = (path: string): string => readFileSync(join(__dirname, '..', '..', '..', path), 'utf8');

  it('are kept in the globalState activate is given', () => {
    expect(read('src/extension.ts')).toMatch(/^ {4}useFavourites\(context\.globalState\);$/m);
  });

  // BACKLOG P2-121 (the human's decision): the favourites go to the user's other machines through Settings Sync
  it('are synced from the globalState activate is given', () => {
    expect(read('src/extension.ts')).toMatch(/^ {4}syncFavourites\(context\.globalState\);$/m);
  });

  it('are given to the list of LeetCode: Fetch Problem and of LeetCode: New Problem File', () => {
    expect(read('src/pickProblem.ts')).toMatch(/^ {2}return vscode\.commands\.registerCommand\('leetcode\.fetchProblem', \(\) => pickAndFetchProblem\(crawler, \{ favourites: favouritesStore\(\) \}\)\);$/m);
    expect(read('src/newFile.ts')).toMatch(/^ {4}return vscode\.commands\.registerCommand\('leetcode\.newProblemFile', \(\) => pickAndNewProblemFile\(crawler, \{ favourites: favouritesStore\(\) \}\)\);$/m);
  });
});

describe('syncFavourites (P2-121)', () => {
  it('has Settings Sync carry the key of the favourites, and no other', () => {
    const synced: (readonly string[])[] = [];
    syncFavourites({ setKeysForSync: (keys) => { synced.push(keys); } });
    expect(synced).toEqual([['leetcode.favourites']]);
  });
});
