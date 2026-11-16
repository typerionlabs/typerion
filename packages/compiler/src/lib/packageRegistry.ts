import ky from 'ky';
import * as v from 'valibot';

/*
 * Constants.
 */

const REQUEST_MS = 30_000;
const STABLE_VERSION = /^\d+(\.\d+)*$/;

/*
 * Schemas.
 */

const npmListingSchema = v.object({versions: v.array(v.object({version: v.string()}))});
const pypiListingSchema = v.object({releases: v.record(v.string(), v.array(v.unknown()))});

/*
 * Helpers.
 */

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
    if (!response.ok) {
      throw new Error(`The registry answered HTTP ${response.status}.`);
    }
    const body: unknown = await response.json();
    const versions = readVersions(source, body);
    const stable = [...new Set(versions.filter(version => STABLE_VERSION.test(version)))].toSorted(
      compareVersions
    );
    if (stable.length === 0) {
      throw new Error('The registry lists no stable releases.');
    }
    return stable;
  } catch (cause) {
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
