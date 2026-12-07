import { readFileSync } from 'fs';
import { resolve } from 'path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { lineOfTheHalf } from '../suite/packageHalf';

// BACKLOG INFRA-202. The suite's spec on the package sortedcontainers (src/test/suite/runExamples.test.ts, the spec of P2-111) has one title
// for both of its halves, so a run's log said nowhere which ran: on CI it was read from the line the step of the package prints (BACKLOG
// P2-200), and on a machine that has the package from nothing. Since INFRA-202 the spec prints a line naming the half it took, made by
// `lineOfTheHalf` (src/test/suite/packageHalf.ts), which is run here on each half. And the spec file is read here as TypeScript: it is red where
// its spec on the package prints no line or more than one, a line that is not `console.log(lineOfTheHalf(hasPackage))`, one printed from a
// function of the spec's own or after its first run of the examples — a red run is to say its half too —, where it calls no `runExamples` by
// that name, so the place of its line is not read, where the outcome the spec expects is not asserted by that `hasPackage` in an assertion,
// and where `lineOfTheHalf` is not imported by name from `./packageHalf`. Not seen: where the spec declares its `hasPackage` and from what —
// the interpreter of its probe is the spec of the coupling's to read (src/test/unit/ciWorkflow.test.ts), and whether it ends in 0 is
// nobody's: a probe that misled would make the spec red on the machine it did, its line wrong with it —; and an assertion is known by
// `assert` alone: one made through another name is red until this follows it.

// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const FILE = 'src/test/suite/runExamples.test.ts';

function parse(file: string, text: string): ts.SourceFile {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
}

/** `expression` with what only wraps another taken off: parentheses, `as`, a type assertion, `!`, `satisfies`. */
function unwrapped(expression: ts.Expression): ts.Expression {
  if (ts.isParenthesizedExpression(expression) || ts.isAsExpression(expression) || ts.isTypeAssertionExpression(expression)
    || ts.isNonNullExpression(expression) || ts.isSatisfiesExpression(expression)) {
    return unwrapped(expression.expression);
  }
  return expression;
}

/** The identifier `expression` names where, what only wraps it taken off, it is one; else `undefined`. */
function nameOf(expression: ts.Expression | undefined): string | undefined {
  if (expression === undefined) {
    return undefined;
  }
  const bare = unwrapped(expression);
  return ts.isIdentifier(bare) ? bare.text : undefined;
}

/** The text of `expression` where, what only wraps it taken off, it is a string literal; else `undefined`. */
function stringOf(expression: ts.Expression | undefined): string | undefined {
  if (expression === undefined) {
    return undefined;
  }
  const bare = unwrapped(expression);
  return ts.isStringLiteralLike(bare) ? bare.text : undefined;
}

/**
 * Every node in `node`'s tree, itself apart, that `holds`, in order: from a function declared in it too, save where `own` is set — then from
 * `node`'s own code alone, for what a function of its own does, it does when that is called, and no sooner.
 */
function nodesIn<T extends ts.Node>(node: ts.Node, holds: (child: ts.Node) => child is T, own = false): T[] {
  const found: T[] = [];
  const visit = (child: ts.Node): void => {
    if (holds(child)) {
      found.push(child);
    }
    if (!own || !ts.isFunctionLike(child)) {
      ts.forEachChild(child, visit);
    }
  };
  ts.forEachChild(node, visit);
  return found;
}

/** How a call names what it calls: `name(…)`, `object.name(…)` and `name?.(…)` by the identifier's or the property's name, `console.log(…)` whole; a call of anything else names nothing. */
function called(call: ts.CallExpression): string {
  const callee = unwrapped(call.expression);
  if (ts.isPropertyAccessExpression(callee)) {
    return nameOf(callee.expression) === 'console' ? `console.${callee.name.text}` : callee.name.text;
  }
  return nameOf(callee) ?? '';
}

/** Every call in `node`'s tree of what `called` names `name`, in order, `own` as `nodesIn` reads it. A name in a comment or in a string is no call. */
function callsIn(node: ts.Node, name: string, own = false): ts.CallExpression[] {
  return nodesIn(node, ts.isCallExpression, own).filter((call) => called(call) === name);
}

/** Every call in `node`'s own code of a method of `assert` — `assert.strictEqual(…)`, `assert.deepStrictEqual(…)` —, in order. */
function assertionsIn(node: ts.Node): ts.CallExpression[] {
  return nodesIn(node, ts.isCallExpression, true).filter((call) => {
    const callee = unwrapped(call.expression);
    return ts.isPropertyAccessExpression(callee) && nameOf(callee.expression) === 'assert';
  });
}

/** Whether `call` is the suite's spec on the package: a `test(…)` whose title ends with `(P2-111)`. */
function titledWithIt(call: ts.CallExpression): boolean {
  return stringOf(call.arguments[0])?.endsWith('(P2-111)') === true;
}

