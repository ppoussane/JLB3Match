import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@game': fileURLToPath(new URL('../games/match3/src', import.meta.url)),
      '@race': fileURLToPath(new URL('../games/race/src', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    maxWorkers: 2,
  },
});
