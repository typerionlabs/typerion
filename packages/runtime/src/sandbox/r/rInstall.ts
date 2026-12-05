/*
 * Installs the CRAN packages an R cell uses, from webR's build of CRAN, into this webR. Each archive is
 * read here, hashed, and checked against the notebook's pin before R sees a byte of it, so a package
 * runs only as the bytes the lock holds, and a package with no hash yet gets one for the lock to keep.
 * What a package needs is read from its own checked archive, never from the repository's index, which
 * names only the version a package with no pin installs at.
 */

import {listRPackages} from '@typerionlabs/format/cells';
import {describePackageFailure} from '@typerionlabs/format/package-failure';

import {readArchiveText, readPinnedArchive, readVfsIndex} from '#/sandbox/r/rArchives.ts';
import type {ArchiveSource, VfsIndex} from '#/sandbox/r/rArchives.ts';
import {
  describeMissing,
  gunzip,
  listArchiveNames,
  PACKAGE_INDEX_URL,
  R_RELEASE,
  readDescription,
  readPackageIndex,
  REPO_URL
} from '#/sandbox/r/rPackages.ts';
import type {PackageIndex} from '#/sandbox/r/rPackages.ts';
import type {WebR} from '#/sandbox/r/webR.ts';
import type {LanePackages} from '#/sandbox/workerLane.ts';
import type {MissingPackage, PackagePin, RunLoading} from '#/schemas/messages.ts';

/*
 * Types.
 */

/** An archive's bytes with their SHA-256, or why there are none, in R's words. */
type ReadArchive = {readonly bytes: ArrayBuffer; readonly sha256: string} | {readonly error: string};

/** A package this webR installed: what the lock pins, and what the package needs. */
type InstalledPackage = LanePackages[string] & {readonly needs: readonly string[]};

/**
 * Whether the lock pins every package the cell uses with a hash, so it must pin what they need too, or
 * leaves some to install at the repository's version and be pinned after.
 */
type LockMode = 'locked' | 'open';

/** A package to install, and the package that needs it, when a cell doesn't use it itself. */
type Wanted = {readonly name: string; readonly neededBy: string | undefined};

type InstallFailure = {readonly error: string; readonly isIndexFailure?: true};

/*
 * Constants.
 */

const NOT_FOUND = 404;

/*
 * Script.
 */

/** The repository's index, read once, when a package with no pin first needs it. */
const loaded: {index: Promise<PackageIndex> | undefined} = {index: undefined};

/** Each package this webR has installed, by name. */
const installedPackages = new Map<string, InstalledPackage>();

/*
 * Helpers.
 */

/** Keeps a package-scoped exception's identity without changing its native diagnostic. */
export class RPackageInstallError extends Error {
  readonly package: MissingPackage;
  /** What the run installed before this package failed, which stays in webR for the lock to pin. */
  readonly installed: LanePackages;
  /** The bytes of the archives in `installed`. */
  readonly bytes: number;

  constructor(name: string, cause: unknown, installed: LanePackages = {}, bytes = 0) {
    super(cause instanceof Error ? cause.message : String(cause), {cause});
    this.package = {ecosystem: 'cran', name};
    this.installed = installed;
    this.bytes = bytes;
  }
}

/**
 * Installs each package the cell uses, and every package they need, that this webR doesn't have at
 * its pin, each at its pin or else at the version the repository serves now. When the lock pins every
 * package the cell uses with a hash, it must pin what they need too, so nothing installs unchecked.
 * @sideEffect Downloads archives, and mounts or unpacks each into R's library.
 * @returns What this run installed, and why a package can't run, in R's words, when one can't.
 */
