import { existsSync, readdirSync, readFileSync } from 'fs';
import { dirname, relative, resolve, sep } from 'path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// BACKLOG P2-152. Since P2-1 VS Code runs the bundle, `out/extension.js`, which holds its own copy of every module, while the
// extension suite imports tsc's per-module files from `out/`. State a module keeps in a top-level `let` that `activate` (or a
// command it registers) sets lives in the bundle's copy: read through that module's own `out/*.js`, it is another copy's —
// `favouritesStore()` from `out/pickProblem.js` answered `undefined`. The suite reads such state through `src/extension.ts`,
// whose `out/extension.js` is the bundle. So this spec reads every source as TypeScript and fails on a suite import of an
// exported function that reads or writes a module's top-level `let`, from any module but `extension`.

const root = resolve(__dirname, '../../..');
const src = resolve(root, 'src');

/**
 * The top-level `let`s that are not activation's state, each with why: the suite sets and reads them through its own copy alone.
 * A name here that no module declares any more fails the spec, so the table cannot outlive its variable.
 */
const NOT_ACTIVATION_STATE: Record<string, Record<string, string>> = {
  'src/debugExamples.ts': {
    keptFolder: 'the folder of the last session `debugExamples()` started: the suite starts its sessions by calling `debugExamples()` '
      + 'of its own copy, and removes their folders by `removeDebugFolder()` of that copy — never one the registered command kept',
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

/** The names of a source's top-level `let`s. */
function topLevelLets(source: ts.SourceFile): string[] {
  return source.statements
    .filter(ts.isVariableStatement)
    .filter((statement) => (statement.declarationList.flags & ts.NodeFlags.Let) !== 0)
    .flatMap((statement) => statement.declarationList.declarations)
    .flatMap((declaration) => (ts.isIdentifier(declaration.name) ? [declaration.name.text] : []));
}

function isExported(node: ts.Node): boolean {
  return ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
}

/** Every identifier's text under `node`. */
function identifiersIn(node: ts.Node): Set<string> {
  const found = new Set<string>();
  const visit = (child: ts.Node): void => {
    if (ts.isIdentifier(child)) {
      found.add(child.text);
    }
    ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

/**
 * The exported functions — declarations, constants and `let`s whose value is written in place, classes — of `source` whose text
 * names one of `lets`, each by the name it is exported as (`default` too) with the names it uses: exported by a modifier, by an
 * export list (`export { a as b }`) or by `export default`. What a function reaches through another function is not followed.
 */
function accessorsOf(source: ts.SourceFile, lets: string[]): Map<string, string[]> {
  const declared = new Map<string, ts.Node>();
  const exported: [exportedAs: string, node: ts.Node | undefined][] = [];
  for (const statement of source.statements) {
    const isDefault = ts.canHaveModifiers(statement)
      && (ts.getModifiers(statement) ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword);
    if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement))) {
      if (statement.name !== undefined) {
        declared.set(statement.name.text, statement);
      }
      if (isExported(statement)) {
        exported.push([isDefault ? 'default' : statement.name?.text ?? 'default', statement]);
      }
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name) && declaration.initializer !== undefined) {
          declared.set(declaration.name.text, declaration.initializer);
          if (isExported(statement)) {
            exported.push([declaration.name.text, declaration.initializer]);
          }
        }
      }
    }
  }
  for (const statement of source.statements) {
    if (ts.isExportDeclaration(statement) && statement.moduleSpecifier === undefined && !statement.isTypeOnly
      && statement.exportClause !== undefined && ts.isNamedExports(statement.exportClause)) {
      for (const element of statement.exportClause.elements) {
        exported.push([element.name.text, declared.get((element.propertyName ?? element.name).text)]);
      }
    } else if (ts.isExportAssignment(statement)) {
      exported.push(['default', ts.isIdentifier(statement.expression) ? declared.get(statement.expression.text) : statement.expression]);
    }
  }
  const accessors = new Map<string, string[]>();
  for (const [name, node] of exported) {
    const used = node === undefined ? [] : lets.filter((variable) => identifiersIn(node).has(variable));
    if (used.length > 0) {
      accessors.set(name, used);
    }
  }
  return accessors;
}

