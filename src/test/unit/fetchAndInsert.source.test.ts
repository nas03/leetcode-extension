import { readFileSync } from 'fs';
import { resolve } from 'path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// `src/fetchAndInsert.ts`, read as TypeScript (BACKLOG P2-189, for the specs of P2-181). The suite's specs of an edit refused — something
// typed as the problem is put in — start their competing edit from `deps.beforeEdit`, the seam's step between its read of the document
// and its edit, and rest on no timing only while nothing awaits from that step to the edit. An `await` put there later — a hop, say, to
// let VS Code settle — lets the competing edit's change reach the extension host before the seam's edit goes out, and the seam's edit go
// in where the specs mean it refused, by a margin that no run shows for certain: 25 ms put there had specs red every time, one
// macrotask's hop had them green (CLAUDE.md, Gotchas). No spec reads it at run time, for a `TextEditor`'s `edit` cannot be wrapped; so
// the source is read here, as `readme.test.ts` reads the sources of the messages.

/** An `await` the reading found between the two calls: the line of the source it is on, one-based, and its expression as typed — without the statement's semicolon, and with runs of whitespace made one space. */
interface AwaitFound {
  line: number;
  text: string;
}

/** What the reading of a source ends in: what is awaited between the two calls — nothing, in a source that holds —, or why it cannot be read. */
type Reading = { awaited: AwaitFound[] } | { unreadable: string };

/** The calls under `root` whose callee is spelled `callee` — `deps.beforeEdit?.()` is a call of `deps.beforeEdit` —, in the order of the text. */
function callsOf(root: ts.Node, callee: string, source: ts.SourceFile): ts.CallExpression[] {
  const calls: ts.CallExpression[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && node.expression.getText(source) === callee) {
      calls.push(node);
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(root, visit);
  return calls;
}

/**
 * Where `node` is evaluated: the innermost function it is in — the body of an arrow function is that arrow's, and not the enclosing
 * function's —, or the file, at its top level.
 */
function flowOf(node: ts.Node, source: ts.SourceFile): ts.Node {
  for (let at: ts.Node | undefined = node.parent; at !== undefined; at = at.parent) {
    if (ts.isFunctionLike(at)) {
      return at;
    }
  }
  return source;
}

/** The `await`s evaluated where `flow` is — in `flow` itself, and not in a function of its own inside it, which is another flow —, in the order of the text. */
function awaitsEvaluatedIn(flow: ts.Node): ts.AwaitExpression[] {
  const awaits: ts.AwaitExpression[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isAwaitExpression(node)) {
      awaits.push(node);
    }
    if (!ts.isFunctionLike(node)) {
      ts.forEachChild(node, visit);
    }
  };
  ts.forEachChild(flow, visit);
  return awaits;
}

/**
 * Reads a seam — `deps.beforeEdit`, the step, and `target.edit`, the edit — for what is awaited from the one call to the other: between
 * them as they are evaluated, which is after the step was called and before the edit was. So the step's own result counts (the seam drops
 * it, and the edit follows in its turn), and so does an argument of the edit's (it is evaluated before the edit is called). What is not
 * between: an `await` that runs elsewhere, as one in the edit's callback does once the edit was called; one evaluated before the step was
 * called — before it, or among its arguments — or after the edit; and the `await` the edit's own call is wrapped in, which is the edit's.
 * A source is not read that does not hold one call of each, in one function and the step first: its reading says so, for a reading of
 * nothing would be green and say nothing.
 */
function readSeam(text: string, file: string): Reading {
  // Parent pointers are asked for: the function a call is in is read by walking up from the call, and the parser sets none unless asked
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const steps = callsOf(source, 'deps.beforeEdit', source);
  const edits = callsOf(source, 'target.edit', source);
  if (steps.length !== 1) {
    return { unreadable: `${file} calls deps.beforeEdit ${steps.length} times: this reading is of one call` };
  }
  if (edits.length !== 1) {
    return { unreadable: `${file} calls target.edit ${edits.length} times: this reading is of one call` };
  }
  const [step] = steps;
  const [edit] = edits;
  if (flowOf(step, source) !== flowOf(edit, source)) {
    return { unreadable: `${file} calls deps.beforeEdit in one function and target.edit in another: this reading is of the two in one, and of nothing that passes between two` };
  }
  if (step.getEnd() > edit.getStart(source)) {
    return { unreadable: `${file} calls target.edit before deps.beforeEdit` };
  }
  const startOf = (node: ts.Node): number => node.getStart(source);
  // Whether what `awaited` awaits is, or holds, the call
  const awaitsCall = (awaited: ts.AwaitExpression, call: ts.CallExpression): boolean =>
    startOf(awaited.expression) <= startOf(call) && call.getEnd() <= awaited.expression.getEnd();
  const awaited = awaitsEvaluatedIn(flowOf(step, source)).filter((each) =>
    // After the step was called and before the edit's call ends — an await among the edit's arguments is evaluated before the edit is
    // called —, or the step awaited
    ((startOf(each) >= step.getEnd() && startOf(each) < edit.getEnd()) || awaitsCall(each, step))
    && !awaitsCall(each, edit))
    .map((each) => ({
      line: source.getLineAndCharacterOfPosition(each.getStart(source)).line + 1,
      text: each.getText(source).replace(/\s+/g, ' '),
    }));
  return { awaited };
}

