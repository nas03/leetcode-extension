/**
 * Drives `fetchAndInsert` — what the commands run once they have a problem, picked or looked up as today's
 * challenge — inside VS Code with a fake fetch. Nothing here reaches LeetCode or waits for user input
 * (CLAUDE.md, "UI seam"), and the messages the seam asks to show are recorded, not shown.
 */
import * as assert from 'assert';
import * as vscode from 'vscode';
import { FetchAndInsertDeps, fetchAndInsert, ProblemSelection } from '../../fetchAndInsert';
import { LeetCodeError } from '../../leetcodeApi';
import { LeetCodeProblem } from '../../leetcodeCrawler';
import { formatProblemContent } from '../../text/python';

// BACKLOG P1-4a. The first suite gives no reader of `leetcode.insertPosition` in its specs, so the seam's own reads VS Code, where the
// setting is at `top` unless a test wrote it. The last suite writes one and puts it back in its teardown: a run stopped in between
// would leave it in the profile the runs share, and the next run would insert by the cursor. So the run starts from the default,
// whatever an earlier run left. (`suiteSetup` is this interface's root hook: `before` is typed, and not defined here —
// src/test/suite/daily.test.ts)
suiteSetup(async () => {
    await vscode.workspace.getConfiguration('leetcode').update('insertPosition', undefined, vscode.ConfigurationTarget.Global);
});

/** The problem the QuickPick hands over: its number, its title and LeetCode's own slug. */
const selection: ProblemSelection = {
    problemNumber: 94,
    problemName: 'Binary Tree Inorder Traversal',
    titleSlug: 'binary-tree-inorder-traversal',
};

/** A small problem as the crawler resolves with it. */
const problem: LeetCodeProblem = {
    title: 'Binary Tree Inorder Traversal',
    description: 'Given the root of a binary tree, return the inorder traversal of its nodes.',
    difficulty: 'Easy',
    codeSnippet: 'class Solution:\n    def inorderTraversal(self, root: Optional[TreeNode]) -> List[int]:\n        ',
    problemNumber: 94,
    // Both in the header of the docstring, as the setting `leetcode.showHeader` has it by default (BACKLOG P1-10b)
    topics: ['Tree', 'Depth-First Search'],
    url: 'https://leetcode.com/problems/binary-tree-inorder-traversal/',
    showHeader: true,
    // Python3: the language a fetch is asked for when none is given (BACKLOG P1-1c). The seam writes the problem it is given in
    // whatever language that is; which one a command asks for is the command's suite
    language: 'python3',
};

/** What the fake `deps` was asked to do. */
interface Shown {
    fetched: ProblemSelection[];
    progress: { increment?: number; message?: string }[];
    information: string[];
    errors: string[];
}

function nothingShown(): Shown {
    return { fetched: [], progress: [], information: [], errors: [] };
}

/** The message of an insert that did not happen, as `src/fetchAndInsert.ts` spells it. */
const editRejected = 'Could not insert the problem: the file that was active when you ran the command did not take it. Open that file and run the command again.';

/** `deps` that resolve with `problem`, or reject with `rejection` when given one, and record what they show. */
function fakeDeps(shown: Shown, rejection?: unknown): FetchAndInsertDeps {
    return {
        fetchProblem: async (picked) => {
            shown.fetched.push(picked);
            if (rejection !== undefined) {
                throw rejection;
            }
            return problem;
        },
        withProgress: (task) => task({ report: (value) => { shown.progress.push(value); } }),
        showErrorMessage: (message) => { shown.errors.push(message); },
        showInformationMessage: (message) => { shown.information.push(message); },
    };
}

// Untitled: needs no workspace and writes nothing to disk.
async function openDocument(content = 'x = 1\n') {
    const document = await vscode.workspace.openTextDocument({ language: 'python', content });
    const editor = await vscode.window.showTextDocument(document);
    return { document, editor };
}

