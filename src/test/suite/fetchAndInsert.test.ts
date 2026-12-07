/**
 * Drives `fetchAndInsert` — what the commands run once they have a problem, picked or looked up as today's
 * challenge — inside VS Code with a fake fetch. Nothing here reaches LeetCode or waits for user input
 * (CLAUDE.md, "UI seam"), and the messages the seam asks to show are recorded, not shown.
 */
import * as assert from 'assert';
import { chmod, mkdtemp, readFile, stat, writeFile } from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { FetchAndInsertDeps, fetchAndInsert, outputPanelMessage, ProblemSelection } from '../../fetchAndInsert';
import { LeetCodeError } from '../../leetcodeApi';
import { LeetCodeProblem } from '../../leetcodeCrawler';
import { docstringUrl, formatProblemContent } from '../../text/python';
import { asVSCodeWritesIt, inLineEndingsOf, removeFolder } from './everyOS';
import { withOutputChannel } from './outputPanel';
import { openUntitled } from './untitled';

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

// Untitled: needs no workspace and writes nothing to disk. Python's unless the test names another language. Opened through `openUntitled`, which
// reads the document back and opens again where VS Code gave another (CLAUDE.md, Gotchas; BACKLOG P2-201a)
async function openDocument(content = 'x = 1\n', language = 'python') {
    const document = await openUntitled(language, content);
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

/** `fakeDeps(shown)`, resolving with `fetched` instead of `problem` (BACKLOG P1-4b). */
function fetching(shown: Shown, fetched: LeetCodeProblem): FetchAndInsertDeps {
    const deps = fakeDeps(shown);
    deps.fetchProblem = async (picked) => {
        shown.fetched.push(picked);
        return fetched;
    };
    return deps;
}

/** What is typed meanwhile, for `typedMeanwhile`. */
interface TypedMeanwhile {
    /** Where it is typed: the start of the document unless given. */
    at?: vscode.Position;
    /** What is typed: `typed meanwhile` and a line break, a line of its own, unless given. */
    text?: string;
    /** Where the cursor is left, as a keystroke leaves it after what it typed: where it was unless given. */
    cursor?: vscode.Position;
    /** Before how many of the seam's attempts it is typed: before the first alone unless given. The seam makes two (BACKLOG P2-188). */
    beforeAttempts?: number;
}

/**
 * `deps` with the seam's step between its read of the document and its edit (`beforeEdit`) starting another edit of `editor` at once and
 * not waiting for it: another change to the document is on its way as the seam inserts — a keystroke, say. Measured in VS Code 1.74.0
 * and 1.148.0, the second of two such edits resolves `false` and inserts nothing, and the first is applied. Started after the read, the
 * edit is on its way for certain when the seam builds its own; from this step to the edit the seam awaits nothing, as its comment by the
 * call says. [executed 2026-12-01] In 200 runs on each of 1.74.0 and 1.148.0 the seam's edit was refused every time, the competing
 * edit's change event reaching the extension host 1.0 ms after it at the earliest: nothing VS Code sent back was read before the seam's
 * edit went out. So no timing is rested on, and what the seam awaits before its read is of no concern to the spec. [executed 2026-12-01,
 * 1.148.0, `src/fetchAndInsert.ts` changed by hand; the specs as P2-181 had them, both asserting the message] With 25 ms put before the
 * read, the two specs went red while they started the edit from the progress report, as they did up to P2-181, and stayed green once they
 * started it here. A hop is not seen: one macrotask's hop put between this step and the edit [1.74.0 and 1.148.0] left the edit refused
 * every time and the specs green, where 25 ms there [1.148.0] had it applied every time and the two specs red — both, as P2-181 had
 * them; three of the five since P2-188 (CLAUDE.md, Gotchas) — and with the specs of P2-188 one macrotask's hop put there left the whole
 * suite green too [executed 2026-12-01, 1.148.0, one run: 235 passing and 4 pending, as on the clean tree]. So the suite does not hold
 * the seam to it: a unit spec reads it from the source (`src/test/unit/fetchAndInsert.source.test.ts`, BACKLOG P2-189) (BACKLOG P2-181).
 *
 * Since BACKLOG P2-188 the seam makes two attempts, and the step runs before each. Started once (`beforeAttempts` 1), the competing edit
 * has the seam's first refused, and the problem goes in on the second attempt: at the step before that attempt, the document as the
 * extension host reads it holds what was typed. Started before both, both of the seam's edits are refused and the message is shown.
 * [executed 2026-12-01, VS Code 1.74.0 and 1.148.0: four of the specs of P2-188, all but the replace suite's of a second refusal, each in a
 * loop of 200 runs on each version, a throwaway since removed] Every time, each outcome as its spec states it.
 */
function typedMeanwhile(deps: FetchAndInsertDeps, editor: vscode.TextEditor, typed: TypedMeanwhile = {}): FetchAndInsertDeps {
    const { at = new vscode.Position(0, 0), text = 'typed meanwhile\n', cursor, beforeAttempts = 1 } = typed;
    let attempts = 0;
    deps.beforeEdit = () => {
        if (attempts >= beforeAttempts) {
            return;
        }
        attempts += 1;
        void editor.edit((editBuilder) => editBuilder.insert(at, text));
        if (cursor !== undefined) {
            editor.selection = new vscode.Selection(cursor, cursor);
        }
    };
    return deps;
}

/**
 * The problem as lines: the lines the seam's text holds. The text ends with a line break, which leaves an empty line behind when
 * it is split — not one of the problem's, so it is taken off: where the text goes among lines that go on, none is added.
 */
const problemLines = formatProblemContent(problem).split('\n').slice(0, -1);

/**
 * What VS Code's `type` command does with `text`: it goes into the editor that has the focus, and into no file when none has it
 * [executed 2026-12-01, VS Code 1.74.0 and 1.148.0] — how a spec reads where the focus is.
 */
function type(text: string): Thenable<unknown> {
    return vscode.commands.executeCommand('type', { text });
}

/**
 * The column of the group that shows `document` as the modified side of a diff editor — the side with the changes —; `undefined` when
 * no diff editor has the document as that side. A diff's tab is a `TabInputTextDiff`, not the `TabInputText` of a text editor's tab
 * (BACKLOG P2-186). Which tab is in front is not read here: `diffInFront`. With the file as a diff's original side (BACKLOG P2-198), a spec
 * asks it of the diff's other document, the modified side, to find the diff's group.
 */
function diffGroupColumn(document: vscode.TextDocument): vscode.ViewColumn | undefined {
    const uri = document.uri.toString();
    const group = vscode.window.tabGroups.all.find((candidate) => candidate.tabs.some((tab) =>
        tab.input instanceof vscode.TabInputTextDiff && tab.input.modified.toString() === uri));
    return group?.viewColumn;
}

/**
 * Whether `original` and `modified` are shown as the two sides of a diff editor, and as nothing else: the diff is in front of its
 * group. The sides are among VS Code's visible editors, each with `viewColumn` `undefined` [executed 2026-12-01, VS Code 1.74.0 and
 * 1.148.0], so whether a diff is in front is read from them and not from the tab model: on 1.74.0, right after a file's own tab was
 * shown over the diff, `tab.isActive` still named the diff, where the visible editors were that tab's editor alone.
 */
function diffInFront(original: vscode.TextDocument, modified: vscode.TextDocument): boolean {
    const sides = vscode.window.visibleTextEditors.filter((visible) => visible.document === original || visible.document === modified);
    return sides.length === 2 && sides.every((side) => side.viewColumn === undefined);
}

/**
 * The tabs that show `document` as a text editor's — a `TabInputText` —, in any group (BACKLOG P2-197).
 */
function textTabsOf(document: vscode.TextDocument): vscode.Tab[] {
    const uri = document.uri.toString();
    return vscode.window.tabGroups.all.flatMap((group) => [...group.tabs]).filter((tab) =>
        tab.input instanceof vscode.TabInputText && tab.input.uri.toString() === uri);
}

/**
 * The tabs of diff editors that hold `document` as either side — a `TabInputTextDiff` —, in any group: the file's only tab when it is open in
 * a diff editor alone (BACKLOG P2-197).
 */
function diffTabsOf(document: vscode.TextDocument): vscode.Tab[] {
    const uri = document.uri.toString();
    return vscode.window.tabGroups.all.flatMap((group) => [...group.tabs]).filter((tab) =>
        tab.input instanceof vscode.TabInputTextDiff && (tab.input.original.toString() === uri || tab.input.modified.toString() === uri));
}

/** What `openDiffAlone` leaves. */
interface DiffAlone {
    /** The folder of the two files: removed once the spec is done (`closeDiffAlone`). */
    folder: string;
    document: vscode.TextDocument;
    /** The diff's other side, a file the specs hold unchanged. */
    original: vscode.TextDocument;
    /** The editor a command reads when it runs in the diff: the file as the side with the changes. */
    side: vscode.TextEditor;
    /** The column of the group the diff is in. */
    column: vscode.ViewColumn | undefined;
}

/**
 * The file of BACKLOG P2-197: a file on disk, open in a diff editor alone — as the side with the changes, with no text tab of its own —, in the
 * group that is active. An untitled document cannot be had so: its text tab keeps it alive, and closing that tab with the diff open closes the
 * document [executed 2026-12-03, VS Code 1.74.0 and 1.149.0]. The diff is opened by VS Code's own command `vscode.diff`, as in the specs of
 * BACKLOG P2-186, and waited for as there.
 */
async function openDiffAlone(): Promise<DiffAlone> {
    const folder = await mkdtemp(path.join(os.tmpdir(), 'leetcode-diff-'));
    const file = path.join(folder, 'solution.py');
    const before = path.join(folder, 'before.py');
    await writeFile(file, 'x = 1\n');
    await writeFile(before, 'before\n');
    const document = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
    const original = await vscode.workspace.openTextDocument(vscode.Uri.file(before));
    await vscode.commands.executeCommand('vscode.diff', original.uri, document.uri, 'the file');
    await until(() => diffInFront(original, document), 'the diff is in front');
    const side = vscode.window.visibleTextEditors.find((visible) => visible.document === document);
    assert.ok(side !== undefined, 'the file is the diff\'s modified side');
    assert.strictEqual(vscode.window.activeTextEditor, side, 'the file\'s side is the active editor');
    assert.deepStrictEqual(textTabsOf(document), [], 'the file has no text tab of its own');
    return { folder, document, original, side, column: diffGroupColumn(document) };
}

/** Closes what `openDiffAlone` left open and removes its folder. */
async function closeDiffAlone(folder: string): Promise<void> {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await removeFolder(folder);
}

function pause(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Resolves once `ready()` holds. Fails the test when it still does not 2 s later. */
async function until(ready: () => boolean, what: string): Promise<void> {
    for (let i = 0; i < 400 && !ready(); i++) {
        await pause(5);
    }
    assert.ok(ready(), `${what}: not within 2 s`);
}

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

    // BACKLOG P2-42. [executed 2026-12-04, VS Code 1.74.0 and 1.149.0] With the Output panel focused, VS Code's active editor is the channel's, and an edit of it
    // resolves `true` and leaves its text as it was: up to this item the seam reported a problem fetched that was not there. It is now reported before
    // anything is fetched. That the channel's editor is the active one is `showOutputChannel`'s to hold (`./outputPanel.ts`)
    test('an Output channel shown as the active editor cannot hold the problem: that is reported before anything is fetched, and no success message is shown', async () => {
        await withOutputChannel(async (output) => {
            const shown = nothingShown();
            await fetchAndInsert(output.editor, selection, fakeDeps(shown));

            assert.deepStrictEqual(shown.fetched, []);
            assert.deepStrictEqual(shown.progress, []);
            assert.deepStrictEqual(shown.errors, [outputPanelMessage]);
            assert.deepStrictEqual(shown.information, []);
            assert.strictEqual(output.editor.document.getText(), inLineEndingsOf(output.editor.document, 'output line 1\n'));
        });
    });

    // BACKLOG P2-42, the decision to leave this as VS Code has it. [executed 2026-12-04, VS Code 1.74.0 and 1.149.0] A file whose mode is 0o444 takes the problem as it takes
    // typed text: VS Code does not call it read-only — typed text goes in, and `workspace.fs.stat` reports no read-only permission for it —, the document is
    // dirty afterwards, and `document.save()` resolves `false`, the document staying dirty with what it holds. The seam cannot see it before the fetch but
    // through the file's mode, which does not say that a save will fail, so nothing is refused, and the success message is true: the problem is in the editor.
    // Saving is not asked for here: what VS Code shows for a save that fails was not read, and no spec reads a notification
    test('a file that is read-only on disk takes the problem, as it takes typed text: nothing is refused before the fetch', async () => {
        const folder = await mkdtemp(path.join(os.tmpdir(), 'leetcode-readonly-'));
        const file = path.join(folder, 'solution.py');
        try {
            await writeFile(file, 'x = 1\n');
            await chmod(file, 0o444);
            const document = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
            const editor = await vscode.window.showTextDocument(document);
            const shown = nothingShown();
            // The premise: nobody may write the file — on Windows its read-only attribute is its mode here
            assert.strictEqual((await stat(file)).mode & 0o222, 0, 'the file is read-only');
            await fetchAndInsert(editor, selection, fakeDeps(shown));

            assert.deepStrictEqual(shown.fetched, [selection]);
            assert.deepStrictEqual(shown.errors, []);
            assert.deepStrictEqual(shown.information, ['Successfully fetched problem: Binary Tree Inorder Traversal (Easy)']);
            assert.strictEqual(document.getText(), formatProblemContent(problem) + 'x = 1\n');
            assert.strictEqual(document.isDirty, true);
        } finally {
            await vscode.commands.executeCommand('workbench.action.closeAllEditors');
            // Writable again, or the folder cannot go on Windows; where the file was never written there is nothing to make writable
            await chmod(file, 0o644).catch(() => undefined);
            await removeFolder(folder);
        }
    });

    // BACKLOG P2-188 (decided by a human, 2026-12-01). Up to it this spec said the opposite — the refusal is reported, with no second
    // attempt —, as the next one says of two refusals. Changed on purpose, under that decision: the seam tries once more, on the document
    // as it is then, and what was typed is in it by then (`typedMeanwhile`)
    test('an edit refused because something was typed meanwhile is tried once more on the document as it is then: the problem goes in above what was typed', async () => {
        const { document, editor } = await openDocument();
        const shown = nothingShown();

        await fetchAndInsert(editor, selection, typedMeanwhile(fakeDeps(shown), editor));

        assert.strictEqual(document.getText(), [...problemLines, 'typed meanwhile', 'x = 1', ''].join('\n'));
        // Asked for the problem once, and said as an insert is
        assert.deepStrictEqual(shown.fetched, [selection]);
        assert.deepStrictEqual(shown.information, ['Successfully fetched problem: Binary Tree Inorder Traversal (Easy)']);
        assert.deepStrictEqual(shown.errors, []);
    });

    test('typed before the second attempt as well: the second refusal is reported, and no success message is shown', async () => {
        const { document, editor } = await openDocument();
        const shown = nothingShown();

        await fetchAndInsert(editor, selection, typedMeanwhile(fakeDeps(shown), editor, { beforeAttempts: 2 }));

        // Both lines typed, one before each attempt, and nothing of the problem
        assert.strictEqual(document.getText(), 'typed meanwhile\ntyped meanwhile\nx = 1\n');
        assert.deepStrictEqual(shown.errors, [editRejected]);
        assert.deepStrictEqual(shown.information, []);
    });

    // VS Code refuses the edit when the editor a command read is not there when the problem is: closed, or with
    // another file shown in its group. Measured in VS Code 1.74.0 and 1.148.0. A closed document is reported; one that is
    // still open is shown again and takes the problem (BACKLOG P2-41, the next two specs)
    test('an editor closed while LeetCode answered does not take the problem: that is reported, and no success message is shown', async () => {
        const { editor } = await openDocument();
        const shown = nothingShown();

        await fetchAndInsert(editor, selection, fetchedMeanwhile(shown, () => vscode.commands.executeCommand('workbench.action.closeAllEditors')));

        assert.deepStrictEqual(shown.fetched, [selection]);
        assert.deepStrictEqual(shown.errors, [editRejected]);
        assert.deepStrictEqual(shown.information, []);
    });

    // BACKLOG P2-41 (decided by a human, 2026-11-30). Up to it this spec said the opposite: the file switched away from took nothing,
    // and that was reported. Changed on purpose, under that decision. Since P2-180 (a human's decision of the same day) this spec asserts
    // no more of the focus than that the file is in front of its group: up to it it also asserted that `activeTextEditor` was that file,
    // which then held the focus. Where keys go afterwards is the two specs of P2-180 and P2-185 further down to state
    test('an editor switched away from while LeetCode answered is shown again in front of its group and takes the problem; the file shown in its place does not', async () => {
        const { document, editor } = await openDocument();
        const column = editor.viewColumn;
        const shown = nothingShown();
        const other = await openUntitled('python', 'other\n');

        // Shown in the same group: the first file is still open, but no longer in front
        await fetchAndInsert(editor, selection, fetchedMeanwhile(shown, async () => {
            await vscode.window.showTextDocument(other);
            // The premise: the editor read is no longer visible, so VS Code would refuse an edit to it
            assert.ok(!vscode.window.visibleTextEditors.includes(editor), 'the first editor is hidden');
        }));

        assert.strictEqual(document.getText(), [...problemLines, 'x = 1', ''].join('\n'));
        assert.strictEqual(other.getText(), 'other\n');
        // In front of the group it was in; the file shown in its place is no longer in front there
        assert.ok(vscode.window.visibleTextEditors.some((visible) => visible.document === document && visible.viewColumn === column));
        assert.ok(!vscode.window.visibleTextEditors.some((visible) => visible.document === other));
        assert.deepStrictEqual(shown.fetched, [selection]);
        assert.deepStrictEqual(shown.errors, []);
        assert.deepStrictEqual(shown.information, ['Successfully fetched problem: Binary Tree Inorder Traversal (Easy)']);
    });

    // BACKLOG P2-469 (a human's decision, 2026-12-07): a notebook whose cell the command ran in, hidden meanwhile behind another file of its group, is
    // shown again in front of its group before the cell takes the problem, as a text file is. [executed 2026-12-06, VS Code 1.74.0 and 1.149.0, P2-434's
    // record] VS Code kept the cell's editor among the visible editors with the notebook hidden, and the problem went into the hidden cell — on 1.149.0
    // the notebook stayed behind the other file
    test('a notebook whose cell the command ran in, hidden meanwhile behind another file, is shown again in front of its group and its cell takes the problem', async () => {
        const folder = await mkdtemp(path.join(os.tmpdir(), 'leetcode-notebook-'));
        const file = path.join(folder, 'probe.ipynb');
        try {
            const cell = { cell_type: 'code', execution_count: null, metadata: {}, outputs: [], source: ['x = 1'] };
            await writeFile(file, JSON.stringify({ cells: [cell], metadata: {}, nbformat: 4, nbformat_minor: 5 }));
            const uri = vscode.Uri.file(file);
            await vscode.commands.executeCommand('vscode.open', uri);
            await until(() => vscode.window.activeTextEditor?.document.uri.scheme === 'vscode-notebook-cell', 'the cell\'s editor active');
            const editor = vscode.window.activeTextEditor as vscode.TextEditor;
            const notebookTab = () => vscode.window.tabGroups.all.flatMap((group) => group.tabs)
                .find((tab) => tab.input instanceof vscode.TabInputNotebook && tab.input.uri.toString() === uri.toString());
            const other = await openUntitled('python', 'other\n');
            const shown = nothingShown();

            await fetchAndInsert(editor, selection, fetchedMeanwhile(shown, async () => {
                await vscode.window.showTextDocument(other);
                // The premise: the notebook is behind the other file, no notebook editor visible
                await until(() => notebookTab()?.isActive === false && vscode.window.visibleNotebookEditors.length === 0, 'the notebook hidden');
            }));

            // A cell's text takes the platform's line endings — CRLF on Windows (CI run 47730674946; CLAUDE.md, Gotchas)
            assert.strictEqual(editor.document.getText(), inLineEndingsOf(editor.document, formatProblemContent(problem) + 'x = 1'));
            assert.strictEqual(other.getText(), inLineEndingsOf(other, 'other\n'));
            await until(() => notebookTab()?.isActive === true, 'the notebook\'s tab active');
            assert.ok(vscode.window.visibleNotebookEditors.some((visible) => visible.notebook.uri.toString() === uri.toString()), 'the notebook visible');
            assert.deepStrictEqual(shown.errors, []);
            assert.deepStrictEqual(shown.information, ['Successfully fetched problem: Binary Tree Inorder Traversal (Easy)']);
        } finally {
            await vscode.commands.executeCommand('workbench.action.closeAllEditors');
            await removeFolder(folder);
        }
    });

    test('an editor switched away from twice while LeetCode answered is shown again and takes the problem; neither other file does', async () => {
        const { document, editor } = await openDocument();
        const column = editor.viewColumn;
        const shown = nothingShown();
        const second = await openUntitled('python', 'second\n');
        const third = await openUntitled('python', 'third\n');

        await fetchAndInsert(editor, selection, fetchedMeanwhile(shown, async () => {
            await vscode.window.showTextDocument(second);
            await vscode.window.showTextDocument(third);
        }));

        assert.strictEqual(document.getText(), [...problemLines, 'x = 1', ''].join('\n'));
        assert.strictEqual(second.getText(), 'second\n');
        assert.strictEqual(third.getText(), 'third\n');
        // In front of its group; neither other file is
        assert.ok(vscode.window.visibleTextEditors.some((visible) => visible.document === document && visible.viewColumn === column));
        assert.ok(!vscode.window.visibleTextEditors.some((visible) => visible.document === second || visible.document === third));
        assert.deepStrictEqual(shown.errors, []);
        assert.deepStrictEqual(shown.information, ['Successfully fetched problem: Binary Tree Inorder Traversal (Easy)']);
    });

    // BACKLOG P2-180 (decided by a human, 2026-11-30): never take the focus. Up to it the file shown again took it, so keys typed meanwhile
    // in another group — or in the terminal, a QuickPick — went into it. Where keys go is read from where VS Code's `type` command writes
    // them: into the editor that has the focus. That needs a window keys reach; in one they do not the spec skips itself rather than pass
    // without looking. The key typed after the problem is read the same way since BACKLOG P2-377, with one difference: it comes once the
    // seam has shown the file again, so a key that reaches no file is put down to the window where VS Code then says it has not the
    // desktop's focus; with the focus the window's, that key is red, as the assertion says. P2-185 (2026-12-01) excepts one case, the focus
    // in a file of the group shown into: the spec after the next one
    test('shown again while the focus is in another group: the focus stays there, and keys keep going into the file that has it', function (this: Mocha.Context) {
        return (async () => {
            const { document, editor } = await openDocument();
            const column = editor.viewColumn;
            const shown = nothingShown();
            const other = await openUntitled('python', 'other\n');
            const beside = await openUntitled('python', 'beside\n');
            let besideColumn: vscode.ViewColumn | undefined;
            let keysArrive = false;

            await fetchAndInsert(editor, selection, fetchedMeanwhile(shown, async () => {
                await vscode.window.showTextDocument(other, column);
                const besideEditor = await vscode.window.showTextDocument(beside, vscode.ViewColumn.Beside);
                besideColumn = besideEditor.viewColumn;
                // A key typed reaches the file that has the focus, or does not
                await type('#');
                keysArrive = beside.getText() === '#beside\n';
            }));
            // Read before the skip, so that a fetch that failed on the way is red, not pending
            assert.deepStrictEqual(shown.errors, []);
            assert.notStrictEqual(besideColumn, column, 'the focus is in a second group');
            if (!keysArrive) {
                this.skip();
            }
            await type('*');

            assert.strictEqual(document.getText(), [...problemLines, 'x = 1', ''].join('\n'));
            // In front of its own group, and not focused: VS Code's active editor is still the other group's file
            assert.ok(vscode.window.visibleTextEditors.some((visible) => visible.document === document && visible.viewColumn === column));
            assert.ok(!vscode.window.visibleTextEditors.some((visible) => visible.document === other));
            assert.strictEqual(vscode.window.activeTextEditor?.document, beside);
            assert.strictEqual(other.getText(), 'other\n');
            assert.deepStrictEqual(shown.errors, []);
            // Read before the second skip, as above: nothing of it needs the key. The three files hold what they held before the key — so
            // the key typed after the problem reached no file —: pending, not red, where VS Code then says the window has not the desktop's
            // focus, lost since the first key, as another VS Code starting takes it. VS Code tells of the window's state on its own time, so
            // 100 ms pass first, as `waitingForItsList` in `extension.test.ts` waits before it reads a loss; any other text is red below
            // (BACKLOG P2-377)
            if (beside.getText() === '#beside\n') {
                await pause(100);
                if (!vscode.window.state.focused) {
                    this.skip();
                }
            }
            // Still the file that has the focus: both keys went into it, the one typed after the problem was put in included — where the
            // cursor stands, after the first
            assert.strictEqual(beside.getText(), '#*beside\n');
        })();
    });

    // BACKLOG P2-185 (decided by a human, 2026-12-01): shown again over the file of its own group that has the focus, the file shown again
    // takes the focus — a key typed afterwards goes into the file with the problem, as before P2-180. Up to P2-180 it always took it; under
    // P2-180 it took it never, and this spec said the opposite: the file that had the focus was shown over, and no editor had the focus
    // afterwards [executed 2026-12-01, VS Code 1.74.0 and 1.148.0]. The two cases — the focus in a file of this group, the focus in a file
    // of another group (the spec above) — the seam tells apart by VS Code's active editor: a file of this group here, which does not say
    // whether it has the focus [executed 2026-12-01, both versions: named as well with the focus in the terminal or in a QuickPick, so
    // there the focus is taken too — BACKLOG P2-190]. Where keys go is read from where VS Code's `type` command writes them, as in the
    // spec above, and the spec skips itself where keys do not reach the window — the key typed after the problem too, since BACKLOG
    // P2-377, as the spec above reads it
    test('shown again over the focused file of its own group: the file shown again takes the focus, and a key typed afterwards goes into it', function (this: Mocha.Context) {
        return (async () => {
            const { document, editor } = await openDocument();
            const column = editor.viewColumn;
            const shown = nothingShown();
            const other = await openUntitled('python', 'other\n');
            let keysArrive = false;

            await fetchAndInsert(editor, selection, fetchedMeanwhile(shown, async () => {
                await vscode.window.showTextDocument(other);
                // A key typed reaches the file in front, which has the focus, or does not
                await type('#');
                keysArrive = other.getText() === '#other\n';
            }));
            // Read before the skip, so that a fetch that failed on the way is red, not pending
            assert.deepStrictEqual(shown.errors, []);
            if (!keysArrive) {
                this.skip();
            }
            await type('*');

            // In front of its own group, over the file that had the focus. Read before the skip, as the spec above reads what needs no key
            assert.ok(vscode.window.visibleTextEditors.some((visible) => visible.document === document && visible.viewColumn === column));
            assert.ok(!vscode.window.visibleTextEditors.some((visible) => visible.document === other));
            assert.deepStrictEqual(shown.errors, []);
            assert.deepStrictEqual(shown.information, ['Successfully fetched problem: Binary Tree Inorder Traversal (Easy)']);
            // As in the spec above (BACKLOG P2-377): the two files hold what they held before the key — so it reached no file —. Pending,
            // not red, where VS Code then says the window has not the desktop's focus; any other text is red below — the key in the other
            // file, a file otherwise changed
            if (document.getText() === [...problemLines, 'x = 1', ''].join('\n') && other.getText() === '#other\n') {
                await pause(100);
                if (!vscode.window.state.focused) {
                    this.skip();
                }
            }
            // The key typed after the problem is in the file shown again, which took the focus — alone: with it taken off, the file is as
            // an insert leaves it —, and the file that had the focus got nothing more
            const withKey = document.getText();
            assert.ok(withKey.includes('*'), 'the key typed after the problem went into the file shown again');
            assert.strictEqual(withKey.replace('*', ''), [...problemLines, 'x = 1', ''].join('\n'));
            assert.strictEqual(other.getText(), '#other\n');
        })();
    });

    // BACKLOG P2-191 (decided by a human, 2026-12-03): shown again over a view that is no text editor in front of its own group — the Settings UI
    // here; a Markdown preview, an image preview and a notebook alike by P2-191's record — with the focus on that view, the file shown again
    // takes the focus too: one rule with P2-185 and P2-190, the group being VS Code's active one. Up to P2-191 the seam asked for no focus here,
    // VS Code's active editor being `undefined`, and a key typed afterwards went into no file [executed 2026-12-03, VS Code 1.74.0; P2-191's
    // record]. Read by keys as the two specs above read them: a key typed into the file before the view is opened tells whether keys reach the
    // window — pending where they do not —, and the key typed after the problem is pending, not red, where it reached no file and VS Code then
    // says the window has not the desktop's focus (BACKLOG P2-377)
    test('shown again over the Settings UI focused in front of its own group: the file shown again takes the focus, and a key typed afterwards goes into it', function (this: Mocha.Context) {
        return (async () => {
            const { document, editor } = await openDocument();
            const column = editor.viewColumn;
            const shown = nothingShown();
            let keysArrive = false;
            let fileHidden = false;
            let groupActive = false;

            await fetchAndInsert(editor, selection, fetchedMeanwhile(shown, async () => {
                // A key typed reaches the file in front, which has the focus, or does not
                await type('#');
                keysArrive = document.getText() === '#x = 1\n';
                await vscode.commands.executeCommand('workbench.action.openSettings');
                await until(() => vscode.window.activeTextEditor === undefined, 'the Settings UI in front, no active editor');
                // The premise, from the API: no active editor (waited for above), the file no longer shown, and its group the active one
                fileHidden = !vscode.window.visibleTextEditors.some((visible) => visible.document === document);
                groupActive = vscode.window.tabGroups.activeTabGroup.viewColumn === column;
            }));
            // Read before the skip, so that a fetch that failed on the way, or a premise not met, is red, not pending
            assert.deepStrictEqual(shown.errors, []);
            assert.ok(fileHidden, 'the Settings UI was in front of the file\'s group');
            assert.ok(groupActive, 'the file\'s group was the active one');
            if (!keysArrive) {
                this.skip();
            }
            const inserted = [...problemLines, '#x = 1', ''].join('\n');
            // In front of its own group again, over the Settings UI
            assert.ok(vscode.window.visibleTextEditors.some((visible) => visible.document === document && visible.viewColumn === column));
            assert.strictEqual(document.getText(), inserted);
            assert.deepStrictEqual(shown.information, ['Successfully fetched problem: Binary Tree Inorder Traversal (Easy)']);
            await type('*');

            // The file holds what it held before the key — so the key reached no file —: pending, not red, where keys no longer reach the
            // window. Read by a control and not, as the specs above read it, by VS Code's saying that the window has not the desktop's focus
            // (BACKLOG P2-377): [executed 2026-12-03, VS Code 1.149.0] the window said so while keys reached its focused editor, and this spec
            // was pending under the seam of P2-185 where it is red now. The control: the file given the focus by the spec itself, and a key
            // typed; when it arrives, keys reach the window, and the key before it missed the file by the seam's doing
            if (document.getText() === inserted) {
                await vscode.window.showTextDocument(document, column);
                await type('+');
                if (document.getText() === inserted) {
                    this.skip();
                }
            }
            // The key typed after the problem is in the file shown again, which took the focus — alone: with it taken off, the file is as
            // the insert left it
            const withKey = document.getText();
            assert.ok(withKey.includes('*'), 'the key typed after the problem went into the file shown again');
            assert.strictEqual(withKey.replace('*', ''), inserted);
        })();
    });

    // BACKLOG P2-180 (decided by a human, 2026-11-30): shown in another group meanwhile, the file takes the problem there. Up to it the
    // seam brought the file to the front of the group the command ran in instead — over the file shown there —, and focused it
    test('shown in another group meanwhile: the file takes the problem there, and the group it was in is left as it is, the focus included', async () => {
        const { document, editor } = await openDocument();
        const shown = nothingShown();
        // The same file in a second group: the editor a command reads when it runs from there
        const split = await vscode.window.showTextDocument(document, vscode.ViewColumn.Beside);
        const column = split.viewColumn;
        const other = await openUntitled('python', 'other\n');

        await fetchAndInsert(split, selection, fetchedMeanwhile(shown, async () => {
            await vscode.window.showTextDocument(other, column);
            // The premises: the editor read is no longer visible, and the file is — in the first group
            assert.ok(!vscode.window.visibleTextEditors.includes(split), 'the editor read is hidden');
            assert.ok(vscode.window.visibleTextEditors.includes(editor), 'the file is visible in the first group');
        }));

        assert.strictEqual(document.getText(), [...problemLines, 'x = 1', ''].join('\n'));
        assert.strictEqual(other.getText(), 'other\n');
        // The first group shows the file, with the problem in it. The second still shows the other file, in front: the file is not
        // brought to the front of it
        assert.ok(vscode.window.visibleTextEditors.includes(editor));
        assert.ok(vscode.window.visibleTextEditors.some((visible) => visible.document === other && visible.viewColumn === column));
        assert.ok(!vscode.window.visibleTextEditors.some((visible) => visible.document === document && visible.viewColumn === column));
        // The focus stays where it was put meanwhile
        assert.strictEqual(vscode.window.activeTextEditor?.document, other);
        assert.deepStrictEqual(shown.errors, []);
        assert.deepStrictEqual(shown.information, ['Successfully fetched problem: Binary Tree Inorder Traversal (Easy)']);
    });

    // BACKLOG P2-186 (decided by a human, 2026-12-01): the modified side of a diff editor counts as the file being shown. With a diff
    // editor open, both its sides are among VS Code's visible editors, each with `viewColumn` `undefined`, the modified one is the active
    // editor, and the tab is a diff's, not a text editor's [executed 2026-12-01, VS Code 1.74.0 and 1.148.0]. So, since P2-180's branch of
    // another group, the problem goes into that side — the file's own document, which is what the command was run for — and never into
    // the diff's other side, another document. Up to P2-180 `hasTab` alone called such a file closed, and that was reported; no run had
    // put a problem into a side. The diff is opened by VS Code's own command `vscode.diff`, in the group that is active: here a second
    // one, opened meanwhile
    test('shown as the modified side of a diff editor in another group meanwhile: the file takes the problem there, the diff\'s other side does not, and neither group changes what it shows', async () => {
        const { document, editor } = await openDocument();
        const column = editor.viewColumn;
        const shown = nothingShown();
        const other = await openUntitled('python', 'other\n');
        const spare = await openUntitled('python', 'spare\n');
        const original = await openUntitled('python', 'original\n');
        let secondColumn: vscode.ViewColumn | undefined;

        await fetchAndInsert(editor, selection, fetchedMeanwhile(shown, async () => {
            // Another file in front of the file's group, and a second group, where the diff opens: the file as the side with the changes
            await vscode.window.showTextDocument(other);
            secondColumn = (await vscode.window.showTextDocument(spare, vscode.ViewColumn.Beside)).viewColumn;
            await vscode.commands.executeCommand('vscode.diff', original.uri, document.uri, 'the file');
            // The command's answer does not promise that VS Code's report of the window has reached the extension host: the diff is waited for
            await until(() => diffInFront(original, document), 'the diff is in front');
            // The premises: the editor read is hidden; the file is shown once, as the diff's modified side — in a second group, in
            // front there, the active editor — and as no text editor of its own
            assert.ok(!vscode.window.visibleTextEditors.includes(editor), 'the editor read is hidden');
            assert.notStrictEqual(secondColumn, column, 'the diff is in a second group');
            const sides = vscode.window.visibleTextEditors.filter((visible) => visible.document === document);
            assert.deepStrictEqual(sides.map((side) => side.viewColumn), [undefined], 'the file is shown as a side of the diff alone');
            assert.strictEqual(diffGroupColumn(document), secondColumn, 'the diff is in the second group');
            assert.strictEqual(vscode.window.activeTextEditor?.document, document, 'the diff\'s modified side is the active editor');
        }));

        // Read first, so that a premise that failed inside the fetch is red as itself: the seam reports its message as `Error: …`
        assert.deepStrictEqual(shown.errors, []);
        assert.strictEqual(document.getText(), [...problemLines, 'x = 1', ''].join('\n'));
        // The diff's other side is another document, and got nothing
        assert.strictEqual(original.getText(), 'original\n');
        assert.strictEqual(other.getText(), 'other\n');
        // The group the command ran in still shows the other file: nothing was brought to the front of it. The diff is still in front
        // of the second group — the file as its side, and as no text editor of its own —, and the active editor is still the diff's
        // side: all the API says of where the focus is (BACKLOG P2-180)
        assert.ok(vscode.window.visibleTextEditors.some((visible) => visible.document === other && visible.viewColumn === column), 'the first group shows the other file');
        assert.strictEqual(diffGroupColumn(document), secondColumn, 'the diff is still in the second group');
        assert.ok(diffInFront(original, document), 'the diff is still in front of the second group');
        assert.deepStrictEqual(
            vscode.window.visibleTextEditors.filter((visible) => visible.document === document).map((side) => side.viewColumn),
            [undefined],
            'the file is shown as the diff\'s side alone');
        assert.strictEqual(vscode.window.activeTextEditor?.document, document);
        assert.strictEqual(vscode.window.activeTextEditor?.viewColumn, undefined);
        assert.deepStrictEqual(shown.fetched, [selection]);
        assert.deepStrictEqual(shown.information, ['Successfully fetched problem: Binary Tree Inorder Traversal (Easy)']);
    });

    // The same with the diff over the file's own group, where `vscode.diff` opens one when that group is the active one: the branch is
    // the same, the group not being asked [executed 2026-12-01, both versions]. The decision names another group; its reason — the edit
    // lands in the file's document, which is what the command was run for — holds here too (BACKLOG P2-198, decided by a human 2026-12-02: as built). With
    // a side made not to count, the file's own tab is shown over the diff [executed 2026-12-01, both versions, the seam changed by
    // hand] — by the seam's rule without taking the focus, as a side's `viewColumn` is `undefined` and the active editor does not read as
    // a file of that group (read, not run)
    test('shown as the modified side of a diff editor over the file\'s own group meanwhile: the file takes the problem there, and the diff\'s other side does not', async () => {
        const { document, editor } = await openDocument();
        const column = editor.viewColumn;
        const shown = nothingShown();
        const original = await openUntitled('python', 'original\n');

        await fetchAndInsert(editor, selection, fetchedMeanwhile(shown, async () => {
            // A diff in front of the file's group, over the file's own tab: the file as the side with the changes
            await vscode.commands.executeCommand('vscode.diff', original.uri, document.uri, 'the file');
            // As in the spec above: the diff is waited for
            await until(() => diffInFront(original, document), 'the diff is in front');
            // The premises: the editor read is hidden; the diff is in front of the group, the file as its modified side
            assert.ok(!vscode.window.visibleTextEditors.includes(editor), 'the editor read is hidden');
            assert.strictEqual(diffGroupColumn(document), column, 'the diff is in the group the command ran in');
            assert.strictEqual(vscode.window.activeTextEditor?.document, document, 'the file is the diff\'s modified side');
        }));

        // Read first, as in the spec above
        assert.deepStrictEqual(shown.errors, []);
        assert.strictEqual(document.getText(), [...problemLines, 'x = 1', ''].join('\n'));
        assert.strictEqual(original.getText(), 'original\n');
        // The diff is still in front of the group, the file as its side alone: the file's own tab, behind it, was not brought to the
        // front
        assert.ok(diffInFront(original, document), 'the diff is still in front');
        assert.deepStrictEqual(
            vscode.window.visibleTextEditors.filter((visible) => visible.document === document).map((side) => side.viewColumn),
            [undefined],
            'the file is shown as the diff\'s side alone');
        assert.deepStrictEqual(shown.information, ['Successfully fetched problem: Binary Tree Inorder Traversal (Easy)']);
    });

    // BACKLOG P2-198 (decided by a human, 2026-12-02): the file as either side of a diff editor counts, since the edit lands in the
    // file's own document. Here the file is the original side, in a second group, the diff's modified side another document: the seam finds
    // the editor by document, whichever side holds it [executed 2026-12-01, VS Code 1.74.0 and 1.148.0]. Were the original side not to
    // count, the file's own tab would be shown again in front of the first group, over the other file — what the asserts on the groups read
    test('shown as the original side of a diff editor in another group meanwhile: the file takes the problem there, the diff\'s other side does not, and neither group changes what it shows', async () => {
        const { document, editor } = await openDocument();
        const column = editor.viewColumn;
        const shown = nothingShown();
        const other = await openUntitled('python', 'other\n');
        const spare = await openUntitled('python', 'spare\n');
        const modified = await openUntitled('python', 'modified\n');
        let secondColumn: vscode.ViewColumn | undefined;

        await fetchAndInsert(editor, selection, fetchedMeanwhile(shown, async () => {
            // Another file in front of the file's group, and a second group, where the diff opens: the file as the side without the changes
            await vscode.window.showTextDocument(other);
            secondColumn = (await vscode.window.showTextDocument(spare, vscode.ViewColumn.Beside)).viewColumn;
            await vscode.commands.executeCommand('vscode.diff', document.uri, modified.uri, 'the file');
            await until(() => diffInFront(document, modified), 'the diff is in front');
            // The premises: the editor read is hidden; the file is shown once, as the diff's original side in a second group, and as no
            // text editor of its own; the active editor is the diff's other side
            assert.ok(!vscode.window.visibleTextEditors.includes(editor), 'the editor read is hidden');
            assert.notStrictEqual(secondColumn, column, 'the diff is in a second group');
            const sides = vscode.window.visibleTextEditors.filter((visible) => visible.document === document);
            assert.deepStrictEqual(sides.map((side) => side.viewColumn), [undefined], 'the file is shown as a side of the diff alone');
            assert.strictEqual(diffGroupColumn(modified), secondColumn, 'the diff is in the second group');
            assert.strictEqual(vscode.window.activeTextEditor?.document, modified, 'the diff\'s modified side is the active editor');
        }));

        // Read first, so that a premise that failed inside the fetch is red as itself
        assert.deepStrictEqual(shown.errors, []);
        assert.strictEqual(document.getText(), [...problemLines, 'x = 1', ''].join('\n'));
        // The diff's other side is another document, and got nothing
        assert.strictEqual(modified.getText(), 'modified\n');
        assert.strictEqual(other.getText(), 'other\n');
        // The group the command ran in still shows the other file, and the diff is still in front of the second group, the file as its
        // side alone
        assert.ok(vscode.window.visibleTextEditors.some((visible) => visible.document === other && visible.viewColumn === column), 'the first group shows the other file');
        assert.strictEqual(diffGroupColumn(modified), secondColumn, 'the diff is still in the second group');
        assert.ok(diffInFront(document, modified), 'the diff is still in front of the second group');
        assert.deepStrictEqual(
            vscode.window.visibleTextEditors.filter((visible) => visible.document === document).map((side) => side.viewColumn),
            [undefined],
            'the file is shown as the diff\'s side alone');
        // The active editor is still the diff's modified side: the seam did not move it to the side it wrote into
        assert.strictEqual(vscode.window.activeTextEditor?.document, modified);
        assert.deepStrictEqual(shown.fetched, [selection]);
        assert.deepStrictEqual(shown.information, ['Successfully fetched problem: Binary Tree Inorder Traversal (Easy)']);
    });

    // BACKLOG P2-197 (decided by a human, 2026-12-02): a diff's tab that holds the file counts as the file being open, as P2-198's decision
    // counts either side. A file open in a diff editor alone — no text tab of its own — and hidden behind another file meanwhile: the seam
    // shows that diff again, and the problem goes into the file's side. Up to it `hasTab` asked for a text tab alone, and the file was
    // reported as one that "did not take it", although `vscode.workspace.textDocuments` still held it [executed 2026-12-01, VS Code 1.74.0
    // and 1.148.0]; red at that message before the seam was changed [executed 2026-12-03, 1.149.0]. The diff is shown again by VS Code's own
    // command `vscode.diff`, with the diff's URIs and the options of a show (`src/fetchAndInsert.ts`): its one tab is shown in front of the
    // group it is in, no second one opens, and the file's side is then an editor of its own — not the editor the command read
    // [executed 2026-12-03, both versions]
    test('open in a diff editor alone and hidden behind another file meanwhile: the diff is shown again and the file takes the problem there, as its side, and the diff\'s other side does not', async () => {
        const { folder, document, original, side, column } = await openDiffAlone();
        try {
            const other = await openUntitled('python', 'other\n');
            const shown = nothingShown();

            await fetchAndInsert(side, selection, fetchedMeanwhile(shown, async () => {
                // Another file in front of the diff's group: the diff is hidden
                await vscode.window.showTextDocument(other);
                // The premises: the side read is hidden; the file is open still, shown by no editor, its one tab the diff's
                assert.ok(!vscode.window.visibleTextEditors.some((visible) => visible.document === document), 'the side read is hidden');
                assert.ok(vscode.workspace.textDocuments.includes(document), 'the file is open');
                assert.deepStrictEqual(textTabsOf(document), [], 'the file has no text tab of its own');
                assert.strictEqual(diffTabsOf(document).length, 1, 'the diff\'s tab is the file\'s one');
            }));

            assert.deepStrictEqual(shown.errors, []);
            assert.strictEqual(document.getText(), [...problemLines, 'x = 1', ''].join('\n'));
            // The diff's other side is another document, and got nothing; so did the other file
            assert.strictEqual(original.getText(), 'before\n');
            assert.strictEqual(other.getText(), 'other\n');
            // The diff is in front of its group again — the same one tab, over the other file, which is still open behind it —, and the
            // file is shown as its side alone
            assert.strictEqual(diffTabsOf(document).length, 1, 'no second diff was opened');
            assert.strictEqual(diffGroupColumn(document), column, 'the diff is in the group it was in');
            assert.ok(diffInFront(original, document), 'the diff is in front again');
            assert.deepStrictEqual(textTabsOf(document), [], 'the file has no text tab of its own');
            assert.strictEqual(textTabsOf(other).length, 1, 'the other file is still open behind the diff');
            assert.deepStrictEqual(shown.fetched, [selection]);
            assert.deepStrictEqual(shown.information, ['Successfully fetched problem: Binary Tree Inorder Traversal (Easy)']);
        } finally {
            await closeDiffAlone(folder);
        }
    });

    // The same file, and P2-185's rule on the focus: over the focused file of the diff's group, the diff shown again takes the focus — a key
    // typed afterwards goes into the file's side. The group is the diff's, read from its tab, as P2-197's decision says. Where keys go is
    // read from where VS Code's `type` command writes them, as in the spec of P2-185, and the spec skips itself where keys do not reach the
    // window (P2-185, P2-377). Which focus the seam asks for is stated without keys by a unit spec (`src/test/unit/fetchAndInsert.test.ts`)
    test('open in a diff editor alone, over the focused file of the diff\'s group: the diff shown again takes the focus, and a key typed afterwards goes into the file', function (this: Mocha.Context) {
        return (async () => {
            const { folder, document, original, side } = await openDiffAlone();
            try {
                const other = await openUntitled('python', 'other\n');
                const shown = nothingShown();
                let keysArrive = false;

                await fetchAndInsert(side, selection, fetchedMeanwhile(shown, async () => {
                    await vscode.window.showTextDocument(other);
                    // The premise, as in the spec above (BACKLOG P2-197): the side read is hidden
                    assert.ok(!vscode.window.visibleTextEditors.some((visible) => visible.document === document), 'the side read is hidden');
                    // A key typed reaches the file in front, which has the focus, or does not
                    await type('#');
                    keysArrive = other.getText() === '#other\n';
                }));
                // Read before the skip, so that a fetch that failed on the way is red, not pending: the file as an insert leaves it, in front of its
                // group again as its side and as no text editor of its own. Of the focus the API says nothing here: the side is the active editor
                // whether or not it was asked for [executed 2026-12-03, the seam asking never: 1.74.0, by a throwaway line, since removed; 1.149.0,
                // by an assert of this spec since removed, which held]. Only a key tells (BACKLOG P2-197c: in a window without the desktop's focus
                // the seam that never asks leaves this spec pending, not red)
                assert.deepStrictEqual(shown.errors, []);
                assert.strictEqual(document.getText(), [...problemLines, 'x = 1', ''].join('\n'));
                assert.ok(diffInFront(original, document), 'the diff is in front again');
                assert.strictEqual(diffTabsOf(document).length, 1, 'no second diff was opened');
                assert.deepStrictEqual(textTabsOf(document), [], 'the file has no text tab of its own');
                assert.deepStrictEqual(shown.information, ['Successfully fetched problem: Binary Tree Inorder Traversal (Easy)']);
                if (!keysArrive) {
                    this.skip();
                }
                await type('*');

                // As in the spec of P2-185 (BACKLOG P2-377): the three files hold what they held before the key — so it reached no file —:
                // pending, not red, where VS Code then says the window has not the desktop's focus; any other text is red below
                if (document.getText() === [...problemLines, 'x = 1', ''].join('\n') && other.getText() === '#other\n' && original.getText() === 'before\n') {
                    await pause(100);
                    if (!vscode.window.state.focused) {
                        this.skip();
                    }
                }
                // The file that had the focus got nothing more — read first, as its text says where a key that went elsewhere went —, and the key
                // typed after the problem is in the file's side, which took it: alone, so that with it taken off the file is as an insert
                // leaves it; the diff's other side got nothing either
                assert.strictEqual(other.getText(), '#other\n', 'the file that had the focus got nothing more: the diff shown again took the focus');
                const withKey = document.getText();
                assert.ok(withKey.includes('*'), 'the key typed after the problem went into the file\'s side');
                assert.strictEqual(withKey.replace('*', ''), [...problemLines, 'x = 1', ''].join('\n'));
                assert.strictEqual(original.getText(), 'before\n');
            } finally {
                await closeDiffAlone(folder);
            }
        })();
    });

    // P2-180's rule for the diff shown again: the focus in a file of another group is not taken — keys keep going into it —, and the diff is
    // shown again in the group its tab is in, not in the active one
    test('open in a diff editor alone, the focus in another group: the diff is shown again in front of its own group without the focus, and keys keep going into the file that has it', function (this: Mocha.Context) {
        return (async () => {
            const { folder, document, original, side, column } = await openDiffAlone();
            try {
                const other = await openUntitled('python', 'other\n');
                const beside = await openUntitled('python', 'beside\n');
                const shown = nothingShown();
                let besideColumn: vscode.ViewColumn | undefined;
                let keysArrive = false;

                await fetchAndInsert(side, selection, fetchedMeanwhile(shown, async () => {
                    // The focus to a second group, then another file in front of the diff's group — the diff hidden —, the focus left where it is
                    besideColumn = (await vscode.window.showTextDocument(beside, vscode.ViewColumn.Beside)).viewColumn;
                    await vscode.window.showTextDocument(other, { viewColumn: column, preserveFocus: true });
                    // The premise, as in the spec of BACKLOG P2-197: the side read is hidden. Were it still shown, the problem would go into it with
                    // no re-show, and both keys would reach the file that has the focus whatever the seam asked for
                    assert.ok(!vscode.window.visibleTextEditors.some((visible) => visible.document === document), 'the side read is hidden');
                    // A key typed reaches the file that has the focus, or does not
                    await type('#');
                    keysArrive = beside.getText() === '#beside\n';
                }));
                // Read before the skip, as above
                assert.deepStrictEqual(shown.errors, []);
                assert.notStrictEqual(besideColumn, column, 'the focus is in a second group');
                assert.strictEqual(document.getText(), [...problemLines, 'x = 1', ''].join('\n'));
                // In front of its own group again, the file as its side and as no text editor of its own; not focused: VS Code's active
                // editor is still the other group's file — all the API says of where the focus is (BACKLOG P2-180)
                assert.strictEqual(diffTabsOf(document).length, 1, 'no second diff was opened');
                assert.strictEqual(diffGroupColumn(document), column, 'the diff is shown again in the group it was in');
                assert.ok(diffInFront(original, document), 'the diff is in front again');
                assert.deepStrictEqual(textTabsOf(document), [], 'the file has no text tab of its own');
                assert.strictEqual(vscode.window.activeTextEditor?.document, beside, 'the active editor is still the other group\'s file: all the API says of the focus not taken');
                assert.strictEqual(original.getText(), 'before\n');
                assert.strictEqual(other.getText(), 'other\n');
                assert.deepStrictEqual(shown.information, ['Successfully fetched problem: Binary Tree Inorder Traversal (Easy)']);
                if (!keysArrive) {
                    this.skip();
                }
                await type('*');

                // As above (BACKLOG P2-377)
                if (beside.getText() === '#beside\n') {
                    await pause(100);
                    if (!vscode.window.state.focused) {
                        this.skip();
                    }
                }
                // Still the file that has the focus: both keys went into it, the one typed after the problem was put in included
                assert.strictEqual(beside.getText(), '#*beside\n');
            } finally {
                await closeDiffAlone(folder);
            }
        })();
    });

    // A file on disk, whose document VS Code may keep after its tab is closed: closed is closed, and it is not opened again
    test('a file on disk closed while LeetCode answered is not opened again: that is reported, and the file is as it was', async () => {
        const folder = await mkdtemp(path.join(os.tmpdir(), 'leetcode-closed-'));
        try {
            const file = path.join(folder, 'solution.py');
            await writeFile(file, 'x = 1\n');
            const document = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
            const editor = await vscode.window.showTextDocument(document);
            const shown = nothingShown();

            await fetchAndInsert(editor, selection, fetchedMeanwhile(shown, () => vscode.commands.executeCommand('workbench.action.closeAllEditors')));

            assert.deepStrictEqual(shown.errors, [editRejected]);
            assert.deepStrictEqual(shown.information, []);
            assert.ok(!vscode.window.visibleTextEditors.some((visible) => visible.document.uri.fsPath === asVSCodeWritesIt(file)), 'the file is not shown');
            assert.strictEqual(document.getText(), 'x = 1\n');
            assert.strictEqual(await readFile(file, 'utf8'), 'x = 1\n');
        } finally {
            await removeFolder(folder); // VS Code may still hold the file on Windows (EBUSY, INFRA-211)
        }
    });

    // BACKLOG P2-68. A line comment runs to the end of its line: a line separator — U+2028, U+2029 — in a topic or in a line of the
    // description would end the comment in a language that counts it a line break, and the rest of that line would be code. In a language
    // of line comments every text takes the path of a description's: a line of the description ends there, each line under the prefix; a
    // field of the header keeps its line, the separator a space. `htmlToText` makes a separator LeetCode writes into the HTML a line
    // feed first (P2-16); this problem holds one as a fetch that bypassed it hands it on. The character is not typed into a source
    // file (CLAUDE.md, Gotchas)
    test('in a go file: a line separator in a description line ends the comment line there, and in a topic it is a space: every line of the text is a comment or the starter', async () => {
        const separator = String.fromCharCode(0x2028);
        const withSeparator: LeetCodeProblem = {
            ...problem,
            language: 'golang',
            description: `Given the root of a binary tree, return the inorder traversal of its nodes.${separator}Example:`,
            topics: ['Tree', `Depth-First${separator}Search`],
            codeSnippet: 'func inorderTraversal(root *TreeNode) []int {',
        };
        const { document, editor } = await openDocument('x = 1\n', 'go');
        const shown = nothingShown();

        await fetchAndInsert(editor, selection, fetching(shown, withSeparator));

        assert.deepStrictEqual(document.getText().split(/\r?\n/), [
            '// Binary Tree Inorder Traversal',
            '// LeetCode 94 - Difficulty: Easy',
            '// Topics: Tree, Depth-First Search',
            '// URL: https://leetcode.com/problems/binary-tree-inorder-traversal/',
            '//',
            '// Given the root of a binary tree, return the inorder traversal of its nodes.',
            '// Example:',
            '',
            'func inorderTraversal(root *TreeNode) []int {',
            'x = 1',
            '',
        ]);
        assert.deepStrictEqual(shown.information, ['Successfully fetched problem: Binary Tree Inorder Traversal (Easy)']);
        assert.deepStrictEqual(shown.errors, []);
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

    // BACKLOG P2-90 (a human's decision, 2026-11-30): once the problem is in, the cursor stands on the line after it, at its start — `after`, the line
    // that follows the problem among the document's lines afterwards. [executed 2026-12-03, VS Code 1.149.0, the seam as it was before] Left to VS
    // Code, the cursor stayed on the line it was on, moved by the lines put in above it: above the problem at `cursor`, when the problem went below
    // that line — and a selection was stretched across the problem, its anchor after the problem and its end before it —; on the line after it
    // already at `top` with the cursor at the document's start, and at `cursor` with the problem above the cursor's line
    for (const [caseName, setting, content, cursor, expected, after] of [
        ['the default, wherever the cursor is: above the first line', 'top', 'a\nb\nc\n', new vscode.Position(1, 1), [...problemLines, 'a', 'b', 'c', ''], problemLines.length],
        ['a value the setting does not offer, wherever the cursor is: as the default', 'Cursor', 'a\nb\nc\n', new vscode.Position(1, 1), [...problemLines, 'a', 'b', 'c', ''], problemLines.length],
        ['cursor, the cursor at the start of a line: above that line', 'cursor', 'a\nb\nc\n', new vscode.Position(1, 0), ['a', ...problemLines, 'b', 'c', ''], 1 + problemLines.length],
        ['cursor, the cursor further in a line: below that line', 'cursor', 'a\nb\nc\n', new vscode.Position(1, 1), ['a', 'b', ...problemLines, 'c', ''], 2 + problemLines.length],
        // The document ends with no line break, and the text ends with one: the document ends with an empty line afterwards
        ['cursor, the cursor at the end of the last line of a document that ends with no line break: below it, on a new line', 'cursor', 'a\nb', new vscode.Position(1, 1), ['a', 'b', ...problemLines, ''], 2 + problemLines.length],
        ['cursor, in a document with CRLF line endings: as in one with LF', 'cursor', 'a\r\nb\r\nc\r\n', new vscode.Position(1, 1), ['a', 'b', ...problemLines, 'c', ''], 2 + problemLines.length],
        // The line break that starts the text below the last line is the document's too
        ['cursor, at the end of the last line of a CRLF document that ends with no line break: below it, on a new line', 'cursor', 'a\r\nb', new vscode.Position(1, 1), ['a', 'b', ...problemLines, ''], 2 + problemLines.length],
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
            // The cursor afterwards: on the line after the problem, at its start, and no other cursor
            assert.deepStrictEqual([editor.selection.anchor.line, editor.selection.anchor.character, editor.selection.active.line, editor.selection.active.character], [after, 0, after, 0]);
            assert.strictEqual(editor.selections.length, 1);
        });
    }

    // BACKLOG P2-15. At `top` the problem goes below a shebang and an encoding declaration the file starts with — a kernel reads a shebang on
    // the first line alone, Python an encoding declaration on the first two alone (`insertion`, src/insertPosition.ts) —, and the docstring is
    // the module's first statement still: Python lets comments stand above it, and the extension reads its header there (`docstringUrl`)
    const SHEBANG = '#!/usr/bin/env python3';
    const CODING = '# -*- coding: utf-8 -*-';
    for (const [caseName, content, kept] of [
        ['a shebang the file starts with', `${SHEBANG}\nx = 1\n`, [SHEBANG]],
        ['an encoding declaration the file starts with', `${CODING}\nx = 1\n`, [CODING]],
        ['a shebang and an encoding declaration the file starts with', `${SHEBANG}\n${CODING}\nx = 1\n`, [SHEBANG, CODING]],
        ['a shebang and an encoding declaration a file with CRLF line endings starts with', `${SHEBANG}\r\n${CODING}\r\nx = 1\r\n`, [SHEBANG, CODING]],
    ] as const) {
        test(`at top, the problem goes below ${caseName}, and the docstring is its first statement`, async () => {
            const { document, editor } = await openDocument(content);
            assert.strictEqual(document.getText(), content);
            editor.selection = new vscode.Selection(new vscode.Position(0, 0), new vscode.Position(0, 0));
            const shown = nothingShown();

            await fetchAndInsert(editor, selection, { ...fakeDeps(shown), insertPositionSetting: () => 'top' });

            assert.deepStrictEqual(document.getText().split(/\r?\n/), [...kept, ...problemLines, 'x = 1', '']);
            assert.strictEqual(problemLines[0], 'r"""', 'the problem opens with its docstring');
            assert.strictEqual(docstringUrl(document.getText()), problem.url);
            assert.deepStrictEqual(shown.errors, []);
            assert.deepStrictEqual(shown.information, ['Successfully fetched problem: Binary Tree Inorder Traversal (Easy)']);
            const after = kept.length + problemLines.length;
            assert.deepStrictEqual([editor.selection.active.line, editor.selection.active.character], [after, 0]);
        });
    }

    // A file that is a shebang alone, with no line break after it: the problem starts on a line of its own under it
    test('at top, in a file that is a shebang alone with no line break, the problem goes on a new line under it', async () => {
        const { document, editor } = await openDocument(SHEBANG);
        const shown = nothingShown();

        await fetchAndInsert(editor, selection, { ...fakeDeps(shown), insertPositionSetting: () => 'top' });

        assert.deepStrictEqual(document.getText().split(/\r?\n/), [SHEBANG, ...problemLines, '']);
        assert.strictEqual(docstringUrl(document.getText()), problem.url);
        assert.deepStrictEqual(shown.errors, []);
    });

    // BACKLOG P2-430 (a human's decision, 2026-12-07): the view follows the cursor to the line after the problem, as little as VS Code scrolls
    // (`revealRange`, `TextEditorRevealType.Default`). A cursor set through the API scrolls nothing [executed 2026-12-03, VS Code 1.149.0: a view
    // at the end of 400 lines stayed there after the fetch; GOTCHAS.md], so the cursor stood out of sight; a view that shows that line already
    // does not move
    const longFile = Array.from({ length: 400 }, (_, index) => `line ${index}`).join('\n') + '\n';
    const shows = (editor: vscode.TextEditor, line: number) => editor.visibleRanges.some((range) => range.start.line <= line && line <= range.end.line);

    test('at top, the view scrolled away to the end of a long file comes to the line after the problem', async () => {
        const { document, editor } = await openDocument(longFile);
        editor.selection = new vscode.Selection(399, 0, 399, 0);
        editor.revealRange(new vscode.Range(399, 0, 399, 0), vscode.TextEditorRevealType.AtTop);
        const after = problemLines.length;
        // The premise: the view is at the end of the file, away from the line the cursor will stand on
        await until(() => editor.visibleRanges.length > 0 && editor.visibleRanges[0].start.line > after + 50, 'the view at the end of the file');
        const shown = nothingShown();

        await fetchAndInsert(editor, selection, { ...fakeDeps(shown), insertPositionSetting: () => 'top' });

        assert.deepStrictEqual(document.getText().split(/\r?\n/).slice(0, after + 1), [...problemLines, 'line 0']);
        assert.deepStrictEqual([editor.selection.active.line, editor.selection.active.character], [after, 0]);
        await until(() => shows(editor, after), `the line after the problem (${after}) in view — ${JSON.stringify(editor.visibleRanges.map((range) => [range.start.line, range.end.line]))}`);
        assert.deepStrictEqual(shown.errors, []);
    });

    test('at top, a view that shows the line after the problem already does not move', async () => {
        const { editor } = await openDocument(longFile);
        editor.selection = new vscode.Selection(0, 0, 0, 0);
        await until(() => editor.visibleRanges.length > 0 && editor.visibleRanges[0].start.line === 0, 'the view at the start of the file');
        const after = problemLines.length;
        // The premise: the view, which stays at the start, shows that line once the problem is in
        assert.ok(editor.visibleRanges[0].end.line > after + 2, `a view of more than ${after + 2} lines: ${editor.visibleRanges[0].end.line}`);
        const shown = nothingShown();

        await fetchAndInsert(editor, selection, { ...fakeDeps(shown), insertPositionSetting: () => 'top' });

        // The view has the time a scroll takes to show itself — it would be done by then —, and is where it was
        await pause(500);
        assert.strictEqual(editor.visibleRanges[0].start.line, 0);
        assert.ok(shows(editor, after));
        assert.deepStrictEqual(shown.errors, []);
    });

    // The cursor is one end of a selection — the one typing goes on from —, and the text selected is the user's: it stays
    test('with text selected, the end the cursor is at decides, and nothing selected is removed', async () => {
        const { document, editor } = await openDocument('a\nb\nc\n');
        // Selected from the start of the third line back to the end of the second: the cursor is at the end of the second
        editor.selection = new vscode.Selection(new vscode.Position(2, 0), new vscode.Position(1, 1));
        const shown = nothingShown();

        await fetchAndInsert(editor, selection, { ...fakeDeps(shown), insertPositionSetting: () => 'cursor' });

        assert.deepStrictEqual(document.getText().split(/\r?\n/), ['a', 'b', ...problemLines, 'c', '']);
        assert.deepStrictEqual(shown.errors, []);
        // The selection is gone once the cursor is moved (BACKLOG P2-90): one cursor, on the line after the problem
        assert.deepStrictEqual([editor.selection.anchor.line, editor.selection.active.line, editor.selections.length], [2 + problemLines.length, 2 + problemLines.length, 1]);
    });

    // Of several cursors the first decides — the primary selection, `editor.selection` —, whatever line the others are on
    test('with several cursors, the first decides', async () => {
        const { document, editor } = await openDocument('a\nb\nc\n');
        // The first cursor further in the third line; the second, further in the first, would have the text below that one
        editor.selections = [new vscode.Selection(2, 1, 2, 1), new vscode.Selection(0, 1, 0, 1)];
        const shown = nothingShown();

        await fetchAndInsert(editor, selection, { ...fakeDeps(shown), insertPositionSetting: () => 'cursor' });

        // Below the third line: above the empty line the document ends with. One cursor afterwards (BACKLOG P2-90), on the line after the problem:
        // the empty line
        assert.deepStrictEqual(document.getText().split(/\r?\n/), ['a', 'b', 'c', ...problemLines, '']);
        assert.deepStrictEqual(shown.errors, []);
        assert.deepStrictEqual([editor.selection.anchor.line, editor.selection.active.line, editor.selections.length], [3 + problemLines.length, 3 + problemLines.length, 1]);
    });

    // BACKLOG P2-188: the place is read anew on the second attempt. A keystroke as the problem goes in: a character typed at the cursor,
    // at the start of the first line, and the cursor left after it. By the cursor as it was, at the line's start, the text goes above
    // that line; by the cursor as the keystroke leaves it, further in the line, below it (`insertion`, src/insertPosition.ts)
    test('cursor, something typed meanwhile: the place is read anew, by the cursor as the keystroke leaves it', async () => {
        const { document, editor } = await openDocument('x = 1\n');
        const shown = nothingShown();

        await fetchAndInsert(editor, selection, typedMeanwhile({ ...fakeDeps(shown), insertPositionSetting: () => 'cursor' }, editor, {
            text: 'y',
            cursor: new vscode.Position(0, 1),
        }));

        assert.deepStrictEqual(document.getText().split(/\r?\n/), ['yx = 1', ...problemLines, '']);
        assert.deepStrictEqual(shown.errors, []);
    });

    // BACKLOG P2-41: a file switched away from is shown again, and the cursor is the one of the editor that shows it, which VS Code
    // gives back where it was
    test('cursor, the file switched away from while LeetCode answered: the problem goes by the cursor it had', async () => {
        const { document, editor } = await openDocument('a\nb\nc\n');
        editor.selection = new vscode.Selection(1, 1, 1, 1);
        const shown = nothingShown();
        const other = await openUntitled('python', 'other\n');

        await fetchAndInsert(editor, selection, {
            ...fetchedMeanwhile(shown, () => vscode.window.showTextDocument(other)),
            insertPositionSetting: () => 'cursor',
        });

        assert.deepStrictEqual(document.getText().split(/\r?\n/), ['a', 'b', ...problemLines, 'c', '']);
        assert.strictEqual(other.getText(), 'other\n');
        assert.deepStrictEqual(shown.errors, []);
    });

    // BACKLOG P2-180: shown in another group meanwhile, the problem goes into the editor that shows the file there, and the cursor is that
    // editor's — each editor of a file has its own. Up to it the file was shown again in the group the command ran in, by the cursor it had there
    test('cursor, the file shown in another group meanwhile: the problem goes by the cursor of the editor that shows it', async () => {
        const { document, editor } = await openDocument('a\nb\nc\n');
        // The same file in a second group, where the command runs: its cursor further in the first line
        const split = await vscode.window.showTextDocument(document, vscode.ViewColumn.Beside);
        split.selection = new vscode.Selection(0, 1, 0, 1);
        // The first group's editor: its cursor further in the third line
        editor.selection = new vscode.Selection(2, 1, 2, 1);
        const shown = nothingShown();
        const other = await openUntitled('python', 'other\n');

        await fetchAndInsert(split, selection, {
            ...fetchedMeanwhile(shown, async () => {
                await vscode.window.showTextDocument(other, split.viewColumn);
                // The premise: the first group still shows the file
                assert.ok(vscode.window.visibleTextEditors.includes(editor));
            }),
            insertPositionSetting: () => 'cursor',
        });

        // Below the third line: above the empty line the document ends with
        assert.deepStrictEqual(document.getText().split(/\r?\n/), ['a', 'b', 'c', ...problemLines, '']);
        assert.strictEqual(other.getText(), 'other\n');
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

// BACKLOG P1-4b. A problem fetched again into a document that holds the comments the extension wrote for it: they are replaced — the code under
// them stays as it is, and the starter code is not written again. Which lines are the problem's is `problemComments`'s and whether they are
// replaced `insertion`'s (src/test/unit/text/comments.test.ts, src/test/unit/insertPosition.test.ts); here the seam gives them the real editor's
// document and makes the edit.
suite('a problem fetched again into a document that holds its comments', () => {
    // No dirty untitled editor is left open for later tests.
    teardown(async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    });

    /** The solution the user writes under the description, in place of the starter. */
    const code = ['class Solution:', '    def inorderTraversal(self, root):', '        return []'];

    /** The problem fetched again: another description, of another length — fetched with other settings, or after LeetCode changed it. */
    const again: LeetCodeProblem = {
        ...problem,
        description: `${problem.description}\n\nExample:\n• Input: root = [1, null, 2, 3]\n• Output: [1, 3, 2]`,
    };

    /** Every line of the text for `fetched`, the last empty one left out. */
    const textLines = (fetched: LeetCodeProblem): string[] => formatProblemContent(fetched).split('\n').slice(0, -1);

    /** The lines of the comments of `fetched`: what its text holds above the blank line and the starter — all that a replace writes. */
    const commentsOf = (fetched: LeetCodeProblem): string[] => textLines(fetched).slice(0, -fetched.codeSnippet.split('\n').length - 1);

    /** The document as a first fetch and the user leave it: `fetched`'s comments, a blank line, `solution` in place of its starter. */
    const fileHolding = (fetched: LeetCodeProblem, solution: readonly string[] = code): string[] => [...commentsOf(fetched), '', ...solution, ''];

    const fetchedMessage = 'Successfully fetched problem: Binary Tree Inorder Traversal (Easy)';
    /** What the seam says when it replaced the description. */
    const replacedMessage = 'Replaced the description of Binary Tree Inorder Traversal (Easy). The code below it is unchanged, and the starter code was not written again.';

    /** Where what is typed meanwhile lands in the specs of BACKLOG P2-188: the empty last line of the document, under the solution. */
    const typedAt = new vscode.Position(fileHolding(problem).length - 1, 0);

    // One file of each comment syntax. The setting is read from VS Code, where it is at `top` unless a test wrote it: the problem goes above the
    // first line, and the comments are what the document starts with
    for (const [languageId, language, starter, solution] of [
        ['python', 'python3', problem.codeSnippet, code],
        ['java', 'java', 'class Solution {\n    public List<Integer> inorderTraversal(TreeNode root) {\n        ', ['class Solution {', '    public List<Integer> inorderTraversal(TreeNode root) {', '        return null;', '    }']],
        ['go', 'golang', 'func inorderTraversal(root *TreeNode) []int {', ['func inorderTraversal(root *TreeNode) []int {', '\treturn nil', '}']],
    ] as const) {
        test(`in a ${languageId} file: the comments are replaced by the new ones, the code under them is as it was, and the starter is not written again`, async () => {
            const { document, editor } = await openDocument(fileHolding({ ...problem, language, codeSnippet: starter }, solution).join('\n'), languageId);
            const shown = nothingShown();

            await fetchAndInsert(editor, selection, fetching(shown, { ...again, language, codeSnippet: starter }));

            // The document afterwards: what a fetch of the new problem into a document with that solution writes — its comments, then the solution
            assert.deepStrictEqual(document.getText().split(/\r?\n/), fileHolding({ ...again, language, codeSnippet: starter }, solution));
            assert.deepStrictEqual(shown.fetched, [selection]);
            assert.deepStrictEqual(shown.information, [replacedMessage]);
            assert.deepStrictEqual(shown.errors, []);
        });
    }

    // BACKLOG P2-91. A line comment has no line that closes it, and the comments were read to their last comment line: a comment the user
    // writes right under the description, the blank line between them gone, went with them. Where the document holds the description as
    // the extension writes it, the comments end at the extension's last line instead: they are replaced where they are, and the user's
    // comment stays, with the code under it
    test('in a go file: a comment of the user\'s right under the description, the blank line between them gone, stays through a fetch of the problem again', async () => {
        const go: LeetCodeProblem = { ...problem, language: 'golang', codeSnippet: 'func inorderTraversal(root *TreeNode) []int {' };
        const solution = ['func inorderTraversal(root *TreeNode) []int {', '\treturn nil', '}'];
        // The document as the first fetch and the user leave it: the comments, the user's comment right under them, the solution
        const before = [...commentsOf(go), '// mine', ...solution, ''];
        const { document, editor } = await openDocument(before.join('\n'), 'go');
        const shown = nothingShown();

        await fetchAndInsert(editor, selection, fetching(shown, go));

        // The premise of what follows: the line under the comments is the user's comment, in the syntax of the description
        assert.strictEqual(before[commentsOf(go).length], '// mine');
        // The comments replaced by the same lines, and nothing else touched: neither the comment nor the solution, and no second copy
        assert.deepStrictEqual(document.getText().split(/\r?\n/), before);
        assert.deepStrictEqual(shown.fetched, [selection]);
        assert.deepStrictEqual(shown.information, [replacedMessage]);
        assert.deepStrictEqual(shown.errors, []);
    });

    // The setting and the cursor decide where the text would go. At `cursor` the comments are replaced when the cursor is in them or above them;
    // under them the problem goes in where the cursor is, as the setting says (P1-4a) — a second copy, with its starter. The document is the
    // Python file: eight lines of comments (0 to 7), a blank line, and the solution on lines 9 to 11
    for (const [caseName, setting, at, expected, message] of [
        ['the cursor further in a line of the description: they are replaced', 'cursor', new vscode.Position(3, 9), fileHolding(again), replacedMessage],
        ['the cursor at the end of the closing quotes: they are replaced', 'cursor', new vscode.Position(7, 3), fileHolding(again), replacedMessage],
        ['the cursor at the start of the line the comments open on: they are replaced', 'cursor', new vscode.Position(0, 0), fileHolding(again), replacedMessage],
        ['a value the setting does not offer, read as the default, with the cursor in the solution: they are replaced', 'Cursor', new vscode.Position(10, 8), fileHolding(again), replacedMessage],
        ['the cursor further in a line of the solution: the problem goes in below that line, a second copy', 'cursor', new vscode.Position(10, 8), [...fileHolding(problem).slice(0, 11), ...textLines(again), '        return []', ''], fetchedMessage],
        ['the cursor at the start of the blank line under them: the problem goes in above that line, a second copy', 'cursor', new vscode.Position(8, 0), [...commentsOf(problem), ...textLines(again), '', ...code, ''], fetchedMessage],
    ] as const) {
        test(`with the setting ${setting}: ${caseName}`, async () => {
            const { document, editor } = await openDocument(fileHolding(problem).join('\n'));
            editor.selection = new vscode.Selection(at, at);
            const shown = nothingShown();

            await fetchAndInsert(editor, selection, { ...fetching(shown, again), insertPositionSetting: () => setting });

            assert.deepStrictEqual(document.getText().split(/\r?\n/), expected);
            assert.deepStrictEqual(shown.information, [message]);
            assert.deepStrictEqual(shown.errors, []);
        });
    }

    // BACKLOG P2-90. The cursor follows a problem that went in whole (the suite of the setting above); a replaced description moves none: VS Code
    // puts it, and it is where the user writes — in the solution under the description, at the character of its line it was at. What is read is
    // that, and not where VS Code counts the line once the description has grown: [executed 2026-12-03, VS Code 1.149.0, the seam as it was
    // before] on the solution's second line, moved down by the four lines the description grew, 14:8. Red by a seam that moves the cursor as
    // after an insert — the line after the new description, at its start [executed, the same day, the seam changed by hand]
    test('a replaced description moves no cursor: it is in the solution still, at the character of its line, and not on the line after the new description', async () => {
        const { document, editor } = await openDocument(fileHolding(problem).join('\n'));
        // Further in the solution's second line
        editor.selection = new vscode.Selection(10, 8, 10, 8);
        const shown = nothingShown();

        await fetchAndInsert(editor, selection, fetching(shown, again));

        assert.deepStrictEqual(document.getText().split(/\r?\n/), fileHolding(again));
        assert.deepStrictEqual(shown.information, [replacedMessage]);
        assert.deepStrictEqual(shown.errors, []);
        // The premise of what follows: the description grew, so the solution's lines are not where they were — under comments that are not the same
        assert.ok(commentsOf(again).length > commentsOf(problem).length);
        const cursor = editor.selection.active;
        // On the solution's second line still, a cursor and not a selection, at the character it was at: a cursor the seam sets stands at a line's start
        assert.strictEqual(document.lineAt(cursor.line).text, code[1]);
        assert.deepStrictEqual([editor.selection.anchor.line, cursor.character], [cursor.line, 8]);
        // And not where a cursor moved as after an insert would stand: the line after the new description
        assert.notStrictEqual(cursor.line, commentsOf(again).length);
    });

    // Another problem's comments are not this problem's: it goes in where the setting says, with its starter, and they stay
    test('another problem: it goes in above the first line with its starter, and the file keeps the first problem\'s comments and solution', async () => {
        const twoSum: LeetCodeProblem = {
            ...problem,
            title: 'Two Sum',
            description: 'Given an array of integers nums, return indices of the two numbers such that they add up to target.',
            problemNumber: 1,
            topics: ['Array', 'Hash Table'],
            url: 'https://leetcode.com/problems/two-sum/',
        };
        const { document, editor } = await openDocument(fileHolding(problem).join('\n'));
        const shown = nothingShown();

        await fetchAndInsert(editor, { problemNumber: 1, problemName: 'Two Sum', titleSlug: 'two-sum' }, fetching(shown, twoSum));

        assert.deepStrictEqual(document.getText().split(/\r?\n/), [...textLines(twoSum), ...fileHolding(problem)]);
        assert.deepStrictEqual(shown.information, ['Successfully fetched problem: Two Sum (Easy)']);
        assert.deepStrictEqual(shown.errors, []);
    });

    // With `leetcode.showHeader` off the comments have no header to know them by: they are not found, and the problem goes in a second time
    test('comments written with the header off are not found: the problem goes in above them, a second time', async () => {
        const headerOff = { ...problem, showHeader: false };
        const { document, editor } = await openDocument(fileHolding(headerOff).join('\n'));
        const shown = nothingShown();

        await fetchAndInsert(editor, selection, fetching(shown, again));

        assert.deepStrictEqual(document.getText().split(/\r?\n/), [...textLines(again), ...fileHolding(headerOff)]);
        assert.deepStrictEqual(shown.information, [fetchedMessage]);
        assert.deepStrictEqual(shown.errors, []);
    });

    test('a docstring of the user\'s own at the top of the file is left alone: the problem goes in above it', async () => {
        const content = 'r"""\nMy solutions.\n"""\n\nx = 1\n';
        const { document, editor } = await openDocument(content);
        const shown = nothingShown();

        await fetchAndInsert(editor, selection, fetching(shown, again));

        assert.deepStrictEqual(document.getText().split(/\r?\n/), [...textLines(again), ...content.split('\n')]);
        assert.deepStrictEqual(shown.information, [fetchedMessage]);
        assert.deepStrictEqual(shown.errors, []);
    });

    // Python lets a shebang and a comment stand above a docstring: the comments are replaced where they are, and the lines above stay
    test('under a shebang and a comment: the comments are replaced where they are, and the lines above them stay', async () => {
        const above = ['#!/usr/bin/env python3', '# my solutions'];
        const { document, editor } = await openDocument([...above, ...fileHolding(problem)].join('\n'));
        const shown = nothingShown();

        await fetchAndInsert(editor, selection, fetching(shown, again));

        assert.deepStrictEqual(document.getText().split(/\r?\n/), [...above, ...fileHolding(again)]);
        // The progress is reported as it is for an insert
        assert.deepStrictEqual(shown.progress, [
            { increment: 0, message: 'Connecting to LeetCode...' },
            { increment: 50, message: 'Problem fetched, inserting into editor...' },
            { increment: 100, message: 'Done!' },
        ]);
        assert.deepStrictEqual(shown.information, [replacedMessage]);
        assert.deepStrictEqual(shown.errors, []);
    });

    // A Bash starter may open with a shebang, which the text keeps on the first line of the file, above the comments: the comments are
    // found under it and replaced there, as a docstring is under a shebang, and the shebang stays
    test('in a bash file whose text opens with the shebang of its starter: the comments under it are replaced, and the shebang stays', async () => {
        // The same problem without the shebang in the way: its text has the comments the first fetch wrote under the shebang
        const plain = { ...problem, language: 'bash', codeSnippet: 'echo hi' };
        const { document, editor } = await openDocument(['#!/usr/bin/env bash', ...fileHolding(plain, ['echo hi'])].join('\n'), 'shellscript');
        const shown = nothingShown();

        await fetchAndInsert(editor, selection, fetching(shown, { ...again, language: 'bash', codeSnippet: '#!/usr/bin/env bash\necho hi' }));

        assert.deepStrictEqual(document.getText().split(/\r?\n/), ['#!/usr/bin/env bash', ...fileHolding({ ...again, language: 'bash', codeSnippet: 'echo hi' }, ['echo hi'])]);
        assert.deepStrictEqual(shown.information, [replacedMessage]);
        assert.deepStrictEqual(shown.errors, []);
    });

    // Text put in through `TextEditor.edit` takes the document's line ending (CLAUDE.md, Gotchas): so does text that replaces
    test('in a document with CRLF line endings: the new comments end their lines with CRLF, as the document does', async () => {
        const { document, editor } = await openDocument(fileHolding(problem).join('\r\n'));
        const shown = nothingShown();

        await fetchAndInsert(editor, selection, fetching(shown, again));

        // The premise of what follows: the document keeps the line ending it was opened with
        assert.strictEqual(document.eol, vscode.EndOfLine.CRLF);
        assert.strictEqual(document.getText(), fileHolding(again).join('\r\n'));
        assert.deepStrictEqual(shown.errors, []);
    });

    // An edit that replaces is refused as an insert is: of two edits issued back to back the second resolves `false` (measured in VS Code 1.74.0
    // and 1.148.0, `typedMeanwhile` in the first suite). BACKLOG P2-188 (decided by a human, 2026-12-01): the refusal is tried once more.
    // Up to it the first of these two specs said the opposite — the comments stay as they are, with no second attempt. What is typed lands
    // in the code under the comments, so that the description is still what the document starts with
    test('an edit that would replace them and is refused is tried once more: the comments are replaced, what was typed stays, and the starter is not written again', async () => {
        const { document, editor } = await openDocument(fileHolding(problem).join('\n'));
        const shown = nothingShown();

        await fetchAndInsert(editor, selection, typedMeanwhile(fetching(shown, again), editor, { at: typedAt }));

        // The new comments, the solution as it was with what was typed under it, and the starter not a second time
        assert.deepStrictEqual(document.getText().split(/\r?\n/), [...fileHolding(again).slice(0, -1), 'typed meanwhile', '']);
        assert.deepStrictEqual(shown.information, [replacedMessage]);
        assert.deepStrictEqual(shown.errors, []);
    });

    test('typed before the second attempt as well: the second refusal is reported, and the comments stay as they are', async () => {
        const { document, editor } = await openDocument(fileHolding(problem).join('\n'));
        const shown = nothingShown();

        await fetchAndInsert(editor, selection, typedMeanwhile(fetching(shown, again), editor, { at: typedAt, beforeAttempts: 2 }));

        // The comments as they were, and nothing of the new description in the document: both lines typed, one before each attempt
        assert.deepStrictEqual(document.getText().split(/\r?\n/), [...fileHolding(problem).slice(0, -1), 'typed meanwhile', 'typed meanwhile', '']);
        assert.deepStrictEqual(shown.errors, [editRejected]);
        assert.deepStrictEqual(shown.information, []);
    });

    // BACKLOG P2-203 (decided by a human, 2026-12-02: the third way). A line typed above the comments has the document no longer start with
    // them: read by the same rules, the second attempt would find none and put the whole problem in at the top, starter included — two
    // descriptions and two starters above the solution. Where the first attempt would have replaced, the second does not write when the
    // comments are no longer at the document's start: the message of a refused edit is shown, as before P2-188
    test('typed above the comments before the first attempt: the second attempt writes nothing, and the refusal is reported', async () => {
        const { document, editor } = await openDocument(fileHolding(problem).join('\n'));
        const shown = nothingShown();

        // At `top` the comments are replaced whatever the cursor: pinned, so that a value the profile holds does not change what is held
        await fetchAndInsert(editor, selection, typedMeanwhile({ ...fetching(shown, again), insertPositionSetting: () => 'top' }, editor, {
            at: new vscode.Position(0, 0),
        }));

        // What was typed, then the document as it was: no second description, no starter, the comments not replaced
        assert.deepStrictEqual(document.getText().split(/\r?\n/), ['typed meanwhile', ...fileHolding(problem)]);
        assert.deepStrictEqual(shown.errors, [editRejected]);
        assert.deepStrictEqual(shown.information, []);
    });

    // The same rule at `cursor`: the cursor at the end of the comments' last line, the first attempt would replace them; Enter typed there
    // leaves them at the document's start and the cursor on the line under them, where the second attempt would put the whole problem in —
    // a second description and starter. It writes nothing either (BACKLOG P2-203)
    test('at cursor, a line break typed at the end of the comments before the first attempt: the second attempt writes nothing, and the refusal is reported', async () => {
        const { document, editor } = await openDocument(fileHolding(problem).join('\n'));
        const last = commentsOf(problem).length - 1;
        const end = new vscode.Position(last, commentsOf(problem)[last].length);
        editor.selection = new vscode.Selection(end, end);
        const shown = nothingShown();

        await fetchAndInsert(editor, selection, typedMeanwhile({ ...fetching(shown, again), insertPositionSetting: () => 'cursor' }, editor, {
            at: end,
            text: '\n',
            cursor: new vscode.Position(last + 1, 0),
        }));

        // The comments as they were, the blank line typed under them, and the solution: nothing of the problem written a second time
        assert.deepStrictEqual(document.getText().split(/\r?\n/), [...commentsOf(problem), '', ...fileHolding(problem).slice(commentsOf(problem).length)]);
        assert.deepStrictEqual(shown.errors, [editRejected]);
        assert.deepStrictEqual(shown.information, []);
    });
});
