// BACKLOG P0-10a. The search over a list of problems that is in memory already: what it finds for a number, for a title
// and for "number. title", in what order, and what it leaves alone. BACKLOG P1-3, in the second block: the same with a
// difficulty prefix.
// The capture imported here, by its source as CLAUDE.md's "Network" convention asks (BACKLOG P2-299, P2-398): live-list-page-skip100.json, a
// page of the problem list a human captured on 2026-11-30 with capture.mjs of .claude/loop/live-capture/, unauthenticated, and copied byte for
// byte (BACKLOG P2-47's record); the other pages through `capturedList.ts`, whose header names theirs.
import { describe, expect, it } from 'vitest';
import { ListedProblem, searchProblemList } from '../../../search/local';
import { capturedDifficulties, capturedPaidOnly } from '../capturedList';
import listPage from '../responses/live-list-page-skip100.json';

/**
 * A problem of the list, of the difficulty given — spelled as LeetCode spells it ("Medium") — and Easy without one. No search
 * reads the slug, so the slug is made of the id and the title. The first block's list is all Easy: no query of it carries
 * a difficulty prefix, which is the only form that reads the difficulty (P1-3)
 */
function problem(questionId: string, title: string, difficulty = 'Easy', paidOnly = false): ListedProblem {
  return {
    questionId,
    title,
    titleSlug: `${questionId} ${title}`.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    difficulty,
    paidOnly,
  };
}

const keysAndRooms = problem('841', 'Keys and Rooms', 'Easy', true);

/**
 * A list that stands for LeetCode's full one — in no order of its own, with two Premium-only problems — but in two entries, `LCP 42` and
 * `LCP 07`, whose id is not a number: they stand for no entry of it and are no capture. LeetCode has such problems (BACKLOG P2-171's
 * record: "the `LCP` problems are not in it"), but its problem list holds no id that is not a number: a human's capture of 2026-12-01
 * read all 4128 entries and found none, and the five captured pages hold none (P2-307's record). No capture of such an entry is to be
 * made while the list holds none, there being none to capture (P2-307's Decision of 2026-12-03: a capture of the whole list that shows
 * such an id reopens that item). The two entries have an id that is not a number for the order's sake alone — no spec depends on their
 * standing for an entry of LeetCode's list —, `parseInt` giving NaN for such an id: the spec below, "an id that is not a number comes
 * after every number, in the order of the ids" (BACKLOG P0-10a). P2-171's Decision of 2026-12-01 keeps the crawler's handling of such
 * an id what its unit specs say. Not a capture: the two titles of those entries are made up. Its difficulties are Easy and its two
 * Premium-only flags are by design, no claim about LeetCode: 841 and 85 are Premium-only here and 800 free, where the captured pages
 * say the opposite of each. The spec of BACKLOG P2-379 reads the flags of the other problems the pages hold, and leaves those three
 * out, named.
 */
