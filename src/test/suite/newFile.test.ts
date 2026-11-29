/**
 * Drives `newProblemFile` — what "LeetCode: New Problem File" runs once a problem is picked — inside VS Code: with the
 * real crawler on a transport that answers like LeetCode and never leaves the machine, the real disk in a folder of the
 * test's own under the system's temporary directory, the real editor and VS Code's own progress. Nothing here reaches
 * LeetCode or waits for user input (CLAUDE.md, "UI seam"); the messages are recorded, not shown.
 */
import * as assert from 'assert';
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import type { ProblemSelection } from '../../fetchAndInsert';
import { LeetCodeCrawler } from '../../leetcodeCrawler';
import { NewFileCommandDeps, newProblemFile } from '../../newFile';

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
    },
};

/** What a new file holds, as `formatProblemContent` writes it (src/test/unit/text/python.test.ts): the docstring, a blank line, the starter code. */
const content = [
    'r"""',
    "Pascal's Triangle",
    'LeetCode 118 - Difficulty: Easy',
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

/** One request as the crawler sent it. */
interface Request {
    query: string;
    variables: Record<string, unknown>;
}

/** What the command was asked to show. */
interface Shown {
    information: string[];
    errors: string[];
}

function nothingShown(): Shown {
    return { information: [], errors: [] };
}

/** A crawler whose transport records every request, runs `meanwhile` and then answers like LeetCode. */
function crawlerOn(requests: Request[], meanwhile: () => Promise<void> = async () => undefined): LeetCodeCrawler {
    return new LeetCodeCrawler({
        transport: async (query, variables) => {
            requests.push({ query, variables });
            await meanwhile();
            return { data: problem };
        },
    });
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
        await rm(root, { recursive: true, force: true });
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
        return vscode.window.visibleTextEditors.filter(editor => editor.document.uri.fsPath === file).map(editor => editor.document.getText());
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
        const crawler = new LeetCodeCrawler({ transport: async () => { throw new Error('Network Error'); } });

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
});

// BACKLOG P1-9e. The setting `leetcode.workspaceFolder`, from VS Code's own configuration to the file on disk: the folder
// `newProblemFile` reads when no dep gives it one.
suite('the setting leetcode.workspaceFolder', () => {
    let root: string;
    setup(async () => {
        root = await mkdtemp(path.join(os.tmpdir(), 'leetcode-new-file-setting-'));
    });
    // The setting is put back into the state the test found it in, whatever the test came to; the editors first, then
    // the folder whose files they show
    teardown(async () => {
        await vscode.workspace.getConfiguration('leetcode').update('workspaceFolder', undefined, vscode.ConfigurationTarget.Global);
        // "Both put the setting back" is a claim of the item (BACKLOG P1-9e), so it is checked: the default again, read from an
        // object obtained now (CLAUDE.md, Gotchas)
        assert.strictEqual(vscode.workspace.getConfiguration('leetcode').get<unknown>('workspaceFolder'), '');
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
        await rm(root, { recursive: true, force: true });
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
