import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { FetchAndInsertDeps, editorOfAFile, fetchAndInsert, isOutputChannel, isTerminalBuffer, ProblemSelection } from '../../fetchAndInsert';
import { LeetCodeProblem } from '../../leetcodeCrawler';
import { formatProblemContent } from '../../text/python';

// `fetchAndInsert` with `vscode` mocked (BACKLOG P2-204): what the seam does on its second attempt when the file was switched away
// from between its two attempts. The suite cannot state it. Started from the seam's step (`deps.beforeEdit`), a file switched away
// from lands between the two attempts on VS Code 1.74.0 alone, and only when something was typed too — on 1.148.0 it lands after the
// second attempt has begun, and that attempt's edit is refused as the first was (CLAUDE.md, Gotchas). Here VS Code's state is the
// spec's to set, and the fake holds to VS Code's rules for an edit as CLAUDE.md's Gotchas give them: a document changed after an
// edit was built takes no edit — `false`, nothing inserted —, an editor that is not visible takes none — it rejects —, and a file
// shown again is shown in front of its group, as an editor of its own. Not held: how long VS Code takes to tell the extension host
// of an editor hidden, which is what a spec of the suite would rest on. Here a file switched away from from the step has landed
// by the time the first edit's answer comes back — the order 1.74.0 gives, and 1.148.0 does not (BACKLOG P2-204's record).
// Since BACKLOG P2-192 the describe before the last states which focus the seam asks for when it shows a file again: what the suite's two
// specs of keys state only in a window keys reach.
// Since BACKLOG P2-301 the describe before the last holds the seam to saying, in each of its two messages, when the problem came in another language
// than the one asked for: what only the extension suite held before.
// Since BACKLOG P2-197 the describe before the last states which focus the seam asks for when it shows a diff editor again: with the diff's group standing for the file's.
// Since BACKLOG P2-90 the last describe states where the cursor stands once the problem is in: the line after it, on the editor that took it.
// Since BACKLOG P2-434 the last describe pins what the seam does with a notebook cell's editor, listed among the visible editors or not.
// Since BACKLOG P2-469 it states too that a hidden notebook is shown again in front of its group before its cell takes the problem.

/** VS Code's state, as the mocked module reads it: what a spec sets, and what the seam asked of `showTextDocument`. */
const state = vi.hoisted(() => ({
    /** `vscode.window.visibleTextEditors`: the editors shown in the window — the first group's alone, save in the specs of BACKLOG P2-192 below. */
    visible: [] as FakeEditor[],
    /** `vscode.window.activeTextEditor`. */
    active: undefined as FakeEditor | undefined,
    /** The column of `vscode.window.tabGroups.activeTabGroup`: the group the seam takes the focus in when it shows a file again there (BACKLOG P2-191). */
    activeGroup: 1,
    /** `vscode.workspace.textDocuments`. */
    documents: [] as FakeDocument[],
    /**
     * The documents a text tab shows, by the text of their URI: one given alone is listed in every group, where the seam asks whether a tab
     * shows it and the column it reads is the active group's; one given with a column, in that group alone (BACKLOG P2-415).
     */
    tabbed: [] as (string | { uri: string; viewColumn: number })[],
    /** Each call of `vscode.window.showTextDocument`: the document, the options it was asked with, and the editor it resolved with. */
    shown: [] as { document: FakeDocument; options: object; editor: FakeEditor }[],
    /** A file switched away from from the seam's step: it lands — this runs — when the answer of the edit after the step is made. */
    landing: undefined as (() => void) | undefined,
    /** The tabs of diff editors, each by the text of its sides' URIs, with its label and its group's column: `diffTabOf` asks for one (BACKLOG P2-197). */
    diffTabs: [] as { original: string; modified: string; label: string; viewColumn: number }[],
    /** Each call of `vscode.commands.executeCommand`: the command and what it was asked with. */
    commands: [] as { id: string; args: unknown[] }[],
    /**
     * The notebooks open (BACKLOG P2-469): each by the text of its URI, with the documents of its cells, the column of the group its tab is in and
     * whether a notebook editor shows it — `vscode.open` of its URI shows it.
     */
    notebooks: [] as { uri: string; cells: FakeDocument[]; viewColumn: number; visible: boolean }[],
}));

/**
 * `vscode.Selection` as the seam makes one for the cursor it sets once the problem is in (BACKLOG P2-90): an anchor and an active end, each by a line
 * and a character. Hoisted as the mocked module's state is: the mock hands it out, and the fake editor's setter reads the class.
 */
const MockSelection = vi.hoisted(() => class Selection {
    constructor(readonly anchorLine: number, readonly anchorCharacter: number, readonly activeLine: number, readonly activeCharacter: number) {}
    get anchor(): { line: number; character: number } { return { line: this.anchorLine, character: this.anchorCharacter }; }
    get active(): { line: number; character: number } { return { line: this.activeLine, character: this.activeCharacter }; }
});

vi.mock('vscode', () => {
    class Position {
        constructor(readonly line: number, readonly character: number) {}
    }
    class TabInputText {
        constructor(readonly uri: { toString(): string }) {}
    }
    class TabInputTextDiff {
        constructor(readonly original: { toString(): string }, readonly modified: { toString(): string }) {}
    }
    class TabInputNotebook {
        constructor(readonly uri: { toString(): string }, readonly notebookType: string) {}
    }
    /** A notebook as `vscode.NotebookDocument` gives what the seam reads: its URI and its cells' documents. */
    const notebookOf = (notebook: { uri: string; cells: FakeDocument[] }) => ({
        uri: { toString: () => notebook.uri },
        getCells: () => notebook.cells.map((document) => ({ document })),
    });
    /** `vscode.Range` as the seam makes one for a replace: from a line's character to another line's. */
    class Range {
        constructor(readonly startLine: number, readonly startCharacter: number, readonly endLine: number, readonly endCharacter: number) {}
        get start(): { line: number; character: number } { return { line: this.startLine, character: this.startCharacter }; }
        get end(): { line: number; character: number } { return { line: this.endLine, character: this.endCharacter }; }
    }
    /** `vscode.TextEditorRevealType`, by VS Code's own values. */
    const TextEditorRevealType = { Default: 0, InCenter: 1, InCenterIfOutsideViewport: 2, AtTop: 3 };
    const window = {
        get visibleTextEditors() {
            return state.visible;
        },
        get visibleNotebookEditors() {
            return state.notebooks.filter((notebook) => notebook.visible).map((notebook) => ({ notebook: notebookOf(notebook) }));
        },
        get activeTextEditor() {
            return state.active;
        },
        get tabGroups() {
            // A text tab given alone is listed in every group, one given with a column in its group; each diff lies in the group of its column.
            // A tab names its group and a diff's tab its label, as VS Code's do
            const tabsOf = (viewColumn: number) => [
                ...state.tabbed
                    .filter((tabbed) => typeof tabbed === 'string' || tabbed.viewColumn === viewColumn)
                    .map((tabbed) => typeof tabbed === 'string' ? tabbed : tabbed.uri)
                    .map((uri) => ({ label: uri, group: undefined as unknown, input: new TabInputText({ toString: () => uri }) })),
                ...state.diffTabs.filter((diff) => diff.viewColumn === viewColumn).map((diff) => ({
                    label: diff.label,
                    group: undefined as unknown,
                    input: new TabInputTextDiff({ toString: () => diff.original }, { toString: () => diff.modified }),
                })),
                ...state.notebooks.filter((notebook) => notebook.viewColumn === viewColumn).map((notebook) => ({
                    label: notebook.uri,
                    group: undefined as unknown,
                    input: new TabInputNotebook({ toString: () => notebook.uri }, 'jupyter-notebook'),
                })),
            ];
            const columns = [
                1,
                state.activeGroup,
                ...state.diffTabs.map((diff) => diff.viewColumn),
                ...state.tabbed.flatMap((tabbed) => typeof tabbed === 'string' ? [] : [tabbed.viewColumn]),
                ...state.notebooks.map((notebook) => notebook.viewColumn),
            ];
            const groups = [...new Set(columns)].sort((a, b) => a - b)
                .map((viewColumn) => ({ viewColumn, tabs: tabsOf(viewColumn) }));
            for (const group of groups) {
                for (const tab of group.tabs) {
                    tab.group = group;
                }
            }
            return { all: groups, activeTabGroup: groups.find((group) => group.viewColumn === state.activeGroup) };
        },
        showTextDocument(document: FakeDocument, options: { viewColumn?: number }) {
            // In front of the group the options name — the active one where they name none, as VS Code's default is —, over what is in front
            // there, and as an editor of its own: how VS Code shows a file switched away from again. What another group shows stays
            const editor = new FakeEditor(document, options.viewColumn ?? state.activeGroup);
            state.visible = [...state.visible.filter((visible) => visible.viewColumn !== editor.viewColumn), editor];
            state.shown.push({ document, options, editor });
            return Promise.resolve(editor);
        },
    };
    const workspace = {
        get textDocuments() {
            return state.documents;
        },
        get notebookDocuments() {
            return state.notebooks.map(notebookOf);
        },
    };
    const commands = {
        executeCommand(id: string, ...args: unknown[]) {
            state.commands.push({ id, args });
            if (id === 'vscode.open') {
                // A notebook's URI: VS Code shows the notebook in front of its group (BACKLOG P2-469)
                const notebook = state.notebooks.find((open) => open.uri === String(args[0]));
                if (notebook !== undefined) {
                    notebook.visible = true;
                }
            }
            if (id === 'vscode.diff') {
                showDiffAgain(args[0] as { toString(): string }, args[1] as { toString(): string }, (args[3] as { viewColumn?: number } | undefined)?.viewColumn ?? 1);
            }
            return Promise.resolve(undefined);
        },
    };
    /**
     * VS Code's command `vscode.diff` shows a diff again (BACKLOG P2-197's record): its sides in front of the group the options name, over what is in front
     * there, each an editor of its own — not the editor the command read. What another group shows stays
     */
    function showDiffAgain(original: { toString(): string }, modified: { toString(): string }, viewColumn: number): void {
        const sides = [original, modified]
            .map((uri) => state.documents.find((document) => document.uri.toString() === uri.toString()))
            .filter((document): document is FakeDocument => document !== undefined)
            .map((document) => new FakeEditor(document));
        state.visible = [...state.visible.filter((visible) => visible.viewColumn !== viewColumn), ...sides];
    }
    return { Position, Range, Selection: MockSelection, TabInputNotebook, TabInputText, TabInputTextDiff, TextEditorRevealType, window, workspace, commands };
});