export async function installRPackages(
  webR: WebR,
  source: string,
  pins: Readonly<Record<string, PackagePin>>,
  store?: string,
  onLoading?: (loading: RunLoading) => void
): Promise<{
  readonly installed: LanePackages;
  /** The bytes of every archive this run downloaded and installed. */
  readonly bytes: number;
  readonly error: string | undefined;
  readonly package?: MissingPackage;
}> {
  const used = listRPackages(source);
  const lockMode: LockMode = used.every(name => pins[name]?.sha256 !== undefined) ? 'locked' : 'open';
  const installed: LanePackages = {};
  const requested = used.filter(name => {
    const had = installedPackages.get(name);
    return had === undefined || !checkMeetsPin(had, pins[name]);
  });
  if (requested.length > 0) {
    onLoading?.({phase: 'packages', names: requested});
  }
  const progress = {installed: 0};
  // `let` for the bytes the run has downloaded so far, which each new archive adds to.
  let bytes = 0;
  const wanted: Wanted[] = used.map(name => ({name, neededBy: undefined}));
  const seen = new Set(used);
  // A work list, since each package names what it needs only once its archive is read.
  for (let next = wanted.shift(); next !== undefined; next = wanted.shift()) {
    const done = await installPackage(webR, next, pins, lockMode, store, phase => {
      onLoading?.({phase, name: next.name, installed: progress.installed});
    }).catch((error: unknown) => {
      throw readRunFailure(error, installed, bytes);
    });
    if ('error' in done) {
      return done.isIndexFailure
        ? {installed, bytes, error: done.error}
        : {installed, bytes, error: done.error, package: {ecosystem: 'cran', name: next.name}};
    }
    if (done.isNew) {
      progress.installed += 1;
      installed[next.name] = {
        version: done.package.version,
        sha256: done.package.sha256,
        needs: done.package.needs
      };
      bytes += done.bytes;
    }
    const unseen = done.package.needs.filter(needed => !seen.has(needed));
    for (const needed of unseen) {
      seen.add(needed);
      wanted.push({name: needed, neededBy: next.name});
    }
  }
  return {installed, bytes, error: undefined};
}

/**
 * One package, as this webR has it at its pin already, or as installed now from its checked archive.
 * @sideEffect Downloads the package's archive, and mounts or unpacks it into R's library.
 */
async function installPackage(
  webR: WebR,
  {name, neededBy}: Wanted,
  pins: Readonly<Record<string, PackagePin>>,
  lockMode: LockMode,
  store: string | undefined,
  onPhase: (phase: 'archive-download' | 'archive-install') => void
): Promise<
  {readonly package: InstalledPackage; readonly isNew: boolean; readonly bytes: number} | InstallFailure
> {
  const pin = pins[name];
  const had = installedPackages.get(name);
  if (had !== undefined && checkMeetsPin(had, pin)) {
    return {package: had, isNew: false, bytes: 0};
  }
  const version = await readWantedVersion({name, neededBy}, pin, lockMode);
  if (typeof version !== 'string') {
    return version;
  }
  return installCheckedArchive(webR, name, version, pin, store, onPhase);
}

/** @sideEffect Checks and mounts one archive, attributing exceptions only after its version is known. */
async function installCheckedArchive(
  webR: WebR,
  name: string,
  version: string,
  pin: PackagePin | undefined,
  store: string | undefined,
  onPhase: (phase: 'archive-download' | 'archive-install') => void
): Promise<
  {readonly package: InstalledPackage; readonly isNew: boolean; readonly bytes: number} | InstallFailure
> {
  try {
    onPhase('archive-download');
    const checked = await readCheckedArchive(name, version, pin, store);
    if ('error' in checked) {
      return checked;
    }
    onPhase('archive-install');
    await placeArchive(webR, {name, version, ...checked});
    const placed = {version, sha256: checked.sha256, needs: checked.needs};
    installedPackages.set(name, placed);
    return {package: placed, isNew: true, bytes: checked.bytes.byteLength};
  } catch (cause) {
    throw new RPackageInstallError(name, cause);
  }
}

/**
 * A package's archive, checked against its pin, inflated, and holding the package and version it's
 * named for, with what the package needs.
 * @sideEffect Downloads the archive.
 */
async function readCheckedArchive(
  name: string,
  version: string,
  pin: PackagePin | undefined,
  store: string | undefined
): Promise<
  | {
      readonly bytes: ArrayBuffer;
      readonly sha256: string;
      readonly tar: Uint8Array;
      readonly vfsIndex: VfsIndex | undefined;
      readonly needs: readonly string[];
    }
  | {readonly error: string}
> {
  const archive = await readArchive(name, version, pin, store);
  if ('error' in archive) {
    return archive;
  }
  const tar = await gunzip(archive.bytes);
  const vfsIndex = readVfsIndex(tar);
  const description = readDescription(readArchiveText(tar, vfsIndex, name, 'DESCRIPTION') ?? '');
  if (description.name !== name || !checkIsSameVersion(description.version, version)) {
    return {error: `Error: the archive of ${name} ${version} holds another package, so it doesn't install.`};
  }
  return {...archive, tar, vfsIndex, needs: description.needs};
}

