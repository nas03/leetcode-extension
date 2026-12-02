// Each example of a problem as the runner of "LeetCode: Run Examples" takes it (BACKLOG P1-11c): the method's name, the arguments of each example as Python
// expressions in the order of `metaData`, what the method returns, and the expected output as Python writes it. Read from what the crawler's `fetchExamples`
// resolves with (BACKLOG P1-11b): the test cases give the arguments, `metaData` their types, the `Output:` lines of the description what comes back. The script
// of the runner is written from it (BACKLOG P1-11d). A design problem, whose examples make a class and call its methods, is read call by call (`designCases`, BACKLOG P2-88a) and run (P2-88b).
// A method that returns nothing changes an argument in place, the one `metaData` names: that argument after the call is what an example's output states (BACKLOG P2-182).
// A method that returns how many of an argument's first elements count (`"output": {"paramindex": 0, "size": "ret"}`) is judged by that number and those elements (BACKLOG P2-194).
// Pure: no I/O, no `vscode` import.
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

/** What is compared with an example's output — what a method returns, or, of one that returns nothing, the argument it changes —, by the helper of the runner that turns it back into LeetCode's list: none for a value, which is compared as it is. */
export type Returned = 'value' | 'list_node' | 'tree_node';

/** One example as the runner calls the method on it. */
export interface ExampleCase {
  /** One per parameter, in the order of `metaData`: its name and the Python expression of its value */
  readonly arguments: readonly { readonly name: string; readonly expression: string }[];
  /** The output the description states, as Python writes it */
  readonly expected: string;
}

/**
 * One call of an example of a design problem (BACKLOG P2-88), a class LeetCode's calls make and call: the method called — of an example's first call the class, which makes the
 * instance —, and what the script compares: nothing for a call whose return is compared with nothing, the class's and a method LeetCode says returns nothing (`void`), whose
 * `expected` is `None`.
 */
export interface DesignCall extends ExampleCase {
  readonly method: string;
  readonly returns: Returned | undefined;
}

/** Why the examples of a problem cannot be run, by a reason of its own — of a design problem too; `detail` names what was refused, where one thing was. */
export type Refusal =
  | 'metaData' // no JSON object with a `name`, its `params` (each a `name` and a `type`) and a `return` type; of a design problem: no class of its own, no constructor parameters, no methods
  | 'type' // a type of a parameter or of the return this module does not know — the argument a method that returns nothing changes is read as the return —; of a design problem, of its constructor or of any of its methods
  | 'none' // no test case at all
  | 'count' // a count of test cases that is not a multiple of the parameters; of a design problem: no pairs of a list of calls and one of as many argument lists, or a call with not one value per parameter
  | 'literal' // an argument or an output that is no literal (P1-11a)
  | 'mismatch' // an argument or an output whose value is not what its type says; of a design problem: a call that names another class, a method `metaData` does not list, or an output where nothing is returned
  | 'outputs'; // not one `Output:` line per example; of a design problem: not one line `Output` per example, nor one output in it per call

/** A problem whose examples cannot be run, and why. */
type Refused = { readonly kind: 'refused'; readonly reason: Refusal; readonly detail?: string };

/**
 * The examples of a design problem as the runner takes them (BACKLOG P2-88a) — the class its calls make, and per example its calls in order, the first making the instance —, or the
 * reason they cannot be run, by the reasons of any problem's.
 */
export type DesignCases =
  | { readonly kind: 'design'; readonly className: string; readonly examples: readonly (readonly DesignCall[])[] }
  | Refused;

/**
 * Of a method that returns a number and changes a list in place, of which that number of first elements is what LeetCode compares (`"output": {"paramindex": 0, "size": "ret"}`, BACKLOG P2-194):
 * whether its judge sorts those elements before it compares them — the description's own judge calls `sort` on the argument (`sort(nums, 0, k);`, Remove Element) —, as LeetCode does.
 */
export interface Sized {
  readonly sorted: boolean;
}

