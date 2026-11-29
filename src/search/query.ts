// How the QuickPick's input is read: a problem number, a title, or "number. title".
// Pure: no I/O, no `vscode` import.

/** A search query split into what the search asks LeetCode for. */
export interface ParsedQuery {
  /** The leading digits, kept as a string for prefix matching (e.g. "8" matches 8, 80, 81, etc.); null when the query has none. */
  numberPrefix: string | null;
  /** The title text; '' when the query is a number alone. */
  searchQuery: string;
}

/**
 * Parse a query - could be "1", "Two Sum", or "1. Two Sum"
 */
export function parseSearchQuery(query: string): ParsedQuery {
  let searchQuery = query.trim();
  const match = searchQuery.match(/^(\d+)\.?\s*(.+)?$/);
  let numberPrefix: string | null = null; // The number prefix to search for (e.g., "8" matches 8, 80, 81, etc.)

  if (match) {
    numberPrefix = match[1]; // Keep as string for prefix matching
    if (match[2]) {
      searchQuery = match[2].trim();
    } else {
      searchQuery = '';
    }
  } else if (/^\d+$/.test(searchQuery)) {
    numberPrefix = searchQuery; // Keep as string for prefix matching
    searchQuery = '';
  }

  return { numberPrefix, searchQuery };
}
