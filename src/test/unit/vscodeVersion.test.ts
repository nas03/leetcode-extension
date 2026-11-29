import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it } from 'vitest';
import { floorOf, floorSwitch, profileDir, vscodeVersion } from '../vscodeVersion';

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
