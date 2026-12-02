import { existsSync, readdirSync, readFileSync } from 'fs';
import { dirname, relative, resolve, sep } from 'path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// BACKLOG P2-152. Since P2-1 VS Code runs the bundle, `out/extension.js`, which holds its own copy of every module, while the
// extension suite imports tsc's per-module files from `out/`. State a module keeps in a top-level `let` that `activate` (or a
// command it registers) sets lives in the bundle's copy: read through that module's own `out/*.js`, it is another copy's —
// `favouritesStore()` from `out/pickProblem.js` answered `undefined`. The suite reads such state through `src/extension.ts`,
// whose `out/extension.js` is the bundle. So this spec reads every source as TypeScript and fails on a suite import of an
// exported function that reaches a module's top-level `let`, from any module but `extension` — by naming it, or by
// naming a function that does, in its own module or in one it imports from (BACKLOG P2-321: `registerFetchProblem` reads
// `favouritesStore()`). Counted as a `let` is (BACKLOG P2-321b): a `var`, a `let` bound by a pattern, a top-level `const` something
// is written through, and an exported top-level `let` or `var`, under its own name.

const root = resolve(__dirname, '../../..');
const src = resolve(root, 'src');

/**
 * The functions — a class may be among them — that reach such state and are not to be counted as accessors of activation state, each by
 * the name it is declared as in its module, with why: the suite works with that state through its own copy alone. What reaches a
 * `let` by naming a function of this table is an accessor unless it is named here too — a getter of `keptFolder` added later is
 * counted at once. A name here that its module no longer declares, that would not be counted but for this table, or that no file
 * of the suite takes any more under a name it is exported as, fails the spec, so the table cannot outlive its function, its
 * reason or its use (P2-321b).
 */
const NOT_ACTIVATION_STATE: Record<string, Record<string, string>> = {
  'src/debugExamples.ts': {
    debugExamples: 'reads and sets `keptFolder`, the folder of the last session it started: the suite starts its sessions by calling '
      + '`debugExamples()` of its own copy, and removes their folders by `removeDebugFolder()` and `removeDebugFolderNow()` of that copy '
      + '— never one the registered command kept',
    debugExamplesCommand: 'calls `debugExamples`: the sessions it starts are the suite\'s own, as `debugExamples` says',
    removeDebugFolder: 'reads `keptFolder` of its own copy: the folder of a session the suite started by `debugExamples()` of it',
    removeDebugFolderNow: 'reads `keptFolder` of its own copy: the same, at once, as a spec of the suite stands in for a deactivation',
  },
  'src/runExamples.ts': {
    runExamples: 'reaches `outputOfVSCode` through `outputChannel()` alone, and asks for it only once a run of Python is over: every '
      + 'call of the suite that gets there hands it an Output channel of its own (`deps.output`), so the copy never makes one',
    runExamplesCommand: 'calls `runExamples`, which the suite gives an Output channel wherever it could make one',
  },
};

/** The sources of the extension: every TypeScript file under `src/` outside `src/test/`, by its path from the root. */
function modules(): string[] {
  return readdirSync(src, { recursive: true, encoding: 'utf8' })
    .map((entry) => entry.split(sep).join('/'))
    .filter((entry) => entry.endsWith('.ts') && !entry.startsWith('test/'))
    .map((entry) => `src/${entry}`);
}

function parse(file: string, text = readFileSync(resolve(root, file), 'utf8')): ts.SourceFile {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
}

/** The sources of the extension, parsed. */
function tree(): Map<string, ts.SourceFile> {
  return new Map(modules().map((file) => [file, parse(file)] as const));
}

/**
 * Whether a declaration list declares state as this spec counts a top-level `let`: a `let`, or a `var` — a `var`'s list carries
 * none of `Const`, `Using` and `AwaitUsing`, and `ts.NodeFlags.Var` is not in the public API (TS2339).
 */
const declaresLetOrVar = (list: ts.VariableDeclarationList): boolean => (list.flags & (ts.NodeFlags.Const | ts.NodeFlags.Using | ts.NodeFlags.AwaitUsing)) === 0;

/** The names a binding declares: an identifier's own, and each one an object or array pattern binds, nesting included. */
function bindingNames(name: ts.BindingName): string[] {
  if (ts.isIdentifier(name)) {
    return [name.text];
  }
  return name.elements.flatMap((element) => (ts.isBindingElement(element) ? bindingNames(element.name) : []));
}

/**
 * What a top-level variable declaration holds (BACKLOG P2-321b): a `let`'s or a `var`'s declaration, each name it binds — its own
 * names are in its text, and exported it is the state itself —; a `const`'s initializer.
 */
const valueOf = (declaration: ts.VariableDeclaration, list: ts.VariableDeclarationList): ts.Node | undefined => (declaresLetOrVar(list) ? declaration : declaration.initializer);

/**
 * Whether something is written through `name`, an identifier of a top-level `const`: an assignment to a property or an element
 * of it — `kept.folder = folder`, `kept[0] += 1` —, `++` or `--` of one, or a `delete` of one. Not seen, and not counted — by a
 * human's decision, the gaps standing (BACKLOG P2-382): a call that changes what it holds (`kept.set(k, v)`, `list.push(v)`,
 * `Object.assign(kept, v)`), a destructuring assignment's target (`[kept.a] = xs`), a `for` head's (`for (kept.a of xs)`), and a
 * write through a name the `const` is handed to — a parameter's. A write at the module's top level counts, run alike in every copy.
 */
