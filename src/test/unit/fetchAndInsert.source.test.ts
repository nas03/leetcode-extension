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

/**
 * A wait the reading found between the two calls: the line of the source it is on, one-based, and what waits as typed — an `await` and its
 * operand, without the statement's semicolon; a `for await` statement, or a loop whose head declares an `await using` resource, its body
 * included; an `await using` declaration, without the statement's semicolon — with runs of whitespace made one space.
 */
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

/**
 * What makes a function wait where it is evaluated (BACKLOG P2-205, P2-311): an `await` expression; a `for await` statement, whose `await`
 * is a modifier of the statement and not an expression of its own — it waits for each of its iterator's answers, for the first before its
 * body runs —; and a loop whose head declares an `await using` resource (`declaresAwaitUsingInHead`). An `await` and a `for…of` have an
 * `expression`, evaluated before the wait: what an `await` waits for the answer of, and the iterable of a `for…of`.
 */
type Wait = ts.AwaitExpression | ts.ForOfStatement | ts.ForStatement;

/**
 * An `await using` declaration list (BACKLOG P2-297) — of a declaration statement, or of a loop's head —: it carries `NodeFlags.AwaitUsing`;
 * a plain `using` shares one of its bits, and waits for nothing, so the flags are compared under `NodeFlags.BlockScoped`, as the compiler does.
 */
function isAwaitUsingList(list: ts.VariableDeclarationList): boolean {
  return (list.flags & ts.NodeFlags.BlockScoped) === ts.NodeFlags.AwaitUsing;
}

/**
 * An `await using` declaration (BACKLOG P2-297): it waits where the block that holds it ends, as it gives up what it holds — on the
 * disposal's promise, or for a turn when the resource has a sync `Symbol.dispose` alone [executed 2026-12-02, Node v24.18.0, TypeScript
 * 5.9.3's emit to ES2022] —, with no `await` expression in the source.
 */
function isAwaitUsing(node: ts.Node): node is ts.VariableStatement {
  return ts.isVariableStatement(node) && isAwaitUsingList(node.declarationList);
}

/**
 * A loop whose head declares an `await using` resource (BACKLOG P2-311): `for (await using held of helds)` and `for (await using held =
 * open(); ;)`, where the declaration list is the loop's initializer and not a statement's. `for…of` gives the resource up — awaited — as each
 * iteration ends, and the plain `for` once, where the loop ends, as a block around it would; a plain `using` in a head waits for nothing, and
 * `null` is given up for a turn [executed 2026-12-02, Node v24.18.0, TypeScript 5.9.3's emit to ES2022, run: a step that queues a
 * microtask, then the edit after the loop — step, disposal start, the step's microtask, disposal end, edit]. The `for…of` reads its iterable as
 * a plain `for…of` does — `Symbol.iterator` asked of an iterable with both iterators, no answer awaited before the body: with the step in the
 * iterable and the edit in the body, step, edit, disposal [executed, the same run] —; `for await (await using … of …)`, which the checker
 * accepts too [executed, the same run], is a `for await` by its modifier.
 */
function declaresAwaitUsingInHead(loop: ts.ForOfStatement | ts.ForStatement): boolean {
  return loop.initializer !== undefined && ts.isVariableDeclarationList(loop.initializer) && isAwaitUsingList(loop.initializer);
}

/**
 * The waits evaluated where `flow` is — in `flow` itself, and not in a function of its own inside it, which is another flow —, in the order of
 * the text; and the `await using` declarations there, which wait where their block ends, and the loops whose head declares one.
 */
function awaitsEvaluatedIn(flow: ts.Node): (Wait | ts.VariableStatement)[] {
  return nodesIn(flow, (node): node is Wait | ts.VariableStatement => ts.isAwaitExpression(node)
    || (ts.isForOfStatement(node) && (node.awaitModifier !== undefined || declaresAwaitUsingInHead(node)))
    || (ts.isForStatement(node) && declaresAwaitUsingInHead(node)) || isAwaitUsing(node));
}

/**
 * The nodes of `flow` that `is` holds of — in `flow` itself, and not in a function of its own inside it, which is another flow —, in the order of
 * the text.
 */
function nodesIn<T extends ts.Node>(flow: ts.Node, is: (node: ts.Node) => node is T): T[] {
  const found: T[] = [];
  const visit = (node: ts.Node): void => {
    if (is(node)) {
      found.push(node);
    }
    if (!ts.isFunctionLike(node)) {
      ts.forEachChild(node, visit);
    }
  };
  ts.forEachChild(flow, visit);
  return found;
}

/**
 * What a `continue` statement passes on its way: the loops it leaves, and the one it goes on with; the scopes it closes — each block, and the
 * case block of each `switch`, from the innermost around it up to the body of the loop it goes on with —; and the `finally` of each `try` it
 * leaves from its `try` block or its `catch` clause (BACKLOG P2-404).
 */
interface LoopsPassed {
  left: ts.IterationStatement[];
  goneOnWith: ts.IterationStatement | undefined;
  closed: (ts.Block | ts.CaseBlock)[];
  finallies: ts.Block[];
}

/**
 * The loops a `continue` statement passes (BACKLOG P2-371): those it leaves, from the innermost around it up to the one it goes on with — the
 * innermost loop, or the one its label names —, and that one. Gone on with, a `for await` waits for its next answer; left, it is asked for its
 * `return` and awaits it; a `for…of` whose head declares `await using` gives its resource up either way; a plain `for` with such a head holds
 * its resource while the loop goes on and gives it up as the loop is left. [executed 2026-12-03, Node v24.18.0, TypeScript 5.9.3's emit to
 * ES2022: a step that queues a microtask, then the edit in a later entry of the loop — after the microtask under each of those that wait, before
 * it in a plain loop and under an unlabeled `continue` in a plain `for` with such a head] Nothing where no loop is gone on with inside the flow
 * — the label names none, or a function's edge stands between —: a source the checker refuses. The same walk names the scopes it closes and the
 * `finally` blocks it runs (BACKLOG P2-404): a scope closed gives up, awaited, each `await using` declared in it before the `continue`, and a
 * `finally` run waits for what waits in it, both before the loop goes on [executed 2026-12-03, Node v24.18.0, TypeScript 5.9.3's emit to ES2022:
 * a step that queues a microtask, then `continue`, the edit in the next iteration — a block closed: step, disposal start, the step's microtask,
 * disposal end, edit; the loop's body closed, the same; a `finally` that awaits: step, finally, the step's microtask, edit; one that awaits
 * nothing, and an `await using` declared after the `continue` in the block it closes: the edit before the step's microtask]. A `continue` in
 * a `finally` leaves it and runs it no more on that way out; the next iteration runs it again from the top, and `readSeam` counts what of
 * it stands before the edit as it counts the rest of the body of the loop gone on with (BACKLOG P2-432).
 */
function loopsPassedBy(statement: ts.ContinueStatement): LoopsPassed {
  const left: ts.IterationStatement[] = [];
  const closed: (ts.Block | ts.CaseBlock)[] = [];
  const finallies: ts.Block[] = [];
  for (let from: ts.Node = statement, at = statement.parent; at !== undefined && !ts.isFunctionLike(at); from = at, at = at.parent) {
    if (ts.isIterationStatement(at, false)) {
      if (statement.label === undefined || (ts.isLabeledStatement(at.parent) && at.parent.label.text === statement.label.text)) {
        return { left, goneOnWith: at, closed, finallies };
      }
      left.push(at);
    }
    if (ts.isBlock(at) || ts.isCaseBlock(at)) {
      closed.push(at);
    }
    // Left from its `try` block or its `catch` clause, a `try` runs its `finally`; from the `finally`, it is that block that is left
    if (ts.isTryStatement(at) && at.finallyBlock !== undefined && from !== at.finallyBlock) {
      finallies.push(at.finallyBlock);
    }
  }
  // No loop gone on with: nothing is passed, whatever loops stand around the `continue`
  return { left: [], goneOnWith: undefined, closed: [], finallies: [] };
}

/**
 * The parser's diagnostics of a source file (BACKLOG P2-372): a `SourceFile` has them at run time and its public type does not say so — `tsc`
 * refuses the property with TS2339 —, so they are read through one cast, as `watch.test.ts` reads `ts.Diagnostics`. Were the property to go
 * under a `typescript` bump, every reading would throw naming it, and not answer of a source that does not parse that nothing is awaited.
 */
function parseDiagnosticsOf(source: ts.SourceFile): ts.DiagnosticWithLocation[] {
  const { parseDiagnostics } = source as unknown as { parseDiagnostics?: ts.DiagnosticWithLocation[] };
  if (parseDiagnostics === undefined) {
    throw new Error(`a SourceFile made by typescript ${ts.version} has no parseDiagnostics: this reading asks for it (BACKLOG P2-372)`);
  }
  return parseDiagnostics;
}

