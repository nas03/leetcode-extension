import { EventEmitter } from 'events';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { describe, expect, it } from 'vitest';
import { underDeadline } from '../vscodeDownload';

/**
 * `CLAUDE.md` and `GOTCHAS.md`, the file its "Gotchas" heading points to (BACKLOG P2-38; a human's decision of 2026-11-30: the list of what
 * was measured is a file of their own, which `CLAUDE.md` loads through an import). An import that names no file loads nothing, and no gate
 * of this repository says so: a session then starts without the list, the rule against piping an extension run through `head` among it. So
 * the import is held to a file that is there and is the list, and the heading in `CLAUDE.md` to the pointer alone: a gotcha written under
 * it would be a second list. [read 2026-12-03: docs.claude.com/docs/en/claude-code/memory, "CLAUDE.md imports" — an import is `@` and a
 * path, not read inside code spans and code blocks. Not seen from a spec: that the file is loaded.]
 */

// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const root = resolve(__dirname, '..', '..', '..');
const read = (file: string): string => readFileSync(resolve(root, file), 'utf8');

/** The text under the heading `## Gotchas`, a line of its own, up to the next heading of its level; `undefined` where there is none. */
function gotchasSection(markdown: string): string | undefined {
    const start = markdown.indexOf('\n## Gotchas\n');
    if (start === -1) {
        return undefined;
    }
    const end = markdown.indexOf('\n## ', start + 1);
    return markdown.slice(start + 1, end === -1 ? undefined : end);
}

/** `markdown` without its code spans and its fences of three backticks, where Claude Code reads no import. */
function withoutCode(markdown: string): string {
    return markdown.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
}

/** The bullets of a text: its lines that start with `- ` at the left margin. */
const bulletsOf = (markdown: string): string[] => markdown.split('\n').filter((line) => line.startsWith('- '));

/** True when `markdown` imports `GOTCHAS.md` outside code: the name whole, not the start of another. */
const importsGotchas = (markdown: string): boolean => /@GOTCHAS\.md(?![A-Za-z0-9_.-])/.test(withoutCode(markdown));

/** The text under CLAUDE.md's heading "## Gotchas"; a spec that reads it where there is none has failed there, by name. */
function gotchasOfClaude(): string {
    const section = gotchasSection(read('CLAUDE.md'));
    expect(section, 'the heading "## Gotchas" of CLAUDE.md, a line of its own').not.toBeUndefined();
    return section ?? '';
}

/**
 * The row of CLAUDE.md's Commands table that names `command` in its first cell: its second, without the cells' edges. A spec that reads a
 * row that is not there, or that is there twice, has failed there, by name.
 */
function commandRow(markdown: string, command: string): string {
    const edge = `| \`${command}\` | `;
    const rows = markdown.split(/\r?\n/).filter((line) => line.startsWith(edge));
    expect(rows, `the row of \`${command}\` in CLAUDE.md's Commands, one line`).toHaveLength(1);
    return rows[0]?.slice(edge.length).replace(/ \|$/, '') ?? '';
}

/**
 * The deadline's message of `src/test/vscodeDownload.ts` — the launcher's, and the keybinding probe's since INFRA-20c —, as a run prints
 * it: `underDeadline` against a download that never finishes. The folder and the signals are the spec's own: by default the folder is the
 * temporary folder the runs share, where the call first removes what runs that are gone left there, and the signals are the process's, on
 * which the call binds a listener of each for its duration.
 */
async function deadlineMessage(): Promise<string> {
    const tmp = mkdtempSync(join(tmpdir(), 'claude-md-'));
    try {
        return await underDeadline(() => new Promise<never>(() => {}), { tmp, deadline: 1, signals: new EventEmitter() }).then(() => '', (error: Error) => error.message);
    } finally {
        rmSync(tmp, { recursive: true, force: true });
    }
}

/**
 * Whether `text` says, from the first `of` to the end of that clause — a semicolon, or a period that ends a sentence: one with a space after
 * it, or the text's last character —, that something is removed. A period inside a name, as ".tar.gz" and ".vscode-test", ends nothing.
 */
