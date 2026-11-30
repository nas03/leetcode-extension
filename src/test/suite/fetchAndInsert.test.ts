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

suite('fetchAndInsert', () => {
    // No dirty untitled editor is left open for later tests.
    teardown(async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    });

    // Untitled: needs no workspace and writes nothing to disk.
    async function openDocument() {
        const document = await vscode.workspace.openTextDocument({ language: 'python', content: 'x = 1\n' });
        const editor = await vscode.window.showTextDocument(document);
        return { document, editor };
    }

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
