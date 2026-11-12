import {expect, test} from 'vitest';

import {describeFileWait, FILE_WAIT_WORDS, readFileWaitOwner} from '#/lib/fileWait.ts';
import {IDLE_RUN} from '#/runStates.ts';
import type {CellRun} from '#/runStates.ts';

/*
 * Tests.
 */

test.each([
  ['a label', 'Data', FILE_WAIT_WORDS.labelled('Data')],
  // The runtime describes an input with no label of its own by the name it is assigned to.
  ['only the name it is assigned to', 'upload', FILE_WAIT_WORDS.labelled('upload')],
  ['neither', undefined, FILE_WAIT_WORDS.bare]
])('names an empty file input with %s by what a reader sees on it', (_case, label, line) => {
  const owner = createFileRun('upload', label, 'failed');

  expect(describeFileWait(owner, owner)).toBe(line);
});

test('names the input of the upstream cell that holds it, not the waiting cell', () => {
  const owner = createFileRun('upload', 'Data', 'finished');
  const waiting: CellRun = {...IDLE_RUN, status: 'skipped', waitingForFile: 'upload'};

  expect(readFileWaitOwner(waiting, 'reader')).toBe('upload');
  expect(describeFileWait(waiting, owner)).toBe(FILE_WAIT_WORDS.labelled('Data'));
});

test('says nothing while the cell runs again, once it is stopped, or when no input holds it', () => {
  const owner = createFileRun('upload', 'Data', 'failed');

  expect(describeFileWait({...owner, status: 'running'}, owner)).toBeUndefined();
  expect(describeFileWait({...owner, stop: 'stopped'}, owner)).toBeUndefined();
  expect(readFileWaitOwner(IDLE_RUN, 'reader')).toBe('reader');
  expect(describeFileWait({...IDLE_RUN, status: 'failed'}, IDLE_RUN)).toBeUndefined();
});

/*
 * Helpers.
 */

function createFileRun(cellName: string, label: string | undefined, status: CellRun['status']): CellRun {
  return {
    ...IDLE_RUN,
    status,
    waitingForFile: cellName,
    controls: [
      {kind: 'file', id: 0, label, accept: [], count: 'one', key: `${cellName}:0`, revision: 0, value: []}
    ]
  };
}