/**
 * The examples of a problem as the runner takes them: a method's (`cases`), a design problem's (`design`, P2-88b), or why they cannot be run. Of a method that returns nothing and changes an
 * argument in place, `changed` is that argument's name: the runner calls the method and compares the argument with the output after the call (P2-182). Of a method that returns how many of
 * an argument's first elements count, `changed` is that argument's and `sized` is set: each `expected` is the list of the number and those elements (`[2, [1, 2]]`), and the runner compares
 * what the method returned and as many first elements of the argument after the call (P2-194).
 */
export type ExampleCases =
  | { readonly kind: 'cases'; readonly method: string; readonly returns: Returned; readonly examples: readonly ExampleCase[]; readonly changed?: string; readonly sized?: Sized }
  | DesignCases;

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

/**
 * The output of each example of a design problem's description (P2-88): it states no `Output:` line — what each call returned stands on the line under a line `Output` alone
 * (`live-examples-lru-cache.json`) —, in the order of the text, an empty string where no line follows.
 */
export function designOutputs(text: string): string[] {
  const lines = text.split('\n').map(line => line.trim());
  return lines.flatMap((line, index) => /^output$/i.test(line) ? [lines[index + 1] ?? ''] : []);
}

/** A parameter of `metaData` as read: its name and its type as written. */
interface Parameter {
  name: string;
  type: string;
}

/** A method of `metaData` as read: its name, its parameters and the type of its return. */
interface Method {
  name: string;
  params: Parameter[];
  returns: string;
}

/** What `metaData` says of a design problem: the class LeetCode's calls make, what its constructor takes, and its methods. */
interface DesignMeta {
  className: string;
  constructor: Parameter[];
  methods: Method[];
}

/** What a call names — of a plain problem the method; of a design problem the class, whose call makes the instance, or one of its methods —, as its arguments are built and its return compared. */
interface Callee {
  readonly name: string;
  readonly params: readonly Parameter[];
  readonly types: readonly ParameterType[];
  /** `undefined` for a call whose return is compared with nothing */
  readonly returned: ParameterType | undefined;
}

/** A type of a parameter or of the return that is not known, as `metaData` wrote it. */
interface UnknownType {
  readonly unknown: string;
}

