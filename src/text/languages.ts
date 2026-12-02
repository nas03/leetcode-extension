// The languages a problem can be written in (BACKLOG P1-1), so that the extension need not write Python3 alone: the table of
// them — LeetCode's slug, the languages VS Code gives documents written in it, the extension of its files and the syntax of
// its comments — and the choice between them: what the setting `leetcode.language` says, with the language of the editor the
// problem goes into. Pure: no I/O, no `vscode` import.
// `formatProblemContent` (`src/text/python.ts`) writes a problem's description in the comments of its row (P1-1b), and the crawler
// fetches the starter code of the language it is asked for (P1-1c) — or, LeetCode offering none in it, in the one language sharing its
// file that LeetCode offers, from a row a file's language names (`languageToWrite`, BACKLOG P2-60). `LeetCode: Fetch Problem` reads the setting when the command
// runs, chooses with `problemLanguage` and hands the crawler the language it chose (P1-1d), and so does `Fetch Daily Problem`
// (P1-1e); so does `New Problem File`, asked with no editor, so that `auto` is Python3 there (P1-1f). What a command's message says of a
// problem that came in another language than the one asked for is `otherLanguageNote` (BACKLOG P2-301).

/**
 * The syntax of the comments a language writes a problem's description in (`formatProblemContent` builds them from it): a raw
 * string literal on a line of its own, as Python's docstring is; a block comment from `open` to `close`; or a line comment whose
 * `prefix` starts every line. Inside a block comment the text's own closers are made harmless, and its `\u` escapes too where
 * `unicodeEscapes` is set: Java reads them before it sees a comment, and none of the others reads anything in one.
 */
export type CommentStyle =
  | { readonly kind: 'docstring' }
  | { readonly kind: 'block'; readonly open: string; readonly close: string; readonly unicodeEscapes?: true }
  | { readonly kind: 'line'; readonly prefix: string };

/** A language LeetCode offers starter code in and the extension writes a problem in. */
export interface ProblemLanguage {
  /** LeetCode's `langSlug`: what `codeSnippets` names a starter by, and the value of the setting `leetcode.language` that asks for it. */
  readonly slug: string;
  /** As LeetCode names it (`lang`, beside the slug), for a message that names the language. */
  readonly name: string;
  /**
   * The languages VS Code gives documents written in it (`TextDocument.languageId`). None for a language VS Code does not
   * tell from another: the four SQL dialects are `sql` to it, which is MySQL's here, and Pandas is `python`, Python3's.
   */
  readonly editorLanguages: readonly string[];
  /** The extension of a problem file written in it, without the dot. */
  readonly fileExtension: string;
  /** The comments its description is written in. */
  readonly comments: CommentStyle;
}

const DOCSTRING: CommentStyle = { kind: 'docstring' };
const BLOCK: CommentStyle = { kind: 'block', open: '/*', close: '*/' };
/** Java's block comment: Java reads `\u` escapes even inside comments (JLS 3.3), so the description's are made harmless. */
const JAVA_BLOCK: CommentStyle = { kind: 'block', open: '/*', close: '*/', unicodeEscapes: true };
const SLASHES: CommentStyle = { kind: 'line', prefix: '//' };
const HASH: CommentStyle = { kind: 'line', prefix: '#' };
const DASHES: CommentStyle = { kind: 'line', prefix: '--' };

/** The value of the setting `leetcode.language` that leaves the choice to the editor: the setting's default. */
export const AUTO = 'auto';

/**
 * Python3: the language every problem was written in until P1-1, and the one a problem is written in when neither the setting
 * nor the editor names one.
 */
export const PYTHON: ProblemLanguage = { slug: 'python3', name: 'Python3', editorLanguages: ['python'], fileExtension: 'py', comments: DOCSTRING };

/**
 * The languages the extension supports, in the order the setting `leetcode.language` and the messages list them.
 *
 * The slugs and the names are LeetCode's, each held to a captured answer of LeetCode's (`src/test/unit/text/languages.test.ts`): the
 * five of problem 175 (`src/test/unit/responses/combine-two-tables.json`) since P1-1a, the other fourteen since BACKLOG P2-59, to the
 * captures of 2026-11-30 beside it (`live-two-sum.json`, `live-word-frequency.json`). Up to P2-59 the fourteen were written from what
 * LeetCode was known to send: were one wrong, a problem LeetCode does offer in that language would be reported as having none.
 *
 * Not among them, although those captures show LeetCode offering them: `python` — a second Python, which VS Code's `python` gives
 * Python3's row here, so the editor could not tell the two apart —, PHP, Scala, Elixir, Erlang and Racket. P2-59's decision leaves
 * them out: nothing asks for them, and a row joins the table by an item of its own, with the setting's list and README's.
 *
 * The order tells the files of the languages that share an extension apart (BACKLOG P2-80, `fileEnding`): the first of them keeps
 * the name by the extension alone, because a file of that extension is what VS Code gives to it under `auto` — `python` is Python3's
 * and `sql` is MySQL's —, and every other says LeetCode's slug of itself before the extension.
 */
