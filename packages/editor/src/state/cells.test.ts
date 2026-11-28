import {expect, test} from 'vitest';

import {
  cellEdited,
  cellsSlice,
  checkLanded,
  notebookClosed,
  notebookOpened,
  runBlocked,
  runStarted,
  selectCell
} from '#/state/cells.ts';
import {cellAdded, cellRemoved} from '#/state/notebook.ts';

/*
 * Constants.
 */

const OPENED = cellsSlice.reducer(undefined, notebookOpened(['a', 'b']));

const CHECKED = {kind: 'checked', errorCount: 0, notebookProblem: undefined, checkMs: undefined} as const;

/*
 * Tests.
 */

test('a run clears the edited marks, except for cells edited while it waited for its check', () => {
  const edited = cellsSlice.reducer(cellsSlice.reducer(OPENED, cellEdited('a')), cellEdited('b'));

  const ran = cellsSlice.reducer(edited, runStarted({edited: ['b'], executed: ['a'], report: 'reset'}));

  expect(ran.entities.a?.isEditedSinceRun).toBe(false);
  expect(ran.entities.b?.isEditedSinceRun).toBe(true);
});

test('a quiet run preserves an unexecuted cell report until that cell runs', () => {
  const blocked = cellsSlice.reducer(OPENED, runBlocked({cellName: 'a', reason: 'A needs its input.'}));
  const unrelated = cellsSlice.reducer(
    blocked,
    runStarted({edited: [], executed: ['b'], report: 'preserve-unexecuted'})
  );
  expect(unrelated.entities.a?.runBlock).toBe('A needs its input.');

  const recovered = cellsSlice.reducer(
    unrelated,
    runStarted({edited: [], executed: ['a'], report: 'preserve-unexecuted'})
  );
  expect(recovered.entities.a?.runBlock).toBeUndefined();
});

test('a quiet subset keeps the Run all report while a report-resetting run clears it', () => {
  const blocked = cellsSlice.reducer(
    OPENED,
    runBlocked({cellName: undefined, reason: 'The notebook needs its input.'})
  );
  const subset = cellsSlice.reducer(
    blocked,
    runStarted({edited: [], executed: ['b'], report: 'preserve-unexecuted'})
  );
  expect(subset.runNotice).toBe('The notebook needs its input.');

  const reset = cellsSlice.reducer(subset, runStarted({edited: [], executed: ['a', 'b'], report: 'reset'}));
  expect(reset.runNotice).toBeUndefined();
});

test("a check that says what the last one did of a cell keeps that cell's state, so it doesn't draw again", () => {
  const cells = {a: {problems: [], source: 'one'}, b: {problems: [], source: 'two'}};
  const first = cellsSlice.reducer(OPENED, checkLanded({cells, summary: CHECKED, valueExports: undefined}));

  const second = cellsSlice.reducer(
    first,
    checkLanded({
      cells: {a: {problems: [], source: 'one'}, b: {problems: [], source: 'changed'}},
      summary: CHECKED,
      valueExports: undefined
    })
  );

  expect(second.entities.a).toBe(first.entities.a);
  expect(second.entities.b?.checked?.source).toBe('changed');
});

test('editing retires quick fixes until a fresh check restores them without losing the diagnostic', () => {
  const problem = {
    from: 0,
    to: 5,
    line: 1,
    column: 1,
    severity: 'error',
    message: 'Import this name.',
    code: undefined,
    isTypeError: true,
    fixes: [{kind: 'edit', title: 'Import name', edits: [{from: 0, to: 0, insert: 'import name\n'}]}]
  } as const;
  const checked = {a: {source: 'name()', problems: [problem]}};
  const landed = cellsSlice.reducer(
    OPENED,
    checkLanded({cells: checked, summary: CHECKED, valueExports: undefined})
  );
  const edited = cellsSlice.reducer(landed, cellEdited('a'));
  const {fixes, ...diagnostic} = problem;
  expect(edited.entities.a?.checked?.problems).toEqual([diagnostic]);
  expect(cellsSlice.reducer(edited, cellEdited('a'))).toBe(edited);

  const refreshed = cellsSlice.reducer(
    edited,
    checkLanded({cells: checked, summary: CHECKED, valueExports: undefined})
  );
  expect(refreshed.entities.a?.checked?.problems[0]?.fixes).toEqual(fixes);
});

test("a check that built nothing keeps each cell's last exports, so the notebook's shares don't blink", () => {
  const cells = {a: {problems: [], source: 'one'}, b: {problems: [], source: 'two'}};
  const built = cellsSlice.reducer(
    OPENED,
    checkLanded({cells, summary: CHECKED, valueExports: {b: ['total']}})
  );

  const failed = cellsSlice.reducer(built, checkLanded({cells, summary: CHECKED, valueExports: undefined}));
  const rebuilt = cellsSlice.reducer(failed, checkLanded({cells, summary: CHECKED, valueExports: {b: []}}));

  expect(failed.entities.b?.valueExports).toEqual(['total']);
  expect(rebuilt.entities.b?.valueExports).toEqual([]);
});

test('a check that predates a cell named like an object key never stores an inherited value', () => {
  const opened = cellsSlice.reducer(undefined, notebookOpened(['constructor']));
  const named = cellsSlice.reducer(
    opened,
    checkLanded({
      cells: {constructor: {problems: [], source: 'one'}},
      summary: CHECKED,
      valueExports: {constructor: ['x']}
    })
  );

  const unlisted = cellsSlice.reducer(named, checkLanded({cells: {}, summary: CHECKED, valueExports: {}}));

  expect(selectCell({cells: unlisted}, 'constructor')?.valueExports).toEqual(['x']);
  expect(selectCell({cells: unlisted}, 'constructor')?.checked).toBeUndefined();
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
