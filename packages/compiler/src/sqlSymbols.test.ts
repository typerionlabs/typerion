import {readNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {
  describeSqlRenameRefusal,
  describeSqlSymbol,
  findSqlColumnDefinition,
  readSqlSymbolAt
} from '#/sqlSymbols.ts';

/*
 * Constants.
 */

const NOTEBOOK = readNotebook(`---
typerion: 1
---

\`\`\`csv {#missions}
mission,target
Mariner 4,Mars
\`\`\`

\`\`\`sql {#by-target columns="target:text count:number"}
select target, count(*) as count from cell.missions group by target
\`\`\`

\`\`\`sql {#unrun}
select 1
\`\`\`

\`\`\`r {#frames}
#' @export
moons <- data.frame(name = 'Io')
\`\`\`

\`\`\`ts {#planets}
export const since = 1960;
\`\`\`

\`\`\`sql {#query}
select m.target, count(*), count, mission
from cell.missions m join cell.by_target b on b.target = m.target
join cell.unrun join cell.frames.moons
where mission <> 'target' and year > $cell.planets.since -- mission
\`\`\`
`);

const QUERY = NOTEBOOK.cells.find(cell => cell.name === 'query')?.source ?? '';

/*
 * Tests.
 */

describe('readSqlSymbolAt', () => {
  it('reads a column after its alias, and a bare one only one table has', () => {
    expect(describeAt('m.target', 2)).toBe('`target` text, in `cell.missions`.');
    expect(describeAt('mission\n', 1)).toBe('`mission` text, in `cell.missions`.');
  });

  it('reads no column two tables share unqualified, as SQL finds it ambiguous too', () => {
    const source = 'select target from cell.missions, cell.by_target';
    expect(readSqlSymbolAt(NOTEBOOK.cells, 'query', source, 8)).toBe(undefined);
  });

  it('reads an alias before a dot as its table, and refuses to rename it from there', () => {
    expect(describeAt('m.target', 0)).toBe(
      '`cell.missions`\n\nA table from data cell `missions`.\n\nColumns: `mission` text, `target` text.'
    );
    expect(refuseAt('m.target', 0)).toBe(
      'That’s this query’s name for `cell.missions`, so change it in the query.'
    );
  });

  it('reads a call as a function and the same word alone as a column', () => {
    expect(describeAt('count(*)', 1)).toContain('`count(*)` counts every row.');
    expect(describeAt('count, mission', 1)).toBe('`count` number, in `cell.by_target`.');
  });

  it('reads nothing in a string or a comment', () => {
    expect(readSqlSymbolAt(NOTEBOOK.cells, 'query', QUERY, QUERY.indexOf("'target'") + 2)).toBe(undefined);
    expect(readSqlSymbolAt(NOTEBOOK.cells, 'query', QUERY, QUERY.indexOf('-- mission') + 4)).toBe(undefined);
  });

  it("says when a SQL cell's columns aren't known, rather than listing none", () => {
    expect(describeAt('cell.unrun', 6)).toBe(
      '`cell.unrun`\n\nA table from SQL cell `unrun`.\n\nIts columns aren’t known yet.'
    );
  });
});

describe('describeSqlRenameRefusal', () => {
  it("renames only a name another cell shares, and says where a query's other names change", () => {
    expect(refuseAt('moons', 1)).toBe(
      '`moons` is named in R cell `frames`, and R names can’t be renamed, since a name in R can also be a column.'
    );
    expect(refuseAt('frames.moons', 1)).toBe('That’s a cell’s name. Rename the cell by its name instead.');
    expect(refuseAt('count, mission', 1)).toBe('Rename `count` with `as` in the query of cell `by-target`.');
    expect(refuseAt("'target'", 2)).toBe('There’s no table or column to rename here.');
  });
});

describe('the part of a name the cursor is on', () => {
  it('reads the same boundaries for a table and a parameter, and renames neither from `cell`', () => {
    const table = QUERY.indexOf('cell.frames.moons');
    const value = QUERY.indexOf('$cell.planets.since');
    const tableParts = [0, 4, 5, 11, 12, 17].map(at => readPart(table + at));
    const valueParts = [0, 5, 6, 13, 14, 19].map(at => readPart(value + at));

    expect(tableParts).toEqual(['catalog', 'catalog', 'cell', 'cell', 'export', 'export']);
    expect(valueParts).toEqual(['catalog', 'catalog', 'cell', 'cell', 'export', 'export']);
    expect(describeSqlRenameRefusal(readSqlSymbolAt(NOTEBOOK.cells, 'query', QUERY, value + 1))).toBe(
      'There’s no table or column to rename here.'
    );
  });
});

describe('findSqlColumnDefinition', () => {
  it("finds a query's column at the `as` that names it", () => {
    const symbol = readSqlSymbolAt(NOTEBOOK.cells, 'query', QUERY, QUERY.indexOf('count, mission') + 1);
    const source = NOTEBOOK.cells.find(cell => cell.name === 'by-target')?.source ?? '';
    if (symbol?.kind !== 'column') {
      throw new Error('Expected a column.');
    }

    expect(findSqlColumnDefinition(symbol.table, symbol.column.name)).toEqual({
      from: source.indexOf('as count') + 3,
      to: source.indexOf('as count') + 'as count'.length
    });
  });
});

/*
 * Helpers.
 */

function describeAt(text: string, into: number): string | undefined {
  const symbol = readSqlSymbolAt(NOTEBOOK.cells, 'query', QUERY, QUERY.indexOf(text) + into);
  return symbol === undefined ? undefined : describeSqlSymbol(symbol, undefined);
}

function readPart(offset: number): string | undefined {
  const symbol = readSqlSymbolAt(NOTEBOOK.cells, 'query', QUERY, offset);
  return symbol?.kind === 'table' || symbol?.kind === 'value' ? symbol.part : symbol?.kind;
}

function refuseAt(text: string, into: number): string | undefined {
  return describeSqlRenameRefusal(
    readSqlSymbolAt(NOTEBOOK.cells, 'query', QUERY, QUERY.indexOf(text) + into)
  );
}

function readNotebook(text: string): Notebook {
  const read = readNotebookFile(text);
  if (read.notebook === undefined) {
    throw new Error(`Expected the notebook to read, not ${read.problems[0]?.code}.`);
  }
  return read.notebook;
}
