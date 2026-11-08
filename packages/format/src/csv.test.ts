import {describe, expect, it} from 'vite-plus/test';

import {parseCsv, readCsvHeader} from '#/csv.ts';
import {writeCsv} from '#/data.ts';

/*
 * Tests.
 */

describe('CSV grammar', () => {
  it('keeps original UTF16 spans through CRLF and multiline quoted fields', () => {
    const source = 'name,note\r\n🪐,"a\r\nb, ""c"""\r\n';
    const parsed = parseCsv(source);
    expect(parsed.problem).toBeUndefined();
    const field = parsed.records[1]?.[1];
    expect(field?.value).toBe('a\r\nb, "c"');
    expect(source.slice(field?.from, field?.to)).toBe('"a\r\nb, ""c"""');
    expect(parsed.records[1]?.[0]).toEqual({value: '🪐', from: 11, to: 13});
    expect(parsed.records).toHaveLength(2);
  });

  it('distinguishes a final newline, a blank record and a trailing empty field', () => {
    expect(parseCsv('a,b\n1,\n').records.map(row => row.map(field => field.value))).toEqual([
      ['a', 'b'],
      ['1', '']
    ]);
    expect(
      parseCsv('a,b\n1,\n\n')
        .records.at(-1)
        ?.map(field => field.value)
    ).toEqual(['']);
    expect(writeCsv([['a'], ['']])).toBe('a\n""');
    expect(parseCsv(writeCsv([['a'], ['']])).records.at(-1)?.[0]?.value).toBe('');
  });

  it('reports the original unclosed quote span without dropping completed records', () => {
    const source = 'a,b\r\n1,2\r\n3,"open';
    const parsed = parseCsv(source);
    expect(parsed.records).toHaveLength(2);
    expect(parsed.problem).toMatchObject({
      from: source.indexOf('"'),
      to: source.length
    });
  });
});

describe('first CSV record', () => {
  it('stops before malformed body rows and retains quoted-prefix boundaries', () => {
    const source = '"a""b"tail,c\r\n"open';
    const header = readCsvHeader(source);
    const [first] = header.fields;

    expect(header.problem).toBeUndefined();
    expect(header.fields.map(field => field.value)).toEqual(['a"btail', 'c']);
    expect(header.end).toBe(source.indexOf('\r'));
    expect(source.slice(first?.from, first?.quotedEnd)).toBe('"a""b"');
    expect(first?.quotedValue).toBe('a"b');
    expect(parseCsv(source).problem).toMatchObject({from: source.indexOf('"open'), to: source.length});
  });

  it('distinguishes no records from a quoted empty name and a trailing empty header', () => {
    expect(readCsvHeader('').fields).toEqual([]);
    expect(readCsvHeader('""').fields.map(field => field.value)).toEqual(['']);
    expect(readCsvHeader('first,\nvalue,last').fields.map(field => field.value)).toEqual(['first', '']);
  });

  it('keeps CRLF inside a quoted header instead of ending its record', () => {
    const source = '"two\r\nlines",next\r\nvalue,other';
    const header = readCsvHeader(source);

    expect(header.fields.map(field => field.value)).toEqual(['two\r\nlines', 'next']);
    expect(header.end).toBe(source.indexOf('\r\nvalue'));
  });
});