export const LANGUAGES: readonly ProblemLanguage[] = [
  PYTHON,
  { slug: 'pythondata', name: 'Pandas', editorLanguages: [], fileExtension: 'py', comments: DOCSTRING },
  { slug: 'java', name: 'Java', editorLanguages: ['java'], fileExtension: 'java', comments: JAVA_BLOCK },
  { slug: 'cpp', name: 'C++', editorLanguages: ['cpp'], fileExtension: 'cpp', comments: BLOCK },
  { slug: 'c', name: 'C', editorLanguages: ['c'], fileExtension: 'c', comments: BLOCK },
  { slug: 'csharp', name: 'C#', editorLanguages: ['csharp'], fileExtension: 'cs', comments: BLOCK },
  { slug: 'javascript', name: 'JavaScript', editorLanguages: ['javascript', 'javascriptreact'], fileExtension: 'js', comments: BLOCK },
  { slug: 'typescript', name: 'TypeScript', editorLanguages: ['typescript', 'typescriptreact'], fileExtension: 'ts', comments: BLOCK },
  { slug: 'golang', name: 'Go', editorLanguages: ['go'], fileExtension: 'go', comments: SLASHES },
  { slug: 'kotlin', name: 'Kotlin', editorLanguages: ['kotlin'], fileExtension: 'kt', comments: SLASHES },
  { slug: 'swift', name: 'Swift', editorLanguages: ['swift'], fileExtension: 'swift', comments: SLASHES },
  { slug: 'rust', name: 'Rust', editorLanguages: ['rust'], fileExtension: 'rs', comments: SLASHES },
  { slug: 'dart', name: 'Dart', editorLanguages: ['dart'], fileExtension: 'dart', comments: SLASHES },
  { slug: 'ruby', name: 'Ruby', editorLanguages: ['ruby'], fileExtension: 'rb', comments: HASH },
  { slug: 'bash', name: 'Bash', editorLanguages: ['shellscript'], fileExtension: 'sh', comments: HASH },
  // With `#`, as LeetCode's own MySQL starter comments (in the capture): `--` opens a comment in MySQL only when a space follows
  { slug: 'mysql', name: 'MySQL', editorLanguages: ['sql'], fileExtension: 'sql', comments: HASH },
  { slug: 'mssql', name: 'MS SQL Server', editorLanguages: [], fileExtension: 'sql', comments: DASHES },
  { slug: 'postgresql', name: 'PostgreSQL', editorLanguages: [], fileExtension: 'sql', comments: DASHES },
  { slug: 'oraclesql', name: 'Oracle', editorLanguages: [], fileExtension: 'sql', comments: DASHES },
];

/** The language LeetCode names `slug` — the value of the setting that asks for it —, or undefined for any other text. Exact: the case counts. */
export function languageBySlug(slug: string): ProblemLanguage | undefined {
  return LANGUAGES.find(language => language.slug === slug);
}

/**
 * The language of the table that `editorLanguage` names — the `languageId` of the document the problem goes into —, or
 * undefined when none does: `plaintext` for one, or a language the table does not hold.
 */
export function languageByEditor(editorLanguage: string): ProblemLanguage | undefined {
  return LANGUAGES.find(language => language.editorLanguages.includes(editorLanguage));
}

/**
 * What the setting `leetcode.language` and the language of an editor decide between: a language to write the problem in, or
 * a value of the setting that names none the extension supports.
 */
export type LanguageChoice =
  | { readonly language: ProblemLanguage }
  | { readonly unsupported: string };

/**
 * The language a problem is written in, from what the setting `leetcode.language` holds (`setting`, as VS Code holds it) and
 * the language VS Code gives the document of the editor the problem goes into (`editorLanguage`; `undefined` without an editor).
 *
 * A setting that names a language of the table — by LeetCode's slug, exactly — decides alone, whatever the editor's. `auto`
 * (the setting's default) leaves it to the editor: the language of the table that VS Code's language belongs to, and Python3
 * when none does — without an editor (when a problem's own file is made), and for a document in a language that names no row
 * (`plaintext` for one). A setting that is not a string — unset, or of another type in settings.json — is the default. Any other
 * string names no language the extension supports and is handed back as it was set: nothing is then written in a language
 * nobody asked for.
 */
export function problemLanguage(setting: unknown, editorLanguage: string | undefined): LanguageChoice {
  if (typeof setting === 'string' && setting !== AUTO) {
    const named = languageBySlug(setting);
    return named === undefined ? { unsupported: setting } : { language: named };
  }
  const ofEditor = editorLanguage === undefined ? undefined : languageByEditor(editorLanguage);
  return { language: ofEditor ?? PYTHON };
}

