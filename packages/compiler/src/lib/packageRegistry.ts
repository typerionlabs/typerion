import {readPyodideDistribution} from '@typerionlabs/python/distribution';
import {normalizePythonPackageName} from '@typerionlabs/python/names';
import ky from 'ky';
import * as v from 'valibot';

/*
 * Constants.
 */

const REQUEST_MS = 30_000;
const STABLE_VERSION = /^\d+(\.\d+)*$/;
const NPM_NAME = /^(?:@[A-Za-z0-9._-]+\/)?[A-Za-z0-9._-]+$/;
const PYPI_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$/;
const REGISTRY_NAMES = {npm: 'npm', pypi: 'PyPI'} as const;
/** The status both registries answer for a name they don't hold, which is most often a misspelling. */
const NOT_FOUND_STATUS = 404;

/*
 * Schemas.
 */

const npmListingSchema = v.object({versions: v.array(v.object({version: v.string()}))});
const pypiListingSchema = v.object({releases: v.record(v.string(), v.array(v.unknown()))});

/*
 * Helpers.
 */

/**
 * Normalizes a package identity and refuses runtime-owned Python packages before offering a pin.
 * @sideEffect Requests registry metadata and, for Python, its verified bundled catalog.
 */
export async function findPackageVersions(
  source: 'npm' | 'pypi',
  input: string,
  fetchFile: typeof fetch = fetch
): Promise<{readonly name: string; readonly versions: readonly string[]}> {
  const name = source === 'pypi' ? normalizePythonPackageName(input.trim()) : input.trim();
  const pattern = source === 'npm' ? NPM_NAME : PYPI_NAME;
  if (!pattern.test(name) || name === '.' || name === '..') {
    throw new Error('Enter a package name, without a version or import path.');
  }
  if (source === 'pypi') {
    const distribution = await readPyodideDistribution(fetchFile);
    for (const included of distribution.packages.values()) {
      if (normalizePythonPackageName(included.name) !== name) {
        continue;
      }
      throw new Error(
        `${included.name} ${included.version} comes with Typerion's Python, so its version changes only with Python.`
      );
    }
  }
  return {name, versions: await listPackageVersions(source, name, fetchFile)};
}

/** @sideEffect Requests stable releases from jsDelivr or PyPI without retries. */
export async function listPackageVersions(
  source: 'npm' | 'pypi',
  name: string,
  fetchFile: typeof fetch = fetch
): Promise<readonly string[]> {
  const origin = source === 'npm' ? 'https://data.jsdelivr.com/v1/packages/npm/' : 'https://pypi.org/pypi/';
  const path = source === 'npm' ? encodeURIComponent(name) : `${encodeURIComponent(name)}/json`;
  const client = ky.create({fetch: fetchFile, retry: 0, timeout: REQUEST_MS, throwHttpErrors: false});
  try {
    const response = await client.get(`${origin}${path}`);
    if (response.status === NOT_FOUND_STATUS) {
      throw new PackageRegistryError(`${REGISTRY_NAMES[source]} has no package named ${name}.`);
    }
    if (!response.ok) {
      throw new Error(`The registry answered HTTP ${response.status}.`);
    }
    const body: unknown = await response.json();
    const versions = readVersions(source, body);
    const stable = [...new Set(versions.filter(version => STABLE_VERSION.test(version)))].toSorted(
      compareVersions
    );
    if (stable.length === 0) {
      throw new PackageRegistryError(`${name} has no stable release on ${REGISTRY_NAMES[source]}.`);
    }
    return stable;
  } catch (cause) {
    if (cause instanceof PackageRegistryError) {
      throw cause;
    }
    const reason = cause instanceof Error ? cause.message : String(cause);
    throw new PackageRegistryError(`Could not list versions of ${name}. ${reason}`, {cause});
  }
}

class PackageRegistryError extends Error {}

function readVersions(source: 'npm' | 'pypi', body: unknown): readonly string[] {
  if (source === 'npm') {
    const parsed = v.safeParse(npmListingSchema, body);
    if (parsed.success) {
      return parsed.output.versions.map(entry => entry.version);
    }
  } else {
    const parsed = v.safeParse(pypiListingSchema, body);
    if (parsed.success) {
      return Object.entries(parsed.output.releases).flatMap(([version, files]) =>
        files.length > 0 ? [version] : []
      );
    }
  }
  throw new Error('The registry returned invalid release metadata.');
}

function compareVersions(left: string, right: string): number {
  const leftParts = left.split('.').map(Number);
  const rightParts = right.split('.').map(Number);
  for (let index = 0; index < Math.max(leftParts.length, rightParts.length); index += 1) {
    const difference = (rightParts[index] ?? 0) - (leftParts[index] ?? 0);
    if (difference !== 0) {
      return difference;
    }
  }
  return 0;
}
