import {expect, test} from 'vite-plus/test';

import {computeRecordingCells} from '#/recordingCells.ts';

/*
 * Tests.
 */

test('only visible runtime outputs require a recording, including live prose values', () => {
  const cells = [
    {name: 'intro', language: 'md', source: 'Introduction'},
    {name: 'constructor', language: 'md', source: 'A cell with an inherited property name'},
    {name: 'live', language: 'md', source: '${cell.values.count}'},
    {name: 'hidden', language: 'ts', source: 'export const value = 42;', read: []},
    {name: 'code', language: 'ts', source: 'export const value = 42;', read: ['code']},
    {name: 'values', language: 'ts', source: 'export const count = 42;'},
    {name: 'empty', language: 'ts', source: 'void 0;'}
  ] as const;
  const identity = computeRecordingCells({
    page: {version: 1, title: '', summary: '', cells},
    sources: {live: {expressions: ['cell.values.count']}}
  });
  expect([...identity.cellNames]).toEqual(cells.map(cell => cell.name));
  expect([...identity.expectedCellNames!]).toEqual(['live', 'values', 'empty']);
});
