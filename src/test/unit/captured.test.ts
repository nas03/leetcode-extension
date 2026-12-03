import { describe, expect, it } from 'vitest';
import { captured, capturedCrawler } from '../suite/captured';
import rotateArrayResponse from './responses/live-examples-rotate-array.json';
import twoSumResponse from './responses/live-examples-two-sum.json';
// Captured from LeetCode and copied byte for byte into src/test/unit/responses/: the answers to the examples query of Two Sum (2026-11-30) and
//   of Rotate Array (2026-12-01), HTTP 200 both — src/test/unit/examples.test.ts names the captures and their days. Each by its source, as
//   CLAUDE.md's "Network" convention asks (BACKLOG P2-299, P2-398): both a human's, made with a script of .claude/loop/live-capture/,
//   unauthenticated — live-examples-two-sum.json with capture2.mjs (BACKLOG P2-87's record), live-examples-rotate-array.json with capture3.mjs
//   (BACKLOG P2-182's)

// BACKLOG P2-195. The suite's one reader of LeetCode's captured answers, `src/test/suite/captured.ts`: `captured(file)` and `capturedCrawler(slug)`,
// which `acceptance.test.ts`, `debugExamples.test.ts` and `runExamples.test.ts` ask instead of a helper of their own. The module is run from two
// places: by the suite from `out/test/suite`, and here from `src/test/suite`. Both are three folders under the repository, so the one root serves
// both. Seen here is the half run from `src/`; that the suite reads every capture it names through the module is `npm run test:ext`'s to show.

describe("captured: the suite's one reader of LeetCode's captured answers (BACKLOG P2-195)", () => {
  it('reads a capture by the name of its file, parsed, as the unit specs import it', () => {
    expect(captured('live-examples-two-sum.json')).toEqual(twoSumResponse);
    expect(captured('live-examples-rotate-array.json')).toEqual(rotateArrayResponse);
  });

  // Two slugs, and each capture's test cases written out: a crawler on one capture for every slug hands one of the two another's cases
  it("makes a crawler on the capture of a problem's examples, each slug its own, which fetchExamples resolves with", async () => {
    const twoSum = await capturedCrawler('two-sum').fetchExamples('two-sum');
    const rotate = await capturedCrawler('rotate-array').fetchExamples('rotate-array');

    // Each as LeetCode wrote its test cases: an argument per line
    expect(twoSum.testcases).toEqual(['[2,7,11,15]', '9', '[3,2,4]', '6', '[3,3]', '6']);
    expect(rotate.testcases).toEqual(['[1,2,3,4,5,6,7]', '3', '[-1,-100,3,99]', '2']);
  });
});
