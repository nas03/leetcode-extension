import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    // Unit specs only (run from TypeScript sources). Extension-host tests live in
    // src/test/suite/ and are run by `npm run test:ext` instead.
    include: ['src/test/unit/**/*.test.ts'],
    exclude: ['**/node_modules/**', 'out/**'],
    passWithNoTests: false,
  },
});
