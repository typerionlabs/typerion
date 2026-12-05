/*
 * Resolves the npm packages a notebook imports through esm.sh: a pinned module URL for the runtime, and
 * the package's TypeScript declarations for the compiler. Declarations are crawled into an in-memory
 * file tree that mirrors their URLs, so their relative imports resolve unchanged.
 */

import * as v from 'valibot';

import {CDN_ORIGIN, MISSING_STATUSES, readCdnUrl} from '#/cdnClient.ts';
import type {CdnClient, CdnFile, FileBudget} from '#/cdnClient.ts';
import {computeTypesPackageRoot, listSubpathDeclarationCandidates} from '#/subpathTypes.ts';
import type {TypesManifest} from '#/subpathTypes.ts';

/*
 * Types.
 */

/** What the compiler and runtime need for one imported specifier, such as `react-dom/client`. */
export type ResolvedPackage = {
  readonly specifier: string;
  /** The exact-version module the runtime imports, such as `https://esm.sh/axios@1.20.0`. */
  readonly moduleUrl: string;
  /** The in-memory path of the specifier's declarations, or `undefined` for an untyped package. */
  readonly typesPath: string | undefined;
  /** True when the package's declarations passed their ceiling, so some went unread. */
  readonly isTypesTruncated: boolean;
  /** A failed declaration download, retried on the next acquisition without blocking runtime imports. */
  readonly typesFailure?: string | undefined;
};

/** What a TypeScript program needs of the packages acquired so far. */
export type PackageTypes = {
  readonly packages: ReadonlyMap<string, ResolvedPackage>;
  readonly declarationFiles: ReadonlyMap<string, string>;
  readonly revision: string;
  readonly unreachable?: ReadonlySet<string>;
};

export type TypeAcquisition = {
  /** Resolves each new specifier and fetches its declarations. Failures are kept, not thrown. */
  readonly acquire: (specifiers: readonly string[]) => Promise<void>;
  readonly getPackages: () => ReadonlyMap<string, ResolvedPackage>;
  readonly getFiles: () => ReadonlyMap<string, string>;
  /** Changes whenever a declaration file is added or changed. */
  readonly getRevision: () => string;
  /** Specifiers that could not be resolved, with the reason. */
  readonly getFailures: () => ReadonlyMap<string, string>;
  /** The specifiers out of reach for now, which the next acquisition asks about again. */
  readonly getUnreachable: () => ReadonlySet<string>;
  readonly getVersions: () => ReadonlyMap<string, string>;
  /**
   * Whether this acquisition can serve a notebook with `lockedVersions`: every version it resolved
   * agrees with the lock, and every pin it took from a lock is in this one. An acquisition that can't
   * is replaced, so two versions' types never meet and one notebook's pins never reach another.
   */
  readonly checkFitsLock: (lockedVersions: ReadonlyMap<string, string>) => boolean;
  /**
   * Whether the acquisition has reached its ceiling on declarations and lacks one of `specifiers`, which
   * a new acquisition, holding only one notebook's packages, could type.
   */
  readonly checkIsFullFor: (specifiers: readonly string[]) => boolean;
  /** Resolves each named package at its locked version from now on. */
  readonly pin: (lockedVersions: ReadonlyMap<string, string>) => void;
};

// `missing` is permanent: esm.sh says the package doesn't exist, so asking again on every check would
// only repeat the answer. `unreachable` is retried on the next acquire, so going back online recovers.
type Failure = {readonly kind: 'missing' | 'unreachable'; readonly reason: string};

// One package's walk: the files it reached, whether written by it or another package's walk.
// `isFull` is set once a body didn't fit, after which the package fetches nothing more.
type Budget = {
  readonly seenUrls: Set<string>;
  readonly reachedFiles: Set<string>;
  chars: number;
  isExceeded: boolean;
  isFull: boolean;
};

type CdnFileText = Extract<CdnFile, {kind: 'file'}>;

