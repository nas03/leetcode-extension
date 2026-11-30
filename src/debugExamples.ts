// What "LeetCode: Debug Examples" does (BACKLOG P1-12a), behind a seam: the examples of the problem in the active Python file run under Python's
// debugger, so that a breakpoint in the file stops them. The runner of Run Examples (src/text/runnerScript.ts) is written to a folder of its own under the
// system's temporary folder, as Run Examples writes it (src/runExamples.ts), and VS Code is asked to debug it with an inline configuration
// (`debugConfiguration`, src/text/debugConfiguration.ts) — no `.vscode/launch.json` is read or written. The folder is kept while the extension runs, until
// the next run of the command: a restart of the session (Ctrl+Shift+F5) starts the same script again. The debugger is the Python extension's: this
// extension neither depends on it nor needs it to load; without it a message offers to install it. The problem is the one the file's docstring names, and
// no other: a file without it is refused, never run against the problem fetched last (the human's decision under BACKLOG P2-110).
// Every effect can be replaced through `deps`, so that a test reads what would have been written and started.
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import type { LeetCodeCrawler, LeetCodeExamples } from './leetcodeCrawler';
import { REFUSALS, RunEditor } from './runExamples';
import { debugConfiguration, PYTHON_EXTENSION, PythonLaunchConfiguration, pythonDebugger } from './text/debugConfiguration';
import { exampleCases } from './text/exampleCases';
import { problemSlug } from './text/hints';
import { docstringUrl } from './text/python';
import { runnerScript } from './text/runnerScript';

/** What the function needs of the crawler: the examples of a problem. */
export type DebugCrawler = Pick<LeetCodeCrawler, 'fetchExamples'>;

/** What the function resolves with: how far it went, for a test to read. */
export type DebugOutcome = 'no-editor' | 'not-python' | 'unsaved' | 'no-debugger' | 'no-problem' | 'fetch-failed' | 'refused' | 'started' | 'not-started';

/** What a test may replace. Each has a default of its own: VS Code's, Node's, or the system's temporary folder. */
export interface DebugExamplesDeps {
  /** Default: `vscode.window.activeTextEditor`. */
  activeEditor?(): RunEditor | undefined;
  /** Runs `task` under a progress indicator titled `title` and resolves with what it resolves with. Default: VS Code's progress notification. */
  withProgress?<T>(title: string, task: () => Thenable<T>): Thenable<T>;
  /** Shows `message` with a button for each of `items`, and resolves with the one pressed. Default: `vscode.window.showErrorMessage`. */
  showErrorMessage?(message: string, ...items: string[]): Thenable<string | undefined> | void;
  /** Whether the extension of `id` is installed. Default: `vscode.extensions.getExtension`. */
  installed?(id: string): boolean;
  /** Installs the Python extension, when its message's button is pressed. Default: VS Code's command `workbench.extensions.installExtension`. */
  installPython?(): Thenable<unknown>;
  /** The folder the runner's own folder is made in. Default: `os.tmpdir()`. */
  folder?(): string;
  /** Writes the script. Default: `fs.promises.writeFile`, in UTF-8. */
  writeFile?(file: string, text: string): Promise<void>;
  /** Asks VS Code to debug `configuration`. Default: `vscode.debug.startDebugging` with no workspace folder. */
  startDebugging?(configuration: PythonLaunchConfiguration): Thenable<boolean>;
}

const noEditorMessage = 'Debug Examples needs a Python file open in the editor: open the file of your solution and run it again.';
const notPythonMessage = 'Debug Examples debugs Python alone: the active file is not a Python file.';
const unsavedMessage = 'Debug Examples debugs a file on disk: save the active file to a folder on this machine first.';
const noDebuggerMessage = 'Debug Examples needs the Python extension (ms-python.python), whose debugger it starts: install it, then run the command again.';
const noProblemMessage = 'No LeetCode problem found in the active file: it does not start with a problem\'s docstring whose URL line names a LeetCode problem. Fetch the problem into the file first.';
const notStartedMessage = 'The debugger did not start: check that the Python extension and its Python Debugger are installed and enabled, and that an interpreter is selected (Python: Select Interpreter), then run the command again.';

/** The button of the message shown when the Python extension is missing. */
export const INSTALL_PYTHON = 'Install Python Extension';

/** A thrown value as the text of a message: an `Error` by its message, anything else as `String` prints it. */
function causeOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Removes `folder` and what it holds, at best. */
function removeFolder(folder: string): Promise<void> {
  return fs.promises.rm(folder, { recursive: true, force: true }).catch(() => undefined);
}

/** The folder of the last session started: its script is kept for a restart of that session. */
let keptFolder: string | undefined;

/** Removes the folder of the last session started, at best: at the next run of the command. */
export async function removeDebugFolder(): Promise<void> {
  const folder = keptFolder;
  keptFolder = undefined;
  if (folder !== undefined) {
    await removeFolder(folder);
  }
}

/**
 * The same, at once and at best: when the extension is deactivated (P1-12b). VS Code does not wait for a promise of a disposable, so the extension host
 * could end before an asynchronous removal does.
 */
export function removeDebugFolderNow(): void {
  const folder = keptFolder;
  keptFolder = undefined;
  if (folder !== undefined) {
    try {
      fs.rmSync(folder, { recursive: true, force: true });
    } catch {
      // At best: a folder that cannot be removed is left in the system's temporary folder
    }
  }
}

