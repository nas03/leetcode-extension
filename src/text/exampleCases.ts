// Each example of a problem as the runner of "LeetCode: Run Examples" takes it (BACKLOG P1-11c): the method's name, the arguments of each example as Python
// expressions in the order of `metaData`, what the method returns, and the expected output as Python writes it. Read from what the crawler's `fetchExamples`
// resolves with (BACKLOG P1-11b): the test cases give the arguments, `metaData` their types, the `Output:` lines of the description what comes back. The script
// of the runner is written from it (BACKLOG P1-11d). Pure: no I/O, no `vscode` import.
import { Literal, parseLiteral, pythonLiteral } from './literal';

/** What `fetchExamples` resolves with, as far as this module reads it. */
export interface ExamplesSource {
  /** The description as `htmlToText` writes it with its examples kept */
  readonly description: string;
  /**
   * LeetCode's test cases: each line of each text is the value of one argument, those of an example following the last's. LeetCode sends them as one text
   * (`live-examples-two-sum.json`: `"[2,7,11,15]\n9\n[3,2,4]\n6\n[3,3]\n6"`), which the crawler hands over line by line (P2-95)
   */
  readonly testcases: readonly string[];
  /** LeetCode's `metaData`: the text of a JSON object */
  readonly metaData: string;
}

/** What a method returns, by the helper of the runner that turns it back into LeetCode's list: none for a value, which is compared as it is. */
export type Returned = 'value' | 'list_node' | 'tree_node';

/** One example as the runner calls the method on it. */
export interface ExampleCase {
  /** One per parameter, in the order of `metaData`: its name and the Python expression of its value */
  readonly arguments: readonly { readonly name: string; readonly expression: string }[];
  /** The output the description states, as Python writes it */
  readonly expected: string;
}

/** Why the examples of a problem cannot be run, by a reason of its own; `detail` names what was refused, where one thing was. */
export type Refusal =
  | 'metaData' // no JSON object with a `name`, its `params` (each a `name` and a `type`) and a `return` type
  | 'design' // a design problem: a class LeetCode's calls make and call, not `Solution` (`className`, `systemDesign`; P2-88)
  | 'type' // a type of a parameter or of the return this module does not know
  | 'none' // no test case at all
  | 'count' // a count of test cases that is not a multiple of the parameters
  | 'literal' // an argument or an output that is no literal (P1-11a)
  | 'mismatch' // an argument or an output whose value is not what its type says
  | 'outputs'; // not one `Output:` line per example

export type ExampleCases =
  | { readonly kind: 'cases'; readonly method: string; readonly returns: Returned; readonly examples: readonly ExampleCase[] }
  | { readonly kind: 'refused'; readonly reason: Refusal; readonly detail?: string };

/** The type of a parameter as the runner writes its value: a value as it is, a node by the helper that builds it, or a list of either. */
type ParameterType =
  | { readonly kind: 'value'; readonly of: 'number' | 'boolean' | 'string' | 'list' }
  | { readonly kind: 'node'; readonly helper: 'list_node' | 'tree_node' }
  | { readonly kind: 'list'; readonly item: ParameterType };

/** The scalar types of `metaData`, in lower case, by the kind of literal LeetCode writes for each. */
const SCALARS: ReadonlyMap<string, 'number' | 'boolean' | 'string'> = new Map([
  ['integer', 'number'], ['int', 'number'], ['long', 'number'], ['double', 'number'], ['float', 'number'],
  ['boolean', 'boolean'], ['string', 'string'], ['character', 'string'], ['char', 'string'],
] as const);

/** The node types of `metaData`, in lower case, by the helper of the runner that builds one from LeetCode's list. */
const NODES: ReadonlyMap<string, 'list_node' | 'tree_node'> = new Map([['listnode', 'list_node'], ['treenode', 'tree_node']] as const);

/** A name Python takes for a method or for an argument by name: no keyword (`KEYWORDS`), which a call by name such as `f(from=1)` would make a syntax error. */
const IDENTIFIER = /^[A-Za-z_]\w*$/;

