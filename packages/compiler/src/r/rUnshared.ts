/*
 * An R cell that reads a name another cell doesn't share, found from the notebook's sources as it's typed,
 * in the words R's own run says it.
 */

import type {Cell} from '@typerionlabs/format';
import {listNativeImportedNames, SHARE_HINTS} from '@typerionlabs/format/cells';

import {computeCellModule} from '#/pythonChecker/pythonProject.ts';
import type {SourceProblem, ValueExports} from '#/types/compile.ts';

/*
 * Constants.
 */

const UNSHARED_CODE = 'r-unshared';

const CELL_SPECIFIER_PREFIX = 'cell:';

/*
 * Helpers.
 */

/**
 * Each `cell.x::name` an R cell reads at its top level that cell x doesn't share. A read inside a
 * function or under an `if` may never run, and a cell whose shared names are only partly known may share
 * it, so neither is flagged.
 */
export function computeRUnsharedProblems(
  cells: readonly Cell[],
  valueExportsByCell: ReadonlyMap<string, ValueExports>,
  codeNamesByCell: ReadonlyMap<string, ReadonlySet<string>>
): readonly SourceProblem[] {
  return listUnsharedReads(cells, valueExportsByCell).map(({cell, read, owner, shared}) => {
    const code = codeNamesByCell.get(owner.name);
    const reachable = shared.filter(name => code?.has(name) !== true);
    return {
      cell,
      span: {from: read.from, to: read.to},
      severity: 'error',
      code: UNSHARED_CODE,
      message: describeUnshared(owner, reachable)
    };
  });
}

/**
 * The TypeScript cells an R cell reads an unshared name from, with what each shares, whose code names
 * the run leaves out of its sentence, so the check must learn them to say the same.
 */
export function listRUnsharedTypeScriptOwners(
  cells: readonly Cell[],
  valueExportsByCell: ReadonlyMap<string, ValueExports>
): readonly {readonly cell: string; readonly names: readonly string[]}[] {
  const owners = listUnsharedReads(cells, valueExportsByCell).filter(({owner}) => owner.language === 'ts');
  return [...new Map(owners.map(({owner, shared}) => [owner.name, shared]))].map(([cell, names]) => ({
    cell,
    names
  }));
}

/** Each top-level read of a name its owner cell doesn't share, where what the owner shares is known whole. */
function listUnsharedReads(cells: readonly Cell[], valueExportsByCell: ReadonlyMap<string, ValueExports>) {
  const byName = new Map(cells.map(cell => [cell.name, cell]));
  return cells
    .filter(cell => cell.language === 'r')
    .flatMap(cell =>
      listNativeImportedNames(cell.source, 'r').flatMap(read => {
        if (!read.specifier.startsWith(CELL_SPECIFIER_PREFIX)) {
          return [];
        }
        const owner = byName.get(read.specifier.slice(CELL_SPECIFIER_PREFIX.length));
        const shared = owner === undefined ? undefined : valueExportsByCell.get(owner.name);
        if (owner === undefined || shared?.completeness !== 'complete' || shared.names.includes(read.name)) {
          return [];
        }
        return [{cell: cell.name, read, owner, shared: shared.names}];
      })
    );
}

/** `cell.source shares value. Export a name from that cell to share it.`, as R's run says it. */
function describeUnshared(owner: Cell, names: readonly string[]): string {
  const path = `cell.${computeCellModule(owner.name)}`;
  const listed = names.length === 0 ? 'nothing' : names.toSorted().join(', ');
  return `${path} shares ${listed}. ${SHARE_HINTS[readShareLanguage(owner)]}`;
}

function readShareLanguage(owner: Cell): keyof typeof SHARE_HINTS {
  if (owner.language === 'py') {
    return 'python';
  }
  return owner.language === 'r' ? 'r' : 'typescript';
}