/**
 * The version a package installs at: its pin's, or for a package with no pin, the one the repository
 * serves, unless the lock pins every package the cell uses, and so must pin this one too.
 * @sideEffect Downloads the repository's index on first use.
 */
async function readWantedVersion(
  {name, neededBy}: Wanted,
  pin: PackagePin | undefined,
  lockMode: LockMode
): Promise<string | InstallFailure> {
  if (lockMode === 'locked' && pin?.sha256 === undefined) {
    return {error: describeUnpinned(name, neededBy)};
  }
  return pin?.version ?? readServedVersion(name, neededBy);
}

/**
 * The version the repository serves of a package with no pin.
 * @sideEffect Downloads the repository's index on first use.
 */
async function readServedVersion(
  name: string,
  neededBy: string | undefined
): Promise<string | InstallFailure> {
  const index = await readIndex().catch(
    (error: unknown) =>
      `Error: webR's build of CRAN didn't send its list of packages: ${describeReason(error)}.`
  );
  if (typeof index === 'string') {
    return {error: index, isIndexFailure: true};
  }
  return index.get(name) ?? {error: describeMissing(name, neededBy)};
}

/**
 * A failed read is forgotten, so the next cell tries again.
 * @sideEffect Downloads the repository's index on first use.
 */
function readIndex(): Promise<PackageIndex> {
  loaded.index ??= fetchBytes(PACKAGE_INDEX_URL)
    .then(async bytes => readPackageIndex(new TextDecoder().decode(await gunzip(bytes))))
    .catch((error: unknown) => {
      loaded.index = undefined;
      throw error;
    });
  return loaded.index;
}

/**
 * A package's archive at `version` with its SHA-256: webR's build of CRAN first, under whichever name it
 * keeps the file, and the package store after, so the store's copy stands in for a file webR no longer
 * serves or serves changed. The first source whose bytes match the pin's hash wins.
 * @sideEffect Downloads the archive.
 */
async function readArchive(
  name: string,
  version: string,
  pin: PackagePin | undefined,
  store: string | undefined
): Promise<ReadArchive> {
  const label = `${name} ${version}`;
  // A store is trusted with nothing, so it is asked only for a file whose hash the lock holds.
  const hashedStore = pin?.sha256 === undefined ? undefined : store;
  const read = await readPinnedArchive(pin?.sha256, listArchiveSources(name, version, hashedStore));
  switch (read.kind) {
    case 'read': {
      return {bytes: read.bytes, sha256: read.sha256};
    }
    case 'failed': {
      return {error: read.error};
    }
    case 'changed': {
      return {
        error: describePackageFailure({
          name,
          version,
          source: "webR's build of CRAN",
          reason: describeChanged(label, hashedStore),
          recovery: 'change-pin'
        })
      };
    }
    case 'missing': {
      const served = await readIndex().then(
        index => index.get(name),
        () => undefined
      );
      return {
        error: describePackageFailure({
          name,
          version,
          source: "webR's build of CRAN",
          reason: describeUnserved(name, version, served, hashedStore),
          recovery: 'change-pin'
        })
      };
    }
  }
}

/**
 * Where an archive may be read from, in order: webR's build of CRAN under each name it may keep the
 * file by, then the store. A store that can't be reached counts as one without the file, so the error
 * the cell shows is webR's.
 */
function listArchiveSources(
  name: string,
  version: string,
  store: string | undefined
): readonly ArchiveSource[] {
  const webRSources = listArchiveNames(name, version).map((file): ArchiveSource => ({
    url: `${REPO_URL}${file}`,
    read: () =>
      fetchBytes(`${REPO_URL}${file}`).catch((error: unknown) => {
        if (error instanceof ArchiveMissing) {
          return undefined;
        }
        throw new Error(
          describePackageFailure({
            name,
            version,
            source: "webR's build of CRAN",
            reason: `${describeReason(error)}.`,
            recovery: 'run-cell'
          })
        );
      })
  }));
  if (store === undefined) {
    return webRSources;
  }
  const url = `${store.replace(/\/+$/, '')}/${R_RELEASE}/${name}_${version.replaceAll('-', '.')}.tgz`;
  return [...webRSources, {url, read: () => fetchBytes(url).catch(() => undefined)}];
}

