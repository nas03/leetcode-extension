/**
 * Drives `newProblemFile` — what "LeetCode: New Problem File" runs once a problem is picked — inside VS Code: with the
 * real crawler on a transport that answers like LeetCode and never leaves the machine, the real disk in a folder of the
 * test's own under the system's temporary directory, the real editor and VS Code's own progress. Nothing here reaches
 * LeetCode or waits for user input (CLAUDE.md, "UI seam"); the messages are recorded, not shown. The last two suites drive the setting (BACKLOG P1-9e) and the command itself, with
 * the list it shows (P1-9f). The language the problem is written in (BACKLOG P1-1f) is driven at the end of the first suite, through
 * `newProblemFile`, and in the last three specs of the last suite, through the command — the last of them with the setting as VS Code holds it.
 */
import * as assert from 'assert';
import { mkdtemp, mkdir, readdir, readFile, realpath, symlink, writeFile } from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import type { ProblemSelection } from '../../fetchAndInsert';
import { LeetCodeCrawler } from '../../leetcodeCrawler';
import type { LeetCodeProblem } from '../../leetcodeCrawler';
import { FAVOURITES_STORE_KEY, FavouritesStore } from '../../favourites';
import { NewFileCommandDeps, newProblemFile, pickAndNewProblemFile } from '../../newFile';
import { PickCrawler } from '../../pickProblem';
import { realPath } from '../../problemFileDisk';
import { asVSCodeWritesIt, inLineEndingsOf, removeFolder } from './everyOS';
import { FakeList } from './fakeList';
import { openUntitled } from './untitled';
import { AUTO, unsupportedLanguageMessage } from '../../text/languages';
import { formatProblemContent } from '../../text/python';
import { noWait } from '../unit/fixtures';
import { capturedDifficulties, capturedPaidOnly } from '../unit/capturedList';

// BACKLOG P1-1f. The first suites and the first specs of the last give no reader of `leetcode.language`, so the command's own reads VS
// Code, where the setting is at `auto` unless a test wrote it. The last spec writes one, and the teardown of its suite puts it back: a
// run stopped in between would leave it in the profile the runs share, and the next run would name every file by it. So the run starts
// from the default, whatever an earlier run left. `pickProblem.test.ts` and `daily.test.ts` have one too, and in one run they repeat
// each other. (`suiteSetup` is this interface's root hook: `before` is typed, and not defined here)
suiteSetup(async () => {
    await vscode.workspace.getConfiguration('leetcode').update('language', undefined, vscode.ConfigurationTarget.Global);
});

/**
 * The problem the QuickPick hands over: LeetCode's number, the title and LeetCode's own slug — which is not the one
 * its title would give (`nameToSlug` makes "pascal-s-triangle" of it: CLAUDE.md, Gotchas).
 */
const pick: ProblemSelection = { problemNumber: 118, problemName: "Pascal's Triangle", titleSlug: 'pascals-triangle' };

/** The file the pick names (P1-9a), written out: the specs below do not take the command's word for it. */
const name = '118-pascals-triangle.py';

/** `data` of LeetCode's answer to the problem query: a small problem. Not captured (src/test/unit/daily.test.ts). */
const problem = {
    question: {
        questionId: '118',
        title: "Pascal's Triangle",
        difficulty: 'Easy',
        content: '<p>Given an integer <code>numRows</code>, return the first numRows of Pascal\'s triangle.</p>',
        codeSnippets: [{ lang: 'Python3', langSlug: 'python3', code: 'class Solution:\n    def generate(self, numRows: int) -> List[List[int]]:\n        ' }],
        // A field the query asks for since BACKLOG P1-10a. Not captured either
        topicTags: [{ name: 'Array' }, { name: 'Dynamic Programming' }],
    },
};

/**
 * What a new file holds, as `formatProblemContent` writes it (src/test/unit/text/python.test.ts): the docstring — its
 * header names the topics and the URL too (BACKLOG P1-10b) —, a blank line, the starter code.
 */
const content = [
    'r"""',
    "Pascal's Triangle",
    'LeetCode 118 - Difficulty: Easy',
    'Topics: Array, Dynamic Programming',
    'URL: https://leetcode.com/problems/pascals-triangle/',
    '',
    "Given an integer 'numRows', return the first numRows of Pascal's triangle.",
    '"""',
    '',
    'class Solution:',
    '    def generate(self, numRows: int) -> List[List[int]]:',
    '        ',
    '',
].join('\n');

/** What the user may have written into the file by the time the command finds it again. */
const solution = 'class Solution:\n    def generate(self, numRows: int) -> List[List[int]]:\n        return []\n';

/**
 * `data` of an answer to the problem query with Java's starter alone (BACKLOG P1-1f): the same problem. Asked for Python3, the
 * crawler finds no starter in it and reports the problem as having none. Not captured either.
 */
const javaProblem = {
    question: {
        ...problem.question,
        codeSnippets: [{ lang: 'Java', langSlug: 'java', code: 'class Solution {\n    public List<List<Integer>> generate(int numRows) {\n        ' }],
    },
};

/** The file the pick names when it is written in Java (P1-1f), written out. */
const javaName = '118-pascals-triangle.java';

/** What that file holds: the description in a block comment, a blank line, the starter code (src/test/unit/text/comments.test.ts). */
const javaContent = [
    '/*',
    "Pascal's Triangle",
    'LeetCode 118 - Difficulty: Easy',
    'Topics: Array, Dynamic Programming',
    'URL: https://leetcode.com/problems/pascals-triangle/',
    '',
    "Given an integer 'numRows', return the first numRows of Pascal's triangle.",
    '*/',
    '',
    'class Solution {',
    '    public List<List<Integer>> generate(int numRows) {',
    '        ',
    '',
].join('\n');

/**
 * `data` of an answer to the problem query with PostgreSQL's starter alone (BACKLOG P2-80): the same problem, as a command asked
 * for PostgreSQL finds it. Not captured either.
 */
const postgresqlProblem = {
    question: {
        ...problem.question,
        codeSnippets: [{ lang: 'PostgreSQL', langSlug: 'postgresql', code: '-- Write your PostgreSQL query statement below\n\nselect 1;' }],
    },
};

/** The file the pick names when it is written in PostgreSQL (P2-80): a language that shares its extension says itself before it. */
const postgresqlName = '118-pascals-triangle.postgresql.sql';

/** What that file holds: the description in line comments, a blank line, the starter code (src/test/unit/text/comments.test.ts). */
const postgresqlContent = [
    "-- Pascal's Triangle",
    '-- LeetCode 118 - Difficulty: Easy',
    '-- Topics: Array, Dynamic Programming',
    '-- URL: https://leetcode.com/problems/pascals-triangle/',
    '--',
    "-- Given an integer 'numRows', return the first numRows of Pascal's triangle.",
    '',
    '-- Write your PostgreSQL query statement below',
    '',
    'select 1;',
    '',
].join('\n');

/**
 * `data` of an answer to the problem query with Pandas' starter alone (BACKLOG P2-301): the same problem, as LeetCode offers a
 * database problem it has no Python3 starter for. Asked for Python3 — the setting at `auto` —, the problem comes in Pandas (BACKLOG
 * P2-60). Not captured either.
 */
const pandasProblem = {
    question: {
        ...problem.question,
        codeSnippets: [{ lang: 'Pandas', langSlug: 'pythondata', code: 'import pandas as pd\n\ndef generate(numRows: int) -> pd.DataFrame:\n    ' }],
    },
};

/** What the file holds in Pandas: the description in a docstring, as Python3's is, a blank line, Pandas' starter code with its line of spaces. */
const pandasContent = [
    'r"""',
    "Pascal's Triangle",
    'LeetCode 118 - Difficulty: Easy',
    'Topics: Array, Dynamic Programming',
    'URL: https://leetcode.com/problems/pascals-triangle/',
    '',
    "Given an integer 'numRows', return the first numRows of Pascal's triangle.",
    '"""',
    '',
    'import pandas as pd',
    '',
    'def generate(numRows: int) -> pd.DataFrame:',
    '    ',
    '',
].join('\n');

