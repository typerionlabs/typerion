/*
 * Warms the same per-machine cache the browser suites consume. Runtime and package files retain their
 * upstream URLs, so the product still checks its own pins before it executes any downloaded bytes.
 */

import {createHash} from 'node:crypto';

import {
  checkIsRecordableTestAsset,
  createTestAssetCache,
  readAssetsRoot
} from '@typerionlabs/config/testAssets';
import type {PythonDistribution} from '@typerionlabs/python';
import {
  PYODIDE_CORE_FILES,
  PYODIDE_URL,
  PYODIDE_VERSION,
  readPyodideDistribution
} from '@typerionlabs/python/distribution';
import {normalizePythonPackageName} from '@typerionlabs/python/names';
import {WEBR_HASHES, WEBR_LAZY_HASHES, WEBR_URL} from '@typerionlabs/runtime/runtime-assets';

import {TEST_ASSET_URLS} from '#/testAssetUrls.fixture.ts';

/*
 * Constants.
 */

/** The packages the tests load from Pyodide's catalog. Each brings the packages it depends on. */
const TEST_PYTHON_PACKAGES = [
  'ipython',
  'matplotlib',
  'micropip',
  'numpy',
  'pandas',
  'polars',
  'pyodide-http',
  'six'
];

const BYTES_PER_MB = 1_000_000;
const MAX_DOWNLOADS = 8;

/** @sideEffect Downloads pinned runtime assets, prunes unused cache entries, and reports network use. */
export async function fillTestAssets(): Promise<void> {
  const cache = createTestAssetCache();
  try {
    const distribution = await readPyodideDistribution(fetch, async file => {
      const asset = await cache.read(file.url);
      const actual = createHash('sha256').update(asset.body).digest('base64');
      if (actual !== file.sha256) {
        throw new Error(`${file.url} isn't the pinned catalog.`);
      }
      return new Uint8Array(asset.body).buffer;
    });
    const assets = [
      ...listPyodideAssets(distribution, TEST_PYTHON_PACKAGES),
      ...Object.entries({...WEBR_HASHES, ...WEBR_LAZY_HASHES}).map(([name, sha256]) => ({
        name,
        url: `${WEBR_URL}${name}`,
        sha256,
        encoding: 'base64' as const
      }))
    ];
    const pinnedUrls = new Set(assets.map(asset => asset.url));
    const observedUrls = TEST_ASSET_URLS.filter(url => !pinnedUrls.has(url));
    const observed: number[] = [];
    for (let offset = 0; offset < observedUrls.length; offset += MAX_DOWNLOADS) {
      observed.push(
        ...(await Promise.all(
          observedUrls.slice(offset, offset + MAX_DOWNLOADS).map(async url => {
            const asset = await cache.read(url);
            if (!checkIsRecordableTestAsset(url, asset.status)) {
              throw new Error(`${url} returned ${asset.status} while filling test assets.`);
            }
            return asset.body.byteLength;
          })
        ))
      );
    }
    const sizes = await Promise.all(
      assets.map(async asset => {
        const {body} = await cache.read(asset.url);
        const actual = createHash('sha256').update(body).digest(asset.encoding);
        if (actual !== asset.sha256) {
          throw new Error(`${asset.url} isn't the pinned file.`);
        }
        return body.byteLength;
      })
    );
    const total = [...sizes, ...observed].reduce((sum, size) => sum + size, 0);
    console.log(
      `${assets.length + observed.length} files, ${(total / BYTES_PER_MB).toFixed(1)} MB, in ${readAssetsRoot(process.env)}`
    );
  } finally {
    await cache.prune();
    cache.report();
  }
}

/*
 * Helpers.
 */

/**
 * Pyodide's core files and each named package's file, with every package it depends on, as the
 * pinned catalog lists them.
 * @throws When the catalog has no package of a name asked for or depended on.
 */
export function listPyodideAssets(
  distribution: Pick<PythonDistribution, 'packages'>,
  names: readonly string[]
) {
  const core = Object.values(PYODIDE_CORE_FILES).map(file => ({
    name: file.name,
    url: `${PYODIDE_URL}${file.name}`,
    sha256: file.sha256,
    encoding: 'base64' as const
  }));
  const packages = [...collectDependencies(distribution, names)].toSorted().map(name => {
    const entry = readPackage(distribution, name);
    return {
      name: entry.fileName,
      url: `${PYODIDE_URL}${entry.fileName}`,
      sha256: entry.sha256,
      encoding: 'hex' as const
    };
  });
  return [...core, ...packages];
}

function collectDependencies(
  distribution: Pick<PythonDistribution, 'packages'>,
  names: readonly string[]
): Set<string> {
  const seen = new Set<string>();
  const waiting = [...names];
  for (let name = waiting.pop(); name !== undefined; name = waiting.pop()) {
    const packageName = normalizePythonPackageName(name);
    if (!seen.has(packageName)) {
      seen.add(packageName);
      waiting.push(...readPackage(distribution, packageName).depends);
    }
  }
  return seen;
}

function readPackage(distribution: Pick<PythonDistribution, 'packages'>, name: string) {
  const entry = distribution.packages.get(name);
  if (entry === undefined) {
    throw new Error(`Pyodide ${PYODIDE_VERSION}'s catalog has no package ${name}.`);
  }
  return entry;
}
