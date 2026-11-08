import fc from 'fast-check';
import {describe, expect, it} from 'vite-plus/test';

import {NotebookWriteError} from '#/problems.ts';
import type {WriteErrorCode} from '#/problems.ts';
import {readNotebookFile} from '#/readNotebookFile.ts';
import type {Cell, Notebook} from '#/types/notebook.ts';
import {writeNotebookFile} from '#/writeNotebookFile.ts';

/*
 * Types.
 */

/** A notebook to write, and the code a writer refuses it with, or `undefined` when it reads back. */
type WriteCase = readonly [label: string, notebook: Notebook, refusal: WriteErrorCode | undefined];

/*
 * Constants.
 */

const EMPTY_NOTEBOOK: Notebook = {
  title: 'T',
  summary: '',
  preview: undefined,
  frontMatter: {},
  cells: [],
  references: '',
  lock: {packages: {}, resolved: {}, kept: {}}
};

const CODE_CELL: Cell = {
  name: 'code',
  language: 'ts',
  source: 'export const code = 1;',
  read: undefined,
  classes: [],
  attributes: [],
  shell: undefined
};

const DATA_CELL: Extract<Cell, {language: 'data'}> = {
  ...CODE_CELL,
  name: 'data',
  language: 'data',
  source: 'name\nRigel',
  key: undefined,
  set: [],
  types: []
};

const R_CELL: Cell = {...CODE_CELL, name: 'fit', language: 'r', source: 'x <- 1', shares: []};

const SQL_CELL: Extract<Cell, {language: 'sql'}> = {
  ...CODE_CELL,
  name: 'query',
  language: 'sql',
  source: 'select 1',
  columns: []
};

const HASH = 'a'.repeat(64);

const MEGABYTE = 1_000_000;

/** Far above a linear scan of a megabyte, and far below a quadratic one. */
const BUDGET_MS = 100;

const NUL_CODE_POINT = 0;
const CR_CODE_POINT = 0x0d;
const FIRST_SURROGATE_CODE_POINT = 0xd800;
const LAST_SURROGATE_CODE_POINT = 0xdfff;
const LAST_UNICODE_CODE_POINT = 0x10ffff;
const MAX_COLUMN_NAME_LENGTH = 64;
const COLUMN_PROPERTY_RUNS = 200;
const COLUMN_PROPERTY_SEED = 0x17a649;

const UNICODE_SCALAR = fc.oneof(
  fc.integer({min: NUL_CODE_POINT, max: FIRST_SURROGATE_CODE_POINT - 1}),
  fc.integer({min: LAST_SURROGATE_CODE_POINT + 1, max: LAST_UNICODE_CODE_POINT})
);

/** CSV headers are raw file text, so NUL is forbidden and CR cannot survive unchanged. */
const CSV_HEADER_SCALAR = fc.oneof(
  fc.integer({min: NUL_CODE_POINT + 1, max: CR_CODE_POINT - 1}),
  fc.integer({min: CR_CODE_POINT + 1, max: FIRST_SURROGATE_CODE_POINT - 1}),
  fc.integer({min: LAST_SURROGATE_CODE_POINT + 1, max: LAST_UNICODE_CODE_POINT})
);

const METADATA_COLUMN_NAME = fc
  .array(UNICODE_SCALAR, {maxLength: MAX_COLUMN_NAME_LENGTH})
  .map(points => String.fromCodePoint(...points));

const CSV_COLUMN_NAME = fc
  .array(CSV_HEADER_SCALAR, {maxLength: MAX_COLUMN_NAME_LENGTH})
  .map(points => String.fromCodePoint(...points));

