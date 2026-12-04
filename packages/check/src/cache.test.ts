import {mkdir, mkdtemp, readdir, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {afterEach, expect, it} from 'vite-plus/test';

import {computeCacheRoot, prepareCacheRoot, removeOldWebR} from '#/cache.ts';

/*
 * Constants.
 */

const directories = new Set<string>();

/*
 * Tests.
 */

afterEach(async () => {
  await Promise.all([...directories].map(directory => rm(directory, {recursive: true, force: true})));
  directories.clear();
});

it.each([
  ['darwin', '/Users/milo', '/Users/milo/Library/Caches/typerion-check'],
  ['win32', 'C:\\Users\\milo', 'C:\\Users\\milo\\AppData\\Local\\typerion-check\\Cache'],
  ['linux', '/home/milo', '/home/milo/.cache/typerion-check'],
  ['freebsd', '/home/milo', '/home/milo/.cache/typerion-check']
])('uses the conventional cache folder on %s', (platform, home, expected) => {
  expect(computeCacheRoot(platform, home)).toBe(expected);
});

it('creates a writable cache, but names a root it cannot create', async () => {
  const directory = await createDirectory();
  const root = join(directory, 'nested', 'cache');
  await prepareCacheRoot(root);
  expect(await readdir(root)).toEqual([]);
  const file = join(directory, 'file');
  await writeFile(file, 'occupied');
  await expect(prepareCacheRoot(join(file, 'cache'))).rejects.toMatchObject({code: 'ENOTDIR'});
});

it('removes only other webR directories, preserving files, links and unrelated folders', async () => {
  const root = await createDirectory();
  const folders = ['webr-0.5.0', 'webr-0.6.0', 'npm-types', 'webr', 'other-webr-0.4.0'];
  await Promise.all(folders.map(name => mkdir(join(root, name))));
  await writeFile(join(root, 'webr-file'), 'keep');
  const outside = await createDirectory();
  await writeFile(join(outside, 'keep'), 'keep');
  await symlink(outside, join(root, 'webr-link'));
  await removeOldWebR(root, 'webr-0.6.0');
  expect((await readdir(root)).toSorted()).toEqual([
    'npm-types',
    'other-webr-0.4.0',
    'webr',
    'webr-0.6.0',
    'webr-file',
    'webr-link'
  ]);
  expect(await readdir(outside)).toEqual(['keep']);
});

/*
 * Helpers.
 */

/** @sideEffect Creates an isolated cache fixture. */
async function createDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'typerion-cache-'));
  directories.add(directory);
  return directory;
}
