/**
 * Smoke tests that prove the extension loads, activates and can drive a real editor
 * inside the Extension Development Host on this machine. They deliberately do NOT
 * execute `leetcode.fetchProblem`, because that command opens a QuickPick and blocks
 * on user input (see CLAUDE.md, "UI seam").
 */
import * as assert from 'assert';
import * as vscode from 'vscode';

const EXTENSION_ID = 'nas03.leetcode-problem-fetcher'; // <publisher>.<name> from package.json
const COMMAND_ID = 'leetcode.fetchProblem';

suite('LeetCode Problem Fetcher', () => {
    test('extension is present and activates', async () => {
        const ext = vscode.extensions.getExtension(EXTENSION_ID);
        if (!ext) {
            throw new Error(`Extension ${EXTENSION_ID} not found in the Extension Development Host`);
        }
        // Activation is lazy (onCommand:leetcode.fetchProblem); force it here.
        await ext.activate();
        assert.strictEqual(ext.isActive, true, 'extension should be active after activate()');
    });

    test('command leetcode.fetchProblem is registered', async () => {
        // Activate first so a registered handler is distinguishable from a
        // bare manifest contribution.
        await vscode.extensions.getExtension(EXTENSION_ID)?.activate();
        const commands = await vscode.commands.getCommands();
        assert.ok(
            commands.includes(COMMAND_ID),
            `Command ${COMMAND_ID} missing from ${commands.length} registered commands`
        );
    });

    test('editor automation: open a Python document and edit it via TextEditorEdit', async () => {
        // Untitled document: needs no workspace and writes nothing to disk.
        const doc = await vscode.workspace.openTextDocument({ language: 'python', content: 'x = 1\n' });
        const editor = await vscode.window.showTextDocument(doc);
        assert.strictEqual(editor.document.languageId, 'python');
        assert.strictEqual(editor.document.getText(), 'x = 1\n');

        // Same API the product code uses (src/extension.ts: editor.edit(b => b.insert(...))).
        const applied = await editor.edit((editBuilder) => {
            editBuilder.insert(new vscode.Position(0, 0), '# inserted by test\n');
        });
        assert.strictEqual(applied, true, 'TextEditorEdit was rejected');
        assert.strictEqual(doc.getText(), '# inserted by test\nx = 1\n');
        assert.strictEqual(doc.lineAt(0).text, '# inserted by test');

        // Clean up so no dirty untitled editor is left open for later tests.
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    });
});