// `exceeded` is a file left unread at a ceiling, which makes every file that references it cut short.
type CrawlResult =
  | {readonly kind: 'found'; readonly finalUrl: string}
  | {readonly kind: 'absent'}
  | {readonly kind: 'exceeded'};

// A resolved package before its walks settle, which can still mark its budget exceeded.
type PendingPackage = Omit<ResolvedPackage, 'isTypesTruncated'> & {readonly budget: Budget};

/*
 * Constants.
 */

/**
 * esm.sh picks a build from the user agent, so Bun got a Node build and a 500 for CommonJS packages a
 * browser imports fine. Naming the target makes every environment resolve alike.
 */
const BUILD_TARGET_QUERY = '?target=es2022';

/**
 * Packages the runtime imports as one bundled file. esm.sh's default build of pixi.js never loads the
 * module that registers its renderers' pipes, so a scene draws nothing and throws nothing. Observable
 * Plot is 219 requests unbundled and 2.8 s to load on a phone, against 2 requests and 1.2 s bundled.
 * Bundling suits only a package that shares no instance with another import, since each bundle carries
 * its own copy of its dependencies.
 */
const BUNDLED_PACKAGES: ReadonlySet<string> = new Set(['pixi.js', '@observablehq/plot']);

/**
 * How many times one acquisition walks its packages before it calls the ones that failed unreachable.
 * Firefox's workers now and then throw `too much recursion` from a regular expression on a small
 * declaration file, and the same call on the same text succeeds at once. A walk cut that way leaves
 * the other walks running, so a pass waits for all of them before it decides.
 */
const WALK_ATTEMPTS = 3;

/**
 * The parts of a specifier that may reach a CDN URL: an npm package name, legacy capitals included, a
 * version or range, and subpath segments.
 */
const PACKAGE_NAME_PATTERN = /^(?:@[A-Za-z0-9~-][A-Za-z0-9._~-]*\/)?[A-Za-z0-9~-][A-Za-z0-9._~-]*$/;
const VERSION_PATTERN = /^[0-9A-Za-z.+~^<>=-]+$/;
const SUBPATH_SEGMENT_PATTERN = /^[\w.@~+-]+$/;

const TYPES_ROOT = '/esm.sh';

/**
 * Ceilings on one package's declarations, so a pathological package can't stall the checker or crowd
 * out another's. Popular packages are far below them: @babylonjs/core has 2,802 files, and it,
 * @mui/material and three together come to 11.8 million characters (measured 2026-11-06). A package
 * that passes one is marked, and its import warns.
 */
const MAX_PACKAGE_FILES = 5000;
const MAX_PACKAGE_CHARS = 32_000_000;

/**
 * The ceiling on all the declarations an acquisition holds, so a notebook that imports many large
 * packages can't exhaust memory. Packages past it are untyped or cut short, and their imports warn.
 */
const MAX_ACQUISITION_CHARS = 64_000_000;

/** The candidates tried for a subpath's declarations, since a manifest can map one to any number. */
const MAX_SUBPATH_CANDIDATES = 8;

/**
 * Specifiers inside declaration files: `from '…'`, `import '…'`, `import('…')`, `require('…')`, and
 * triple-slash `path` and `types` references.
 */
