import {describe, expect, test} from 'vite-plus/test';

import {parsePackageStores} from '#/schemas/packageStores.ts';

/*
 * Tests.
 */

describe('parsePackageStores', () => {
  test.each([
    'https://store.example.test',
    'https://store.example.test/r',
    'https://store.example.test/r/',
    'http://localhost:8080/r',
    'http://127.0.0.1/r',
    'http://[::1]:9000'
  ])('accepts %s', address => {
    expect(parsePackageStores({r: address})).toEqual({r: address});
  });

  test.each([
    'store.example.test/r',
    '/r',
    'http://store.example.test/r',
    'ftp://store.example.test',
    'https://milo:secret@store.example.test/r',
    'https://store.example.test/r?token=1',
    'https://store.example.test/r?',
    'https://store.example.test/r#top',
    'https://store.example.test/r#',
    ''
  ])('refuses "%s"', address => {
    expect(() => parsePackageStores({r: address}, 'VITE_R_PACKAGE_STORE')).toThrow('VITE_R_PACKAGE_STORE');
  });
});
