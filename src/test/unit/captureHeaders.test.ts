import { readdirSync, readFileSync } from 'fs';
import { relative, resolve, sep } from 'path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// BACKLOG P2-398, P2-436. CLAUDE.md's "Network" convention asks each capture's header to name its source (P2-299): the path under `handoff/repro/` for
// one of the investigation of 2026-11-28 — `combine-two-tables.json`, `r07-details-paid-missing-ranges.json`, `r10-daily.json` —, and for one a
// human made after that day the day and the script of `.claude/loop/live-capture/` that made it: `capture.mjs`, `capture2.mjs`, `capture3.mjs`,
// `capture4.mjs`, `capture5.mjs`, `capture6.mjs` or `capture7.mjs`. Every file under `src/test` that reads a capture is read here as TypeScript, and its header
// is held to the source of each kind of capture it reads (P2-398) — a `live-*.json` a script, `capture<n>.mjs`, any other capture
// `handoff/repro/` — and, for each capture it reads by name, to that capture's own source (P2-436): a `live-*.json` to the script that made it
// (`SCRIPT_OF`, below), a capture of the investigation's to its own name. A file reads a capture where one of its strings names a file of
// `responses/` — an import's path, a name handed to a reader —, where a template's text starts a name of the human's captures
// (`live-examples-${slug}.json`), and where it calls the suite's `capturedCrawler`, whose slug names a `live-examples-*.json` when it is a
// literal, in quotes or in a template with no substitution. Its header is its text up to its first statement that is no import, that statement's
// own comments with it; the imports are part of it, so an import's path names its capture, and for one of the investigation's read so the kind's
// source alone can be asked. What a header says of a capture past its source — the day, the item whose record names it — is not read. Where the
// name of a capture is not read — a template, a slug that is no literal —, the kind's source alone is asked. The table was read from BACKLOG's
// records by eye: no spec holds a row to its record, and in a header that names several scripts a row naming for a capture another of them
// passes. Not seen: `capturedCrawler` imported
// under another name or called through a property; a template whose `live-` is not at the start of its text or of a path's last part there
// (`${dir}/live-${x}.json`); a folder of captures read whole with no capture named. This file names every capture in its table, and its own
// header names all seven scripts and the investigation's three.

/** The folder of the captures. */
const RESPONSES = resolve(__dirname, 'responses');

/** The folder whose files are read: every TypeScript file under `src/test`, the captures' own folder aside. */
const TESTS = resolve(__dirname, '..');

/** The captures of the investigation of 2026-11-28, copied from `handoff/repro/`: every other capture is a human's, named `live-*.json`. */
const FROM_HANDOFF = ['combine-two-tables.json', 'r07-details-paid-missing-ranges.json', 'r10-daily.json'];

/**
 * The script that made each human's capture, read from BACKLOG's records (P2-436): a `Captured (human, <day>, .claude/loop/live-capture/<script>)`
 * line per script in the record of the item that asked for it — two read `Capture (human, …)` —, naming what it wrote. A header is held to each
 * capture's own script, so one naming another is red. A capture new to the folder gets its row here from its record: the spec is red until it
 * has one, and on a row whose capture is gone.
 */
