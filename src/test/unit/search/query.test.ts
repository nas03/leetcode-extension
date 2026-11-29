import { describe, expect, it } from 'vitest';
import { parseSearchQuery } from '../../../search/query';

describe('parseSearchQuery', () => {
  it('reads a number alone as a number prefix, without title text', () => {
    expect(parseSearchQuery('8')).toEqual({ numberPrefix: '8', searchQuery: '' });
    expect(parseSearchQuery('841.')).toEqual({ numberPrefix: '841', searchQuery: '' });
  });

  it('reads "number. title" as both', () => {
    expect(parseSearchQuery('1. Two Sum')).toEqual({ numberPrefix: '1', searchQuery: 'Two Sum' });
    // The dot is optional, and so is the space after it
    expect(parseSearchQuery('1 Two Sum')).toEqual({ numberPrefix: '1', searchQuery: 'Two Sum' });
    expect(parseSearchQuery('1.Two Sum')).toEqual({ numberPrefix: '1', searchQuery: 'Two Sum' });
  });

  it('keeps a query that does not start with a digit as the title, as typed', () => {
    expect(parseSearchQuery('Two Sum')).toEqual({ numberPrefix: null, searchQuery: 'Two Sum' });
    expect(parseSearchQuery('two sum')).toEqual({ numberPrefix: null, searchQuery: 'two sum' });
    // Digits inside a title are not a number prefix
    expect(parseSearchQuery('LCP 06')).toEqual({ numberPrefix: null, searchQuery: 'LCP 06' });
    expect(parseSearchQuery('')).toEqual({ numberPrefix: null, searchQuery: '' });
  });

  it('ignores whitespace around the query', () => {
    expect(parseSearchQuery('  841. Keys and Rooms  ')).toEqual({ numberPrefix: '841', searchQuery: 'Keys and Rooms' });
    expect(parseSearchQuery('  8  ')).toEqual({ numberPrefix: '8', searchQuery: '' });
  });

  // Used to be read as the number 3 followed by the title "Sum" (a pinned KNOWN QUIRK until P0-10a), so that the search
  // asked LeetCode for "Sum" and kept the problems whose number starts with 3
  it('reads a title that starts with digits as the title: "3Sum" is neither the number 3 nor "Sum"', () => {
    expect(parseSearchQuery('3Sum')).toEqual({ numberPrefix: null, searchQuery: '3Sum' });
    expect(parseSearchQuery('1-bit and 2-bit Characters')).toEqual({ numberPrefix: null, searchQuery: '1-bit and 2-bit Characters' });
    // After the number, the title may start with digits as well
    expect(parseSearchQuery('15. 3Sum')).toEqual({ numberPrefix: '15', searchQuery: '3Sum' });
    expect(parseSearchQuery('15 3Sum')).toEqual({ numberPrefix: '15', searchQuery: '3Sum' });
  });
});
