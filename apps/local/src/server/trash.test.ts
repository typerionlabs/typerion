import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {afterEach, beforeEach, expect, test} from 'vitest';

import {moveToTrash} from '#/server/trash.ts';

/*
 * Tests.
 */

const places: {base: string} = {base: ''};

beforeEach(() => {
  places.base = mkdtempSync(join(tmpdir(), 'typerion-trash-'));
  mkdirSync(join(places.base, 'notes'));
});

afterEach(() => {
  rmSync(places.base, {recursive: true, force: true});
});

test('moves a file into the macOS Trash, under the next free name when one is taken', async () => {
  const home = join(places.base, 'home');
  for (const text of ['first', 'second']) {
    writeFileSync(join(places.base, 'notes', 'stars.typerion.md'), text);
    await moveToTrash(join(places.base, 'notes', 'stars.typerion.md'), {platform: 'darwin', home, env: {}});
  }
  expect(readFileSync(join(home, '.Trash', 'stars.typerion.md'), 'utf8')).toBe('first');
  expect(readFileSync(join(home, '.Trash', 'stars 2.typerion.md'), 'utf8')).toBe('second');
});

test('moves a file into the desktop trash with the record a file manager restores it from', async () => {
  const dataHome = join(places.base, 'data');
  const path = join(places.base, 'notes', 'a b.typerion.md');
  writeFileSync(path, 'kept');
  await moveToTrash(path, {platform: 'linux', home: places.base, env: {XDG_DATA_HOME: dataHome}});
  expect(readFileSync(join(dataHome, 'Trash', 'files', 'a b.typerion.md'), 'utf8')).toBe('kept');
  expect(readFileSync(join(dataHome, 'Trash', 'info', 'a b.typerion.md.trashinfo'), 'utf8')).toMatch(
    /^\[Trash Info\]\nPath=.*\/notes\/a%20b\.typerion\.md\nDeletionDate=\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\n$/
  );
});

test('leaves the file where it was when the trash can’t take it', async () => {
  const path = join(places.base, 'notes', 'stars.typerion.md');
  writeFileSync(path, 'kept');
  writeFileSync(join(places.base, 'blocked'), 'a file where the trash folder would go');
  await expect(
    moveToTrash(path, {platform: 'darwin', home: join(places.base, 'blocked'), env: {}})
  ).rejects.toThrow();
  expect(readFileSync(path, 'utf8')).toBe('kept');
});