const STEP = 'deps.beforeEdit?.();';
const EDIT = 'await target.edit(builder).then((applied) => applied, () => false);';

/**
 * A seam in little, with the shape of the seam's loop (BACKLOG P2-188): in a function, a loop of two attempts that reads the document,
 * calls the step, does what `between` holds and calls the edit.
 */
function inLittle(between: string[], step = STEP, edit = EDIT): string {
  return [
    'async function insert(deps, editor) {',
    '  for (let attempt = 0; attempt < 2; attempt++) {',
    '    const target = await shown(editor);',
    '    const lines = read(target);',
    `    ${step}`,
    ...between,
    `    ${edit}`,
    '    report();',
    '  }',
    '}',
  ].join('\n');
}

/** Seams in little and what each is read as: what the reading counts, what it leaves alone, and the sources it does not read. */
const SEAMS: { name: string; source: string; reading: Reading }[] = [
  {
    name: 'counts nothing put between: the await the edit is wrapped in is the edit\'s own',
    source: inLittle([]),
    reading: { awaited: [] },
  },
  {
    name: 'counts a wait put between, a statement of its own: the mutant this spec is for',
    source: inLittle(['    await pause(25);']),
    reading: { awaited: [{ line: 6, text: 'await pause(25)' }] },
  },
  {
    name: 'counts a hop put between, in a block of its own',
    source: inLittle(['    if (settling) {', '      await hop();', '    }']),
    reading: { awaited: [{ line: 7, text: 'await hop()' }] },
  },
  {
    name: 'counts the step awaited: the seam drops its result, and the edit follows in its turn',
    source: inLittle([], 'await deps.beforeEdit?.();'),
    reading: { awaited: [{ line: 5, text: 'await deps.beforeEdit?.()' }] },
  },
  {
    name: 'counts an await among the arguments of the edit, evaluated before the edit is called',
    source: inLittle([], STEP, 'await target.edit(await builderOf(place)).then((applied) => applied, () => false);'),
    reading: { awaited: [{ line: 6, text: 'await builderOf(place)' }] },
  },
  {
    name: 'counts nothing when the step and the edit are under one await: it is the edit\'s own, and the edit was called as the step was',
    source: inLittle([], 'await (deps.beforeEdit?.(), target.edit(builder));', ''),
    reading: { awaited: [] },
  },
  {
    name: 'counts nothing before the step',
    source: inLittle([], 'await nothing();\n    deps.beforeEdit?.();'),
    reading: { awaited: [] },
  },
  {
    name: 'counts nothing among the arguments of the step, evaluated before the step is called',
    source: inLittle([], 'deps.beforeEdit?.(await nothing());'),
    reading: { awaited: [] },
  },
  {
    name: 'counts nothing after the edit',
    source: inLittle([], STEP, `${EDIT}\n    await after();`),
    reading: { awaited: [] },
  },
  {
    name: 'counts nothing of the edit\'s callback, which runs once the edit was called',
    source: inLittle([], STEP, 'await target.edit(async (editBuilder) => { await later(); }).then((applied) => applied, () => false);'),
    reading: { awaited: [] },
  },
  {
    name: 'counts nothing of a function of its own declared between, which runs elsewhere',
    source: inLittle(['    const later = async () => {', '      await pause(25);', '    };']),
    reading: { awaited: [] },
  },
  {
    name: 'is not made of a source that does not call the step',
    source: inLittle([], ''),
    reading: { unreadable: 'seam.ts calls deps.beforeEdit 0 times: this reading is of one call' },
  },
  {
    name: 'is not made of a source that calls the step twice',
    source: inLittle([], 'deps.beforeEdit?.(); deps.beforeEdit?.();'),
    reading: { unreadable: 'seam.ts calls deps.beforeEdit 2 times: this reading is of one call' },
  },
  {
    name: 'is not made of a source that does not call the edit',
    source: inLittle([], STEP, ''),
    reading: { unreadable: 'seam.ts calls target.edit 0 times: this reading is of one call' },
  },
  {
    name: 'is not made of a source that calls the edit before the step',
    source: ['async function insert(deps, editor) {', `    ${EDIT}`, `    ${STEP}`, '}'].join('\n'),
    reading: { unreadable: 'seam.ts calls target.edit before deps.beforeEdit' },
  },
  {
    name: 'is not made of a source that calls the two in two functions',
    source: [
      'async function insert(deps, editor) {',
      `    ${STEP}`,
      '    return apply(editor);',
      '}',
      'async function apply(editor) {',
      '    return target.edit(builder);',
      '}',
    ].join('\n'),
    reading: { unreadable: 'seam.ts calls deps.beforeEdit in one function and target.edit in another: this reading is of the two in one, and of nothing that passes between two' },
  },
];

// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const root = resolve(__dirname, '..', '..', '..');
const seam = 'src/fetchAndInsert.ts';

describe('what the seam awaits between its step and its edit', () => {
  it('is nothing, as `src/fetchAndInsert.ts` says — read, for no run can', () => {
    expect(readSeam(readFileSync(resolve(root, seam), 'utf8'), seam)).toEqual({ awaited: [] });
  });

  for (const { name, source, reading } of SEAMS) {
    it(name, () => {
      expect(readSeam(source, 'seam.ts')).toEqual(reading);
    });
  }
});
