import {expect, it} from 'vite-plus/test';

import {decodeMetadataName, decodePercentPart, encodeMetadataName} from '#/metadataNames.ts';

/*
 * Tests.
 */

it('keeps empty names, literal percent sequences and shared-type decoding distinct', () => {
  expect(encodeMetadataName('', 'data')).toBe('%');
  expect(decodeMetadataName('%')).toBe('');
  expect(decodeMetadataName('%25')).toBe('%');
  expect(decodeMetadataName('%2520')).toBe('%20');
  expect(decodePercentPart('%')).toBeUndefined();
});
