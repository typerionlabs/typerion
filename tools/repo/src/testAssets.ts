/*
 * Fills the test asset cache: each language engine's pinned files, checked against the hashes the
 * product pins, so a test run loads them from this machine instead of a CDN. Only this script reaches
 * the network. It keeps a file already in the cache when its hash still matches, and writes a manifest
 * of every file with its address, hash and size.
 */

import {mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {dirname, join} from 'node:path';

import type {PythonDistribution} from '@typerionlabs/python';
import {
  PYODIDE_CORE_FILES,
  PYODIDE_URL,
  PYODIDE_VERSION,
  readPyodideDistribution
} from '@typerionlabs/python/distribution';
import {computeSha256} from '@typerionlabs/python/hash';

/*
 * Types.
 */

/** One pinned file, by its name under its engine's folder, with the hash and encoding its pin uses. */
type PinnedAsset = ReturnType<typeof listPyodideAssets>[number];

/** What the manifest says of a file the cache holds. */
type CachedAsset = {
  readonly path: string;
  readonly url: string;
  readonly sha256: string;
  readonly bytes: number;
};

/*
 * Constants.
 */

/** Where the cache lives, unless `TYPERION_TEST_ASSETS` names another folder. */
const DEFAULT_ROOT = join(homedir(), '.cache', 'typerion-test-assets');

const ROOT_VARIABLE = 'TYPERION_TEST_ASSETS';

/** The packages the tests load from Pyodide's catalog. Each brings the packages it depends on. */
const TEST_PYTHON_PACKAGES = ['matplotlib', 'micropip', 'numpy', 'pandas', 'polars', 'pyodide-http', 'six'];

const MANIFEST = 'manifest.json';

const BYTES_PER_MB = 1_000_000;

/*
 * Script.
 */

if (import.meta.main) {
  const root = readAssetsRoot(process.env);
  const folder = `pyodide@${PYODIDE_VERSION}`;
  const distribution = await readPyodideDistribution(fetch);
  const cached = await fillFolder(
    join(root, folder),
    folder,
    listPyodideAssets(distribution, TEST_PYTHON_PACKAGES)
  );
  await writeFile(join(root, MANIFEST), `${JSON.stringify(cached, undefined, 2)}\n`);
  const total = cached.reduce((sum, asset) => sum + asset.bytes, 0);
  console.log(`${cached.length} files, ${(total / BYTES_PER_MB).toFixed(1)} MB, in ${root}`);
}

/*
 * Helpers.
 */

/** The cache's folder: `TYPERION_TEST_ASSETS` when set, else the default under the home folder. */
export function readAssetsRoot(env: NodeJS.ProcessEnv): string {
  const given = env[ROOT_VARIABLE];
  return given === undefined || given === '' ? DEFAULT_ROOT : given;
}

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

/** @sideEffect Downloads each file the folder lacks or holds with another hash, and writes it there. */
async function fillFolder(
  path: string,
  folder: string,
  assets: readonly PinnedAsset[]
): Promise<readonly CachedAsset[]> {
  await mkdir(path, {recursive: true});
  const cached: CachedAsset[] = [];
  for (const asset of assets) {
    const bytes = await readPinnedAsset(join(path, asset.name), asset);
    cached.push({
      path: `${folder}/${asset.name}`,
      url: asset.url,
      sha256: asset.sha256,
      bytes: bytes.byteLength
    });
  }
  return cached;
}

/**
 * The asset's bytes, from the cache when they still match its pin, else from its address.
 * @sideEffect Downloads the file and writes it to `path` when the cache lacks it.
 * @throws When the downloaded bytes aren't the pinned file.
 */
async function readPinnedAsset(path: string, asset: PinnedAsset): Promise<Uint8Array<ArrayBuffer>> {
  const kept = await readFile(path).catch(() => undefined);
  if (kept !== undefined && (await computeSha256(new Uint8Array(kept), asset.encoding)) === asset.sha256) {
    return new Uint8Array(kept);
  }
  const response = await fetch(asset.url);
  if (!response.ok) {
    throw new Error(`${asset.url} didn't download: the server answered ${response.status}.`);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  const actual = await computeSha256(bytes, asset.encoding);
  if (actual !== asset.sha256) {
    throw new Error(`${asset.url} isn't the file Typerion pinned: its SHA-256 is ${actual}.`);
  }
  // Written beside its place, then moved, so an interrupted run never leaves half a file.
  await mkdir(dirname(path), {recursive: true});
  await writeFile(`${path}.partial`, bytes);
  await rename(`${path}.partial`, path);
  return bytes;
}

function collectDependencies(
  distribution: Pick<PythonDistribution, 'packages'>,
  names: readonly string[]
): Set<string> {
  const seen = new Set<string>();
  const waiting = [...names];
  for (let name = waiting.pop(); name !== undefined; name = waiting.pop()) {
    if (!seen.has(name)) {
      seen.add(name);
      waiting.push(...readPackage(distribution, name).depends);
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
