/**
 * The cancel error is built in one place (BACKLOG P2-391): `cancelledError` (`src/leetcodeApi.ts`), which `sendWithTimeout` and the
 * crawler's `waitFor` reject with (BACKLOG P2-384). The specs of both callers compare a rejection with literals of their own, so a third
 * copy of `Object.assign(new Error('canceled'), { code: 'ERR_CANCELED' })` written in a product source would leave them green. This spec
 * reads the extension's own sources — `src/` outside `src/test`, as TypeScript, as `readme.test.ts` reads them for `new LeetCodeError(` —
 * and fails on a string literal `ERR_CANCELED`, or an `Error` built with the message `canceled`, outside the body of `cancelledError`.
 * A comment is no literal: the doc comments that name the code are not read. A copy with a message or a code of its own is not seen,
 * nor an `Error` reached by another name (`globalThis.Error`) or given its message through a constant; a source that does not parse is
 * `npm run compile`'s to refuse first.
 */
import { readdirSync, readFileSync } from 'fs';
import { resolve, sep } from 'path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '../../..');

/** Every TypeScript file under `src/` outside `src/test/`: the extension's sources, the specs left out. */
const modules: string[] = readdirSync(resolve(root, 'src'), { recursive: true, encoding: 'utf8' })
  .map((entry) => entry.split(sep).join('/'))
  .filter((entry) => entry.endsWith('.ts') && !entry.startsWith('test/'))
  .map((entry) => `src/${entry}`);

/** The builder's name, and the module that declares it. */
const BUILDER = 'cancelledError';
const BUILDER_MODULE = 'src/leetcodeApi.ts';

interface Reading {
  /** `<file>:<line>: <text>` of each copy outside the builder's body. */
  copies: string[];
  /** How many function declarations named `cancelledError` the source holds, and what each one's body holds of the two. */
  builders: { code: boolean; message: boolean }[];
}

function isTextLiteral(node: ts.Node): node is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral {
  return ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);
}

/** `new Error('canceled')` or `Error('canceled')`: an `Error` whose first argument is the literal `canceled`. */
function isCanceledError(node: ts.Node): boolean {
  if (!ts.isNewExpression(node) && !ts.isCallExpression(node)) {
    return false;
  }
  const first = node.arguments?.[0];
  return ts.isIdentifier(node.expression) && node.expression.text === 'Error' && first !== undefined && isTextLiteral(first)
    && first.text === 'canceled';
}

/** What a TypeScript source holds of the cancel error: its copies outside the builder's body, and the builders it declares. */
function readCancelError(file: string, text: string): Reading {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const copies: string[] = [];
  const builders: Reading['builders'] = [];
  const at = (node: ts.Node): string =>
    `${file}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}: ${node.getText(source)}`;
  const visit = (node: ts.Node, builder: { code: boolean; message: boolean } | undefined): void => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === BUILDER && node.body !== undefined) {
      const inside = { code: false, message: false };
      builders.push(inside);
      ts.forEachChild(node.body, (child) => visit(child, inside));
      return;
    }
    if (isTextLiteral(node) && node.text === 'ERR_CANCELED') {
      if (builder === undefined) {
        copies.push(at(node));
      } else {
        builder.code = true;
      }
    }
    if (isCanceledError(node)) {
      if (builder === undefined) {
        copies.push(at(node));
      } else {
        builder.message = true;
      }
    }
    ts.forEachChild(node, (child) => visit(child, builder));
  };
  visit(source, undefined);
  return { copies, builders };
}

describe('the reading of the cancel error', () => {
  it('sees a copy of the code and of the message outside the builder, in any function, and nothing in a comment', () => {
    const text = [
      '/** rejects with `ERR_CANCELED` "canceled", new Error(\'canceled\') */',
      'export function cancelledError() {',
      "  return Object.assign(new Error('canceled'), { code: 'ERR_CANCELED' });",
      '}',
      'const waitFor = () => new Promise((_, reject) => {',
      "  reject(Object.assign(new Error('canceled'), { code: `ERR_CANCELED` }));",
      '});',
      "function other() { return Error('canceled'); }",
      "const code = 'ERR_CANCELED';",
    ].join('\n');
    expect(readCancelError('x.ts', text)).toEqual({
      copies: [
        "x.ts:6: new Error('canceled')",
        'x.ts:6: `ERR_CANCELED`',
        "x.ts:8: Error('canceled')",
        "x.ts:9: 'ERR_CANCELED'",
      ],
      builders: [{ code: true, message: true }],
    });
  });

  it('counts neither another message nor another code, nor a function of another name as the builder', () => {
    const text = [
      "function cancelled() { return Object.assign(new Error('cancelled'), { code: 'ERR_CANCELLED' }); }",
      "function cancelledError2() { return new MyError('canceled'); }",
    ].join('\n');
    expect(readCancelError('y.ts', text)).toEqual({ copies: [], builders: [] });
  });
});

describe('the cancel error of the product sources', () => {
  const readings = modules.map((file) => ({ file, ...readCancelError(file, readFileSync(resolve(root, file), 'utf8')) }));

  it('reads the sources: the builder is declared once, in its module, and builds both the message and the code', () => {
    expect(modules).toContain(BUILDER_MODULE);
    expect(readings.filter((reading) => reading.builders.length > 0).map(({ file, builders }) => ({ file, builders })))
      .toEqual([{ file: BUILDER_MODULE, builders: [{ code: true, message: true }] }]);
  });

  it('is built by `cancelledError` alone: no source writes `ERR_CANCELED` or `new Error(\'canceled\')` outside its body', () => {
    expect(readings.flatMap((reading) => reading.copies)).toEqual([]);
  });
});