/** `deps` whose fetch waits while `meanwhile` happens, so that the editor is gone when the problem is there. */
function fetchedMeanwhile(shown: Shown, meanwhile: () => unknown): FetchAndInsertDeps {
    const deps = fakeDeps(shown);
    deps.fetchProblem = async (picked) => {
        shown.fetched.push(picked);
        await meanwhile();
        return problem;
    };
    return deps;
}

/**
 * The problem as lines: the lines the seam's text holds. The text ends with a line break, which leaves an empty line behind when
 * it is split — not one of the problem's, so it is taken off: where the text goes among lines that go on, none is added.
 */
const problemLines = formatProblemContent(problem).split('\n').slice(0, -1);

suite('fetchAndInsert', () => {
    // No dirty untitled editor is left open for later tests.
    teardown(async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    });

    test('a successful fetch inserts the docstring and the starter code above what the document has', async () => {
        const { document, editor } = await openDocument();
        const shown = nothingShown();

        await fetchAndInsert(editor, selection, fakeDeps(shown));

        assert.deepStrictEqual(shown.fetched, [selection]);
        // The document afterwards, line by line: the inserted text, then the line the document started with. The header
        // names the topics and the URL too (BACKLOG P1-10b)
        assert.deepStrictEqual(document.getText().split(/\r?\n/), [
            'r"""',
            'Binary Tree Inorder Traversal',
            'LeetCode 94 - Difficulty: Easy',
            'Topics: Tree, Depth-First Search',
            'URL: https://leetcode.com/problems/binary-tree-inorder-traversal/',
            '',
            'Given the root of a binary tree, return the inorder traversal of its nodes.',
            '"""',
            '',
            'class Solution:',
            '    def inorderTraversal(self, root: Optional[TreeNode]) -> List[int]:',
            '        ',
            'x = 1',
            '',
        ]);
        assert.deepStrictEqual(shown.information, ['Successfully fetched problem: Binary Tree Inorder Traversal (Easy)']);
        assert.deepStrictEqual(shown.errors, []);
        assert.deepStrictEqual(shown.progress, [
            { increment: 0, message: 'Connecting to LeetCode...' },
            { increment: 50, message: 'Problem fetched, inserting into editor...' },
            { increment: 100, message: 'Done!' },
        ]);
    });

    test('a rejected fetch inserts nothing and shows "Error: <message>"', async () => {
        const { document, editor } = await openDocument();
        const shown = nothingShown();
        const error = new LeetCodeError(
            'network',
            'Could not reach LeetCode (Network Error). Check your internet connection, then try again.',
        );

        await fetchAndInsert(editor, selection, fakeDeps(shown, error));

        assert.strictEqual(document.getText(), 'x = 1\n');
        assert.deepStrictEqual(shown.errors, [`Error: ${error.message}`]);
        assert.deepStrictEqual(shown.information, []);
    });

    test('shows a rejection that is not an Error as its text', async () => {
        const { document, editor } = await openDocument();
        const shown = nothingShown();

        await fetchAndInsert(editor, selection, fakeDeps(shown, 'LeetCode is down'));

        assert.strictEqual(document.getText(), 'x = 1\n');
        assert.deepStrictEqual(shown.errors, ['Error: LeetCode is down']);
        assert.deepStrictEqual(shown.information, []);
    });

    test('with no editor to insert into, it reports that before anything is fetched, and shows no success message', async () => {
        const shown = nothingShown();

        await fetchAndInsert(undefined, selection, fakeDeps(shown));

        assert.deepStrictEqual(shown.fetched, []);
        assert.deepStrictEqual(shown.progress, []);
        assert.deepStrictEqual(shown.errors, ['No active editor found. Please open a file first.']);
        assert.deepStrictEqual(shown.information, []);
    });

    test('an edit the editor does not apply is reported, and no success message is shown', async () => {
        const { document, editor } = await openDocument();
        const shown = nothingShown();
        const deps = fakeDeps(shown);
        deps.withProgress = (task) => task({
            report: (value) => {
                shown.progress.push(value);
                // Another change to the document is on its way as the seam inserts — a keystroke, say. It is
                // applied first, and the seam's edit then finds other text than it was built for. Measured in
                // VS Code 1.74.0 and 1.148.0: the second of two such edits resolves `false` and inserts nothing
                if (value.message === 'Problem fetched, inserting into editor...') {
                    void editor.edit((editBuilder) => editBuilder.insert(new vscode.Position(0, 0), 'typed meanwhile\n'));
                }
            },
        });

        await fetchAndInsert(editor, selection, deps);

        assert.strictEqual(document.getText(), 'typed meanwhile\nx = 1\n');
        assert.deepStrictEqual(shown.errors, [editRejected]);
        assert.deepStrictEqual(shown.information, []);
    });

    // VS Code refuses the edit when the editor a command read is not there when the problem is: closed, or with
    // another file shown in its group. Measured in VS Code 1.74.0 and 1.148.0
    test('an editor closed while LeetCode answered does not take the problem: that is reported, and no success message is shown', async () => {
        const { editor } = await openDocument();
        const shown = nothingShown();

        await fetchAndInsert(editor, selection, fetchedMeanwhile(shown, () => vscode.commands.executeCommand('workbench.action.closeAllEditors')));

        assert.deepStrictEqual(shown.fetched, [selection]);
        assert.deepStrictEqual(shown.errors, [editRejected]);
        assert.deepStrictEqual(shown.information, []);
    });

    test('an editor switched away from while LeetCode answered takes nothing, nor does the file shown in its place', async () => {
        const { document, editor } = await openDocument();
        const shown = nothingShown();
        const other = await vscode.workspace.openTextDocument({ language: 'python', content: 'other\n' });

        // Shown in the same group: the first file is still open, but no longer in front
        await fetchAndInsert(editor, selection, fetchedMeanwhile(shown, () => vscode.window.showTextDocument(other)));

        assert.strictEqual(document.getText(), 'x = 1\n');
        assert.strictEqual(other.getText(), 'other\n');
        assert.deepStrictEqual(shown.fetched, [selection]);
        assert.deepStrictEqual(shown.errors, [editRejected]);
        assert.deepStrictEqual(shown.information, []);
    });
});

