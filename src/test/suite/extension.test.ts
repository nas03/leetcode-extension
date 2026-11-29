/**
 * Tests that prove the extension loads, activates and can drive a real editor inside the Extension Development Host
 * on this machine. None of them waits on user input: the one that runs `leetcode.fetchProblem` closes the QuickPick
 * that command opens (see CLAUDE.md, "UI seam").
 */
import * as assert from 'assert';
import * as vscode from 'vscode';

const EXTENSION_ID = 'nas03.leetcode-problem-fetcher'; // <publisher>.<name> from package.json
const COMMAND_ID = 'leetcode.fetchProblem';

/** Whether `promise` has settled after `ms`, either way. */
function settled(promise: PromiseLike<unknown>, ms: number): Promise<boolean> {
    const done = promise.then(
        () => true,
        () => true
    );
    return Promise.race([done, new Promise<boolean>((resolve) => setTimeout(() => resolve(false), ms))]);
}

suite('LeetCode Problem Fetcher', () => {
    // First on purpose: the tests below activate the extension themselves.
    test('running the command activates the extension (package.json declares no activation event)', async () => {
        const ext = vscode.extensions.getExtension(EXTENSION_ID);
        if (!ext) {
            throw new Error(`Extension ${EXTENSION_ID} not found in the Extension Development Host`);
        }
        assert.strictEqual(ext.isActive, false, 'the extension must wait for its command');

        const run = vscode.commands.executeCommand(COMMAND_ID);
        run.then(() => undefined, () => undefined); // a rejection must not go unhandled while the lines below wait
        for (let i = 0; i < 30 && !ext.isActive; i++) {
            await new Promise((resolve) => setTimeout(resolve, 100));
        }
        if (!ext.isActive) {
            await run; // rejects with the cause when the command could not run at all
            assert.fail('running the command did not activate the extension');
        }

        // The command returns once its QuickPick is hidden. A close that comes before the QuickPick is up hits
        // nothing, so repeat it until the command has returned.
        let returned = false;
        for (let i = 0; i < 20 && !returned; i++) {
            await vscode.commands.executeCommand('workbench.action.closeQuickOpen');
            returned = await settled(run, 250);
        }
        assert.strictEqual(returned, true, 'the command did not return once its QuickPick was closed');
        await run; // rejects here if the command failed
    });

    // A failed test can leave the QuickPick open; the tests below start from a clean window.
    teardown(() => vscode.commands.executeCommand('workbench.action.closeQuickOpen'));

    test('extension is present and activates', async () => {
        const ext = vscode.extensions.getExtension(EXTENSION_ID);
        if (!ext) {
            throw new Error(`Extension ${EXTENSION_ID} not found in the Extension Development Host`);
        }
        // Activation is lazy (the contributed command activates the extension); force it here.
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