function writtenThrough(name: ts.Identifier): boolean {
  let value: ts.Node = name;
  let parent: ts.Node = value.parent;
  while ((ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) && parent.expression === value) {
    value = parent;
    parent = value.parent;
  }
  return (ts.isBinaryExpression(parent) && parent.left === value
      && parent.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment)
    || ((ts.isPrefixUnaryExpression(parent) || ts.isPostfixUnaryExpression(parent)) && parent.operand === value
      && (parent.operator === ts.SyntaxKind.PlusPlusToken || parent.operator === ts.SyntaxKind.MinusMinusToken))
    || ts.isDeleteExpression(parent);
}

/** The top-level `const`s of `source` that something is written through: state of the module's copy, which every function naming one reaches. */
function writtenConsts(source: ts.SourceFile): string[] {
  const consts = new Set(source.statements
    .filter(ts.isVariableStatement)
    .filter((statement) => (statement.declarationList.flags & ts.NodeFlags.Const) !== 0)
    .flatMap((statement) => statement.declarationList.declarations)
    .flatMap((declaration) => bindingNames(declaration.name)));
  const written = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && consts.has(node.text) && writtenThrough(node)) {
      written.add(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...written];
}

/** The names of a source's top-level state: its `let`s and `var`s, a binding of a pattern among them, and a top-level `const` something is written through. */
function topLevelState(source: ts.SourceFile): string[] {
  const state = source.statements
    .filter(ts.isVariableStatement)
    .filter((statement) => declaresLetOrVar(statement.declarationList))
    .flatMap((statement) => statement.declarationList.declarations)
    .flatMap((declaration) => bindingNames(declaration.name));
  return [...state, ...writtenConsts(source)];
}

/**
 * The top-level declarations of `source` that hold code, by the name they are declared as: functions, classes, and what a variable
 * declaration holds (`valueOf`), under each name it binds.
 */
function declarationsOf(source: ts.SourceFile): Map<string, ts.Node> {
  const declared = new Map<string, ts.Node>();
  for (const statement of source.statements) {
    if (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) {
      if (statement.name !== undefined) {
        declared.set(statement.name.text, statement);
      }
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        const value = valueOf(declaration, statement.declarationList);
        if (value !== undefined) {
          for (const name of bindingNames(declaration.name)) {
            declared.set(name, value);
          }
        }
      }
    }
  }
  return declared;
}

/** The module of `sources` a relative specifier of `file` names — `.js` read as `.ts`, a folder as its `index.ts` —; else `undefined`. */
function moduleOf(sources: Map<string, ts.SourceFile>, file: string, specifier: string): string | undefined {
  const path = relative(root, resolve(dirname(resolve(root, file)), specifier.replace(/\.js$/, ''))).split(sep).join('/');
  return sources.has(`${path}.ts`) ? `${path}.ts` : sources.has(`${path}/index.ts`) ? `${path}/index.ts` : undefined;
}

/** What a module's `exports` holds for a name it is exported as. */
interface Export { node?: ts.Node; binding?: string }

/** A name as the reading follows it across modules: the module it comes from and the name it is exported as there. */
const keyOf = (file: string, name: string): string => `${file}#${name}`;

/**
 * What `source` (the module `file` of `sources`) exports, by the name it is exported as: a value written in place — a function, a
 * class, what a variable declaration holds, an anonymous `export default` —, a declaration it names (`export { a as b }`,
 * `export default a`), or a binding of another module it re-exports (`export { a as b } from './m'`, an import of its own under
 * `export { a }`; `export * from './m'`, each name of that module's — its default aside, as a star does not relay it — as the binding
 * `* name`, save what this module exports by name; `export * as ns from './m'`, the whole of that module as the binding `ns`). What is
 * exported as a type alone is left out. `stars` holds the modules being read through an `export *`: a cycle adds nothing going back,
 * and ends. A name two stars of a module relay is the first star's, where ES exports it from neither.
 */
function exportsOf(sources: Map<string, ts.SourceFile>, file: string, source: ts.SourceFile, stars: Set<string> = new Set()): Map<string, Export> {
  const declared = declarationsOf(source);
  const exported = new Map<string, Export>();
  const modifiersOf = (node: ts.Node): readonly ts.ModifierLike[] => (ts.canHaveModifiers(node) ? ts.getModifiers(node) ?? [] : []);
  for (const statement of source.statements) {
    const modifiers = modifiersOf(statement);
    if (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) {
      if (modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) {
        const isDefault = modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword);
        exported.set(isDefault ? 'default' : statement.name?.text ?? 'default', { node: statement });
      }
    } else if (ts.isVariableStatement(statement) && modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) {
      for (const declaration of statement.declarationList.declarations) {
        const value = valueOf(declaration, statement.declarationList);
        if (value !== undefined) {
          for (const name of bindingNames(declaration.name)) {
            exported.set(name, { node: value });
          }
        }
      }
    }
  }
  for (const statement of source.statements) {
    const from = ts.isExportDeclaration(statement) && statement.moduleSpecifier !== undefined && ts.isStringLiteral(statement.moduleSpecifier)
      ? moduleOf(sources, file, statement.moduleSpecifier.text)
      : undefined;
    if (ts.isExportDeclaration(statement) && !statement.isTypeOnly && statement.exportClause !== undefined && ts.isNamedExports(statement.exportClause)) {
      for (const element of statement.exportClause.elements) {
        if (!element.isTypeOnly) {
          const local = (element.propertyName ?? element.name).text;
          // From another module the name is no binding of this module's text, which may import the same name from elsewhere
          exported.set(element.name.text, from === undefined
            ? (declared.has(local) ? { node: declared.get(local) } : { binding: local })
            : { binding: `from ${local}` });
        }
      }
    } else if (ts.isExportDeclaration(statement) && !statement.isTypeOnly && from !== undefined && statement.exportClause === undefined && !stars.has(from)) {
      stars.add(from);
      for (const name of [...exportsOf(sources, from, sources.get(from) as ts.SourceFile, stars).keys()].filter((name) => name !== 'default')) {
        if (!exported.has(name)) {
          exported.set(name, { binding: `* ${name}` });
        }
      }
    } else if (ts.isExportDeclaration(statement) && !statement.isTypeOnly && statement.exportClause !== undefined && ts.isNamespaceExport(statement.exportClause)) {
      exported.set(statement.exportClause.name.text, { binding: statement.exportClause.name.text });
    } else if (ts.isExportAssignment(statement)) {
      exported.set('default', { node: ts.isIdentifier(statement.expression) ? declared.get(statement.expression.text) : statement.expression });
    }
  }
  return exported;
}

