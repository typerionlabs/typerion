import {expect, test} from 'vitest';

import {notebookClosed, notebookOpened} from '#/state/cells.ts';
import {
  cranNeedsHeard,
  dependenciesSlice,
  draftPanelChanged,
  panelHeldForReopen,
  panelHoldDropped
} from '#/state/dependencies.ts';

/*
 * Constants.
 */

const SHA256 = '0'.repeat(64);

/*
 * Tests.
 */

test('turns what each installed package needs into who needs each package, across runs', () => {
  const {reducer} = dependenciesSlice;
  const first = reducer(
    undefined,
    cranNeedsHeard({
      ggplot2: {version: '3.5.2', sha256: SHA256, needs: ['scales', 'rlang']},
      scales: {version: '1.4.0', sha256: SHA256, needs: ['rlang']}
    })
  );
  const second = reducer(first, cranNeedsHeard({cli: {version: '3.6.5', sha256: SHA256}}));
  const third = reducer(
    second,
    cranNeedsHeard({ggplot2: {version: '3.5.2', sha256: SHA256, needs: ['rlang']}})
  );

  expect(third.cranUsers).toEqual({rlang: ['ggplot2', 'scales'], scales: ['ggplot2']});
});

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
