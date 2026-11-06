import {expect, test} from 'vitest';

import {cellEdited, cellsSlice, notebookOpened, runStarted} from '#/state/cells.ts';

/*
 * Constants.
 */

const OPENED = cellsSlice.reducer(
  undefined,
  notebookOpened([
    {name: 'a', language: 'ts', source: ''},
    {name: 'b', language: 'ts', source: ''}
  ])
);

/*
 * Tests.
 */

test('a run clears the edited marks, except for cells edited while it waited for its check', () => {
  const edited = cellsSlice.reducer(cellsSlice.reducer(OPENED, cellEdited('a')), cellEdited('b'));

  const ran = cellsSlice.reducer(edited, runStarted(['b']));

  expect(ran.entities.a?.isEditedSinceRun).toBe(false);
  expect(ran.entities.b?.isEditedSinceRun).toBe(true);
});