/** The object `metaData` is the text of, or `undefined` when it is no JSON object. */
function metaDataObject(text: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The fields of an object by their names in lower case — LeetCode writes `classname`, the backlog `className` —, on no prototype: an absent field reads as `undefined`, not as `Object`'s own
 * (`constructor`). None of a value that is no object.
 */
const lowered = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? Object.setPrototypeOf(Object.fromEntries(Object.entries(value).map(([key, field]) => [key.toLowerCase(), field])), null) : {};

/**
 * A design problem's `metaData`: a class LeetCode's calls make (`classname`) — spelled `className` and `systemDesign` in the backlog, `classname` and `systemdesign` in LeetCode's answer
 * (`live-examples-lru-cache.json`): either is one.
 */
function isDesign(fields: Record<string, unknown>): boolean {
  const { classname, systemdesign } = lowered(fields);
  return classname !== undefined || systemdesign === true;
}

/** The parameters of a method of `metaData`, or `undefined` unless each is an object with a name Python takes and a type, no name twice. */
function readParams(value: unknown): Parameter[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const read = value.map((param: unknown) => (typeof param === 'object' && param !== null ? param as Record<string, unknown> : {}));
  const names = read.map(param => param.name);
  return read.every(param => isName(param.name) && typeof param.type === 'string') && new Set(names).size === names.length ? read as unknown as Parameter[] : undefined;
}

/** What an object of `metaData` says of a method — of a plain problem the root, of a design problem one of its `methods` —, or `undefined` unless it has a name Python takes, its parameters and a return type. */
function readMethod(object: unknown): Method | undefined {
  if (typeof object !== 'object' || object === null) {
    return undefined;
  }
  const { name, params, return: returned } = object as Record<string, unknown>;
  const type = typeof returned === 'object' && returned !== null ? (returned as Record<string, unknown>).type : undefined;
  const read = readParams(params);
  return isName(name) && read !== undefined && typeof type === 'string' ? { name, params: read, returns: type } : undefined;
}

/**
 * What `metaData` says of the method, `'design'` for a design problem's (P2-88), or `undefined` when it is no JSON object with a name, its parameters — at least one — and a return type. Of a
 * method that returns nothing (`void`), `outputParameter` is the parameter its output is read from, when `output` names one (`outputParameter`); else `undefined`. Of a method that returns
 * something, `sizedParameter` is the parameter whose first elements, as many as the method returns, are compared beside the return, when `output` names one with a `size` of `ret`, as captured
 * (`live-examples-remove-element.json`; BACKLOG P2-194); else `undefined`, and the return alone is compared.
 */
function readMetaData(text: string): (Method & { readonly outputParameter: number | undefined; readonly sizedParameter: number | undefined }) | 'design' | undefined {
  const fields = metaDataObject(text);
  if (fields === undefined) {
    return undefined;
  }
  if (isDesign(fields)) {
    return 'design';
  }
  const method = readMethod(fields);
  if (method === undefined || method.params.length === 0) {
    return undefined;
  }
  const sized = typeof fields.output === 'object' && fields.output !== null && (fields.output as Record<string, unknown>).size === 'ret';
  return {
    ...method,
    outputParameter: method.returns === 'void' ? outputParameter(fields.output, method.params.length) : undefined,
    sizedParameter: method.returns !== 'void' && sized ? outputParameter(fields.output, method.params.length) : undefined,
  };
}

/**
 * The parameter whose value after the call is what an example's output states, as `metaData` names it for a method that returns nothing — `output`, an object whose `paramindex` is the
 * parameter's index, as captured (`"return": {"type": "void"}, "output": {"paramindex": 0}` in `live-examples-rotate-array.json`; BACKLOG P2-182) —, or `undefined` when it names none: no
 * `output`, or an index that is no whole number of a parameter.
 */
function outputParameter(output: unknown, count: number): number | undefined {
  const index = typeof output === 'object' && output !== null ? (output as Record<string, unknown>).paramindex : undefined;
  return typeof index === 'number' && Number.isInteger(index) && index >= 0 && index < count ? index : undefined;
}

/**
 * What `metaData` says of a design problem, or `undefined` when it is not one the runner reads: a class Python takes by name; the parameters of its constructor, as a method's are read; its
 * methods, each as a plain problem's method — no two named alike, nor as the class: a call finds what it names by it.
 */
function readDesign(text: string): DesignMeta | undefined {
  const parsed = metaDataObject(text);
  if (parsed === undefined) {
    return undefined;
  }
  const fields = lowered(parsed);
  const built = readParams(lowered(fields.constructor).params);
  const read = Array.isArray(fields.methods) ? fields.methods.map((method: unknown) => readMethod(method)) : undefined;
  if (built === undefined || read === undefined || !read.every((method): method is Method => method !== undefined) || new Set([fields.classname, ...read.map(method => method.name)]).size !== read.length + 1) {
    return undefined;
  }
  return isName(fields.classname) ? { className: fields.classname, constructor: built, methods: read } : undefined;
}

/**
 * What a call of `name` takes and returns as the runner knows the types of, or the type not known: of a parameter, or of the return — a list of nodes among those, which no helper
 * turns back. Without `returns`: a call whose return is compared with nothing.
 */
function signature(name: string, params: readonly Parameter[], returns: string): Callee & { readonly returned: ParameterType } | UnknownType;
function signature(name: string, params: readonly Parameter[], returns: string | undefined): Callee | UnknownType;
function signature(name: string, params: readonly Parameter[], returns: string | undefined): Callee | UnknownType {
  const types = params.map(param => parameterType(param.type));
  const unknown = params.find((_param, index) => types[index] === undefined);
  if (unknown !== undefined) {
    return { unknown: unknown.type };
  }
  const callee = { name, params, types: types as ParameterType[] };
  if (returns === undefined) {
    return { ...callee, returned: undefined };
  }
  const returned = parameterType(returns);
  return returned === undefined || returned.kind === 'list' ? { unknown: returns } : { ...callee, returned };
}

/**
 * Each example of `source` as the runner takes it, in order — of a design problem its calls (`designCases`, P2-88b) —, or the reason it cannot be run — the first
 * that holds of: a `metaData` that is no JSON object with a `name`, its `params` and a `return` type; a type of a parameter or of the return that is not known (`signature`; a
 * return that is a list of nodes among them, and a `void` return for which `output` names no parameter); no test case; a count of test cases that is not a multiple of the parameters; an argument that is
 * no literal; one that is not of its type; not one output per example; an output that is no literal, or not of the return type. Each line of the test cases is one argument — the
 * arguments of an example one after another, in the order of the parameters —, a blank line none.
 *
 * A method that returns nothing (`void`) changes an argument in place, the parameter its `output` names (`readMetaData`): as the runner is concerned, the method returns that argument's type — its
 * value after the call is what the output states —, and `changed` is the argument's name (P2-182). With no such parameter, the `void` return is a type not known.
 */
export function exampleCases(source: ExamplesSource): ExampleCases {
  const meta = readMetaData(source.metaData);
  if (meta === 'design') {
    return designCases(source);
  }
  if (meta === undefined) {
    return { kind: 'refused', reason: 'metaData' };
  }
  const typed = signature(meta.name, meta.params, meta.outputParameter === undefined ? meta.returns : meta.params[meta.outputParameter].type);
  if ('unknown' in typed) {
    return { kind: 'refused', reason: 'type', detail: typed.unknown };
  }
  const { types, returned: returnType } = typed;
  // Of a method that returns how many of an argument's first elements count (P2-194): a number, and a list of values; any other is a type not known here
  const sizedType = meta.sizedParameter === undefined ? undefined : types[meta.sizedParameter];
  if (sizedType !== undefined && (returnType.kind !== 'value' || returnType.of !== 'number')) {
    return { kind: 'refused', reason: 'type', detail: meta.returns };
  }
  if (sizedType !== undefined && (sizedType.kind !== 'value' || sizedType.of !== 'list')) {
    return { kind: 'refused', reason: 'type', detail: meta.params[meta.sizedParameter as number].type };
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
      const written = expression(types[index], literal);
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
    if (meta.sizedParameter !== undefined) {
      const stated = sizedOutput(output, meta.params[meta.sizedParameter].name, itemType(meta.params[meta.sizedParameter].type));
      if (typeof stated !== 'string') {
        return stated;
      }
      expected.push(stated);
      continue;
    }
    const literal = parseLiteral(unquoted(output));
    if (literal === undefined) {
      return { kind: 'refused', reason: 'literal', detail: output };
    }
    // Of the compared type as an argument would be: what the method returns — or the argument it changes, when it returns nothing — is turned back into LeetCode's list, and compared with this
    if (expression(returnType, literal) === undefined) {
      return { kind: 'refused', reason: 'mismatch', detail: `Output: ${output}` };
    }
    expected.push(pythonLiteral(literal));
  }
  const returns: Returned = returnType.kind === 'node' ? returnType.helper : 'value';
  return {
    kind: 'cases',
    method: meta.name,
    returns,
    examples: examples.map((args, index) => ({ arguments: args, expected: expected[index] })),
    ...(meta.outputParameter === undefined ? {} : { changed: meta.params[meta.outputParameter].name }),
    ...(meta.sizedParameter === undefined ? {} : {
      changed: meta.params[meta.sizedParameter].name,
      sized: { sorted: sortsBeforeComparing(source.description, meta.params[meta.sizedParameter].name) },
    }),
  };
}

/**
 * An item of a list that LeetCode states as `_`, "whatever stands here" (`nums = [1,2,_]`): it stands for none of the elements compared, and is read as nothing. A string is matched first, as
 * a whole, so that a `_` inside one (`"a,_,b"`) is left as it is.
 */
const ANY_ITEM = /"(?:[^"\\]|\\.)*"|(?<=[[,]\s*)_(?=\s*[,\]])/g;