/**
 * What "LeetCode: Debug Examples" does with `crawler`. With no active editor, a file that is not Python, or one never saved, a message says so and nothing
 * else runs; a file with changes is saved first. Without the Python extension, a message offers to install it. The problem is the one the file's `URL:` line
 * names; with none, that is reported. Its examples are asked for under a progress indicator — a failed request is reported as `Error: …` —, and a problem
 * whose examples cannot be run is reported with the reason. Else the runner's script is written to a folder of its own under `folder()` and VS Code is asked
 * to debug it; the folder is kept for a restart of that session until the next run removes it (`removeDebugFolder`), and removed at once when the
 * session did not start. A failure to make the folder, write the script or
 * start the debugger is reported as `Error: …`.
 */
export async function debugExamples(crawler: DebugCrawler, deps: DebugExamplesDeps = {}): Promise<DebugOutcome> {
  const showErrorMessage = deps.showErrorMessage ?? ((message: string, ...items: string[]) => vscode.window.showErrorMessage(message, ...items));
  const editor = (deps.activeEditor ?? (() => vscode.window.activeTextEditor))();
  if (editor === undefined) {
    showErrorMessage(noEditorMessage);
    return 'no-editor';
  }
  const document = editor.document;
  if (document.languageId !== 'python') {
    showErrorMessage(notPythonMessage);
    return 'not-python';
  }
  // A file of a remote or virtual workspace is no file Python can import
  if (document.isUntitled || document.uri.scheme !== 'file' || (document.isDirty && !(await document.save()))) {
    showErrorMessage(unsavedMessage);
    return 'unsaved';
  }
  const type = pythonDebugger(deps.installed ?? ((id: string) => vscode.extensions.getExtension(id) !== undefined));
  if (type === undefined) {
    const install = deps.installPython ?? (() => vscode.commands.executeCommand('workbench.extensions.installExtension', PYTHON_EXTENSION));
    // Not awaited: the command ends while the message waits for its button
    void Promise.resolve(showErrorMessage(noDebuggerMessage, INSTALL_PYTHON))
      .then((pressed) => (pressed === INSTALL_PYTHON ? install() : undefined))
      .then(undefined, (error: unknown) => { showErrorMessage(`Error: ${causeOf(error)}`); });
    return 'no-debugger';
  }
  const slug = problemSlug(docstringUrl(document.getText()));
  if (slug === undefined) {
    showErrorMessage(noProblemMessage);
    return 'no-problem';
  }

  const withProgress = deps.withProgress ?? (<T>(title: string, task: () => Thenable<T>) =>
    vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title, cancellable: false }, task));
  const examples = await withProgress('Fetching the examples from LeetCode...', async (): Promise<LeetCodeExamples | undefined> => {
    try {
      return await crawler.fetchExamples(slug);
    } catch (error) {
      showErrorMessage(`Error: ${causeOf(error)}`);
      return undefined;
    }
  });
  if (examples === undefined) {
    return 'fetch-failed';
  }
  const cases = exampleCases(examples);
  if (cases.kind === 'refused') {
    showErrorMessage(`The examples of "${slug}" cannot be debugged: ${REFUSALS[cases.reason]}${cases.detail === undefined ? '' : ` (${cases.detail})`}.`);
    return 'refused';
  }

  await removeDebugFolder();
  let folder: string | undefined;
  try {
    folder = await fs.promises.mkdtemp(path.join((deps.folder ?? os.tmpdir)(), 'leetcode-debug-'));
    const script = path.join(folder, 'runner.py');
    await (deps.writeFile ?? ((file: string, text: string) => fs.promises.writeFile(file, text, 'utf8')))(script, runnerScript(cases, document.fileName));
    const started = await (deps.startDebugging ?? ((configuration: PythonLaunchConfiguration) => vscode.debug.startDebugging(undefined, configuration)))(
      debugConfiguration(type, slug, script, document.fileName));
    if (!started) {
      showErrorMessage(notStartedMessage);
      return 'not-started';
    }
    // Two runs close together both found no folder to remove before either kept one: the one kept before goes now
    const previous = keptFolder;
    keptFolder = folder;
    folder = undefined;
    if (previous !== undefined) {
      await removeFolder(previous);
    }
    return 'started';
  } catch (error) {
    showErrorMessage(`Error: ${causeOf(error)}`);
    return 'not-started';
  } finally {
    // Reached with a folder only when no session runs on it
    if (folder !== undefined) {
      await removeFolder(folder);
    }
  }
}

/**
 * Runs the command with `crawler`: `debugExamples`, with what `deps` replaces. Resolves with what the function resolves with, and with `'not-started'` when
 * it rejects — as it does when the progress indicator or the save does —: the cause is shown as `Error: …`, for a command that rejected would tell the user
 * nothing.
 */
export async function debugExamplesCommand(crawler: DebugCrawler, deps: DebugExamplesDeps = {}): Promise<DebugOutcome> {
  try {
    return await debugExamples(crawler, deps);
  } catch (error) {
    (deps.showErrorMessage ?? ((message: string) => vscode.window.showErrorMessage(message)))(`Error: ${causeOf(error)}`);
    return 'not-started';
  }
}

/**
 * Registers the command. `crawler` is given so that a test can pass one that never reaches LeetCode. Disposing of what it returns removes the folder of the
 * last session started at once (`removeDebugFolderNow`), as the extension is deactivated.
 */
export function registerDebugExamples(crawler: DebugCrawler): vscode.Disposable {
  const folder = { dispose: removeDebugFolderNow };
  return vscode.Disposable.from(vscode.commands.registerCommand('leetcode.debugExamples', () => debugExamplesCommand(crawler)), folder);
}
