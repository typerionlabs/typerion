import type {LockEntry} from '@typerionlabs/format';
import {expect, it} from 'vite-plus/test';

import {checkPythonClosureDigest, computePythonClosureDigest} from '#/pythonLock.ts';

const HUMANIZE_SHA256 = '353eb2f34c09d098b2880eee8bef21832eae6d174f48c5762fff7e5fcb74d01d';
const HUMANIZE_CLOSURE = 'f94742ec3ba846bc166c4aed940e5ac7cc5add1d95cc9fb4b0a987b10ae7e485';

it('uses the versioned UTF-8 canonical format independently of spelling or digest case', async () => {
  const original = new Map<string, LockEntry>([
    ['humanize', {version: '4.16.0', sha256: HUMANIZE_SHA256, isRoot: true}]
  ]);
  expect(await computePythonClosureDigest(original)).toBe(HUMANIZE_CLOSURE);
  expect(
    await computePythonClosureDigest(
      new Map([['Humanize', {version: '4.16.0', sha256: HUMANIZE_SHA256.toUpperCase(), isRoot: true}]])
    )
  ).toBe(HUMANIZE_CLOSURE);
});

it('requires every root to carry the checksum of the whole current closure', async () => {
  const pins = new Map<string, LockEntry>([
    ['humanize', {version: '4.16.0', sha256: HUMANIZE_SHA256, isRoot: true}],
    ['dependency', {version: '1.0.0', sha256: 'a'.repeat(64), isRoot: true}]
  ]);
  const digest = await computePythonClosureDigest(pins);
  for (const [name, pin] of pins) {
    pins.set(name, {...pin, closureSha256: digest});
  }
  expect(await checkPythonClosureDigest(pins)).toBe(digest);
  pins.set('dependency', {...pins.get('dependency')!, closureSha256: HUMANIZE_CLOSURE});

  await expect(checkPythonClosureDigest(pins)).rejects.toMatchObject({code: 'unlocked'});
});

it('commits transitive identities and direct-root membership, not only root versions', async () => {
  const original = new Map<string, LockEntry>([
    ['humanize', {version: '4.16.0', sha256: HUMANIZE_SHA256, isRoot: true}],
    ['dependency', {version: '1.0.0', sha256: 'a'.repeat(64)}]
  ]);
  const digest = await computePythonClosureDigest(original);
  for (const [name, pin] of original) {
    if (pin.isRoot) {
      original.set(name, {...pin, closureSha256: digest});
    }
  }
  const changed = new Map(original);
  changed.set('dependency', {version: '2.0.0', sha256: 'b'.repeat(64)});
  await expect(checkPythonClosureDigest(changed)).rejects.toMatchObject({code: 'unlocked'});
  changed.set('dependency', {version: '1.0.0', sha256: 'a'.repeat(64), isRoot: true});
  await expect(checkPythonClosureDigest(changed)).rejects.toMatchObject({code: 'unlocked'});
});
