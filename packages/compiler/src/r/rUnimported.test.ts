import {readNotebookFile} from '@typerionlabs/format';
import type {Cell} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {computeRUnimportedProblems} from '#/r/rUnimported.ts';
import type {ValueExports} from '#/types/compile.ts';

/*
 * Constants.
 */

const SETUP = "library(readr)\n#' @export\npenguins <- read_csv('data/penguins.csv')\ncars <- 2\namount <- 3";

/*
 * Tests.
 */

describe('computeRUnimportedProblems', () => {
  it("notes a name a cell above shares, which R would otherwise find in a package's data", async () => {
    const plot = 'ggplot(penguins, aes(flipper_length_mm, body_mass_g)) + geom_point()';
    const cells = readCells([
      ['r', 'setup', SETUP],
      ['r', 'plot', plot]
    ]);

    expect(await computeRUnimportedProblems(cells, exportsOf({setup: ['penguins']}))).toEqual([
      {
        cell: 'plot',
        span: {from: plot.indexOf('penguins'), to: plot.indexOf('penguins') + 'penguins'.length},
        severity: 'warning',
        code: 'r-unimported',
        message: 'Each cell imports what it uses, so add `penguins <- cell.setup::penguins` in this cell.',
        fixes: [
          {
            kind: 'edit',
            title: 'Import penguins',
            edits: [{from: 0, to: 0, insert: 'penguins <- cell.setup::penguins\n'}]
          }
        ]
      }
    ]);
  });

  it('asks to share a name a cell above defines but keeps to itself, and counts a read before its own definition', async () => {
    const cells = readCells([
      ['r', 'setup', SETUP],
      ['r', 'doubled', 'cars <- cars * 2']
    ]);

    expect(await computeRUnimportedProblems(cells, exportsOf({setup: ['penguins']}))).toMatchObject([
      {
        cell: 'doubled',
        span: {from: 8, to: 12},
        message:
          "Each cell imports what it uses, so mark `cars` with `#' @export` in cell `setup` and then add `cars <- cell.setup::cars` in this cell.",
        fixes: [{kind: 'share', title: 'Export cars from setup', cell: 'setup', name: 'cars'}]
      }
    ]);
  });

  it("leaves an imported or redefined name, another cell's read of it, a column, an argument, text, a name no dataset has and cells below", async () => {
    const cells = readCells([
      ['r', 'setup', SETUP],
      [
        'r',
        'reader',
        [
          'penguins <- cell.setup::penguins',
          'cars <- 3',
          'f <- function(x, penguins) penguins$cars + x',
          'g <- dplyr::filter(penguins, cars = 1)',
          "# penguins and cars in a comment, and 'penguins' in a string"
        ].join('\n')
      ],
      ['r', 'direct', 'n <- nrow(cell.setup::penguins)\nm <- other$penguins'],
      ['r', 'looped', 'for (cars in 1:3) print(cars)\n10 -> penguins\nprint(penguins)'],
      ['r', 'column', 'print(amount)'],
      ['r', 'below-user', 'print(mpg)'],
      ['r', 'later', "#' @export\nmpg <- 1"]
    ]);

    expect(await computeRUnimportedProblems(cells, exportsOf({setup: ['penguins'], later: ['mpg']}))).toEqual(
      []
    );
  });

  it('notes a name another language shares, and a call never counts as a read', async () => {
    const cells = readCells([
      ['py', 'model', "iris = 2\nwomen = 3\n__all__ = ['women', 'iris']"],
      ['r', 'report', 'iris(1)\nprint(women)']
    ]);

    expect(await computeRUnimportedProblems(cells, exportsOf({model: ['women', 'iris']}))).toMatchObject([
      {
        cell: 'report',
        message: 'Each cell imports what it uses, so add `women <- cell.model::women` in this cell.'
      }
    ]);
  });
});

/*
 * Helpers.
 */

function exportsOf(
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
