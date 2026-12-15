import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {afterEach, expect, test} from 'vitest';

import {openFileHistory} from '#/server/folderHistory.ts';

/*
 * Constants.
 */

const ROOT = mkdtempSync(join(tmpdir(), 'typerion-history-'));

/*
 * Tests.
 */

afterEach(() => {
  rmSync(ROOT, {recursive: true, force: true});
});

test('keeps a version per capture, skipping an automatic one inside the interval and an unchanged one', async () => {
  const history = openFileHistory(ROOT, '/notebooks', 'stars.typerion.md');
  await history.capture({text: 'one', isOwnWork: true}, {reason: 'automatic'});
  await history.capture({text: 'two', isOwnWork: true}, {reason: 'automatic'});
  await history.capture({text: 'three', isOwnWork: false}, {reason: 'other-writer'});
  await history.capture({text: 'three', isOwnWork: false}, {reason: 'other-writer'});

  const versions = await history.list();
  expect(versions.map(({id, reason}) => ({id, reason}))).toEqual([
    {id: '1', reason: 'automatic'},
    {id: '2', reason: 'other-writer'}
  ]);
  expect(await history.readText('2')).toBe('three');
  expect(await history.readText('../versions.json')).toBeUndefined();
});

test('keeps each folder’s files apart, and forgets a notebook’s history whole', async () => {
  const here = openFileHistory(ROOT, '/notebooks', 'stars.typerion.md');
  const there = openFileHistory(ROOT, '/other', 'stars.typerion.md');
  await here.capture({text: 'here', isOwnWork: true}, {reason: 'conflict'});
  await here.writeKnown({version: 'v1', text: 'here', isOwnWork: true});

  expect(await there.list()).toEqual([]);
  expect(await there.readKnown()).toBeUndefined();
  expect(await here.readKnown()).toEqual({version: 'v1', text: 'here', isOwnWork: true});

  await here.remove();
  expect(await here.list()).toEqual([]);
  expect(await here.readKnown()).toBeUndefined();
});

test('moves a notebook’s history to its new path, over one that path had left behind', async () => {
  const before = openFileHistory(ROOT, '/notebooks', 'untitled.typerion.md');
  const left = openFileHistory(ROOT, '/notebooks', 'stars.typerion.md');
  await before.writeKnown({version: 'v1', text: 'mine', isOwnWork: true});
  await left.writeKnown({version: 'old', text: 'left behind', isOwnWork: false});

  await before.moveTo('stars.typerion.md');

  expect(await left.readKnown()).toEqual({version: 'v1', text: 'mine', isOwnWork: true});
  expect(await before.readKnown()).toBeUndefined();
});

test('moves a notebook with no history yet without failing', async () => {
  await expect(
    openFileHistory(ROOT, '/notebooks', 'moon.typerion.md').moveTo('sun.typerion.md')
  ).resolves.toBeUndefined();
});
