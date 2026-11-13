import {expect, test} from 'vite-plus/test';

import {computeTextSha256} from '#/hash.ts';

/*
 * Tests.
 */

test('matches the SHA-256 abc vector', async () => {
  expect(await computeTextSha256('abc')).toBe(
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
  );
});

test('hashes non-ASCII text as UTF-8', async () => {
  expect(await computeTextSha256('café 🌌')).toBe(
    '211dca14539981f75d33130e750bf99e1332682841e5ca117460a45ee0b3647c'
  );
});

test('preserves final LF and CRLF bytes', async () => {
  expect(await computeTextSha256('abc\n')).toBe(
    'edeaaff3f1774ad2888673770c6d64097e391bc362d7d6fb34982ddf0efd18cb'
  );
  expect(await computeTextSha256('abc\r\n')).toBe(
    '552bab6864c7a7b69a502ed1854b9245c0e1a30f008aaa0b281da62585fdb025'
  );
});
