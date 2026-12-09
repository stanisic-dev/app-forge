import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.ts', 'apps/web/src/lib/**/*.ts', 'apps/server/src/**/*.ts'],
      exclude: ['**/index.ts', 'packages/sandbox/src/node.ts'],
      thresholds: { lines: 85, functions: 85, branches: 75, statements: 85 },
      reporter: ['text', 'lcov'],
    },
  },
});