/** What the seam's step asked to have happen lands: as an edit's answer is made (`FakeEditor.edit`). */
function land(): void {
    const landing = state.landing;
    state.landing = undefined;
    landing?.();
}

/** What one edit was asked to insert, and where. */
interface Insert {
    line: number;
    character: number;
    text: string;
}

let made = 0;

/** A document as the seam reads it. Its lines end with LF alone. */
class FakeDocument {
    text: string;
    /** Raised by every change. */
    private version = 0;
    /** The version when the text was last read: the document an edit is built on. */
    private readVersion = 0;
    /** What a tab shows the document by: the text of its URI, unlike any other document's here. */
    readonly uri: { toString(): string };

    constructor(text: string) {
        this.text = text;
        const number = ++made;
        this.uri = { toString: () => `untitled:Unit-${number}` };
    }

    getText(): string {
        this.readVersion = this.version;
        return this.text;
    }

    /** Something typed at the start of the document, a line of its own. */
    type(text: string): void {
        this.text = text + this.text;
        this.version += 1;
    }

    /** Whether the document changed since it was last read. */
    changedSinceRead(): boolean {
        return this.version !== this.readVersion;
    }

    /** Puts `text` in at line `line`, character `character`; nothing is taken out. */
    insertAt(line: number, character: number, text: string): void {
        const at = this.text.split('\n').slice(0, line).join('\n').length + line + character;
        this.text = this.text.slice(0, at) + text + this.text.slice(at);
    }

    /** Puts `text` in place of the lines from `from` to `to`, both counted in: what the seam's replace of a problem's comments does. */
    replaceLines(from: number, to: number, text: string): void {
        const lines = this.text.split('\n');
        this.text = [...lines.slice(0, from), ...text.split('\n'), ...lines.slice(to + 1)].join('\n');
    }
}

/**
 * What the seam builds an edit with. It asks for a replace alone where the document holds the problem's comments — in the specs of BACKLOG
 * P2-301 below —, and for an insert alone otherwise.
 */
class FakeEditBuilder {
    readonly inserts: Insert[] = [];
    /** The replace it was asked for: whole lines, from `from` to `to` — the seam replaces a block of comments from its first line to its last. */
    replacement?: { from: number; to: number; text: string };

    insert(position: { line: number; character: number }, text: string): void {
        this.inserts.push({ line: position.line, character: position.character, text });
    }

    replace(range: { start: { line: number }; end: { line: number } }, text: string): void {
        this.replacement = { from: range.start.line, to: range.end.line, text };
    }
}

/**
 * An editor's column where VS Code gives none (`viewColumn` `undefined`): a side of a diff editor's [executed 2026-12-01, VS Code 1.74.0 and
 * 1.148.0: CLAUDE.md, Gotchas]. Its own value, as `FakeEditor` takes a column left out for the first (BACKLOG P2-415).
 */
const noColumn = Symbol('no column');

/** An editor as the seam uses it: in the first group unless it is given another — or `noColumn` —, its cursor at the start of the document. */
class FakeEditor {
    /** The cursor, at the start of the document unless a spec moves it. */
    private cursor: { active: { line: number; character: number } } = { active: { line: 0, character: 0 } };
    /** The cursor: what the seam reads the place by, and what it sets once the problem is in (BACKLOG P2-90). */
    get selection(): { active: { line: number; character: number } } { return this.cursor; }
    /**
     * Takes the mocked `Selection` alone, as a real editor is given one: the seam makes a `Selection`, and anything else it might set is refused here
     * — the seam's catch would then report it. [Whether VS Code refuses another object was not read.]
     */
    set selection(value: { active: { line: number; character: number } }) {
        if (!(value instanceof MockSelection)) {
            throw new Error('Illegal argument: selection');
        }
        this.cursor = value;
    }
    /** Puts the cursor at line `line`, character `character`, as a spec sets a `Selection` on a real editor. */
    moveCursorTo(line: number, character: number): void {
        this.cursor = { active: { line, character } };
    }
    /** Each line the seam asked the view to show, and how (BACKLOG P2-430): a range's start line and the reveal type's value. */
    readonly revealed: { line: number; type: number }[] = [];
    revealRange(range: { start: { line: number } }, type: number): void {
        this.revealed.push({ line: range.start.line, type });
    }
    /** How many times `edit` was asked. */
    edits = 0;
    /** What the edits that were applied were asked to insert, in order. */
    readonly applied: Insert[] = [];

    /** The group the editor is in, which the seam compares with VS Code's active group; `undefined` for `noColumn`. */
    readonly viewColumn: number | undefined;

    constructor(readonly document: FakeDocument, column: number | typeof noColumn = 1) {
        this.viewColumn = column === noColumn ? undefined : column;
    }

