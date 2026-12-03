/**
 * Tests that prove the extension loads, activates and can drive a real editor inside the Extension Development Host
 * on this machine. None of them waits on user input: the tests that run `leetcode.fetchProblem` and `leetcode.newProblemFile` close the QuickPick
 * each opens (see CLAUDE.md, "UI seam").
 */
import * as assert from 'assert';
import { readFileSync } from 'fs';
import { builtinModules } from 'module';
import * as path from 'path';
import * as vscode from 'vscode';
import { Transport } from '../../leetcodeApi';
import { LeetCodeCrawler } from '../../leetcodeCrawler';
import { fetchDailyProblem } from '../../daily';
import { cacheTtlMinutes, keepExamples, makeRunnable, requestTimeoutSeconds, showHeader, statusBarItem } from '../../extension';
import { twoSumQuestion } from '../unit/fixtures';
import { asVSCodeWritesIt } from './everyOS';
import { openUntitled, showAndClose } from './untitled';

const EXTENSION_ID = 'nas03.leetcode-problem-fetcher'; // <publisher>.<name> from package.json
const COMMAND_ID = 'leetcode.fetchProblem';
const NEW_COMMAND_ID = 'leetcode.newProblemFile';

/** Whether `promise` has settled after `ms`, either way. */
function settled(promise: PromiseLike<unknown>, ms: number): Promise<boolean> {
    const done = promise.then(
        () => true,
        () => true
    );
    return Promise.race([done, new Promise<boolean>((resolve) => setTimeout(() => resolve(false), ms))]);
}

/**
 * Runs a command that opens a list of VS Code's own, and resolves with its run (wrapped, as `await` would wait for it) once that run
 * has gone 250 ms without returning: it waits for its list. VS Code hides such a list when the window loses the desktop's focus —
 * another window taking it, another VS Code starting —, and the command then returns at once: once in 25 runs of this suite, with the
 * window's loss of focus seen (BACKLOG INFRA-43) [executed 2026-11-30, VS Code 1.148.0]. So an attempt that returned while the window
 * lost the focus is started again, three attempts in all; an attempt that returned without such a loss fails the spec at once.
 * Each retry is printed — a line that starts with `RETRY_MARKER`, which `grep -E "LIST-RETRY"` finds in a run's output — and a spec that
 * fails after one says how many were taken (BACKLOG P2-275). `windowState` and `log` are VS Code's event and `console.log`, but for the
 * spec of this function, which cannot make VS Code's window lose the focus.
 */
const RETRY_MARKER = '[LIST-RETRY]';
async function waitingForItsList(
    start: () => Thenable<unknown>,
    what: string,
    windowState: vscode.Event<vscode.WindowState> = vscode.window.onDidChangeWindowState,
    log: (line: string) => void = (line) => console.log(line),
): Promise<{ run: Thenable<unknown> }> {
    for (let attempt = 1; ; attempt++) {
        let lostFocus = false;
        const listener = windowState((state) => {
            lostFocus ||= !state.focused;
        });
        const run = start();
        run.then(() => undefined, () => undefined); // a rejection must not go unhandled while the lines below wait
        const waits = !(await settled(run, 250));
        // VS Code tells of the window's state on its own time: in the run that showed it, 3 ms after the list was hidden
        if (!waits) {
            await new Promise((resolve) => setTimeout(resolve, 100));
        }
        listener.dispose();
        if (waits || !lostFocus || attempt === 3) {
            assert.strictEqual(waits, true, attempt === 1 ? what : `${what} (attempt ${attempt}: ${attempt - 1} retried after the window lost the focus)`);
            return { run };
        }
        log(`${RETRY_MARKER} ${what}: attempt ${attempt} returned while the window lost the desktop's focus; starting it again`);
    }
}

