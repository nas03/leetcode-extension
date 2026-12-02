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
 * in two loops was taken — what in the loop brings the hazard on is not read.] A document given up is left as it is: nothing in the
 * extension API closes an untitled document that no editor shows. Untitled documents left open and never shown got a tab within 1.5 s
 * where a diff editor was open, and what starts the tab is not known (BACKLOG P2-199); whether the one left here gets one, and in which
 * group, is not measured (BACKLOG P2-304). Not looked for: what in VS Code closes the new document.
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
 * Opens an untitled document in `language` with `content`, and shows nothing; resolves with it once its opening has settled and it is as
 * asked (the module's comment). Opens again — twice at most — while VS Code gave another, and rejects naming it after the third.
 */
export async function openUntitled(language: string, content: string): Promise<vscode.TextDocument> {
    for (let attempt = 1; ; attempt++) {
        const document = await vscode.workspace.openTextDocument({ language, content });
        await new Promise<void>((resolve) => setTimeout(resolve, settleMs));
        if (isAsAsked(document, language, content)) {
            return document;
        }
        if (attempt === attempts) {
            throw new Error(`VS Code gave another untitled document than the one asked for, ${attempts} times in a row: ${whatBecame(document, language)}.`);
        }
    }
}