function saysRemoved(text: string, of: string): boolean {
    const at = text.indexOf(of);
    if (at === -1) {
        return false;
    }
    const rest = text.slice(at + of.length);
    const end = rest.search(/;|\.(?=\s)|\.$/);
    return /\bremoved\b/.test(end === -1 ? rest : rest.slice(0, end));
}

/**
 * What a text says of a staged archive and of none (INFRA-38): where the library stages an archive — the kind of archive and the platform it
 * names there, and whether it says there that the archive is removed —, and where it stages none — the platform of each of the library's two
 * ways there. What the text does not say reads `undefined`, or `false`.
 */
interface Said {
    stagedKind: string | undefined;
    stagedOn: string | undefined;
    stagedRemoved: boolean;
    tarOn: string | undefined;
    memoryOn: string | undefined;
    stagesNone: boolean;
}

/**
 * What the deadline's message says, by the ways of the library as the message names them: "stages the archive — <kind>, on <platform> —",
 * with "removed" before that clause's end; "streams a .tar.gz into tar, on <platform>"; "reads a zip into memory, on <platform>"; "it stages
 * none". A message reworded is read again here, and in the two specs that pin its sentences: what is not found is red by the spec, never green
 * by two texts agreeing on nothing.
 */
const messageSays = (message: string): Said => ({
    stagedKind: /stages the archive — ([^,;—]+), on /.exec(message)?.[1],
    stagedOn: /stages the archive — [^,;]*?, on ([^,;]+?) —,/.exec(message)?.[1],
    stagedRemoved: saysRemoved(message, 'stages the archive'),
    tarOn: /streams a \.tar\.gz into tar, on ([^,;]+?),/.exec(message)?.[1],
    memoryOn: /reads a zip into memory, on ([^,;]+?),/.exec(message)?.[1],
    stagesNone: /\bit stages none\b/.test(message),
});

/**
 * What the row of `npm run test:ext` says, by the same ways: "stages one — <kind> off Windows, on <platform>;", "the archive the library
 * staged is removed", "`.tar.gz`, on <platform>, is streamed into", "a zip on <platform> is read into memory" and "neither stages a file". The
 * row says "a zip off Windows, on macOS" where the message says "a zip, on macOS": the kind and the platform are what is read of either, and
 * "off Windows", which says where it is not staged, is left out of the kind.
 */
const rowSays = (row: string): Said => ({
    stagedKind: /stages one — ([^,;—]+?)(?: off Windows)?, on /.exec(row)?.[1],
    stagedOn: /stages one — [^,;]+, on ([^;]+?);/.exec(row)?.[1],
    stagedRemoved: /the archive the library staged is removed/.test(row),
    tarOn: /`\.tar\.gz`, on ([^,;]+?), is streamed into/.exec(row)?.[1],
    memoryOn: /a zip on ([^,;]+?) is read into memory/.exec(row)?.[1],
    stagesNone: /\bneither stages a file\b/.test(row),
});