    /**
     * VS Code's rules for an edit (CLAUDE.md, Gotchas), as its two sides keep them: the extension host refuses the edit of an
     * editor that is not among the visible editors — it rejects —, and a document changed after the edit was built takes none —
     * `false`, and nothing is inserted. An edit that passes both is applied.
     */
    edit(callback: (builder: FakeEditBuilder) => void): Promise<boolean> {
        this.edits += 1;
        if (!state.visible.includes(this)) {
            return Promise.reject(new Error('TextEditor#edit not possible on closed editors'));
        }
        const builder = new FakeEditBuilder();
        callback(builder);
        land();
        if (this.document.changedSinceRead()) {
            return Promise.resolve(false);
        }
        for (const insert of builder.inserts) {
            this.document.insertAt(insert.line, insert.character, insert.text);
        }
        if (builder.replacement !== undefined) {
            this.document.replaceLines(builder.replacement.from, builder.replacement.to, builder.replacement.text);
        }
        this.applied.push(...builder.inserts);
        return Promise.resolve(true);
    }
}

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
    topics: ['Tree', 'Depth-First Search'],
    url: 'https://leetcode.com/problems/binary-tree-inorder-traversal/',
    showHeader: true,
    language: 'python3',
};

/**
 * The problem as lines: the lines the seam's text holds. The text ends with a line break, which leaves an empty line behind when
 * it is split — not one of the problem's, so it is taken off. `inserted` is the text as the seam inserts it.
 */
const problemLines = formatProblemContent(problem).split('\n').slice(0, -1);
const inserted = [...problemLines, ''].join('\n');
const insertedMessage = 'Successfully fetched problem: Binary Tree Inorder Traversal (Easy)';

/**
 * Runs the seam on `editor` — the problem goes above the first line — with `beforeEdit` as its step, the fetch resolving with `fetched`
 * (`problem` unless given), and gives what it asked to show.
 */
async function insertWith(editor: FakeEditor, beforeEdit: () => void, fetched: LeetCodeProblem = problem) {
    const shown = { information: [] as string[], errors: [] as string[] };
    const deps: FetchAndInsertDeps = {
        fetchProblem: async () => fetched,
        withProgress: (task) => task({ report: () => undefined }),
        insertPositionSetting: () => 'top',
        showErrorMessage: (message) => { shown.errors.push(message); },
        showInformationMessage: (message) => { shown.information.push(message); },
        beforeEdit,
    };
    // The fake stands in for VS Code's editor: what the seam reads of it, it has
    await fetchAndInsert(editor as unknown as vscode.TextEditor, selection, deps);
    return shown;
}

describe('fetchAndInsert, the file switched away from between the seam\'s two attempts (vscode mocked)', () => {
    beforeEach(() => {
        state.visible = [];
        state.active = undefined;
        state.activeGroup = 1;
        state.documents = [];
        state.tabbed = [];
        state.shown = [];
        state.landing = undefined;
    });

    // BACKLOG P2-204. Up to it no spec held the seam to looking for the file again on its second attempt (`editorShowing` runs there a
    // second time, in the loop): read from the code, for in each spec of P2-188 the document is still visible at the second attempt.
    // The step runs before the first attempt alone, as it may before each; the second attempt is where the file is gone. [executed
    // 2026-12-01] Red by a seam that runs `editorShowing` once, before the loop: the second edit then goes to the editor the command
    // read, no longer visible, and the refusal is reported
    it('is looked for again: shown in front of its group once more, it takes the problem there, through the editor shown again', async () => {
        const document = new FakeDocument('x = 1\n');
        const editor = new FakeEditor(document);
        const other = new FakeEditor(new FakeDocument('other\n'));
        state.visible = [editor];
        state.documents = [document, other.document];
        state.tabbed = [document.uri.toString()];
        let steps = 0;

        const shown = await insertWith(editor, () => {
            steps += 1;
            if (steps === 1) {
                // Something typed, and another file shown in the file's group — active, as VS Code then calls it
                document.type('typed meanwhile\n');
                state.landing = () => {
                    state.visible = [other];
                    state.active = other;
                };
            }
        });

        // The step ran before each of the two attempts
        expect(steps).toBe(2);
        // Looked for again: the file shown once more, in the column it was in. With which focus is stated by the describe of BACKLOG P2-192 below
        expect(state.shown.map((ask) => ask.document)).toEqual([document]);
        expect(state.shown[0].options).toMatchObject({ viewColumn: editor.viewColumn });
        // In front of its group, over the other file. The problem went in through the editor shown again: that editor was asked
        // once, and took it; the one the command read was asked once, for the first attempt, and took nothing
        expect(state.visible).toEqual([state.shown[0].editor]);
        expect(state.shown[0].editor.edits).toBe(1);
        expect(state.shown[0].editor.applied).toEqual([{ line: 0, character: 0, text: inserted }]);
        expect(editor.edits).toBe(1);
        expect(editor.applied).toEqual([]);
        // Above what was typed, as on any second attempt
        expect(document.text).toBe([...problemLines, 'typed meanwhile', 'x = 1', ''].join('\n'));
        expect(shown.errors).toEqual([]);
        expect(shown.information).toEqual([insertedMessage]);
    });

    // The control of the spec above: with the file still in front, the second attempt finds it and shows nothing again
    it('with something typed and the file still in front: nothing is shown again, and the problem goes in through the editor the command read', async () => {
        const document = new FakeDocument('x = 1\n');
        const editor = new FakeEditor(document);
        state.visible = [editor];
        state.documents = [document];
        state.tabbed = [document.uri.toString()];
        let steps = 0;

        const shown = await insertWith(editor, () => {
            steps += 1;
            if (steps === 1) {
                document.type('typed meanwhile\n');
            }
        });

        expect(steps).toBe(2);
        expect(state.shown).toEqual([]);
        expect(state.visible).toEqual([editor]);
        // The first edit was refused — the document had changed —, and the second went through the same editor
        expect(editor.edits).toBe(2);
        expect(editor.applied).toEqual([{ line: 0, character: 0, text: inserted }]);
        expect(document.text).toBe([...problemLines, 'typed meanwhile', 'x = 1', ''].join('\n'));
        expect(shown.errors).toEqual([]);
        expect(shown.information).toEqual([insertedMessage]);
    });
});

