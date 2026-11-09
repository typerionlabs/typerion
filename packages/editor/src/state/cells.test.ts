import {expect, test} from 'vitest';

import {
  cellEdited,
  cellsSlice,
  checkLanded,
  notebookClosed,
  notebookOpened,
  runStarted,
  selectCell
} from '#/state/cells.ts';
import {cellAdded, cellRemoved} from '#/state/notebook.ts';

/*
 * Constants.
 */

const OPENED = cellsSlice.reducer(undefined, notebookOpened(['a', 'b']));

const CHECKED = {kind: 'checked', errorCount: 0, notebookProblem: undefined} as const;

/*
 * Tests.
 */

test('a run clears the edited marks, except for cells edited while it waited for its check', () => {
  const edited = cellsSlice.reducer(cellsSlice.reducer(OPENED, cellEdited('a')), cellEdited('b'));

  const ran = cellsSlice.reducer(edited, runStarted(['b']));

  expect(ran.entities.a?.isEditedSinceRun).toBe(false);
  expect(ran.entities.b?.isEditedSinceRun).toBe(true);
});

test("a check that says what the last one did of a cell keeps that cell's state, so it doesn't draw again", () => {
  const cells = {a: {problems: [], source: 'one'}, b: {problems: [], source: 'two'}};
  const first = cellsSlice.reducer(OPENED, checkLanded({cells, summary: CHECKED}));

  const second = cellsSlice.reducer(
    first,
    checkLanded({
      cells: {a: {problems: [], source: 'one'}, b: {problems: [], source: 'changed'}},
      summary: CHECKED
    })
  );

  expect(second.entities.a).toBe(first.entities.a);
  expect(second.entities.b?.checked?.source).toBe('changed');
});

test('prototype-named cell chrome can be removed, reused and reopened without a phantom entry', () => {
  let state = cellsSlice.reducer(undefined, notebookOpened(['constructor']));
  state = cellsSlice.reducer(state, cellRemoved({id: 'constructor', name: 'constructor'}));
  expect(selectCell({cells: state}, 'constructor')).toBeUndefined();
  state = cellsSlice.reducer(
    state,
    cellAdded({
      afterId: undefined,
      cell: {
        name: 'constructor',
        language: 'md',
        source: '',
        read: undefined,
        classes: [],
        attributes: [],
        shell: undefined
      }
    })
  );
  state = cellsSlice.reducer(state, cellEdited('constructor'));
  expect(selectCell({cells: state}, 'constructor')).toMatchObject({
    name: 'constructor',
    isEditedSinceRun: true
  });
  state = cellsSlice.reducer(state, notebookClosed());
  expect(selectCell({cells: state}, 'constructor')).toBeUndefined();
  state = cellsSlice.reducer(state, notebookOpened(['constructor']));
  expect(selectCell({cells: state}, 'constructor')).toMatchObject({
    name: 'constructor',
    isEditedSinceRun: false
  });
});
