import {checkIsCellSourcePath} from '#/notebookProgram.ts';
import type {NotebookProgram, ProgramCell} from '#/notebookProgram.ts';
import {computeSpan} from '#/sourcePositions.ts';
import {checkIsSqlLocal, computeSqlReadEdits} from '#/sqlCells.ts';
import {mapTextSpan} from '#/textCells.ts';
import type {CellReferences, CellSpan, ReferencesAnswer, TypeScriptLocation} from '#/types/language.ts';

/**
 * The uses that sit in a cell's text, by cell in notebook order, a query's at each place it names the
 * export. A use in a module Typerion made, such as a data cell's, or outside the notebook has no place
 * in a cell to show, so it's left out. A query that reads the name some other way is unlisted.
 */
export function computeCellReferences(
  locations: readonly TypeScriptLocation[],
  program: NotebookProgram,
  files: ReadonlyMap<string, string>
): ReferencesAnswer {
  const placed = program.cells.map(cell => ({
    cell,
    found: locations
      .filter(location => checkIsCellSourcePath(cell, location.path))
      .map(location => placeSpans(cell, files.get(location.path) ?? '', location))
  }));
  return {
    firstReads: [],
    places: placed.flatMap(({cell, found}) =>
      groupSpans(
        cell,
        found.flatMap(spans => spans ?? [])
      )
    ),
    unlisted: placed.flatMap(({cell, found}) =>
      found.some(spans => spans === undefined) ? [{cell: cell.name, kind: 'sql' as const}] : []
    )
  };
}

/*
 * Helpers.
 */

/** A cell's places, each once, in source order, or none when it has none. */
function groupSpans(cell: ProgramCell, spans: readonly CellSpan[]): readonly CellReferences[] {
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
}

/**
 * A text cell's module copies each live value as written, so only a span copied whole maps back. A
 * query's module imports what it reads, so a use there is each place the query names it, or none at
 * all, `undefined`, when the query reads it some way a search can't place.
 */
function placeSpans(
  cell: ProgramCell,
  text: string,
  location: TypeScriptLocation
): readonly CellSpan[] | undefined {
  const {module} = cell;
  const span = computeSpan(text, location.range);
  if (module.kind === 'source') {
    return [span];
  }
  if (module.kind === 'sql') {
    const name = text.slice(span.from, span.to);
    // A query's module reads each name through a local of its own, which the query never names.
    if (checkIsSqlLocal(name)) {
      return [];
    }
    return computeSqlReadEdits(cell.source, text, module.importSpan, span, name)?.map(({from, to}) => ({
      from,
      to
    }));
  }
  if (module.kind !== 'text') {
    return [];
  }
  const mapped = mapTextSpan(module.mapping, span, location.path);
  return mapped === undefined ? [] : [mapped];
}
