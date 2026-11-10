import {defineConfig} from 'vite-plus';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    // Native compiler startup can take several seconds on a cold machine.
    testTimeout: 30_000
  }
});
