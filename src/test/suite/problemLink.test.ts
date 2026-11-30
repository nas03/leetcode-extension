/**
 * BACKLOG P1-10c. What a command finds a problem's link from (P1-10d), inside VS Code and as a command leaves it: a
 * document the daily command inserted a problem into, and the crawler that command ran with. Nothing here reaches LeetCode
 * or waits for user input (CLAUDE.md, "UI seam"); the messages are recorded, not shown.
 */
import * as assert from 'assert';
import * as vscode from 'vscode';
import { fetchDailyProblem } from '../../daily';
import { LeetCodeCrawler } from '../../leetcodeCrawler';
import { docstringUrl } from '../../text/python';
import { twoSumQuestion } from '../unit/fixtures';

const twoSumUrl = 'https://leetcode.com/problems/two-sum/';

/** A crawler whose transport answers like LeetCode and never leaves the machine: today's challenge is Two Sum. */
function crawlerOnDailyTwoSum(): LeetCodeCrawler {
    const challenge = { activeDailyCodingChallengeQuestion: { question: { questionId: '1', title: 'Two Sum', titleSlug: 'two-sum' } } };
    return new LeetCodeCrawler({ transport: async (query) => ({ data: query.includes('activeDailyCodingChallengeQuestion') ? challenge : { question: twoSumQuestion } }) });
}

suite('what a problem\'s link is found from (BACKLOG P1-10c)', () => {
    // No dirty untitled editor is left open for later tests.
    teardown(async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    });

    test('after the daily command inserted a problem, its URL is read back from the document — one with CRLF line endings too — and the crawler remembers the problem', async () => {
        // Opened with Windows line endings: what the document hands back after an edit is VS Code's to say, so it is read
        // here rather than assumed from the unit specs (which state CRLF by hand)
        const document = await vscode.workspace.openTextDocument({ language: 'python', content: 'x = 1\r\ny = 2\r\n' });
        await vscode.window.showTextDocument(document);
        const crawler = crawlerOnDailyTwoSum();
        const shown: string[] = [];

        await fetchDailyProblem(crawler, {
            showErrorMessage: (message) => { shown.push(`Error: ${message}`); },
            showInformationMessage: (message) => { shown.push(message); },
        });

        assert.deepStrictEqual(shown, ['Successfully fetched problem: Two Sum (Easy)']);
        // The insert goes in with `\n`. What VS Code hands back is stated here on its text: the inserted lines end in CRLF
        // — a document's `eol` would say only how it was opened —, and no line ends in a lone LF
        assert.ok(document.getText().startsWith('r"""\r\nTwo Sum\r\n'), 'the inserted lines end in CRLF');
        assert.strictEqual(/(^|[^\r])\n/.test(document.getText()), false, 'no line of the document ends in a lone LF');
        assert.strictEqual(docstringUrl(document.getText()), twoSumUrl);
        assert.strictEqual(crawler.lastFetchedProblem()?.url, twoSumUrl);
    });
});
