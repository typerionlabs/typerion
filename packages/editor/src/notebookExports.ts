import type {CheckOutcome} from '@typerionlabs/compiler/browser';
import type {Cell} from '@typerionlabs/format';
import {listSharedTypeNames, writeImportLine} from '@typerionlabs/format/cells';

import type {CellEntry} from '#/state/cells.ts';
import {selectExportsCellName} from '#/state/notebook.ts';
import {useEditorSelector} from '#/state/store.ts';

/*
 * Types.
 */

/** What the notebook shares, and the line that imports it, `undefined` for a notebook with no address. */
export type NotebookExports = {readonly names: readonly string[]; readonly importText: string | undefined};

/*
 * Hooks.
 */

/**
 * What the notebook shares when `cell` is its exports cell, or `undefined` for any other cell, imported
 * by `specifier` when the notebook has one. Types and values both come from the source the newest check
 * read, since the editor owns live code.
 */
export function useNotebookExports(
  cell: Pick<Cell, 'name' | 'language' | 'source'>,
  entry: Pick<CellEntry, 'checked' | 'valueExports'>,
  specifier: string | undefined
): NotebookExports | undefined {
  const isExportsCell = useEditorSelector(selectExportsCellName) === cell.name;
  if (!isExportsCell) {
    return undefined;
  }
  const source = entry.checked?.source ?? cell.source;
  return computeNotebookExports({language: cell.language, source}, entry.valueExports, specifier);
}

/*
 * Helpers.
 */

/** Each cell's exported value names, or `undefined` when the check built nothing to read them from. */
export function listValueExports(outcome: CheckOutcome): Record<string, string[]> | undefined {
  const built = outcome.kind === 'checked' ? outcome.result.built : undefined;
  if (built === undefined) {
    return undefined;
  }
  return Object.fromEntries(
    [...built.valueExportsByCell].map(([cellName, exports]) => [cellName, [...exports.names]])
  );
}

/**
 * The value names each cell and imported notebook shares, by its address, `cell:<name>` or the notebook's
 * own, as the newest check that built found them. Empty when it built nothing.
 */
export function listSharedNames(outcome: CheckOutcome): ReadonlyMap<string, readonly string[]> {
  const built = outcome.kind === 'checked' ? outcome.result.built : undefined;
  if (built === undefined) {
    return new Map();
  }
  const cells = [...built.valueExportsByCell].map(
    ([cellName, exports]) => [`cell:${cellName}`, exports.names] as const
  );
  const dependencies = built.dependencies;
  const nodes = [...(dependencies?.imports ?? [])].flatMap(([specifier, module]) => {
    const exports = dependencies?.valueExportsByModule.get(module);
    return exports === undefined ? [] : [[specifier, exports.names] as const];
  });
  return new Map([...cells, ...nodes]);
}

/**
 * The names a notebook shares from its exports cell, its values then the types it exports, and the
 * line that imports them by `specifier` once a check has found the values.
 */
export function computeNotebookExports(
  cell: Pick<Cell, 'language' | 'source'>,
  valueNames: readonly string[] | undefined,
  specifier: string | undefined
): NotebookExports {
  const shares = {values: valueNames ?? [], types: listSharedTypeNames(cell)};
  // Before a check has built, the values aren't known, so a line would offer the types alone.
  const isImportable = specifier !== undefined && valueNames !== undefined;
  const importText = isImportable ? writeImportLine(specifier, cell.language, shares) : undefined;
  return {names: [...new Set([...shares.values, ...shares.types])], importText};
}
