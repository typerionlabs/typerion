import {describe, expect, it} from 'vite-plus/test';

import {readDataTable} from '#/data.ts';
import {readNotebookFile} from '#/readNotebookFile.ts';

/*
 * Constants.
 */

const FILE = [
  '---',
  'typerion: 1',
  '---',
  '',
  'Prose with no marker.',
  '',
  '<!-- cell intro -->',
  '',
  'Marked prose.',
  '',
  '```ts {#a}',
  'export const a = 1;',
  '```',
  ''
].join('\n');

const MALFORMED_COLUMN_ATTRIBUTES = [
  ['key=""', 'invalid-column-name'],
  ['key=%zz', 'invalid-column-name'],
  ['key=%ED%A0%80', 'invalid-column-name'],
  ['set="%20 %zz"', 'invalid-column-name'],
  ['set="first  second"', 'invalid-column-name'],
  ['types="%zz:text"', 'invalid-column-type'],
  ['types="first:text:ignored"', 'invalid-column-type']
] as const;

const DATA_FILE_PREFIX = ['---', 'typerion: 1', '---', '', '```csv {#data}', ''].join('\n');
const DATA_SOURCE_LINE = DATA_FILE_PREFIX.split('\n').length;
const LITERAL_BODY_VALUE = 'literal%00%0D%2520';

const HEADER_NAMES = [
  {wire: '%', name: ''},
  {wire: '"%"', name: ''},
  {wire: '%25', name: '%'},
  {wire: '%2520', name: '%20'},
  {wire: '%00', name: '\0'},
  {wire: '%0D', name: '\r'},
  {wire: '%EF%BB%BFname', name: '\uFEFFname'},
  {wire: '"two%0Alines"', name: 'two\nlines'},
  {wire: '"a%22b"', name: 'a"b'},
  {wire: '%22quoted%22', name: '"quoted"'}
] as const;

const MALFORMED_HEADER_NAMES = ['', '""', '%zz', '%2', '%C3%28', '%ED%A0%80', '%F4%90%80%80'];

/*
 * Tests.
 */

describe('a lock fence written without braces', () => {
  it("warns at the fence that it isn't the lock, even when the file has a lock elsewhere", () => {
    const text = withFences([
      '```toml .lock\n[npm]\naxios = "1.20.0"\n```',
      '```toml {.lock}\n[npm]\nchart = "1.0.0"\n```'
    ]);
    const read = readNotebookFile(text);
    expect(read.notebook?.lock.packages).toEqual({npm: {chart: {version: '1.0.0', sha256: undefined}}});
    expect(read.problems).toEqual([
      {
        severity: 'warning',
        code: 'unread-lock-fence',
        line: 6,
        message: "This fence isn't read as the lock. Write its first line as ```` ```toml {.lock} ````."
      }
    ]);
  });

  it.each(['toml .lockfile', 'toml lock', 'toml', 'toml {.lock}'])('says nothing for ```%s', info => {
    const read = readNotebookFile(withFences([`\`\`\`${info}\n[npm]\naxios = "1.20.0"\n\`\`\``]));
    expect(read.problems.filter(problem => problem.code === 'unread-lock-fence')).toEqual([]);
  });
});