suite('LeetCode Problem Fetcher', () => {
    // First on purpose: the tests below activate the extension themselves.
    // Changed on purpose (BACKLOG P1-8b), under a human's decision of 2026-11-30: up to then this test held that the
    // extension waited for its command. It now activates on `onStartupFinished`, so that its status-bar item is there
    // from the start.
    test('the extension activates once VS Code has started, before any command runs (onStartupFinished)', async () => {
        const ext = vscode.extensions.getExtension(EXTENSION_ID);
        if (!ext) {
            throw new Error(`Extension ${EXTENSION_ID} not found in the Extension Development Host`);
        }
        // Nothing in this test activates it before the assertion: no command has run, and `ext.activate()` is not called
        for (let i = 0; i < 80 && !ext.isActive; i++) {
            await new Promise((resolve) => setTimeout(resolve, 100));
        }
        assert.strictEqual(ext.isActive, true, 'the extension did not activate on its own within 8 s, with no command run');

        // With no editor the command reports that and opens no list (P0-9c). Untitled: needs no workspace and
        // writes nothing to disk.
        await vscode.window.showTextDocument(await openUntitled('python', 'x = 1\n'));

        const run = vscode.commands.executeCommand(COMMAND_ID);
        run.then(() => undefined, () => undefined); // a rejection must not go unhandled while the lines below wait

        // The command returns once its QuickPick is hidden. A close that comes before the QuickPick is up hits
        // nothing, so repeat it until the command has returned.
        let returned = false;
        for (let i = 0; i < 20 && !returned; i++) {
            await vscode.commands.executeCommand('workbench.action.closeQuickOpen');
            returned = await settled(run, 250);
        }
        assert.strictEqual(returned, true, 'the command did not return once its QuickPick was closed');
        await run; // rejects here if the command failed
    });

    // A failed test can leave the QuickPick open or the untitled editor shown; the tests below start from a
    // clean window.
    teardown(async () => {
        await vscode.commands.executeCommand('workbench.action.closeQuickOpen');
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    });

    test('extension is present and activates', async () => {
        const ext = vscode.extensions.getExtension(EXTENSION_ID);
        if (!ext) {
            throw new Error(`Extension ${EXTENSION_ID} not found in the Extension Development Host`);
        }
        // The extension activates once start-up finished (P1-8b); force it here, so that this test does not depend on that.
        await ext.activate();
        assert.strictEqual(ext.isActive, true, 'extension should be active after activate()');
    });

    test('VS Code runs the bundle, the module this suite imports, and it needs nothing from node_modules (P2-1)', () => {
        const ext = vscode.extensions.getExtension(EXTENSION_ID);
        if (!ext) {
            throw new Error(`Extension ${EXTENSION_ID} not found in the Extension Development Host`);
        }
        // `npm run compile` writes esbuild's bundle over tsc's out/extension.js. The suite imports '../../extension' for
        // globalState() and statusBarItem(), which hold what activate() of the running extension stored: one file, so one module.
        const main = path.resolve(ext.extensionPath, ext.packageJSON.main as string);
        // Through `asVSCodeWritesIt` both: on Windows `require.resolve` gave `d:\\…` and `extensionPath` `D:\\…` (INFRA-211)
        assert.strictEqual(asVSCodeWritesIt(require.resolve('../../extension')), asVSCodeWritesIt(main));
        // The VSIX holds no node_modules (package.json "vsce": { "dependencies": false }), so axios must be inside the bundle:
        // what it still requires is VS Code's API and Node's own modules. `supports-color` is the one exception, an optional
        // require of `debug` (in axios's tree) inside a try/catch, which falls back to no colours.
        const required = [...readFileSync(main, 'utf8').matchAll(/\brequire\("([^"]+)"\)/g)].map((match) => match[1]);
        const outside = required.filter(
            (name) => name !== 'vscode' && name !== 'supports-color' && !builtinModules.includes(name.replace(/^node:/, ''))
        );
        assert.deepStrictEqual([...new Set(outside)], [], 'modules the bundle requires from outside it');
        assert.ok(required.includes('vscode'), `no require("vscode") in ${main}: is it the bundle?`);
    });

    test('command leetcode.fetchProblem is registered', async () => {
        // Activate first so a registered handler is distinguishable from a
        // bare manifest contribution.
        await vscode.extensions.getExtension(EXTENSION_ID)?.activate();
        const commands = await vscode.commands.getCommands();
        assert.ok(
            commands.includes(COMMAND_ID),
            `Command ${COMMAND_ID} missing from ${commands.length} registered commands`
        );
    });

    // BACKLOG P1-8b. VS Code lists no extension's status-bar items, so the item is read where `activate` keeps it
    // (`statusBarItem()`). Its command runs as a click runs it: by its id, here with an editor open, so that it opens the list
    // — which asks LeetCode for nothing until something is typed — and returns once the list is closed.
    test('a status-bar item naming LeetCode runs LeetCode: Fetch Problem (BACKLOG P1-8b)', async () => {
        await vscode.extensions.getExtension(EXTENSION_ID)?.activate();
        const item = statusBarItem();
        assert.ok(item, 'activate made no status-bar item');
        assert.strictEqual(item.text, '$(code) LeetCode');
        assert.strictEqual(item.tooltip, 'LeetCode: Fetch Problem');
        assert.strictEqual(item.command, COMMAND_ID);
        assert.strictEqual(item.alignment, vscode.StatusBarAlignment.Left);

        await vscode.window.showTextDocument(await openUntitled('python', 'x = 1\n'));
        // A command nobody registered would have returned or rejected by now; this one waits for its list
        const { run } = await waitingForItsList(() => vscode.commands.executeCommand(item.command as string), 'the item\'s command waits for its list');
        let returned = false;
        for (let i = 0; i < 20 && !returned; i++) {
            await vscode.commands.executeCommand('workbench.action.closeQuickOpen');
            returned = await settled(run, 250);
        }
        assert.strictEqual(returned, true, 'the item\'s command did not return once its list was closed');
        await run; // rejects here if the command failed
    });

    test('running leetcode.newProblemFile opens its list with no file open, and returns once the list is closed (BACKLOG P1-9f)', async () => {
        await vscode.extensions.getExtension(EXTENSION_ID)?.activate();
        // Nothing is inserted into an editor, so the command needs no file: where leetcode.fetchProblem reports that there
        // is none and returns at once (above), this command opens its list
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
        assert.strictEqual(vscode.window.activeTextEditor, undefined);

        // A command nobody registered would have returned or rejected by now
        const { run } = await waitingForItsList(() => vscode.commands.executeCommand(NEW_COMMAND_ID), 'the command waits for its list');

        let returned = false;
        for (let i = 0; i < 20 && !returned; i++) {
            await vscode.commands.executeCommand('workbench.action.closeQuickOpen');
            returned = await settled(run, 250);
        }
        assert.strictEqual(returned, true, 'the command did not return once its list was closed');
        await run; // rejects here if the command failed
    });

    test('editor automation: open a Python document and edit it via TextEditorEdit', async () => {
        // Untitled document: needs no workspace and writes nothing to disk.
        const doc = await openUntitled('python', 'x = 1\n');
        const editor = await vscode.window.showTextDocument(doc);
        assert.strictEqual(editor.document.languageId, 'python');
        assert.strictEqual(editor.document.getText(), 'x = 1\n');

        // Same API the product code uses (src/extension.ts: editor.edit(b => b.insert(...))).
        const applied = await editor.edit((editBuilder) => {
            editBuilder.insert(new vscode.Position(0, 0), '# inserted by test\n');
        });
        assert.strictEqual(applied, true, 'TextEditorEdit was rejected');
        assert.strictEqual(doc.getText(), '# inserted by test\nx = 1\n');
        assert.strictEqual(doc.lineAt(0).text, '# inserted by test');

        // Clean up so no dirty untitled editor is left open for later tests.
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    });
});

// BACKLOG P0-8b. The setting `leetcode.keepExamples`, from VS Code's own configuration to the document: the reader
// the commands hand their crawlers (`keepExamples`), on a crawler whose transport never leaves the machine.
suite('the setting leetcode.keepExamples', () => {
    // A test writes the setting into the user settings of this test's profile. It is put back afterwards, whatever
    // the test came to, and no dirty editor is left open.
    teardown(async () => {
        await vscode.workspace.getConfiguration('leetcode').update('keepExamples', undefined, vscode.ConfigurationTarget.Global);
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    });

    /** A transport that records its requests and answers like LeetCode: today's challenge is Two Sum, a problem whose description has examples. */
    function leetCode(requests: unknown[] = []): Transport {
        const challenge = { activeDailyCodingChallengeQuestion: { question: { questionId: '1', title: 'Two Sum', titleSlug: 'two-sum' } } };
        return async (query, variables) => {
            requests.push({ query, variables });
            return { data: query.includes('activeDailyCodingChallengeQuestion') ? challenge : { question: twoSumQuestion } };
        };
    }

    test('read from VS Code, it decides whether a fetched problem keeps its examples', async () => {
        const configuration = vscode.workspace.getConfiguration('leetcode');
        // Contributed by package.json, so VS Code knows the default without a user setting
        assert.strictEqual(configuration.inspect<boolean>('keepExamples')?.defaultValue, false);
        await configuration.update('keepExamples', undefined, vscode.ConfigurationTarget.Global);

        const requests: unknown[] = [];
        const crawler = new LeetCodeCrawler({ transport: leetCode(requests), keepExamples });

        const removed = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
        await configuration.update('keepExamples', true, vscode.ConfigurationTarget.Global);
        const kept = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
        await configuration.update('keepExamples', false, vscode.ConfigurationTarget.Global);
        const again = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
        // What a typo in settings.json leaves: not a value the setting declares, so it does not turn it on
        await configuration.update('keepExamples', 'true', vscode.ConfigurationTarget.Global);
        // VS Code stored the string as written, so the next lines prove something. It is read from a configuration
        // object obtained now: `get` on the one this test obtained first answers with the value of that moment
        assert.strictEqual(vscode.workspace.getConfiguration('leetcode').get<unknown>('keepExamples'), 'true');
        const mistyped = await crawler.fetchProblem(1, 'Two Sum', 'two-sum');

        assert.ok(!removed.description.includes('Example 1'), 'by default the examples are removed');
        assert.ok(kept.description.includes('Example 1:'), 'with the setting on they are kept');
        assert.ok(!again.description.includes('Example 1'), 'switched off again, they are removed');
        assert.ok(!mistyped.description.includes('Example 1'), 'the string "true" does not turn the setting on');
        // The setting is read at every fetch: asked for under the other value, the problem comes from LeetCode
        // again, and the fetches under the first value are answered from one entry
        assert.strictEqual(requests.length, 2);
    });

    // The daily command as the user runs it — the lookup, the fetch and the insert — with the setting read by VS Code
    test('on, the examples are in the docstring the daily command inserts', async () => {
        // Untitled: needs no workspace and writes nothing to disk. Shown, so it is the active editor the command inserts into.
        const document = await openUntitled('python', 'x = 1\n');
        await vscode.window.showTextDocument(document);
        const shown: string[] = [];
        await vscode.workspace.getConfiguration('leetcode').update('keepExamples', true, vscode.ConfigurationTarget.Global);

        await fetchDailyProblem(new LeetCodeCrawler({ transport: leetCode(), keepExamples }), {
            showErrorMessage: (message) => { shown.push(`Error: ${message}`); },
            showInformationMessage: (message) => { shown.push(message); },
        });

        assert.deepStrictEqual(shown, ['Successfully fetched problem: Two Sum (Easy)']);
        // The document afterwards, line by line: the inserted text, then the line the document started with. The header
        // names the topics and the URL too (BACKLOG P1-10b)
        assert.deepStrictEqual(document.getText().split(/\r?\n/), [
            'r"""',
            'Two Sum',
            'LeetCode 1 - Difficulty: Easy',
            'Topics: Array, Hash Table',
            'URL: https://leetcode.com/problems/two-sum/',
            '',
            "Given an array of integers 'nums' and an integer 'target', return indices of the two numbers such that they add up to 'target'.",
            '',
            'You may assume that each input would have exactly one solution, and you may not use the same element twice.',
            '',
            'You can return the answer in any order.',
            '',
            'Example 1:',
            '',
            '    Input: nums = [2,7,11,15], target = 9',
            '    Output: [0,1]',
            '    Explanation: Because nums[0] + nums[1] == 9, we return [0, 1].',
            '',
            'Example 2:',
            '',
            '    Input: nums = [3,2,4], target = 6',
            '    Output: [1,2]',
            '',
            'Constraints:',
            '',
            "• '2 <= nums.length <= 10^4'",
            '',
            "• '-10^9 <= nums[i] <= 10^9'",
            '',
            '• Only one valid answer exists.',
            '',
            "Follow-up: Can you come up with an algorithm that is less than 'O(n^2)' time complexity?",
            '"""',
            '',
            'class Solution:',
            '    def twoSum(self, nums: List[int], target: int) -> List[int]:',
            '        ',
            'x = 1',
            '',
        ]);
    });
});

// BACKLOG P1-5c. The setting `leetcode.makeRunnable`, from VS Code's own configuration to the document: the reader that
// `activate` gives the one crawler (`makeRunnable` in src/extension.ts), here given to a crawler of the test's own, whose
// transport never leaves the machine. That it is read at every fetch and keys the cache is the crawler's
// (leetcodeCrawler.network.test.ts).
suite('the setting leetcode.makeRunnable', () => {
    // A test writes the setting into the user settings of this test's profile. It is put back afterwards, whatever
    // the test came to — checked, as in the suite below: a value left behind would put the runnable code into every
    // document the other specs state line by line —, and no dirty editor is left open. The editors are closed first, so that
    // a failed check leaves none open either.
    teardown(async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
        await vscode.workspace.getConfiguration('leetcode').update('makeRunnable', undefined, vscode.ConfigurationTarget.Global);
        assert.strictEqual(vscode.workspace.getConfiguration('leetcode').get<unknown>('makeRunnable'), false, 'the setting leetcode.makeRunnable is back at its default');
    });

    /** A transport that answers like LeetCode: today's challenge is Two Sum, a problem with two examples. */
    function leetCode(): Transport {
        const challenge = { activeDailyCodingChallengeQuestion: { question: { questionId: '1', title: 'Two Sum', titleSlug: 'two-sum' } } };
        return async (query) => ({ data: query.includes('activeDailyCodingChallengeQuestion') ? challenge : { question: twoSumQuestion } });
    }

    test('read from VS Code: off by default, on as a boolean true, and off for a value of another type', async () => {
        // Contributed by package.json, so VS Code knows the default without a user setting
        assert.strictEqual(vscode.workspace.getConfiguration('leetcode').inspect<boolean>('makeRunnable')?.defaultValue, false);
        // Each reads a configuration object obtained then: `get` on an object obtained earlier answers with the value
        // of that moment (CLAUDE.md, Gotchas)
        const set = (value: unknown) => vscode.workspace.getConfiguration('leetcode').update('makeRunnable', value, vscode.ConfigurationTarget.Global);

        // Unset first, whatever an earlier run left in the profile the runs share
        await set(undefined);
        assert.strictEqual(makeRunnable(), false, 'by default the starter code is not made runnable');
        await set(true);
        assert.strictEqual(makeRunnable(), true, 'a boolean true turns the setting on');
        // What a typo in settings.json leaves: not a value the setting declares, so it does not turn the setting on.
        // VS Code stored the string as written, so the next two lines prove something
        await set('true');
        assert.strictEqual(vscode.workspace.getConfiguration('leetcode').get<unknown>('makeRunnable'), 'true');
        assert.strictEqual(makeRunnable(), false, 'the string "true" does not turn the setting on');
    });

    // The daily command as the user runs it — the lookup, the fetch and the insert — with the setting read by VS Code
    test('on, the daily command inserts a file that runs: the typing import below the docstring, pass in the body, and the main block with the calls', async () => {
        // Untitled: needs no workspace and writes nothing to disk. Shown, so it is the active editor the command inserts into.
        const document = await openUntitled('python', 'x = 1\n');
        await vscode.window.showTextDocument(document);
        const shown: string[] = [];
        await vscode.workspace.getConfiguration('leetcode').update('makeRunnable', true, vscode.ConfigurationTarget.Global);
        // Written, and read back from a configuration object obtained now (CLAUDE.md, Gotchas): VS Code stores a value of
        // another type as written, so a string here would leave the setting off
        assert.strictEqual(vscode.workspace.getConfiguration('leetcode').get<unknown>('makeRunnable'), true);

        await fetchDailyProblem(new LeetCodeCrawler({ transport: leetCode(), makeRunnable }), {
            showErrorMessage: (message) => { shown.push(`Error: ${message}`); },
            showInformationMessage: (message) => { shown.push(message); },
        });

        assert.deepStrictEqual(shown, ['Successfully fetched problem: Two Sum (Easy)']);
        // From the docstring's closing quotes on — the docstring above it is unchanged, the demo's of the README, which
        // src/test/unit/readme.test.ts holds to the code —, then the line the document started with
        const lines = document.getText().split(/\r?\n/);
        assert.deepStrictEqual(lines.slice(lines.indexOf('"""')), [
            '"""',
            '',
            'from typing import *',
            '',
            'class Solution:',
            '    def twoSum(self, nums: List[int], target: int) -> List[int]:',
            '        pass',
            '',
            '',
            'if __name__ == "__main__":',
            '    print(Solution().twoSum(nums=[2,7,11,15], target=9))',
            '    print(Solution().twoSum(nums=[3,2,4], target=6))',
            'x = 1',
            '',
        ]);
    });
});