const SCRIPT_OF: Record<string, string> = {
  // capture.mjs, 2026-11-30 (BACKLOG P2-31a, P2-46, P2-47, P2-59, P2-62, P2-63)
  'live-add-two-numbers.json': 'capture.mjs',
  'live-binary-tree-maximum-path-sum.json': 'capture.mjs',
  'live-daily.json': 'capture.mjs',
  'live-find-median-from-data-stream.json': 'capture.mjs',
  'live-list-page-past-end.json': 'capture.mjs',
  'live-list-page-skip100.json': 'capture.mjs',
  'live-lru-cache.json': 'capture.mjs',
  'live-meeting-rooms.json': 'capture.mjs',
  'live-merge-k-sorted-lists.json': 'capture.mjs',
  'live-minimum-window-substring.json': 'capture.mjs',
  'live-number-of-1-bits.json': 'capture.mjs',
  'live-reverse-bits.json': 'capture.mjs',
  'live-second-highest-salary.json': 'capture.mjs',
  'live-two-sum.json': 'capture.mjs',
  'live-word-frequency.json': 'capture.mjs',
  // capture2.mjs, 2026-11-30 (BACKLOG P2-73, P2-87)
  'live-examples-add-two-numbers.json': 'capture2.mjs',
  'live-examples-binary-tree-maximum-path-sum.json': 'capture2.mjs',
  'live-examples-lru-cache.json': 'capture2.mjs',
  'live-examples-meeting-rooms.json': 'capture2.mjs',
  'live-examples-two-sum.json': 'capture2.mjs',
  'live-hints-add-two-numbers.json': 'capture2.mjs',
  'live-hints-combine-two-tables.json': 'capture2.mjs',
  'live-hints-meeting-rooms.json': 'capture2.mjs',
  'live-hints-two-sum.json': 'capture2.mjs',
  // capture3.mjs, 2026-12-01 (BACKLOG P2-171, P2-182)
  'live-binary-tree-inorder-traversal.json': 'capture3.mjs',
  'live-examples-merge-sorted-array.json': 'capture3.mjs',
  'live-examples-rotate-array.json': 'capture3.mjs',
  // capture4.mjs, 2026-12-01 (BACKLOG P2-193)
  'live-examples-flatten-binary-tree-to-linked-list.json': 'capture4.mjs',
  'live-examples-reorder-list.json': 'capture4.mjs',
  // capture5.mjs, 2026-12-02 (BACKLOG P2-194)
  'live-examples-remove-duplicates-from-sorted-array.json': 'capture5.mjs',
  'live-examples-remove-element.json': 'capture5.mjs',
  // capture6.mjs, 2026-12-02 (BACKLOG P2-298)
  'live-list-page-skip0.json': 'capture6.mjs',
  'live-list-page-skip600.json': 'capture6.mjs',
  'live-list-page-skip700.json': 'capture6.mjs',
  'live-list-page-skip800.json': 'capture6.mjs',
  // capture7.mjs, 2026-12-08 (BACKLOG P2-393)
  'live-hints-alien-dictionary.json': 'capture7.mjs',
  'live-hints-find-minimum-in-rotated-sorted-array.json': 'capture7.mjs',
  'live-hints-longest-mirror-subsequence.json': 'capture7.mjs',
  'live-hints-remove-duplicates-from-sorted-array.json': 'capture7.mjs',
  'live-hints-remove-element.json': 'capture7.mjs',
  'live-hints-second-highest-salary.json': 'capture7.mjs',
};

/** The kind of a capture by its source: `script` for a human's (`live-*.json`), `handoff` for one of `handoff/repro/`. */
type Kind = 'script' | 'handoff';

/** A capture a file reads: by its file's name where the name is read, and by its kind alone where it is not. */
type Read = { capture?: string; kind: Kind };

/** What names each kind's source in a header. */
const SOURCE_OF: Record<Kind, RegExp> = { script: /\bcapture\d*\.mjs\b/, handoff: /\bhandoff\/repro\// };

const kindOf = (capture: string): Kind => (capture.startsWith('live-') ? 'script' : 'handoff');

/** Whether `name` is the name of a capture: one of the investigation's three, or a human's that the table holds. */
const isCapture = (name: string): boolean => FROM_HANDOFF.includes(name) || Object.prototype.hasOwnProperty.call(SCRIPT_OF, name);

/** `text` as a whole word in a header, its dots literal. */
const word = (text: string): RegExp => new RegExp(`\\b${text.replace(/\./g, '\\.')}\\b`);

/**
 * What names the source of what a file reads: a capture read by name, its own script for a human's and its own name for one of the
 * investigation's; a kind alone, whose capture is not read by name, any source of the kind.
 */
function sourceOf({ capture, kind }: Read): RegExp {
  if (capture === undefined) {
    return SOURCE_OF[kind];
  }
  return kindOf(capture) === 'script' ? word(SCRIPT_OF[capture]) : word(capture);
}

/** What the TypeScript `text` reads of the captures, each once: none where it reads no capture. */
function readsOf(text: string): Read[] {
  const source = ts.createSourceFile('read.ts', text, ts.ScriptTarget.Latest, true);
  const found = new Map<string, Read>();
  const add = (read: Read): void => {
    found.set(read.capture ?? read.kind, read);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const name = node.text.split('/').pop() ?? '';
      if (isCapture(name)) {
        add({ capture: name, kind: kindOf(name) });
      }
    } else if (ts.isTemplateHead(node) && /(^|\/)live-[^/]*$/.test(node.text)) {
      add({ kind: 'script' });
    } else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'capturedCrawler') {
      const slug = node.arguments[0];
      const named = slug !== undefined && (ts.isStringLiteral(slug) || ts.isNoSubstitutionTemplateLiteral(slug));
      const name = named ? `live-examples-${slug.text}.json` : '';
      add(isCapture(name) ? { capture: name, kind: 'script' } : { kind: 'script' });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...found.values()];
}

