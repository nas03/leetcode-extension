/**
 * What Windows reads differently in the suite (BACKLOG INFRA-211). A module of its own, not a spec file, so that `src/test/suite/index.ts`
 * does not load it: a spec file imported by another would have mocha register its suites twice. Read from CI's first run of the suite on
 * `windows-latest` (run 47095637443, VS Code 1.149.0), not on a Windows machine. On macOS and Linux each helper hands back what it is
 * given, or does what the spec did before it.
 */
import { rm } from 'fs/promises';
import * as vscode from 'vscode';

/**
 * `file` as VS Code writes a file's path (`uri.fsPath`, `document.fileName`): on Windows with its drive letter lower-case — `c:\…`, where
 * `path` and `os.tmpdir()` write `C:\…` —, and as given elsewhere. A spec compares a path of its own with one of VS Code's through it.
 */
export function asVSCodeWritesIt(file: string): string {
    return vscode.Uri.file(file).fsPath;
}

/**
 * Removes `folder` and what it holds, tried again for up to 5.5 s while Windows answers `EBUSY` — VS Code still holding a file of it or the
 * folder itself shortly after its editors were closed — and rejecting as `rm` does when it never could: a spec is not green on a removal
 * it did not do. On the first try elsewhere.
 */
export function removeFolder(folder: string): Promise<void> {
    return rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}

/**
 * `text`, written with `\n`, in the line endings of `document`: an untitled document opened from a text with no line break takes the
 * platform's — CRLF on Windows —, and the text an edit inserts takes the document's (CLAUDE.md, Gotchas).
 */
export function inLineEndingsOf(document: vscode.TextDocument, text: string): string {
    return document.eol === vscode.EndOfLine.CRLF ? text.replace(/\n/g, '\r\n') : text;
}
