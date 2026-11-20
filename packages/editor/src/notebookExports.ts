import type {CheckOutcome} from '@typerionlabs/compiler/browser';
import type {Cell} from '@typerionlabs/format';
import {listSharedTypeNames} from '@typerionlabs/format/cells';

import type {CellEntry} from '#/state/cells.ts';
import {selectExportsCellName} from '#/state/notebook.ts';
import {useEditorSelector} from '#/state/store.ts';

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
 * The names the notebook shares when `cell` is its exports cell, or `undefined` for any other cell.
 * Types and values both come from the source the newest check read, since the editor owns live code.
 */
export function useNotebookExports(
  cell: Pick<Cell, 'name' | 'language' | 'source'>,
  entry: Pick<CellEntry, 'checked' | 'valueExports'>
): readonly string[] | undefined {
  const isExportsCell = useEditorSelector(selectExportsCellName) === cell.name;
  if (!isExportsCell) {
    return undefined;
  }
  const source = entry.checked?.source ?? cell.source;
  return listNotebookExports({language: cell.language, source}, entry.valueExports);
}

/** The names a notebook shares from its exports cell: its values, then the types it exports. */
export function listNotebookExports(
  cell: Pick<Cell, 'language' | 'source'>,
  valueNames: readonly string[] | undefined
): readonly string[] {
  return [...new Set([...(valueNames ?? []), ...listSharedTypeNames(cell)])];
}
