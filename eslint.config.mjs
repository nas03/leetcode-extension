// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['out/**', 'node_modules/**', '.vscode-test/**', '.claude/**', '**/*.vsix', 'handoff/**', 'scripts/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.ts', '**/*.mts'],
    rules: {
      // The existing crawler uses `any` at the LeetCode response boundary.
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  // The extension's own sources, which `npm run compile:node16` compiles against the types of Node 16 (tsconfig.node16.json, BACKLOG
  // INFRA-148). That compile refuses a typed call of what the floor's host lacks, and only that: the rules here keep these files from going
  // around its types (INFRA-154). The recommended set above refuses a `require()` and a `@ts-ignore` already; the first and the last rule
  // say so for these files, and the two between close what it leaves open.
  // - A `require()` returns `any` to the compiler, and so does the `require` that `createRequire` makes and the one `process.mainModule`
  //   holds. `module` is restricted as a whole: a rule on the name `createRequire` alone lets a namespace import through.
  // - `@ts-ignore` and `@ts-nocheck` silence a diagnostic in both compiles. `@ts-expect-error` the recommended set allows with a
  //   description, and it silences the diagnostic of that compile on a line that has an error under the tooling's types too.
  // `src/test` is left out: its specs run on the tooling's Node 22, and three of them import `createRequire`. What this block does is held
  // by src/test/unit/node16.test.ts, which runs ESLint on sources of its own.
  {
    files: ['src/**/*.ts', 'src/**/*.tsx', 'src/**/*.mts', 'src/**/*.cts'],
    ignores: ['src/test/**'],
    rules: {
      '@typescript-eslint/no-require-imports': 'error',
      'no-restricted-imports': ['error', {
        paths: [
          { name: 'module', message: 'The whole module is restricted: its `createRequire` makes a `require`, and what that returns is `any` to the compiler.' },
          { name: 'node:module', message: 'The whole module is restricted: its `createRequire` makes a `require`, and what that returns is `any` to the compiler.' },
        ],
      }],
      'no-restricted-properties': ['error', {
        object: 'process',
        property: 'mainModule',
        message: 'Its `require` returns `any` to the compiler.',
      }],
      '@typescript-eslint/ban-ts-comment': ['error', { 'ts-expect-error': true }],
    },
  },
);
