/**
 * BACKLOG P1-10c, P1-10d. What a command finds a problem's link from, inside VS Code, and what the two commands of a link
 * do with it: a document the daily command inserted a problem into, and the crawler that command ran with (P1-10c); then
 * "LeetCode: Open Problem in Browser" and "LeetCode: Copy Problem Link" (P1-10d), each with the active editor as for the
 * user, and the browser, the clipboard and the messages replaced by recorders — VS Code's own would open a page in the
 * browser of the machine that runs the suite, and write its clipboard. Nothing here reaches LeetCode or waits for user
 * input (CLAUDE.md, "UI seam"); the messages are recorded, not shown.
 */
import * as assert from 'assert';
import * as vscode from 'vscode';
import { fetchDailyProblem } from '../../daily';
import { LeetCodeCrawler, LeetCodeProblem } from '../../leetcodeCrawler';
import { copyProblemLink, LinkCrawler, openProblemInBrowser, ProblemLinkDeps } from '../../problemLink';
import { docstringUrl, formatProblemContent } from '../../text/python';
import { twoSumQuestion } from '../unit/fixtures';
import { openUntitled } from './untitled';

const EXTENSION_ID = 'nas03.leetcode-problem-fetcher'; // <publisher>.<name> from package.json
const twoSumUrl = 'https://leetcode.com/problems/two-sum/';
const pascalsTriangleUrl = 'https://leetcode.com/problems/pascals-triangle/';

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
        const document = await openUntitled('python', 'x = 1\r\ny = 2\r\n');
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

/**
 * "Pascal's Triangle" as a problem the crawler resolved with — no topics, no starter —, and a file of it as the extension
 * writes it. Another problem than the crawlers below remember, so the two sources of a link are told apart.
 */
const pascalsTriangle: LeetCodeProblem = {
    title: "Pascal's Triangle",
    description: "Given an integer 'numRows', return the first numRows of Pascal's triangle.",
    difficulty: 'Easy',
    codeSnippet: '',
    problemNumber: 118,
    topics: [],
    url: pascalsTriangleUrl,
    showHeader: true,
    language: 'python3',
};
const pascalsTriangleFile = formatProblemContent(pascalsTriangle);

/** What the commands were asked to show. */
interface Shown {
    information: string[];
    errors: string[];
}

/** What they were asked to do: the links handed to the browser and to the clipboard. */
interface Done {
    opened: string[];
    written: string[];
}

/**
 * `deps` that record in place of opening a page, writing the clipboard and showing a message, with the records they fill:
 * `shown` and `done`. The browser answers as VS Code's does when it opened the link.
 */
function recording(): { deps: ProblemLinkDeps; shown: Shown; done: Done } {
    const shown: Shown = { information: [], errors: [] };
    const done: Done = { opened: [], written: [] };
    return { shown, done, deps: {
        openExternal: async (target) => { done.opened.push(target.toString()); return true; },
        writeText: async (text) => { done.written.push(text); },
        showErrorMessage: (message) => { shown.errors.push(message); },
        showInformationMessage: (message) => { shown.information.push(message); },
    } };
}

/** A crawler that fetched Two Sum, and so remembers the problem. `requests` gets every request it makes from then on. */
async function crawlerOnTwoSum(requests: string[]): Promise<LeetCodeCrawler> {
    const crawler = new LeetCodeCrawler({ transport: async (query) => { requests.push(query); return { data: { question: twoSumQuestion } }; } });
    await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
    // Stated, so that a spec that means to fall back on the remembered problem does not pass on a crawler without one
    assert.strictEqual(crawler.lastFetchedProblem()?.url, twoSumUrl);
    requests.length = 0;
    return crawler;
}

/** A crawler that resolved with no problem. Should one be asked for, `requests` gets the request. */
function crawlerOnNothing(requests: string[]): LeetCodeCrawler {
    return new LeetCodeCrawler({ transport: async (query) => { requests.push(query); return { data: { question: twoSumQuestion } }; } });
}

/**
 * BACKLOG P2-67. A file in the comments of another language, as VS Code gives its files: one language of each syntax the table names
 * besides the docstring — a block comment, and a line comment of each of the three prefixes. The three SQL dialects other than MySQL
 * have no language of their own to VS Code, which gives their files `sql`.
 */
const otherLanguages: readonly (readonly [language: string, slug: string])[] = [['java', 'java'], ['go', 'golang'], ['shellscript', 'bash'], ['sql', 'postgresql']];

