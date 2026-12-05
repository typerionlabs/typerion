import {expect, it} from 'vite-plus/test';

import {describeMissingNameImport, findMissingNameImport, readMissingName} from '#/cells/missingNames.ts';

/*
 * Tests.
 */

it.each([
  ['py', 'import pandas as pd', 'pd', 'import pandas as pd'],
  ['py', 'from numpy import array as a', 'a', 'from numpy import array as a'],
  ['py', 'import pandas as pd; total = 1', 'pd', 'import pandas as pd'],
  ['py', 'from numpy import (\n    array as a, # rows\n    pi,\n)', 'a', 'from numpy import array as a'],
  ['py', 'from cell.data import rows as values', 'values', 'from cell.data import rows as values'],
  [
    'ts',
    "import {rows as values, total} from 'cell:data'",
    'values',
    "import {rows as values} from 'cell:data'"
  ],
  ['py', "rows = [1]\n__all__ = ['rows']", 'rows', 'from cell.first_cell import rows'],
  ['ts', "import * as Plot from '@observablehq/plot'", 'Plot', "import * as Plot from '@observablehq/plot'"],
  ['ts', 'export const rows = [1]', 'rows', "import {rows} from 'cell:first-cell'"],
  ['r', "#' @export\nrows <- c(1)", 'rows', 'rows <- cell.first_cell::rows']
] as const)('teaches the actual %s import for %s', async (language, source, name, expected) => {
  const cells = [
    {name: 'first-cell', language, source},
    {name: 'use', language, source: name}
  ];
  const imported = await findMissingNameImport(cells, 'use', name);
  expect(imported).toEqual({line: expected});
  expect(describeMissingNameImport(imported!)).toBe(
    `Each cell imports what it uses, so add \`${expected}\` in this cell.`
  );
});

it('does not turn comments or nested imports into advice', async () => {
  const cells = [
    {name: 'first', language: 'py', source: '# import pandas as pd\ndef f():\n    import numpy as np'},
    {name: 'use', language: 'py', source: 'pd'}
  ] as const;
  expect(await findMissingNameImport(cells, 'use', 'pd')).toBeUndefined();
  expect(await findMissingNameImport(cells, 'use', 'np')).toBeUndefined();
});

it('explains the ordering step before suggesting a later cell import', async () => {
  const imported = await findMissingNameImport(
    [
      {name: 'use', language: 'py', source: 'rows'},
      {name: 'later', language: 'py', source: "rows = [1]\n__all__ = ['rows']"}
    ],
    'use',
    'rows'
  );
  expect(describeMissingNameImport(imported!)).toBe(
    'Each cell imports what it uses, so move cell `later` above this cell and then add `from cell.later import rows` in this cell.'
  );
});

it.each([
  ['py', 'rows = [1]', 'add `rows` to `__all__` in cell `first`'],
  ['ts', 'const rows = [1]', 'export `rows` from cell `first`'],
  ['r', 'rows <- c(1)', "mark `rows` with `#' @export` in cell `first`"]
] as const)(
  'explains how to share a private %s value before importing it',
  async (language, source, instruction) => {
    const imported = await findMissingNameImport(
      [
        {name: 'first', language, source},
        {name: 'use', language, source: 'rows'}
      ],
      'use',
      'rows'
    );
    expect(imported?.share).toEqual({cell: 'first', name: 'rows', instruction});
    expect(describeMissingNameImport(imported!)).toContain(instruction);
  }
);

it.each([
  ["NameError: name 'pd' is not defined. Did you mean: 'id'?", 'pd'],
  ['ReferenceError: rows is not defined', 'rows'],
  ["Error: object 'rows' not found", 'rows'],
  ['Name `pd` used when not defined (unresolved-reference)', 'pd'],
  ["Cannot find name 'rows'.", 'rows'],
  ["ValueError: name 'pd' is not defined", undefined]
])('recognizes only a missing-name error: %s', async (message, expected) => {
  expect(readMissingName(message!)).toBe(expected);
});