/**
 * The output of a method that returns how many of an argument's first elements count (P2-194), as LeetCode states it: the number, then the argument by its name and its value after the call
 * (`2, nums = [1,2,_]`), the elements past that number written `_`. Resolved with the list of the number and of as many first elements, as Python writes it (`[2, [1, 2]]`) — what stands past them
 * is not read, as LeetCode compares nothing there —, or refused: by `literal` when the number or the list is no literal; by `mismatch` when the line is not of that shape or names another
 * argument, when the number is not a whole number of at most the list's length, or when a `_` or a value not of the argument's items' type stands among the elements compared.
 */
function sizedOutput(output: string, name: string, item: ParameterType | undefined): string | Refused {
  const shape = /^(.*?),\s*([A-Za-z_]\w*)\s*=\s*(.*)$/s.exec(unquoted(output));
  if (shape === null || shape[2] !== name) {
    return { kind: 'refused', reason: 'mismatch', detail: `Output: ${output}` };
  }
  const count = parseLiteral(shape[1]);
  const list = parseLiteral(shape[3].replace(ANY_ITEM, item => (item === '_' ? 'null' : item)));
  if (count === undefined || list === undefined) {
    return { kind: 'refused', reason: 'literal', detail: output };
  }
  const size = count.kind === 'number' && /^\d+$/.test(count.text) ? Number(count.text) : undefined;
  if (size === undefined || list.kind !== 'list' || size > list.items.length || list.items.slice(0, size).some(value => value.kind === 'null' || (item !== undefined && expression(item, value) === undefined))) {
    return { kind: 'refused', reason: 'mismatch', detail: `Output: ${output}` };
  }
  return pythonLiteral({ kind: 'list', items: [count, { kind: 'list', items: list.items.slice(0, size) }] });
}

