import type {Lock, LockEntry} from '@typerionlabs/format';

import {sha256} from '#/archive.ts';
import type {Table} from '#/metadata.ts';
import {download, readManifest, validateName, validateVersion, versionsInManifest} from '#/mirror.ts';
import {inspectRock, readRock, type Rock} from '#/rock.ts';
import type {FetchFile, PinnedFileStore} from '#/types.ts';
import {matchesVersion} from '#/versions.ts';

export {listLuaPackageVersions} from '#/mirror.ts';
export type {FetchFile, PinnedFileStore} from '#/types.ts';

/*
 * Types.
 */

export type LuaPackagePin = {
  readonly name: string;
  readonly version: string;
  readonly sha256: string;
  readonly lua: NonNullable<LockEntry['lua']>;
};
export type LuaPackageEnvironment = readonly LuaPackagePin[];
export type LuaPackagePolicy = 'resolve' | 'locked';
export type LuaPackageResolution = {
  readonly packages: Readonly<Record<string, LockEntry>>;
  readonly resolved: Readonly<Record<string, LockEntry>>;
  readonly environment: LuaPackageEnvironment;
  readonly sources: readonly {readonly name: string; readonly source: string}[];
};

type Requirement = {name: string; constraints: readonly string[]};
type Root = Requirement & {entry: LockEntry};

/*
 * Constants.
 */
const DIGEST = /^[a-f0-9]{64}$/;
const encoder = new TextEncoder();
const LUA_VERSION = '5.4';

class LuaResolutionError extends Error {}

/** @sideEffect Downloads each pinned archive that `store` doesn't hold intact, and saves it there. */
export async function loadLuaPackageFiles(
  environment: LuaPackageEnvironment,
  fetchFile: FetchFile = fetch,
  store?: PinnedFileStore
): Promise<ReadonlyMap<string, string>> {
  const modules = new Map<string, string>();
  const versions = new Map(environment.map(pin => [pin.name, pin.version]));
  versions.set('lua', LUA_VERSION);
  for (const pin of environment) {
    validatePin(pin);
    const bytes = await readPinnedRock(pin, fetchFile, store);
    const rock = await inspectRock(pin.name, pin.version, bytes, pin.sha256);
    validateRockLock(pin, rock);
    validateRockRequirements(rock, versions);
    addRockModules(modules, rock);
  }
  return modules;
}

/** `store` keeps archives the lock pins, so a locked notebook resolves without downloading them again. */
export function createLuaPackageResolver(
  fetchFile: FetchFile = fetch,
  store?: PinnedFileStore
): {
  prepare(
    lock: Pick<Lock, 'packages' | 'resolved'>,
    policy?: LuaPackagePolicy
  ): Promise<LuaPackageResolution>;
} {
  const responses = new Map<string, Promise<Response>>();
  const cachedFetch: FetchFile = async (input, init) => {
    const key = input instanceof Request ? input.url : String(input);
    const existing = responses.get(key);
    if (existing) {
      return (await existing).clone();
    }
    const pending = fetchFile(input, init);
    responses.set(key, pending);
    try {
      const response = await pending;
      if (!response.ok) {
        responses.delete(key);
      }
      return response.clone();
    } catch (error) {
      responses.delete(key);
      throw error;
    }
  };
  const rocks = new Map<string, Promise<Rock>>();
  async function rock(name: string, version: string): Promise<Rock> {
    const key = `${name}@${version}`;
    const existing = rocks.get(key);
    if (existing) {
      return existing;
    }
    const pending = readRock(name, version, cachedFetch);
    rocks.set(key, pending);
    try {
      return await pending;
    } catch (error) {
      rocks.delete(key);
      throw error;
    }
  }
  async function prepare(
    lock: Pick<Lock, 'packages' | 'resolved'>,
    policy: LuaPackagePolicy = 'resolve'
  ): Promise<LuaPackageResolution> {
    const requested = lock.packages.luarocks ?? {};
    const previous = lock.resolved.luarocks ?? {};
    const roots = sortedEntries(requested).map(([name, entry]) => {
      validateName(name);
      return {name, constraints: requirement(`${name} ${entry.version}`).constraints, entry};
    });
    const hasUnchangedRoots = rootsUnchanged(roots, previous);
    if (
      policy === 'locked' &&
      (!hasUnchangedRoots || (roots.length === 0 && Object.keys(previous).length > 0))
    ) {
      throw new Error(
        'The published notebook has an incomplete or inconsistent LuaRocks lock. Its author must pin and publish its packages again.'
      );
    }
    if (roots.length === 0) {
      return {packages: {}, resolved: {}, environment: [], sources: []};
    }
    if (hasUnchangedRoots) {
      return loadSavedResolution(requested, previous, roots, cachedFetch, store);
    }
    const manifest = await readManifest(cachedFetch);
    const requirements = roots.map(root => ({name: root.name, constraints: root.constraints}));
    const selected = await solve(requirements, new Map(), manifest, rock);
    return resolveSelected(roots, selected, cachedFetch, store);
  }
  return {prepare};
}

