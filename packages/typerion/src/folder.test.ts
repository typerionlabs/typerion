import {mkdtemp, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {afterEach, expect, it} from 'vite-plus/test';

import {checkIsFolder, computeMissingFolderMessage} from '#/folder.ts';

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

it('finds a folder, and neither a missing path nor a file, without creating anything', async () => {
  const root = await makeFolder();
  const file = join(root, 'notes.txt');
  await writeFile(file, 'x');
  const missing = join(root, 'notebooks');

  expect(await checkIsFolder(root)).toBe(true);
  expect(await checkIsFolder(file)).toBe(false);
  expect(await checkIsFolder(missing)).toBe(false);
  expect(await readdir(root)).toEqual(['notes.txt']);
});

it('says only that the folder was not found, with its path', () => {
  expect(computeMissingFolderMessage('/Users/milo/notebooks')).toBe(
    'Folder not found: /Users/milo/notebooks'
  );
});

/*
 * Helpers.
 */

async function makeFolder(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'typerion-folder-'));
  directories.add(directory);
  return directory;
}
