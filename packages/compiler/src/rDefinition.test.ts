import {readNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {answerRDefinition} from '#/rDefinition.ts';

/*
 * Constants.
 */

const NOTEBOOK = readCells([
  ['fetch-users', "#' @export\nusers <- data.frame(id = 1:3)"],
  [
    'report',
    [
      'total <- nrow(cell.fetch_users::users)',
      'phi <- typerion.math.constants::GOLDEN_RATIO',
      'label = paste("total", total)',
      'later <- rnorm(total)'
    ].join('\n')
  ]
]);

const REPORT = NOTEBOOK.cells.find(cell => cell.name === 'report')?.source ?? '';

/*
 * Tests.
 */

describe('answerRDefinition', () => {
  it("goes from a name another cell shares to that cell's export", () => {
    expect(answerRDefinition(NOTEBOOK, 'report', at('users)'))).toEqual([
      {kind: 'export', cell: 'fetch-users', name: 'users'}
    ]);
  });

  it('goes from a name another notebook shares to that notebook', () => {
    expect(answerRDefinition(NOTEBOOK, 'report', at('GOLDEN_RATIO'))).toEqual([
      {kind: 'node', specifier: 'typerion:math/constants', name: 'GOLDEN_RATIO'}
    ]);
  });

  it("goes from a name to the cell's first top-level assignment of it, by `<-` or `=`", () => {
    const total = REPORT.indexOf('total');
    const label = REPORT.indexOf('label');

    expect(answerRDefinition(NOTEBOOK, 'report', at('total)'))).toEqual([
      {kind: 'cell', cell: 'report', from: total, to: total + 'total'.length}
    ]);
    expect(answerRDefinition(NOTEBOOK, 'report', label)).toEqual([
      {kind: 'cell', cell: 'report', from: label, to: label + 'label'.length}
    ]);
  });

  it('skips a comparison, so `n == 1` never defines `n`', () => {
    const compared = readCells([['compare', 'n == 1\nn <- 2']]);
    const assigned = 'n == 1\n'.length;

    expect(answerRDefinition(compared, 'compare', 0)).toEqual([
      {kind: 'cell', cell: 'compare', from: assigned, to: assigned + 1}
    ]);
  });

  it('answers nothing in a string, for a package function, or for a cell the notebook lacks', () => {
    const missing = readCells([['alone', 'n <- cell.gone::rows']]);

    expect(answerRDefinition(NOTEBOOK, 'report', at('"total"') + 2)).toEqual([]);
    expect(answerRDefinition(NOTEBOOK, 'report', at('rnorm'))).toEqual([]);
    expect(answerRDefinition(missing, 'alone', 'n <- cell.gone::r'.length)).toEqual([]);
  });
});

/*
 * Helpers.
 */

/** An offset inside the first place `text` starts in the report cell. */
function at(text: string): number {
  return REPORT.indexOf(text) + 1;
}

function readCells(cells: readonly (readonly [string, string])[]): Notebook {
  const fences = cells.map(([name, source]) => `\`\`\`r {#${name}}\n${source}\n\`\`\``).join('\n\n');
  const notebook = readNotebookFile(`---\ntyperion: 1\n---\n\n${fences}\n`).notebook;
  if (notebook === undefined) {
    throw new Error('Expected the R cells to read.');
  }
  return notebook;
}
