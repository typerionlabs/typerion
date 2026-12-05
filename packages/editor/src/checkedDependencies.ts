import type {CompileProblem} from '@typerionlabs/compiler';
import type {CheckOutcome, NotebookChecker} from '@typerionlabs/compiler/browser';
import type {Lock, LockEcosystem, LockTables, Notebook} from '@typerionlabs/format';

import {dependenciesChecked} from '#/state/dependencies.ts';
import type {EditorDispatch} from '#/state/store.ts';

/*
 * Types.
 */

export type PackagePreview =
  | {readonly kind: 'unavailable'; readonly message: string}
  | {readonly kind: 'checked'; readonly notebook: Notebook; readonly brokenCells: readonly string[]};

/*
 * Helpers.
 */

/** Adds an authored pin without replacing an existing one, including alternate PyPI spellings. */
export function computeAddedPackagePin(
  notebook: Notebook,
  source: LockEcosystem,
  name: string,
  version: string
): Notebook {
  const normalize = (value: string): string =>
    source === 'pypi' ? value.toLowerCase().replace(/[-_.]+/g, '-') : value;
  if (Object.keys(notebook.lock.packages[source] ?? {}).some(key => normalize(key) === normalize(name))) {
    throw new Error(`${name} is already pinned. Change its version instead.`);
  }
  return {
    ...notebook,
    lock: {
      ...notebook.lock,
      packages: {
        ...notebook.lock.packages,
        [source]: {...notebook.lock.packages[source], [name]: {version, sha256: undefined}}
      }
    }
  };
}

/** @sideEffect Publishes only plain dependency metadata, never the build's runtime values. */
export function keepCheckedDependencies(dispatch: EditorDispatch, outcome: CheckOutcome): void {
  if (outcome.kind !== 'checked') {
    dispatch(dependenciesChecked(undefined));
    return;
  }
  const {dependencies, packageFailures, unimportedPins} = outcome.result;
  dispatch(dependenciesChecked({dependencies, packageFailures, unimportedPins}));
}

/** First imports add pins. Complete closure replacements still remove obsolete resolved entries. */
export function computeCheckedLockUpdates(
  lock: Lock,
  outcome: CheckOutcome
): Pick<Lock, 'packages' | 'resolved'> | undefined {
  if (outcome.kind !== 'checked') {
    return undefined;
  }
  const {lockAdditions, lockUpdates} = outcome.result;
  if (Object.keys(lockAdditions).length === 0) {
    return lockUpdates;
  }
  const packages: LockTables = Object.fromEntries(
    (['npm', 'pypi', 'cran', 'luarocks'] as const).flatMap(source => {
      const additions = lockAdditions[source];
      const replacement = lockUpdates?.packages[source];
      if (additions === undefined && replacement === undefined) {
        return [];
      }
      if (replacement !== undefined) {
        return [[source, replacement]];
      }
      return [[source, {...lock.packages[source], ...additions}]];
    })
  );
  return {packages, resolved: lockUpdates?.resolved ?? {}};
}

/**
 * Checks both versions without publishing either result to the editor.
 * @sideEffect Requests checks on the isolated `checker`.
 */
export async function previewPackageVersion(
  checker: Pick<NotebookChecker, 'check'>,
  notebook: Notebook,
  source: 'npm' | 'pypi' | 'luarocks',
  name: string,
  version: string
): Promise<PackagePreview> {
  const candidate: Notebook = {
    ...notebook,
    lock: {
      ...notebook.lock,
      packages: {
        ...notebook.lock.packages,
        [source]: {...notebook.lock.packages[source], [name]: {version, sha256: undefined}}
      }
    }
  };
  const before = await checker.check(notebook);
  if (before.kind !== 'checked') {
    return {kind: 'unavailable', message: `Could not check the current notebook. ${before.message}`};
  }
  const after = await checker.check(candidate);
  if (after.kind !== 'checked') {
    return {kind: 'unavailable', message: `Could not check ${name} ${version}. ${after.message}`};
  }
  if (after.result.packageFailures.length > 0) {
    return {kind: 'unavailable', message: after.result.packageFailures.map(entry => entry.reason).join(' ')};
  }
  if (after.result.built === undefined) {
    return {
      kind: 'unavailable',
      message: 'The notebook could not be built, so this version could not be checked.'
    };
  }
  const errorsBefore = new Set(
    before.result.problems.filter(problem => problem.severity === 'error').map(computeProblemKey)
  );
  const gained = after.result.problems.filter(
    problem => problem.severity === 'error' && !errorsBefore.has(computeProblemKey(problem))
  );
  if (gained.some(problem => problem.kind === 'notebook')) {
    return {kind: 'unavailable', message: gained.map(problem => problem.message).join(' ')};
  }
  const updates = computeCheckedLockUpdates(candidate.lock, after);
  const lock =
    updates === undefined
      ? candidate.lock
      : {
          ...candidate.lock,
          packages: {...candidate.lock.packages, ...updates.packages},
          resolved: {...candidate.lock.resolved, ...updates.resolved}
        };
  return {
    kind: 'checked',
    notebook: {...candidate, lock},
    brokenCells: [...new Set(gained.flatMap(problem => (problem.kind === 'cell' ? [problem.cell] : [])))]
  };
}

function computeProblemKey(problem: CompileProblem): string {
  return JSON.stringify([
    problem.kind === 'cell' ? problem.cell : undefined,
    problem.code,
    problem.message,
    problem.kind === 'cell' ? problem.range : undefined
  ]);
}
