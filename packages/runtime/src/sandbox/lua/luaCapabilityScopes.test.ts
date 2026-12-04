import {expect, test} from 'vite-plus/test';

import {createLuaCapabilityScopes} from '#/sandbox/lua/luaCapabilityScopes.ts';
import {createLuaFiles} from '#/sandbox/lua/luaFiles.ts';
import {createLuaPicks} from '#/sandbox/lua/luaPicks.ts';

test('retains imported capabilities until their last native consumer retires', async () => {
  const live = new Set<string>();
  const scopes = createLuaCapabilityScopes(async () => live);
  const picks = createLuaPicks(scopes.own);
  const file = new File(['hello'], 'notes.txt', {type: 'text/plain'});
  const files = createLuaFiles(
    (modulePath, generation, key) => ({
      modulePath,
      generation,
      key,
      path: '/tmp/notes.txt',
      file
    }),
    scopes.own
  );

  scopes.begin(1, 'producer-files', {});
  const pick = picks.remember({kind: 'axis', axis: undefined, part: {kind: 'range', range: [2, 4]}});
  const id = pick.__typerion_pick;
  if (typeof id !== 'string') {
    throw new Error('The pick has no transport identity.');
  }
  const chosen = files.createControl(
    'producer-files',
    1,
    [
      {
        kind: 'file',
        id: 0,
        label: 'Upload',
        exportName: undefined,
        value: {key: 'choice', revision: 1, fileKeys: ['file']}
      }
    ],
    [],
    0,
    0,
    {label: 'Upload'}
  ).selected;
  if (
    typeof chosen !== 'object' ||
    chosen === null ||
    !('__typerion_file' in chosen) ||
    typeof chosen.__typerion_file !== 'string'
  ) {
    throw new Error('The file has no transport identity.');
  }
  await scopes.commit('cell.producer');

  scopes.begin(1, 'consumer-files', {
    'cell.producer': {language: 'lua', modulePath: 'cell.producer', values: {}, leftBehind: {}}
  });
  await scopes.commit('cell.consumer');
  scopes.begin(1, 'replacement-files', {});
  await scopes.commit('cell.producer');

  expect(picks.contains(id, [3])).toBe(true);
  expect(files.fromLua(chosen)).toBe(file);
  live.add(`p${id}`);
  live.add(`q${chosen.__typerion_file}`);
  await scopes.drop('cell.consumer', 1);
  expect(picks.contains(id, [3])).toBe(true);
  expect(files.fromLua(chosen)).toBe(file);
  live.clear();
  scopes.begin(1, 'checkpoint-files', {});
  await scopes.abort();
  expect(() => picks.contains(id, [3])).toThrow('The chart pick is no longer available.');
  expect(() => files.fromLua(chosen)).toThrow('This file is no longer loaded.');
});
