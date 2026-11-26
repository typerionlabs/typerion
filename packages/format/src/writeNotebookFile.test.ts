import fc from 'fast-check';
import {describe, expect, it} from 'vite-plus/test';

import {COLUMN_NAME} from '#/columnName.fixture.ts';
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

/**
 * A megabyte parses in milliseconds when linear. A quadratic or backtracking
 * regression takes minutes, so this catches blowups without failing under
 * shared CPU load.
 */
const CATASTROPHIC_MS = 3000;

const COLUMN_PROPERTY_RUNS = 200;
const COLUMN_PROPERTY_SEED = 0x17a649;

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
  it.each(['\n', ' \t\n\n', '   '])(
    'saves pasted Markdown ending in %j without changing code or interior spacing',
    ending => {
      const prose = '# Coffee sales\n\nKeep  these spaces.';
      const code = {...CODE_CELL, source: 'export const sales = [1, 2];\n'};
      const notebook = withCells([textCell(`${prose}${ending}`), code]);
      const saved = readNotebookFile(writeNotebookFile(notebook));
      expect(saved.notebook?.cells).toEqual([textCell(prose), code]);
      expect(notebook.cells[0]?.source).toBe(`${prose}${ending}`);
    }
  );
  it('round-trips exact notebook pins with package pins and kept lock tables', () => {
    const notebook = {
      ...EMPTY_NOTEBOOK,
      lock: {
        packages: {npm: {chart: {version: '1.2.3', sha256: HASH}}},
        resolved: {pypi: {dep: {version: '2.0.0', sha256: undefined}}},
        kept: {note: 'kept', extra: {enabled: true}},
        imports: {'typerion:milo/analysis': HASH, 'typerion:@milo/data-set': 'b'.repeat(64)}
      }
    };
    const source = writeNotebookFile(notebook);
    const result = readNotebookFile(source);

    expect(source).toContain('[imports]');
    expect(result.problems).toEqual([]);
    expect(result.notebook).toEqual(notebook);
  });

  it.each([
    ['omitted', EMPTY_NOTEBOOK],
    ['empty', {...EMPTY_NOTEBOOK, lock: {...EMPTY_NOTEBOOK.lock, imports: {}}}]
  ])('omits an %s imports table when writing', (_label, notebook) => {
    const source = writeNotebookFile(notebook);
    const result = readNotebookFile(source);

    expect(source).not.toContain('[imports]');
    expect(result.problems).toEqual([]);
    expect(result.notebook).toEqual(EMPTY_NOTEBOOK);
  });

  it.each([
    ['typerion:view', HASH],
    ['typerion:@milo/', HASH],
    ['typerion:Milo/data', HASH],
    ['typerion:milo/data/extra', HASH],
    ['typerion:milo/data', 'abc'],
    ['typerion:milo/data', 'A'.repeat(64)],
    ['typerion:milo/data', 'g'.repeat(64)]
  ])('refuses an invalid notebook pin at the writer boundary: %s = %j', (specifier, hash) => {
    const notebook = {
      ...EMPTY_NOTEBOOK,
      lock: {...EMPTY_NOTEBOOK.lock, imports: {[specifier]: hash}}
    };

    expect(() => writeNotebookFile(notebook)).toThrow(NotebookWriteError);
  });

  it('refuses a kept imports table that would collide with notebook pins', () => {
    const notebook = withLock({kept: {imports: {'typerion:milo/data': HASH}}});

    expect(() => writeNotebookFile(notebook)).toThrow(
      expect.objectContaining({name: 'NotebookWriteError', code: 'reserved-key'})
    );
  });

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
      fc.property(COLUMN_NAME, name => {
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

  it('round-trips every valid Unicode header name through the whole notebook file', () => {
    fc.assert(
      fc.property(COLUMN_NAME, name => {
        const source = `"${name.replaceAll('"', '""')}"\nvalue`;
        const notebook = withColumnName(name, source);
        expect(readNotebookFile(writeNotebookFile(notebook)).notebook).toEqual(notebook);
      }),
      {
        numRuns: COLUMN_PROPERTY_RUNS,
        seed: COLUMN_PROPERTY_SEED,
        examples: [
          [''],
          ['\0'],
          ['\r'],
          ['\r\n'],
          ['\uFEFFname'],
          ['first name'],
          ['a:b'],
          ['%'],
          ['%00'],
          ['%20'],
          ['"quoted"'],
          ['line\nbreak'],
          ['🪐']
        ]
      }
    );
  });

  it.each([
    '"two\rlines",plain\n%00,%0D',
    '"two\r\nlines",plain\n%20,%25',
    '"zero\0name",plain\n%00,%2520',
    '\uFEFFname,plain\n%00,%0D',
    '"",plain\n%00,%0D',
    ',plain\n%00,%0D',
    '""tail,"a""b","a"suffix\nfirst,second,third',
    'name,',
    ',',
    '\n',
    ''
  ])('preserves exact decoded CSV source and quoting through file encoding: %j', source => {
    const notebook = withCells([{...DATA_CELL, source}]);

    expect(readNotebookFile(writeNotebookFile(notebook)).notebook).toEqual(notebook);
  });

  it('throws a `NotebookWriteError`', () => {
    expect(() => writeNotebookFile(withCells([CODE_CELL, CODE_CELL]))).toThrow(NotebookWriteError);
  });

  it('compacts a megabyte-long shared type in linear time', {tags: ['@timing']}, () => {
    const type = `${'"\\'.repeat(MEGABYTE / 2)} `;
    const notebook = withCells([{...R_CELL, shares: [{name: 'x', type}]}]);
    const start = performance.now();
    expect(() => writeNotebookFile(notebook)).toThrow(NotebookWriteError);
    expect(performance.now() - start).toBeLessThan(CATASTROPHIC_MS);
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
