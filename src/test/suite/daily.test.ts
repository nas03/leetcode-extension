/**
 * Drives "LeetCode: Fetch Daily Problem" inside VS Code: what the command runs, with the real `fetchAndInsert`. The
 * first suite has the real crawler too, on a transport that answers like LeetCode and never leaves the machine, and the
 * editor is the active one, as for the user. The suite after it replaces the crawler by one that records the language it
 * is asked for, and the last reads the setting `leetcode.language` from VS Code. Nothing here reaches LeetCode or waits
 * for user input (CLAUDE.md, "UI seam"); the messages are recorded, not shown.
 */
import * as assert from 'assert';
import * as vscode from 'vscode';
import { DailyCommandDeps, fetchDailyProblem } from '../../daily';
import { outputPanelMessage } from '../../fetchAndInsert';
import { LeetCodeCrawler, LeetCodeProblem } from '../../leetcodeCrawler';
import { AUTO, unsupportedLanguageMessage } from '../../text/languages';
import { formatProblemContent } from '../../text/python';
import { noWait } from '../unit/fixtures';
import { inLineEndingsOf } from './everyOS';
import { withOutputChannel } from './outputPanel';
import { openUntitled } from './untitled';

// BACKLOG P1-1e. The first suite and the last give no reader of `leetcode.language` in their specs, so the command's own reads VS
// Code, where the setting is at `auto` unless a test wrote it. The last suite writes one and puts it back in its teardown: a run
// stopped in between would leave it in the profile the runs share, and the next run would fetch in it, or — a value that names
// none — fetch nothing. So the run starts from the default, whatever an earlier run left: a hook at the root of a file runs before
// the first test of the run, whichever file holds it (measured in VS Code 1.148.0: one in the last file, writing a language, made
// four specs of the first and the third file fail). `pickProblem.test.ts` has one too, for the same reason, and in one run they
// repeat each other; this one keeps the specs of this file right should that one go. (`suiteSetup` is this interface's root hook:
// `before` is typed, and not defined here)
suiteSetup(async () => {
    await vscode.workspace.getConfiguration('leetcode').update('language', undefined, vscode.ConfigurationTarget.Global);
});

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

/**
 * `data` of an answer to the problem query with Java's starter alone: the same problem. Asked for Python3, the crawler finds no
 * starter in it and reports the problem as having none. Not captured either.
 */
const javaProblem = {
    question: {
        ...problem.question,
        codeSnippets: [{ lang: 'Java', langSlug: 'java', code: 'class Solution {\n    public List<List<Integer>> generate(int numRows) {\n        ' }],
    },
};

/**
 * "Pascal's Triangle" as a problem the crawler resolved with — what the answer `problem` above builds —, for a crawler of the
 * test's. Python3 whatever language the command asked for: the answer is the test's, and what the command asked for is the
 * second suite's.
 */