/** Whether `argument` is what the line of the log is asked to be handed: `lineOfTheHalf(hasPackage)`, the flag by its name. */
function namesTheHalf(argument: ts.Expression | undefined): boolean {
  if (argument === undefined) {
    return false;
  }
  const call = unwrapped(argument);
  return ts.isCallExpression(call) && nameOf(call.expression) === 'lineOfTheHalf' && call.arguments.length === 1 && nameOf(call.arguments[0]) === 'hasPackage';
}

/**
 * Why the spec file `source` does not name the half its spec on the package took, as this asks: each fault by its place. `lineOfTheHalf` is
 * imported by name from `./packageHalf`; one spec is titled with `(P2-111)` and handed a function; that prints one line,
 * `console.log(lineOfTheHalf(hasPackage))`, before its first run of the examples; and the outcome it expects is read from that flag. Nothing
 * where it does.
 */
function faults(source: ts.SourceFile): string[] {
  const at = (node: ts.Node): string => `${source.fileName}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}`;
  const found: string[] = [];
  const imported = source.statements.filter(ts.isImportDeclaration).some((declaration) => stringOf(declaration.moduleSpecifier) === './packageHalf'
    && declaration.importClause?.namedBindings !== undefined && ts.isNamedImports(declaration.importClause.namedBindings)
    && declaration.importClause.namedBindings.elements.some((element) => element.name.text === 'lineOfTheHalf'));
  if (!imported) {
    found.push(`${source.fileName}: lineOfTheHalf is not imported by name from ./packageHalf`);
  }
  const specs = callsIn(source, 'test').filter(titledWithIt);
  if (specs.length !== 1) {
    return [...found, `${source.fileName}: ${specs.length} specs titled with "(P2-111)", not one`];
  }
  const handed = specs[0].arguments[1];
  if (handed === undefined || !(ts.isArrowFunction(handed) || ts.isFunctionExpression(handed))) {
    return [...found, `${at(specs[0])}: the spec titled with "(P2-111)" is handed no function`];
  }
  // The spec's own code: what a function it declares prints, it prints when that is called, and no sooner
  const lines = callsIn(handed, 'console.log', true);
  const [line] = lines;
  const firstRun = callsIn(handed, 'runExamples', true)[0];
  if (lines.length !== 1) {
    found.push(`${at(handed)}: the spec on the package prints ${lines.length} lines, not one`);
  } else if (!namesTheHalf(line.arguments[0])) {
    found.push(`${at(line)}: its line is ${line.getText(source)}, not console.log(lineOfTheHalf(hasPackage))`);
  } else if (firstRun === undefined) {
    // No run read is no line placed right: the place of the line is not read then
    found.push(`${at(line)}: its line's place is not read, for the spec calls no runExamples by that name, and a red run is to say its half too`);
  } else if (line.getStart(source) > firstRun.getStart(source)) {
    found.push(`${at(line)}: its line is printed after its first run of the examples, and a red run is to say its half too`);
  }
  // The half is the outcome the spec expects, in an assertion: read from the flag the line names, and from nothing else — the flag's
  // conditional standing anywhere else asserts nothing
  const assertions = assertionsIn(handed);
  const within = (node: ts.Node): boolean => assertions.some((assertion) => node.getStart(source) >= assertion.getStart(source) && node.getEnd() <= assertion.getEnd());
  const byTheFlag = nodesIn(handed, ts.isConditionalExpression, true).filter(within)
    .some((conditional) => nameOf(conditional.condition) === 'hasPackage' && stringOf(conditional.whenTrue) === 'passed' && stringOf(conditional.whenFalse) === 'failed');
  if (!byTheFlag) {
    found.push(`${at(handed)}: the outcome the spec expects is not asserted by hasPackage, as an assertion handed hasPackage ? 'passed' : 'failed' has it`);
  }
  return found;
}

/** What the spec on the package prints, and what it asks of the examples and expects by the flag: the body of a spec file of its own. */
const LINE = '  console.log(lineOfTheHalf(hasPackage));';
const RUN = "  assert.strictEqual(await runExamples(deps), hasPackage ? 'passed' : 'failed');";

/** A spec file of the suite's on the package, as this asks for it: `body` for what its spec does, and whether `lineOfTheHalf` is imported by name from `./packageHalf`. */
function fileOf(body: string, imported = true): string {
  return [
    imported ? "import { lineOfTheHalf } from './packageHalf';" : "import { capturedCrawler } from './captured';",
    "test('a real python3: a solution that uses sortedcontainers (P2-111)', async function (this: Mocha.Context) {",
    '  const hasPackage = ask();',
    ...body.split('\n'),
    '});',
  ].join('\n');
}

