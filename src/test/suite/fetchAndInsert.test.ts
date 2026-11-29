/**
 * Drives `fetchAndInsert` — what the command runs once a problem is picked — inside VS Code with a fake
 * fetch. Nothing here reaches LeetCode or waits for user input (CLAUDE.md, "UI seam"), and the messages
 * the seam asks to show are recorded, not shown (the last spec runs under VS Code's own progress).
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

        await fetchAndInsert(() => editor, selection, fakeDeps(shown));

        assert.deepStrictEqual(shown.fetched, [selection]);
        // The document afterwards, line by line: the inserted text, then the line the document started with
        assert.deepStrictEqual(document.getText().split(/\r?\n/), [
            'r"""',
            'Binary Tree Inorder Traversal',
            'LeetCode 94 - Difficulty: Easy',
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

        await fetchAndInsert(() => editor, selection, fakeDeps(shown, error));

        assert.strictEqual(document.getText(), 'x = 1\n');
        assert.deepStrictEqual(shown.errors, [`Error: ${error.message}`]);
        assert.deepStrictEqual(shown.information, []);
    });

    test('shows a rejection that is not an Error as its text', async () => {
        const shown = nothingShown();

        await fetchAndInsert(() => undefined, selection, fakeDeps(shown, 'LeetCode is down'));

        assert.deepStrictEqual(shown.errors, ['Error: LeetCode is down']);
        assert.deepStrictEqual(shown.information, []);
    });

    test('with no editor to insert into, it reports that and shows no success message', async () => {
        const shown = nothingShown();
        // No progress function: this one runs under VS Code's own progress notification, as the command does
        const deps = { ...fakeDeps(shown), withProgress: undefined };

        await fetchAndInsert(() => undefined, selection, deps);

        // The editor is read after the fetch, so the fetch has happened
        assert.deepStrictEqual(shown.fetched, [selection]);
        assert.deepStrictEqual(shown.errors, ['No active editor found. Please open a file first.']);
        assert.deepStrictEqual(shown.information, []);
    });
});