async function resolveSelected(
  roots: readonly Root[],
  selected: ReadonlyMap<string, Rock>,
  cachedFetch: FetchFile,
  store: PinnedFileStore | undefined
): Promise<LuaPackageResolution> {
  const entries: Record<string, LockEntry> = Object.create(null) as Record<string, LockEntry>;
  for (const [name, selectedRock] of selected) {
    entries[name] = {
      version: selectedRock.version,
      sha256: selectedRock.sha256,
      lua: {modules: selectedRock.modules, files: selectedRock.files}
    };
  }
  const digest = await closureDigest(entries);
  const packages: Record<string, LockEntry> = Object.create(null) as Record<string, LockEntry>;
  for (const root of roots) {
    const selectedRoot = entries[root.name]!;
    if (root.entry.sha256 !== undefined && root.entry.sha256 !== selectedRoot.sha256) {
      throw new Error(`LuaRocks ${root.name} archive SHA-256 does not match the requested pin.`);
    }
    packages[root.name] = {...root.entry, sha256: selectedRoot.sha256, lua: selectedRoot.lua};
    entries[root.name] = {...selectedRoot, isRoot: true, closureSha256: digest};
  }
  const environment = environmentFor(entries);
  const loaded = await loadLuaPackageFiles(environment, cachedFetch, store);
  return {
    packages,
    resolved: entries,
    environment,
    sources: [...loaded].map(([name, source]) => ({name, source}))
  };
}

/*
 * Helpers.
 */

/**
 * A stored archive counts only when its bytes match the pin. Anything else is downloaded again.
 * @sideEffect Reads `store`, may download the archive, and saves a verified download to `store`.
 */
async function readPinnedRock(
  pin: LuaPackagePin,
  fetchFile: FetchFile,
  store: PinnedFileStore | undefined
): Promise<Uint8Array> {
  const stored = await store?.read(pin.sha256);
  if (stored !== undefined && (await sha256(stored)) === pin.sha256) {
    return stored;
  }
  const bytes = await download(`${pin.name}-${pin.version}.src.rock`, fetchFile);
  if ((await sha256(bytes)) !== pin.sha256) {
    throw new Error(`LuaRocks ${pin.name} ${pin.version} archive SHA-256 does not match the lock.`);
  }
  await store?.write(pin.sha256, bytes);
  return bytes;
}

function validateRockLock(pin: LuaPackagePin, rock: Rock): void {
  for (const [path, expected] of Object.entries(pin.lua.files)) {
    if (rock.files[path] !== expected) {
      throw new Error(`LuaRocks ${pin.name} ${pin.version} file ${path} SHA-256 does not match the lock.`);
    }
  }
  if (
    JSON.stringify(sortedEntries(rock.files)) !== JSON.stringify(sortedEntries(pin.lua.files)) ||
    JSON.stringify(sortedEntries(rock.modules)) !== JSON.stringify(sortedEntries(pin.lua.modules))
  ) {
    throw new Error(
      `LuaRocks ${pin.name} ${pin.version} installed files or module providers do not match the lock.`
    );
  }
}