// BACKLOG P2-192. Which focus the seam asks for when it shows a file again (P2-180, P2-185 and P2-191, a human's decisions): with the document's
// own group VS Code's active one (`tabGroups.activeTabGroup`) the file shown again takes the focus — over a file of that group, and since P2-191
// with no active editor too, the focus on a view that is no text editor in front of it, the Settings UI say —; with another group the active
// one, no focus is taken. [executed 2026-12-03] Red by P2-191's mutant, the group read from VS Code's active editor as up to it: the three
// specs of no active editor with the focus, the diff's among them; by the first group named for the document's in `isActiveGroup`: the three
// of the second group. The suite states it by where a
// key typed afterwards goes (`src/test/suite/fetchAndInsert.test.ts`, its two specs of the focus), and each of them skips itself where keys
// do not reach the window (P2-377): in such a run both mutants of P2-185's record pass. Here VS Code's state is the spec's to set, and
// what the seam asked of `showTextDocument` is read: its `preserveFocus`. [executed 2026-12-03] Red by each mutant of P2-185's record:
// with the focus never taken — `preserveFocus: true` always, the code of P2-180 — the first and the fourth; with it always taken the
// second and the third. The fourth is the first in the second group: red by a seam that names the first group where it should name the
// document's — `=== 1` in the comparison, `viewColumn: 1` in the show —, either of which left every spec of this file green before it.
// Not told apart, by the API's answers alone: the focus moved on from the file in front to the terminal or a QuickPick, where the first
// spec's answers are given and the focus is taken as well (BACKLOG P2-190, a human's to decide)
describe('fetchAndInsert, a file shown again: which focus it asks for (vscode mocked)', () => {
    beforeEach(() => {
        state.visible = [];
        state.active = undefined;
        state.activeGroup = 1;
        state.documents = [];
        state.tabbed = [];
        state.shown = [];
        state.landing = undefined;
    });

    /**
     * A file switched away from before the seam runs, as `editorShowing` finds it: not shown, another file in front of its group — the
     * first, or the second where given —, its document still open and shown by a tab.
     */
    function switchedAway(viewColumn = 1) {
        const document = new FakeDocument('x = 1\n');
        const editor = new FakeEditor(document, viewColumn);
        const other = new FakeEditor(new FakeDocument('other\n'), viewColumn);
        state.visible = [other];
        state.documents = [document, other.document];
        state.tabbed = [document.uri.toString()];
        return { document, editor, other };
    }

    /**
     * The seam asked to show `document` once, with `options`, and the problem went in through the editor that showing resolved with and
     * through no other: above the first line. Nothing else is reported.
     */
    function expectShownAgainWith(
        options: object,
        document: FakeDocument,
        editor: FakeEditor,
        shown: { information: string[]; errors: string[] },
    ): void {
        expect(state.shown).toHaveLength(1);
        expect(state.shown[0].document).toBe(document);
        expect(state.shown[0].options).toStrictEqual(options);
        expect(state.shown[0].editor.applied).toEqual([{ line: 0, character: 0, text: inserted }]);
        expect(editor.edits).toBe(0);
        expect(document.text).toBe([...problemLines, 'x = 1', ''].join('\n'));
        expect(shown.errors).toEqual([]);
        expect(shown.information).toEqual([insertedMessage]);
    }

    // P2-185. The file in front of the document's own group is VS Code's active editor — all the API says of a file's having the focus
    it('the active editor a file of the document\'s own group: shown again in front of that group, with the focus', async () => {
        const { document, editor, other } = switchedAway();
        state.active = other;

        const shown = await insertWith(editor, () => undefined);

        expectShownAgainWith({ viewColumn: editor.viewColumn, preserveFocus: false }, document, editor, shown);
    });

    // P2-180. The focus in a file of another group, which VS Code's active editor names by its column: not taken, so keys keep going into
    // that file — and the file is shown again in the group it was in
    it('the active editor a file of another group: shown again in front of the document\'s group, without the focus', async () => {
        const { document, editor } = switchedAway();
        const beside = new FakeEditor(new FakeDocument('beside\n'), 2);
        state.visible = [...state.visible, beside];
        state.active = beside;
        state.activeGroup = 2;

        const shown = await insertWith(editor, () => undefined);

        expectShownAgainWith({ viewColumn: 1, preserveFocus: true }, document, editor, shown);
    });

    // P2-191 (a human's decision): no active editor, the focus being on a view that is no text editor in front of the document's group — the
    // Settings UI, a Markdown preview, an image preview —, that group the active one: the file shown again takes the focus there too. Up to
    // P2-191 the seam asked for none here, by VS Code's active editor alone
    it('no active editor, the document\'s group the active one: shown again in front of that group, with the focus', async () => {
        const { document, editor } = switchedAway();
        state.active = undefined;

        const shown = await insertWith(editor, () => undefined);

        expectShownAgainWith({ viewColumn: 1, preserveFocus: false }, document, editor, shown);
    });

    // P2-191 and P2-180: no active editor, the view that is no text editor in front of another group — the focus is not taken from that group
    it('no active editor, another group the active one: shown again in front of the document\'s group, without the focus', async () => {
        const { document, editor } = switchedAway();
        state.active = undefined;
        state.activeGroup = 2;

        const shown = await insertWith(editor, () => undefined);

        expectShownAgainWith({ viewColumn: 1, preserveFocus: true }, document, editor, shown);
    });

    // P2-191 in the second group: the active group is compared with the document's, not with the first
    it('the document in a second group, no active editor, that group the active one: shown again in front of it, with the focus', async () => {
        const { document, editor } = switchedAway(2);
        state.visible = [...state.visible, new FakeEditor(new FakeDocument('beside\n'))];
        state.active = undefined;
        state.activeGroup = 2;

        const shown = await insertWith(editor, () => undefined);

        expectShownAgainWith({ viewColumn: 2, preserveFocus: false }, document, editor, shown);
    });

    // P2-185 in the second group: the relation is to the document's group, not to the first. Red too by a seam that names the first group
    // where it should name the document's — in the comparison and in the column it asks to show in
    it('the document in a second group, the active editor a file of that group: shown again in front of it, with the focus', async () => {
        const { document, editor, other } = switchedAway(2);
        state.visible = [...state.visible, new FakeEditor(new FakeDocument('beside\n'))];
        state.active = other;
        state.activeGroup = 2;

        const shown = await insertWith(editor, () => undefined);

        expectShownAgainWith({ viewColumn: 2, preserveFocus: false }, document, editor, shown);
    });

    // BACKLOG P2-415 (a decision). The command ran in a side of a diff editor — an editor of no column —, the diff was closed meanwhile and the
    // file's own text tab is hidden behind another file. The file is shown again in the group of that tab, by its column, with the focus by
    // that group: up to P2-415 the seam handed on the side's `undefined`, VS Code's active column, and asked for no focus, for no group's
    // column is `undefined` [executed 2026-12-03, VS Code 1.74.0 and 1.149.0, a throwaway spec of the suite: in one group the file came in
    // front of the active group and a key typed afterwards went into no file; with its tab in a second group, a second tab of it opened in
    // the active one]
    function noColumnSide(tabs: { viewColumn: number }[]) {
        const document = new FakeDocument('x = 1\n');
        const editor = new FakeEditor(document, noColumn);
        state.visible = tabs.map(({ viewColumn }) => new FakeEditor(new FakeDocument('other\n'), viewColumn));
        state.documents = [document, ...state.visible.map((visible) => visible.document)];
        state.tabbed = tabs.map(({ viewColumn }) => ({ uri: document.uri.toString(), viewColumn }));
        return { document, editor };
    }

    it('an editor of no column, the file\'s tab in the active group: shown again in front of that group, with the focus', async () => {
        const { document, editor } = noColumnSide([{ viewColumn: 1 }]);
        // The fixture's claim: the editor the command read has no column, as a diff's side has none
        expect(editor.viewColumn).toBeUndefined();
        state.active = state.visible[0];

        const shown = await insertWith(editor, () => undefined);

        expectShownAgainWith({ viewColumn: 1, preserveFocus: false }, document, editor, shown);
    });

    it('an editor of no column, the file\'s tab in a second group, the first the active one: shown again in front of the tab\'s group, without the focus', async () => {
        const { document, editor } = noColumnSide([{ viewColumn: 2 }]);
        state.active = state.visible[0];

        const shown = await insertWith(editor, () => undefined);

        expectShownAgainWith({ viewColumn: 2, preserveFocus: true }, document, editor, shown);
    });

    // Tabs of the file in two groups: the active group's is the one shown again, not the first group's
    it('an editor of no column, the file\'s tabs in two groups, the second the active one: shown again in front of the second, with the focus', async () => {
        const { document, editor } = noColumnSide([{ viewColumn: 1 }, { viewColumn: 2 }]);
        state.active = state.visible[1];
        state.activeGroup = 2;

        const shown = await insertWith(editor, () => undefined);

        expectShownAgainWith({ viewColumn: 2, preserveFocus: false }, document, editor, shown);
    });
});

