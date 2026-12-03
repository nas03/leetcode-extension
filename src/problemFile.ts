// The file a LeetCode problem gets when it is put into one of its own ("LeetCode: New Problem File", BACKLOG P1-9):
// how that file is named and where it goes, and the seam that creates or opens it. The name ends in what the language the command
// asks for gives (BACKLOG P1-1f, P2-80): its extension, or for a language that shares that with another, its slug before it
// (`fileEnding`, src/text/languages.ts). The command chooses the language and gives the seam that ending, as it gives it the folder —
// before LeetCode answers: the problem's own language, unless LeetCode has it in one language sharing the file alone (BACKLOG P2-60).
// Pure: no `vscode` import and no I/O of its own — everything the seam fetches,
// writes, opens or shows is injected, so a test drives it with fakes.
// `LeetCodeProblem` and `ProgressTask` are type-only imports: erased when compiled, so this module never loads the
// crawler or `fetchAndInsert`.
import { isAbsolute, join } from 'path';
import type { ProgressTask } from './fetchAndInsert';
import type { LeetCodeProblem } from './leetcodeCrawler';
import { otherLanguageNote } from './text/languages';
import { formatProblemContent } from './text/python';

/** The folder the files go into when `leetcode.workspaceFolder` is empty: one named `leetcode` in the workspace's first folder. */
const DEFAULT_FOLDER = 'leetcode';

const NO_SLUG_MESSAGE = 'This problem has no slug, so there is no name for its file.';

const NO_FOLDER_MESSAGE = 'No folder to put the problem file in. Open a folder in VS Code, or set "leetcode.workspaceFolder" to an absolute path.';

/**
 * The name of a problem's file: LeetCode's number of the problem, a hyphen, LeetCode's own slug and `fileEnding` — what
 * ends the name in the language asked for: its extension, `1-two-sum.py`, `1-two-sum.java`, `1-two-sum.go`,
 * or, for a language that shares its extension with another, LeetCode's slug of the language before it,
 * `1-two-sum.pythondata.py`, `175-combine-two-tables.postgresql.sql` (src/text/languages.ts; BACKLOG P1-1f, P2-80). The slug
 * is the one LeetCode sends, not one made from the title ("Pascal's Triangle" is `pascals-triangle`), and everything in it
 * that is not a letter, a digit or a hyphen becomes a hyphen, so that it cannot name a path outside the folder.
 * `fileEnding` is the language's as its row of `LANGUAGES` gives it, without a leading dot: it is taken as it is, not
 * checked, and no two languages give the same. A number that is not a whole number (`parseInt` gives NaN for an id that
 * does not begin with a number) is left out: the file is then named by its slug alone. A slug that is blank or is not a
 * string is refused with an error: `1-.py` would be the file of every such problem.
 */
export function solutionFileName(problemNumber: number, titleSlug: string, fileEnding: string): string {
  // The type says string; what a pick carries at run time is not checked by it
  if (typeof titleSlug !== 'string' || titleSlug.trim() === '') {
    throw new Error(NO_SLUG_MESSAGE);
  }
  const slug = `${titleSlug.replace(/[^A-Za-z0-9-]/g, '-')}.${fileEnding}`;
  return Number.isInteger(problemNumber) ? `${problemNumber}-${slug}` : slug;
}

/**
 * The folder the problem files go into, as an absolute path, or undefined when there is none. `setting` is
 * `leetcode.workspaceFolder`: an absolute path, used as it is, or a path inside the workspace's first folder. Empty
 * or blank: a folder named `leetcode` in the workspace's first folder. `workspaceFolders` are the workspace's
 * folders as absolute paths, in the order VS Code lists them.
 */
export function solutionFolder(setting: string, workspaceFolders: readonly string[]): string | undefined {
  const configured = setting.trim();
  if (isAbsolute(configured)) {
    return configured;
  }
  const first = workspaceFolders[0];
  return first === undefined ? undefined : join(first, configured || DEFAULT_FOLDER);
}

/**
 * The folder the problem files go into, from the value VS Code holds for `leetcode.workspaceFolder` and the
 * workspace's folders: `solutionFolder` of the value — when that is a string. A settings.json can hold any JSON,
 * and a value of another type (a number, a list, `null`) counts as unset.
 */
export function solutionFolderOfSetting(setting: unknown, workspaceFolders: readonly string[]): string | undefined {
  return solutionFolder(typeof setting === 'string' ? setting : '', workspaceFolders);
}

/** What `whatIsAt` finds at a path (BACKLOG P2-33). */
export type PathKind = 'nothing' | 'empty' | 'file' | 'folder';

/** Shown when a folder is where the problem's file should go (BACKLOG P2-33): it is not opened. */
function folderInTheWayMessage(file: string): string {
  return `A folder is where the problem's file should go: ${file}. Rename or move the folder, then run the command again.`;
}

/** What a problem must tell to have its file named: LeetCode's number and LeetCode's own slug. */
export interface ProblemFileIdentity {
  problemNumber: number;
  titleSlug: string;
}

/**
 * What `createProblemFile` needs from the rest of the extension. Every one is given by the caller: this module
 * imports no `vscode`, so it has none of VS Code's functions to fall back on.
 */
