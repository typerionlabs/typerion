import {readNotebookFile} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import type {UnfollowedReader} from '#/types/language.ts';
import {describeUnfollowedReaders, listRReaders} from '#/unfollowedReaders.ts';

/*
 * Constants.
 */

const LONG_NAME = 'a-cell-whose-name-runs-on-past-any-sentence-a-refusal-can-carry';

/*
 * Tests.
 */

describe('describeUnfollowedReaders', () => {
  it('names one cell with where to change it, by its kind', () => {
    expect(describeUnfollowedReaders([r('a')])).toBe(
      "The R cell `a` reads this name in a way a rename can't follow. Change the name in the cell and here by hand."
    );
    expect(describeUnfollowedReaders([sql('a')])).toBe(
      "The SQL cell `a` reads this name in a way a rename can't follow. Change the name in the query and here by hand."
    );
  });

  it('names two or three of one kind, then the first three and how many more', () => {
    expect(describeUnfollowedReaders([r('a'), r('b')])).toBe(
      "The R cells `a` and `b` read this name in a way a rename can't follow. Change the name in each and here by hand."
    );
    expect(describeUnfollowedReaders([sql('a'), sql('b'), sql('c')])).toBe(
      "The SQL cells `a`, `b` and `c` read this name in a way a rename can't follow. Change the name in each and here by hand."
    );
    expect(describeUnfollowedReaders([r('a'), r('b'), r('c'), r('d'), r('e')])).toBe(
      "The R cells `a`, `b`, `c` and 2 more read this name in a way a rename can't follow. Change the name in each and here by hand."
    );
  });

  it('drops the language for mixed kinds, keeping the order it was given', () => {
    expect(describeUnfollowedReaders([sql('q'), r('b'), sql('c'), r('d')])).toBe(
      "The cells `q`, `b`, `c` and 1 more read this name in a way a rename can't follow. Change the name in each and here by hand."
    );
  });

  it('cuts a long cell name in its middle, keeping its start and its end', () => {
    expect(describeUnfollowedReaders([r(LONG_NAME)])).toContain('`a-cell-whose-name-r…a-refusal-can-carry`');
  });

  it('refuses nothing for no cells', () => {
    expect(describeUnfollowedReaders([])).toBeUndefined();
  });
});

describe('listRReaders', () => {
  it("finds the R cells that read a name, in the notebook's order, and never a string or a comment", () => {
    const cells = readRCells([
      ['late', 'count <- length(cell.source::rows)'],
      ['quoted', '# cell.source::rows\nlabel <- "cell.source::rows"'],
      ['early', 'cell.source:::rows'],
      ['other', 'cell.source::row_count']
    ]);

    expect(listRReaders(cells, 'source', 'rows').map(reader => reader.cell)).toEqual(['late', 'early']);
  });
});

/*
 * Helpers.
 */

function r(cell: string): UnfollowedReader {
  return {cell, kind: 'r'};
}

function sql(cell: string): UnfollowedReader {
  return {cell, kind: 'sql'};
}

/** R cells, read from a notebook, so each is a cell as the format makes one. */
function readRCells(cells: readonly (readonly [string, string])[]) {
  const fences = cells.map(([name, source]) => `\`\`\`r {#${name}}\n${source}\n\`\`\``).join('\n\n');
  const notebook = readNotebookFile(`---\ntyperion: 1\n---\n\n${fences}\n`).notebook;
  if (notebook === undefined) {
    throw new Error('Expected the R cells to read.');
  }
  return notebook.cells;
}