// BACKLOG P2-301. Since BACKLOG P2-60 a problem may come in another language than the one asked for, and the seam says so in each of its two
// messages (`otherLanguageNote`, src/text/languages.ts). The extension suite holds it through the commands (src/test/suite/pickProblem.test.ts,
// daily.test.ts); here the gate does too: [executed 2026-12-03] with the note dropped from either message, no other unit spec went red — the
// specs above hand the seam a problem that says no language asked for —, and each of these two does
describe('fetchAndInsert, of a problem that came in another language than the one asked for (vscode mocked)', () => {
    beforeEach(() => {
        state.visible = [];
        state.active = undefined;
        state.activeGroup = 1;
        state.documents = [];
        state.tabbed = [];
        state.shown = [];
        state.landing = undefined;
    });

    /** As the crawler resolves with a problem LeetCode offers in Pandas alone, asked for in Python3: written in Pandas, the language asked for said beside it. */
    const inPandas: LeetCodeProblem = { ...problem, language: 'pythondata', askedLanguage: 'python3' };
    const note = 'LeetCode has no Python3 starter for it, so it came in Pandas.';

    // The message of an insert ends in no full stop of its own: one is put before the note
    it('says so in the message of an insert', async () => {
        const document = new FakeDocument('x = 1\n');
        const editor = new FakeEditor(document);
        state.visible = [editor];

        const shown = await insertWith(editor, () => undefined, inPandas);

        expect(document.text).toBe([...formatProblemContent(inPandas).split('\n').slice(0, -1), 'x = 1', ''].join('\n'));
        expect(shown.errors).toEqual([]);
        expect(shown.information).toEqual([`Successfully fetched problem: Binary Tree Inorder Traversal (Easy). ${note}`]);
    });

    // The document holds the problem already, as a second fetch finds it: the description is replaced, and that message says so after its
    // own full stop
    it('and in the message of a replaced description', async () => {
        const document = new FakeDocument(formatProblemContent(inPandas) + 'x = 1\n');
        const editor = new FakeEditor(document);
        state.visible = [editor];

        const shown = await insertWith(editor, () => undefined, inPandas);

        // Replaced by the same comments, and nothing inserted
        expect(editor.applied).toEqual([]);
        expect(document.text).toBe(formatProblemContent(inPandas) + 'x = 1\n');
        expect(shown.errors).toEqual([]);
        expect(shown.information).toEqual([`Replaced the description of Binary Tree Inorder Traversal (Easy). The code below it is unchanged, and the starter code was not written again. ${note}`]);
    });
});

// BACKLOG P2-197 (decided by a human, 2026-12-02). Which focus the seam asks for when it shows a diff editor again: a file open in a diff editor alone — no text tab
// of its own — and hidden behind another file meanwhile counts as open, and the seam shows that diff again through VS Code's own command `vscode.diff` and puts the
// problem into the file's side. A suite spec states the diff shown again on VS Code (`src/test/suite/fetchAndInsert.test.ts`, its spec of the file open in a diff editor
// alone), and since BACKLOG P2-197b two more where a key typed afterwards goes, each skipping itself where keys do not reach the window (P2-377). Here the options the
// seam hands the command are read: the diff's group, and `preserveFocus` by P2-185's rule with the diff's group standing for the file's. [executed 2026-12-03, this
// file alone run] Red by each mutant: the focus never taken in the diff's command — `preserveFocus: true` always — the first, the third and the fourth; always taken
// the second; the first group named for the diff's — `viewColumn: 1` in the options, `1` in the comparison — the third, by each alone; the original side not held by
// a diff's tab — `diffTabOf` asking for the modified side alone — the fourth
describe('fetchAndInsert, a diff shown again: which focus it asks for (vscode mocked)', () => {
    beforeEach(() => {
        state.visible = [];
        state.active = undefined;
        state.activeGroup = 1;
        state.documents = [];
        state.tabbed = [];
        state.shown = [];
        state.landing = undefined;
        state.diffTabs = [];
        state.commands = [];
    });

    /**
     * A file open in a diff editor alone — the side with the changes — and hidden behind another file of the diff's group, as `editorShowing` finds it: `editor` is
     * the side the command read, no longer shown; no text tab shows the document.
     */
    function hiddenDiff(viewColumn = 1) {
        const document = new FakeDocument('x = 1\n');
        const editor = new FakeEditor(document);
        const other = new FakeEditor(new FakeDocument('other\n'), viewColumn);
        const before = new FakeDocument('before\n');
        state.visible = [other];
        state.documents = [document, before, other.document];
        state.diffTabs = [{ original: before.uri.toString(), modified: document.uri.toString(), label: 'the file', viewColumn }];
        return { document, editor, other, before };
    }

    /** The text of a URI the seam handed VS Code's command. */
    const uriText = (uri: unknown) => (uri as { toString(): string }).toString();

    /**
     * The seam asked VS Code for the diff once — its two URIs and its label, `args` — and for no text editor of the file's own; the problem went in through the side
     * shown again, an editor of its own and not the one the command read, and through no other, above the first line. Nothing else is reported.
     */
    function expectDiffShownAgainWith(
        options: object,
        args: string[],
        document: FakeDocument,
        editor: FakeEditor,
        shown: { information: string[]; errors: string[] },
    ): void {
        expect(state.shown).toEqual([]);
        expect(state.commands).toHaveLength(1);
        expect(state.commands[0].id).toBe('vscode.diff');
        expect([0, 1].map((at) => uriText(state.commands[0].args[at])).concat(state.commands[0].args[2] as string)).toEqual(args);
        expect(state.commands[0].args[3]).toStrictEqual(options);
        const sides = state.visible.filter((visible) => visible.document === document);
        expect(sides).toHaveLength(1);
        expect(sides[0]).not.toBe(editor);
        expect(sides[0].applied).toEqual([{ line: 0, character: 0, text: inserted }]);
        expect(editor.edits).toBe(0);
        expect(document.text).toBe([...problemLines, 'x = 1', ''].join('\n'));
        expect(shown.errors).toEqual([]);
        expect(shown.information).toEqual([insertedMessage]);
    }

    // P2-185. The file in front of the diff's group is VS Code's active editor — all the API says of a file's having the focus. The diff is asked for as its tab
    // holds it: the other side first, the file's second, under the tab's label
    it('the active editor a file of the diff\'s group: shown again in front of that group, with the focus', async () => {
        const { document, editor, other, before } = hiddenDiff();
        state.active = other;

        const shown = await insertWith(editor, () => undefined);

        expectDiffShownAgainWith({ viewColumn: 1, preserveFocus: false }, [before.uri.toString(), document.uri.toString(), 'the file'], document, editor, shown);
    });

    // P2-180. The focus in a file of another group, which VS Code's active editor names by its column: not taken, so keys keep going into that file — and the diff
    // is shown again in the group it was in
    it('the active editor a file of another group: shown again in front of the diff\'s group, without the focus', async () => {
        const { document, editor, before } = hiddenDiff();
        const beside = new FakeEditor(new FakeDocument('beside\n'), 2);
        state.visible = [...state.visible, beside];
        state.active = beside;
        state.activeGroup = 2;

        const shown = await insertWith(editor, () => undefined);

        expectDiffShownAgainWith({ viewColumn: 1, preserveFocus: true }, [before.uri.toString(), document.uri.toString(), 'the file'], document, editor, shown);
    });

    // P2-185 in a second group: the relation is to the diff's group, read from its tab, not to the first. Red too by a seam that names the first group where it
    // should name the diff's — in the comparison and in the column it asks to show in
    it('the diff in a second group, the active editor a file of that group: shown again in front of it, with the focus', async () => {
        const { document, editor, other, before } = hiddenDiff(2);
        state.visible = [...state.visible, new FakeEditor(new FakeDocument('beside\n'))];
        state.active = other;
        state.activeGroup = 2;

        const shown = await insertWith(editor, () => undefined);

        expectDiffShownAgainWith({ viewColumn: 2, preserveFocus: false }, [before.uri.toString(), document.uri.toString(), 'the file'], document, editor, shown);
    });

    // P2-191 (a human's decision): no active editor, a view that is no text editor in front of the diff's group, that group the active one — the
    // focus is taken, as for a file
    it('no active editor, the diff\'s group the active one: shown again in front of that group, with the focus', async () => {
        const { document, editor, before } = hiddenDiff();
        state.active = undefined;

        const shown = await insertWith(editor, () => undefined);

        expectDiffShownAgainWith({ viewColumn: 1, preserveFocus: false }, [before.uri.toString(), document.uri.toString(), 'the file'], document, editor, shown);
    });

    // P2-191 and P2-180: no active editor, another group the active one — not taken
    it('no active editor, another group the active one: shown again in front of the diff\'s group, without the focus', async () => {
        const { document, editor, before } = hiddenDiff();
        state.active = undefined;
        state.activeGroup = 2;

        const shown = await insertWith(editor, () => undefined);

        expectDiffShownAgainWith({ viewColumn: 1, preserveFocus: true }, [before.uri.toString(), document.uri.toString(), 'the file'], document, editor, shown);
    });

    // P2-198's decision, which P2-197's counts with it: the file as the original side counts as much, and the diff is asked for as its tab holds it, the file first
    it('the file as the original side: shown again as that, with the file\'s URI first', async () => {
        const { document, editor, other, before } = hiddenDiff();
        state.diffTabs = [{ original: document.uri.toString(), modified: before.uri.toString(), label: 'the file', viewColumn: 1 }];
        state.active = other;

        const shown = await insertWith(editor, () => undefined);

        expectDiffShownAgainWith({ viewColumn: 1, preserveFocus: false }, [document.uri.toString(), before.uri.toString(), 'the file'], document, editor, shown);
    });

    // BACKLOG P2-433 (a human's decision, 2026-12-03). The command ran in the diff's side — an editor of no column — and a text tab holds the file as well, both
    // hidden behind another file: the diff the command ran in is shown again, not the text tab. Up to it the text tab was shown again, in front of its group, and the
    // diff stayed hidden [executed 2026-12-03, VS Code 1.74.0 and 1.149.0, a throwaway spec of the suite: the diff and the text tab in one group]. A file whose editor
    // had a column — a text tab's — keeps P2-415's rule: that tab is shown again, though a diff holds the file too. [executed 2026-12-03, this file alone run] Red by
    // the seam before P2-433 (the first two); by one that shows the diff wherever a diff's tab holds the file, the editor's column not asked (the third)
    it('the side of no column, a text tab of the file in the diff\'s group too: the diff is shown again, not the text tab, with the focus', async () => {
        const { document, before } = hiddenDiff();
        const editor = new FakeEditor(document, noColumn);
        // The fixture's claim: the editor the command read has no column, as a diff's side has none
        expect(editor.viewColumn).toBeUndefined();
        state.tabbed = [{ uri: document.uri.toString(), viewColumn: 1 }];
        state.active = state.visible[0];

        const shown = await insertWith(editor, () => undefined);

        expectDiffShownAgainWith({ viewColumn: 1, preserveFocus: false }, [before.uri.toString(), document.uri.toString(), 'the file'], document, editor, shown);
    });

    // The text tab in a second group, the active one: the diff is still what is shown again, in its own group, and the focus is not taken there
    it('the side of no column, a text tab of the file in another group, the active one: the diff is shown again in its group, without the focus', async () => {
        const { document, before } = hiddenDiff();
        const editor = new FakeEditor(document, noColumn);
        const beside = new FakeEditor(new FakeDocument('beside\n'), 2);
        state.visible = [...state.visible, beside];
        state.documents = [...state.documents, beside.document];
        state.tabbed = [{ uri: document.uri.toString(), viewColumn: 2 }];
        state.active = beside;
        state.activeGroup = 2;

        const shown = await insertWith(editor, () => undefined);

        expectDiffShownAgainWith({ viewColumn: 1, preserveFocus: true }, [before.uri.toString(), document.uri.toString(), 'the file'], document, editor, shown);
    });

    // The control: the command ran in the file's text tab — an editor of a column —, and a diff holds the file too: the text tab is shown again, and VS Code's command
    // is not asked for
    it('an editor of a column, a diff holding the file too: its text tab is shown again, not the diff', async () => {
        const { document, editor } = hiddenDiff();
        expect(editor.viewColumn).toBe(1);
        state.tabbed = [{ uri: document.uri.toString(), viewColumn: 1 }];
        state.active = state.visible[0];

        const shown = await insertWith(editor, () => undefined);

        expect(state.commands).toEqual([]);
        expect(state.shown).toHaveLength(1);
        expect(state.shown[0].document).toBe(document);
        expect(state.shown[0].options).toStrictEqual({ viewColumn: 1, preserveFocus: false });
        expect(state.shown[0].editor.applied).toEqual([{ line: 0, character: 0, text: inserted }]);
        expect(document.text).toBe([...problemLines, 'x = 1', ''].join('\n'));
        expect(shown.errors).toEqual([]);
        expect(shown.information).toEqual([insertedMessage]);
    });
});

