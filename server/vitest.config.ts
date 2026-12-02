import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/otofarma_test',
      DEMO_MODE: 'true',
      TIME_ZONE: 'Europe/Rome',
      SESSION_SECRET: 'test-secret-test-secret-123',
    },
  },
});
