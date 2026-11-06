import {expect, test} from 'vitest';

import {computeChoice, describeAccept, describeChosen, formatFileSize} from '#/fileChoice.ts';

/*
 * Constants.
 */

const TABLE = new File(['a,b'], 'launches.CSV', {type: 'text/csv'});

const PHOTO = new File(['jpg'], 'pad.jpg', {type: 'image/jpeg'});

const NOTES = new File(['hi'], 'notes.txt', {type: 'text/plain'});

/*
 * Tests.
 */

test('a drop keeps the files of a type the field takes, matching extensions in any case', () => {
  expect(computeChoice([NOTES, TABLE], ['.csv', '.tsv'], 'several', undefined)).toEqual({
    kind: 'chosen',
    files: [TABLE]
  });
  expect(computeChoice([PHOTO, NOTES], ['image/*'], 'several', undefined)).toEqual({
    kind: 'chosen',
    files: [PHOTO]
  });
});

test('a paste or a drop with no file in it chooses nothing and refuses nothing', () => {
  expect(computeChoice([], [], 'one', undefined)).toEqual({kind: 'none'});
  expect(computeChoice([], ['.csv'], 'one', undefined)).toEqual({kind: 'none'});
});

test('a field that takes one file keeps the first it takes', () => {
  const second = new File(['c,d'], 'more.csv', {type: 'text/csv'});

  expect(computeChoice([TABLE, second], ['.csv'], 'one', undefined)).toEqual({
    kind: 'chosen',
    files: [TABLE]
  });
});

test('a drop of nothing it takes says what the field wanted', () => {
  expect(computeChoice([NOTES], ['.csv', '.tsv'], 'one', undefined)).toEqual({
    kind: 'refused',
    reason: 'That isn’t a CSV or TSV file'
  });
  expect(computeChoice([NOTES], ['image/*'], 'one', undefined)).toEqual({
    kind: 'refused',
    reason: 'That isn’t an image'
  });
  expect(computeChoice([NOTES], ['image/png', 'application/pdf'], 'one', undefined)).toEqual({
    kind: 'refused',
    reason: 'That isn’t a file this takes'
  });
});

test('files of a type it takes can still be turned away, with the caller’s reason', () => {
  expect(computeChoice([TABLE], ['.csv'], 'one', () => 'launches.CSV is too large.')).toEqual({
    kind: 'refused',
    reason: 'launches.CSV is too large.'
  });
});

test('the types a field takes read as words', () => {
  expect(describeAccept([])).toBe('Any file');
  expect(describeAccept(['.csv', '.tsv', '.xlsx'])).toBe('CSV, TSV or XLSX');
  expect(describeAccept(['image/*', 'image/png'])).toBe('An image or PNG');
  expect(describeAccept(['application/x-parquet'])).toBe('PARQUET');
});

test('a size reads as a file browser shows it, with a note once it may be slow to read', () => {
  expect(formatFileSize(1)).toBe('1 byte');
  expect(formatFileSize(999)).toBe('999 bytes');
  expect(formatFileSize(2_000)).toBe('2 KB');
  expect(formatFileSize(2_460_000)).toBe('2.5 MB');
  expect(formatFileSize(48_213)).toBe('48 KB');
  expect(formatFileSize(999_950)).toBe('1 MB');
  expect(describeChosen([{name: 'a.jpg', size: 14_000_000, type: 'image/jpeg'}])).toBe('14 MB');
  expect(
    describeChosen([
      {name: 'a.jpg', size: 14_000_000, type: 'image/jpeg'},
      {name: 'b.jpg', size: 12_000_000, type: 'image/jpeg'}
    ])
  ).toBe('26 MB in all · Large files can be slow to read in the browser');
});