// BACKLOG P2-90 (a human's decision, 2026-11-30). Once the problem is in, the cursor stands on the line after it, at the line's start, on the editor
// that took it — wherever the cursor was. Left to VS Code, the cursor stays on the line it was on: above the problem, at `cursor`, when the problem
// went below that line [executed 2026-12-03, VS Code 1.149.0]. Of a replaced description the cursor is left where VS Code puts it: the decision names
// the inserted problem, and the user's solution is under a replaced description. Which line it is, is `lineAfter`'s (src/test/unit/insertPosition.test.ts);
// here that the seam sets the cursor there, and where it sets none. The suite reads the same on a real editor (src/test/suite/fetchAndInsert.test.ts).
// [executed 2026-12-03, this file alone run] Red by a seam that sets no cursor (the first three); by one that sets it on the editor the command read
// (the third); by one that sets it on a replaced description as well (the fourth); by one that sets a plain object for the cursor — which the fake's
// setter refuses, it taking the mocked `Selection` alone, and the seam's catch reports: eighteen specs of this file, every one whose insert is
// applied.
describe('fetchAndInsert, where the cursor is once the problem is in (vscode mocked)', () => {
    beforeEach(() => {
        state.visible = [];
        state.active = undefined;
        state.activeGroup = 1;
        state.documents = [];
        state.tabbed = [];
        state.shown = [];
        state.landing = undefined;
        state.diffTabs = [];
        state.commands = [];
    });

    /** The cursor the seam sets: at the start of `line`, its anchor and its active end. */
    const cursorAt = (line: number) => ({ anchor: { line, character: 0 }, active: { line, character: 0 } });

    /** Runs the seam on `editor` with the setting `setting`, the fetch resolving with `fetched` and `beforeEdit` as the seam's step; gives what it asked to show. */
    async function run(editor: FakeEditor, setting: unknown, fetched: LeetCodeProblem, beforeEdit: () => void = () => undefined) {
        const shown = { information: [] as string[], errors: [] as string[] };
        await fetchAndInsert(editor as unknown as vscode.TextEditor, selection, {
            fetchProblem: async () => fetched,
            withProgress: (task) => task({ report: () => undefined }),
            insertPositionSetting: () => setting,
            showErrorMessage: (message) => { shown.errors.push(message); },
            showInformationMessage: (message) => { shown.information.push(message); },
            beforeEdit,
        });
        return shown;
    }

    it('at top: on the line after the problem, at its start', async () => {
        const editor = new FakeEditor(new FakeDocument('a\nb\nc\n'));
        state.visible = [editor];

        const shown = await run(editor, 'top', problem);

        expect(editor.applied).toHaveLength(1);
        expect(editor.selection).toMatchObject(cursorAt(problemLines.length));
        // BACKLOG P2-430: and the view is asked to show that line, as little as VS Code scrolls (`Default`, 0)
        expect(editor.revealed).toEqual([{ line: problemLines.length, type: 0 }]);
        expect(shown.errors).toEqual([]);
    });

    // The case the item was filed for: the cursor further in a line, the problem below that line — and the cursor was left on that line, above the problem
    it('at cursor, the cursor further in a line — the problem goes below it: on the line after the problem, not on the line the cursor was on', async () => {
        const editor = new FakeEditor(new FakeDocument('a\nb\nc\n'));
        editor.moveCursorTo(1, 1);
        state.visible = [editor];

        const shown = await run(editor, 'cursor', problem);

        expect(editor.applied).toEqual([{ line: 2, character: 0, text: inserted }]);
        expect(editor.selection).toMatchObject(cursorAt(2 + problemLines.length));
        expect(editor.revealed).toEqual([{ line: 2 + problemLines.length, type: 0 }]);
        expect(shown.errors).toEqual([]);
    });

    // The problem goes in through the editor that shows the file again (BACKLOG P2-204's spec above): the cursor is that editor's
    it('through the editor that shows the file again: that editor\'s cursor, and not the one the command read', async () => {
        const document = new FakeDocument('x = 1\n');
        const editor = new FakeEditor(document);
        const other = new FakeEditor(new FakeDocument('other\n'));
        const before = editor.selection;
        state.visible = [editor];
        state.documents = [document, other.document];
        state.tabbed = [document.uri.toString()];
        // Something typed and another file shown in the file's group before the first attempt alone, as in the spec above: the first edit is refused
        // and the file is shown again for the second
        let steps = 0;

        const shown = await run(editor, 'top', problem, () => {
            steps += 1;
            if (steps === 1) {
                document.type('typed meanwhile\n');
                state.landing = () => {
                    state.visible = [other];
                    state.active = other;
                };
            }
        });

        expect(steps).toBe(2);
        expect(state.shown).toHaveLength(1);
        expect(state.shown[0].editor.applied).toHaveLength(1);
        expect(state.shown[0].editor.selection).toMatchObject(cursorAt(problemLines.length));
        expect(state.shown[0].editor.revealed).toEqual([{ line: problemLines.length, type: 0 }]);
        expect(editor.applied).toEqual([]);
        expect(editor.selection).toBe(before);
        expect(editor.revealed).toEqual([]);
        expect(shown.errors).toEqual([]);
    });

    it('a replaced description: no cursor is set', async () => {
        const editor = new FakeEditor(new FakeDocument(formatProblemContent(problem) + 'x = 1\n'));
        const before = editor.selection;
        state.visible = [editor];

        const shown = await run(editor, 'top', problem);

        expect(editor.applied).toEqual([]);
        expect(editor.selection).toBe(before);
        expect(editor.revealed).toEqual([]);
        expect(shown.errors).toEqual([]);
    });

    it('an edit refused twice: no cursor is set, and the refusal is reported', async () => {
        const document = new FakeDocument('x = 1\n');
        const editor = new FakeEditor(document);
        const before = editor.selection;
        state.visible = [editor];

        const shown = await run(editor, 'top', problem, () => { document.type('typed meanwhile\n'); });

        expect(editor.applied).toEqual([]);
        expect(editor.selection).toBe(before);
        expect(editor.revealed).toEqual([]);
        expect(shown.errors).toEqual(['Could not insert the problem: the file that was active when you ran the command did not take it. Open that file and run the command again.']);
    });
});