// BACKLOG P1-10b. The setting `leetcode.showHeader`, from VS Code's own configuration to the document: the reader that
// `activate` gives the one crawler (`showHeader` in src/extension.ts), here given to a crawler of the test's own, whose
// transport never leaves the machine.
suite('the setting leetcode.showHeader', () => {
    // A test writes the setting into the user settings of this test's profile. It is put back afterwards, whatever
    // the test came to — checked, as in the suite above —, and no dirty editor is left open. The editors are closed first,
    // as that suite closes them (BACKLOG P2-65): a failed check would else throw out of the teardown before the editors were
    // closed, and leave a dirty untitled editor to the next suite.
    teardown(async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
        await vscode.workspace.getConfiguration('leetcode').update('showHeader', undefined, vscode.ConfigurationTarget.Global);
        // "Put back" is checked — the default again, read from an object obtained now (CLAUDE.md, Gotchas) — because a value
        // left behind would take the header from every document the other specs state line by line
        assert.strictEqual(vscode.workspace.getConfiguration('leetcode').get<unknown>('showHeader'), true, 'the setting leetcode.showHeader is back at its default');
    });

    /** A transport that answers like LeetCode: today's challenge is Two Sum. */
    function leetCode(): Transport {
        const challenge = { activeDailyCodingChallengeQuestion: { question: { questionId: '1', title: 'Two Sum', titleSlug: 'two-sum' } } };
        return async (query) => ({ data: query.includes('activeDailyCodingChallengeQuestion') ? challenge : { question: twoSumQuestion } });
    }

    // What only VS Code can show: that the reader reads this setting. That it is read at every fetch and keys the
    // cache is the crawler's (leetcodeCrawler.network.test.ts)
    test('read from VS Code: on by default, off as a boolean false, and on for a value of another type', async () => {
        // Contributed by package.json, so VS Code knows the default without a user setting
        assert.strictEqual(vscode.workspace.getConfiguration('leetcode').inspect<boolean>('showHeader')?.defaultValue, true);
        // Each reads a configuration object obtained then: `get` on an object obtained earlier answers with the value
        // of that moment (CLAUDE.md, Gotchas)
        const set = (value: unknown) => vscode.workspace.getConfiguration('leetcode').update('showHeader', value, vscode.ConfigurationTarget.Global);
        const carries = async () => (await new LeetCodeCrawler({ transport: leetCode(), showHeader }).fetchProblem(1, 'Two Sum', 'two-sum')).showHeader;

        // Unset first, whatever an earlier run left in the profile the runs share
        await set(undefined);
        assert.strictEqual(await carries(), true, 'by default the problem carries its header');
        await set(false);
        assert.strictEqual(await carries(), false, 'switched off, it carries none');
        // What a typo in settings.json leaves: not a value the setting declares, so it does not turn the setting off.
        // VS Code stored the string as written, so the next lines prove something
        await set('false');
        assert.strictEqual(vscode.workspace.getConfiguration('leetcode').get<unknown>('showHeader'), 'false');
        assert.strictEqual(await carries(), true, 'the string "false" does not turn the setting off');
    });

    // The daily command as the user runs it — the lookup, the fetch and the insert — with the setting read by VS Code
    test('off, the docstring the daily command inserts holds the description alone', async () => {
        // Untitled: needs no workspace and writes nothing to disk. Shown, so it is the active editor the command inserts into.
        const document = await openUntitled('python', 'x = 1\n');
        await vscode.window.showTextDocument(document);
        const shown: string[] = [];
        await vscode.workspace.getConfiguration('leetcode').update('showHeader', false, vscode.ConfigurationTarget.Global);

        await fetchDailyProblem(new LeetCodeCrawler({ transport: leetCode(), showHeader }), {
            showErrorMessage: (message) => { shown.push(`Error: ${message}`); },
            showInformationMessage: (message) => { shown.push(message); },
        });

        assert.deepStrictEqual(shown, ['Successfully fetched problem: Two Sum (Easy)']);
        // The document afterwards, line by line: the inserted text, then the line the document started with
        assert.deepStrictEqual(document.getText().split(/\r?\n/), [
            'r"""',
            "Given an array of integers 'nums' and an integer 'target', return indices of the two numbers such that they add up to 'target'.",
            '',
            'You may assume that each input would have exactly one solution, and you may not use the same element twice.',
            '',
            'You can return the answer in any order.',
            '',
            'Constraints:',
            '',
            "• '2 <= nums.length <= 10^4'",
            '',
            "• '-10^9 <= nums[i] <= 10^9'",
            '',
            '• Only one valid answer exists.',
            '',
            "Follow-up: Can you come up with an algorithm that is less than 'O(n^2)' time complexity?",
            '"""',
            '',
            'class Solution:',
            '    def twoSum(self, nums: List[int], target: int) -> List[int]:',
            '        ',
            'x = 1',
            '',
        ]);
    });
});

