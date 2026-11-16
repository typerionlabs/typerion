/*
 * The CRAN packages an R cell uses, and what a package needs, read from webR's build of CRAN: its index
 * for the version the repository serves now, and each archive's own `DESCRIPTION` for what that
 * version needs, since only the archive's bytes are checked against the notebook's lock.
 */

import {checkIsRProvidedPackage} from '@typerionlabs/format/cells';
import {CRAN_PACKAGE_NAME_PATTERN, CRAN_PACKAGE_VERSION_PATTERN} from '@typerionlabs/format/cran-packages';
import {describePackageFailure} from '@typerionlabs/format/package-failure';

/*
 * Types.
 */

/** The repository's index: the version it serves of each package, by name. */
export type PackageIndex = ReadonlyMap<string, string>;

/*
 * Constants.
 */

/** The R release webR 0.6.0 runs, which names the folder of webR's build of CRAN and of a package store. */
export const R_RELEASE = '4.6';

/** webR's build of CRAN for that release. */
export const REPO_URL = `https://repo.r-wasm.org/bin/emscripten/contrib/${R_RELEASE}/`;

/** The repository's index, one address for every reader, so a second read is the browser's cache hit. */
export const PACKAGE_INDEX_URL = `${REPO_URL}PACKAGES.gz`;

/** A package's name, as a part of a larger pattern. */
const NAME = CRAN_PACKAGE_NAME_PATTERN.source.slice(1, -1);

/** The fields of a `DESCRIPTION` whose packages a package needs to load. */
const NEEDS_FIELDS = ['Depends', 'Imports'] as const;

/** A package's name in a field such as `Imports: rlang (>= 1.0), methods`. */
const NEEDED_NAME_PATTERN = new RegExp(String.raw`^\s*(${NAME})`);

/*
 * Helpers.
 */

/** The repository's index, `PACKAGES`, as the version it serves of each package. */
export function readPackageIndex(text: string): PackageIndex {
  const entries = text.split(/\n\s*\n/).flatMap(block => {
    const fields = readFields(block);
    const name = fields.get('Package');
    const version = fields.get('Version');
    // Both go into archive URLs, so an entry whose name or version isn't R's own shape is left out.
    const isValid =
      name !== undefined &&
      version !== undefined &&
      CRAN_PACKAGE_NAME_PATTERN.test(name) &&
      CRAN_PACKAGE_VERSION_PATTERN.test(version);
    return isValid ? [[name, version] as const] : [];
  });
  return new Map(entries);
}

/** A package's own `DESCRIPTION`: its name and version, and the packages it needs to load. */
export function readDescription(text: string): {
  readonly name: string | undefined;
  readonly version: string | undefined;
  readonly needs: readonly string[];
} {
  const fields = readFields(text);
  const needs = NEEDS_FIELDS.flatMap(field => (fields.get(field) ?? '').split(','))
    .flatMap(item => NEEDED_NAME_PATTERN.exec(item)?.[1] ?? [])
    .filter(name => !checkIsRProvidedPackage(name));
  return {name: fields.get('Package'), version: fields.get('Version'), needs: [...new Set(needs)]};
}

/**
 * The names webR's build of CRAN may keep a version's archive under. R reads `0.23-1` as `0.23.1`,
 * while the repository names the file as the package wrote its version, so a version with dots may be
 * a file whose last dot is a dash.
 */
export function listArchiveNames(name: string, version: string): readonly string[] {
  const dashed = version.replace(/\.(\d+)$/, '-$1');
  return [...new Set([version, dashed])].map(candidate => `${name}_${candidate}.tgz`);
}

/** The bytes inside a gzip file, inflated by the browser's own decoder. @sideEffect Async. */
export async function gunzip(bytes: ArrayBuffer): Promise<Uint8Array> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * The name of each package the repository's index holds.
 * @sideEffect Downloads the index.
 * @throws When it doesn't arrive whole.
 */
export async function fetchPackageNames(
  fetchFile: typeof fetch,
  signal: AbortSignal
): Promise<ReadonlySet<string>> {
  const response = await fetchFile(PACKAGE_INDEX_URL, {signal});
  if (!response.ok) {
    throw new Error(`webR's repository answered ${response.status}.`);
  }
  const index = readPackageIndex(new TextDecoder().decode(await gunzip(await response.arrayBuffer())));
  return new Set(index.keys());
}

/** Why a package can't run, in R's words, naming the package that needs it when a cell doesn't use it. */
export function describeMissing(name: string, neededBy: string | undefined): string {
  return describePackageFailure({
    name,
    version: undefined,
    source: "webR's build of CRAN",
    reason: neededBy === undefined ? undefined : `Required by \`${neededBy}\`.`,
    recovery: 'change-pin'
  });
}

/** A DCF block's fields, any name such as `Authors@R`, with each continuation line joined to its field. */
function readFields(block: string): ReadonlyMap<string, string> {
  const fields = new Map<string, string>();
  const current: {name: string | undefined} = {name: undefined};
  for (const line of block.split('\n')) {
    const field = /^([^\s:]+):\s*(.*)$/.exec(line);
    if (field?.[1] !== undefined) {
      current.name = field[1];
      fields.set(field[1], field[2] ?? '');
    } else if (current.name !== undefined && /^\s/.test(line)) {
      fields.set(current.name, `${fields.get(current.name) ?? ''} ${line.trim()}`);
    }
  }
  return fields;
}
