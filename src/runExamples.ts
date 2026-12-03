// What "LeetCode: Run Examples" does (BACKLOG P1-11e), behind a seam: the examples of the problem at hand run on the active Python file. The problem is
// the one the `URL:` line of the file's docstring names, and no other: a file without it is refused, never run against the problem fetched last (the
// human's decision under BACKLOG P2-110). Its examples are asked for (`fetchExamples`), read into cases (`exampleCases`), and the runner's script (`runnerScript`) is written to a
// folder of its own under the system's temporary folder — never into the user's project; the script's folder is first on `sys.path`, ahead of the user's —
// and Python is started on it with a report file as its first argument. What the report says goes to an Output channel, with what the solution printed.
// Every effect can be replaced through `deps`, so that a test reads what would have been written, started and shown.
import { spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import type { LeetCodeCrawler, LeetCodeExamples } from './leetcodeCrawler';
import { exampleCases, Refusal } from './text/exampleCases';
import { problemSlug } from './text/hints';
import { docstringUrl } from './text/python';
import { runnerScript } from './text/runnerScript';

/** What the function needs of the crawler: the examples of a problem. */
export type ExamplesCrawler = Pick<LeetCodeCrawler, 'fetchExamples'>;

/** What it reads of an editor: its document — the language, the text, where the file is, and whether it must be saved first. */
export type RunEditor = { document: Pick<vscode.TextDocument, 'getText' | 'languageId' | 'fileName' | 'uri' | 'isUntitled' | 'isDirty' | 'save'> };

/** The part of an Output channel the function writes to. VS Code's own is one. */
export interface RunOutput {
  clear(): void;
  appendLine(line: string): void;
  show(preserveFocus?: boolean): void;
}

/** How a Python process ended: it could not be started, it was stopped at the time limit, or it ended by a signal or with an exit code. */
export type PythonRun =
  | { readonly kind: 'not-started'; readonly message: string }
  | { readonly kind: 'timeout'; readonly stdout: string; readonly stderr: string }
  | { readonly kind: 'ended'; readonly code: number | null; readonly signal: string | null; readonly stdout: string; readonly stderr: string };

/** What the function resolves with: how far it went, for a test to read. */
export type RunOutcome = 'no-editor' | 'not-python' | 'unsaved' | 'no-problem' | 'fetch-failed' | 'refused' | 'passed' | 'failed' | 'not-run';

/** What a test may replace. Each has a default of its own: VS Code's, Node's, or the values below. */
export interface RunExamplesDeps {
  /** Default: `vscode.window.activeTextEditor`. */
  activeEditor?(): RunEditor | undefined;
  /** Runs `task` under a progress indicator titled `title` and resolves with what it resolves with. Default: VS Code's progress notification. */
  withProgress?<T>(title: string, task: () => Thenable<T>): Thenable<T>;
  /** Default: `vscode.window.showErrorMessage`. */
  showErrorMessage?(message: string): unknown;
  /** The folder the runner's own folder is made in. Default: `os.tmpdir()`. */
  folder?(): string;
  /** Writes the script. Default: `fs.promises.writeFile`, in UTF-8. */
  writeFile?(file: string, text: string): Promise<void>;
  /** Starts Python. Default: Node's `spawn`, stopped after `timeLimitMs`. */
  startPython?(interpreter: string, args: string[], options: { cwd: string; timeLimitMs: number }): Promise<PythonRun>;
  /** The interpreter. Default: `pythonInterpreter` of the file's address. */
  interpreter?(): string;
  /** Default: one Output channel of the extension, "LeetCode: Run Examples", made at the first run. */
  output?(): RunOutput;
  /** How long Python may run, in milliseconds. Default: `TIME_LIMIT_MS`. */
  timeLimitMs?: number;
}

/** How long Python may run before it is stopped: LeetCode's examples are small, so ten seconds is a loop that does not end. */
export const TIME_LIMIT_MS = 10_000;

/** What is kept of what Python prints on each of its two streams, so that a solution that prints in a loop does not fill the memory. */
const PRINTED_LIMIT = 100_000;

const noEditorMessage = 'Run Examples needs a Python file open in the editor: open the file of your solution and run it again.';
const notPythonMessage = 'Run Examples runs Python alone: the active file is not a Python file.';
const unsavedMessage = 'Run Examples runs a file on disk: save the active file to a folder on this machine first.';
const noProblemMessage = 'No LeetCode problem found in the active file: it does not start with a problem\'s docstring whose URL line names a LeetCode problem. Fetch the problem into the file first.';

/** Why the examples of a problem cannot be run, by the reason `exampleCases` gave. Debug Examples (src/debugExamples.ts) says the same. */
export const REFUSALS: Readonly<Record<Refusal, string>> = {
  metaData: 'LeetCode\'s description of its method, or of the class of a design problem, is not one the extension reads',
  type: 'it takes or returns a type the extension cannot build',
  none: 'LeetCode lists no example for it',
  count: 'LeetCode\'s examples do not give every parameter a value',
  literal: 'an example holds a value the extension cannot read',
  mismatch: 'an example holds a value that is not of its type',
  outputs: 'its description does not state one output per example',
};

/** What `inspect` tells of a setting, as far as `interpreterOf` reads it. */
export interface InspectedSetting {
  readonly defaultValue?: unknown;
  readonly globalValue?: unknown;
  readonly workspaceValue?: unknown;
  readonly workspaceFolderValue?: unknown;
}

/**
 * The interpreter Run Examples starts, from what `inspect` tells of `python.defaultInterpreterPath`: the value the user set — the folder's first, then the
 * workspace's, then the user's own —, a text that is not blank, with `${workspaceFolder}` replaced by `workspaceFolder` when there is one and a leading `~`
 * by `home`, as the Python extension reads it. The default is not taken: it is `python`, which is Python 2, or nothing, on many machines.
 *
 * Where the user set none: `python` on Windows — the name an install of Python puts on the PATH there, where `python3` is at most the Microsoft Store's
 * alias —, and `python3` on every other system (BACKLOG INFRA-210, a human's decision of 2026-12-03; of Windows read, not run). `platform` is this
 * system's unless a test gives one.
 */
export function interpreterOf(inspected: InspectedSetting | undefined, workspaceFolder: string | undefined, home: string, platform: NodeJS.Platform = process.platform): string {
  const set = inspected?.workspaceFolderValue ?? inspected?.workspaceValue ?? inspected?.globalValue;
  if (typeof set !== 'string' || set.trim() === '') {
    return platform === 'win32' ? 'python' : 'python3';
  }
  const value = workspaceFolder === undefined ? set.trim() : set.trim().split('${workspaceFolder}').join(workspaceFolder);
  return value === '~' || value.startsWith('~/') ? home + value.slice(1) : value;
}

/** The interpreter Run Examples starts for the file at `resource`: `interpreterOf` the setting as it holds for that file. */
export function pythonInterpreter(resource?: vscode.Uri): string {
  const inspected = vscode.workspace.getConfiguration('python', resource).inspect<unknown>('defaultInterpreterPath');
  const folder = resource === undefined ? undefined : vscode.workspace.getWorkspaceFolder(resource)?.uri.fsPath;
  return interpreterOf(inspected, folder, os.homedir());
}

let outputOfVSCode: vscode.OutputChannel | undefined;

/** The extension's one Output channel of Run Examples, made at its first use. */
function outputChannel(): RunOutput {
  outputOfVSCode ??= vscode.window.createOutputChannel('LeetCode: Run Examples');
  return outputOfVSCode;
}

/**
 * What a process prints on one stream, kept up to `PRINTED_LIMIT` characters, and a line that says so when more was cut. A line break counts one
 * character on every system, as the lines are shown: Python's text mode writes `\r\n` on Windows, which is kept as `\n` — a `\r` that ends a
 * chunk is held until the next one says whether a `\n` follows it (INFRA-211).
 */
function printedText(): { add(chunk: string): void; text(): string } {
  let text = '';
  let cut = false;
  let carriage = false;
  return {
    add(chunk: string): void {
      if (!cut) {
        let piece = (carriage ? '\r' : '') + chunk;
        carriage = piece.endsWith('\r');
        piece = (carriage ? piece.slice(0, -1) : piece).replace(/\r\n/g, '\n');
        cut = text.length + piece.length > PRINTED_LIMIT;
        text += cut ? piece.slice(0, PRINTED_LIMIT - text.length) : piece;
      }
    },
    text: () => (cut ? `${text}\n(cut: only the first ${PRINTED_LIMIT} characters are shown)` : carriage && text.length < PRINTED_LIMIT ? `${text}\r` : text),
  };
}

/**
 * Starts `interpreter` on `args` and resolves with how it ended; kills it at `timeLimitMs`, and resolves then without waiting for its streams to close (a
 * process the solution started may hold them). What it prints is kept, up to `PRINTED_LIMIT` characters per stream.
 */
export function startPythonOfNode(interpreter: string, args: string[], options: { cwd: string; timeLimitMs: number }): Promise<PythonRun> {
  return new Promise((resolve) => {
    const stdout = printedText();
    const stderr = printedText();
    let timedOut = false;
    let settled = false;
    const settle = (run: PythonRun): void => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(run);
      }
    };
    // UTF-8 on every platform, so that what the solution prints is read as it was written
    const child = spawn(interpreter, args, { cwd: options.cwd, env: { ...process.env, PYTHONIOENCODING: 'utf-8' }, windowsHide: true });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, options.timeLimitMs);
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => { stdout.add(chunk); });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => { stderr.add(chunk); });
    child.on('error', (error) => { settle({ kind: 'not-started', message: error.message }); });
    child.on('exit', () => {
      if (timedOut) {
        settle({ kind: 'timeout', stdout: stdout.text(), stderr: stderr.text() });
      }
    });
    child.on('close', (code, signal) => {
      settle(timedOut ? { kind: 'timeout', stdout: stdout.text(), stderr: stderr.text() } : { kind: 'ended', code, signal, stdout: stdout.text(), stderr: stderr.text() });
    });
  });
}

