import {readNotebookFile} from '@typerionlabs/format';
import type {Cell} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {computeRUnsharedProblems} from '#/r/rUnshared.ts';
import type {ValueExports} from '#/types/compile.ts';

/*
 * Tests.
 */

describe('computeRUnsharedProblems', () => {
  it("flags a top-level read of a name another cell doesn't share, in the words R's run says it", () => {
    const cells = readCells([
      ['ts', 'fetch-users', 'export const users = 1;'],
      ['py', 'model', 'fit = 2'],
      ['r', 'summary', "#' @export\nmean_age <- 3"],
      ['r', 'report', 'a <- cell.fetch_users::hidden\nb <- cell.model::fit\nc <- cell.summary::median_age']
    ]);
    const report = cells.find(cell => cell.name === 'report')?.source ?? '';

    expect(
      computeRUnsharedProblems(
        cells,
        complete({'fetch-users': ['users', 'format'], model: [], summary: ['mean_age'], report: []}),
        new Map([['fetch-users', new Set(['format'])]])
      )
    ).toEqual([
      unshared('hidden', report, 'cell.fetch_users shares users. Export a name from that cell to share it.'),
      unshared('fit', report, 'cell.model shares nothing. Add a name to that cell’s `__all__` to share it.'),
      unshared(
        'median_age',
        report,
        "cell.summary shares mean_age. Mark a name `#' @export` in that cell to share it."
      )
    ]);
  });

  it('leaves a shared name, a read that may never run, and a cell whose names are only partly known', () => {
    const cells = readCells([
      ['ts', 'source', 'export const shown = 1;'],
      ['ts', 'partial', 'export * from "npm:left-pad";'],
      [
        'r',
        'reader',
        'a <- cell.source::shown\nf <- function() cell.source::hidden\nb <- cell.partial::anything'
      ]
    ]);
    const catalog = new Map<string, ValueExports>([
      ['source', {names: ['shown'], completeness: 'complete'}],
      ['partial', {names: [], completeness: 'partial'}]
    ]);

    expect(computeRUnsharedProblems(cells, catalog, new Map())).toEqual([]);
  });
});

/*
 * Helpers.
 */

function unshared(name: string, source: string, message: string) {
  const from = source.indexOf(`::${name}`) + 2;
  return {
    cell: 'report',
    span: {from, to: from + name.length},
    severity: 'error',
    code: 'r-unshared',
    message
  };
}

function complete(
  namesByCell: Readonly<Record<string, readonly string[]>>
): ReadonlyMap<string, ValueExports> {
  return new Map(
    Object.entries(namesByCell).map(
      ([cellName, names]) => [cellName, {names, completeness: 'complete'}] as const
    )
  );
}

function readCells(cells: readonly (readonly [string, string, string])[]): readonly Cell[] {
  const fences = cells
    .map(([language, name, source]) => `\`\`\`${language} {#${name}}\n${source}\n\`\`\``)
    .join('\n\n');
  const notebook = readNotebookFile(`---\ntyperion: 1\n---\n\n${fences}\n`).notebook;
  if (notebook === undefined) {
    throw new Error('Expected the cells to read.');
  }
  return notebook.cells;
}