/**
 * Reads a seam — `deps.beforeEdit`, the step, and `target.edit`, the edit — for what is awaited from the one call to the other: between
 * them as they are evaluated, which is after the step was called and before the edit was. So the step's own result counts (the seam drops
 * it, and the edit follows in its turn), and so does an argument of the edit's (it is evaluated before the edit is called). What is not
 * between: an `await` that runs elsewhere, as one in the edit's callback does once the edit was called; one evaluated before the step was
 * called — before it, or among its arguments — or after the edit; and the `await` the edit's own call is wrapped in, which is the edit's.
 * A `for await` statement (BACKLOG P2-205) is a wait where its `await` is: it counts put after the step and before the edit, as an `await`
 * there does — with the edit in its body too —, and with the step in its iterable, or in its body and the edit after the loop. It counts
 * not when the edit is in its iterable, called as the iterable is made, before its first answer is awaited; nor when it is the loop
 * around the two, as the seam's is: each attempt calls the edit in the step's turn. A loop counted with the edit after it may leave by `break`
 * at the step and await nothing more: what may wait is counted, as an `await` under an `if` is. An `await using` declaration (BACKLOG P2-297)
 * is a wait where the block that holds it ends — the whole `switch` for one in a `case` clause —: it counts when that end lies after the step
 * and before the edit — whether the declaration is before the step or after it —, and not when the block is around the edit, nor when it is
 * the body of the seam's loop, which ends after the edit. A `for…of` whose head declares an `await using` resource (BACKLOG P2-311) — `for
 * (await using held of helds)`, which gives its resource up, awaited, as each iteration ends — is counted as a `for await` is: what may wait
 * is counted, and where a `for await` waits before its first body it awaits nothing — with the step in its iterable and the edit in its body
 * it waits between the two only when the edit is reached in an iteration after the first, and with no iteration not at all. A plain `for`
 * with such a head — `for (await using held = open(); ;)` — waits once, where the loop ends, and is counted when the loop ends after the step
 * and before the edit, or as a `continue` between leaves it for a loop around it (BACKLOG P2-371). Neither is counted when it is the loop
 * around the two — in an iteration the edit is called in the step's turn —, save where a `continue` lies between the two: it goes on with a
 * loop and the edit is called in a later iteration, after what the loops it passes await (`loopsPassedBy`) — those it leaves and the one it
 * goes on with, a `for await` that a `continue outer` leaves for a plain loop around it too. In a plain loop around the two a `continue`
 * awaits nowhere — in a `for` with `await using` in its head too, which holds its resource while it goes on —, and one before the step or
 * after the edit is not between. Such a `continue` gives up, awaited, each `await using` declared before it in a scope it closes — a block, the
 * case block of a `switch`, the body of the loop it goes on with —, and runs the `finally` of each `try` it leaves from its `try` block or its
 * `catch` clause: those are counted, and what waits in such a `finally`, save where the edit is called in it (BACKLOG P2-404). And what the
 * next iteration of the loop it goes on with evaluates before the edit, wherever it stands — before the step in the text too (BACKLOG
 * P2-432): what the loop's head evaluates anew — the condition and the incrementor of a `for`, the condition of a `while` or a `do`, not the
 * initializer of a `for` nor the iterable of a `for…of`, evaluated once —, and what of its body stands before the edit — an `await using`
 * there by where its scope ends —, save where that iteration calls the step again before the edit, the step a statement of the body: the edit
 * then follows the step called last, in its turn; and there what the `continue` passes on its way — the loops it goes on with and leaves,
 * the scopes it closes, the `finally` blocks it runs — waits before that call, and is not counted either (BACKLOG P2-438). With no `continue`
 * too, a loop around the step whose iteration may not call the edit after it — the edit after the loop, or in it outside the run of blocks,
 * and of a `switch`'s clauses falling through, that holds the step, or past a `break` between that leaves what holds the edit — has a later
 * iteration, or its end, come between the two: what it may evaluate there is counted by the same rules,
 * and a head read as the loop ends, the edit after it, whether or not the step is called again (BACKLOG P2-437). Over-counted so, by a
 * human's decision, and pinned as KNOWN QUIRK rows (BACKLOG P2-453): a `break` right after the step, a step that is a statement of a
 * labeled block — read as one that may be skipped —, and a `break` of the loop around both calls after the step. A source is not read that
 * does not hold one call of each, in one function and the step first: its reading says so, for a reading of nothing would be green and say nothing. Nor is one that does not parse (BACKLOG P2-372): the parser gives nodes
 * of a source it cannot read — [executed 2026-12-03, TypeScript 5.9.3] a seam in little with a brace too many and one with a keyword
 * misplaced were each read as `{ awaited: [] }`, the two calls found —, so the parser's first diagnostic is read before the calls, and the
 * reading names it by its line and its message.
 */
