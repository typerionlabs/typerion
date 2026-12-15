import {expect, test} from 'vitest';

import {computeHomePath} from '#/server/homePath.ts';

/*
 * Tests.
 */

test('writes the home folder as ~, and a folder inside it after ~', () => {
  expect(computeHomePath('/Users/milo', '/Users/milo', 'darwin')).toBe('~');
  expect(computeHomePath('/Users/milo/notes/notebooks', '/Users/milo', 'darwin')).toBe('~/notes/notebooks');
  expect(computeHomePath('/Users/milo/notes', '/Users/milo/', 'linux')).toBe('~/notes');
});

test('keeps a folder outside the home folder as it is, even one that shares its start', () => {
  expect(computeHomePath('/srv/notebooks', '/Users/milo', 'linux')).toBe('/srv/notebooks');
  expect(computeHomePath('/Users/milo2/notes', '/Users/milo', 'darwin')).toBe('/Users/milo2/notes');
});

test('writes a Windows folder with its own separator, whatever the case of the drive and home', () => {
  expect(computeHomePath('C:\\Users\\Milo\\Notes\\book', 'c:\\users\\milo', 'win32')).toBe('~\\Notes\\book');
  expect(computeHomePath('D:\\notebooks', 'C:\\Users\\milo', 'win32')).toBe('D:\\notebooks');
});