const resolved: LeetCodeProblem = {
    title: "Pascal's Triangle",
    description: "Given an integer 'numRows', return the first numRows of Pascal's triangle.",
    difficulty: 'Easy',
    codeSnippet: 'class Solution:\n    def generate(self, numRows: int) -> List[List[int]]:\n        ',
    problemNumber: 118,
    topics: ['Array', 'Dynamic Programming'],
    url: 'https://leetcode.com/problems/pascals-triangle/',
    showHeader: true,
    language: 'python3',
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

/** A crawler whose transport records every request and answers like LeetCode — with `answer` to the problem query —, or rejects with `rejection` when given one. */
function crawlerOn(requests: Request[], rejection?: Error, answer = problem): LeetCodeCrawler {
    return new LeetCodeCrawler({
        transport: async (query, variables) => {
            requests.push({ query, variables });
            if (rejection !== undefined) {
                throw rejection;
            }
            return { data: query.includes('activeDailyCodingChallengeQuestion') ? dailyChallenge : answer };
        },
        // A failure that may pass is tried three times (BACKLOG P1-7): here without the waits between
        wait: noWait,
    });
}

/** A crawler that never reaches LeetCode: it records the language it was asked for in `asked` and resolves with `resolved`. */
function crawlerAskedIn(asked: (string | undefined)[]): Pick<LeetCodeCrawler, 'fetchDailyProblem'> {
    return {
        fetchDailyProblem: async (language) => {
            asked.push(language);
            return resolved;
        },
    };
}

/** `deps` that record the messages instead of showing them. The progress is VS Code's own, as the command shows it. */
function recording(shown: Shown): DailyCommandDeps {
    return {
        showErrorMessage: (message) => { shown.errors.push(message); },
        showInformationMessage: (message) => { shown.information.push(message); },
    };
}

/**
 * A progress indicator of the test's, in place of VS Code's notification: it runs the task at once and counts how often. A run
 * under one is what a fetch looks like; the command reports a missing file and a bad setting without any.
 */
function progressCounted(runs: { runs: number }): NonNullable<DailyCommandDeps['withProgress']> {
    return (task) => {
        runs.runs++;
        return task({ report: () => undefined });
    };
}

// Untitled: needs no workspace and writes nothing to disk. Shown, so it is the active editor the command reads and inserts into. Opened through
// `openUntitled`, which reads the document back and opens again where VS Code gave another (CLAUDE.md, Gotchas; BACKLOG P2-201a)
async function openDocument(language: string = 'python') {
    const document = await openUntitled(language, 'x = 1\n');
    await vscode.window.showTextDocument(document);
    return document;
}

suite('LeetCode: Fetch Daily Problem', () => {
    // No dirty untitled editor is left open for later tests.
    teardown(async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    });

    // The file is Python's and the setting is at `auto` in VS Code, as the root hook at the top of this file sees to: so the language
    // is the file's, Python3 (BACKLOG P1-1e; the language is the second suite's)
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

    // BACKLOG P1-4b. Run twice in one file, the command writes today's challenge once: the second run finds the docstring at the top of the file and
    // replaces it. The line under it is the user's by then and stays; the starter is not written again. What is replaced and where is the seam's
    // suite's (src/test/suite/fetchAndInsert.test.ts)
    test('run again in the file that holds today\'s challenge, it replaces the description: the starter is not written in twice', async () => {
        const document = await openDocument();
        const shown = nothingShown();

        await fetchDailyProblem(crawlerOn([]), recording(shown));
        await fetchDailyProblem(crawlerOn([]), recording(shown));

        // The document afterwards: what the first run wrote — unchanged
        assert.strictEqual(document.getText(), formatProblemContent(resolved) + 'x = 1\n');
        assert.deepStrictEqual(shown.information, [
            "Successfully fetched problem: Pascal's Triangle (Easy)",
            "Replaced the description of Pascal's Triangle (Easy). The code below it is unchanged, and the starter code was not written again.",
        ]);
        assert.deepStrictEqual(shown.errors, []);
    });

    // BACKLOG P1-1e. The file is Java's and the setting is at `auto` in VS Code: the language is the file's. LeetCode's answer
    // offers Java's starter alone, so the problem is in the file only because the command asked for Java: asked for Python3, as
    // before P1-1e, the crawler would report the problem as having no starter in it
    test("in a Java file, today's challenge goes in as Java: the description in a block comment, above Java's starter code", async () => {
        const document = await openDocument('java');
        assert.strictEqual(document.languageId, 'java', 'VS Code gives the document the language it was opened with');
        const shown = nothingShown();
        const requests: Request[] = [];

        await fetchDailyProblem(crawlerOn(requests, undefined, javaProblem), recording(shown));

        assert.deepStrictEqual(requests.map(request => request.variables), [{}, { titleSlug: 'pascals-triangle' }]);
        // The document afterwards, line by line: the inserted text, then the line the document started with
        assert.deepStrictEqual(document.getText().split(/\r?\n/), [
            '/*',
            "Pascal's Triangle",
            'LeetCode 118 - Difficulty: Easy',
            'Topics: Array, Dynamic Programming',
            'URL: https://leetcode.com/problems/pascals-triangle/',
            '',
            "Given an integer 'numRows', return the first numRows of Pascal's triangle.",
            '*/',
            '',
            'class Solution {',
            '    public List<List<Integer>> generate(int numRows) {',
            '        ',
            'x = 1',
            '',
        ]);
        assert.deepStrictEqual(shown.information, ["Successfully fetched problem: Pascal's Triangle (Easy)"]);
        assert.deepStrictEqual(shown.errors, []);
    });

    // BACKLOG P2-301. LeetCode's answer offers Pandas' starter alone, and the file is Python's: asked for Python3, the challenge comes in
    // Pandas (BACKLOG P2-60), and the message says so — before it the starter alone did. Run again, the description is replaced, and that
    // message says so as well: its comments are the other language's as much as the starter is
    test("says when today's challenge came in another language than the one asked for, inserting it and replacing its description alike", async () => {
        const document = await openDocument();
        const shown = nothingShown();
        // Pandas' starter alone: as LeetCode answers for a database problem it offers in no other Python. Not captured either
        const pandasProblem = {
            question: {
                ...problem.question,
                codeSnippets: [{ lang: 'Pandas', langSlug: 'pythondata', code: 'import pandas as pd\n\ndef generate(numRows: int) -> pd.DataFrame:\n    ' }],
            },
        };

        await fetchDailyProblem(crawlerOn([], undefined, pandasProblem), recording(shown));
        await fetchDailyProblem(crawlerOn([], undefined, pandasProblem), recording(shown));

        assert.deepStrictEqual(shown.information, [
            "Successfully fetched problem: Pascal's Triangle (Easy). LeetCode has no Python3 starter for it, so it came in Pandas.",
            "Replaced the description of Pascal's Triangle (Easy). The code below it is unchanged, and the starter code was not written again. LeetCode has no Python3 starter for it, so it came in Pandas.",
        ]);
        // The starter that came in is in the file, once: the second run wrote no second copy
        assert.strictEqual(document.getText().split('import pandas as pd').length, 2);
        assert.deepStrictEqual(shown.errors, []);
    });

    test('when LeetCode cannot say which problem it is, it reports the cause and inserts nothing', async () => {
        const document = await openDocument();
        const shown = nothingShown();
        const requests: Request[] = [];

        await fetchDailyProblem(crawlerOn(requests, new Error('Network Error')), recording(shown));

        // The lookup failed — three tries, as a network failure may pass (BACKLOG P1-7) —, so the problem was never asked for
        assert.deepStrictEqual(requests.length, 3);
        assert.ok(requests.every((request) => request.query.includes('activeDailyCodingChallengeQuestion')));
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

    // BACKLOG P2-42. With the Output panel focused, VS Code's active editor is the channel's — the premise is `showOutputChannel`'s —, and it cannot hold
    // the problem: an edit of it resolves `true` and changes nothing [executed 2026-12-04, VS Code 1.74.0 and 1.149.0]. So it is reported as with no file
    // open, before LeetCode is asked; up to this item the challenge was fetched and the message said it was inserted. That it is the command that reports
    // it — and not the seam, whose own check would report the same message before the fetch is asked for — is the next suite's spec of the order against
    // the setting that holds it: under a command without its check this spec passes
    test('with the Output panel focused, it is reported before LeetCode is asked', async () => {
        await withOutputChannel(async () => {
            const shown = nothingShown();
            const requests: Request[] = [];
            await fetchDailyProblem(crawlerOn(requests), recording(shown));

            assert.deepStrictEqual(requests, []);
            assert.deepStrictEqual(shown.errors, [outputPanelMessage]);
            assert.deepStrictEqual(shown.information, []);
        });
    });
});

// BACKLOG P1-1e. The language today's challenge is fetched in: the one the setting `leetcode.language` names, or, at `auto`, the
// language of the file that is active when the command runs (`problemLanguage`, src/text/languages.ts) — as for `LeetCode: Fetch
// Problem` (src/test/suite/pickProblem.test.ts). The reader of the setting is the test's in the first four specs; what the choice
// makes of a value is that suite's and src/test/unit/text/languages.test.ts's. What a file looks like in another language is the
// Java spec of the suite above and src/test/unit/text/comments.test.ts (P1-1b): the answer here is the test's, a Python problem
// in every row
suite('the language LeetCode: Fetch Daily Problem fetches in', () => {
    // No dirty untitled editor is left open for later tests.
    teardown(async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    });

    for (const [caseName, setting, languageId, language] of [
        ['the language the setting names', 'golang', 'python', 'golang'],
        ['at auto, the language of the file', AUTO, 'java', 'java'],
        ['at auto, Python3 for a file in a language the extension does not write in', AUTO, 'plaintext', 'python3'],
        // What a typo in settings.json leaves: a value of another type counts as the default
        ['at auto for a setting of another type', true, 'java', 'java'],
    ] as const) {
        test(`fetches today's challenge in ${caseName}`, async () => {
            const document = await openDocument(languageId);
            assert.strictEqual(document.languageId, languageId, 'VS Code gives the document the language it was opened with');
            const asked: (string | undefined)[] = [];
            const shown = nothingShown();
            const progress = { runs: 0 };

            await fetchDailyProblem(crawlerAskedIn(asked), { ...recording(shown), withProgress: progressCounted(progress), languageSetting: () => setting });

            assert.deepStrictEqual(asked, [language]);
            // The answer is the test's: the Python problem, above the line the document started with
            assert.strictEqual(document.getText(), formatProblemContent(resolved) + 'x = 1\n');
            assert.deepStrictEqual(shown.information, ["Successfully fetched problem: Pascal's Triangle (Easy)"]);
            assert.deepStrictEqual(shown.errors, []);
            // The fetch ran under a progress indicator: that is what a run looks like, as the two specs below count on
            assert.strictEqual(progress.runs, 1);
        });
    }

    // The file is in a language the extension writes in, so the setting decides alone — and is reported alone: nothing runs under a
    // progress indicator, and LeetCode is asked for nothing. A value that names none is `python`, LeetCode's Python 2, which the
    // extension leaves out; what VS Code calls Python is `python` too
    test('a setting that names no language the extension supports is reported before LeetCode is asked for the challenge: nothing is fetched or inserted', async () => {
        const document = await openDocument('java');
        const shown = nothingShown();
        const requests: Request[] = [];
        const progress = { runs: 0 };

        await fetchDailyProblem(crawlerOn(requests), { ...recording(shown), withProgress: progressCounted(progress), languageSetting: () => 'python' });

        assert.deepStrictEqual(shown.errors, [unsupportedLanguageMessage('python')]);
        assert.deepStrictEqual(shown.information, []);
        assert.strictEqual(progress.runs, 0, 'no progress notification');
        assert.deepStrictEqual(requests, []);
        assert.strictEqual(document.getText(), 'x = 1\n');
    });

    test('with no file open, the missing file is what is reported: it comes before a setting that names no language', async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
        const shown = nothingShown();
        const requests: Request[] = [];
        const progress = { runs: 0 };

        await fetchDailyProblem(crawlerOn(requests), { ...recording(shown), withProgress: progressCounted(progress), languageSetting: () => 'python' });

        assert.deepStrictEqual(shown.errors, ['No active editor found. Please open a file first.']);
        assert.deepStrictEqual(shown.information, []);
        assert.strictEqual(progress.runs, 0, 'no progress notification');
        assert.deepStrictEqual(requests, []);
    });

    // BACKLOG P2-42. The Output panel comes before the setting too, as the missing file does: the command reports it itself, where its seam would report it
    // only after the setting was read — under a seam alone this spec read the setting's message [executed 2026-12-04, VS Code 1.74.0]. The editor is
    // `showOutputChannel`'s, as by the first suite's spec of it
    test('with the Output panel focused, it is what is reported: it comes before a setting that names no language', async () => {
        await withOutputChannel(async () => {
            const shown = nothingShown();
            const requests: Request[] = [];
            const progress = { runs: 0 };
            await fetchDailyProblem(crawlerOn(requests), { ...recording(shown), withProgress: progressCounted(progress), languageSetting: () => 'python' });

            assert.deepStrictEqual(shown.errors, [outputPanelMessage]);
            assert.deepStrictEqual(shown.information, []);
            assert.strictEqual(progress.runs, 0, 'no progress notification');
            assert.deepStrictEqual(requests, []);
        });
    });
});