const list: ListedProblem[] = [
  problem('80', 'Remove Duplicates from Sorted Array II'),
  problem('1', 'Two Sum'),
  problem('LCP 42', 'Pair Sum'),
  keysAndRooms,
  problem('86', 'Partition List'),
  problem('800', 'Similar RGB Color'),
  problem('15', '3Sum'),
  problem('85', 'Maximal Rectangle', 'Easy', true),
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

  // BACKLOG P2-56 (a human's decision of 2026-11-30). A title is matched by its words, as LeetCode's search matched them: every word typed
  // somewhere in the title, in the order typed, whatever lies between two of them. Until then the title had to hold the text as typed
  it('a title typed with a word of the title\'s between its own: every problem whose title holds its words in the order typed, lowest number first', () => {
    // "Sum of Two Coins" holds "sum" and then "two": no title of the list holds "sum two" as the text was typed
    expect(ids('sum two')).toEqual(['LCP 07']);
    // The list holds 304 before 303
    expect(ids('range immutable')).toEqual(['303', '304']);
    expect(ids('range sum query')).toEqual(['303', '304']);
    expect(ids('remove sorted array')).toEqual(['80']);
    // The words next to each other are found as they were
    expect(ids('two sum')).toEqual(['1']);
  });

  it('the words of a title are matched in the order typed: out of a title\'s order they find nothing', () => {
    // "Sum of Two Coins" has "two" after "sum", and "String to Integer (atoi)" "string" before "integer": typed the other way round, nothing
    expect(ids('two coins sum')).toEqual([]);
    expect(ids('integer string')).toEqual([]);
    // ... and as the titles have them, with a word between
    expect(ids('two coins')).toEqual(['LCP 07']);
    expect(ids('string integer')).toEqual(['8']);
    // "Pair Sum" and "Two Sum" have "sum" last
    expect(ids('sum pair')).toEqual([]);
    expect(ids('sum two sum')).toEqual([]);
    // A word typed twice is looked for twice over, the second after the first: no title of the list has "sum" twice
    expect(ids('sum sum')).toEqual([]);
  });

  it('the words of a title are matched however much whitespace separates them, and whatever the case', () => {
    // Spaces, and a tab; the words in either case, against titles spelled the other way
    expect(ids('SUM   two')).toEqual(['LCP 07']);
    expect(ids('sum\ttwo')).toEqual(['LCP 07']);
    expect(ids('Sum Of TWO')).toEqual(['LCP 07']);
    expect(ids('RANGE    sum')).toEqual(['303', '304']);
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

  // BACKLOG INFRA-34b (a human's decision of 2026-11-30). Until it, "number. title" listed all the title matches when no id starts with
  // the number — the fallback: "7. Keys" listed 841, "7. Sum" every "Sum" —; it lists nothing now, as a number that no id starts with does
  it('"number. title": nothing when no title match has an id that starts with the number', () => {
    expect(ids('7. Keys')).toEqual([]);
    expect(ids('7. Sum')).toEqual([]);
  });

  // BACKLOG P2-56: the title's words apart, in this form too
  it('"number. title" with the title\'s words apart: the title matches whose id starts with the number, and nothing when none does', () => {
    expect(ids('3 range immutable')).toEqual(['303', '304']);
    // No id starts with 7: the fallback would list the two (BACKLOG INFRA-34b)
    expect(ids('7. range immutable')).toEqual([]);
    // The words out of the titles' order: nothing, by the number or by the title alone
    expect(ids('3 immutable range')).toEqual([]);
    expect(ids('7. immutable range')).toEqual([]);
  });

  // `parseInt` of "LCP 07" is NaN, so a sort by it has no order for such ids
  it('an id that is not a number comes after every number, in the order of the ids', () => {
    // The list holds LCP 42 before LCP 07
    expect(ids('Sum')).toEqual(['1', '15', '16', '18', '303', '304', 'LCP 07', 'LCP 42']);
  });

  // BACKLOG P2-43. The rows pad an id to four digits ("0841. Keys and Rooms"); typed back so, it finds its problem
  it('a number typed with leading zeros finds what the number does; zeros alone match nothing', () => {
    expect(ids('0841')).toEqual(['841']);
    expect(ids('0008')).toEqual(['8', '80', '85', '86', '800', '841']);
    expect(ids('0015. 3Sum')).toEqual(['15']);
    // A run of zeros is one "0", which no id starts with: not every id
    expect(ids('0')).toEqual([]);
    expect(ids('0000')).toEqual([]);
    // ... and "0. title" lists nothing too: there is no fallback to the title matches (BACKLOG INFRA-34b)
    expect(ids('0000. Keys')).toEqual([]);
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

  // BACKLOG P2-379. The list's difficulties are Easy and its two Premium-only flags are by design, as its doc says, so its flags are read where they
  // are LeetCode's alone: for every problem of it that the captured pages hold but the three whose flag the list gives the other way on purpose —
  // 841 and 85 Premium-only and 800 free, where the pages say the opposite of each; those three are stated to be the ones left out. Which the
  // pages hold is stated first (sorted: the list is in no order of its own)
  it('the flags of Premium-only of the list are free as the captured pages give them, the three by design left out', () => {
    const byDesign = ['800', '841', '85'];
    const onThePages = list.filter(problem => capturedPaidOnly.has(problem.questionId));
    expect(onThePages.map(problem => problem.questionId).sort()).toEqual(['1', '15', '16', '18', '28', '8', '80', '800', '841', '85', '86']);
    expect(onThePages.filter(problem => byDesign.includes(problem.questionId)).map(problem => problem.questionId).sort()).toEqual(byDesign);
    // The three differ from the pages, and so are left out. Red here: an entry that now agrees with its page, to take out of `byDesign`
    for (const problem of onThePages.filter(problem => byDesign.includes(problem.questionId))) {
      expect(problem.paidOnly, problem.questionId).not.toBe(capturedPaidOnly.get(problem.questionId));
    }
    for (const problem of onThePages.filter(problem => !byDesign.includes(problem.questionId))) {
      expect(problem.paidOnly, problem.questionId).toBe(capturedPaidOnly.get(problem.questionId));
    }
  });
});

// BACKLOG P2-120 (the human's decision): a favourite that matches is listed first even when it is outside the search's 10 rows
describe('searchProblemList, with the favourites first', () => {
  /** Twelve problems whose title holds "Sum", numbered 1 to 12, in no order of their own. */
  const sums: ListedProblem[] = [7, 12, 3, 1, 11, 5, 9, 2, 10, 4, 8, 6].map(n => problem(String(n), `Sum ${n}`));
  const slugs = (...numbers: number[]): Set<string> => new Set(numbers.map(n => sums.find(p => p.questionId === String(n))?.titleSlug ?? ''));
  const listed = (query: string, first: ReadonlySet<string>, limit = 10): string[] => searchProblemList(sums, query, limit, first).map(p => p.questionId);

  it('lists a favourite past the tenth match first, before the limit, and the others lowest number first', () => {
    expect(listed('sum', slugs(12))).toEqual(['12', '1', '2', '3', '4', '5', '6', '7', '8', '9']);
  });

  it('lists the favourites among themselves lowest number first, whatever order they come in', () => {
    expect(listed('sum', slugs(12, 11, 5))).toEqual(['5', '11', '12', '1', '2', '3', '4', '6', '7', '8']);
  });

  it('adds no favourite that does not match, and changes nothing without favourites', () => {
    expect(listed('sum 1', slugs(5))).toEqual(['1', '10', '11', '12']);
    expect(listed('sum', new Set())).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
    expect(searchProblemList(sums, 'sum', 10).map(p => p.questionId)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
  });

  it('keeps to the limit with the favourites, and to a number alone', () => {
    expect(listed('sum', slugs(12, 11), 1)).toEqual(['11']);
    expect(listed('1', slugs(12))).toEqual(['12', '1', '10', '11']);
  });
});

/**
 * Eight problems with LeetCode's difficulties, for a difficulty prefix: two or three of each, numbers that share a first digit across
 * the difficulties (8, 85, 841), and a Premium-only one. In no order of its own, so that lowest-number-first is the search's doing.
 * The difficulties are LeetCode's own, all eight: the spec 'the difficulties of the eight are LeetCode's own' holds each to the captured
 * pages of the list under `responses/` for the page that holds it (BACKLOG P2-298; P2-85 read 167 and 170 from one page before). So are
 * the flags of Premium-only since BACKLOG P2-379, held by the spec after it: 170 Premium-only, as the page of the problems 101 to 200
 * says — 841 said Premium-only until that item, where the page of 801 to 900 says free. The last spec's premise holds 167's and 170's to one page.
 */
const withDifficulties: ListedProblem[] = [
  problem('1', 'Two Sum', 'Easy'),
  problem('170', 'Two Sum III - Data structure design', 'Easy', true),
  problem('8', 'String to Integer (atoi)', 'Medium'),
  problem('653', 'Two Sum IV - Input Array Is a BST', 'Easy'),
  problem('167', 'Two Sum II - Input Array Is Sorted', 'Medium'),
  problem('841', 'Keys and Rooms', 'Medium'),
  problem('85', 'Maximal Rectangle', 'Hard'),
  problem('4', 'Median of Two Sorted Arrays', 'Hard'),
];

// BACKLOG P1-3. A query that starts with a difficulty prefix — "e:", "m:" or "h:", as `parseSearchQuery` reads it (`query.test.ts`) —
// is matched among the problems LeetCode gives that difficulty alone, in every form a query takes: the prefix narrows first, and
// the number or the title is matched as it is over the whole list
describe('searchProblemList, with a difficulty prefix', () => {
  /** The ids of what `query` lists over the eight, at most 10 — the limit the command gives. */
  function of(query: string): string[] {
    return searchProblemList(withDifficulties, query, 10).map(problem => problem.questionId);
  }

  it('alone: every problem of that difficulty, lowest number first, and a Premium-only one like the others', () => {
    // The Premium-only one is 170, listed under `e:` like the others
    expect(of('m:')).toEqual(['8', '167', '841']);
    expect(of('e:')).toEqual(['1', '170', '653']);
    expect(of('h:')).toEqual(['4', '85']);
  });

  it('alone, at most the limit given', () => {
    expect(searchProblemList(withDifficulties, 'm:', 2).map(problem => problem.questionId)).toEqual(['8', '167']);
    expect(searchProblemList(withDifficulties, 'm:', 0)).toEqual([]);
  });

  it('before a title: the problems of that difficulty whose title contains the text, whatever the case, lowest number first', () => {
    // The list holds 170, 8 and 653 before 167; of the four "Two Sum" titles only Two Sum II is Medium
    expect(of('m: two sum')).toEqual(['167']);
    expect(of('e: TWO SUM')).toEqual(['1', '170', '653']);
    expect(of('h: two sum')).toEqual([]);
    // A title that no problem of the difficulty has: nothing
    expect(of('h: keys')).toEqual([]);
  });

  // BACKLOG P2-56. The title's words apart, as without the prefix: matched among the problems of the difficulty alone
  it('before a title typed with its words apart: the problems of that difficulty whose title holds them in the order typed', () => {
    // "Two Sum II - Input Array Is Sorted" (Medium) and "Two Sum IV - Input is a BST" (Easy) hold "two" and then "input"
    expect(of('two input')).toEqual(['167', '653']);
    expect(of('m: two input')).toEqual(['167']);
    expect(of('e: two input')).toEqual(['653']);
    expect(of('h: two input')).toEqual([]);
    // "Median of Two Sorted Arrays" is the Hard problem 4, and "Two Sum II - Input Array Is Sorted" the Medium 167: the prefix tells them apart
    expect(of('two sorted')).toEqual(['4', '167']);
    expect(of('h: two sorted')).toEqual(['4']);
    expect(of('m: two sorted')).toEqual(['167']);
    expect(of('e: two sorted')).toEqual([]);
    // Out of the titles' order: nothing
    expect(of('input two')).toEqual([]);
    expect(of('m: input two')).toEqual([]);
  });

  it('before a number: the problems of that difficulty whose id starts with it', () => {
    // 8 is Medium and 4 is Hard: neither is listed under the other prefix
    expect(of('h: 8')).toEqual(['85']);
    expect(of('m: 4')).toEqual([]);
    expect(of('e: 65')).toEqual(['653']);
  });

  it('before "number. title": the difficulty\'s title matches whose id starts with the number, and nothing when none does', () => {
    expect(of('m: 16. two sum')).toEqual(['167']);
    // No Medium id starts with 7, and no Easy id starting with 7 has "two sum" in its title: nothing — the fallback that listed the
    // difficulty's title matches, whatever their number, is gone (BACKLOG INFRA-34b)
    expect(of('m: 7. keys')).toEqual([]);
    expect(of('e: 7. two sum')).toEqual([]);
    // The Hard problem 4 is "Median of Two Sorted Arrays", and no Medium problem's title holds "median": nothing
    expect(of('m: 4. median')).toEqual([]);
  });

  it('whatever the case of the letter, with no space after the colon, and around whitespace', () => {
    expect(of('M:')).toEqual(['8', '167', '841']);
    expect(of('H: 8')).toEqual(['85']);
    expect(of('  m:two sum ')).toEqual(['167']);
  });

  // The prefix names a difficulty by a letter; in what case LeetCode sends the difficulty is its own
  it('whatever the case LeetCode spells the difficulty in', () => {
    const spelled = [...withDifficulties, problem('303', 'Range Sum Query - Immutable', 'medium')];

    expect(searchProblemList(spelled, 'm:', 10).map(problem => problem.questionId)).toEqual(['8', '167', '303', '841']);
  });

  it('leaves the list as it is', () => {
    of('m:');
    of('e: sum');
    of('h: 8');

    expect(withDifficulties.map(problem => problem.questionId)).toEqual(['1', '170', '8', '653', '167', '841', '85', '4']);
  });

  // BACKLOG P2-298. The list is written by hand, so its difficulties are held to LeetCode's for every problem of it that the captured pages of
  // the list hold — all eight: 1, 4 and 8 on the page of the problems 1 to 100, 167 and 170 on that of 101 to 200, 653 on that of 601 to 700
  // and 841 on that of 801 to 900 —, as `leetcodeCrawler.network.test.ts` holds its lists. Which they are is stated first, so that a reading
  // that found none could not pass (sorted: the list is in no order of its own)
  it("the difficulties of the eight are LeetCode's own: every problem of the list that the captured pages hold has the difficulty they give it", () => {
    const onThePages = withDifficulties.filter(problem => capturedDifficulties.has(problem.questionId));
    expect(onThePages.map(problem => problem.questionId).sort()).toEqual(['1', '167', '170', '4', '653', '8', '841', '85']);
    for (const problem of onThePages) {
      expect(problem.difficulty, problem.questionId).toBe(capturedDifficulties.get(problem.questionId));
    }
  });

  // BACKLOG P2-379. The same eight for whether LeetCode makes the problem Premium-only: the list's flags are LeetCode's own too, held to the captured
  // pages for every problem of them that they hold — all eight, on the pages named above. Which the pages give Premium-only is stated first, so that
  // the reading is of some and not of none: 841 said Premium-only until that item, where the page of the problems 801 to 900 says free
  it("the flags of Premium-only of the eight are LeetCode's own: every problem the captured pages hold has the flag they give it", () => {
    const onThePages = withDifficulties.filter(problem => capturedPaidOnly.has(problem.questionId));
    expect(onThePages.map(problem => problem.questionId).sort()).toEqual(['1', '167', '170', '4', '653', '8', '841', '85']);
    expect(onThePages.filter(problem => capturedPaidOnly.get(problem.questionId)).map(problem => problem.questionId).sort()).toEqual(['170']);
    for (const problem of onThePages) {
      expect(problem.paidOnly, problem.questionId).toBe(capturedPaidOnly.get(problem.questionId));
    }
  });

  // LeetCode's own values, as it sent them: a captured page of its list, the problems 101 to 200
  it("on a captured page of LeetCode's list, each prefix lists the problems LeetCode gives that difficulty: every one, and no other", () => {
    const entries: ListedProblem[] = listPage.data.problemsetQuestionList.questions.map(
      ({ frontendQuestionId: questionId, title, titleSlug, difficulty, paidOnly }) => ({ questionId, title, titleSlug, difficulty, paidOnly }));
    // The premise: the page holds all three difficulties, each spelled with a capital letter, and 167 and 170 as the eight above say
    expect([...new Set(entries.map(entry => entry.difficulty))].sort()).toEqual(['Easy', 'Hard', 'Medium']);
    for (const id of ['167', '170']) {
      const captured = entries.find(entry => entry.questionId === id);
      const eight = withDifficulties.find(problem => problem.questionId === id);
      expect(captured && [captured.difficulty, captured.paidOnly], id).toEqual(eight && [eight.difficulty, eight.paidOnly]);
    }

    for (const [prefix, spelled] of [['e:', 'Easy'], ['m:', 'Medium'], ['h:', 'Hard']] as const) {
      const expected = entries.filter(entry => entry.difficulty === spelled).map(entry => Number(entry.questionId)).sort((a, b) => a - b);
      expect(expected.length).toBeGreaterThan(0);
      const listed = (limit: number) => searchProblemList(entries, prefix, limit).map(entry => Number(entry.questionId));
      expect(listed(1000), prefix).toEqual(expected);
      expect(listed(10), `${prefix}, at most 10`).toEqual(expected.slice(0, 10));
    }
  });
});
