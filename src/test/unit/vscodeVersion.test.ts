import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it } from 'vitest';
import {
  admits,
  ciVersionLines,
  floorArgument,
  floorLine,
  floorOf,
  floorSwitch,
  newestStable,
  profileDir,
  stepAsk,
  vscodeVersion,
} from '../vscodeVersion';

/**
 * `npm run test:ext:floor` (P2-5). `npm run test:ext` always runs the newest stable VS Code, so the oldest
 * version the extension declares was never run at run time. The run on that floor is opt-in (it downloads a
 * second VS Code), and nothing else notices when it quietly runs the newest release again: the script is
 * read here, together with the switch that selects the floor.
 */

// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const root = resolve(__dirname, '..', '..', '..');
const { engines, scripts } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as {
    engines: { vscode: string };
    scripts: Record<string, string>;
};

describe('the VS Code version src/test/runTest.ts asks for', () => {
    it('is the newest stable release unless --floor is among the arguments', () => {
        expect(vscodeVersion([], { engines })).toBeUndefined();
        expect(vscodeVersion(['--user-data-dir=/tmp/vscode-test'], { engines })).toBeUndefined();
    });

    it('is the oldest version engines.vscode admits with --floor', () => {
        expect(vscodeVersion([floorSwitch], { engines: { vscode: '^1.74.0' } })).toBe('1.74.0');
        expect(vscodeVersion([floorSwitch], { engines: { vscode: '~1.80.2' } })).toBe('1.80.2');
    });

    it('refuses, with --floor, a range that names no version instead of running the newest release', () => {
        for (const range of ['>=1.74.0', '^1.74', '1.x', '*', '', undefined, 42]) {
            expect(() => vscodeVersion([floorSwitch], { engines: { vscode: range } }), String(range)).toThrow('engines.vscode of package.json is');
        }
        expect(() => vscodeVersion([floorSwitch], {})).toThrow('engines.vscode of package.json is');
    });

    it('reads the floor of a range for whoever asks, with the range in the refusal', () => {
        expect(floorOf('^1.74.0')).toBe('1.74.0');
        expect(floorOf('~1.80.2')).toBe('1.80.2');
        // The manifest spec reads the floor through the same function: one rule for both.
        expect(floorOf(engines.vscode)).toMatch(/^\d+\.\d+\.\d+$/);
        expect(() => floorOf('>=1.74.0')).toThrow('engines.vscode of package.json is ">=1.74.0"');
    });

    it('names a version for package.json as it is', () => {
        expect(vscodeVersion([floorSwitch], { engines })).toMatch(/^\d+\.\d+\.\d+$/);
    });

    it('gives a named version a profile of its own, as short as the one without', () => {
        // [executed 2026-11-29] With one profile for both: a 1.74.0 instance that outlived its launcher kept the
        // profile's lock, and every later floor run failed with "Running extension tests from the command line
        // is currently only supported if no other instance of Code is running".
        const usual = profileDir('/tmp', '/repo');
        const floor = profileDir('/tmp', '/repo', '1.74.0');
        expect(floor).not.toBe(usual);
        expect(floor).not.toBe(profileDir('/tmp', '/repo', '1.148.0'));
        expect(profileDir('/tmp', '/other repo')).not.toBe(usual);
        // macOS limits the length of the socket paths VS Code creates in a profile: none may grow.
        expect(floor).toHaveLength(usual.length);
        // The same run gets the same profile back.
        expect(floor).toBe(profileDir('/tmp', '/repo', '1.74.0'));
        expect(usual).toBe(profileDir('/tmp', '/repo', undefined));
    });
});

describe('npm run test:ext:floor', () => {
    it('is npm run test:ext with the --floor switch', () => {
        // Without the switch the script would pass while running the newest release.
        expect(scripts['test:ext:floor']).toBe(`${scripts['test:ext']} ${floorSwitch}`);
    });

    it('is called by neither npm run test:ext nor npm run check', () => {
        // Opt-in: a second VS Code is downloaded for it.
        expect(scripts['test:ext']).not.toContain(floorSwitch);
        expect(scripts.check).not.toMatch(/test:ext/);
    });
});

/**
 * The VS Code `stable` resolves to for an extension, read by `newestStable` from the update service's list. CI's step before it restores
 * the VS Code build asks for that list, to key the cache on the build (src/test/ciVersions.ts, BACKLOG INFRA-12a); @vscode/test-electron
 * resolves the same for `npm run test:ext`, inside its download. That the two agree is read from the library's module: no spec asks the
 * service, and semver, which the library asks, is no dependency of this repository's.
 */
