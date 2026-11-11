import {describe, expect, it} from 'vite-plus/test';

import {toRunEvent} from '#/runEvents.ts';

/*
 * Constants.
 */

const CHANNEL = 'typerion-runtime';

/*
 * Tests.
 */

describe('toRunEvent', () => {
  it('keeps a finished cell’s previews and the kind of figure it shows, not the figure', () => {
    expect(
      toRunEvent({
        channel: CHANNEL,
        type: 'cell-finished',
        runId: 1,
        name: 'chart',
        durationMs: 3,
        exports: [{name: 'spec', preview: '{…}'}],
        controls: [],
        display: {kind: 'svg', markup: '<svg></svg>'}
      })
    ).toEqual({
      type: 'cell-finished',
      name: 'chart',
      durationMs: 3,
      exports: [{name: 'spec', preview: '{…}'}],
      display: 'svg'
    });
  });

  it('keeps a failed cell’s error and an uncaught one', () => {
    expect(
      toRunEvent({channel: CHANNEL, type: 'cell-failed', runId: 1, name: 'a', durationMs: 1, error: 'Boom'})
    ).toEqual({type: 'cell-failed', name: 'a', durationMs: 1, error: 'Boom'});
    expect(toRunEvent({channel: CHANNEL, type: 'uncaught', error: 'Late'})).toEqual({
      type: 'uncaught',
      error: 'Late'
    });
  });

  it('reports nothing for a message about the run’s machinery', () => {
    expect(toRunEvent({channel: CHANNEL, type: 'cell-started', runId: 1, name: 'a'})).toBeUndefined();
  });
});