// BACKLOG P2-42. An Output channel shown — the Output panel focused — is VS Code's active editor, and it cannot
// hold the problem: an edit of it resolves `true` and leaves its text as it was, so up to this item the seam reported a problem inserted that was not there
// [executed 2026-12-04, VS Code 1.74.0 and 1.149.0]. It is told by the scheme of its document (`isOutputChannel`), and the seam reports it before anything is
// fetched, as it reports no editor. The suite states it on a real Output channel (`src/test/suite/fetchAndInsert.test.ts`); here the editor is the spec's to
// make, and what was asked of it is read. [executed 2026-12-04, macOS arm64] Red by a seam that goes on to the edit — its condition made `false`: the spec
// reads one fetch where it asks for none; the fake would then take the edit, as VS Code resolves `true` —; and by `isOutputChannel` answering `true` for
// every scheme: the spec of the scheme, the control below — an unsaved file refused — and every other spec of the file that goes on to an insert, 29 of 30
describe('fetchAndInsert, an Output channel as the editor (vscode mocked)', () => {
    beforeEach(() => {
        state.visible = [];
        state.active = undefined;
        state.activeGroup = 1;
        state.documents = [];
        state.tabbed = [];
        state.shown = [];
        state.landing = undefined;
    });

    /** An Output channel's editor as the command reads it: among the visible editors, of no column, its document with the URI of the scheme `output`. */
    function outputEditor(): FakeEditor {
        const document = new FakeDocument('output line 1\n');
        Object.assign(document, { uri: { toString: () => 'output:extension-output-nas03.leetcode-problem-fetcher-%231-probe', scheme: 'output' } });
        const editor = new FakeEditor(document, noColumn);
        state.visible = [editor];
        state.documents = [document];
        return editor;
    }

    it('is told by the scheme of its document: `output`, and no other', () => {
        expect(isOutputChannel({ uri: { scheme: 'output' } })).toBe(true);
        // A file on disk, an unsaved file, a file of a remote workspace, a notebook cell's, the accessible view of a terminal, a file as Git shows it: not read
        // as one, and left alone — whether every such editor holds the problem was not measured
        for (const scheme of ['file', 'untitled', 'vscode-remote', 'vscode-notebook-cell', 'accessible-view', 'git']) {
            expect(isOutputChannel({ uri: { scheme } })).toBe(false);
        }
    });

    it('shown as the editor the command read, it is reported before anything is fetched: nothing is fetched or inserted, and no success message is shown', async () => {
        const editor = outputEditor();
        let fetched = 0;
        const shown = { information: [] as string[], errors: [] as string[] };

        await fetchAndInsert(editor as unknown as vscode.TextEditor, selection, {
            fetchProblem: async () => {
                fetched += 1;
                return problem;
            },
            withProgress: (task) => task({ report: () => undefined }),
            showErrorMessage: (message) => { shown.errors.push(message); },
            showInformationMessage: (message) => { shown.information.push(message); },
        });

        expect(fetched).toBe(0);
        // Never asked for the edit: VS Code would resolve `true` and change nothing (CLAUDE.md, Gotchas)
        expect(editor.edits).toBe(0);
        expect(editor.document.text).toBe('output line 1\n');
        expect(shown.errors).toEqual(['The Output panel cannot hold the problem. Click into a file, then run the command again.']);
        expect(shown.information).toEqual([]);
    });

    // The control of the spec above: an editor whose document is no Output channel's — an unsaved file — goes on to the edit and takes the problem
    it('the control, an unsaved file as the editor: the problem goes in, and the success message is shown', async () => {
        const editor = new FakeEditor(new FakeDocument('x = 1\n'));
        state.visible = [editor];

        const shown = await insertWith(editor, () => undefined);

        expect(editor.edits).toBe(1);
        expect(shown.errors).toEqual([]);
        expect(shown.information).toEqual([insertedMessage]);
    });
});

