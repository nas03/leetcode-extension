import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it } from 'vitest';

/**
 * `leetcode.keepExamples` (BACKLOG P0-8b) where no other spec looks for it: what `package.json` contributes, where the
 * README documents it, and that every crawler the commands create reads it. What the setting does to a description is
 * in `src/test/unit/text/html.test.ts` and in `leetcodeCrawler.network.test.ts`; read from VS Code's configuration,
 * it is in `src/test/suite/extension.test.ts`.
 */

interface Manifest {
  contributes: { configuration?: { title: string; properties: Record<string, unknown> } };
}

// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const root = resolve(__dirname, '..', '..', '..');
const read = (file: string): string => readFileSync(resolve(root, file), 'utf8');
const manifest = JSON.parse(read('package.json')) as Manifest;
const property = (): Record<string, unknown> | undefined =>
  manifest.contributes.configuration?.properties['leetcode.keepExamples'] as Record<string, unknown> | undefined;

describe('leetcode.keepExamples', () => {
  // The settings editor offers what the type says and starts from the default: `true` here would turn the examples
  // back on for every user
  it('is contributed as a boolean setting that is off by default', () => {
    expect(property()).toEqual({ type: 'boolean', default: false, description: expect.any(String) });
  });

  it('is documented in the README, with the default package.json declares', () => {
    const row = read('README.md').split('\n').find((line) => line.startsWith('| `leetcode.keepExamples`'));

    expect(row, 'the row of `leetcode.keepExamples` in README.md').toBeDefined();
    expect(row).toContain(`| \`${property()?.default}\` |`);
  });

  // The crawlers are created inside `activate`, where no test reaches. One made without the reader would remove the
  // examples whatever the setting says, and nothing else would notice
  it('is read by every crawler the commands create', () => {
    const crawlers = read('src/extension.ts').match(/new LeetCodeCrawler\([^)]*\)/g) ?? [];

    expect(crawlers.length).toBeGreaterThan(0);
    for (const crawler of crawlers) {
      expect(crawler).toBe('new LeetCodeCrawler({ keepExamples })');
    }
  });
});