/**
 * Puts a package's build in R's library. webR's builds index their own files, so one mounts whole, as
 * webR's own install mounts it, and a build without an index unpacks.
 * @sideEffect Mounts or writes the build in webR's file system.
 */
async function placeArchive(
  webR: WebR,
  archive: {
    readonly name: string;
    readonly version: string;
    readonly bytes: ArrayBuffer;
    readonly tar: Uint8Array;
    readonly vfsIndex: VfsIndex | undefined;
  }
): Promise<void> {
  const {name, version, bytes, tar, vfsIndex} = archive;
  const shelter = await new webR.Shelter();
  try {
    if (vfsIndex !== undefined) {
      const {result} = await shelter.captureR('.typerion$mount_point(name)', {
        env: await new shelter.REnvironment({name}),
        withAutoprint: false,
        captureGraphics: false
      });
      const mountpoint = ((await result.toJs()) as {readonly values?: readonly unknown[]}).values?.[0];
      if (typeof mountpoint !== 'string') {
        throw new Error(`R gave no place in its library for ${name}.`);
      }
      await webR.FS.mount('WORKERFS', {packages: [{blob: tar, metadata: vfsIndex}]}, mountpoint);
      return;
    }
    const path = `/tmp/${name}_${version}.tgz`;
    await webR.FS.writeFile(path, new Uint8Array(bytes));
    await shelter.captureR('.typerion$install_file(name, path)', {
      env: await new shelter.REnvironment({name, path}),
      withAutoprint: false,
      captureGraphics: false
    });
  } finally {
    await shelter.purge();
  }
}

/** A package's failure, carrying what the run installed before it, since webR keeps those. */
function readRunFailure(error: unknown, installed: LanePackages, bytes: number): unknown {
  if (!(error instanceof RPackageInstallError)) {
    return error;
  }
  return new RPackageInstallError(error.package.name, error.cause, {...installed}, bytes);
}

/** Whether a package this webR has is the one the pin names: its version, and its bytes when pinned. */
function checkMeetsPin(had: InstalledPackage, pin: PackagePin | undefined): boolean {
  if (pin === undefined) {
    return true;
  }
  return (
    checkIsSameVersion(had.version, pin.version) && (pin.sha256 === undefined || pin.sha256 === had.sha256)
  );
}

/** R reads `0.23-1` and `0.23.1` as one version. */
function checkIsSameVersion(left: string | undefined, right: string): boolean {
  return left?.replaceAll('-', '.') === right.replaceAll('-', '.');
}

/** A file the repository doesn't have, which another of its names may be. */
class ArchiveMissing extends Error {}

/**
 * @sideEffect Downloads the file.
 * @throws `ArchiveMissing` when the repository has no such file, or why it didn't arrive.
 */
async function fetchBytes(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (response.status === NOT_FOUND) {
    throw new ArchiveMissing(url);
  }
  if (!response.ok) {
    throw new Error(`the repository answered ${response.status}`);
  }
  return response.arrayBuffer();
}

function describeUnpinned(name: string, neededBy: string | undefined): string {
  const needer = neededBy ?? name;
  return `Error: ${name}, which ${needer} needs, has no pin in the notebook's lock, so it doesn't install unchecked. Remove ${needer}'s pin to pin what it needs again.`;
}

function describeUnserved(
  name: string,
  version: string,
  served: string | undefined,
  store: string | undefined
): string {
  const now =
    served === undefined || served === version
      ? ''
      : ` It has ${served}, which a run takes once the pin is removed.`;
  const saved = store === undefined ? '' : `, and Typerion has no saved copy of ${version}`;
  return `Error: ${name} ${version} isn't in webR's build of CRAN${saved}, so it can't run in the browser.${now}`;
}

function describeChanged(label: string, store: string | undefined): string {
  const holders =
    store === undefined
      ? "webR's build of CRAN no longer serves"
      : "neither webR's build of CRAN nor Typerion's store has";
  return `Error: ${label} changed since it was pinned: ${holders} the file whose hash the notebook holds.`;
}

function describeReason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
