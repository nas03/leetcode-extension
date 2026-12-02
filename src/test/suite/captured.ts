/**
 * LeetCode's captured answers for the suite's spec files (`src/test/unit/responses/`), read by the name of the capture (BACKLOG P2-195): one
 * reader for `acceptance.test.ts`, `debugExamples.test.ts` and `runExamples.test.ts`, which each had a helper of its own. The captures are the unit
 * specs' too, which import them as modules.
 * A module of its own, not a spec file, as `fakeList.ts` is (BACKLOG P2-44), so that `src/test/suite/index.ts` does not load it: a spec file
 * imported by another would have mocha register its suites twice.
 */
import * as fs from 'fs';
import * as path from 'path';
import { LeetCodeCrawler } from '../../leetcodeCrawler';

// Three folders up from both places this module runs from: `out/test/suite`, where the suite loads it, and `src/test/suite`, where a unit spec
// does (`src/test/unit/captured.test.ts`)
const captures = path.resolve(__dirname, '../../../src/test/unit/responses');

/** A captured answer of LeetCode (`src/test/unit/responses/<file>`), parsed: what a unit spec imports as a module, read here by the file's name. */
export function captured(file: string): unknown {
  return JSON.parse(fs.readFileSync(path.join(captures, file), 'utf8'));
}

/** LeetCode as far as `fetchExamples` asks of it: a crawler whose transport answers every request with the capture of a problem's examples (`live-examples-<slug>.json`). */
export function capturedCrawler(slug: string): LeetCodeCrawler {
  return new LeetCodeCrawler({ transport: async () => captured(`live-examples-${slug}.json`) });
}
