import type {Notebook} from '@typerionlabs/format';
import {expect, test} from 'vitest';

import {notebookClosed, notebookOpened} from '#/state/cells.ts';
import {
  cranNeedsHeard,
  cranPinsRemoved,
  dependenciesSlice,
  draftPanelChanged,
  panelHeldForReopen,
  panelHoldDropped
} from '#/state/dependencies.ts';
import {notebookLaidOut} from '#/state/notebook.ts';

/*
 * Constants.
 */

const NOTEBOOK: Notebook = {
  title: 'Pins',
  summary: '',
  preview: undefined,
  frontMatter: {},
  references: '',
  lock: {packages: {}, resolved: {}, kept: {}},
  cells: []
};

/*
 * Tests.
 */

test('turns what each installed package needs into who needs each package, across runs', () => {
  const {reducer} = dependenciesSlice;
  const first = reducer(undefined, cranNeedsHeard({ggplot2: ['scales', 'rlang'], scales: ['rlang']}));
  const second = reducer(first, cranNeedsHeard({cli: []}));
  const third = reducer(second, cranNeedsHeard({ggplot2: ['rlang']}));

  expect(third.cranUsers).toEqual({rlang: ['ggplot2', 'scales'], scales: ['ggplot2']});
});

test('a removed pin no longer needs anything', () => {
  const {reducer} = dependenciesSlice;
  const heard = reducer(undefined, cranNeedsHeard({ggplot2: ['scales', 'rlang'], scales: ['rlang']}));

  expect(reducer(heard, cranPinsRemoved(['ggplot2'])).cranUsers).toEqual({rlang: ['scales'], scales: []});
});

test('keeps the open panel through the reopen its notebook asked for, and only that one', () => {
  const {reducer} = dependenciesSlice;
  const held = reducer(reducer(undefined, draftPanelChanged('dependencies')), panelHeldForReopen('pins'));

  const reopened = reduceReopen(held, 'pins');
  expect(reopened.panel).toBe('dependencies');
  expect(reduceReopen(reopened, 'pins').panel).toBeUndefined();
  expect(reduceReopen(held, 'another').panel).toBeUndefined();
  expect(reduceReopen(reducer(held, panelHoldDropped()), 'pins').panel).toBeUndefined();
});

test('History belongs to its notebook, across engine reopens but not another notebook or an explicit close', () => {
  const {reducer} = dependenciesSlice;
  const panel = {kind: 'history', notebookId: 'pins'} as const;
  const chosen = reducer(undefined, draftPanelChanged(panel));
  const reopened = reduceReopen(chosen, 'pins');
  expect(reopened.panel).toEqual(panel);
  expect(reduceReopen(reopened, 'pins').panel).toEqual(panel);
  expect(reduceReopen(reopened, 'another').panel).toBeUndefined();
  expect(reduceReopen(reducer(reopened, draftPanelChanged(undefined)), 'pins').panel).toBeUndefined();
});

test('the host panel follows notebook switches until explicitly closed', () => {
  const {reducer} = dependenciesSlice;
  const chosen = reducer(undefined, draftPanelChanged('host'));
  const switched = reduceReopen(chosen, 'another');
  expect(switched.panel).toBe('host');
  expect(reduceReopen(switched, 'pins').panel).toBe('host');
  expect(reduceReopen(reducer(switched, draftPanelChanged(undefined)), 'pins').panel).toBeUndefined();
});

/*
 * Helpers.
 */

function reduceReopen(
  state: ReturnType<typeof dependenciesSlice.reducer>,
  notebookId: string
): ReturnType<typeof dependenciesSlice.reducer> {
  const {reducer} = dependenciesSlice;
  const closed = reducer(state, notebookClosed());
  const laidOut = reducer(
    closed,
    notebookLaidOut({id: notebookId, openingId: 'opening', notebook: NOTEBOOK})
  );
  return reducer(laidOut, notebookOpened([]));
}