// BACKLOG P1-8a. The setting `leetcode.cacheTtlMinutes`, from VS Code's own configuration to the crawler: the reader that `activate`
// gives the one crawler (`cacheTtlMinutes` in src/extension.ts), here given to a crawler of the test's own, whose transport never
// leaves the machine. What the minutes do to the cache, on a clock of the spec's own, is the crawler's (leetcodeCrawler.network.test.ts).
suite('the setting leetcode.cacheTtlMinutes', () => {
    // A test writes the setting into the user settings of this test's profile; it is put back afterwards, whatever the test came to
    teardown(async () => {
        await vscode.workspace.getConfiguration('leetcode').update('cacheTtlMinutes', undefined, vscode.ConfigurationTarget.Global);
        assert.strictEqual(vscode.workspace.getConfiguration('leetcode').get<unknown>('cacheTtlMinutes'), 5, 'the setting leetcode.cacheTtlMinutes is back at its default');
    });

    /** Each reads a configuration object obtained then (CLAUDE.md, Gotchas). */
    const set = (value: unknown) => vscode.workspace.getConfiguration('leetcode').update('cacheTtlMinutes', value, vscode.ConfigurationTarget.Global);

    test('read from VS Code: 5 by default, a number of 0 or more as written, and 5 for a value the setting does not take', async () => {
        // Contributed by package.json, so VS Code knows the default without a user setting
        assert.strictEqual(vscode.workspace.getConfiguration('leetcode').inspect<number>('cacheTtlMinutes')?.defaultValue, 5);

        // Unset first, whatever an earlier run left in the profile the runs share
        await set(undefined);
        assert.strictEqual(cacheTtlMinutes(), 5, 'by default a problem is served from memory for 5 minutes');
        await set(30);
        assert.strictEqual(cacheTtlMinutes(), 30);
        await set(0);
        assert.strictEqual(cacheTtlMinutes(), 0, '0 is a value of its own, not the default');
        // What a typo in settings.json leaves. VS Code stores each as written, so the lines after each prove something
        await set(-1);
        assert.strictEqual(vscode.workspace.getConfiguration('leetcode').get<unknown>('cacheTtlMinutes'), -1);
        assert.strictEqual(cacheTtlMinutes(), 5, 'a negative number is the default');
        await set('10');
        assert.strictEqual(vscode.workspace.getConfiguration('leetcode').get<unknown>('cacheTtlMinutes'), '10');
        assert.strictEqual(cacheTtlMinutes(), 5, 'a string is the default');
    });

    test('set to 0, a crawler given the reader asks LeetCode at every fetch; by default it serves the second fetch from memory', async () => {
        const requests: string[] = [];
        const transport: Transport = async (query) => {
            requests.push(query);
            return { data: { question: twoSumQuestion } };
        };
        const twice = async () => {
            const crawler = new LeetCodeCrawler({ transport, cacheTtlMinutes });
            await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
            await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
        };

        await set(undefined);
        await twice();
        assert.strictEqual(requests.length, 1, 'by default the second fetch is served from memory');
        await set(0);
        await twice();
        assert.strictEqual(requests.length, 3, 'set to 0, both fetches ask LeetCode');
    });
});

