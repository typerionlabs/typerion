import ky from 'ky';
import * as v from 'valibot';

import {parseMetadata, table, type Table} from '#/metadata.ts';
import type {FetchFile} from '#/types.ts';
import {compareVersions} from '#/versions.ts';

/*
 * Constants.
 */

const MIRRORS = [
  'https://cdn.jsdelivr.net/gh/rocks-moonscript-org/moonrocks-mirror@master/',
  'https://raw.githubusercontent.com/rocks-moonscript-org/moonrocks-mirror/master/'
];
const NAME = /^[a-z0-9][a-z0-9._-]*$/;
const VERSION = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
const REQUEST_TIMEOUT_MS = 30_000;
const MISSING_STATUSES: ReadonlySet<number> = new Set([404, 410]);
const ARTIFACT_SCHEMA = v.object({arch: v.string()});

class LuaRocksNetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LuaRocksNetworkError';
  }
}

export function validateName(name: string): void {
  if (!NAME.test(name)) {
    throw new Error(`Invalid LuaRocks package name: ${name}`);
  }
}

export function validateVersion(version: string): void {
  if (!VERSION.test(version)) {
    throw new Error(`Invalid LuaRocks package version: ${version}`);
  }
}

export async function download(path: string, fetchFile: FetchFile): Promise<Uint8Array> {
  const client = ky.create({fetch: fetchFile, retry: 0, timeout: REQUEST_TIMEOUT_MS, throwHttpErrors: false});
  const failures: {readonly reason: string; readonly isMissing: boolean}[] = [];
  for (const base of MIRRORS) {
    try {
      const response = await client.get(`${base}${path}`);
      if (response.ok) {
        return new Uint8Array(await response.arrayBuffer());
      }
      failures.push({
        reason: `${base}: HTTP ${response.status}`,
        isMissing: MISSING_STATUSES.has(response.status)
      });
    } catch (error) {
      failures.push({
        reason: `${base}: ${error instanceof Error ? error.message : String(error)}`,
        isMissing: false
      });
    }
  }
  const message = `Could not download LuaRocks ${path}: ${failures.map(failure => failure.reason).join('; ')}`;
  // A mirror that answered "not found" means the file is missing, not that LuaRocks was unreachable.
  if (failures.some(failure => failure.isMissing)) {
    throw new Error(message);
  }
  throw new LuaRocksNetworkError(message);
}

export async function readManifest(fetchFile: FetchFile): Promise<Table> {
  const bytes = await download('manifest-5.4', fetchFile);
  return table(parseMetadata(new TextDecoder().decode(bytes)).repository, 'manifest repository');
}

export function versionsInManifest(manifest: Table, name: string): string[] {
  validateName(name);
  const value = manifest[name];
  if (value === undefined) {
    return [];
  }
  return Object.entries(table(value, `versions for ${name}`))
    .filter(([, entries]) =>
      Object.values(table(entries, `artifacts for ${name}`)).some(entry => {
        const parsed = v.safeParse(ARTIFACT_SCHEMA, entry);
        if (!parsed.success) {
          throw new Error(`Invalid LuaRocks manifest artifact for ${name}.`, {cause: parsed.issues});
        }
        return parsed.output.arch === 'src';
      })
    )
    .map(([version]) => version)
    .toSorted((a, b) => compareVersions(b, a));
}

export async function listLuaPackageVersions(
  name: string,
  fetchFile: FetchFile = fetch
): Promise<readonly string[]> {
  const manifest = await readManifest(fetchFile);
  if (!Object.hasOwn(manifest, name)) {
    throw new Error(`LuaRocks has no package named ${name}.`);
  }
  return versionsInManifest(manifest, name);
}
