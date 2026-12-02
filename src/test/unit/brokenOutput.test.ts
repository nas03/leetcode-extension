import { spawn } from 'child_process';
import { EventEmitter } from 'events';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import * as os from 'os';
import { join, resolve } from 'path';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { endRunWhenOutputFails, interruptRun, interruptWhenSignalled } from '../brokenOutput';

/**
 * INFRA-10. `npm run test:ext 2>&1 | head` closed the launcher's output: runTests writes what VS Code prints to it, the write's
 * EPIPE went unhandled and the launcher died, leaving its VS Code holding the profile. `src/test/brokenOutput.ts` turns a
 * failed output into the interrupt runTests already answers by ending its VS Code.
 */

// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const root = resolve(__dirname, '..', '..', '..');
const epipe = () => Object.assign(new Error('write EPIPE'), { code: 'EPIPE' });

/**
 * INFRA-153. The errno Node names in its report of a child that died of its stdout's write — its line `Error: write EPIPE` —, or
 * undefined where the report names no write error. Which errno is the kernel's, and not one: [executed 2026-12-03, macOS arm64,
 * Node v24.18.0, a throwaway that ran the control of the spec below 54026 times] with the reader of the pipe gone, macOS answered
 * `EPIPE` in 53546 children and `ENOTCONN` in the other 480 — none of 4938 run one at a time on an idle machine or beside ten
 * busy loops, 175 of 24872 with eight writing at once, 305 of 24216 with eight at once and the unit suite running beside; the kernel's
 * window between the two, not read — and every child ended alike, status 1 and an 'error' event nobody heard. So a control over
 * a real pipe asks for the write's error and for no one errno. With another kernel not measured beyond `EPIPE`, which a green gate
 * of CI on Linux has read each time; the gate of the Windows job has not been read (INFRA-128).
 */
function writeErrorOf(report: string): string | undefined {
    return /^Error: write (E[A-Z]+)\r?$/m.exec(report)?.[1];
}

/**
 * INFRA-153. What the control of "hears a real pipe closed under a Node writing to it" reads of the child that died: the code of the
 * write's error, whichever the kernel answered. The two reports are whole stderrs the throwaway counted, as Node printed them.
 */
describe("the code of the write that ended a Node writing to a closed pipe, read from its report (writeErrorOf)", () => {
    // As Node v24.18.0 printed them on macOS arm64, 2026-12-03: the whole of each child's stderr, nothing cut.
    const DIED_OF_EPIPE = `node:events:487
      throw er; // Unhandled 'error' event
      ^

Error: write EPIPE
    at afterWriteDispatched (node:internal/stream_base_commons:159:15)
    at writeGeneric (node:internal/stream_base_commons:150:3)
    at Socket._writeGeneric (node:net:1026:11)
    at Socket._write (node:net:1038:8)
    at writeOrBuffer (node:internal/streams/writable:570:12)
    at _write (node:internal/streams/writable:499:10)
    at Writable.write (node:internal/streams/writable:508:10)
    at Timeout._onTimeout ([eval]:3:34)
    at listOnTimeout (node:internal/timers:605:17)
    at process.processTimers (node:internal/timers:541:19)
Emitted 'error' event on Socket instance at:
    at emitErrorNT (node:internal/streams/destroy:170:8)
    at emitErrorCloseNT (node:internal/streams/destroy:129:3)
    at process.processTicksAndRejections (node:internal/process/task_queues:90:21) {
  errno: -32,
  code: 'EPIPE',
  syscall: 'write'
}

Node.js v24.18.0
`;
    const DIED_OF_ENOTCONN = `node:events:487
      throw er; // Unhandled 'error' event
      ^

Error: write ENOTCONN
    at WriteWrap.onWriteComplete [as oncomplete] (node:internal/stream_base_commons:87:19)
Emitted 'error' event on Socket instance at:
    at emitErrorNT (node:internal/streams/destroy:170:8)
    at emitErrorCloseNT (node:internal/streams/destroy:129:3)
    at process.processTicksAndRejections (node:internal/process/task_queues:90:21) {
  errno: -57,
  code: 'ENOTCONN',
  syscall: 'write'
}

Node.js v24.18.0
`;

    it.each([
        ['EPIPE', DIED_OF_EPIPE],
        ['ENOTCONN', DIED_OF_ENOTCONN],
    ])("names %s where the report is of the write's error", (code, report) => {
        expect(writeErrorOf(report)).toBe(code);
        // Each report says the same of itself in the lines Node prints after the stack
        expect(report).toContain(`  code: '${code}',\n  syscall: 'write'`);
    });

    it("names nothing where the report is of another death, or where EPIPE is a word of a line that is no write error", () => {
        // Written here, of the shape of Node's reports: not captures
        const DIED_OF_ANOTHER_ERROR = `node:internal/modules/cjs/loader:1380
  throw err;
  ^

Error: Cannot find module '/no/such/module'
    at Module._resolveFilename (node:internal/modules/cjs/loader:1377:15) {
  code: 'MODULE_NOT_FOUND',
  requireStack: []
}

Node.js v24.18.0
`;
        // A text the control's toContain('EPIPE'), before INFRA-153, took for the pipe's error: EPIPE is in it and no line is a write's error
        const MENTIONS_EPIPE = `(node:1) ExperimentalWarning: EPIPE is a word of this line
Error: read ECONNRESET
    at TCP.onStreamRead (node:internal/stream_base_commons:216:20) {
  errno: -54,
  code: 'ECONNRESET',
  syscall: 'read'
}
`;
        expect(writeErrorOf(DIED_OF_ANOTHER_ERROR)).toBeUndefined();
        expect(writeErrorOf(MENTIONS_EPIPE)).toBeUndefined();
        expect(writeErrorOf('')).toBeUndefined();
    });
});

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
        // The control: without it the write's error ends the process, as it ended the launcher. Which errno the kernel answers is not
        // asked (INFRA-153): EPIPE, or on macOS ENOTCONN too (`writeErrorOf`, above).
        const control = await run(false);
        expect(writeErrorOf(control.stderr), control.stderr).toBeDefined();
        expect(control.status, control.stderr).toBe(1);
    }, 20_000);

    it('is installed by the launcher on its stdout and stderr before anything is downloaded or started', () => {
        const source = readFileSync(resolve(root, 'src', 'test', 'runTest.ts'), 'utf8');
        const installed = source.indexOf('    endRunWhenOutputFails([process.stdout, process.stderr], interruptRun);\n');
        expect(installed, 'the call, at the top of main()').toBeGreaterThan(-1);
        expect(installed).toBeLessThan(source.indexOf('await downloadVSCode('));
        // Before the first launch's options end, whether or not that launch is wrapped since INFRA-152
        expect(installed).toBeLessThan(source.indexOf('vscodeExecutablePath }'));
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
        // The name it is bound to is what the `finally` of the launch's `try` calls, and that `try` is the one that awaits the launch: its
        // `runTests`, wrapped as INFRA-152 has each launch, and nothing else called in it
        expect(ts.isVariableDeclaration(installed[0].parent)).toBe(true);
        const bound = (installed[0].parent as ts.VariableDeclaration).name.getText(file);
        const stops = calls.filter((call) => callee(call) === bound);
        expect(stops).toHaveLength(1);
        const block = stops[0].parent.parent;
        const attempt = block.parent;
        expect(ts.isBlock(block) && ts.isTryStatement(attempt) && attempt.finallyBlock === block).toBe(true);
        // `attempt`, as the line above holds it to be
        const tried = attempt as ts.TryStatement;
        const inside = calls.filter((call) => call.getStart(file) > tried.tryBlock.getStart(file) && call.getEnd() < tried.tryBlock.getEnd());
        expect(inside.map(callee)).toEqual(['interruptWhenSignalled', 'runTests']);
        expect(ts.isAwaitExpression(inside[0].parent)).toBe(true);
        expect(installed[0].getEnd()).toBeLessThan(attempt.getStart(file));
    });
});