/** The type of an item of a list as `metaData` writes it (`integer[]`, `list<string>`), or `undefined` when it is no list of a type known. */
function itemType(written: string): ParameterType | undefined {
  const name = written.trim().toLowerCase();
  const inner = name.endsWith('[]') ? name.slice(0, -2) : /^list\s*<(.*)>$/.exec(name)?.[1];
  return inner === undefined ? undefined : parameterType(inner);
}

/**
 * Whether LeetCode sorts the elements it compares of the argument `name` before it compares them (P2-194): its judge, which the description states as code, calls `sort` on that argument —
 * a line `sort(nums, 0, k); // Sort the first k elements of nums` in Remove Element's (`live-examples-remove-element.json`), none in Remove Duplicates from Sorted Array's.
 */
function sortsBeforeComparing(description: string, name: string): boolean {
  // `name` is a name Python takes (`isName`): no character of it means anything to a pattern
  const call = new RegExp(`^sort\\(\\s*${name}\\s*,`);
  return description.split('\n').some(line => call.test(line.trim()));
}

/**
 * Each example of a design problem — one whose `metaData` `readMetaData` knows for a design problem's — as the runner takes it: its calls in order, the first making the instance. Or the
 * reason it cannot be run; the first that holds of: a `metaData` that names no class Python takes, that has no `constructor` or no list of `methods`, or that names two of its calls alike
 * (`readDesign`); a type of a parameter or of a return, of the constructor or of any method, that is not known (`signature`; `void` is one that returns nothing); no test case; a line alone;
 * test cases that are no literal, or no list of the calls and one of as many argument lists; no output for an example, or one too many (`designOutputs`); an output that is no literal, or
 * not one per call; a call that names another class than `metaData` or a method it does not list; one with not a value per parameter; an argument not of its type; an output stated where
 * nothing is returned, or not of the method's return type. Each example is two lines of the test cases, a list of the calls and one of their arguments, as captured
 * (`live-examples-lru-cache.json`).
 */
