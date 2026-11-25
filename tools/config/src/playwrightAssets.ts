import type {
  Fixtures,
  PlaywrightTestArgs,
  PlaywrightTestOptions,
  PlaywrightWorkerArgs,
  PlaywrightWorkerOptions
} from 'playwright/test';

import {startTestAssetProxy} from '#/testAssetProxy.ts';
import {checkIsTestAsset, createTestAssetCache, registerTestAssetProxy} from '#/testAssets.ts';

/*
 * Config.
 */

/** Routing disables HTTP caching, so local e2e browsers replay dependencies through a proxy instead. */
export const TEST_ASSET_FIXTURES: Fixtures<
  PlaywrightTestArgs & PlaywrightTestOptions,
  {testAssetProxy: Awaited<ReturnType<typeof startTestAssetProxy>> | undefined},
  PlaywrightTestArgs & PlaywrightTestOptions,
  PlaywrightWorkerArgs & PlaywrightWorkerOptions
> = {
  testAssetProxy: [
    async ({playwright: _playwright}, use, workerInfo) => {
      const baseURL = workerInfo.project.use.baseURL;
      if (baseURL === undefined || !checkIsLocalOrigin(baseURL)) {
        await use(undefined);
        return;
      }
      const proxy = await startTestAssetProxy({
        cache: createTestAssetCache(),
        checkIsAsset: checkIsTestAsset
      });
      try {
        await use(proxy);
      } finally {
        await proxy.close();
      }
    },
    {scope: 'worker'}
  ],
  launchOptions: async ({launchOptions, testAssetProxy, browserName}, use) => {
    if (testAssetProxy === undefined) {
      await use(launchOptions);
      return;
    }
    await use({
      ...launchOptions,
      proxy: {server: testAssetProxy.server, bypass: '127.0.0.1,localhost,*.localhost,[::1]'},
      args: [
        ...(launchOptions.args ?? []),
        ...(browserName === 'chromium'
          ? [`--ignore-certificate-errors-spki-list=${testAssetProxy.certificateFingerprint}`]
          : [])
      ]
    });
  },
  ignoreHTTPSErrors: async ({ignoreHTTPSErrors, testAssetProxy, browserName}, use) => {
    await use(ignoreHTTPSErrors || (testAssetProxy !== undefined && browserName === 'webkit'));
  },
  browser: async ({browser, testAssetProxy}, use) => {
    if (testAssetProxy !== undefined) {
      registerTestAssetProxy(browser);
    }
    await use(browser);
  }
};

/*
 * Helpers.
 */

function checkIsLocalOrigin(baseURL: string): boolean {
  const {hostname} = new URL(baseURL);
  return (
    hostname === '127.0.0.1' ||
    hostname === 'localhost' ||
    hostname === '[::1]' ||
    hostname.endsWith('.localhost')
  );
}