/** What the reading needs of one module: its state, its declarations, what each candidate names, its import bindings and its exports. */
interface Module {
  /** The names of its top-level state (`topLevelState`). */
  state: Set<string>;
  declared: Map<string, ts.Node>;
  /** Each candidate with the names of its own module its text names, and the keys of what it takes of other modules. */
  candidates: Map<ts.Node, { names: Set<string>; keys: string[] }>;
  /**
   * The local names of what it takes of other modules, each with its key: a named import (`import { a as b }`), a default import, and
   * under `from a` an `export { a as b } from` — no binding of the module's text —; `* a`, a name an `export * from` relays, with
   * its key there; `ns` of an `export * as ns from`, with the key of the whole module (`m#*`).
   */
  bindings: Map<string, string>;
  exports: Map<string, Export>;
}

function readModule(sources: Map<string, ts.SourceFile>, file: string): Module {
  const source = sources.get(file) as ts.SourceFile;
  const declared = declarationsOf(source);
  const bindings = new Map<string, string>();
  const namespaces = new Map<string, string>();
  const from = (specifier: ts.Expression | undefined): string | undefined => (specifier !== undefined && ts.isStringLiteral(specifier)
    ? moduleOf(sources, file, specifier.text)
    : undefined);
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) && statement.importClause !== undefined && !statement.importClause.isTypeOnly) {
      const module = from(statement.moduleSpecifier);
      const named = statement.importClause.namedBindings;
      if (module !== undefined && named !== undefined && ts.isNamespaceImport(named)) {
        namespaces.set(named.name.text, module);
      }
      if (module !== undefined && statement.importClause.name !== undefined) {
        bindings.set(statement.importClause.name.text, keyOf(module, 'default'));
      }
      if (module !== undefined && named !== undefined && ts.isNamedImports(named)) {
        for (const element of named.elements) {
          if (!element.isTypeOnly) {
            bindings.set(element.name.text, keyOf(module, (element.propertyName ?? element.name).text));
          }
        }
      }
    } else if (ts.isExportDeclaration(statement) && !statement.isTypeOnly) {
      const module = from(statement.moduleSpecifier);
      const clause = statement.exportClause;
      if (module !== undefined && clause !== undefined && ts.isNamedExports(clause)) {
        for (const element of clause.elements) {
          if (!element.isTypeOnly) {
            bindings.set(`from ${(element.propertyName ?? element.name).text}`, keyOf(module, (element.propertyName ?? element.name).text));
          }
        }
      } else if (module !== undefined && clause === undefined) {
        // `export * from`: what that module exports is this module's binding `* name` (exportsOf), reached as that name is there
        for (const name of exportsOf(sources, module, sources.get(module) as ts.SourceFile).keys()) {
          bindings.set(`* ${name}`, keyOf(module, name));
        }
      } else if (clause !== undefined && ts.isNamespaceExport(clause) && module !== undefined) {
        // `export * as ns from`: the whole of that module under a local name — named, as the object of a property access too, it
        // reaches what that module's exports reach
        bindings.set(clause.name.text, keyOf(module, '*'));
      }
    } else if (ts.isImportEqualsDeclaration(statement) && !statement.isTypeOnly && ts.isExternalModuleReference(statement.moduleReference)) {
      const module = from(statement.moduleReference.expression);
      if (module !== undefined) {
        namespaces.set(statement.name.text, module);
      }
    }
  }
  const exports = exportsOf(sources, file, source);
  const candidates = new Map<ts.Node, { names: Set<string>; keys: string[] }>();
  for (const node of new Set([...declared.values(), ...[...exports.values()].flatMap((entry) => (entry.node === undefined ? [] : [entry.node]))])) {
    const names = new Set<string>();
    const keys: string[] = [];
    const visit = (child: ts.Node): void => {
      if (ts.isIdentifier(child)) {
        const parent = child.parent;
        // The name of a property access is no reference to a binding — `other.read` does not name `read` — unless the object is a
        // namespace import: `state.read` is what `state`'s module exports as `read`
        const property = ts.isPropertyAccessExpression(parent) && parent.name === child;
        if (property && ts.isIdentifier(parent.expression) && namespaces.has(parent.expression.text)) {
          keys.push(keyOf(namespaces.get(parent.expression.text) as string, child.text));
        } else if (!(property || (ts.isQualifiedName(parent) && parent.right === child) || (ts.isBindingElement(parent) && parent.propertyName === child))) {
          if (bindings.has(child.text)) {
            keys.push(bindings.get(child.text) as string);
          } else {
            names.add(child.text);
          }
        }
      }
      ts.forEachChild(child, visit);
    };
    visit(node);
    candidates.set(node, { names, keys });
  }
  return { state: new Set(topLevelState(source)), declared, candidates, bindings, exports };
}