/** Python's keywords: no name of a method or of an argument. */
const KEYWORDS: ReadonlySet<string> = new Set(['False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del',
  'elif', 'else', 'except', 'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try',
  'while', 'with', 'yield']);

/** Whether `name` is a name Python takes for a method or for an argument by name. */
const isName = (name: unknown): name is string => typeof name === 'string' && IDENTIFIER.test(name) && !KEYWORDS.has(name);

/** The label of an output, as `INPUT` (`./examples`) is that of an input. */
const OUTPUT = /^output\s*:/i;

/**
 * The type `written` names in `metaData`, or `undefined` when it is none known here: a scalar (`SCALARS`), `ListNode` or `TreeNode`, or a list of a known type —
 * `T[]` or `list<T>`, nested. A list of values is a value. Case does not count: `String` and `string` are one type.
 */
function parameterType(written: string): ParameterType | undefined {
  const name = written.trim().toLowerCase();
  const scalar = SCALARS.get(name);
  const node = NODES.get(name);
  if (scalar !== undefined) {
    return { kind: 'value', of: scalar };
  }
  if (node !== undefined) {
    return { kind: 'node', helper: node };
  }
  const inner = name.endsWith('[]') ? name.slice(0, -2) : /^list\s*<(.*)>$/.exec(name)?.[1];
  const item = inner === undefined ? undefined : parameterType(inner);
  if (item === undefined) {
    return undefined;
  }
  return item.kind === 'value' ? { kind: 'value', of: 'list' } : { kind: 'list', item };
}

/**
 * The Python expression of `literal` as an argument of type `type`, or `undefined` when it is not of that type: a value as `pythonLiteral` writes it; a node as
 * a call of its helper on its list, whose items are numbers — or nulls, in a tree's — (`list_node([2, 4, 3])`, `tree_node([1, None, 2])`); a list of nodes item
 * by item.
 */
function expression(type: ParameterType, literal: Literal): string | undefined {
  switch (type.kind) {
    case 'value':
      return literal.kind === type.of ? pythonLiteral(literal) : undefined;
    case 'node':
      return literal.kind === 'list' && literal.items.every(item => item.kind === 'number' || (item.kind === 'null' && type.helper === 'tree_node'))
        ? `${type.helper}(${pythonLiteral(literal)})` : undefined;
    case 'list': {
      if (literal.kind !== 'list') {
        return undefined;
      }
      const items = literal.items.map(item => expression(type.item, item));
      return items.every((item): item is string => item !== undefined) ? `[${items.join(', ')}]` : undefined;
    }
  }
}

/** The text a stated output stands in, without the single quotes `htmlToText` sets a code span in (`Output: '[0,1]'`): they are not LeetCode's. */
function unquoted(text: string): string {
  return /^'.*'$/s.test(text) ? text.slice(1, -1) : text;
}

/**
 * The output of each example of a problem's description, read as `exampleInputs` (`./runnable`) reads the inputs: what follows `Output:` on each line that
 * starts with it — after its indentation, the label in any case —, the spaces around it taken off; in the order of the text, an empty string where nothing
 * follows on the line.
 */
export function exampleOutputs(text: string): string[] {
  return text.split('\n').map(line => line.trim()).filter(line => OUTPUT.test(line)).map(line => line.replace(OUTPUT, '').trim());
}

/** A parameter of `metaData` as read: its name and its type as written. */
interface Parameter {
  name: string;
  type: string;
}