function readSeam(text: string, file: string): Reading {
  // Parent pointers are asked for: the function a call is in is read by walking up from the call, and the parser sets none unless asked
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  // A source TypeScript cannot parse still gives nodes, and the walk below would read them as the seam's (BACKLOG P2-372): the parser's first
  // diagnostic is the reading instead, by its line and its message
  const [first] = parseDiagnosticsOf(source);
  if (first !== undefined) {
    const line = source.getLineAndCharacterOfPosition(first.start).line + 1;
    return { unreadable: `${file} does not parse: line ${line}: ${ts.flattenDiagnosticMessageText(first.messageText, ' ')}` };
  }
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
  // Whether what `awaited` waits for is, or holds, the call: both are evaluated before the wait
  const awaitsCall = (awaited: ts.AwaitExpression | ts.ForOfStatement, call: ts.CallExpression): boolean =>
    startOf(awaited.expression) <= startOf(call) && call.getEnd() <= awaited.expression.getEnd();
  // A loop that holds the step, the edit after the loop: what it waits for next comes between the two
  const loopAroundStep = (loop: ts.ForOfStatement): boolean =>
    startOf(loop) <= startOf(step) && step.getEnd() <= loop.getEnd() && edit.getStart(source) >= loop.getEnd();
  // The end of the block an `await using` declaration is in, where it waits: after the step was called and before the edit was
  // — of the whole `switch` for one in a `case` or `default` clause, which shares one scope of disposal with the others of its switch
  const disposedBetween = (declaration: ts.VariableStatement): boolean => {
    const scope = ts.isCaseOrDefaultClause(declaration.parent) ? declaration.parent.parent.parent : declaration.parent;
    return step.getEnd() <= scope.getEnd() && scope.getEnd() <= edit.getStart(source);
  };
  // The end of a plain `for` whose head declares `await using`, where it waits once: after the step was called — before the loop or in it
  // — and before the edit was
  const loopEndsBetween = (loop: ts.ForStatement): boolean => step.getEnd() <= loop.getEnd() && loop.getEnd() <= edit.getStart(source);
  // A `continue` after the step was called and before the edit — a statement, so never among the edit's arguments (BACKLOG P2-371)
  const continuesBetween = nodesIn(flowOf(step, source), ts.isContinueStatement)
    .filter((each) => startOf(each) >= step.getEnd() && each.getEnd() <= edit.getStart(source));
  // Whether `node` stands inside `outer`, or is it
  const within = (node: ts.Node, outer: ts.Node): boolean => startOf(outer) <= startOf(node) && node.getEnd() <= outer.getEnd();
  // Whether the next iteration of a loop whose body is `body` calls the step again before the edit — the step a statement of its own, in
  // blocks alone up to the loop's body —: the edit then follows that call, and what stands between the two is read as in an iteration of its
  // own (a decision of P2-432's, as row "a plain one" of P2-371 reads it)
  const stepAgainIn = (body: ts.Statement): boolean => {
    if (!within(step, body) || !ts.isExpressionStatement(step.parent)) {
      return false;
    }
    for (let at: ts.Node = step.parent; at !== body; at = at.parent) {
      if (at !== step.parent && !ts.isBlock(at)) {
        return false;
      }
    }
    return true;
  };
  // What each `continue` between passes, read loop by loop: a loop it leaves, or the one it goes on with — save each that goes on with a
  // loop whose next iteration calls the step again before the edit: what it passes on its way waits before that second call, and the edit
  // follows the second call in its turn (BACKLOG P2-438; [executed 2026-12-03, Node v24.18.0, TypeScript 5.9.3's emit to ES2022: a `for
  // await` and a `for (await using … of …)` gone on with, an `await using` in a scope closed, a `finally` run and a `for (await using …;;)`
  // left, each with the step a statement of the body — step, the wait, the first step's microtask, step, edit, the second step's microtask;
  // a row for each but the `for (await using … of …)`, run and read by `goneOnWithBy` as the `for await` is])
  const passes = continuesBetween.map(loopsPassedBy);
  const stepsAgain = ({ goneOnWith }: LoopsPassed): boolean => goneOnWith !== undefined && stepAgainIn(goneOnWith.statement);
  const leftBy = (loop: ts.ForOfStatement | ts.ForStatement): boolean => passes.some((pass) => !stepsAgain(pass) && pass.left.includes(loop));
  const goneOnWithBy = (loop: ts.ForOfStatement | ts.ForStatement): boolean => passes.some((pass) => !stepsAgain(pass) && pass.goneOnWith === loop);
  // An `await using` declared before a `continue` between in a scope it closes — a block, or the case block of a `switch` for one in a
  // `case` clause —: given up, awaited, before the loop goes on (BACKLOG P2-404)
  const closedBy = (declaration: ts.VariableStatement): boolean => continuesBetween.some((each, at) => {
    const scope = ts.isCaseOrDefaultClause(declaration.parent) ? declaration.parent.parent : declaration.parent;
    return !stepsAgain(passes[at]) && startOf(declaration) < startOf(each) && passes[at].closed.some((closed) => closed === scope);
  });
  // What waits in a `finally` a `continue` between runs on its way out, the edit not in it: it waits before the loop goes on (BACKLOG P2-404).
  // With the edit in that `finally`, the edit is called on the way, and what stands there is read by where it stands
  const inFinallyRunBy = (wait: ts.Node): boolean => passes.some((pass) => !stepsAgain(pass) && pass.finallies.some((block) =>
    startOf(block) <= startOf(wait) && wait.getEnd() <= block.getEnd()
      && !(startOf(block) <= startOf(edit) && edit.getEnd() <= block.getEnd())));
  // What of a loop's head is evaluated anew before each iteration after the first: the condition and the incrementor of a `for`, the
  // condition of a `while` or a `do`; the initializer of a `for` and the iterable of a `for…of` or a `for…in` are evaluated once
  const anewIn = (loop: ts.IterationStatement): ts.Node[] => {
    if (ts.isForStatement(loop)) {
      return [loop.condition, loop.incrementor].filter((part): part is ts.Expression => part !== undefined);
    }
    return ts.isWhileStatement(loop) || ts.isDoStatement(loop) ? [loop.expression] : [];
  };
  // Whether a wait inside the body of a loop gone on with is evaluated before the edit in the next iteration, which runs the body from its
  // top: an `await using` whose scope ends before the edit; a plain `for` with one in its head that ends before the edit; any other wait
  // that stands before the edit's call ends and is not the edit's own
  const beforeEditIn = (body: ts.Statement, wait: Wait | ts.VariableStatement): boolean => {
    if (isAwaitUsing(wait)) {
      const scope = ts.isCaseOrDefaultClause(wait.parent) ? wait.parent.parent.parent : wait.parent;
      return within(scope, body) && scope.getEnd() <= edit.getStart(source);
    }
    if (ts.isForStatement(wait)) {
      return wait.getEnd() <= edit.getStart(source);
    }
    return startOf(wait) < edit.getEnd() && !awaitsCall(wait, edit);
  };
  // What the next iteration of a loop a `continue` between goes on with evaluates before the edit, wherever it stands — before the step in
  // the text too (BACKLOG P2-432): what its head evaluates anew, and what of its body stands before the edit — the loops the `continue`
  // leaves among it, entered anew; what may be evaluated is counted, an inner loop's incrementor before the edit in the text among it. In a
  // head stands no statement: an `await` alone, save the one the edit is wrapped in. Not where the next iteration calls the step again
  // before the edit (`stepAgainIn`)
  const evaluatedAgain = (wait: Wait | ts.VariableStatement): boolean => passes.some(({ goneOnWith }) => goneOnWith !== undefined
    && !stepAgainIn(goneOnWith.statement)
    && (anewIn(goneOnWith).some((part) => within(wait, part) && ts.isAwaitExpression(wait) && !awaitsCall(wait, edit))
      || (within(wait, goneOnWith.statement) && beforeEditIn(goneOnWith.statement, wait))));
  // The edit's run (BACKLOG P2-437): the statement the edit is in and what holds it of blocks and of the clauses of a `switch`, up to the
  // first statement that is none — what is evaluated on the way to the edit, a `switch` falling through, save past a `break` (`breaksFrom`)
  let editRun: ts.Node = edit;
  while (!ts.isStatement(editRun)) {
    editRun = editRun.parent;
  }
  while (ts.isBlock(editRun.parent) || ts.isCaseOrDefaultClause(editRun.parent) || ts.isCaseBlock(editRun.parent)) {
    editRun = editRun.parent;
  }
  // Whether a `break` from `from` on and before the edit leaves a statement that holds the edit — the innermost loop or `switch` around it,
  // or the statement its label names —: the edit is not called then, in that iteration
  const breaksFrom = (from: number): boolean => nodesIn(flowOf(step, source), ts.isBreakStatement).some((each) => {
    if (startOf(each) < from || each.getEnd() > edit.getStart(source)) {
      return false;
    }
    for (let at = each.parent; at !== undefined && !ts.isFunctionLike(at); at = at.parent) {
      const target = each.label === undefined ? ts.isIterationStatement(at, false) || ts.isSwitchStatement(at)
        : ts.isLabeledStatement(at) && at.label.text === each.label.text;
      if (target) {
        return within(edit, at);
      }
    }
    return false;
  });
  // What a wait waits by — an `await using` by its scope, any other by itself — and whether that follows the edit surely: it waits after the
  // edit, and its scope is in the edit's run — an `await using` with no `break` from it to the edit, which gives it up without the edit —, or
  // it is a plain `for` with `await using` in its head, no condition, whose body is that run and breaks nowhere before the edit
  const followsEdit = (wait: Wait | ts.VariableStatement): boolean => {
    const holder = isAwaitUsing(wait) ? (ts.isCaseOrDefaultClause(wait.parent) ? wait.parent.parent.parent : wait.parent) : wait;
    const point = isAwaitUsing(wait) || ts.isForStatement(wait) ? holder.getEnd() : startOf(wait);
    return point >= edit.getEnd() && ((within(holder, editRun) && !(isAwaitUsing(wait) && breaksFrom(startOf(wait))))
      || (ts.isForStatement(wait) && wait.condition === undefined && wait.statement === editRun && !breaksFrom(startOf(wait.statement))));
  };
  // The loops whose body holds the step, with or without a `continue` between (BACKLOG P2-437): in an iteration of one that does not call
  // the edit after the step — the edit after the loop, or in it outside a run that holds the step —, the loop's end or a later iteration
  // comes between the two. What may be evaluated there is counted: what the head evaluates anew; and, save where the next iteration calls
  // the step again before the edit (`stepAgainIn`, P2-432's decision), what of the body may wait — all of it with the edit after the loop,
  // and with the edit in it what does not follow the edit surely (`followsEdit`). The edit after the loop, a head read as the loop ends is
  // counted where the step is called again too: it is evaluated after the step called last. Never the edit's own wait
  const loopsAroundStep = nodesIn(flowOf(step, source), (node): node is ts.IterationStatement => ts.isIterationStatement(node, false))
    .filter((loop) => within(step, loop.statement));
  const laterIteration = (wait: Wait | ts.VariableStatement): boolean => loopsAroundStep.some((loop) => {
    const exits = !within(edit, loop.statement);
    if ((!exits && within(step, editRun) && !breaksFrom(step.getEnd())) || ((ts.isAwaitExpression(wait) || ts.isForOfStatement(wait)) && awaitsCall(wait, edit))) {
      return false;
    }
    const again = stepAgainIn(loop.statement);
    if (anewIn(loop).some((part) => within(wait, part))) {
      return ts.isAwaitExpression(wait) && (exits || !again);
    }
    return !again && within(wait, loop.statement) && (exits || !followsEdit(wait));
  });
  const awaited = awaitsEvaluatedIn(flowOf(step, source)).filter((each) => {
    if (inFinallyRunBy(each) || evaluatedAgain(each) || laterIteration(each)) {
      return true;
    }
    if (isAwaitUsing(each)) {
      return disposedBetween(each) || closedBy(each);
    }
    // A plain `for` whose head declares `await using` waits where it ends, and as a `continue` between leaves it: its resource is given up then,
    // and held while the loop goes on
    if (ts.isForStatement(each)) {
      return loopEndsBetween(each) || leftBy(each);
    }
    // After the step was called and before the edit's call ends — an await among the edit's arguments is evaluated before the edit is
    // called
    const putBetween = startOf(each) >= step.getEnd() && startOf(each) < edit.getEnd();
    // A `for…of` around the step, the edit after the loop
    const aroundStep = ts.isForOfStatement(each) && loopAroundStep(each);
    // A waiting `for…of` around the two that a `continue` between goes on with or leaves: the edit is called in a later iteration, after what
    // it awaits
    const continued = ts.isForOfStatement(each) && (leftBy(each) || goneOnWithBy(each));
    // Any of the four is a wait between the two calls, save when the edit is among what is waited for: that wait is the edit's own. The
    // step among what is waited for — awaited, or called as the iterable of a `for…of` is made — may wait for nothing between when the
    // first iteration's body calls the edit: what may wait is counted
    return (putBetween || awaitsCall(each, step) || aroundStep || continued) && !awaitsCall(each, edit);
  })
    .map((each) => ({
      line: source.getLineAndCharacterOfPosition(each.getStart(source)).line + 1,
      text: (isAwaitUsing(each) ? each.declarationList : each).getText(source).replace(/\s+/g, ' '),
    }));
  return { awaited };
}

