import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Point Vite's .env loading at a folder with no .env files, so the
  // project's real .env is never read during tests.
  envDir: './tests',
  test: {
    environment: 'node',
    setupFiles: ['./tests/setup.js'],
    // Test-only values. Real secrets and the real MONGO_URI are never used.
    env: {
      NODE_ENV: 'test',
      JWT_SECRET: 'test-only-jwt-secret',
      JWT_EXPIRES_IN: '1h',
      FRONTEND_URL: 'http://localhost:5173',
    },
    unstubEnvs: true,
    // The first run downloads a MongoDB binary.
    hookTimeout: 120000,
    testTimeout: 20000,
  },
});
