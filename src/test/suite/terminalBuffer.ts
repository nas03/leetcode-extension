/**
 * BACKLOG P2-70b. The accessible buffer of a terminal — what VS Code shows of a terminal's content to assistive technology —, for the specs of
 * the commands that read the active editor: the two commands of a link (`src/problemLink.ts`) and `LeetCode: Show Hints`
 * (`src/showHints.ts`), in `terminalBuffer.test.ts`.
 *
 * From the version that gave it a command of its own the buffer is the active editor once it is focused [executed 2026-12-03, VS Code
 * 1.149.0; INFRA-19 saw the same on 1.148.0]: `workbench.action.terminal.focusAccessibleBuffer` makes `vscode.window.activeTextEditor` a
 * document of the scheme `accessible-view`, in the language `terminal`, holding what the terminal printed, a blank line left out. On 1.74.0
 * the command does not exist, and with a terminal shown and no file open no editor is active; with a file open `activeTextEditor` still names
 * it, the focus in the terminal (CLAUDE.md, Gotchas), so the `false` below takes the window as the spec files before left it.
 *
 * The buffer stays the active editor once it is focused: after its terminal is disposed, after `workbench.action.closeAllEditors` and with the
 * secondary side bar closed [executed, the same day], and it was the active editor again in the specs after those that had focused it, in four
 * runs of the suite in seven. So the specs that focus it are in the file `src/test/suite/index.ts` lists last: nothing is to run after them,
 * and nothing here releases the buffer or the terminal.
 *
 * The terminal is one the suite makes, through a pseudoterminal of its own: it prints what the spec says and needs no shell, so the same
 * text stands in the buffer on every machine that runs the suite.
 */
import * as vscode from 'vscode';

/** The workbench's command that shows the accessible buffer of the terminal and gives it the focus. Not on 1.74.0. */
const focusAccessibleBuffer = 'workbench.action.terminal.focusAccessibleBuffer';
/** How long the buffer is given to become the active editor, holding what the terminal printed. */
const focusMs = 2000;

function pause(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/** What is active: no editor, or the active editor's address and its language. */
function activeEditor(): string {
    const editor = vscode.window.activeTextEditor;
    return editor === undefined ? 'no editor is active' : `the active editor is ${editor.document.uri.toString()} (${editor.document.languageId})`;
}

/** The lines of `text` that hold something: the buffer leaves a blank line out — a file's blank line between its header and its description stood in no line of it [executed 2026-12-03, VS Code 1.149.0]. */
function filledLines(text: string): string[] {
    return text.split(/\r?\n/).filter((line) => line.trim() !== '');
}

/** Whether the active editor is the accessible buffer of a terminal and it holds `text`, blank lines apart. */
function bufferHolds(text: string): boolean {
    const editor = vscode.window.activeTextEditor;
    return editor !== undefined && editor.document.uri.scheme === 'accessible-view' && filledLines(editor.document.getText()).join('\n') === filledLines(text).join('\n');
}

/**
 * Shows a terminal that printed `text`, and focuses its accessible buffer. Resolves with `true` once the buffer is the active editor and
 * holds `text`, blank lines apart. Resolves with `false` where the workbench has no command to focus the buffer — on 1.74.0 —, there stating
 * that no editor is active with the terminal shown and no file open. A buffer that is not the active editor with the text 2 s later is an
 * error naming what is active then.
 */
export async function focusTerminalBuffer(text: string): Promise<boolean> {
    const writer = new vscode.EventEmitter<string>();
    // Printed as the terminal starts, its lines ended as a terminal's are, with a line break after: the listener is on before `open` runs, and
    // without the line break after the last line printed did not stand in the buffer [executed 2026-12-03, VS Code 1.149.0]
    const terminal = vscode.window.createTerminal({
        name: 'A terminal that printed a problem',
        pty: { onDidWrite: writer.event, open: () => writer.fire(`${text.replace(/\r?\n/g, '\r\n')}\r\n`), close: () => undefined },
    });
    terminal.show(false);
    if (!(await vscode.commands.getCommands()).includes(focusAccessibleBuffer)) {
        // The panel is given time to open: no editor is to become active as it does
        await pause(500);
        if (vscode.window.activeTextEditor !== undefined) {
            throw new Error(`A terminal is shown on a VS Code that cannot focus its accessible buffer, and ${activeEditor()}.`);
        }
        return false;
    }
    // Asked for more than once: a buffer opened before the terminal's text reached it is opened anew, with the text
    for (let waited = 0; waited < focusMs; waited += 250) {
        await vscode.commands.executeCommand(focusAccessibleBuffer);
        await pause(250);
        if (bufferHolds(text)) {
            return true;
        }
    }
    throw new Error(`The terminal's accessible buffer did not become the active editor with the text the terminal printed, within ${focusMs} ms: ${activeEditor()}.`);
}