/** An untitled document that holds `text`, shown so that it is the active editor: needs no workspace and writes nothing to disk. */
async function showDocument(text: string): Promise<void> {
    const document = await openUntitled('python', text);
    await vscode.window.showTextDocument(document);
}

/**
 * An untitled document of `language` that holds `text`, shown so that it is the active editor: what the files of BACKLOG P2-67 are
 * opened by, in the language VS Code gives them. It is opened through `openUntitled`, which reads the document back (BACKLOG P2-201a).
 */
async function showDocumentIn(language: string, text: string): Promise<void> {
    const document = await openUntitled(language, text);
    await vscode.window.showTextDocument(document);
}

/** One of the two commands, as the specs below run both alike. */
interface Command {
    title: string;
    id: string;
    run(crawler: LinkCrawler, deps: ProblemLinkDeps): Promise<void>;
    /** The links the command handed to the browser or to the clipboard. */
    did(done: Done): string[];
    /** What it shows when all went well, for the link `url`. */
    success(url: string): string[];
    /** How VS Code can fail the command, each with what it reports then. */
    failures(): { deps: ProblemLinkDeps; reported: string[] }[];
}

const commands: Command[] = [
    {
        title: 'LeetCode: Open Problem in Browser',
        id: 'leetcode.openProblemInBrowser',
        run: openProblemInBrowser,
        did: done => done.opened,
        // It opens the browser and says nothing
        success: () => [],
        failures: () => [
            // What VS Code's opener resolves when it did not open the link
            { deps: { openExternal: async () => false }, reported: [`Could not open the link in a browser: ${twoSumUrl}`] },
            { deps: { openExternal: async () => { throw new Error('vscode.open is not available'); } }, reported: ['Error: vscode.open is not available'] },
        ],
    },
    {
        title: 'LeetCode: Copy Problem Link',
        id: 'leetcode.copyProblemLink',
        run: copyProblemLink,
        did: done => done.written,
        success: url => [`Problem link copied to the clipboard: ${url}`],
        failures: () => [
            { deps: { writeText: async () => { throw new Error('The clipboard is not available'); } }, reported: ['Error: The clipboard is not available'] },
        ],
    },
];