describe('the Gotchas of CLAUDE.md are a file of their own, which CLAUDE.md imports (P2-38)', () => {
    it('CLAUDE.md has the heading "## Gotchas", and under it imports GOTCHAS.md outside code', () => {
        expect(importsGotchas(gotchasOfClaude()), 'the import under the heading').toBe(true);
    });

    it('GOTCHAS.md is there, at the root, and is the list: the heading the section had, and its bullets', () => {
        expect(existsSync(resolve(root, 'GOTCHAS.md')), 'GOTCHAS.md beside CLAUDE.md').toBe(true);
        const file = read('GOTCHAS.md');
        expect(file.split('\n')[0], 'the first line').toBe('# Gotchas (verified 2026-11-28)');
        // 43 as the list stands since BACKLOG P2-22 added three bullets (2026-12-03): 38 once the move was merged that day — the 37 it was
        // moved with, and the bullet `autonomy` had added to CLAUDE.md's old section meanwhile, carried into this file at its place; 40 with
        // the stand-in's ready line (INFRA-191) and the bullet of a document of each spelling of a file's path (P2-331), added the same day.
        // Fewer is a bullet lost — by an edit, or by a merge that takes the old section's end. 45 with what Windows read otherwise and its
        // `os.tmpdir()` (INFRA-185, INFRA-195, 2026-12-03).
        expect(bulletsOf(file).length, 'bullets at the left margin, 45 as the list stands').toBeGreaterThanOrEqual(45);
    });

    it('the heading in CLAUDE.md is the pointer alone: no bullet of the list is under it', () => {
        expect(bulletsOf(gotchasOfClaude())).toEqual([]);
    });

    describe('the readings, on text of the spec itself', () => {
        // A pointer as CLAUDE.md is meant to hold it, and the heading as the file does.
        const pointer = '# CLAUDE.md\n\n## Testing\n\n- a rule\n\n## Gotchas\n\nThe list is a file of their own: @GOTCHAS.md beside this file.\n\n## Autonomy rules\n\n1. Rule.\n';

        it('the section runs from the heading "## Gotchas" to the next heading, and is none without that heading', () => {
            expect(gotchasSection(pointer)).toBe('## Gotchas\n\nThe list is a file of their own: @GOTCHAS.md beside this file.\n');
            expect(gotchasSection('# Title\n\n## Gotchas (verified 2026-11-28)\n\n- a gotcha\n')).toBeUndefined();
            expect(gotchasSection('# Title\n\n- a rule\n')).toBeUndefined();
            expect(gotchasSection('x\n## Gotchas\n\n- a gotcha\n')).toBe('## Gotchas\n\n- a gotcha\n');
        });

        it('an import is read in plain text, not in a code span and not in a fenced block', () => {
            expect(importsGotchas('Read @GOTCHAS.md before a spec is written.')).toBe(true);
            expect(importsGotchas('Read @GOTCHAS.md, then go on.')).toBe(true);
            expect(importsGotchas('The file is `GOTCHAS.md`, named in code: `@GOTCHAS.md`.')).toBe(false);
            expect(importsGotchas('```\nGOTCHAS.md\n@GOTCHAS.md\n```\n- a row')).toBe(false);
        });

        it('the name is read whole: another file of a like name is no import of it', () => {
            expect(importsGotchas('See @GOTCHAS.mdx or @GOTCHAS.md.bak.')).toBe(false);
            expect(importsGotchas('See @docs/GOTCHAS.md.')).toBe(false);
        });

        it('the bullets are the lines that start with "- " at the left margin, and no continuation line', () => {
            expect(bulletsOf('- one\n  goes on\n- two\n  - a nested one\n')).toEqual(['- one', '- two']);
            expect(bulletsOf('The pointer alone.\n')).toEqual([]);
        });
    });
});

/**
 * INFRA-120. The two download rows of CLAUDE.md's Commands restate what the deadline's message says of a staged archive and of none —
 * `npm run test:ext` in its clause of INFRA-38; the keybinding probe by saying, since INFRA-20c, that the helper's message is its one
 * message —, and nothing read either row: a message reworded left them stale with nothing red, as INFRA-15 says of the Layout. The message
 * is the module's, run; what it says is read as facts (`messageSays`), and each row for what it says of them. Red here where a fact the rows
 * restate changes in the message without its row, or in a row without the message: the two are changed together. A message reworded is red
 * in `vscodeDownload.test.ts` and `keybindingProbe.test.ts` at any change to its sentences, which they pin as written.
 */
