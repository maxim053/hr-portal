import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['apps/**/*.test.ts', 'apps/**/*.spec.ts'],
    environment: 'node',
    hookTimeout: 120000,
    testTimeout: 20000,
  },
});
