import { spawn } from 'child_process';
import { EventEmitter } from 'events';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import * as os from 'os';
import { join, resolve } from 'path';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { endRunWhenOutputFails, forcefulCloseMs, interruptRun, interruptWhenSignalled } from '../brokenOutput';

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
 * a real pipe asks for the write's error and for no one errno. The status was asked for the same way [executed 2026-12-05, the same
 * machine and Node, INFRA-166: a throwaway had the parent destroy its end of the pipe 0, 20, 100, 500 and 2000 ms after the first
 * chunk, its loop busy meanwhile, as a loaded worker's is late]: 12 children at each delay died the same death, status 1 and `EPIPE`;
 * the red gate of P2-383's record at the status alone came in none of the eleven clean gates of lane tooling on 2026-12-05, nor in
 * ten of CI's (the item's record in BACKLOG). With another kernel not measured beyond `EPIPE`, which a green gate of CI on Linux
 * has read each time; the job `windows` passed the gate with this control in CI runs 47114214272 and 47255356477, Node wording the
 * line `Error: EPIPE: broken pipe, write` there (INFRA-185) — red at `writeErrorOf`'s line in three of that job's gates until then,
 * the status line unreached.
 */
function writeErrorOf(report: string): string | undefined {
    // On Windows Node words the line otherwise — `Error: EPIPE: broken pipe, write` (INFRA-185, CI run 47090259084, Node v22.23.5) —,
    // the same errno before the description libuv gives it.
    const found = /^Error: (?:write (E[A-Z]+)|(E[A-Z]+): [^,\n]*, write)\r?$/m.exec(report);
    return found?.[1] ?? found?.[2];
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

    // INFRA-185. As Node v22.23.5 printed it on windows-latest (CI run 47090259084, the control below): the whole of the child's stderr,
    // as the job's log shows it — its lines' ends not shown there, `\n` here; the reader takes `\r\n` too.
    const DIED_OF_EPIPE_ON_WINDOWS = `node:events:497
      throw er; // Unhandled 'error' event
      ^

Error: EPIPE: broken pipe, write
    at Socket._write (node:internal/net:63:18)
    at writeOrBuffer (node:internal/streams/writable:572:12)
    at _write (node:internal/streams/writable:501:10)
    at Writable.write (node:internal/streams/writable:510:10)
    at Timeout._onTimeout ([eval]:3:34)
    at listOnTimeout (node:internal/timers:585:17)
    at process.processTimers (node:internal/timers:521:7)
Emitted 'error' event on Socket instance at:
    at emitErrorNT (node:internal/streams/destroy:170:8)
    at emitErrorCloseNT (node:internal/streams/destroy:129:3)
    at process.processTicksAndRejections (node:internal/process/task_queues:89:21) {
  errno: -4047,
  syscall: 'write',
  code: 'EPIPE'
}

Node.js v22.23.5
`;

    it("names EPIPE in the report Windows's Node writes of the write's error, whose line names the errno first, with its lines' ends either way", () => {
        expect(writeErrorOf(DIED_OF_EPIPE_ON_WINDOWS)).toBe('EPIPE');
        expect(writeErrorOf(DIED_OF_EPIPE_ON_WINDOWS.split('\n').join('\r\n'))).toBe('EPIPE');
        expect(DIED_OF_EPIPE_ON_WINDOWS).toContain("  syscall: 'write',\n  code: 'EPIPE'");
        // An error of that wording on no write is none
        expect(writeErrorOf(DIED_OF_EPIPE_ON_WINDOWS.replace('broken pipe, write', 'broken pipe, read'))).toBeUndefined();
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

    /**
     * The process as a spec can give it to `interruptRun`: `emit` and `exit` mocked, the clock fake — the second SIGINT is a timer, and a real
     * one would run in the spec's own process —, and what the launcher has to say on stderr kept. `restore` undoes all three; a SIGINT
     * listener is the spec's own to bind and to remove.
     */
    function mocked() {
        vi.useFakeTimers();
        const emitted = vi.spyOn(process, 'emit').mockImplementation((() => true) as never);
        const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
        const said = vi.spyOn(console, 'error').mockImplementation(() => {});
        return {
            exit,
            said,
            // `emit`'s typings are of one overload of it: the calls are read as they came
            sigints: () => (emitted.mock.calls as unknown[][]).filter(([event]) => event === 'SIGINT'),
            restore: () => {
                said.mockRestore();
                emitted.mockRestore();
                exit.mockRestore();
                vi.useRealTimers();
            },
        };
    }

    it('hands the interrupt to runTests, whose SIGINT handler ends its VS Code, while it has one', () => {
        const process_ = mocked();
        const handler = () => {};
        process.on('SIGINT', handler);
        try {
            interruptRun();
            expect(process_.sigints()).toEqual([['SIGINT', 'SIGINT']]);
            expect(process_.exit).not.toHaveBeenCalled();
            // What follows the first is the next spec's; here the timer is run with `emit` still mocked, and is gone
            vi.runOnlyPendingTimers();
            expect(vi.getTimerCount()).toBe(0);
        } finally {
            process.removeListener('SIGINT', handler);
            process_.restore();
        }
    });

    it('ends the launcher with status 1 when nothing listens for SIGINT: no VS Code runs then, and no second signal is due', () => {
        const process_ = mocked();
        const listening = process.listeners('SIGINT');
        process.removeAllListeners('SIGINT');
        try {
            interruptRun();
            expect(process_.exit).toHaveBeenCalledWith(1);
            expect(process_.sigints()).toEqual([]);
            expect(vi.getTimerCount()).toBe(0);
        } finally {
            listening.forEach((listener) => process.on('SIGINT', listener));
            process_.restore();
        }
    });

    // INFRA-159. A main process of VS Code that does not take SIGINT holds the launcher for ever: the library's first handler has sent the
    // signal and waits for VS Code to close. So SIGINT is emitted again after `forcefulCloseMs` — a second Ctrl+C, whose answer is the
    // library's forceful close —, once: a third would find the library's second handler gone, and it removes itself.
    it('emits SIGINT again once, after the stated time, where the launcher still runs, and says so on stderr', () => {
        const process_ = mocked();
        const handler = () => {};
        process.on('SIGINT', handler);
        try {
            interruptRun();
            expect(process_.sigints()).toEqual([['SIGINT', 'SIGINT']]);
            vi.advanceTimersByTime(forcefulCloseMs - 1);
            expect(process_.sigints()).toHaveLength(1);
            vi.advanceTimersByTime(1);
            expect(process_.sigints()).toEqual([['SIGINT', 'SIGINT'], ['SIGINT', 'SIGINT']]);
            expect(process_.said).toHaveBeenCalledTimes(1);
            expect(process_.said).toHaveBeenCalledWith(`[test:ext] VS Code has not closed ${forcefulCloseMs} ms after the interrupt: SIGINT again, the forceful close`);
            expect(process_.exit).not.toHaveBeenCalled();
            vi.advanceTimersByTime(forcefulCloseMs * 4);
            expect(process_.sigints()).toHaveLength(2);
            expect(process_.said).toHaveBeenCalledTimes(1);
            expect(vi.getTimerCount()).toBe(0);
        } finally {
            process.removeListener('SIGINT', handler);
            process_.restore();
        }
    });

    it('emits it again after the time it is given', () => {
        const process_ = mocked();
        const handler = () => {};
        process.on('SIGINT', handler);
        try {
            interruptRun(300);
            vi.advanceTimersByTime(299);
            expect(process_.sigints()).toHaveLength(1);
            vi.advanceTimersByTime(1);
            expect(process_.sigints()).toHaveLength(2);
            expect(process_.said).toHaveBeenCalledWith('[test:ext] VS Code has not closed 300 ms after the interrupt: SIGINT again, the forceful close');
        } finally {
            process.removeListener('SIGINT', handler);
            process_.restore();
        }
    });

    // The review of INFRA-159. `interruptRun` is handed on as a callback, and were it bound as a listener of a signal it would be called
    // with the signal's name: no number, and no time — a timer asked for it would not wait.
    it('takes the launcher\'s time where what it is given is none: a signal\'s name, as a listener of one is called', () => {
        const process_ = mocked();
        const handler = () => {};
        process.on('SIGINT', handler);
        try {
            (interruptRun as (againAfterMs?: unknown) => void)('SIGTERM');
            expect(process_.sigints()).toHaveLength(1);
            vi.advanceTimersByTime(forcefulCloseMs - 1);
            expect(process_.sigints()).toHaveLength(1);
            vi.advanceTimersByTime(1);
            expect(process_.sigints()).toHaveLength(2);
            expect(process_.said).toHaveBeenCalledWith(`[test:ext] VS Code has not closed ${forcefulCloseMs} ms after the interrupt: SIGINT again, the forceful close`);
        } finally {
            process.removeListener('SIGINT', handler);
            process_.restore();
        }
    });

    // The launch ended in between, and nobody listens: as at the first, the launcher ends with status 1 — it is not a third that is due.
    it('ends the launcher with status 1 where nothing listens for SIGINT by the time the second is due', () => {
        const process_ = mocked();
        const handler = () => {};
        process.on('SIGINT', handler);
        try {
            interruptRun();
            process.removeListener('SIGINT', handler);
            vi.advanceTimersByTime(forcefulCloseMs);
            expect(process_.sigints()).toHaveLength(1);
            expect(process_.exit).toHaveBeenCalledWith(1);
        } finally {
            process.removeListener('SIGINT', handler);
            process_.restore();
        }
    });

    it('gives VS Code longer than the longest close measured on the first signal, 1.6 s (INFRA-146)', () => {
        expect(forcefulCloseMs).toBeGreaterThan(1_600);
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
        // asked (INFRA-153): EPIPE, or on macOS ENOTCONN too, in Windows's wording too (`writeErrorOf`, above).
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

    /** What the launcher's stand-in binds, on lines of their own and named, that a spec reads their order. */
    const removing = 'removedOnExit(paths);'; // as the second launch binds it, before its runTests
    // As the handler runTests binds for SIGINT, once its VS Code has closed with status 0: it ends the launcher with status 1
    const closing = "process.on('SIGINT', () => { require('fs').writeSync(1, 'closing VS Code\\n'); process.exit(1); });";
    const wrapped = 'void interruptWhenSignalled(process, interruptRun, () => new Promise(() => setInterval(() => {}, 1000)));';
    /** What the spec waits for before it sends its signal. */
    const readyLine = "process.stdout.write('ready\\n');";

    /** The code of the launcher's stand-in, its launch wrapped as the launcher wraps it or not; `compiled` is the module it loads. */
    const standIn = (installed: boolean, compiled: string, made: string[]): string => [
        `const { interruptRun, interruptWhenSignalled, removedOnExit } = require(${JSON.stringify(compiled)});`,
        `const paths = ${JSON.stringify(made)};`,
        removing,
        closing,
        // The launch, never over by itself, with a timer keeping the Node up while it runs — as the process of its VS Code keeps
        // the launcher up: a listener of a signal alone does not [executed 2026-12-03, Node v24.18.0, macOS: with one and nothing
        // else, a Node ends with 0 once its script is done]
        installed ? wrapped : 'void new Promise(() => setInterval(() => {}, 1000));',
        readyLine, // once the listeners above are bound
    ].join('\n');

    it('has its stand-in of the launcher print its ready once its listeners are bound', () => {
        // The spec sends its signal once it reads `ready`, and a signal that lands before its listener is bound is Node's default: the
        // stand-in ends by it, as INFRA-191's stand-in of VS Code did by its SIGINT (GOTCHAS.md, the stand-in's ready line; BACKLOG INFRA-192).
        // [executed 2026-12-03, macOS arm64, Node v24.18.0] With the line moved first, the two rows below were red in five of six, three runs of
        // the file: the stand-in wrapped as the launcher is died of the signal, `null` and the signal where 1 was due, its folders left. Held
        // here by whole lines too, which no timing can leave green.
        for (const installed of [true, false]) {
            const lines = standIn(installed, 'brokenOutput.js', ['made']).split('\n');
            const ready = lines.indexOf(readyLine);
            for (const line of installed ? [removing, closing, wrapped] : [removing, closing]) {
                expect(lines.indexOf(line), `installed ${installed}: ${line}`).toBeGreaterThan(-1);
                expect(ready, `installed ${installed}: ready, once ${line} is bound`).toBeGreaterThan(lines.indexOf(line));
            }
        }
    });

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
            const run = (installed: boolean) => new Promise<{ status: number | null; signal: string | null; out: string; left: string[] }>((done) => {
                const child = spawn(process.execPath, ['-e', standIn(installed, compiled, made)], { stdio: ['ignore', 'pipe', 'pipe'] });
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

/**
 * INFRA-159. A main process of VS Code that does not take SIGINT — stopped, or hung — holds the launcher for ever: the library's first
 * handler sends the signal and waits for VS Code to close, and only a second SIGINT makes its second handler kill the tree (`killTree`,
 * with 9). [executed 2026-12-03, macOS arm64, VS Code 1.149.0, the integrator's run; the item's record] The main process stopped and the
 * launcher's output closed, the launcher was still running 90 s later, VS Code's eight processes with it. So `interruptRun` emits SIGINT
 * again after `forcefulCloseMs`. Here a Node of the spec's own stands in for the launcher — the compiled module's, with the library's two
 * handlers as its `innerRunTests` binds them —, and a Node of its own, with a helper of its own, for VS Code; the time is the spec's, and
 * the kill is the library's own script. The real VS Code, stopped, is the record's run.
 */
describe('a VS Code that does not close on the first SIGINT: SIGINT again, and the library\'s forceful close (src/test/brokenOutput.ts)', () => {
    /** The folders the runs below made, removed at the end of the spec: those alone, for the lanes share the temporary folder. */
    const made: string[] = [];

    /** A folder of this spec's under the temporary folder. */
    function folder(): string {
        const one = mkdtempSync(join(os.tmpdir(), 'infra159-'));
        made.push(one);
        return one;
    }

    const library = (...under: string[]): string => resolve(root, 'node_modules', '@vscode', 'test-electron', ...under);
    // The library's own script, which its `killTree` runs on Linux and on macOS with 9: every child down the tree, then the process itself.
    const killTreeScript = library('killTree.sh');

    /** What keeps a stand-in up, and ends it with the one that started it: its stdin is that one's pipe, and ends when that one is gone. */
    const orphans = "process.stdin.resume(); process.stdin.on('end', () => process.exit(0)); setInterval(() => {}, 1000);";

    /** VS Code's stand-in binds its listener of SIGINT on a line of its own: it closes on the signal, or takes no notice of it. */
    const listens = (closes: boolean): string => (closes ? "process.on('SIGINT', () => process.exit(0));" : "process.on('SIGINT', () => {});");

    /** What the launcher waits for — the pid of the stand-in's helper —, printed on a line of the stand-in's own. */
    const pidLine = "process.stdout.write(String(helper.pid) + '\\n');";

    /** The code of VS Code's stand-in — it prints the pid of the helper it starts, which takes no notice of SIGINT —, which closes on SIGINT or takes no notice of it. */
    const vsCode = (closes: boolean): string => [
        "const { spawn } = require('child_process');",
        `const helper = spawn(process.execPath, ['-e', ${JSON.stringify(`process.on('SIGINT', () => {}); ${orphans}`)}], { stdio: ['pipe', 'ignore', 'ignore'] });`,
        // Its listener is bound before the pid is printed, which is its "ready": the launcher answers the spec's signal at once with a SIGINT to
        // it, and with no listener bound a signal is the kernel's default — the stand-in dies of it. It printed first: [executed 2026-12-03, macOS
        // arm64, Node v24.18.0] one red in seven runs, in the row that closes on the first; the listener bound 50 ms after the line red in both
        // rows in each of two runs, the line 50 ms after the binding green in both in one (GOTCHAS.md, the stand-in's ready line; BACKLOG INFRA-191)
        listens(closes),
        pidLine,
        orphans,
    ].join('\n');

    /** What the launcher's stand-in binds, on lines of their own and named, that a spec reads their order (BACKLOG INFRA-192). */
    const removes = 'removedOnExit(paths);';
    const gracefully = "process.on('SIGINT', ctrlc1);";
    const wraps = (againAfter: number): string =>
        `void interruptWhenSignalled(process, () => interruptRun(${againAfter}), () => new Promise(() => setInterval(() => {}, 1000)));`;
    /** What the spec waits for before it sends its SIGTERM: the pids of VS Code's stand-in and of its helper, once that one has printed it. */
    const launcherReady = "vscode.stdout.once('data', (pid) => writeSync(1, `ready ${vscode.pid} ${String(pid).trim()}\\n`));";

    /** The code of the launcher's stand-in: the compiled module's, and the library's handlers as `innerRunTests` binds them. */
    const launcher = (vscode: string, againAfter: number, paths: string[]): string => [
        "const { spawn } = require('child_process');",
        "const { writeSync } = require('fs');",
        `const { interruptRun, interruptWhenSignalled, removedOnExit } = require(${JSON.stringify(resolve(root, 'out', 'test', 'brokenOutput.js'))});`,
        `const paths = ${JSON.stringify(paths)};`,
        removes, // as the second launch binds it, before its runTests
        'let exitRequested = false;',
        // Its stdin is this stand-in's pipe, as VS Code's is the launcher's: it ends when this one is gone, and the stand-in with it
        `const vscode = spawn(process.execPath, ['-e', ${JSON.stringify(vscode)}], { stdio: ['pipe', 'pipe', 'ignore'] });`,
        'const ctrlc2 = () => {',
        "  writeSync(1, 'Closing VS Code forcefully\\n');",
        "  process.removeListener('SIGINT', ctrlc2);",
        '  exitRequested = true;',
        `  spawn('sh', [${JSON.stringify(killTreeScript)}, String(vscode.pid), '9'], { stdio: 'ignore' });`,
        '};',
        'const ctrlc1 = () => {',
        "  process.removeListener('SIGINT', ctrlc1);",
        "  process.on('SIGINT', ctrlc2);",
        "  writeSync(1, 'Closing VS Code gracefully\\n');",
        '  exitRequested = true;',
        "  vscode.kill('SIGINT');",
        '};',
        gracefully,
        'vscode.on(\'close\', (code, signal) => {',
        '  writeSync(1, `Exit code: ${code ?? signal}\\n`);',
        "  process.removeListener('SIGINT', ctrlc1);", // as its `finally` does once the launch's promise has settled
        "  process.removeListener('SIGINT', ctrlc2);",
        "  if (exitRequested && process.listenerCount('SIGINT') === 0) {",
        '    process.exit(1);',
        '  }',
        '});',
        // The launch, never over by itself: its timer keeps the Node up, as the process of its VS Code keeps the launcher up
        wraps(againAfter),
        launcherReady, // once all above is bound
    ].join('\n');

    interface Ended {
        status: number | null;
        signal: string | null;
        /** What the stand-in printed from the library's first line: the pids of its ready line are not held. */
        printed: string;
        err: string;
        /** The folders it was to remove on its exit that are still there. */
        left: string[];
        /** Of VS Code's stand-in and of its helper. */
        pids: number[];
    }

    /** The launcher's stand-in started, and sent SIGTERM once VS Code's stand-in has printed its helper's pid; how it ended, `watchdog` at most. */
    function run(closes: boolean, againAfter: number, watchdog: number): Promise<Ended> {
        const paths = [folder(), folder()];
        return new Promise<Ended>((done) => {
            const child = spawn(process.execPath, ['-e', launcher(vsCode(closes), againAfter, paths)], { stdio: ['ignore', 'pipe', 'pipe'] });
            let out = '';
            let err = '';
            child.stdout!.on('data', (chunk) => { out += String(chunk); });
            child.stderr!.on('data', (chunk) => { err += String(chunk); });
            let kill = setTimeout(() => child.kill('SIGKILL'), 15_000); // a stand-in that never says it is ready
            child.stdout!.once('data', () => {
                clearTimeout(kill);
                // A run whose launcher is held ends by the watchdog, as a launcher held for ever would not: counted from the signal
                kill = setTimeout(() => child.kill('SIGKILL'), watchdog);
                child.kill('SIGTERM');
            });
            child.on('close', (status, signal) => {
                clearTimeout(kill);
                const ready = /^ready (\d+) (\d+)\n/.exec(out);
                done({
                    status,
                    signal,
                    printed: out.slice(ready?.[0].length ?? out.length),
                    err,
                    left: paths.filter((one) => existsSync(one)),
                    pids: ready ? [Number(ready[1]), Number(ready[2])] : [],
                });
            });
        });
    }

    const alive = (pid: number): boolean => {
        try {
            process.kill(pid, 0);
            return true;
        } catch {
            return false;
        }
    };

    /** Whether no process has either pid now, asked for 3 s: a process killed is gone once its parent has taken notice of it. */
    async function gone(pids: number[]): Promise<boolean> {
        for (const until = performance.now() + 3_000; pids.some(alive) && performance.now() < until; await new Promise((done) => setTimeout(done, 50))) {
            // asked again until they are gone or the time is past
        }
        return pids.every((pid) => !alive(pid));
    }

    /** Ends what a run left — the stand-ins are the spec's —: SIGKILL to each pid that lives. */
    const endLeft = (pids: number[]): void => {
        for (const pid of pids) {
            try {
                process.kill(pid, 'SIGKILL');
            } catch {
                // gone already
            }
        }
    };

    afterEach(() => {
        made.splice(0).forEach((one) => rmSync(one, { recursive: true, force: true }));
    });

    it('VS Code\'s stand-in binds its listener of SIGINT before it prints the pid the launcher waits for', () => {
        // The launcher answers the spec's signal with a SIGINT to the stand-in at once, and with no listener bound a signal is the kernel's
        // default: a stand-in that printed its pid first died of it in one red of seven runs (GOTCHAS.md, the stand-in's ready line; BACKLOG
        // INFRA-191). With the two lines swapped the rows below passed, in the one run it was tried — the window is between two lines of a
        // script —, so this holds the order, by whole lines: the helper's code holds the listener's text too, on another line.
        for (const closes of [true, false]) {
            const lines = vsCode(closes).split('\n');
            const bound = lines.indexOf(listens(closes));
            expect(bound, `closes ${closes}: the listener's line`).toBeGreaterThan(-1);
            expect(lines.indexOf(pidLine), `closes ${closes}: the pid's line, once the listener is bound`).toBeGreaterThan(bound);
        }
    });

    it('the launcher\'s stand-in prints its ready once its listeners are bound', () => {
        // The spec sends its SIGTERM once it reads `ready`, and a SIGTERM that lands before `interruptWhenSignalled` is bound is Node's default:
        // the stand-in ends by it, as VS Code's did by its SIGINT above (BACKLOG INFRA-192). Its ready is written from a `data` callback, which
        // runs on a later turn than the script's own lines: [executed 2026-12-03, macOS arm64, Node v24.18.0] with the line moved up to right
        // after VS Code's stand-in is started, the rows below were green in three runs of the file. So this holds the order, by whole lines,
        // against an edit that binds a listener later than the script's own turn or writes the ready from it. Of the listeners above, those of a
        // signal and of the exit alone: `vscode.on('close', …)` answers no signal sent to this stand-in, and is left out.
        const lines = launcher(vsCode(true), forcefulCloseMs, ['made']).split('\n');
        const ready = lines.indexOf(launcherReady);
        for (const line of [removes, gracefully, wraps(forcefulCloseMs)]) {
            expect(lines.indexOf(line), line).toBeGreaterThan(-1);
            expect(ready, `ready, once ${line} is bound`).toBeGreaterThan(lines.indexOf(line));
        }
    });

    // Not on Windows [read, not run]: a spec's child.kill cannot deliver SIGTERM to a listener of Node's there
    it.skipIf(process.platform === 'win32')('has SIGINT sent again once the time is past, and the tree of that VS Code killed: the launcher ends by itself with status 1, and what its exit removes is gone', async () => {
        expect(existsSync(killTreeScript), `${killTreeScript} is missing: it is the library's own`).toBe(true);
        // The control, the integrator's run: with the second SIGINT not due for long, the launcher is held, and nothing is removed
        const held = await run(false, 60_000, 1_500);
        endLeft(held.pids);
        expect([held.status, held.signal, held.err]).toEqual([null, 'SIGKILL', '']);
        expect(held.left).toHaveLength(2);
        expect(held.printed).toBe('Closing VS Code gracefully\n');

        const ended = await run(false, 300, 15_000);
        endLeft(ended.pids);
        expect([ended.status, ended.signal, ended.left]).toEqual([1, null, []]);
        expect(ended.printed).toBe('Closing VS Code gracefully\nClosing VS Code forcefully\nExit code: SIGKILL\n');
        expect(ended.err).toBe('[test:ext] VS Code has not closed 300 ms after the interrupt: SIGINT again, the forceful close\n');
        expect(await gone(ended.pids), 'VS Code and its helper').toBe(true);
    }, 30_000);

    it.skipIf(process.platform === 'win32')('has nothing sent again to a VS Code that closes on the first: the launcher ends with status 1 once it has closed, and says nothing of a second', async () => {
        const closed = await run(true, forcefulCloseMs, 15_000);
        endLeft(closed.pids);
        expect([closed.status, closed.signal, closed.left]).toEqual([1, null, []]);
        expect(closed.printed).toBe('Closing VS Code gracefully\nExit code: 0\n');
        expect(closed.err).toBe('');
    }, 30_000);

    // A listener of a signal alone does not keep a Node's event loop alive (CLAUDE.md, Gotchas), and the timer does not either: a launcher that has
    // nothing left to wait for ends as it would have. Not on Windows for the listener's sake, as the rows above.
    it.skipIf(process.platform === 'win32')('keeps the launcher up by nothing but the timer: with nothing else to wait for it ends before the second is due', async () => {
        const child = spawn(process.execPath, ['-e', [
            `const { interruptRun } = require(${JSON.stringify(resolve(root, 'out', 'test', 'brokenOutput.js'))});`,
            "process.on('SIGINT', () => {});",
            'interruptRun(60_000);',
        ].join('\n')], { stdio: 'ignore' });
        const ended = new Promise<number | null>((done) => {
            const kill = setTimeout(() => child.kill('SIGKILL'), 10_000);
            child.on('exit', (status) => {
                clearTimeout(kill);
                done(status);
            });
        });
        expect(await ended).toBe(0);
    }, 15_000);

    // Read in @vscode/test-electron itself, 3.1.0: what the second SIGINT stands on. Red after a bump of the library means read its
    // `innerRunTests` and `killTree` again.
    it('stands on what the library does with a second SIGINT, read in its source', () => {
        const runTest = readFileSync(library('out', 'runTest.js'), 'utf8');
        // The first handler gives way to the second and sends VS Code SIGINT; the second kills the tree of the process it spawned.
        expect(runTest).toMatch(/const ctrlc1 = \(\) => \{\n {8}process\.removeListener\(SIGINT, ctrlc1\);\n {8}process\.on\(SIGINT, ctrlc2\);\n {8}console\.log\('Closing VS Code gracefully\. Press Ctrl\+C to force close\.'\);\n {8}exitRequested = true;\n {8}cmd\.kill\(SIGINT\);/);
        expect(runTest).toMatch(/const ctrlc2 = \(\) => \{\n {8}console\.log\('Closing VS Code forcefully\.'\);\n {8}process\.removeListener\(SIGINT, ctrlc2\);\n {8}exitRequested = true;\n {8}\(0, util_1\.killTree\)\(cmd\.pid, true\);\n {4}\};/);
        // And once it has handled a SIGINT and VS Code has closed, the launcher is ended with status 1 — its timers with it: the second
        // is emitted only where VS Code has not closed.
        expect(runTest).toMatch(/if \(exitRequested && process\.listenerCount\(SIGINT\) === 0\) \{\n {8}process\.exit\(1\);\n {4}\}/);
        const util = readFileSync(library('out', 'util.js'), 'utf8');
        // On Linux and on macOS the tree is killed by the library's own script, with 9 where `force` is
        expect(util).toMatch(/cp = \(0, child_process_1\.spawn\)\('sh', \[path\.resolve\(__dirname, '\.\.\/killTree\.sh'\), processId\.toString\(\), force \? '9' : '15'\], \{/);
        const script = readFileSync(killTreeScript, 'utf8');
        expect(script).toMatch(/\nterminateTree\(\) \{\n\tfor cpid in \$\(\/usr\/bin\/pgrep -P \$1\); do\n\t\tterminateTree \$cpid\n\tdone\n\tkill -\$SIGNAL \$1 > \/dev\/null 2>&1\n\}\n\nterminateTree \$ROOT_PID/);
    });
});