/** Every module but `extension` with its exported accessors of activation state: of the `let`s `NOT_ACTIVATION_STATE` does not name. */
function activationAccessors(): Map<string, Map<string, string[]>> {
  const found = new Map<string, Map<string, string[]>>();
  for (const file of modules()) {
    if (file === 'src/extension.ts') {
      continue;
    }
    const source = parse(file);
    const lets = topLevelLets(source).filter((variable) => NOT_ACTIVATION_STATE[file]?.[variable] === undefined);
    const accessors = accessorsOf(source, lets);
    if (accessors.size > 0) {
      found.set(file, accessors);
    }
  }
  return found;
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
 * What `suiteFile` (its text `text`) takes of `accessors` from a module but `extension`: each import or re-export of an
 * accessor — by name, by default, or by the whole module (`import * as`, `export *`) of one that has any —, and each
 * `require`, `import x = require` or `import()` of such a module, which the spec cannot read for names. What is imported as a
 * type alone brings in no copy, and is not counted.
 */
function wrongCopies(suiteFile: string, text: string, accessors: Map<string, Map<string, string[]>>): string[] {
  const source = parse(suiteFile, text);
  const found: string[] = [];
  const ofSpecifier = (specifier: ts.Node | undefined): [string, Map<string, string[]>] | undefined => {
    const file = specifier !== undefined && ts.isStringLiteral(specifier) ? moduleNamed(suiteFile, specifier.text) : undefined;
    const ofModule = file === undefined ? undefined : accessors.get(file);
    return file === undefined || ofModule === undefined ? undefined : [file, ofModule];
  };
  const named = (file: string, ofModule: Map<string, string[]>, name: string): void => {
    if (ofModule.has(name)) {
      found.push(`${suiteFile}: ${name} from ${file} (${ofModule.get(name)?.join(', ')})`);
    }
  };
  const whole = (file: string, ofModule: Map<string, string[]>, how: string): void => {
    found.push(`${suiteFile}: ${how} of ${file}, which has ${[...ofModule.keys()].join(', ')}`);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && node.importClause !== undefined && !node.importClause.isTypeOnly) {
      const target = ofSpecifier(node.moduleSpecifier);
      const bindings = node.importClause.namedBindings;
      if (target !== undefined) {
        if (node.importClause.name !== undefined) {
          named(...target, 'default');
        }
        if (bindings !== undefined && ts.isNamespaceImport(bindings)) {
          whole(...target, 'import *');
        } else if (bindings !== undefined) {
          bindings.elements.filter((element) => !element.isTypeOnly).forEach((element) => named(...target, (element.propertyName ?? element.name).text));
        }
      }
    } else if (ts.isExportDeclaration(node) && !node.isTypeOnly) {
      const target = ofSpecifier(node.moduleSpecifier);
      if (target !== undefined) {
        if (node.exportClause === undefined || ts.isNamespaceExport(node.exportClause)) {
          whole(...target, 'export *');
        } else {
          node.exportClause.elements.filter((element) => !element.isTypeOnly).forEach((element) => named(...target, (element.propertyName ?? element.name).text));
        }
      }
    } else if (ts.isImportEqualsDeclaration(node) && !node.isTypeOnly && ts.isExternalModuleReference(node.moduleReference)) {
      const target = ofSpecifier(node.moduleReference.expression);
      if (target !== undefined) {
        whole(...target, 'import = require');
      }
    } else if (ts.isCallExpression(node) && node.arguments.length > 0
      && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
      const target = ofSpecifier(node.arguments[0]);
      if (target !== undefined) {
        whole(...target, `${node.expression.getText(source)}()`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe('the suite reads activation state through extension alone (BACKLOG P2-152)', () => {
  const accessors = activationAccessors();

  // Not vacuous: the reading finds the accessors that are there today, each by the variable it uses
  it('finds the module-level accessors of activation state there are', () => {
    expect(accessors.get('src/pickProblem.ts')).toEqual(new Map([
      ['useFavourites', ['favouritesOfActivation']],
      ['favouritesStore', ['favouritesOfActivation']],
    ]));
    expect(accessors.get('src/runExamples.ts')).toEqual(new Map([['registerRunExamples', ['outputOfVSCode']]]));
  });

  it('names in NOT_ACTIVATION_STATE only top-level lets that are there', () => {
    for (const [file, variables] of Object.entries(NOT_ACTIVATION_STATE)) {
      expect(topLevelLets(parse(file)), file).toEqual(expect.arrayContaining(Object.keys(variables)));
    }
  });

  it('no file of the suite imports one from its module, or requires such a module', () => {
    const suite = readdirSync(resolve(src, 'test/suite'), { recursive: true, encoding: 'utf8' })
      .map((entry) => entry.split(sep).join('/'))
      .filter((entry) => entry.endsWith('.ts'));
    expect(suite).toContain('pickProblem.test.ts');
    const found = suite.flatMap((entry) => {
      const file = `src/test/suite/${entry}`;
      return wrongCopies(file, readFileSync(resolve(root, file), 'utf8'), accessors);
    });
    expect(found, 'read activation state through src/extension.ts, which re-exports it — out/extension.js is the bundle VS Code runs').toEqual([]);
  });

  // The reading of a module, on text of its own: each form a module could export an accessor in
  it.each([
    ['let s = 0; export function get() { return s; }', ['get']],
    ['let s = 0; function get() { return s; } export { get as read };', ['read']],
    ['let s = 0; export default function () { return s; }', ['default']],
    ['let s = 0; function get() { return s; } export default get;', ['default']],
    ['let s = 0; export const get = () => s;', ['get']],
    ['let s = 0; export class Kept { get() { return s; } }', ['Kept']],
    ['let s = 0; function get() { return s; }', []],
    ['const s = 0; export function get() { return s; }', []],
  ])('in %s the accessors are %j', (text, names) => {
    const source = parse('src/probe.ts', text);
    expect([...accessorsOf(source, topLevelLets(source)).keys()]).toEqual(names);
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
    ["import * as assert from 'assert';", 0],
  ])('%s is %s wrong cop(ies)', (text, count) => {
    expect(wrongCopies('src/test/suite/probe.test.ts', text, accessors)).toHaveLength(count);
  });
});
