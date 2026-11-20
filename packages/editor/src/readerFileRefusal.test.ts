import {describe, expect, test} from 'vite-plus/test';

import {describeChosenFilesRefusal} from '#/readerFileRefusal.ts';

/*
 * Constants.
 */

const LIMIT = 100_000_000;

/*
 * Tests.
 */

describe('describeChosenFilesRefusal', () => {
  test('takes a file at the limit, and names one a byte larger, in bytes as the reader groups them', () => {
    expect(describeChosenFilesRefusal([{name: 'rain.csv', size: LIMIT}], 'en-US')).toBeUndefined();
    expect(describeChosenFilesRefusal([{name: 'rain.csv', size: LIMIT + 1}], 'en-US')).toBe(
      'rain.csv is 100,000,001 bytes. A file opened here can be at most 100,000,000 bytes.'
    );
    expect(describeChosenFilesRefusal([{name: 'rain.csv', size: LIMIT + 1}], 'de-DE')).toBe(
      'rain.csv is 100.000.001 bytes. A file opened here can be at most 100.000.000 bytes.'
    );
  });

  test('names sizes as a file browser does when they differ once rounded', () => {
    expect(describeChosenFilesRefusal([{name: 'rain.csv', size: 250_000_000}], 'en-US')).toBe(
      'rain.csv is 250 MB. A file opened here can be at most 100 MB.'
    );
  });

  test("keeps the input's own budget for files that fit alone", () => {
    expect(
      describeChosenFilesRefusal(
        [
          {name: 'a.csv', size: 60_000_000},
          {name: 'b.csv', size: 60_000_000}
        ],
        'en-US'
      )
    ).toBe('Files in one input are limited to 100 MB in total.');
  });
});
