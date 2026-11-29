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

  // KNOWN QUIRK (pinned, not endorsed): "3Sum" is read as the number 3 followed by the title "Sum", so the search
  // asks LeetCode for "Sum" and keeps the problems whose number starts with 3 (P0-10).
  it('splits "3Sum" into a number and a title', () => {
    expect(parseSearchQuery('3Sum')).toEqual({ numberPrefix: '3', searchQuery: 'Sum' });
  });
});
