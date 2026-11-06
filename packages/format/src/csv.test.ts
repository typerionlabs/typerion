import {describe, expect, it} from 'vite-plus/test';

import {findCsvProblem} from '#/csv.ts';

/*
 * Tests.
 */

describe('findCsvProblem', () => {
  it.each([
    ['empty input', ''],
    ['an escaped quote', 'a,b\n"say ""hi""",2\n'],
    ['a line break and a comma inside quotes', 'a,b\n"one\ntwo, three",2'],
    ['one trailing newline', 'a,b\n1,2\n'],
    ['a trailing delimiter as an empty last field', 'a,b\n1,\n'],
    ['a header alone', 'a,b']
  ])('accepts %s', (_label, text) => {
    expect(findCsvProblem(text)).toBeUndefined();
  });

  it('reports a quote that closes only as an escaped pair', () => {
    expect(findCsvProblem('a\n"never ""closed""')).toMatchObject({code: 'csv-unclosed-quote', offset: 2});
  });

  it('counts a blank line after the trailing newline as a row of one field', () => {
    expect(findCsvProblem('a,b\n1,2\n\n')).toMatchObject({
      code: 'csv-row-length',
      offset: 8,
      message: 'This row has 1 value, and the header has 2.'
    });
  });

  it('reports a ragged last row at its offset', () => {
    expect(findCsvProblem('a,b\n1,2\n3,4,5')).toMatchObject({
      code: 'csv-row-length',
      offset: 8,
      message: 'This row has 3 values, and the header has 2.'
    });
  });

  it('reports a short row before the trailing newline', () => {
    expect(findCsvProblem('a,b\n1\n')).toMatchObject({code: 'csv-row-length'});
  });
});
