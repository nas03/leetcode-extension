import { describe, expect, it } from 'vitest';
import { parseSearchQuery } from '../../../search/query';

// BACKLOG P1-3. A query may start with a difficulty prefix — "e:", "m:" or "h:" —, which the last three specs read; every
// other one states what a query without the prefix is split into, `difficulty: null` among it
describe('parseSearchQuery', () => {
  it('reads a number alone as a number prefix, without title text', () => {
    expect(parseSearchQuery('8')).toEqual({ difficulty: null, numberPrefix: '8', searchQuery: '' });
    expect(parseSearchQuery('841.')).toEqual({ difficulty: null, numberPrefix: '841', searchQuery: '' });
  });

  it('reads "number. title" as both', () => {
    expect(parseSearchQuery('1. Two Sum')).toEqual({ difficulty: null, numberPrefix: '1', searchQuery: 'Two Sum' });
    // The dot is optional, and so is the space after it
    expect(parseSearchQuery('1 Two Sum')).toEqual({ difficulty: null, numberPrefix: '1', searchQuery: 'Two Sum' });
    expect(parseSearchQuery('1.Two Sum')).toEqual({ difficulty: null, numberPrefix: '1', searchQuery: 'Two Sum' });
  });

  it('keeps a query that does not start with a digit as the title, as typed', () => {
    expect(parseSearchQuery('Two Sum')).toEqual({ difficulty: null, numberPrefix: null, searchQuery: 'Two Sum' });
    expect(parseSearchQuery('two sum')).toEqual({ difficulty: null, numberPrefix: null, searchQuery: 'two sum' });
    // Digits inside a title are not a number prefix
    expect(parseSearchQuery('LCP 06')).toEqual({ difficulty: null, numberPrefix: null, searchQuery: 'LCP 06' });
    expect(parseSearchQuery('')).toEqual({ difficulty: null, numberPrefix: null, searchQuery: '' });
  });

  // BACKLOG P2-43. The list pads an id to four digits ("0841. Keys and Rooms"), and a number typed back so is the number
  it('strips leading zeros from a number prefix; a run of zeros stays one "0"', () => {
    expect(parseSearchQuery('0841')).toEqual({ difficulty: null, numberPrefix: '841', searchQuery: '' });
    expect(parseSearchQuery('0001. Two Sum')).toEqual({ difficulty: null, numberPrefix: '1', searchQuery: 'Two Sum' });
    expect(parseSearchQuery('m: 008')).toEqual({ difficulty: 'medium', numberPrefix: '8', searchQuery: '' });
    // A zero inside the number is kept
    expect(parseSearchQuery('0101')).toEqual({ difficulty: null, numberPrefix: '101', searchQuery: '' });
    expect(parseSearchQuery('0')).toEqual({ difficulty: null, numberPrefix: '0', searchQuery: '' });
    expect(parseSearchQuery('0000')).toEqual({ difficulty: null, numberPrefix: '0', searchQuery: '' });
  });

  it('ignores whitespace around the query', () => {
    expect(parseSearchQuery('  841. Keys and Rooms  ')).toEqual({ difficulty: null, numberPrefix: '841', searchQuery: 'Keys and Rooms' });
    expect(parseSearchQuery('  8  ')).toEqual({ difficulty: null, numberPrefix: '8', searchQuery: '' });
  });

  // Used to be read as the number 3 followed by the title "Sum" (a pinned KNOWN QUIRK until P0-10a), so that the search
  // asked LeetCode for "Sum" and kept the problems whose number starts with 3
  it('reads a title that starts with digits as the title: "3Sum" is neither the number 3 nor "Sum"', () => {
    expect(parseSearchQuery('3Sum')).toEqual({ difficulty: null, numberPrefix: null, searchQuery: '3Sum' });
    expect(parseSearchQuery('1-bit and 2-bit Characters')).toEqual({ difficulty: null, numberPrefix: null, searchQuery: '1-bit and 2-bit Characters' });
    // After the number, the title may start with digits as well
    expect(parseSearchQuery('15. 3Sum')).toEqual({ difficulty: null, numberPrefix: '15', searchQuery: '3Sum' });
    expect(parseSearchQuery('15 3Sum')).toEqual({ difficulty: null, numberPrefix: '15', searchQuery: '3Sum' });
  });

  it('reads a leading "e:", "m:" or "h:" as the difficulty, and what follows as it would read it alone', () => {
    // Alone: every problem of that difficulty
    expect(parseSearchQuery('e:')).toEqual({ difficulty: 'easy', numberPrefix: null, searchQuery: '' });
    expect(parseSearchQuery('m:')).toEqual({ difficulty: 'medium', numberPrefix: null, searchQuery: '' });
    expect(parseSearchQuery('h:')).toEqual({ difficulty: 'hard', numberPrefix: null, searchQuery: '' });
    // A number
    expect(parseSearchQuery('h: 4')).toEqual({ difficulty: 'hard', numberPrefix: '4', searchQuery: '' });
    // A title
    expect(parseSearchQuery('e: two sum')).toEqual({ difficulty: 'easy', numberPrefix: null, searchQuery: 'two sum' });
    // "number. title", in each of its spellings
    expect(parseSearchQuery('m: 1. Two Sum')).toEqual({ difficulty: 'medium', numberPrefix: '1', searchQuery: 'Two Sum' });
    expect(parseSearchQuery('m:1 Two Sum')).toEqual({ difficulty: 'medium', numberPrefix: '1', searchQuery: 'Two Sum' });
  });

  it('reads the prefix whatever the case of its letter, with no space after the colon, and around whitespace', () => {
    expect(parseSearchQuery('M: TWO SUM')).toEqual({ difficulty: 'medium', numberPrefix: null, searchQuery: 'TWO SUM' });
    expect(parseSearchQuery('E:sum')).toEqual({ difficulty: 'easy', numberPrefix: null, searchQuery: 'sum' });
    expect(parseSearchQuery('  h:  841. Keys and Rooms  ')).toEqual({ difficulty: 'hard', numberPrefix: '841', searchQuery: 'Keys and Rooms' });
  });

  // A title is searched for as typed. The prefix is one of the three letters and a colon, at the start of the query: nothing else
  // that looks like it takes a difficulty away from a title
  it('a query that names no difficulty has none', () => {
    expect(parseSearchQuery('median')).toEqual({ difficulty: null, numberPrefix: null, searchQuery: 'median' });
    expect(parseSearchQuery('hard:')).toEqual({ difficulty: null, numberPrefix: null, searchQuery: 'hard:' });
    expect(parseSearchQuery('x: two sum')).toEqual({ difficulty: null, numberPrefix: null, searchQuery: 'x: two sum' });
    // In the middle of a query it is text
    expect(parseSearchQuery('two m: sum')).toEqual({ difficulty: null, numberPrefix: null, searchQuery: 'two m: sum' });
  });
});