/** Each case either refuses with its code or reads back as the same notebook, never anything between. */
const CASES: readonly WriteCase[] = [
  [
    'an empty shared name',
    withCells([{...R_CELL, shares: [{name: '', type: 'number'}]}]),
    'invalid-notebook'
  ],
  ['an empty shared type', withCells([{...R_CELL, shares: [{name: 'x', type: ''}]}]), 'invalid-notebook'],
  [
    'a shared type with spaces',
    withCells([{...R_CELL, shares: [{name: 'x', type: 'number | null'}]}]),
    'unwritable-attribute'
  ],
  [
    'a shared type with % outside strings',
    withCells([{...R_CELL, shares: [{name: 'x', type: 'a%20b'}]}]),
    'unwritable-attribute'
  ],
  [
    'a shared type with a spaced string',
    withCells([{...R_CELL, shares: [{name: 'my x', type: '("a b"|"c%")[]'}]}]),
    undefined
  ],
  [
    'a column name with a space',
    withCells([{...SQL_CELL, columns: [{name: 'first launch', type: 'date', hasBlank: true}]}]),
    undefined
  ],
  [
    'a column name with a lone surrogate',
    withCells([{...SQL_CELL, columns: [{name: '\uD800', type: 'text', hasBlank: false}]}]),
    'unwritable-attribute'
  ],
  [
    'a sha256 that is not 64 hex digits',
    withLock({packages: {pypi: {plotly: {version: '7.1.0', sha256: 'XYZ'}}}}),
    'invalid-notebook'
  ],
  ['a hashed entry', withLock({packages: {pypi: {plotly: {version: '7.1.0', sha256: HASH}}}}), undefined],
  ['an ecosystem with no entries', withLock({packages: {npm: {}}}), 'invalid-notebook'],
  [
    'a package named __proto__',
    withLock({packages: {npm: JSON.parse('{"__proto__": {"version": "1", "sha256": null}}') as never}}),
    'reserved-key'
  ],
  [
    'a kept front matter value of undefined',
    {...EMPTY_NOTEBOOK, frontMatter: {theme: undefined}},
    'invalid-notebook'
  ],
  ['a kept front matter date', {...EMPTY_NOTEBOOK, frontMatter: {when: new Date(0)}}, 'invalid-notebook'],
  [
    'kept front matter lists and nulls',
    {...EMPTY_NOTEBOOK, frontMatter: {tags: ['a', 1, true], gone: null}},
    undefined
  ],
  [
    'a kept front matter key the format reads',
    {...EMPTY_NOTEBOOK, frontMatter: {title: 'x'}},
    'reserved-key'
  ],
  ['a title of invisible characters', {...EMPTY_NOTEBOOK, title: '​'}, 'invalid-notebook'],
  ['a title with escapes', {...EMPTY_NOTEBOOK, title: 'say "hi"\t\\  '}, undefined],
  [
    'a kept lock table and date',
    withLock({kept: {nodes: {stars: '2026-11-01', at: new Date('2026-11-01T00:00:00Z')}}}),
    undefined
  ],
  ['a kept lock table named npm', withLock({kept: {npm: {}}}), 'reserved-key'],
  ['a duplicate name', withCells([CODE_CELL, CODE_CELL]), 'duplicate-cell-name'],
  ['a bad name', withCells([{...CODE_CELL, name: 'Code'}]), 'invalid-notebook'],
  ['a preview of no cell', {...EMPTY_NOTEBOOK, preview: 'gone'}, 'unknown-preview-cell'],
  [
    'a kept attribute the language reads',
    withCells([{...CODE_CELL, attributes: [['read', 'code']]}]),
    'unwritable-attribute'
  ],
  [
    'an attribute value with a line break',
    withCells([{...CODE_CELL, attributes: [['note', 'two\nlines']]}]),
    'invalid-notebook'
  ],
  [
    'an attribute value with a backtick',
    withCells([{...CODE_CELL, attributes: [['note', '`x`']]}]),
    'unwritable-attribute'
  ],
  [
    'an attribute value with a tab and quotes',
    withCells([{...CODE_CELL, attributes: [['note', 'a\t"b" }']]}]),
    undefined
  ],
  ['a class with a space', withCells([{...CODE_CELL, classes: ['a b']}]), 'invalid-notebook'],
  [
    'a source holding a fence',
    withCells([{...CODE_CELL, source: 'const md = `\n```ts\nx\n```\n`;\n'}]),
    undefined
  ],
  ['a source with a carriage return', withCells([{...CODE_CELL, source: 'a\rb'}]), 'unwritable-character'],
  [
    'prose with a line that starts a cell',
    withCells([textCell('Before.\n\n<!-- cell sneaky -->\n\nAfter.')]),
    'unwritable-prose'
  ],
  [
    'prose leaving a fence open before a cell',
    withCells([textCell('```bash\nbun run check'), CODE_CELL]),
    'unwritable-prose'
  ],
  [
    'prose leaving a fence open at the end',
    withCells([CODE_CELL, textCell('```bash\nbun run check')]),
    undefined
  ],
  ['prose ending with a line break', withCells([textCell('Hello.\n')]), 'trailing-whitespace'],
  ['prose starting with blank lines', withCells([textCell('\n\nHello.')]), undefined],
  [
    'a text cell with a view',
    withCells([{...textCell('Hello.'), shell: {html: '<p></p>', css: ''}}]),
    undefined
  ]
];

