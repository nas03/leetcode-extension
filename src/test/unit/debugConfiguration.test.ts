// BACKLOG P1-12a: the debug configuration of "LeetCode: Debug Examples", and the debugger type it names by the extensions installed.
import { describe, expect, it } from 'vitest';
import { DEBUGPY_EXTENSION, debugConfiguration, PYTHON_EXTENSION, pythonDebugger } from '../../text/debugConfiguration';

describe('pythonDebugger (P1-12a)', () => {
  it('names debugpy when its extension is installed, with or without the Python extension', () => {
    expect(pythonDebugger((id) => id === 'ms-python.debugpy')).toBe('debugpy');
    expect(pythonDebugger((id) => id === 'ms-python.debugpy' || id === 'ms-python.python')).toBe('debugpy');
  });

  it('knows the two extensions by their Marketplace ids (the install button installs PYTHON_EXTENSION)', () => {
    expect([PYTHON_EXTENSION, DEBUGPY_EXTENSION]).toStrictEqual(['ms-python.python', 'ms-python.debugpy']);
  });

  it('names python for a Python extension older than the debugger\'s own, and nothing when neither is installed', () => {
    expect(pythonDebugger((id) => id === 'ms-python.python')).toBe('python');
    expect(pythonDebugger(() => false)).toBeUndefined();
  });
});

describe('debugConfiguration (P1-12a)', () => {
  it('launches the runner in the folder of the solution, its report on the Debug Console, the interpreter left to the Python extension', () => {
    expect(debugConfiguration('debugpy', 'two-sum', '/tmp/leetcode-debug-x/runner.py', '/home/me/lc/two_sum.py')).toStrictEqual({
      type: 'debugpy',
      request: 'launch',
      name: 'LeetCode: Debug Examples (two-sum)',
      program: '/tmp/leetcode-debug-x/runner.py',
      args: [],
      cwd: '/home/me/lc',
      console: 'internalConsole',
      justMyCode: true,
      env: { PYTHONIOENCODING: 'utf-8' },
    });
  });

  it('names the type it is given', () => {
    expect(debugConfiguration('python', 'two-sum', '/tmp/r/runner.py', '/home/me/lc/two_sum.py').type).toBe('python');
  });
});
