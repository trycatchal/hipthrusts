import { defineConfig } from 'vitest/config';

// `pnpm test:mongoose9` points the tests' `mongoose` import at a separately
// installed mongoose 9 (scripts/test-mongoose9.mjs).
const mongooseOverride = process.env.HIPTHRUSTS_TEST_MONGOOSE;

export default defineConfig({
  resolve: mongooseOverride
    ? { alias: [{ find: /^mongoose$/, replacement: mongooseOverride }] }
    : {},
  test: {
    include: ['test/**/*.test.ts'],
    exclude: ['test-build/**', 'node_modules/**'],
    typecheck: {
      enabled: true,
      include: ['test/**/*.test-d.ts'],
      tsconfig: './tsconfig.test.json',
    },
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      reporter: ['text', 'lcov'],
    },
  },
});
