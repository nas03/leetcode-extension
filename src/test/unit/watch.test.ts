import { readFileSync } from 'fs';
import { createRequire } from 'module';
import { join } from 'path';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';

// BACKLOG P2-153. `npm run watch` — VS Code's default build task, F5's `preLaunchTask` — was `tsc -watch -p ./`, which wrote tsc's
// unbundled `out/extension.js` over the bundle at every save. It is `scripts/watch.js` now: tsc's watch, with `npm run bundle`
// run when a compilation is done and before that is reported, so the task's problem matcher (`$tsc-watch`) ends on the bundle.

type Reporter = (diagnostic: { code: number }, newLine: string, options: object, errorCount?: number) => void;
interface Watch {
  bundlingReporter(report: Reporter, bundle: () => void): Reporter;
  COMPILATION_DONE: Set<number>;
  watchHost(typescript: typeof ts, bundle: () => void): ts.WatchCompilerHostOfConfigFile<ts.EmitAndSemanticDiagnosticsBuilderProgram>;
}

// Loaded by Node itself, not transformed: the script is CommonJS, and it watches only where it is `require.main`.
const root = join(__dirname, '..', '..', '..');
const watch = createRequire(join(__dirname, 'watch.test.ts'))(join(root, 'scripts', 'watch.js')) as Watch;

/** What TypeScript's own diagnostics are, by name: the table is in its runtime object, not in its typings. */
const diagnostics = (ts as unknown as { Diagnostics: Record<string, { code: number }> }).Diagnostics;

/** A status of the watch as TypeScript reports it: a message of no file. */
function status(code: number, messageText: string): ts.Diagnostic {
  return { code, messageText, category: ts.DiagnosticCategory.Message, file: undefined, start: undefined, length: undefined };
}

describe('npm run watch (BACKLOG P2-153)', () => {
  it('runs scripts/watch.js', () => {
    const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
    expect(manifest.scripts.watch).toBe('node ./scripts/watch.js');
  });

  it("bundles on TypeScript's two codes of a compilation done, and on no other", () => {
    expect([...watch.COMPILATION_DONE].sort()).toEqual([
      diagnostics.Found_1_error_Watching_for_file_changes.code,
      diagnostics.Found_0_errors_Watching_for_file_changes.code,
    ].sort());
    expect(watch.COMPILATION_DONE.has(diagnostics.Starting_compilation_in_watch_mode.code)).toBe(false);
    expect(watch.COMPILATION_DONE.has(diagnostics.File_change_detected_Starting_incremental_compilation.code)).toBe(false);
  });

  it.each([
    ['the start of the watch', diagnostics.Starting_compilation_in_watch_mode.code, ['report']],
    ['a change detected', diagnostics.File_change_detected_Starting_incremental_compilation.code, ['report']],
    ['a compilation done with no error', diagnostics.Found_0_errors_Watching_for_file_changes.code, ['bundle', 'report']],
    ['a compilation done with one error', diagnostics.Found_1_error_Watching_for_file_changes.code, ['bundle', 'report']],
  ])('on %s (code %s) it does %j, in that order', (_title, code, steps) => {
    const done: string[] = [];
    const reporter = watch.bundlingReporter(() => done.push('report'), () => done.push('bundle'));

    reporter({ code }, '\n', {});

    expect(done).toEqual(steps);
  });

  // What `npm run watch` runs is this host: creating it starts no watch (`createWatchProgram` does)
  it("watches the root's tsconfig.json, and its status reporter bundles when a compilation is done", () => {
    const bundle = vi.fn();
    const host = watch.watchHost(ts, bundle);
    const write = ts.sys.write;
    const written: string[] = [];
    ts.sys.write = (text: string) => { written.push(text); };
    try {
      host.onWatchStatusChange?.(status(diagnostics.Starting_compilation_in_watch_mode.code, 'Starting compilation in watch mode...'), '\n', {});
      expect(bundle).not.toHaveBeenCalled();
      host.onWatchStatusChange?.(status(diagnostics.Found_0_errors_Watching_for_file_changes.code, 'Found 0 errors. Watching for file changes.'), '\n', {}, 0);
    } finally {
      ts.sys.write = write;
    }

    expect(host.configFileName).toBe(join(root, 'tsconfig.json'));
    expect(bundle).toHaveBeenCalledTimes(1);
    expect(written.join('')).toContain('Found 0 errors. Watching for file changes.');
  });

  it('hands the status on to the reporter as it got it', () => {
    const calls: unknown[][] = [];
    const diagnostic = { code: diagnostics.Found_0_errors_Watching_for_file_changes.code };
    const options = { pretty: true };

    watch.bundlingReporter((...args) => calls.push(args), () => undefined)(diagnostic, '\r\n', options, 3);

    expect(calls).toHaveLength(1);
    expect(calls[0][0]).toBe(diagnostic);
    expect(calls[0].slice(1)).toEqual(['\r\n', options, 3]);
  });

  // A failed bundle must not end the watch, nor keep the matcher from seeing the compilation done: F5 would wait for ever
  it('reports a compilation done when the bundle fails', () => {
    const done: string[] = [];
    const reporter = watch.bundlingReporter(() => done.push('report'), () => {
      throw new Error('esbuild failed');
    });
    const write = process.stderr.write;
    const written: string[] = [];
    process.stderr.write = ((text: string) => { written.push(text); return true; }) as typeof process.stderr.write;
    try {
      reporter({ code: diagnostics.Found_1_error_Watching_for_file_changes.code }, '\n', {});
    } finally {
      process.stderr.write = write;
    }

    expect(done).toEqual(['report']);
    expect(written).toEqual(['npm run bundle failed: esbuild failed\n']);
  });
});