function addRockModules(modules: Map<string, string>, rock: Rock): void {
  for (const [name, path] of Object.entries(rock.modules)) {
    if (modules.has(name)) {
      throw new Error(`LuaRocks module ${name} is provided by more than one package.`);
    }
    modules.set(name, rock.sources.get(path)!);
  }
}

function rootsUnchanged(roots: readonly Root[], previous: Readonly<Record<string, LockEntry>>): boolean {
  const oldRoots = Object.entries(previous)
    .filter(([, entry]) => entry.isRoot)
    .map(([name]) => name)
    .toSorted();
  return (
    JSON.stringify(oldRoots) === JSON.stringify(roots.map(root => root.name).toSorted()) &&
    roots.every(root => {
      const old = previous[root.name];
      return (
        old !== undefined &&
        old.sha256 !== undefined &&
        root.entry.sha256 === old.sha256 &&
        satisfies(old.version, root.constraints)
      );
    })
  );
}

async function loadSavedResolution(
  requested: Readonly<Record<string, LockEntry>>,
  previous: Readonly<Record<string, LockEntry>>,
  roots: readonly Root[],
  cachedFetch: FetchFile,
  store: PinnedFileStore | undefined
): Promise<LuaPackageResolution> {
  if (roots.some(root => JSON.stringify(root.entry.lua) !== JSON.stringify(previous[root.name]?.lua))) {
    throw new Error('The saved LuaRocks root metadata does not match the resolved lock.');
  }
  const environment = environmentFor(previous);
  const digest = await closureDigest(previous);
  if (roots.some(root => previous[root.name]?.closureSha256 !== digest)) {
    throw new Error('The saved LuaRocks closure SHA-256 does not match the lock.');
  }
  const loaded = await loadLuaPackageFiles(environment, cachedFetch, store);
  return {
    packages: requested,
    resolved: previous,
    environment,
    sources: [...loaded].map(([name, source]) => ({name, source}))
  };
}

async function solve(
  pending: readonly Requirement[],
  selected: ReadonlyMap<string, Rock>,
  manifest: Table,
  rock: (name: string, version: string) => Promise<Rock>
): Promise<ReadonlyMap<string, Rock>> {
  const [current, ...rest] = pending;
  if (!current) {
    return selected;
  }
  if (current.name === 'lua') {
    if (!satisfies(LUA_VERSION, current.constraints)) {
      throw new Error(
        `LuaRocks requires Lua ${current.constraints.join(', ')}, but the browser provides Lua 5.4.`
      );
    }
    return solve(rest, selected, manifest, rock);
  }
  const existing = selected.get(current.name);
  if (existing) {
    if (!satisfies(existing.version, current.constraints)) {
      throw new Error(`LuaRocks dependency conflict for ${current.name}: ${current.constraints.join(', ')}.`);
    }
    return solve(rest, selected, manifest, rock);
  }
  return selectCandidate(current, rest, selected, manifest, rock);
}

async function selectCandidate(
  current: Requirement,
  rest: readonly Requirement[],
  selected: ReadonlyMap<string, Rock>,
  manifest: Table,
  rock: (name: string, version: string) => Promise<Rock>
): Promise<ReadonlyMap<string, Rock>> {
  const versions = versionsInManifest(manifest, current.name).filter(version =>
    satisfies(version, current.constraints)
  );
  if (versions.length === 0) {
    throw new Error(`No source rock satisfies LuaRocks ${current.name} ${current.constraints.join(', ')}.`);
  }
  const errors: {message: string; failure: LuaResolutionError | undefined}[] = [];
  for (const version of versions) {
    try {
      const candidate = await rock(current.name, version);
      const next = new Map(selected);
      next.set(current.name, candidate);
      return await solve([...candidate.dependencies.map(requirement), ...rest], next, manifest, rock);
    } catch (error) {
      errors.push({
        message: `${version}: ${error instanceof Error ? error.message : String(error)}`,
        failure: error instanceof LuaResolutionError ? error : undefined
      });
    }
  }
  const failedDependency = errors.findLast(error => error.failure !== undefined)?.failure;
  if (failedDependency !== undefined) {
    throw failedDependency;
  }
  throw new LuaResolutionError(
    `Could not resolve LuaRocks ${current.name}: ${errors.map(error => error.message).join('; ')}`
  );
}

