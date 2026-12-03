import { readFileSync } from 'fs';
import { resolve } from 'path';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { openUntitled, showAndClose } from '../suite/untitled';

// `openUntitled` — the suite's `openDocument` helpers' way of opening an untitled document (`src/test/suite/untitled.ts`) — with `vscode`
// mocked (BACKLOG P2-201a). What VS Code does with a document opened right after one was closed is its own (CLAUDE.md, Gotchas): on 1.74.0,
// in about one open of 3000, the document asked for is closed as it comes to life and an empty one opens in its place a few milliseconds
// later; which of the two `openTextDocument` resolves with is not read. Here that is the spec's to set — what it resolves with, and what
// becomes of it while the opening settles —, and the clock is faked, so the settling is read against its length. Not held here: that VS
// Code does it at all — the suite's runs say that (BACKLOG P2-201a's record).

/** VS Code's state, as the mocked module reads it: what a spec sets, and what the helper asked of it. */
const state = vi.hoisted(() => ({
    /** `vscode.workspace.textDocuments`. */
    documents: [] as FakeDocument[],
    /** In order, what each call of `vscode.workspace.openTextDocument` resolves with: a document, or nothing, for a new one in the language and with the content asked for. */
    handed: [] as (FakeDocument | undefined)[],
    /** In order, what becomes of each document as its opening settles: run by a timer set before the helper's own. */
    settles: [] as ((document: FakeDocument) => void)[],
    /** Each call of `vscode.workspace.openTextDocument`: what it was asked for. */
    opened: [] as { language?: string; content?: string }[],
    /** Each call of `vscode.window.showTextDocument`: the document and the options. */
    shown: [] as { document: FakeDocument; options: unknown }[],
    /** In order, the command of each call of `vscode.commands.executeCommand`. */
    commands: [] as string[],
    /** In order, what the helper asked of VS Code: `open` for each opening, and for a document it gave up `show` then `close`. */
    asked: [] as string[],
    /** Whether `vscode.window.showTextDocument` rejects, as VS Code does when another editor opens in the meantime. */
    showRefused: false,
    /** Whether `vscode.commands.executeCommand` rejects. */
    commandRefused: false,
    /** While set: a show answers only once it resolves — the helper is held at the show. */
    shownOnlyAfter: undefined as Promise<void> | undefined,
    /** The document `vscode.window.activeTextEditor` names; none while unset. A show makes its document the active one, as VS Code does at once. */
    active: undefined as FakeDocument | undefined,
    /** Whether a show leaves the active editor as it was — another editor's being the active one after the show. */
    anotherStaysActive: false,
    /** While set: a close answers only once it resolves — the helper is held at the close. */
    closedOnlyAfter: undefined as Promise<void> | undefined,
}));

vi.mock('vscode', () => ({
    workspace: {
        get textDocuments() {
            return state.documents;
        },
        openTextDocument(options: { language?: string; content?: string }) {
            state.opened.push(options);
            state.asked.push('open');
            const handed = state.handed.shift();
            const document = handed === undefined ? new FakeDocument(String(options.content), String(options.language)) : handed;
            state.documents.push(document);
            const settles = state.settles.shift();
            if (settles !== undefined) {
                setTimeout(() => settles(document), 0);
            }
            return Promise.resolve(document);
        },
    },
    window: {
        get activeTextEditor() {
            return state.active === undefined ? undefined : { document: state.active };
        },
        showTextDocument(document: FakeDocument, options: unknown) {
            state.shown.push({ document, options });
            state.asked.push('show');
            if (state.showRefused) {
                return Promise.reject(new Error('Could NOT open editor because another editor opened in the meantime.'));
            }
            if (!state.anotherStaysActive) {
                state.active = document;
            }
            return state.shownOnlyAfter === undefined ? Promise.resolve(undefined) : state.shownOnlyAfter;
        },
    },
    commands: {
        executeCommand(command: string) {
            state.commands.push(command);
            state.asked.push('close');
            if (state.commandRefused) {
                return Promise.reject(new Error('command not found'));
            }
            // The editor closed is the active one's, the document just shown: it reads closed from here on, keeping its text, as a document
            // shown and closed alone is gone on VS Code — with text on both versions, an empty one on 1.74.0. Left among the documents, so
            // that `isClosed` alone is what tells it
            if (state.active !== undefined) {
                state.active.isClosed = true;
            }
            return state.closedOnlyAfter === undefined ? Promise.resolve(undefined) : state.closedOnlyAfter;
        },
    },
}));

