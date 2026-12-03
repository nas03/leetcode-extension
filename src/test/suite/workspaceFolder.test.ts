/**
 * BACKLOG P2-36. The workspace half of the problem file's default folder: with `leetcode.workspaceFolder` unset, "LeetCode: New
 * Problem File" puts the file into `leetcode` in the workspace's first folder. Every other spec runs in a window without a folder
 * (src/test/suite/newFile.test.ts), so this one runs in the launcher's second launch alone: the same VS Code started with a
 * folder open and a fresh profile, the folder named by `workspaceFolderEnv` (src/test/runTest.ts). The crawler is the test's
 * and never reaches LeetCode; the messages are recorded, not shown (CLAUDE.md, "UI seam").
 */
import * as assert from 'assert';
import { readdir, readFile } from 'fs/promises';
import * as path from 'path';
import * as vscode from 'vscode';
import type { ProblemSelection } from '../../fetchAndInsert';
import type { LeetCodeCrawler, LeetCodeProblem } from '../../leetcodeCrawler';
import { newProblemFile } from '../../newFile';
import { formatProblemContent } from '../../text/python';
import { workspaceFolderEnv } from '../vscodeVersion';
import { asVSCodeWritesIt } from './everyOS';

/** The pick, and the problem the test's crawler resolves with: "Pascal's Triangle", as src/test/suite/newFile.test.ts has them. */
const pick: ProblemSelection = { problemNumber: 118, problemName: "Pascal's Triangle", titleSlug: 'pascals-triangle' };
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

suite('newProblemFile in a window with a folder open', () => {
    teardown(async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    });

    test("with the setting unset, the file goes into the folder leetcode of the workspace's first folder", async () => {
        // The window the launcher opened: one folder, the one it names. The launcher removes it after the run
        const folder = process.env[workspaceFolderEnv];
        assert.ok(folder, `${workspaceFolderEnv} names the folder the window was opened on`);
        assert.deepStrictEqual((vscode.workspace.workspaceFolders ?? []).map((open) => open.uri.fsPath), [asVSCodeWritesIt(folder)]);
        // Empty, and the setting at its default: what "unset" means here, read from an object obtained now (CLAUDE.md, Gotchas)
        assert.deepStrictEqual(await readdir(folder), []);
        assert.strictEqual(vscode.workspace.getConfiguration('leetcode').get<unknown>('workspaceFolder'), '');
        const information: string[] = [];
        const errors: string[] = [];
        const crawler: Pick<LeetCodeCrawler, 'fetchProblem'> = { fetchProblem: async () => resolved };

        // No `folder` dep: the command reads the setting and the workspace's folders itself
        await newProblemFile(crawler, pick, {
            showErrorMessage: (message) => { errors.push(message); },
            showInformationMessage: (message) => { information.push(message); },
            languageSetting: () => 'auto',
        });

        assert.deepStrictEqual(errors, []);
        assert.deepStrictEqual(information, ["Created 118-pascals-triangle.py with Pascal's Triangle (Easy)."]);
        assert.deepStrictEqual(await readdir(folder), ['leetcode']);
        const file = path.join(folder, 'leetcode', '118-pascals-triangle.py');
        assert.strictEqual(await readFile(file, 'utf8'), formatProblemContent(resolved));
        // Shown in an editor, as it is on disk
        assert.deepStrictEqual(
            vscode.window.visibleTextEditors.filter((editor) => editor.document.uri.fsPath === asVSCodeWritesIt(file)).map((editor) => editor.document.getText()),
            [formatProblemContent(resolved)],
        );
    });
});