/*
 * Tests.
 */

describe('writeNotebookFile', () => {
  it.each(CASES)('%s', (_label, notebook, refusal) => {
    if (refusal !== undefined) {
      expect(() => writeNotebookFile(notebook)).toThrow(
        expect.objectContaining({name: 'NotebookWriteError', code: refusal})
      );
      return;
    }
    expect(readNotebookFile(writeNotebookFile(notebook)).notebook).toEqual(notebook);
  });

  it('round-trips arbitrary Unicode metadata names, including encoded CR and NUL', () => {
    fc.assert(
      fc.property(METADATA_COLUMN_NAME, name => {
        const notebook = withColumnName(name, DATA_CELL.source);
        expect(readNotebookFile(writeNotebookFile(notebook)).notebook).toEqual(notebook);
      }),
      {
        numRuns: COLUMN_PROPERTY_RUNS,
        seed: COLUMN_PROPERTY_SEED,
        examples: [[''], ['\0'], ['\r'], ['\r\n'], ['%20'], ['%25']]
      }
    );
  });

  it('round-trips arbitrary canonical CSV headers without changing their names', () => {
    fc.assert(
      fc.property(CSV_COLUMN_NAME, name => {
        const source = `"${name.replaceAll('"', '""')}"\nvalue`;
        const notebook = withColumnName(name, source);
        expect(readNotebookFile(writeNotebookFile(notebook)).notebook).toEqual(notebook);
      }),
      {
        numRuns: COLUMN_PROPERTY_RUNS,
        seed: COLUMN_PROPERTY_SEED,
        examples: [[''], ['first name'], ['a:b'], ['%'], ['"quoted"'], ['line\nbreak']]
      }
    );
  });

  it('throws a `NotebookWriteError`', () => {
    expect(() => writeNotebookFile(withCells([CODE_CELL, CODE_CELL]))).toThrow(NotebookWriteError);
  });

  it('compacts a megabyte-long shared type in linear time', () => {
    const type = `${'"\\'.repeat(MEGABYTE / 2)} `;
    const notebook = withCells([{...R_CELL, shares: [{name: 'x', type}]}]);
    const start = performance.now();
    expect(() => writeNotebookFile(notebook)).toThrow(NotebookWriteError);
    expect(performance.now() - start).toBeLessThan(BUDGET_MS);
  });
});

/*
 * Helpers.
 */

function withColumnName(name: string, source: string): Notebook {
  return withCells([
    {...DATA_CELL, source, key: name, set: [name], types: [{name, type: 'text'}]},
    {...SQL_CELL, columns: [{name, type: 'text', hasBlank: false}]}
  ]);
}

function withCells(cells: readonly Cell[]): Notebook {
  return {...EMPTY_NOTEBOOK, cells};
}

function withLock(lock: Partial<Notebook['lock']>): Notebook {
  return {...EMPTY_NOTEBOOK, lock: {...EMPTY_NOTEBOOK.lock, ...lock}};
}

function textCell(source: string): Cell {
  return {...CODE_CELL, name: 'intro', language: 'md', source};
}
