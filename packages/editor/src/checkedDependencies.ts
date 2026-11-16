import type {CheckOutcome} from '@typerionlabs/compiler/browser';
import type {Lock, LockTables} from '@typerionlabs/format';

import {dependenciesChecked} from '#/state/dependencies.ts';
import type {EditorDispatch} from '#/state/store.ts';

/*
 * Helpers.
 */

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
    (['npm', 'pypi', 'cran'] as const).flatMap(source => {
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
