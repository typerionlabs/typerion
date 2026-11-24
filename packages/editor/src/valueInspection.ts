import type {RuntimeHost, RuntimeLoad} from '@typerionlabs/runtime';
import {useState} from 'react';

/*
 * Types.
 */

/** Kept by the output so open rows survive an inspector disappearing during a run. */
export type ValueInspection = {
  readonly runtimeLoad: RuntimeLoad;
  readonly expandedIds: ReadonlySet<string>;
  readonly onExpandedChange: (expandedIds: ReadonlySet<string>) => void;
  readonly onInspect: RuntimeHost['inspectValue'];
};

/*
 * Hooks.
 */

/** Keeps inspection state without loading the value-details surface. */
export function useValueInspection(
  onInspect: RuntimeHost['inspectValue'],
  runtimeLoad: RuntimeLoad
): ValueInspection {
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(new Set());
  return {runtimeLoad, expandedIds, onExpandedChange: setExpandedIds, onInspect};
}
