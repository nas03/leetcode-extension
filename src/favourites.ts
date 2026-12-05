// The favourites of the list of "LeetCode: Fetch Problem" and "LeetCode: New Problem File" (BACKLOG P1-6): the problems the user
// starred in it, kept in the extension's `globalState` under `FAVOURITES_STORE_KEY`. Pure: no `vscode` import and no I/O — what is
// stored is read and written by the list (src/pickProblem.ts) through the store it is given. The imports are type-only.
import type { LeetCodeProblemInfo } from './leetcodeCrawler';
import type { ListedProblem } from './search/local';

/** The key the favourites are kept under in the store. */
export const FAVOURITES_STORE_KEY = 'leetcode.favourites';

/** Where the favourites are kept: VS Code's `globalState` is one, and so is an object a test makes. */
export interface FavouritesStore {
  /** The value kept under `key`; `undefined` for none. It must not throw. */
  get<T>(key: string): T | undefined;
  /** Keeps `value` under `key`, and resolves once it is kept; rejects when it cannot be. */
  update(key: string, value: unknown): PromiseLike<void>;
}

/** What VS Code's `globalState` offers for Settings Sync: the keys whose values are synced to the user's other machines. */
export interface SyncedStore {
  setKeysForSync(keys: readonly string[]): void;
}

/**
 * Has Settings Sync carry the favourites to the user's other machines (BACKLOG P2-121, the human's decision): their key, and no
 * other, is synced — the problem list `globalState` keeps too stays on each machine.
 */
export function syncFavourites(store: SyncedStore): void {
  store.setKeysForSync([FAVOURITES_STORE_KEY]);
}

/** A favourite as it is kept: what a row of the list shows, so that the favourites are listed without asking LeetCode. */
export type Favourite = LeetCodeProblemInfo;

/**
 * A favourite as the list shows it before anything is typed (`favouritesAsListed`): as it was kept, or — where the kept problem list holds
 * its slug — with what the list says of the problem now, whether LeetCode makes it Premium-only included.
 */
export type FavouriteAsListed = Favourite | (Favourite & { paidOnly: boolean });

function isFavourite(value: unknown): value is Favourite {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const entry = value as Record<string, unknown>;
  return typeof entry.questionId === 'string' && typeof entry.title === 'string' && typeof entry.titleSlug === 'string'
    && entry.titleSlug !== '' && typeof entry.difficulty === 'string';
}

/**
 * The favourites in what the store holds, in the order they were starred. Nothing kept, or a value of another shape, is no
 * favourite; an entry of another shape is left out, and a slug starred twice counts once — the first time.
 */
export function favouritesOf(stored: unknown): Favourite[] {
  if (!Array.isArray(stored)) {
    return [];
  }
  const seen = new Set<string>();
  const favourites: Favourite[] = [];
  for (const entry of stored) {
    if (isFavourite(entry) && !seen.has(entry.titleSlug)) {
      seen.add(entry.titleSlug);
      favourites.push({ questionId: entry.questionId, title: entry.title, titleSlug: entry.titleSlug, difficulty: entry.difficulty });
    }
  }
  return favourites;
}

/** Whether the problem of slug `titleSlug` is among `favourites`. A problem is known by LeetCode's slug, never by its title. */
export function isStarred(favourites: readonly Favourite[], titleSlug: string): boolean {
  return favourites.some((favourite) => favourite.titleSlug === titleSlug);
}

/**
 * The favourites once `problem` is starred or unstarred: a favourite already is taken out, any other problem is added at the
 * end. Only the four fields of a problem are kept, whatever else the entry carries. `favourites` is left as it is.
 */
export function toggledFavourites(favourites: readonly Favourite[], problem: LeetCodeProblemInfo): Favourite[] {
  if (isStarred(favourites, problem.titleSlug)) {
    return favourites.filter((favourite) => favourite.titleSlug !== problem.titleSlug);
  }
  const { questionId, title, titleSlug, difficulty } = problem;
  return [...favourites, { questionId, title, titleSlug, difficulty }];
}

/** `problems` with the favourites among them first: each part in the order it had in `problems`. `problems` is left as it is. */
export function favouritesFirst<T extends { titleSlug: string }>(problems: readonly T[], favourites: readonly Favourite[]): T[] {
  return [
    ...problems.filter((problem) => isStarred(favourites, problem.titleSlug)),
    ...problems.filter((problem) => !isStarred(favourites, problem.titleSlug)),
  ];
}

/**
 * The favourites as the list shows them before anything is typed (BACKLOG P2-122): a favourite whose slug `list` — the problem
 * list the crawler keeps: one LeetCode answered less than a day ago, or, once a download failed, the list saved from before
 * (BACKLOG P2-451) — holds takes the title and the difficulty the list holds for its problem, so that a title renamed
 * or a difficulty changed is not left as it was when starred, and whether LeetCode makes the problem Premium-only (BACKLOG P2-55),
 * which a favourite does not keep: the row of the list says so of it then, as a search's row of the problem does. Any other
 * favourite, and every one when no list is kept (`undefined`), is as it was kept: LeetCode is asked for nothing here, and its
 * row says nothing of Premium. The number and the slug are as they were kept, in the order they were starred, and neither
 * `favourites` nor `list` is changed.
 */
export function favouritesAsListed(favourites: readonly Favourite[], list: readonly ListedProblem[] | undefined): FavouriteAsListed[] {
  if (list === undefined) {
    return [...favourites];
  }
  const bySlug = new Map(list.map((problem) => [problem.titleSlug, problem]));
  return favourites.map((favourite) => {
    const listed = bySlug.get(favourite.titleSlug);
    return listed === undefined ? favourite : { ...favourite, title: listed.title, difficulty: listed.difficulty, paidOnly: listed.paidOnly };
  });
}
