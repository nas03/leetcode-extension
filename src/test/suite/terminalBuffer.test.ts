/**
 * BACKLOG P2-70b and P2-58. What the two commands of a link and `LeetCode: Show Hints` read from the accessible buffer of a terminal
 * (`focusTerminalBuffer`, ./terminalBuffer), and what the two insert commands do with it: inside VS Code, with the active editor as for the user, and the browser, the clipboard, the list
 * and the messages replaced by recorders — VS Code's own would open a page in the browser of the machine that runs the suite, and write its
 * clipboard. Nothing here reaches LeetCode or waits for user input (CLAUDE.md, "UI seam").
 *
 * The last file `src/test/suite/index.ts` lists, and to stay so: the buffer stays the active editor once it is focused, and in the specs after
 * those that focused it in other files it was the active editor again, 25 of them failing in one run of the suite. The terminal and its
 * buffer are left as they are: the end of the run closes VS Code.
 */
import * as assert from 'assert';
import * as vscode from 'vscode';
import { fetchDailyProblem } from '../../daily';
import { noEditorMessage, terminalBufferMessage } from '../../fetchAndInsert';
import { LeetCodeCrawler, LeetCodeProblem } from '../../leetcodeCrawler';
import { pickAndFetchProblem } from '../../pickProblem';
import { copyProblemLink, openProblemInBrowser } from '../../problemLink';
import { HintList, showHints } from '../../showHints';
import { formatProblemContent } from '../../text/python';
import { twoSumQuestion } from '../unit/fixtures';
import { focusTerminalBuffer } from './terminalBuffer';

const twoSumUrl = 'https://leetcode.com/problems/two-sum/';
const pascalsTriangleUrl = 'https://leetcode.com/problems/pascals-triangle/';

/** "Pascal's Triangle" as a problem the crawler resolved with — no topics, no starter —, and a file of it as the extension writes it: what the terminal printed. Another problem than the crawler remembers, so the two sources of a link are told apart. */
const pascalsTriangle: LeetCodeProblem = {
    title: "Pascal's Triangle", description: 'Given an integer numRows, return the first numRows of Pascal\'s triangle.', difficulty: 'Easy',
    codeSnippet: '', problemNumber: 118, topics: [], url: pascalsTriangleUrl, showHeader: true, language: 'python3',
};
const pascalsTriangleFile = formatProblemContent(pascalsTriangle);

/** One hint, of no account here, so that the list of hints opens: the spec reads which problem was asked for, not the hint. */
const hints = ['A hint, as LeetCode lists one.'];

/** What the commands were asked to show, and the links handed to the browser or to the clipboard. */
interface Recorded {
    information: string[];
    errors: string[];
    links: string[];
}

/**
 * A crawler that fetched Two Sum, and so remembers the problem. From then on a request for hints — the one request the three commands
 * can make — is written to `asked`, by its slug, and answered with `hints`.
 */
async function crawlerRememberingTwoSum(asked: string[]): Promise<LeetCodeCrawler> {
    const crawler = new LeetCodeCrawler({
        transport: async (query, variables) => {
            if (!query.includes('hints')) {
                return { data: { question: twoSumQuestion } };
            }
            asked.push(String(variables.titleSlug));
            return { data: { question: { hints } } };
        },
    });
    await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
    // Stated, so that a spec that means to fall back on the remembered problem does not pass on a crawler without one
    assert.strictEqual(crawler.lastFetchedProblem()?.url, twoSumUrl);
    asked.length = 0;
    return crawler;
}

/** `deps` of a link command that record in place of opening a page, writing the clipboard and showing a message. The browser answers as VS Code's does when it opened the link. */
function recording(recorded: Recorded) {
    return {
        openExternal: async (target: vscode.Uri) => { recorded.links.push(target.toString()); return true; },
        writeText: async (text: string) => { recorded.links.push(text); },
        showErrorMessage: (message: string) => { recorded.errors.push(message); },
        showInformationMessage: (message: string) => { recorded.information.push(message); },
    };
}

/**
 * A list of the spec's own, as `showHints` asks for one through the seam: what the function sets before it shows the list is read back,
 * and Enter on the focused row goes to the listener the function registered, as VS Code's own list takes it. `shown` resolves once the
 * function showed the list.
 */
function ownList(): { list: HintList; shown: Promise<void>; enter(): void } {
    const onAccept: (() => unknown)[] = [];
    const onHide: (() => unknown)[] = [];
    let showed = (): void => undefined;
    const list: HintList = {
        title: undefined, placeholder: undefined, value: '', matchOnDescription: true, matchOnDetail: true, items: [],
        show: () => { showed(); },
        hide: () => { onHide.forEach((listener) => { listener(); }); },
        dispose: () => undefined,
        onDidAccept: (listener) => { onAccept.push(listener); return { dispose: () => undefined }; },
        onDidHide: (listener) => { onHide.push(listener); return { dispose: () => undefined }; },
    };
    const shown = new Promise<void>((resolve) => { showed = resolve; });
    return { list, shown, enter: () => { onAccept.forEach((listener) => { listener(); }); } };
}

