import {checkIsCellSourcePath} from '#/notebookProgram.ts';
import type {NotebookProgram, ProgramCell} from '#/notebookProgram.ts';
import {computeSpan} from '#/sourcePositions.ts';
import {computeSqlReadEdits} from '#/sqlCells.ts';
import {mapTextSpan} from '#/textCells.ts';
import type {CellReferences, CellSpan, TypeScriptLocation} from '#/types/language.ts';

/**
 * The uses that sit in a cell's text, by cell in notebook order, a query's at each place it names the
 * export. A use in a module Typerion made, such as a data cell's, or outside the notebook has no place
 * in a cell to show, so it's left out.
 */
export function computeCellReferences(
  locations: readonly TypeScriptLocation[],
  program: NotebookProgram,
  files: ReadonlyMap<string, string>
): readonly CellReferences[] {
  return program.cells.flatMap(cell => {
    const spans = locations
      .filter(location => checkIsCellSourcePath(cell, location.path))
      .flatMap(location => placeSpans(cell, files.get(location.path) ?? '', location));
    if (spans.length === 0) {
      return [];
    }
    const unique = [...new Map(spans.map(span => [`${span.from}:${span.to}`, span])).values()];
    return [
      {
        cell: cell.name,
        source: cell.source,
        spans: unique.toSorted((left, right) => left.from - right.from || left.to - right.to)
      }
    ];
  });
}

/*
 * Helpers.
 */

/**
 * A text cell's module copies each live value as written, so only a span copied whole maps back. A
 * query's module imports what it reads, so a use there is each place the query names it.
 */
function placeSpans(cell: ProgramCell, text: string, location: TypeScriptLocation): readonly CellSpan[] {
  const {module} = cell;
  const span = computeSpan(text, location.range);
  if (module.kind === 'source') {
    return [span];
  }
  if (module.kind === 'sql') {
    const name = text.slice(span.from, span.to);
    const reads = computeSqlReadEdits(cell.source, text, module.importSpan, span, name) ?? [];
    return reads.map(({from, to}) => ({from, to}));
  }
  if (module.kind !== 'text') {
    return [];
  }
  const mapped = mapTextSpan(module.mapping, span, location.path);
  return mapped === undefined ? [] : [mapped];
}
