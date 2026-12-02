'use strict';
// `npm run watch` (BACKLOG P2-153): tsc's watch, as `tsc -watch -p ./` ran it, with `npm run bundle` after every compilation.
// tsc writes its unbundled `out/extension.js` at each save; the bundle, which `main` names and VS Code runs, is written over it
// before the compilation is reported done — so that VS Code's background task (`$tsc-watch`, which waits for the line "Found N
// errors. Watching for file changes.") lets F5 start only once the bundle is there, and the suite's bundle spec finds the bundle.
// No dependency of its own: TypeScript's watch API and the package's own `bundle` script.

const { execSync } = require('child_process');
const path = require('path');

const root = path.join(__dirname, '..');

// What TypeScript reports when a compilation of the watch is done: "Found 1 error. Watching for file changes." (6193) and
// "Found {0} errors. Watching for file changes." (6194). Its start is 6031 ("Starting compilation in watch mode...") and 6032.
const COMPILATION_DONE = new Set([6193, 6194]);

/**
 * A watch status reporter that runs `bundle` when a compilation is done, before `report` tells it: `report` is TypeScript's own
 * reporter, which prints the lines VS Code's problem matcher reads. A bundle that fails is told on stderr, and the watch goes on.
 */
function bundlingReporter(report, bundle) {
  return (diagnostic, newLine, options, errorCount) => {
    if (COMPILATION_DONE.has(diagnostic.code)) {
      try {
        bundle();
      } catch (error) {
        process.stderr.write(`npm run bundle failed: ${error instanceof Error ? error.message : String(error)}\n`);
      }
    }
    report(diagnostic, newLine, options, errorCount);
  };
}

/** The package's own `bundle` script, at the root, its output shown. */
function runBundle() {
  execSync('npm run bundle --silent', { cwd: root, stdio: 'inherit' });
}

/**
 * The watch's host over `ts` (TypeScript): the root's tsconfig.json, TypeScript's own reporters, and the status reporter run
 * through `bundlingReporter` with `bundle`. Output is pretty where it is a terminal — as `tsc -watch` has it when tsconfig.json
 * sets no `pretty`, which it does not.
 */
function watchHost(ts, bundle) {
  const pretty = ts.sys.writeOutputIsTTY !== undefined && ts.sys.writeOutputIsTTY();
  return ts.createWatchCompilerHost(
    path.join(root, 'tsconfig.json'),
    {},
    ts.sys,
    ts.createEmitAndSemanticDiagnosticsBuilderProgram,
    ts.createDiagnosticReporter(ts.sys, pretty),
    bundlingReporter(ts.createWatchStatusReporter(ts.sys, pretty), bundle),
  );
}

function main() {
  const ts = require('typescript');
  ts.createWatchProgram(watchHost(ts, runBundle));
}

if (require.main === module) {
  main();
}

module.exports = { bundlingReporter, COMPILATION_DONE, watchHost };