function requirement(input: string): Requirement {
  const match = /^\s*([a-zA-Z0-9][a-zA-Z0-9._-]*)\s*(.*?)\s*$/.exec(input);
  if (!match) {
    throw new Error(`Invalid LuaRocks dependency: ${input}`);
  }
  const name = match[1]!.toLowerCase();
  validateName(name);
  const remainder = match[2]!;
  const constraints =
    remainder === '' || remainder === '*' ? [] : remainder.split(',').map(item => item.trim());
  for (const item of constraints) {
    matchesVersion(LUA_VERSION, item);
  }
  return {name, constraints};
}

function satisfies(version: string, constraints: readonly string[]): boolean {
  return constraints.every(constraint => matchesVersion(version, constraint));
}

function sortedEntries<T>(record: Readonly<Record<string, T>>): [string, T][] {
  return Object.entries(record).toSorted(([a], [b]) => (a < b ? -1 : Number(a > b)));
}

async function closureDigest(entries: Readonly<Record<string, LockEntry>>): Promise<string> {
  const stable = sortedEntries(entries).map(([name, entry]) => [
    name,
    entry.version,
    entry.sha256,
    sortedEntries(entry.lua!.modules),
    sortedEntries(entry.lua!.files)
  ]);
  return sha256(encoder.encode(JSON.stringify(stable)));
}

function validateRockRequirements(rock: Rock, versions: ReadonlyMap<string, string>): void {
  for (const input of rock.dependencies) {
    const dependency = requirement(input);
    const version = versions.get(dependency.name);
    if (version === undefined || !satisfies(version, dependency.constraints)) {
      throw new Error(
        `LuaRocks ${rock.name} requires ${input}, which the locked environment does not provide.`
      );
    }
  }
}

function validatePin(pin: LuaPackagePin): void {
  validateName(pin.name);
  validateVersion(pin.version);
  if (
    !DIGEST.test(pin.sha256) ||
    !pin.lua ||
    typeof pin.lua.files !== 'object' ||
    typeof pin.lua.modules !== 'object' ||
    Object.keys(pin.lua.modules).length === 0
  ) {
    throw new Error(`LuaRocks ${pin.name} has an incomplete package lock.`);
  }
  validateLockedFiles(pin);
  validateLockedModules(pin);
}

function validateLockedFiles(pin: LuaPackagePin): void {
  for (const [path, digest] of Object.entries(pin.lua.files)) {
    if (
      !DIGEST.test(digest) ||
      !path ||
      path.startsWith('/') ||
      path.includes('\\') ||
      path.split('/').some(part => part === '..' || part === '.')
    ) {
      throw new Error(`LuaRocks ${pin.name} has an invalid locked file ${path}.`);
    }
  }
}

function validateLockedModules(pin: LuaPackagePin): void {
  for (const [name, path] of Object.entries(pin.lua.modules)) {
    if (!name || !path.endsWith('.lua') || !Object.hasOwn(pin.lua.files, path)) {
      throw new Error(`LuaRocks ${pin.name} has an invalid locked module ${name}.`);
    }
  }
}

function environmentFor(entries: Readonly<Record<string, LockEntry>>): LuaPackageEnvironment {
  return sortedEntries(entries).map(([name, entry]) => {
    if (!entry.sha256 || !entry.lua) {
      throw new Error(`LuaRocks ${name} has an incomplete package lock.`);
    }
    const pin = {name, version: entry.version, sha256: entry.sha256, lua: entry.lua};
    validatePin(pin);
    return pin;
  });
}
