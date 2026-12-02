import { readFileSync } from 'fs';
import { resolve } from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { focusTerminalBuffer } from '../suite/terminalBuffer';

// The suite's terminal and its accessible buffer (`src/test/suite/terminalBuffer.ts`) with `vscode` mocked (BACKLOG P2-70b). What VS Code does
// with a terminal the suite makes and with the workbench's commands is its own: that the buffer becomes the active editor, and stays so, is
// the suite's runs' to say. Here that is the spec's to set — which commands the workbench has, and what becomes the active editor as the
// buffer is asked for —, and the clock is faked, so the waits are read against their length.

const focusAccessibleBuffer = 'workbench.action.terminal.focusAccessibleBuffer';
/** How long the helper gives the buffer to become the active editor. */
const focusMs = 2000;

/** A document as the mocked `vscode` hands one over: its scheme, its address, its language and its text. */
interface FakeDocument {
    scheme: string;
    uri: string;
    language: string;
    text: string;
}

/** VS Code's state, as the mocked module reads it: what a spec sets, and what the helper asked of it. */
const state = vi.hoisted(() => ({
    /** The commands the workbench has. */
    commands: [] as string[],
    /** The active editor; nothing when none is. */
    active: undefined as FakeDocument | undefined,
    /** What becomes the active editor each time the buffer is asked for; nothing when it does not become one. */
    buffer: undefined as FakeDocument | undefined,
    /** What the helper's terminal printed. */
    printed: [] as string[],
    /** In order: each command the helper ran. */
    asked: [] as string[],
    made: 0,
    /** What each showing of the terminal was asked for: `preserveFocus`. */
    shown: [] as (boolean | undefined)[],
}));

/** An editor of the mocked `vscode` over `document`. */
function editorOf(document: FakeDocument): { document: { uri: { scheme: string; toString(): string }; languageId: string; getText(): string } } {
    return { document: { uri: { scheme: document.scheme, toString: () => document.uri }, languageId: document.language, getText: () => document.text } };
}

vi.mock('vscode', () => ({
    // An emitter as VS Code's is: `event` a property, for the helper hands it on as a value and VS Code calls it on another `this`
    EventEmitter: class {
        listeners: ((text: string) => void)[] = [];
        event = (listener: (text: string) => void): void => { this.listeners.push(listener); };
        fire(text: string): void { this.listeners.forEach((listener) => { listener(text); }); }
    },
    window: {
        get activeTextEditor() {
            return state.active === undefined ? undefined : editorOf(state.active);
        },
        createTerminal(options: { pty: { onDidWrite(listener: (text: string) => void): void; open(): void } }) {
            state.made += 1;
            // The terminal starts as it is shown, as the pseudoterminal's `open` says
            return {
                show(preserveFocus?: boolean): void {
                    state.shown.push(preserveFocus);
                    options.pty.onDidWrite((text: string) => { state.printed.push(text); });
                    options.pty.open();
                },
            };
        },
    },
    commands: {
        getCommands(): Promise<string[]> {
            return Promise.resolve(state.commands);
        },
        executeCommand(id: string): Promise<void> {
            state.asked.push(id);
            if (id === focusAccessibleBuffer && state.buffer !== undefined) {
                state.active = state.buffer;
            }
            return Promise.resolve();
        },
    },
}));

/** Pascal's Triangle's file, as the helper hands it to the terminal: its lines with LF, and a blank line between its header and its description. */
const text = 'r"""\nPascal\'s Triangle\nLeetCode 118 - Difficulty: Easy\nURL: https://leetcode.com/problems/pascals-triangle/\n\nGiven an integer numRows, return the first numRows of Pascal\'s triangle.\n"""';
/** The buffer holding it. */
const buffer: FakeDocument = { scheme: 'accessible-view', uri: 'accessible-view:accessible-view-terminal', language: 'terminal', text };
/** What the helper hands the terminal: the text with its lines ended as a terminal's are, and a line break after. */
const printed = `${text.replace(/\n/g, '\r\n')}\r\n`;

/** What came of a call of the helper: whether it settled, with what or by rejecting with what. */
interface Outcome {
    settled: boolean;
    answered?: boolean;
    rejected?: string;
}

function track(run: Promise<boolean>): Outcome {
    const outcome: Outcome = { settled: false };
    run.then(
        (answered) => { outcome.settled = true; outcome.answered = answered; },
        (error: Error) => { outcome.settled = true; outcome.rejected = error.message; },
    );
    return outcome;
}

/** Calls the helper for `text`, and states what the terminal did before anything was waited for: made once, shown once with the focus taken, printing `printed`. */
function called(): Outcome {
    const outcome = track(focusTerminalBuffer(text));
    expect([state.made, state.shown]).toEqual([1, [false]]);
    expect(state.printed).toEqual([printed]);
    return outcome;
}

