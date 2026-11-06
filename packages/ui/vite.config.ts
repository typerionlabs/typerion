import {defineConfig} from 'vite-plus';
import {playwright} from 'vite-plus/test/browser-playwright';

/*
 * Config.
 */

export default defineConfig({
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
    browser: {
      enabled: true,
      provider: playwright(),
      headless: true,
      instances: [{browser: 'chromium'}]
    }
  }
});