let made = 0;

/** What the helper said on `console.log` in a spec: the line of a run it leaves where it could not close an editor. */
let said: MockInstance<typeof console.log>;

/** A document as the helper reads it: its text in its language. A closed one keeps its text, as on VS Code 1.74.0 (CLAUDE.md, Gotchas). */
class FakeDocument {
    readonly uri: { toString(): string };
    readonly languageId: string;
    isClosed = false;
    text: string;

    constructor(text: string, languageId: string) {
        made += 1;
        // Its own number, read the same at every call: the counter's value would be the last document made
        const number = made;
        this.text = text;
        this.languageId = languageId;
        this.uri = { toString: () => `untitled:Unit-${number}` };
    }

    getText(): string {
        return this.text;
    }
}

/** How long the helper gives an opening to settle before it reads the document back. */
const settleMs = 2;

/** What came of a call of the helper. */
interface Outcome {
    /** The ms from the call at which it settled. */
    settledAt?: number;
    /** The document it resolved with. */
    document?: FakeDocument;
    /** The message it rejected with. */
    rejected?: string;
}

/** Calls the helper for `content` in `language`, and leaves reading its outcome to the spec as the faked clock runs. */
function start(content = 'x = 1\n', language = 'python'): Outcome {
    const outcome: Outcome = {};
    const start = Date.now();
    openUntitled(language, content).then(
        (document) => { outcome.settledAt = Date.now() - start; outcome.document = document as unknown as FakeDocument; },
        (error: Error) => { outcome.settledAt = Date.now() - start; outcome.rejected = error.message; },
    );
    return outcome;
}

