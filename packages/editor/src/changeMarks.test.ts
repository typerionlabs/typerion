import {afterEach, beforeEach, expect, test, vi} from 'vitest';

import {CHANGE_MARK_MS, computeChangeAnnouncement, createChangeMarker} from '#/changeMarks.ts';
import {notebookOpened, selectCell} from '#/state/cells.ts';
import {createEditorStore} from '#/state/store.ts';

/*
 * Tests.
 */

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

test('a mark shows for its while, and a newer one on the same cell outlasts it', () => {
  const store = createEditorStore();
  store.dispatch(notebookOpened(['a', 'b']));
  const marker = createChangeMarker(store.dispatch);
  marker.mark(['a', 'b'], {name: 'Milo'});
  vi.advanceTimersByTime(CHANGE_MARK_MS / 2);
  marker.mark(['b'], {name: 'Another agent'});

  vi.advanceTimersByTime(CHANGE_MARK_MS / 2 - 1);
  expect(selectCell(store.getState(), 'a')?.changeMark?.name).toBe('Milo');
  vi.advanceTimersByTime(1);
  expect(selectCell(store.getState(), 'a')?.changeMark).toBeUndefined();
  expect(selectCell(store.getState(), 'b')?.changeMark?.name).toBe('Another agent');
  vi.advanceTimersByTime(CHANGE_MARK_MS / 2);
  expect(selectCell(store.getState(), 'b')?.changeMark).toBeUndefined();
});

test('a stopped marker dispatches no expiry after it', () => {
  const store = createEditorStore();
  store.dispatch(notebookOpened(['a']));
  const marker = createChangeMarker(store.dispatch);
  marker.mark(['a'], {name: 'Milo'});
  marker.stop();
  vi.advanceTimersByTime(CHANGE_MARK_MS);
  expect(selectCell(store.getState(), 'a')?.changeMark?.name).toBe('Milo');
});

test('a screen reader hears who changed which cells, or an app that gave no name', () => {
  expect(computeChangeAnnouncement(['a'], {name: 'Milo'})).toBe('Milo changed cell a');
  expect(computeChangeAnnouncement(['a', 'b'], {name: 'Milo'})).toBe('Milo changed cells a and b');
  expect(computeChangeAnnouncement(['a', 'b', 'c'], {name: 'Milo'})).toBe('Milo changed cells a, b and c');
  expect(computeChangeAnnouncement(['a'], {name: undefined})).toBe('An app changed cell a');
});