/** What `metaData` says of the method, or `'design'`, or `undefined` when it is not a JSON object with a name, its parameters and a return type. */
function readMetaData(text: string): { name: string; params: Parameter[]; returns: string } | 'design' | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }
  const fields = value as Record<string, unknown>;
  // Spelled `className` and `systemDesign` in the backlog, `classname` and `systemdesign` in LeetCode's answer (`live-examples-lru-cache.json`): either is one
  if (Object.keys(fields).some(key => key.toLowerCase() === 'classname' || (key.toLowerCase() === 'systemdesign' && fields[key] === true))) {
    return 'design';
  }
  const { name, params, return: returned } = fields;
  const returns = typeof returned === 'object' && returned !== null ? (returned as Record<string, unknown>).type : undefined;
  if (!isName(name) || !Array.isArray(params) || params.length === 0 || typeof returns !== 'string') {
    return undefined;
  }
  const read = params.map((param: unknown) => (typeof param === 'object' && param !== null ? param as Record<string, unknown> : {}));
  const names = read.map(param => param.name);
  if (!read.every(param => isName(param.name) && typeof param.type === 'string') || new Set(names).size !== names.length) {
    return undefined;
  }
  return { name, params: read as unknown as Parameter[], returns };
}

/**
 * Each example of `source` as the runner takes it, in order, or the reason it cannot be run — the first that holds of: a `metaData` that is a design problem's;
 * one that is no JSON object with a `name`, its `params` and a `return` type; a type of a parameter or of the return that is not known (`parameterType`; a
 * return that is a list of nodes, or `void`, among them); no test case; a count of test cases that is not a multiple of the parameters; an argument that is
 * no literal; one that is not of its type; not one output per example; an output that is no literal, or not of the return type. Each line of the test cases is one argument — the
 * arguments of an example one after another, in the order of the parameters —, a blank line none.
 */
export function exampleCases(source: ExamplesSource): ExampleCases {
  const meta = readMetaData(source.metaData);
  if (meta === 'design') {
    return { kind: 'refused', reason: 'design' };
  }
  if (meta === undefined) {
    return { kind: 'refused', reason: 'metaData' };
  }
  const types = meta.params.map(param => parameterType(param.type));
  const unknown = meta.params.find((_param, index) => types[index] === undefined);
  if (unknown !== undefined) {
    return { kind: 'refused', reason: 'type', detail: unknown.type };
  }
  const returnType = parameterType(meta.returns);
  if (returnType === undefined || returnType.kind === 'list') {
    return { kind: 'refused', reason: 'type', detail: meta.returns };
  }
  const lines = source.testcases.flatMap(testcase => testcase.split('\n')).filter(line => line.trim() !== '');
  if (lines.length === 0) {
    return { kind: 'refused', reason: 'none' };
  }
  if (lines.length % meta.params.length !== 0) {
    return { kind: 'refused', reason: 'count' };
  }
  const examples: { name: string; expression: string }[][] = [];
  for (let at = 0; at < lines.length; at += meta.params.length) {
    const args: { name: string; expression: string }[] = [];
    for (const [index, param] of meta.params.entries()) {
      const literal = parseLiteral(lines[at + index]);
      if (literal === undefined) {
        return { kind: 'refused', reason: 'literal', detail: lines[at + index] };
      }
      const written = expression(types[index] as ParameterType, literal);
      if (written === undefined) {
        return { kind: 'refused', reason: 'mismatch', detail: `${param.name} = ${lines[at + index]}` };
      }
      args.push({ name: param.name, expression: written });
    }
    examples.push(args);
  }
  const outputs = exampleOutputs(source.description);
  if (outputs.length !== examples.length) {
    return { kind: 'refused', reason: 'outputs' };
  }
  const expected: string[] = [];
  for (const output of outputs) {
    const literal = parseLiteral(unquoted(output));
    if (literal === undefined) {
      return { kind: 'refused', reason: 'literal', detail: output };
    }
    // Of the return type as an argument would be: what the method returns is turned back into LeetCode's list, and compared with this
    if (expression(returnType, literal) === undefined) {
      return { kind: 'refused', reason: 'mismatch', detail: `Output: ${output}` };
    }
    expected.push(pythonLiteral(literal));
  }
  const returns: Returned = returnType.kind === 'node' ? returnType.helper : 'value';
  return { kind: 'cases', method: meta.name, returns, examples: examples.map((args, index) => ({ arguments: args, expected: expected[index] })) };
}