/** The source a suite file's specifier names, by its path from the root, when it is one of the extension's; else `undefined`. */
function moduleNamed(suiteFile: string, specifier: string): string | undefined {
  if (!specifier.startsWith('.')) {
    return undefined;
  }
  const path = relative(root, resolve(dirname(resolve(root, suiteFile)), specifier.replace(/\.js$/, ''))).split(sep).join('/');
  const file = existsSync(resolve(root, `${path}.ts`)) ? `${path}.ts` : `${path}/index.ts`;
  return file.startsWith('src/') && !file.startsWith('src/test/') ? file : undefined;
}

/**
 * The reading: for every module of `sources`, its exported names that reach top-level state of the modules of `sources` — a `let`,
 * a `var`, a `const` something is written through, a `let` or a `var` exported under its own name — by naming it, by naming a
 * function of their module that does, or through a binding of a module whose export does —, each with the names of the state
 * reached, until nothing more is reached. A name is read wherever it stands in the value's
 * text, in a call or as a value handed on; what a parameter or a local of the same name shadows is not told apart. A function
 * declared in its module under a name `exempt` gives for that module is left out (NOT_ACTIVATION_STATE).
 */
function accessorsOf(sources: Map<string, ts.SourceFile>, exempt: Record<string, Record<string, string>> = {}): Map<string, Map<string, string[]>> {
  const read = new Map([...sources].map(([file]) => [file, readModule(sources, file)] as const));
  const ofNode = new Map<string, Map<ts.Node, Set<string>>>();
  const ofBinding = new Map<string, Map<string, Set<string>>>();
  const none = (): Set<string> => new Set<string>();
  const ofExport = (key: string): Set<string> => {
    const at = key.indexOf('#');
    const file = key.slice(0, at);
    const name = key.slice(at + 1);
    // The whole of a module, as `export * as ns from` names it: what each of its exports reaches
    if (name === '*') {
      return new Set([...(read.get(file)?.exports.keys() ?? [])].flatMap((exported) => [...ofExport(keyOf(file, exported))]));
    }
    const entry = read.get(file)?.exports.get(name);
    return entry?.node !== undefined ? ofNode.get(file)?.get(entry.node) ?? none()
      : entry?.binding !== undefined ? ofBinding.get(file)?.get(entry.binding) ?? none() : none();
  };
  // Every pass reads what the last one held; a set is kept only once it names something, and a pass that gains none ends the reading
  let changed = true;
  while (changed) {
    changed = false;
    for (const [file, module] of read) {
      const nodes = ofNode.get(file) ?? new Map<ts.Node, Set<string>>();
      const bound = ofBinding.get(file) ?? new Map<string, Set<string>>();
      ofNode.set(file, nodes);
      ofBinding.set(file, bound);
      function keep<K>(holder: Map<K, Set<string>>, key: K, reached: Set<string>): void {
        const grown = new Set([...holder.get(key) ?? [], ...reached]);
        if (grown.size !== (holder.get(key)?.size ?? 0)) {
          holder.set(key, grown);
          changed = true;
        }
      }
      for (const [binding, key] of module.bindings) {
        keep(bound, binding, ofExport(key));
      }
      for (const [node, refs] of module.candidates) {
        const reached = new Set([...refs.names].filter((name) => module.state.has(name)));
        for (const name of refs.names) {
          for (const variable of nodes.get(module.declared.get(name) as ts.Node) ?? []) {
            reached.add(variable);
          }
        }
        for (const key of refs.keys) {
          for (const variable of ofExport(key)) {
            reached.add(variable);
          }
        }
        keep(nodes, node, reached);
      }
    }
  }
  const accessors = new Map<string, Map<string, string[]>>();
  for (const [file, module] of read) {
    const exempted = new Set(Object.keys(exempt[file] ?? {}).flatMap((name) => (module.declared.has(name) ? [module.declared.get(name)] : [])));
    const ofModule = new Map<string, string[]>();
    for (const [name, entry] of module.exports) {
      const reached = entry.node !== undefined ? ofNode.get(file)?.get(entry.node) : entry.binding !== undefined ? ofBinding.get(file)?.get(entry.binding) : undefined;
      if (reached !== undefined && !(entry.node !== undefined && exempted.has(entry.node))) {
        ofModule.set(name, [...reached]);
      }
    }
    if (ofModule.size > 0) {
      accessors.set(file, ofModule);
    }
  }
  return accessors;
}

/** `sources` but `extension`, with its exported accessors of activation state: those `exempt` does not name. */
function activationAccessors(sources: Map<string, ts.SourceFile>, exempt: Record<string, Record<string, string>> = NOT_ACTIVATION_STATE): Map<string, Map<string, string[]>> {
  const accessors = accessorsOf(sources, exempt);
  accessors.delete('src/extension.ts');
  return accessors;
}

/** The sources of a reading on text of the spec's own: `src/probe.ts` from `text`, and one module more for each entry of `others`. */
function sourcesOf(text: string, others: Record<string, string> = {}): Map<string, ts.SourceFile> {
  return new Map([
    ['src/probe.ts', parse('src/probe.ts', text)],
    ...Object.entries(others).map(([name, source]): [string, ts.SourceFile] => [`src/${name}.ts`, parse(`src/${name}.ts`, source)]),
  ]);
}

/** The names the reading counts in `src/probe.ts`: its exports that reach top-level state, but for those `exempt` names. */
function namesIn(sources: Map<string, ts.SourceFile>, exempt: Record<string, Record<string, string>> = {}): string[] {
  return [...accessorsOf(sources, exempt).get('src/probe.ts')?.keys() ?? []];
}

