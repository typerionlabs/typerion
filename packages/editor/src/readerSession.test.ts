import type {ControlDescriptor, RuntimeHost} from '@typerionlabs/runtime';
import {expect, test, vi} from 'vitest';

import {changeReaderControl} from '#/readerSession.ts';
import {IDLE_RUN, NO_RUN} from '#/runStates.ts';
import {createRunStore} from '#/runStore.ts';

/*
 * Constants.
 */

const PLAY: ControlDescriptor = {kind: 'play', id: 0, label: 'sweep', isPlaying: false};

/*
 * Tests.
 */

test('a move made before the page has a runtime is shown and kept for the cell’s first live run', () => {
  const runs = createRunStore({
    ...NO_RUN,
    cells: new Map([['spiral', {...IDLE_RUN, status: 'finished', controls: [PLAY]}]])
  });

  changeReaderControl(undefined, runs, 'spiral', 0, {isPlaying: true});

  expect(runs.read().cells.get('spiral')?.controls).toEqual([{...PLAY, isPlaying: true}]);
  expect(runs.read().sent.get('spiral#0')).toEqual({isPlaying: true});
  expect(runs.read().unsent.has('spiral#0')).toBe(true);
});

test('a move a ready runtime takes is sent at once, and not held for a later run', () => {
  const runs = createRunStore({
    ...NO_RUN,
    load: 'ready',
    cells: new Map([['spiral', {...IDLE_RUN, status: 'finished', controls: [PLAY]}]])
  });
  const setControl = vi.fn<RuntimeHost['setControl']>();

  changeReaderControl({setControl} as unknown as RuntimeHost, runs, 'spiral', 0, {isPlaying: true});

  expect(setControl.mock.calls).toEqual([['spiral', 0, {isPlaying: true}]]);
  expect(runs.read().unsent.has('spiral#0')).toBe(false);
});
