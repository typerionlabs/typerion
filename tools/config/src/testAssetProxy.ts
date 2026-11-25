import {createRequire} from 'node:module';

import type * as Mockttp from 'mockttp';

import type {TestAssetCache} from '#/testAssets.ts';

// Keep Mockttp's CommonJS built-ins on Node's loader rather than Playwright's ESM module cache.
const {generateCACertificate, generateSPKIFingerprint, getLocal} = createRequire(import.meta.url)(
  'mockttp'
) as typeof Mockttp;

/**
 * Preserves browser HTTP caching while serving dependency URLs from the machine cache.
 * @sideEffect Starts an HTTPS proxy. The returned `close` stops it and reports downloads.
 */
export async function startTestAssetProxy({
  cache,
  checkIsAsset
}: {
  readonly cache: TestAssetCache;
  readonly checkIsAsset: (url: URL) => boolean;
}): Promise<{
  readonly server: string;
  readonly certificateFingerprint: string;
  readonly close: () => Promise<void>;
}> {
  const certificate = await generateCACertificate();
  const certificateFingerprint = await generateSPKIFingerprint(certificate.cert);
  const proxy = getLocal({https: certificate, recordTraffic: false});
  await proxy.start();
  try {
    await proxy.forAnyRequest().thenCallback(async request => {
      const url = new URL(request.url);
      if (!checkIsAsset(url)) {
        throw new Error(`The dependency proxy has no fixture for ${url.href}.`);
      }
      const asset = await cache.read(url.href);
      // A replay is a fresh local response, not an expired copy of the CDN's headers.
      const headers = {
        ...asset.headers,
        'access-control-allow-origin': '*',
        date: new Date().toUTCString(),
        age: '0'
      };
      if (asset.finalUrl !== url.href) {
        return {statusCode: 307, headers: {...headers, location: asset.finalUrl}};
      }
      return {
        statusCode: asset.status,
        // Explicit framing keeps cached response streams complete after decoding the upstream bytes.
        headers: {...headers, 'content-length': String(asset.body.byteLength)},
        body: request.method === 'HEAD' ? undefined : asset.body
      };
    });
  } catch (error) {
    await proxy.stop();
    throw error;
  }
  return {
    server: proxy.url,
    certificateFingerprint,
    async close() {
      try {
        await proxy.stop();
      } finally {
        cache.report();
      }
    }
  };
}