/** A spec file of the suite's on the package with something else in it, and each fault that names: what the reading refuses, and as asked. */
const FAULTS: readonly [changed: string, text: string, faults: string[]][] = [
  ['as asked', fileOf([LINE, RUN].join('\n')), []],
  ['no line', fileOf(RUN), ['prints 0 lines, not one']],
  ['two lines', fileOf([LINE, LINE, RUN].join('\n')), ['prints 2 lines, not one']],
  ['a line in a comment, which is no call', fileOf([`  // ${LINE.trimStart()}`, RUN].join('\n')), ['prints 0 lines, not one']],
  ['a line of another text', fileOf(["  console.log('sortedcontainers');", RUN].join('\n')), ['not console.log(lineOfTheHalf(hasPackage))']],
  ['a line asked of the flag negated', fileOf(['  console.log(lineOfTheHalf(!hasPackage));', RUN].join('\n')), ['not console.log(lineOfTheHalf(hasPackage))']],
  ['a line printed by console.info, which the reading does not read', fileOf(['  console.info(lineOfTheHalf(hasPackage));', RUN].join('\n')), ['prints 0 lines, not one']],
  ['a line printed after the run', fileOf([RUN, LINE].join('\n')), ['printed after its first run of the examples']],
  ['an assertion of a constant', fileOf([LINE, "  assert.strictEqual(await runExamples(deps), 'passed');"].join('\n')), ['the outcome the spec expects is not asserted']],
  ['an assertion of another flag', fileOf([LINE, "  assert.strictEqual(await runExamples(deps), hasPython3 ? 'passed' : 'failed');"].join('\n')),
    ['the outcome the spec expects is not asserted']],
  ['the flag read by a conditional outside every assertion', fileOf([LINE, "  const outcome = hasPackage ? 'passed' : 'failed';",
    "  assert.strictEqual(await runExamples(deps), 'passed');"].join('\n')), ['the outcome the spec expects is not asserted']],
  ['no call of runExamples by that name, so the place of its line is not read', fileOf([LINE, '  const run = runExamples;',
    "  assert.strictEqual(await run(deps), hasPackage ? 'passed' : 'failed');"].join('\n')), ["its line's place is not read"]],
  ['a line in a function of the spec, which prints nothing until that is called', fileOf(['  const say = () => {', LINE, '  };', RUN].join('\n')),
    ['prints 0 lines, not one']],
  ['lineOfTheHalf imported from another module', fileOf([LINE, RUN].join('\n'), false), ['lineOfTheHalf is not imported by name from ./packageHalf']],
  ['every line of it in a comment', fileOf([LINE, RUN].join('\n')).split('\n').map((line) => `// ${line}`).join('\n'),
    ['lineOfTheHalf is not imported by name from ./packageHalf', '0 specs titled with "(P2-111)", not one']],
  ['no spec titled with it', fileOf([LINE, RUN].join('\n')).replace('(P2-111)', '(P2-111a)'), ['0 specs titled with "(P2-111)", not one']],
  ['two specs titled with it', [fileOf([LINE, RUN].join('\n')), fileOf([LINE, RUN].join('\n'))].join('\n'), ['2 specs titled with "(P2-111)", not one']],
  ['a spec handed no function', "import { lineOfTheHalf } from './packageHalf';\ntest('a real python3: a solution that uses sortedcontainers (P2-111)', runIt);", ['handed no function']],
];

describe("the suite's spec on the package names the half it took (BACKLOG INFRA-202)", () => {
  // The two halves: the solution is checked against the package itself, or each line of its failure says what to install
  it.each([
    [true, '[P2-111] the interpreter imports the package sortedcontainers: the spec takes its half that passes'],
    [false, '[P2-111] the interpreter cannot import the package sortedcontainers: the spec takes its half of a missing package, which says what to install'],
  ])('lineOfTheHalf(%s) is the line of that half', (hasPackage, line) => {
    expect(lineOfTheHalf(hasPackage)).toBe(line);
  });

  it(`${FILE}: the spec of P2-111 prints lineOfTheHalf(hasPackage) once, from its own code, before its first run, and asserts by the same flag`, () => {
    const source = parse(FILE, readFileSync(resolve(__dirname, '..', 'suite', 'runExamples.test.ts'), 'utf8'));
    // The reading reaches that spec on this file: were it retitled or gone, the faults would say so, and the rows below hold each ask
    expect(callsIn(source, 'test').filter(titledWithIt).length, 'the specs titled with (P2-111)').toBe(1);
    expect(faults(source)).toEqual([]);
  });

  it.each(FAULTS)('in a spec file with %s: each fault is named', (_changed, text, faultsOfIt) => {
    const found = faults(parse('probe.ts', text));
    expect(found).toHaveLength(faultsOfIt.length);
    for (const piece of faultsOfIt) {
      expect(found.join('\n')).toContain(piece);
    }
  });
});
