// BACKLOG P0-10a. The search over a list of problems that is in memory already: what it finds for a number, for a title
// and for "number. title", in what order, and what it leaves alone.
import { describe, expect, it } from 'vitest';
import { ListedProblem, searchProblemList } from '../../../search/local';

/** A problem of the list. No search reads the slug or the difficulty, so the slug is made of the id and the title. */
function problem(questionId: string, title: string, paidOnly = false): ListedProblem {
  return {
    questionId,
    title,
    titleSlug: `${questionId} ${title}`.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    difficulty: 'Easy',
    paidOnly,
  };
}

const keysAndRooms = problem('841', 'Keys and Rooms', true);

/**
 * A list that stands for LeetCode's full one: in no order of its own, with two Premium-only problems and with two
 * problems whose id is not a number — LeetCode has such ids, and `parseInt` gives NaN for them. Not a capture: the two
 * titles of those problems are made up.
 */
const list: ListedProblem[] = [
  problem('80', 'Remove Duplicates from Sorted Array II'),
  problem('1', 'Two Sum'),
  problem('LCP 42', 'Pair Sum'),
  keysAndRooms,
  problem('86', 'Partition List'),
  problem('800', 'Similar RGB Color'),
  problem('15', '3Sum'),
  problem('85', 'Maximal Rectangle', true),
  problem('28', 'Implement strStr()'),
  problem('18', '4Sum'),
  problem('8', 'String to Integer (atoi)'),
  problem('LCP 07', 'Sum of Two Coins'),
  problem('16', '3Sum Closest'),
  problem('304', 'Range Sum Query 2D - Immutable'),
  problem('303', 'Range Sum Query - Immutable'),
];

/** The ids of what a search of the list lists, at most 10 — the limit the command gives (`src/pickProblem.ts`). */
function ids(query: string, limit = 10): string[] {
  return searchProblemList(list, query, limit).map(problem => problem.questionId);
}

describe('searchProblemList', () => {
  it('a number alone: every problem whose id starts with it, lowest number first', () => {
    expect(ids('8')).toEqual(['8', '80', '85', '86', '800', '841']);
  });

  it('at most the limit given, and the lowest numbers first', () => {
    expect(ids('8', 3)).toEqual(['8', '80', '85']);
    // A limit above the number of matches lists them all
    expect(ids('Closest', 100)).toEqual(['16']);
    // A limit of 0, or a negative one, lists nothing
    expect(ids('8', 0)).toEqual([]);
    expect(ids('8', -1)).toEqual([]);
  });

  it('a number that no id starts with: nothing', () => {
    expect(ids('9')).toEqual([]);
  });

  it('a title: every problem whose title contains the text, lowest number first', () => {
    // The list holds 304 before 303
    expect(ids('range sum')).toEqual(['303', '304']);
  });

  it('a title is matched whatever the case, of the query and of the title', () => {
    // Spelled out, not compared with another search: a match that tells cases apart gives [] for both of them
    expect(ids('SUM')).toEqual(['1', '15', '16', '18', '303', '304', 'LCP 07', 'LCP 42']);
    expect(ids('strstr')).toEqual(['28']);
    expect(ids('StrStr')).toEqual(['28']);
  });

  it('a title that no problem has: nothing', () => {
    expect(ids('median')).toEqual([]);
  });

  // The parser used to read "3Sum" as the number 3 and the title "Sum" (`src/test/unit/search/query.test.ts`)
  it('"3Sum": the problems whose title contains it, not every problem with "Sum" in its title', () => {
    expect(ids('3Sum')).toEqual(['15', '16']);
  });

  it('"number. title": the title matches whose id starts with the number', () => {
    expect(ids('1. Sum')).toEqual(['1', '15', '16', '18']);
    expect(ids('15 3Sum')).toEqual(['15']);
  });

  it('"number. title": all the title matches when no id starts with the number', () => {
    expect(ids('7. Keys')).toEqual(['841']);
    expect(ids('7. Sum')).toEqual(['1', '15', '16', '18', '303', '304', 'LCP 07', 'LCP 42']);
  });

  // `parseInt` of "LCP 07" is NaN, so a sort by it has no order for such ids
  it('an id that is not a number comes after every number, in the order of the ids', () => {
    // The list holds LCP 42 before LCP 07
    expect(ids('Sum')).toEqual(['1', '15', '16', '18', '303', '304', 'LCP 07', 'LCP 42']);
  });

  it('a query that is empty or whitespace matches nothing', () => {
    expect(ids('')).toEqual([]);
    expect(ids('   ')).toEqual([]);
  });

  it('lists a Premium-only problem like any other, as the entry of the list itself', () => {
    const results = searchProblemList(list, '841', 10);

    expect(results).toEqual([keysAndRooms]);
    expect(results[0]).toBe(keysAndRooms);
    expect(results[0].paidOnly).toBe(true);
  });

  it('leaves the list as it is', () => {
    ids('8');
    ids('sum');
    ids('1. Sum');

    expect(list.map(problem => problem.questionId)).toEqual([
      '80', '1', 'LCP 42', '841', '86', '800', '15', '85', '28', '18', '8', 'LCP 07', '16', '304', '303',
    ]);
  });
});