/** A thrown value as the text of a message: an `Error` by its message, anything else as `String` prints it. */
function causeOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Each line of `text`, under `heading` when one is given, when it holds any. */
function printed(output: RunOutput, heading: string | undefined, text: string): void {
  if (text.trim() !== '') {
    if (heading !== undefined) {
      output.appendLine(heading);
    }
    text.replace(/\r?\n$/, '').split(/\r?\n/).forEach((line) => output.appendLine(line));
  }
}

/**
 * What "LeetCode: Run Examples" does with `crawler`. With no active editor, a file that is not Python, or one never saved, a message says so and nothing
 * else runs; a file with changes is saved first. The problem is the one the file's `URL:` line names (P2-110); with none, that is reported.
 * Its examples are asked for under a progress indicator — a failed request is reported as `Error: …` —, and a problem whose examples cannot be run is
 * reported with the reason. Else the script is written to a folder of its own under `folder()`, Python is started on it, and the Output channel is
 * cleared, written and shown: the report of each example, what the solution printed, or why Python did not report — it could not be started, it was
 * stopped at the time limit, it ended by a signal or with another exit code. The folder is removed once Python has ended. A failure to make the folder,
 * write the script or start Python is reported as `Error: …`.
 */
export async function runExamples(crawler: ExamplesCrawler, deps: RunExamplesDeps = {}): Promise<RunOutcome> {
  const showErrorMessage = deps.showErrorMessage ?? ((message: string) => vscode.window.showErrorMessage(message));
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
    showErrorMessage(`The examples of "${slug}" cannot be run: ${REFUSALS[cases.reason]}${cases.detail === undefined ? '' : ` (${cases.detail})`}.`);
    return 'refused';
  }

  const interpreter = (deps.interpreter ?? (() => pythonInterpreter(document.uri)))();
  let folder: string | undefined;
  try {
    folder = await fs.promises.mkdtemp(path.join((deps.folder ?? os.tmpdir)(), 'leetcode-run-'));
    const script = path.join(folder, 'runner.py');
    const report = path.join(folder, 'report.txt');
    await (deps.writeFile ?? ((file: string, text: string) => fs.promises.writeFile(file, text, 'utf8')))(script, runnerScript(cases, document.fileName));
    const timeLimitMs = deps.timeLimitMs ?? TIME_LIMIT_MS;
    const run = await withProgress('Running the examples...', () =>
      (deps.startPython ?? startPythonOfNode)(interpreter, [script, report], { cwd: path.dirname(document.fileName), timeLimitMs }));

    const output = (deps.output ?? outputChannel)();
    output.clear();
    output.appendLine(`Examples of "${slug}" on ${document.fileName}, with ${interpreter}:`);
    let outcome: RunOutcome = 'not-run';
    if (run.kind === 'not-started') {
      output.appendLine(`Python could not be started (${interpreter}): ${run.message}. Set "python.defaultInterpreterPath" to a Python 3 interpreter.`);
    } else {
      // The report is written line by line as the examples run: what is there is shown, whatever ended Python
      const reported = await fs.promises.readFile(report, 'utf8').catch(() => '');
      printed(output, undefined, reported);
      if (run.kind === 'timeout') {
        output.appendLine(`Python was stopped after ${timeLimitMs / 1000} seconds: the examples did not finish in time.`);
      } else if (run.signal !== null) {
        output.appendLine(`Python ended by the signal ${run.signal}.`);
      } else if (run.code === 0 || (run.code === 1 && reported !== '')) {
        outcome = run.code === 0 ? 'passed' : 'failed';
      } else {
        output.appendLine(`Python ended with exit code ${run.code} before it reported on the examples.`);
      }
      printed(output, '--- printed by the solution ---', run.stdout);
      printed(output, '--- error output ---', run.stderr);
    }
    output.show(true);
    return outcome;
  } catch (error) {
    showErrorMessage(`Error: ${causeOf(error)}`);
    return 'not-run';
  } finally {
    // At best: a file of the folder Windows still holds open must not hide the outcome
    if (folder !== undefined) {
      await fs.promises.rm(folder, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}

/**
 * Runs the command with `crawler`: `runExamples`, with what `deps` replaces. Resolves with what the function resolves with, and with `'not-run'` when it
 * rejects — as it does when the progress indicator or the save does —: the cause is shown as `Error: …`, for a command that rejected would tell the user nothing.
 */
export async function runExamplesCommand(crawler: ExamplesCrawler, deps: RunExamplesDeps = {}): Promise<RunOutcome> {
  try {
    return await runExamples(crawler, deps);
  } catch (error) {
    (deps.showErrorMessage ?? ((message: string) => vscode.window.showErrorMessage(message)))(`Error: ${causeOf(error)}`);
    return 'not-run';
  }
}

/**
 * Registers the command. `crawler` is given so that a test can pass one that never reaches LeetCode. Disposing of what it returns disposes of the Output
 * channel too, which the first run made.
 */
export function registerRunExamples(crawler: ExamplesCrawler): vscode.Disposable {
  const channel = { dispose: () => { outputOfVSCode?.dispose(); outputOfVSCode = undefined; } };
  return vscode.Disposable.from(vscode.commands.registerCommand('leetcode.runExamples', () => runExamplesCommand(crawler)), channel);
}
