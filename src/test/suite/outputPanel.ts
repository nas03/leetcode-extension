/**
 * An Output channel shown, for the specs of BACKLOG P2-42: with the panel focused, VS Code's active editor is the channel's — a document of the scheme
 * `output`, in the language `Log`, among the visible editors with no column —, and it cannot hold the problem: an edit of it resolves `true` and
 * leaves its text as it was [executed 2026-12-04, VS Code 1.74.0 and 1.149.0], as does one of a text editor its document is shown in [executed the same
 * day, 1.74.0]. A module of its own, not a spec file, so that `src/test/suite/index.ts`
 * does not load it: a spec file imported by another would have its suites registered twice (CLAUDE.md, Layout).
 *
 * A spec shows one through `withOutputChannel`, which closes it once the spec's body is done, and leaves it to no file's teardown: what VS Code does with
 * the panel is CLAUDE.md's to read (Gotchas: the bullet on an Output channel shown) — `workbench.action.closeAllEditors` leaves the editor of a channel that
 * lives the active one, and a channel disposed of with the panel open has the Tasks output shown in its place —, so a teardown that closed the editors
 * alone would hand the next spec an Output channel for its active editor.
 */
import * as assert from 'assert';
import * as vscode from 'vscode';

/** What `showOutputChannel` leaves: the channel, and its editor — the active editor of the window until `closeOutputChannel`. */
export interface OutputChannelShown {
    channel: vscode.OutputChannel;
    editor: vscode.TextEditor;
}

/** The editors of Output channels that VS Code shows. */
function outputsShown(): readonly vscode.TextEditor[] {
    return vscode.window.visibleTextEditors.filter((visible) => visible.document.uri.scheme === 'output');
}

function pause(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/** The editor of an Output channel that is VS Code's active one, where one is. */
function outputActive(): vscode.TextEditor | undefined {
    const active = vscode.window.activeTextEditor;
    return active !== undefined && active.document.uri.scheme === 'output' ? active : undefined;
}

/** What VS Code shows now — its active editor and the editors it shows, each by the end of its URI's path —, for an error's message. */
function shownNow(): string {
    const name = (editor: vscode.TextEditor): string => editor.document.uri.path.split('leetcode-problem-fetcher-').pop() ?? editor.document.uri.path;
    const active = vscode.window.activeTextEditor;
    return `${active === undefined ? 'no active editor' : `${name(active)} active`}; shown: ${vscode.window.visibleTextEditors.map(name).join(', ') || 'none'}`;
}

/**
 * Shows an Output channel of the suite's own, with a line in it, until an editor of it is VS Code's active one — the Output panel focused, as a user has
 * it —, and hands that editor over. Whether the channel's own `show()` makes its editor the active one is VS Code's (CLAUDE.md, Gotchas: the bullet on an
 * Output channel shown): in the suite's window, which reads `state.focused` `false`, 1.149.0 did so for every channel shown and 1.74.0 not for every one
 * after the first [executed 2026-12-04, macOS arm64, the suite's runs]. So where no editor of the channel is the active one a second after the showing, its
 * document is shown as a text editor through `vscode.window.showTextDocument` — what an extension gets from `showTextDocument(channel.uri)` —, which makes
 * an editor of the channel the active one by the API [executed the same day, both versions, that way forced for three of the suite's specs, before the
 * fourth was written]; that editor is handed over then. An error names what VS Code showed where neither makes one, and what VS Code said where it refused
 * the showing as a text editor; on every path that hands no editor over the channel is closed first, and the first error is the one thrown.
 */
async function showOutputChannel(): Promise<OutputChannelShown> {
    const channel = vscode.window.createOutputChannel('P2-42 probe');
    try {
        return await activeEditorOf(channel);
    } catch (error) {
        // No editor is handed over: the channel is closed here, whatever the closing does — the error of the showing is the one thrown
        await closePanelFirst(channel).catch((closing: unknown) => console.log(`[OUTPUT PANEL] the channel was not closed after that: ${described(closing)}`));
        throw error;
    }
}

/** The channel's editor as VS Code's active one, by the two ways `showOutputChannel`'s comment names. */
async function activeEditorOf(channel: vscode.OutputChannel): Promise<OutputChannelShown> {
    channel.appendLine('output line 1');
    const seen: string[] = [];
    const note = (): void => {
        const now = shownNow();
        if (seen[seen.length - 1] !== now) {
            seen.push(now);
        }
    };
    await channel.show();
    // A second for the panel to show the channel and make its editor the active one
    for (let i = 0; i < 20 && (outputsShown().length === 0 || outputActive() === undefined); i++) {
        await pause(50);
        note();
    }
    let editor = outputActive();
    if (editor === undefined) {
        const shown = outputsShown()[0];
        if (shown === undefined) {
            throw new Error(`the Output panel's editor was not shown; VS Code showed: ${seen.join(' / ')}`);
        }
        await vscode.window.showTextDocument(shown.document.uri, { viewColumn: vscode.ViewColumn.One, preview: false });
        for (let i = 0; i < 40 && outputActive() === undefined; i++) {
            await pause(50);
            note();
        }
        editor = outputActive();
    }
    if (editor === undefined) {
        throw new Error(`no editor of the Output channel became the active editor; VS Code showed: ${seen.join(' / ')}`);
    }
    return { channel, editor };
}

/**
 * Closes the Output panel, disposes of `channel` and closes every editor — the text editor `showOutputChannel` may have opened among them: the specs that
 * show a channel open none other —, in that order, for a channel disposed of while the panel is open has the Tasks output shown in its place, as the active
 * editor [executed 2026-12-04, VS Code 1.74.0 and 1.149.0; CLAUDE.md, Gotchas]. The channel is disposed and the editors closed where VS Code refuses to
 * close the panel — not seen in any run —, and the refusal is thrown then.
 */
async function closePanelFirst(channel: vscode.OutputChannel): Promise<void> {
    try {
        await vscode.commands.executeCommand('workbench.action.closePanel');
    } finally {
        channel.dispose();
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    }
}

/**
 * Closes what `showOutputChannel` left, and fails where an Output channel is shown still — naming what VS Code shows, that a leftover of an earlier spec
 * is told from this spec's channel —: the next spec would read it as the active editor.
 */
async function closeOutputChannel(shown: OutputChannelShown): Promise<void> {
    await closePanelFirst(shown.channel);
    // What follows a disposal came within 300 ms where it came [executed 2026-12-04, both versions]: nothing is read before then
    await pause(400);
    assert.deepStrictEqual(outputsShown().map((visible) => visible.document.uri.toString()), [], `no Output channel is shown any more; VS Code shows: ${shownNow()}`);
}

/** An error's message, whatever it is: for a line of the run. */
function described(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/**
 * `showOutputChannel`, then `body` with what it showed — the channel's editor, the active editor of the window —, then `closeOutputChannel`: the way a
 * spec shows a channel. Where the body fails, its error is the spec's, even where the closing fails too — an Output channel shown still is then said on a
 * line of the run, not thrown over it —, for the body's is what the spec is about; where the body passes, the closing's error is the spec's.
 */
export async function withOutputChannel<T>(body: (shown: OutputChannelShown) => Promise<T>): Promise<T> {
    const shown = await showOutputChannel();
    let result: T;
    try {
        result = await body(shown);
    } catch (error) {
        await closeOutputChannel(shown).catch((closing: unknown) => console.log(`[OUTPUT PANEL] the spec failed, and the closing of its channel failed too: ${described(closing)}`));
        throw error;
    }
    await closeOutputChannel(shown);
    return result;
}