/** The kinds of capture the TypeScript `text` reads; none where it reads no capture. */
function kindsRead(text: string): Kind[] {
  return [...new Set(readsOf(text).map(({ kind }) => kind))].sort();
}

/** The header of the TypeScript `text`: up to its first statement that is no import, the comments before that statement with it. */
function headerOf(text: string): string {
  const source = ts.createSourceFile('read.ts', text, ts.ScriptTarget.Latest, true);
  const first = source.statements.find(statement => !ts.isImportDeclaration(statement) && !ts.isImportEqualsDeclaration(statement));
  return first === undefined ? text : text.slice(0, first.getStart(source));
}

/**
 * Of what `text` reads, what its header does not name the source of: each capture read by name whose own source is not named, by name and in
 * order, then each kind read whose source is not named.
 */
function unnamedSources(text: string): string[] {
  const header = headerOf(text);
  const reads = readsOf(text);
  const captures = reads.flatMap(({ capture, kind }) => (capture !== undefined && !sourceOf({ capture, kind }).test(header) ? [capture] : [])).sort();
  const kinds = kindsRead(text).filter(kind => !SOURCE_OF[kind].test(header));
  return [...captures, ...kinds];
}

/** Every TypeScript file under `dir`, the captures' folder aside, by its path under `src/test` with `/`. */
function typeScriptFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter(file => file.endsWith('.ts') && !resolve(dir, file).startsWith(RESPONSES + sep))
    .map(file => relative(TESTS, resolve(dir, file)).split(sep).join('/'))
    .sort();
}

const CAPTURES = readdirSync(RESPONSES).filter(file => file.endsWith('.json'));

/** What a header is to name for an unnamed `source`: a capture's own, with it; a kind's for a kind. */
const WANTED = (source: string): string =>
  isCapture(source)
    ? `${source} (its source: ${kindOf(source) === 'script' ? SCRIPT_OF[source] : 'its own name, under handoff/repro/'})`
    : `${source}: a capture whose name is not read (any ${source === 'script' ? 'capture<n>.mjs' : 'path under handoff/repro/'})`;

/** Every file under `src/test` that reads a capture, with the kinds it reads and what its header does not name the source of. */
const READERS = typeScriptFiles(TESTS)
  .map(file => {
    const text = readFileSync(resolve(TESTS, file), 'utf8');
    return { file, kinds: kindsRead(text), unnamed: unnamedSources(text) };
  })
  .filter(({ kinds }) => kinds.length > 0);