/**
 * "Pascal's Triangle" as a problem the crawler resolved with — what the answer `problem` above builds —, for a crawler of the
 * test's. Python3 whatever language the command asked for: the answer is the test's, and what the command asked for is read off
 * the file's name.
 */
const resolved: LeetCodeProblem = {
    title: "Pascal's Triangle",
    description: "Given an integer 'numRows', return the first numRows of Pascal's triangle.",
    difficulty: 'Easy',
    codeSnippet: 'class Solution:\n    def generate(self, numRows: int) -> List[List[int]]:\n        ',
    problemNumber: 118,
    topics: ['Array', 'Dynamic Programming'],
    url: 'https://leetcode.com/problems/pascals-triangle/',
    showHeader: true,
    language: 'python3',
};

/** One request as the crawler sent it. */
interface Request {
    query: string;
    variables: Record<string, unknown>;
}

/** What the command was asked to show. */
interface Shown {
    information: string[];
    errors: string[];
    /** What a progress of the test's own was asked to report. */
    progress: { increment?: number; message?: string }[];
}

function nothingShown(): Shown {
    return { information: [], errors: [], progress: [] };
}

/** A crawler whose transport records every request, runs `meanwhile` and then answers like LeetCode — with `answer` to the problem query. */
function crawlerOn(requests: Request[], meanwhile: () => Promise<void> = async () => undefined, answer = problem): LeetCodeCrawler {
    return new LeetCodeCrawler({
        transport: async (query, variables) => {
            requests.push({ query, variables });
            await meanwhile();
            return { data: answer };
        },
    });
}

/** A crawler that never reaches LeetCode: it records the language it was asked for in `asked` and resolves with `resolved`. */
function crawlerAskedIn(asked: (string | undefined)[]): Pick<LeetCodeCrawler, 'fetchProblem'> {
    return {
        fetchProblem: async (_number, _name, _slug, language) => {
            asked.push(language);
            return resolved;
        },
    };
}

/** `deps` that record the messages instead of showing them. The progress is VS Code's own, as the command shows it. */
function recording(shown: Shown): NewFileCommandDeps {
    return {
        showErrorMessage: (message) => { shown.errors.push(message); },
        showInformationMessage: (message) => { shown.information.push(message); },
    };
}