/**
 * Shown when the setting `leetcode.language` names no language the extension supports: it names the value as it was set, and
 * the values that are supported.
 */
export function unsupportedLanguageMessage(value: string): string {
  return `"leetcode.language" is set to "${value}", which this extension does not support. Set it to "${AUTO}" or to one of: ${LANGUAGES.map(language => language.slug).join(', ')}.`;
}

/**
 * Whether `language` is Python: Python3 and Pandas, the two rows whose starter code is Python. LeetCode ships the class definition
 * of a tree or a linked-list problem as comments in a Python starter alone (`uncommentClassDefinitions`), and the text that makes
 * a starter run is Python's (`runnableCode`, `src/text/runnable.ts`); the crawler does both to a Python starter and to no other
 * (BACKLOG P1-1c). The two are the rows whose description is a docstring, which Python alone has.
 */
export function isPython(language: ProblemLanguage): boolean {
  return language.comments.kind === 'docstring';
}

/**
 * What ends the name of a file a problem is written in `language`, after LeetCode's number of the problem, its own slug and the dot
 * (`solutionFileName`, src/problemFile.ts): the extension of the language when the language is the first of the table with that
 * extension, alone among them or not; otherwise LeetCode's slug of the language and the extension (BACKLOG P2-80). So no two languages
 * name one file: Python3's is `1-two-sum.py` and Pandas' `1-two-sum.pythondata.py`, MySQL's `175-combine-two-tables.sql` and
 * PostgreSQL's `175-combine-two-tables.postgresql.sql`. Up to P2-80 a file was named by the extension alone, and the languages that
 * share one shared a file: one made in MySQL was opened for PostgreSQL, and PostgreSQL's starter was not to be had while it was there.
 */
export function fileEnding(language: ProblemLanguage): string {
  const first = LANGUAGES.find(row => row.fileExtension === language.fileExtension);
  // By the slug and not by the row itself: a copy of a row is as much the language as the row is
  return first?.slug === language.slug ? language.fileExtension : `${language.slug}.${language.fileExtension}`;
}

/**
 * The language a problem is written in, from the language asked for (`language`, a row of the table) and the languages LeetCode offers a
 * starter in (`offered`: LeetCode's `langSlug`s) — BACKLOG P2-60. The language asked for when it is among them. Otherwise, from a language
 * that VS Code names a file by (`editorLanguages`: Python3 for a `python` file and MySQL for a `sql` file, which is what `auto` asks for
 * there), the one other language that shares its file extension when LeetCode offers exactly one — Pandas for Python3; MS SQL Server,
 * PostgreSQL or Oracle for MySQL —, since the file holds that one as well and nobody chose among them. Otherwise undefined: two or more of
 * the file's languages offered is nobody's choice either, and the crawler reports the language asked for.
 *
 * A language only the setting can name — Pandas and three of the four SQL dialects, which VS Code gives no file — is never swapped for
 * another: it was named. The crawler cannot tell a setting that names Python3 or MySQL from `auto`, which asks for them for their files:
 * both are served alike.
 */
export function languageToWrite(language: ProblemLanguage, offered: readonly string[]): ProblemLanguage | undefined {
  if (offered.includes(language.slug)) {
    return language;
  }
  if (language.editorLanguages.length === 0) {
    return undefined;
  }
  // By the slug and not by the row itself, as `fileEnding` reads it: a copy of a row is as much the language as the row is
  const ofSameFile = LANGUAGES.filter(row => row.fileExtension === language.fileExtension && row.slug !== language.slug && offered.includes(row.slug));
  return ofSameFile.length === 1 ? ofSameFile[0] : undefined;
}

/**
 * What a command's message says of a problem that came in another language than the one asked for (BACKLOG P2-301): `LeetCode has no
 * Python3 starter for it, so it came in Pandas` — the languages as LeetCode names them (`name`) —, for a problem whose `askedLanguage`
 * (the language `fetchProblem` was asked for) is another than its `language` (the one it is written in), which `languageToWrite` brings
 * about (BACKLOG P2-60); and an empty string for every other problem: one asked for in the language it is written in, and one built
 * without saying which was asked for — a test's. A message puts it after its own sentence: the two seams' messages differ in whether
 * theirs ends in a full stop.
 */
export function otherLanguageNote(problem: { readonly language: string; readonly askedLanguage?: string }): string {
  const { askedLanguage, language } = problem;
  if (askedLanguage === undefined || askedLanguage === language) {
    return '';
  }
  return `LeetCode has no ${languageBySlug(askedLanguage)?.name ?? askedLanguage} starter for it, so it came in ${languageBySlug(language)?.name ?? language}`;
}
