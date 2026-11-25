import {generateCACertificate, generateSPKIFingerprint, getLocal} from 'mockttp';

import type {TestAssetCache} from '#/testAssets.ts';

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
      const headers = {...asset.headers, date: new Date().toUTCString(), age: '0'};
      if (asset.finalUrl !== url.href) {
        return {statusCode: 307, headers: {...headers, location: asset.finalUrl}};
      }
      return {
        statusCode: asset.status,
        headers,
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