for (const command of commands) {
    suite(command.title, () => {
        // No dirty untitled editor is left open for later tests.
        teardown(async () => {
            await vscode.commands.executeCommand('workbench.action.closeAllEditors');
        });

        /**
         * Runs the command on a crawler that remembers Two Sum, with whatever file the caller made active, and states that
         * it acted on `url` alone, asked LeetCode for nothing and showed what a run without a failure shows.
         */
        async function expectLink(url: string): Promise<void> {
            const { deps, shown, done } = recording();
            const requests: string[] = [];

            await command.run(await crawlerOnTwoSum(requests), deps);

            assert.deepStrictEqual(command.did(done), [url]);
            assert.deepStrictEqual(shown, { information: command.success(url), errors: [] });
            assert.deepStrictEqual(requests, []);
        }

        // Pascal's Triangle in the file, Two Sum remembered: the file's link is the one acted on
        test('acts on the link in the active file, as the extension wrote it, before the problem the crawler remembers', async () => {
            await showDocument(pascalsTriangleFile);

            await expectLink(pascalsTriangleUrl);
        });

        // BACKLOG P2-67. Up to it a Python docstring alone was read, and a file in another language's comments fell back on the problem the
        // crawler remembers — another problem's link, when another was fetched since. Pascal's Triangle in the file, Two Sum remembered
        test('acts on the link in the active file written in another language\'s comments, as the extension wrote it, before the problem the crawler remembers', async () => {
            for (const [language, slug] of otherLanguages) {
                const text = formatProblemContent({ ...pascalsTriangle, language: slug });
                await showDocumentIn(language, text);
                // The premise of what follows: the file shown is the active one, in its language and as it was written
                assert.strictEqual(vscode.window.activeTextEditor?.document.languageId, language);
                assert.strictEqual(vscode.window.activeTextEditor?.document.getText(), text);

                await expectLink(pascalsTriangleUrl);
            }
        });

        test('with a file that gives no link — its docstring is under imports —, it acts on the problem the crawler remembers', async () => {
            await showDocument(`import os\n\n${pascalsTriangleFile}`);

            await expectLink(twoSumUrl);
        });

        // BACKLOG P2-67. The same for a file in another language's comments, whose link the reader finds too: under code it finds none
        test('with a file in another language\'s comments that gives no link — its comments are under imports —, it acts on the problem the crawler remembers', async () => {
            await showDocumentIn('java', `import java.util.*;\n\n${formatProblemContent({ ...pascalsTriangle, language: 'java' })}`);

            await expectLink(twoSumUrl);
        });

        test('with no file open, it acts on the problem the crawler remembers', async () => {
            await vscode.commands.executeCommand('workbench.action.closeAllEditors');
            assert.strictEqual(vscode.window.activeTextEditor, undefined);

            await expectLink(twoSumUrl);
        });

        // BACKLOG P2-23b, with P2-70a. A `URL:` line written by hand with `$(name)` in its address — what VS Code reads in the label of a row as an
        // icon. The address goes into a message as it came, and that is what is shown: a notification's message is shown as it came, VS Code
        // reading no icon in it (P2-23a's reading, CLAUDE.md, Gotchas), so nothing is made harmless there. P2-70a pinned it as a known quirk,
        // unmeasured. The link is the line's own, as handed to the browser and to the clipboard
        test("with `$(…)` in the address of the active file's URL line, the address goes as it came into the message, which VS Code shows as it came (P2-23a's reading)", async () => {
            const address = 'https://leetcode.com/problems/pascals-triangle$(error)/';
            await showDocument(pascalsTriangleFile.replace(pascalsTriangleUrl, address));
            const { deps, shown, done } = recording();
            const requests: string[] = [];

            await command.run(await crawlerOnTwoSum(requests), deps);

            // The link is the line's own: to the browser as a Uri, which writes `$(` as `%24%28`; to the clipboard as the address itself
            const asHanded = command.id === 'leetcode.openProblemInBrowser' ? 'https://leetcode.com/problems/pascals-triangle%24%28error%29/' : address;
            assert.deepStrictEqual(command.did(done), [asHanded]);
            assert.deepStrictEqual(shown, { information: command.success(address), errors: [] });
            assert.deepStrictEqual(requests, []);
            // What the command shows of the link when all did not go well
            for (const failure of command.failures()) {
                const failed = recording();

                await command.run(await crawlerOnTwoSum([]), { ...failed.deps, ...failure.deps });

                assert.deepStrictEqual(failed.shown, { information: [], errors: failure.reported.map((message) => message.replace(twoSumUrl, address)) });
            }
        });

        test('reads the editor it is given in place of the active one', async () => {
            // The active file gives no link and the crawler remembers none: the link can come from the editor given alone
            await showDocument('x = 1\n');
            const { deps, shown, done } = recording();

            await command.run(crawlerOnNothing([]), {
                ...deps,
                activeEditor: () => ({ document: { getText: () => pascalsTriangleFile } }),
            });

            assert.deepStrictEqual(command.did(done), [pascalsTriangleUrl]);
            assert.deepStrictEqual(shown, { information: command.success(pascalsTriangleUrl), errors: [] });
        });

        test('with no link in the file and none remembered, it says so: nothing is opened or written, and LeetCode is asked for nothing', async () => {
            await showDocument('x = 1\n');
            const { deps, shown, done } = recording();
            const requests: string[] = [];

            await command.run(crawlerOnNothing(requests), deps);

            assert.deepStrictEqual(shown, {
                information: [],
                errors: ['No problem link found. No open file starts with the comments of a problem with its URL line, and no problem was fetched since the extension was loaded. Fetch a problem, or open such a file.'],
            });
            // Both records, as the title says: nothing reached the browser or the clipboard
            assert.deepStrictEqual(done, { opened: [], written: [] });
            assert.deepStrictEqual(requests, []);
        });

        test('when VS Code does not open the link or write the clipboard, it reports that and does not say all went well', async () => {
            for (const failure of command.failures()) {
                const { deps, shown } = recording();

                await command.run(await crawlerOnTwoSum([]), { ...deps, ...failure.deps });

                assert.deepStrictEqual(shown, { information: [], errors: failure.reported });
            }
        });

        test('is registered under its id, which the Command Palette runs', async () => {
            await vscode.extensions.getExtension(EXTENSION_ID)?.activate();
            const registered = await vscode.commands.getCommands();

            assert.ok(registered.includes(command.id), `Command ${command.id} missing from ${registered.length} registered commands`);
        });
    });
}
