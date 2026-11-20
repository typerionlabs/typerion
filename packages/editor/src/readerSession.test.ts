import type {ControlDescriptor} from '@typerionlabs/runtime';
import {expect, test} from 'vitest';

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
});
