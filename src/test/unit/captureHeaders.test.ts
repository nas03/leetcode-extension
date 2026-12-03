import { readdirSync, readFileSync } from 'fs';
import { relative, resolve, sep } from 'path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// BACKLOG P2-398. CLAUDE.md's "Network" convention asks each capture's header to name its source (P2-299): the path under `handoff/repro/` for
// one of the investigation of 2026-11-28, and for one a human made after that day the day and the script of `.claude/loop/live-capture/` —
// `capture.mjs`, `capture2.mjs`… — that made it. Every file under `src/test` that reads a capture is read here as TypeScript, and its header is
// held to naming the source of each kind of capture it reads: a `live-*.json` a script (`capture<n>.mjs`), any other capture `handoff/repro/`.
// A file reads a capture where one of its strings names a file of `responses/` — an import's path, a name handed to a reader —, where a
// template's text starts a name of the human's captures (`live-examples-${slug}.json`), and where it calls the suite's `capturedCrawler`, whose
// slug names a `live-examples-*.json`. Its header is its text up to its first statement that is no import, that statement's own comments with
// it. What a header says of each capture past its source — the day, the item whose record names it — is not read, nor which script it names:
// one script named covers every `live-*.json` the file reads (BACKLOG P2-436). Not seen: `capturedCrawler` imported under another name or called
// through a property; a template whose `live-` is not at the start of its text or of a path's last part there (`${dir}/live-${x}.json`); a
// folder of captures read whole with no capture named. This file reads captures of both kinds itself, and its own header names both sources.

/** The folder of the captures. */
const RESPONSES = resolve(__dirname, 'responses');

/** The folder whose files are read: every TypeScript file under `src/test`, the captures' own folder aside. */
const TESTS = resolve(__dirname, '..');

/** The captures of the investigation of 2026-11-28, copied from `handoff/repro/`: every other capture is a human's, named `live-*.json`. */
const FROM_HANDOFF = ['combine-two-tables.json', 'r07-details-paid-missing-ranges.json', 'r10-daily.json'];

/** The kind of a capture by its source: `script` for a human's (`live-*.json`), `handoff` for one of `handoff/repro/`. */
type Kind = 'script' | 'handoff';

/** What names each kind's source in a header. */
const SOURCE_OF: Record<Kind, RegExp> = { script: /\bcapture\d*\.mjs\b/, handoff: /\bhandoff\/repro\// };

const kindOf = (capture: string): Kind => (capture.startsWith('live-') ? 'script' : 'handoff');

/** The kinds of capture the TypeScript `text` reads, by the names of `captures`; none where it reads no capture. */
function kindsRead(text: string, captures: readonly string[]): Kind[] {
  const source = ts.createSourceFile('read.ts', text, ts.ScriptTarget.Latest, true);
  const kinds = new Set<Kind>();
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const name = node.text.split('/').pop() ?? '';
      if (captures.includes(name)) {
        kinds.add(kindOf(name));
      }
    } else if (ts.isTemplateHead(node) && /(^|\/)live-[^/]*$/.test(node.text)) {
      kinds.add('script');
    } else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'capturedCrawler') {
      kinds.add('script');
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...kinds].sort();
}

/** The header of the TypeScript `text`: up to its first statement that is no import, the comments before that statement with it. */
function headerOf(text: string): string {
  const source = ts.createSourceFile('read.ts', text, ts.ScriptTarget.Latest, true);
  const first = source.statements.find(statement => !ts.isImportDeclaration(statement) && !ts.isImportEqualsDeclaration(statement));
  return first === undefined ? text : text.slice(0, first.getStart(source));
}

/** The kinds of capture `text` reads whose source its header does not name. */
function unnamedSources(text: string, captures: readonly string[]): Kind[] {
  const header = headerOf(text);
  return kindsRead(text, captures).filter(kind => !SOURCE_OF[kind].test(header));
}

/** Every TypeScript file under `dir`, the captures' folder aside, by its path under `src/test` with `/`. */
function typeScriptFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter(file => file.endsWith('.ts') && !resolve(dir, file).startsWith(RESPONSES + sep))
    .map(file => relative(TESTS, resolve(dir, file)).split(sep).join('/'))
    .sort();
}

const CAPTURES = readdirSync(RESPONSES).filter(file => file.endsWith('.json'));

/** Every file under `src/test` that reads a capture, with the kinds whose source its header does not name. */
const READERS = typeScriptFiles(TESTS)
  .map(file => {
    const text = readFileSync(resolve(TESTS, file), 'utf8');
    return { file, kinds: kindsRead(text, CAPTURES), unnamed: unnamedSources(text, CAPTURES) };
  })
  .filter(({ kinds }) => kinds.length > 0);

describe('the header of a file that reads a capture (BACKLOG P2-398)', () => {
  it('names the source of each kind of capture the file reads', () => {
    expect(READERS.filter(({ unnamed }) => unnamed.length > 0).map(({ file, unnamed }) => `${file}: ${unnamed.join(', ')}`)).toEqual([]);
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

describe('the reading of a header (BACKLOG P2-398), on text of its own', () => {
  const captures = ['live-two-sum.json', 'r10-daily.json'];

  it.each([
    ['an import of a capture', "import a from './responses/live-two-sum.json';\nconst x = 1;", ['script']],
    ['a name handed to a reader', "const x = captured('r10-daily.json');", ['handoff']],
    ['a path as a template with no substitution', 'const x = read(`../responses/live-two-sum.json`);', ['script']],
    ['a template that starts a human\'s capture', 'const x = captured(`live-examples-${slug}.json`);', ['script']],
    ['a call of the suite\'s `capturedCrawler`', "const x = capturedCrawler('two-sum');", ['script']],
    ['both kinds', "import a from './responses/live-two-sum.json';\nimport b from './responses/r10-daily.json';", ['handoff', 'script']],
    ['a capture named in a comment alone', '// src/test/unit/responses/live-two-sum.json\nconst x = 1;', []],
    ['a name of no capture', "const x = captured('live-three-sum.json');", []],
  ])('reads %s', (_title, text, kinds) => {
    expect(kindsRead(text, captures)).toEqual(kinds);
  });

  it('is the text up to the first statement that is no import, with the comments before that statement', () => {
    const text = "// one\nimport a from './responses/live-two-sum.json';\n// two, capture.mjs\n/** three */\nconst x = 1;\n// four\n";
    expect(headerOf(text)).toBe("// one\nimport a from './responses/live-two-sum.json';\n// two, capture.mjs\n/** three */\n");
  });

  it.each([
    ['a script for a human\'s capture', "// capture2.mjs\nimport a from './responses/live-two-sum.json';\nconst x = 1;", []],
    ['no script for a human\'s capture', "// a human, 2026-11-30\nimport a from './responses/live-two-sum.json';\nconst x = 1;", ['script']],
    ['the script past the header alone', "import a from './responses/live-two-sum.json';\nconst x = 1;\n// capture.mjs\n", ['script']],
    ['the path for the investigation\'s', "// handoff/repro/api-probe/responses/r10-daily.json\nimport b from './responses/r10-daily.json';", []],
    ['a script for the investigation\'s', "// capture.mjs\nimport b from './responses/r10-daily.json';", ['handoff']],
    ['one of the two for both kinds', "// handoff/repro/\nimport a from './responses/live-two-sum.json';\nimport b from './responses/r10-daily.json';", ['script']],
  ])('finds %s', (_title, text, unnamed) => {
    expect(unnamedSources(text, captures)).toEqual(unnamed);
  });
});