suite('newProblemFile', () => {
    // The disk is the real one, so every file goes into a folder of the test's own
    let root: string;
    setup(async () => {
        root = await mkdtemp(path.join(os.tmpdir(), 'leetcode-new-file-'));
    });
    // The editors first: they show the files that the next line deletes
    teardown(async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
        await removeFolder(root);
    });

    /** The folder of the problem files for a spec, created: `leetcode` in the test's folder, as the command's default names it. */
    async function emptyFolder(): Promise<string> {
        const folder = path.join(root, 'leetcode');
        await mkdir(folder);
        return folder;
    }

    /** `deps` that put the file into `folder` and record the messages. */
    function inFolder(folder: string, shown: Shown): NewFileCommandDeps {
        return { ...recording(shown), folder: () => folder };
    }

    /**
     * What the editors showing the file show: one text per editor. Read once the command has returned, so after its
     * own `showTextDocument` resolved: the editor was listed by then in every run here (VS Code 1.148.0). If a run
     * ever reads none, wait for `onDidChangeVisibleTextEditors` here.
     */
    function showing(file: string): string[] {
        return vscode.window.visibleTextEditors.filter(editor => editor.document.uri.fsPath === asVSCodeWritesIt(file)).map(editor => editor.document.getText());
    }

    test("puts the picked problem into a new file — named after LeetCode's own slug — and shows the file", async () => {
        // Not there before: the command makes the folder and the file
        const folder = path.join(root, 'leetcode');
        const file = path.join(folder, name);
        const shown = nothingShown();
        const requests: Request[] = [];

        await newProblemFile(crawlerOn(requests), pick, inFolder(folder, shown));

        // LeetCode was asked by its own slug, not by the one the title would give
        assert.deepStrictEqual(requests.map(request => request.variables), [{ titleSlug: 'pascals-triangle' }]);
        assert.strictEqual(await readFile(file, 'utf8'), content);
        // Shown in an editor, as it is on disk
        assert.deepStrictEqual(showing(file), [content]);
        assert.deepStrictEqual(shown.information, [`Created ${name} with Pascal's Triangle (Easy).`]);
        assert.deepStrictEqual(shown.errors, []);
    });

    // BACKLOG P2-301. LeetCode's answer offers Pandas' starter alone and the setting is at `auto`, Python3: the problem comes in Pandas (BACKLOG
    // P2-60), in a file named as Python3's, and the message says so — before it the starter alone did
    test('says when the problem came in another language than the one asked for', async () => {
        const folder = await emptyFolder();
        const file = path.join(folder, name);
        const shown = nothingShown();

        await newProblemFile(crawlerOn([], undefined, pandasProblem), pick, inFolder(folder, shown));

        assert.strictEqual(await readFile(file, 'utf8'), pandasContent);
        assert.deepStrictEqual(shown.information, [`Created ${name} with Pascal's Triangle (Easy). LeetCode has no Python3 starter for it, so it came in Pandas.`]);
        assert.deepStrictEqual(shown.errors, []);
    });

    test('opens a file that exists already, leaves it as it is and does not ask LeetCode', async () => {
        const folder = await emptyFolder();
        const file = path.join(folder, name);
        await writeFile(file, solution);
        const shown = nothingShown();
        const requests: Request[] = [];

        await newProblemFile(crawlerOn(requests), pick, inFolder(folder, shown));

        assert.deepStrictEqual(requests, []);
        assert.strictEqual(await readFile(file, 'utf8'), solution);
        assert.deepStrictEqual(showing(file), [solution]);
        assert.deepStrictEqual(shown.information, [`${name} already exists: it was opened, not changed.`]);
        assert.deepStrictEqual(shown.errors, []);
    });

    // BACKLOG P2-33, a human's decision: an empty file is filled as a new one; a folder at the path is reported, not opened
    test('fills an empty file at the path with the problem, and shows it', async () => {
        const folder = await emptyFolder();
        const file = path.join(folder, name);
        await writeFile(file, '');
        const shown = nothingShown();
        const requests: Request[] = [];

        await newProblemFile(crawlerOn(requests), pick, inFolder(folder, shown));

        assert.strictEqual(requests.length, 1);
        assert.strictEqual(await readFile(file, 'utf8'), content);
        assert.deepStrictEqual(showing(file), [content]);
        assert.deepStrictEqual(shown.information, [`Filled the empty ${name} with Pascal's Triangle (Easy).`]);
        assert.deepStrictEqual(shown.errors, []);
    });

    // BACKLOG P2-271, a human's decision: filled on disk, an empty file open with unsaved edits would change under the edits — a save then
    // meets VS Code's "file is newer" conflict. So it is shown and reported as an existing file: nothing is fetched or written
    test('an empty file open with unsaved edits is shown with them and reported as existing: nothing is fetched or written', async () => {
        const folder = await emptyFolder();
        const file = path.join(folder, name);
        await writeFile(file, '');
        const editor = await vscode.window.showTextDocument(vscode.Uri.file(file));
        assert.ok(await editor.edit(edit => edit.insert(new vscode.Position(0, 0), solution)), 'the unsaved edit');
        assert.ok(editor.document.isDirty, 'the premise: the document has unsaved edits');
        // Another file in front, so that the command's showing it is what puts it there. Up to BACKLOG P2-201c it was opened with no
        // language, which VS Code answers with `plaintext` [executed 2026-12-02, VS Code 1.148.0]: the helper takes a language, and is asked
        // for that one — by a name, for the suite's reading takes a literal language from `LANGUAGES` alone (src/test/unit/suiteUntitled.test.ts)
        const languageId = 'plaintext';
        await vscode.window.showTextDocument(await openUntitled(languageId, 'other'));
        const shown = nothingShown();
        const requests: Request[] = [];

        await newProblemFile(crawlerOn(requests), pick, inFolder(folder, shown));

        assert.deepStrictEqual(requests, []);
        assert.strictEqual(await readFile(file, 'utf8'), '');
        // The edit takes the document's line ending, CRLF on Windows (INFRA-211)
        assert.deepStrictEqual(showing(file), [inLineEndingsOf(editor.document, solution)]);
        assert.strictEqual(vscode.window.activeTextEditor?.document.uri.fsPath, asVSCodeWritesIt(file));
        assert.deepStrictEqual(shown.information, [`${name} already exists: it was opened, not changed.`]);
        assert.deepStrictEqual(shown.errors, []);
    });

    // The control of the spec above: open, but with no unsaved edits, the empty file is filled as one that is closed (P2-33)
    test('an empty file open with no unsaved edits is filled with the problem, and shown', async () => {
        const folder = await emptyFolder();
        const file = path.join(folder, name);
        await writeFile(file, '');
        await vscode.window.showTextDocument(vscode.Uri.file(file));
        const shown = nothingShown();
        const requests: Request[] = [];

        await newProblemFile(crawlerOn(requests), pick, inFolder(folder, shown));

        assert.strictEqual(requests.length, 1);
        assert.strictEqual(await readFile(file, 'utf8'), content);
        assert.strictEqual(vscode.window.activeTextEditor?.document.uri.fsPath, asVSCodeWritesIt(file));
        assert.deepStrictEqual(shown.information, [`Filled the empty ${name} with Pascal's Triangle (Easy).`]);
        assert.deepStrictEqual(shown.errors, []);
    });

    // BACKLOG P2-331. Up to it the command found the open document by the path's exact spelling: `hasUnsavedEdits` (src/newFile.ts) compared
    // `Uri.file(path)` with the document's URI, so a folder named through a link to it — or in another case on a disk that ignores case — named
    // another file, and the empty file was filled under the edits, as before P2-271. Here one folder has two spellings, itself and a link to it
    // beside it: the document is opened by one and the command's path is spelled by the other, each way round. BACKLOG P2-423, a human's
    // decision of 2026-12-04: a file with content is shown as an empty one is — the document open with the edits, not a second, clean one of
    // the file — so the rows are the file's two kinds, empty and with content
    for (const [holds, onDisk] of [['an empty file', ''], ['a file with content', content]] as const) {
        for (const [documentBy, commandBy] of [['the folder itself', 'the link to it'], ['the link to it', 'the folder itself']] as const) {
            test(`${holds} open with unsaved edits, its document spelled through ${documentBy} and the command's path through ${commandBy}: shown with them, reported as existing, nothing fetched or written`, async () => {
                // A junction on Windows: a link to a folder needs no privilege there (ignored on the other systems)
                const real = path.join(root, 'real');
                const link = path.join(root, 'link');
                await mkdir(path.join(real, 'leetcode'), { recursive: true });
                await symlink(real, link, 'junction');
                const spelled = { 'the folder itself': path.join(real, 'leetcode', name), 'the link to it': path.join(link, 'leetcode', name) };
                const file = spelled[documentBy];
                const lookedFor = spelled[commandBy];
                await writeFile(file, onDisk);
                const editor = await vscode.window.showTextDocument(vscode.Uri.file(file));
                // The unsaved edit at the document's end: into the empty file from its first line, into a file with content under the starter
                assert.ok(await editor.edit(edit => edit.insert(new vscode.Position(editor.document.lineCount - 1, 0), solution)), 'the unsaved edit');
                assert.ok(editor.document.isDirty, 'the premise: the document has unsaved edits');
                // The premises of the spec: VS Code keeps the spelling the document was opened by, which is not the command's, and the disk knows the two as one file
                assert.strictEqual(editor.document.uri.toString(), vscode.Uri.file(file).toString(), 'the premise: the document is spelled as it was opened');
                assert.notStrictEqual(editor.document.uri.toString(), vscode.Uri.file(lookedFor).toString(), 'the premise: the command looks for another spelling');
                assert.strictEqual(await realpath(lookedFor), await realpath(file), 'the premise: one file on the disk');
                // What the document holds: what is on the disk and the edit, in the document's line endings — an empty document takes the platform's,
                // CRLF on Windows (INFRA-211); a file with content keeps those it was written with
                const typed = inLineEndingsOf(editor.document, `${onDisk}${solution}`);
                // Another file in front, so that the command's showing the document is what puts it there, as the spec of P2-271 has it: with the
                // document left in front from its own opening, a command that showed nothing at all passed these rows (BACKLOG P2-423's review)
                const languageId = 'plaintext';
                await vscode.window.showTextDocument(await openUntitled(languageId, 'other'));
                assert.deepStrictEqual(showing(file), [], 'the premise: no editor shows the file');
                const shown = nothingShown();
                const requests: Request[] = [];

                await newProblemFile(crawlerOn(requests), pick, inFolder(path.dirname(lookedFor), shown));

                assert.deepStrictEqual(requests, []);
                assert.strictEqual(await readFile(file, 'utf8'), onDisk);
                // Shown with the edits: the editor in front is the document's own. VS Code makes a document of each spelling of a file's path [executed
                // 2026-12-03, VS Code 1.149.0: shown by the other spelling, the file opened a second time — clean, empty, in front — while the one with
                // the edits was open still; 2026-12-05, the same version, a file with content: a second document holding what is on the disk, in front,
                // and the one with the edits in no visible editor (BACKLOG P2-423)], so one document of the file is looked for among all that are
                // open, as the command tells one: by the real path
                const realFile = await realPath(file);
                const found = await Promise.all(vscode.workspace.textDocuments.map(async document => (await realPath(document.uri.fsPath)) === realFile ? document : null));
                const open = found.filter((document): document is vscode.TextDocument => document !== null);
                assert.deepStrictEqual(open.map(document => document.uri.toString()), [editor.document.uri.toString()], 'the documents of the file that are open, by their URIs');
                assert.deepStrictEqual(open.map(document => document.getText()), [typed]);
                assert.deepStrictEqual(showing(file), [typed]);
                assert.strictEqual(vscode.window.activeTextEditor?.document.uri.toString(), editor.document.uri.toString(), 'the editor in front is the one with the edits');
                assert.deepStrictEqual(shown.information, [`${name} already exists: it was opened, not changed.`]);
                assert.deepStrictEqual(shown.errors, []);
            });
        }
    }

    /** The URIs of the documents of `file` that are open, in the order of `textDocuments`, told as the command tells one: by the real path. */
    async function documentsOf(file: string): Promise<vscode.TextDocument[]> {
        const realFile = await realPath(file);
        const found = await Promise.all(vscode.workspace.textDocuments.map(async document =>
            document.uri.scheme === 'file' && (await realPath(document.uri.fsPath)) === realFile ? document : null));
        return found.filter((document): document is vscode.TextDocument => document !== null);
    }

    /** One folder with two spellings, itself and a link to it beside it — a junction on Windows, which needs no privilege there. */
    async function twoSpellings(): Promise<Record<'the folder itself' | 'the link to it', string>> {
        const real = path.join(root, 'real');
        const link = path.join(root, 'link');
        await mkdir(path.join(real, 'leetcode'), { recursive: true });
        await symlink(real, link, 'junction');
        return { 'the folder itself': path.join(real, 'leetcode', name), 'the link to it': path.join(link, 'leetcode', name) };
    }

    // BACKLOG P2-464, a human's decision of 2026-12-07: the document open in VS Code is the one shown, whatever the spelling of its folder, clean
    // or with unsaved edits — a second document of one file is never opened. Up to it a file open with no unsaved edit through one spelling was
    // opened a second time by the command's other spelling: two clean documents, the command's in front [executed 2026-12-05, macOS arm64, VS
    // Code 1.149.0; BACKLOG P2-423's record]. With no edit at stake the file is what it is on the disk: one with content is opened, not changed,
    // and an empty one is filled, as a closed one is (P2-33) — in the document already open
    for (const [holds, onDisk] of [['an empty file', ''], ['a file with content', content]] as const) {
        for (const [documentBy, commandBy] of [['the folder itself', 'the link to it'], ['the link to it', 'the folder itself']] as const) {
            test(`${holds} open with no unsaved edits, its document spelled through ${documentBy} and the command's path through ${commandBy}: that document is shown, no second one opened`, async () => {
                const spelled = await twoSpellings();
                const file = spelled[documentBy];
                const lookedFor = spelled[commandBy];
                await writeFile(file, onDisk);
                const editor = await vscode.window.showTextDocument(vscode.Uri.file(file));
                assert.ok(!editor.document.isDirty, 'the premise: the document has no unsaved edits');
                assert.notStrictEqual(editor.document.uri.toString(), vscode.Uri.file(lookedFor).toString(), 'the premise: the command looks for another spelling');
                // Another file in front, so that the command's showing the document is what puts it there
                const languageId = 'plaintext';
                await vscode.window.showTextDocument(await openUntitled(languageId, 'other'));
                const shown = nothingShown();
                const requests: Request[] = [];

                await newProblemFile(crawlerOn(requests), pick, inFolder(path.dirname(lookedFor), shown));

                const filled = onDisk === '';
                assert.strictEqual(requests.length, filled ? 1 : 0);
                assert.strictEqual(await readFile(file, 'utf8'), content);
                const open = await documentsOf(file);
                assert.deepStrictEqual(open.map(document => document.uri.toString()), [editor.document.uri.toString()], 'the documents of the file that are open, by their URIs');
                assert.strictEqual(vscode.window.activeTextEditor?.document.uri.toString(), editor.document.uri.toString(), 'the editor in front is the document already open');
                // What it shows is what is on the disk: an empty file filled through the other spelling is read again by VS Code, 3 s at most
                // (BACKLOG P2-464's review: a document left empty, shown with "Filled", would meet the "file is newer" conflict at its save)
                const deadline = performance.now() + 3000;
                while (editor.document.getText() !== content && performance.now() < deadline) {
                    await new Promise(resolve => setTimeout(resolve, 50));
                }
                assert.strictEqual(editor.document.getText(), content, 'the document shown holds what is on the disk');
                assert.ok(!editor.document.isDirty, 'the document shown has no unsaved edits');
                assert.deepStrictEqual(shown.information, [filled ? `Filled the empty ${name} with Pascal's Triangle (Easy).` : `${name} already exists: it was opened, not changed.`]);
                assert.deepStrictEqual(shown.errors, []);
            });
        }
    }

    // BACKLOG P2-464: of two documents of the file already open, both clean — one by each spelling —, the first of `textDocuments` is shown, and no
    // third is opened; of two where one has unsaved edits, that one, whichever comes first
    for (const edited of [undefined, 'the folder itself', 'the link to it'] as const) {
        test(`two documents of a file with content open, one by each spelling of its folder, ${edited === undefined ? 'both clean' : `the one through ${edited} with unsaved edits`}: ${edited === undefined ? 'the first of textDocuments' : 'that one'} is shown, no third opened`, async () => {
            const spelled = await twoSpellings();
            await writeFile(spelled['the folder itself'], content);
            const editors = {
                'the folder itself': await vscode.window.showTextDocument(vscode.Uri.file(spelled['the folder itself'])),
                'the link to it': await vscode.window.showTextDocument(vscode.Uri.file(spelled['the link to it'])),
            };
            if (edited !== undefined) {
                const editor = await vscode.window.showTextDocument(editors[edited].document);
                assert.ok(await editor.edit(edit => edit.insert(new vscode.Position(editor.document.lineCount - 1, 0), solution)), 'the unsaved edit');
            }
            const before = await documentsOf(spelled['the folder itself']);
            assert.strictEqual(before.length, 2, 'the premise: two documents of the file are open');
            const expected = edited === undefined ? before[0] : editors[edited].document;
            const languageId = 'plaintext';
            await vscode.window.showTextDocument(await openUntitled(languageId, 'other'));
            const shown = nothingShown();
            const requests: Request[] = [];

            // The command's path spelled as the second of the two is: up to P2-464 the command showed that one, by its own spelling, of two clean
            const second = before[1].uri.toString() === editors['the folder itself'].document.uri.toString() ? 'the folder itself' : 'the link to it';
            await newProblemFile(crawlerOn(requests), pick, inFolder(path.dirname(spelled[second]), shown));

            assert.deepStrictEqual(requests, []);
            assert.strictEqual(await readFile(spelled['the folder itself'], 'utf8'), content);
            assert.deepStrictEqual((await documentsOf(spelled['the folder itself'])).map(document => document.uri.toString()), before.map(document => document.uri.toString()), 'no third document');
            assert.strictEqual(vscode.window.activeTextEditor?.document.uri.toString(), expected.uri.toString());
            assert.deepStrictEqual(shown.information, [`${name} already exists: it was opened, not changed.`]);
            assert.deepStrictEqual(shown.errors, []);
        });
    }

    test('reports a folder at the path by a message that names it, and opens and asks for nothing', async () => {
        const folder = await emptyFolder();
        const file = path.join(folder, name);
        await mkdir(file);
        const shown = nothingShown();
        const requests: Request[] = [];

        await newProblemFile(crawlerOn(requests), pick, inFolder(folder, shown));

        assert.deepStrictEqual(requests, []);
        assert.deepStrictEqual(shown.errors, [`A folder is where the problem's file should go: ${file}. Rename or move the folder, then run the command again.`]);
        assert.deepStrictEqual(shown.information, []);
        assert.deepStrictEqual(await readdir(file), []);
    });

    test('opens a file that appears while LeetCode is asked, and does not write over it', async () => {
        // The file was not there when the command looked; a second run of the command, or the user, makes it during the request
        const folder = await emptyFolder();
        const file = path.join(folder, name);
        const typed = 'what the user typed into the file in the meantime';
        const shown = nothingShown();
        const requests: Request[] = [];

        await newProblemFile(crawlerOn(requests, () => writeFile(file, typed)), pick, inFolder(folder, shown));

        assert.strictEqual(requests.length, 1);
        assert.strictEqual(await readFile(file, 'utf8'), typed);
        assert.deepStrictEqual(showing(file), [typed]);
        assert.deepStrictEqual(shown.information, [`${name} already exists: it was opened, not changed.`]);
        assert.deepStrictEqual(shown.errors, []);
    });

    test('when LeetCode cannot provide the problem, it reports the cause and leaves nothing on disk', async () => {
        const folder = path.join(root, 'leetcode');
        const shown = nothingShown();
        const crawler = new LeetCodeCrawler({ transport: async () => { throw new Error('Network Error'); }, wait: noWait });

        await newProblemFile(crawler, pick, inFolder(folder, shown));

        // Not even the folder: it is made when the file is written, after the problem was fetched
        assert.deepStrictEqual(await readdir(root), []);
        assert.deepStrictEqual(shown.errors, ['Error: Could not reach LeetCode (Network Error). Check your internet connection, then try again.']);
        assert.deepStrictEqual(shown.information, []);
    });

    test('when the folder cannot be created, it reports why instead of taking it for an existing file', async () => {
        // A file is where the folder should go. Node's error for that is EEXIST as well, the code that means "the file
        // is there now" to the seam (src/problemFileDisk.ts takes the code out of it)
        const folder = path.join(root, 'leetcode');
        await writeFile(folder, 'a file where the folder should go');
        const shown = nothingShown();
        const requests: Request[] = [];

        await newProblemFile(crawlerOn(requests), pick, inFolder(folder, shown));

        assert.deepStrictEqual(shown.errors, [`Error: EEXIST: file already exists, mkdir '${folder}'`]);
        assert.deepStrictEqual(shown.information, []);
    });

    test('with no folder — none open, the setting unset — it reports that and asks for nothing', async () => {
        // The state the test host starts in
        assert.strictEqual((vscode.workspace.workspaceFolders ?? []).length, 0);
        // And the setting at its default, which is what "unset" means here. A run killed between writing the setting and putting
        // it back leaves it in the profile the runs share (BACKLOG P2-36); without this line the file would go into that folder
        assert.strictEqual(vscode.workspace.getConfiguration('leetcode').get<unknown>('workspaceFolder'), '');
        const shown = nothingShown();
        const requests: Request[] = [];

        // No folder of the test's own: the command reads the setting and the workspace folders itself
        await newProblemFile(crawlerOn(requests), pick, recording(shown));

        assert.deepStrictEqual(requests, []);
        assert.deepStrictEqual(shown.errors, [
            'No folder to put the problem file in. Open a folder in VS Code, or set "leetcode.workspaceFolder" to an absolute path.',
        ]);
        assert.deepStrictEqual(shown.information, []);
    });

    test('asks LeetCode for the number and the title of the pick too, not for its slug alone', async () => {
        // A problem LeetCode does not have is reported under the number and the title the crawler was given
        const folder = await emptyFolder();
        const shown = nothingShown();
        const crawler = new LeetCodeCrawler({ transport: async () => ({ data: { question: null } }) });

        await newProblemFile(crawler, pick, inFolder(folder, shown));

        assert.deepStrictEqual(shown.errors, ['Error: LeetCode has no problem "Pascal\'s Triangle" (118). It may have been removed or renamed.']);
        assert.deepStrictEqual(shown.information, []);
        assert.deepStrictEqual(await readdir(folder), []);
    });

    // BACKLOG P1-1f. The language the problem is written in: the one the setting `leetcode.language` names, or, at `auto`, Python3 — no
    // editor is read, as nothing is inserted into one (`problemLanguage` with none, src/text/languages.ts). The file's name ends in the
    // extension of that language, so it is looked for by it before anything is fetched. What the choice makes of a value is
    // src/test/unit/text/languages.test.ts's; that of the command itself, which reads the setting before its list opens, is the last suite's
    test('in the language the setting names: the file has the extension of that language and holds what LeetCode gives for it', async () => {
        const folder = await emptyFolder();
        const file = path.join(folder, javaName);
        const shown = nothingShown();
        const requests: Request[] = [];

        await newProblemFile(crawlerOn(requests, undefined, javaProblem), pick, { ...inFolder(folder, shown), languageSetting: () => 'java' });

        // LeetCode's answer offers Java's starter alone, so the file holds Java only because the command asked for Java: asked for
        // Python3, as before P1-1f, the crawler would report the problem as having no starter in it
        assert.deepStrictEqual(requests.map((request) => request.variables), [{ titleSlug: 'pascals-triangle' }]);
        assert.strictEqual(await readFile(file, 'utf8'), javaContent);
        assert.deepStrictEqual(showing(file), [javaContent]);
        // No file of the problem in another language was made
        assert.deepStrictEqual(await readdir(folder), [javaName]);
        assert.deepStrictEqual(shown.information, [`Created ${javaName} with Pascal's Triangle (Easy).`]);
        assert.deepStrictEqual(shown.errors, []);
    });

    for (const [caseName, setting, language, extension] of [
        ['the language the setting names', 'golang', 'golang', 'go'],
        ["at auto, with a Java file open: no editor is read, so the file is not Java's", AUTO, 'python3', 'py'],
        // What a typo in settings.json leaves: a value of another type counts as the default
        ['at auto for a setting of another type', true, 'python3', 'py'],
    ] as const) {
        test(`asks LeetCode for the problem in ${caseName}, and names the file by that language`, async () => {
            // A Java file is the active editor when the command runs: the command needs no file and reads none (P1-9f)
            await vscode.window.showTextDocument(await openUntitled('java', 'x = 1\n'));
            assert.strictEqual(vscode.window.activeTextEditor?.document.languageId, 'java');
            const folder = await emptyFolder();
            const asked: (string | undefined)[] = [];
            const shown = nothingShown();

            await newProblemFile(crawlerAskedIn(asked), pick, { ...inFolder(folder, shown), languageSetting: () => setting });

            assert.deepStrictEqual(asked, [language]);
            const file = `118-pascals-triangle.${extension}`;
            assert.deepStrictEqual(await readdir(folder), [file]);
            // The answer is the test's: the Python problem, in a file of the language asked for
            assert.strictEqual(await readFile(path.join(folder, file), 'utf8'), formatProblemContent(resolved));
            assert.deepStrictEqual(shown.information, [`Created ${file} with Pascal's Triangle (Easy).`]);
            assert.deepStrictEqual(shown.errors, []);
        });
    }

    // `python` is what VS Code calls Python. LeetCode's Python 2 is `python` too, which the extension leaves out
    test('a setting that names no language the extension supports is reported: no file is looked for, nothing is fetched or written', async () => {
        const shown = nothingShown();
        const requests: Request[] = [];
        const runs = { folder: 0, progress: 0 };

        await newProblemFile(crawlerOn(requests), pick, {
            showErrorMessage: (message) => { shown.errors.push(message); },
            showInformationMessage: (message) => { shown.information.push(message); },
            // Both counted: the seam asks for the folder before anything else, and it reports before that
            folder: () => { runs.folder++; return path.join(root, 'leetcode'); },
            withProgress: (task) => { runs.progress++; return task({ report: () => undefined }); },
            languageSetting: () => 'python',
        });

        assert.deepStrictEqual(shown.errors, [unsupportedLanguageMessage('python')]);
        assert.deepStrictEqual(shown.information, []);
        assert.strictEqual(runs.folder, 0, 'the seam did not run');
        assert.strictEqual(runs.progress, 0, 'no progress notification');
        assert.deepStrictEqual(requests, []);
        assert.deepStrictEqual(await readdir(root), []);
    });

    test('a file of the same problem in another language is left as it is: under another setting, the problem gets a file of its own', async () => {
        // Made while the setting was at auto, and solved in since. The setting names Java now
        const folder = await emptyFolder();
        const pythonFile = path.join(folder, name);
        const javaFile = path.join(folder, javaName);
        await writeFile(pythonFile, solution);
        const shown = nothingShown();
        const requests: Request[] = [];

        await newProblemFile(crawlerOn(requests, undefined, javaProblem), pick, { ...inFolder(folder, shown), languageSetting: () => 'java' });

        assert.strictEqual(requests.length, 1);
        assert.deepStrictEqual((await readdir(folder)).sort(), [javaName, name].sort());
        assert.strictEqual(await readFile(javaFile, 'utf8'), javaContent);
        assert.strictEqual(await readFile(pythonFile, 'utf8'), solution);
        assert.deepStrictEqual(showing(javaFile), [javaContent]);
        assert.deepStrictEqual(shown.information, [`Created ${javaName} with Pascal's Triangle (Easy).`]);
        assert.deepStrictEqual(shown.errors, []);
    });

    // BACKLOG P2-80. Up to it languages that share an extension shared a file — the four SQL dialects, Python3 and Pandas — and the
    // command knew the extension alone: a file made in MySQL was opened for the problem asked for in PostgreSQL, with nothing asked of
    // LeetCode, and PostgreSQL's starter was not to be had while the file was there. A KNOWN QUIRK then, flipped on purpose: since
    // P2-80 such a language says itself in the name (`fileEnding`, src/text/languages.ts), so each of them has a file of its own
    test('a file made in MySQL is left as it is: the problem asked for in PostgreSQL gets a file of its own, and LeetCode is asked for it', async () => {
        const folder = await emptyFolder();
        const mysqlFile = path.join(folder, '118-pascals-triangle.sql');
        const postgresqlFile = path.join(folder, postgresqlName);
        const mysqlSolution = '# Write your MySQL query statement below\nselect 1;\n';
        await writeFile(mysqlFile, mysqlSolution);
        const shown = nothingShown();
        const requests: Request[] = [];

        await newProblemFile(crawlerOn(requests, undefined, postgresqlProblem), pick, { ...inFolder(folder, shown), languageSetting: () => 'postgresql' });

        // LeetCode's answer offers PostgreSQL's starter alone, so the file holds PostgreSQL only because the command asked for PostgreSQL
        assert.deepStrictEqual(requests.map((request) => request.variables), [{ titleSlug: 'pascals-triangle' }]);
        assert.strictEqual(await readFile(postgresqlFile, 'utf8'), postgresqlContent);
        assert.strictEqual(await readFile(mysqlFile, 'utf8'), mysqlSolution);
        assert.deepStrictEqual((await readdir(folder)).sort(), ['118-pascals-triangle.postgresql.sql', '118-pascals-triangle.sql']);
        assert.deepStrictEqual(showing(postgresqlFile), [postgresqlContent]);
        assert.deepStrictEqual(shown.information, [`Created ${postgresqlName} with Pascal's Triangle (Easy).`]);
        assert.deepStrictEqual(shown.errors, []);
    });

    // BACKLOG P2-66. LeetCode ends a starter with a line break at times — each of the four SQL starters of the captured problem 175 ends
    // with one (src/test/unit/responses/combine-two-tables.json) —, and a file of such a starter ended with a blank line. The line
    // breaks at a starter's end are left out, the blank lines inside the starter kept: the file ends with one line break and nothing
    // after it, as a Python3 file does
    test('a file of a starter that LeetCode ends with line breaks ends with one line break', async () => {
        const folder = await emptyFolder();
        const file = path.join(folder, '118-pascals-triangle.sql');
        const shown = nothingShown();
        const mysql = {
            question: {
                ...postgresqlProblem.question,
                codeSnippets: [{ lang: 'MySQL', langSlug: 'mysql', code: '# Write your MySQL query statement below\n\nselect 1;\n\n' }],
            },
        };
        const content = [
            "# Pascal's Triangle",
            '# LeetCode 118 - Difficulty: Easy',
            '# Topics: Array, Dynamic Programming',
            '# URL: https://leetcode.com/problems/pascals-triangle/',
            '#',
            "# Given an integer 'numRows', return the first numRows of Pascal's triangle.",
            '',
            '# Write your MySQL query statement below',
            '',
            'select 1;',
            '',
        ].join('\n');

        await newProblemFile(crawlerOn([], undefined, mysql), pick, { ...inFolder(folder, shown), languageSetting: () => 'mysql' });

        assert.strictEqual(await readFile(file, 'utf8'), content);
        assert.deepStrictEqual(showing(file), [content]);
        assert.deepStrictEqual(shown.information, ["Created 118-pascals-triangle.sql with Pascal's Triangle (Easy)."]);
        assert.deepStrictEqual(shown.errors, []);
    });

    // BACKLOG P2-374. The starter is written with LF line endings, as the description is, whatever LeetCode sent: the crawler hands a starter on
    // as LeetCode wrote it, line endings included, and one with CRLF line endings gave a file of two line endings — the description's LF and
    // the starter's CRLF. No capture shows such a starter (src/test/unit/leetcodeCrawler.network.test.ts): LeetCode's answer here is the test's
    test('a file of a starter that LeetCode sends with CRLF line endings holds LF ones alone', async () => {
        const folder = await emptyFolder();
        const file = path.join(folder, '118-pascals-triangle.sql');
        const shown = nothingShown();
        const mysql = {
            question: {
                ...postgresqlProblem.question,
                codeSnippets: [{ lang: 'MySQL', langSlug: 'mysql', code: '# Write your MySQL query statement below\r\n\r\nselect 1;\r\n\r\n' }],
            },
        };
        // The file of the starter with LF line endings, line for line (the spec above)
        const content = [
            "# Pascal's Triangle",
            '# LeetCode 118 - Difficulty: Easy',
            '# Topics: Array, Dynamic Programming',
            '# URL: https://leetcode.com/problems/pascals-triangle/',
            '#',
            "# Given an integer 'numRows', return the first numRows of Pascal's triangle.",
            '',
            '# Write your MySQL query statement below',
            '',
            'select 1;',
            '',
        ].join('\n');

        await newProblemFile(crawlerOn([], undefined, mysql), pick, { ...inFolder(folder, shown), languageSetting: () => 'mysql' });

        assert.strictEqual(await readFile(file, 'utf8'), content);
        assert.deepStrictEqual(showing(file), [content]);
        assert.deepStrictEqual(shown.information, ["Created 118-pascals-triangle.sql with Pascal's Triangle (Easy)."]);
        assert.deepStrictEqual(shown.errors, []);
    });
});