const STEP = 'deps.beforeEdit?.();';
/** The head of a plain loop around the two, which waits for nothing as it goes on (BACKLOG P2-404). */
const PLAIN = 'for (let attempt = 0; attempt < 2; attempt++)';
const EDIT = 'await target.edit(builder).then((applied) => applied, () => false);';

/**
 * A seam in little, with the shape of the seam's loop (BACKLOG P2-188): in a function, a loop of two attempts that reads the document,
 * calls the step, does what `between` holds and calls the edit — in the loop of `loop`, the seam's own by default.
 */
function inLittle(between: string[], step = STEP, edit = EDIT, loop = '  for (let attempt = 0; attempt < 2; attempt++) {'): string {
  return [
    'async function insert(deps, editor) {',
    loop,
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

/**
 * A seam in little whose one loop is a `for await` over `iterable` (BACKLOG P2-205): in a function, the loop runs the lines of `body` for
 * each of its answers, then what `after` holds.
 */
function awaitingInLittle(iterable: string, body: string[], after: string[] = [EDIT]): string {
  return loopingInLittle(`for await (const each of ${iterable})`, body, after);
}

/**
 * A seam in little whose one loop is written `loop`, a head without its brace (BACKLOG P2-311): in a function, the loop runs the lines of
 * `body`, then what `after` holds.
 */
function loopingInLittle(loop: string, body: string[], after: string[] = [EDIT]): string {
  return ['async function insert(deps, editor) {', `  ${loop} {`, ...body.map((line) => `    ${line}`), '  }', ...after, '}']
    .join('\n');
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
    name: 'counts a `for await` put between, a statement of its own: it waits for its iterator\'s first answer before the edit',
    source: inLittle(['    for await (const each of settling) {', '      collect(each);', '    }']),
    reading: { awaited: [{ line: 6, text: 'for await (const each of settling) { collect(each); }' }] },
  },
  {
    name: 'counts nothing of a plain `for (const each of settling)` loop put between: it waits for nothing — a `for await` is known by its `await` modifier',
    source: inLittle(['    for (const each of settling) {', '      collect(each);', '    }']),
    reading: { awaited: [] },
  },
  {
    name: 'counts a `for await` put between whose body holds the edit: the edit waits for its iterator\'s first answer',
    source: inLittle([], STEP, 'for await (const target of targets(editor)) {\n      target.edit(builder);\n    }'),
    reading: { awaited: [{ line: 6, text: 'for await (const target of targets(editor)) { target.edit(builder); }' }] },
  },
  {
    name: 'counts a `for await` whose iterable calls the step and whose body holds the edit: the step is called as the iterable is made, and the edit waits for its first answer',
    source: awaitingInLittle('(deps.beforeEdit?.(), settling)', ['target.edit(builder);'], []),
    reading: { awaited: [{ line: 2, text: 'for await (const each of (deps.beforeEdit?.(), settling)) { target.edit(builder); }' }] },
  },
  {
    name: 'counts a `for await` around the step, the edit after the loop: the answer it waits for next is awaited between the two',
    source: awaitingInLittle('settling', ['deps.beforeEdit?.();']),
    reading: { awaited: [{ line: 2, text: 'for await (const each of settling) { deps.beforeEdit?.(); }' }] },
  },
  {
    name: 'counts nothing of a `for await` around the two, as the seam\'s loop would be: in an attempt the step is called after its answer, and the edit in the step\'s turn',
    source: inLittle([], STEP, EDIT, '  for await (const attempt of attempts(editor)) {'),
    reading: { awaited: [] },
  },
  {
    name: 'counts nothing when the step and the edit are among the iterable of a `for await`: both are called as it is made, before its first answer is awaited',
    source: awaitingInLittle('(deps.beforeEdit?.(), target.edit(builder), settling)', ['collect(each);'], []),
    reading: { awaited: [] },
  },
  {
    name: 'counts an `await using` in a block that ends between: it waits there, as the block gives up what it holds',
    source: inLittle(['    {', '      await using held = resource();', '      collect(held);', '    }']),
    reading: { awaited: [{ line: 7, text: 'await using held = resource()' }] },
  },
  {
    name: 'counts an `await using` declared before the step, in a block that ends between: the wait is where the block ends',
    source: inLittle(['    }'], '{\n      await using held = resource();\n      deps.beforeEdit?.();'),
    reading: { awaited: [{ line: 6, text: 'await using held = resource()' }] },
  },
  {
    name: 'counts nothing of an `await using` in a block around the edit: it waits once the edit was called',
    source: inLittle(['    {', '      await using held = resource();'], STEP, `${EDIT}\n    }`),
    reading: { awaited: [] },
  },
  {
    name: 'counts nothing of an `await using` in the body of the seam\'s loop: the body ends after the edit',
    source: inLittle(['    await using held = resource();']),
    reading: { awaited: [] },
  },
  {
    name: 'counts an `await using` in a `case` clause that ends before the step, its `switch` ending between: the switch is the scope that waits',
    source: inLittle(['    }'], 'switch (kind) {\n      case 0:\n        await using held = resource();\n      case 1:\n        deps.beforeEdit?.();'),
    reading: { awaited: [{ line: 7, text: 'await using held = resource()' }] },
  },
  {
    name: 'counts nothing of an `await using` in a `case` clause that ends between, its `switch` around the edit',
    source: inLittle(['      case 1:'], 'switch (kind) {\n      case 0:\n        await using held = resource();\n        deps.beforeEdit?.();', `${EDIT}\n    }`),
    reading: { awaited: [] },
  },
  {
    name: 'counts nothing of a plain `using` in a block that ends between: it gives up what it holds and waits for nothing',
    source: inLittle(['    {', '      using held = resource();', '    }']),
    reading: { awaited: [] },
  },
  {
    name: 'counts a `for (await using … of …)` around the step, the edit after the loop: its resource is given up — awaited — as the iteration ends, between the two',
    source: loopingInLittle('for (await using held of helds)', [STEP]),
    reading: { awaited: [{ line: 2, text: 'for (await using held of helds) { deps.beforeEdit?.(); }' }] },
  },
  {
    name: 'counts a `for (await using … of …)` put between, a statement of its own: its iteration ends — awaited — before the edit',
    source: inLittle(['    for (await using held of helds) {', '      collect(held);', '    }']),
    reading: { awaited: [{ line: 6, text: 'for (await using held of helds) { collect(held); }' }] },
  },
  {
    name: 'counts a `for (await using … of …)` whose iterable calls the step, the edit after the loop: the step is called as the iterable is made, and an iteration may end — awaited — before the edit',
    source: loopingInLittle('for (await using each of (deps.beforeEdit?.(), helds))', ['collect(each);']),
    reading: { awaited: [{ line: 2, text: 'for (await using each of (deps.beforeEdit?.(), helds)) { collect(each); }' }] },
  },
  {
    name: 'counts nothing of a `for (await using … of …)` around the two, as a loop of attempts would be: in an iteration the edit is called in the step\'s turn, and the disposal is awaited after it',
    source: inLittle([], STEP, EDIT, '  for (await using attempt of attempts(editor)) {'),
    reading: { awaited: [] },
  },
  {
    name: 'counts a `for (await using … of …)` whose iterable calls the step and whose body holds the edit, as a `for await`: the edit of an iteration after the first waits for the first\'s disposal — what may wait is counted',
    source: loopingInLittle('for (await using each of (deps.beforeEdit?.(), helds))', ['target.edit(builder);'], []),
    reading: { awaited: [{ line: 2, text: 'for (await using each of (deps.beforeEdit?.(), helds)) { target.edit(builder); }' }] },
  },
  {
    name: 'counts nothing of a `for (await using … of …)` whose iterable calls the edit, the step before the loop: the edit is called as the iterable is made, before any disposal',
    source: inLittle(['    for (await using held of (target.edit(builder), helds)) {', '      collect(held);', '    }'], STEP, ''),
    reading: { awaited: [] },
  },
  {
    name: 'counts a `for await (await using … of …)` around the step, the edit after the loop, once: one statement, read as the `for await` it also is',
    source: loopingInLittle('for await (await using each of helds)', [STEP]),
    reading: { awaited: [{ line: 2, text: 'for await (await using each of helds) { deps.beforeEdit?.(); }' }] },
  },
  {
    name: 'counts nothing of a plain `for (using … of …)` around the step, the edit after the loop: a sync `using` gives up its resource and waits for nothing',
    source: loopingInLittle('for (using held of helds)', [STEP]),
    reading: { awaited: [] },
  },
  {
    name: 'counts a `for (await using …;;)` around the step, the edit after the loop: it waits once, where the loop ends, as a block around the loop would',
    source: loopingInLittle('for (await using attempt = open(); attempts(editor);)', [STEP]),
    reading: { awaited: [{ line: 2, text: 'for (await using attempt = open(); attempts(editor);) { deps.beforeEdit?.(); }' }] },
  },
  {
    name: 'counts nothing of a `for (await using …;;)` around the two: it waits where the loop ends, after the edit',
    source: inLittle([], STEP, EDIT, '  for (await using attempt = open(); attempts(editor);) {'),
    reading: { awaited: [] },
  },
  {
    name: 'counts nothing of a `for (await using …;;)` before the step',
    source: inLittle([], 'for (await using held = open(); ;) {\n      break;\n    }\n    deps.beforeEdit?.();'),
    reading: { awaited: [] },
  },
  // BACKLOG P2-371. [executed 2026-12-03, Node v24.18.0, TypeScript 5.9.3's emit to ES2022] With a `continue` between the two in a loop around
  // them, a step that queues a microtask, then the edit in a later iteration: `for await` — next asked, step, next asked, the step's microtask,
  // edit; `for (await using … of …)` — step, disposal start, the step's microtask, disposal end, edit; a `continue outer` to a plain loop around
  // the `for await` — next asked, step, return asked, the step's microtask, next asked, edit; one out of a `for (await using held = open();
  // …;;)` and one out of a `for (await using held of helds)` — step, disposal start, the step's microtask, disposal end, edit, each. In a
  // plain loop — a `for` with `await using` in its head too, which holds its resource while it goes on —, under no `continue`, and under one
  // before the step, the edit comes before the microtask: step, edit, the step's microtask.
  {
    name: 'counts a `for await` around the two with a `continue` between: the step is called in one iteration and the edit in the next, after the answer it waits for',
    source: loopingInLittle('for await (const attempt of attempts(editor))', ['if (first) { deps.beforeEdit?.(); continue; }', 'target.edit(builder);'], []),
    reading: { awaited: [{ line: 2, text: 'for await (const attempt of attempts(editor)) { if (first) { deps.beforeEdit?.(); continue; } target.edit(builder); }' }] },
  },
  {
    name: 'counts nothing of a `for await` around the two with a `continue` after the edit: in an iteration the edit is called in the step\'s turn',
    source: loopingInLittle('for await (const attempt of attempts(editor))', ['deps.beforeEdit?.();', 'target.edit(builder);', 'continue;'], []),
    reading: { awaited: [] },
  },
  {
    name: 'counts a `for (await using … of …)` around the two with a `continue` between: its resource is given up — awaited — before the edit of the next iteration',
    source: loopingInLittle('for (await using attempt of attempts(editor))', ['if (first) { deps.beforeEdit?.(); continue; }', 'target.edit(builder);'], []),
    reading: { awaited: [{ line: 2, text: 'for (await using attempt of attempts(editor)) { if (first) { deps.beforeEdit?.(); continue; } target.edit(builder); }' }] },
  },
  {
    name: 'counts nothing of a `for (await using … of …)` around the two with a `continue` after the edit',
    source: loopingInLittle('for (await using attempt of attempts(editor))', ['deps.beforeEdit?.();', 'target.edit(builder);', 'continue;'], []),
    reading: { awaited: [] },
  },
  {
    name: 'counts nothing of a `continue` before the step in a `for await` around the two: the answer it waits for comes before the step was called',
    source: loopingInLittle('for await (const attempt of attempts(editor))', ['if (stale(attempt)) { continue; }', 'deps.beforeEdit?.();', 'target.edit(builder);'], []),
    reading: { awaited: [] },
  },
  {
    name: 'counts nothing of a `continue` between in a plain loop around the two: the edit of the next iteration comes at once, before the step\'s microtask',
    source: inLittle(['    if (first) {', '      continue;', '    }']),
    reading: { awaited: [] },
  },
  {
    name: 'counts nothing of an unlabeled `continue` between in a `for (await using …;;)` around the two: it waits where the loop ends, and a `continue` that goes on with it does not end it',
    source: inLittle(['    if (first) {', '      continue;', '    }'], STEP, EDIT, '  for (await using attempt = open(); attempts(editor);) {'),
    reading: { awaited: [] },
  },
  {
    name: 'counts a `for (await using …;;)` around the two that a `continue outer` leaves for a plain loop around it: its resource is given up — awaited — as it is left',
    source: loopingInLittle('outer: for (let attempt = 0; attempt < 2; attempt++)', ['for (await using held = open(); attempts(editor);) {', '  if (first) { deps.beforeEdit?.(); continue outer; }', '  target.edit(builder);', '}'], []),
    reading: { awaited: [{ line: 3, text: 'for (await using held = open(); attempts(editor);) { if (first) { deps.beforeEdit?.(); continue outer; } target.edit(builder); }' }] },
  },
  {
    name: 'counts nothing of a `continue` whose label names no loop around it: the checker refuses that source, and the reading passes none',
    source: loopingInLittle('for await (const attempt of attempts(editor))', ['if (first) { deps.beforeEdit?.(); continue nowhere; }', 'target.edit(builder);'], []),
    reading: { awaited: [] },
  },
  {
    name: 'counts nothing of a `continue` between whose innermost loop is a plain one, in a `for await` around the two: the inner loop goes on at once, and the edit is called in the second step\'s turn',
    source: loopingInLittle('for await (const attempt of attempts(editor))', ['for (let i = 0; i < 2; i++) {', '  deps.beforeEdit?.();', '  continue;', '}', 'target.edit(builder);'], []),
    reading: { awaited: [] },
  },
  {
    name: 'counts the loop its label names, past a loop of another label: from a plain loop labeled `inner`, inside a `for await` labeled `outer`, `continue outer` goes on with the `for await`',
    source: loopingInLittle('outer: for await (const attempt of attempts(editor))', ['inner: for (let i = 0; i < 1; i++) {', '  if (first) { deps.beforeEdit?.(); continue outer; }', '  target.edit(builder);', '}'], []),
    reading: { awaited: [{ line: 2, text: 'for await (const attempt of attempts(editor)) { inner: for (let i = 0; i < 1; i++) { if (first) { deps.beforeEdit?.(); continue outer; } target.edit(builder); } }' }] },
  },
  {
    name: 'counts a `for await` around the two that a `continue outer` leaves for a plain loop around it: it is asked for its `return`, and awaits it',
    source: loopingInLittle('outer: for (let attempt = 0; attempt < 2; attempt++)', ['for await (const each of eachs(editor)) {', '  if (first) { deps.beforeEdit?.(); continue outer; }', '  target.edit(builder);', '}'], []),
    reading: { awaited: [{ line: 3, text: 'for await (const each of eachs(editor)) { if (first) { deps.beforeEdit?.(); continue outer; } target.edit(builder); }' }] },
  },
  // BACKLOG P2-404. [executed 2026-12-03, Node v24.18.0, TypeScript 5.9.3's emit to ES2022] In a plain loop around the two, a step that queues
  // a microtask, `continue`, then the edit in the next iteration: a block the `continue` closes, holding `await using held = resource()` before
  // it — step, disposal start, the step's microtask, disposal end, edit —, and the loop's body so; a `try` it leaves, with a `finally` that
  // awaits — step, finally, the step's microtask, edit. With a `finally` that awaits nothing, and with the `await using` declared after the
  // `continue`, the edit comes before the step's microtask.
  {
    name: 'counts an `await using` in a block a `continue` between closes, declared before it: given up — awaited — before the edit of the next iteration',
    source: loopingInLittle(PLAIN, ['{', '  await using held = resource();', '  if (first) { deps.beforeEdit?.(); continue; }', '  target.edit(builder);', '}'], []),
    reading: { awaited: [{ line: 4, text: 'await using held = resource()' }] },
  },
  {
    name: 'counts an `await using` in the body of the loop a `continue` between goes on with: the body is closed before the edit of the next iteration',
    source: loopingInLittle(PLAIN, ['await using held = resource();', 'if (first) { deps.beforeEdit?.(); continue; }', 'target.edit(builder);'], []),
    reading: { awaited: [{ line: 3, text: 'await using held = resource()' }] },
  },
  {
    name: 'counts an `await using` in a `case` clause of a `switch` a `continue` between leaves: the switch is the scope closed',
    source: loopingInLittle(PLAIN, ['switch (kind) {', '  case 0:', '    await using held = resource();', '    if (first) { deps.beforeEdit?.(); continue; }', '    target.edit(builder);', '}'], []),
    reading: { awaited: [{ line: 5, text: 'await using held = resource()' }] },
  },
  {
    name: 'counts nothing of an `await using` declared after the `continue` between, in the block it closes: nothing is held yet to give up',
    source: loopingInLittle(PLAIN, ['{', '  if (first) { deps.beforeEdit?.(); continue; }', '  await using held = resource();', '  target.edit(builder);', '}'], []),
    reading: { awaited: [] },
  },
  {
    name: 'counts an await in the `finally` of a `try` a `continue` between leaves: the `finally` runs, and waits, before the edit of the next iteration',
    source: loopingInLittle(PLAIN, ['try {', '  if (first) { deps.beforeEdit?.(); continue; }', '  target.edit(builder);', '} finally {', '  await settle();', '}'], []),
    reading: { awaited: [{ line: 7, text: 'await settle()' }] },
  },
  {
    name: 'counts an `await using` in the `finally` of a `try` a `continue` between leaves from its `catch` clause',
    source: loopingInLittle(PLAIN, ['try {', '  work();', '} catch {', '  if (first) { deps.beforeEdit?.(); continue; }', '  target.edit(builder);', '} finally {', '  await using held = resource();', '}'], []),
    reading: { awaited: [{ line: 9, text: 'await using held = resource()' }] },
  },
  {
    name: 'counts nothing of a `finally` that awaits nothing, left by a `continue` between',
    source: loopingInLittle(PLAIN, ['try {', '  if (first) { deps.beforeEdit?.(); continue; }', '  target.edit(builder);', '} finally {', '  settle();', '}'], []),
    reading: { awaited: [] },
  },
  {
    // Flipped by BACKLOG P2-432 from a KNOWN QUIRK that read nothing: the way out runs that `finally` no more, but the next iteration runs it
    name: 'counts an await in a `finally` that a `continue` between leaves, before the step: the next iteration runs the `try` from the top, and its `finally` waits before the edit',
    source: loopingInLittle(PLAIN, ['try {', '  work();', '} finally {', '  await settle();', '  if (first) { deps.beforeEdit?.(); continue; }', '}', 'target.edit(builder);'], []),
    reading: { awaited: [{ line: 6, text: 'await settle()' }] },
  },
  // BACKLOG P2-432. [executed 2026-12-03, Node v24.18.0, TypeScript 5.9.3's emit to ES2022] In a loop around the two, a step that queues a
  // microtask, `continue`, then the edit in the next iteration, which evaluates the loop's body from its top: an `await` before the step —
  // await, step, await, the step's microtask, edit —, and so with the edit after the loop; in the body of the loop a `continue outer` goes on
  // with, before an inner loop; an `await using` in a block before the step — dispose, step, dispose, the step's microtask, edit —; an `await`
  // in a `for`'s incrementor, in a `while`'s condition and in a `do`'s condition after the edit — step, the step's microtask, edit. Evaluated
  // once, an `await` in a `for`'s initializer or in a `for…of`'s iterable; standing after the edit, an `await`, and the end of an `await using`
  // block around the edit: step, edit, the step's microtask. With the step a statement of the body that the next iteration calls again
  // before the edit — after an `await` before it: await, step, await, the first step's microtask, step, edit, the second step's microtask;
  // after an `await` in the incrementor: step, the first's microtask, step, edit, the second's — the edit in the turn of the step called
  // last, which the reading measures from (a decision of P2-432's).
  {
    name: 'counts a wait before the step in the body of the loop a `continue` between goes on with, the step under an `if`: the next iteration awaits it again before the edit',
    source: loopingInLittle(PLAIN, ['await settle();', 'if (first) { deps.beforeEdit?.(); continue; }', 'target.edit(builder);'], []),
    reading: { awaited: [{ line: 3, text: 'await settle()' }] },
  },
  {
    name: 'counts nothing of a wait before the step when the next iteration calls the step again before the edit: the edit follows that call in its turn',
    source: loopingInLittle(PLAIN, ['await settle();', 'deps.beforeEdit?.();', 'if (first) { continue; }', 'target.edit(builder);'], []),
    reading: { awaited: [] },
  },
  {
    name: 'counts nothing of an await in the incrementor of the `for` a `continue` between goes on with when the next iteration calls the step again before the edit',
    source: loopingInLittle('for (let attempt = 0; attempt < 2; attempt = await next(attempt))', ['deps.beforeEdit?.();', 'if (first) { continue; }', 'target.edit(builder);'], []),
    reading: { awaited: [] },
  },
  {
    name: 'counts a wait before the step in the loop a `continue` between goes on with, the edit after the loop: the next iteration awaits it again',
    source: loopingInLittle(PLAIN, ['await settle();', 'if (first) { deps.beforeEdit?.(); continue; }']),
    reading: { awaited: [{ line: 3, text: 'await settle()' }] },
  },
  {
    name: 'counts a wait before an inner loop in the body of the loop a `continue outer` goes on with: the inner loop is entered anew after it',
    source: loopingInLittle(`outer: ${PLAIN}`, ['await settle();', 'for (let i = 0; i < 1; i++) {', '  if (first) { deps.beforeEdit?.(); continue outer; }', '  target.edit(builder);', '}'], []),
    reading: { awaited: [{ line: 3, text: 'await settle()' }] },
  },
  {
    name: 'counts an `await using` in a block before the step in the loop a `continue` between goes on with: the next iteration gives it up again before the edit',
    source: loopingInLittle(PLAIN, ['{', '  await using held = resource();', '}', 'if (first) { deps.beforeEdit?.(); continue; }', 'target.edit(builder);'], []),
    reading: { awaited: [{ line: 4, text: 'await using held = resource()' }] },
  },
  {
    name: 'counts a `for (await using …;;)` before the step in the loop a `continue` between goes on with: the next iteration ends it again before the edit',
    source: loopingInLittle(PLAIN, ['for (await using held = open(); ;) {', '  break;', '}', 'if (first) { deps.beforeEdit?.(); continue; }', 'target.edit(builder);'], []),
    reading: { awaited: [{ line: 3, text: 'for (await using held = open(); ;) { break; }' }] },
  },
  {
    name: 'counts nothing of a `for (await using …;;)` around the edit, after the `continue` between: the next iteration ends it after the edit',
    source: loopingInLittle(PLAIN, ['if (first) { deps.beforeEdit?.(); continue; }', 'for (await using held = open(); ;) {', '  target.edit(builder);', '  break;', '}'], []),
    reading: { awaited: [] },
  },
  {
    name: 'counts an await in the incrementor of the `for` a `continue` between goes on with: it is evaluated before the next iteration',
    source: loopingInLittle('for (let attempt = 0; attempt < 2; attempt = await next(attempt))', ['if (first) { deps.beforeEdit?.(); continue; }', 'target.edit(builder);'], []),
    reading: { awaited: [{ line: 2, text: 'await next(attempt)' }] },
  },
  {
    name: 'counts an await in the condition of the `while` a `continue` between goes on with',
    source: loopingInLittle('while (await more())', ['if (first) { deps.beforeEdit?.(); continue; }', 'target.edit(builder);'], []),
    reading: { awaited: [{ line: 2, text: 'await more()' }] },
  },
  {
    name: 'counts an await in the condition of the `do` a `continue` between goes on with, though it stands after the edit',
    source: ['async function insert(deps, editor) {', '  do {', '    if (first) { deps.beforeEdit?.(); continue; }', '    target.edit(builder);', '  } while (await more());', '}'].join('\n'),
    reading: { awaited: [{ line: 5, text: 'await more()' }] },
  },
  {
    name: 'counts nothing of an await in the initializer of the `for` a `continue` between goes on with: it is evaluated once, before the step',
    source: loopingInLittle('for (let attempt = await start(); attempt < 2; attempt++)', ['if (first) { deps.beforeEdit?.(); continue; }', 'target.edit(builder);'], []),
    reading: { awaited: [] },
  },
  {
    name: 'counts nothing of an await in the iterable of the `for…of` a `continue` between goes on with: it is evaluated once, before the step',
    source: loopingInLittle('for (const attempt of await attempts(editor))', ['if (first) { deps.beforeEdit?.(); continue; }', 'target.edit(builder);'], []),
    reading: { awaited: [] },
  },
  {
    name: 'counts nothing of an await after the edit in the loop a `continue` between goes on with: the next iteration calls the edit first',
    source: loopingInLittle(PLAIN, ['if (first) { deps.beforeEdit?.(); continue; }', 'target.edit(builder);', 'await after();'], []),
    reading: { awaited: [] },
  },
  {
    name: 'counts nothing of an `await using` in a block around the edit, after the `continue` between: the next iteration gives it up after the edit',
    source: loopingInLittle(PLAIN, ['if (first) { deps.beforeEdit?.(); continue; }', '{', '  await using held = resource();', '  target.edit(builder);', '}'], []),
    reading: { awaited: [] },
  },
  {
    name: 'counts nothing of an await after the edit in a `finally` a `continue` between runs: the edit is called there, in the step\'s turn',
    source: loopingInLittle(PLAIN, ['try {', '  if (first) { deps.beforeEdit?.(); continue; }', '} finally {', '  target.edit(builder);', '  await settle();', '}'], []),
    reading: { awaited: [] },
  },
  // BACKLOG P2-438. [executed 2026-12-03, Node v24.18.0, TypeScript 5.9.3's emit to ES2022] With the step a statement of the body of the loop
  // a `continue` between goes on with, what the `continue` passes waits before the step is called again, and the edit follows that call in its
  // turn — a `for await` gone on with: next, step, next, the first step's microtask, step, edit, next, the second's; an `await using` in the
  // body closed: step, dispose, the first's microtask, step, edit, dispose, the second's; a `finally` run: step, settle, the first's microtask,
  // step, edit, settle, the second's; a `for (await using …;;)` a `continue outer` leaves: step, dispose, the first's microtask, step, edit,
  // dispose, the second's. With the step under an `if` that the next iteration skips: the wait, the first step's microtask, edit — each its row's
  // control.
  {
    name: 'counts nothing of the `for await` a `continue` between goes on with when the next iteration calls the step again before the edit',
    source: loopingInLittle('for await (const attempt of attempts(editor))', ['deps.beforeEdit?.();', 'if (first) { continue; }', 'target.edit(builder);'], []),
    reading: { awaited: [] },
  },
  {
    name: 'counts the `for await` a `continue` between goes on with, the step under an `if` the next iteration may skip',
    source: loopingInLittle('for await (const attempt of attempts(editor))', ['if (ready) { deps.beforeEdit?.(); }', 'if (first) { continue; }', 'target.edit(builder);'], []),
    reading: { awaited: [{ line: 2, text: 'for await (const attempt of attempts(editor)) { if (ready) { deps.beforeEdit?.(); } if (first) { continue; } target.edit(builder); }' }] },
  },
  {
    name: 'counts nothing of an `await using` in the body a `continue` between closes when the next iteration calls the step again before the edit',
    source: loopingInLittle(PLAIN, ['await using held = resource();', 'deps.beforeEdit?.();', 'if (first) { continue; }', 'target.edit(builder);'], []),
    reading: { awaited: [] },
  },
  {
    name: 'counts an `await using` in the body a `continue` between closes, the step under an `if` the next iteration may skip',
    source: loopingInLittle(PLAIN, ['await using held = resource();', 'if (ready) { deps.beforeEdit?.(); }', 'if (first) { continue; }', 'target.edit(builder);'], []),
    reading: { awaited: [{ line: 3, text: 'await using held = resource()' }] },
  },
  {
    name: 'counts nothing of an await in a `finally` a `continue` between runs when the next iteration calls the step again before the edit',
    source: loopingInLittle(PLAIN, ['deps.beforeEdit?.();', 'try {', '  if (first) { continue; }', '  target.edit(builder);', '} finally {', '  await settle();', '}'], []),
    reading: { awaited: [] },
  },
  {
    name: 'counts an await in a `finally` a `continue` between runs, the step under an `if` the next iteration may skip',
    source: loopingInLittle(PLAIN, ['if (ready) { deps.beforeEdit?.(); }', 'try {', '  if (first) { continue; }', '  target.edit(builder);', '} finally {', '  await settle();', '}'], []),
    reading: { awaited: [{ line: 8, text: 'await settle()' }] },
  },
  {
    name: 'counts nothing of a `for (await using …;;)` a `continue outer` leaves when the next iteration calls the step again before the edit',
    source: loopingInLittle(`outer: ${PLAIN}`, ['deps.beforeEdit?.();', 'for (await using held = open(); ;) {', '  if (first) { continue outer; }', '  target.edit(builder);', '  break;', '}'], []),
    reading: { awaited: [] },
  },
  {
    name: 'counts a `for (await using …;;)` a `continue outer` leaves, the step under an `if` the next iteration may skip',
    source: loopingInLittle(`outer: ${PLAIN}`, ['if (ready) { deps.beforeEdit?.(); }', 'for (await using held = open(); ;) {', '  if (first) { continue outer; }', '  target.edit(builder);', '  break;', '}'], []),
    reading: { awaited: [{ line: 4, text: 'for (await using held = open(); ;) { if (first) { continue outer; } target.edit(builder); break; }' }] },
  },
  // BACKLOG P2-437. [executed 2026-12-03, Node v24.18.0, TypeScript 5.9.3's emit to ES2022] With no `continue`, a loop around the step whose
  // iteration does not call the edit after it: the edit after the loop, an `await` before the step under an `if` — settle, step, settle, the
  // step's microtask, edit —, the step a statement of the body — settle, step, settle, the first step's microtask, step, edit, the second's —;
  // the two in one loop under branches — settle, step, settle, the microtask, edit —, an `await` after the `if` — step, after, the microtask,
  // edit, after —, in the edit's branch after it — step, edit, after, the microtask —, and an `await using` in the body — step, dispose, the
  // microtask, edit, dispose —; the step and the edit in one branch: settle, step, edit, settle, the microtask. A head's `await` as the loop
  // ends, the edit after it, the step a statement of the body — more, step, more, the first's microtask, step, more, the second's microtask,
  // edit —, of a `while` alike and with a `continue` between too; the edit in the loop under an `if`, the step a statement — more, step, more,
  // the first's microtask, step, edit, more, the second's —, under an `if` — more, step, more, the microtask, edit, more. A `for (await using
  // …;;)` around the edit, the step under an `if` before it: with no condition, step, edit, dispose, the microtask; with a condition that ends
  // it before its body, step, dispose, the microtask, edit, dispose.
  {
    name: 'counts nothing of a wait before the step in a loop whose body calls the step again, the edit after it: the edit follows the step called last',
    source: loopingInLittle(PLAIN, ['await settle();', 'deps.beforeEdit?.();']),
    reading: { awaited: [] },
  },
  {
    name: 'counts a wait before the step in a loop with no `continue`, the step under an `if`, the edit after the loop: a later iteration awaits it again',
    source: loopingInLittle(PLAIN, ['await settle();', 'if (first) { deps.beforeEdit?.(); }']),
    reading: { awaited: [{ line: 3, text: 'await settle()' }] },
  },
  {
    name: 'counts a wait before the step in a loop that calls the step and the edit under branches: a later iteration awaits it before the edit',
    source: loopingInLittle(PLAIN, ['await settle();', 'if (first) { deps.beforeEdit?.(); } else { target.edit(builder); }'], []),
    reading: { awaited: [{ line: 3, text: 'await settle()' }] },
  },
  {
    name: 'counts a wait after the edit in a loop that calls the two under branches, outside the edit\'s branch: the iteration of the step awaits it',
    source: loopingInLittle(PLAIN, ['if (first) { deps.beforeEdit?.(); } else { target.edit(builder); }', 'await after();'], []),
    reading: { awaited: [{ line: 4, text: 'await after()' }] },
  },
  {
    name: 'counts nothing of a wait after the edit in the edit\'s branch, nor the edit\'s own: they follow the edit',
    source: loopingInLittle(PLAIN, [`if (first) { deps.beforeEdit?.(); } else { ${EDIT} await after(); }`], []),
    reading: { awaited: [] },
  },
  {
    name: 'counts an `await using` in the body of a loop that calls the two under branches: the iteration of the step gives it up before the edit',
    source: loopingInLittle(PLAIN, ['await using held = resource();', 'if (first) { deps.beforeEdit?.(); } else { target.edit(builder); }'], []),
    reading: { awaited: [{ line: 3, text: 'await using held = resource()' }] },
  },
  {
    name: 'counts nothing of a wait before the step in a loop whose step and edit are in one branch: the edit follows the step in its iteration',
    source: loopingInLittle(PLAIN, ['await settle();', 'if (first) { deps.beforeEdit?.(); target.edit(builder); }'], []),
    reading: { awaited: [] },
  },
  {
    name: 'counts nothing of a `for (await using …;;)` around the edit with no condition, the step under an `if`: entered, it calls the edit before it ends',
    source: loopingInLittle(PLAIN, ['if (first) { deps.beforeEdit?.(); }', 'for (await using held = open(); ;) {', '  target.edit(builder);', '  break;', '}'], []),
    reading: { awaited: [] },
  },
  {
    name: 'counts a `for (await using …;;)` around the edit with a condition, the step under an `if`: it may end before its body, its resource given up before the edit',
    source: loopingInLittle(PLAIN, ['if (first) { deps.beforeEdit?.(); }', 'for (await using held = open(); ready();) {', '  target.edit(builder);', '  break;', '}'], []),
    reading: { awaited: [{ line: 4, text: 'for (await using held = open(); ready();) { target.edit(builder); break; }' }] },
  },
  // [executed, the same run] A `break` between the two that leaves what holds the edit: the step's clause of a `switch` ending in `break` —
  // settle, step, settle, the microtask, edit — and falling through — settle, step, edit —; a `break` of a labeled block — settle, step,
  // settle, the microtask, edit —, with an `await using` in that block — step, dispose, the microtask, edit, dispose —; a `break` of an inner
  // loop around the step alone — settle, step, edit, settle, the microtask —; and in a `for (await using …;;)` around the edit, before it —
  // step, dispose, the microtask, edit, dispose.
  {
    name: 'counts a wait before the step in a loop whose `switch` calls the step in a clause that ends in `break` and the edit in another',
    source: loopingInLittle(PLAIN, ['await settle();', 'switch (attempt) {', '  case 0: deps.beforeEdit?.(); break;', '  default: target.edit(builder);', '}'], []),
    reading: { awaited: [{ line: 3, text: 'await settle()' }] },
  },
  {
    name: 'counts nothing of a wait before the step in a loop whose `switch` calls the step in a clause that falls through to the edit\'s',
    source: loopingInLittle(PLAIN, ['await settle();', 'switch (attempt) {', '  case 0: deps.beforeEdit?.();', '  default: target.edit(builder);', '}'], []),
    reading: { awaited: [] },
  },
  {
    name: 'counts a wait before the step in a loop whose labeled block breaks between the step and the edit',
    source: loopingInLittle(PLAIN, ['await settle();', 'run: {', '  if (first) { deps.beforeEdit?.(); break run; }', '  target.edit(builder);', '}'], []),
    reading: { awaited: [{ line: 3, text: 'await settle()' }] },
  },
  {
    name: 'counts an `await using` in a labeled block that breaks between the step and the edit: given up without the edit',
    source: loopingInLittle(PLAIN, ['run: {', '  await using held = resource();', '  if (first) { deps.beforeEdit?.(); break run; }', '  target.edit(builder);', '}'], []),
    reading: { awaited: [{ line: 4, text: 'await using held = resource()' }] },
  },
  {
    name: 'counts nothing of a wait before the step in a loop whose `break` between leaves an inner loop around the step alone',
    source: loopingInLittle(PLAIN, ['await settle();', 'if (first) {', '  for (;;) { deps.beforeEdit?.(); break; }', '  target.edit(builder);', '}'], []),
    reading: { awaited: [] },
  },
  {
    name: 'counts a `for (await using …;;)` around the edit with no condition that breaks before the edit: it may end, its resource given up, before the edit',
    source: loopingInLittle(PLAIN, ['if (first) { deps.beforeEdit?.(); }', 'for (await using held = open(); ;) {', '  if (first) { break; }', '  target.edit(builder);', '  break;', '}'], []),
    reading: { awaited: [{ line: 4, text: 'for (await using held = open(); ;) { if (first) { break; } target.edit(builder); break; }' }] },
  },
  // BACKLOG P2-453, decided by a human on 2026-12-04: neither read — three over-counts of a later iteration that "what may wait is counted"
  // accepts, for a false positive makes the reading stricter and is never green on a wait that runs. [executed 2026-12-04, Node v24.18.0,
  // TypeScript 5.9.3's emit to ES2022; a throwaway under `out/`, since deleted: a step that queues a microtask] A `break` right after the
  // step, the edit after the loop — more, step, edit, the step's microtask: the head is not evaluated again —; a step that is a statement
  // of a labeled block in the body, the edit after the loop — settle, step, settle, the first step's microtask, step, edit, the second's:
  // the edit follows the step called last, as with the step a statement of the body (the row of P2-437 that reads nothing) —; a `break` of
  // the loop around both calls, right after the step — the step in the first iteration: settle, step, the microtask, and no edit at all;
  // in the second: settle, edit, settle, step, the microtask. Each row is right when it reads nothing; the control of each is a row of
  // the file — the head's `await` with the step a statement and no `break`, the step under an `if`, and a labeled block's `break`.
  {
    name: 'KNOWN QUIRK (pinned, not endorsed): counts an await in the condition of a `for` whose body breaks right after the step, the edit after it: the head is not evaluated after the step',
    source: loopingInLittle('for (; await more();)', ['deps.beforeEdit?.();', 'break;']),
    reading: { awaited: [{ line: 2, text: 'await more()' }] },
  },
  {
    name: 'KNOWN QUIRK (pinned, not endorsed): counts a wait before the step in a loop whose step is a statement of a labeled block, the edit after it: the edit follows the step called last',
    source: loopingInLittle(PLAIN, ['await settle();', 'run: {', '  deps.beforeEdit?.();', '}']),
    reading: { awaited: [{ line: 3, text: 'await settle()' }] },
  },
  {
    name: 'KNOWN QUIRK (pinned, not endorsed): counts a wait before the step in a loop around both calls that a `break` right after the step leaves: no edit is called after the step',
    source: loopingInLittle(PLAIN, ['await settle();', 'if (first) { deps.beforeEdit?.(); break; }', 'target.edit(builder);'], []),
    reading: { awaited: [{ line: 3, text: 'await settle()' }] },
  },
  {
    name: 'counts an await in the condition of a `for` around the step, the edit after it, though its body calls the step again: read as the loop ends',
    source: loopingInLittle('for (let i = 0; await more(); i++)', ['deps.beforeEdit?.();']),
    reading: { awaited: [{ line: 2, text: 'await more()' }] },
  },
  {
    name: 'counts an await in the condition of a `while` around the step, the edit after it: read as the loop ends',
    source: loopingInLittle('while (await more())', ['deps.beforeEdit?.();']),
    reading: { awaited: [{ line: 2, text: 'await more()' }] },
  },
  {
    name: 'counts an await in the condition of a `for` a `continue` between goes on with, the edit after it, though its body calls the step again',
    source: loopingInLittle('for (let i = 0; await more(); i++)', ['deps.beforeEdit?.();', 'if (first) { continue; }']),
    reading: { awaited: [{ line: 2, text: 'await more()' }] },
  },
  {
    name: 'counts nothing of an await in the condition of a `for` that holds the edit under an `if`, its body calling the step again',
    source: loopingInLittle('for (let i = 0; await more(); i++)', ['deps.beforeEdit?.();', 'if (!first) { target.edit(builder); }'], []),
    reading: { awaited: [] },
  },
  {
    name: 'counts an await in the condition of a `for` that holds the edit under an `if`, the step under an `if` too',
    source: loopingInLittle('for (let i = 0; await more(); i++)', ['if (first) { deps.beforeEdit?.(); }', 'if (!first) { target.edit(builder); }'], []),
    reading: { awaited: [{ line: 2, text: 'await more()' }] },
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
  // BACKLOG P2-372. [executed 2026-12-03, TypeScript 5.9.3] The parser gives nodes of a source it cannot read: with the step and the edit
  // where the reading finds them, each of these two was read as `{ awaited: [] }` — a green reading of a seam that is no code.
  {
    name: 'is not made of a source that does not parse, a brace too many: the parser leaves the two calls where the reading finds them',
    source: inLittle(['    }']),
    reading: { unreadable: 'seam.ts does not parse: line 10: Declaration or statement expected.' },
  },
  {
    name: 'is not made of a source that does not parse, a keyword misplaced: the first of its diagnostics is the one named',
    source: inLittle(['    const if = 1;']),
    reading: { unreadable: "seam.ts does not parse: line 6: 'if' is not allowed as a variable declaration name." },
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
