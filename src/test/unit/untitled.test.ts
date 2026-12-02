import { readFileSync } from 'fs';
import { resolve } from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openUntitled } from '../suite/untitled';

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
    /** How many times `vscode.window.showTextDocument` was asked to show something. */
    shown: 0,
}));

vi.mock('vscode', () => ({
    workspace: {
        get textDocuments() {
            return state.documents;
        },
        openTextDocument(options: { language?: string; content?: string }) {
            state.opened.push(options);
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
        showTextDocument() {
            state.shown += 1;
            return Promise.resolve(undefined);
        },
    },
}));

let made = 0;

/** A document as the helper reads it: its text in its language. A closed one keeps its text, as on VS Code 1.74.0 (CLAUDE.md, Gotchas). */
class FakeDocument {
    readonly uri: { toString(): string };
    readonly languageId: string;
    isClosed = false;
    text: string;

    constructor(text: string, languageId: string) {
        made += 1;
        this.text = text;
        this.languageId = languageId;
        this.uri = { toString: () => `untitled:Unit-${made}` };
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
        state.shown = 0;
    });

    afterEach(() => {
        vi.useRealTimers();
    });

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
        expect(state.shown).toBe(0);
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

        await vi.advanceTimersByTimeAsync(settleMs);

        expect(outcome).toEqual({ settledAt: 2 * settleMs, document: state.documents[1] });
        // Asked twice, each time for the same thing. The empty one is left as it is: open, among the documents, and shown by no one
        expect(state.opened).toEqual([{ language: 'python', content: 'x = 1\n' }, { language: 'python', content: 'x = 1\n' }]);
        expect(state.documents[1].text).toBe('x = 1\n');
        expect(empty.isClosed).toBe(false);
        expect(state.documents).toEqual([empty, state.documents[1]]);
        expect(state.shown).toBe(0);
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

        await vi.advanceTimersByTimeAsync(settleMs);

        expect(outcome).toEqual({ settledAt: 2 * settleMs, document: state.documents[1] });
        expect(state.opened).toEqual([{ language: 'python', content: 'x = 1\n' }, { language: 'python', content: 'x = 1\n' }]);
        expect(state.documents.map((document) => document.languageId)).toEqual(['plaintext', 'python']);
        expect(state.shown).toBe(0);
    });

    // The item's own case: an empty content asked for, an empty document handed over in another language — as VS Code's empty `Untitled-1`
    // is where it opens in place of the one asked for (the module's comment; the hazard was not seen at an opening with an empty content)
    it('asked for an empty document and handed an empty one in another language, it opens again, and resolves with the second', async () => {
        const empty = new FakeDocument('', 'plaintext');
        state.handed = [empty];
        const outcome = start('');

        await vi.advanceTimersByTimeAsync(2 * settleMs);

        expect(outcome).toEqual({ settledAt: 2 * settleMs, document: state.documents[1] });
        expect(outcome.document?.languageId).toBe('python');
        expect(outcome.document?.text).toBe('');
        // Asked twice, each time for the same thing. The one in the other language is left as it is: open, among the documents, and shown
        // by no one
        expect(state.opened).toEqual([{ language: 'python', content: '' }, { language: 'python', content: '' }]);
        expect(empty.isClosed).toBe(false);
        expect(state.documents).toEqual([empty, state.documents[1]]);
        expect(state.shown).toBe(0);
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
    const notAsAsked: readonly [string, (document: FakeDocument) => void][] = [
        ['closed under the helper as its opening settles', (document) => {
            document.isClosed = true;
        }],
        ['gone from the documents as its opening settles, though not closed', (document) => {
            state.documents = state.documents.filter((other) => other !== document);
        }],
        ['changed as its opening settles', (document) => {
            document.text = 'x = 2\n';
        }],
    ];
    for (const [caseName, becomes] of notAsAsked) {
        it(`a document ${caseName} is given up: it opens again, and resolves with the second`, async () => {
            state.settles = [becomes];
            const outcome = start();

            await vi.advanceTimersByTimeAsync(2 * settleMs);

            expect(outcome).toEqual({ settledAt: 2 * settleMs, document: state.documents[state.documents.length - 1] });
            expect(outcome.document?.text).toBe('x = 1\n');
            expect(state.opened).toEqual([{ language: 'python', content: 'x = 1\n' }, { language: 'python', content: 'x = 1\n' }]);
            expect(state.shown).toBe(0);
        });
    }

    // Twice at most: a third document that is not as asked is reported, by what became of it — a spec that meets it fails as this, and not
    // on a document that is empty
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
            arrange();
            const outcome = start();
            await vi.advanceTimersByTimeAsync(2 * settleMs);
            expect(outcome).toEqual({});
            expect(state.opened).toHaveLength(3);

            await vi.advanceTimersByTimeAsync(settleMs);

            expect(outcome).toEqual({
                settledAt: 3 * settleMs,
                rejected: `VS Code gave another untitled document than the one asked for, 3 times in a row: ${became}.`,
            });
        });
    }

    // BACKLOG P2-342. The third in another language is named by its language first: asked for an empty content, "empty" would name what
    // was asked for
    it.each(['plaintext', 'python'])('opens again twice at most: asked for an empty document in Java and handed a third in %s, it rejects, naming its language', async (handed) => {
        state.handed = [new FakeDocument('', handed), new FakeDocument('', handed), new FakeDocument('', handed)];
        const outcome = start('', 'java');

        await vi.advanceTimersByTimeAsync(2 * settleMs);
        expect(state.opened).toHaveLength(3);

        await vi.advanceTimersByTimeAsync(settleMs);

        expect(outcome).toEqual({
            settledAt: 3 * settleMs,
            rejected: `VS Code gave another untitled document than the one asked for, 3 times in a row: in ${handed}, not java (untitled:Unit-3).`,
        });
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

            await vi.advanceTimersByTimeAsync(2 * settleMs);

            if (asAsked) {
                expect(outcome).toEqual({ settledAt: settleMs, document });
                expect(state.opened).toHaveLength(1);
            } else {
                expect(outcome.settledAt).toBe(2 * settleMs);
                expect(outcome.document).not.toBe(document);
                expect(state.opened).toHaveLength(2);
            }
        });
    }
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
