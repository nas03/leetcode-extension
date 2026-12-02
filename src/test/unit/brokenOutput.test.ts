import { spawn } from 'child_process';
import { EventEmitter } from 'events';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import * as os from 'os';
import { join, resolve } from 'path';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { endRunWhenOutputFails, interruptRun } from '../brokenOutput';

/**
 * INFRA-10. `npm run test:ext 2>&1 | head` closed the launcher's output: runTests writes what VS Code prints to it, the write's
 * EPIPE went unhandled and the launcher died, leaving its VS Code holding the profile. `src/test/brokenOutput.ts` turns a
 * failed output into the interrupt runTests already answers by ending its VS Code.
 */

// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const root = resolve(__dirname, '..', '..', '..');
const epipe = () => Object.assign(new Error('write EPIPE'), { code: 'EPIPE' });

describe('a launcher whose output fails (src/test/brokenOutput.ts)', () => {
    it('interrupts the run once, on the first error of either stream, and the error throws nothing', () => {
        for (const failing of [0, 1]) {
            const streams = [new EventEmitter(), new EventEmitter()];
            const interrupt = vi.fn();
            endRunWhenOutputFails(streams, interrupt);
            // An 'error' with no listener throws: that is how the launcher died.
            expect(() => streams[failing].emit('error', epipe())).not.toThrow();
            expect(() => streams[1 - failing].emit('error', epipe())).not.toThrow();
            expect(() => streams[failing].emit('error', epipe())).not.toThrow();
            expect(interrupt, `stream ${failing} failed first`).toHaveBeenCalledTimes(1);
        }
    });

    it('hands the interrupt to runTests, whose SIGINT handler ends its VS Code, while it has one', () => {
        const emitted = vi.spyOn(process, 'emit').mockImplementation((() => true) as never);
        const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
        const handler = () => {};
        process.on('SIGINT', handler);
        try {
            interruptRun();
            expect(emitted).toHaveBeenCalledWith('SIGINT', 'SIGINT');
            expect(exit).not.toHaveBeenCalled();
        } finally {
            process.removeListener('SIGINT', handler);
            emitted.mockRestore();
            exit.mockRestore();
        }
    });

    it('ends the launcher with status 1 when nothing listens for SIGINT: no VS Code runs then', () => {
        const emitted = vi.spyOn(process, 'emit').mockImplementation((() => true) as never);
        const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
        const listening = process.listeners('SIGINT');
        process.removeAllListeners('SIGINT');
        try {
            interruptRun();
            expect(exit).toHaveBeenCalledWith(1);
            expect(emitted).not.toHaveBeenCalledWith('SIGINT', 'SIGINT');
        } finally {
            listening.forEach((listener) => process.on('SIGINT', listener));
            emitted.mockRestore();
            exit.mockRestore();
        }
    });

    it('hears a real pipe closed under a Node writing to it: the interrupt runs, no EPIPE ends the process', async () => {
        // The compiled module, as the launcher loads it: `npm run check` compiles before it tests.
        const compiled = resolve(root, 'out', 'test', 'brokenOutput.js');
        expect(existsSync(compiled), `${compiled} is missing: run npm run compile first`).toBe(true);
        const writer = (installed: boolean) => [
            `const { endRunWhenOutputFails } = require(${JSON.stringify(compiled)});`,
            installed ? "endRunWhenOutputFails([process.stdout], () => { require('fs').writeSync(2, 'interrupted'); process.exit(7); });" : '',
            "setInterval(() => process.stdout.write('x'.repeat(65536)), 1);",
        ].join('\n');
        const run = (installed: boolean) => new Promise<{ status: number | null; stderr: string }>((done) => {
            const child = spawn(process.execPath, ['-e', writer(installed)], { stdio: ['ignore', 'pipe', 'pipe'] });
            let stderr = '';
            child.stderr.on('data', (chunk) => (stderr += String(chunk)));
            child.stdout.once('data', () => child.stdout.destroy()); // as `head` does once it has its lines
            child.on('close', (status) => done({ status, stderr }));
        });
        const fixed = await run(true);
        expect(fixed).toEqual({ status: 7, stderr: 'interrupted' });
        // The control: without it the write's error ends the process, as it ended the launcher.
        const control = await run(false);
        expect(control.stderr).toContain('EPIPE');
        expect(control.status).toBe(1);
    }, 20_000);

    it('is installed by the launcher on its stdout and stderr before anything is downloaded or started', () => {
        const source = readFileSync(resolve(root, 'src', 'test', 'runTest.ts'), 'utf8');
        const installed = source.indexOf('    endRunWhenOutputFails([process.stdout, process.stderr], interruptRun);\n');
        expect(installed, 'the call, at the top of main()').toBeGreaterThan(-1);
        expect(installed).toBeLessThan(source.indexOf('await downloadVSCode('));
        expect(installed).toBeLessThan(source.indexOf('await runTests('));
    });
});