/**
 * INFRA-152. A SIGTERM — `kill <pid of the launcher>` — or a SIGHUP — a terminal closed — while a launch runs. runTests listens for SIGINT
 * alone, so by Node's default the launcher ended at once: no listener of `exit` runs for a signal, `removedOnExit` removed nothing, and
 * [executed 2026-12-03, macOS arm64, VS Code 1.149.0] a SIGTERM in the second launch left its folder and its profile in the temporary
 * folder, its VS Code going on with no one reading it. `interruptWhenSignalled` makes each of the two the interrupt a failed output is,
 * around each of the launcher's two `runTests`.
 */
describe('SIGTERM and SIGHUP during a launch (src/test/brokenOutput.ts)', () => {
    const ending = ['SIGTERM', 'SIGHUP'] as const;

    it('interrupts the launch on each of them, as often as each comes, and listens for neither nor for SIGINT once the launch is over', async () => {
        const signals = new EventEmitter();
        const interrupt = vi.fn();
        let end!: (value: string) => void;
        let heardWhenCalled!: number[];
        const launch = vi.fn(() => {
            // Read as the launch is called: the listeners are bound before it, so no signal lands between the two
            heardWhenCalled = [...ending, 'SIGINT'].map((signal) => signals.listenerCount(signal));
            return new Promise<string>((resolve) => (end = resolve));
        });
        const running = interruptWhenSignalled(signals, interrupt, launch);
        // SIGINT is not listened for: Ctrl+C is the library's own, and heard here again one press would be the forceful close
        expect(heardWhenCalled).toEqual([1, 1, 0]);
        // A second one is the forceful close: the library's second handler runs on a second SIGINT alone (INFRA-146)
        signals.emit('SIGTERM');
        signals.emit('SIGTERM');
        signals.emit('SIGHUP');
        expect(interrupt).toHaveBeenCalledTimes(3);
        end('done');
        await expect(running).resolves.toBe('done');
        for (const signal of ending) {
            expect(signals.listenerCount(signal), signal).toBe(0);
        }
        signals.emit('SIGTERM');
        expect(interrupt).toHaveBeenCalledTimes(3);
    });

    it('listens for neither once the launch has failed', async () => {
        const signals = new EventEmitter();
        const interrupt = vi.fn();
        const running = interruptWhenSignalled(signals, interrupt, async () => {
            throw new Error('Test run failed with code 1');
        });
        await expect(running).rejects.toThrow('Test run failed with code 1');
        signals.emit('SIGTERM');
        signals.emit('SIGHUP');
        expect(interrupt).not.toHaveBeenCalled();
        for (const signal of ending) {
            expect(signals.listenerCount(signal), signal).toBe(0);
        }
    });

    // Not on Windows [read, not run]: a spec's child.kill cannot deliver either signal to a listener of Node's there, so neither row could run
    for (const signal of ending) {
        it.skipIf(process.platform === 'win32')(`to a real ${signal} does what Ctrl+C does to runTests — its SIGINT handler runs, then its exit —, and what that exit removes is gone`, async () => {
            // The compiled module, as the launcher loads it: `npm run check` compiles before it tests.
            const compiled = resolve(root, 'out', 'test', 'brokenOutput.js');
            expect(existsSync(compiled), `${compiled} is missing: run npm run compile first`).toBe(true);
            const made = [mkdtempSync(join(os.tmpdir(), 'infra152-')), mkdtempSync(join(os.tmpdir(), 'infra152-'))];
            const node = (installed: boolean) => [
                `const { interruptRun, interruptWhenSignalled, removedOnExit } = require(${JSON.stringify(compiled)});`,
                `const paths = ${JSON.stringify(made)};`,
                'removedOnExit(paths);', // as the second launch binds it, before its runTests
                // As the handler runTests binds for SIGINT, once its VS Code has closed with status 0: it ends the launcher with status 1
                "process.on('SIGINT', () => { require('fs').writeSync(1, 'closing VS Code\\n'); process.exit(1); });",
                // The launch, never over by itself, with a timer keeping the Node up while it runs — as the process of its VS Code keeps
                // the launcher up: a listener of a signal alone does not [executed 2026-12-03, Node v24.18.0, macOS: with one and nothing
                // else, a Node ends with 0 once its script is done]
                installed
                    ? 'void interruptWhenSignalled(process, interruptRun, () => new Promise(() => setInterval(() => {}, 1000)));'
                    : 'void new Promise(() => setInterval(() => {}, 1000));',
                "process.stdout.write('ready\\n');", // once the listeners above are bound
            ].join('\n');
            const run = (installed: boolean) => new Promise<{ status: number | null; signal: string | null; out: string; left: string[] }>((done) => {
                const child = spawn(process.execPath, ['-e', node(installed)], { stdio: ['ignore', 'pipe', 'pipe'] });
                let out = '';
                child.stdout!.on('data', (chunk) => { out += String(chunk); });
                child.stdout!.once('data', () => child.kill(signal));
                // A run whose signal did not end its Node leaves none behind on the launch's timer
                const watchdog = setTimeout(() => child.kill('SIGKILL'), 15_000);
                child.on('close', (status, by) => {
                    clearTimeout(watchdog);
                    done({ status, signal: by, out, left: made.filter((one) => existsSync(one)) });
                });
            });
            try {
                // The control: without it the signal is Node's default, which ends the process with no `exit`
                const control = await run(false);
                expect([control.status, control.signal, control.out, control.left]).toEqual([null, signal, 'ready\n', made]);
                const fixed = await run(true);
                expect([fixed.status, fixed.signal, fixed.out, fixed.left]).toEqual([1, null, 'ready\nclosing VS Code\n', []]);
            } finally {
                made.forEach((one) => rmSync(one, { recursive: true, force: true }));
            }
        }, 20_000);
    }

    it('is what the launcher starts both its launches with — process and interruptRun — and every runTests of it is inside one, awaited', () => {
        const file = ts.createSourceFile('runTest.ts', readFileSync(resolve(root, 'src', 'test', 'runTest.ts'), 'utf8'), ts.ScriptTarget.Latest, true);
        const calls: ts.CallExpression[] = [];
        const visit = (node: ts.Node): void => {
            if (ts.isCallExpression(node)) {
                calls.push(node);
            }
            ts.forEachChild(node, visit);
        };
        visit(file);
        const name = (call: ts.CallExpression) => call.expression.getText(file);
        const wrapped = calls.filter((call) => name(call) === 'interruptWhenSignalled');
        expect(wrapped.map((call) => call.arguments.slice(0, 2).map((argument) => argument.getText(file)))).toEqual([['process', 'interruptRun'], ['process', 'interruptRun']]);
        const launches = calls.filter((call) => name(call) === 'runTests');
        expect(launches).toHaveLength(2);
        for (const [index, launch] of launches.entries()) {
            // The launch is all the arrow function holds, and the launcher waits for what wraps it: the listeners stay as long as it runs
            const around = launch.parent;
            expect(ts.isArrowFunction(around) && around.body === launch, `launch ${index + 1} is the body of an arrow function`).toBe(true);
            expect(around, `launch ${index + 1}`).toBe(wrapped[index].arguments[2]);
            expect(ts.isAwaitExpression(wrapped[index].parent), `launch ${index + 1} is awaited`).toBe(true);
        }
    });
});