// BACKLOG P1-14. The setting `leetcode.requestTimeoutSeconds`, from VS Code's own configuration to the crawler: the reader that
// `activate` gives the one crawler (`requestTimeoutSeconds` in src/extension.ts), here given to a crawler of the test's own, whose
// transport never leaves the machine. What the deadline does to a request, on fake timers, is the crawler's (leetcodeCrawler.network.test.ts).
suite('the setting leetcode.requestTimeoutSeconds', () => {
    // A test writes the setting into the user settings of this test's profile; it is put back afterwards, whatever the test came to
    teardown(async () => {
        await vscode.workspace.getConfiguration('leetcode').update('requestTimeoutSeconds', undefined, vscode.ConfigurationTarget.Global);
        assert.strictEqual(vscode.workspace.getConfiguration('leetcode').get<unknown>('requestTimeoutSeconds'), 15, 'the setting leetcode.requestTimeoutSeconds is back at its default');
    });

    /** Each reads a configuration object obtained then (CLAUDE.md, Gotchas). */
    const set = (value: unknown) => vscode.workspace.getConfiguration('leetcode').update('requestTimeoutSeconds', value, vscode.ConfigurationTarget.Global);

    test('read from VS Code: 15 by default, a number of 1 to 600 as written, and 15 for a value the setting does not take', async () => {
        // Contributed by package.json, so VS Code knows the default without a user setting
        assert.strictEqual(vscode.workspace.getConfiguration('leetcode').inspect<number>('requestTimeoutSeconds')?.defaultValue, 15);

        // Unset first, whatever an earlier run left in the profile the runs share
        await set(undefined);
        assert.strictEqual(requestTimeoutSeconds(), 15, 'by default a request is given 15 seconds');
        await set(30);
        assert.strictEqual(requestTimeoutSeconds(), 30);
        // What a typo in settings.json leaves. VS Code stores each as written, so the lines after each prove something
        await set(0);
        assert.strictEqual(vscode.workspace.getConfiguration('leetcode').get<unknown>('requestTimeoutSeconds'), 0);
        assert.strictEqual(requestTimeoutSeconds(), 15, '0 does not turn the deadline off: it is the default');
        await set('10');
        assert.strictEqual(vscode.workspace.getConfiguration('leetcode').get<unknown>('requestTimeoutSeconds'), '10');
        assert.strictEqual(requestTimeoutSeconds(), 15, 'a string is the default');
    });

    test('a crawler given the reader tells its transport the deadline the setting holds at each request', async () => {
        const deadlines: unknown[] = [];
        const transport: Transport = async (_query, _variables, options) => {
            deadlines.push(options?.timeoutMs);
            return { data: { question: twoSumQuestion } };
        };
        const crawler = new LeetCodeCrawler({ transport, requestTimeoutSeconds, cacheTtlMinutes: () => 0 });

        await set(undefined);
        await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
        await set(2);
        await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
        assert.deepStrictEqual(deadlines, [15000, 2000]);
    });
});

