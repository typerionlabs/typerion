import {describeImportedCranLock, findCranLockProblem} from '@typerionlabs/format';
import type {LockEntry, Notebook} from '@typerionlabs/format';
import {FILE_LANGUAGES} from '@typerionlabs/format/file-languages';
import {normalizePythonPackageName} from '@typerionlabs/python/names';

import type {PreparedNotebookImports} from '#/notebookImportBuild.ts';
import type {CompileProblem} from '#/types/compile.ts';
import type {AcquiredNotebook} from '#/types/notebookImports.ts';
import type {PythonPackageCheck} from '#/types/python.ts';

type NativeEcosystem = 'pypi' | 'cran';
type Owner = {readonly notebook: Notebook; readonly label: string};
type Witness = {readonly owner: Owner; readonly version: string};

/** Finds incompatible R package pins among the captured notebook owners. */
export function computeNotebookPackageConflicts(
  root: Notebook,
  nodes: readonly AcquiredNotebook[]
): readonly CompileProblem[] {
  const owners = readOwners(root, nodes);
  return findConflicts(owners, 'cran', owner => {
    if (!owner.notebook.cells.some(cell => FILE_LANGUAGES[cell.language].lockEcosystem === 'cran')) {
      return new Map();
    }
    return packageEntries(owner.notebook);
  });
}

/**
 * Finds an imported notebook's CRAN pins its R cells couldn't run with, by the run's own rule and in its
 * words, so the importer hears it at check time exactly as a run would say it.
 */
export function computeImportedCranLockProblems(
  nodes: readonly AcquiredNotebook[]
): readonly CompileProblem[] {
  return nodes.flatMap(node => {
    const problem = findCranLockProblem(node.notebook);
    if (problem === undefined) {
      return [];
    }
    return [
      {
        kind: 'notebook',
        severity: 'error',
        code: 'notebook-import-lock',
        message: describeImportedCranLock(node.specifier, problem)
      } satisfies CompileProblem
    ];
  });
}

/** Compares the Python environments admitted for the root and captured notebooks. */
export function computePythonNotebookPackageConflicts(
  root: Notebook,
  packages: PythonPackageCheck,
  nodes: readonly Pick<PreparedNotebookImports['nodes'][number], 'node' | 'packages'>[]
): readonly CompileProblem[] {
  const owners = readOwners(
    root,
    nodes.map(({node}) => node)
  );
  const checks = [packages, ...nodes.map(node => node.packages)];
  const entries = new Map(
    owners.map((owner, index) => {
      const environment = checks[index]?.environment;
      const pins = [...(environment?.wheels ?? []), ...(environment?.pyodide ?? [])];
      return [owner, new Map(pins.map(pin => [normalizePythonPackageName(pin.name), pin]))] as const;
    })
  );
  return findConflicts(owners, 'pypi', owner => entries.get(owner) ?? new Map());
}

function readOwners(root: Notebook, nodes: readonly AcquiredNotebook[]): readonly Owner[] {
  const hashes = new Map<string, Set<string>>();
  for (const node of nodes) {
    const versions = hashes.get(node.specifier) ?? new Set<string>();
    versions.add(node.snapshot.sha256);
    hashes.set(node.specifier, versions);
  }
  return [
    {notebook: root, label: readRootLabel(root)},
    ...nodes.map(node => ({
      notebook: node.notebook,
      label:
        (hashes.get(node.specifier)?.size ?? 0) > 1
          ? `${node.specifier} (${node.snapshot.sha256})`
          : node.specifier
    }))
  ];
}

function findConflicts(
  owners: readonly Owner[],
  ecosystem: NativeEcosystem,
  readEntries: (owner: Owner) => ReadonlyMap<string, Pick<LockEntry, 'version'>>
): readonly CompileProblem[] {
  const witnesses = new Map<string, Map<string, Witness>>();
  const problems: CompileProblem[] = [];
  for (const owner of owners) {
    for (const [name, entry] of readEntries(owner)) {
      const versions = witnesses.get(name) ?? new Map<string, Witness>();
      if (!versions.has(entry.version)) {
        for (const witness of versions.values()) {
          problems.push({
            kind: 'notebook',
            severity: 'error',
            code: 'notebook-package-conflict',
            message: `${ecosystem} package ${name} has conflicting versions: ${witness.owner.label} requires ${witness.version}, while ${owner.label} requires ${entry.version}.`
          });
        }
        versions.set(entry.version, {owner, version: entry.version});
        witnesses.set(name, versions);
      }
    }
  }
  return problems;
}

function packageEntries(notebook: Notebook): ReadonlyMap<string, LockEntry> {
  const entries = new Map<string, LockEntry>();
  for (const [name, entry] of Object.entries(notebook.lock.resolved.cran ?? {})) {
    entries.set(name, entry);
  }
  for (const [name, entry] of Object.entries(notebook.lock.packages.cran ?? {})) {
    entries.set(name, entry);
  }
  return entries;
}

function readRootLabel(notebook: Notebook): string {
  return notebook.title === '' ? 'This notebook' : notebook.title;
}