describe('openUntitled, the suite\'s way of opening an untitled document (vscode mocked)', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        made = 0;
        state.documents = [];
        state.handed = [];
        state.settles = [];
        state.opened = [];
        state.shown = [];
        state.commands = [];
        state.asked = [];
        state.showRefused = false;
        state.commandRefused = false;
        state.shownOnlyAfter = undefined;
        state.active = undefined;
        state.anotherStaysActive = false;
        state.closedOnlyAfter = undefined;
        // The line the helper says where it could not close an editor: heard by the spec, printed by no run
        said = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    // BACKLOG P2-304. What the helper asks of VS Code for each document it gives up that is open: the document shown — pinned, so that it
    // takes no preview tab's place, and with the focus left where it is —, and that editor closed. What becomes of a document whose editor
    // VS Code closed is read on VS Code by the suite (`src/test/suite/extension.test.ts`), not here
    const shownAs = { preview: false, preserveFocus: true };
    const closesEditorWith = 'workbench.action.closeActiveEditor';
    const editorsOf = (...documents: FakeDocument[]): unknown => documents.map((document) => ({ document, options: shownAs }));

    /** Lets what the helper asked of VS Code answer: what follows the last timer of the faked clock runs on microtasks, which the clock's run does not wait for. */
    async function flush(): Promise<void> {
        for (let hop = 0; hop < 20; hop++) {
            await Promise.resolve();
        }
    }

    /** Runs the faked clock by `ms`, then what followed its last timer. */
    async function run(ms: number): Promise<void> {
        await vi.advanceTimersByTimeAsync(ms);
        await flush();
    }

    // The document asked for, as VS Code hands it over when nothing is the matter
    it('opens it in the language and with the content given, shows nothing, and resolves with it once its opening has settled', async () => {
        const outcome = start();
        // A millisecond short of the settling: the document is open, and the helper holds it still
        await vi.advanceTimersByTimeAsync(settleMs - 1);
        expect(state.opened).toEqual([{ language: 'python', content: 'x = 1\n' }]);
        expect(outcome).toEqual({});

        await vi.advanceTimersByTimeAsync(1);

        expect(outcome).toEqual({ settledAt: settleMs, document: state.documents[0] });
        expect(state.documents.map((document) => document.text)).toEqual(['x = 1\n']);
        expect(state.shown).toEqual([]);
        expect(state.commands).toEqual([]);
        expect(vi.getTimerCount()).toBe(0);
    });

    // What it opens: the language given is the document's too
    it('opens it in the language given', async () => {
        const outcome = start('class A {}\n', 'java');

        await vi.advanceTimersByTimeAsync(settleMs);

        expect(state.opened).toEqual([{ language: 'java', content: 'class A {}\n' }]);
        expect(outcome.settledAt).toBe(settleMs);
    });

    // BACKLOG P2-201a. On VS Code 1.74.0 an empty document can open in place of the one asked for (the module's comment): the call
    // resolves with the second, empty
    it('a document handed over empty is given up: it opens again, and resolves with the second', async () => {
        const empty = new FakeDocument('', 'python');
        state.handed = [empty];
        const outcome = start();
        // The first read back, as the first opening settles: empty, so another is asked for
        await vi.advanceTimersByTimeAsync(settleMs);
        expect(outcome).toEqual({});
        expect(state.opened).toHaveLength(2);

        await run(settleMs);

        expect(outcome).toEqual({ settledAt: 2 * settleMs, document: state.documents[1] });
        // Asked twice, each time for the same thing. The empty one's editor is closed (BACKLOG P2-304): shown as each document given up is, and that editor
        // closed, before the helper resolves. Whether the document is gone then is VS Code's, which the suite's spec reads
        expect(state.opened).toEqual([{ language: 'python', content: 'x = 1\n' }, { language: 'python', content: 'x = 1\n' }]);
        expect(state.documents[1].text).toBe('x = 1\n');
        expect(state.shown).toEqual(editorsOf(empty));
        expect(state.commands).toEqual([closesEditorWith]);
        // After the last opening: no closing of the helper's comes right before an opening of its own
        expect(state.asked).toEqual(['open', 'open', 'show', 'close']);
        expect(said).not.toHaveBeenCalled();
    });

    // BACKLOG P2-342. The language is read back with the text: asked for an empty content — as `acceptance.test.ts` and
    // `defaultMessages.test.ts` ask —, the helper would take any open empty document for the one asked for, VS Code's empty `Untitled-1`
    // among them, which opens in place of one asked for with content and is in `plaintext` (the module's comment). Its text as asked or
    // not, a document in another language than the one asked for is given up
    it('a document handed over in another language, its text as asked, is given up: it opens again, and resolves with the second', async () => {
        const other = new FakeDocument('x = 1\n', 'plaintext');
        state.handed = [other];
        const outcome = start();

        // The first read back, as the first opening settles: another language, so another is asked for
        await vi.advanceTimersByTimeAsync(settleMs);
        expect(outcome).toEqual({});
        expect(state.opened).toHaveLength(2);

        await run(settleMs);

        expect(outcome).toEqual({ settledAt: 2 * settleMs, document: state.documents[1] });
        expect(state.opened).toEqual([{ language: 'python', content: 'x = 1\n' }, { language: 'python', content: 'x = 1\n' }]);
        expect(state.documents.map((document) => document.languageId)).toEqual(['plaintext', 'python']);
        // Open still, so its editor is closed; what it says of itself is not read before that
        expect(state.shown).toEqual(editorsOf(other));
        expect(state.commands).toEqual([closesEditorWith]);
    });

    // The item's own case: an empty content asked for, an empty document handed over in another language — as VS Code's empty `Untitled-1`
    // is where it opens in place of the one asked for (the module's comment; the hazard was not seen at an opening with an empty content)
    it('asked for an empty document and handed an empty one in another language, it opens again, and resolves with the second', async () => {
        const empty = new FakeDocument('', 'plaintext');
        state.handed = [empty];
        const outcome = start('');

        await run(2 * settleMs);

        expect(outcome).toEqual({ settledAt: 2 * settleMs, document: state.documents[1] });
        expect(outcome.document?.languageId).toBe('python');
        expect(outcome.document?.text).toBe('');
        // Asked twice, each time for the same thing. The one in the other language is open still, so its editor is closed
        expect(state.opened).toEqual([{ language: 'python', content: '' }, { language: 'python', content: '' }]);
        expect(state.shown).toEqual(editorsOf(empty));
        expect(state.commands).toEqual([closesEditorWith]);
    });

    // And an empty one in the language asked for is as asked: nothing is opened again
    it('asked for an empty document, it resolves with the empty one VS Code hands it, in the language asked for', async () => {
        const outcome = start('');

        await vi.advanceTimersByTimeAsync(settleMs);

        expect(outcome).toEqual({ settledAt: settleMs, document: state.documents[0] });
        expect(outcome.document?.languageId).toBe('python');
        expect(state.opened).toEqual([{ language: 'python', content: '' }]);
    });

    // The other way seen: the call resolves with the document asked for, which is closed under it 0.1 to 0.3 ms later — seen in the loop of
    // P2-187 on 1.74.0. Its text is as asked still, for a closed document keeps it there (CLAUDE.md, Gotchas): closed is what tells it, and
    // here it alone — the document is left among the documents, so that the row fails on `isClosed` by itself — as each of the helper's
    // readings, closed, gone and changed, fails a row of its own. The two more: what else a document can be and not be as asked
    const notAsAsked: readonly [string, (document: FakeDocument) => void, boolean][] = [
        ['closed under the helper as its opening settles', (document) => {
            document.isClosed = true;
        }, false],
        ['gone from the documents as its opening settles, though not closed', (document) => {
            state.documents = state.documents.filter((other) => other !== document);
        }, false],
        ['changed as its opening settles', (document) => {
            document.text = 'x = 2\n';
        }, true],
    ];
    for (const [caseName, becomes, open] of notAsAsked) {
        it(`a document ${caseName} is given up: it opens again, resolves with the second, and closes the first's editor where it is open`, async () => {
            state.settles = [becomes];
            const outcome = start();

            await run(2 * settleMs);

            expect(outcome).toEqual({ settledAt: 2 * settleMs, document: state.documents[state.documents.length - 1] });
            expect(outcome.document?.text).toBe('x = 1\n');
            expect(state.opened).toEqual([{ language: 'python', content: 'x = 1\n' }, { language: 'python', content: 'x = 1\n' }]);
            // One open still has its editor closed (BACKLOG P2-304); one closed, or gone, has none to close
            expect(state.shown).toEqual(open ? editorsOf(state.documents[0]) : []);
            expect(state.commands).toEqual(open ? [closesEditorWith] : []);
        });
    }

    // Twice at most: a third document that is not as asked is reported, by what became of it — a spec that meets it fails as this, and not
    // on a document that is empty
    /** The documents a row closed as their opening settled and left among the documents: the helper has no editor of theirs to close. */
    const closedAndLeft = new Set<FakeDocument>();
    const thirdTime: readonly [string, () => void, string][] = [
        ['empty', () => {
            state.handed = [new FakeDocument('', 'python'), new FakeDocument('', 'python'), new FakeDocument('', 'python')];
        }, 'empty (untitled:Unit-3)'],
        ['closed as it opened', () => {
            const close = (document: FakeDocument): void => {
                document.isClosed = true;
                state.documents = state.documents.filter((other) => other !== document);
            };
            state.settles = [close, close, close];
        }, 'closed as it opened'],
        ['gone from the open documents', () => {
            const gone = (document: FakeDocument): void => {
                state.documents = state.documents.filter((other) => other !== document);
            };
            state.settles = [gone, gone, gone];
        }, 'gone from the open documents'],
        // BACKLOG P2-407. The hazard's second way: closed under the helper, its text as asked, and left among the documents — so that
        // `isClosed` alone names it, as the row of one such document above reads it given up
        ['closed as it opened and left among the documents', () => {
            const closeAlone = (document: FakeDocument): void => {
                document.isClosed = true;
                closedAndLeft.add(document);
            };
            state.settles = [closeAlone, closeAlone, closeAlone];
        }, 'closed as it opened'],
        ['in another language, its text as asked', () => {
            state.handed = [new FakeDocument('x = 1\n', 'plaintext'), new FakeDocument('x = 1\n', 'plaintext'), new FakeDocument('x = 1\n', 'plaintext')];
        }, 'in plaintext, not python (untitled:Unit-3)'],
        // Closed and gone are told first, whatever the language
        ['closed as it opened, in another language', () => {
            const close = (document: FakeDocument): void => {
                document.isClosed = true;
                state.documents = state.documents.filter((other) => other !== document);
            };
            state.handed = [new FakeDocument('', 'plaintext'), new FakeDocument('', 'plaintext'), new FakeDocument('', 'plaintext')];
            state.settles = [close, close, close];
        }, 'closed as it opened'],
        ['gone from the open documents, in another language', () => {
            const gone = (document: FakeDocument): void => {
                state.documents = state.documents.filter((other) => other !== document);
            };
            state.handed = [new FakeDocument('', 'plaintext'), new FakeDocument('', 'plaintext'), new FakeDocument('', 'plaintext')];
            state.settles = [gone, gone, gone];
        }, 'gone from the open documents'],
    ];
    for (const [caseName, arrange, became] of thirdTime) {
        it(`opens again twice at most: handed a third document that is ${caseName}, it rejects, naming it`, async () => {
            closedAndLeft.clear();
            arrange();
            const outcome = start();
            await vi.advanceTimersByTimeAsync(2 * settleMs);
            expect(outcome).toEqual({});
            expect(state.opened).toHaveLength(3);

            await run(settleMs);

            expect(outcome).toEqual({
                settledAt: 3 * settleMs,
                rejected: `VS Code gave another untitled document than the one asked for, 3 times in a row: ${became}.`,
            });
            // Before it rejects, the editor of each document given up that is open is closed (BACKLOG P2-304): one closed, or gone, has none.
            // The third is named as VS Code gave it: read before the editors are closed — after, it reads closed too, and would be named so
            const open = state.documents.filter((document) => !closedAndLeft.has(document));
            expect(state.shown).toHaveLength(open.length);
            expect(state.shown.every((asked) => open.includes(asked.document))).toBe(true);
            expect(state.shown.map((asked) => asked.options)).toEqual(open.map(() => shownAs));
            expect(state.commands).toEqual(open.map(() => closesEditorWith));
        });
    }

    // BACKLOG P2-342. The third in another language is named by its language first: asked for an empty content, "empty" would name what
    // was asked for
    it.each(['plaintext', 'python'])('opens again twice at most: asked for an empty document in Java and handed a third in %s, it rejects, naming its language', async (handed) => {
        state.handed = [new FakeDocument('', handed), new FakeDocument('', handed), new FakeDocument('', handed)];
        const outcome = start('', 'java');

        await vi.advanceTimersByTimeAsync(2 * settleMs);
        expect(state.opened).toHaveLength(3);

        await run(settleMs);

        expect(outcome).toEqual({
            settledAt: 3 * settleMs,
            rejected: `VS Code gave another untitled document than the one asked for, 3 times in a row: in ${handed}, not java (untitled:Unit-3).`,
        });
        // The three are open still: each has its editor closed before the helper rejects
        expect(state.shown.map((asked) => asked.options)).toEqual([shownAs, shownAs, shownAs]);
        expect(state.commands).toEqual([closesEditorWith, closesEditorWith, closesEditorWith]);
        // Asked for in Java each time: the language asked for is the helper's argument, in the report as in the reading
        expect(state.opened).toEqual([{ language: 'java', content: '' }, { language: 'java', content: '' }, { language: 'java', content: '' }]);
    });

    // A document is as asked when its lines end as the document's do: what a spec compares is the text VS Code gives back
    const lineEndings: readonly [string, string, string, boolean][] = [
        ['as asked, with LF', 'a\nb\n', 'a\nb\n', true],
        ['as asked, with CRLF', 'a\r\nb\r\n', 'a\r\nb\r\n', true],
        ['with LF, asked for with CRLF', 'a\r\nb\r\n', 'a\nb\n', true],
        ['with CRLF, asked for with LF', 'a\nb\n', 'a\r\nb\r\n', true],
        ['without the line break at its end', 'a\nb\n', 'a\nb', false],
    ];
    for (const [caseName, asked, handed, asAsked] of lineEndings) {
        it(`a document ${caseName} is ${asAsked ? 'as asked' : 'given up'}`, async () => {
            const document = new FakeDocument(handed, 'python');
            state.handed = [document];
            const outcome = start(asked);

            await run(2 * settleMs);

            if (asAsked) {
                expect(outcome).toEqual({ settledAt: settleMs, document });
                expect(state.opened).toHaveLength(1);
                expect(state.asked).toEqual(['open']);
            } else {
                expect(outcome.settledAt).toBe(2 * settleMs);
                expect(outcome.document).not.toBe(document);
                expect(state.opened).toHaveLength(2);
                expect(state.shown).toEqual(editorsOf(document));
                expect(state.commands).toEqual([closesEditorWith]);
            }
        });
    }

    // BACKLOG P2-304. The helper resolves, and rejects, only once each editor is closed: no document given up is left for a later spec
    it('resolves only once the editor of the document it gave up is closed', async () => {
        let shown!: () => void;
        state.shownOnlyAfter = new Promise<void>((resolve) => {
            shown = resolve;
        });
        const empty = new FakeDocument('', 'python');
        state.handed = [empty];
        const outcome = start();

        await run(2 * settleMs);

        // The second opening has settled, and the first is shown: its editor is not asked to close before the show answers
        expect(outcome).toEqual({});
        expect(state.asked).toEqual(['open', 'open', 'show']);

        shown();
        await flush();

        expect(state.asked).toEqual(['open', 'open', 'show', 'close']);
        expect(outcome).toEqual({ settledAt: 2 * settleMs, document: state.documents[1] });
    });

    // A show, or a close, that VS Code refuses is not the spec's failure, and the document asked for is the spec's. A refused show leaves the
    // document as it was, unshown; a refused close leaves it shown, and the active editor — what the fake then names. The line is said, so
    // that a red run can name it, and not thrown
    const saidLine = '[UNTITLED] the editor of a document openUntitled gave up could not be closed (untitled:Unit-1): ';
    it.each([
        { name: 'a show VS Code refuses', refused: 'showRefused', asked: ['show'], saidOf: 'Error: Could NOT open editor because another editor opened in the meantime.', left: 'unshown' },
        { name: 'a close VS Code refuses', refused: 'commandRefused', asked: ['show', 'close'], saidOf: 'Error: command not found', left: 'shown, the active editor' },
    ] as const)('$name: no editor is asked to close that is not shown, the document $left, a line says so, and the helper resolves with the document all the same', async ({ refused, asked, saidOf, left }) => {
        state[refused] = true;
        const empty = new FakeDocument('', 'python');
        state.handed = [empty];
        const outcome = start();

        await run(2 * settleMs);

        expect(outcome).toEqual({ settledAt: 2 * settleMs, document: state.documents[1] });
        expect(state.asked).toEqual(['open', 'open', ...asked]);
        expect(state.active).toBe(left === 'unshown' ? undefined : empty);
        expect(said).toHaveBeenCalledTimes(1);
        expect(said).toHaveBeenCalledWith(saidLine + saidOf);
    });

    // Another editor the active one after the show: the command would close that one, so it is not asked — the line says so instead
    it('another editor the active one after the show: no editor is asked to close, a line says so, and the helper resolves with the document all the same', async () => {
        state.anotherStaysActive = true;
        const empty = new FakeDocument('', 'python');
        state.handed = [empty];
        const outcome = start();

        await run(2 * settleMs);

        expect(outcome).toEqual({ settledAt: 2 * settleMs, document: state.documents[1] });
        expect(state.shown).toEqual(editorsOf(empty));
        expect(state.asked).toEqual(['open', 'open', 'show']);
        expect(said).toHaveBeenCalledTimes(1);
        expect(said).toHaveBeenCalledWith(`${saidLine}Error: another editor is the active one after the show`);
    });

    // The close awaited too: a spec that reads the active editor as the helper resolves would else find the document shown and active
    it('the close asked, it resolves only once the close has answered', async () => {
        let closed!: () => void;
        state.closedOnlyAfter = new Promise<void>((resolve) => {
            closed = resolve;
        });
        const empty = new FakeDocument('', 'python');
        state.handed = [empty];
        const outcome = start();

        await run(2 * settleMs);

        // Shown, and the close asked: the helper holds until it answers
        expect(outcome).toEqual({});
        expect(state.asked).toEqual(['open', 'open', 'show', 'close']);

        closed();
        await flush();

        expect(outcome).toEqual({ settledAt: 2 * settleMs, document: state.documents[1] });
    });

    it('rejects only once each close has answered, the editors closed in the order the documents were given up', async () => {
        let closed!: () => void;
        state.closedOnlyAfter = new Promise<void>((resolve) => {
            closed = resolve;
        });
        const handed = [new FakeDocument('', 'python'), new FakeDocument('', 'python'), new FakeDocument('', 'python')];
        state.handed = [...handed];
        const outcome = start();

        await run(3 * settleMs);

        // The first of the three is shown and its close asked: the helper holds there, before it rejects
        expect(outcome).toEqual({});
        expect(state.asked).toEqual(['open', 'open', 'open', 'show', 'close']);
        expect(state.shown.map((asked) => asked.document)).toEqual([handed[0]]);

        closed();
        await flush();

        expect(outcome.rejected).toBe('VS Code gave another untitled document than the one asked for, 3 times in a row: empty (untitled:Unit-3).');
        expect(state.asked).toEqual(['open', 'open', 'open', 'show', 'close', 'show', 'close', 'show', 'close']);
        expect(state.shown.map((asked) => asked.document)).toEqual(handed);
    });

    // `showAndClose` alone. A document closed, or gone from the open documents, has no editor to close — and a closed one shown would open an
    // empty document in its name (CLAUDE.md, Gotchas); one open is shown as the helper shows what it gave up, and its editor closed
    it.each(['closed', 'gone from the documents', 'open'])('a document %s', async (became) => {
        const document = new FakeDocument('x = 2\n', 'python');
        state.documents = became === 'gone from the documents' ? [] : [document];
        document.isClosed = became === 'closed';

        await showAndClose(document as unknown as Parameters<typeof showAndClose>[0]);

        expect(state.asked).toEqual(became === 'open' ? ['show', 'close'] : []);
        expect(state.shown).toEqual(became === 'open' ? editorsOf(document) : []);
        expect(state.commands).toEqual(became === 'open' ? [closesEditorWith] : []);
    });
});

// The suite's helpers named `openDocument` open through `openUntitled` (BACKLOG P2-201a): read from their sources, as text — the call
// and not its arguments, which `src/test/unit/suiteUntitled.test.ts` holds, with every opening of the suite's spec files read as
// TypeScript (BACKLOG P2-201b, P2-201c). A helper renamed, or its line changed, is red: nothing is found then
describe('the suite\'s helpers that open an untitled document', () => {
    // __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
    const suite = resolve(__dirname, '..', 'suite');

    it.each(['fetchAndInsert.test.ts', 'daily.test.ts'])('%s: openDocument opens through openUntitled', (file) => {
        const source = readFileSync(resolve(suite, file), 'utf8');

        expect(source).toMatch(/async function openDocument\([^)]*\) \{\n\s+const document = await openUntitled\(/);
    });
});