// BACKLOG P2-275. A retry of `waitingForItsList` leaves a line a `grep -E` finds and, when the spec fails after it, its message says so.
// VS Code's window cannot be made to lose the focus here, so the event of its state and the log are the spec's own
suite('waitingForItsList', () => {
    // The spec's own event of the window's state, disposed whatever the spec came to
    let emitter: vscode.EventEmitter<vscode.WindowState>;
    setup(() => {
        emitter = new vscode.EventEmitter<vscode.WindowState>();
    });
    teardown(() => {
        emitter.dispose();
    });

    /** A start whose first `returning` attempts return at once, the window losing the focus as each does; the next waits. */
    function startsOn(returning: number): { start: () => Thenable<unknown>; started: Thenable<unknown>[] } {
        const started: Thenable<unknown>[] = [];
        const start = (): Thenable<unknown> => {
            const run = started.length < returning ? Promise.resolve() : new Promise<never>(() => undefined);
            started.push(run);
            if (started.length <= returning) {
                setTimeout(() => emitter.fire({ focused: false } as vscode.WindowState), 0);
            }
            return run;
        };
        return { start, started };
    }

    test('prints a line with its marker for each retry, and resolves with the attempt that waits', async () => {
        const lines: string[] = [];
        const { start, started } = startsOn(2);

        const { run } = await waitingForItsList(start, 'the list', emitter.event, (line) => lines.push(line));

        assert.strictEqual(started.length, 3);
        assert.strictEqual(run, started[2]);
        assert.deepStrictEqual(lines, [
            "[LIST-RETRY] the list: attempt 1 returned while the window lost the desktop's focus; starting it again",
            "[LIST-RETRY] the list: attempt 2 returned while the window lost the desktop's focus; starting it again",
        ]);
    });

    test('fails after the third attempt with a message that counts the retries', async () => {
        const lines: string[] = [];
        const { start } = startsOn(3);

        await assert.rejects(waitingForItsList(start, 'the list', emitter.event, (line) => lines.push(line)), (error: Error) => {
            assert.match(error.message, /^the list \(attempt 3: 2 retried after the window lost the focus\)(\n|$)/);
            return true;
        });
        assert.strictEqual(lines.length, 2);
    });

    test('takes no retry and prints nothing when an attempt returns with the window keeping the focus', async () => {
        const lines: string[] = [];

        await assert.rejects(waitingForItsList(() => Promise.resolve(), 'the list', emitter.event, (line) => lines.push(line)), (error: Error) => {
            assert.match(error.message, /^the list(\n|$)/);
            return true;
        });
        assert.deepStrictEqual(lines, []);
    });
});

