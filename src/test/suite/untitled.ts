/**
 * How the suite opens an untitled document (BACKLOG P2-201a). A module of its own, not a spec file, so that `src/test/suite/index.ts` does
 * not load it: a spec file imported by another would have mocha register its suites twice.
 *
 * VS Code gives a new untitled document the name of the one just closed — `Untitled-1` again — and on VS Code 1.74.0 the closing of the
 * one before can take the new one with it: in about one open of 3000 [executed 2026-12-02, 1.74.0: 8 of 30000 opens without this helper,
 * 3 of 7524 with it; none in 7450 on 1.148.0]. Seen in two ways. The document asked for is closed as it comes to life, and
 * `openTextDocument` resolves with a second `Untitled-1`, empty. Or it resolves with the document asked for, which is closed under the
 * spec 0.1 to 0.3 ms later: the document the spec holds is closed from then on, and a file shown again opens empty (CLAUDE.md, Gotchas;
 * BACKLOG P2-201a's record has the runs). Before the opening there is nothing to wait for: the closing document is gone from
 * `vscode.workspace.textDocuments` by the time the close command has answered [executed 2026-12-02, 1.74.0, 60000 opens]. So
 * `openUntitled` reads the document back once its opening has settled — `settleMs` — and opens again while VS Code gave it another: empty,
 * or closed, or in another language than the one asked for. [executed 2026-12-03, 1.74.0, a loop asking for `x = 1\n`: 4 of 15680
 * openings; in each the document asked for was closed and an empty `Untitled-1` in `plaintext` — not the language asked for — opened in
 * its place, which `openTextDocument` resolved with.] So with an empty content the text alone tells no empty document from another, and
 * the language is read back too (BACKLOG P2-342). [executed the same day, 1.74.0, asking for an empty document: none of 28,071 openings
 * in two loops was taken — what in the loop brings the hazard on is not read.] A document given up has its editor closed (`showAndClose`,
 * BACKLOG P2-304): it would get a tab of its own about 0.8 s after it was made, and in a group left empty it would be the active editor
 * [executed 2026-12-03, 1.74.0, two give-ups of this helper in 15000 openings: the tab 811 and 818 ms after the helper resolved,
 * `activeTextEditor` naming it 2.5 s on]. What opens the tab is VS Code's own `TextFileEditorTracker`, 800 ms after an untitled working copy
 * turns dirty — later in a page that reads `hidden` (CLAUDE.md, Gotchas; BACKLOG P2-199). Not looked for: what in VS Code closes the new
 * document.
 */
import * as vscode from 'vscode';

/** How long the opening of a document is given to settle before it is read back. The closing seen landed within 0.3 ms of the opening. */
const settleMs = 2;

/** How many times `openUntitled` opens before it reports what VS Code gave it. */
const attempts = 3;

/** Whether `document` is what was asked for — `content`, in `language`, in an open document —, as the extension host reads it. Line endings are not compared. */
function isAsAsked(document: vscode.TextDocument, language: string, content: string): boolean {
    const lines = (text: string): string => text.replace(/\r\n/g, '\n');
    return !document.isClosed && vscode.workspace.textDocuments.includes(document)
        && document.languageId === language && lines(document.getText()) === lines(content);
}

/** What became of a document that is not as asked. */
function whatBecame(document: vscode.TextDocument, language: string): string {
    if (document.isClosed) {
        return 'closed as it opened';
    }
    if (!vscode.workspace.textDocuments.includes(document)) {
        return 'gone from the open documents';
    }
    // The language first: asked for an empty content, "empty" would name what was asked for
    if (document.languageId !== language) {
        return `in ${document.languageId}, not ${language} (${document.uri.toString()})`;
    }
    return document.getText() === '' ? `empty (${document.uri.toString()})` : `not what was asked for (${document.uri.toString()})`;
}

/**
 * Closes the editor of `document`, one `openUntitled` gave up (BACKLOG P2-304). Nothing in the API closes an untitled document that no editor
 * shows; shown and closed alone it is gone [executed 2026-12-03, 1.74.0 and 1.149.0: a document with text, and an empty one on 1.74.0 —
 * on 1.149.0 an empty one opened by the API stays open, and gets no tab]. It is shown pinned — a preview would take the place of one the
 * spec left — and with the focus left where it is; the editor shown is its group's active one, and that is what
 * `workbench.action.closeActiveEditor` closes. A document closed already, or gone from the open documents, is left alone: shown, a closed
 * one opens empty in its name (CLAUDE.md, Gotchas). A show VS Code refuses leaves the document as it was, unshown. A close VS Code refuses,
 * and another editor's being the active one after the show — then the close is not asked, for it would close that one —, leaves it shown, and
 * the active editor where the close was refused. Each is said on a line of the run, `[UNTITLED] …`, and not thrown: the helper does not
 * fail a spec for its own closing.
 */
export async function showAndClose(document: vscode.TextDocument): Promise<void> {
    if (document.isClosed || !vscode.workspace.textDocuments.includes(document)) {
        return;
    }
    try {
        await vscode.window.showTextDocument(document, { preview: false, preserveFocus: true });
        // The editor shown is its group's active one at once [executed 2026-12-03, 1.74.0 and 1.149.0, in a group left empty and in one with
        // an editor]: where VS Code names another, the command would close that one
        if (vscode.window.activeTextEditor?.document !== document) {
            throw new Error('another editor is the active one after the show');
        }
        await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    } catch (error) {
        console.log(`[UNTITLED] the editor of a document openUntitled gave up could not be closed (${document.uri.toString()}): ${String(error)}`);
    }
}

/**
 * Opens an untitled document in `language` with `content`, and shows nothing; resolves with it once its opening has settled and it is as
 * asked (the module's comment). Opens again — twice at most — while VS Code gave another, and rejects naming it after the third — as VS
 * Code gave it. The editor of each document given up that is open is closed first (`showAndClose`): before the document asked for is
 * resolved with, and before the rejection — after the last opening, so that no closing of the helper's comes right before an opening of
 * its own.
 */
export async function openUntitled(language: string, content: string): Promise<vscode.TextDocument> {
    const givenUp: vscode.TextDocument[] = [];
    for (let attempt = 1; ; attempt++) {
        const document = await vscode.workspace.openTextDocument({ language, content });
        await new Promise<void>((resolve) => setTimeout(resolve, settleMs));
        if (isAsAsked(document, language, content)) {
            await closeEditorsOf(givenUp);
            return document;
        }
        givenUp.push(document);
        if (attempt === attempts) {
            // Named before its editor is closed: on VS Code a document shown and closed alone is gone, and would be named "closed as it opened"
            const became = whatBecame(document, language);
            await closeEditorsOf(givenUp);
            throw new Error(`VS Code gave another untitled document than the one asked for, ${attempts} times in a row: ${became}.`);
        }
    }
}

/** `showAndClose` for each, in the order they were given up. */
async function closeEditorsOf(givenUp: readonly vscode.TextDocument[]): Promise<void> {
    for (const document of givenUp) {
        await showAndClose(document);
    }
}
