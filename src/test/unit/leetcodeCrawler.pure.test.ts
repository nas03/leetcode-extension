import { describe, expect, it } from 'vitest';
import { LeetCodeCrawler } from '../../leetcodeCrawler';

/**
 * nameToSlug is `private` on LeetCodeCrawler. It is a pure string transform, so
 * the tests reach it through a narrow structural cast instead of widening the
 * product API. (uncommentClassDefinitions, the crawler's other private transform,
 * moved to src/text/python.ts and is tested in text/python.test.ts.)
 */
interface PureInternals {
  nameToSlug(name: string): string;
}
const internals = (): PureInternals => new LeetCodeCrawler() as unknown as PureInternals;

describe('nameToSlug', () => {
  it('lowercases, replaces non-alphanumerics with dashes and trims dashes', () => {
    const c = internals();
    expect(c.nameToSlug('Two Sum')).toBe('two-sum');
    expect(c.nameToSlug('String to Integer (atoi)')).toBe('string-to-integer-atoi');
    expect(c.nameToSlug('  Binary Tree Inorder Traversal ')).toBe('binary-tree-inorder-traversal');
  });
});