// BACKLOG P2-304. A document `openUntitled` gives up gets a tab of its own within a second, and in a group left empty it is the active editor
// (CLAUDE.md, Gotchas). VS Code hands another document than the one asked for in about one opening of several thousand, on 1.74.0 alone, so
// an unshown document is the spec's stand-in: one with text, which gets its tab as a document given up does — an empty one opened by the API
// gets none. The first spec reads that there is a tab to forestall; the others what `showAndClose` does on VS Code to such a document
suite('a document openUntitled gave up', () => {
    const closeAll = (): Thenable<unknown> => vscode.commands.executeCommand('workbench.action.closeAllEditors');
    const sleep = (ms: number): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, ms));
    // A failed spec leaves an editor shown — the fourth one dirty; the suites after start from a clean window
    teardown(async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    });

    /** Whether `document` has a tab of its own. */
    function hasTab(document: vscode.TextDocument): boolean {
        return vscode.window.tabGroups.all.some((group) => group.tabs.some((tab) => tab.input instanceof vscode.TabInputText && tab.input.uri.toString() === document.uri.toString()));
    }

    test('an unshown document with text gets a tab of its own within 3 s, and in a group left empty is the active editor', async function (this: Mocha.Context) {
        await closeAll();
        await sleep(200);
        const document = await openUntitled('python', 'x = 1\n');
        assert.strictEqual(hasTab(document), false);

        const until = performance.now() + 3000;
        while (!hasTab(document) && performance.now() < until) {
            await sleep(25);
        }
        // The editor of a tab just come is the active one a moment after the tab (read on 1.149.0)
        const activeUntil = performance.now() + 1000;
        while (hasTab(document) && vscode.window.activeTextEditor?.document !== document && performance.now() < activeUntil) {
            await sleep(25);
        }
        // Read before the skip, so that another editor in the group is red, not pending
        const came = hasTab(document);
        const active = vscode.window.activeTextEditor?.document;
        assert.strictEqual(vscode.window.visibleTextEditors.length, came ? 1 : 0);
        if (!came) {
            this.skip();
        }

        assert.strictEqual(active, document);
    });

    test('shown and closed by showAndClose before its tab comes, the document is gone: no tab of its own comes, and no editor is active', async () => {
        await closeAll();
        await sleep(200);
        const document = await openUntitled('python', 'x = 1\n');
        assert.strictEqual(hasTab(document), false);
        assert.ok(vscode.workspace.textDocuments.includes(document));

        await showAndClose(document);

        assert.strictEqual(hasTab(document), false);
        assert.strictEqual(vscode.window.activeTextEditor, undefined);
        assert.strictEqual(vscode.window.visibleTextEditors.length, 0);
        // Longer than a tab of its own takes to come
        await sleep(1500);

        assert.ok(document.isClosed, 'the document is closed');
        assert.ok(!vscode.workspace.textDocuments.includes(document), 'and gone from the open documents');
        assert.strictEqual(hasTab(document), false);
        assert.strictEqual(vscode.window.activeTextEditor, undefined);
    });

    // The review's case (BACKLOG P2-304): the case every `openDocument` helper meets where a spec opens a second document
    test('in a group with an editor shown, that one is the active editor again at once, its tab the only one, and the document closed and gone', async () => {
        await closeAll();
        await sleep(200);
        const shown = await openUntitled('python', 'y = 1\n');
        const editor = await vscode.window.showTextDocument(shown);
        const document = await openUntitled('python', 'x = 1\n');

        await showAndClose(document);

        assert.strictEqual(vscode.window.activeTextEditor?.document, shown);
        assert.strictEqual(vscode.window.activeTextEditor?.viewColumn, editor.viewColumn);
        assert.deepStrictEqual(vscode.window.visibleTextEditors.map((visible) => visible.document), [shown]);
        assert.strictEqual(vscode.window.tabGroups.all.reduce((count, group) => count + group.tabs.length, 0), 1);
        assert.ok(document.isClosed, 'the document is closed');
        assert.ok(!vscode.workspace.textDocuments.includes(document), 'and gone from the open documents');
        assert.strictEqual(shown.getText(), 'y = 1\n');
        // Longer than a tab of its own takes to come
        await sleep(1500);
        assert.strictEqual(hasTab(document), false);
        assert.strictEqual(vscode.window.activeTextEditor?.document, shown);
    });

    // The focus with it, where keys reach the window at all
    test('in a group with an editor shown, a key typed after goes into the editor shown before', async function (this: Mocha.Context) {
        await closeAll();
        await sleep(200);
        const shown = await openUntitled('python', 'y = 1\n');
        await vscode.window.showTextDocument(shown);
        await vscode.commands.executeCommand('type', { text: '#' });
        const document = await openUntitled('python', 'x = 1\n');

        await showAndClose(document);
        await vscode.commands.executeCommand('type', { text: '*' });
        // Read before the skip, so that a document not closed, or another editor active, is red, not pending
        const text = shown.getText();
        assert.ok(document.isClosed, 'the document is closed');
        assert.strictEqual(vscode.window.activeTextEditor?.document, shown);
        if (!text.startsWith('#')) {
            this.skip();
        }

        assert.strictEqual(text, '#*y = 1\n');
    });
});
