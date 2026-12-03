import { describe, expect, it } from 'vitest';
import { noIcons } from '../../../text/icons';

// BACKLOG P2-23a. VS Code reads `$(name)` in a row of a QuickPick — in its label, its description and its detail — as a theme icon, and the name is
// gone from the text (CLAUDE.md, Gotchas). Text from without is made harmless before a row of a list carries it, by this function alone; what
// the commands make of it is in the specs of the commands (src/test/unit/pickProblem.test.ts).

/** A zero-width space (U+200B), as the function writes it: by its code, for the Read listing shows it as nothing. */
const ZERO_WIDTH_SPACE = String.fromCharCode(0x200b);
const parted = (text: string): string => text.split('$(').join(`$${ZERO_WIDTH_SPACE}(`);

describe('noIcons (BACKLOG P2-23a)', () => {
  // Text without `$(`: as it came. A `$` alone, a `(` alone, and the three the measurement named with nothing between them
  it.each([
    [''],
    ['Could not reach LeetCode (Network Error). Check your internet connection, then try again.'],
    ['0001. Two Sum'],
    ['Difficulty: Medium (Premium)'],
    ['$'],
    ['('],
    ['$$'],
    ['$ (error)'],
    ['$ ('],
    ['x$y(z'],
  ])('leaves text without `$(` as it is: %j', (text) => {
    expect(noIcons(text)).toBe(text);
  });

  // The three of the item's Done when, and more `$(` than one
  it.each([
    ['$(error) x'],
    ['$(no-such-icon) x'],
    ['$(x'],
    ['cost $(a) and (b) end'],
    ['$(one)$(two)'],
    ['$$(error)'],
    ['a $(b)\nc $(d)'],
  ])('parts the `$` and the `(` of every `$(` with a zero-width space, and changes nothing else: %j', (text) => {
    const shown = noIcons(text);
    expect(shown).toBe(parted(text));
    expect(shown.split(ZERO_WIDTH_SPACE).join('')).toBe(text);
    expect(shown.includes('$(')).toBe(false);
  });

  it('makes the same again of what it returned', () => {
    const made = noIcons('$(error) x $(y');
    expect(noIcons(made)).toBe(made);
  });
});