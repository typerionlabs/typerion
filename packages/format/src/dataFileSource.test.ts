import {describe, expect, it} from 'vite-plus/test';

import {readDataTable} from '#/data.ts';
import {decodeDataFileSource, encodeDataFileSource, mapDataSourcePoint} from '#/dataFileSource.ts';
import {mapCellSourceRange, readNotebookFile} from '#/readNotebookFile.ts';

/*
 * Constants.
 */

const FILE_PREFIX = ['---', 'typerion: 1', '---', '', '```csv {#data}', ''].join('\n');
const FIRST_SOURCE_LINE = FILE_PREFIX.split('\n').length;

/*
 * Tests.
 */

describe('notebook header source', () => {
  it('encodes name payloads while retaining quoted-prefix spelling and literal rows', () => {
    const source = '"a""b"%20,"",\n%00,%0D,%2520';
    const wire = encodeDataFileSource(source, 'data');

    expect(wire).toBe('"a%22b"%2520,"%",%\n%00,%0D,%2520');
    expect(decodeDataFileSource(wire, FIRST_SOURCE_LINE).source).toBe(source);
  });

  it('distinguishes an empty table, a lone empty name and an unquoted empty header with rows', () => {
    expect(decodeDataFileSource('', FIRST_SOURCE_LINE).source).toBe('');
    expect(decodeDataFileSource('%', FIRST_SOURCE_LINE).source).toBe('""');
    expect(decodeDataFileSource('%\nvalue', FIRST_SOURCE_LINE).source).toBe('\nvalue');
  });

  it.each([
    {wire: '"a"%22b', name: 'a"b'},
    {wire: '"a"b%2Cc', name: 'ab,c'}
  ])('keeps decoded suffix syntax inside one name: $wire', ({wire, name}) => {
    const decoded = decodeDataFileSource(`${wire}\nvalue`, FIRST_SOURCE_LINE);
    const table = readDataTable({name: 'data', source: decoded.source, key: undefined, set: [], types: []});

    expect(table.issues).toEqual([]);
    expect(table.columns.map(column => column.name)).toEqual([name]);
    expect(table.rows.map(row => row.map(field => field.value))).toEqual([['value']]);
  });

  it('decodes a whole UTF-8 name even when a wire quote boundary splits its escape sequence', () => {
    const wire = '"%E2"%82%AC,next\nv,1';
    const decoded = decodeDataFileSource(wire, FIRST_SOURCE_LINE);
    const table = readDataTable({name: 'data', source: decoded.source, key: undefined, set: [], types: []});

    expect(table.columns.map(column => column.name)).toEqual(['€', 'next']);
    expect(table.rows.map(row => row.map(field => field.value))).toEqual([['v', '1']]);
    expect(mapDataSourcePoint(decoded.mapping, {line: 1, column: 1}, 'start')).toEqual({line: 1, column: 1});
    expect(mapDataSourcePoint(decoded.mapping, {line: 1, column: 2}, 'end')).toEqual({
      line: 1,
      column: wire.indexOf(',') + 1
    });
  });
});

describe('physical file ranges', () => {
  it('maps astral UTF-16 boundaries and following ASCII columns to the actual percent token', () => {
    const wire = '"A%F0%9F%AA%90B",x\nvalue,1';
    const decoded = decodeDataFileSource(wire, FIRST_SOURCE_LINE);

    expect(decoded.source).toBe('"A🪐B",x\nvalue,1');
    expect(mapDataSourcePoint(decoded.mapping, {line: 1, column: 3}, 'start')).toEqual({line: 1, column: 3});
    expect(mapDataSourcePoint(decoded.mapping, {line: 1, column: 5}, 'end')).toEqual({line: 1, column: 15});
    expect(mapDataSourcePoint(decoded.mapping, {line: 1, column: 4}, 'start')).toEqual({line: 1, column: 3});
    expect(mapDataSourcePoint(decoded.mapping, {line: 1, column: 4}, 'end')).toEqual({line: 1, column: 15});
    expect(mapDataSourcePoint(decoded.mapping, {line: 1, column: 8}, 'start')).toEqual({line: 1, column: 18});
  });

  it('covers a lone percent token for an empty decoded header span', () => {
    const decoded = decodeDataFileSource('%,x\nvalue,1', FIRST_SOURCE_LINE);

    expect(decoded.source).toBe(',x\nvalue,1');
    expect(mapDataSourcePoint(decoded.mapping, {line: 1, column: 1}, 'start')).toEqual({line: 1, column: 1});
    expect(mapDataSourcePoint(decoded.mapping, {line: 1, column: 1}, 'end')).toEqual({line: 1, column: 2});
  });

  it('keeps body and following-cell ranges on wire lines after decoding header LF and quotes', () => {
    const header = '"two%0Alines","a%22b"';
    const dataSource = `${header}\nvalue,other`;
    const file = `${FILE_PREFIX}${dataSource}\n\`\`\`\n\n\`\`\`ts {#after}\nexport const value = 1;\n\`\`\``;
    const read = readNotebookFile(file);
    const position = read.positions?.find(cell => cell.name === 'data');
    const after = read.positions?.find(cell => cell.name === 'after');
    if (position === undefined || after === undefined) {
      throw new Error('Expected physical positions for the data and following cells.');
    }

    expect(mapCellSourceRange(position, {line: 3, column: 1, endLine: 3, endColumn: 6})).toEqual({
      line: FIRST_SOURCE_LINE + 1,
      column: 1,
      endLine: FIRST_SOURCE_LINE + 1,
      endColumn: 6
    });
    const afterLine = file.split('\n').findIndex(line => line === 'export const value = 1;') + 1;
    expect(mapCellSourceRange(after, {line: 1, column: 1, endLine: 1, endColumn: 7})).toEqual({
      line: afterLine,
      column: 1,
      endLine: afterLine,
      endColumn: 7
    });
  });
});