// BACKLOG P2-58. The accessible buffer of a terminal, once focused, is VS Code's active editor — a document of the scheme `accessible-view`, holding what the
// terminal printed — and it is no file of the user's: up to this item the daily command asked LeetCode from it and said the problem was fetched [executed
// 2026-11-30, VS Code 1.148.0]. The seam reports it before anything is fetched, as an Output channel (P2-42); the link commands and Show Hints read it as no
// editor (`editorOfAFile`). The suite states both on a real buffer (`src/test/suite/terminalBuffer.test.ts`); here the editor is the spec's to make.
describe("fetchAndInsert, the terminal's accessible buffer as the editor (vscode mocked)", () => {
    beforeEach(() => {
        state.visible = [];
        state.active = undefined;
        state.activeGroup = 1;
        state.documents = [];
        state.tabbed = [];
        state.shown = [];
        state.landing = undefined;
    });

    /** The buffer's editor as the command reads it: among the visible editors, of no column, its document with the URI of the scheme `accessible-view`. */
    function bufferEditor(): FakeEditor {
        const document = new FakeDocument('$ echo hi\nhi\n');
        Object.assign(document, { uri: { toString: () => 'accessible-view:accessible-view-terminal', scheme: 'accessible-view' } });
        const editor = new FakeEditor(document, noColumn);
        state.visible = [editor];
        state.documents = [document];
        return editor;
    }

    it('is told by the scheme of its document: `accessible-view`, and no other', () => {
        expect(isTerminalBuffer({ uri: { scheme: 'accessible-view' } })).toBe(true);
        for (const scheme of ['file', 'untitled', 'vscode-remote', 'vscode-notebook-cell', 'output', 'git']) {
            expect(isTerminalBuffer({ uri: { scheme } })).toBe(false);
        }
    });

    it('is no editor to the link commands and Show Hints: `editorOfAFile` gives `undefined` for it, and every other editor as it came', () => {
        const buffer = { document: { uri: { scheme: 'accessible-view' } } };
        const file = { document: { uri: { scheme: 'file' } } };
        const output = { document: { uri: { scheme: 'output' } } };
        expect([editorOfAFile(buffer), editorOfAFile(file), editorOfAFile(output), editorOfAFile(undefined)]).toEqual([undefined, file, output, undefined]);
        expect(editorOfAFile(file)).toBe(file);
    });

    it('shown as the editor the command read, it is reported before anything is fetched: nothing is fetched or inserted, and no success message is shown', async () => {
        const editor = bufferEditor();
        let fetched = 0;
        const shown = { information: [] as string[], errors: [] as string[] };

        await fetchAndInsert(editor as unknown as vscode.TextEditor, selection, {
            fetchProblem: async () => {
                fetched += 1;
                return problem;
            },
            withProgress: (task) => task({ report: () => undefined }),
            showErrorMessage: (message) => { shown.errors.push(message); },
            showInformationMessage: (message) => { shown.information.push(message); },
        });

        expect(fetched).toBe(0);
        expect(editor.edits).toBe(0);
        expect(editor.document.text).toBe('$ echo hi\nhi\n');
        expect(shown.errors).toEqual(["The terminal's accessible buffer cannot hold the problem. Click into a file, then run the command again."]);
        expect(shown.information).toEqual([]);
    });
});

// BACKLOG P2-434 (a human's decision of 2026-12-04: recorded as a known limit, the notebook not shown again). A notebook cell's editor has no column
// and its document — of the scheme `vscode-notebook-cell` — no tab of its own: the notebook's tab is a `TabInputNotebook` [executed 2026-12-03 and
// 2026-12-06, VS Code 1.74.0 and 1.149.0; P2-191's and P2-434's records]. Where VS Code no longer lists that editor among the visible ones, the seam
// finds no text tab and no diff of the document and reports the file closed. [executed 2026-12-06, macOS arm64, VS Code 1.149.0 and 1.74.0, a
// throwaway spec of the suite since removed] VS Code did not drop it there: with another file shown over the notebook in its group, the cell's editor
// stayed among `visibleTextEditors` for the 5 s read, with no visible notebook editor, and the seam put the problem into the hidden cell, the success
// message shown — the second row. The first row pins the report for an editor VS Code no longer lists, which no run has shown
describe('fetchAndInsert, a notebook cell\'s editor (vscode mocked)', () => {
    beforeEach(() => {
        state.visible = [];
        state.active = undefined;
        state.activeGroup = 1;
        state.documents = [];
        state.tabbed = [];
        state.shown = [];
        state.landing = undefined;
        state.diffTabs = [];
        state.commands = [];
        state.notebooks = [];
    });

    /** A cell's editor as the command reads it: of no column, its document open, of the scheme `vscode-notebook-cell`, with no text tab and no diff of its own. */
    function cellEditor(): FakeEditor {
        const document = new FakeDocument('x = 1\n');
        Object.assign(document, { uri: { toString: () => 'vscode-notebook-cell:/folder/probe.ipynb#W0sZmlsZQ%3D%3D', scheme: 'vscode-notebook-cell' } });
        const editor = new FakeEditor(document, noColumn);
        state.documents = [document];
        return editor;
    }

    it('KNOWN QUIRK (pinned, not endorsed): no longer among the visible editors, it is reported as a closed file — the notebook is not shown again, nothing goes in', async () => {
        const editor = cellEditor();
        // Switched away from while LeetCode answered: the notebook hidden behind another file of its group, the cell's editor no longer listed
        state.visible = [];

        const shown = await insertWith(editor, () => undefined);

        expect(editor.edits).toBe(0);
        expect(editor.document.text).toBe('x = 1\n');
        // Nothing shown again: no text editor of the cell's document, no diff — none holds it
        expect(state.shown).toEqual([]);
        expect(state.commands).toEqual([]);
        expect(shown.errors).toEqual(['Could not insert the problem: the file that was active when you ran the command did not take it. Open that file and run the command again.']);
        expect(shown.information).toEqual([]);
    });

    // What VS Code was seen to do with the notebook hidden: the cell's editor still listed — it takes the problem, and the success message is shown.
    // No notebook of the cell is open here, so none is shown again (BACKLOG P2-469: the rows below)
    it('still among the visible editors, as VS Code kept it with the notebook hidden: the problem goes into the cell, and the success message is shown', async () => {
        const editor = cellEditor();
        state.visible = [editor];

        const shown = await insertWith(editor, () => undefined);

        expect(editor.edits).toBe(1);
        expect(editor.document.text).toBe(`${inserted}x = 1\n`);
        expect(state.shown).toEqual([]);
        expect(shown.errors).toEqual([]);
        expect(shown.information).toEqual([insertedMessage]);
    });
    // BACKLOG P2-469 (a human's decision, 2026-12-07): the notebook hidden behind another file of its group is shown again in front of that group —
    // `vscode.open` of its URI, in the group of its tab — before its cell takes the problem, with the focus where that group is VS Code's active one
    // (P2-185's rule); a notebook a notebook editor shows is left as it is
    it.each([
        ['in the active group: shown again there, with the focus', 1, 1, false],
        ['in another group than the active one: shown again there, without the focus', 2, 1, true],
    ] as const)('hidden behind another file %s, and the cell takes the problem', async (_, viewColumn, activeGroup, preserveFocus) => {
        const editor = cellEditor();
        state.visible = [editor];
        state.activeGroup = activeGroup;
        state.notebooks = [{ uri: 'file:///folder/probe.ipynb', cells: [editor.document], viewColumn, visible: false }];

        const shown = await insertWith(editor, () => {
            // Before the edit, the notebook is in front again
            expect(state.notebooks[0].visible).toBe(true);
        });

        expect(state.commands.map(({ id, args }) => [id, String(args[0]), args[1]])).toEqual([['vscode.open', 'file:///folder/probe.ipynb', { viewColumn, preserveFocus }]]);
        expect(editor.document.text).toBe(`${inserted}x = 1\n`);
        expect(shown.errors).toEqual([]);
        expect(shown.information).toEqual([insertedMessage]);
    });

    it('shown by a notebook editor: nothing is shown again, and the cell takes the problem', async () => {
        const editor = cellEditor();
        state.visible = [editor];
        state.notebooks = [{ uri: 'file:///folder/probe.ipynb', cells: [editor.document], viewColumn: 1, visible: true }];

        const shown = await insertWith(editor, () => undefined);

        expect(state.commands).toEqual([]);
        expect(editor.document.text).toBe(`${inserted}x = 1\n`);
        expect(shown.information).toEqual([insertedMessage]);
    });
});