describe("the suite's terminal and its accessible buffer (vscode mocked)", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        state.commands = [];
        state.active = undefined;
        state.buffer = undefined;
        state.printed = [];
        state.asked = [];
        state.made = 0;
        state.shown = [];
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    // The terminal starts as it is shown and prints at once; the buffer is asked for, and read 250 ms later
    it("shows a terminal that prints the text as it starts, its lines ended as a terminal's are, and resolves true once the buffer is the active editor holding the text", async () => {
        state.commands = [focusAccessibleBuffer];
        state.buffer = buffer;
        const outcome = called();

        await vi.advanceTimersByTimeAsync(0);
        expect([outcome, state.asked]).toEqual([{ settled: false }, [focusAccessibleBuffer]]);
        await vi.advanceTimersByTimeAsync(249);
        expect(outcome).toEqual({ settled: false });
        await vi.advanceTimersByTimeAsync(1);
        expect(outcome).toEqual({ settled: true, answered: true });
    });

    // A buffer opened before the terminal's text reached it holds nothing yet
    it('a buffer that is the active editor without the text yet is asked for anew, until it holds the text', async () => {
        state.commands = [focusAccessibleBuffer];
        const empty: FakeDocument = { ...buffer, text: '' };
        state.buffer = empty;
        const outcome = called();
        // Read without the text at 250 ms, and asked for again at once
        await vi.advanceTimersByTimeAsync(250);
        expect([outcome, state.asked]).toEqual([{ settled: false }, [focusAccessibleBuffer, focusAccessibleBuffer]]);
        // The text has reached the terminal: the buffer that is active holds it now
        empty.text = text;
        await vi.advanceTimersByTimeAsync(250);
        expect([outcome, state.asked]).toEqual([{ settled: true, answered: true }, [focusAccessibleBuffer, focusAccessibleBuffer]]);
    });

    // The buffer of a terminal leaves a blank line out (the helper's comment): the text without its blank line is the text
    it('a buffer holding the text without its blank lines holds it', async () => {
        state.commands = [focusAccessibleBuffer];
        state.buffer = { ...buffer, text: text.replace('\n\n', '\n') };
        expect(state.buffer.text).not.toBe(text);
        const outcome = called();
        await vi.advanceTimersByTimeAsync(250);
        expect([outcome, state.asked]).toEqual([{ settled: true, answered: true }, [focusAccessibleBuffer]]);
    });

    // Another editor — a document of another scheme, or one holding other text — is not the buffer with the text
    for (const [whatIsActive, caseName] of [
        [{ scheme: 'untitled', uri: 'untitled:Unit-1', language: 'python', text }, 'another document is the active editor'],
        [{ ...buffer, text: 'x = 1\n' }, 'the buffer holds other text'],
    ] as const) {
        it(`asks for the buffer every 250 ms and, 2 s later, rejects naming what is active: ${caseName}`, async () => {
            state.commands = [focusAccessibleBuffer];
            state.buffer = whatIsActive;
            const outcome = called();

            await vi.advanceTimersByTimeAsync(focusMs - 1);
            expect([outcome, state.asked]).toEqual([{ settled: false }, Array(focusMs / 250).fill(focusAccessibleBuffer)]);
            await vi.advanceTimersByTimeAsync(1);
            expect(outcome).toEqual({
                settled: true,
                rejected: `The terminal's accessible buffer did not become the active editor with the text the terminal printed, within ${focusMs} ms: the active editor is ${whatIsActive.uri} (${whatIsActive.language}).`,
            });
        });
    }

    // On 1.74.0 the command does not exist: the panel is given 500 ms to open, and no editor is to become active as it does
    it('where the workbench has no command to focus the buffer, it resolves false 500 ms later: no command is run, and no editor is active', async () => {
        const outcome = called();
        await vi.advanceTimersByTimeAsync(499);
        expect([outcome, state.asked]).toEqual([{ settled: false }, []]);
        await vi.advanceTimersByTimeAsync(1);
        expect(outcome).toEqual({ settled: true, answered: false });
    });

    it('there, an editor active with the terminal shown is an error naming it', async () => {
        state.active = { scheme: 'untitled', uri: 'untitled:Unit-1', language: 'python', text: 'x = 1\n' };
        const outcome = called();
        await vi.advanceTimersByTimeAsync(500);
        expect(outcome).toEqual({
            settled: true,
            rejected: 'A terminal is shown on a VS Code that cannot focus its accessible buffer, and the active editor is untitled:Unit-1 (python).',
        });
    });
});

// The specs that focus the buffer are in the last file the suite lists, and are to stay there: the buffer stays the active editor, and a spec after
// it reads it as its own active editor (BACKLOG P2-70b)
describe("the spec file of the terminal's accessible buffer", () => {
    it('is the last file src/test/suite/index.ts lists', () => {
        const index = readFileSync(resolve(__dirname, '../suite/index.ts'), 'utf8');
        const listed = [...index.matchAll(/^ {4}mocha\.addFile\(path\.resolve\(__dirname, '([^']+)'\)\);$/gm)].map((match) => match[1]);
        expect(listed.length).toBeGreaterThan(1);
        expect(listed[listed.length - 1]).toBe('terminalBuffer.test.js');
        // And nothing is listed below it, however spelled: no command of the listing follows the line that names the file
        expect(index.slice(index.lastIndexOf("'terminalBuffer.test.js'"))).not.toContain('addFile(');
    });
});