describe('the two download rows of CLAUDE.md\'s Commands say what the deadline\'s message says of a staged archive and of none (INFRA-120)', () => {
    it('the row of `npm run test:ext`: where the library stages an archive and that it is removed there; where it stages none, platform by platform', async () => {
        const said = messageSays(await deadlineMessage());
        // Each fact read of the message first: two texts that say nothing agree on nothing.
        expect(said, 'what the deadline\'s message says, each fact read').toEqual({ stagedKind: expect.any(String), stagedOn: expect.any(String), stagedRemoved: true, tarOn: expect.any(String), memoryOn: expect.any(String), stagesNone: true });
        // The row says the same — it ends "and the message says so": the two are changed together.
        expect(rowSays(commandRow(read('CLAUDE.md'), 'npm run test:ext')), 'the row of `npm run test:ext` as the deadline\'s message says it: the two are changed together').toEqual(said);
    });

    it('the probe\'s row: the helper\'s message is its one message, "saying what is removed" — and of a staged archive and of none the message says it', async () => {
        const row = commandRow(read('CLAUDE.md'), 'node scripts/test/keybinding.test.js');
        // That it is so is `src/test/unit/keybindingProbe.test.ts`'s: the probe requires the helper compiled and its deadline prints the
        // helper's message. Here that the row says so.
        expect(row, 'the probe\'s row: since INFRA-20c the helper\'s message is its one message').toMatch(/the helper's message the one message, saying what is removed/);
        const message = await deadlineMessage();
        expect(saysRemoved(message, 'stages the archive'), 'the message says of a staged archive that it is removed').toBe(true);
        expect(saysRemoved(message, 'stages none'), 'the message says of none staged what is removed: the folder, empty').toBe(true);
    });

    describe('the readings, on text of the spec itself', () => {
        // The message's two sentences as `vscodeDownload.test.ts` pins them, and the row's clause as CLAUDE.md holds it.
        const message = "Where the library stages the archive — a zip, on macOS —, it is in a temporary folder of this run's own, which is removed whole with it; where it streams a .tar.gz into tar, on Linux, or reads a zip into memory, on Windows, it stages none, and that folder is removed empty.";
        const row = 'the archive the library staged is removed where it stages one — a zip off Windows, on macOS; a `.tar.gz`, on Linux, is streamed into `tar` and a zip on Windows is read into memory, so neither stages a file, and the message says so (INFRA-38).';
        const said: Said = { stagedKind: 'a zip', stagedOn: 'macOS', stagedRemoved: true, tarOn: 'Linux', memoryOn: 'Windows', stagesNone: true };
        const unsaid: Said = { stagedKind: undefined, stagedOn: undefined, stagedRemoved: false, tarOn: undefined, memoryOn: undefined, stagesNone: false };

        it('each fact is read where its words stand, in the message and in the row alike, and a platform is its phrase alone', () => {
            expect(messageSays(message)).toEqual(said);
            expect(rowSays(row)).toEqual(said);
        });

        it('and nowhere else: a text without the words says nothing, and a platform or a kind moved is read moved', () => {
            expect(messageSays('the download did not finish; the archive is left where the library staged it on Linux, and on Windows too.')).toEqual(unsaid);
            expect(rowSays('past it the run fails with a message, and the archive stays on Linux and on Windows.')).toEqual(unsaid);
            expect(messageSays(message.replace('a zip, on macOS', 'a zip, on Linux')).stagedOn).toBe('Linux');
            expect(messageSays(message.replace('a zip, on macOS', 'a .tar.gz, on macOS')).stagedKind).toBe('a .tar.gz');
            expect(rowSays(row.replace('is removed where it stages one', 'is left where it stages one')).stagedRemoved).toBe(false);
            expect(rowSays(row.replace('a zip off Windows, on macOS', 'a tarball off Windows, on macOS')).stagedKind).toBe('a tarball');
        });

        it('says "removed" from where a way is named to the end of that clause, and no further: a period inside a name ends nothing', () => {
            expect(saysRemoved('it stages none, and that folder is removed empty.', 'stages none')).toBe(true);
            expect(saysRemoved('it stages none; the folder under .vscode-test is removed.', 'stages none')).toBe(false);
            expect(saysRemoved('it stages none, and that folder is left.', 'stages none')).toBe(false);
            expect(saysRemoved('it stages none. The folder is removed.', 'stages none')).toBe(false);
            expect(saysRemoved('it stages a .tar.gz, in a folder of the run, which is removed whole with it; more.', 'stages a')).toBe(true);
            expect(saysRemoved('it stages none, and that folder is removed empty.', 'stages the archive')).toBe(false);
        });

        it('a row of the Commands table is its second cell, whole; one that is not there, or is there twice, is refused by name', () => {
            const table = '| Command | What it does |\n| --- | --- |\n| `a` | one. |\n| `ab` | two, with `a` in it. |\n';
            expect(commandRow(table, 'ab')).toBe('two, with `a` in it.');
            expect(commandRow(table, 'a')).toBe('one.');
            expect(() => commandRow(table, 'b')).toThrow('the row of `b` in CLAUDE.md\'s Commands, one line');
            expect(() => commandRow(`${table}| \`a\` | twice. |\n`, 'a')).toThrow('the row of `a` in CLAUDE.md\'s Commands, one line');
        });
    });
});