describe('the VS Code stable resolves to for an extension (newestStable)', () => {
  // The stable releases as the update service lists them: newest first.
  const listed = ['1.148.0', '1.147.2', '1.147.1', '1.100.3', '1.80.2', '1.80.1', '1.75.0', '1.74.0', '1.73.1'];

  it('is the first release of the list, newest first, that engines.vscode admits', () => {
    expect(newestStable(listed, '^1.74.0')).toBe('1.148.0');
    // The list is gone through in its order, as the library goes through it, not sorted again: what stands first is taken first.
    expect(newestStable(['1.80.2', '1.148.0'], '^1.74.0')).toBe('1.80.2');
    // Under ~ the minor is the range's: the list's first is passed over for the first of that minor.
    expect(newestStable(['1.148.0', '1.80.2', '1.80.1'], '~1.80.1')).toBe('1.80.2');
  });

  it('is the newest listed when the range admits none, as the library falls back to it with a warning', () => {
    // A major of its own: no release of the list is of the range's major.
    expect(newestStable(['2.0.0', '1.73.0'], '^1.74.0')).toBe('2.0.0');
    expect(newestStable(['2.1.0', '1.73.1', '1.73.0'], '^1.74.0')).toBe('2.1.0');
    // Control: 1.99.0 is admitted by ^1.74.0 — it is not a fallback that names it.
    expect(newestStable(['1.99.0', '1.73.0'], '^1.74.0')).toBe('1.99.0');
    expect(newestStable(['1.148.0', '1.81.0'], '~1.80.2')).toBe('1.148.0');
  });

  it('names a version for package.json as it is', () => {
    expect(newestStable(listed, engines.vscode)).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('refuses what is not a list, saying what was answered in its place', () => {
    for (const other of [undefined, null, '1.148.0', { versions: listed }, [], '']) {
      expect(() => newestStable(other, '^1.74.0'), String(other)).toThrow('not a list of the stable releases');
    }
    expect(() => newestStable('<html>maintenance</html>', '^1.74.0')).toThrow('"<html>maintenance</html>", not a list');
  });

  // Since CI run 47046266281 (2026-12-03): the live list holds "0.10.6-release" at 367, which the library's `semver.satisfies` passes over
  it('refuses a list whose first entry, the newest, is not a release, naming it', () => {
    for (const other of [147, '1.148', '1.148.0-insider', 'latest', '', null, undefined, ['1.147.0'], {}]) {
      expect(() => newestStable([other, '1.148.0', '1.146.0'], '^1.74.0'), String(other)).toThrow(' at 0: its newest entry is a release, x.y.z');
    }
  });

  it('passes over an entry after the first that is not a release, as the library does: it is never the version named', () => {
    for (const other of [147, '1.148', '1.149.0-insider', '0.10.6-release', 'latest', '', null, undefined, ['1.147.0'], {}]) {
      expect(newestStable(['1.148.0', other, '1.146.0'], '^1.74.0'), String(other)).toBe('1.148.0');
      // Where it stands before the first the range admits, the next release is named
      expect(newestStable(['2.0.0', other, '1.146.0'], '^1.74.0'), String(other)).toBe('1.146.0');
    }
    // The shape of the live list: hundreds of releases, an old entry of another form far down
    expect(newestStable(['1.149.0', '1.148.1', '0.10.6-release', '0.10.5'], '^1.74.0')).toBe('1.149.0');
  });

  it('refuses a range that names no version, with the range in the refusal', () => {
    expect(() => newestStable(listed, '>=1.74.0')).toThrow('engines.vscode of package.json is ">=1.74.0"');
    expect(() => newestStable(listed, undefined)).toThrow('engines.vscode of package.json is');
  });
});

describe('admits: whether a range of engines.vscode admits a release', () => {
  // [range, release, admitted]. Not below the floor, of the major the range names, and under ~ of its minor too.
  const cases: [string, string, boolean][] = [
    ['^1.74.0', '1.74.0', true],
    ['^1.74.0', '1.74.1', true],
    ['^1.74.0', '1.148.0', true],
    ['^1.74.0', '1.73.9', false],
    ['^1.74.0', '1.9.0', false],
    ['^1.74.0', '2.0.0', false],
    ['~1.74.0', '1.74.0', true],
    ['~1.74.0', '1.74.9', true],
    ['~1.74.0', '1.75.0', false],
    ['~1.74.0', '1.73.9', false],
    ['~1.80.2', '1.80.1', false],
    ['~1.80.2', '1.80.2', true],
    ['~1.80.2', '1.80.9', true],
    ['~1.80.2', '1.81.0', false],
    // Not semver's: a major of 0 has the caret keep the minor there, and no VS Code range ever had it.
    ['^0.2.3', '0.9.0', true],
  ];

  it.each(cases)('%s admits %s: %s', (range, release, admitted) => {
    expect(admits(range, release)).toBe(admitted);
  });

  it('refuses a range that names no version, as the floor does', () => {
    expect(() => admits('>=1.74.0', '1.148.0')).toThrow('engines.vscode of package.json is');
    expect(() => admits(undefined, '1.148.0')).toThrow('engines.vscode of package.json is');
  });
});

/**
 * The two lines CI's step outputs before it restores the VS Code build (src/test/ciVersions.ts; BACKLOG INFRA-12a): both found before either
 * is written, so that an answer half read leaves no line. What the step does with them is its own spec's (stableReleases.test.ts).
 */
describe('the lines CI outputs before it restores the VS Code build (ciVersionLines)', () => {
  it('are stable and floor, each a name=value line, in that order', () => {
    expect(ciVersionLines(['1.148.0', '1.74.0'], '^1.74.0')).toEqual(['stable=1.148.0', 'floor=1.74.0']);
    // The floor follows the range.
    expect(ciVersionLines(['1.148.0', '1.80.2'], '^1.80.2')).toEqual(['stable=1.148.0', 'floor=1.80.2']);
    // And the stable release follows it too: under ~ the newest of the range's minor, not the newest listed.
    expect(ciVersionLines(['1.148.0', '1.80.2'], '~1.80.2')).toEqual(['stable=1.80.2', 'floor=1.80.2']);
  });

  it('are refused, as the rules refuse, when the list or the range names no version: a half-read answer is no line', () => {
    expect(() => ciVersionLines([147, '1.148.0'], '^1.74.0')).toThrow(' at 0: ');
    expect(() => ciVersionLines([], '^1.74.0')).toThrow('not a list of the stable releases');
    expect(() => ciVersionLines(['1.148.0'], '>=1.74.0')).toThrow('engines.vscode of package.json is');
  });
});

/**
 * What CI's step was asked for by its arguments (src/test/ciVersions.ts; BACKLOG INFRA-124), and the one line it outputs for the floor's
 * build alone. The job that runs on the floor runs on a version `package.json` names, so its step needs none of the update service — whose
 * answer the step ends the process for where it cannot read it (INFRA-12b's decision): asked for `floor`, it asks nothing.
 */
describe("what CI's step was asked for by its arguments (stepAsk)", () => {
  // `process.argv` as plain Node gives a script — the executable, the script's name, then what was typed after it —, and what was typed.
  const script = resolve(root, 'out', 'test', 'ciVersions.js');
  const ask = (...given: string[]): 'both' | 'floor' => stepAsk(['node', script, ...given]);

  it('nothing: both builds — the stable release asked of the update service, the floor read after it', () => {
    expect(ask()).toBe('both');
  });

  it('floor, the argument by its name: the floor alone', () => {
    expect(floorArgument).toBe('floor');
    expect(ask('floor')).toBe('floor');
  });

  it.each([
    [['flooor'], 'a word misspelt'],
    [['stable'], "the other build's name"],
    [['--floor'], "the launcher's switch"],
    [['floor', 'again'], 'the floor and another argument'],
    [['--', 'floor'], 'the floor behind a separator'],
  ])('%j is refused — %s is read as neither —, naming what was given', (given) => {
    expect(() => ask(...given)).toThrow(`node out/test/ciVersions.js was given ${JSON.stringify(given)}:`);
  });
});

describe('the line of the floor alone (floorLine)', () => {
  it("is floor=<version>, the oldest version the range admits — as ciVersionLines writes it, without the update service's list", () => {
    expect(floorLine('^1.74.0')).toBe('floor=1.74.0');
    // A range of the spec's own: a floor written into the function would show.
    expect(floorLine('~1.80.2')).toBe('floor=1.80.2');
    expect(ciVersionLines(['1.148.0', '1.80.2'], '~1.80.2')).toEqual(['stable=1.80.2', floorLine('~1.80.2')]);
  });

  it('is refused, as the floor is, when the range names no version', () => {
    expect(() => floorLine('>=1.74.0')).toThrow('engines.vscode of package.json is ">=1.74.0"');
    expect(() => floorLine(undefined)).toThrow('engines.vscode of package.json is');
  });
});