// BACKLOG P1-9e. The setting `leetcode.workspaceFolder`, from VS Code's own configuration to the file on disk: the folder
// `newProblemFile` reads when no dep gives it one.
suite('the setting leetcode.workspaceFolder', () => {
    let root: string;
    setup(async () => {
        root = await mkdtemp(path.join(os.tmpdir(), 'leetcode-new-file-setting-'));
    });
    // The setting is put back into the state the test found it in, whatever the test came to. The editors are closed first, so that a
    // failed check leaves none to the next suite, and the folder whose files they show is removed though the check fail (BACKLOG P2-405)
    teardown(async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
        try {
            await vscode.workspace.getConfiguration('leetcode').update('workspaceFolder', undefined, vscode.ConfigurationTarget.Global);
            // "Both put the setting back" is a claim of the item (BACKLOG P1-9e), so it is checked: the default again, read from an
            // object obtained now (CLAUDE.md, Gotchas)
            assert.strictEqual(vscode.workspace.getConfiguration('leetcode').get<unknown>('workspaceFolder'), '');
        } finally {
            await removeFolder(root);
        }
    });

    test('set to an absolute folder, that is where the command puts the file', async () => {
        // Not made by the test: the command makes it when it writes the file
        const folder = path.join(root, 'problems');
        const file = path.join(folder, name);
        await vscode.workspace.getConfiguration('leetcode').update('workspaceFolder', folder, vscode.ConfigurationTarget.Global);
        const shown = nothingShown();
        const requests: Request[] = [];

        // No folder of the test's own: the command reads the setting itself
        await newProblemFile(crawlerOn(requests), pick, recording(shown));

        assert.strictEqual(await readFile(file, 'utf8'), content);
        assert.deepStrictEqual(requests.map(request => request.variables), [{ titleSlug: 'pascals-triangle' }]);
        assert.deepStrictEqual(shown.information, [`Created ${name} with Pascal's Triangle (Easy).`]);
        assert.deepStrictEqual(shown.errors, []);
    });

    test('a value that is not a string counts as unset: with no folder open, there is none', async () => {
        // The state the test host starts in
        assert.strictEqual((vscode.workspace.workspaceFolders ?? []).length, 0);
        // What a typo in settings.json leaves: a list whose text would be an absolute path, did the command turn the value into a string
        const folder = path.join(root, 'problems');
        await vscode.workspace.getConfiguration('leetcode').update('workspaceFolder', [folder], vscode.ConfigurationTarget.Global);
        // VS Code stored the list as written, so the next lines prove something. It is read from a configuration object
        // obtained now (CLAUDE.md, Gotchas)
        assert.deepStrictEqual(vscode.workspace.getConfiguration('leetcode').get<unknown>('workspaceFolder'), [folder]);
        const shown = nothingShown();
        const requests: Request[] = [];

        await newProblemFile(crawlerOn(requests), pick, recording(shown));

        assert.deepStrictEqual(requests, []);
        assert.deepStrictEqual(shown.errors, [
            'No folder to put the problem file in. Open a folder in VS Code, or set "leetcode.workspaceFolder" to an absolute path.',
        ]);
        assert.deepStrictEqual(shown.information, []);
        assert.deepStrictEqual(await readdir(root), []);
    });
});