/**
 * INFRA-146. What a failed output does not cover: runTests ends the launcher itself — `process.exit(1)` once it has handled a SIGINT
 * and VS Code has closed with status 0 —, so the `finally` of the second launch (`runInFolder`, src/test/runTest.ts) does not run, and
 * [executed 2026-12-02, macOS arm64, VS Code 1.149.0] its folder and its profile stayed in the temporary folder. The listener of `exit`
 * runs there all the same, so the launch binds one before it starts VS Code.
 */
describe('what the second launch removes when the launcher exits inside it (src/test/brokenOutput.ts)', () => {
    /** The folders the runs below made, removed at the end of the spec: those alone, for the lanes share the temporary folder. */
    const made: string[] = [];

    /** A folder of this spec's under the temporary folder. */
    function folder(): string {
        const one = mkdtempSync(join(os.tmpdir(), 'infra146-'));
        made.push(one);
        return one;
    }
    const fs = "require('fs')";

    /** A Node of its own, given `paths` and running `lines`: how it ended, what it printed and what it wrote to stderr. */
    async function launched(lines: string[], paths: string[]): Promise<{ status: number | null; out: string; err: string }> {
        // The compiled module, as the launcher loads it: `npm run check` compiles before it tests.
        const compiled = resolve(root, 'out', 'test', 'brokenOutput.js');
        expect(existsSync(compiled), `${compiled} is missing: run npm run compile first`).toBe(true);
        return new Promise<{ status: number | null; out: string; err: string }>((done) => {
            const child = spawn(process.execPath, ['-e', [
                `const { removedOnExit } = require(${JSON.stringify(compiled)});`,
                `const paths = ${JSON.stringify(paths)};`,
                ...lines,
            ].join('\n')], { stdio: ['ignore', 'pipe', 'pipe'] });
            let out = '';
            let err = '';
            child.stdout!.on('data', (chunk) => { out += String(chunk); });
            child.stderr!.on('data', (chunk) => { err += String(chunk); });
            child.on('close', (status) => done({ status, out, err }));
        });
    }
    const stillThere = (paths: string[]) => paths.filter((one) => existsSync(one));

    afterEach(() => {
        made.splice(0).forEach((one) => rmSync(one, { recursive: true, force: true }));
    });

    it('removes what it was given where a `finally` does not run, and what it answers removes at once and unbinds', async () => {
        // The control: the library exits the launcher inside its caller's `try`, where what the `finally` would remove stays
        const alone = [folder(), folder()];
        const control = await launched([
            `try { process.exit(3); } finally { paths.forEach((one) => ${fs}.rmSync(one, { recursive: true, force: true })); }`,
        ], alone);
        expect(control.status).toBe(3);
        expect(stillThere(alone)).toEqual(alone);

        const removed = [folder(), folder()];
        const fixed = await launched(['const stop = removedOnExit(paths);', 'try { process.exit(3); } finally { stop(); }'], removed);
        expect(fixed.status).toBe(3);
        expect(stillThere(removed)).toEqual([]);

        // What it answers removes at once and unbinds: a folder made again after it stays through a later exit. Written with
        // `writeSync`: a pipe's write is not synchronous everywhere, and the exit follows at once
        const stopped = [folder()];
        const unbound = await launched([
            'const stop = removedOnExit(paths);',
            'stop();',
            `${fs}.writeSync(1, JSON.stringify(paths.filter((one) => ${fs}.existsSync(one))));`,
            `paths.forEach((one) => ${fs}.mkdirSync(one));`,
            'process.exit(3);',
        ], stopped);
        expect(unbound).toEqual({ status: 3, out: '[]', err: '' });
        expect(stillThere(stopped)).toEqual(stopped);
    });

    // A read-only folder blocks a removal on neither Windows nor an account of root
    it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('at exit tries each path on its own — one that cannot go is named and keeps neither the next nor the exit as asked —, and a failed removal keeps the listener', async () => {
        /** A folder that cannot go while its parent is read-only: the parent, made writable again by `release`. */
        function heldFolder(): { held: string; release: () => void } {
            const parent = folder();
            const held = join(parent, 'held');
            mkdirSync(held);
            writeFileSync(join(held, 'file'), 'x');
            chmodSync(parent, 0o555);
            return { held, release: () => chmodSync(parent, 0o755) };
        }
        const first = heldFolder();
        const next = folder();
        let each: { status: number | null; out: string; err: string };
        try {
            each = await launched(['removedOnExit(paths);', 'process.exit(3);'], [first.held, next]);
        } finally {
            first.release();
        }
        // A throw in a listener of `exit` would come out of `process.exit`: the status would not be 3
        expect(each.status).toBe(3);
        expect(existsSync(next)).toBe(false);
        expect(each.err).toContain(`left ${first.held} (`);
        expect(each.err).toContain('): remove it by hand');

        // What it answers throws where the old `finally` did, and removes before it unbinds: the path after the one that cannot
        // go is removed by the exit that follows
        const second = heldFolder();
        const after = folder();
        let failing: { status: number | null; out: string; err: string };
        try {
            failing = await launched([
                'const stop = removedOnExit(paths);',
                `try { stop(); ${fs}.writeSync(2, 'no throw'); } catch (error) { ${fs}.writeSync(2, 'threw: ' + error.code); }`,
                'process.exit(3);',
            ], [second.held, after]);
        } finally {
            second.release();
        }
        expect([failing.status, failing.out, failing.err.startsWith('threw: EACCES'), existsSync(after)]).toEqual([3, '', true, false]);
    });

    it('is what the second launch removes its folder and its profile with: bound once both exist, called by the `finally` around its runTests', () => {
        const file = ts.createSourceFile('runTest.ts', readFileSync(resolve(root, 'src', 'test', 'runTest.ts'), 'utf8'), ts.ScriptTarget.Latest, true);
        const calls: ts.CallExpression[] = [];
        const visit = (node: ts.Node): void => {
            if (ts.isCallExpression(node)) {
                calls.push(node);
            }
            ts.forEachChild(node, visit);
        };
        visit(file);
        const callee = (call: ts.CallExpression) => call.expression.getText(file);
        const installed = calls.filter((call) => callee(call) === 'removedOnExit');
        expect(installed.map((call) => call.getText(file))).toEqual(['removedOnExit([folder, userDataDir])']);
        // Both exist by then: the profile is the later of the two to be made
        const profile = calls.find((call) => call.getText(file).startsWith("mkdtempSync(path.join(os.tmpdir(), 'vscode-ws-')"));
        expect(profile).toBeDefined();
        expect(installed[0].getStart(file)).toBeGreaterThan(profile!.getEnd());
        // The name it is bound to is what the `finally` of the launch's `try` calls, and that `try` is the one that awaits runTests
        expect(ts.isVariableDeclaration(installed[0].parent)).toBe(true);
        const bound = (installed[0].parent as ts.VariableDeclaration).name.getText(file);
        const stops = calls.filter((call) => callee(call) === bound);
        expect(stops).toHaveLength(1);
        const block = stops[0].parent.parent;
        const attempt = block.parent;
        expect(ts.isBlock(block) && ts.isTryStatement(attempt) && attempt.finallyBlock === block).toBe(true);
        expect(attempt.getText(file)).toContain('await runTests(');
        expect(installed[0].getEnd()).toBeLessThan(attempt.getStart(file));
    });
});
