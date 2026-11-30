/**
 * An ES2022 feature the extension code relies on at run time, measured in the VS Code that runs it.
 * `Error.cause` came with ES2022: P0-2 started using it, and `LeetCodeError` keeps the failed request in it.
 * Vitest runs that code under the newest Node; `npm run test:ext:floor` is the only run on the oldest VS Code the
 * extension declares, whose extension host has an older Node (16.14.2 in VS Code 1.74.0). No network: the
 * transport that fails is injected (CLAUDE.md, "UI seam").
 */
import * as assert from 'assert';
import { LeetCodeError } from '../../leetcodeApi';
import { LeetCodeCrawler } from '../../leetcodeCrawler';
import { noWait } from '../unit/fixtures';

suite('LeetCodeError', () => {
    test('keeps the failed request as `cause` of the error a fetch rejects with', async () => {
        // The message is the unit specs' concern (src/test/unit/leetcodeApi.test.ts); this is about `cause`.
        const rejection = new Error('socket hang up');
        const crawler = new LeetCodeCrawler({
            transport: async () => {
                throw rejection;
            },
            // A failure that may pass is tried three times (BACKLOG P1-7): here without the waits between
            wait: noWait,
        });

        await assert.rejects(crawler.fetchProblem(1, 'Two Sum', 'two-sum'), (error: unknown) => {
            assert.ok(error instanceof LeetCodeError, `a LeetCodeError, not ${typeof error}`);
            assert.strictEqual(error.cause, rejection);
            return true;
        });
    });
});