export interface ProblemFileDeps<TProblem> {
  /** Fetches the problem to put in the file: the one that was picked. Rejects when LeetCode cannot provide it. */
  fetchProblem(problem: TProblem): Promise<LeetCodeProblem>;
  /**
   * The folder the file goes into, as an absolute path (`solutionFolder`); undefined when there is none. Never
   * empty or relative: the seam does not check it, and a relative path would be written under the working
   * directory of the process.
   */
  folder(): string | undefined;
  /**
   * What ends the file's name after the problem's slug and its dot (`fileEnding`, src/text/languages.ts): the extension of the
   * language asked for as its row gives it, without the dot — `py`, `java` —, or LeetCode's slug of the language and the extension
   * for one that shares it with another and is not the first of them — `pythondata.py`, `postgresql.sql` (BACKLOG P2-80). The
   * seam is told no more of the language than that: a file that exists already is opened whatever language it was written in.
   * Never checked: the slug is made safe for a path, the ending is not.
   */
  fileEnding: string;
  /**
   * What is at `path`: nothing, an empty file (zero bytes), a file with content, or a folder (BACKLOG P2-33). Nothing at
   * the path is no failure.
   */
  whatIsAt(path: string): Promise<PathKind>;
  /**
   * Writes `content` to a new file at `path`, creating the folder when it does not exist. It must not overwrite:
   * when something is at `path` already, it rejects with an error whose `code` is `'EEXIST'` — and with that
   * code for nothing else, because the seam takes it as "something is at `path` now". An error made while the
   * folder is created arrives without it.
   */
  writeFile(path: string, content: string): Promise<void>;
  /**
   * Writes `content` into the empty file at `path` without writing over a byte (BACKLOG P2-33): when the file holds something
   * by now, it rejects with an error whose `code` is `'EEXIST'`, which the seam takes as it takes that of `writeFile`.
   */
  fillEmptyFile(path: string, content: string): Promise<void>;
  /** Shows the file at `path` in an editor. */
  openFile(path: string): Promise<unknown>;
  /** Runs `task` under a progress indicator and settles when it is done. */
  withProgress(task: ProgressTask): Thenable<void>;
  showErrorMessage(message: string): unknown;
  showInformationMessage(message: string): unknown;
}

/**
 * True when `error` carries Node's error `code`: as `EEXIST` from a write of the seam's that found something at the path, and as
 * `ENOENT` or `ENOTDIR` from a look of the disk's that found nothing (`whatIsAt`, src/problemFileDisk.ts). Exported for both, so
 * that the disk keeps no copy of its own (BACKLOG P2-34).
 */
export function hasCode(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === code;
}

/**
 * Put `problem` — the one the user picked — into its own file and show the file: the folder is the one
 * `deps.folder()` names, and the file is `solutionFileName` of the problem, ending in what `deps.fileEnding`
 * gives. A file with content is opened and left as it is, without asking LeetCode; a folder at the path is reported by a
 * message that names it, and nothing is opened (BACKLOG P2-33). Otherwise the problem is fetched, written — to a new file, or
 * into the empty file that is there, without writing over a byte — as a picked one is inserted (the description in the comments
 * of its language and the starter code), and the file is opened — and the message says so when the problem came in another language than
 * the one asked for (BACKLOG P2-301).
 *
 * Without a folder there is an error message and no request. A failed fetch, write or open is reported as
 * `Error: <message>` — after a failed fetch or write nothing new is on disk (an empty file stays empty, unless a write
 * into it stopped part-way, as on a full disk), after a failed open the new file stays as it was written. A file that turns up between the test and the write is no failure: it is opened like an
 * existing one, not written over. Whatever fails — a dependency that throws included — is reported; the seam
 * does not reject.
 */
export async function createProblemFile<TProblem extends ProblemFileIdentity>(
  problem: TProblem,
  deps: ProblemFileDeps<TProblem>,
): Promise<void> {
  // One try around everything: whatever a dependency throws is reported, and nothing escapes the seam
  try {
    // Asked first: without a folder there is no file to look for and nothing to ask LeetCode for
    const folder = deps.folder();
    if (folder === undefined) {
      deps.showErrorMessage(NO_FOLDER_MESSAGE);
      return;
    }
    const name = solutionFileName(problem.problemNumber, problem.titleSlug, deps.fileEnding);
    const file = join(folder, name);
    const openExisting = async (): Promise<void> => {
      await deps.openFile(file);
      deps.showInformationMessage(`${name} already exists: it was opened, not changed.`);
    };

    // Asked before LeetCode is: a file with content is opened without a request, and a folder is reported, not opened. An empty
    // file is filled as a new one (BACKLOG P2-33, a human's decision)
    const found = await deps.whatIsAt(file);
    if (found === 'folder') {
      deps.showErrorMessage(folderInTheWayMessage(file));
      return;
    }
    if (found === 'file') {
      await openExisting();
      return;
    }
    const empty = found === 'empty';

    await deps.withProgress(async (progress) => {
      progress.report({ increment: 0, message: 'Connecting to LeetCode...' });
      const fetched = await deps.fetchProblem(problem);
      progress.report({ increment: 50, message: 'Problem fetched, creating the file...' });
      try {
        await (empty ? deps.fillEmptyFile : deps.writeFile)(file, formatProblemContent(fetched));
      } catch (error) {
        // Something is at the path since the test above, a request ago — or, in the empty file, something was written
        if (!hasCode(error, 'EEXIST')) {
          throw error;
        }
        await openExisting();
        return;
      }
      await deps.openFile(file);
      progress.report({ increment: 100, message: 'Done!' });
      // BACKLOG P2-301. Of a problem that came in another language than the one asked for (BACKLOG P2-60), the message says so: the starter
      // alone did before
      const otherLanguage = otherLanguageNote(fetched);
      deps.showInformationMessage(`${empty ? `Filled the empty ${name}` : `Created ${name}`} with ${fetched.title} (${fetched.difficulty})${otherLanguage === '' ? '.' : `. ${otherLanguage}.`}`);
    });
  } catch (error) {
    deps.showErrorMessage(`Error: ${error instanceof Error ? error.message : String(error)}`);
  }
}
