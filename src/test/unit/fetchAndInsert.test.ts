import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { FetchAndInsertDeps, fetchAndInsert, ProblemSelection } from '../../fetchAndInsert';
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
// Since BACKLOG P2-301 the last describe holds the seam to saying, in each of its two messages, when the problem came in another language
// than the one asked for: what only the extension suite held before.

/** VS Code's state, as the mocked module reads it: what a spec sets, and what the seam asked of `showTextDocument`. */
const state = vi.hoisted(() => ({
    /** `vscode.window.visibleTextEditors`: the editors shown in the window. One group in these specs, so no more than one. */
    visible: [] as FakeEditor[],
    /** `vscode.window.activeTextEditor`. */
    active: undefined as FakeEditor | undefined,
    /** `vscode.workspace.textDocuments`. */
    documents: [] as FakeDocument[],
    /** The documents a text tab shows, by the text of their URI: `hasTab` asks for one. */
    tabbed: [] as string[],
    /** Each call of `vscode.window.showTextDocument`: the document, the options it was asked with, and the editor it resolved with. */
    shown: [] as { document: FakeDocument; options: object; editor: FakeEditor }[],
    /** A file switched away from from the seam's step: it lands — this runs — when the answer of the edit after the step is made. */
    landing: undefined as (() => void) | undefined,
}));

vi.mock('vscode', () => {
    class Position {
        constructor(readonly line: number, readonly character: number) {}
    }
    class TabInputText {
        constructor(readonly uri: { toString(): string }) {}
    }
    /** `vscode.Range` as the seam makes one for a replace: from a line's character to another line's. */
    class Range {
        constructor(readonly startLine: number, readonly startCharacter: number, readonly endLine: number, readonly endCharacter: number) {}
        get start(): { line: number; character: number } { return { line: this.startLine, character: this.startCharacter }; }
        get end(): { line: number; character: number } { return { line: this.endLine, character: this.endCharacter }; }
    }
    const window = {
        get visibleTextEditors() {
            return state.visible;
        },
        get activeTextEditor() {
            return state.active;
        },
        get tabGroups() {
            return { all: [{ viewColumn: 1, tabs: state.tabbed.map((uri) => ({ input: new TabInputText({ toString: () => uri }) })) }] };
        },
        showTextDocument(document: FakeDocument, options: object) {
            // In front of the group the options name, over what is in front there, and as an editor of its own: how VS Code shows a
            // file switched away from again. One group in these specs
            const editor = new FakeEditor(document);
            state.visible = [editor];
            state.shown.push({ document, options, editor });
            return Promise.resolve(editor);
        },
    };
    const workspace = {
        get textDocuments() {
            return state.documents;
        },
    };
    return { Position, Range, TabInputText, window, workspace };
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

/** An editor as the seam uses it: in the first group, its cursor at the start of the document. */
class FakeEditor {
    readonly viewColumn = 1;
    readonly selection = { active: { line: 0, character: 0 } };
    /** How many times `edit` was asked. */
    edits = 0;
    /** What the edits that were applied were asked to insert, in order. */
    readonly applied: Insert[] = [];

    constructor(readonly document: FakeDocument) {}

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
        // Looked for again: the file shown once more, in the column it was in. With which focus is not stated here: that is P2-192's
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

// BACKLOG P2-301. Since BACKLOG P2-60 a problem may come in another language than the one asked for, and the seam says so in each of its two
// messages (`otherLanguageNote`, src/text/languages.ts). The extension suite holds it through the commands (src/test/suite/pickProblem.test.ts,
// daily.test.ts); here the gate does too: [executed 2026-12-03] with the note dropped from either message, no other unit spec went red — the
// specs above hand the seam a problem that says no language asked for —, and each of these two does
describe('fetchAndInsert, of a problem that came in another language than the one asked for (vscode mocked)', () => {
    beforeEach(() => {
        state.visible = [];
        state.active = undefined;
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
