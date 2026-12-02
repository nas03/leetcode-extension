import { spawn } from 'child_process';
import { EventEmitter } from 'events';
import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it, vi } from 'vitest';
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
