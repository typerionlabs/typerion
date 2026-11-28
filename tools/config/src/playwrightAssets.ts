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

/** Chromium replays through a proxy to preserve HTTP caching. WebKit uses context routes for TLS safety. */
export const TEST_ASSET_FIXTURES: Fixtures<
  PlaywrightTestArgs & PlaywrightTestOptions,
  {testAssetProxy: Awaited<ReturnType<typeof startTestAssetProxy>> | undefined},
  PlaywrightTestArgs & PlaywrightTestOptions,
  PlaywrightWorkerArgs & PlaywrightWorkerOptions
> = {
  testAssetProxy: [
    async ({playwright: _playwright, browserName}, use, workerInfo) => {
      const baseURL = workerInfo.project.use.baseURL;
      // Linux WebKit rejects the proxy certificate in cross-origin frames despite `ignoreHTTPSErrors`.
      if (baseURL === undefined || !checkIsLocalOrigin(baseURL) || browserName === 'webkit') {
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
  userAgent: async ({userAgent, browserName}, use) => {
    // Match Linux WebKit's native platform so app shortcuts and Playwright's primary modifier agree.
    const agent =
      browserName === 'webkit' && process.platform === 'linux'
        ? userAgent?.replace(/\(Macintosh;[^)]+\)/, '(X11; Linux x86_64)')
        : userAgent;
    await use(agent);
  },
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