// BACKLOG P1-4a. Where the problem goes: the setting `leetcode.insertPosition`, read by the seam once LeetCode has answered. The
// rule — which line, from the setting, the document's lines and the cursor — is `insertion`'s (src/test/unit/insertPosition.test.ts);
// here the seam gives it the real editor's document and cursor, and the text goes where it says. The reader of the setting is the
// test's in this suite; VS Code's own is the last suite's. The text of the problem is not read here but for its lines: the first
// suite's spec holds it to `formatProblemContent`.
suite('the setting leetcode.insertPosition, as fetchAndInsert reads it', () => {
    // No dirty untitled editor is left open for later tests.
    teardown(async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    });

    for (const [caseName, setting, content, cursor, expected] of [
        ['the default, wherever the cursor is: above the first line', 'top', 'a\nb\nc\n', new vscode.Position(1, 1), [...problemLines, 'a', 'b', 'c', '']],
        ['a value the setting does not offer, wherever the cursor is: as the default', 'Cursor', 'a\nb\nc\n', new vscode.Position(1, 1), [...problemLines, 'a', 'b', 'c', '']],
        ['cursor, the cursor at the start of a line: above that line', 'cursor', 'a\nb\nc\n', new vscode.Position(1, 0), ['a', ...problemLines, 'b', 'c', '']],
        ['cursor, the cursor further in a line: below that line', 'cursor', 'a\nb\nc\n', new vscode.Position(1, 1), ['a', 'b', ...problemLines, 'c', '']],
        // The document ends with no line break, and the text ends with one: the document ends with an empty line afterwards
        ['cursor, the cursor at the end of the last line of a document that ends with no line break: below it, on a new line', 'cursor', 'a\nb', new vscode.Position(1, 1), ['a', 'b', ...problemLines, '']],
        ['cursor, in a document with CRLF line endings: as in one with LF', 'cursor', 'a\r\nb\r\nc\r\n', new vscode.Position(1, 1), ['a', 'b', ...problemLines, 'c', '']],
        // The line break that starts the text below the last line is the document's too
        ['cursor, at the end of the last line of a CRLF document that ends with no line break: below it, on a new line', 'cursor', 'a\r\nb', new vscode.Position(1, 1), ['a', 'b', ...problemLines, '']],
    ] as const) {
        test(`the problem goes ${caseName}`, async () => {
            const { document, editor } = await openDocument(content);
            // The premises of what follows: the document is as it was opened, line endings included — a CRLF document is one VS
            // Code kept as such —, and the cursor is where the case puts it
            assert.strictEqual(document.getText(), content);
            if (content.includes('\r\n')) {
                assert.strictEqual(document.eol, vscode.EndOfLine.CRLF);
            }
            editor.selection = new vscode.Selection(cursor, cursor);
            assert.deepStrictEqual(editor.selection.active, cursor);
            const shown = nothingShown();

            await fetchAndInsert(editor, selection, { ...fakeDeps(shown), insertPositionSetting: () => setting });

            // The document afterwards, as one text and line by line. The text the seam inserts ends its lines with LF; the document
            // keeps the line ending it had — a CRLF document gets CRLF where the text had LF (measured in VS Code 1.148.0 and 1.74.0)
            assert.strictEqual(document.getText(), expected.join(document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n'));
            assert.deepStrictEqual(document.getText().split(/\r?\n/), expected);
            assert.deepStrictEqual(shown.errors, []);
            assert.deepStrictEqual(shown.information, ['Successfully fetched problem: Binary Tree Inorder Traversal (Easy)']);
        });
    }

    // The cursor is one end of a selection — the one typing goes on from —, and the text selected is the user's: it stays
    test('with text selected, the end the cursor is at decides, and nothing selected is removed', async () => {
        const { document, editor } = await openDocument('a\nb\nc\n');
        // Selected from the start of the third line back to the end of the second: the cursor is at the end of the second
        editor.selection = new vscode.Selection(new vscode.Position(2, 0), new vscode.Position(1, 1));
        const shown = nothingShown();

        await fetchAndInsert(editor, selection, { ...fakeDeps(shown), insertPositionSetting: () => 'cursor' });

        assert.deepStrictEqual(document.getText().split(/\r?\n/), ['a', 'b', ...problemLines, 'c', '']);
        assert.deepStrictEqual(shown.errors, []);
    });

    // Of several cursors the first decides — the primary selection, `editor.selection` —, whatever line the others are on
    test('with several cursors, the first decides', async () => {
        const { document, editor } = await openDocument('a\nb\nc\n');
        // The first cursor further in the third line; the second, further in the first, would have the text below that one
        editor.selections = [new vscode.Selection(2, 1, 2, 1), new vscode.Selection(0, 1, 0, 1)];
        const shown = nothingShown();

        await fetchAndInsert(editor, selection, { ...fakeDeps(shown), insertPositionSetting: () => 'cursor' });

        // Below the third line: above the empty line the document ends with
        assert.deepStrictEqual(document.getText().split(/\r?\n/), ['a', 'b', 'c', ...problemLines, '']);
        assert.deepStrictEqual(shown.errors, []);
    });

    // The setting and the cursor are read once LeetCode has answered, not when the command ran: the text goes by what each is when
    // it appears. Read before the fetch, the setting would be `top` and the problem would go above the first line
    test('the setting set to cursor and the cursor moved while LeetCode answered: the problem goes by where the cursor is then', async () => {
        const { document, editor } = await openDocument('a\nb\nc\n');
        editor.selection = new vscode.Selection(0, 0, 0, 0);
        let setting: unknown = 'top';
        const shown = nothingShown();
        const deps = fetchedMeanwhile(shown, () => {
            setting = 'cursor';
            editor.selection = new vscode.Selection(2, 0, 2, 0);
        });
        deps.insertPositionSetting = () => setting;

        await fetchAndInsert(editor, selection, deps);

        assert.deepStrictEqual(document.getText().split(/\r?\n/), ['a', 'b', ...problemLines, 'c', '']);
        assert.deepStrictEqual(shown.errors, []);
    });

    // An editor whose document was closed while LeetCode answered takes no problem at `cursor` either, and that is reported as
    // the first suite's spec has it for `top`. The cursor was further in the second line when the editor closed, and the rule reads
    // the cursor's line of the document: on a line the document has not, the rule throws. VS Code gives it no such line [executed
    // 2026-11-30]: on 1.74.0 a closed document's text is read as it was, and on 1.148.0, where it reads as empty (CLAUDE.md,
    // Gotchas), the closed editor's selection reads as the document's start
    test('cursor, the editor closed while LeetCode answered: the problem is not put in, and that is reported', async () => {
        const { document, editor } = await openDocument('a\nb\nc\n');
        // Further in the second line: had the document stayed, the problem would go below it
        editor.selection = new vscode.Selection(1, 1, 1, 1);
        const shown = nothingShown();

        await fetchAndInsert(editor, selection, {
            ...fetchedMeanwhile(shown, () => vscode.commands.executeCommand('workbench.action.closeAllEditors')),
            insertPositionSetting: () => 'cursor',
        });

        // The premises of what follows: the document is closed, and nothing of the problem is in it
        assert.strictEqual(document.isClosed, true);
        assert.strictEqual(document.getText().includes(problem.title), false);
        assert.deepStrictEqual(shown.fetched, [selection]);
        assert.deepStrictEqual(shown.errors, [editRejected]);
        assert.deepStrictEqual(shown.information, []);
    });
});

// BACKLOG P1-4a. The setting `leetcode.insertPosition`, from VS Code's own configuration to the document: the seam's own reader
// (`insertPositionSetting`, src/fetchAndInsert.ts), which it falls back to when it is given no other. What the rule makes of the
// value is the suite above's, and src/test/unit/insertPosition.test.ts's.
suite('the setting leetcode.insertPosition, from VS Code', () => {
    // A test writes the setting into the user settings of this test's profile. It is put back afterwards, whatever the test came
    // to, and checked: `cursor` left behind would have every later insert go by the cursor. The editors are closed first, so that
    // a failed check leaves none open either.
    teardown(async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
        await vscode.workspace.getConfiguration('leetcode').update('insertPosition', undefined, vscode.ConfigurationTarget.Global);
        assert.strictEqual(vscode.workspace.getConfiguration('leetcode').get<unknown>('insertPosition'), 'top', 'the setting leetcode.insertPosition is back at its default');
    });

    // At `top` from VS Code the problem goes above the first line: the first suite's spec, which gives no reader
    test('read from VS Code: set to cursor, the problem goes by the cursor', async () => {
        const { document, editor } = await openDocument('a\nb\nc\n');
        editor.selection = new vscode.Selection(1, 1, 1, 1);
        await vscode.workspace.getConfiguration('leetcode').update('insertPosition', 'cursor', vscode.ConfigurationTarget.Global);
        // That VS Code stored the value is the premise of what follows, so it is read back, from an object obtained now (CLAUDE.md, Gotchas)
        assert.strictEqual(vscode.workspace.getConfiguration('leetcode').get<unknown>('insertPosition'), 'cursor');
        const shown = nothingShown();

        // No reader is given: the seam's own reads VS Code
        await fetchAndInsert(editor, selection, fakeDeps(shown));

        assert.deepStrictEqual(document.getText().split(/\r?\n/), ['a', 'b', ...problemLines, 'c', '']);
        assert.deepStrictEqual(shown.errors, []);
    });
});
