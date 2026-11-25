import {afterAll, beforeAll} from 'vite-plus/test';
import {commands} from 'vitest/browser';

declare module 'vitest/browser' {
  interface BrowserCommands {
    cacheTestAssets: () => Promise<void>;
    reportTestAssets: () => Promise<void>;
  }
}

beforeAll(async () => {
  await commands.cacheTestAssets();
});

afterAll(async () => {
  await commands.reportTestAssets();
});