describe('the header of a file that reads a capture (BACKLOG P2-398, P2-436)', () => {
  it('names the source of each capture the file reads: the kind\'s, and each capture\'s own', () => {
    expect(READERS.filter(({ unnamed }) => unnamed.length > 0).map(({ file, unnamed }) => `${file}: ${unnamed.map(WANTED).join('; ')}`)).toEqual([]);
  });

  it('is asked of the files P2-398 names and of the two more it found, each read as reading the captures it does', () => {
    const kinds = Object.fromEntries(READERS.map(({ file, kinds }) => [file, kinds.join(' ')]));
    expect({
      captured: kinds['suite/captured.ts'],
      acceptance: kinds['suite/acceptance.test.ts'],
      debugExamples: kinds['suite/debugExamples.test.ts'],
      runExamples: kinds['suite/runExamples.test.ts'],
      showHints: kinds['suite/showHints.test.ts'],
      capturedTest: kinds['unit/captured.test.ts'],
      capturedList: kinds['unit/capturedList.ts'],
      local: kinds['unit/search/local.test.ts'],
      comments: kinds['unit/text/comments.test.ts'],
      html: kinds['unit/text/html.test.ts'],
      exampleCases: kinds['unit/text/exampleCases.test.ts'],
      runnerScript: kinds['unit/text/runnerScript.test.ts'],
      languages: kinds['unit/text/languages.test.ts'],
      examples: kinds['unit/examples.test.ts'],
      hints: kinds['unit/hints.test.ts'],
      literal: kinds['unit/text/literal.test.ts'],
    }).toEqual({
      captured: 'script',
      acceptance: 'script',
      debugExamples: 'script',
      runExamples: 'script',
      showHints: 'script',
      capturedTest: 'script',
      capturedList: 'script',
      local: 'script',
      comments: 'handoff',
      html: 'handoff',
      exampleCases: 'script',
      runnerScript: 'script',
      languages: 'handoff script',
      examples: 'handoff script',
      hints: 'handoff script',
      literal: 'script',
    });
    // A file that names a capture in a comment alone reads none: `newFile.test.ts` names problem 175's in one
    expect(kinds['suite/newFile.test.ts']).toBeUndefined();
  });

  it('is read of a capture of one of the two kinds alone: a human\'s, `live-*.json`, or one of the investigation\'s three', () => {
    expect(CAPTURES.filter(capture => !capture.startsWith('live-')).sort()).toEqual(FROM_HANDOFF);
    expect(CAPTURES.filter(capture => capture.startsWith('live-')).length).toBeGreaterThan(30);
  });
});

describe('each capture and its own source (BACKLOG P2-436)', () => {
  const file = (header: string, capture: string): string => `${header}\nimport a from './responses/${capture}';\nconst x = 1;`;

  it('the table has a row for every human\'s capture of the folder and for no other file, and names the seven scripts', () => {
    expect(Object.keys(SCRIPT_OF).sort()).toEqual(CAPTURES.filter(capture => kindOf(capture) === 'script').sort());
    expect([...new Set(Object.values(SCRIPT_OF))].sort()).toEqual(['capture.mjs', 'capture2.mjs', 'capture3.mjs', 'capture4.mjs', 'capture5.mjs', 'capture6.mjs', 'capture7.mjs']);
  });

  it.each(Object.entries(SCRIPT_OF))('%s: a header is held to %s, the script that made it', (capture, script) => {
    const other = script === 'capture2.mjs' ? 'capture.mjs' : 'capture2.mjs';
    expect(unnamedSources(file(`// a human's, 2026-11-30\n`, capture))).toEqual([capture, 'script']);
    expect(unnamedSources(file(`// ${capture} (2026-11-30, ${other})\n`, capture))).toEqual([capture]);
    expect(unnamedSources(file(`// ${script}\n`, capture))).toEqual([]);
  });

  it.each(FROM_HANDOFF)('%s: a header is held to its own name under handoff/repro/', (capture) => {
    const another = FROM_HANDOFF.find(name => name !== capture) ?? capture;
    const read = (header: string): string => `${header}\nconst x = captured('${capture}');\n`;
    expect(unnamedSources(read(`// handoff/repro/api-probe/responses/${another}`))).toEqual([capture]);
    expect(unnamedSources(read(`// ${capture}`))).toEqual(['handoff']);
    expect(unnamedSources(read(`// handoff/repro/text-pipeline/live/${capture}`))).toEqual([]);
    // The imports are part of a header, so an import's path names its capture: the folder is what is asked then
    expect(unnamedSources(file('// handoff/repro/', capture))).toEqual([]);
  });
});