// BACKLOG P1-4a. Where today's challenge goes: by the setting `leetcode.insertPosition`, which the command hands to the seam with
// its other deps. The rule is the seam's suite's (src/test/suite/fetchAndInsert.test.ts), which also reads the setting from VS Code.
suite("where LeetCode: Fetch Daily Problem puts today's challenge", () => {
    // No dirty untitled editor is left open for later tests.
    teardown(async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    });

    test("set to cursor, today's challenge goes where the cursor is, not above the first line", async () => {
        // Untitled: needs no workspace and writes nothing to disk. Shown, so it is the active editor the command reads and inserts into
        const document = await openUntitled('python', 'x = 1');
        const editor = await vscode.window.showTextDocument(document);
        // At the end of the file's only line, which no line break follows: the challenge starts on a new line below it
        editor.selection = new vscode.Selection(0, 5, 0, 5);

        await fetchDailyProblem(crawlerAskedIn([]), { ...recording(nothingShown()), insertPositionSetting: () => 'cursor' });

        // In the document's line endings: CRLF on Windows, where an untitled document of one line takes the platform's (INFRA-211)
        assert.strictEqual(document.getText(), inLineEndingsOf(document, 'x = 1\n' + formatProblemContent(resolved)));
    });
});

// BACKLOG P1-1e. The setting `leetcode.language`, from VS Code's own configuration to the fetch: the command's own reader
// (`languageSetting`, src/languageSetting.ts), which it falls back to when it is given no other. What the choice makes of the value
// is the suite above's, and src/test/unit/text/languages.test.ts's.
suite('the setting leetcode.language, as Fetch Daily Problem reads it', () => {
    // A test writes the setting into the user settings of this test's profile. It is put back afterwards, whatever the test came
    // to, and checked: a language left behind would have every later run of the command fetch in it, or (a value that names none)
    // fetch nothing. The editors are closed first, so that a failed check leaves none open either.
    teardown(async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
        await vscode.workspace.getConfiguration('leetcode').update('language', undefined, vscode.ConfigurationTarget.Global);
        assert.strictEqual(vscode.workspace.getConfiguration('leetcode').get<unknown>('language'), 'auto', 'the setting leetcode.language is back at its default');
    });

    // At `auto` from VS Code the command asks for the language of the file: the first suite's, whose specs give no reader and open a
    // Python file and a Java one
    test('read from VS Code: set to a language, the command fetches in it', async () => {
        await openDocument();
        await vscode.workspace.getConfiguration('leetcode').update('language', 'golang', vscode.ConfigurationTarget.Global);
        // That VS Code stored the value is the premise of what follows, so it is read back, from an object obtained now (CLAUDE.md, Gotchas)
        assert.strictEqual(vscode.workspace.getConfiguration('leetcode').get<unknown>('language'), 'golang');
        const asked: (string | undefined)[] = [];

        await fetchDailyProblem(crawlerAskedIn(asked), recording(nothingShown()));

        assert.deepStrictEqual(asked, ['golang']);
    });
});
