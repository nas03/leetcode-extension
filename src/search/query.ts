// How the QuickPick's input is read: a problem number, a title, or "number. title".
// Pure: no I/O, no `vscode` import.

/** A search query split into what the search over the problem list matches by. Its one reader is `searchProblemList`. */
export interface ParsedQuery {
  /**
   * The leading digits, kept as a string for prefix matching (e.g. "8" matches 8, 80, 81, etc.); null when the query
   * starts with no digits, or when neither a dot nor whitespace follows them ("3Sum").
   */
  numberPrefix: string | null;
  /** The title text; '' when the query is a number alone. */
  searchQuery: string;
}

/**
 * Parse a query - could be "1", "Two Sum", or "1. Two Sum"
 */
export function parseSearchQuery(query: string): ParsedQuery {
  const trimmed = query.trim();
  // The digits are a number when they end the query or a dot or whitespace follows them: "8", "841.", "1. Two Sum",
  // "1 Two Sum". A title may start with digits as well — "3Sum", "1-bit and 2-bit Characters" — and then neither does.
  const match = trimmed.match(/^(\d+)(?:\.\s*|\s+|$)(.*)$/);

  if (match) {
    return { numberPrefix: match[1], searchQuery: match[2] }; // The prefix is kept as a string, for prefix matching
  }
  return { numberPrefix: null, searchQuery: trimmed };
}