describe('the reading of a header (BACKLOG P2-398, P2-436), on text of its own', () => {
  it.each([
    ['an import of a capture', "import a from './responses/live-two-sum.json';\nconst x = 1;", ['script']],
    ['a name handed to a reader', "const x = captured('r10-daily.json');", ['handoff']],
    ['a path as a template with no substitution', 'const x = read(`../responses/live-two-sum.json`);', ['script']],
    ['a template that starts a human\'s capture', 'const x = captured(`live-examples-${slug}.json`);', ['script']],
    ['a call of the suite\'s `capturedCrawler`', "const x = capturedCrawler('two-sum');", ['script']],
    ['both kinds', "import a from './responses/live-two-sum.json';\nimport b from './responses/r10-daily.json';", ['handoff', 'script']],
    ['a capture named in a comment alone', '// src/test/unit/responses/live-two-sum.json\nconst x = 1;', []],
    ['a name of no capture', "const x = captured('live-three-sum.json');", []],
    ['a name of no capture that every object has', "const x = captured('constructor');", []],
    ['a call of the suite\'s `capturedCrawler` on a slug in a template with no substitution', 'const x = capturedCrawler(`two-sum`);', ['script']],
  ])('reads %s', (_title, text, kinds) => {
    expect(kindsRead(text)).toEqual(kinds);
  });

  it('is the text up to the first statement that is no import, with the comments before that statement', () => {
    const text = "// one\nimport a from './responses/live-two-sum.json';\n// two, capture.mjs\n/** three */\nconst x = 1;\n// four\n";
    expect(headerOf(text)).toBe("// one\nimport a from './responses/live-two-sum.json';\n// two, capture.mjs\n/** three */\n");
  });

  it.each([
    ['the script that made a human\'s capture', "// capture.mjs\nimport a from './responses/live-two-sum.json';\nconst x = 1;", []],
    ['another script for a human\'s capture', "// capture2.mjs\nimport a from './responses/live-two-sum.json';\nconst x = 1;", ['live-two-sum.json']],
    ['the capture named, under another script', "// live-two-sum.json, 2026-11-30, capture2.mjs\nimport a from './responses/live-two-sum.json';\nconst x = 1;", ['live-two-sum.json']],
    ['no script for a human\'s capture', "// a human, 2026-11-30\nimport a from './responses/live-two-sum.json';\nconst x = 1;", ['live-two-sum.json', 'script']],
    ['the script past the header alone', "import a from './responses/live-two-sum.json';\nconst x = 1;\n// capture.mjs\n", ['live-two-sum.json', 'script']],
    ['a template: a capture whose name is not read, any script', "// capture6.mjs\nconst x = captured(`live-examples-${slug}.json`);", []],
    ['a template: a capture whose name is not read, no script', "// 2026-11-30\nconst x = captured(`live-examples-${slug}.json`);", ['script']],
    ['the capture of a literal slug, its own script named', "// capture2.mjs\nconst x = capturedCrawler('two-sum');", []],
    ['the capture of a literal slug, under another script', "// capture.mjs\nconst x = capturedCrawler('two-sum');", ['live-examples-two-sum.json']],
    ['the capture of a slug in a template with no substitution, under another script', "// capture.mjs\nconst x = capturedCrawler(`two-sum`);", ['live-examples-two-sum.json']],
    ['a name of no capture that every object has', "// a human's\nconst x = captured('constructor');", []],
    ['a script\'s look-alikes, its name lengthened and prefixed', "// capture2.mjsx, recapture2.mjs\nimport a from './responses/live-examples-two-sum.json';\nconst x = 1;", ['live-examples-two-sum.json', 'script']],
    ['several unnamed: the captures by name, then the kinds', "// a human's\nconst x = [captured('r10-daily.json'), captured('live-two-sum.json')];", ['live-two-sum.json', 'r10-daily.json', 'handoff', 'script']],
    ['a slug that is no literal: any script', "// capture6.mjs\nconst x = capturedCrawler(slug);", []],
    ['the path with the investigation\'s capture named', "// handoff/repro/api-probe/responses/r10-daily.json\nimport b from './responses/r10-daily.json';", []],
    ['the investigation\'s folder alone, an import: its path names the capture', "// handoff/repro/\nimport b from './responses/r10-daily.json';", []],
    ['the investigation\'s folder alone, a capture read by a call', "// handoff/repro/\nconst x = captured('r10-daily.json');", ['r10-daily.json']],
    ['the investigation\'s capture named, its folder not', "// r10-daily.json\nconst x = captured('r10-daily.json');", ['handoff']],
    ['a script for the investigation\'s', "// capture.mjs\nconst x = captured('r10-daily.json');", ['r10-daily.json', 'handoff']],
    ['one of the two for both kinds', "// handoff/repro/\nimport a from './responses/live-two-sum.json';\nimport b from './responses/r10-daily.json';", ['live-two-sum.json', 'script']],
  ])('finds %s', (_title, text, unnamed) => {
    expect(unnamedSources(text)).toEqual(unnamed);
  });
});
