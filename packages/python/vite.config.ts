import {readRuntimeTestPort} from '@typerionlabs/config/testPorts';
import {defineConfig} from 'vite-plus';
import {playwright} from 'vite-plus/test/browser-playwright';

export default defineConfig({
  test: {
    fileParallelism: false,
    projects: [
      {test: {name: 'node', include: ['src/**/*.test.ts'], exclude: ['src/**/*.browser.test.ts']}},
      {
        optimizeDeps: {include: ['@lezer/python', 'fflate', 'ky']},
        test: {
          name: 'native',
          include: ['src/**/*.browser.test.ts'],
          api: {host: '127.0.0.1', port: readRuntimeTestPort(process.env), strictPort: true},
          browser: {
            enabled: true,
            provider: playwright(),
            headless: true,
            screenshotFailures: false,
            instances: [{browser: 'chromium'}, {browser: 'webkit'}]
          }
        }
      }
    ]
  }
});