/** What a suite file takes of a module of the extension: its `name` — by a named or a default import or re-export —, or the whole of it, by `how`. */
interface Taking { module: string; name?: string; how: string }

/** Whether the suite (`taken`) takes a function of `file` under a name it is exported as (`as`), or takes the whole of `file`. */
const takesName = (taken: readonly Taking[], file: string, as: readonly string[]): boolean =>
  taken.some((taking) => taking.module === file && (taking.name === undefined || as.includes(taking.name)));

/**
 * What `suiteFile` (its text `text`) takes of the extension's modules, `src/` outside `src/test/`: each import or re-export of a
 * name, by name or by default, each taking of the whole of a module (`import * as`, `export *`, `export * as`), and each
 * `require`, `import x = require` or `import()` of one, which the spec cannot read for names. What is imported as a
 * type alone brings in no copy, and is not listed.
 */
function takings(suiteFile: string, text: string): Taking[] {
  const source = parse(suiteFile, text);
  const taken: Taking[] = [];
  const module = (specifier: ts.Node | undefined): string | undefined => (specifier !== undefined && ts.isStringLiteral(specifier) ? moduleNamed(suiteFile, specifier.text) : undefined);
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && node.importClause !== undefined && !node.importClause.isTypeOnly) {
      const from = module(node.moduleSpecifier);
      const bindings = node.importClause.namedBindings;
      if (from !== undefined) {
        if (node.importClause.name !== undefined) {
          taken.push({ module: from, name: 'default', how: 'import' });
        }
        if (bindings !== undefined && ts.isNamespaceImport(bindings)) {
          taken.push({ module: from, how: 'import *' });
        } else if (bindings !== undefined) {
          bindings.elements.filter((element) => !element.isTypeOnly).forEach((element) => taken.push({ module: from, name: (element.propertyName ?? element.name).text, how: 'import' }));
        }
      }
    } else if (ts.isExportDeclaration(node) && !node.isTypeOnly) {
      const from = module(node.moduleSpecifier);
      if (from !== undefined) {
        if (node.exportClause === undefined) {
          taken.push({ module: from, how: 'export *' });
        } else if (ts.isNamespaceExport(node.exportClause)) {
          taken.push({ module: from, how: 'export * as' });
        } else {
          node.exportClause.elements.filter((element) => !element.isTypeOnly).forEach((element) => taken.push({ module: from, name: (element.propertyName ?? element.name).text, how: 'export' }));
        }
      }
    } else if (ts.isImportEqualsDeclaration(node) && !node.isTypeOnly && ts.isExternalModuleReference(node.moduleReference)) {
      const from = module(node.moduleReference.expression);
      if (from !== undefined) {
        taken.push({ module: from, how: 'import = require' });
      }
    } else if (ts.isCallExpression(node) && node.arguments.length > 0
      && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
      const from = module(node.arguments[0]);
      if (from !== undefined) {
        taken.push({ module: from, how: `${node.expression.getText(source)}()` });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return taken;
}

/**
 * The `takings` of a suite file that bring in a copy reaching activation state: each name that is an accessor of the module it
 * is taken from, and the whole of a module that has any.
 */
function wrongCopies(suiteFile: string, text: string, accessors: Map<string, Map<string, string[]>>): string[] {
  return takings(suiteFile, text).flatMap((taken): string[] => {
    const ofModule = accessors.get(taken.module);
    if (taken.name !== undefined) {
      return ofModule !== undefined && ofModule.has(taken.name)
        ? [`${suiteFile}: ${taken.name} from ${taken.module} (${ofModule.get(taken.name)?.join(', ')})`] : [];
    }
    return ofModule === undefined ? [] : [`${suiteFile}: ${taken.how} of ${taken.module}, which has ${[...ofModule.keys()].join(', ')}`];
  });
}

describe('the suite reads activation state through extension alone (BACKLOG P2-152)', () => {
  const sources = tree();
  const unexempted = activationAccessors(sources, {});
  const accessors = activationAccessors(sources);
  const exempted = Object.entries(NOT_ACTIVATION_STATE).flatMap(([file, functions]) => Object.keys(functions).map((name) => ({ file, name })));
  /** The names a function of a module is exported as: its declaration, matched to what the module exports. */
  const exportedAs = ({ file, name }: { file: string; name: string }): string[] => {
    const source = parse(file);
    const node = declarationsOf(source).get(name);
    return [...exportsOf(sources, file, source)].filter(([, entry]) => node !== undefined && entry.node === node).map(([exported]) => exported);
  };

  /** The spec files of the suite, by their path from the root. */
  const suite = readdirSync(resolve(src, 'test/suite'), { recursive: true, encoding: 'utf8' })
    .map((entry) => entry.split(sep).join('/'))
    .filter((entry) => entry.endsWith('.ts'))
    .map((entry) => `src/test/suite/${entry}`);

  // Not vacuous: the reading finds the accessors that are there today, each by the variable it reaches — through a call in
  // its module (`registerFetchProblem` names no variable itself) and across modules (`registerNewProblemFile` imports one)
  it('finds the accessors of activation state there are, each by the variable it reaches', () => {
    expect(accessors.get('src/pickProblem.ts')).toEqual(new Map([
      ['useFavourites', ['favouritesOfActivation']],
      ['favouritesStore', ['favouritesOfActivation']],
      ['registerFetchProblem', ['favouritesOfActivation']],
    ]));
    expect(accessors.get('src/newFile.ts')).toEqual(new Map([['registerNewProblemFile', ['favouritesOfActivation']]]));
    expect(accessors.get('src/runExamples.ts')).toEqual(new Map([['registerRunExamples', ['outputOfVSCode']]]));
    expect(accessors.get('src/debugExamples.ts')).toEqual(new Map([['registerDebugExamples', ['keptFolder']]]));
  });

  it('counts, but for the table, what reaches the state through a call', () => {
    expect([...(unexempted.get('src/runExamples.ts')?.keys() ?? [])]).toEqual(['runExamples', 'runExamplesCommand', 'registerRunExamples']);
    expect([...(unexempted.get('src/debugExamples.ts')?.keys() ?? [])])
      .toEqual(['removeDebugFolder', 'removeDebugFolderNow', 'debugExamples', 'debugExamplesCommand', 'registerDebugExamples']);
  });

  // The table cannot outlive its function, its reason or its use: a row stays only while the suite takes its name (P2-321b)
  it('names in NOT_ACTIVATION_STATE only functions their modules declare', () => {
    expect(exempted.length, 'the table is not empty').toBeGreaterThan(0);
    for (const [file, functions] of Object.entries(NOT_ACTIVATION_STATE)) {
      expect(modules(), `${file} is a module of the extension`).toContain(file);
      for (const name of Object.keys(functions)) {
        const declared = declarationsOf(parse(file)).get(name);
        expect(declared !== undefined && !ts.isVariableDeclaration(declared), `${file}: ${name} is declared, a function or a class and never a let or a var`).toBe(true);
      }
    }
  });

  it('names in NOT_ACTIVATION_STATE only functions that would be counted but for it', () => {
    for (const exempt of exempted) {
      const names = exportedAs(exempt);
      expect(names.length > 0 && names.some((name) => unexempted.get(exempt.file)?.has(name)), `${exempt.file}: ${exempt.name} reaches top-level state`).toBe(true);
    }
  });

  // What the reading counts of a top-level `const` written through (P2-321b), on text of the spec's own. Until P2-383 the tree held one —
  // two cursors of `src/text/examples.ts`, which the suite reached through `LeetCodeCrawler`, named for it in the table — and this spec
  // read the tree; no module keeps one now, the patterns that keep a cursor being made where they are read. A cursor set before a loop is
  // a property written through: counted in the module that writes it and in one that reaches it through a call, and exempted where the
  // table names the class
  it('counts a cursor set before a loop as a top-level const written through, in its module and from another through a call, and exempts it by the table', () => {
    const sources = sourcesOf("import { toText } from './text'; export class Crawler { text(html) { return toText(html); } }", {
      text: 'const TAGS = /<p>/g; export function toText(html) { TAGS.lastIndex = 1; return TAGS.exec(html)?.[0]; }',
    });
    expect(accessorsOf(sources).get('src/probe.ts')).toEqual(new Map([['Crawler', ['TAGS']]]));
    expect(accessorsOf(sources).get('src/text.ts')).toEqual(new Map([['toText', ['TAGS']]]));
    const exempt = { 'src/probe.ts': { Crawler: 'the suite reaches that state through its own copy alone' } };
    expect(accessorsOf(sources, exempt).has('src/probe.ts')).toBe(false);
    // The table exempts what it names: the function that writes the cursor is an accessor still
    expect(accessorsOf(sources, exempt).get('src/text.ts')).toEqual(new Map([['toText', ['TAGS']]]));
  });

  it('names in NOT_ACTIVATION_STATE only functions the suite imports', () => {
    const taken = suite.flatMap((file) => takings(file, readFileSync(resolve(root, file), 'utf8')));
    for (const exempt of exempted) {
      const as = exportedAs(exempt);
      expect(takesName(taken, exempt.file, as), `${exempt.file}: ${exempt.name} is taken by the suite, as one of ${as.join(', ')} or with its whole module`).toBe(true);
    }
  });

  // Under a name it is exported as (P2-321b): a function declared `debugExamples` and exported as `run` — no module of the tree
  // exports a function under another name than it is declared as, so this is read on text of the spec's own
  it.each([
    ["import { run } from '../../debugExamples';", true],
    ["import { run as debugExamples } from '../../debugExamples';", true],
    ["import * as examples from '../../debugExamples';", true],
    ["import { debugExamples } from '../../debugExamples';", false],
    ["import { run } from '../../runExamples';", false],
    ["import type { run } from '../../debugExamples';", false],
  ])('%s takes a function of src/debugExamples.ts exported as run: %s', (text, taken) => {
    expect(takesName(takings('src/test/suite/probe.test.ts', text), 'src/debugExamples.ts', ['run'])).toBe(taken);
  });

  it('no file of the suite imports one from its module, or requires such a module', () => {
    expect(suite).toContain('src/test/suite/pickProblem.test.ts');
    const found = suite.flatMap((file) => wrongCopies(file, readFileSync(resolve(root, file), 'utf8'), accessors));
    expect(found, 'read activation state through src/extension.ts, which re-exports it — out/extension.js is the bundle VS Code runs').toEqual([]);
  });

  // The reading of a module, on text of its own: each form a module could export an accessor in, and each state it counts
  it.each([
    ['let s = 0; export function get() { return s; }', ['get']],
    ['let s = 0; function get() { return s; } export { get as read };', ['read']],
    ['let s = 0; export default function () { return s; }', ['default']],
    ['let s = 0; function get() { return s; } export default get;', ['default']],
    ['let s = 0; export const get = () => s;', ['get']],
    ['let s = 0; export class Kept { get() { return s; } }', ['Kept']],
    ['let s = 0; function get() { return s; }', []],
    ['const s = 0; export function get() { return s; }', []],
    // Counted as a `let` is (BACKLOG P2-321b): a `var`, a `let` bound by a pattern, and a top-level `const` something is written through
    ['var s = 0; export function get() { return s; }', ['get']],
    ['let { s, t: [u] } = object; export function get() { return u; }', ['get']],
    ['const kept = {}; export function remember(folder) { kept.folder = folder; }', ['remember']],
    ['const kept = { count: 0 }; export function next() { return ++kept.count; }', ['next']],
    // Written in one function and read in another: both name the state of the module's copy
    ['const kept = {}; function remember(folder) { kept.folder = folder; } export function get() { return kept.folder; }', ['get']],
    // What is only read through a top-level `const` is no state
    ['const kept = { folder: undefined }; export function get() { return kept.folder; }', []],
    // KNOWN QUIRK (pinned, not endorsed): written too, and unseen by the reading — what a call changes, a destructuring assignment's
    // target, a `for` head's, and a cursor set through a name the `const` is handed to, a parameter's. The gaps stand by a human's
    // decision (P2-382); the parameter's form is the last quirk's, under the next comment
    ['const kept = new Map(); export function remember(key, value) { kept.set(key, value); }', []],
    ['const kept = { a: 0 }; export function set(xs) { [kept.a] = xs; }', []],
    ['const kept = { a: 0 }; export function each(xs) { for (kept.a of xs) { } }', []],
    // KNOWN QUIRK (pinned, not endorsed), the last of them: a cursor set by name is counted — the control —; set through a parameter,
    // as a function that gives a sticky pattern its place before it reads does, it is not
    ['const NUMBER = /[0-9]+/y; export function value(text) { NUMBER.lastIndex = 0; return NUMBER.exec(text)?.[0]; }', ['value']],
    ['const NUMBER = /[0-9]+/y; function matched(pattern, text) { pattern.lastIndex = 0; return pattern.exec(text)?.[0]; } '
      + 'export function value(text) { return matched(NUMBER, text); }', []],
    // An exported top-level `let` is the state of the module's copy under its own name, with an initializer and without
    ['export let s = 0;', ['s']],
    ['export let s;', ['s']],
    ['export var { s, t } = object;', ['s', 't']],
    ['let s = 0; export { s as kept };', ['kept']],
    ['let s = 0; export default s;', ['default']],
  ])('in %s the accessors are %j', (text, names) => {
    expect(namesIn(sourcesOf(text))).toEqual(names);
  });

  // What a function reaches through a call in its own module (BACKLOG P2-321)
  it.each([
    ['let s = 0; function read() { return s; } export function get() { return read(); }', ['get']],
    ['let s = 0; function read() { return s; } export function get() { return read(); } export { read as peek };', ['get', 'peek']],
    ['let s = 0; export const get = () => mid(); function mid() { return read(); } function read() { return s; }', ['get']],
    ['let s = 0; function read() { return s; } export const handlers = { onDidAccept: read };', ['handlers']],
    ['let s = 0; export function a() { return b(); } function b() { return a() + s; }', ['a']],
    // No reference: the name of a property access, and a property named as the variable
    ['let s = 0; function read() { return s; } export function get(other) { return other.read(); }', []],
    ['let s = 0; export function get(other) { return other.s; }', []],
    // Not told apart: a parameter named as a function that reads the variable is read as a call of it
    ['let s = 0; function read() { return s; } export function get(read) { return read(); }', ['get']],
    // Not told apart either: a class member named as a function that reads the variable counts for its class
    ['let s = 0; function read() { return s; } export class Kept { read() { return 1; } }', ['Kept']],
  ])('in %s the accessors are %j', (text, names) => {
    expect(namesIn(sourcesOf(text))).toEqual(names);
  });

  // What a function reaches in another module of `src/`: an accessor it imports, or re-exports under a name of its own
  const state = { state: 'let s = 0; export function read() { return s; }' };
  const through = { ...state, mid: "import { read } from './state'; export function middle() { return read(); }" };
  it.each([
    ["import { read } from './state'; export function get() { return read(); }", state, ['get']],
    ["import { read as peek } from './state'; export function get() { return peek(); }", state, ['get']],
    ["import * as state from './state'; export function get() { return state.read(); }", state, ['get']],
    ["export { read } from './state';", state, ['read']],
    ["export { read as peek } from './state';", state, ['peek']],
    // In two statements: an import of the module's own, re-exported; a default import
    ["import { read } from './state'; export { read };", state, ['read']],
    ["import read from './state'; export function get() { return read(); }", { state: 'let s = 0; export default function read() { return s; }' }, ['get']],
    // A name re-exported from another module is no binding of the module's text, which imports that name from elsewhere
    ["import { read } from './a'; export { read as peek } from './b'; export function get() { return read(); }", { a: 'let s = 0; export function read() { return s; }', b: 'export function read() { return 1; }' }, ['get']],
    ["import { middle } from './mid'; export function get() { return middle(); }", through, ['get']],
    // And back: the other module's function reads its own variable through the probe's
    ["import { b } from './other'; export function a() { return b(); }", { other: "import { a } from './probe'; let s = 0; export function b() { return a() + s; }" }, ['a']],
    // No accessor behind the name: imported as a type alone; not what the other module exports
    ["import type { read } from './state'; export function get() { return read(); }", state, []],
    ["import { other } from './state'; export function get() { return other(); }", state, []],
    // A barrel (BACKLOG P2-321b): `export * from` relays what that module exports under its own names, through two modules too, and
    // each star of a module; a default is not relayed, as a star does not
    ["export * from './state';", state, ['read']],
    ["export * from './mid';", through, ['middle']],
    ["export * from './state'; export * from './other';", { ...state, other: "let t = 0; export function peek() { return t; }" }, ['read', 'peek']],
    ["export * from './state';", { state: 'let s = 0; export default function read() { return s; }' }, []],
    // A name the barrel exports itself is not relayed
    ["export * from './state'; export function read() { return 1; }", state, []],
    // `export * as ns from`: the whole of that module under a name of the barrel's — its default too, which a star does not relay
    ["export * as ns from './state'; export function get() { return ns.read(); }", state, ['get', 'ns']],
    ["export * as ns from './state';", { state: 'let s = 0; export default function read() { return s; }' }, ['ns']],
    // A cycle of stars ends: what is reached going forward is relayed, and nothing comes back
    ["export * from './other';", { other: "export * from './probe'; let s = 0; export function own() { return s; }" }, ['own']],
  ])('in %s with %j the accessors are %j', (text, others, names) => {
    expect(namesIn(sourcesOf(text, others))).toEqual(names);
  });

  // The exemption names the function it covers: what reaches the variable through that function is counted unless named too
  it.each([
    ['let s = 0; export function get() { return s; } export function command() { return get(); }', { get: 'why' }, ['command']],
    ['let s = 0; export function get() { return s; } export function command() { return get(); }', { command: 'why', get: 'why' }, []],
    ["import { read } from './state'; export function get() { return read(); }", { get: 'why' }, []],
    // A name that reaches nothing exempts nothing
    ['let s = 0; export function get() { return s; }', { other: 'why' }, ['get']],
  ])('in %s with %j exempt the accessors are %j', (text, exempt, names) => {
    expect(namesIn(sourcesOf(text, state), { 'src/probe.ts': exempt })).toEqual(names);
  });

  // The reading itself, on text of its own: each form a suite file could take an accessor in
  it.each([
    ["import { favouritesStore } from '../../pickProblem';", 1],
    ["import { pickProblem, favouritesStore as kept } from '../../pickProblem';", 1],
    ["import {\n  useFavourites,\n  favouritesStore,\n} from '../../pickProblem';", 2],
    ["import * as pick from '../../pickProblem';", 1],
    ["const pick = require('../../pickProblem');", 1],
    ["const pick = await import('../../pickProblem');", 1],
    ["import { registerRunExamples } from '../../runExamples';", 1],
    ["import { favouritesStore } from '../../pickProblem.js';", 1],
    ["export { favouritesStore } from '../../pickProblem';", 1],
    ["export { favouritesStore as kept } from '../../pickProblem';", 1],
    ["export * from '../../pickProblem';", 1],
    ["export * as pick from '../../pickProblem';", 1],
    ["import pick = require('../../pickProblem');", 1],
    ["import type { favouritesStore } from '../../pickProblem';", 0],
    ["import { type favouritesStore, pickProblem } from '../../pickProblem';", 0],
    ["export { pickProblem } from '../../pickProblem';", 0],
    ["import { favouritesStore } from '../../extension';", 0],
    ["import { pickProblem, PickCrawler } from '../../pickProblem';", 0],
    ["import { debugExamples, removeDebugFolder } from '../../debugExamples';", 0],
    // The registrations reach the state through a call: counted, as a function NOT_ACTIVATION_STATE does not name is
    ["import { registerFetchProblem } from '../../pickProblem';", 1],
    ["import { registerNewProblemFile } from '../../newFile';", 1],
    ["import { registerDebugExamples } from '../../debugExamples';", 1],
    ["import { runExamplesCommand } from '../../runExamples';", 0],
    ["import * as assert from 'assert';", 0],
  ])('%s is %s wrong cop(ies)', (text, count) => {
    expect(wrongCopies('src/test/suite/probe.test.ts', text, accessors)).toHaveLength(count);
  });

  // An exported top-level `let` is flagged under its own name, as a function reading one is (BACKLOG P2-321b): a reading on text of
  // the spec's own under a path that exists, for a suite file's specifier is resolved on disk
  it('flags a suite file that imports an exported top-level let by name, or takes its whole module', () => {
    const ofText = accessorsOf(new Map([['src/text/languages.ts', parse('src/text/languages.ts', 'export let s = 0;')]]));
    expect(ofText.get('src/text/languages.ts')).toEqual(new Map([['s', ['s']]]));
    expect(wrongCopies('src/test/suite/probe.test.ts', "import { s as kept } from '../../text/languages';", ofText))
      .toEqual(['src/test/suite/probe.test.ts: s from src/text/languages.ts (s)']);
    expect(wrongCopies('src/test/suite/probe.test.ts', "import * as languages from '../../text/languages';", ofText))
      .toEqual(['src/test/suite/probe.test.ts: import * of src/text/languages.ts, which has s']);
    expect(wrongCopies('src/test/suite/probe.test.ts', "import type { s } from '../../text/languages';", ofText)).toEqual([]);
    // Exported as the default: taken by a default import, and by a re-export of the default under a name
    const ofDefault = accessorsOf(new Map([['src/text/languages.ts', parse('src/text/languages.ts', 'let s = 0; export default s;')]]));
    expect(wrongCopies('src/test/suite/probe.test.ts', "import s from '../../text/languages';", ofDefault))
      .toEqual(['src/test/suite/probe.test.ts: default from src/text/languages.ts (s)']);
    expect(wrongCopies('src/test/suite/probe.test.ts', "export { default as text } from '../../text/languages';", ofDefault))
      .toEqual(['src/test/suite/probe.test.ts: default from src/text/languages.ts (s)']);
  });
});