describe('readNotebookFile', () => {
  it('reads canonical notebook pins as imports alongside package pins and kept tables', () => {
    const hash = 'a'.repeat(64);
    const otherHash = 'b'.repeat(64);
    const source = [
      '---',
      'typerion: 1',
      '---',
      '',
      '```toml {.lock}',
      'note = "kept"',
      '[imports]',
      `"typerion:milo/analysis" = "${hash}"`,
      `"typerion:@milo/data-set" = "${otherHash}"`,
      '[npm]',
      'chart = "1.2.3"',
      '[extra]',
      'enabled = true',
      '```'
    ].join('\n');
    const result = readNotebookFile(source);

    expect(result.problems).toEqual([]);
    expect(result.notebook?.lock).toEqual({
      imports: {'typerion:milo/analysis': hash, 'typerion:@milo/data-set': otherHash},
      packages: {npm: {chart: {version: '1.2.3', sha256: undefined}}},
      resolved: {},
      kept: {note: 'kept', extra: {enabled: true}}
    });
  });

  it.each(['', '[imports]'])('omits notebook pins when the lock has no pins: %j', table => {
    const source = ['---', 'typerion: 1', '---', '', '```toml {.lock}', table, '```'].join('\n');
    const result = readNotebookFile(source);

    expect(result.problems).toEqual([]);
    expect(result.notebook?.lock).toEqual({packages: {}, resolved: {}, kept: {}});
  });

  it.each([
    ['typerion:view', `"${'a'.repeat(64)}"`],
    ['typerion:@milo/', `"${'a'.repeat(64)}"`],
    ['typerion:Milo/data', `"${'a'.repeat(64)}"`],
    ['typerion:milo/data/extra', `"${'a'.repeat(64)}"`],
    ['typerion:milo/data', '"abc"'],
    ['typerion:milo/data', `"${'A'.repeat(64)}"`],
    ['typerion:milo/data', `"${'g'.repeat(64)}"`],
    ['typerion:milo/data', '123'],
    ['typerion:milo/data', `{sha256 = "${'a'.repeat(64)}"}`]
  ])('refuses an invalid notebook pin in the wire: %s = %s', (specifier, value) => {
    const source = [
      '---',
      'typerion: 1',
      '---',
      '',
      '```toml {.lock}',
      '[imports]',
      `"${specifier}" = ${value}`,
      '```'
    ].join('\n');
    const result = readNotebookFile(source);

    expect(result.notebook).toBeUndefined();
    expect(result.problems).toEqual(expect.arrayContaining([expect.objectContaining({severity: 'error'})]));
  });

  it("gives each cell's line and its source's first line, in cell order", () => {
    expect(readNotebookFile(FILE).positions).toEqual([
      {name: 'text', line: 5, sourceLine: 5},
      {name: 'intro', line: 7, sourceLine: 8},
      {name: 'a', line: 11, sourceLine: 12}
    ]);
  });

  it.each(MALFORMED_COLUMN_ATTRIBUTES)('refuses malformed column metadata %s', (attributes, code) => {
    const source = [
      '---',
      'typerion: 1',
      '---',
      '',
      `\`\`\`csv {#data ${attributes}}`,
      'name',
      'value',
      '```'
    ].join('\n');
    const result = readNotebookFile(source);
    expect(result.notebook).toBeUndefined();
    expect(result.problems).toEqual([expect.objectContaining({severity: 'error', code, line: 5})]);
  });

  it.each(HEADER_NAMES)('decodes header $wire without interpreting body values', ({wire, name}) => {
    const source = `${DATA_FILE_PREFIX}${wire}\n${LITERAL_BODY_VALUE}\n\`\`\``;
    const result = readNotebookFile(source);
    const cell = result.notebook?.cells.find(candidate => candidate.language === 'data');
    if (cell?.language !== 'data') {
      throw new Error('Expected the decoded data cell.');
    }
    const table = readDataTable(cell);

    expect(table.issues).toEqual([]);
    expect(table.columns.map(column => column.name)).toEqual([name]);
    expect(table.rows.map(row => row.map(field => field.value))).toEqual([[LITERAL_BODY_VALUE]]);
  });

  it.each(MALFORMED_HEADER_NAMES)('refuses malformed header wire %j', wire => {
    const result = readNotebookFile(`${DATA_FILE_PREFIX}${wire}\nvalue\n\`\`\``);

    expect(result.notebook).toBeUndefined();
    expect(result.problems).toEqual([
      expect.objectContaining({code: 'invalid-column-name', line: DATA_SOURCE_LINE})
    ]);
  });

  it('reports a malformed header token on its actual file line', () => {
    const result = readNotebookFile(`${DATA_FILE_PREFIX}"first\nline",%zz\none,two\n\`\`\``);

    expect(result.notebook).toBeUndefined();
    expect(result.problems).toEqual([
      expect.objectContaining({code: 'invalid-column-name', line: DATA_SOURCE_LINE + 1})
    ]);
  });

  it.each([
    {row: 'one', code: 'csv-row-length'},
    {row: '"open', code: 'csv-unclosed-quote'}
  ])('keeps $code on its wire row after decoding a header line break', ({row, code}) => {
    const result = readNotebookFile(`${DATA_FILE_PREFIX}"two%0Alines",count\n${row}\n\`\`\``);

    expect(result.notebook).toBeUndefined();
    expect(result.problems).toEqual([expect.objectContaining({code, line: DATA_SOURCE_LINE + 1})]);
  });
});

/*
 * Helpers.
 */

/** A notebook with one text cell, then each fence in turn. The first fence opens on line 6. */
function withFences(fences: readonly string[]): string {
  return ['---', 'typerion: 1', '---', '', 'Prose.', ...fences.flatMap(fence => [fence, ''])].join('\n');
}