export function designCases(source: ExamplesSource): DesignCases {
  const meta = readDesign(source.metaData);
  if (meta === undefined) {
    return { kind: 'refused', reason: 'metaData' };
  }
  // The class first, as the call that makes the instance: what the constructor takes, and a return nothing is compared with — so the return of a method LeetCode says returns nothing (`void`)
  const callees: Callee[] = [];
  for (const [name, params, returns] of [[meta.className, meta.constructor, undefined], ...meta.methods.map(method => [method.name, method.params, method.returns])] as [string, Parameter[], string | undefined][]) {
    const typed = signature(name, params, returns === 'void' ? undefined : returns);
    if ('unknown' in typed) {
      return { kind: 'refused', reason: 'type', detail: typed.unknown };
    }
    callees.push(typed);
  }
  const lines = source.testcases.flatMap(testcase => testcase.split('\n')).filter(line => line.trim() !== '');
  if (lines.length === 0) {
    return { kind: 'refused', reason: 'none' };
  }
  if (lines.length % 2 !== 0) {
    return { kind: 'refused', reason: 'count' };
  }
  const outputs = designOutputs(source.description);
  const examples: DesignCall[][] = [];
  for (let at = 0; at < lines.length; at += 2) {
    // Each example: a line of the calls, then one of their arguments, as many
    const calls = parseLiteral(lines[at]);
    const args = parseLiteral(lines[at + 1]);
    if (calls === undefined || args === undefined) {
      return { kind: 'refused', reason: 'literal', detail: calls === undefined ? lines[at] : lines[at + 1] };
    }
    if (calls.kind !== 'list' || args.kind !== 'list' || calls.items.length !== args.items.length) {
      return { kind: 'refused', reason: 'count' };
    }
    const stated = outputs[at / 2];
    const output = stated === undefined ? undefined : parseLiteral(unquoted(stated));
    if (stated !== undefined && output === undefined) {
      return { kind: 'refused', reason: 'literal', detail: stated };
    }
    if (output?.kind !== 'list' || output.items.length !== calls.items.length) {
      return { kind: 'refused', reason: 'outputs' };
    }
    const example: DesignCall[] = [];
    for (const [index, call] of calls.items.entries()) {
      // Call 1 names the class and makes the instance; each next one a method of `metaData`
      const callee = index === 0 ? callees[0] : callees.find(callee => call.kind === 'string' && callee.name === call.value);
      const values = args.items[index];
      if (call.kind !== 'string' || callee === undefined || callee.name !== call.value || values.kind !== 'list') {
        return { kind: 'refused', reason: 'mismatch', detail: `call ${index + 1}: ${pythonLiteral(call)}` };
      }
      if (values.items.length !== callee.params.length) {
        return { kind: 'refused', reason: 'count' };
      }
      const built: { name: string; expression: string }[] = [];
      for (const [position, param] of callee.params.entries()) {
        const written = expression(callee.types[position], values.items[position]);
        if (written === undefined) {
          return { kind: 'refused', reason: 'mismatch', detail: `call ${index + 1} (${callee.name}): ${param.name} = ${pythonLiteral(values.items[position])}` };
        }
        built.push({ name: param.name, expression: written });
      }
      // What the call of the class brings back, and what a method LeetCode says returns nothing, is compared with nothing: the output stated is `null`
      const expected = output.items[index];
      if (callee.returned === undefined ? expected.kind !== 'null' : expression(callee.returned, expected) === undefined) {
        return { kind: 'refused', reason: 'mismatch', detail: `call ${index + 1} (${callee.name}): ${pythonLiteral(expected)}` };
      }
      example.push({
        method: callee.name,
        arguments: built,
        returns: callee.returned?.kind === 'node' ? callee.returned.helper : callee.returned === undefined ? undefined : 'value',
        expected: callee.returned === undefined ? 'None' : pythonLiteral(expected),
      });
    }
    examples.push(example);
  }
  if (outputs.length !== examples.length) {
    return { kind: 'refused', reason: 'outputs' };
  }
  return { kind: 'design', className: meta.className, examples };
}
