// The debug configuration of "LeetCode: Debug Examples" (BACKLOG P1-12a): the launch configuration VS Code is handed, inline — no `.vscode/launch.json`
// is read or written —, that starts the runner's script of Run Examples (src/text/runnerScript.ts) under Python's debugger, so that a breakpoint in the
// user's file stops it. Pure: no `vscode` import, so vitest pins it.
import * as path from 'path';

/** The extension that contributes the debugger type `debugpy`: the Python extension installs it with itself since 2024. */
export const DEBUGPY_EXTENSION = 'ms-python.debugpy';

/** The Python extension: before `ms-python.debugpy` was split off, it contributed the debugger type `python` itself. */
export const PYTHON_EXTENSION = 'ms-python.python';

/** The debugger types a configuration can name: `debugpy` of the debugger's own extension, else `python` of an older Python extension. */
export type PythonDebugger = 'debugpy' | 'python';

/** The debugger type to name, by which of the two extensions `installed` finds; `undefined` when neither is installed. */
export function pythonDebugger(installed: (id: string) => boolean): PythonDebugger | undefined {
  if (installed(DEBUGPY_EXTENSION)) {
    return 'debugpy';
  }
  return installed(PYTHON_EXTENSION) ? 'python' : undefined;
}

/** A launch configuration as `vscode.debug.startDebugging` takes it: what this module writes of one. */
export interface PythonLaunchConfiguration {
  readonly type: PythonDebugger;
  readonly request: 'launch';
  readonly name: string;
  readonly program: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly console: 'internalConsole';
  readonly justMyCode: true;
  readonly env: { readonly PYTHONIOENCODING: 'utf-8' };
}

/**
 * The configuration that debugs the examples of `slug`: `script` (the runner, written for the file at `solutionPath`) is the program, started in the file's
 * folder as Run Examples starts it. No argument: the runner then writes its report to the error output, which the Debug Console shows with what the
 * solution prints. No `python`: the debugger starts the interpreter the Python extension has selected. `justMyCode`: a step does not enter the standard
 * library; the user's file, and the runner beside it, are stepped through.
 */
export function debugConfiguration(type: PythonDebugger, slug: string, script: string, solutionPath: string): PythonLaunchConfiguration {
  return {
    type,
    request: 'launch',
    name: `LeetCode: Debug Examples (${slug})`,
    program: script,
    args: [],
    cwd: path.dirname(solutionPath),
    console: 'internalConsole',
    justMyCode: true,
    env: { PYTHONIOENCODING: 'utf-8' },
  };
}
