import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it, vi } from 'vitest';
import { interpreterOf } from '../../runExamples';

// `runExamples.ts` imports `vscode` for the defaults of the command. `interpreterOf` reads none of it, as the import of `readme.test.ts` does not.
vi.mock('vscode', () => ({ window: {}, commands: {} }));

// BACKLOG INFRA-210, a human's decision of 2026-12-03. Where `python.defaultInterpreterPath` names no interpreter, `LeetCode: Run Examples` starts
// `python` on Windows — the name an install of Python puts on the PATH there, where `python3` is at most the Microsoft Store's alias, which opens the
// Store — and `python3` on macOS and on Linux, where `python` is Python 2, or nothing, on many machines. Of Windows that is read, not run: the user
// has no Windows machine. `interpreterOf` takes the platform for it, so every system is held here on whatever system the run is on; where a test gives
// none, the function reads this system's, as `pythonInterpreter` does — the suite holds that one on the system it runs on
// (`src/test/suite/runExamples.test.ts`). Debug Examples starts no interpreter by name: its debugger starts the one the Python extension selected.

/** The interpreter for each platform Node names: a platform its types come to name is refused by the compiler until it is given one here. */
const FALLBACK: Record<NodeJS.Platform, string> = {
  win32: 'python',
  aix: 'python3', android: 'python3', cygwin: 'python3', darwin: 'python3', freebsd: 'python3', haiku: 'python3',
  linux: 'python3', netbsd: 'python3', openbsd: 'python3', sunos: 'python3',
};

/** Every platform Node names. */
const PLATFORMS = Object.keys(FALLBACK) as NodeJS.Platform[];

/** What `inspect` can give where the user set no interpreter: nothing, and each way a value can be one the function does not take. */
const NOTHING_SET: (Parameters<typeof interpreterOf>[0] | undefined)[] = [
  undefined,
  {},
  { defaultValue: 'python' },
  { globalValue: '   ' },
  { globalValue: 3 },
  { workspaceFolderValue: '', workspaceValue: null, globalValue: false },
];

describe('interpreterOf, where the setting names no interpreter (INFRA-210)', () => {
  it.each(Object.entries(FALLBACK))('on %s it starts %s, whatever `inspect` gives', (platform, fallback) => {
    for (const inspected of NOTHING_SET) {
      // The row's message names the shape `inspect` gave: `String` would say `[object Object]` of four of the six, and nothing of `undefined`
      expect(interpreterOf(inspected, '/work/lc', '/home/someone', platform as NodeJS.Platform), `inspect: ${JSON.stringify(inspected) ?? 'undefined'}`).toBe(fallback);
    }
  });

  it("reads this system's platform where none is given", () => {
    expect(interpreterOf(undefined, undefined, '/home/someone')).toBe(FALLBACK[process.platform]);
  });

  it('takes the value the user set on every system: where one is set, the platform moves nothing', () => {
    for (const platform of PLATFORMS) {
      expect(interpreterOf({ defaultValue: 'python', workspaceValue: '${workspaceFolder}/.venv/bin/python' }, '/work/lc', '/home/someone', platform), platform).toBe('/work/lc/.venv/bin/python');
      expect(interpreterOf({ workspaceFolderValue: ' /usr/bin/python3.12 ' }, undefined, '/home/someone', platform), platform).toBe('/usr/bin/python3.12');
      expect(interpreterOf({ globalValue: '~/.pyenv/shims/python' }, undefined, '/home/someone', platform), platform).toBe('/home/someone/.pyenv/shims/python');
    }
  });
});

// README's "Run Examples" says the same, in its bullet "The interpreter": the setting's value first, and the fallback by system.
describe('README, "Run Examples": the interpreter (INFRA-210)', () => {
  // __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources. Whatever the checkout left: a reader sees no CRLF.
  const lines = readFileSync(resolve(__dirname, '..', '..', '..', 'docs', 'REFERENCE.md'), 'utf8').replace(/\r\n/g, '\n').split('\n');

  it('names the fallback by system: `python3`, and `python` on Windows', () => {
    // The first line of the bullet, and the lines of its own under it: to the next bullet, or to the end of its section
    const at = lines.findIndex((line) => line.startsWith('- **The interpreter** is the one the setting `python.defaultInterpreterPath` names'));
    expect(at, 'the bullet "The interpreter" of "Run Examples"').toBeGreaterThan(-1);
    const end = lines.findIndex((line, index) => index > at && (line.startsWith('- ') || line.startsWith('### ') || line === ''));
    const bullet = lines.slice(at, end === -1 ? undefined : end).join(' ');
    expect(bullet).toContain('`python.defaultInterpreterPath` names');
    // The clause itself, both names in it: "`python` on Windows" alone a negation or another place in the bullet would satisfy too (the review)
    expect(bullet, 'the fallback by system, as the code answers it').toContain('else `python3` — `python` on Windows');
  });
});