suite("the terminal's accessible buffer, the active editor (BACKLOG P2-70b)", () => {
    /** Whether the workbench focused the buffer of the terminal that printed Pascal's Triangle's file: stated once, by the setup, and read by each spec. */
    let focused: boolean;

    // Once for the three specs: none of them shows anything that could take the editor away, and each states that it is as the setup left it
    suiteSetup(async () => {
        focused = await focusTerminalBuffer(pascalsTriangleFile);
    });

    /** The problem at hand: the one the crawler remembers, whether the buffer is the active editor or no editor is (BACKLOG P2-58). Pascal's Triangle, the one the terminal printed, never. */
    const atHand = (): { url: string; slug: string } => {
        return { url: twoSumUrl, slug: 'two-sum' };
    };

    /** That the active editor is as the setup left it: the buffer where it was focused, and none where VS Code cannot focus one. */
    function asTheSetupLeftIt(): void {
        const active = vscode.window.activeTextEditor;
        assert.deepStrictEqual([active !== undefined, active?.document.uri.scheme], [focused, focused ? 'accessible-view' : undefined], 'the active editor is as the setup left it');
    }

    // BACKLOG P2-70b and P2-58. The terminal printed a file of Pascal's Triangle, as the extension writes it: a link the commands could read and a
    // problem they could ask for. Up to P2-58 — pinned by P2-70b as a KNOWN QUIRK —, where VS Code can focus the buffer each command read it as a file:
    // the buffer's link was acted on and its problem asked for. Since P2-58 the buffer is no editor to them (`editorOfAFile`): the problem the crawler
    // remembers, Two Sum, is acted on and asked for, as with no file open. On 1.74.0 no buffer can be focused, and with no file open — as the spec files
    // before leave the window; with a file open, the active editor stays — no editor is active with the terminal shown: the same problem, by the same road
    test("LeetCode: Open Problem in Browser, with the terminal's accessible buffer focused: the problem the crawler remembers is opened, not a link the terminal printed", async () => {
        asTheSetupLeftIt();
        const recorded: Recorded = { information: [], errors: [], links: [] };
        const asked: string[] = [];

        await openProblemInBrowser(await crawlerRememberingTwoSum(asked), recording(recorded));

        assert.deepStrictEqual(recorded, { information: [], errors: [], links: [atHand().url] });
        assert.deepStrictEqual(asked, []);
    });

    test("LeetCode: Copy Problem Link, with the terminal's accessible buffer focused: the problem the crawler remembers is copied, not a link the terminal printed", async () => {
        asTheSetupLeftIt();
        const recorded: Recorded = { information: [], errors: [], links: [] };
        const asked: string[] = [];

        await copyProblemLink(await crawlerRememberingTwoSum(asked), recording(recorded));

        assert.deepStrictEqual(recorded, { information: [`Problem link copied to the clipboard: ${atHand().url}`], errors: [], links: [atHand().url] });
        assert.deepStrictEqual(asked, []);
    });

    test("LeetCode: Show Hints, with the terminal's accessible buffer focused: the problem the crawler remembers is asked for, not the one the terminal printed", async () => {
        asTheSetupLeftIt();
        const asked: string[] = [];
        const recorded: Recorded = { information: [], errors: [], links: [] };
        const { list, shown, enter } = ownList();

        const run = showHints(await crawlerRememberingTwoSum(asked), {
            createQuickPick: () => list,
            withProgress: (task) => task(),
            showErrorMessage: (message) => { recorded.errors.push(message); },
            showInformationMessage: (message) => { recorded.information.push(message); },
        });
        // A run that ended with no list — a message shown instead — is named, not waited for
        const first = await Promise.race([shown.then(() => 'the list is shown'), run.then((revealed) => `the run ended with ${revealed} hints revealed; shown ${JSON.stringify(recorded)}`)]);
        assert.strictEqual(first, 'the list is shown');

        assert.deepStrictEqual(asked, [atHand().slug]);
        assert.deepStrictEqual([list.title, list.placeholder], [`Hints for ${atHand().slug}`, 'Hint 1 of 1. Enter: close.']);
        // Enter on the last hint closes the list, and the run ends with the one hint revealed
        enter();
        assert.deepStrictEqual([await run, recorded], [1, { information: [], errors: [], links: [] }]);
    });

    // BACKLOG P2-58. The two commands that insert into the active editor refuse the buffer before LeetCode is asked: up to this item the daily command asked
    // for the challenge and for its problem and said `Successfully fetched problem`, the buffer's text as it was [executed 2026-11-30, VS Code 1.148.0]. Where
    // no buffer can be focused — 1.74.0 — no editor is active, and the message is the one of no file open
    test("LeetCode: Fetch Daily Problem, with the terminal's accessible buffer focused: reported before LeetCode is asked", async () => {
        asTheSetupLeftIt();
        const asked: string[] = [];
        const errors: string[] = [];
        const information: string[] = [];

        await fetchDailyProblem({ fetchDailyProblem: async (language) => { asked.push(String(language)); throw new Error('LeetCode was asked'); } }, {
            languageSetting: () => 'auto',
            withProgress: (task) => task({ report: () => undefined }),
            showErrorMessage: (message) => { errors.push(message); },
            showInformationMessage: (message) => { information.push(message); },
        });

        assert.deepStrictEqual([asked, errors, information], [[], [focused ? terminalBufferMessage : noEditorMessage], []]);
    });

    test("LeetCode: Fetch Problem, with the terminal's accessible buffer focused: reported at once — no list opens, and nothing is searched or fetched", async () => {
        asTheSetupLeftIt();
        const asked: string[] = [];
        const errors: string[] = [];

        await pickAndFetchProblem({
            searchProblems: async (query) => { asked.push(`search ${query}`); return []; },
            fetchProblem: async (number) => { asked.push(`fetch ${number}`); throw new Error('LeetCode was asked'); },
        }, {
            // A list asked for is named, not waited on: no test waits for input
            createQuickPick: () => { asked.push('a list'); throw new Error('a list was asked for'); },
            languageSetting: () => 'auto',
            showErrorMessage: (message) => { errors.push(message); },
            showInformationMessage: () => undefined,
        });

        assert.deepStrictEqual([asked, errors], [[], [focused ? terminalBufferMessage : noEditorMessage]]);
    });
});
