import {expect, test} from 'vitest';

import {notebookClosed, notebookOpened} from '#/state/cells.ts';
import {
  dependenciesSlice,
  draftPanelChanged,
  panelHeldForReopen,
  panelHoldDropped
} from '#/state/dependencies.ts';

/*
 * Tests.
 */

test('keeps the open panel through a reopen it asked for, and only that one', () => {
  const {reducer} = dependenciesSlice;
  const open = reducer(undefined, draftPanelChanged('dependencies'));

  const held = reducer(open, panelHeldForReopen());
  const reopened = reducer(reducer(held, notebookClosed()), notebookOpened([]));
  expect(reopened.panel).toBe('dependencies');
  expect(reducer(reducer(reopened, notebookClosed()), notebookOpened([])).panel).toBeUndefined();

  const dropped = reducer(held, panelHoldDropped());
  expect(reducer(reducer(dropped, notebookClosed()), notebookOpened([])).panel).toBeUndefined();
});
