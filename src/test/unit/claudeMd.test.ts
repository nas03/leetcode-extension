import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it } from 'vitest';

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