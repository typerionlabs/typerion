import type {BuildResult} from '@typerionlabs/compiler';
import type {Lock, LockEcosystem, LockTables} from '@typerionlabs/format';

import type {PackageHover} from '#/types/language.ts';

/*
 * Types.
 */

export type DependencyCheck = Pick<BuildResult, 'dependencies' | 'packageFailures' | 'unimportedPins'>;

export type PackageRow = {
  readonly source: LockEcosystem | 'python';
  readonly name: string;
  readonly version: string | undefined;
  readonly cellNames: readonly string[] | undefined;
  readonly failure: string | undefined;
  readonly from: string | undefined;
  readonly origin: 'authored' | 'resolved' | 'included' | 'imported' | 'failed';
  readonly isUnused: boolean;
  /** Parents from checked Python metadata or the packages this page's R runs installed. */
  readonly neededBy: readonly string[] | undefined;
};

/** The packages that need each CRAN package, by its name, as this page's R runs reported them. */
export type PackageUsers = Readonly<Record<string, readonly string[]>>;

export type NodeRow = NonNullable<DependencyCheck['dependencies']>['nodes'][number];

export type Dependencies = {
  readonly rows: readonly PackageRow[];
  readonly nodes: readonly NodeRow[];
  readonly label: string;
};

/*
 * Constants.
 */

const ECOSYSTEMS = ['npm', 'pypi', 'cran', 'luarocks'] as const;

/*
 * Helpers.
 */

/** Every pin stays visible, even before a check or after a package fails to load. */
export function computePackageRows(
  lock: Pick<Lock, 'packages' | 'resolved'>,
  check: DependencyCheck | undefined,
  cranUsers: PackageUsers
): readonly PackageRow[] {
  const uses = check?.dependencies?.packages;
  const readCells = (source: LockEcosystem, name: string): readonly string[] | undefined => {
    if (uses === undefined) {
      return undefined;
    }
    return [
      ...new Set(
        uses
          .filter(
            entry =>
              entry.source === source &&
              normalizeName(source, entry.name) === normalizeName(source, name) &&
              entry.from === undefined
          )
          .flatMap(entry => entry.cellNames)
      )
    ];
  };
  const pinned = ECOSYSTEMS.flatMap(source =>
    Object.entries(lock.packages[source] ?? {}).map(([name, pin]): PackageRow => ({
      source,
      name,
      version: pin.version,
      cellNames: readCells(source, name),
      failure: check?.packageFailures.find(
        entry =>
          entry.ecosystem === source && normalizeName(source, entry.name) === normalizeName(source, name)
      )?.reason,
      from: undefined,
      origin: 'authored',
      isUnused: check?.unimportedPins?.[source]?.includes(normalizeName(source, name)) === true,
      neededBy: undefined
    }))
  );
  const resolved = ECOSYSTEMS.flatMap(source =>
    Object.entries(lock.resolved[source] ?? {})
      .filter(([name]) => !findHasPin(lock.packages, source, name))
      .map(([name, pin]): PackageRow => ({
        source,
        name,
        version: pin.version,
        cellNames: readCells(source, name),
        failure: undefined,
        from: undefined,
        origin: 'resolved',
        isUnused: false,
        neededBy: readPackageUsers(source, name, check, cranUsers)
      }))
  );
  const failed = (check?.packageFailures ?? [])
    .filter(entry => !findHasPin(lock.packages, entry.ecosystem, entry.name))
    .map((entry): PackageRow => ({
      source: entry.ecosystem,
      name: entry.name,
      version: undefined,
      cellNames: readCells(entry.ecosystem, entry.name),
      failure: entry.reason,
      from: undefined,
      origin: 'failed',
      isUnused: false,
      neededBy: undefined
    }));
  const supplied = (uses ?? [])
    .filter(entry => entry.source === 'python' || entry.from !== undefined)
    .map((entry): PackageRow => ({
      source: entry.source,
      name: entry.name,
      version: entry.version,
      cellNames: entry.cellNames,
      failure: undefined,
      from: entry.from,
      origin: entry.from === undefined ? 'included' : 'imported',
      isUnused: false,
      neededBy: undefined
    }));
  const rows = [...pinned, ...resolved, ...failed, ...supplied];
  const unique = new Map<string, PackageRow>();
  for (const row of rows) {
    const key = `${row.source}:${normalizeName(row.source, row.name)}:${row.from ?? ''}`;
    const previous = unique.get(key);
    if (previous === undefined) {
      unique.set(key, row);
    } else if (row.origin === 'included') {
      unique.set(key, {
        ...previous,
        cellNames: [...new Set([...(previous.cellNames ?? []), ...(row.cellNames ?? [])])]
      });
    }
  }
  return [...unique.values()].toSorted(
    (left, right) => left.name.localeCompare(right.name) || left.source.localeCompare(right.source)
  );
}

/** Uses only checked import locations and the current authored pin, never a source scan. */
export function readPackageHover(
  lock: Pick<Lock, 'packages'>,
  check: DependencyCheck | undefined,
  cell: string,
  source: string,
  offset: number
): PackageHover | undefined {
  for (const use of check?.dependencies?.packages ?? []) {
    const {at} = use;
    if (
      (use.source !== 'npm' && use.source !== 'pypi') ||
      at === undefined ||
      at.cell !== cell ||
      at.source !== source ||
      offset < at.span.from ||
      offset >= at.span.to
    ) {
      continue;
    }
    const pinned = Object.entries(lock.packages[use.source] ?? {}).find(
      ([name]) => normalizeName(use.source, name) === normalizeName(use.source, use.name)
    );
    if (pinned === undefined) {
      return undefined;
    }
    const [name, pin] = pinned;
    return {
      ...at.span,
      markdown: `${name} ${pin.version}, pinned`,
      pinned: {source: use.source, name, version: pin.version}
    };
  }
  return undefined;
}

/** Names match the compiler's normalized PyPI ownership, while npm and CRAN stay case-sensitive. */
function normalizeName(source: PackageRow['source'], name: string): string {
  if (source === 'pypi') {
    return name.toLowerCase().replace(/[-_.]+/g, '-');
  }
  return name;
}

function findHasPin(tables: LockTables, source: LockEcosystem, name: string): boolean {
  return Object.keys(tables[source] ?? {}).some(
    key => normalizeName(source, key) === normalizeName(source, name)
  );
}

function readPackageUsers(
  source: LockEcosystem,
  name: string,
  check: DependencyCheck | undefined,
  cranUsers: PackageUsers
): readonly string[] {
  if (source === 'cran') {
    return cranUsers[name] ?? [];
  }
  if (source === 'pypi') {
    return check?.dependencies?.pythonUsers?.[normalizeName(source, name)] ?? [];
  }
  return [];
}
