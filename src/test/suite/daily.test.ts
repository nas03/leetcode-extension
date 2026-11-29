/**
 * Drives "LeetCode: Fetch Daily Problem" inside VS Code: what the command runs, with the real crawler and the
 * real `fetchAndInsert`, on a transport that answers like LeetCode and never leaves the machine. The editor is
 * the active one, as for the user. Nothing here reaches LeetCode or waits for user input (CLAUDE.md, "UI seam");
 * the messages are recorded, not shown.
 */
import * as assert from 'assert';
import * as vscode from 'vscode';
import { DailyCommandDeps, fetchDailyProblem } from '../../daily';
import { LeetCodeCrawler } from '../../leetcodeCrawler';

/**
 * `data` of LeetCode's answer to the challenge lookup: today's challenge is "Pascal's Triangle", a problem whose
 * slug is not what its title would give. Not captured (src/test/unit/daily.test.ts).
 */
const dailyChallenge = {
    activeDailyCodingChallengeQuestion: { question: { questionId: '118', title: "Pascal's Triangle", titleSlug: 'pascals-triangle' } },
};

/** `data` of LeetCode's answer to the problem query: a small problem. */
const problem = {
    question: {
        questionId: '118',
        title: "Pascal's Triangle",
        difficulty: 'Easy',
        content: '<p>Given an integer <code>numRows</code>, return the first numRows of Pascal\'s triangle.</p>',
        codeSnippets: [{ lang: 'Python3', langSlug: 'python3', code: 'class Solution:\n    def generate(self, numRows: int) -> List[List[int]]:\n        ' }],
        // A field the query asks for since BACKLOG P1-10a. Not captured either
        topicTags: [{ name: 'Array' }, { name: 'Dynamic Programming' }],
    },
};

/** One request as the crawler sent it. */
interface Request {
    query: string;
    variables: Record<string, unknown>;
}

/** What the command was asked to show. */
interface Shown {
    information: string[];
    errors: string[];
}

function nothingShown(): Shown {
    return { information: [], errors: [] };
}

/** A crawler whose transport records every request and answers like LeetCode, or rejects with `rejection` when given one. */
function crawlerOn(requests: Request[], rejection?: Error): LeetCodeCrawler {
    return new LeetCodeCrawler({
        transport: async (query, variables) => {
            requests.push({ query, variables });
            if (rejection !== undefined) {
                throw rejection;
            }
            return { data: query.includes('activeDailyCodingChallengeQuestion') ? dailyChallenge : problem };
        },
    });
}

/** `deps` that record the messages instead of showing them. The progress is VS Code's own, as the command shows it. */
function recording(shown: Shown): DailyCommandDeps {
    return {
        showErrorMessage: (message) => { shown.errors.push(message); },
        showInformationMessage: (message) => { shown.information.push(message); },
    };
}

suite('LeetCode: Fetch Daily Problem', () => {
    // No dirty untitled editor is left open for later tests.
    teardown(async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    });

    // Untitled: needs no workspace and writes nothing to disk. Shown, so it is the active editor the command inserts into.
    async function openDocument() {
        const document = await vscode.workspace.openTextDocument({ language: 'python', content: 'x = 1\n' });
        await vscode.window.showTextDocument(document);
        return document;
    }

    test('inserts today\'s challenge at the top of the active file, the way a picked problem is inserted', async () => {
        const document = await openDocument();
        const shown = nothingShown();
        const requests: Request[] = [];

        await fetchDailyProblem(crawlerOn(requests), recording(shown));

        // Two requests: which problem today's challenge is, then that problem by LeetCode's own slug
        // (not "pascal-s-triangle", the one its title would give)
        assert.deepStrictEqual(requests.map(request => request.variables), [{}, { titleSlug: 'pascals-triangle' }]);
        // The document afterwards, line by line: the inserted text, then the line the document started with. The header
        // names the topics and the URL too (BACKLOG P1-10b)
        assert.deepStrictEqual(document.getText().split(/\r?\n/), [
            'r"""',
            "Pascal's Triangle",
            'LeetCode 118 - Difficulty: Easy',
            'Topics: Array, Dynamic Programming',
            'URL: https://leetcode.com/problems/pascals-triangle/',
            '',
            "Given an integer 'numRows', return the first numRows of Pascal's triangle.",
            '"""',
            '',
            'class Solution:',
            '    def generate(self, numRows: int) -> List[List[int]]:',
            '        ',
            'x = 1',
            '',
        ]);
        assert.deepStrictEqual(shown.information, ["Successfully fetched problem: Pascal's Triangle (Easy)"]);
        assert.deepStrictEqual(shown.errors, []);
    });

    test('when LeetCode cannot say which problem it is, it reports the cause and inserts nothing', async () => {
        const document = await openDocument();
        const shown = nothingShown();
        const requests: Request[] = [];

        await fetchDailyProblem(crawlerOn(requests, new Error('Network Error')), recording(shown));

        // The lookup failed, so the problem was never asked for
        assert.deepStrictEqual(requests.length, 1);
        assert.strictEqual(document.getText(), 'x = 1\n');
        assert.deepStrictEqual(shown.errors, ['Error: Could not reach LeetCode (Network Error). Check your internet connection, then try again.']);
        assert.deepStrictEqual(shown.information, []);
    });

    test('with no file open, it reports that before LeetCode is asked', async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
        const shown = nothingShown();
        const requests: Request[] = [];

        await fetchDailyProblem(crawlerOn(requests), recording(shown));

        assert.deepStrictEqual(requests, []);
        assert.deepStrictEqual(shown.errors, ['No active editor found. Please open a file first.']);
        assert.deepStrictEqual(shown.information, []);
    });
});
