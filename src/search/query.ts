// How the QuickPick's input is read: an optional difficulty prefix, then a problem number, a title, or "number. title".
// Pure: no I/O, no `vscode` import.

/**
 * The difficulties a query can name with a prefix: `e:` is Easy, `m:` Medium and `h:` Hard. Lower case, whatever the case of
 * the letter typed and of the difficulty as LeetCode sends it.
 */
export type Difficulty = 'easy' | 'medium' | 'hard';

/** The difficulty each letter of a prefix names. */
const DIFFICULTY_BY_LETTER: Readonly<Record<string, Difficulty>> = { e: 'easy', m: 'medium', h: 'hard' };

/** A leading `e:`, `m:` or `h:` — the letter in either case — and the whitespace after its colon. */
const DIFFICULTY_PREFIX = /^([emh]):\s*/i;

/**
 * A search query split into what the search over the problem list matches by. `searchProblemList` matches by all three; the
 * list (`src/pickProblem.ts`) reads whether a difficulty is named, and no more.
 */
export interface ParsedQuery {
  /**
   * The difficulty a leading `e:`, `m:` or `h:` names (BACKLOG P1-3); null when the query starts with none. What follows the
   * prefix is read as the query alone would be: "m:" is every Medium problem, "h: 4" the Hard ones whose id starts with 4.
   */
  difficulty: Difficulty | null;
  /**
   * The leading digits, kept as a string for prefix matching (e.g. "8" matches 8, 80, 81, etc.); null when the query
   * starts with no digits, or when neither a dot nor whitespace follows them ("3Sum"). Leading zeros are stripped, so a
   * number typed as the list pads it ("0841") is the number (BACKLOG P2-43); a run of zeros alone stays one "0", which
   * no id starts with.
   */
  numberPrefix: string | null;
  /** The title text; '' when the query is a number alone. */
  searchQuery: string;
}

/**
 * Parse a query - could be "1", "Two Sum", or "1. Two Sum" - each with a difficulty prefix in front: "m:", "h: 4", "e: Two Sum"
 */
export function parseSearchQuery(query: string): ParsedQuery {
  const typed = query.trim();
  // A difficulty prefix comes first, when there is one; what follows it is read as the query alone would be. One of the three
  // letters and a colon, at the start: a title that merely starts with one of them is a title
  const prefix = DIFFICULTY_PREFIX.exec(typed);
  const trimmed = prefix === null ? typed : typed.slice(prefix[0].length);
  const difficulty = prefix === null ? null : DIFFICULTY_BY_LETTER[prefix[1].toLowerCase()];

  // The digits are a number when they end the query or a dot or whitespace follows them: "8", "841.", "1. Two Sum",
  // "1 Two Sum". A title may start with digits as well — "3Sum", "1-bit and 2-bit Characters" — and then neither does.
  const match = trimmed.match(/^(\d+)(?:\.\s*|\s+|$)(.*)$/);

  if (match) {
    // The prefix is kept as a string, for prefix matching, without the zeros the list pads an id with: "0841" is 841, "000" is 0
    return { difficulty, numberPrefix: match[1].replace(/^0+(?=\d)/, ''), searchQuery: match[2] };
  }
  return { difficulty, numberPrefix: null, searchQuery: trimmed };
}