const DECLARATION_REFERENCE_PATTERN =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)(['"])([^'"\n]+)\1|\/\/\/\s*<reference\s+(path|types)\s*=\s*(['"])([^'"\n]+)\4/g;

/** A budget for a file read once and never kept, which the cap on one file's size bounds alone. */
const ADMIT_ALL: FileBudget = {admit: () => true, charge: () => true};

/*
 * Schemas.
 */

/** The parts of a types package's `package.json` that place declarations, whatever their shape. */
const manifestSchema = v.looseObject({
  exports: v.optional(v.unknown()),
  typesVersions: v.optional(v.unknown())
});

const versionSchema = v.pipe(v.string(), v.regex(VERSION_PATTERN));

// Each acquisition takes the next, so no two acquisitions' revisions match.
// `let` because each acquisition takes one.
let nextAcquisitionId = 0;

/**
 * `maxPackageFiles` lets a test reach a package's file ceiling with a few files. The product always
 * uses `MAX_PACKAGE_FILES`.
 * @sideEffect The returned acquisition fetches from esm.sh through `cdn`.
 */
export function createTypeAcquisition(
  cdn: CdnClient,
  {maxPackageFiles = MAX_PACKAGE_FILES}: {readonly maxPackageFiles?: number} = {}
): TypeAcquisition {
  const acquisitionId = nextAcquisitionId;
  nextAcquisitionId += 1;
  const packages = new Map<string, ResolvedPackage>();
  const failures = new Map<string, Failure>();
  const files = new Map<string, string>();
  // `let` because each declaration file written or changed adds one.
  let fileRevision = 0;
  // The files walked or being walked, by final URL, so each is written once.
  const walkedUrls = new Set<string>();
  // Written files that left a reference unread at a ceiling, by final URL.
  const truncatedUrls = new Set<string>();
  // The request URLs of the files this acquisition wrote, which the shared cache keeps while it's current.
  const writtenRequestUrls = new Set<string>();
  cdn.hold(writtenRequestUrls);
  // `let` because each file written, and each body still arriving, adds its length.
  let heldChars = 0;
  // `let` for the one switch the acquisition's ceiling flips.
  let hasReachedCeiling = false;
  // The exact version chosen for each package name, so every subpath of a package agrees.
  const versionByName = new Map<string, string>();
  const lockPins = new Map<string, string>();
  // Walks still running. A walk that finds a file another walk is reading returns at once, so a package
  // is complete only once every walk has settled, including those of a pass that failed.
  const runningWalks = new Set<Promise<void>>();
  // Lets a pass tell whether any file it relies on went unwritten.
  // `let` because each failed walk adds one.
  let failedWalkCount = 0;

  const writeFile = (path: string, text: string): void => {
    if (files.get(path) !== text) {
      files.set(path, text);
      fileRevision += 1;
    }
  };

  /**
   * Takes bytes against the package's ceiling and the acquisition's, as a body arrives, so requests in
   * flight count as much as files read.
   */
  const createCharge =
    (budget: Budget, charged: {bytes: number}): FileBudget['charge'] =>
    bytes => {
      if (budget.chars + bytes > MAX_PACKAGE_CHARS) {
        budget.isExceeded = true;
        budget.isFull = true;
        return false;
      }
      if (heldChars + bytes > MAX_ACQUISITION_CHARS) {
        budget.isExceeded = true;
        hasReachedCeiling = true;
        return false;
      }
      budget.chars += bytes;
      heldChars += bytes;
      charged.bytes += bytes;
      return true;
    };

  /**
   * Whether the package, or the acquisition, has no room left for another file: once a body didn't fit,
   * nothing more is fetched, so requests waiting their turn never start only to be cut off.
   */
  const checkIsSpent = (budget: Budget): boolean => budget.isFull || hasReachedCeiling;

  /**
   * The file at `url` for `budget`'s package, charged at its length, or why it can't be read: past a
   * ceiling, too large, or absent. A package with no room left fetches nothing. A file the package
   * already reached is `repeat`, uncharged, so a cycle never waits on itself.
   */
  const fetchForPackage = async (
    url: string,
    budget: Budget
  ): Promise<CrawlResult | {readonly kind: 'read' | 'repeat'; readonly file: CdnFileText}> => {
    const isNewToPackage = !budget.seenUrls.has(url);
    if (isNewToPackage && (budget.seenUrls.size >= maxPackageFiles || checkIsSpent(budget))) {
      budget.isExceeded = true;
      return {kind: 'exceeded'};
    }
    budget.seenUrls.add(url);
    const charged = {bytes: 0};
    const charge = createCharge(budget, charged);
    const fetched = await cdn.getFile(url, {admit: () => !checkIsSpent(budget), charge});
    // What streamed in is given back, then the file is charged at its own length, with no wait between.
    budget.chars -= charged.bytes;
    heldChars -= charged.bytes;
    if (fetched.kind === 'absent') {
      return fetched;
    }
    if (fetched.kind !== 'file') {
      budget.isExceeded = true;
      return {kind: 'exceeded'};
    }
    if (!isNewToPackage) {
      return {kind: 'repeat', file: fetched};
    }
    return charge(fetched.text.length) ? {kind: 'read', file: fetched} : {kind: 'exceeded'};
  };

  /**
   * Fetches a declaration file, then walks everything it references, charging the package for every file
   * it reaches, even one another package's walk writes. A file past a ceiling is left unread, and marks
   * the package.
   */
  const crawl = async (url: string, budget: Budget): Promise<CrawlResult> => {
    const fetched = await fetchForPackage(url, budget);
    if (!('file' in fetched)) {
      return fetched;
    }
    const {file} = fetched;
    const found = {kind: 'found', finalUrl: file.finalUrl} as const;
    if (fetched.kind === 'repeat') {
      return found;
    }
    budget.reachedFiles.add(file.finalUrl);
    if (walkedUrls.has(file.finalUrl)) {
      // The walk that writes the file holds it, so only the package is charged.
      heldChars -= file.text.length;
      await Promise.all(
        listReferenceUrls(file.text, file.finalUrl).map(({url: next}) => crawl(next, budget))
      );
      return found;
    }
    await walkAndWrite(url, file, budget);
    return found;
  };

  /**
   * Walks a file no other walk holds, then writes it with its references pointed at their files.
   * @sideEffect Writes `files`, and marks the file walked while its walk runs.
   */
  const walkAndWrite = async (requestUrl: string, file: CdnFileText, budget: Budget): Promise<void> => {
    walkedUrls.add(file.finalUrl);
    writtenRequestUrls.add(requestUrl);
    const walk = (async () => {
      const references = await Promise.all(
        listReferenceUrls(file.text, file.finalUrl).map(async ({reference, url}) => ({
          reference,
          result: await crawl(url, budget)
        }))
      );
      if (references.some(({result}) => result.kind === 'exceeded')) {
        truncatedUrls.add(file.finalUrl);
      }
      const finalUrlByReference = new Map(
        references.flatMap(({reference, result}) =>
          result.kind === 'found' ? [[reference, result.finalUrl] as const] : []
        )
      );
      writeFile(
        computeTypesPath(file.finalUrl),
        rewriteDeclarationReferences(file.text, finalUrlByReference)
      );
    })();
    runningWalks.add(walk);
    try {
      await walk;
    } catch (error) {
      // A walk cut short wrote no file. Unmarked, the next pass walks it again rather than taking it as
      // done.
      walkedUrls.delete(file.finalUrl);
      writtenRequestUrls.delete(requestUrl);
      heldChars -= file.text.length;
      failedWalkCount += 1;
      throw error;
    } finally {
      runningWalks.delete(walk);
    }
  };

  const settleWalks = async (): Promise<void> => {
    while (runningWalks.size > 0) {
      await Promise.allSettled(runningWalks);
    }
  };

  /** The root of the package that types `name`'s main entry, such as its `@types` package. */
  const readTypesPackageRoot = async (name: string, version: string): Promise<string | undefined> => {
    const main = await cdn.head(`${CDN_ORIGIN}/${name}@${version}${BUILD_TARGET_QUERY}`);
    const mainTypesUrl = main.ok ? readTypesUrl(main) : undefined;
    return mainTypesUrl === undefined ? undefined : computeTypesPackageRoot(mainTypesUrl);
  };

  /**
   * The declarations for a subpath esm.sh gives no types for. Returns the final URL of the first
   * candidate that exists.
   */
  const crawlSubpathTypes = async (
    name: string,
    version: string,
    subpath: string,
    budget: Budget
  ): Promise<string | undefined> => {
    const root = subpath === '' ? undefined : await readTypesPackageRoot(name, version);
    if (root === undefined) {
      return undefined;
    }
    const manifestFile = await cdn.getFile(`${root}package.json`, ADMIT_ALL);
    const manifest = manifestFile.kind === 'file' ? parseManifest(manifestFile.text) : {};
    const candidates = listSubpathDeclarationCandidates(manifest, subpath).slice(0, MAX_SUBPATH_CANDIDATES);
    for (const candidate of candidates) {
      const candidateUrl = readCdnUrl(candidate, root);
      const result = candidateUrl === undefined ? undefined : await crawl(candidateUrl, budget);
      if (result?.kind === 'found') {
        return result.finalUrl;
      }
    }
    return undefined;
  };

  /**
   * The specifier's module and declarations, or `undefined` once it is recorded as missing. Throws when
   * the registry or a declaration walk fails.
   */
  const resolveSpecifier = async (specifier: string): Promise<PendingPackage | undefined> => {
    const {name, version: writtenVersion, subpath} = parsePackageSpecifier(specifier);
    const unservable = describePackageSpecifierProblem(specifier, lockPins);
    if (unservable !== undefined) {
      failures.set(specifier, {kind: 'missing', reason: unservable});
      return undefined;
    }
    // A version the specifier names is its own, and leaves the notebook's choice for the name alone.
    const pinnedVersion = writtenVersion ?? versionByName.get(name);
    const response = await cdn.head(computeHeadUrl(name, pinnedVersion, subpath));
    const answer = readAnswer(specifier, name, pinnedVersion, response);
    if (answer.kind === 'missing') {
      failures.set(specifier, answer);
      return undefined;
    }
    const {version} = answer;
    if (writtenVersion === undefined) {
      versionByName.set(name, version);
    }
    const budget: Budget = {
      seenUrls: new Set(),
      reachedFiles: new Set(),
      chars: 0,
      isExceeded: false,
      isFull: false
    };
    const types = await acquireTypes(response, name, version, subpath, budget);
    return {
      specifier,
      moduleUrl: `${CDN_ORIGIN}/${name}@${version}${subpath}${computeModuleQuery(name)}`,
      ...types,
      budget
    };
  };

  const acquireTypes = async (
    response: Response,
    name: string,
    version: string,
    subpath: string,
    budget: Budget
  ): Promise<Pick<ResolvedPackage, 'typesPath' | 'typesFailure'>> => {
    try {
      const typesUrl = readTypesUrl(response);
      if (typesUrl === undefined) {
        const finalUrl = await crawlSubpathTypes(name, version, subpath, budget);
        if (finalUrl === undefined) {
          return {typesPath: undefined};
        }
        return {typesPath: computeTypesPath(finalUrl)};
      }
      const finalUrl = readFoundUrl(await crawl(typesUrl, budget));
      if (finalUrl === undefined) {
        return {typesPath: undefined};
      }
      return {typesPath: computeTypesPath(finalUrl)};
    } catch (error) {
      const typesFailure = error instanceof Error ? error.message : String(error);
      return {typesPath: undefined, typesFailure};
    }
  };

  /**
   * Resolves each specifier once, in parallel by package, then waits for every walk. Within one package,
   * the shortest specifier goes first, so its subpaths reuse the version it pinned rather than racing to
   * pin their own.
   */
  const resolvePass = async (
    specifiers: readonly string[]
  ): Promise<{resolved: readonly ResolvedPackage[]; unreachable: readonly string[]; isComplete: boolean}> => {
    const failedWalksBefore = failedWalkCount;
    const byName = groupByName(specifiers);
    const outcomes = await Promise.all(
      [...byName.values()].map(async group => {
        const groupOutcomes: (PendingPackage | string | undefined)[] = [];
        for (const specifier of group.toSorted((first, second) => first.length - second.length)) {
          failures.delete(specifier);
          groupOutcomes.push(await resolveSpecifier(specifier).catch(() => specifier));
        }
        return groupOutcomes;
      })
    );
    await settleWalks();
    const flat = outcomes.flat();
    const unreachable = flat.filter(outcome => typeof outcome === 'string');
    return {
      resolved: flat.filter(outcome => typeof outcome === 'object').map(settleResolved),
      unreachable,
      isComplete:
        unreachable.length === 0 &&
        failedWalkCount === failedWalksBefore &&
        flat.every(outcome => typeof outcome !== 'object' || outcome.typesFailure === undefined)
    };
  };

  /**
   * A package whose root declaration file went unwritten, because it passed a ceiling, is untyped: its
   * values are `any` and its import warns, rather than failing to resolve.
   */
  const settleResolved = (pending: PendingPackage): ResolvedPackage => {
    const isRootWritten = pending.typesPath === undefined || files.has(pending.typesPath);
    return {
      specifier: pending.specifier,
      moduleUrl: pending.moduleUrl,
      typesPath: isRootWritten ? pending.typesPath : undefined,
      typesFailure: pending.typesFailure,
      isTypesTruncated:
        pending.budget.isExceeded ||
        !isRootWritten ||
        [...pending.budget.reachedFiles].some(url => truncatedUrls.has(url))
    };
  };

  return {
    acquire: async specifiers => {
      const fresh = [...new Set(specifiers)].filter(
        specifier =>
          (!packages.has(specifier) || packages.get(specifier)?.typesFailure !== undefined) &&
          failures.get(specifier)?.kind !== 'missing'
      );
      if (fresh.length === 0) {
        return;
      }
      // A package is recorded only from a pass in which nothing failed, since a failed walk can leave
      // out a file another package's walk took as already read. The last pass records what it has.
      for (let attempt = 1; attempt <= WALK_ATTEMPTS; attempt += 1) {
        const {resolved, unreachable, isComplete} = await resolvePass(fresh);
        if (!isComplete && attempt < WALK_ATTEMPTS) {
          continue;
        }
        for (const resolvedPackage of resolved) {
          packages.set(resolvedPackage.specifier, resolvedPackage);
        }
        for (const specifier of unreachable) {
          failures.set(specifier, {
            kind: 'unreachable',
            reason: `Could not reach the package registry for '${specifier}'. Types and imports for it need a connection.`
          });
        }
        return;
      }
    },
    getPackages: () => packages,
    getFiles: () => files,
    getRevision: () => `${acquisitionId}.${fileRevision}`,
    getFailures: () => new Map([...failures].map(([specifier, failure]) => [specifier, failure.reason])),
    getUnreachable: () =>
      new Set([
        ...[...failures].flatMap(([specifier, failure]) =>
          failure.kind === 'unreachable' ? [specifier] : []
        ),
        ...[...packages].flatMap(([specifier, resolved]) =>
          resolved.typesFailure === undefined ? [] : [specifier]
        )
      ]),
    getVersions: () => versionByName,
    checkIsFullFor: specifiers => hasReachedCeiling && specifiers.some(specifier => !packages.has(specifier)),
    checkFitsLock: lockedVersions => {
      const isPinKept = [...lockPins].every(([name, version]) => lockedVersions.get(name) === version);
      const isVersionKept = [...lockedVersions].every(
        ([name, version]) => (versionByName.get(name) ?? version) === version
      );
      return isPinKept && isVersionKept;
    },
    pin: lockedVersions => {
      for (const [name, version] of lockedVersions) {
        lockPins.set(name, version);
        if (!versionByName.has(name) && VERSION_PATTERN.test(version)) {
          versionByName.set(name, version);
        }
      }
    }
  };
}

/*
 * Helpers.
 */

/**
 * Splits `@scope/name/sub/path` into the package name and the `/sub/path` after it. A specifier may
 * name its version, as `lit-html@3.3.3`, which an imported notebook's module does for each package its
 * own lock pins.
 */
export function parsePackageSpecifier(specifier: string): {
  name: string;
  version: string | undefined;
  subpath: string;
} {
  const segments = specifier.split('/');
  const nameSegmentCount = specifier.startsWith('@') ? 2 : 1;
  const written = segments.slice(0, nameSegmentCount).join('/');
  const versionAt = written.indexOf('@', 1);
  return {
    name: versionAt === -1 ? written : written.slice(0, versionAt),
    version: versionAt === -1 ? undefined : written.slice(versionAt + 1),
    subpath: segments.length > nameSegmentCount ? `/${segments.slice(nameSegmentCount).join('/')}` : ''
  };
}

/**
 * True for an npm package specifier, as opposed to a cell,
 * a `typerion:` module, another URL scheme, or a path.
 */
export function checkIsPackageSpecifier(specifier: string): boolean {
  return !/^(cell:|[a-z]+:|\.{0,2}\/)/.test(specifier);
}

export function listDeclarationReferences(text: string): readonly string[] {
  const references = [...text.matchAll(DECLARATION_REFERENCE_PATTERN)].flatMap(match => {
    const specifier = match[2] ?? match[5];
    return specifier === undefined ? [] : [specifier];
  });
  return [...new Set(references)];
}

/**
 * Points each reference that was fetched at its in-memory path, and leaves the rest as written, where
 * TypeScript finds nothing and `skipLibCheck` keeps that quiet.
 */
export function rewriteDeclarationReferences(
  text: string,
  finalUrlByReference: ReadonlyMap<string, string | undefined>
): string {
  return text.replace(DECLARATION_REFERENCE_PATTERN, (match: string, ...groups: (string | undefined)[]) => {
    const [moduleQuote, moduleSpecifier, referenceKind, referenceQuote, referenceSpecifier] = groups;
    const specifier = moduleSpecifier ?? referenceSpecifier;
    const quote = moduleQuote ?? referenceQuote;
    const finalUrl = specifier === undefined ? undefined : finalUrlByReference.get(specifier);
    if (specifier === undefined || quote === undefined || finalUrl === undefined) {
      return match;
    }
    const replacement = computeTypesPath(finalUrl);
    // A `types` reference names a package, not a file, so it becomes a `path` reference to the file.
    if (referenceKind === 'types') {
      return `/// <reference path="${replacement}"`;
    }
    // Every match ends with its quoted specifier, so what comes before it is kept as written.
    const prefix = match.slice(0, match.length - specifier.length - 2 * quote.length);
    return `${prefix}${quote}${replacement}${quote}`;
  });
}

/**
 * The in-memory path for an esm.sh URL: `https://esm.sh/a@1/b.d.ts` becomes `/esm.sh/a@1/b.d.ts`. Only
 * a URL `readCdnUrl` accepts maps, so no other host's file can take a path esm.sh's would.
 */
function computeTypesPath(url: string): string {
  const cdnUrl = readCdnUrl(url);
  if (cdnUrl === undefined) {
    throw new Error(`${url} isn't a declaration file on esm.sh.`);
  }
  return `${TYPES_ROOT}${new URL(cdnUrl).pathname}`;
}

function computeHeadUrl(name: string, version: string | undefined, subpath: string): string {
  const pinned = version === undefined ? name : `${name}@${version}`;
  return `${CDN_ORIGIN}/${pinned}${subpath}${BUILD_TARGET_QUERY}`;
}

/**
 * The version esm.sh's answer about a package resolves to. Only an answer that there is no such package
 * is final. A CDN that failed, or turned the request away for now, throws, which leaves the package
 * unreachable for the next check to ask about again.
 */
function readAnswer(
  specifier: string,
  name: string,
  pinnedVersion: string | undefined,
  response: Response
):
  | {readonly kind: 'version'; readonly version: string}
  | {readonly kind: 'missing'; readonly reason: string} {
  if (MISSING_STATUSES.has(response.status)) {
    return {kind: 'missing', reason: `npm has no package for '${specifier}'.`};
  }
  if (!response.ok) {
    throw new Error(`esm.sh answered ${response.status} for '${specifier}'.`);
  }
  const version = pinnedVersion ?? readVersion(response.headers.get('x-esm-path') ?? undefined, name);
  if (version === undefined) {
    return {kind: 'missing', reason: `npm did not report a version for '${specifier}'.`};
  }
  return {kind: 'version', version};
}

/** The declarations esm.sh names for a module, when they're its own. */
function readTypesUrl(response: Response): string | undefined {
  const header = response.headers.get('x-typescript-types');
  return header === null ? undefined : readCdnUrl(header);
}

/**
 * Why esm.sh can't be asked about `specifier` as written, or `undefined` when it can: a part, such as
 * `?` or `..`, that would send it a request the cell didn't write, or a lock's version that isn't one.
 */
export function describePackageSpecifierProblem(
  specifier: string,
  lockPins: ReadonlyMap<string, string>
): string | undefined {
  const {name, version, subpath} = parsePackageSpecifier(specifier);
  if (!checkIsServable(name, version, subpath)) {
    return `'${specifier}' isn't an npm package name.`;
  }
  const lockedVersion = version === undefined ? lockPins.get(name) : undefined;
  if (lockedVersion === undefined || VERSION_PATTERN.test(lockedVersion)) {
    return undefined;
  }
  return `The lock pins '${name}' to '${lockedVersion}', which isn't an npm version.`;
}

function checkIsServable(name: string, version: string | undefined, subpath: string): boolean {
  if (!PACKAGE_NAME_PATTERN.test(name)) {
    return false;
  }
  if (version !== undefined && !VERSION_PATTERN.test(version)) {
    return false;
  }
  return subpath
    .split('/')
    .slice(1)
    .every(segment => segment !== '.' && segment !== '..' && SUBPATH_SEGMENT_PATTERN.test(segment));
}

function groupByName(specifiers: readonly string[]): ReadonlyMap<string, readonly string[]> {
  const byName = new Map<string, string[]>();
  for (const specifier of specifiers) {
    const {name} = parsePackageSpecifier(specifier);
    byName.set(name, [...(byName.get(name) ?? []), specifier]);
  }
  return byName;
}

/** Each reference in a declaration file that esm.sh can serve, with the URL it resolves to. */
function listReferenceUrls(
  text: string,
  fromUrl: string
): readonly {readonly reference: string; readonly url: string}[] {
  return listDeclarationReferences(text).flatMap(reference => {
    const url = resolveDeclarationReference(reference, fromUrl);
    return url === undefined ? [] : [{reference, url}];
  });
}

function readFoundUrl(result: CrawlResult): string | undefined {
  return result.kind === 'found' ? result.finalUrl : undefined;
}

/**
 * The esm.sh URL a reference points to, or `undefined` for one esm.sh can't serve. A bare package
 * reference, such as `/// <reference types="node" />`, stays unresolved: platform typings like `node`
 * don't apply in the browser, and the rest are rare.
 */
function resolveDeclarationReference(reference: string, fromUrl: string): string | undefined {
  const isUrlOrPath = /^(?:https?:|\.|\/)/.test(reference);
  return isUrlOrPath ? readCdnUrl(reference, fromUrl) : undefined;
}

/** A `package.json` that isn't JSON, or isn't an object, places no declarations. */
function parseManifest(text: string): TypesManifest {
  const parsed = v.safeParse(manifestSchema, parseJson(text));
  return parsed.success ? parsed.output : {};
}

function parseJson(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed;
  } catch {
    return undefined;
  }
}

/** Reads `1.20.0` out of an `X-ESM-Path` such as `/axios@1.20.0/es2022/axios.mjs`. */
function readVersion(esmPath: string | undefined, name: string): string | undefined {
  const prefix = `/${name}@`;
  if (esmPath === undefined || !esmPath.startsWith(prefix)) {
    return undefined;
  }
  const parsed = v.safeParse(versionSchema, esmPath.slice(prefix.length).split('/')[0]);
  return parsed.success ? parsed.output : undefined;
}

function computeModuleQuery(name: string): string {
  return BUNDLED_PACKAGES.has(name) ? `?bundle&${BUILD_TARGET_QUERY.slice(1)}` : BUILD_TARGET_QUERY;
}