// BACKLOG P1-9f. The command itself, through its seam `pickAndNewProblemFile`: the list of "LeetCode: Fetch Problem" on a
// list of the test's own — typed into, picked from and closed by the test, as pickProblem.test.ts drives it — and then
// `newProblemFile` with the folder as the command itself reads it from the setting; the specs above inject it. The crawler
// is the real one, on a transport that answers the search and the problem query like LeetCode. The last three specs are BACKLOG
// P1-1f's: the language the setting names, read before the list opens — from a reader of the test's in the first two, from VS Code in the last.
suite('LeetCode: New Problem File', () => {
    let root: string;
    /** The folder the setting names: absolute, and not made by the test — the command makes it when it writes the file. */
    let folder: string;
    setup(async () => {
        root = await mkdtemp(path.join(os.tmpdir(), 'leetcode-pick-new-file-'));
        folder = path.join(root, 'problems');
        await vscode.workspace.getConfiguration('leetcode').update('workspaceFolder', folder, vscode.ConfigurationTarget.Global);
    });
    // Both settings are put back before either is checked, as the suite above checks its one; the editors first, then the folder whose
    // files they show. The language (BACKLOG P1-1f) is written by the last spec alone
    teardown(async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
        await vscode.workspace.getConfiguration('leetcode').update('workspaceFolder', undefined, vscode.ConfigurationTarget.Global);
        await vscode.workspace.getConfiguration('leetcode').update('language', undefined, vscode.ConfigurationTarget.Global);
        // "Both put the setting back" is a claim of the item (BACKLOG P1-9e), so it is checked: the default again, read from an
        // object obtained now (CLAUDE.md, Gotchas)
        assert.strictEqual(vscode.workspace.getConfiguration('leetcode').get<unknown>('workspaceFolder'), '');
        assert.strictEqual(vscode.workspace.getConfiguration('leetcode').get<unknown>('language'), 'auto', 'the setting leetcode.language is back at its default');
        await removeFolder(root);
    });

    /**
     * What LeetCode answers the problem-list query with: one page, counted, holding the one problem — whose slug is not the one its
     * title would give. The search takes that list (BACKLOG P0-10e), and the crawler keeps it whole or not at all (P0-10c).
     */
    const found = {
        problemsetQuestionList: {
            total: 1,
            questions: [{ frontendQuestionId: '118', title: "Pascal's Triangle", titleSlug: 'pascals-triangle', difficulty: 'Easy', paidOnly: false }],
        },
    };

    /** The row the list makes of it (pickProblem.test.ts states how). */
    const row = { label: "0118. Pascal's Triangle", description: 'Difficulty: Easy', detail: 'pascals-triangle', problemNumber: 118, problemName: "Pascal's Triangle", titleSlug: 'pascals-triangle' };

    /** A crawler whose transport records every request, the list's included, and answers like LeetCode: the problem list with `found`, the problem query with `answer`. */
    function asked(requests: Request[], answer: unknown = problem): LeetCodeCrawler {
        return new LeetCodeCrawler({
            transport: async (query, variables) => {
                requests.push({ query, variables });
                return { data: query.includes('problemsetQuestionList') ? found : answer };
            },
        });
    }

    /**
     * Runs the command on a list of the test's own, with the messages recorded, and types 'pasc'. Resolves once LeetCode's answer is in
     * the list. `languageSetting`, when given, is the command's reader of `leetcode.language`; without one its own reads VS Code, where
     * the setting is at `auto` unless the spec wrote it (BACKLOG P1-1f).
     */
    async function typedPascal(crawler: PickCrawler, languageSetting?: () => unknown): Promise<{ list: FakeList; shown: Shown; run: Promise<void> }> {
        const list = new FakeList();
        const shown = nothingShown();
        const run = pickAndNewProblemFile(crawler, {
            ...recording(shown),
            createQuickPick: () => list,
            searchDelay: 0,
            // A progress of the test's own, not VS Code's: what the seam reports reaches `shown.progress`
            withProgress: (task) => task({ report: (value) => { shown.progress.push(value); } }),
            languageSetting,
        });
        list.type('pasc');
        for (let i = 0; i < 400 && list.busy; i++) {
            await new Promise<void>((resolve) => setTimeout(resolve, 5));
        }
        assert.strictEqual(list.busy, false, 'the list stops waiting');
        return { list, shown, run };
    }

    test("picking a problem puts it into its own file — named after LeetCode's slug — in the folder the setting names, and shows the file", async () => {
        const requests: Request[] = [];
        const { list, shown, run } = await typedPascal(asked(requests));

        // The list is the one of "LeetCode: Fetch Problem"
        assert.strictEqual(list.placeholder, 'Number, title or "number. title"; e:, m: or h: first for a difficulty');
        assert.deepStrictEqual(list.items, [row]);
        list.pick();
        await run;

        // Two requests: the problem list the search takes, then the problem, asked for by LeetCode's own slug
        assert.strictEqual(requests.length, 2);
        assert.deepStrictEqual(requests[1].variables, { titleSlug: 'pascals-triangle' });
        // No folder of the test's own: the command read the setting itself
        const file = path.join(folder, name);
        assert.strictEqual(await readFile(file, 'utf8'), content);
        // An editor shows the file, as it is on disk
        assert.deepStrictEqual(vscode.window.visibleTextEditors.filter((editor) => editor.document.uri.fsPath === asVSCodeWritesIt(file)).map((editor) => editor.document.getText()), [content]);
        assert.deepStrictEqual(shown.information, [`Created ${name} with Pascal's Triangle (Easy).`]);
        assert.deepStrictEqual(shown.errors, []);
        // Under the progress given here: the command handed it on
        assert.deepStrictEqual(shown.progress, [
            { increment: 0, message: 'Connecting to LeetCode...' },
            { increment: 50, message: 'Problem fetched, creating the file...' },
            { increment: 100, message: 'Done!' },
        ]);
        assert.strictEqual(list.disposed, 1);
    });

    // BACKLOG P2-291. Both commands show the same list (`pickProblem`), so New Problem File lists the favourites with the title and the
    // difficulty the kept problem list holds for their slugs (P2-122) — held for Fetch Problem in pickProblem.test.ts, and here for this
    // command: a favourite starred under a title and a difficulty LeetCode has changed since, and one the list does not hold
    test('before anything is typed, a favourite is listed with the title and the difficulty the kept problem list holds, and its pick makes its file', async () => {
        const requests: Request[] = [];
        const crawler = asked(requests);
        // The list kept, as a search or an earlier activation leaves it: one page, Pascal's Triangle capitalised and Easy
        assert.strictEqual((await crawler.fetchProblemList()).length, 1);
        // BACKLOG P2-380. `found` is written by hand and spells a difficulty and a flag: each is LeetCode's own, held to the captured page
        // of the problems 101 to 200 as `src/test/suite/pickProblem.test.ts` holds its pages. `starred` is left out, by design: its 118 is
        // Medium where the page says Easy — a difficulty LeetCode changed is this spec's point —, and its 230 is on no captured page
        const onTheCapturedPages = found.problemsetQuestionList.questions.filter(question => capturedDifficulties.has(question.frontendQuestionId));
        assert.deepStrictEqual(onTheCapturedPages.map(question => question.frontendQuestionId), ['118']);
        for (const question of onTheCapturedPages) {
            assert.strictEqual(question.difficulty, capturedDifficulties.get(question.frontendQuestionId), question.frontendQuestionId);
            assert.strictEqual(question.paidOnly, capturedPaidOnly.get(question.frontendQuestionId), question.frontendQuestionId);
        }
        // Starred on a day LeetCode wrote the title in lower case and called it Medium; the second is in no list of LeetCode's
        const starred = [
            { questionId: '118', title: "Pascal's triangle", titleSlug: 'pascals-triangle', difficulty: 'Medium' },
            { questionId: '230', title: 'Kth Smallest Element in a BST', titleSlug: 'kth-smallest-element-in-a-bst', difficulty: 'Medium' },
        ];
        const writes: unknown[] = [];
        const favourites: FavouritesStore = {
            get: <T>(key: string): T | undefined => (key === FAVOURITES_STORE_KEY ? starred as T : undefined),
            update: async (_key, value) => { writes.push(value); },
        };
        const list = new FakeList();
        const shown = nothingShown();
        const run = pickAndNewProblemFile(crawler, {
            ...recording(shown),
            createQuickPick: () => list,
            searchDelay: 0,
            favourites,
            withProgress: (task) => task({ report: (value) => { shown.progress.push(value); } }),
        });

        // As the list holds the first, as it was starred the second; LeetCode asked for nothing more than the list's page
        assert.deepStrictEqual(list.items.map((item) => `${item.label} | ${item.description}`), [
            "0118. Pascal's Triangle | Difficulty: Easy",
            '0230. Kth Smallest Element in a BST | Difficulty: Medium',
        ]);
        // Each with a full star: both are favourites
        assert.deepStrictEqual(list.items.map((item) => item.buttons?.[0]?.tooltip), ['Remove from favourites', 'Remove from favourites']);
        assert.strictEqual(requests.length, 1);
        assert.deepStrictEqual(writes, []);

        // Its pick makes the file of the problem LeetCode knows by that slug
        list.pick(list.items[0]);
        await run;
        assert.strictEqual(requests.length, 2);
        assert.deepStrictEqual(requests[1].variables, { titleSlug: 'pascals-triangle' });
        assert.strictEqual(await readFile(path.join(folder, name), 'utf8'), content);
        assert.deepStrictEqual(shown.information, [`Created ${name} with Pascal's Triangle (Easy).`]);
        assert.deepStrictEqual(shown.errors, []);
        assert.deepStrictEqual(writes, []);
    });

    test('needs no file to be open, as nothing is inserted into an editor: with none, its list opens and the file is made', async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
        assert.strictEqual(vscode.window.activeTextEditor, undefined);
        const { list, shown, run } = await typedPascal(asked([]));

        assert.strictEqual(list.shown, 1, 'the list opened');
        list.pick();
        await run;

        const file = path.join(folder, name);
        assert.strictEqual(await readFile(file, 'utf8'), content);
        assert.deepStrictEqual(vscode.window.visibleTextEditors.filter((editor) => editor.document.uri.fsPath === asVSCodeWritesIt(file)).map((editor) => editor.document.getText()), [content]);
        assert.deepStrictEqual(shown.errors, []);
    });

    test('closing the list without a pick makes no file and asks for no problem', async () => {
        const requests: Request[] = [];
        const { list, shown, run } = await typedPascal(asked(requests));

        list.escape();
        await run;

        assert.strictEqual(requests.length, 1, 'the search alone');
        assert.deepStrictEqual(await readdir(root), []);
        assert.deepStrictEqual(shown, nothingShown());
    });

    test("when LeetCode cannot provide the picked problem, the command reports the cause under the pick's number and title", async () => {
        const { list, shown, run } = await typedPascal(asked([], { question: null }));

        list.pick();
        await run;

        assert.deepStrictEqual(shown.errors, ['Error: LeetCode has no problem "Pascal\'s Triangle" (118). It may have been removed or renamed.']);
        assert.deepStrictEqual(shown.information, []);
        assert.deepStrictEqual(await readdir(root), []);
    });

    // The setting is read before the list opens, as `LeetCode: Fetch Problem` reads it (src/test/suite/pickProblem.test.ts). `python` is what
    // VS Code calls Python; LeetCode's Python 2 is `python` too, which the extension leaves out
    test('a setting that names no language the extension supports is reported before the list opens: nothing is searched, fetched or made', async () => {
        const list = new FakeList();
        const shown = nothingShown();
        const requests: Request[] = [];

        const run = pickAndNewProblemFile(asked(requests), { ...recording(shown), createQuickPick: () => list, searchDelay: 0, languageSetting: () => 'python' });
        // Escape, should a list have opened after all: no test waits for input
        list.escape();
        await run;

        assert.deepStrictEqual(shown.errors, [unsupportedLanguageMessage('python')]);
        assert.deepStrictEqual(shown.information, []);
        assert.strictEqual(list.shown, 0);
        assert.deepStrictEqual(requests, []);
        assert.deepStrictEqual(await readdir(root), []);
    });

    // The reader of the setting reaches `newProblemFile`, which asks LeetCode for the language: what it makes of one is the first suite's
    test('a picked problem goes into a file of the language the setting names, fetched in that language', async () => {
        // LeetCode's answer offers Java's starter alone: the problem is in the file only because the command asked for Java
        const requests: Request[] = [];
        const { list, shown, run } = await typedPascal(asked(requests, javaProblem), () => 'java');

        list.pick();
        await run;

        // Two requests: the problem list the search takes, then the problem, asked for by LeetCode's own slug
        assert.strictEqual(requests.length, 2);
        assert.deepStrictEqual(requests[1].variables, { titleSlug: 'pascals-triangle' });
        // No folder of the test's own: the command read the setting itself. An editor shows the file, as it is on disk
        const file = path.join(folder, javaName);
        assert.strictEqual(await readFile(file, 'utf8'), javaContent);
        assert.deepStrictEqual(vscode.window.visibleTextEditors.filter((editor) => editor.document.uri.fsPath === asVSCodeWritesIt(file)).map((editor) => editor.document.getText()), [javaContent]);
        assert.deepStrictEqual(shown.information, [`Created ${javaName} with Pascal's Triangle (Easy).`]);
        assert.deepStrictEqual(shown.errors, []);
    });

    // The setting is read again when the pick is handled: a value set while the list was open is what the pick meets. The reader answers
    // `auto` before the list and `python` — what VS Code calls Python; LeetCode's Python 2, which the extension leaves out — at the pick.
    // Were the language frozen when the list opened, as `LeetCode: Fetch Problem` freezes it, the file would be made here
    test('a setting that names no language only by the time a problem is picked is reported then: the list opened, and nothing is made', async () => {
        const settings: unknown[] = [AUTO, 'python'];
        const { list, shown, run } = await typedPascal(asked([]), () => settings.shift());

        list.pick();
        await run;

        assert.strictEqual(list.shown, 1, 'the list opened: the setting named a language then');
        assert.deepStrictEqual(shown.errors, [unsupportedLanguageMessage('python')]);
        assert.deepStrictEqual(shown.information, []);
        assert.deepStrictEqual(await readdir(root), []);
    });

    // No reader of the setting is given: the command's own read VS Code's. What the choice makes of a value is the first suite's
    test('read from VS Code: set to a language, the command asks LeetCode for it and names the file by it', async () => {
        await vscode.workspace.getConfiguration('leetcode').update('language', 'golang', vscode.ConfigurationTarget.Global);
        // That VS Code stored the value is the premise of what follows, so it is read back, from an object obtained now (CLAUDE.md, Gotchas)
        assert.strictEqual(vscode.workspace.getConfiguration('leetcode').get<unknown>('language'), 'golang');
        // The search is the real one, over the answer `found`. The fetch is a crawler of the test's, which records the language: the
        // answer `problem` offers Python3's starter alone, so the real crawler, asked for Go, would report the problem as having none
        const askedIn: (string | undefined)[] = [];
        const search = asked([]);
        const { list, shown, run } = await typedPascal({ ...crawlerAskedIn(askedIn), searchProblems: (query, limit) => search.searchProblems(query, limit) });

        list.pick();
        await run;

        assert.deepStrictEqual(askedIn, ['golang']);
        // The answer is the test's: the Python problem, in a file of the language asked for
        assert.strictEqual(await readFile(path.join(folder, '118-pascals-triangle.go'), 'utf8'), formatProblemContent(resolved));
        assert.deepStrictEqual(shown.information, ["Created 118-pascals-triangle.go with Pascal's Triangle (Easy)."]);
        assert.deepStrictEqual(shown.errors, []);
    });
});
